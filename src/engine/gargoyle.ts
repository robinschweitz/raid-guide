// The Ebon Gargoyle (17 Dec 2026): Summon Gargoyle 49206's creature 27829 and its creature script npc_pet_dk_ebon_gargoyle (pet_dk.cpp "PD"
// below, l.54–262), a ScriptedAI. The summon is guardians.ts's (Spell::SummonGuardian; SummonProperties 209: SUMMON_CATEGORY_ALLY, type WILD2
// with the flag 512, a guardian without CharmInfo, TS l.424–432; its place TARGET_DEST_CASTER_FRONT_LEFT 44), the stats character/petSheet.ts's
// (spell_dk_pet_scaling DK l.785–928: 30 % of the owner's stamina, 75 % of his attack power as spell power, his melee haste), the spell
// scripts scripts/gargoyle.ts's (spell_dk_summon_gargoyle, spell_pet_dk_gargoyle_strike).
//
// What the gargoyle does:
// - InitializeAI (PD l.91–112): UnitAI::InitializeAI's Reset (UnitAI.h l.209; PD l.151–156): REACT_PASSIVE, MySelectNextTarget; then Night of
//   the Dead's avoidance (the owner's ADD_FLAT_MODIFIER of DK family icon 2718, effect 0, gives 62137's effect 0 −Effects[EFFECT_2].CalcValue()),
//   the flight and MoveCharge to the ground at speed 7 (MOTION_SLOT_CONTROLLED, MotionMaster.cpp l.825–845), the timers (_selectionTimer 2000,
//   _initialCastTimer 0, _decisionTimer 0; the constructor's _despawnTimer 36000, PD l.56–62).
// - MySelectNextTarget (PD l.114–133): for a player owner, without a victim or with one immune to Gargoyle Strike, invalid or unseen: the owner's
//   selection when it is another valid target (MotionMaster::Clear, SetGazeOn: AttackStart and REACT_PASSIVE, CRA l.323–330); else without a
//   victim CombatStop(true), MoveFollow(owner, PET_FOLLOW_DIST, 0) and the target's aura removed.
// - AttackStart (PD l.135–141): the old target's Summon Gargoyle aura removed, AddAura(49206) on the new one (the gargoyle its caster), then
//   AttackStartCaster(who, 40) (UnitAI.cpp "UAI" l.35–39: Attack(victim, false), no melee, then MoveChase(victim, 40)).
// - UpdateAI (PD l.183–260): the first update finds the unfriendly unit within 50 yd holding the owner's Summon Gargoyle aura (the cast's effect
//   1), removes that aura and SetGazeOn it. While _despawnTimer > 4000: the timers run; without UpdateVictimWithGaze (CRA l.332–348) a valid
//   victim is engaged again, else MySelectNextTarget; every 1000 ms MySelectNextTarget; every 400 ms a decision: after 2000 ms, not casting, not
//   under a lost control, no controlled motion and rand_chance() > 20: silenced or Nature prohibited, MoveChase(victim); else MoveChase(victim,
//   40) and DoCastVictim(Gargoyle Strike 51963) (CastSpell(victim, 51963, false), UAI). Then FlyAway once (PD l.157–181: the target's aura
//   removed, CombatStop(true), UNIT_FLAG_NON_ATTACKABLE, Sanctuary 54661 at itself, REACT_PASSIVE, MoveCharge 20 yd ahead and 40 yd up at speed
//   7), and DespawnOrUnsummon when the timer runs out: 36 s after the summon (30 s + 4 s flying out + 2 s, PD l.58).
// - OwnerAttacked: CreatureAI::OnOwnerCombatInteraction (CRA l.196–207): nothing with a live victim or under REACT_PASSIVE.
// - No melee (no DoMeleeAttackIfReady): GuardianScript.melee false, its weapon never read (guardianKinds.ts damage null).
//
// [I] engine readings, as mirrorImage.ts's: combat is the world's fight with the gargoyle's references (its victims, the creatures whose threat
// list holds it); IsEngaged is that combat; hostile (unfriendly, IsValidAttackTarget) is a live attackable creature of the fight; every unit is
// seen (CanSeeOrDetect) and in line of sight (the rooms are open); rand_chance() is the gargoyle's own stream; the AI runs once per ms of the
// runner's steps (decide when it casts nothing, update after the runner while it casts); the 50 yd search is in the plane past both combat
// reaches (IsWithinDistInMap with the bounding radius) in unit id order (the grid's visit order). The heights are not kept: the summon's 15 yd
// (spell_dk_summon_gargoyle) is the descent's time alone (15 yd at speed 7: the gargoyle stays in place, holding the controlled slot), and the
// fly-out's 40 yd up is left out of its path (20 yd ahead at the horizontal share of the speed, 7 × 20 / √(20² + 40²)); the spline's speed is
// the given one, no speed aura (MoveCharge sets the velocity). A chase does not move a casting gargoyle (ChaseMovementGenerator::DoUpdate,
// TargetedMovementGenerator.cpp l.226–236): the chase stops while it casts and goes on after, as mirrorImage.ts's. UNIT_FLAG_NON_ATTACKABLE
// is not kept: after Sanctuary every threat list holds the gargoyle at 0 (stealth.ts sanctuary) and it attacks nothing more.
// Not built (errors): Creature::SelectVictim's permanent invisibility branch (U l.11362–11373); a victim immune to Gargoyle Strike (MySelectNextTarget's switch reads it, the cast is then
// refused); a Night of the Dead held in the fight.

