// S5b Task 30: the editor's raid buff helpers (editing.ts): the view by class with members, the owner's overrides written and taken back,
// the field kept tidy when the raid changes, the Heroism rule added and removed.
import { LABELS } from "../src/tactics/labels.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDivineSacrificeRule, addHeroismRule, blessingView, removeRule, renameInBuffs, setGreater, setJudgement, setSmall, setFocusMagic, tidyBuffs } from "../src/tactics/editing.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import { raidBuffsProblem } from "../src/engine/raidChoices.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = (): Playbook => ({ ...(JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook), raid: [...DEFAULT_RAID] });

test("the blessings by class, each with its members, the planner's choice and the owner's", () => {
  const book = golden();
  const view = blessingView(book);
  assert.deepEqual(view.paladins, ["Durgur"]);
  const dk = view.classes.find((c) => c.cls === "deathknight")!;
  assert.deepEqual(dk.members.map((m) => m.name), ["Valdris", "Kalexand"]);
  assert.deepEqual(dk.greater, [{ paladin: "Durgur", planner: "might", own: undefined }]);
  assert.deepEqual(dk.members[0]!.small, [{ paladin: "Durgur", planner: "kings", own: undefined }]);
  assert.deepEqual(dk.members[1]!.small, [{ paladin: "Durgur", planner: "none", own: undefined }]);
  setGreater(book, "Durgur", "deathknight", "kings");
  assert.deepEqual(book.buffs, { blessings: { greater: { Durgur: { deathknight: "kings" } } } });
  const kings = blessingView(book).classes.find((c) => c.cls === "deathknight")!;
  assert.deepEqual(kings.greater, [{ paladin: "Durgur", planner: "might", own: "kings" }], "the Greater's planner stays mod-playerbots' own");
  // The planner's exceptions follow the owner's Greater (planBlessings), as the engine gives them: Valdris holds Kings already, Kalexand
  // gets the small Might (the browser check, 5 Dec 2026: the view showed the exceptions of the planner's Greater Might).
  assert.deepEqual(kings.members.map((m) => m.small[0]!.planner), ["none", "might"]);
  setGreater(book, "Durgur", "deathknight", undefined);
  assert.equal(book.buffs, undefined, "taking the last override back removes the field");
  setSmall(book, "Valdris", "Durgur", "none");
  assert.deepEqual(book.buffs, { blessings: { small: { Valdris: { Durgur: "none" } } } });
  assert.equal(raidBuffsProblem(book, book.raid!), null);
});

test("no paladin: no classes to bless", () => {
  const book = golden();
  book.raid = book.raid!.filter((m) => m.cls !== "paladin");
  assert.deepEqual(blessingView(book).paladins, []);
});

test("judgements and Focus Magic: set, and the default written as absent", () => {
  const book = golden();
  setJudgement(book, "Durgur", "light", "tank");
  assert.deepEqual(book.buffs, { judgements: { Durgur: "light" } });
  setJudgement(book, "Durgur", "wisdom", "tank");
  assert.equal(book.buffs, undefined, "Wisdom is the default");
  setFocusMagic(book, "Almaamanar", "Yegos");
  assert.deepEqual(book.buffs, { focusMagic: { Almaamanar: "Yegos" } });
  setFocusMagic(book, "Almaamanar", "Naraya");
  assert.equal(book.buffs, undefined, "mod-playerbots' own target");
});

test("the raid changes: a renamed member keeps its entries, a removed or reclassed one loses them", () => {
  const book = golden();
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "wisdom" } } }, judgements: { Durgur: "light" }, focusMagic: { Almaamanar: "Khaonan" } };
  renameInBuffs(book, "Khaonan", "Kha");
  assert.deepEqual(book.buffs.blessings!.small, { Kha: { Durgur: "wisdom" } });
  assert.equal(book.buffs.focusMagic!["Almaamanar"], "Kha");
  book.raid = book.raid!.map((m) => (m.name === "Khaonan" ? { ...m, name: "Kha" } : m));
  renameInBuffs(book, "Durgur", "Dur");
  assert.deepEqual(book.buffs.blessings!.small, { Kha: { Dur: "wisdom" } }, "a paladin's name as the inner key too");
  assert.deepEqual(book.buffs.judgements, { Dur: "light" });
  book.raid = book.raid!.map((m) => (m.name === "Durgur" ? { ...m, name: "Dur", cls: "warrior" } : m));
  tidyBuffs(book);
  assert.deepEqual(book.buffs, { focusMagic: { Almaamanar: "Kha" } }, "Dur is no paladin now");
  book.raid = book.raid!.filter((m) => m.name !== "Kha");
  tidyBuffs(book);
  assert.equal(book.buffs, undefined, "Focus Magic's target left the raid");
});

