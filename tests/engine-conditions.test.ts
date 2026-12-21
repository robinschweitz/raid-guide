import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { addAura, removeAura } from "../src/engine/combat.ts";
import { newRunState } from "../src/engine/director.ts";
import { holds, trackEnded, type Condition } from "../src/engine/conditions.ts";
import type { BossModule } from "../src/engine/boss.ts";

const module: BossModule = {
  id: "test",
  room: { map: 0, facing: 0, entrance: { x: 0, y: 0 }, floor: 0, probe: 5, cut: { top: 10, view: 16 }, lines: [], castBarHeight: 2, loadingScreen: "" },
  cap: 60,
  show: { casts: [], swings: [], hud: [], timeline: [], icons: {}, zones: [] },
  marks: () => [],
  checks: [],
  texts: { names: {}, yells: [] },
  spells: { storm: 69076, graveyard: 69057 },
  units: {},
  timers: { warn: 5 },
  conditionLabels: { timers: { warn: { enGB: "warn", deDE: "warn" } }, counters: {} },
  counters: { charges: (_world, boss) => (boss.ai["charges"] as number | undefined) ?? 0 },
  spawn: () => { throw new Error("not used"); },
  engage: () => {},
  systems: { ai: [], effects: [] },
  triggers: [{ id: "after", label: { enGB: "After", deDE: "Danach" }, when: { ended: "storm", within: 10 } }],
  zones: () => [],
  pursuits: () => [],
  incapacitating: [],
  charms: [],
  targets: [],
  mechanics: {},
  reactions: {},
  starts: [],
};

function setup() {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const boss = addUnit(world, { kind: "boss", name: "Boss", pos: { x: 0, y: 0 }, maxHp: 1000, ai: { timers: [] } });
  const run = newRunState(world, "pull");
  const at = (c: Condition, lead = 5) => holds(c, { world, run, boss, module, lead });
  return { world, boss, run, at };
}

test("casting and aura read the boss by the module's spell names", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ casting: "storm" }), false);
  boss.cast = { spell: 69076, until: 3000, target: null };
  assert.equal(at({ casting: "storm" }), true);
  assert.equal(at({ aura: "storm" }), false);
  addAura(world, boss, 69076, 60000, boss);
  assert.equal(at({ aura: "storm" }), true);
});

test("a timer holds within the phase's lead or a number of seconds, never when not scheduled", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ timer: "warn", within: "lead" }), false);
  boss.ai.timers = [{ id: 5, at: world.time + 6000 }];
  assert.equal(at({ timer: "warn", within: "lead" }, 5), false);
  assert.equal(at({ timer: "warn", within: "lead" }, 6), true);
  assert.equal(at({ timer: "warn", within: 7 }), true);
  boss.ai.timers = [{ id: 5, at: world.time - 500 }];
  assert.equal(at({ timer: "warn", within: 0 }), true);
});

test("alive, hpBelow, counter, engaged", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ alive: "spike" }), false);
  const spike = addUnit(world, { kind: "spike", name: "Bone Spike", pos: { x: 1, y: 1 }, maxHp: 10 });
  assert.equal(at({ alive: "spike" }), true);
  spike.alive = false;
  assert.equal(at({ alive: "spike" }), false);
  boss.hp = 300;
  assert.equal(at({ hpBelow: 30 }), false);
  boss.hp = 299;
  assert.equal(at({ hpBelow: 30 }), true);
  assert.equal(at({ counter: "charges", below: 1 }), true);
  boss.ai["charges"] = 2;
  assert.equal(at({ counter: "charges", below: 1 }), false);
  assert.equal(at({ counter: "charges", atLeast: 2 }), true);
  assert.equal(at({ engaged: true }), false);
  world.combatStart = 0;
  assert.equal(at({ engaged: true }), true);
});

test("all, any, not", () => {
  const { at } = setup();
  assert.equal(at({ all: [{ engaged: true }, { not: { engaged: true } }] }), false);
  assert.equal(at({ any: [{ engaged: true }, { not: { engaged: true } }] }), true);
  assert.equal(at({ all: [] }), true);
  assert.equal(at({ any: [] }), false);
});

test("ended: the time an aura left the boss, kept by trackEnded each step", () => {
  const { world, boss, run, at } = setup();
  addAura(world, boss, 69076, 60000, boss);
  trackEnded(world, run, boss, module);
  assert.equal(at({ ended: "storm", within: 10 }), false);
  world.time = 5000;
  removeAura(world, boss, 69076);
  trackEnded(world, run, boss, module);
  assert.equal(run.auraEnded["storm"], 5000);
  world.time = 15000;
  assert.equal(at({ ended: "storm", within: 10 }), true);
  world.time = 15050;
  assert.equal(at({ ended: "storm", within: 10 }), false);
});

test("a name the module does not declare is an error, never false", () => {
  const { at } = setup();
  assert.throws(() => at({ aura: "nope" }), /boss module "test" has no spell "nope"/);
  assert.throws(() => at({ timer: "nope", within: 1 }), /has no timer "nope"/);
  assert.throws(() => at({ counter: "nope", below: 1 }), /has no counter "nope"/);
});
