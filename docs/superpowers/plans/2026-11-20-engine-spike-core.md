# Engine spike, part 1: the headless Marrowgar engine — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lord Marrowgar's fight runs in our own TypeScript engine without a screen.
- Ten units: nine bots plus a scripted Blood Death Knight tank.
- Positions follow today's playbook (`server/playbooks/marrowgar.json`).
- It runs deterministically from a seed, ×100 or faster, and can rewind from snapshots.
- AzerothCore's rules are reproduced and cited.

**Architecture:**
- `src/engine/` is pure TypeScript: no DOM, no Node APIs, plain serialisable state.
- One `World` advances in fixed 50 ms steps; every random choice comes from one seeded generator in the state.
- The engine emits a typed stream of events: the run log, and later the client's only input.
- The boss is a port of `boss_lord_marrowgar.cpp`.
- Bots get their spots from a port of the module's director (`PlanFor`/`TriggerHolds`) and act through simple output models (damage, healing, threat).
- `tools/sim.ts` runs scenarios and batches from the terminal.

**Status (20 Nov 2026): done.** 29 engine tests pass; the batches are recorded in docs/NIGHT-REPORT.md.
Deviations from the text below:
- Systems are passed to `run(world, ms, systems)` instead of a global registry, so their order is visible.
- `buildScenario` returns `{ world, systems }`.
- `victim(world, unit)` takes the world.
- The move event names a charge's `target`.
- Physical damage on players is scaled by role (`physicalTaken`, [I]).
- `tools/spell-dump.ts` reads the Marrowgar spells from Spell.dbc. It found Bone Spike Graveyard's 3 s cast and Coldflame's 3 s ground patches.

**Tech stack:** TypeScript run directly by Node 24 (`node file.ts`); tests with `node --test`. No new dependencies.

**Scope:** This is part 1 of the spike (docs/TRAINING-DESIGN.md §8, decision 13). It covers go/no-go criteria 1–5:
1. the same seed gives an identical log;
2. a 30 s scenario runs headless in under 0.3 s;
3. a 10 s rewind works;
4. the 22.25 yd chase cut, the 23 yd aggro range and the charge and Coldflame targeting rules are reproduced;
5. storm timing and checks fall within the AzerothCore spread.

Part 2 (the HUD, the 3D view fed by the stream, the playable Death Knight) is a separate plan, written after this one passes.

**Sources (cite in comments):**
- `.pb-build/src/server/scripts/Northrend/IcecrownCitadel/boss_lord_marrowgar.cpp` (AC Marrowgar);
- `.pb-build/src/server/game/Movement/MovementGenerators/TargetedMovementGenerator.cpp` (chase cut);
- `.pb-build/src/server/game/Entities/Creature/Creature.cpp` (`GetAggroRange`, `:1952`);
- `server/mod-wotlk-training/src/MarrowgarTraining.cpp` (director, `PlanFor`, `TriggerHolds`);
- AC world DB: `creature_template` 36612 (HealthModifier 500, DamageModifier 112, BaseAttackTime 1000, speed_run 1.21429) and `creature_classlevelstats` level 83 class 1 (basehp2 13945, damage_exp2 177.074).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/rng.ts` | Seeded random generator (mulberry32) whose state lives in the world |
| `src/engine/geometry.ts` | 2D vectors, distance, angle, move-towards |
| `src/engine/types.ts` | `World`, `Unit`, `Aura`, `Timer`, `Area` (all plain data) |
| `src/engine/stream.ts` | `StreamEvent` union and the `emit` helper |
| `src/engine/timers.ts` | EventMap equivalent on world time: schedule with ranges, repeat, cancel, time until |
| `src/engine/world.ts` | `createWorld`, `addUnit`, `step`, `snapshot`, `restore`; runs the systems in order |
| `src/engine/movement.ts` | Point moves, chase with AzerothCore's cut, charges |
| `src/engine/combat.ts` | Threat, melee swings, damage, healing, death, aggro range |
| `src/engine/bosses/marrowgar.ts` | The boss sheet (ids, numbers, sources) and AI, ported from AC |
| `src/engine/director.ts` | Port of the module's playbook director (v2 playbook) |
| `src/engine/bots.ts` | Bot output models and reactions (Disengage) |
| `src/engine/scenario.ts` | Building a run: roster, start points (pull, storm, spikes), seed, difficulty |
| `tools/sim.ts` | CLI: one run or a batch, a JSONL log, timing, summary |
| `tests/engine-*.test.ts` | One test file per module plus the acceptance tests |

Engine rules for every file:
- No `Math.random`, `Date` or `performance` inside `src/engine/`. Time is `world.time` (ms); randomness is `world.rng`.
- State is plain objects and arrays, no class instances and no `Map`, so `structuredClone` is a snapshot.
- Iteration order is the order of the `world.units` array; never iterate object keys for decisions.

---

### Task 1: Seeded random generator

**Files:**
- Create: `src/engine/rng.ts`
- Test: `tests/engine-rng.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng, next, range, pick, shuffle } from "../src/engine/rng.ts";

