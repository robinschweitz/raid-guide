// The raid of a run: the playbook's own setup (owner, 22 Nov 2026: "das Setup im Allgemeinen pro Boss
// anpassen") or the ten of before. Each member is a name, a class and a role; the groups take them by
// role (director.ts assign), the bots act by class (bots.ts tables, defensives.ts).

import type { Role } from "./types.ts";
import type { Playbook } from "./playbook.ts";
import { specKey, specKeyOf } from "./character/specs.ts";

/** `spec`: its spec's name (character/specs.ts SpecDef.spec, keyed by specKey); absent, the pair's default. */
export interface RaidMember { name: string; cls: string; role: Role; spec?: string }

/** The roles each class can play in WotLK (the hunter role is the hunter's alone: its own groups and trap). */
export const CLASS_ROLES: Readonly<Record<string, readonly Role[]>> = {
  warrior: ["tank", "melee"],
  paladin: ["tank", "healer", "melee"],
  hunter: ["hunter"],
  rogue: ["melee"],
  priest: ["healer", "ranged"],
  deathknight: ["tank", "melee"],
  shaman: ["healer", "melee", "ranged"],
  mage: ["ranged"],
  warlock: ["ranged"],
  druid: ["tank", "healer", "melee", "ranged"],
};

/** A raid's size: the 10- or the 25-player modes (World.difficulty's number). */
export type RaidSize = 10 | 25;
/** The raid's size for a difficulty ("10n", "10h", "25n", "25h"). */
export const sizeOf = (difficulty: string): RaidSize => (difficulty.startsWith("25") ? 25 : 10);
/** The most a raid of the 10-player modes holds. */
export const RAID_MAX = 10;
/** The most a raid of a size holds. */
export const raidMax = (size: RaidSize): number => size;

/**
 * The ten of before (the module's Composition), with the owner's first characters among them, and since 20 Dec 2026 always a shaman for Heroism
 * (the owner; raidHeroism.ts): Naraya, Elemental, in the Affliction Warlock Stellena's place. Measured over 10-player heroic's three bosses, six seeds
 * each, against the five other swaps (docs/NIGHT-REPORT.md): the most kills, and the first characters stay. The golden runs keep the old ten
 * (tests/golden/marrowgar.playbook.json `raid`).
 */
export const DEFAULT_RAID: readonly RaidMember[] = [
  { name: "Valdris", role: "tank", cls: "deathknight" },
  { name: "Durgur", role: "tank", cls: "paladin" },
  { name: "Stalorent", role: "healer", cls: "priest" },
  { name: "Khaonan", role: "healer", cls: "druid" },
  { name: "Almaamanar", role: "ranged", cls: "mage" },
  { name: "Ocnan", role: "hunter", cls: "hunter" },
  { name: "Teresa", role: "melee", cls: "rogue" },
  { name: "Naraya", role: "ranged", cls: "shaman" },
  { name: "Kalexand", role: "melee", cls: "deathknight" },
  { name: "Yegos", role: "ranged", cls: "druid" },
];

/**
 * The 25-player modes' raid (owner, 21 Dec 2026: "25iger fertig machen, also mit 25 bots"): the ten above and fifteen more, from Rising Gods'
 * 25-player kills of the three bosses (data/uwu-cache, tools/uwu-rotations.ts kills(); read 21 Dec 2026):
 * - 2 tanks, 6 healers, 17 damage dealers: of the 20 kills whose fixture holds 25 players, /top lists the players who dealt damage; the
 *   unlisted players plus the listed healers, less the tanks /top does not list (two tanks a kill), are 4–8 healers, median 6.
 * - the healers by /top's healers a kill: Holy Paladin 1.00, Restoration Shaman 0.69, Discipline 0.44, Restoration Druid 0.25, Holy Priest
 *   0.08; six in that ratio is 2, 2, 1, 1 (the ten's Discipline Priest and Restoration Druid kept);
 * - the damage dealers by /top a kill (36 kills): Fury 2.56, Fire 2.03, Balance 1.89, Shadow 1.78, Retribution 1.50, Unholy 0.97,
 *   Marksmanship 0.92, Demonology 0.86, Combat 0.78, Affliction 0.67, Enhancement, Elemental and Feral 0.47 each, the rest below 0.25.
 *   Seventeen by the largest remainders, with the ten's Elemental and Frost DK kept in place of a second Retribution and a tie of 0.47:
 *   Fury 3, Fire 2, Balance 2, Shadow 2, Retribution 1, Unholy 1, Frost DK 1, Marksmanship 1, Demonology 1, Affliction 1, Combat 1,
 *   Elemental 1.
 * The fifteen's names are ours (no player's). The subgroups are five in the raid's order (scenario.ts); the order is ours [I].
 */
