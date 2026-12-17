// The Death Knight's ghouls (17 Dec 2026): the Risen Ghoul 26125 of Raise Dead (46584 → 46585; spell_dk_raise_dead, scripts/deathknight.ts)
// for a Death Knight without Master of Ghouls, and the Army of the Dead Ghoul 24207 of Army of the Dead (42650's periodic 42651). Their summon
// is guardians.ts's (Spell::SummonGuardian; SummonProperties 829 and 687: SUMMON_CATEGORY_ALLY, neither controllable nor with a CharmInfo, TS
// l.424–432), their stats character/petSheet.ts's (spell_dk_pet_scaling, spell_dk_army_of_the_dead_passive), their energy runner.ts's
// (Unit::SetMinion U l.7663–7665). This file builds their creature scripts, from .pb-build/src/server/scripts/Pet/pet_dk.cpp ("PD"):
//
// - npc_pet_dk_ghoul (PD l.273–318), a CombatAI (CombatAI.cpp "CAI" l.43–105): IsSummonedBy saves the summoner's victim (Player::GetVictim, his
//   melee target); UpdateAI does nothing while the ghoul is stunned (its Risen Ghoul Self Stun 47466, 4.5 s, from Pet.cpp l.1434–1458:
//   guardians.ts applies it), then attacks the saved victim once (alive and a valid attack target), then CombatAI::UpdateAI: UpdateVictim,
//   the EventMap's update, nothing while a cast prevents actions (IsActionPreventedByCasting U l.4142–4160), the event due cast by DoCast
//   (UnitAI.cpp "UAI" l.175–260) and rescheduled at AISpellInfo's cooldown + rand() % cooldown, else the melee (the runner's swing.ts).
//   JustEngagedWith (CAI l.65–80) schedules each AICOND_COMBAT spell of creature_template_spell (Claw 47468, Huddle 47484, Gnaw 47481, Leap
//   47482) at cooldown + rand() % cooldown; FillAISpellInfo (UAI l.330–378): the cooldown max(AI_DEFAULT_COOLDOWN 5000 (CreatureAIImpl.h l.48),
//   RecoveryTime); Claw's AI target the victim (TARGET_UNIT_TARGET_ENEMY), Gnaw's the debuff (an aura at TARGET_UNIT_TARGET_ENEMY), Huddle's
//   itself (no range), Leap's itself too (its targets TARGET_UNIT_TARGET_ANY 25 and TARGET_DEST_TARGET_BACK 65 raise no AI target), so Leap's
//   CastSpell(me) fails Spell::CheckRange's minimum range at itself (S l.7413–7421: SPELL_FAILED_TOO_CLOSE, min range 5): AzerothCore's risen
//   ghoul never leaps. JustDied: UnSummon (the engine unsummons a dead summon at its next step [I]).
// - npc_pet_dk_army_of_the_dead (PD l.334–389), an AggressorAI (CAI l.33–39): CanAIAttack needs the target in combat with the owner;
//   OwnerAttacked and OwnerAttackedBy start an attack at a valid target whatever its victim; UpdateAI: without UpdateVictim, a valid victim it
//   still has is engaged again (EngageWithTarget), else the melee. It casts nothing itself; its addon aura Periodic Taunt 43264 casts Ghoul Taunt
//   43263 each second (scripts/deathknight.ts spell_dk_aotd_taunt).
// - Both: REACT_AGGRESSIVE (Guardian::InitStats TS l.445); MoveInLineOfSight (CreatureAI.cpp "CRA" l.178–193) while not engaged attacks a unit
//   CanStartAttack takes (Creature.cpp "C" l.1921–1960): acceptable (C l.2624–2653), no totem, within GetAggroRange (C l.3475–3518:
//   detection_range 20 − the level difference, cap 45, at least 5, × Rate.Creature.Aggro 1 (worldserver.conf.dist l.3005)), CanCreatureAttack
//   (C l.2692–2760, CanAIAttack within) and the line of sight. Not being stunned is no condition of it.
// - CreatureAI::UpdateVictim (CRA l.352–379) → Creature::SelectVictim (U l.11313–11392): no threat list, so its getAttackerForHelper (U
//   l.878–890: its victim, else, engaged, its first attacker), then its owner's when he is in combat, then each of his controlled units' in
//   combat; a target _IsTargetAcceptable and CanCreatureAttack takes; else no evade while a creature's threat list holds it, else
//   EnterEvadeMode (CRA l.235–262, _EnterEvadeMode l.383–437: CombatStop(true), no aura removed for a player's creature (RemoveEvadeAuras
//   U l.5511–5514), EngagementOver, MoveFollow(owner, PET_FOLLOW_DIST, its follow angle); CombatAI::Reset clears its events, CAI l.53–56).
// - Unit::Attack (U l.7109–7262) of a non-controllable guardian engages its victim at once (U l.7230–7236: EngageWithTarget); the first combat
//   reference makes it engaged (CreatureAI::JustEnteredCombat CRA l.277–284 → JustEngagedWith). UnitAI::AttackStart (UAI l.29–33): Attack(victim,
//   true) and MoveChase(victim).
//
// [I] engine readings, as mirrorImage.ts's: combat is the world's fight with the ghoul's references (its victims, the creatures whose threat list
// holds it); "in combat with the owner" is the target's threat list holding him; the room is open (line of sight, CanCreatureAttack's
// visibility distance); hostile is a live attackable creature of the fight; rand() is the ghoul's own stream; MoveInLineOfSight is asked at
// each update, the units in id order (the grid's visit order); m_attackers in unit id order; the AI runs at the runner's step (its decide when it
// casts nothing, its update after the runner while it casts). Not built (errors, docs/GAPS.md): a MoveInLineOfSight attack outside the world's
// fight (a pull by the ghoul), AICOND_AGGRO and AICOND_DIE spells, DoCast's AITARGET_ENEMY.

