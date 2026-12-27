// The editor's orders as sentences and by their moment (src/tactics/orders.ts), and the edits its dialogue makes (editing.ts).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { bossOf } from "../src/engine/bosses/index.ts";
import { checkOwnRules, RULE_CONDITIONS } from "../src/engine/ownRules.ts";
import type { OwnRule, Phase, Playbook } from "../src/engine/playbook.ts";
import type { Frame } from "../src/engine/recording.ts";
import { copyOwnRule, insertOwnRule, moveOwnRule } from "../src/tactics/editing.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { actionText, boardOf, byTime, compareOutcomes, conditionText, follows, holdsIn, momentFor, momentOf, momentText, ruleIn, spellConditions, whenText, type OrderNames } from "../src/tactics/orders.ts";

const books = readdirSync("server/playbooks").filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`server/playbooks/${f}`, "utf8")) as Playbook);
const namesFor = (book: Playbook, locale: "enGB" | "deDE"): OrderNames => {
  const module = bossOf(book.boss);
  const word = (what: "timers" | "counters", key: string) => { const words = module.conditionLabels[what][key]; assert.ok(words, `${book.boss} ${what} ${key}`); return words[locale]; };
  return {
    l: LABELS[locale], bossSpell: (n) => `<${n}>`, spell: (id) => `<${id}>`, unit: (k) => `<${k}>`, timer: (k) => word("timers", k), counter: (k) => word("counters", k),
    stage: (id) => book.phases.find((p) => p.id === id)!.label![locale], slot: (id) => book.slots.find((s) => s.id === id)!.label![locale], num: String,
  };
};
const saurfang = () => structuredClone(books.find((b) => b.boss === "saurfang")!);

test("every order of every playbook reads as a whole sentence in both languages", () => {
  let rules = 0;
  for (const book of books) for (const locale of ["enGB", "deDE"] as const) {
    const n = namesFor(book, locale);
    for (const rule of book.rules ?? []) {
      rules++;
      for (const text of [whenText(n, rule), actionText(n, rule.do), momentText(n, momentOf(rule))]) {
        assert.ok(text, `${book.boss} ${rule.id}`);
        assert.doesNotMatch(text, /undefined|NaN|\{(?!spell:|creature:)\w+\}/, `${book.boss} ${rule.id}: ${text}`);
      }
    }
  }
  assert.ok(rules > 300, String(rules));
});

test("the board shows each order of the mode once, by its moment, and every stage of it", () => {
  for (const book of books) for (const heroic of [false, true]) for (const size of [10, 25] as const) {
    const groups = boardOf(book, heroic, size), shown = groups.flatMap((g) => g.rules.map((r) => r.id));
    assert.deepEqual([...shown].sort(), (book.rules ?? []).filter((r) => ruleIn(r, heroic, size)).map((r) => r.id).sort());
    assert.equal(new Set(groups.map((g) => g.moment.key)).size, groups.length);
    for (const p of book.phases) if (!p.difficulty || (p.difficulty === "heroic") === heroic) assert.ok(groups.some((g) => g.moment.stage === p.id), p.id);
  }
  // A stage names the moment before anything else; "any of them" has no stage of its own; low health stands behind the other signs.
  assert.equal(momentOf({ when: [{ if: "alive", unit: "beast" }, { if: "stage", stage: "x" }] }).key, "stage:x");
  assert.equal(momentOf({ match: "any", when: [{ if: "alive", unit: "beast" }, { if: "stage", stage: "x" }] }).key, "unit:beast");
  assert.equal(momentOf({ when: [{ if: "selfHp", below: 20 }, { if: "bossHp", below: 30 }] }).key, "bossHp");
  assert.equal(momentOf({ when: [] }).key, "always");
});

test("a search keeps the orders whose words hold it, and no empty stage", () => {
  const book = saurfang(), text = (r: OwnRule) => r.label?.deDE ?? "";
  const word = text(book.rules![0]!).split(" ")[0]!;
  const found = boardOf(book, true, 25, word.toUpperCase(), text).flatMap((g) => g.rules);
  assert.ok(found.every((r) => text(r).includes(word)));
  assert.deepEqual(boardOf(book, true, 25, "zzz nothing", text), []);
});

test("both languages have every word of the board", () => {
  const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v).map((x) => `${k}.${x}`) : [k])).sort();
  assert.deepEqual(keys(LABELS.deDE.board), keys(LABELS.enGB.board));
  // Every condition kind has its words: a stage is named by itself, a cast or an aura by its own sentence.
  for (const kind of RULE_CONDITIONS) if (kind !== "stage") assert.ok(kind in LABELS.deDE.board.conditions, kind);
  const n = namesFor(saurfang(), "deDE");
  assert.equal(conditionText(n, { if: "bossHp", atLeast: 10, below: 30 }), "Leben des Bosses 10 bis 30 %");
  assert.equal(conditionText(n, { if: "bossHp", below: 30 }), "Leben des Bosses unter 30 %");
  assert.equal(conditionText(n, { if: "alive", unit: "beast", atLeast: 2 }), "2× <beast> am Leben");
  assert.equal(actionText(n, { move: { mode: "spread", radius: 12 } }), "verteilen, 12 m");
});

