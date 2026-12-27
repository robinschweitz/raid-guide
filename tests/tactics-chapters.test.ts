// The parts of the editor's list (src/tactics/chapters.ts) and what an order did in a run (effects.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { simulate } from "../src/engine/recording.ts";
import { builtIns, type BuiltItem } from "../src/tactics/builtins.ts";
import { addSection, chapterAt, mechanicChapters, planOf, raiseSection, removeSection, ruleChapters, sectionsOf, setShown, shownIn, targetChapters, type Section } from "../src/tactics/chapters.ts";
import { defaultTargets } from "../src/tactics/editing.ts";
import { goalsOf, mechanicSubject, nearest, occurrencesOf, showAt, waysAt } from "../src/tactics/effects.ts";
import { boardOf } from "../src/tactics/orders.ts";

const books = readdirSync("server/playbooks").filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`server/playbooks/${f}`, "utf8")) as Playbook);
const bookOf = (boss: string): Playbook => structuredClone(books.find((b) => b.boss === boss)!);

/** The list as the page makes it (Lists.ts), with the built-in ones by name. */
function listOf(book: Playbook): Section<BuiltItem>[] {
  const module = bossOf(book.boss), built = builtIns(book, book.targets ?? defaultTargets(book, module));
  const where = (item: BuiltItem) => (item.kind === "rule" ? shownIn(module, book, item.rule.shown) ?? mechanicChapters(module, book, item.rule)
    : item.kind === "target" ? shownIn(module, book, item.entry.shown) ?? targetChapters(module, book, item.entry) : null);
  return sectionsOf(module, book, boardOf(book, true, 25, "", () => "", undefined, built), (x) => ("rule" in x ? shownIn(module, book, x.rule.shown) ?? ruleChapters(module, book, x.rule) : where(x.built)));
}
const partsWith = (list: Section<BuiltItem>[], id: string): string[] => list.filter((s) => s.groups.some((g) => g.rules.some((r) => r.id === id) || g.built.some((b) => b.kind === "rule" && b.rule.id === id))).map((s) => s.key);

test("a chapter names only what its boss has, and every stage of a boss with chapters is in one or before the fight", () => {
  let chapters = 0;
  for (const book of books) {
    const module = bossOf(book.boss), known = new Set([module.spells, module.units, module.timers, module.counters].flatMap((x) => Object.keys(x)));
    const triggers = new Set(["normal", "countdown", "pull", ...module.triggers.map((t) => t.id)]);
    for (const c of module.chapters ?? []) {
      chapters++;
      for (const name of [...c.signs, ...Object.keys(c.counts ?? {})]) assert.ok(known.has(name), `${book.boss} ${c.id}: ${name}`);
      for (const stage of c.stages) assert.ok(triggers.has(stage), `${book.boss} ${c.id}: ${stage}`);
    }
    const all = new Set((module.chapters ?? []).map((c) => c.id));
    assert.equal(all.size, module.chapters?.length ?? 0);
    for (const line of module.fixed ?? []) for (const id of line.in ?? []) assert.ok(all.has(id), `${book.boss}: a built-in line in ${id}`);
    if (all.size) for (const p of book.phases) assert.ok(["countdown", "pull"].includes(p.when) || module.chapters!.some((c) => c.stages.includes(p.when)), `${book.boss}: stage ${p.id}`);
  }
  assert.ok(chapters > 15, String(chapters));
});

test("every order stands somewhere in the list, and the ends of it are the habits and what is built in", () => {
  for (const book of books) {
    const list = listOf(book);
    assert.deepEqual(list.slice(-2).map((s) => s.key), ["habits", "fixed"], book.boss);
    assert.equal(new Set(list.map((s) => s.key)).size, list.length, book.boss);
    for (const rule of book.rules ?? []) if (rule.difficulty !== "normal" && rule.size !== 10) assert.ok(partsWith(list, rule.id).length, `${book.boss} ${rule.id}`);
    for (const rule of book.mechanics ?? []) assert.ok(partsWith(list, rule.id).length, `${book.boss} ${rule.id}`);
  }
});

