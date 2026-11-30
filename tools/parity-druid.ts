// The Restoration Druid's check against the AzerothCore reference server (stage S3b, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md
// "S3b"): Paritydru heals a raid of player bots (mod-wotlk-training's `.mgt raid heal`, made passive with mod-playerbots' `passive`
// strategy, the warrior bot tanking two NPCs 32854) through the reference client's real cast path (TargetUnit, CastSpellByID), and the
// tool stores the server's packets, decoded (tools/parity-spells-decode.ts), each with its time on the server's clock (tools/parity-dk.ts
// ServerClock).
//   bash tools/parity-login.sh Paritydru
//   node tools/parity-druid.ts setup        .gm off, .cheat god off, learn the kit, GM Island, the raid, passive bots, groups, buffs, NPCs
//   node tools/parity-druid.ts probe        one round: do the packets decode, does the clock hold, does the tank hold both NPCs?
//   node tools/parity-druid.ts config       the server's rates and update interval, by key
//   node tools/parity-druid.ts raid [--minutes 18] [--resume]    the raid capture → paritydru-raid.json
//   node tools/parity-druid.ts mana [--minutes 12] [--resume]    the mana capture → paritydru-mana.json (its fight segments delete the NPCs)
//   node tools/parity-druid.ts done         the NPCs go, every bot passive, the warrior's Vigilance learnt again
// One browser tab, in the world as Paritydru (GM level 3), with the preview servers gateway (--test-login --agent) and web. Everything
// goes through `node tools/agent.ts` (tools/parity-drive.ts); this tool reads no configuration file or credentials (`config` greps
// single keys, parity-drive.ts readConfig).
//
// How the reference client takes the tool's actions (read in its code, Task 4 Step 1):
// - TargetUnit(token) selects the unit the token names (src/world/WorldApi.ts l.953–957: host.select, CMSG_SET_SELECTION,
//   src/world/WorldClient.ts l.1213–1247), so a `.damage`, `.unaura` or `.cooldown` after it acts on that member; raid1–40 resolve
//   through the group's raid list (src/world/WorldState.ts l.157–162). The tool finds a member's token by its GUID each time
//   (ParityDruid.unit), since the raid order moves with the subgroups;
// - GetRaidRosterInfo (src/world/GroupApi.ts l.125–162: name, rank, subgroup, …, fileName, zone, online), SetRaidSubgroup (l.230–238)
//   and SwapRaidSubgroup (l.239–246), GetNumRaidMembers (l.47);
// - SendChatMessage(text, "WHISPER", nil, name) writes the name for a whisper (src/world/Chat.ts l.179–186);
// - UnitHealth, UnitHealthMax, UnitPower('player', 0), UnitBuff (with the caster's token, WorldApi.ts l.585–614) for the tool's own
//   decisions only. The tests never read these; they read the update objects and the aura updates.
// - A GM's commands act on the selection, or on the player himself with none (ChatHandler::getSelectedPlayer/-Unit): the tool clears
//   or sets the target before each one and checks UnitGUID('target').
//
// What the log cannot show: the glyphs and the passive talents are passive auras, never sent to the client
// (Aura::CanBeSentToClient, SpellAuras.cpp l.1210–1213), so a segment's `glyphs` is the tool's record (the premade's, less what
// `.unaura` took), not the log's.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { KITS, MASTER_SHAPESHIFTER, RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { Buffs, freeCode, guidOf, lua, markPackets, playerGuid, readConfig, say, sleep, timedPacketsOf, type TimedPacket } from "./parity-drive.ts";
import { KEPT as DK_KEPT, guidText, jsonable, objects, position, goXyz, ServerClock, SIZE_CHOICE, spawn, stampClocks } from "./parity-dk.ts";
import {
  decodeAttackerStateUpdate, decodeAttackStart, decodeAttackStop, decodeAuraUpdate, decodeCastFailed, decodeHighestThreatUpdate,
  decodePeriodicAuraLog, decodePowerUpdate, decodeSpellEnergizeLog, decodeSpellGo, decodeSpellHealLog, decodeSpellLogMiss,
  decodeSpellNonMeleeDamageLog, decodeSpellStart, decodeThreatClear, decodeThreatRemove, decodeThreatUpdate, decodeUpdateValues,
  parseRows, type AuraSlot, type Row, type UnitValues,
} from "./parity-spells-decode.ts";
import { collectorFor, DRAIN, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

export const SPELL = {
  rejuvenation: 48441, regrowth: 48443, lifebloom: 48451, healingTouch: 48378, nourish: 50464, swiftmend: 18562,
  wildGrowth: 53251, tranquility: 48447, naturesSwiftness: 17116, innervate: 29166, barkskin: 22812, removeCurse: 2782,
} as const;
/** Spells the logs name that the program does not cast (src/generated/characters.json; D = spell_druid.cpp, SI = spell_item.cpp). */
export const LOGGED = {
  /**
   * Lifebloom's bloom and its mana back (D l.50–51): the holder casts 33778 at itself with the druid as the original caster
   * (D l.676, l.701), the druid 64372 at himself (l.674, l.699).
   */
  lifebloomBloom: 33778, lifebloomMana: 64372,
  /**
   * Living Seed (D l.52–53): the druid's talent casts the seed 48504 at the healed member on a crit (D l.723–734), the seed's holder
   * casts the bloom 48503 at itself when hit (D l.752–756) with the druid as its original caster (the triggering aura's caster, U
   * l.1387–1390), so the bloom's heal log names the druid as caster: the heal is the original caster's (DoAllEffectOnTarget S l.2679,
   * HealInfo S l.2835), as Lifebloom's bloom (seen in both captures, S3b Task 10 (c) and (i)).
   */
  livingSeed: 48504, livingSeedBloom: 48503,
  /** Clearcasting, Omen of Clarity's proc (characters.json "Clearcasting"). */
  clearcasting: 16870,
  /**
   * Revitalize's energizes by the target's power type (D l.1586–1602; D l.83–86). characters.json holds 48542 and 48543 only:
   * 48541 (rage) and 48540 (energy) are not exported, so the warrior's and the rogue's show only in the log.
   */
  revitalizeMana: 48542, revitalizeRage: 48541, revitalizeEnergy: 48540, revitalizeRunic: 48543,
  /** The T10 4P's Rejuvenation (D l.1859–1891, SPELL_DRUID_REJUVENATION_T10_PROC l.89; 70664 in itemset 887's bonuses). */
  t10Rejuvenation: 70691,
  /**
   * Echoes of Light (SI l.1897: 71610 and 71641): Paritydru wears the normal Althor's Abacus 50359, whose equip 71611 triggers
   * 71610 (characters.json); 71641 is the heroic Abacus's, not worn.
   */
  echoesOfLight: 71610,
  /**
   * The relic's and the Coliseum trinket's buffs: Idol of the Black Willow 50454 (equip 71178) gives Soothing 71184, Solace of the
   * Defeated 47041 (equip 67698) gives Energized 67696 (characters.json).
   */
  relicBuff: 71184, trinketBuff: 67696,
} as const;
export const TREE = { form: 33891, aura: 34123, talent: 65139 } as const;
export const NPC_ENTRY = 32854;
/** The members' roles in the tool: the druid, the tank (the warrior bot, the NPCs' target), the passive others. */
export type Role = "druid" | "tank" | "other";
export interface Member { name: string; unit: string; group: 1 | 2; role: Role }
/** The raid's groups by class (MGT Composition l.594–611 with the trainee as the healer): the druid's own group holds the tank. */
export const GROUPS = { 1: ["druid", "warrior", "paladin", "priest", "mage"], 2: ["hunter", "rogue", "warlock", "deathknight", "druid"] } as const;
/** The shares of maximum health the hurt plan uses, distinct, turned by one place each round. */
const SHARES = [0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.9] as const;

export type RoundKind = "plain" | "swiftness" | "barkskin";
export const ROUND_KINDS: readonly RoundKind[] = ["plain", "swiftness", "barkskin"];
/**
 * Where a cast goes. In one round each name is one member: `group1` a fixed non-tank member of group 1, `group2` a fixed member of
 * group 2, `bare` a member holding none of the druid's HoTs (read in the page's auras just before), `lowest` the lowest health share.
 */
export type At = "tank" | "group1" | "group2" | "lowest" | "bare" | "self";
export interface Cast { spell: number; at: At }
/** The two Nourishes of a round, by round mod 3: how many of the druid's HoTs each target holds. 0 always first (a bare member). */
const NOURISH_PAIRS: readonly (readonly (0 | 1 | 2 | 3 | 4)[])[] = [[0, 2], [1, 3], [0, 4]];

/**
 * The casts that give a Nourish target `count` of the druid's PERIODIC_HEAL effects, then the Nourish (its glyph's +6 % each, D
 * l.2048–2060; a Lifebloom of any stacks is one effect). Lifebloom sits only on the tank, so 3 and 4 are the tank's: the round's
 * Lifeblooms come first and last 9 s (Nature's Splendor 57865). For 4, Wild Growth is cast at the tank, who has the lowest share in
 * that round (hurtPlan), so that its health-percent sort keeps him (D l.1216–1217). nextRound puts the round's Lifeblooms in
 * before the Wild Growth (7 s) or the Nourish. A target that holds more than `count` when its
 * Nourish comes (a HoT of the round before) is cast at anyway; the tool records the count it saw (Task 10e counts the logged ones).
 */
export function nourishWith(count: 0 | 1 | 2 | 3 | 4): Cast[] {
  switch (count) {
    case 0: return [{ spell: SPELL.nourish, at: "bare" }];
    case 1: return [{ spell: SPELL.rejuvenation, at: "group2" }, { spell: SPELL.nourish, at: "group2" }];
    case 2: return [{ spell: SPELL.rejuvenation, at: "group1" }, { spell: SPELL.regrowth, at: "group1" }, { spell: SPELL.nourish, at: "group1" }];
    // Regrowth (27 s) before Rejuvenation (18 s): seen live (25 Nov), with the Lifeblooms and Wild Growth between, the tool's
    // casts took about 20 s from the first preparation to the Nourish, and a Rejuvenation cast first had expired.
    case 3: return [{ spell: SPELL.regrowth, at: "tank" }, { spell: SPELL.rejuvenation, at: "tank" }, { spell: SPELL.nourish, at: "tank" }];
    case 4: return [{ spell: SPELL.regrowth, at: "tank" }, { spell: SPELL.rejuvenation, at: "tank" }, { spell: SPELL.wildGrowth, at: "tank" }, { spell: SPELL.nourish, at: "tank" }];
  }
}

/**
 * Every member but the druid at a distinct share of its maximum, the shares turned by `round` places (so Wild Growth's six change);
 * in the round whose Nourish needs 4 HoTs the tank takes the lowest share and the others the rest, still distinct.
 */
export function hurtPlan(members: readonly Member[], round: number): { unit: string; group: 1 | 2; share: number }[] {
  const others = members.filter((m) => m.role !== "druid");
  const tankLowest = nextRound(round).nourishHots.includes(4);
  if (!tankLowest) return others.map((m, i) => ({ unit: m.unit, group: m.group, share: SHARES[(i + round) % others.length]! }));
  const rest = others.filter((m) => m.role !== "tank");
  return others.map((m) => m.role === "tank"
    ? { unit: m.unit, group: m.group, share: SHARES[0] }
    : { unit: m.unit, group: m.group, share: SHARES[1 + ((rest.indexOf(m) + round) % rest.length)]! });
}

/**
 * One round's program, fixed by its number:
 * - Lifebloom on the tank 1, 2 or 3 times (by round mod 3), then left to bloom; nothing recasts it but playRound's refresh before a
 *   3- or 4-HoT Nourish (more than 6 s since the last). In a round with such a Nourish the Lifeblooms come right before it;
 * - the round's two Nourishes with their preparations (nourishWith);
 * - at the group-1 member: Rejuvenation and Regrowth (unless a 2-HoT Nourish put them there), then Swiftmend (with the glyph nothing is
 *   consumed, SE l.1633–1635);
 * - Wild Growth at the group-2 member (its six lowest across the raid, D l.1209–1220);
 * - Healing Touch at the tank: a direct heal on the only member the NPCs hit, so its crits' Living Seeds bloom (`.damage` procs
 *   nothing, CM l.3264);
 * - Healing Touch at the lowest member; Nature's Swiftness before it in "swiftness" rounds;
 * - Barkskin in "barkskin" rounds (it changes no heal; its cast and cost are compared);
 * - Tranquility (its cooldown cleared by `.cooldown 48447`, CM l.1276–1302), whose ticks heal group 1 only.
 */
export function nextRound(round: number): { kind: RoundKind; lifeblooms: 1 | 2 | 3; nourishHots: readonly (0 | 1 | 2 | 3 | 4)[]; casts: Cast[] } {
  const kind = ROUND_KINDS[round % ROUND_KINDS.length]!;
  const lifeblooms = ((round % 3) + 1) as 1 | 2 | 3;
  const nourishHots = NOURISH_PAIRS[round % 3]!;
  const blooms = Array.from({ length: lifeblooms }, (): Cast => ({ spell: SPELL.lifebloom, at: "tank" }));
  // A 3- or 4-HoT Nourish needs the Lifebloom (9 s) and Wild Growth (7 s) still on the tank: the round's Lifeblooms go right
  // before that Nourish, after its Rejuvenation and Regrowth and before its Wild Growth (controller, 25 Nov 2026); playRound
  // casts one more Lifebloom if more than 6 s passed since the last. Otherwise the Lifeblooms open the round.
  const withBlooms = (n: 0 | 1 | 2 | 3 | 4): Cast[] => {
    if (n < 3) return nourishWith(n);
    const prep = nourishWith(n);
    const at = prep.findIndex((c) => c.spell === SPELL.wildGrowth || c.spell === SPELL.nourish);
    return [...prep.slice(0, at), ...blooms, ...prep.slice(at)];
  };
  const late = nourishHots.some((n) => n >= 3);
  const casts: Cast[] = [
    ...(late ? [] : blooms),
    ...nourishHots.flatMap(withBlooms),
    ...(nourishHots.includes(2) ? [] : [{ spell: SPELL.rejuvenation, at: "group1" }, { spell: SPELL.regrowth, at: "group1" }] as Cast[]),
    { spell: SPELL.swiftmend, at: "group1" },
    { spell: SPELL.wildGrowth, at: "group2" },
    { spell: SPELL.healingTouch, at: "tank" },
    ...(kind === "swiftness" ? [{ spell: SPELL.naturesSwiftness, at: "self" }] as Cast[] : []),
    { spell: SPELL.healingTouch, at: "lowest" },
    ...(kind === "barkskin" ? [{ spell: SPELL.barkskin, at: "self" }] as Cast[] : []),
    { spell: SPELL.tranquility, at: "self" },
  ];
  return { kind, lifeblooms, nourishHots, casts };
}

// ------------------------------------------------------------------ the fixture

export interface DruidPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export type DruidSegmentKind = "round" | "noglyph" | "fight-rest" | "fight-fsr" | "fight-innervate" | "calm-rest" | "calm-fsr" | "caster";
/**
 * A segment on the server's clock (stampClocks, from the page times fromAt/toAt of its run). `buffs`: Paritydru's buffs at its start as
 * the page showed them (a record only: the view reads his auras from the log). `glyphs`: the tool's record (the header).
 */
export interface DruidSegment { kind: DruidSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; buffs: number[]; round?: number; glyphs: number[] }
/** A record the tool made at a page time (`pageAt`, of run `run`), put on the server's clock at every save (`serverAt`, by its run's offset). */
interface Stamped { serverAt: number; pageAt: number; run: number }
export interface DruidFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string; training: string };
  config: { manaRate: number; mapUpdateInterval: number; minWorldUpdateTime: number };
  player: string;
  members: { guid: string; name: string; cls: string; group: 1 | 2; role: Role }[];
  npcs: string[];
  /** The members the tool brought back to the stack by `.summon` at a round's start (placedPositions). */
  recalls?: (Stamped & { members: string[] })[];
  /** Positions at each round's start (agent.ts objects: x, y, z), for the replay's ranges. */
  positions: (Stamped & { at: Record<string, { x: number; y: number; z: number }> })[];
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: DruidSegment[];
  /** The `.damage` amounts the tool sent (each also logged by the server as an SMSG_ATTACKERSTATEUPDATE to the druid, CM l.3266–3267). */
  damages: (Stamped & { member: string; amount: number })[];
  /** The hurt plan's shares the tool could not set: above the member's health, and `.damage` cannot heal. */
  hurtSkips: (Stamped & { member: string; share: number; health: number; max: number })[];
  refusals: (Stamped & { spell: number; error: string })[];
  packets: DruidPacket[]; rows: unknown[];
  counts: { casts: number; heals: number; ticks: number; threatUpdates: number; updateValues: number; seeds: number; seedBlooms: number };
  /** Before each Nourish: the count of Paritydru's HoTs on its target as the page showed them (the test counts the logged ones). */
  nourishes: (Stamped & { target: string; wanted: number; seen: number; refreshed: boolean; sinceBloom: number })[];
  wanted: { minutes: number; choice: string; stopped?: string };
}

