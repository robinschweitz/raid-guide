# Boss Module, Plan A: Reference Runs, Registry, Triggers as Data

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Marrowgar's fight runs through a boss module (`src/engine/bosses/marrowgar/`) that the scenario and the director read. His phase triggers are data conditions instead of code in the director, and 36 stored reference runs prove nothing changed.

**Architecture:** The spec is [docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md); this is part A of its migration (the golden tool, steps 1–2).
- A boss is a plain object (`BossModule`) in a registry, looked up by the playbook's `boss` id, so the world stays plain, serialisable data.
- The director keeps the engine's own triggers: `normal`, `countdown` and `pull`.
- Every other `when` of a playbook phase is a `TriggerDef` of the boss module. Its condition comes from a closed set of building blocks in `src/engine/conditions.ts`.
- Plans B and C come after this plan's result:
  - B: the reflexes (zones, pursuits, targets, reactions, mechanic rules), unit flags with height, and starts/room/cap.
  - C: names and texts, the `Frame.marks` / `Summary.checks` format change, `creature.ts`, the grep gate, and baking Deathwhisper's room.

**Tech Stack:** TypeScript (strict, `exactOptionalPropertyTypes`, `noUnusedLocals`, `verbatimModuleSyntax`), Node 24's built-in test runner (`node --test`, TS stripped natively), `node:crypto` for the hashes.

**Commits:** the owner decides when to commit (AGENTS.md). Each task ends in a commit step: run it only with the owner's go-ahead for this plan; otherwise leave the changes staged and go on.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `tools/golden.ts` | create | The 36 reference runs: hash them, compare or `--write`. |
| `tests/golden/marrowgar.playbook.json` | create | A frozen copy of the plan the reference runs use, so the owner's editing never moves them. |
| `tests/golden/marrowgar.json` | create (generated) | The stored hashes. |
| `tests/engine-golden.test.ts` | create | Fails when a run's hash changes. |
| `tests/engine-director-triggers.test.ts` | create | Pins `after-storm` and `spikes` (the reference runs do not cover them). |
| `src/engine/bosses/marrowgar.ts` → `src/engine/bosses/marrowgar/script.ts` | move | His script, unchanged except import paths and exported event ids. |
| `src/engine/boss.ts` | create | `BossModule`, `TriggerDef`, `StartDef`. |
| `src/engine/bosses/index.ts` | create | `BOSSES`, `bossOf(id)`. |
| `src/engine/bosses/marrowgar/index.ts` | create | Marrowgar's module. |
| `src/engine/conditions.ts` | create (Task 4) | `Condition`, `holds`, `trackEnded`. |
| `src/engine/types.ts` | modify | `World.boss`; `RunState.auraOn/auraEnded` replace `wasStorm/lastStormEnd`. |
| `src/engine/scenario.ts` | modify | Spawn, engage and systems from the module. |
| `src/engine/director.ts` | modify | Triggers from the module, the edge flag from the definition. |
| `src/engine/recording.ts` | modify | `boss(world)` instead of unit 0. |
| `tests/engine-boss-modules.test.ts` | create | Registry and module validity (every name a condition uses is declared). |
| `tests/engine-conditions.test.ts` | create | Each condition building block. |

The importers of the moved file (path `bosses/marrowgar.ts` → `bosses/marrowgar/script.ts`):
- `src/engine/{bots,director,recording,scenario}.ts`
- `src/tactics/{castBar,casts,FrameVisuals,main,TacticsPage,Timeline}.ts`
- `src/training/{main,Visuals}.ts`
- `tests/{engine-abilities,engine-marrowgar,tactics-casts}.test.ts`

---

### Task 1: The reference runs as a tool and a test

**Files:**
- Create: `tools/golden.ts`
- Create: `tests/golden/marrowgar.playbook.json` (copy)
- Create: `tests/golden/marrowgar.json` (generated)
- Test: `tests/engine-golden.test.ts`

- [ ] **Step 1: Freeze the plan the reference runs use**

```powershell
New-Item -ItemType Directory -Force tests/golden
Copy-Item server/playbooks/marrowgar.json tests/golden/marrowgar.playbook.json
```

- [ ] **Step 2: Write the test**

`tests/engine-golden.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GOLDEN_FILE, goldenHashes, goldenPlaybook } from "../tools/golden.ts";

test("the 36 Marrowgar reference runs keep their hashes (node tools/golden.ts)", () => {
  const stored = JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> };
  const now = goldenHashes(goldenPlaybook());
  const changed = Object.keys(stored.hashes).filter((run) => now[run] !== stored.hashes[run]);
  assert.deepEqual(changed, [], `runs whose hash changed: ${changed.join(", ")}`);
  assert.equal(Object.keys(now).length, 36);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-golden.test.ts`
Expected: FAIL, `Cannot find module '…/tools/golden.ts'`.

- [ ] **Step 4: Write the tool**

`tools/golden.ts`:

