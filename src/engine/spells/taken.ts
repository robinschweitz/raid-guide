// A runner unit's taken path for damage and heals from outside the runner (stage S2c1): a boss module's spells (bosses/*/script.ts
// through combat.ts dealDamage), and the bots' models (bots.ts: their damage, a charmed model's stand-in through combat.ts strike).
// A creature's white swing and a module's melee spell at a player are melee.ts's (creatureSwing, creatureSpellStrike: their
// exact rolls, taken step, absorbs and procs, S2c1 Tasks 6 and 7), not this path's. The module's amount is its
// [I] figure, rounded once to the integer a script would pass; then AzerothCore's taken steps as the runner's own casts take
// them:
// - SpellDamageBonusTaken (U l.8710, damage.ts damageTaken) for a spell's direct damage (EffectSchoolDMG SE l.684, EffectHealthLeech
//   SE l.1718) or a periodic tick (SAE PeriodicTick, SPELL_DIRECT_DAMAGE or DOT);
// - MeleeDamageBonusTaken (U l.10154, melee.ts meleeDamageTaken) for a weapon-damage spell (EffectWeaponDmg SE l.3873, with the
//   spell) and for a model's or a charmed model's stand-in [I] hit (spell 0, the white swing's CalculateMeleeDamage U l.1772, no spell);
// - the absorbs (CalcAbsorbResist U l.2344–2490, absorb.ts), DealDamage (combat.ts applyDamage), the victim's taken procs
//   (procs.ts procModuleHit for a spell, procModelMelee for a model's [I] hit: the white swing's victim side).
// The attacker's own done steps are the module's (its figure): a creature's done auras are not built (an error where met).
// combat.ts reaches these through spells/hooks.ts takenHooks, which runner.ts sets.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { applyDamage, type DamageExtra } from "../combat.ts";
import { moduleSpellInfo, WEAPON_EFFECTS } from "./data.ts";
import { isPeriodicDamage, moduleAoeAtPet } from "./aoe.ts";
import { controlledByPlayer } from "../pet.ts";
import { damageTaken } from "./damage.ts";
import { meleeDamageTaken } from "./melee.ts";
import { absorbDamage, type DamageKind } from "./absorb.ts";
import { modelHealingTaken } from "./heal.ts";
import { procModelMelee, procModuleHit } from "./procs.ts";
import type { HitOpts } from "./hooks.ts";
import { auraEffectsOf } from "./mods.ts";

/** SPELL_AURA_MOD_ATTACKER_SPELL_HIT_CHANCE (SpellAuraDefines.h l.249). */
const ATTACKER_SPELL_HIT_CHANCE = 186;
/** SPELL_AURA_DEFLECT_SPELLS (SpellAuraDefines.h l.350). */
const DEFLECT_SPELLS = 287;
/** SPELL_AURA_REFLECT_SPELLS 28 and REFLECT_SPELLS_SCHOOL 74 (SpellAuraDefines.h l.91, l.137): Spell Reflection 23920. */
const REFLECT_SPELLS = 28, REFLECT_SPELLS_SCHOOL = 74;
/** SpellHitResult's reflect chance (O l.3715–3716): every REFLECT_SPELLS amount plus the REFLECT_SPELLS_SCHOOL amounts whose misc holds the school. */
const reflectChance = (victim: Unit, school: number): number =>
  auraEffectsOf(victim).reduce((sum, e) => sum + (e.aura === REFLECT_SPELLS || (e.aura === REFLECT_SPELLS_SCHOOL && (e.misc & school) !== 0) ? e.amount : 0), 0);

/** A module spell whose damage is a periodic aura's tick (aoe.ts), re-exported here. */
export { isPeriodicDamage };