/** The druid's kit (specs.ts KITS). */
export const DRUID_KIT: ReadonlySet<number> = new Set(KITS["druid:healer"] ?? []);
/** The premade's talents and glyphs (characters.json specs["druid:healer"], S0). */
const PREMADE = (data.specs as Record<string, { talents: number[]; glyphs: number[] }>)["druid:healer"]!;
export const GLYPHS: readonly number[] = PREMADE.glyphs;
/** The Glyph of Swiftmend (SE l.1633–1635): the noglyph segment takes it off. */
export const GLYPH_OF_SWIFTMEND = 54824;
/** Vigilance (PB TankWarriorStrategy.cpp l.128–130): 10 % of its holder's threat to the warrior. Never on Paritydru. */
export const VIGILANCE = 50720;
/** The spell whose cooldown shows the client's GCD (any instant spell with StartRecoveryTime 1500). */
const GCD_SPELL = SPELL.rejuvenation;
/** The HoTs whose holders the program counts (Glyph of Nourish counts PERIODIC_HEAL effects of the caster, D l.2048–2060). */
const HOTS = [SPELL.rejuvenation, SPELL.regrowth, SPELL.lifebloom, SPELL.wildGrowth] as const;
/**
 * The buffs the setup applies and Buffs keeps, in its order: the raid buffs. The spec's self buff, Tree of Life 33891, is applied
 * once by the setup and not by Buffs: a re-apply (every Horn of Winter refresh) would recast the form and with it 34123 on the raid.
 */
