// The drive both parity tools share (tools/parity-spells.ts, stage S1b2; tools/parity-dk.ts, stage S2b): the page through
// `node tools/agent.ts` (its Lua, chat, waits and packet log) and the buffs a long capture holds. Taken out of
// parity-spells.ts unchanged, except that the buff list and the GCD spell are the caller's (Buffs) and the packet log's
// reads call one hook (onPackets) for a capture's merger. This module reads no credentials, and the worldserver's
// configuration only by single keys (readConfig, moved here from parity-dk.ts in stage S3b).

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** One `node tools/agent.ts` command; its JSON answer. A failed command (non-zero exit) throws with its message. */
export function agent(args: string[], timeoutMs = 60_000): Record<string, unknown> {
  // The process gets its own limit beyond the gateway's (agent.ts waits timeoutMs + 5 s): a hung agent must not hang the tool.
  const out = execFileSync("node", ["tools/agent.ts", ...args, "--timeout", String(timeoutMs)], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout: timeoutMs + 30_000 });
  return JSON.parse(out) as Record<string, unknown>;
}
export function lua(code: string): unknown[] {
  const answer = agent(["lua", code]) as { ok: boolean; values?: unknown[]; error?: string };
  if (!answer.ok) throw new Error(`lua failed: ${answer.error ?? "no error text"}\n${code}`);
  return answer.values ?? [];
}
/** `agent.ts wait` answers { ok: false } when the condition did not come true in time (Automation.ts l.481). */
export function waitFor(condition: string, timeoutMs: number): void {
  const answer = agent(["wait", condition], timeoutMs) as { ok: boolean };
  if (!answer.ok) throw new Error(`timed out after ${timeoutMs} ms waiting for: ${condition}`);
}
export const say = (commands: string[]) => lua(commands.map((c) => `SendChatMessage(${JSON.stringify(c)}, "SAY")`).join(" "));
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const guidOf = (unit: string): bigint | undefined => { const g = lua(`return UnitGUID('${unit}')`)[0]; return typeof g === "string" ? BigInt(g) : undefined; };
export function playerGuid(): bigint {
  const guid = guidOf("player");
  if (guid === undefined) throw new Error("UnitGUID('player') is nil: not in the world");
  return guid;
}
/** No cast, no channel, no GCD (the client's: it starts when the cast is sent, src/world/Casting.ts `sent`), read on `gcdSpell`. */
export const freeCode = (gcdSpell: number): string =>
  `not UnitCastingInfo('player') and not UnitChannelInfo('player') and select(2, GetSpellCooldown((GetSpellInfo(${gcdSpell})))) == 0`;

// ------------------------------------------------------------------ the page's packet log

/**
 * The page's packet log keeps this many entries (src/browser/Automation.ts l.127) and cuts each payload (packetKeep, l.83–89):
 * SMSG_UPDATE_OBJECT and SMSG_COMPRESSED_UPDATE_OBJECT at 64 KiB, every other opcode at 4096 bytes.
 */
export const PACKET_LOG = 3000;

/**
 * One entry of the page's packet log (src/browser/Automation.ts l.127, l.157–169). `t` is the page's receive time in ms
 * (`Math.round(performance.now())`, set by Log.push, l.73, inside the session's packet observer, which runs as the packet
 * is read off the connection, before its handler, src/net/WorldSession.ts l.293–295): the parity tools' clock (parity-dk.ts ServerClock). Optional here, as S1b2's
 * code and tests do not read it.
 */
export interface PacketEntry { seq: number; t?: number; dir: "in" | "out"; opcode: string; size: number; hex: string }
export interface Received { opcode: string; hex: string }
/** A received packet with its place in the log and its receive time (`at`, the entry's `t`). */
export interface TimedPacket { seq: number; at: number; opcode: string; hex: string }
export interface PacketAnswer { last: number; entries: PacketEntry[] }

/** The log's entries of these opcodes the server sent after `since`, checked: lost packets are an error, never a gap. */
function kept(answer: PacketAnswer, since: number, opcodes: readonly string[]): PacketEntry[] {
  if (answer.last - since > PACKET_LOG) throw new Error(`${answer.last - since} packets since ${since}: the page's log keeps ${PACKET_LOG}, some are lost`);
  const out: PacketEntry[] = [];
  for (const p of answer.entries) {
    if (p.seq <= since || p.dir !== "in" || !opcodes.includes(p.opcode)) continue;
    if (p.hex.length !== p.size * 2) throw new Error(`${p.opcode} #${p.seq}: ${p.size} bytes, the log kept ${p.hex.length / 2}`);
    out.push(p);
  }
  return out;
}

