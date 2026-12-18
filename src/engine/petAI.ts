// PetAI (src/server/game/AI/CoreAI/PetAI.cpp, "PAI") for a player's pet (S8a2 Task 6). mod-playerbots sets every bot's new pet to
// Playerbots.DefaultPetStance 1, REACT_DEFENSIVE (PlayerbotAIConfig.cpp l.755; SetPetStanceAction PB Ai/Base/Actions/PetsAction.cpp
// l.442–502 at the "new pet" trigger, GenericHunterNonCombatStrategy.cpp l.31), in COMMAND_FOLLOW, and never commands it otherwise ("pet
// attack" is a chat command only). So the pet attacks what it is sent at: OwnerAttacked (l.472–489) from its owner's harmful spells
// (Spell::_cast S l.3966–3976) and melee swings (U l.2796–2804), OwnerAttackedBy (l.451–470) and KilledUnit (l.413–436); without a victim
// it follows its owner (HandleReturnMovement l.555–606). A defensive pet's UpdateAI never selects a target itself (l.193–210: only an
// aggressive or staying one). The charm info's flags are kept on Unit.ai: `petReturning` (IsReturning), `petFollowing` (IsFollowing).
// The guardians (guardians.ts, 17 Dec 2026: a controllable guardian's AI is PetAI, PAI l.32–42) run the same AI, REACT_AGGRESSIVE
// (Guardian::InitStats TemporarySummon.cpp l.445): without a victim they select one (SelectNextTarget(true), l.193–204), each follows at its
// own angle (Minion::m_followAngle), and every controlled unit hears OwnerAttacked (Spell::_cast S l.3969–3974, U l.2796–2804: m_Controlled).
// The human's pet bar (18 Dec 2026, training/petBar.ts) commands his pet: CMSG_PET_ACTION's ACT_COMMAND and ACT_REACTION
// (WorldSession::HandlePetActionHelper, Handlers/PetHandler.cpp "PH" l.150–323: petCommand, petSetReact) and CMSG_PET_SET_ACTION's autocast
// (HandlePetSetAction PH l.696–838 → Pet::ToggleAutocast, Pet.cpp l.2275–2318: petToggleAutocast). The charm info's command state (COMMAND_STAY
// or COMMAND_FOLLOW), react state and the flags IsAtStay, IsCommandAttack and IsCommandFollow are kept on Unit.ai beside the two above
// (`petCommand`, `petReact`, `petAtStay`, `petCommandAttack`, `petCommandFollow`, `petStay` the saved stay position, `petAutocast` m_autospells);
// absent, a pet follows, defensive (a guardian aggressive), and autocasts its kind's list: mod-playerbots' pets are never commanded.

import type { Unit, World } from "./types.ts";
import { inWorld, type System } from "./world.ts";
import { controlledOf, ownerOf, PETS, petOf } from "./pet.ts";
import { chase, follow, movePoint, stopMoving } from "./movement.ts";
import { isAttackable } from "./units.ts";
import { startAttack, stopAttack } from "./spells/swing.ts";
import { castHooks, takenHooks } from "./spells/hooks.ts";
import { casterState } from "./spells/state.ts";
import { AURA_EFFECTS, petDataOf, recordOf, spellInfo, type PetData, type SpellInfo } from "./spells/data.ts";
import { auraEffectsOfType } from "./spells/mods.ts";
import { levelForTarget } from "./spells/melee.ts";
import { petKindOf } from "./character/petSheet.ts";
import { isPositiveSpell } from "./spells/procs.ts";
import { canCast, type Intent } from "./spells/castable.ts";
import { checkCastable, selectTargets } from "./spells/cast.ts";
import { hasInArc } from "./spells/meleeTable.ts";
import { angleTo } from "./geometry.ts";
import { range, unitRng } from "./rng.ts";
import { withinMeleeRange } from "./spells/reach.ts";
import type { Decider } from "./spells/runner.ts";
import { guardianScriptOf } from "./guardianScripts.ts";
import { powerCostOf } from "./spells/damage.ts";
import { CONTACT_DISTANCE } from "./combat.ts";

/** PetAI::StartChase's ChaseAngle (PAI l.663–674): behind a creature, π ± π/4, for a pet whose combat range is 0 (a melee pet). */
const BEHIND = { rel: Math.PI, tol: Math.PI / 4 } as const;

/** Unit::GetVictim of a pet: the unit its melee attacks (Unit::m_attacking), alive, or null. */
const victimOf = (world: World, pet: Unit): Unit | null => {
  const id = casterState(pet)?.melee.target ?? null;
  const u = id === null ? null : world.units[id] ?? null;
  return u && u.alive ? u : null;
};

/**
 * Creature::CanCreatureAttack of a pet at a target, as far as the engine holds it: a live attackable unit (a module's creature; a raid unit
 * never). The visibility distances of _needToStop (PAI l.54–61) are not built [I]: no room here is that large.
 */
const canCreatureAttack = (world: World, target: Unit): boolean => target.alive && target.kind !== "player" && target.kind !== "pet" && isAttackable(world, target);

/** CharmInfo's command state (CharmInfo.h: COMMAND_STAY 0, COMMAND_FOLLOW 1); absent: follow (the pet's start, CharmInfo::CharmInfo). */
export type PetCommandState = "stay" | "follow";
/** The react states (ReactStates, Unit.h: REACT_PASSIVE 0, REACT_DEFENSIVE 1, REACT_AGGRESSIVE 2). */
export type PetReact = "passive" | "defensive" | "aggressive";
/** A pet's react state: its own (petSetReact), else a guardian's REACT_AGGRESSIVE (TemporarySummon.cpp l.445), else mod-playerbots' REACT_DEFENSIVE. */
export const petReactOf = (pet: Unit): PetReact => (pet.ai.petReact as PetReact | undefined) ?? (pet.ai.guardian !== undefined ? "aggressive" : "defensive");
/** A pet's command state (petCommand), follow when none was given. */
export const petCommandOf = (pet: Unit): PetCommandState => (pet.ai.petCommand as PetCommandState | undefined) ?? "follow";
/** CharmInfo::IsCommandAttack. */
export const petCommandAttack = (pet: Unit): boolean => pet.ai.petCommandAttack === true;
/** The charm info's flags kept only for a commanded pet: absent is false (a bot's pet never holds them). */
type CommandFlag = "petAtStay" | "petCommandAttack" | "petCommandFollow";
const setFlag = (pet: Unit, flag: CommandFlag, on: boolean): void => { if (on) pet.ai[flag] = true; else delete pet.ai[flag]; };

