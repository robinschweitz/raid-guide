// The start page's characters without the page (main.ts draws them with StartPage.ts): which specs it lists, in which order, and the
// playbook slot each one plays, itself or as a stand-in (raid.ts standInOf). Pure, so the tests can read it; the localized names and icons
// are the page's (ChrClasses.dbc, TalentTab.dbc by talentTabOf).

import { assignedSlots } from "../engine/director.ts";
import type { Playbook } from "../engine/playbook.ts";
import { DEFAULT_RAID, labStandInPool, raidOf, standInOf, withStandIn, sizedBook, type RaidMember, type RaidSize } from "../engine/raid.ts";
import type { Role } from "../engine/types.ts";
import { HUMAN_SPECS, SPECS, specKey, specKeyOf, specsOf } from "../engine/character/specs.ts";
import { talentTabOf } from "../engine/character/sheet.ts";

/**
 * The class and role pairs in the page's order (by role: tanks, ranged, melee, the hunter, healers), each with its GlobalStrings role word
 * and its class colour; every pair of SPECS must be here (startSpecs checks it). A pair's specs follow one another, the default first.
 */
const PAGE_PAIRS: readonly { role: Role; cls: string; word: "TANK" | "DAMAGER" | "HEALER" }[] = [
  { role: "tank", cls: "deathknight", word: "TANK" }, { role: "tank", cls: "paladin", word: "TANK" }, { role: "tank", cls: "warrior", word: "TANK" },
  { role: "tank", cls: "druid", word: "TANK" },
  { role: "ranged", cls: "mage", word: "DAMAGER" }, { role: "ranged", cls: "warlock", word: "DAMAGER" }, { role: "ranged", cls: "shaman", word: "DAMAGER" },
  { role: "ranged", cls: "priest", word: "DAMAGER" }, { role: "ranged", cls: "druid", word: "DAMAGER" },
  { role: "melee", cls: "deathknight", word: "DAMAGER" }, { role: "melee", cls: "warrior", word: "DAMAGER" }, { role: "melee", cls: "rogue", word: "DAMAGER" },
  { role: "melee", cls: "paladin", word: "DAMAGER" }, { role: "melee", cls: "shaman", word: "DAMAGER" }, { role: "melee", cls: "druid", word: "DAMAGER" },
  { role: "hunter", cls: "hunter", word: "DAMAGER" },
  { role: "healer", cls: "druid", word: "HEALER" }, { role: "healer", cls: "priest", word: "HEALER" }, { role: "healer", cls: "paladin", word: "HEALER" },
  { role: "healer", cls: "shaman", word: "HEALER" },
];

/** The classes' colours on the page (the client's RAID_CLASS_COLORS, as the page had them). */
const CLASS_COLORS: Readonly<Record<string, string>> = {
  deathknight: "#c41f3b", paladin: "#f58cba", warrior: "#c79c6e", druid: "#ff7d0a", mage: "#69ccf0", warlock: "#9482c9", shaman: "#0070de",
  priest: "#ffffff", rogue: "#fff569", hunter: "#abd473",
};

export interface StartSpec {
  role: Role;
  cls: string;
  /** The spec's name (specs.ts SpecDef.spec): the choice's `spec`, the address's `spec=`. */
  spec: string;
  /** Its key (specs.ts specKey): `class:role` for the pair's default, `class:role:spec` for another. */
  key: string;
  /** Its TalentTab.dbc order within the class (sheet.ts talentTabOf): the page's spec name and icon. */
  tab: number;
  /** GlobalStrings' role word. */
  word: "TANK" | "DAMAGER" | "HEALER";
  color: string;
  /** Its human HUD is built (specs.ts HUMAN_SPECS); else the page shows it as "soon". */
  human: boolean;
}

/**
 * Every spec of SPECS the page lists, in its order: each pair of PAGE_PAIRS, then its specs (specs.ts specsOf, the default first). A pair of
 * SPECS the page does not order is an error. `tabOf`: the spec's talent tree by key (a test passes its own for a spec without a build).
 */
export function startSpecs(tabOf: (key: string) => number = talentTabOf): StartSpec[] {
  const missing = Object.keys(SPECS).map((k) => k.split(":").slice(0, 2).join(":")).filter((pair) => !PAGE_PAIRS.some((p) => `${p.cls}:${p.role}` === pair));
  if (missing.length) throw new Error(`startCharacters.ts PAGE_PAIRS lacks ${[...new Set(missing)].join(", ")}`);
  return PAGE_PAIRS.flatMap(({ role, cls, word }) => specsOf(cls, role).map((spec) => {
    const key = specKey(cls, role, spec);
    const color = CLASS_COLORS[cls];
    if (color === undefined) throw new Error(`startCharacters.ts CLASS_COLORS has no ${cls}`);
    return { role, cls, spec, key, tab: tabOf(key), word, color, human: HUMAN_SPECS.has(key) };
  }));
}

/** A member's spec name (SpecDef.spec: its own or its pair's default). */
const specNameOf = (m: RaidMember): string => SPECS[specKeyOf(m)]!.spec;

/** A missing practice character can train solo, using the lab's own slots. Never edit its saved roster. By spec (specs.ts specKey). */
export function labChoices(book: Playbook): { member: RaidMember; slot: string }[] {
  const raid = raidOf(book, { tank: false });
  return DEFAULT_RAID.filter((m) => !raid.some((r) => specKeyOf(r) === specKeyOf(m))).flatMap((member) => {
    const slot = assignedSlots([member], book).get(member);
    return slot ? [{ member, slot }] : [];
  });
}

/**
 * The stand-in for a spec the raid does not hold (raid.ts standInOf [Fable, 11 Dec 2026]) and its slot: in the lab from the members
 * labChoices offers (the default raid's that the playbook's lacks), or the lab's raid when none has the role (raid.ts labStandInPool), in a
 * fight from the playbook's raid. `spec`: the spec's name; absent, the pair's default.
 */
export function standInChoice(book: Playbook, lab: boolean, cls: string, role: Role, spec?: string, size: RaidSize = 10) {
  const raid = raidOf(sizedBook(book, size), { tank: !lab }, size);
  const pool = lab ? labStandInPool(raid, role) : raid;
  const s = standInOf(pool, cls, role, spec);
  if (!s) return undefined;
  const members = lab ? [s.member] : withStandIn(raid, cls, role, spec);
  const slot = assignedSlots(members, book).get(lab ? s.member : members[s.index]!);
  return slot ? { ...s, slot } : undefined;
}

/**
 * The slot a spec plays in a playbook: its own member's (the raid's member of that class, role and spec; in the lab labChoices'), else a
 * stand-in's (standInChoice), with the member it replaces; undefined when neither has one.
 */
export function startSlot(book: Playbook, lab: boolean, cls: string, role: Role, spec: string, size: RaidSize = 10): { slot: string; replaced?: RaidMember } | undefined {
  const slots = [...assignedSlots(raidOf(sizedBook(book, size), { tank: !lab }, size), book)];
  const mine = (m: RaidMember) => m.cls === cls && m.role === role && specNameOf(m) === spec;
  const own = slots.find(([member]) => mine(member))?.[1] ?? (lab ? labChoices(book).find((c) => mine(c.member))?.slot : undefined);
  if (own !== undefined) return { slot: own };
  const stand = standInChoice(book, lab, cls, role, spec, size);
  return stand ? { slot: stand.slot, replaced: stand.replaced } : undefined;
}
