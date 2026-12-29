// The tactics editor's simulator, off the page's thread (26 Dec 2026): one run (engine/liveRun.ts), played in short slices so that a new request
// is heard at once. After a change the seconds round the moment looked at come first (a preview, from a world kept shortly before it), then the run
// goes on from where the change begins to matter. A finished run is put away (runCache.ts) and comes back from there.

import { LiveRun, others, type Approach, type Preview, type PutAway } from "../engine/liveRun.ts";
import { simulate, type SimulateOptions } from "../engine/recording.ts";
import { getRun, hasRun, putRun, putSummary, runKey } from "./runCache.ts";
import type { FromWorker, RunOptions, ToWorker } from "./runMessages.ts";

/** A run asked for, always with the rotations it was asked with: a finished one is put away long after others have come. */
type RunRequest = Extract<ToWorker, { type: "run" }>;

/** A preview begins this long before the moment looked at: the bots have to walk to the spot [I]. */
const LEAD = 4000;
/** And goes on this long after it, for the playback. */
const AFTER = 2000;
/** How long one slice plays, how often the page hears of the run and of its summary, and how long nothing is asked before a run is put away (ms). */
const SLICE = 20, SEND = 120, SUMMARY = 1000, IDLE = 400;

const send = (message: FromWorker): void => { postMessage(message); };
const problem = (id: number, error: unknown): void => { console.error(error); send({ type: "error", id, message: String(error instanceof Error ? error.message : error) }); };
const storeTrouble = (error: unknown): void => console.warn("the store of finished runs", error);

/** Lets the messages in that came meanwhile (a timer would wait 4 ms). */
const channel = new MessageChannel();
let breathed: (() => void) | null = null;
channel.port1.onmessage = () => { const go = breathed; breathed = null; go?.(); };
const breathe = (): Promise<void> => new Promise((resolve) => { breathed = resolve; channel.port2.postMessage(null); });

/** The rotations the page sent last: it sends them only when they change. */
let rotations: SimulateOptions["rotations"];
const whole = (r: Pick<RunRequest, "options" | "rotations">): SimulateOptions => ({ ...r.options, ...(r.rotations ? { rotations: r.rotations } : {}) });

let run: LiveRun | null = null;
/** The newest request not looked at yet, the one whose preview plays, and the one the run plays. */
let waiting: RunRequest | null = null, next: RunRequest | null = null, request: RunRequest | null = null;
let preview: Preview | null = null, approach: Approach | null = null;
/** The moment looked at, and whether the worlds before it are ready for a preview. */
let look = 0, ready = false;
let playing = false, sentAt = 0, summaryAt = 0, began = 0;
/** Finished runs on their way into the store: they are written when nothing is asked. */
const left: { away: PutAway; request: RunRequest }[] = [];
/** The run, once finished, is kept as it is before another takes its place or a change goes into it (undo finds it in the store). */
function leave(): void {
  if (!run?.done || !request || request.version === null) return;
  const away = run.putAway();
  if (away) left.push({ away, request });
}
/** The finished run of these options that is not written yet (a copy: a run goes on changing its lists). */
function leftOf(r: RunRequest): PutAway | null {
  const text = JSON.stringify(r.options), one = left.find((l) => l.request.rotations === r.rotations && l.request.version === r.version && JSON.stringify(l.request.options) === text);
  return one ? { ...one.away, frames: one.away.frames.slice(), events: one.away.events.slice(), kept: one.away.kept.slice() } : null;
}
let wake: (() => void) | null = null;

/** What the run has new, to the page. */
function report(first = false): void {
  const now = performance.now(), slice = run!.slice(() => true), sum = first || run!.done || now - summaryAt >= SUMMARY;
  if (sum) summaryAt = now;
  send({ type: "slice", id: request!.id, firstFrame: slice.firstFrame, frames: slice.frames, firstEvent: slice.firstEvent, events: slice.events, at: slice.at, summary: sum ? run!.soFar() : null, done: run!.done, ms: now - began });
  sentAt = now;
}

/** Another fight (or the first): from the store, or from its start. */
async function open(r: RunRequest): Promise<void> {
  leave();
  run = null;
  request = r;
  if (r.version !== null) {
    let frames = 0, events = 0;
    const here = leftOf(r);
    if (here) {
      run = new LiveRun(whole(r), here);
      send({ type: "slice", id: r.id, firstFrame: 0, frames: here.frames, firstEvent: 0, events: here.events, at: run.at, summary: here.summary, done: true, ms: null });
      return;
    }
    const away = await getRun(await runKey(r.version, r.options, r.rotations), (piece, rest) => {
      if (waiting) return;
      send({ type: "slice", id: r.id, firstFrame: frames, frames: piece.frames, firstEvent: events, events: piece.events, at: piece.frames.at(-1)!.t, summary: rest.summary, done: false, ms: null });
      frames += piece.frames.length;
      events += piece.events.length;
    }).catch((error: unknown) => { storeTrouble(error); return null; });
    if (away) {
      // A request that came while it was read finds the page without a part of it.
      const again = waiting !== null;
      send({ type: "slice", id: r.id, firstFrame: again ? 0 : away.frames.length, frames: again ? away.frames : [], firstEvent: again ? 0 : away.events.length, events: again ? away.events : [], at: away.frames.at(-1)!.t, summary: away.summary, done: true, ms: null });
      // The page has all it shows. To play on after a change the run needs its worlds, unless another fight is asked for meanwhile.
      const all = await away.whole(() => waiting !== null && !sameFight(waiting.options, r.options)).catch((error: unknown) => { storeTrouble(error); return null; });
      if (all) run = new LiveRun(whole(r), all);
      return;
    }
  }
  run = new LiveRun(whole(r));
  playing = true;
  report(true);
}

