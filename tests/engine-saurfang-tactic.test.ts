// 24 Dec 2026: the rule language the owner's 25-player heroic tactic at Saurfang needs (fixed crossed beasts, the Balance druids' Typhoon in turns,
// docs/GAPS.md), the places of his Blood Beasts (Spell.dbc 72172, 72173, 72356–72358), and the 10-player rules (mechanics of one raid size).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { castTarget, checkOwnRules, conditionHolds } from "../src/engine/ownRules.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { OwnRule, Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const own = (): Playbook => JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const fight = (playbook: Playbook, difficulty: World["difficulty"], seed = 3) => buildScenario({ profile: "rising-gods", playbook, seed, start: "pull", difficulty });
const until = (world: World, systems: unknown, done: () => boolean, most = 60) => {
  for (let i = 0; i < most * 20 && !done(); i++) run(world, 50, systems as never);
  assert.ok(done(), `not within ${most} s`);
};
const beasts = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "beast" && u.alive);
const bossOfWorld = (world: World): Unit => inWorld(world).find((u) => u.kind === "boss")!;

test("the Blood Beasts come at his right and left, in 25 players also behind him left and right and in front of him, 7 yd away", () => {
  for (const [difficulty, angles] of [["10h", [-90, 90]], ["25h", [-90, 90, 135, -135, 0]]] as const) {
    const { world, systems } = fight(own(), difficulty);
    let facing = 0, at = { x: 0, y: 0 };
    until(world, systems, () => { if (beasts(world).length) return true; const b = bossOfWorld(world); facing = b.facing; at = { ...b.pos }; return false; });
    const born = eventsOf(world.events, "spawn").filter((e) => e.kind === "beast");
    assert.equal(born.length, angles.length);
    born.forEach((e, i) => {
      const want = facing + (angles[i]! * Math.PI) / 180;
      assert.ok(Math.hypot(e.pos.x - at.x - 7 * Math.cos(want), e.pos.y - at.y - 7 * Math.sin(want)) < 0.6, `${difficulty} beast ${i + 1}`);
      assert.equal(world.units[e.unit]!.ai.place, i + 1);
    });
  }
});

test("each: every member takes his own beast of the wave, and waits for it on the boss while it is out of his reach", () => {
  const book = own();
  book.rules = [...book.rules!.filter((r) => r.id !== "typhoon" && !("target" in r.do)),
    { id: "own", size: 25, when: [], slots: ["ranged"], do: { target: ["beast"], each: [1, 3, 5, 4, 5, 1, 2, 4, 3] } }];
  const { world, systems } = fight(book, "25h");
  until(world, systems, () => beasts(world).length === 5);
  run(world, 500, systems);
  const members = world.run!.members["ranged"]!, each = [1, 3, 5, 4, 5, 1, 2, 4, 3];
  let onOwn = 0;
  members.forEach((id, i) => {
    const target = world.units[world.units[id]!.target!]!;
    if (target.kind === "beast") { assert.equal(target.ai.place, each[i], world.units[id]!.name); onOwn++; } else assert.equal(target.kind, "boss", world.units[id]!.name);
  });
  assert.ok(onOwn >= 3, `${onOwn} are on their own beast`);
});

test("a Typhoon rule: the first owl throws the wave back, the other waits, and has the next turn while the first one's is not ready", () => {
  const book = own();
  book.rules = [...book.rules!.filter((r) => r.id !== "typhoon"),
    { id: "typhoon", size: 25, when: [{ if: "alive", unit: "beast", atLeast: 3, within: 40 }], slots: ["ranged"], do: { cast: 61384, at: "unit:beast", casters: "first" } }];
  // Seed 1: on seed 3 the second owl dies to the beasts this test makes unkillable (25 Dec 2026).
  const { world, systems } = fight(book, "25h", 1);
  const casts = () => eventsOf(world.events, "spell").filter((e) => e.spell === 61384);
  until(world, systems, () => casts().length === 1);
  const thrown = () => eventsOf(world.events, "move").filter((e) => e.speed === 15 && world.units[e.unit]?.kind === "beast").length;
  run(world, 1500, systems);
  assert.equal(casts().length, 1, "one at a time");
  assert.ok(thrown() >= 3, `${thrown()} thrown`);
  for (const b of beasts(world)) b.hp = b.maxHp = 1e9;
  until(world, systems, () => casts().length === 2, 15);
  assert.notEqual(casts()[1]!.unit, casts()[0]!.unit);
  assert.ok(casts()[1]!.t - casts()[0]!.t >= 2000);
});

