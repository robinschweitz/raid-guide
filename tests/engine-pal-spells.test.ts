import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { canCast } from "../src/engine/spells/runner.ts";
import { checkTargetCreatureType } from "../src/engine/spells/cast.ts";
import { takenCritOverride } from "../src/engine/spells/melee.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { marrowgar } from "../src/engine/bosses/marrowgar/index.ts";

const CONSECRATION = 48819, AVENGERS_SHIELD = 48827, EXORCISM = 48801, HOLY_WRATH = 48817, HAMMER_OF_WRATH = 48806;

test("the kit holds the five spells", () => {
  for (const id of [CONSECRATION, AVENGERS_SHIELD, EXORCISM, HOLY_WRATH, HAMMER_OF_WRATH]) assert.ok(KITS["paladin:tank"]!.includes(id), `${id}`);
});

test("Consecration: a persistent area at the paladin's feet, one tick a second on the dummy, 8 ticks", () => {
  const { world, dummy, systems } = palLab(castSequence([CONSECRATION]), { seed: 2, enable: true, keep: [] });
  run(world, 9_500, systems);
  const ticks = eventsOf(world.events, "damage").filter((e) => e.unit === dummy.id && e.spell === CONSECRATION);
  assert.deepEqual(ticks.map((e) => e.t), [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000]);
  // Each tick rolls its own hit and a miss logs nothing (SAE l.6318–6321): seed 1 misses the one at 3 s.
  const one = palLab(castSequence([CONSECRATION]), { seed: 1, enable: true, keep: [] });
  run(one.world, 9_500, one.systems);
  assert.deepEqual(eventsOf(one.world.events, "damage").filter((e) => e.spell === CONSECRATION).map((e) => e.t), [1000, 2000, 4000, 5000, 6000, 7000, 8000]);
});

test("Avenger's Shield: a bouncing ranged chain missile, its target and the chain's others", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([AVENGERS_SHIELD]), { seed, enable: true, keep: [] });
    const other = secondDummy(world, { x: 6, y: 0 });
    run(world, 2000, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === AVENGERS_SHIELD);
    if (hits.length < 2) continue;
    assert.deepEqual(hits.map((e) => e.unit).sort(), [dummy.id, other.id].sort());
    return;
  }
  assert.fail("no chained shield in 40 seeds");
});

test("Exorcism: 100 % crit at undead or demons (U l.9088–9093), none of it at the mechanical dummy", () => {
  const { world, dummy } = palLab();
  assert.equal(takenCritOverride(world, dummy, spellInfo(EXORCISM)), null);
  const icc = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  icc.boss = "marrowgar";
  const boss = marrowgar.spawn(icc, { x: 10, y: 0 }, Math.PI); // creature_template 36612: type 6, undead
  assert.equal(takenCritOverride(icc, boss, spellInfo(EXORCISM)), 100);
  assert.equal(takenCritOverride(icc, boss, spellInfo(CONSECRATION)), null);
});

test("Holy Wrath: only demons and undead (TargetCreatureType 36, SI l.1906–1919): not the mechanical dummy", () => {
  const { world, dummy } = palLab();
  assert.equal(checkTargetCreatureType(world, spellInfo(HOLY_WRATH), dummy), false);
  assert.equal(checkTargetCreatureType(world, spellInfo(CONSECRATION), dummy), true);
});

test("Hammer of Wrath: refused above 20 % health (TargetAuraState HEALTHLESS_20_PERCENT), castable at or below", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [] });
  dummy.hp = Math.trunc(dummy.maxHp * 0.5);
  assert.equal(canCast(world, pal, { spell: HAMMER_OF_WRATH, target: dummy.id }, 0), "aura");
  dummy.hp = Math.trunc(dummy.maxHp * 0.2) - 1; // HealthBelowPct(20) is strict (Unit.h l.1130)
  assert.equal(canCast(world, pal, { spell: HAMMER_OF_WRATH, target: dummy.id }, 0), null);
});

test("Exorcism (a 1.5 s cast), Holy Wrath (no target among the mechanical dummies) and Hammer of Wrath at 19 % run through the runner", () => {
  const { world, dummy, systems } = palLab(castSequence([EXORCISM, HOLY_WRATH, HAMMER_OF_WRATH]), { seed: 2, enable: true, keep: [] });
  dummy.hp = Math.trunc(dummy.maxHp * 0.19);
  run(world, 6_000, systems);
  const spells = eventsOf(world.events, "spell").map((e) => e.spell);
  for (const id of [EXORCISM, HOLY_WRATH, HAMMER_OF_WRATH]) assert.ok(spells.includes(id), `${id} cast`);
  assert.equal(eventsOf(world.events, "spell").find((e) => e.spell === EXORCISM)!.t, 1500);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === HOLY_WRATH));
});