import type { Unit, World } from "./types.ts";
import { guardianScripts, type GuardianScript } from "./guardianScripts.ts";
import { NPC_ARMY_OF_THE_DEAD, NPC_RISEN_GHOUL } from "./character/guardianKinds.ts";
import { scalingHooks } from "./character/petSheet.ts";
import { inWorld } from "./world.ts";
import { controlledOf, ownerOf } from "./pet.ts";
import { isAttackable } from "./units.ts";
import { chase, follow } from "./movement.ts";
import { casterState } from "./spells/state.ts";
import { canCast, type Intent } from "./spells/castable.ts";
import { cancelCast } from "./spells/cast.ts";
import { attackSpeedOf, startAttack, stopAttack } from "./spells/swing.ts";
import { controlStateOf } from "./spells/mods.ts";
import { recordOf, spellInfo, type SpellInfo } from "./spells/data.ts";
import { summonCreatureOf } from "./spells/summonData.ts";
import { range, unitRng } from "./rng.ts";
import { angleTo } from "./geometry.ts";

const f = Math.fround;

/** The owner's m_modAttackSpeedPct[BASE_ATTACK] for 51996's MELEE_SLOW (spell_dk_pet_scaling DK l.851–862; character/petSheet.ts). */
scalingHooks.meleeSpeedPct = (owner) => attackSpeedOf(owner, 0).pct;

/** PET_FOLLOW_DIST (PetDefines.h l.205). */
const PET_FOLLOW_DIST = 2;
/** AI_DEFAULT_COOLDOWN (CreatureAIImpl.h l.48). */
const AI_DEFAULT_COOLDOWN = 5000;
/** MAX_AGGRO_RADIUS 45 (CreatureAI.h), the minimum aggro radius of a non-Pet creature 5 (C l.3509–3512), Rate.Creature.Aggro 1. */
const MAX_AGGRO_RADIUS = 45, MIN_AGGRO_RADIUS = 5, AGGRO_RATE = 1;
/** CREATURE_Z_ATTACK_RANGE 3 (Creature.h): CanStartAttack's height limit with m_CombatDistance 0 (C l.1939–1940). */
const Z_ATTACK_RANGE = 3;
/** SPELL_ATTR0_PASSIVE 0x40, SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD 0x800000 (SharedDefines.h l.376, l.393). */
const PASSIVE = 0x40, ALLOW_CAST_WHILE_DEAD = 0x800000;
/** TARGET_UNIT_TARGET_ENEMY 6, TARGET_DEST_TARGET_ENEMY 53, TARGET_UNIT_DEST_AREA_ENEMY 16 (FillAISpellInfo UAI l.357–373). */
const UNIT_TARGET_ENEMY = 6, DEST_TARGET_ENEMY = 53, UNIT_DEST_AREA_ENEMY = 16;
/** AITARGET_SELF, _VICTIM, _ENEMY, _ALLY, _BUFF, _DEBUFF (UnitAI.h): FillAISpellInfo keeps the highest (UPDATE_TARGET). */
const AITARGET = { SELF: 0, VICTIM: 1, ENEMY: 2, ALLY: 3, BUFF: 4, DEBUFF: 5 } as const;
/** AURA_INTERRUPT_FLAG_NOT_VICTIM 0x8000 (SpellDefines.h l.65). */
const NOT_VICTIM = 0x8000;

