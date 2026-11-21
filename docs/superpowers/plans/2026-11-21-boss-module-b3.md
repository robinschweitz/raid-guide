# Boss Module, Plan B3: Starts, Room and Cap from the Module

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A boss's start points, his room and his fight's cap come from his module:
- the room: map, entrance, floor, the height the floor is searched from, the cut heights, the gate line, the cast bar's height, the loading screen, and an optional floor function;
- the start points, with their names.

The engine, the tactics editor and the training page lose Marrowgar's room literals. A walking unit's height follows the room's floor when the room has one, and the pages draw a unit at its own height. All 36 reference runs stay identical.

**Architecture:**
- This is spec step 5 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §3 "Starts, room, cap, checks, text"). It builds on B2 (commit 603dcd6).
- `Start` becomes a string: the engine's own `"pull"` plus the module's `starts`.
  - A start's countdown and its name (a spell's, from Spell.dbc) come from its definition.
  - An unknown start is an error.
- `RoomDef` replaces `MARROWGAR.gateX`, `entranceOf`'s literal and the pages' literals 631, 42, 46/47, 10, 16 and 12.
- `RoomDef.ground` stays absent for Marrowgar: his hall is flat. Baking a floor from the map is plan C's step 8b, with Deathwhisper's room.
- The search height for ground marks becomes the room's one `probe` (47, where the overlay used 46). That is the one visible change; it is checked in the browser.

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`, `noUnusedLocals`), `node --test`, `node tools/golden.ts`.

**Commits:** only with the owner's go-ahead (AGENTS.md); otherwise leave the changes in the working tree.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/boss.ts` | modify | `StartDef` (label, countdown), `RoomDef`, `BossModule.cap`; `PULL_START`, `startOf`. |
| `src/engine/bosses/marrowgar/index.ts` | modify | His starts, room and cap. |
| `src/engine/scenario.ts`, `src/engine/types.ts`, `src/engine/bosses/marrowgar/script.ts` | modify | `Start` is a string; the countdown from the start's definition. |
| `src/engine/playbook.ts`, `src/engine/director.ts` | modify | `entranceOf(book, room)`. |
| `src/engine/movement.ts` | modify | A walker's z follows `room.ground`. |
| `src/tactics/{TopBar,TacticsPage,MapCanvas,Map3D,WorldMap,FrameObjects,FrameVisuals,frameUnits,main,Editor}.ts` | modify | Starts, room, cap, a unit's own z. |
| `src/training/{main,StartPage,Overlay,Visuals,Adapter}.ts` | modify | Starts, room, a unit's own z. |
| `tests/engine-boss-modules.test.ts`, `tests/engine-units.test.ts` | modify | Starts, room, a floor-following walker. |

---

### Task 1: Starts from the module

