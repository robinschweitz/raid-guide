// S2c1 Task 10: the defensive-at-power rule casts a runner tank's defensive through the runner (cooldown, aura and GCD from the
// spell); a model tank keeps applyDefensive. One branch: defensives.ts useDefensive.
import { test } from "node:test";
import assert from "node:assert/strict";
import { useDefensive } from "../src/engine/defensives.ts";
import { MODEL_DEFENSIVES } from "../src/engine/defensiveModels.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dkLab } from "./dk-helpers.ts";

const VAMPIRIC_BLOOD = 55233, ICEBOUND = 48792;

test("a runner DK requests Vampiric Blood, the class order's first castable one; the runner casts it at once", () => {
  const { world, dk, systems } = dkLab(() => null, { enable: true });
  assert.equal(useDefensive(world, dk), VAMPIRIC_BLOOD);
  assert.equal(casterState(dk)!.requests.length, 1);
  run(world, 10, systems);
  const aura = dk.auras.find((a) => a.spell === VAMPIRIC_BLOOD)!;
  assert.ok(aura.since !== undefined, "a runner aura");
  assert.ok((casterState(dk)!.cooldowns[VAMPIRIC_BLOOD] ?? 0) > world.time);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === VAMPIRIC_BLOOD && e.unit === dk.id).length, 1);
});

test("with Vampiric Blood on cooldown, Icebound Fortitude", () => {
  const { world, dk, systems } = dkLab(() => null, { enable: true });
  dk.power = 1000;
  casterState(dk)!.cooldowns[VAMPIRIC_BLOOD] = 60_000;
  assert.equal(useDefensive(world, dk), ICEBOUND);
  run(world, 10, systems);
  const aura = dk.auras.find((a) => a.spell === ICEBOUND)!;
  assert.ok(aura.since !== undefined, "a runner aura");
  assert.ok((casterState(dk)!.cooldowns[ICEBOUND] ?? 0) > world.time);
  assert.ok(!dk.auras.some((a) => a.spell === VAMPIRIC_BLOOD));
});

test("both on cooldown: null, nothing requested", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  dk.power = 1000;
  casterState(dk)!.cooldowns[VAMPIRIC_BLOOD] = 60_000;
  casterState(dk)!.cooldowns[ICEBOUND] = 120_000;
  assert.equal(useDefensive(world, dk), null);
  assert.equal(casterState(dk)!.requests.length, 0);
});

test("Icebound Fortitude without its runic power is not requested (castable.ts decides the cost)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  dk.power = 0;
  casterState(dk)!.cooldowns[VAMPIRIC_BLOOD] = 60_000;
  assert.equal(useDefensive(world, dk), null);
});

test("a runner unit whose kit lacks its class defensive is an error", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  // A Fury Warrior's kit has no Last Stand (the paladin's took Divine Protection 498 in S6a Task 10; the Protection Warrior's has it since
  // 11 Dec 2026).
  dk.cls = "warrior";
  dk.role = "melee";
  assert.throws(() => useDefensive(world, dk), /lacks its class defensive 12975/);
});

test("a model unit (no runner state) keeps applyDefensive's model numbers (defensiveModels.ts)", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", cls: "deathknight", pos: { x: 0, y: 0 }, maxHp: 60000 });
  assert.equal(useDefensive(world, tank), VAMPIRIC_BLOOD);
  const aura = tank.auras.find((a) => a.spell === VAMPIRIC_BLOOD)!;
  assert.equal(aura.since, undefined);
  assert.equal(aura.until, MODEL_DEFENSIVES[VAMPIRIC_BLOOD]!.duration);
  assert.equal(tank.maxHp, 60000 * (1 + MODEL_DEFENSIVES[VAMPIRIC_BLOOD]!.health! / 100));
  assert.equal((tank.ai.defensiveReady as Record<number, number>)[VAMPIRIC_BLOOD], MODEL_DEFENSIVES[VAMPIRIC_BLOOD]!.cooldown);
});
