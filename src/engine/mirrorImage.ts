// The Mirror Image (17 Dec 2026): Mirror Image 55342's three images (creature 31216) and their creature script npc_pet_mage_mirror_image
// (pet_mage.cpp "PM" below, l.59–249), a CasterAI (CombatAI.cpp "CAI" l.105–173) whose UpdateAI the script replaces. The summon itself is
// guardians.ts's (Spell::SummonGuardian; the summon spells 58831, 58833, 58834 at TARGET_DEST_CASTER after SpellInfoCorrections l.1116–1121),
// the stats character/petSheet.ts's (spell_mage_pet_scaling), the aura that casts Initialize Images scripts/mage.ts's (spell_mage_mirror_image)
// and Initialize Images' FORCE_DESELECT cast.ts's.
//
// What the image does:
// - InitializeAI (PM l.69–142): CasterAI::InitializeAI (CAI l.109–119: its spells, creature_template spell1–8 59638 and 59637; m_attackDist the
//   least maxRange of its AICOND_COMBAT spells below 30, maxRange GetMaxRange(false) × 3 / 4 (UnitAI.cpp "UAI" l.376–377): Fire Blast's 15);
//   _delayAttack for 1200 ms; the follow angle by UNIT_CREATED_BY_SPELL (58831 π/2, 58833 π, 58834 1.5π, else 0) and a distance urand(1, 5)
//   (PM l.66, drawn at the construction); in combat a NearTeleportTo that far at that absolute angle, else MoveFollow; REACT_DEFENSIVE; each
//   unit whose threat list holds the owner adds the owner's threat to the image (PM l.111–115: ThreatManager::AddThreat, which puts both in
//   combat); the death at 29.5 s (PM l.141, DeathEvent: Kill(me, me)).
// - Its combat: the image has no threat list (ThreatManager::CanHaveThreatList, ThreatManager.cpp l.189–211: a player's summoned guardian), so
//   ResetAllThreat and AddThreat on it (PM l.176–177) do nothing; it is not controllable (SummonProperties 1021: category ALLY, type NONE; TS
//   l.424–432), so Unit::Attack engages its victim at once (Unit.cpp "U" l.7230–7236 → EngageWithTarget U l.7335–7343: SetInCombatWith). Its
//   first combat reference makes it engaged (CombatManager::NotifyAICombat CombatManager.cpp l.380–384 → CreatureAI::JustEnteredCombat
//   CreatureAI.cpp "CRA" l.277–284 → EngagementStart → Creature::AtEngage → JustEngagedWith), once: nothing of the script ends the engagement
//   (its EnterEvadeMode, PM l.145–158, never calls EngagementOver).
// - CasterAI::JustEngagedWith (CAI l.126–146): one spell picked by rand() % 2 is cast at once (UnitAI::DoCast UAI l.175–260 by its AISpellInfo
//   target: Frostbolt's AITARGET_DEBUFF, the victim unless it holds 59638, else a random unit of its threat list, which it has none of; Fire
//   Blast's AITARGET_VICTIM), each spell's event at its realCooldown (RecoveryTime + StartRecoveryTime, UAI l.376: Frostbolt 0, Fire Blast 6000),
//   the cast one's plus its cast time.
// - UpdateAI (PM l.194–248): nothing while delayed (the event clock does not run); out of combat or without a victim MySelectNextTarget
//   (PM l.160–186: the owner's selection, if he is in combat AttackStart; without a fight and a victim EnterEvadeMode); a cast under way
//   waits (a Frostbolt at a Polymorphed victim is interrupted); nothing at a victim under a crowd control that damage breaks; an event due:
//   rescheduled (Fire Blast 6500 ms, Frostbolt 2500 ms) and cast at the victim (CastSpell(victim, id, false)).
// - AttackStart: CasterAI's AttackStartCaster (UAI l.35–39): Attack(victim, false) (no melee) and MoveChase(victim, m_attackDist).
// - OwnerAttacked: CreatureAI::OnOwnerCombatInteraction (CRA l.196–207): AttackStart(target) unless it has a live victim; not held back by
//   _delayAttack.
//
// [I] engine readings: the image's combat is the engine's (the world's fight, as every unit's: runner.ts) with its references (its victims, the
// creatures whose threat list holds it); the world's units are all within its visibility (CanSeeOrDetect; the rooms are below the 170 yd of
// an instance); rand() and urand are the image's own stream; a chase does not move a casting image (ChaseMovementGenerator::DoUpdate,
// TargetedMovementGenerator.cpp l.226–236: IsMovementPreventedByCasting stops it) by stopping the chase while it casts and taking it up after.
// Not built (errors, docs/GAPS.md): the Ebon Gargoyle's attack on the first image (an owner holding 49206, PM l.125–130); the visible auras
// copy (PM l.119–139) copies nothing (it goes on unless GetSpellLinked holds an empty list, which never happens) and is left out. Clone Me!
// 45204 (PM l.83–84, the owner's look and weapons on the image: HandleAuraCloneCaster SAE l.2929–2951, spell_gen_clone and
// spell_gen_clone_weapon_aura spell_generic.cpp l.2274–2441) changes only what the client draws: not cast (docs/GAPS.md).

