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
import { applyDamage, removeAuraEntry, type DamageExtra } from "../combat.ts";
import { next, unitRng } from "../rng.ts";
import { ATTR, DMG_CLASS, EFFECT, hasAttr, moduleSpellInfo, recordOf, WEAPON_EFFECTS, type SpellInfo } from "./data.ts";
import { magicTickHit, rollSpellResist } from "./rolls.ts";
import { isImmuneToSpell } from "./immunity.ts";
import { isPeriodicDamage, moduleAoeAtPet } from "./aoe.ts";
import { controlledByPlayer } from "../pet.ts";
import { damageTaken } from "./damage.ts";
import { creatureRangedSpellHit, creatureSpellHit, meleeDamageTaken } from "./melee.ts";
import { absorbDamage, type DamageKind } from "./absorb.ts";
import { healingTaken, modelHealingTaken } from "./heal.ts";
import { procModelMelee, procModuleHit } from "./procs.ts";
import type { HitOpts } from "./hooks.ts";
import { AURA, auraEffectsOf } from "./mods.ts";

/** SPELL_AURA_MOD_ATTACKER_SPELL_HIT_CHANCE (SpellAuraDefines.h l.249). */
const ATTACKER_SPELL_HIT_CHANCE = 186;
/** SPELL_AURA_DEFLECT_SPELLS (SpellAuraDefines.h l.350). */
const DEFLECT_SPELLS = 287;
/** SPELL_AURA_REFLECT_SPELLS 28 and REFLECT_SPELLS_SCHOOL 74 (SpellAuraDefines.h l.91, l.137): Spell Reflection 23920. */
const REFLECT_SPELLS = 28, REFLECT_SPELLS_SCHOOL = 74;
/** SpellHitResult's reflect chance (O l.3715–3716): every REFLECT_SPELLS amount plus the REFLECT_SPELLS_SCHOOL amounts whose misc holds the school. */
const reflectChance = (victim: Unit, school: number): number =>
  auraEffectsOf(victim).reduce((sum, e) => sum + (e.aura === REFLECT_SPELLS || (e.aura === REFLECT_SPELLS_SCHOOL && (e.misc & school) !== 0) ? e.amount : 0), 0);

/**
 * A direct module spell's SpellHitResult (O l.3726–3747) at a holder of an aura the roll turns on, "hit" at every other victim (the module's
 * figure lands every hit [I]: the top of the roll, so that a raised chance changes nothing: Misery 33198's +3 %):
 * - Deterrence 19263: DEFLECT_SPELLS 287 (MagicSpellHitResult l.3668–3675, MeleeSpellHitResult's ranged part U l.3404–3418) from the front;
 *   the melee class (Bone Storm 69075) reads no deflect but its MOD_PARRY_PERCENT, folded in the sheet (melee.ts creatureSpellHit);
 * - Cloak of Shadows 31224: MOD_ATTACKER_SPELL_HIT_CHANCE 186 of the spell's school, a sum below 0 (l.3600–3601), in the magic roll only.
 * SPELL_DAMAGE_CLASS_NONE (l.3731–3743): a class family's spell hits, and one with an effect other than school damage or PERIODIC_DAMAGE; the
 * others roll the magic class's.
 */
