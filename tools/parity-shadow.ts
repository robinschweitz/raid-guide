// The Shadow Priest against the AzerothCore reference server (docs/superpowers/plans/2026-12-18-shadow-priest-b.md): Paritysha, a
// Human Priest with mod-playerbots' premade 2 ("shadow pve", specs.ts SPECS priest:ranged) and the priest:ranged gear, casts the
// Shadow kit through the reference client's real cast path (CastSpellByID) at an Unkillable Test Dummy 32854 (A, frozen by `.freeze`,
// cs_misc.cpp l.3304–3344: spell 9454, MOD_STUN, so it never swings) with a Heroic Training Dummy 31146 beside it (B, inside Mind Sear's
// 10 yd). A is 32854, not 31146, because npc_training_dummy's DamageTaken sets every damage to 0 (npcs_special.cpp l.310–325), and
// Devouring Plague's heal is DealDamage's return (SpellAuraEffects.cpp l.6545–6548): at a training dummy it would always be 0.
//   node tools/parity-shadow.ts setup                    the lock, the snapshot, the kit's level-80 ranks learned, the buffs
//   node tools/parity-shadow.ts units                    A and B spawned (recorded), A frozen, the priest DISTANCE yd from A
//   node tools/parity-shadow.ts capture costs|rotation|weaving [--minutes n]   one segment, the fixture written as it goes
//   node tools/parity-shadow.ts restore                  the units, the auras, the learned spells, Shadow Weaving, the spot; the lock released
// Segments: `costs` each kit spell once at full mana (max − SMSG_SPELL_GO's power left, no regeneration while full); `rotation` the
// program (nextShadow) without Shadow Weaving (the talent 15332 unlearned, recorded: its SPELL_AURA_ADD_TARGET_TRIGGER 109 is not built
// in the engine yet, so its 15258 stacks would move every shadow number; the stacking itself is captured in `weaving`); `weaving` the
// program with the talent learned again, for 15258's stacks.
// One browser tab, in the world as Paritysha (GM level 3), with the preview servers gateway (--test-login --agent) and web. Run with
// `node --env-file=<the main checkout's .env> tools/parity-shadow.ts …` (agent.ts needs the gateway's settings); this tool reads no
// configuration or credentials itself (the database only by select inside its container).

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { goXyz, objects, position, spawn, target } from "./parity-dk.ts";
import { Buffs, freeCode, guidOf, lua, markPackets, onPackets, packetsOf, playerGuid, received, say, sleep, waitFor, type Received } from "./parity-drive.ts";
import { lockHolder, releaseLock, takeLock } from "./parity-lock.ts";
import { newSnapshot, recordChange, undoList, type Change, type Now, type Snapshot } from "./parity-priest.ts";
import { decodeSpellGo, decodeSpellStart, parseRows, type Row } from "./parity-spells-decode.ts";
import { castOf, collectorFor, DRAIN, DRAIN_ERRORS, GoMerger, kitCheckFor, kitGaps } from "./parity-spells.ts";

// ------------------------------------------------------------------ the pure parts

/** The kit the capture casts (specs.ts KITS priest:ranged, less what the plan leaves out: Shadowfiend, the utility spells). */
export const SHA = {
  vampiricTouch: 48160, devouringPlague: 48300, shadowWordPain: 48125, mindBlast: 48127, mindFlay: 48156, shadowWordDeath: 48158,
  mindSear: 53023, vampiricEmbrace: 15286, dispersion: 47585,
} as const;
export const SHA_KIT: readonly number[] = Object.values(SHA);
/** The auras the program and the view read. */
export const SHA_AURA = {
  shadowform: 15473, innerFire: 48168, shadowWeaving: 15258, misery: 33198, shadowyInsight: 61792, improvedSpiritTap: 59000, spiritTap: 15271,
} as const;
/** The spells the server logs besides the kit's: Mind Flay's tick 58381, Mind Sear's 53022, SW:D's backlash 32409, Vampiric Embrace's heal
 *  15290, Improved Devouring Plague's damage 63675 and heal 75999, Replenishment 57669, Pain and Suffering 47948. */