const sameFight = (a: RunOptions, b: RunOptions): boolean => others(a) === others(b) && a.playbook.boss === b.playbook.boss;

/** A new request: its preview, when the change reaches back before the moment looked at. */
async function take(r: RunRequest): Promise<void> {
  preview = null;
  look = r.t;
  if (run && request && sameFight(r.options, request.options)) {
    let from: number;
    // A playbook no run can read (a rule half written) leaves the run as it is.
    try { from = run.differsFrom(r.options.playbook); } catch (error) { next = null; problem(r.id, error); return; }
    if (from <= look + AFTER) preview = run.preview(r.options.playbook, look, LEAD);
    next = r;
    return;
  }
  next = null;
  ready = playing = false;
  began = performance.now();
  await open(r);
}

/** The change itself goes into the run; a plan played before (undo) comes from the store. */
async function go(r: RunRequest): Promise<void> {
  next = null;
  ready = false;
  began = performance.now();
  if (r.version !== null && (r.rotations !== request!.rotations || run!.differsFrom(r.options.playbook) !== Infinity)) {
    await writing;
    if (leftOf(r) || await hasRun(await runKey(r.version, r.options, r.rotations)).catch((error: unknown) => { storeTrouble(error); return false; })) { playing = false; await open(r); return; }
  }
  leave();
  run!.change(whole(r));
  request = r;
  playing = !run!.done;
  report(true);
}

async function store(): Promise<void> {
  leave();
  for (;;) {
    const one = left.shift();
    if (!one) return;
    const key = await runKey(one.request.version!, one.request.options, one.request.rotations);
    if (!(await hasRun(key))) await putRun(key, one.request.version!, one.away);
  }
}
/** The store being written now, if it is. */
let writing: Promise<void> = Promise.resolve();

async function step(): Promise<void> {
  // A preview under way comes to its moment before the next place of a dragged spot is looked at: else none ever would.
  if (waiting && !(preview && preview.at < look)) { const r = waiting; waiting = null; await take(r); return; }
  const until = performance.now() + SLICE, late = () => performance.now() >= until;
  if (preview) {
    const p = preview, part = p.slice(() => late() || p.at === Math.ceil(look / 250) * 250 || p.at >= look + AFTER);
    send({ type: "preview", id: next!.id, firstFrame: part.firstFrame, frames: part.frames });
    if (p.at >= look + AFTER) preview = null;
    return;
  }
  if (next) { await go(next); return; }
  if (run && !ready && run.at >= look) {
    approach ??= run.approach(look, LEAD);
    if (!approach || approach.play(late)) { approach = null; ready = true; }
    return;
  }
  if (run && playing) {
    run.play(late);
    if (run.done) playing = false;
    if (run.done || performance.now() - sentAt >= SEND) report();
    return;
  }
  const timer = setTimeout(() => { writing = writing.then(store).catch(storeTrouble); }, IDLE);
  await new Promise<void>((resolve) => { wake = resolve; });
  clearTimeout(timer);
}

/** The errands of the page's helpers: whole fights, one after the other. */
async function errand(message: Extract<ToWorker, { type: "summary" | "store" }>, own: SimulateOptions["rotations"]): Promise<void> {
  const options = { ...message.options, ...(own ? { rotations: own } : {}) };
  if (message.type === "summary") {
    // Whether it is known already the page has looked (runs.ts summary).
    const { summary } = simulate(options), { version } = message;
    send({ type: "summary", id: message.id, summary });
    if (version !== null) await putSummary(await runKey(version, message.options, own), version, summary).catch(storeTrouble);
    return;
  }
  if (message.version !== null) {
    const key = await runKey(message.version, message.options, own);
    if (!(await hasRun(key))) {
      const one = new LiveRun(options);
      one.play(() => false);
      await putRun(key, message.version, one.putAway()!);
    }
  }
  send({ type: "stored", id: message.id });
}
let errands = Promise.resolve();

addEventListener("message", (event: MessageEvent<ToWorker>) => {
  const message = event.data;
  if (message.type !== "look" && message.rotations) rotations = message.rotations;
  if (message.type === "summary" || message.type === "store") {
    const own = rotations;
    errands = errands.then(() => errand(message, own)).catch((error: unknown) => problem(message.id, error));
    return;
  }
  if (message.type === "look") { if (message.t !== look) { look = message.t; ready = false; approach = null; } } else { waiting = { ...message, ...(rotations ? { rotations } : {}) }; approach = null; }
  const go = wake;
  wake = null;
  go?.();
});

const asked = (): number => (next ?? request)?.id ?? 0;
void (async () => {
  for (;;) {
    try { await step(); } catch (error) {
      problem(asked(), error);
      preview = null; approach = null; next = null; request = null; playing = false;
      // What a failed step leaves is no run to go on from.
      run = null;
    }
    await breathe();
  }
})();
