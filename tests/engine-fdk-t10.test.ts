// S12a2 Task 7: the Death Knight T10 Melee 4P bonus 70656 (spell_dk_advantage_t10_4p) and its Advantage 70657, a held physical
// MOD_DAMAGE_PERCENT_DONE 79 folded into the weapons' TOTAL_PCT (character/held.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, heldOf, scripted } from "./frost-helpers.ts";

const T10_4P = 70656, ADVANTAGE = 70657, FROST_STRIKE = 55268, OBLITERATE = 51425;

/** Every rune on cooldown but those `ready` says. */
function runesOnCooldown(lab: ReturnType<typeof frostLab>, ready: (base: number, i: number) => boolean) {
  casterState(lab.dk)!.runes!.runes.forEach((r, i) => { r.readyAt = ready(r.base, i) ? 0 : 10_000; });
}

test("Frost Strike with every rune on cooldown gives Advantage; with one ready, none (spell_dk_advantage_t10_4p, DK l.1016–1030)", () => {
  for (const oneReady of [false, true]) {
    const lab = frostLab(castSequence([FROST_STRIKE]), { keep: [T10_4P], enable: true });
    lab.dk.power = 1000;
    runesOnCooldown(lab, (_b, i) => oneReady && i === 0);
    run(lab.world, 100, lab.systems);
    assert.equal(!!heldOf(lab.dk, ADVANTAGE), !oneReady);
  }
});

test("the cast's own runes count as spent (TakePower S l.4072 before the cast-phase procs S l.4144)", () => {
  const lab = frostLab(castSequence([OBLITERATE]), { keep: [T10_4P], enable: true });
  let frost = false, unholy = false;
  runesOnCooldown(lab, (base) => (base === RUNE.FROST && !frost ? (frost = true) : base === RUNE.UNHOLY && !unholy ? (unholy = true) : false));
  run(lab.world, 100, lab.systems);
  assert.ok(heldOf(lab.dk, ADVANTAGE));
});

// Once per strike [Fable, 6 Dec 2026, correcting the first draft]: a physical strike through the weapon's TOTAL_PCT (U l.11808–11844);
// a non-physical one (Frost Strike) through MeleeDamageBonusDone only (U l.10024–10026), because its weapon damage is computed without
// TOTAL_PCT (CalculateDamage(…, isPhysical) SE l.3839–3843, totalPct 1.0 StatSystem.cpp l.582) and its bonuses are scaled by TOTAL_PCT
// only for a physical strike (SE l.3809–3831).
test("Advantage: +3 % once per strike: Obliterate through the weapon's TOTAL_PCT, Frost Strike on the frost path only", () => {
  const strike = (id: number, held: boolean) => {
    // A runner (enable): held.ts folds a held aura only for a unit with the runner's caster state (refreshHeld).
    const lab = frostLab(undefined, { enable: true });
    const before = lab.dk.sheet!.mainHand!.totalPct;
    if (held) castTriggered(lab.world, lab.dk, lab.dk, ADVANTAGE, 0);
    if (held) assert.ok(Math.abs(lab.dk.sheet!.mainHand!.totalPct / before - 1.03) < 1e-6);
    return weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(id), { spell: id, applied: [] }, scripted(0.5));
  };
  const ob = [strike(OBLITERATE, false), strike(OBLITERATE, true)], fs = [strike(FROST_STRIKE, false), strike(FROST_STRIKE, true)];
  assert.ok(Math.abs(ob[1]! - ob[0]! * 1.03) <= 1, `Obliterate ${ob[0]} → ${ob[1]}`);
  assert.ok(Math.abs(fs[1]! - fs[0]! * 1.03) <= 1, `Frost Strike ${fs[0]} → ${fs[1]} (once, not 1.03²)`);
});
