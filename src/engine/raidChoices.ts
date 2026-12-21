// The playbook's raid buff choices (playbook.ts RaidBuffPlan, stage S5b): their names, their check at the build, and the defaults that
// read the raid. The planner that applies the blessings is blessingPlan.ts; raidBuffs.ts gives the rest.

import type { BlessingName, JudgementName, Playbook } from "./playbook.ts";
import type { RaidMember } from "./raid.ts";
import { raidOf, type RaidSize } from "./raid.ts";
import { BLESSING, JUDGEMENT_DEBUFFS, type BlessingCategory } from "./character/providers.ts";

/** The playbook's blessing names by category (providers.ts BLESSING). */
export const BLESSING_BY_NAME: Readonly<Record<BlessingName, BlessingCategory>> = { might: BLESSING.MIGHT, wisdom: BLESSING.WISDOM, kings: BLESSING.KINGS, sanctuary: BLESSING.SANCTUARY };
export const BLESSING_NAMES = Object.keys(BLESSING_BY_NAME) as BlessingName[];
/** The judgements the playbook offers (providers.ts JUDGEMENT_DEBUFFS). */
export const JUDGEMENT_NAMES = Object.keys(JUDGEMENT_DEBUFFS) as JudgementName[];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (v: Record<string, unknown>, keys: readonly string[], what: string): string | null =>
  Object.keys(v).some((k) => !keys.includes(k)) ? `${what} has fields other than ${keys.join(", ")}` : null;

/**
 * Why the playbook's `buffs` cannot be made by this raid, or null: an unknown name, a member of the wrong class, a choice that is not one.
 * Knowledge (a blessing a paladin's spec lacks) is the planner's error at the build (blessingPlan.ts).
 */
export function raidBuffsProblem(book: Playbook, raid: readonly RaidMember[]): string | null {
  const b = book.buffs as unknown;
  if (b === undefined) return null;
  if (!isObject(b)) return "buffs is not an object";
  const keys = onlyKeys(b, ["blessings", "judgements", "focusMagic"], "buffs");
  if (keys) return keys;
  const member = (name: string) => raid.find((m) => m.name === name);
  const paladin = (name: string) => member(name)?.cls === "paladin";
  const classes = new Set(raid.map((m) => m.cls));
  if (b["blessings"] !== undefined) {
    const s = b["blessings"];
    if (!isObject(s)) return "buffs.blessings is not an object";
    const k = onlyKeys(s, ["greater", "small"], "buffs.blessings");
    if (k) return k;
    if (s["greater"] !== undefined && !isObject(s["greater"])) return "buffs.blessings.greater is not an object";
    if (s["small"] !== undefined && !isObject(s["small"])) return "buffs.blessings.small is not an object";
    for (const [who, byClass] of Object.entries((s["greater"] ?? {}) as Record<string, unknown>)) {
      if (!paladin(who)) return `buffs.blessings.greater: ${who} is not a paladin of the raid`;
      if (!isObject(byClass)) return `buffs.blessings.greater.${who} is not an object`;
      for (const [cls, name] of Object.entries(byClass)) {
        if (!classes.has(cls)) return `buffs.blessings.greater.${who}: the raid has no ${cls}`;
        if (!BLESSING_NAMES.includes(name as BlessingName)) return `buffs.blessings.greater.${who}.${cls}: ${JSON.stringify(name)} is not a blessing (${BLESSING_NAMES.join(", ")})`;
      }
    }
    // Two paladins giving one class the same Greater Blessing: the second is wasted (one holder, raidBuffs.ts resolveReceived): refused.
    const pairs = Object.values((s["greater"] ?? {}) as Record<string, Record<string, string>>).flatMap((byClass) => Object.entries(byClass).map(([c, n]) => `${c}/${n}`));
    const twice = pairs.find((x, i) => pairs.indexOf(x) !== i);
    if (twice) return `buffs.blessings.greater: two paladins give ${twice.replace("/", " ")}`;
    for (const [who, byPaladin] of Object.entries((s["small"] ?? {}) as Record<string, unknown>)) {
      if (!member(who)) return `buffs.blessings.small: ${who} is not in the raid`;
      if (!isObject(byPaladin)) return `buffs.blessings.small.${who} is not an object`;
      for (const [from, name] of Object.entries(byPaladin)) {
        if (!paladin(from)) return `buffs.blessings.small.${who}: ${from} is not a paladin of the raid`;
        if (name !== "none" && !BLESSING_NAMES.includes(name as BlessingName)) return `buffs.blessings.small.${who}.${from}: ${JSON.stringify(name)} is not a blessing or none`;
      }
    }
  }
  if (b["focusMagic"] !== undefined && !isObject(b["focusMagic"])) return "buffs.focusMagic is not an object";
  for (const [who, target] of Object.entries((b["focusMagic"] ?? {}) as Record<string, unknown>)) {
    if (member(who)?.cls !== "mage") return `buffs.focusMagic: ${who} is not a mage of the raid`;
    if (typeof target !== "string" || !member(target)) return `buffs.focusMagic.${who}: ${JSON.stringify(target)} is not in the raid`;
    if (target === who) return `buffs.focusMagic.${who}: Focus Magic cannot be cast on the mage itself`;
  }
  if (b["judgements"] !== undefined && !isObject(b["judgements"])) return "buffs.judgements is not an object";
  for (const [who, name] of Object.entries((b["judgements"] ?? {}) as Record<string, unknown>)) {
    if (!paladin(who)) return `buffs.judgements: ${who} is not a paladin of the raid`;
    if (!JUDGEMENT_NAMES.includes(name as JudgementName)) return `buffs.judgements.${who}: ${JSON.stringify(name)} is not a judgement (${JUDGEMENT_NAMES.join(", ")})`;
  }
  return null;
}

