// The owner's playbook as the engine reads it: today's version 2 (server/playbooks/<boss>.json, made with
// the tactics editor). Version 3 (stages, mechanic rules, steps; docs/TRAINING-DESIGN.md §3) replaces
// it after the spike.

import { CLIENT_LOCALES, type ClientLocale } from "../locale/ClientLocale.ts";
import type { RaidMember } from "./raid.ts";

/**
 * The owner's own words (names and notes) in both of the product's languages. Both are required: a
 * page shows the reader's language and never falls back to the other (docs/SPEC-M1.md §2).
 */
export type Words = Record<ClientLocale, string>;

export interface Who { role?: string; index?: number; class?: string; name?: string }

/**
 * A member set of a healer slot's pool (S3c1, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "The pool"): the run's main tank
 * (RunState.mainTank, the raid's MEMBER_FLAG_MAINTANK), every tank, the whole raid, or raid subgroup N (Unit.group). The pool mirrors
 * mod-playerbots' "focus heal targets" (PB Ai/Base/Value/PartyMemberToHeal.cpp l.47–75): a set, not a ranking.
 */
/** `boss`: a boss the raid heals (Unit.raidUnit: Valithria Dreamwalker). */
export type HealPoolMember = "boss" | "mainTank" | "tanks" | "raid" | `group:${1 | 2 | 3 | 4 | 5}`;

export interface Slot {
  id: string;
  label?: Words;
  /** The editor's colour for the slot. */
  color?: string;
  who: Who;
  /** Whom a healer bot of the slot heals (healTarget.ts); absent: the whole raid. */
  healPool?: HealPoolMember[];
}

export interface Placement {
  mode: "fixed" | "boss" | "spread" | "stay" | "same" | "same-phase" | "pull" | "each";
  at?: [number, number];
  /** each: every member of the slot on its own fixed spot, in the slot's member order (one past the list takes the last). */
  spots?: [number, number][];
  /**
   * boss, spread: yards from him. pull: how far outside his aggro range the slot waits; it runs in so that it is in his range at the end of the pull
   * timer, which is the pull; 12 yd is what a Death Knight runs after his Army of the Dead (rotations/blood-dk.json: up 2 s before it). Absent with pull: it waits at the edge of his range and pulls from there (a boss whose fight an event begins).
   */
  distance?: number;
  angle?: number;
  radius?: number;
  center?: "point" | "boss";
  as?: string;
  phase?: string;
  react?: string;
  reactDistance?: number;
  holdBoss?: boolean;
  holdOff?: number;
  tolerance?: number;
  notes?: Words;
}

export interface Phase {
  id: string;
  label?: Words;
  /** What the stage is about, for the owner (not shown to players). */
  notes?: Words;
  when: string;
  difficulty?: "normal" | "heroic";
  /** storm-soon: seconds before the cast; pull: its length in seconds. */
  lead?: number;
  places: Record<string, Placement>;
}

/** One group of a gather rule: its place and its slots. */
export interface GatherGroup { at: [number, number]; slots: string[]; label?: Words }

/**
 * A mechanic rule (docs/TRAINING-DESIGN.md §3.1): it applies on top of any stage while its condition
 * holds, and wins over the stage's order (§2.4). `kind` names one of the boss module's rules
 * (BossModule.mechanics); Marrowgar's is the owner's (21 Nov 2026: "spikes not in the stack: the
 * ranged always go on them"):
 * - `far-spike`: a Bone Spike its slots cannot hit from their stage spot; they walk into reach of it,
 *   kill it, and go back to the stage's spot when it dies. Version 3 writes it as a `place` anchored on
 *   the spike plus a `target` order.
 */
