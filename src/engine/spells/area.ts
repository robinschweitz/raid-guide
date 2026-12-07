// The persistent area aura (stage S2a2): a DynamicObject's aura at a ground point (Spell::EffectPersistentAA SE l.1937–1971):
// - its target map every 500 ms (Aura::UpdateTargetMap SA l.596–760, UPDATE_TARGET_MAP_INTERVAL SA l.45, DynObjAura::
//   FillTargetMap SA l.3013–3071 with AnyAoETargetUnitInObjectRangeCheck GN l.1102–1142);
// - its periodic effect's ticks on every application (AuraEffect::Update SAE l.926–954), within Aura::UpdateOwner's order
//   (SA l.809–842: the duration, the target map, the effects);
// - its end with its duration (DynamicObject::Update l.134–160).
// The caster's death does not remove it: Unit::setDeathState (U l.11182–11206) has no RemoveAllDynObjects, which only
// RemoveFromWorld (U l.12242), a teleport (P l.1595) and a cancelled channel (S l.3890) call. A dead caster's area keeps
// ticking: its trigger may be cast while dead (Death and Decay's 52212 has SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD).
// A unit in the area holds no aura entry, only the area's list (its SMSG_AURA_UPDATE is the aura event on and off); a unit
// that dies loses its application at once (RemoveAllAurasOnDeath U l.5427–5434: m_appliedAuras), through combat.ts kill.
// The area lives in its caster's state (state.ts areas), plain data.

import type { Unit, World } from "../types.ts";
import type { Point } from "../geometry.ts";
import { emit, inWorld } from "../world.ts";
import { isEnemyOf } from "./friendly.ts";
import { hasAttr, scriptNamesOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, isAffected, OP, type CastContext } from "./mods.ts";
import { calcValue } from "./damage.ts";
import { auraDurations, PERIODIC_HASTE } from "./auras.ts";
import { auraScripts, castHooks, inScript } from "./hooks.ts";
import { unitRng } from "../rng.ts";
import { casterState, type CasterState } from "./state.ts";

const f = Math.fround;
/** UPDATE_TARGET_MAP_INTERVAL (SA l.45); SPELL_AURA_PERIODIC_DUMMY 226 (SAD). */
const MAP_INTERVAL = 500, PERIODIC_DUMMY = 226, PERIODIC_DAMAGE = 3, DUMMY = 4;
/** AttributesEx5 SPELL_ATTR5_EXTRA_INITIAL_PERIOD (SharedDefines.h l.564): Death and Decay 49938 has it (Ex5 0x200, read 23 Nov 2026). */
const EXTRA_INITIAL_PERIOD = { ex: 5, bit: 0x00000200 }, HASTE_AFFECTS_PERIODIC = { ex: 5, bit: 0x00002000 };

/**
 * A persistent area aura: its spell, caster, point (its height as castable.ts planCast gave it) and radius (DynamicObject::GetRadius), its start and end (the aura's
 * duration); its periodic effect's index, amplitude, next tick, ticks done and total ticks (GetTotalTicks), and amount
 * (AuraEffect::GetAmount); the units it is applied on, in their order; its next target map update.
 */
export interface AreaAura {
  spell: number; caster: number; pos: Point; radius: number; since: number; until: number;
  effect: number; every: number; next: number; tick: number; total: number; amount: number;
  targets: number[]; mapAt: number;
}

/**
 * What the runner does not build for a persistent area aura: an aura type other than PERIODIC_DUMMY (with a script's OnEffectPeriodic) and
 * PERIODIC_DAMAGE (Consecration 48819, S6a Task 7: HandlePeriodicDamageAurasTick, cast.ts areaDamageTick; a script on it is not built).
 */
export function checkAreaBuilt(spell: SpellInfo, e: EffectData): void {
  if (e.aura === PERIODIC_DAMAGE) {
    if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a persistent area's PERIODIC_DAMAGE is not built`);
  } else if (e.aura === DUMMY) {
    // A DUMMY area without a script (S8a2 Task 13: Volley 58434's dynamic object): its target map and its units' aura events, no tick (DUMMY is
    // not periodic) and no effect (HandleAuraDummy SAE l.5192–5420 has no case for it).
    if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a persistent area's DUMMY is not built`);
  } else {
    if (e.aura !== PERIODIC_DUMMY) throw new Error(`spell ${spell.id}: a persistent area aura of type ${e.aura} is not built`);
    if (!scriptNamesOf(spell.id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i])) throw new Error(`spell ${spell.id}: a persistent area aura's PERIODIC_DUMMY without a script's OnEffectPeriodic is not built`);
  }
  if (spell.effects.filter((x) => x.effect === e.effect).length !== 1) throw new Error(`spell ${spell.id}: a persistent area aura with more than one effect is not built`);
  // SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC hastes a periodic amplitude (SAE l.648–651); a DUMMY area has none, and the dynamic object's aura
  // takes CalcMaxDuration unhasted (Aura::Aura SA l.370–371): built for DUMMY only (Volley 58434).
  if (hasAttr(spell, HASTE_AFFECTS_PERIODIC) && e.aura !== DUMMY) throw new Error(`spell ${spell.id}: a persistent area aura with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC is not built`);
}

