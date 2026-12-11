// S2c1 Task 12 [Fable, 24 Nov 2026]: Death Coil 49895 (rank 5) in the Blood tank's kit; its damage 47632 is cast by its script
// (spell_dk_death_coil, DK l.1385–1436) and flies (speed 24).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone, effectValue } from "../src/engine/spells/damage.ts";
import { travelTime } from "../src/engine/spells/cast.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { unitRng } from "../src/engine/rng.ts";
import { loadRotation, evaluate } from "../src/engine/rotation.ts";
import { KITS } from "../src/engine/character/specs.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const DEATH_COIL = 49895, DEATH_COIL_DAMAGE = 47632;

test("Death Coil is in the Blood tank's kit; 49895 is positive (DUMMY at TARGET_UNIT_TARGET_ANY), 47632 negative", () => {
  assert.ok(KITS["deathknight:tank"]!.includes(DEATH_COIL));
  assert.equal(isPositiveSpell(spellInfo(DEATH_COIL)), true);
  assert.equal(isPositiveSpell(spellInfo(DEATH_COIL_DAMAGE)), false);
});

test("through the runner: 40 runic power, the SPELL_GO of 49895 and 47632, then 47632's damage at its travel time (DK l.1394–1412)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([DEATH_COIL]), { seed, enable: true, distance: 20 });
    dk.power = 1000;
    run(world, 3000, systems);
    if (eventsOf(world.events, "miss").length) continue;
    const hit = eventsOf(world.events, "damage").find((e) => e.spell === DEATH_COIL_DAMAGE)!;
    if (hit.crit || hit.resisted) continue;
    assert.equal(dk.power, 600, "Death Coil's 400 (40 runic power)");
    const gos = eventsOf(world.events, "spell").filter((e) => e.unit === dk.id).map((e) => e.spell);
    assert.deepEqual(gos, [DEATH_COIL, DEATH_COIL_DAMAGE]);
    // The runner's exact ms (the events carry the step's time): launched with 49895, landed after its travel time.
    const flight = casterState(dk)!.log.find((l) => l.spell === DEATH_COIL_DAMAGE)!;
    assert.equal(flight.launched, casterState(dk)!.log.find((l) => l.spell === DEATH_COIL)!.landed);
    assert.equal(flight.landed - flight.launched, travelTime(dk, dummy, spellInfo(DEATH_COIL_DAMAGE)));
    // GetEffectValue of 49895's effect 0 becomes 47632's base point 0 (CastCustomSpell, l.1409), then 47632's done steps.
    const value = effectValue(dk, spellInfo(DEATH_COIL), spellInfo(DEATH_COIL).effects[0]!, unitRng(world, dk));
    const base = effectValue(dk, spellInfo(DEATH_COIL_DAMAGE), spellInfo(DEATH_COIL_DAMAGE).effects[0]!, unitRng(world, dk), undefined, value);
    assert.equal(hit.amount, damageDone(world, dk, dummy, spellInfo(DEATH_COIL_DAMAGE), 0, base, "direct"));
    assert.equal(eventsOf(world.events, "damage").filter((e) => e.spell === DEATH_COIL).length, 0, "49895 deals nothing itself");
    return;
  }
  assert.fail("40 seeds without a plain hit");
});

test("its hit is rolled at an enemy although it is positive (SpellHitResult O l.3760–3766); 47632 always hits (SPELL_ATTR3_ALWAYS_HIT)", () => {
  let missed = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_COIL]), { seed, enable: true, distance: 20 });
    dk.power = 1000;
    run(world, 1500, systems);
    const misses = eventsOf(world.events, "miss");
    assert.ok(misses.every((e) => e.spell === DEATH_COIL));
    if (misses.length) { missed++; assert.equal(eventsOf(world.events, "spell").some((e) => e.spell === DEATH_COIL_DAMAGE), false); }
  }
  assert.ok(missed > 0 && missed < 40, `${missed} misses of 200`);
});

test("blood-dk.json: Death Coil only at full runic power without Rune Strike's window (Wowhead, Mabrito)", () => {
  const raw = JSON.parse(readFileSync("tests/golden/server/rotations/blood-dk.json", "utf8"));
  const entry = loadRotation(raw).entries.find((e) => e.id === "death-coil")!;
  assert.equal(entry.spell, DEATH_COIL);
  const view = (rp: number, buffs: number[]) => ({ runicPower: rp, maxRunicPower: 1000, buffs: buffs.map((spell) => ({ spell, remains: 5000, stacks: 1 })) }) as unknown as CasterView;
  const holds = (v: CasterView) => entry.when.every((c) => evaluate(v, c).holds);
  assert.equal(holds(view(1000, [])), true);
  assert.equal(holds(view(990, [])), false, "below full");
  assert.equal(holds(view(1000, [56817])), false, "Rune Strike's window is up");
});