test("the same seed gives the same sequence, and the state is plain data", () => {
  const a = createRng(7), b = createRng(7);
  const xs = [next(a), next(a), next(a)], ys = [next(b), next(b), next(b)];
  assert.deepEqual(xs, ys);
  assert.ok(xs.every((x) => x >= 0 && x < 1));
  const copy = structuredClone(a);
  assert.equal(next(copy), next(a));
});

test("range is inclusive of both ends in ms steps, pick and shuffle use the generator", () => {
  const r = createRng(1);
  for (let i = 0; i < 1000; i++) { const v = range(r, 45000, 50000); assert.ok(v >= 45000 && v <= 50000 && Number.isInteger(v)); }
  assert.equal(pick(createRng(3), ["a", "b", "c"]), pick(createRng(3), ["a", "b", "c"]));
  assert.deepEqual(shuffle(createRng(4), [1, 2, 3, 4, 5]), shuffle(createRng(4), [1, 2, 3, 4, 5]));
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/engine-rng.test.ts`
Expected: FAIL, cannot find module `../src/engine/rng.ts`.

- [ ] **Step 3: Implement**

```ts
// The engine's only source of randomness: mulberry32, its state a plain object in the world, so a
// snapshot carries it and the same seed replays the same run.
export interface Rng { s: number }

export function createRng(seed: number): Rng { return { s: seed >>> 0 }; }

/** A float in [0, 1). */
export function next(rng: Rng): number {
  rng.s = (rng.s + 0x6d2b79f5) >>> 0;
  let t = rng.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** An integer in [min, max], as AzerothCore's urand and EventMap ranges. */
export function range(rng: Rng, min: number, max: number): number {
  return min + Math.floor(next(rng) * (max - min + 1));
}

export function pick<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(next(rng) * items.length)]!;
}

/** Fisher–Yates on a copy. */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next(rng) * (i + 1)); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out;
}
```

- [ ] **Step 4: Run it and see it pass.** Run `node --test tests/engine-rng.test.ts`. Expected: PASS.

### Task 2: Geometry, types and the stream

**Files:**
- Create: `src/engine/geometry.ts`, `src/engine/types.ts`, `src/engine/stream.ts`
- Test: `tests/engine-geometry.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { dist, angleTo, moveTowards } from "../src/engine/geometry.ts";

test("distance, angle and a capped step towards a point", () => {
  assert.equal(dist({ x: 0, y: 0 }, { x: 3, y: 4 }), 5);
  assert.equal(angleTo({ x: 0, y: 0 }, { x: 0, y: 1 }), Math.PI / 2);
  assert.deepEqual(moveTowards({ x: 0, y: 0 }, { x: 10, y: 0 }, 4), { x: 4, y: 0 });
  assert.deepEqual(moveTowards({ x: 0, y: 0 }, { x: 3, y: 0 }, 4), { x: 3, y: 0 });
});
```

- [ ] **Step 2: Run it and see it fail** (module not found).

- [ ] **Step 3: Implement.** `geometry.ts`:

```ts
export interface Vec { x: number; y: number }
export const dist = (a: Vec, b: Vec): number => Math.hypot(b.x - a.x, b.y - a.y);
export const angleTo = (a: Vec, b: Vec): number => Math.atan2(b.y - a.y, b.x - a.x);
export function moveTowards(from: Vec, to: Vec, step: number): Vec {
  const d = dist(from, to);
  if (d <= step) return { x: to.x, y: to.y };
  return { x: from.x + ((to.x - from.x) / d) * step, y: from.y + ((to.y - from.y) / d) * step };
}
export const add = (a: Vec, angle: number, distance: number): Vec => ({ x: a.x + Math.cos(angle) * distance, y: a.y + Math.sin(angle) * distance });
```

`types.ts`:

```ts
import type { Rng } from "./rng.ts";
import type { Vec } from "./geometry.ts";
import type { StreamEvent } from "./stream.ts";

