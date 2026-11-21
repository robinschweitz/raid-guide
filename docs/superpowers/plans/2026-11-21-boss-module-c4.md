# Boss module plan C4: Lady Deathwhisper's floor, baked

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The engine knows the height of Lady Deathwhisper's room (the Oratory of the Damned: the floor, its rim, the stairs and the landing). A walker that crosses the room climbs the stairs from the floor (z ≈ 49.5) to the landing (z ≈ 62.9) and walks back down. Spec decision 9: a baked height field per room, `RoomDef.ground`.

**Architecture:**
- `src/engine/heightField.ts` (pure, node and browser) holds a grid of floor lists in compact form and answers `at(x, y, nearZ)`: the highest floor at most a step above `nearZ`, the same rule as `WorldView.groundAt`.
- The tactics page (dev builds only) bakes a room. It loads the map with its `WorldView` and samples `groundAt` per cell into floor lists, top to bottom. It encodes them and posts them to a new dev endpoint, `/__ground/<boss>`, which writes `src/engine/bosses/<boss>/ground.json`.
- Her module (spec step 9) will use `ground.ts` as `room.ground`. This plan only bakes the floor and tests it.

**Tech Stack:** TypeScript, node:test, Vite dev middleware, the existing `WorldView`.

**Facts (measured 21 Nov 2026 in the tactics page, map 631):**
- `groundAt` gives these heights:
  - her spawn (−634.691, 2211.39; creature.sql guid 201129 says z 51.98): 51.55;
  - a side door (−578.7, 2154.2; her script says 51.015): 50.85;
  - the middle (−580, 2211): 49.48;
  - the landing (−524.248, 2211.92; her script says 62.91): 62.83.
- The ADT terrain under the instance lies at −85; a floor below the room's lowest (44) is not one of its floors.
- The room spans x −670…−486 and y 2130…2295. East of x −486 the ramp down towards Marrowgar's hall begins.
- Most cells hold one floor; up to six where ornaments stack (candelabra tops at z ≥ 95).
- One `groundAt` takes about 6 µs.
- `groundAt` searches WMO faces down to 40 yd below `z` and doodads only 4 yd below. The bake steps down by at most 3 yd so it never misses a doodad floor.

**What stays:** Marrowgar has no `ground`, so the 36 reference runs (`tools/golden.ts`) stay identical.

---

### Task 1: The height field

**Files:**
- Create: `src/engine/heightField.ts`
- Test: `tests/engine-height-field.test.ts`

The format is `HeightFieldData`:
- `{ map, x0, y0, step, nx, ny, zLow, zHigh, runs }`.
- Cell `(i, j)` is centred at `(x0 + i·step, y0 + j·step)`, row-major, `j` outer.
- `runs` is base64 of records `[repeat: LEB128][n: byte][n × int16 LE: round(z·10)]`, highest first. `repeat` consecutive cells share the list, so a flat floor is a few bytes.

- [ ] **Step 1: Write the failing tests**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeHeightField, heightField, STEP_UP } from "../src/engine/heightField.ts";
import { STEP_UP_HEIGHT, STEP_SLACK } from "../src/world3d/Mover.ts";

const box = { map: 631, x0: 0, y0: 0, step: 0.5, nx: 4, ny: 2, zLow: 40, zHigh: 80 };

test("the engine's step is the client's: step-up height and snap slack", () => {
  assert.equal(STEP_UP, STEP_UP_HEIGHT + STEP_SLACK);
});

test("a cell answers its highest floor at most a step above the feet; none off the floor or out of the box", () => {
  // Row 0: empty, a floor at 51, a floor at 51 under a ledge at 62.9, a floor at 51; row 1: all at 49.5.
  const cells = [[], [51], [62.9, 51], [51], [49.5], [49.5], [49.5], [49.5]];
  const field = heightField(encodeHeightField(box, cells));
  assert.equal(field.at(0, 0, 60), undefined);         // an empty cell
  assert.equal(field.at(0.5, 0, 50.2), 51);             // a step up
  assert.equal(field.at(0.5, 0, 49.9), undefined);      // more than a step up
  assert.equal(field.at(1.0, 0, 52), 51);               // under the ledge
  assert.equal(field.at(1.0, 0, 62.5), 62.9);           // on the ledge
  assert.equal(field.at(1.2, 0.3, 50), 49.5);           // the nearest cell (1.0, 0.5)
  assert.equal(field.at(-1, 0, 50), undefined);         // out of the box
  assert.equal(field.at(0, 5, 50), undefined);
});

