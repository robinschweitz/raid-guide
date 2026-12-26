// The engine casts a boss's spell under its first id in every mode. The server casts the mode's own (SpellDifficulty.dbc), and for three
// of our bosses' spells that one looks different (its SpellVisual): the views look the look up under the mode's id. All the others of the
// fights look the same in the four modes (compared over SpellDifficulty.dbc and Spell.dbc, 26 Dec 2026).

import type { World } from "../engine/types.ts";

type Difficulty = World["difficulty"];

/** In the DBC's order: 10, 25, 10 heroic, 25 heroic. */
const ORDER: readonly Difficulty[] = ["10n", "25n", "10h", "25h"];
const VARIANTS: Readonly<Record<number, readonly [number, number, number, number]>> = {
  71544: [71544, 72010, 72011, 72012], // Lady Deathwhisper: Vengeful Blast
  69770: [69770, 71044, 71045, 71046], // Sindragosa: Backlash
  74802: [74802, 75874, 75875, 75876], // Halion: Consumption
};

/** The spell whose look `spell` has in this mode. */
export const looksLike = (spell: number, difficulty: Difficulty | undefined): number =>
  (difficulty && VARIANTS[spell]?.[ORDER.indexOf(difficulty)]) || spell;
