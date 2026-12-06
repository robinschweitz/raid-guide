// The Protection Paladin's check against the AzerothCore reference server (stage S6b,
// docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md "S6b: parity with the reference server", plan
// docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md): Paritypal plays a fixed program of the kit through the reference client's
// real paths (StartAttack, CastSpellByID) at two Heroic Training Dummies, against an attacking level 83 NPC with a bot priest in his
// party, at undead NPCs, and for the bot under attack. The tool stores the server's packets, decoded (tools/parity-spells-decode.ts),
// each with its time on the server's clock.
//   bash tools/parity-login.sh Paritypal               a fresh login (the items applied in slot order, P l.7792–7839)
//   node tools/parity-paladin.ts setup dummy|npc|undead|defense   .gm off, .cheat god off, the kit, the buffs, the units (and the bot)
//   node tools/parity-paladin.ts probe                  three swings, Shield of Righteousness, a judgement: decode and clock
//   node tools/parity-paladin.ts config                 the server's rates and update interval, by key
//   node tools/parity-paladin.ts dummy [--minutes 8]    → paritypal-dummy.json (resumable)
//   node tools/parity-paladin.ts npc --segment tank|attune|ardent|threat [--minutes n]   → paritypal-npc.json
//   node tools/parity-paladin.ts undead [--minutes 4]   → paritypal-undead.json
//   node tools/parity-paladin.ts defense [--rounds 8]   → paritypal-defense.json
//   node tools/parity-paladin.ts done                   the units go, the bot leaves, .cheat god off
// One browser tab, in the world as Paritypal (GM level 3), with the preview servers gateway (--test-login --agent) and web.
// Everything goes through `node tools/agent.ts` (tools/parity-drive.ts); this tool reads no configuration or credentials
// (`config` greps single keys of the worldserver's config, never the file).
//
// How the reference client takes the paladin's actions (read in its code, src/world/Spells.ts l.271–322):
// - casts: CastSpellByID(id) at the current target. A spell for friends (Sacred Shield, Lay on Hands) with an enemy targeted goes to
//   the player (autoSelfCast); Righteous Defense needs the friend targeted (TargetUnit('party1'));
// - GetSpellCooldown(id) by id, IsUsableSpell(id); the GCD is read on Sacred Shield 53601 (no cooldown of its own, 1 500 ms GCD).
// GM commands that act on the selection (`.aura`, `.unaura`, `.damage`, `.cooldown`, `.learn`, `.unlearn`): the tool clears or sets
// the target before each (CM l.651, l.722, l.3240–3270, l.1276–1302).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { KITS, RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { freeCode, guidOf, lua, markPackets, playerGuid, readConfig, readSheetStats, say, sleep, timedPacketsOf, waitFor, behind } from "./parity-drive.ts";
import { guidText, jsonable, goXyz, objects, position, ServerClock, spawn, stampClocks, target, DUMMY_ENTRY, NPC_ENTRY, SIDE, DISTANCE } from "./parity-dk.ts";
import { KEPT, decodeDruidKept } from "./parity-druid.ts";
import { parseRows, type Row } from "./parity-spells-decode.ts";
import { collectorFor, DRAIN, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

export const SPELL = {
  judgementOfWisdom: 53408, judgementOfLight: 20271, judgementOfJustice: 53407, holyShield: 48952, shieldOfRighteousness: 61411,
  hammerOfTheRighteous: 53595, consecration: 48819, avengersShield: 48827, exorcism: 48801, holyWrath: 48817, hammerOfWrath: 48806,
  handOfReckoning: 62124, righteousDefense: 31789, divinePlea: 54428, sacredShield: 53601, divineSacrifice: 64205, layOnHands: 48788,
  divineProtection: 498, righteousFury: 25780, sealOfVengeance: 31801,
} as const;
/** The auras the program, the segments and the view read (spell_paladin.cpp = PAL). */
export const AURA = {
  holyVengeance: 31803, holyShield: 48952, redoubt: 20132, sacredShield: 53601, sacredShieldAbsorb: 58597, divinePlea: 54428,
  ardentDefender: 66233, forbearance: 25771, avengingWrathMarker: 61987, immuneShieldMarker: 61988, righteousFury: 25780, sealOfVengeance: 31801, libram: 67371, deliverance: 70760,
  judgementOfLight: 20185, judgementOfWisdom: 20186, judgementOfJustice: 20184, judgementsOfTheJust: 68055, heartOfTheCrusader: 54499,
  vindication: 26017, greaterBlessingOfSanctuary: 25899,
} as const;
/** The spells the logs name that the program does not cast: the seal's hit, Judgement of Vengeance, Hand of Reckoning's damage, … */
export const LOGGED = {
  sealOfVengeanceHit: 42463, judgementOfVengeance: 31804, handOfReckoningDamage: 67485, righteousDefenseTaunt: 31790,
  ardentDefenderHeal: 66235, spiritualAttunement: 31786, judgementOfWisdomMana: 20268, sanctuaryMana: 57319,
} as const;
/** The paladin's kit (specs.ts KITS). */
export const PAL_KIT: ReadonlySet<number> = new Set(KITS["paladin:tank"] ?? []);
/** The 6s of the guide's 969: the 6 s cooldowns. */
export const SIX: readonly number[] = [SPELL.shieldOfRighteousness, SPELL.hammerOfTheRighteous];
/** Every 9 the program can choose (the GCD spells that are not a 6). */
export const NINE: readonly number[] = [
  SPELL.holyShield, SPELL.sacredShield, SPELL.divinePlea, SPELL.hammerOfWrath, SPELL.consecration, SPELL.judgementOfWisdom,
  SPELL.judgementOfLight, SPELL.judgementOfJustice, SPELL.avengersShield, SPELL.exorcism, SPELL.holyWrath, SPELL.handOfReckoning,
];
/**
 * The threat segment's spells, one each 2.5 s by turn: no judgement (a judgement needs a seal, and the seal is off), no Holy Shield
 * (its damage per block), no Consecration (a tick each second), no Hand of Reckoning (EffectTaunt at an NPC already on him casts
 * nothing, SE l.3524–3535).
 */
export const THREAT_TURN: readonly number[] = [SPELL.shieldOfRighteousness, SPELL.hammerOfTheRighteous, SPELL.avengersShield, SPELL.exorcism, SPELL.sacredShield];
const JUDGEMENTS = [SPELL.judgementOfWisdom, SPELL.judgementOfLight, SPELL.judgementOfJustice] as const;
/** The 9s that turn, by segment. Holy Wrath only at undead (48817's TargetCreatureType 36, undead and demons). */
export function turnOf(segment: PalSegmentKind): readonly number[] {
  if (segment === "dummy") return [...JUDGEMENTS, SPELL.avengersShield, SPELL.exorcism, SPELL.handOfReckoning];
  if (segment === "undead") return [...JUDGEMENTS, SPELL.avengersShield, SPELL.handOfReckoning];
  if (segment === "threat") return THREAT_TURN;
  return JUDGEMENTS;
}
export const NPC_DISTANCE = 8;
/**
 * The undead NPC: Risen Reaver (acore_world creature_template 28242: level 80, elite, type 6 undead, faction 14, HealthModifier 3, so
 * 37 800 health, DamageModifier 5, no AI or script, display 25940 with creature_model_info). Not the plan's Enraged Skeleton 28104
 * (HealthModifier 0.1: about 1 260 health, gone in a swing), and not the first choice Flesh Giant B [PH] 16026: its display 15960 has no
 * model row, it stood 10 yd above him (z) and the client could neither tab to it nor click it (6 Dec 2026). Each one that dies is
 * replaced (undead).
 */
export const UNDEAD_ENTRY = 28242;
/** The spell whose cooldown shows the client's GCD: Sacred Shield (no cooldown of its own, StartRecoveryTime 1 500). */
const GCD_SPELL = SPELL.sacredShield;
const OUT = "tests/fixtures/spells";
/** The owner's choice the fixtures record (S2b's): statistics as a coarse check only. */
export const SIZE_CHOICE = "owner: statistics as a coarse check only";

// ------------------------------------------------------------------ the program

export type PalSegmentKind = "dummy" | "tank" | "attune" | "ardent" | "threat" | "undead" | "defense";
export interface PalState {
  segment: PalSegmentKind;
  /** The spell is in the kit, its cooldown over (the GCD aside), its mana there, its target fit (GetSpellCooldown, IsUsableSpell). */
  usable: (spell: number) => boolean;
  /** The last GCD spell was a 6 and the GCD since has not been empty (the spec's lastCast, Fable's answer 1). */
  lastWasSix: boolean;
  /** Paritypal's own auras of the program (Holy Shield, Sacred Shield, Divine Plea). */
  auras: ReadonlySet<number>;
  /** The target's health percent (Hammer of Wrath at 20 % or below). */
  targetPct: number;
  /** The program's own count: the 9s that turn start at this one. */
  turn: number;
  /** Consecration's and the turning 9s' casts so far: they take their place in turn (both on 8–10 s cooldowns, Holy Shield's too: a fixed
   *  order would leave the judgements no GCD, seen in the first dummy run of 6 Dec 2026). */
  nines?: number;
}

/**
 * The fixed program, the guide's 969 (spec "The rotation for S6c1"), widened so that each kit spell is captured. Righteous Fury and
 * the seal are kept by `.aura` (Buffs), not cast.
 * 1. the undead segment: Hammer of Wrath at 20 % or below, Exorcism, Holy Wrath first;
 * 2. the threat segment: THREAT_TURN by turn (its own pace, one spell each 2.5 s);
 * 3. a 6 unless the last was a 6: Shield of Righteousness, Hammer of the Righteous;
 * 4. a 9: Holy Shield when down; Sacred Shield when missing; Divine Plea when off (54428 is on the GCD; neither in `ardent`, which
 *    sets them itself); Hammer of Wrath at 20 % or below; then Consecration and the turning 9s (turnOf), each first every other 9.
 */
export function nextPal(s: PalState): number | undefined {
  const ok = (id: number) => PAL_KIT.has(id) && s.usable(id);
  const turned = () => {
    const list = turnOf(s.segment);
    for (let i = 0; i < list.length; i++) {
      const id = list[(s.turn + i) % list.length]!;
      if (ok(id)) return id;
    }
    return undefined;
  };
  if (s.segment === "threat") return turned();
  if (s.segment === "undead") {
    if (s.targetPct <= 20 && ok(SPELL.hammerOfWrath)) return SPELL.hammerOfWrath;
    if (ok(SPELL.exorcism)) return SPELL.exorcism;
    if (ok(SPELL.holyWrath)) return SPELL.holyWrath;
  }
  if (!s.lastWasSix) for (const id of SIX) if (ok(id)) return id;
  if (!s.auras.has(SPELL.holyShield) && ok(SPELL.holyShield)) return SPELL.holyShield;
  if (s.segment !== "ardent") {
    if (!s.auras.has(SPELL.sacredShield) && ok(SPELL.sacredShield)) return SPELL.sacredShield;
    if (!s.auras.has(SPELL.divinePlea) && ok(SPELL.divinePlea)) return SPELL.divinePlea;
  }
  if (s.targetPct <= 20 && ok(SPELL.hammerOfWrath)) return SPELL.hammerOfWrath;
  if ((s.nines ?? 0) % 2 === 1) return turned() ?? (ok(SPELL.consecration) ? SPELL.consecration : undefined);
  if (ok(SPELL.consecration)) return SPELL.consecration;
  return turned();
}

// ------------------------------------------------------------------ the fixture

export interface PalPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export interface PalSegment { kind: PalSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; note?: string }
export type UnitRole = "dummy" | "npc" | "undead" | "friend";
export interface PalFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string };
  config: { mapUpdateInterval: number; minWorldUpdateTime: number; manaRate: number };
  player: string; units: { entry: number; guid: string; role: UnitRole }[];
  /** The buffs held (Buffs.held) per run, the first run's here. */
  buffs: number[];
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: PalSegment[]; refusals: { serverAt: number; spell: number; error: string }[];
  /** The `.damage` amounts the tool sent (CM l.3240–3270), each with its page time and server time; at Paritypal or at an NPC. */
  damages: { at: number; serverAt: number; run: number; unit: string; amount: number }[];
  /** The GM commands that changed auras or cooldowns mid-capture (`.unaura`, `.cooldown`, `.modify hp`), with their times. */
  commands: { at: number; serverAt: number; run: number; text: string }[];
  /** The server's packets, decoded, GUIDs as 0x… strings, in the server's order. */
  packets: PalPacket[];
  /** The collector's rows: the cross-check and the UI's errors. */
  rows: unknown[];
  counts: Record<string, number>;
  /** The sheet as the server sent it at the capture's start (readSheetStats), against which the view's sheet is checked. */
  sheet?: { buffs: number[]; stats: Record<string, number> };
  wanted: { minutes?: number; rounds?: number; choice: string; stopped?: string };
}

