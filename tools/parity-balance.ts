// The Balance Druid's check against the AzerothCore reference server (docs/superpowers/plans/2026-12-18-balance-druid-parity.md):
// Paritybal (a Night Elf druid like Yegos, made with tools/parity-create.sh and tools/parity-character.ts setup druid:ranged) casts at a
// Heroic Training Dummy 31146 (level 83) on GM Island through the reference client's real cast path (CastSpellByID), and the tool stores
// what the server reported through the combat log (S1b2's collector, tools/parity-spells.ts collectorFor) with SMSG_SPELL_GO's misses and
// clock (GoMerger). The reference server is shared: setup takes tools/parity-lock.ts's lock, restore releases it.
//   node tools/parity-balance.ts setup          the lock, the snapshot, the kit learned, the buffs, Moonkin Form, GM Island, the dummy
//   node tools/parity-balance.ts exact          costs at full mana, cast times, Starfall's cooldown → paritybal-exact.json
//   node tools/parity-balance.ts stats [--casts n]   the program with .cheat power (resumable) → paritybal-stats.json
//   node tools/parity-balance.ts restore        the dummy, .cheat power, the auras and spells the session added, the spot; the lock released
// One browser tab, in the world as Paritybal (GM level 3), with the preview servers gateway (--test-login --agent) and web. Everything
// goes through `node tools/agent.ts` (tools/parity-drive.ts); run with `node --env-file=<the main checkout's .env>` so that agent.ts finds
// the gateway (this tool reads no configuration or credentials itself).

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import {
  agent, Buffs, clickUnit, freeCode, guidOf, lua, markPackets, onPackets, packetsOf, placeDummy, playerGuid, received, say, sleep, waitFor, type Received,
} from "./parity-drive.ts";
import { position } from "./parity-dk.ts";
import { lockHolder, releaseLock, takeLock } from "./parity-lock.ts";
import { newSnapshot, recordChange, undoList, type Change, type Now, type Snapshot } from "./parity-priest.ts";
import { decodeSpellGo, decodeSpellStart, parseRows, type Row } from "./parity-spells-decode.ts";
import { castOf, collectorFor, DRAIN, DRAIN_ERRORS, GoMerger, kitCheckFor, kitGaps } from "./parity-spells.ts";

export const BAL = {
  wrath: 48461, starfire: 48465, moonfire: 48463, insectSwarm: 48468, starfall: 53201, faerieFire: 770, forceOfNature: 33831, moonkinForm: 24858,
} as const;
/** The auras the program reads: the Eclipses (DRU l.72–73), Clearcasting 16870 (Omen of Clarity), the player's debuffs on the dummy. */
export const BAL_AURA = { lunar: 48518, solar: 48517, clearcasting: 16870, faerieFire: 770, insectSwarm: 48468, moonfire: 48463, moonkinForm: 24858 } as const;
/** The kit the capture casts (specs.ts KITS `druid:ranged`'s Balance spells; plan "The capture"). */
export const BAL_KIT: readonly number[] = [BAL.wrath, BAL.starfire, BAL.moonfire, BAL.insectSwarm, BAL.starfall, BAL.faerieFire, BAL.forceOfNature];
export const DUMMY_ENTRY = 31146;
/** 20 yd: inside every kit spell's 30 yd (36 with Nature's Reach) and Starfall's 30 yd radius, as S1b2's mage. */
export const DISTANCE = 20;

/** What the program decides on. */
export interface BalState { lunar: boolean; solar: boolean; faerieFire: boolean; insectSwarm: boolean; moonfire: boolean; starfallReady: boolean; forceReady: boolean }
/**
 * The program (plan "The capture", the guide's rotation of server/rotations/balance-druid.json): Faerie Fire, Insect Swarm, Moonfire when
 * the dummy lacks the player's; Force of Nature and Starfall when ready; Starfire in Lunar Eclipse, Wrath in Solar; without an Eclipse the
 * spell of the last one seen (`last`: Wrath before the first). Pure.
 */
