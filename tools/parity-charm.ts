// Charmed runners Task 16 (docs/superpowers/plans/2026-12-07-charmed-runners.md; spec docs/superpowers/specs/2026-12-07-charmed-runners-design.md
// S-b 1 and 2): a player bot charmed by Dominate Mind 71289 on the AzerothCore reference server, its charm AI (Player::UpdateCharmedAI,
// PlayerUpdates.cpp l.1977–2073) recorded charm by charm: the spells it casts, its swings, its chase and where it stops, the time from the
// charm to its first action, and any cast outside its charm table (capture 2: its own strategies, mod-playerbots' PlayerbotAI does not stop
// for a charm, PlayerbotAI.cpp l.6259 only reads it).
//   bash tools/parity-login.sh Paritypri
//   node tools/parity-charm.ts setup mage|dk   the lock, the snapshot, the Vault of Archavon, the raid, the bot's premade spec and relog, the layout, the charmer
//   node tools/parity-charm.ts probe           one charm: the decoded packets and the bot's first casts against the export's alternatives
//   node tools/parity-charm.ts capture [--count 25] [--resume] [--after-relog]   → tests/fixtures/charm/charm-<mage|dk>.json, written after every charm
//   node tools/parity-charm.ts restore         puts the reference back from the snapshot, checks it, releases the lock (safe twice)
// One browser tab with the reference client, in the world as Paritypri (GM level 3), with the preview servers gateway (--test-login --agent)
// and web. Everything goes through `node tools/agent.ts` (tools/parity-drive.ts); the database only by select inside its container
// (parity-priest.ts select), never a configuration file or credentials.
//
// The reference server is shared (tools/parity-lock.ts): `setup` takes the lock and writes the snapshot before the first change [S7b Q3];
// every change is recorded before it is sent and `restore` undoes it (Fable's guard b): the units spawned, the bots' strategies and specs,
// the charm aura, the raid, her GM state and spot. No server-wide configuration is changed.
//
// The charmer and the place [declared deviation from the plan's Step 3]: the plan names Lady Deathwhisper 36855 in her room. Her script
// needs the instance (boss_lady_deathwhisper, its adds, Mana Barrier and her own Dominate Mind schedule), so the charmer here is "[PH]
// Icecrown Shade" 37128: no script, no AIName (an AggressorAI), faction 21 as Lady Deathwhisper's (acore_world.creature_template, read 7 Dec
// 2026), so the charmed bot takes the same faction (SetCharmedBy U l.14377–14378) and the same group members are hostile to it. It casts
// 71289 as she does, triggered (icecrown_citadel/boss_lady_deathwhisper.cpp l.406), through `.cast target 71289 triggered` at its victim
// (cs_cast.cpp l.186–215). The place is the Vault of Archavon's entrance (game_tele 1939, map 624): a raid instance, so a dungeon map as
// her room (the charm AI's 100 yd search, PU l.2051), not a sanctuary (GM Island is one: a charmed player cannot attack a player there,
// U l.10666–10668, seen live 7 Dec 2026: a charmed bot did nothing for 12 s), and empty within 160 yd (its nearest creatures, the Archavon
// Warders 32353, stand at x ≥ -341; the entrance is at x -506). Wintergrasp closes it: no one enters in the 10 minutes before a battle and
// during it (30 min, Wintergrasp.BattleTimer; IsEncounterInProgress, instance_vault_of_archavon.cpp l.142–144), and one minute before the
// battle its script sends everyone inside to their homebinds (l.106–125; seen live 7 Dec 2026: a relogged bot outside could not be
// summoned in, then the kick). A capture runs in the 140 minutes between two battles.
//
// The layout: the charmed bot at spot A (the entrance); the other bots at spot B, 25 yd east on the floor (the hall slopes down: B's floor
// is about 15 yd below A; `.gps` FloorZ), so every charm starts with a chase (MoveChase
// 15 for "Mages", 4 otherwise, PU l.2061, l.2072) whose stop is measured; the shade 4 yd south of A; Paritypri at A in GM mode (never a
// target, Unit::_IsValidAttackTarget U l.10564; the shade does not aggro her). Her GM mode as found is read from her saved extra_flags
// (PLAYER_EXTRA_GM_ON 0x1, Player.h l.570; GM.LoginState 2 restores the saved state at login) and put back by restore.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import data from "../src/generated/characters.json" with { type: "json" };
import { guidOf, lua, markPackets, playerGuid, readConfig, say, sleep, timedPacketsOf } from "./parity-drive.ts";
import { decodeKept, goXyz, guidText, jsonable, KEPT, objects, position } from "./parity-dk.ts";
import { lockHolder, releaseLock, takeLock } from "./parity-lock.ts";
import { PacketReader } from "../src/net/PacketReader.ts";
import { readMonsterMove } from "../src/world/ObjectMovement.ts";
import {
  characters, chatLines, clearTarget, diffSelects, hasAura, herAuras, inGroup, install, isDead, newSnapshot, recordChange, roster,
  select, serverPosition, strategiesOf, targetMember, undoList, unitTarget, whisper,
  type Change as PriChange, type Now, type Selects, type Snapshot,
} from "./parity-priest.ts";

// ------------------------------------------------------------------ the pure parts

export const DOMINATE_MIND = 71289;
/** The charmer: [PH] Icecrown Shade, faction 21, level 80 elite, no script (above). */
export const CHARMER_ENTRY = 37128;
export type CharmClass = "mage" | "dk";
/** Each captured class: its class file name, the runner premade whose charm table the export carries, that premade's PB spec, and a
 *  talent spell only that spec has (checked after the relog: PB's `talents spec` whisper can go unanswered, seen live 7 Dec 2026, when a
 *  mage stayed frost and cast Deep Freeze and Ice Barrier in its charms). */