/**
 * PetAI::ClearCharmInfoFlags (PAI l.816–829): IsAtStay, IsCommandAttack, IsCommandFollow, IsFollowing and IsReturning all false.
 */
function clearCharmInfoFlags(pet: Unit): void {
  setFlag(pet, "petAtStay", false);
  setFlag(pet, "petCommandAttack", false);
  setFlag(pet, "petCommandFollow", false);
  pet.ai.petFollowing = false;
  pet.ai.petReturning = false;
}

const f = Math.fround;
/** ENTRY_IMP 416, ENTRY_WATER_ELEMENTAL 510, ENTRY_WATER_ELEMENTAL_PERM 37994 (PetAI.h l.29–31): the caster pets of _canMeleeAttack. */
const CASTER_PET_ENTRIES: ReadonlySet<number> = new Set([416, 510, 37994]);
/** IMP_FIREBOLT_RANK_1–9 and WATER_ELEMENTAL_WATERBOLT_1–2 (PetAI.h l.33–43): the bolts _canMeleeAttack looks for among the autocasts. */
const CASTER_PET_BOLTS: ReadonlySet<number> = new Set([3110, 7799, 7800, 7801, 7802, 11762, 11763, 27267, 47964, 31707, 72898]);

/**
 * PetAI::_canMeleeAttack (PAI l.100–144) and the combatRange it sets: any pet but the caster pets may (combat range 0); the Imp (the
 * Destruction Warlock's) and the Water Elementals (the Frost Mage's glyphed one, 17 Dec 2026) only while one of its autocast spells
 * (GetPetAutoSpellOnPos: petAI.ts autocastSpells) is its bolt (Firebolt, Waterbolt) whose power cost (SpellInfo::CalcPowerCost: damage.ts
 * powerCostOf) its mana pays, its combat range then the bolt's GetMaxRange. Read by StartChase (l.663–674) and by _doMeleeAttack (l.91–98:
 * no melee without it; swing.ts runPetSwing).
 */
export function petMeleeReach(pet: Unit): { melee: boolean; combatRange: number } {
  const entry = petKindOf(pet).entry;
  if (entry === undefined || !CASTER_PET_ENTRIES.has(entry)) return { melee: true, combatRange: 0 };
  for (const id of autocastSpells(pet)) {
    if (!CASTER_PET_BOLTS.has(id)) continue;
    const spell = spellInfo(id);
    if ((pet.power ?? 0) >= powerCostOf(pet, spell)) return { melee: true, combatRange: spell.cast.range };
  }
  return { melee: false, combatRange: 0 };
}

/**
 * MotionMaster's MOTION_SLOT_CONTROLLED of a pet as the engine holds it: a fear or confuse, a charge or a creature's jump (movement.ts
 * moveJump's `resume`) moves it, not its AI.
 */
const controlledMotion = (pet: Unit): boolean =>
  pet.move.kind === "flee" || pet.move.kind === "confused" || (pet.move.kind === "point" && (pet.move.jump === true || pet.move.charge !== undefined));

/**
 * PetAI::CanAttack (PAI l.709–790): a live target it may attack (canCreatureAttack); a passive pet only on command (l.733–735); while returning,
 * yes unless the owner clicked follow (l.744–746); at stay, within melee range or on command (l.748–750); attacking another unit, a switch only
 * to its owner's selection on command (l.752–775; Player::GetSelectedUnit, the owner's Unit.target); following, yes unless returning
 * (l.785–787). A pet nobody commanded (defensive, following) may attack every target. The crowd-control check (l.740–742: a target under a
 * breakable crowd control only on command) is not built: a module creature of the fights holds none [I]; nor the taunt's switch (l.756–760).
 */
function canAttack(world: World, pet: Unit, target: Unit): boolean {
  if (!canCreatureAttack(world, target)) return false;
  if (petReactOf(pet) === "passive") return petCommandAttack(pet);
  if (pet.ai.petReturning === true) return pet.ai.petCommandFollow !== true;
  if (petCommandOf(pet) === "stay") return withinMeleeRange(pet, target) || petCommandAttack(pet);
  const victim = victimOf(world, pet);
  if (victim && victim !== target) {
    const owner = ownerOf(world, pet);
    const selected = owner?.target ?? null;
    if (selected !== null && petCommandAttack(pet)) return target.id === selected;
  }
  return pet.ai.petReturning !== true;
}

/**
 * PetAI::DoAttack (PAI l.627–661): Unit::Attack(target, true) (the melee timer, swing.ts startAttack); with chase the charm info's flags cleared
 * but IsCommandAttack kept (l.645–648) and StartChase (below); without (a pet at stay within melee range, l.651–657) the flags cleared, IsAtStay, and MoveIdle.
 */
function doAttack(world: World, pet: Unit, target: Unit, at: number, chaseIt = true): void {
  pet.target = target.id;
  startAttack(pet, target.id, at);
  if (chaseIt) {
    const command = petCommandAttack(pet);
    clearCharmInfoFlags(pet);
    setFlag(pet, "petCommandAttack", command);
    // StartChase (l.663–674): nothing when _canMeleeAttack refuses (an Imp without the mana for its Firebolt: it stays); else ChaseRange(0,
    // combatRange) with the angle behind a creature for a combat range of 0 (none behind a player or a pet). ChaseRange(0, max)
    // (MotionMaster.cpp l.47) has MaxRange max and MaxTolerance max − CONTACT_DISTANCE: movement.ts chase's range r gives MaxRange r +
    // CONTACT_DISTANCE and MaxTolerance r (ChaseRange(float), l.46), so r = max − CONTACT_DISTANCE is the same chase.
    const reach = petMeleeReach(pet);
    if (!reach.melee) return;
    if (reach.combatRange === 0) chase(pet, target, target.kind === "player" || target.kind === "pet" ? undefined : BEHIND);
    else chase(pet, target, undefined, f(reach.combatRange - CONTACT_DISTANCE));
    return;
  }
  clearCharmInfoFlags(pet);
  setFlag(pet, "petAtStay", true);
  stopMoving(world, pet);
}