export type Role = "tank" | "healer" | "melee" | "ranged" | "hunter";
export type Kind = "player" | "boss" | "coldflame" | "spike";

/** A pending timed event of an AI, as AzerothCore's EventMap: due at world time `at`. */
export interface Timer { id: number; at: number }

export interface Aura { spell: number; until: number; source: number }

export interface Unit {
  id: number;                 // stable index-like id, also the stream's unit id
  kind: Kind;
  name: string;
  role?: Role;                // players
  cls?: string;               // "deathknight", "mage", … for the bots' models and taunts
  level: number;
  pos: Vec;
  facing: number;
  combatReach: number;        // AzerothCore UNIT_FIELD_COMBATREACH
  runSpeed: number;           // yards per second
  hp: number;
  maxHp: number;
  alive: boolean;
  target: number | null;      // unit id
  move: { kind: "none" } | { kind: "point"; to: Vec; speed: number; id: number } | { kind: "chase"; target: number };
  threat: number[];           // boss only: threat by unit id (index = id)
  auras: Aura[];
  cast: { spell: number; until: number; target: number | null } | null;
  swingAt: number;            // next melee swing time
  ai: Record<string, unknown>; // AI's own plain state (timers, flags)
}

export interface World {
  time: number;               // ms since the run's world was created
  step: number;               // ms per step (50)
  rng: Rng;
  units: Unit[];
  events: StreamEvent[];      // this run's stream so far
  difficulty: "10n" | "10h" | "25n" | "25h";
  combatStart: number | null;
}
```

`stream.ts`:

```ts
import type { Vec } from "./geometry.ts";
import type { World } from "./types.ts";

// The engine's typed stream (decision 8): the run log, the replay, and later the client's only input.
export type StreamEvent =
  | { t: number; e: "spawn"; unit: number; name: string; kind: string; pos: Vec; hp: number }
  | { t: number; e: "move"; unit: number; to: Vec; speed: number }
  | { t: number; e: "stop"; unit: number; pos: Vec }
  | { t: number; e: "cast"; unit: number; spell: number; target: number | null; ms: number }
  | { t: number; e: "spell"; unit: number; spell: number; target: number | null; at?: Vec }
  | { t: number; e: "aura"; unit: number; spell: number; on: boolean; source: number }
  | { t: number; e: "damage"; source: number; unit: number; spell: number; amount: number }
  | { t: number; e: "heal"; source: number; unit: number; spell: number; amount: number }
  | { t: number; e: "death"; unit: number }
  | { t: number; e: "combat"; on: boolean }
  | { t: number; e: "stage"; stage: string }
  | { t: number; e: "say"; unit: number; text: number };

export function emit(world: World, event: Omit<StreamEvent, "t">): void {
  world.events.push({ t: world.time, ...event } as StreamEvent);
}
```

- [ ] **Step 4: Run it and see it pass.**

### Task 3: Timers (AzerothCore's EventMap on world time)

**Files:**
- Create: `src/engine/timers.ts`
- Test: `tests/engine-timers.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRng } from "../src/engine/rng.ts";
import { schedule, due, repeat, cancel, timeUntil } from "../src/engine/timers.ts";