**Files:**
- Modify: `src/engine/boss.ts` (`StartDef`, `PULL_START`, `startOf`)
- Modify: `src/engine/bosses/marrowgar/index.ts` (`starts`)
- Modify: `src/engine/scenario.ts:16, 90-110`
- Modify: `src/engine/types.ts:87`
- Modify: `src/engine/bosses/marrowgar/script.ts` (`engage`'s `start` parameter)
- Test: `tests/engine-boss-modules.test.ts`

- [ ] **Step 1: Write the tests**

Append to `tests/engine-boss-modules.test.ts` (move the new import to the top):

```ts
import { PULL_START, startOf } from "../src/engine/boss.ts";

test("a run's start: the engine's pull or one of the boss's, with its countdown; an unknown one is an error", () => {
  const module = bossOf("marrowgar");
  assert.deepEqual(startOf(module, "pull"), PULL_START);
  assert.equal(PULL_START.countdown, 10000);
  assert.deepEqual(startOf(module, "storm"), { id: "storm", label: { spell: 69076 }, countdown: 3000, holds: "storm-soon" });
  assert.deepEqual(startOf(module, "spikes"), { id: "spikes", label: { spell: 69057 }, countdown: 3000 });
  assert.throws(() => startOf(module, "nowhere"), /boss module "marrowgar" has no start "nowhere"/);
  assert.throws(() => buildScenario({ seed: 1, start: "nowhere", difficulty: "10n", playbook: goldenPlaybook() }), /no start "nowhere"/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-boss-modules.test.ts`
Expected: FAIL, `The requested module '../src/engine/boss.ts' does not provide an export named 'PULL_START'` (a SyntaxError for the whole file).

- [ ] **Step 3: `StartDef`, `PULL_START`, `startOf`**

In `src/engine/boss.ts`, change the playbook import (add it below the others):

```ts
import type { Words } from "./playbook.ts";
```

Replace:

```ts
/** A start besides the engine's "pull" (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
  /** A trigger that holds through this start's countdown: the raid stands as that moment has it. */
  holds?: string;
}
```

with:

```ts
/** A run's start: the engine's "pull" or one of the boss's (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
  /** Its name: a spell's from Spell.dbc, or our own words; none for the engine's pull (the pages' own label). */
  label?: { spell: number } | { words: Words };
  /** The countdown before the fight (ms). */
  countdown: number;
  /** A trigger that holds through this start's countdown: the raid stands as that moment has it. */
  holds?: string;
}

/** The engine's own start: the raid at the entrance, a 10 s pull timer, the tank pulls at 0. */
export const PULL_START: StartDef = { id: "pull", countdown: 10000 };

/** A start by id: the engine's pull or the boss's own; an unknown one is an error. */
export function startOf(module: BossModule, id: string): StartDef {
  if (id === PULL_START.id) return PULL_START;
  const start = module.starts.find((s) => s.id === id);
  if (!start) throw new Error(`boss module "${module.id}" has no start "${id}"`);
  return start;
}
```

- [ ] **Step 4: Marrowgar's starts**

In `src/engine/bosses/marrowgar/index.ts`, replace:

```ts
  // The storm start stands the raid as "storm-soon" has it through its countdown.
  starts: [{ id: "storm", holds: "storm-soon" }, { id: "spikes" }],
```

with:

```ts
  // His starts (the module's Start::Storm / Start::Spikes): 3 s of countdown, then the pull; his script
  // casts Bone Storm or the spikes 5 s after it (script.ts engage). The storm start stands the raid as
  // "storm-soon" has it through its countdown.
  starts: [
    { id: "storm", label: { spell: MARROWGAR.spells.boneStorm }, countdown: 3000, holds: "storm-soon" },
    { id: "spikes", label: { spell: MARROWGAR.spells.boneSpikeGraveyard }, countdown: 3000 },
  ],
```

- [ ] **Step 5: `Start` is a string; the countdown from the definition**

In `src/engine/scenario.ts`, replace:

```ts
export type Start = "pull" | "storm" | "spikes";
```

with:

```ts
/** A run's start: "pull" (the engine's) or one of the boss module's starts. */
export type Start = string;
```

and change the boss import line to:

```ts
import { startOf, type BossModule } from "./boss.ts";
```

In `buildScenario`, after `const module = bossOf(book.boss);`, add:

```ts
  const startDef = startOf(module, options.start);
```

Replace:

```ts
    run.countdownEnd = world.time + 10000;
  } else {
```

with:

```ts
    run.countdownEnd = world.time + startDef.countdown;
  } else {
```

and replace:

```ts
    run.countdownEnd = world.time + 3000;
  }
```

with:

```ts
    run.countdownEnd = world.time + startDef.countdown;
  }
```

In `src/engine/types.ts`, in `RunState`, replace `start: "pull" | "storm" | "spikes";` with:

```ts
  /** The run's start ("pull" or one of the boss's). */
  start: string;
```

In `src/engine/bosses/marrowgar/script.ts`, replace `engage`'s signature:

```ts
export function engage(world: World, boss: Unit, by: Unit, start: "pull" | "storm" | "spikes" = "pull"): void {
```

with:

```ts
export function engage(world: World, boss: Unit, by: Unit, start = "pull"): void {
```

- [ ] **Step 6: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output. (`tests/engine-marrowgar.test.ts` types its own `start` as the old union; a union of strings still passes as a string.)

Run: `node --test tests/engine-boss-modules.test.ts` → PASS. Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 7: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/boss.ts src/engine/bosses/marrowgar/index.ts src/engine/scenario.ts src/engine/types.ts src/engine/bosses/marrowgar/script.ts tests/engine-boss-modules.test.ts
git commit -m "Starts from the boss module: the engine's pull and his own, with countdowns and names"
```

---

### Task 2: The room and the cap in the module; a walker follows the floor

**Files:**
- Modify: `src/engine/boss.ts` (`RoomDef`, `BossModule.room`, `BossModule.cap`)
- Modify: `src/engine/bosses/marrowgar/index.ts` (`room`, `cap`)
- Modify: `src/engine/playbook.ts:77-81` (`entranceOf`)
- Modify: `src/engine/director.ts` (the pull spot), `src/engine/scenario.ts` (the gate)
- Modify: `src/engine/movement.ts` (the walker's z)
- Modify: `tests/engine-conditions.test.ts` (test module)
- Test: `tests/engine-boss-modules.test.ts`, `tests/engine-units.test.ts`

- [ ] **Step 1: Write the tests**

Append to `tests/engine-boss-modules.test.ts`:

```ts
test("Marrowgar's room and cap", () => {
  const module = bossOf("marrowgar");
  assert.equal(module.room.map, 631);
  assert.deepEqual(module.room.entrance, { x: -331, y: 2211.1 });
  assert.equal(module.room.floor, 42);
  assert.equal(module.room.probe, 47);
  assert.deepEqual(module.room.cut, { top: 10, view: 16 });
  assert.equal(module.room.ground, undefined, "his hall is flat");
  assert.equal(module.room.lines.length, 1);
  assert.equal(module.cap, 700);
});
```

Append to `tests/engine-units.test.ts` (move the new imports to the top):

```ts
import { BOSSES } from "../src/engine/bosses/index.ts";
import type { BossModule } from "../src/engine/boss.ts";

test("with a room floor, a walker's height follows it; a flier's does not", () => {
  // A test boss whose room rises 1 yd per 10 yd east (a ramp), registered for this test only.
  const ramp: BossModule = { ...bossOf("marrowgar"), id: "ramp-test", room: { ...bossOf("marrowgar").room, ground: (x) => 50 + x / 10 } };
  (BOSSES as Record<string, BossModule>)["ramp-test"] = ramp;
  try {
    const w = createWorld({ seed: 1, difficulty: "10n" });
    w.boss = "ramp-test";
    const walker = addUnit(w, { kind: "player", name: "Tank", pos: { x: 0, y: 0 }, z: 50 });
    const flier = addUnit(w, { kind: "player", name: "Healer", pos: { x: 0, y: 5 }, z: 60, fly: true });
    movePoint(w, walker, { x: 20, y: 0 }, 7);
    movePoint(w, flier, { x: 20, y: 5 }, 7, 0, undefined, 60);
    for (let i = 0; i < 80; i++) { w.time += w.step; movement(w); }
    assert.deepEqual([walker.pos, walker.z], [{ x: 20, y: 0 }, 52]);
    assert.equal(flier.z, 60);
  } finally {
    delete (BOSSES as Record<string, BossModule>)["ramp-test"];
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-boss-modules.test.ts tests/engine-units.test.ts`
Expected: FAIL: `module.room.map` is undefined (`631 !== undefined`), and the walker's z stays 50.

- [ ] **Step 3: `RoomDef` and the cap**

In `src/engine/boss.ts`, replace in `interface BossModule`:

```ts
  /** His spawn's facing (the room grows in plan B). */
  room: { facing: number };
```

with:

```ts
  room: RoomDef;
  /** How long a preview of his fight runs at most (s of the run): past his Berserk, the pull countdown included. */
  cap: number;
```

and add before `export interface BossModule`:

```ts
/** A line on the room's floor the editor draws (a gate, a boundary), with what it means. */
export interface RoomLine {
  from: Vec;
  to: Vec;
  label: Words;
}

/** The boss's room. */
export interface RoomDef {
  /** Map.dbc id. */
  map: number;
  /** His spawn's facing. */
  facing: number;
  /** Where the raid waits before the pull when the playbook names no entrance (the room's main door). */
  entrance: Vec;
  /** The floor's height under his spot (feet), until the map's own floor is loaded. */
  floor: number;
  /** A height above every floor of the room that the floor is searched down from (feet). */
  probe: number;
  /** How far above the floor the views cut the room open (yd): the top view, and the 3D view. */
  cut: { top: number; view: number };
  /** Lines the editor's map draws. */
  lines: readonly RoomLine[];
  /** How high over the floor an enemy's cast bar hangs in 3D (yd). */
  castBarHeight: number;
  /** The training's loading screen (an Interface path without ".blp"). */
  loadingScreen: string;
  /**
   * The floor's height at a point, the highest at most a step above `nearZ`; undefined off the floor.
   * Absent for a flat room: its units carry no height (decided 21 Nov 2026: a baked height field per room).
   */
  ground?: (x: number, y: number, nearZ: number) => number | undefined;
}
```

- [ ] **Step 4: Marrowgar's room and cap**

In `src/engine/bosses/marrowgar/index.ts`, replace:

```ts
  room: { facing: MARROWGAR.facing },
```

with:

```ts
  room: {
    map: 631,
    facing: MARROWGAR.facing,
    // The main gate's doorway (the hall's east door).
    entrance: { x: -331, y: 2211.1 },
    floor: 42,
    probe: 47,
    // The top view cuts above his head and under the arches; the 3D view keeps the walls and pillars.
    cut: { top: 10, view: 16 },
    // Bone Storm charges no one east of the gate (l.90, l.310), drawn across his room.
    lines: [{
      from: { x: MARROWGAR.gateX, y: MARROWGAR.home.y + 60 }, to: { x: MARROWGAR.gateX, y: MARROWGAR.home.y - 60 },
      label: { enGB: "Bone Storm charges no one past this line", deDE: "Hinter dieser Linie greift der Knochensturm niemanden an" },
    }],
    castBarHeight: 12,
    loadingScreen: "Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel",
  },
  // His Berserk at 10 min (l.110, EVENT_ENRAGE 600000; +500 % damage): a fight still going then ends
  // within a minute; the pull start adds its countdown.
  cap: 700,
```

(The line was drawn at the playbook's middle ± 60 yd; `MARROWGAR.home.y` is 2211.1 against the playbook's 2211.3, which the eye cannot tell apart at that length.)

In `tests/engine-conditions.test.ts`, in the test `module`, replace `room: { facing: 0 },` with:

```ts
  room: { map: 0, facing: 0, entrance: { x: 0, y: 0 }, floor: 0, probe: 5, cut: { top: 10, view: 16 }, lines: [], castBarHeight: 2, loadingScreen: "" },
  cap: 60,
```

- [ ] **Step 5: The entrance from the room**

In `src/engine/playbook.ts`, replace:

```ts
/** The playbook's entrance, or the room's main gate when it names none (MARROWGAR.gateX's doorway). */
export function entranceOf(book: Playbook): { x: number; y: number } {
  return book.entrance ? { x: book.entrance[0], y: book.entrance[1] } : { x: -331, y: 2211.1 };
}
```

with:

```ts
/** The playbook's entrance, or the room's main door when it names none. */
export function entranceOf(book: Playbook, room: { entrance: { x: number; y: number } }): { x: number; y: number } {
  return book.entrance ? { x: book.entrance[0], y: book.entrance[1] } : { ...room.entrance };
}
```

Then fix every caller the compiler names:

Run: `npx tsc --noEmit -p .`
Expected errors in `src/engine/director.ts`, `src/engine/scenario.ts` and the tactics page: `Expected 2 arguments, but got 1`.

- In `src/engine/director.ts` (the `pull` placement, inside `planFor` where `module` exists): `entranceOf(book)` → `entranceOf(book, module.room)`.
- In `src/engine/scenario.ts` (`buildScenario`): `const spot = vec(book.middle), gate = entranceOf(book);` → `const spot = vec(book.middle), gate = entranceOf(book, module.room);` and move that line below `const module = bossOf(book.boss);`.
- In `src/tactics/TacticsPage.ts`, wherever `entranceOf(this.#book)` stands: `entranceOf(this.#book, bossOf(this.#book.boss).room)`, with `import { bossOf } from "../engine/bosses/index.ts";` at the top.

- [ ] **Step 6: A walker follows the room's floor**

In `src/engine/movement.ts`, add to the imports:

```ts
import { bossOf } from "./bosses/index.ts";
```

In `movement`, before the `for (const unit of inWorld(world))` loop, add:

```ts
  // The room's floor (a flat room has none, and its units no height).
  const ground = world.boss ? bossOf(world.boss).room.ground : undefined;
```

and at the end of the loop body (after the `else if (move.kind === "chase") { … }` block, still inside the loop), add:

```ts
    // A walker stands on the floor wherever it is (a flier keeps its height).
    if (ground && unit.z !== undefined && !unit.fly) unit.z = ground(unit.pos.x, unit.pos.y, unit.z) ?? unit.z;
```

(The `continue`s in the chase branch skip it for a chaser that did not move; its height is unchanged then.)

- [ ] **Step 7: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node --test tests/engine-boss-modules.test.ts tests/engine-units.test.ts tests/engine-conditions.test.ts`
Expected: PASS.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 8: Commit (with the owner's go-ahead)**

```powershell
git add src/engine tests/engine-boss-modules.test.ts tests/engine-units.test.ts tests/engine-conditions.test.ts src/tactics/TacticsPage.ts
git commit -m "Room and cap in the boss module; the entrance from the room; a walker follows the room's floor"
```

---

### Task 3: The tactics editor reads starts, room and cap

**Files:**
- Modify: `src/tactics/Editor.ts:43-50` (`FIGHT_CAP` goes)
- Modify: `src/tactics/TacticsPage.ts` (cap, map options)
- Modify: `src/tactics/TopBar.ts:55`
- Modify: `src/tactics/MapCanvas.ts:12-20, 190-195`
- Modify: `src/tactics/WorldMap.ts` (map id, floor, probe, cut)
- Modify: `src/tactics/Map3D.ts:36-43` and their uses
- Modify: `src/tactics/FrameObjects.ts:21`, `src/tactics/FrameVisuals.ts:46`, `src/tactics/frameUnits.ts`
- Modify: `src/tactics/main.ts` (start parameter, the world's room)

- [ ] **Step 1: The cap**

In `src/tactics/Editor.ts`, delete `FIGHT_CAP` and its doc comment (keep `DRAG_AHEAD`). In `src/tactics/TacticsPage.ts`:
- change the import to `import { DRAG_AHEAD, type Editor, type GameNames, type PageData } from "./Editor.ts";`;
- replace both `FIGHT_CAP` with `bossOf(this.#book.boss).cap`.

- [ ] **Step 2: The starts in the top bar**

In `src/tactics/TopBar.ts`, add the imports:

```ts
import { bossOf } from "../engine/bosses/index.ts";
```

and replace:

```ts
    group(this.#start, [["pull", l.pull], ["storm", n.boneStorm], ["spikes", n.boneSpikes]], e.start, (v) => e.setRun({ start: v as Start }));
```

with:

```ts
    // The engine's pull, then the boss's starts by their spell's name (Spell.dbc) or our words.
    const spellName = (id: number) => {
      const name = n.spells.get(id);
      if (name === undefined) throw new Error(`no name loaded for spell ${id} (castBar.ts CAST_SPELLS)`);
      return name;
    };
    const starts: [string, string][] = [["pull", l.pull], ...bossOf(e.book.boss).starts.map((s): [string, string] =>
      [s.id, !s.label ? s.id : "spell" in s.label ? spellName(s.label.spell) : s.label.words[e.locale]])];
    group(this.#start, starts, e.start, (v) => e.setRun({ start: v as Start }));
```

(Bone Storm 69076 and Bone Spike Graveyard 69057 are in `CAST_SPELLS`, so their names are loaded.)

- [ ] **Step 3: The map's lines from the room**

In `src/tactics/MapCanvas.ts`, replace in `MapOptions`:

```ts
  /** The room's line for Bone Storm's targets (boss_lord_marrowgar.cpp: x ≤ −337). */
  gateX: number;
```

with:

```ts
  /** The room's lines (RoomDef.lines), dashed in amber. */
  lines: readonly { from: MapPoint; to: MapPoint }[];
```

and replace:

```ts
    // The storm's line: players past it (towards the entrance) are never charged.
    const gateA = this.toScreen({ x: o.gateX, y: o.middle.y + 60 }), gateB = this.toScreen({ x: o.gateX, y: o.middle.y - 60 });
    g.strokeStyle = "rgba(255, 200, 80, 0.6)";
    g.setLineDash([px(6), px(5)]);
    g.beginPath(); g.moveTo(gateA.x, gateA.y); g.lineTo(gateB.x, gateB.y); g.stroke();
    g.setLineDash([]);
```

with:

```ts
    // The room's lines (Marrowgar's: players past it, towards the entrance, are never charged).
    g.strokeStyle = "rgba(255, 200, 80, 0.6)";
    g.setLineDash([px(6), px(5)]);
    for (const line of o.lines) {
      const a = this.toScreen(line.from), b = this.toScreen(line.to);
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
    }
    g.setLineDash([]);
```

In `src/tactics/TacticsPage.ts`, in the `MapCanvas` options, replace `gateX: MARROWGAR.gateX,` with `lines: bossOf(this.#book.boss).room.lines,` and remove the `MARROWGAR` import if nothing else uses it (`npx tsc` names it).

- [ ] **Step 4: The views' room values**

In `src/tactics/WorldMap.ts`:
- replace `/** Icecrown Citadel (Map.dbc 631). */ export const MAP_ICC = 631;` and the `CUT` constant with nothing;
- add the import `import type { RoomDef } from "../engine/boss.ts";`;
- add a field `readonly room: RoomDef;`.

Then change:
- `load(…, middle: { x: number; y: number }, …)` to `load(…, middle: { x: number; y: number }, room: RoomDef, …)`;
- the private constructor to take and store `room` after `middle`;
- `new WorldMap(canvas, view, visuals, middle)` to `new WorldMap(canvas, view, visuals, middle, room)`.

In the constructor, replace:

```ts
    visuals.ground = (x, y) => view.groundAt(x, y, 47) ?? 42;
```

```ts
    this.units.ground = (x, y) => view.groundAt(x, y, 47) ?? 42;
    // Tiles, buildings and doodads load around the boss's spot (the room fits in the tiles around it).
    view.place({ map: MAP_ICC, x: middle.x, y: middle.y, z: 42, facing: 0 });
```

with:

```ts
    visuals.ground = (x, y) => view.groundAt(x, y, room.probe) ?? room.floor;
```

```ts
    this.units.ground = (x, y) => view.groundAt(x, y, room.probe) ?? room.floor;
    // Tiles, buildings and doodads load around the boss's spot (the room fits in the tiles around it).
    view.place({ map: room.map, x: middle.x, y: middle.y, z: room.floor, facing: 0 });
```

replace:

```ts
  /** The floor under the boss's spot (the hall's floor once loaded; 42 before). */
  get floor(): number { return this.view.groundAt(this.#middle.x, this.#middle.y, 47) ?? 42; }
```

with:

```ts
  /** The floor under the boss's spot (the hall's floor once loaded; the room's declared floor before). */
  get floor(): number { return this.view.groundAt(this.#middle.x, this.#middle.y, this.room.probe) ?? this.room.floor; }
```

and in `#draw` replace `floor + CUT` with `floor + this.room.cut.top`. Update the file's header comment: "the ceiling cut 10 yd above the floor" → "the ceiling cut the room's `cut.top` above the floor".

In `src/tactics/main.ts`, pass the room: `WorldMap.load(canvas, readBytes, locale, { x: book.middle[0], y: book.middle[1] }, bossOf(book.boss).room, items, fetchSpells, …)`.

In `src/tactics/Map3D.ts`:
- delete `CAST_BAR_HEIGHT`, `CUT` and `PROBE` with their comments;
- import `MAP_ICC` no longer (`import type { WorldMap } from "./WorldMap.ts";`);
- replace the uses:
  - `view.clipAbove = this.#world.floor + CUT;` → `view.clipAbove = this.#world.floor + this.#world.room.cut.view;`;
  - `map: MAP_ICC` → `map: this.#world.room.map`;
  - every `z: PROBE` and the `PROBE` arguments of `dashedCircle` → `this.#world.room.probe` (bind `const probe = this.#world.room.probe;` at the top of `#marks` and use `probe`);
  - `+ CAST_BAR_HEIGHT` → `+ this.#world.room.castBarHeight`.

In `src/tactics/FrameObjects.ts` and `src/tactics/FrameVisuals.ts`, the field initialisers `ground … = () => 42;` stay as the "before the world is loaded" default but say so:

```ts
  /** The floor height under a point (the view's ground; set by WorldMap from the room before any draw). */
  ground: (x: number, y: number) => number = () => { throw new Error("FrameObjects.ground is set by WorldMap"); };
```

(and the same text with `FrameVisuals.ground` in FrameVisuals). WorldMap sets both in its constructor, before its first draw.

- [ ] **Step 5: A unit's own height in 3D**

In `src/tactics/frameUnits.ts`, add to `UnitAt`:

```ts
  /** Its height, when the recording has one for it (interpolated). */
  z?: number;
```

and in `unitsAt`'s returned object, after `y: …,`, add:

```ts
      ...(u.z !== undefined && v.z !== undefined ? { z: u.z + (v.z - u.z) * f } : {}),
```

In `src/tactics/FrameObjects.ts`, replace both `z: this.ground(u.x, u.y)` with `z: u.z ?? this.ground(u.x, u.y)`.

- [ ] **Step 6: The start parameter is checked**

In `src/tactics/main.ts`, replace:

```ts
      start: (params.get("start") as Start | null) ?? "storm",
```

with:

```ts
      // A start the boss does not have is an error (startOf throws), never another start.
      start: startOf(bossOf(book.boss), params.get("start") ?? "storm").id,
```

with `import { startOf } from "../engine/boss.ts";` and remove the `Start` import if `tsc` names it unused.

- [ ] **Step 7: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `Get-ChildItem -Recurse -Include *.ts src/tactics | Select-String -Pattern 'MAP_ICC|FIGHT_CAP|gateX|\b631\b|\?\? 42\b|, 47\)'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 8: The editor in the browser**

With the preview servers `gateway` and `web` running, in a tab of your own, open `http://localhost:5174/tactics.html?locale=deDE&start=storm&mode=10n&seed=7`. Check:
1. **Top bar:** shows "Pull", "Knochensturm", "Knochenstachelfriedhof"; each switches the run.
2. **2D map:** the amber gate line stands where it did.
3. **3D view:**
   - the hall loads;
   - the room is cut open as before;
   - the rings and the dashed selection circles lie on the floor. The probe is now 47 where it was 46: no ring may float or vanish;
   - the cast bar hangs over his head.
4. **The whole fight** still runs to about 235 s.
5. **Bad start:** `…&start=nowhere` shows the error, not a fight.
6. **Console:** no errors other than the known 404s for missing map files.

- [ ] **Step 9: Commit (with the owner's go-ahead)**

```powershell
git add src/tactics
git commit -m "Tactics editor: starts, room values and cap from the boss module; units at their own height"
```

---

### Task 4: The training page reads starts and room

**Files:**
- Modify: `src/training/StartPage.ts:10, 28-33, 114-118`
- Modify: `src/training/main.ts` (start page data, the start parameter, `MAP_ICC`, floor and probe literals, the loading screen)
- Modify: `src/training/Overlay.ts:9-10` and its uses
- Modify: `src/training/Visuals.ts:46`
- Modify: `src/training/Adapter.ts` (the unit's own height)

- [ ] **Step 1: The start page lists the boss's starts**

In `src/training/StartPage.ts`, replace in `StartChoice`:

```ts
start: "pull" | "storm" | "spikes";
```

with:

```ts
start: string;
```

replace in `StartPageData`:

```ts
  /** Localized mechanic names for the start points (Spell.dbc). */
  stormName: string;
  spikesName: string;
```

with:

```ts
  /** The boss's own start points after the pull, with their localized names (Spell.dbc or our words). */
  starts: readonly { id: string; name: string }[];
```

and replace:

```ts
      button(start, own.pull!, choice.start === "pull", () => { choice.start = "pull"; });
      button(start, data.stormName, choice.start === "storm", () => { choice.start = "storm"; });
      button(start, data.spikesName, choice.start === "spikes", () => { choice.start = "spikes"; });
```

with:

```ts
      button(start, own.pull!, choice.start === "pull", () => { choice.start = "pull"; });
      for (const s of data.starts) button(start, s.name, choice.start === s.id, () => { choice.start = s.id; });
```

- [ ] **Step 2: The training page's start page and run**

In `src/training/main.ts`, add the imports:

```ts
import { bossOf } from "../engine/bosses/index.ts";
import { startOf } from "../engine/boss.ts";
```

Delete `const MAP_ICC = 631;`.

In `startPage`:
- before the `Promise.all`, add:

```ts
  // The start page offers the one boss there is; a boss choice comes with the next boss.
  const module = bossOf("marrowgar");
  const startSpells = module.starts.flatMap((s) => (s.label && "spell" in s.label ? [s.label.spell] : []));
```

- replace the spells fetch `fetch(\`${gateway}/v1/${locale}/spells?ids=${MARROWGAR.spells.boneStorm},${MARROWGAR.spells.boneSpikeGraveyard}\`)` with `` fetch(`${gateway}/v1/${locale}/spells?ids=${startSpells.join(",")}`) ``;
- replace the loading screen line's path `"Interface\\Glues\\LoadingScreens\\LoadScreenIcecrownCitadel.blp"` and its name `"LoadScreenIcecrownCitadel"` with `` `${module.room.loadingScreen}.blp` `` and `module.room.loadingScreen.split("\\").at(-1)!`;
- in the data for `showStartPage`:
  - `world.mapName(631) ?? "631"` → `world.mapName(module.room.map) ?? String(module.room.map)`. The fallback stays; plan C makes it an error with the others.
  - replace `stormName: …, spikesName: …,` with:

```ts
    starts: module.starts.map((s) => ({ id: s.id, name: !s.label ? s.id : "spell" in s.label ? spellName(s.label.spell) : s.label.words[locale] })),
```

  - the `initial`'s `start` becomes `params.get("start") ?? "pull"` (a string).

In the training run (after the playbook is loaded), replace:

```ts
  const start = (params.get("start") ?? "pull") as Start;
```

with:

```ts
  const module = bossOf(playbook.boss);
  // A start the boss does not have is an error (startOf throws), never another start.
  const start = startOf(module, params.get("start") ?? "pull").id;
```

Replace every `MAP_ICC` with `module.room.map`, every `view.groundAt(…, 47) ?? 42` with `view.groundAt(…, module.room.probe) ?? module.room.floor`, and the `z: 42` in the first `view.place` with `z: module.room.floor`. Remove imports `tsc` names unused (`Start`, and `MARROWGAR` if `spellIds` no longer needs it; it does, for the character's kit, so it likely stays).

- [ ] **Step 3: The overlay, the visuals and the adapter**

In `src/training/Overlay.ts`, delete `FLOOR_PROBE` and its comment, add a constructor parameter `probe: number` stored as `readonly #probe: number`, and replace each `z: FLOOR_PROBE` with `z: this.#probe`. In `src/training/main.ts`, pass `module.room.probe` where the `Overlay` is created.

In `src/training/Visuals.ts`, the Coldflame areas' `z: 42` becomes the patch's floor: add a field `ground: (x: number, y: number) => number` set by main (`visuals.ground = (x, y) => view.groundAt(x, y, module.room.probe) ?? module.room.floor;`) and use `z: this.ground(u.pos.x, u.pos.y)`. Initialise it to throw until set, as in Task 3 Step 4.

In `src/training/Adapter.ts`, a unit with its own height is drawn there:
- in `#create`, `z: unit.z ?? this.ground(unit.pos.x, unit.pos.y)`;
- in the `move` case, `const z = event.z ?? this.ground(event.to.x, event.to.y);`;
- in the `stop` case, `z: event.z ?? this.ground(event.pos.x, event.pos.y)`.

- [ ] **Step 4: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `Get-ChildItem -Recurse -Include *.ts src/training | Select-String -Pattern 'MAP_ICC|\b631\b|\?\? 42\b|, 47\)|FLOOR_PROBE|LoadScreenIcecrownCitadel'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`. Run: `npm test` → all pass (2 skipped).

- [ ] **Step 5: The training page in the browser**

In a tab of your own:
1. **Start page:** `http://localhost:5174/training.html?locale=deDE` shows the start page over the loading screen, with "Pull", "Knochensturm" and "Knochenstachelfriedhof".
2. **Run:** `…/training.html?locale=deDE&start=storm&mode=10n&seed=7&slot=mt` (advance with `window.training.renderNow(100)` in a background tab). Check:
   - the hall and Mark'gar are drawn;
   - the Coldflame rings and the planned spots lie on the floor;
   - the Coldflame fire stands on the floor.
3. **Bad start:** `&start=nowhere` shows the error.
4. **Console:** no errors other than the known 404s.

- [ ] **Step 6: Commit (with the owner's go-ahead)**

```powershell
git add src/training
git commit -m "Training page: starts and room values from the boss module; units at their own height"
```

---

## After this plan

Plan C covers:
- **Step 6, names and texts:**
  - creature names, yells and the editor's game names from the module (`texts.json` moves);
  - the three fallbacks become errors (`training/main.ts`'s spell name and map name, `tactics/main.ts`'s GlobalStrings key, `tools/boss-texts.ts`'s empty deDE);
  - the locale test.
- **Step 7, the format change:** `Frame.marks`, `Summary.checks`, a generic `Why`, proven through a legacy projection in `tools/golden.ts`. It also covers the boss as unit 0 in the pages, and the overlay's and visuals' Coldflame and charge.
- **Step 8:** `engine/creature.ts` and the grep gate. The training page's `bossOf("marrowgar")` becomes a boss choice then.
- **Step 8b:** baking Deathwhisper's room (`RoomDef.ground`) and the stairs test.