import type { Unit, World } from "./types.ts";
import { guardianScripts, type GuardianScript } from "./guardianScripts.ts";
import { NPC_EBON_GARGOYLE } from "./character/guardianKinds.ts";
import { inWorld } from "./world.ts";
import { controlledOf, ownerOf } from "./pet.ts";
import { isAttackable } from "./units.ts";
import { chase, follow, stopMoving, movePoint } from "./movement.ts";
import { removeAuraEntry } from "./combat.ts";
import { isSilenced, isSpellProhibited } from "./creature.ts";
import { unsummon } from "./summons.ts";
import { casterState } from "./spells/state.ts";
import { canCast, type Intent } from "./spells/castable.ts";
import { cancelCast, castTriggered } from "./spells/cast.ts";
import { applyAura } from "./spells/auras.ts";
import { isImmuneToSpell } from "./spells/immunity.ts";
import { auraEffectsOfType, controlStateOf } from "./spells/mods.ts";
import { plainValue, recordOf, spellInfo } from "./spells/data.ts";
import { petKindOf, petPassives, petSheet, scalingOf } from "./character/petSheet.ts";
import { summonCreatureOf } from "./spells/summonData.ts";
import { next, unitRng } from "./rng.ts";
import { angleTo } from "./geometry.ts";

const f = Math.fround;

/** SPELL_DK_SUMMON_GARGOYLE_1 49206, SPELL_DK_SANCTUARY 54661, SPELL_GARGOYLE_STRIKE 51963 (PD l.41–51). */
export const SUMMON_GARGOYLE = 49206, SANCTUARY = 54661, GARGOYLE_STRIKE = 51963;
/** SPELL_NIGHT_OF_THE_DEAD_AVOIDANCE 62137 (PetDefines.h l.196); Night of the Dead's owner aura: ADD_FLAT_MODIFIER 107, DK family 15, icon 2718. */
const NIGHT_OF_THE_DEAD_AVOIDANCE = 62137, ADD_FLAT_MODIFIER = 107, FAMILY_DEATHKNIGHT = 15, NIGHT_OF_THE_DEAD_ICON = 2718;
/** PET_FOLLOW_DIST (PetDefines.h l.205). */
const PET_FOLLOW_DIST = 2;
/** SPELL_AURA_MOD_INVISIBILITY (SpellAuraDefines.h). */
const MOD_INVISIBILITY = 18;
/** The constructor's _despawnTimer (PD l.58), FlyAway's moment (PD l.185: while above 4000), the timers' periods (PD l.108–110, l.219–243). */
const DESPAWN_TIMER = 36000, FLY_AWAY_AT = 4000, SELECTION_PERIOD = 1000, DECISION_PERIOD = 400, INITIAL_CAST = 2000;
/** AttackStartCaster's and the decision's MoveChase distance (PD l.140, l.251); the first update's search (PD l.190–193). */
const CHASE_DIST = 40, SEARCH_RANGE = 50;
/** MoveCharge's speed (PD l.106, l.176); spell_dk_summon_gargoyle's height (DK l.488); FlyAway's way: 20 ahead, 40 up (PD l.172–174). */
const CHARGE_SPEED = 7, SUMMON_HEIGHT = 15, FLY_AHEAD = 20, FLY_UP = 40;
/** SPELL_SCHOOL_MASK_NATURE (SharedDefines.h). */
const SCHOOL_MASK_NATURE = 8;

