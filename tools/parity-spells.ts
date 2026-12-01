// The spell runner's check against the AzerothCore reference server (stage S1b2,
// docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Checking it"): Paritymag casts a fixed sequence at a
// Heroic Training Dummy (creature 31146, level 83) through the reference client's real cast path (CastSpellByID in
// the interface's Lua; GM .cast would skip cast times), and the tool stores what the server reported.
//   bash tools/parity-login.sh Paritymag          the owner's earlier sessions: Paritymag's gear and talents as S0 left them
//   node tools/parity-spells.ts setup             the buffs again (.aura), the dummy DISTANCE yd ahead, targeted and faced
//   node tools/parity-spells.ts probe             does COMBAT_LOG_EVENT_UNFILTERED reach the interface's Lua?
//   node tools/parity-spells.ts exact             cast times, GCDs, costs at full mana, Evocation → paritymag-exact.json
//   node tools/parity-spells.ts stats [--casts n] the statistical run with .cheat power (resumable) → paritymag-stats.json
//   node tools/parity-spells.ts done              the dummy goes, .cheat power off
// The page must be in the world as Paritymag (GM level 3), with the preview servers gateway (--test-login --agent) and
// web. Everything goes through `node tools/agent.ts`; this tool reads no configuration or credentials itself.
//
// What the server reported comes from two places:
// - the Lua collector (COLLECTOR): every COMBAT_LOG_EVENT_UNFILTERED, the player's UNIT_SPELLCAST_START (the cast bar's
//   end − start) and UNIT_SPELLCAST_SUCCEEDED (the client's GCD then), and the UI errors;
// - the packets the page logged (`agent.ts packets`, src/browser/Automation.ts l.127, l.157–169): SMSG_SPELL_START's
//   cast time and power left, SMSG_SPELL_GO's power left, decoded by tools/parity-spells-decode.ts. A cast counts as
//   done only when the server's SMSG_SPELL_GO of that spell by the player came.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { PacketReader } from "../src/net/PacketReader.ts";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import {
  agent, Buffs, freeCode, guidOf, lua, markPackets, onPackets, packetsOf, playerGuid, received, say, sleep, waitFor, type Received,
} from "./parity-drive.ts";
import {
  decodeSpellGo, decodeSpellLogMiss, decodeSpellNonMeleeDamageLog, decodeSpellStart, parseRows, type Row,
} from "./parity-spells-decode.ts";

export const KIT = { fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051 } as const;
/** The auras the program and the cost samples look at. */
export const AURA = { hotStreak: 48108, clearcasting: 12536, livingBomb: 55360, improvedScorch: 22959 } as const;
export const DUMMY_ENTRY = 31146;
/**
 * The dummy's distance (yd). Every kit spell must reach it, by the server's check and by the reference client's own:
 * - the server: Fire Blast's 20 yd (SpellRange.dbc, the kit's `cast.range`), 26 with Flame Throwing (12353, +6 yd, its
 *   class mask holds Fire Blast's family flag 0x2), plus both combat reaches (Spell::CheckRange, Spell.cpp
 *   l.7347–7404, Unit.cpp l.774–787);
 * - the reference client checks the range before it sends the cast (src/world/Spells.ts l.300–309, src/engine/spellRange.ts):
 *   the row's 20 yd plus both combat reaches, without talents' SPELLMOD_RANGE (src/engine/spellRange.ts "Not built"). At 25 yd it
 *   refused Fire Blast with SPELL_FAILED_OUT_OF_RANGE (the live probe of Task 3).
 * 20 yd is in range for both on the row's range alone, whatever the reaches.
 */
export const DISTANCE = 20;
// The drive's parts S1b2's tests import from here (moved to tools/parity-drive.ts in S2b).
export { buffsDue, PACKET_LOG, received, type PacketEntry, type Received } from "./parity-drive.ts";
const OUT = "tests/fixtures/spells";

// ------------------------------------------------------------------ the Lua the tool runs in the interface

