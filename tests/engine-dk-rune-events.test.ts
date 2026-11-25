// S2b Task 1: the stream events of runes and runic power, after the packets AzerothCore sends: SMSG_SPELL_GO's rune list
// (Spell.cpp l.5006–5015, l.5055–5076), SMSG_CONVERT_RUNE (Player::ConvertRune P l.13790–13798) and SMSG_POWER_UPDATE
// (Unit::SetPower U l.12105–12131).

import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { emitRuneList, modifyRunicPower, removeRunesByAura, restoreBaseRune, runesState, setRunicPower, takeRunePower, convertRune, RUNE } from "../src/engine/spells/runes.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import type { CastContext } from "../src/engine/spells/mods.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const BLOOD_STRIKE = 49930, EMPOWER_RUNE_WEAPON = 47568, RUNE_TEST_SPELL = 47804;
const f = Math.fround;
const KINDS = new Set(["runes", "runeType", "powerUpdate"]);
const runeEvents = (events: readonly StreamEvent[]) => events.filter((e) => KINDS.has(e.e)).map((e) => ({ ...e, t: undefined }));
/** takeRunePower, then the rune list SMSG_SPELL_GO sends from Spell::m_runesState (cast.ts runeList does this in a cast). */
function castRunes(world: Parameters<typeof takeRunePower>[0], dk: Parameters<typeof takeRunePower>[1], spell: number, hit: boolean, at: number): void {
  const state = casterState(dk)!;
  const ctx: CastContext = { spell, applied: [] };
  takeRunePower(world, dk, state, spellInfo(spell), hit, at, ctx);
  emitRuneList(world, dk, state.runes!, spellInfo(spell), ctx.runesState ?? 0, at);
}

test("a Blood Strike cast: its gain's powerUpdate, then the rune list, then its spell event (S l.4072 TakePower, l.4093 SendSpellGo)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = dkLab(castSequence([BLOOD_STRIKE]), { seed, enable: true });
    run(world, 100, systems);
    const mine = world.events.filter((e) => ("unit" in e && e.unit === dk.id && (KINDS.has(e.e) || (e.e === "spell" && e.spell === BLOOD_STRIKE))));
    if (world.events.some((e) => e.e === "miss" && e.spell === BLOOD_STRIKE)) continue;
    assert.deepEqual(mine.map((e) => ({ ...e, t: undefined })), [
      // ModifyPower(POWER_RUNIC_POWER, 100) inside TakeRunePower (S l.5731–5733).
      { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: 100 },
      // One blood rune, slot 0, on its full 10 000 ms: none of it passed.
      { t: undefined, e: "runes", unit: dk.id, spell: BLOOD_STRIKE, before: 0b111111, after: 0b111110, passed: [{ rune: 0, value: 0 }] },
      { t: undefined, e: "spell", unit: dk.id, spell: BLOOD_STRIKE, target: dk.target },
    ]);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a miss puts the rune on 1500 ms: passed is (10000 − 1500) / 10000 × 255 in float (S l.5068–5071), and no runic power", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  castRunes(world, dk, BLOOD_STRIKE, false, 1000);
  assert.deepEqual(runeEvents(world.events), [
    { t: undefined, e: "runes", unit: dk.id, spell: BLOOD_STRIKE, before: 0b111111, after: 0b111110, passed: [{ rune: 0, value: Math.trunc(f(f(8500 / 10000) * 255)) }] },
  ]);
});

test("the grace a rune used shows in its passed byte; the ready mask follows the cooldowns", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const state = casterState(dk)!;
  castRunes(world, dk, BLOOD_STRIKE, true, 0);
  // Ready at 10 000; reused 1 200 ms later in combat: grace 1 201 (m_regenTimer − cd + 1, P l.1824), 951 off the cooldown.
  castRunes(world, dk, BLOOD_STRIKE, true, 11_200);
  const evs = world.events.filter((e) => e.e === "runes");
  assert.equal(evs[1]!.before, 0b111111, "both blood runes ready at 11 200");
  const cd = 10000 - (1201 - 250);
  // baseCd is GetRuneBaseCooldown(i, true): 10 000, without the grace (S l.5068).
  assert.deepEqual(evs[1]!.passed, [{ rune: 0, value: Math.trunc(f(f((10000 - cd) / 10000) * 255)) }]);
  assert.equal(evs[1]!.after, 0b111110);
  assert.equal(runesState(state.runes!, 11_200), 0b111110);
});