export interface Mechanic {
  id: string;
  kind: string;
  /** The slots it moves (a bot's own slot, not one it copies with "same as"). */
  slots: string[];
  difficulty?: "normal" | "heroic";
  /** Only in raids of this size (as an own rule's `size`); absent: both. scenario.ts leaves the others out of the run's playbook. */
  size?: 10 | 25;
  /** taunt-at-stacks: at this many stacks the other tank taunts. shelter: from this many stacks on its slots hide. */
  stacks?: number;
  /**
   * crowd-control: the class whose members of the rule's slots control first (the owner's, 20 Dec 2026: the druids' Cyclone at Lady
   * Deathwhisper's mind-controlled); the others follow when none of it can. Absent: the slots' bots in unit order.
   */
  firstClass?: string;
  /** trap: how many seconds before the boss's timer the trap is laid. */
  lead?: number;
  /** share: so many share what comes down, the ranged and the healers before the melee, the nearest first; without it everybody does. */
  helpers?: number;
  /** taunt-near: how close (yd) a unit comes to its target before a tank taunts it. */
  distance?: number;
  /**
   * gather: the groups and where each gathers. A slot in several groups is shared out among them in raid order (its first members to the
   * first). Who holds the aura goes to a group without a holder when his own has another; a tank never does (gather.ts).
   */
  groups?: GatherGroup[];
  /** defensive-at-power: from this much of the boss's power on, his tank uses a defensive cooldown. */
  power?: number;
  /** heroism, divine-sacrifice, power-infusion, pain-suppression: the stage at whose first moment it is cast; absent: the pull. */
  stage?: string;
  /**
   * heroism, divine-sacrifice, power-infusion, pain-suppression: cast once the boss's health is at or below this percent (1–99); absent: no
   * health condition. defensive-at-power: the same limit, so that the cooldowns are kept for the end of the fight.
   */
  health?: number;
  /**
   * power-infusion, pain-suppression: whom it is cast at: a slot id (its first living member in raid order, the order ours) or "mainTank"
   * (S7c1 [Fable, 6 Dec 2026, Q3; correction 7; answer 2]).
   */
  target?: string;
  /** Further conditions of the owner's (as an own rule's), on top of the kind's own moment; `match`: how they combine. */
  when?: RuleCondition[];
  match?: "any";
  /** Numbers of the kind in place of its own (builtin.ts RULE_VALUES). */
  values?: Record<string, number>;
  /** The boss's spells (the module's names) and the adds it is about, in place of the kind's own (builtin.ts defOf). */
  spells?: string[];
  units?: string[];
  /** Switched off: it stays in the playbook, no run has it. */
  off?: true;
  /** Where the editor's list shows it (chapters.ts: the boss's chapters and the playbook's `sections`); absent: where its moment belongs. No run reads it. */
  shown?: string[];
  label?: Words;
  /** Shown to a player whom the rule moves. */
  notes?: Words;
}

/**
 * One condition of an own rule (ownRules.ts; docs/TRAINING-DESIGN.md §3.3). Spells, timers, units and counters are the boss module's names;
 * percents are 0–100; `atLeast` and `below` bound a value (either may be absent).
 */
export type RuleCondition =
  /** The boss casts this spell (a cast with a cast time, until it goes off). */
  | { if: "bossCasting"; spell: string }
  /** The boss holds this aura. */
  | { if: "bossAura"; spell: string }
  /** The boss's health in percent. */
  | { if: "bossHp"; atLeast?: number; below?: number }
  /** The boss's power (mana, Blood Power) in percent of its maximum. */
  | { if: "bossPower"; atLeast?: number; below?: number }
  /** The boss's timer fires within this many seconds. */
  | { if: "timer"; timer: string; within: number }
  /** At least this many units of this kind stand (default 1); `within`: only those at most this many yards from the bot. */
  | { if: "alive"; unit: string; atLeast?: number; within?: number }
  /** The bot itself holds this aura (a debuff the boss gives, a mark); `atLeast`: this many stacks of it. */
  | { if: "selfAura"; spell: string; atLeast?: number }
  /** At least this many living players hold this aura (default 1). */
  | { if: "raidAura"; spell: string; atLeast?: number }
  /** The bot's own health is below this percent. */
  | { if: "selfHp"; below: number }
  /** The health of the boss's target (the player he attacks: after a tank swap the other tank) is below this percent; never without one. */
  | { if: "bossTargetHp"; below: number }
  /** The mana of the living healer with the least (in percent of his maximum) is below this percent; never without a healer who uses mana. */
  | { if: "healerMana"; below: number }
  /** Whom the boss attacks: a tank, a player who is no tank, or this bot itself; never without a target. */
  | { if: "bossTarget"; who: "tank" | "noTank" | "self" }
  /** Seconds since the pull: from (inclusive) and to (exclusive). */
  | { if: "fightTime"; from?: number; to?: number }
  /** The playbook's stage is this one. */
  | { if: "stage"; stage: string }
  /** A count the boss module keeps (Marrowgar's charges). */
  | { if: "counter"; counter: string; atLeast?: number; below?: number };

