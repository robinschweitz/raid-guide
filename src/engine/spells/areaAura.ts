// Unit-owned area auras (stage S3a1 Task 9): APPLY_AREA_AURA_PARTY 35 and _RAID 65 of a runner unit's own spells. UnitAura::FillTargetMap
// (SA l.2926–2985) handles both kinds alike, `raid` true for 65 only (l.2946–2954), with AnyGroupedUnitInObjectRangeCheck (GN l.1034–1059):
// in the owner's raid for 65 (IsInRaidWith) or its party for 35 (IsInPartyWith, friendly.ts), not hostile, alive, and
// IsWithinDistInMap of the owner at the effect's radius (O l.1261–1293, l.1386–1389: 3D, both object sizes, the combat reaches, strictly
// below). The map is rebuilt every UPDATE_TARGET_MAP_INTERVAL 500 ms (SA l.45, l.832–835) and at the aura's start (ApplyForTargets);
// a unit that left the map loses its application at that rebuild. The owner holds its own effect (its sheet's passive); the others an
// application entry (Aura.area) with the area effects only (an APPLY_AURA effect goes to the owner alone, SA l.2933–2937) and the owner's
// amounts.
//
// Which area auras a unit owns: a sheet's (talents, forms) are the provider table's and the raid buff system's (raidBuffs.ts, S5a3:
// Abomination's Might, Tree of Life, the models' auras); this file keeps the held ones of a runner's own cast (Tranquility's party DUMMY,
// cast.ts casterAreaAura, heldAreaChanged): its owned area lasts while the aura does.
// APPLY_AREA_AURA_PET 119 (S8a2 Task 10: Focused Fire's 35061, cast by the pet at itself, Unit::CastPetAura U l.13408–13420): the owner holds
// its effect and its own owner (GetCharmerOrOwner) gets the application while IsWithinDistInMap of the radius (SA l.2967–2975: the PET case
// falls through to the OWNER case; no group, hostility or life check).
// APPLY_AREA_AURA_OWNER 143 (Demonic Knowledge 35696, the Demonology warlock 17 Dec 2026; cast by the pet at itself as Unit::CastPetAura's
// custom spell): the OWNER case alone, the owner's GetCharmerOrOwner within the radius (SA l.2973–2979); the pet holds the aura without its
// effect (mods.ts appliedEffects). Its amount changes (spell_warl_demonic_knowledge's RecalculateAmount) reach the application (changeAreaAmounts).
// Not built: the BANISHED state (SA l.2942), vehicles (GN l.1040), an area aura of a creature, a RADIUS spell mod on one.

import { touchAuras } from "./auraDue.ts";
import type { Aura, Unit, World } from "../types.ts";
import { emit, inWorld } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { recordOf } from "./data.ts";
import { AURA, auraEffectsOf, isAffected, OP } from "./mods.ts";
import { auraHooks, castHooks } from "./hooks.ts";
import { pointDistSq } from "./area.ts";
import { charmerOf, isInPartyWith, isValidAssistTarget } from "./friendly.ts";
import { casterState } from "./state.ts";

const f = Math.fround;
/** UPDATE_TARGET_MAP_INTERVAL (SA l.45). */
export const UPDATE_TARGET_MAP_INTERVAL = 500;
/** SPELL_EFFECT_APPLY_AREA_AURA_PARTY 35, _RAID 65, _PET 119, _OWNER 143 (SharedDefines.h). */
const AREA_PARTY = 35, AREA_RAID = 65, AREA_PET = 119, AREA_OWNER = 143;

/**
 * An owned area aura: its spell, its kind (65 raid, 35 party, 119 `pet`: the owner's own owner), radius, area effects with the owner's
 * amounts, the next map, its end; `held`: an aura of the owner's own cast (heldAreaChanged), not a sheet passive.
 */
export interface OwnedArea { spell: number; raid: boolean; pet?: true; radius: number; amounts: Record<number, number>; mapAt: number; until: number; held?: true }

/**
 * The area effects of a spell (35, 65, 119, 143): their kind and their one radius; none is null; several kinds or radii are an error. 119 and
 * 143 are both the `pet` kind: their applications are the owner's alone (inMap); only the holder's own effects differ (mods.ts appliedEffects).
 */
export function areaOf(spell: number): { raid: boolean; pet?: true; radius: number; effects: number[] } | null {
  const effects = (recordOf(spell)?.effects ?? []).filter((e) => e.effect === AREA_PARTY || e.effect === AREA_RAID || e.effect === AREA_PET || e.effect === AREA_OWNER);
  if (!effects.length) return null;
  if (new Set(effects.map((e) => `${e.effect}/${e.radius}`)).size !== 1) throw new Error(`spell ${spell}: area aura effects of different kinds or radii are not built`);
  const pet = effects[0]!.effect === AREA_PET || effects[0]!.effect === AREA_OWNER;
  return { raid: effects[0]!.effect === AREA_RAID, ...(pet ? { pet: true as const } : {}), radius: effects[0]!.radius, effects: effects.map((e) => e.i) };
}

/**
 * AuraEffect::ChangeAmount of an owned area aura's effect (SAE l.713–745: the one AuraEffect's new amount, handled again on every
 * application): the owner's held aura, its owned area's amounts and each application's take `amount` (spell_warl_demonic_knowledge's
 * RecalculateAmount, WARL l.290–294).
 */
export function changeAreaAmounts(world: World, owner: Unit, aura: Aura, i: number, amount: number): void {
  aura.amounts = { ...(aura.amounts ?? {}), [i]: amount };
  for (const area of casterState(owner)?.areaAuras ?? []) if (area.spell === aura.spell && area.held) area.amounts = { ...area.amounts, [i]: amount };
  for (const u of inWorld(world)) for (const a of u.auras) if (a !== aura && a.area === owner.id && a.spell === aura.spell) a.amounts = { ...(a.amounts ?? {}), [i]: amount };
}

