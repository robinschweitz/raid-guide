// The aura frames' data (the training HUD's buffs and debuffs, 18 Dec 2026): which auras a unit shows the client, as BuffFrame, TargetFrame
// and our raid rows list them, with their time, count, dispel type and the client's time words. Pure: the HUD (Hud.ts) draws it.
//
// Sources:
// - Which auras the client gets: AuraApplication's slot only for Aura::CanBeSentToClient (SpellAuras.cpp l.53, l.1210–1213: not passive, or an
//   area aura, or SPELL_AURA_ABILITY_IGNORE_AURASTATE 262).
// - Helpful or harmful: the slot's AFLAG_NEGATIVE 0x80 (AuraApplication::_InitFlags SA l.124–159), which the client's UnitAura filter reads
//   (0x6147c0 → 0x72c9b0: HELPFUL takes the entries without bit 0x80 of the flags byte +0xc, HARMFUL those with it; read 18 Dec 2026).
// - The time words: FrameXML's SecondsToTimeAbbrev (UIParent.lua l.2335–2350) with GlobalStrings' DAY/HOUR/MINUTE/SECOND_ONELETTER_ABBR;
//   AuraButton_UpdateDuration (BuffFrame.lua) shows it white under BUFF_DURATION_WARNING_TIME 60 s, else in NORMAL_FONT_COLOR; under
//   BUFF_WARNING_TIME 31 s the button flashes (BuffFrame_OnUpdate, AuraButton_OnUpdate: BUFF_FLASH_TIME_ON/OFF 0.75 s, BUFF_MIN_ALPHA 0.3).
// - The debuff border: DebuffTypeColor (BuffFrame.lua l.23–29), by the spell's Dispel (Spell.dbc field 2) and SpellDispelType.dbc's
//   InternalName (field 20: 1 Magic, 2 Curse, 3 Disease, 4 Poison, the same in enGB and deDE, read 18 Dec 2026).

import type { Unit, World } from "../engine/types.ts";
import type { SpellRecord as ClientSpell } from "../gateway/SpellRecords.ts";
import { EFFECT, recordOf } from "../engine/spells/data.ts";
import { ALLY_TARGETS, isPositiveSpell, POSITIVITY_CHECKED } from "../engine/spells/procs.ts";
import { isAttackable } from "../engine/units.ts";
import { auraCount } from "./unitFrames.ts";

export type { ClientSpell };

/** SPELL_ATTR0_PASSIVE 0x40, SPELL_ATTR0_AURA_IS_DEBUFF 0x04000000 (SharedDefines.h). */
const PASSIVE = 0x40, AURA_IS_DEBUFF = 0x04000000;
/** The area aura effects (SpellInfo::HasAreaAuraEffect): APPLY_AREA_AURA_PARTY 35, _RAID 65, _PET 119, _FRIEND 128, _ENEMY 129, _OWNER 143. */
const AREA_AURA_EFFECTS: ReadonlySet<number> = new Set([35, 65, 119, 128, 129, 143]);
/** SPELL_AURA_ABILITY_IGNORE_AURASTATE 262, SPELL_AURA_PERIODIC_DAMAGE 3 (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262, PERIODIC_DAMAGE = 3;

/** One aura entry of a unit as the client holds it: its spell, its caster (null: none known), when it ends and its whole length (null: no time), its count. */
export interface HeldAura {
  spell: number;
  source: number | null;
  /** World ms it ends; null: no duration (the sheet's auras, an aura until cancelled). */
  until: number | null;
  /** Its whole duration in ms (Aura::m_maxDuration as applied); null: none known. */
  total: number | null;
  /** auraCount: the stacks or charges the server sends. */
  count: number;
}

/**
 * The unit's aura entries in the client's slot order, before the visibility test (visibleOnClient): the sheet's held auras first (the
 * character's own state and the raid's received buffs, applied before the fight and so in the lower slots; the caster of a received one is its
 * provider, of the others the unit), then its fight auras (Unit.auras) in their application order. A freed slot taken again by a later aura
 * (the AuraApplication constructor's first free slot, SA l.65–75) is not modelled: a fight aura always comes after the ones before it.
 */
export function heldAuras(unit: Unit): HeldAura[] {
  const out: HeldAura[] = [];
  for (const spell of unit.sheet?.auras ?? []) {
    if (unit.auras.some((a) => a.spell === spell)) continue;
    const received = unit.received?.find((r) => r.spell === spell);
    out.push({ spell, source: received ? received.from : unit.id, until: null, total: null, count: 0 });
  }
  for (const a of unit.auras) {
    const timed = Number.isFinite(a.until);
    const total = a.max !== undefined && a.max > 0 ? a.max : a.since !== undefined && timed ? a.until - a.since : null;
    out.push({ spell: a.spell, source: a.source, until: timed ? a.until : null, total: timed ? total : null, count: auraCount(a) });
  }
  return out;
}

