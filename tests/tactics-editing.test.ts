import { test } from "node:test";
import assert from "node:assert/strict";
import { degrees, halfMissing, OWN_MOVES, round1, secondMarks, setOwnMove, splitStages, stageBands, textsMissing } from "../src/tactics/editing.ts";
import type { Phase, Playbook, Slot } from "../src/engine/playbook.ts";
import { healPoolChoice, setHealPoolMember } from "../src/tactics/editing.ts";
import type { Frame } from "../src/engine/recording.ts";
import { readFileSync } from "node:fs";
import { defaultTargets } from "../src/tactics/editing.ts";
import { bossOf } from "../src/engine/bosses/index.ts";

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
  assert.deepEqual(secondMarks(10000, 250000, 60), [0, 60, 120, 180, 240]);
});

test("a long fight's timeline labels fewer seconds, so they never overlap", async () => {
  const { markStep } = await import("../src/tactics/editing.ts");
  assert.equal(markStep(90000, 800, 36), 10);
  assert.equal(markStep(240000, 800, 36), 30);
  assert.equal(markStep(700000, 800, 36), 60);
  assert.equal(markStep(700000, 300, 36), 120);
});

test("stage bands run from one stage change to the next, the last to the run's end", () => {
  const frames = [{ t: 0, stage: null }, { t: 250, stage: "a" }, { t: 500, stage: "a" }, { t: 750, stage: "b" }] as Frame[];
  assert.deepEqual(stageBands(frames, 1000), [
    { stage: null, from: 0, to: 250 }, { stage: "a", from: 250, to: 750 }, { stage: "b", from: 750, to: 1000 },
  ]);
  assert.deepEqual(stageBands([], 1000), []);
});

test("the moment a stage holds nearest to now: the next one ahead, else the last one before", async () => {
  const { stageMoment } = await import("../src/tactics/editing.ts");
  const frames = [{ t: 0, stage: "a" }, { t: 250, stage: "b" }, { t: 500, stage: "b" }, { t: 750, stage: "a" }, { t: 1000, stage: "c" }] as Frame[];
  assert.equal(stageMoment(frames, "b", 600), 500);
  assert.equal(stageMoment(frames, "a", 300), 750);
  assert.equal(stageMoment(frames, "a", 900), 750);
  assert.equal(stageMoment(frames, "b", 100), 250);
  assert.equal(stageMoment(frames, "x", 100), null);
});

test("the timeline shows a stage where it holds now, else up to 3 s into its nearest stretch", async () => {
  const { stageEntry } = await import("../src/tactics/editing.ts");
  const frames = Array.from({ length: 80 }, (_, i) => ({ t: i * 250, stage: i < 20 ? "a" : i < 40 ? "b" : i < 42 ? "c" : "a" })) as Frame[];
  const total = 20000;
  assert.equal(stageEntry(frames, total, "a", 1000), 1000);
  assert.equal(stageEntry(frames, total, "b", 1000), 8000);
  assert.equal(stageEntry(frames, total, "c", 1000), 10250);
  assert.equal(stageEntry(frames, total, "b", 15000), 9750);
  assert.equal(stageEntry(frames, total, "x", 1000), null);
});

test("the module's default kill order, by role, as the slots that take those roles", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  assert.deepEqual(defaultTargets(book, bossOf("marrowgar")), [{ unit: "spike", slots: ["bait1", "bait2", "melee", "ranged", "tank-healer", "healers", "hunters"] }]);
});

// S3c1 Task 5: the heal pool's editor (playbook.ts Slot.healPool, healTarget.ts).
test("the heal pool in the editor: absent shows the whole raid; ['raid'] is written as absent; the last member stays", () => {
  const slot: Slot = { id: "healers", who: { role: "healer" } };
  assert.deepEqual(healPoolChoice(slot), { members: ["raid"], absent: true, profile: "raid" });
  assert.equal(setHealPoolMember(slot, "mainTank", true), true);
  assert.deepEqual(slot.healPool, ["mainTank", "raid"]);
  assert.equal(setHealPoolMember(slot, "raid", false), true);
  assert.deepEqual(healPoolChoice(slot), { members: ["mainTank"], absent: false, profile: "tank" });
  assert.equal(setHealPoolMember(slot, "mainTank", false), false, "the last member stays");
  assert.deepEqual(slot.healPool, ["mainTank"]);
  setHealPoolMember(slot, "raid", true);
  setHealPoolMember(slot, "mainTank", false);
  assert.equal(slot.healPool, undefined, "['raid'] is the absent field");
});