/** The gargoyle's AI state (Unit.ai.gargoyle). */
interface GargoyleState {
  /** _despawnTimer (uint32), _selectionTimer, _initialCastTimer (uint32), _decisionTimer (int32), _despawning, _initialSelection, _targetGUID. */
  despawnTimer: number; selectionTimer: number; initialCastTimer: number; decisionTimer: number;
  despawning: boolean; initialSelection: boolean; targetGUID: number | null;
  /** REACT_PASSIVE or REACT_AGGRESSIVE. */
  react: "passive" | "aggressive";
  /** Unit::m_attacking (null: none); the units Attack put it in combat with (EngageWithTarget's references). */
  victim: number | null; refs: number[];
  /** The ms of the previous UpdateAI (its diff). */
  last: number;
  /** The controlled slot's MoveCharge to the ground ends (the descent); the active slot's move asked meanwhile, taken up after. */
  descentUntil: number; pending: Unit["move"] | null;
  /** A chase stopped while the gargoyle casts, taken up after. */
  chasePaused: boolean;
}
const stateOf = (unit: Unit): GargoyleState => {
  const s = unit.ai.gargoyle as GargoyleState | undefined;
  if (!s) throw new Error(`${unit.name}: an Ebon Gargoyle without its AI state`);
  return s;
};

/** How far up the way a unit has just set out on leads (yd): the gargoyle's when it is dismissed. */
export const climbOf = (unit: Unit): number => ((unit.ai.gargoyle as GargoyleState | undefined)?.despawning ? FLY_UP : 0);

/**
 * How high over the floor a unit is drawn (yd) at `at`: the gargoyle on its way down (15 yd at speed 7) and, dismissed, on its way up (the line of 20 yd
 * ahead and 40 up at speed 7, for the 4 s until it is unsummoned). For the views: the fight keeps it on the ground.
 */
export function liftOf(unit: Unit, at: number): number {
  const s = unit.ai.gargoyle as GargoyleState | undefined;
  if (!s || !unit.alive) return 0;
  if (s.despawning) return Math.min(FLY_UP, (FLY_AWAY_AT - s.despawnTimer + Math.max(0, at - s.last)) / 1000 * CHARGE_SPEED * FLY_UP / Math.hypot(FLY_AHEAD, FLY_UP));
  return Math.max(0, Math.min(SUMMON_HEIGHT, (s.descentUntil - at) / 1000 * CHARGE_SPEED));
}

/** IsValidAttackTarget (the engine's hostility: a live attackable creature of the fight, present). */
const valid = (world: World, u: Unit | null | undefined): u is Unit => !!u && u.alive && world.present.includes(u.id) && u.kind !== "player" && u.kind !== "pet" && isAttackable(world, u);

/** Unit::GetVictim: its victim while it lives in the world. */
function victimOf(world: World, unit: Unit): Unit | null {
  const s = stateOf(unit);
  const v = s.victim === null ? null : world.units[s.victim] ?? null;
  if (v && v.alive && world.present.includes(v.id)) return v;
  if (s.victim !== null) { s.victim = null; if (unit.target === v?.id) unit.target = null; }
  return null;
}

/** IsEngaged / IsInCombat: the world's fight and a live reference (a victim it attacked, a creature whose threat list holds it). */
function engaged(world: World, unit: Unit): boolean {
  if (world.combatStart === null) return false;
  const s = stateOf(unit);
  s.refs = s.refs.filter((id) => world.units[id]?.alive && world.present.includes(id));
  return s.refs.length > 0 || inWorld(world).some((c) => c.alive && c.threat[unit.id] !== undefined);
}

/** A move of the active slot (MoveChase, MoveFollow): under the descent it waits for its end (the MotionMaster's slots). */
function moveActive(unit: Unit, at: number, move: (u: Unit) => void): void {
  const s = stateOf(unit);
  if (at < s.descentUntil) { const keep = unit.move; move(unit); s.pending = unit.move; unit.move = keep; return; }
  move(unit);
}