```ts
// The reference runs (docs/superpowers/specs/2026-11-21-boss-module-design.md, the owner's decision 4):
// 36 Marrowgar runs (4 difficulties × 3 starts × 3 seeds, 150 s each) on a frozen copy of his plan,
// each hashed over its events, frames and summary. A refactor must keep every hash; a change to the
// fight renews them on purpose (and the commit shows it):
//   node tools/golden.ts           compares with tests/golden/marrowgar.json, names the runs that differ
//   node tools/golden.ts --write   stores the current hashes
// The plan is frozen (tests/golden/marrowgar.playbook.json) so the owner's editing never moves them.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Start } from "../src/engine/scenario.ts";
import type { World } from "../src/engine/types.ts";

export const GOLDEN_FILE = "tests/golden/marrowgar.json";
const PLAYBOOK_FILE = "tests/golden/marrowgar.playbook.json";
const DIFFICULTIES: readonly World["difficulty"][] = ["10n", "10h", "25n", "25h"];
const STARTS: readonly Start[] = ["storm", "pull", "spikes"];
const SEEDS = [1, 7, 42] as const;

export const goldenPlaybook = (): Playbook => JSON.parse(readFileSync(PLAYBOOK_FILE, "utf8")) as Playbook;

/** Every reference run's hash (12 hex digits of SHA-1), by "difficulty start seed". */
export function goldenHashes(playbook: Playbook): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const difficulty of DIFFICULTIES)
    for (const start of STARTS)
      for (const seed of SEEDS) {
        const r = simulate({ playbook, start, difficulty, seed, seconds: 150 });
        hashes[`${difficulty} ${start} ${seed}`] = createHash("sha1")
          .update(JSON.stringify(r.events)).update(JSON.stringify(r.frames)).update(JSON.stringify(r.summary))
          .digest("hex").slice(0, 12);
      }
  return hashes;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/golden.ts")) {
  const now = goldenHashes(goldenPlaybook());
  if (process.argv.includes("--write")) {
    writeFileSync(GOLDEN_FILE, `${JSON.stringify({ hashes: now }, null, 2)}\n`);
    console.log(`wrote ${Object.keys(now).length} hashes to ${GOLDEN_FILE}`);
  } else {
    const stored = (JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> }).hashes;
    const changed = Object.keys(stored).filter((run) => now[run] !== stored[run]);
    console.log(changed.length ? `changed: ${changed.join(", ")}` : `all ${Object.keys(stored).length} runs identical`);
    process.exitCode = changed.length ? 1 : 0;
  }
}
```

- [ ] **Step 5: Store the hashes and run the test**

Run: `node tools/golden.ts --write`
Expected: `wrote 36 hashes to tests/golden/marrowgar.json`

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`

Run: `node --test tests/engine-golden.test.ts`
Expected: PASS (about 4 s).

- [ ] **Step 6: Type-check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

- [ ] **Step 7: Commit (with the owner's go-ahead)**

```powershell
git add tools/golden.ts tests/golden tests/engine-golden.test.ts
git commit -m "Reference runs: 36 Marrowgar runs hashed, tool and test"
```

---

### Task 2: Pin the two triggers the reference runs do not cover

The reference runs never use `after-storm` or `spikes`: no phase of the plan names them. These tests record today's exact stage switches, so the rewrite in Task 4 must keep them. They pass on the current code; that is the point.

**Files:**
- Test: `tests/engine-director-triggers.test.ts`

- [ ] **Step 1: Write the tests**

`tests/engine-director-triggers.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/engine/recording.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Playbook } from "../src/engine/playbook.ts";

// Today's behaviour, measured on 21 Nov 2026 before the triggers became data (plan A, Task 2). A phase
// that is not set off by a cast or an aura switches after two director ticks (200 ms each).

/** The frozen plan with one phase added in front of `before` (or first), copying Normal's spots. */
function withPhase(id: string, when: string, before: string | null): Playbook {
  const book = goldenPlaybook();
  const normal = book.phases.find((p) => p.id === "normal")!;
  const phase = { id, when, places: structuredClone(normal.places) };
  const at = before === null ? 0 : book.phases.findIndex((p) => p.id === before);
  book.phases.splice(at, 0, phase);
  return book;
}

test("after-storm holds for 10 s once Bone Storm leaves him (10N storm start, seed 7)", () => {
  const r = simulate({ playbook: withPhase("after", "after-storm", "normal"), start: "storm", difficulty: "10n", seed: 7, seconds: 60 });
  const off = r.events.find((e) => e.e === "aura" && e.unit === 0 && e.spell === 69076 && !e.on);
  assert.equal(off?.t, 31100);
  assert.deepEqual(r.summary.stages.slice(-2), [{ stage: "after", t: 31450 }, { stage: "normal", t: 41450 }]);
});

