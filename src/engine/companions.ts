// The players' own creatures for the views: which creature a pet, guardian or totem is. The engine fights with their data alone; the views
// look their model up by the entry (training/companions.ts).

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Unit } from "./types.ts";
import { petDataOf } from "./spells/data.ts";
import { summonStateOf } from "./spells/summonData.ts";
import { PETS } from "./pet.ts";

/**
 * The creature a hunter's wolf was tamed from [I]: the Sinewy Wolf 31233 (creature_template: family wolf, tameable, level 78, spawned in
 * Northrend). The pet's stats do not depend on it (pet_levelstats is one row for every hunter pet, Pet.cpp l.1117).
 */
export const HUNTER_WOLF = 31233;

export const isCompanion = (unit: Unit): boolean => unit.kind === "pet" || unit.kind === "totem";

/** A companion's creature_template entry. */
export function companionEntry(unit: Unit): number {
  const summon = summonStateOf(unit);
  if (summon) return summon.entry;
  const kind = unit.ai.petKind as string | undefined, def = kind === undefined ? undefined : PETS[kind];
  if (!def) throw new Error(`${unit.name}: a companion of no known kind`);
  return petDataOf(def.data).entry ?? HUNTER_WOLF;
}

/**
 * Their names: creature_template.name and creature_template_locale's deDE (AzerothCore's world database, data/sql/base/db_world). The Treant 1964
 * has no deDE row [I: as in English]. A hunter's wolf bears his family's name, the client's default for a tamed pet, the same in both languages.
 */
const NAMES: Readonly<Record<number, Record<ClientLocale, string>>> = {
  416: { enGB: "Imp", deDE: "Wichtel" }, 417: { enGB: "Felhunter", deDE: "Teufelsjäger" }, 510: { enGB: "Water Elemental", deDE: "Wasserelementar" },
  17252: { enGB: "Felguard", deDE: "Teufelswache" }, 37994: { enGB: "Water Elemental", deDE: "Wasserelementar" }, 26125: { enGB: "Risen Ghoul", deDE: "Auferstandener Ghul" },
  [HUNTER_WOLF]: { enGB: "Wolf", deDE: "Wolf" }, 1964: { enGB: "Treant", deDE: "Treant" }, 19668: { enGB: "Shadowfiend", deDE: "Schattengeist" },
  24207: { enGB: "Army of the Dead Ghoul", deDE: "Ghul aus der Armee der Toten" }, 27829: { enGB: "Ebon Gargoyle", deDE: "Schwarzer Gargoyle" },
  29264: { enGB: "Spirit Wolf", deDE: "Geisterwolf" }, 31216: { enGB: "Mirror Image", deDE: "Spiegelbild" }, 5913: { enGB: "Tremor Totem", deDE: "Totem des Erdstoßes" },
  6112: { enGB: "Windfury Totem", deDE: "Totem des Windzorns" }, 10467: { enGB: "Mana Tide Totem", deDE: "Totem der Manaflut" },
  15447: { enGB: "Wrath of Air Totem", deDE: "Totem des stürmischen Zorns" }, 30654: { enGB: "Totem of Wrath IV", deDE: "Totem des Ingrimms IV" },
  31129: { enGB: "Strength of Earth Totem VIII", deDE: "Totem der Erdstärke VIII" }, 31133: { enGB: "Flametongue Totem VIII", deDE: "Totem der Flammenzunge VIII" },
  31165: { enGB: "Searing Totem X", deDE: "Totem der Verbrennung X" }, 31167: { enGB: "Magma Totem VII", deDE: "Totem des glühenden Magmas VII" },
  31176: { enGB: "Stoneskin Totem X", deDE: "Totem der Steinhaut X" }, 31185: { enGB: "Healing Stream Totem IX", deDE: "Totem des heilenden Flusses IX" },
  31190: { enGB: "Mana Spring Totem VIII", deDE: "Totem der Manaquelle VIII" },
};

/** A companion's name in the reader's language; one without a name here is an error. */
export function companionName(unit: Unit, locale: ClientLocale): string {
  const entry = companionEntry(unit), name = NAMES[entry]?.[locale];
  if (!name) throw new Error(`creature ${entry}: a companion without a name in ${locale} (engine/companions.ts)`);
  return name;
}
