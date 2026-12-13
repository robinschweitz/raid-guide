// The Blood Death Knight's lab for the S2 tests: the premade's sheet (Human, Quel'Delar) 3 yd in front of the Heroic
// Training Dummy (the dummy module's own spawn: level 83, a world boss, armour 10 643; bosses/dummy/index.ts), facing it,
// in combat from 0, with the runner and expireAuras.

import type { Unit, World } from "../src/engine/types.ts";
import type { Vec } from "../src/engine/geometry.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { canCast, enableCaster, spellRunner, type Decider, type Intent } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

/**
 * The premade's full sheet (S2a2 built its procs and scripts). `keep` is the S2a2 tasks' old filter: when given, the sheet's
 * auras with a proc entry or a script leave the candidate list (sheet.auras) unless it names them, while their modifiers stay
 * (auraEffects); a test that must not meet a premade proc (Icy Talons' haste, Blade Barrier's buff) passes it.
 */
export function dkSheet(keep?: readonly number[]): Sheet {
  const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0)) };
}

export function dkLab(decide: Decider = () => null, opts: { seed?: number; distance?: number; enable?: boolean; keep?: readonly number[] } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = dkSheet(opts.keep);
  const dk = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  // In combat with the dummy from 0 (npc_training_dummy::JustEnteredCombat, npcs_special.cpp l.314–317: Valdris's 5 s timer),
  // without the engage's threat (bosses/dummy engage), as the lab tests had it before S2c1 Task 3. Its combat ends only where a
  // test runs the module's system (dummy.systems.ai).
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [dk.id]: 5000 };
  // Tasks 5 and 6 need no caster state; Task 7 on enables the runner (its kit check then runs).
  if (opts.enable) enableCaster(dk);
  dk.target = dummy.id;
  return { world, dk, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** Another Heroic Training Dummy at `at`, facing the DK (the dummy module's own spawn). */
export const secondDummy = (world: World, at: Vec): Unit => dummyModule.spawn(world, at, Math.PI);

/**
 * A decider that casts the given spells in order, at the caster's target unless an intent names its own: the next one as soon
 * as castable.ts says it may begin (it waits otherwise, for its runes or its cooldown), null once they are all cast.
 */
export function castSequence(spells: readonly (number | Intent)[]): Decider {
  let next = 0;
  return (w, u, at) => {
    if (next >= spells.length) return null;
    const s = spells[next]!;
    const intent = typeof s === "number" ? { spell: s, target: u.target! } : s;
    if (canCast(w, u, intent, at) !== null) return null;
    next++;
    return intent;
  };
}