export const SHA_LOGGED = {
  mindFlayTick: 58381, mindSearTick: 53022, backlash: 32409, embraceHeal: 15290, improvedPlague: 63675, improvedPlagueHeal: 75999,
  replenishment: 57669, painAndSuffering: 47948,
} as const;
/** The talent Shadow Weaving 15332 (rank 3): SPELL_AURA_ADD_TARGET_TRIGGER 109 → 15258. */
export const SHADOW_WEAVING_TALENT = 15332;
export const TARGET_ENTRY = 32854, SIDE_ENTRY = 31146;
/** The priest's distance to A (yd): inside every kit spell's 30 yd (SpellRange.dbc), by the server's check and the reference client's own. */
export const DISTANCE = 20;
/** B beside A (yd): inside Mind Sear's 10 yd radius (53022 effect 0) around A. */
export const SIDE = 3;

export type ShaSegmentKind = "costs" | "rotation" | "weaving";
export interface ShaState {
  embrace: boolean; dispersed: boolean; touch: boolean; pain: boolean; plague: boolean;
  /** The kit spells off cooldown (GCD excluded). */
  ready: ReadonlySet<number>;
  manaPct: number; healthPct: number; step: number;
}

/** The program's next spell (the plan's "The program"), or null to wait. Pure. */
export function nextShadow(s: ShaState): number | null {
  if (s.dispersed) return null;
  if (!s.embrace) return SHA.vampiricEmbrace;
  if (s.manaPct < 25 && s.ready.has(SHA.dispersion)) return SHA.dispersion;
  if (!s.touch) return SHA.vampiricTouch;
  if (!s.pain) return SHA.shadowWordPain;
  if (!s.plague) return SHA.devouringPlague;
  if (s.ready.has(SHA.mindBlast)) return SHA.mindBlast;
  // Shadow Word: Death's backlash (32409) costs health: only above 60 %, and every second chance, so that Mind Flay keeps its share.
  if (s.ready.has(SHA.shadowWordDeath) && s.healthPct > 60 && s.step % 2 === 0) return SHA.shadowWordDeath;
  if (s.step % 8 === 7) return SHA.mindSear;
  return SHA.mindFlay;
}

// ------------------------------------------------------------------ the fixture

export interface ShaCost { spell: number; max: number; go: number | null; start: number | null; castMs: number | null }
export interface ShaSegment { kind: ShaSegmentKind; fromT: number; toT: number; casts: number }
export interface ShaFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string };
  player: string; units: { A: string; B: string }; positions: Record<string, [number, number, number]>;
  spot: [number, number, number, number]; distance: number; side: number;
  names: Record<number, string>;
  /** The buffs the sheet is made with: the held buff list as a re-apply leaves it (Buffs.held). */
  buffs: number[];
  buffRefreshes: { t: number; due: number[] }[];
  costs: ShaCost[];
  segments: ShaSegment[];
  refusals: { t: number; spell: number; error: string }[];
  rows: Row[];
}

// ------------------------------------------------------------------ the live parts

const STATE_DIR = join(tmpdir(), "wotlk-reference");
export const SHA_SNAPSHOT_PATH = join(STATE_DIR, "paritysha-before.json");
const SESSION_PATH = join(STATE_DIR, "paritysha-session.json");
const OUT = "tests/fixtures/spells/paritysha.json";
const PLAYER_NAME = "Paritysha";
/** The spell whose cooldown shows the client's GCD: Mind Flay (no cooldown of its own). */
const GCD_SPELL = SHA.mindFlay;
const BUFF_LIST: readonly number[] = [...specOf("priest", "ranged").self, ...RAID_BUFFS];
const GM_ISLAND = { map: 1, x: 16226.2, y: 16257, z: 13.2 };

interface SnapshotFile extends Snapshot { selects: string; guidLow: number; weavingUnlearned?: boolean }
interface Session { A?: string; B?: string; spot?: [number, number, number, number]; map?: number }

