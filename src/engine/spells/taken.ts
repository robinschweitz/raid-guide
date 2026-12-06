// A runner unit's taken path for damage and heals from outside the runner (stage S2c1): a boss module's spells (bosses/*/script.ts
// through combat.ts dealDamage), and the bots' models (bots.ts: their damage, a charmed player's swing through combat.ts strike).
// A creature's white swing and a module's melee spell at a player are melee.ts's (creatureSwing, creatureSpellStrike: their
// exact rolls, taken step, absorbs and procs, S2c1 Tasks 6 and 7), not this path's. The module's amount is its
// [I] figure, rounded once to the integer a script would pass; then AzerothCore's taken steps as the runner's own casts take
// them:
// - SpellDamageBonusTaken (U l.8710, damage.ts damageTaken) for a spell's direct damage (EffectSchoolDMG SE l.684, EffectHealthLeech
//   SE l.1718) or a periodic tick (SAE PeriodicTick, SPELL_DIRECT_DAMAGE or DOT);
// - MeleeDamageBonusTaken (U l.10154, melee.ts meleeDamageTaken) for a weapon-damage spell (EffectWeaponDmg SE l.3873, with the
//   spell) and for a model's or a charmed player's [I] hit (spell 0, the white swing's CalculateMeleeDamage U l.1772, no spell);
// - the absorbs (CalcAbsorbResist U l.2344–2490, absorb.ts), DealDamage (combat.ts applyDamage), the victim's taken procs
//   (procs.ts procModuleHit for a spell, procModelMelee for a model's [I] hit: the white swing's victim side).
// The attacker's own done steps are the module's (its figure): a creature's done auras are not built (an error where met).
// combat.ts reaches these through spells/hooks.ts takenHooks, which runner.ts sets.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { applyDamage, type DamageExtra } from "../combat.ts";
import { AURA_EFFECTS, moduleSpellInfo, WEAPON_EFFECTS, type SpellInfo } from "./data.ts";
import { damageTaken } from "./damage.ts";
import { meleeDamageTaken } from "./melee.ts";
import { absorbDamage, type DamageKind } from "./absorb.ts";
import { modelHealingTaken } from "./heal.ts";
import { procModelMelee, procModuleHit } from "./procs.ts";
import type { HitOpts } from "./hooks.ts";

/** SPELL_AURA_PERIODIC_DAMAGE 3, PERIODIC_LEECH 53, PERIODIC_DAMAGE_PERCENT 89 (SAD l.66, 116, 152). */
const PERIODIC_DAMAGE_AURAS: ReadonlySet<number> = new Set([3, 53, 89]);

/**
 * A module spell whose damage is a periodic aura's tick: an aura effect (APPLY_AURA, PERSISTENT_AREA_AURA and the other
 * aura effects, data.ts AURA_EFFECTS) of PERIODIC_DAMAGE, PERIODIC_LEECH or PERIODIC_DAMAGE_PERCENT. A module deals each
 * tick as the aura's own spell id (Coldflame 69146, Death and Decay 71001, Frost Fever 67767, Boiling Blood 72385, Impaled 69065).
 */
export function isPeriodicDamage(info: SpellInfo): boolean {
  return info.effects.some((e) => AURA_EFFECTS.has(e.effect) && PERIODIC_DAMAGE_AURAS.has(e.aura));
}

/** Damage from a module (a spell of MODULE_DAMAGE, or 0 for a model's or a charmed player's [I] hit) on a runner unit. */
export function moduleDamage(world: World, source: Unit, victim: Unit, spell: number, amount: number, extra: DamageExtra, opts: HitOpts = {}): void {
  if (!victim.alive) return;
  const base = Math.round(amount);
  if (base <= 0) return;
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  // DOT for a periodic aura's spell or a tick, SPELL_DIRECT_DAMAGE for a direct spell, DIRECT_DAMAGE for a model's hit.
  const kind: DamageKind = info === null ? "melee" : extra.tick || isPeriodicDamage(info) ? "dot" : "direct";
  // A model's hit is physical (SPELL_SCHOOL_MASK_NORMAL, the white swing's).
  const school = info?.school ?? 1;
  const damage = info === null ? meleeDamageTaken(world, source, victim, base, 0, null, school)
    : kind !== "dot" && info.effects.some((e) => WEAPON_EFFECTS.has(e.effect)) ? meleeDamageTaken(world, source, victim, base, 0, info, school)
      : damageTaken(source, victim, info, base, kind === "dot" ? "dot" : "direct");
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