export function nextBalance(s: BalState, last: "lunar" | "solar" | undefined, force: boolean): number {
  if (!s.faerieFire) return BAL.faerieFire;
  if (force && s.forceReady) return BAL.forceOfNature;
  if (s.starfallReady) return BAL.starfall;
  if (!s.insectSwarm) return BAL.insectSwarm;
  if (!s.moonfire) return BAL.moonfire;
  if (s.lunar) return BAL.starfire;
  if (s.solar) return BAL.wrath;
  return last === "lunar" ? BAL.starfire : BAL.wrath;
}

// ------------------------------------------------------------------ the drive

const OUT = "tests/fixtures/spells";
const STATE_DIR = join(tmpdir(), "wotlk-reference");
export const BAL_SNAPSHOT_PATH = join(STATE_DIR, "paritybal-before.json");
const GCD_SPELL = BAL.wrath;
const COLLECTOR = collectorFor(GCD_SPELL);
const FREE = freeCode(GCD_SPELL);
const BUFFS = [...RAID_BUFFS];

interface SnapshotFile extends Snapshot { dummy?: string }
const readSnapshot = (): SnapshotFile | undefined => (existsSync(BAL_SNAPSHOT_PATH) ? JSON.parse(readFileSync(BAL_SNAPSHOT_PATH, "utf8")) as SnapshotFile : undefined);
function writeSnapshot(s: SnapshotFile): void { mkdirSync(STATE_DIR, { recursive: true }); writeFileSync(BAL_SNAPSHOT_PATH, `${JSON.stringify(s, null, 1)}\n`); }
function record(change: Change): void {
  const s = readSnapshot();
  if (!s) throw new Error(`no snapshot at ${BAL_SNAPSHOT_PATH}: run setup first`);
  writeSnapshot({ ...s, ...recordChange(s, change) });
}
const sameDir = (a: string, b: string) => resolve(a).replace(/\\/g, "/").toLowerCase() === resolve(b).replace(/\\/g, "/").toLowerCase();
function needLock(): void {
  const held = lockHolder();
  if (!held || !sameDir(held.worktree, process.cwd())) throw new Error(`the lock is not this worktree's (${held ? `${held.worktree}, ${held.task}` : "free"}): run setup first`);
}

const drain = (): Row[] => parseRows(String(lua(DRAIN)[0] ?? ""));
const auraIds = (): number[] => String(lua("local out = {} for _, f in ipairs({ UnitBuff, UnitDebuff }) do for i = 1, 40 do local n, _, _, _, _, _, _, _, _, _, id = f('player', i) if not n then break end out[#out + 1] = id end end return table.concat(out, ' ')")[0] ?? "").split(" ").filter(Boolean).map(Number);
const isKnown = (id: number): boolean => { const v = lua(`return IsSpellKnown(${id})`)[0]; return v === 1 || v === true; };
const has = (unit: "player" | "target", id: number, mine = false): boolean => lua(`return ParitySpells.has('${unit}', ${id}, ${mine})`)[0] === true;
const mana = (): [number, number] => lua("return UnitPower('player', 0), UnitPowerMax('player', 0)") as [number, number];
const names = (): Record<number, string> => {
  const values = lua(`return ${BAL_KIT.map((id) => `(GetSpellInfo(${id}))`).join(", ")}`);
  return Object.fromEntries(BAL_KIT.map((id, i) => [id, String(values[i])]));
};
async function clearTarget(): Promise<void> {
  lua("ClearTarget()");
  await sleep(300);
  if (guidOf("target") !== undefined) throw new Error("the target did not clear: a GM command would act on the selection");
}
async function selfSay(commands: readonly string[]): Promise<void> {
  await clearTarget();
  for (const text of commands) { say([text]); await sleep(500); }
}
function dummyOf(): string {
  const d = readSnapshot()?.dummy;
  if (!d) throw new Error("no dummy in the snapshot: run setup first");
  return d;
}
async function targetDummy(): Promise<void> {
  const d = dummyOf();
  if (guidOf("target") === BigInt(`0x${d}`)) return;
  agent(["camera", "--at", d, "--face"]);
  if (!await clickUnit(d)) throw new Error(`the dummy 0x${d} is not targeted`);
}

