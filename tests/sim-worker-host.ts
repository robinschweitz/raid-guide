// The tactics editor's simulator (src/tactics/simWorker.ts) in a Node worker, for tests/sim-worker.test.ts: a web worker's messages, and as much
// of IndexedDB as src/tactics/runCache.ts asks for. As in the browser, a transaction is over once its thread has come to rest with nothing asked.

import { parentPort } from "node:worker_threads";

type Handler = (() => void) | null;
class Request<T> { result!: T; onsuccess: Handler = null; onerror: Handler = null; }
const databases = new Map<string, Map<string, Map<string, unknown>>>();

function transaction(stores: Map<string, Map<string, unknown>>) {
  let open = 0;
  const change = { oncomplete: null as Handler, onerror: null as Handler, onabort: null as Handler, objectStore };
  const settle = (): void => { setImmediate(() => { if (open === 0) { change.oncomplete?.(); change.oncomplete = null; } }); };
  function asked<T>(answer: () => T): Request<T> {
    const request = new Request<T>();
    open++;
    setImmediate(() => { request.result = answer(); request.onsuccess?.(); open--; settle(); });
    return request;
  }
  function objectStore(name: string) {
    const rows = stores.get(name)!;
    return {
      get: (key: string) => asked(() => structuredClone(rows.get(key))), getKey: (key: string) => asked(() => (rows.has(key) ? key : undefined)),
      put: (value: unknown, key: string) => { const kept = structuredClone(value); return asked(() => { rows.set(key, kept); return key; }); },
      delete: (key: string) => asked(() => { rows.delete(key); }),
      getAll: () => asked(() => [...rows.values()].map((v) => structuredClone(v))), getAllKeys: () => asked(() => [...rows.keys()]),
    };
  }
  settle();
  return change;
}

const indexedDB = {
  open(name: string) {
    const fresh = !databases.has(name), stores = databases.get(name) ?? new Map<string, Map<string, unknown>>();
    databases.set(name, stores);
    const request = Object.assign(new Request(), { onupgradeneeded: null as Handler });
    request.result = { createObjectStore: (each: string) => { stores.set(each, new Map()); }, transaction: () => transaction(stores), close() {}, onversionchange: null };
    setImmediate(() => { if (fresh) request.onupgradeneeded?.(); request.onsuccess?.(); });
    return request;
  },
  deleteDatabase: (name: string) => { databases.delete(name); },
};

Object.assign(globalThis, {
  indexedDB,
  postMessage: (message: unknown) => { parentPort!.postMessage(message); },
  addEventListener: (type: string, heard: (event: { data: unknown }) => void) => { if (type === "message") parentPort!.on("message", (data: unknown) => { heard({ data }); }); },
});
await import("../src/tactics/simWorker.ts");
parentPort!.postMessage({ type: "ready" });
