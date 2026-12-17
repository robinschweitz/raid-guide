// S7a2 Task 4: Power Infusion 10060: +20 % casting speed, −20 % mana cost of magic spells (aura 72, SAE l.5108–5118, damage.ts
// powerCostOf), 15 s, cooldown 96 s; off the GCD. On a model it is held and inert [Fable, 6 Dec 2026, Q2].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { castSpeedOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PI = 10060, GREATER_HEAL = 48063, HEROISM = 32182;

function infused(target: "priest" | "tank" | "model") {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  const speed = castSpeedOf(l.priest);
  const cost = powerCostOf(l.priest, spellInfo(GREATER_HEAL), { spell: GREATER_HEAL, applied: [] });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PI, target: l[target].id }])));
  run(l.world, 50, l.systems);
  return { l, speed, cost };
}

test("on herself: the aura 15 s; casting speed ÷ 1.2; Greater Heal's cost × 0.8; the cooldown 96 s; no GCD", () => {
  const { l, speed, cost } = infused("priest");
  const aura = heldOf(l.priest, PI, l.priest)!;
  assert.equal(aura.until! - aura.since!, 15000);
  assert.equal(casterState(l.priest)!.cooldowns[PI], aura.since! + 96_000);
  assert.equal(casterState(l.priest)!.gcd[spellInfo(PI).cast.gcdCategory] ?? 0, 0);
  assert.ok(Math.abs(castSpeedOf(l.priest) - speed / 1.2) < 1e-6, `${castSpeedOf(l.priest)} vs ${speed / 1.2}`);
  // CalcPowerCost (SI l.2856–2905): the cost with its mods, then × (1 + the school multiplier) truncated (damage.ts powerCostOf). Greater
  // Heal is holy (school mask 2), inside misc 126.
  assert.equal(powerCostOf(l.priest, spellInfo(GREATER_HEAL), { spell: GREATER_HEAL, applied: [] }), Math.trunc(Math.fround(cost * Math.fround(0.8))));
});

test("spell group 1122 (rule 3) with Heroism: both held, only the larger haste counts (HandleModCastingSpeed SAE l.4783–4788)", () => {
  const l = priestLab(() => null, { enable: true });
  applyAura(l.world, l.priest, l.priest, spellInfo(HEROISM), 0, unitRng(l.world, l.priest));
  const heroic = castSpeedOf(l.priest);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PI, target: l.priest.id }])));
  run(l.world, 50, l.systems);
  assert.ok(heldOf(l.priest, PI) && heldOf(l.priest, HEROISM));
  assert.equal(castSpeedOf(l.priest), heroic, "Heroism's +30 % beats Power Infusion's +20 %");
});

test("on Valdris (a runner): the aura on him", () => {
  const { l } = infused("tank");
  assert.ok(heldOf(l.tank, PI, l.priest));
});

test("on Teresa (a model): held, no error", () => {
  const { l } = infused("model");
  assert.ok(heldOf(l.model, PI, l.priest));
});

test("on a model in a fight: held and inert, its output over 10 s from 20 s unchanged (Saurfang 10N, seed 1) [Fable, 6 Dec 2026, Q2]", () => {
  const outputOf = (withPi: boolean) => {
    const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
    // The five reference rotations, so a melee member plays as a model (17 Dec 2026: the rogue's rotation made Teresa a runner).
    const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: REFERENCE_ROTATIONS });
    const model = inWorld(world).find((u) => u.kind === "player" && !casterState(u) && u.role === "melee")!;
    run(world, 20_000, systems);
    if (withPi) {
      applyAura(world, model, model, spellInfo(PI), world.time, unitRng(world, model));
      assert.ok(heldOf(model, PI));
    }
    const from = world.events.length;
    run(world, 10_000, systems);
    return JSON.stringify(world.events.slice(from).filter((e) => e.e === "damage" && (e as { source?: number }).source === model.id));
  };
  const without = outputOf(false);
  assert.ok(JSON.parse(without).length > 0, "the model deals damage");
  assert.equal(outputOf(true), without);
});
