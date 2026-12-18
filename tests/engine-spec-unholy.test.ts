// The Unholy Death Knight (18 Dec 2026, specs.ts SPECS["deathknight:melee:unholy"], mod-playerbots' PremadeSpecName.6.2 "unholy pve"): a smoke
// run (the owner: fewer tests): the kit on the bar, every rotation name a kit spell, and its bot on the training dummy
// (server/rotations/unholy-dk.json) without an error, its strikes cast, real damage.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { KITS, ROTATION_SPELLS, specKeyOf } from "../src/engine/character/specs.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";

const KEY = "deathknight:melee:unholy";
const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, SCOURGE_STRIKE = 55271, SCOURGE_SHADOW = 70890, BLOOD_STRIKE = 49930, DEATH_COIL = 49895;
const GARGOYLE = 49206;

test("the kit is on the bar and every rotation name is a kit spell", () => {
  const bar = barOf(KEY);
  for (const id of KITS[KEY]!) assert.ok(bar.spells.includes(id), `${id} on the bar`);
  for (const [name, id] of Object.entries(ROTATION_SPELLS[KEY]!)) if (!["frostFever", "bloodPlague", "desolation"].includes(name)) assert.ok(KITS[KEY]!.includes(id), `${name} ${id} in the kit`);
  assert.ok(ROTATIONS[KEY], "the rotation is registered");
});

test("the bot on the dummy: no error, its strikes, Scourge Strike's shadow part, the Gargoyle, real damage", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = DEFAULT_RAID.map((m) => (m.cls === "deathknight" && m.role === "melee" ? { ...m, spec: "unholy" } : m));
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, difficulty: "10n", start: "pull", playbook });
  const dk = world.units.find((u) => u.kind === "player" && specKeyOf(u) === KEY)!;
  assert.ok(dk, "the Unholy Death Knight in the raid");
  run(world, 120_000, systems);
  const casts = (spell: number) => world.events.filter((e) => e.e === "spell" && e.unit === dk.id && e.spell === spell).length;
  for (const id of [ICY_TOUCH, PLAGUE_STRIKE, SCOURGE_STRIKE, BLOOD_STRIKE, DEATH_COIL, GARGOYLE]) assert.ok(casts(id) > 0, `${id} cast: ${casts(id)}`);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === dk.id && e.spell === SCOURGE_SHADOW && e.amount > 0), "70890 hits");
  const damage = world.events.filter((e) => e.e === "damage" && e.source === dk.id).reduce((a, e) => a + (e.e === "damage" ? e.amount : 0), 0);
  console.log(`unholy dps ${Math.round(damage / 120)}`);
  assert.ok(damage / 120 > 2000, `damage per second ${Math.round(damage / 120)}`);
});
