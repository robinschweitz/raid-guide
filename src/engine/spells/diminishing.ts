// Diminishing returns for a player's crowd control on a player (charmed runners Task 11) [Fable, 7 Dec 2026]: the PvP duration cap and the
// levels, from AzerothCore's SpellMgr.cpp (GetDiminishingReturnsGroupForSpell l.107–292, GetDiminishingReturnsGroupType l.294–311,
// GetDiminishingReturnsMaxLevel l.313–322, GetDiminishingReturnsLimitDuration l.324–377, IsDiminishingReturnsGroupDurationLimited l.379–401),
// Unit.cpp (GetDiminishing l.11418–11442, IncrDiminishing l.11444–11456, ApplyDiminishingToDuration l.11458–11535, ApplyDiminishingAura
// l.11537–11556) and Spell::DoSpellHitOnUnit (S l.3200–3221, l.3265–3324). A creature's control on a player stays without them (GAPS.md).

import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, recordOf, type SpellInfo } from "./data.ts";
import { auraHooks } from "./hooks.ts";

/** A diminishing group as the server names it, its type and whether a player's control in it is limited to 10 s at a player. */
export interface DrGroup { group: "controlledStun" | "controlledRoot" | "fear" | "cyclone" | "silence" | "horror"; type: "all" | "player"; limited: boolean }

const CONTROLLED_STUN: DrGroup = { group: "controlledStun", type: "all", limited: true };
const CONTROLLED_ROOT: DrGroup = { group: "controlledRoot", type: "player", limited: true };
const FEAR: DrGroup = { group: "fear", type: "player", limited: true };
const CYCLONE: DrGroup = { group: "cyclone", type: "all", limited: true };
const SILENCE: DrGroup = { group: "silence", type: "player", limited: false };
const HORROR: DrGroup = { group: "horror", type: "player", limited: true };

/**
 * The charm tables' control spells and their group (only these are exported [Fable, 7 Dec 2026]; tests/engine-charm-diminishing.test.ts reads
 * each against its record):
 * - Hammer of Justice 10308: no paladin case (l.234–242); Mechanic 12, stun, not triggered by an aura: CONTROLLED_STUN (l.282–283), type ALL
 *   (l.299).
 * - Psychic Scream 10890: no priest case; Mechanic 5, fear: FEAR (l.278–279), type PLAYER (l.309).
 * - Entangling Roots 53308: a druid spell with SpellFamilyFlags[0] & 0x200 (l.187–190): CONTROLLED_ROOT, type PLAYER.
 * - Cyclone 33786: a druid spell with SpellFamilyFlags[1] & 0x20 (l.184–186): CYCLONE, type ALL (l.302).
 * These four groups are duration limited (l.379–401), to 10 s (l.375: no family case of l.330–373 holds them).
 * - Shield of the Templar's silence 63529 (the silence primitive [Fable, 7 Dec 2026]): SpellFamilyName 8 (SPELLFAMILY_ROGUE) with SpellFamilyFlags
 *   all 0 and SpellIconID 3016, so no rogue case (l.199–214: Gouge, Blind, Cheap Shot by flags, Crippling Poison by icon 163); Mechanic 9, silence: DIMINISHING_SILENCE (l.269–270), type PLAYER (l.308–309), not duration limited (l.379–401:
 *   not listed). Triggered or not, the same group.
 * - Death Coil 47860 (the warlock's charm table, 17 Dec 2026): a warlock spell with SpellFamilyFlags [0x80000, 0, 0], so neither the curses'
 *   flags ([0] & 0x80000000, [1] & 0x200) nor Seduction's ([1] & 0x10000000) (l.169–178); no spell Mechanic, its effect 1's Mechanic 24
 *   MECHANIC_HORROR (GetAllEffectsMechanicMask, l.266), no earlier mechanic of l.267–287: DIMINISHING_HORROR (l.288–289), type PLAYER (the
 *   default, l.308–309), duration limited (l.390) to 10 s (l.376: none of the warlock cases of l.356–371 holds its flags).
 */
