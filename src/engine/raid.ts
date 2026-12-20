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

/** The most a raid holds (the 10-player modes; 25-player raids come later). */
export const RAID_MAX = 10;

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


/** Why a raid cannot be fought, or null when it can; `tank: false` for a lab target (BossModule.lab), which needs none. */
export function raidProblem(raid: readonly RaidMember[], needs: { tank: boolean } = { tank: true }): string | null {
  if (raid.length === 0) return "the raid is empty";
  if (raid.length > RAID_MAX) return `the raid holds ${raid.length}, at most ${RAID_MAX}`;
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

/** The playbook's raid, checked; a raid that cannot be fought is an error, never another raid. */
export function raidOf(book: Playbook, needs: { tank: boolean } = { tank: true }): readonly RaidMember[] {
  const raid = book.raid ?? DEFAULT_RAID;
  const problem = raidProblem(raid, needs);
  if (problem) throw new Error(`playbook "${book.boss}": ${problem}`);
  return raid;
}

/**
 * The human's character in a class, role and spec the raid does not hold [Fable, 11 Dec 2026, provisional, docs/GAPS.md]: the last member of
 * that role plays it. Name, role and place stay, so the slot's playbook steps still apply and the raid keeps its size; class and spec change
 * (specs.ts SPECS by specKey). `spec`: the spec's name (SpecDef.spec); absent, the pair's default. A member of the same class and role in
 * another spec does not hold it: the last such member plays it in the chosen spec (its class and slot kept), before any other member of
 * the role; the raid's only shaman last of all. The member carries `spec` only for a spec other than the pair's default (RaidMember.spec). Null when the raid holds the spec
 * already (the human takes that member) or no member has the role; an unknown spec is an error.
 */
export function standInOf(raid: readonly RaidMember[], cls: string, role: Role, spec?: string): { index: number; member: RaidMember; replaced: RaidMember } | null {
  if (!CLASS_ROLES[cls]?.includes(role)) throw new Error(`a ${cls} cannot play ${role}`);
  const key = specKey(cls, role, spec);
  if (raid.some((m) => m.cls === cls && m.role === role && specKey(m.cls, m.role, m.spec) === key)) return null;
  const sameClass = raid.map((m) => m.cls === cls && m.role === role).lastIndexOf(true);
  // The raid keeps its one shaman, for Heroism (raidHeroism.ts; the owner, 20 Dec 2026: "immer einen Schamanen"), while another of the role can go.
  const oneShaman = cls !== "shaman" && raid.filter((m) => m.cls === "shaman").length === 1;
  const other = raid.map((m) => m.role === role && !(oneShaman && m.cls === "shaman")).lastIndexOf(true);
  const index = sameClass >= 0 ? sameClass : other >= 0 ? other : raid.map((m) => m.role).lastIndexOf(role);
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