/**
 * PlayerbotAI::IsCaster and IsDps (PB Bot/PlayerbotAI.cpp l.2021–2063, l.2465–2521) by our class and role, the spec tab read from the role
 * (blessingRole's reading): IsRanged is false for a Death Knight, a warrior, a rogue, a feral druid (tank, melee), a paladin but holy, an
 * enhancement shaman (melee); a caster is ranged and no hunter. A bot's IsDps reads its DPS strategy (l.2468–2469): no tank, no healer.
 */
const isCaster = (m: RaidMember): boolean => {
  switch (m.cls) {
    case "deathknight": case "warrior": case "rogue": case "hunter": return false;
    case "druid": return m.role === "ranged" || m.role === "healer";
    case "paladin": return m.role === "healer";
    case "shaman": return m.role !== "melee";
    default: return true;
  }
};
const isDps = (m: RaidMember): boolean => m.role !== "tank" && m.role !== "healer";
/**
 * The member a mage's Focus Magic is on without the playbook's choice: CastFocusMagicOnPartyAction::GetTarget (PB
 * Ai/Class/Mage/MageActions.cpp l.113–150) in the raid's order (GroupReference): another mage first; else the first caster damage dealer;
 * else the first healer (IsHeal: the bot's heal strategy, our healer role); else the first member. [I] Its distance (Playerbots.SpellDistance
 * 28.5, playerbots.conf.dist l.420), the dead and those already holding 54646 are not read: the raid is buffed before the pull, standing
 * together. Undefined for a raid of the mage alone.
 */
export function focusMagicTargetOf(raid: readonly RaidMember[], mage: string): string | undefined {
  const others = raid.filter((m) => m.name !== mage);
  return (others.find((m) => m.cls === "mage") ?? others.find((m) => isCaster(m) && isDps(m)) ?? others.find((m) => m.role === "healer") ?? others[0])?.name;
}

/** Throws on `buffs` this raid cannot make (buildScenario, before the raid's buffs are given). */
export function checkRaidBuffs(book: Playbook, size: RaidSize = 10): void {
  const problem = raidBuffsProblem(book, raidOf(book, { tank: false }, size));
  if (problem) throw new Error(`the playbook "${book.boss}": ${problem}`);
}
