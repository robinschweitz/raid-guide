// Temporary creature summons (17 Dec 2026; AzerothCore's TempSummon, TemporarySummon.cpp "TS" below, made by Spell::EffectSummonType, SpellEffects.cpp
// l.2448–2557): SPELL_EFFECT_SUMMON 28 with its SummonProperties (category, type, slot), placed at the caster's destination, owned by the
// caster, timed by the spell's duration, in the owner's summon slot when the properties name one (one summon per slot, more than one summon
// per owner otherwise). The kinds built (spells/summonData.ts summonKindOf) each add their own layer: the shaman's totems (totems.ts) first.
//
// What this module does for every kind:
// - summonCreature: the unit (kind = the summon kind), its owner (Unit.owner and the spell-mod owner, petOwners.ts), its state (Unit.ai.summon:
//   summonData.ts SummonState), the slot (TS l.232–244: a summon already in it is unsummoned first), then the kind's `init` (its level,
//   health, spells: Totem::InitStats and InitSummon for a totem);
// - the `summons` system: TEMPSUMMON_TIMED_DESPAWN (TS l.212–213, TempSummon::Update TS l.66–90: unsummoned when the timer runs out), then the
//   kind's `update` (Totem::Update's owner checks);
// - unsummon: the kind's `unsummon` first (Totem::UnSummon's own part), then the slot cleared, the cast cancelled, its own auras and its owned
//   area applications on others removed (CleanupBeforeRemoveFromMap → RemoveAllAuras), off the threat lists, out of the world.
// Not built: summons of other kinds (guardians, minions, puppets), a summon's death by damage (no kind takes damage yet), a summon's
// movement (the totems stand), TEMPSUMMON_DEAD_DESPAWN corpses.

import type { Unit, World } from "./types.ts";
import { addUnit, despawn, inWorld, type System } from "./world.ts";
import { registerPetOwner } from "./petOwners.ts";
import { castHooks } from "./spells/hooks.ts";
import { reselectVictim, removeAuraEntry } from "./combat.ts";
import type { EffectData, SpellInfo } from "./spells/data.ts";
import { applyModF, OP } from "./spells/mods.ts";
import { summonCreatureOf, summonHooks, summonKindOf, summonPropertiesOf, summonSlotsOf, summonStateOf, type SummonCreatureData, type SummonKind,
  type SummonPropertiesData, type SummonState } from "./spells/summonData.ts";

export { summonInSlot, summonStateOf, summonSlotsOf } from "./spells/summonData.ts";

/** What a summon kind adds to the generic summon (registerSummonKind). */
export interface SummonLayer {
  /** Its maximum health, before the unit exists (InitStats and EffectSummonType's SetMaxHealth; the stream's spawn event carries it). */
  health(world: World, owner: Unit, spell: SpellInfo, e: EffectData): number;
  /**
   * After the unit exists and holds its slot (Map::SummonCreature's InitStats, AddToMap, InitSummon): its own state and the spells it
   * casts at itself. `e` is the summoning effect.
   */
  init(world: World, owner: Unit, unit: Unit, spell: SpellInfo, e: EffectData, creature: SummonCreatureData, at: number): void;
  /** Each step while it is in the world, after the timer check (Totem::Update's owner checks). */
  update?(world: World, unit: Unit, at: number): void;
  /** Its own part of UnSummon, before the generic one (Totem::UnSummon's aura removal from the owner and the group). */
  unsummon?(world: World, unit: Unit, at: number): void;
}
const layers: Partial<Record<SummonKind, SummonLayer>> = {};
/** A kind's layer (totems.ts registers "totem" at import). */
export function registerSummonKind(kind: SummonKind, layer: SummonLayer): void {
  if (layers[kind]) throw new Error(`summon kind ${kind}: registered twice`);
  layers[kind] = layer;
}
function layerOf(kind: SummonKind): SummonLayer {
  const layer = layers[kind];
  if (!layer) throw new Error(`summon kind ${kind}: its layer is not registered (import src/engine/totems.ts for totems)`);
  return layer;
}

/**
 * SpellImplicitTargetInfo::CalcDirectionAngle (SpellInfo.cpp l.95–120) of the caster-relative places built: FRONT_RIGHT 41 −π/4, BACK_RIGHT
 * 42 −3π/4, BACK_LEFT 43 3π/4, FRONT_LEFT 44 π/4.
 */
const DIRECTION: Readonly<Record<number, number>> = { 41: -Math.PI / 4, 42: (-3 * Math.PI) / 4, 43: (3 * Math.PI) / 4, 44: Math.PI / 4 };
/** DefaultTotemDistance (S l.1755): the four corner places without a radius. */
const DEFAULT_TOTEM_DISTANCE = 3;

/**
 * Spell::SelectImplicitCasterDestTargets' default case (S l.1735–1771) for the corner places: the effect's radius, or DefaultTotemDistance
 * without one (l.1750–1759), at least the caster's combat reach (l.1764–1767), at the direction's angle from the caster's facing, at the
 * caster's height. [I] MovePositionToFirstCollision (l.1769) is not modelled: the rooms have no walls the casters stand at, and the totems'
 * MoveFall (Totem.cpp l.123–126) neither.
 */
