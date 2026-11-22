# Spell Runner S1b2 (the reference capture against Paritymag) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The spell runner's numbers checked against the AzerothCore reference server. Paritymag, the Fire Mage's reference character, casts a fixed sequence at a Heroic Training Dummy through the reference client's real cast path. A tool stores the combat log, cast times, GCDs and mana as fixtures. Tests compare them with the runner's rules:
- **exactly:** each spell's non-crit range, the crit multiplier, each Ignite tick against the crit before it, Living Bomb's ticks and explosion, cast and GCD times, mana per cast;
- **statistically:** hit, crit, Hot Streak, Clearcasting and resist rates, over at least 2,000 casts.

**Architecture:** `tools/parity-spells.ts` drives the reference client with `node tools/agent.ts`, as `tools/parity-character.ts` does for S0's sheets:
- GM commands through chat (`SendChatMessage`), casts through `CastSpellByName` in the interface's Lua;
- a Lua frame that keeps every `COMBAT_LOG_EVENT_UNFILTERED`, `UNIT_SPELLCAST_START` and `UNIT_SPELLCAST_SUCCEEDED` in a table the tool drains;
- the server's power-left values from SMSG_SPELL_START and SMSG_SPELL_GO, read through `agent.ts packets`, decoded by `tools/parity-spells-decode.ts`.

The fixtures go to `tests/fixtures/spells/`. The tests rebuild the engine's view of each logged event (the buffs up at that time, from the log's aura events) and compare.

**Tech Stack:** TypeScript (Node 24, `node --test`), the reference client (the FrameXML browser client of tag `full-client-2026-11-20`) against the AzerothCore containers, `tools/agent.ts`.

**Spec:** `docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md` ("Checking it" 1, build step 5). It follows S1b (`docs/superpowers/plans/2026-11-22-spell-runner-s1b.md`), whose runner it checks.

**Rules for every task:** S1b's rules apply: AzerothCore's code wins; cite file and line; do not commit, and stage only the files named; `node tools/golden.ts` stays `all 36 runs identical`. In addition:
- **The reference servers and the client.** Start the preview servers `gateway` (it runs with `--test-login --agent`) and `web`, then open `http://localhost:5174/?locale=deDE&autologin`. Through the Bash tool, set `MSYS_NO_PATHCONV=1` for anything that types a leading `/` or `.`.
- **The character.** The owner's earlier sessions (S0's sheet parity) used three things, and so does this plan:
  - `bash tools/parity-login.sh Paritymag` to log in;
  - Paritymag's existing gear and talents, as `node tools/parity-character.ts setup mage:ranged` left them;
  - the buffs re-applied with `.aura` (the self buff and `RAID_BUFFS`, as `parity-character.ts` does).

  Paritymag has no gems or enchants: the engine's sheet for it is `enhancements: false`.
- **Not in the native client.** No test sessions in the native client (AGENTS.md); everything goes through the reference client.

---

## File structure

| File | Responsibility |
| --- | --- |
| `tools/parity-spells-decode.ts` (create) | pure decoders: SMSG_SPELL_START and SMSG_SPELL_GO (cast time, power left), the combat log rows of the Lua collector |
| `tools/parity-spells.ts` (create) | `setup`, `probe`, `exact`, `stats`, `done`: the drive and the fixtures |
| `tests/parity-spells-decode.test.ts` (create) | the decoders on packets built as AzerothCore writes them |
| `tests/fixtures/spells/paritymag-exact.json`, `paritymag-stats.json` (create, by the tool) | the captures |
| `tests/engine-spell-parity.test.ts` (create) | the exact comparisons |
| `tests/engine-spell-parity-stats.test.ts` (create) | the statistical comparisons |
| `tests/parity-view.ts` (create) | the engine's view of a logged event (shared by both parity tests) |

---

### Task 1: The decoders

**Files:**
- Create: `tools/parity-spells-decode.ts`
- Test: `tests/parity-spells-decode.test.ts`

- [ ] **Step 1: Read AzerothCore's writers**

Read and note the lines:
- **`Spell::SendSpellStart`** (S l.4886–4960):
  - the packed item or caster GUID, the packed caster GUID;
  - u8 cast count, u32 spell, u32 cast flags, i32 cast time (`m_timer`);
  - `m_targets.Write` (`SpellCastTargets::Write`, `grep -n "void SpellCastTargets::Write" -A 40 .pb-build/src/server/game/Spells/Spell.cpp`);
  - then, with CAST_FLAG_POWER_LEFT_SELF 0x800 (Spell.h l.67), u32 power.
- **`Spell::SendSpellGo`** (S l.4968 to its end) and `WriteSpellGoTargets` (S l.5195 on):
  - after the cast flags a u32 time;
  - the hit count u8 and GUIDs (u64 each);
  - the miss count u8 and per miss a u64 GUID, a u8 reason, and a u8 reflect result when the reason is SPELL_MISS_REFLECT;
  - the targets;
  - the power left under the same flag;
  - then the flags this plan does not read (rune list, trajectory, …).

Write the decoder from what you read; the layout below is the plan's reading.

- [ ] **Step 2: Write the failing decoder test**

Create `tests/parity-spells-decode.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeSpellGo, decodeSpellStart, parseRows } from "../tools/parity-spells-decode.ts";

/** A packed GUID (ObjectGuid::WriteAsPacked): a mask byte, then the non-zero bytes. */
function packed(guid: bigint): number[] {
  const bytes: number[] = []; let mask = 0;
  for (let i = 0; i < 8; i++) { const b = Number((guid >> BigInt(8 * i)) & 0xffn); if (b) { mask |= 1 << i; bytes.push(b); } }
  return [mask, ...bytes];
}
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const u64 = (n: bigint) => [...u32(Number(n & 0xffffffffn)), ...u32(Number(n >> 32n))];
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
const PLAYER = 0x0000000000000042n, DUMMY = 0xf130007992000123n;

test("SMSG_SPELL_START: spell, cast time and the power left (S l.4886–4960)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 1, ...u32(42833), ...u32(0x800 | 0x2), ...u32(2263), ...u32(0x2), ...packed(DUMMY), ...u32(18_000)];
  assert.deepEqual(decodeSpellStart(hex(bytes)), { caster: PLAYER, spell: 42833, castMs: 2263, power: 18_000 });
});

test("SMSG_SPELL_GO: spell, hits, misses and the power left (S l.4968–5110, l.5195–5230)", () => {
  const bytes = [...packed(PLAYER), ...packed(PLAYER), 1, ...u32(42873), ...u32(0x800 | 0x100), ...u32(123_456),
    1, ...u64(DUMMY), 0, ...u32(0x2), ...packed(DUMMY), ...u32(17_400)];
  assert.deepEqual(decodeSpellGo(hex(bytes)), { caster: PLAYER, spell: 42873, hits: [DUMMY], misses: [], power: 17_400 });
});

test("the Lua collector's rows: a combat log entry and a cast start", () => {
  const rows = parseRows("L\t1732300000.125\tSPELL_DAMAGE\t0x0000000000000042\t0xF130007992000123\t42833\tFeuerball\t4\t7012\t-1\t4\tnil\tnil\tnil\t1\tnil\tnil\nC\t1732300001.000\tFeuerball\t2263");
  assert.deepEqual(rows[0], { kind: "log", t: 1732300000.125, event: "SPELL_DAMAGE", source: "0x0000000000000042", dest: "0xF130007992000123", params: ["42833", "Feuerball", "4", "7012", "-1", "4", "nil", "nil", "nil", "1", "nil", "nil"] });
  assert.deepEqual(rows[1], { kind: "start", t: 1732300001, name: "Feuerball", castMs: 2263 });
});
```

