// What the tactics page (runs.ts) and its simulator workers (simWorker.ts) say to each other.

import type { Frame, SimulateOptions, Summary } from "../engine/recording.ts";
import type { StreamEvent } from "../engine/stream.ts";

/** The options of a run without its rotations: they are large, and go along only when they change. */
export type RunOptions = Omit<SimulateOptions, "rotations">;

interface Ask {
  id: number;
  options: RunOptions;
  /** Kept by the worker for the next requests too. */
  rotations?: SimulateOptions["rotations"];
  /** The version of what this boss's runs depend on (`<boss>:<hash>`, tools/run-versions.ts), for the store of finished runs (runCache.ts); null: no store. */
  version: string | null;
}

export type ToWorker =
  /** Play this. `t`: the moment looked at. */
  | ({ type: "run"; t: number } & Ask)
  /** Another moment is looked at. */
  | { type: "look"; t: number }
  /** One whole fight, its summary only. */
  | ({ type: "summary" } & Ask)
  /** One whole fight into the store, if it is not there. */
  | ({ type: "store" } & Ask);

export type FromWorker =
  /**
   * The run itself: put in from `firstFrame` and `firstEvent` on; it is right up to `at` (ms). `summary`: of what is played, when it is new;
   * `done`: it is over. `ms`: what it took so far; null: from the store.
   */
  | { type: "slice"; id: number; firstFrame: number; frames: Frame[]; firstEvent: number; events: StreamEvent[]; at: number; summary: Summary | null; done: boolean; ms: number | null }
  /** A look ahead: frames that stand in until the run itself has come there. */
  | { type: "preview"; id: number; firstFrame: number; frames: Frame[] }
  | { type: "summary"; id: number; summary: Summary }
  | { type: "stored"; id: number }
  | { type: "error"; id: number; message: string };
