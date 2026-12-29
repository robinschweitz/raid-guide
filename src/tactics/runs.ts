// The tactics page's side of the simulator (simWorker.ts): it asks for the fight of the plan as it stands and puts together what comes back. The page
// shows the run up to where it is played, and after that the run before the last change, until the new one has come there.

import type { Frame, Recording, SimulateOptions, Summary } from "../engine/recording.ts";
import type { StreamEvent } from "../engine/stream.ts";
import { getSummary, runKey } from "./runCache.ts";
import type { FromWorker, RunOptions, ToWorker } from "./runMessages.ts";

/** The parts of a run as they come in: the page's half of LiveRun, without the worker, for the tests. */
export class Assembly {
  readonly #boss: string;
  readonly #difficulty: Recording["difficulty"];
  #frames: Frame[] = [];
  #events: StreamEvent[] = [];
  /** The events of the run before the last change, and where the ones after `at` begin. */
  #old: readonly StreamEvent[] = [];
  #ahead: { first: number; frames: Frame[] } | null = null;
  #summary: Summary | null = null;
  at = 0;
  done = false;

  constructor(boss: string, difficulty: Recording["difficulty"]) { this.#boss = boss; this.#difficulty = difficulty; }

  slice(m: { firstFrame: number; frames: readonly Frame[]; firstEvent: number; events: readonly StreamEvent[]; at: number; summary: Summary | null; done: boolean }): void {
    // The run goes back behind what it had: what it had stands in until it is there again.
    if (m.at < this.at) this.#old = [...this.#events, ...this.#later()];
    this.#events.length = m.firstEvent;
    for (const e of m.events) this.#events.push(e);
    for (let i = 0; i < m.frames.length; i++) this.#frames[m.firstFrame + i] = m.frames[i]!;
    this.at = m.at;
    this.done = m.done;
    if (m.summary) this.#summary = m.summary;
    if (m.done) { this.#frames.length = m.firstFrame + m.frames.length; this.#old = []; }
    if (this.#ahead && (m.done || m.at >= this.#ahead.frames.at(-1)!.t)) this.#ahead = null;
  }

  preview(m: { firstFrame: number; frames: Frame[] }): void {
    const a = this.#ahead;
    this.#ahead = a && m.firstFrame === a.first + a.frames.length ? { first: a.first, frames: [...a.frames, ...m.frames] } : { first: m.firstFrame, frames: m.frames };
  }

  /** The old events after `at`. */
  #later(): readonly StreamEvent[] {
    let from = 0, to = this.#old.length;
    while (from < to) { const mid = (from + to) >> 1; if (this.#old[mid]!.t <= this.at) from = mid + 1; else to = mid; }
    return this.#old.slice(from);
  }

  /** Everything to show now, or null before the first frame. */
  recording(): Recording | null {
    if (!this.#frames.length || !this.#summary) return null;
    let frames = this.#frames.slice();
    const a = this.#ahead;
    if (a && a.first <= frames.length) frames = [...frames.slice(0, a.first), ...a.frames, ...frames.slice(a.first + a.frames.length)];
    return { boss: this.#boss, difficulty: this.#difficulty, frames, summary: this.#summary, events: this.#old.length ? [...this.#events, ...this.#later()] : this.#events.slice(), seconds: frames.at(-1)!.t / 1000 };
  }
}

/** What the page hears of its run. `first`: it is another fight than before. */
export interface RunNews { recording: Recording; at: number; done: boolean; ms: number | null; first: boolean; summary: boolean; preview: boolean }

/** A simulator; the page's own starts before the page is there (main.ts), so that both load side by side. */
export const newSimulator = (): Worker => new Worker(new URL("./simWorker.ts", import.meta.url), { type: "module" });

export class Runs {
  readonly #versions: Readonly<Record<string, string>>;
  readonly #worker: Worker;
  /** Workers for whole fights beside the run: the ten seeds, the other modes. */
  readonly #helpers: { worker: Worker; rotations: string; busy: number }[] = [];
  readonly #waiting = new Map<number, { resolve: (summary: Summary | null) => void; reject: (error: Error) => void; done: () => void }>();
  #id = 0;
  /** The first request of the fight shown: what comes for one before it is another's. */
  #since = 0;
  #fight = "";
  #rotations = "";
  #parts: Assembly | null = null;
  #fresh: Assembly | null = null;
  #news: (news: RunNews) => void = () => {};
  #trouble: (message: string) => void = () => {};

  /** `versions`: what each boss's runs depend on, as a hash (tools/run-versions.ts); a boss without one: his finished runs are not kept. */
  constructor(simulator: Worker, versions: Readonly<Record<string, string>>) {
    this.#versions = versions;
    this.#worker = simulator;
    this.#worker.addEventListener("message", (event: MessageEvent<FromWorker>) => {
      const m = event.data;
      if (m.id < this.#since) return;
      if (m.type === "error") { this.#trouble(m.message); return; }
      if (m.type !== "slice" && m.type !== "preview") return;
      const first = this.#fresh !== null;
      const parts = this.#fresh ?? this.#parts!;
      if (m.type === "slice") parts.slice(m); else parts.preview(m);
      const recording = parts.recording();
      if (!recording) return;
      this.#parts = parts;
      this.#fresh = null;
      this.#news({ recording, at: parts.at, done: m.type === "slice" && m.done, ms: m.type === "slice" ? m.ms : 0, first, summary: m.type === "slice" && m.summary !== null, preview: m.type === "preview" });
    });
    this.#worker.addEventListener("error", (event) => this.#trouble(event.message || "the simulator did not start"));
  }

  #version({ playbook: { boss } }: RunOptions): string | null { const hash = this.#versions[boss]; return hash === undefined ? null : `${boss}:${hash}`; }

  /** Who hears of the run: the page of the boss open now (main.ts keeps the simulators from boss to boss). */
  hear(news: (news: RunNews) => void, trouble: (message: string) => void): void { this.#news = news; this.#trouble = trouble; }

  /** Asks for the run of these options; `t`: the moment looked at. */
  play(options: RunOptions, rotations: NonNullable<SimulateOptions["rotations"]>, t: number): void {
    const { playbook, ...rest } = options, fight = JSON.stringify([playbook.boss, rest]), id = ++this.#id;
    if (fight !== this.#fight) { this.#fight = fight; this.#since = id; this.#fresh = new Assembly(playbook.boss, rest.difficulty); }
    const text = JSON.stringify(rotations), changed = text !== this.#rotations;
    this.#rotations = text;
    this.#post(this.#worker, { type: "run", id, options, t, version: this.#version(options), ...(changed ? { rotations } : {}) });
  }

  look(t: number): void { this.#post(this.#worker, { type: "look", t }); }

  /** A whole fight's summary, by a helper; kept, so the same fight is not played twice. */
  async summary(options: RunOptions, rotations: NonNullable<SimulateOptions["rotations"]>): Promise<Summary> {
    // Looked for here: the helpers may be in the middle of a fight.
    const version = this.#version(options);
    const known = version === null ? null : await runKey(version, options, rotations).then(getSummary).catch((error: unknown) => { console.warn("the store of finished runs", error); return null; });
    return known ?? (await this.#help("summary", options, rotations))!;
  }
  /** Plays a fight into the store, by a helper, for when it is asked for. */
  async store(options: RunOptions, rotations: NonNullable<SimulateOptions["rotations"]>): Promise<void> { if (this.#version(options) !== null) await this.#help("store", options, rotations); }

  /** How many fights go side by side: the page, the run and the rest of the computer keep their cores [I]. */
  static readonly HELPERS = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2) - 1));

  #help(type: "summary" | "store", options: RunOptions, rotations: NonNullable<SimulateOptions["rotations"]>): Promise<Summary | null> {
    let helper = this.#helpers.find((h) => h.busy === 0);
    if (!helper && this.#helpers.length < Runs.HELPERS) {
      helper = { worker: newSimulator(), rotations: "", busy: 0 };
      this.#helpers.push(helper);
      helper.worker.addEventListener("message", (event: MessageEvent<FromWorker>) => {
        const m = event.data, one = this.#waiting.get(m.id);
        if (!one) return;
        this.#waiting.delete(m.id);
        one.done();
        if (m.type === "error") one.reject(new Error(m.message)); else one.resolve(m.type === "summary" ? m.summary : null);
      });
    }
    const h = helper ?? this.#helpers.reduce((a, b) => (b.busy < a.busy ? b : a)), id = ++this.#id, text = JSON.stringify(rotations), changed = text !== h.rotations;
    h.busy++;
    h.rotations = text;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject, done: () => { h.busy--; } });
      this.#post(h.worker, { type, id, options, version: this.#version(options), ...(changed ? { rotations } : {}) });
    });
  }

  #post(worker: Worker, message: ToWorker): void { worker.postMessage(message); }
}
