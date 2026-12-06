import { test } from "node:test";
import assert from "node:assert/strict";
import {
  roundPlan, SPELL, AURA, PRI_KIT, priHurtPlan, probeTimes, SHIELD_HOLDERS, KEPT_PRI, newSnapshot, recordChange, undoList, diffSelects,
  manaSpreadOk, strategyNames, type Selects,
} from "../tools/parity-priest.ts";

test("every kit spell the raid capture compares is cast within six rounds", () => {
  const cast = new Set(Array.from({ length: 6 }, (_, r) => roundPlan(r).steps.map((s) => s.spell)).flat());
  for (const id of [SPELL.shield, SPELL.penance, SPELL.mending, SPELL.flashHeal, SPELL.bindingHeal, SPELL.greaterHeal, SPELL.renew,
    SPELL.prayerOfHealing, SPELL.desperatePrayer, SPELL.divineHymn]) assert.ok(cast.has(id), `spell ${id}`);
});
test("Borrowed Time's order: PW:S, then an instant PW:S on herself (not consumed, SAE l.1249–1253), then Flash Heal (consumed)", () => {
  const s = roundPlan(0).steps;
  const i = s.findIndex((x) => x.spell === SPELL.shield);
  assert.deepEqual(s.slice(i, i + 3).map((x) => [x.spell, x.at]), [[SPELL.shield, "lowest"], [SPELL.shield, "self"], [SPELL.flashHeal, "lowest"]]);
});
test("PW:S at a Weakened Soul holder every third round, expecting TARGET_AURASTATE 111", () => {
  assert.ok(roundPlan(2).steps.some((x) => x.spell === SPELL.shield && x.at === "soul" && x.expect === 111));
  assert.ok(!roundPlan(1).steps.some((x) => x.at === "soul"));
});
test("no PW:S on the warrior or the rogue: Rapture's rage and energy are not built [Fable, 6 Dec 2026, S7b Q2]", () => {
  for (let r = 0; r < 12; r++) for (const s of roundPlan(r).steps) if (s.spell === SPELL.shield) assert.ok(s.at !== "tank");
  assert.ok(!SHIELD_HOLDERS.includes("warrior") && !SHIELD_HOLDERS.includes("rogue"));
});
test("the hurt plan: distinct shares, at least seven members hurt, Paritypri below 85 % for Binding Heal, the tank left to the NPCs", () => {
  const plan = priHurtPlan(3);
  const shares = plan.map((x) => x.share);
  assert.equal(new Set(shares).size, shares.length);
  assert.ok(plan.filter((x) => x.share < 1).length >= 7);
  assert.ok(plan.find((x) => x.role === "priest")!.share < 0.85);
  assert.ok(!plan.some((x) => x.role === "tank"));
});
test("probe times: one at the expected end − 1000 ms (refused), then each 100 ms from − 300 ms until accepted (PU l.2392–2415)", () => {
  assert.deepEqual(probeTimes(96_000).slice(0, 4), [95_000, 95_700, 95_800, 95_900]);
});
test("the kept opcodes add the channels, the cooldown event and the dispel logs to S3b's", () => {
  for (const o of ["MSG_CHANNEL_START", "MSG_CHANNEL_UPDATE", "SMSG_COOLDOWN_EVENT", "SMSG_SPELLDISPELLOG", "SMSG_DISPEL_FAILED"]) assert.ok(KEPT_PRI.includes(o));
});
test("SPELL is the kit (KITS priest:healer), and AURA names Weakened Soul, Borrowed Time and Divine Aegis", () => {
  assert.deepEqual(new Set(Object.values(SPELL)), PRI_KIT);
  assert.deepEqual([AURA.weakenedSoul, AURA.borrowedTime, AURA.divineAegis], [6788, 59891, 47753]);
});

// ------------------------------------------------------------------ the snapshot and restore [Fable, 6 Dec 2026, S7b Q3]

const BASE = { spot: { map: 1, x: 16226, y: 16257, z: 13 }, auras: [48168], kit: [], group: [], bots: [] };
const BOT = { name: "Zalnatol", guid: 74, strategies: { co: "+chat,+passive,+stay", nc: "+chat,+passive" }, spells: [50720] };

