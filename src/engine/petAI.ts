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

import type { Unit, World } from "./types.ts";
import { inWorld, type System } from "./world.ts";
import { controlledOf, ownerOf, PETS, petOf } from "./pet.ts";
import { chase, follow, stopMoving } from "./movement.ts";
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
import { selectTargets } from "./spells/cast.ts";
import { hasInArc } from "./spells/meleeTable.ts";
import { angleTo } from "./geometry.ts";
import { range, unitRng } from "./rng.ts";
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

/**
 * PetAI::CanAttack (PAI l.709–790) for a defensive following pet: a live target; while returning, yes unless the owner clicked follow (he never
 * does, l.744–746); following, yes unless returning (l.785–787). The crowd-control check (l.740–742: a target under a breakable crowd control
 * only on command) is not built: a module creature of the fights holds none [I].
 */
function canAttack(world: World, _pet: Unit, target: Unit): boolean {
  return canCreatureAttack(world, target);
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
 * PetAI::DoAttack (PAI l.627–661) with chase: Unit::Attack(target, true) (the melee timer, swing.ts startAttack), the charm info's flags
 * cleared, StartChase (l.663–674): nothing when _canMeleeAttack refuses (an Imp without the mana for its Firebolt: it stays); else
 * ChaseRange(0, combatRange) with the angle behind a creature for a combat range of 0 (none behind a player or a pet). ChaseRange(0, max)
 * (MotionMaster.cpp l.47) has MaxRange max and MaxTolerance max − CONTACT_DISTANCE: movement.ts chase's range r gives MaxRange r +
 * CONTACT_DISTANCE and MaxTolerance r (ChaseRange(float), l.46), so r = max − CONTACT_DISTANCE is the same chase.
 */
function doAttack(pet: Unit, target: Unit, at: number): void {
  pet.target = target.id;
  startAttack(pet, target.id, at);
  pet.ai.petReturning = false;
  pet.ai.petFollowing = false;
  const reach = petMeleeReach(pet);
  if (!reach.melee) return;
  if (reach.combatRange === 0) chase(pet, target, target.kind === "player" || target.kind === "pet" ? undefined : BEHIND);
  else chase(pet, target, undefined, f(reach.combatRange - CONTACT_DISTANCE));
}

/** PetAI::AttackStart (PAI l.438–449): CanAttack, then DoAttack with chase (no COMMAND_STAY). */
export function petAttackStart(world: World, pet: Unit, target: Unit, at: number): void {
  if (!canAttack(world, pet, target)) return;
  doAttack(pet, target, at);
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
 * pet allowed to (l.537–551: not returning, or following), the nearest unit it may start to attack within 45 yd
 * (Creature::SelectNearestTargetInAttackDistance, Creature.cpp l.2469–2482: nearestStartable below). An owner's victim that died this step
 * is no victim (Unit::setDeathState's RemoveAllAttackers clears his m_attacking), so a guardian whose target dies meets the auto selection
 * before its bot owner aims anew. The taunt branch (l.509–519) needs a taunt on the pet: none here.
 */
function selectNextTarget(world: World, pet: Unit, owner: Unit, allowAutoSelect = false): Unit | null {
  const attackerOf = (u: Unit): Unit | null => inWorld(world).find((c) => c.target === u.id && canCreatureAttack(world, c)) ?? null;
  const mine = attackerOf(pet);
  if (mine) return mine;
  const his = attackerOf(owner);
  if (his) return his;
  const victimId = owner.target ?? botAttackTarget(owner);
  const victim = victimId === null ? null : world.units[victimId] ?? null;
  if (victim && canCreatureAttack(world, victim)) return victim;
  if (allowAutoSelect && (pet.ai.petReturning !== true || pet.ai.petFollowing === true)) return nearestStartable(world, pet);
  return null;
}

/**
 * creature_template.detection_range of the guardian entries (Creature::UpdateEntry's SetDetectionDistance, Creature.cpp l.693), read 17 Dec
 * 2026 from AzerothCore's world dump (.pb-build data/sql/base/db_world/creature_template.sql l.1718 Treant 1964, l.13798 Shadowfiend 19668,
 * l.22967 Spirit Wolf 29264; no update in data/sql/updates changes it). Another guardian's is not read: an error at its auto selection.
 */
const DETECTION_RANGE: Readonly<Record<number, number>> = { 1964: 18, 19668: 20, 29264: 18 };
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
 * units: an error), at most MAX_AGGRO_RADIUS 45, at least 5 (a guardian is no Pet: IsPet() false), times Rate.Creature.Aggro.
 */
function aggroRange(world: World, pet: Unit, target: Unit, entry: number): number {
  const detection = DETECTION_RANGE[entry];
  if (detection === undefined) throw new Error(`${pet.name}: guardian ${entry}'s detection_range (creature_template) is not read (petAI.ts DETECTION_RANGE)`);
  if (auraEffectsOfType(pet, MOD_DETECT_RANGE).length || auraEffectsOfType(target, MOD_DETECTED_RANGE).length) throw new Error(`${pet.name}: a detect range aura in the aggro range (Creature.cpp l.3501–3505) is not built`);
  if (detection < 1) return 0;
  const diff = Math.max(-25, levelForTarget(world, target, pet) - levelForTarget(world, pet, target));
  return Math.max(5, Math.min(MAX_AGGRO_RADIUS, detection - diff)) * AGGRO_RATE;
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
  const entry = (pet.ai.guardian as { entry: number } | undefined)?.entry;
  if (entry === undefined) throw new Error(`${pet.name}: an auto selection of a pet that is no guardian is not built`);
  let range = MAX_AGGRO_RADIUS, found: Unit | null = null;
  for (const u of inWorld(world)) {
    if (u === pet || exactDist(pet, u) > range || !canStartAttack(world, pet, u, entry)) continue;
    found = u;
    range = Math.max(0, exactDist(pet, u) - pet.combatReach - u.combatReach);
  }
  return found;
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
 * PetAI::HandleReturnMovement (PAI l.555–606), COMMAND_FOLLOW: unless following or returning, MoveFollow(owner, PET_FOLLOW_DIST, the follow
 * angle); the pet stops attacking (Unit::AttackStop of _stopAttack, l.73–91).
 */
function handleReturnMovement(world: World, pet: Unit, owner: Unit): void {
  stopAttack(pet);
  pet.target = null;
  if (pet.ai.petFollowing === true || pet.ai.petReturning === true) return;
  const spot = followSpotOf(pet);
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
 * PetAI::UpdateAI (PAI l.148–373) of a following pet, each step: with a live victim, _needToStop (l.47–64: CanCreatureAttack) stops it
 * (_stopAttack, l.73–91), else it fights on (its swings: the runner's, swing.ts); without one, a defensive pet's HandleReturnMovement
 * (l.205–210), an aggressive guardian's SelectNextTarget(true) and AttackStart, else HandleReturnMovement (l.193–204), while it casts nothing
 * (l.191). Arrival at the follow spot: IsFollowing (MovementInform l.687–703).
 */
function updatePet(world: World, pet: Unit): void {
  const owner = ownerOf(world, pet);
  const state = casterState(pet);
  if (!owner || !state) return;
  const victim = victimOf(world, pet);
  if (victim) {
    if (!canCreatureAttack(world, victim)) handleReturnMovement(world, pet, owner);
    return;
  }
  if (state.casting) return;
  if (pet.ai.guardian !== undefined) {
    const next = selectNextTarget(world, pet, owner, true);
    if (next) { petAttackStart(world, pet, next, world.time); return; }
  }
  handleReturnMovement(world, pet, owner);
  if (pet.ai.petReturning === true && pet.move.kind === "follow" && pet.move.to === undefined && pet.move.from !== undefined) {
    pet.ai.petReturning = false;
    pet.ai.petFollowing = true;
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
  // A pet kind's data (PETS' data name is its kind's), or a guardian's (guardians.ts: its ACT_DISABLED spells are its `autocastOff`).
  return autocastSpellsOf(petKindOf(pet));
}
/** autocastSpells of a pet kind's data (guardians.ts asks it for a guardian summon on a kit, before any unit exists). */
export function autocastSpellsOf(data: PetData): number[] {
  return [...new Set([...data.spells, ...data.talents])].filter((id) => {
    const r = recordOf(id);
    if (!r) throw new Error(`pet spell ${id}: no record (tools/character-data.ts)`);
    return (r.attributes & PASSIVE) === 0 && ((r.attributesEx?.[0] ?? 0) & NO_AUTOCAST_AI) === 0 && !data.autocastOff.includes(id);
  });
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
 * the owner's selection (the pet bar's button casts at "target" [I]: the client's CastPetAction is not traced); none for a negative spell
 * is nothing; an area spell at enemies or an unlearned or passive spell is nothing; else the pet casts it through the runner's checks
 * (Spell::CheckPetCast and prepare; its refusal is the pet's, SMSG_PET_CAST_FAILED, which the HUD does not show yet). The pet's attack on
 * the new enemy target (AI()->AttackStart) is not built: its autocast AI keeps its victim.
 */
export function petAction(world: World, owner: Unit, spell: number, at: number): void {
  const pet = petOf(world, owner);
  if (!pet || !pet.alive) return;
  const def = PETS[String(pet.ai.petKind)];
  if (!def || !petDataOf(def.data).spells.includes(spell)) return;
  const info = spellInfo(spell);
  if ((info.attributes & PASSIVE) !== 0) return;
  if (info.effects.some((e) => e.target === 15 || e.target === 16 || e.target === 28)) return;
  const target = owner.target;
  if (target === null || target === undefined) { if (!isPositiveSpell(info)) return; }
  const state = casterState(pet);
  if (!state) throw new Error(`${pet.name}: a pet action without the runner (enablePet)`);
  state.requests.push({ kind: "cast", intent: { spell, target: target ?? pet.id }, at, origin: "bot", first: true });
}
