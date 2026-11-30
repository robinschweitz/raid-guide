// S3c1 Task 9: tools/healer-mana.ts's measure: the healer's mana against his cheapest heal's cost at each step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cheapestHeal, CHEAPEST_OF } from "../tools/healer-mana.ts";
import { druidLab } from "./druid-helpers.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { readingAuras } from "../src/engine/spells/mods.ts";

test("the cheapest heal is the lowest powerCostOf of CHEAPEST_OF at the moment", () => {
  const { druid } = druidLab(() => null, { enable: true });
  const c = cheapestHeal(druid);
  assert.equal(c.cost, readingAuras(druid, () => Math.min(...CHEAPEST_OF.map((id) => powerCostOf(druid, spellInfo(id))))));
  assert.ok(CHEAPEST_OF.includes(c.spell));
  assert.ok(c.cost > 0);
});

test("the margin is the mana less that cost; a druid at 0 mana is short", () => {
  const { druid } = druidLab(() => null, { enable: true });
  assert.equal(cheapestHeal(druid).margin, (druid.power ?? 0) - cheapestHeal(druid).cost);
  druid.power = 0;
  assert.ok(cheapestHeal(druid).margin < 0);
});
