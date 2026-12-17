// 18 Dec 2026, the Unholy Death Knight's Unholy Blight 49194 and Wandering Plague 49655 (spells/scripts/deathknightUnholy.ts): the Unholy
// premade (Draenei, deathknight:melee:unholy) 3 yd before the Heroic Training Dummy, a second dummy 2 yd beside it, casts Icy Touch and two
// Death Coils (Plague Strike would meet Rage of Rivendare's class script 7293, not built). The sheet keeps only these two of the premade's
// proc and script auras (the others are not this test's).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procConditionsOf, procOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { castSequence } from "./dk-helpers.ts";

const ICY_TOUCH = 49909, DEATH_COIL = 49895, DEATH_COIL_DAMAGE = 47632, UNHOLY_BLIGHT = 49194, WANDERING_PLAGUE = 49655;
const BLIGHT_DOT = 50536, PLAGUE_DAMAGE = 50526, KEY = "deathknight:melee:unholy";

test("Unholy Blight puts 50536 on Death Coil's target; Wandering Plague's 50526 hits both dummies, at most once a second", () => {
  const kits = KITS as Record<string, readonly number[]>;
  const kit = kits[KEY]!;
  kits[KEY] = [ICY_TOUCH, DEATH_COIL];
  try {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const full = sheetOf({ cls: "deathknight", role: "melee", spec: "unholy", race: 11, icc: false, enhancements: false });
    assert.ok(full.auras.includes(UNHOLY_BLIGHT) && full.auras.includes(WANDERING_PLAGUE), "the premade has both talents");
    const sheet = { ...full, auras: full.auras.filter((id) => id === UNHOLY_BLIGHT || id === WANDERING_PLAGUE || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
    const dk = addUnit(world, { kind: "player", name: "Unholy", cls: "deathknight", role: "melee", spec: "unholy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
    const dummy = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    const other = dummyModule.spawn(world, { x: 3, y: 2 }, Math.PI);
    world.combatStart = 0;
    dummy.ai["engaged"] = true;
    dummy.ai["combatTimers"] = { [dk.id]: 5000 };
    enableCaster(dk);
    dk.target = dummy.id;
    dk.power = dk.maxPower!;
    run(world, 30_000, [spellRunner(castSequence([ICY_TOUCH, DEATH_COIL, DEATH_COIL])), expireAuras]);

    const coils = world.events.filter((e) => e.e === "damage" && e.source === dk.id && e.spell === DEATH_COIL_DAMAGE);
    assert.ok(coils.length >= 1, "Death Coil hits");
    const blight = world.events.filter((e) => e.e === "damage" && e.source === dk.id && e.unit === dummy.id && e.spell === BLIGHT_DOT);
    assert.ok(blight.length >= 5 && blight.every((e) => e.e === "damage" && e.amount > 0), `50536 ticks at the dummy: ${blight.length}`);

    const plague = world.events.flatMap((e) => (e.e === "damage" && e.source === dk.id && e.spell === PLAGUE_DAMAGE ? [e] : []));
    assert.ok(plague.some((e) => e.unit === dummy.id) && plague.some((e) => e.unit === other.id), "50526 hits both dummies");
    const times = [...new Set(plague.map((e) => e.t))].sort((a, b) => a - b);
    assert.ok(times.every((t, i) => i === 0 || t - times[i - 1]! >= 1000), `the 1 s cooldown: ${times.join(",")}`);
  } finally {
    kits[KEY] = kit;
  }
});
