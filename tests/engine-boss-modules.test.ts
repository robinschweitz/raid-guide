import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOSSES, bossOf } from "../src/engine/bosses/index.ts";
import type { Condition } from "../src/engine/conditions.ts";
import type { BossModule } from "../src/engine/boss.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Pursuit, Zone } from "../src/engine/boss.ts";
import { PULL_START, startOf } from "../src/engine/boss.ts";

test("the registry finds a boss by its playbook id and refuses an unknown one", () => {
  assert.equal(bossOf("marrowgar").id, "marrowgar");
  assert.throws(() => bossOf("nobody"), /no boss module "nobody"/);
  for (const [id, module] of Object.entries(BOSSES)) assert.equal(module.id, id);
});

function names(c: Condition, module: BossModule, out: string[]): void {
  if ("all" in c) c.all.forEach((each) => names(each, module, out));
  else if ("any" in c) c.any.forEach((each) => names(each, module, out));
  else if ("not" in c) names(c.not, module, out);
  else if ("casting" in c && module.spells[c.casting] === undefined) out.push(`spell ${c.casting}`);
  else if ("aura" in c && module.spells[c.aura] === undefined) out.push(`spell ${c.aura}`);
  else if ("ended" in c && module.spells[c.ended] === undefined) out.push(`spell ${c.ended}`);
  else if ("timer" in c && module.timers[c.timer] === undefined) out.push(`timer ${c.timer}`);
  else if ("counter" in c && module.counters[c.counter] === undefined) out.push(`counter ${c.counter}`);
}

test("every module's triggers name only declared spells, timers and counters; starts hold known triggers", () => {
  for (const module of Object.values(BOSSES)) {
    const missing: string[] = [];
    for (const trigger of module.triggers) names(trigger.when, module, missing);
    for (const start of module.starts) if (start.holds && !module.triggers.some((t) => t.id === start.holds)) missing.push(`start ${start.id} holds ${start.holds}`);
    assert.deepEqual(missing, [], module.id);
  }
});

test("every phase of a stored playbook names an engine trigger or one of its boss's", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const module = bossOf(book.boss);
  const known = new Set(["normal", "countdown", "pull", ...module.triggers.map((t) => t.id)]);
  assert.deepEqual(book.phases.filter((p) => !known.has(p.when)).map((p) => p.id), []);
});

test("Marrowgar's zones are his burning Coldflame patches (3 yd), his pursuit the storm charge", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "storm", difficulty: "10n", playbook: goldenPlaybook() });
  const module = bossOf("marrowgar");
  let zone: Zone | undefined, pursuit: Pursuit | undefined;
  while (world.time < 30000 && !(zone && pursuit)) {
    step(world, systems);
    zone ??= module.zones(world)[0];
    pursuit ??= module.pursuits(world)[0];
  }
  assert.ok(zone && pursuit, "a patch and a charge within 30 s");
  const patch = world.units[zone.id]!;
  assert.equal(patch.kind, "coldflame");
  assert.equal(patch.ai["patch"], true);
  assert.equal(zone.radius, 3);
  assert.equal(zone.spell, 69146);
  assert.equal(pursuit.source, 0);
  assert.equal(world.units[pursuit.target]!.kind, "player");
  assert.equal(pursuit.key, 0, "the first charge of the storm");
});

test("every rule kind and reaction a stored playbook names exists in its boss module", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const module = bossOf(book.boss);
  const missing: string[] = [];
  for (const rule of book.mechanics ?? []) if (!module.mechanics[rule.kind]) missing.push(`rule ${rule.kind}`);
  for (const phase of book.phases)
    for (const place of Object.values(phase.places)) if (place.react && !module.reactions[place.react]) missing.push(`reaction ${place.react}`);
  assert.deepEqual(missing, []);
});

test("a run's start: the engine's pull or one of the boss's, with its countdown; an unknown one is an error", () => {
  const module = bossOf("marrowgar");
  assert.deepEqual(startOf(module, "pull"), PULL_START);
  assert.equal(PULL_START.countdown, 10000);
  assert.deepEqual(startOf(module, "storm"), { id: "storm", label: { spell: 69076 }, countdown: 3000, holds: "storm-soon" });
  assert.deepEqual(startOf(module, "spikes"), { id: "spikes", label: { spell: 69057 }, countdown: 3000 });
  assert.throws(() => startOf(module, "nowhere"), /boss module "marrowgar" has no start "nowhere"/);
  assert.throws(() => buildScenario({ profile: "azerothcore", seed: 1, start: "nowhere", difficulty: "10n", playbook: goldenPlaybook() }), /no start "nowhere"/);
});

test("Marrowgar's room and cap", () => {
  const module = bossOf("marrowgar");
  assert.equal(module.room.map, 631);
  assert.deepEqual(module.room.entrance, { x: -331, y: 2211.1 });
  assert.equal(module.room.floor, 42);
  assert.equal(module.room.probe, 47);
  assert.deepEqual(module.room.cut, { top: 10, view: 16 });
  assert.equal(module.room.ground, undefined, "his hall is flat");
  assert.equal(module.room.lines.length, 1);
  assert.equal(module.cap, 700);
});
