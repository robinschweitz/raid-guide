// How large a unit is (OBJECT_FIELD_SCALE_X), for the views: Unit::RecalculateObjectScale (Unit.cpp l.12828–12834) adds the held MOD_SCALE 61
// and MOD_SCALE_2 239 amounts, in percent, to its native size, at least 0.01 and a player's at least 0.1. Every creature of the fights has the
// native size 1 (creature_template_model.DisplayScale; creature_template has no other), the display's own scale is the client's (ModelTables.ts).
//
// The spell runner's auras carry their amounts (spells/scale.ts); a boss module's are named here with their percent a stack, from Spell.dbc
// (EffectBasePoints + 1 of the effect with aura 61). Growing also lengthens a creature's reach (Creature::SetObjectScale, Creature.cpp
// l.3591–3608): not built for the modules' creatures but Lady Deathwhisper's (docs/GAPS.md).

import { scalePercent } from "./spells/scale.ts";
import type { Unit } from "./types.ts";

/** Percent of size a stack, by aura. */
export const SIZES: Readonly<Record<number, number>> = {
  2825: 30, 32182: 30,                 // Bloodlust, Heroism
  28747: 15,                           // Frenzy: the Shambling Horrors (heroic)
  47008: 25,                           // Berserk: Festergut, Putricide, the Lich King
  55891: -99,                          // Flame Sphere Spawn Effect: Taldaram's balls start as a spark
  69166: 20, 71912: 20,                // Inhaled Blight
  69198: 100,                          // Raging Spirit Visual
  69638: 1,                            // Battle Fury: the gunships' captains
  70672: 10,                           // Gaseous Bloat: whom the gas cloud hunts, one stack less every 2 s
  70867: 30, 70879: 30,                // Essence of the Blood Queen, through the linked 70871 (spell_linked_spell)
  70900: 50,                           // Dark Transformation: the Deformed Fanatic
  70952: 20, 70981: 20, 70982: 20,     // Invocation of Blood: the prince with the orb
  71188: 25, 71193: 50, 71195: 75,     // Experienced, Veteran, Elite: the gunships' crew
  71756: 5,                            // Ball of Flames Proc: the inferno's 20 stacks, one less with each it burns
  72371: 1,                            // Blood Power: a percent for each point of Saurfang's energy
  72525: 150,                          // the crew's Berserk (heroic)
  72679: 50, 74318: 50,                // Harvested Soul: the Lich King
  72737: 20,                           // Saurfang's Frenzy
  72771: 50,                           // Scent of Blood: his Blood Beasts (heroic)
  75888: 25,                           // Awaken Flames: Halion's Living Embers
};
const BLOOD_POWER = 72371;

/** A unit's size; `def`: its kind's: the auras it always has and its own size (a game object's, gameobject_template). */
export function sizeOf(unit: Unit, def?: { auras?: readonly number[]; size?: (unit: Unit) => number }): number {
  const always = def?.auras, native = def?.size?.(unit) ?? 1;
  let percent = 0;
  if (always) for (const spell of always) percent += SIZES[spell] ?? 0;
  // Its death takes its auras from a creature (Unit::RemoveAllAurasOnDeath, Unit.cpp l.5423–5446): Saurfang's body is no larger for his Blood Power.
  if (unit.alive || unit.kind === "player") for (const aura of unit.auras) {
    const each = SIZES[aura.spell];
    percent += each === undefined ? scalePercent(aura) : each * (aura.spell === BLOOD_POWER ? unit.power ?? 0 : aura.stacks ?? 1);
  }
  return percent === 0 ? native : Math.max(unit.kind === "player" ? 0.1 : 0.01, native * (1 + percent / 100));
}