test("schedule with a range, run in due order, repeat and cancel", () => {
  const timers: { id: number; at: number }[] = [];
  const rng = createRng(1);
  schedule(timers, rng, 0, 5, 45000, 50000);  // EVENT_WARN_BONE_STORM 45–50 s
  schedule(timers, rng, 0, 3, 5000);          // EVENT_SPELL_COLDFLAME 5 s
  assert.ok(timeUntil(timers, 0, 5)! >= 45000 && timeUntil(timers, 0, 5)! <= 50000);
  assert.equal(due(timers, 4999), null);
  assert.equal(due(timers, 5000), 3);
  repeat(timers, rng, 5000, 3, 5000);
  assert.equal(timeUntil(timers, 5000, 3), 5000);
  cancel(timers, 5);
  assert.equal(timeUntil(timers, 0, 5), null);
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement**

```ts
import { range, type Rng } from "./rng.ts";
import type { Timer } from "./types.ts";

// AzerothCore's EventMap (src/common/Utilities/EventMap.h) on world time: ScheduleEvent with a range
// (urand between min and max), Repeat, CancelEvent, GetTimeUntilEvent, ExecuteEvent (the earliest
// due one first; ties in scheduling order, as its multimap).
export function schedule(timers: Timer[], rng: Rng, now: number, id: number, min: number, max = min): void {
  const at = now + (max > min ? range(rng, min, max) : min);
  let i = timers.length;
  while (i > 0 && timers[i - 1]!.at > at) i--;
  timers.splice(i, 0, { id, at });
}
export const repeat = schedule;
export function cancel(timers: Timer[], id: number): void {
  for (let i = timers.length - 1; i >= 0; i--) if (timers[i]!.id === id) timers.splice(i, 1);
}
/** The next due event's id (removed), or null. */
export function due(timers: Timer[], now: number): number | null {
  if (!timers.length || timers[0]!.at > now) return null;
  return timers.shift()!.id;
}
export function timeUntil(timers: Timer[], now: number, id: number): number | null {
  const t = timers.find((each) => each.id === id);
  return t ? t.at - now : null;
}
```

- [ ] **Step 4: Run it and see it pass.**

### Task 4: World, step loop, snapshot and restore

**Files:**
- Create: `src/engine/world.ts`
- Test: `tests/engine-world.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run, snapshot, restore } from "../src/engine/world.ts";

test("fixed steps advance time; a snapshot restores an identical future", () => {
  const w = createWorld({ seed: 9, difficulty: "10n" });
  addUnit(w, { kind: "player", name: "A", pos: { x: 0, y: 0 } });
  run(w, 1000);
  assert.equal(w.time, 1000);
  const snap = snapshot(w);
  run(w, 5000);
  const tail = JSON.stringify(w.events.filter((e) => e.t > 1000));
  const back = restore(snap);
  run(back, 5000);
  assert.equal(JSON.stringify(back.events.filter((e) => e.t > 1000)), tail);
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement.** `world.ts` creates the world, adds units with defaults, and runs `step` in a loop. `step` calls the systems in a fixed order: AI (boss, director and bots), casts, auras, movement, combat. This task registers them as hooks so later tasks plug in.

```ts
import { createRng } from "./rng.ts";
import type { Unit, World } from "./types.ts";
import { emit } from "./stream.ts";
import type { Vec } from "./geometry.ts";

export type System = (world: World) => void;
const systems: System[] = [];
/** Systems run every step in registration order; registration happens at module load (deterministic). */
export function registerSystem(system: System): void { systems.push(system); }

export function createWorld(options: { seed: number; difficulty: World["difficulty"] }): World {
  return { time: 0, step: 50, rng: createRng(options.seed), units: [], events: [], difficulty: options.difficulty, combatStart: null };
}

export function addUnit(world: World, init: Partial<Unit> & { kind: Unit["kind"]; name: string; pos: Vec }): Unit {
  const unit: Unit = {
    id: world.units.length, level: 80, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1, maxHp: 1, alive: true,
    target: null, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {}, ...init,
  };
  world.units.push(unit);
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind: unit.kind, pos: { ...unit.pos }, hp: unit.hp });
  return unit;
}

export function step(world: World): void {
  world.time += world.step;
  for (const system of systems) system(world);
}

export function run(world: World, ms: number): void {
  const end = world.time + ms;
  while (world.time < end) step(world);
}

