// The player's WeakAuras on the training page (src/training/auras, 28 Dec 2026): reading his file and an export string, which can show here,
// what they show in a fight, and where. Every aura is invented; the string is written here as LibSerialize and LibDeflate write one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { readSavedVariables, type LuaTable } from "../src/training/auras/luaTable.ts";
import { deserialize, readExport } from "../src/training/auras/exportString.ts";
import { auraOf, below, readAuras, type Aura, type Data } from "../src/training/auras/model.ts";
import { auraNow, filled, Fired, loads, timeText, type AuraMoment } from "../src/training/auras/state.ts";
import { centred, grown, placed, pointOf } from "../src/training/auras/layout.ts";
import { AuraStore } from "../src/training/auras/auraStore.ts";
import { slashCommands, type MacroBook } from "../src/training/macros.ts";
import { clientSide } from "../src/training/inputs.ts";
import { heldAuras } from "../src/training/auraFrames.ts";
import { addAura } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { run } from "../src/engine/world.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const FILE = `
-- a comment
WeakAurasSaved = {
	["dbVersion"] = 52,
	["displays"] = {
		["Row"] = { ["id"] = "Row", ["regionType"] = "dynamicgroup", ["grow"] = "HORIZONTAL", ["align"] = "CENTER", ["space"] = 4, ["selfPoint"] = "CENTER", ["yOffset"] = -100, ["controlledChildren"] = { "Two", "One" }, ["load"] = {} },
		["One"] = { ["id"] = "One", ["parent"] = "Row", ["regionType"] = "icon", ["width"] = 40, ["height"] = 40, ["load"] = {}, ["triggers"] = { { ["trigger"] = { ["type"] = "aura2", ["unit"] = "target", ["debuffType"] = "HARMFUL", ["useName"] = true, ["auranames"] = { "Frost Fever" } } } } },
		["Two"] = { ["id"] = "Two", ["parent"] = "Row", ["regionType"] = "icon", ["width"] = 40, ["height"] = 40, ["load"] = { ["use_never"] = true }, ["triggers"] = { { ["trigger"] = { ["type"] = "spell", ["event"] = "Cooldown Progress (Spell)", ["spellName"] = 49909 } } } },
		["Own Lua"] = { ["id"] = "Own Lua", ["regionType"] = "text", ["load"] = {}, ["triggers"] = { { ["trigger"] = { ["type"] = "custom", ["custom"] = "function() return true end" } } } },
		["A model"] = { ["id"] = "A model", ["regionType"] = "model", ["load"] = {}, ["triggers"] = { { ["trigger"] = { ["type"] = "aura2", ["unit"] = "player" } } } },
	},
}
Other = nil
`;

test("a SavedVariables file is read as data: names, lists, numbers, escapes, comments", () => {
  const all = readSavedVariables('A = { 1, "two\\n\\"x\\"", [5] = -1.5e2, ["k"] = true, }\nB = nil\nC = "\\195\\164"\n');
  const a = all.get("A") as LuaTable;
  assert.deepEqual([a.get(1), a.get(2), a.get(5), a.get("k")], [1, 'two\n"x"', -150, true]);
  assert.equal(all.has("B"), false);
  assert.equal(all.get("C"), "ä");
  assert.throws(() => readSavedVariables("A = {\n1,\n!}"), /line 3/);
});

test("the file's displays: their groups, what cannot work here and why, and 'never load'", async () => {
  const auras = await readAuras(FILE), by = new Map(auras.map((a) => [a.id, a]));
  assert.equal(auras.length, 5);
  assert.deepEqual(by.get("One")!.problems, []);
  assert.equal(by.get("Two")!.never, true);
  assert.deepEqual(by.get("Own Lua")!.problems, ["custom"]);
  assert.deepEqual(by.get("A model")!.problems, ["region"]);
  assert.deepEqual(below(auras, "Row").map((a) => a.id).sort(), ["One", "Row", "Two"]);
  assert.equal(auras.some((a) => JSON.stringify(a.data).includes("function()") && a.problems.length === 0), false);
});

/** LibSerialize's version 1 for strings, small numbers, yes and no, and tables of pairs, as much as an example needs. */
function serialize(value: unknown): number[] {
  if (typeof value === "boolean") return [(value ? 12 : 13) << 3];
  if (typeof value === "number") return value >= 0 && value < 128 && Number.isInteger(value) ? [(value << 1) | 1] : [9 << 3, ...double(value)];
  if (typeof value === "string") { const bytes = [...new TextEncoder().encode(value)]; return bytes.length < 16 ? [(bytes.length << 4) | 2, ...bytes] : [14 << 3, bytes.length, ...bytes]; }
  if (Array.isArray(value)) return [(value.length << 4) | (2 << 2) | 2, ...value.flatMap(serialize)];
  const pairs = Object.entries(value as object);
  return [17 << 3, pairs.length, ...pairs.flatMap(([k, v]) => [...serialize(k), ...serialize(v)])];
}
function double(n: number): Uint8Array { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, n); return new Uint8Array(b.buffer); }
function letters(bytes: Uint8Array): string {
  const set = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const part = bytes.subarray(i, i + 3);
    let n = part[0]! + (part[1] ?? 0) * 256 + (part[2] ?? 0) * 65536;
    for (let k = 0; k <= part.length; k++) { out += set[n % 64]; n = Math.floor(n / 64); }
  }
  return out;
}

test("an export string: letters, deflate, LibSerialize; the group first, then its children", async () => {
  assert.equal(deserialize(Uint8Array.from([1, ...serialize(-2.5)])), -2.5);
  const icon = { id: "Shared icon of a friend", parent: "Shared", regionType: "icon", width: 200.5, load: {}, triggers: [{ trigger: { type: "aura2", unit: "player", debuffType: "HELPFUL", useName: true, auranames: ["Horn of Winter"] } }] };
  const text = `!WA:2!${letters(deflateRawSync(Uint8Array.from([1, ...serialize({ m: "d", d: { id: "Shared", regionType: "group", load: {}, controlledChildren: [icon.id] }, c: [icon] })])))}`;
  assert.equal((await readExport(text)).length, 2);
  const [group, child] = await readAuras(text);
  assert.deepEqual([group!.id, group!.children, child!.id, child!.parent, child!.data.width, child!.problems], ["Shared", [icon.id], icon.id, "Shared", 200.5, []]);
  await assert.rejects(readAuras("!WA:1!abc"));
  await assert.rejects(readAuras(`${text.slice(0, 40)}`));
});

const ICY_TOUCH = 49909, FROST_FEVER = 55095, HORN = 57623;
const NAMES: Record<number, string[]> = { [ICY_TOUCH]: ["icy touch", "eisige berührung"], [FROST_FEVER]: ["frost fever", "frostfieber"], [HORN]: ["horn of winter"] };
const book: MacroBook = { commands: slashCommands(new Map()), spells: new Map([[ICY_TOUCH, "icy touch"], [ICY_TOUCH, "eisige berührung"]].map(([id, n]) => [n as string, id as number])), names: (id) => NAMES[id] ?? [] };

function lab() {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICY_TOUCH]), { enable: true }), side = clientSide(book), left = { ms: 0 };
  const at: AuraMoment = {
    moment: { world, me: dk, side, mods: { shift: false, ctrl: false, alt: false }, button: 1, mouseover: null }, book, fired: new Fired(),
    names: (id) => NAMES[id] ?? [], itemSpell: () => undefined,
    auras: (unit) => heldAuras(unit).map((a) => ({ ...a, helpful: unit === dk, dispel: 0 })),
    button: (spell) => (spell === ICY_TOUCH ? { left: left.ms, total: 8000, unusable: false, far: false, lit: false } : null),
  };
  return { world, dk, dummy, systems, at, left };
}
const aura = (id: string, trigger: Data, more: Data = {}): Aura => auraOf({ id, regionType: "icon", load: {}, triggers: { 1: { trigger } }, ...more })!;

test("a debuff on the target by its name in either language: nothing, then its time; 'always' shows it missing, and a condition reads that", () => {
  const { world, dummy, systems, at } = lab();
  const debuff = { type: "aura2", unit: "target", debuffType: "HARMFUL", useName: true };
  const plain = aura("Fever", { ...debuff, auranames: { 1: "Frostfieber" } });
  const always = aura("Always", { ...debuff, auranames: { 1: "Frost Fever" }, matchesShowOn: "showAlways" }, {
    conditions: { 1: { check: { trigger: 1, variable: "buffed", value: 0 }, changes: { 1: { property: "desaturate", value: true } } } },
  });
  assert.equal(auraNow(plain, at).length, 0);
  assert.equal(auraNow(always, at)[0]!.data.desaturate, true);
  run(world, 500, systems);
  assert.ok(dummy.auras.some((a) => a.spell === FROST_FEVER));
  const [shown] = auraNow(plain, at);
  assert.equal(shown!.active.spell, FROST_FEVER);
  assert.ok(shown!.active.expires! > world.time && shown!.active.duration! >= 15000);
  assert.equal(auraNow(always, at)[0]!.data.desaturate, undefined);
});

test("a cooldown: shown while it runs, when ready, or always, as the aura asks", () => {
  const { world, at, left } = lab();
  const cd = (genericShowOn: string): number => auraNow(aura("CD", { type: "spell", event: "Cooldown Progress (Spell)", spellName: "Icy Touch", genericShowOn }), at).length;
  world.time = 1000;
  assert.deepEqual([cd("showOnCooldown"), cd("showOnReady"), cd("showAlways")], [0, 1, 1]);
  left.ms = 5000;
  casterState(at.moment.me)!.cooldowns[ICY_TOUCH] = 6000;
  assert.deepEqual([cd("showOnCooldown"), cd("showOnReady"), cd("showAlways")], [1, 0, 1]);
});

test("two triggers: all of them or any; load conditions: class and combat", () => {
  const { dk, at } = lab();
  const on = { trigger: { type: "aura2", unit: "player", debuffType: "HELPFUL", useName: true, auranames: { 1: "Horn of Winter" } } };
  const off = { trigger: { type: "aura2", unit: "target", debuffType: "HARMFUL", useName: true, auranames: { 1: "Nothing" } } };
  addAura(at.moment.world, dk, HORN, 120000, dk);
  const two = (disjunctive: string): number => auraNow(auraOf({ id: "2", regionType: "icon", load: {}, triggers: { 1: on, 2: off, disjunctive } })!, at).length;
  assert.deepEqual([two("all"), two("any")], [0, 1]);
  const load = (l: Data): boolean => loads(aura("L", on.trigger, { load: l }), at);
  assert.equal(load({ use_class: true, class: { single: "DEATHKNIGHT" } }), true);
  assert.equal(load({ use_class: true, class: { single: "MAGE" } }), false);
});

test("a combat log trigger shows for its time and then goes", () => {
  const { world, systems, at } = lab();
  const log = aura("Log", { type: "combatlog", event: "Combat Log", subeventPrefix: "SPELL", subeventSuffix: "_CAST_SUCCESS", use_sourceUnit: true, sourceUnit: "player", use_spellName: true, spellName: "Icy Touch", duration: 2 });
  at.fired.read(world.events, [log], at);
  assert.equal(auraNow(log, at).length, 0);
  run(world, 500, systems);
  at.fired.read(world.events, [log], at);
  assert.equal(auraNow(log, at)[0]!.active.spell, ICY_TOUCH);
  run(world, 3000, systems);
  assert.equal(auraNow(log, at).length, 0);
});

test("times and texts as the addon writes them", () => {
  assert.equal(timeText(9.94, 0, 60, 1), "9.9");
  assert.equal(timeText(9.2, 0, 0, 1), "10");
  assert.equal(timeText(125, 0, 60, 1), "2:05");
  assert.equal(timeText(125, 1, 0), "3m");
  assert.equal(timeText(0), "");
  const active = { spell: ICY_TOUCH, name: "icy touch", expires: 5000, duration: 8000, stacks: 3 };
  assert.equal(filled("%n %s %p", { x_p_time_dynamic_threshold: 0 }, "x_", { states: [active], active }, 1000, () => "Eisige Berührung"), "Eisige Berührung 3 4");
});

test("where they stand: a dynamic group centres its children in its own order and closes the gap of one that does not show", async () => {
  assert.deepEqual(pointOf("TOPLEFT"), [-1, 1]);
  assert.deepEqual(centred(3, "RL"), [2, 1, 0]);
  const size = { width: 40, height: 40 };
  assert.deepEqual(grown({ grow: "HORIZONTAL", align: "CENTER", space: 4 }, [size, size]).map(([x]) => x).sort((a, b) => a - b).reduce((a, b) => a + b), 0);
  const auras = await readAuras(FILE), state = { name: "" };
  const shown = (id: string) => [{ key: "0", states: [state], active: state, data: auras.find((a) => a.id === id)!.data }];
  const both = placed(auras, new Map([["One", shown("One")], ["Two", shown("Two")]]), {}, { x: 512, y: 384 });
  assert.deepEqual(both.map((p) => [p.aura.id, Math.round(p.x), Math.round(p.y), p.root]), [["Two", -22, -100, "Row"], ["One", 22, -100, "Row"]]);
  const one = placed(auras, new Map([["One", shown("One")]]), { Row: { x: 10, y: 5 } }, { x: 512, y: 384 });
  assert.deepEqual([one[0]!.x, one[0]!.y], [10, -95]);
});

test("the store: 'never load' starts off, a switch turns it on, a moved group and its removal are kept, and a full store changes nothing", async () => {
  const kept = new Map<string, string>(), memory = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } };
  const store = new AuraStore(memory);
  assert.equal(store.add(await readAuras(FILE)), true);
  assert.deepEqual(store.active().map((a) => a.id), ["One"]);
  store.turn("Row", true);
  store.move("Row", { x: 3, y: 4 });
  store.move("Row", { x: 1, y: 0 });
  const again = new AuraStore(memory);
  assert.deepEqual(again.active().map((a) => a.id).sort(), ["One", "Two"]);
  assert.deepEqual(again.moved, { Row: { x: 4, y: 4 } });
  // Taken in again, an aura replaces the one of its name.
  again.add(await readAuras(FILE));
  assert.equal(again.auras.length, 5);
  again.setShow(false);
  assert.equal(again.active().length, 0);
  again.remove("Row");
  assert.deepEqual([again.auras.length, again.moved], [2, {}]);
  const full = new AuraStore({ getItem: () => null, setItem: () => { throw new Error("full"); } });
  assert.equal(full.add(await readAuras(FILE)), false);
  assert.equal(full.auras.length, 0);
});