import type { Unit, World } from "./types.ts";
import { guardianScripts, type GuardianScript } from "./guardianScripts.ts";
import { NPC_MIRROR_IMAGE } from "./character/guardianKinds.ts";
import { inWorld } from "./world.ts";
import { ownerOf } from "./pet.ts";
import { isAttackable } from "./units.ts";
import { chase, follow, stopMoving } from "./movement.ts";
import { addThreat, kill, threatValue } from "./combat.ts";
import { casterState } from "./spells/state.ts";
import { canCast, type Intent } from "./spells/castable.ts";
import { cancelCast } from "./spells/cast.ts";
import { AURA_EFFECTS, recordOf, spellInfo, type SpellInfo } from "./spells/data.ts";
import { summonCreatureOf } from "./spells/summonData.ts";
import { range, unitRng } from "./rng.ts";

const f = Math.fround;

/** SPELL_MAGE_MIRROR_IMAGE_FROSTBOLT 59638, _FIRE_BLAST 59637 (PM l.40–41); the summons SPELL_SUMMON_MIRROR_IMAGE1–3 (PM l.36–38). */
export const IMAGE_FROSTBOLT = 59638, IMAGE_FIRE_BLAST = 59637;
const SUMMON_IMAGE_1 = 58831, SUMMON_IMAGE_2 = 58833, SUMMON_IMAGE_3 = 58834;
/** The Ebon Gargoyle's aura on the owner (PM l.125). */
const EBON_GARGOYLE = 49206;
/** PET_FOLLOW_DIST (PetDefines.h l.205). */
const PET_FOLLOW_DIST = 2;
/** _delayAttack's time (PM l.73–77) and the DeathEvent's (PM l.141). */
const DELAY_ATTACK = 1200, DEATH_AT = 29500;
/** The event delays of UpdateAI's RescheduleEvent (PM l.245). */
const RESCHEDULE_FIRE_BLAST = 6500, RESCHEDULE_OTHER = 2500;
/** SPELL_ATTR0_PASSIVE (SharedDefines.h l.376); SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD 0x800000 (l.393): AICOND_DIE (UAI l.343–348). */
const PASSIVE = 0x40, ALLOW_CAST_WHILE_DEAD = 0x800000;
/** MECHANIC_POLYMORPH 17 (SharedDefines.h). */
const MECHANIC_POLYMORPH = 17;
/** AURA_INTERRUPT_FLAG_TAKE_DAMAGE 0x2, AURA_INTERRUPT_FLAG_NOT_VICTIM 0x8000 (SpellDefines.h l.52, l.65). */
const TAKE_DAMAGE = 0x2, NOT_VICTIM = 0x8000;
/** HasBreakableByDamageCrowdControlAura's aura types (U l.967–978): MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12, MOD_ROOT 26, TRANSFORM 56. */
const BREAKABLE_CC_AURAS: ReadonlySet<number> = new Set([5, 7, 12, 26, 56]);
/** TARGET_UNIT_TARGET_ENEMY 6, TARGET_DEST_TARGET_ENEMY 53, TARGET_UNIT_DEST_AREA_ENEMY 16 (FillAISpellInfo UAI l.357–373). */
const UNIT_TARGET_ENEMY = 6, DEST_TARGET_ENEMY = 53, UNIT_DEST_AREA_ENEMY = 16;
/** AITARGET_SELF, _VICTIM, _ENEMY, _ALLY, _BUFF, _DEBUFF (UnitAI.h): FillAISpellInfo keeps the highest (UPDATE_TARGET, UAI l.328). */
const AITARGET = { SELF: 0, VICTIM: 1, ENEMY: 2, ALLY: 3, BUFF: 4, DEBUFF: 5 } as const;

