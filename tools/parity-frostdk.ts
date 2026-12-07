// Stage S12b (docs/superpowers/plans/2026-12-07-frost-dk-s12b.md): Parityfdk, Kalexand's race, premade and gear on the AzerothCore
// reference server, at Heroic Training Dummies 31146 (rotation, foreign) and the Unkillable Test Dummy 32854 (execute). The pure parts
// first; the live parts below them (Task 5). The reference server is shared: setup takes tools/parity-lock.ts's lock, restore releases it.
//   node tools/parity-frostdk.ts setup                    the lock, the snapshot, the kit learned, the buffs, the config read
//   node tools/parity-frostdk.ts runeforge                Razorice on the main hand, Fallen Crusader on the off hand (once; kept, Q1)
//   node tools/parity-frostdk.ts units rotation|foreign|execute   the segment's units spawned and placed, recorded
//   node tools/parity-frostdk.ts capture rotation|foreign|execute [--minutes n] [--more n]   one segment, written as it ends
//   node tools/parity-frostdk.ts restore                  the units, the buffs, the learned spells, the spot; the lock released
// One browser tab, in the world as Parityfdk (GM level 3), with the preview servers gateway (--test-login --agent) and web. Everything
// goes through `node tools/agent.ts` (tools/parity-drive.ts); this tool reads no configuration or credentials (`config` greps single
// keys of the worldserver's config, never the file; the database only by select inside its container).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import {
  Capture, DUMMY_ENTRY, KEPT, NPC_ENTRY, SIZE_CHOICE, decodeKept, goXyz, guidText, objects, position, runeCostOf, spawn, stampClocks,
  type DkFixture,
} from "./parity-dk.ts";
import { agent, Buffs, freeCode, guidOf, lua, markPackets, playerGuid, readConfig, say, sleep, waitFor } from "./parity-drive.ts";
import { releaseLock, takeLock, lockHolder } from "./parity-lock.ts";
import { newSnapshot, recordChange, undoList, type Change, type Now, type Snapshot } from "./parity-priest.ts";
import { decodeClearCooldown, decodePlayerValues, decodeUpdateValues, parseRows } from "./parity-spells-decode.ts";
import { collectorFor, DRAIN, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

// ------------------------------------------------------------------ the pure parts (Task 4)

export const FDK = {
  obliterate: 51425, icyTouch: 49909, plagueStrike: 49921, bloodStrike: 49930, frostStrike: 55268, howlingBlast: 51411,
  pestilence: 50842, unbreakableArmor: 51271,
} as const;
/** Threat of Thassarian's off-hand strikes at Parityfdk's ranks (spellWithRank; Plague Strike's 66216 at every rank, deathknight.ts l.330–339). */
export const FDK_OH = { obliterate: 66974, frostStrike: 66962, bloodStrike: 66979, plagueStrike: 66216 } as const;
export const FDK_AURA = {
  frostFever: 55095, bloodPlague: 55078, killingMachine: 51124, freezingFog: 59052, frostVulnerability: 51714, unholyStrength: 53365,
  unbreakableArmor: 51271, advantage: 70657, dbwStrength: 71484, dbwCrit: 71491, dbwHaste: 71492,
} as const;
/** Procs that log a damage or a heal: Razorice 50401, Necrosis 51460, Blood-Caked Strike 50463, Improved Blood Presence 50475. */
export const FDK_PROC = { razorice: 50401, necrosis: 51460, bloodCaked: 50463, bloodPresenceHeal: 50475 } as const;
/**
 * Every Howling Blast rank Rime resets (spell_dk_rime DK l.2726–2756: from 49184 along GetNextRankSpell). The plan's list held 51408,
 * which is no rank of the chain: the capture's SMSG_CLEAR_COOLDOWNs name 49184, 51409, 51410, 51411 at each Rime, as the engine's
 * chainOf(49184) does (S12b).
 */
export const HB_RANKS = [49184, 51409, 51410, 51411] as const;
export const DUMMY = DUMMY_ENTRY, EXECUTE_NPC = NPC_ENTRY;
/** Glyph of Frost Strike 58647: Frost Strike costs 32 (40 less 8). */
export const FROST_STRIKE_COST = 32;
/** The kit the capture casts (specs.ts KITS `deathknight:melee` less Blood Tap, Empower Rune Weapon, Mind Freeze, Death and Decay: plan point 4). */
export const FDK_KIT: readonly number[] = Object.values(FDK);
/** The runeforges (Task 6): Rune of Razorice 53343 (enchant 3370), Rune of the Fallen Crusader 53344 (enchant 3368). */
export const RUNEFORGE = { razorice: { spell: 53343, enchant: 3370, slot: 16 }, fallenCrusader: { spell: 53344, enchant: 3368, slot: 17 } } as const;

export const KEPT_FDK: readonly string[] = [...KEPT, "SMSG_CLEAR_COOLDOWN", "SMSG_UPDATE_OBJECT", "SMSG_COMPRESSED_UPDATE_OBJECT"];

export type FdkSegmentKind = "rotation" | "foreign" | "execute";
export interface FdkState {
  segment: FdkSegmentKind; targetFever: boolean; targetPlague: boolean; focusFever: boolean; focusPlague: boolean;
  killingMachine: boolean; freezingFog: boolean; runic: number;
  runes: { blood: number; frost: number; unholy: number; death: number };
  /** The kit spells off cooldown (GCD excluded). */
  ready: ReadonlySet<number>;
}
/** A frost and an unholy rune, each one standing in for by a death rune (Spell::CheckRuneCost S l.5636–5658). */
const frostUnholy = (r: FdkState["runes"]) => {
  const f = Math.min(1, r.frost), u = Math.min(1, r.unholy);
  return r.death >= 2 - f - u;
};

/** The program's next spell (the plan's "The program"), or null to wait 100 ms. Pure. */
export function nextFdk(s: FdkState): number | null {
  const own = s.segment !== "foreign";
  if (own && s.freezingFog && s.ready.has(FDK.howlingBlast)) return FDK.howlingBlast;
  if (own && !s.targetFever && (s.runes.frost > 0 || s.runes.death > 0)) return FDK.icyTouch;
  if (own && !s.targetPlague && (s.runes.unholy > 0 || s.runes.death > 0)) return FDK.plagueStrike;
  if (s.segment === "rotation" && (!s.focusFever || !s.focusPlague) && s.ready.has(FDK.pestilence) && (s.runes.blood > 0 || s.runes.death > 0)) return FDK.pestilence;
  if (own && s.ready.has(FDK.unbreakableArmor) && (s.runes.frost > 0 || s.runes.death > 0)) return FDK.unbreakableArmor;
  if (s.killingMachine && s.runic >= FROST_STRIKE_COST) return FDK.frostStrike;
  if (own && s.killingMachine && s.ready.has(FDK.howlingBlast) && frostUnholy(s.runes)) return FDK.howlingBlast;
  if (frostUnholy(s.runes)) return FDK.obliterate;
  if (own && s.runes.blood >= 2) return FDK.bloodStrike;
  if (s.runic >= 80 || (!own && s.runic >= FROST_STRIKE_COST)) return FDK.frostStrike;
  return null;
}

/** The execute segment's phase by the NPC's health percent: above (no Merciless Combat), the switch to below at 35.5 %, below. */
export function phaseAt(pct: number): "above" | "switch" | "below" {
  if (pct > 35.5) return "above";
  if (pct > 35) return "switch";
  return "below";
}

// ------------------------------------------------------------------ the decoder and the restore list (Task 5)

/** One logged packet decoded for S12b: S2b's kinds, SMSG_CLEAR_COOLDOWN (the player's), the update objects (the player's values, a unit's health). */
export function decodeFdkKept(p: { seq: number; at: number; opcode: string; hex: string }, mine: ReadonlySet<bigint>, player: bigint): { seq: number; at: number; opcode: string; d: unknown } | undefined {
  if (p.opcode === "SMSG_CLEAR_COOLDOWN") {
    const d = decodeClearCooldown(p.hex);
    return d.unit === player ? { seq: p.seq, at: p.at, opcode: p.opcode, d } : undefined;
  }
  if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
    const compressed = p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT";
    const values = decodePlayerValues(p.hex, compressed, player);
    const units = decodeUpdateValues(p.hex, compressed, mine).units;
    if (!values && units.length === 0) return undefined;
    return { seq: p.seq, at: p.at, opcode: p.opcode, d: { player: values ?? null, units } };
  }
  return decodeKept(p, mine);
}

