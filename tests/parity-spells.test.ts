import { test } from "node:test";
import assert from "node:assert/strict";
import { Lua, LuaType } from "../src/lua/Lua.ts";
import { parseRows } from "../tools/parity-spells-decode.ts";
import {
  AURA, behind, castCode, castOf, casterOf, COLLECTOR, DISTANCE, DRAIN, DRAIN_ERRORS, FREE, KIT, KIT_CHECK, kitGaps, nextSpell,
  buffsDue, GoMerger, PACKET_LOG, playerGoes, PROGRAM_STATE, received, withGoMisses, type PacketEntry,
} from "../tools/parity-spells.ts";

// The tool's own parts, offline: its Lua run in a Lua 5.1 VM against a stand-in for the interface's API (the values as
// src/world/CastApi.ts, SpellApi.ts and WorldApi.ts return them), the program, the placement and the packet log.

type Value = string | number | boolean | null;

/** The interface's API as far as the tool's Lua uses it; `World` holds what each function answers. */
const API = `
World = { time = 100, casting = nil, cooldowns = {}, buffs = {}, debuffs = {}, known = {}, casts = {},
  names = { [${KIT.fireball}] = "Feuerball", [${KIT.fireBlast}] = "Feuerschlag", [${KIT.livingBomb}] = "Lebende Bombe" } }
local handlers = {}
function CreateFrame()
  local frame = {}
  function frame:RegisterEvent(event) handlers[event] = true end
  function frame:SetScript(_, fn) Fire = function(event, ...) if handlers[event] then fn(frame, event, ...) end end end
  return frame
end
function GetTime() return World.time end
function GetSpellInfo(id) return World.names[id] end
function GetSpellLink(name) for id, n in pairs(World.names) do if n == name and World.known[id] then return "|cff71d5ff|Hspell:" .. id .. "|h[" .. n .. "]|h|r" end end end
function IsSpellKnown(id) if World.known[id] then return 1 end end
function CastSpellByID(id) World.casts[#World.casts + 1] = id end
function UnitCastingInfo(unit) local c = World.casting if unit == "player" and c then return c.name, "", c.name, "icon", c.start, c["end"], nil, 1, nil end end
function UnitChannelInfo() return nil end
function GetSpellCooldown(name) local d = World.cooldowns[name] or 0 return d > 0 and World.time or 0, d, 1 end
local function aura(list, unit, i) local a = list[i] if a then return "Aura", "", "icon", 1, nil, 0, 0, a.caster, nil, nil, a.id end end
function UnitBuff(unit, i) if unit == "player" then return aura(World.buffs, unit, i) end end
function UnitDebuff(unit, i) if unit == "target" then return aura(World.debuffs, unit, i) end end
`;

/** Runs a piece of the tool's Lua as the agent does (statements with a return): its values. */
function run(vm: Lua, code: string): Value[] {
  vm.run(`local function pack(...) return { n = select("#", ...), ... } end __OUT = pack((function() ${code} end)())`, "=tool");
  vm.getGlobal("__OUT");
  vm.getField(-1, "n");
  const n = vm.toNumber(-1) ?? 0;
  vm.pop(1);
  const values: Value[] = [];
  for (let i = 1; i <= n; i++) {
    const type = vm.rawGetI(-1, i);
    values.push(type === LuaType.Nil ? null : type === LuaType.Boolean ? vm.toBoolean(-1) : type === LuaType.Number ? vm.toNumber(-1)! : vm.toString(-1)!);
    vm.pop(1);
  }
  vm.pop(1);
  return values;
}

function withInterface(body: (vm: Lua) => void): void {
  const vm = Lua.create();
  try {
    vm.run(API, "=api");
    run(vm, COLLECTOR);
    body(vm);
  } finally {
    vm.close();
  }
}