/** MotionMaster::Clear(false) (MotionMaster.cpp l.149–167: every slot but the idle one): the descent ends, the move stops. */
function clearMotion(world: World, unit: Unit, at: number): void {
  const s = stateOf(unit);
  if (at < s.descentUntil) s.descentUntil = at;
  s.pending = null; s.chasePaused = false;
  stopMoving(world, unit);
}

/** RemoveTargetAura (PD l.143–147): the gargoyle's own Summon Gargoyle aura on _targetGUID. */
function removeTargetAura(world: World, unit: Unit, at: number): void {
  const s = stateOf(unit);
  const target = s.targetGUID === null ? undefined : world.units[s.targetGUID];
  if (!target) return;
  for (const a of target.auras.filter((x) => x.spell === SUMMON_GARGOYLE && x.source === unit.id)) removeAuraEntry(world, target, a, "default", at);
}

/**
 * Unit::Attack(victim, false) (U l.7109–7268): the same victim is no new attack; else it becomes its victim and, not controllable, it engages it
 * (EngageWithTarget, U l.7230–7236).
 */
function attack(world: World, unit: Unit, victim: Unit): boolean {
  const s = stateOf(unit);
  if (!unit.alive || !victim.alive || s.victim === victim.id) return false;
  s.victim = victim.id;
  unit.target = victim.id;
  if (valid(world, victim) && world.combatStart !== null && !s.refs.includes(victim.id)) s.refs.push(victim.id);
  return true;
}

/** AttackStart (PD l.135–141): RemoveTargetAura, _targetGUID, AddAura(49206, who), AttackStartCaster(who, 40). */
function attackStart(world: World, unit: Unit, who: Unit, at: number): void {
  const s = stateOf(unit);
  removeTargetAura(world, unit, at);
  s.targetGUID = who.id;
  applyAura(world, unit, who, spellInfo(SUMMON_GARGOYLE), at, unitRng(world, unit));
  if (attack(world, unit, who)) moveActive(unit, at, (u) => chase(u, who, undefined, CHASE_DIST));
}

/** CreatureAI::SetGazeOn (CRA l.323–330): a valid target is attacked, REACT_PASSIVE. */
function setGazeOn(world: World, unit: Unit, target: Unit, at: number): void {
  if (!valid(world, target)) return;
  attackStart(world, unit, target, at);
  stateOf(unit).react = "passive";
}

/** Unit::CombatStop(true) (U): the cast stopped, the victim dropped, its references ended. */
function combatStop(world: World, unit: Unit, at: number): void {
  const s = stateOf(unit);
  if (casterState(unit)?.casting) cancelCast(world, unit, at);
  s.victim = null; s.refs = []; s.chasePaused = false;
  unit.target = null;
}

/** MySelectNextTarget (PD l.114–133). */
function mySelectNextTarget(world: World, unit: Unit, at: number): void {
  const owner = ownerOf(world, unit);
  if (!owner || owner.kind !== "player") return;
  const victim = victimOf(world, unit);
  if (victim && isImmuneToSpell(world, victim, spellInfo(GARGOYLE_STRIKE), unit)) throw new Error(`${unit.name}: a victim immune to Gargoyle Strike (PD l.117) is not built`);
  if (victim && valid(world, victim)) return;
  const selection = owner.target === null ? null : world.units[owner.target] ?? null;
  if (selection && selection !== victim && valid(world, selection)) {
    clearMotion(world, unit, at);
    setGazeOn(world, unit, selection, at);
  } else if (!victim) {
    combatStop(world, unit, at);
    clearMotion(world, unit, at);
    follow(unit, owner, PET_FOLLOW_DIST, 0);
    removeTargetAura(world, unit, at);
  }
}

/**
 * Unit::getAttackerForHelper (U l.878–890): its victim, else, in combat, its first attacker (a unit whose victim it is) [I: by unit id, as
 * ghouls.ts's].
 */
