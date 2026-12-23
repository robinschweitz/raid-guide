// S3a2 Task 20: the full premade enables; the druid's class defensives (Fable's decision 6, 25 Nov 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { useDefensive } from "../src/engine/defensives.ts";
import { DEFENSIVES } from "../src/engine/defensiveTable.ts";

function khaonan(icc: boolean, enhancements: boolean) {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc, enhancements });
  const druid = addUnit(world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  return { world, druid };
}

test("the Restoration Druid's full premade enables, with and without the ICC buffs and the guide's gems", () => {
  for (const icc of [false, true]) for (const enhancements of [false, true]) {
    const { druid } = khaonan(icc, enhancements);
    assert.doesNotThrow(() => enableCaster(druid), `icc ${icc}, enhancements ${enhancements}`);
  }
  assert.deepEqual([...KITS["druid:healer"]!].sort((a, b) => a - b), [770, 2782, 2893, 9634, 17116, 18562, 18658, 22812, 29166, 33786, 48378, 48441, 48443, 48447, 48451, 48461, 48463, 48477, 50464, 53251, 53308]);
});

test("the runner druid healer's defensive is Barkskin: Survival Instincts is feral and skipped (Fable's decision 6)", () => {
  const { world, druid } = khaonan(false, false);
  enableCaster(druid);
  assert.equal(useDefensive(world, druid), 22812);
  assert.ok(DEFENSIVES["druid"]!.some((d) => d.spell === 61336 && d.feral));
});

test("a runner unit lacking a class defensive that is not feral is still an error (Barkskin's check stays strict)", () => {
  const { world, druid } = khaonan(false, false);
  enableCaster(druid);
  const kit = KITS["druid:healer"] as number[];
  const at = kit.indexOf(22812);
  kit.splice(at, 1);
  try {
    assert.throws(() => useDefensive(world, druid), /lacks its class defensive 22812/);
  } finally {
    kit.splice(at, 0, 22812);
  }
});
