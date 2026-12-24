// S2c1 Task 2: a boss module's damage and a model's heal reach a runner unit through the runner's own taken steps
// (damage.ts damageTaken, melee.ts meleeDamageTaken, absorb.ts, heal.ts), not through combat.ts takenModifier.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addAura, dealDamage, heal } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { moduleSpellInfo } from "../src/engine/spells/data.ts";
import { MODULE_DAMAGE } from "../src/engine/bosses/casts.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const COLDFLAME = 69146, SHADOW_BOLT = 71254, IBF = 48792, VB = 55233;
const f = Math.fround;
/** Frost Presence 48263's effect 2: MOD_DAMAGE_PERCENT_TAKEN −8, all schools (the sheet's passive). */
const FROST_PRESENCE_TAKEN = -8;

test("every MODULE_DAMAGE spell is exported with its record and cast fields", () => {
  for (const id of MODULE_DAMAGE) {
    const s = moduleSpellInfo(id);
    assert.ok(s.school > 0 && s.effects.length > 0, `${id}`);
  }
});

test("Icebound Fortitude cast through the runner lowers a module's damage instead of throwing", () => {
  // A self spell's intent may name any target: castable.ts casts it on the caster (InitExplicitTargets S l.773–783).
  const { world, dk, dummy, systems } = dkLab(castSequence([IBF]), { enable: true });
  dk.power = 1000; // Icebound Fortitude costs 20 runic power (its record: power type 6, 200)
  run(world, 100, systems);
  const before = dk.hp;
  // Shadow Bolt 71254, a direct spell (SpellDamageBonusTaken U l.8720: MOD_DAMAGE_PERCENT_TAKEN by school).
  dealDamage(world, dummy, dk, SHADOW_BOLT, 6000);
  const hit = eventsOf(world.events, "damage").at(-1)!;
  // MOD_DAMAGE_PERCENT_TAKEN: 48792's effect 2 (its amount at the cast) after Frost Presence's, AddPct each (mods.ts auraProductF).
  const pct = dk.auras.find((a) => a.spell === IBF)!.amounts![2]!;
  assert.equal(hit.spell, SHADOW_BOLT);
  // Its partial resist comes off after the modifiers (taken.ts moduleDamage, 24 Dec 2026).
  assert.equal(hit.amount + (hit.absorbed ?? 0) + (hit.resisted ?? 0), Math.trunc(f(f(6000) * addPct(addPct(1, FROST_PRESENCE_TAKEN), pct))));
  assert.equal(before - dk.hp, hit.amount);
});

test("a periodic module spell (Coldflame's ground aura) takes the same steps as a DOT", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dealDamage(world, dummy, dk, COLDFLAME, 6000);
  const hit = eventsOf(world.events, "damage").at(-1)!;
  assert.equal(hit.amount + (hit.resisted ?? 0), Math.trunc(f(f(6000) * addPct(1, FROST_PRESENCE_TAKEN))));
});

test("Will of the Necropolis absorbs a module's hit below 35 % health (its runner absorb, DK l.2361–2416)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.hp = Math.trunc(dk.maxHp * 0.3);
  dealDamage(world, dummy, dk, COLDFLAME, 6000);
  assert.ok((eventsOf(world.events, "damage").at(-1)!.absorbed ?? 0) > 0);
});

test("a model's heal on a runner unit holding Vampiric Blood reads its MOD_HEALING_PCT instead of throwing", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([VB]), { enable: true });
  run(world, 100, systems);
  dk.hp = 1000;
  heal(world, dummy, dk, 0, 10000);
  // 55233's effect 0: MOD_HEALING_PCT +35 (effect 1 is MOD_INCREASE_HEALTH_PERCENT).
  const pct = dk.auras.find((a) => a.spell === VB)!.amounts![0]!;
  assert.equal(eventsOf(world.events, "heal").at(-1)!.amount, Math.trunc(f(f(10000) * addPct(1, pct))));
});

test("a module spell outside MODULE_DAMAGE on a runner unit is an error naming the list", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  assert.throws(() => dealDamage(world, dummy, dk, 12345, 100), /MODULE_DAMAGE/);
});

test("a module's heal with a spell on a runner unit is an error (not built)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.hp = 1000;
  assert.throws(() => heal(world, dummy, dk, 72409, 100), /not built/);
});

test("a model unit keeps combat.ts takenModifier (no runner state, no change)", () => {
  const { world, dk, dummy } = dkLab();
  dealDamage(world, dummy, dk, COLDFLAME, 6000);
  assert.equal(eventsOf(world.events, "damage").at(-1)!.amount, Math.round(6000 * dk.sheet!.physicalTaken));
});

test("a model's landed hit raises the victim's TAKEN_MELEE_AUTO_ATTACK procs: Molten Armor 43046 casts 43044 at the attacker", () => {
  // spell_mage_molten_armor's CheckProc (spell_mage.cpp l.164–168): a melee auto attack always procs; 43044 is its fire damage.
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 1, icc: false, enhancements: false });
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  enableCaster(mage);
  addAura(world, mage, 43046, 1_800_000, mage);
  mage.auras.at(-1)!.since = 0; // a runner aura, as the runner casts it
  dealDamage(world, dummy, mage, 0, 1000);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === 43044 && e.source === mage.id && e.unit === dummy.id));
});

test("a charmed bot of the models (a rogue holding Blade Twisting 31126 on its sheet) hits a runner unit: the victim's procs only, no error", () => {
  const { world, dk } = dkLab(undefined, { enable: true });
  const sheet = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false });
  assert.ok(sheet.auras.includes(31126), "the premade rogue has Blade Twisting");
  const rogue = addUnit(world, { kind: "player", name: "Teresa", cls: "rogue", role: "melee", pos: { x: 1, y: 0 }, facing: Math.PI, maxHp: sheet.maxHealth, sheet });
  // combat.ts dealDamage with a model's melee figure reaches spells/taken.ts moduleDamage and procs.ts procModelMelee.
  assert.doesNotThrow(() => dealDamage(world, rogue, dk, 0, 1000));
  assert.ok(dk.hp < dk.maxHp);
});