function holderHitRoll(world: World, source: Unit, victim: Unit, info: SpellInfo): "hit" | "miss" | "dodge" | "parry" | "resist" | "deflect" {
  const deflects = auraEffectsOf(victim).some((e) => e.aura === DEFLECT_SPELLS && e.amount !== 0);
  const magic = info.cast.dmgClass === DMG_CLASS.MAGIC || (info.cast.dmgClass === DMG_CLASS.NONE && !info.family
    && info.effects.every((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.aura === AURA.PERIODIC_DAMAGE));
  const shunned = magic && auraEffectsOf(victim).reduce((sum, e) => sum + (e.aura === ATTACKER_SPELL_HIT_CHANCE && (e.misc & info.school) !== 0 ? e.amount : 0), 0) < 0;
  if ((!deflects && !shunned) || hasAttr(info, ATTR.ALWAYS_HIT)) return "hit";
  const rng = unitRng(world, source);
  if (magic) return magicTickHit(world, rng, source, victim, info);
  if (info.cast.dmgClass === DMG_CLASS.RANGED) return creatureRangedSpellHit(world, rng, source, victim, info);
  if (info.cast.dmgClass === DMG_CLASS.MELEE) return creatureSpellHit(world, rng, source, victim, info) as "hit" | "miss" | "dodge" | "parry";
  return "hit";
}

/** SPELL_ATTR0_IS_ABILITY 0x10, SPELL_ATTR0_NO_IMMUNITIES 0x20000000, SPELL_ATTR1_NO_REFLECTION 0x80 (SharedDefines.h l.374, l.399, l.414). */
const IS_ABILITY = 0x10, NO_IMMUNITIES = 0x20000000, NO_REFLECTION = { ex: 1, bit: 0x80 };
/**
 * The reflect part of SpellHitResult (O l.3712–3724) of a direct module spell of `amount` damage: rolled only for a spell that can be
 * reflected (Spell::m_canReflect S l.720–722: the magic class, no ability, without NO_REFLECTION and NO_IMMUNITIES; a module's damage spell is
 * neither passive nor positive: Deathchill Blast 70906, of the bosses' spells here) at a reflect chance above 0, roll_chance_i (one irand(0,
 * 99)). Reflected: the victim takes nothing and its reflect aura's charge goes (ReflectEvent's PROC_EX_REFLECT S l.8601–8607; the generated
 * proc entry's PROC_HIT_REFLECT, SpellMgr.cpp l.2283–2288: an aura with charges loses one), and the spell does its effects on its caster
 * (S l.2488–2501, l.2710–2721: SpellHitResult at itself a hit, immunity aside), here at once: the module's spells have no travel time [I].
 */
function reflected(world: World, source: Unit, victim: Unit, info: SpellInfo, amount: number): boolean {
  if (info.cast.dmgClass !== DMG_CLASS.MAGIC || (info.attributes & (IS_ABILITY | NO_IMMUNITIES)) !== 0 || hasAttr(info, NO_REFLECTION)) return false;
  const chance = reflectChance(victim, info.school);
  if (chance <= 0 || chance <= Math.floor(next(unitRng(world, source)) * 100)) return false;
  emit(world, { e: "miss", source: source.id, unit: victim.id, spell: info.id, outcome: "reflect" });
  for (const held of [...victim.auras]) {
    if (held.charges === undefined || !recordOf(held.spell)?.effects.some((e) => e.aura === REFLECT_SPELLS || (e.aura === REFLECT_SPELLS_SCHOOL && (e.misc & info.school) !== 0))) continue;
    held.charges -= 1;
    if (held.charges <= 0) removeAuraEntry(world, victim, held, "expire");
  }
  if (source.alive && !isImmuneToSpell(world, source, info, source)) applyDamage(world, source, source, info.id, damageTaken(source, source, info, amount, "direct", world.profile));
  return true;
}

/** A module spell whose damage is a periodic aura's tick (aoe.ts), re-exported here. */
export { isPeriodicDamage };

/**
 * Mutated Plague's damage has SPELL_ATTR4_NO_CAST_LOG by correction (SpellInfoCorrections.cpp l.2969–2973): never resisted; in the logs 0 of
 * 4,350 ticks were. Nor were 619 of Unbound Plague's on Rising Gods (72855, 72856); its record has no such attribute.
 */
const NEVER_RESISTED: ReadonlySet<number> = new Set([72454]), NEVER_RESISTED_RG: ReadonlySet<number> = new Set([70911]);
const NO_CAST_LOG = { ex: 4, bit: 0x00000001 };
/** The effects and auras of damage a binary spell may not have beside another (SpellMgr.cpp l.3441–3492). */
const PLAIN_EFFECTS: ReadonlySet<number> = new Set([2, 17, 31, 32, 58, 64, 121, 142]), PLAIN_AURAS: ReadonlySet<number> = new Set([3, 4, 53, 62, 89, 226]);
const AURA_CARRIERS: ReadonlySet<number> = new Set([6, 27, 35, 65, 119, 128, 129, 143]);
/**
 * Whether a module's spell takes the partial resist (U l.2359): not with NO_CAST_LOG, nor in AzerothCore a binary one (SPELL_ATTR0_CU_BINARY_SPELL:
 * an effect besides the damage, SpellMgr.cpp l.3441–3492; its zero-value effects, which do not count, are not told apart [I]). On Rising Gods
 * such spells are resisted in part as any other: Frostbolt Volley, which slows, by 15–23 % in the logs.
 */
function resistible(world: World, info: SpellInfo): boolean {
  if (NEVER_RESISTED.has(info.id) || hasAttr(info, NO_CAST_LOG)) return false;
  if (world.profile === "rising-gods") return !NEVER_RESISTED_RG.has(info.id);
  if (hasAttr(info, ATTR.ALWAYS_HIT)) return true;
  return info.effects.every((e) => !e.effect || PLAIN_EFFECTS.has(e.effect) || (AURA_CARRIERS.has(e.effect) && PLAIN_AURAS.has(e.aura)));
}

/** Damage from a module (a spell of MODULE_DAMAGE, or 0 for a model's or a charmed model's stand-in [I] hit) on a runner unit. */
export function moduleDamage(world: World, source: Unit, victim: Unit, spell: number, amount: number, extra: DamageExtra, opts: HitOpts = {}): void {
  if (!victim.alive) return;
  const base = Math.round(amount);
  if (base <= 0) return;
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  // The hit roll of a direct module spell. The module's figure lands every hit [I] (docs/GAPS.md), but at a holder of an aura whose whole point
  // is this roll it is the server's own: SpellHitResult (O l.3689–3748) first reflects, then rolls by damage class. A periodic tick is not
  // here: an APPLY_AURA tick rolls nothing, a persistent area's its own SpellHitResult (SAE l.6318–6321; combat.ts dealDamage).
  if (info && !extra.tick && !isPeriodicDamage(info)) {
    if (reflected(world, source, victim, info, base)) return;
    const result = holderHitRoll(world, source, victim, info);
    if (result !== "hit") {
      emit(world, { e: "miss", source: source.id, unit: victim.id, spell, ...(result !== "miss" ? { outcome: result } : {}) });
      procModuleHit(world, source, victim, info, { damage: 0, absorbed: 0, periodic: false, result }, world.time);
      return;
    }
  }
  // DOT for a periodic aura's spell or a tick, SPELL_DIRECT_DAMAGE for a direct spell, DIRECT_DAMAGE for a model's hit.
  const kind: DamageKind = info === null ? "melee" : extra.tick || isPeriodicDamage(info) ? "dot" : "direct";
  // A model's hit is physical (SPELL_SCHOOL_MASK_NORMAL, the white swing's).
  const school = info?.school ?? 1;
  const taken = info === null ? meleeDamageTaken(world, source, victim, base, 0, null, school)
    : kind !== "dot" && info.effects.some((e) => WEAPON_EFFECTS.has(e.effect)) ? meleeDamageTaken(world, source, victim, base, 0, info, school)
      : damageTaken(source, victim, info, base, kind === "dot" ? "dot" : "direct", world.profile);
  // A module's area spell at a pet: an NPC's AoE (CalculateAOEDamageReduction after the taken step, S l.8719–8730, SAE l.6396–6405; aoe.ts).
  const damage = moduleAoeAtPet(victim, info, kind === "dot", taken, !controlledByPlayer(world, source));
  // CalcAbsorbResist: the partial resist (U l.2356–2412), then the absorbs. On the victim's stream, so that the boss's choices stay his own.
  const resisted = info && damage > 0 && resistible(world, info) ? rollSpellResist(unitRng(world, victim), damage, source, victim, school, info, world.profile) : 0;
  const ab = damage > resisted ? absorbDamage(world, source, victim, damage - resisted, school, info, kind, world.time) : { damage: damage - resisted, absorbed: 0 };
  applyDamage(world, source, victim, spell, ab.damage, { ...extra, ...(resisted ? { resisted } : {}), ...(ab.absorbed ? { absorbed: ab.absorbed } : {}) });
  // The module's crit (extra.crit) is the hit's: PROC_HIT_CRITICAL in place of NORMAL (DamageInfo U l.174–177 for a melee hit, l.250–253 for
  // a spell's; S7a2 Task 11: Focused Will's crit taken).
  const crit = extra.crit === true;
  if (info) procModuleHit(world, source, victim, info, { damage: ab.damage, absorbed: ab.absorbed, periodic: kind === "dot", crit }, world.time);
  // A model's landed hit: the victim's white-swing taken procs (procs.ts procModelMelee).
  else if (ab.damage > 0 || ab.absorbed) procModelMelee(world, source, victim, { damage: ab.damage, absorbed: ab.absorbed, crit }, world.time, opts);
}

/**
 * Heals of the boss modules on a player: their amount is set by the script, without a crit and the healer's bonuses. Lana'thel's Essence of the
 * Blood Queen 70872 (10 % of the damage dealt; Rising Gods' logs: 10.6 % under the druids' +6 % healing taken, whatever the vampire's class).
 */
const MODULE_HEALS: ReadonlySet<number> = new Set([70872]);

/** A model's heal (spell 0, bots.ts) on a runner unit: SpellHealingBonusTaken's part that needs no spell (heal.ts modelHealingTaken). */
export function modelHeal(world: World, source: Unit, victim: Unit, spell: number, amount: number): void {
  if (spell !== 0 && !MODULE_HEALS.has(spell)) throw new Error(`${source.name}'s heal ${spell} on the runner unit ${victim.name}: a module's heal on a player is not built`);
  if (!victim.alive) return;
  const base = Math.round(amount);
  if (base <= 0) return;
  const healed = Math.min(victim.maxHp - victim.hp, spell === 0 ? modelHealingTaken(victim, base) : healingTaken(source, victim, moduleSpellInfo(spell), base));
  if (healed <= 0) return;
  victim.hp += healed;
  emit(world, { e: "heal", source: source.id, unit: victim.id, spell, amount: healed });
}
