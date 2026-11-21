# Boss Module, Plan C3: creature.ts and the Gate

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:**
- What every scripted creature does the same way moves from Marrowgar's script into `src/engine/creature.ts`: its victim, a cast and its go, melee.
- A gate test fails when code in the engine, the tactics editor or the training page names "marrowgar", "spike", "coldflame" or "storm" outside his module folder. Comments citing him as an example or naming his source files stay.
- The pages take the boss from a `boss` parameter:
  - the editor without one shows a boss choice;
  - the training page without one shows its start page, which lists the bosses.
- All 36 reference runs stay identical.

**Architecture:**
- Spec step 8 ([docs/superpowers/specs/2026-11-21-boss-module-design.md](../specs/2026-11-21-boss-module-design.md) §4). It builds on C2 (commit 2c3074c).
- `Kind` becomes `"player" | "boss" | (string & {})`.
- The recording leaves out creatures without a display (invisible triggers) instead of naming Coldflame.
- The editor's selection circles and creature drawing work per unit kind, with icons keyed by kind (`show.icons`).

**Commits:** only with the owner's go-ahead (AGENTS.md).

---

### Task 1: `src/engine/creature.ts`

**Files:** Create `src/engine/creature.ts`; Modify `src/engine/bosses/marrowgar/script.ts` (`castSpell`, `finishCast`, the AI's victim and melee lines); Test `tests/engine-creature.test.ts`.

- [ ] **Step 1: Write the test** (`tests/engine-creature.test.ts`)

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { addThreat } from "../src/engine/combat.ts";
import { endCast, melee, startCast, updateVictim } from "../src/engine/creature.ts";

function setup() {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const boss = addUnit(w, { kind: "boss", name: "Boss", pos: { x: 0, y: 0 }, maxHp: 1000 });
  const tank = addUnit(w, { kind: "player", name: "Tank", pos: { x: 3, y: 0 }, maxHp: 1000 });
  return { w, boss, tank };
}

test("a cast holds until its time, then goes off once with its target", () => {
  const { w, boss, tank } = setup();
  startCast(w, boss, 69076, 3000, tank.id);
  assert.deepEqual(w.events.at(-1), { t: 0, e: "cast", unit: boss.id, spell: 69076, target: tank.id, ms: 3000 });
  w.time = 2999; assert.equal(endCast(w, boss), null);
  w.time = 3000; assert.deepEqual(endCast(w, boss), { spell: 69076, target: tank.id });
  assert.deepEqual(w.events.at(-1), { t: 3000, e: "spell", unit: boss.id, spell: 69076, target: tank.id });
  assert.equal(boss.cast, null);
  assert.equal(endCast(w, boss), null);
});

test("the victim is the top of the threat list, none while passive; a change is a target event", () => {
  const { w, boss, tank } = setup();
  addThreat(boss, tank, 5);
  assert.equal(updateVictim(w, boss, false), tank.id);
  assert.deepEqual(w.events.at(-1), { t: 0, e: "target", unit: boss.id, target: tank.id });
  const count = w.events.length;
  updateVictim(w, boss, false);
  assert.equal(w.events.length, count, "no event without a change");
  assert.equal(updateVictim(w, boss, true), null);
});

test("melee swings when the swing is due and the target in reach, then waits its interval", () => {
  const { w, boss, tank } = setup();
  assert.equal(melee(w, boss, tank, 1000), true);
  assert.equal(boss.swingAt, 1000);
  w.time = 500; assert.equal(melee(w, boss, tank, 1000), false);
  w.time = 1000; assert.equal(melee(w, boss, tank, 1000), true);
});
```

Run `node --test tests/engine-creature.test.ts` → FAIL (`Cannot find module …/creature.ts`).

- [ ] **Step 2: Write `src/engine/creature.ts`**

```ts
// What every scripted creature does the same way (AzerothCore's CreatureAI and Unit): its victim from
// its threat list, a cast with a cast time and its go, and melee (chase, swing on its timer). Boss
// scripts (src/engine/bosses/<id>/script.ts) build their fights on these.

import type { Unit, World } from "./types.ts";
import { emit } from "./world.ts";
import { meleeRange, victim } from "./combat.ts";
import { dist } from "./geometry.ts";
import { chase } from "./movement.ts";

/** A cast with a cast time (SMSG_SPELL_START): the unit casts until `ms` have passed. */
export function startCast(world: World, unit: Unit, spell: number, ms: number, target: number | null): void {
  unit.cast = { spell, until: world.time + ms, target };
  emit(world, { e: "cast", unit: unit.id, spell, target, ms });
}

/** A cast whose time has come goes off (SMSG_SPELL_GO): it ends and is returned for its effect; else null. */
export function endCast(world: World, unit: Unit): { spell: number; target: number | null } | null {
  const cast = unit.cast;
  if (!cast || cast.until > world.time) return null;
  unit.cast = null;
  emit(world, { e: "spell", unit: unit.id, spell: cast.spell, target: cast.target });
  return { spell: cast.spell, target: cast.target };
}

/** UpdateVictim (CreatureAI.cpp l.350–380): the top of its threat list, none while passive; a change is a target event. */
export function updateVictim(world: World, unit: Unit, passive: boolean): number | null {
  const id = passive ? null : victim(world, unit);
  if (unit.target !== id) { unit.target = id; emit(world, { e: "target", unit: unit.id, target: id }); }
  return id;
}

/** Melee: it chases the target and swings when the swing is due and the target in reach (true), then waits `interval` ms. */
export function melee(world: World, unit: Unit, target: Unit, interval: number): boolean {
  chase(unit, target);
  if (world.time < unit.swingAt || dist(unit.pos, target.pos) > meleeRange(unit, target)) return false;
  unit.swingAt = world.time + interval;
  return true;
}
```

- [ ] **Step 3: Marrowgar's script uses it**

In `src/engine/bosses/marrowgar/script.ts`:
- import `{ endCast, melee, startCast, updateVictim } from "../../creature.ts"`;
- `castSpell`'s body becomes `startCast(world, boss, spell, ms, target);`;
- `finishCast(world, boss)` becomes `finishCast(world: World, boss: Unit, spell: number)` with only the effects (`if (spell === S.boneStorm) addAura(…); else if (spell === S.boneSpikeGraveyard) boneSpikes(world, boss);`);
- in the AI, `if (boss.cast && boss.cast.until <= world.time) finishCast(world, boss);` becomes `const done = endCast(world, boss); if (done) finishCast(world, boss, done.spell);`;
- the two UpdateVictim lines become `const victimId = updateVictim(world, boss, !!ai.passive);`;
- the melee block (`chase(boss, target); if (world.time >= boss.swingAt && …) { boss.swingAt = …; swing(world, boss, target); }`) becomes `if (melee(world, boss, target, MARROWGAR.attackTime / (hasAura(boss, S.berserk) ? 2.5 : 1))) swing(world, boss, target);`.

Drop the imports `tsc` names unused (`chase`, `meleeRange`).

- [ ] **Step 4: Check.** `npx tsc --noEmit -p .` → no output; `node --test tests/engine-creature.test.ts` → PASS; `node tools/golden.ts` → `all 36 runs identical`; `npm test` → all pass.

---

### Task 2: The gate, and the engine's last names

**Files:** Create `tests/engine-gate.test.ts`; Modify `src/engine/types.ts:10`, `src/engine/recording.ts:94-95`.

- [ ] **Step 1: The gate test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

// The boss module's gate (spec step 8): code outside a boss's folder names no boss and none of his
// mechanics. Comments may cite him as an example or name his source files; the registry imports him.
const ROOTS = ["src/engine", "src/tactics", "src/training"];
const WORDS = /marrowgar|spike|coldflame|storm/i;
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name).replaceAll("\\", "/");
  if (path.startsWith("src/engine/bosses/")) return [];
  return statSync(path).isDirectory() ? files(path) : path.endsWith(".ts") ? [path] : [];
});
/** The code without comments (block comments, and line comments after code or at a line's start). */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((line) => line.replace(/(^|\s)\/\/.*$/, ""));

test("no code outside a boss's folder names a boss or his mechanics", () => {
  const found: string[] = [];
  for (const file of ROOTS.flatMap(files)) code(readFileSync(file, "utf8")).forEach((line, i) => { if (WORDS.test(line)) found.push(`${file}:${i + 1}: ${line.trim()}`); });
  assert.deepEqual(found, []);
});
```

(`src/engine/bosses/index.ts`, the registry, lies under `src/engine/bosses/` and is skipped with the folders.)

Run it: it lists what is left. The engine's two are fixed in Step 2; Tasks 3 and 4 fix the pages'.

- [ ] **Step 2: The engine**

`src/engine/types.ts:10`:

```ts
/** "player" and "boss" are the engine's; a boss module names its other creatures (BossModule.units). */
export type Kind = "player" | "boss" | (string & {});
```

`src/engine/recording.ts`, in `frameOf` (with `import { unitDef } from "./units.ts";`):

```ts
    // A creature without a display (an invisible trigger) is not drawn as a unit; what it does shows as marks.
    if (unitDef(world, u)?.display === undefined && u.kind !== "player") continue;
```

in place of the two Coldflame lines. Run `node tools/golden.ts` → `all 36 runs identical` (Coldflame is the only creature without a display).

---

### Task 3: The tactics editor

**Files:** Modify `src/tactics/{main,Editor,MapSurface,MapCanvas,Map3D,Lists,TacticsPage,labels}.ts` and comments the gate names.

- [ ] **Step 1: The boss from the address; a choice without it.** In `src/tactics/main.ts`:
  - read `const bossId = params.get("boss");` after the locale.
  - Without it, render a choice and return:

```ts
  if (!bossId) {
    // No boss named: the bosses there are, by their names in this locale (decision: never a default boss).
    status.hidden = true;
    const app = document.getElementById("app")!;
    for (const module of Object.values(BOSSES)) {
      const a = document.createElement("a");
      a.href = `?${new URLSearchParams({ ...Object.fromEntries(params), boss: module.id }).toString()}`;
      a.textContent = creatureName(module, module.units["boss"]!.entry, locale);
      a.style.cssText = "display:block;margin:12px;font:16px system-ui;color:#ffd200";
      app.append(a);
    }
    return;
  }
```

  - The playbook comes from `` `/__playbook/${bossId}` ``, and `module` is `bossOf(bossId)`, which throws for an unknown boss.
  - The default start is the boss's first: `params.get("start") ?? module.starts[0]?.id ?? "pull"`.
  - The save posts to `` `/__playbook/${book.boss}` ``.
  - The header's address example gains `&boss=<id>`.
  - Import `BOSSES` and `creatureName`.

  `TacticsPage.playInTraining`'s address gains `boss: this.#book.boss`.

- [ ] **Step 2: Selection circles and creatures per kind**
  - `selection` becomes `Record<string, number>` (radii by unit kind) in `Editor.ts` (`PageData.selection`), `MapSurface.ts`, `MapCanvas.ts` and `Map3D.ts`.
  - `main.ts` computes it for every unit kind of the module that has a display:

```ts
      return Object.fromEntries(Object.entries(module.units).flatMap(([kind, def]) => {
        if (def.display === undefined) return [];
        const box = tables.geoBox(def.display), model = tables.creature(def.display);
        if (!box || !model) throw new Error(`creature display ${def.display} is not in the client's tables`);
        return [[kind, selectionRadius(box, model.scale)]];
      }));
