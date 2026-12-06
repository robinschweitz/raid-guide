// S7a2 Task 3: Pain Suppression 33206: −40 % damage taken and +65 % dispel resistance on the friend for 8 s; cooldown 144 s (Aspiration).
// Its linked 44416 (SAU l.1365–1378 AddAura) creates no aura (Unit::AddAura U l.14824–14858; SA l.242–267, l.278–280) [Question 1].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PS = 33206, LINKED = 44416;

function suppressed(target: "tank" | "model", before?: (l: ReturnType<typeof priestLab>) => void) {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  before?.(l);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PS, target: l[target].id }])));
  run(l.world, 100, l.systems);
  return l;
}
const taken = (l: ReturnType<typeof priestLab>, unit: { id: number }, from: number) =>
  eventsOf(l.world.events.slice(from), "damage").filter((e) => e.unit === unit.id).reduce((a, e) => a + e.amount, 0);

test("on Valdris (a runner): the aura for 8 s, a module hit takes 40 % less; the cooldown 144 s", () => {
  const l = suppressed("tank");
  const aura = heldOf(l.tank, PS, l.priest)!;
  assert.equal(aura.until! - aura.since!, 8000);
  assert.equal(casterState(l.priest)!.cooldowns[PS], aura.since! + 144_000);
  // The same hit during the aura and after it (the same armour).
  const a = l.world.events.length; dealDamage(l.world, l.dummy, l.tank, 0, 10_000); const during = taken(l, l.tank, a);
  l.tank.hp = l.tank.maxHp;
  run(l.world, 8100, l.systems);
  assert.equal(heldOf(l.tank, PS), undefined);
  const b = l.world.events.length; dealDamage(l.world, l.dummy, l.tank, 0, 10_000); const after = taken(l, l.tank, b);
  assert.ok(Math.abs(during / after - 0.6) < 0.01, `${during} / ${after}`);
});

test("on Teresa (a model): takenModifier reads it (MODEL_TAKEN_AURAS)", () => {
  const l = suppressed("model");
  assert.ok(heldOf(l.model, PS, l.priest));
  const a = l.world.events.length; dealDamage(l.world, l.dummy, l.model, 0, 10_000);
  assert.equal(taken(l, l.model, a), Math.round(10_000 * 0.6 * l.model.sheet!.physicalTaken));
});

test("44416 makes no aura and moves no threat (AzerothCore as written) [Question 1]", () => {
  let threat = 0;
  const l = suppressed("tank", (x) => { threat = x.dummy.threat[x.tank.id] ?? 0; });
  assert.ok(heldOf(l.tank, PS, l.priest));
  assert.equal(heldOf(l.tank, LINKED), undefined);
  assert.equal(l.dummy.threat[l.tank.id] ?? 0, threat, "Valdris's threat on the dummy is unchanged by the cast");
});
