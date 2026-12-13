// S7a1 Task 2 [Fable, 6 Dec 2026, Q1]: one absorb function (absorb.ts absorbDamage) for runner and model victims, in CalcAbsorbResist's
// order: the model's taken step (combat.ts takenModifier), then SCHOOL_ABSORB (U l.2414–2490), then the SPLIT_DAMAGE_PCT part (U l.2620–2690).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { dealDamage, holdsAbsorb, takenModifier } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";

const SS_ABSORB = 58597, DIVINE_SACRIFICE = 64205;

/** engine-divine-sacrifice-models.test.ts's lab: the dummy, Durgur (a runner), Teresa (a model rogue), the rule at the pull or none. */
function lab(rule: Partial<Mechanic> | null = null) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  playbook.raid = [...(playbook.raid ?? []), { name: "Teresa", cls: "rogue", role: "melee" }];
  if (rule) playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id), ...rule }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook });
  const unit = (name: string) => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, durgur: unit("Durgur"), teresa: unit("Teresa"), dummy: inWorld(world).find((u) => u.kind === "boss")! };
}

/** Durgur's Sacred Shield absorb on the model, as his runner applies it (58597 with his DoEffectCalcAmount). */
function shieldOn(l: ReturnType<typeof lab>) {
  const aura = applyAura(l.world, l.durgur, l.teresa, spellInfo(SS_ABSORB), l.world.time, unitRng(l.world, l.durgur));
  assert.ok(aura.amounts![0]! > 0, `58597's amount ${aura.amounts![0]}`);
  return aura;
}

test("a model holding a runner's absorb: holdsAbsorb, the hit after its taken step loses the absorb, the event names it", () => {
  const l = lab();
  assert.equal(holdsAbsorb(l.teresa), false);
  const aura = shieldOn(l);
  assert.equal(holdsAbsorb(l.teresa), true);
  const amount = aura.amounts![0]!, landed = Math.round(1000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length, hp = l.teresa.hp;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1000);
  const hit = eventsOf(l.world.events.slice(from), "damage").find((e) => e.unit === l.teresa.id)!;
  const absorbed = Math.min(amount, landed);
  assert.equal(hit.absorbed, absorbed);
  assert.equal(hit.amount, landed - absorbed);
  assert.equal(l.teresa.hp, hp - (landed - absorbed));
});

test("the model's absorb counts down and goes by AURA_REMOVE_BY_ENEMY_SPELL at 0 (U l.2474–2482)", () => {
  const l = lab();
  const aura = shieldOn(l);
  const amount = aura.amounts![0]!;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1);
  assert.equal(aura.amounts![0], amount - Math.min(amount, Math.round(1 * takenModifier(l.teresa, 1))));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 100_000);
  assert.ok(!l.teresa.auras.includes(aura), "the shield is gone");
  assert.ok(eventsOf(l.world.events.slice(from), "aura").some((e) => e.spell === SS_ABSORB && !e.on));
});

test("the order: taken step, then the absorb, then Divine Sacrifice's split of what is left (U l.2414–2690)", () => {
  const l = lab({});
  for (let t = 0; t < 400 && !l.teresa.auras.some((a) => a.spell === DIVINE_SACRIFICE); t++) run(l.world, 50, l.systems);
  assert.ok(l.teresa.auras.some((a) => a.spell === DIVINE_SACRIFICE), "Durgur's 64205 on Teresa");
  const aura = shieldOn(l);
  const amount = aura.amounts![0]!;
  const landed = Math.round(20_000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 20_000);
  const ev = eventsOf(l.world.events.slice(from), "damage");
  const onHer = ev.find((e) => e.unit === l.teresa.id)!, onHim = ev.find((e) => e.unit === l.durgur.id && e.spell === DIVINE_SACRIFICE)!;
  const left = landed - Math.min(amount, landed);
  // 30 % of what the absorb left goes to Durgur (spell_pal_divine_sacrifice's caps aside); the rest lands on her.
  assert.ok(onHim, "the split follows the absorb");
  assert.ok(!l.teresa.auras.includes(aura), "the absorb went first, in full");
  assert.equal(onHer.amount + (onHer.absorbed ?? 0), landed);
  assert.ok(onHer.amount <= left);
  assert.ok((onHer.absorbed ?? 0) > amount, "the split counts as absorbed on top of the shield");
});

test("a model without a runner absorb or split takes exactly the old path (no absorb call)", () => {
  const l = lab();
  const landed = Math.round(1000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1000);
  const hit = eventsOf(l.world.events.slice(from), "damage").find((e) => e.unit === l.teresa.id)!;
  assert.equal(hit.amount, landed);
  assert.equal(hit.absorbed, undefined);
});