/** The restore commands for S12b's snapshot: S7b's undoList (no bots, no group: those parts are empty). */
export const fdkUndo = (s: Snapshot, now: Now): string[] => undoList(s, now);

// ------------------------------------------------------------------ the fixture

export interface FdkSegment { kind: FdkSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; phase?: "above" | "below" }
export type FdkRole = "A" | "B" | "C" | "D" | "N";
/** S2b's DkFixture with `segments` empty and the frost parts beside it, so that DkView reads it unchanged. */
export interface FdkFixture extends DkFixture {
  fdkSegments: FdkSegment[];
  positions: Record<string, [number, number, number]>;
  roles: Record<string, FdkRole>;
  enchants: { mainHand: number; offHand: number };
  /** Each `.damage N pct`: its page time, its server time (stamped), the percent and the unit (0x GUID). */
  damages: { at: number; serverAt: number; pct: number; unit: string }[];
  /**
   * A unit's maximum health as read live (UnitHealthMax, the server's UNIT_FIELD_MAXHEALTH), for a unit whose maximum no update in the
   * capture carries (values blocks hold only changed fields, Object.cpp l.510; the units were spawned before the capture started). S12b:
   * N 32854, read before the execute segment (7 Dec 2026); the first `.damage 61 pct` log (CountPctFromMaxHealth) checks it.
   */
  maxHealth?: Record<string, number>;
  /** Each `.aura 55095` on D (the foreign segment): page time, server time. */
  foreignAuras: { at: number; serverAt: number; unit: string }[];
  /** The player's spot per segment (x, y, z, facing). */
  spots: Record<string, [number, number, number, number]>;
}

// ------------------------------------------------------------------ the live parts (Task 5)

const STATE_DIR = join(tmpdir(), "wotlk-reference");
/** The snapshot of what the session changes, written before the first change, never in the repository [S7b Q3, condition 1]. */
export const FDK_SNAPSHOT_PATH = join(STATE_DIR, "parityfdk-before.json");
/** The session's units and spots, on disk so that the separate commands share them. */
const SESSION_PATH = join(STATE_DIR, "parityfdk-session.json");
const OUT = "tests/fixtures/spells/parityfdk.json";
const PLAYER_GUID_LOW = 109;
/** The spell whose cooldown shows the client's GCD: Frost Strike (no cooldown of its own). */
const GCD_SPELL = FDK.frostStrike;
const BUFF_LIST: readonly number[] = [...specOf("deathknight", "melee").self, ...RAID_BUFFS];
/** The passive auras the server shows on him besides the buffs (S12a1's sheet fixture): Heroic Presence 6562, Improved Icy Talons 55610,
 *  Improved Blood Presence's 63611, 51915. */