/**
 * The Lua collector, installed once per page load. Rows (tools/parity-spells-decode.ts parseRows):
 * - L: a combat log entry without the names and flags (values 4, 5, 7, 8), its timestamp to the ms;
 * - C: the player's cast start, the cast bar's end − start in ms (UnitCastingInfo, src/world/CastApi.ts l.109–118);
 * - S: the player's cast that went off, with the GCD's duration in ms the client shows then (GetSpellCooldown).
 * UI errors (UI_ERROR_MESSAGE, how the client reports SMSG_CAST_FAILED, src/world/Spells.ts l.128–136) are kept apart.
 * `ParitySpells.has(unit, id, mine)`: an aura on the unit (UnitBuff for the player, UnitDebuff else), by spell ID,
 * cast by the player when `mine`. `gcdSpell`: the spell whose cooldown shows the GCD in the S rows (S2b's Death Knight
 * passes Blood Strike); COLLECTOR is the mage's.
 */
export const collectorFor = (gcdSpell: number): string => `if not ParitySpells then
  ParitySpells = { rows = {}, errors = {} }
  function ParitySpells.has(unit, id, mine)
    local query = unit == "player" and UnitBuff or UnitDebuff
    for i = 1, 40 do
      local name, _, _, _, _, _, _, caster, _, _, spellId = query(unit, i)
      if not name then return false end
      if spellId == id and (not mine or caster == "player") then return true end
    end
    return false
  end
  local f = CreateFrame("Frame")
  f:RegisterEvent("COMBAT_LOG_EVENT_UNFILTERED") f:RegisterEvent("UNIT_SPELLCAST_START") f:RegisterEvent("UNIT_SPELLCAST_SUCCEEDED")
  f:RegisterEvent("UI_ERROR_MESSAGE")
  f:SetScript("OnEvent", function(_, event, ...)
    local P = ParitySpells
    if event == "COMBAT_LOG_EVENT_UNFILTERED" then
      local n = select("#", ...) local parts = { "L" }
      for i = 1, n do if i ~= 4 and i ~= 5 and i ~= 7 and i ~= 8 then parts[#parts + 1] = tostring((select(i, ...))) end end
      parts[2] = string.format("%.3f", (select(1, ...)))
      P.rows[#P.rows + 1] = table.concat(parts, "\\t")
    elseif event == "UI_ERROR_MESSAGE" then
      P.errors[#P.errors + 1] = tostring((...))
    elseif (...) == "player" and event == "UNIT_SPELLCAST_START" then
      local _, _, _, _, s, e = UnitCastingInfo("player")
      P.rows[#P.rows + 1] = table.concat({ "C", string.format("%.3f", GetTime()), tostring((select(2, ...))), tostring(s and e and e - s) }, "\\t")
    elseif (...) == "player" then
      local _, d = GetSpellCooldown((GetSpellInfo(${gcdSpell})))
      P.rows[#P.rows + 1] = table.concat({ "S", string.format("%.3f", GetTime()), tostring((select(2, ...))), tostring(math.floor((d or 0) * 1000 + 0.5)) }, "\\t")
    end
  end)
end`;
export const COLLECTOR = collectorFor(KIT.fireball);
/** The collector's rows since the last drain. */
export const DRAIN = "local P = ParitySpells local r = P.rows P.rows = {} return table.concat(r, '\\n')";
/** The UI errors since the last drain. */
export const DRAIN_ERRORS = "local P = ParitySpells local e = P.errors P.errors = {} return table.concat(e, '\\n')";
/**
 * The cast through the client's real path: CastSpellByID (Wow.exe 0x53e060, docs/RE-LEDGER.md; src/world/SpellApi.ts
 * l.170), which sends the spell the same way CastSpellByName does (Spells.cast). Not by name: the reference client's
 * CastSpellByName takes the first known spell of that name (SpellApi.ts spellAt l.49–61), and a character that learned
 * the level-80 rank still knows rank 1 (Fireball 133, Pyroblast 11366, Living Bomb 44457).
 */
