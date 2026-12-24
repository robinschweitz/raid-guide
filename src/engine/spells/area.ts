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
// Several PERSISTENT_AREA_AURA effects make one dynamic object and one aura (EffectPersistentAA creates m_spellAura at the first and applies
// each effect to its targets, SE l.1946–1970; the hunters' traps, 17 Dec 2026: Frost Trap Aura 13810): one periodic or DUMMY effect is the
// area's own (its ticks); the others are held aura effects (`held`) that each unit in the area holds as a dynamic application entry
// (Aura.dynamic, mods.ts appliedEffects): MOD_DECREASE_SPEED 33 (movement.ts pace) and MOD_CRIT_CHANCE_FOR_CASTER 308 (rolls.ts, melee.ts).
// MOD_MELEE_HASTE 138 (creature.ts rescaleCreatureSwing; Hurricane 48467, 22 Dec 2026). An area whose effects are all held (Hurricane: 33 and
// 138, its damage the channel's own PERIODIC_TRIGGER_SPELL) has no own effect: `effect` -1, no tick.
// For such an area the target map asks the units' immunities (Aura::UpdateTargetMap SA l.618–623, l.677–684: an immune effect leaves the
// unit's mask, an empty mask or IsImmunedToSpell keeps the unit out); the areas of one effect keep the old rule (no immunity asked).

import { touchAuras } from "./auraDue.ts";
import type { Unit, World } from "../types.ts";
import type { Point } from "../geometry.ts";
import { emit, inWorld } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { isEnemyOf } from "./friendly.ts";
import { hasAttr, scriptNamesOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, isAffected, OP, type CastContext } from "./mods.ts";
import { calcValue } from "./damage.ts";
import { auraDurations, PERIODIC_HASTE } from "./auras.ts";
import { auraHooks, auraScripts, castHooks, inScript } from "./hooks.ts";
import { isImmuneToEffect, isImmuneToSpell } from "./immunity.ts";
import { unitRng } from "../rng.ts";
import { casterState, type CasterState } from "./state.ts";

const f = Math.fround;
/** UPDATE_TARGET_MAP_INTERVAL (SA l.45); SPELL_AURA_PERIODIC_DUMMY 226 (SAD). */
const MAP_INTERVAL = 500, PERIODIC_DUMMY = 226, PERIODIC_DAMAGE = 3, DUMMY = 4, PERIODIC_TRIGGER_SPELL = 23;
/** The aura types an area's held effects may have (the units' dynamic entries): MOD_DECREASE_SPEED 33, MOD_MELEE_HASTE 138, MOD_CRIT_CHANCE_FOR_CASTER 308. */
const HELD_TYPES: ReadonlySet<number> = new Set([33, 138, 308]);
/** SPELL_EFFECT_PERSISTENT_AREA_AURA (SharedDefines.h). */
const PERSISTENT_AREA_AURA = 27;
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
  /** The held effects (bit i effect i) and their amounts (AuraEffect::CalculateAmount with the caster), each unit's dynamic entry's. */
  held?: number; heldAmounts?: Record<number, number>;
}

/**
 * What the runner does not build for a persistent area aura: an aura type other than PERIODIC_DUMMY (with a script's OnEffectPeriodic),
 * PERIODIC_DAMAGE (Consecration 48819, S6a Task 7: HandlePeriodicDamageAurasTick, cast.ts areaDamageTick; a script on it is not built),
 * DUMMY and PERIODIC_TRIGGER_SPELL (Frost Trap Aura 13810's effect 1, cast.ts areaTriggerTick) as the area's own effect, of which there is one;
 * the spell's other PERSISTENT_AREA_AURA effects held (HELD_TYPES), all of one radius (the dynamic object's, SE l.1949–1950).
 */
