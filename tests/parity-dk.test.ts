import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AURA, decodeKept, DK_KIT, GRACE_DELAYS, guidText, jsonable, KEPT, nextDk, RuneTracker, runeCostOf, runicCostOf, ServerClock, SPELL,
  stampClocks, type DkFixture, type DkState,
} from "../tools/parity-dk.ts";

// The tool's pure parts (tools/parity-dk.ts): the server clock, the rune tracker, the program, the fixture's packets.

test("the server clock: the offset is the fastest go's, the jitter the spread", () => {
  const clock = new ServerClock();
  clock.go(10_050, 1_000); clock.go(12_042, 3_000); clock.go(14_070, 5_000);
  assert.equal(clock.offset, 9_042);
  assert.equal(clock.jitter, 28);
  assert.equal(clock.serverAt(20_042), 11_000);
});

test("the server clock: no go, no offset; a drift shows as ms per hour", () => {
  assert.throws(() => new ServerClock().offset, /no SMSG_SPELL_GO/);
  const clock = new ServerClock();
  // 100 goes over 1 h, the page's clock gaining 36 ms an hour on the server's.
  for (let i = 0; i < 100; i++) clock.go(i * 36_000 + i * 0.36, i * 36_000);
  assert.ok(Math.abs(clock.driftPerHour - 36) < 1);
});

test("the rune tracker reads the ready times from a go's rune list (S l.5065–5073)", () => {
  const runes = new RuneTracker();
  // Blood Strike at server 1 000: slot 0 went on cooldown with 24/255 of 10 s passed (a grace of about 941 + 250 ms).
  runes.go(1_000, { before: 0b111111, after: 0b111110, passed: [{ rune: 0, value: 24 }] });
  assert.ok(Math.abs(runes.readyAt(0) - (1_000 + 10_000 * (1 - 24 / 255))) < 1);
  assert.equal(runes.ready(0, 5_000), false);
  assert.equal(runes.ready(1, 5_000), true);
  runes.convert(2, 3);
  assert.equal(runes.type(2), 3);
});

test("the rune tracker pays as Spell::CheckRuneCost does: own type first, then death runes (S l.5636–5658)", () => {
  assert.deepEqual(runeCostOf(SPELL.deathStrike), [0, 1, 1]);
  assert.equal(runeCostOf(SPELL.runeStrike), undefined); // runic power, not runes
  assert.equal(runeCostOf(SPELL.iceboundFortitude), undefined); // a SpellRuneCost row, but PowerType runic power (S l.5612)
  assert.equal(runicCostOf(SPELL.runeStrike), 200);
  const runes = new RuneTracker();
  // Both unholy runes spent at 0 (ready again at 10 000).
  runes.go(0, { before: 0b111111, after: 0b110011, passed: [{ rune: 2, value: 0 }, { rune: 3, value: 0 }] });
  assert.equal(runes.payable(SPELL.deathStrike, 100), false);
  assert.equal(runes.payableAt(SPELL.deathStrike, 100), 10_000);
  // Death Rune Mastery turns blood slot 1 into a death rune: it pays the unholy part.
  runes.convert(1, 3);
  assert.equal(runes.payable(SPELL.deathStrike, 100), true);
  assert.equal(runes.payable(SPELL.heartStrike, 100), true); // blood slot 0
  runes.go(200, { before: 0b110011, after: 0b110010, passed: [{ rune: 0, value: 0 }] });
  assert.equal(runes.payable(SPELL.heartStrike, 300), true); // the death rune
  assert.equal(runes.payable(SPELL.deathAndDecay, 300), false); // blood, unholy, frost: one death rune for two
});

test("the rune tracker: the ready time of the runes a spell would take (the grace plan)", () => {
  const runes = new RuneTracker();
  runes.go(0, { before: 0b111111, after: 0b111110, passed: [{ rune: 0, value: 0 }] });
  runes.go(5_000, { before: 0b111111 & ~1, after: 0b111100, passed: [{ rune: 1, value: 0 }] });
  // At 12 000 slot 0 is ready (since 10 000), slot 1 not yet (15 000): Heart Strike would take slot 0.
  assert.equal(runes.paidReadyAt(SPELL.heartStrike, 12_000), 10_000);
  // Icy Touch takes frost slot 4, ready since the start.
  assert.equal(runes.paidReadyAt(SPELL.icyTouch, 12_000), 0);
  // An Empower Rune Weapon go (all ready after it) makes every slot ready at its time.
  runes.go(13_000, { before: 0b111101, after: 0b111111, passed: [] });
  assert.equal(runes.ready(1, 13_000), true);
});

