// The closed set of building blocks a boss's phase triggers are written in (docs/superpowers/specs/
// 2026-11-21-boss-module-design.md §3; the owner's decision 2: triggers as data). Each reads the boss
// and the world at this moment; spells, timers and counters are named by the boss module, and a name
// it does not declare is an error, never false.

import type { BossModule } from "./boss.ts";
import type { RunState, Unit, World } from "./types.ts";
import { hasAura } from "./combat.ts";
import { inWorld } from "./world.ts";

export type Condition =
  /** The boss casts this spell (a cast with a cast time, until it goes off). */
  | { casting: string }
  /** The boss holds this aura. */
  | { aura: string }
  /** The boss's timer fires within this many seconds ("lead": the phase's lead); never when not scheduled. */
  | { timer: string; within: "lead" | number }
  /** A unit of this kind stands. */
  | { alive: string }
  /** The boss's health is below this percentage. */
  | { hpBelow: number }
  /** A count the module keeps, below and/or at least a value. */
  | { counter: string; below?: number; atLeast?: number }
  /** This aura left the boss at most this many seconds ago (kept by trackEnded). */
  | { ended: string; within: number }
  /** The fight has begun. */
  | { engaged: true }
  | { all: readonly Condition[] }
  | { any: readonly Condition[] }
  | { not: Condition };

export interface ConditionContext {
  world: World;
  run: RunState;
  boss: Unit;
  module: BossModule;
  /** The phase's lead (s), for `within: "lead"`. */
  lead: number;
}

function named<T>(module: BossModule, table: Readonly<Record<string, T>>, name: string, what: string): T {
  const value = table[name];
  if (value === undefined) throw new Error(`boss module "${module.id}" has no ${what} "${name}"`);
  return value;
}

export function holds(c: Condition, ctx: ConditionContext): boolean {
  const { world, run, boss, module } = ctx;
  if ("all" in c) return c.all.every((each) => holds(each, ctx));
  if ("any" in c) return c.any.some((each) => holds(each, ctx));
  if ("not" in c) return !holds(c.not, ctx);
  if ("casting" in c) return boss.cast?.spell === named(module, module.spells, c.casting, "spell");
  if ("aura" in c) return hasAura(boss, named(module, module.spells, c.aura, "spell"));
  if ("timer" in c) {
    const id = named(module, module.timers, c.timer, "timer");
    const timer = boss.ai.timers?.find((each) => each.id === id);
    if (!timer) return false;
    return Math.max(0, timer.at - world.time) <= (c.within === "lead" ? ctx.lead : c.within) * 1000;
  }
  if ("alive" in c) return inWorld(world).some((u) => u.kind === c.alive && u.alive);
  if ("hpBelow" in c) return (boss.hp / boss.maxHp) * 100 < c.hpBelow;
  if ("counter" in c) {
    const value = named(module, module.counters, c.counter, "counter")(world, boss);
    return (c.below === undefined || value < c.below) && (c.atLeast === undefined || value >= c.atLeast);
  }
  if ("ended" in c) {
    const at = run.auraEnded[c.ended];
    return at !== undefined && world.time <= at + c.within * 1000;
  }
  return world.combatStart !== null;
}

/** The aura names a module's `ended` conditions read (looked up once per module). */
const endedNames = new WeakMap<BossModule, readonly string[]>();

function collect(c: Condition, into: Set<string>): void {
  if ("all" in c) c.all.forEach((each) => collect(each, into));
  else if ("any" in c) c.any.forEach((each) => collect(each, into));
  else if ("not" in c) collect(c.not, into);
  else if ("ended" in c) into.add(c.ended);
}

/** Each step: when an aura an `ended` condition names leaves the boss, the time it left (RunState.auraEnded). */
export function trackEnded(world: World, run: RunState, boss: Unit, module: BossModule): void {
  let names = endedNames.get(module);
  if (!names) {
    const found = new Set<string>();
    for (const trigger of module.triggers) collect(trigger.when, found);
    names = [...found];
    endedNames.set(module, names);
  }
  for (const name of names) {
    const on = hasAura(boss, named(module, module.spells, name, "spell"));
    if (run.auraOn[name] && !on) run.auraEnded[name] = world.time;
    run.auraOn[name] = on;
  }
}