test("the snapshot is recorded before each change: a crash after the record leaves an undo that is a no-op (S7b Q3, condition 1)", () => {
  const s = newSnapshot({ spot: { map: 1, x: 16226, y: 16257, z: 13 }, auras: [48168], kit: [], group: [], bots: [] });
  const s2 = recordChange(s, { kind: "learn", spell: 48066 });
  assert.deepEqual(undoList(s2, { known: [] }), []);              // never learned: nothing to undo
  assert.deepEqual(undoList(s2, { known: [48066] }), [".unlearn 48066"]);
});
test("restore twice: the second undo list is empty (S7b Q3, condition 2)", () => {
  const s = recordChange(newSnapshot({ spot: { map: 1, x: 0, y: 0, z: 0 }, auras: [], kit: [], group: [], bots: [] }), { kind: "learn", spell: 48066 });
  assert.deepEqual(undoList(s, { known: [] }), []);
});
test("recordChange keeps the snapshot pure and records a change once", () => {
  const s = newSnapshot(BASE);
  const s2 = recordChange(recordChange(s, { kind: "learn", spell: 48066 }), { kind: "learn", spell: 48066 });
  assert.equal(s.changes.length, 0);
  assert.deepEqual(s2.changes, [{ kind: "learn", spell: 48066 }]);
});
test("undo: her auras not in the snapshot are taken off, the snapshot's own stay", () => {
  const s = newSnapshot(BASE);
  assert.deepEqual(undoList(s, { auras: [48168, 25898, 6788] }), [".unaura 25898", ".unaura 6788"]);
  assert.deepEqual(undoList(s, { auras: [48168] }), []);
});
test("undo: a spawned unit is deleted while it exists; a unit whose GUID never came is nothing to delete", () => {
  const s = recordChange(recordChange(newSnapshot(BASE), { kind: "unit", entry: 32854, guid: "f130008058000101" }), { kind: "unit", entry: 32854 });
  assert.deepEqual(undoList(s, { units: ["f130008058000101"] }), ["@f130008058000101 .npc delete"]);
  assert.deepEqual(undoList(s, { units: [] }), []);
});
test("undo: a bot's strategies go back to the snapshot's lists, by whisper; equal lists send nothing", () => {
  const s = recordChange(newSnapshot({ ...BASE, bots: [BOT] }), { kind: "strategy", bot: "Zalnatol", engine: "co", change: "-passive" });
  assert.deepEqual(undoList(s, { strategies: { Zalnatol: { co: ["chat", "stay", "wotlk training"], nc: ["chat", "passive"] } } }),
    [">Zalnatol co +passive,-wotlk training"]);
  assert.deepEqual(undoList(s, { strategies: { Zalnatol: { co: ["chat", "passive", "stay"], nc: ["chat", "passive"] } } }), []);
  assert.deepEqual(undoList(s, {}), []); // the bot is offline: its stored lists are the select's (diffSelects)
});
test("undo: Vigilance 50720 learned back on the warrior unless the select shows it", () => {
  const s = recordChange(newSnapshot({ ...BASE, bots: [BOT] }), { kind: "unlearn", bot: "Zalnatol", spell: 50720 });
  assert.deepEqual(undoList(s, { online: ["Zalnatol"] }), ["@Zalnatol .learn 50720"]);
  assert.deepEqual(undoList(s, { online: ["Zalnatol"], botSpells: { Zalnatol: [50720] } }), []);
  assert.deepEqual(undoList(s, { botSpells: { Zalnatol: [50720] } }), []);
});
test("undo: the raid's bots are removed while online, an aura put on a bot is taken off first", () => {
  const s = recordChange(recordChange(newSnapshot(BASE), { kind: "raid" }), { kind: "botAura", bot: "Teresa", spell: 67767 });
  assert.deepEqual(undoList(s, { online: ["Teresa", "Ocnan"], botAuras: { Teresa: [67767] } }),
    ["@Teresa .unaura 67767", ".playerbots bot remove Teresa", ".playerbots bot remove Ocnan"]);
  assert.deepEqual(undoList(s, { online: [] }), []);
});
test("undo: .cheat power off once recorded, unless known off; her spot and her raid", () => {
  const s = recordChange(newSnapshot(BASE), { kind: "cheatPower" });
  assert.deepEqual(undoList(s, {}), [".cheat power off"]);
  assert.deepEqual(undoList(s, { cheatPower: false }), []);
  const moved = newSnapshot(BASE);
  assert.deepEqual(undoList(moved, { spot: { map: 1, x: 16230, y: 16257, z: 13 } }), [".go xyz 16226.000 16257.000 13.000 1"]);
  assert.deepEqual(undoList(moved, { spot: { map: 1, x: 16226.3, y: 16257, z: 13 } }), []);
  assert.deepEqual(undoList(moved, { inGroup: true }), ["lua LeaveParty()"]);
});
test("diffSelects names each row that differs; equal selects give none", () => {
  const a: Selects = { store: [{ guid: 74, key: "co", value: "+chat,+passive" }], spells: [{ guid: 74, spell: 50720 }] };
  assert.deepEqual(diffSelects(a, structuredClone(a)), []);
  const b: Selects = { store: [{ guid: 74, key: "co", value: "+chat" }], spells: [] };
  assert.deepEqual(diffSelects(a, b), [
    "playerbots_db_store 74 co: +chat,+passive → +chat",
    "character_spell 74 50720: present → missing",
  ]);
});
test("strategyNames reads a stored list and PB's \"Strategies:\" answer alike", () => {
  assert.deepEqual(strategyNames("+chat,+passive,+stay"), ["chat", "passive", "stay"]);
  assert.deepEqual(strategyNames("chat, passive, stay"), ["chat", "passive", "stay"]);
});
test("the hymn's mana spread: sorted, each step more than ten points [Fable, 6 Dec 2026, S7b Q6]", () => {
  assert.equal(manaSpreadOk([95, 80, 62, 45]), true);
  assert.equal(manaSpreadOk([95, 88, 62]), false);
  assert.equal(manaSpreadOk([45, 95, 62, 80]), true);
});
