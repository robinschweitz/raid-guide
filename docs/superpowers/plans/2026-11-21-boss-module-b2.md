# Boss Module, Plan B2: Unit Definitions, Height and Flight

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** What a creature is comes from its boss module: its entry, its display, whether the raid fights it, whether it stays drawn when dead. That replaces the kind tests scattered through abilities, the training page and the tactics editor. Units can carry a height and fly. All of it stays absent for Marrowgar, so the 36 reference runs remain identical.

**Architecture:**
- Spec step 4 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §3 "Units and frame extras", and §5 question 9, decided "carry height"). It builds on B1 (commit 43c6034).
- A unit's definition is looked up from its kind through the world's boss module (`src/engine/units.ts`), not stored on the unit, so the world stays plain data.
- `Unit.z`, `Unit.fly` and a point move's `z` are optional. Events and frames carry `z` only when it is set, so JSON (and the hashes) do not change while it is not.
- Ranges become 3D where AzerothCore measures in 3D: `Unit::IsWithinCombatRange` (Unit.cpp:774–786) and `IsWithinMeleeRange` (790–804), the checks `Spell::CheckRange` (Spell.cpp:7347) calls. Without heights, `dist3` is the plane distance, exactly.
- A walker's z following the room's floor arrives with the floor itself (plan B3, `RoomDef.ground`). The pages drawing a unit's own z come with it too.

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`, `noUnusedLocals`), `node --test`, `node tools/golden.ts`.

**Commits:** only with the owner's go-ahead (AGENTS.md); otherwise leave the changes in the working tree.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/boss.ts` | modify | `UnitDef`; `BossModule.units`. |
| `src/engine/units.ts` | create | `unitDef(world, unit)`, `isAttackable(world, unit)`. |
| `src/engine/bosses/marrowgar/index.ts` | modify | His three unit kinds (creature_template, creature_template_model). |
| `src/engine/abilities.ts` | modify | Threat, auto attack and Death and Decay by `isAttackable`; ranges by `dist3`. |
| `src/engine/recording.ts` | modify | `Recording.boss`; `FrameUnit.z`. |
| `src/training/unitObject.ts` | modify | Display and entry from the definition. |
| `src/training/Adapter.ts`, `src/tactics/FrameObjects.ts`, `src/tactics/Map3D.ts`, `src/tactics/frameUnits.ts` | modify | Pass the definitions; `staysDead`. |
| `src/training/main.ts`, `src/tactics/main.ts`, `src/training/Looks.ts` | modify | Tab targets by `isAttackable`; selection circles from the module's displays; `CREATURE_DISPLAY` goes. |
| `src/engine/types.ts`, `src/engine/geometry.ts`, `src/engine/movement.ts`, `src/engine/stream.ts`, `src/engine/world.ts`, `src/engine/models.ts` | modify | `z`, `fly`, `dist3`, a point move's `z`, events with `z`. |
| `tests/engine-units.test.ts` | create | Definitions, attackable, `dist3`, flight, `z` absent from JSON. |
| `tests/engine-abilities.test.ts`, `tests/engine-conditions.test.ts`, `tests/tactics-3d.test.ts` | modify | `w.boss`; the test module's `units`; hand-made recordings name their boss. |

---

### Task 1: Unit definitions in the module

**Files:**
- Modify: `src/engine/boss.ts`
- Create: `src/engine/units.ts`
- Modify: `src/engine/bosses/marrowgar/index.ts`
- Modify: `src/engine/abilities.ts:47, 129, 138`
- Modify: `src/engine/recording.ts` (`Recording`, `simulate`)
- Modify: `tests/engine-abilities.test.ts:10`, `tests/engine-conditions.test.ts` (test module)
- Test: `tests/engine-units.test.ts`

- [ ] **Step 1: Write the test**

