import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { MODULE_CASTS } from "../src/engine/bosses/casts.ts";
import { EFFECT, POWER, PREVENTION, moduleCastOf, spellInfo } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";

test("MODULE_CASTS is every boss module's cast list (show.casts), no more", () => {
  const all = new Set(Object.values(BOSSES).flatMap((m) => m.show.casts));
  assert.deepEqual([...MODULE_CASTS].sort((a, b) => a - b), [...all].sort((a, b) => a - b));
});

test("a module cast's interrupt fields come from Spell.dbc (EffectInterruptCast SE l.3953–3958 reads them)", () => {
  // Deathwhisper's Frostbolt: PreventionType SILENCE, InterruptFlags 0x0F (SPELL_INTERRUPT_FLAG_INTERRUPT 0x8 among them), frost.
  // S3a1 Task 1: its Dispel (field 2) too, DISPEL_MAGIC 1.
  // Charmed runners (Fable, 7 Dec 2026): Attributes and the effects too (SpellInfo::IsPositive's reads, the bots' crowd controls' cures).
  const { name, school, preventionType, interruptFlags, channelInterruptFlags, dispel } = moduleCastOf(71420);
  assert.deepEqual({ name, school, preventionType, interruptFlags, channelInterruptFlags, dispel }, { name: "Frostbolt", school: 16, preventionType: PREVENTION.SILENCE, interruptFlags: 15, channelInterruptFlags: 0, dispel: 1 });
  assert.equal(moduleCastOf(71420).attributes, 0x10000);
  assert.deepEqual(moduleCastOf(71420).effects[0], { effect: 2, aura: 0, target: 6, targetB: 0 }, "SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY");
  // Her Shadow Bolt is not interruptible: InterruptFlags 0.
  assert.equal(moduleCastOf(71254).interruptFlags, 0);
  assert.throws(() => moduleCastOf(1), /bosses\/casts\.ts/);
  // An instant cast that checks the school lock (MODULE_INSTANTS): Deathwhisper's Frostbolt Volley, frost.
  assert.equal(moduleCastOf(72905).school, 16);
  // The cultists' instants (the crowd control on the cultists, 17 Dec 2026; Spell.dbc read the same day): CheckCasterAuras reads their
  // PreventionType and AttributesEx5 (S l.7138–7226). Necrotic Strike and Frost Fever none, Shadow Cleave PACIFY, Vampiric Might and Shroud
  // SILENCE; none allows a cast while stunned, fleeing or confused. Dark Transformation 70900 allows all three (AttributesEx5 0x60008).
  const fields = (id: number) => [moduleCastOf(id).preventionType, moduleCastOf(id).attributesEx[4]];
  assert.deepEqual(fields(70659), [0, 0]);
  assert.deepEqual(fields(70670), [PREVENTION.PACIFY, 0x9000]);
  assert.equal(fields(70674)[0], PREVENTION.SILENCE);
  assert.equal(fields(67767)[0], 0);
  assert.equal(moduleCastOf(67767).school, 16);
  assert.equal(fields(70768)[0], PREVENTION.SILENCE);
  assert.deepEqual(fields(70900), [0, 0x60008]);
  assert.equal(moduleCastOf(70659).attributesEx.length, 7, "AttributesEx to AttributesEx7");
});

test("the cast fields carry PreventionType (Spell.dbc field 214)", () => {
  // Read 24 Nov 2026: Blood Strike PACIFY 2 (a melee spell), Fireball SILENCE 1.
  assert.equal(spellInfo(49930).cast.preventionType, PREVENTION.PACIFY);
  assert.equal(spellInfo(42833).cast.preventionType, PREVENTION.SILENCE);
});

test("the new ids: INTERRUPT_CAST 68, SCRIPT_EFFECT 77, ACTIVATE_RUNE 146 (SharedDefines.h), POWER_HEALTH −2", () => {
  assert.deepEqual([EFFECT.INTERRUPT_CAST, EFFECT.SCRIPT_EFFECT, EFFECT.ACTIVATE_RUNE, POWER.HEALTH], [68, 77, 146, -2]);
});

test("the sheet's base health is GetCreateHealth: player_class_stats' basehealth (8 121 for a level-80 Death Knight)", () => {
  assert.equal(sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false }).baseHealth, 8121);
});

