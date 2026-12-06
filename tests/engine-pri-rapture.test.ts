// S7a1 Task 6: Rapture (SAU l.1773–1832): a PW:S removed by AURA_REMOVE_BY_ENEMY_SPELL; the cooldown on 47537 of 12 s, held in her
// cooldowns, added by the first proc only, with the 500 ms window (GetSpellCooldownDelay <= 11500 breaks) [Fable, 6 Dec 2026, Q2;
// correction 3].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PWS = 48066, RAPTURE = 47537, RAPTURE_SELF = 47755, RAPTURE_MANA = 63654, RAPTURE_RP = 63652;
const pct = (max: number, p: number) => Math.trunc(Math.fround(Math.fround(max * p) / 100));

/** Shields on the targets (one PW:S each, a GCD apart), from 0. */
function shielded(targets: ("tank" | "model" | "priest")[]) {
  const l = priestLab(() => null, { enable: true, runnerTank: true, keep: [RAPTURE] });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence(targets.map((t) => ({ spell: PWS, target: l[t].id })))));
  run(l.world, 1500 * targets.length + 100, l.systems);
  for (const t of targets) assert.ok(heldOf(l[t], PWS, l.priest), `her PW:S on ${t}`);
  return l;
}
const powerEvents = (l: ReturnType<typeof priestLab>, from: number, spell: number) => eventsOf(l.world.events.slice(from), "power").filter((e) => e.spell === spell);

test("a broken shield: 47755 gives her 2.5 % of her max mana, 63652 gives Valdris runic power; the cooldown ends 12 s after", () => {
  const l = shielded(["tank"]);
  const from = l.world.events.length, at = l.world.time;
  dealDamage(l.world, l.dummy, l.tank, 0, 100_000);
  assert.equal(heldOf(l.tank, PWS), undefined);
  const self = powerEvents(l, from, RAPTURE_SELF);
  assert.equal(self.length, 1);
  assert.equal(self[0]!.unit, l.priest.id);
  assert.equal(self[0]!.amount, pct(l.priest.maxPower!, 2.5));
  const rp = powerEvents(l, from, RAPTURE_RP);
  assert.equal(rp.length, 1);
  assert.equal(rp[0]!.unit, l.tank.id);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], at + 12_000);
});

test("a shield on herself gives both 47755 and 63654 (2 % of her max mana)", () => {
  const l = shielded(["priest"]);
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.priest, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 1);
  const mana = powerEvents(l, from, RAPTURE_MANA);
  assert.equal(mana.length, 1);
  assert.equal(mana[0]!.amount, pct(l.priest.maxPower!, 2));
});

test("a shield that runs out after 30 s gives nothing; nor does one removed by a friend (default) or cancelled", () => {
  const l = shielded(["tank", "model"]);
  const from = l.world.events.length;
  removeAuraEntry(l.world, l.model, heldOf(l.model, PWS)!, "default");
  run(l.world, 31_000, l.systems);
  assert.equal(heldOf(l.tank, PWS), undefined, "expired");
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 0);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], undefined);
});

test("two shields broken within 500 ms both give mana; the cooldown is the first proc's + 12 s; a third 1 s later gives nothing", () => {
  const l = shielded(["tank", "model", "priest"]);
  const from = l.world.events.length, at = l.world.time;
  dealDamage(l.world, l.dummy, l.tank, 0, 100_000);
  l.world.time += 400;
  dealDamage(l.world, l.dummy, l.model, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 2);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], at + 12_000, "not added again inside the window");
  l.world.time += 1000;
  dealDamage(l.world, l.dummy, l.priest, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 2, "refused after the window");
});

test("a model holder gets nothing after the roll (no power), and her 47755 still comes", () => {
  const l = shielded(["model"]);
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.model, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 1);
  assert.equal(eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.model.id).length, 0);
});
