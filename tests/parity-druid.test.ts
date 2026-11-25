import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { countOf, decodeDruidKept, GROUPS, hurtPlan, KEPT, nextRound, nourishWith, ROUND_KINDS, SPELL, type DruidPacket, type Member } from "../tools/parity-druid.ts";

const members: Member[] = [
  { name: "Paritydru", unit: "player", group: 1, role: "druid" },
  { name: "W", unit: "raid2", group: 1, role: "tank" }, { name: "Pa", unit: "raid3", group: 1, role: "other" },
  { name: "Pr", unit: "raid4", group: 1, role: "other" }, { name: "M", unit: "raid5", group: 1, role: "other" },
  { name: "H", unit: "raid6", group: 2, role: "other" }, { name: "R", unit: "raid7", group: 2, role: "other" },
  { name: "Wl", unit: "raid8", group: 2, role: "other" }, { name: "D", unit: "raid9", group: 2, role: "other" },
  { name: "B", unit: "raid10", group: 2, role: "other" },
];

test("the hurt plan: distinct health shares, at least seven hurt, both groups, the druid untouched", () => {
  const plan = hurtPlan(members, 0);
  const shares = plan.map((p) => p.share);
  assert.equal(new Set(shares).size, shares.length, "no two members at the same share (D l.1216: a stable sort, no ties)");
  assert.ok(plan.length >= 7);
  assert.ok(plan.some((p) => p.group === 1) && plan.some((p) => p.group === 2));
  assert.ok(!plan.some((p) => p.unit === "player"));
  assert.ok(shares.every((s) => s >= 0.25 && s <= 0.9));
});

test("the hurt plan turns from round to round, so each member is sometimes among Wild Growth's six and sometimes not", () => {
  const lowest = (r: number) => new Set(hurtPlan(members, r).sort((a, b) => a.share - b.share).slice(0, 6).map((p) => p.unit));
  const all = new Set<string>();
  for (let r = 0; r < 9; r++) for (const u of lowest(r)) all.add(u);
  assert.equal(all.size, 9);
});

test("each round has its Lifebloom stack count and its kind; three rounds cover 1, 2 and 3 stacks", () => {
  assert.deepEqual([0, 1, 2].map((r) => nextRound(r).lifeblooms).sort(), [1, 2, 3]);
  assert.ok(ROUND_KINDS.every((k) => [0, 1, 2, 3, 4, 5].some((r) => nextRound(r).kind === k)));
});

test("each round's casts: Nourish with 0 to 4 of the druid's HoTs over three rounds, Wild Growth at a group-2 member, Tranquility", () => {
  const counts = new Set<number>();
  for (let r = 0; r < 3; r++) for (const n of nextRound(r).nourishHots) counts.add(n);
  assert.deepEqual([...counts].sort(), [0, 1, 2, 3, 4]);
  assert.ok([0, 1, 2, 3].every((r) => nextRound(r).casts.some((c) => c.spell === SPELL.wildGrowth && c.at === "group2")));
  assert.ok([0, 1, 2, 3].every((r) => nextRound(r).casts.some((c) => c.spell === SPELL.tranquility)));
});

test("Nourish's preparations: 3 and 4 HoTs only on the tank, the only Lifebloom holder; 0 first in its round, on a bare member", () => {
  assert.deepEqual(nourishWith(4).map((c) => [c.spell, c.at]), [[SPELL.rejuvenation, "tank"], [SPELL.regrowth, "tank"], [SPELL.wildGrowth, "tank"], [SPELL.nourish, "tank"]]);
  assert.deepEqual(nourishWith(3).map((c) => c.at), ["tank", "tank", "tank"]);
  assert.deepEqual(nourishWith(0), [{ spell: SPELL.nourish, at: "bare" }]);
  for (let r = 0; r < 3; r++) {
    const casts = nextRound(r).casts;
    const firstNourish = casts.findIndex((c) => c.spell === SPELL.nourish);
    // The round's Lifeblooms come first, so a 3- or 4-HoT Nourish finds Lifebloom on the tank (9 s).
    assert.ok(casts.slice(0, firstNourish).every((c) => c.spell !== SPELL.wildGrowth || c.at === "tank"));
  }
});

test("in the 4-HoT round the tank has the lowest share, so Wild Growth at him takes him (D l.1216–1217)", () => {
  const r = [0, 1, 2].find((x) => nextRound(x).nourishHots.includes(4))!;
  const plan = hurtPlan(members, r);
  assert.equal(plan.reduce((a, b) => (b.share < a.share ? b : a)).unit, "raid2");
});

test("every round has a direct heal on the tank, for Living Seed's blooms (only the NPCs' swings proc them)", () => {
  for (let r = 0; r < 6; r++) assert.ok(nextRound(r).casts.some((c) => c.spell === SPELL.healingTouch && c.at === "tank"));
});

