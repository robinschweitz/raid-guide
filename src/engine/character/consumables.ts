// A raid's flask, food and potions by spec (the owner, 20 Dec 2026: "mache Fläschchen, Essen und Tränke"). Data only; src/engine/consumables.ts
// gives and drinks them, and tools/character-data.ts exports their spells and items.
//
// Which ones: what each spec used on Rising Gods (the uwu-logs kills cached by tools/uwu-fetch.ts, 1,017 characters, counted 20 Dec 2026):
// - food: Fish Feast's Well Fed 57399 is the commonest of every spec (hundreds; the strength, agility and armour penetration foods a few each);
// - flasks: the Frost Wyrm 53755 for the casters and healers (20 balance, 19 fire, 14 shadow, 7 restoration shaman …), Endless Rage 53760 for
//   the weapon users (19 retribution, 15 fury, 9 each hunter, rogue, unholy) and the bear (3 of 3), Stoneblood 53758 for the protection
//   paladin (4, Endless Rage 3) and the blood death knight (1 of 1);
// - potions: Speed 53908 (40 fury, 19 unholy, 17 demonology, 11 retribution, 10 rogue, 6 enhancement, 5 cat, 4 and more per hunter spec), Wild
//   Magic 53909 (32 fire, 24 shadow, 11 balance, 9 affliction, 4 elemental), Indestructible 53762 for the tanks (12 of the protection
//   paladin's 19, 3 death knight, 1 warrior). Fury also drank Indestructible before the pull as often as Speed (40): Speed here.
// - the second potion: seen 121 times, at 123 s after the pull in the median (half between 102 and 146 s); the first 0.9 s before it in the median.
// [I] A spec no log shows takes its class's or role's: frost and destruction Wild Magic, the frost death knight, arms, assassination and subtlety
// as their class, the protection warrior Stoneblood, the bear Indestructible (its one logged potion was Speed), every healer the Frost Wyrm.

/** item_template entries (acore_world, read 20 Dec 2026). */
export const POTION_ITEM = { speed: 40211, wildMagic: 40212, indestructible: 40093, runicMana: 33448, runicHealing: 33447 } as const;
/** The auras a character has before the pull: the flasks' spells and Fish Feast's Well Fed. */
export const FLASK = { frostWyrm: 53755, endlessRage: 53760, stoneblood: 53758 } as const;
export const FISH_FEAST = 57399;

/** `before`: drunk just before the pull; `fight`: the fight's one potion by its time; `mana`: the fight's potion is Runic Mana, at medium mana. */
export interface Consumables { flask: number; before?: number; fight?: number; mana?: true }

const weapons: Consumables = { flask: FLASK.endlessRage, before: POTION_ITEM.speed, fight: POTION_ITEM.speed };
const spells: Consumables = { flask: FLASK.frostWyrm, before: POTION_ITEM.wildMagic, fight: POTION_ITEM.wildMagic };
const tank: Consumables = { flask: FLASK.stoneblood, before: POTION_ITEM.indestructible, fight: POTION_ITEM.indestructible };
const healer: Consumables = { flask: FLASK.frostWyrm, mana: true };

/** By spec key (specs.ts specKey), the class and role's entry for every spec of it without one of its own. */
const BY_SPEC: Readonly<Record<string, Consumables>> = {
  "warrior:tank": tank, "paladin:tank": tank, "deathknight:tank": tank, "druid:tank": { ...tank, flask: FLASK.endlessRage },
  "warrior:melee": weapons, "paladin:melee": weapons, "hunter:hunter": weapons, "rogue:melee": weapons, "deathknight:melee": weapons, "shaman:melee": weapons, "druid:melee": weapons,
  "priest:healer": healer, "paladin:healer": healer, "shaman:healer": healer, "druid:healer": healer,
  "priest:ranged": spells, "shaman:ranged": spells, "mage:ranged": spells, "warlock:ranged": spells, "druid:ranged": spells,
  // Haste before spell power in the logs (17 Speed, 10 Wild Magic).
  "warlock:ranged:demonology": { flask: FLASK.frostWyrm, before: POTION_ITEM.speed, fight: POTION_ITEM.speed },
  // Wild Magic before the pull and Runic Mana in the fight (3 of 16 each, the mana at 101–126 s).
  "mage:ranged:arcane": { flask: FLASK.frostWyrm, before: POTION_ITEM.wildMagic, mana: true },
};

export function consumablesOf(key: string): Consumables {
  const c = BY_SPEC[key] ?? BY_SPEC[key.split(":").slice(0, 2).join(":")];
  if (!c) throw new Error(`the spec ${key} has no consumables (character/consumables.ts)`);
  return c;
}

/** The potions a character carries, a full stack of each (item_template.stackable 20): its spec's and the Runic Healing Potion. */
export function potionsOf(key: string): Readonly<Record<number, number>> {
  const c = consumablesOf(key);
  const own = [c.before, c.fight, c.mana ? POTION_ITEM.runicMana : undefined, POTION_ITEM.runicHealing].filter((x): x is NonNullable<typeof x> => x !== undefined);
  return Object.fromEntries(own.map((entry) => [entry, 20]));
}
