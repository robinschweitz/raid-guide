// mod-playerbots' "estimated group dps" (EstimatedGroupDpsValue::Calculate, PB Ai/Base/Value/EstimatedLifetimeValue.cpp l.31–90), which
// its DebuffTrigger divides a target's health by: a debuff is cast only when the target would live at least the trigger's needLifeTime
// (DebuffTrigger::IsActive, PB Ai/Base/Trigger/GenericTriggers.cpp l.223–231; the default 8 s, GenericTriggers.h l.388–390, each class
// trigger's own value beside it). The rotation condition `lifetimeAtLeast` reads it (rotation.ts). 13 Dec 2026: the bot rotations put
// Moonfire and Insect Swarm on Marrowgar's Bone Spikes, which mod-playerbots' Balance druid does not (needLifeTime 8 s).
import itemLevels from "../generated/item-levels.json" with { type: "json" };
import { wornGear, type GearTier } from "../training/Gear.ts";
import { dist3 } from "./geometry.ts";
import type { Unit, World } from "./types.ts";
import { inWorld } from "./world.ts";
import { specKey } from "./character/specs.ts";

const ITEMS = itemLevels as Readonly<Record<string, { level: number; quality: number; inventoryType: number }>>;

/** Playerbots.SightDistance (PB PlayerbotAIConfig.cpp l.111; server/runtime/etc/modules/playerbots.conf l.419: 100). */
const SIGHT_DISTANCE = 100;

/** PlayerbotAI::GetItemScoreMultiplier (PB Bot/PlayerbotAI.cpp l.6962–6990): 1.1 per quality step from poor. */
const QUALITY_MULTIPLIER = [1.0, 1.1, 1.21, 1.331, 1.4641, 1.61051];
const multiplier = (quality: number): number => {
  const m = QUALITY_MULTIPLIER[quality];
  if (m === undefined) throw new Error(`lifetime: no gear score multiplier for item quality ${quality}`);
  return m;
};

// EquipmentSlots (Player.h l.659–681) and InventoryType (ItemTemplate.h l.255–284).
const S = { HEAD: 0, NECK: 1, SHOULDERS: 2, BODY: 3, CHEST: 4, WAIST: 5, LEGS: 6, FEET: 7, WRISTS: 8, HANDS: 9, FINGER1: 10, FINGER2: 11, TRINKET1: 12,
  TRINKET2: 13, BACK: 14, MAINHAND: 15, OFFHAND: 16, RANGED: 17, END: 19 } as const;
const SINGLE: Readonly<Record<number, number>> = {
  13: S.MAINHAND, 21: S.MAINHAND, // INVTYPE_WEAPON, _WEAPONMAINHAND
  14: S.OFFHAND, 22: S.OFFHAND, // INVTYPE_SHIELD, _WEAPONOFFHAND (not _HOLDABLE 23: the switch has no case for it)
  25: S.RANGED, 26: S.RANGED, 15: S.RANGED, 27: S.RANGED, 28: S.RANGED, // _THROWN, _RANGEDRIGHT, _RANGED, _QUIVER, _RELIC
  1: S.HEAD, 2: S.NECK, 3: S.SHOULDERS, 4: S.BODY, 5: S.CHEST, 6: S.WAIST, 7: S.LEGS, 8: S.FEET, 9: S.WRISTS, 10: S.HANDS, 16: S.BACK,
  // _ROBE (20) has no case either: a robe adds nothing (as in the source).
};

/**
 * PlayerbotAI::GetMixedGearScore(player, withBags true, withBank false, topN 12) (PB Bot/PlayerbotAI.cpp l.5156–5258) over the premade's
 * items (training/Gear.ts wornGear; a player carries no other equipment), each scored by _fillGearScoreData (l.5260–5353): its
 * ItemLevel × the quality multiplier, truncated (uint32). CanUseItem (l.5267) passes for a premade's own items.
 */