/** One scheduled event of the AI's EventMap: the spell and its time on the map's clock; `seq` keeps a multimap's insertion order. */
interface ImageEvent { id: number; due: number; seq: number }
/** The image's AI state (Unit.ai.mirrorImage). */
interface ImageState {
  /** The ms its _delayAttack ends; the DeathEvent's ms. */
  delayUntil: number; deathAt: number;
  /** CasterAI's spells (CombatAI::InitializeAI CAI l.50–57) and m_attackDist. */
  spells: number[]; attackDist: number;
  /** CreatureAI::_isEngaged. */
  engaged: boolean;
  /** Unit::m_attacking (null: none); the units Attack put it in combat with (EngageWithTarget's references). */
  victim: number | null; refs: number[];
  /** The EventMap: its clock (EventMap::_time), its events, the next insertion number. */
  clock: number; events: ImageEvent[]; seq: number;
  /** The ms of the previous UpdateAI (its diff). */
  last: number;
  /** The follow angle (Minion::m_followAngle). */
  followAngle: number;
  /** A chase stopped while the image casts (ChaseMovementGenerator's pause), taken up after. */
  chasePaused: boolean;
}
const stateOf = (unit: Unit): ImageState => {
  const s = unit.ai.mirrorImage as ImageState | undefined;
  if (!s) throw new Error(`${unit.name}: a Mirror Image without its AI state`);
  return s;
};

/** FillAISpellInfo (UAI l.330–378) of one spell: its condition, AI target, realCooldown and maxRange. */
function aiSpellInfo(spell: SpellInfo): { combat: boolean; target: number; realCooldown: number; maxRange: number } {
  const passive = (spell.attributes & PASSIVE) !== 0;
  if ((spell.attributes & ALLOW_CAST_WHILE_DEAD) !== 0) throw new Error(`spell ${spell.id}: an AICOND_DIE spell of a CasterAI is not built`);
  const combat = !passive && spell.cast.duration !== -1;
  let target: number = AITARGET.SELF;
  const up = (t: number): void => { if (target < t) target = t; };
  if (spell.cast.range) for (const e of spell.effects) {
    if (e.target === UNIT_TARGET_ENEMY || e.target === DEST_TARGET_ENEMY) up(AITARGET.VICTIM);
    else if (e.target === UNIT_DEST_AREA_ENEMY) up(AITARGET.ENEMY);
    if (AURA_EFFECTS.has(e.effect)) {
      if (e.target === UNIT_TARGET_ENEMY) up(AITARGET.DEBUFF);
      else throw new Error(`spell ${spell.id}: FillAISpellInfo's AITARGET_BUFF (SpellInfo::IsPositive, UAI l.371–372) is not built`);
    }
  }
  return { combat, target, realCooldown: spell.cast.recovery + spell.cast.gcd, maxRange: f(f(spell.cast.range * 3) / 4) };
}