function attackerForHelper(world: World, u: Unit, inCombat: boolean): Unit | null {
  const v = u.ai.gargoyle ? victimOf(world, u) : u.target === null ? null : world.units[u.target] ?? null;
  if (v && v.alive && world.present.includes(v.id)) return v;
  if (!inCombat) return null;
  return inWorld(world).find((c) => c.alive && c.target === u.id && valid(world, c)) ?? null;
}

/**
 * Creature::SelectVictim (U l.11313–11392) of the gargoyle, not REACT_PASSIVE and without a threat list (a player's guardian): its own helper
 * target, then its owner's in combat, then each of his controlled units' in combat (the world's fight [I], as ghouls.ts's); a target it takes is
 * faced (SetInFront) when valid (_IsTargetAcceptable and CanCreatureAttack as the engine's hostility [I]). Without one: none while a creature's
 * threat list holds it (l.11353–11354); a permanent invisibility aura is not built (l.11362–11373: none of the gargoyle's); no formation; else
 * EnterEvadeMode.
 */
function selectVictim(world: World, unit: Unit, at: number): Unit | null {
  const owner = ownerOf(world, unit);
  const fight = world.combatStart !== null;
  let target = attackerForHelper(world, unit, engaged(world, unit));
  if (!target && owner && fight) target = attackerForHelper(world, owner, true);
  if (!target && owner && fight) for (const c of controlledOf(world, owner)) {
    if (!c.alive || c.id === unit.id) continue;
    target = attackerForHelper(world, c, true);
    if (target) break;
  }
  if (target && valid(world, target)) { unit.facing = angleTo(unit.pos, target.pos); return target; }
  if (inWorld(world).some((c) => c.alive && c.threat[unit.id] !== undefined)) return null;
  if (auraEffectsOfType(unit, MOD_INVISIBILITY).length) throw new Error(`${unit.name}: Creature::SelectVictim with an invisibility aura (U l.11362–11373) is not built`);
  enterEvadeMode(world, unit, at);
  return null;
}

/**
 * The gargoyle's EnterEvadeMode (PD l.78–90): _EnterEvadeMode (CRA l.383–437): no aura removed (RemoveEvadeAuras returns for a player's
 * creature, U l.5511–5514), CombatStop(true), EngagementOver (no summoner creature, no instance hook at ICC); then MotionMaster::Clear(false)
 * and MoveFollow(owner, PET_FOLLOW_DIST, its follow angle).
 */
function enterEvadeMode(world: World, unit: Unit, at: number): void {
  combatStop(world, unit, at);
  clearMotion(world, unit, at);
  const owner = ownerOf(world, unit);
  if (owner) moveActive(unit, at, (u) => follow(u, owner, PET_FOLLOW_DIST, (unit.ai.guardian as { followAngle: number }).followAngle));
}

/**
 * UpdateVictimWithGaze (CRA l.332–348): not engaged, false; REACT_PASSIVE with a victim, true; else REACT_AGGRESSIVE, Creature::SelectVictim,
 * AttackStart on the victim it gives; whether it has a victim.
 */
function updateVictimWithGaze(world: World, unit: Unit, at: number): boolean {
  if (!engaged(world, unit)) return false;
  const s = stateOf(unit);
  if (s.react === "passive") {
    if (victimOf(world, unit)) return true;
    s.react = "aggressive";
  }
  const victim = selectVictim(world, unit, at);
  if (victim) attackStart(world, unit, victim, at);
  return victimOf(world, unit) !== null;
}

/** The chase's pause while the gargoyle casts (the file's head). */
function pauseChase(world: World, unit: Unit): void {
  if (unit.move.kind !== "chase") return;
  stopMoving(world, unit);
  stateOf(unit).chasePaused = true;
}

/** FlyAway (PD l.157–181). */
function flyAway(world: World, unit: Unit, at: number): void {
  const s = stateOf(unit);
  removeTargetAura(world, unit, at);
  combatStop(world, unit, at);
  // Sanctuary 54661 at itself, triggered (CastSpell(me, SPELL_DK_SANCTUARY, true)): Spell::EffectSanctuary (stealth.ts sanctuary).
  castTriggered(world, unit, unit, SANCTUARY, at);
  s.react = "passive";
  // MotionMaster::Clear(false), then MoveCharge(x + 20 cos o, y + 20 sin o, z + 40, 7, 1) (the file's head: in the plane).
  clearMotion(world, unit, at);
  const o = unit.facing;
  const to = { x: f(unit.pos.x + f(FLY_AHEAD * f(Math.cos(o)))), y: f(unit.pos.y + f(FLY_AHEAD * f(Math.sin(o)))) };
  movePoint(world, unit, to, f(CHARGE_SPEED * f(FLY_AHEAD / Math.hypot(FLY_AHEAD, FLY_UP))), 1);
  if (unit.move.kind === "point") unit.move.jump = true;
  s.despawning = true;
}

