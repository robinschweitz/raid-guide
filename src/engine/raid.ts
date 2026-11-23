// The raid of a run: the playbook's own setup (owner, 22 Nov 2026: "das Setup im Allgemeinen pro Boss
// anpassen") or the ten of before. Each member is a name, a class and a role; the groups take them by
// role (director.ts assign), the bots act by class (bots.ts tables, defensives.ts).

import type { Role } from "./types.ts";
import type { Playbook } from "./playbook.ts";
import { SPECS } from "./character/specs.ts";

/** `spec`: its spec (character/specs.ts), one per class and role for now; absent, the pair's. */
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

/** The ten of before (the module's Composition), with the owner's first characters among them. */
export const DEFAULT_RAID: readonly RaidMember[] = [
  { name: "Valdris", role: "tank", cls: "deathknight" },
  { name: "Durgur", role: "tank", cls: "paladin" },
  { name: "Stalorent", role: "healer", cls: "priest" },
  { name: "Khaonan", role: "healer", cls: "druid" },
  { name: "Almaamanar", role: "ranged", cls: "mage" },
  { name: "Ocnan", role: "hunter", cls: "hunter" },
  { name: "Teresa", role: "melee", cls: "rogue" },
  { name: "Stellena", role: "ranged", cls: "warlock" },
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
    if (m.spec !== undefined && m.spec !== SPECS[`${m.cls}:${m.role}`]?.spec) return `${m.name}: no spec "${m.spec}" for a ${m.cls} playing ${m.role}`;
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