export const castCode = (id: number): string => `ParitySpells.errors = {} CastSpellByID(${id})`;
/** No cast, no channel, no GCD (the client's: it starts when the cast is sent, src/world/Casting.ts `sent`). */
export const FREE = freeCode(KIT.fireball);
/** What the program decides on, as `nextSpell` reads it (one call). */
export const PROGRAM_STATE = `local P = ParitySpells return P.has('player', ${AURA.hotStreak}), P.has('target', ${AURA.livingBomb}, true), P.has('target', ${AURA.improvedScorch}), select(2, GetSpellCooldown((GetSpellInfo(${KIT.fireBlast})))) == 0`;
/**
 * Each kit spell: known (IsSpellKnown) and the spell its name resolves to (the record GetSpellLink of the name names,
 * src/world/SpellApi.ts spellAt l.49–61: the first known spell of that name), as "id=known=resolved". Only the name
 * lookups (GetSpellCooldown of a name) use the resolution; the casts go by ID (castCode).
 */
export const kitCheckFor = (ids: readonly number[]): string => `local out = {} for _, id in ipairs({ ${ids.join(", ")} }) do
  local name = GetSpellInfo(id) local link = name and GetSpellLink(name)
  out[#out + 1] = id .. "=" .. (IsSpellKnown(id) and 1 or 0) .. "=" .. tostring(link and link:match("Hspell:(%d+)"))
end return table.concat(out, " ")`;
export const KIT_CHECK = kitCheckFor(Object.values(KIT));

/** The kit spells the character cannot cast, from KIT_CHECK's answer: those it does not know. */
export function kitGaps(answer: string): string[] {
  const gaps: string[] = [];
  for (const part of answer.split(" ").filter(Boolean)) {
    const [id, known] = part.split("=");
    if (known !== "1") gaps.push(`spell ${id} is not known to the character`);
  }
  return gaps;
}

// ------------------------------------------------------------------ the program and the placement

export interface ProgramState { hotStreak: boolean; livingBomb: boolean; improvedScorch: boolean; fireBlastReady: boolean }

/**
 * The statistical run's fixed program: Hot Streak → Pyroblast; no own Living Bomb on the dummy → Living Bomb; Improved
 * Scorch's debuff missing → Scorch; every 25th step a hard Pyroblast; every 5th Fire Blast when it is ready; else
 * Fireball. `step` counts the casts that went off, from 0.
 */
export function nextSpell(step: number, s: ProgramState): number {
  if (s.hotStreak) return KIT.pyroblast;
  if (!s.livingBomb) return KIT.livingBomb;
  if (!s.improvedScorch) return KIT.scorch;
  if (step % 25 === 24) return KIT.pyroblast;
  if (step % 5 === 4 && s.fireBlastReady) return KIT.fireBlast;
  return KIT.fireball;
}

/**
 * Where the player goes so that a unit at its spot is `distance` yd straight ahead: back along its facing (WoW's
 * orientation, forward is (cos o, sin o)). `.go xyz` with three values keeps the orientation (cs_go.cpp l.479).
 */
export function behind(p: { x: number; y: number; z: number; facing: number }, distance: number): { x: number; y: number; z: number } {
  return { x: p.x - distance * Math.cos(p.facing), y: p.y - distance * Math.sin(p.facing), z: p.z };
}

// ------------------------------------------------------------------ the page's packet log

/** The caster of SMSG_SPELL_START or SMSG_SPELL_GO: the second packed GUID (Spell.cpp l.4942, l.5042). */
export function casterOf(hex: string): bigint {
  const r = new PacketReader(Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16)));
  r.packedGuid();
  return r.packedGuid();
}

/** The player's SMSG_SPELL_START and SMSG_SPELL_GO of one spell among the received packets. */
export function castOf(packets: Received[], player: bigint, spell: number): { start: ReturnType<typeof decodeSpellStart> | undefined; go: ReturnType<typeof decodeSpellGo> | undefined } {
  const mine = (opcode: string) => packets.filter((p) => p.opcode === opcode && casterOf(p.hex) === player);
  return {
    start: mine("SMSG_SPELL_START").map((p) => decodeSpellStart(p.hex)).find((s) => s.spell === spell),
    go: mine("SMSG_SPELL_GO").map((p) => decodeSpellGo(p.hex)).find((s) => s.spell === spell),
  };
}