test("the Heroism rule: added once with every slot, removed again", () => {
  const book = golden();
  const id = addHeroismRule(book);
  assert.deepEqual(book.mechanics!.find((m) => m.id === id), { id, kind: "heroism", slots: book.slots.map((s) => s.id) });
  assert.throws(() => addHeroismRule(book), /already/);
  removeRule(book, id);
  assert.ok(!book.mechanics!.some((m) => m.kind === "heroism"));
});

// S6c1 Task 6: the Divine Sacrifice rule in the editor (divineSacrifice.ts), shaped like Heroism's [Fable, 5 Dec 2026, answer 5].
test("the Divine Sacrifice rule: added once with every slot, removed again; its words in both languages", () => {
  const book = golden();
  const id = addDivineSacrificeRule(book);
  assert.deepEqual(book.mechanics!.find((m) => m.id === id), { id, kind: "divine-sacrifice", slots: book.slots.map((s) => s.id) });
  assert.throws(() => addDivineSacrificeRule(book), /already/);
  removeRule(book, id);
  assert.ok(!book.mechanics!.some((m) => m.kind === "divine-sacrifice"));
  assert.equal(LABELS.enGB.buffs.noPaladinTank, "No paladin tank in the raid: the rule does nothing.");
  assert.equal(LABELS.deDE.buffs.noPaladinTank, "Kein Paladin-Tank im Schlachtzug: die Regel tut nichts.");
});

// S7c1 Task 9: the Power Infusion and Pain Suppression rules in the editor (priestRules.ts) [Fable, 6 Dec 2026, answer 1].
test("the priest rules: added with every slot and a default target; a second rule of a kind gets -2; their words in both languages", async () => {
  const { addPriestRule } = await import("../src/tactics/editing.ts");
  const book = golden();
  const pi = addPriestRule(book, "power-infusion");
  const ranged = book.slots.find((s) => s.who.role === "ranged")?.id ?? "mainTank";
  assert.deepEqual(book.mechanics!.find((m) => m.id === pi), { id: "power-infusion", kind: "power-infusion", slots: book.slots.map((s) => s.id), target: ranged });
  const ps = addPriestRule(book, "pain-suppression");
  assert.deepEqual(book.mechanics!.find((m) => m.id === ps), { id: "pain-suppression", kind: "pain-suppression", slots: book.slots.map((s) => s.id), target: "mainTank" });
  assert.equal(addPriestRule(book, "power-infusion"), "power-infusion-2", "a second moment is a second rule");
  // A playbook without a ranged slot: Power Infusion at the main tank.
  const noRanged = golden();
  noRanged.slots = noRanged.slots.filter((s) => s.who.role !== "ranged");
  assert.equal(noRanged.mechanics?.find((m) => m.id === addPriestRule(noRanged, "power-infusion"))?.target ?? "mainTank", "mainTank");
  removeRule(book, pi);
  assert.ok(!book.mechanics!.some((m) => m.id === pi));
  assert.deepEqual([LABELS.enGB.buffs.ruleTarget, LABELS.deDE.buffs.ruleTarget], ["At", "Auf"]);
  assert.equal(LABELS.enGB.buffs.noPriestHealer, "No priest healer in the raid: the rule does nothing.");
  assert.equal(LABELS.deDE.buffs.noPriestHealer, "Kein Priester-Heiler im Schlachtzug: die Regel tut nichts.");
  assert.equal(LABELS.enGB.buffs.modelHaste, "A model member's output ignores haste.");
  assert.equal(LABELS.deDE.buffs.modelHaste, "Die Leistung eines nachgebildeten Mitglieds liest kein Tempo.");
});
