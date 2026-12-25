// S1c Tasks 5 and 6: the Fire Mage's rotation (server/rotations/fire-mage.json) as data and as the bot plays it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { lab } from "./spell-helpers.ts";

const FILE = JSON.parse(readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8")) as { source: { url: string; site: string }; entries: { id: string; notes?: unknown }[] };

test("the file loads at import, follows its guide, and the entries are in the planned order", () => {
  const r = ROTATIONS["mage:ranged"]!;
  assert.deepEqual(r.entries.map((e) => [e.id, e.off]), [
    ["hot-streak", false], ["flamestrike-aoe", false], ["blizzard-aoe", false], ["living-bomb", false], ["mana-sapphire", false], ["evocation", false], ["improved-scorch", true], ["mirror-image", false],
    ["fireball", false], ["fire-blast-moving", false],
  ]);
  assert.equal(FILE.source.site, "Wowhead");
  assert.equal(FILE.source.url, "https://www.wowhead.com/wotlk/guide/classes/mage/fire/dps-rotation-cooldowns-abilities-pve");
  for (const id of ["improved-scorch", "evocation"]) assert.ok(FILE.entries.find((e) => e.id === id)?.notes, `${id} says why it is there`);
});

const FIREBALL = 42833, PYROBLAST = 42891, SCORCH = 42859, FIRE_BLAST = 42873, LIVING_BOMB = 55360, EVOCATION = 12051;
function mageAt(opts: { distance?: number; seed?: number } = {}, rotation = ROTATIONS["mage:ranged"]!) {
  const l = lab(casterDecider, opts);
  l.mage.ai.rotation = structuredClone(rotation);
  setAim(l.mage, { target: l.dummy.id });
  return l;
}
const launches = (mage: Parameters<typeof casterState>[0], spell: number) => casterState(mage)!.log.filter((l) => l.spell === spell);

test("Living Bomb only when the target lacks this mage's: never a refresh (two casts at least its duration apart, unless the first missed)", () => {
  const { world, mage, systems } = mageAt();
  run(world, 120_000, systems);
  const bombs = launches(mage, LIVING_BOMB);
  assert.ok(bombs.length >= 5, `${bombs.length} Living Bombs in 120 s`);
  const duration = auraDurations(mage, spellInfo(LIVING_BOMB)).duration;
  for (let i = 1; i < bombs.length; i++) if (!bombs[i - 1]!.miss) assert.ok(bombs[i]!.launched - bombs[i - 1]!.landed >= duration, `bomb ${i} at ${bombs[i]!.launched}`);
});

test("Pyroblast only with Hot Streak: always instant; Fireball the filler", () => {
  const { world, mage, systems } = mageAt();
  run(world, 120_000, systems);
  assert.ok(launches(mage, PYROBLAST).length >= 1, "no Hot Streak in 120 s: pick a seed with one and say so");
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.unit === mage.id && e.spell === PYROBLAST).length, 0, "a Pyroblast with a cast bar");
  assert.ok(launches(mage, FIREBALL).length > launches(mage, LIVING_BOMB).length);
});

test("moving: Fire Blast in its range, never a Fireball", () => {
  const { world, mage, systems } = mageAt({ distance: 15 });
  mage.move = { kind: "point", to: { x: -50, y: 0 }, speed: 7, id: 1 };
  run(world, 5000, systems);
  assert.ok(launches(mage, FIRE_BLAST).length >= 1);
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.unit === mage.id && e.spell === FIREBALL).length, 0);
});

test("below 35 % mana: Living Bomb first, then the Mana Sapphire (25 Dec 2026), then Evocation", () => {
  const { world, mage, systems } = mageAt();
  mage.power = Math.floor(mage.maxPower! * 0.1);
  run(world, 3000, systems);
  const chosen = eventsOf(world.events, "decision").filter((d) => d.unit === mage.id && d.spell !== undefined).map((d) => d.entry);
  assert.deepEqual(chosen.slice(0, 3), ["living-bomb", "mana-sapphire", "evocation"]);
  assert.ok(eventsOf(world.events, "cast").some((e) => e.unit === mage.id && e.spell === EVOCATION));
});

test("Improved Scorch is off by default; on, Scorch goes up first when its debuff is missing", () => {
  const off = mageAt();
  run(off.world, 120_000, off.systems);
  assert.equal(launches(off.mage, SCORCH).length, 0);
  const raw = JSON.parse(readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8")) as { entries: { id: string; off?: true }[] };
  for (const e of raw.entries) if (e.id === "improved-scorch") delete e.off;
  const on = mageAt({}, loadRotation(raw));
  run(on.world, 10_000, on.systems);
  assert.ok(launches(on.mage, SCORCH).length >= 1);
});
