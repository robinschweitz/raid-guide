// S5b Task 22: the playbook's blessings [Owner: B] over mod-playerbots' planner; a name or choice the raid cannot make is an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { raidBuffsProblem } from "../src/engine/raidChoices.ts";
import { DEFAULT_RAID, type RaidMember } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 }).world;
const BLESSINGS = [25898, 25899, 48934, 48938, 20217, 20911, 48932, 48936];
const blessingsOf = (world: ReturnType<typeof build>, name: string) =>
  world.units.find((u) => u.name === name)!.received!.filter((r) => BLESSINGS.includes(r.spell)).map((r) => r.spell);

test("absent: the planner's (Valdris the small Kings over his class's Greater Might)", () => {
  assert.deepEqual(blessingsOf(build(golden()), "Valdris"), [20217]);
});

test("a Greater Blessing by paladin and class: Durgur gives the Death Knights Kings; Valdris keeps it, Kalexand gets the planner's small Might", () => {
  const book = golden();
  book.buffs = { blessings: { greater: { Durgur: { deathknight: "kings" } } } };
  const world = build(book);
  // Kalexand (physical: Might first) does not want Kings: the planner's exception (ResolveExceptionCategory, PaladinBlessingPlan.h
  // l.251â€“284) gives him the small Might from Durgur, which replaces the Greater Kings (group 1010, rule 2, same caster: the newer).
  assert.deepEqual(blessingsOf(world, "Kalexand"), [48932]);
  assert.deepEqual(blessingsOf(world, "Valdris"), [25898], "he wants Kings: the planner's exception gives no small blessing");
  book.buffs = { blessings: { greater: { Durgur: { deathknight: "kings" } }, small: { Kalexand: { Durgur: "none" } } } };
  assert.deepEqual(blessingsOf(build(book), "Kalexand"), [25898], "`none` keeps the Greater Kings on him");
});

test("a small blessing by member and paladin over the Greater one; `none` takes the planner's away", () => {
  const book = golden();
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "wisdom" }, Valdris: { Durgur: "none" } } } };
  const world = build(book);
  assert.deepEqual(blessingsOf(world, "Khaonan"), [48936], "the small Wisdom replaces Greater Kings (group 1010, rule 2: the newer)");
  assert.deepEqual(blessingsOf(world, "Valdris"), [48934], "his class's Greater Might stays");
});

test("what the raid cannot make is refused, by name", () => {
  const raid: readonly RaidMember[] = DEFAULT_RAID;
  const p = (buffs: NonNullable<Playbook["buffs"]>) => raidBuffsProblem({ ...golden(), buffs }, raid);
  assert.equal(raidBuffsProblem(golden(), raid), null);
  assert.match(p({ blessings: { greater: { Nobody: { mage: "kings" } } } })!, /Nobody.*not a paladin of the raid/);
  assert.match(p({ blessings: { greater: { Durgur: { warlock: "kings" } } } })!, /no warlock/);
  assert.match(p({ blessings: { greater: { Durgur: { mage: "light" as never } } } })!, /not a blessing/);
  assert.match(p({ blessings: { small: { Khaonan: { Valdris: "kings" } } } })!, /Valdris.*not a paladin/);
  assert.match(p({ blessings: { small: { Nobody: { Durgur: "kings" } } } })!, /Nobody.*not in the raid/);
  assert.match(p({ other: 1 } as never)!, /fields other than/);
});

test("a paladin cannot give a blessing it does not know: a holy paladin's Greater Sanctuary is an error at the build", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Durgur" ? { name: "Durgur", cls: "paladin", role: "healer" as const } : m));
  book.buffs = { blessings: { greater: { Durgur: { warrior: "sanctuary" } } } };
  assert.throws(() => build(book), /no warrior/);
  book.buffs = { blessings: { greater: { Durgur: { deathknight: "sanctuary" } } } };
  assert.throws(() => build(book), /Durgur.*Sanctuary.*not known/);
});