const readSnapshot = (): SnapshotFile | undefined => (existsSync(SHA_SNAPSHOT_PATH) ? JSON.parse(readFileSync(SHA_SNAPSHOT_PATH, "utf8")) as SnapshotFile : undefined);
function writeSnapshot(s: SnapshotFile): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SHA_SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${SHA_SNAPSHOT_PATH}: run setup first`);
  writeSnapshot({ ...s, ...recordChange(s, change) });
}
function recordUnitGuid(entry: number, guid: string): void {
  const s = readSnapshot()!;
  const open = s.changes.find((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.entry === entry && c.guid === undefined);
  if (open) open.guid = guid; else s.changes.push({ kind: "unit", entry, guid });
  writeSnapshot(s);
}
const readSession = (): Session => (existsSync(SESSION_PATH) ? JSON.parse(readFileSync(SESSION_PATH, "utf8")) as Session : {});
function writeSession(s: Session): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(SESSION_PATH, `${JSON.stringify(s, null, 1)}\n`); }
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();
function needLock(): void {
  const held = lockHolder();
  if (!held || !sameDir(held.worktree, process.cwd())) throw new Error(`the lock is not this worktree's (${held ? `${held.worktree}, ${held.task}` : "free"}): run setup first`);
}
/** A select inside the database container (its own root variable; never printed). */
function select(sql: string): string[][] {
  const out = execFileSync("docker", ["exec", "wotlk-browser-ac-database", "sh", "-c", `mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -N -B -e ${JSON.stringify(sql)} 2>/dev/null`], { encoding: "utf8" });
  return out.split("\n").filter(Boolean).map((l) => l.split("\t"));
}
const spellSelect = (guidLow: number): string => select(`SELECT spell FROM acore_characters.character_spell WHERE guid = ${guidLow} AND specMask <> 0 ORDER BY spell`).map((r) => r[0]).join(" ");

const install = () => lua(collectorFor(GCD_SPELL));
const auraIds = (): number[] => String(lua("local out = {} for _, f in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = f('player', i) if not n then break end out[#out + 1] = id end end return table.concat(out, ' ')")[0] ?? "").split(" ").filter(Boolean).map(Number);
const isKnown = (id: number): boolean => { const v = lua(`return IsSpellKnown(${id})`)[0]; return v === 1 || v === true; };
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
function checkPlayer(): bigint {
  const name = lua("return UnitName('player')")[0];
  if (name !== PLAYER_NAME) throw new Error(`in the world as ${String(name)}, not ${PLAYER_NAME}`);
  return playerGuid();
}