export const snapshot = (world: World): World => structuredClone(world);
export const restore = (snap: World): World => structuredClone(snap);
```

- [ ] **Step 4: Run it and see it pass.**

### Task 5: Movement with AzerothCore's chase cut, and the aggro range

**Files:**
- Create: `src/engine/movement.ts`, `src/engine/combat.ts` (aggro part)
- Test: `tests/engine-movement.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import "../src/engine/movement.ts";
import { aggroRange, meleeRange } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";

test("a boss chasing a standing tank stops at the sum of the hitboxes plus contact (22.25 yd)", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Lord Marrowgar", level: 83, pos: { x: -401.4, y: 2211.1 }, combatReach: 20.25, runSpeed: 8.5 });
  const tank = addUnit(w, { kind: "player", name: "Tank", pos: { x: -350, y: 2211.1 } });
  boss.move = { kind: "chase", target: tank.id };
  run(w, 10000);
  assert.ok(Math.abs(dist(boss.pos, tank.pos) - 22.25) < 0.01);
});

test("melee range and aggro range as AzerothCore computes them", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25 });
  const p = addUnit(w, { kind: "player", name: "P", level: 80, pos: { x: 0, y: 0 } });
  assert.ok(Math.abs(meleeRange(boss, p) - (20.25 + 1.5 + 4 / 3)) < 1e-9);
  assert.equal(aggroRange(boss, p), 23);
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement.** In `movement.ts`:
- **Point moves:** each step, move `speed * step/1000` towards `to`. On arrival, emit `stop`, set `move` to none, and call `onArrive(world, unit, id)` (the boss's MovementInform, id 1337).
- **Chase:** cite `TargetedMovementGenerator.cpp:253-256` and `:189`.
  - Chase range is the sum of the two combat reaches.
  - The boss starts moving when farther than melee range (reach sum + 4/3, `Unit::GetMeleeRange`).
  - It moves towards the target and stops at `CONTACT_DISTANCE (0.5) + chaseRange` from the target's position.
- Emit `move` when a move starts or its target changes, and `stop` when it ends.
- Register as a system.

In `combat.ts`:

```ts
// Unit::GetMeleeRange: max(combat reach sum + 4/3, NOMINAL_MELEE_RANGE 5).
export const meleeRange = (a: Unit, b: Unit): number => Math.max(a.combatReach + b.combatReach + 4 / 3, 5);
// Creature::GetAggroRange (Creature.cpp): detection range 20 (creature_template.detection_range default)
// minus the level difference (player's level minus the creature's), capped 5..45, measured centre to
// centre (Creature.cpp:1952 IsWithinDistInMap without radii). 23 yd for level 83 against level 80.
export const aggroRange = (creature: Unit, player: Unit): number => Math.min(45, Math.max(5, 20 - (player.level - creature.level)));
```

- [ ] **Step 4: Run it and see it pass.**

### Task 6: Combat: threat, melee swings, damage, healing, death

**Files:**
- Modify: `src/engine/combat.ts`
- Test: `tests/engine-combat.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { addThreat, victim, dealDamage } from "../src/engine/combat.ts";

test("the boss attacks the highest threat; damage kills at 0 and emits death", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "B", level: 83, pos: { x: 0, y: 0 }, combatReach: 20.25, hp: 1000, maxHp: 1000 });
  const a = addUnit(w, { kind: "player", name: "A", pos: { x: 5, y: 0 }, hp: 100, maxHp: 100 });
  const b = addUnit(w, { kind: "player", name: "B2", pos: { x: 6, y: 0 }, hp: 100, maxHp: 100 });
  addThreat(boss, a, 10); addThreat(boss, b, 20);
  assert.equal(victim(boss), b.id);
  dealDamage(w, a, b, 0, 150);
  assert.equal(b.alive, false);
  assert.ok(w.events.some((e) => e.e === "death" && e.unit === b.id));
  assert.equal(victim(boss), a.id);
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement** `addThreat`, `victim` (the highest threat among living units; ties go to the earlier id), `dealDamage` (clamps at 0; emits `damage` and `death`; a dead unit's threat is removed) and `heal`.

  The boss's melee swing: every `BaseAttackTime` (1000 ms) against its victim when within melee range, for the boss sheet's melee damage. Cite AC `Unit::AttackerStateUpdate`; the value is from the sheet.

- [ ] **Step 4: Run it and see it pass.**

### Task 7: Marrowgar's sheet and AI (port of boss_lord_marrowgar.cpp)

**Files:**
- Create: `src/engine/bosses/marrowgar.ts`
- Test: `tests/engine-marrowgar.test.ts`

- [ ] **Step 1: Write the failing tests** (each is one AzerothCore rule):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import { spawnMarrowgar, MARROWGAR } from "../src/engine/bosses/marrowgar.ts";
import { addThreat } from "../src/engine/combat.ts";

function room(seed = 1) {
  const w = createWorld({ seed, difficulty: "10n" });
  const boss = spawnMarrowgar(w);
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: -424.4, y: 2211.3 }, hp: 50000, maxHp: 50000 });
  const far = addUnit(w, { kind: "player", name: "Far", role: "ranged", pos: { x: -390, y: 2179.3 }, hp: 30000, maxHp: 30000 });
  const near = addUnit(w, { kind: "player", name: "Near", role: "melee", pos: { x: -406.2, y: 2211.3 }, hp: 30000, maxHp: 30000 });
  addThreat(boss, tank, 1000);
  return { w, boss, tank, far, near };
}

test("health is basehp2 13945 × HealthModifier 500 (10N)", () => {
  const { boss } = room();
  assert.equal(boss.maxHp, 6972500);
});

test("Bone Storm: warning cast 45–50 s after the pull, storm 3.05 s later, lasting 20 s in 10-man", () => {
  const { w } = room(3);
  run(w, 60000);
  const cast = w.events.find((e) => e.e === "cast" && e.spell === MARROWGAR.spells.boneStorm)!;
  assert.ok(cast.t >= 45000 && cast.t <= 50050);
  const on = w.events.find((e) => e.e === "aura" && e.spell === MARROWGAR.spells.boneStorm && e.on)!;
  assert.ok(on.t - cast.t >= 3000 && on.t - cast.t <= 3100);
});

test("the first charge goes to the farthest player inside the room who is not his victim", () => {
  const { w, far } = room(5);
  run(w, 60000);
  const charge = w.events.find((e) => e.e === "move" && e.unit === 0 && e.speed === 25)!;
  assert.deepEqual(charge.to, far.pos);
});

test("Coldflame picks a random target outside his model, not impaled; the tank only when nobody is outside", () => {
  const { w, far, near } = room(11);
  run(w, 5100);
  const flame = w.events.find((e) => e.e === "spell" && e.spell === MARROWGAR.spells.coldflame)!;
  // Near stands 4.6 yd behind him (inside 20.25), Far 37 yd away: only Far is outside his model.
  assert.equal(flame.target, far.id);
  assert.notEqual(flame.target, near.id);
});
```

- [ ] **Step 2: Run them and see them fail.**

- [ ] **Step 3: Implement**, citing `boss_lord_marrowgar.cpp` line by line:
- **Sheet:** spells 69055/69076/69057/69140/72705/69065 and the timers (Reset, l.113–129). Health 13945 × 500. Melee from damage_exp2 177.074 × DamageModifier 112, as a per-swing figure (an AC ~approximation, flagged [I]). Run speed 7 × 1.21429. Combat reach 20.25. Home (-401.4, 2211.1).
- **Engage:** `EVENT_ENABLE_BONE_SLICE` 10 s, `EVENT_SPELL_BONE_SPIKE_GRAVEYARD` 10–15 s, `EVENT_SPELL_COLDFLAME` 5 s, `EVENT_WARN_BONE_STORM` 45–50 s, `EVENT_ENRAGE` 10 min.
- **No new events while casting:** `UNIT_STATE_CASTING` (l.165).
- **Coldflame (l.183, spell script l.487–519):**
  - Target: `SelectTarget(Random, 0, -1)`, i.e. units farther than his object size (combat reach) and not impaled. If there are none, a random threat target.
  - It spawns a `coldflame` unit at his position plus half his object size towards the target, facing that way. The unit steps 5 yd every 450 ms (npc_coldflame l.327–360) and lasts 12 s.
  - It damages players within 3 yd (SpellInfoCorrections 69146 radius 3) once per step it passes.
- **Bone Spike Graveyard (l.175, spell l.537–571):**
  - 1 spike in 10-man and 3 in 25-man.
  - Candidates: alive, not the victim, not one of the last three Bone Slice targets, not impaled; shuffled with the world rng.
  - Each target gets the `Impaled` aura and a `spike` unit (hp from the sheet) that frees it on death.
  - Repeat 15–20 s. During Bone Storm only on heroic.
- **Bone Storm (l.191–249):**
  - Warn: cast 69076, 3 s; repeat 90–95 s; `EVENT_BEGIN_BONE_STORM` after 3050 ms.
  - Begin: the aura for 20 000 / 30 000 ms (RAID_MODE); `EVENT_BONE_STORM_MOVE` now; end after duration + 1.
  - Move: if a charge is under way, retry in 1 ms (here: the next step); else repeat 5 s. Pick by `BoneStormMoveTargetSelector`: players within 175 yd, x ≤ −337, not the victim, the farthest (random of the top 2 in 25-man). Charge at 25 yd/s to the target's position at that moment, id 1337.
  - Arrival (MovementInform 1337): Coldflame Bone Storm, four flames on the world diagonals π/4 + i·π/2, starting 2.5 yd out (l.583–600).
  - End: back to chasing the victim, Bone Slice again after 10 s, and spikes rescheduled to 15–20 s on normal.
- **Enrage:** at 10 min, an aura that multiplies his damage.
- **Run controls:** a `start` option schedules `EVENT_WARN_BONE_STORM` at 5 s or `EVENT_SPELL_BONE_SPIKE_GRAVEYARD` at 5 s. This is the module's start recipe, also in the boss sheet as data.

- [ ] **Step 4: Run them and see them pass.**

### Task 8: The director (port of the module's playbook logic)

**Files:**
- Create: `src/engine/director.ts`
- Test: `tests/engine-director.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));

test("a storm start puts everyone on the spots of 'storm-soon' and the off tank takes charge 1 (NH)", () => {
  const w = buildScenario({ seed: 7, start: "storm", difficulty: "10n", playbook });
  const ot = w.units.find((u) => u.ai.slot === "ot")!;
  run(w, 20000);
  const charge = w.events.find((e) => e.e === "move" && e.unit === 0 && e.speed === 25)!;
  assert.deepEqual(charge.to, ot.pos);
  assert.ok(w.events.some((e) => e.e === "stage" && e.stage === "storm-soon-nh"));
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement.** Port from `MarrowgarTraining.cpp`, citing the function names, with the stage latch the design asks for (§2.2: two ticks, 1 s minimum; edge triggers at once):
- `ActivePhase`, `TriggerHolds`: countdown, pull, storm-soon (lead), storm-cast, storm-first, storm, after-storm, spikes, normal; difficulty filtering.
- `Assign`: slots by role, index and name in a stable order.
- `PlanFor`'s placement modes: fixed, boss, spread, stay, same, same-phase, pull, plus holdBoss with the one-walk rule and tolerance.
- `ReactToCharge`: Disengage at `reactDistance`.

  The director runs every 200 ms as a system, writes each bot's order to `unit.ai.order = { spot, leash, why }`, and emits `stage` on a change.

### Task 9: Bots (output models) and the scenario builder

**Files:**
- Create: `src/engine/bots.ts`, `src/engine/scenario.ts`
- Test: `tests/engine-scenario.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));