const base: DkState = { at: 0, diseases: { frostFever: false, bloodPlague: false }, payable: () => true, cooldownReady: () => true,
  kit: new Set([49909, 49921, 49924, 55262, 49930]), runeStrikeWindow: false, segment: "dummy", bloodSpends: 0 };
const both = { frostFever: true, bloodPlague: true };

test("the program: diseases first, then Death Strike on frost and unholy, Heart Strike on blood", () => {
  assert.equal(nextDk(base), 49909);
  assert.equal(nextDk({ ...base, diseases: { frostFever: true, bloodPlague: false } }), 49921);
  assert.equal(nextDk({ ...base, diseases: { frostFever: true, bloodPlague: true } }), 49924);
});

test("the program: blood spends cycle Heart Strike, Blood Strike every third, Blood Boil every sixth", () => {
  const blood = { ...base, diseases: both, kit: new Set([...base.kit, SPELL.bloodBoil]), payable: (id: number) => id !== SPELL.deathStrike };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => nextDk({ ...blood, bloodSpends: n })),
    [SPELL.heartStrike, SPELL.heartStrike, SPELL.bloodStrike, SPELL.heartStrike, SPELL.heartStrike, SPELL.bloodBoil]);
  assert.equal(nextDk({ ...blood, payable: () => false }), undefined);
  assert.equal(nextDk({ ...blood, segment: "decay" }), undefined);
});

test("the program: a slot whose spell is not in the kit is skipped (Horn of Winter is not in KITS)", () => {
  assert.equal(DK_KIT.has(SPELL.hornOfWinter), false);
  assert.ok([SPELL.mindFreeze, SPELL.pestilence, SPELL.bloodTap, SPELL.empowerRuneWeapon].every((id) => DK_KIT.has(id)));
  // With the whole kit and every cooldown ready, the dummy segment takes Death and Decay before Death Strike (30 s apart).
  const full = { ...base, kit: DK_KIT, diseases: both, at: 60_000 };
  assert.equal(nextDk(full), SPELL.deathAndDecay);
  assert.equal(nextDk({ ...full, lastDecay: 40_000, cooldownReady: (id) => id !== SPELL.runeTap && id !== SPELL.bloodTap }), SPELL.deathStrike);
  // Empower Rune Weapon only when no rune is ready.
  const dry = { ...full, lastDecay: 40_000, cooldownReady: (id: number) => id === SPELL.empowerRuneWeapon, payable: (id: number) => runeCostOf(id) === undefined };
  assert.equal(nextDk(dry), SPELL.empowerRuneWeapon);
});

test("the program: Pestilence once the first dummy has both diseases and the second none", () => {
  const s = { ...base, kit: new Set([...base.kit, SPELL.pestilence]), diseases: both };
  assert.equal(nextDk({ ...s, secondDiseases: { frostFever: false, bloodPlague: false } }), SPELL.pestilence);
  assert.equal(nextDk({ ...s, secondDiseases: { frostFever: true, bloodPlague: false } }), SPELL.deathStrike);
  assert.equal(nextDk(s), SPELL.deathStrike); // no second dummy
});

test("the program against the NPC: interrupt, Rune Strike's window, Dark Command, heals below 50 %, wotn without heals", () => {
  const npc: DkState = { ...base, kit: DK_KIT, diseases: both, segment: "tank", healthPct: 80, at: 0, lastDecay: 0,
    cooldownReady: (id) => id !== SPELL.darkCommand && id !== SPELL.runeTap && id !== SPELL.vampiricBlood && id !== SPELL.iceboundFortitude && id !== SPELL.bloodTap && id !== SPELL.empowerRuneWeapon };
  assert.equal(nextDk({ ...npc, segment: "deflect", interrupt: true }), SPELL.mindFreeze);
  assert.equal(nextDk({ ...npc, runeStrikeWindow: true }), SPELL.runeStrike);
  assert.equal(nextDk({ ...npc, runeStrikeWindow: true, segment: "dummy" }), SPELL.deathStrike); // no window on the dummy
  assert.equal(nextDk({ ...npc, cooldownReady: () => true }), SPELL.darkCommand);
  const low = { ...npc, healthPct: 40, diseases: { frostFever: false, bloodPlague: false } };
  assert.equal(nextDk(low), SPELL.deathStrike); // the heal before the disease
  // wotn: no Death Strike, no Rune Tap, no Rune Strike; blood → Heart Strike, frost → Icy Touch, unholy → Plague Strike.
  const wotn = { ...npc, segment: "wotn" as const, healthPct: 30, runeStrikeWindow: true, cooldownReady: () => true };
  assert.equal(nextDk(wotn), SPELL.heartStrike);
  assert.equal(nextDk({ ...wotn, payable: (id: number) => id === SPELL.icyTouch || id === SPELL.deathStrike }), SPELL.icyTouch);
  assert.equal(nextDk({ ...wotn, payable: (id: number) => id === SPELL.plagueStrike || id === SPELL.deathStrike }), SPELL.plagueStrike);
});

