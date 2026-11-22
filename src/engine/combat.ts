// Ranges, threat, damage, healing and death, after AzerothCore's rules.

import type { Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { damageHooks } from "./hooks.ts";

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
 * [I] The share of physical damage a player takes after armour, avoidance and block, by role. A stand-in
 * until the preset characters carry their own armour and the hit table is ported (Unit::CalcArmor-
 * ReducedDamage, Unit::RollMeleeOutcomeAgainst); calibrate against AzerothCore runs.
 */
export function physicalTaken(unit: Unit): number {
  if (unit.kind !== "player") return 1;
  return unit.role === "tank" ? 0.25 : 0.6;
}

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

/** [I] Damage taken modifiers on the unit: Icebound Fortitude (48792) −30 %, Frost Presence 8 % for a
 * Death Knight played as a tank. */
export function takenModifier(unit: Unit): number {
  let factor = 1;
  if (hasAura(unit, 48792)) factor *= 0.7;
  if (unit.cls === "deathknight" && unit.role === "tank" && unit.ai.dk) factor *= 0.92;
  return factor;
}

export function dealDamage(world: World, source: Unit, unit: Unit, spell: number, amount: number): void {
  if (!unit.alive || amount <= 0) return;
  let landed = Math.round(amount * takenModifier(unit));
  // The boss module's DamageTaken (hooks.ts), after mitigation as in Unit::DealDamage.
  const hook = world.boss === undefined ? undefined : damageHooks[world.boss];
  if (hook) landed = Math.max(0, Math.round(hook(world, source, unit, landed)));
  const dealt = Math.min(unit.hp, landed);
  unit.hp -= dealt;
  emit(world, { e: "damage", source: source.id, unit: unit.id, spell, amount: dealt });
  if (unit.hp <= 0) kill(world, unit);
}

export function heal(world: World, source: Unit, unit: Unit, spell: number, amount: number): void {
  if (!unit.alive || amount <= 0) return;
  const healed = Math.min(unit.maxHp - unit.hp, Math.round(amount));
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
  emit(world, { e: "aura", unit: unit.id, spell, on: false, source: aura!.source });
}

/** Auras run out (a duration of Infinity never does). */
export function expireAuras(world: World): void {
  for (const unit of inWorld(world))
    for (const aura of [...unit.auras]) if (aura.until <= world.time) removeAura(world, unit, aura.spell);
}
