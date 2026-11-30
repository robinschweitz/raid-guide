// S3c1 Task 10: tools/golden.ts's first difference with ignored fields, and whose it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstDiffOf, ownedBy } from "../tools/golden.ts";

const a = [JSON.stringify({ t: 0, e: "heal", source: 1, unit: 1, spell: 49924, amount: 10 }), JSON.stringify({ t: 50, e: "decision", unit: 4, at: 50 })];
const b = [JSON.stringify({ t: 0, e: "heal", source: 1, unit: 1, spell: 49924, amount: 10, overheal: 5 }), JSON.stringify({ t: 50, e: "decision", unit: 4, at: 50 })];

test("an ignored field makes the lines equal; without it they differ at 0", () => {
  assert.equal(firstDiffOf(a, b), 0);
  assert.equal(firstDiffOf(a, b, ["overheal"]), null);
});

test("a run longer on one side differs at the end of the shorter", () => {
  assert.equal(firstDiffOf(a, [...b, b[1]!], ["overheal"]), 2);
});

test("ownedBy: the event's unit or source", () => {
  assert.equal(ownedBy(b[1]!, 4), true);
  assert.equal(ownedBy(b[0]!, 4), false);
  assert.equal(ownedBy(b[0]!, 1), true);
  assert.equal(ownedBy(undefined, 4), false);
  assert.equal(ownedBy("(none)", 4), false);
});