const SHEET_AURAS: readonly number[] = [6562, 55610, 63611, 51915];
/** Distances (yd): S2b's 3 in front and 2.5 to the side; C 14 behind A (outside Howling Blast's 10 + combat reach); D 30 away. */
const DISTANCE = 3, SIDE = 2.5, C_BEHIND = 14, FOREIGN_AWAY = 30, EXECUTE_AWAY = 30;
/** The worldserver's values the engine assumes, each read by its key only (never the file). */
const CONFIG_KEYS = { runicIncome: "Rate.RunicPower.Income", runicLoss: "Rate.RunicPower.Loss", mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime" } as const;
/** A rune's estimated ready time is waited past by this much (S2b's MARGIN): the tracker estimates, the server decides. */
const MARGIN = 60;

interface SnapshotFile extends Snapshot { selects: string; enchantsBefore?: string; enchantsAfter?: string }
interface Session { units: Partial<Record<FdkRole, string>>; spots: Record<string, [number, number, number, number]>; base?: [number, number, number, number, number] }

const readSnapshot = (): SnapshotFile | undefined => (existsSync(FDK_SNAPSHOT_PATH) ? JSON.parse(readFileSync(FDK_SNAPSHOT_PATH, "utf8")) as SnapshotFile : undefined);
function writeSnapshot(s: SnapshotFile): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(FDK_SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${FDK_SNAPSHOT_PATH}: run setup first`);
  writeSnapshot({ ...s, ...recordChange(s, change) });
}
/** A spawned unit's GUID written into its recorded entry (the first of that entry still without one). */
function recordUnitGuid(entry: number, guid: string): void {
  const s = readSnapshot()!;
  const open = s.changes.find((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.entry === entry && c.guid === undefined);
  if (open) open.guid = guid; else s.changes.push({ kind: "unit", entry, guid });
  writeSnapshot(s);
}
const readSession = (): Session => (existsSync(SESSION_PATH) ? JSON.parse(readFileSync(SESSION_PATH, "utf8")) as Session : { units: {}, spots: {} });
function writeSession(s: Session): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SESSION_PATH, `${JSON.stringify(s, null, 1)}\n`); }
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();
function needLock(): void {
  const held = lockHolder();
  if (!held || !sameDir(held.worktree, process.cwd())) throw new Error(`the lock is not this worktree's (${held ? `${held.worktree}, ${held.task}` : "free"}): run setup first`);
}

/** A select inside the database container (its own root variable; never printed). Rows of tab-separated columns. */
function select(sql: string): string[][] {
  const out = execFileSync("docker", ["exec", "wotlk-browser-ac-database", "sh", "-c", `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N -B -e ${JSON.stringify(sql)} 2>/dev/null`], { encoding: "utf8" });
  return out.split("\n").filter(Boolean).map((l) => l.split("\t"));
}
/** Parityfdk's weapons and their permanent enchants (Task 0 Step 3's select): "slot:item:perm" per weapon slot. */
const weaponSelect = (): string => select(`SELECT ci.slot, ii.itemEntry, SUBSTRING_INDEX(ii.enchantments, ' ', 1) FROM acore_characters.character_inventory ci JOIN acore_characters.item_instance ii ON ii.guid = ci.item WHERE ci.guid = ${PLAYER_GUID_LOW} AND ci.bag = 0 AND ci.slot IN (15, 16) ORDER BY ci.slot`).map((r) => r.join(":")).join(" ");
/**
 * Parityfdk's known spells (character_spell with a spec), sorted: what a restore must leave as found. A row counts when its spell is
 * known in some spec: `.unlearn` of a talent's higher rank (Howling Blast 51411, Frost Strike 55268) keeps the row with specMask 0
 * (Player::removeSpell P l.3550–3562: PLAYERSPELL_CHANGED, not REMOVED, for a spell with a talent cost), as S7's priest saw.
 */
const spellSelect = (): string => select(`SELECT spell FROM acore_characters.character_spell WHERE guid = ${PLAYER_GUID_LOW} AND specMask <> 0 ORDER BY spell`).map((r) => r[0]).join(" ");

const install = () => lua(collectorFor(GCD_SPELL));
const auraIds = (): number[] => String(lua("local out = {} for _, f in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = f('player', i) if not n then break end out[#out + 1] = id end end return table.concat(out, ' ')")[0] ?? "").split(" ").filter(Boolean).map(Number);
const isKnown = (id: number): boolean => { const v = lua(`return IsSpellKnown(${id})`)[0]; return v === 1 || v === true; };
const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
const drain = () => parseRows(String(lua(DRAIN)[0] ?? ""));
async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
async function selfSay(commands: readonly string[]): Promise<void> {
  await clearTarget();
  for (const text of commands) { say([text]); await sleep(500); }
}
/** The worn weapons' enchant ids from their links (GetInventoryItemLink: item:id:enchant:…). */
function wornEnchants(): [number, number] {
  const v = lua("return GetInventoryItemLink('player', 16), GetInventoryItemLink('player', 17)");
  const e = (link: unknown) => Number(/item:\d+:(\d+)/.exec(String(link ?? ""))?.[1] ?? NaN);
  return [e(v[0]), e(v[1])];
}

async function setup(): Promise<void> {
  // 1. The lock (never taken over), then the snapshot on disk before the first change [S7b Q3].
  takeLock("S12b capture");
  install();
  const player = playerGuid();
  if (player !== BigInt(PLAYER_GUID_LOW)) throw new Error(`in the world as ${guidText(player)}, not Parityfdk (guid ${PLAYER_GUID_LOW})`);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${FDK_SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    snap = {
      ...newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: auraIds(), kit: FDK_KIT.filter(isKnown), group: [], bots: [] }),
      selects: spellSelect(), enchantsBefore: weaponSelect(),
    };
    writeSnapshot(snap);
  }
  // 2. Nothing selected, no GM mode, no god mode (it rewrites every damage log on the player).
  await selfSay([".cheat god off", ".gm off"]);
  // 3. Each kit spell he does not know, recorded and then `.learn`ed.
  const unknown = FDK_KIT.filter((id) => !isKnown(id));
  for (const id of unknown) record({ kind: "learn", spell: id });
  if (unknown.length > 0) { await selfSay(unknown.map((id) => `.learn ${id}`)); await sleep(1500); }
  const gaps = kitGaps(String(lua(kitCheckFor([...FDK_KIT]))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
  // 4. The buffs (the auras restore removes are those not in the snapshot).
  await selfSay(BUFF_LIST.map((id) => `.aura ${id}`));
  await sleep(1000);
  const config = readConfig(CONFIG_KEYS);
  console.log(JSON.stringify({ lock: lockHolder(), snapshot: FDK_SNAPSHOT_PATH, learned: unknown, auras: auraIds(), config }, null, 1));
}

/**
 * `runeforge` (Task 6): at a map-0 runeforge (gameobject 190557, Data0 1552 = 53343's and 53344's RequiresSpellFocus, Spell.dbc field 18),
 * learn the two runes (recorded), Razorice on the main hand (slot 16) and Fallen Crusader on the off hand (slot 17), each by
 * CastSpellByID then PickupInventoryItem(slot) while the spell awaits an item (src/world/ItemApi.ts aimAt, Wow.exe 0x5e85d0).
 */
async function runeforge(): Promise<void> {
  needLock();
  install();
  // A runeforge of the map he is on (Acherus: map 0, or 609, the Ebon Hold of the starting zone), else map 0's.
  const map = position().map === 609 ? 609 : 0;
  const forge = select(`SELECT g.position_x, g.position_y, g.position_z FROM acore_world.gameobject g WHERE g.id = 190557 AND g.map = ${map} ORDER BY g.guid LIMIT 1`)[0]!.map(Number) as [number, number, number];
  const at = { x: forge[0] - 2, y: forge[1], z: forge[2] };
  await selfSay([`.go xyz ${at.x.toFixed(3)} ${at.y.toFixed(3)} ${at.z.toFixed(3)} ${map} 0.0000`]);
  await sleep(6000);
  const there = position();
  if (there.map !== map || Math.hypot(there.x - forge[0], there.y - forge[1]) > 6) throw new Error(`not at the runeforge: ${JSON.stringify(there)}`);
  for (const r of Object.values(RUNEFORGE)) {
    if (!isKnown(r.spell)) { record({ kind: "learn", spell: r.spell }); await selfSay([`.learn ${r.spell}`]); await sleep(1000); }
  }
  for (const r of Object.values(RUNEFORGE)) {
    if (wornEnchants()[r.slot - 16] === r.enchant) continue;
    lua("ParitySpells.errors = {}");
    lua(`CastSpellByID(${r.spell})`);
    await sleep(300);
    if (lua("return SpellIsTargeting()")[0] !== true && lua("return SpellIsTargeting()")[0] !== 1) throw new Error(`${r.spell} does not await an item target; UI errors: ${String(lua(DRAIN_ERRORS)[0] ?? "")}`);
    lua(`PickupInventoryItem(${r.slot})`);
    await sleep(7000); // the 5 s cast
    const now = wornEnchants();
    if (now[r.slot - 16] !== r.enchant) throw new Error(`slot ${r.slot} shows enchant ${now[r.slot - 16]} after ${r.spell}, not ${r.enchant}; UI errors: ${String(lua(DRAIN_ERRORS)[0] ?? "")}`);
  }
  await selfSay([".save"]);
  await sleep(3000);
  const s = readSnapshot()!;
  writeSnapshot({ ...s, enchantsAfter: weaponSelect() });
  console.log(JSON.stringify({ map, forge, worn: wornEnchants(), before: s.enchantsBefore, after: weaponSelect() }, null, 1));
}

/**
 * A unit (hex GUID, no 0x) as the target by a click with the camera 4 yd behind him on it (parity-dk.ts target, with the camera close: at
 * the default distance a click near the runeforge met another object, Task 6). Checked with UnitGUID('target').
 */
async function target(guid: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    agent(["camera", "--at", guid, "--face", "--distance", "4"]);
    await sleep(300);
    agent(["click-unit", guid]);
    await sleep(300);
    if (guidOf("target") === BigInt(`0x${guid}`)) return;
    await sleep(500);
  }
  throw new Error(`the unit 0x${guid} is not targeted`);
}