/**
 * PetAI::AttackStart (PAI l.438–449): CanAttack, then DoAttack, with chase unless commanded to stay without an attack command.
 */
export function petAttackStart(world: World, pet: Unit, target: Unit, at: number): void {
  if (!canAttack(world, pet, target)) return;
  doAttack(world, pet, target, at, petCommandOf(pet) !== "stay" || petCommandAttack(pet));
}

/**
 * PetAI::OwnerAttacked (PAI l.472–489): the owner attacked `target`; each live unit he controls (m_Controlled: his pet and guardians,
 * pet.ts controlledOf; S l.3969–3974 and U l.2796–2804 walk it, `pet->IsAlive()`) joins unless it fights a live victim already. Called by
 * the owner's harmful spells (cast.ts launch: Spell::_cast S l.3966–3976) and his melee swings (swing.ts: U l.2796–2804).
 */
export function ownerAttacked(world: World, owner: Unit, target: Unit, at: number): void {
  for (const pet of controlledOf(world, owner)) {
    if (!pet.alive || !casterState(pet)) continue;
    // A guardian with a creature script hears it in its own AI (CreatureAI::OwnerAttacked, guardianScripts.ts).
    const script = guardianScriptOf(pet);
    if (script) { script.ownerAttacked(world, pet, target, at); continue; }
    // A passive pet does nothing (PAI l.481–483).
    if (petReactOf(pet) === "passive") continue;
    if (victimOf(world, pet)) continue;
    petAttackStart(world, pet, target, at);
  }
}

/**
 * A bot owner's attack target, his Unit::GetVictim (17 Dec 2026, the guardians in the bot rotations): mod-playerbots' AttackAction::Attack
 * selects the bot's target and calls `bot->Attack(target, shouldMelee)` for a ranged bot too (PB Ai/Base/Actions/AttackAction.cpp
 * l.175–199), and Unit::Attack sets m_attacking whether it swings or not (U l.7193–7202; only the swing needs meleeAttack, l.7202). Our bots
 * hold that target as their aim (casters.ts Aim, written by bots.ts), not in Unit.target. A healer's aim names none (`heal`): null. Without
 * it a ranged bot's guardians (Force of Nature's treants, the Shadowfiend) reached the auto selection below, which is not built.
 */
const botAttackTarget = (owner: Unit): number | null => {
  const aim = owner.ai.aim as { target?: number } | undefined;
  return typeof aim?.target === "number" ? aim.target : null;
};

/** MAX_AGGRO_RADIUS 45 (CreatureAI.h): an aggressive pet's auto selection range (PAI l.541). */
const MAX_AGGRO_RADIUS = 45;

/**
 * PetAI::SelectNextTarget(allowAutoSelect) (PAI l.493–553): its own attacker (getAttackerForHelper: a unit whose victim it is), its owner's
 * attacker, its owner's victim (his attack target: Unit.target of a runner player, else a bot's aim, botAttackTarget), else, for an aggressive
 * pet allowed to (l.537–551: not returning, or following, or at stay), the nearest unit it may start to attack within 45 yd
 * (Creature::SelectNearestTargetInAttackDistance, Creature.cpp l.2469–2482: nearestStartable below). An owner's victim that died this step
 * is no victim (Unit::setDeathState's RemoveAllAttackers clears his m_attacking), so a guardian whose target dies meets the auto selection
 * before its bot owner aims anew. The taunt branch (l.509–519) needs a taunt on the pet: none here. A passive pet selects none (l.500–502).
 */
function selectNextTarget(world: World, pet: Unit, owner: Unit, allowAutoSelect = false): Unit | null {
  if (petReactOf(pet) === "passive") return null;
  const attackerOf = (u: Unit): Unit | null => inWorld(world).find((c) => c.target === u.id && canCreatureAttack(world, c)) ?? null;
  const mine = attackerOf(pet);
  if (mine) return mine;
  const his = attackerOf(owner);
  if (his) return his;
  const victimId = owner.target ?? botAttackTarget(owner);
  const victim = victimId === null ? null : world.units[victimId] ?? null;
  if (victim && canCreatureAttack(world, victim)) return victim;
  if (allowAutoSelect && (pet.ai.petReturning !== true || pet.ai.petFollowing === true || pet.ai.petAtStay === true)) return nearestStartable(world, pet);
  return null;
}

/**
 * creature_template.detection_range of the guardian entries (Creature::UpdateEntry's SetDetectionDistance, Creature.cpp l.693), read 17 Dec
 * 2026 from AzerothCore's world dump (.pb-build data/sql/base/db_world/creature_template.sql l.1718 Treant 1964, l.13798 Shadowfiend 19668,
 * l.22967 Spirit Wolf 29264; no update in data/sql/updates changes it). Another guardian's is not read: an error at its auto selection.
 * The Imp 416 (l.368) and the Felhunter 417 (l.369), read 18 Dec 2026: summoned pets of their own entry (PetData.entry), for an aggressive
 * pet's auto selection. The
 * hunter's wolf has none: mod-playerbots tames a random wolf (PlayerbotFactory::InitPet), whose detection_range is 20, 18, 10 or 2 by the
 * wolf (the 129 tameable wolves of the dump, read 18 Dec 2026): petReactBuilt refuses its aggressive state.
 */
