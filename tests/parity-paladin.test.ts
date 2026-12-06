import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPal, NINE, PAL_KIT, SIX, SPELL, THREAT_TURN, turnOf, type PalState } from "../tools/parity-paladin.ts";

// The tool's pure parts (tools/parity-paladin.ts, stage S6b Task 2): the fixed program, its 969 and its segments.

const base = (o: Partial<PalState> = {}): PalState => ({ segment: "dummy", usable: () => true, lastWasSix: false, auras: new Set(), targetPct: 100, turn: 0, ...o });
const all = (except: readonly number[]) => (id: number) => !except.includes(id);

test("the 969: a 6 never follows a 6, a 9 follows it (spec 'The rotation for S6c1', Fable's answer 1)", () => {
  assert.equal(nextPal(base()), SPELL.shieldOfRighteousness);
  assert.equal(nextPal(base({ usable: all([SPELL.shieldOfRighteousness]) })), SPELL.hammerOfTheRighteous);
  assert.ok(NINE.includes(nextPal(base({ lastWasSix: true }))!));
  // Neither 6 ready: a 9 even after a 9.
  assert.ok(NINE.includes(nextPal(base({ usable: all(SIX) }))!));
});

test("the 9s in order: Holy Shield when down, Sacred Shield when missing, Divine Plea when off (on the GCD: 54428's 1 500 ms)", () => {
  assert.equal(nextPal(base({ lastWasSix: true })), SPELL.holyShield);
  assert.equal(nextPal(base({ lastWasSix: true, auras: new Set([SPELL.holyShield]) })), SPELL.sacredShield);
  assert.equal(nextPal(base({ lastWasSix: true, auras: new Set([SPELL.holyShield, SPELL.sacredShield]) })), SPELL.divinePlea);
  const held = new Set([SPELL.holyShield, SPELL.sacredShield, SPELL.divinePlea]);
  assert.equal(nextPal(base({ lastWasSix: true, auras: held })), SPELL.consecration);
  // Hammer of Wrath at 20 % or below, ahead of Consecration.
  assert.equal(nextPal(base({ lastWasSix: true, auras: held, targetPct: 20 })), SPELL.hammerOfWrath);
  assert.equal(nextPal(base({ lastWasSix: true, auras: held, targetPct: 21 })), SPELL.consecration);
  // Every other 9 the turning 9s come before Consecration (else the 8 s cooldowns of Holy Shield and Consecration leave them no GCD).
  assert.equal(nextPal(base({ lastWasSix: true, auras: held, nines: 1 })), SPELL.judgementOfWisdom);
  assert.equal(nextPal(base({ lastWasSix: true, auras: held, nines: 1, usable: all(turnOf("dummy")) })), SPELL.consecration);
});

test("the dummy segment turns through the judgements, Avenger's Shield, Exorcism and Hand of Reckoning in the 9's place", () => {
  const held = new Set([SPELL.holyShield, SPELL.sacredShield, SPELL.divinePlea]);
  const seen = new Set<number>();
  for (let turn = 0; turn < 40; turn++) seen.add(nextPal(base({ lastWasSix: true, auras: held, usable: all([SPELL.consecration]), turn }))!);
  for (const id of [SPELL.judgementOfWisdom, SPELL.judgementOfLight, SPELL.judgementOfJustice, SPELL.avengersShield, SPELL.exorcism, SPELL.handOfReckoning]) {
    assert.ok(seen.has(id), `${id} is never chosen`);
  }
  // Holy Wrath hits only undead and demons (48817 TargetCreatureType 36): not at the mechanical dummy.
  assert.ok(!seen.has(SPELL.holyWrath));
  // A turn whose spell is not ready gives the next one in the turn.
  assert.equal(turnOf("dummy")[0], SPELL.judgementOfWisdom);
  assert.equal(nextPal(base({ lastWasSix: true, auras: held, usable: all([SPELL.consecration, SPELL.judgementOfWisdom]), turn: 0 })), SPELL.judgementOfLight);
});

test("at the NPC only the judgements turn; in `ardent` neither Sacred Shield nor Divine Plea (the segment sets them itself)", () => {
  const held = new Set([SPELL.holyShield, SPELL.sacredShield, SPELL.divinePlea]);
  for (let turn = 0; turn < 12; turn++) {
    const spell = nextPal(base({ segment: "tank", lastWasSix: true, auras: held, usable: all([SPELL.consecration]), turn }))!;
    assert.ok(([SPELL.judgementOfWisdom, SPELL.judgementOfLight, SPELL.judgementOfJustice] as number[]).includes(spell), `${spell}`);
  }
  const ardent = nextPal(base({ segment: "ardent", lastWasSix: true, auras: new Set([SPELL.holyShield]) }))!;
  assert.ok(ardent !== SPELL.sacredShield && ardent !== SPELL.divinePlea);
});

test("the undead segment: Hammer of Wrath at 20 % or below first, then Exorcism and Holy Wrath ahead of the other 9s", () => {
  assert.equal(nextPal(base({ segment: "undead", targetPct: 15, lastWasSix: true })), SPELL.hammerOfWrath);
  assert.equal(nextPal(base({ segment: "undead", targetPct: 50, lastWasSix: true })), SPELL.exorcism);
  assert.equal(nextPal(base({ segment: "undead", targetPct: 50, lastWasSix: true, usable: all([SPELL.exorcism]) })), SPELL.holyWrath);
  assert.equal(nextPal(base({ segment: "undead", targetPct: 50, lastWasSix: true, usable: all([SPELL.exorcism, SPELL.holyWrath]) })), SPELL.holyShield);
});

test("the threat segment: one spell of THREAT_TURN by its turn, no judgement (no seal), nothing when none is ready", () => {
  const seen = new Set<number>();
  for (let turn = 0; turn < 20; turn++) seen.add(nextPal(base({ segment: "threat", turn }))!);
  assert.deepEqual([...seen].sort(), [...THREAT_TURN].sort());
  assert.equal(nextPal(base({ segment: "threat", usable: () => false })), undefined);
});

test("every spell the program casts is in the kit (specs.ts KITS['paladin:tank'])", () => {
  for (const id of [...SIX, ...NINE, ...THREAT_TURN]) assert.ok(PAL_KIT.has(id), `${id}`);
});