export const BUFF_LIST: readonly number[] = [...specOf("druid", "healer").self, ...RAID_BUFFS].filter((id) => id !== TREE.form);
/** Paritydru's buffs the setup keeps besides Buffs' held list: the form, its raid aura and Master Shapeshifter's (specs.ts). */
const FORM_BUFFS: readonly number[] = [TREE.form, TREE.aura, MASTER_SHAPESHIFTER.forms[2]!];
const OUT = "tests/fixtures/spells";
/** The members' farthest distance (yd) from the stack's middle before the capture stops. */
export const STACK_RADIUS = 15;
/** The seconds an NPC may go without a threat packet before the capture stops (its list changes with every swing of the tank). */
const THREAT_SILENCE_MS = 15_000;

/** The packets the capture keeps: S2b's without the rune packets, the threat packets and the update objects. */
export const KEPT: readonly string[] = [
  ...DK_KEPT.filter((o) => o !== "SMSG_CONVERT_RUNE" && o !== "SMSG_RESYNC_RUNES" && o !== "SMSG_ADD_RUNE_POWER"),
  "SMSG_HIGHEST_THREAT_UPDATE", "SMSG_THREAT_UPDATE", "SMSG_THREAT_REMOVE", "SMSG_THREAT_CLEAR", "SMSG_UPDATE_OBJECT", "SMSG_COMPRESSED_UPDATE_OBJECT",
];
const DECODERS: Record<string, (hex: string) => unknown> = {
  SMSG_SPELL_START: decodeSpellStart, SMSG_SPELL_GO: decodeSpellGo, SMSG_SPELLNONMELEEDAMAGELOG: decodeSpellNonMeleeDamageLog,
  SMSG_PERIODICAURALOG: decodePeriodicAuraLog, SMSG_SPELLLOGMISS: decodeSpellLogMiss, SMSG_SPELLENERGIZELOG: decodeSpellEnergizeLog,
  SMSG_SPELLHEALLOG: decodeSpellHealLog, SMSG_ATTACKERSTATEUPDATE: decodeAttackerStateUpdate, SMSG_ATTACKSTART: decodeAttackStart,
  SMSG_ATTACKSTOP: decodeAttackStop, SMSG_AURA_UPDATE: decodeAuraUpdate, SMSG_AURA_UPDATE_ALL: decodeAuraUpdate,
  SMSG_POWER_UPDATE: decodePowerUpdate, SMSG_CAST_FAILED: decodeCastFailed,
  SMSG_HIGHEST_THREAT_UPDATE: decodeHighestThreatUpdate, SMSG_THREAT_UPDATE: decodeThreatUpdate, SMSG_THREAT_REMOVE: decodeThreatRemove,
  SMSG_THREAT_CLEAR: decodeThreatClear,
};

/**
 * One logged packet decoded, or undefined when it names none of the capture's units (`mine`: Paritydru, the members, the NPCs).
 * An update object keeps only those units' health, maximum and mana (decodeUpdateValues) and is dropped when it sets none of them.
 * SMSG_CAST_FAILED names nobody and goes to the player only (S l.4839): kept.
 */
export function decodeDruidKept(p: { seq: number; at: number; opcode: string; hex: string }, mine: ReadonlySet<bigint>): { seq: number; at: number; opcode: string; d: unknown } | undefined {
  if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
    const d = decodeUpdateValues(p.hex, p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT", mine);
    return d.units.length > 0 ? { seq: p.seq, at: p.at, opcode: p.opcode, d } : undefined;
  }
  const decode = DECODERS[p.opcode];
  if (!decode) return undefined;
  const d = decode(p.hex);
  const guids = ["unit", "caster", "target", "attacker", "victim"].map((k) => (d as Record<string, unknown>)[k]).filter((v): v is bigint => typeof v === "bigint");
  if (guids.length > 0 && !guids.some((g) => mine.has(g))) return undefined;
  return { seq: p.seq, at: p.at, opcode: p.opcode, d };
}

/** The counts the fixture keeps, from its packets. */
export function countOf(f: Pick<DruidFixture, "packets" | "player">): DruidFixture["counts"] {
  const of = (opcode: string) => f.packets.filter((p) => p.opcode === opcode);
  const by = (p: DruidPacket) => (p.d as { caster?: string }).caster === f.player;
  // A seed counts when a slot of a unit turns to 48504 of Paritydru's (a refresh of a held seed does not count again).
  const slots = new Map<string, number>();
  let seeds = 0;
  for (const p of f.packets) {
    if (p.opcode !== "SMSG_AURA_UPDATE" && p.opcode !== "SMSG_AURA_UPDATE_ALL") continue;
    const d = p.d as { unit: string; auras: { slot: number; spell: number; caster?: string }[] };
    for (const a of d.auras) {
      const key = `${d.unit}/${a.slot}`;
      const seed = a.spell === LOGGED.livingSeed && a.caster === f.player;
      if (seed && slots.get(key) !== LOGGED.livingSeed) seeds++;
      slots.set(key, seed ? LOGGED.livingSeed : a.spell);
    }
  }
  return {
    casts: of("SMSG_SPELL_GO").filter((p) => by(p) && DRUID_KIT.has((p.d as { spell: number }).spell)).length,
    heals: of("SMSG_SPELLHEALLOG").filter(by).length,
    ticks: of("SMSG_PERIODICAURALOG").filter((p) => by(p) && (p.d as { entry: { kind: string } }).entry.kind === "heal").length,
    threatUpdates: of("SMSG_THREAT_UPDATE").length + of("SMSG_HIGHEST_THREAT_UPDATE").length,
    updateValues: of("SMSG_UPDATE_OBJECT").length + of("SMSG_COMPRESSED_UPDATE_OBJECT").length,
    seeds,
    // The bloom's caster is the druid, its original caster (LOGGED), and only the druid's seeds bloom 48503 here: every one counts.
    seedBlooms: of("SMSG_SPELLHEALLOG").filter((p) => (p.d as { spell: number }).spell === LOGGED.livingSeedBloom).length,
  };
}

// ------------------------------------------------------------------ the page

/** A GUID as the reference client's UnitGUID writes it: 0x and 16 upper-case hex digits (src/world/WorldApi.ts l.358–362). */
const luaGuid = (guid: string): string => `0x${BigInt(guid).toString(16).toUpperCase().padStart(16, "0")}`;
/** A GUID as agent.ts names objects: hex, no 0x. */
const hexOf = (guid: string): string => BigInt(guid).toString(16);

/**
 * The page's helpers (ParityDruid): a member's unit token by GUID, its target, its HoTs of Paritydru's, an aura on it, its health.
 * Defined again by every command (the setup's state, ParityDruid.state, stays).
 */
const HELPERS = `ParityDruid = ParityDruid or {}
local D = ParityDruid
function D.unit(guid)
  if UnitGUID('player') == guid then return 'player' end
  for i = 1, 40 do if UnitGUID('raid' .. i) == guid then return 'raid' .. i end end
end
function D.target(guid) local u = D.unit(guid) if u then TargetUnit(u) end return u end
local HOTS = { ${HOTS.map((id) => `[${id}] = true`).join(", ")} }
function D.hots(guid)
  local u = D.unit(guid) if not u then return -1 end
  local n = 0
  for i = 1, 40 do
    local name, _, _, _, _, _, _, caster, _, _, id = UnitBuff(u, i)
    if not name then break end
    if caster == 'player' and HOTS[id] then n = n + 1 end
  end
  return n
end
function D.has(guid, id, mine)
  local u = D.unit(guid) if not u then return false end
  for i = 1, 40 do
    local name, _, _, _, _, _, _, caster, _, _, spellId = UnitBuff(u, i)
    if not name then return false end
    if spellId == id and (not mine or caster == 'player') then return true end
  end
  return false
end
function D.buffs(guid)
  local u = D.unit(guid) if not u then return '' end
  local out = {}
  for i = 1, 40 do local name, _, _, _, _, _, _, _, _, _, id = UnitBuff(u, i) if not name then break end out[#out + 1] = id end
  return table.concat(out, ' ')
end
function D.health(guid) local u = D.unit(guid) if not u then return -1, -1 end return UnitHealth(u), UnitHealthMax(u) end
function D.share(guid) local h, m = D.health(guid) if m <= 0 then return -1 end return h / m end
function D.anyHots() for _, g in ipairs(D.guids or {}) do if D.hots(g) > 0 then return true end end return false end`;
const install = () => { lua(collectorFor(GCD_SPELL)); lua(HELPERS); };

