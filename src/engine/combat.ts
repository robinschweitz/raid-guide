// Ranges, threat, damage, healing and death, after AzerothCore's rules.

import { samePhase } from "./phase.ts";
import { increaseHealthMax } from "./spells/stamina.ts";
import type { Aura, Unit, World } from "./types.ts";
import type { BossModule } from "./boss.ts";
import { MODULE_DAMAGE } from "./bosses/casts.ts";
import { emit, inWorld } from "./world.ts";
import { attackHooks, charmTables, damageHooks, deathHooks } from "./hooks.ts";
import { auraHooks, auraScripts, castHooks, inScript, requireScript, takenHooks, type HitOpts, type RemoveMode, type StrikeHit } from "./spells/hooks.ts";
import { AURA_EFFECTS, ATTR, auraLinksOf, removeLinksOf, isAbsentSpell, isModuleSpell, isProviderDebuff, moduleSpellInfo, recordHasAttr, recordOf, scriptNamesOf, type EffectData, type SpellRecord } from "./spells/data.ts";
import { addPct, appliedEffects, AURA, auraKey, heldAmount, holdsAuraType, holdsConfuseOrBreakableStun } from "./spells/mods.ts";
import { casterState } from "./spells/state.ts";
import { removeRunesByAura } from "./spells/runes.ts";
import { defensiveOfAura } from "./defensiveTable.ts";
import { MODEL_DEFENSIVES } from "./defensiveModels.ts";
import { range, unitRng } from "./rng.ts";
import { meleeOutcome, type MeleeOutcome } from "./spells/meleeTable.ts";
import { avoidanceSheet } from "./spells/avoidance.ts";
import { withinMeleeRange } from "./spells/reach.ts";
import { controlledByPlayer, removePet } from "./pet.ts";
import { isPeriodicDamage, isPersistentAreaDamage, moduleAoeAtPet } from "./spells/aoe.ts";
import { persistentAreaTickHit } from "./spells/rolls.ts";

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

export type { MeleeOutcome };

/**
 * A charmed player's [I] swing at a player (bots.ts; PvP is not built exactly), and any hit on a player without a sheet (a
 * module test's bare unit: "normal"), rolled on the attack table
 * (Unit::RollMeleeOutcomeAgainst, Unit.cpp l.2990–3189, with MeleeSpellMissChance l.14949, GetUnitMissChance,
 * GetUnitDodgeChance, GetUnitParryChance, GetUnitBlockChance, GetUnitCriticalChance l.3547–3690): one roll of 0–10 000
 * through miss, dodge, parry, block, crushing (only 4 levels above) and crit. Its weapon skill is its level × 5; the
 * victim's sheet gives the rest; a victim without a sheet is hit normally. Its chances are the [I] model's (doubles; facing
 * and a casting victim not checked); it rolls them through melee.ts meleeOutcome. A creature's swing and melee spell at a
 * player are melee.ts's exact ones (creatureSwing, creatureSpellStrike) since S2c1 Tasks 6 and 7.
 */
export function rollMelee(world: World, attacker: Unit, victim: Unit): MeleeOutcome {
  // The victim's defence, dodge, parry and block come from its sheet with the rating auras it holds in the fight
  // (spells/avoidance.ts avoidanceSheet, which refuses the other held auras that would change them); the chances are [I].
  const sheet = victim.sheet ? avoidanceSheet(victim) : undefined;
  if (!sheet) return "normal";
  const attackerSkill = attacker.level * 5, victimMax = sheet.level * 5;
  const skillDiff = attackerSkill - victimMax;
  const diff = -skillDiff;
  // GetUnitMissChance: 5 % + defence's share, less the victim's MOD_ATTACKER_MELEE_HIT_CHANCE (Quickness −2: +2 %).
  const miss = 5 + sheet.missFromDefense - sheet.attackerMeleeHit + (diff > 0 ? diff * 0.04 : diff * 0.02);
  let crushing: number | null = null;
  if (attacker.level >= sheet.level + 4) {
    const gap = attackerSkill - Math.min(sheet.defense, victimMax);
    if (gap >= 15) crushing = gap * 200 - 1500;
  }
  // A creature's crit: 5 %, less resilience, less 0.04 % a defence point above its own skill (GetCritChanceFromSkillDiff l.3693).
  const crit = Math.max(0, 5 - sheet.resilience - (sheet.defense - attackerSkill) * 0.04);
  return meleeOutcome(range(world.rng, 0, 10000), {
    miss: Math.trunc(miss * 100), dodge: Math.trunc(sheet.realDodge * 100), parry: Math.trunc(sheet.realParry * 100),
    block: sheet.block > 0 ? Math.trunc(sheet.block * 100) : 0, glancing: null, crushing, crit: Math.trunc(crit * 100), skillBonus: 4 * skillDiff,
  });
}

/**
 * A melee hit of a boss module or a bot model; `amount` is the module's figure (CalculateDamage's urand):
 * - a creature at a player with a sheet: its white swing (spell 0) on creatureTable, melee.ts creatureSwing (CalculateMeleeDamage
 *   U l.1684–2022, AttackerStateUpdate U l.2842–2874), or its melee spell on the two-roll spell table, melee.ts
 *   creatureSpellStrike (MeleeSpellHitResult U l.3359–3528, CalculateSpellDamageTaken U l.1511–1641), through spells/hooks.ts
 *   takenHooks (set by runner.ts);
 * - a charmed player's swing at a player (bots.ts, PvP): rollMelee's [I] model, armour, a crit doubled, a crushing blow ×1.5, a
 *   block taking the shield's block value, then dealDamage;
 * - a player without a sheet (a module test's bare unit; every player of a fight has one): rollMelee's "normal", the amount
 *   through dealDamage, as before S2c1 ([I]).
 * A creature at a creature and a player's melee spell here are not built: errors. Returns the outcome; an avoided hit deals
 * nothing.
 */
/**
 * `charmedStandIn`: only bots.ts's charmed hit sets it, a charmed **model's** stand-in (models.ts CHARMED_STRIKE × the charm's +200 %),
 * which raises no attacker procs (procs.ts procModelMelee) [Fable, 6 Dec 2026, S6c1 Q3 answer B; Q9]. A charmed runner plays
 * Player::UpdateCharmedAI (charmAi.ts, PlayerUpdates.cpp l.1977–2194): its own swing (melee.ts pvpTable) and spells with their procs; a
 * runner never strikes through the stand-in (procModelMelee throws).
 */
export function strike(world: World, attacker: Unit, victim: Unit, amount: number, spell = 0, opts: HitOpts = {}): MeleeOutcome {
  if (attacker.kind !== "player" && (victim.sheet || victim.kind === "totem") && spell !== 0) {
    // A creature's melee spell at a player or a pet with a sheet, or at a player's totem (22 Dec 2026: a Reanimated Fanatic's Necrotic
    // Strike at a Fire Elemental Totem; melee.ts creatureAtPlayer reads it as its swing does, totemVictimSheet).
    if (victim.kind !== "player" && victim.kind !== "pet" && victim.kind !== "totem") throw new Error(`${attacker.name}'s melee at ${victim.name}: a creature's melee at a creature is not built`);
    const spellHook = takenHooks.meleeSpell;
    if (!spellHook) throw new Error(`${attacker.name}'s melee at ${victim.name} without runner.ts loaded (spells/hooks.ts takenHooks.meleeSpell is not set)`);
    return spellHook(world, attacker, victim, amount, spell, world.time);
  }
  return strikeHit(world, attacker, victim, amount, spell, opts).outcome;
}

/**
 * strike's white swing with what a proc reads of it (DamageInfo's hit mask, U l.115–180: procs.ts meleeHitMask): the outcome, the
 * damage dealt, the blocked part and whether the block took it all (VICTIMSTATE_BLOCKS, U l.1909–1914), the absorbed part, an immune
 * swing. A module's proc on its creature's swing reads it (SpellMgr::CanSpellTriggerProcOnEvent's hit mask, SpellMgr.cpp l.935–953):
 * Saurfang's Rune of Blood and his beasts' Blood Link want a hit that was not nullified. A melee spell (spell ≠ 0) is strike's.
 */