export function checkAreaBuilt(spell: SpellInfo, e: EffectData): void {
  const own = areaOwnEffect(spell);
  if (e.i !== own?.i) {
    if (!HELD_TYPES.has(e.aura)) throw new Error(`spell ${spell.id}: a persistent area aura's held effect ${e.i} of type ${e.aura} is not built`);
    if (e.radius !== areaRadiusEffect(spell).radius) throw new Error(`spell ${spell.id}: persistent area aura effects of different radii (one dynamic object, SE l.1949–1950) are not built`);
    return;
  }
  if (e.aura === PERIODIC_DAMAGE) {
    if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a persistent area's PERIODIC_DAMAGE is not built`);
  } else if (e.aura === DUMMY) {
    // A DUMMY area without a script (S8a2 Task 13: Volley 58434's dynamic object): its target map and its units' aura events, no tick (DUMMY is
    // not periodic) and no effect (HandleAuraDummy SAE l.5192–5420 has no case for it).
    if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a persistent area's DUMMY is not built`);
  } else if (e.aura === PERIODIC_TRIGGER_SPELL) {
    // HandlePeriodicTriggerSpellAuraTick (SAE l.6032–6290): its trigger cast at each unit (cast.ts areaTriggerTick); a script is not built.
    if (scriptNamesOf(spell.id).length) throw new Error(`spell ${spell.id}: a script on a persistent area's PERIODIC_TRIGGER_SPELL is not built`);
    if (!e.trigger) throw new Error(`spell ${spell.id}: a persistent area's PERIODIC_TRIGGER_SPELL without a trigger spell (SAE l.6042–6240) is not built`);
  } else {
    if (e.aura !== PERIODIC_DUMMY) throw new Error(`spell ${spell.id}: a persistent area aura of type ${e.aura} is not built`);
    if (!scriptNamesOf(spell.id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i])) throw new Error(`spell ${spell.id}: a persistent area aura's PERIODIC_DUMMY without a script's OnEffectPeriodic is not built`);
  }
  // SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC hastes a periodic amplitude (SAE l.648–651); a DUMMY area has none, and the dynamic object's aura
  // takes CalcMaxDuration unhasted (Aura::Aura SA l.370–371): built for DUMMY only (Volley 58434).
  if (hasAttr(spell, HASTE_AFFECTS_PERIODIC) && e.aura !== DUMMY) throw new Error(`spell ${spell.id}: a persistent area aura with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC is not built`);
}

/** The area's own effect: its one PERSISTENT_AREA_AURA effect not of a held type; undefined when several are all held; several others are an error. */
function areaOwnEffect(spell: SpellInfo): EffectData | undefined {
  const all = spell.effects.filter((x) => x.effect === PERSISTENT_AREA_AURA);
  const own = all.length === 1 ? all : all.filter((x) => !HELD_TYPES.has(x.aura));
  if (own.length > 1 || all.length === 0) throw new Error(`spell ${spell.id}: a persistent area aura with ${own.length} periodic or DUMMY effects is not built`);
  return own[0];
}
/** The effect whose radius the dynamic object takes: the first PERSISTENT_AREA_AURA effect's (EffectPersistentAA SE l.1949–1950), or the own one's. */
const areaRadiusEffect = (spell: SpellInfo): EffectData => areaOwnEffect(spell) ?? spell.effects.find((x) => x.effect === PERSISTENT_AREA_AURA)!;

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
export function createArea(world: World, caster: Unit, state: CasterState, spell: SpellInfo, dest: Point, at: number, ctx: CastContext): void {
  const e = areaOwnEffect(spell);
  for (const x of spell.effects) if (x.effect === PERSISTENT_AREA_AURA) checkAreaBuilt(spell, x);
  if (auraEffectsOf(caster).some((x) => x.aura === PERIODIC_HASTE && isAffected(spell, x.family, x.classMask))) throw new Error(`spell ${spell.id}: the PERIODIC_HASTE aura (SAE l.645–650) is not built for a persistent area aura`);
  const radius = applyModF(caster, spell, OP.RADIUS, f(areaRadiusEffect(spell).radius), ctx);
  // Aura::CalcMaxDuration (SA l.895–915: the duration with SPELLMOD_DURATION); a unit aura's haste (S l.3307–3309) is not the dynamic object's.
  const ticks = e !== undefined && e.aura !== DUMMY;
  const max = !ticks ? Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx)) : auraDurations(caster, spell, ctx).max;
  if (!Number.isFinite(max) || max <= 0) throw new Error(`spell ${spell.id}: a persistent area aura of duration ${max} is not built`);
  const every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e && e.amplitude > 0 ? e.amplitude : 1000, ctx));
  if (!(every > 0)) throw new Error(`spell ${spell.id}: a persistent area aura with an amplitude of ${every} ms is not built`);
  const amount = e === undefined ? 0 : calcValue(caster, spell, e.i, unitRng(world, caster), ctx);
  const initial = hasAttr(spell, EXTRA_INITIAL_PERIOD);
  // An area of held effects alone and a DUMMY area have no periodic timer (AuraEffect::CalculatePeriodic SAE l.598–650 sets none for a non-periodic aura type): no tick.
  const total = !ticks ? 0 : Math.trunc(max / every) + (initial ? 1 : 0);
  // The held effects' amounts (AuraEffect::CalculateAmount SAE l.452–582 with the caster), in effect order after the own one's roll.
  let held = 0;
  const heldAmounts: Record<number, number> = {};
  for (const x of spell.effects) if (x.effect === PERSISTENT_AREA_AURA && x.i !== e?.i) { held |= 1 << x.i; heldAmounts[x.i] = calcValue(caster, spell, x.i, unitRng(world, caster), ctx); }
  const area: AreaAura = { spell: spell.id, caster: caster.id, pos: { ...dest }, radius, since: at, until: at + max, effect: e?.i ?? -1, every,
    next: initial ? at : at + every, tick: 0, total, amount, targets: [], mapAt: at + MAP_INTERVAL, ...(held ? { held, heldAmounts } : {}) };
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
    if (!(pointDistSq(area.pos, u.pos, u.z, `area ${area.spell} and ${u.name}`) < f(max * max))) return false;
    return area.held === undefined || effectMaskOf(world, caster, area, u) !== 0;
  });
}