/** What the setup stored in the page (ParityDruid.state): the members and the NPCs. GUIDs as the fixture writes them. */
interface SetupState { player: string; members: DruidFixture["members"]; npcs: string[] }
function loadState(): SetupState {
  const text = lua("return ParityDruid and ParityDruid.state")[0];
  if (typeof text !== "string") throw new Error("no setup in the page (ParityDruid.state; was the page reloaded?): run setup again");
  const s = JSON.parse(text) as SetupState;
  if (s.player !== guidText(playerGuid())) throw new Error(`the setup is ${s.player}'s, the page is in the world as ${guidText(playerGuid())}`);
  return s;
}
function storeState(s: SetupState): void {
  const json = JSON.stringify(s);
  if (json.includes("]==]")) throw new Error("the setup state cannot be stored as a Lua long string");
  lua(`ParityDruid = ParityDruid or {} ParityDruid.state = [==[${json}]==] ParityDruid.guids = { ${s.members.map((m) => `"${luaGuid(m.guid)}"`).join(", ")} }`);
}
const membersOf = (s: SetupState): Member[] => s.members.map((m) => ({ name: m.name, unit: m.guid, group: m.group, role: m.role }));
const tankOf = (s: SetupState): string => s.members.find((m) => m.role === "tank")!.guid;
/** The page's clock now (ms, GetTime is performance.now() / 1000, src/ui/LuaEnvironment.ts l.141–149). */
const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
const buffIds = (guid: string): number[] => String(lua(`return ParityDruid.buffs("${luaGuid(guid)}")`)[0] ?? "").split(" ").filter(Boolean).map(Number);
const hotsOn = (guid: string): number => Number(lua(`return ParityDruid.hots("${luaGuid(guid)}")`)[0]);
const shareOf = (guid: string): number => Number(lua(`return ParityDruid.share("${luaGuid(guid)}")`)[0]);
const manaShare = (): number => { const [p, m] = lua("return UnitPower('player', 0), UnitPowerMax('player', 0)") as [number, number]; return p / m; };
/**
 * Whispers to a bot, one text at a time: seen live (25 Nov), of three whispers sent in one Lua call a bot took only the last
 * ("co +passive", "nc +passive", "stay": only "stay" answered, no passive strategy).
 */
async function whisper(name: string, texts: string[]): Promise<void> {
  for (const t of texts) { lua(`SendChatMessage(${JSON.stringify(t)}, "WHISPER", nil, ${JSON.stringify(name)})`); await sleep(700); }
}
/** The chat frame's last lines (the bots' answers). */
const chatLines = (n: number): string[] => String(lua(`local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - ${n - 1}), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, '\\n')`)[0] ?? "").split("\n");
/** A bot's strategies of one engine ("co" or "nc"), from its answer to "co ?" (PB: "Strategies: a, b, …"). */
async function strategiesOf(name: string, engine: "co" | "nc"): Promise<string[] | undefined> {
  await whisper(name, [`${engine} ?`]);
  await sleep(1500);
  const line = chatLines(12).reverse().find((l) => l.includes(`[${name}]`) && l.includes("Strategies:"));
  return line?.split("Strategies:")[1]!.split(",").map((x) => x.trim());
}
/** Lua: the spell's own cooldown is over (the GCD left aside), as S2b's STATE_CODE reads it. */
const cooldownFree = (spell: number): string =>
  `(function() local s, d = GetSpellCooldown(${spell}) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end)()`;

/** The server's position of Paritydru (`.gps` with nothing selected, cs_gobject/cs_misc HandleGPSCommand): its "X: … Y: … Z: …" line. */
async function serverPosition(): Promise<{ x: number; y: number; z: number } | undefined> {
  await clearTarget();
  say([".gps"]);
  await sleep(1500);
  const text = String(lua("local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - 8), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, '\\n')")[0] ?? "");
  const m = [...text.matchAll(/X: (-?[\d.]+) Y: (-?[\d.]+) Z: (-?[\d.]+)/g)].at(-1);
  return m ? { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) } : undefined;
}
async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
/** A member (or Paritydru) as the target, by TargetUnit of its token (never by a click), checked by UnitGUID('target'). */
async function targetMember(guid: string): Promise<void> {
  for (let i = 0; i < 3; i++) {
    lua(`ParityDruid.target("${luaGuid(guid)}")`);
    await sleep(150);
    if (guidOf("target") === BigInt(guid)) return;
    await sleep(300);
  }
  throw new Error(`the member ${guid} is not targeted (UnitGUID('target') is ${String(guidOf("target"))})`);
}
/**
 * An NPC as the target by tab targeting (TargetNearestEnemy, Wow.exe 0x525a90 on, src/world/TabTarget.ts), checked by UnitGUID:
 * a click (parity-dk.ts target) at the stack lands on a member standing in front of the NPC. The NPCs are the only enemies there.
 * `guid` as the fixture writes it, or hex without 0x.
 */
async function npcTarget(guid: string): Promise<void> {
  const want = guid.startsWith("0x") ? BigInt(guid) : BigInt(`0x${guid}`);
  for (let i = 0; i < 8; i++) {
    lua("TargetNearestEnemy()");
    await sleep(300);
    if (guidOf("target") === want) return;
  }
  throw new Error(`the NPC ${guid} is not targeted by TargetNearestEnemy (UnitGUID('target') is ${String(guidOf("target"))})`);
}
/** GM commands on Paritydru himself: the target cleared first (getSelectedPlayer and -Unit then answer the player). */
async function selfSay(commands: string[]): Promise<void> { await clearTarget(); say(commands); await sleep(500); }
/** GM commands on a member: it targeted first. */
async function memberSay(guid: string, commands: string[]): Promise<void> { await targetMember(guid); say(commands); await sleep(500); }

// ------------------------------------------------------------------ the capture

/** Why a capture stops (the round's checks); `--resume` goes on. */
export class Stop extends Error {}

/** Reads the packet log since the last read: decoded (kept ones), with the receive time; watches the stop conditions. */
class DruidCapture {
  readonly player: bigint;
  readonly mine: Set<bigint>;
  npcs: Set<bigint>;
  readonly tank: bigint;
  readonly clock = new ServerClock();
  readonly packets: DruidPacket[] = [];
  readonly refusals: { pageAt: number; spell: number; error: string }[] = [];
  readonly damages: { pageAt: number; member: string; amount: number }[] = [];
  readonly hurtSkips: { pageAt: number; member: string; share: number; health: number; max: number }[] = [];
  readonly nourishes: { pageAt: number; target: string; wanted: number; seen: number; refreshed: boolean; sinceBloom: number }[] = [];
  readonly positions: { pageAt: number; at: Record<string, { x: number; y: number; z: number }> }[] = [];
  readonly recalls: { pageAt: number; members: string[] }[] = [];
  readonly run: number;
  lastSeq = 0;
  lastRead = 0;
  stopped: string | undefined;
  readonly #threatAt = new Map<bigint, number>();
  #lastAt = 0;
  constructor(s: SetupState, run: number) {
    this.player = BigInt(s.player);
    this.npcs = new Set(s.npcs.map((g) => BigInt(g)));
    this.mine = new Set([...s.members.map((m) => BigInt(m.guid)), ...this.npcs]);
    this.tank = BigInt(tankOf(s));
    this.run = run;
  }
  read(): DruidPacket[] {
    const fresh: DruidPacket[] = [];
    for (const p of timedPacketsOf(KEPT)) {
      if (p.seq <= this.lastSeq) throw new Error(`packet #${p.seq} after #${this.lastSeq}: the page's log restarted (a reload) during the capture`);
      this.lastSeq = p.seq;
      this.#lastAt = Math.max(this.#lastAt, p.at);
      const kept = decodeDruidKept(p, this.mine);
      if (!kept) continue;
      this.#watch(p, kept.d);
      fresh.push({ ...kept, d: jsonable(kept.d), serverAt: 0, run: this.run });
    }
    for (const [npc, at] of this.#threatAt) {
      if (this.npcs.has(npc) && this.#lastAt - at > THREAT_SILENCE_MS) this.stopped ??= `the NPC ${guidText(npc)} sent no threat list for ${Math.round((this.#lastAt - at) / 1000)} s`;
    }
    this.lastRead = Date.now();
    this.packets.push(...fresh);
    return fresh;
  }
  #watch(p: TimedPacket, d: unknown): void {
    const r = d as Record<string, unknown>;
    if (p.opcode === "SMSG_SPELL_GO" && r["caster"] === this.player) this.clock.go(p.at, r["time"] as number);
    if (p.opcode === "SMSG_CAST_FAILED") this.refusals.push({ pageAt: p.at, spell: r["spell"] as number, error: `SpellCastResult ${r["result"] as number}` });
    if ((p.opcode === "SMSG_AURA_UPDATE" || p.opcode === "SMSG_AURA_UPDATE_ALL") && r["unit"] === this.player
      && (r["auras"] as AuraSlot[]).some((a) => a.spell === VIGILANCE)) this.stopped ??= "Vigilance 50720 landed on Paritydru (it would move 10 % of his threat)";
    if (p.opcode === "SMSG_THREAT_CLEAR" && this.npcs.has(r["unit"] as bigint)) this.stopped ??= `the NPC ${guidText(r["unit"] as bigint)} left combat (SMSG_THREAT_CLEAR)`;
    if (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE" || p.opcode === "SMSG_THREAT_REMOVE") this.#threatAt.set(r["unit"] as bigint, p.at);
    if ((p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT")
      && (r["units"] as UnitValues[]).some((u) => u.guid === this.tank && u.health === 0)) this.stopped ??= "the tank died";
  }
  check(): void { if (this.stopped) throw new Stop(this.stopped); }
  /** No NPC to watch any more (the mana capture deleted them). */
  dropNpcs(): void { this.npcs = new Set(); }
  /** A wait that reads the log at least every second (the log holds 3000 entries; ten members under two NPCs fill it fast). */
  async pause(ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) { await sleep(Math.min(1000, end - Date.now())); this.read(); this.check(); }
  }
  /** Waits for a Lua condition, reading the log at least every second; an error after `timeoutMs`. */
  async until(condition: string, timeoutMs: number, what: string): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      // As a boolean: the client's UnitAffectingCombat answers 1 or nil, as the real one (seen live, 25 Nov).
      if (lua(`return (${condition}) and true or false`)[0] === true) return;
      if (Date.now() - this.lastRead >= 1000) { this.read(); this.check(); }
      if (Date.now() > end) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
      await sleep(100);
    }
  }
}