export function strikeHit(world: World, attacker: Unit, victim: Unit, amount: number, spell = 0, opts: HitOpts = {}): StrikeHit {
  if (attacker.kind !== "player") {
    // A creature's melee at a player, or at a player's pet (S8a2 Task 5: melee.ts creatureTable reads a pet as the creature it is), or at a
    // player's totem (21 Dec 2026: melee.ts totemVictimSheet and totemCreature).
    if (victim.kind !== "player" && victim.kind !== "pet" && victim.kind !== "totem") throw new Error(`${attacker.name}'s melee at ${victim.name}: a creature's melee at a creature is not built`);
    if (victim.kind === "pet" && !victim.sheet) throw new Error(`${victim.name}: a pet without a sheet`);
    if (victim.sheet || victim.kind === "totem") {
      if (spell !== 0) throw new Error(`${attacker.name}: a melee spell ${spell} through strikeHit (strike's)`);
      const swingHook = takenHooks.swing;
      if (!swingHook) throw new Error(`${attacker.name}'s melee at ${victim.name} without runner.ts loaded (spells/hooks.ts takenHooks.swing is not set)`);
      return swingHook(world, attacker, victim, amount, world.time);
    }
  } else if (spell !== 0) throw new Error(`${attacker.name}: a player's melee spell ${spell} through combat.ts strike is not built`);
  // The swing's school immune check before its roll (CalculateMeleeDamage U l.1728–1747): dealDamage's, asked first.
  if (takenHooks.immuneOutside?.(world, attacker, victim, 0, false)) {
    emit(world, { e: "miss", source: attacker.id, unit: victim.id, spell, outcome: "immune" });
    return { outcome: "miss", damage: 0, blocked: 0, fullBlock: false, immune: true };
  }
  const outcome = rollMelee(world, attacker, victim);
  if (outcome === "miss" || outcome === "dodge" || outcome === "parry") return { outcome, damage: 0, blocked: 0, fullBlock: false };
  let damage = amount * (1 - armorReduction(victim, attacker.level)), blocked = 0, fullBlock = false;
  if (outcome === "crit") damage *= 2;
  else if (outcome === "crushing") damage *= 1.5;
  else if (outcome === "block") {
    const value = victim.sheet?.blockValue ?? 0;
    fullBlock = value > damage;
    blocked = Math.min(value, damage);
    damage -= blocked;
  }
  dealDamage(world, attacker, victim, spell, damage, {}, opts);
  return { outcome, damage, blocked, fullBlock };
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
 * The engage's options: Unit::EngageWithTarget's AddThreat(who, 0, nullptr, true, true) ignores redirects (U l.7334–7341; S8a2 Task 11). The
 * engine's engage adds 1 (the boss scripts' pull, the dummy's; scenario.ts's pull taunt adds 1000) with the unit's modifiers, as before;
 * only the redirect is left out, so a hunter's Misdirection at the pull does not move the engage.
 */
export const ENGAGE = { ignoreRedirects: true } as const;

/**
 * Threat on a creature's list. `ignoreModifiers` is ThreatManager::AddThreat's (TM l.392, l.427): the amount as given,
 * without the unit's threat factor (ForwardThreatForAssistingMe from EnergizeBySpell, U l.8203).
 * `ignoreRedirects` too (TM l.439–463; S8a2 Task 11): otherwise a positive amount after the modifiers is shared out by the unit's
 * redirects (Unit.redirects, UpdateRedirectInfo TM l.947–963: in registration order, each capped at what is left of 100 %): each target
 * still in the world (ObjectAccessor::GetUnit) gets CalculatePct(the amount, pct) on this creature's list through a nested AddThreat with
 * both flags, a dead one nothing (SetInCombatWith fails, TM l.465–467), and the share leaves the unit's amount either way. The world is
 * needed only then (`world`): a redirect reached without it is an error. Two redirect spells at once are not built (_redirectRegistry is
 * an unordered map: their order would be the server's).
 */
export function addThreat(creature: Unit, unit: Unit, amount: number, opts: { ignoreModifiers?: boolean; ignoreRedirects?: boolean; world?: World } = {}): void {
  // ThreatReference::_baseAmount is a float, and each add a float sum (TM l.51–55; ThreatManager.h l.314).
  const f = Math.fround;
  let value = f(opts.ignoreModifiers ? amount : amount * threatFactor(unit));
  if (!opts.ignoreRedirects && value > 0 && unit.redirects?.length) {
    const world = opts.world;
    if (!world) throw new Error(`${unit.name}'s threat on ${creature.name} with a redirect (TM l.439–463) reached addThreat without the world`);
    if (new Set(unit.redirects.map((r) => r.spell)).size > 1) throw new Error(`${unit.name}: two redirect spells at once (an unordered registry, TM l.947–963) are not built`);
    const original = value;
    let total = 0;
    for (const r of unit.redirects) {
      const pct = Math.min(100 - total, r.pct);
      if (pct <= 0) continue;
      total += pct;
      const to = world.present.includes(r.target) ? world.units[r.target] : undefined;
      if (to) {
        const share = f(f(original * pct) / 100);
        if (to.alive) addThreat(creature, to, share, { ignoreModifiers: true, ignoreRedirects: true });
        value = f(value - share);
      }
      if (total === 100) break;
    }
  }
  // The reference's online state (TM l.469–497): a new one is SUPPRESSED when it should be (UpdateOffline l.88, its threat not added, l.496–497);
  // a SUPPRESSED one goes back ONLINE only when the unit causes threat and should no longer be (l.477–484), else its threat is not added
  // (l.486–487). Charmed runners Task 11.
  // An offline reference (ShouldBeOffline TM l.112–121) takes no threat: a new one is made and stays at 0 (l.492–497), an existing one keeps
  // its threat (l.485). Here a player the creature may not attack (isUnattackable: Spirit of Redemption's 27792, 17 Dec 2026).
  if (isUnattackable(unit)) { creature.threat[unit.id] ??= 0; return; }
  const suppressed = creature.threatSuppressed?.includes(unit.id) ?? false;
  if (creature.threat[unit.id] === undefined || suppressed) {
    const suppress = shouldBeSuppressed(creature, unit);
    if (suppress !== suppressed) setSuppressed(creature, unit.id, suppress);
    if (suppress) { creature.threat[unit.id] ??= 0; return; }
  }
  // ThreatReference::AddThreat (TM l.51–55): never below 0 (Feint's negative threat, the rogues, 11 Dec 2026).
  creature.threat[unit.id] = Math.max(f(f(creature.threat[unit.id] ?? 0) + value), 0);
}

/**
 * UNIT_FLAG_NON_ATTACKABLE of a player from a held SPELL_AURA_MOD_UNATTACKABLE 93 (HandleModUnattackable SAE l.3076–3096; Spirit of
 * Redemption's 27792, the Holy Priest, 17 Dec 2026): Unit::isTargetableForAttack fails (U l.10524), so no creature accepts it as a target
 * (Creature::_IsTargetAcceptable CR l.2629: its threat reference offline, TM l.116) and no hostile area spell selects it (_IsValidAttackTarget
 * U l.10593, through WorldObjectSpellTargetCheck): the boss modules' target lists leave it out.
 */
export const isUnattackable = (unit: Unit): boolean => unit.kind === "player" && holdsAuraType(unit, [MOD_UNATTACKABLE]);
/** SPELL_AURA_MOD_UNATTACKABLE (SpellAuraDefines.h l.156). */
const MOD_UNATTACKABLE = 93;

/**
 * ThreatReference::GetThreat (ThreatManager.h l.274): max(_baseAmount + _tempModifier, 0) of the creature's reference to `id` (absent off the
 * list: 0, ThreatManager::GetThreat's none).
 */
export function threatValue(creature: Unit, id: number): number {
  const base = creature.threat[id];
  if (base === undefined) return 0;
  const temp = creature.threatTemp?.[id];
  return temp ? Math.max(Math.fround(base + temp), 0) : base;
}

/** SPELL_AURA_MOD_TOTAL_THREAT (SAD l.166). */
export const MOD_TOTAL_THREAT = 103;