/** The counts the fixture keeps, from its packets. */
export function countOf(f: Pick<PalFixture, "packets" | "player" | "units">): Record<string, number> {
  const unitGuids = new Set(f.units.map((u) => u.guid));
  const of = (op: string) => f.packets.filter((p) => p.opcode === op);
  const goes = of("SMSG_SPELL_GO").filter((p) => (p.d as { caster: string }).caster === f.player);
  const counts: Record<string, number> = {
    swings: of("SMSG_ATTACKERSTATEUPDATE").filter((p) => (p.d as { attacker: string }).attacker === f.player).length,
    npcSwings: of("SMSG_ATTACKERSTATEUPDATE").filter((p) => unitGuids.has((p.d as { attacker: string }).attacker) && (p.d as { target: string }).target === f.player).length,
    threatUpdates: of("SMSG_THREAT_UPDATE").length + of("SMSG_HIGHEST_THREAT_UPDATE").length,
  };
  for (const g of goes) {
    const spell = (g.d as { spell: number }).spell;
    if (PAL_KIT.has(spell) || Object.values(LOGGED).includes(spell as never)) counts[spell] = (counts[spell] ?? 0) + 1;
  }
  for (const p of of("SMSG_SPELLNONMELEEDAMAGELOG").concat(of("SMSG_PERIODICAURALOG"), of("SMSG_SPELLHEALLOG"), of("SMSG_SPELLENERGIZELOG"))) {
    const d = p.d as { caster: string; spell: number };
    if (d.caster === f.player) counts[`log ${d.spell}`] = (counts[`log ${d.spell}`] ?? 0) + 1;
  }
  return counts;
}

// ------------------------------------------------------------------ the live parts