export const CAPTURED: Record<CharmClass, { cls: string; premade: string; spec: string; mgtSpec: string; marker: number }> = {
  mage: { cls: "mage", premade: "mage:ranged", spec: "fire pve", mgtSpec: "frost pve", marker: 55360 }, // Living Bomb rank 3
  dk: { cls: "deathknight", premade: "deathknight:tank", spec: "blood pve", mgtSpec: "frost pve", marker: 55262 }, // Heart Strike rank 6
};
/** The union of a premade's charm table alternatives (characters.json charmSpells). */
export function charmUnion(premade: string): Set<number> {
  const row = (data as { charmSpells?: Record<string, { alternatives: Record<string, number[]> }> }).charmSpells?.[premade];
  if (!row) throw new Error(`characters.json has no charm table for ${premade}`);
  return new Set(Object.values(row.alternatives).flat());
}

export type Xyz = [number, number, number];
export interface CharmPacket { at: number; opcode: string; d: Record<string, unknown> }
/** One charm: the page times (ms, performance.now of the page) of the command, the 71289 aura's first update and its end (the Lua poll); its packets; positions. */
export interface CharmRun {
  n: number;
  /** The first charm after the bot's relog (its m_charmUpdateTimer at 0, Player.cpp l.410). */
  relogged: boolean;
  sentAt: number; startAt: number; endAt: number;
  packets: CharmPacket[];
  /** The raid members' and the shade's positions about every 250 ms (agent.ts objects), by GUID text. */
  positions: { at: number; units: Record<string, Xyz> }[];
  /** The members that died during the charm, revived before the next. */
  deaths: string[];
}
export interface CharmFixture {
  source: string; taken: string; capture: CharmClass; premade: string; spec: string;
  commits: { azerothcore: string; playerbots: string };
  config: { mapUpdateInterval: number; minWorldUpdateTime: number };
  charmer: { entry: number; guid: string; faction: number; map: number; note: string };
  bot: { name: string; guid: string };
  members: { name: string; guid: string; cls: string }[];
  layout: { a: Xyz; b: Xyz; c: Xyz; o: number };
  /** The bot's spells after the spec and the relog (acore_characters.character_spell, specMask <> 0): the charm table's input. */
  botSpells: number[];
  charms: CharmRun[];
  /** Charms taken and dropped: the page stalled (capture's stall check). */
  dropped?: { n: number; reason: string }[];
}

/** Snapshot changes beyond parity-priest's: a bot's PB spec (`talents spec`, undone with the spec it had); her GM mode. */
export type Change = PriChange | { kind: "spec"; bot: string; from: string; to: string } | { kind: "gm"; from: boolean };
export interface CharmSnapshot extends Omit<Snapshot, "changes"> { changes: Change[]; her: number; selects: Selects; early: Selects; talents: { guid: number; spell: number; spec: number }[] }

/**
 * The undo commands (parity-priest.ts undoList's forms) for this capture: the specs first (a whisper, while the bot is still logged in),
 * then parity-priest's list (units, bot auras, strategies, the bots out, her auras, spot, group).
 */
export function charmUndoList(s: CharmSnapshot, now: Now & { specsDone?: string[] }): string[] {
  const out: string[] = [];
  for (const c of s.changes) if (c.kind === "spec" && now.online?.includes(c.bot) && !now.specsDone?.includes(c.bot)) out.push(`>${c.bot} talents spec ${c.from}`);
  const pri = { ...s, changes: s.changes.filter((c): c is PriChange => c.kind !== "spec" && c.kind !== "gm") } as Snapshot;
  out.push(...undoList(pri, now));
  return out;
}

// ------------------------------------------------------------------ files

const STATE_DIR = join(tmpdir(), "wotlk-reference");
const SNAPSHOT_PATH = join(STATE_DIR, "paritycharm-snapshot.json");
const SETUP_PATH = join(STATE_DIR, "paritycharm-setup.json");
const OUT = "tests/fixtures/charm";
const fixturePath = (c: CharmClass) => join(OUT, `charm-${c}.json`);
/** The Vault of Archavon's entrance (acore_world.game_tele 1939). */
const VAULT = { map: 624, x: -505.96, y: -103.353, z: 157 };
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();
const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

