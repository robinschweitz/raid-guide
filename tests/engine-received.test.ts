// S5a2 Task 8: the received buffs as an input; the sheet made again; SetMaxHealth and SetMaxPower (U l.12069–12105, l.12158–12185).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { sheetOf, sheetMemo } from "../src/engine/character/sheet.ts";
import { receivedInput, setReceived } from "../src/engine/character/received.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";

const player = (cls: string, role: "tank" | "healer" | "ranged" | "melee", race: number) => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const sheet = sheetOf(receivedInput({ cls, role, race, icc: false }, []));
  const unit = addUnit(world, { kind: "player", name: "P", role, cls, level: 80, pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  unit.hp = unit.maxHp;
  unit.received = [];
  return { world, unit };
};

test("sheetMemo: the same input gives the same sheet object", () => {
  const input = { cls: "mage", role: "ranged" as const, race: 7, icc: false, buffs: [43002] };
  assert.equal(sheetMemo(input), sheetMemo({ ...input }));
});

test("receivedInput: the set's spells, the caster's amounts and masks where given; the base's own buff fields replaced", () => {
  const input = receivedInput({ cls: "mage", role: "ranged", race: 7, icc: false, buffs: [1], buffMasks: { 1: 1 } }, [
    { spell: 48470, from: 3, amounts: { 0: 1050, 1: 52, 2: 75 } }, { spell: 19506, from: 5, mask: 1 }, { spell: 43002, from: null },
  ]);
  assert.deepEqual(input.buffs, [48470, 19506, 43002]);
  assert.deepEqual(input.buffAmounts, { 48470: { 0: 1050, 1: 52, 2: 75 } });
  assert.deepEqual(input.buffMasks, { 19506: 1 });
  assert.equal("buffAmounts" in receivedInput({ cls: "mage", role: "ranged", race: 7, icc: false }, []), false);
});

test("a buff received mid-fight raises the maximum; the health stays (SetMaxHealth cuts only when above)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  const before = unit.maxHp;
  unit.hp = before - 100;
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  assert.ok(unit.maxHp > before);
  assert.equal(unit.maxHp, unit.sheet!.maxHealth);
  assert.equal(unit.hp, before - 100);
  assert.deepEqual(unit.sheet!.input.buffs, [48162]);
});

test("a buff lost: the maximum falls and the health is cut to it", () => {
  const { world, unit } = player("mage", "ranged", 7);
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  unit.hp = unit.maxHp;
  setReceived(world, unit, [], 1000);
  assert.equal(unit.hp, unit.maxHp);
  assert.equal(unit.maxHp, unit.sheet!.maxHealth);
});

test("a module's modelled health on the maximum stays (the difference of the two sheets moves it)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  unit.maxHp += 500;
  const base = unit.sheet!.maxHealth;
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  assert.equal(unit.maxHp, unit.sheet!.maxHealth + 500);
  assert.ok(unit.sheet!.maxHealth > base);
});

test("a runner's maximum mana follows; its mana is cut to a lower maximum (SetMaxPower)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  enableCaster(unit, 0);
  const before = unit.maxPower!;
  setReceived(world, unit, [{ spell: 43002, from: null }], 0);
  assert.ok(unit.maxPower! > before);
  assert.equal(unit.power, before, "the mana stays");
  unit.power = unit.maxPower!;
  setReceived(world, unit, [], 1000);
  assert.equal(unit.maxPower, before);
  assert.equal(unit.power, unit.maxPower);
});

test("the same set again changes nothing (no sheet swap)", () => {
  const { world, unit } = player("mage", "ranged", 7);
  setReceived(world, unit, [{ spell: 48162, from: null }], 0);
  const sheet = unit.sheet;
  setReceived(world, unit, [{ spell: 48162, from: null }], 500);
  assert.equal(unit.sheet, sheet);
});

test("a received spell with a proc entry on a runner unit is not built: an error naming it", () => {
  const { world, unit } = player("mage", "ranged", 7);
  enableCaster(unit, 0);
  // Abomination's Might has no proc; Icy Talons 50887 (a talent with PROC_TRIGGER_SPELL_WITH_VALUE) stands for a buff with one.
  assert.throws(() => setReceived(world, unit, [{ spell: 50887, from: null }], 0), /50887.*proc/);
});

test("a received buff on a unit without a sheet is an error", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const unit = addUnit(world, { kind: "player", name: "Q", role: "ranged", cls: "mage", level: 80, pos: { x: 0, y: 0 }, maxHp: 1000 });
  assert.throws(() => setReceived(world, unit, [{ spell: 48162, from: null }], 0), /sheet/);
});

// S5a3 Task 16: the scenario's sheets through the received path, from the raid's composition.
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

test("S5a3: every player's received set is its composition's: one blessing each from Durgur (PB's planner); Gift of the Wild from Yegos (Khaonan's is the fixed share, last)", () => {
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", playbook, start: "pull", difficulty: "10n", seed: 1, rotations: REFERENCE_ROTATIONS });
  const players = world.units.filter((x) => x.kind === "player");
  assert.equal(players.length, 10);
  const durgur = players.find((u) => u.name === "Durgur")!, yegos = players.find((u) => u.name === "Yegos")!;
  const BLESSINGS = [25898, 25899, 48934, 48938, 20217, 20911, 48932, 48936];
  for (const u of players) {
    const blessings = u.received!.filter((r) => BLESSINGS.includes(r.spell));
    assert.equal(blessings.length, 1, u.name);
    assert.equal(blessings[0]!.from, durgur.id, u.name);
    assert.equal(u.received!.find((r) => r.spell === 48470)!.from, yegos.id, u.name);
    assert.deepEqual(u.sheet!.input.buffs, u.received!.map((r) => r.spell), u.name);
    assert.equal(u.maxHp, u.sheet!.maxHealth, u.name);
    assert.equal(u.hp, u.maxHp, u.name);
  }
});