export const DEFAULT_RAID_25: readonly RaidMember[] = [
  ...DEFAULT_RAID,
  { name: "Brisella", role: "healer", cls: "paladin" },
  { name: "Galdrin", role: "healer", cls: "paladin" },
  { name: "Nimrael", role: "healer", cls: "shaman" },
  { name: "Hesparo", role: "healer", cls: "shaman" },
  { name: "Aldrevan", role: "melee", cls: "warrior" },
  { name: "Corvenn", role: "melee", cls: "warrior" },
  { name: "Morthen", role: "melee", cls: "warrior" },
  { name: "Jorundel", role: "melee", cls: "paladin" },
  { name: "Dunmara", role: "melee", cls: "deathknight", spec: "unholy" },
  { name: "Ilvaine", role: "ranged", cls: "mage" },
  { name: "Lunvarra", role: "ranged", cls: "druid" },
  { name: "Edrith", role: "ranged", cls: "priest" },
  { name: "Kesmira", role: "ranged", cls: "priest" },
  { name: "Fenwyck", role: "ranged", cls: "warlock", spec: "demonology" },
  { name: "Orsolde", role: "ranged", cls: "warlock" },
];

/** A size's default raid. */
export const defaultRaid = (size: RaidSize): readonly RaidMember[] => (size === 25 ? DEFAULT_RAID_25 : DEFAULT_RAID);
/** The playbook's field that holds a size's raid. */
export const raidField = (size: RaidSize): "raid" | "raid25" => (size === 25 ? "raid25" : "raid");
/**
 * The playbook as a run of a size reads it: for 25 its raid25 and buffs25 in the places of raid and buffs (the 25-player raid's names and
 * paladins differ, so its blessings, judgements and Focus Magic are its own). The engine reads `raid` and `buffs` only; a run's playbook is
 * this view (scenario.ts). For 10 the playbook itself.
 */
export function sizedBook(book: Playbook, size: RaidSize): Playbook {
  if (size === 10) return book;
  const { raid25, buffs25, raid: _raid, buffs: _buffs, ...rest } = book;
  return { ...rest, ...(raid25 ? { raid: raid25 } : {}), ...(buffs25 ? { buffs: buffs25 } : {}) };
}
/** A sized playbook's raid (sizedBook), unchecked: its own, or the size's default. */
export const bookRaid = (book: Playbook, size: RaidSize = 10): readonly RaidMember[] => book.raid ?? defaultRaid(size);

/** Why a raid cannot be fought, or null when it can; `tank: false` for a lab target (BossModule.lab), which needs none. */
export function raidProblem(raid: readonly RaidMember[], needs: { tank: boolean } = { tank: true }, size: RaidSize = 10): string | null {
  if (raid.length === 0) return "the raid is empty";
  if (raid.length > raidMax(size)) return `the raid holds ${raid.length}, at most ${raidMax(size)}`;
  const names = new Set<string>();
  for (const m of raid) {
    if (!m.name.trim()) return "a member has no name";
    if (names.has(m.name)) return `${m.name} is in the raid twice`;
    names.add(m.name);
    const roles = CLASS_ROLES[m.cls];
    if (!roles) return `${m.name}: no class "${m.cls}"`;
    if (!roles.includes(m.role)) return `${m.name}: a ${m.cls} cannot play ${m.role}`;
    try { specKey(m.cls, m.role, m.spec); } catch { return `${m.name}: no spec "${m.spec}" for a ${m.cls} playing ${m.role}`; }
  }
  if (needs.tank && !raid.some((m) => m.role === "tank")) return "the raid has no tank";
  return null;
}