/**
 * ThreatManager::UpdateMyTempModifiers (TM l.815–834) of `unit`, as HandleAuraModTotalThreat calls it for its caster (SAE l.3588–3602: a
 * living player holder, a living caster): the sum of the unit's MOD_TOTAL_THREAT amounts (without `leaving`, an aura already unregistered at
 * its removal) becomes the temporary modifier of every reference of the unit on the creatures' lists (_threatenedByMe); a later reference
 * starts at 0 (ThreatReference's constructor, ThreatManager.h l.296).
 */
export function updateMyTempModifiers(world: World, unit: Unit, leaving?: Aura): void {
  let mod = 0;
  for (const aura of unit.auras) {
    if (aura === leaving) continue;
    const record = recordOf(aura.spell);
    if (!record) continue;
    for (const e of appliedEffects(unit, aura, record)) if (e.aura === MOD_TOTAL_THREAT) mod += aura.amounts?.[e.i] ?? 0;
  }
  for (const creature of inWorld(world)) {
    if (creature.threat[unit.id] === undefined) continue;
    (creature.threatTemp ??= [])[unit.id] = mod;
  }
}

/**
 * ThreatReference::ShouldBeSuppressed (TM l.123–134): never while the unit taunts the creature (IsTaunting: its runner taunt held on the
 * creature, threatRefs); immune to the creature's melee school (IsImmunedToDamage(GetMeleeDamageSchoolMask()): physical for every module
 * creature, a player's school immunity, spells/immunity.ts through takenHooks.physicalImmune); confused; a stun that breaks on damage.
 */
export function shouldBeSuppressed(creature: Unit, unit: Unit): boolean {
  if (creature.auras.some((a) => a.since !== undefined && a.source === unit.id && isRunnerTaunt(a))) return false;
  return (takenHooks.physicalImmune?.(unit) ?? false) || holdsConfuseOrBreakableStun(unit);
}

function setSuppressed(creature: Unit, id: number, suppressed: boolean): void {
  const list = (creature.threatSuppressed ?? []).filter((x) => x !== id);
  if (suppressed) list.push(id);
  if (list.length) creature.threatSuppressed = list;
  else delete creature.threatSuppressed;
}

/**
 * ThreatManager::EvaluateSuppressed(canExpire false) (TM l.374–390) of `unit`'s references on the creatures' lists (_threatenedByMe), as the
 * REAL apply of a school immunity (SAE l.4021–4022), a stun (l.3664–3666) or a confuse (l.3642–3644) calls it: each ONLINE one that should be
 * suppressed becomes SUPPRESSED; none goes back (canExpire false; TauntUpdate's EvaluateSuppressed(true), l.554, walks the creature's own
 * _threatenedByMe, empty for a creature here). The victim is reselected at the creature's next update.
 */
export function evaluateSuppressed(world: World, unit: Unit): void {
  for (const creature of inWorld(world)) {
    if (creature.threat[unit.id] === undefined || creature.threatSuppressed?.includes(unit.id)) continue;
    if (shouldBeSuppressed(creature, unit)) setSuppressed(creature, unit.id, true);
  }
}

/**
 * The threat of damage dealt: Unit::DealDamage's AddThreat (U l.1277–1280), for every damage path (the runner's
 * strike, the white swing, the boss modules' and bots.ts's models). A unit that keeps its health (the training dummy) gets
 * none: npc_training_dummy::DamageTaken sets the damage to 0 (npcs_special.cpp l.319–321), which DealDamage calls at
 * U l.1002 and then returns for (l.1144–1157), before the AddThreat. Threat from other sources (taunts, the dummy's own
 * engage, ForwardThreatForAssistingMe, Spell::HandleThreatSpells S l.5789–5845: spells/threat.ts threatSpells, which
 * the runner calls at every launch) goes through addThreat and still lands.
 */
export function addDamageThreat(world: World, creature: Unit, unit: Unit, amount: number): void {
  if (creature.keepsHealth) return;
  addThreat(creature, unit, amount, { world });
}

/** SPELL_AURA_MOD_TAUNT (SAD l.74), SPELL_AURA_MOD_HEALING_PCT (SAD l.181). */
const MOD_TAUNT = 11, MOD_HEALING_PCT = 118;

/** The weights of ThreatManager::ReselectVictim (TM l.665, l.668, l.682), AzerothCore's floats. */
const SWITCH_ANY = Math.fround(1.1), SWITCH_RANGED = Math.fround(1.3);

/** A threat list reference as ReselectVictim orders them: its unit, its taunt state (TM.h l.269: 1 none, 2 and up taunting), its threat. */
interface ThreatRef { id: number; online: number; taunt: number; threat: number }
/** ThreatReference::TauntState (ThreatManager.h l.269). */
const TAUNT_STATE_NONE = 1, TAUNT_STATE_TAUNT = 2;

/**
 * ThreatManager::CompareReferencesLT (TM l.706–714): whether `a` is lower on the list than `b` with `a`'s threat × `weight`.
 * The online state comes first (l.709–710): every reference here is online (below). Then the taunt state (l.711–712), then
 * the threat (l.713), in AzerothCore's floats: the threats as float32 (ThreatReference's float), their product with the weight too
 * (1000 × 1.3f is 1300 exactly in float32, not past 1300).
 */
const lowerThan = (a: ThreatRef, b: ThreatRef, weight: number): boolean =>
  (a.online !== b.online ? a.online < b.online : a.taunt !== b.taunt ? a.taunt < b.taunt : Math.fround(Math.fround(a.threat) * weight) < Math.fround(b.threat));
/** ThreatReference::OnlineState (ThreatManager.h l.270): ONLINE 2, SUPPRESSED 1 (OFFLINE 0: only death here, off the list). */
const ONLINE_STATE_ONLINE = 2, ONLINE_STATE_SUPPRESSED = 1;

/**
 * The threat list's available references in ThreatManager's order (its heap by CompareReferencesLT, TM l.706–714), highest first,
 * ties to the earlier unit.
 * - Available (ThreatReference::IsAvailable, TM.h l.277): a unit on the list that is alive and not offline (offline below). A SUPPRESSED reference (Unit.threatSuppressed: evaluateSuppressed and addThreat, ShouldBeSuppressed l.124–134;
 *   charmed runners Task 11) is available and ranks below every ONLINE one (CompareReferencesLT l.709–710).
 * - The taunt states (ThreatManager::TauntUpdate TM l.534–560): each SPELL_AURA_MOD_TAUNT aura on the creature, in the order
 *   applied, gives its caster TAUNT_STATE_TAUNT + its place (l.538–542), a later one of the same caster replacing it; every
 *   other reference is TAUNT_STATE_NONE (l.550). Only the runner's taunts (Dark Command 56222, an aura with `since`) count. The
 *   boss modules' taunts (combat.ts taunt, no `since`) keep their own rule: they take the victim at once. SPELL_AURA_MOD_DETAUNT
 *   (l.138–140) is held by no spell the engine casts.
 */
/**
 * ThreatReference::ShouldBeOffline (TM l.112–121) of a living unit on the creature's list: offline when the creature may not attack
 * it, which here is a player under a module's charm (the charm aura's source, as friendly.ts charmerOf reads it; the module through
 * hooks.ts charmTables) whom the creature is friends with. Creature::
 * _IsTargetAcceptable refuses a friend (Creature.cpp l.2624–2630: IsFriendlyTo), and GetReactionTo (U l.6894–7012) is friendly to the
 * charmer herself (the same GetCharmerOrOwnerOrSelf, l.6901) and, through the charmer's faction the player takes (SetCharmedBy
 * U l.14377–14378; no affecting player, his charmer is a creature), to every creature of the same faction template
 * (FactionTemplateEntry::IsFriendlyTo, DBCStructure.h l.987–991; the module's UnitDef.faction). ReselectVictim updates every
 * reference's state first (TM l.645–646) and GetCurrentVictim asks it of the kept victim (l.250), so the creature drops him at its next
 * ask and takes its next victim; the reference keeps its threat and is online again when the charm ends (Fable, 7 Dec 2026: the adds do
 * not follow a charmed tank). A raid pet's list is not one of these (it is hostile to a charmed player, isEnemyOf). A creature of
 * another faction than the charmer's (the Shade 974 against 21) with a charmed player on its list: its reaction is not built, an error.
 * A player holding MOD_UNATTACKABLE (isUnattackable) is offline on every creature's list: _IsTargetAcceptable refuses a target that is not
 * targetable for attack (CR l.2629: isTargetableForAttack U l.10524, UNIT_FLAG_NON_ATTACKABLE). The other ShouldBeOffline causes
 * (CanSeeOrDetect, CanCreatureAttack, the IMMUNE_TO_PC flags) hold for no unit here.
 */