const scores = new Map<string, number>();
export function mixedGearScore(cls: string, role: string, spec?: string, tier?: GearTier): number {
  const key = specKey(cls, role, spec), memo = `${key}|${tier ?? ""}`;
  const known = scores.get(memo);
  if (known !== undefined) return known;
  const score = gearScoreOf(key, tier);
  scores.set(memo, score);
  return score;
}
function gearScoreOf(key: string, tier: GearTier | undefined): number {
  const score = new Array<number>(S.END).fill(0);
  let twoHand = 0;
  for (const entry of Object.values(wornGear(key, tier))) {
    const item = ITEMS[entry];
    if (!item) throw new Error(`lifetime: no item level for item ${entry} (run node tools/item-levels.ts)`);
    const level = Math.trunc(item.level * multiplier(item.quality));
    const t = item.inventoryType;
    if (t === 17) twoHand = Math.max(twoHand, level); // INVTYPE_2HWEAPON
    else if (t === 11) { // INVTYPE_FINGER: the higher in FINGER1, the second in FINGER2 (l.5326–5337)
      if (score[S.FINGER1]! < level) { score[S.FINGER2] = score[S.FINGER1]!; score[S.FINGER1] = level; } else if (score[S.FINGER2]! < level) score[S.FINGER2] = level;
    } else if (t === 12) { // INVTYPE_TRINKET (l.5338–5347)
      if (score[S.TRINKET1]! < level) { score[S.TRINKET2] = score[S.TRINKET1]!; score[S.TRINKET1] = level; } else if (score[S.TRINKET2]! < level) score[S.TRINKET2] = level;
    } else if (SINGLE[t] !== undefined) score[SINGLE[t]!] = Math.max(score[SINGLE[t]!]!, level);
  }
  // topN != 0 (l.5240–5257): a two-hander better than both hands counts in both; the 12 best slots' sum over 12, truncated.
  if (score[S.MAINHAND]! + score[S.OFFHAND]! < twoHand * 2) { score[S.OFFHAND] = twoHand; score[S.MAINHAND] = twoHand; }
  const top = [...score].sort((a, b) => b - a).slice(0, 12);
  return Math.trunc(top.reduce((s, v) => s + v, 0) / 12);
}

/** GetBasicDps (l.92–126) and GetBasicGs (l.128–152) at level 80: 1200 + 10 × 200, and CalcMixedGearScore(195, RARE) (PB PlayerbotFactory.cpp l.4064–4067). */
function basicDps(level: number): number {
  if (level <= 70) throw new Error(`lifetime: basic dps below level 71 is not built (a level ${level} unit)`);
  return 1200 + (level - 70) * 200;
}
function basicGs(level: number): number {
  if (level <= 70) throw new Error(`lifetime: basic gear score below level 71 is not built (a level ${level} unit)`);
  return Math.trunc((155 + (level - 70) * 4) * multiplier(3));
}

/**
 * EstimatedGroupDpsValue::Calculate for `bot`: itself and each alive group member that is a bot (a real player is left out, l.44–46: the
 * human's character, ai.controlled) within SightDistance of it (GetExactDist, l.53); each its basic dps × its role's multiplier (tank 0.3,
 * healer 0.1, else 1) × its gear score over the basic one (× 1 + (gs − 300) % from 300 on; within 0.75–4); the sum × 1.2 from 25 members,
 * × 1.1 from 10, × 1.05 from 5.
 */
export function estimatedGroupDps(world: World, bot: Unit): number {
  const members = [bot, ...inWorld(world).filter((u) => u !== bot && u.kind === "player" && u.alive && !u.ai?.controlled
    && dist3(u.pos, u.z, bot.pos, bot.z) <= SIGHT_DISTANCE)];
  let total = 0;
  for (const m of members) {
    if (!m.cls || !m.role) throw new Error(`lifetime: ${m.name} has no class or role for the group dps estimate`);
    const roleMultiplier = m.role === "tank" ? 0.3 : m.role === "healer" ? 0.1 : 1.0;
    const gs = mixedGearScore(m.cls, m.role, m.spec, m.sheet?.input.gear);
    let modifier = gs / basicGs(m.level);
    if (gs >= 300) modifier *= 1 + (gs - 300) * 0.01;
    modifier = Math.min(Math.max(modifier, 0.75), 4);
    total += basicDps(m.level) * roleMultiplier * modifier;
  }
  return members.length >= 25 ? total * 1.2 : members.length >= 10 ? total * 1.1 : members.length >= 5 ? total * 1.05 : total;
}

/** DebuffTrigger's lifetime test: the target's health over the estimated group dps, in seconds. */
export const estimatedLifetime = (world: World, bot: Unit, target: Unit): number => target.hp / estimatedGroupDps(world, bot);
