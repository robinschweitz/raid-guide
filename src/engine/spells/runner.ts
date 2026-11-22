// The spell runner (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md): a player's
// casts as AzerothCore runs them, with exact millisecond times inside the engine's 50 ms step. A unit
// casts once enableCaster has given it the state; what it casts comes from the decider (S1c: the
// rotation's decide()), asked at the exact moment the caster is free again. This models a player without
// latency. The stream's events keep the step's time stamp (emit); the times inside are exact.
//
// AzerothCore's order (S = Spells/Spell.cpp):
// - Spell::prepare (S l.3564–3826): the cost is taken now and kept (m_powerCost, S l.3659); the checks
//   (CheckCast strict: target, cooldown, GCD S l.5924, range, power); no cast time while moving
//   (S l.3707–3716); an instant casts at once (S l.3819); then the GCD (S l.3821).
// - Spell::_cast at the cast's end (S l.3931–4237): CheckCast again for a spell with a cast time (S l.3990,
//   range with its tolerance S l.7377–7379, power); the targets with the hit roll and the travel time
//   (SelectSpellTargets, AddUnitTarget S l.2460–2478); the power (TakePower S l.5504–5570); the cooldown
//   (SendSpellCooldown); the launch phase (HandleLaunchPhase S l.8617–8770: per school-damage effect its
//   value, damage done and damage taken, EffectSchoolDMG SpellEffects.cpp l.676–687; then one crit roll
//   per target).
// - Spell::DoAllEffectOnTarget at the arrival (S l.2623–2960): a target that died in flight takes nothing
//   (S l.2663); the aura effects first (DoSpellHitOnUnit S l.3091–3340), then the damage: crit bonus,
//   resist (CalculateSpellDamageTaken U l.1511–1653), dealt, threat.
//
// Order within one millisecond, our own deterministic choice: DoT ticks first, then cast ends, missiles,
// decisions; within a kind by unit id, then by the unit's own order (its auras as held, its missiles as
// launched). Ticks first, so that a reapply landing on a tick's millisecond does not swallow that tick.
// AzerothCore differs within one update: Map::Update runs the players before the creatures (Map.cpp
// l.441–457) and a unit's spell events before its aura updates (U l.517), so a missile landing in the
// same update as a tick can reset the DoT's timer before the tick.

import type { Aura, Unit, World } from "../types.ts";
import { emit, inWorld, type System } from "../world.ts";
import { unitRng, type Rng } from "../rng.ts";
import { addThreat, dealDamage } from "../combat.ts";
import { isAttackable, unitDef } from "../units.ts";
import { ATTR, EFFECT, hasAttr, spellInfo, type SpellInfo } from "./data.ts";
import { KITS } from "../character/specs.ts";
import { applyModF, auraEffectsOf, AURA, isAffected, OP } from "./mods.ts";
import { critChance, critDoneChance, missChance, rollChance, rollMiss, rollResist } from "./rolls.ts";
import { castTimeOf, cooldownOf, critDamage, damageDone, damageTaken, effectValue, gcdOf, powerCostOf, threatOf } from "./damage.ts";

const f = Math.fround;

/** What the caster wants to cast next. */
export interface Intent { spell: number; target: number }
/** The caster's choice at time `at`, or null to wait (asked again next step). Pure in S1c. */
export type Decider = (world: World, unit: Unit, at: number) => Intent | null;

/** A spell on its way: the launch's rolls and its damage after done and taken (S l.8696–8770). */
interface Missile { spell: number; target: number; launched: number; lands: number; miss: boolean; damage: number; crit: boolean }
export interface CasterState {
  /** The GCD's end by StartRecoveryCategory (GlobalCooldownMgr, CharmInfo.cpp l.397–427). */
  gcd: Record<number, number>;
  /** The cooldowns' ends by spell. */
  cooldowns: Record<number, number>;
  /** The cast under way: its spell, target, start and end (exact ms), and the cost taken at its start. */
  casting: { spell: number; target: number; started: number; ends: number; cost: number } | null;
  /** When to ask the decider next (exact ms). */
  readyAt: number;
  missiles: Missile[];
  /** The last mana spend (the five-second rule, exact ms); the last regeneration and its fraction. */
  lastSpend: number;
  regenAt: number;
  regenFraction: number;
  /** Every launch and landing, for tests and the meter (S1d). */
  log: { spell: number; launched: number; landed: number; miss: boolean }[];
}

