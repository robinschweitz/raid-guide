// S7a1 Task 3: Power Word: Shield 48066 (PRI l.660–768), Weakened Soul 6788 from the precast (S l.9172–9180, DoTriggersOnSpellHit
// S l.3363–3376), the exclusions (S l.6005–6006, SI l.1860–1861). On a runner victim (Valdris) and a model victim (Teresa).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { canCast, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingPowerOf, levelPenalty } from "../src/engine/spells/heal.ts";
import { OP, addPct, applyModF } from "../src/engine/spells/mods.ts";
import { auraScripts, spellScripts } from "../src/engine/spells/hooks.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PWS = 48066, WEAKENED_SOUL = 6788;
const f = Math.fround;

/** CalculateSpellAmount (PRI l.660–699) from the test's side, for Stalorent's sheet: base with ALL_EFFECTS, the bonus, the two AddPcts. */
function expectedAmount(priest: Parameters<typeof healingPowerOf>[0]): number {
  const spell = spellInfo(PWS);
  // Effect 0's base points 2230 and 9 per level between the spell's levels 80 and 84 (SI l.419–430): + 9 × (80 − 80) at level 80.
  const e0 = spell.effects[0]!;
  assert.equal(spell.cast.baseLevel, 80);
  const base = Math.trunc(applyModF(priest, spell, OP.ALL_EFFECTS, e0.points + e0.perLevel * (priest.level - spell.cast.baseLevel)));
  let bonus = f(0.8068 + f(40 / 100));
  bonus = f(bonus * healingPowerOf(priest, spell));
  bonus = applyModF(priest, spell, OP.EFFECT1, applyModF(priest, spell, OP.ALL_EFFECTS, bonus));
  bonus = f(bonus * levelPenalty(priest, spell));
  let amount = base + Math.trunc(bonus);
  amount = addPct(amount, 5, true); // Twin Disciplines 52803
  amount = addPct(amount, 4, true); // Focused Power 33190's MOD_HEALING_DONE_PERCENT
  return amount;
}

for (const who of ["tank", "model"] as const) {
  test(`PW:S on the ${who}: CalculateSpellAmount's amount, 30 s, then Weakened Soul 15 s from her (the precast after the aura)`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true });
    const target = l[who];
    l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PWS, target: target.id }])));
    run(l.world, 100, l.systems);
    const shield = heldOf(target, PWS, l.priest)!;
    assert.ok(shield, "PW:S held");
    assert.equal(shield.until - shield.since!, 30_000);
    assert.equal(shield.amounts![0], expectedAmount(l.priest));
    const ws = heldOf(target, WEAKENED_SOUL, l.priest)!;
    assert.ok(ws, "Weakened Soul held");
    assert.equal(ws.until - ws.since!, 15_000);
    assert.ok(target.auras.indexOf(shield) < target.auras.indexOf(ws), "the shield first: DoTriggersOnSpellHit after the effects");
  });
}

test("Weakened Soul refuses a second PW:S at its holder: TARGET_AURASTATE ('aura'), from any priest (SI l.1860–1861)", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  // Without the shield (so that the bounce check cannot refuse), Weakened Soul alone refuses.
  l.tank.auras = l.tank.auras.filter((a) => a.spell !== PWS);
  casterState(l.priest)!.gcd = {};
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), "aura");
  // Another caster's Weakened Soul refuses too (HasAura of any caster).
  l.tank.auras = l.tank.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), null);
  applyAura(l.world, l.tank, l.tank, spellInfo(WEAKENED_SOUL), l.world.time, unitRng(l.world, l.tank));
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), "aura");
});

test("PW:S's cooldown is 0 (4 s category recovery − Soul Warding's 4 s): a second PW:S at another target after the GCD", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }, { spell: PWS, target: l.model.id }]));
  run(l.world, 1600, l.systems);
  assert.ok(heldOf(l.model, PWS, l.priest), "the second shield at 1.5 s");
});

test("AURA_BOUNCED: a held PW:S with more left than the new amount refuses ('aura'; checkCastResults SPELL_FAILED_AURA_BOUNCED)", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const shield = heldOf(l.tank, PWS)!;
  l.tank.auras = l.tank.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  shield.amounts = { 0: expectedAmount(l.priest) + 1 };
  casterState(l.priest)!.gcd = {};
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), "aura");
  assert.equal(spellScripts["spell_pri_power_word_shield"]!.checkCastResults!.aura, "SPELL_FAILED_AURA_BOUNCED");
  shield.amounts = { 0: expectedAmount(l.priest) };
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), null, "equal does not bounce (>)");
});

test("the shield absorbs on the model and on the runner, and goes at 0", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PWS, target: l.model.id }, { spell: PWS, target: l.tank.id }])));
  run(l.world, 1600, l.systems);
  for (const target of [l.model, l.tank]) {
    const shield = heldOf(target, PWS, l.priest)!;
    const amount = shield.amounts![0]!;
    dealDamage(l.world, l.dummy, target, 0, 10);
    assert.ok(shield.amounts![0]! < amount, `${target.name}'s shield counts down`);
    dealDamage(l.world, l.dummy, target, 0, 100_000);
    assert.equal(heldOf(target, PWS), undefined, `${target.name}'s shield went at 0`);
  }
});

test("Reflective Shield (AfterEffectAbsorb, PRI l.717–732): the premade lacks 33201, so a break reflects nothing; the holder's own hit returns at once", () => {
  const hook = auraScripts["spell_pri_power_word_shield"]!.afterAbsorb![0]!;
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const call = { world: l.world, holder: l.tank, held: heldOf(l.tank, PWS)!, spell: PWS, i: 0, damage: 10, school: 1, source: null, kind: "melee" as const, at: l.world.time };
  const from = l.world.events.length;
  hook({ ...call, attacker: l.dummy }, 10);
  hook({ ...call, attacker: l.tank }, 10);
  assert.equal(l.world.events.length, from, "nothing cast");
});

test("the exclusions read the export: 48066's excludeTargetAuraSpell is 6788; Divine Protection 498's excludeCasterAuraSpell is 61988", () => {
  assert.equal(spellInfo(PWS).cast.excludeTargetAuraSpell, WEAKENED_SOUL);
  assert.equal(spellInfo(498).cast.excludeCasterAuraSpell, 61988);
});