/** SpellMissInfo (shared/SharedDefines.h l.1534) as the combat log names it (src/world/SpellLog.ts MISS). */
const MISS_NAMES = ["", "MISS", "RESIST", "DODGE", "PARRY", "BLOCK", "EVADE", "IMMUNE", "IMMUNE", "DEFLECT", "ABSORB", "REFLECT"];
/** A GUID as the combat log writes it: 0x and 16 upper-case hex digits. */
const logGuid = (guid: bigint): string => `0x${guid.toString(16).toUpperCase().padStart(16, "0")}`;

/** One of the player's SMSG_SPELL_GOs: the spell, the server's clock (Spell.cpp l.5046) and the miss list. */
export interface Go { spell: number; time: number; misses: { guid: bigint; reason: number }[] }

/** The player's SMSG_SPELL_GOs among the received packets, in order. */
export function playerGoes(packets: Received[], player: bigint): Go[] {
  return packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && casterOf(p.hex) === player).map((p) => {
    const { spell, time, misses } = decodeSpellGo(p.hex);
    return { spell, time, misses };
  });
}

/**
 * The SPELL_MISSED entries the reference client leaves out, put back. A miss of the spell's own hit roll (SPELL_MISS_MISS,
 * a resisted spell, …) is sent only in SMSG_SPELL_GO's miss list (Spell.cpp l.5224–5236, WriteSpellGoTargets); the server
 * sends SMSG_SPELLLOGMISS only for a later miss other than SPELL_MISS_MISS (Spell.cpp l.2748–2751). The native client logs
 * the miss list as SPELL_MISSED; the reference client logs SMSG_SPELL_GO only as SPELL_CAST_SUCCESS at its first hit
 * (src/world/Casting.ts l.122–131) and SPELL_MISSED only from SMSG_SPELLLOGMISS (SpellLog.ts l.17–18, l.103–104): seen
 * live, a Fireball whose SMSG_SPELL_GO had the dummy as a MISS left no SPELL_MISSED row.
 *
 * Every SMSG_SPELL_GO makes exactly one SPELL_CAST_SUCCESS (Casting.ts l.131), so the player's goes and the player's
 * SPELL_CAST_SUCCESS rows pair up in order. Each such row gets its go's server clock (`serverMs`), and after it come its
 * misses, as SPELL_MISSED with the native order of values (spell, name, school, miss type, amount: none). Goes without
 * their row yet (the row is drained later) are returned for the next batch; a pair whose spells differ is an error.
 */
export function withGoMisses(rows: Row[], goes: Go[], player: bigint): { rows: Row[]; pending: Go[] } {
  const source = logGuid(player);
  const out: Row[] = [];
  let next = 0;
  for (const row of rows) {
    if (row.kind !== "log" || row.event !== "SPELL_CAST_SUCCESS" || row.source.toUpperCase() !== source.toUpperCase()) { out.push(row); continue; }
    const go = goes[next++];
    if (!go) throw new Error(`a SPELL_CAST_SUCCESS of spell ${row.params[0]} at ${row.t} without its SMSG_SPELL_GO`);
    if (String(go.spell) !== row.params[0]) throw new Error(`SPELL_CAST_SUCCESS of spell ${row.params[0]} at ${row.t} paired with the SMSG_SPELL_GO of spell ${go.spell}`);
    out.push({ ...row, serverMs: go.time });
    for (const miss of go.misses) {
      out.push({ kind: "log", t: row.t, event: "SPELL_MISSED", source: row.source, dest: logGuid(miss.guid),
        params: [row.params[0]!, row.params[1]!, row.params[2]!, MISS_NAMES[miss.reason] ?? "MISS", "nil"] });
    }
  }
  return { rows: out, pending: goes.slice(next) };
}

/**
 * The collector's rows with SMSG_SPELL_GO's misses and clock (withGoMisses), across drains: `received` takes every
 * batch of packets the tool reads, `rows` merges a drain with the goes so far and keeps the rest for the next one. Both
 * `exact` and `stats` read their rows through one, so neither fixture loses a miss.
 */