test("a pull from the gate: countdown 10 s, taunt at 0 from just outside 23 yd, boss within 2 yd of his spot", () => {
  const w = buildScenario({ seed: 3, start: "pull", difficulty: "10n", playbook });
  run(w, 25000);
  const boss = w.units[0]!;
  const spot = { x: playbook.middle[0], y: playbook.middle[1] };
  assert.ok(Math.hypot(boss.pos.x - spot.x, boss.pos.y - spot.y) < 2.5);
  assert.ok(w.events.some((e) => e.e === "combat" && e.on && e.t >= 10000 && e.t <= 13000));
});
```

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement.**
- **Roster:** the AC raid composition (`Composition` in the module): Blood DK and Prot Paladin tanks, Holy Priest and Resto Shaman healers, a Frost Mage, an MM Hunter, a Combat Rogue, an Affliction Warlock, a Frost DK and a Balance Druid.
- **Bot output model per role:** damage per second on their target while in range (melee 5 yd plus reach, ranged 30 yd plus reach), healing per second on the lowest-health member in 40 yd, threat factor (tanks ×5). The figures are in one table in `bots.ts`, flagged [I] until calibrated against AzerothCore runs.
- **Movement:** bots walk to `ai.order.spot` at 7 yd/s when farther than `leash`. They step out of Coldflame (3 yd) like playerbots' "avoid aoe".
- **Taunt** at the pull: the first tank slot's member.
- **Start points:**
  - `pull`: the gate rows, a 10 s countdown, the pull spot (aggro range + 0.5 from his spot towards the entrance), taunt at 0.
  - `storm`/`spikes`: everyone on their planned spot, a 3 s countdown.

  All of this mirrors `StartCountdown`/`PlaceForStart`/`BeginWhenReady` in the module.

### Task 10: Acceptance: determinism, speed, rewind, AzerothCore spread

**Files:**
- Create: `tools/sim.ts`
- Test: `tests/engine-acceptance.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, snapshot, restore } from "../src/engine/world.ts";