function offline(world: World, creature: Unit, unit: Unit): boolean {
  // CanSeeOrDetect: a unit in another phase is not seen (Valithria's dreamers).
  // She whom the raid heals (Valithria) is the scourge's prisoner: only the Suppressers' own script goes for her.
  if (unit.raidUnit) return true;
  if (creature.phase !== unit.phase && !samePhase(creature, unit)) return true;
  if (creature.kind === "pet" || unit.kind !== "player") return false;
  if (isUnattackable(unit)) return true;
  const table = world.boss === undefined ? undefined : charmTables[world.boss];
  if (!table) return false;
  const charm = unit.auras.find((a) => table.charms.includes(a.spell));
  if (!charm) return false;
  const charmer = charm.source;
  if (charmer === undefined) throw new Error(`${unit.name}: the charm ${charm.spell} has no source (its charmer, GetCharmerOrOwnerOrSelf)`);
  if (charmer === creature.id) return true;
  const units = table.units;
  const mine = units[creature.kind]?.faction, hers = units[world.units[charmer]!.kind]?.faction;
  if (mine === undefined || hers === undefined) throw new Error(`${creature.name} or ${unit.name}'s charmer has no faction (UnitDef.faction): the reaction to a charmed player (ShouldBeOffline) is not built`);
  if (mine !== hers) throw new Error(`${creature.name} (faction ${mine}) holds ${unit.name}, charmed by faction ${hers}: the reaction between two factions (GetFactionReactionTo) is not built`);
  return true;
}

/** ThreatReference::IsAvailable (TM.h l.277) of the creature's reference to `id`: on the list, alive and not offline. */
const available = (world: World, creature: Unit, id: number): boolean => {
  const unit = world.units[id];
  return creature.threat[id] !== undefined && !!unit?.alive && !offline(world, creature, unit);
};

function threatRefs(world: World, creature: Unit): ThreatRef[] {
  const taunts = new Map<number, number>();
  let state = TAUNT_STATE_TAUNT;
  for (const a of creature.auras) {
    if (a.since === undefined || !recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_TAUNT)) continue;
    taunts.set(a.source, state++);
  }
  const refs: ThreatRef[] = [];
  for (let id = 0; id < creature.threat.length; id++) {
    if (creature.threat[id] === undefined || !available(world, creature, id)) continue;
    const threat = threatValue(creature, id);
    refs.push({ id, online: creature.threatSuppressed?.includes(id) ? ONLINE_STATE_SUPPRESSED : ONLINE_STATE_ONLINE, taunt: taunts.get(id) ?? TAUNT_STATE_NONE, threat });
  }
  return refs.sort((a, b) => (lowerThan(b, a, 1) ? -1 : lowerThan(a, b, 1) ? 1 : a.id - b.id));
}

/**
 * The creature's victim on its threat list, ThreatManager::GetCurrentVictim (TM l.248–254): the kept one (`threatVictim`,
 * _currentVictimRef), reselected now only when there is none or it is no longer available (l.250–251; ShouldBeOffline: dead,
 * off the list or offline, `available`). Every ask goes through here: the module's UpdateVictim (creature.ts updateVictim → SelectVictim,
 * U l.11313–11322), EffectTaunt (SE l.3533) and the modules' queries. The other reselections are reselectVictim's callers below.
 */
export function victim(world: World, creature: Unit): number | null {
  const current = creature.threatVictim;
  if (current !== undefined && available(world, creature, current)) return current;
  return reselectVictim(world, creature);
}

/** ThreatManager::THREAT_UPDATE_INTERVAL (TM.h l.94). */
export const THREAT_UPDATE_INTERVAL = 1000;

/**
 * ThreatManager::Update (TM l.235–246), which Creature::Update calls for a living creature before its AI (Creature.cpp l.793,
 * UpdateAI l.899): nothing while its threat list is empty (l.237: IsThreatListEmpty(true), offline entries included);
 * else, when its timer is at most the step (l.239), UpdateVictim and the timer back at 1000 ms (l.241–242), otherwise the
 * timer less the step (l.245). The timer starts at 1000 ms when the creature is made (TM l.216) and runs only while the list
 * holds someone, so its phase is the creature's own: from its first threat, then from its last reselection by the timer
 * or by a taunt (TauntUpdate l.557–559). The other reselections (GetCurrentVictim's, a victim's death) leave it running.
 */
export function threatUpdate(world: World, creature: Unit): void {
  if (!creature.alive || creature.kind === "player" || !creature.threat.some((v) => v !== undefined)) return;
  const timer = creature.threatTimer ?? THREAT_UPDATE_INTERVAL;
  if (timer <= world.step) {
    reselectVictim(world, creature);
    creature.threatTimer = THREAT_UPDATE_INTERVAL;
  } else creature.threatTimer = timer - world.step;
}

/** The step's ThreatManager::Update of every creature (threatUpdate), before the creatures' AI (scenario.ts systemsFor). */
export const threatUpdates = (world: World): void => {
  for (const unit of inWorld(world)) threatUpdate(world, unit);
};

/**
 * ThreatManager::TauntUpdate (TM l.534–560), from AuraEffect::HandleModTaunt at a SPELL_AURA_MOD_TAUNT aura's apply and
 * removal on a living creature (SAE l.3604–3615): the taunt states (threatRefs) are read from the auras, the victim is
 * reselected at once and the timer starts again (l.557–559, "so taunt takes effect without waiting").
 */
export function tauntUpdate(world: World, creature: Unit): void {
  if (!creature.alive || creature.kind === "player") return;
  reselectVictim(world, creature);
  creature.threatTimer = THREAT_UPDATE_INTERVAL;
}

/** Whether a runner aura is a SPELL_AURA_MOD_TAUNT one (Dark Command 56222's). */
export const isRunnerTaunt = (aura: Aura): boolean =>
  aura.since !== undefined && recordOf(aura.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_TAUNT) === true;

// HandleModTaunt (SAE l.3604–3615) for the runner's taunt auras, at their apply (spells/auras.ts) and removal (removeAuraEntry).
auraHooks.on((world, unit, aura) => { if (isRunnerTaunt(aura)) tauntUpdate(world, unit); });

/**
 * ThreatManager::UpdateVictim (TM l.625–638) → ReselectVictim (TM l.640–694): the victim chosen now, kept in `threatVictim`
 * (_currentVictimRef, l.630). Null when no unit on the list is available (l.642–643, l.659–660). It runs on the creature's
 * 1 s timer (threatUpdate, TM l.239–242), at a taunt's change (tauntUpdate, l.557–559), when its victim dies (combat.ts kill:
 * RemoveMeFromThreatLists TM l.806–813 → ClearThreat l.584–590) and at an ask with no victim available (victim, l.250–251).
 * [I] The first threat on an empty list reselects at once in AzerothCore (AddThreat l.501–502); here addThreat has no world,
 * so it is the creature's next ask (its AI in the same step or the next) or its timer, whichever comes first.
 * - With no victim before, or one that is gone (l.652–654: dead, off the list or offline, `available`), or the highest still the
 *   victim (l.662–663): the highest.
 * - Else the old victim stays unless the highest passes 110 % of its threat (l.665–666). Past 130 % the highest takes it
 *   whatever its range (l.668–669); past 110 % only within the creature's melee range (l.671–672: Unit::IsWithinMeleeRange,
 *   U l.790–805, melee.ts withinMeleeRange with the leeway).
 * - A ranged highest between 110 % and 130 %: down the list (l.674–690) the first unit within melee range above 110 % takes
 *   it; the old victim reached first, or one at 110 % or below, keeps it.
 * - A taunt: the taunter's reference precedes every other (CompareReferencesLT l.711–712), so it passes both tests at once and
 *   is the victim while the aura lasts; TauntUpdate reselects at once (l.553–558). Its EffectTaunt (spells/threat.ts taunt,
 *   SE l.3512–3543) raised its threat to the highest before (MatchUnitThreatToHighestThreat TM l.514–532), so when the aura
 *   ends the unit it took the creature from needs 110 % of that again (Fable's finding, 24 Nov 2026: Marrowgar went back to
 *   the mage at 28 050 ms of golden 10N spikes 1 the moment Dark Command's aura ended, though she was only marginally ahead).
 * - The fixated target (l.648–650, ThreatManager::FixateTarget): no module fixates.
 */
