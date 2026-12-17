// The Retribution Paladin's parity stage against the AzerothCore reference server (docs/superpowers/plans/2026-12-18-ret-paladin-parity.md):
// Parityret, a Dwarf paladin with the premade `paladin:melee` (specs.ts SPECS: premade 2, "ret pve"), its glyphs and gear (the two-hander),
// at two Heroic Training Dummies 31146 (rotation, command) and the Unkillable Test Dummy 32854 below 20 % (execute). The pure parts first,
// then the live parts. The reference server is shared: setup takes tools/parity-lock.ts's lock, restore releases it (the brief's rule).
//   node tools/parity-ret.ts setup                    the lock, the snapshot, the kit learned, the config read
//   node tools/parity-ret.ts units                    A and B spawned and placed (S6b's dummy placement), N 30 yd aside, recorded
//   node tools/parity-ret.ts capture rotation|command|execute [--minutes n]   one segment, the fixture written as it ends
//   node tools/parity-ret.ts restore                  the units, the auras, the learned spells, the spot; the lock released
// One browser tab, in the world as Parityret (GM level 3), with the preview servers gateway (--test-login --agent) and web. Everything goes
// through `node tools/agent.ts` (tools/parity-drive.ts); the database only by select inside its container, the worldserver's config only by
// single keys (readConfig).
//
// The fixture is S6b's PalFixture (tests/parity-paladin-view.ts reads it with the Ret premade's sheet): the same packets (decodeDruidKept:
// S2b's kinds, the threat updates, the units' health from the update objects), `damages` for `.damage N pct` at N.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { DISTANCE, DUMMY_ENTRY, NPC_ENTRY, ServerClock, SIDE, goXyz, guidText, jsonable, objects, position, spawn, stampClocks } from "./parity-dk.ts";
import { agent, freeCode, guidOf, lua, markPackets, playerGuid, readConfig, readSheetStats, say, sleep, timedPacketsOf, waitFor } from "./parity-drive.ts";
import { KEPT, decodeDruidKept } from "./parity-druid.ts";
import { releaseLock, takeLock, lockHolder } from "./parity-lock.ts";
import type { PalFixture, PalPacket } from "./parity-paladin.ts";
import { newSnapshot, recordChange, undoList, type Change, type Now, type Snapshot } from "./parity-priest.ts";
import { parseRows } from "./parity-spells-decode.ts";
import { collectorFor, DRAIN, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

// ------------------------------------------------------------------ the pure parts

/** The kit the program casts (specs.ts KITS `paladin:melee`'s damage part, the seals, Avenging Wrath, Divine Plea, Flash of Light). */
export const RET = {
  crusaderStrike: 35395, divineStorm: 53385, judgementOfWisdom: 53408, judgementOfLight: 20271, consecration: 48819, exorcism: 48801,
  hammerOfWrath: 48806, avengingWrath: 31884, divinePlea: 54428, sealOfVengeance: 31801, sealOfCommand: 20375, flashOfLight: 48785,
} as const;
export const RET_KIT: readonly number[] = Object.values(RET);
/** The auras the program and the comparisons read (spell_paladin.cpp = PAL). */
export const RET_AURA = {
  artOfWar: 59578, vengeance: 20053, righteousVengeance: 61840, holyVengeance: 31803, heartOfTheCrusader: 54499, avengingWrath: 31884,
  sanctifiedWrath: 57318, forbearance: 25771, replenishment: 57669, sheathOfLight: 54203, judgementOfWisdom: 20186, judgementOfLight: 20185,
  sealOfVengeance: 31801, sealOfCommand: 20375, divinePlea: 54428,
} as const;
/** The spells the logs name that the program does not cast. */
export const RET_LOGGED = {
  sealOfVengeanceHit: 42463, judgementOfVengeance: 31804, judgement: 54158, sealOfCommandHit: 20424, judgementOfCommand: 20467,
  divineStormHeal: 54172, judgementsOfTheWise: 31930, judgementOfWisdomMana: 20268, judgementOfLightHeal: 20267,
} as const;

export type RetSegmentKind = "rotation" | "command" | "execute";
export interface RetState {
  segment: RetSegmentKind;
  /** The spell is known, off cooldown (the GCD aside), its mana there and its target fit (GetSpellCooldown, IsUsableSpell). */
  usable: (spell: number) => boolean;
  /** Parityret's own auras the program reads (the seals, Art of War, Avenging Wrath, Forbearance, Divine Plea). */
  auras: ReadonlySet<number>;
  /** The target's health percent (Hammer of Wrath at 20 % or below, AURA_STATE_HEALTHLESS_20_PERCENT). */
  targetPct: number;
  manaPct: number;
  /** The program's own counts: judgements so far (Wisdom and Light by turn), Art of War spent so far (each fourth on Flash of Light). */
  judgements: number;
  artOfWars: number;
}

/**
 * The program: the guide's priority (Wowhead's Retribution rotation, specs.ts KITS' source), widened so that each mechanic is captured.
 * 1. the segment's seal when missing (Seal of Command in `command`, else Seal of Vengeance);
 * 2. Hammer of Wrath at 20 % or below;
 * 3. Avenging Wrath when ready and no Forbearance (not in `command`);
 * 4. a judgement, Wisdom and Light by turn (Judgements of the Wise, Heart of the Crusader, Glyph of Judgement);
 * 5. Divine Storm, Crusader Strike, Consecration;
 * 6. The Art of War held: Exorcism, each fourth Flash of Light on himself (Sheath of Light's HoT on a crit);
 * 7. Divine Plea below 40 % mana.
 */
export function nextRet(s: RetState): number | undefined {
  const ok = (id: number) => s.usable(id);
  const seal = s.segment === "command" ? RET.sealOfCommand : RET.sealOfVengeance;
  if (!s.auras.has(seal) && ok(seal)) return seal;
  if (s.targetPct <= 20 && ok(RET.hammerOfWrath)) return RET.hammerOfWrath;
  if (s.segment !== "command" && !s.auras.has(RET_AURA.forbearance) && ok(RET.avengingWrath)) return RET.avengingWrath;
  const judgement = s.judgements % 2 === 0 ? RET.judgementOfWisdom : RET.judgementOfLight;
  if (ok(judgement)) return judgement;
  for (const id of [RET.divineStorm, RET.crusaderStrike, RET.consecration]) if (ok(id)) return id;
  if (s.auras.has(RET_AURA.artOfWar)) {
    const flash = s.artOfWars % 4 === 3;
    if (flash && ok(RET.flashOfLight)) return RET.flashOfLight;
    if (ok(RET.exorcism)) return RET.exorcism;
  }
  if (s.manaPct < 40 && !s.auras.has(RET_AURA.divinePlea) && ok(RET.divinePlea)) return RET.divinePlea;
  return undefined;
}

/** The execute segment: N is brought to this share of its health by `.damage N pct` (cs_misc l.3240–3270) and kept there. */
export const EXECUTE_PCT = 19;
/** The `.damage <k> pct` that brings N from `pct` to EXECUTE_PCT, or 0 when it is at or below it already. */
export const executeDamage = (pct: number): number => (pct > EXECUTE_PCT + 0.5 ? Math.ceil(pct - EXECUTE_PCT) : 0);

// ------------------------------------------------------------------ the fixture

export interface RetSegment { kind: RetSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; note?: string }
/** S6b's PalFixture with the Ret segments, the units' roles and the `.damage N pct` commands. */
export interface RetFixture extends Omit<PalFixture, "segments" | "damages"> {
  segments: RetSegment[];
  /** Each `.damage N pct` at N (its own melee log follows, HITINFO_AFFECTS_VICTIM, cs_misc l.3267): page time, server time, percent. */
  damages: { at: number; serverAt: number; run: number; unit: string; pct: number; amount?: number }[];
  /** A unit's maximum health as read live (UnitHealthMax), for N: no update in the capture need carry it. */
  maxHealth: Record<string, number>;
  /** The worn weapon (main hand) and the race, for the view. */
  race: number;
}

/** The counts the fixture keeps, from its packets. */
export function retCounts(f: Pick<RetFixture, "packets" | "player">): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  for (const p of f.packets) {
    const d = p.d as { caster?: string; attacker?: string; spell?: number; auras?: { spell: number }[]; unit?: string };
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && d.attacker === f.player) add("swings");
    if (p.opcode === "SMSG_SPELL_GO" && d.caster === f.player) add(`go ${d.spell}`);
    if ((p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" || p.opcode === "SMSG_PERIODICAURALOG" || p.opcode === "SMSG_SPELLHEALLOG" || p.opcode === "SMSG_SPELLENERGIZELOG") && d.caster === f.player) add(`log ${d.spell}`);
    if (p.opcode === "SMSG_AURA_UPDATE") for (const a of d.auras ?? []) if (a.spell !== 0 && Object.values(RET_AURA).includes(a.spell as never)) add(`aura ${a.spell}`);
    if (p.opcode === "SMSG_CAST_FAILED") add("refused");
  }
  return counts;
}

// ------------------------------------------------------------------ the live parts

const STATE_DIR = join(tmpdir(), "wotlk-reference");
/** The snapshot of what the session changes, written before the first change, never in the repository [S7b Q3, condition 1]. */
export const RET_SNAPSHOT_PATH = join(STATE_DIR, "parityret-before.json");
const SESSION_PATH = join(STATE_DIR, "parityret-session.json");
const OUT = "tests/fixtures/spells/parityret.json";
const PLAYER_NAME = "Parityret";
/** Parityret's race: Dwarf, as Paritypal (S6b) and Durgur. */
export const RET_RACE = 3;
/** The spell whose cooldown shows the client's GCD: Flash of Light (no cooldown of its own, StartRecoveryTime 1 500). */
const GCD_SPELL = RET.flashOfLight;
/**
 * The buffs held by `.aura` (Parityret their caster): RAID_BUFFS less Kings and Wisdom. One caster's Greater Blessings replace each other
 * (S6b's finding, tools/parity-paladin.ts Keeper), so of the three only the last would stay; Might is the one Retribution's talents read
 * (Improved Blessing of Might 20045).
 */
export const RET_BUFFS: readonly number[] = RAID_BUFFS.filter((id) => id !== 25898 && id !== 48938);
const CONFIG_KEYS = { mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime", manaRate: "Rate.Mana" } as const;
const NPC_AWAY = 30;

interface SnapshotFile extends Snapshot { selects: string }
interface Session { units: { A?: string; B?: string; N?: string }; spots: Record<string, [number, number, number, number]>; map?: number }

const readSnapshot = (): SnapshotFile | undefined => (existsSync(RET_SNAPSHOT_PATH) ? JSON.parse(readFileSync(RET_SNAPSHOT_PATH, "utf8")) as SnapshotFile : undefined);
function writeSnapshot(s: SnapshotFile): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(RET_SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${RET_SNAPSHOT_PATH}: run setup first`);
  writeSnapshot({ ...s, ...recordChange(s, change) });
}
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
const guidLow = (): number => Number(select(`SELECT guid FROM acore_characters.characters WHERE name = '${PLAYER_NAME}'`)[0]?.[0] ?? NaN);
/** Parityret's known spells (character_spell with a spec), sorted: what a restore leaves as found (S12b's). */
const spellSelect = (): string => select(`SELECT spell FROM acore_characters.character_spell WHERE guid = ${guidLow()} AND specMask <> 0 ORDER BY spell`).map((r) => r[0]).join(" ");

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
  for (const text of commands) { say([text]); await sleep(400); }
}
/** A unit (hex GUID, no 0x) as the target: tab targeting first (src/world/TabTarget.ts), else a click with the camera close (S12b's). */
async function target(guid: string): Promise<void> {
  const want = BigInt(`0x${guid}`);
  for (let i = 0; i < 4; i++) { lua("TargetNearestEnemy()"); await sleep(250); if (guidOf("target") === want) return; }
  for (let i = 0; i < 5; i++) {
    agent(["camera", "--at", guid, "--face", "--distance", "4"]);
    await sleep(300);
    agent(["click-unit", guid]);
    await sleep(300);
    if (guidOf("target") === want) return;
    await sleep(500);
  }
  throw new Error(`the unit 0x${guid} is not targeted`);
}

async function setup(): Promise<void> {
  takeLock("Ret Paladin parity capture");
  install();
  if (lua("return UnitName('player')")[0] !== PLAYER_NAME) throw new Error(`in the world as ${String(lua("return UnitName('player')")[0])}, not ${PLAYER_NAME}`);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${RET_SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    snap = { ...newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: auraIds(), kit: RET_KIT.filter(isKnown), group: [], bots: [] }), selects: spellSelect() };
    writeSnapshot(snap);
  }
  await selfSay([".cheat god off", ".gm off"]);
  const unknown = RET_KIT.filter((id) => !isKnown(id));
  for (const id of unknown) record({ kind: "learn", spell: id });
  if (unknown.length > 0) { await selfSay(unknown.map((id) => `.learn ${id}`)); await sleep(1500); }
  const gaps = kitGaps(String(lua(kitCheckFor([...RET_KIT]))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
  console.log(JSON.stringify({ lock: lockHolder(), snapshot: RET_SNAPSHOT_PATH, learned: unknown, auras: auraIds(), config: readConfig(CONFIG_KEYS) }, null, 1));
}

async function spawnRecorded(entry: number): Promise<string> {
  record({ kind: "unit", entry });
  const guid = await spawn(entry);
  recordUnitGuid(entry, guid);
  return guid;
}
const GM_ISLAND = { map: 1, x: 16226.2, y: 16257, z: 13.2 };

/**
 * `units`: on GM Island (no creature near), A at his spot and B 2.5 yd to its side, both facing his facing; he stands 3 yd in front of their
 * middle, facing them (S6b's dummy placement, which tests/parity-paladin-view.ts assumes). N 30 yd to the side, its own spot 3 yd in front.
 */
async function units(): Promise<void> {
  needLock();
  install();
  const session = readSession();
  const here = position();
  if (here.map !== GM_ISLAND.map || Math.hypot(here.x - GM_ISLAND.x, here.y - GM_ISLAND.y) > 200) {
    await selfSay([".gm on", ".tele GMIsland"]);
    await sleep(8000);
  }
  await selfSay([".gm off"]);
  const p = position();
  session.map = p.map;
  const dir = { x: Math.cos(p.facing), y: Math.sin(p.facing) }, right = { x: Math.sin(p.facing), y: -Math.cos(p.facing) };
  session.units.A = await spawnRecorded(DUMMY_ENTRY);
  goXyz({ x: p.x + SIDE * right.x, y: p.y + SIDE * right.y, z: p.z });
  await sleep(2500);
  session.units.B = await spawnRecorded(DUMMY_ENTRY);
  const n = { x: p.x - NPC_AWAY * right.x, y: p.y - NPC_AWAY * right.y, z: p.z };
  goXyz(n, { map: p.map, o: p.facing });
  await sleep(3000);
  session.units.N = await spawnRecorded(NPC_ENTRY);
  const mid = { x: p.x + SIDE / 2 * right.x, y: p.y + SIDE / 2 * right.y };
  const o = (p.facing + Math.PI) % (2 * Math.PI);
  session.spots.dummies = [mid.x + DISTANCE * dir.x, mid.y + DISTANCE * dir.y, p.z, o];
  session.spots.npc = [n.x + DISTANCE * dir.x, n.y + DISTANCE * dir.y, p.z, o];
  writeSession(session);
  const [x, y, z] = session.spots.dummies;
  goXyz({ x, y, z }, { map: p.map, o });
  await sleep(2500);
  const all = objects();
  console.log(JSON.stringify({ units: Object.fromEntries(Object.entries(session.units).map(([r, g]) => [r, all.find((u) => u.guid === g)])) }, null, 1));
}

function commits(): PalFixture["commits"] {
  const head = (dir: string) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  return { azerothcore: head(".pb-build"), playerbots: head(".pb-build/modules/mod-playerbots") };
}
function loadFixture(player: bigint): RetFixture {
  if (existsSync(OUT)) {
    const f = JSON.parse(readFileSync(OUT, "utf8")) as RetFixture;
    if (f.player !== guidText(player)) throw new Error(`${OUT} is ${f.player}'s capture, not ${guidText(player)}'s`);
    return f;
  }
  const config = readConfig(CONFIG_KEYS);
  return {
    source: "AzerothCore reference server via the reference client (tools/parity-ret.ts)", taken: new Date().toISOString(), commits: commits(),
    config: { mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value, manaRate: config.manaRate.value },
    player: guidText(player), units: [], buffs: [], clock: { offset: 0, jitter: 0 }, clocks: [], segments: [], refusals: [], damages: [], commands: [],
    packets: [], rows: [], counts: {}, wanted: { choice: "owner: statistics as a coarse check only" }, maxHealth: {}, race: RET_RACE,
  };
}

/** Reads the packet log since the last read: decoded (S6b's kinds), with the receive time. */
class Capture {
  readonly player: bigint;
  readonly mine: Set<bigint>;
  readonly clock = new ServerClock();
  readonly packets: PalPacket[] = [];
  readonly refusals: { at: number; spell: number; error: string }[] = [];
  lastSeq = 0;
  readonly run: number;
  constructor(player: bigint, guids: string[], run: number) {
    this.player = player;
    this.mine = new Set([player, ...guids.map((u) => BigInt(`0x${u}`))]);
    this.run = run;
  }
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
}

function save(f: RetFixture, c: Capture): void {
  f.packets.push(...c.packets.splice(0));
  for (const x of c.refusals.splice(0)) f.refusals.push({ serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, spell: x.spell, error: x.error });
  try { f.rows.push(...drain()); } catch { /* the page is gone: its rows with it */ }
  stampClocks(f as unknown as Parameters<typeof stampClocks>[0]);
  for (const d of f.damages) if (!d.serverAt) { const k = f.clocks.find((x) => x.run === d.run); if (k) d.serverAt = d.at - k.offset; }
  f.counts = retCounts(f);
  mkdirSync("tests/fixtures/spells", { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(f)}\n`);
}
const nextRun = (f: RetFixture) => Math.max(-1, ...f.packets.map((p) => p.run)) + 1;

/** The buffs held: missing or ending within 20 s, only those again (S6b's Keeper: a whole list again would swap blessings). */
class Keeper {
  held: number[] | undefined;
  #checked = 0;
  async keep(): Promise<boolean> {
    if (this.held && Date.now() - this.#checked < 5000) return false;
    this.#checked = Date.now();
    const ids = this.held ?? RET_BUFFS;
    const due = String(lua(`local due = {} for _, want in ipairs({ ${ids.join(", ")} }) do
      local ok = false
      for i = 1, 40 do local name, _, _, _, _, d, x, _, _, _, id = UnitBuff('player', i) if not name then break end if id == want then ok = d == 0 or x - GetTime() > 20 break end end
      if not ok then due[#due + 1] = want end end return table.concat(due, ' ')`)[0] ?? "").split(" ").filter(Boolean).map(Number);
    if (due.length === 0) return false;
    waitFor(freeCode(GCD_SPELL), 15_000);
    await clearTarget();
    for (const id of due) { say([`.aura ${id}`]); await sleep(150); }
    await sleep(1000);
    this.held ??= RET_BUFFS.filter((id) => auraIds().includes(id));
    return true;
  }
}

/** What the program reads from the page in one call. */
const STATE_CODE = `local P = ParitySpells
  local function cd(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  local function use(id) local u = IsUsableSpell(id) return (u and cd(id)) and true or false end
  local function mine(id) for _, q in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, s = q('player', i) if not n then break end if s == id then return true end end end return false end
  local h, m = UnitHealth('target'), UnitHealthMax('target')
  return GetTime(), UnitPower('player', 0) / UnitPowerMax('player', 0) * 100, (m and m > 0) and h / m * 100 or 100, UnitHealth('player'), UnitHealthMax('player'),
    ${[RET_AURA.sealOfVengeance, RET_AURA.sealOfCommand, RET_AURA.artOfWar, RET_AURA.forbearance, RET_AURA.divinePlea].map((id) => `mine(${id})`).join(", ")},
    ${RET_KIT.map((id) => `use(${id})`).join(", ")}`;
const AURA_READ = [RET_AURA.sealOfVengeance, RET_AURA.sealOfCommand, RET_AURA.artOfWar, RET_AURA.forbearance, RET_AURA.divinePlea];

interface Run { c: Capture; segment: RetSegmentKind; judgements: number; artOfWars: number; blocked: Map<number, number> }

/** Casts one spell and waits for its go (or its refusal). True when it went off. */
async function cast(r: Run, spell: number): Promise<boolean> {
  const c = r.c;
  const at = pageNow();
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  const record = recordOf(spell);
  const deadline = Date.now() + 700 + (record?.cast?.castTime ?? 0);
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
  if ((record?.cast?.gcd ?? 0) > 0) waitFor(freeCode(GCD_SPELL), 15_000);
  return true;
}

interface Step { spell: number | undefined; health: number; healthMax: number; targetPct: number; pageAt: number }
async function stepProgram(r: Run): Promise<Step> {
  r.c.read();
  const v = lua(STATE_CODE);
  const auras = new Set(AURA_READ.filter((_, i) => v[5 + i] === true));
  const ready = new Map(RET_KIT.map((id, i) => [id, v[5 + AURA_READ.length + i] === true]));
  const now = Date.now();
  const state: RetState = {
    segment: r.segment, auras, targetPct: Number(v[2]), manaPct: Number(v[1]), judgements: r.judgements, artOfWars: r.artOfWars,
    usable: (id) => ready.get(id) === true && (r.blocked.get(id) ?? 0) < now,
  };
  const step: Step = { spell: nextRet(state), health: Number(v[3]), healthMax: Number(v[4]), targetPct: state.targetPct, pageAt: Number(v[0]) * 1000 };
  if (step.spell === undefined) { await sleep(100); return step; }
  if (!await cast(r, step.spell)) { step.spell = undefined; return step; }
  if (step.spell === RET.judgementOfWisdom || step.spell === RET.judgementOfLight) r.judgements++;
  if (step.spell === RET.exorcism || step.spell === RET.flashOfLight) r.artOfWars++;
  if (step.spell === RET.flashOfLight) {
    // Flash of Light went at himself (autoSelfCast): the enemy again.
    const unit = guidOf("target");
    if (unit === r.c.player) lua("TargetLastEnemy()");
  }
  return step;
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

/** `capture rotation|command|execute [--minutes n]`: one segment, the fixture written at its end (and every 2 minutes). */
async function capture(kind: RetSegmentKind): Promise<void> {
  needLock();
  install();
  const minutes = Number(flag("minutes") ?? (kind === "rotation" ? 12 : 4));
  const session = readSession();
  const player = playerGuid();
  const f = loadFixture(player);
  const unitGuids = [session.units.A, session.units.B, session.units.N].filter((g): g is string => g !== undefined);
  for (const [role, g] of [["dummy", session.units.A], ["dummy", session.units.B], ["npc", session.units.N]] as const) {
    if (g && !f.units.some((u) => u.guid === guidText(BigInt(`0x${g}`)))) f.units.push({ entry: role === "npc" ? NPC_ENTRY : DUMMY_ENTRY, guid: guidText(BigInt(`0x${g}`)), role });
  }
  const main = kind === "execute" ? session.units.N! : session.units.A!;
  await selfSay([".gm off"]);
  const spot = session.spots[kind === "execute" ? "npc" : "dummies"]!;
  goXyz({ x: spot[0], y: spot[1], z: spot[2] }, { map: session.map!, o: spot[3] });
  await sleep(2500);
  const keeper = new Keeper();
  await keeper.keep();
  if (f.buffs.length === 0) { f.buffs = keeper.held!; f.sheet = readSheetStats(); }
  await target(main);
  if (kind === "execute") {
    const [h, max] = lua("return UnitHealth('target'), UnitHealthMax('target')") as [number, number];
    f.maxHealth[guidText(BigInt(`0x${main}`))] = max;
    void h;
  }
  markPackets();
  drain();
  const c = new Capture(player, unitGuids, nextRun(f));
  const r: Run = { c, segment: kind, judgements: 0, artOfWars: 0, blocked: new Map() };
  const segment: RetSegment = { kind, run: c.run, fromAt: pageNow(), toAt: 0, from: 0, to: 0 };
  const end = Date.now() + minutes * 60_000;
  let stopped: string | undefined, lastSave = Date.now(), lastPageAt = segment.fromAt;
  const unitText = guidText(BigInt(`0x${main}`));
  try {
    lua("StartAttack('target')");
    while (Date.now() < end) {
      if (await keeper.keep()) { await target(main); lua("StartAttack('target')"); }
      if (guidOf("target") !== BigInt(`0x${main}`)) { await target(main); lua("StartAttack('target')"); }
      if (kind === "execute") {
        const [h, max] = lua("return UnitHealth('target'), UnitHealthMax('target')") as [number, number];
        const k = executeDamage(h / max * 100);
        if (k > 0) {
          // `.damage <k> pct` on the selection (cs_misc l.3240–3270: CountPctFromMaxHealth), N again at or below EXECUTE_PCT.
          f.damages.push({ at: pageNow(), serverAt: 0, run: c.run, unit: unitText, pct: k });
          say([`.damage ${k} pct`]);
          await sleep(700);
        }
      }
      const step = await stepProgram(r);
      lastPageAt = step.pageAt;
      if (Date.now() - lastSave > 120_000) { save(f, c); lastSave = Date.now(); console.log(JSON.stringify(retCounts(f))); }
      if (step.health / step.healthMax < 0.4) { stopped = `his health fell to ${step.health} / ${step.healthMax}`; break; }
    }
  } finally {
    const tryPage = <T>(fn: () => T): T | undefined => { try { return fn(); } catch (e) { stopped ??= `the page stopped answering: ${String(e).split("\n")[0]}`; return undefined; } };
    if (tryPage(() => lua("StopAttack()")) !== undefined) { await sleep(2500); tryPage(() => c.read()); }
    segment.toAt = tryPage(pageNow) ?? lastPageAt;
    f.segments.push(segment);
    f.wanted = { ...f.wanted, ...(stopped ? { stopped } : {}) };
    save(f, c);
    tryPage(() => say([".combatstop"]));
  }
  console.log(JSON.stringify({ kind, stopped, counts: f.counts, clocks: f.clocks, refusals: f.refusals.length, packets: f.packets.length }, null, 1));
}

async function readNow(snap: SnapshotFile): Promise<Now> {
  const recordedUnits = snap.changes.filter((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.guid !== undefined).map((c) => c.guid!);
  const seen = new Set(objects().map((o) => o.guid));
  const learned = snap.changes.filter((c): c is Extract<Change, { kind: "learn" }> => c.kind === "learn").map((c) => c.spell);
  const p = position();
  return { units: recordedUnits.filter((g) => seen.has(g)), auras: auraIds(), known: learned.filter(isKnown), spot: { map: p.map, x: p.x, y: p.y, z: p.z } };
}

/** `restore`: S7b's undoList line by line (twice at most), then the select; the snapshot and the session removed and the lock released. */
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
    const todo = undoList(snap, await readNow(snap));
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
        await sleep(command.startsWith(".go") ? 5000 : 600);
      }
      sent.push(command);
    }
    await sleep(2000);
  }
  const left = undoList(snap, await readNow(snap));
  await selfSay([".save", ".gm off"]);
  await sleep(3000);
  const spells = spellSelect();
  const differences = [...(spells !== snap.selects ? [`character_spell: ${snap.selects} → ${spells}`] : []), ...left.map((x) => `still to do: ${x}`)];
  console.log(JSON.stringify({ sent, differences }, null, 1));
  if (differences.length > 0) throw new Error(`not restored (the snapshot is kept at ${RET_SNAPSHOT_PATH}):\n${differences.join("\n")}`);
  rmSync(RET_SNAPSHOT_PATH);
  if (existsSync(SESSION_PATH)) rmSync(SESSION_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

if (import.meta.main) {
  const [command, arg] = process.argv.slice(2);
  const kinds: RetSegmentKind[] = ["rotation", "command", "execute"];
  const kindOf = (x: string | undefined): RetSegmentKind => { if (!kinds.includes(x as RetSegmentKind)) throw new Error(`usage: … ${command} rotation|command|execute`); return x as RetSegmentKind; };
  const run = command === "setup" ? setup() : command === "units" ? units() : command === "capture" ? capture(kindOf(arg)) : command === "restore" ? restore()
    : Promise.reject(new Error("usage: node tools/parity-ret.ts setup|units|capture <kind>|restore"));
  run.catch((e: unknown) => { console.error(e instanceof Error ? e.stack ?? e.message : e); process.exit(1); });
}