/**
 * The server's packets of these opcodes from an `agent.ts packets --since <since>` answer (src/browser/Automation.ts
 * Log.since, l.77–81). Lost packets are an error, never a gap: more than PACKET_LOG since `since` (the log dropped
 * the oldest), or a payload cut by the log (packetKeep, l.83–89: 64 KiB for update objects, 4096 bytes for the rest).
 */
export function received(answer: PacketAnswer, since: number, opcodes: readonly string[]): Received[] {
  return kept(answer, since, opcodes).map((p) => ({ opcode: p.opcode, hex: p.hex }));
}

/** As `received`, each packet with its log position and receive time; an entry without a time is an error. */
export function receivedTimed(answer: PacketAnswer, since: number, opcodes: readonly string[]): TimedPacket[] {
  return kept(answer, since, opcodes).map((p) => {
    if (typeof p.t !== "number") throw new Error(`${p.opcode} #${p.seq} has no receive time t in the page's log`);
    return { seq: p.seq, at: p.t, opcode: p.opcode, hex: p.hex };
  });
}

let packetsSince = 0;
let hook: ((answer: PacketAnswer, since: number) => void) | undefined;
/** The packet log's position now: what comes after it belongs to the next cast. */
export function markPackets(): void {
  const state = agent(["state"]) as { logs?: { packets?: number } };
  if (typeof state.logs?.packets !== "number") throw new Error("agent state has no packet log position");
  packetsSince = state.logs.packets;
}
/**
 * The hook every read of the log calls with the whole answer, whatever the caller asked (S1b2's GoMerger takes every
 * SMSG_SPELL_GO through it). One at a time; undefined removes it.
 */
export function onPackets(fn: ((answer: PacketAnswer, since: number) => void) | undefined): void { hook = fn; }
function readLog(): { answer: PacketAnswer; since: number } {
  const answer = agent(["packets", "--since", String(packetsSince), "--limit", String(PACKET_LOG)]) as unknown as PacketAnswer;
  const since = packetsSince;
  hook?.(answer, since);
  packetsSince = answer.last;
  return { answer, since };
}
/** The server's packets of these opcodes since the last read (or markPackets). */
export function packetsOf(opcodes: readonly string[]): Received[] {
  const { answer, since } = readLog();
  return received(answer, since, opcodes);
}
/** As packetsOf, with each packet's log position and receive time. */
export function timedPacketsOf(opcodes: readonly string[]): TimedPacket[] {
  const { answer, since } = readLog();
  return receivedTimed(answer, since, opcodes);
}

// ------------------------------------------------------------------ the buffs

/** Lua: the ids among `ids` that are missing on the player or end within `marginS` seconds (a permanent one, duration 0, never ends). */
export const buffsDue = (ids: readonly number[], marginS: number): string => `local due = {} for _, want in ipairs({ ${ids.join(", ")} }) do
  local ok = false
  for i = 1, 40 do
    local name, _, _, _, _, d, x, _, _, _, id = UnitBuff('player', i)
    if not name then break end
    if id == want then ok = d == 0 or x - GetTime() > ${marginS} break end
  end
  if not ok then due[#due + 1] = want end
end return table.concat(due, ' ')`;
export const dueOf = (ids: readonly number[], marginS: number): number[] => String(lua(buffsDue(ids, marginS))[0] ?? "").split(" ").filter(Boolean).map(Number);

/**
 * The buffs held through a long capture. `.aura` gives a buff its full duration (Aura::TryRefreshStackOrCreate,
 * cs_misc.cpp l.651–672), so a short one runs out: Horn of Winter 57623 lasts 2 min. Not every buff of the list is held:
 * all are applied with the player as caster, and one caster's Greater Blessings replace each other (the setup's last,
 * Wisdom 48938, stays; seen live: no 25898, no 48934). So the held set is what a full re-apply leaves, read after the
 * first one; whenever one of it is missing or ends within 20 s, the whole list is applied again in the setup's order
 * (the same end state). `.aura` acts on the selection (getSelectedUnit), so the target is unselected for it and
 * selected again after.
 *
 * `list` is the setup's buff list in its order (specOf(cls, role).self + RAID_BUFFS); `gcdSpell` the spell whose
 * cooldown shows the client's GCD (freeCode); `dummy` the unit's GUID (hex, no 0x) selected again after, or undefined to
 * leave the target cleared (stage S3b: the druid targets each member before each cast, parity-druid.ts).
 */
