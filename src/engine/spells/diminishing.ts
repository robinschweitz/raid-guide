// Diminishing returns (charmed runners Task 11 [Fable, 7 Dec 2026]: a player's control on a player; 17 Dec 2026, the crowd control stage: every
// group of the server's table and a player's control on a creature), from AzerothCore's SpellMgr.cpp (GetDiminishingReturnsGroupForSpell
// l.107–292, GetDiminishingReturnsGroupType l.294–311, GetDiminishingReturnsMaxLevel l.313–322, GetDiminishingReturnsLimitDuration l.324–377,
// IsDiminishingReturnsGroupDurationLimited l.379–401), Unit.cpp (GetDiminishing l.11418–11442, IncrDiminishing l.11444–11456,
// ApplyDiminishingToDuration l.11458–11535, ApplyDiminishingAura l.11537–11556) and Spell::DoSpellHitOnUnit (S l.3200–3221, l.3265–3324).
// A creature's control on a player stays without them (GAPS.md); the taunt group on a creature (CREATURE_FLAG_EXTRA_OBEYS_TAUNT_DIMINISHING_RETURNS
// 0x80000, which Deathwhisper and Saurfang carry) is not built: GAPS.md.

import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, recordOf, type SpellInfo, type SpellRecord } from "./data.ts";
import { auraHooks } from "./hooks.ts";
import { creatureOf } from "./melee.ts";
import { unitDef } from "../units.ts";

/** The server's DiminishingGroup names (SharedDefines.h l.3491–3511) as the engine keys them. */
export type DrGroupName = "banish" | "charge" | "openingStun" | "controlledStun" | "controlledRoot" | "cyclone" | "disarm" | "disorient" | "entrapment"
  | "fear" | "horror" | "mindControl" | "root" | "stun" | "scatterShot" | "silence" | "sleep" | "taunt" | "limitOnly" | "dragonsBreath";
/**
 * A diminishing group, its type (GetDiminishingReturnsGroupType l.294–311: "all" diminishes on every unit, "player" on a player or a player's
 * pet, "none" never) and its PvP duration limit in ms (GetDiminishingReturnsLimitDuration l.324–377 for the spell; 0 when not limited).
 */
export interface DrGroup { group: DrGroupName; type: "all" | "player" | "none"; limit: number }

/** SpellFamilyName (SharedDefines.h). */
const FAMILY = { GENERIC: 0, UNK1: 1, MAGE: 3, WARRIOR: 4, WARLOCK: 5, PRIEST: 6, DRUID: 7, ROGUE: 8, HUNTER: 9, PALADIN: 10, SHAMAN: 11, DEATHKNIGHT: 15 } as const;
/** Mechanics (SharedDefines.h): CHARM 1, DISARM 3, FEAR 5, ROOT 7, SILENCE 9, SLEEP 10, STUN 12, KNOCKOUT 14, POLYMORPH 17, BANISH 18, SHACKLE 20, HORROR 24, SAPPED 30. */
const M = { CHARM: 1, DISARM: 3, FEAR: 5, ROOT: 7, SILENCE: 9, SLEEP: 10, STUN: 12, KNOCKOUT: 14, POLYMORPH: 17, BANISH: 18, SHACKLE: 20, HORROR: 24, SAPPED: 30 } as const;
/** SPELL_AURA_MOD_TAUNT (SAD). */
const MOD_TAUNT = 11;

/** SpellInfo::GetAllEffectsMechanicMask (SI l.1926–1935): the spell's Mechanic and each effect's. */
function mechanicMask(r: SpellRecord): number {
  let mask = r.mechanic ? 1 << r.mechanic : 0;
  for (const e of r.effects) if (e.mechanic) mask |= 1 << e.mechanic;
  return mask >>> 0;
}

/**
 * GetDiminishingReturnsGroupForSpell (SpellMgr.cpp l.107–292) of a negative spell's record (a positive one has none, l.109–110; the caller
 * asks only for a negative one), `triggered` whether the cast is triggered by an aura (m_triggeredByAuraSpell, S l.3201).
 */
