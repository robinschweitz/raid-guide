// The paladin view's own check (stage S6b, docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md Task 10 Step 2). The view
// (tests/parity-paladin-view.ts) holds each unit's auras from the log's aura updates: slots, stacks, charges (the stack byte, SA
// l.211–213), held auras making the sheet again. A view can drift from what it reads, so the engine's runner plays a fixed sequence
// in a lab, the lab's auras are written as the server writes them (an SMSG_AURA_UPDATE per changed slot at the end of each ms, after
// that ms's damage logs, as the server sends its aura updates at the end of an update), and the view's auras before each damage log
// must equal the lab's at the end of the ms before. A difference is the view's error, not the engine's.
// The second part checks the view's sheet against the server's own read at the dummy capture's start (fixture.sheet.stats).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { step } from "../src/engine/world.ts";
import { sheetOf, shownAttackPower } from "../src/engine/character/sheet.ts";
import { recordOf, procOf, spellInfo } from "../src/engine/spells/data.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { heldMask } from "../src/engine/character/held.ts";
import { castSequence } from "./dk-helpers.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { palLab } from "./paladin-helpers.ts";
import { SPELL, AURA, type PalFixture, type PalPacket } from "../tools/parity-paladin.ts";
import { load, PalView, PAL_RACE, sheetBuffsOf } from "./parity-paladin-view.ts";

const PLAYER = "0x000000000000006b", FIRST = "0xf1300079aa000001";
const BASE = 30_000_000;
const AUTO_ATTACK = 6603;
/** The lab's buffs: Righteous Fury and the seal, as the captures hold them (specs.ts paladin:tank self). */
const LAB_BUFFS = [25780, 31801];

/** Avenger's Shield is left out: Shield of the Templar's silence 63529 on the dummy was not built when the program was set (S8a2 Task 12
 * builds MOD_SILENCE on a module unit; the program is unchanged). */
const PROGRAM = [
  SPELL.holyShield, SPELL.shieldOfRighteousness, SPELL.judgementOfWisdom, SPELL.hammerOfTheRighteous, SPELL.consecration,
  SPELL.shieldOfRighteousness, SPELL.sacredShield, SPELL.hammerOfTheRighteous, SPELL.divinePlea, SPELL.shieldOfRighteousness,
  SPELL.hammerOfTheRighteous, SPELL.handOfReckoning, SPELL.shieldOfRighteousness, SPELL.holyShield,
  SPELL.hammerOfTheRighteous, SPELL.judgementOfLight, SPELL.shieldOfRighteousness, SPELL.consecration, SPELL.hammerOfTheRighteous,
];

/** One unit's auras as compared: spell, whether the paladin cast it, stacks, charges. */
type Seen = { spell: number; mine: boolean; stacks: number; charges: number };
const seenOf = (auras: readonly Aura[], pal: number, skip: (spell: number) => boolean): Seen[] =>
  auras.filter((a) => !skip(a.spell)).map((a) => ({ spell: a.spell, mine: a.source === pal, stacks: a.stacks ?? 1, charges: a.charges ?? 0 }))
    .sort((a, b) => a.spell - b.spell || Number(a.mine) - Number(b.mine));

