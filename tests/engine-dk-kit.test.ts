import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

test("the Blood DK's full premade enables: every reachable spell, proc and script of its kit and sheet is built", () => {
  for (const icc of [false, true]) {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc });
    const dk = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    assert.doesNotThrow(() => enableCaster(dk));
  }
});

test("the kit is S2's Blood kit with S2a3's, Death Coil 49895 (S2c1 Task 12) and the full bar's Strangulate, Lichborne and the other presences, Army of the Dead and Raise Dead (17 Dec 2026); Frost Presence 48263 is the sheet's self buff", () => {
  assert.deepEqual([...KITS["deathknight:tank"]!].sort((a, b) => a - b),
    [42650, 45524, 45529, 46584, 47476, 47528, 47568, 48265, 48266, 48707, 48792, 48982, 49039, 49895, 49909, 49921, 49924, 49930, 49938, 49941, 50842, 55233, 55262, 56222, 56815]);
});