/** One event of the EventMap: the spell, its time on the map's clock, its insertion order. */
interface GhoulEvent { id: number; due: number; seq: number }
/** A ghoul's AI state (Unit.ai.ghoul). */
interface GhoulState {
  /** Its creature script: npc_pet_dk_ghoul (CombatAI) or npc_pet_dk_army_of_the_dead (AggressorAI). */
  kind: "risen" | "army";
  /** CreatureAI::_isEngaged; the units Attack put it in combat with. */
  engaged: boolean; refs: number[];
  /** CombatAI's spells (CAI l.43–51) and its EventMap: its clock, events, next insertion number. */
  spells: number[]; clock: number; events: GhoulEvent[]; seq: number;
  /** The ms of the previous UpdateAI (its diff). */
  last: number;
  /** npc_pet_dk_ghoul's _summonTargetGUID (PD l.279–285). */
  saved: number | null;
}
const stateOf = (unit: Unit): GhoulState => {
  const s = unit.ai.ghoul as GhoulState | undefined;
  if (!s) throw new Error(`${unit.name}: a ghoul without its AI state`);
  return s;
};

/** A live unit in the world. */
const present = (world: World, u: Unit | null | undefined): u is Unit => !!u && u.alive && world.present.includes(u.id);
/** Hostility as CombatManager::CanBeginCombat and _IsTargetAcceptable read it here: a live attackable creature of the fight [I]. */
const hostile = (world: World, u: Unit): boolean => u.alive && u.kind !== "player" && u.kind !== "pet" && isAttackable(world, u);
/** Unit::GetVictim: the unit its melee attacks (m_attacking: a runner's melee target), alive in the world. */
function victimOf(world: World, unit: Unit): Unit | null {
  const id = casterState(unit)?.melee.target ?? null;
  const v = id === null ? null : world.units[id] ?? null;
  return present(world, v) ? v : null;
}
/** Unit::IsWithinCombatRange (U): the distance below dist + both combat reaches [I: in the plane]. */
const withinCombatRange = (a: Unit, b: Unit, dist: number): boolean => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) < dist + a.combatReach + b.combatReach;

/** FillAISpellInfo (UAI l.330–378) of a spell: its condition, AI target, cooldown. */
function aiSpellInfo(spell: SpellInfo): { combat: boolean; target: number; cooldown: number } {
  if ((spell.attributes & ALLOW_CAST_WHILE_DEAD) !== 0) throw new Error(`spell ${spell.id}: an AICOND_DIE spell of a ghoul (CAI l.58–63) is not built`);
  const combat = (spell.attributes & PASSIVE) === 0 && spell.cast.duration !== -1;
  let target: number = AITARGET.SELF;
  const up = (t: number): void => { if (target < t) target = t; };
  if (spell.cast.range) for (const e of spell.effects) {
    if (e.target === UNIT_TARGET_ENEMY || e.target === DEST_TARGET_ENEMY) up(AITARGET.VICTIM);
    else if (e.target === UNIT_DEST_AREA_ENEMY) up(AITARGET.ENEMY);
    if (e.effect === 6) {
      if (e.target === UNIT_TARGET_ENEMY) up(AITARGET.DEBUFF);
      else throw new Error(`spell ${spell.id}: FillAISpellInfo's AITARGET_BUFF (SpellInfo::IsPositive, UAI l.371–372) is not built`);
    }
  }
  return { combat, target, cooldown: Math.max(AI_DEFAULT_COOLDOWN, spell.cast.recovery) };
}

/** EventMap::ScheduleEvent at cooldown + rand() % cooldown (CAI l.75–77, l.98–99); ExecuteEvent: the first due, by time then insertion. */
function scheduleAI(world: World, unit: Unit, s: GhoulState, id: number): void {
  const cooldown = aiSpellInfo(spellInfo(id)).cooldown;
  s.events.push({ id, due: s.clock + cooldown + range(unitRng(world, unit), 0, cooldown - 1), seq: s.seq++ });
}
function executeEvent(s: GhoulState): number {
  let best: GhoulEvent | undefined;
  for (const e of s.events) if (e.due <= s.clock && (!best || e.due < best.due || (e.due === best.due && e.seq < best.seq))) best = e;
  if (!best) return 0;
  s.events.splice(s.events.indexOf(best), 1);
  return best.id;
}

