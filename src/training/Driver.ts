// Runs the engine in real time: the page's frames hand it elapsed wall time, it advances in whole
// 50 ms steps (an accumulator), and it can pause. The engine itself never reads a clock.

import { step, type System } from "../engine/world.ts";
import type { World } from "../engine/types.ts";

export class Driver {
  readonly world: World;
  readonly systems: readonly System[];
  paused = false;
  /** 1 is real time; the training's slow motion and fast forward later. */
  speed = 1;
  #pending = 0;
  /** How long (ms of the world) after its last step the frame is. */
  get ahead(): number { return this.#pending; }
  /** Wall time (performance.now) of the last engine step, for interpolation. */
  lastStepAt = 0;
  /** Runs before each step: the page writes the player's input into the world here. */
  beforeStep: ((world: World) => void) | undefined;

  constructor(world: World, systems: readonly System[]) {
    this.world = world;
    this.systems = systems;
  }

  /** Advances by `elapsedMs` of wall time; returns the number of steps taken. */
  advance(elapsedMs: number, now: number): number {
    if (this.paused) return 0;
    this.#pending += Math.min(elapsedMs, 250) * this.speed;
    let steps = 0;
    while (this.#pending >= this.world.step) {
      this.#pending -= this.world.step;
      this.beforeStep?.(this.world);
      step(this.world, this.systems);
      steps++;
    }
    if (steps) this.lastStepAt = now;
    return steps;
  }
}