const DETECTION_RANGE: Readonly<Record<number, number>> = { 1964: 18, 19668: 20, 29264: 18, 416: 18, 417: 18 };
/** CREATURE_Z_ATTACK_RANGE (Creature.h l.38); Rate.Creature.Aggro's default 1 (worldserver.conf.dist l.2999–3005). */
const Z_ATTACK_RANGE = 3, AGGRO_RATE = 1;
/** SPELL_AURA_MOD_DETECT_RANGE 91 and SPELL_AURA_MOD_DETECTED_RANGE 152 (SpellAuraDefines.h l.154, l.215). */
const MOD_DETECT_RANGE = 91, MOD_DETECTED_RANGE = 152;

/** The exact distance between two units' centres, in 3D where both have a height (IsWithinDistInMap without radii; GetExactDist). */
function exactDist(a: Unit, b: Unit): number {
  const dz = a.z !== undefined && b.z !== undefined ? a.z - b.z : 0;
  return Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y, dz);
}

/**
 * Creature::GetAggroRange (Creature.cpp l.3475–3518) of a guardian towards `target`: its detection range less the level difference (the
 * target's level for it, a world boss's the guardian's + 3, melee.ts levelForTarget; at least −25), with the detect range auras (none on these
 * units: an error), at most MAX_AGGRO_RADIUS 45, at least 5 for a guardian (IsPet() false) and 10 for a pet (l.3511–3515), times
 * Rate.Creature.Aggro.
 */
function aggroRange(world: World, pet: Unit, target: Unit, entry: number): number {
  const detection = DETECTION_RANGE[entry];
  if (detection === undefined) throw new Error(`${pet.name}: guardian ${entry}'s detection_range (creature_template) is not read (petAI.ts DETECTION_RANGE)`);
  if (auraEffectsOfType(pet, MOD_DETECT_RANGE).length || auraEffectsOfType(target, MOD_DETECTED_RANGE).length) throw new Error(`${pet.name}: a detect range aura in the aggro range (Creature.cpp l.3501–3505) is not built`);
  if (detection < 1) return 0;
  const diff = Math.max(-25, levelForTarget(world, target, pet) - levelForTarget(world, pet, target));
  const minRange = pet.ai.guardian !== undefined ? 5 : 10;
  return Math.max(minRange, Math.min(MAX_AGGRO_RADIUS, detection - diff)) * AGGRO_RATE;
}

/**
 * Creature::CanStartAttack(who, force false) (Creature.cpp l.1921–1960) of a player's guardian at a module creature: not civilian, not immune
 * to NPCs, the target no non-combat pet (none of these here [I]); within CREATURE_Z_ATTACK_RANGE 3 of height beyond both object sizes
 * (GetDistanceZ, Object.cpp l.1253–1259: the combat reach is a unit's object size, l.2904–2907); _IsTargetAcceptable (l.2624–2653): a live
 * attackable target, which is hostile to the player's faction [I: the factions' reactions are not built; every attackable module creature of
 * the fights is an enemy]; no totem; within its aggro range (centres, IsWithinDistInMap without radii); CanCreatureAttack; in sight (the rooms
 * have no walls [I]).
 */
function canStartAttack(world: World, pet: Unit, who: Unit, entry: number): boolean {
  if (!canCreatureAttack(world, who) || who.kind === "totem") return false;
  if (pet.z !== undefined && who.z !== undefined && Math.abs(pet.z - who.z) - pet.combatReach - who.combatReach > Z_ATTACK_RANGE) return false;
  return exactDist(pet, who) <= aggroRange(world, pet, who, entry);
}

/**
 * Creature::SelectNearestTargetInAttackDistance(MAX_AGGRO_RADIUS) (Creature.cpp l.2469–2482) with NearestHostileUnitInAttackDistanceCheck
 * (GridNotifiers.h l.1246–1265) under a UnitLastSearcher: each unit within the range of the centres that the guardian may start to attack
 * becomes the answer and narrows the range to its GetDistance (Object.cpp l.1304–1308: less both object sizes). The grid's visiting order is
 * the world's here [I].
 */
function nearestStartable(world: World, pet: Unit): Unit | null {
  const entry = creatureEntryOf(pet);
  if (entry === undefined) throw new Error(`${pet.name}: an auto selection of a pet without a creature entry (a hunter's tamed wolf) is not built (petReactBuilt)`);
  let range = MAX_AGGRO_RADIUS, found: Unit | null = null;
  for (const u of inWorld(world)) {
    if (u === pet || exactDist(pet, u) > range || !canStartAttack(world, pet, u, entry)) continue;
    found = u;
    range = Math.max(0, exactDist(pet, u) - pet.combatReach - u.combatReach);
  }
  return found;
}

/** The creature entry of a pet: a guardian's, a summoned pet's own (PetData.entry); a hunter's tamed pet has none here. */
const creatureEntryOf = (pet: Unit): number | undefined =>
  (pet.ai.guardian as { entry: number } | undefined)?.entry ?? (pet.ai.petKind !== undefined && pet.ai.guardian === undefined ? petKindOf(pet).entry : undefined);

/**
 * Whether the engine builds the pet in `react`: an aggressive pet's auto selection needs its creature's detection_range (DETECTION_RANGE), which
 * a hunter's tamed wolf has not (mod-playerbots tames a random wolf). Passive and defensive are built for every pet.
 */
export function petReactBuilt(pet: Unit, react: PetReact): boolean {
  if (react !== "aggressive") return true;
  const entry = creatureEntryOf(pet);
  return entry !== undefined && DETECTION_RANGE[entry] !== undefined;
}

/** A pet's follow spot: PETS' for a pet kind, PET_FOLLOW_DIST and its own m_followAngle for a guardian (guardians.ts). */
function followSpotOf(pet: Unit): { dist: number; angle: number } {
  const guardian = pet.ai.guardian as { followAngle: number } | undefined;
  if (guardian) return { dist: 2, angle: guardian.followAngle };
  const def = PETS[String(pet.ai.petKind)];
  if (!def) throw new Error(`${pet.name}: no pet kind`);
  return { dist: def.followDist, angle: def.followAngle };
}