test("the Lich King's plague is an order of phase 1, his Defile one of phases 2 and 3", () => {
  const list = listOf(bookOf("lichking"));
  assert.deepEqual(partsWith(list, "plague"), ["one"]);
  assert.deepEqual(partsWith(list, "defile"), ["two", "three"]);
  assert.deepEqual(list.filter((s) => s.kind === "chapter").map((s) => s.key), ["one", "winter", "two", "three"]);
});

test("an own group takes orders out of their phase, and gives them back when it goes", () => {
  const book = bookOf("lichking"), plain = JSON.stringify(book), words = { enGB: "Mine", deDE: "Meine" };
  const first = addSection(book, words), second = addSection(book, words), rule = book.mechanics!.find((r) => r.id === "defile")!;
  assert.notEqual(first, second);
  setShown(rule, [first, "two"]);
  assert.deepEqual(partsWith(listOf(book), "defile"), [first, "two"]);
  raiseSection(book, second);
  assert.deepEqual(book.sections!.map((s) => s.id), [second, first]);
  // The fight reads none of it.
  assert.equal(JSON.stringify(planOf(book)), JSON.stringify(planOf(JSON.parse(plain) as Playbook)));
  assert.equal(JSON.stringify(planOf(JSON.parse(plain) as Playbook)), plain);
  removeSection(book, first); removeSection(book, second);
  assert.deepEqual(partsWith(listOf(book), "defile"), ["two"]);
  setShown(rule, []);
  assert.equal(JSON.stringify(book), plain);
  // A group that is gone (another file's) leaves the order in its phase.
  setShown(rule, ["own-9"]);
  assert.deepEqual(partsWith(listOf(book), "defile"), ["two", "three"]);
});

test("a stage of two chapters goes on with the one before", () => {
  const book = bookOf("lichking"), of = (when: string) => ({ stage: book.phases.find((p) => p.when === when)!.id });
  const frames = [{ stage: null }, of("phase-two"), of("defile-soon"), of("outside"), of("phase-three"), of("defile-soon"), { stage: null }];
  assert.deepEqual(chapterAt(bossOf("lichking"), book, frames), [null, "two", "two", "winter", "three", "three", null]);
});

test("a Defile's run to the rim: who, from where, to which of the places, and what is left of the way", () => {
  const book = bookOf("lichking"), rule = book.mechanics!.find((r) => r.id === "defile")!;
  const run = simulate({ playbook: book, seed: 3, start: "pull", difficulty: "10n", profile: "rising-gods", consumables: true, seconds: 260, toEnd: true });
  const all = occurrencesOf(run, mechanicSubject(run, rule)), walks = all.flatMap((o) => o.walks);
  assert.ok(all.length > 0 && walks.length > 0);
  const atPlace = (p: { x: number; y: number }) => rule.groups!.some((g) => Math.hypot(g.at[0] - p.x, g.at[1] - p.y) < 1);
  for (const walk of walks) assert.ok(atPlace(walk.to), JSON.stringify(walk.to));
  for (const goal of goalsOf(all)) assert.ok(atPlace(goal));
  all.forEach((o, i) => { assert.ok(o.to >= o.from); assert.equal(nearest(all, showAt(o)), i); if (i) assert.ok(o.from >= all[i - 1]!.from); });
  assert.equal(nearest([], 0), -1);
  const one = all.find((o) => o.walks.length)!, frame = run.frames.find((f) => f.t >= showAt(one))!, way = waysAt(run, one, frame).find((w) => w.kind === "walk")!;
  const unit = frame.units.find((u) => u.id === way.unit)!;
  assert.ok(way.path.length > 0 && atPlace(way.to!));
  assert.ok(Math.hypot(way.path.at(-1)!.x - unit.x, way.path.at(-1)!.y - unit.y) < 0.5);
});

test("no part of the list has the name of another", () => {
  for (const book of books) {
    const names = listOf(book).filter((s) => s.kind !== "own").map((s) => s.label?.enGB ?? s.key);
    assert.equal(new Set(names).size, names.length, book.boss);
    // A stage of a chapter is no part of its own beside it.
    const module = bossOf(book.boss);
    for (const s of listOf(book)) if (s.kind === "moment" && s.key.startsWith("stage:")) assert.ok(!module.chapters?.some((c) => c.stages.includes(book.phases.find((p) => `stage:${p.id}` === s.key)!.when)), `${book.boss} ${s.key}`);
  }
});