export function drGroupNameOf(id: number, r: SpellRecord, triggered: boolean): DrGroupName | null {
  if (r.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_TAUNT)) return "taunt";
  const [f0, f1, f2] = r.familyFlags;
  const icon = r.icon, visual = r.cast?.visual?.[0] ?? 0;
  switch (r.family) {
    case FAMILY.GENERIC:
      if (visual === 2816 && icon === 15) return "controlledStun";
      if (id === 47481) return "controlledStun";
      if (id === 7074) return null;
      break;
    case FAMILY.UNK1: return null;
    case FAMILY.MAGE:
      if (id === 12494 || id === 55080) return "root";
      if (icon === 2939 && visual === 9963) return "controlledStun";
      if (icon === 193) return "controlledRoot";
      if (f0 & 0x800000) return "dragonsBreath";
      break;
    case FAMILY.WARRIOR:
      if (f0 & 0x2) return "limitOnly";
      if (id === 23694) return "root";
      if (f0 & 0x01000000) return "charge";
      break;
    case FAMILY.WARLOCK:
      if ((f0 & 0x80000000) || (f1 & 0x200)) return "limitOnly";
      if (f1 & 0x10000000) return "fear";
      break;
    case FAMILY.DRUID:
      if (f0 & 0x20000) return "openingStun";
      if (f1 & 0x20) return "cyclone";
      if (f0 & 0x200) return "controlledRoot";
      if (f0 & 0x400) return "limitOnly";
      if (id === 45334) return null;
      break;
    case FAMILY.ROGUE:
      if (f0 & 0x8) return "disorient";
      if (f0 & 0x1000000) return "fear";
      if (f0 & 0x400) return "openingStun";
      if (icon === 163) return "limitOnly";
      break;
    case FAMILY.HUNTER:
      if ((f0 & 0x400) && icon === 538) return "limitOnly";
      if ((f0 & 0x40000) && icon === 132) return "scatterShot";
      if (visual === 7484 && icon === 20) return "entrapment";
      if ((f1 & 0x1000) && icon === 1721) return "disorient";
      if (f0 & 0x8) return "disorient";
      break;
    case FAMILY.PALADIN:
      if (f0 & 0x100000) return "limitOnly";
      if ((f1 & 0x804000) && icon === 309) return "fear";
      break;
    case FAMILY.SHAMAN:
      if (f2 & 0x4000) return "controlledRoot";
      break;
    case FAMILY.DEATHKNIGHT:
      if (icon === 2797) return "disorient";
      if ((f0 & 0x10000000) && icon === 2285) return "limitOnly";
      break;
  }
  const m = mechanicMask(r);
  const has = (x: number) => (m & (1 << x)) !== 0;
  if (has(M.CHARM)) return "mindControl";
  if (has(M.SILENCE)) return "silence";
  if (has(M.SLEEP)) return "sleep";
  if (has(M.SAPPED) || has(M.POLYMORPH) || has(M.SHACKLE)) return "disorient";
  if (has(M.KNOCKOUT) && icon !== 292) return "disorient";
  if (has(M.DISARM)) return "disarm";
  if (has(M.FEAR)) return "fear";
  if (has(M.STUN)) return triggered ? "stun" : "controlledStun";
  if (has(M.BANISH)) return "banish";
  if (has(M.ROOT)) return triggered ? "root" : "controlledRoot";
  if (has(M.HORROR)) return "horror";
  return null;
}

/** GetDiminishingReturnsGroupType (l.294–311). */
function typeOf(group: DrGroupName): DrGroup["type"] {
  switch (group) {
    case "taunt": case "controlledStun": case "stun": case "openingStun": case "cyclone": case "charge": return "all";
    case "limitOnly": return "none";
    default: return "player";
  }
}

/** IsDiminishingReturnsGroupDurationLimited (l.379–401). */
const LIMITED: ReadonlySet<DrGroupName> = new Set(["banish", "controlledStun", "controlledRoot", "cyclone", "disorient", "entrapment", "fear", "horror", "mindControl", "openingStun", "root", "stun", "sleep", "limitOnly"]);

/** GetDiminishingReturnsLimitDuration (l.324–377): the family cases, else 10 s; 0 for a group not limited. */
function limitOf(group: DrGroupName, r: SpellRecord): number {
  if (!LIMITED.has(group)) return 0;
  const [f0, f1, f2] = r.familyFlags;
  switch (r.family) {
    case FAMILY.DRUID: if (f0 & 0x400) return 40_000; break;
    case FAMILY.HUNTER: if (f1 & 0x1000) return 6_000; if (f0 & 0x400) return 120_000; break;
    case FAMILY.PALADIN: if (f0 & 0x4) return 6_000; break;
    case FAMILY.WARLOCK:
      if (f1 & 0x8000000) return 6_000;
      if (f2 & 0x800) return 12_000;
      if (f1 & 0x200) return 120_000;
      if (f0 & 0x400000) return 12_000;
      break;
  }
  return 10_000;
}

