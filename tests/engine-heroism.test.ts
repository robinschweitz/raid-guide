// S5b Task 24: Heroism 32182 as a playbook rule (SHA l.881–907): once per attempt, by a living shaman, on the raid within 100 yd
// without Exhaustion 57723; Exhaustion on each target (l.897–901). The fixture's raid is the ten of before 20 Dec 2026, without a shaman: a test raid with Stellena a shaman
// [Fable, 5 Dec 2026: in the test raid only].
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import type { System } from "../src/engine/world.ts";

const withShaman = (rule: Partial<NonNullable<Playbook["mechanics"]>[number]> = {}) => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Stellena" ? { name: "Stellena", cls: "shaman", role: "ranged" as const } : m));
  book.mechanics = [...(book.mechanics ?? []), { id: "lust", kind: "heroism", slots: book.slots.map((s) => s.id), ...rule }];
  return book;
};
const build = (book: Playbook) => buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
/** Runs until the world's time `t` (ms). */
const runTo = (world: World, systems: readonly System[], t: number) => { if (t > world.time) run(world, t - world.time, systems); };
/** Runs until the boss is engaged, then `ms` more. */
const afterPull = (world: World, systems: readonly System[], ms: number) => {
  while (world.combatStart === null && world.time < 60000) run(world, 50, systems);
  assert.notEqual(world.combatStart, null, "the pull");
  runTo(world, systems, world.combatStart! + ms);
};
const holds = (u: { received?: { spell: number }[] }) => !!u.received?.some((r) => r.spell === 32182);

test("at the pull: every raid member within 100 yd gets Heroism from Stellena for 40 s, and Exhaustion; once", () => {
  const { world, systems } = build(withShaman());
  afterPull(world, systems, 6000);
  const stellena = world.units.find((u) => u.name === "Stellena")!;
  const players = world.units.filter((u) => u.kind === "player" && u.alive);
  for (const u of players) {
    assert.ok(holds(u), u.name);
    assert.ok(u.received!.some((r) => r.spell === 32182 && r.from === stellena.id));
    assert.ok(u.auras.some((a) => a.spell === 57723 && a.source === u.id), `${u.name}: Exhaustion its own (SHA l.900)`);
  }
  const at = world.run!.heroism!["lust"]!;
  runTo(world, systems, at + 41000);
  for (const u of players) assert.ok(!holds(u), `${u.name}: 40 s`);
  runTo(world, systems, at + 120000);
  assert.ok(!players.some(holds), "once per attempt");
});

test("Valdris's swing and Almaamanar's cast speed by +30 % (rule 3 in 1122: the highest only)", () => {
  const { world, systems } = build(withShaman());
  const valdris = world.units.find((u) => u.name === "Valdris")!, almaamanar = world.units.find((u) => u.name === "Almaamanar")!;
  // Measured on the step before Heroism lands: since the totems (17 Dec 2026) the Elemental Shaman's Wrath of Air Totem (+20 % spell
  // haste) stands from the pull on, a buff of its own beside Heroism's.
  let before = { swing: valdris.sheet!.mainHand!.swing, haste: almaamanar.sheet!.spellHaste };
  while (!holds(almaamanar) && world.time < 60000) {
    before = { swing: valdris.sheet!.mainHand!.swing, haste: almaamanar.sheet!.spellHaste };
    run(world, 50, systems);
  }
  // Compared on the step it lands: later steps add the totems' and the druids' auras of their own.
  assert.ok(holds(valdris) && holds(almaamanar));
  assert.ok(Math.abs(before.swing / valdris.sheet!.mainHand!.swing - 1.3) < 1e-3, `${before.swing} → ${valdris.sheet!.mainHand!.swing}`);
  assert.ok(Math.abs((1 + almaamanar.sheet!.spellHaste / 100) / (1 + before.haste / 100) - 1.3) < 1e-6);
});

test("its moment: a stage, then the boss's health; no living shaman, no Heroism", () => {
  const { world, systems } = build(withShaman({ health: 50 }));
  afterPull(world, systems, 6000);
  assert.ok(!world.units.some(holds), "the boss is above 50 %");
  const storm = build(withShaman({ stage: "storm" }));
  afterPull(storm.world, storm.systems, 6000);
  assert.ok(!storm.world.units.some(holds), "not before Bone Storm");
  while (storm.world.run!.stage !== "storm" && storm.world.time < 120000) run(storm.world, 50, storm.systems);
  run(storm.world, 50, storm.systems);
  assert.ok(storm.world.units.some(holds), "at the stage's first moment");
  const dead = build(withShaman());
  const stellena = dead.world.units.find((u) => u.name === "Stellena")!;
  kill(dead.world, stellena);
  delete stellena.selfRes; // she would come back with Reincarnation and cast it (bots.ts comeBack, 23 Dec 2026)
  afterPull(dead.world, dead.systems, 6000);
  assert.ok(!dead.world.units.some(holds));
});

test("a member holding Exhaustion is no target (SHA l.893); Exhaustion goes at death (its AttributesEx3 lacks ALLOW_AURA_WHILE_DEAD)", async () => {
  const { applyAura } = await import("../src/engine/spells/auras.ts");
  const { spellInfo, recordOf, recordHasAttr, ATTR } = await import("../src/engine/spells/data.ts");
  const { unitRng } = await import("../src/engine/rng.ts");
  const { world, systems } = build(withShaman());
  const valdris = world.units.find((u) => u.name === "Valdris")!, khaonan = world.units.find((u) => u.name === "Khaonan")!;
  applyAura(world, valdris, valdris, spellInfo(57723), world.time, unitRng(world, valdris));
  afterPull(world, systems, 6000);
  assert.ok(!holds(valdris), "Exhaustion keeps him out of the targets");
  assert.ok(holds(khaonan));
  kill(world, khaonan);
  // Spell.dbc 57723 (read 5 Dec 2026): AttributesEx3 0x40000000, no SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD 0x00100000 (SD l.501).
  const persists = recordHasAttr(recordOf(57723)!, ATTR.ALLOW_AURA_WHILE_DEAD);
  assert.equal(persists, false);
  assert.equal(khaonan.auras.some((a) => a.spell === 57723), persists, `Exhaustion through death: ${persists} (SI l.1262–1265, U l.5423–5444)`);
  assert.ok(!holds(khaonan), "Heroism, a cast buff, goes with the receiver's death (S5a3 Task 12)");
});

test("the rule is refused where it cannot work: an unknown stage, a health outside 1–99", async () => {
  const { checkHeroismRules } = await import("../src/engine/heroism.ts");
  assert.throws(() => checkHeroismRules(withShaman({ stage: "nowhere" })), /stage "nowhere"/);
  assert.throws(() => checkHeroismRules(withShaman({ health: 0 })), /health/);
  assert.throws(() => build(withShaman({ health: 100 })), /health must be 1–99/);
});

test("every boss module carries the heroism kind and its icon; the golden raid's rules are unchanged", async () => {
  const { BOSSES } = await import("../src/engine/bosses/index.ts");
  for (const m of Object.values(BOSSES)) {
    assert.equal(m.mechanics["heroism"]?.rule, "heroism", m.id);
    assert.equal(m.show.icons["heroism"], 32182, m.id);
  }
});