/**
 * PetAI::HandleReturnMovement (PAI l.555–606); the pet stops attacking (Unit::AttackStop of _stopAttack, l.73–91).
 * - COMMAND_STAY (l.563–580): unless at stay or returning, with a stay position and no controlled motion, the flags cleared, IsReturning, and
 *   MovePoint to the stay position, its id the pet's guid counter (the engine's unit id; MovementInform below).
 * - COMMAND_FOLLOW (l.581–594): unless following or returning, the flags cleared, IsReturning and MoveFollow(owner, PET_FOLLOW_DIST, the follow
 *   angle).
 */
function handleReturnMovement(world: World, pet: Unit, owner: Unit): void {
  stopAttack(pet);
  pet.target = null;
  if (petCommandOf(pet) === "stay") {
    const stay = pet.ai.petStay as { x: number; y: number } | undefined;
    if (pet.ai.petAtStay === true || pet.ai.petReturning === true || !stay || controlledMotion(pet)) return;
    clearCharmInfoFlags(pet);
    pet.ai.petReturning = true;
    delete pet.ai.arrived;
    movePoint(world, pet, stay, pet.runSpeed, pet.id);
    return;
  }
  if (pet.ai.petFollowing === true || pet.ai.petReturning === true) return;
  const spot = followSpotOf(pet);
  setFlag(pet, "petAtStay", false);
  setFlag(pet, "petCommandAttack", false);
  setFlag(pet, "petCommandFollow", false);
  pet.ai.petReturning = true;
  if (pet.move.kind === "chase") stopMoving(world, pet);
  follow(pet, owner, spot.dist, spot.angle);
}

/**
 * Unit::Kill's KilledUnit calls (U l.13832–13840, l.13888–13891): the killer's player's Pet (Player::GetPet, alive) and a creature killer's
 * own AI: a guardian killer (guardians.ts) is no GetPet, so it hears its own kill only. A hunter pet killer is its owner's GetPet; its second
 * call as a creature killer is not made [I: it finds no victim left and repeats the first's choice].
 */
export function petKilledUnit(world: World, killer: Unit, victim: Unit): void {
  const owner = killer.kind === "pet" ? ownerOf(world, killer) : killer;
  if (!owner || owner.kind !== "player") return;
  const pet = petOf(world, owner);
  if (pet) killedUnit(world, pet, owner, victim);
  // A guardian with a creature script: its script's KilledUnit (CreatureAI's, empty for npc_pet_mage_mirror_image).
  if (killer.kind === "pet" && killer.ai.guardian !== undefined && killer.alive && !guardianScriptOf(killer)) killedUnit(world, killer, owner, victim);
}

/** PetAI::KilledUnit (PAI l.414–436): unless the pet attacks another unit, it stops (AttackStop), then the next target or the way back. */
function killedUnit(world: World, pet: Unit, owner: Unit, victim: Unit): void {
  if (!casterState(pet)) return;
  const id = casterState(pet)!.melee.target;
  if (id !== null && id !== victim.id) return;
  stopAttack(pet);
  pet.target = null;
  const next = selectNextTarget(world, pet, owner);
  if (next) petAttackStart(world, pet, next, world.time);
  else handleReturnMovement(world, pet, owner);
}

/**
 * PetAI::UpdateAI (PAI l.148–373), each step: with a live victim, _needToStop (l.47–64: CanCreatureAttack) stops it (_stopAttack, l.73–91:
 * IsCommandAttack false, then HandleReturnMovement), else it fights on (its swings: the runner's, swing.ts; at stay only on command or within
 * melee range, l.183–188, which the swing's own range check holds [I]); without one, while it casts nothing (l.191), an aggressive pet or one
 * at stay picks SelectNextTarget(aggressive) and AttackStart, else HandleReturnMovement (l.193–210); a defensive pet only returns.
 * MovementInform (l.676–703): arrival at the follow spot is IsFollowing, at the stay position (the point move's id the pet's) IsAtStay and
 * MoveIdle; both after ClearCharmInfoFlags.
 */
function updatePet(world: World, pet: Unit): void {
  const owner = ownerOf(world, pet);
  const state = casterState(pet);
  if (!owner || !state) return;
  const victim = victimOf(world, pet);
  if (victim) {
    if (!canCreatureAttack(world, victim)) { setFlag(pet, "petCommandAttack", false); handleReturnMovement(world, pet, owner); }
    return;
  }
  if (state.casting) return;
  const react = petReactOf(pet);
  if (react === "aggressive" || pet.ai.petAtStay === true) {
    const next = selectNextTarget(world, pet, owner, react === "aggressive");
    if (next) { petAttackStart(world, pet, next, world.time); return; }
  }
  handleReturnMovement(world, pet, owner);
  if (pet.ai.petReturning === true && pet.move.kind === "follow" && pet.move.to === undefined && pet.move.from !== undefined) {
    clearCharmInfoFlags(pet);
    pet.ai.petFollowing = true;
  } else if (pet.ai.petReturning === true && petCommandOf(pet) === "stay" && pet.move.kind === "none" && pet.ai.arrived === pet.id) {
    clearCharmInfoFlags(pet);
    setFlag(pet, "petAtStay", true);
    delete pet.ai.arrived;
  }
}

/** The pets' AI: each live pet of a player on the runner (enablePet), in world order. */
export const petAI: System = (world) => {
  // A guardian with a creature script runs its own UpdateAI (its update here, its decide in petDecider below; guardianScripts.ts).
  for (const pet of inWorld(world)) {
    if (pet.kind !== "pet" || !pet.alive) continue;
    const script = guardianScriptOf(pet);
    if (script) script.update(world, pet, world.time);
    else updatePet(world, pet);
  }
};

castHooks.killedUnit = petKilledUnit;

/**
 * Unit::DealDamage's OwnerAttackedBy (U l.1014–1021) to the owner's controlled creatures: a guardian script that builds it hears it
 * (guardianScripts.ts; the ghouls, 17 Dec 2026). PetAI::OwnerAttackedBy (PAI l.451–470) and the Mirror Image's default
 * (CreatureAI::OnOwnerCombatInteraction) are not built here (docs/GAPS.md).
 */