/** The runner's state of a unit, if it is enabled. */
export const casterState = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;

/**
 * Gives a player the runner's state and its mana (the sheet's), so it casts from `at` on. Its kit (KITS by
 * class and role) is checked here: a kit spell with an effect the runner does not build is an error now,
 * not at its first cast.
 */
export function enableCaster(unit: Unit, at = 0): void {
  if (!unit.sheet) throw new Error(`${unit.name} has no sheet; the runner needs one`);
  const kit = KITS[`${unit.cls}:${unit.role}`];
  if (!kit) throw new Error(`${unit.name} (${unit.cls}:${unit.role}) has no kit in src/engine/character/specs.ts KITS; the runner cannot cast for it`);
  for (const id of kit) checkEffects(spellInfo(id));
  unit.maxPower = unit.sheet.maxMana;
  unit.power = unit.sheet.maxMana;
  const state: CasterState = { gcd: {}, cooldowns: {}, casting: null, readyAt: at, missiles: [], lastSpend: -1e9, regenAt: at, regenFraction: 0, log: [] };
  unit.ai.caster = state;
}

/** Unit::isMoving: a point move, or a chase under way. */
const isMoving = (unit: Unit): boolean => unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);

/** The squared distance as AzerothCore's floats hold it (Position::GetExactDistSq); the plane without heights. */
function distSq(a: Unit, b: Unit): number {
  const dx = f(f(a.pos.x) - f(b.pos.x)), dy = f(f(a.pos.y) - f(b.pos.y));
  const dz = a.z === undefined || b.z === undefined ? 0 : f(f(a.z) - f(b.z));
  return f(f(f(dx * dx) + f(dy * dy)) + f(dz * dz));
}

/**
 * Spell::CheckRange (S l.7347–7404): the RANGE spell mod on the maximum (a float), after the cast bar 10 %
 * more but at most 3 yd (not strict, S l.7377–7379), then Unit::IsWithinCombatRange (U l.774–787):
 * distance² < (range + both combat reaches)². Not built: minimum ranges (no kit spell has one), facing.
 */
function inRange(caster: Unit, target: Unit, spell: SpellInfo, strict: boolean): boolean {
  let max = applyModF(caster, spell, OP.RANGE, spell.cast.range);
  if (!strict) max = f(max + Math.min(3, f(max * f(0.1))));
  const reach = f(max + f(f(caster.combatReach) + f(target.combatReach)));
  return distSq(caster, target) < f(reach * reach);
}

/**
 * The travel time (S l.2464–2478): WorldObject::GetDistance to the target's position, its exact distance
 * less the caster's object size, at least 0 (O l.1316–1320), at least 5 yd; floor(dist / speed × 1000).
 */
function travelTime(caster: Unit, target: Unit, spell: SpellInfo): number {
  if (!(spell.cast.speed > 0) || caster === target) return 0;
  let distance = f(f(Math.sqrt(distSq(caster, target))) - f(caster.combatReach));
  if (!(distance > 0)) distance = 0;
  if (distance < 5) distance = 5;
  return Math.floor(f(f(distance / f(spell.cast.speed)) * 1000));
}

