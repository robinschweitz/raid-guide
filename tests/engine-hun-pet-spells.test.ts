// tests/engine-hun-pet-spells.test.ts
// S8a2 Task 7: the wolf's Bite (spell_bonus_data 52474; SpellDamageBonusDone U l.8536–8708, SpellBaseDamageBonusDone l.8847–8879), autocast
// (PetAI::UpdateAI PAI l.218–373, Spell::CanAutoCast S l.7298–7345), Growl and Cower off [Q 2], the active talents [Q 5], Call of the Wild
// (spell_hun_target_self_and_pet HUN l.1341–1362).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";

const BITE = 52474, GROWL = 61676, COWER = 1742, DASH = 61684, RABID = 53401, CALL_OF_THE_WILD = 53434, FURIOUS_HOWL = 64495;

const AUTOCASTS: ReadonlySet<number> = new Set([BITE, GROWL, COWER, DASH, RABID, CALL_OF_THE_WILD, FURIOUS_HOWL]);
/** The wolf's casts of its own spells (its triggered Rabid Power and Culling the Herd left out). */
const petCasts = (l: ReturnType<typeof hunterLab>) => (l.world.events.filter((e) => e.e === "spell" && e.unit === l.pet!.id) as { t: number; spell: number; target: number | null }[]).filter((e) => AUTOCASTS.has(e.spell));

test("Bite at the roll 118: 281 before armour (no spell power: SpellBaseDamageBonusDone of a pet takes MOD_DAMAGE_DONE of the school)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  // DoneTotal int32(0.07 × 1758) = 123; the pet's 825 is MOD_DAMAGE_DONE of the magic schools (34902 e2, misc 126), none physical:
  // (118 + 123) × Combat Experience 17223's 1.05 × Spiked Collar 53184's 1.09 × Focused Fire 35061's 1.02 (the wolf holds its own area aura,
  // S8a2 Task 10) = 281.3 → 281.
  assert.equal(damageDone(l.world, l.pet!, l.dummy, spellInfo(BITE), 0, 118, "direct"), 281);
});

test("the wolf autocasts Bite, Dash, Rabid, Call of the Wild and Furious Howl in combat, never Growl or Cower", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  run(l.world, 20000, l.systems);
  const casts = petCasts(l).map((e) => e.spell);
  for (const id of [BITE, DASH, RABID, CALL_OF_THE_WILD, FURIOUS_HOWL]) assert.ok(casts.includes(id), `cast ${id}`);
  assert.ok(!casts.includes(GROWL) && !casts.includes(COWER));
  // Once each within its cooldown (Dash 32 s, Rabid 45 s, Call of the Wild 5 min, Furious Howl 40 s).
  for (const id of [DASH, RABID, CALL_OF_THE_WILD, FURIOUS_HOWL]) assert.equal(casts.filter((c) => c === id).length, 1, `${id} once`);
  // Bite at its victim; the rest carry no unit target (InitExplicitTargets S l.773–783 drops the ally CanAutoCast chose: none of them has a
  // unit in its explicit target mask), so the wolf stands in.
  for (const e of petCasts(l)) assert.equal(e.target, e.spell === BITE ? l.dummy.id : l.pet!.id);
});

test("one autocast per update: the four buffs (no StartRecoveryCategory) at four steps in a row, then Bite at its victim", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  run(l.world, 20000, l.systems);
  const casts = petCasts(l);
  const times = casts.map((e) => e.t);
  assert.equal(new Set(times).size, times.length, "never two in one step");
  const buffs = casts.filter((e) => e.spell !== BITE).map((e) => e.t);
  assert.deepEqual(buffs, [buffs[0]!, buffs[0]! + 50, buffs[0]! + 100, buffs[0]! + 150]);
  assert.ok(casts.find((e) => e.spell === BITE)!.t > buffs[3]!);
});

test("Call of the Wild reaches the wolf and its owner only (spell_hun_target_self_and_pet): +10 % RAP on Ocnan", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  const before = l.hunter.sheet!.rangedAttackPower;
  for (let t = 0; t < 20000 && !l.hunter.auras.some((a) => a.spell === CALL_OF_THE_WILD); t += 50) run(l.world, 50, l.systems);
  assert.ok(l.pet!.auras.some((a) => a.spell === CALL_OF_THE_WILD && a.source === l.pet!.id));
  assert.ok(l.hunter.auras.some((a) => a.spell === CALL_OF_THE_WILD && a.source === l.pet!.id));
  assert.equal(l.dummy.auras.some((a) => a.spell === CALL_OF_THE_WILD), false);
  // MOD_RANGED_ATTACK_POWER_PCT 167 +10 folds into the RAP multiplier (UNIT_MOD_ATTACK_POWER_RANGED TOTAL_PCT, SS l.335–420).
  const fields = l.hunter.sheet!.rangedAttackPowerFields;
  assert.ok(l.hunter.sheet!.rangedAttackPower > before);
  assert.equal(l.hunter.sheet!.rangedAttackPower, Math.trunc(Math.fround(Math.fround(fields.base + fields.mods) * Math.fround(1 + fields.multiplier))));
});