takenHooks.ownerAttackedBy = (world, owner, attacker) => {
  if (owner.kind !== "player") return;
  for (const pet of controlledOf(world, owner)) {
    const script = guardianScriptOf(pet);
    if (script?.ownerAttackedBy && pet.alive) script.ownerAttackedBy(world, pet, attacker, world.time);
  }
};

/** SPELL_ATTR0_PASSIVE (SharedDefines.h l.376), SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL (l.398), SPELL_ATTR1_NO_AUTOCAST_AI (l.424). */
const PASSIVE = 0x40, NOT_IN_COMBAT = 0x10000000, NO_AUTOCAST_AI = 0x20000;

/**
 * The pet's autocast spells (CharmInfo's m_autospells, GetPetAutoSpellOnPos): its kind's non-passive level-up spells and talents that
 * SpellInfo::IsAutocastable allows (SI l.1148–1155: neither PASSIVE nor ATTR1_NO_AUTOCAST_AI), less the kind's `autocastOff` (characters.json
 * pets, specs.ts PET_KINDS: Cower as mod-playerbots' TogglePetSpellAutoCast PB PetsAction.cpp l.342–400 turns it off, Growl as the
 * guides do [Fable 7 Dec 2026, Q2: a deviation from PB, whose InitPet PlayerbotFactory.cpp l.1613–1627 sets every other spell on]).
 * Their order is the export's, spells then talents: PB toggles them over Pet::m_spells, an unordered map [I].
 */
export function autocastSpells(pet: Unit): number[] {
  // The human's toggles (petToggleAutocast): the pet's own m_autospells from then on.
  const own = pet.ai.petAutocast as number[] | undefined;
  if (own) return [...own];
  // A pet kind's data (PETS' data name is its kind's), or a guardian's (guardians.ts: its ACT_DISABLED spells are its `autocastOff`).
  return autocastSpellsOf(petKindOf(pet));
}
/** autocastSpells of a pet kind's data (guardians.ts asks it for a guardian summon on a kit, before any unit exists). */
export function autocastSpellsOf(data: PetData): number[] {
  return [...new Set([...data.spells, ...data.talents])].filter((id) => isAutocastable(id) && !data.autocastOff.includes(id));
}

/** SpellInfo::IsAutocastable (SI l.1148–1155): neither SPELL_ATTR0_PASSIVE nor SPELL_ATTR1_NO_AUTOCAST_AI. */
export function isAutocastable(id: number): boolean {
  const r = recordOf(id);
  if (!r) throw new Error(`pet spell ${id}: no record (tools/character-data.ts)`);
  return (r.attributes & PASSIVE) === 0 && ((r.attributesEx?.[0] ?? 0) & NO_AUTOCAST_AI) === 0;
}

/**
 * The pet's known spells that are not passive (Pet::m_spells less the passives, which Pet::addSpell casts and keeps off the bar, PET
 * l.1900–1903): its kind's level-up spells, then its talents, in the export's order (Pet::HasSpell holds both).
 */
export function petSpellsOf(data: PetData): number[] {
  return [...new Set([...data.spells, ...data.talents])].filter((id) => {
    const r = recordOf(id);
    if (!r) throw new Error(`pet spell ${id}: no record (tools/character-data.ts)`);
    return (r.attributes & PASSIVE) === 0;
  });
}

/** Whether the runner builds the pet's cast of `id` (checkCastable: its effects, auras and script; Cower's spell_hun_cower is not, 18 Dec 2026). */
export function petCastBuilt(id: number): boolean {
  try { checkCastable(spellInfo(id), false); return true; } catch { return false; }
}

/**
 * Whether the engine builds the pet's autocast of `id`: the runner's cast checks for it (checkCastable, as enablePet checks the kind's
 * list) and, for a positive spell, targets at the caster or its party only (petDecider's ally choice; PAI l.281–292 is not built). A spell
 * whose autocast is not built cannot be switched on (petToggleAutocast).
 */
export function autocastBuilt(id: number): boolean {
  if (!isAutocastable(id) || !petCastBuilt(id)) return false;
  const spell = spellInfo(id);
  return !isPositiveSpell(spell) || !spell.effects.some((e) => !SELF_OR_PARTY.has(e.target) || (e.targetB !== 0 && !SELF_OR_PARTY.has(e.targetB)));
}

/** SpellInfo::CanBeUsedInCombat (SI l.1277–1280): not SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL. */
const canBeUsedInCombat = (spell: SpellInfo): boolean => (spell.attributes & NOT_IN_COMBAT) === 0;

/**
 * Spell::CanAutoCast (S l.7298–7345) of the pet's spell at `target`: no aura effect of the spell's aura types on the target from the same
 * spell (l.7302–7313; spell_group puts none of the wolf's autocasts in a group, read 7 Dec 2026, so the stack rules l.7314–7330 are DEFAULT
 * and pass), CheckPetCast (S l.7101–7136: the owner alive, the cooldown, the GCD, then CheckCast: castable.ts canCast; NOT_INFRONT passes,
 * l.7336, and the engine has no facing refusal), then the target among the spell's selected targets (l.7338–7342: a self spell's only target
 * is the caster, a party area's the units its script keeps).
 */
function canAutoCast(world: World, pet: Unit, owner: Unit, spell: SpellInfo, target: Unit, at: number): boolean {
  const auraTypes = new Set(spell.effects.filter((e) => AURA_EFFECTS.has(e.effect)).map((e) => e.aura));
  if (auraTypes.size && target.auras.some((a) => a.spell === spell.id && (recordOf(a.spell)?.effects ?? []).some((e) => auraTypes.has(e.aura)))) return false;
  if (!owner.alive) return false;
  if (canCast(world, pet, { spell: spell.id, target: target.id }, at) !== null) return false;
  return selectTargets(world, pet, target, spell).units.includes(target);
}