/** What an own rule does while it holds. */
export type RuleAction =
  /** The rule's slots stand here instead of the stage's spot (fixed, boss, spread, each, stay). */
  | { move: Placement }
  /**
   * The rule's slots attack units of these kinds first, in this order. `each`: every member his own unit of a wave (the owner's Saurfang
   * tactic, 24 Dec 2026: fixed crossed beasts): by the members of his slot in raid order, the unit's place in its wave (UnitDef.places, from
   * 1); 0 or absent: any. Once his own is dead the next target rule or the kill order takes over.
   */
  | { target: string[]; each?: number[] }
  /**
   * A bot of the rule's slots whose kit holds the spell casts it once each time the conditions begin to hold; at itself, the boss, the
   * boss's target, the main tank (whoever plays for threat now), the next tank (`nextTank`: of the living tanks the boss does not attack, the
   * one with the most threat on it), the living healer with the least mana (`healerMana`, for Innervate: ownRules.ts), a fallen raid member (`fallen`, for a resurrection: ownRules.ts) or a slot's first living member (`slot:<id>`); or a unit of the boss module's kind: the nearest one
   * (`unit:<kind>`), or the nearest one whose victim is no tank (`loose:<kind>`). At a unit of a kind the rule comes again for each new
   * unit it picks. `first`: only the first who can; absent: each of them. `again`: as long as the conditions hold it casts each time the spell
   * is ready (not at a unit of a kind, which comes again by itself). `lacking`: only at a target without the caster's own aura of the spell,
   * or whose aura runs out within 2 s or can still stack (a heal over time kept up, 24 Dec 2026).
   */
  | { cast: number; at: "self" | "boss" | "bossTarget" | "mainTank" | "nextTank" | "healerMana" | "fallen" | `aura:${string}` | `slot:${string}` | `unit:${string}` | `loose:${string}`; casters?: "first" | "each"; again?: true; lacking?: true }
  /** The rule's slots leave this spell of their rotation out while it holds, before the pull too (23 Dec 2026). A cast rule's cast stays. */
  | { hold: number }
  /**
   * The rule's slots stop attacking the boss while it holds; other units they go on fighting (24 Dec 2026: before a phase change). A healer casts
   * nothing at all (25 Dec 2026: Sindragosa's Unchained Magic); `all`: neither does a damage dealer, at anybody.
   */
  | { rest: true; all?: true };

/** The owner's own rule (ownRules.ts): its conditions, its slots and what it does. */
export interface OwnRule {
  id: string;
  label?: Words;
  /** Shown to a player whom the rule concerns. */
  notes?: Words;
  difficulty?: "normal" | "heroic";
  /** Only in the 10- or the 25-player modes; absent: both. */
  size?: 10 | 25;
  /** How the conditions combine: all of them (the default) or any. */
  match?: "all" | "any";
  when: RuleCondition[];
  slots: string[];
  do: RuleAction;
  /** Switched off: it stays in the playbook, no run has it. */
  off?: true;
  /** Where the editor's list shows it (chapters.ts: the boss's chapters and the playbook's `sections`); absent: where its moment belongs. No run reads it. */
  shown?: string[];
}

/**
 * The owner's kill order (decision 5, 21 Nov 2026): the slots that hit units of this kind before the
 * boss, the first entry with a living unit in reach first. Absent: the boss module's default order
 * (BossModule.targets, by role).
 */
export interface TargetOrder {
  unit: string;
  slots: string[];
  /** Which of them first: the nearest (the default), or the farthest (crossed: a unit that turns on its hitter runs the longest way). */
  pick?: "nearest" | "farthest";
  /** No tank spends his taunt on it (boss.ts TargetRule.untaunted). */
  untaunted?: true;
  /** Several at once: `each`: the damage dealers of a role share them out; `together`: all at the same. Absent: as the boss module has it. */
  share?: "each" | "together";
  difficulty?: "normal" | "heroic";
  size?: 10 | 25;
  /** Only while these hold (as an own rule's). */
  when?: RuleCondition[];
  match?: "any";
  /** Switched off: it stays in the playbook, no run has it. */
  off?: true;
  /** Where the editor's list shows it (chapters.ts: the boss's chapters and the playbook's `sections`); absent: where its moment belongs. No run reads it. */
  shown?: string[];
}

/**
 * How far the damage dealers let their threat on their target rise against the tanks' before they hold back (mod-playerbots'
 * threat strategy, PB Ai/Base/Strategy/ThreatStrategy.cpp l.12–37). The rule lives once, in threatHold.ts overThreat:
 * - `share`: a bot holds while its threat on its target is above this share of the reference's (0–1);
 * - `aoeShare`: the same for an action that hits an area (a runner spell with an area target, cast.ts isAreaSpell; the models
 *   have no area action), PB's 50 % for ActionThreatType::Aoe (l.25–30);
 * - `against`: the reference. `"victim"`: the unit the target attacks, only while it is a tank (an area action is weighed on
 *   the target alone). `"topTank"`: the highest threat any living tank of the raid has on the target, whatever its victim
 *   (PB Ai/Base/Value/ThreatValues.cpp l.35–82); an area action also on every enemy in combat with the raid (the "aoe"
 *   qualifier over the attackers, l.13–29);
 * - `{ off: true }`: no hold at all.
 * Absent: threatHold.ts THREAT_PRESETS.classic (90 %, 90 %, the victim), the rule before the field.
 */
export type ThreatHold = { share: number; aoeShare: number; against: "victim" | "topTank" } | { off: true };