const readSnapshot = (): CharmSnapshot | undefined => (existsSync(SNAPSHOT_PATH) ? JSON.parse(readFileSync(SNAPSHOT_PATH, "utf8")) as CharmSnapshot : undefined);
function writeSnapshot(s: CharmSnapshot): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${SNAPSHOT_PATH}: run setup first`);
  writeSnapshot(recordChange(s as unknown as Snapshot, change as PriChange) as unknown as CharmSnapshot);
}
function recordUnitGuid(entry: number, guid: string): void {
  const s = readSnapshot()!;
  const open = s.changes.find((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.entry === entry && c.guid === undefined);
  if (open) open.guid = guid; else s.changes.push({ kind: "unit", entry, guid });
  writeSnapshot(s);
}

interface SetupState {
  capture: CharmClass; player: string; bot: { name: string; guid: string }; members: { name: string; guid: string; cls: string }[];
  layout: { a: Xyz; b: Xyz; c: Xyz; o: number }; shade?: string; done: boolean;
}
const readSetup = (): SetupState | undefined => (existsSync(SETUP_PATH) ? JSON.parse(readFileSync(SETUP_PATH, "utf8")) as SetupState : undefined);
function writeSetup(s: SetupState): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SETUP_PATH, `${JSON.stringify(s, null, 1)}\n`); }

// ------------------------------------------------------------------ the database (select-only, parity-priest.ts select)

/** The bots' talents (character_talent) of these GUIDs: a spec change is restored when these equal the snapshot's. */
const talentsOf = (guids: readonly number[]): { guid: number; spell: number; spec: number }[] => guids.length === 0 ? [] :
  select(`select guid, spell, specMask from acore_characters.character_talent where guid in (${guids.join(",")}) order by guid, spell, specMask`)
    .map(([g, s, m]) => ({ guid: Number(g), spell: Number(s), spec: Number(m) }));
/** Her saved GM mode (characters.extra_flags & PLAYER_EXTRA_GM_ON, Player.h l.570): current after a `.save`. */
const savedGm = (guid: number): boolean => (Number(select(`select extra_flags from acore_characters.characters where guid = ${guid}`)[0]?.[0]) & 1) === 1;
const spellsOf = (guid: number): number[] =>
  select(`select spell from acore_characters.character_spell where guid = ${guid} and specMask <> 0 order by spell`).map(([s]) => Number(s));
/** Every bot's stored strategies (co, nc, dead): parity-priest.ts readEarly's store part. */
const storeAll = (): Selects["store"] =>
  select("select s.guid, s.key, s.value from acore_playerbots.playerbots_db_store s where s.key in ('co','nc','dead') order by s.guid, s.key")
    .map(([g, k, v]) => ({ guid: Number(g), key: k!, value: v ?? "" }));

// ------------------------------------------------------------------ the page

const lowOf = (guid: string): number => Number(BigInt(guid) & 0xffffffffn);
const hexOf = (guid: string): string => BigInt(guid).toString(16);
/** A GUID as the reference client's UnitGUID writes it (parity-priest.ts luaGuid). */
const luaGuid = (guid: string): string => `0x${BigInt(guid).toString(16).toUpperCase().padStart(16, "0")}`;
async function selfSay(commands: readonly string[]): Promise<void> { await clearTarget(); for (const t of commands) { say([t]); await sleep(500); } }
/** She is alive before the bots get a whisper (seen live 7 Dec 2026: a `summon` went unanswered while she lay dead). She was found dead
 *  at the Vault's entrance after a restore and setup twice that day, cause not known: revived, and the step is printed. */
async function aliveHere(step: string): Promise<void> {
  if (lua("return UnitIsDead('player')")[0] !== 1 && lua("return UnitIsDead('player')")[0] !== true) return;
  console.log(`dead at ${step}: .revive`);
  await selfSay([".revive"]);
  await sleep(2000);
}
async function memberSay(guid: string, commands: readonly string[]): Promise<void> { await targetMember(guid); for (const t of commands) { say([t]); await sleep(500); } }
const victimOf = (): bigint | undefined => guidOf("targettarget");
const at = (o: { at?: [number, number, number] } | undefined): Xyz | undefined => (o?.at ? [o.at[0], o.at[1], o.at[2]] : undefined);
const dist = (a: Xyz, b: Xyz) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function where(guid: string): Xyz | undefined { return at(objects().find((o) => o.guid === hexOf(guid))); }

/** `.npc add temp <entry>` at her spot (cs_npc.cpp l.1309–1318: a TempSummon, never saved), recorded first; its GUID text. */
async function spawnUnit(entry: number): Promise<string> {
  record({ kind: "unit", entry });
  const before = new Set(objects().filter((o) => o.entry === entry).map((o) => o.guid));
  await clearTarget();
  say([`.npc add temp ${entry}`]);
  // A new unit reaches the client late (seen live, 7 Dec 2026: 5–30 s with the page hidden), so the wait is long.
  for (let i = 0; i < 80; i++) {
    await sleep(500);
    const fresh = objects().filter((o) => o.entry === entry && !before.has(o.guid));
    if (fresh.length === 1) { recordUnitGuid(entry, fresh[0]!.guid); return guidText(BigInt(`0x${fresh[0]!.guid}`)); }
    if (fresh.length > 1) throw new Error(`expected one new ${entry} after .npc add temp, saw ${fresh.length}`);
  }
  throw new Error(`no new ${entry} after .npc add temp`);
}
/** The floor's height under her (`.gps` FloorZ: the map's height there, cs_gps). */
async function floorZ(): Promise<number> {
  await clearTarget();
  say([".gps"]);
  await sleep(1500);
  const m = [...chatLines(9).join("\n").matchAll(/FloorZ: (-?[\d.]+)/g)].at(-1);
  if (!m) throw new Error("no FloorZ in the .gps answer");
  return Number(m[1]);
}
async function goTo(p: Xyz, o?: number): Promise<void> {
  const me = position();
  goXyz({ x: p[0], y: p[1], z: p[2] }, o === undefined ? undefined : { map: me.map, o });
  await sleep(1500);
}
/**
 * A member summoned to her (PB's `summon` whisper) until it stands within 5 yd, then told `stay` there at once: PB's stay keeps the spot
 * of the whisper (ChatShortcutActions.cpp SetStayPosition) and a bot summoned away from it walks back.
 */
async function summonHere(name: string, guid: string, stay = true): Promise<void> {
  const me = position();
  for (let i = 0; i < 3; i++) {
    // PB's own summon (SummonAction): `.summon` refuses an instance ("Only GMs can be summoned to an instance!", cs_misc.cpp).
    await whisper(name, ["summon"]);
    await sleep(2500);
    if (stay) await whisper(name, ["stay"]);
    await sleep(1000);
    const p = where(guid);
    if (p && dist(p, [me.x, me.y, me.z]) < 5) return;
  }
  throw new Error(`${name} is not at her spot after .summon`);
}
async function reviveDead(members: SetupState["members"]): Promise<string[]> {
  const dead = members.filter((m) => isDead(m.guid));
  for (const m of dead) await memberSay(m.guid, [".revive"]);
  if (dead.length > 0) await sleep(1500);
  return dead.map((m) => m.guid);
}

// ------------------------------------------------------------------ setup

async function setup(): Promise<void> {
  const capture = process.argv[3] as CharmClass;
  if (!(capture in CAPTURED)) throw new Error("usage: node tools/parity-charm.ts setup mage|dk");
  const want = CAPTURED[capture];
  // 1. The lock (never taken over), then the snapshot before the first change [S7b Q3, Q4].
  takeLock(`charmed runners Task 16 ${capture}`);
  install();
  const player = guidText(playerGuid());
  const herLow = lowOf(player);
  const myName = String(lua("return UnitName('player')")[0]);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    const early: Selects = { store: storeAll(), spells: [] };
    snap = {
      ...newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: herAuras(), kit: [], group: roster().map((m) => m.name).filter((n) => n !== myName), bots: [] }),
      changes: [], her: herLow, selects: { store: [], spells: [] }, early, talents: [],
    };
    writeSnapshot(snap);
  }
  const prior = readSetup();
  if (prior && prior.capture !== capture) throw new Error(`the setup on disk is for ${prior.capture}: restore first`);
  // 2. GM mode on, recorded with the mode found (her saved flag: nothing changed it since her login); the Vault (game_tele 1939),
  //    checked on the server's side too.
  // Sent on every setup run (idempotent): the recorded first state is what restore puts back.
  if (!snap.changes.some((c) => c.kind === "gm")) record({ kind: "gm", from: savedGm(herLow) });
  await selfSay([".gm on"]);
  for (let tries = 0; ; tries++) {
    const there = position(), server = await serverPosition();
    if (there.map === VAULT.map && Math.hypot(there.x - VAULT.x, there.y - VAULT.y) < 60 && server && Math.hypot(server.x - VAULT.x, server.y - VAULT.y) < 60) break;
    if (tries >= 3) throw new Error(`not in the Vault of Archavon after .tele (client map ${there.map} ${there.x}, ${there.y})`);
    await selfSay([".tele VaultOfArchavonInstance"]);
    await sleep(5000);
  }
  await aliveHere("the Vault");
  // 3. The raid (`.mgt raid heal`, MGT l.768–834), recorded first; the bots' part of the snapshot from the first select.
  if (!(roster().length === 10 && roster().every((m) => m.online))) { record({ kind: "raid" }); await selfSay([".mgt raid heal"]); }
  const until = Date.now() + 180_000;
  while (!(roster().length === 10 && roster().every((m) => m.online && m.guid !== "nil"))) {
    if (Date.now() > until) throw new Error(`the raid has ${roster().length} members after 180 s`);
    await sleep(2000);
  }
  // `.mgt raid` prepares new bots 5 s later and in rounds (PrepareBots, MGT l.680–720): wait for its "raid ready" before reading them.
  await sleep(15_000);
  const bots = roster().filter((m) => BigInt(m.guid) !== BigInt(player));
  snap = readSnapshot()!;
  if (snap.bots.length === 0) {
    const chars = characters(bots.map((b) => b.name));
    snap.bots = chars.map((x) => ({ name: x.name, guid: x.guid, strategies: Object.fromEntries(snap!.early.store.filter((r) => r.guid === x.guid).map((r) => [r.key, r.value])), spells: [] }));
    const ids = new Set(chars.map((x) => x.guid));
    snap.selects = { store: snap.early.store.filter((r) => ids.has(r.guid)), spells: [] };
    writeSnapshot(snap);
  }
  const botRow = bots.find((b) => b.cls === want.cls);
  if (!botRow) throw new Error(`no ${want.cls} bot in the raid`);
  const bot = { name: botRow.name, guid: guidText(BigInt(botRow.guid)) };
  if (!snap.talents.some((t) => t.guid === lowOf(bot.guid))) { snap.talents.push(...talentsOf([lowOf(bot.guid)])); writeSnapshot(snap); }
  // 4. The bot's premade spec (PB `talents spec`, as PrepareBots does it, MGT l.703), recorded with the spec `.mgt raid` gave; then its
  //    relog: PrepareCharmAISpells runs at login only (PlayerStorage.cpp l.5717).
  if (!prior?.done) {
    await aliveHere("the spec");
    // Not passive: PB's passive multiplier zeroes every action but a few (PassiveMultiplier.cpp l.13–31), `talents` among them, and a
    // bot can log in passive (the store restore puts back; seen live 7 Dec 2026: three relogs, no answer to `talents spec`).
    for (const engine of ["co", "nc"] as const) {
      if (!(await strategiesOf(bot.name, engine))?.includes("passive")) continue;
      record({ kind: "strategy", bot: bot.name, engine, change: "-passive" });
      await whisper(bot.name, [`${engine} -passive`]);
    }
    record({ kind: "spec", bot: bot.name, from: want.mgtSpec, to: want.spec });
    for (let attempt = 1; ; attempt++) {
      await whisper(bot.name, [`talents spec ${want.spec}`]);
      await sleep(3000);
      await selfSay([`.playerbots bot remove ${bot.name}`]);
      await sleep(5000);
      await selfSay([`.playerbots bot add ${bot.name}`]);
      for (let i = 0; i < 30 && !roster().find((m) => m.name === bot.name)?.online; i++) await sleep(1000);
      if (!roster().find((m) => m.name === bot.name)?.online) throw new Error(`${bot.name} did not log in again`);
      await sleep(5000);
      // The relog saved the spec (character_spell, the active spec's rows): its marker talent proves it took.
      if (spellsOf(lowOf(bot.guid)).includes(want.marker)) break;
      if (attempt === 3) throw new Error(`${bot.name} has no ${want.marker} after \`talents spec ${want.spec}\` and a relog, 3 times`);
    }
  }
  const members = roster().map((m) => ({ name: m.name, guid: guidText(BigInt(m.guid)), cls: m.cls })).filter((m) => m.guid !== player);
  // 5. The layout (head): A the entrance, B 25 yd east; every other bot summoned to B, the bot to A; all `stay`;
  //    every other bot passive (PB PassiveMultiplier.cpp l.13–31; `stay` first, its shortcut takes passive off, PB ChatShortcutActions.cpp
  //    l.124–126).
  // `stay` before any move: a bot follows her by default and would leave its spot when she goes on.
  for (const m of members) { record({ kind: "strategy", bot: m.name, engine: "co", change: "stay" }); await whisper(m.name, ["stay"]); }
  const o = 0;
  await goTo([VAULT.x, VAULT.y, VAULT.z], o);
  const me = position();
  const a: Xyz = [me.x, me.y, me.z];
  // B on the floor: the entrance hall slopes down eastward (B's floor about 15 yd below A), and a bot summoned to her stands where she is,
  // in the air above it for a GM (seen live 7 Dec 2026: the bots floated at A's height, a melee chase ended under its victim).
  await goTo([me.x + 25, me.y, me.z + 1]);
  await goTo([me.x + 25, me.y, await floorZ()]);
  const atB = position();
  const b: Xyz = [atB.x, atB.y, atB.z];
  // `stay` again where each bot stands now: PB's stay keeps the spot of the whisper (ChatShortcutActions.cpp SetStayPosition), and a
  // summoned bot walks back to it.
  for (const m of members.filter((x) => x.guid !== bot.guid)) await summonHere(m.name, m.guid);
  await goTo(a, o);
  const layout = { a, b, c: a, o };
  const state: SetupState = { capture, player, bot, members, layout, ...(prior?.shade ? { shade: prior.shade } : {}), done: false };
  writeSetup(state);
  await botToA(state);
  // The captured bot keeps its combat strategies (capture 2) but no movement one: PB's stay and follow actions move a bot with the core's
  // StopMoving and MoveFollow while it is charmed (PlayerbotAI does not stop for a charm, l.6259; seen live, 7 Dec 2026: `stay` ended the
  // charm AI's chase after 3 yd). In the training the bots' movement is the plan's alone (MovementAction::IsMovingAllowed, the training
  // patch), so this is the bot as it plays there. Recorded, undone by restore.
  for (const engine of ["co", "nc"] as const) {
    record({ kind: "strategy", bot: bot.name, engine, change: "-stay,-follow" });
    await whisper(bot.name, [`${engine} -stay,-follow`]);
  }
  for (const engine of ["co", "nc"] as const) {
    const list = await strategiesOf(bot.name, engine);
    if (!list || list.includes("stay") || list.includes("follow")) throw new Error(`${bot.name} still moves on its own (${engine}: ${list?.join(", ") ?? "no answer"})`);
  }
  for (const m of members.filter((x) => x.guid !== bot.guid)) {
    for (const engine of ["co", "nc"] as const) {
      let list = await strategiesOf(m.name, engine);
      if (!list?.includes("passive")) { record({ kind: "strategy", bot: m.name, engine, change: "+passive" }); await whisper(m.name, [`${engine} +passive`]); list = await strategiesOf(m.name, engine); }
      if (!list?.includes("passive")) throw new Error(`${m.name} has no passive ${engine} strategy: ${list?.join(", ") ?? "no answer"}`);
    }
  }
  // 6. The charmer 4 yd beside A, away from C.
  if (!state.shade || !where(state.shade)) await spawnShade(state);
  state.done = true;
  writeSetup(state);
  await clearTarget();
  console.log(JSON.stringify({ capture, bot, spells: spellsOf(lowOf(bot.guid)).length, members: members.map((m) => `${m.name} ${m.cls}`), layout, shade: state.shade }, null, 1));
}