/** A spell's group, type and limit (the record's), or null for DIMINISHING_NONE. */
export function drGroupForSpell(id: number, triggered: boolean): DrGroup | null {
  const r = recordOf(id);
  if (!r) throw new Error(`spell ${id}: its diminishing group needs its record (not exported)`);
  const group = drGroupNameOf(id, r, triggered);
  return group === null ? null : { group, type: typeOf(group), limit: limitOf(group, r) };
}

/**
 * The groups of the spells the tests name (kept for them): each one the record's, as drGroupForSpell gives it for a cast not triggered by an
 * aura. Hammer of Justice 10308 controlledStun (mechanic 12, l.282–283), Psychic Scream 10890 fear (l.278–279), Entangling Roots 53308
 * controlledRoot (the druid flags, l.187–190), Cyclone 33786 cyclone (l.184–186), Shield of the Templar's silence 63529 silence (rogue
 * family without a rogue case, mechanic 9, l.269–270), Death Coil 47860 horror (its effect 1's mechanic 24, l.288–289).
 */
export const DR_GROUPS: Readonly<Record<number, DrGroup>> = new Proxy({} as Record<number, DrGroup>, {
  get: (_t, key) => (typeof key === "string" && /^\d+$/.test(key) ? drGroupForSpell(Number(key), false) ?? undefined : undefined),
});

/** The control auras: MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12, MOD_ROOT 26, MOD_SILENCE 27. */
const CONTROL_TYPES: ReadonlySet<number> = new Set([5, 7, 12, 26, 27]);
/** GetDiminishingReturnsMaxLevel (l.313–322): DIMINISHING_LEVEL_IMMUNE, 3, for every group but the taunt. */
const MAX_LEVEL = 3;
/** GetDiminishing's reset (U l.11431): more than 15 s after the group's last aura went. */
const RESET_MS = 15_000;
/** ApplyDiminishingToDuration's mods by level (U l.11516–11530): 1, 0.5, 0.25, 0 (immune). */
const LEVEL_MOD = [1, 0.5, 0.25, 0];
/** CREATURE_FLAG_EXTRA_ALL_DIMINISH (CreatureData.h l.66). */
const ALL_DIMINISH = 0x00100000;

/** A player, or a pet (its owner a player: GetOwner, IsCharmedOwnedByPlayerOrPlayer). */
const playerSide = (u: Unit): boolean => u.kind === "player" || u.kind === "pet";
/** A creature with CREATURE_FLAG_EXTRA_ALL_DIMINISH (diminishes as a player); a module creature's template flags. */
const allDiminish = (world: World, u: Unit): boolean => !playerSide(u) && unitDef(world, u) !== undefined && (creatureOf(world, u).flagsExtra & ALL_DIMINISH) !== 0;

/**
 * What a hit's diminishing is (S l.3200–3221, l.3265–3297), for an aura of spell `spell` from `caster` (the original caster: a trap's is its
 * hunter, l.3213–3214) on `victim`, or null when it has none: no aura effect, the victim the caster (l.3205), a negative spell's group none,
 * a creature caster (l.3215: no increment from an NPC; its level read on a player victim is not built, an error when the victim holds one).
 * - `increments`: the victim's level goes up (l.3209–3219): type ALL on any unit; type PLAYER on a player, a player's pet or an
 *   ALL_DIMINISH creature;
 * - `mods`: the level's mod applies to the duration (U l.11504–11530): the same units;
 * - the limit (U l.11469–11478): a player or pet (or ALL_DIMINISH) victim of a player or pet.
 * The taunt group on a creature (its own mods with OBEYS_TAUNT_DIMINISHING_RETURNS, U l.11483–11503) is not built: null (GAPS.md).
 */
