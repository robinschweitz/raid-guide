// 22 Dec 2026: Hurricane 48467 (Spell.dbc: a 10 s channel; its dynamic object holds MOD_DECREASE_SPEED and MOD_MELEE_HASTE −20 on each enemy
// in it, area.ts: an area without an effect of its own; its damage the channel's PERIODIC_TRIGGER_SPELL 48466 at the channel's destination),
// mod-playerbots' "hurricane channel check" (DruidTriggers.cpp l.108–131), and the area entries of the bot rotations of that day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { castSpeedOf } from "../src/engine/spells/damage.ts";
import { creatureAttackTime } from "../src/engine/creature.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { attackersWithin } from "../src/engine/spells/view.ts";
import { decide, loadRotation } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { barOf } from "../src/training/actionBar.ts";
import { castSequence } from "./dk-helpers.ts";

const HURRICANE = 48467, TICK = 48466;

function lab() {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = sheetOf({ cls: "druid", role: "ranged", race: 4, icc: false, enhancements: false });
  const druid = addUnit(world, { kind: "player", name: "Druid", cls: "druid", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummies = [25, 28, 31, 45].map((x, i) => addUnit(world, { kind: "boss", name: `Dummy ${i}`, level: 83, pos: { x, y: 0 }, maxHp: 50_000_000, combatReach: 1.5 }));
  world.combatStart = 0;
  enableCaster(druid);
  druid.target = dummies[0]!.id;
  return { world, druid, dummies, systems: [spellRunner(castSequence([HURRICANE])), expireAuras] };
}

test("Hurricane: ten ticks on every enemy in the area at the cast speed, none beyond it", () => {
  const { world, druid, dummies, systems } = lab();
  run(world, 50, systems);
  const casting = casterState(druid)!.casting!;
  assert.equal(casting.channel, "casting");
  assert.equal(casting.ends - casting.started, Math.trunc(Math.fround(10_000 * castSpeedOf(druid))));
  run(world, 11_000, systems);
  const of = (id: number) => [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === TICK && e.unit === id).length;
  for (const d of dummies.slice(0, 3)) assert.equal(of(d.id), 10, d.name);
  assert.equal(of(dummies[3]!.id), 0);
});

test("Hurricane slows the swings of the enemies in it by its MOD_MELEE_HASTE −20 while its area stands", () => {
  const { world, dummies, systems } = lab();
  run(world, 1000, systems);
  const d = dummies[0]!;
  assert.ok(d.auras.some((a) => a.spell === HURRICANE && a.dynamic), "the area's application");
  // 2000 × 1.2 = 2400 in the field; GetAttackTime is uint32 of 2400 / 1.2 in float, 1999, and the swing 1999 × 1.2 (creatureAttackTime).
  assert.deepEqual([creatureAttackTime(d, 2000).attackTime, creatureAttackTime(d, 2000).swing], [1999, 2398]);
  run(world, 11_000, systems);
  assert.ok(!d.auras.some((a) => a.spell === HURRICANE));
  assert.equal(creatureAttackTime(d, 2000).swing, 2000);
});

test("the attackers around a point: alive, with a threat list, to their edge", () => {
  const { world, druid, dummies } = lab();
  assert.equal(attackersWithin(world, { x: 25, y: 0 }, 8), 0, "no threat list yet");
  for (const d of dummies) d.threat[druid.id] = 1;
  assert.equal(attackersWithin(world, { x: 25, y: 0 }, 8), 3);
  assert.equal(attackersWithin(world, { x: 25, y: 0 }, 4), 2);
});

test("Hurricane and Blizzard are on the Balance Druid's and the Fire Mage's bars", () => {
  assert.ok(barOf("druid:ranged").spells.includes(HURRICANE));
  assert.ok(barOf("mage:ranged").spells.includes(42940));
});

test("the area entries of 22 Dec 2026, at mod-playerbots' thresholds", () => {
  const entries = (file: string) => loadRotation(JSON.parse(readFileSync(`server/rotations/${file}.json`, "utf8"))).entries;
  for (const [file, id, n] of [["balance-druid", "hurricane-aoe", 3], ["fire-mage", "blizzard-aoe", 3], ["elemental-shaman", "chain-lightning-aoe", 2],
    ["combat-rogue", "fan-of-knives-aoe", 3], ["fury-warrior", "cleave-aoe", 2], ["frost-dk", "howling-blast-aoe", 3]] as const) {
    assert.deepEqual(entries(file).find((e) => e.id === id)?.when.find((c) => c.kind === "enemiesNear"), { kind: "enemiesNear", spell: 0, arg: n }, `${file} ${id}`);
  }
  const mage = entries("fire-mage").map((e) => e.id), warrior = entries("fury-warrior").map((e) => e.id);
  assert.ok(mage.indexOf("flamestrike-aoe") < mage.indexOf("blizzard-aoe"), "Flamestrike first, Blizzard while it burns");
  assert.ok(warrior.indexOf("cleave-aoe") < warrior.indexOf("heroic-strike"));
});

test("Cleave waiting for the next swing is not replaced by the Heroic Strike below it (they took turns without end)", () => {
  const CLEAVE = 47520, HEROIC_STRIKE = 47450;
  const rotation = loadRotation({ spec: "warrior:melee", source: { site: "s", title: "t", url: "u", read: "2026-12-22" },
    entries: [{ id: "cleave", cast: "cleave", when: [{ enemiesNear: 2 }] }, { id: "heroic", cast: "heroicStrike" }] });
  const view = (near: number, next: number | null) => ({ at: 0, unit: 1, target: 2, attacking: 2, nextMelee: next === null ? null : { spell: next, target: 2 },
    enemiesNear: () => near, castable: { [CLEAVE]: null, [HEROIC_STRIKE]: null } }) as unknown as CasterView;
  assert.equal(decide(view(2, null), rotation).intent?.spell, CLEAVE);
  assert.equal(decide(view(2, CLEAVE), rotation).intent, null, "both pass while Cleave waits");
  assert.equal(decide(view(2, HEROIC_STRIKE), rotation).intent?.spell, CLEAVE, "a second enemy came: Cleave takes the waiting strike's place once");
  assert.equal(decide(view(1, HEROIC_STRIKE), rotation).intent, null);
});
