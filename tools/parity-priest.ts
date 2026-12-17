// The Discipline Priest's check against the AzerothCore reference server (stage S7b, docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md
// "S7b"; plan docs/superpowers/plans/2026-12-07-disc-priest-s7b.md): Paritypri heals a raid of player bots (mod-wotlk-training's
// `.mgt raid heal`, made passive with mod-playerbots' `passive` strategy), shields members that NPCs break, uses her cooldowns and
// cures, all through the reference client's real cast path, and the tool stores the server's packets, decoded
// (tools/parity-spells-decode.ts), each with its time on the server's clock (tools/parity-dk.ts ServerClock).
//   bash tools/parity-login.sh Paritypri
//   node tools/parity-priest.ts setup raid|shields|cooldowns|cures   the lock, the snapshot, .gm off, the kit, GM Island, the raid, buffs
//   node tools/parity-priest.ts probe        one PW:S, one Flash Heal, one Penance: do the packets decode, does the clock hold?
//   node tools/parity-priest.ts config       the server's update interval, mana rate and spell queue, by key
//   node tools/parity-priest.ts raid [--minutes 18] [--resume]                                → paritypri-raid.json (rounds, bounce, flash50)
//   node tools/parity-priest.ts shields [--segment break|self|aegis|window|mending] [--minutes n] [--resume]  → paritypri-shields.json
//   node tools/parity-priest.ts cooldowns [--segment suppress|infusion|focus|probe|hymn|regen] [--resume]    → paritypri-cooldowns.json
//   node tools/parity-priest.ts cures [--segment disease|magic|offensive] [--resume]                       → paritypri-cures.json
//   node tools/parity-priest.ts restore      puts the reference back from the snapshot, checks it, releases the lock (safe twice)
// One browser tab with the reference client, in the world as Paritypri (GM level 3), with the preview servers gateway
// (--test-login --agent) and web; browser work runs in one worktree at a time. Everything goes through `node tools/agent.ts`
// (tools/parity-drive.ts); this tool reads no configuration file or credentials (`config` greps single keys, parity-drive.ts
// readConfig).
//
// The reference server is shared by the worktrees (owner, 6 Dec 2026; Fable's rules "Parallel branches"): `setup` takes the lock
// (tools/parity-lock.ts) and refuses while another worktree holds it; `restore` releases it. A lock of another worktree is never taken
// over, however old [Fable, 6 Dec 2026, S7b Q4]. The snapshot of what a capture changes is written to disk before the first change
// [S7b Q3], so `restore` also works after a crash.
//
// The reference client's cast path: casts go through CastSpellByID at the current target (SpellApi.ts l.170 ignores a unit argument);
// members are targeted with TargetUnit("raidN") and NPCs by click, every targeting checked with UnitGUID('target'). The client sends
// a cast without checking the cooldown (src/world/Spells.ts l.271–322), so the server answers every probe.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import data from "../src/generated/characters.json" with { type: "json" };
import { KITS, RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { agent, Buffs, freeCode, guidOf, lua, markPackets, playerGuid, readConfig, say, sleep, timedPacketsOf, type TimedPacket } from "./parity-drive.ts";
import { guidText, jsonable, objects, position, goXyz, ServerClock, SIZE_CHOICE, stampClocks } from "./parity-dk.ts";
import { decodeDruidKept, GROUPS, KEPT, Stop } from "./parity-druid.ts";
import { lockHolder, releaseLock, takeLock } from "./parity-lock.ts";
import {
  decodeChannelStart, decodeChannelUpdate, decodeCooldownEvent, decodeDispelFailed, decodeSpellDispelLog, type AuraSlot, type UnitValues,
} from "./parity-spells-decode.ts";
import { collectorFor, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

/** The priest's kit, KITS["priest:healer"] (src/engine/character/specs.ts). */
export const SPELL = {
  shield: 48066, flashHeal: 48071, greaterHeal: 48063, bindingHeal: 48120, desperatePrayer: 48173, renew: 48068, prayerOfHealing: 48072,
  penance: 53007, mending: 48113, painSuppression: 33206, powerInfusion: 10060, innerFocus: 14751, divineHymn: 64843, hymnOfHope: 64901,
  dispelMagic: 988, abolishDisease: 552, innerFire: 48168,
} as const;
/**
 * The parity's kit as a set, for the setup's kit check (parity-spells.ts kitCheckFor): the starter, KITS["priest:healer"]'s first entries.
 * The full bar's spells after them (17 Dec 2026) have no parity run.
 */
export const PRI_KIT: ReadonlySet<number> = new Set(Object.values(SPELL));
if ((KITS["priest:healer"] ?? []).slice(0, PRI_KIT.size).some((id) => !PRI_KIT.has(id))) throw new Error("parity-priest.ts: the parity kit is not KITS[\"priest:healer\"]'s starter");

/** The auras the program, the segments and the view read (spell_priest.cpp = PRI; characters.json names). */
export const AURA = {
  weakenedSoul: 6788, borrowedTime: 59891, renewedHope: 63944, grace: 47930, inspiration: 15359, divineAegis: 47753, prayerOfMending: 48111,
  innerFire: 48168, innerFocus: 14751, powerInfusion: 10060, painSuppression: 33206, focusedWill: 45242, divineHymn: 64844, hymnOfHope: 64904,
  revitalized: 71584, blessedHealing: 70772, frostFever: 67767,
} as const;

/** The spells the logs name that the program does not cast as such. */
export const LOGGED = {
  /** Penance: the heal, the heal channel, the cast (rank 4). */
  penanceHeal: 52985, penanceChannel: 52988, penance: 53007,
  /** Prayer of Mending's heal and its jump's visual cast (SAE l.7048–7049). */
  mendingHeal: 33110, mendingJump: 41637,
  /** Glyph of Power Word: Shield's heal. */
  glyphOfShield: 56160,
  /** Rapture: the priest's own mana 47755, the target's mana 63654 and runic power 63652 (SpellAuras.cpp l.1817, l.1827). */
  raptureSelf: 47755, raptureRunic: 63652, raptureMana: 63654,
  /** Echoes of Light, Althor's Abacus's heal (SI l.1897). */
  echoesOfLight: 71610,
  /** Abolish Disease's periodic cure. */
  abolishDiseaseEffect: 10872,
} as const;

/** The members whose shields may break: never the warrior (rage) or the rogue (energy), whose Rapture gains are not built [Fable, 6 Dec 2026, S7b Q2]. */
export const SHIELD_HOLDERS: readonly string[] = ["priest-self", "paladin", "priest", "mage", "hunter", "warlock", "deathknight", "druid"];
/** S3b's kept opcodes (parity-druid.ts KEPT) and the priest's new ones (Task 2). */
export const KEPT_PRI: readonly string[] = [...KEPT, "MSG_CHANNEL_START", "MSG_CHANNEL_UPDATE", "SMSG_COOLDOWN_EVENT", "SMSG_SPELLDISPELLOG", "SMSG_DISPEL_FAILED"];

/**
 * The raid's groups (S3b's GROUPS, parity-druid.ts, with Paritypri in the trainee's place): group 1 Paritypri, warrior, paladin,
 * priest, mage; group 2 hunter, rogue, warlock, deathknight, druid. "priest-self" is Paritypri, "priest" the passive bot priest.
 */
export const PRI_GROUPS = {
  1: GROUPS[1].map((c, i) => (i === 0 ? "priest-self" : c)),
  2: [...GROUPS[2]],
} as const;

export type At = "tank" | "self" | "lowest" | "group1" | "group2" | "soul";
export interface Step { spell: number; at: At; expect?: 9 | 111; before?: string[] }
export interface Round { steps: Step[] }

/** SPELL_FAILED_TARGET_AURASTATE (SD l.1048): PW:S at a Weakened Soul holder (6788 is PW:S's ExcludeTargetAuraSpell, SI l.1860–1861). */
const TARGET_AURASTATE = 111;

/**
 * The raid capture's round r (about 40 s). `lowest` is the member the round hurt most, never the tank. `soul` is the round's first
 * PW:S target, which still holds Weakened Soul.
 * - every round: PW:S lowest; PW:S self (an instant after PW:S: Borrowed Time stays, SAE l.1249–1253); Flash Heal lowest (it
 *   consumes Borrowed Time; its cast time is hasted 25 %); PoM tank; Penance lowest; Renew group1; Binding Heal group2 (she is
 *   hurt); Greater Heal tank; Prayer of Healing at group2 in odd rounds, group1 in even ones (its party only);
 * - r % 3 === 2: PW:S at `soul`, expecting SPELL_FAILED_TARGET_AURASTATE 111 (SI l.1860), after the Flash Heal so that Borrowed
 *   Time's three steps stay together;
 * - r % 4 === 3: Desperate Prayer on herself after `.cooldown 48173` (her share is below 60 % that round, priHurtPlan);
 * - r % 5 === 4: Divine Hymn after `.cooldown 64843` (its 8 min cooldown is not compared).
 */
export function roundPlan(r: number): Round {
  const steps: Step[] = [
    { spell: SPELL.shield, at: "lowest" },
    { spell: SPELL.shield, at: "self" },
    { spell: SPELL.flashHeal, at: "lowest" },
  ];
  if (r % 3 === 2) steps.push({ spell: SPELL.shield, at: "soul", expect: TARGET_AURASTATE });
  steps.push(
    { spell: SPELL.mending, at: "tank" },
    { spell: SPELL.penance, at: "lowest" },
    { spell: SPELL.renew, at: "group1" },
    { spell: SPELL.bindingHeal, at: "group2" },
    { spell: SPELL.greaterHeal, at: "tank" },
    { spell: SPELL.prayerOfHealing, at: r % 2 === 1 ? "group2" : "group1" },
  );
  if (r % 4 === 3) steps.push({ spell: SPELL.desperatePrayer, at: "self", before: [`.cooldown ${SPELL.desperatePrayer}`] });
  if (r % 5 === 4) steps.push({ spell: SPELL.divineHymn, at: "self", before: [`.cooldown ${SPELL.divineHymn}`] });
  return { steps };
}

/** The shares of maximum health the hurt plan uses, distinct (copied from parity-druid.ts SHARES, l.94, which is not exported). */
const SHARES = [0.3, 0.38, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.9] as const;
/** Paritypri's own share by round mod 4: below 0.85 for Binding Heal, below 0.6 in the Desperate Prayer round (r % 4 === 3). */
const HER_SHARES = [0.78, 0.7, 0.62, 0.54] as const;

/**
 * Each member's share of maximum health for round r: distinct, ≥ 7 below 1, her own below 0.85, the tank absent (the NPCs hurt him).
 * After S3b's hurtPlan (parity-druid.ts): the shares turned by one place each round. Units are the classes of PRI_GROUPS; the live
 * part resolves them to raid tokens.
 */
export function priHurtPlan(r: number): { unit: string; role: "priest" | "tank" | "other"; group: 1 | 2; share: number }[] {
  const her = HER_SHARES[r % HER_SHARES.length]!;
  const rest = SHARES.filter((s) => s !== her);
  const others = ([1, 2] as const).flatMap((group) => PRI_GROUPS[group].filter((c) => c !== "priest-self" && c !== "warrior").map((unit) => ({ unit, group })));
  return [
    { unit: "priest-self", role: "priest" as const, group: 1 as const, share: her },
    ...others.map((m, i) => ({ unit: m.unit, role: "other" as const, group: m.group, share: rest[(i + r) % rest.length]! })),
  ];
}

/** The probe send times (page clock offsets from the start) for a cooldown expected to end at `end`: end − 1000, then end − 300 + 100k. */
export function probeTimes(end: number, count = 12): number[] { return [end - 1000, ...Array.from({ length: count }, (_, k) => end - 300 + 100 * k)]; }

export type PriCapture = "raid" | "shields" | "cooldowns" | "cures";
export type PriSegmentKind = "round" | "bounce" | "flash50" | "break" | "self" | "aegis" | "window" | "mending"
  | "suppress" | "infusion" | "focus" | "probe" | "hymn" | "regen" | "disease" | "magic" | "offensive";
export interface PriPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export interface PriSegment { kind: PriSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; round?: number; note?: string }
export interface PriMember { name: string; guid: string; cls: string; group: 1 | 2; role: "priest" | "tank" | "other"; power: "mana" | "rage" | "energy" | "runic"; pos: { x: number; y: number; z: number } }
/** A record the tool made at a page time (`pageAt`, of run `run`), put on the server's clock at every save (`serverAt`, by its run's offset). */
export interface Stamped { serverAt: number; pageAt: number; run: number }
export interface PriFixture {
  source: string; taken: string; capture: PriCapture; commits: { azerothcore: string; playerbots: string };
  config: { mapUpdateInterval: number; minWorldUpdateTime: number; manaRate: number; spellQueue: boolean; spellQueueWindow: number };
  player: string; members: PriMember[]; units: { entry: number; guid: string; role: "npc" | "breaker" | "caster" }[];
  buffs: number[]; gear: Record<number, number>;
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: PriSegment[];
  refusals: (Stamped & { spell: number; result: number; error: string })[];
  /** Every GM command the tool sent, with the server time it was sent (the page clock put on the server's). */
  commands: (Stamped & { text: string; unit: string | null })[];
  /** The cooldown probes: each cast sent at `sentAt` ms after the measured cast, and the server's answer. */
  probes: (Stamped & { spell: number; sentAt: number; answer: "not-ready" | "accepted" | "other" })[];
  /**
   * Positions at each round's or segment's start (agent.ts objects; Paritypri from agent state), and the members' maximum health then
   * (UnitHealthMax): the server sends a maximum only when it changes, so a run without a change has none in its update values (the
   * shields capture before 6 Dec 2026 17:50 has none).
   */
  positions: (Stamped & { at: Record<string, { x: number; y: number; z: number }>; max?: Record<string, number> })[];
  packets: PriPacket[]; counts: Record<string, number>;
  wanted: { minutes?: number; stopped?: string; choice: string };
}

// ------------------------------------------------------------------ the snapshot and restore, pure [Fable, 6 Dec 2026, S7b Q3]

/** Paritypri's spot (agent state's position, the map with it). */
export interface Spot { map: number; x: number; y: number; z: number; o?: number }
/** A bot of the raid as the snapshot's selects found it: its stored strategies by key (co, nc, dead) and which of BOT_SPELLS it has. */
export interface BotSnapshot { name: string; guid: number; strategies: Record<string, string>; spells: number[] }
/** What the snapshot holds before the first change [S7b Q3]. */
export interface SnapshotState { spot: Spot; auras: number[]; kit: number[]; group: string[]; bots: BotSnapshot[] }
/**
 * One change the tool makes to the reference, recorded before it is sent (a crash between the two leaves an entry whose undo is a
 * no-op): a spell `.learn`ed on Paritypri; a unit spawned (its GUID, hex without 0x, written once the spawn answers); a bot's strategy
 * changed by whisper; a spell `.unlearn`ed on a bot (Vigilance 50720 on the warrior); `.cheat power` on; the raid summoned
 * (`.mgt raid heal`); an aura put on a bot by `.aura`.
 */
export type Change =
  | { kind: "learn"; spell: number }
  | { kind: "unit"; entry: number; guid?: string }
  | { kind: "strategy"; bot: string; engine: "co" | "nc"; change: string }
  | { kind: "unlearn"; bot: string; spell: number }
  | { kind: "cheatPower" }
  | { kind: "raid" }
  | { kind: "botAura"; bot: string; spell: number };
export interface Snapshot extends SnapshotState { worktree: string; taken: string; changes: Change[] }
/** The bots' spells the snapshot selects: Vigilance (the warrior) and the S6b bot priest's four (Task 7 Step 6). */
export const BOT_SPELLS: readonly number[] = [50720, 48066, 47515, 47788, 33206];

export function newSnapshot(state: SnapshotState, worktree = process.cwd(), taken = new Date().toISOString()): Snapshot {
  return { ...structuredClone(state), worktree, taken, changes: [] };
}
/** The snapshot with `change` recorded (once: the same change again is not a second entry). */
export function recordChange(s: Snapshot, change: Change): Snapshot {
  const same = (c: Change) => JSON.stringify(c) === JSON.stringify(change);
  return { ...s, changes: s.changes.some(same) ? [...s.changes] : [...s.changes, change] };
}
/** A strategy list as PB stores it ("+a,+b", PlayerbotRepository.cpp FormatStrategies) or answers it ("a, b"), as names. */
export const strategyNames = (list: string): string[] => list.split(",").map((x) => x.trim().replace(/^[+-]/, "")).filter(Boolean);

/**
 * What the reference shows now, as far as `restore` read it; an undefined part is unknown (the matching undo is sent, or skipped where
 * sending it blind could change something). `known`: Paritypri's known spells among the recorded learns; `auras`: hers; `units`: the
 * recorded units still there; `strategies`: an online bot's current lists (PB's "co ?" and "nc ?" answers); `botSpells`: a bot's
 * spells of BOT_SPELLS by the select (after its save); `online`: the bots logged in; `botAuras`: auras on a bot now.
 */
export interface Now {
  known?: number[]; auras?: number[]; units?: string[]; strategies?: Record<string, { co?: string[]; nc?: string[] }>;
  botSpells?: Record<string, number[]>; online?: string[]; botAuras?: Record<string, number[]>; cheatPower?: boolean; spot?: Spot; inGroup?: boolean;
}

/**
 * The commands that put the reference back to the snapshot, given what it shows now (S7b Q3, condition 2: a second run finds nothing
 * to do). The order is the plan's (Task 6 Step 2): the units, the bots' auras, their strategies, Vigilance, the bots out, then
 * Paritypri's auras, learned spells, `.cheat power`, spot and raid. Forms: `.cmd` on Paritypri (nothing selected), `@<who> .cmd` with
 * a bot (by name) or a unit (hex GUID) selected, `><bot> text` a whisper, `lua <code>` in the page.
 */
export function undoList(s: Snapshot, now: Now): string[] {
  const out: string[] = [];
  const recorded = <K extends Change["kind"]>(kind: K) => s.changes.filter((c): c is Extract<Change, { kind: K }> => c.kind === kind);
  for (const u of recorded("unit")) if (u.guid && now.units?.includes(u.guid)) out.push(`@${u.guid} .npc delete`);
  for (const a of recorded("botAura")) if (now.botAuras?.[a.bot]?.includes(a.spell)) out.push(`@${a.bot} .unaura ${a.spell}`);
  for (const b of s.bots) {
    const current = now.strategies?.[b.name];
    if (!current) continue;
    for (const engine of ["co", "nc"] as const) {
      const stored = b.strategies[engine], have = current[engine];
      if (stored === undefined || have === undefined) continue;
      const want = strategyNames(stored);
      const changes = [...want.filter((x) => !have.includes(x)).sort().map((x) => `+${x}`), ...have.filter((x) => !want.includes(x)).sort().map((x) => `-${x}`)];
      if (changes.length > 0) out.push(`>${b.name} ${engine} ${changes.join(",")}`);
    }
  }
  for (const u of recorded("unlearn")) if (!now.botSpells?.[u.bot]?.includes(u.spell) && (now.botSpells?.[u.bot] !== undefined || now.online?.includes(u.bot))) out.push(`@${u.bot} .learn ${u.spell}`);
  if (recorded("raid").length > 0) for (const name of now.online ?? []) out.push(`.playerbots bot remove ${name}`);
  for (const id of now.auras ?? []) if (!s.auras.includes(id)) out.push(`.unaura ${id}`);
  for (const l of recorded("learn")) if (now.known?.includes(l.spell)) out.push(`.unlearn ${l.spell}`);
  if (recorded("cheatPower").length > 0 && now.cheatPower !== false) out.push(".cheat power off");
  if (now.spot && (now.spot.map !== s.spot.map || Math.hypot(now.spot.x - s.spot.x, now.spot.y - s.spot.y, now.spot.z - s.spot.z) > 1)) {
    out.push(`.go xyz ${s.spot.x.toFixed(3)} ${s.spot.y.toFixed(3)} ${s.spot.z.toFixed(3)} ${s.spot.map}${s.spot.o === undefined ? "" : ` ${s.spot.o.toFixed(4)}`}`);
  }
  if (now.inGroup && s.group.length === 0) out.push("lua LeaveParty()");
  return out;
}

/** The snapshot's selects (select-only, Task 6 Step 2): the bots' stored strategies and their BOT_SPELLS rows, Paritypri's kit rows. */
export interface Selects { store: { guid: number; key: string; value: string }[]; spells: { guid: number; spell: number }[] }
/** Every row that differs between two selects, named; none when equal (restore throws on any and keeps the snapshot file). */
export function diffSelects(before: Selects, after: Selects): string[] {
  const out: string[] = [];
  const store = (x: Selects) => new Map(x.store.map((r) => [`${r.guid} ${r.key}`, r.value]));
  const a = store(before), b = store(after);
  for (const k of [...new Set([...a.keys(), ...b.keys()])].sort()) {
    if (a.get(k) !== b.get(k)) out.push(`playerbots_db_store ${k}: ${a.get(k) ?? "missing"} → ${b.get(k) ?? "missing"}`);
  }
  const spells = (x: Selects) => new Set(x.spells.map((r) => `${r.guid} ${r.spell}`));
  const sa = spells(before), sb = spells(after);
  for (const k of [...new Set([...sa, ...sb])].sort()) {
    if (sa.has(k) !== sb.has(k)) out.push(`character_spell ${k}: ${sa.has(k) ? "present" : "missing"} → ${sb.has(k) ? "present" : "missing"}`);
  }
  return out;
}

/**
 * The hymn's spread [Fable, 6 Dec 2026, S7b Q6]: the mana percentages, sorted, each more than ten points below the one before, so that
 * regeneration during the 8 s channel cannot swap the three lowest Hymn of Hope picks.
 */
export function manaSpreadOk(pcts: readonly number[]): boolean {
  const sorted = [...pcts].sort((a, b) => b - a);
  return sorted.every((p, i) => i === 0 || sorted[i - 1]! - p > 10);
}

// ------------------------------------------------------------------ the live parts: constants

const OUT = "tests/fixtures/spells";
const STATE_DIR = join(tmpdir(), "wotlk-reference");
/** The snapshot of what the captures change, never in the repository [Fable, 6 Dec 2026, S7b Q3]. */
export const SNAPSHOT_PATH = join(STATE_DIR, "paritypri-before.json");
/** The setup's result (members, units, held buffs), on disk so that a page reload does not lose it. */
const SETUP_PATH = join(STATE_DIR, "paritypri-setup.json");
/** The spell whose cooldown shows the client's GCD: Renew, an instant with StartRecoveryTime 1500. */
const GCD_SPELL = SPELL.renew;
/** The premade's talents and glyphs (characters.json specs["priest:healer"], S7a1). */
const PREMADE = (data.specs as Record<string, { talents: number[]; glyphs: number[] }>)["priest:healer"]!;
/** Every spell the setup checks with IsSpellKnown and `.learn`s if missing: the kit, the premade's talents and glyphs. */
const WANTED: readonly number[] = [...new Set([...PRI_KIT, ...PREMADE.talents, ...PREMADE.glyphs])];
/** Her buffs in the setup's order (Inner Fire held, S7a2 Task 10; the raid buffs as S3b), kept by parity-drive.ts Buffs. */
const BUFF_LIST: readonly number[] = [...specOf("priest", "healer").self, ...RAID_BUFFS];
const NPC_ENTRY = 32854;
/** Risen Reaver: level 80 elite, DamageModifier 5, no script; the shield breakers [Fable, 6 Dec 2026, S7b Q1]. */
const REAVER_ENTRY = 28242;
const VIGILANCE = 50720;
/** The wand's Shoot (the reference client's CastSpellByID of 5019 at the current target). */
const SHOOT = 5019;
/**
 * The bounce's spell power buff: Flask of the Frost Wyrm 53755, two auras only, MOD_DAMAGE_DONE 13 and MOD_HEALING_DONE 135, +125
 * each (node tools/spell-dump.ts 53755). Its first PW:S is stronger than the second, so the second bounces (PRI l.744–760).
 */
const SPELL_POWER_BUFF = 53755;
/** Three harmful magic auras for Dispel Magic: Slow 31589, Shadow Word: Pain 48125, Immolate 47811 (spell-dump; magic [I], seen in the log). */
export const MAGIC_DEBUFFS: readonly number[] = [31589, 48125, 47811];
/** Two magic buffs for the offensive dispel: Power Word: Fortitude 48161, Arcane Intellect 42995. */
const MAGIC_BUFFS: readonly number[] = [48161, 42995];
/**
 * The window's area spell (Task 9 Step 1) [Fable, 6 Dec 2026, S7b Q1]: Runic Smash 62465 (Thorim's Runic Colossus, boss_thorim.cpp
 * l.118): one effect, SCHOOL_DAMAGE 9425–10575 (Spell.dbc base points 9424, die sides 1151), implicit target A 22 TARGET_SRC_CASTER, radius
 * 10 yd, instant, no duration, no spell script (acore_world.spell_script_names has no row). Found by scanning Spell.dbc for one-effect
 * instant SCHOOL_DAMAGE spells with radius ≥ 8 and a hit above a PW:S (≈ 6 500); target B (UNIT_SRC_AREA_ENEMY) is not read by
 * SpellRecords [I], checked by the hits in the log. It breaks a fresh PW:S with one hit. Cast by a dummy 32854 (faction 7, never attacks).
 */
const AREA_SPELL = 62465;
/** The members' farthest distance (yd) from the stack's middle before a capture stops (Task 6 Step 4). */
const STACK_RADIUS = 15;
/** The seconds an NPC may go without a threat packet before the capture stops (as S3b). */
const THREAT_SILENCE_MS = 15_000;
export const CLASS_OF_ID: Record<number, string> = { 1: "warrior", 2: "paladin", 3: "hunter", 4: "rogue", 5: "priest", 6: "deathknight", 8: "mage", 9: "warlock", 11: "druid" };
const POWER_OF_CLASS: Record<string, PriMember["power"]> = { warrior: "rage", rogue: "energy", deathknight: "runic" };
/** Auras of the passive bot priest's on a member that stop a capture (the passive strategy failed; Task 6 Step 4). */
const FOREIGN: ReadonlySet<number> = new Set([AURA.weakenedSoul, SPELL.shield, AURA.divineAegis, 41635, 48110, AURA.prayerOfMending, AURA.inspiration, SPELL.renew]);
/** The spells whose cooldown the tool clears with `.cooldown` before a cast: it does not wait for the client's cooldown display. */
const CLEARED: ReadonlySet<number> = new Set([SPELL.desperatePrayer, SPELL.divineHymn, SPELL.hymnOfHope]);

// ------------------------------------------------------------------ the database, select-only

const DB_CONTAINER = "wotlk-browser-ac-database";
/**
 * One select inside the database container, with the container's own variable for the password (never read or printed here). Refuses
 * anything but one plain select (no quote, backtick, dollar, backslash or second statement).
 */
export function select(sql: string): string[][] {
  if (!/^select\s/i.test(sql) || /[;"`$\\]/.test(sql)) throw new Error(`not one plain select: ${sql}`);
  const out = execFileSync("docker", ["exec", DB_CONTAINER, "sh", "-c", `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N -B -e "${sql}"`],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return out.split("\n").filter((l) => l.length > 0).map((l) => l.split("\t"));
}
const nameList = (names: readonly string[]): string => names.map((n) => { if (!/^[A-Za-z]+$/.test(n)) throw new Error(`not a character name: ${n}`); return `'${n}'`; }).join(",");
/** The characters by name: low GUID, class, online. */
export function characters(names: readonly string[]): { name: string; guid: number; cls: string; online: boolean }[] {
  if (names.length === 0) return [];
  return select(`select guid, name, class, online from acore_characters.characters where name in (${nameList(names)})`)
    .map(([g, n, c, o]) => ({ guid: Number(g), name: n!, cls: CLASS_OF_ID[Number(c)] ?? `class${c}`, online: o === "1" }));
}
/** The snapshot's selects: the bots' stored strategies (co, nc, dead) and BOT_SPELLS rows, and Paritypri's rows of WANTED. */
function readSelects(botGuids: readonly number[], her: number): Selects {
  const bots = botGuids.join(",");
  const store = botGuids.length === 0 ? [] : select(`select s.guid, s.key, s.value from acore_playerbots.playerbots_db_store s where s.guid in (${bots}) and s.key in ('co','nc','dead') order by s.guid, s.key`)
    .map(([g, k, v]) => ({ guid: Number(g), key: k!, value: v ?? "" }));
  // A row counts when its spell is known in some spec: `.unlearn` of a talent's spell keeps the row with specMask 0
  // (Player::removeSpell, P l.3550–3562: PLAYERSPELL_CHANGED, not REMOVED, for a spell with a talent cost; seen live, 6 Dec 2026, for 48173 and 53007).
  const spells = select(`select guid, spell from acore_characters.character_spell where specMask <> 0 and (${botGuids.length === 0 ? "" : `(guid in (${bots}) and spell in (${BOT_SPELLS.join(",")})) or `}(guid = ${her} and spell in (${WANTED.join(",")}))) order by guid, spell`)
    .map(([g, sp]) => ({ guid: Number(g), spell: Number(sp) }));
  return { store, spells };
}

// ------------------------------------------------------------------ the snapshot on disk

/**
 * The snapshot on disk: `selects` is the baseline restore compares with (the raid's bots and her); `early` every bot's stored
 * strategies (co, nc, dead) and BOT_SPELLS rows before the first change; `unknownStore` bots whose stored strategies were not read
 * before a change (restore does not compare them, and says so).
 */
interface SnapshotFile extends Snapshot { her: number; selects: Selects; early: Selects; unknownStore?: number[] }
/** Every bot's stored strategies and BOT_SPELLS rows (the snapshot's first select, before `.mgt raid heal` resets them). */
function readEarly(): Selects {
  const store = select("select s.guid, s.key, s.value from acore_playerbots.playerbots_db_store s where s.key in ('co','nc','dead') order by s.guid, s.key")
    .map(([g, k, v]) => ({ guid: Number(g), key: k!, value: v ?? "" }));
  const guids = [...new Set(store.map((r) => r.guid))];
  const spells = guids.length === 0 ? [] : select(`select guid, spell from acore_characters.character_spell where specMask <> 0 and guid in (${guids.join(",")}) and spell in (${BOT_SPELLS.join(",")}) order by guid, spell`)
    .map(([g, sp]) => ({ guid: Number(g), spell: Number(sp) }));
  return { store, spells };
}
const readSnapshot = (): SnapshotFile | undefined => (existsSync(SNAPSHOT_PATH) ? JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as SnapshotFile : undefined);
function writeSnapshot(s: SnapshotFile): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
/** A change recorded in the snapshot file before the tool sends it (Task 6 Step 2). */
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${SNAPSHOT_PATH}: run setup first`);
  writeSnapshot(recordChange(s, change) as SnapshotFile);
}
/** A spawned unit's GUID written into its recorded entry (the first of that entry still without one). */
function recordUnitGuid(entry: number, guid: string): void {
  const s = readSnapshot()!;
  const open = s.changes.find((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.entry === entry && c.guid === undefined);
  if (open) open.guid = guid; else s.changes.push({ kind: "unit", entry, guid });
  writeSnapshot(s);
}
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();

// ------------------------------------------------------------------ the page

/** A GUID as the reference client's UnitGUID writes it: 0x and 16 upper-case hex digits (src/world/WorldApi.ts l.358–362). */
export const luaGuid = (guid: string): string => `0x${BigInt(guid).toString(16).toUpperCase().padStart(16, "0")}`;
/** A GUID as agent.ts names objects: hex, no 0x. */
const hexOf = (guid: string): string => BigInt(guid).toString(16);
/** The page's helpers (ParityPri): a member's unit token by GUID, its target, its auras (buffs and debuffs), health and mana shares. */
const HELPERS = `ParityPri = ParityPri or {}
local P = ParityPri
function P.unit(guid)
  if UnitGUID('player') == guid then return 'player' end
  for i = 1, 40 do if UnitGUID('raid' .. i) == guid then return 'raid' .. i end end
end
function P.target(guid) local u = P.unit(guid) if u then TargetUnit(u) end return u end
function P.auras(guid)
  local u = P.unit(guid) if not u then return '' end
  local out = {}
  for _, f in ipairs({ UnitBuff, UnitDebuff }) do
    for i = 1, 40 do local name, _, _, _, _, _, _, _, _, _, id = f(u, i) if not name then break end out[#out + 1] = id end
  end
  return table.concat(out, ' ')
end
function P.has(guid, id)
  local u = P.unit(guid) if not u then return false end
  for _, f in ipairs({ UnitBuff, UnitDebuff }) do
    for i = 1, 40 do local name, _, _, _, _, _, _, _, _, _, s = f(u, i) if not name then break end if s == id then return true end end
  end
  return false
end
function P.health(guid) local u = P.unit(guid) if not u then return -1, -1 end return UnitHealth(u), UnitHealthMax(u) end
function P.share(guid) local h, m = P.health(guid) if m <= 0 then return -1 end return h / m end
function P.mana(guid) local u = P.unit(guid) if not u then return -1 end local m = UnitPowerMax(u, 0) if m <= 0 then return -1 end return UnitPower(u, 0) / m end
function P.dead(guid) local u = P.unit(guid) if not u then return false end return UnitIsDeadOrGhost(u) and true or false end
if not P.counter then P.frames = 0 P.counter = CreateFrame('Frame') P.counter:SetScript('OnUpdate', function() P.frames = P.frames + 1 end) end`;
export const install = () => { lua(collectorFor(GCD_SPELL)); lua(HELPERS); };
/**
 * The page's rendered frames (an OnUpdate counter in HELPERS). A hidden page (the Browser pane hidden, the Claude window minimized or
 * covered) runs no animation frames at all (seen live, 6 Dec 2026: 0 frames in 3 s, document.visibilityState "hidden"): no OnUpdate,
 * no cast bar, no spell queue, no new models in the scene for Tab, so a capture taken then is not the client's play.
 */
const framesOf = (): number => Number(lua("return ParityPri.frames")[0] ?? 0);
export async function needRendering(what: string): Promise<void> {
  const before = framesOf();
  await sleep(1000);
  if (framesOf() > before) return;
  throw new Error(`the page renders no frames (the Browser pane hidden or the Claude window out of view): ${what} needs them`);
}
const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
export const aurasOf = (guid: string): number[] => String(lua(`return ParityPri.auras("${luaGuid(guid)}")`)[0] ?? "").split(" ").filter(Boolean).map(Number);
export const hasAura = (guid: string, id: number): boolean => lua(`return ParityPri.has("${luaGuid(guid)}", ${id})`)[0] === true;
const shareOf = (guid: string): number => Number(lua(`return ParityPri.share("${luaGuid(guid)}")`)[0]);
const manaOf = (guid: string): number => Number(lua(`return ParityPri.mana("${luaGuid(guid)}")`)[0]);
export const isDead = (guid: string): boolean => lua(`return ParityPri.dead("${luaGuid(guid)}")`)[0] === true;
export const chatLines = (n: number): string[] => String(lua(`local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - ${n - 1}), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, '\\n')`)[0] ?? "").split("\n");
/** Paritypri's own auras (buffs and debuffs) by spell id. */
export const herAuras = (): number[] => String(lua("local out = {} for _, f in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = f('player', i) if not n then break end out[#out + 1] = id end end return table.concat(out, ' ')")[0] ?? "").split(" ").filter(Boolean).map(Number);
const knownOf = (ids: readonly number[]): number[] => ids.filter((id) => lua(`return IsSpellKnown(${id})`)[0] === 1 || lua(`return IsSpellKnown(${id})`)[0] === true);
export const inGroup = (): boolean => Number(lua("return GetNumRaidMembers() + GetNumPartyMembers()")[0]) > 0;
/** The worn items by inventory slot (GetInventoryItemID, slots 1–19). */
function wornItems(): Record<number, number> {
  const text = String(lua("local t={} for s=1,19 do local id=GetInventoryItemID('player',s) if id then t[#t+1]=s..':'..id end end return table.concat(t,' ')")[0] ?? "");
  return Object.fromEntries(text.split(" ").filter(Boolean).map((e) => e.split(":").map(Number) as [number, number]));
}
/** The raid roster: name, subgroup, class file name, online, GUID, raid index. */
export function roster(): { name: string; subgroup: number; cls: string; online: boolean; guid: string; index: number }[] {
  return String(lua(`local out = {} for i = 1, GetNumRaidMembers() do
    local name, _, subgroup, _, _, fileName, _, online = GetRaidRosterInfo(i)
    out[#out + 1] = table.concat({ tostring(name), tostring(subgroup), tostring(fileName), online and '1' or '0', tostring(UnitGUID('raid' .. i)), i }, '\\t')
  end return table.concat(out, '\\n')`)[0] ?? "").split("\n").filter(Boolean).map((line) => {
    const [name, subgroup, fileName, online, guid, index] = line.split("\t");
    return { name: name!, subgroup: Number(subgroup), cls: fileName!.toLowerCase(), online: online === "1", guid: guid!, index: Number(index) };
  });
}
/** Whispers to a bot, one text per call (S3b: of three whispers in one Lua call a bot took only the last). */
export async function whisper(name: string, texts: readonly string[]): Promise<void> {
  for (const t of texts) { lua(`SendChatMessage(${JSON.stringify(t)}, "WHISPER", nil, ${JSON.stringify(name)})`); await sleep(700); }
}
/** A bot's strategies of one engine, from its answer to "co ?" or "nc ?" (PB: "Strategies: a, b, …"); undefined without an answer. */
export async function strategiesOf(name: string, engine: "co" | "nc"): Promise<string[] | undefined> {
  for (let tries = 0; tries < 2; tries++) {
    // Only an answer after this whisper counts (seen live, 6 Dec: a slow answer let the previous one be read as the new one). The
    // chat frame keeps a bounded number of lines (its count stops growing, src/ui/messageFrames.ts l.150) and an answer can repeat
    // the one before word for word, so the frame is cleared (ScrollingMessageFrame Clear, l.197) and any answer then is new.
    lua("DEFAULT_CHAT_FRAME:Clear()");
    await whisper(name, [`${engine} ?`]);
    for (let wait = 0; wait < 12; wait++) {
      await sleep(400);
      const line = chatLines(40).reverse().find((l) => l.includes(`[${name}]`) && l.includes("Strategies:"));
      if (line) return strategyNames(line.split("Strategies:")[1]!);
    }
  }
  return undefined;
}
/** A whisper that changes a bot's strategy, recorded before it is sent. */
async function strategy(name: string, engine: "co" | "nc", change: string): Promise<void> {
  record({ kind: "strategy", bot: name, engine, change });
  await whisper(name, [`${engine} ${change}`]);
}
export async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
export async function targetMember(guid: string): Promise<void> {
  for (let i = 0; i < 3; i++) {
    lua(`ParityPri.target("${luaGuid(guid)}")`);
    await sleep(150);
    if (guidOf("target") === BigInt(guid)) return;
    await sleep(300);
  }
  throw new Error(`the member ${guid} is not targeted (UnitGUID('target') is ${String(guidOf("target"))})`);
}
/**
 * A unit (hex GUID, no 0x) as the target: tab targeting first (TargetNearestEnemy, src/world/TabTarget.ts), then a click with the
 * camera on it (parity-dk.ts target); every targeting checked with UnitGUID('target').
 */
export async function unitTarget(hex: string): Promise<void> {
  const want = BigInt(`0x${hex}`);
  if (guidOf("target") === want) return;
  // Tab targeting looks ahead (seen live, 6 Dec 2026: an NPC 2 yd to her side was never found), so she faces the unit first: `.go xyz`
  // on her own spot with the map and the orientation towards it (cs_go.cpp l.432–491).
  const o = objects().find((x) => x.guid === hex);
  if (o?.at) {
    const me = position();
    goXyz({ x: me.x, y: me.y, z: me.z }, { map: me.map, o: Math.atan2(o.at[1] - me.y, o.at[0] - me.x) });
    await sleep(800);
  }
  // A unit just spawned is a candidate only once its model is in the scene (TabTarget.ts, 0x77f0b0); its M2 can take seconds to load
  // (seen live, 6 Dec 2026: two fresh NPCs 2 yd ahead were never picked within 2 s, then picked at once), so the presses go on for 10 s.
  for (let i = 0; i < 40; i++) { lua("TargetNearestEnemy()"); await sleep(250); if (guidOf("target") === want) return; }
  for (let i = 0; i < 5; i++) {
    agent(["camera", "--at", hex, "--face"]);
    await sleep(300);
    agent(["click-unit", hex]);
    await sleep(300);
    if (guidOf("target") === want) return;
  }
  throw new Error(`the unit 0x${hex} is not targeted (UnitGUID('target') is ${String(guidOf("target"))})`);
}

// ------------------------------------------------------------------ the setup's state

interface SetupState { capture: PriCapture; player: string; members: PriMember[]; units: PriFixture["units"]; buffs: number[]; done: boolean }
const readSetup = (): SetupState | undefined => (existsSync(SETUP_PATH) ? JSON.parse(readFileSync(SETUP_PATH, "utf8")) as SetupState : undefined);
function writeSetup(s: SetupState): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SETUP_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function loadSetup(capture?: PriCapture): SetupState {
  const s = readSetup();
  if (!s?.done) throw new Error("no finished setup on disk: run setup first");
  if (capture && s.capture !== capture) throw new Error(`the setup is for ${s.capture}, not ${capture}: restore, then setup ${capture}`);
  if (s.player !== guidText(playerGuid())) throw new Error(`the setup is ${s.player}'s, the page is in the world as ${guidText(playerGuid())}`);
  return s;
}
const her = (s: SetupState): PriMember => s.members.find((m) => m.role === "priest")!;
const tankOf = (s: SetupState): PriMember => s.members.find((m) => m.role === "tank")!;
/** A member by class; "priest-self" is Paritypri, "priest" the bot priest. */
function byClass(s: SetupState, cls: string): PriMember {
  const m = cls === "priest-self" ? her(s) : s.members.find((x) => x.cls === cls && x.role !== "priest");
  if (!m) throw new Error(`no ${cls} in the raid`);
  return m;
}
/** GM commands on Paritypri herself (nothing selected), each logged. */
async function selfSay(c: Capture | undefined, commands: readonly string[]): Promise<void> {
  await clearTarget();
  for (const text of commands) { say([text]); c?.command(text, null); await sleep(400); }
}
/** GM commands on a member (it targeted first), each logged. */
async function memberSay(c: Capture | undefined, guid: string, commands: readonly string[]): Promise<void> {
  await targetMember(guid);
  for (const text of commands) { say([text]); c?.command(text, guid); await sleep(400); }
}
/** GM commands on a unit (it targeted first), each logged. */
async function unitSay(c: Capture | undefined, hex: string, commands: readonly string[]): Promise<void> {
  await unitTarget(hex);
  for (const text of commands) { say([text]); c?.command(text, guidText(BigInt(`0x${hex}`))); await sleep(400); }
}
/**
 * `.npc add temp <entry>` (cs_npc.cpp l.1309–1318: a TempSummon at the player's spot, never saved), recorded before it is sent and its
 * GUID right after the spawn answers. Its GUID (hex, no 0x).
 */
async function spawnUnit(c: Capture | undefined, entry: number): Promise<string> {
  record({ kind: "unit", entry });
  const before = new Set(objects().filter((o) => o.entry === entry).map((o) => o.guid));
  await clearTarget();
  say([`.npc add temp ${entry}`]);
  c?.command(`.npc add temp ${entry}`, null);
  for (let i = 0; i < 10; i++) {
    await sleep(500);
    const fresh = objects().filter((o) => o.entry === entry && !before.has(o.guid));
    if (fresh.length === 1) { recordUnitGuid(entry, fresh[0]!.guid); return fresh[0]!.guid; }
    if (fresh.length > 1) throw new Error(`expected one new ${entry} after .npc add temp, saw ${fresh.length}`);
  }
  throw new Error(`no new ${entry} after .npc add temp`);
}
async function deleteUnit(c: Capture | undefined, hex: string): Promise<void> {
  if (!objects().some((o) => o.guid === hex)) return;
  await unitSay(c, hex, [".npc delete"]);
  await sleep(300);
}

// ------------------------------------------------------------------ the capture

const NEW_DECODERS: Record<string, (hex: string) => unknown> = {
  MSG_CHANNEL_START: decodeChannelStart, MSG_CHANNEL_UPDATE: decodeChannelUpdate, SMSG_COOLDOWN_EVENT: decodeCooldownEvent,
  SMSG_SPELLDISPELLOG: decodeSpellDispelLog, SMSG_DISPEL_FAILED: decodeDispelFailed,
};
/** One logged packet decoded (S3b's decodeDruidKept and Task 2's five), or undefined when it names none of the capture's units. */
export function decodePriKept(p: { seq: number; at: number; opcode: string; hex: string }, mine: ReadonlySet<bigint>): { seq: number; at: number; opcode: string; d: unknown } | undefined {
  const decode = NEW_DECODERS[p.opcode];
  if (!decode) return decodeDruidKept(p, mine);
  const d = decode(p.hex) as Record<string, unknown>;
  const guids = ["unit", "caster", "target"].map((k) => d[k]).filter((v): v is bigint => typeof v === "bigint");
  if (guids.length > 0 && !guids.some((g) => mine.has(g))) return undefined;
  return { seq: p.seq, at: p.at, opcode: p.opcode, d };
}

/** Reads the packet log since the last read: decoded, with the receive time; watches the stop conditions (Task 6 Step 4). */
class Capture {
  readonly player: bigint;
  readonly mine: Set<bigint>;
  npcs: Set<bigint>;
  readonly tank: bigint;
  readonly botPriest: bigint | undefined;
  readonly clock = new ServerClock();
  readonly packets: PriPacket[] = [];
  readonly refusals: Omit<PriFixture["refusals"][number], "serverAt" | "run">[] = [];
  readonly commands: Omit<PriFixture["commands"][number], "serverAt" | "run">[] = [];
  readonly probes: Omit<PriFixture["probes"][number], "serverAt" | "run">[] = [];
  readonly positions: Omit<PriFixture["positions"][number], "serverAt" | "run">[] = [];
  readonly run: number;
  /** flash50: stop on Weakened Soul or Inner Focus (Fable, 6 Dec 2026, S7b Q5). */
  watchFlash = false;
  lastSeq = 0;
  lastRead = 0;
  #frames = { at: Date.now(), count: -1 };
  stopped: string | undefined;
  readonly #threatAt = new Map<bigint, number>();
  #lastAt = 0;
  /** Each attacker's last swing (page time), to see a breaker that stopped fighting. */
  readonly lastSwing = new Map<bigint, number>();
  /** Each PW:S that left a unit: the unit and the page time (from the aura slots). */
  readonly shieldEnds: { unit: string; at: number }[] = [];
  /** Prayer of Mending's jumps (41637 goes, cast by the holder, SAE l.7083), page times. */
  readonly jumps: number[] = [];
  /** Her crit heals on herself (spell, amount), for the Divine Aegis estimate. */
  readonly selfCrits: { spell: number; heal: number }[] = [];
  /** SMSG_COOLDOWN_EVENTs (spell, page time): Inner Focus's cooldown starts when its aura is used up (P l.11309–11320). */
  readonly cooldownEvents: { spell: number; at: number }[] = [];
  readonly #slots = new Map<string, number>();
  constructor(s: SetupState, run: number) {
    this.player = BigInt(s.player);
    this.npcs = new Set(s.units.filter((u) => u.role === "npc").map((u) => BigInt(u.guid)));
    this.mine = new Set([...s.members.map((m) => BigInt(m.guid)), ...s.units.map((u) => BigInt(u.guid))]);
    this.tank = BigInt(tankOf(s).guid);
    const bot = s.members.find((m) => m.cls === "priest" && m.role !== "priest");
    this.botPriest = bot ? BigInt(bot.guid) : undefined;
    this.run = run;
  }
  command(text: string, unit: string | null): void { this.commands.push({ pageAt: pageNow(), text, unit }); }
  addUnit(hex: string, npc: boolean): void { const g = BigInt(`0x${hex}`); this.mine.add(g); if (npc) this.npcs.add(g); }
  dropUnit(hex: string): void { const g = BigInt(`0x${hex}`); this.npcs.delete(g); this.#threatAt.delete(g); }
  read(): PriPacket[] {
    const fresh: PriPacket[] = [];
    for (const p of timedPacketsOf(KEPT_PRI)) {
      if (p.seq <= this.lastSeq) throw new Error(`packet #${p.seq} after #${this.lastSeq}: the page's log restarted (a reload) during the capture`);
      this.lastSeq = p.seq;
      this.#lastAt = Math.max(this.#lastAt, p.at);
      const kept = decodePriKept(p, this.mine);
      if (!kept) continue;
      this.#watch(p, kept.d);
      fresh.push({ ...kept, d: jsonable(kept.d), serverAt: 0, run: this.run });
    }
    for (const [npc, at] of this.#threatAt) {
      if (this.npcs.has(npc) && this.#lastAt - at > THREAT_SILENCE_MS) this.stopped ??= `the NPC ${guidText(npc)} sent no threat list for ${Math.round((this.#lastAt - at) / 1000)} s`;
    }
    const held = lockHolder();
    if (held && !sameDir(held.worktree, process.cwd())) this.stopped ??= `the lock is held by ${held.worktree} (${held.task})`;
    if (Date.now() - this.#frames.at >= 5000) {
      const count = framesOf();
      if (count === this.#frames.count) this.stopped ??= "the page rendered no frame for 5 s (the Browser pane hidden or the Claude window out of view)";
      this.#frames = { at: Date.now(), count };
    }
    this.lastRead = Date.now();
    this.packets.push(...fresh);
    return fresh;
  }
  #watch(p: TimedPacket, d: unknown): void {
    const r = d as Record<string, unknown>;
    if (p.opcode === "SMSG_SPELL_GO" && r["caster"] === this.player) this.clock.go(p.at, r["time"] as number);
    if (p.opcode === "SMSG_CAST_FAILED") this.refusals.push({ pageAt: p.at, spell: r["spell"] as number, result: r["result"] as number, error: `SpellCastResult ${r["result"] as number}` });
    if (p.opcode === "SMSG_COOLDOWN_EVENT") this.cooldownEvents.push({ spell: r["spell"] as number, at: p.at });
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE") this.lastSwing.set(r["attacker"] as bigint, p.at);
    if (p.opcode === "SMSG_SPELL_GO" && r["spell"] === LOGGED.mendingJump) this.jumps.push(p.at);
    if (p.opcode === "SMSG_SPELLHEALLOG" && r["caster"] === this.player && r["target"] === this.player && r["crit"]) this.selfCrits.push({ spell: r["spell"] as number, heal: r["heal"] as number });
    if (p.opcode === "SMSG_AURA_UPDATE" || p.opcode === "SMSG_AURA_UPDATE_ALL") {
      const unit = r["unit"] as bigint;
      for (const a of r["auras"] as AuraSlot[]) {
        const key = `${unit}/${a.slot}`;
        if (this.#slots.get(key) === SPELL.shield && a.spell !== SPELL.shield) this.shieldEnds.push({ unit: guidText(unit), at: p.at });
        this.#slots.set(key, a.spell);
        if (a.spell === 0) continue;
        if (a.spell === VIGILANCE) this.stopped ??= `Vigilance 50720 landed on ${guidText(unit)}`;
        if (this.botPriest !== undefined && "caster" in a && a.caster === this.botPriest && FOREIGN.has(a.spell)) this.stopped ??= `the bot priest's ${a.spell} on ${guidText(unit)} (its passive strategy failed)`;
        if (this.watchFlash && a.spell === AURA.innerFocus && unit === this.player) this.stopped ??= "Inner Focus held in flash50";
        if (this.watchFlash && a.spell === AURA.weakenedSoul) this.stopped ??= `Weakened Soul on ${guidText(unit)} in flash50`;
      }
    }
    if (p.opcode === "SMSG_THREAT_CLEAR" && this.npcs.has(r["unit"] as bigint)) this.stopped ??= `the NPC ${guidText(r["unit"] as bigint)} left combat (SMSG_THREAT_CLEAR)`;
    if (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE" || p.opcode === "SMSG_THREAT_REMOVE") this.#threatAt.set(r["unit"] as bigint, p.at);
    if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
      for (const u of r["units"] as UnitValues[]) {
        if (u.guid === this.player && u.health === 0) this.stopped ??= "Paritypri died";
        if (u.guid === this.tank && u.health === 0 && this.npcs.size > 0) this.stopped ??= "the tank died";
      }
    }
  }
  check(): void { if (this.stopped) throw new Stop(this.stopped); }
  /** A wait that reads the log at least every second (the log holds 3000 entries). */
  async pause(ms: number): Promise<void> {
    const end = Date.now() + ms;
    while (Date.now() < end) { await sleep(Math.min(1000, end - Date.now())); this.read(); this.check(); }
  }
  async until(condition: string, timeoutMs: number, what: string): Promise<void> {
    const end = Date.now() + timeoutMs;
    for (;;) {
      if (lua(`return (${condition}) and true or false`)[0] === true) return;
      if (Date.now() - this.lastRead >= 1000) { this.read(); this.check(); }
      if (Date.now() > end) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
      await sleep(100);
    }
  }
  /** Her goes of `spell` (or any of hers when undefined) since `seq`. */
  goes(spell: number | undefined, sinceSeq: number): PriPacket[] {
    const me = guidText(this.player);
    return this.packets.filter((p) => p.seq > sinceSeq && p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === me && (spell === undefined || (p.d as { spell: number }).spell === spell));
  }
}

/** Lua: the spell's own cooldown is over (the GCD left aside). */
const cooldownFree = (spell: number): string =>
  `(function() local s, d = GetSpellCooldown(${spell}) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end)()`;
/** Where a cast goes: a member's GUID (as the fixture writes it), or a unit's hex GUID with `unit: true`. */
interface Aim { guid: string; unit?: boolean }
/**
 * One cast through the reference client's real path: the GCD, cast and channel over, the spell's own cooldown over (unless `noWait`
 * or cleared by `.cooldown`), the target set and checked, CastSpellByID (at the current target, src/world/SpellApi.ts l.170), then its
 * SMSG_SPELL_GO ("go") or SMSG_CAST_FAILED (its result); "none" when neither came within 6 s (stored as a refusal).
 */
async function castAt(c: Capture, spell: number, aim: Aim, opts: { noWait?: boolean } = {}): Promise<"go" | "none" | number> {
  await c.until(freeCode(GCD_SPELL), 20_000, "the GCD, the cast and the channel");
  if (!opts.noWait && !CLEARED.has(spell)) await c.until(cooldownFree(spell), 200_000, `spell ${spell}'s cooldown`);
  if (aim.unit) await unitTarget(aim.guid); else await targetMember(aim.guid);
  return send(c, spell);
}
/** The cast sent at the current target, and the server's answer (castAt without the waits; the probes). */
async function send(c: Capture, spell: number): Promise<"go" | "none" | number> {
  c.read();
  const sentAt = pageNow(), since = c.lastSeq;
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    c.read();
    c.check();
    if (c.goes(spell, since).length > 0) return "go";
    const refused = c.refusals.find((x) => x.spell === spell && x.pageAt >= sentAt);
    if (refused) return refused.result;
    await sleep(80);
  }
  const errors = String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
  c.refusals.push({ pageAt: sentAt, spell, result: -1, error: `no SMSG_SPELL_GO and no SMSG_CAST_FAILED; UI errors: ${errors.join("; ") || "none"}` });
  return "none";
}
/** One member `.damage`d down to `share` of its maximum (CM l.3240–3270: DealDamage, no absorb, no procs); skipped when already below. */
async function hurtTo(c: Capture, guid: string, share: number): Promise<void> {
  const [health, max] = lua(`return ParityPri.health("${luaGuid(guid)}")`) as [number, number];
  if (max <= 0) throw new Error(`the member ${guid} is not in the raid (no health)`);
  const amount = health - Math.round(share * max);
  if (amount <= 0) return;
  await memberSay(c, guid, [`.damage ${amount}`]);
}
/** A dead member brought back (`.revive`, CM), logged. */
async function reviveIfDead(c: Capture, guid: string): Promise<void> {
  if (!isDead(guid)) return;
  await memberSay(c, guid, [".revive"]);
  await sleep(1500);
}

/** The positions now (recordPositions); the capture stops when a member is out of sight or off the stack. */
function recordPositions(c: Capture, s: SetupState): void {
  const objs = objects(), me = position();
  const at: Record<string, { x: number; y: number; z: number }> = {};
  for (const g of [...s.members.map((m) => m.guid), ...s.units.map((u) => u.guid)]) {
    if (g === s.player) { at[g] = { x: me.x, y: me.y, z: me.z }; continue; }
    const o = objs.find((x) => x.guid === hexOf(g));
    if (o?.at) at[g] = { x: o.at[0], y: o.at[1], z: o.at[2] };
  }
  const max: Record<string, number> = {};
  for (const m of s.members) { const v = Number(lua(`return select(2, ParityPri.health("${luaGuid(m.guid)}"))`)[0]); if (v > 0) max[m.guid] = v; }
  c.positions.push({ pageAt: pageNow(), at, max });
  const missing = s.members.filter((m) => !at[m.guid]);
  if (missing.length > 0) { c.stopped ??= `members not in sight: ${missing.map((m) => m.name).join(", ")}`; return; }
  const ps = s.members.map((m) => at[m.guid]!);
  const mid = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  const far = s.members.filter((m) => Math.hypot(at[m.guid]!.x - mid.x, at[m.guid]!.y - mid.y) > STACK_RADIUS);
  if (far.length > 0) c.stopped ??= `members left ${STACK_RADIUS} yd of the stack's middle: ${far.map((m) => m.name).join(", ")}`;
}
/** Members off the stack brought back by `.summon` (S3b: a passive bot can walk off), logged, before the positions are recorded. */
async function placed(c: Capture, s: SetupState): Promise<void> {
  const objs = objects(), me = position();
  const at = (g: string) => (g === s.player ? { x: me.x, y: me.y } : (() => { const o = objs.find((x) => x.guid === hexOf(g)); return o?.at ? { x: o.at[0], y: o.at[1] } : undefined; })());
  const ps = s.members.map((m) => at(m.guid)).filter((p): p is { x: number; y: number } => !!p);
  const mid = { x: ps.reduce((a, p) => a + p.x, 0) / ps.length, y: ps.reduce((a, p) => a + p.y, 0) / ps.length };
  const off = s.members.filter((m) => { const p = at(m.guid); return m.role !== "priest" && (!p || Math.hypot(p.x - mid.x, p.y - mid.y) > 8); });
  if (off.length > 0) { await selfSay(c, off.map((m) => `.summon ${m.name}`)); await sleep(2500); }
  recordPositions(c, s);
  c.check();
}

// ------------------------------------------------------------------ the fixture on disk

/** The worldserver's values the tests assume, each read by its key only (parity-drive.ts readConfig). */
const CONFIG_KEYS = { mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime", manaRate: "Rate.Mana", spellQueue: "SpellQueue.Enabled", spellQueueWindow: "SpellQueue.Window" } as const;
function commits(): PriFixture["commits"] {
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  return { azerothcore: git(["-C", ".pb-build", "rev-parse", "HEAD"]), playerbots: git(["-C", ".pb-build/modules/mod-playerbots", "rev-parse", "HEAD"]) };
}
const fileOf = (capture: PriCapture) => `${OUT}/paritypri-${capture}.json`;
function loadFixture(capture: PriCapture, s: SetupState, resume: boolean, minutes: number | undefined): PriFixture {
  const file = fileOf(capture);
  if (existsSync(file)) {
    if (!resume) throw new Error(`${file} exists: pass --resume to go on with it, or move it away`);
    const f = JSON.parse(readFileSync(file, "utf8")) as PriFixture;
    if (f.player !== s.player) throw new Error(`${file} is ${f.player}'s capture, not ${s.player}'s`);
    delete f.wanted.stopped;
    if (minutes !== undefined) f.wanted.minutes = minutes;
    for (const u of s.units) if (!f.units.some((x) => x.guid === u.guid)) f.units.push(u);
    return f;
  }
  const config = readConfig(CONFIG_KEYS);
  return {
    source: `AzerothCore reference server via the reference client (tools/parity-priest.ts ${capture})`, taken: new Date().toISOString(), capture, commits: commits(),
    config: { mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value, manaRate: config.manaRate.value, spellQueue: config.spellQueue.value === 1, spellQueueWindow: config.spellQueueWindow.value },
    player: s.player, members: s.members, units: [...s.units], buffs: s.buffs, gear: wornItems(),
    clock: { offset: 0, jitter: 0 }, clocks: [], segments: [], refusals: [], commands: [], probes: [], positions: [], packets: [], counts: {},
    wanted: { ...(minutes !== undefined ? { minutes } : {}), choice: SIZE_CHOICE },
  };
}
const nextRun = (f: PriFixture) => Math.max(-1, ...f.packets.map((p) => p.run)) + 1;

/** The counts the fixture keeps, from its packets. */
export function countOf(f: Pick<PriFixture, "packets" | "player">): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string, n = 1) => { out[k] = (out[k] ?? 0) + n; };
  for (const p of f.packets) {
    const d = p.d as Record<string, unknown>;
    const mine = d["caster"] === f.player;
    if (p.opcode === "SMSG_SPELL_GO" && mine) add(`go ${d["spell"] as number}`);
    if (p.opcode === "SMSG_SPELL_GO" && d["spell"] === LOGGED.mendingJump) add("pom jumps");
    if (p.opcode === "SMSG_SPELLHEALLOG" && mine) { add(`heal ${d["spell"] as number}`); if (d["crit"]) add("crits"); }
    if (p.opcode === "SMSG_PERIODICAURALOG") add("ticks");
    if (p.opcode === "SMSG_SPELLENERGIZELOG") add(`energize ${d["spell"] as number}`);
    if (p.opcode === "SMSG_CAST_FAILED") add(`refused ${d["result"] as number}`);
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && ((d["hitInfo"] as number) & 0x60) !== 0) add("absorbed swings");
    if (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE") add("threat updates");
    if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") add("update values");
    if (p.opcode === "MSG_CHANNEL_START") add(`channel ${d["spell"] as number}`);
    if (p.opcode === "SMSG_COOLDOWN_EVENT") add("cooldown events");
    if (p.opcode === "SMSG_SPELLDISPELLOG") add("dispels");
    if (p.opcode === "SMSG_DISPEL_FAILED") add("dispel failed");
  }
  return out;
}

/** The fixture written with what the capture holds so far; every record put on its run's clock again (resumable). */
function save(f: PriFixture, c: Capture): void {
  const run = c.run;
  f.packets.push(...c.packets.splice(0));
  f.refusals.push(...c.refusals.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.commands.push(...c.commands.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.probes.push(...c.probes.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  f.positions.push(...c.positions.splice(0).map((x) => ({ ...x, run, serverAt: 0 })));
  stampClocks(f);
  const offset = new Map(f.clocks.map((k) => [k.run, k.offset]));
  for (const x of [...f.refusals, ...f.commands, ...f.probes, ...f.positions]) x.serverAt = x.pageAt - (offset.get(x.run) ?? NaN);
  f.counts = countOf(f);
  writeFileSync(fileOf(f.capture), `${JSON.stringify(f)}\n`);
}

/** A capture's frame: the fixture, the capture of this run; a Stop (or any error) saves what it has first (`--resume` goes on). */
async function capture(kind: PriCapture, minutes: number | undefined, body: (c: Capture, s: SetupState, f: PriFixture, buffs: Buffs) => Promise<void>): Promise<void> {
  install();
  await needRendering(`the ${kind} capture`);
  const s = loadSetup(kind);
  const f = loadFixture(kind, s, process.argv.includes("--resume"), minutes);
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, undefined);
  buffs.held = [...s.buffs];
  lua(`ParityPri.guids = { ${s.members.map((m) => `"${luaGuid(m.guid)}"`).join(", ")} }`);
  markPackets();
  const c = new Capture(s, nextRun(f));
  try {
    await body(c, s, f, buffs);
    save(f, c);
    console.log(JSON.stringify(f.counts));
  } catch (error) {
    console.log(`stopped: ${error instanceof Error ? error.message : String(error)} (go on with --resume)`);
    if (error instanceof Stop) f.wanted.stopped = error.message;
    try { save(f, c); console.log(JSON.stringify(f.counts)); } catch (e) { console.log(`not saved: ${e instanceof Error ? e.message : String(e)}`); }
    if (!(error instanceof Stop)) throw error;
    process.exitCode = 1;
  }
}
/** A segment: its packets read, its record pushed and the fixture saved. */
async function segment(c: Capture, f: PriFixture, kind: PriSegmentKind, body: () => Promise<string | void>, round?: number): Promise<void> {
  const fromAt = pageNow();
  const note = await body();
  c.read();
  f.segments.push({ kind, run: c.run, fromAt, toAt: pageNow(), from: 0, to: 0, ...(round !== undefined ? { round } : {}), ...(note ? { note } : {}) });
  save(f, c);
  console.log(kind, round ?? "", JSON.stringify(f.counts));
}
const has = (f: PriFixture, kind: PriSegmentKind) => f.segments.some((x) => x.kind === kind);

// ------------------------------------------------------------------ setup, probe, config

const CAPTURES: readonly PriCapture[] = ["raid", "shields", "cooldowns", "cures"];
const GM_ISLAND = { x: 16226, y: 16257 };
/** Her buffs by spell id (UnitBuff only). */
const herBuffs = (): number[] => String(lua("local out = {} for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = UnitBuff('player', i) if not n then break end out[#out + 1] = id end return table.concat(out, ' ')")[0] ?? "").split(" ").filter(Boolean).map(Number);
/** The server's position of Paritypri (`.gps` with nothing selected): its "X: … Y: … Z: …" line (S3b: the client's alone misled once). */
export async function serverPosition(): Promise<{ x: number; y: number; z: number } | undefined> {
  await clearTarget();
  say([".gps"]);
  await sleep(1500);
  const m = [...chatLines(9).join("\n").matchAll(/X: (-?[\d.]+) Y: (-?[\d.]+) Z: (-?[\d.]+)/g)].at(-1);
  return m ? { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) } : undefined;
}

/**
 * `setup raid|shields|cooldowns|cures [--until buffs]` (Task 6 Step 3): the lock and the snapshot first, then the reference made ready.
 * Every step can run again (a setup stopped by `--until buffs` goes on from where it is).
 */
async function setup(): Promise<void> {
  const capture = process.argv[3] as PriCapture;
  if (!CAPTURES.includes(capture)) throw new Error("usage: node tools/parity-priest.ts setup raid|shields|cooldowns|cures [--until buffs]");
  // 1. The lock (never taken over), then the snapshot on disk before the first change [S7b Q3, Q4].
  takeLock(`S7b ${capture}`);
  install();
  await needRendering(`the ${capture} setup`);
  const player = guidText(playerGuid());
  const herLow = Number(BigInt(player) & 0xffffffffn);
  const myName = String(lua("return UnitName('player')")[0]);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    snap = {
      ...newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: herAuras(), kit: knownOf(WANTED), group: roster().map((m) => m.name).filter((n) => n !== myName), bots: [] }),
      her: herLow, selects: readSelects([], herLow), early: readEarly(),
    };
    writeSnapshot(snap);
  }
  const prior = readSetup();
  // 2. S1b2's collector, nothing selected, no GM mode (CombatManager.cpp l.68), no god mode (it rewrites damage logs).
  await clearTarget();
  say([".gm off", ".cheat god off"]);
  await sleep(1000);
  // 3. GM Island (acore_world.game_tele 424), checked on the server's side too (`.gps`).
  for (let tries = 0; ; tries++) {
    const there = position(), server = await serverPosition();
    if (there.map === 1 && Math.hypot(there.x - GM_ISLAND.x, there.y - GM_ISLAND.y) < 200 && server && Math.hypot(server.x - GM_ISLAND.x, server.y - GM_ISLAND.y) < 200) break;
    if (tries >= 3) throw new Error(`not on GM Island after .tele: the client at map ${there.map} ${there.x}, ${there.y}; the server at ${server ? `${server.x}, ${server.y}` : "unknown"}`);
    say([".tele GMIsland"]);
    await sleep(5000);
  }
  // 4. Every kit spell, premade talent and glyph IsSpellKnown denies, recorded and `.learn`ed.
  const unknown = WANTED.filter((id) => !knownOf([id]).length);
  for (const id of unknown) record({ kind: "learn", spell: id });
  if (unknown.length > 0) { await selfSay(undefined, unknown.map((id) => `.learn ${id}`)); await sleep(2000); }
  const gaps = kitGaps(String(lua(kitCheckFor(WANTED))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`still not known after .learn:\n${gaps.join("\n")}`);
  // 5. The raid: `.mgt raid heal` (MGT l.768–834), recorded first; then the bots' part of the snapshot, before any whisper to them.
  if (!(roster().length === 10 && roster().every((m) => m.online))) {
    record({ kind: "raid" });
    say([".mgt raid heal"]);
  }
  const until = Date.now() + 150_000;
  while (!(roster().length === 10 && roster().every((m) => m.online && m.guid !== "nil"))) {
    if (Date.now() > until) throw new Error(`the raid has ${roster().length} members after 150 s: ${roster().map((m) => `${m.name}${m.online ? "" : " (offline)"}`).join(", ")}`);
    await sleep(2000);
  }
  const bots = roster().filter((m) => BigInt(m.guid) !== BigInt(player));
  snap = readSnapshot()!;
  if (snap.bots.length === 0) {
    // The bots' rows as the first select read them, before `.mgt raid heal`: its init=epic resets each new bot's stored strategies
    // (PlayerbotFactory.cpp l.912–916, PlayerbotRepository::Reset) and learns spells, so a select after the summon is not the state
    // found (seen live, 6 Dec 2026: every bot's co/nc/dead rows gone after the summon).
    const chars = characters(bots.map((b) => b.name));
    const early = snap.early;
    snap.bots = chars.map((x) => ({
      name: x.name, guid: x.guid,
      strategies: Object.fromEntries(early.store.filter((r) => r.guid === x.guid).map((r) => [r.key, r.value])),
      spells: early.spells.filter((r) => r.guid === x.guid).map((r) => r.spell),
    }));
    const ids = new Set(chars.map((x) => x.guid));
    snap.selects = { store: early.store.filter((r) => ids.has(r.guid)), spells: [...early.spells.filter((r) => ids.has(r.guid)), ...snap.selects.spells.filter((r) => r.guid === herLow)] };
    writeSnapshot(snap);
    const priest = chars.find((x) => x.cls === "priest");
    const missing = priest ? [48066, 47515, 47788, 33206].filter((id) => !snap!.bots.find((b) => b.name === priest.name)!.spells.includes(id)) : [];
    console.log(JSON.stringify({ s6bBotPriest: priest?.name ?? null, missing }));
  }
  // 6. The bots at the stack: their own summon, else `.summon`, else by Ironforge (S3b: a near teleport on map 1 does not move them).
  const near = () => new Set(objects().filter((o) => (o.distance ?? Infinity) <= 30).map((o) => o.guid));
  if (bots.some((b) => !near().has(BigInt(b.guid).toString(16)))) {
    for (const b of bots) await whisper(b.name, ["summon"]);
    await sleep(15_000);
    const away = bots.filter((b) => !near().has(BigInt(b.guid).toString(16)));
    if (away.length > 0) { await selfSay(undefined, away.map((b) => `.summon ${b.name}`)); await sleep(5000); }
    if (bots.some((b) => !near().has(BigInt(b.guid).toString(16)))) {
      for (const place of ["Ironforge", "GMIsland"]) {
        await selfSay(undefined, [`.tele ${place}`]);
        await sleep(10_000);
        await selfSay(undefined, bots.map((b) => `.summon ${b.name}`));
        await sleep(10_000);
      }
    }
    const still = bots.filter((b) => !near().has(BigInt(b.guid).toString(16)));
    if (still.length > 0) throw new Error(`bots not at the stack after .summon: ${still.map((b) => b.name).join(", ")}`);
  }
  // 7. The groups (PRI_GROUPS): SetRaidSubgroup into a group with room, else SwapRaidSubgroup.
  const wantGroup = (m: { cls: string; guid: string }): 1 | 2 => (BigInt(m.guid) === BigInt(player) ? 1 : m.cls === "druid" ? 2 : (GROUPS[1] as readonly string[]).includes(m.cls) ? 1 : 2);
  for (let tries = 0; ; tries++) {
    const r = roster();
    const wrong1 = r.filter((m) => wantGroup(m) === 1 && m.subgroup !== 1), wrong2 = r.filter((m) => wantGroup(m) === 2 && m.subgroup !== 2);
    if (wrong1.length === 0 && wrong2.length === 0) break;
    if (tries >= 12) throw new Error(`the groups are not as PRI_GROUPS after ${tries} moves: ${r.map((m) => `${m.name} ${m.subgroup}`).join(", ")}`);
    const size = (g: number) => r.filter((m) => m.subgroup === g).length;
    if (wrong1[0] && size(1) < 5) lua(`SetRaidSubgroup(${wrong1[0].index}, 1)`);
    else if (wrong2[0] && size(2) < 5) lua(`SetRaidSubgroup(${wrong2[0].index}, 2)`);
    else if (wrong1[0] && wrong2[0]) lua(`SwapRaidSubgroup(${wrong1[0].index}, ${wrong2[0].index})`);
    else throw new Error(`cannot arrange the groups: ${r.map((m) => `${m.name} ${m.subgroup}`).join(", ")}`);
    await sleep(1500);
  }
  const objs = objects(), me = position();
  const members: PriMember[] = roster().map((m) => {
    const self = BigInt(m.guid) === BigInt(player);
    const o = objs.find((x) => x.guid === BigInt(m.guid).toString(16));
    return {
      name: m.name, guid: guidText(BigInt(m.guid)), cls: m.cls, group: wantGroup(m), role: self ? "priest" : m.cls === "warrior" ? "tank" : "other",
      power: POWER_OF_CLASS[m.cls] ?? "mana", pos: self ? { x: me.x, y: me.y, z: me.z } : { x: o?.at?.[0] ?? NaN, y: o?.at?.[1] ?? NaN, z: o?.at?.[2] ?? NaN },
    };
  });
  const warrior = members.find((m) => m.role === "tank");
  if (!warrior) throw new Error("no warrior bot in the raid");
  lua(`ParityPri.guids = { ${members.map((m) => `"${luaGuid(m.guid)}"`).join(", ")} }`);
  // 8. The bots `stay`, then passive (PB PassiveMultiplier.cpp l.13–31); the warrior fights in raid and cooldowns only. `stay` comes
  // first: its chat shortcut takes passive off both engines (PB ChatShortcutActions.cpp l.124–126, "+stay,-passive,…"; seen live,
  // 6 Dec 2026: the bot priest cast Prayer of Mending in the raid capture after a setup that set passive before `stay`).
  const fighting = capture === "raid" || capture === "cooldowns";
  for (const m of members.filter((x) => x.role !== "priest")) { record({ kind: "strategy", bot: m.name, engine: "co", change: "stay" }); await whisper(m.name, ["stay"]); }
  await sleep(1000);
  for (const m of members.filter((x) => x.role === "other" || (x.role === "tank" && !fighting))) {
    for (const engine of ["co", "nc"] as const) {
      let list = await strategiesOf(m.name, engine);
      if (!list?.includes("passive")) { await strategy(m.name, engine, "+passive"); list = await strategiesOf(m.name, engine); }
      if (!list?.includes("passive")) throw new Error(`${m.name} has no passive ${engine} strategy: ${list?.join(", ") ?? "no answer"}`);
    }
  }
  // 9. No Vigilance: unlearned on the warrior (recorded first), its aura off every member.
  record({ kind: "unlearn", bot: warrior.name, spell: VIGILANCE });
  await memberSay(undefined, warrior.guid, [`.unlearn ${VIGILANCE}`]);
  for (const m of members) if (hasAura(m.guid, VIGILANCE)) await memberSay(undefined, m.guid, [`.unaura ${VIGILANCE}`]);
  const vigilant = members.filter((m) => hasAura(m.guid, VIGILANCE));
  if (vigilant.length > 0) throw new Error(`Vigilance 50720 still on ${vigilant.map((m) => m.name).join(", ")}`);
  // 10. The passive bots' buffs off (`.unaura all`, CM l.722–735); her buff list, one `.aura` each; her other buffs off.
  for (const m of members.filter((x) => x.role === "other" || (x.role === "tank" && !fighting))) await memberSay(undefined, m.guid, [".unaura all"]);
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, undefined);
  await buffs.keep();
  const strays = herBuffs().filter((id) => !buffs.held!.includes(id));
  if (strays.length > 0) await selfSay(undefined, strays.map((id) => `.unaura ${id}`));
  const state: SetupState = { capture, player, members, units: prior?.capture === capture ? prior.units : [], buffs: buffs.held!, done: false };
  writeSetup(state);
  if (flag("until") === "buffs") { console.log(JSON.stringify({ stoppedAfter: "buffs", members: members.map((m) => `${m.name} ${m.cls} ${m.group}`), learned: unknown, held: buffs.held, removed: strays })); return; }
  // 11. The units of the capture.
  if (state.units.length === 0) {
    if (fighting) {
      // Two NPCs at the stack, Paritypri 2 yd aside, the warrior attacking both (S3b).
      const npcs = [await spawnUnit(undefined, NPC_ENTRY), await spawnUnit(undefined, NPC_ENTRY)];
      const p = position();
      goXyz({ x: p.x + 2 * Math.cos(p.facing + Math.PI / 2), y: p.y + 2 * Math.sin(p.facing + Math.PI / 2), z: p.z });
      await sleep(2500);
      for (const npc of npcs) { await unitTarget(npc); await whisper(warrior.name, ["attack"]); await sleep(1500); }
      state.units = npcs.map((g) => ({ entry: NPC_ENTRY, guid: guidText(BigInt(`0x${g}`)), role: "npc" as const }));
    } else if (capture === "cures") {
      // One NPC 10 yd ahead, out of combat (the offensive dispel), Paritypri back at the stack.
      const p = position();
      goXyz({ x: p.x + 10 * Math.cos(p.facing), y: p.y + 10 * Math.sin(p.facing), z: p.z });
      await sleep(2000);
      const npc = await spawnUnit(undefined, NPC_ENTRY);
      goXyz({ x: p.x, y: p.y, z: p.z });
      await sleep(2000);
      state.units = [{ entry: NPC_ENTRY, guid: guidText(BigInt(`0x${npc}`)), role: "npc" }];
    }
  }
  await clearTarget();
  state.done = true;
  writeSetup(state);
  console.log(JSON.stringify({ capture, members: members.map((m) => `${m.name} ${m.cls} ${m.group} ${m.role}`), units: state.units, learned: unknown, held: buffs.held, removed: strays }, null, 1));
}

/** `probe`: one PW:S, one Flash Heal, one Penance at a member; the decoded packets, the clock and the auras. */
async function probe(): Promise<void> {
  install();
  const s = loadSetup();
  markPackets();
  const c = new Capture(s, 0);
  const x = byClass(s, "mage");
  const answers = [await castAt(c, SPELL.shield, x), await castAt(c, SPELL.flashHeal, x), await castAt(c, SPELL.penance, x)];
  await c.pause(4000);
  const of = (opcode: string) => c.packets.filter((p) => p.opcode === opcode).map((p) => p.d);
  console.log(JSON.stringify({
    answers, goes: c.goes(undefined, 0).map((p) => (p.d as { spell: number }).spell),
    channels: of("MSG_CHANNEL_START"), heals: of("SMSG_SPELLHEALLOG"),
    auras: of("SMSG_AURA_UPDATE").filter((d) => (d as { auras: { spell: number }[] }).auras.some((a) => ([AURA.weakenedSoul, AURA.borrowedTime, AURA.renewedHope, SPELL.shield, AURA.grace] as number[]).includes(a.spell))),
    clock: c.clock.known ? { offset: c.clock.offset, jitter: c.clock.jitter } : null, refusals: c.refusals, errors: String(lua(DRAIN_ERRORS)[0] ?? ""),
    counts: countOf({ packets: c.packets, player: s.player }),
  }, null, 1));
}

async function config(): Promise<void> { console.log(JSON.stringify(readConfig(CONFIG_KEYS), null, 1)); }

// ------------------------------------------------------------------ restore [Fable, 6 Dec 2026, S7b Q3, Q4]

/** A bot as the target: by its raid token while in her raid, else by a click on it (players' GUIDs are their low GUIDs). */
async function targetBot(name: string, guid: number): Promise<void> {
  const r = roster().find((m) => m.name === name);
  if (r) { await targetMember(guidText(BigInt(r.guid))); return; }
  await unitTarget(guid.toString(16));
}
/** What the reference shows now, for undoList (Now). */
async function readNow(snap: SnapshotFile): Promise<Now> {
  const objs = new Set(objects().map((o) => o.guid));
  const units = snap.changes.flatMap((c) => (c.kind === "unit" && c.guid && objs.has(c.guid) ? [c.guid] : []));
  const chars = characters(snap.bots.map((b) => b.name));
  const raid = roster().filter((m) => BigInt(m.guid) !== playerGuid()).map((m) => m.name);
  const online = [...new Set([...chars.filter((x) => x.online).map((x) => x.name), ...raid])];
  const strategies: Now["strategies"] = {};
  for (const b of snap.bots) {
    if (!online.includes(b.name)) continue;
    const co = await strategiesOf(b.name, "co"), nc = await strategiesOf(b.name, "nc");
    strategies[b.name] = { ...(co ? { co } : {}), ...(nc ? { nc } : {}) };
  }
  const sel = readSelects(snap.bots.map((b) => b.guid), snap.her);
  const botSpells: Record<string, number[]> = {};
  for (const b of snap.bots) if (!online.includes(b.name)) botSpells[b.name] = sel.spells.filter((r) => r.guid === b.guid).map((r) => r.spell);
  const botAuras: Record<string, number[]> = {};
  for (const c of snap.changes) {
    if (c.kind !== "botAura" || botAuras[c.bot]) continue;
    const m = roster().find((x) => x.name === c.bot);
    if (m) botAuras[c.bot] = aurasOf(guidText(BigInt(m.guid)));
  }
  const p = position();
  const learned = snap.changes.flatMap((c) => (c.kind === "learn" ? [c.spell] : []));
  return { known: knownOf(learned), auras: herAuras(), units, strategies, botSpells, online, botAuras, spot: { map: p.map, x: p.x, y: p.y, z: p.z }, inGroup: inGroup() };
}
/** One of undoList's commands sent (its forms: `.cmd`, `@<who> .cmd`, `><bot> text`, `lua <code>`). */
async function sendUndo(snap: SnapshotFile, command: string): Promise<void> {
  if (command.startsWith("lua ")) { lua(command.slice(4)); await sleep(1000); return; }
  if (command.startsWith(">")) { const [name, ...rest] = command.slice(1).split(" "); await whisper(name!, [rest.join(" ")]); return; }
  if (command.startsWith("@")) {
    const [who, ...rest] = command.slice(1).split(" ");
    const bot = snap.bots.find((b) => b.name === who);
    if (bot) await targetBot(bot.name, bot.guid); else await unitTarget(who!);
    say([rest.join(" ")]);
    await sleep(800);
    return;
  }
  await clearTarget();
  say([command]);
  await sleep(command.startsWith(".playerbots") || command.startsWith(".go") ? 2500 : 600);
}

/**
 * `restore` (Task 6 Step 2): every step undoes only what the snapshot records and is a no-op when already undone; then the selects are
 * read again and must equal the snapshot's, or it throws naming each difference and keeps the snapshot file and the lock. Then the
 * snapshot file goes and the lock is released. Without a snapshot and without a lock of this worktree: "nothing to restore".
 */
async function restore(): Promise<void> {
  const snap = readSnapshot();
  const held = lockHolder();
  const mineLock = held !== undefined && sameDir(held.worktree, process.cwd());
  if (held && !mineLock) throw new Error(`the reference server is held by ${held.worktree} (${held.task}, since ${held.since}): not restoring`);
  if (!snap) {
    if (mineLock) { releaseLock(); console.log("no snapshot; this worktree's lock released"); return; }
    console.log("nothing to restore");
    return;
  }
  if (!sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot is ${snap.worktree}'s`);
  install();
  // A bot not online whose stored strategies or spells differ from the snapshot is logged in first (it then answers "co ?").
  const before = readSelects(snap.bots.map((b) => b.guid), snap.her);
  const differing = new Set(diffSelects(snap.selects, before).map((d) => Number(d.split(" ")[1])));
  const offline = new Set(characters(snap.bots.map((b) => b.name)).filter((x) => !x.online).map((x) => x.name));
  for (const b of snap.bots) if (offline.has(b.name) && differing.has(b.guid)) { await clearTarget(); say([`.playerbots bot add ${b.name}`]); await sleep(5000); }
  const sent: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const now = await readNow(snap);
    const todo = undoList(snap, now);
    if (todo.length === 0) break;
    for (const command of todo) { await sendUndo(snap, command); sent.push(command); }
    await sleep(3000);
  }
  // Her rows saved (`.save`), the bots' at their logout; then the selects again.
  await clearTarget();
  say([".save"]);
  await sleep(4000);
  const after = readSelects(snap.bots.map((b) => b.guid), snap.her);
  const unknown = new Set(snap.unknownStore ?? []);
  const diff = diffSelects(snap.selects, { ...after, store: after.store.filter((r) => !unknown.has(r.guid)) });
  if (unknown.size > 0) console.log(`not compared (their stored strategies were not read before a change): ${snap.bots.filter((b) => unknown.has(b.guid)).map((b) => b.name).join(", ")}`);
  const missingAuras = snap.auras.filter((id) => !herAuras().includes(id));
  console.log(JSON.stringify({ sent, differences: diff, snapshotAurasNotHeld: missingAuras }, null, 1));
  if (diff.length > 0) throw new Error(`the selects differ from the snapshot (kept at ${SNAPSHOT_PATH}):\n${diff.join("\n")}`);
  rmSync(SNAPSHOT_PATH);
  if (existsSync(SETUP_PATH)) rmSync(SETUP_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

/**
 * Task 7 Step 6 [Fable, 6 Dec 2026, S7b Q3]: S6b's bot priest's four spells (48066, 47515, 47788, 33206) learned back where the select
 * finds them missing, while the lock is held; the bot logged in for it if offline, and out again. Not undone by restore: the snapshot's
 * baseline takes the four rows (this puts back the state S6b left changed).
 */
async function botPriestSpells(): Promise<void> {
  const held = lockHolder();
  if (!held || !sameDir(held.worktree, process.cwd())) throw new Error("the lock is not this worktree's: run setup first");
  const snap = readSnapshot();
  if (!snap) throw new Error("no snapshot: run setup first");
  install();
  const priest = snap.bots.find((b) => characters([b.name])[0]?.cls === "priest");
  if (!priest) throw new Error("no bot priest in the snapshot");
  const four = [48066, 47515, 47788, 33206];
  const rows = () => readSelects([priest.guid], snap.her).spells.filter((r) => r.guid === priest.guid).map((r) => r.spell);
  const missing = four.filter((id) => !rows().includes(id));
  if (missing.length > 0) {
    const wasOnline = characters([priest.name])[0]!.online;
    if (!wasOnline) { await clearTarget(); say([`.playerbots bot add ${priest.name}`]); await sleep(6000); }
    // A bot outside her raid is selected by a click: she goes to it (`.appear`, CM l.756; her spot is
    // the snapshot's, put back by restore), so its position stays its own.
    if (roster().some((m) => m.name === priest.name)) await targetBot(priest.name, priest.guid);
    else {
      // A bot outside her raid: invited into a party (InviteUnit; PB accepts its master's invitation) and selected as party1 (seen
      // live, 6 Dec 2026: a bot logged in by `bot add` follows its master and no click reaches it). Restore leaves the party.
      lua(`InviteUnit(${JSON.stringify(priest.name)})`);
      await sleep(4000);
      lua("TargetUnit('party1')");
      await sleep(400);
      if (guidOf("target") !== BigInt(priest.guid)) throw new Error(`${priest.name} is not targeted as party1 (UnitGUID('target') is ${String(guidOf("target"))})`);
    }
    for (const id of missing) { say([`.learn ${id}`]); await sleep(600); }
    // The rows are written at the bot's save: its logout (`.playerbots bot remove`), or `.save` does not reach a bot; so it logs out
    // when it was offline, else the check waits for the restore's logout.
    if (!wasOnline) { await clearTarget(); say([`.playerbots bot remove ${priest.name}`]); await sleep(4000); }
  }
  const now = rows();
  const s = readSnapshot()!;
  const bot = s.bots.find((b) => b.name === priest.name)!;
  bot.spells = [...new Set([...bot.spells, ...four])].sort((a, b) => a - b);
  s.selects.spells = [...s.selects.spells.filter((r) => !(r.guid === priest.guid && four.includes(r.spell))), ...four.map((spell) => ({ guid: priest.guid, spell }))];
  writeSnapshot(s);
  console.log(JSON.stringify({ bot: priest.name, missing, rowsNow: now.filter((id) => four.includes(id)) }));
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
function positive(name: string, fallback: number): number {
  const value = Number(flag(name) ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} ${flag(name)} is not a positive whole number`);
  return value;
}

// ------------------------------------------------------------------ the captures

/** Buffs kept (parity-drive.ts Buffs), the re-apply's `.aura`s logged. */
async function keepBuffs(c: Capture, buffs: Buffs): Promise<void> {
  const n = buffs.refreshes.length;
  await buffs.keep();
  if (buffs.refreshes.length > n) for (const id of buffs.list) c.command(`.aura ${id}`, null);
}
const meOf = (s: SetupState): Aim => ({ guid: s.player });
/** Her mana share (UnitPower 0 of the player). */
const herMana = (): number => { const [p, m] = lua("return UnitPower('player', 0), UnitPowerMax('player', 0)") as [number, number]; return p / m; };
/** A wait for her mana above `share` (out of the five-second rule it regenerates fully), at most `ms`. */
async function manaAbove(c: Capture, share: number, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (herMana() < share && Date.now() < end) await c.pause(2000);
}

/** The members a round's `At` names: `lowest` the shield holder the round hurt most (never the tank or the rogue), fixed per round. */
function resolver(s: SetupState, r: number): (at: At) => string {
  const hurt = priHurtPlan(r).filter((h) => h.unit !== "priest-self" && SHIELD_HOLDERS.includes(h.unit));
  const lowest = byClass(s, hurt.reduce((a, b) => (b.share < a.share ? b : a)).unit).guid;
  const g1 = ["paladin", "priest", "mage"], g2 = ["hunter", "rogue", "warlock", "deathknight", "druid"];
  return (at) => {
    if (at === "tank") return tankOf(s).guid;
    if (at === "self") return s.player;
    if (at === "lowest" || at === "soul") return lowest;
    return byClass(s, at === "group1" ? g1[r % g1.length]! : g2[r % g2.length]!).guid;
  };
}

/** One round of roundPlan: the positions, the hurt plan (`.damage`, logged), the casts, each answer checked against `expect`. */
async function playRound(c: Capture, s: SetupState, r: number): Promise<string | void> {
  await placed(c, s);
  for (const h of priHurtPlan(r)) await hurtTo(c, byClass(s, h.unit).guid, h.share);
  const who = resolver(s, r);
  const odd: string[] = [];
  for (const step of roundPlan(r).steps) {
    if (step.before) await selfSay(c, step.before);
    const answer = await castAt(c, step.spell, { guid: who(step.at) }, { noWait: step.expect !== undefined });
    if (answer !== (step.expect ?? "go")) odd.push(`${step.spell} at ${step.at}: ${answer}${step.expect ? ` (expected ${step.expect})` : ""}`);
  }
  await c.until(freeCode(GCD_SPELL), 15_000, "the round's last cast");
  if (odd.length > 0) { console.log(`round ${r}: ${odd.join("; ")}`); return odd.join("; "); }
}

/**
 * The bounce (every 6th round): the spell power buff on her, PW:S at the passive mage, the buff off, other casts until the mage's
 * Weakened Soul ends (15 s), then PW:S at the mage again: the first shield still holds (nobody hits a passive member) and is the
 * stronger, so the server answers SPELL_FAILED_AURA_BOUNCED 9 (PRI l.744–760, SD l.946).
 */
async function bounce(c: Capture, s: SetupState): Promise<string> {
  const x = byClass(s, "mage");
  await c.until(`not ParityPri.has("${luaGuid(x.guid)}", ${AURA.weakenedSoul}) and not ParityPri.has("${luaGuid(x.guid)}", ${SPELL.shield})`, 45_000, "the mage without shield and Weakened Soul");
  await selfSay(c, [`.aura ${SPELL_POWER_BUFF}`]);
  const first = await castAt(c, SPELL.shield, x);
  await selfSay(c, [`.unaura ${SPELL_POWER_BUFF}`]);
  const others = ["hunter", "warlock", "druid"].map((k) => byClass(s, k));
  for (let i = 0; hasAura(x.guid, AURA.weakenedSoul) && i < 30; i++) await castAt(c, i % 2 === 0 ? SPELL.flashHeal : SPELL.renew, others[i % others.length]!);
  const second = await castAt(c, SPELL.shield, x, { noWait: true });
  return `bounce: buff ${SPELL_POWER_BUFF}, first PW:S ${first}, second PW:S ${second}`;
}

/**
 * flash50 [Fable, 6 Dec 2026, S7b Q5]: `.cheat power` on (recorded first; CH l.113–130 sets CHEAT_POWER: no cost taken, S l.5515,
 * l.5620, l.7457, and the power refilled every 2 s, P l.1891–1904), Flash Heals at members kept at 30–45 % by `.damage`, until
 * `count` are logged; `.cheat power` off. It starts when no member holds Weakened Soul and she holds no Inner Focus, sends a Flash
 * Heal only at a target without 6788, and stops (saving) when either shows in the log (Capture.watchFlash).
 */
async function flash50(c: Capture, s: SetupState, f: PriFixture, count: number): Promise<string> {
  const targets = s.members.filter((m) => m.role === "other");
  const clean = `(function() for _, g in ipairs(ParityPri.guids) do if ParityPri.has(g, ${AURA.weakenedSoul}) then return false end end return not ParityPri.has(UnitGUID('player'), ${AURA.innerFocus}) end)()`;
  await c.until(clean, 60_000, "no Weakened Soul on anyone and no Inner Focus");
  record({ kind: "cheatPower" });
  await selfSay(c, [".cheat power on"]);
  c.watchFlash = true;
  let n = 0;
  try {
    for (let i = 0; n < count; i++) {
      const m = targets[i % targets.length]!;
      if (hasAura(m.guid, AURA.weakenedSoul)) continue;
      if (shareOf(m.guid) > 0.45) await hurtTo(c, m.guid, 0.375);
      if (await castAt(c, SPELL.flashHeal, m) === "go") n++;
      if (n % 40 === 0) save(f, c);
    }
  } finally {
    c.watchFlash = false;
    await selfSay(c, [".cheat power off"]);
  }
  return `flash50: ${n} Flash Heals`;
}

/** `raid [--minutes 18] [--resume]`: the rounds (a bounce after every 6th), then flash50. */
async function raid(): Promise<void> {
  await capture("raid", positive("minutes", 18), async (c, s, f, buffs) => {
    const roundMs = () => f.segments.filter((x) => x.kind === "round").reduce((a, x) => a + (x.toAt - x.fromAt), 0);
    let r = Math.max(-1, ...f.segments.map((x) => x.round ?? -1)) + 1;
    while (roundMs() < f.wanted.minutes! * 60_000) {
      await keepBuffs(c, buffs);
      await segment(c, f, "round", () => playRound(c, s, r), r);
      if (r % 6 === 5) await segment(c, f, "bounce", () => bounce(c, s), r);
      r++;
    }
    if (!has(f, "flash50")) { await keepBuffs(c, buffs); await segment(c, f, "flash50", () => flash50(c, s, f, positive("flash", 400))); }
  });
}

// ------------------------------------------------------------------ shields

/** A breaker (Reaver 28242) spawned beside a member: Paritypri steps there, spawns it, steps back; recorded, added to the capture. */
async function breakerAt(c: Capture, f: PriFixture, s: SetupState, m: PriMember): Promise<string> {
  const home = position();
  const o = objects().find((x) => x.guid === hexOf(m.guid));
  if (m.guid !== s.player && o?.at) { goXyz({ x: o.at[0] + 1, y: o.at[1], z: o.at[2] }); await sleep(1500); }
  const g = await spawnUnit(c, REAVER_ENTRY);
  if (m.guid !== s.player) { goXyz({ x: home.x, y: home.y, z: home.z }); await sleep(1500); }
  c.addUnit(g, false);
  f.units.push({ entry: REAVER_ENTRY, guid: guidText(BigInt(`0x${g}`)), role: "breaker" });
  return g;
}
/** A bot set on a unit: un-passived (recorded) and whispered `attack` with the unit targeted (PB "attack my target"). */
async function fight(c: Capture, m: PriMember, unit: string): Promise<void> {
  await unitTarget(unit);
  await strategy(m.name, "co", "-passive");
  await whisper(m.name, ["attack"]);
  c.command(`whisper ${m.name}: co -passive, attack`, m.guid);
}
/** A bot told to `stay`, then made passive again on both engines (`stay` takes passive off both: PB ChatShortcutActions.cpp l.124–126). */
async function calm(c: Capture, m: PriMember): Promise<void> {
  await whisper(m.name, ["stay"]);
  await sleep(500);
  await strategy(m.name, "co", "+passive");
  await strategy(m.name, "nc", "+passive");
  c.command(`whisper ${m.name}: stay, co +passive, nc +passive`, m.guid);
}
/** Breakers that stopped swinging for 12 s (dead or idle) replaced; dead fighters revived and sent again. */
async function keepFighting(c: Capture, f: PriFixture, s: SetupState, pairs: { m: PriMember; unit: string }[]): Promise<void> {
  for (const p of pairs) {
    if (isDead(p.m.guid)) { await reviveIfDead(c, p.m.guid); await fight(c, p.m, p.unit); }
    const last = c.lastSwing.get(BigInt(`0x${p.unit}`)) ?? 0;
    if (pageNow() - last > 12_000 && (c.lastSwing.has(BigInt(`0x${p.unit}`)) || pageNow() - c.commands.at(-1)!.pageAt > 12_000)) {
      await deleteUnit(c, p.unit);
      c.dropUnit(p.unit);
      p.unit = await breakerAt(c, f, s, p.m);
      c.lastSwing.set(BigInt(`0x${p.unit}`), pageNow());
      await fight(c, p.m, p.unit);
    }
  }
}
/** Her heal at the lower of `ms`: PW:S where none and no Weakened Soul, else Penance when ready, else Flash or Greater Heal. */
async function tend(c: Capture, ms: readonly PriMember[], i: number): Promise<void> {
  const bare = ms.find((m) => !hasAura(m.guid, SPELL.shield) && !hasAura(m.guid, AURA.weakenedSoul));
  if (bare) { await castAt(c, SPELL.shield, bare); return; }
  const low = ms.reduce((a, b) => (shareOf(b.guid) < shareOf(a.guid) ? b : a));
  if (shareOf(low.guid) > 0.95) { await c.pause(500); return; }
  const penance = lua(`return ${cooldownFree(SPELL.penance)}`)[0] === true;
  await castAt(c, penance ? SPELL.penance : i % 2 === 0 ? SPELL.flashHeal : SPELL.greaterHeal, low);
}

async function shieldsBreak(c: Capture, f: PriFixture, s: SetupState, minutes: number): Promise<string> {
  const ms = [byClass(s, "mage"), byClass(s, "deathknight")];
  for (const m of ms) if (!hasAura(m.guid, AURA.weakenedSoul)) await castAt(c, SPELL.shield, m);
  const pairs = [];
  for (const m of ms) pairs.push({ m, unit: await breakerAt(c, f, s, m) });
  for (const p of pairs) await fight(c, p.m, p.unit);
  const end = Date.now() + minutes * 60_000;
  try {
    for (let i = 0; Date.now() < end; i++) { await tend(c, ms, i); if (i % 5 === 0) await keepFighting(c, f, s, pairs); }
  } finally {
    for (const p of pairs) { await calm(c, p.m); await deleteUnit(c, p.unit); c.dropUnit(p.unit); }
  }
  return `break: ${c.shieldEnds.length} shield ends seen this run`;
}

async function shieldsSelf(c: Capture, f: PriFixture, s: SetupState, minutes: number): Promise<string> {
  const me = meOf(s);
  let reaver = await breakerAt(c, f, s, her(s));
  // Her wand's Shoots kill a Reaver in a few minutes (seen live, 6 Dec 2026: gone after 43 Shoots): a dead or gone one is replaced.
  const fresh = async () => {
    if (objects().some((o) => o.guid === reaver)) return;
    c.dropUnit(reaver);
    reaver = await breakerAt(c, f, s, her(s));
  };
  await unitTarget(reaver);
  await send(c, SHOOT);
  const end = Date.now() + minutes * 60_000;
  let shots = 0;
  try {
    for (let i = 0; Date.now() < end; i++) {
      if (!hasAura(s.player, SPELL.shield) && !hasAura(s.player, AURA.weakenedSoul)) {
        await castAt(c, SPELL.shield, me);
        // A non-magic instant after PW:S: Borrowed Time must stay (SAE l.1249–1253).
        await c.until(freeCode(GCD_SPELL), 5000, "the GCD after PW:S");
        await fresh();
        await unitTarget(reaver);
        if (await send(c, SHOOT) === "go") shots++;
        continue;
      }
      const share = shareOf(s.player);
      if (share < 0.75) await castAt(c, i % 2 === 0 ? SPELL.flashHeal : SPELL.greaterHeal, me);
      else if (share > 0.9) await hurtTo(c, s.player, 0.6);
      else await c.pause(800);
      if (herMana() < 0.15) await manaAbove(c, 0.4, 60_000);
    }
  } finally {
    await deleteUnit(c, reaver);
    c.dropUnit(reaver);
  }
  return `self: ${shots} Shoots after a PW:S`;
}

/**
 * aegis: Divine Aegis stacked to its cap (30 % of each crit heal's amount added, capped at level × 125, PRI l.220–228; estimated from
 * her logged crit heals on herself) by Greater Heals on herself at 30 %, Inner Focus when ready; then a Reaver, shot, breaks it.
 */
async function shieldsAegis(c: Capture, f: PriFixture, s: SetupState, breaks: number): Promise<string> {
  const me = meOf(s), cap = 80 * 125;
  const notes: string[] = [];
  for (let b = 0; b < breaks; b++) {
    c.selfCrits.length = 0;
    const estimate = () => Math.min(cap, c.selfCrits.reduce((a, x) => a + Math.round(x.heal * 0.3), 0));
    for (let guard = 0; estimate() < cap; guard++) {
      if (guard > 80) throw new Stop(`Divine Aegis not capped after 80 Greater Heals (estimate ${estimate()})`);
      if (herMana() < 0.15) await manaAbove(c, 0.6, 90_000);
      await hurtTo(c, s.player, 0.3);
      if (lua(`return ${cooldownFree(SPELL.innerFocus)}`)[0] === true) await castAt(c, SPELL.innerFocus, me);
      await castAt(c, SPELL.greaterHeal, me);
    }
    const reaver = await breakerAt(c, f, s, her(s));
    await unitTarget(reaver);
    await send(c, SHOOT);
    try { await c.until(`not ParityPri.has(UnitGUID('player'), ${AURA.divineAegis})`, 60_000, "Divine Aegis broken"); } finally { await deleteUnit(c, reaver); c.dropUnit(reaver); }
    notes.push(`break ${b}: estimate ${estimate()}`);
    await c.pause(3000);
  }
  return `aegis: ${notes.join("; ")}`;
}

/**
 * window: one hit that breaks two shields [Fable, 6 Dec 2026, S7b Q1]: the mage and the death knight shielded fresh, then the area
 * spell AREA_SPELL cast by a dummy 32854 at the stack (`.cast self <id> triggered`, CC l.162–185), four times; then two shielded bots
 * each fought by a Reaver until two shields break within 500 ms (Rapture's window).
 */
async function shieldsWindow(c: Capture, f: PriFixture, s: SetupState, rounds: number): Promise<string> {
  const ms = [byClass(s, "mage"), byClass(s, "deathknight")];
  const pairs: string[] = [];
  const area: string[] = [];
  const dummy = await spawnUnit(c, NPC_ENTRY);
  c.addUnit(dummy, false);
  f.units.push({ entry: NPC_ENTRY, guid: guidText(BigInt(`0x${dummy}`)), role: "caster" });
  const p = position();
  goXyz({ x: p.x + 2 * Math.cos(p.facing + Math.PI / 2), y: p.y + 2 * Math.sin(p.facing + Math.PI / 2), z: p.z });
  await sleep(1500);
  try {
    for (let k = 0; k < 4; k++) {
      for (const m of ms) await c.until(`not ParityPri.has("${luaGuid(m.guid)}", ${AURA.weakenedSoul})`, 20_000, `${m.name}'s Weakened Soul`);
      for (const m of ms) { await reviveIfDead(c, m.guid); await castAt(c, SPELL.shield, m); }
      await c.until(freeCode(GCD_SPELL), 5000, "the GCD");
      const from = c.shieldEnds.length;
      await unitSay(c, dummy, [`.cast self ${AREA_SPELL} triggered`]);
      await c.pause(2500);
      const ends = c.shieldEnds.slice(from).filter((e) => ms.some((m) => m.guid === e.unit)).map((e) => e.at);
      area.push(ends.length >= 2 ? `${Math.round(Math.abs(ends[1]! - ends[0]!))} ms` : `${ends.length} break(s)`);
      // Everyone the hit took ~10 000 from healed back: Prayer of Healing at each group, then a pause for the next fresh shields.
      await castAt(c, SPELL.prayerOfHealing, byClass(s, "mage"));
      await castAt(c, SPELL.prayerOfHealing, byClass(s, "hunter"));
      await c.pause(6000);
    }
  } finally {
    await deleteUnit(c, dummy);
    c.dropUnit(dummy);
  }
  for (let k = 0; k < rounds; k++) {
    for (const m of ms) await c.until(`not ParityPri.has("${luaGuid(m.guid)}", ${AURA.weakenedSoul})`, 20_000, `${m.name}'s Weakened Soul`);
    for (const m of ms) { await reviveIfDead(c, m.guid); await castAt(c, SPELL.shield, m); }
    const from = c.shieldEnds.length;
    const units = [];
    for (const m of ms) units.push(await breakerAt(c, f, s, m));
    try {
      for (let i = 0; i < 2; i++) await fight(c, ms[i]!, units[i]!);
      const end = Date.now() + 40_000;
      while (Date.now() < end && ms.some((m) => hasAura(m.guid, SPELL.shield))) await c.pause(500);
    } finally {
      for (let i = 0; i < 2; i++) { await calm(c, ms[i]!); await deleteUnit(c, units[i]!); c.dropUnit(units[i]!); }
    }
    const ends = c.shieldEnds.slice(from).filter((e) => ms.some((m) => m.guid === e.unit)).map((e) => e.at);
    const gap = ends.length >= 2 ? Math.abs(ends[1]! - ends[0]!) : Infinity;
    pairs.push(Number.isFinite(gap) ? `${Math.round(gap)} ms` : "one break");
    if (pairs.filter((x) => x.endsWith(" ms") && Number(x.split(" ")[0]) <= 500).length >= 2) break;
    await c.pause(16_000);
  }
  return `window: ${AREA_SPELL} at both shields: ${area.join(", ")}; two Reavers: gaps ${pairs.join(", ")}`;
}

/** mending: three bots each fight a Reaver, their health set so the most-missing order is known; PoM at one; chains counted. */
/**
 * Her own health kept up in `mending`: the Reavers turn to her once her heals' threat passes the fighters' (seen live, 6 Dec 2026: she
 * died after about 30 000 melee damage from seven Reavers in the segment's first run). Below half she Flash Heals herself.
 */
async function keepHerUp(c: Capture, s: SetupState): Promise<void> {
  if (shareOf(s.player) < 0.5) await castAt(c, SPELL.flashHeal, meOf(s));
}
async function shieldsMending(c: Capture, f: PriFixture, s: SetupState, chains: number): Promise<string> {
  const ms = [byClass(s, "mage"), byClass(s, "deathknight"), byClass(s, "hunter")];
  const pairs = [];
  for (const m of ms) pairs.push({ m, unit: await breakerAt(c, f, s, m) });
  for (const p of pairs) await fight(c, p.m, p.unit);
  const counts: number[] = [];
  try {
    for (let k = 0; counts.filter((n) => n >= 3).length < chains && k < chains * 3; k++) {
      await keepFighting(c, f, s, pairs);
      for (let i = 0; i < ms.length; i++) await hurtTo(c, ms[i]!.guid, [0.5, 0.65, 0.8][(i + k) % 3]!);
      const from = c.jumps.length;
      if (await castAt(c, SPELL.mending, ms[k % ms.length]!) !== "go") continue;
      const end = Date.now() + 30_000;
      await c.pause(1500);
      while (Date.now() < end && lua(`return (function() for _, g in ipairs(ParityPri.guids) do if ParityPri.has(g, ${AURA.prayerOfMending}) then return true end end return false end)()`)[0] === true) {
        await c.pause(500);
        await keepHerUp(c, s);
      }
      counts.push(c.jumps.length - from);
      for (const m of ms) if (shareOf(m.guid) < 0.4) await castAt(c, SPELL.flashHeal, m);
      await keepHerUp(c, s);
    }
  } finally {
    for (const p of pairs) { await calm(c, p.m); await deleteUnit(c, p.unit); c.dropUnit(p.unit); }
  }
  return `mending: jumps per chain ${counts.join(" ")}`;
}

/** `shields [--segment break|self|aegis|window|mending] [--minutes n] [--resume]`: the segments in order, or the one named. */
async function shields(): Promise<void> {
  const only = flag("segment") as PriSegmentKind | undefined;
  await capture("shields", undefined, async (c, s, f, buffs) => {
    const run = async (kind: PriSegmentKind, body: () => Promise<string>) => {
      if (only ? only !== kind : has(f, kind)) return;
      await keepBuffs(c, buffs);
      await placed(c, s);
      await segment(c, f, kind, body);
    };
    await run("break", () => shieldsBreak(c, f, s, positive("minutes", 5)));
    await run("self", () => shieldsSelf(c, f, s, positive("minutes", 4)));
    await run("aegis", () => shieldsAegis(c, f, s, 3));
    await run("window", () => shieldsWindow(c, f, s, 8));
    await run("mending", () => shieldsMending(c, f, s, 10));
  });
}

// ------------------------------------------------------------------ cooldowns

/** The page time of her last go of `spell` (the measured cast). */
const goAt = (c: Capture, spell: number): number => { const g = c.goes(spell, 0).at(-1); if (!g) throw new Error(`no go of ${spell} in this read`); return g.at; };
/**
 * The probes (PU l.2392–2415): the spell sent at `aim` at `from + offset` for each offset of probeTimes(end, count), each answer
 * recorded, until one is accepted. The accepted one is the next cast: its go's page time, or undefined when none was accepted.
 */
async function probeFrom(c: Capture, spell: number, aim: Aim, from: number, end: number, count = 12): Promise<number | undefined> {
  for (const offset of probeTimes(end, count)) {
    while (pageNow() < from + offset - 60) { if (Date.now() - c.lastRead >= 1000) { c.read(); c.check(); } await sleep(Math.min(200, Math.max(10, from + offset - 60 - pageNow()))); }
    if (aim.unit) await unitTarget(aim.guid); else await targetMember(aim.guid);
    while (pageNow() < from + offset) await sleep(5);
    const pageAt = pageNow();
    const answer = await send(c, spell);
    c.probes.push({ pageAt, spell, sentAt: offset, answer: answer === "go" ? "accepted" : answer === 67 ? "not-ready" : "other" });
    if (answer === "go") return goAt(c, spell);
    await c.until(freeCode(GCD_SPELL), 5000, "the GCD between probes");
  }
  return undefined;
}

/**
 * The warrior turned to the other NPC every 8 s while he fights: an NPC his swings leave alone for about two minutes leaves combat
 * (seen live, 6 Dec 2026: the second NPC's SMSG_THREAT_CLEAR 126 s after he resumed in `suppress`, its threat list silent in `hymn`).
 */
let tankTurnedAt = 0, tankTurns = 0;
async function turnTank(c: Capture, s: SetupState): Promise<void> {
  if (Date.now() - tankTurnedAt < 8_000) return;
  const w = tankOf(s), npcs = s.units.filter((u) => u.role === "npc");
  if (npcs.length < 2) return;
  tankTurnedAt = Date.now();
  const next = npcs[++tankTurns % npcs.length]!;
  await unitTarget(hexOf(next.guid)); await whisper(w.name, ["attack"]);
  c.command(`whisper ${w.name}: attack`, w.guid);
}
/** suppress: Pain Suppression on the warrior, passive from 3 s before to 3 s after each cast (his threat stands still); three casts. */
async function suppress(c: Capture, s: SetupState): Promise<string> {
  const w = tankOf(s);
  const npc = s.units.find((u) => u.role === "npc")!;
  const passive = async (on: boolean) => {
    await strategy(w.name, "co", on ? "+passive" : "-passive");
    if (!on) { await unitTarget(hexOf(npc.guid)); await whisper(w.name, ["attack"]); }
    c.command(`whisper ${w.name}: co ${on ? "+" : "-"}passive`, w.guid);
  };
  const fightUntil = async (end: number) => {
    while (pageNow() < end) { await c.pause(Math.min(1000, Math.max(0, end - pageNow()))); await turnTank(c, s); }
  };
  let t0: number | undefined;
  const casts: string[] = [];
  for (let k = 0; k < 3; k++) {
    if (k > 0) await fightUntil(t0! + 140_000);
    await passive(true);
    await c.pause(3000);
    if (k === 0) { if (await castAt(c, SPELL.painSuppression, w) !== "go") throw new Stop("Pain Suppression refused"); t0 = goAt(c, SPELL.painSuppression); }
    else { const next = await probeFrom(c, SPELL.painSuppression, w, t0!, 144_000); if (next === undefined) throw new Stop("no probe of Pain Suppression accepted"); t0 = next; }
    casts.push(String(Math.round(t0)));
    await c.pause(3000);
    await passive(false);
  }
  return `suppress: casts at page ${casts.join(", ")}`;
}

/** infusion: Power Infusion on herself, Flash Heals under it; the second by the probes from the first (96 s). */
async function infusion(c: Capture, s: SetupState): Promise<string> {
  const me = meOf(s), others = s.members.filter((m) => m.role === "other");
  const heals = async () => { for (let i = 0; i < 5; i++) { const m = others[i % others.length]!; await hurtTo(c, m.guid, 0.5); await castAt(c, SPELL.flashHeal, m); } };
  if (await castAt(c, SPELL.powerInfusion, me) !== "go") throw new Stop("Power Infusion refused");
  const t0 = goAt(c, SPELL.powerInfusion);
  await heals();
  if (herMana() < 0.5) await manaAbove(c, 0.7, 60_000);
  const next = await probeFrom(c, SPELL.powerInfusion, me, t0, 96_000);
  if (next !== undefined) await heals();
  return `infusion: second ${next === undefined ? "not accepted" : "accepted"}`;
}

/** focus: PW:S at a member, Inner Focus (a non-magic instant: Borrowed Time stays), Flash Heal (cost 0, +25 % crit, BT used); the next by probes from the cooldown event. */
async function focus(c: Capture, s: SetupState): Promise<string> {
  const me = meOf(s), x = byClass(s, "hunter");
  const round = async () => {
    await c.until(`not ParityPri.has("${luaGuid(x.guid)}", ${AURA.weakenedSoul})`, 20_000, "the hunter's Weakened Soul");
    await castAt(c, SPELL.shield, x);
    await castAt(c, SPELL.innerFocus, me);
    await hurtTo(c, x.guid, 0.5);
    await castAt(c, SPELL.flashHeal, x);
    await c.pause(1500);
  };
  await round();
  const ev = c.cooldownEvents.filter((e) => e.spell === SPELL.innerFocus).at(-1);
  if (!ev) throw new Stop("no SMSG_COOLDOWN_EVENT for Inner Focus");
  const next = await probeFrom(c, SPELL.innerFocus, me, ev.at, 144_000);
  if (next !== undefined) { await hurtTo(c, x.guid, 0.5); await castAt(c, SPELL.flashHeal, x); }
  return `focus: cooldown event at page ${Math.round(ev.at)}, next ${next === undefined ? "not accepted" : "accepted"}`;
}

/** probe: Penance by the probes (7.6 s; the steps run to 8.8 s), three times; PW:S at two members one GCD apart. */
async function probeSegment(c: Capture, s: SetupState): Promise<string> {
  const x = byClass(s, "mage"), y = byClass(s, "deathknight"), z = byClass(s, "warlock");
  const out: string[] = [];
  for (let k = 0; k < 3; k++) {
    await hurtTo(c, z.guid, 0.4);
    if (await castAt(c, SPELL.penance, z) !== "go") continue;
    const t0 = goAt(c, SPELL.penance);
    await hurtTo(c, z.guid, 0.4);
    const next = await probeFrom(c, SPELL.penance, z, t0, 7_600, 16);
    out.push(next === undefined ? "none" : `${Math.round(next - t0)} ms`);
    await c.until(freeCode(GCD_SPELL), 10_000, "Penance's channel");
  }
  for (const m of [x, y]) await c.until(`not ParityPri.has("${luaGuid(m.guid)}", ${AURA.weakenedSoul})`, 20_000, `${m.name}'s Weakened Soul`);
  const a = await castAt(c, SPELL.shield, x), b = await castAt(c, SPELL.shield, y, { noWait: true });
  return `probe: Penance accepted after ${out.join(", ")}; PW:S ${a}, then ${b} one GCD later`;
}

/**
 * hymn [Fable, 6 Dec 2026, S7b Q6]: the mana users' percentages spread (manaSpreadOk) by letting the bots attack an NPC in turn, each
 * until it is more than ten points below the one before (at most 90 s each), her own mana last by Greater Heals; then Hymn of Hope
 * after `.cooldown 64901`, only when the spread holds. Three hymns.
 */
async function hymn(c: Capture, s: SetupState): Promise<string> {
  const me = meOf(s);
  const users = s.members.filter((m) => m.power === "mana" && m.role !== "priest");
  const npc = s.units.find((u) => u.role === "npc")!;
  const out: string[] = [];
  for (let h = 0; h < 3; h++) {
    const order = [...users].sort((a, b) => manaOf(b.guid) - manaOf(a.guid));
    let previous = 101;
    for (const m of order) {
      const end = Date.now() + 90_000;
      if (manaOf(m.guid) * 100 < previous - 10.5) { previous = manaOf(m.guid) * 100; continue; }
      await fight(c, m, hexOf(npc.guid));
      while (manaOf(m.guid) * 100 >= previous - 12 && Date.now() < end) { await c.pause(1000); await turnTank(c, s); }
      await calm(c, m);
      previous = manaOf(m.guid) * 100;
    }
    for (let guard = 0; herMana() * 100 >= previous - 12 && guard < 40; guard++) { await castAt(c, SPELL.greaterHeal, tankOf(s)); await turnTank(c, s); }
    const pcts = [...users.map((m) => manaOf(m.guid) * 100), herMana() * 100];
    const ok = manaSpreadOk(pcts);
    out.push(`hymn ${h}: ${pcts.map((x) => Math.round(x)).join("/")} ${ok ? "cast" : "spread failed, not cast"}`);
    if (!ok) continue;
    await selfSay(c, [`.cooldown ${SPELL.hymnOfHope}`]);
    await castAt(c, SPELL.hymnOfHope, me);
    await c.until(freeCode(GCD_SPELL), 12_000, "Hymn of Hope's channel");
  }
  return out.join("; ");
}

/** regen: a spend, then 30 s without a cast, in combat; the NPCs deleted, `.combatstop`, a spend, 30 s out of combat (S3b's windows). */
async function regen(c: Capture, s: SetupState): Promise<string> {
  const t = tankOf(s);
  await castAt(c, SPELL.greaterHeal, t);
  await castAt(c, SPELL.greaterHeal, t);
  await c.pause(30_000);
  for (const u of s.units.filter((x) => x.role === "npc")) { c.dropUnit(hexOf(u.guid)); await deleteUnit(c, hexOf(u.guid)); }
  await selfSay(c, [".combatstop"]);
  await c.until("not UnitAffectingCombat('player')", 60_000, "Paritypri out of combat");
  const x = byClass(s, "mage");
  await hurtTo(c, x.guid, 0.4);
  await castAt(c, SPELL.greaterHeal, x);
  await castAt(c, SPELL.greaterHeal, x);
  await c.pause(30_000);
  return "regen: 30 s in combat, 30 s out of combat";
}

/** `cooldowns [--segment suppress|infusion|focus|probe|hymn|regen] [--resume]`. */
async function cooldowns(): Promise<void> {
  const only = flag("segment") as PriSegmentKind | undefined;
  await capture("cooldowns", undefined, async (c, s, f, buffs) => {
    const run = async (kind: PriSegmentKind, body: () => Promise<string>) => {
      if (only ? only !== kind : has(f, kind)) return;
      await keepBuffs(c, buffs);
      await placed(c, s);
      await segment(c, f, kind, body);
    };
    await run("suppress", () => suppress(c, s));
    await run("infusion", () => infusion(c, s));
    await run("focus", () => focus(c, s));
    await run("probe", () => probeSegment(c, s));
    await run("hymn", () => hymn(c, s));
    await run("regen", () => regen(c, s));
  });
}

// ------------------------------------------------------------------ cures

/** disease: `.aura 67767` on a passive member (recorded), Abolish Disease at it, `.aura 67767` again 4 s later (its next 10872 tick removes it). */
async function disease(c: Capture, s: SetupState, rounds: number): Promise<string> {
  const x = byClass(s, "hunter");
  let removed = 0;
  for (let k = 0; k < rounds; k++) {
    await c.until(`not ParityPri.has("${luaGuid(x.guid)}", ${SPELL.abolishDisease})`, 20_000, "Abolish Disease over");
    record({ kind: "botAura", bot: x.name, spell: AURA.frostFever });
    await memberSay(c, x.guid, [`.aura ${AURA.frostFever}`]);
    await c.pause(1000);
    await castAt(c, SPELL.abolishDisease, x);
    await c.pause(4000);
    await memberSay(c, x.guid, [`.aura ${AURA.frostFever}`]);
    const end = Date.now() + 15_000;
    while (Date.now() < end && hasAura(x.guid, AURA.frostFever)) await c.pause(500);
    if (!hasAura(x.guid, AURA.frostFever)) removed++;
    else await memberSay(c, x.guid, [`.unaura ${AURA.frostFever}`]);
  }
  return `disease: ${removed}/${rounds} second Frost Fevers removed by a tick`;
}

/** magic: three harmful magic auras on a member (recorded), Dispel Magic (removes 2), the third taken off by `.unaura`. */
async function magic(c: Capture, s: SetupState, rounds: number): Promise<string> {
  const x = byClass(s, "warlock");
  for (let k = 0; k < rounds; k++) {
    for (const id of MAGIC_DEBUFFS) { record({ kind: "botAura", bot: x.name, spell: id }); await memberSay(c, x.guid, [`.aura ${id}`]); }
    await c.pause(800);
    await castAt(c, SPELL.dispelMagic, x);
    await c.pause(1500);
    const left = MAGIC_DEBUFFS.filter((id) => hasAura(x.guid, id));
    if (left.length > 0) await memberSay(c, x.guid, left.map((id) => `.unaura ${id}`));
    await c.pause(500);
  }
  return `magic: ${rounds} rounds`;
}

/** offensive: two magic buffs on the NPC, Dispel Magic at it (removes them), then once more with none left (NOTHING_TO_DISPEL 86). */
async function offensive(c: Capture, s: SetupState, rounds: number): Promise<string> {
  const npc = hexOf(s.units.find((u) => u.role === "npc")!.guid);
  // No one fights the NPC here: its threat list changes only at her dispels, so the threat watch (THREAT_SILENCE_MS) would stop the
  // capture between rounds (seen live, 6 Dec 2026: "sent no threat list for 16 s" after the first dispel). It leaves the watch.
  c.dropUnit(npc);
  const answers: string[] = [];
  for (let k = 0; k < rounds; k++) {
    await unitSay(c, npc, MAGIC_BUFFS.map((id) => `.aura ${id}`));
    await c.pause(800);
    const a = await castAt(c, SPELL.dispelMagic, { guid: npc, unit: true });
    const b = await castAt(c, SPELL.dispelMagic, { guid: npc, unit: true });
    answers.push(`${a}/${b}`);
  }
  return `offensive: ${answers.join(", ")}`;
}

/** `cures [--segment disease|magic|offensive] [--resume]`. */
async function cures(): Promise<void> {
  const only = flag("segment") as PriSegmentKind | undefined;
  await capture("cures", undefined, async (c, s, f, buffs) => {
    const run = async (kind: PriSegmentKind, body: () => Promise<string>) => {
      if (only ? only !== kind : has(f, kind)) return;
      await keepBuffs(c, buffs);
      await placed(c, s);
      await segment(c, f, kind, body);
    };
    await run("disease", () => disease(c, s, 10));
    await run("magic", () => magic(c, s, 10));
    await run("offensive", () => offensive(c, s, 3));
  });
}

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup, probe, config, raid, shields, cooldowns, cures, restore, "bot-priest-spells": botPriestSpells };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-priest.ts setup|probe|config|raid|shields|cooldowns|cures|restore|bot-priest-spells");
  mkdirSync(OUT, { recursive: true });
  await run();
}