/** The bot back at A: she goes to A, summons it (it `stay`s where it lands), and goes back to C. */
async function botToA(s: SetupState): Promise<void> {
  await goTo(s.layout.a, s.layout.o);
  await summonHere(s.bot.name, s.bot.guid, false);
  await goTo(s.layout.c, s.layout.o);
}
/** A new shade 4 yd south of A (spawned at her spot, recorded), she back at C (A). */
async function spawnShade(s: SetupState): Promise<void> {
  const side = s.layout.o - Math.PI / 2;
  await goTo([s.layout.a[0] + 4 * Math.cos(side), s.layout.a[1] + 4 * Math.sin(side), s.layout.a[2]], s.layout.o);
  s.shade = await spawnUnit(CHARMER_ENTRY);
  writeSetup(s);
  await goTo(s.layout.c, s.layout.o);
}

function loadSetup(): SetupState {
  const s = readSetup();
  if (!s?.done) throw new Error("no finished setup on disk: run setup first");
  if (s.player !== guidText(playerGuid())) throw new Error(`the setup is ${s.player}'s`);
  return s;
}

// ------------------------------------------------------------------ one charm

/** The shade alive and present (a new one spawned, recorded, if not), and the bot its victim (the bot attacks it, PB "attack"). */
async function ready(s: SetupState): Promise<void> {
  // The shade is selected through the bot's target (raidN + "target"): tab targeting and clicks need a rendered page, which a hidden
  // Browser pane does not give (parity-priest.ts needRendering); the selection is checked by GUID.
  const token = String(lua(`return ParityPri.unit("${luaGuid(s.bot.guid)}")`)[0] ?? "");
  if (!token) throw new Error(`${s.bot.name} is not in her raid`);
  const p = where(s.bot.guid);
  if (!p || dist(p, s.layout.a) > 5) {
    // A bot in combat answers no summon (seen live 7 Dec 2026: the shade had followed the DK to B after a charm and fought it there):
    // the shade goes first (deleted, it was recorded at its spawn), then the bot comes back to A and a new shade is spawned.
    lua(`TargetUnit("${token}target")`);
    await sleep(500);
    if (s.shade && guidOf("target") === BigInt(s.shade)) { say([".npc delete"]); await sleep(6000); }
    await botToA(s);
  }
  if (!s.shade || !where(s.shade)) await spawnShade(s);
  for (let tries = 0; tries < 3; tries++) {
    for (let i = 0; i < 20; i++) {
      lua(`TargetUnit("${token}target")`);
      await sleep(250);
      if (guidOf("target") === BigInt(s.shade!)) {
        const dead = lua("return UnitIsDead('target')")[0];
        if (dead === 1 || dead === true) break;
        if (victimOf() === BigInt(s.bot.guid)) return;
        await whisper(s.bot.name, ["attack"]);
      }
      await sleep(500);
    }
    // No fight between them (the shade evaded and the bot `stay`s), or the shade dead: a new shade beside the bot aggroes it
    // (AggressorAI); the old one deleted when it is selected (a TempSummon despawns only as a corpse, TEMPSUMMON_CORPSE_DESPAWN,
    // cs_npc.cpp l.1315; restore deletes any recorded one left).
    if (guidOf("target") === BigInt(s.shade!)) { say([".npc delete"]); await sleep(800); }
    await spawnShade(s);
  }
  throw new Error(`the shade's victim is ${String(victimOf())}, not ${s.bot.name}`);
}