/** Aura::CanBeSentToClient (SA l.1210–1213) from the client's record of the spell. */
export function visibleOnClient(record: ClientSpell): boolean {
  if (!(record.attributes & PASSIVE)) return true;
  return record.text.effects.some((e) => AREA_AURA_EFFECTS.has(e.effect) || e.aura === ABILITY_IGNORE_AURASTATE);
}

/**
 * Whether the aura is positive (its slot's AFLAG_POSITIVE; harmful otherwise). _InitFlags asks SpellInfo::IsPositiveEffect per effect of the
 * applied mask; we read the whole spell's positivity, as clientInput.ts positiveFlag does: for a spell the engine checked (procs.ts
 * POSITIVITY_CHECKED) its isPositiveSpell; for any other, the same rule over the client's record (SPELL_ATTR0_AURA_IS_DEBUFF, an
 * APPLY_AREA_AURA_ENEMY effect or a PERIODIC_DAMAGE aura at the caster are negative, else positive when every effect's targets are ally
 * targets, procs.ts ALLY_TARGETS). The rest of _IsPositiveEffect (SI l.3057–3262: aura types, the spell_custom_attr rows) is not read
 * for those: our reading, docs/GAPS.md.
 */
export function positiveAura(spell: number, record: ClientSpell): boolean {
  const own = recordOf(spell);
  if (own && POSITIVITY_CHECKED.has(spell)) return isPositiveSpell({ ...own, id: spell });
  if (record.attributes & AURA_IS_DEBUFF) return false;
  const effects = record.text.effects.map((e, i) => ({ ...e, target: record.implicitTargets[i] ?? 0, targetB: record.implicitTargetsB?.[i] ?? 0 }))
    .filter((e) => e.effect !== 0);
  if (effects.some((e) => e.effect === 129)) return false;
  if (effects.some((e) => e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_DAMAGE && e.target === 1)) return false;
  return effects.every((e) => ALLY_TARGETS.has(e.target) && (e.targetB === 0 || ALLY_TARGETS.has(e.targetB)));
}

/** An aura the frames show: the held entry with its record's verdicts. */
export interface ShownAura extends HeldAura { helpful: boolean; dispel: number }

/** A unit's shown auras split as UnitAura's HELPFUL and HARMFUL filters list them, and the spells whose client records are still to load. */
export interface UnitAuras { buffs: ShownAura[]; debuffs: ShownAura[]; missing: number[] }

/**
 * The unit's auras the client shows (heldAuras, visibleOnClient), helpful or harmful (positiveAura). `record(spell)`: the client's record,
 * undefined while it is not loaded (the spell goes to `missing`), null when the client's Spell.dbc has no row for it (a server-only spell:
 * UnitAura returns nothing for it, 0x6147c0's 0x4cfd20; it is left out).
 */
export function unitAuras(unit: Unit, record: (spell: number) => ClientSpell | null | undefined): UnitAuras {
  const out: UnitAuras = { buffs: [], debuffs: [], missing: [] };
  for (const held of heldAuras(unit)) {
    const r = record(held.spell);
    if (r === undefined) { if (!out.missing.includes(held.spell)) out.missing.push(held.spell); continue; }
    if (r === null || !visibleOnClient(r)) continue;
    const helpful = positiveAura(held.spell, r);
    (helpful ? out.buffs : out.debuffs).push({ ...held, helpful, dispel: r.dispel ?? 0 });
  }
  return out;
}

/** BUFF_MAX_DISPLAY 32, DEBUFF_MAX_DISPLAY 16, BUFFS_PER_ROW 8 (BuffFrame.lua l.15–17); MAX_TARGET_BUFFS 32, MAX_TARGET_DEBUFFS 16 (TargetFrame.lua l.10–11). */
export const BUFF_MAX_DISPLAY = 32, DEBUFF_MAX_DISPLAY = 16, BUFFS_PER_ROW = 8, MAX_TARGET_BUFFS = 32, MAX_TARGET_DEBUFFS = 16;

/** DebuffTypeColor (BuffFrame.lua l.23–29) by Spell.dbc's Dispel (SpellDispelType.dbc InternalName); any other type is "none". */
export function debuffColor(dispel: number): string {
  switch (dispel) {
    case 1: return "rgb(51,153,255)"; // Magic (0.20, 0.60, 1.00)
    case 2: return "rgb(153,0,255)"; // Curse (0.60, 0.00, 1.00)
    case 3: return "rgb(153,102,0)"; // Disease (0.60, 0.40, 0)
    case 4: return "rgb(0,153,0)"; // Poison (0.00, 0.60, 0)
    default: return "rgb(204,0,0)"; // none (0.80, 0, 0)
  }
}