/**
 * Spell::EffectPersistentAA at HANDLE_HIT: the dynamic object at `dest` with CalcRadius (SPELLMOD_RADIUS, SI l.554–571); the
 * aura (Aura::TryCreate) with CalcMaxDuration (SPELLMOD_DURATION, auras.ts auraDurations); its effect's amount
 * (AuraEffect::CalculateAmount SAE l.452–582: CalcValue with the caster's spell mods; the periodic bonuses are a unit aura's
 * only, l.556–566); its amplitude (CalculatePeriodic SAE l.598–650: SPELLMOD_ACTIVATION_TIME; PERIODIC_HASTE is not built).
 * The periodic timer (SAE l.662–685): one amplitude on, or 0 with SPELL_ATTR5_EXTRA_INITIAL_PERIOD, which ticks at the
 * aura's first update and adds a tick to GetTotalTicks (SAE l.7094–7108). The runner runs that first update at the
 * creation's ms (the runner's exact-ms rule: AzerothCore's comes at the dynamic object's next map update). The targets now
 * (_RegisterForTargets, _ApplyEffectForTargets SA l.122, l.786), the next map update 500 ms on.
 */
export function createArea(world: World, caster: Unit, state: CasterState, spell: SpellInfo, e: EffectData, dest: Point, at: number, ctx: CastContext): void {
  checkAreaBuilt(spell, e);
  if (auraEffectsOf(caster).some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask))) throw new Error(`spell ${spell.id}: the PERIODIC_HASTE aura (SAE l.645–650) is not built for a persistent area aura`);
  const radius = applyModF(caster, spell, OP.RADIUS, f(e.radius), ctx);
  // Aura::CalcMaxDuration (SA l.895–915: the duration with SPELLMOD_DURATION); a unit aura's haste (S l.3307–3309) is not the dynamic object's.
  const max = e.aura === DUMMY ? Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx)) : auraDurations(caster, spell, ctx).max;
  if (!Number.isFinite(max) || max <= 0) throw new Error(`spell ${spell.id}: a persistent area aura of duration ${max} is not built`);
  const every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e.amplitude > 0 ? e.amplitude : 1000, ctx));
  if (!(every > 0)) throw new Error(`spell ${spell.id}: a persistent area aura with an amplitude of ${every} ms is not built`);
  const amount = calcValue(caster, spell, e.i, unitRng(world, caster), ctx);
  const initial = hasAttr(spell, EXTRA_INITIAL_PERIOD);
  // A DUMMY area has no periodic timer (AuraEffect::CalculatePeriodic SAE l.598–650 sets none for a non-periodic aura type): no tick.
  const total = e.aura === DUMMY ? 0 : Math.trunc(max / every) + (initial ? 1 : 0);
  const area: AreaAura = { spell: spell.id, caster: caster.id, pos: { ...dest }, radius, since: at, until: at + max, effect: e.i, every,
    next: initial ? at : at + every, tick: 0, total, amount, targets: [], mapAt: at + MAP_INTERVAL };
  state.areas.push(area);
  updateTargets(world, caster, area, at, false);
}

/**
 * AnyAoETargetUnitInObjectRangeCheck (GN l.1102–1142) from the dynamic object: a unit the caster may attack
 * (_IsValidAttackTarget with the dynamic object: here a living unit the raid fights, isAttackable, never the caster), within
 * IsWithinDistInMap(u, radius, is3D, incOwnRadius false, incTargetRadius true) (O l.1261–1293, l.1386–1389): the exact
 * distance² in 3D (is3D true: _IsWithinDist l.1283–1290, dx² + dy² then + dz²) below (radius + the unit's object size, its
 * combat reach)², strictly. The dynamic object's own size is not added. Not modelled: totems and creatures avoiding AoE
 * (GN l.1119–1129; none here), line of sight (SA l.3058–3062; no arena here has walls), immunities and flight
 * (SA l.680–695). Sorted by unit id (our own deterministic choice; AzerothCore's is the grid's std::map order).
 */
