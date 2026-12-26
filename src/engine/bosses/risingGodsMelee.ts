// The bosses' melee DamageModifier on Rising Gods (World.profile "rising-gods") where the logs contradict AzerothCore's creature_template.
//
// How [I]: a boss's swings on each of its tanks (tools/uwu-calibrate.ts rawHit: blocked, absorbed and resisted damage added back; no crits, no
// hits during a tank's cooldowns) over the median share of a physical hit a tank of that raid takes (tankShares, Saurfang's Blood Nova: 10N
// 0.272, 25N 0.236, 10H 0.217, 25H 0.209), over the weapon's mean at modifier 1; the median of the tanks. The raid's attack-power debuffs make
// the swings smaller: the four cells the tool can calibrate directly (10H: Festergut 124.5, Rotface 155, Putricide 182 before his third phase, the Princes 141) lie
// 6–17 % above this estimate, so it is raised by 13 %. A value stands here only where it is more than 15 % off AzerothCore's, AzerothCore's
// lies outside the tanks' own range, and three tanks or more were seen. Halion 10N has one tank with 11 swings (about 156 against 71.7): the database's holds. Everywhere else the database's holds.
// Fixtures: tests/fixtures/uwu, November and December 2026.

import type { World } from "../types.ts";

type Mode = World["difficulty"];
export const RISING_GODS_MELEE: Record<string, Partial<Record<Mode, number>>> = {
  festergut: { "25h": 138 },
  rotface: { "10n": 109, "10h": 155, "25h": 169 },
  putricide: { "10n": 140, "10h": 189 }, // before his Mutated Strength (phase 3, +50 %)
  council: { "10n": 107, "25h": 197 },
  lanathel: { "10n": 121, "10h": 177 },
  sindragosa: { "10n": 101, "10h": 151, "25h": 268 },
  // Before the Twilight Realm opens: there his share of the body changes what he deals.
  halion: { "10h": 250, "25h": 326 },
  // His Soul Reaper is half a swing that no armour lessens: 27600 in 10N, 54100 in 25N and 55000 in 10H at the median of 43, before a tank's own 13 %
  // (stance or presence, Blessing of Sanctuary), give 152, 297 and 302 under the raid's debuffs, 13 % more without them.
  lichking: { "10n": 172, "25n": 336, "10h": 341 },
};

/** The boss's modifier in this world: Rising Gods' where the logs give one, else the database's. */
export const meleeModifier = (world: World, boss: string, database: Record<Mode, number>): number =>
  (world.profile === "rising-gods" ? RISING_GODS_MELEE[boss]?.[world.difficulty] : undefined) ?? database[world.difficulty];