/** The lab: the program for 40 s at 1 ms steps, white swings at the dummy, the dummy's swing at the paladin every 1 500 ms. */
function lab(): { world: World; pal: Unit; dummy: Unit; snapshots: Map<number, { pal: Aura[]; dummy: Aura[] }>; fixture: PalFixture } {
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: PAL_RACE, icc: false, enhancements: false, buffs: LAB_BUFFS });
  // Sacred Shield and Divine Plea at himself (the others at his target, the dummy).
  const SELF: readonly number[] = [SPELL.sacredShield, SPELL.divinePlea];
  let decide: Decider = () => null;
  const { world, pal, dummy, systems } = palLab((w, u, at) => decide(w, u, at), { enable: true, seed: 3, sheet });
  decide = castSequence(PROGRAM.map((id) => (SELF.includes(id) ? { spell: id, target: pal.id } : id)));
  world.step = 1;
  pal.hp = Math.trunc(pal.maxHp / 2);
  startAttack(pal, dummy.id, 0);
  const g = (id: number): string => (id === pal.id ? PLAYER : id === dummy.id ? FIRST : `0x${(0xf130000000000000n + BigInt(id)).toString(16)}`);
  const packets: PalPacket[] = [];
  const push = (t: number, opcode: string, d: unknown) => packets.push({ seq: packets.length + 1, at: BASE + t, serverAt: BASE + t, opcode, d, run: 0 });
  const slots = new Map<number, Map<string, number>>();
  const shown = new Map<number, Map<string, string>>();
  const skipOn = (unit: Unit) => (spell: number) => unit === pal && sheet.auras.includes(spell);
  const snapshots = new Map<number, { pal: Aura[]; dummy: Aura[] }>();
  let read = 0;
  while (world.time < 40_000) {
    step(world, systems);
    // The ms this step played (step advances the clock first); the dummy's swing in the same ms.
    const t = world.time;
    if (t % 1500 === 0) creatureSwing(world, dummy, pal, 10_000, t);
    for (; read < world.events.length; read++) {
      const ev = world.events[read]!;
      if (ev.e === "spell" && ev.unit === pal.id) push(ev.t, "SMSG_SPELL_GO", { caster: PLAYER, spell: ev.spell, time: BASE + ev.t, hits: [ev.target === null ? FIRST : g(ev.target)], misses: [], power: null });
      if (ev.e === "damage" && ev.source === pal.id) {
        if (ev.spell === AUTO_ATTACK) push(ev.t, "SMSG_ATTACKERSTATEUPDATE", { hitInfo: 0, attacker: PLAYER, target: g(ev.unit), damage: ev.amount, overkill: 0, parts: [], state: 1, blocked: ev.blocked ?? 0, outcome: ev.crit ? "crit" : ev.glancing ? "glancing" : "normal", absorbed: 0, resisted: 0 });
        else if (ev.tick) push(ev.t, "SMSG_PERIODICAURALOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, entry: { kind: "damage", aura: 3, damage: ev.amount, overkill: 0, school: spellInfo(ev.spell).school, absorbed: 0, resisted: 0, crit: !!ev.crit } });
        else push(ev.t, "SMSG_SPELLNONMELEEDAMAGELOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, damage: ev.amount, overkill: 0, school: spellInfo(ev.spell).school, absorbed: 0, resisted: 0, physical: 0, blocked: ev.blocked ?? 0, hitInfo: 0, crit: !!ev.crit });
      }
    }
    // The aura updates at the end of the ms: each changed (spell, caster) of each unit in its own slot, its stack byte the stacks of a
    // StackAmount aura or the charges of one without (SA l.211–213).
    for (const unit of [pal, dummy]) {
      const map = slots.get(unit.id) ?? new Map<string, number>(), was = shown.get(unit.id) ?? new Map<string, string>();
      slots.set(unit.id, map); shown.set(unit.id, was);
      const now = new Map<string, Aura>();
      for (const a of unit.auras) if (!skipOn(unit)(a.spell)) now.set(`${a.spell}/${a.source}`, a);
      for (const [key, slot] of [...map]) if (!now.has(key)) { push(t, "SMSG_AURA_UPDATE", { unit: g(unit.id), auras: [{ slot, spell: 0 }] }); map.delete(key); was.delete(key); }
      for (const [key, a] of now) {
        const stackAmount = recordOf(a.spell)?.cast?.stackAmount ?? 0;
        const byte = stackAmount > 1 ? a.stacks ?? 1 : procOf(a.spell)?.charges ? a.charges ?? 0 : 0;
        const text = `${byte} ${a.since}`;
        if (was.get(key) === text) continue;
        let slot = map.get(key);
        if (slot === undefined) { const used = new Set(map.values()); slot = 0; while (used.has(slot)) slot++; map.set(key, slot); }
        was.set(key, text);
        const duration = a.until === Infinity ? 0 : a.until - t;
        push(t, "SMSG_AURA_UPDATE", { unit: g(unit.id), auras: [{ slot, spell: a.spell, flags: 0, level: 80, stacks: byte, caster: g(a.source), maxDuration: duration, duration }] });
      }
    }
    snapshots.set(t, { pal: pal.auras.map((a) => ({ ...a })), dummy: dummy.auras.map((a) => ({ ...a })) });
  }
  const fixture: PalFixture = {
    source: "the engine's runner (tests/parity-paladin-view.test.ts)", taken: "", commits: { azerothcore: "", playerbots: "" },
    config: { mapUpdateInterval: 10, minWorldUpdateTime: 1, manaRate: 1 }, player: PLAYER,
    units: [{ entry: 31146, guid: FIRST, role: "dummy" }], buffs: LAB_BUFFS,
    clock: { offset: 0, jitter: 0 }, clocks: [{ run: 0, offset: 0, jitter: 0, driftPerHour: 0 }],
    segments: [{ kind: "dummy", run: 0, fromAt: BASE, toAt: BASE + 40_000, from: BASE, to: BASE + 40_000 }],
    refusals: [], damages: [], commands: [], packets, rows: [], counts: {}, wanted: { choice: "lab" },
  };
  return { world, pal, dummy, snapshots, fixture };
}

test("the view of the runner's own stream: before each damage log the auras of both units (stacks, charges) are the lab's at the end of the ms before (Step 2)", () => {
  const { pal, snapshots, fixture } = lab();
  const view = new PalView(fixture);
  const sheet = view.sheet;
  let n = 0;
  const seenSpells = new Set<number>();
  for (const [i, p] of fixture.packets.entries()) {
    if (p.opcode !== "SMSG_SPELLNONMELEEDAMAGELOG" && p.opcode !== "SMSG_ATTACKERSTATEUPDATE" && p.opcode !== "SMSG_PERIODICAURALOG") continue;
    const t = p.serverAt - BASE;
    const before = snapshots.get(t - 1);
    if (!before) continue;
    const viewPal = view.palAt(i), viewDummy = view.targetAt(FIRST, i);
    const skip = (spell: number) => sheet.auras.includes(spell);
    assert.deepEqual(seenOf(viewPal.auras, viewPal.id, skip), seenOf(before.pal, pal.id, skip), `packet ${i} at ${t} ms: the paladin's auras`);
    assert.deepEqual(seenOf(viewDummy.auras, viewPal.id, () => false), seenOf(before.dummy, pal.id, () => false), `packet ${i} at ${t} ms: the dummy's auras`);
    for (const a of [...before.pal, ...before.dummy]) seenSpells.add(a.spell);
    n++;
  }
  console.log(`damage logs compared: ${n}; auras seen: ${[...seenSpells].sort((a, b) => a - b).join(" ")}`);
  assert.ok(n >= 50, `${n}`);
  // The sequence must reach what the view reads: Holy Vengeance's stacks, Holy Shield's charges, Sacred Shield, Divine Plea.
  for (const id of [AURA.holyVengeance, AURA.holyShield, AURA.sacredShield, AURA.divinePlea]) assert.ok(seenSpells.has(id), `aura ${id} never held`);
});

test("the view's held sheet: Holy Strength 67371 makes the sheet again as the engine's held.ts does (strength, attack power, spell power)", () => {
  const capture = load("paritypal-dummy.json");
  if (!capture) return;
  const view = new PalView(capture);
  const libram: Aura = { spell: AURA.libram, source: -1, since: 0, until: Infinity };
  const held = view.palWith([libram]);
  assert.ok(heldMask(libram) !== 0);
  // The server's character pane read live with and without 67371 (6 Dec 2026): strength 1844 → 2097, attack power 3991 → 4497,
  // spell power 1297 → 1449.
  assert.deepEqual([view.sheet.stats[0], shownAttackPower(view.sheet.attackPowerFields), view.sheet.spellPower], [1844, 3991, 1297]);
  assert.deepEqual([held.sheet!.stats[0], shownAttackPower(held.sheet!.attackPowerFields), held.sheet!.spellPower], [2097, 4497, 1449]);
});

test("the view's sheet with the transient auras held at the read equals the server's read at the dummy capture's start (fixture.sheet.stats)", () => {
  const capture = load("paritypal-dummy.json");
  if (!capture?.sheet) return;
  const view = new PalView(capture);
  // The read's transient auras that move the sheet (held.ts): Holy Strength 67371 was up at the read.
  const transient = capture.sheet.buffs.filter((id) => !sheetBuffsOf(capture).includes(id)).map((id): Aura => ({ spell: id, source: -1, since: 0, until: Infinity }));
  const sheet = view.palWith(transient.filter((a) => heldMask(a) !== 0)).sheet!;
  const s = capture.sheet.stats;
  sheet.stats.forEach((v, i) => assert.equal(v, s[`stat${i + 1}`], `stat${i + 1}`));
  assert.equal(sheet.maxHealth, s["health"], "health");
  assert.equal(sheet.armor, s["armor"], "armour");
  assert.equal(sheet.maxMana, s["mana"], "mana");
  assert.ok(Math.abs(shownAttackPower(sheet.attackPowerFields) - s["ap"]!) <= 1, `attack power: ours ${shownAttackPower(sheet.attackPowerFields)}, the server's ${s["ap"]}`);
  assert.equal(sheet.spellPower, s["sp"], "spell power");
  assert.equal(sheet.blockValue, s["blockValue"], "block value");
  assert.equal(sheet.expertise, s["expertise"], "expertise");
});

test("the view's maximum health is the server's at each `.modify hp` of the tool (it names UnitHealthMax, cs_modify l.124–144)", () => {
  for (const name of ["paritypal-dummy.json", "paritypal-npc.json", "paritypal-undead.json", "paritypal-defense.json"]) {
    const capture = load(name);
    if (!capture) continue;
    const view = new PalView(capture);
    const fulls = capture.commands.filter((x) => /^\.modify hp \d+$/.test(x.text));
    for (const x of fulls) {
      const i = view.serverAt.findIndex((t, j) => capture.packets[j]!.run === x.run && t >= x.serverAt);
      if (i < 0) continue;
      assert.equal(view.palAt(i).maxHp, Number(x.text.split(" ")[2]), `${name} run ${x.run}: ${x.text}`);
    }
    console.log(`${name}: ${fulls.length} .modify hp`);
  }
});

/**
 * A sheet buff that falls off unseen leaves the view's sheet wrong: a run's log starts after the buffs went on, so the clear of their
 * slot is the only trace. The third ardent capture (6 Dec 2026) kept no buffs for eight minutes and Horn of Winter ran out: 13 % less
 * Holy Vengeance. So each clear on Paritypal of a slot his run had not shown must come in the run's first 60 s (a fight aura of before
 * the run: Sacred Shield's 53601 lasts 60 s, the program's others less), within 2 s after a `.unaura` of the tool, or inside one of
 * the view's buff gaps.
 */
test("each clear of an aura slot on Paritypal that his run had not shown is explained: the run's first 60 s, a `.unaura`, or a buff gap", () => {
  for (const name of ["paritypal-dummy.json", "paritypal-npc.json", "paritypal-undead.json", "paritypal-defense.json"]) {
    const capture = load(name);
    if (!capture) continue;
    const view = new PalView(capture);
    const seen = new Set<number>();
    let run = -1, start = 0, n = 0;
    for (const [i, p] of capture.packets.entries()) {
      if (p.run !== run) { run = p.run; start = view.serverAt[i]!; seen.clear(); }
      if (!p.opcode.startsWith("SMSG_AURA_UPDATE") || (p.d as { unit: string }).unit !== capture.player) continue;
      for (const a of (p.d as { auras: { slot: number; spell: number }[] }).auras) {
        if (a.spell === 0 && !seen.has(a.slot)) {
          const t = view.serverAt[i]!;
          const unaura = capture.commands.some((x) => x.run === run && x.text.startsWith(".unaura") && x.serverAt <= t + 50 && t - x.serverAt <= 2000);
          const gap = view.buffGaps.some(([from, to]) => from <= i && i < to);
          assert.ok(t - start <= 60_000 || unaura || gap, `${name} run ${run} packet ${i}: slot ${a.slot} cleared ${Math.round((t - start) / 1000)} s into the run, unseen before`);
          n++;
        }
        seen.add(a.slot);
      }
    }
    console.log(`${name}: ${n} unseen slot clears, each explained`);
  }
});