/** One charm: `.cast target 71289 triggered` with the shade selected, then the packets and positions until the aura is gone + 2 s. */
async function oneCharm(s: SetupState, n: number, relogged: boolean): Promise<CharmRun> {
  const mine = new Set<bigint>([BigInt(s.bot.guid), BigInt(s.shade!), ...s.members.map((m) => BigInt(m.guid))]);
  const ids = new Map([...mine].map((g) => [g.toString(16), guidText(g)]));
  const packets: CharmPacket[] = [];
  const positions: CharmRun["positions"] = [];
  const read = () => {
    // One read of the log (each read moves its position on): the kept packets, and the bot's splines (its chase: MoveSplineInit's
    // SMSG_MONSTER_MOVE, MovementPacketBuilder.cpp), read as the client reads them.
    for (const p of timedPacketsOf([...KEPT, "SMSG_MONSTER_MOVE"])) {
      if (p.opcode !== "SMSG_MONSTER_MOVE") { const k = decodeKept(p, mine); if (k) packets.push({ at: k.at, opcode: k.opcode, d: jsonable(k.d) as Record<string, unknown> }); continue; }
      const m = readMonsterMove(new PacketReader(Uint8Array.from(p.hex.match(/../g) ?? [], (b) => parseInt(b, 16))));
      if (!m || guidText(m.guid) !== s.bot.guid) continue;
      const xyz = (q: { x: number; y: number; z: number }): Xyz => [q.x, q.y, q.z];
      packets.push({ at: p.at, opcode: p.opcode, d: { unit: s.bot.guid, start: xyz(m.start), end: m.end ? xyz(m.end) : null, points: m.points.map(xyz), duration: m.duration } });
    }
  };
  // GetTime is performance.now() / 1000 (src/ui/LuaEnvironment.ts l.141), the packet log's clock (parity-drive.ts PacketEntry.t).
  const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
  markPackets();
  const sentAt = pageNow();
  say([`.cast target ${DOMINATE_MIND} triggered`]);
  let held = false, heldAt = 0, endAt = 0, lastRead = Date.now();
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    // One Lua call for the time and the aura (each agent call takes 0.2–0.3 s).
    const [now, on] = lua(`return GetTime(), ParityPri.has("${luaGuid(s.bot.guid)}", ${DOMINATE_MIND})`);
    const t = Number(now) * 1000;
    const units: Record<string, Xyz> = {};
    for (const o of objects()) { const id = ids.get(o.guid); const x = at(o); if (id && x) units[id] = x; }
    positions.push({ at: t, units });
    const has = on === true;
    // The aura leaves the client's list for a moment about 0.6 s in (seen live, 7 Dec 2026: 71289 is sent first without its effects, then
    // again with them about 1 s later), so the end is the first poll without it two seconds or more after it first showed.
    if (has && heldAt === 0) heldAt = t;
    if (heldAt > 0 && !has && t - heldAt > 2000 && endAt === 0) endAt = t;
    if (has) held = true;
    if (Date.now() - lastRead > 1500) { read(); lastRead = Date.now(); }
    if (endAt > 0 && t - endAt > 2000) break;
    await sleep(200);
  }
  read();
  if (!held) throw new Error(`charm ${n}: 71289 never showed on ${s.bot.name}`);
  if (endAt === 0) throw new Error(`charm ${n}: 71289 did not end within 20 s`);
  // The charm's start: the first SMSG_AURA_UPDATE that shows 71289 on the bot from the shade. The triggered cast sends no SMSG_SPELL_GO
  // (seen live, 7 Dec 2026), so the start is on the page's clock only.
  const aura = packets.find((p) => p.opcode === "SMSG_AURA_UPDATE" && p.d["unit"] === s.bot.guid
    && (p.d["auras"] as { spell: number; caster?: string }[]).some((a) => a.spell === DOMINATE_MIND && a.caster === s.shade));
  if (!aura) {
    const dump = join(STATE_DIR, "paritycharm-failed.json");
    writeFileSync(dump, JSON.stringify({ shade: s.shade, packets, positions }));
    throw new Error(`charm ${n}: no SMSG_AURA_UPDATE of 71289 from the shade ${s.shade} on the bot (packets in ${dump})`);
  }
  return { n, relogged, sentAt, startAt: aura.at, endAt, packets, positions, deaths: [] };
}

