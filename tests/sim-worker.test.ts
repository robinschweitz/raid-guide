// The tactics editor's simulator with its store of finished runs (src/tactics/simWorker.ts, runCache.ts): what was played once comes back from the
// store, each run under what it was played with.

import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import type { Playbook } from "../src/engine/playbook.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { FromWorker, RunOptions, ToWorker } from "../src/tactics/runMessages.ts";
import type { SimulateOptions } from "../src/engine/recording.ts";

const playbook = JSON.parse(readFileSync(new URL("../server/playbooks/marrowgar.json", import.meta.url), "utf8")) as Playbook;
const options = (seed: number): RunOptions => ({ profile: "rising-gods", consumables: true, playbook, seed, start: "pull", difficulty: "10n", seconds: 25 });

test("a finished run comes back from the store under the rotations it was played with, not under those that came after it", async () => {
  const worker = new Worker(new URL("./sim-worker-host.ts", import.meta.url));
  try {
    await once(worker, "message");
    let id = 0;
    const play = async (seed: number, rotations?: SimulateOptions["rotations"]): Promise<{ stored: boolean; events: string }> => {
      const events: unknown[] = [], mine = ++id;
      const done = new Promise<boolean>((resolve, reject) => {
        const heard = (m: FromWorker): void => {
          if (m.id !== mine) return;
          if (m.type === "error") { worker.off("message", heard); reject(new Error(m.message)); return; }
          if (m.type !== "slice") return;
          events.length = m.firstEvent;
          events.push(...m.events);
          if (m.done) { worker.off("message", heard); resolve(m.ms === null); }
        };
        worker.on("message", heard);
      });
      worker.postMessage({ type: "run", id: mine, options: options(seed), t: 0, version: "marrowgar:test", ...(rotations ? { rotations } : {}) } satisfies ToWorker);
      return { stored: await done, events: JSON.stringify(events) };
    };
    // Left alone for a moment, it writes what is finished.
    const rest = (): Promise<void> => sleep(1500);
    const idle: SimulateOptions["rotations"] = Object.fromEntries(Object.entries(ROTATIONS).map(([spec, r]) => [spec, spec.startsWith("mage") ? { ...r, entries: [] } : r]));
    // Another seed between them: each of these is asked for as another fight.
    const usual = await play(1, ROTATIONS), other = await play(2), without = await play(1, idle);
    assert.deepEqual([usual.stored, other.stored, without.stored], [false, false, false]);
    assert.notEqual(usual.events, without.events);
    // And the same fight with the rotations changed and changed back, before anything was written.
    const back = await play(1, structuredClone(ROTATIONS));
    await rest();
    await play(2);
    const usualAgain = await play(1);
    await play(2, idle);
    const withoutAgain = await play(1);
    assert.equal(back.events, usual.events);
    assert.deepEqual([usualAgain.stored, withoutAgain.stored], [true, true]);
    assert.equal(usualAgain.events, usual.events);
    assert.equal(withoutAgain.events, without.events);
  } finally { await worker.terminate(); }
});
