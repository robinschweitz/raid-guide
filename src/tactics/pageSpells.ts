// The spells whose names and icons the tactics editor loads from the gateway (Spell.dbc in the page's locale): the boss
// module's (names.ts spellsNamed and its vocabulary), the tanks' defensives, and the rotations' (S1d): every kit spell,
// every name a rotation may use (character/specs.ts KITS, ROTATION_SPELLS) and every {spell:…} in the rotations' notes; for
// the meter, the spells the kits' scripts cast (scripts/casts.ts SCRIPT_CASTS: Death Coil's damage 47632) and a melee spec's
// white swing, Auto Attack 6603 (S2c1 Task 12: Valdris's); what any class and role would bring that S5a does not build (S5a3: the
// results' `Not built` line).
// A name not loaded is an error in the page (decision 10), so tests/tactics-meter-spells.test.ts checks that every spell a
// player's damage names is here.

import type { BossModule } from "../engine/boss.ts";
import { spellsNamed } from "../engine/names.ts";
import { builtinSpells } from "./builtinWords.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { KITS, MELEE_SPECS, ROTATION_SPELLS, specKey, specsOf } from "../engine/character/specs.ts";
import { SCRIPT_CASTS } from "../engine/spells/scripts/casts.ts";
import { AUTO_ATTACK } from "../engine/spells/melee.ts";
import { ROTATION_SOURCES } from "../engine/rotations.ts";
import { isServerOnlySpell, notBuiltOf, providerDebuffSpells, recordIds, recordOf, spellInfo } from "../engine/spells/data.ts";
import { CLASS_ROLES } from "../engine/raid.ts";
import { BLESSING_SPELLS, EXHAUSTION, FOCUS_MAGIC, HEROISM, JUDGEMENT_DEBUFFS } from "../engine/character/providers.ts";

/** The Icons key of a spell's icon (the rotation list, the meter). */
export const spellIconKey = (spell: number): string => `spell:${spell}`;

/**
 * The client spell a server-only aura (data.ts isServerOnlySpell) is named by: the kit spell whose CasterAuraSpell it is
 * (Spell::CheckCast S l.6003–6004). Rune Strike's window 56817 has no row in the client's Spell.dbc; the client shows it only
 * as Rune Strike 56815 becoming usable, so the page names it "{Rune Strike} usable" (rotationWords.ts). Undefined for a spell
 * the client has; an error for a server-only spell that is no kit spell's caster aura (the page has no name for it).
 */
export function usableSpellOf(aura: number): number | undefined {
  if (!isServerOnlySpell(aura)) return undefined;
  const of = [...new Set(Object.values(KITS).flat())].filter((id) => spellInfo(id).cast.casterAuraSpell === aura);
  if (of.length !== 1) throw new Error(`the server-only spell ${aura} is the caster aura of ${of.length} kit spells; the page names it by exactly one`);
  return of[0];
}

/**
 * Every spell the rotations and the meter's caster lines can name. An aura a rotation reads that the client lacks (Rune
 * Strike's window) is named by its client spell (usableSpellOf); the notes name client spells only
 * (tests/pages-server-only-spells.test.ts).
 */
export function rotationSpells(): number[] {
  const ids = new Set<number>([...Object.values(KITS).flat(), ...Object.values(ROTATION_SPELLS).flatMap((names) => Object.values(names).map((id) => usableSpellOf(id) ?? id)),
    ...Object.values(SCRIPT_CASTS).flat().filter(meterNames), ...(MELEE_SPECS.size ? [AUTO_ATTACK] : [])]);
  for (const raw of Object.values(ROTATION_SOURCES)) for (const m of JSON.stringify(raw).matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1]));
  return [...ids];
}

/**
 * Whether the meter may name a script's cast: a client spell, or a server-only one (no client record) that neither damages nor heals, which
 * the meter never shows (the immune shield marker 61988, PAL l.1102–1104, S6a Task 10); a server-only cast that damages or heals has no name
 * to show: an error.
 */
function meterNames(id: number): boolean {
  if (!isServerOnlySpell(id)) return true;
  if (spellInfo(id).effects.some((e) => DAMAGE_OR_HEAL.includes(e.effect))) throw new Error(`the script cast ${id} is server-only and damages or heals: the meter has no client name for it`);
  return false;
}

/** The effects that damage or heal (SharedDefines.h SpellEffects: school damage, health leech, heal, weapon damage, normalized weapon damage, ...), as meterNames reads them. */
const DAMAGE_OR_HEAL = [2, 9, 10, 17, 31, 58, 67, 121, 136];
/** TARGET_UNIT_TARGET_ENEMY (SharedDefines.h Targets 6): a spell at an enemy, whose resist or immunity the meter's miss line names. */
const UNIT_TARGET_ENEMY = 6;
/**
 * Every client spell of the exported records that damages or heals, or lands on an enemy: a proc of a talent, a rune or an item (Razor Frost
 * 50401, its Frost Vulnerability 51714 missed at an immune target, Wild Quiver's Auto Shot 53254; 13 Dec 2026: the bot rotations' runners),
 * which the meter can name though no kit or script lists it. One with a mechanic can also be missed by an immunity to that mechanic, at
 * oneself too: Combat Potency's energy 35548 (mechanic 11, snare) under Vanish's 18461 (IsImmunedToSpell, Unit.cpp l.9845–9853).
 */
export const procSpells = (): number[] => recordIds().filter((id) => !isServerOnlySpell(id)
  && (!!recordOf(id)!.mechanic || recordOf(id)!.effects.some((e) => DAMAGE_OR_HEAL.includes(e.effect) || e.target === UNIT_TARGET_ENEMY)));

/** What any class and role would bring that S5a does not build (data.ts notBuiltOf): the batch line names them (S5a3 Task 14). */
export const notBuiltSpells = (): number[] => Object.entries(CLASS_ROLES).flatMap(([cls, roles]) => roles.flatMap((role) => specsOf(cls, role).flatMap((spec) => notBuiltOf(specKey(cls, role, spec)).map((n) => n.spell))));

/**
 * The raid buffs' view's spells (the playbook's `buffs`, S5b Task 30): the Greater and small blessings' first ranks (providers.ts
 * BLESSING_SPELLS), the judgements' debuffs, Focus Magic, Heroism and Exhaustion (the Heroism rule).
 */
export const raidBuffSpells = (): number[] => [...Object.values(BLESSING_SPELLS).flatMap((b) => [b.greater, b.small]), ...Object.values(JUDGEMENT_DEBUFFS).map((j) => j.debuff),
  FOCUS_MAGIC, HEROISM, EXHAUSTION];

/**
 * Every spell the page names for this boss. The provider debuffs (data.ts providerDebuffSpells, as the HUD's actionBar.ts hudSpells):
 * since S6c1 a runner paladin's real hits bring his (Vindication 26017, Heart of the Crusader, Judgements of the Just), so the meter's
 * miss line can name one.
 */
export function pageSpells(module: BossModule): number[] {
  return [...new Set([...spellsNamed(module), ...Object.values(module.spells), ...DEFENSIVE_SPELLS, ...rotationSpells(), ...notBuiltSpells(), ...raidBuffSpells(),
    ...providerDebuffSpells(), ...procSpells(), ...builtinSpells(), ...Object.values(KITS).flat()])];
}