/**
 * PetAI::m_AllySet (UpdateAllies PAI l.376–413): the pet; without a group its owner, in a group the owner's subgroup's other players (the
 * owner left out, l.405–406), a std::set of guids: the players first, by guid (the engine's unit ids [I]), the pet's guid (HighGuid::Pet)
 * last. inGroup: the world holds another player (friendly.ts).
 */
function alliesOf(world: World, pet: Unit, owner: Unit): Unit[] {
  const others = inWorld(world).filter((u) => u.kind === "player" && u !== owner);
  const players = others.length === 0 ? [owner] : others.filter((u) => u.group === owner.group);
  return [...players.sort((a, b) => a.id - b.id), pet];
}

/**
 * The pet's autocast (PetAI::UpdateAI PAI l.219–373), each update while it casts nothing (the runner asks a pet every step: runner.ts):
 * for each autocast spell (autocastSpells) off its GCD and cooldown (l.257–262):
 * - a positive one (SpellInfo::IsPositive, procs.ts isPositiveSpell, l.264): one usable in combat needs the pet in combat unless its
 *   duration is infinite (l.266–273; the runner's inCombat, the world's fight [I]); then its first target among the enemy (the pet's or the
 *   owner's attacker, l.281–292: CanAutoCast at an enemy needs the enemy among the targets, which none of the wolf's positive spells takes,
 *   all at the caster or its party: checked) and else the first ally of m_AllySet that CanAutoCast takes (l.302–318);
 * - another one at the pet's victim, CanAttack and usable in combat (l.326–332).
 * One candidate at random (urand l.339, the pet's own stream [I]); the pet turns to a target outside its front half (HasInArc(M_PI),
 * SetInFront l.349–357); the spell's cooldown starts with its cast (AddSpellCooldown(id, 0, 0) l.359, the runner's cast; the wolf's
 * spells are instant).
 */
export const petDecider: Decider = (world, pet, at) => {
  const script = guardianScriptOf(pet);
  if (script) return pet.alive ? script.decide(world, pet, at) : null;
  const owner = ownerOf(world, pet);
  const state = casterState(pet);
  if (!owner || !state || state.casting) return null;
  const candidates: Intent[] = [];
  for (const id of autocastSpells(pet)) {
    const spell = spellInfo(id);
    if ((state.gcd[spell.cast.gcdCategory] ?? 0) > at || (state.cooldowns[spell.id] ?? 0) > at) continue;
    if (isPositiveSpell(spell)) {
      if (canBeUsedInCombat(spell) && !state.inCombat && spell.cast.maxDuration !== -1) continue;
      if (spell.effects.some((e) => !SELF_OR_PARTY.has(e.target) || (e.targetB !== 0 && !SELF_OR_PARTY.has(e.targetB))))
        throw new Error(`pet spell ${id}: a positive autocast that may take an enemy (PAI l.281–292) is not built`);
      const ally = alliesOf(world, pet, owner).find((u) => canAutoCast(world, pet, owner, spell, u, at));
      if (ally) candidates.push({ spell: id, target: ally.id });
      continue;
    }
    const victim = victimOf(world, pet);
    if (victim && canAttack(world, pet, victim) && canBeUsedInCombat(spell) && canAutoCast(world, pet, owner, spell, victim, at)) candidates.push({ spell: id, target: victim.id });
  }
  if (candidates.length === 0) return null;
  const chosen = candidates[candidates.length === 1 ? 0 : range(unitRng(world, pet), 0, candidates.length - 1)]!;
  const target = world.units[chosen.target]!;
  if (!hasInArc(pet, target, Math.PI)) pet.facing = angleTo(pet.pos, target.pos);
  return chosen;
};
/** TARGET_UNIT_CASTER 1 and TARGET_UNIT_CASTER_AREA_PARTY 20: the targets of the wolf's positive autocasts. */
const SELF_OR_PARTY: ReadonlySet<number> = new Set([1, 20]);

/**
 * CMSG_PET_ACTION of a pet spell from the owner's pet bar (WorldSession::HandlePetActionHelper ACT_ENABLED, PetHandler.cpp): the target is
 * the owner's selection (CastPetAction 0x5d67b0 without a unit sends the player's target, src/world/PetApi.ts); none for a negative spell
 * is nothing; an area spell at enemies or an unlearned or passive spell is nothing (Pet::HasSpell: its level-up spells and its talents, 18 Dec
 * 2026); else the pet casts it through the runner's checks (Spell::CheckPetCast and prepare; its refusal is the pet's, SMSG_PET_CAST_FAILED,
 * which the HUD does not show yet). The pet's attack on the new enemy target (AI()->AttackStart) is not built: its autocast AI keeps its victim.
 */
export function petAction(world: World, owner: Unit, spell: number, at: number): void {
  const pet = petOf(world, owner);
  if (!pet || !pet.alive) return;
  const def = PETS[String(pet.ai.petKind)];
  if (!def) return;
  const data = petDataOf(def.data);
  if (!data.spells.includes(spell) && !data.talents.includes(spell)) return;
  const info = spellInfo(spell);
  if ((info.attributes & PASSIVE) !== 0) return;
  if (info.effects.some((e) => e.target === 15 || e.target === 16 || e.target === 28)) return;
  const target = owner.target;
  if (target === null || target === undefined) { if (!isPositiveSpell(info)) return; }
  const state = casterState(pet);
  if (!state) throw new Error(`${pet.name}: a pet action without the runner (enablePet)`);
  state.requests.push({ kind: "cast", intent: { spell, target: target ?? pet.id }, at, origin: "bot", first: true });
}

/** The pet bar's commands (CharmInfo::InitPetActionBar's first three, CharmInfo.cpp l.54–56: COMMAND_ATTACK 2, COMMAND_FOLLOW 1, COMMAND_STAY 0). */
export type PetOrder = "attack" | "follow" | "stay";