/** The spells the tool's `.cooldown` clears before their casts (playRound, noglyph, mana). */
const CLEARED: ReadonlySet<number> = new Set([SPELL.tranquility, SPELL.naturesSwiftness, SPELL.innervate]);
/**
 * One cast through the reference client's real path: the GCD and the spell's own cooldown over, the member targeted
 * (TargetUnit), CastSpellByID (it casts at the current target, src/world/SpellApi.ts l.170), then its SMSG_SPELL_GO or a refusal.
 * A cast with neither within 6 s (a 2.5 s Healing Touch with latency; a channel's go comes at its start) is stored as a refusal.
 */
async function castAt(c: DruidCapture, spell: number, guid: string): Promise<boolean> {
  await c.until(freeCode(GCD_SPELL), 20_000, "the GCD, the cast and the channel");
  // The spells whose cooldown the tool clears with `.cooldown` are not waited for: the reference client keeps showing their
  // cooldown after the server's SMSG_CLEAR_COOLDOWN (seen live, 25 Nov: GetSpellCooldown(48447) still 480 s; its CastSpellByID
  // does not refuse on it, and the server casts). The server's refusal, if any, comes as SMSG_CAST_FAILED.
  if (!CLEARED.has(spell)) await c.until(cooldownFree(spell), 60_000, `spell ${spell}'s cooldown`);
  await targetMember(guid);
  const sentAt = pageNow();
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const fresh = c.read();
    c.check();
    if (fresh.some((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string; spell: number }).caster === guidText(c.player) && (p.d as { spell: number }).spell === spell)) return true;
    if (c.refusals.some((x) => x.spell === spell && x.pageAt >= sentAt)) return false;
    await sleep(100);
  }
  const errors = String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
  c.refusals.push({ pageAt: sentAt, spell, error: `no SMSG_SPELL_GO and no SMSG_CAST_FAILED; UI errors: ${errors.join("; ") || "none"}` });
  return false;
}

/**
 * The hurt plan of a round (hurtPlan): each member `.damage`d down to its share of its maximum (CM l.3240–3270: DealDamage with
 * skipCombat, l.3264, so nobody enters combat and nothing procs). A share above the member's health is skipped and recorded.
 */
async function hurt(c: DruidCapture, s: SetupState, round: number): Promise<void> {
  for (const p of hurtPlan(membersOf(s), round)) {
    const [health, max] = lua(`return ParityDruid.health("${luaGuid(p.unit)}")`) as [number, number];
    if (max <= 0) throw new Error(`the member ${p.unit} is not in the raid (no health)`);
    const amount = health - Math.round(p.share * max);
    if (amount <= 0) { c.hurtSkips.push({ pageAt: pageNow(), member: p.unit, share: p.share, health, max }); continue; }
    await targetMember(p.unit);
    say([`.damage ${amount}`]);
    c.damages.push({ pageAt: pageNow(), member: p.unit, amount });
    await sleep(150);
  }
  c.read();
}

/** One member `.damage`d down to `share` of its maximum (as hurt), recorded; skipped and recorded when already below. */
async function hurtTo(c: DruidCapture, guid: string, share: number): Promise<void> {
  const [health, max] = lua(`return ParityDruid.health("${luaGuid(guid)}")`) as [number, number];
  const amount = health - Math.round(share * max);
  if (amount <= 0) { c.hurtSkips.push({ pageAt: pageNow(), member: guid, share, health, max }); return; }
  await targetMember(guid);
  say([`.damage ${amount}`]);
  c.damages.push({ pageAt: pageNow(), member: guid, amount });
  await sleep(300);
}

/** Positions of every member and NPC now (agent.ts objects; Paritydru from agent state); the capture stops if one is off the stack. */
/**
 * The positions at a round's start (recordPositions), with one recall first: a member off the stack (seen live, 25 Nov: the
 * passive hunter walked 19 yd off once) is brought back by `.summon` (a short near teleport works, unlike the long one of the
 * setup), and the recall is recorded; the capture stops only if it is still away.
 */
async function placedPositions(c: DruidCapture, s: SetupState): Promise<void> {
  const off = farMembers(s);
  if (off.length > 0) {
    await selfSay(off.map((m) => `.summon ${m.name}`));
    await sleep(2500);
    c.recalls.push({ pageAt: pageNow(), members: off.map((m) => m.name) });
  }
  recordPositions(c, s);
}
function farMembers(s: SetupState): DruidFixture["members"] {
  const objs = objects(), me = position();
  const at = (g: string) => (g === s.player ? { x: me.x, y: me.y } : (() => { const o = objs.find((x) => x.guid === hexOf(g)); return o?.at ? { x: o.at[0], y: o.at[1] } : undefined; })());
  const ps = s.members.map((m) => at(m.guid)).filter((p): p is { x: number; y: number } => !!p);
  const mid = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  return s.members.filter((m) => { const p = at(m.guid); return m.role !== "druid" && (!p || Math.hypot(p.x - mid.x, p.y - mid.y) > 10); });
}
function recordPositions(c: DruidCapture, s: SetupState): void {
  const objs = objects(), me = position();
  const at: Record<string, { x: number; y: number; z: number }> = {};
  for (const g of [...s.members.map((m) => m.guid), ...s.npcs]) {
    if (g === s.player) { at[g] = { x: me.x, y: me.y, z: me.z }; continue; }
    const o = objs.find((x) => x.guid === hexOf(g));
    if (o?.at) at[g] = { x: o.at[0], y: o.at[1], z: o.at[2] };
  }
  c.positions.push({ pageAt: pageNow(), at });
  const missing = s.members.filter((m) => !at[m.guid]);
  if (missing.length > 0) { c.stopped ??= `members not in sight: ${missing.map((m) => m.name).join(", ")}`; return; }
  const ps = s.members.map((m) => at[m.guid]!);
  const mid = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  const far = s.members.filter((m) => Math.hypot(at[m.guid]!.x - mid.x, at[m.guid]!.y - mid.y) > STACK_RADIUS);
  if (far.length > 0) c.stopped ??= `members left ${STACK_RADIUS} yd of the stack's middle: ${far.map((m) => m.name).join(", ")}`;
}

/** The members a round's `At` names: the fixed ones per round (group1 and group2 turn with the round), the lowest and the bare now. */
function resolver(s: SetupState, round: number): (at: At) => string {
  const others = s.members.filter((m) => m.role === "other");
  const g1 = others.filter((m) => m.group === 1), g2 = others.filter((m) => m.group === 2);
  const tank = tankOf(s);
  return (at) => {
    if (at === "tank") return tank;
    if (at === "self") return s.player;
    if (at === "group1") return g1[round % g1.length]!.guid;
    if (at === "group2") return g2[round % g2.length]!.guid;
    const candidates = s.members.filter((m) => m.role !== "druid");
    if (at === "lowest") return candidates.map((m) => ({ g: m.guid, share: shareOf(m.guid) })).reduce((a, b) => (b.share < a.share ? b : a)).g;
    // bare: a member holding none of Paritydru's HoTs (48441, 48443, 48451, 53251), the tank last; else the one with the fewest.
    const hots = [...others, s.members.find((m) => m.role === "tank")!].map((m) => ({ g: m.guid, n: hotsOn(m.guid) }));
    return (hots.find((h) => h.n === 0) ?? hots.reduce((a, b) => (b.n < a.n ? b : a))).g;
  };
}

