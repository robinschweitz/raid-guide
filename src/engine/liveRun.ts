// A run the tactics editor changes while it looks at it (26 Dec 2026): the same fight recording.ts simulate plays, frame for frame, played in
// slices, with the world kept every KEEP ms. After a change of the playbook it goes on from the last kept world before the run first read what
// changed (bookReads.ts), not from its start. A preview plays only the seconds round a moment from the world kept shortly before it: what stands
// there after a change made long before that moment is only known once the run itself has come so far.

import { BookReads, type ReadTimes } from "./bookReads.ts";
import { bossOf } from "./bosses/index.ts";
import { boss as findBoss } from "./director.ts";
import type { Playbook } from "./playbook.ts";
import { endAfter, frameOf, summarise, type Frame, type SimulateOptions, type Summary } from "./recording.ts";
import { buildScenario, runBook, systemsFor } from "./scenario.ts";
import type { StreamEvent } from "./stream.ts";
import type { World } from "./types.ts";
import { fightOver, restore, run, snapshot, type System } from "./world.ts";

/** How far apart the kept worlds lie (ms). */
export const KEEP = 10_000;

/** A world kept, without its playbook and its events (`log`'s first `events`: a run's events are only ever added to). */
export interface Kept {
  time: number;
  world: World;
  log: readonly StreamEvent[];
  events: number;
  frames: number;
  bossAt: { x: number; y: number } | null;
  end: number;
  over: "boss" | "raid" | null;
}

/** A finished run put away (runCache.ts): its kept worlds have no log of their own, `events` is it. */
export interface PutAway { frames: Frame[]; events: StreamEvent[]; summary: Summary; reads: ReadTimes; kept: Omit<Kept, "log">[] }

/** What a slice played: frames and events to put in from these indices on; `at`: how far the run is; `summary`: at its end. */
export interface Slice { firstFrame: number; frames: Frame[]; firstEvent: number; events: StreamEvent[]; at: number; summary: Summary | null }

function keepOf(world: World, at: Pick<Kept, "frames" | "bossAt" | "end" | "over">): Kept {
  const { events, playbook: _playbook, ...rest } = world;
  return { time: world.time, world: snapshot({ ...rest, events: [] } as World), log: events, events: events.length, ...at };
}

/** The world of a kept one, with this playbook. */
function woken(kept: Kept, book: Playbook): World {
  const world = restore(kept.world);
  world.events = kept.log.slice(0, kept.events);
  world.playbook = book;
  return world;
}

/** The options besides the playbook, as text: a run with others is another run. */
export const others = ({ playbook: _playbook, ...rest }: SimulateOptions): string => JSON.stringify(rest);

export class LiveRun {
  #options: SimulateOptions;
  #world!: World;
  #systems!: readonly System[];
  #reads!: BookReads;
  #frames: Frame[] = [];
  #kept: Kept[] = [];
  /** The worlds kept by the run before its last change, later than it is now: for previews only. */
  #stale: Kept[] = [];
  /** The world `approach` left before the moment looked at: for previews only. */
  #base: Kept | null = null;
  #bossAt: { x: number; y: number } | null = null;
  #end = 0;
  #over: "boss" | "raid" | null = null;
  #summary: Summary | null = null;
  /** The run put away that this one was woken from, while it has not played since: its world stands before its end. */
  #woken: PutAway | null = null;
  /** What `slice` has handed out. */
  #sentFrames = 0;
  #sentEvents = 0;

  /** `away`: the finished run of these options, put away before; it is not played again. */
  constructor(options: SimulateOptions, away?: PutAway) {
    this.#options = options;
    if (away) this.#wake(options, away); else this.#build(options);
  }