/** The effects the runner builds; anything else is an error (enableCaster checks the kit, startCast each cast). */
function checkEffects(spell: SpellInfo): void {
  for (const e of spell.effects) {
    if (e.effect === EFFECT.SCHOOL_DAMAGE) continue;
    if (e.effect === EFFECT.APPLY_AURA && (e.aura === AURA.PERIODIC_DAMAGE || e.aura === AURA.DUMMY)) continue;
    throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} aura ${e.aura} is not built in the runner`);
  }
}

/** Spell::prepare's checks and start (S l.3564–3826); false when the cast cannot begin. */
function startCast(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  const target = world.units[intent.target];
  if (!caster.alive || !target?.alive) return false;
  // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
  if (!unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
  if (!isAttackable(world, target)) return false;
  if ((state.cooldowns[spell.id] ?? 0) > at || (state.gcd[spell.cast.gcdCategory] ?? 0) > at) return false;
  if (!inRange(caster, target, spell, true)) return false;
  const cost = powerCostOf(caster, spell);
  if ((caster.power ?? 0) < cost) return false;
  const time = castTimeOf(caster, spell);
  // Every kit spell with a cast time has SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3707).
  if (time > 0 && isMoving(caster)) return false;
  if (time > 0) {
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + time, cost };
    caster.cast = { spell: spell.id, until: at + time, target: target.id, started: at };
    emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: time });
  } else launch(world, caster, state, spell, target, at, cost);
  // TriggerGlobalCooldown (S l.3821, l.9264–9305).
  const gcd = gcdOf(caster, spell);
  if (gcd) state.gcd[spell.cast.gcdCategory] = at + gcd;
  state.readyAt = time > 0 ? at + time : Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}

/** Spell::_cast from the targets on (S l.4012–4130): the hit roll and travel, the cost, the cooldown, the launch phase. */
function launch(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number, cost: number): void {
  const rng = unitRng(world, caster);
  // AddUnitTarget (S l.2460–2478).
  const miss = rollMiss(rng, missChance(caster, target, spell));
  const lands = at + travelTime(caster, target, spell);
  // TakePower: a mana spell costs in full, hit or miss (S l.5519–5532, l.5560–5569).
  caster.power = (caster.power ?? 0) - cost;
  if (cost > 0) state.lastSpend = at;
  const cooldown = cooldownOf(caster, spell);
  if (cooldown) state.cooldowns[spell.id] = at + cooldown;
  emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
  // HandleLaunchPhase on a hit target (S l.8696–8706): each school-damage effect's value, done and taken,
  // summed (S l.8740), then the crit roll (S l.8755–8760).
  let damage = 0, crit = false;
  if (!miss) {
    for (const e of spell.effects) {
      if (e.effect !== EFFECT.SCHOOL_DAMAGE || !target.alive) continue;
      const done = damageDone(caster, target, spell, e.i, Math.max(0, effectValue(caster, spell, e, rng)), "direct");
      damage += damageTaken(caster, target, spell, done, "direct");
    }
    crit = rollChance(rng, critChance(caster, target, spell));
  }
  state.missiles.push({ spell: spell.id, target: target.id, launched: at, lands, miss, damage, crit });
}

/** Spell::DoAllEffectOnTarget for one missile (S l.2623–2960). */
function land(world: World, caster: Unit, state: CasterState, missile: Missile): void {
  const spell = spellInfo(missile.spell);
  const target = world.units[missile.target]!;
  state.log.push({ spell: spell.id, launched: missile.launched, landed: missile.lands, miss: missile.miss });
  if (!target.alive) return; // S l.2663
  if (missile.miss) { emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id }); return; }
  const rng = unitRng(world, caster);
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA)) applyAura(world, caster, target, spell, missile.lands, rng);
  if (missile.damage > 0) {
    const damage = missile.crit ? critDamage(caster, target, spell, missile.damage) : missile.damage;
    const resisted = rollResist(rng, damage, caster.level, target.level, 0);
    strike(world, caster, target, spell, damage - resisted, { ...(missile.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) });
  }
}

/** The damage dealt (Unit::DealDamage) and its threat (TM l.716–768); nothing for no damage. */
function strike(world: World, caster: Unit, target: Unit, spell: SpellInfo, damage: number, extra: { crit?: true; resisted?: number; tick?: true }): void {
  if (damage <= 0) return;
  // dealDamage applies takenModifier (defensives, sheet.physicalTaken) on top of damageTaken: 1 for a boss,
  // but a player target (S2 on) would count its taken modifiers twice and needs one path.
  dealDamage(world, caster, target, spell.id, damage, extra);
  if (isAttackable(world, target)) addThreat(target, caster, threatOf(caster, spell, damage));
}

/** AuraType SPELL_AURA_PERIODIC_HASTE (SpellAuraDefines.h l.379). */
const PERIODIC_HASTE = 316;
/** AttributesEx1 SPELL_ATTR1_AURA_UNIQUE, AttributesEx5 SPELL_ATTR5_EXTRA_INITIAL_PERIOD (SharedDefines.h l.418, l.564). */
const AURA_UNIQUE = { ex: 1, bit: 0x00000800 }, EXTRA_INITIAL_PERIOD = { ex: 5, bit: 0x00000200 };

/**
 * The spell's aura on the target (DoSpellHitOnUnit S l.3191–3332, Aura::TryRefreshStackOrCreate SA l.270–293,
 * Unit::_TryStackingOrRefreshingExistingAura U l.4418–4472):
 * - its duration: CalcMaxDuration with the DURATION spell mod (int32);
 * - a periodic-damage effect: the amplitude (≤ 0 is 1000) with the ACTIVATION_TIME spell mod (SAE l.599–650),
 *   the amount after damage done as DOT (CalculateAmount SAE l.452–582), the crit chance (done only, with an
 *   ABILITY_PERIODIC_CRIT aura for the spell, SAE l.584–596 and l.1060–1075); the first tick one amplitude on.
 * - A reapply of an aura that does not stack (StackAmount < 2) passes periodicReset (S l.3251): the
 *   amount is computed again (Aura::SetStackAmount SA l.1048–1078), the duration starts again and so does
 *   the tick timer (RefreshTimers SA l.962–982 → CalculatePeriodic with create = true, SAE l.659–664).
 * - The Glyph of Fireball (Aura::HandleAuraSpecificMods SA l.1446–1451): Fireball's aura on a target of a
 *   caster with aura 56368 gets duration 0, so it goes at once and never ticks.
 * Not built (an error): stacking auras, AURA_UNIQUE, EXTRA_INITIAL_PERIOD, haste on periodics (attribute or
 * PERIODIC_HASTE), two periodic effects in one spell. Left out: diminishing returns and the target's duration
 * mods (Unit::ModSpellDuration), which a boss does not have against these spells.
 */
function applyAura(world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng): void {
  const casterAuras = auraEffectsOf(caster);
  if (spell.cast.stackAmount >= 2) throw new Error(`spell ${spell.id}: stacking auras are not built in the runner`);
  if (hasAttr(spell, AURA_UNIQUE) || hasAttr(spell, EXTRA_INITIAL_PERIOD)) throw new Error(`spell ${spell.id}: AURA_UNIQUE and EXTRA_INITIAL_PERIOD are not built in the runner`);
  if (hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) || casterAuras.some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask)))
    throw new Error(`spell ${spell.id}: haste on periodic effects is not built in the runner`);
  const periodic = spell.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && e.aura === AURA.PERIODIC_DAMAGE);
  if (periodic.length > 1) throw new Error(`spell ${spell.id}: two periodic-damage effects are not built in the runner`);

  let duration = spell.cast.duration === -1 ? Infinity : Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration));
  if (spell.family === 3 && spell.familyFlags[0] & 0x00000001 && spell.familyFlags[2] & 0x00000008 && casterAuras.some((x) => x.spell === 56368)) duration = 0;

  let index = target.auras.findIndex((a) => a.spell === spell.id && a.source === caster.id);
  // An aura that ran out at or before this millisecond is gone in AzerothCore (expireAuras removes it at the
  // step's end): this one is a new aura.
  if (index >= 0 && target.auras[index]!.until <= at) {
    target.auras.splice(index, 1);
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: false, source: caster.id });
    index = -1;
  }
  const held: Aura = index >= 0 ? target.auras[index]! : { spell: spell.id, until: at + duration, source: caster.id };
  held.until = at + duration;
  const e = periodic[0];
  if (e) {
    const every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e.amplitude > 0 ? e.amplitude : 1000));
    if (!(every > 0)) throw new Error(`spell ${spell.id}: its periodic interval after spell mods is ${every} ms; the runner needs one above 0`);
    const amount = damageDone(caster, target, spell, e.i, effectValue(caster, spell, e, rng), "dot");
    const crit = casterAuras.some((x) => x.aura === AURA.ABILITY_PERIODIC_CRIT && isAffected(spell, x.family, x.classMask)) ? critDoneChance(caster, spell) : 0;
    held.periodic = { amount, every, next: at + every, effect: e.i, crit };
  }
  if (index < 0) {
    target.auras.push(held);
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id });
  }
}

/**
 * A DoT's tick (AuraEffect::HandlePeriodicDamageAurasTick SAE l.6307–6440): the amount, damage taken (DOT),
 * a crit by the chance kept at apply (SpellCriticalDamageBonus), the resist, damage and threat. The
 * caster's death does not stop it (Unit::RemoveAllAurasOnDeath U l.5423–5444 removes the dead unit's own).
 */
function tick(world: World, caster: Unit, holder: Unit, held: Aura): void {
  const spell = spellInfo(held.spell);
  const p = held.periodic!;
  const rng = unitRng(world, caster);
  let damage = damageTaken(caster, holder, spell, Math.max(0, p.amount), "dot");
  const crit = rollChance(rng, p.crit);
  if (crit) damage = critDamage(caster, holder, spell, damage);
  // A tick of nothing (an amount of 0) deals nothing and sends no event.
  if (damage <= 0) return;
  const resisted = rollResist(rng, damage, caster.level, holder.level, 0);
  strike(world, caster, holder, spell, damage - resisted, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) });
}

/** RATE_POWER_MANA (worldserver.conf Rate.Mana), 1 by default. */
const MANA_RATE = 1;

/**
 * Mana regeneration at every update (Player::RegenerateAll P l.1803–1852, called each Player::Update with
 * the time since the last, PlayerUpdates.cpp l.312–316; Player::Regenerate P l.1886–2026). Not every 2 s:
 * the 2,000 ms counter (P l.1835) gates health, rage and runic power only. Mana adds
 * UNIT_FIELD_POWER_REGEN_(INTERRUPTED_)FLAT_MODIFIER (per second, StatSystem.cpp l.939–971: the sheet's
 * mp5Casting and mp5Resting over 5) × the rate × 0.001 × the elapsed ms (P l.1920–1930), the casting one
 * while IsUnderLastManaUseEffect: less than 5,000 ms since the last spend (U l.13330–13333). The fraction
 * carries over; nothing at full mana, and a fill to the top drops the fraction (P l.1985–2020).
 */
function regenerate(caster: Unit, state: CasterState, now: number): void {
  const elapsed = now - state.regenAt;
  state.regenAt = now;
  const max = caster.maxPower ?? 0, current = caster.power ?? 0;
  if (!max || current >= max) return;
  const sheet = caster.sheet!;
  const perSecond = f((now - state.lastSpend < 5000 ? sheet.mp5Casting : sheet.mp5Resting) / 5);
  let add = f(f(f(perSecond * MANA_RATE) * f(0.001)) * elapsed);
  if (!(add > 0)) return;
  add = f(add + state.regenFraction);
  const whole = Math.trunc(add);
  if (current + whole >= max) { caster.power = max; state.regenFraction = 0; }
  else { caster.power = current + whole; state.regenFraction = f(add - whole); }
}

/** Kinds of due work, in their order within one millisecond (see the head of the file). */
const TICK = 0, CAST_END = 1, MISSILE = 2, DECISION = 3;
/** More decisions than this for one unit at one millisecond means a decider that never waits. */
const MAX_DECISIONS_AT_ONCE = 16;

/** The runner as a system: everything due up to world.time, in time order, at its exact ms; then mana. */
export function spellRunner(decide: Decider): System {
  return (world) => {
    // A cast stops when its caster moves or dies (Spell::cancel S l.3829–3911, no cost); moving takes back
    // the GCD (CancelGlobalCooldown S l.3843, l.9313–9331). The movement is seen in this step, so it
    // counts from the step's start: no cast under way then reaches its end.
    const since = world.time - world.step;
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      const casting = state?.casting;
      if (!state || !casting || (unit.alive && !isMoving(unit))) continue;
      state.casting = null;
      if (unit.alive) {
        unit.cast = null;
        const spell = spellInfo(casting.spell);
        if (spell.cast.gcd && (state.gcd[spell.cast.gcdCategory] ?? 0) > since) state.gcd[spell.cast.gcdCategory] = since;
        state.readyAt = since;
      }
    }

    let decisions = 0, decided = -1, decidedAt = -1;
    for (;;) {
      let best: { at: number; kind: number; unit: number; seq: number; run: () => void } | null = null;
      const offer = (at: number, kind: number, unit: number, seq: number, run: () => void): void => {
        if (at > world.time) return;
        if (best) {
          // Keep the earlier: by time, then kind, then unit id, then the unit's own order.
          if (best.at !== at) { if (best.at < at) return; }
          else if (best.kind !== kind) { if (best.kind < kind) return; }
          else if (best.unit !== unit) { if (best.unit < unit) return; }
          else if (best.seq <= seq) return;
        }
        best = { at, kind, unit, seq, run };
      };
      for (const unit of inWorld(world)) {
        if (unit.alive) unit.auras.forEach((held, seq) => {
          const p = held.periodic;
          if (p && !(p.every > 0)) throw new Error(`aura ${held.spell} on ${unit.name}: a periodic interval of ${p.every} ms would tick without end`);
          if (p && p.next <= held.until) offer(p.next, TICK, unit.id, seq, () => { p.next += p.every; tick(world, world.units[held.source]!, unit, held); });
        });
        const state = casterState(unit);
        if (!state) continue;
        const casting = state.casting;
        if (casting) offer(casting.ends, CAST_END, unit.id, 0, () => {
          state.casting = null;
          unit.cast = null;
          const spell = spellInfo(casting.spell);
          const target = world.units[casting.target];
          // CheckCast at the cast's end (S l.3990–4000): the target, the range with its tolerance, the power.
          if (target?.alive && isAttackable(world, target) && inRange(unit, target, spell, false) && (unit.power ?? 0) >= casting.cost)
            launch(world, unit, state, spell, target, casting.ends, casting.cost);
          state.readyAt = Math.max(casting.ends, state.gcd[spell.cast.gcdCategory] ?? 0);
        });
        state.missiles.forEach((missile, seq) => offer(missile.lands, MISSILE, unit.id, seq, () => { state.missiles.splice(seq, 1); land(world, unit, state, missile); }));
        if (!casting && unit.alive) offer(state.readyAt, DECISION, unit.id, 0, () => {
          const at = state.readyAt;
          if (decided === unit.id && decidedAt === at) { if (++decisions > MAX_DECISIONS_AT_ONCE) throw new Error(`${unit.name}'s decider casts without end at ${at} ms`); }
          else { decided = unit.id; decidedAt = at; decisions = 1; }
          const intent = decide(world, unit, at);
          // Waiting, or a cast that cannot begin: asked again at the next step's time.
          if (!intent || !startCast(world, unit, state, intent, at)) state.readyAt = world.time + world.step;
        });
      }
      if (!best) break;
      (best as { run: () => void }).run();
    }

    // Regeneration counts time alive only (PlayerUpdates.cpp l.312–316): a dead caster's clock follows the
    // world, so it gains nothing for the time it lay dead.
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      if (!state) continue;
      if (unit.alive) regenerate(unit, state, world.time);
      else state.regenAt = world.time;
    }
  };
}