/** The gargoyle's UpdateAI at `at`, once per ms; the cast it starts. */
function updateAI(world: World, unit: Unit, at: number): Intent | null {
  const s = stateOf(unit);
  if (s.last === at || !unit.alive) return null;
  const diff = at - s.last;
  s.last = at;
  // A move of the active slot set from outside while it descends (SummonGuardian's MoveFollow, SE l.6421–6426) waits under the descent.
  if (at < s.descentUntil && unit.move.kind !== "none") { s.pending = unit.move; unit.move = { kind: "none" }; }
  // The descent's end (MovementInform of point 1, PD l.64–71: the flight ends) takes up the active slot's move.
  if (s.descentUntil !== -Infinity && at >= s.descentUntil) {
    s.descentUntil = -Infinity;
    if (s.pending) { unit.move = s.pending; s.pending = null; }
  }
  // A chase paused for a cast is taken up once the cast is over.
  if (s.chasePaused && !casterState(unit)?.casting) {
    s.chasePaused = false;
    const v = victimOf(world, unit);
    if (v) chase(unit, v, undefined, CHASE_DIST);
  }
  const owner = ownerOf(world, unit);
  if (s.initialSelection) {
    s.initialSelection = false;
    // The unfriendly units within 50 yd holding the owner's Summon Gargoyle aura (PD l.188–201): the first found.
    for (const t of inWorld(world)) {
      if (!valid(world, t) || Math.hypot(t.pos.x - unit.pos.x, t.pos.y - unit.pos.y) > SEARCH_RANGE + unit.combatReach + t.combatReach) continue;
      const held = owner ? t.auras.find((a) => a.spell === SUMMON_GARGOYLE && a.source === owner.id) : undefined;
      if (!held) continue;
      removeAuraEntry(world, t, held, "default", at);
      setGazeOn(world, unit, t, at);
      s.targetGUID = t.id;
      break;
    }
  }
  if (s.despawnTimer > FLY_AWAY_AT) {
    s.despawnTimer -= diff;
    s.decisionTimer -= diff;
    if (!updateVictimWithGaze(world, unit, at)) {
      // Re-engage a valid victim it still has (PD l.208–217: EngageWithTarget).
      const victim = victimOf(world, unit);
      if (victim && valid(world, victim)) { if (world.combatStart !== null && !s.refs.includes(victim.id)) s.refs.push(victim.id); return null; }
      mySelectNextTarget(world, unit, at);
      return null;
    }
    s.initialCastTimer += diff;
    s.selectionTimer += diff;
    if (s.selectionTimer >= SELECTION_PERIOD) { mySelectNextTarget(world, unit, at); s.selectionTimer = 0; }
    if (s.decisionTimer > 0) return null;
    s.decisionTimer += DECISION_PERIOD;
    const state = casterState(unit);
    if (s.initialCastTimer < INITIAL_CAST || state?.casting || controlStateOf(unit) !== null || at < s.descentUntil) return null;
    if (!(f(f(next(unitRng(world, unit))) * 100) > 20)) return null;
    const victim = victimOf(world, unit);
    if (!victim) return null;
    if (isSilenced(unit) || isSpellProhibited(unit, SCHOOL_MASK_NATURE, at)) { chase(unit, victim); return null; }
    chase(unit, victim, undefined, CHASE_DIST);
    const intent: Intent = { spell: GARGOYLE_STRIKE, target: victim.id };
    if (canCast(world, unit, intent, at) !== null) return null;
    pauseChase(world, unit);
    return intent;
  }
  if (!s.despawning) flyAway(world, unit, at);
  if (s.despawnTimer > diff) s.despawnTimer -= diff;
  else unsummon(world, unit, at);
  return null;
}