The SPELL_GO test's target mask (0x2, TARGET_FLAG_UNIT) and its order must follow Step 1's reading. If `SpellCastTargets::Write` writes something before the unit GUID, the test's bytes follow the code.

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/parity-spells-decode.test.ts`
Expected: FAIL. The module `tools/parity-spells-decode.ts` is missing.

- [ ] **Step 4: Write the decoders**

Create `tools/parity-spells-decode.ts`:

```ts
// Pure decoders for the spell parity tool (tools/parity-spells.ts): the server's SMSG_SPELL_START and SMSG_SPELL_GO
// as AzerothCore writes them (Spell::SendSpellStart S l.4886–4960, SendSpellGo S l.4968–5110, WriteSpellGoTargets
// S l.5195 on, SpellCastTargets::Write), for the cast time and the power left (CAST_FLAG_POWER_LEFT_SELF 0x800,
// Spell.h l.67), and the rows the Lua collector keeps.

const CAST_FLAG_POWER_LEFT_SELF = 0x800;
const TARGET_FLAG_UNIT = 0x2;

class Reader {
  #bytes: Uint8Array; #at = 0;
  constructor(hex: string) { this.#bytes = Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16))); }
  u8(): number { return this.#bytes[this.#at++]!; }
  u32(): number { const v = new DataView(this.#bytes.buffer).getUint32(this.#at, true); this.#at += 4; return v; }
  u64(): bigint { const v = new DataView(this.#bytes.buffer).getBigUint64(this.#at, true); this.#at += 8; return v; }
  packed(): bigint { const mask = this.u8(); let g = 0n; for (let i = 0; i < 8; i++) if (mask & (1 << i)) g |= BigInt(this.u8()) << BigInt(8 * i); return g; }
  /** SpellCastTargets::Write (Step 1): the mask and, for a unit target, its packed GUID. Other masks: not read here. */
  targets(): void {
    const mask = this.u32();
    if (mask & ~TARGET_FLAG_UNIT) throw new Error(`target mask 0x${mask.toString(16)} is not decoded (only a unit)`);
    if (mask & TARGET_FLAG_UNIT) this.packed();
  }
}

export function decodeSpellStart(hex: string): { caster: bigint; spell: number; castMs: number; power: number | null } {
  const r = new Reader(hex);
  r.packed();
  const caster = r.packed();
  r.u8();
  const spell = r.u32(), flags = r.u32(), castMs = r.u32() | 0;
  r.targets();
  return { caster, spell, castMs, power: flags & CAST_FLAG_POWER_LEFT_SELF ? r.u32() : null };
}

export function decodeSpellGo(hex: string): { caster: bigint; spell: number; hits: bigint[]; misses: { guid: bigint; reason: number }[]; power: number | null } {
  const r = new Reader(hex);
  r.packed();
  const caster = r.packed();
  r.u8();
  const spell = r.u32(), flags = r.u32();
  r.u32();
  const hits = Array.from({ length: r.u8() }, () => r.u64());
  const misses = Array.from({ length: r.u8() }, () => { const guid = r.u64(), reason = r.u8(); if (reason === 11) r.u8(); return { guid, reason }; });
  r.targets();
  return { caster, spell, hits, misses, power: flags & CAST_FLAG_POWER_LEFT_SELF ? r.u32() : null };
}

export type Row =
  | { kind: "log"; t: number; event: string; source: string; dest: string; params: string[] }
  | { kind: "start"; t: number; name: string; castMs: number }
  | { kind: "succeeded"; t: number; name: string; gcdMs: number };

/** The collector's tab-separated rows (parity-spells.ts COLLECTOR): L log, C cast start, S succeeded with the GCD left. */
export function parseRows(text: string): Row[] {
  return text.split("\n").filter(Boolean).map((line) => {
    const [kind, t, ...rest] = line.split("\t");
    if (kind === "L") return { kind: "log", t: Number(t), event: rest[0]!, source: rest[1]!, dest: rest[2]!, params: rest.slice(3) };
    if (kind === "C") return { kind: "start", t: Number(t), name: rest[0]!, castMs: Number(rest[1]) };
    if (kind === "S") return { kind: "succeeded", t: Number(t), name: rest[0]!, gcdMs: Number(rest[1]) };
    throw new Error(`unknown row ${line}`);
  });
}
```

- [ ] **Step 5: Run the tests**

Run: `node --test tests/parity-spells-decode.test.ts`
Expected: all three PASS.

- [ ] **Step 6: Stage**

`git add tools/parity-spells-decode.ts tests/parity-spells-decode.test.ts`

---

### Task 2: The tool

**Files:**
- Create: `tools/parity-spells.ts`

- [ ] **Step 1: Read how the agent and the client answer**

Read `tools/agent.ts` (its commands), `tools/parity-character.ts` (`lua`, `say`), `src/world/SpellLog.ts` (the order of each combat log entry's values) and `src/world/Casting.ts` (UnitCastingInfo's start and end come from SMSG_SPELL_START's cast time). Then confirm in the reference client's Lua:
- `GetSpellInfo(42833)` returns the deDE name;
- `UnitCastingInfo("player")` returns start and end in ms;
- `GetSpellCooldown(name)` returns the GCD's start and duration in seconds right after an instant.

Run each once with `node tools/agent.ts lua "…"` once Paritymag is in the world.

- [ ] **Step 2: Write the tool**

Create `tools/parity-spells.ts`:

```ts
// The spell runner's check against the AzerothCore reference server (stage S1b2,
// docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Checking it"): Paritymag casts a fixed sequence at a
// Heroic Training Dummy (creature 31146, level 83) through the reference client's real cast path (CastSpellByName;
// GM .cast would skip cast times), and the tool stores what the server reported.
//   bash tools/parity-login.sh Paritymag         the owner's earlier sessions: Paritymag's gear and talents as S0 left them
//   node tools/parity-spells.ts setup            the buffs again (.aura), the dummy 30 yd ahead, targeted and faced
//   node tools/parity-spells.ts probe            does COMBAT_LOG_EVENT_UNFILTERED reach the interface's Lua?
//   node tools/parity-spells.ts exact            cast times, GCDs, costs at full mana, Evocation → paritymag-exact.json
//   node tools/parity-spells.ts stats [--casts n] the statistical run with .cheat power (resumable) → paritymag-stats.json
//   node tools/parity-spells.ts done             the dummy goes, .cheat power off
// The page must be in the world as Paritymag (GM level 3), with the preview servers gateway (--test-login --agent) and web.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { decodeSpellGo, decodeSpellStart, parseRows, type Row } from "./parity-spells-decode.ts";

const KIT = { fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051 } as const;
const OUT = "tests/fixtures/spells";
const DISTANCE = 30;

function agent(args: string[]): Record<string, unknown> {
  const out = execFileSync("node", ["tools/agent.ts", ...args, "--timeout", "60000"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const answer = JSON.parse(out) as Record<string, unknown> & { ok: boolean; error?: string };
  if (!answer.ok) throw new Error(`agent ${args[0]} failed: ${answer.error ?? out}`);
  return answer;
}
const lua = (code: string): unknown[] => (agent(["lua", code]).values as unknown[] | undefined) ?? [];
const say = (commands: string[]) => lua(commands.map((c) => `SendChatMessage(${JSON.stringify(c)}, "SAY")`).join(" "));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The Lua collector: every combat log entry, the player's cast starts (UnitCastingInfo's end − start) and successes (the GCD left). */
const COLLECTOR = `if not ParitySpells then
  ParitySpells = { rows = {} }
  local f = CreateFrame("Frame")
  f:RegisterEvent("COMBAT_LOG_EVENT_UNFILTERED") f:RegisterEvent("UNIT_SPELLCAST_START") f:RegisterEvent("UNIT_SPELLCAST_SUCCEEDED")
  f:SetScript("OnEvent", function(_, event, ...)
    local rows = ParitySpells.rows
    if event == "COMBAT_LOG_EVENT_UNFILTERED" then
      local n = select("#", ...) local parts = { "L" }
      for i = 1, n do if i ~= 4 and i ~= 5 and i ~= 7 and i ~= 8 then parts[#parts + 1] = tostring((select(i, ...))) end end
      parts[2] = string.format("%.3f", (select(1, ...)))
      rows[#rows + 1] = table.concat(parts, "\\t")
    elseif (...) == "player" and event == "UNIT_SPELLCAST_START" then
      local name, _, _, _, s, e = UnitCastingInfo("player")
      rows[#rows + 1] = table.concat({ "C", string.format("%.3f", GetTime()), tostring(name), tostring(e - s) }, "\\t")
    elseif (...) == "player" then
      local _, d = GetSpellCooldown((GetSpellInfo(${KIT.fireball})))
      rows[#rows + 1] = table.concat({ "S", string.format("%.3f", GetTime()), tostring((select(2, ...))), tostring(math.floor((d or 0) * 1000 + 0.5)) }, "\\t")
    end
  end)
end`;
const drain = (): Row[] => parseRows(String(lua("local r = ParitySpells.rows ParitySpells.rows = {} return table.concat(r, '\\n')")[0] ?? ""));
let packetsSince = 0;
function packets(match: string): string[] {
  const answer = agent(["packets", "--match", match, "--since", String(packetsSince)]) as { entries?: { hex: string; dir: string }[]; last?: number };
  packetsSince = answer.last ?? packetsSince;
  return (answer.entries ?? []).filter((p) => p.dir === "in").map((p) => p.hex);
}
const names = (): Record<number, string> => Object.fromEntries(Object.values(KIT).map((id) => [id, String(lua(`return (GetSpellInfo(${id}))`)[0])]));
const mana = (): [number, number] => lua("return UnitPower('player', 0), UnitPowerMax('player', 0)") as [number, number];
async function waitFree(timeoutMs = 15_000): Promise<void> {
  agent(["wait", `not UnitCastingInfo('player') and not UnitChannelInfo('player') and select(2, GetSpellCooldown((GetSpellInfo(${KIT.fireball})))) == 0`, "--timeout", String(timeoutMs)]);
}
const cast = (id: number) => lua(`CastSpellByName((GetSpellInfo(${id})))`);
const has = (unit: "player" | "target", id: number): boolean => Boolean(lua(`for i = 1, 40 do local _, _, _, _, _, _, x, src, _, _, sid = Unit${unit === "player" ? "Buff" : "Debuff"}('${unit}', i) if sid == ${id} and (${unit === "player"} or src == 'player') then return x end end return nil`)[0]);

const [command] = process.argv.slice(2);
const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
mkdirSync(OUT, { recursive: true });

if (command === "setup") {
  // The buffs as S0's setup gives them (parity-character.ts), then the dummy at the player's spot, the player 30 yd back.
  say([...specOf("mage", "ranged").self, ...RAID_BUFFS].map((s) => `.aura ${s}`));
  await sleep(1500);
  const state = agent(["state"]) as { player?: { position?: { x: number; y: number; z: number; o?: number; facing?: number } } };
  const p = state.player?.position;
  if (!p) throw new Error("no player position in agent state");
  const o = p.o ?? p.facing ?? 0;
  // .npc add temp (cs_npc.cpp l.151): not saved to acore_world.creature, unlike .npc add (l.256 SaveToDB).
  say([".npc add temp 31146"]);
  await sleep(1500);
  say([`.go xyz ${(p.x - DISTANCE * Math.cos(o)).toFixed(3)} ${(p.y - DISTANCE * Math.sin(o)).toFixed(3)} ${p.z.toFixed(3)}`]);
  await sleep(2500);
  agent(["click-unit", "31146"]);
  agent(["camera", "--at", "31146", "--face"]);
  lua(COLLECTOR);
  console.log(JSON.stringify({ target: lua("return UnitName('target'), UnitLevel('target')"), names: names() }));
} else if (command === "probe") {
  // Step 3 of Task 3: COMBAT_LOG_EVENT_UNFILTERED in Lua, or the fallback to the damage log packets.
  lua(COLLECTOR);
  drain();
  await waitFree();
  cast(KIT.fireBlast);
  await sleep(3000);
  const rows = drain();
  const logged = rows.filter((r) => r.kind === "log" && (r.event === "SPELL_DAMAGE" || r.event === "SPELL_MISSED"));
  const raw = packets("SPELLNONMELEEDAMAGELOG").length + packets("SPELLLOGMISS").length;
  console.log(JSON.stringify({ combatLogRows: logged.length, damagePackets: raw, sample: logged[0] }));
} else if (command === "exact") {
  lua(COLLECTOR);
  drain();
  packets("SPELL_");
  say([".cheat power off"]);
  const casts: { spell: number; start: number | null; go: number | null; castMs: number | null; gcdMs: number | null; clearcasting: boolean; max: number }[] = [];
  for (const id of [KIT.fireball, KIT.pyroblast, KIT.scorch, KIT.fireBlast, KIT.livingBomb]) {
    for (let attempt = 0; attempt < 3; attempt++) {
      // A cost sample at full mana: no regeneration while full (Player::Regenerate, S1a's note), so max − power left is the cost.
      agent(["wait", "UnitPower('player', 0) == UnitPowerMax('player', 0)", "--timeout", "120000"]);
      await waitFree();
      const clearcasting = has("player", 12536), [, max] = mana();
      cast(id);
      await sleep(id === KIT.pyroblast ? 6000 : 4500);
      const start = packets("SMSG_SPELL_START").map(decodeSpellStart).find((s) => s.spell === id);
      const go = packets("SMSG_SPELL_GO").map(decodeSpellGo).find((s) => s.spell === id);
      const rows = drain();
      const started = rows.find((r) => r.kind === "start");
      const done = rows.find((r) => r.kind === "succeeded");
      casts.push({ spell: id, start: start?.power ?? null, go: go?.power ?? null, castMs: started?.kind === "start" ? started.castMs : null,
        gcdMs: done?.kind === "succeeded" ? done.gcdMs : null, clearcasting, max });
      if (!clearcasting) break;
    }
  }
  // Evocation from about half mana: its energize ticks and the channel's end.
  while (mana()[0] > mana()[1] / 2) { await waitFree(); cast(KIT.fireball); await sleep(4000); }
  drain();
  await waitFree();
  const [before, max] = mana();
  cast(KIT.evocation);
  await sleep(10_000);
  const evocation = { before, max, rows: drain() };
  writeFileSync(`${OUT}/paritymag-exact.json`, `${JSON.stringify({ source: "AzerothCore reference server via the reference client (tools/parity-spells.ts exact)", taken: new Date().toISOString(), names: names(), casts, evocation }, null, 1)}\n`);
  console.log(`${OUT}/paritymag-exact.json`, casts.length, "casts");
} else if (command === "stats") {
  // The statistical run: .cheat power keeps the mana full and costs nothing (Spell.cpp l.5515, Player.cpp l.1893), so a
  // fixed program runs for hours. Resumable: rows are appended every 50 casts.
  const file = `${OUT}/paritymag-stats.json`;
  const fixture = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { source: "AzerothCore reference server via the reference client (tools/parity-spells.ts stats)", taken: new Date().toISOString(), names: names(), casts: 0, rows: [] as Row[] };
  const target = Number(flag("casts") ?? 2400);
  lua(COLLECTOR);
  drain();
  say([".cheat power on"]);
  let step = fixture.casts as number;
  while (step < target) {
    await waitFree();
    // The fixed program (also in tests/parity-view.ts SEQUENCE): Hot Streak → Pyroblast; no own Living Bomb → Living
    // Bomb; Improved Scorch missing → Scorch; every 5th step Fire Blast (when ready); every 25th a hard Pyroblast;
    // else Fireball.
    const id = has("player", 48108) ? KIT.pyroblast : !has("target", 55360) ? KIT.livingBomb : !has("target", 22959) ? KIT.scorch
      : step % 25 === 24 ? KIT.pyroblast : step % 5 === 4 ? KIT.fireBlast : KIT.fireball;
    cast(id);
    step++;
    if (step % 50 === 0 || step === target) {
      await sleep(4000);
      fixture.rows.push(...drain());
      fixture.casts = step;
      writeFileSync(file, `${JSON.stringify(fixture)}\n`);
      console.log(step, "casts", fixture.rows.length, "rows");
    }
  }
  say([".cheat power off"]);
} else if (command === "done") {
  agent(["click-unit", "31146"]);
  say([".npc delete", ".cheat power off"]);
} else {
  throw new Error("usage: node tools/parity-spells.ts setup|probe|exact|stats|done");
}
```

Check `agent.ts packets`' answer shape (Step 1): the field names of its entries and its "last" position. Correct the `packets()` helper to them. The `.go xyz` and `click-unit`/`camera --face` lines follow what `agent.ts` offers; if facing the dummy needs another command, use the one `agent.ts` has, and say which.

- [ ] **Step 3: Typecheck**

Run: `npx tsc --noEmit -p .`
Expected: no type errors.

- [ ] **Step 4: Stage**

`git add tools/parity-spells.ts`

---

### Task 3: The setup and the probe (on the reference servers)

This task runs the tool against the running servers; it writes no code unless the probe fails.

- [ ] **Step 1: Log in and set up**

Start the preview servers `gateway` and `web`, and open the page. Then run `bash tools/parity-login.sh Paritymag` and `node tools/parity-spells.ts setup`.
Expected: `{"target":["Heroic Training Dummy",83],"names":{…}}`, with the deDE names (Feuerball, Pyroschlag, Versengen, Feuerschlag, Lebende Bombe, Hervorrufung).

Check the distance: `node tools/agent.ts state` gives the player's position, and `node tools/agent.ts objects` gives the dummy's. Note both in the task's report. The fixture's distance is computed from them in Task 4.

- [ ] **Step 2: The S0 stats of the moment**

Run `node tools/parity-character.ts read mage:ranged`. It rewrites `tests/fixtures/sheets/mage-ranged.json` with Paritymag's stats as they are now. Then run `node --test tests/engine-sheet-parity.test.ts`.
Expected: PASS, as in S0. If it fails, Paritymag's gear or buffs differ from S0's: re-run `node tools/parity-character.ts setup mage:ranged` and `read`, and report it. The spell tests rely on the sheet being right.

Do not stage the rewritten sheet fixture unless its values changed; if they did, report why.

- [ ] **Step 3: The probe**

Run: `node tools/parity-spells.ts probe`
Expected: `combatLogRows` ≥ 1 and a sample with the event `SPELL_DAMAGE` (or `SPELL_MISSED`) and spell 42873.

- **If `combatLogRows` is 0 and `damagePackets` > 0:** the reference client does not fire COMBAT_LOG_EVENT_UNFILTERED into Lua for these entries. Use the fallback: add decoders for SMSG_SPELLNONMELEEDAMAGELOG, SMSG_PERIODICAURALOG, SMSG_SPELLLOGMISS and SMSG_SPELLENERGIZELOG to `tools/parity-spells-decode.ts`. Follow `Unit::SendSpellNonMeleeDamageLog`, `SendPeriodicAuraLog` (U l.6624 on), `SendSpellMiss` and `SendEnergizeSpellLog`, with the field order `src/world/SpellLog.ts` documents. Each decoder gets a test like Task 1's. `exact` and `stats` then read `packets` instead of the Lua rows, and store the decoded entries in the same row shape (`kind: "log"`).
- **If both are 0:** the cast did not happen. Read the UI errors (`node tools/agent.ts errors`) and the chat, fix the setup (target, facing, range), and run the probe again.

- [ ] **Step 4: Note what was found**

Write the probe's result in the task's report: which path the capture uses, the sample row, the distance.

---

### Task 4: The capture

- [ ] **Step 1: The exact part**

Run: `node tools/parity-spells.ts exact`
Expected: `tests/fixtures/spells/paritymag-exact.json 5 casts` (more with Clearcasting retries).

Open the file and check:
- every cast has `start` (or `null` for an instant without SMSG_SPELL_START), `go`, `castMs` for the cast-time spells, `gcdMs` for the instants;
- `evocation.rows` has SPELL_PERIODIC_ENERGIZE entries of spell 12051.

- [ ] **Step 2: The statistical part**

Run in the background, because it takes about two hours: `node tools/parity-spells.ts stats --casts 2400`. Re-run the same command after an interruption; it resumes from the fixture. Watch with `node tools/agent.ts state` that Paritymag keeps casting and the dummy stays targeted.
Expected at the end: about 2400 casts, tens of thousands of rows, `.cheat power` off again.

Then run `node tools/parity-spells.ts done`.

- [ ] **Step 3: Read the capture for AzerothCore's own behaviour**

Before writing tests, look at the rows. Note in the task's report:
- whether Surging Power 71600's stacks are ever removed (SPELL_AURA_REMOVED for 71600), the open question from S1b;
- whether Ignite's ticks (12654) are ever partially resisted;
- whether the Improved Scorch debuff (22959) ever misses (SPELL_MISSED 22959).

- [ ] **Step 4: Stage**

`git add tests/fixtures/spells/paritymag-exact.json tests/fixtures/spells/paritymag-stats.json`

---

### Task 5: The engine's view of a logged event

**Files:**
- Create: `tests/parity-view.ts`

- [ ] **Step 1: Write the view**

Create `tests/parity-view.ts`:

```ts
// The engine's view of the reference capture (stage S1b2): Paritymag's sheet (enhancements false, as S0's
// parity), the dummy, and for any logged moment the buffs and debuffs up then, from the log's aura entries.
// Shared by tests/engine-spell-parity.test.ts and tests/engine-spell-parity-stats.test.ts.

import exact from "./fixtures/spells/paritymag-exact.json" with { type: "json" };
import stats from "./fixtures/spells/paritymag-stats.json" with { type: "json" };
import sheetFixture from "./fixtures/sheets/mage-ranged.json" with { type: "json" };
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Aura, Unit } from "../src/engine/types.ts";
import type { Row } from "../tools/parity-spells-decode.ts";

export const EXACT = exact as unknown as { names: Record<string, string>; casts: { spell: number; start: number | null; go: number | null; castMs: number | null; gcdMs: number | null; clearcasting: boolean; max: number }[]; evocation: { before: number; max: number; rows: Row[] } };
export const STATS = stats as unknown as { names: Record<string, string>; casts: number; rows: Row[] };

/** The log's entries, in order. */
export type LogRow = Extract<Row, { kind: "log" }>;
export const logRows = (rows: Row[]): LogRow[] => rows.filter((r): r is LogRow => r.kind === "log");
export const spellOf = (r: LogRow): number => Number(r.params[0]);
export const num = (s: string | undefined): number => (s === undefined || s === "nil" ? 0 : Number(s));

/** SPELL_DAMAGE and SPELL_PERIODIC_DAMAGE values (src/world/SpellLog.ts): amount, overkill, school, resisted, blocked, absorbed, critical. */
export const damageOf = (r: LogRow) => ({ amount: num(r.params[3]), resisted: num(r.params[6]), absorbed: num(r.params[8]), crit: r.params[9] !== "nil" && r.params[9] !== undefined && r.params[9] !== "false" });

const PLAYER_GUID_OF = (rows: LogRow[]) => rows.find((r) => r.event === "SPELL_CAST_SUCCESS" && spellOf(r) === 42833)?.source;

/** Paritymag as the engine sees it at a logged moment: the sheet, and the held buffs of the log (71605, 71600 with stacks, 70753, 12536, 48108). */
export function mageAt(rows: LogRow[], index: number): Unit {
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: (sheetFixture as { race?: number }).race ?? 7, icc: false, enhancements: false });
  const unit: Unit = { id: 0, kind: "player", name: "Paritymag", cls: "mage", role: "ranged", level: 80, pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7,
    hp: 1, maxHp: 1, alive: true, target: 1, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {}, sheet };
  unit.auras = heldAt(rows, index, PLAYER_GUID_OF(rows) ?? "", [71605, 71600, 70753, 12536, 48108]).map((a) => ({ ...a, source: 0 }));
  return unit;
}

/** The dummy at a logged moment: its debuffs of the log (22959). */
export function dummyAt(rows: LogRow[], index: number): Unit {
  const dest = rows.find((r) => r.event === "SPELL_DAMAGE")?.dest ?? "";
  return { id: 1, kind: "boss", name: "Heroic Training Dummy", level: 83, pos: { x: 30, y: 0 }, facing: 0, combatReach: 2.5, runSpeed: 0, hp: 1e9, maxHp: 1e9, alive: true,
    target: null, move: { kind: "none" }, threat: [], cast: null, swingAt: 0, ai: {}, auras: heldAt(rows, index, dest, [22959]).map((a) => ({ ...a, source: 0 })) };
}

/** The auras of `spells` on the unit `guid` just before row `index`, from SPELL_AURA_APPLIED, _APPLIED_DOSE, _REMOVED, _REMOVED_DOSE. */
function heldAt(rows: LogRow[], index: number, guid: string, spells: number[]): Aura[] {
  const held = new Map<number, number>();
  for (let i = 0; i < index; i++) {
    const r = rows[i]!;
    if (r.dest !== guid || !spells.includes(spellOf(r))) continue;
    if (r.event === "SPELL_AURA_APPLIED" || r.event === "SPELL_AURA_REFRESH") held.set(spellOf(r), held.get(spellOf(r)) ?? 1);
    else if (r.event === "SPELL_AURA_APPLIED_DOSE" || r.event === "SPELL_AURA_REMOVED_DOSE") held.set(spellOf(r), num(r.params[4]));
    else if (r.event === "SPELL_AURA_REMOVED") held.delete(spellOf(r));
  }
  return [...held].map(([spell, stacks]) => ({ spell, until: Infinity, source: 0, since: 0, ...(stacks > 1 ? { stacks } : {}) }));
}
```

Check two things against `src/world/Auras.ts` and `src/world/SpellLog.ts`, and correct `damageOf` and `heldAt` to them:
- the index of the stack count in SPELL_AURA_APPLIED_DOSE's values;
- whether `critical` is logged as `1` or `true`.

If the S0 sheet fixture does not carry the race, read Paritymag's race once (`UnitRace('player')`), and write it as a constant in this file with a comment.

- [ ] **Step 2: Stage**

`git add tests/parity-view.ts`

---

### Task 6: The exact comparisons

**Files:**
- Test: `tests/engine-spell-parity.test.ts`

- [ ] **Step 1: Write the exact tests**

Create `tests/engine-spell-parity.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { castTimeOf, critDamage, damageDone, damageTaken, gcdOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageOf, dummyAt, EXACT, logRows, mageAt, spellOf, STATS, type LogRow } from "./parity-view.ts";

const rows = logRows(STATS.rows);
const f = Math.fround;
const pct = (b: number, p: number) => Math.trunc(f(f(b * p) / 100));

/** The engine's range of one direct spell's hit before resist, for the moment of row i: its points … points + dieSides − 1, done and taken. */
function range(spell: number, i: number): [number, number] {
  const mage = mageAt(rows, i), dummy = dummyAt(rows, i), s = spellInfo(spell);
  const e = s.effects.find((x) => x.effect === 2)!;
  const at = (v: number) => damageTaken(mage, dummy, s, damageDone(mage, dummy, s, e.i, v, "direct"), "direct");
  return [at(e.points), at(e.points + Math.max(e.dieSides, 1) - 1)];
}
const hits = (spell: number) => rows.map((r, i) => ({ r, i })).filter(({ r }) => r.event === "SPELL_DAMAGE" && spellOf(r) === spell);

for (const spell of [42833, 42891, 42859, 42873, 55362]) {
  test(`${spell}: every non-crit hit before resist lies in the engine's range, and the range's ends are reached (U l.8536–8810)`, () => {
    const seen = hits(spell).filter(({ r }) => !damageOf(r).crit);
    assert.ok(seen.length >= 100, `${seen.length} non-crit hits`);
    let low = Infinity, high = -Infinity, lowEnd = 0, highEnd = 0;
    for (const { r, i } of seen) {
      const { amount, resisted, absorbed } = damageOf(r), value = amount + resisted + absorbed, [min, max] = range(spell, i);
      assert.ok(value >= min && value <= max, `${spell} row ${i}: ${value} outside ${min}–${max}`);
      if (value - min < low) { low = value - min; lowEnd = max - min; }
      if (max - value < high || high === -Infinity) { high = max - value; highEnd = max - min; }
    }
    assert.ok(low <= Math.max(1, lowEnd * 0.03) && high <= Math.max(1, highEnd * 0.03), `ends: ${low} above the minimum, ${high} below the maximum`);
  });

  test(`${spell}: every crit is the crit bonus of a value in that range (U l.9200–9235)`, () => {
    for (const { r, i } of hits(spell).filter(({ r }) => damageOf(r).crit)) {
      const { amount, resisted, absorbed } = damageOf(r), value = amount + resisted + absorbed, [min, max] = range(spell, i);
      const mage = mageAt(rows, i), dummy = dummyAt(rows, i), s = spellInfo(spell);
      assert.ok(value >= critDamage(mage, dummy, s, min) && value <= critDamage(mage, dummy, s, max), `${spell} crit row ${i}: ${value}`);
    }
  });
}

test("Living Bomb's ticks are exact (no die), crit ticks its crit bonus (Glyph of Living Bomb)", () => {
  for (const [i, r] of rows.entries()) {
    if (r.event !== "SPELL_PERIODIC_DAMAGE" || spellOf(r) !== 55360) continue;
    const mage = mageAt(rows, i), dummy = dummyAt(rows, i), s = spellInfo(55360), e = s.effects.find((x) => x.aura === 3)!;
    const tick = damageTaken(mage, dummy, s, damageDone(mage, dummy, s, e.i, e.points, "dot"), "dot");
    const { amount, resisted, absorbed, crit } = damageOf(r);
    assert.equal(amount + resisted + absorbed, crit ? critDamage(mage, dummy, s, tick) : tick, `row ${i}`);
  }
});

/**
 * Ignite replayed as AzerothCore does it (MAGE l.744–756, U l.15935–15960): each fire crit (and Living Bomb tick crit)
 * of the player queues int32(int32(damage × 40 / 100) / 2) + the unticked rest at its time + 400 ms; a queued apply
 * resets the tick timer. Each logged Ignite tick (before resist) must be the current per-tick amount. Events within
 * 60 ms of a 400 ms boundary or of a tick are ambiguous on the client's clock and are skipped; at most 5 % may be.
 */
test("each Ignite tick against the crits before it, with the 400 ms munching", () => {
  type Ignite = { perTick: number; ticks: number };
  let current: Ignite | null = null;
  const queue: { at: number; amount: number }[] = [];
  let compared = 0, skipped = 0;
  for (const r of rows) {
    const t = r.t * 1000;
    while (queue.length && queue[0]!.at <= t) { const q = queue.shift()!; current = { perTick: q.amount, ticks: 0 }; }
    const spell = spellOf(r);
    if (r.event === "SPELL_PERIODIC_DAMAGE" && spell === 12654) {
      const near = queue.some((q) => Math.abs(q.at - t) < 60);
      if (near || !current) { skipped++; continue; }
      const { amount, resisted, absorbed } = damageOf(r);
      assert.equal(amount + resisted + absorbed, current.perTick, `Ignite tick at ${r.t}`);
      current.ticks++;
      compared++;
    } else if ((r.event === "SPELL_DAMAGE" || (r.event === "SPELL_PERIODIC_DAMAGE" && spell === 55360)) && damageOf(r).crit && (spellInfo(spell).school & 4)) {
      const part = Math.trunc(pct(damageOf(r).amount, 40) / 2);
      const rest = current ? Math.trunc((current.perTick * Math.max(2 - current.ticks, 0)) / 2) : 0;
      queue.push({ at: t + 400, amount: part + rest });
      queue.sort((a, b) => a.at - b.at);
    }
  }
  assert.ok(compared > 100 && skipped <= (compared + skipped) * 0.05, `${compared} compared, ${skipped} skipped`);
});

test("cast times and GCDs as the server sent them (SMSG_SPELL_START's cast time; the client's GCD after an instant)", () => {
  const mage = mageAt(rows, 0);
  for (const c of EXACT.casts) {
    const s = spellInfo(c.spell);
    if (c.castMs !== null) assert.equal(c.castMs, castTimeOf(mage, s), `cast time of ${c.spell}`);
    if (c.gcdMs !== null && castTimeOf(mage, s) === 0) assert.ok(Math.abs(c.gcdMs - gcdOf(mage, s)) <= 50, `GCD of ${c.spell}: ${c.gcdMs}`);
  }
});

test("mana per cast at full mana: max − the power left in SMSG_SPELL_GO (no regeneration while full)", () => {
  const mage = mageAt(rows, 0);
  for (const c of EXACT.casts.filter((x) => !x.clearcasting && x.go !== null)) assert.equal(c.max - c.go!, powerCostOf(mage, spellInfo(c.spell)), `cost of ${c.spell}`);
});

test("Evocation: 15 % of max mana per tick", () => {
  const ticks = logRows(EXACT.evocation.rows).filter((r) => r.event === "SPELL_PERIODIC_ENERGIZE" && spellOf(r) === 12051);
  assert.ok(ticks.length >= 3);
  for (const r of ticks.slice(0, -1)) assert.equal(Number(r.params[3]), Math.trunc((15 * EXACT.evocation.max) / 100));
});
```

Notes for the implementer:
- **The GCD (review of Tasks 1–2, owner's reviewer):** drop the measured GCD comparison. The fixture's `gcdMs` is the FrameXML reference client's own unhasted 1500 ms gate (it starts the GCD from Spell.dbc's StartRecoveryTime when the cast is sent, src/world/Casting.ts `sent`, a known gap), not the server's. Test `gcdOf` against `Spell::TriggerGlobalCooldown` (Spell.cpp l.9264–9303: the SPELLMOD_GLOBAL_COOLDOWN mod, haste by UNIT_MOD_CAST_SPEED for category 133 at 1500 ms, clamped to 1000–1500 ms) instead. The point below on the 50 ms tolerance is superseded.
- **The GCD's 50 ms tolerance** is the client's clock, not the rule. `GetSpellCooldown`'s duration is the client's own value (Wow.exe's formula), and the server's own GCD cannot be read. If the values are exact to the ms, tighten it to equality and say so.
- **The cast time is exact**: it is SMSG_SPELL_START's own field.
- **Hot Streak's instant Pyroblasts** have `castMs === null`; they are skipped by `castMs !== null`.

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-spell-parity.test.ts`
Expected: all PASS.

A failure is a finding, not a test to loosen:
- **A value outside its range:** print the row, the engine's sheet (spell power, crit) and the buffs `mageAt` found. Common causes: a buff the view misses (add it, with the log's spell id), the sheet's spell power off from S0's fixture, or a rule the runner has wrong.
- **An Ignite tick off:** print the queue and the ticks around it. A systematic difference is a rule to fix in the runner (Task 6 of S1b), with the AzerothCore line. Never change the replay to fit.

Report every finding and its fix.

- [ ] **Step 3: Stage**

`git add tests/engine-spell-parity.test.ts`

---

### Task 7: The statistical comparisons

**Files:**
- Test: `tests/engine-spell-parity-stats.test.ts`

- [ ] **Step 1: Write the statistical tests**

Create `tests/engine-spell-parity-stats.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { critChance, missChance, resistTable } from "../src/engine/spells/rolls.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageOf, dummyAt, logRows, mageAt, spellOf, STATS } from "./parity-view.ts";

const rows = logRows(STATS.rows);
const player = rows.find((r) => r.event === "SPELL_CAST_SUCCESS" && spellOf(r) === 42833)!.source;
const mine = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.source === player);
/** |observed − expected| over the binomial standard deviation of a sum of Bernoulli trials with these chances. */
const z = (observed: number, chances: number[]) => {
  const mean = chances.reduce((a, p) => a + p, 0), variance = chances.reduce((a, p) => a + p * (1 - p), 0);
  return Math.abs(observed - mean) / Math.sqrt(variance);
};
const Z = 3.29; // 99.9 %, two-sided

test("at least 2,000 casts", () => assert.ok(STATS.casts >= 2000, `${STATS.casts}`));

test("hit: misses of the direct spells against the engine's miss chance (O l.3564–3635)", () => {
  const outcomes = mine.filter(({ r }) => (r.event === "SPELL_DAMAGE" || (r.event === "SPELL_MISSED" && r.params[3] === "MISS")) && [42833, 42891, 42859, 42873, 55362].includes(spellOf(r)));
  const chances = outcomes.map(({ r, i }) => missChance(mageAt(rows, i), dummyAt(rows, i), spellInfo(spellOf(r))) / 10000);
  const misses = outcomes.filter(({ r }) => r.event === "SPELL_MISSED").length;
  assert.ok(z(misses, chances) < Z, `${misses} misses of ${outcomes.length}`);
});

for (const spell of [42833, 42891, 42859, 42873, 55362]) {
  test(`crit of ${spell} against the engine's chance with the debuffs of the moment (U l.8892–9198)`, () => {
    const hits = mine.filter(({ r }) => r.event === "SPELL_DAMAGE" && spellOf(r) === spell);
    const chances = hits.map(({ i }) => critChance(mageAt(rows, i), dummyAt(rows, i), spellInfo(spell)) / 100);
    assert.ok(z(hits.filter(({ r }) => damageOf(r).crit).length, chances) < Z);
  });
}