test("spikes holds while a Bone Spike stands (10N spikes start, seed 7)", () => {
  const r = simulate({ playbook: withPhase("spike-up", "spikes", null), start: "spikes", difficulty: "10n", seed: 7, seconds: 40 });
  assert.deepEqual(r.summary.stages.filter((s) => s.t >= 11000), [
    { stage: "spike-up", t: 11250 }, { stage: "normal", t: 12850 }, { stage: "spike-up", t: 26650 }, { stage: "normal", t: 31250 },
  ]);
});
```

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-director-triggers.test.ts`
Expected: PASS, 2 tests. If a value differs, the code has changed since these were measured: find out why before going on, and do not edit the numbers to fit.

- [ ] **Step 3: Commit (with the owner's go-ahead)**

```powershell
git add tests/engine-director-triggers.test.ts
git commit -m "Pin the after-storm and spikes triggers before they become data"
```

---

### Task 3: The registry and Marrowgar's module shell

**Files:**
- Move: `src/engine/bosses/marrowgar.ts` → `src/engine/bosses/marrowgar/script.ts`
- Create: `src/engine/boss.ts`
- Create: `src/engine/bosses/index.ts`
- Create: `src/engine/bosses/marrowgar/index.ts`
- Modify: `src/engine/types.ts` (World)
- Modify: `src/engine/scenario.ts`
- Modify: `src/engine/recording.ts:88-145`
- Modify: the 15 importers listed under "File structure"
- Test: `tests/engine-boss-modules.test.ts`

- [ ] **Step 1: Write the registry test**

`tests/engine-boss-modules.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSSES, bossOf } from "../src/engine/bosses/index.ts";

test("the registry finds a boss by its playbook id and refuses an unknown one", () => {
  assert.equal(bossOf("marrowgar").id, "marrowgar");
  assert.throws(() => bossOf("nobody"), /no boss module "nobody"/);
  for (const [id, module] of Object.entries(BOSSES)) assert.equal(module.id, id);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-boss-modules.test.ts`
Expected: FAIL, `Cannot find module '…/src/engine/bosses/index.ts'`.

- [ ] **Step 3: Move the script and fix the paths**

```powershell
New-Item -ItemType Directory -Force src/engine/bosses/marrowgar
git mv src/engine/bosses/marrowgar.ts src/engine/bosses/marrowgar/script.ts
```

In `src/engine/bosses/marrowgar/script.ts`, every import moves one level up. Replace the import block (lines 6–13) with:

```ts
import { addUnit, despawn, emit, inWorld, type System } from "../../world.ts";
import type { Unit, World } from "../../types.ts";
import { is25, isHeroic } from "../../types.ts";
import { schedule, cancel, due } from "../../timers.ts";
import { next, shuffle } from "../../rng.ts";
import { angleTo, dist, offset, type Vec } from "../../geometry.ts";
import { addAura, addThreat, aggroRange, dealDamage, expireAuras, hasAura, kill, meleeRange, physicalTaken, removeAura, victim } from "../../combat.ts";
import { chase, movePoint, movement, stopMoving } from "../../movement.ts";
```

In the same file, export the AI's event ids (Task 4's timer names point at them). Replace line 60:

```ts
const EVENT_ENABLE_BONE_SLICE = 1, EVENT_SPELL_BONE_SPIKE_GRAVEYARD = 2, EVENT_SPELL_COLDFLAME = 3,
```

with:

```ts
export const EVENT_ENABLE_BONE_SLICE = 1, EVENT_SPELL_BONE_SPIKE_GRAVEYARD = 2, EVENT_SPELL_COLDFLAME = 3,
```

Update every importer's path with one replacement:

```powershell
$files = @("src/engine/bots.ts","src/engine/director.ts","src/engine/recording.ts","src/engine/scenario.ts","src/tactics/castBar.ts","src/tactics/casts.ts","src/tactics/FrameVisuals.ts","src/tactics/main.ts","src/tactics/TacticsPage.ts","src/tactics/Timeline.ts","src/training/main.ts","src/training/Visuals.ts","tests/engine-abilities.test.ts","tests/engine-marrowgar.test.ts","tests/tactics-casts.test.ts")
# -Encoding UTF8: the files hold ×, – and §, which Windows PowerShell 5.1 would otherwise misread.
foreach ($f in $files) { $s = Get-Content $f -Raw -Encoding UTF8; $s = $s.Replace('bosses/marrowgar.ts"', 'bosses/marrowgar/script.ts"'); [IO.File]::WriteAllText((Resolve-Path $f), $s, (New-Object Text.UTF8Encoding $false)) }
```

Run: `Get-ChildItem -Recurse -Include *.ts src,tests,tools | Select-String -SimpleMatch 'bosses/marrowgar.ts"'`
Expected: no output.

- [ ] **Step 4: Write `src/engine/boss.ts`**