test("alive within: only the units near the bot count", () => {
  const { world, systems } = fight(own(), "25h");
  until(world, systems, () => beasts(world).length === 5);
  const me = inWorld(world).find((u) => u.role === "ranged")!, boss = bossOfWorld(world), module = bossOf("saurfang");
  const far = beasts(world).map((u) => Math.hypot(u.pos.x - me.pos.x, u.pos.y - me.pos.y)).sort((a, b) => a - b);
  const holds = (within: number | undefined, atLeast: number) => conditionHolds(world, { if: "alive", unit: "beast", atLeast, ...(within === undefined ? {} : { within }) }, me, boss, module);
  assert.equal(holds(undefined, 5), true);
  assert.equal(holds(far[1]! + 0.01, 2), true);
  assert.equal(holds(far[1]! + 0.01, 3), false);
});

test("healerMana: the healer with the least mana, and not one who has the spell already", () => {
  const { world, systems } = fight(own(), "10h");
  run(world, 5000, systems);
  const [a, b] = inWorld(world).filter((u) => u.role === "healer") as [Unit, Unit], boss = bossOfWorld(world), module = bossOf("saurfang");
  a.power = a.maxPower! * 0.6; b.power = b.maxPower! * 0.3;
  const holds = (below: number) => conditionHolds(world, { if: "healerMana", below }, a, boss, module);
  assert.deepEqual([holds(50), holds(25)], [true, false]);
  assert.equal(castTarget(world, "healerMana", a, boss, [], 29166)!.id, b.id);
  b.auras.push({ spell: 29166, source: a.id, until: Infinity } as never);
  assert.equal(castTarget(world, "healerMana", a, boss, [], 29166)!.id, a.id);
});

test("a rule for each member's own beast is checked: one slot, a place the wave has", () => {
  const rule = (r: Partial<OwnRule>): Playbook => ({ ...own(), rules: [{ id: "r", when: [], slots: ["ranged"], do: { target: ["beast"], each: [1, 5] }, ...r }] });
  assert.doesNotThrow(() => checkOwnRules(rule({})));
  assert.throws(() => checkOwnRules(rule({ do: { target: ["beast"], each: [6] } })), /no place 6/);
  assert.throws(() => checkOwnRules(rule({ slots: ["ranged", "hunters"] })), /exactly one slot/);
});

test("a mechanic rule of one raid size is only in that size's run; another number is an error", () => {
  const ids = (difficulty: World["difficulty"]) => fight(own(), difficulty).world.playbook!.mechanics!.map((m) => m.id);
  assert.ok(ids("10h").includes("heroism-10") && !ids("10h").includes("defensives"));
  assert.ok(ids("25h").includes("defensives") && !ids("25h").includes("heroism-10") && !ids("25h").includes("defensives-10"));
  const bad = own(); bad.mechanics![0]!.size = 20 as never;
  assert.throws(() => fight(bad, "10h"), /size 20 is not 10 or 25/);
});

test("the 10-player tanks keep their cooldowns until he nears his Frenzy", () => {
  const { world, systems } = fight(own(), "10h");
  const COOLDOWNS = new Set([48792, 55233, 498]);
  const used = () => eventsOf(world.events, "spell").filter((e) => COOLDOWNS.has(e.spell) && world.units[e.unit]?.role === "tank");
  until(world, systems, () => world.combatStart !== null);
  const boss = bossOfWorld(world), slots = world.playbook!.mechanics!.find((m) => m.id === "defensives-10")!;
  assert.equal(slots.health, 33);
  world.playbook!.rules = [];
  for (let i = 0; i < 400; i++) { boss.power = 90; run(world, 50, systems); }
  assert.equal(used().length, 0, "above 33 % none, however high his Blood Power is");
  boss.hp = Math.floor(boss.maxHp * 0.32);
  for (let i = 0; i < 100 && !used().length; i++) { boss.power = 90; run(world, 50, systems); }
  assert.ok(used().length >= 1);
});
