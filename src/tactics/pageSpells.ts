// The spells whose names and icons the tactics editor loads from the gateway (Spell.dbc in the page's locale): the boss
// module's (names.ts spellsNamed and its vocabulary), the tanks' defensives, and the rotations' (S1d): every kit spell,
// every name a rotation may use (character/specs.ts KITS, ROTATION_SPELLS) and every {spell:…} in the rotations' notes; for
// the meter, the spells the kits' scripts cast (scripts/casts.ts SCRIPT_CASTS: Death Coil's damage 47632) and a melee spec's
// white swing, Auto Attack 6603 (S2c1 Task 12: Valdris's).
// A name not loaded is an error in the page (decision 10), so tests/tactics-meter-spells.test.ts checks that every spell a
// player's damage names is here.

import type { BossModule } from "../engine/boss.ts";
import { spellsNamed } from "../engine/names.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { KITS, MELEE_SPECS, ROTATION_SPELLS } from "../engine/character/specs.ts";
import { SCRIPT_CASTS } from "../engine/spells/scripts/casts.ts";
import { AUTO_ATTACK } from "../engine/spells/melee.ts";
import { ROTATION_SOURCES } from "../engine/rotations.ts";

/** The Icons key of a spell's icon (the rotation list, the meter). */
export const spellIconKey = (spell: number): string => `spell:${spell}`;

/** Every spell the rotations and the meter's caster lines can name. */
export function rotationSpells(): number[] {
  const ids = new Set<number>([...Object.values(KITS).flat(), ...Object.values(ROTATION_SPELLS).flatMap((names) => Object.values(names)),
    ...Object.values(SCRIPT_CASTS).flat(), ...(MELEE_SPECS.size ? [AUTO_ATTACK] : [])]);
  for (const raw of Object.values(ROTATION_SOURCES)) for (const m of JSON.stringify(raw).matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1]));
  return [...ids];
}

/** Every spell the page names for this boss. */
export function pageSpells(module: BossModule): number[] {
  return [...new Set([...spellsNamed(module), ...Object.values(module.spells), ...DEFENSIVE_SPELLS, ...rotationSpells()])];
}