/** CombatAI::JustEngagedWith (CAI l.65–80): AICOND_COMBAT spells scheduled; AICOND_AGGRO's cast is not built (none of the ghoul's). */
function justEngagedWith(world: World, unit: Unit, s: GhoulState): void {
  for (const id of s.spells) {
    if (!aiSpellInfo(spellInfo(id)).combat) throw new Error(`${unit.name}: an AICOND_AGGRO spell ${id} of CombatAI (CAI l.70–71) is not built`);
    scheduleAI(world, unit, s, id);
  }
}

/**
 * Unit::Attack(victim, true) (U l.7109–7262): the same victim again is no new attack; else its melee (swing.ts startAttack) and, engaging it
 * (U l.7230–7236, in the world's fight), its first engagement's JustEngagedWith (CombatAI's; AggressorAI has none).
 */
function attack(world: World, unit: Unit, victim: Unit, at: number): boolean {
  if (!unit.alive || !victim.alive) return false;
  if (casterState(unit)?.melee.target === victim.id) return false;
  startAttack(unit, victim.id, at);
  unit.target = victim.id;
  engage(world, unit, victim);
  return true;
}
/** EngageWithTarget (U l.7335–7343) of a hostile unit in the world's fight: a reference, and the engagement it starts. */
function engage(world: World, unit: Unit, victim: Unit): void {
  const s = stateOf(unit);
  if (!hostile(world, victim) || world.combatStart === null) return;
  if (!s.refs.includes(victim.id)) s.refs.push(victim.id);
  if (!s.engaged) { s.engaged = true; if (s.kind === "risen") justEngagedWith(world, unit, s); }
}
/** UnitAI::AttackStart (UAI l.29–33): Attack(victim, true), then MoveChase(victim). */
function attackStart(world: World, unit: Unit, victim: Unit, at: number): void {
  if (attack(world, unit, victim, at)) chase(unit, victim);
}

/** CanAIAttack: the army ghoul's needs the target in combat with the owner (PD l.338–347); CombatAI's takes any. */
function canAIAttack(world: World, unit: Unit, target: Unit): boolean {
  if (stateOf(unit).kind !== "army") return true;
  const owner = ownerOf(world, unit);
  return !owner || (world.combatStart !== null && target.threat[owner.id] !== undefined);
}
/** _IsTargetAcceptable (C l.2624–2653) and CanCreatureAttack (C l.2692–2760) as the engine holds them: hostile and CanAIAttack [I]. */
const acceptable = (world: World, unit: Unit, target: Unit): boolean => hostile(world, target) && canAIAttack(world, unit, target);

/** Unit::getAttackerForHelper (U l.878–890): its victim, else, engaged, its first attacker (a unit whose victim it is) [I: by unit id]. */
function attackerForHelper(world: World, u: Unit, engaged: boolean): Unit | null {
  const v = victimOf(world, u);
  if (v) return v;
  if (!engaged) return null;
  return inWorld(world).find((c) => c.alive && c.target === u.id && hostile(world, c)) ?? null;
}

/**
 * Creature::SelectVictim (U l.11313–11392) of a ghoul: its helper target, then its owner's in combat, then each of his controlled units' in
 * combat (the world's fight [I]); a target it takes is faced (SetInFront). Without one, no evade while a creature's threat list holds it;
 * else EnterEvadeMode.
 */
function selectVictim(world: World, unit: Unit, owner: Unit, at: number): Unit | null {
  const s = stateOf(unit);
  const fight = world.combatStart !== null;
  let target = attackerForHelper(world, unit, s.engaged);
  if (!target && fight) target = attackerForHelper(world, owner, true);
  if (!target && fight) for (const c of controlledOf(world, owner)) {
    if (!c.alive) continue;
    target = attackerForHelper(world, c, c.ai.ghoul ? stateOf(c).engaged : true);
    if (target) break;
  }
  if (target && acceptable(world, unit, target)) { unit.facing = angleTo(unit.pos, target.pos); return target; }
  if (inWorld(world).some((c) => c.alive && c.threat[unit.id] !== undefined)) return null;
  enterEvadeMode(world, unit, owner, at);
  return null;
}