/** Damage from a module (a spell of MODULE_DAMAGE, or 0 for a model's or a charmed model's stand-in [I] hit) on a runner unit. */
export function moduleDamage(world: World, source: Unit, victim: Unit, spell: number, amount: number, extra: DamageExtra, opts: HitOpts = {}): void {
  if (!victim.alive) return;
  const base = Math.round(amount);
  if (base <= 0) return;
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  // SPELL_AURA_DEFLECT_SPELLS 287 (Deterrence 19263, S8a2 Task 14) is read by the hit rolls, MeleeSpellHitResult's ranged part (U l.3404–3418) and
  // MagicSpellHitResult (O l.3668–3675), from the front; a module's spell hit is the module's own [I] figure, so a held deflect would be
  // skipped: not built, an error. A periodic tick is not this roll's: an APPLY_AURA tick rolls nothing, a persistent area's tick its own
  // SpellHitResult with the deflect (SAE l.6318–6321; combat.ts dealDamage, rolls.ts persistentAreaTickHit).
  if (info && !extra.tick && !isPeriodicDamage(info) && auraEffectsOf(victim).some((e) => e.aura === DEFLECT_SPELLS && e.amount !== 0))
    throw new Error(`${source.name}'s spell ${spell} at ${victim.name}, who holds DEFLECT_SPELLS: the module's hit roll with the deflect (U l.3404–3418, O l.3668–3675) is not built`);
  // MOD_ATTACKER_SPELL_HIT_CHANCE 186 of the spell's school (MagicSpellHitResult O l.3600–3601: modHitChance += the victim's
  // GetTotalAuraModifierByMiscMask, then HitChance capped at 10000, l.3621–3624) likewise. The module's figure lands every hit [I], the top of
  // that roll: a sum above 0 (Misery 33198's +3 % on a dominated player a Shadow Priest's spells reached, 17 Dec 2026) only raises the chance
  // toward it and changes nothing here. A sum below 0 (Cloak of Shadows 31224's −90 %, the rogues, 11 Dec 2026; its 35729 school immunity
  // stops the magic ones before here) would make the module's spell miss: an error for a direct module spell at such a holder.
  if (info && !extra.tick && !isPeriodicDamage(info) && auraEffectsOf(victim).reduce((sum, e) => sum + (e.aura === ATTACKER_SPELL_HIT_CHANCE && (e.misc & info.school) !== 0 ? e.amount : 0), 0) < 0)
    throw new Error(`${source.name}'s spell ${spell} at ${victim.name}, who holds MOD_ATTACKER_SPELL_HIT_CHANCE below 0: the module's hit roll with it (O l.3600–3624) is not built`);
  // Spell Reflection (SpellHitResult's reflect roll, O l.3792–3803, for a reflectable spell: Spell::m_canReflect, S l.~600) is the hit roll's
  // too: not built, an error for a direct module spell at a holder (the warriors, 11 Dec 2026; docs/GAPS.md).
  // SpellHitResult rolls only for a reflect chance above 0 (O l.3714–3719: GetTotalAuraModifier(REFLECT_SPELLS) + the REFLECT_SPELLS_SCHOOL
  // amounts of the spell's school): a Fire or Frost Ward without Frost Warding holds a 0 % reflect (17 Dec 2026) and rolls nothing.
  if (info && !extra.tick && !isPeriodicDamage(info) && reflectChance(victim, info.school) > 0)
    throw new Error(`${source.name}'s spell ${spell} at ${victim.name}, who holds a reflect aura: the reflect roll (O l.3792–3803) is not built`);
  // DOT for a periodic aura's spell or a tick, SPELL_DIRECT_DAMAGE for a direct spell, DIRECT_DAMAGE for a model's hit.
  const kind: DamageKind = info === null ? "melee" : extra.tick || isPeriodicDamage(info) ? "dot" : "direct";
  // A model's hit is physical (SPELL_SCHOOL_MASK_NORMAL, the white swing's).
  const school = info?.school ?? 1;
  const taken = info === null ? meleeDamageTaken(world, source, victim, base, 0, null, school)
    : kind !== "dot" && info.effects.some((e) => WEAPON_EFFECTS.has(e.effect)) ? meleeDamageTaken(world, source, victim, base, 0, info, school)
      : damageTaken(source, victim, info, base, kind === "dot" ? "dot" : "direct");
  // A module's area spell at a pet: an NPC's AoE (CalculateAOEDamageReduction after the taken step, S l.8719–8730, SAE l.6396–6405; aoe.ts).
  const damage = moduleAoeAtPet(victim, info, kind === "dot", taken, !controlledByPlayer(world, source));
  const ab = damage > 0 ? absorbDamage(world, source, victim, damage, school, info, kind, world.time) : { damage, absorbed: 0 };
  applyDamage(world, source, victim, spell, ab.damage, { ...extra, ...(ab.absorbed ? { absorbed: ab.absorbed } : {}) });
  // The module's crit (extra.crit) is the hit's: PROC_HIT_CRITICAL in place of NORMAL (DamageInfo U l.174–177 for a melee hit, l.250–253 for
  // a spell's; S7a2 Task 11: Focused Will's crit taken).
  const crit = extra.crit === true;
  if (info) procModuleHit(world, source, victim, info, { damage: ab.damage, absorbed: ab.absorbed, periodic: kind === "dot", crit }, world.time);
  // A model's landed hit: the victim's white-swing taken procs (procs.ts procModelMelee).
  else if (ab.damage > 0 || ab.absorbed) procModelMelee(world, source, victim, { damage: ab.damage, absorbed: ab.absorbed, crit }, world.time, opts);
}

/** A model's heal (spell 0, bots.ts) on a runner unit: SpellHealingBonusTaken's part that needs no spell (heal.ts modelHealingTaken). */
export function modelHeal(world: World, source: Unit, victim: Unit, spell: number, amount: number): void {
  if (spell !== 0) throw new Error(`${source.name}'s heal ${spell} on the runner unit ${victim.name}: a module's heal on a player is not built`);
  if (!victim.alive) return;
  const base = Math.round(amount);
  if (base <= 0) return;
  const healed = Math.min(victim.maxHp - victim.hp, modelHealingTaken(victim, base));
  if (healed <= 0) return;
  victim.hp += healed;
  emit(world, { e: "heal", source: source.id, unit: victim.id, spell: 0, amount: healed });
}
