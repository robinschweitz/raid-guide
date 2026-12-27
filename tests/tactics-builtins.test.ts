// What the engine brings along, shown and changed in the editor (src/tactics/builtins.ts, builtinWords.ts), and what a run makes of the
// changes (src/engine/builtin.ts, scenario.ts runBook).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { checkBuiltins, defOf, HABITS, RULE_VALUES, spellsOf, unitsOf, valueOf } from "../src/engine/builtin.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { MechanicDef } from "../src/engine/boss.ts";
import type { Mechanic, OwnRule, Playbook } from "../src/engine/playbook.ts";
import { runBook } from "../src/engine/scenario.ts";
import { builtIns, habitOn, habitWords, killSteps, kindName, kindsToAdd, mechanicMoment, numberOf, setHabit, setNumber, stepsOf } from "../src/tactics/builtins.ts";
import { builtinSpells, BUILTIN_WORDS } from "../src/tactics/builtinWords.ts";
import type { Editor } from "../src/tactics/Editor.ts";
import { copyMechanic, defaultTargets, insertMechanic, moveEntry } from "../src/tactics/editing.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { boardOf, momentText, ruleIn } from "../src/tactics/orders.ts";
import { pageSpells } from "../src/tactics/pageSpells.ts";
import { namesOf } from "../src/tactics/vocabulary.ts";

const books = readdirSync("server/playbooks").filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`server/playbooks/${f}`, "utf8")) as Playbook);
const bookOf = (boss: string): Playbook => structuredClone(books.find((b) => b.boss === boss)!);

/** What the words read of the editor; a name the page would not have loaded, or a creature the module does not name, fails. */
function editorFor(book: Playbook, locale: "enGB" | "deDE"): Editor {
  const module = bossOf(book.boss), loaded = new Set(pageSpells(module));
  const spell = (id: number): string => { assert.ok(loaded.has(id), `${book.boss}: spell ${id} is not loaded`); return `<${id}>`; };
  const creature = (entry: number): string => { const name = module.texts.names[String(entry)]?.[locale]; assert.ok(name, `${book.boss}: creature ${entry} has no name`); return name; };
  return {
    book, locale, l: LABELS[locale], num: String, names: { spell, creature, spells: { get: spell } },
    slotLabel: (id: string) => book.slots.find((s) => s.id === id)?.label?.[locale] ?? id, stageLabel: (id: string) => book.phases.find((p) => p.id === id)?.label?.[locale] ?? id,
  } as unknown as Editor;
}

test("everything built in is told in whole steps, in both languages, for every boss and every kind of its module", () => {
  const told = new Set<string>();
  for (const book of books) for (const locale of ["enGB", "deDE"] as const) {
    const e = editorFor(book, locale), module = bossOf(book.boss);
    const whole = (what: string, texts: readonly string[], numbers = false) => {
      assert.ok(texts.length > 0, `${book.boss} ${what}`);
      for (const text of texts) {
        assert.ok(text.trim(), `${book.boss} ${what}`);
        assert.doesNotMatch(numbers ? text.replace(/\{v:\w+\}/g, "") : text, /undefined|NaN|[{}]/, `${book.boss} ${what}: ${text}`);
      }
    };
    const rules: Mechanic[] = [...(book.mechanics ?? []), ...Object.keys(module.mechanics).map((kind) => ({ id: kind, kind, slots: [book.slots[0]!.id] }))];
    for (const rule of rules) {
      const def = defOf(module, rule)!;
      told.add(def.rule);
      const steps = stepsOf(e, rule);
      whole(`rule ${rule.id}`, steps, true);
      whole(`rule ${rule.id}`, [kindName(e, def), momentText(namesOf(e), mechanicMoment(module, rule))]);
      // Each number in the steps is one the panel can set.
      for (const [, key] of steps.join(" ").matchAll(/\{v:(\w+)\}/g)) { const n = numberOf(rule, module.mechanics[rule.kind]!, key!); assert.ok(n.value >= n.min && n.value <= n.max, `${book.boss} ${rule.id} ${key} ${n.value}`); }
    }
    for (const entry of [...(book.targets ?? []), ...defaultTargets(book, module)]) whole(`target ${entry.unit}`, killSteps(e, entry));
    for (const { item } of builtIns(book, [])) if (item.kind === "habit") { const w = habitWords(e, item.habit); whole(`habit ${item.habit}`, [w.name, ...w.steps]); }
  }
  assert.deepEqual([...told].sort(), Object.keys(BUILTIN_WORDS.enGB.rules).sort(), "a kind of rule no boss has, or one without words");
  assert.deepEqual(Object.keys(BUILTIN_WORDS.enGB.habits).sort(), Object.keys(BUILTIN_WORDS.deDE.habits).sort());
  for (const h of Object.keys(HABITS)) assert.ok(h in BUILTIN_WORDS.deDE.habits, h);
  assert.ok(builtinSpells().length > 5);
});