/**
 * AnyGroupedUnitInObjectRangeCheck (GN l.1038–1052) of `u` against the owner (a runner or a model unit: no casterState needed, S5a3's
 * raidBuffs.ts maps the provider table's areas through it), without the owner itself. A charm on either (friendly.ts charmerOf):
 * IsInRaidWith / IsInPartyWith compare the charmers (U l.14735–14778), so only two under the same charmer are grouped, and those are not
 * hostile to each other (both its faction, !IsHostileTo l.1050).
 */
export function inMap(world: World, owner: Unit, area: { spell: number; raid: boolean; pet?: true; radius: number }, u: Unit): boolean {
  if (area.pet) {
    // The PET and OWNER cases (SA l.2967–2975): the owner's GetCharmerOrOwner, within IsWithinDistInMap of the radius; a charm is not built.
    if (charmerOf(world, owner) !== null) throw new Error(`area aura ${area.spell} of ${owner.name}: a charmed owner's (GetCharmerOrOwner) is not built`);
    return owner.owner !== undefined && u.id === owner.owner && withinDist(owner, area, u);
  }
  if (u === owner || !u.alive) return false;
  const ownerCharmer = charmerOf(world, owner), charmer = charmerOf(world, u);
  if (ownerCharmer !== null || charmer !== null) {
    if (ownerCharmer !== charmer) return false;
  } else if (area.raid ? !isValidAssistTarget(world, owner, u) : !(isInPartyWith(owner, u, world) && isValidAssistTarget(world, owner, u))) return false;
  return withinDist(owner, area, u);
}

/** IsWithinDistInMap of the owner at the area's radius (O l.1261–1293, l.1386–1389: 3D, both combat reaches, strictly below). */
function withinDist(owner: Unit, area: { spell: number; radius: number }, u: Unit): boolean {
  const max = f(f(f(area.radius) + f(owner.combatReach)) + f(u.combatReach));
  const from = { x: owner.pos.x, y: owner.pos.y, ...(owner.z !== undefined ? { z: owner.z } : {}) };
  return pointDistSq(from, u.pos, u.z, `area aura ${area.spell} of ${owner.name} and ${u.name}`) < f(max * max);
}

/** Aura::UpdateTargetMap (SA l.829–925, FillTargetMap l.2926–2985) of one owned area at `at`: applications on and off; the next map 500 ms on. */
export function updateAreaTargets(world: World, owner: Unit, area: OwnedArea, at: number): void {
  area.mapAt = at + UPDATE_TARGET_MAP_INTERVAL;
  for (const u of inWorld(world)) {
    const held = u.auras.find((a) => a.spell === area.spell && a.area === owner.id);
    const inside = inMap(world, owner, area, u);
    if (inside && !held) {
      const application = { spell: area.spell, until: area.until, source: owner.id, since: at, area: owner.id, amounts: { ...area.amounts } };
      u.auras.push(application);
      touchAuras(u);
      emit(world, { e: "aura", unit: u.id, spell: area.spell, on: true, source: owner.id });
      auraHooks.changed(world, u, application, true, at);
    } else if (!inside && held) removeAuraEntry(world, u, held, "default", at);
  }
}

/** A held aura's application of that spell on the others go (the owner's aura went: UnitAura's targets with it, SA l.829–925). */
function removeAreaApplicationsOf(world: World, owner: Unit, spell: number, at: number): void {
  for (const u of inWorld(world)) for (const a of [...u.auras]) if (a.area === owner.id && a.spell === spell && u !== owner) removeAuraEntry(world, u, a, "default", at);
}

/**
 * A runner unit's own held aura with an area effect (its own cast's, not an application: Aura.area unset) came or went: its owned area
 * is mapped from `at` (ApplyForTargets at the aura's start) until the aura's end; when it goes, its applications go with it. A RADIUS
 * spell mod on it is not built.
 */
function heldAreaChanged(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void {
  if (aura.area !== undefined || aura.source !== unit.id) return;
  const area = areaOf(aura.spell);
  const state = casterState(unit);
  if (!area || !state) return;
  if (!applied) {
    state.areaAuras = state.areaAuras.filter((x) => !(x.spell === aura.spell && x.held));
    removeAreaApplicationsOf(world, unit, aura.spell, at);
    return;
  }
  const record = recordOf(aura.spell)!;
  const mod = auraEffectsOf(unit).find((e) => (e.aura === AURA.ADD_FLAT_MODIFIER || e.aura === AURA.ADD_PCT_MODIFIER) && e.misc === OP.RADIUS && isAffected(record, e.family, e.classMask));
  if (mod) throw new Error(`${unit.name}: the RADIUS spell mod of aura ${mod.spell} on area aura ${aura.spell} is not built`);
  const amounts: Record<number, number> = {};
  for (const i of area.effects) amounts[i] = aura.amounts?.[i] ?? 0;
  state.areaAuras.push({ spell: aura.spell, raid: area.raid, ...(area.pet ? { pet: true as const } : {}), radius: area.radius, amounts, mapAt: at, until: aura.until, held: true });
}
auraHooks.on(heldAreaChanged);

/** The owner's area applications go (its death: RemoveAllAurasOnDeath takes its form and with it the form's passives). */
export function removeAreaApplications(world: World, owner: Unit, at: number): void {
  for (const u of inWorld(world)) for (const a of [...u.auras]) if (a.area === owner.id && u !== owner) removeAuraEntry(world, u, a, "default", at);
}

castHooks.leaveOwnedAreas = removeAreaApplications;