test("a new order stands first, a copy right behind its original, and both run", () => {
  const book = saurfang(), before = book.rules!.map((r) => r.id);
  const id = insertOwnRule(book, { when: [{ if: "bossHp", below: 30 }], slots: [book.slots[0]!.id], do: { rest: true } });
  assert.ok(!before.includes(id));
  assert.deepEqual(book.rules!.map((r) => r.id), [id, ...before]);
  const copy = copyOwnRule(book, before[0]!);
  assert.deepEqual(book.rules!.slice(0, 3).map((r) => r.id), [id, before[0], copy]);
  assert.deepEqual({ ...book.rules![2], id: "" }, { ...book.rules![1], id: "" });
  assert.notEqual(book.rules![2]!.do, book.rules![1]!.do);
  moveOwnRule(book, id, "later");
  assert.deepEqual(book.rules!.slice(0, 2).map((r) => r.id), [before[0], id]);
  moveOwnRule(book, copy, "first");
  assert.equal(book.rules![0]!.id, copy);
  assert.equal(new Set(book.rules!.map((r) => r.id)).size, book.rules!.length);
  checkOwnRules(book);
});

test("the timeline finds the nearest moment an order holds; what the frames cannot tell does not decide", () => {
  const unit = (over: object) => ({ id: 1, kind: "player", slot: "mt", alive: true, hp: 100, maxHp: 100, auras: [], ...over });
  const frames = [0, 1, 2, 3].map((i) => ({ t: i * 1000, stage: i < 2 ? "a" : "b", focus: 9, orders: {}, units: [unit({ hp: 100 - i * 30 }), unit({ id: 9, kind: "boss", slot: null, hp: 100 - i * 25, auras: i === 1 ? [7] : [] })] })) as unknown as Frame[];
  const module = { spells: { x: 7 } }, at = (when: OwnRule["when"], t = 0) => momentFor(module, frames, { when, slots: ["mt"] }, t, 1000);
  assert.equal(at([{ if: "stage", stage: "b" }]), 2000);
  assert.equal(at([{ if: "stage", stage: "a" }], 3000), 1000);
  assert.equal(at([{ if: "bossAura", spell: "x" }], 3000), 1000);
  assert.equal(at([{ if: "bossHp", below: 60 }]), 2000);
  assert.equal(at([{ if: "selfHp", below: 20 }]), 3000);
  assert.equal(at([{ if: "fightTime", from: 1 }]), 2000);
  assert.equal(at([{ if: "stage", stage: "none" }]), null);
  assert.equal(at([{ if: "timer", timer: "t", within: 5 }]), null);
  assert.equal(at([{ if: "timer", timer: "t", within: 5 }, { if: "stage", stage: "b" }]), 2000);
  assert.equal(holdsIn(module, frames[0]!, { if: "counter", counter: "c" }, ["mt"], null), undefined);
});

test("an order's place is told from the stage's by where it sends the bots", () => {
  assert.ok(follows({ why: { kind: "fixed", x: 1, y: 2 } }, { mode: "fixed", at: [1, 2] }));
  assert.ok(!follows({ why: { kind: "fixed", x: 1, y: 2 } }, { mode: "fixed", at: [1, 3] }));
  assert.ok(follows({ why: { kind: "fixed", x: 5, y: 6 } }, { mode: "each", spots: [[1, 2], [5, 6]] }));
  assert.ok(follows({ why: { kind: "boss", distance: 5, angle: 180 } }, { mode: "boss", distance: 5, angle: 180 }));
  assert.ok(!follows({ why: { kind: "pull" } }, { mode: "stay" }));
});

test("a win beats no end, that a wipe; then fewer dead, then the faster win", () => {
  const win = { over: "boss", time: 100_000, hp: 0, deaths: 1 } as const;
  assert.ok(compareOutcomes(win, { ...win, over: "raid", hp: 3 }) > 0);
  assert.ok(compareOutcomes({ ...win, over: null, hp: 50 }, { ...win, over: "raid", hp: 3 }) > 0);
  assert.ok(compareOutcomes({ ...win, deaths: 0, time: 200_000 }, win) > 0);
  assert.ok(compareOutcomes({ ...win, time: 90_000 }, win) > 0);
  assert.equal(compareOutcomes({ ...win, time: 100_500 }, win), 0);
  assert.ok(compareOutcomes({ ...win, over: "raid", hp: 20 }, { ...win, over: "raid", hp: 40 }) > 0);
});

test("a spell's four meanings come with the likeliest first", () => {
  const module = bossOf("deathwhisper");
  const cast = Object.keys(module.spells).find((k) => module.show.casts.includes(module.spells[k]!))!;
  const debuff = Object.keys(module.spells).find((k) => module.show.hud.includes(module.spells[k]!) && !module.show.casts.includes(module.spells[k]!))!;
  assert.equal(spellConditions(module, cast)[0]!.if, "bossCasting");
  assert.equal(spellConditions(module, debuff)[0]!.if, "selfAura");
  assert.equal(new Set(spellConditions(module, cast).map((c) => c.if)).size, 4);
});

test("the stages stand as the fight comes to them, those never met last", () => {
  const phases = ["storm", "before", "pull", "normal", "rare", "countdown"].map((id) => ({ id, when: id as Phase["when"] }));
  assert.deepEqual(byTime(phases, ["before", "normal", "storm"]).map((p) => p.id), ["countdown", "pull", "before", "normal", "storm", "rare"]);
  assert.deepEqual(byTime(phases, []).map((p) => p.id), ["countdown", "pull", "rare", "normal", "before", "storm"]);
});