test("the steps of a rule kind have the same numbers in both languages, and every number it has", () => {
  for (const book of books) for (const rule of book.mechanics ?? []) {
    const keys = (locale: "enGB" | "deDE") => [...new Set([...stepsOf(editorFor(book, locale), rule).join(" ").matchAll(/\{v:(\w+)\}/g)].map((m) => m[1]))].sort();
    assert.deepEqual(keys("enGB"), keys("deDE"), `${book.boss} ${rule.id}`);
    const def = bossOf(book.boss).mechanics[rule.kind]!;
    for (const v of RULE_VALUES[def.rule] ?? []) assert.ok(keys("deDE").includes(v.key), `${book.boss} ${rule.id}: ${v.key} cannot be set`);
  }
});

test("the board holds every ready-made rule, kill order entry and habit once", () => {
  for (const book of books) {
    const targets = book.targets ?? defaultTargets(book, bossOf(book.boss)), all = builtIns(book, targets);
    const shown = boardOf(book, false, 10, "", undefined, [], all).flatMap((g) => g.built);
    assert.equal(shown.length, all.length);
    assert.deepEqual(new Set(shown), new Set(all.map((x) => x.item)));
    assert.equal(all.filter((x) => x.item.kind === "rule").length, (book.mechanics ?? []).length);
    assert.equal(all.filter((x) => x.item.kind === "target").length, targets.length);
    // Only the whole fight, the stages and the signs of the fight: no empty moment.
    for (const x of all) assert.ok(x.moment.key, JSON.stringify(x.item));
  }
  assert.equal(ruleIn({ difficulty: "heroic" }, false, 10), false);
});

test("numbers stay within their bounds, and the default leaves no trace", () => {
  const [kind, def] = books.flatMap((b) => Object.entries(bossOf(b.boss).mechanics)).find(([, d]) => d.rule === "reach")! as [string, MechanicDef];
  const rule: Mechanic = { id: "r", kind, slots: [] };
  setNumber(rule, def, "inside", 7.5);
  assert.deepEqual(rule.values, { inside: 7.5 });
  assert.equal(valueOf(rule, def, "inside"), 7.5);
  setNumber(rule, def, "inside", 999);
  assert.equal(numberOf(rule, def, "inside").value, 20);
  setNumber(rule, def, "inside", undefined);
  assert.equal(rule.values, undefined);
  const stacks = books.flatMap((b) => Object.values(bossOf(b.boss).mechanics)).find((d) => d.rule === "taunt-at-stacks")!;
  setNumber(rule, stacks, "stacks", 4.6);
  assert.equal(rule.stacks, 5, "a field of the rule itself, a whole number");
});

