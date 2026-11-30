// Unit-owned area auras (stage S3a1 Task 9): APPLY_AREA_AURA_PARTY 35 and _RAID 65 of a runner unit's own spells. UnitAura::FillTargetMap
// (SA l.2926–2985) handles both kinds alike, `raid` true for 65 only (l.2946–2954), with AnyGroupedUnitInObjectRangeCheck (GN l.1034–1059):
// in the owner's raid for 65 (IsInRaidWith) or its party for 35 (IsInPartyWith, friendly.ts), not hostile, alive, and
// IsWithinDistInMap of the owner at the effect's radius (O l.1261–1293, l.1386–1389: 3D, both object sizes, the combat reaches, strictly
// below). The map is rebuilt every UPDATE_TARGET_MAP_INTERVAL 500 ms (SA l.45, l.832–835) and at the aura's start (ApplyForTargets);
// a unit that left the map loses its application at that rebuild. The owner holds its own effect (its sheet's passive); the others an
// application entry (Aura.area) with the area effects only (an APPLY_AURA effect goes to the owner alone, SA l.2933–2937) and the owner's
// amounts.
//
// Which area auras a unit owns [Fable, 25 Nov 2026]: only its own spells. The sheet's RAID_BUFFS are buffs received from casters who are
// not in the engine (specs.ts), never owned: Devotion Aura 48942 stays on its holder alone. S3a builds the form passives
// (specs.ts FORM_PASSIVES: Tree of Life's 34123, HandleShapeshiftBoosts SAE l.1380–1381) and, from S3a2 Task 13, a held aura of the
// unit's own cast whose area effect is on the caster (cast.ts casterAreaAura: Tranquility 48447's party DUMMY): its owned area lasts
// while the aura does (heldAreaChanged).
// Not built: the BANISHED state (SA l.2942), vehicles (GN l.1040), an area aura of a creature, a RADIUS spell mod on one.

import type { Aura, Unit, World } from "../types.ts";
import { emit, inWorld } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { recordOf } from "./data.ts";
import { AURA, auraEffectsOf, isAffected, OP } from "./mods.ts";
import { auraHooks, castHooks } from "./hooks.ts";
import { pointDistSq } from "./area.ts";
import { charmerOf, isInPartyWith, isValidAssistTarget } from "./friendly.ts";
import { FORM_PASSIVES, RAID_BUFFS } from "../character/specs.ts";
import { casterState } from "./state.ts";

const f = Math.fround;
/** UPDATE_TARGET_MAP_INTERVAL (SA l.45). */
export const UPDATE_TARGET_MAP_INTERVAL = 500;
/** SPELL_EFFECT_APPLY_AREA_AURA_PARTY 35, _RAID 65 (SharedDefines.h). */
const AREA_PARTY = 35, AREA_RAID = 65;

/**
 * The unit's own sheet area auras kept on the owner alone, a known deviation [Fable, 25 Nov 2026]: Abomination's Might 53138, the Death
 * Knight's talent (effects 0 and 2 APPLY_AREA_AURA_RAID, 100 yd), would spread to the raid in AzerothCore. Owning it changes every golden
 * run (Valdris is on the runner there): open for the raid-buff golden step.
 */
const SELF_ONLY_OWN: ReadonlySet<number> = new Set([53138]);
/** The form passives (FORM_PASSIVES' spells): the unit's own auras its form casts on it. */
const FORM_SPELLS: ReadonlySet<number> = new Set(Object.values(FORM_PASSIVES).flatMap((p) => p.spells));
const RECEIVED: ReadonlySet<number> = new Set(RAID_BUFFS);

/**
 * An owned area aura: its spell, its kind (65 raid, 35 party), radius, area effects with the owner's amounts, the next map, its end;
 * `held`: an aura of the owner's own cast (heldAreaChanged), not a sheet passive.
 */
export interface OwnedArea { spell: number; raid: boolean; radius: number; amounts: Record<number, number>; mapAt: number; until: number; held?: true }