test("the pool keeps HEAL_POOL_MEMBERS' order", () => {
  const slot: Slot = { id: "healers", who: { role: "healer" }, healPool: ["group:3"] };
  setHealPoolMember(slot, "tanks", true);
  assert.deepEqual(slot.healPool, ["tanks", "group:3"]);
});

// 23 Dec 2026: the owner's own groups (editing.ts addSlot, raiseSlot, slotUsers, removeSlot).
import { addSlot, raiseSlot, removeSlot, slotUsers } from "../src/tactics/editing.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { missingWords } from "../src/engine/playbook.ts";

const saurfang = (): Playbook => JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const NAMES = { enGB: "Group {n}", deDE: "Gruppe {n}" };

test("a new group comes before the one it was cut from, stands where it stands in every stage, and takes its members first", () => {
  const book = saurfang();
  // Without the playbook's own tank healer group (23 Dec 2026), which would take the first paladin healer before the new group.
  removeSlot(book, "tank-healer");
  const id = addSlot(book, NAMES, "healers");
  const at = book.slots.findIndex((s) => s.id === id);
  assert.equal(book.slots[at + 1]!.id, "healers");
  assert.deepEqual(book.slots[at]!.label, { enGB: "Group 1", deDE: "Gruppe 1" });
  for (const phase of book.phases) {
    const healers = phase.places["healers"];
    assert.deepEqual(phase.places[id], healers?.mode === "same-phase" ? healers : { mode: "same", as: "healers" }, phase.id);
  }
  assert.deepEqual(missingWords(book), []);
  // In every rule, kill order and own rule the healers are in, just before them.
  for (const list of [...(book.mechanics ?? []), ...(book.targets ?? []), ...(book.rules ?? [])]) {
    const at = list.slots.indexOf("healers");
    assert.equal(at >= 0 ? list.slots[at - 1] : undefined, at >= 0 ? id : undefined);
    assert.equal(list.slots.includes(id), at >= 0);
  }
  // A paladin healer, the first of them: the group takes him, the healers keep the rest.
  book.slots[at]!.who = { role: "healer", class: "paladin", index: 1 };
  const bots = [{ name: "A", cls: "priest", role: "healer" }, { name: "B", cls: "paladin", role: "healer" }, { name: "C", cls: "paladin", role: "healer" }] as const;
  const slots = assignedSlots(bots, book);
  assert.equal(slots.get(bots[1]), id);
  assert.equal(slots.get(bots[0]), "healers");
  assert.equal(slots.get(bots[2]), "healers");
});

test("a group named elsewhere cannot be deleted; a free one leaves no reference behind; earlier swaps it with the one before", () => {
  const book = saurfang();
  assert.deepEqual(slotUsers(book, "ranged"), ["countdown:healers"], "the healers stand as the ranged in the countdown");
  assert.throws(() => removeSlot(book, "ranged"), /named by/);
  const id = addSlot(book, NAMES, "ranged");
  book.rules = [...(book.rules ?? []), { id: "x", when: [], slots: [id, "ranged"], do: { target: ["boss"] } } as never];
  (book.mechanics ?? [])[0]?.slots.push(id);
  const before = book.slots.findIndex((s) => s.id === id);
  raiseSlot(book, id);
  assert.equal(book.slots.findIndex((s) => s.id === id), before - 1);
  removeSlot(book, id);
  assert.ok(!book.slots.some((s) => s.id === id));
  assert.ok(!JSON.stringify(book).includes(`"${id}"`), "no reference left");
});

test("the bots' own moves: a box each; the list keeps their order and a name it does not know; absent is avoid aoe alone", () => {
  const book = saurfang();
  delete book.allow;
  setOwnMove(book, "set behind", true);
  assert.deepEqual(book.allow, ["avoid aoe", "set behind"]);
  book.allow = ["set behind", "custom"];
  setOwnMove(book, "avoid aoe", true);
  assert.deepEqual(book.allow, ["avoid aoe", "set behind", "custom"]);
  setOwnMove(book, "avoid aoe", false);
  setOwnMove(book, "set behind", false);
  assert.deepEqual(book.allow, ["custom"]);
  assert.deepEqual([...OWN_MOVES], ["avoid aoe", "set behind"]);
});
