// Finished runs of the tactics editor, kept in this browser (IndexedDB), so that opening a boss or a mode again shows its fight at once. A run is
// a function of the engine's code and data, the playbook, the rotations and the run's options: all of them are in its key. Nothing here can change
// a result: a run that is not found is played.

import type { PutAway } from "../engine/liveRun.ts";
import type { World } from "../engine/types.ts";

const DB = "wotlk-web-runs", STORE = "runs", USED = "used";
/** The most runs kept, the least recently used go first [I]: some 3 to 8 MB each. */
const MOST = 60;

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
export const unpack = async <T>(data: ArrayBuffer): Promise<T> => decode<T>(await (await through(data, new DecompressionStream("gzip"))).text());

/** What the store holds of a run: its frames and events in pieces, each kept world by itself. */
interface Row { pieces: ArrayBuffer[]; rest: ArrayBuffer; worlds: ArrayBuffer[]; version: string }
type Rest = Omit<PutAway, "frames" | "events" | "kept"> & { kept: Omit<PutAway["kept"][number], "world">[] };
export type Piece = Pick<PutAway, "frames" | "events">;

const asked = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
let opened: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  return opened ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE); request.result.createObjectStore(USED); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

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
  const db = await database(), change = db.transaction([STORE, USED], "readwrite"), runs = change.objectStore(STORE), used = change.objectStore(USED);
  runs.put({ pieces, rest, worlds, version } satisfies Row, key);
  used.put({ at: Date.now(), version }, key);
  // Runs of another engine are of no use any more, then the oldest go.
  const [keys, marks] = await Promise.all([asked(used.getAllKeys()), asked(used.getAll() as IDBRequest<{ at: number; version: string }[]>)]);
  const old = keys.map((k, i) => ({ k, ...marks[i]! })).sort((a, b) => b.at - a.at).filter((r, i) => r.version !== version || i >= MOST);
  for (const { k } of old) { runs.delete(k); used.delete(k); }
}

/** Whether a run is put away. */
export async function hasRun(key: string): Promise<boolean> {
  return (await asked((await database()).transaction(USED).objectStore(USED).getKey(key))) !== undefined;
}

/** A run put away, or null: `show` gets its frames and events in their order as they are read, before the worlds are. */
export async function getRun(key: string, show: (piece: Piece, rest: Pick<PutAway, "summary">) => void): Promise<PutAway | null> {
  const db = await database();
  const row = await asked(db.transaction(STORE).objectStore(STORE).get(key) as IDBRequest<Row | undefined>);
  if (!row) return null;
  const rest = await unpack<Rest>(row.rest), pieces: Piece[] = [], worlds: World[] = [];
  for (const p of row.pieces) { const piece = await unpack<Piece>(p); pieces.push(piece); show(piece, rest); }
  for (const w of row.worlds) worlds.push(await unpack<World>(w));
  db.transaction(USED, "readwrite").objectStore(USED).put({ at: Date.now(), version: row.version }, key);
  return { frames: pieces.flatMap((p) => p.frames), events: pieces.flatMap((p) => p.events), summary: rest.summary, reads: rest.reads, kept: rest.kept.map((k, i) => ({ ...k, world: worlds[i]! })) };
}