/** The capture's merger: while one runs, every packet read feeds it its SMSG_SPELL_GOs (S1b2's GoMerger). */
let merger: GoMerger | undefined;
onPackets((answer, since) => merger?.received(received(answer, since, ["SMSG_SPELL_GO"])));
async function startCapture(player: bigint): Promise<void> {
  waitFor(FREE, 15_000);
  await sleep(3000);
  markPackets();
  drain();
  merger = new GoMerger(player);
}
function take(): Row[] {
  if (!merger) throw new Error("take() outside a capture");
  const rows = drain();
  packetsOf([]);
  return merger.rows(rows);
}

const CAST_OPCODES = ["SMSG_SPELL_START", "SMSG_SPELL_GO"] as const;
interface Cast { start: ReturnType<typeof decodeSpellStart> | undefined; go: ReturnType<typeof decodeSpellGo> | undefined; errors: string[]; packets: Received[] }
/**
 * One cast through CastSpellByID until the player is free again. Force of Nature is aimed at a spot (TARGET_FLAG_DEST_LOCATION): the
 * reference client's click on the dummy while it is aimed gives it the ground point under the pointer (src/browser/main.ts click,
 * Spells.castAt).
 */
async function castAndWait(id: number, player: bigint, freeMs = 15_000): Promise<Cast> {
  lua(`ParitySpells.errors = {} CastSpellByID(${id})`);
  if (id === BAL.forceOfNature) {
    await sleep(200);
    const aiming = lua("return SpellIsTargeting()")[0];
    if (aiming === true || aiming === 1) {
      const d = dummyOf();
      agent(["camera", "--at", d, "--face"]);
      agent(["click-unit", d]);
      await sleep(300);
      // The click gives the target back: the dummy again.
      await targetDummy();
    }
  }
  waitFor(FREE, freeMs);
  const packets = packetsOf([...CAST_OPCODES]);
  const { start, go } = castOf(packets, player, id);
  const errors = go ? [] : String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
  return { start, go, errors, packets };
}

