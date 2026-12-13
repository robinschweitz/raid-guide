// S3c1 Task 4: a runner healer decides per entry target (casters.ts decideFor), never holds a heal for threat, and bots.ts aims him at
// healing in place of the healer model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { aimOf, casterDecider, setAim } from "../src/engine/casters.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { addAura, addThreat } from "../src/engine/combat.ts";
import { boss } from "../src/engine/director.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const SOURCE = { site: "Wowhead", title: "test", url: "https://example.org", read: "2026-11-30" };
const healer = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [
  { id: "rejuv", cast: "rejuvenation", target: "heal", when: [{ hot: "rejuvenation", up: false }] },
  { id: "nourish", cast: "nourish", target: "heal" },
] });
const rotations = { ...ROTATIONS, "druid:healer": healer };
const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

function scene() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book(), rotations });
  const by = (name: string) => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, by, khaonan: by("Khaonan") };
}

test("Khaonan is enabled with the druid's rotation; Stalorent with the priest's (S7c1 Task 13)", () => {
  const { khaonan, by } = scene();
  assert.ok(khaonan.ai.rotation);
  assert.equal((by("Stalorent").ai.rotation as { spec: string } | undefined)?.spec, "priest:healer");
});

test("a heal entry casts at the chooser's pick", () => {
  const { world, khaonan, by } = scene();
  for (const u of inWorld(world)) if (u.kind === "player") u.hp = u.maxHp;
  const stellena = by("Stellena");
  stellena.pos = { ...khaonan.pos };
  stellena.hp = Math.round(stellena.maxHp / 2);
  setAim(khaonan, { heal: true });
  assert.deepEqual(casterDecider(world, khaonan, world.time), { spell: 48441, target: stellena.id });
});

test("a cure entry casts at the member to cure (Deathwhisper's Curse of Torpor 71237 on Stellena)", () => {
  const curer = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [{ id: "decurse", cast: "removeCurse", target: "cure" }, { id: "nourish", cast: "nourish", target: "heal" }] });
  const dw = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: dw, rotations: { ...ROTATIONS, "druid:healer": curer } });
  const khaonan = inWorld(world).find((u) => u.name === "Khaonan")!, stellena = inWorld(world).find((u) => u.name === "Stellena")!;
  stellena.pos = { ...khaonan.pos };
  addAura(world, stellena, 71237, 15000, boss(world)!);
  setAim(khaonan, { heal: true });
  assert.deepEqual(casterDecider(world, khaonan, world.time), { spell: 2782, target: stellena.id });
});

test("the threat hold never holds a heal (the healer's threat on the boss above every tank's)", () => {
  const { world, khaonan, by } = scene();
  const b = boss(world)!;
  b.target = by("Valdris").id;
  addThreat(b, khaonan, 1e9, { ignoreModifiers: true });
  const stellena = by("Stellena");
  stellena.pos = { ...khaonan.pos };
  stellena.hp = Math.round(stellena.maxHp / 2);
  setAim(khaonan, { heal: true });
  assert.equal(casterDecider(world, khaonan, world.time)?.target, stellena.id);
  const last = eventsOf(world.events, "decision").at(-1)!;
  assert.equal(last.hold, undefined);
});

test("in the fight bots.ts aims him at healing: his heals are the runner's, none the model's (spell 0)", () => {
  const { world, systems, khaonan } = scene();
  let aimed = false;
  // A Bone Spike's impale holds him ("incapacitated") for a while: the heal aim must show at some step, not at a given one.
  for (let t = 0; t < 40000; t += 1000) { run(world, 1000, systems); aimed ||= "heal" in aimOf(khaonan); }
  assert.ok(aimed, "the aim { heal: true } in the fight");
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === khaonan.id);
  assert.ok(heals.length > 0, "Khaonan heals");
  assert.ok(heals.every((e) => e.spell !== 0), "no model heal from Khaonan");
});