```

  - In `MapCanvas.ts`:
    - the boss branch uses `selected(u, this.selection["boss"]!)` (guarded by `this.selection?.["boss"] !== undefined`);
    - `else if (u.kind === "spike")` becomes `else if (u.kind !== "player")`, the branch for any creature of the boss but himself, with `this.selection?.[u.kind]`;
    - the creature's icon is `icons?.spell(u.kind)`; the module's `show.icons` keys are unit kinds, so Marrowgar's spike stays Impale's icon.
  - In `Map3D.ts`, the selection loop becomes:

```ts
      for (const u of frame.units) {
        const radius = sel[u.kind];
        if (!u.alive || radius === undefined) continue;
        marks.push(...(u.kind === "boss" ? dashedCircle(u.x, u.y, radius, probe, red, 48, 0.3) : dashedCircle(u.x, u.y, radius, probe, red, 16, 0.15)));
      }
```

  - `ShowDef.icons`' doc in `src/engine/boss.ts` becomes "Icons by unit kind (the editor draws that creature with it) or by a timeline mark's key, and the spell whose icon they are".
  - In `Lists.ts`, the rule's icon is the rule's unit kind's: `e.icons?.spell(bossOf(e.book.boss).mechanics[rule.kind]?.unit ?? "")`.

- [ ] **Step 3: The gate's remaining editor lines.** Run the gate test and change each listed line that is code:
  - names in example comments that the test reads as code (a `//` after a URL counts as code; reword it);
  - `labels.ts` comments with `{storm}` / `{spike}` that describe removed placeholders: delete them.

  Run `npx tsc --noEmit -p .`, `node tools/golden.ts`, and `node --test tests/tactics-*.test.ts`.