export class Buffs {
  held: number[] | undefined;
  readonly refreshes: { t: number; due: number[] }[] = [];
  readonly list: readonly number[];
  readonly gcdSpell: number;
  readonly dummy: string | undefined;
  constructor(list: readonly number[], gcdSpell: number, dummy: string | undefined) { this.list = list; this.gcdSpell = gcdSpell; this.dummy = dummy; }
  /** Ids of the list up on the player now. */
  up(): number[] { const missing = new Set(dueOf(this.list, -1e9)); return this.list.filter((id) => !missing.has(id)); }
  async keep(): Promise<void> {
    const due = this.held ? dueOf(this.held, 20) : this.list;
    if (due.length === 0) return;
    waitFor(freeCode(this.gcdSpell), 15_000);
    lua("ClearTarget()");
    await sleep(300);
    if (guidOf("target") !== undefined) throw new Error("the target did not clear: .aura would not land on the player");
    say(this.list.map((id) => `.aura ${id}`));
    await sleep(1500);
    const up = this.up();
    if (this.held && this.held.some((id) => !up.includes(id))) throw new Error(`after a re-apply the held buffs ${this.held.join(" ")} are not all up: ${up.join(" ")}`);
    this.held ??= up;
    this.refreshes.push({ t: Number(lua("return GetTime()")[0]), due: [...due] });
    if (this.dummy === undefined) return;
    agent(["camera", "--at", this.dummy, "--face"]);
    agent(["click-unit", this.dummy]);
    await sleep(300);
    if (guidOf("target") !== BigInt(`0x${this.dummy}`)) throw new Error(`the dummy 0x${this.dummy} is not targeted again after the buffs`);
  }
}

// ------------------------------------------------------------------ the worldserver's configuration

const CONTAINER = "wotlk-browser-ac-worldserver";
const DIST = ".pb-build/src/server/apps/worldserver/worldserver.conf.dist";
/**
 * The worldserver's values a parity tool assumes, each read by its key only (never the file): `keys` maps a name to its config
 * key. Taken out of tools/parity-dk.ts unchanged (stage S3b). AzerothCore's environment override (AC_ + the key in capitals,
 * dots as underscores) wins over the container's worldserver.conf, and the file over the `.dist` default.
 */
export function readConfig<K extends string>(keys: Record<K, string>): Record<K, { value: number; from: string }> {
  const sh = (cmd: string) => { try { return execFileSync("docker", ["exec", CONTAINER, "sh", "-c", cmd], { encoding: "utf8" }); } catch { return ""; } };
  const dir = ["/azerothcore/env/dist/etc", "/azerothcore/etc"].find((d) => sh(`test -f ${d}/worldserver.conf && echo yes`).trim() === "yes");
  if (!dir) throw new Error(`no worldserver.conf in ${CONTAINER} under /azerothcore/env/dist/etc or /azerothcore/etc: find the mount with docker inspect`);
  const value = (line: string) => Number(line.split("=")[1]!.trim().replace(/^"|"$/g, ""));
  const out = {} as Record<K, { value: number; from: string }>;
  for (const [name, key] of Object.entries(keys) as [K, string][]) {
    const pattern = `^${key.replace(/\./g, "\\.")} *=`;
    // AzerothCore's environment override (AC_ + the key in capitals, dots as underscores) wins over the file.
    const env = `AC_${key.replace(/\./g, "_").toUpperCase()}`;
    const fromEnv = sh(`printenv ${env}`).trim();
    if (fromEnv) { out[name] = { value: Number(fromEnv), from: env }; continue; }
    const line = sh(`grep -E '${pattern}' ${dir}/worldserver.conf`).trim().split("\n")[0] ?? "";
    if (line) { out[name] = { value: value(line), from: `${dir}/worldserver.conf` }; continue; }
    const dist = readFileSync(DIST, "utf8").split("\n").find((l) => new RegExp(pattern).test(l));
    if (!dist) throw new Error(`${key} is neither in the worldserver's config nor in ${DIST}`);
    out[name] = { value: value(dist), from: `${DIST} (default)` };
  }
  return out;
}
