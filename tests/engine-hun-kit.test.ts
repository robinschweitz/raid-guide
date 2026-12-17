// S8a2 Task 18 (S8a1 Task 16 before it): the kit holds S8a2's spells, the whole premade enables with its wolf (S8a2 Task 16 built the last
// of its sheet auras: LATER is gone), and a 60 s lab run over the kit deals damage from every source.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { AUTO_ATTACK } from "../src/engine/spells/melee.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const AUTO_SHOT = 75, MARK = 53338, SERPENT = 49001, KILL_COMMAND = 34026, RAPID_FIRE = 3045, CHIMERA = 53209, AIMED = 49050, MULTI = 49048,
  ARCANE = 49045, STEADY = 49052, MISDIRECTION = 34477, SILENCING = 34490, READINESS = 23989, BITE = 52474;
const SHOTS = [CHIMERA, AIMED, MULTI, ARCANE, STEADY, SILENCING];

test("the kit: S8a1's with S8a2's Kill Command, Misdirection, Silencing Shot, Volley, Disengage, Feign Death, Deterrence, Viper and Scorpid Sting, and the full bar's (17 Dec 2026) controls, Mend Pet, Cheetah, the four traps", () => {
  assert.deepEqual([...KITS["hunter:hunter"]!].sort((a, b) => a - b),
    [75, 781, 3034, 3043, 3045, 5384, 19263, 19884, 23989, 34026, 34074, 34477, 34490, 49001, 49045, 49048, 49050, 49052, 53209, 53338, 58434, 61006, 61847,
      2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809].sort((a, b) => a - b));
});

test("enableCaster's kit check passes for the whole premade with the wolf", () => {
  const l = hunterLab(() => null, { sheet: hunterSheet(), enable: true, pet: true });
  assert.ok(l.pet && casterState(l.pet));
});

/**
 * A priority over the kit's damage: Auto Shot on, Misdirection at the wolf once, Hunter's Mark and Serpent Sting kept up, then Kill Command,
 * Rapid Fire, Readiness once Rapid Fire is cooling, the shots. Volley (a channel at a spot), the defensives and the stings' Chimera branches
 * have their own tests.
 */
function kitDecider(): Decider {
  let misdirected = false;
  return (w, u, at) => {
    if (u.kind === "pet") return null;
    const state = casterState(u)!;
    const dummy = w.units[u.target!]!;
    const ok = (spell: number, target = dummy.id) => canCast(w, u, { spell, target }, at) === null;
    if (!state.autoRepeat && ok(AUTO_SHOT)) return { spell: AUTO_SHOT, target: dummy.id };
    const pet = u.pet !== undefined ? w.units[u.pet] : undefined;
    if (!misdirected && pet && ok(MISDIRECTION, pet.id)) { misdirected = true; return { spell: MISDIRECTION, target: pet.id }; }
    if (!heldOf(dummy, MARK, u) && ok(MARK)) return { spell: MARK, target: dummy.id };
    if (!heldOf(dummy, SERPENT, u) && ok(SERPENT)) return { spell: SERPENT, target: dummy.id };
    for (const spell of [KILL_COMMAND, RAPID_FIRE]) if (ok(spell, spell === RAPID_FIRE ? u.id : dummy.id)) return { spell, target: spell === RAPID_FIRE ? u.id : dummy.id };
    if ((state.cooldowns[RAPID_FIRE] ?? 0) > at + 60_000 && ok(READINESS, u.id)) return { spell: READINESS, target: u.id };
    for (const spell of SHOTS) if (ok(spell)) return { spell, target: dummy.id };
    return null;
  };
}

test("60 s of the kit with the wolf: no error; damage from Auto Shot, the shots, Bite and the wolf's white swings", () => {
  const l = hunterLab(kitDecider(), { sheet: hunterSheet(), enable: true, pet: true });
  run(l.world, 60_000, l.systems);
  const damage = eventsOf(l.world.events, "damage");
  const by = (unit: number, spell: number) => damage.filter((e) => e.source === unit && e.spell === spell && e.unit === l.dummy.id).length;
  assert.ok(by(l.hunter.id, AUTO_SHOT) > 10, `Auto Shot ${by(l.hunter.id, AUTO_SHOT)}`);
  for (const spell of [SERPENT, CHIMERA, AIMED, ARCANE, STEADY]) assert.ok(by(l.hunter.id, spell) > 0, `spell ${spell}`);
  assert.ok(by(l.pet!.id, BITE) > 0, "Bite");
  assert.ok(by(l.pet!.id, AUTO_ATTACK) > 10, `the wolf's swings ${by(l.pet!.id, AUTO_ATTACK)}`);
  assert.ok(casterState(l.hunter)!.log.some((x) => x.spell === KILL_COMMAND), "Kill Command");
});