/** The units by role, read from the session; each GUID as agent.ts names it (hex, no 0x). */
function unitOf(role: FdkRole): string {
  const u = readSession().units[role];
  if (!u) throw new Error(`no unit ${role} in the session: run units first`);
  return u;
}
async function spawnRecorded(entry: number): Promise<string> {
  record({ kind: "unit", entry });
  const guid = await spawn(entry);
  recordUnitGuid(entry, guid);
  return guid;
}
const GM_ISLAND = { map: 1, x: 16226.2, y: 16257, z: 13.2 };

/**
 * `units rotation|foreign|execute`: the segment's units. rotation: A at the base spot, B 2.5 yd to its side, C 14 yd behind A; he
 * stands 3 yd in front of A and B's middle, facing them; A the target, B the focus. foreign: D 30 yd away, he 3 yd in front of it.
 * execute: N 30 yd the other way, he 3 yd in front of it.
 */
async function units(kind: FdkSegmentKind): Promise<void> {
  needLock();
  install();
  const session = readSession();
  await selfSay([".gm off"]);
  if (kind === "rotation") {
    const here = position();
    if (here.map !== GM_ISLAND.map || Math.hypot(here.x - GM_ISLAND.x, here.y - GM_ISLAND.y) > 200) {
      // A Death Knight without Death Gate 50977 cannot leave Ebon Hold (map 609) unless a GM (Player::TeleportTo P l.1553): `.gm on` for
      // the teleport only.
      await selfSay([".gm on", ".tele GMIsland"]);
      await sleep(8000);
      await selfSay([".gm off"]);
    }
    const p = position();
    session.base = [p.map, p.x, p.y, p.z, p.facing];
    const dir = { x: Math.cos(p.facing), y: Math.sin(p.facing) }, right = { x: Math.sin(p.facing), y: -Math.cos(p.facing) };
    session.units.A = await spawnRecorded(DUMMY);
    goXyz({ x: p.x + SIDE * right.x, y: p.y + SIDE * right.y, z: p.z });
    await sleep(2500);
    session.units.B = await spawnRecorded(DUMMY);
    goXyz({ x: p.x - C_BEHIND * dir.x, y: p.y - C_BEHIND * dir.y, z: p.z });
    await sleep(2500);
    session.units.C = await spawnRecorded(DUMMY);
    const mid = { x: p.x + SIDE / 2 * right.x, y: p.y + SIDE / 2 * right.y };
    const spot = { x: mid.x + DISTANCE * dir.x, y: mid.y + DISTANCE * dir.y, z: p.z, o: (p.facing + Math.PI) % (2 * Math.PI) };
    goXyz(spot, { map: p.map, o: spot.o });
    await sleep(2500);
    session.spots.rotation = [spot.x, spot.y, spot.z, spot.o];
    writeSession(session);
    await target(session.units.B!);
    lua("FocusUnit('target')");
    await sleep(300);
    if (guidOf("focus") !== BigInt(`0x${session.units.B}`)) throw new Error("B did not become the focus");
    await target(session.units.A!);
  } else {
    const [map, bx, by, bz, bo] = session.base ?? (() => { throw new Error("no base spot: run units rotation first"); })();
    // foreign to the right of the base, execute to the left; each unit faces the base's facing, he stands in front of it.
    const side = kind === "foreign" ? FOREIGN_AWAY : -EXECUTE_AWAY;
    const right = { x: Math.sin(bo), y: -Math.cos(bo) }, dir = { x: Math.cos(bo), y: Math.sin(bo) };
    const u = { x: bx + side * right.x, y: by + side * right.y, z: bz };
    goXyz(u, { map, o: bo });
    await sleep(3000);
    const role: FdkRole = kind === "foreign" ? "D" : "N";
    session.units[role] = await spawnRecorded(kind === "foreign" ? DUMMY : EXECUTE_NPC);
    const spot = { x: u.x + DISTANCE * dir.x, y: u.y + DISTANCE * dir.y, z: u.z, o: (bo + Math.PI) % (2 * Math.PI) };
    goXyz(spot, { map, o: spot.o });
    await sleep(2500);
    session.spots[kind] = [spot.x, spot.y, spot.z, spot.o];
    writeSession(session);
    lua("ClearFocus()");
    await target(session.units[role]!);
  }
  const all = objects();
  const seen = Object.fromEntries(Object.entries(session.units).map(([r, g]) => [r, all.find((o) => o.guid === g)]));
  console.log(JSON.stringify({ kind, units: seen }, null, 1));
}