export const DR_GROUPS: Readonly<Record<number, DrGroup>> = { 10308: CONTROLLED_STUN, 10890: FEAR, 53308: CONTROLLED_ROOT, 33786: CYCLONE, 63529: SILENCE, 47860: HORROR };

/** The control auras whose spells need a group: MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12, MOD_ROOT 26, MOD_SILENCE 27. */
const CONTROL_TYPES: ReadonlySet<number> = new Set([5, 7, 12, 26, 27]);
/** GetDiminishingReturnsMaxLevel (l.313–322): DIMINISHING_LEVEL_IMMUNE, 3, for every group but the taunt. */
const MAX_LEVEL = 3;
/** GetDiminishing's reset (U l.11431): more than 15 s after the group's last aura went. */
const RESET_MS = 15_000;
/** GetDiminishingReturnsLimitDuration's default (l.375). */
const LIMIT_MS = 10_000;
/** ApplyDiminishingToDuration's mods by level (U l.11516–11530): 1, 0.5, 0.25, 0 (immune). */
const LEVEL_MOD = [1, 0.5, 0.25, 0];

/**
 * The group of a spell applied by `caster` to `victim`, or null when diminishing returns do not apply: both players, not itself (S l.3202:
 * `unit != m_caster`), the spell negative (l.109–110: a positive spell has none). A control spell (an aura of a control type) without an
 * exported group is an error, never "no diminishing" [Fable, 7 Dec 2026].
 */
export function drGroupOf(caster: Unit, victim: Unit, spell: SpellInfo, positive: boolean): DrGroup | null {
  if (caster.kind !== "player" || victim.kind !== "player" || caster === victim || positive) return null;
  const group = DR_GROUPS[spell.id];
  if (group) return group;
  const control = (recordOf(spell.id)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && CONTROL_TYPES.has(e.aura));
  if (control) throw new Error(`spell ${spell.id}: a player's control on a player without an exported diminishing group (spells/diminishing.ts DR_GROUPS)`);
  return null;
}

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
 * A control's hit (S l.3200–3221): its level, then the victim's increment (a player victim of a player caster: both types count, l.3209–3219).
 * The duration a hit gives (S l.3271–3281, ApplyDiminishingToDuration U l.11458–11535): at most 10 s for a limited group (both players,
 * l.11469–11478), times the level's mod, as int32. A mod of 0 is immune (S l.3286–3297): no aura, a SPELL_MISS_IMMUNE when every effect
 * is an aura.
 */
export function diminishHit(victim: Unit, dr: DrGroup, at: number): { mod: number; limit: number } {
  const level = levelOf(victim, dr.group, at);
  increment(victim, dr.group, at);
  return { mod: LEVEL_MOD[level]!, limit: dr.limited ? LIMIT_MS : 0 };
}

/** The duration after the cap and the level's mod (U l.11469–11478, l.11533). */
export function diminishedDuration(duration: number, d: { mod: number; limit: number }): number {
  const capped = d.limit > 0 && duration > d.limit ? d.limit : duration;
  return Math.trunc(capped * Math.fround(d.mod));
}

/** UnitAura::_ApplyForTarget's ApplyDiminishingAura (SA l.2901–2908, U l.11537–11556): a new aura of the group counts on its holder. */
export function registerDiminished(victim: Unit, aura: Aura, group: string): void {
  aura.dr = group;
  const entry = victim.diminishing?.[group];
  if (!entry) throw new Error(`${victim.name}: aura ${aura.spell} of diminishing group ${group} without its entry (IncrDiminishing before)`);
  entry.stack += 1;
}

// UnitAura::_UnapplyForTarget (SA l.2910–2917): the aura gone, the group's count goes down; at 0 the time is kept for the 15 s reset.
auraHooks.on((_world: World, unit: Unit, aura: Aura, applied: boolean, at: number) => {
  if (applied || aura.dr === undefined) return;
  const entry = unit.diminishing?.[aura.dr];
  if (!entry || entry.stack === 0) throw new Error(`${unit.name}: aura ${aura.spell} of diminishing group ${aura.dr} gone without its count`);
  entry.stack -= 1;
  if (entry.stack === 0) entry.hitTime = at;
});
