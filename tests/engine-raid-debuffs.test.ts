// S5a4 Tasks 18–19: the boss debuffs from the composition, on the boss and the kill order's adds (raidBuffs.ts mapDebuffs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { unitRng } from "../src/engine/rng.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const built = () => buildScenario({ profile: "azerothcore", playbook: golden(), start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS });
const named = (world: World, name: string) => world.units.find((u) => u.name === name)!;
const bossOf = (world: World) => world.units.find((u) => u.kind === "boss")!;
/** Runs until Durgur's first judgement (the guide's weakest 9: it may wait) has landed, at most 120 s more. */
function untilJudged(world: World, systems: Parameters<typeof run>[2]) {
  const durgur = named(world, "Durgur");
  for (let t = 0; t < 120 && !world.events.some((e) => e.e === "decision" && e.unit === durgur.id && e.spell === 53408); t++) run(world, 1000, systems);
  run(world, 1000, systems);
}

test("at the build the boss holds the raid's debuffs, each from its provider, kept up while it lives", () => {
  const { world } = built();
  const boss = bossOf(world);
  const src = (spell: number) => world.units[boss.auras.find((a) => a.spell === spell)!.source]!.name;
  // Faerie Fire, Earth and Moon (Yegos); Savage Combat, Expose Armor (Teresa); Shadow Mastery (Stellena). Since S6c1 Task 9 Durgur is a
  // runner: his Heart of the Crusader, Vindication and Judgements of the Just come from his hits, never at the build (the test below).
  for (const spell of [770, 60433, 58683, 8647, 17800]) assert.ok(boss.auras.some((a) => a.spell === spell), `${spell}`);
  for (const spell of [54499, 26017, 68055]) assert.ok(!boss.auras.some((a) => a.spell === spell), `${spell}: Durgur's hits'`);
  assert.equal(src(60433), "Yegos");
  assert.equal(src(770), "Yegos", "Faerie Fire: Yegos holds it (his Improved Faerie Fire); Khaonan does not provide it in Tree of Life");
  assert.equal(boss.auras.filter((a) => a.spell === 770).length, 1);
  for (const a of boss.auras) if (a.since !== undefined) assert.equal(a.until, Infinity, `${a.spell}`);
  // The provider's own amounts (its talents' spell mods): Improved Faerie Fire's +3 % spell hit taken.
  assert.equal(boss.auras.find((a) => a.spell === 770)!.amounts![2], 3);
});

test("Durgur's debuffs (a runner since S6c1): Heart of the Crusader, Vindication and Judgements of the Just arrive from his hits, with their own end", () => {
  const { world, systems } = built();
  untilJudged(world, systems);
  const boss = bossOf(world), durgur = named(world, "Durgur");
  for (const spell of [54499, 26017, 68055]) {
    const a = boss.auras.find((x) => x.spell === spell);
    assert.ok(a && a.source === durgur.id && Number.isFinite(a.until), `${spell} from Durgur, with its own end`);
  }
  // His own amount (his talents' spell mods): Judgements of the Just's −20 % attack speed.
  assert.equal(boss.auras.find((a) => a.spell === 68055)!.amounts![1], -20);
});

test("a map draws nothing from the providers' streams (no debuff rolls: DieSides ≤ 1)", () => {
  const { world, systems } = built();
  const yegos = named(world, "Yegos"), durgur = named(world, "Durgur");
  const boss = bossOf(world);
  for (const a of [...boss.auras]) if (a.spell === 60433) boss.auras.splice(boss.auras.indexOf(a), 1);
  const before = [unitRng(world, yegos).s, unitRng(world, durgur).s];
  run(world, 600, systems);
  assert.ok(boss.auras.some((a) => a.spell === 60433), "the next map applies it again");
  assert.deepEqual([unitRng(world, yegos).s, unitRng(world, durgur).s], before);
});

test("a dead provider's debuff goes by its own duration from the death; no other provider takes Earth and Moon", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const boss = bossOf(world), yegos = named(world, "Yegos");
  kill(world, yegos);
  const died = world.time;
  run(world, 50, systems);
  const em = boss.auras.find((a) => a.spell === 60433)!;
  assert.equal(em.max, 12000);
  assert.equal(em.until, died + 12000, "Earth and Moon: 12 s from the death");
  run(world, 13000, systems);
  assert.ok(!boss.auras.some((a) => a.spell === 60433), "no other provider of Earth and Moon");
});

test("Expose Armor at its rogue's death: the five-point duration (CalcSpellDuration O l.3383–3399) [I]", () => {
  const { world, systems } = built();
  run(world, 1000, systems);
  const boss = bossOf(world);
  kill(world, named(world, "Teresa"));
  const died = world.time;
  assert.equal(boss.auras.find((a) => a.spell === 8647)!.until, died + 30000);
  assert.equal(boss.auras.find((a) => a.spell === 58683)!.until, died + 12000, "Savage Combat: Deadly Poison IX's 12 s [I]");
});

test("Frost Fever (Valdris's kit) and Judgements of the Just (group 1059, rule 3) both stay on the boss", () => {
  const { world, systems } = built();
  run(world, 20000, systems);
  untilJudged(world, systems);
  const boss = bossOf(world);
  assert.ok(boss.auras.some((a) => a.spell === 68055));
  assert.ok(boss.auras.some((a) => a.spell === 55095), "Valdris's Frost Fever is up after 20 s");
});

test("the kill order's adds get the debuffs while they live: a Bone Spike holds them from the next map", () => {
  const { world, systems } = built();
  let spike;
  for (let t = 0; t < 60000 && !spike; t += 500) { run(world, 500, systems); spike = world.units.find((u) => u.kind === "spike" && u.alive); }
  assert.ok(spike, "a spike stands within 60 s");
  run(world, 500, systems);
  if (spike.alive) assert.ok(spike.auras.some((a) => a.spell === 60433), "Earth and Moon on the spike");
});

test("the training HUD loads every provider debuff's name and icon, so the boss and target frames show them (actionBar.ts hudSpells)", async () => {
  const { hudSpells } = await import("../src/training/actionBar.ts");
  const { bossOf: moduleOf } = await import("../src/engine/bosses/index.ts");
  for (const spec of [null, "deathknight:tank", "druid:healer"]) {
    const ids = hudSpells(moduleOf("marrowgar"), spec);
    for (const spell of [770, 60433, 58683, 8647, 17800, 54499, 26017, 68055]) assert.ok(ids.includes(spell), `${spec}: ${spell}`);
  }
});

test("a warrior's Sunder Armor lies at its five stacks from the pull (the build-up not modelled, spec [I]), in group 1015 with Expose Armor (rule 3)", async () => {
  const { DEFAULT_RAID } = await import("../src/engine/raid.ts");
  const book = golden();
  book.raid = DEFAULT_RAID.map((m) => (m.name === "Kalexand" ? { ...m, cls: "warrior" } : { ...m }));
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS });
  const boss = bossOf(world);
  const sunder = boss.auras.find((a) => a.spell === 58567)!;
  assert.equal(world.units[sunder.source]!.name, "Kalexand");
  assert.equal(sunder.stacks, 5);
  assert.equal(sunder.until, Infinity);
  assert.ok(boss.auras.some((a) => a.spell === 8647), "Expose Armor stays beside it (both held; the larger counts, mods.ts auraProductF)");
});