test("runic power: SetPower sends per changed value, nothing for the same value, the value clamped (U l.12105–12131)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const max = dk.maxPower!;
  setRunicPower(world, dk, 100);
  setRunicPower(world, dk, 100);
  setRunicPower(world, dk, 5000);
  // The equality check comes before the clamp (l.12107 before l.12110–12112): at the maximum, a value above it sends again.
  setRunicPower(world, dk, 5000);
  // fromRegenerate (P l.2019–2020) sends an unchanged value too; withPowerUpdate false (EnergizeBySpell, U l.8198) sends nothing.
  setRunicPower(world, dk, max, true, true);
  setRunicPower(world, dk, 300, false);
  assert.equal(dk.power, 300);
  assert.deepEqual(runeEvents(world.events), [
    { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: 100 },
    { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: max },
    { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: max },
    { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: max },
  ]);
});

test("ModifyPower: a change of 0 and a gain at the maximum send nothing; a spend below 0 sets 0 (U l.10841–10868)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const max = dk.maxPower!;
  modifyRunicPower(world, dk, 0);
  modifyRunicPower(world, dk, max + 50);
  modifyRunicPower(world, dk, 10);
  modifyRunicPower(world, dk, -(max + 1));
  assert.deepEqual(runeEvents(world.events).map((e) => (e as { value: number }).value), [max, 0]);
});

test("rune type changes emit runeType per ConvertRune call (P l.13790–13798), RestoreBaseRune included (l.13771–13788)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const runes = casterState(dk)!.runes!;
  convertRune(world, dk, runes, 2, RUNE.DEATH, { key: "p:50034", passive: true, convertRune: false });
  removeRunesByAura(world, dk, runes, "p:50034");
  convertRune(world, dk, runes, 4, RUNE.DEATH, { key: "p:50034", passive: true, convertRune: false });
  restoreBaseRune(world, dk, runes, 4);
  // A non-passive converter still held keeps the slot: no ConvertRune, no packet (l.13774–13776).
  convertRune(world, dk, runes, 0, RUNE.DEATH, { key: "a:1", passive: false, convertRune: false });
  restoreBaseRune(world, dk, runes, 0);
  assert.deepEqual(runeEvents(world.events), [
    { t: undefined, e: "runeType", unit: dk.id, index: 2, type: RUNE.DEATH },
    { t: undefined, e: "runeType", unit: dk.id, index: 2, type: RUNE.UNHOLY },
    { t: undefined, e: "runeType", unit: dk.id, index: 4, type: RUNE.DEATH },
    { t: undefined, e: "runeType", unit: dk.id, index: 4, type: RUNE.FROST },
    { t: undefined, e: "runeType", unit: dk.id, index: 0, type: RUNE.DEATH },
  ]);
});

test("Empower Rune Weapon: each ACTIVATE_RUNE effect takes m_runesState anew (SE l.6106); Rune Test Spell's list starts from 0 (S l.707)", () => {
  const { world, dk, systems } = dkLab(castSequence([EMPOWER_RUNE_WEAPON]), { enable: true });
  const runes = casterState(dk)!.runes!;
  for (const r of runes.runes) { r.readyAt = 5000; r.cycled = true; }
  run(world, 100, systems);
  const at = world.events.find((e) => e.e === "spell" && e.spell === EMPOWER_RUNE_WEAPON)!.t;
  const got = world.events.filter((e) => e.t === at && "unit" in e && e.unit === dk.id && (KINDS.has(e.e) || e.e === "spell")).map((e) => ({ ...e, t: undefined }));
  // TakeRunePower (S l.5664–5734): no rune cost, its 25 runic power; effect 0 readies the blood runes of its count and every
  // frost or death rune (SE l.6109–6120, l.6143–6157), then casts 47804 (l.6161), whose own list has no m_runesState; effect 1
  // takes the mask after effect 0 and readies the unholy runes, then returns (l.6146–6148); SPELL_GO carries that mask and now.
  const afterEffect0 = runesStateOf(got, RUNE_TEST_SPELL);
  assert.deepEqual(got, [
    { t: undefined, e: "powerUpdate", unit: dk.id, power: 6, value: 250 },
    { t: undefined, e: "runes", unit: dk.id, spell: RUNE_TEST_SPELL, before: 0, after: afterEffect0, passed: [] },
    { t: undefined, e: "spell", unit: dk.id, spell: RUNE_TEST_SPELL, target: dk.id },
    { t: undefined, e: "runes", unit: dk.id, spell: EMPOWER_RUNE_WEAPON, before: afterEffect0, after: 0b111111, passed: [] },
    { t: undefined, e: "spell", unit: dk.id, spell: EMPOWER_RUNE_WEAPON, target: dk.id },
  ]);
  // Effect 0: both blood runes (its count) and both frost runes; the unholy ones wait for effect 1.
  assert.equal(afterEffect0, 0b110011);
});

const runesStateOf = (events: { e: string; spell?: number; after?: number }[], spell: number): number => events.find((e) => e.e === "runes" && e.spell === spell)!.after!;
