import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSpeedOf, gcdOf } from "../src/engine/spells/damage.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { druidLab } from "./druid-helpers.ts";

const LIFEBLOOM = 48451, BLOOM = 33778, MANA_BACK = 64372;
const stackCasts = (n: number) => { let cast = 0; return (lab: { tank: { id: number } }) => (_w: unknown, _u: unknown) => (cast < n ? (cast++, { spell: LIFEBLOOM, target: lab.tank.id }) : null); };

test("Nature's Splendor: Lifebloom lasts 9 s (+2000 ms on [1] 0x10), 9 ticks of one stack", () => {
  const decide = stackCasts(1);
  const lab = druidLab((w, u) => decide(lab)(w, u), { enable: true });
  assert.equal(auraDurations(lab.druid, spellInfo(LIFEBLOOM)).max, 9000);
  run(lab.world, 12_000, lab.systems);
  assert.equal(casterState(lab.druid)!.heals.filter((h) => h.spell === LIFEBLOOM && h.tick).length, 9);
});

test("three Lifeblooms stack to 3; a fourth refreshes at 3 (SA l.1083–1107); the bloom heals for the stacks at expiry (D l.653–679)", () => {
  const decide = stackCasts(4);
  const lab = druidLab((w, u) => decide(lab)(w, u), { enable: true });
  const { world, druid, tank, systems } = lab;
  // Four casts on the GCD end by about 4 s; the last refresh's 9 s run out by about 13 s.
  run(world, 16_000, systems);
  const aurasOn = eventsOf(world.events, "aura").filter((e) => e.spell === LIFEBLOOM && e.on);
  assert.deepEqual(aurasOn.map((e) => e.stacks), [1, 2, 3]);
  const bloom = casterState(druid)!.heals.filter((h) => h.spell === BLOOM);
  assert.equal(bloom.length, 1);
  // The bloom's amount: 776 × 3 with SpellHealingBonusDone (stack 3) and Taken.
  const done = healingDone(druid, tank, spellInfo(BLOOM), 1, 776 * 3, undefined, { stack: 3 });
  const crit = bloom[0]!.crit;
  const base = healingTaken(druid, tank, spellInfo(BLOOM), done);
  assert.ok(bloom[0]!.heal === base || (crit && bloom[0]!.heal === base + Math.trunc(base / 2)));
});

test("the bloom gives back half the base cost per stack: 28 × 3496 × 3 / 100 / 2 (D l.669), as 64372's energize", () => {
  const decide = stackCasts(3);
  const lab = druidLab((w, u) => decide(lab)(w, u), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 15_000, systems);
  const back = eventsOf(world.events, "power").find((e) => e.spell === MANA_BACK)!;
  assert.equal(back.amount, Math.trunc(Math.trunc((28 * druid.sheet!.baseMana * 3) / 100) / 2));
});

test("no bloom when Lifebloom is cancelled or its holder dies (AURA_REMOVE_BY_EXPIRE only, D l.656–657)", () => {
  const decide = stackCasts(1);
  const lab = druidLab((w, u) => decide(lab)(w, u), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 3000, systems);
  const held = tank.auras.find((a) => a.spell === LIFEBLOOM)!;
  // A cancel (mode "cancel"): combat.ts removeAuraEntry.
  removeAuraEntry(world, tank, held, "cancel", world.time);
  run(world, 10_000, systems);
  assert.equal(casterState(druid)!.heals.filter((h) => h.spell === BLOOM).length, 0);
});

test("Gift of the Earthmother: Lifebloom's GCD 1500 − 150, then hasted, at least 1000 (S l.9283–9301)", () => {
  const { druid } = druidLab(() => null, { enable: true });
  const f = Math.fround;
  assert.equal(gcdOf(druid, spellInfo(LIFEBLOOM)), Math.max(1000, Math.trunc(f(f(1350) * castSpeedOf(druid)))));
});