/** A sized playbook's raid (sizedBook) of its size, checked; a raid that cannot be fought is an error, never another raid. */
export function raidOf(book: Playbook, needs: { tank: boolean } = { tank: true }, size: RaidSize = 10): readonly RaidMember[] {
  const raid = bookRaid(book, size);
  const problem = raidProblem(raid, needs, size);
  if (problem) throw new Error(`playbook "${book.boss}": ${problem}`);
  return raid;
}

/**
 * The human's character in a class, role and spec the raid does not hold [Fable, 11 Dec 2026, provisional, docs/GAPS.md]: the last member of
 * that role plays it. Name, role and place stay, so the slot's playbook steps still apply and the raid keeps its size; class and spec change
 * (specs.ts SPECS by specKey). `spec`: the spec's name (SpecDef.spec); absent, the pair's default. A member of the same class and role in
 * another spec does not hold it: the last such member plays it in the chosen spec (its class and slot kept), before any other member of
 * the role; the raid's only shaman last of all. A raid without a hunter (Professor Putricide's ten) gives a hunter the place of a ranged dealer, by the same rules (24 Dec 2026). The member carries `spec` only for a spec other than the pair's default (RaidMember.spec). Null when the raid holds the spec
 * already (the human takes that member) or no member has the role to give; an unknown spec is an error.
 */
export function standInOf(raid: readonly RaidMember[], cls: string, role: Role, spec?: string): { index: number; member: RaidMember; replaced: RaidMember } | null {
  if (!CLASS_ROLES[cls]?.includes(role)) throw new Error(`a ${cls} cannot play ${role}`);
  const key = specKey(cls, role, spec);
  if (raid.some((m) => m.cls === cls && m.role === role && specKey(m.cls, m.role, m.spec) === key)) return null;
  const sameClass = raid.map((m) => m.cls === cls && m.role === role).lastIndexOf(true);
  // The raid keeps its one shaman, for Heroism (raidHeroism.ts; the owner, 20 Dec 2026: "immer einen Schamanen"), while another of the role can go.
  const oneShaman = cls !== "shaman" && raid.filter((m) => m.cls === "shaman").length === 1;
  const from = role === "hunter" && !raid.some((m) => m.role === role) ? "ranged" : role;
  const other = raid.map((m) => m.role === from && !(oneShaman && m.cls === "shaman")).lastIndexOf(true);
  const index = sameClass >= 0 ? sameClass : other >= 0 ? other : raid.map((m) => m.role).lastIndexOf(from);
  if (index < 0) return null;
  const replaced = raid[index]!;
  const named = key === specKey(cls, role) ? {} : { spec: spec! };
  return { index, member: { name: replaced.name, cls, role, ...named }, replaced };
}

/**
 * The members a lab stand-in comes from (the start page's standInChoice): the default raid's members whose spec (class, role and spec,
 * specs.ts specKey) the lab's raid lacks (its labChoices); when none of them has the role, the lab's raid itself [Fable, 11 Dec 2026]: the
 * Protection Warrior replaces the dummy's last tank, Durgur, as in a fight. By role, never by class.
 */
export function labStandInPool(labRaid: readonly RaidMember[], role: Role): readonly RaidMember[] {
  const pool = DEFAULT_RAID.filter((m) => !labRaid.some((r) => specKeyOf(r) === specKeyOf(m)));
  return pool.some((m) => m.role === role) ? pool : labRaid;
}

/** The raid with standInOf's member in its place; the raid itself when there is none. */
export function withStandIn(raid: readonly RaidMember[], cls: string, role: Role, spec?: string): readonly RaidMember[] {
  const s = standInOf(raid, cls, role, spec);
  return s ? raid.map((m, i) => (i === s.index ? s.member : m)) : raid;
}