/** The area effects of a spell (35, 65): their kind and their one radius; none is null; several kinds or radii are an error. */
export function areaOf(spell: number): { raid: boolean; radius: number; effects: number[] } | null {
  const effects = (recordOf(spell)?.effects ?? []).filter((e) => e.effect === AREA_PARTY || e.effect === AREA_RAID);
  if (!effects.length) return null;
  if (new Set(effects.map((e) => `${e.effect}/${e.radius}`)).size !== 1) throw new Error(`spell ${spell}: area aura effects of different kinds or radii are not built`);
  return { raid: effects[0]!.effect === AREA_RAID, radius: effects[0]!.radius, effects: effects.map((e) => e.i) };
}

/**
 * The area auras a runner unit owns from its sheet at `at` (enableCaster): its form passives with an area effect, each mapped at once.
 * A received buff (RAID_BUFFS) and SELF_ONLY_OWN stay the owner's own effect; any other sheet area aura is not sorted: an error.
 */
export function ownedAreasOf(unit: Unit, at: number): OwnedArea[] {
  const out: OwnedArea[] = [];
  for (const id of unit.sheet?.auras ?? []) {
    const area = areaOf(id);
    if (!area || RECEIVED.has(id) || SELF_ONLY_OWN.has(id)) continue;
    if (!FORM_SPELLS.has(id)) throw new Error(`${unit.name}: the sheet's area aura ${id} is neither a form passive, a received raid buff nor a known self-only one (areaAura.ts)`);
    const record = recordOf(id)!;
    // SpellEffectInfo::CalcRadius (SI l.554–571): the export's radius (SpellRadius 12: 100 yd, no per-level part); the caster's
    // SPELLMOD_RADIUS on it (l.566–567) is not built.
    const mod = auraEffectsOf(unit).find((e) => (e.aura === AURA.ADD_FLAT_MODIFIER || e.aura === AURA.ADD_PCT_MODIFIER) && e.misc === OP.RADIUS && isAffected(record, e.family, e.classMask));
    if (mod) throw new Error(`${unit.name}: the RADIUS spell mod of aura ${mod.spell} on area aura ${id} is not built`);
    const amounts: Record<number, number> = {};
    for (const i of area.effects) {
      const held = unit.sheet!.auraEffects.find((e) => e.spell === id && e.i === i);
      if (!held) throw new Error(`${unit.name}: area aura ${id} effect ${i} is not active on its sheet (sheet.auraEffects)`);
      amounts[i] = held.amount;
    }
    out.push({ spell: id, raid: area.raid, radius: area.radius, amounts, mapAt: at, until: Infinity });
  }
  return out;
}

/**
 * AnyGroupedUnitInObjectRangeCheck (GN l.1038–1052) of `u` against the owner, without the owner itself. A charm on either (friendly.ts
 * charmerOf): IsInRaidWith / IsInPartyWith compare the charmers (U l.14735–14778), so only two under the same charmer are grouped, and
 * those are not hostile to each other (both its faction, !IsHostileTo l.1050).
 */
function inMap(world: World, owner: Unit, area: OwnedArea, u: Unit): boolean {
  if (u === owner || !u.alive) return false;
  const ownerCharmer = charmerOf(world, owner), charmer = charmerOf(world, u);
  if (ownerCharmer !== null || charmer !== null) {
    if (ownerCharmer !== charmer) return false;
  } else if (area.raid ? !isValidAssistTarget(world, owner, u) : !(isInPartyWith(owner, u) && isValidAssistTarget(world, owner, u))) return false;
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
  state.areaAuras.push({ spell: aura.spell, raid: area.raid, radius: area.radius, amounts, mapAt: at, until: aura.until, held: true });
}
auraHooks.on(heldAreaChanged);

/** The owner's area applications go (its death: RemoveAllAurasOnDeath takes its form and with it the form's passives). */
export function removeAreaApplications(world: World, owner: Unit, at: number): void {
  for (const u of inWorld(world)) for (const a of [...u.auras]) if (a.area === owner.id && u !== owner) removeAuraEntry(world, u, a, "default", at);
}

castHooks.leaveOwnedAreas = removeAreaApplications;