const script: GuardianScript = {
  name: "npc_pet_dk_ebon_gargoyle",
  melee: false,

  init(world, unit, owner, _spell, at) {
    const spells = summonCreatureOf(NPC_EBON_GARGOYLE).spells.filter((id) => id !== 0);
    if (spells.join() !== String(GARGOYLE_STRIKE)) throw new Error(`${unit.name}: creature spells ${spells.join()} are not the script's`);
    const s: GargoyleState = { despawnTimer: DESPAWN_TIMER, selectionTimer: 0, initialCastTimer: 0, decisionTimer: 0, despawning: false, initialSelection: true,
      targetGUID: null, react: "passive", victim: null, refs: [], last: at, descentUntil: -Infinity, pending: null, chasePaused: false };
    unit.ai.gargoyle = s;
    // Reset (PD l.151–156), from UnitAI::InitializeAI (UnitAI.h l.209).
    s.selectionTimer = 0;
    s.react = "passive";
    mySelectNextTarget(world, unit, at);
    // Night of the Dead's avoidance (PD l.98–102): 62137's effect 0 set to −Effects[EFFECT_2].CalcValue() of the owner's talent (its effect 2
    // holds only a value: Spell.dbc's EffectBasePoints, the export's valueOnly).
    // 62137 is a passive of the gargoyle's sheet (character/petSheet.ts): its amounts are the sheet's scaling record, and the sheet is made anew.
    const talent = owner.sheet!.auraEffects.find((e) => e.aura === ADD_FLAT_MODIFIER && e.i === 0 && recordOf(e.spell)?.family === FAMILY_DEATHKNIGHT && recordOf(e.spell)?.icon === NIGHT_OF_THE_DEAD_ICON);
    if (owner.auras.some((a) => recordOf(a.spell)?.family === FAMILY_DEATHKNIGHT && recordOf(a.spell)?.icon === NIGHT_OF_THE_DEAD_ICON)) throw new Error(`${owner.name}: a held Night of the Dead (PD l.101) is not built`);
    if (talent) {
      const avoidance = recordOf(NIGHT_OF_THE_DEAD_AVOIDANCE)!;
      if (!petPassives(petKindOf(unit)).includes(NIGHT_OF_THE_DEAD_AVOIDANCE)) throw new Error(`${unit.name}: Night of the Dead's avoidance ${NIGHT_OF_THE_DEAD_AVOIDANCE} is not its passive (guardianKinds.ts)`);
      scalingOf(unit)[NIGHT_OF_THE_DEAD_AVOIDANCE] = avoidance.effects.map((e) => (e.i === 0 ? -plainValue(talent.spell, 2) : e.points));
      unit.sheet = petSheet(world, unit, owner);
    }
    // SetCanFly, MoveCharge to the ground at speed 7 (PD l.104–107): the controlled slot for the descent's time (the file's head).
    s.descentUntil = at + Math.trunc(f(f(SUMMON_HEIGHT / CHARGE_SPEED) * 1000));
    if (unit.move.kind !== "none") { s.pending = unit.move; unit.move = { kind: "none" }; }
    // _selectionTimer 2000, _initialCastTimer 0, _decisionTimer 0 (PD l.108–110).
    s.selectionTimer = 2000; s.initialCastTimer = 0; s.decisionTimer = 0;
    return { followAngle: (unit.ai.guardian as { followAngle: number }).followAngle, inCombat: engaged(world, unit) };
  },

  decide(world, unit, at) {
    return updateAI(world, unit, at);
  },

  update(world, unit, at) {
    // UpdateAI while it casts (the runner asks no decider then): the timers, FlyAway and the despawn go on.
    if (casterState(unit)?.casting) {
      const intent = updateAI(world, unit, at);
      if (intent) throw new Error(`${unit.name}: a cast decided while casting`);
    }
  },

  ownerAttacked(world, unit, target, at) {
    // CreatureAI::OnOwnerCombatInteraction (CRA l.196–207): a live victim keeps it; REACT_PASSIVE attacks nothing.
    if (!unit.alive || victimOf(world, unit)) return;
    const s = stateOf(unit);
    if (s.react === "passive" || !valid(world, target)) return;
    attackStart(world, unit, target, at);
  },
};

guardianScripts[NPC_EBON_GARGOYLE] = script;
