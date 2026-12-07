// S8a2 Task 14: Disengage (HUN l.983–1000, SE l.5311–5335, U l.15181–15201), Feign Death (SAE l.2957–3053), Deterrence (MOD_PARRY_PERCENT,
// DEFLECT_SPELLS, MOD_PACIFY: S l.7220–7225).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addThreat } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { movement } from "../src/engine/movement.ts";
import { heldOf } from "./priest-helpers.ts";

const DISENGAGE = 781, FEIGN = 5384, DETERRENCE = 19263, AUTO_SHOT = 75, ARCANE_SHOT = 49045;
/** The cast's launch (the runner's log: the "spell" event is written at the world's step). */
const castAt = (l: ReturnType<typeof hunterLab>, spell: number) => casterState(l.hunter)!.log.find((x) => x.spell === spell)?.launched;

test("Disengage: refused out of combat (SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW)", () => {
  const l = hunterLab(() => null, { enable: true });
  l.world.combatStart = null;
  assert.equal(canCast(l.world, l.hunter, { spell: DISENGAGE, target: l.hunter.id }, 0), "aura");
});

test("Disengage: in combat 15.55 yd back in 0.78 s, facing kept", () => {
  const l = hunterLab(castSequence([DISENGAGE]), { enable: true });
  run(l.world, 2000, [...l.systems, movement]);
  // speedXY 200 / 10 = 20, speedZ 75 / 10 = 7.5: 20 × 2 × 7.5 / 19.2911 = 15.551 yd; facing 0 (at the dummy), so back is −x.
  assert.ok(Math.abs(l.hunter.pos.x - -15.551) < 0.01, `x ${l.hunter.pos.x}`);
  assert.equal(l.hunter.facing, 0);
  assert.equal(casterState(l.hunter)!.cooldowns[DISENGAGE], castAt(l, DISENGAGE)! + 25000);
});

test("Feign Death: off the dummy's threat list (no encounter: CombatStop), Auto Shot stopped", () => {
  // Feign Death after the first Auto Shot landed (at 600): a shot still in flight would put him back on the list at its hit.
  const shots = castSequence([AUTO_SHOT]), feign = castSequence([FEIGN]);
  const l = hunterLab((w, u, at) => (at < 700 ? shots(w, u, at) : feign(w, u, at)), { enable: true });
  addThreat(l.dummy, l.hunter, 5000);
  run(l.world, 1000, l.systems);
  assert.ok(castAt(l, FEIGN)! >= 700 && castAt(l, FEIGN)! < 1000);
  assert.ok(heldOf(l.hunter, FEIGN, l.hunter));
  assert.equal(l.dummy.threat[l.hunter.id], undefined);
  assert.equal(casterState(l.hunter)!.autoRepeat, null);
});

test("Feign Death: the next cast takes it (AURA_INTERRUPT_FLAG_CAST)", () => {
  const l = hunterLab(castSequence([FEIGN, ARCANE_SHOT]), { enable: true });
  run(l.world, 1600, l.systems);
  assert.ok(castAt(l, ARCANE_SHOT) !== undefined);
  assert.equal(heldOf(l.hunter, FEIGN, l.hunter), undefined);
});

test("Deterrence: parry 100 on the sheet; shots of PreventionType PACIFY refused while held", () => {
  const l = hunterLab(castSequence([DETERRENCE]), { enable: true });
  run(l.world, 100, l.systems);
  assert.ok(heldOf(l.hunter, DETERRENCE, l.hunter));
  assert.ok(l.hunter.sheet!.realParry >= 100, `parry ${l.hunter.sheet!.realParry}`);
  assert.equal(canCast(l.world, l.hunter, { spell: ARCANE_SHOT, target: l.dummy.id }, 1600), "aura");
  assert.equal(casterState(l.hunter)!.cooldowns[DETERRENCE], castAt(l, DETERRENCE)! + 90000);
  run(l.world, 5000, l.systems);
  assert.equal(heldOf(l.hunter, DETERRENCE, l.hunter), undefined);
  assert.equal(canCast(l.world, l.hunter, { spell: ARCANE_SHOT, target: l.dummy.id }, l.world.time), null);
});
