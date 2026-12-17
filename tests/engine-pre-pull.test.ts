// 17 Dec 2026, the time before the pull (rotation.ts Entry.prePull, casters.ts prePullLeftOf): an entry cast during a pull start's countdown
// from its seconds before the pull on, never in the fight; never at the enemy. The live Death Knight rotations cast Army of the Dead 42650
// before the pull (wowtbc.gg's openers: Frost "10 seconds before pull", Blood "6 seconds before pull") and the Frost DK Horn of Winter 57623
// "1 second before the pull". The tests run with the frozen golden rotations (--conditions=reference-rotations), so each fight passes the
// live files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRotation, RotationError, type ResolvedRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import type { World } from "../src/engine/types.ts";

const raw = (file: string, dir = "server/rotations"): Record<string, unknown> => JSON.parse(readFileSync(`${dir}/${file}.json`, "utf8"));
const live = (file: string): ResolvedRotation => loadRotation(raw(file));
const ARMY = 42650, HORN = 57623, GHOUL_ENTRY_NAME = "Army of the Dead Ghoul";

test("an entry before the pull loads its seconds as ms; the rotation says it has one; the golden copies have none", () => {
  const frost = live("frost-dk"), blood = live("blood-dk");
  assert.equal(frost.prePull, true);
  assert.deepEqual(frost.entries.filter((e) => e.prePull !== undefined).map((e) => [e.id, e.spell, e.target, e.prePull]),
    [["army-of-the-dead-pre-pull", ARMY, "self", 10000], ["horn-of-winter-pre-pull", HORN, "self", 1000]]);
  assert.deepEqual(blood.entries.filter((e) => e.prePull !== undefined).map((e) => [e.id, e.spell, e.target, e.prePull]),
    [["army-of-the-dead-pre-pull", ARMY, "self", 6000]]);
  for (const file of ["frost-dk", "blood-dk"]) {
    const golden = loadRotation(raw(file, "tests/golden/server/rotations"));
    assert.equal("prePull" in golden, false);
    assert.ok(golden.entries.every((e) => !("prePull" in e)));
  }
});

test("an entry before the pull never casts at the enemy, and needs seconds above 0", () => {
  const base = raw("frost-dk");
  const withEntry = (entry: Record<string, unknown>): unknown => ({ ...base, entries: [entry, ...(base.entries as unknown[])] });
  const problem = (r: unknown): string | undefined => {
    try { loadRotation(r); return undefined; } catch (error) { return error instanceof RotationError ? error.problem.code : String(error); }
  };
  assert.equal(problem(withEntry({ id: "pre-cast", cast: "icyTouch", prePull: 2 })), "prePull");
  assert.equal(problem(withEntry({ id: "pre-cast", cast: "hornOfWinter", target: "self", prePull: 0 })), "prePull");
  assert.equal(problem(withEntry({ id: "pre-cast", cast: "hornOfWinter", target: "self", prePull: "10" })), "prePull");
  assert.equal(problem(withEntry({ id: "pre-cast", cast: "hornOfWinter", target: "self", prePull: 2.5 })), undefined);
});

/** A run of `boss` on Rising Gods' profile with both live DK rotations, `ms` long. */
function fight(boss: string, start: Start, ms: number): World {
  const book = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8"));
  const { world, systems } = buildScenario({ seed: 1, start, difficulty: "10n", profile: "rising-gods", playbook: book,
    rotations: { ...ROTATIONS, "deathknight:melee": live("frost-dk"), "deathknight:tank": live("blood-dk") } });
  run(world, ms, systems);
  return world;
}
const named = (world: World, name: string): number => world.units.find((u) => u.name === name)!.id;
const castsOf = (world: World, unit: number, spell: number): number[] =>
  world.events.filter((e) => e.e === "spell" && e.unit === unit && e.spell === spell).map((e) => e.t);

test("Saurfang 10N: Army of the Dead 10 s and 6 s before the pull, Horn 1 s before it; nobody pulls him early; the ghouls fight after the pull", () => {
  const world = fight("saurfang", "pull", 16000);
  const pull = world.run!.countdownEnd;
  assert.equal(pull, 10000);
  // No cast before the pull engaged him: the fight starts at the pull (scenario.ts starter), not with a ghoul or a cast.
  assert.equal(world.combatStart, pull);
  const frost = named(world, "Kalexand"), blood = named(world, "Valdris");
  const frostArmy = castsOf(world, frost, ARMY), bloodArmy = castsOf(world, blood, ARMY);
  assert.equal(frostArmy.length, 1);
  assert.equal(bloodArmy.length, 1);
  // Each at its time before the pull or later (the runner's step), before the pull.
  assert.ok(frostArmy[0]! >= pull - 10000 && frostArmy[0]! < pull - 9000, `Frost: ${frostArmy[0]}`);
  assert.ok(bloodArmy[0]! >= pull - 6000 && bloodArmy[0]! < pull - 5000, `Blood: ${bloodArmy[0]}`);
  const horn = castsOf(world, frost, HORN);
  assert.ok(horn[0]! >= pull - 1000 && horn[0]! < pull, `Horn: ${horn[0]}`);
  // The entries before the pull are never chosen in the fight.
  const preIds = new Set(["army-of-the-dead-pre-pull", "horn-of-winter-pre-pull"]);
  assert.ok(!world.events.some((e) => e.e === "decision" && e.t >= pull && preIds.has(e.entry ?? "")));
  // Before the pull both waited for the fight between their casts: every other decision of theirs is the hold.
  assert.ok(world.events.filter((e) => e.e === "decision" && e.t < pull && (e.unit === frost || e.unit === blood) && e.entry === null).every((e) => e.e === "decision" && e.hold === "fight"));
  // Sixteen ghouls, each holding threat on the boss after the pull (OwnerAttacked: npc_pet_dk_army_of_the_dead PD l.350–358).
  const ghouls = world.units.filter((u) => u.name === GHOUL_ENTRY_NAME);
  assert.equal(ghouls.length, 16);
  const boss = world.units.find((u) => u.kind === "boss")!;
  assert.ok(ghouls.filter((g) => (boss.threat[g.id] ?? 0) > 0).length >= 8, "the ghouls attack the boss after the pull");
});

test("Deathwhisper and the dummy: no early pull with the ghouls standing; a later start has no time before the pull", () => {
  for (const boss of ["deathwhisper", "dummy"]) {
    const world = fight(boss, "pull", 10500);
    assert.equal(world.combatStart, world.run!.countdownEnd, boss);
  }
  // Marrowgar's "storm" start: the fight is already under way at the owner's chosen moment; nobody casts the entries before the pull.
  const storm = fight("marrowgar", "storm", 5000);
  assert.ok(!storm.events.some((e) => e.e === "spell" && e.spell === ARMY));
});
