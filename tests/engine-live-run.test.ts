// The tactics editor's run (liveRun.ts, bookReads.ts): a changed run goes on from the middle and is the run of the changed playbook, event for event
// and frame for frame; so is one that comes back from the store (runCache.ts), and what the page puts together from its parts (runs.ts Assembly).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BookReads } from "../src/engine/bookReads.ts";
import { KEEP, LiveRun, type PutAway } from "../src/engine/liveRun.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { simulate, type Recording, type SimulateOptions } from "../src/engine/recording.ts";
import { decode, encode } from "../src/tactics/runCache.ts";
import { Assembly } from "../src/tactics/runs.ts";

const bookOf = (boss: string): Playbook => JSON.parse(readFileSync(new URL(`../server/playbooks/${boss}.json`, import.meta.url), "utf8")) as Playbook;
const options = (playbook: Playbook, seconds: number, difficulty: SimulateOptions["difficulty"] = "10n"): SimulateOptions =>
  ({ profile: "rising-gods", consumables: true, playbook, seed: 7, start: "pull", difficulty, seconds, toEnd: true });
/** The playbook with the first group's place of a stage moved. */
function moved(book: Playbook, when: string, by: number): Playbook {
  const next = structuredClone(book), phase = next.phases.find((p) => p.when === when)!;
  phase.places[next.slots[0]!.id] = { mode: "fixed", at: [next.middle[0] + by, next.middle[1] + 8] };
  return next;
}
const same = (run: Pick<Recording, "events" | "frames"> & { summary: unknown }, whole: Recording): void => {
  assert.equal(run.frames.length, whole.frames.length);
  assert.equal(run.events.length, whole.events.length);
  assert.deepEqual(run.events, whole.events);
  assert.deepEqual(run.frames, whole.frames);
  assert.deepEqual(run.summary, whole.summary);
};
const finish = (run: LiveRun): void => { while (!run.done) run.play(() => true); };
const state = (run: LiveRun) => ({ frames: run.frames as Recording["frames"], events: run.events as Recording["events"], summary: run.summary });

test("the first read of each part of the playbook, and the first moment a changed one matters", () => {
  let now = 0;
  const book = { a: { x: 1, y: 2 }, list: [{ k: 1 }, { k: 2 }], text: "t" } as unknown as Playbook;
  const reads = new BookReads(structuredClone(book), () => now);
  const read = reads.book as unknown as { a: { x: number; y: number }; list: { k: number }[] };
  const change = (apply: (b: typeof read) => void): number => { const next = structuredClone(book); apply(next as unknown as typeof read); return reads.firstDifference(next); };
  now = 100; void read.a.x;
  now = 200; void read.a.x; void read.a.y; void read.list[1]!.k;
  assert.equal(change((b) => { b.a.x = 5; }), 100);
  assert.equal(change((b) => { b.a.y = 5; }), 200);
  assert.equal(change((b) => { b.list[0]!.k = 5; }), Infinity, "never read");
  assert.equal(change((b) => { b.list.push({ k: 3 }); }), 200, "a list that grows matters from the first look into it");
  assert.equal(change((b) => { delete (b.a as { x?: number }).x; }), 100);
  assert.equal(change(() => {}), Infinity);
  // What was read by the time a run goes on from stays read; the rest counts anew.
  const after = new BookReads(structuredClone(book), () => now, { reads, until: 100 });
  assert.equal(after.firstDifference({ ...structuredClone(book), a: { x: 5, y: 2 } } as unknown as Playbook), 100);
  assert.equal(after.firstDifference({ ...structuredClone(book), a: { x: 1, y: 5 } } as unknown as Playbook), Infinity);
  now = 300; void (after.book as unknown as typeof read).a.y;
  assert.equal(after.firstDifference({ ...structuredClone(book), a: { x: 1, y: 5 } } as unknown as Playbook), 300);
});