/**
 * The client's format (Lua string.format's %d, %s, %.Nf and the positional %n$d of deDE's strings; %d cuts to an integer) and the plural
 * escape `|4singular:plural;` (deDE's DAY_ONELETTER_ABBR "%d |4Tag:Tage;"): the singular after a 1, else the plural. The escape's rule is the
 * font string's, not traced in Wow.exe; it is SpellText.ts's `$l` rule (the last number before it): docs/GAPS.md.
 */
export function clientFormat(pattern: string, ...args: (string | number)[]): string {
  let next = 0;
  const filled = pattern.replace(/%(?:(\d)\$)?(\.\d+)?([dsf])/g, (_, pos: string | undefined, precision: string | undefined, conv: string) => {
    const value = args[pos ? Number(pos) - 1 : next++];
    if (conv === "s") return String(value ?? "");
    const n = Number(value);
    return conv === "d" ? String(Math.trunc(n)) : n.toFixed(precision ? Number(precision.slice(1)) : 6);
  });
  let out = "";
  let at = 0;
  for (const m of filled.matchAll(/\|4([^:;]*):([^;]*);/g)) {
    out += filled.slice(at, m.index);
    const numbers = out.match(/\d+(?:[.,]\d+)?/g);
    out += numbers && Number(numbers.at(-1)!.replace(",", ".")) === 1 ? m[1] : m[2];
    at = m.index! + m[0].length;
  }
  return out + filled.slice(at);
}

/** One number in the client's format (clientFormat). */
export const formatCount = (pattern: string, n: number): string => clientFormat(pattern, n);

/** SecondsToTimeAbbrev (UIParent.lua l.2335–2350) formatted as SetFormattedText does: days, hours and minutes rounded up, seconds cut. */
export function timeAbbrev(strings: ReadonlyMap<string, string>, seconds: number): string {
  const [key, value] = seconds >= 86400 ? ["DAY_ONELETTER_ABBR", Math.ceil(seconds / 86400)] : seconds >= 3600 ? ["HOUR_ONELETTER_ABBR", Math.ceil(seconds / 3600)]
    : seconds >= 60 ? ["MINUTE_ONELETTER_ABBR", Math.ceil(seconds / 60)] : ["SECOND_ONELETTER_ABBR", seconds] as const;
  const pattern = strings.get(key);
  if (pattern === undefined) throw new Error(`GlobalStrings.lua has no ${key}`);
  return formatCount(pattern, value);
}

/** BUFF_WARNING_TIME 31 s, BUFF_DURATION_WARNING_TIME 60 s (BuffFrame.lua l.12–13). */
export const BUFF_WARNING_TIME = 31, BUFF_DURATION_WARNING_TIME = 60;

/**
 * BuffFrame's flash (BuffFrame_OnUpdate): BuffAlphaValue rises over BUFF_FLASH_TIME_ON 0.75 s and falls over BUFF_FLASH_TIME_OFF 0.75 s,
 * then (a × (1 − BUFF_MIN_ALPHA 0.3)) + 0.3; `ms` any running clock (the frame's start is the phase).
 */
export function buffFlashAlpha(ms: number): number {
  const t = (ms / 1000) % 1.5;
  const a = t < 0.75 ? t / 0.75 : (1.5 - t) / 0.75;
  return a * 0.7 + 0.3;
}

/**
 * The dispel types the human's own spells remove (SPELL_EFFECT_DISPEL 38's EffectMiscValue: DispelType), from the engine's records of his
 * bar's spells: his raid rows highlight a debuff of one of them.
 */
export function ownDispels(spells: readonly number[]): Set<number> {
  const out = new Set<number>();
  for (const spell of spells) for (const e of recordOf(spell)?.effects ?? []) if (e.effect === EFFECT.DISPEL) out.add(e.misc);
  return out;
}

/** At most this many debuffs on a raid row (our ElvUI-like choice: small). */
export const RAID_DEBUFFS = 3;

/**
 * A raid row's debuffs (our ElvUI-like raid frames; 3.3.5a's default raid frames show none, docs/BROWSER-TEXT.md): the member's harmful auras
 * that the human can dispel (`dispels`, ownDispels) or that an enemy cast (the boss's and his adds'; a friend's own debuffs, as Weakened
 * Soul or Sated, are left out), the dispellable first, then in slot order; at most RAID_DEBUFFS.
 */
export function raidDebuffs(world: World, debuffs: readonly ShownAura[], dispels: ReadonlySet<number>): (ShownAura & { mine: boolean })[] {
  const enemy = (source: number | null) => { const u = source === null ? undefined : world.units[source]; return u !== undefined && isAttackable(world, u); };
  const marked = debuffs.map((d) => ({ ...d, mine: d.dispel !== 0 && dispels.has(d.dispel) })).filter((d) => d.mine || enemy(d.source));
  return [...marked.filter((d) => d.mine), ...marked.filter((d) => !d.mine)].slice(0, RAID_DEBUFFS);
}
