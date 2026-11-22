// Ranges, threat, damage, healing and death, after AzerothCore's rules.

import type { Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { damageHooks } from "./hooks.ts";
import { defensiveOfAura } from "./defensiveTable.ts";
import { range } from "./rng.ts";

/** Unit::GetMeleeRange: the sum of the combat reaches plus 4/3, at least NOMINAL_MELEE_RANGE (5 yd). */
export const meleeRange = (a: Unit, b: Unit): number => Math.max(a.combatReach + b.combatReach + 4 / 3, 5);

/** CONTACT_DISTANCE (ObjectDefines.h). */
export const CONTACT_DISTANCE = 0.5;

/**
 * Creature::GetAggroRange (Creature.cpp): its detection range (creature_template.detection_range, 20 by
 * default) minus the level difference (the player's level minus its own), kept within 5..45 yd. The
 * check measures centre to centre (Creature.cpp:1952, IsWithinDistInMap without radii): 23 yd for a
 * level 83 boss against level 80.
 */
export function aggroRange(creature: Unit, player: Unit, detectionRange = 20): number {
  return Math.min(45, Math.max(5, detectionRange - (player.level - creature.level)));
}


/**
 * The share of physical damage armour takes away (Unit::CalcArmorReducedDamage, Unit.cpp l.2233): armour
 * / (armour + 400 + 85 × L′) with L′ = L + 4.5 (L − 59) for an attacker of level 60 or more (467.5 L −
 * 22 167.5; 16 635 for a level-83 boss), at most 75 %. A unit without a sheet has no armour.
 */
export function armorReduction(victim: Unit, attackerLevel: number): number {
  const armor = victim.sheet?.armor ?? 0;
  if (armor <= 0) return 0;
  const level = attackerLevel > 59 ? attackerLevel + 4.5 * (attackerLevel - 59) : attackerLevel;
  const tmp = (0.1 * armor) / (8.5 * level + 40);
  return Math.max(0, Math.min(0.75, tmp / (1 + tmp)));
}

export type MeleeOutcome = "miss" | "dodge" | "parry" | "block" | "crushing" | "crit" | "normal";

/**
 * A creature's melee swing at a player rolled on the attack table (Unit::RollMeleeOutcomeAgainst,
 * Unit.cpp l.2990–3170, with MeleeSpellMissChance l.14949, GetUnitMissChance, GetUnitDodgeChance,
 * GetUnitParryChance, GetUnitBlockChance, GetUnitCriticalChance l.3547–3690): one roll of 0–10 000
 * through miss, dodge, parry, block, crushing (only 4 levels above) and crit. Its weapon skill is its
 * level × 5; the player's sheet gives the rest. A unit without a sheet is hit normally (a creature).
 * [I] Facing and casting (no dodge or parry from behind or while casting) are not checked yet.
 */
export function rollMelee(world: World, attacker: Unit, victim: Unit): MeleeOutcome {
  const sheet = victim.sheet;
  if (!sheet) return "normal";
  const attackerSkill = attacker.level * 5, victimMax = sheet.level * 5;
  const skillDiff = attackerSkill - victimMax;
  const diff = -skillDiff;
  // GetUnitMissChance: 5 % + defence's share, less the victim's MOD_ATTACKER_MELEE_HIT_CHANCE (Quickness −2: +2 %).
  const miss = 5 + sheet.missFromDefense - sheet.attackerMeleeHit + (diff > 0 ? diff * 0.04 : diff * 0.02);
  const skillBonus = 4 * skillDiff; // in hundredths of a percent
  const roll = range(world.rng, 0, 10000);
  let sum = 0;
  const step = (chance: number) => chance > 0 && roll < (sum += chance);
  if (step(Math.trunc(miss * 100))) return "miss";
  if (step(Math.trunc(sheet.realDodge * 100) - skillBonus)) return "dodge";
  if (step(Math.trunc(sheet.realParry * 100) - skillBonus)) return "parry";
  if (sheet.block > 0 && step(Math.trunc(sheet.block * 100) - skillBonus)) return "block";
  if (attacker.level >= sheet.level + 4) {
    const gap = attackerSkill - Math.min(sheet.defense, victimMax);
    if (gap >= 15 && step(gap * 200 - 1500)) return "crushing";
  }
  // A creature's crit: 5 %, less resilience, less 0.04 % a defence point above its own skill (GetCritChanceFromSkillDiff l.3693).
  const crit = Math.max(0, 5 - sheet.resilience - (sheet.defense - attackerSkill) * 0.04);
  if (step(Math.trunc(crit * 100))) return "crit";
  return "normal";
}

/**
 * A creature's melee hit on a unit: rolled (rollMelee), armour taken off, a crit doubled, a crushing blow
 * ×1.5, a block taking the shield's block value (Unit::CalculateMeleeDamage). Returns the outcome; an
 * avoided swing deals nothing.
 */
export function strike(world: World, attacker: Unit, victim: Unit, amount: number, spell = 0): MeleeOutcome {
  const outcome = rollMelee(world, attacker, victim);
  if (outcome === "miss" || outcome === "dodge" || outcome === "parry") return outcome;
  let damage = amount * (1 - armorReduction(victim, attacker.level));
  if (outcome === "crit") damage *= 2;
  else if (outcome === "crushing") damage *= 1.5;
  else if (outcome === "block") damage = Math.max(0, damage - (victim.sheet?.blockValue ?? 0));
  dealDamage(world, attacker, victim, spell, damage);
  return outcome;
}

/** A physical spell's damage through armour (Unit::IsDamageReducedByArmor, Unit.cpp l.2210–2231). */
export const throughArmor = (victim: Unit, attackerLevel: number, amount: number): number => amount * (1 - armorReduction(victim, attackerLevel));

/** The holder's threat factor from its auras (SPELL_AURA_MOD_THREAT): 1 + percent × stacks, never below 0. */
function threatFactor(unit: Unit): number {
  let factor = 1;
  for (const aura of unit.auras) if (aura.threat !== undefined) factor *= Math.max(0, 1 + (aura.threat * (aura.stacks ?? 1)) / 100);
  return factor;
}

export function addThreat(creature: Unit, unit: Unit, amount: number): void {
  creature.threat[unit.id] = (creature.threat[unit.id] ?? 0) + amount * threatFactor(unit);
}

/** The highest threat among the living (ties to the earlier unit), as ThreatManager's victim. */
export function victim(world: World, creature: Unit): number | null {
  let best: number | null = null, bestThreat = -1;
  for (let id = 0; id < creature.threat.length; id++) {
    const threat = creature.threat[id];
    if (threat === undefined || !world.units[id]?.alive) continue;
    if (threat > bestThreat) { best = id; bestThreat = threat; }
  }
  return best;
}

/** [I] Damage taken modifiers on the unit: its defensives' (defensiveTable.ts: Icebound Fortitude −30 %,
 * Divine Protection −50 %, Shield Wall −60 %, Barkskin −20 %) and its sheet's (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN). */
export function takenModifier(unit: Unit): number {
  let factor = 1;
  for (const aura of unit.auras) { const taken = defensiveOfAura(aura.spell)?.taken; if (taken) factor *= 1 + taken / 100; }
  // The sheet's passive auras (presences, stances, forms: Frost Presence −8 %, Defensive Stance −10 % …).
  if (unit.sheet) factor *= unit.sheet.physicalTaken;
  return factor;
}

export function dealDamage(world: World, source: Unit, unit: Unit, spell: number, amount: number, extra: { crit?: true; resisted?: number; tick?: true } = {}): void {
  if (!unit.alive || amount <= 0) return;
  let landed = Math.round(amount * takenModifier(unit));
  // The boss module's DamageTaken (hooks.ts), after mitigation as in Unit::DealDamage.
  const hook = world.boss === undefined ? undefined : damageHooks[world.boss];
  if (hook) landed = Math.max(0, Math.round(hook(world, source, unit, landed)));
  const dealt = Math.min(unit.hp, landed);
  unit.hp -= dealt;
  emit(world, { e: "damage", source: source.id, unit: unit.id, spell, amount: dealt, ...extra });
  if (unit.hp <= 0) kill(world, unit);
}

/** Healing taken modifiers on the unit: its defensives' (defensiveTable.ts: Vampiric Blood +35 %). */
export function healTakenModifier(unit: Unit): number {
  let factor = 1;
  for (const aura of unit.auras) { const healing = defensiveOfAura(aura.spell)?.healing; if (healing) factor *= 1 + healing / 100; }
  return factor;
}

export function heal(world: World, source: Unit, unit: Unit, spell: number, amount: number): void {
  if (!unit.alive || amount <= 0) return;
  const healed = Math.min(unit.maxHp - unit.hp, Math.round(amount * healTakenModifier(unit)));
  if (healed <= 0) return;
  unit.hp += healed;
  emit(world, { e: "heal", source: source.id, unit: unit.id, spell, amount: healed });
}

export function kill(world: World, unit: Unit): void {
  unit.alive = false;
  unit.hp = 0;
  unit.move = { kind: "none" };
  unit.cast = null;
  emit(world, { e: "death", unit: unit.id });
  for (const other of inWorld(world)) if (other.threat[unit.id] !== undefined) delete other.threat[unit.id];
}

/**
 * A taunt (SPELL_AURA_MOD_TAUNT with the attack-me effect): the caster's threat becomes the top of the
 * creature's list plus one and it turns on the caster at once; the aura lasts 3 s. False: it is immune.
 */
export function taunt(world: World, caster: Unit, creature: Unit, spell: number): boolean {
  // A creature immune to taunts ignores it (ApplySpellImmune IMMUNITY_STATE SPELL_AURA_MOD_TAUNT).
  if (creature.tauntImmune) return false;
  const top = Math.max(0, ...creature.threat.filter((v) => v !== undefined));
  creature.threat[caster.id] = top + 1;
  creature.target = caster.id;
  emit(world, { e: "target", unit: creature.id, target: caster.id });
  addAura(world, creature, spell, 3000, caster);
  return true;
}

/** One more application of a stacking aura (up to `max`), its duration refreshed; `threat`: its threat percent per stack. */
export function addStack(world: World, unit: Unit, spell: number, durationMs: number, source: Unit, max: number, threat?: number): void {
  const existing = unit.auras.find((aura) => aura.spell === spell);
  if (existing) {
    existing.until = world.time + durationMs;
    existing.stacks = Math.min(max, (existing.stacks ?? 1) + 1);
    emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id, stacks: existing.stacks });
    return;
  }
  unit.auras.push({ spell, until: world.time + durationMs, source: source.id, stacks: 1, ...(threat !== undefined ? { threat } : {}) });
  emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id, stacks: 1 });
}

