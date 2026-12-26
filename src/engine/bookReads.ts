// When a run first read each part of its playbook (26 Dec 2026). The tactics editor changes one thing at a time: a run is the same up to the
// first moment it reads what changed, so it need not be played again from its start (liveRun.ts). Every property of the run's own copy is an
// accessor until it is read the first time; then it is a plain property again, so a run pays for each only once.

import type { Playbook } from "./playbook.ts";

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null;

/** BookReads.times: each property's first read, and those of the objects in it. */
export interface ReadTimes { at: Record<string, number>; in: Record<string, ReadTimes> }

export class BookReads {
  readonly book: Playbook;
  /** The world's time a read happens at (ms). */
  readonly #clock: () => number;
  /** By object of the book: each property's first read. */
  readonly #at = new WeakMap<object, Record<string, number>>();
  /** While this is set reads are not the run's own (a snapshot, a comparison, a summary). */
  #quiet = false;

  /**
   * `book`: the run's own copy (scenario.ts runBook), changed in place. `before`: the reads of the run it goes on from, up to its time
   * `until`: what was read by then stays read.
   */
  constructor(book: Playbook, clock: () => number, before?: { reads: BookReads; until: number }) {
    this.book = book;
    this.#clock = clock;
    const old = before?.reads;
    const start = () => this.#watch(book as unknown as Node, old ? (old.book as unknown as Node) : undefined, old, before?.until ?? 0);
    if (old) old.quietly(start); else start();
  }

  /** The reads as plain data (a run put away), in the shape of the book. */
  times(): ReadTimes {
    const of = (node: Node): ReadTimes => ({ at: { ...this.#at.get(node)! }, in: Object.fromEntries(Object.entries(node).flatMap(([k, v]) => (isNode(v) ? [[k, of(v)]] : []))) });
    return this.quietly(() => of(this.book as unknown as Node));
  }
  /** A book with the reads a run put away had. */
  static from(book: Playbook, times: ReadTimes, clock: () => number): BookReads {
    const old = new BookReads(structuredClone(book), clock);
    const put = (node: Node, t: ReadTimes): void => { Object.assign(old.#at.get(node)!, t.at); for (const [k, v] of Object.entries(t.in)) put(node[k] as Node, v); };
    old.quietly(() => put(old.book as unknown as Node, times));
    return new BookReads(book, clock, { reads: old, until: Infinity });
  }

  quietly<T>(read: () => T): T {
    const was = this.#quiet;
    this.#quiet = true;
    try { return read(); } finally { this.#quiet = was; }
  }

  #watch(node: Node, old: Node | undefined, reads: BookReads | undefined, until: number): void {
    const at: Record<string, number> = {}, had = old && reads ? reads.#at.get(old) : undefined;
    this.#at.set(node, at);
    for (const key of Object.keys(node)) {
      const value = node[key], before = old?.[key];
      if (isNode(value)) this.#watch(value, isNode(before) ? before : undefined, reads, until);
      const t = had?.[key];
      if (t !== undefined && t <= until) { at[key] = t; continue; }
      Object.defineProperty(node, key, {
        enumerable: true, configurable: true,
        get: () => {
          if (!this.#quiet) {
            at[key] = this.#clock();
            Object.defineProperty(node, key, { value, enumerable: true, configurable: true, writable: true });
          }
          return value;
        },
      });
    }
  }

  /**
   * The first time (ms) this run read anything that is different in `next`; Infinity: it never has. A property that only one of the two has,
   * or another order of them, counts as read with the object they belong to: whether a property is there leaves no trace.
   */
  firstDifference(next: Playbook): number {
    return this.quietly(() => this.#compare(this.book as unknown as Node, next as unknown as Node, 0));
  }

  #compare(a: Node, b: Node, read: number): number {
    const at = this.#at.get(a)!, keys = Object.keys(a), others = Object.keys(b);
    let first = keys.length === others.length && keys.every((k, i) => k === others[i]) ? Infinity : read;
    for (const key of keys) {
      if (!Object.hasOwn(b, key)) continue;
      const va = a[key], vb = b[key], t = at[key] ?? Infinity;
      if (isNode(va) && isNode(vb) && Array.isArray(va) === Array.isArray(vb)) first = Math.min(first, this.#compare(va, vb, t));
      else if (!Object.is(va, vb)) first = Math.min(first, t);
    }
    return first;
  }
}