async function setup(): Promise<void> {
  takeLock("Balance Druid parity capture");
  lua(COLLECTOR);
  const name = String(lua("return UnitName('player')")[0]);
  if (name !== "Paritybal") throw new Error(`in the world as ${name}, not Paritybal`);
  let snap = readSnapshot();
  if (snap && !sameDir(snap.worktree, process.cwd())) throw new Error(`the snapshot at ${BAL_SNAPSHOT_PATH} is ${snap.worktree}'s`);
  if (!snap) {
    const p = position();
    snap = newSnapshot({ spot: { map: p.map, x: p.x, y: p.y, z: p.z, o: p.facing }, auras: auraIds(), kit: BAL_KIT.filter(isKnown), group: [], bots: [] });
    writeSnapshot(snap);
  }
  await selfSay([".gm off", ".cheat god off"]);
  // The kit at its level-80 ranks: parity-character.ts setup gives talents and glyphs, no trainer ranks (S1b2's setup).
  const unknown = BAL_KIT.filter((id) => !isKnown(id));
  for (const id of unknown) record({ kind: "learn", spell: id });
  if (unknown.length > 0) { await selfSay(unknown.map((id) => `.learn ${id}`)); await sleep(1500); }
  const gaps = kitGaps(String(lua(kitCheckFor(BAL_KIT))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
  // GM Island: nothing else in Starfall's 30 yd.
  const here = position();
  if (here.map !== 1 || Math.hypot(here.x - 16226.2, here.y - 16257) > 200) { await selfSay([".tele GMIsland"]); await sleep(8000); }
  // The buffs, then Moonkin Form through the client (its passives as the server gives them).
  await selfSay(BUFFS.map((id) => `.aura ${id}`));
  await sleep(1000);
  if (!auraIds().includes(BAL.moonkinForm)) {
    lua(`CastSpellByID(${BAL.moonkinForm})`);
    await sleep(2000);
    if (!auraIds().includes(BAL.moonkinForm)) throw new Error(`Moonkin Form did not come; UI errors: ${String(lua(DRAIN_ERRORS)[0] ?? "")}`);
  }
  if (!snap.dummy) {
    record({ kind: "unit", entry: DUMMY_ENTRY });
    const { guid, distance } = await placeDummy(DUMMY_ENTRY, DISTANCE);
    const s = readSnapshot()!;
    const open = s.changes.find((c): c is Extract<Change, { kind: "unit" }> => c.kind === "unit" && c.guid === undefined);
    if (open) open.guid = guid;
    writeSnapshot({ ...s, dummy: guid });
    console.log(JSON.stringify({ dummy: guid, distance }));
  }
  await targetDummy();
  console.log(JSON.stringify({ lock: lockHolder(), learned: unknown, auras: auraIds(), target: lua("return UnitName('target'), UnitLevel('target')"), names: names() }, null, 1));
}

/** The program's state in one call. */
const STATE = `local P = ParitySpells
  local function ready(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  return P.has('player', ${BAL_AURA.lunar}), P.has('player', ${BAL_AURA.solar}), P.has('target', ${BAL_AURA.faerieFire}, true),
    P.has('target', ${BAL_AURA.insectSwarm}, true), P.has('target', ${BAL_AURA.moonfire}, true), ready(${BAL.starfall}), ready(${BAL.forceOfNature}),
    P.has('player', ${BAL_AURA.moonkinForm})`;
function readState(): BalState & { moonkin: boolean } {
  const v = lua(STATE).map((x) => x === true || x === 1);
  return { lunar: v[0]!, solar: v[1]!, faerieFire: v[2]!, insectSwarm: v[3]!, moonfire: v[4]!, starfallReady: v[5]!, forceReady: v[6]!, moonkin: v[7]! };
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

/** `exact`: each kit spell once at full mana (again when Clearcasting was up), Starfall's cooldown, the cast bars. */
async function exact(): Promise<void> {
  needLock();
  lua(COLLECTOR);
  const player = playerGuid();
  await selfSay([".cheat power off"]);
  await targetDummy();
  const buffs = new Buffs(BUFFS, GCD_SPELL, dummyOf());
  await buffs.keep();
  await targetDummy();
  const spellNames = names();
  await startCapture(player);
  const rows: Row[] = [];
  const casts: { spell: number; start: number | null; go: number | null; castMs: number | null; gcdMs: number | null; clearcasting: boolean; max: number; cooldown?: [number, number] }[] = [];
  for (const id of [BAL.wrath, BAL.starfire, BAL.moonfire, BAL.insectSwarm, BAL.faerieFire, BAL.starfall, BAL.forceOfNature]) {
    for (let attempt = 0; attempt < 4; attempt++) {
      waitFor("UnitPower('player', 0) == UnitPowerMax('player', 0)", 180_000);
      await buffs.keep();
      await targetDummy();
      waitFor(FREE, 15_000);
      const clearcasting = has("player", BAL_AURA.clearcasting), [, max] = mana();
      rows.push(...take());
      const cast = await castAndWait(id, player);
      if (!cast.go) throw new Error(`spell ${id} did not go off (no SMSG_SPELL_GO); UI errors: ${cast.errors.join("; ") || "none"}`);
      const mine = take();
      rows.push(...mine);
      const done = mine.find((r) => r.kind === "succeeded" && r.name === spellNames[id]);
      const cd = lua(`local s, d = GetSpellCooldown(${id}) return s, d, GetTime()`) as [number, number, number];
      casts.push({
        spell: id, start: cast.start?.power ?? null, go: cast.go.power, castMs: cast.start && cast.start.castMs > 0 ? cast.start.castMs : null,
        gcdMs: done?.kind === "succeeded" ? done.gcdMs : null, clearcasting, max, cooldown: [Math.round(cd[1] * 1000), Math.round((cd[2] - cd[0]) * 1000)],
      });
      if (!clearcasting) break;
    }
  }
  await sleep(4000);
  rows.push(...take());
  writeFileSync(`${OUT}/paritybal-exact.json`, `${JSON.stringify({ source: "AzerothCore reference server via the reference client (tools/parity-balance.ts exact)", taken: new Date().toISOString(), distance: DISTANCE, names: spellNames, buffs: buffs.held, buffRefreshes: buffs.refreshes, casts, rows }, null, 1)}\n`);
  console.log(`${OUT}/paritybal-exact.json`, casts.length, "casts", rows.length, "rows");
}

interface StatsFixture { casts: number; buffs?: number[]; buffRefreshes: { t: number; due: number[] }[]; rows: Row[]; last?: "lunar" | "solar"; [key: string]: unknown }

/** `stats [--casts n]`: the program with `.cheat power` (no cost, full mana; Spell.cpp l.5515), written every 50 casts. */
async function stats(): Promise<void> {
  needLock();
  const file = `${OUT}/paritybal-stats.json`;
  const fixture: StatsFixture = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")) as StatsFixture
    : { source: "AzerothCore reference server via the reference client (tools/parity-balance.ts stats)", taken: new Date().toISOString(), distance: DISTANCE, names: names(), casts: 0, buffRefreshes: [], rows: [] };
  const target = Number(flag("casts") ?? 1000);
  const force = !process.argv.includes("--no-force");
  lua(COLLECTOR);
  const player = playerGuid();
  record({ kind: "cheatPower" });
  await selfSay([".cheat power on"]);
  try {
    await targetDummy();
    const buffs = new Buffs(BUFFS, GCD_SPELL, dummyOf());
    await buffs.keep();
    await targetDummy();
    fixture.buffs ??= buffs.held!;
    await startCapture(player);
    let step = fixture.casts, failures: string[] = [];
    while (step < target) {
      await buffs.keep();
      const s = readState();
      if (!s.moonkin) throw new Error("Moonkin Form is gone");
      if (s.lunar) fixture.last = "lunar"; else if (s.solar) fixture.last = "solar";
      const id = nextBalance(s, fixture.last, force);
      const cast = await castAndWait(id, player);
      if (!cast.go) {
        failures.push(`${id}: ${cast.errors.join("; ") || "no UI error"}`);
        if (failures.length >= 10) throw new Error(`10 casts in a row did not go off:\n${failures.join("\n")}`);
        if (guidOf("target") !== BigInt(`0x${dummyOf()}`)) await targetDummy();
        await sleep(250);
        continue;
      }
      failures = [];
      step++;
      if (step % 50 === 0 || step === target) {
        if (step === target) await sleep(12_000); // the last casts' ticks, stars and procs
        fixture.rows.push(...take());
        fixture.casts = step;
        fixture.buffRefreshes.push(...buffs.refreshes.splice(0));
        writeFileSync(file, `${JSON.stringify(fixture)}\n`);
        console.log(step, "casts", fixture.rows.length, "rows");
      }
    }
  } finally {
    say([".cheat power off"]);
  }
}

async function readNow(snap: SnapshotFile): Promise<Now> {
  const units = snap.dummy && (agent(["objects", "--limit", "500"]) as { objects: { guid: string }[] }).objects.some((o) => o.guid === snap.dummy) ? [snap.dummy] : [];
  const learned = snap.changes.filter((c): c is Extract<Change, { kind: "learn" }> => c.kind === "learn").map((c) => c.spell);
  const p = position();
  return { units, auras: auraIds(), known: learned.filter(isKnown), spot: { map: p.map, x: p.x, y: p.y, z: p.z } };
}

/** `restore`: undoList line by line (twice at most); the snapshot removed and the lock released. */
async function restore(): Promise<void> {
  const snap = readSnapshot();
  const held = lockHolder();
  const mineLock = held !== undefined && sameDir(held.worktree, process.cwd());
  if (held && !mineLock) throw new Error(`the reference server is held by ${held.worktree} (${held.task}): not restoring`);
  if (!snap) { if (mineLock) releaseLock(); console.log("nothing to restore"); return; }
  lua(COLLECTOR);
  const sent: string[] = [];
  for (let pass = 0; pass < 2; pass++) {
    const todo = undoList(snap, await readNow(snap));
    if (todo.length === 0) break;
    for (const command of todo) {
      if (command.startsWith("@")) {
        const [who, ...rest] = command.slice(1).split(" ");
        if (!await clickUnit(who!)) throw new Error(`0x${who} not targeted`);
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
  await selfSay([".save"]);
  console.log(JSON.stringify({ sent, left }, null, 1));
  if (left.length > 0) throw new Error(`not restored (the snapshot is kept at ${BAL_SNAPSHOT_PATH}):\n${left.join("\n")}`);
  rmSync(BAL_SNAPSHOT_PATH);
  releaseLock();
  console.log("restored; snapshot removed, lock released");
}

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup, exact, stats, restore };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-balance.ts setup|exact|stats|restore");
  mkdirSync(OUT, { recursive: true });
  run().catch((e: unknown) => { console.error(e instanceof Error ? e.stack ?? e.message : e); process.exit(1); });
}