export function reselectVictim(world: World, creature: Unit): number | null {
  const refs = threatRefs(world, creature);
  const chosen = reselect(world, creature, refs);
  if (chosen === null) delete creature.threatVictim;
  else creature.threatVictim = chosen;
  return chosen;
}

function reselect(world: World, creature: Unit, refs: readonly ThreatRef[]): number | null {
  const highest = refs[0];
  if (!highest) return null;
  const old = creature.threatVictim === undefined ? undefined : refs.find((r) => r.id === creature.threatVictim);
  if (!old || old === highest) return highest.id;
  if (!lowerThan(old, highest, SWITCH_ANY)) return old.id;
  if (lowerThan(old, highest, SWITCH_RANGED)) return highest.id;
  if (withinMeleeRange(creature, world.units[highest.id]!)) return highest.id;
  for (const next of refs) {
    if (next === old) return old.id;
    if (!lowerThan(old, next, SWITCH_ANY)) return old.id;
    if (withinMeleeRange(creature, world.units[next.id]!)) return next.id;
  }
  throw new Error(`${creature.name}'s victim ${old.id} is not on its own threat list (ReselectVictim's desync, TM l.691–692)`);
}

/**
 * A runner aura (with `since`) on a model unit with an effect of that aura type: the [I] modifiers below do not read those
 * (their amounts, their schools), so the damage on such a unit is an error (healTakenModifier reads MOD_HEALING_PCT). A runner unit takes outside damage and
 * heals through the runner's own steps since S2c1 (spells/taken.ts); the modelled defensives (no `since`) keep defensiveModels.ts's
 * numbers. A provider debuff on a creature is skipped (S5a4): the models' damage does not read the boss's debuffs (spec "Model bots keep
 * their output models; … their numbers move only where a model reads a stat"); the runner's damage reads them.
 */
function checkNoRunnerAura(unit: Unit, auraType: number, what: string, read: ReadonlySet<number> = new Set()): void {
  const held = unit.auras.find((a) => {
    if (unit.kind !== "player" && isProviderDebuff(a.spell)) return false;
    if (read.has(a.spell)) return false;
    const r = a.since === undefined ? undefined : recordOf(a.spell);
    return !!r && appliedEffects(unit, a, r).some((e) => e.aura === auraType);
  });
  if (held) throw new Error(`${unit.name} holds the runner aura ${held.spell} (aura type ${auraType}): the models' ${what} (combat.ts) does not read it (S2c)`);
}

/**
 * The runner auras of MOD_DAMAGE_PERCENT_TAKEN a model's damage reads (S6c1 Task 9b [Fable, 6 Dec 2026]): Divine Guardian's 70940 from a
 * runner paladin's Divine Sacrifice (APPLY_AREA_AURA_RAID, misc 127: every school, Spell.dbc read 6 Dec 2026; 6 s). Any other is an error.
 */
// Pain Suppression 33206 (S7a2 Task 3): AddPct of its held −40 % (misc 127) in takenModifier, as Divine Guardian.
// Ancestral Fortitude 16237 and Inspiration 15359 (−10 % physical by the healer's critical heal), on Terenas Menethil in Frostmourne (25 Dec 2026).
const MODEL_TAKEN_AURAS: ReadonlySet<number> = new Set([70940, 33206, 16237, 15359]);

/**
 * The school mask of a model hit (S6c1 Task 9b): a module spell's own (its record, bosses/casts.ts MODULE_DAMAGE; scenario.ts checks every
 * one of the fight's at the build), a model's or a charmed player's [I] hit (spell 0) the white swing's SPELL_SCHOOL_MASK_NORMAL, as
 * spells/taken.ts moduleDamage reads it.
 */
export const modelDamageSchool = (spell: number): number => (spell === 0 ? 1 : moduleSpellInfo(spell).school);

/**
 * The school masks of a boss module's damage spells: those of its `spells` in bosses/casts.ts MODULE_DAMAGE (every damage spell a module
 * deals is there: tests/engine-divine-sacrifice-models.test.ts walks the 10N runs), each from its exported record. A spell without a record
 * or a school is an error: buildScenario calls this, so a model hit never meets a missing school mid-run (S6c1 Task 9b [Fable, 6 Dec 2026]).
 */
export function moduleDamageSchools(module: Pick<BossModule, "spells">): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  for (const id of Object.values(module.spells)) {
    if (!MODULE_DAMAGE.includes(id)) continue;
    const school = moduleSpellInfo(id).school;
    if (!(school > 0)) throw new Error(`spell ${id}: a module damage spell without a school (characters.json moduleSpells; run node tools/character-data.ts)`);
    out.set(id, school);
  }
  return out;
}

/** [I] Damage taken modifiers on a model unit (a runner unit takes spells/taken.ts's steps) for a hit of school mask `school`: its
 * defensives' (defensiveModels.ts: Icebound Fortitude −30 %, Divine Protection −50 %, Shield Wall −60 %, Barkskin −20 %), its sheet's
 * (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN) and, since S6c1, a runner's Divine Guardian 70940 (MODEL_TAKEN_AURAS): AddPct of its held
 * amount for each effect whose misc holds the school, as SpellDamageBonusTaken's GetTotalAuraMultiplierByMiscMask (U l.8720) reads it.
 * A runner's absorb or Divine Sacrifice split on the model is the hit's next step (spells/absorb.ts absorbDamage), not a modifier.
 * `school` may be a function, read only when such an aura is held (a hit on a creature names no module spell). */
export function takenModifier(unit: Unit, school: number | (() => number)): number {
  checkNoRunnerAura(unit, AURA.MOD_DAMAGE_PERCENT_TAKEN, "damage", MODEL_TAKEN_AURAS);
  let factor = 1;
  for (const aura of unit.auras) {
    if (aura.since === undefined || !MODEL_TAKEN_AURAS.has(aura.spell)) continue;
    const mask = typeof school === "number" ? school : school();
    for (const e of appliedEffects(unit, aura, recordOf(aura.spell)!)) if (e.aura === AURA.MOD_DAMAGE_PERCENT_TAKEN && (e.misc & mask)) factor *= addPct(1, heldAmount(aura, e));
  }
  for (const aura of unit.auras) { if (aura.since !== undefined) continue; const d = defensiveOfAura(aura.spell), taken = d && MODEL_DEFENSIVES[d.spell]?.taken; if (taken) factor *= 1 + taken / 100; }
  // The sheet's passive auras (presences, stances, forms: Frost Presence −8 %, Defensive Stance −10 % …).
  if (unit.sheet) factor *= unit.sheet.physicalTaken;
  return factor;
}

/** AURA_INTERRUPT_FLAG_TAKE_DAMAGE (SpellDefines.h), SPELL_ATTR4_DAMAGE_DOESNT_BREAK_AURAS (SharedDefines.h l.532). */
const TAKE_DAMAGE = 0x2, DAMAGE_DOESNT_BREAK_AURAS = { ex: 4, bit: 0x00004000 };
/** The extra fields of a damage event (stream.ts); `absorbed`: the points an absorb took (spells/absorb.ts). */
export type DamageExtra = { crit?: true; resisted?: number; tick?: true; blocked?: number; glancing?: true; absorbed?: number; offhand?: true };

