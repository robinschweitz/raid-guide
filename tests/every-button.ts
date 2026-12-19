// Every playable spec presses every button of its bar, then buttons at random (its pet's too), with the selection on the boss, itself or any
// unit: the page's own input path (training/inputs.ts) on a whole scenario. A rule that is "not built" throws, so a run that ends is the
// assertion (19 Dec 2026: the specs' first real use found twelve such causes no unit test had met). Split over the test files
// training-every-button-*.test.ts, which run beside each other.

import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { raidOf, withStandIn } from "../src/engine/raid.ts";
import { clientGroundTargeting } from "../src/engine/clientInput.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { labChoices, standInChoice, startSlot, startSpecs } from "../src/training/startCharacters.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { petBarOf, petButtonStates, petFrameOf } from "../src/training/petBar.ts";

/** The share `part` of `parts` of the specs at `boss` for `seconds` of fight each, two presses a second. */
export function everyButton(boss: string, seconds: number, part: number, parts: number): void {
  const book = JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8")), lab = boss === "dummy";
  for (const [i, s] of startSpecs().entries()) if (i % parts === part) test(`${s.key} presses every button at ${boss} for ${seconds} s`, () => {
    const place = startSlot(book, lab, s.cls, s.role, s.spec);
    assert.ok(place, "a slot for the spec");
    const stand = place.replaced ? standInChoice(book, lab, s.cls, s.role, s.spec)! : undefined;
    const solo = lab ? stand ?? labChoices(book).find((c) => c.member.cls === s.cls && specKeyOf(c.member) === s.key) : undefined;
    const playbook = structuredClone(solo ? { ...book, raid: [solo.member] } : stand ? { ...book, raid: withStandIn(raidOf(book), s.cls, s.role, s.spec) } : book);
    const { world, systems } = buildScenario({ profile: "rising-gods", seed: 7, start: "pull", difficulty: "10n", playbook, controlled: place.slot, controlledClass: s.cls, controlledSpec: s.spec });
    const me = world.units.find((u) => u.ai["controlled"])!, bar = barOf(specKeyOf(me)), b = world.units[0]!;
    // The test's own draws, so that the world's streams stay its own.
    let state = 12345 + i;
    const draw = (n: number): number => { state = (state * 1103515245 + 12345) & 0x7fffffff; return (state >> 8) % n; };
    const count = bar.spells.length;
    for (let k = 0; k < seconds * 2; k++) {
      // He lives, has his resource, stands at the boss when his role does, and gets his cooldowns back every 30 s.
      if (!me.alive) me.alive = true;
      me.hp = Math.max(me.hp, Math.trunc(me.maxHp / 2)); if (me.maxPower !== undefined) me.power = me.maxPower;
      if (b.alive && (s.role === "tank" || s.role === "melee")) { me.pos = { x: b.pos.x - 3, y: b.pos.y }; me.facing = 0; }
      else me.facing = Math.atan2(b.pos.y - me.pos.y, b.pos.x - me.pos.x);
      if (k % 60 === 0) casterState(me)!.cooldowns = {};
      const alive = world.units.filter((u) => u.alive), pick = draw(4), other = alive[draw(alive.length)]!.id, random = draw(count) + 1;
      me.target = k < count || pick < 2 ? b.id : pick === 2 ? me.id : other;
      const n = k < count ? k + 1 : random;
      applyInputs(world, me, bar, [{ kind: "action", n }], []);
      if (clientGroundTargeting(me) !== null) applyInputs(world, me, bar, [{ kind: "ground", x: b.pos.x, y: b.pos.y }], []);
      const pet = petFrameOf(world, me) ? petBarOf(world, me) : null;
      if (pet) {
        petButtonStates(world, me, pet, world.time);
        if (k % 7 === 3) applyInputs(world, me, bar, [{ kind: "pet", button: pet[draw(pet.length)]! }], []);
      }
      run(world, 500, systems);
    }
    assert.ok(world.events.some((e) => (e.e === "spell" || e.e === "cast") && e.unit === me.id), "he cast something");
  });
}
