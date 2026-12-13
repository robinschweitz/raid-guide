// tests/engine-pri-provisions.test.ts
// S7a2 Task 13: a runner priest's Renewed Hope 63944 and Inspiration 15359 come from her real procs (57472 on PW:S, 15 s cooldown; 15363
// on a heal's crit) into S5's cast list, one path each [Fable, 6 Dec 2026, Q6]: no 15 s timer, no model roll.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { enableCaster, requestCast, spellRunner } from "../src/engine/spells/runner.ts";
import { provisionHooks } from "../src/engine/spells/hooks.ts";
import { raidProvisions } from "../src/engine/raidBuffs.ts";
import { modelHeal } from "../src/engine/modelProcs.ts";
import { castSequence } from "./dk-helpers.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { alwaysCrit, heldOf, priestLab } from "./priest-helpers.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const PWS = 48066, FLASH_HEAL = 48071, RENEWED_HOPE = 63944, INSPIRATION = 15359;
const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const unit = (world: World, name: string) => world.units.find((u) => u.name === name)!;

// Her rotation is in ROTATIONS since S7c1 Task 13: these tests take it out, so that she is a runner caster without one (only the casts the
// tests request; no PW:S of her own).
const { "priest:healer": _disc, ...noPriestRotation } = ROTATIONS;

function runnerPriest() {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: golden(), start: "pull", difficulty: "10n", seed: 1, rotations: noPriestRotation });
  const st = unit(world, "Stalorent");
  enableCaster(st, world.time, world);
  return { world, systems, st };
}

test("raidProvisions: a runner priest gives 63944 and 15359 as a model priest does (source proc, not fixed)", () => {
  const { world, st } = runnerPriest();
  const mine = raidProvisions(world).filter((p) => p.owner === st.id && (p.spell === RENEWED_HOPE || p.spell === INSPIRATION));
  assert.deepEqual(mine.map((p) => [p.spell, p.source, p.fixed]).sort(), [[INSPIRATION, "proc", false], [RENEWED_HOPE, "proc", false]]);
});

test("no 15 s timer for a runner priest: without a PW:S her 63944 entries are not renewed", () => {
  const { world, systems, st } = runnerPriest();
  const v = unit(world, "Valdris");
  const first = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at;
  run(world, 46_000, systems);
  const now = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id);
  assert.ok(!now || now.at === first);
});

test("her PW:S procs 57472: renewedHopeFrom writes 63944 for every member within 100 yd; a second PW:S within 15 s does not", () => {
  const { world, systems, st } = runnerPriest();
  const v = unit(world, "Valdris");
  requestCast(st, { spell: PWS, target: v.id }, world.time);
  run(world, 100, systems);
  const at = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at;
  assert.ok(at >= world.time - 100);
  assert.equal(heldOf(v, RENEWED_HOPE), undefined, "no aura: the cast list only");
  // A second shield on another member 2 s later: the 15 s proc cooldown holds it back.
  run(world, 2000, systems);
  const t = unit(world, "Teresa");
  requestCast(st, { spell: PWS, target: t.id }, world.time);
  run(world, 100, systems);
  assert.ok(heldOf(t, PWS, st), "the second shield landed");
  assert.equal(world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at, at);
});

test("her heal's crit procs 15363: Teresa's cast list holds 15359 from her for 15 s; no aura", () => {
  const { world, systems, st } = runnerPriest();
  st.sheet = alwaysCrit(st.sheet!);
  const t = unit(world, "Teresa");
  requestCast(st, { spell: FLASH_HEAL, target: t.id }, world.time);
  run(world, 2000, systems);
  const entry = world.run!.buffs!.cast[t.id]!.find((r) => r.spell === INSPIRATION && r.from === st.id)!;
  assert.equal(entry.until, entry.at + 15000);
  assert.equal(heldOf(t, INSPIRATION), undefined);
});

test("modelHeal is not hers: it throws for a runner healer (no model roll)", () => {
  const { world, st } = runnerPriest();
  assert.throws(() => modelHeal(world, st, unit(world, "Teresa"), 2), /runner/);
});

test("a lab without raid buffs: her procs reach the hooks, which write nothing; neither trigger is cast", () => {
  const l = priestLab(() => null, { enable: true, keep: [57472, 15363] });
  l.priest.sheet = alwaysCrit(l.priest.sheet!);
  const calls: number[] = [];
  const held = [RENEWED_HOPE, INSPIRATION].map((id) => [id, provisionHooks.get(id)!] as const);
  for (const [id, hook] of held) provisionHooks.set(id, (w, h, t, at) => { calls.push(id); hook(w, h, t, at); });
  try {
    l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }, { spell: FLASH_HEAL, target: l.tank.id }]));
    run(l.world, 3500, l.systems);
  } finally {
    for (const [id, hook] of held) provisionHooks.set(id, hook);
  }
  assert.ok(heldOf(l.tank, PWS, l.priest), "her shield");
  assert.deepEqual([...new Set(calls)].sort((a, b) => a - b), [INSPIRATION, RENEWED_HOPE]);
  assert.equal(l.world.run?.buffs, undefined);
  for (const u of [l.priest, l.tank, l.model]) {
    assert.equal(heldOf(u, RENEWED_HOPE), undefined);
    assert.equal(heldOf(u, INSPIRATION), undefined);
  }
});