/** One round of the program (nextRound): the hurt plan, the cooldowns cleared, the casts, then the wait for the Lifebloom's bloom. */
async function playRound(c: DruidCapture, s: SetupState, round: number): Promise<DruidSegment> {
  const fromAt = pageNow();
  await placedPositions(c, s);
  c.check();
  const buffs = buffIds(s.player);
  const program = nextRound(round);
  await hurt(c, s, round);
  await selfSay([`.cooldown ${SPELL.tranquility}`, ...(program.kind === "swiftness" ? [`.cooldown ${SPELL.naturesSwiftness}`] : [])]);
  const who = resolver(s, round);
  let nourish = 0;
  let bloomAt = -Infinity;
  for (const cast of program.casts) {
    const guid = who(cast.at);
    // Seen live (25 Nov, round 2): the 4-HoT preparation's Regrowth, Rejuvenation and Lifeblooms heal the tank above the others,
    // and Wild Growth's health-percent sort (D l.1216–1217) left him out. So he is hurt again to the lowest share just before it.
    if (cast.spell === SPELL.wildGrowth && cast.at === "tank") await hurtTo(c, tankOf(s), SHARES[0] - 0.05);
    if (cast.spell === SPELL.nourish) {
      const wanted = program.nourishHots[nourish++]!;
      // The page's count after the GCD, so that the last preparation's aura update is in (it comes after its SMSG_SPELL_GO).
      await c.until(freeCode(GCD_SPELL), 20_000, "the GCD before a Nourish");
      // The controller's rule (25 Nov 2026): a 3- or 4-HoT Nourish more than 6 s after the last Lifebloom gets one more first,
      // so that the Lifebloom (9 s) has not bloomed; the refresh is recorded with the Nourish.
      let refreshed = false;
      if (wanted >= 3 && Date.now() - bloomAt > 6000) { refreshed = await castAt(c, SPELL.lifebloom, tankOf(s)); if (refreshed) bloomAt = Date.now(); }
      c.nourishes.push({ pageAt: pageNow(), target: guid, wanted, seen: hotsOn(guid), refreshed, sinceBloom: Date.now() - bloomAt });
    }
    const went = await castAt(c, cast.spell, guid);
    if (went && cast.spell === SPELL.lifebloom) bloomAt = Date.now();
  }
  // The round's Lifebloom has bloomed when the aura of Paritydru's is off the tank (its SMSG_AURA_UPDATE removing 48451).
  await c.until(`not ParityDruid.has("${luaGuid(tankOf(s))}", ${SPELL.lifebloom}, true)`, 15_000, "the Lifebloom's bloom on the tank");
  await c.until(freeCode(GCD_SPELL), 15_000, "Tranquility's channel");
  c.read();
  return { kind: "round", round, run: c.run, fromAt, toAt: pageNow(), from: 0, to: 0, buffs, glyphs: [...GLYPHS] };
}

/**
 * The noglyph segment [Fable]: the Glyph of Swiftmend off (`.unaura 54824`), so Swiftmend consumes the shorter of the target's
 * Rejuvenation and Regrowth (SE l.1577–1635); six Swiftmends at a group-1 member, each after `.cooldown 18562`: three with the
 * shorter Rejuvenation (18 s against 27 s left), three with the shorter Regrowth (cast 12 s before the Rejuvenation: about 15 s
 * against 18 s). The glyph back after. The HoT consumed shows in the aura updates.
 */
async function noglyph(c: DruidCapture, s: SetupState): Promise<DruidSegment> {
  const fromAt = pageNow();
  const buffs = buffIds(s.player);
  const member = resolver(s, 0)("group1");
  await selfSay([`.unaura ${GLYPH_OF_SWIFTMEND}`]);
  try {
    for (let i = 0; i < 3; i++) {
      await selfSay([`.cooldown ${SPELL.swiftmend}`]);
      await castAt(c, SPELL.rejuvenation, member);
      await castAt(c, SPELL.regrowth, member);
      await castAt(c, SPELL.swiftmend, member);
    }
    for (let i = 0; i < 3; i++) {
      await castAt(c, SPELL.regrowth, member);
      await c.pause(12_000);
      await castAt(c, SPELL.rejuvenation, member);
      await selfSay([`.cooldown ${SPELL.swiftmend}`]);
      await castAt(c, SPELL.swiftmend, member);
    }
  } finally {
    await selfSay([`.aura ${GLYPH_OF_SWIFTMEND}`]);
  }
  c.read();
  return { kind: "noglyph", run: c.run, fromAt, toAt: pageNow(), from: 0, to: 0, buffs, glyphs: GLYPHS.filter((g) => g !== GLYPH_OF_SWIFTMEND) };
}

// ------------------------------------------------------------------ the fixture on disk

