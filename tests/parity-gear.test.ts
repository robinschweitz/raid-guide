import { test } from "node:test";
import assert from "node:assert/strict";
import { gearSlots, missingGear } from "../tools/parity-gear.ts";

test("the priest wears 16 items, the wand in slot 18 last (Gear.ts GEAR and JEWELRY)", () => {
  const slots = gearSlots("priest:healer");
  assert.equal(slots.length, 16);
  assert.deepEqual(slots.at(-1), { slot: 18, item: 50033 });
});
test("a slot without its item is missing, by slot and item; an extra item is not", () => {
  const want = gearSlots("priest:healer");
  const worn = new Map(want.filter((s) => s.slot !== 18).map((s) => [s.slot, s.item]));
  assert.deepEqual(missingGear(want, worn), [{ slot: 18, item: 50033, worn: null }]);
  worn.set(18, 50033); worn.set(19, 5976);
  assert.deepEqual(missingGear(want, worn), []);
});
test("a wrong item in a slot is missing, naming what is worn", () => {
  const want = gearSlots("priest:healer");
  const worn = new Map(want.map((s) => [s.slot, s.item]));
  worn.set(16, 1);
  assert.deepEqual(missingGear(want, worn), [{ slot: 16, item: want.find((s) => s.slot === 16)!.item, worn: 1 }]);
});
