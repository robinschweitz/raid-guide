// Finished runs of the tactics editor, kept in this browser (IndexedDB), so that opening a boss or a mode again shows its fight at once. A run is
// a function of the engine's code and data, the playbook, the rotations and the run's options: all of them are in its key. Nothing here can change
// a result: a run that is not found is played.

import type { PutAway } from "../engine/liveRun.ts";
import type { Summary } from "../engine/recording.ts";
import type { World } from "../engine/types.ts";

const DB = "wotlk-web-fights", STORE = "runs", USED = "used", SUMMARIES = "summaries";
/** How much the runs may take, the least recently used go first [I]: a run has some 3 to 12 MB, so every boss in every mode fits, and as many seeds again. */
const MOST_BYTES = 1.5e9;
/** The most summaries kept (the ten seeds) [I]: some KB each. */
const MOST_SUMMARIES = 3000;

/**
 * What JSON has no word for, as strings that begin with TAG: undefined, a hole in an array, NaN, the infinities, -0, and an object that hangs in
 * two places (as structuredClone keeps it: one object). A string of the run's own never begins with it.
 */
const TAG = "\u0000", SHARED = `${TAG}s`;
type Node = Record<string, unknown>;

export function encode(value: unknown): string {
  // The objects met twice, each with its number.
  const met = new Set<object>(), twice = new Map<object, number>();
  const look = (v: unknown): void => {
    if (typeof v !== "object" || v === null) return;
    if (met.has(v)) { if (!twice.has(v)) twice.set(v, twice.size); return; }
    met.add(v);
    if (!Array.isArray(v)) { const proto: unknown = Object.getPrototypeOf(v); if (proto !== Object.prototype && proto !== null) throw new Error(`a run holds a ${v.constructor.name}, which cannot be put away`); }
    for (const k in v) look((v as Node)[k]);
  };
  look(value);
  const put = new Set<object>();
  const plain = (v: unknown): unknown => {
    if (v === undefined) return `${TAG}u`;
    if (typeof v === "number") return Number.isFinite(v) && !Object.is(v, -0) ? v : `${TAG}n${Object.is(v, -0) ? "-0" : String(v)}`;
    if (typeof v !== "object" || v === null) return v;
    const shared = twice.get(v);
    if (shared !== undefined) { if (put.has(v)) return `${TAG}r${shared}`; put.add(v); }
    let out: unknown;
    if (Array.isArray(v)) { const list: unknown[] = []; for (let i = 0; i < v.length; i++) list.push(i in v ? plain(v[i]) : `${TAG}h`); out = list; }
    else { const o: Node = {}; for (const k of Object.keys(v)) o[k] = plain((v as Node)[k]); out = o; }
    return shared === undefined ? out : { [SHARED]: shared, v: out };
  };
  return JSON.stringify(plain(value));
}

export function decode<T>(text: string): T {
  const value: unknown = JSON.parse(text);
  // Most frames and events have none of these.
  if (!text.includes("\\u0000")) return value as T;
  const shared: unknown[] = [];
  const back = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (!v.startsWith(TAG)) return v;
      return v[1] === "u" ? undefined : v[1] === "r" ? shared[Number(v.slice(2))] : Number(v.slice(2));
    }
    if (typeof v !== "object" || v === null) return v;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { if (v[i] === `${TAG}h`) delete v[i]; else v[i] = back(v[i]); } return v; }
    // Known before its contents are read: it can hang in itself.
    if (SHARED in v) { const inner = (v as Node).v; shared[(v as Node)[SHARED] as number] = inner; back(inner); return inner; }
    for (const k in v) { const w = (v as Node)[k]; if (typeof w === "object" || typeof w === "string") (v as Node)[k] = back(w); }
    return v;
  };
  return back(value) as T;
}

const through = async (data: BodyInit, stream: CompressionStream | DecompressionStream): Promise<Response> => new Response(new Response(data).body!.pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
export const pack = async (value: unknown): Promise<ArrayBuffer> => (await through(encode(value), new CompressionStream("gzip"))).arrayBuffer();
const textOf = async (data: ArrayBuffer): Promise<string> => (await through(data, new DecompressionStream("gzip"))).text();
export const unpack = async <T>(data: ArrayBuffer): Promise<T> => decode<T>(await textOf(data));

/** What the store holds of a run: its frames and events in pieces, each kept world by itself; beside it a mark: when it was last used, and its size. */
interface Row { pieces: ArrayBuffer[]; rest: ArrayBuffer; worlds: ArrayBuffer[]; version: string }
type Rest = Omit<PutAway, "frames" | "events" | "kept"> & { kept: Omit<PutAway["kept"][number], "world">[] };
export type Piece = Pick<PutAway, "frames" | "events">;

const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
/** A write is done when the browser has it, not the disk: the next reader does not wait for the disk, and what a power cut loses is played again. */
const LIGHT: IDBTransactionOptions = { durability: "relaxed" };
interface Mark { at: number; version: string; bytes: number }
let opened: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  return opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      for (const name of [STORE, USED, SUMMARIES]) request.result.createObjectStore(name);
      // The store's first form, one version for all bosses. Not changed in its place: a page still open with it would hold this one up.
      indexedDB.deleteDatabase("wotlk-web-runs");
    };
    request.onsuccess = () => {
      // Another tab with a newer form must not wait for this one.
      request.result.onversionchange = () => { request.result.close(); opened = null; };
      resolve(request.result);
    };
    request.onerror = () => { opened = null; reject(request.error); };
  });
}

