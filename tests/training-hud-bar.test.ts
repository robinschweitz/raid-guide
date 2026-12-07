// S2c2 Task 5: the human's action bar as data (src/training/actionBar.ts), the pure parts of the HUD: the bar's spells against
// the kit, its keys from the client's default bindings, a button's look from hand-built views, and the error line's words from
// the client's GlobalStrings.lua in both locales. S3c2 Task 4: one bar per spec (the druid's), the server refusal's text by the
// spell's record, and the buttons read at the target each press would take.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { KITS } from "../src/engine/character/specs.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { ACTION_BARS, BAR_KEYS, barOf, buttonOfKey, buttonState, buttonStates, errorText, SERVER_ERROR, serverError } from "../src/training/actionBar.ts";
import { parseGlobalStrings } from "../src/training/GlobalStrings.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { isServerOnlySpell, spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { clientMask } from "../src/engine/clientTargets.ts";
import { takesUnitTarget } from "../src/engine/spells/cast.ts";
import { run } from "../src/engine/world.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";
import { palLab } from "./paladin-helpers.ts";

const RS = 56815, HS = 55262, RT = 48982, DC = 56222, ERW = 47568, BS = 49930, DCOIL = 49895, DND = 49938;
const ACTION_BAR = barOf("deathknight:tank").spells;
const REJUVENATION = 48441, SWIFTMEND = 18562, NOURISH = 50464, BARKSKIN = 22812;
const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
const withClient = { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` };

function view(over: Partial<CasterView> = {}, refused: Record<number, CastRefusal> = {}): CasterView {
  const castable = Object.fromEntries(ACTION_BAR.map((s) => [s, refused[s] ?? null]));
  return {
    at: 0, unit: 0, target: 1, targetHp: 100, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 0, maxMana: 0, moving: false,
    runes: null, runicPower: 0, maxRunicPower: 1300, casting: null, missiles: [], queued: [], attacking: 1, nextMelee: null, lastGcd: null, targetInMelee: true, ...over, castable,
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
  assert.deepEqual(Object.keys(SERVER_ERROR).sort(), ["aura", "casting", "cooldown", "dead", "dispel", "gcd", "health", "moving", "power", "range", "runes", "runicPower", "shapeshift", "target", "tooClose"]);
  assert.equal(SERVER_ERROR.tooClose, "SPELL_FAILED_TOO_CLOSE", "S8a1 Task 5: CheckRange's minimum range, S l.7413–7421");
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

test("the druid's bar is his kit, every spell once, in the rotation's order of first entries (resto-druid.json, 30 Nov 2026)", () => {
  const bar = barOf("druid:healer");
  assert.deepEqual([...bar.spells].sort((a, b) => a - b), [...KITS["druid:healer"]!].sort((a, b) => a - b));
  assert.deepEqual(bar.spells, [48378, 2782, 18562, 17116, 29166, 22812, 48441, 53251, 48443, 48451, 50464, 48447]);
  assert.equal(bar.spells.length, BAR_KEYS.length, "all on keys");
});

test("the DK's bar is unchanged (S2c2); a spec without a bar is an error naming it", () => {
  assert.deepEqual(barOf("deathknight:tank").spells, [56815, 49909, 49921, 50842, 49924, 55262, 48982, 49941, 49938, 45529, 56222, 47528, 47568, 55233, 48792, 49930, 49895]);
  assert.deepEqual(barOf("deathknight:tank").auras, [55078, 55095, 64859]);
  assert.throws(() => barOf("mage:ranged"), /mage:ranged.*no action bar/);
});

test("the druid's frames show Tree of Life, Clearcasting, Living Seed and Nature's Grace, each a client spell (Spell.dbc has a row)", () => {
  assert.deepEqual(barOf("druid:healer").auras, [33891, 16870, 48504, 16886]);
  for (const id of barOf("druid:healer").auras) assert.ok(!isServerOnlySpell(id), String(id));
});

test("a server refusal's text: Swiftmend's \"aura\" is its target's aura state, Rune Strike's the caster's (CheckTarget SI l.1850–1851, S l.6003–6006)", () => {
  assert.equal(serverError("aura", SWIFTMEND), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("aura", 56815), "SPELL_FAILED_CASTER_AURASTATE");
  assert.equal(serverError("power", REJUVENATION), "ERR_OUT_OF_MANA");
  assert.equal(serverError("range", REJUVENATION), "SPELL_FAILED_OUT_OF_RANGE");
});

test("serverError throws for a spell with both CasterAuraSpell and a TargetAuraState: \"aura\" cannot be told apart [Fable]", () => {
  const base = spellInfo(SWIFTMEND);
  const made: SpellInfo = { ...base, cast: { ...base.cast, casterAuraSpell: 56817 } };
  assert.throws(() => serverError("aura", made), /18562.*CasterAuraSpell.*TargetAuraState/);
  assert.equal(serverError("power", made), "ERR_OUT_OF_MANA", "only \"aura\" is ambiguous");
});

test("every bar spell sends no unit exactly when the runner drops it (clientMask 0 ⟺ !takesUnitTarget), over ACTION_BARS", () => {
  // Death and Decay disagrees, as tests/engine-client-targets.test.ts asserts: a ground spell (Targets 0x40), whose targeting mode is
  // not built (clientInput.ts clientCastTarget: S2c2's rule, the target's feet).
  const disagree = new Set([49938]);
  for (const [spec, bar] of Object.entries(ACTION_BARS)) for (const id of bar.spells)
    assert.equal((clientMask(spellInfo(id)) === 0) === !takesUnitTarget(spellInfo(id)), !disagree.has(id), `${spec} ${id}`);
});

test("every key the druid's HUD can show is in GlobalStrings.lua in both locales", withClient, async () => {
  const keys = [...new Set([...Object.values(SERVER_ERROR), serverError("aura", SWIFTMEND), "SPELL_FAILED_NOT_READY", "SPELL_FAILED_CASTER_DEAD",
    "SPELL_FAILED_OUT_OF_RANGE", "SPELL_FAILED_TOO_CLOSE", "SPELL_FAILED_BAD_TARGETS", "SPELL_FAILED_BAD_IMPLICIT_TARGETS"])];
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface\\FrameXML\\GlobalStrings.lua")));
      for (const key of keys) assert.ok(errorText(strings, key).length > 0, `${locale} ${key}`);
    } finally { chain.close(); }
  }
});

test("a heal's button with the dummy selected is read at the player (0x80b5d0 at 0x80b9d0): not far, Swiftmend dim without his own Rejuvenation", () => {
  const { world, druid, dummy, systems } = druidLab(castOnce(REJUVENATION, () => druid), { enable: true });
  druid.target = dummy.id;
  const bar = barOf("druid:healer");
  const before = buttonStates(world, druid, bar, world.time);
  const at = (states: typeof before, id: number) => states[bar.spells.indexOf(id)]!;
  assert.equal(before.length, bar.spells.length);
  assert.deepEqual([at(before, REJUVENATION).far, at(before, REJUVENATION).unusable], [false, false]);
  assert.equal(at(before, SWIFTMEND).unusable, true, "no Rejuvenation or Regrowth of his on himself");
  run(world, 100, systems);
  const after = buttonStates(world, druid, bar, world.time);
  assert.ok(druid.auras.some((a) => a.spell === REJUVENATION && a.source === druid.id));
  assert.equal(at(after, SWIFTMEND).unusable, false, "his own Rejuvenation on himself: usable with the dummy selected");
  assert.ok(at(after, NOURISH).left > 0, "the GCD sweeps");
});

test("a friend selected out of range: the heals are far (IsActionInRange 0x5a9d50 → 0x809610 at the selection); a self spell is not", () => {
  const { world, druid } = druidLab(() => null, { enable: true, tankAt: 60 });
  const bar = barOf("druid:healer");
  const states = buttonStates(world, druid, bar, world.time);
  assert.equal(states[bar.spells.indexOf(REJUVENATION)]!.far, true);
  assert.equal(states[bar.spells.indexOf(BARKSKIN)]!.far, false);
});

// S6c2 Task 4: the Protection Paladin's bar (actionBar.ts ACTION_BARS, its table), its auras, and the server's error texts.
const PAL_BAR = [61411, 53595, 48952, 53601, 54428, 48819, 48806, 53408, 48827, 48817, 48801, 62124, 48788, 31789, 498, 64205, 20271, 53407];
const LAY_ON_HANDS = 48788, DIVINE_PROTECTION = 498, RIGHTEOUS_DEFENSE = 31789, SACRED_SHIELD = 53601, HAND_OF_RECKONING = 62124;

test("the paladin's bar is his kit, every spell once, in the table's order: twelve on keys, Hand of Reckoning on =, Lay on Hands clicked", () => {
  const bar = barOf("paladin:tank");
  assert.deepEqual([...bar.spells].sort((a, b) => a - b), [...KITS["paladin:tank"]!].sort((a, b) => a - b));
  assert.equal(new Set(bar.spells).size, bar.spells.length);
  assert.deepEqual(bar.spells, PAL_BAR);
  assert.equal(bar.spells[BAR_KEYS.length - 1], HAND_OF_RECKONING);
  assert.ok(bar.spells.indexOf(LAY_ON_HANDS) >= BAR_KEYS.length);
  for (const id of [48827, 48817, 48801]) assert.ok(bar.spells.indexOf(id) < BAR_KEYS.length, `${id} on a key (the spec)`);
});

test("the paladin's frames: Redoubt, Sacred Shield's absorb, the seal, Righteous Fury, Forbearance, Holy Vengeance and the judgements, each a client spell", () => {
  assert.deepEqual(barOf("paladin:tank").auras, [20132, 58597, 31801, 25780, 25771, 31803, 20186, 20185, 20184]);
  for (const id of [...barOf("paladin:tank").auras, ...PAL_BAR]) assert.ok(!isServerOnlySpell(id), String(id));
});

test("the paladin's server refusals: Lay on Hands' and Divine Protection's \"aura\" is the target's aura state (their scripts' CheckCast, PAL l.1081–1095, l.2060–2076)", () => {
  assert.equal(serverError("aura", LAY_ON_HANDS), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("aura", DIVINE_PROTECTION), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("target", RIGHTEOUS_DEFENSE), "SPELL_FAILED_BAD_TARGETS", "PAL l.1139–1146");
  assert.equal(serverError("aura", 53408), "SPELL_FAILED_CASTER_AURASTATE", "Judgement's caster aura state (the seal)");
  assert.equal(serverError("aura", 48806), "SPELL_FAILED_TARGET_AURASTATE", "Hammer of Wrath's target below 20 %");
  assert.equal(serverError("power", LAY_ON_HANDS), "ERR_OUT_OF_MANA", "only the declared refusal is the script's");
});

test("a script's declared result on a spell whose record can refuse \"aura\" itself throws (serverError)", () => {
  const base = spellInfo(LAY_ON_HANDS);
  const made: SpellInfo = { ...base, cast: { ...base.cast, casterAuraSpell: 25771 } };
  assert.throws(() => serverError("aura", made), /48788.*spell_pal_lay_on_hands.*cannot be told apart/);
});

test("every key the paladin's HUD can show is in GlobalStrings.lua in both locales", withClient, async () => {
  const keys = ["SPELL_FAILED_TARGET_AURASTATE", "SPELL_FAILED_CASTER_AURASTATE", "SPELL_FAILED_BAD_TARGETS", "SPELL_FAILED_BAD_IMPLICIT_TARGETS",
    "SPELL_FAILED_OUT_OF_RANGE", "SPELL_FAILED_NOT_READY", "ERR_OUT_OF_MANA"];
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface\\FrameXML\\GlobalStrings.lua")));
      for (const key of keys) assert.ok(errorText(strings, key).length > 0, `${locale} ${key}`);
    } finally { chain.close(); }
  }
});

test("the paladin's buttons with the dummy selected: Righteous Defense not far, Sacred Shield read at himself (0x80cbd1), Hand of Reckoning at the dummy", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true });
  pal.target = dummy.id;
  const bar = barOf("paladin:tank");
  const states = buttonStates(world, pal, bar, world.time);
  const at = (id: number) => states[bar.spells.indexOf(id)]!;
  assert.equal(states.length, bar.spells.length);
  assert.equal(at(RIGHTEOUS_DEFENSE).far, false);
  assert.deepEqual([at(SACRED_SHIELD).far, at(SACRED_SHIELD).unusable], [false, false]);
  assert.deepEqual([at(HAND_OF_RECKONING).far, at(HAND_OF_RECKONING).unusable], [false, false]);
});