```ts
// What a boss gives the training engine (docs/superpowers/specs/2026-11-21-boss-module-design.md §3):
// one module per boss under src/engine/bosses/<id>/, found by the playbook's `boss` id (World.boss),
// so the world stays plain data. This first cut holds what the scenario needs; the director's
// triggers come next (plan A, Task 4), the reflexes, units, room and texts in plans B and C.

import type { System } from "./world.ts";
import type { Unit, World } from "./types.ts";
import type { Vec } from "./geometry.ts";

/** A start besides the engine's "pull" (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
}

export interface BossModule {
  /** The registry id: the playbook's `boss` and its file name (server/playbooks/<id>.json). */
  id: string;
  /** His spawn's facing (the room grows in plan B). */
  room: { facing: number };
  /** The script's spell vocabulary, by name. */
  spells: Readonly<Record<string, number>>;
  spawn(world: World, at: Vec, facing: number): Unit;
  /** The pull: he enters combat with `by`; the run's start (world.run.start) picks the start recipe. */
  engage(world: World, boss: Unit, by: Unit): void;
  /** His systems: `ai` runs before the bots, `effects` after the abilities (the order the engine had). */
  systems: { ai: readonly System[]; effects: readonly System[] };
  starts: readonly StartDef[];
}
```

- [ ] **Step 5: Write Marrowgar's module and the registry**

`src/engine/bosses/marrowgar/index.ts`:

```ts
// Lord Marrowgar's boss module: what the engine reads about him. His fight itself is script.ts.

import type { BossModule } from "../../boss.ts";
import { MARROWGAR, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar } from "./script.ts";

export const marrowgar: BossModule = {
  id: "marrowgar",
  room: { facing: MARROWGAR.facing },
  spells: MARROWGAR.spells,
  spawn: (world, at, facing) => spawnMarrowgar(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by, world.run?.start ?? "pull"),
  systems: { ai: [marrowgarAI], effects: [marrowgarHazards] },
  starts: [{ id: "storm" }, { id: "spikes" }],
};
```

`src/engine/bosses/index.ts`:

```ts
// The boss modules by their playbook id. A playbook naming no module here is an error, never a default.

import type { BossModule } from "../boss.ts";
import { marrowgar } from "./marrowgar/index.ts";

export const BOSSES: Readonly<Record<string, BossModule>> = { marrowgar };

export function bossOf(id: string): BossModule {
  const module = BOSSES[id];
  if (!module) throw new Error(`no boss module "${id}" (src/engine/bosses/index.ts)`);
  return module;
}
```

- [ ] **Step 6: `World.boss`**

In `src/engine/types.ts`, inside `interface World`, before `playbook?:`, add:

```ts
  /** The boss module's id (the playbook's `boss`), set by buildScenario for a training run. */
  boss?: string;
```

- [ ] **Step 7: The scenario reads the module**

In `src/engine/scenario.ts`:

Replace the import of the boss (line 10):

```ts
import { MARROWGAR, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar } from "./bosses/marrowgar/script.ts";
```

with:

```ts
import { bossOf } from "./bosses/index.ts";
import type { BossModule } from "./boss.ts";
```

In `starter`, replace:

```ts
  engage(world, b, puller, run.start);
```

with:

```ts
  bossOf(world.boss!).engage(world, b, puller);
```

Replace:

```ts
export const scenarioSystems: readonly System[] = [starter, director, marrowgarAI, bots, abilities, marrowgarHazards, expireAuras, movement];
```

with:

```ts
/** A run's systems in their order: the boss's AI before the bots, his effects after the abilities. */
export const systemsFor = (module: BossModule): readonly System[] =>
  [starter, director, ...module.systems.ai, bots, abilities, ...module.systems.effects, expireAuras, movement];
```

In `buildScenario`, replace:

```ts
  const book = structuredClone(options.playbook);
  world.playbook = book;
```

with:

```ts
  const book = structuredClone(options.playbook);
  world.playbook = book;
  world.boss = book.boss;
  const module = bossOf(book.boss);
```

Replace:

```ts
  const b = spawnMarrowgar(world, spot, MARROWGAR.facing);
```

with:

```ts
  const b = module.spawn(world, spot, module.room.facing);
```

Replace:

```ts
  return { world, systems: scenarioSystems };
```

with:

```ts
  return { world, systems: systemsFor(module) };
```

Delete the last line, `export { MARROWGAR };` (nothing imports it from here).

- [ ] **Step 8: The recording finds the boss by kind, not as unit 0**

In `src/engine/recording.ts`, change the director import (line 9) to:

```ts
import { boss as findBoss, bossFrame } from "./director.ts";
```

and replace the three uses of `world.units[0]`:
- in `frameOf`: `const boss = world.units[0]!;` → `const boss = findBoss(world)!;`
- in `summarise`: `const boss = world.units[0]!;` → `const boss = findBoss(world)!;`
- in `simulate`: `bossAt = { ...world.units[0]!.pos };` → `bossAt = { ...findBoss(world)!.pos };`