/** The page's state of this setup: the units (hex GUIDs without 0x, as agent.ts names them) and the bot. */
interface SetupState { kind: string; units: { guid: string; entry: number; role: UnitRole }[]; bot?: string }
function loadState(): SetupState {
  const text = lua("return ParityPal and ParityPal.state")[0];
  if (typeof text !== "string") throw new Error("no setup in the page (ParityPal.state; was the page reloaded?): run setup again");
  return JSON.parse(text) as SetupState;
}
function storeState(s: SetupState): void {
  lua(`ParityPal = ParityPal or {} ParityPal.state = [==[${JSON.stringify(s)}]==]`);
}
const install = () => lua(collectorFor(GCD_SPELL));
const drain = (): Row[] => parseRows(String(lua(DRAIN)[0] ?? ""));
/** The page's clock now (ms, GetTime is performance.now() / 1000, src/ui/LuaEnvironment.ts l.141–149). */
const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
/** The buffs: the spec's self buffs and the raid buffs, then Greater Blessing of Sanctuary last (one caster's Greater Blessings replace each other: Sanctuary stays, for its 57319). */
export const BUFFS: readonly number[] = [...specOf("paladin", "tank").self, ...RAID_BUFFS, AURA.greaterBlessingOfSanctuary];
/** The threat segment's: the same without the seal (no seal hits, no Holy Vengeance). */
const THREAT_BUFFS: readonly number[] = BUFFS.filter((id) => id !== SPELL.sealOfVengeance);

async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
/** Paritypal himself selected (`.damage` needs the player's own target set, CM l.3242–3247), checked. */
async function selfTarget(): Promise<void> {
  lua("TargetUnit('player')");
  await sleep(300);
  if (guidOf("target") !== playerGuid()) throw new Error("Paritypal is not his own target");
}
async function botTarget(): Promise<void> {
  for (let i = 0; i < 3; i++) {
    lua("TargetUnit('party1')");
    await sleep(300);
    if (guidOf("target") !== undefined && guidOf("target") === guidOf("party1")) return;
  }
  throw new Error("the bot (party1) is not targeted");
}
/** An NPC by tab targeting (TargetNearestEnemy, src/world/TabTarget.ts) or, failing that, a click (parity-dk.ts target). */
async function npcTarget(guid: string): Promise<void> {
  const want = BigInt(`0x${guid}`);
  for (let i = 0; i < 6; i++) {
    lua("TargetNearestEnemy()");
    await sleep(250);
    if (guidOf("target") === want) return;
  }
  await target(guid);
}
/** Whispers to the bot, one text a call (NIGHT-REPORT S3b: of three in one Lua call a bot took only the last). */
async function whisper(name: string, texts: string[]): Promise<void> {
  for (const t of texts) { lua(`SendChatMessage(${JSON.stringify(t)}, "WHISPER", nil, ${JSON.stringify(name)})`); await sleep(900); }
}
const chatTail = (n: number): string => String(lua(`local f = DEFAULT_CHAT_FRAME local out = {} for i = math.max(1, f:GetNumMessages() - ${n - 1}), f:GetNumMessages() do out[#out+1] = (f:GetMessageInfo(i)) end return table.concat(out, string.char(10))`)[0] ?? "");

/**
 * The bot priest in Paritypal's party (S5b's `bot`, parity-buffs.ts): `.playerbots bot addclass priest`, an invite by name if PB's
 * queued invite made no group, passive (PB PassiveMultiplier.cpp l.13–31), staying, within 20 yd. Its absorbs and its cheat death
 * unlearned (`.unlearn <id> all` on it): Power Word: Shield, Divine Aegis, Guardian Spirit, Pain Suppression, so that every absorb on
 * Paritypal is his own.
 */
const PRIEST_ABSORBS = [48066, 47515, 47788, 33206] as const;
async function addBot(): Promise<string> {
  if (Number(lua("return GetNumPartyMembers()")[0]) === 0) {
    await clearTarget();
    say([".playerbots bot addclass priest"]);
    await sleep(8000);
    const greeted = [...chatTail(8).matchAll(/\|Hplayer:([^:|]+)[:|]/g)].at(-1)?.[1];
    if (Number(lua("return GetNumPartyMembers()")[0]) < 1 && greeted) { lua(`InviteUnit(${JSON.stringify(greeted)})`); await sleep(5000); }
    if (Number(lua("return GetNumPartyMembers()")[0]) < 1) throw new Error(`no party member after addclass; chat: ${chatTail(6)}`);
  }
  const name = String(lua("return UnitName('party1')")[0]);
  if (lua("return select(2, UnitClass('party1'))")[0] !== "PRIEST") throw new Error(`the party member ${name} is not a priest`);
  await whisper(name, ["co +passive", "nc +passive", "summon"]);
  await sleep(4000);
  const near = () => {
    const z = position().z;
    return objects().some((o) => BigInt(`0x${o.guid}`) === guidOf("party1") && (o.distance ?? Infinity) <= 20 && Math.abs((o.at?.[2] ?? -1e9) - z) < 5);
  };
  if (!near()) { await clearTarget(); say([`.summon ${name}`]); await sleep(5000); }
  if (!near()) throw new Error(`the bot ${name} is not within 20 yd after summon`);
  await whisper(name, ["stay"]);
  await botTarget();
  say(PRIEST_ABSORBS.map((id) => `.unlearn ${id} all`));
  await sleep(1000);
  // Its buffs on Paritypal off: the setup applies his own list again after.
  await clearTarget();
  return name;
}