export const stacksOf = (unit: Unit, spell: number): number => {
  const aura = unit.auras.find((a) => a.spell === spell);
  return aura ? aura.stacks ?? 1 : 0;
};

export const hasAura = (unit: Unit, spell: number): boolean => unit.auras.some((aura) => aura.spell === spell);

export function addAura(world: World, unit: Unit, spell: number, durationMs: number, source: Unit): void {
  const existing = unit.auras.find((aura) => aura.spell === spell);
  if (existing) existing.until = world.time + durationMs;
  else {
    unit.auras.push({ spell, until: world.time + durationMs, source: source.id });
    emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id });
  }
}

export function removeAura(world: World, unit: Unit, spell: number): void {
  const index = unit.auras.findIndex((aura) => aura.spell === spell);
  if (index < 0) return;
  const [aura] = unit.auras.splice(index, 1);
  // The maximum health it gave goes with it (Vampiric Blood); its health stays, up to the new maximum.
  if (aura!.health) { unit.maxHp -= aura!.health; unit.hp = Math.min(unit.hp, unit.maxHp); }
  emit(world, { e: "aura", unit: unit.id, spell, on: false, source: aura!.source });
}

/** Auras run out (a duration of Infinity never does). */
export function expireAuras(world: World): void {
  for (const unit of inWorld(world))
    for (const aura of [...unit.auras]) if (aura.until <= world.time) removeAura(world, unit, aura.spell);
}