  #wake(options: SimulateOptions, away: PutAway): void {
    this.#systems = systemsFor(bossOf(options.playbook.boss), { scenes: options.scenes === true && options.start === "pull" });
    this.#frames = away.frames;
    this.#kept = away.kept.map((k) => ({ ...k, log: away.events }));
    this.#reads = BookReads.from(runBook(options.playbook, options.difficulty), away.reads, () => this.#world.time);
    // The world stands where the last one was kept; the run is over, so nothing plays it on.
    const last = this.#kept.at(-1)!;
    this.#world = woken(last, this.#reads.book);
    this.#bossAt = last.bossAt;
    this.#end = last.end;
    this.#over = last.over;
    this.#summary = away.summary;
    this.#woken = away;
    this.#sentFrames = this.#frames.length;
    this.#sentEvents = away.events.length;
  }

  /** The finished run for putting away; null while it plays, or when it was woken itself and has not played since. */
  putAway(): PutAway | null {
    if (!this.#summary || this.#woken) return null;
    return { frames: this.#frames.slice(), events: this.#world.events.slice(), summary: this.#summary, reads: this.#reads.times(), kept: this.#kept.map(({ log: _log, ...rest }) => rest) };
  }

  get at(): number { return this.#summary ? this.#frames.at(-1)!.t : this.#world.time; }
  get done(): boolean { return this.#summary !== null; }
  get frames(): readonly Frame[] { return this.#frames; }
  get events(): readonly StreamEvent[] { return this.#woken ? this.#woken.events : this.#world.events; }
  get summary(): Summary | null { return this.#summary; }
  get reads(): BookReads { return this.#reads; }

  #build(options: SimulateOptions): void {
    let reads: BookReads | null = null;
    const { world, systems } = buildScenario({
      seed: options.seed, start: options.start, difficulty: options.difficulty, profile: options.profile, playbook: options.playbook,
      ...(options.casters === false ? { casters: false } : {}), ...(options.consumables ? { consumables: true } : {}), ...(options.scenes ? { scenes: true } : {}), ...(options.rotations ? { rotations: options.rotations } : {}),
      onBook: (book, made) => { reads = new BookReads(book, () => made.time); },
    });
    this.#world = world;
    this.#systems = systems;
    this.#reads = reads!;
    // The clock reads the world the run has now (a restored one is another object).
    this.#reads = this.#watched(this.#reads, this.#reads.quietly(() => structuredClone(this.#reads.book)), 0);
    this.#world.playbook = this.#reads.book;
    this.#bossAt = null;
    this.#over = null;
    this.#end = options.seconds * 1000;
    this.#summary = null;
    this.#frames = [frameOf(this.#world)];
    this.#kept = [];
    this.#sentFrames = this.#sentEvents = 0;
    this.#keep();
  }

  #watched(reads: BookReads, book: Playbook, until: number): BookReads {
    return new BookReads(book, () => this.#world.time, { reads, until });
  }

  #keep(): void { this.#kept.push(keepOf(this.#world, { frames: this.#frames.length, bossAt: this.#bossAt, end: this.#end, over: this.#over })); }

  /** When (ms) the run first read what this playbook has different (bookReads.ts); Infinity: never. */
  differsFrom(playbook: Playbook): number { return this.#reads.firstDifference(runBook(playbook, this.#options.difficulty)); }

  /**
   * Takes changed options into the run. Returns the time (ms) the run goes on from: its present time when nothing it has read is different,
   * else that of a kept world, or null when it had to be built again.
   */
  change(options: SimulateOptions): number | null {
    const same = others(options) === others(this.#options);
    const book = runBook(options.playbook, options.difficulty);
    const first = same ? this.#reads.firstDifference(book) : 0;
    this.#options = options;
    if (first === Infinity) {
      this.#reads = this.#watched(this.#reads, book, this.at);
      this.#world.playbook = this.#reads.book;
      if (this.#summary && !this.#woken) this.#summary = this.#measure();
      return this.at;
    }
    let last = this.#kept.length - 1;
    while (last >= 0 && this.#kept[last]!.time >= first) last--;
    // A preview of another mode or seed would be another fight.
    if (!same) { this.#stale = []; this.#base = null; }
    else {
      const gone = this.#kept.slice(last + 1), until = gone.at(-1)?.time ?? -1;
      this.#stale = [...gone, ...this.#stale.filter((k) => k.time > until)];
    }
    this.#woken = null;
    if (last < 0) { this.#build(options); return null; }
    const from = this.#kept[last]!;
    this.#kept.length = last + 1;
    this.#reads = this.#watched(this.#reads, book, from.time);
    this.#world = woken(from, this.#reads.book);
    this.#frames.length = from.frames;
    this.#bossAt = from.bossAt;
    this.#end = from.end;
    this.#over = from.over;
    this.#summary = null;
    this.#sentFrames = Math.min(this.#sentFrames, from.frames);
    this.#sentEvents = Math.min(this.#sentEvents, from.events);
    return from.time;
  }

  /** Plays one frame's time on (recording.ts simulate's loop). */
  #advance(): void {
    const world = this.#world, every = this.#every;
    run(world, Math.min(every, this.#end - world.time), this.#systems);
    if (!this.#bossAt && world.combatStart !== null && world.time >= world.combatStart + 10000) this.#bossAt = { ...findBoss(world)!.pos };
    this.#frames.push(frameOf(this.#world));
    if (this.#options.toEnd && !this.#over && (this.#over = fightOver(world)) || this.#end === Infinity) this.#end = endAfter(world, this.#end);
    if (world.time >= this.#end) this.#summary = this.#measure();
    else if (world.time % KEEP === 0) { this.#keep(); while (this.#stale[0] && this.#stale[0].time <= world.time) this.#stale.shift(); }
  }

  /** The summary of the run so far; its reads of the playbook are not the run's. */
  #measure(): Summary { return this.#reads.quietly(() => summarise(this.#world, this.#options.playbook, this.#bossAt)); }
  soFar(): Summary { return this.#summary ?? this.#measure(); }

  /** Plays on until `enough` says so (asked after each frame) or the run is over. */
  play(enough: () => boolean): void { while (!this.#summary) { this.#advance(); if (enough()) break; } }

  /** `play`, and then what is new since the last slice. */
  slice(enough: () => boolean): Slice {
    this.play(enough);
    const slice: Slice = {
      firstFrame: this.#sentFrames, frames: this.#frames.slice(this.#sentFrames), firstEvent: this.#sentEvents, events: this.events.slice(this.#sentEvents),
      at: this.at, summary: this.#summary,
    };
    this.#sentFrames = this.#frames.length;
    this.#sentEvents = this.events.length;
    return slice;
  }

  /**
   * The seconds round `t` with this playbook, from the newest world kept at least `lead` ms before it (of this run, else of the run before its
   * last change). Null when none lies near: then the run itself is there as soon.
   */
  preview(playbook: Playbook, t: number, lead: number): Preview | null {
    const from = this.#before(t, lead);
    return from && t - from.time <= lead + KEEP ? new Preview(woken(from, runBook(playbook, this.#options.difficulty)), this.#systems, from.frames, this.#every) : null;
  }

  get #every(): number { return this.#options.every ?? 250; }
  #before(t: number, lead: number): Kept | null {
    let best: Kept | null = null;
    for (const k of [...this.#stale, ...this.#kept, ...(this.#base ? [this.#base] : [])]) if (k.time <= Math.max(0, t - lead) && (!best || k.time >= best.time)) best = k;
    return best;
  }

  /**
   * Gets ready for previews round `t`: a world of this run `lead` ms before it, played from the kept one before that. Null when there is one, or
   * the run has not come there; else the steps to it, for the caller to play in slices.
   */
  approach(t: number, lead: number): Approach | null {
    const to = Math.floor((t - lead) / this.#every) * this.#every, from = this.#before(t, lead);
    if (!from || to - from.time < this.#every || this.at < to) return null;
    const reads = this.#reads, world = woken(from, reads.quietly(() => structuredClone(reads.book)));
    return {
      play: (enough) => {
        while (world.time < to) { run(world, Math.min(this.#every, to - world.time), this.#systems); if (enough()) break; }
        if (world.time < to) return false;
        // The run was changed meanwhile: this is another's world.
        if (this.#reads === reads) this.#base = keepOf(world, { frames: to / this.#every + 1, bossAt: from.bossAt, end: from.end, over: from.over });
        return true;
      },
    };
  }
}

/** LiveRun.approach: plays on until `enough` says so; true once it is there. */
export interface Approach { play(enough: () => boolean): boolean }

/** A preview's play: the same steps as a run's, nothing of it kept. */
export class Preview {
  readonly #world: World;
  readonly #systems: readonly System[];
  readonly #every: number;
  #next: number;

  constructor(world: World, systems: readonly System[], firstFrame: number, every: number) {
    this.#world = world;
    this.#systems = systems;
    this.#next = firstFrame;
    this.#every = every;
  }
  get at(): number { return this.#world.time; }
  slice(enough: () => boolean): { firstFrame: number; frames: Frame[] } {
    const firstFrame = this.#next, frames: Frame[] = [];
    do {
      run(this.#world, this.#every, this.#systems);
      frames.push(frameOf(this.#world));
      this.#next++;
    } while (!enough());
    return { firstFrame, frames };
  }
}