---

### Task 4: The training page

**Files:** Modify `src/training/main.ts`, `src/training/StartPage.ts`.

- [ ] **Step 1: The boss from the address; the start page lists the bosses**
  - In `src/training/main.ts`:
    - `boot` goes to the start page also when `boss` is missing (`if (!params.has("start") || !params.has("boss"))`);
    - `startPage` takes `bossOf(params.get("boss") ?? Object.keys(BOSSES)[0]!)` as the boss shown first: a choice the page shows, not a silent default;
    - `startPage` passes `bosses: Object.values(BOSSES).map((m) => ({ id: m.id, name: creatureName(m, m.units["boss"]!.entry, locale) }))` and the chosen id.
  - In `src/training/StartPage.ts`:
    - `StartPageData` gains `bosses` and `boss`;
    - `StartChoice` gains `boss: string`;
    - the page shows a "Boss" section, a button per boss, before the mode (label `own.boss`: enGB "Boss", deDE "Boss");
    - the resulting address carries `boss`.
  - The tactics button's link gains `&boss=${choice.boss}`.
  - The run fetches `` `/__playbook/${params.get("boss")!}` ``.
  - The header's address example gains `&boss=<id>`.
  - Add the new label to `docs/BROWSER-TEXT.md`'s StartPage row.