function placeAtCaster(owner: Unit, e: EffectData): { x: number; y: number } {
  const angle = DIRECTION[e.target];
  if (angle === undefined) throw new Error(`summon effect at target ${e.target}: its place is not built (summonData.ts CASTER_DEST_TARGETS)`);
  let dist = e.radius > 0 ? e.radius : DEFAULT_TOTEM_DISTANCE;
  if (dist < owner.combatReach) dist = owner.combatReach;
  const a = owner.facing + angle;
  return { x: owner.pos.x + Math.cos(a) * dist, y: owner.pos.y + Math.sin(a) * dist };
}

/**
 * The summon's duration (SE l.2472–2474): the spell's GetDuration with the owner's SPELLMOD_DURATION (its spell-mod owner); −1 or 0 has no
 * timer (TS l.212–213: TEMPSUMMON_DEAD_DESPAWN for 0; −1 is an endless spell).
 */
function durationOf(owner: Unit, spell: SpellInfo): number {
  const base = spell.cast.duration;
  if (base === -1 || base === 0) return Infinity;
  return Math.trunc(applyModF(owner, spell, OP.DURATION, base));
}

/**
 * Spell::EffectSummonType for one built effect (SE l.2448–2557) at HANDLE_HIT: the creature EffectMiscValue with the SummonProperties
 * EffectMiscValueB, owned by the caster (m_originalCaster, l.2466–2467), returned.
 */
export function summonCreature(world: World, owner: Unit, spell: SpellInfo, e: EffectData, at: number): Unit {
  const properties: SummonPropertiesData = summonPropertiesOf(e.miscB);
  const kind = summonKindOf(properties);
  if (!kind) throw new Error(`spell ${spell.id}: SummonProperties ${e.miscB} (category ${properties.category}, type ${properties.type}) is not built`);
  const layer = layerOf(kind);
  const creature = summonCreatureOf(e.misc);
  const pos = placeAtCaster(owner, e);
  const maxHp = layer.health(world, owner, spell, e);
  const unit = addUnit(world, {
    kind, name: creature.name, level: owner.level, pos, facing: owner.facing, combatReach: creature.combatReach, maxHp, hp: maxHp,
    ...(owner.group !== undefined ? { group: owner.group } : {}),
    ...(owner.z !== undefined ? { z: owner.z } : {}),
  });
  unit.owner = owner.id;
  registerPetOwner(unit, owner);
  const state: SummonState = { spell: spell.id, entry: e.misc, properties: e.miscB, slot: properties.slot, kind, until: at + durationOf(owner, spell) };
  unit.ai.summon = state;
  // TempSummon::InitStats (TS l.229–244): a slot's summon already there is unsummoned, then the slot holds the new one.
  if (properties.slot) {
    const slots = summonSlotsOf(owner);
    const old = slots[properties.slot];
    if (old !== undefined && old !== unit.id && world.present.includes(old)) unsummon(world, world.units[old]!, at);
    slots[properties.slot] = unit.id;
  }
  layer.init(world, owner, unit, spell, e, creature, at);
  return unit;
}
summonHooks.summon = (world, caster, spell, e, at) => { summonCreature(world, caster, spell, e, at); };

/**
 * TempSummon::UnSummon (TS l.292–330) with the kind's part first: the owner's slot cleared, its cast cancelled, its auras and its owned area
 * applications on the others removed (CleanupBeforeRemoveFromMap → RemoveAllAuras), off every threat list (CombatStop), out of the world.
 */
export function unsummon(world: World, unit: Unit, at: number): void {
  const state = summonStateOf(unit);
  if (!state) throw new Error(`${unit.name}: not a summon`);
  if (!world.present.includes(unit.id)) return;
  layers[state.kind]?.unsummon?.(world, unit, at);
  const owner = unit.owner === undefined ? undefined : world.units[unit.owner];
  if (owner && state.slot) {
    const slots = summonSlotsOf(owner);
    if (slots[state.slot] === unit.id) delete slots[state.slot];
  }
  castHooks.cancel?.(world, unit, at);
  for (const a of [...unit.auras]) removeAuraEntry(world, unit, a, "default", at);
  for (const other of inWorld(world)) {
    if (other === unit) continue;
    for (const a of [...other.auras]) if (a.area === unit.id) removeAuraEntry(world, other, a, "default", at);
    if (other.threat[unit.id] === undefined) continue;
    delete other.threat[unit.id];
    if (other.threatVictim === unit.id && other.alive) reselectVictim(world, other);
  }
  unit.hp = 0;
  unit.target = null;
  despawn(world, unit);
}

/** The owner's summons in the world, in id order. */
export const summonsOf = (world: World, owner: Unit): Unit[] => inWorld(world).filter((u) => u.owner === owner.id && summonStateOf(u) !== undefined);

/**
 * Each step: a summon whose timer ran out unsummons (TempSummon::Update TS l.66–90 for TEMPSUMMON_TIMED_DESPAWN; Totem::Update Totem.cpp
 * l.37–41: `m_duration <= time`), else its kind's update runs.
 */
export const summons: System = (world) => {
  for (const id of [...world.present]) {
    const unit = world.units[id]!;
    const state = summonStateOf(unit);
    if (!state || !world.present.includes(id)) continue;
    if (world.time >= state.until) { unsummon(world, unit, world.time); continue; }
    layers[state.kind]?.update?.(world, unit, world.time);
  }
};
