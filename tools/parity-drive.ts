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

// ------------------------------------------------------------------ the sheet's reader (moved from parity-character.ts, stage S5b Task 33)

/**
 * The stats the server sends (UnitStat, UnitArmor, …; CR_ constants of the client's Lua) and the buffs the player holds as read (the
 * sheet is compared with exactly these). Taken out of tools/parity-character.ts's `read` unchanged (S5b Task 33 Step 2).
 */
export function readSheetStats(): { buffs: number[]; stats: Record<string, number> } {
  const values = lua(`local s={}
    s.level=UnitLevel('player') s.health=UnitHealthMax('player') s.mana=UnitPowerMax('player',0)
    for i=1,5 do local base,stat=UnitStat('player',i) s['stat'..i]=stat end
    local _,armor=UnitArmor('player') s.armor=armor
    local b,p,n=UnitAttackPower('player') s.ap=b+p+n
    local mn,mx,omn,omx=UnitDamage('player') s.minDamage=mn s.maxDamage=mx if omx and omx>0 then s.minOffDamage=omn s.maxOffDamage=omx end
    local rb,rp,rn=UnitRangedAttackPower('player') s.rap=rb+rp+rn
    s.sp=GetSpellBonusDamage(3) s.heal=GetSpellBonusHealing()
    s.meleeCrit=GetCritChance() s.spellCrit=GetSpellCritChance(3) s.rangedCrit=GetRangedCritChance()
    s.meleeHit=GetCombatRatingBonus(CR_HIT_MELEE) s.spellHit=GetCombatRatingBonus(CR_HIT_SPELL)
    local e1,e2=GetExpertise() s.expertise=e1 if omx and omx>0 and e2 then s.offExpertise=e2 end if UnitDefense then local db,dm=UnitDefense('player') s.defense=db+dm end s.defenseRating=GetCombatRatingBonus(CR_DEFENSE_SKILL)
    s.dodge=GetDodgeChance() s.parry=GetParryChance() s.block=GetBlockChance() if GetShieldBlock then s.blockValue=GetShieldBlock() end
    if GetManaRegen then local r1,r2=GetManaRegen() s.mp5Resting=r1*5 s.mp5Casting=r2*5 end
    local o={} for k,v in pairs(s) do o[#o+1]=k..'='..tostring(v) end return table.concat(o,';')`)[0] as string;
  const buffs = String(lua("local t={} for i=1,40 do local n,_,_,_,_,_,_,_,_,_,id=UnitBuff('player',i) if n then t[#t+1]=id end end return table.concat(t,',')")[0]).split(",").filter(Boolean).map(Number);
  const stats: Record<string, number> = {};
  for (const pair of values.split(";")) { const [k, v] = pair.split("="); stats[k!] = Number(v); }
  return { buffs, stats };
}

// ------------------------------------------------------------------ a dummy ahead (moved from parity-spells.ts, stage S5b Task 33)

/**
 * Where the player goes so that a unit at its spot is `distance` yd straight ahead: back along its facing (WoW's
 * orientation, forward is (cos o, sin o)). `.go xyz` with three values keeps the orientation (cs_go.cpp l.479).
 */
export function behind(p: { x: number; y: number; z: number; facing: number }, distance: number): { x: number; y: number; z: number } {
  return { x: p.x - distance * Math.cos(p.facing), y: p.y - distance * Math.sin(p.facing), z: p.z };
}

/**
 * A creature `entry` placed `distance` yd straight ahead of the player, faced and targeted; its GUID (hex, no 0x) and the camera's
 * distance to it. Taken out of tools/parity-spells.ts's setup unchanged (S5b Task 33): `.npc add temp` (cs_npc.cpp l.1309–1318) is a
 * TempSummon at the player's spot, never saved to acore_world.creature, unlike .npc add (l.217 on, SaveToDB); the player then steps back.
 */
export async function placeDummy(entry: number, distance: number): Promise<{ guid: string; distance: number | undefined }> {
  const state = agent(["state"]) as { player?: { position?: { x: number; y: number; z: number; facing: number } } };
  const p = state.player?.position;
  if (!p) throw new Error("no player position in agent state");
  const dummies = () => new Set(((agent(["objects", "--limit", "500"]) as { objects: { guid: string; entry?: number }[] }).objects)
    .filter((o) => o.entry === entry).map((o) => o.guid));
  const before = dummies();
  say([`.npc add temp ${entry}`]);
  await sleep(2000);
  const fresh = [...dummies()].filter((g) => !before.has(g));
  if (fresh.length !== 1) throw new Error(`expected one new creature ${entry} after .npc add temp, saw ${fresh.length}`);
  const dummy = fresh[0]!;
  const to = behind(p, distance);
  say([`.go xyz ${to.x.toFixed(3)} ${to.y.toFixed(3)} ${to.z.toFixed(3)}`]);
  await sleep(2500);
  const aimed = (agent(["camera", "--at", dummy, "--face"]) as { aimed?: { distance: number } }).aimed;
  await sleep(500);
  if (!await clickUnit(dummy)) throw new Error(`the target is not the new creature 0x${dummy}`);
  return { guid: dummy, distance: aimed?.distance };
}

/**
 * A unit (hex GUID, no 0x) targeted by a click, the camera on it first; a lost click is tried again, up to five times (NIGHT-REPORT
 * S2b: a click was lost). True when UnitGUID('target') is the unit.
 */
export async function clickUnit(guid: string): Promise<boolean> {
  for (let i = 0; i < 5; i++) {
    agent(["camera", "--at", guid]);
    try { agent(["click-unit", guid]); } catch { /* "not on the screen": the camera again */ }
    await sleep(400);
    if (guidOf("target") === BigInt(`0x${guid}`)) return true;
    await sleep(400);
  }
  return false;
}

/**
 * The dummy `guid` (hex, no 0x) selected and deleted. `.npc delete` removes the selected creature from the world database when it is a
 * saved one (cs_npc.cpp l.440–462, Creature::DeleteFromDB): only a dummy placeDummy made is ever selected for it. For that temp summon
 * (spawnId 0) DeleteFromDB returns at once (Creature.cpp l.1853–1857, an error line in the server log) and AddObjectToRemoveList takes it
 * out of the world. Taken out of tools/parity-spells.ts's done unchanged (S5b Task 33).
 */
export async function removeDummy(guid: string): Promise<void> {
  if (!await clickUnit(guid)) throw new Error(`the target is not the dummy 0x${guid}: not deleting`);
  say([".npc delete"]);
}
