// What a run of each boss depends on, as one hash a boss: the tactics editor keeps finished runs under it (src/tactics/runCache.ts), so a run is
// played again when something that could change it has changed, and only then. Used by the dev server (vite.config.ts, GET /__run-versions).
//
// A boss's run is played by the simulator (src/tactics/simWorker.ts) with everything it imports, and by his own folder with what that imports.
// The registry of the bosses is the one file whose imports are not followed for everybody: the engine asks it for the boss of the run alone, and
// what the bosses hang into the engine they hang in by their own id (bosses/index.ts; tests/run-versions.test.ts keeps it so). The playbook, the
// rotations and the run's options are in the run's own key.
//
// A file counts by its code without comments and types. Which files it imports is read generously: every relative path in it that is a file.

import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";

/** A TypeScript file's code without comments and types. */
export type Strip = (code: string, file: string) => Promise<string>;

interface Read { stamp: string; hash: string; imports: string[] }
const REGISTRY = "engine/bosses/index.ts", START = ["tactics/simWorker.ts"];

export class RunVersions {
  readonly #source: string;
  readonly #strip: Strip;
  readonly #read = new Map<string, Read>();

  /** `source`: the folder src. */
  constructor(source: string, strip: Strip) { this.#source = source; this.#strip = strip; }

  async #file(path: string): Promise<Read> {
    const { mtimeMs, size } = await stat(path), stamp = `${mtimeMs}:${size}`, known = this.#read.get(path);
    if (known?.stamp === stamp) return known;
    const raw = await readFile(path), code = path.endsWith(".ts") ? await this.#strip(raw.toString("utf8"), path) : raw;
    const imports: string[] = [];
    if (typeof code === "string") for (const [, to] of code.matchAll(/["'`](\.\.?\/[^"'`]+)["'`]/g)) {
      const file = resolve(dirname(path), to!.replace(/\?.*$/, ""));
      if (await stat(file).then((s) => s.isFile(), () => false)) imports.push(file);
    }
    const read = { stamp, hash: createHash("sha256").update(code).digest("hex"), imports };
    this.#read.set(path, read);
    return read;
  }

  /** These files and all they import, by path; at the registry it stops. */
  async #all(from: readonly string[], into = new Map<string, Read>()): Promise<Map<string, Read>> {
    const registry = resolve(this.#source, REGISTRY);
    for (let next = [...from]; next.length;) {
      const fresh = [...new Set(next)].filter((f) => !into.has(f)), reads = await Promise.all(fresh.map((f) => this.#file(f)));
      fresh.forEach((f, i) => into.set(f, reads[i]!));
      next = fresh.flatMap((f, i) => (f === registry ? [] : reads[i]!.imports));
    }
    return into;
  }

  /** The files a run of each boss depends on, by the name of his folder (his id), without `src/`. */
  async files(): Promise<Record<string, Map<string, string>>> {
    const registry = resolve(this.#source, REGISTRY), folders = dirname(registry), bosses = new Map<string, string>(), others: string[] = [];
    for (const f of (await this.#file(registry)).imports) {
      const [folder, ...rest] = relative(folders, f).replaceAll("\\", "/").split("/");
      if (folder !== ".." && rest.length) bosses.set(folder!, f); else others.push(f);
    }
    const shared = await this.#all([...START.map((f) => resolve(this.#source, f)), registry, ...others]);
    const out: Record<string, Map<string, string>> = {};
    for (const [id, index] of bosses) {
      const all = await this.#all([index], new Map(shared));
      out[id] = new Map([...all].map(([f, r]): [string, string] => [relative(this.#source, f).replaceAll("\\", "/"), r.hash]).sort(([a], [b]) => (a < b ? -1 : 1)));
    }
    return out;
  }

  async versions(): Promise<Record<string, string>> {
    return Object.fromEntries(Object.entries(await this.files()).map(([id, files]) => [id, createHash("sha256").update(JSON.stringify([...files])).digest("hex")]));
  }
}
