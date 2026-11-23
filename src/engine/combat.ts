// Ranges, threat, damage, healing and death, after AzerothCore's rules.

import type { Aura, Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { damageHooks } from "./hooks.ts";
import { auraScripts, castHooks, inScript, requireScript, type RemoveMode } from "./spells/hooks.ts";
import { AURA_EFFECTS, ATTR, recordHasAttr, recordOf, scriptNamesOf, type EffectData, type SpellRecord } from "./spells/data.ts";
import { AURA } from "./spells/mods.ts";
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

/**
 * Threat on a creature's list. `ignoreModifiers` is ThreatManager::AddThreat's (TM l.392, l.427): the amount as given,
 * without the unit's threat factor (ForwardThreatForAssistingMe from EnergizeBySpell, U l.8203).
 */
export function addThreat(creature: Unit, unit: Unit, amount: number, opts: { ignoreModifiers?: boolean } = {}): void {
  creature.threat[unit.id] = (creature.threat[unit.id] ?? 0) + (opts.ignoreModifiers ? amount : amount * threatFactor(unit));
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
  // A unit that keeps its health (the training dummy) logs the hit, as AzerothCore's combat log does, and loses nothing.
  if (!unit.keepsHealth) unit.hp -= dealt;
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
  // Unit::setDeathState interrupts the casts under way (InterruptNonMeleeSpells U l.11200–11201: the spell runner's
  // Spell::cancel, spells/cast.ts cancelCast) before it removes the auras (U l.11205).
  castHooks.cancel?.(world, unit, world.time);
  // Unit::RemoveAllAurasOnDeath (U l.5423–5444): the auras the spell runner put on the unit go with mode death,
  // unless passive (without SPELL_ATTR7_DISABLE_AURA_WHILE_DEAD) or death-persistent (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD,
  // SpellInfo::IsDeathPersistent SI l.1262–1265). Only the unit's own: the auras it cast on others stay (they are
  // owned by their holders). The boss modules' auras on a dead unit are left as before (no `since`).
  for (const aura of [...unit.auras]) {
    const record = aura.since === undefined ? undefined : recordOf(aura.spell);
    if (!record) continue;
    if ((!recordHasAttr(record, PASSIVE) || recordHasAttr(record, DISABLE_AURA_WHILE_DEAD)) && !recordHasAttr(record, ATTR.ALLOW_AURA_WHILE_DEAD))
      removeAuraEntry(world, unit, aura, "death");
  }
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

/** SPELL_ATTR0_PASSIVE, SPELL_ATTR7_DISABLE_AURA_WHILE_DEAD (SD l.376, l.631). */
const PASSIVE = { ex: 0, bit: 0x00000040 }, DISABLE_AURA_WHILE_DEAD = { ex: 7, bit: 0x00000004 };

/**
 * The one way an aura leaves a unit (Unit::RemoveOwnedAura U l.4763–4778 → Aura::_Remove → Unit::_UnapplyAura
 * U l.4615–4709): this entry, by identity, at `at` (the step's time unless the caller knows the exact ms), with the
 * remove mode its AfterEffectRemove scripts read (AuraRemoveMode, SAD l.389–397). The maximum health it gave goes
 * with it; its health stays, up to the new maximum (Vampiric Blood). A refresh is not a removal
 * (Aura::ModStackAmount SA l.1083–1113). An entry the unit no longer holds is left alone (already removed).
 */
export function removeAuraEntry(world: World, unit: Unit, aura: Aura, mode: RemoveMode, at = world.time): void {
  const index = unit.auras.indexOf(aura);
  if (index < 0) return;
  unit.auras.splice(index, 1);
  if (aura.health) { unit.maxHp -= aura.health; unit.hp = Math.min(unit.hp, unit.maxHp); }
  emit(world, { e: "aura", unit: unit.id, spell: aura.spell, on: false, source: aura.source });
  // The effects are unapplied in index order (U l.4669–4674 → AuraApplication::_HandleEffect SA l.175–182): each one's
  // AfterEffectRemove hooks of every script the aura loaded (AuraEffect::HandleEffect SAE l.799–803 →
  // Aura::CallScriptAfterEffectRemoveHandlers SA l.2594–2606), then the auras it triggered of unlimited duration
  // (CleanupTriggeredSpells, cleanupTriggered).
  // Only the spell runner's auras (with `since`) run AzerothCore's rules here: a boss module's aura (addAura, e.g. the
  // tanks' Vampiric Blood) is built by its module, which does what its script does (aura.health).
  if (aura.since === undefined) return;
  const names = scriptNamesOf(aura.spell);
  const record = recordOf(aura.spell);
  // A script name with no script built (neither its AuraScript nor a SpellScript of that name) is an error, never skipped.
  for (const name of names) requireScript("aura", aura.spell, name);
  for (let i = 0; i < 3; i++) {
    for (const name of names) {
      const hook = auraScripts[name]?.afterRemove?.[i];
      if (!hook) continue;
      // A hook for an effect the aura does not have is a script load error in AzerothCore (_Validate).
      if (!record?.effects.some((e) => e.i === i && AURA_EFFECTS.has(e.effect))) throw new Error(`${name}: an AfterEffectRemove hook on effect ${i}, which spell ${aura.spell} has no aura on`);
      inScript(name, () => hook(world, unit, aura, mode, at));
    }
    const e = record?.effects.find((x) => x.i === i && AURA_EFFECTS.has(x.effect) && x.aura);
    if (record && e) cleanupTriggered(world, unit, aura, record, e, at);
  }
}

/**
 * AuraEffect::CleanupTriggeredSpells (SAE l.1346–1366), called for each unapplied aura effect (SA l.181–182): the
 * effect's TriggerSpell, when that spell's duration is unlimited (GetDuration −1), goes from the holder with every
 * aura of it by the same caster (Unit::RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT): Surge of Power 71601 takes its
 * Surging Power 71600 with it. Not for a PERIODIC_TRIGGER_SPELL whose spell lasts exactly its amplitude
 * (uint32(GetDuration()) == Amplitude, l.1359–1362, "needed for spell 43680"). A trigger spell characters.json does not
 * carry with its duration is an error: the rule cannot be told.
 */
function cleanupTriggered(world: World, unit: Unit, aura: Aura, record: SpellRecord, e: EffectData, at: number): void {
  if (!e.trigger) return;
  const trigger = recordOf(e.trigger);
  if (!trigger?.cast) throw new Error(`aura ${aura.spell} effect ${e.i}: its trigger spell ${e.trigger}'s duration is not in characters.json (CleanupTriggeredSpells, SAE l.1346–1366)`);
  if (trigger.cast.duration !== -1) return;
  if (e.aura === AURA.PERIODIC_TRIGGER_SPELL && record.cast && record.cast.duration >>> 0 === e.amplitude) return;
  for (const held of unit.auras.filter((a) => a.spell === e.trigger && a.source === aura.source)) removeAuraEntry(world, unit, held, "default", at);
}

/** An aura by its spell (the first entry), removed as a scripted removal (AURA_REMOVE_BY_DEFAULT). */
export function removeAura(world: World, unit: Unit, spell: number): void {
  const aura = unit.auras.find((a) => a.spell === spell);
  if (aura) removeAuraEntry(world, unit, aura, "default");
}

/**
 * Auras run out at the step's end (a duration of Infinity never does), each entry by identity with mode expire
 * (Unit::_UpdateSpells U l.3780–3790); the spell runner removes its own at their exact ms first.
 */
export function expireAuras(world: World): void {
  for (const unit of inWorld(world)) for (const aura of [...unit.auras]) if (aura.until <= world.time) removeAuraEntry(world, unit, aura, "expire");
}
