// S8a1 Task 6: Arcane Shot (ap 0.15 RANGED, U l.8654–8680), Multi-Shot (a ranged chain of 3, S l.2210–2212), Kill Shot (SE l.3697–3705, below
// 20 %); their cast times (SI l.2777–2792, O l.3502–3538: Multi-Shot's 500 ms hasted by the ranged haste, Arcane Shot instant).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTimeOf, damageDone } from "../src/engine/spells/damage.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab } from "./hunter-helpers.ts";

const ARCANE = 49045, MULTI = 49048, KILL = 61006;
const f = Math.fround;

test("cast times: Multi-Shot int32(500 × m_modAttackSpeedPct[RANGED_ATTACK]) = 475, Arcane Shot instant", () => {
  const l = hunterLab();
  const pct = l.hunter.sheet!.ranged!.speedPct;
  assert.equal(castTimeOf(l.hunter, spellInfo(MULTI)), Math.trunc(f(500 * pct)));
  assert.equal(castTimeOf(l.hunter, spellInfo(MULTI)), 475);
  assert.equal(castTimeOf(l.hunter, spellInfo(ARCANE)), 0);
});

test("Arcane Shot's done damage: (492 + int32(0.15 × 5576)) × 1.05 = 1394", () => {
  const l = hunterLab();
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(ARCANE), 0, 492, "direct", 1, { spell: ARCANE, applied: [] }), 1394);
});

test("Kill Shot: (k + 341) × 2 + 2341, k on 2265–2538", () => {
  const l = hunterLab();
  const at = (k: number) => weaponEffectDamage(l.world, l.hunter, l.dummy, spellInfo(KILL), { spell: KILL, applied: [] }, scripted([drawFor(2265, 2538, k)]));
  assert.equal(at(2265), 7553);
  assert.equal(at(2538), 8099);
});

test("Kill Shot needs the target at or below 20 % health", () => {
  const l = hunterLab(() => null, { enable: true });
  assert.notEqual(canCast(l.world, l.hunter, { spell: KILL, target: l.dummy.id }, 0), null);
  l.dummy.hp = Math.trunc(l.dummy.maxHp / 5);
  assert.equal(canCast(l.world, l.hunter, { spell: KILL, target: l.dummy.id }, 0), null);
});

test("Multi-Shot hits the target and a second dummy within 7.5 yd of it", () => {
  const l = hunterLab(castSequence([MULTI]), { enable: true });
  const other = secondDummy(l.world, { x: 30, y: 0 });
  const from = l.world.events.length;
  run(l.world, 1500, l.systems);
  const hit = eventsOf(l.world.events.slice(from), "damage").filter((e) => e.spell === MULTI).map((e) => e.unit).sort();
  assert.deepEqual(hit, [l.dummy.id, other.id].sort());
});