`tests/engine-units.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { isAttackable, unitDef } from "../src/engine/units.ts";
import { bossOf } from "../src/engine/bosses/index.ts";

function world() {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  w.boss = "marrowgar";
  return w;
}

test("Marrowgar's units: creature_template entries, creature_template_model displays, who is fought", () => {
  const units = bossOf("marrowgar").units;
  assert.deepEqual(units["boss"], { entry: 36612, display: 31119, attackable: true, staysDead: true });
  assert.deepEqual(units["spike"], { entry: 36619, display: 31124, attackable: true, staysDead: false });
  assert.deepEqual(units["coldflame"], { entry: 36672, attackable: false, staysDead: false });
});

test("a unit's definition comes from its kind; a player has none; an unknown kind is an error", () => {
  const w = world();
  const boss = addUnit(w, { kind: "boss", name: "Lord Marrowgar", pos: { x: 0, y: 0 } });
  const patch = addUnit(w, { kind: "coldflame", name: "Coldflame", pos: { x: 1, y: 0 } });
  const player = addUnit(w, { kind: "player", name: "Valdris", pos: { x: 2, y: 0 } });
  assert.equal(unitDef(w, boss)?.entry, 36612);
  assert.equal(unitDef(w, player), undefined);
  assert.equal(isAttackable(w, boss), true);
  assert.equal(isAttackable(w, patch), false);
  assert.equal(isAttackable(w, player), false);
  const odd = addUnit(w, { kind: "nobody" as "boss", name: "?", pos: { x: 3, y: 0 } });
  assert.throws(() => unitDef(w, odd), /boss module "marrowgar" has no unit kind "nobody"/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-units.test.ts`
Expected: FAIL, `Cannot find module '…/src/engine/units.ts'`.

- [ ] **Step 3: `UnitDef` and the module field**

In `src/engine/boss.ts`, add after `ReactionDef`:

```ts
/** A creature kind of the fight (the key is Unit.kind). */
export interface UnitDef {
  /** creature_template entry. */
  entry: number;
  /** creature_template_model's display; none for an invisible trigger (nothing is drawn). */
  display?: number;
  /** A creature the raid fights: it keeps a threat list and takes the abilities' and bots' hits. */
  attackable: boolean;
  /** Still drawn once dead (a boss lies dead; a spike is gone). */
  staysDead: boolean;
}
```

In `interface BossModule`, after `spells`, add:

```ts
  /** His creatures by Unit.kind ("player" is the engine's own). */
  units: Readonly<Record<string, UnitDef>>;
```

- [ ] **Step 4: Write `src/engine/units.ts`**

```ts
// A unit's definition (entry, display, whether the raid fights it) from its kind through the world's
// boss module, so a unit carries no copy of it and the world stays plain data. Players have none.

import type { UnitDef } from "./boss.ts";
import type { Unit, World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";

/** The definition of a creature of the world's boss; undefined for a player or outside a boss fight. */
export function unitDef(world: World, unit: Unit): UnitDef | undefined {
  if (unit.kind === "player" || !world.boss) return undefined;
  const module = bossOf(world.boss);
  const def = module.units[unit.kind];
  if (!def) throw new Error(`boss module "${module.id}" has no unit kind "${unit.kind}"`);
  return def;
}

/** A creature the raid fights (it keeps a threat list; abilities and bots hit it). */
export const isAttackable = (world: World, unit: Unit): boolean => unitDef(world, unit)?.attackable ?? false;
```

- [ ] **Step 5: Marrowgar's units**

In `src/engine/bosses/marrowgar/index.ts`, after `spells: MARROWGAR.spells,`, add:

```ts
  // creature_template 36612 / 36619 / 36672 (npc_coldflame, an invisible trigger) and their
  // creature_template_model displays (31119, 31124).
  units: {
    boss: { entry: 36612, display: 31119, attackable: true, staysDead: true },
    spike: { entry: 36619, display: 31124, attackable: true, staysDead: false },
    coldflame: { entry: 36672, attackable: false, staysDead: false },
  },
```

In `tests/engine-conditions.test.ts`, in the test `module`, after `spells: { … },` add `units: {},`.

- [ ] **Step 6: Run the test**

Run: `node --test tests/engine-units.test.ts`
Expected: PASS, 2 tests.

- [ ] **Step 7: Abilities ask the definition**

In `src/engine/abilities.ts`, add to the imports:

```ts
import { isAttackable } from "./units.ts";
```

Replace in `strike`:

```ts
  if (target.kind === "boss") addThreat(target, caster, amount * PRESENCE_THREAT * threatMod);
```

with:

```ts
  if (isAttackable(world, target)) addThreat(target, caster, amount * PRESENCE_THREAT * threatMod);
```