/** Unit::IsWithinCombatRange (U): the distance below dist + both combat reaches [I: in the plane]. */
const withinCombatRange = (a: Unit, b: Unit, dist: number): boolean => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) < dist + a.combatReach + b.combatReach;

/** Unit::GetVictim: its victim while it lives in the world (Unit::setDeathState's RemoveAllAttackers stops an attacker of a dead unit). */
function victimOf(world: World, unit: Unit): Unit | null {
  const s = stateOf(unit);
  const v = s.victim === null ? null : world.units[s.victim] ?? null;
  if (v && v.alive && world.present.includes(v.id)) return v;
  if (s.victim !== null) { s.victim = null; if (unit.target === v?.id) unit.target = null; }
  return null;
}

/** Unit::IsInCombat of the image: the world's fight, and a live reference (a victim it attacked, a creature whose threat list holds it). */
function inCombat(world: World, unit: Unit): boolean {
  if (world.combatStart === null) return false;
  const s = stateOf(unit);
  s.refs = s.refs.filter((id) => world.units[id]?.alive && world.present.includes(id));
  return s.refs.length > 0 || inWorld(world).some((c) => c.alive && c.threat[unit.id] !== undefined);
}

/** CombatManager::CanBeginCombat's hostility (the engine's): a live attackable creature of the fight. */
const hostile = (world: World, u: Unit): boolean => u.alive && u.kind !== "player" && u.kind !== "pet" && isAttackable(world, u);

/** EventMap::ScheduleEvent (an event `delay` ms after the clock) and ExecuteEvent (the first due, by time then insertion). */
function schedule(s: ImageState, id: number, delay: number): void { s.events.push({ id, due: s.clock + delay, seq: s.seq++ }); }
function executeEvent(s: ImageState): number {
  let best: ImageEvent | undefined;
  for (const e of s.events) if (e.due <= s.clock && (!best || e.due < best.due || (e.due === best.due && e.seq < best.seq))) best = e;
  if (!best) return 0;
  s.events.splice(s.events.indexOf(best), 1);
  return best.id;
}

/**
 * UnitAI::DoCast(spellId) (UAI l.175–260) of the image: the AI target's unit, or none. AITARGET_VICTIM: the victim; AITARGET_DEBUFF: the victim
 * when the DefaultTargetSelector (UnitAI.h l.53–100: within GetMaxRange(false) combat range, without the spell's aura) takes it and the spell
 * has no AURA_INTERRUPT_FLAG_NOT_VICTIM, else a random unit of its threat list (it has none).
 */
function doCastTarget(world: World, unit: Unit, spell: SpellInfo): Unit | null {
  const victim = victimOf(world, unit);
  const ai = aiSpellInfo(spell);
  if (ai.target === AITARGET.VICTIM) return victim;
  if (ai.target === AITARGET.DEBUFF) {
    const takes = (u: Unit | null): boolean => !!u && withinCombatRange(unit, u, spell.cast.range) && !u.auras.some((a) => a.spell === spell.id);
    return ((recordOf(spell.id)?.auraInterruptFlags ?? 0) & NOT_VICTIM) === 0 && takes(victim) ? victim : null;
  }
  throw new Error(`${unit.name}: DoCast of spell ${spell.id} at AI target ${ai.target} is not built`);
}

/**
 * CasterAI::JustEngagedWith (CAI l.126–146): the cast it starts (the picked spell's DoCast), each spell's event scheduled. The cast's time
 * (GetCurrentSpellCastTime) counts when the cast begins: the runner's checks (castable.ts canCast) at `at`.
 */
function justEngagedWith(world: World, unit: Unit, at: number): Intent | null {
  const s = stateOf(unit);
  if (s.spells.length === 0) return null;
  const pick = range(unitRng(world, unit), 0, s.spells.length - 1);
  let cast: Intent | null = null;
  s.spells.forEach((id, count) => {
    const spell = spellInfo(id);
    const ai = aiSpellInfo(spell);
    if (!ai.combat) throw new Error(`${unit.name}: an AICOND_AGGRO spell ${id} of a CasterAI (CAI l.134–135) is not built`);
    let cooldown = ai.realCooldown;
    if (count === pick) {
      const target = doCastTarget(world, unit, spell);
      const intent = target ? { spell: id, target: target.id } : null;
      if (intent && canCast(world, unit, intent, at) === null) { cast = intent; cooldown += spell.cast.castTime; }
    }
    schedule(s, id, cooldown);
  });
  return cast;
}