/**
 * EnterEvadeMode (CRA l.235–262, _EnterEvadeMode l.383–437): CombatStop(true) (its cast interrupted, its attack stopped, its references
 * ended), no aura removed (U l.5511–5514), EngagementOver, CombatAI::Reset's events.Reset (CAI l.53–56), MoveFollow(owner, PET_FOLLOW_DIST, its
 * follow angle).
 */
function enterEvadeMode(world: World, unit: Unit, owner: Unit, at: number): void {
  const s = stateOf(unit);
  if (casterState(unit)?.casting) cancelCast(world, unit, at);
  stopAttack(unit);
  unit.target = null;
  s.engaged = false; s.refs = []; s.events = []; s.clock = 0;
  const angle = (unit.ai.guardian as { followAngle: number }).followAngle;
  follow(unit, owner, PET_FOLLOW_DIST, angle);
}

/** CreatureAI::UpdateVictim (CRA l.352–379): engaged, its selected victim attacked when it changed; whether it has a victim. */
function updateVictim(world: World, unit: Unit, owner: Unit, at: number): boolean {
  if (!stateOf(unit).engaged) return false;
  const victim = selectVictim(world, unit, owner, at);
  if (victim && victim !== victimOf(world, unit)) attackStart(world, unit, victim, at);
  return victimOf(world, unit) !== null;
}

/** Creature::GetAggroRange (C l.3475–3518) of the ghoul at `target`: detection_range − the level difference (at most −25), capped, × the rate. */
function aggroRange(unit: Unit, target: Unit, entry: number): number {
  const detection = summonCreatureOf(entry).detectionRange;
  if (detection < 1) return 0;
  const levelDiff = Math.max(-25, target.level - unit.level);
  let radius = f(detection - levelDiff);
  // SPELL_AURA_MOD_DETECT_RANGE on the ghoul and MOD_DETECTED_RANGE on the target: none of the fights' units holds one [I].
  if (radius > MAX_AGGRO_RADIUS) radius = MAX_AGGRO_RADIUS;
  if (radius < MIN_AGGRO_RADIUS) radius = MIN_AGGRO_RADIUS;
  return f(radius * AGGRO_RATE);
}

/**
 * CreatureAI::MoveInLineOfSight (CRA l.178–193) while not engaged: REACT_AGGRESSIVE and CanStartAttack (C l.1921–1960, not forced): a hostile
 * unit, no totem, within GetAggroRange (IsWithinDistInMap, 3D, less both combat reaches), within Z_ATTACK_RANGE in height, CanCreatureAttack
 * (CanAIAttack). The first such unit by id [I].
 */
function moveInLineOfSight(world: World, unit: Unit, at: number): void {
  const s = stateOf(unit);
  if (s.engaged) return;
  const entry = (unit.ai.guardian as { entry: number }).entry;
  for (const who of inWorld(world)) {
    if (who === unit || !hostile(world, who) || who.kind === "totem") continue;
    if (Math.abs((who.z ?? 0) - (unit.z ?? 0)) > Z_ATTACK_RANGE) continue;
    const d = Math.hypot(who.pos.x - unit.pos.x, who.pos.y - unit.pos.y, (who.z ?? 0) - (unit.z ?? 0)) - unit.combatReach - who.combatReach;
    if (d > aggroRange(unit, who, entry)) continue;
    if (!canAIAttack(world, unit, who)) continue;
    if (world.combatStart === null) throw new Error(`${unit.name}: MoveInLineOfSight's attack at ${who.name} outside the world's fight (a pull by the ghoul) is not built`);
    attackStart(world, unit, who, at);
    return;
  }
}

/**
 * UnitAI::DoCast(spellId) (UAI l.175–260): the AI target's unit (SELF itself, VICTIM its victim, DEBUFF its victim when the
 * DefaultTargetSelector takes it, else a random unit of its threat list: it has none), then CastSpell(target, id, false), whose failure is
 * silent. A unit target at itself with a minimum range fails CheckRange (S l.7413–7421: SPELL_FAILED_TOO_CLOSE): Leap.
 */