test("the collector keeps a combat log entry without names and flags, a cast start and a success with the GCD", () => {
  withInterface((vm) => {
    vm.run(`Fire("COMBAT_LOG_EVENT_UNFILTERED", 1732300000.1254, "SPELL_DAMAGE", "0x0000000000000042", "Paritymag", 0x511,
      "0xF130007992000123", "Heroic Training Dummy", 0xa48, 42833, "Feuerball", 4, 7012, -1, 4, nil, nil, nil, true, nil, nil)`, "=fire");
    vm.run(`World.time = 101.5 World.casting = { name = "Feuerball", start = 101500, ["end"] = 103763 } Fire("UNIT_SPELLCAST_START", "player", "Feuerball", "", 7)`, "=fire");
    vm.run(`World.time = 104.25 World.casting = nil World.cooldowns.Feuerball = 1.5 Fire("UNIT_SPELLCAST_SUCCEEDED", "player", "Feuerschlag", "", 8)`, "=fire");
    vm.run(`Fire("UNIT_SPELLCAST_SUCCEEDED", "target", "Feuerschlag", "", 9) Fire("UI_ERROR_MESSAGE", "Ziel ist außer Reichweite.")`, "=fire");
    const rows = parseRows(String(run(vm, DRAIN)[0]));
    assert.deepEqual(rows, [
      { kind: "log", t: 1732300000.125, event: "SPELL_DAMAGE", source: "0x0000000000000042", dest: "0xF130007992000123",
        params: ["42833", "Feuerball", "4", "7012", "-1", "4", "nil", "nil", "nil", "true", "nil", "nil"] },
      { kind: "start", t: 101.5, name: "Feuerball", castMs: 2263 },
      { kind: "succeeded", t: 104.25, name: "Feuerschlag", gcdMs: 1500 },
    ]);
    assert.deepEqual(run(vm, DRAIN), [""], "a drain empties the rows");
    assert.deepEqual(run(vm, DRAIN_ERRORS), ["Ziel ist außer Reichweite."]);
    assert.deepEqual(run(vm, DRAIN_ERRORS), [""]);
  });
});

test("installing the collector twice keeps one frame (no doubled rows)", () => {
  withInterface((vm) => {
    run(vm, COLLECTOR);
    vm.run(`Fire("UNIT_SPELLCAST_SUCCEEDED", "player", "Feuerball", "", 1)`, "=fire");
    assert.equal(parseRows(String(run(vm, DRAIN)[0])).length, 1);
  });
});

test("the cast goes through CastSpellByID (a name would take rank 1, SpellApi.ts spellAt) and clears the old UI errors", () => {
  withInterface((vm) => {
    vm.run(`Fire("UI_ERROR_MESSAGE", "old")`, "=fire");
    run(vm, castCode(KIT.fireBlast));
    assert.deepEqual(run(vm, "return World.casts[1], #ParitySpells.errors"), [KIT.fireBlast, 0]);
  });
});

test("free: no cast bar, no channel, no GCD", () => {
  withInterface((vm) => {
    assert.deepEqual(run(vm, `return ${FREE}`), [true]);
    vm.run(`World.cooldowns.Feuerball = 1.5`, "=set");
    assert.deepEqual(run(vm, `return ${FREE}`), [false]);
    vm.run(`World.cooldowns.Feuerball = 0 World.casting = { name = "Feuerball", start = 1, ["end"] = 2 }`, "=set");
    assert.deepEqual(run(vm, `return ${FREE}`), [false]);
  });
});

test("the program's state: Hot Streak on the player, the own Living Bomb, Improved Scorch by anyone, Fire Blast ready", () => {
  withInterface((vm) => {
    assert.deepEqual(run(vm, PROGRAM_STATE), [false, false, false, true]);
    vm.run(`World.buffs = { { id = ${AURA.clearcasting}, caster = "player" }, { id = ${AURA.hotStreak}, caster = "player" } }
      World.debuffs = { { id = ${AURA.livingBomb}, caster = "raid1" }, { id = ${AURA.improvedScorch}, caster = "raid1" } }
      World.cooldowns.Feuerschlag = 8`, "=set");
    assert.deepEqual(run(vm, PROGRAM_STATE), [true, false, true, false], "another mage's Living Bomb is not ours");
    vm.run(`World.debuffs[1].caster = "player"`, "=set");
    assert.deepEqual(run(vm, PROGRAM_STATE)[1], true);
  });
});

test("the kit check: a spell not known is a gap; a name resolving to rank 1 is not (the casts go by ID)", () => {
  withInterface((vm) => {
    vm.run(`World.known[${KIT.fireball}] = true World.known[${KIT.fireBlast}] = true`, "=set");
    const answer = String(run(vm, KIT_CHECK)[0]);
    assert.match(answer, new RegExp(`${KIT.fireball}=1=${KIT.fireball}`));
    const gaps = kitGaps(answer);
    assert.equal(gaps.length, Object.keys(KIT).length - 2);
    assert.ok(gaps.every((g) => /is not known/.test(g)));
  });
  assert.deepEqual(kitGaps("42833=1=133"), []);
  assert.deepEqual(kitGaps("42833=0=nil"), ["spell 42833 is not known to the character"]);
  assert.deepEqual(kitGaps("42833=1=42833 12051=1=12051"), []);
});