test("partial resists: the 0, 10 and 20 % steps at the engine's weights (U l.2306–2385)", () => {
  const steps = [0, 0, 0];
  let n = 0;
  for (const { r } of mine) {
    if (r.event !== "SPELL_DAMAGE" && r.event !== "SPELL_PERIODIC_DAMAGE") continue;
    const { amount, resisted, absorbed } = damageOf(r), before = amount + resisted + absorbed;
    if (before < 100) continue;
    const step = [0, 1, 2].find((k) => resisted === Math.trunc((before * k) / 10));
    assert.ok(step !== undefined, `resisted ${resisted} of ${before} is no step`);
    steps[step]!++;
    n++;
  }
  const table = resistTable(80, 83, 0);
  for (const k of [0, 1, 2]) assert.ok(z(steps[k]!, Array(n).fill(table[k]!)) < Z, `step ${k}: ${steps[k]} of ${n}`);
});

test("Hot Streak: exactly where two crits in a row of its spells come (MAGE l.1272–1294, chance 100)", () => {
  let streak = 0;
  const expected: number[] = [];
  for (const { r } of mine) {
    if (!(r.event === "SPELL_DAMAGE" && [42833, 42859, 42873, 55362].includes(spellOf(r)))) continue;
    if (!damageOf(r).crit) { streak = 0; continue; }
    if (++streak >= 2) { streak = 0; expected.push(r.t); }
  }
  const procs = mine.filter(({ r }) => r.event === "SPELL_AURA_APPLIED" && spellOf(r) === 48108).map(({ r }) => r.t);
  assert.equal(procs.length, expected.length);
  procs.forEach((t, k) => assert.ok(Math.abs(t - expected[k]!) < 0.2, `proc ${k} at ${t}, expected ${expected[k]}`));
});