test("the grace delays cover none, the free 250 ms, the middle and past the cap (P l.1815–1833)", () => {
  assert.ok(GRACE_DELAYS.includes(0) && GRACE_DELAYS.some((d) => d > 0 && d < 250) && GRACE_DELAYS.some((d) => d > 2500));
});

test("the auras the program reads are the export's (characters.json)", () => {
  assert.deepEqual([AURA.bladeBarrier, AURA.icyTalons, AURA.willOfTheNecropolis, AURA.spellDeflection, AURA.deathRuneMastery], [64859, 58578, 52286, 49497, 50034]);
});

// Packets built in AzerothCore's write order (tests/parity-spells-decode.test.ts has each decoder's own tests).
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
const VALDRIS = 0x51n, NPC = 0xf130008056000042n, OTHER = 0xf130008056000099n;
const packed = (guid: bigint) => { const b: number[] = []; let m = 0; for (let i = 0; i < 8; i++) { const x = Number((guid >> BigInt(8 * i)) & 0xffn); if (x) { m |= 1 << i; b.push(x); } } return [m, ...b]; };

test("the kept packets: the player's and the units', GUIDs as text; the rune packets always; others dropped", () => {
  const mine = new Set([VALDRIS, NPC]);
  const power = (unit: bigint) => ({ seq: 1, at: 10, opcode: "SMSG_POWER_UPDATE", hex: hex([...packed(unit), 6, ...u32(100)]) });
  const kept = decodeKept(power(VALDRIS), mine)!;
  assert.deepEqual(jsonable(kept.d), { unit: guidText(VALDRIS), power: 6, value: 100 });
  assert.equal(decodeKept(power(OTHER), mine), undefined);
  assert.deepEqual(decodeKept({ seq: 2, at: 11, opcode: "SMSG_CONVERT_RUNE", hex: "0103" }, mine)!.d, { index: 1, type: 3 });
  assert.equal(decodeKept({ seq: 3, at: 12, opcode: "SMSG_UPDATE_OBJECT", hex: "00" }, mine), undefined);
  assert.ok(KEPT.includes("SMSG_RESYNC_RUNES") && KEPT.includes("SMSG_ADD_RUNE_POWER"));
});

test("the fixture's clocks: one per run, every packet and segment on its run's server clock", () => {
  const player = guidText(VALDRIS);
  const go = (at: number, time: number, run: number) => ({ seq: at, at, serverAt: 0, opcode: "SMSG_SPELL_GO", run, d: { caster: player, time } });
  const f = {
    player, packets: [go(10_050, 1_000, 0), go(12_042, 3_000, 0), { seq: 1, at: 13_000, serverAt: 0, opcode: "SMSG_ATTACKERSTATEUPDATE", run: 0, d: {} },
      go(500, 90_000, 1)],
    segments: [{ kind: "dummy", from: 0, to: 0, run: 0, fromAt: 10_042, toAt: 13_042 }], clocks: [], clock: { offset: 0, jitter: 0 },
  } as unknown as DkFixture;
  stampClocks(f);
  assert.deepEqual(f.clocks.map((c) => [c.run, c.offset, c.jitter]), [[0, 9_042, 8], [1, -89_500, 0]]);
  assert.deepEqual(f.packets.map((p) => p.serverAt), [1_008, 3_000, 3_958, 90_000]);
  assert.deepEqual([f.segments[0]!.from, f.segments[0]!.to], [1_000, 4_000]);
  assert.deepEqual(f.clock, { offset: 9_042, jitter: 8 });
});