test("the program: Hot Streak, Living Bomb, Improved Scorch, then every 25th a Pyroblast, every 5th a ready Fire Blast, else Fireball", () => {
  const up = { hotStreak: false, livingBomb: true, improvedScorch: true, fireBlastReady: true };
  assert.equal(nextSpell(0, { ...up, hotStreak: true, livingBomb: false }), KIT.pyroblast);
  assert.equal(nextSpell(0, { ...up, livingBomb: false, improvedScorch: false }), KIT.livingBomb);
  assert.equal(nextSpell(0, { ...up, improvedScorch: false }), KIT.scorch);
  assert.equal(nextSpell(24, up), KIT.pyroblast);
  assert.equal(nextSpell(4, up), KIT.fireBlast);
  assert.equal(nextSpell(4, { ...up, fireBlastReady: false }), KIT.fireball);
  assert.equal(nextSpell(5, up), KIT.fireball);
});

test("the placement: the player DISTANCE yd back along its facing, so the dummy at its spot is straight ahead", () => {
  const p = { x: 100, y: 200, z: 30, facing: Math.PI / 3 };
  const to = behind(p, DISTANCE);
  assert.ok(Math.abs(Math.hypot(p.x - to.x, p.y - to.y) - DISTANCE) < 1e-9);
  assert.ok(Math.abs(Math.atan2(p.y - to.y, p.x - to.x) - p.facing) < 1e-9, "facing the old spot");
  assert.equal(to.z, p.z);
});

/** A packed GUID (ObjectGuid::WriteAsPacked). */
function packed(guid: bigint): number[] {
  const bytes: number[] = []; let mask = 0;
  for (let i = 0; i < 8; i++) { const b = Number((guid >> BigInt(8 * i)) & 0xffn); if (b) { mask |= 1 << i; bytes.push(b); } }
  return [mask, ...bytes];
}
const u32 = (n: number) => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
const u64 = (n: bigint) => [...u32(Number(n & 0xffffffffn)), ...u32(Number(n >> 32n))];
const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0")).join("");
const PLAYER = 0x42n, OTHER = 0x43n, DUMMY = 0xf130007992000123n;
const start = (caster: bigint, spell: number, castMs: number, power: number) =>
  hex([...packed(caster), ...packed(caster), 1, ...u32(spell), ...u32(0x800 | 0x2), ...u32(castMs), ...u32(0x2), ...packed(DUMMY), ...u32(power)]);
const go = (caster: bigint, spell: number, power: number) =>
  hex([...packed(caster), ...packed(caster), 1, ...u32(spell), ...u32(0x800 | 0x100), ...u32(5), 1, ...u64(DUMMY), 0, ...u32(0x2), ...packed(DUMMY), ...u32(power)]);
const entry = (seq: number, opcode: string, payload: string, dir: "in" | "out" = "in"): PacketEntry => ({ seq, dir, opcode, size: payload.length / 2, hex: payload });

test("the packet log: the server's packets of the asked opcodes after the mark; lost or cut packets are errors", () => {
  const entries = [entry(10, "SMSG_SPELL_START", "00"), entry(11, "CMSG_CAST_SPELL", "01", "out"), entry(12, "SMSG_SPELL_GO", "0203"), entry(13, "SMSG_UPDATE_OBJECT", "04")];
  assert.deepEqual(received({ last: 13, entries }, 10, ["SMSG_SPELL_START", "SMSG_SPELL_GO"]), [{ opcode: "SMSG_SPELL_GO", hex: "0203" }]);
  assert.throws(() => received({ last: 20 + PACKET_LOG, entries: [] }, 10, ["SMSG_SPELL_GO"]), /some are lost/);
  assert.throws(() => received({ last: 13, entries: [{ ...entry(12, "SMSG_SPELL_GO", "0203"), size: 4096 }] }, 10, ["SMSG_SPELL_GO"]), /4096 bytes, the log kept 2/);
});

test("a cast in the packets: the player's own SMSG_SPELL_START and SMSG_SPELL_GO of that spell", () => {
  const packets = [
    { opcode: "SMSG_SPELL_START", hex: start(OTHER, KIT.fireball, 3000, 5) },
    { opcode: "SMSG_SPELL_START", hex: start(PLAYER, KIT.fireball, 2263, 20_000) },
    { opcode: "SMSG_SPELL_GO", hex: go(PLAYER, 55362, 19_500) },
    { opcode: "SMSG_SPELL_GO", hex: go(PLAYER, KIT.fireball, 19_380) },
  ];
  assert.equal(casterOf(packets[0]!.hex), OTHER);
  const cast = castOf(packets, PLAYER, KIT.fireball);
  assert.deepEqual(cast.start, { caster: PLAYER, spell: KIT.fireball, castMs: 2263, power: 20_000 });
  assert.equal(cast.go?.power, 19_380);
  assert.deepEqual(castOf(packets, PLAYER, KIT.scorch), { start: undefined, go: undefined });
});