test("Clearcasting on 10 % of the mage's damaging hits (Arcane Concentration, procChance 10)", () => {
  const hits = mine.filter(({ r }) => r.event === "SPELL_DAMAGE" && spellInfo(spellOf(r)).family === 3).length;
  const procs = mine.filter(({ r }) => r.event === "SPELL_AURA_APPLIED" && spellOf(r) === 12536).length;
  assert.ok(z(procs, Array(hits).fill(0.1)) < Z, `${procs} of ${hits}`);
});
```

Before relying on the Hot Streak test, check two of its conditions:
- **A miss does not reset the count.** The loop skips SPELL_MISSED rows, so it does not.
- **A refreshed Hot Streak.** A proc while 48108 is up is a refresh. The client logs it as SPELL_AURA_REFRESH or not at all (`src/world/Auras.ts`). Count refreshes too if the client logs them. If it logs nothing for a refresh, compare only the procs while 48108 was down, and say so in the test's comment.

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-spell-parity-stats.test.ts`
Expected: all PASS.

A z-score at or above 3.29 is a finding. Print the observed and expected counts, look for the rule (the hit table, the crit sum, a debuff the view misses), and report it with the AzerothCore line. Do not widen Z.

**Known limits (review of S1b2).** The capture holds 1,000 casts (the owner: the n we have). At that n a crit chance 2 points off cannot be detected; that needs about 14,000 hits per spell. The creature level penalty of the crit (U l.9109–9116) rests on the source citation, not on the capture. Pyroblast's crits sit at z −2.10 (71 of the engine's 84.2): watch it in a later, larger capture.