/** The worldserver's values the tests and the replay assume, each read by its key only (parity-drive.ts readConfig). */
const CONFIG_KEYS = { manaRate: "Rate.Mana", healthRate: "Rate.Health", mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime", spellQueue: "SpellQueue.Enabled", spellQueueWindow: "SpellQueue.Window" } as const;

function commits(): DruidFixture["commits"] {
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  // The training module lives in this repository: its last commit (the container runs what server/build.sh built from it).
  return { azerothcore: git(["-C", ".pb-build", "rev-parse", "HEAD"]), playerbots: git(["-C", ".pb-build/modules/mod-playerbots", "rev-parse", "HEAD"]), training: git(["log", "-1", "--format=%H", "--", "server/mod-wotlk-training"]) };
}

function loadFixture(file: string, kind: "raid" | "mana", s: SetupState, resume: boolean, minutes: number): DruidFixture {
  if (existsSync(file)) {
    if (!resume) throw new Error(`${file} exists: pass --resume to go on with it, or move it away`);
    const f = JSON.parse(readFileSync(file, "utf8")) as DruidFixture;
    if (f.player !== s.player) throw new Error(`${file} is ${f.player}'s capture, not ${s.player}'s`);
    delete f.wanted.stopped;
    f.wanted.minutes = minutes;
    return f;
  }
  const config = readConfig(CONFIG_KEYS);
  return {
    source: `AzerothCore reference server via the reference client (tools/parity-druid.ts ${kind})`, taken: new Date().toISOString(), commits: commits(),
    config: { manaRate: config.manaRate.value, mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value },
    player: s.player, members: s.members, npcs: s.npcs, positions: [], clock: { offset: 0, jitter: 0 }, clocks: [], segments: [], damages: [], hurtSkips: [],
    refusals: [], packets: [], rows: [], counts: { casts: 0, heals: 0, ticks: 0, threatUpdates: 0, updateValues: 0, seeds: 0, seedBlooms: 0 }, nourishes: [],
    wanted: { minutes, choice: SIZE_CHOICE },
  };
}

/** The run's start: a page session not seen in the fixture gets a new run number (its own clock). */
const nextRun = (f: DruidFixture) => Math.max(-1, ...f.packets.map((p) => p.run)) + 1;

/** The fixture written with what the capture holds so far; every record put on its run's clock again (resumable). */
function save(file: string, f: DruidFixture, c: DruidCapture): void {
  const run = c.run;
  f.packets.push(...c.packets.splice(0));
  f.refusals.push(...c.refusals.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.damages.push(...c.damages.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.hurtSkips.push(...c.hurtSkips.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.nourishes.push(...c.nourishes.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.positions.push(...c.positions.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  (f.recalls ??= []).push(...c.recalls.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.rows.push(...drain());
  stampClocks(f);
  const offset = new Map(f.clocks.map((k) => [k.run, k.offset]));
  for (const x of [...f.refusals, ...f.damages, ...f.hurtSkips, ...f.nourishes, ...f.positions, ...(f.recalls ?? [])]) x.serverAt = x.pageAt - (offset.get(x.run) ?? NaN);
  f.counts = countOf(f);
  writeFileSync(file, `${JSON.stringify(f)}\n`);
}
const drain = (): Row[] => parseRows(String(lua(DRAIN)[0] ?? ""));

// ------------------------------------------------------------------ the commands

async function setup(): Promise<void> {
  install();
  // 1. S1b2's collector; nothing selected; no GM mode (CombatManager.cpp l.68: no combat with a GM, so no healing threat) and no
  //    god mode (it rewrites damage logs).
  await clearTarget();
  const player = guidText(playerGuid());
  say([".gm off", ".cheat god off"]);
  await sleep(1000);
  // 2. Every kit spell, premade talent and glyph that IsSpellKnown denies, learnt on the player. Not the talent 65139 Tree of
  //    Life: its only effect is LEARN_SPELL 33891, and Player::_addSpell refuses such a spell outside the talent system
  //    (Player.cpp l.3327–3333, "TRYING TO LEARN SPELL WITH EFFECT LEARN 2"; seen live, 25 Nov: `.learn 65139` sent only
  //    SMSG_TALENTS_INFO). The talent's learnt spell, the form 33891, is learnt instead (l.3269–3283 does the same as temporary).
  const wanted = [...DRUID_KIT, ...PREMADE.talents.filter((id) => id !== TREE.talent), TREE.form, ...PREMADE.glyphs];
  const unknown = wanted.filter((id) => lua(`return IsSpellKnown(${id})`)[0] !== 1);
  if (unknown.length > 0) { await selfSay(unknown.map((id) => `.learn ${id}`)); await sleep(2000); }
  const gaps = kitGaps(String(lua(kitCheckFor(wanted))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`still not known after .learn:\n${gaps.join("\n")}`);
  // 3. GM Island (acore_world.game_tele 424): flat, quiet, no guards.
  //    The client's position is not enough: on 25 Nov the first `.tele` moved the client (and it sent MSG_MOVE_TELEPORT_ACK) while
  //    the server kept Paritydru in Teldrassil, and the bots came there. The server's own position is read with `.gps`.
  for (let tries = 0; ; tries++) {
    say([".tele GMIsland"]);
    await sleep(5000);
    const there = position(), server = await serverPosition();
    if (there.map === 1 && Math.hypot(there.x - 16226, there.y - 16257) < 200 && server && Math.hypot(server.x - 16226, server.y - 16257) < 200) break;
    if (tries >= 2) throw new Error(`not on GM Island after .tele: the client at map ${there.map} ${there.x}, ${there.y}; the server (.gps) at ${server ? `${server.x}, ${server.y}` : "unknown"}`);
  }
  // 4. The raid: the trainee as the healer and nine bots (MGT Composition l.594–611). It summons them only in the citadel (l.719).
  say([".mgt raid heal"]);
  const roster = () => String(lua(`local out = {} for i = 1, GetNumRaidMembers() do
    local name, _, subgroup, _, _, fileName, _, online = GetRaidRosterInfo(i)
    out[#out + 1] = table.concat({ tostring(name), tostring(subgroup), tostring(fileName), online and '1' or '0', tostring(UnitGUID('raid' .. i)), i }, '\\t')
  end return table.concat(out, '\\n')`)[0] ?? "").split("\n").filter(Boolean).map((line) => {
    const [name, subgroup, fileName, online, guid, index] = line.split("\t");
    return { name: name!, subgroup: Number(subgroup), cls: fileName!.toLowerCase(), online: online === "1", guid: guid!, index: Number(index) };
  });
  const until = Date.now() + 120_000;
  while (!(roster().length === 10 && roster().every((m) => m.online && m.guid !== "nil"))) {
    if (Date.now() > until) throw new Error(`the raid has ${roster().length} members after 120 s: ${roster().map((m) => `${m.name} ${m.online ? "" : "(offline)"}`).join(", ")}`);
    await sleep(2000);
  }
  const bots = roster().filter((m) => BigInt(m.guid) !== BigInt(player));
  for (const b of bots) await whisper(b.name, ["summon"]);
  await sleep(20_000);
  const near = () => new Set(objects().filter((o) => (o.distance ?? Infinity) <= 30).map((o) => o.guid));
  const away = bots.filter((b) => !near().has(BigInt(b.guid).toString(16)));
  if (away.length > 0) {
    // `.summon <name>` (CM l.931) for a bot the whisper did not bring.
    await selfSay(away.map((b) => `.summon ${b.name}`));
    await sleep(5000);
    // Seen live (25 Nov): a bot far away on the same map (Teldrassil to GM Island, both map 1) does not move on a summon, the
    // bot's near teleport (Player::TeleportTo l.1502–1548, its ack by PB PlayerbotAI::HandleTeleportAck l.914–937) clears its
    // semaphore and leaves the position; a far teleport (another map) works. So the bots go by Ironforge (map 0): Paritydru
    // there, `.summon` each, back to GM Island, `.summon` each again.
    if (bots.some((b) => !near().has(BigInt(b.guid).toString(16)))) {
      for (const place of ["Ironforge", "GMIsland"]) {
        await selfSay([`.tele ${place}`]);
        await sleep(10_000);
        await selfSay(bots.map((b) => `.summon ${b.name}`));
        await sleep(10_000);
      }
      const server = await serverPosition();
      if (!server || Math.hypot(server.x - 16226, server.y - 16257) > 200) throw new Error(`not on GM Island after the Ironforge hop (.gps ${server ? `${server.x}, ${server.y}` : "unknown"})`);
    }
    const still = bots.filter((b) => !near().has(BigInt(b.guid).toString(16)));
    if (still.length > 0) throw new Error(`bots not at the stack after .summon: ${still.map((b) => b.name).join(", ")}`);
  }
  // 5. The groups after GROUPS: SetRaidSubgroup into a group with room, else SwapRaidSubgroup of two misplaced members.
  const wantGroup = (m: { cls: string; guid: string }): 1 | 2 => (BigInt(m.guid) === BigInt(player) ? 1 : m.cls === "druid" ? 2 : (GROUPS[1] as readonly string[]).includes(m.cls) ? 1 : 2);
  for (let tries = 0; ; tries++) {
    const r = roster();
    const wrong1 = r.filter((m) => wantGroup(m) === 1 && m.subgroup !== 1), wrong2 = r.filter((m) => wantGroup(m) === 2 && m.subgroup !== 2);
    if (wrong1.length === 0 && wrong2.length === 0) break;
    if (tries >= 12) throw new Error(`the groups are not as GROUPS after ${tries} moves: ${r.map((m) => `${m.name} ${m.subgroup}`).join(", ")}`);
    const size = (g: number) => r.filter((m) => m.subgroup === g).length;
    if (wrong1[0] && size(1) < 5) lua(`SetRaidSubgroup(${wrong1[0].index}, 1)`);
    else if (wrong2[0] && size(2) < 5) lua(`SetRaidSubgroup(${wrong2[0].index}, 2)`);
    else if (wrong1[0] && wrong2[0]) lua(`SwapRaidSubgroup(${wrong1[0].index}, ${wrong2[0].index})`);
    else throw new Error(`cannot arrange the groups: ${r.map((m) => `${m.name} ${m.subgroup}`).join(", ")}`);
    await sleep(1500);
  }
  const r = roster();
  const order = (m: { cls: string; guid: string }) => {
    const g = wantGroup(m), list = GROUPS[g] as readonly string[];
    return (g - 1) * 10 + (BigInt(m.guid) === BigInt(player) ? 0 : list.lastIndexOf(m.cls));
  };
  const members: DruidFixture["members"] = [...r].sort((a, b) => order(a) - order(b)).map((m) => ({
    guid: guidText(BigInt(m.guid)), name: m.name, cls: m.cls, group: wantGroup(m),
    role: BigInt(m.guid) === BigInt(player) ? "druid" : m.cls === "warrior" ? "tank" : "other",
  }));
  const warrior = members.find((m) => m.role === "tank");
  if (!warrior) throw new Error("no warrior bot in the raid");
  // 6. Passive bots (PB PassiveStrategy, PassiveMultiplier.cpp l.13–31: follow, stay and chat only); the warrior keeps fighting.
  for (const m of members.filter((x) => x.role === "other")) await whisper(m.name, ["co +passive", "nc +passive", "stay"]);
  await whisper(warrior.name, ["stay"]);
  await sleep(2000);
  for (const m of members.filter((x) => x.role === "other")) {
    for (const engine of ["co", "nc"] as const) {
      let list = await strategiesOf(m.name, engine);
      if (!list?.includes("passive")) { await whisper(m.name, [`${engine} +passive`]); list = await strategiesOf(m.name, engine); }
      if (!list?.includes("passive")) throw new Error(`${m.name} has no passive ${engine} strategy: ${list?.join(", ") ?? "no answer"}`);
    }
  }
  // 7. No Vigilance: unlearnt on the warrior, its aura off every member (it must never sit on Paritydru).
  await memberSay(warrior.guid, [`.unlearn ${VIGILANCE}`]);
  lua(`ParityDruid.guids = { ${members.map((m) => `"${luaGuid(m.guid)}"`).join(", ")} }`);
  for (const m of members) if (lua(`return ParityDruid.has("${luaGuid(m.guid)}", ${VIGILANCE})`)[0] === true) await memberSay(m.guid, [`.unaura ${VIGILANCE}`]);
  const vigilant = members.filter((m) => lua(`return ParityDruid.has("${luaGuid(m.guid)}", ${VIGILANCE})`)[0] === true);
  if (vigilant.length > 0) throw new Error(`Vigilance 50720 still on ${vigilant.map((m) => m.name).join(", ")}`);
  // 8. The passive bots' buffs off (`.unaura all`, CM l.722–735); Paritydru's form, his buff list, every other buff on him off.
  for (const m of members.filter((x) => x.role === "other")) await memberSay(m.guid, [".unaura all"]);
  if (lua(`return ParityDruid.has("${luaGuid(player)}", ${TREE.form})`)[0] !== true) { await selfSay([`.aura ${TREE.form}`]); await sleep(1500); }
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, undefined);
  await buffs.keep();
  const keep = new Set([...buffs.held!, ...FORM_BUFFS]);
  const strays = buffIds(player).filter((id) => !keep.has(id));
  if (strays.length > 0) await selfSay(strays.map((id) => `.unaura ${id}`));
  // 9. The two NPCs at the stack (the warrior has `stay` and must not walk), Paritydru 2 yd aside, the warrior attacking both.
  const npcs = [await spawn(NPC_ENTRY), await spawn(NPC_ENTRY)];
  const p = position();
  goXyz({ x: p.x + 2 * Math.cos(p.facing + Math.PI / 2), y: p.y + 2 * Math.sin(p.facing + Math.PI / 2), z: p.z });
  await sleep(2500);
  for (const npc of npcs) {
    await npcTarget(npc);
    await whisper(warrior.name, ["attack"]); // PB "attack my target" (ChatCommandHandlerStrategy.cpp l.49)
    await sleep(1500);
  }
  await clearTarget();
  // 10. The setup in the page.
  const state: SetupState = { player, members, npcs: npcs.map((g) => guidText(BigInt(`0x${g}`))) };
  storeState(state);
  console.log(JSON.stringify({ members, npcs: state.npcs, learnt: unknown, summoned: away.map((b) => b.name), held: buffs.held, removed: strays }, null, 1));
}

async function probe(): Promise<void> {
  install();
  const s = loadState();
  markPackets();
  drain();
  const c = new DruidCapture(s, 0);
  await new Buffs(BUFF_LIST, GCD_SPELL, undefined).keep();
  try {
    await playRound(c, s, 0);
  } finally {
    const of = <T>(opcode: string) => c.packets.filter((p) => p.opcode === opcode).map((p) => p.d as T);
    const threat = (npc: string) => [...of<{ unit: string; entries: unknown[] }>("SMSG_THREAT_UPDATE"), ...of<{ unit: string; entries: unknown[] }>("SMSG_HIGHEST_THREAT_UPDATE")].filter((t) => t.unit === npc).at(-1);
    const values = (g: string) => [...of<{ units: { guid: string }[] }>("SMSG_UPDATE_OBJECT"), ...of<{ units: { guid: string }[] }>("SMSG_COMPRESSED_UPDATE_OBJECT")].flatMap((u) => u.units).filter((u) => u.guid === g);
    const objs = objects();
    console.log(JSON.stringify({
      heals: of("SMSG_SPELLHEALLOG"), periodic: of("SMSG_PERIODICAURALOG"), threat: Object.fromEntries(s.npcs.map((n) => [n, threat(n) ?? null])),
      values: Object.fromEntries(s.members.map((m) => [m.name, { n: values(m.guid).length, last: values(m.guid).at(-1) ?? null }])),
      clock: c.clock.known ? { offset: c.clock.offset, jitter: c.clock.jitter } : null,
      distances: Object.fromEntries([...s.members.map((m) => [m.name, m.guid] as const), ...s.npcs.map((n) => [n, n] as const)].map(([k, g]) => [k, objs.find((o) => o.guid === hexOf(g))?.distance ?? null])),
      refusals: c.refusals, nourishes: c.nourishes, hurtSkips: c.hurtSkips, stopped: c.stopped ?? null, errors: String(lua(DRAIN_ERRORS)[0] ?? ""),
    }, null, 1));
  }
}

async function config(): Promise<void> {
  console.log(JSON.stringify(readConfig(CONFIG_KEYS), null, 1));
}

/** A capture's frame: the fixture, the capture of this run, the buffs; a Stop (or any error) saves what it has first. */
async function capture(kind: "raid" | "mana", minutesDefault: number, body: (c: DruidCapture, s: SetupState, f: DruidFixture, buffs: Buffs, file: string) => Promise<void>): Promise<void> {
  const file = `${OUT}/paritydru-${kind}.json`;
  const minutes = positive("minutes", minutesDefault);
  install();
  const s = loadState();
  const f = loadFixture(file, kind, s, process.argv.includes("--resume"), minutes);
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, undefined);
  markPackets();
  drain();
  const c = new DruidCapture(s, nextRun(f));
  try {
    await body(c, s, f, buffs, file);
    save(file, f, c);
    console.log(f.counts);
  } catch (error) {
    // The reason first: a save that fails (a run without a go of Paritydru's has no clock, stampClocks) must not hide it.
    console.log(`stopped: ${error instanceof Error ? error.message : String(error)} (go on with --resume)`);
    if (error instanceof Stop) f.wanted.stopped = error.message;
    save(file, f, c);
    console.log(f.counts);
    if (!(error instanceof Stop)) throw error;
    process.exitCode = 1;
  }
}

async function raid(): Promise<void> {
  await capture("raid", 18, async (c, s, f, buffs, file) => {
    const roundMs = () => f.segments.filter((x) => x.kind === "round").reduce((a, x) => a + (x.toAt - x.fromAt), 0);
    let round = Math.max(-1, ...f.segments.map((x) => x.round ?? -1)) + 1;
    for (;;) {
      const ms = roundMs();
      // Rounds until the minutes are over and at least 5 Living Seed blooms are in; at most 5 minutes more for the blooms.
      if (ms >= f.wanted.minutes * 60_000 && f.counts.seedBlooms >= 5) break;
      if (ms >= (f.wanted.minutes + 5) * 60_000) { console.log(`only ${f.counts.seedBlooms} Living Seed blooms after ${f.wanted.minutes + 5} minutes`); break; }
      await buffs.keep();
      f.segments.push(await playRound(c, s, round));
      save(file, f, c);
      console.log(`round ${round}`, f.counts);
      round++;
    }
    if (!f.segments.some((x) => x.kind === "noglyph")) f.segments.push(await noglyph(c, s));
  });
}

async function mana(): Promise<void> {
  await capture("mana", 12, async (c, s, f, buffs, file) => {
    const has = (kind: DruidSegmentKind) => f.segments.some((x) => x.kind === kind);
    const tank = tankOf(s);
    let hurtRound = f.segments.length;
    /** Healing Touch on the lowest member until the mana is below `share` (overheal or not). */
    const spendTo = async (share: number) => {
      for (let guard = 0; manaShare() >= share; guard++) {
        if (guard > 60) throw new Error(`the mana stays at or above ${share * 100} % after 60 Healing Touches`);
        // No hurt plan here: seen live (25 Nov), the members out of combat regenerate (and the bots eat) to full within the ~12 s
        // that hurting nine of them takes, and the mana rose. Overhealing costs the same mana; the heals are logged as they are.
        await castAt(c, SPELL.healingTouch, resolver(s, 0)("lowest"));
      }
    };
    const segment = async (kind: DruidSegmentKind, body: () => Promise<void>) => {
      if (has(kind)) return;
      await buffs.keep();
      const fromAt = pageNow(), held = buffIds(s.player);
      await body();
      c.read();
      f.segments.push({ kind, run: c.run, fromAt, toAt: pageNow(), from: 0, to: 0, buffs: held, glyphs: [...GLYPHS] });
      save(file, f, c);
      console.log(kind, f.counts);
    };
    // *-rest: the mana below its maximum, then 30 s without a cast. *-fsr: five times one Rejuvenation and 10 s without a cast; the
    // mana first below 70 % so that it never stands at its maximum (where regeneration stops and shows nothing). The five-second
    // switch (U l.13330–13333) is compared as an amount per window between the 2 s packets (P l.2022–2025), Task 10j.
    const rest = async () => { await spendTo(0.8); await c.pause(30_000); };
    const fsr = async () => { await spendTo(0.7); for (let i = 0; i < 5; i++) { await castAt(c, SPELL.rejuvenation, tank); await c.pause(10_000); } };
    if (!has("fight-rest") || !has("fight-fsr") || !has("fight-innervate")) {
      if (c.npcs.size !== 2) throw new Error("the fight segments need the setup's two NPCs: run setup again");
      // Paritydru in the NPCs' combat: a heal on the tank (S l.3180–3184, ThreatManager ForwardThreatForAssistingMe).
      await castAt(c, SPELL.rejuvenation, tank);
      await c.until("UnitAffectingCombat('player')", 10_000, "Paritydru in combat");
      await segment("fight-rest", rest);
      await segment("fight-fsr", fsr);
      await segment("fight-innervate", async () => {
        await spendTo(0.5);
        await selfSay([`.cooldown ${SPELL.innervate}`]);
        await castAt(c, SPELL.innervate, s.player);
        await c.pause(10_000);
        for (let i = 0; i < 3; i++) await castAt(c, SPELL.healingTouch, resolver(s, 0)("lowest"));
      });
    }
    if (s.npcs.length > 0) {
      // The NPCs go (`.npc delete` with each selected, S2b's done), then `.combatstop` (CM l.3272) and out of combat.
      c.dropNpcs();
      for (const npc of s.npcs) { await npcTarget(npc); say([".npc delete"]); await sleep(500); }
      s.npcs = [];
      storeState(s);
      await selfSay([".combatstop"]);
      await c.until("not UnitAffectingCombat('player')", 60_000, "Paritydru out of combat");
    }
    await segment("calm-rest", rest);
    await segment("calm-fsr", fsr);
    // caster [Fable]: no HoT of Paritydru's on anyone before and after each form change, so that none made in one form ticks in
    // the other; `.unaura 33891` takes the form and with it 34123 on the raid and Master Shapeshifter's 48422.
    await segment("caster", async () => {
      await c.until("not ParityDruid.anyHots()", 60_000, "every HoT of Paritydru's expired");
      await selfSay([`.unaura ${TREE.form}`]);
      try {
        await hurt(c, s, hurtRound++);
        const who = resolver(s, 1);
        await castAt(c, SPELL.rejuvenation, who("group1"));
        await castAt(c, SPELL.regrowth, who("group2"));
        await castAt(c, SPELL.nourish, who("lowest"));
        await castAt(c, SPELL.healingTouch, who("lowest"));
        await c.until("not ParityDruid.anyHots()", 60_000, "every HoT of Paritydru's expired");
      } finally {
        await selfSay([`.aura ${TREE.form}`]);
      }
    });
  });
}

async function done(): Promise<void> {
  install();
  const s = loadState();
  for (const npc of s.npcs) { await npcTarget(npc); say([".npc delete"]); await sleep(500); }
  // Every bot passive, the warrior too (controller, 25 Nov 2026: nothing left fighting or buffing after a capture; the plan's
  // `co -passive` would wake them on GM Island with nobody to watch them).
  for (const m of s.members.filter((x) => x.role !== "druid")) await whisper(m.name, ["co +passive", "nc +passive"]);
  const warrior = s.members.find((m) => m.role === "tank");
  if (warrior) await memberSay(warrior.guid, [`.learn ${VIGILANCE}`]);
  await clearTarget();
  lua("ParityDruid.state = nil ParityDruid.guids = nil");
  // GM mode: the reference client's Lua cannot read PLAYER_FLAGS_GM, and `.mgt raid heal` turns it off anyway (MGT l.776, Spectate).
  console.log("done; GM mode stays off (type .gm on if wanted)");
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
function positive(name: string, fallback: number): number {
  const value = Number(flag(name) ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} ${flag(name)} is not a positive whole number`);
  return value;
}

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup, probe, config, raid, mana, done };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-druid.ts setup|probe|config|raid|mana|done");
  mkdirSync(OUT, { recursive: true });
  await run();
}
