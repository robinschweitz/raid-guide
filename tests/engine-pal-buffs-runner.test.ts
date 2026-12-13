// S6c1 Task 4: a runner paladin's buffs and debuffs from his real spells, with no double count (spec "S6c1", S5 decision C):
// - the blessings stay the planner's at the build, as his named fixed share [Fable, 5 Dec 2026, answer 4];
// - the playbook's judgement provision goes away for a runner paladin (raidBuffs.ts raidProvisions); his judgement debuff, JotJ's 68055
//   and Heart of the Crusader's 54499 arrive with his first judgement after the pull, on what he judges [Fable, answer 3];
// - keepDebuff never extends a runner's aura (a second, model paladin keeps his own judgement up).
import { test } from "node:test";
import assert from "node:assert/strict";
import { raidProvisions } from "../src/engine/raidBuffs.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { readFileSync } from "node:fs";
import { loadRotation } from "../src/engine/rotation.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const PROT = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")));
const WISDOM_DEBUFF = 20186, JOTJ = 68055, HEART = 54499, BLESSINGS = [20217, 25898, 25899, 48932, 48934, 48936, 48938, 20911];

function lab(extra: Playbook["raid"] = []) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  // Durgur is in the lab's raid since S6c1 Task 10.
  playbook.raid = [...(playbook.raid ?? []), ...(extra ?? [])];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: { ...REFERENCE_ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!, dummy = inWorld(world).find((u) => u.kind === "boss")!;
  return { world, systems, durgur, dummy };
}

test("Durgur on the runner: the build does not throw, his blessings are his fixed share, he gives no judgement provision", () => {
  const { world, durgur } = lab();
  const his = raidProvisions(world).filter((p) => p.owner === durgur.id);
  assert.deepEqual(his.filter((p) => p.kind === "blessing").map((p) => [p.spell, p.fixed]), BLESSINGS.map((s) => [s, true]));
  assert.ok(!his.some((p) => p.spell === WISDOM_DEBUFF || p.spell === 20185), "no judgement provision for a runner");
  assert.ok(!his.some((p) => p.spell === JOTJ || p.spell === HEART || p.spell === 26017), "his procs and hand-named debuffs are his hits'");
  assert.deepEqual(his.filter((p) => p.kind === "area").map((p) => p.spell), [48942, 63514], "Devotion Aura and Improved Devotion Aura stay his owned area auras");
});

test("his judgement debuff, JotJ and Heart of the Crusader arrive with his first judgement, from him, with their own end", () => {
  const { world, systems, durgur, dummy } = lab();
  const fromHim = (spell: number) => dummy.auras.find((a) => a.spell === spell && a.source === durgur.id);
  assert.ok(!dummy.auras.some((a) => a.spell === WISDOM_DEBUFF || a.spell === JOTJ || a.spell === HEART), "nothing at the build");
  run(world, 60_000, systems);
  const first = eventsOf(world.events, "decision").find((d) => d.unit === durgur.id && d.spell === 53408);
  assert.ok(first, "he judged");
  for (const spell of [WISDOM_DEBUFF, JOTJ, HEART]) {
    const a = fromHim(spell);
    assert.ok(a, `${spell} from Durgur`);
    assert.ok(Number.isFinite(a.until), `${spell} keeps its own end`);
  }
});

test("keepDebuff never extends a runner's aura: with a second, model paladin no aura of Durgur's on the dummy ever lasts forever", () => {
  const { world, systems, durgur, dummy } = lab([{ name: "Lumen", cls: "paladin", role: "melee" }]);
  const lumen = inWorld(world).find((u) => u.name === "Lumen")!;
  assert.ok(dummy.auras.some((a) => a.spell === WISDOM_DEBUFF && a.source === lumen.id && a.until === Infinity), "the model's judgement is kept up from the build");
  let seen = false;
  for (let t = 0; t < 60; t++) {
    run(world, 1000, systems);
    for (const a of dummy.auras) if (a.source === durgur.id) { seen = true; assert.ok(Number.isFinite(a.until), `${a.spell} from Durgur at ${world.time} ms`); }
  }
  assert.ok(seen, "Durgur's auras reached the dummy");
});

test("keepDebuff, once the model paladin is dead and his judgement ran out: Durgur's held 20186 keeps its own end (the guard)", () => {
  const { world, systems, durgur, dummy } = lab([{ name: "Lumen", cls: "paladin", role: "melee" }]);
  const lumen = inWorld(world).find((u) => u.name === "Lumen")!;
  run(world, 15_000, systems);
  kill(world, lumen);
  // His debuff runs its own 20 s from his death (providerDied), then goes; from then on keepDebuff finds Durgur's 20186 first.
  let held = 0;
  for (let t = 0; t < 60; t++) {
    run(world, 1000, systems);
    const first = dummy.auras.find((a) => a.spell === WISDOM_DEBUFF);
    if (first?.source !== durgur.id) continue;
    held++;
    assert.ok(Number.isFinite(first.until), `Durgur's 20186 at ${world.time} ms`);
  }
  assert.ok(held > 10, `Durgur's 20186 was the held one for ${held} s`);
});