- [ ] **Step 3: The whole suite and stage**

Run `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all pass, `all 36 runs identical`.

`git add tests/engine-spell-parity-stats.test.ts`

---

### Task 8: The night report

- [ ] **Step 1: Append the entry**

Append "Spell runner S1b2 (the reference capture)" to `docs/NIGHT-REPORT.md`. It names:
- the tool and its commands;
- the path the capture used: the combat log in Lua, or the packets;
- the counts: casts, hits, crits, Ignite ticks compared and skipped, Hot Streaks;
- every finding and its fix;
- the answers the capture gave: whether Surging Power ever ends, whether Ignite ticks are resisted, whether Improved Scorch's debuff misses;
- that the fixtures came from Paritymag's existing gear and talents with the buffs re-applied by `.aura`;
- what was not verified: the server's own GCD (only the client's) and the proc cooldown's real-clock behaviour.

`git add docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing)

- **Spec coverage, build step 5:**
  - the tool (tools/parity-spells.ts) with `.npc add` → Task 2. It uses `.npc add temp`: `.npc add` saves the spawn to the world database (cs_npc.cpp l.256), `temp` does not. The owner may prefer the plain command.
  - the real cast path (CastSpellByName via `lua`) → Task 2;
  - the combat log through COMBAT_LOG_EVENT_UNFILTERED in a Lua table, with a probe and the packet fallback → Tasks 2 and 3;
  - the fixtures in `tests/fixtures/spells/` → Task 4;
  - **exact:** ranges, crit multiplier, Ignite against the crit before it, Living Bomb's ticks and explosion, cast and GCD times, mana per cast, Evocation → Task 6;
  - **statistical:** hit, crit, resist, Hot Streak, Clearcasting over ≥ 2,000 casts → Task 7;
  - the earlier sessions (parity-login.sh, Paritymag's gear and talents, `.aura`) → the rules and Task 3.
- **Types:**
  - `Row`, `decodeSpellStart`, `decodeSpellGo`, `parseRows` (Task 1);
  - `EXACT`, `STATS`, `LogRow`, `logRows`, `spellOf`, `num`, `damageOf`, `mageAt`, `dummyAt` (Task 5);
  - the engine's `castTimeOf`, `gcdOf`, `powerCostOf`, `damageDone`, `damageTaken`, `critDamage`, `critChance`, `missChance`, `resistTable` (S1a and S1b).
- **Open readings marked as steps:**
  - the SPELL_START and SPELL_GO writers (Task 1 Step 1);
  - the agent's answers and the client's Lua (Task 2 Step 1);
  - the log's value order and the aura dose field (Task 5 Step 1);
  - the refresh logging of Hot Streak (Task 7 Step 1).
- **Where exactness has a tolerance, and why:**
  - the client's GCD (50 ms, the client's clock);
  - Ignite's ambiguous ticks (60 ms around a 400 ms boundary, at most 5 % skipped);
  - the range's ends (reached within 3 % of the range at ≥ 100 samples).

  Every value check itself is exact.