test("the pet's GCD takes no GLOBAL_COOLDOWN spell mod of its owner (TriggerGlobalCooldown S l.9289–9291: a player's own spells)", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  // A GLOBAL_COOLDOWN −500 mod on Ocnan with the class mask of Marked for Death 53246's effect 0 (which holds Bite's flag [1] 0x10000000): his
  // spell mods reach the wolf's other ops (mods.ts spellModsOf), not its GCD.
  const sheet = l.hunter.sheet!;
  l.hunter.sheet = { ...sheet, auraEffects: [...sheet.auraEffects, { spell: 53246, i: 0, aura: 107, misc: 21, miscB: 0, amount: -500 }] };
  for (let t = 0; t < 5000 && !petCasts(l).some((e) => e.spell === BITE); t += 50) run(l.world, 50, l.systems);
  const bite = petCasts(l).find((e) => e.spell === BITE)!;
  assert.equal(casterState(l.pet!)!.gcd[spellInfo(BITE).cast.gcdCategory], bite.t + 1500);
});

test("Rabid: the wolf's white hits stack Rabid Power 53403 (+5 % AP each, folded: HandleAuraModAttackPowerPercent SAE l.4945–4960)", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  run(l.world, 12000, l.systems);
  const power = l.pet!.auras.find((a) => a.spell === 53403);
  assert.ok(power && (power.stacks ?? 1) >= 2, `stacks ${power?.stacks}`);
  // Call of the Wild's ×1.10 and Rabid Power's ×(1 + 5 × stacks %), each an ApplyStatPctModifier on UNIT_MOD_ATTACK_POWER's TOTAL_PCT
  // (Guardian::UpdateAttackPowerAndDamage reads it as the multiplier).
  assert.ok(l.pet!.auras.some((a) => a.spell === CALL_OF_THE_WILD));
  const multiplier = l.pet!.sheet!.attackPowerFields.multiplier;
  assert.ok(Math.abs(multiplier - (1.1 * (1 + 0.05 * (power!.stacks ?? 1)) - 1)) < 1e-6, `multiplier ${multiplier}`);
});

test("Culling the Herd: every melee-class hit of the wolf (no spell_proc row: the DBC's hit mask defaults to normal and crit, SpellMgr l.941–950) gives it and Ocnan 70893, +3 %", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  for (let t = 0; t < 5000 && !petCasts(l).some((e) => e.spell === BITE); t += 50) run(l.world, 50, l.systems);
  const bite = petCasts(l).find((e) => e.spell === BITE)!;
  for (const u of [l.pet!, l.hunter]) {
    const held = u.auras.find((a) => a.spell === 70893);
    assert.ok(held && held.until === bite.t + 10000 && held.amounts?.[0] === 3, `${u.name}: ${JSON.stringify(held)}`);
  }
  // Furious Howl is of the melee damage class too (PROC_FLAG_DONE_SPELL_MELEE_DMG_CLASS, Spell::prepareDataForTriggerSystem), its hits
  // NO_DMG_HEAL with PROC_HIT_NORMAL: it procs Culling the Herd once per target before the first Bite.
  const howl = petCasts(l).find((e) => e.spell === FURIOUS_HOWL)!;
  const early = l.world.events.filter((e) => e.e === "spell" && e.unit === l.pet!.id && e.spell === 70893 && e.t === howl.t);
  assert.equal(early.length, 2);
});

test("with a second player in Ocnan's subgroup, Call of the Wild and Furious Howl stay on the wolf and Ocnan (HUN l.1350–1356)", () => {
  const l = hunterLab(castSequence([49045]), { pet: true, enable: true });
  const sheet = hunterSheet([]);
  const mate = addUnit(l.world, { kind: "player", name: "Mate", cls: "hunter", role: "hunter", pos: { x: 1, y: 3 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  run(l.world, 3000, l.systems);
  for (const id of [CALL_OF_THE_WILD, FURIOUS_HOWL]) {
    assert.ok(l.hunter.auras.some((a) => a.spell === id) && l.pet!.auras.some((a) => a.spell === id), `${id} on both`);
    assert.equal(mate.auras.some((a) => a.spell === id), false, `${id} not on the mate`);
  }
});