/**
 * Unit::Attack(victim, false) of the image (U l.7109–7268): the same victim is no new attack (false); else it becomes its victim and, not
 * controllable, it engages it (EngageWithTarget: SetInCombatWith, which a friendly unit refuses, CombatManager::CanBeginCombat). The first
 * combat makes it engaged: JustEngagedWith's cast is returned.
 */
function attack(world: World, unit: Unit, victim: Unit, at: number): { started: boolean; cast: Intent | null } {
  const s = stateOf(unit);
  if (!unit.alive || !victim.alive) return { started: false, cast: null };
  if (s.victim === victim.id) return { started: false, cast: null };
  s.victim = victim.id;
  unit.target = victim.id;
  let cast: Intent | null = null;
  if (hostile(world, victim) && world.combatStart !== null) {
    if (!s.refs.includes(victim.id)) s.refs.push(victim.id);
    if (!s.engaged) { s.engaged = true; cast = justEngagedWith(world, unit, at); }
  }
  return { started: true, cast };
}

/** CasterAI::AttackStart → AttackStartCaster (UAI l.35–39): Attack(victim, false), then MoveChase(victim, m_attackDist). */
function attackStart(world: World, unit: Unit, victim: Unit, at: number): Intent | null {
  const { started, cast } = attack(world, unit, victim, at);
  if (!started) return null;
  const s = stateOf(unit);
  s.chasePaused = false;
  chase(unit, victim, undefined, s.attackDist);
  if (cast && spellInfo(cast.spell).cast.castTime > 0) pauseChase(world, unit);
  return cast;
}

/** The chase's pause while the image casts (the file's head). */
function pauseChase(world: World, unit: Unit): void {
  if (unit.move.kind !== "chase") return;
  stopMoving(world, unit);
  stateOf(unit).chasePaused = true;
}

/**
 * The script's EnterEvadeMode (PM l.145–158): CombatStop(true) (the cast stopped, the victim dropped, the references ended) and, unless it
 * follows, MoveFollow(owner, PET_FOLLOW_DIST, its follow angle). A creature still holding it on its threat list outside a fight is not built.
 */
function enterEvadeMode(world: World, unit: Unit, owner: Unit, at: number): void {
  if (!unit.alive) return;
  const s = stateOf(unit);
  if (casterState(unit)?.casting) cancelCast(world, unit, at);
  s.victim = null; s.refs = []; s.chasePaused = false;
  unit.target = null;
  const holder = inWorld(world).find((c) => c.threat[unit.id] !== undefined);
  if (holder) throw new Error(`${unit.name}: CombatStop with ${holder.name}'s threat on it outside a fight is not built`);
  if (unit.move.kind !== "follow") follow(unit, owner, PET_FOLLOW_DIST, s.followAngle);
}

/** MySelectNextTarget (PM l.160–186): the owner's selection, attacked when he is in combat; without a fight and a victim, EnterEvadeMode. */
function mySelectNextTarget(world: World, unit: Unit, at: number): Intent | null {
  const owner = ownerOf(world, unit);
  if (!owner || owner.kind !== "player") return null;
  let cast: Intent | null = null;
  const selection = owner.target === null ? null : world.units[owner.target] ?? null;
  const ownerInCombat = world.combatStart !== null;
  if (selection && world.present.includes(selection.id) && ownerInCombat) cast = attackStart(world, unit, selection, at);
  if (!ownerInCombat && !victimOf(world, unit)) enterEvadeMode(world, unit, owner, at);
  return cast;
}