test("a run changed in the middle is the changed playbook's run; one put away and woken goes on the same", () => {
  const book = bookOf("sindragosa"), later = moved(book, "air", 6);
  const run = new LiveRun(options(book, 80));
  finish(run);
  same(state(run), simulate(options(book, 80)));
  const text = encode(run.putAway()!);
  const whole = simulate(options(later, 80));
  const from = run.change(options(later, 80));
  assert.ok(from !== null && from >= KEEP, `it goes on from the middle, not from its start (${from})`);
  finish(run);
  same(state(run), whole);
  const woken = new LiveRun(options(book, 80), decode<PutAway>(text));
  assert.ok(woken.done);
  assert.equal(woken.putAway(), null, "it is in the store already");
  assert.equal(woken.change(options(later, 80)), from);
  finish(woken);
  same(state(woken), whole);
});

test("a change nothing has read leaves the run; another seed is another run", () => {
  const book = bookOf("marrowgar"), run = new LiveRun(options(book, 20));
  finish(run);
  const at = run.at;
  assert.equal(run.change(options(moved(book, "storm", 5), 20)), at, "no Bone Storm in the first 20 s");
  assert.ok(run.done);
  assert.equal(run.change({ ...options(book, 20), seed: 8 }), null);
  assert.ok(!run.done);
});

test("the page's parts make the run, with the old one standing in where the new has not come", () => {
  const book = bookOf("marrowgar"), next = moved(book, "normal", 7);
  const run = new LiveRun(options(book, 40)), page = new Assembly("marrowgar", "10n");
  const post = (until: () => boolean): void => page.slice(structuredClone({ ...run.slice(until), summary: run.soFar(), done: run.done }));
  while (!run.done) post(() => run.at % 5000 === 0);
  const old = simulate(options(book, 40)), whole = simulate(options(next, 40));
  same(page.recording()!, old);
  run.change(options(next, 40));
  post(() => true);
  const mixed = page.recording()!;
  assert.ok(!page.done && page.at < 40_000);
  assert.equal(mixed.frames.length, old.frames.length);
  assert.deepEqual(mixed.frames.at(-1), old.frames.at(-1), "the end is the old run's");
  assert.ok(mixed.events.every((e, i) => i === 0 || e.t >= mixed.events[i - 1]!.t || e.t >= page.at - 1000), "the events stay in their order");
  // A preview stands in until the run has come past it.
  const look = run.preview(next, 30_000, 4000)!, part = look.slice(() => look.at >= 31_000);
  page.preview(part);
  assert.deepEqual(page.recording()!.frames[part.firstFrame], part.frames[0]);
  while (!run.done) post(() => run.at % 5000 === 0);
  same(page.recording()!, whole);
});

test("a preview begins from a world shortly before the moment, once it was approached, and is this run while nothing is changed", () => {
  const book = bookOf("marrowgar"), run = new LiveRun(options(book, 30));
  finish(run);
  const way = run.approach(25_000, 4000)!;
  while (!way.play(() => true)) { /* on */ }
  assert.equal(run.approach(25_000, 4000), null, "it is there");
  const look = run.preview(book, 25_000, 4000)!;
  assert.equal(look.at, 21_000);
  const part = look.slice(() => look.at >= 27_000);
  assert.deepEqual(part.frames, run.frames.slice(part.firstFrame, part.firstFrame + part.frames.length));
  finish(run);
  same(state(run), simulate(options(book, 30)));
});

test("the stored form keeps what JSON has no word for, and refuses what it cannot keep", () => {
  const shared = { n: -0 }, list = [1, , 3] as unknown[]; // eslint-disable-line no-sparse-arrays
  const value = { u: undefined, inf: Infinity, nan: NaN, a: shared, b: shared, list, text: "s", nil: null };
  const back = decode<typeof value>(encode(value));
  assert.deepStrictEqual(back, value);
  assert.equal(back.a, back.b, "one object stays one");
  assert.ok("u" in back && !(1 in back.list) && Object.is(back.a.n, -0));
  assert.throws(() => encode({ m: new Map() }), /Map/);
});