/** A blessing by its category (providers.ts BLESSING): the Greater or the small one of it. */
export type BlessingName = "might" | "wisdom" | "kings" | "sanctuary";
/** The judgement a paladin keeps on the boss (providers.ts JUDGEMENT_DEBUFFS); absent: Wisdom [Fable, S5b]. */
export type JudgementName = "wisdom" | "light";
/**
 * The raid's buffs the playbook chooses (stage S5b, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "S5b"), by raid member name:
 * - `blessings.greater[paladin][class]`: the Greater Blessing that paladin gives the class (TARGET_CHECK_RAID_CLASS, Spell.cpp
 *   l.9432–9434); a class absent: mod-playerbots' planner's (blessingPlan.ts);
 * - `blessings.small[member][paladin]`: the small blessing over that paladin's Greater one (group 1010, rule 2: the newer), or `none`
 *   (no small one, the planner's exception off); absent: the planner's;
 * - `judgements[paladin]`: its judgement; absent: Wisdom;
 * - `focusMagic[mage]`: the member its Focus Magic is on; absent: mod-playerbots' choice (raidChoices.ts focusMagicTargetOf).
 * Checked at the build (raidChoices.ts checkRaidBuffs).
 */
export interface RaidBuffPlan {
  blessings?: { greater?: Record<string, Record<string, BlessingName>>; small?: Record<string, Record<string, BlessingName | "none">> };
  judgements?: Record<string, JudgementName>;
  focusMagic?: Record<string, string>;
}

export interface Playbook {
  version?: number;
  /** The damage dealers' threat hold for this boss; absent: the classic rule (see ThreatHold). */
  threatHold?: ThreatHold;
  /** The raid's buffs the playbook chooses (RaidBuffPlan); absent: the defaults. */
  buffs?: RaidBuffPlan;
  /** The 25-player raid's buffs (raid.ts sizedBook); absent: the defaults. */
  buffs25?: RaidBuffPlan;
  /** The raid's setup for this boss in the 10-player modes (raid.ts); absent: the ten of before. */
  raid?: RaidMember[];
  /** The raid's setup for this boss in the 25-player modes (raid.ts); absent: raid.ts DEFAULT_RAID_25. */
  raid25?: RaidMember[];
  boss: string;
  middle: [number, number];
  /** Where the raid waits before the pull; the pull spot lies on the line from his spot to it. */
  entrance?: [number, number];
  allow?: string[];
  /** The raid's general habits (builtin.ts HABITS) switched off for this boss. */
  without?: string[];
  /** The owner's own groups of the editor's list, in their order; no run reads them. */
  sections?: { id: string; label: Words }[];
  hazards?: number[];
  slots: Slot[];
  phases: Phase[];
  mechanics?: Mechanic[];
  /** The owner's own rules (ownRules.ts), first to last: the first moving rule that holds wins. */
  rules?: OwnRule[];
  /** The kill order before the boss; absent: the boss module's. */
  targets?: TargetOrder[];
}

/** The playbook's entrance, or the room's main door when it names none. */
export function entranceOf(book: Playbook, room: { entrance: { x: number; y: number } }): { x: number; y: number } {
  return book.entrance ? { x: book.entrance[0], y: book.entrance[1] } : { ...room.entrance };
}

/**
 * The playbook's own words that lack a language (or are still a plain string), as paths such as
 * "slots.mt.label" or "phases.storm.places.ot.notes": empty when every name and note has both.
 */
export function missingWords(book: Playbook): string[] {
  const missing: string[] = [];
  const check = (words: unknown, path: string) => {
    if (words === undefined) return;
    const w = words as Partial<Words> | string;
    if (typeof w === "string" || CLIENT_LOCALES.some((locale) => typeof w[locale] !== "string")) missing.push(path);
  };
  for (const slot of book.slots) check(slot.label, `slots.${slot.id}.label`);
  for (const phase of book.phases) {
    check(phase.label, `phases.${phase.id}.label`);
    check(phase.notes, `phases.${phase.id}.notes`);
    for (const [slot, place] of Object.entries(phase.places)) check(place.notes, `phases.${phase.id}.places.${slot}.notes`);
  }
  for (const rule of book.mechanics ?? []) {
    check(rule.label, `mechanics.${rule.id}.label`);
    check(rule.notes, `mechanics.${rule.id}.notes`);
    for (const [i, group] of (rule.groups ?? []).entries()) check(group.label, `mechanics.${rule.id}.groups.${i}.label`);
  }
  for (const rule of book.rules ?? []) {
    check(rule.label, `rules.${rule.id}.label`);
    check(rule.notes, `rules.${rule.id}.notes`);
  }
  return missing;
}

/** Throws when a name or note lacks a language: a playbook is shown in either, never half. */
export function requireWords(book: Playbook): Playbook {
  const missing = missingWords(book);
  if (missing.length) throw new Error(`the playbook's names and notes need both enGB and deDE: ${missing.join(", ")}`);
  return book;
}