function commits(): CharmFixture["commits"] {
  const git = (args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
  return { azerothcore: git(["-C", ".pb-build", "rev-parse", "HEAD"]), playerbots: git(["-C", ".pb-build/modules/mod-playerbots", "rev-parse", "HEAD"]) };
}

/** A compact summary of one charm for the terminal: the bot's casts and attack starts after the charm, the spells outside the table. */
function summary(run: CharmRun, bot: string, union: Set<number>) {
  const mine = run.packets.filter((p) => (p.d["caster"] === bot || p.d["attacker"] === bot) && p.at >= run.startAt);
  const casts = mine.filter((p) => p.opcode === "SMSG_SPELL_GO").map((p) => p.d["spell"] as number);
  const starts = mine.filter((p) => p.opcode === "SMSG_ATTACKSTART").map((p) => Math.round(p.at - run.startAt));
  const swings = mine.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE").length;
  return { n: run.n, held: Math.round(run.endAt - run.startAt), casts, outside: casts.filter((x) => !union.has(x)), attackStartsMs: starts, swings, packets: run.packets.length, polls: run.positions.length };
}

async function probe(): Promise<void> {
  install();
  const s = loadSetup();
  await reviveDead(s.members);
  await ready(s);
  const run = await oneCharm(s, 0, false);
  writeFileSync(join(STATE_DIR, "paritycharm-probe.json"), JSON.stringify(run));
  await sleep(1500);
  console.log(JSON.stringify({ ...summary(run, s.bot.guid, charmUnion(CAPTURED[s.capture].premade)), union: [...charmUnion(CAPTURED[s.capture].premade)] }, null, 1));
  await reviveDead(s.members);
}

/** The longest gap between two of a charm's polls (ms). */
export function stallOf(run: CharmRun): number {
  let gap = 0;
  for (let i = 1; i < run.positions.length; i++) gap = Math.max(gap, run.positions[i]!.at - run.positions[i - 1]!.at);
  return gap;
}

/** A resumed fixture's charms taken before the stall check: a stalled one moves to `dropped`. */
function dropStalled(f: CharmFixture): CharmFixture {
  for (const run of f.charms.filter((r) => stallOf(r) > 2000)) (f.dropped ??= []).push({ n: run.n, reason: `the page stalled ${Math.round(stallOf(run))} ms between two polls` });
  f.charms = f.charms.filter((r) => stallOf(r) <= 2000);
  return f;
}

async function capture(): Promise<void> {
  install();
  const s = loadSetup();
  const count = Number(flag("count") ?? 25);
  const path = fixturePath(s.capture);
  const want = CAPTURED[s.capture];
  if (!spellsOf(lowOf(s.bot.guid)).includes(want.marker)) throw new Error(`${s.bot.name} lacks ${want.marker}: not in the ${want.spec} spec (run setup again)`);
  const config = readConfig({ mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime" });
  const resume = process.argv.includes("--resume") && existsSync(path);
  const f: CharmFixture = resume ? dropStalled(JSON.parse(readFileSync(path, "utf8")) as CharmFixture) : {
    source: "tools/parity-charm.ts capture (charmed runners Task 16)", taken: new Date().toISOString(), capture: s.capture, premade: want.premade, spec: want.spec,
    commits: commits(), config: { mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value },
    charmer: { entry: CHARMER_ENTRY, guid: s.shade!, faction: 21, map: VAULT.map, note: "[PH] Icecrown Shade at the Vault of Archavon's entrance, not Lady Deathwhisper in her room (tools/parity-charm.ts head)" },
    bot: s.bot, members: s.members, layout: s.layout, botSpells: spellsOf(lowOf(s.bot.guid)), charms: [],
  };
  mkdirSync(OUT, { recursive: true });
  const union = charmUnion(want.premade);
  while (f.charms.length < count) {
    const deaths = await reviveDead(s.members);
    if (f.charms.length > 0) f.charms.at(-1)!.deaths = deaths;
    await ready(s);
    const n = Math.max(0, ...f.charms.map((c) => c.n), ...(f.dropped ?? []).map((d) => d.n)) + 1;
    const run = await oneCharm(s, n, process.argv.includes("--after-relog") && f.charms.length === 0);
    // A charm the page stalled in (a gap of more than 2 s between two polls: packets and positions lost) is dropped and taken again.
    const stall = stallOf(run);
    if (stall > 2000) {
      (f.dropped ??= []).push({ n, reason: `the page stalled ${Math.round(stall)} ms between two polls` });
      writeFileSync(path, `${JSON.stringify(f)}
`);
      console.log(JSON.stringify({ n, dropped: f.dropped.at(-1)!.reason }));
      await sleep(1500);
      continue;
    }
    f.charms.push(run);
    writeFileSync(path, `${JSON.stringify(f)}\n`);
    console.log(JSON.stringify(summary(run, s.bot.guid, union)));
    await sleep(1500);
  }
  f.charms.at(-1)!.deaths = await reviveDead(s.members);
  writeFileSync(path, `${JSON.stringify(f)}\n`);
  console.log(`${f.charms.length} charms in ${path}`);
}

// ------------------------------------------------------------------ restore

/** A unit selected through a raid member's target (no rendering needed), else by tab or click (parity-priest.ts unitTarget). */
async function selectUnit(hex: string): Promise<void> {
  const want = BigInt(`0x${hex}`);
  if (guidOf("target") === want) return;
  for (let i = 1; i <= 40; i++) { lua(`TargetUnit("raid${i}target")`); if (guidOf("target") === want) return; }
  // A hidden page draws nothing, so unitTarget's click cannot see the unit: select it first (a screenshot of the tab draws a frame,
  // then `node tools/agent.ts click-unit <guid>`), and restore finds it selected.
  await unitTarget(hex);
}
async function readNow(snap: CharmSnapshot): Promise<Now & { specsDone?: string[] }> {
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
  const botAuras: Record<string, number[]> = {};
  for (const c of snap.changes) {
    if (c.kind !== "botAura") continue;
    const m = roster().find((x) => x.name === c.bot);
    if (m) botAuras[c.bot] = hasAura(guidText(BigInt(m.guid)), c.spell) ? [c.spell] : [];
  }
  // A spec is undone when the bot's talents equal the snapshot's.
  const specsDone = snap.changes.flatMap((c) => {
    if (c.kind !== "spec") return [];
    const b = snap.bots.find((x) => x.name === c.bot);
    if (!b) return [];
    const was = snap.talents.filter((t) => t.guid === b.guid), now = talentsOf([b.guid]);
    return JSON.stringify(was) === JSON.stringify(now) ? [c.bot] : [];
  });
  const p = position();
  return { auras: herAuras(), units, strategies, online, botAuras, spot: { map: p.map, x: p.x, y: p.y, z: p.z }, inGroup: inGroup(), specsDone };
}
async function sendUndo(command: string): Promise<void> {
  if (command.startsWith("lua ")) { lua(command.slice(4)); await sleep(1000); return; }
  if (command.startsWith(">")) { const [name, ...rest] = command.slice(1).split(" "); await whisper(name!, [rest.join(" ")]); await sleep(rest[0] === "talents" ? 3000 : 0); return; }
  if (command.startsWith("@")) {
    const [who, ...rest] = command.slice(1).split(" ");
    const m = roster().find((x) => x.name === who);
    if (m) await targetMember(guidText(BigInt(m.guid))); else await selectUnit(who!);
    say([rest.join(" ")]);
    await sleep(800);
    return;
  }
  await clearTarget();
  say([command]);
  await sleep(command.startsWith(".playerbots") || command.startsWith(".go") ? 2500 : 600);
}

/**
 * `restore`: every undo is a no-op when already undone; then the stored strategies of the raid's bots and the captured bot's talents are
 * read again and must equal the snapshot's, or it throws naming each difference and keeps the snapshot and the lock.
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
  // An offline bot whose stored strategies or talents differ is logged in first (it then answers "co ?" and takes its spec back).
  const differing = new Set([
    ...diffSelects(snap.selects, { store: storeAll().filter((r) => snap.bots.some((b) => b.guid === r.guid)), spells: [] }).map((d) => Number(d.split(" ")[1])),
    ...snap.changes.flatMap((c) => (c.kind === "spec" ? [snap.bots.find((b) => b.name === c.bot)?.guid ?? -1] : [])),
  ]);
  const offline = new Set(characters(snap.bots.map((b) => b.name)).filter((x) => !x.online).map((x) => x.name));
  for (const b of snap.bots) if (offline.has(b.name) && differing.has(b.guid)) { await clearTarget(); say([`.playerbots bot add ${b.name}`]); await sleep(6000); }
  const sent: string[] = [];
  for (let pass = 0; pass < 3; pass++) {
    const now = await readNow(snap);
    const todo = charmUndoList(snap, now);
    if (todo.length === 0) break;
    for (const command of todo) { await sendUndo(command); sent.push(command); }
    await sleep(4000);
  }
  const gm = snap.changes.find((c): c is Extract<Change, { kind: "gm" }> => c.kind === "gm");
  if (gm) { await clearTarget(); say([gm.from ? ".gm on" : ".gm off"]); sent.push(gm.from ? ".gm on" : ".gm off"); await sleep(1000); }
  await clearTarget();
  say([".save"]);
  await sleep(4000);
  if (gm && savedGm(snap.her) !== gm.from) throw new Error(`her saved GM mode is not ${gm.from ? "on" : "off"} after restore`);
  const after: Selects = { store: storeAll().filter((r) => snap.bots.some((b) => b.guid === r.guid)), spells: [] };
  const diff = diffSelects(snap.selects, after);
  const specGuids = snap.changes.flatMap((c) => (c.kind === "spec" ? [snap.bots.find((b) => b.name === c.bot)?.guid ?? -1] : []));
  const talents = talentsOf(specGuids);
  if (JSON.stringify(talents) !== JSON.stringify(snap.talents.filter((t) => specGuids.includes(t.guid)))) diff.push(`character_talent of ${specGuids.join(", ")} differs from the snapshot`);
  console.log(JSON.stringify({ sent, differences: diff, snapshotAurasNotHeld: snap.auras.filter((id) => !herAuras().includes(id)) }, null, 1));
  if (diff.length > 0) throw new Error(`the selects differ from the snapshot (kept at ${SNAPSHOT_PATH}):\n${diff.join("\n")}`);
  rmSync(SNAPSHOT_PATH);
  if (existsSync(SETUP_PATH)) rmSync(SETUP_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup, probe, capture, restore };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-charm.ts setup mage|dk|probe|capture [--count n] [--resume]|restore");
  await run();
}