function inArea(world: World, caster: Unit, area: AreaAura): Unit[] {
  return inWorld(world).filter((u) => {
    // isEnemyOf: a charmed player is an enemy (charmed runners Task 5)
    if (u === caster || !u.alive || !isEnemyOf(world, caster, u)) return false;
    const max = f(area.radius + f(u.combatReach));
    return pointDistSq(area.pos, u.pos, u.z, `area ${area.spell} and ${u.name}`) < f(max * max);
  });
}

/**
 * Position::GetExactDistSq from a point to a unit's position as AzerothCore's floats hold it (dx² + dy², then + dz²,
 * O l.1283–1290): in 3D when both have a height (a room with a floor), in the plane when neither has (a flat room, where
 * nothing has a height). One with a height and one without (a flier in a flat room) has no 3D distance here: an error.
 */
export function pointDistSq(point: Point, pos: { x: number; y: number }, z: number | undefined, what: string): number {
  if ((point.z === undefined) !== (z === undefined)) throw new Error(`${what}: one has a height and the other not; their 3D distance is not built`);
  const dx = f(f(point.x) - f(pos.x)), dy = f(f(point.y) - f(pos.y));
  const flat = f(f(dx * dx) + f(dy * dy));
  if (point.z === undefined || z === undefined) return flat;
  const dz = f(f(point.z) - f(z));
  return f(flat + f(dz * dz));
}

/**
 * Aura::UpdateTargetMap: units that left go (their aura off), units that came are applied (on); the next update 500 ms on.
 * `scheduled`: the update of the map timer (UpdateOwner), not the creation's.
 */
export function updateTargets(world: World, caster: Unit, area: AreaAura, at: number, scheduled = true): void {
  if (scheduled) area.mapAt = at + MAP_INTERVAL;
  const now = inArea(world, caster, area).map((u) => u.id);
  for (const id of area.targets) if (!now.includes(id)) emit(world, { e: "aura", unit: id, spell: area.spell, on: false, source: caster.id });
  for (const id of now) if (!area.targets.includes(id)) emit(world, { e: "aura", unit: id, spell: area.spell, on: true, source: caster.id });
  area.targets = now;
}

/**
 * AuraEffect::Update's tick (SAE l.940–951): the tick counted and the timer advanced before the tick, then PeriodicTick on
 * every unit the effect is applied on (the list taken before the ticks): the script's OnEffectPeriodic (checkAreaBuilt).
 */
export function tickArea(world: World, caster: Unit, area: AreaAura, at: number): void {
  area.tick++;
  area.next += area.every;
  for (const id of [...area.targets]) {
    // A despawned unit (out of the world, alive false) is skipped until the next map update drops it.
    const unit = world.units[id];
    if (!unit?.alive) continue;
    if (spellInfo(area.spell).effects.find((e) => e.i === area.effect)!.aura === PERIODIC_DAMAGE) {
      if (!castHooks.areaDamageTick) throw new Error(`area ${area.spell}: cast.ts's areaDamageTick is not registered`);
      castHooks.areaDamageTick(world, caster, unit, area, at);
      continue;
    }
    for (const name of scriptNamesOf(area.spell)) {
      const hook = auraScripts[name]?.effectPeriodic?.[area.effect];
      // The default tick (HandlePeriodicDummyAuraTick's by-id cases) is not built: the hook must prevent it.
      if (hook && inScript(name, () => hook({ world, caster, holder: unit, held: null, spell: area.spell, i: area.effect, at, area })) !== "prevent")
        throw new Error(`area ${area.spell}: ${name}'s OnEffectPeriodic did not prevent the default PERIODIC_DUMMY tick, which is not built`);
    }
  }
}

/** The area's end (DynamicObject::Remove when its aura expired): each unit's aura off; the area gone. */
export function removeArea(world: World, caster: Unit, state: CasterState, area: AreaAura): void {
  for (const id of area.targets) emit(world, { e: "aura", unit: id, spell: area.spell, on: false, source: caster.id });
  const index = state.areas.indexOf(area);
  if (index >= 0) state.areas.splice(index, 1);
}

/**
 * RemoveAllAurasOnDeath's applied auras (U l.5427–5434): a dying unit's application of every area goes (AURA_REMOVE_BY_DEATH,
 * the aura event off); the next target map does not add it again (a dead unit is no valid attack target).
 */
function leaveAreas(world: World, unit: Unit): void {
  for (const owner of inWorld(world)) {
    for (const area of casterState(owner)?.areas ?? []) {
      const index = area.targets.indexOf(unit.id);
      if (index < 0) continue;
      area.targets.splice(index, 1);
      emit(world, { e: "aura", unit: unit.id, spell: area.spell, on: false, source: owner.id });
    }
  }
}
castHooks.leaveAreas = leaveAreas;
