// S2c2 Task 5: the human's action bar as data (src/training/actionBar.ts), the pure parts of the HUD: the bar's spells against
// the kit, its keys from the client's default bindings, a button's look from hand-built views, and the error line's words from
// the client's GlobalStrings.lua in both locales.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { KITS } from "../src/engine/character/specs.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { ACTION_BAR, BAR_KEYS, buttonOfKey, buttonState, errorText, SERVER_ERROR } from "../src/training/actionBar.ts";
import { parseGlobalStrings } from "../src/training/GlobalStrings.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";

const RS = 56815, HS = 55262, RT = 48982, DC = 56222, ERW = 47568, BS = 49930, DCOIL = 49895, DND = 49938;
const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
const withClient = { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` };

function view(over: Partial<CasterView> = {}, refused: Record<number, CastRefusal> = {}): CasterView {
  const castable = Object.fromEntries(ACTION_BAR.map((s) => [s, refused[s] ?? null]));
  return {
    at: 0, unit: 0, target: 1, targetHp: 100, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 0, maxMana: 0, moving: false,
    runes: null, runicPower: 0, maxRunicPower: 1300, casting: null, missiles: [], queued: [], attacking: 1, nextMelee: null, ...over, castable,
  };
}

test("the bar holds the kit, every spell once: KITS[\"deathknight:tank\"] and ACTION_BAR are the same set", () => {
  const kit = KITS["deathknight:tank"]!;
  assert.equal(new Set(ACTION_BAR).size, ACTION_BAR.length, "no spell twice");
  assert.deepEqual([...ACTION_BAR].sort((a, b) => a - b), [...kit].sort((a, b) => a - b));
});

test("the keyed row: twelve buttons, Dark Command in Empower Rune Weapon's place; ERW, Blood Strike and Death Coil are clicked (Fable)", () => {
  assert.equal(BAR_KEYS.length, 12);
  const keyed = ACTION_BAR.slice(0, BAR_KEYS.length), clicked = ACTION_BAR.slice(BAR_KEYS.length);
  assert.ok(keyed.includes(DC) && keyed.includes(HS) && keyed.includes(RS) && keyed.includes(DND));
  assert.ok(!keyed.includes(ERW));
  for (const spell of [ERW, BS, DCOIL]) assert.ok(clicked.includes(spell), String(spell));
});

test("the keys are the client's ACTIONBUTTON1–12 defaults: 1–9, 0, -, = (WTF\\defaultbindings.wtf l.39–50)", () => {
  assert.deepEqual(BAR_KEYS.map((k) => k.label), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="]);
  assert.equal(buttonOfKey("Digit1"), 1);
  assert.equal(buttonOfKey("Digit0"), 10);
  assert.equal(buttonOfKey("Minus"), 11);
  assert.equal(buttonOfKey("Equal"), 12);
  assert.equal(buttonOfKey("KeyB"), undefined);
});

test("the real client's default bindings say so, in both locales", withClient, async () => {
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const text = new TextDecoder().decode(chain.read("WTF\\defaultbindings.wtf"));
      const bound = BAR_KEYS.map((_, i) => new RegExp(`^bind (\\S+) ACTIONBUTTON${i + 1}\\r?$`, "m").exec(text)?.[1]);
      assert.deepEqual(bound, BAR_KEYS.map((k) => k.label), locale);
    } finally { chain.close(); }
  }
});

test("a running cooldown beats the GCD; the GCD sweeps alone otherwise", () => {
  const rt = buttonState(view({ cooldowns: { [RT]: 40000 }, gcd: { 133: 1000 } }), RT);
  assert.equal(rt.left, 40000);
  assert.ok(rt.total >= 40000);
  const hs = buttonState(view({ gcd: { 133: 1000 } }), HS);
  assert.deepEqual([hs.left, hs.total], [1000, 1500]);
  // Rune Strike is StartRecoveryCategory 0: the GCD does not sweep it.
  assert.deepEqual([buttonState(view({ gcd: { 133: 1000 } }), RS).left, buttonState(view(), HS).total], [0, 0]);
});

test("refusals map: runes, runic power, mana, health and Rune Strike's window dim; range is far; the rest look ready", () => {
  for (const r of ["runes", "runicPower", "power", "health", "aura"] as const) assert.equal(buttonState(view({}, { [HS]: r }), HS).unusable, true, r);
  for (const r of ["gcd", "cooldown", "target", "casting", "moving"] as const) assert.equal(buttonState(view({}, { [HS]: r }), HS).unusable, false, r);
  assert.equal(buttonState(view({}, { [HS]: "range" }), HS).far, true);
  assert.equal(buttonState(view(), HS).far, false);
  assert.throws(() => buttonState({ ...view(), castable: {} }, HS), /without it/);
});

test("a spell waiting for the next swing is lit (IsCurrentSpell, 0x541500 → 0x806030)", () => {
  assert.equal(buttonState(view({ nextMelee: { spell: RS, target: 1 } }), RS).lit, true);
  assert.equal(buttonState(view({ nextMelee: { spell: RS, target: 1 } }), HS).lit, false);
});

test("every refusal has the client's key; a key the locale lacks is an error, never another language", () => {
  assert.deepEqual(Object.keys(SERVER_ERROR).sort(), ["aura", "casting", "cooldown", "dead", "dispel", "gcd", "health", "moving", "power", "range", "runes", "runicPower", "shapeshift", "target"]);
  assert.equal(SERVER_ERROR.runes, "ERR_OUT_OF_RUNES");
  assert.equal(SERVER_ERROR.runicPower, "ERR_OUT_OF_RUNIC_POWER");
  assert.equal(SERVER_ERROR.gcd, "SPELL_FAILED_NOT_READY");
  assert.throws(() => errorText(new Map(), "ERR_OUT_OF_RUNES"), /no ERR_OUT_OF_RUNES/);
});

test("the real client's GlobalStrings.lua holds every error key, in both locales (deDE: \"Nicht genug Runen\")", withClient, async () => {
  const keys = [...new Set([...Object.values(SERVER_ERROR), "SPELL_FAILED_NOT_READY", "SPELL_FAILED_CASTER_DEAD"])];
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface\\FrameXML\\GlobalStrings.lua")));
      for (const key of keys) assert.ok(errorText(strings, key).length > 0, `${locale} ${key}`);
      if (locale === "deDE") assert.equal(errorText(strings, "ERR_OUT_OF_RUNES"), "Nicht genug Runen");
      else assert.equal(errorText(strings, "ERR_OUT_OF_RUNES"), "Not enough runes");
    } finally { chain.close(); }
  }
});
