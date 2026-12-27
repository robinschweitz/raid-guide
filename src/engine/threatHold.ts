// The damage dealers' threat hold (the playbook's threatHold, playbook.ts ThreatHold): the one rule both kinds of bot follow,
// the models (bots.ts) and the spell runner's casters (casters.ts). mod-playerbots' threat strategy: ThreatMultiplier
// (PB Ai/Base/Strategy/ThreatStrategy.cpp l.12–37) sets an action's weight to 0 while the bot's threat value on its current
// target is 80 or more (l.32–34), and an AoE action's while its value over the attackers is 50 or more (l.25–30); the value is
// ThreatValue::Calculate (PB Ai/Base/Value/ThreatValues.cpp l.11–82): the bot's threat × 100 / the highest threat of a living
// tank of its group other than itself.
//
// Where ours differs from ThreatValue::Calculate (our choices, each where AzerothCore's arithmetic is undefined or would stop
// a target no tank hits):
// - a top tank with no threat on the target (l.66–81) never holds: PB answers 100 for a bot with none either while the target
//   is in combat (l.74–75), which would stop every bot but the first on a unit no tank hits (Marrowgar's Bone Spike), and
//   divides by zero for a bot with threat;
// - the value is not cut to a uint8 (l.81: a share above 255 % wraps in the conversion, undefined in C++);
// - a fleeing target (l.69–79) does not occur in the engine.