function commits(): DkFixture["commits"] {
  const head = (dir: string) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  return { azerothcore: head(".pb-build"), playerbots: head(".pb-build/modules/mod-playerbots") };
}
const names = (): Record<number, string> => {
  const values = lua(`return ${FDK_KIT.map((id) => `(GetSpellInfo(${id}))`).join(", ")}`);
  return Object.fromEntries(FDK_KIT.map((id, i) => [id, String(values[i])]));
};
function loadFixture(player: bigint): FdkFixture {
  if (existsSync(OUT)) {
    const f = JSON.parse(readFileSync(OUT, "utf8")) as FdkFixture;
    if (f.player !== guidText(player)) throw new Error(`${OUT} is ${f.player}'s capture, not ${guidText(player)}'s`);
    return f;
  }
  const config = readConfig(CONFIG_KEYS);
  const [mainHand, offHand] = wornEnchants();
  return {
    source: "AzerothCore reference server via the reference client (tools/parity-frostdk.ts)", taken: new Date().toISOString(), commits: commits(),
    config: { runicIncome: config.runicIncome.value, runicLoss: config.runicLoss.value, mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value },
    player: guidText(player), units: [], distance: DISTANCE, buffs: [], names: names(), clock: { offset: 0, jitter: 0 }, clocks: [], segments: [],
    refusals: [], packets: [], rows: [], counts: { swings: 0, specials: 0, npcSwings: 0, npcSpells: 0 },
    fdkSegments: [], positions: {}, roles: {}, enchants: { mainHand, offHand }, damages: [], foreignAuras: [], spots: {},
  };
}
/** Stamps the clocks (fdkSegments through `segments`, then `segments` emptied again) and writes the fixture. */
function save(f: FdkFixture, c: Capture): void {
  f.packets.push(...c.packets.splice(0));
  for (const x of c.refusals.splice(0)) f.refusals.push({ serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, spell: x.spell, error: x.error });
  try { f.rows.push(...drain()); } catch { /* the page is gone: its rows with it */ }
  f.segments = f.fdkSegments as unknown as DkFixture["segments"];
  stampClocks(f);
  f.segments = [];
  const clockOf = (run: number) => f.clocks.find((k) => k.run === run);
  const run = c.run;
  for (const d of f.damages) if (Number.isNaN(d.serverAt) || d.serverAt === 0) { const k = clockOf(run); if (k) d.serverAt = d.at - k.offset; }
  for (const d of f.foreignAuras) if (Number.isNaN(d.serverAt) || d.serverAt === 0) { const k = clockOf(run); if (k) d.serverAt = d.at - k.offset; }
  const me = f.player;
  f.counts = {
    swings: f.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === me).length,
    specials: f.packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === me && FDK_KIT.includes((p.d as { spell: number }).spell)).length,
    npcSwings: f.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { target: string }).target === me).length,
    npcSpells: 0,
  };
  mkdirSync("tests/fixtures/spells", { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(f)}\n`);
}
const nextRun = (f: FdkFixture) => Math.max(-1, ...f.packets.map((p) => p.run ?? 0)) + 1;

/** What the program reads from the page in one call. */
const STATE_CODE = (execute: boolean) => `local P = ParitySpells
  local function cd(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  return GetTime(), P.has('target', ${FDK_AURA.frostFever}, true), P.has('target', ${FDK_AURA.bloodPlague}, true),
    P.has('focus', ${FDK_AURA.frostFever}, true), P.has('focus', ${FDK_AURA.bloodPlague}, true),
    P.has('player', ${FDK_AURA.killingMachine}), P.has('player', ${FDK_AURA.freezingFog}), UnitPower('player', 6),
    UnitHealth('player'), UnitHealthMax('player'), ${execute ? "UnitHealth('target'), UnitHealthMax('target')" : "0, 1"},
    ${FDK_KIT.map((id) => `cd(${id})`).join(", ")}`;

/** The tracker's ready runes by type at `at` (every rune ready before the clock is known). */
function runesAt(c: Capture, at: number): FdkState["runes"] {
  const out = { blood: 0, frost: 0, unholy: 0, death: 0 };
  for (let i = 0; i < 6; i++) {
    if (c.clock.known && !c.runes.ready(i, at)) continue;
    const t = c.runes.type(i);
    if (t === RUNE.BLOOD) out.blood++; else if (t === RUNE.FROST) out.frost++; else if (t === RUNE.UNHOLY) out.unholy++; else out.death++;
  }
  return out;
}

interface Step { spell: number | null; health: number; healthMax: number; targetPct: number; pageAt: number }
/** One decision of the program, its waits and its cast. */
async function stepProgram(c: Capture, kind: FdkSegmentKind): Promise<Step> {
  c.read();
  const v = lua(STATE_CODE(kind === "execute"));
  const [now, tff, tbp, fff, fbp, km, fog, power, health, healthMax, th, thMax] = v as [number, boolean, boolean, boolean, boolean, boolean, boolean, number, number, number, number, number];
  const ready = new Set(FDK_KIT.filter((_, i) => v[12 + i] === true));
  const pageAt = now * 1000;
  const at = c.serverNow(pageAt) ?? 0;
  const state: FdkState = {
    segment: kind, targetFever: tff, targetPlague: tbp, focusFever: fff, focusPlague: fbp, killingMachine: km, freezingFog: fog, runic: power,
    runes: runesAt(c, at), ready,
  };
  const spell = nextFdk(state);
  const step: Step = { spell, health, healthMax, targetPct: thMax > 0 ? th / thMax * 100 : 100, pageAt };
  if (spell === null) {
    // Nothing to do: wait for the next rune (or a little).
    const next = c.clock.known ? Math.min(...[0, 1, 2, 3, 4, 5].map((i) => c.runes.readyAt(i)).filter((t) => t > at)) : Infinity;
    await sleep(Math.min(Math.max(Number.isFinite(next) ? next - at + MARGIN : 100, 50), 1000));
    return step;
  }
  if (runeCostOf(spell) && c.clock.known && !(spell === FDK.howlingBlast && fog)) {
    const due = c.runes.paidReadyAt(spell, at) + MARGIN;
    if (due > at) await sleep(Math.min(due - at, 2000));
  }
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  if ((recordOf(spell)?.cast?.gcd ?? 0) > 0) waitFor(freeCode(GCD_SPELL), 15_000);
  const deadline = Date.now() + 600;
  let went = false;
  while (!went && Date.now() < deadline) {
    went = c.read().some((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === guidText(c.player) && (p.d as { spell: number }).spell === spell);
    if (!went) await sleep(100);
  }
  if (!went) {
    const errors = String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
    if (!c.refusals.some((x) => x.spell === spell && x.at >= pageAt)) c.refusals.push({ at: pageAt, spell, error: `no SMSG_SPELL_GO and no SMSG_CAST_FAILED; UI errors: ${errors.join("; ") || "none"}` });
    step.spell = null;
  }
  return step;
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

/** The counts the plan's Task 7 prints per segment (from its packets). */
function segmentCounts(f: FdkFixture, from: number): Record<string, number> {
  const me = f.player, ps = f.packets.filter((p) => p.serverAt >= from);
  const swings = (hand: 0 | 1) => ps.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === me && (((p.d as { hitInfo: number }).hitInfo & 4) !== 0 ? 1 : 0) === hand).length;
  const goes = (id: number) => ps.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === me && (p.d as { spell: number }).spell === id).length;
  const applied = (id: number) => ps.filter((p) => p.opcode === "SMSG_AURA_UPDATE" && (p.d as { auras: { spell: number }[] }).auras.some((a) => a.spell === id)).length;
  return {
    mainSwings: swings(0), offSwings: swings(1), obliterate: goes(FDK.obliterate), frostStrike: goes(FDK.frostStrike), howlingBlast: goes(FDK.howlingBlast),
    icyTouch: goes(FDK.icyTouch), plagueStrike: goes(FDK.plagueStrike), bloodStrike: goes(FDK.bloodStrike), pestilence: goes(FDK.pestilence),
    unbreakableArmor: goes(FDK.unbreakableArmor), killingMachine: applied(FDK_AURA.killingMachine), freezingFog: applied(FDK_AURA.freezingFog),
    convert: ps.filter((p) => p.opcode === "SMSG_CONVERT_RUNE").length, dbw: applied(FDK_AURA.dbwStrength) + applied(FDK_AURA.dbwCrit) + applied(FDK_AURA.dbwHaste),
    advantage: applied(FDK_AURA.advantage), clear: ps.filter((p) => p.opcode === "SMSG_CLEAR_COOLDOWN").length, refusals: f.refusals.filter((r) => r.serverAt >= from).length,
  };
}

/** `capture rotation|foreign|execute [--minutes n] [--more n]`: one segment of the session, the fixture written at its end. */
async function capture(kind: FdkSegmentKind): Promise<void> {
  needLock();
  install();
  const minutes = Number(flag("minutes") ?? (kind === "rotation" ? 15 : kind === "foreign" ? 2 : 5));
  const more = Number(flag("more") ?? 0);
  const session = readSession();
  const player = playerGuid();
  const f = loadFixture(player);
  const roles: FdkRole[] = kind === "rotation" ? ["A", "B", "C"] : kind === "foreign" ? ["D"] : ["N"];
  const unitGuids = Object.values(session.units).filter((g): g is string => g !== undefined);
  for (const r of roles) f.roles[guidText(BigInt(`0x${unitOf(r)}`))] = r;
  f.units = unitGuids.map((g) => ({ entry: session.units.N === g ? EXECUTE_NPC : DUMMY, guid: guidText(BigInt(`0x${g}`)) }));
  for (const o of objects()) if (unitGuids.includes(o.guid) && o.at) f.positions[guidText(BigInt(`0x${o.guid}`))] = o.at;
  f.spots = session.spots;
  const main = unitOf(roles[0]!);
  // Buffs.keep clears the target for `.aura`; the target is clicked again here (its own click, at the default camera distance, met
  // the other dummy, Task 7's first try).
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, undefined);
  const unitLua = guidText(BigInt(`0x${main}`));
  await selfSay([".gm off"]);
  // Back on the segment's spot, facing its units (a relog or a reload leaves him where the server put him).
  const spot = session.spots[kind];
  if (!spot) throw new Error(`no spot for ${kind}: run units ${kind} first`);
  goXyz({ x: spot[0], y: spot[1], z: spot[2] }, { map: session.base![0], o: spot[3] });
  await sleep(2500);
  await target(main);
  if (kind === "rotation") {
    // The focus B again (a target change by Buffs.keep keeps it, ClearFocus never runs in rotation).
    if (guidOf("focus") !== BigInt(`0x${unitOf("B")}`)) { await target(unitOf("B")); lua("FocusUnit('target')"); await target(main); }
  }
  markPackets();
  drain();
  const c = new Capture(player, unitGuids, nextRun(f), { kept: KEPT_FDK, decode: (p, mine) => decodeFdkKept(p, mine, player) });
  let segment: FdkSegment = { kind, run: c.run, fromAt: pageNow(), toAt: 0, from: 0, to: 0, ...(kind === "execute" ? { phase: "above" as const } : {}) };
  const end = Date.now() + (minutes + more) * 60_000;
  let stopped: string | undefined;
  let lastForeign = -Infinity, lastSave = Date.now(), lastPageAt = segment.fromAt;
  try {
    await buffs.keep();
    await target(main);
    // The buffs the sheet is made with: every aura he holds at the start that is not a fight aura, as S12a1's sheet fixture read them
    // (tests/fixtures/sheets/deathknight-melee.json: the racial 6562 and the talents' own auras 55610, 63611, 51915 with the list's).
    f.buffs = [...new Set([...auraIds().filter((id) => SHEET_AURAS.includes(id)), ...buffs.held!])].sort((a, b) => a - b);
    if (kind === "execute") {
      // `.damage 61 pct` (cs_misc l.3240–3270): N to about 39 %; its own melee log follows (HITINFO_AFFECTS_VICTIM, l.3267).
      const at = pageNow();
      say([".damage 61 pct"]);
      f.damages.push({ at, serverAt: 0, pct: 61, unit: unitLua });
      await sleep(800);
    }
    lua("StartAttack('target')");
    while (Date.now() < end) {
      const before = buffs.refreshes.length;
      await buffs.keep();
      if (buffs.refreshes.length !== before) { await target(main); lua("StartAttack('target')"); }
      if (kind === "foreign" && Date.now() - lastForeign > 8000) {
        // D's own Frost Fever (`.aura` on the selection: caster and target D, cs_misc l.672), every 8 s within its 15 s.
        const at = pageNow();
        say([`.aura ${FDK_AURA.frostFever}`]);
        f.foreignAuras.push({ at, serverAt: 0, unit: unitLua });
        lastForeign = Date.now();
      }
      const step = await stepProgram(c, kind);
      lastPageAt = step.pageAt;
      if (Date.now() - lastSave > 120_000) { save(f, c); lastSave = Date.now(); }
      if (step.health / step.healthMax < 0.4) { stopped = `his health fell to ${step.health} / ${step.healthMax}`; break; }
      if (kind === "execute") {
        const phase = phaseAt(step.targetPct);
        if (segment.phase === "above" && phase !== "above") {
          // The switch: the segment so far is `above`; `.damage` to 30 % starts `below`.
          const at = pageNow();
          segment.toAt = at;
          f.fdkSegments.push(segment);
          const k = Math.round(step.targetPct - 30);
          say([`.damage ${k} pct`]);
          f.damages.push({ at, serverAt: 0, pct: k, unit: unitLua });
          segment = { kind, run: c.run, fromAt: at, toAt: 0, from: 0, to: 0, phase: "below" };
          // The below phase runs about 2 minutes from here.
          (segment as FdkSegment & { endBy?: number }).endBy = Date.now() + 2 * 60_000;
        }
        const endBy = (segment as FdkSegment & { endBy?: number }).endBy;
        if (endBy !== undefined && Date.now() > endBy) break;
        if (step.targetPct <= 20) { stopped = "the NPC at 20 %"; break; }
      }
    }
  } finally {
    // The page may be gone (the gateway stopped): what was read is saved first, then the page is asked for the rest.
    const tryPage = <T>(fn: () => T): T | undefined => { try { return fn(); } catch (e) { stopped ??= `the page stopped answering: ${String(e).split("\n")[0]}`; return undefined; } };
    if (tryPage(() => lua("StopAttack()")) !== undefined) { await sleep(2500); tryPage(() => c.read()); }
    segment.toAt = tryPage(pageNow) ?? lastPageAt;
    delete (segment as FdkSegment & { endBy?: number }).endBy;
    f.fdkSegments.push(segment);
    f.wanted = { ...(f.wanted ?? { choice: SIZE_CHOICE }), choice: SIZE_CHOICE, ...(stopped ? { stopped } : {}) };
    save(f, c);
    tryPage(() => say([".combatstop"]));
  }
  const from = f.fdkSegments.filter((s) => s.kind === kind)[0]!.from;
  console.log(JSON.stringify({ kind, stopped, counts: segmentCounts(f, from), clocks: f.clocks, packets: f.packets.length }, null, 1));
}

/** What the page shows now, for fdkUndo. */
async function readNow(snap: SnapshotFile): Promise<Now> {
  const recordedUnits = snap.changes.filter((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.guid !== undefined).map((c) => c.guid!);
  const seen = new Set(objects().map((o) => o.guid));
  const learned = snap.changes.filter((c): c is Extract<Change, { kind: "learn" }> => c.kind === "learn").map((c) => c.spell);
  const p = position();
  return { units: recordedUnits.filter((g) => seen.has(g)), auras: auraIds(), known: learned.filter(isKnown), spot: { map: p.map, x: p.x, y: p.y, z: p.z } };
}

/** `restore`: fdkUndo line by line (twice at most), then the selects; the snapshot and the session removed and the lock released. */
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
  lua("StopAttack()");
  const sent: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const todo = fdkUndo(snap, await readNow(snap));
    if (todo.length === 0) break;
    for (const command of todo) {
      if (command.startsWith("@")) {
        const [who, ...rest] = command.slice(1).split(" ");
        await target(who!);
        say([rest.join(" ")]);
        await sleep(800);
      } else {
        await clearTarget();
        say([command]);
        await sleep(command.startsWith(".go") ? 4000 : 600);
      }
      sent.push(command);
    }
    await sleep(2000);
  }
  const left = fdkUndo(snap, await readNow(snap));
  await selfSay([".save", ".gm off"]);
  await sleep(3000);
  const spells = spellSelect(), weapons = weaponSelect();
  const differences = [...(spells !== snap.selects ? [`character_spell: ${snap.selects} → ${spells}`] : []), ...left.map((x) => `still to do: ${x}`)];
  console.log(JSON.stringify({ sent, differences, weapons, weaponsBefore: snap.enchantsBefore, weaponsAfterRuneforge: snap.enchantsAfter ?? null }, null, 1));
  if (differences.length > 0) throw new Error(`not restored (the snapshot is kept at ${FDK_SNAPSHOT_PATH}):\n${differences.join("\n")}`);
  rmSync(FDK_SNAPSHOT_PATH);
  if (existsSync(SESSION_PATH)) rmSync(SESSION_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

if (import.meta.main) {
  const [command, arg] = process.argv.slice(2);
  const kinds: FdkSegmentKind[] = ["rotation", "foreign", "execute"];
  const kindOf = (x: string | undefined): FdkSegmentKind => { if (!kinds.includes(x as FdkSegmentKind)) throw new Error(`usage: … ${command} rotation|foreign|execute`); return x as FdkSegmentKind; };
  const run = command === "setup" ? setup() : command === "runeforge" ? runeforge() : command === "units" ? units(kindOf(arg))
    : command === "capture" ? capture(kindOf(arg)) : command === "restore" ? restore()
    : Promise.reject(new Error("usage: node tools/parity-frostdk.ts setup|runeforge|units <kind>|capture <kind>|restore"));
  run.catch((e: unknown) => { console.error(e instanceof Error ? e.stack ?? e.message : e); process.exit(1); });
}