test("SMSG_SPELL_GO's misses become SPELL_MISSED after their SPELL_CAST_SUCCESS (the reference client logs none, Casting.ts l.122–131)", () => {
  // Task 3's live packets: a Fireball that hit, a cast start (not a go), a Fireball that missed; a row of another caster.
  const player = 0x69n;
  const packets = [
    { opcode: "SMSG_SPELL_GO", hex: "016901690251a70000000900007d37bc0201c76000aa790030f10002000000dbc760aa7930f1ad5f0000" },
    { opcode: "SMSG_SPELL_START", hex: "016901690251a7000002080000d708000002000000dbc760aa7930f119620000" },
    { opcode: "SMSG_SPELL_GO", hex: "016901690f51a7000000090000f64bbd020001c76000aa790030f10102000000dbc760aa7930f1025a0000" },
  ];
  const goes = playerGoes(packets, player);
  assert.deepEqual(goes.map((g) => [g.spell, g.misses.length]), [[42833, 0], [42833, 1]]);
  const success = (t: number) => ({ kind: "log" as const, t, event: "SPELL_CAST_SUCCESS", source: "0x0000000000000069", dest: "0xF1300079AA0060C7", params: ["42833", "Feuerball", "4"] });
  const other = { kind: "log" as const, t: 2, event: "SPELL_CAST_SUCCESS", source: "0xF1300079AA0060C7", dest: "nil", params: ["1", "x", "1"] };
  const { rows, pending } = withGoMisses([success(1), other, success(3)], goes, player);
  assert.deepEqual(rows, [{ ...success(1), serverMs: 0x02bc377d }, other, { ...success(3), serverMs: 0x02bd4bf6 },
    { kind: "log", t: 3, event: "SPELL_MISSED", source: "0x0000000000000069", dest: "0xF1300079AA0060C7", params: ["42833", "Feuerball", "4", "MISS", "nil"] }]);
  assert.deepEqual(pending, []);
  assert.deepEqual(withGoMisses([success(1)], goes, player).pending.map((g) => g.spell), [42833], "a go whose row comes in the next drain waits");
  assert.throws(() => withGoMisses([success(1), success(3)], goes.slice(1, 2), player), /without its SMSG_SPELL_GO/);
  assert.throws(() => withGoMisses([{ ...success(1), params: ["42873", "Feuerschlag", "4"] }], goes, player), /paired with the SMSG_SPELL_GO of spell 42833/);
});

test("the capture's merger (exact and stats): a go read before its row is drained waits for the next take", () => {
  const player = 0x69n;
  const hit = { opcode: "SMSG_SPELL_GO", hex: "016901690251a70000000900007d37bc0201c76000aa790030f10002000000dbc760aa7930f1ad5f0000" };
  const missed = { opcode: "SMSG_SPELL_GO", hex: "016901690f51a7000000090000f64bbd020001c76000aa790030f10102000000dbc760aa7930f1025a0000" };
  const success = (t: number) => ({ kind: "log" as const, t, event: "SPELL_CAST_SUCCESS", source: "0x0000000000000069", dest: "0xF1300079AA0060C7", params: ["42833", "Feuerball", "4"] });
  const merger = new GoMerger(player);
  merger.received([hit]);
  assert.deepEqual(merger.rows([]), [], "an empty drain");
  assert.equal(merger.pending, 1);
  merger.received([missed]);
  const rows = merger.rows([success(1)]);
  assert.deepEqual(rows.map((r) => r.kind === "log" && r.event), ["SPELL_CAST_SUCCESS"]);
  assert.equal(merger.pending, 1);
  const later = merger.rows([success(3)]);
  assert.deepEqual(later.map((r) => r.kind === "log" && [r.event, r.serverMs ?? null]), [["SPELL_CAST_SUCCESS", 0x02bd4bf6], ["SPELL_MISSED", null]]);
  assert.equal(merger.pending, 0);
});

test("the buffs due: missing, or ending within the margin; a permanent one (duration 0) never", () => {
  withInterface((vm) => {
    vm.run(`World.time = 100
      function UnitBuff(unit, i) local b = World.buffs[i] if unit == "player" and b then return "Aura", "", "icon", 1, nil, b.d, b.x, "player", nil, nil, b.id end end
      World.buffs = { { id = 57623, d = 120, x = 115 }, { id = 43002, d = 3600, x = 3000 }, { id = 48942, d = 0, x = 0 } }`, "=set");
    assert.deepEqual(run(vm, buffsDue([57623, 43002, 48942, 48934], 20)), ["57623 48934"]);
    assert.deepEqual(run(vm, buffsDue([57623, 43002, 48942], -1e9)), [""]);
  });
});