test("runs of equal cells are stored once: a flat floor is a few bytes", () => {
  const flat = { ...box, nx: 200, ny: 200 };
  const data = encodeHeightField(flat, Array.from({ length: 40000 }, () => [49.5]));
  assert.ok(data.runs.length < 16, `runs ${data.runs.length} chars`);
  assert.equal(heightField(data).at(50, 50, 50), 49.5);
});

test("heights are kept to a tenth of a yard; a wrong cell count is an error", () => {
  const field = heightField(encodeHeightField({ ...box, nx: 1, ny: 1 }, [[51.5514]]));
  assert.equal(field.at(0, 0, 51), 51.6);
  assert.throws(() => encodeHeightField(box, [[51]]), /8 cells/);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/engine-height-field.test.ts`
Expected: FAIL, cannot find module `src/engine/heightField.ts`.

- [ ] **Step 3: Write `src/engine/heightField.ts`**

```ts
// A room's floor, baked from the client's map (decided 21 Nov 2026: a baked height field per room,
// RoomDef.ground). A grid of cells, each the list of floors there, highest first; a body stands on
// the highest one at most a step above its feet, as WorldView.groundAt decides it in the client.
// Baked in the tactics page (src/tactics/groundBake.ts) and stored as runs of equal cells.

/** The step a body climbs: the player's step-up height and the snap slack (src/world3d/Mover.ts, benilla-wotlk player/state.rs). */
export const STEP_UP = 1.0 + 1 / 36;

export interface HeightFieldBox {
  /** Map.dbc id the field was baked from. */
  map: number;
  /** The first cell's centre, the cell size (yd) and the cells per row and column. */
  x0: number; y0: number; step: number; nx: number; ny: number;
  /** The heights the bake searched between; floors outside are not the room's. */
  zLow: number; zHigh: number;
}

export interface HeightFieldData extends HeightFieldBox {
  /** base64 of records [repeat: LEB128][n: byte][n × int16 LE, z × 10], cells row-major, floors highest first. */
  runs: string;
}

export interface HeightField {
  /** The highest floor at (x, y) at most a step above `nearZ`; undefined off the floor or outside the field. */
  at(x: number, y: number, nearZ: number): number | undefined;
}

const key = (floors: readonly number[]) => floors.map((z) => Math.round(z * 10)).join(",");

/** Encodes cells (row-major, each its floors) as runs of equal cells. */
export function encodeHeightField(box: HeightFieldBox, cells: readonly (readonly number[])[]): HeightFieldData {
  if (cells.length !== box.nx * box.ny) throw new Error(`a ${box.nx}×${box.ny} field has ${box.nx * box.ny} cells, not ${cells.length}`);
  const bytes: number[] = [];
  for (let c = 0; c < cells.length;) {
    const here = key(cells[c]!);
    let repeat = 1;
    while (c + repeat < cells.length && key(cells[c + repeat]!) === here) repeat++;
    for (let r = repeat; ; ) { const b = r & 0x7f; r >>>= 7; bytes.push(r ? b | 0x80 : b); if (!r) break; }
    const floors = [...cells[c]!].sort((a, b) => b - a);
    if (floors.length > 255) throw new Error(`a cell holds ${floors.length} floors`);
    bytes.push(floors.length);
    for (const z of floors) { const q = Math.round(z * 10); bytes.push(q & 0xff, (q >> 8) & 0xff); }
    c += repeat;
  }
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return { ...box, runs: btoa(text) };
}

/** Decodes a baked field once; `at` is then a lookup. */
export function heightField(data: HeightFieldData): HeightField {
  const raw = atob(data.runs);
  const cells = data.nx * data.ny;
  const start = new Uint32Array(cells + 1);
  const zs: number[] = [];
  let c = 0;
  for (let p = 0; p < raw.length;) {
    let repeat = 0;
    for (let shift = 0; ; shift += 7) { const b = raw.charCodeAt(p++); repeat |= (b & 0x7f) << shift; if (!(b & 0x80)) break; }
    const n = raw.charCodeAt(p++);
    const floors: number[] = [];
    for (let k = 0; k < n; k++, p += 2) { const q = raw.charCodeAt(p) | (raw.charCodeAt(p + 1) << 8); floors.push((q << 16 >> 16) / 10); }
    for (let r = 0; r < repeat; r++, c++) { start[c] = zs.length; zs.push(...floors); }
  }
  if (c !== cells) throw new Error(`the field holds ${c} cells, not ${cells}`);
  start[cells] = zs.length;
  const heights = Float64Array.from(zs);
  return {
    at(x, y, nearZ) {
      const i = Math.round((x - data.x0) / data.step), j = Math.round((y - data.y0) / data.step);
      if (i < 0 || j < 0 || i >= data.nx || j >= data.ny) return undefined;
      const cell = j * data.nx + i, top = nearZ + STEP_UP;
      for (let k = start[cell]!; k < start[cell + 1]!; k++) if (heights[k]! <= top) return heights[k]!;
      return undefined;
    },
  };
}
```

- [ ] **Step 4: Run them and see them pass**

Run: `node --test tests/engine-height-field.test.ts`
Expected: 4 pass.

### Task 2: The bake and its endpoint

**Files:**
- Create: `src/tactics/groundBake.ts`
- Modify: `src/tactics/WorldMap.ts` (a dev-only `window.tacticsBake`, beside `tacticsWorld`)
- Modify: `vite.config.ts` (`/__ground/<boss>` POST)
- Test: `tests/tactics-ground-bake.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { floorsAt } from "../src/tactics/groundBake.ts";
import { STEP_UP } from "../src/engine/heightField.ts";

// A column like the client's: a WMO floor at 51 and a landing at 62.9 (searched 40 yd down), a crate
// (a doodad) at 55 (searched only 4 yd down), the terrain far below at −85.
function groundAt(_x: number, _y: number, z: number): number | undefined {
  const top = z + STEP_UP;
  const wmo = [62.9, 51].filter((f) => f <= top && f >= z - 40);
  const doodad = [55].filter((f) => f <= top && f >= z - 4);
  const all = [...wmo, ...doodad, -85].filter((f) => f <= top);
  return Math.max(...all);
}

test("a column's floors, top to bottom, the doodads' too; nothing below the room", () => {
  assert.deepEqual(floorsAt(groundAt, 0, 0, 44, 76), [62.9, 55, 51]);
});

test("a floor just above the room hides none beneath it (an ornament over a ledge)", () => {
  const ornament = (_x: number, _y: number, z: number) => Math.max(...[76.5, 75.3, 63].filter((f) => f <= z + STEP_UP && f >= z - 40));
  assert.deepEqual(floorsAt(ornament, 0, 0, 44, 76), [75.3, 63]);
});

test("a column with no floor in the room has none", () => {
  assert.deepEqual(floorsAt(() => -85, 0, 0, 44, 76), []);
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/tactics-ground-bake.test.ts`
Expected: FAIL, cannot find module `src/tactics/groundBake.ts`.

- [ ] **Step 3: Write `src/tactics/groundBake.ts`**

```ts
// Bakes a room's floor from the loaded map (dev builds only; spec decision 9): every cell's floors,
// top to bottom, as WorldView.groundAt finds them, into a height field (src/engine/heightField.ts)
// that the dev server writes to src/engine/bosses/<boss>/ground.json.

import { encodeHeightField, STEP_UP, type HeightFieldBox, type HeightFieldData } from "../engine/heightField.ts";

type GroundAt = (x: number, y: number, z: number) => number | undefined;

/**
 * The floors in a column between zLow and zHigh, highest first. groundAt finds the highest floor at
 * most a step above z, WMO faces down to 40 yd below and doodads only 4 yd: the search steps down
 * by 3 yd, and from a floor found within 4 yd to just beneath it.
 */
export function floorsAt(groundAt: GroundAt, x: number, y: number, zLow: number, zHigh: number): number[] {
  const out: number[] = [];
  for (let z = zHigh; z >= zLow - STEP_UP;) {
    const f = groundAt(x, y, z);
    if (f !== undefined && f >= zLow && f <= z + STEP_UP) {
      // A floor above the room (an ornament's top) is not kept, but it hides what is beneath it as any floor does.
      if (f <= zHigh && !out.some((each) => Math.abs(each - f) <= 0.05)) out.push(f);
      // Beneath a floor found within the doodads' reach; a floor further down may have a doodad above it.
      z = f >= z - 4 ? f - STEP_UP - 0.2 : z - 3;
    } else z -= 3;
  }
  return out.sort((a, b) => b - a);
}

/** Every cell of the box (row-major), encoded. */
export function bakeField(groundAt: GroundAt, box: HeightFieldBox): HeightFieldData {
  const cells: number[][] = [];
  for (let j = 0; j < box.ny; j++)
    for (let i = 0; i < box.nx; i++) cells.push(floorsAt(groundAt, box.x0 + i * box.step, box.y0 + j * box.step, box.zLow, box.zHigh));
  return encodeHeightField(box, cells);
}
```

- [ ] **Step 4: Run it and see it pass**

Run: `node --test tests/tactics-ground-bake.test.ts`
Expected: 2 pass.

- [ ] **Step 5: The dev endpoint in `vite.config.ts`**

Add a plugin beside `playbooks()`. Register it with `plugins: [playbooks(), grounds()]`:

```ts
/**
 * The floor bake's store (src/tactics/groundBake.ts), dev server only: POST /__ground/<boss> writes
 * src/engine/bosses/<boss>/ground.json, the height field the boss module's room stands on.
 */
function grounds(): Plugin {
  const folder = resolve(import.meta.dirname, "src/engine/bosses");
  return {
    name: "wotlk-web-grounds",
    configureServer(server) {
      server.middlewares.use("/__ground/", (request, response) => {
        const name = (request.url ?? "").replace(/^\//, "").split("?")[0] ?? "";
        if (!/^[a-z0-9-]+$/.test(name)) { response.statusCode = 400; response.end("bad name"); return; }
        if (request.method !== "POST") { response.statusCode = 405; response.end(); return; }
        let body = "";
        request.on("data", (chunk) => { body += chunk; if (body.length > 8_000_000) request.destroy(); });
        request.on("end", () => {
          try {
            const data = JSON.parse(body) as HeightFieldData;
            heightField(data); // throws on a field that does not decode to its cells
            mkdir(resolve(folder, name), { recursive: true })
              .then(() => writeFile(resolve(folder, name, "ground.json"), `${JSON.stringify(data)}\n`))
              .then(() => response.end("ok"), (error: unknown) => { response.statusCode = 500; response.end(String(error)); });
          } catch (error) {
            response.statusCode = 400;
            response.end(String(error));
          }
        });
      });
    },
  };
}
```

Imports: `mkdir` from `node:fs/promises`, next to `readFile` and `writeFile`. Also import `heightField` and `type HeightFieldData` from `./src/engine/heightField.ts`.

- [ ] **Step 6: `window.tacticsBake` in `src/tactics/WorldMap.ts`** (as built: a private `#bake` registered beside `tacticsWorld`; the code below is its first form)

Put this after the `WorldMap` is made, beside the dev `tacticsWorld`:

```ts
  // Dev builds: bake a boss room's floor from the map (src/tactics/groundBake.ts) into
  // src/engine/bosses/<boss>/ground.json. Waits until the map's geometry around the box's middle stops loading.
  if (import.meta.env.DEV) Object.assign(window, {
    tacticsBake: async (boss: string, box: HeightFieldBox): Promise<{ cells: number; chars: number; ms: number }> => {
      const view = world.view;
      const mx = box.x0 + (box.nx * box.step) / 2, my = box.y0 + (box.ny * box.step) / 2;
      view.place({ map: box.map, x: mx, y: my, z: box.zHigh, facing: 0 });
      for (let last = -1, still = 0; still < 3; ) {
        await new Promise((r) => setTimeout(r, 1000));
        still = view.geometryVersion === last ? still + 1 : 0;
        last = view.geometryVersion;
      }
      const t0 = performance.now();
      const data = bakeField((x, y, z) => view.groundAt(x, y, z), box);
      const ms = performance.now() - t0;
      const response = await fetch(`/__ground/${boss}`, { method: "POST", body: JSON.stringify(data) });
      if (!response.ok) throw new Error(`the ground store: ${response.status} ${await response.text()}`);
      return { cells: box.nx * box.ny, chars: data.runs.length, ms: Math.round(ms) };
    },
  });
```

`world` stands for the page's `WorldMap` variable; use its real name in `main.ts`. Imports: `bakeField` from `./groundBake.ts`, `type HeightFieldBox` from `../engine/heightField.ts`.

- [ ] **Step 7: Typecheck**

Run: `npm run typecheck`
Expected: no errors.

### Task 3: Bake her room

**Files:**
- Create: `src/engine/bosses/deathwhisper/ground.json` (baked)
- Create: `src/engine/bosses/deathwhisper/ground.ts`

- [ ] **Step 1: Bake.** Reload `http://localhost:5174/tactics.html?locale=deDE&boss=marrowgar` (same map 631). In the page, run:

```js
await tacticsBake("deathwhisper", { map: 631, x0: -675, y0: 2125, step: 0.5, nx: 381, ny: 351, zLow: 44, zHigh: 76 })
```

Expected: `{ cells: 133731, chars: …, ms: … }` and the file written. If `chars` is above 600 000, look for the cause (a noisy floor) before going on.

- [ ] **Step 2: `ground.ts`**

```ts
// Lady Deathwhisper's room, the Oratory of the Damned: its floor, rim, stairs and landing, baked at
// 0.5 yd from map 631 (src/tactics/groundBake.ts; tacticsBake("deathwhisper", { map: 631, x0: -675,
// y0: 2125, step: 0.5, nx: 381, ny: 351, zLow: 44, zHigh: 76 })). Her module's RoomDef.ground.

import data from "./ground.json" with { type: "json" };
import { heightField } from "../../heightField.ts";

export const ground = heightField(data).at;
```

### Task 4: She stands where AzerothCore puts her, and a walker climbs the stairs

**Files:**
- Test: `tests/engine-deathwhisper-ground.test.ts`

- [ ] **Step 1: Write the test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { ground } from "../src/engine/bosses/deathwhisper/ground.ts";
import { createWorld, addUnit } from "../src/engine/world.ts";
import { movePoint, movementWith } from "../src/engine/movement.ts";
import { STEP_UP } from "../src/engine/heightField.ts";

// AzerothCore's points (creature.sql guid 201129; boss_lady_deathwhisper.cpp's doors and upper point):
// server z sits up to half a yard above the client's floor.
const points: [string, number, number, number][] = [
  ["her spawn", -634.691, 2211.39, 51.9808],
  ["door 1", -578.7, 2154.2, 51.015], ["door 2", -598.9, 2155.0, 51.015], ["door 3", -619.3, 2154.5, 51.015],
  ["door 4", -578.7, 2269.9, 51.015], ["door 5", -599.0, 2269.3, 51.015], ["door 6", -619.4, 2268.5, 51.015],
  ["the landing", -524.248, 2211.92, 62.9096],
];

test("the field stands AzerothCore's points on the floor (within half a yard)", () => {
  for (const [name, x, y, z] of points) {
    const at = ground(x, y, z);
    assert.ok(at !== undefined && Math.abs(at - z) <= 0.5, `${name}: ${at} for ${z}`);
  }
});

// Walks from a point (feet at about `nearZ`, AzerothCore's height there) to another at 7 yd/s.
function walk(from: { x: number; y: number }, nearZ: number, to: { x: number; y: number }) {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const move = movementWith(ground);
  const walker = addUnit(w, { kind: "player", name: "Tank", pos: from, z: ground(from.x, from.y, nearZ)! });
  movePoint(w, walker, to, 7);
  const zs = [walker.z!];
  for (let i = 0; i < 400 && walker.move.kind === "point"; i++) {
    w.time += w.step; move(w);
    assert.notEqual(ground(walker.pos.x, walker.pos.y, walker.z!), undefined, `off the floor at ${walker.pos.x}, ${walker.pos.y}`);
    zs.push(walker.z!);
  }
  return { walker, zs };
}

test("a walker climbs from the middle of the floor up the stairs to the landing, a step at a time", () => {
  const { walker, zs } = walk({ x: -580, y: 2211 }, 50, { x: -524.248, y: 2211.92 });
  assert.deepEqual(walker.pos, { x: -524.248, y: 2211.92 });
  assert.ok(Math.abs(zs[0]! - 49.5) < 0.3, `starts at ${zs[0]}`);
  assert.ok(Math.abs(walker.z! - 62.9) < 0.3, `ends at ${walker.z}`);
  for (let i = 1; i < zs.length; i++) assert.ok(zs[i]! - zs[i - 1]! <= STEP_UP, `a rise of ${zs[i]! - zs[i - 1]!} at step ${i}`);
});

test("and walks back down to the floor", () => {
  const { walker } = walk({ x: -524.248, y: 2211.92 }, 62.9096, { x: -580, y: 2211 });
  assert.ok(Math.abs(walker.z! - 49.5) < 0.3, `ends at ${walker.z}`);
});
```

- [ ] **Step 2: Run it**

Run: `node --test tests/engine-deathwhisper-ground.test.ts`
Expected: 3 pass. If the walk stops climbing, find where (the stairs' cells) in the field before changing anything.

### Task 5: Check against the live map, the whole suite, record

- [ ] **Step 1: Field against `groundAt` in the browser.** After the bake (same page), import the field and compare 5000 random points of the box at random feet heights (44–76) with `tacticsWorld.view.groundAt`. Expected: almost all agree within 0.1 yd (the nearest-cell rounding moves a point by at most 0.35 yd); list the ones that don't and look at them.
- [ ] **Step 2:** `npm run typecheck`, `npm test` (369 + 9 new pass, 2 skipped), and `node tools/golden.ts` (36 hashes unchanged).
- [ ] **Step 3:** Add a C4 entry to `docs/NIGHT-REPORT.md`: what was baked, the file's size, the checks, and what was not verified.
- [ ] **Step 4:** Ask the owner to commit.