/**
 * One access to the store, over when this is: a transaction left open holds up all others, in every worker, until its own thread comes to rest, and a
 * helper plays a whole fight without one.
 */
async function access<T>(names: string[], mode: IDBTransactionMode, work: (stores: IDBObjectStore[]) => Promise<T>): Promise<T> {
  const change = (await database()).transaction(names, mode, LIGHT);
  const over = new Promise<void>((resolve, reject) => { change.oncomplete = () => resolve(); change.onerror = change.onabort = () => reject(change.error ?? new Error("the store of finished runs took nothing")); });
  over.catch(() => {});
  const value = await work(names.map((name) => change.objectStore(name)));
  await over;
  return value;
}

/** Whether what lies under `version` is of the same boss as `now`, but of what has changed since (`<boss>:<hash>`): it is never asked for again. */
export const outdated = (version: string, now: string): boolean => version !== now && version.split(":")[0] === now.split(":")[0];
/** The keys to clear away: the outdated ones, and the least recently used of the rest past the limit. */
export function surplus<K>(rows: readonly ({ key: K } & Mark)[], now: string, most: number): K[] {
  let sum = 0;
  return [...rows].sort((a, b) => b.at - a.at).filter((r) => { if (outdated(r.version, now)) return true; sum += r.bytes; return sum > most; }).map((r) => r.key);
}
const marked = async (store: IDBObjectStore): Promise<({ key: IDBValidKey } & Mark)[]> => {
  const [keys, marks] = await Promise.all([asked(store.getAllKeys()), asked(store.getAll() as IDBRequest<Mark[]>)]);
  return keys.map((key, i) => ({ key, ...marks[i]! }));
};

/** The key of a run: a hash over everything it depends on. */
export async function runKey(version: string, options: unknown, rotations: unknown): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([version, options, rotations])));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function putRun(key: string, version: string, run: PutAway): Promise<void> {
  const frames = 200, pieces: ArrayBuffer[] = [], each = Math.ceil(run.events.length / Math.max(1, Math.ceil(run.frames.length / frames)));
  for (let i = 0; i * frames < run.frames.length; i++) pieces.push(await pack({ frames: run.frames.slice(i * frames, (i + 1) * frames), events: run.events.slice(i * each, (i + 1) * each) } satisfies Piece));
  const worlds: ArrayBuffer[] = [];
  for (const k of run.kept) worlds.push(await pack(k.world));
  const rest = await pack({ summary: run.summary, reads: run.reads, kept: run.kept.map(({ world: _world, ...k }) => k) } satisfies Rest);
  const bytes = [...pieces, ...worlds, rest].reduce((sum, b) => sum + b.byteLength, 0);
  await access([STORE, USED], "readwrite", async ([runs, used]) => {
    runs!.put({ pieces, rest, worlds, version } satisfies Row, key);
    used!.put({ at: Date.now(), version, bytes } satisfies Mark, key);
    for (const k of surplus(await marked(used!), version, MOST_BYTES)) { runs!.delete(k); used!.delete(k); }
  });
}

/** Whether a run is put away. */
export const hasRun = async (key: string): Promise<boolean> => (await access([USED], "readonly", ([used]) => asked(used!.getKey(key)))) !== undefined;

/**
 * A run put away, or null: `show` gets its frames and events in their order as they are read. Its worlds are only for playing on after a change and
 * take longer than all the rest: they come when asked for; null when `stop` says that nobody wants them any more.
 */
export async function getRun(key: string, show: (piece: Piece, rest: Pick<PutAway, "summary">) => void): Promise<Omit<PutAway, "kept"> & { whole(stop: () => boolean): Promise<PutAway | null> } | null> {
  const row = await access([STORE], "readonly", ([runs]) => asked(runs!.get(key) as IDBRequest<Row | undefined>));
  if (!row) return null;
  // Unzipped side by side, read one after the other.
  const texts = row.pieces.map(textOf);
  for (const t of texts) t.catch(() => {});
  const rest = await unpack<Rest>(row.rest), pieces: Piece[] = [];
  for (const t of texts) { const piece = decode<Piece>(await t); pieces.push(piece); show(piece, rest); }
  // That it was used is noted by the way: nobody waits for it.
  access([USED], "readwrite", async ([used]) => { const mark = await asked(used!.get(key) as IDBRequest<Mark | undefined>); if (mark) used!.put({ ...mark, at: Date.now() } satisfies Mark, key); }).catch(() => {});
  const run = { frames: pieces.flatMap((p) => p.frames), events: pieces.flatMap((p) => p.events), summary: rest.summary, reads: rest.reads };
  return {
    ...run,
    whole: async (stop) => {
      const worlds: World[] = [];
      for (const w of row.worlds) { if (stop()) return null; worlds.push(await unpack<World>(w)); }
      return { ...run, kept: rest.kept.map((k, i) => ({ ...k, world: worlds[i]! })) };
    },
  };
}

/** A fight's summary alone (the ten seeds): put away, and found again. */
export const putSummary = (key: string, version: string, summary: Summary): Promise<void> => access([SUMMARIES], "readwrite", async ([store]) => {
  store!.put({ at: Date.now(), version, bytes: 1, text: encode(summary) }, key);
  for (const k of surplus(await marked(store!), version, MOST_SUMMARIES)) store!.delete(k);
});
export async function getSummary(key: string): Promise<Summary | null> {
  const row = await access([SUMMARIES], "readonly", ([store]) => asked(store!.get(key) as IDBRequest<{ text: string } | undefined>));
  return row ? decode<Summary>(row.text) : null;
}