/**
 * Unit::DealDamage (U l.990–1280) of damage already mitigated: the boss module's DamageTaken hook (hooks.ts, after
 * mitigation as there), the health, the damage event, the death. A landed 0 still sends its event, as before. The spell
 * runner (cast.ts strike) and the melee code (spells/melee.ts) come here after their own damage-taken step
 * (damage.ts damageTaken, melee.ts meleeDamageTaken): one taken step per damage.
 */
export function applyDamage(world: World, source: Unit, unit: Unit, spell: number, landed: number, extra: DamageExtra = {}): number {
  if (!unit.alive) return 0;
  const hook = world.boss === undefined ? undefined : damageHooks[world.boss];
  if (hook) landed = Math.max(0, Math.round(hook(world, source, unit, landed, extra, spell)));
  const dealt = Math.min(unit.hp, landed);
  // RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_TAKE_DAMAGE, the damaging spell) before the damage is checked (U l.1037–1048: absorbed
  // damage breaks them too), unless the spell has SPELL_ATTR4_DAMAGE_DOESNT_BREAK_AURAS (17 Dec 2026, the hunter's and the rogue's crowd
  // controls: Freezing Trap Effect 14309, Gouge 1776, Blind 2094, Sap 51724). A spell without an exported record (a module's) is taken as
  // without the attribute [I]. The runner's held auras only (with `since`).
  const by = spell ? recordOf(spell) : undefined;
  if (!(by && recordHasAttr(by, DAMAGE_DOESNT_BREAK_AURAS)))
    for (const aura of [...unit.auras]) {
      if (aura.since === undefined || (spell && aura.spell === spell)) continue;
      if (((recordOf(aura.spell)?.auraInterruptFlags ?? 0) & TAKE_DAMAGE) !== 0) removeAuraEntry(world, unit, aura, "default");
    }
  // The owner's attacked signal to his controlled creatures (U l.1014–1021: not for a DOT's tick, not at himself; petAI.ts).
  if (source !== unit && extra.tick !== true) takenHooks.ownerAttackedBy?.(world, unit, source);
  // A rage user's rage from the damage taken (U l.1146–1151, l.1291–1297; spells/rage.ts through the hook the runner sets).
  takenHooks.rage?.(world, source, unit, landed, extra.absorbed ?? 0);
  // A unit that keeps its health (the training dummy) logs the hit, as AzerothCore's combat log does, and loses nothing.
  if (!unit.keepsHealth) unit.hp -= dealt;
  emit(world, { e: "damage", source: source.id, unit: unit.id, spell, amount: dealt, ...extra });
  if (unit.hp <= 0) kill(world, unit, source);
  return dealt;
}

/** The module's AtTargetAttacked hook (hooks.ts attackHooks): `attacker` attacks `unit` (a swing, a spell hit or missed). */
export function attacked(world: World, attacker: Unit, unit: Unit, initialAggro: boolean): void {
  const hook = world.boss === undefined ? undefined : attackHooks[world.boss];
  if (hook && unit.alive) hook(world, attacker, unit, initialAggro);
}

/**
 * [I] Damage from code outside the runner and melee.ts (the boss modules and bots.ts's models). A runner unit takes
 * it through the runner's own steps (spells/taken.ts moduleDamage: damageTaken or meleeDamageTaken, the absorbs, the taken
 * procs); a model unit's one taken step is takenModifier (the modelled defensives, the sheet's MOD_DAMAGE_PERCENT_TAKEN),
 * then applyDamage, then the victim's side of the proc event for the runner auras it holds (a druid's Living Seed: spells/hooks.ts
 * takenHooks.modelVictim, procs.ts procModelVictim; Fable's decision 5, 25 Nov 2026).
 */
export function dealDamage(world: World, source: Unit, unit: Unit, spell: number, amount: number, extra: DamageExtra = {}, opts: HitOpts = {}): void {
  if (!unit.alive || amount <= 0) return;
  // A module spell whose damage is a periodic aura's tick (spells/aoe.ts isPeriodicDamage: APPLY_AURA and PERSISTENT_AREA_AURA alike) is a
  // tick (DamageEffectType DOT, AuraEffect::HandlePeriodicDamageAurasTick SAE l.6307–6455) for every step below: its immunity, the AoE
  // reduction, the taken step, the absorbs and the procs (taken.ts), no OwnerAttackedBy (U l.1014–1021) and the periodic log
  // (SendPeriodicAuraLog SAE l.6452: the damage event's `tick`).
  const info = spell !== 0 && isModuleSpell(spell) ? moduleSpellInfo(spell) : null;
  if (info && extra.tick !== true && isPeriodicDamage(info)) extra = { ...extra, tick: true };
  // A player's school immunity (spells/immunity.ts isImmuneToOutsideHit through takenHooks.immuneOutside; charmed runners Task 11): the hit is immune, nothing taken. An immune
  // hit raises no procs: no proc row of the export lists PROC_HIT_IMMUNE (checked 7 Dec 2026), the default masks need NORMAL or CRITICAL
  // (SpellMgr.cpp l.944–953).
  if (takenHooks.immuneOutside?.(world, source, unit, spell, extra.tick === true)) { emit(world, { e: "miss", source: source.id, unit: unit.id, spell, outcome: "immune" }); return; }
  // A persistent area's tick then asks its caster's SpellHitResult (SAE l.6318–6321; spells/rolls.ts persistentAreaTickHit, on the caster's
  // own stream): a miss, resist or deflect deals nothing and logs nothing ("Consecrate ticks can miss and will not show up in the combat
  // log"). The caster is the dynamic object's (HitOpts.caster), else the damage's source.
  if (info && extra.tick === true && isPersistentAreaDamage(info)) {
    const caster = opts.caster ?? source;
    if (persistentAreaTickHit(world, unitRng(world, caster), caster, unit, info) !== "hit") return;
  }
  if (casterState(unit)) return requireTaken("damage")(world, source, unit, spell, amount, extra, opts);
  // The hit's school only where a held runner aura reads it (a model player's: Divine Guardian, Divine Sacrifice; S6c1 Task 9b).
  const school = () => modelDamageSchool(spell);
  let landed = Math.round(amount * takenModifier(unit, school));
  // A module's area spell at a pet outside the runner: the NPC's AoE reduction after the taken step (spells/aoe.ts, as taken.ts moduleDamage).
  if (unit.kind === "pet" && spell !== 0) landed = moduleAoeAtPet(unit, moduleSpellInfo(spell), extra.tick === true, landed, !controlledByPlayer(world, source));
  // A runner's absorb (a priest's Power Word: Shield) or Divine Sacrifice split on the model: CalcAbsorbResist's order, the taken step
  // above, then SCHOOL_ABSORB (U l.2414–2490), then SPLIT_DAMAGE_PCT (U l.2620–2690), through the one absorb function for runner and model
  // victims (spells/absorb.ts absorbDamage, set by runner.ts) [Fable, 6 Dec 2026, Q1]. A model without such an aura takes the old path.
  if (landed > 0 && holdsAbsorb(unit)) {
    const r = requireTaken("modelAbsorb")(world, source, unit, landed, school(), spell, world.time);
    landed = r.damage;
    if (r.absorbed) extra = { ...extra, absorbed: (extra.absorbed ?? 0) + r.absorbed };
  }
  const dealt = applyDamage(world, source, unit, spell, landed, extra);
  takenHooks.modelVictim?.(world, source, unit, spell, dealt, extra, world.time);
}

/** SPELL_AURA_SPLIT_DAMAGE_PCT (SAD l.84). */
const SPLIT_DAMAGE_PCT = 81;
const ABSORBING = new Map<number, boolean>();
/**
 * Whether a model unit holds a runner aura (with `since`) with a SCHOOL_ABSORB or SPLIT_DAMAGE_PCT effect (a runner priest's Power Word:
 * Shield, a runner paladin's Sacred Shield or Divine Sacrifice 64205), by spell, cached: the gate of the model's CalcAbsorbResist part
 * (S7a1 Task 2 [Fable, 6 Dec 2026, Q1]; S6c1 Task 9b's holdsSplit before).
 */