async function learnKit(): Promise<void> {
  const unknown = [...PAL_KIT].filter((id) => lua(`return IsSpellKnown(${id})`)[0] !== 1);
  if (unknown.length > 0) { await clearTarget(); say(unknown.map((id) => `.learn ${id}`)); await sleep(2000); }
  const gaps = kitGaps(String(lua(kitCheckFor([...PAL_KIT]))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
}

/** `.aura` for each buff, one per world update in the order wanted (S5b), on Paritypal (the target cleared). */
async function applyBuffs(list: readonly number[]): Promise<void> {
  await clearTarget();
  for (const id of list) { say([`.aura ${id}`]); await sleep(150); }
  await sleep(1000);
}

async function setup(kind: string | undefined): Promise<void> {
  if (kind !== "dummy" && kind !== "npc" && kind !== "undead" && kind !== "defense") throw new Error("usage: node tools/parity-paladin.ts setup dummy|npc|undead|defense");
  install();
  await clearTarget();
  // No god mode (the plan's header: it rewrites every damage log); `.gm off`: CombatManager.cpp l.68 refuses combat with a game master.
  say([".gm off", ".cheat god off"]);
  await sleep(500);
  await learnKit();
  const previous = (() => { try { return loadState(); } catch { return undefined; } })();
  const s: SetupState = { kind, units: [], ...(previous?.bot ? { bot: previous.bot } : {}) };
  if ((kind === "npc" || kind === "defense") && !s.bot) s.bot = await addBot();
  await applyBuffs(BUFFS);
  const p = position();
  if (kind === "dummy") {
    // Both dummies face Paritypal's facing; he then stands DISTANCE yd ahead of their midpoint, in front of both (S2b's placement).
    const right = { x: Math.sin(p.facing), y: -Math.cos(p.facing) };
    s.units.push({ guid: await spawn(DUMMY_ENTRY), entry: DUMMY_ENTRY, role: "dummy" });
    goXyz({ x: p.x + SIDE * right.x, y: p.y + SIDE * right.y, z: p.z });
    await sleep(2500);
    s.units.push({ guid: await spawn(DUMMY_ENTRY), entry: DUMMY_ENTRY, role: "dummy" });
    const mid = { x: p.x + SIDE / 2 * right.x, y: p.y + SIDE / 2 * right.y };
    goXyz({ x: mid.x + DISTANCE * Math.cos(p.facing), y: mid.y + DISTANCE * Math.sin(p.facing), z: p.z }, { map: p.map, o: (p.facing + Math.PI) % (2 * Math.PI) });
    await sleep(2500);
  } else if (kind === "npc" || kind === "undead") {
    const entry = kind === "npc" ? NPC_ENTRY : UNDEAD_ENTRY;
    s.units.push({ guid: await spawn(entry), entry, role: kind === "npc" ? "npc" : "undead" });
    goXyz(behind(p, NPC_DISTANCE));
    await sleep(2500);
  } else {
    // defense: two NPCs at the bot, the bot attacking both; Paritypal 6 yd aside, out of their threat lists.
    const bot = objects().find((o) => BigInt(`0x${o.guid}`) === guidOf("party1"));
    if (!bot?.at) throw new Error("the bot is not among the objects");
    goXyz({ x: bot.at[0], y: bot.at[1], z: bot.at[2] });
    await sleep(2500);
    for (let i = 0; i < 2; i++) s.units.push({ guid: await spawn(NPC_ENTRY), entry: NPC_ENTRY, role: "npc" });
    goXyz({ x: bot.at[0] + 6 * Math.sin(p.facing), y: bot.at[1] - 6 * Math.cos(p.facing), z: bot.at[2] });
    await sleep(2500);
  }
  storeState(s);
  if (kind !== "defense") await npcTarget(s.units[0]!.guid);
  console.log(JSON.stringify({ kind, state: s, target: lua("return UnitName('target'), UnitLevel('target')"), buffs: readSheetStats().buffs }));
}

/** Reads the packet log since the last read: decoded (kept ones), with the receive time. */
class Capture {
  readonly player: bigint;
  readonly mine: Set<bigint>;
  readonly clock = new ServerClock();
  readonly packets: PalPacket[] = [];
  readonly refusals: { at: number; spell: number; error: string }[] = [];
  readonly damages: { at: number; unit: string; amount: number }[] = [];
  readonly commands: { at: number; text: string }[] = [];
  lastSeq = 0;
  readonly run: number;
  constructor(player: bigint, guids: string[], run: number) {
    this.player = player;
    this.mine = new Set([player, ...guids.map((u) => BigInt(`0x${u}`))]);
    this.run = run;
  }
  watch(guid: string): void { this.mine.add(BigInt(`0x${guid}`)); }
  read(): PalPacket[] {
    const fresh: PalPacket[] = [];
    for (const p of timedPacketsOf(KEPT)) {
      if (p.seq <= this.lastSeq) throw new Error(`packet #${p.seq} after #${this.lastSeq}: the page's log restarted (a reload) during the capture`);
      this.lastSeq = p.seq;
      const kept = decodeDruidKept(p, this.mine);
      if (!kept) continue;
      const d = kept.d as Record<string, unknown>;
      if (p.opcode === "SMSG_SPELL_GO" && d["caster"] === this.player) this.clock.go(p.at, d["time"] as number);
      if (p.opcode === "SMSG_CAST_FAILED") this.refusals.push({ at: p.at, spell: d["spell"] as number, error: `SpellCastResult ${d["result"] as number}` });
      fresh.push({ ...kept, d: jsonable(kept.d), serverAt: 0, run: this.run });
    }
    this.packets.push(...fresh);
    return fresh;
  }
  serverNow(pageNowMs: number): number | undefined { return this.clock.known ? this.clock.serverAt(pageNowMs) : undefined; }
  /** A GM command the comparisons must know of, sent now (its page time stored). */
  command(text: string): void { this.commands.push({ at: pageNow(), text }); say([text]); }
}

/** What the program reads from the page in one call: the time, the mana, the target's health, his auras, each kit spell ready and usable. */
const KIT_LIST = [...PAL_KIT];
const STATE_CODE = `local P = ParitySpells
  local function cd(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  local function use(id) local u = IsUsableSpell(id) return u and cd(id) end
  local h, m = UnitHealth('target'), UnitHealthMax('target')
  return GetTime(), UnitPower('player', 0), (m and m > 0) and h / m * 100 or 100, UnitHealth('player'), UnitHealthMax('player'),
    P.has('player', ${AURA.holyShield}), P.has('player', ${AURA.sacredShield}, true), P.has('player', ${AURA.divinePlea}),
    ${KIT_LIST.map((id) => `use(${id})`).join(", ")}`;

interface Run {
  capture: Capture; segment: PalSegmentKind; turn: number; lastWasSix: boolean;
  /** The page time the last GCD ended (an empty GCD after it frees the 6 again). */
  gcdFreeAt: number;
  nines: number;
  /** Spells refused a moment ago, and until when they are left out (a refused spell otherwise stalls the program, S2b Task 8). */
  blocked: Map<number, number>;
}
const newRun = (capture: Capture, segment: PalSegmentKind): Run => ({ capture, segment, turn: 0, nines: 0, lastWasSix: false, gcdFreeAt: 0, blocked: new Map() });

interface PageState { now: number; mana: number; targetPct: number; health: number; healthMax: number; auras: Set<number>; ready: Map<number, boolean> }
function readPage(): PageState {
  const v = lua(STATE_CODE);
  const auras = new Set<number>();
  if (v[5] === true) auras.add(SPELL.holyShield);
  if (v[6] === true) auras.add(SPELL.sacredShield);
  if (v[7] === true) auras.add(SPELL.divinePlea);
  return {
    now: Number(v[0]) * 1000, mana: Number(v[1]), targetPct: Number(v[2]), health: Number(v[3]), healthMax: Number(v[4]), auras,
    ready: new Map(KIT_LIST.map((id, i) => [id, v[8 + i] === true])),
  };
}

/** Casts one spell and waits for its go (or its refusal). True when it went off. */
async function cast(r: Run, spell: number): Promise<boolean> {
  const c = r.capture;
  const at = pageNow();
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  const record = recordOf(spell);
  const gcd = (record?.cast?.gcd ?? 0) > 0;
  const deadline = Date.now() + 600 + (record?.cast?.castTime ?? 0);
  let went = false;
  while (!went && Date.now() < deadline) {
    went = c.read().some((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === guidText(c.player) && (p.d as { spell: number }).spell === spell);
    if (!went) await sleep(100);
  }
  if (!went) {
    const errors = String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
    if (!c.refusals.some((x) => x.spell === spell && x.at >= at)) c.refusals.push({ at, spell, error: `no SMSG_SPELL_GO and no SMSG_CAST_FAILED; UI errors: ${errors.join("; ") || "none"}` });
    r.blocked.set(spell, Date.now() + 1500);
    return false;
  }
  if (gcd) { waitFor(freeCode(GCD_SPELL), 15_000); r.gcdFreeAt = pageNow(); }
  return true;
}

/** One decision of the program and its cast. Returns the spell that went off, undefined when none did. */
async function stepProgram(r: Run): Promise<number | undefined> {
  r.capture.read();
  const page = readPage();
  const now = Date.now();
  const state: PalState = {
    segment: r.segment, lastWasSix: r.lastWasSix, auras: page.auras, targetPct: page.targetPct, turn: r.turn, nines: r.nines,
    usable: (id) => page.ready.get(id) === true && (r.blocked.get(id) ?? 0) < now,
  };
  const spell = nextPal(state);
  if (spell === undefined) {
    // An empty GCD frees the 6 again (Fable's answer 1).
    if (page.now - r.gcdFreeAt >= 1500) r.lastWasSix = false;
    await sleep(100);
    return undefined;
  }
  if (!await cast(r, spell)) return undefined;
  if (SIX.includes(spell)) r.lastWasSix = true;
  else if ((recordOf(spell)?.cast?.gcd ?? 0) > 0) r.lastWasSix = false;
  if (spell === SPELL.consecration || turnOf(r.segment).includes(spell)) r.nines++;
  if (turnOf(r.segment).includes(spell)) r.turn++;
  return spell;
}

function commits(): PalFixture["commits"] {
  const head = (dir: string) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  return { azerothcore: head(".pb-build"), playerbots: head(".pb-build/modules/mod-playerbots") };
}
const CONFIG_KEYS = {
  mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime", manaRate: "Rate.Mana",
  spellQueue: "SpellQueue.Enabled", spellQueueWindow: "SpellQueue.Window",
} as const;

function loadFixture(name: string, s: SetupState, player: bigint): PalFixture {
  const file = `${OUT}/paritypal-${name}.json`;
  if (existsSync(file)) {
    const f = JSON.parse(readFileSync(file, "utf8")) as PalFixture;
    if (f.player !== guidText(player)) throw new Error(`${file} is ${f.player}'s capture, not ${guidText(player)}'s`);
    for (const u of s.units) if (!f.units.some((x) => x.guid === guidText(BigInt(`0x${u.guid}`)))) f.units.push({ entry: u.entry, guid: guidText(BigInt(`0x${u.guid}`)), role: u.role });
    return f;
  }
  const config = readConfig(CONFIG_KEYS);
  const bot = guidOf("party1");
  return {
    source: `AzerothCore reference server via the reference client (tools/parity-paladin.ts ${name})`, taken: new Date().toISOString(), commits: commits(),
    config: { mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value, manaRate: config.manaRate.value },
    player: guidText(player),
    units: [...s.units.map((u) => ({ entry: u.entry, guid: guidText(BigInt(`0x${u.guid}`)), role: u.role })), ...(bot !== undefined ? [{ entry: 0, guid: guidText(bot), role: "friend" as const }] : [])],
    buffs: [], clock: { offset: 0, jitter: 0 }, clocks: [], segments: [], refusals: [], damages: [], commands: [], packets: [], rows: [], counts: {},
    wanted: { choice: SIZE_CHOICE },
  };
}
/** The fixture written with what the capture holds so far (resumable: a rerun appends a new run). */
function save(name: string, f: PalFixture, c: Capture): void {
  f.packets.push(...c.packets.splice(0));
  for (const x of c.refusals.splice(0)) f.refusals.push({ serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, spell: x.spell, error: x.error });
  for (const x of c.damages.splice(0)) f.damages.push({ at: x.at, serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, run: c.run, unit: x.unit, amount: x.amount });
  for (const x of c.commands.splice(0)) f.commands.push({ at: x.at, serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, run: c.run, text: x.text });
  f.rows.push(...drain());
  stampClocks(f);
  f.counts = countOf(f);
  writeFileSync(`${OUT}/paritypal-${name}.json`, `${JSON.stringify(f)}\n`);
}
const nextRun = (f: PalFixture) => Math.max(-1, ...f.packets.map((p) => p.run)) + 1;
const segmentOf = (kind: PalSegmentKind, run: number, fromAt: number, toAt: number, note?: string): PalSegment => ({ kind, from: 0, to: 0, run, fromAt, toAt, ...(note ? { note } : {}) });

/** The buffs held: missing or ending within 20 s, the whole list again (Buffs' rule), the target selected again after. */
class Keeper {
  held: number[] | undefined;
  readonly list: readonly number[];
  unit: string | undefined;
  constructor(list: readonly number[], unit: string | undefined) { this.list = list; this.unit = unit; }
  up(): number[] {
    const due = new Set(String(lua(`local due = {} for _, want in ipairs({ ${this.list.join(", ")} }) do
      local ok = false
      for i = 1, 40 do local name, _, _, _, _, d, x, _, _, _, id = UnitBuff('player', i) if not name then break end if id == want then ok = true break end end
      if not ok then due[#due + 1] = want end end return table.concat(due, ' ')`)[0] ?? "").split(" ").filter(Boolean).map(Number));
    return this.list.filter((id) => !due.has(id));
  }
  due(): number[] {
    const ids = this.held ?? this.list;
    return String(lua(`local due = {} for _, want in ipairs({ ${ids.join(", ")} }) do
      local ok = false
      for i = 1, 40 do local name, _, _, _, _, d, x, _, _, _, id = UnitBuff('player', i) if not name then break end if id == want then ok = d == 0 or x - GetTime() > 20 break end end
      if not ok then due[#due + 1] = want end end return table.concat(due, ' ')`)[0] ?? "").split(" ").filter(Boolean).map(Number);
  }
  /** True when it re-applied (the target was cleared and selected again). */
  #checked = 0;
  async keep(): Promise<boolean> {
    // At most every 5 s (each check is a page call; the margin is 20 s).
    if (this.held && Date.now() - this.#checked < 5000) return false;
    this.#checked = Date.now();
    const due = this.held ? this.due() : [...this.list];
    if (due.length === 0) return false;
    waitFor(freeCode(GCD_SPELL), 15_000);
    // Only the due buffs: the whole list again would put the other blessings of the same caster (25898, 48934, 48938) over
    // Sanctuary 25899 for a few seconds (the first dummy capture's gaps, tests/parity-paladin-view.ts #buffGaps).
    await applyBuffs(due);
    const up = this.up();
    if (this.held && this.held.some((id) => !up.includes(id))) throw new Error(`after a re-apply the held buffs ${this.held.join(" ")} are not all up: ${up.join(" ")}`);
    this.held ??= up;
    // The NPC again, while the client still knows it (the undead capture's temporary summons go soon after their death).
    if (this.unit && objects().some((o) => o.guid === this.unit)) await npcTarget(this.unit);
    return true;
  }
}

async function probe(): Promise<void> {
  install();
  const s = loadState();
  const player = playerGuid();
  markPackets();
  drain();
  const c = new Capture(player, s.units.map((u) => u.guid), 0);
  await npcTarget(s.units[0]!.guid);
  lua("StartAttack('target')");
  try {
    const swings = () => c.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === guidText(player));
    const until = Date.now() + 20_000;
    while (swings().length < 3 && Date.now() < until) { await sleep(1000); c.read(); }
    const r = newRun(c, "dummy");
    waitFor(freeCode(GCD_SPELL), 15_000);
    await cast(r, SPELL.shieldOfRighteousness);
    await cast(r, SPELL.judgementOfWisdom);
    await sleep(2000);
    c.read();
    const sheet = readSheetStats();
    console.log(JSON.stringify({
      swings: swings().map((p) => p.d),
      logs: c.packets.filter((p) => p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG").map((p) => p.d),
      auras: c.packets.filter((p) => p.opcode.startsWith("SMSG_AURA_UPDATE")).map((p) => p.d),
      threat: c.packets.filter((p) => p.opcode.includes("THREAT")).length,
      updates: c.packets.filter((p) => p.opcode.includes("UPDATE_OBJECT")).length,
      clock: c.clock.known ? { offset: c.clock.offset, jitter: c.clock.jitter } : null, refusals: c.refusals,
      errors: String(lua(DRAIN_ERRORS)[0] ?? ""), sheet,
    }, null, 1));
  } finally {
    lua("StopAttack()");
  }
}

const minutesFlag = (fallback: number) => positive("minutes", fallback);

/** The dummy capture: the program at the dummies with StartAttack, the buffs kept. */
async function dummy(): Promise<void> {
  install();
  const s = loadState();
  if (s.kind !== "dummy") throw new Error(`the setup is ${s.kind}, not dummy`);
  const player = playerGuid();
  const f = loadFixture("dummy", s, player);
  const minutes = minutesFlag(8);
  f.wanted = { ...f.wanted, minutes };
  const keeper = new Keeper(BUFFS, s.units[0]!.guid);
  try {
    await keeper.keep();
    if (f.buffs.length === 0) { f.buffs = keeper.held!; f.sheet = readSheetStats(); }
    await npcTarget(s.units[0]!.guid);
    markPackets();
    drain();
    const c = new Capture(player, s.units.map((u) => u.guid), nextRun(f));
    const r = newRun(c, "dummy");
    lua("StartAttack('target')");
    const from = pageNow();
    const end = Date.now() + minutes * 60_000;
    let casts = 0;
    while (Date.now() < end) {
      if (await keeper.keep()) lua("StartAttack('target')");
      if (await stepProgram(r) !== undefined && ++casts % 40 === 0) { save("dummy", f, c); console.log(JSON.stringify(f.counts)); }
    }
    f.segments.push(segmentOf("dummy", c.run, from, pageNow()));
    lua("StopAttack()");
    await sleep(2000);
    c.read();
    save("dummy", f, c);
    console.log(JSON.stringify(f.counts));
  } finally {
    lua("StopAttack()");
  }
}

/** Paritypal's health brought to `share` of his maximum by `.damage` on himself (CM l.3240–3270: DealDamage, no absorb, no log). */
async function damageTo(c: Capture, share: number, unit?: string): Promise<void> {
  if (unit) {
    await npcTarget(unit);
    const [h, max] = lua("return UnitHealth('target'), UnitHealthMax('target')") as [number, number];
    const amount = Math.round(h - max * share);
    if (amount <= 0) return;
    c.damages.push({ at: pageNow(), unit: guidText(BigInt(`0x${unit}`)), amount });
    say([`.damage ${amount}`]);
    await sleep(600);
    return;
  }
  await selfTarget();
  selfDamage(c, `math.floor(UnitHealth('player') - UnitHealthMax('player') * ${share} + 0.5)`);
  await sleep(600);
  if (lua("return UnitIsDeadOrGhost('player')")[0]) throw new Error("Paritypal died to a .damage");
}
/**
 * `.damage` on himself (the target already himself), its amount read and sent in one page call: an NPC hit landing between a read and a
 * later command made the second ardent capture's `.damage 38224` kill him at 38 205 (6 Dec 2026; `.damage` is DealDamage, no absorb).
 */
function selfDamage(c: Capture, amountLua: string): void {
  const [amount] = lua(`local d = ${amountLua} if d > 0 then SendChatMessage(".damage " .. d, "SAY") end return d`) as [number];
  if (amount <= 0) return;
  c.damages.push({ at: pageNow(), unit: guidText(c.player), amount });
}
/** Paritypal's health set to `health` exactly by `.damage` on himself. */
async function damageToHealth(c: Capture, health: number): Promise<void> {
  await selfTarget();
  selfDamage(c, `UnitHealth('player') - ${health}`);
  await sleep(600);
  if (lua("return UnitIsDeadOrGhost('player')")[0]) throw new Error("Paritypal died to the .damage to low health");
}
/** Full health without a heal: `.modify hp` to his own maximum (cs_modify l.124–144 sets maximum and health; the maximum unchanged). */
async function fullHealth(c: Capture): Promise<void> {
  const [max] = lua("return UnitHealthMax('player')") as [number];
  await selfTarget();
  c.command(`.modify hp ${max}`);
  await sleep(600);
}
/** GM commands on Paritypal himself (the target cleared), each recorded with its time. */
async function selfCommands(c: Capture, texts: string[]): Promise<void> {
  await clearTarget();
  for (const t of texts) { c.command(t); await sleep(200); }
  await sleep(400);
}
/** An aura on Paritypal, a buff or a debuff (ParitySpells.has reads only UnitBuff for the player: Ardent Defender's 66233 is a debuff). */
const auraOn = (id: number): boolean => lua(`for _, q in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, s = q('player', i) if not n then break end if s == ${id} then return true end end end return false`)[0] === true;

/**
 * The NPC brought into melee range: it stands NPC_DISTANCE away and, neutral, does not come by itself. Hand of Reckoning (30 yd) taunts
 * it onto him (EffectTaunt SE l.3512–3540: its 67485 too, as the NPC's victim is not he), then up to 8 s for Shield of Righteousness to be
 * in range. A capture's own segment then logs the taunt as any other cast.
 */
async function pullIn(r: Run): Promise<void> {
  const inRange = () => lua(`return IsSpellInRange((GetSpellInfo(${SPELL.shieldOfRighteousness})), 'target') == 1`)[0] === true;
  if (inRange()) return;
  waitFor(freeCode(GCD_SPELL), 15_000);
  if (!await cast(r, SPELL.handOfReckoning)) throw new Error("Hand of Reckoning did not pull the NPC");
  const until = Date.now() + 8000;
  while (!inRange() && Date.now() < until) { r.capture.read(); await sleep(200); }
  if (!inRange()) throw new Error("the NPC did not come into melee range within 8 s of Hand of Reckoning");
}

async function npc(): Promise<void> {
  install();
  const s = loadState();
  if (s.kind !== "npc") throw new Error(`the setup is ${s.kind}, not npc`);
  const segment = flag("segment");
  if (segment !== "tank" && segment !== "attune" && segment !== "ardent" && segment !== "threat") throw new Error("usage: node tools/parity-paladin.ts npc --segment tank|attune|ardent|threat [--minutes n]");
  const minutes = minutesFlag(segment === "tank" ? 5 : 3);
  const player = playerGuid();
  const f = loadFixture("npc", s, player);
  f.wanted = { ...f.wanted, minutes };
  const unit = s.units[0]!.guid;
  const keeper = new Keeper(segment === "threat" ? THREAT_BUFFS : BUFFS, unit);
  const health = () => lua("return UnitHealth('player'), UnitHealthMax('player')") as [number, number];
  const check = () => { if (health()[0] <= 0) throw new Error("Paritypal died"); };
  try {
    await keeper.keep();
    if (f.buffs.length === 0) { f.buffs = keeper.held!; f.sheet = readSheetStats(); }
    await npcTarget(unit);
    markPackets();
    drain();
    const c = new Capture(player, [...s.units.map((u) => u.guid), ...(guidOf("party1") !== undefined ? [guidOf("party1")!.toString(16)] : [])], nextRun(f));
    const r = newRun(c, segment);
    const keep = async () => { if (await keeper.keep()) lua("StartAttack('target')"); };
    if (segment !== "threat") await pullIn(r);
    const from = pageNow();
    const end = Date.now() + minutes * 60_000;
    let casts = 0;
    if (segment === "tank") {
      // Blocks with and without Holy Shield: Holy Shield is left down every other minute.
      lua("StartAttack('target')");
      while (Date.now() < end) {
        await keep();
        const odd = Math.floor((end - Date.now()) / 60_000) % 2 === 1;
        r.blocked.set(SPELL.holyShield, odd ? Date.now() + 1000 : 0);
        if (await stepProgram(r) !== undefined && ++casts % 40 === 0) { save("npc", f, c); console.log(JSON.stringify(f.counts)); }
        if (health()[1] > 0 && health()[0] < health()[1] * 0.4) await fullHealth(c);
        check();
      }
    } else if (segment === "attune") {
      // The bot heals Paritypal with its own strategies (Spiritual Attunement: a heal by another unit, PAL l.1410–1425); .damage to 60 % every 20 s.
      await whisper(s.bot!, ["co -passive"]);
      lua("StartAttack('target')");
      let nextHurt = 0;
      while (Date.now() < end) {
        if (Date.now() >= nextHurt) { await damageTo(c, 0.6); await npcTarget(unit); lua("StartAttack('target')"); nextHurt = Date.now() + 20_000; }
        await keep();
        if (await stepProgram(r) !== undefined && ++casts % 40 === 0) { save("npc", f, c); console.log(JSON.stringify(f.counts)); }
        check();
      }
      await whisper(s.bot!, ["co +passive"]);
    } else if (segment === "ardent") {
      // The buffs kept without StartAttack (he stands still in phase 1): the third ardent capture kept none, and Horn of Winter (2 min)
      // ran out in its eighth minute (6 Dec 2026).
      await ardent(c, r, unit, health, async () => { await keeper.keep(); }, () => save("npc", f, c));
    } else {
      // threat: the seal off, Holy Shield off, no white swings, Holy Vengeance faded; one spell each 2.5 s.
      lua("StopAttack()");
      await selfCommands(c, [`.unaura ${SPELL.sealOfVengeance}`, `.unaura ${SPELL.holyShield}`]);
      await npcTarget(unit);
      const faded = Date.now() + 60_000;
      while (Date.now() < faded && lua(`return ParitySpells.has('target', ${AURA.holyVengeance}, true)`)[0] === true) { c.read(); await sleep(1000); }
      await sleep(1500);
      while (Date.now() < end) {
        await keeper.keep();
        const t0 = Date.now();
        const spell = await stepProgram(r);
        if (spell !== undefined && ++casts % 10 === 0) { save("npc", f, c); console.log(JSON.stringify(f.counts)); }
        if (health()[0] < health()[1] * 0.4) await fullHealth(c);
        check();
        await sleep(Math.max(0, 2500 - (Date.now() - t0)));
      }
    }
    f.segments.push(segmentOf(segment, c.run, from, pageNow()));
    lua("StopAttack()");
    await sleep(1500);
    c.read();
    save("npc", f, c);
    console.log(JSON.stringify(f.counts));
  } finally {
    lua("StopAttack()");
  }
}

/**
 * The ardent segment (the bot passive):
 * 1. `.damage` to 30 %; he stands without attacking (his Judgement of Light heals would lift him) while the NPC's hits land below
 *    35 % (Ardent Defender's 20 %) for 45 s, `.damage` again whenever above 33 % or below 8 %; three rounds, then full health. (The
 *    first version waited for 12 %: the NPC's hits, mostly blocked to 0, never brought him there.)
 * 2. the cheat death: health to 150 without attacking, the next NPC hit that lands is lethal: 66235, with Divine Plea held, then
 *    `.unaura 66233`; again without Divine Plea (`.unaura 54428`); each twice. The tool never lets an NPC hit land at low health while
 *    66233 is held;
 * 3. Lay on Hands on himself with and without Divine Plea, each after `.cooldown 48788` and `.unaura 25771`.
 */
/**
 * What refuses Lay on Hands on himself: spell_pal_lay_on_hands::CheckCast (PAL l.1080–1086) returns SPELL_FAILED_TARGET_AURASTATE (111)
 * while Forbearance or either marker is held, and HandleScript (l.1096–1105) puts all three on him (the third ardent capture's second
 * Lay on Hands, 6 Dec 2026, was refused after only Forbearance went).
 */
const LAY_ON_HANDS_BLOCKERS = [AURA.forbearance, AURA.avengingWrathMarker, AURA.immuneShieldMarker];

async function ardent(c: Capture, r: Run, unit: string, health: () => [number, number], keep: () => Promise<void>, saveNow: () => void): Promise<void> {
  // Sacred Shield's absorb off: Ardent Defender alone on the NPC's hits.
  await selfCommands(c, [`.unaura ${AURA.sacredShield}`, `.unaura ${AURA.sacredShieldAbsorb}`, `.unaura ${AURA.ardentDefender}`]);
  await npcTarget(unit);
  lua("StartAttack('target')");
  const npcHits = () => c.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === guidText(BigInt(`0x${unit}`))).length;
  // 1. hits below 35 %.
  lua("StopAttack()");
  for (let round = 0; round < 3; round++) {
    const until = Date.now() + 45_000;
    while (Date.now() < until) {
      await keep();
      const [h, max] = health();
      if (h > max * 0.33 || h < max * 0.08) { await damageTo(c, 0.3); await npcTarget(unit); }
      c.read();
      await sleep(250);
    }
    await fullHealth(c);
    await npcTarget(unit);
    saveNow();
  }
  void r;
  // 2. the cheat death, with Divine Plea held, then without.
  for (const plea of [true, true, false, false]) {
    await keep();
    if (auraOn(AURA.ardentDefender)) await selfCommands(c, [`.unaura ${AURA.ardentDefender}`]);
    if (plea && !auraOn(AURA.divinePlea)) {
      await selfCommands(c, [`.cooldown ${SPELL.divinePlea}`]);
      await npcTarget(unit);
      waitFor(freeCode(GCD_SPELL), 15_000);
      if (!await cast(r, SPELL.divinePlea)) throw new Error("Divine Plea did not go off");
    }
    if (!plea && auraOn(AURA.divinePlea)) await selfCommands(c, [`.unaura ${AURA.divinePlea}`]);
    await fullHealth(c);
    lua("StopAttack()");
    await damageToHealth(c, 150);
    await npcTarget(unit);
    const before = npcHits();
    const until = Date.now() + 30_000;
    // Wait for the NPC's next landed hit: Ardent Defender's 66233 appears (the cheat death).
    while (!auraOn(AURA.ardentDefender) && Date.now() < until) { c.read(); await sleep(100); }
    if (!auraOn(AURA.ardentDefender)) console.log(`no cheat death within 30 s (${npcHits() - before} NPC swings)`);
    saveNow();
    lua("StopAttack()");
    await fullHealth(c);
    await selfCommands(c, [`.unaura ${AURA.ardentDefender}`]);
    await npcTarget(unit);
    lua("StartAttack('target')");
    await sleep(1000);
  }
  // 3. Lay on Hands with and without Divine Plea.
  for (const plea of [true, false]) {
    await keep();
    await selfCommands(c, [`.cooldown ${SPELL.layOnHands}`, ...LAY_ON_HANDS_BLOCKERS.map((id) => `.unaura ${id}`), ...(plea ? [`.cooldown ${SPELL.divinePlea}`] : [`.unaura ${AURA.divinePlea}`])]);
    await damageTo(c, 0.5);
    await npcTarget(unit);
    waitFor(freeCode(GCD_SPELL), 15_000);
    if (plea && !auraOn(AURA.divinePlea) && !await cast(r, SPELL.divinePlea)) throw new Error("Divine Plea did not go off");
    // A cast the tool missed once (6 Dec 2026: the go not seen, the cooldown started): up to three tries, Forbearance refuses a second heal.
    let went = false;
    for (let k = 0; k < 3 && !went; k++) { went = await cast(r, SPELL.layOnHands); if (!went) await sleep(1000); }
    if (!went) console.log(`Lay on Hands did not go off (Divine Plea ${plea}): ${JSON.stringify(c.refusals.filter((x) => x.spell === SPELL.layOnHands))}`);
    await sleep(1500);
    await selfCommands(c, LAY_ON_HANDS_BLOCKERS.map((id) => `.unaura ${id}`));
    await npcTarget(unit);
    await fullHealth(c);
  }
  await keep();
}

async function undead(): Promise<void> {
  install();
  const s = loadState();
  if (s.kind !== "undead") throw new Error(`the setup is ${s.kind}, not undead`);
  const player = playerGuid();
  const minutes = minutesFlag(4);
  const f = loadFixture("undead", s, player);
  f.wanted = { ...f.wanted, minutes };
  let unit = s.units.at(-1)!.guid;
  const keeper = new Keeper(BUFFS, unit);
  try {
    await keeper.keep();
    if (f.buffs.length === 0) { f.buffs = keeper.held!; f.sheet = readSheetStats(); }
    await npcTarget(unit);
    // Where the setup left him (NPC_DISTANCE behind the spawn spot, facing it): every new NPC comes at that spot and he goes back
    // there, so that he stands where the setup's targeting worked and does not wander over unknown ground.
    const home = position();
    const spawnSpot = { ...behind(home, -NPC_DISTANCE), facing: home.facing };
    markPackets();
    drain();
    const c = new Capture(player, s.units.map((u) => u.guid), nextRun(f));
    const r = newRun(c, "undead");
    const from = pageNow();
    const end = Date.now() + minutes * 60_000;
    let casts = 0, hurt = false;
    lua("StartAttack('target')");
    while (Date.now() < end) {
      const [h, max] = lua(`return UnitHealth('target'), UnitHealthMax('target'), UnitIsDead('target')`) as [number, number, boolean];
      // Not selected (fullHealth's `.modify hp` selects Paritypal himself): the same NPC again while the client still knows it
      // (the temporary summon's corpse goes soon after its death, and then a new one comes).
      const selected = guidOf("target") === BigInt(`0x${unit}`);
      if (!selected && objects().some((o) => o.guid === unit)) {
        try { await npcTarget(unit); lua("StartAttack('target')"); continue; } catch { /* dead and gone meanwhile: a new one */ }
      }
      if (!selected || h <= 0) {
        // Dead: another one at the setup's spawn spot, he back at home (it walks to him).
        lua("StopAttack()");
        save("undead", f, c);
        goXyz(spawnSpot, { map: home.map, o: home.facing });
        await sleep(2000);
        const guid = await spawn(UNDEAD_ENTRY);
        s.units.push({ guid, entry: UNDEAD_ENTRY, role: "undead" });
        storeState(s);
        c.watch(guid);
        f.units.push({ entry: UNDEAD_ENTRY, guid: guidText(BigInt(`0x${guid}`)), role: "undead" });
        goXyz(home, { map: home.map, o: home.facing });
        await sleep(2000);
        unit = guid;
        keeper.unit = guid;
        await npcTarget(unit);
        lua("StartAttack('target')");
        hurt = false;
        continue;
      }
      // Hammer of Wrath: the NPC to 15 % by `.damage` once its health is below 60 % (CM l.3240–3270 on the selected creature).
      if (!hurt && h < max * 0.6) { await damageTo(c, 0.15, unit); hurt = true; lua("StartAttack('target')"); }
      if (await keeper.keep()) lua("StartAttack('target')");
      if (await stepProgram(r) !== undefined && ++casts % 30 === 0) { save("undead", f, c); console.log(JSON.stringify(f.counts)); }
      const [ph, pmax] = lua("return UnitHealth('player'), UnitHealthMax('player')") as [number, number];
      if (ph < pmax * 0.4) { await fullHealth(c); await npcTarget(unit); lua("StartAttack('target')"); }
      if (ph <= 0) throw new Error("Paritypal died");
    }
    f.segments.push(segmentOf("undead", c.run, from, pageNow()));
    lua("StopAttack()");
    await sleep(1500);
    c.read();
    save("undead", f, c);
    console.log(JSON.stringify(f.counts));
  } finally {
    lua("StopAttack()");
  }
}

/** Lua: the NPC's victim's GUID (UnitGUID of its target token), through the unit token TargetNearestEnemy gave. */
const victimOf = (): string | undefined => { const g = lua("return UnitGUID('targettarget')")[0]; return typeof g === "string" ? g : undefined; };

/**
 * The defense capture. Each round: the NPCs on the bot (the bot attacks each, PB "attack": the master's target); Righteous Defense at
 * the bot; 1.5 s later Hand of Reckoning at an NPC on Paritypal (no 67485 expected, SE l.3524–3526); `.combatstop` on Paritypal; 8 s
 * later Hand of Reckoning at an NPC on the bot (67485 expected); `.combatstop` again.
 */
async function defense(): Promise<void> {
  install();
  const s = loadState();
  if (s.kind !== "defense" || !s.bot) throw new Error(`the setup is ${s.kind}${s.bot ? "" : " without a bot"}, not defense`);
  const rounds = positive("rounds", 8);
  const player = playerGuid();
  const f = loadFixture("defense", s, player);
  f.wanted = { ...f.wanted, rounds };
  const bot = guidOf("party1")!;
  const keeper = new Keeper(BUFFS, undefined);
  const combatStop = async (c: Capture) => { lua("StopAttack()"); await clearTarget(); c.command(".combatstop"); await sleep(800); };
  const onBot = async (guid: string) => { await npcTarget(guid); return victimOf() !== undefined && BigInt(victimOf()!) === bot; };
  try {
    await keeper.keep();
    if (f.buffs.length === 0) { f.buffs = keeper.held!; f.sheet = readSheetStats(); }
    markPackets();
    drain();
    const c = new Capture(player, [...s.units.map((u) => u.guid), bot.toString(16)], nextRun(f));
    const r = newRun(c, "defense");
    await whisper(s.bot, ["co -passive"]);
    const from = pageNow();
    for (let round = 0; round < rounds; round++) {
      // The NPCs on the bot.
      for (const u of s.units) {
        if (await onBot(u.guid)) continue;
        await whisper(s.bot, ["attack"]);
        await sleep(2500);
      }
      for (const u of s.units) if (!await onBot(u.guid)) throw new Error(`the NPC 0x${u.guid} is not on the bot`);
      await keeper.keep();
      // Righteous Defense at the bot.
      await botTarget();
      if (!await cast(r, SPELL.righteousDefense)) throw new Error("Righteous Defense did not go off");
      await sleep(1500);
      // Hand of Reckoning at an NPC now on Paritypal.
      const mine = s.units[round % 2]!.guid;
      await npcTarget(mine);
      const victimNow = victimOf();
      c.commands.push({ at: pageNow(), text: `victim before Hand of Reckoning: ${victimNow ?? "none"}` });
      await cast(r, SPELL.handOfReckoning);
      await sleep(3000);
      await combatStop(c);
      await sleep(8000);
      c.read();
      // Hand of Reckoning at an NPC on the bot.
      const other = s.units[(round + 1) % 2]!.guid;
      if (await onBot(other)) {
        c.commands.push({ at: pageNow(), text: `victim before Hand of Reckoning: ${guidText(bot)}` });
        await cast(r, SPELL.handOfReckoning);
        await sleep(3000);
      }
      await combatStop(c);
      await sleep(2000);
      save("defense", f, c);
      console.log(round + 1, "of", rounds, JSON.stringify(f.counts));
    }
    f.segments.push(segmentOf("defense", c.run, from, pageNow()));
    await whisper(s.bot, ["co +passive"]);
    c.read();
    save("defense", f, c);
  } finally {
    lua("StopAttack()");
  }
}

async function done(): Promise<void> {
  const s = loadState();
  lua("StopAttack()");
  for (const u of s.units) {
    if (!objects().some((o) => o.guid === u.guid)) continue;
    try { await target(u.guid); } catch { continue; }
    say([".npc delete"]);
    await sleep(500);
  }
  if (s.bot && flag("bot") !== "keep") { await clearTarget(); say([`.playerbots bot remove ${s.bot}`]); await sleep(2000); }
  await clearTarget();
  say([".cheat god off"]);
  storeState({ kind: "none", units: [], ...(s.bot && flag("bot") === "keep" ? { bot: s.bot } : {}) });
}

async function config(): Promise<void> {
  console.log(JSON.stringify(readConfig(CONFIG_KEYS), null, 1));
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
function positive(name: string, fallback: number): number {
  const value = Number(flag(name) ?? fallback);
  if (!Number.isFinite(value) || value <= 0) throw new Error(`--${name} ${flag(name)} is not a positive number`);
  return value;
}

if (import.meta.main) {
  const [command, arg] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup: () => setup(arg), probe, config, dummy, npc, undead, defense, done };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-paladin.ts setup|probe|config|dummy|npc|undead|defense|done");
  mkdirSync(OUT, { recursive: true });
  await run();
}