test("what is switched off is in no run; Heroism switched off is not cast by the raid's own habit instead", () => {
  const book = bookOf("saurfang");
  book.mechanics = [...(book.mechanics ?? []).filter((m) => m.kind !== "heroism"), { id: "hero", kind: "heroism", slots: book.slots.map((s) => s.id), off: true }];
  const [first] = book.mechanics;
  first!.off = true;
  book.rules![0]!.off = true;
  book.targets = [...defaultTargets(book, bossOf("saurfang"))];
  book.targets[0]!.off = true;
  const run = runBook(book, "10n");
  assert.ok(!run.mechanics!.some((m) => m.off) && !run.mechanics!.some((m) => m.id === first!.id));
  assert.ok(!run.rules!.some((r) => r.id === book.rules![0]!.id));
  assert.equal(run.targets!.length, book.targets.length - 1);
  assert.ok(run.without?.includes("raid-heroism"));
});

test("a rule names its own spells and adds; what cannot work is refused by name", () => {
  const all = books.flatMap((b) => (b.mechanics ?? []).map((m) => ({ book: b, m, def: bossOf(b.boss).mechanics[m.kind]! })));
  const reach = all.find((x) => x.def.rule === "reach")!, module = bossOf(reach.book.boss), other = Object.keys(module.units).find((u) => u !== "boss" && !unitsOf(reach.def).includes(u));
  if (other) assert.deepEqual(unitsOf(defOf(module, { ...reach.m, units: [other] })!), [other]);
  const cut = all.find((x) => x.def.rule === "interrupt")!, spell = Object.keys(bossOf(cut.book.boss).spells).find((s) => !spellsOf(cut.def).includes(s))!;
  assert.deepEqual(spellsOf(defOf(bossOf(cut.book.boss), { ...cut.m, spells: [spell] })!), [spell]);
  const refused = (from: Playbook, id: string, more: Partial<Mechanic>, why: RegExp) => { const b = structuredClone(from); Object.assign(b.mechanics!.find((m) => m.id === id)!, more); assert.throws(() => checkBuiltins(b), why); };
  refused(reach.book, reach.m.id, { spells: [Object.keys(module.spells)[0]!] }, /names no spells/);
  refused(reach.book, reach.m.id, { units: ["nobody"] }, /no unit "nobody"/);
  refused(reach.book, reach.m.id, { values: { inside: 99 } }, /inside must be 0–20/);
  refused(reach.book, reach.m.id, { values: { speed: 1 } }, /no value "speed"/);
  refused(cut.book, cut.m.id, { spells: ["nothing"] }, /no spell "nothing"/);
  refused(cut.book, cut.m.id, { when: [{ if: "stage", stage: "nowhere" }] }, /no stage "nowhere"/);
  assert.throws(() => checkBuiltins({ ...bookOf("marrowgar"), without: ["sleeping"] }), /no habit "sleeping"/);
});

test("the edits: a habit's switch, a new kind, a copy, a place in the kill order; the default kill order keeps what the tanks leave", () => {
  const book = bookOf("deathwhisper");
  assert.equal(habitOn(book, "loose-taunt"), true);
  setHabit(book, "loose-taunt", false);
  assert.deepEqual(book.without, ["loose-taunt"]);
  assert.equal(habitOn(book, "loose-taunt"), false);
  setHabit(book, "loose-taunt", true);
  assert.equal(book.without, undefined);
  const [kind] = kindsToAdd(book)[0]!, id = insertMechanic(book, kind, ["melee"]), copy = copyMechanic(book, id);
  assert.notEqual(copy, id);
  assert.equal(new Set(book.mechanics!.map((m) => m.id)).size, book.mechanics!.length);
  assert.doesNotThrow(() => copyMechanic(book, copy));
  const list = ["a", "b", "c"];
  assert.equal(moveEntry(list, 0, 1), 1);
  assert.deepEqual(list, ["b", "a", "c"]);
  for (const b of books) for (const [i, t] of defaultTargets(b, bossOf(b.boss)).entries()) assert.equal(t.untaunted, bossOf(b.boss).targets[i]!.untaunted, `${b.boss} ${t.unit}`);
});

test("an own rule switched off still reads and checks", () => {
  const book = bookOf("marrowgar"), rule: OwnRule = { id: "x", when: [], slots: ["melee"], do: { target: ["spike"] }, off: true };
  book.rules = [rule];
  assert.equal(runBook(book, "10n").rules!.length, 0);
});