export function holdsAbsorb(unit: Unit): boolean {
  return unit.auras.some((a) => {
    if (a.since === undefined) return false;
    let has = ABSORBING.get(a.spell);
    if (has === undefined) ABSORBING.set(a.spell, (has = (recordOf(a.spell)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && (e.aura === AURA.SCHOOL_ABSORB || e.aura === SPLIT_DAMAGE_PCT))));
    return has;
  });
}

/** The runner's taken path (spells/hooks.ts takenHooks, set by runner.ts); an error when a runner unit exists without it. */
function requireTaken<K extends "damage" | "heal" | "modelAbsorb">(kind: K): NonNullable<(typeof takenHooks)[K]> {
  const hook = takenHooks[kind];
  if (!hook) throw new Error(`a runner unit takes outside ${kind} without runner.ts loaded (spells/hooks.ts takenHooks.${kind} is not set)`);
  return hook as NonNullable<(typeof takenHooks)[K]>;
}

/**
 * Healing taken modifiers on a model unit (a runner unit takes spells/taken.ts modelHeal):
 * - the sheet's and the held runner auras' MOD_HEALING_PCT as one list (S5a3: the sheet's passives and its received buffs, Tree of Life's
 *   34123 and Improved Devotion Aura's 63514, group 1094; an area application of a runner druid's Tree aura before, S3a1 Task 9):
 *   SpellHealingBonusTaken's part that needs no spell (U l.9487–9499), AddPct of the smallest negative then the largest positive
 *   (GetMaxNegativeAuraModifier, GetMaxPositiveAuraModifier read all of a unit's auras, so rule 3 changes nothing here), as
 *   spells/heal.ts modelHealingTaken; without one the factor stays 1 exactly. A boss module's aura (no `since`) is not read, as before;
 * - × its modelled defensives' healing (defensiveModels.ts: Vampiric Blood +35 %). [I] AzerothCore would take only the larger positive of
 *   the two (GetMaxPositiveAuraModifier); the modelled defensive multiplies: an open point.
 */
export function healTakenModifier(unit: Unit): number {
  const runner = unit.auras.filter((a) => a.since !== undefined).flatMap((a) => {
    const record = recordOf(a.spell);
    return record ? appliedEffects(unit, a, record).filter((e) => e.aura === MOD_HEALING_PCT).map((e) => heldAmount(a, e)) : [];
  });
  for (const e of unit.sheet?.auraEffects ?? []) if (e.aura === MOD_HEALING_PCT) runner.push(e.amount);
  for (const a of unit.auras) if (a.healing !== undefined) runner.push(a.healing);
  let factor = 1;
  const lo = Math.min(0, ...runner), hi = Math.max(0, ...runner);
  if (lo) factor = addPct(factor, lo);
  if (hi) factor = addPct(factor, hi);
  for (const aura of unit.auras) { if (aura.since !== undefined) continue; const d = defensiveOfAura(aura.spell), healing = d && MODEL_DEFENSIVES[d.spell]?.healing; if (healing) factor *= 1 + healing / 100; }
  return factor;
}

export function heal(world: World, source: Unit, unit: Unit, spell: number, amount: number): void {
  if (!unit.alive || amount <= 0) return;
  // A model's heal at a player holding a school immunity (spells/immunity.ts isImmuneToModelHeal through takenHooks.immuneModelHeal; charmed runners Task 11).
  if (spell === 0 && takenHooks.immuneModelHeal?.(world, source, unit)) { emit(world, { e: "miss", source: source.id, unit: unit.id, spell, outcome: "immune" }); return; }
  // A runner unit takes outside heals through the runner's steps (spells/taken.ts modelHeal); a model unit through healTakenModifier.
  if (casterState(unit)) return requireTaken("heal")(world, source, unit, spell, amount);
  const healed = Math.min(unit.maxHp - unit.hp, Math.round(amount * healTakenModifier(unit)));
  if (healed <= 0) return;
  unit.hp += healed;
  emit(world, { e: "heal", source: source.id, unit: unit.id, spell, amount: healed });
}

/**
 * Unit::Kill (U l.13760–13896) of a unit, or (`spiritOver`) Spirit of Redemption's end: HandleSpiritOfRedemption's removal calls
 * setDeathState(JustDied) alone (SAE l.1909–1912), without Kill's procs, its Spirit of Redemption test and its killer's and module's hooks.
 */
export function kill(world: World, unit: Unit, killer?: Unit, opts: { spiritOver?: true } = {}): void {
  // Unit::Kill's KILL proc of the killer (U l.13760–13778), before setDeathState (spells/procs.ts procKill; S8a1 Task 11). At the step's
  // time, as the cancel below [I]: applyDamage does not carry the exact ms. A death without a killer (a module's) raises none.
  if (killer && !opts.spiritOver) castHooks.procKill?.(world, killer, unit, world.time);
  // Spirit of Redemption (Unit::Kill U l.13786–13823; spells/spiritOfRedemption.ts, the Holy Priest, 17 Dec 2026): a priest player holding
  // the talent 20711 does not die but becomes the spirit 27827; setDeathState waits for its end. Kill goes on without it (l.13827–13831):
  // the killer's pet and a creature killer hear KilledUnit (l.13833–13840, l.13859–13861); JustDied is a creature victim's (l.13893–13896).
  if (!opts.spiritOver && castHooks.spiritOfRedemption?.(world, unit, world.time)) {
    if (killer) castHooks.killedUnit?.(world, killer, unit);
    return;
  }
  // Player::setDeathState removes the player's pet first (RemovePet P l.1103), before Unit::setDeathState below (S8a2 pet.ts).
  if (unit.kind === "player" && unit.pet !== undefined) removePet(world, unit, world.time);
  // Player::setDeathState keeps the self-resurrection spell before the auras go (P l.1104–1112, l.1133–1134; spells/selfRes.ts).
  const selfRes = castHooks.selfResAtDeath?.(unit, world.time);
  if (selfRes !== undefined) unit.selfRes = selfRes;
  unit.alive = false;
  unit.hp = 0;
  unit.move = { kind: "none" };
  unit.cast = null;
  // Unit::setDeathState interrupts the casts under way (InterruptNonMeleeSpells U l.11200–11201: the spell runner's
  // Spell::cancel, spells/cast.ts cancelCast) before it removes the auras (U l.11205).
  castHooks.cancel?.(world, unit, world.time);
  removeAllAurasOnDeath(world, unit);
  emit(world, { e: "death", unit: unit.id });
  leaveThreatLists(world, unit);
  if (opts.spiritOver) return;
  // Unit::Kill informs the killer's pet (KilledUnit, after setDeathState, U l.13832–13840) and a creature killer (l.13888–13891): petAI.ts.
  if (killer) castHooks.killedUnit?.(world, killer, unit);
  // The module's JustDied (hooks.ts deathHooks; Unit::Kill U l.13892–13896).
  const died = world.boss === undefined ? undefined : deathHooks[world.boss];
  died?.(world, unit);
}

/**
 * Unit::RemoveAllAurasOnDeath (U l.5423–5444), for kill and Spirit of Redemption (Unit::Kill U l.13811).
 */
export function removeAllAurasOnDeath(world: World, unit: Unit): void {
  // RemoveAllAurasOnDeath's applied auras first (U l.5427–5434): the unit's applications of the persistent area auras
  // (spells/area.ts). The unit's own areas stay: setDeathState removes no dynamic object (area.ts head).
  castHooks.leaveAreas?.(world, unit);
  // A runner owner's area aura applications on the others (spells/areaAura.ts): its form, and with it the form's passive (Tree of
  // Life's 34123), goes at its death (RemoveAllAurasOnDeath; HandleShapeshiftBoosts' RemoveOwnedAura SAE l.1613–1618).
  castHooks.leaveOwnedAreas?.(world, unit, world.time);
  // The auras the spell runner put on the unit go with mode death, unless passive (without SPELL_ATTR7_DISABLE_AURA_WHILE_DEAD) or
  // death-persistent (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD, SpellInfo::IsDeathPersistent SI l.1262–1265). Only the unit's own: the auras it
  // cast on others stay (they are owned by their holders). The boss modules' auras on a dead unit are left as before (no `since`).
  for (const aura of [...unit.auras]) {
    const record = aura.since === undefined ? undefined : recordOf(aura.spell);
    if (!record) continue;
    if ((!recordHasAttr(record, PASSIVE) || recordHasAttr(record, DISABLE_AURA_WHILE_DEAD)) && !recordHasAttr(record, ATTR.ALLOW_AURA_WHILE_DEAD))
      removeAuraEntry(world, unit, aura, "death");
  }
}