/**
 * CMSG_PET_ACTION's ACT_COMMAND (WorldSession::HandlePetActionHelper, PetHandler.cpp l.162–276) from the owner's pet bar (the client's PetWait
 * 0x5d5550, PetFollow 0x5d5580 and PetAttack 0x5d55b0 send the order through 0x5d4210 with the player's target, src/world/PetApi.ts):
 * - COMMAND_STAY (l.165–188): without controlled motion the pet stops where it stands (StopMovingOnCurrentPos, MoveIdle); the command state STAY,
 *   IsCommandAttack, IsCommandFollow, IsFollowing and IsReturning false, IsAtStay unless under controlled motion, and its stay position
 *   (CharmInfo::SaveStayPosition CharmInfo.cpp l.323–344: where it stands, the spline's end after StopMoving). It keeps its victim.
 * - COMMAND_FOLLOW (l.189–208): AttackStop, InterruptNonMeleeSpells (castHooks.cancel), MoveFollow(owner); the command state FOLLOW;
 *   IsCommandAttack and IsAtStay false, IsReturning and IsCommandFollow true, IsFollowing false; the stay position removed.
 * - COMMAND_ATTACK (l.209–275) at the owner's selection: nothing without one, at a unit he may not attack (IsValidAttackTarget: a live attackable
 *   unit) or the pet may not (CanCreatureAttack), or one it attacks on command already; else AttackStop, IsCommandAttack and the others false,
 *   and its AI's AttackStart (petAttackStart). The owner's pacify check (l.212–217) is not built: no pacify aura in the trained fights [I]; nor
 *   the pet's sounds (SendPetActionSound, SendPetAIReaction).
 * A pet that is dead or absent takes no order (HandlePetAction PH l.57–125: the pet must be alive).
 */
export function petCommand(world: World, owner: Unit, order: PetOrder, at: number): void {
  const pet = petOf(world, owner);
  if (!pet || !casterState(pet)) return;
  if (order === "stay") {
    const controlled = controlledMotion(pet);
    if (!controlled) stopMoving(world, pet);
    pet.ai.petCommand = "stay";
    setFlag(pet, "petCommandAttack", false);
    setFlag(pet, "petCommandFollow", false);
    pet.ai.petFollowing = false;
    pet.ai.petReturning = false;
    setFlag(pet, "petAtStay", !controlled);
    pet.ai.petStay = { ...pet.pos };
    return;
  }
  if (order === "follow") {
    stopAttack(pet);
    pet.target = null;
    castHooks.cancel?.(world, pet, at);
    // MoveFollow into the active slot; under a controlled motion (a fear, a charge, a jump) the engine keeps that motion [I: its resume to
    // the follow is not built].
    if (!controlledMotion(pet)) {
      const spot = followSpotOf(pet);
      if (pet.move.kind === "chase") stopMoving(world, pet);
      follow(pet, owner, spot.dist, spot.angle);
    }
    pet.ai.petCommand = "follow";
    setFlag(pet, "petCommandAttack", false);
    setFlag(pet, "petAtStay", false);
    pet.ai.petReturning = true;
    setFlag(pet, "petCommandFollow", true);
    pet.ai.petFollowing = false;
    delete pet.ai.petStay;
    return;
  }
  const target = owner.target === null || owner.target === undefined ? undefined : world.units[owner.target];
  if (!target || !target.alive || !isAttackable(world, target) || !canCreatureAttack(world, target)) return;
  if (victimOf(world, pet) === target && petCommandAttack(pet)) return;
  stopAttack(pet);
  pet.target = null;
  setFlag(pet, "petCommandAttack", true);
  setFlag(pet, "petAtStay", false);
  pet.ai.petFollowing = false;
  setFlag(pet, "petCommandFollow", false);
  pet.ai.petReturning = false;
  petAttackStart(world, pet, target, at);
}

/**
 * CMSG_PET_ACTION's ACT_REACTION (HandlePetActionHelper PetHandler.cpp l.306–323; the client's PetPassiveMode 0x5d54c0, PetDefensiveMode
 * 0x5d54f0, PetAggressiveMode 0x5d5520): REACT_PASSIVE first stops the pet's attack (AttackStop; ClearInPetCombat is not kept [I]), then
 * Creature::SetReactState. A state the engine does not build for the pet (petReactBuilt) is an error.
 */
export function petSetReact(world: World, owner: Unit, react: PetReact): void {
  const pet = petOf(world, owner);
  if (!pet || !casterState(pet)) return;
  if (!petReactBuilt(pet, react)) throw new Error(`${pet.name}: the react state ${react} is not built for it (petAI.ts petReactBuilt)`);
  if (react === "passive") { stopAttack(pet); pet.target = null; }
  pet.ai.petReact = react;
}

/**
 * Whether the pet autocasts `spell` (Pet::m_autospells: autocastSpells).
 */
export const petAutocasts = (pet: Unit, spell: number): boolean => autocastSpells(pet).includes(spell);

/**
 * The pet bar's right click (TogglePetAutocast 0x5d66f0 → 0x5d5d20: an entry that allows autocast flips its bit 30 and is sent as
 * CMSG_PET_SET_ACTION, src/world/PetApi.ts) at the server (HandlePetSetAction PetHandler.cpp l.696–838): a spell the pet knows (Pet::HasSpell,
 * l.792), ACT_ENABLED or ACT_DISABLED → Pet::ToggleAutocast (Pet.cpp l.2275–2318: an autocastable spell, m_autospells gains it at the end or
 * loses it). A spell whose autocast the engine does not build (autocastBuilt) is refused: nothing changes. Returns whether it changed.
 */
export function petToggleAutocast(world: World, owner: Unit, spell: number): boolean {
  const pet = petOf(world, owner);
  if (!pet || !casterState(pet)) return false;
  const data = petKindOf(pet);
  if (!petSpellsOf(data).includes(spell) || !autocastBuilt(spell)) return false;
  const list = autocastSpells(pet);
  const at = list.indexOf(spell);
  if (at < 0) list.push(spell); else list.splice(at, 1);
  pet.ai.petAutocast = list;
  return true;
}