test("the groups the tool arranges (GROUPS): the druid, the tank and three others in 1; five in 2", () => {
  assert.deepEqual(GROUPS, { 1: ["druid", "warrior", "paladin", "priest", "mage"], 2: ["hunter", "rogue", "warlock", "deathknight", "druid"] });
});

// The update-object guard (Task 4): the capture keeps an update object only for the capture's units' health, maximum and mana.
const packed = (guid: bigint): number[] => {
  const bytes: number[] = []; let mask = 0;
  for (let i = 0; i < 8; i++) { const b = Number((guid >> BigInt(8 * i)) & 0xffn); if (b) { mask |= 1 << i; bytes.push(b); } }
  return [mask, ...bytes];
};
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const hex = (bytes: Iterable<number>) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
/** A values block setting one field (the mask's first block or second). */
const block = (guid: bigint, field: number, value: number) => [0, ...packed(guid), 2, ...u32(field < 32 ? 1 << field : 0), ...u32(field >= 32 ? 1 << (field - 32) : 0), ...u32(value)];
const DRUID = 0x6an, TANK = 0x101n, STRANGER = 0x999n, MOB = 0xf130008056000042n;

test("the kept packets: S2b's without the rune packets, with the threat packets and the update objects", () => {
  for (const o of ["SMSG_THREAT_UPDATE", "SMSG_HIGHEST_THREAT_UPDATE", "SMSG_THREAT_REMOVE", "SMSG_THREAT_CLEAR", "SMSG_UPDATE_OBJECT", "SMSG_COMPRESSED_UPDATE_OBJECT", "SMSG_SPELLHEALLOG", "SMSG_CAST_FAILED"]) assert.ok(KEPT.includes(o), o);
  for (const o of ["SMSG_CONVERT_RUNE", "SMSG_RESYNC_RUNES", "SMSG_ADD_RUNE_POWER"]) assert.ok(!KEPT.includes(o), o);
});

test("the update-object guard: a stranger's health is dropped, a member's kept, a compressed one inflated", () => {
  const mine = new Set([DRUID, TANK, MOB]);
  const stranger = hex([...u32(1), ...block(STRANGER, 0x18, 5)]);
  assert.equal(decodeDruidKept({ seq: 1, at: 0, opcode: "SMSG_UPDATE_OBJECT", hex: stranger }, mine), undefined);
  const tank = hex([...u32(2), ...block(STRANGER, 0x18, 5), ...block(TANK, 0x18, 20_000)]);
  assert.deepEqual(decodeDruidKept({ seq: 2, at: 0, opcode: "SMSG_UPDATE_OBJECT", hex: tank }, mine)?.d, { units: [{ guid: TANK, health: 20_000 }] });
  const plain = Uint8Array.from([...u32(1), ...block(DRUID, 0x21, 23_000)]);
  const zipped = hex([...u32(plain.byteLength), ...deflateSync(plain)]);
  assert.deepEqual(decodeDruidKept({ seq: 3, at: 0, opcode: "SMSG_COMPRESSED_UPDATE_OBJECT", hex: zipped }, mine)?.d, { units: [{ guid: DRUID, maxMana: 23_000 }] });
  // A threat list of an NPC of the capture is kept; a heal between strangers is not.
  assert.ok(decodeDruidKept({ seq: 4, at: 0, opcode: "SMSG_THREAT_UPDATE", hex: hex([...packed(MOB), ...u32(1), ...packed(TANK), ...u32(100)]) }, mine));
  const strangerHeal = hex([...packed(STRANGER), ...packed(STRANGER), ...u32(1), ...u32(1), ...u32(0), ...u32(0), 0, 0]);
  assert.equal(decodeDruidKept({ seq: 5, at: 0, opcode: "SMSG_SPELLHEALLOG", hex: strangerHeal }, mine), undefined);
});

test("the counts: a Living Seed counts once per landing, a refresh of a held one not; every bloom counts, whoever casts it", () => {
  const P = "0x000000000000006a", T = "0x0000000000000101";
  const aura = (spell: number, caster = P): DruidPacket => ({ seq: 0, at: 0, serverAt: 0, run: 0, opcode: "SMSG_AURA_UPDATE", d: { unit: T, auras: [{ slot: 4, spell, caster }] } });
  const heal = (spell: number, caster: string): DruidPacket => ({ seq: 0, at: 0, serverAt: 0, run: 0, opcode: "SMSG_SPELLHEALLOG", d: { target: T, caster, spell } });
  const packets = [aura(48504), aura(48504), aura(0), aura(48504), heal(48503, T), heal(SPELL.healingTouch, P)];
  const counts = countOf({ player: P, packets });
  assert.deepEqual([counts.seeds, counts.seedBlooms, counts.heals], [2, 1, 1]);
});