- [ ] **Step 2: Check.** Run:
  - `node --test tests/engine-gate.test.ts` → PASS (no line found);
  - `npx tsc --noEmit -p .` → no output;
  - `node tools/golden.ts` → `all 36 runs identical`;
  - `npm test` → all pass.

- [ ] **Step 3: The pages in the browser** (a tab of your own):
  1. **Editor without `boss`:** `tactics.html?locale=deDE` shows "Lord Mark'gar". Following it opens the editor at the storm start, with:
     - the selection circles under boss and spike (2D and 3D);
     - the spike drawn with Impale's icon;
     - the rule's icon in the list.
  2. **Training:**
     - `training.html?locale=deDE&start=storm&mode=10n&seed=7&slot=mt` without `boss` shows the start page with the "Boss" section;
     - with `&boss=marrowgar` the run starts (advance with `renderNow`);
     - the editor's "Im Training spielen" link carries `boss`.
  3. **Console:** no errors other than the known 404s.

- [ ] **Step 4: Commit (with the owner's go-ahead)**

```powershell
git add -A src tests docs
git commit -m "creature.ts and the gate: no boss named outside his folder; the pages take the boss from the address"
```

---

## After this plan

Plan C4: baking Deathwhisper's room (`RoomDef.ground` from the map through the dev tactics page and a dev endpoint) and the node test that a walker climbs her stairs. Then Deathwhisper herself (spec steps 9–12).
