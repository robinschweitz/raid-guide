import { test } from "node:test";
import assert from "node:assert/strict";
import { degrees, halfMissing, round1, secondMarks, splitStages, stageBands, textsMissing } from "../src/tactics/editing.ts";
import type { Phase, Playbook } from "../src/engine/playbook.ts";
import type { Frame } from "../src/engine/recording.ts";

test("a dragged point keeps one decimal, an angle whole degrees in (-180, 180]", () => {
  assert.equal(round1(-424.44), -424.4);
  assert.equal(round1(2211.36), 2211.4);
  assert.equal(degrees(Math.PI), 180);
  assert.equal(degrees(-Math.PI), 180);
  assert.equal(degrees((3 * Math.PI) / 2), -90);
});

test("a half of the owner's words is missing only when the other half is written", () => {
  assert.equal(halfMissing(undefined, "deDE"), false);
  assert.equal(halfMissing({ enGB: "", deDE: "" }, "deDE"), false);
  assert.equal(halfMissing({ enGB: "Stack", deDE: "" }, "deDE"), true);
  assert.equal(halfMissing({ enGB: "Stack", deDE: "Stack" }, "enGB"), false);
});

test("the texts tab's marker: the slot's note, the slot's and stage's names, or the rule's words", () => {
  const book = {
    boss: "marrowgar", middle: [0, 0],
    slots: [{ id: "mt", who: { role: "tank" }, label: { enGB: "Main tank", deDE: "Haupttank" } }],
    phases: [{ id: "normal", when: "normal", label: { enGB: "Normal", deDE: "Normal" },
      places: { mt: { mode: "stay", notes: { enGB: "Hold him", deDE: "" } } } }],
    mechanics: [{ id: "r", kind: "far-spike", slots: ["mt"], label: { enGB: "R", deDE: "R" } }],
  } as unknown as Playbook;
  assert.equal(textsMissing(book, "normal", "mt", null), true);
  book.phases[0]!.places["mt"]!.notes = { enGB: "Hold him", deDE: "Halte ihn" };
  assert.equal(textsMissing(book, "normal", "mt", null), false);
  book.mechanics![0]!.notes = { enGB: "", deDE: "Geh hin" };
  assert.equal(textsMissing(book, "normal", "mt", "r"), true);
});

test("stages split by difficulty keep their order and their index (for the colours)", () => {
  const phases = [
    { id: "a", when: "normal", places: {} },
    { id: "b", when: "storm", difficulty: "heroic", places: {} },
    { id: "c", when: "storm", difficulty: "normal", places: {} },
  ] as Phase[];
  const heroic = splitStages(phases, true);
  assert.deepEqual(heroic.fits.map((s) => [s.phase.id, s.index]), [["a", 0], ["b", 1]]);
  assert.deepEqual(heroic.other.map((s) => [s.phase.id, s.index]), [["c", 2]]);
  assert.deepEqual(splitStages(phases, false).other.map((s) => s.phase.id), ["b"]);
});

test("the timeline labels every 10 s of the fight, from the first inside the run", () => {
  assert.deepEqual(secondMarks(10000, 90000), [-10, 0, 10, 20, 30, 40, 50, 60, 70, 80]);
  assert.deepEqual(secondMarks(0, 30000), [0, 10, 20, 30]);
  assert.deepEqual(secondMarks(3000, 45000), [0, 10, 20, 30, 40]);
});

test("stage bands run from one stage change to the next, the last to the run's end", () => {
  const frames = [{ t: 0, stage: null }, { t: 250, stage: "a" }, { t: 500, stage: "a" }, { t: 750, stage: "b" }] as Frame[];
  assert.deepEqual(stageBands(frames, 1000), [
    { stage: null, from: 0, to: 250 }, { stage: "a", from: 250, to: 750 }, { stage: "b", from: 750, to: 1000 },
  ]);
  assert.deepEqual(stageBands([], 1000), []);
});