/**
 * The unit leaves every threat list, a creature whose victim it was reselecting at once: setDeathState's CombatStop (U l.11197 →
 * ClearInCombat U l.10469 → CombatManager::EndAllPvECombat CM l.347: RemoveMeFromThreatLists TM l.806–813, ClearThreat TM l.584–590), and
 * Spirit of Redemption's CombatStop (Unit::Kill U l.13814).
 */
export function leaveThreatLists(world: World, unit: Unit): void {
  for (const other of inWorld(world)) {
    if (other.threat[unit.id] === undefined) continue;
    delete other.threat[unit.id];
    if (other.threatVictim === unit.id && other.alive) reselectVictim(world, other);
  }
}

/**
 * A taunt (SPELL_AURA_MOD_TAUNT with the attack-me effect): the caster's threat becomes the top of the
 * creature's list plus one and it turns on the caster at once; the aura lasts 3 s. False: it is immune.
 */
export function taunt(world: World, caster: Unit, creature: Unit, spell: number): boolean {
  // A creature immune to taunts ignores it (ApplySpellImmune IMMUNITY_STATE SPELL_AURA_MOD_TAUNT).
  if (creature.tauntImmune) return false;
  const top = Math.max(0, ...creature.threat.flatMap((v, id) => (v === undefined ? [] : [threatValue(creature, id)])));
  creature.threat[caster.id] = top + 1;
  // A taunting reference is never suppressed (ShouldBeSuppressed TM l.125–126); its threat is added (AddThreat l.477–484).
  if (creature.threatSuppressed?.includes(caster.id)) setSuppressed(creature, caster.id, false);
  // Its own rule: the victim at once, so the list's next selection starts from the taunter (victim's old reference). Its
  // aura's apply restarts the 1 s timer as TauntUpdate does (TM l.557–559), and its removal is a TauntUpdate (removeAuraEntry).
  creature.threatVictim = caster.id;
  creature.threatTimer = THREAT_UPDATE_INTERVAL;
  creature.target = caster.id;
  emit(world, { e: "target", unit: creature.id, target: caster.id });
  addAura(world, creature, spell, 3000, caster);
  const held = creature.auras.find((a) => a.spell === spell);
  if (held) held.taunt = true;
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

/**
 * A module's aura of one caster (Aura::CanStackWith SA l.2061–2155: the same spell from another caster with a non-area PERIODIC_DAMAGE
 * effect stacks, l.2122–2151): refreshes `source`'s own, else adds one beside the others' (S7a2 Task 9, Deathwhisper's Frost Fever 67767).
 * addAura, which merges by spell whatever the source, stays for every other caller.
 */
export function addAuraFrom(world: World, unit: Unit, spell: number, durationMs: number, source: Unit): void {
  const existing = unit.auras.find((aura) => aura.spell === spell && aura.source === source.id);
  if (existing) existing.until = world.time + durationMs;
  else {
    unit.auras.push({ spell, until: world.time + durationMs, source: source.id });
    emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id });
  }
}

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
  // tanks' Vampiric Blood) is built by its module, which does what its script does (aura.health). A module's taunt aura
  // (combat.ts taunt) goes as HandleModTaunt's removal (SAE l.3604–3615): a TauntUpdate.
  if (aura.since === undefined) {
    if (aura.taunt) tauntUpdate(world, unit);
    return;
  }
  // The unit's numbers its effects changed (the haste's swing timer, hooks.ts auraHooks), as _UnapplyAura's effect handlers.
  auraHooks.changed(world, unit, aura, false, at);
  const names = scriptNamesOf(aura.spell);
  const record = recordOf(aura.spell);
  // A script name with no script built (neither its AuraScript nor a SpellScript of that name) is an error, never skipped.
  for (const name of names) requireScript("aura", aura.spell, name);
  for (let i = 0; i < 3; i++) {
    // The effect's handler first (AuraEffect::HandleEffect SAE l.786–803): HandleAuraModIncreaseHealth's removal (SAE
    // l.4498–4508): alive, the health − the amount when above it, else 1; then the maximum − the amount through UNIT_MOD_HEALTH's
    // TOTAL_VALUE, times its TOTAL_PCT (spells/stamina.ts increaseHealthMax: the ICC zone buff's percent, 17 Dec 2026).
    const health = record?.effects.find((x) => x.i === i && AURA_EFFECTS.has(x.effect) && x.aura === AURA.MOD_INCREASE_HEALTH);
    if (health) {
      const amount = aura.amounts?.[i] ?? 0;
      if (unit.alive) unit.hp = unit.hp > amount ? unit.hp - amount : 1;
      unit.maxHp -= increaseHealthMax(unit, amount, false);
      if (unit.hp > unit.maxHp) unit.hp = unit.maxHp; // SetMaxHealth U l.12103–12104
    }
    // HandleAuraModTotalThreat's removal (SAE l.3588–3602; Fade 586): a living player holder's living caster updates its references.
    if (record?.effects.some((x) => x.i === i && AURA_EFFECTS.has(x.effect) && x.aura === MOD_TOTAL_THREAT) && unit.alive && unit.kind === "player") {
      const caster = world.units[aura.source];
      if (caster?.alive) updateMyTempModifiers(world, caster, aura);
    }
    // HandleAuraConvertRune's removal (SAE l.5828–5829): Player::RemoveRunesByAuraEffect (P l.13759–13769) for a unit with runes.
    const runes = casterState(unit)?.runes;
    if (runes && record?.effects.some((x) => x.i === i && AURA_EFFECTS.has(x.effect) && x.aura === AURA.CONVERT_RUNE)) removeRunesByAura(world, unit, runes, auraKey(unit.id, aura));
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
  // spell_linked_spell after the effects (U l.4698 → Aura::HandleAuraSpecificMods): first the remove links (data.ts removeLinksOf, SA
  // l.1384–1392): a negative id's auras leave the holder whoever cast them (RemoveAurasDueToSpell, AURA_REMOVE_BY_DEFAULT); a positive one
  // the holder casts at itself, triggered, with the aura's caster as the original caster, unless the aura went by death: not built.
  for (const link of removeLinksOf(aura.spell)) {
    if (link > 0) { if (mode !== "death") throw new Error(`aura ${aura.spell}: its spell_linked_spell remove cast of ${link} (SA l.1389–1390) is not built`); continue; }
    for (const linked of unit.auras.filter((a) => a.spell === -link)) removeAuraEntry(world, unit, linked, "default", at);
  }
  // Then the aura links (data.ts auraLinksOf, SA l.1394–1402): Unit::RemoveAura(link, casterGUID, 0, removeMode) takes every aura of the
  // linked spell by the same caster, with this remove mode. An immunity link (a negative id, ApplySpellImmune's removal) is not built.
  for (const link of auraLinksOf(aura.spell)) {
    if (link < 0) throw new Error(`aura ${aura.spell}: its spell_linked_spell immunity to spell ${-link} on ${unit.name} (SA l.1398–1399) is not built`);
    for (const linked of unit.auras.filter((a) => a.spell === link && a.source === aura.source)) removeAuraEntry(world, unit, linked, mode, at);
  }
  // Then the class cases of the removal part (SAU l.1659–1925; spells/specificMods.ts: Rapture), with the remove mode; the caster is the
  // aura's (Aura::GetCaster), null when it is gone from the world.
  auraHooks.specificMods(world, world.units[aura.source] ?? null, unit, aura, false, false, at, mode);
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
  // No trigger, or one neither Spell.dbc nor spell_dbc has (GetSpellInfo null, l.1352–1354: Lightning Shield 49281's 26545): nothing.
  if (!e.trigger || isAbsentSpell(e.trigger)) return;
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