In the `abilities` system, replace `target.kind !== "player"` (the auto attack's condition) with `isAttackable(world, target)`, and in the Death and Decay loop replace:

```ts
        if (enemy.alive && enemy.kind !== "player" && enemy.kind !== "coldflame" && dist(enemy.pos, ai.dnd) <= 10 + enemy.combatReach) strike(world, unit, enemy, 49938, 62 + 450, 1.9);
```

with:

```ts
        if (enemy.alive && isAttackable(world, enemy) && dist(enemy.pos, ai.dnd) <= 10 + enemy.combatReach) strike(world, unit, enemy, 49938, 62 + 450, 1.9);
```

A spike struck by the player now gets a threat entry too, as every attackable creature keeps a threat list. Nothing reads a spike's threat, and no reference run has a played character, so the hashes do not move.

In `tests/engine-abilities.test.ts`, the test world has no boss id, so the boss would not count as attackable. After `const w = createWorld({ seed: 1, difficulty: "10n" });` add:

```ts
  w.boss = "marrowgar";
```

- [ ] **Step 8: The recording names its boss**

In `src/engine/recording.ts`, replace:

```ts
export interface Recording { frames: Frame[]; summary: Summary; events: StreamEvent[]; seconds: number }
```

with:

```ts
export interface Recording {
  /** The boss module's id (the pages look up his unit definitions). */
  boss: string;
  frames: Frame[];
  summary: Summary;
  events: StreamEvent[];
  seconds: number;
}
```

and in `simulate` replace:

```ts
  return { frames, summary: summarise(world, options.playbook, bossAt), events: world.events, seconds: world.time / 1000 };
```

with:

```ts
  return { boss: world.boss!, frames, summary: summarise(world, options.playbook, bossAt), events: world.events, seconds: world.time / 1000 };
```

- [ ] **Step 9: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node tools/golden.ts`
Expected: `all 36 runs identical` (the hash covers events, frames and summary, not `boss`).

Run: `npm test`
Expected: all pass (2 skipped).

- [ ] **Step 10: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/boss.ts src/engine/units.ts src/engine/bosses/marrowgar/index.ts src/engine/abilities.ts src/engine/recording.ts tests/engine-units.test.ts tests/engine-abilities.test.ts tests/engine-conditions.test.ts
git commit -m "Unit definitions in the boss module; abilities ask whether a creature is fought"
```

---

### Task 2: The pages read the definitions

**Files:**
- Modify: `src/training/unitObject.ts:1-41`
- Modify: `src/training/Adapter.ts:66-72, 109-111`
- Modify: `src/tactics/FrameObjects.ts:21-30`
- Modify: `src/tactics/Map3D.ts:116`
- Modify: `src/tactics/frameUnits.ts:35-58`
- Modify: `src/training/main.ts:223`
- Modify: `src/tactics/main.ts:19, 69-78`
- Modify: `src/training/Looks.ts:1-6`

- [ ] **Step 1: `createUnitObject` takes the definition**

In `src/training/unitObject.ts`:

Replace the header comment's first sentence and the imports:

```ts
// A unit as the client's world object, so the 3D renderer draws it: the boss's and the spikes'
// creature displays, the ten characters' looks and gear (Looks.ts, Gear.ts). Used by the training
// page (Adapter) and the tactics editor's 3D view (FrameObjects). Coldflame has none (its NPC is an
// invisible trigger; the views draw its patches as ground marks).

import { TYPE_ID, type WorldObject } from "../world/WorldState.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";
import { CLASS_ID, CREATURE_DISPLAY, LOOKS, nativeDisplay } from "./Looks.ts";
import { GEAR } from "./Gear.ts";
```

with:

```ts
// A unit as the client's world object, so the 3D renderer draws it: a creature's display from its
// boss module's definition (UnitDef), the ten characters' looks and gear (Looks.ts, Gear.ts). Used by
// the training page (Adapter) and the tactics editor's 3D view (FrameObjects). A creature without a
// display (Coldflame, an invisible trigger) has none; the views draw its zones as ground marks.

import { TYPE_ID, type WorldObject } from "../world/WorldState.ts";
import { OBJECT_FIELDS as O, UNIT_FIELDS as F } from "../generated/protocol.ts";
import { CLASS_ID, LOOKS, nativeDisplay } from "./Looks.ts";
import { GEAR } from "./Gear.ts";
import type { UnitDef } from "../engine/boss.ts";
```

Replace the function's head and the creature branches:

```ts
export function createUnitObject(unit: UnitLike): WorldObject | undefined {
  const fields = new Map<number, number>();
  let type: number = TYPE_ID.unit;
  if (unit.kind === "boss") fields.set(F.UNIT_FIELD_DISPLAYID, CREATURE_DISPLAY.boss);
  else if (unit.kind === "spike") fields.set(F.UNIT_FIELD_DISPLAYID, CREATURE_DISPLAY.spike);
  else if (unit.kind === "player") {
```

with:

```ts
/** `def`: the creature's definition (none for a player). */
export function createUnitObject(unit: UnitLike, def: UnitDef | undefined): WorldObject | undefined {
  const fields = new Map<number, number>();
  let type: number = TYPE_ID.unit;
  if (def) {
    if (def.display === undefined) return undefined;
    fields.set(F.UNIT_FIELD_DISPLAYID, def.display);
  } else if (unit.kind === "player") {
```

and replace:

```ts
  fields.set(O.OBJECT_FIELD_ENTRY, unit.kind === "boss" ? 36612 : unit.kind === "spike" ? 36619 : 0);
```

with:

```ts
  fields.set(O.OBJECT_FIELD_ENTRY, def?.entry ?? 0);
```

- [ ] **Step 2: The training page's adapter**

In `src/training/Adapter.ts`, add to the imports:

```ts
import { unitDef } from "../engine/units.ts";
```

replace in `#apply`:

```ts
        const object = this.#create(unit);
```

with:

```ts
        const object = this.#create(unit, world);
```

and replace `#create`:

```ts
  #create(unit: Unit): WorldObject | undefined {
    return createUnitObject({ id: unit.id, kind: unit.kind, name: unit.name, cls: unit.cls, x: unit.pos.x, y: unit.pos.y, z: this.ground(unit.pos.x, unit.pos.y), facing: unit.facing, runSpeed: unit.runSpeed });
  }
```

with:

```ts
  #create(unit: Unit, world: World): WorldObject | undefined {
    return createUnitObject({ id: unit.id, kind: unit.kind, name: unit.name, cls: unit.cls, x: unit.pos.x, y: unit.pos.y, z: this.ground(unit.pos.x, unit.pos.y), facing: unit.facing, runSpeed: unit.runSpeed }, unitDef(world, unit));
  }
```

(`World` is imported there already for `sync`; if `tsc` says otherwise, add it to the `types.ts` import.)

- [ ] **Step 3: The tactics editor's 3D units**

In `src/tactics/frameUnits.ts`, add to the imports:

```ts
import { bossOf } from "../engine/bosses/index.ts";
```

In `unitsAt`, before `return a.units.map(`, add:

```ts
  const defs = bossOf(recording.boss).units;
```

and replace:

```ts
      shown: u.kind === "player" || u.kind === "boss" ? true : now.alive,
```

with:

```ts
      shown: u.kind === "player" || defs[u.kind]?.staysDead === true ? true : now.alive,
```

In `src/tactics/FrameObjects.ts`, add to the imports:

```ts
import type { UnitDef } from "../engine/boss.ts";
```

replace the `update` signature and its creation call:

```ts
  update(units: readonly UnitAt[], playing: boolean, engaged: boolean): void {
```

```ts
        object = createUnitObject({ id: u.id, kind: u.kind, name: u.name, cls: u.cls, x: u.x, y: u.y, z: this.ground(u.x, u.y), facing: u.facing });
```

with:

```ts
  update(units: readonly UnitAt[], playing: boolean, engaged: boolean, defs: Readonly<Record<string, UnitDef>>): void {
```

```ts
        object = createUnitObject({ id: u.id, kind: u.kind, name: u.name, cls: u.cls, x: u.x, y: u.y, z: this.ground(u.x, u.y), facing: u.facing }, u.kind === "player" ? undefined : defs[u.kind]);
```

and update the doc comment above `update` to:

```ts
  /** Takes the units at a moment; `engaged` whether the fight has begun (weapons drawn); `defs` the boss's creatures. */
```

In `src/tactics/Map3D.ts`, add to the imports:

```ts
import { bossOf } from "../engine/bosses/index.ts";
```

and replace:

```ts
    this.#world.units.update(units, moment.playing, zero !== null && moment.t >= zero);
```

with:

```ts
    this.#world.units.update(units, moment.playing, zero !== null && moment.t >= zero, bossOf(moment.recording.boss).units);
```

- [ ] **Step 4: Tab targets, selection circles, `CREATURE_DISPLAY` goes**

In `src/training/main.ts`, add to the imports:

```ts
import { isAttackable } from "../engine/units.ts";
```

and replace:

```ts
        const enemies = inWorld(world).filter((u) => u.alive && (u.kind === "boss" || u.kind === "spike")).sort((a, b) => dist(a.pos, me.pos) - dist(b.pos, me.pos));
```

with:

```ts
        const enemies = inWorld(world).filter((u) => u.alive && isAttackable(world, u)).sort((a, b) => dist(a.pos, me.pos) - dist(b.pos, me.pos));
```

In `src/tactics/main.ts`, replace the import:

```ts
import { CREATURE_DISPLAY } from "../training/Looks.ts";
```

with:

```ts
import { bossOf } from "../engine/bosses/index.ts";
```

and replace:

```ts
      return { boss: radius(CREATURE_DISPLAY.boss), spike: radius(CREATURE_DISPLAY.spike) };
```

with:

```ts
      const units = bossOf(book.boss).units;
      const display = (kind: string) => {
        const id = units[kind]?.display;
        if (id === undefined) throw new Error(`boss module "${book.boss}" has no display for "${kind}"`);
        return id;
      };
      return { boss: radius(display("boss")), spike: radius(display("spike")) };
```

(The selection circles of "spike" are the editor's Marrowgar drawing; they move to the module's `show` in plan C.)

In `src/training/Looks.ts`, delete:

```ts
/** creature_template_model: Lord Marrowgar 36612 → 31119, Bone Spike 36619 → 31124. */
export const CREATURE_DISPLAY = { boss: 31119, spike: 31124 } as const;

```

and change the header's first sentence to: `// What the ten characters look like in the client's renderer: a race, a gender and looks (the client's`. Keep the rest of the header.

- [ ] **Step 5: The 3D test's hand-made recordings name their boss**

`tests/tactics-3d.test.ts` builds recordings by hand. In its `run` helper (line 10), replace:

```ts
const run = (frames: Frame[]): Recording => ({ frames, summary: {} as Recording["summary"], events: [], seconds: frames.at(-1)!.t / 1000 });
```

with:

```ts
const run = (frames: Frame[]): Recording => ({ boss: "marrowgar", frames, summary: {} as Recording["summary"], events: [], seconds: frames.at(-1)!.t / 1000 });
```

Its test "a spike shows only while it stands; a dead player still shows, dead" now runs through Marrowgar's definitions (`staysDead`). It must pass unchanged.

- [ ] **Step 6: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `Get-ChildItem -Recurse -Include *.ts src,tests,tools | Select-String -SimpleMatch 'CREATURE_DISPLAY'`
Expected: no output.

Run: `node tools/golden.ts` → `all 36 runs identical`; `npm test` → all pass (2 skipped).

- [ ] **Step 7: The pages in the browser**

With the preview servers `gateway` and `web` running, in a tab of your own:
1. `http://localhost:5174/tactics.html?locale=deDE&start=spikes&mode=10n&seed=7`. Switch to 3D, then go to a moment while a spike stands (about 8.5 s). Check:
   - Lord Mark'gar and the spike are drawn;
   - in `window.tacticsWorld.units.objects()`, the boss has entry 36612 and display 31119 (`fields.get(3)` and `fields.get(67)`), the spike 36619 and 31124;
   - after the spike dies (about 10 s) it is gone, while a dead boss stays drawn;
   - the selection circles are drawn in 2D.
2. `http://localhost:5174/training.html?locale=deDE&start=spikes&mode=10n&seed=7`:
   - Mark'gar is drawn;
   - Tab targets him, and a spike once one stands.
3. On both pages, the console shows no errors other than the known 404s for missing map files.

- [ ] **Step 8: Commit (with the owner's go-ahead)**

```powershell
git add tests/tactics-3d.test.ts src/training/unitObject.ts src/training/Adapter.ts src/tactics/FrameObjects.ts src/tactics/Map3D.ts src/tactics/frameUnits.ts src/training/main.ts src/tactics/main.ts src/training/Looks.ts
git commit -m "Pages draw and target creatures by the boss module's definitions"
```

---

### Task 3: Height and flight in the engine

**Files:**
- Modify: `src/engine/types.ts` (`Unit`, `Move`)
- Modify: `src/engine/geometry.ts`
- Modify: `src/engine/movement.ts`
- Modify: `src/engine/stream.ts:7-10`
- Modify: `src/engine/world.ts:52` (spawn event)
- Modify: `src/engine/models.ts:25`
- Modify: `src/engine/abilities.ts:104, 129`
- Modify: `src/engine/recording.ts` (`FrameUnit`, `frameOf`)
- Test: `tests/engine-units.test.ts`

- [ ] **Step 1: Write the tests**

Append to `tests/engine-units.test.ts` (move the new imports to the top):

```ts
import { dist, dist3 } from "../src/engine/geometry.ts";
import { movePoint, movement } from "../src/engine/movement.ts";
import { inReach } from "../src/engine/models.ts";

test("dist3 is the plane distance while either height is unknown, else the 3D one", () => {
  const a = { x: 0, y: 0 }, b = { x: 3, y: 4 };
  assert.equal(dist3(a, undefined, b, 10), dist(a, b));
  assert.equal(dist3(a, 2, b, undefined), 5);
  assert.equal(dist3(a, 0, b, 12), 13);
});

test("a flier flies straight to a point and its height; a walker's height is untouched", () => {
  const w = world();
  const flier = addUnit(w, { kind: "player", name: "Healer", pos: { x: 0, y: 0 }, z: 50, fly: true });
  const walker = addUnit(w, { kind: "player", name: "Tank", pos: { x: 0, y: 5 }, z: 51 });
  movePoint(w, flier, { x: 6, y: 0 }, 7, 0, undefined, 58);
  movePoint(w, walker, { x: 6, y: 5 }, 7, 0, undefined, 70);
  for (let i = 0; i < 40; i++) { w.time += w.step; movement(w); }
  assert.deepEqual([flier.pos, flier.z], [{ x: 6, y: 0 }, 58]);
  assert.deepEqual([walker.pos, walker.z], [{ x: 6, y: 5 }, 51]);
});

test("reach is 3D once both heights are known (Unit::IsWithinCombatRange)", () => {
  const w = world();
  const bot = addUnit(w, { kind: "player", name: "Mage", role: "ranged", pos: { x: 0, y: 0 } });
  const add = addUnit(w, { kind: "spike", name: "Bone Spike", pos: { x: 30, y: 0 } });
  assert.equal(inReach(bot, add), true);
  bot.z = 0; add.z = 30;
  assert.equal(inReach(bot, add), false);
});

test("a unit without a height spawns, moves and stops without a z in the stream (the JSON stays as before)", () => {
  const w = world();
  const u = addUnit(w, { kind: "player", name: "Valdris", pos: { x: 0, y: 0 } });
  movePoint(w, u, { x: 1, y: 0 }, 7);
  for (let i = 0; i < 10; i++) { w.time += w.step; movement(w); }
  assert.ok(w.events.length >= 3);
  for (const event of w.events) assert.equal("z" in event, false, JSON.stringify(event));
  const h = addUnit(w, { kind: "player", name: "High", pos: { x: 0, y: 0 }, z: 62.9 });
  assert.equal(w.events.find((e) => e.e === "spawn" && e.unit === h.id && "z" in e && e.z === 62.9) !== undefined, true);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-units.test.ts`
Expected: FAIL, `dist3` is not exported from geometry.ts (a SyntaxError on import).

- [ ] **Step 3: `dist3`**

Append to `src/engine/geometry.ts`, and change its header comment's second sentence to `// Heights are optional (Unit.z): ranges use dist3, which is this plane distance while either is unknown.`:

```ts
/**
 * The distance in 3D when both heights are known, else in the plane: AzerothCore's ranges are 3D
 * (Unit::IsWithinCombatRange, Unit.cpp:774–786; IsWithinMeleeRange, 790–804; Spell::CheckRange,
 * Spell.cpp:7347, calls them). Without heights this is exactly `dist`.
 */
export function dist3(a: Vec, az: number | undefined, b: Vec, bz: number | undefined): number {
  const flat = dist(a, b);
  return az === undefined || bz === undefined ? flat : Math.hypot(flat, bz - az);
}
```

- [ ] **Step 4: `z`, `fly` and a point move's height**

In `src/engine/types.ts`, in `Move`, replace:

```ts
  | { kind: "point"; to: Vec; speed: number; id: number }
```

with:

```ts
  /** `z`: the height a flier rises or sinks to (a walker's follows the floor). */
  | { kind: "point"; to: Vec; z?: number; speed: number; id: number }
```

and in `Unit`, after `pos: Vec;`, add:

```ts
  /** Its height (feet of the map), when the room has a floor or it flies; absent in a flat room. */
  z?: number;
  /** It flies: a point move takes it straight to the point's height. */
  fly?: boolean;
```

- [ ] **Step 5: The stream carries a height when there is one**

In `src/engine/stream.ts`, replace:

```ts
  | { t: number; e: "spawn"; unit: number; name: string; kind: string; pos: Vec; hp: number }
  | { t: number; e: "despawn"; unit: number }
  | { t: number; e: "move"; unit: number; to: Vec; speed: number; target?: number }
  | { t: number; e: "stop"; unit: number; pos: Vec }
```

with:

```ts
  // `z`: the height, only when the unit has one (a flat room's events are as before).
  | { t: number; e: "spawn"; unit: number; name: string; kind: string; pos: Vec; z?: number; hp: number }
  | { t: number; e: "despawn"; unit: number }
  | { t: number; e: "move"; unit: number; to: Vec; z?: number; speed: number; target?: number }
  | { t: number; e: "stop"; unit: number; pos: Vec; z?: number }
```

In `src/engine/world.ts`, `addUnit`, replace:

```ts
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind: unit.kind, pos: { ...unit.pos }, hp: unit.hp });
```

with:

```ts
  emit(world, { e: "spawn", unit: unit.id, name: unit.name, kind: unit.kind, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}), hp: unit.hp });
```

(The key order, `pos` before `hp`, is the old one; `z` only appears between them when set.)

- [ ] **Step 6: Movement**

In `src/engine/movement.ts`:

Replace `movePoint` and `stopMoving`:

```ts
/** Starts a point move (MotionMaster::MovePoint / MoveCharge); `id` is reported on arrival. */
export function movePoint(world: World, unit: Unit, to: Vec, speed: number, id = 0, target?: number): void {
  unit.move = { kind: "point", to: { ...to }, speed, id };
  unit.facing = angleTo(unit.pos, to);
  emit(world, target === undefined ? { e: "move", unit: unit.id, to: { ...to }, speed } : { e: "move", unit: unit.id, to: { ...to }, speed, target });
}

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });
}
```

with:

```ts
/**
 * Starts a point move (MotionMaster::MovePoint / MoveCharge); `id` is reported on arrival. `z`: the
 * height a flier goes to (a walker's follows the floor).
 */
export function movePoint(world: World, unit: Unit, to: Vec, speed: number, id = 0, target?: number, z?: number): void {
  unit.move = { kind: "point", to: { ...to }, ...(z !== undefined ? { z } : {}), speed, id };
  unit.facing = angleTo(unit.pos, to);
  const height = z !== undefined ? { z } : {};
  emit(world, target === undefined ? { e: "move", unit: unit.id, to: { ...to }, ...height, speed } : { e: "move", unit: unit.id, to: { ...to }, ...height, speed, target });
}

/** A stop event at the unit's place (its height only when it has one). */
const stopEvent = (unit: Unit) => ({ e: "stop" as const, unit: unit.id, pos: { ...unit.pos }, ...(unit.z !== undefined ? { z: unit.z } : {}) });

export function stopMoving(world: World, unit: Unit): void {
  const wasMoving = unit.move.kind === "point" || (unit.move.kind === "chase" && unit.move.moving);
  unit.move = { kind: "none" };
  if (wasMoving) emit(world, stopEvent(unit));
}
```

In `movement`, replace the point branch:

```ts
    if (move.kind === "point") {
      unit.pos = moveTowards(unit.pos, move.to, move.speed * seconds);
      if (unit.pos.x === move.to.x && unit.pos.y === move.to.y) {
        unit.move = { kind: "none" };
        unit.ai.arrived = move.id;
        emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });
      }
```

with:

```ts
    if (move.kind === "point") {
      const step = move.speed * seconds;
      if (unit.fly && move.z !== undefined && unit.z !== undefined) {
        // A flier: straight through the air, the step shared between the plane and the height.
        const flat = dist(unit.pos, move.to), rise = move.z - unit.z, length = Math.hypot(flat, rise);
        const share = length <= step ? 1 : step / length;
        unit.pos = share === 1 ? { ...move.to } : moveTowards(unit.pos, move.to, flat * share);
        unit.z = share === 1 ? move.z : unit.z + rise * share;
      } else unit.pos = moveTowards(unit.pos, move.to, step);
      if (unit.pos.x === move.to.x && unit.pos.y === move.to.y && (!unit.fly || move.z === undefined || unit.z === move.z)) {
        unit.move = { kind: "none" };
        unit.ai.arrived = move.id;
        emit(world, stopEvent(unit));
      }
```

and in the chase branch replace both `emit(world, { e: "stop", unit: unit.id, pos: { ...unit.pos } });` with `emit(world, stopEvent(unit));`.

Why a walker is the same as before: without `fly`, the branch is the old `moveTowards` call, and the arrival test reduces to the old one. `stopEvent` adds `z` only when the unit has one.

- [ ] **Step 7: Reach and the player's ranges in 3D**

In `src/engine/models.ts`, change the geometry import to `import { dist3, type Vec } from "./geometry.ts";` (drop `dist` if `tsc` names it unused) and replace:

```ts
export const inReach = (bot: Unit, target: Unit, from: Vec = bot.pos): boolean => dist(from, target.pos) <= reach(bot, target);
```

with:

```ts
/** Whether a bot standing at `from` (its own position by default, at its own height) can hit the target; 3D when both have heights. */
export const inReach = (bot: Unit, target: Unit, from: Vec = bot.pos): boolean => dist3(from, bot.z, target.pos, target.z) <= reach(bot, target);
```

(Delete the old one-line doc comment above it, which this replaces.)

In `src/engine/abilities.ts`, add `dist3` to the geometry import, and replace:

```ts
    if (dist(caster.pos, target.pos) > reach) return "range";
```

with:

```ts
    if (dist3(caster.pos, caster.z, target.pos, target.z) > reach) return "range";
```

and in the auto attack's condition replace `dist(unit.pos, target.pos) <= meleeRange(unit, target)` with `dist3(unit.pos, unit.z, target.pos, target.z) <= meleeRange(unit, target)`.

- [ ] **Step 8: Frames carry a height when there is one**

In `src/engine/recording.ts`, in `FrameUnit`, after `y: number;`, add:

```ts
  /** Its height, only when it has one. */
  z?: number;
```

and in `frameOf` replace:

```ts
    units.push({ id: u.id, kind: u.kind, name: u.name, slot: run.slotOf[u.id] ?? null, cls: u.cls, x: u.pos.x, y: u.pos.y, facing: u.facing, hp: u.hp, maxHp: u.maxHp, alive: u.alive, auras: u.auras.map((a) => a.spell) });
```

with:

```ts
    units.push({ id: u.id, kind: u.kind, name: u.name, slot: run.slotOf[u.id] ?? null, cls: u.cls, x: u.pos.x, y: u.pos.y, ...(u.z !== undefined ? { z: u.z } : {}), facing: u.facing, hp: u.hp, maxHp: u.maxHp, alive: u.alive, auras: u.auras.map((a) => a.spell) });
```

- [ ] **Step 9: Check**

Run: `npx tsc --noEmit -p .`
Expected: no output. If `dist` is unused in `abilities.ts` now, keep it only if Death and Decay still uses it (it does: `dist(enemy.pos, ai.dnd)`, a ground circle, 2D as AzerothCore's area targets on the floor).

Run: `node --test tests/engine-units.test.ts`
Expected: PASS, 6 tests.

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`.

Run: `npm test`
Expected: all pass (2 skipped).

- [ ] **Step 10: Commit (with the owner's go-ahead)**

```powershell
git add src/engine/types.ts src/engine/geometry.ts src/engine/movement.ts src/engine/stream.ts src/engine/world.ts src/engine/models.ts src/engine/abilities.ts src/engine/recording.ts tests/engine-units.test.ts
git commit -m "Height and flight in the engine: optional z and fly, dist3 for ranges, z in events and frames only when set"
```

---

## After this plan

Plan B3 (spec step 5) adds:
- **Starts:** labels and recipes; `Start` becomes a string, which touches the scenario, the training start page and the editor's top bar.
- **`RoomDef`:** `home`, `entrance`, `floor`, `probe`, `cut`, `lines`, `castBarHeight` and the optional `ground(x, y, nearZ)`.
  - It replaces `MARROWGAR.gateX`, `entranceOf`'s literal and the floor literals 42/46/47 in the pages.
  - A walker's z then follows `ground` after each step.
  - The pages draw a unit's own z when it has one.
- **The cap:** from the module instead of `FIGHT_CAP`.

Plan C keeps names and texts (`training/main.ts`'s `nameOf` by kind, `Hud.ts`'s yell filter), the editor's spike drawing, the format change and the grep gate.