/** HasAuraWithMechanic(1 << MECHANIC_POLYMORPH) of the runner's auras (by their records: the spell's or an aura effect's mechanic). */
function holdsPolymorph(unit: Unit): boolean {
  return unit.auras.some((a) => {
    const r = recordOf(a.spell);
    return !!r && (r.mechanic === MECHANIC_POLYMORPH || r.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.mechanic === MECHANIC_POLYMORPH));
  });
}

/**
 * HasBreakableByDamageCrowdControlAura(me) (U l.957–978): an aura of MOD_CONFUSE, MOD_FEAR, MOD_STUN, MOD_ROOT or TRANSFORM whose
 * AuraInterruptFlags hold TAKE_DAMAGE (the image channels nothing to exclude). A runner aura by its record; a module's aura without a record
 * is none (mods.ts: none of the modelled crowd controls breaks on damage).
 */
function holdsBreakableCrowdControl(unit: Unit): boolean {
  return unit.auras.some((a) => {
    const r = recordOf(a.spell);
    return !!r && ((r.auraInterruptFlags ?? 0) & TAKE_DAMAGE) !== 0 && r.effects.some((e) => AURA_EFFECTS.has(e.effect) && BREAKABLE_CC_AURAS.has(e.aura));
  });
}

const script: GuardianScript = {
  name: "npc_pet_mage_mirror_image",
  melee: false,

  init(world, unit, owner, spell, at) {
    // CasterAI::InitializeAI (CAI l.109–119): m_attackDist.
    const spells = summonCreatureOf(NPC_MIRROR_IMAGE).spells.filter((id) => id !== 0);
    if (spells.join() !== [IMAGE_FROSTBOLT, IMAGE_FIRE_BLAST].join()) throw new Error(`${unit.name}: creature spells ${spells.join()} are not the script's`);
    let attackDist = 30;
    for (const id of spells) { const ai = aiSpellInfo(spellInfo(id)); if (ai.combat && attackDist > ai.maxRange) attackDist = ai.maxRange; }
    if (attackDist === 30) throw new Error(`${unit.name}: CasterAI's MELEE_RANGE chase (CAI l.117–118) is not built`);
    // The distance urand(1, 5) of the construction (PM l.66) and the angle by UNIT_CREATED_BY_SPELL (PM l.86–101).
    const rng = unitRng(world, unit);
    const dist = range(rng, 1, 5);
    const followAngle = spell.id === SUMMON_IMAGE_1 ? f(0.5 * Math.PI) : spell.id === SUMMON_IMAGE_2 ? f(Math.PI) : spell.id === SUMMON_IMAGE_3 ? f(1.5 * Math.PI) : 0;
    const s: ImageState = { delayUntil: at + DELAY_ATTACK, deathAt: at + DEATH_AT, spells, attackDist, engaged: false, victim: null, refs: [],
      clock: 0, events: [], seq: 0, last: at, followAngle, chasePaused: false };
    unit.ai.mirrorImage = s;
    if (owner.auras.some((a) => a.spell === EBON_GARGOYLE)) throw new Error(`${owner.name}: the Ebon Gargoyle's attack on the first Mirror Image (PM l.125–130) is not built`);
    // PM l.102–105: in combat a NearTeleportTo `dist` yd at the absolute angle; else MoveFollow (SummonGuardian's MoveFollow follows anyway).
    const ownerInCombat = world.combatStart !== null;
    if (ownerInCombat) unit.pos = { x: f(unit.pos.x + f(f(Math.cos(followAngle)) * dist)), y: f(unit.pos.y + f(f(Math.sin(followAngle)) * dist)) };
    // PM l.111–115: each unit whose threat list holds the owner adds his threat (ThreatReference::GetThreat) to the image, with the image's
    // modifiers (none) and redirects (none); the first such reference engages the image (JustEngagedWith with no victim: DoCast finds no
    // target, the events are scheduled). In unit id order [I: an unordered map].
    for (const c of inWorld(world)) {
      if (!c.alive || c.threat[owner.id] === undefined) continue;
      addThreat(c, unit, threatValue(c, owner.id), { world });
      if (!s.engaged) {
        s.engaged = true;
        if (justEngagedWith(world, unit, at) !== null) throw new Error(`${unit.name}: a cast at its engagement without a victim`);
      }
    }
    return { followAngle, inCombat: inCombat(world, unit) };
  },

  decide(world, unit, at) {
    const s = stateOf(unit);
    // The DeathEvent (PM l.141): Kill(me, me) at 29.5 s; m_Events run before the AI (Unit::Update).
    if (at >= s.deathAt) { kill(world, unit, unit); return null; }
    const diff = at - s.last;
    s.last = at;
    if (at < s.delayUntil) return null;
    s.clock += diff;
    const state = casterState(unit);
    if (!state) return null;
    // A chase paused for a cast is taken up once the cast is over (the generator's next update).
    if (s.chasePaused && !state.casting) {
      s.chasePaused = false;
      const v = victimOf(world, unit);
      if (v) chase(unit, v, undefined, s.attackDist);
    }
    const victim = victimOf(world, unit);
    if (!inCombat(world, unit) || !victim) return mySelectNextTarget(world, unit, at);
    // The 1 s CanSeeOrDetect throttle (PM l.207–217): every unit of the world is seen [I]; a dead victim is none (victimOf).
    // While it casts, update below (the runner asks no decider then).
    if (state.casting) return null;
    if (holdsBreakableCrowdControl(victim)) return null;
    const id = executeEvent(s);
    if (!id) return null;
    s.events = s.events.filter((e) => e.id !== id);
    schedule(s, id, id === IMAGE_FIRE_BLAST ? RESCHEDULE_FIRE_BLAST : RESCHEDULE_OTHER);
    if (spellInfo(id).cast.castTime > 0 && canCast(world, unit, { spell: id, target: victim.id }, at) === null) pauseChase(world, unit);
    return { spell: id, target: victim.id };
  },

  update(world, unit, at) {
    const s = stateOf(unit);
    // The DeathEvent (PM l.141), a BasicEvent of m_Events (Unit::Update, before the AI): it fires while the image casts too.
    if (at >= s.deathAt) { kill(world, unit, unit); return; }
    if (at < s.delayUntil) return;
    const state = casterState(unit);
    if (!state?.casting) return;
    const lost = s.victim !== null;
    const victim = victimOf(world, unit);
    if (!inCombat(world, unit) || (!victim && !lost)) return;
    // A dead victim while it casts (PM l.219–224): MySelectNextTarget, then InterruptNonMeleeSpells(false) (its engagement is over: no opener).
    if (!victim) {
      if (mySelectNextTarget(world, unit, at) !== null) throw new Error(`${unit.name}: an opener at a new victim while casting`);
      if (casterState(unit)?.casting) cancelCast(world, unit, at);
      return;
    }
    // While casting (PM l.229–236): a Frostbolt at a polymorphed victim is interrupted (InterruptNonMeleeSpells(false)); then UpdateAI returns.
    if (state.casting.spell === IMAGE_FROSTBOLT && holdsPolymorph(victim)) cancelCast(world, unit, at);
  },

  ownerAttacked(world, unit, target, at) {
    // CreatureAI::OnOwnerCombatInteraction (CRA l.196–207): a live victim keeps it; REACT_DEFENSIVE is not passive; CanStartAttack(target,
    // true) (Creature.cpp l.1921–1960, forced: CanCreatureAttack and the line of sight) as the pets' (petAI.ts canCreatureAttack).
    if (!unit.alive || victimOf(world, unit)) return;
    if (!hostile(world, target)) return;
    const cast = attackStart(world, unit, target, at);
    if (cast) casterState(unit)!.requests.push({ kind: "cast", intent: cast, at, origin: "bot", first: true });
  },
};

guardianScripts[NPC_MIRROR_IMAGE] = script;