export interface DrHit { dr: DrGroup; increments: boolean; mods: boolean; limit: number }
export function drHitOf(world: World, caster: Unit, victim: Unit, spell: SpellInfo, positive: boolean, triggered: boolean): DrHit | null {
  if (caster === victim || positive) return null;
  const dr = drGroupForSpell(spell.id, triggered);
  if (!dr) return null;
  if (!playerSide(caster)) {
    if (victim.diminishing?.[dr.group]?.hitCount) throw new Error(`spell ${spell.id}: ${caster.name}'s (a ${caster.kind}'s) control on ${victim.name} at diminishing level ${victim.diminishing[dr.group]!.hitCount} (U l.11458–11535) is not built`);
    return null;
  }
  if (dr.group === "taunt" && !playerSide(victim)) return null;
  const asPlayer = playerSide(victim) || allDiminish(world, victim);
  const counts = dr.type === "all" || (dr.type === "player" && asPlayer);
  return { dr, increments: counts, mods: counts, limit: asPlayer ? dr.limit : 0 };
}

/** Whether a record holds a control aura (the old player-on-player check, kept for the callers that ask). */
export const isControlSpell = (id: number): boolean => (recordOf(id)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && CONTROL_TYPES.has(e.aura));

/** Unit::GetDiminishing (U l.11418–11442) at `at`: the level this hit takes; a group left alone more than 15 s starts again. */
function levelOf(victim: Unit, group: string, at: number): number {
  const entry = victim.diminishing?.[group];
  if (!entry || !entry.hitCount || !entry.hitTime) return 0;
  if (entry.stack === 0 && at - entry.hitTime > RESET_MS) { entry.hitCount = 0; return 0; }
  return entry.hitCount;
}

/** Unit::IncrDiminishing (U l.11444–11456): one level up to the maximum; a new entry starts at level 2 with its time. */
function increment(victim: Unit, group: string, at: number): void {
  const table = (victim.diminishing ??= {});
  const entry = table[group];
  if (!entry) { table[group] = { hitCount: 1, hitTime: at, stack: 0 }; return; }
  if (entry.hitCount < MAX_LEVEL) entry.hitCount += 1;
}

/**
 * A control's hit (S l.3200–3221): its level (GetDiminishing, read for every victim), then the victim's increment when the hit counts.
 * The duration a hit gives (S l.3271–3281, ApplyDiminishingToDuration U l.11458–11535): at most the limit, times the level's mod when it
 * applies, as int32. A mod of 0 is immune (S l.3286–3297): no aura, a SPELL_MISS_IMMUNE when every effect is an aura.
 */
export function diminishHit(victim: Unit, hit: DrHit, at: number): { mod: number; limit: number } {
  const level = levelOf(victim, hit.dr.group, at);
  if (hit.increments) increment(victim, hit.dr.group, at);
  return { mod: hit.mods ? LEVEL_MOD[level]! : 1, limit: hit.limit };
}

/** Whether `caster`'s control `spell` would find `victim` at its group's immune level at `at` (diminishHit's mod 0), without raising it. */
export function diminishedToImmune(world: World, caster: Unit, victim: Unit, spell: SpellInfo, at: number): boolean {
  const hit = drHitOf(world, caster, victim, spell, false, false);
  return hit !== null && hit.mods && LEVEL_MOD[levelOf(victim, hit.dr.group, at)] === 0;
}

/** The duration after the cap and the level's mod (U l.11469–11478, l.11533). */
export function diminishedDuration(duration: number, d: { mod: number; limit: number }): number {
  const capped = d.limit > 0 && duration > d.limit ? d.limit : duration;
  return Math.trunc(capped * Math.fround(d.mod));
}

/**
 * UnitAura::_ApplyForTarget's ApplyDiminishingAura (SA l.2901–2908, U l.11537–11556): a new aura of a group (SetDiminishGroup, S l.3299: every
 * aura whose spell has one) counts on its holder's entry of the group, when it has one (a creature's PLAYER-type group never makes one).
 */
export function registerDiminished(victim: Unit, aura: Aura, group: string): void {
  aura.dr = group;
  const entry = victim.diminishing?.[group];
  if (entry) entry.stack += 1;
}

// UnitAura::_UnapplyForTarget (SA l.2910–2917, U l.11545–11552): the aura gone, the group's entry counts one less when it counts any; at 0 the
// time is kept for the 15 s reset.
auraHooks.on((_world: World, unit: Unit, aura: Aura, applied: boolean, at: number) => {
  if (applied || aura.dr === undefined) return;
  const entry = unit.diminishing?.[aura.dr];
  if (!entry || entry.stack === 0) return;
  entry.stack -= 1;
  if (entry.stack === 0) entry.hitTime = at;
});