function doCast(world: World, unit: Unit, id: number, at: number): Intent | null {
  const spell = spellInfo(id);
  const ai = aiSpellInfo(spell);
  const victim = victimOf(world, unit);
  let target: Unit | null;
  if (ai.target === AITARGET.SELF) target = unit;
  else if (ai.target === AITARGET.VICTIM) target = victim;
  else if (ai.target === AITARGET.DEBUFF) {
    // DefaultTargetSelector(me, GetMaxRange(false), false, true, −id) (UnitAI.h l.53–100): within combat range, without the spell's aura.
    const takes = (u: Unit | null): boolean => !!u && withinCombatRange(unit, u, spell.cast.range) && !u.auras.some((a) => a.spell === id);
    target = ((recordOf(id)?.auraInterruptFlags ?? 0) & NOT_VICTIM) === 0 && takes(victim) ? victim : null;
  } else throw new Error(`${unit.name}: DoCast of spell ${id} at AI target ${ai.target} is not built`);
  if (!target) return null;
  if (target === unit && (spell.cast.minRange ?? 0) > 0 && spell.effects.some((e) => e.target === 25)) return null;
  const intent: Intent = { spell: id, target: target.id };
  return canCast(world, unit, intent, at) === null ? intent : null;
}

/** The ghoul's UpdateAI at `at`, once per ms; a cast it starts. */
function updateAI(world: World, unit: Unit, at: number): Intent | null {
  const s = stateOf(unit);
  if (s.last === at) return null;
  const diff = at - s.last;
  s.last = at;
  const owner = ownerOf(world, unit);
  if (!owner || !unit.alive) return null;
  moveInLineOfSight(world, unit, at);
  const state = casterState(unit)!;
  if (s.kind === "army") {
    // npc_pet_dk_army_of_the_dead::UpdateAI (PD l.366–383): without UpdateVictim a valid victim is engaged again; else the melee (swing.ts).
    if (!updateVictim(world, unit, owner, at)) {
      const v = victimOf(world, unit);
      if (v && hostile(world, v)) engage(world, unit, v);
    }
    return null;
  }
  // npc_pet_dk_ghoul::UpdateAI (PD l.287–305): nothing while stunned.
  if (controlStateOf(unit) === "stun") return null;
  if (s.saved !== null) {
    const t = world.units[s.saved];
    if (present(world, t) && hostile(world, t)) attackStart(world, unit, t, at);
    s.saved = null;
  }
  // CombatAI::UpdateAI (CAI l.82–104).
  if (!updateVictim(world, unit, owner, at)) return null;
  s.clock += diff;
  if (state.casting) return null;
  const id = executeEvent(s);
  if (!id) return null;
  const intent = doCast(world, unit, id, at);
  scheduleAI(world, unit, s, id);
  return intent;
}

/** A ghoul's script: init per kind, the rest shared. */
function ghoulScript(name: string, kind: GhoulState["kind"], entry: number): GuardianScript {
  return {
    name,
    asksControl: true,
    init(world, unit, owner, _spell, at) {
      // CombatAI::InitializeAI (CAI l.43–51): creature_template_spell's spells; AggressorAI keeps none.
      const spells = kind === "risen" ? summonCreatureOf(entry).spells.filter((id) => id !== 0) : [];
      // IsSummonedBy (PD l.277–285): the summoning player's victim.
      const ownerVictim = casterState(owner)?.melee.target ?? null;
      const saved = kind === "risen" && ownerVictim !== null && present(world, world.units[ownerVictim]) ? ownerVictim : null;
      unit.ai.ghoul = { kind, engaged: false, refs: [], spells, clock: 0, events: [], seq: 0, last: at, saved } satisfies GhoulState;
      return { followAngle: (unit.ai.guardian as { followAngle: number }).followAngle, inCombat: false };
    },
    decide(world, unit, at) {
      return updateAI(world, unit, at);
    },
    update(world, unit, at) {
      // The AI's update while it casts (the runner asks no decider then): Huddle's channel.
      if (casterState(unit)?.casting) updateAI(world, unit, at);
    },
    ownerAttacked(world, unit, target, at) {
      if (!unit.alive) return;
      if (kind === "army") { if (hostile(world, target)) attackStart(world, unit, target, at); return; }
      // CreatureAI::OnOwnerCombatInteraction (CRA l.196–207): a live victim keeps it; CanStartAttack(target, true) [I: hostile].
      if (victimOf(world, unit)) return;
      if (hostile(world, target)) attackStart(world, unit, target, at);
    },
    ownerAttackedBy(world, unit, attacker, at) {
      this.ownerAttacked(world, unit, attacker, at);
    },
  };
}

guardianScripts[NPC_RISEN_GHOUL] = ghoulScript("npc_pet_dk_ghoul", "risen", NPC_RISEN_GHOUL);
guardianScripts[NPC_ARMY_OF_THE_DEAD] = ghoulScript("npc_pet_dk_army_of_the_dead", "army", NPC_ARMY_OF_THE_DEAD);
