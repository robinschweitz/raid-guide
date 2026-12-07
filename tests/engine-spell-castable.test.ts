// S1c Task 1: canCast, Spell::CheckCast's and Spell::prepare's checks as one pure question (spells/castable.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit } from "../src/engine/world.ts";
import { canCast, casterState, type CastRefusal } from "../src/engine/spells/runner.ts";
import { lab } from "./spell-helpers.ts";
import { dkLab } from "./dk-helpers.ts";
import { checkNextMelee } from "../src/engine/spells/castable.ts";

const FIREBALL = 42833, FIRE_BLAST = 42873, LIVING_BOMB = 55360, EVOCATION = 12051;
const away = () => ({ kind: "point" as const, to: { x: -50, y: 0 }, speed: 7, id: 1 });

test("a free caster in range with mana may cast: null", () => {
  const { world, mage, dummy } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: FIREBALL, target: dummy.id }, 0), null);
});

test("the first refusal is AzerothCore's: casting (S l.3636–3642), dead (S l.5876), cooldown (S l.5901), GCD (S l.5924), target (S l.6097–6113), range (S l.6252), power (S l.6258), moving (S l.3688–3698)", () => {
  const { world, mage, dummy } = lab(() => null);
  const state = casterState(mage)!;
  const ask = () => canCast(world, mage, { spell: FIREBALL, target: dummy.id }, 1000);
  mage.alive = false;
  state.casting = { spell: FIREBALL, target: dummy.id, started: 0, ends: 5000, cost: 0, ctx: { spell: FIREBALL, applied: [] } };
  state.cooldowns[FIREBALL] = 2000;
  state.gcd[133] = 1500;
  dummy.alive = false;
  dummy.pos = { x: 60, y: 0 };
  mage.power = 0;
  mage.move = away();
  const order: [CastRefusal, () => void][] = [
    ["casting", () => { state.casting = null; }],
    ["dead", () => { mage.alive = true; }],
    ["cooldown", () => { delete state.cooldowns[FIREBALL]; }],
    ["gcd", () => { delete state.gcd[133]; }],
    ["target", () => { dummy.alive = true; }],
    ["range", () => { dummy.pos = { x: 30, y: 0 }; }],
    ["power", () => { mage.power = mage.maxPower!; }],
    ["moving", () => { mage.move = { kind: "none" }; }],
  ];
  for (const [reason, fix] of order) { assert.equal(ask(), reason); fix(); }
  assert.equal(ask(), null);
});

test("moving refuses a cast time and a channel with SPELL_INTERRUPT_FLAG_MOVEMENT, never an instant (S l.3688–3698)", () => {
  const { world, mage, dummy } = lab(() => null, { distance: 15 });
  mage.move = away();
  const ask = (spell: number) => canCast(world, mage, { spell, target: dummy.id }, 0);
  assert.equal(ask(FIREBALL), "moving");
  assert.equal(ask(FIRE_BLAST), null);
  assert.equal(ask(LIVING_BOMB), null);
  // Evocation's InterruptFlags hold 0x1 (Spell.dbc: 9). If the export differs, the expectation follows the data.
  assert.equal(ask(EVOCATION), "moving");
});

test("Fire Blast's 20 yd (26 with Flame Throwing) leave a target 30 yd away out of range", () => {
  const { world, mage, dummy } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: FIRE_BLAST, target: dummy.id }, 0), "range");
});

test("a self channel ignores the intent's target (InitExplicitTargets S l.773–783)", () => {
  const { world, mage } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: EVOCATION, target: -1 }, 0), null);
});

test("canCast changes nothing in the world", () => {
  const { world, mage, dummy } = lab(() => null);
  const before = JSON.stringify(world);
  for (const spell of [FIREBALL, FIRE_BLAST, LIVING_BOMB, EVOCATION]) canCast(world, mage, { spell, target: dummy.id }, 0);
  assert.equal(JSON.stringify(world), before);
});

test("a creature target without a unit definition is an error, never a refusal; a player needs none (charmed runners Task 5)", () => {
  const { world, mage } = lab(() => null);
  const other = addUnit(world, { kind: "add", name: "Other", pos: { x: 10, y: 0 } });
  assert.throws(() => canCast(world, mage, { spell: FIREBALL, target: other.id }, 0), /no unit (definition|kind)/);
  // An uncharmed player is no enemy (friendly.ts isEnemyOf): SPELL_FAILED_BAD_TARGETS (CheckExplicitTarget SI l.1884–1888), a refusal.
  const player = addUnit(world, { kind: "player", name: "Player", pos: { x: 10, y: 0 } });
  assert.equal(canCast(world, mage, { spell: FIREBALL, target: player.id }, 0), "target");
});

test("a rune spell without its runes is refused \"runes\", a runic power spell without it \"runicPower\", a mana spell \"power\" (all SPELL_FAILED_NO_POWER: CheckRuneCost S l.5659, CheckPower S l.7488)", () => {
  const HEART_STRIKE = 55262, RUNE_STRIKE = 56815, RUNE_STRIKE_PROC = 56817;
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  // Both blood runes cooling and no death rune ready (the frost and unholy runes are not death runes at the start).
  for (const r of casterState(dk)!.runes!.runes) if (r.base === 0) r.readyAt = 5000;
  assert.equal(canCast(world, dk, { spell: HEART_STRIKE, target: dummy.id }, 0), "runes");
  // Rune Strike with its 56817 up and 0 runic power.
  dk.auras.push({ spell: RUNE_STRIKE_PROC, until: 10_000, source: dk.id, since: 0 });
  dk.power = 0;
  assert.equal(canCast(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), "runicPower");
  // The next-melee slot's check at the swing: the same code, so AttackerStateUpdate's white swing (U l.2828–2832) still comes.
  assert.equal(checkNextMelee(world, dk, { spell: RUNE_STRIKE, target: dummy.id, cost: 200, ctx: { spell: RUNE_STRIKE, applied: [] } }, 0), "runicPower");
  const { world: w, mage, dummy: d } = lab(() => null);
  mage.power = 0;
  assert.equal(canCast(w, mage, { spell: FIREBALL, target: d.id }, 0), "power");
});