export class GoMerger {
  #goes: Go[] = [];
  readonly player: bigint;
  constructor(player: bigint) { this.player = player; }
  received(packets: Received[]): void { this.#goes.push(...playerGoes(packets, this.player)); }
  rows(drained: Row[]): Row[] {
    const merged = withGoMisses(drained, this.#goes, this.player);
    this.#goes = merged.pending;
    return merged.rows;
  }
  get pending(): number { return this.#goes.length; }
}

const CAST_OPCODES = ["SMSG_SPELL_START", "SMSG_SPELL_GO"] as const;
const DAMAGE_OPCODES = ["SMSG_SPELLNONMELEEDAMAGELOG", "SMSG_SPELLLOGMISS"] as const;

// ------------------------------------------------------------------ the drive

const drain = (): Row[] => parseRows(String(lua(DRAIN)[0] ?? ""));
const waitFree = (timeoutMs = 15_000) => waitFor(FREE, timeoutMs);
const names = (): Record<number, string> => {
  const ids = Object.values(KIT);
  const values = lua(`return ${ids.map((id) => `(GetSpellInfo(${id}))`).join(", ")}`);
  return Object.fromEntries(ids.map((id, i) => [id, String(values[i])]));
};
const mana = (): [number, number] => lua("return UnitPower('player', 0), UnitPowerMax('player', 0)") as [number, number];
const has = (unit: "player" | "target", id: number, mine = false): boolean => lua(`return ParitySpells.has('${unit}', ${id}, ${mine})`)[0] === true;

/** The capture's merger (GoMerger): while one runs, every packet read feeds it its SMSG_SPELL_GOs, whatever the caller asked. */
let merger: GoMerger | undefined;
onPackets((answer, since) => merger?.received(received(answer, since, ["SMSG_SPELL_GO"])));
/**
 * The start of a capture: quiet first (no cast, no GCD, then 3 s for the last crit's Ignite apply, which comes up to
 * 400 ms + a projectile's flight after the hit), then the packet log's position and an empty collector, then the merger.
 * A go between the two would leave the pairs off by one; withGoMisses' spell check makes that an error.
 */
async function startCapture(player: bigint): Promise<GoMerger> {
  waitFree();
  await sleep(3000);
  markPackets();
  drain();
  merger = new GoMerger(player);
  return merger;
}
/** The collector's rows since the last take, with SMSG_SPELL_GO's misses and clock: drained first, then the packets, so each row's go is in. */
function take(): Row[] {
  if (!merger) throw new Error("take() outside a capture");
  const rows = drain();
  packetsOf([]);
  return merger.rows(rows);
}

/** The buffs the setup applies, in its order (tools/parity-character.ts setup). */
const BUFFS = [...specOf("mage", "ranged").self, ...RAID_BUFFS];
const mageBuffs = (dummy: string) => new Buffs(BUFFS, KIT.fireball, dummy);
function setupDummy(): string {
  const dummy = lua("return ParitySpells and ParitySpells.dummy")[0];
  if (typeof dummy !== "string") throw new Error("no dummy of this setup is known (was the page reloaded?): run setup again");
  return dummy;
}

/**
 * One cast through CastSpellByID, until the player is free again (cast bar, channel and GCD over). It went off when
 * the server's SMSG_SPELL_GO of that spell by the player came; else the UI errors say why.
 */
function castAndWait(id: number, player: bigint, freeMs = 15_000): { start: ReturnType<typeof decodeSpellStart> | undefined; go: ReturnType<typeof decodeSpellGo> | undefined; errors: string[]; packets: Received[] } {
  lua(castCode(id));
  waitFree(freeMs);
  const packets = packetsOf([...CAST_OPCODES, ...DAMAGE_OPCODES]);
  const { start, go } = castOf(packets, player, id);
  const errors = go ? [] : String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
  return { start, go, errors, packets };
}
function mustCast(id: number, player: bigint, freeMs?: number): ReturnType<typeof castAndWait> {
  const cast = castAndWait(id, player, freeMs);
  if (!cast.go) throw new Error(`spell ${id} did not go off (no SMSG_SPELL_GO); UI errors: ${cast.errors.join("; ") || "none"}`);
  return cast;
}

async function setup(): Promise<void> {
  lua(COLLECTOR);
  // `.aura` and `.learn` act on the selected unit (cs_misc.cpp l.651–672, HandleAuraCommand on getSelectedUnit;
  // cs_learn.cpp l.70–80 on getSelectedPlayer), the player when none: no target, so they land on the player, or refuse.
  lua("ClearTarget()");
  await sleep(500);
  const selected = guidOf("target");
  if (selected !== undefined && selected !== playerGuid()) throw new Error(`a unit 0x${selected.toString(16)} is still selected: .aura would buff it, not the player`);
  // The kit at its level-80 ranks. S0's setup (tools/parity-character.ts) gives talents and glyphs but no trainer
  // ranks, so Paritymag knows Fireball rank 1 (133), not 42833. `.learn` (PlayerCommand.cpp l.24–46, Player::learnSpell)
  // adds each one the character lacks; a known one it would refuse (l.32–44).
  const unknown = Object.values(KIT).filter((id) => lua(`return IsSpellKnown(${id})`)[0] !== 1);
  if (unknown.length > 0) { say(unknown.map((id) => `.learn ${id}`)); await sleep(2000); }
  const gaps = kitGaps(String(lua(KIT_CHECK)[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast by name:\n${gaps.join("\n")}`);
  // The buffs as S0's setup gives them (tools/parity-character.ts setup).
  say([...specOf("mage", "ranged").self, ...RAID_BUFFS].map((s) => `.aura ${s}`));
  await sleep(1500);
  const state = agent(["state"]) as { player?: { position?: { x: number; y: number; z: number; facing: number } } };
  const p = state.player?.position;
  if (!p) throw new Error("no player position in agent state");
  const dummies = () => new Set(((agent(["objects", "--limit", "500"]) as { objects: { guid: string; entry?: number }[] }).objects)
    .filter((o) => o.entry === DUMMY_ENTRY).map((o) => o.guid));
  const before = dummies();
  // .npc add temp (cs_npc.cpp l.1309–1318): a TempSummon at the player's spot, never saved to acore_world.creature,
  // unlike .npc add (l.217 on, SaveToDB).
  say([`.npc add temp ${DUMMY_ENTRY}`]);
  await sleep(2000);
  const fresh = [...dummies()].filter((g) => !before.has(g));
  if (fresh.length !== 1) throw new Error(`expected one new dummy ${DUMMY_ENTRY} after .npc add temp, saw ${fresh.length}`);
  const dummy = fresh[0]!;
  const to = behind(p, DISTANCE);
  say([`.go xyz ${to.x.toFixed(3)} ${to.y.toFixed(3)} ${to.z.toFixed(3)}`]);
  await sleep(2500);
  const aimed = (agent(["camera", "--at", dummy, "--face"]) as { aimed?: { distance: number } }).aimed;
  await sleep(500);
  agent(["click-unit", dummy]);
  await sleep(500);
  if (guidOf("target") !== BigInt(`0x${dummy}`)) throw new Error(`the target is not the new dummy 0x${dummy}`);
  lua(`ParitySpells.dummy = "${dummy}"`);
  console.log(JSON.stringify({ target: lua("return UnitName('target'), UnitLevel('target')"), dummy, distance: aimed?.distance, names: names() }));
}

async function probe(): Promise<void> {
  // Task 3: COMBAT_LOG_EVENT_UNFILTERED in Lua, or the fallback to the damage log packets.
  lua(COLLECTOR);
  const player = playerGuid();
  drain();
  waitFree();
  markPackets();
  const cast = mustCast(KIT.fireBlast, player);
  await sleep(2000);
  const packets = [...cast.packets, ...packetsOf(DAMAGE_OPCODES)];
  const logged = drain().filter((r) => r.kind === "log" && (r.event === "SPELL_DAMAGE" || r.event === "SPELL_MISSED"));
  const damagePackets = packets.filter((p) => (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" ? decodeSpellNonMeleeDamageLog(p.hex).spell
    : p.opcode === "SMSG_SPELLLOGMISS" ? decodeSpellLogMiss(p.hex).spell : 0) === KIT.fireBlast).length;
  console.log(JSON.stringify({ combatLogRows: logged.length, damagePackets, sample: logged[0] }));
}

async function exact(): Promise<void> {
  lua(COLLECTOR);
  const player = playerGuid();
  const buffs = mageBuffs(setupDummy());
  say([".cheat power off"]);
  const spellNames = names();
  await buffs.keep();
  await startCapture(player);
  // Every row of the run, with SMSG_SPELL_GO's misses and clock (take): the cost samples' casts, the Fireballs down to
  // half mana and Evocation.
  const rows: Row[] = [];
  const casts: { spell: number; start: number | null; go: number | null; castMs: number | null; gcdMs: number | null; clearcasting: boolean; max: number }[] = [];
  for (const id of [KIT.fireball, KIT.pyroblast, KIT.scorch, KIT.fireBlast, KIT.livingBomb]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      // A cost sample at full mana: no regeneration while full (Player::Regenerate, S1a's note), so max − power left is the cost.
      waitFor("UnitPower('player', 0) == UnitPowerMax('player', 0)", 120_000);
      await buffs.keep();
      waitFree();
      // A Hot Streak left from an earlier crit would make the Pyroblast instant (castMs null): cancel it first.
      if (has("player", AURA.hotStreak)) {
        lua(`for i = 1, 40 do local _, _, _, _, _, _, _, _, _, _, id = UnitBuff('player', i) if id == ${AURA.hotStreak} then CancelUnitBuff('player', i) return end end`);
        waitFor(`not ParitySpells.has('player', ${AURA.hotStreak})`, 5000);
      }
      const clearcasting = has("player", AURA.clearcasting), [, max] = mana();
      rows.push(...take());
      const cast = mustCast(id, player);
      const mine = take();
      rows.push(...mine);
      // gcdMs is the reference client's own GCD gate, not the server's: the FrameXML reference client starts it from
      // Spell.dbc's StartRecoveryTime unhasted when the cast is sent (src/world/Casting.ts `sent`, a known gap), so it is
      // 1500 ms for every kit spell. The server's GCD (Spell::TriggerGlobalCooldown, Spell.cpp l.9264–9303: hasted by
      // UNIT_MOD_CAST_SPEED, at least 1 s) is not measured here; Task 6 tests gcdOf against that code instead.
      const done = mine.find((r) => r.kind === "succeeded" && r.name === spellNames[id]);
      // The cast time: SMSG_SPELL_START's own field (Spell.cpp l.4946); an instant's is 0.
      casts.push({ spell: id, start: cast.start?.power ?? null, go: cast.go!.power, castMs: cast.start && cast.start.castMs > 0 ? cast.start.castMs : null,
        gcdMs: done?.kind === "succeeded" ? done.gcdMs : null, clearcasting, max });
      if (!clearcasting) break;
    }
  }
  // Evocation from about half mana: its energize ticks and the channel's end.
  while (mana()[0] > mana()[1] / 2) { await buffs.keep(); waitFree(); mustCast(KIT.fireball, player); }
  waitFree();
  await sleep(3000);
  await buffs.keep();
  rows.push(...take());
  const [before, max] = mana();
  mustCast(KIT.evocation, player, 20_000);
  await sleep(1000);
  const evocationRows = take();
  rows.push(...evocationRows);
  const evocation = { before, max, rows: evocationRows };
  writeFileSync(`${OUT}/paritymag-exact.json`, `${JSON.stringify({ source: "AzerothCore reference server via the reference client (tools/parity-spells.ts exact)", taken: new Date().toISOString(), distance: DISTANCE, names: spellNames, buffs: buffs.held, buffRefreshes: buffs.refreshes, casts, evocation, rows }, null, 1)}\n`);
  console.log(`${OUT}/paritymag-exact.json`, casts.length, "casts", rows.length, "rows");
}

interface StatsFixture { casts: number; buffs?: number[]; buffRefreshes: { t: number; due: number[] }[]; rows: Row[]; [key: string]: unknown }

async function stats(): Promise<void> {
  // The statistical run: .cheat power keeps the mana full and costs nothing (Spell.cpp l.5515, Player.cpp l.1893), so a
  // fixed program runs for hours. Resumable: the fixture is written every 50 casts; rows after the last write are dropped
  // with their casts.
  const file = `${OUT}/paritymag-stats.json`;
  const fixture: StatsFixture = existsSync(file)
    ? JSON.parse(readFileSync(file, "utf8")) as StatsFixture
    : { source: "AzerothCore reference server via the reference client (tools/parity-spells.ts stats)", taken: new Date().toISOString(), distance: DISTANCE, names: names(), casts: 0, buffRefreshes: [], rows: [] };
  const target = Number(flag("casts") ?? 2400);
  if (!Number.isInteger(target) || target <= 0) throw new Error(`--casts ${flag("casts")} is not a positive whole number`);
  lua(COLLECTOR);
  const player = playerGuid();
  say([".cheat power on"]);
  try {
    await statsRun(file, fixture, target, player);
  } finally {
    say([".cheat power off"]); // also when the run stops on an error: the character never stays on .cheat power
  }
}

async function statsRun(file: string, fixture: StatsFixture, target: number, player: bigint): Promise<void> {
  const buffs = mageBuffs(setupDummy());
  await sleep(1000);
  await buffs.keep();
  fixture.buffs ??= buffs.held!;
  if (fixture.buffs!.join(" ") !== buffs.held!.join(" ")) throw new Error(`the held buffs ${buffs.held!.join(" ")} differ from the fixture's ${fixture.buffs!.join(" ")}`);
  await startCapture(player);
  let step = fixture.casts;
  let failures: string[] = [];
  while (step < target) {
    await buffs.keep();
    const [hotStreak, livingBomb, improvedScorch, fireBlastReady] = lua(PROGRAM_STATE).map((v) => v === true);
    const id = nextSpell(step, { hotStreak: hotStreak!, livingBomb: livingBomb!, improvedScorch: improvedScorch!, fireBlastReady: fireBlastReady! });
    const cast = castAndWait(id, player);
    if (!cast.go) {
      // A cast the server did not take (an error the UI reports, a cast sent the moment the server's own state was not
      // ready): try again, at most 10 times. The GCD is not the cause under haste: the server's hasted GCD ends before the
      // client's unhasted 1500 ms one (see `exact`).
      failures.push(`${id}: ${cast.errors.join("; ") || "no UI error"}`);
      if (failures.length >= 10) throw new Error(`10 casts in a row did not go off:\n${failures.join("\n")}`);
      await sleep(250);
      continue;
    }
    failures = [];
    step++;
    if (step % 50 === 0 || step === target) {
      if (step === target) await sleep(4000); // the last casts' damage, ticks and procs
      fixture.rows.push(...take());
      fixture.casts = step;
      fixture.buffRefreshes.push(...buffs.refreshes.splice(0));
      writeFileSync(file, `${JSON.stringify(fixture)}\n`);
      console.log(step, "casts", fixture.rows.length, "rows");
    }
  }
}

async function done(): Promise<void> {
  // .npc delete removes the selected creature from the world database when it is a saved one (cs_npc.cpp l.440–462,
  // Creature::DeleteFromDB): only the dummy this setup made is ever selected for it. For that temp summon (spawnId 0)
  // DeleteFromDB returns at once (Creature.cpp l.1853–1857, an error line in the server log) and AddObjectToRemoveList
  // takes it out of the world.
  const dummy = lua("return ParitySpells and ParitySpells.dummy")[0];
  if (typeof dummy !== "string") throw new Error("no dummy of this setup is known (was the page reloaded?): select it and type .npc delete in chat yourself");
  agent(["camera", "--at", dummy]);
  agent(["click-unit", dummy]);
  await sleep(500);
  if (guidOf("target") !== BigInt(`0x${dummy}`)) throw new Error(`the target is not the setup's dummy 0x${dummy}: not deleting`);
  say([".npc delete", ".cheat power off"]);
  lua("ParitySpells.dummy = nil");
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };

if (import.meta.main) {
  const [command] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup, probe, exact, stats, done };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-spells.ts setup|probe|exact|stats|done");
  mkdirSync(OUT, { recursive: true });
  await run();
}