/**
 * Aura::UpdateTargetMap's mask of an area with held effects for a unit (SA l.618–623, l.677–684): its PERSISTENT_AREA_AURA effects less those
 * the unit is immune to (IsImmunedToSpellEffect); none at all, or IsImmunedToSpell, gives 0 (the unit stays out).
 */
function effectMaskOf(world: World, caster: Unit, area: AreaAura, u: Unit): number {
  const spell = spellInfo(area.spell);
  if (isImmuneToSpell(world, u, spell, caster)) return 0;
  return spell.effects.reduce((m, x) => (x.effect === PERSISTENT_AREA_AURA && !isImmuneToEffect(world, u, spell, x) ? m | (1 << x.i) : m), 0);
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
  for (const id of area.targets) if (!now.includes(id)) leave(world, caster, area, id, at);
  for (const id of now) if (!area.targets.includes(id)) {
    if (area.held === undefined) { emit(world, { e: "aura", unit: id, spell: area.spell, on: true, source: caster.id }); continue; }
    // The unit's dynamic entry with the held effects of its mask (the own effect's ticks come from the area); its aura event as the entry's.
    const unit = world.units[id]!;
    const mask = effectMaskOf(world, caster, area, unit);
    const ownBit = area.effect < 0 ? 0 : 1 << area.effect;
    if (mask & ~(area.held | ownBit)) throw new Error(`area ${area.spell}: a mask beyond its effects`);
    if (ownBit && !(mask & ownBit)) throw new Error(`area ${area.spell}: ${unit.name} immune to its own effect alone (a part application) is not built`);
    const amounts: Record<number, number> = {};
    for (const [i, v] of Object.entries(area.heldAmounts ?? {})) if (mask & (1 << Number(i))) amounts[Number(i)] = v;
    const entry = { spell: area.spell, until: area.until, source: caster.id, since: at, dynamic: true as const, effects: mask & area.held, amounts };
    unit.auras.push(entry);
    touchAuras(unit);
    emit(world, { e: "aura", unit: id, spell: area.spell, on: true, source: caster.id });
    auraHooks.changed(world, unit, entry, true, at);
  }
  area.targets = now;
}

/** A unit leaves the area's map (or the area ends): its aura event off, its dynamic entry with it (removeAuraEntry emits the event then). */
function leave(world: World, caster: Unit, area: AreaAura, id: number, at: number): void {
  const unit = world.units[id];
  const entry = area.held !== undefined ? unit?.auras.find((a) => a.dynamic && a.spell === area.spell && a.source === caster.id) : undefined;
  if (unit && entry) removeAuraEntry(world, unit, entry, "default", at);
  else emit(world, { e: "aura", unit: id, spell: area.spell, on: false, source: caster.id });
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
    const own = spellInfo(area.spell).effects.find((e) => e.i === area.effect)!.aura;
    if (own === PERIODIC_DAMAGE) {
      if (!castHooks.areaDamageTick) throw new Error(`area ${area.spell}: cast.ts's areaDamageTick is not registered`);
      castHooks.areaDamageTick(world, caster, unit, area, at);
      continue;
    }
    if (own === PERIODIC_TRIGGER_SPELL) {
      if (!castHooks.areaTriggerTick) throw new Error(`area ${area.spell}: cast.ts's areaTriggerTick is not registered`);
      castHooks.areaTriggerTick(world, caster, unit, area, at);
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
export function removeArea(world: World, caster: Unit, state: CasterState, area: AreaAura, at = area.until): void {
  for (const id of area.targets) leave(world, caster, area, id, at);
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
      // A dynamic entry went with RemoveAllAurasOnDeath (its aura event then); a plain application has only the area's event.
      if (area.held === undefined) emit(world, { e: "aura", unit: unit.id, spell: area.spell, on: false, source: owner.id });
    }
  }
}
castHooks.leaveAreas = leaveAreas;