async function setup(): Promise<void> {
  takeLock("Shadow Priest parity: Paritysha's capture");
  install();
  const player = checkPlayer();
  const guidLow = Number(player & 0xffffffffn);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${SHA_SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    snap = { ...newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: auraIds(), kit: SHA_KIT.filter(isKnown), group: [], bots: [] }), selects: spellSelect(guidLow), guidLow };
    writeSnapshot(snap);
  }
  // No god mode (it rewrites the damage logs on the player), no GM mode, no `.cheat power`.
  await selfSay([".cheat god off", ".cheat power off", ".gm off"]);
  const unknown = SHA_KIT.filter((id) => !isKnown(id));
  for (const id of unknown) record({ kind: "learn", spell: id });
  if (unknown.length > 0) { await selfSay(unknown.map((id) => `.learn ${id}`)); await sleep(1500); }
  const gaps = kitGaps(String(lua(kitCheckFor([...SHA_KIT]))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
  await selfSay(BUFF_LIST.map((id) => `.aura ${id}`));
  await sleep(1000);
  console.log(JSON.stringify({ lock: lockHolder(), snapshot: SHA_SNAPSHOT_PATH, learned: unknown, auras: auraIds() }, null, 1));
}

async function spawnRecorded(entry: number): Promise<string> {
  record({ kind: "unit", entry });
  const guid = await spawn(entry);
  recordUnitGuid(entry, guid);
  return guid;
}

/** `units`: A at the base spot (GM Island), frozen; B SIDE yd to its right; the priest DISTANCE yd in front of A, facing it. */
async function units(): Promise<void> {
  needLock();
  install();
  checkPlayer();
  const session = readSession();
  const here = position();
  if (here.map !== GM_ISLAND.map || Math.hypot(here.x - GM_ISLAND.x, here.y - GM_ISLAND.y) > 200) {
    await selfSay([".gm on", ".tele GMIsland"]);
    await sleep(8000);
  }
  await selfSay([".gm off"]);
  const p = position();
  const dir = { x: Math.cos(p.facing), y: Math.sin(p.facing) }, right = { x: Math.sin(p.facing), y: -Math.cos(p.facing) };
  session.A = await spawnRecorded(TARGET_ENTRY);
  // `.freeze` with A selected (cs_misc.cpp l.3304–3344): 9454 on A by A, MOD_STUN 12, permanent (Spell.dbc duration −1).
  await target(session.A);
  say([".freeze"]);
  await sleep(1000);
  goXyz({ x: p.x + SIDE * right.x, y: p.y + SIDE * right.y, z: p.z });
  await sleep(2500);
  session.B = await spawnRecorded(SIDE_ENTRY);
  const spot = { x: p.x + DISTANCE * dir.x, y: p.y + DISTANCE * dir.y, z: p.z, o: (p.facing + Math.PI) % (2 * Math.PI) };
  goXyz(spot, { map: p.map, o: spot.o });
  await sleep(2500);
  session.spot = [spot.x, spot.y, spot.z, spot.o];
  session.map = p.map;
  writeSession(session);
  await target(session.A);
  const seen = objects().filter((o) => o.guid === session.A || o.guid === session.B);
  const frozen = lua("for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = UnitDebuff('target', i) if not n then break end if id == 9454 then return true end end return false")[0];
  console.log(JSON.stringify({ session, seen, frozen }, null, 1));
}

function commits(): ShaFixture["commits"] {
  const head = (dir: string) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  return { azerothcore: head(".pb-build"), playerbots: head(".pb-build/modules/mod-playerbots") };
}
const names = (): Record<number, string> => {
  const ids = [...SHA_KIT, ...Object.values(SHA_LOGGED)];
  const values = lua(`return ${ids.map((id) => `(GetSpellInfo(${id}))`).join(", ")}`);
  return Object.fromEntries(ids.map((id, i) => [id, String(values[i])]));
};
const guidText = (hex: string) => `0x${hex.toUpperCase().padStart(16, "0")}`;
function loadFixture(player: bigint, session: Session): ShaFixture {
  if (existsSync(OUT)) return JSON.parse(readFileSync(OUT, "utf8")) as ShaFixture;
  const positions: Record<string, [number, number, number]> = {};
  for (const o of objects()) if ((o.guid === session.A || o.guid === session.B) && o.at) positions[guidText(o.guid)] = o.at;
  return {
    source: "AzerothCore reference server via the reference client (tools/parity-shadow.ts)", taken: new Date().toISOString(), commits: commits(),
    player: `0x${player.toString(16).toUpperCase().padStart(16, "0")}`, units: { A: guidText(session.A!), B: guidText(session.B!) }, positions,
    spot: session.spot!, distance: DISTANCE, side: SIDE, names: names(), buffs: [], buffRefreshes: [], costs: [], segments: [], refusals: [], rows: [],
  };
}
function save(f: ShaFixture): void {
  mkdirSync("tests/fixtures/spells", { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(f)}\n`);
}

/** What the program reads in one call. */
const STATE_CODE = `local P = ParitySpells
  local function cd(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  return P.has('player', ${SHA.vampiricEmbrace}), P.has('player', ${SHA.dispersion}), P.has('target', ${SHA.vampiricTouch}, true),
    P.has('target', ${SHA.shadowWordPain}, true), P.has('target', ${SHA.devouringPlague}, true),
    UnitPower('player', 0), UnitPowerMax('player', 0), UnitHealth('player'), UnitHealthMax('player'), GetTime(),
    ${SHA_KIT.map((id) => `cd(${id})`).join(", ")}`;

let merger: GoMerger | undefined;
onPackets((answer, since) => merger?.received(received(answer, since, ["SMSG_SPELL_GO"])));
/** The collector's rows since the last take, with SMSG_SPELL_GO's misses and clock (S1b2's take). */
function take(): Row[] {
  if (!merger) throw new Error("take() outside a capture");
  const rows = drain();
  packetsOf([]);
  return merger.rows(rows);
}
/** One cast through CastSpellByID until the player is free again; its start and go, or the UI errors. */
function castAndWait(id: number, player: bigint): { start: ReturnType<typeof decodeSpellStart> | undefined; go: ReturnType<typeof decodeSpellGo> | undefined; errors: string[] } {
  lua(`ParitySpells.errors = {} CastSpellByID(${id})`);
  waitFor(freeCode(GCD_SPELL), 20_000);
  const packets: Received[] = packetsOf(["SMSG_SPELL_START", "SMSG_SPELL_GO"]);
  const { start, go } = castOf(packets, player, id);
  const errors = go ? [] : String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
  return { start, go, errors };
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

/** `capture costs|rotation|weaving`: one segment. */
async function capture(kind: ShaSegmentKind): Promise<void> {
  needLock();
  install();
  const player = checkPlayer();
  const session = readSession();
  if (!session.A || !session.B || !session.spot) throw new Error("no units: run units first");
  const f = loadFixture(player, session);
  const snap = readSnapshot()!;
  // Shadow Weaving: unlearned for costs and rotation (recorded in the snapshot, learned again by restore), learned for weaving.
  if (kind !== "weaving" && isKnown(SHADOW_WEAVING_TALENT)) {
    writeSnapshot({ ...snap, weavingUnlearned: true });
    await selfSay([`.unlearn ${SHADOW_WEAVING_TALENT}`]);
    await sleep(1000);
    if (isKnown(SHADOW_WEAVING_TALENT)) throw new Error("Shadow Weaving 15332 is still known after .unlearn");
  }
  if (kind === "weaving" && !isKnown(SHADOW_WEAVING_TALENT)) {
    await selfSay([`.learn ${SHADOW_WEAVING_TALENT}`]);
    await sleep(1000);
    if (!isKnown(SHADOW_WEAVING_TALENT)) throw new Error("Shadow Weaving 15332 is not known after .learn");
  }
  // 15258 left from an earlier segment would show in the rows; it lasts 15 s.
  if (kind !== "weaving") await sleep(auraIds().includes(SHA_AURA.shadowWeaving) ? 16_000 : 0);
  await selfSay([".gm off"]);
  goXyz({ x: session.spot[0], y: session.spot[1], z: session.spot[2] }, { map: session.map!, o: session.spot[3] });
  await sleep(2500);
  const buffs = new Buffs(BUFF_LIST, GCD_SPELL, session.A);
  await buffs.keep();
  await target(session.A);
  if (f.buffs.length === 0) f.buffs = [...buffs.held!].sort((a, b) => a - b);
  else if ([...buffs.held!].sort((a, b) => a - b).join(" ") !== f.buffs.join(" ")) throw new Error(`the held buffs ${buffs.held!.join(" ")} differ from the fixture's ${f.buffs.join(" ")}`);
  waitFor(freeCode(GCD_SPELL), 20_000);
  await sleep(1500);
  markPackets();
  drain();
  merger = new GoMerger(player);
  const segment: ShaSegment = { kind, fromT: Number(lua("return GetTime()")[0]), toT: 0, casts: 0 };
  let stopped: string | undefined;
  try {
    if (kind === "costs") {
      for (const id of SHA_KIT) {
        if (id === SHA.dispersion) continue; // no cost (Spell.dbc 0 %)
        waitFor("UnitPower('player', 0) == UnitPowerMax('player', 0)", 180_000);
        f.rows.push(...take());
        const [max] = lua("return UnitPowerMax('player', 0)") as [number];
        const cast = castAndWait(id, player);
        if (!cast.go) throw new Error(`spell ${id} did not go off; UI errors: ${cast.errors.join("; ") || "none"}`);
        f.costs.push({ spell: id, max, go: cast.go.power, start: cast.start?.power ?? null, castMs: cast.start && cast.start.castMs > 0 ? cast.start.castMs : null });
        segment.casts++;
        f.rows.push(...take());
      }
    } else {
      const minutes = Number(flag("minutes") ?? (kind === "rotation" ? 15 : 3));
      const end = Date.now() + minutes * 60_000;
      let step = 0, failures: string[] = [];
      while (Date.now() < end) {
        const before = buffs.refreshes.length;
        await buffs.keep();
        if (buffs.refreshes.length !== before) await target(session.A);
        const v = lua(STATE_CODE);
        const [embrace, dispersed, touch, pain, plague, mana, manaMax, health, healthMax] = v as [boolean, boolean, boolean, boolean, boolean, number, number, number, number];
        const ready = new Set(SHA_KIT.filter((_, i) => v[10 + i] === true));
        if (health / healthMax < 0.4) { stopped = `health ${health} / ${healthMax}`; break; }
        const spell = nextShadow({ embrace, dispersed, touch, pain, plague, ready, manaPct: (mana / manaMax) * 100, healthPct: (health / healthMax) * 100, step });
        if (spell === null) { await sleep(400); continue; }
        const cast = castAndWait(spell, player);
        if (!cast.go) {
          const error = cast.errors.join("; ") || "no UI error";
          f.refusals.push({ t: Number(lua("return GetTime()")[0]), spell, error });
          failures.push(`${spell}: ${error}`);
          if (failures.length >= 10) throw new Error(`10 casts in a row did not go off:\n${failures.join("\n")}`);
          await sleep(500);
          continue;
        }
        failures = [];
        step++;
        segment.casts++;
        if (step % 25 === 0) {
          f.rows.push(...take());
          f.buffRefreshes.push(...buffs.refreshes.splice(0));
          save(f);
          console.log(kind, step, "casts", f.rows.length, "rows");
        }
      }
    }
  } finally {
    await sleep(4000); // the last ticks and procs
    try { f.rows.push(...take()); } catch (e) { stopped ??= `the last rows were lost: ${String(e).split("\n")[0]}`; }
    segment.toT = Number(lua("return GetTime()")[0]);
    f.segments.push(segment);
    f.buffRefreshes.push(...buffs.refreshes.splice(0));
    save(f);
    merger = undefined;
  }
  console.log(JSON.stringify({ kind, stopped, casts: segment.casts, rows: f.rows.length, refusals: f.refusals.length, pending: 0 }, null, 1));
}

async function readNow(snap: SnapshotFile): Promise<Now> {
  const recordedUnits = snap.changes.filter((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.guid !== undefined).map((c) => c.guid!);
  const seen = new Set(objects().map((o) => o.guid));
  const learned = snap.changes.filter((c): c is Extract<Change, { kind: "learn" }> => c.kind === "learn").map((c) => c.spell);
  const p = position();
  return { units: recordedUnits.filter((g) => seen.has(g)), auras: auraIds(), known: learned.filter(isKnown), spot: { map: p.map, x: p.x, y: p.y, z: p.z } };
}

/** `restore`: undoList (twice at most), Shadow Weaving learned again, then the select; the snapshot removed and the lock released. */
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
  checkPlayer();
  const sent: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const todo = undoList(snap, await readNow(snap));
    if (!isKnown(SHADOW_WEAVING_TALENT)) todo.push(`.learn ${SHADOW_WEAVING_TALENT}`);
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
  const left = undoList(snap, await readNow(snap));
  await selfSay([".save", ".gm off"]);
  await sleep(3000);
  const spells = spellSelect(snap.guidLow);
  const differences = [...(spells !== snap.selects ? [`character_spell: ${snap.selects} → ${spells}`] : []), ...left.map((x) => `still to do: ${x}`),
    ...(isKnown(SHADOW_WEAVING_TALENT) ? [] : ["Shadow Weaving 15332 is not known"])];
  console.log(JSON.stringify({ sent, differences }, null, 1));
  if (differences.length > 0) throw new Error(`not restored (the snapshot is kept at ${SHA_SNAPSHOT_PATH}):\n${differences.join("\n")}`);
  rmSync(SHA_SNAPSHOT_PATH);
  if (existsSync(SESSION_PATH)) rmSync(SESSION_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

if (import.meta.main) {
  const [command, arg] = process.argv.slice(2);
  const kinds: ShaSegmentKind[] = ["costs", "rotation", "weaving"];
  const kindOf = (x: string | undefined): ShaSegmentKind => { if (!kinds.includes(x as ShaSegmentKind)) throw new Error(`usage: … ${command} costs|rotation|weaving`); return x as ShaSegmentKind; };
  const run = command === "setup" ? setup() : command === "units" ? units() : command === "capture" ? capture(kindOf(arg)) : command === "restore" ? restore()
    : Promise.reject(new Error("usage: node tools/parity-shadow.ts setup|units|capture <kind>|restore"));
  run.catch((e: unknown) => { console.error(e instanceof Error ? e.stack ?? e.message : e); process.exit(1); });
}