const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));
const log = (w: { events: unknown[] }) => JSON.stringify(w.events);

test("criterion 1: the same seed gives an identical log", () => {
  const a = buildScenario({ seed: 42, start: "pull", difficulty: "10n", playbook }); run(a, 120000);
  const b = buildScenario({ seed: 42, start: "pull", difficulty: "10n", playbook }); run(b, 120000);
  assert.equal(log(a), log(b));
});

test("criterion 2: a 30 s scenario runs headless in under 0.3 s", () => {
  const w = buildScenario({ seed: 1, start: "storm", difficulty: "10n", playbook });
  const t0 = performance.now(); run(w, 30000);
  assert.ok(performance.now() - t0 < 300, `took ${(performance.now() - t0).toFixed(0)} ms`);
});

test("criterion 3: rewinding 10 s replays the same future", () => {
  const w = buildScenario({ seed: 5, start: "storm", difficulty: "10h", playbook });
  run(w, 20000);
  const snap = snapshot(w);
  run(w, 10000);
  const back = restore(snap); run(back, 10000);
  assert.equal(log(back), log(w));
});
```

Criterion 4 is the movement and Marrowgar tests above. Criterion 5 is checked by `tools/sim.ts --batch 20 --start pull --seconds 120`. It prints, over 20 seeds, the first Bone Storm cast time (min, median, max), charge 1's target slot, the boss's distance from his spot after the pull, and Coldflame hits on the stack. These are compared with the AzerothCore numbers in docs/NIGHT-REPORT.md: storm 45–50 s, charge 1 to the off tank in NH and to the hunter in HC, boss ≤ 2.5 yd off his spot after the pull.

- [ ] **Step 2: Run it and see it fail.**

- [ ] **Step 3: Implement `tools/sim.ts`.**
- Arguments: `--seed N`, `--batch N`, `--start pull|storm|spikes`, `--difficulty 10n|10h`, `--seconds N`, `--out file.jsonl`.
- It builds the scenario, runs it, writes the stream as JSONL, and prints wall time, the speed factor and the summary above.

- [ ] **Step 4: Run all engine tests, the typecheck and a batch:**

```
node --test "tests/engine-*.test.ts"
npm run typecheck
node tools/sim.ts --batch 20 --start pull --seconds 120
node tools/sim.ts --batch 20 --start storm --difficulty 10h --seconds 40
```

Expected: all pass; the batches show storm 45–50 s, charge 1 to the planned slot in 20 of 20, ×100 or more.

- [ ] **Step 5:** Record the results in docs/NIGHT-REPORT.md: what passed, the numbers, and what is [I] (the bot output figures and the melee value). Commit only if the owner asks.