import type { Playbook, ThreatHold } from "./playbook.ts";
import { isHeroic, type Unit, type World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";
import { inWorld } from "./world.ts";
import { threatValue } from "./combat.ts";
import { isAttackable } from "./units.ts";
import { withinMeleeRange } from "./spells/reach.ts";
import { mechanicHolds } from "./builtin.ts";

/** The presets the tactics editor offers, by their names (labels.ts threat.presets words them). */
export type ThreatPreset = "mod-playerbots" | "none" | "classic";
export const THREAT_PRESETS: Readonly<Record<ThreatPreset, ThreatHold>> = {
  /** mod-playerbots' own: 80 %, AoE 50 %, against the top tank (ThreatStrategy.cpp l.28, l.33; ThreatValues.cpp l.51–64). */
  "mod-playerbots": { share: 0.8, aoeShare: 0.5, against: "topTank" },
  none: { off: true },
  /** The rule before the playbook field: 90 % of the tank's who the target attacks (bots.ts and casters.ts, S1c). */
  classic: { share: 0.9, aoeShare: 0.9, against: "victim" },
};
/** A playbook without the field follows this preset. */
export const ABSENT_THREAT_PRESET: ThreatPreset = "classic";
/**
 * A playbook the editor makes gets this preset. No page makes one yet: the tactics editor opens server/playbooks/<boss>.json
 * and answers a missing file with an error (src/tactics/main.ts); the file's maker writes `threatHold` from it.
 */
export const NEW_PLAYBOOK_THREAT_PRESET: ThreatPreset = "mod-playerbots";

/** The preset whose numbers a hold has, or null (its own numbers). */
export function presetOf(hold: ThreatHold): ThreatPreset | null {
  for (const [name, preset] of Object.entries(THREAT_PRESETS) as [ThreatPreset, ThreatHold][]) {
    if ("off" in preset ? "off" in hold : !("off" in hold) && preset.share === hold.share && preset.aoeShare === hold.aoeShare && preset.against === hold.against) return name;
  }
  return null;
}

/** Why a playbook's threatHold is not valid, or null. */
export function threatHoldProblem(hold: unknown): string | null {
  if (typeof hold !== "object" || hold === null) return "threatHold is not an object";
  const h = hold as Record<string, unknown>;
  if ("off" in h) return h["off"] === true && Object.keys(h).length === 1 ? null : "threatHold's off must be true and alone";
  const share = (key: string) => typeof h[key] === "number" && Number.isFinite(h[key]) && (h[key] as number) > 0 && (h[key] as number) <= 1;
  if (!share("share")) return "threatHold's share must be a number above 0, at most 1";
  if (!share("aoeShare")) return "threatHold's aoeShare must be a number above 0, at most 1";
  if (h["against"] !== "victim" && h["against"] !== "topTank") return `threatHold's against must be "victim" or "topTank"`;
  if (Object.keys(h).some((key) => !["share", "aoeShare", "against"].includes(key))) return "threatHold has fields other than share, aoeShare and against";
  return null;
}

/** The playbook's hold: its own, or the classic rule when it names none (or no playbook runs). Throws on a malformed field. */
export function threatHoldOf(book: Playbook | undefined): ThreatHold {
  const hold = book?.threatHold;
  if (hold === undefined) return THREAT_PRESETS[ABSENT_THREAT_PRESET];
  const problem = threatHoldProblem(hold);
  if (problem) throw new Error(`the playbook "${book!.boss}": ${problem}`);
  return hold;
}

/** The highest threat on `target` of a living tank of the raid other than `unit` (ThreatValues.cpp l.51–64), or null with none. */
function topTankThreat(world: World, unit: Unit, target: Unit): number | null {
  let top: number | null = null;
  for (const u of inWorld(world)) {
    if (u === unit || u.kind !== "player" || !u.alive || u.role !== "tank") continue;
    const threat = threatValue(target, u.id);
    if (top === null || threat > top) top = threat;
  }
  return top;
}

/** ThreatValue::Calculate's share as a fraction (l.81), 0 where it does not hold (a player target, no tank, a top tank at 0). */
function shareOfTop(world: World, unit: Unit, target: Unit, extra: number): number {
  if (target.kind === "player") return 0; // l.40–41
  const top = topTankThreat(world, unit, target);
  if (top === null || top <= 0) return 0; // l.66–67; l.74–75 not followed (the header)
  return (threatValue(target, unit.id) + extra) / top;
}

/**
 * A damage dealer's threat on a boss no tank can taunt back, as his hold counts it: without Fade's 10 s of less (MOD_TOTAL_THREAT, combat.ts
 * threatValue), which come back at its end (23 Dec 2026: Shadow Priests faded a second after Lady Deathwhisper's barrier broke, cast on at
 * the low value and stood at 130 % of the tank as it ran out) [I].
 */
const lastingThreat = (target: Unit, unit: Unit): number => Math.max(threatValue(target, unit.id), target.threat[unit.id] ?? 0);

/**
 * Whether `unit` needs its threat drop on `target`, which does not attack it yet. At a boss no tank can taunt back: once a tank has threat on
 * her and the unit's lasting one is over `share` of it (23 Dec 2026: at her barrier's break, with all threat at 0, the hold stops everyone, and
 * Soulshatter was gone before there was a threat to halve); else while its hold stops it.
 */
export function needsThreatDrop(world: World, unit: Unit, target: Unit, share?: number): boolean {
  if (!target.tauntImmune || target.target === null) return overThreat(world, unit, target, false, 0, false);
  const hold = threatHoldOf(world.playbook), top = topTankThreat(world, unit, target);
  const mine = lastingThreat(target, unit);
  return !("off" in hold) && top !== null && top > 0 && mine > DROP_FROM && mine > (share ?? hold.share) * top;
}
/**
 * Whether a melee damage dealer stops his weapon at a boss no tank can taunt back, as a raider does [I]: she is on him while his hold stops his
 * spells, or his lasting threat has reached the top living tank's. His swings alone took her from the tank (23 Dec 2026: at five Touches of
 * Insignificance Lady Deathwhisper's tank gains no threat until the next tank passes him; held at 90 % the melee swung on to 110 % and died one
 * after the other).
 */
export function restsWeapon(world: World, unit: Unit, target: Unit): boolean {
  if (unit.role === "tank" || !target.tauntImmune || target.target === null || "off" in threatHoldOf(world.playbook)) return false;
  if (target.target === unit.id && overThreat(world, unit, target, false)) return true;
  const top = topTankThreat(world, unit, target);
  return top !== null && top > 0 && lastingThreat(target, unit) >= top;
}
/** The threat a drop is worth at such a boss [I]: in the first second after the break any share is reached with one hit. */
const DROP_FROM = 20_000;

/**
 * shareOfTop at a boss no tank can taunt back who has a victim: while no living tank has threat on her, everyone waits (l.74-75 answers 100
 * for a bot without threat while the target is in combat; 22 Dec 2026). Lady Deathwhisper's threat is reset as her barrier breaks, and
 * the first hits decided whom she ran to.
 */
function shareOfWalking(world: World, unit: Unit, target: Unit, extra: number, burst: boolean): number {
  const top = topTankThreat(world, unit, target);
  if (top !== null && top <= 0) return Infinity;
  // Nor the hit under way: the hold is asked before a cast, whose damage comes after it, with what it leaves burning. While it could take her
  // from the tank (ThreatMgr's 110 % in her melee range, else 130 %) the bot waits: a Fireball begun at the tank's first 2000 threat landed
  // for 20000 (22 Dec 2026).
  const melee = unit.role === "melee" || withinMeleeRange(target, unit);
  if (burst && top !== null && lastingThreat(target, unit) + extra + (unit.role === "melee" ? BURST.melee : BURST.other) > (melee ? 1.1 : 1.3) * top) return Infinity;
  return Math.max(shareOfTop(world, unit, target, extra), top === null ? 0 : (lastingThreat(target, unit) + extra) / top);
}
/** The threat of the hit under way [I]: from Lady Deathwhisper's 25 heroic (measured 22 Dec 2026, item level 264): a crit with its Ignite, a melee's GCD. */
const BURST = { melee: 30_000, other: 45_000 } as const;

/**
 * Whether this tank takes `target` over by threat alone: a boss no tank can taunt, and the playbook's taunt-at-stacks rule for this mode names
 * its slot (heroic Lady Deathwhisper: her Touch of Insignificance takes the threat of the one she hits; in Rising Gods' 25H logs the next
 * tank takes her after 4-12 applications, 40-130 s). Until 22 Dec 2026 only the models knew it: the runner's second tank waited at 90 % of the first's threat
 * for minutes, and every damage dealer with him.
 */
export function swapsByThreat(world: World, unit: Unit, target: Unit): boolean {
  if (target.tauntImmune !== true || !world.boss) return false;
  const kinds = bossOf(world.boss).mechanics, heroic = isHeroic(world), slot = world.run?.slotOf[unit.id] ?? "";
  return (world.playbook?.mechanics ?? []).some((rule) => kinds[rule.kind]?.rule === "taunt-at-stacks" && rule.slots.includes(slot)
    && (!rule.difficulty || (rule.difficulty === "heroic") === heroic) && mechanicHolds(world, rule, unit, target));
}

/**
 * Whether this enemy follows the one player its own spell chose, whatever anybody's threat (Professor Putricide's oozes, boss.ts "share" and
 * "outrun"): nobody holds back from it (24 Dec 2026: no tank has threat on the Gas Cloud, and the hold stopped the raid 77 % of the time).
 */
function followsOne(world: World, target: Unit): boolean {
  if (!world.boss || target.kind === "boss") return false;
  return Object.values(bossOf(world.boss).mechanics).some((d) => (d.rule === "share" || d.rule === "outrun") && d.hunters.includes(target.kind));
}

/**
 * Whether `unit` holds back from `target` by the playbook's threat hold: its threat on the target (plus `extra`, a model's
 * coming hit) is over the share of the reference's. `aoe`: the chosen action hits an area (aoeShare; with topTank also over
 * every enemy in combat with the raid, ThreatStrategy.cpp l.25–30 and ThreatValues.cpp l.13–29, besides the target's share,
 * l.32–34). `burst`: at a boss no taunt brings back, the hit under way counts too (shareOfWalking); a threat drop asks without it. "victim" compares with `>` (the classic rule); "topTank" holds from the share on (`threat >= 80`, l.28, l.33).
 */
export function overThreat(world: World, unit: Unit, target: Unit, aoe: boolean, extra = 0, burst = true): boolean {
  const hold = threatHoldOf(world.playbook);
  if ("off" in hold || followsOne(world, target)) return false;
  // An area spell at an add also hits a boss no tank can taunt back who walks about (Lady Deathwhisper in heroic once her barrier is
  // gone): it waits for the tanks' threat on her as well, as ThreatMultiplier weighs an area action by the bot's highest share over all
  // its attackers (ThreatStrategy.cpp l.25-30, ThreatValues.cpp l.13-29) (22 Dec 2026). Other bosses: the target alone, as before [I].
  if (aoe && hold.against === "victim" && unit.role !== "tank") {
    for (const enemy of inWorld(world)) {
      if (enemy !== target && enemy.tauntImmune && !followsOne(world, enemy) && enemy.alive && enemy.target !== null && enemy.kind !== "player" && shareOfWalking(world, unit, enemy, 0, burst) > hold.aoeShare) return true;
    }
  }
  if (hold.against === "victim") {
    const holder = target.target === null ? undefined : world.units[target.target];
    // A boss no tank can taunt back, on a damage dealer or healer (20 Dec 2026: heroic Lady Deathwhisper in her second phase): nobody who is no
    // tank goes on past the top living tank's share (ThreatValue::Calculate's own reference, the header), or the one she turned to would keep
    // her for good. In her first phase she has no victim (target null): no hold.
    if (target.tauntImmune && holder !== undefined && holder.role !== "tank" && unit.role !== "tank") {
      const share = shareOfWalking(world, unit, target, extra, burst);
      return share > hold.share || (aoe && share > hold.aoeShare);
    }
    if (holder?.role !== "tank" || holder === unit) return false;
    if (unit.role === "tank" && swapsByThreat(world, unit, target)) return false;
    // On a tank, too, the hit under way must not take a boss from him whom no taunt brings back.
    if (target.tauntImmune && unit.role !== "tank" && shareOfWalking(world, unit, target, extra, burst) === Infinity) return true;
    const mine = (target.tauntImmune && unit.role !== "tank" ? lastingThreat(target, unit) : threatValue(target, unit.id)) + extra, theirs = threatValue(target, holder.id);
    if (burst && unit.role !== "tank" && world.boss && bossOf(world.boss).targets.some((t) => t.unit === target.kind && t.tanksOnly)
      && mine + (unit.role === "melee" ? BURST.melee : BURST.other) > (unit.role === "melee" || withinMeleeRange(target, unit) ? 1.1 : 1.3) * theirs) return true;
    return mine > hold.share * theirs || (aoe && mine > hold.aoeShare * theirs);
  }
  // A tank never holds against the top tank: measured against the other tanks, the main tank itself would.
  if (unit.role === "tank") return false;
  if (shareOfTop(world, unit, target, extra) >= hold.share) return true;
  if (!aoe) return false;
  if (shareOfTop(world, unit, target, extra) >= hold.aoeShare) return true;
  for (const enemy of inWorld(world)) {
    if (enemy === target || !enemy.alive || enemy.kind === "player" || !isAttackable(world, enemy) || !enemy.threat.some((t) => t > 0)) continue;
    if (shareOfTop(world, unit, enemy, 0) >= hold.aoeShare) return true;
  }
  return false;
}