(`findBoss`, not `bossOf`: `bossOf` is the registry's lookup by id.)

- [ ] **Step 9: Run the tests and the type check**

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `node --test tests/engine-boss-modules.test.ts tests/engine-golden.test.ts tests/engine-director-triggers.test.ts`
Expected: PASS, 4 tests; the golden test reports no changed run.

Run: `npm test`
Expected: all pass (2 skipped, as before).

- [ ] **Step 10: Commit (with the owner's go-ahead)**

```powershell
git add -A src/engine tests/engine-boss-modules.test.ts src/tactics src/training tests
git commit -m "Boss registry: Marrowgar's module shell; the scenario spawns, engages and orders systems from it"
```

---

### Task 4: Phase triggers as data conditions

**Files:**
- Create: `src/engine/conditions.ts`
- Modify: `src/engine/boss.ts`
- Modify: `src/engine/bosses/marrowgar/index.ts`
- Modify: `src/engine/types.ts` (RunState)
- Modify: `src/engine/director.ts:14-88, 182-216`
- Test: `tests/engine-conditions.test.ts`, `tests/engine-boss-modules.test.ts`

- [ ] **Step 1: Write the condition tests**

`tests/engine-conditions.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { addAura, removeAura } from "../src/engine/combat.ts";
import { newRunState } from "../src/engine/director.ts";
import { holds, trackEnded, type Condition } from "../src/engine/conditions.ts";
import type { BossModule } from "../src/engine/boss.ts";

const module: BossModule = {
  id: "test", room: { facing: 0 },
  spells: { storm: 69076, graveyard: 69057 },
  timers: { warn: 5 },
  counters: { charges: (_world, boss) => (boss.ai["charges"] as number | undefined) ?? 0 },
  spawn: () => { throw new Error("not used"); },
  engage: () => {},
  systems: { ai: [], effects: [] },
  triggers: [{ id: "after", when: { ended: "storm", within: 10 } }],
  starts: [],
};

function setup() {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(world, { kind: "boss", name: "Boss", pos: { x: 0, y: 0 }, maxHp: 1000, ai: { timers: [] } });
  const run = newRunState(world, "pull");
  const at = (c: Condition, lead = 5) => holds(c, { world, run, boss, module, lead });
  return { world, boss, run, at };
}

test("casting and aura read the boss by the module's spell names", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ casting: "storm" }), false);
  boss.cast = { spell: 69076, until: 3000, target: null };
  assert.equal(at({ casting: "storm" }), true);
  assert.equal(at({ aura: "storm" }), false);
  addAura(world, boss, 69076, 60000, boss);
  assert.equal(at({ aura: "storm" }), true);
});

test("a timer holds within the phase's lead or a number of seconds, never when not scheduled", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ timer: "warn", within: "lead" }), false);
  boss.ai.timers = [{ id: 5, at: world.time + 6000 }];
  assert.equal(at({ timer: "warn", within: "lead" }, 5), false);
  assert.equal(at({ timer: "warn", within: "lead" }, 6), true);
  assert.equal(at({ timer: "warn", within: 7 }), true);
  boss.ai.timers = [{ id: 5, at: world.time - 500 }];
  assert.equal(at({ timer: "warn", within: 0 }), true);
});

test("alive, hpBelow, counter, engaged", () => {
  const { world, boss, at } = setup();
  assert.equal(at({ alive: "spike" }), false);
  const spike = addUnit(world, { kind: "spike", name: "Bone Spike", pos: { x: 1, y: 1 }, maxHp: 10 });
  assert.equal(at({ alive: "spike" }), true);
  spike.alive = false;
  assert.equal(at({ alive: "spike" }), false);
  boss.hp = 300;
  assert.equal(at({ hpBelow: 30 }), false);
  boss.hp = 299;
  assert.equal(at({ hpBelow: 30 }), true);
  assert.equal(at({ counter: "charges", below: 1 }), true);
  boss.ai["charges"] = 2;
  assert.equal(at({ counter: "charges", below: 1 }), false);
  assert.equal(at({ counter: "charges", atLeast: 2 }), true);
  assert.equal(at({ engaged: true }), false);
  world.combatStart = 0;
  assert.equal(at({ engaged: true }), true);
});

test("all, any, not", () => {
  const { at } = setup();
  assert.equal(at({ all: [{ engaged: true }, { not: { engaged: true } }] }), false);
  assert.equal(at({ any: [{ engaged: true }, { not: { engaged: true } }] }), true);
  assert.equal(at({ all: [] }), true);
  assert.equal(at({ any: [] }), false);
});

test("ended: the time an aura left the boss, kept by trackEnded each step", () => {
  const { world, boss, run, at } = setup();
  addAura(world, boss, 69076, 60000, boss);
  trackEnded(world, run, boss, module);
  assert.equal(at({ ended: "storm", within: 10 }), false);
  world.time = 5000;
  removeAura(world, boss, 69076);
  trackEnded(world, run, boss, module);
  assert.equal(run.auraEnded["storm"], 5000);
  world.time = 15000;
  assert.equal(at({ ended: "storm", within: 10 }), true);
  world.time = 15050;
  assert.equal(at({ ended: "storm", within: 10 }), false);
});

test("a name the module does not declare is an error, never false", () => {
  const { at } = setup();
  assert.throws(() => at({ aura: "nope" }), /boss module "test" has no spell "nope"/);
  assert.throws(() => at({ timer: "nope", within: 1 }), /has no timer "nope"/);
  assert.throws(() => at({ counter: "nope", below: 1 }), /has no counter "nope"/);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-conditions.test.ts`
Expected: FAIL, `Cannot find module '…/src/engine/conditions.ts'`.

- [ ] **Step 3: The module's trigger fields**

In `src/engine/boss.ts`, add after the existing imports:

```ts
import type { Condition } from "./conditions.ts";

/** A phase trigger of this boss: a playbook phase whose `when` is `id` holds while `when` does. */
export interface TriggerDef {
  id: string;
  when: Condition;
  /** Switches at once (a cast, an aura), not after the director's latch of two ticks. */
  edge?: true;
  /** The phase's `lead` (s) when it names none, for conditions with `within: "lead"`. */
  lead?: number;
}
```

Replace `StartDef` with:

```ts
/** A start besides the engine's "pull" (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
  /** A trigger that holds through this start's countdown: the raid stands as that moment has it. */
  holds?: string;
}
```

In `interface BossModule`, after `spells`, add:

```ts
  /** The AI's timer ids by name (boss.ai.timers), for `timer` conditions. */
  timers: Readonly<Record<string, number>>;
  /** Counts his script keeps, by name, for `counter` conditions. */
  counters: Readonly<Record<string, (world: World, boss: Unit) => number>>;
  /** His phase triggers; the engine's own are normal, countdown and pull. */
  triggers: readonly TriggerDef[];
```

- [ ] **Step 4: `RunState` keeps aura ends by name**

In `src/engine/types.ts`, in `interface RunState`, replace:

```ts
  wasStorm: boolean;
  lastStormEnd: number | null;
```

with:

```ts
  /** For the boss's auras that `ended` conditions name: whether he had it last step, and when it left him. */
  auraOn: Record<string, boolean>;
  auraEnded: Record<string, number>;
```

In `src/engine/director.ts`, `newRunState`, replace `wasStorm: false, lastStormEnd: null,` with `auraOn: {}, auraEnded: {},`.

- [ ] **Step 5: Write `src/engine/conditions.ts`**

```ts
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
```

- [ ] **Step 6: Run the condition tests**

Run: `node --test tests/engine-conditions.test.ts`
Expected: PASS, 6 tests.

- [ ] **Step 7: Marrowgar's triggers as data**

`src/engine/bosses/marrowgar/index.ts` becomes:

```ts
// Lord Marrowgar's boss module: what the engine reads about him. His fight itself is script.ts.
// The triggers are the module's TriggerHolds (MarrowgarTraining.cpp) as conditions:
// - storm-soon: his Bone Storm cast, or its warning timer within the phase's lead while the storm is
//   not on him (StormInMs);
// - storm-cast, storm-first (no charge has arrived yet), storm: switch at once;
// - after-storm: the 10 s after the storm left him; spikes: a Bone Spike stands.

import type { BossModule } from "../../boss.ts";
import { EVENT_WARN_BONE_STORM, MARROWGAR, engage, marrowgarAI, marrowgarHazards, spawnMarrowgar, stormCharges } from "./script.ts";

export const marrowgar: BossModule = {
  id: "marrowgar",
  room: { facing: MARROWGAR.facing },
  spells: MARROWGAR.spells,
  timers: { warnBoneStorm: EVENT_WARN_BONE_STORM },
  counters: { charges: (_world, boss) => stormCharges(boss) },
  spawn: (world, at, facing) => spawnMarrowgar(world, at, facing),
  engage: (world, boss, by) => engage(world, boss, by, world.run?.start ?? "pull"),
  systems: { ai: [marrowgarAI], effects: [marrowgarHazards] },
  triggers: [
    {
      id: "storm-soon", lead: 5,
      when: { any: [{ casting: "boneStorm" }, { all: [{ not: { aura: "boneStorm" } }, { engaged: true }, { timer: "warnBoneStorm", within: "lead" }] }] },
    },
    { id: "storm-cast", edge: true, when: { casting: "boneStorm" } },
    { id: "storm-first", edge: true, when: { all: [{ aura: "boneStorm" }, { counter: "charges", below: 1 }] } },
    { id: "storm", edge: true, when: { aura: "boneStorm" } },
    { id: "after-storm", when: { all: [{ not: { aura: "boneStorm" } }, { ended: "boneStorm", within: 10 }] } },
    { id: "spikes", when: { alive: "spike" } },
  ],
  // The storm start stands the raid as "storm-soon" has it through its countdown.
  starts: [{ id: "storm", holds: "storm-soon" }, { id: "spikes" }],
};
```

- [ ] **Step 8: The director asks the module**

In `src/engine/director.ts`:

Replace the boss import (line 14):

```ts
import { MARROWGAR, chargeTarget, stormCharges, stormIn } from "./bosses/marrowgar/script.ts";
```

with:

```ts
import { MARROWGAR, chargeTarget } from "./bosses/marrowgar/script.ts";
import { bossOf } from "./bosses/index.ts";
import type { BossModule } from "./boss.ts";
import { holds, trackEnded } from "./conditions.ts";
```

Replace:

```ts
/** Stages that switch at once (a cast, an aura, the countdown, the pull). */
const EDGE = new Set(["countdown", "pull", "storm-cast", "storm-first", "storm"]);
```

with:

```ts
/** The engine's triggers that switch at once (the countdown, the pull); a boss's say so in their definition. */
const ENGINE_EDGE = new Set(["countdown", "pull"]);

/** Whether a phase's trigger switches at once rather than after the latch. */
const isEdge = (module: BossModule, when: string): boolean => ENGINE_EDGE.has(when) || module.triggers.some((t) => t.id === when && t.edge === true);
```

Replace the whole `triggerHolds` function and `firstHolding` (lines 58–88) with:

```ts
/**
 * TriggerHolds (MarrowgarTraining.cpp): the engine's triggers here (normal, countdown, pull); every
 * other `when` is a trigger of the boss module, a data condition (src/engine/conditions.ts).
 */
function triggerHolds(world: World, run: RunState, phase: Phase, b: Unit, module: BossModule): boolean {
  const engaged = world.combatStart !== null;
  switch (phase.when) {
    case "normal": return true;
    // A pull start: the raid waits at the gate until he is pulled (at 0 by a bot, or whenever a human
    // puller is ready).
    case "countdown": return run.start === "pull" && !engaged;
    case "pull": return engaged && fightSeconds(world) <= (phase.lead ?? 5);
  }
  const trigger = module.triggers.find((t) => t.id === phase.when);
  if (!trigger) return false;
  // A start set in this trigger's moment holds it through its countdown.
  if (run.counting && module.starts.find((s) => s.id === run.start)?.holds === trigger.id) return true;
  return holds(trigger.when, { world, run, boss: b, module, lead: phase.lead ?? trigger.lead ?? 5 });
}

/** ActivePhase: the first phase whose difficulty fits and whose trigger holds. */
function firstHolding(world: World, run: RunState, book: Playbook, b: Unit, module: BossModule): Phase | undefined {
  const heroic = isHeroic(world);
  return book.phases.find((phase) => (!phase.difficulty || (phase.difficulty === "heroic") === heroic) && triggerHolds(world, run, phase, b, module));
}
```

In the `director` system, replace:

```ts
  const run = world.run, book = world.playbook, b = boss(world);
  if (!run || !book || !b) return;
  const storm = hasAura(b, MARROWGAR.spells.boneStorm);
  if (run.wasStorm && !storm) run.lastStormEnd = world.time;
  run.wasStorm = storm;
  if (world.time < run.nextTick) return;
```

with:

```ts
  const run = world.run, book = world.playbook, b = boss(world);
  if (!run || !book || !b || !world.boss) return;
  const module = bossOf(world.boss);
  // Every step, as the storm tracking was: the auras `ended` conditions read.
  trackEnded(world, run, b, module);
  if (world.time < run.nextTick) return;
```

and replace:

```ts
  const holding = firstHolding(world, run, book, b)?.id ?? null;
```

with:

```ts
  const holding = firstHolding(world, run, book, b, module)?.id ?? null;
```

and replace:

```ts
    if (holding !== null && (run.stage === null || EDGE.has(book.phases.find((p) => p.id === holding)!.when) || (settled && run.candidateTicks >= 2))) {
```

with:

```ts
    if (holding !== null && (run.stage === null || isEdge(module, book.phases.find((p) => p.id === holding)!.when) || (settled && run.candidateTicks >= 2))) {
```

`MARROWGAR` and `chargeTarget` stay imported for now: `planFor` (hold, Coldflame by the spot), `mechanics` (far-spike) and `charging` move in plan B.

- [ ] **Step 9: Remove `stormIn` if nothing uses it**

Run: `Get-ChildItem -Recurse -Include *.ts src,tests,tools | Select-String -Pattern '\bstormIn\b'`
Expected: only its definition in `src/engine/bosses/marrowgar/script.ts`. Then delete that function (lines 120–124 of the moved file, the comment included):

```ts
/** Milliseconds until his Bone Storm cast, for the director's "storm-soon" (the module's StormInMs). */
export function stormIn(world: World, boss: Unit): number | null {
  const timer = state(boss).timers.find((each) => each.id === EVENT_WARN_BONE_STORM);
  return timer ? Math.max(0, timer.at - world.time) : null;
}
```

If something else uses it, leave it.

- [ ] **Step 10: Every name a module's triggers use is declared; every playbook `when` is known**

Append to `tests/engine-boss-modules.test.ts`:

```ts
import { readFileSync } from "node:fs";
import type { Condition } from "../src/engine/conditions.ts";
import type { BossModule } from "../src/engine/boss.ts";
import type { Playbook } from "../src/engine/playbook.ts";

function names(c: Condition, module: BossModule, out: string[]): void {
  if ("all" in c) c.all.forEach((each) => names(each, module, out));
  else if ("any" in c) c.any.forEach((each) => names(each, module, out));
  else if ("not" in c) names(c.not, module, out);
  else if ("casting" in c && module.spells[c.casting] === undefined) out.push(`spell ${c.casting}`);
  else if ("aura" in c && module.spells[c.aura] === undefined) out.push(`spell ${c.aura}`);
  else if ("ended" in c && module.spells[c.ended] === undefined) out.push(`spell ${c.ended}`);
  else if ("timer" in c && module.timers[c.timer] === undefined) out.push(`timer ${c.timer}`);
  else if ("counter" in c && module.counters[c.counter] === undefined) out.push(`counter ${c.counter}`);
}

test("every module's triggers name only declared spells, timers and counters; starts hold known triggers", () => {
  for (const module of Object.values(BOSSES)) {
    const missing: string[] = [];
    for (const trigger of module.triggers) names(trigger.when, module, missing);
    for (const start of module.starts) if (start.holds && !module.triggers.some((t) => t.id === start.holds)) missing.push(`start ${start.id} holds ${start.holds}`);
    assert.deepEqual(missing, [], module.id);
  }
});

test("every phase of a stored playbook names an engine trigger or one of its boss's", () => {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const module = bossOf(book.boss);
  const known = new Set(["normal", "countdown", "pull", ...module.triggers.map((t) => t.id)]);
  assert.deepEqual(book.phases.filter((p) => !known.has(p.when)).map((p) => p.id), []);
});
```

Move the three new `import` lines to the top of the file, below the existing imports (ES imports must come first).

- [ ] **Step 11: Run everything**

Run: `npx tsc --noEmit -p .`
Expected: no output. (If `hasAura` is now unused in `director.ts`, keep it: `planFor` still uses it.)

Run: `node tools/golden.ts`
Expected: `all 36 runs identical`

Run: `node --test tests/engine-director-triggers.test.ts tests/engine-conditions.test.ts tests/engine-boss-modules.test.ts`
Expected: PASS, 10 tests.

Run: `npm test`
Expected: all pass (2 skipped).

- [ ] **Step 12: Check the tactics editor in the browser**

The editor's trigger names are still its own labels (`src/tactics/labels.ts`; they move to the module in plan C). Check that nothing broke:
1. Start the preview servers `gateway` and `web`.
2. Open `http://localhost:5174/tactics.html?locale=deDE&start=storm&mode=10n&seed=7` (in a tab of your own if the owner has the editor open).
3. Check the timeline: the stages match the reference behaviour, "Vor dem Knochensturm (normal)" first, then "Knochensturm wird gewirkt (normal)" at about 5.3 s fight time, then "Knochensturm".
4. Click "Knochensturm" in the list: the timeline moves into its stretch.
5. Check the console: no errors other than the known 404s for missing map files.

- [ ] **Step 13: Commit (with the owner's go-ahead)**

```powershell
git add src/engine tests/engine-conditions.test.ts tests/engine-boss-modules.test.ts
git commit -m "Phase triggers as data: conditions.ts, Marrowgar's triggers in his module, the director asks the module"
```

---

## After this plan

Plan B (written once A is done, from its real code) covers:
- spec step 3: zones, pursuits, incapacitating auras, target rules, reactions, mechanic rule types, so the bots and the director lose `MARROWGAR`;
- step 4: unit flags (`entry`, `attackable`) and the optional `z`, `fly`, `dist3`;
- step 5: starts with labels and recipes, `RoomDef` with `ground`, the cap.

Plan C covers:
- step 6: names, spells, texts and labels from the module; the fallbacks become errors;
- step 7: `Frame.marks` and `Summary.checks`, proven by a legacy projection in `tools/golden.ts`, then new golden hashes;
- step 8: `creature.ts` and the grep gate;
- step 8b: baking Deathwhisper's room and the stairs test.

These page files still take the boss to be unit 0 and are part of plan C: `tactics/Map3D.ts:137`, `tactics/MapCanvas.ts:277`, `tactics/TacticsPage.ts:291, 387`, `tactics/Timeline.ts:93, 98` (`ev.unit === 0`), `training/Hud.ts:185`, `training/Overlay.ts:44`. Until then a boss module must spawn its boss first, as Marrowgar's does.
