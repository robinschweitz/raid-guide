# Spell Runner S1c (rotations, decide() and the Fire Mage bot) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The raid's Fire Mage bot casts its real spells through the S1a/S1b runner. What it casts comes from a rotation that is data (`server/rotations/fire-mage.json`). One pure function, `decide(view, rotation)`, chooses the entry over what the player can know, with a trace that says why. Each decision goes into the stream as a `decision` event. Every other bot keeps `MODELS`, and the human's character is unchanged. The reference runs change once, as a declared change.

**Architecture:**
- `spells/castable.ts`: `planCast` and `canCast`, the checks of `Spell::prepare` and `CheckCast` that `runner.ts startCast` makes today. They are pure and in AzerothCore's order. The runner and the view ask the same question.
- `spells/view.ts`: `casterView`, what a player knows at a millisecond, as plain data:
  - own buffs and the target's debuffs from this caster, with remaining time and stacks;
  - cooldowns, GCD, mana, moving, the cast under way;
  - work in flight: missiles as spell, target and landing time, and queued casts as spell, target and time. It holds no launch rolls and no amounts;
  - `pending`: debuffs on their way;
  - `castable`: one `canCast` answer per rotation spell.
- `rotation.ts`: the format, `loadRotation` (names resolved against the kit, every condition checked, `checkCastable` on every cast spell), and `decide`, which is pure.
- `rotations.ts`: the files under `server/rotations/`, loaded and checked at import.
- `casters.ts`:
  - `enableCasters`: at the scenario's start, enables every bot whose class and role have a kit and a rotation;
  - `casterDecider`: the runner's decider. It holds when `bots.ts` says the bot cannot act, or when its threat is too high. Otherwise it builds the view, calls `decide` and emits the `decision` event.
- `bots.ts`: it keeps choosing the bot's place and target (the director's orders, the kill order). For a caster it writes the aim (`setAim`) in place of the model's damage. It also stops the cast under way where AzerothCore does: charm, stun or vehicle, a new cast for an interrupt or a crowd control.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the S1a/S1b runner (`src/engine/spells/`).

**Spec:** `docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md`, sections "Rotations" and "In the fight", build step 6. Build step 9's renewal of the reference runs is done here too (Task 8), because the mage's output changes here. S1 is split into five plans:
- **S1a (done, cc277b7):** data and runner core.
- **S1b (done, 6f71fb4):** procs and the Fire Mage's scripts.
- **S1b2 (done, 71c2e03):** the reference capture.
- **S1c (this one):** rotations, `decide()`, the trace, the `decision` event, the Fire Mage bot, the declared change of the reference runs.
- **S1d:** the target dummy, the meter by spell, the Rotation tab and the editor. S1d also adds the dev server's `/__rotation/<file>` store, made like `vite.config.ts playbooks()`. S1c only creates the file and loads it.

**Rules for every task:**
- Behaviour comes from AzerothCore's source in `.pb-build/src/server/`. Cite file and line in comments. The abbreviations are S1b's, relative to `.pb-build/src/server/game/`:
  - U = `Entities/Unit/Unit.cpp`, S = `Spells/Spell.cpp`, SIC = `Spells/SpellInfoCorrections.cpp`;
  - MAGE = `../scripts/Spells/spell_mage.cpp`, SD = `../shared/SharedDefines.h`;
  - PB = `.pb-build/modules/mod-playerbots/src/`.
- **The code wins.** Where this plan and AzerothCore's code, or this plan and the committed engine code, differ, follow the code. Change the test's expectation to the code's rule and say so in the task's report, with the line. A "read X" step is part of its task: do it before writing that step's code.
- Do not commit; the owner commits (AGENTS.md). Where a step says "Stage", run `git add` on the files named, nothing else.
- Run one test file with `node --test <file>`, the whole suite with `npm test`, types with `npx tsc --noEmit -p .`.
- **The reference runs.** Through Task 7, `node tools/golden.ts` must print `all 36 runs identical`: no scenario enables a caster before Task 8. If the hashes change earlier, stop and report. Task 8 makes the declared change, checks that it is only the mage's, and renews the runs.
- Never print `.env` or `server/runtime/`; do not modify `F:\wotlk-browser`.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/spells/castable.ts` (create) | `Intent`, `CastRefusal`, `CastPlan`, `planCast`, `canCast` |
| `src/engine/spells/runner.ts` (modify) | `startCast` through `planCast`; re-exports; the decider's comment |
| `src/engine/spells/auras.ts` (modify) | `auraDurations`, taken out of `applyAura` (the view needs it) |
| `src/engine/spells/view.ts` (create) | `CasterView`, `HeldView`, `casterView` |
| `src/engine/character/specs.ts` (modify) | `ROTATION_SPELLS`: the names a rotation uses, by KITS key |
| `src/engine/rotation.ts` (create) | `Rotation`, `Entry`, `Cond`, `loadRotation`, `decide`, `TraceItem`, `Decision`, `Hold` |
| `server/rotations/fire-mage.json` (create) | the Fire Mage's starting rotation, with its source |
| `src/engine/rotations.ts` (create) | `ROTATIONS`: the files, loaded and checked at import |
| `src/engine/stream.ts` (modify) | the `decision` event |
| `src/engine/casters.ts` (create) | `Aim`, `setAim`, `aimOf`, `enableCasters`, `casterDecider` |
| `src/engine/bots.ts` (modify) | the caster's aim; the cast stopped on charm, stun or vehicle, interrupt, crowd control |
| `src/engine/scenario.ts` (modify) | `casters` and `rotations` options; `spellRunner(casterDecider)` |
| `src/engine/recording.ts` (modify, Task 8) | `SimulateOptions.casters` |
| `tools/golden.ts` (modify, Task 8) | `--no-casters`, `--first-diff` |
| `tools/sim.ts` (modify, Task 8) | `--dps`: kill times and damage per second by player and spell |
| `tests/golden/marrowgar.json` (renewed, Task 8) | the 36 hashes |
| `tests/engine-spell-castable.test.ts`, `engine-spell-view.test.ts`, `engine-rotation-load.test.ts`, `engine-rotation-decide.test.ts`, `engine-fire-mage-rotation.test.ts`, `engine-casters.test.ts`, `engine-casters-bosses.test.ts`, `engine-casters-kills.test.ts` (create) | the rules |

---

### Task 1: `canCast`, one question for the runner and the decider

AzerothCore's order for a player's cast:
- `Spell::CheckCast(true)` (S l.5873–6262):
  - the caster's death (l.5876–5878);
  - the spell's cooldown (l.5901);
  - the GCD (l.5924);
  - the explicit target (CheckExplicitTarget, CheckTarget, l.6097–6113);
  - the range (l.6252);
  - the power (CheckPower, l.6258).
- Then, in `Spell::prepare`, after the cast time is known: moving (l.3688–3698).

Today `runner.ts startCast` checks the target first. Its result is a boolean, so the order changes nothing in a run. For a trace, though, the first reason matters, and it must be AzerothCore's.

**Files:**
- Create: `src/engine/spells/castable.ts`
- Modify: `src/engine/spells/runner.ts:49–72` (imports, `Intent`, `Decider`), `:221–267` (`startCast` and its constants)
- Test: `tests/engine-spell-castable.test.ts`

- [ ] **Step 1: Read the order**

Read S l.5873–5930, l.6090–6115 and l.6245–6262, and S l.3684–3698. Confirm the order above. If the code orders them otherwise, follow the code in `planCast` and in the test's `order` list.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-spell-castable.test.ts`:

```ts
// S1c Task 1: canCast, Spell::CheckCast's and Spell::prepare's checks as one pure question (spells/castable.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit } from "../src/engine/world.ts";
import { canCast, casterState, type CastRefusal } from "../src/engine/spells/runner.ts";
import { lab } from "./spell-helpers.ts";

const FIREBALL = 42833, FIRE_BLAST = 42873, LIVING_BOMB = 55360, EVOCATION = 12051;
const away = () => ({ kind: "point" as const, to: { x: -50, y: 0 }, speed: 7, id: 1 });

test("a free caster in range with mana may cast: null", () => {
  const { world, mage, dummy } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: FIREBALL, target: dummy.id }, 0), null);
});

test("the first refusal is AzerothCore's: dead (S l.5876), casting, cooldown (S l.5901), GCD (S l.5924), target (S l.6097–6113), range (S l.6252), power (S l.6258), moving (S l.3688–3698)", () => {
  const { world, mage, dummy } = lab(() => null);
  const state = casterState(mage)!;
  const ask = () => canCast(world, mage, { spell: FIREBALL, target: dummy.id }, 1000);
  mage.alive = false;
  state.casting = { spell: FIREBALL, target: dummy.id, started: 0, ends: 5000, cost: 0, ctx: { spell: FIREBALL, applied: [] } };
  state.cooldowns[FIREBALL] = 2000;
  state.gcd[133] = 1500;
  dummy.alive = false;
  dummy.pos = { x: 60, y: 0 };
  mage.power = 0;
  mage.move = away();
  const order: [CastRefusal, () => void][] = [
    ["dead", () => { mage.alive = true; }],
    ["casting", () => { state.casting = null; }],
    ["cooldown", () => { delete state.cooldowns[FIREBALL]; }],
    ["gcd", () => { delete state.gcd[133]; }],
    ["target", () => { dummy.alive = true; }],
    ["range", () => { dummy.pos = { x: 30, y: 0 }; }],
    ["power", () => { mage.power = mage.maxPower!; }],
    ["moving", () => { mage.move = { kind: "none" }; }],
  ];
  for (const [reason, fix] of order) { assert.equal(ask(), reason); fix(); }
  assert.equal(ask(), null);
});

test("moving refuses a cast time and a channel with SPELL_INTERRUPT_FLAG_MOVEMENT, never an instant (S l.3688–3698)", () => {
  const { world, mage, dummy } = lab(() => null, { distance: 15 });
  mage.move = away();
  const ask = (spell: number) => canCast(world, mage, { spell, target: dummy.id }, 0);
  assert.equal(ask(FIREBALL), "moving");
  assert.equal(ask(FIRE_BLAST), null);
  assert.equal(ask(LIVING_BOMB), null);
  // Evocation's InterruptFlags hold 0x1 (Spell.dbc: 9). If the export differs, the expectation follows the data.
  assert.equal(ask(EVOCATION), "moving");
});

test("Fire Blast's 20 yd (26 with Flame Throwing) leave a target 30 yd away out of range", () => {
  const { world, mage, dummy } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: FIRE_BLAST, target: dummy.id }, 0), "range");
});

test("a self channel ignores the intent's target (InitExplicitTargets S l.773–783)", () => {
  const { world, mage } = lab(() => null);
  assert.equal(canCast(world, mage, { spell: EVOCATION, target: -1 }, 0), null);
});

test("canCast changes nothing in the world", () => {
  const { world, mage, dummy } = lab(() => null);
  const before = JSON.stringify(world);
  for (const spell of [FIREBALL, FIRE_BLAST, LIVING_BOMB, EVOCATION]) canCast(world, mage, { spell, target: dummy.id }, 0);
  assert.equal(JSON.stringify(world), before);
});

test("a target without a unit definition is an error, never a refusal", () => {
  const { world, mage } = lab(() => null);
  const other = addUnit(world, { kind: "player", name: "Other", pos: { x: 10, y: 0 } });
  assert.throws(() => canCast(world, mage, { spell: FIREBALL, target: other.id }, 0), /no unit definition/);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-castable.test.ts`
Expected: FAIL, because `canCast` and `CastRefusal` are not exported by `runner.ts`.

- [ ] **Step 4: Write `castable.ts`**

Create `src/engine/spells/castable.ts`:

```ts
// What a caster can cast at a moment (stage S1c): the checks of Spell::prepare and Spell::CheckCast that the runner builds,
// as one pure function, so that the runner (runner.ts startCast) and the rotation's decide() (through view.ts, the caster's
// view) ask the same question. A refused intent no longer costs the decider a step: decide() never picks one.
//
// The order is AzerothCore's: Spell::CheckCast(true) (S l.5873–6262): the caster's death (S l.5876–5878), the spell's
// cooldown (S l.5901), the GCD (S l.5924), the explicit target (CheckExplicitTarget and CheckTarget, S l.6097–6113), the
// range (S l.6252), the power (CheckPower, S l.6258); then Spell::prepare's moving check, after the cast time (S
// l.3688–3698). "casting" is the runner's own rule: one cast at a time (runner.ts asks only a free caster).
// Not built, as in the runner: line of sight, facing, minimum ranges.

import type { Unit, World } from "../types.ts";
import { isAttackable, unitDef } from "../units.ts";
import { hasAttr, spellInfo, type SpellInfo } from "./data.ts";
import type { CastContext } from "./mods.ts";
import { castTimeOf, powerCostOf } from "./damage.ts";
import { casterState } from "./state.ts";
import { checkChannelCastTime, checkEffects, inRange, isChanneled, isMoving, takesUnitTarget } from "./cast.ts";

/** What the caster wants to cast next. */
export interface Intent { spell: number; target: number }

/** Why a cast cannot begin now, in the order canCast asks. */
export type CastRefusal = "dead" | "casting" | "cooldown" | "gcd" | "target" | "range" | "power" | "moving";

/** A cast that may begin: its spell, its target (the caster for a self spell), its context, cost, cast time, and whether it channels. */
export interface CastPlan { spell: SpellInfo; target: Unit; ctx: CastContext; cost: number; time: number; channel: boolean }

/** SPELL_INTERRUPT_FLAG_MOVEMENT (SpellDefines.h l.34), SPELL_ATTR5_ALLOW_ACTION_DURING_CHANNEL (SD l.555). */
const INTERRUPT_MOVEMENT = 0x1, ALLOW_ACTION_DURING_CHANNEL = { ex: 5, bit: 0x00000001 };

/**
 * The cast as Spell::prepare would begin it at `at` (S l.3564–3826), or why it cannot. The context is the cast's own: the
 * range, the cost (S l.3650) and the cast time (S l.3684) take their spell modifiers in it, in that order, as the runner
 * did. Nothing in the world changes. A spell with an effect the runner does not build, a channel with a cast time and a
 * target without a unit definition are errors, never refusals.
 */
export function planCast(world: World, caster: Unit, intent: Intent, at: number): CastPlan | CastRefusal {
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name} asks to cast spell ${intent.spell} but is not a caster (enableCaster)`);
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  // InitExplicitTargets (S l.773–783): a spell without a unit in its explicit target mask (a self channel) drops the
  // unit target; its effects take the caster, and the target checks below do not run.
  const unitTarget = takesUnitTarget(spell);
  const target = unitTarget ? world.units[intent.target] : caster;
  // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
  if (unitTarget && target?.alive && !unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
  if (!caster.alive) return "dead";
  if (state.casting) return "casting";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if ((state.gcd[spell.cast.gcdCategory] ?? 0) > at) return "gcd";
  if (!target?.alive || (unitTarget && !isAttackable(world, target))) return "target";
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return "range";
  const cost = powerCostOf(caster, spell, ctx);
  if ((caster.power ?? 0) < cost) return "power";
  const time = castTimeOf(caster, spell, ctx);
  ctx.castTime = time;
  const channel = isChanneled(spell);
  checkChannelCastTime(spell, time);
  // Every kit spell with a cast time has SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3688–3698). A channel with it does not begin
  // while moving either, unless it allows actions during the channel.
  if (time > 0 && isMoving(caster)) return "moving";
  if (channel && isMoving(caster) && spell.cast.interruptFlags & INTERRUPT_MOVEMENT && !hasAttr(spell, ALLOW_ACTION_DURING_CHANNEL)) return "moving";
  return { spell, target, ctx, cost, time, channel };
}

/** Whether the caster may begin the intent at `at`: null, or the first reason it may not (planCast). */
export function canCast(world: World, caster: Unit, intent: Intent, at: number): CastRefusal | null {
  const plan = planCast(world, caster, intent, at);
  return typeof plan === "string" ? plan : null;
}
```

- [ ] **Step 5: Let `startCast` take the plan**

In `src/engine/spells/runner.ts`:
1. Replace the block `/** What the caster wants to cast next. */ export interface Intent { … }` with:
   ```ts
   export { canCast, planCast, type CastPlan, type CastRefusal, type Intent } from "./castable.ts";
   ```
   and add `import { planCast, type Intent } from "./castable.ts";` to the imports.
2. Change the `Decider` comment to: `/** The caster's choice at time `at`, or null to wait (asked again next step). S1c's is casters.ts casterDecider, around the pure rotation.ts decide(). */`
3. Replace the constants line `const INTERRUPT_MOVEMENT = 0x1, AURA_INTERRUPT_MOVE = 0x8, ALLOW_ACTION_DURING_CHANNEL = …;` and its comment with:
   ```ts
   /** AURA_INTERRUPT_FLAG_MOVE (SpellDefines.h l.54). */
   const AURA_INTERRUPT_MOVE = 0x8;
   ```
4. Replace the whole `startCast` function with:

```ts
/** Spell::prepare's start (S l.3564–3826) of a cast castable.ts planCast allows; false when it cannot begin. */
function startCast(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const plan = planCast(world, caster, intent, at);
  if (typeof plan === "string") return false;
  const { spell, target, ctx, cost, time, channel } = plan;
  if (channel) {
    // In SPELL_STATE_PREPARING until its first spell update, 1 ms on (S l.3628, l.3817; the head of the file).
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + 1, cost, ctx, channel: "preparing" };
  } else if (time > 0) {
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + time, cost, ctx };
    caster.cast = { spell: spell.id, until: at + time, target: target.id, started: at };
    emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: time });
  } else launch(world, caster, state, spell, target, at, cost, ctx);
  // TriggerGlobalCooldown (S l.3821, l.9264–9305).
  const gcd = gcdOf(caster, spell, ctx);
  if (gcd) state.gcd[spell.cast.gcdCategory] = at + gcd;
  // A cast under way asks again at its end (runner's CAST_END).
  state.readyAt = channel ? at + 1 : time > 0 ? at + time : Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}
```

5. Remove the imports that are now unused; `npx tsc --noEmit -p .` names them. Expected: `unitDef`; `hasAttr`; `castTimeOf` and `powerCostOf` (keep `gcdOf`); `checkEffects`, `checkChannelCastTime`, `isChanneled`, `takesUnitTarget` (keep `inRange` and `isMoving`, which the loop uses); and the `CastContext` type.
6. In the file's head, after the paragraph on `Spell::prepare`, add: `castable.ts planCast holds prepare's checks, shared with the decider's view (view.ts).`

- [ ] **Step 6: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-spell-castable.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: the new test passes; every test passes (2 skipped as before); no type errors; `all 36 runs identical`.

- [ ] **Step 7: Stage**

`git add src/engine/spells/castable.ts src/engine/spells/runner.ts tests/engine-spell-castable.test.ts`

---

### Task 2: The decider's view

The view is what a player can know:
- **Own buffs:** the auras held, and the sheet's passive auras, which have no end.
- **The target's debuffs from this caster.**
- **Cooldowns and GCD** as milliseconds left; **mana**; **moving**; **the cast under way**.
- **Work in flight:**
  - a missile's spell, target and landing time;
  - a queued cast's spell, target and time.

  Never a missile's `miss`, `damage` or `crit`, decided at launch (S l.2462, l.8696–8770), and never a queued cast's `amounts`.
- **`pending`:** a debuff on its way, from the cast under way, a missile or the queue. It has the duration it will have, so `decide` counts it as applied.
- **`castable`:** `canCast` for each spell the rotation casts, at the view's target.

The pending duration must be `applyAura`'s. Take it out of `applyAura` as `auraDurations`, unchanged: the DURATION spell mod, the haste attribute, and the Glyph of Fireball's 0.

**Files:**
- Modify: `src/engine/spells/auras.ts:107–122` (`applyAura`'s duration)
- Create: `src/engine/spells/view.ts`
- Test: `tests/engine-spell-view.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-spell-view.test.ts`:

```ts
// S1c Task 2: the decider's view (spells/view.ts): what a player knows, without the launch's rolls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { step } from "../src/engine/world.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { travelTime } from "../src/engine/spells/cast.ts";
import { casts, lab } from "./spell-helpers.ts";

const FIREBALL = 42833, PYROBLAST = 42891, LIVING_BOMB = 55360, HOT_STREAK = 48108, IGNITE = 12654, IGNITE_TALENT = 12848;
const KIT = [FIREBALL, PYROBLAST, 42859, 42873, LIVING_BOMB, 12051];
const once = (spell: number): Decider => { let n = 0; return (_w, unit) => (n++ === 0 ? { spell, target: unit.target! } : null); };

test("own buffs with their remaining time and stacks; the sheet's passive auras have no end", () => {
  const { world, mage, dummy } = lab(() => null);
  mage.auras.push({ spell: HOT_STREAK, until: 7000, source: mage.id, since: 0 });
  const view = casterView(world, mage, dummy.id, 2000, KIT);
  assert.deepEqual(view.buffs.find((b) => b.spell === HOT_STREAK), { spell: HOT_STREAK, remains: 5000, stacks: 1 });
  assert.deepEqual(view.buffs.find((b) => b.spell === IGNITE_TALENT), { spell: IGNITE_TALENT, remains: null, stacks: 1 });
});

test("the target's debuffs from this caster only", () => {
  const { world, mage, dummy } = lab(() => null);
  dummy.auras.push({ spell: LIVING_BOMB, until: 12_000, source: mage.id, since: 0 }, { spell: 99, until: 9000, source: dummy.id });
  const view = casterView(world, mage, dummy.id, 1000, KIT);
  assert.deepEqual(view.debuffs, [{ spell: LIVING_BOMB, remains: 11_000, stacks: 1 }]);
  assert.equal(view.targetHp, 100);
});

test("a cast under way: its spell, target and end; its debuff is pending with the duration it will have", () => {
  const { world, mage, dummy, systems } = lab(once(PYROBLAST));
  step(world, systems);
  const state = casterState(mage)!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.casting, { spell: PYROBLAST, target: dummy.id, ends: state.casting!.ends });
  const lands = state.casting!.ends + travelTime(mage, dummy, spellInfo(PYROBLAST));
  assert.deepEqual(view.pending, [{ spell: PYROBLAST, remains: lands - world.time + auraDurations(mage, spellInfo(PYROBLAST)).duration, stacks: 1 }]);
  assert.equal(view.castable[FIREBALL], "casting");
});

test("a missile in flight: spell, target and landing time, never its rolls; its debuff is pending", () => {
  const { world, mage, dummy, systems } = lab(once(PYROBLAST));
  const state = casterState(mage)!;
  for (let i = 0; i < 200 && state.missiles.length === 0; i++) step(world, systems);
  const missile = state.missiles[0]!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.missiles, [{ spell: PYROBLAST, target: dummy.id, lands: missile.lands }]);
  assert.ok(!/"(miss|damage|crit|amounts)"/.test(JSON.stringify(view)), "the view holds no launch roll");
  assert.deepEqual(view.pending, [{ spell: PYROBLAST, remains: missile.lands - world.time + auraDurations(mage, spellInfo(PYROBLAST)).duration, stacks: 1 }]);
});

test("a queued Ignite: spell, target and time, not its amounts; its debuff is pending", () => {
  const { world, mage, dummy, systems } = lab(casts(FIREBALL));
  const state = casterState(mage)!;
  for (let i = 0; i < 1200 && state.queue.length === 0; i++) step(world, systems);
  assert.ok(state.queue.length > 0, "no Fireball crit in 60 s: pick a seed that crits and say so");
  const queued = state.queue[0]!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.deepEqual(view.queued[0], { spell: IGNITE, target: dummy.id, at: queued.at });
  assert.deepEqual(view.pending.find((p) => p.spell === IGNITE), { spell: IGNITE, remains: queued.at - world.time + auraDurations(mage, spellInfo(IGNITE)).duration, stacks: 1 });
});

test("cooldowns and GCD as ms left; castability for each spell asked", () => {
  const { world, mage, dummy, systems } = lab(once(LIVING_BOMB));
  step(world, systems);
  const state = casterState(mage)!;
  const view = casterView(world, mage, dummy.id, world.time, KIT);
  assert.equal(view.gcd[133], state.gcd[133]! - world.time);
  assert.equal(view.castable[FIREBALL], "gcd");
  assert.deepEqual(Object.keys(view.castable).map(Number).sort((a, b) => a - b), [...KIT].sort((a, b) => a - b));
  assert.equal(view.mana, mage.power);
  assert.equal(view.moving, false);
});

test("no target: every spell aimed at a unit is refused for its target; a self spell is not", () => {
  const { world, mage } = lab(() => null);
  const view = casterView(world, mage, null, 0, KIT);
  assert.equal(view.castable[FIREBALL], "target");
  assert.equal(view.castable[12051], null);
  assert.equal(view.targetHp, null);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-spell-view.test.ts`
Expected: FAIL, because `spells/view.ts` and `auraDurations` do not exist.

- [ ] **Step 3: Take the duration out of `applyAura`**

In `src/engine/spells/auras.ts`, above `applyAura`, add:

```ts
/**
 * An aura's maximum duration and its duration at the apply: CalcMaxDuration with the DURATION spell mod (int32), Infinity
 * for an endless one; with SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC times UNIT_MOD_CAST_SPEED (S l.3307–3309); 0 for
 * Fireball's DoT with the Glyph of Fireball's aura 56368 on the caster (applyAura's head). view.ts reads it for a debuff
 * on its way.
 */
export function auraDurations(caster: Unit, spell: SpellInfo, ctx?: CastContext, casterAuras: readonly AuraEffectView[] = auraEffectsOf(caster)): { max: number; duration: number } {
  const speed = hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC) ? castSpeedOf(caster) : undefined;
  let max = spell.cast.duration === -1 ? Infinity : Math.trunc(applyModF(caster, spell, OP.DURATION, spell.cast.duration, ctx));
  if (speed !== undefined) max = Math.trunc(f(max * speed));
  const glyph = spell.family === 3 && (spell.familyFlags[0] & 0x00000001) !== 0 && (spell.familyFlags[2] & 0x00000008) !== 0 && casterAuras.some((x) => x.spell === 56368);
  return { max, duration: glyph ? 0 : max };
}
```

In `applyAura`, replace the three lines from `let maxDuration = …` to the glyph's `duration = 0;` with:

```ts
  const { max: maxDuration, duration } = auraDurations(caster, spell, ctx, casterAuras);
```

Keep the `speed` line above it, because `periodicOf` uses it. The DURATION mod is still asked once, at the same point, so the applied mods keep their order. Import whatever `tsc` names as missing; `AuraEffectView` comes from `./mods.ts`.

- [ ] **Step 4: Write the view**

Create `src/engine/spells/view.ts`:

```ts
// The decider's view (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a player
// can know of itself and its target at `at`, as plain data, for rotation.ts decide(). A missile's launch rolls (its hit,
// damage and crit: AddUnitTarget S l.2460–2478, HandleLaunchPhase S l.8696–8770) are the server's until it lands, so the
// view holds only its spell, target and landing time; a queued cast (Ignite's AuraMunchingQueue, U l.15935–15960) only
// its spell, target and time, not its amounts. A debuff on its way to the target (from the cast under way, a missile in
// flight or the queue) is `pending`, with the duration it will have (auras.ts auraDurations), so that a rotation does not
// cast Living Bomb or Scorch twice. Building it changes nothing in the world.

import type { Aura, Unit, World } from "../types.ts";
import { EFFECT, spellInfo } from "./data.ts";
import { auraDurations } from "./auras.ts";
import { auraOnCaster, isMoving, travelTime } from "./cast.ts";
import { canCast, type CastRefusal } from "./castable.ts";
import { casterState } from "./state.ts";

/** An aura as a player sees it: its spell, the ms it has left (null: no end) and its stacks. */
export interface HeldView { spell: number; remains: number | null; stacks: number }

export interface CasterView {
  /** The moment (exact ms), the caster's unit id, its target's (null: none). */
  at: number; unit: number; target: number | null;
  /** The target's health in percent, null without a target. */
  targetHp: number | null;
  /** Its own auras: the held ones and the sheet's passive ones (no end). */
  buffs: HeldView[];
  /** The target's auras from this caster. */
  debuffs: HeldView[];
  /** Debuffs from this caster on their way to the target: the cast under way, a missile in flight, a queued cast. */
  pending: HeldView[];
  /** The ms left of each running cooldown by spell, and of each running GCD by category. */
  cooldowns: Record<number, number>; gcd: Record<number, number>;
  mana: number; maxMana: number; moving: boolean;
  casting: { spell: number; target: number; ends: number } | null;
  missiles: { spell: number; target: number; lands: number }[];
  queued: { spell: number; target: number; at: number }[];
  /** For each spell asked: null when it may be cast at the target now, else castable.ts's first reason. */
  castable: Record<number, CastRefusal | null>;
}

/** The view of `unit` at `at`, aimed at `target`, with the castability of `spells` (a rotation's casts). */
export function casterView(world: World, unit: Unit, target: number | null, at: number, spells: readonly number[]): CasterView {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} has no caster state (enableCaster); its view cannot be built`);
  const on = target === null ? undefined : world.units[target];
  const held = (a: Aura): HeldView => ({ spell: a.spell, remains: a.until === Infinity ? null : Math.max(0, a.until - at), stacks: a.stacks ?? 1 });
  const buffs = unit.auras.filter((a) => a.until > at).map(held);
  for (const spell of unit.sheet?.auras ?? []) if (!buffs.some((b) => b.spell === spell)) buffs.push({ spell, remains: null, stacks: 1 });
  const debuffs = on ? on.auras.filter((a) => a.source === unit.id && a.until > at).map(held) : [];
  const casting = state.casting ? { spell: state.casting.spell, target: state.casting.target, ends: state.casting.ends } : null;
  const missiles = state.missiles.map((m) => ({ spell: m.spell, target: m.target, lands: m.lands }));
  const queued = state.queue.map((q) => ({ spell: q.spell, target: q.target, at: q.at }));
  const pending: HeldView[] = [];
  // A spell whose aura goes on the target (cast.ts auraOnCaster), arriving at `arrives`.
  const onItsWay = (spell: number, to: number, arrives: number): void => {
    if (!on || to !== on.id) return;
    const info = spellInfo(spell);
    if (!info.effects.some((e) => e.effect === EFFECT.APPLY_AURA) || auraOnCaster(info)) return;
    const { duration } = auraDurations(unit, info);
    pending.push({ spell, remains: duration === Infinity ? null : Math.max(0, arrives - at) + duration, stacks: 1 });
  };
  if (casting && on) onItsWay(casting.spell, casting.target, casting.ends + travelTime(unit, on, spellInfo(casting.spell)));
  for (const m of missiles) onItsWay(m.spell, m.target, m.lands);
  for (const q of queued) onItsWay(q.spell, q.target, q.at);
  const left = (ends: Record<number, number>): Record<number, number> => {
    const out: Record<number, number> = {};
    for (const [id, end] of Object.entries(ends)) if (end > at) out[Number(id)] = end - at;
    return out;
  };
  const castable: Record<number, CastRefusal | null> = {};
  // Without a target a unit spell is refused for its target (no unit -1); a self spell ignores it.
  for (const spell of spells) castable[spell] = canCast(world, unit, { spell, target: target ?? -1 }, at);
  return {
    at, unit: unit.id, target, targetHp: on ? (on.hp / on.maxHp) * 100 : null,
    buffs, debuffs, pending, cooldowns: left(state.cooldowns), gcd: left(state.gcd),
    mana: unit.power ?? 0, maxMana: unit.maxPower ?? 0, moving: isMoving(unit), casting, missiles, queued, castable,
  };
}
```

- [ ] **Step 5: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-spell-view.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`, since `auraDurations` is a move.

- [ ] **Step 6: Stage**

`git add src/engine/spells/auras.ts src/engine/spells/view.ts tests/engine-spell-view.test.ts`

---

### Task 3: The rotation format and its loader

The format is the spec's, with what the code needs:
- **`spec`:** the KITS and SPECS key, e.g. `"mage:ranged"`. `SpecDef.spec` repeats across classes ("restoration" is both the shaman's and the druid's), so the pair names the kit.
- **`source`:** the guide the rotation follows (the owner's process: training follows guides).
- **`notes`** per entry, optional, in enGB and deDE like the playbooks' notes. Spell names in a note go through `{spell:<id>}` tokens, as in boss labels.
- **Names** are ours, by spec, in `ROTATION_SPELLS` (as a boss module's `spells`). The pages show Spell.dbc's names.
- **Conditions** use seconds for times and percent for mana and health, like the playbooks' `lead` and `within`. A debuff condition reads this caster's own debuffs: `mine` may be written, as `true`, and that is also the only meaning in S1, since the view holds no one else's.
- **Castability** is never written. `loadRotation` checks:
  - every name (an unknown one is an error);
  - every cast and every `cooldownReady` is a spell of the kit;
  - every condition's shape and number;
  - the ids, which must be unique;
  - the notes, which need both locales;
  - the source.

  It then runs `cast.ts checkCastable` on every cast spell: the unit-free part of `runner.ts checkKit`. `enableCaster` runs `checkKit` itself on the whole kit, which holds every cast.

**Files:**
- Modify: `src/engine/character/specs.ts` (after `KITS`)
- Create: `src/engine/rotation.ts` (the format and `loadRotation`; `decide` comes in Task 4)
- Test: `tests/engine-rotation-load.test.ts`

- [ ] **Step 1: Name the spells**

Append to `src/engine/character/specs.ts`:

```ts
/**
 * The names a spec's rotation uses (server/rotations/*.json, src/engine/rotation.ts), by KITS key: its casts (each a
 * KITS spell) and the auras its conditions read. The names are ours, like a boss module's `spells`; the pages show the
 * spells' names from Spell.dbc. Hot Streak 48108 is the talent's buff (MAGE l.1292), Improved Scorch 22959 the talent's
 * debuff on the target (its proc row −11095, S1b), Ignite 12654 the DoT (MAGE l.753), Pushing the Limit 70753 the T10
 * 2P haste (MAGE l.1164), Molten Armor 43046 the self buff (SPECS).
 */
export const ROTATION_SPELLS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "mage:ranged": {
    fireball: 42833, pyroblast: 42891, scorch: 42859, fireBlast: 42873, livingBomb: 55360, evocation: 12051,
    hotStreak: 48108, improvedScorch: 22959, ignite: 12654, clearcasting: 12536, pushingTheLimit: 70753, moltenArmor: 43046,
  },
};
```

- [ ] **Step 2: Write the failing test**

Create `tests/engine-rotation-load.test.ts`:

```ts
// S1c Task 3: a rotation is data; loadRotation resolves its names against the kit and checks it (src/engine/rotation.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadRotation, type Rotation } from "../src/engine/rotation.ts";
import { defineSpellForTest, recordOf } from "../src/engine/spells/data.ts";

const SOURCE = { site: "Wowhead", title: "Fire Mage DPS Rotation", url: "https://example.org/guide", read: "2026-11-23" };
const RAW: Rotation = {
  spec: "mage:ranged", source: SOURCE,
  entries: [
    { id: "hot-streak", cast: "pyroblast", when: [{ buff: "hotStreak", up: true }] },
    { id: "living-bomb", cast: "livingBomb", when: [{ debuff: "livingBomb", mine: true, up: false }] },
    { id: "evocation", cast: "evocation", when: [{ manaBelow: 35 }] },
    { id: "improved-scorch", cast: "scorch", when: [{ debuff: "improvedScorch", mine: true, remainsBelow: 5 }], off: true },
    { id: "fireball", cast: "fireball" },
    { id: "fire-blast-moving", cast: "fireBlast", when: [{ moving: true }] },
  ],
};
/** RAW with its first entry's conditions (or its whole first entry) replaced. */
const withCond = (cond: unknown): unknown => ({ ...RAW, entries: [{ id: "x", cast: "fireball", when: [cond] }] });
const withEntry = (entry: unknown): unknown => ({ ...RAW, entries: [entry] });

test("names resolve to spell ids; the casts in entry order; the conditions as checks", () => {
  const r = loadRotation(RAW);
  assert.equal(r.spec, "mage:ranged");
  assert.deepEqual(r.spells, [42891, 55360, 12051, 42859, 42833, 42873]);
  assert.deepEqual(r.entries.map((e) => [e.id, e.spell, e.off]), [
    ["hot-streak", 42891, false], ["living-bomb", 55360, false], ["evocation", 12051, false],
    ["improved-scorch", 42859, true], ["fireball", 42833, false], ["fire-blast-moving", 42873, false],
  ]);
  assert.deepEqual(r.entries[1]!.when, [{ kind: "debuffUp", spell: 55360, arg: false }]);
  assert.deepEqual(r.entries[3]!.when, [{ kind: "debuffRemainsBelow", spell: 22959, arg: 5 }]);
  assert.deepEqual(r.entries[4]!.when, []);
});

test("an unknown name is an error at load, naming the table", () => {
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireBall" })), /unknown spell name "fireBall".*ROTATION_SPELLS/);
  assert.throws(() => loadRotation(withCond({ buff: "hotstreak", up: true })), /unknown spell name "hotstreak"/);
});

test("a cast and a cooldownReady must be spells of the kit", () => {
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "hotStreak" })), /hotStreak \(48108\) is not a spell of the kit/);
  assert.throws(() => loadRotation(withCond({ cooldownReady: "improvedScorch" })), /improvedScorch \(22959\) is not a spell of the kit/);
});

test("a condition is one of the closed list, with its argument's type", () => {
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", up: true, stacksAtLeast: 2 })), /is not one of the conditions/);
  assert.throws(() => loadRotation(withCond({ hp: 20 })), /is not one of the conditions/);
  assert.throws(() => loadRotation(withCond({ moving: "yes" })), /"moving" needs a boolean/);
  assert.throws(() => loadRotation(withCond({ manaBelow: 140 })), /between 0 and 100/);
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", stacksAtLeast: 1.5 })), /whole number of stacks/);
  assert.throws(() => loadRotation(withCond({ debuff: "livingBomb", remainsBelow: -1 })), /seconds, 0 or more/);
});

test("\"mine\" is only true, and only on a debuff", () => {
  assert.throws(() => loadRotation(withCond({ debuff: "livingBomb", mine: false, up: true })), /"mine" can only be true, on a debuff/);
  assert.throws(() => loadRotation(withCond({ buff: "hotStreak", mine: true, up: true })), /"mine" can only be true, on a debuff/);
  assert.doesNotThrow(() => loadRotation(withCond({ debuff: "livingBomb", up: true })));
});

test("the entries: ids unique and plain, fields known, off only true, notes in both locales", () => {
  assert.throws(() => loadRotation({ ...RAW, entries: [{ id: "fireball", cast: "fireball" }, { id: "fireball", cast: "scorch" }] }), /entry "fireball" twice/);
  assert.throws(() => loadRotation(withEntry({ id: "Fire Ball", cast: "fireball" })), /entry id "Fire Ball"/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", priority: 1 })), /unknown field "priority"/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", off: false })), /"off" is true or absent/);
  assert.throws(() => loadRotation(withEntry({ id: "x", cast: "fireball", notes: { enGB: "Filler" } })), /needs both enGB and deDE/);
  assert.throws(() => loadRotation({ ...RAW, entries: [] }), /no entries/);
});

test("the rotation: a spec with a kit, its source, no unknown field", () => {
  assert.throws(() => loadRotation({ ...RAW, spec: "mage:healer" }), /has no kit/);
  assert.throws(() => loadRotation({ spec: RAW.spec, entries: RAW.entries }), /source/);
  assert.throws(() => loadRotation({ ...RAW, extra: 1 }), /unknown field "extra"/);
});

test("a cast spell the runner does not build is an error at load (cast.ts checkCastable)", (t) => {
  const fireball = recordOf(42833)!;
  t.after(defineSpellForTest(990301, { ...fireball, effects: [{ ...fireball.effects[0]!, effect: 999 }] }));
  const tables = { kits: { "mage:ranged": [990301] }, names: { "mage:ranged": { broken: 990301 } } };
  assert.throws(() => loadRotation({ ...RAW, entries: [{ id: "x", cast: "broken" }] }, tables), /broken.*effect 999.*not built/);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-rotation-load.test.ts`
Expected: FAIL, because `src/engine/rotation.ts` does not exist.

- [ ] **Step 4: Write the format and the loader**

Create `src/engine/rotation.ts`:

```ts
// Rotations (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "Rotations"): what a bot casts, as
// data (server/rotations/*.json, loaded by rotations.ts), and decide(), the pure choice over the caster's view
// (spells/view.ts) with a trace that says why. The conditions are a closed list; their names resolve against the spec's
// kit (character/specs.ts ROTATION_SPELLS and KITS), and an unknown one is an error at load. Castability (cooldown, GCD,
// mana, range, moving, target) is never written: it is the view's (spells/castable.ts canCast). "Or" is two entries.
// Times are in seconds, mana and health in percent.

import { CLIENT_LOCALES } from "../locale/ClientLocale.ts";
import type { Words } from "./playbook.ts";
import { KITS, ROTATION_SPELLS } from "./character/specs.ts";
import { spellInfo } from "./spells/data.ts";
import { checkCastable } from "./spells/cast.ts";
import type { CastRefusal, Intent } from "./spells/castable.ts";
import type { CasterView, HeldView } from "./spells/view.ts";

/** A condition (all of an entry's must hold). A debuff condition reads this caster's own debuffs (`mine`, implied). */
export type Cond =
  | { buff: string; up: boolean } | { buff: string; remainsBelow: number } | { buff: string; stacksAtLeast: number }
  | { debuff: string; mine?: true; up: boolean } | { debuff: string; mine?: true; remainsBelow: number }
  | { cooldownReady: string } | { manaBelow: number } | { targetHpBelow: number } | { moving: boolean };
export interface Entry { id: string; cast: string; when?: Cond[]; off?: true; notes?: Words }
/** The guide a rotation follows (the owner's process: training follows established guides). */
export interface RotationSource { site: string; title: string; url: string; read: string }
export interface Rotation { spec: string; source: RotationSource; notes?: Words; entries: Entry[] }

export type CondKind = "buffUp" | "buffRemainsBelow" | "buffStacksAtLeast" | "debuffUp" | "debuffRemainsBelow" | "cooldownReady" | "manaBelow" | "targetHpBelow" | "moving";
/** A condition resolved: its kind, its spell (0 for none) and its argument (true for cooldownReady). */
export interface Check { kind: CondKind; spell: number; arg: number | boolean }
export interface ResolvedEntry { id: string; spell: number; off: boolean; when: Check[] }
/** A rotation as decide() reads it: plain data (it rides in unit.ai), with its cast spells in entry order. */
export interface ResolvedRotation { spec: string; entries: ResolvedEntry[]; spells: number[] }

/** The spell tables a rotation resolves against (tests pass their own). */
export interface RotationTables { kits: Readonly<Record<string, readonly number[]>>; names: Readonly<Record<string, Readonly<Record<string, number>>>> }

interface Shape { name?: "buff" | "debuff" | "cooldownReady"; arg?: string; type: "boolean" | "seconds" | "stacks" | "percent" | "none" }
/** Each condition's keys (`name`: the key naming a spell; `arg`: its argument's) and its argument's type. */
const SHAPES: readonly (readonly [CondKind, Shape])[] = [
  ["buffUp", { name: "buff", arg: "up", type: "boolean" }],
  ["buffRemainsBelow", { name: "buff", arg: "remainsBelow", type: "seconds" }],
  ["buffStacksAtLeast", { name: "buff", arg: "stacksAtLeast", type: "stacks" }],
  ["debuffUp", { name: "debuff", arg: "up", type: "boolean" }],
  ["debuffRemainsBelow", { name: "debuff", arg: "remainsBelow", type: "seconds" }],
  ["cooldownReady", { name: "cooldownReady", type: "none" }],
  ["manaBelow", { arg: "manaBelow", type: "percent" }],
  ["targetHpBelow", { arg: "targetHpBelow", type: "percent" }],
  ["moving", { arg: "moving", type: "boolean" }],
];
const ROTATION_KEYS = ["spec", "source", "notes", "entries"], ENTRY_KEYS = ["id", "cast", "when", "off", "notes"];

/**
 * A rotation from its file, checked and resolved: every name against the spec's table, every cast and cooldownReady a
 * kit spell, every condition one of the list with its argument's type, the ids unique, the notes in both locales, the
 * source present, and cast.ts checkCastable on each cast spell (the part of runner.ts checkKit that needs no unit;
 * enableCaster checks the whole kit, which holds every cast). Anything else is an error naming the rotation and the entry.
 */
export function loadRotation(raw: unknown, tables: RotationTables = { kits: KITS, names: ROTATION_SPELLS }): ResolvedRotation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const err = (what: string): Error => new Error(`rotation "${typeof r.spec === "string" ? r.spec : "?"}": ${what}`);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw err("a rotation is an object");
  for (const key of Object.keys(r)) if (!ROTATION_KEYS.includes(key)) throw err(`unknown field "${key}"`);
  const spec = r.spec;
  if (typeof spec !== "string" || !tables.kits[spec]) throw err(`spec ${JSON.stringify(spec)} has no kit (src/engine/character/specs.ts KITS)`);
  const kit = tables.kits[spec]!;
  const names = tables.names[spec];
  if (!names) throw err(`no spell names for ${spec} (src/engine/character/specs.ts ROTATION_SPELLS)`);
  const s = r.source as Record<string, unknown> | undefined;
  if (!s || typeof s !== "object" || !["site", "title", "url", "read"].every((k) => typeof s[k] === "string" && (s[k] as string).length > 0))
    throw err("its source (site, title, url, read: the guide it follows) is missing");
  const words = (w: unknown, path: string): void => {
    if (w === undefined) return;
    if (typeof w !== "object" || w === null || CLIENT_LOCALES.some((l) => typeof (w as Record<string, unknown>)[l] !== "string")) throw err(`${path} needs both enGB and deDE`);
  };
  words(r.notes, "its notes");
  const spellOf = (name: unknown, path: string): number => {
    if (typeof name !== "string") throw err(`${path}: a spell name is a string`);
    const id = names[name];
    if (id === undefined) throw err(`${path}: unknown spell name "${name}" (src/engine/character/specs.ts ROTATION_SPELLS["${spec}"])`);
    return id;
  };
  const kitSpell = (name: unknown, path: string): number => {
    const id = spellOf(name, path);
    if (!kit.includes(id)) throw err(`${path}: ${String(name)} (${id}) is not a spell of the kit (src/engine/character/specs.ts KITS["${spec}"])`);
    return id;
  };
  const check = (rawCond: unknown, path: string): Check => {
    if (typeof rawCond !== "object" || rawCond === null || Array.isArray(rawCond)) throw err(`${path}: a condition is an object`);
    const c = rawCond as Record<string, unknown>;
    const keys = Object.keys(c).filter((k) => k !== "mine").sort().join(",");
    const found = SHAPES.find(([, shape]) => [shape.name, shape.arg].filter((k) => k !== undefined).sort().join(",") === keys);
    if (!found) throw err(`${path}: ${JSON.stringify(rawCond)} is not one of the conditions (buff up / remainsBelow / stacksAtLeast, debuff up / remainsBelow, cooldownReady, manaBelow, targetHpBelow, moving)`);
    const [kind, shape] = found;
    if ("mine" in c && (shape.name !== "debuff" || c.mine !== true)) throw err(`${path}: "mine" can only be true, on a debuff (a debuff condition reads this caster's own debuffs)`);
    const spell = shape.name === "cooldownReady" ? kitSpell(c.cooldownReady, path) : shape.name ? spellOf(c[shape.name], path) : 0;
    const value = shape.arg === undefined ? true : c[shape.arg];
    switch (shape.type) {
      case "boolean": if (typeof value !== "boolean") throw err(`${path}: "${shape.arg}" needs a boolean`); break;
      case "seconds": if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw err(`${path}: "${shape.arg}" needs seconds, 0 or more`); break;
      case "stacks": if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw err(`${path}: "${shape.arg}" needs a whole number of stacks, 1 or more`); break;
      case "percent": if (typeof value !== "number" || !(value > 0 && value <= 100)) throw err(`${path}: "${shape.arg}" needs a percentage between 0 and 100`); break;
      case "none": break;
    }
    return { kind, spell, arg: value as number | boolean };
  };
  if (!Array.isArray(r.entries) || r.entries.length === 0) throw err("no entries");
  const ids = new Set<string>();
  const entries = (r.entries as unknown[]).map((rawEntry, n): ResolvedEntry => {
    if (typeof rawEntry !== "object" || rawEntry === null || Array.isArray(rawEntry)) throw err(`entry ${n}: an entry is an object`);
    const e = rawEntry as Record<string, unknown>;
    for (const key of Object.keys(e)) if (!ENTRY_KEYS.includes(key)) throw err(`entry ${n}: unknown field "${key}"`);
    if (typeof e.id !== "string" || !/^[a-z0-9-]+$/.test(e.id)) throw err(`entry ${n}: entry id ${JSON.stringify(e.id)} must be lower-case letters, digits and dashes`);
    if (ids.has(e.id)) throw err(`entry "${e.id}" twice`);
    ids.add(e.id);
    const where = `entry "${e.id}"`;
    if (e.off !== undefined && e.off !== true) throw err(`${where}: "off" is true or absent`);
    if (e.when !== undefined && !Array.isArray(e.when)) throw err(`${where}: "when" is a list of conditions`);
    words(e.notes, `${where}'s notes`);
    const when = ((e.when ?? []) as unknown[]).map((c, i) => check(c, `${where} condition ${i}`));
    return { id: e.id, spell: kitSpell(e.cast, `${where} cast`), off: e.off === true, when };
  });
  const spells = [...new Set(entries.map((e) => e.spell))];
  for (const id of spells) {
    try { checkCastable(spellInfo(id), false); } catch (error) {
      const name = Object.keys(names).find((k) => names[k] === id) ?? String(id);
      throw err(`${name} (${id}): ${(error as Error).message}`);
    }
  }
  return { spec, entries, spells };
}
```

`decide` and its types join this file in Task 4. Keep the type-only imports of `CastRefusal`, `Intent`, `CasterView` and `HeldView` out until then if `tsc` reports them unused.

- [ ] **Step 5: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-rotation-load.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`. If a message differs from the test's pattern only in wording, change the message, not the pattern's meaning.

- [ ] **Step 6: Stage**

`git add src/engine/character/specs.ts src/engine/rotation.ts tests/engine-rotation-load.test.ts`

---

### Task 4: `decide()` and its trace

`decide(view, rotation)` goes through the entries in order, and for each entry asks three things:
1. Is it off?
2. Its conditions, in order: the first that fails stops the entry, and its value goes into the trace.
3. Can its spell be cast now (`view.castable`)?

The first entry that passes all three is chosen. Every entry above it gets its first reason in the trace, as one of:
- `{ entry, off: true }`;
- `{ entry, cond: <index>, value }`;
- `{ entry, refused: <CastRefusal> }`.

The conditions come before the castability: the trace answers "was it wanted" before "could it be cast", and the view's work is the same either way.

The values:
- **`remainsBelow`:** seconds left, 0 when absent, null for no end (null never holds). Absent counts as ending, so "missing or ending" is one condition.
- **`stacksAtLeast`:** the stacks, 0 when absent.
- **`cooldownReady`:** seconds left.
- **`manaBelow`:** mana in percent.
- **`targetHpBelow`:** health in percent, null without a target.
- **`up` and `moving`:** the boolean seen.
- **Debuffs:** a debuff condition counts `pending` as held.

**Files:**
- Modify: `src/engine/rotation.ts` (append)
- Test: `tests/engine-rotation-decide.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-rotation-decide.test.ts`:

```ts
// S1c Task 4: decide(view, rotation) is pure; it returns the chosen entry and, per entry above it, why not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, loadRotation, type Rotation } from "../src/engine/rotation.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const F = 42833, P = 42891, S = 42859, FB = 42873, LB = 55360, E = 12051, HS = 48108, IS = 22959, MOLTEN = 43046;
const SOURCE = { site: "Wowhead", title: "Fire Mage DPS Rotation", url: "https://example.org/guide", read: "2026-11-23" };
const RAW: Rotation = {
  spec: "mage:ranged", source: SOURCE,
  entries: [
    { id: "hot-streak", cast: "pyroblast", when: [{ buff: "hotStreak", up: true }] },
    { id: "living-bomb", cast: "livingBomb", when: [{ debuff: "livingBomb", mine: true, up: false }] },
    { id: "evocation", cast: "evocation", when: [{ manaBelow: 35 }] },
    { id: "improved-scorch", cast: "scorch", when: [{ debuff: "improvedScorch", mine: true, remainsBelow: 5 }], off: true },
    { id: "fireball", cast: "fireball" },
    { id: "fire-blast-moving", cast: "fireBlast", when: [{ moving: true }] },
  ],
};
const R = loadRotation(RAW);
const FREE: Record<number, CastRefusal | null> = { [F]: null, [P]: null, [S]: null, [FB]: null, [LB]: null, [E]: null };
function view(over: Partial<CasterView> = {}): CasterView {
  return {
    at: 10_000, unit: 1, target: 0, targetHp: 80, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {},
    mana: 20_000, maxMana: 25_000, moving: false, casting: null, missiles: [], queued: [], ...over, castable: { ...FREE, ...over.castable },
  };
}
const bomb = { spell: LB, remains: 6000, stacks: 1 };

test("Hot Streak up: Pyroblast at the target, nothing above", () => {
  const d = decide(view({ buffs: [{ spell: HS, remains: 8000, stacks: 1 }] }), R);
  assert.deepEqual(d, { entry: "hot-streak", intent: { spell: P, target: 0 }, above: [] });
});

test("no Hot Streak and no Living Bomb of mine: Living Bomb; Hot Streak's buff is named missing", () => {
  const d = decide(view(), R);
  assert.equal(d.entry, "living-bomb");
  assert.deepEqual(d.above, [{ entry: "hot-streak", cond: 0, value: false }]);
});

test("Living Bomb up: Fireball, with each entry's first reason above it", () => {
  const d = decide(view({ debuffs: [bomb] }), R);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.intent, { spell: F, target: 0 });
  assert.deepEqual(d.above, [
    { entry: "hot-streak", cond: 0, value: false },
    { entry: "living-bomb", cond: 0, value: true },
    { entry: "evocation", cond: 0, value: 80 },
    { entry: "improved-scorch", off: true },
  ]);
});

test("a Living Bomb on its way counts as applied: never cast twice", () => {
  const d = decide(view({ pending: [{ spell: LB, remains: 12_500, stacks: 1 }] }), R);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.above[1], { entry: "living-bomb", cond: 0, value: true });
});

test("moving: Fireball is not castable, Fire Blast is", () => {
  const d = decide(view({ debuffs: [bomb], moving: true, castable: { [F]: "moving" } }), R);
  assert.equal(d.entry, "fire-blast-moving");
  assert.deepEqual(d.above.at(-1), { entry: "fireball", refused: "moving" });
});

test("nothing castable: no entry, no intent, a reason for every entry", () => {
  const gcd = Object.fromEntries(Object.keys(FREE).map((id) => [id, "gcd" as const]));
  const d = decide(view({ debuffs: [bomb], castable: gcd }), R);
  assert.equal(d.entry, null);
  assert.equal(d.intent, null);
  assert.deepEqual(d.above.map((a) => a.entry), ["hot-streak", "living-bomb", "evocation", "improved-scorch", "fireball", "fire-blast-moving"]);
  assert.deepEqual(d.above[4], { entry: "fireball", refused: "gcd" });
  assert.deepEqual(d.above[5], { entry: "fire-blast-moving", cond: 0, value: false });
});

test("below 35 % mana: Evocation", () => {
  const d = decide(view({ debuffs: [bomb], mana: 8000 }), R);
  assert.equal(d.entry, "evocation");
  assert.deepEqual(d.intent, { spell: E, target: 0 });
});

test("remainsBelow: missing or ending holds, a long one does not (in seconds)", () => {
  const on = loadRotation({ ...RAW, entries: RAW.entries.map((e) => (e.id === "improved-scorch" ? { id: e.id, cast: e.cast, when: e.when ?? [] } : e)) });
  assert.equal(decide(view({ debuffs: [bomb] }), on).entry, "improved-scorch");
  assert.equal(decide(view({ debuffs: [bomb, { spell: IS, remains: 4000, stacks: 1 }] }), on).entry, "improved-scorch");
  const d = decide(view({ debuffs: [bomb, { spell: IS, remains: 10_000, stacks: 1 }] }), on);
  assert.equal(d.entry, "fireball");
  assert.deepEqual(d.above[3], { entry: "improved-scorch", cond: 0, value: 10 });
});

test("the other conditions report their values: no end, stacks, cooldown seconds, no target", () => {
  const C = loadRotation({
    spec: "mage:ranged", source: SOURCE,
    entries: [
      { id: "a", cast: "fireball", when: [{ buff: "moltenArmor", remainsBelow: 3 }] },
      { id: "b", cast: "fireball", when: [{ buff: "hotStreak", stacksAtLeast: 2 }] },
      { id: "c", cast: "evocation", when: [{ cooldownReady: "evocation" }] },
      { id: "d", cast: "fireball", when: [{ targetHpBelow: 20 }] },
    ],
  });
  const d = decide(view({ target: null, targetHp: null, buffs: [{ spell: MOLTEN, remains: null, stacks: 1 }, { spell: HS, remains: 5000, stacks: 1 }], cooldowns: { [E]: 120_000 } }), C);
  assert.equal(d.entry, null);
  assert.deepEqual(d.above, [
    { entry: "a", cond: 0, value: null },
    { entry: "b", cond: 0, value: 1 },
    { entry: "c", cond: 0, value: 120 },
    { entry: "d", cond: 0, value: null },
  ]);
});

test("decide changes nothing in its view", () => {
  const v = view({ debuffs: [bomb] });
  const before = JSON.stringify(v);
  decide(v, R);
  assert.equal(JSON.stringify(v), before);
});

test("a view without the castability of an entry's spell is an error", () => {
  const v = view({ debuffs: [bomb] });
  delete v.castable[F];
  assert.throws(() => decide(v, R), /no castability for spell 42833/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-rotation-decide.test.ts`
Expected: FAIL, because `decide` is not exported.

- [ ] **Step 3: Write `decide`**

Append to `src/engine/rotation.ts`:

```ts
/** One entry above the chosen one and its first reason: off, a failing condition (its index and value), or not castable. */
export type TraceItem =
  | { entry: string; off: true }
  | { entry: string; cond: number; value: number | boolean | null }
  | { entry: string; refused: CastRefusal };
/** decide()'s answer: the chosen entry and its cast (or none), and the trace of the entries above it. */
export interface Decision { entry: string | null; intent: Intent | null; above: TraceItem[] }
/**
 * Why a caster bot does not decide (casters.ts): before the fight; busy with something else (bots.ts: a crowd control, a
 * flight, a trap); charmed; incapacitated; no living target; its threat too close to the tank's.
 */
export type Hold = "fight" | "busy" | "charmed" | "incapacitated" | "target" | "threat";

/**
 * The rotation's choice over the view (pure: no world, no random numbers): the first entry not off whose conditions all
 * hold and whose spell the view says may be cast now. A self spell's intent names the view's target (or the caster);
 * castable.ts ignores it (InitExplicitTargets S l.773–783).
 */
export function decide(view: CasterView, rotation: ResolvedRotation): Decision {
  const above: TraceItem[] = [];
  for (const entry of rotation.entries) {
    if (entry.off) { above.push({ entry: entry.id, off: true }); continue; }
    const failed = firstFailing(view, entry.when);
    if (failed) { above.push({ entry: entry.id, cond: failed.index, value: failed.value }); continue; }
    const refused = view.castable[entry.spell];
    if (refused === undefined) throw new Error(`decide: the view has no castability for spell ${entry.spell} (entry "${entry.id}"); view.ts casterView takes the rotation's spells`);
    if (refused !== null) { above.push({ entry: entry.id, refused }); continue; }
    return { entry: entry.id, intent: { spell: entry.spell, target: view.target ?? view.unit }, above };
  }
  return { entry: null, intent: null, above };
}

function firstFailing(view: CasterView, checks: readonly Check[]): { index: number; value: number | boolean | null } | null {
  for (let index = 0; index < checks.length; index++) {
    const { holds, value } = evaluate(view, checks[index]!);
    if (!holds) return { index, value };
  }
  return null;
}

/** A spell in held lists: whether it is there, its longest remaining ms (0 when absent, null for no end), its most stacks. */
function heldOf(lists: readonly (readonly HeldView[])[], spell: number): { up: boolean; remains: number | null; stacks: number } {
  let up = false, remains: number | null = 0, stacks = 0;
  for (const list of lists) for (const h of list) {
    if (h.spell !== spell) continue;
    up = true;
    stacks = Math.max(stacks, h.stacks);
    remains = remains === null || h.remains === null ? null : Math.max(remains, h.remains);
  }
  return { up, remains, stacks };
}
const seconds = (ms: number | null): number | null => (ms === null ? null : ms / 1000);

/** One condition over the view: whether it holds, and the value it saw (seconds, percent, stacks or a boolean). */
export function evaluate(view: CasterView, c: Check): { holds: boolean; value: number | boolean | null } {
  const n = c.arg as number;
  switch (c.kind) {
    case "buffUp": { const h = heldOf([view.buffs], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "buffRemainsBelow": { const h = heldOf([view.buffs], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "buffStacksAtLeast": { const h = heldOf([view.buffs], c.spell); return { holds: h.stacks >= n, value: h.stacks }; }
    // A debuff on its way counts as applied (the spec: Living Bomb and Scorch are not cast twice).
    case "debuffUp": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "debuffRemainsBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "cooldownReady": { const left = view.cooldowns[c.spell] ?? 0; return { holds: left <= 0, value: left / 1000 }; }
    case "manaBelow": { const pct = view.maxMana > 0 ? (view.mana / view.maxMana) * 100 : 0; return { holds: pct < n, value: pct }; }
    case "targetHpBelow": return { holds: view.targetHp !== null && view.targetHp < n, value: view.targetHp };
    case "moving": return { holds: view.moving === c.arg, value: view.moving };
  }
}
```

- [ ] **Step 4: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-rotation-decide.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

`git add src/engine/rotation.ts tests/engine-rotation-decide.test.ts`

---

### Task 5: The Fire Mage's starting rotation

The guide the owner's process uses: Wowhead, "Fire Mage DPS Rotation, Cooldowns, and Abilities" (WotLK Classic), https://www.wowhead.com/wotlk/guide/classes/mage/fire/dps-rotation-cooldowns-abilities-pve, read 23 Nov 2026. Its rotation:
1. With Hot Streak up, Pyroblast (instant).
2. Keep Living Bomb up but let it explode: cast it only when the target has none of this mage's (one on its way counts), never as a refresh.
3. Fireball as the filler.
4. Fire Blast while moving.

There are two additions the guide leaves out, each with a note:
- **Improved Scorch**, `off`: Scorch when Improved Scorch's debuff (22959) is missing or ends within 5 s. It is off because the guide's rotation does not use it.
- **Evocation below 35 % mana.**
  - Evocation gives 60 % of the maximum mana: Spell.dbc 12051 effect 0 is OBS_MOD_POWER 15 per tick, four ticks over its channel (S1b2 measured 6353 ms and a tick every 1588 ms).
  - Below 40 % none of it is lost at the top. 35 % leaves room for the channel's own regeneration and Master of Elements.
  - 35 % of the premade's 27,318 mana is about 9,600, some 15 Fireballs of 620. That is time to finish what is under way, so the bot does not run dry.
  - The cooldown is 240 s. A pull that starts full reaches 35 % after roughly two to three minutes (Fireball costs about 270 mana per second against about 60 of regeneration while casting), once per cooldown.
  - The owner can change the number.

The order is: hot-streak, living-bomb, evocation, improved-scorch (off), fireball, fire-blast-moving.
- Evocation sits above Fireball, so it comes before the filler.
- It sits below Living Bomb, so a missing bomb goes up first.
- Fire Blast comes last, under its `moving` condition: while moving, Fireball is "not castable: moving" and Fire Blast is chosen.

**Files:**
- Create: `server/rotations/fire-mage.json`
- Create: `src/engine/rotations.ts`
- Test: `tests/engine-fire-mage-rotation.test.ts` (its first test; Task 6 adds the bot's behaviour)

- [ ] **Step 1: Read the guide**

Open the URL above and read its rotation section. Expected: the four points above.
- If the guide says something else, do not change the rotation. Report the difference and its wording for the owner.
- Record the date you read it in `source.read` if it is not 23 Nov 2026.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-fire-mage-rotation.test.ts`:

```ts
// S1c Tasks 5 and 6: the Fire Mage's rotation (server/rotations/fire-mage.json) as data and as the bot plays it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROTATIONS } from "../src/engine/rotations.ts";

const FILE = JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8")) as { source: { url: string; site: string }; entries: { id: string; notes?: unknown }[] };

test("the file loads at import, follows its guide, and the entries are in the planned order", () => {
  const r = ROTATIONS["mage:ranged"]!;
  assert.deepEqual(r.entries.map((e) => [e.id, e.off]), [
    ["hot-streak", false], ["living-bomb", false], ["evocation", false], ["improved-scorch", true], ["fireball", false], ["fire-blast-moving", false],
  ]);
  assert.equal(FILE.source.site, "Wowhead");
  assert.equal(FILE.source.url, "https://www.wowhead.com/wotlk/guide/classes/mage/fire/dps-rotation-cooldowns-abilities-pve");
  for (const id of ["improved-scorch", "evocation"]) assert.ok(FILE.entries.find((e) => e.id === id)?.notes, `${id} says why it is there`);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-fire-mage-rotation.test.ts`
Expected: FAIL, because `src/engine/rotations.ts` does not exist.

- [ ] **Step 4: Write the file**

Create `server/rotations/fire-mage.json`:

```json
{
  "spec": "mage:ranged",
  "source": {
    "site": "Wowhead",
    "title": "Fire Mage DPS Rotation, Cooldowns, and Abilities (WotLK Classic)",
    "url": "https://www.wowhead.com/wotlk/guide/classes/mage/fire/dps-rotation-cooldowns-abilities-pve",
    "read": "2026-11-23"
  },
  "notes": {
    "enGB": "The guide's rotation, with two additions it leaves out: {spell:42859} for {spell:22959} (off) and {spell:12051} for mana.",
    "deDE": "Die Rotation des Leitfadens, mit zwei Ergänzungen, die er nicht nennt: {spell:42859} für {spell:22959} (aus) und {spell:12051} für Mana."
  },
  "entries": [
    {
      "id": "hot-streak", "cast": "pyroblast", "when": [{ "buff": "hotStreak", "up": true }],
      "notes": {
        "enGB": "With {spell:48108} up, {spell:42891} is instant: cast it at once (the guide's first priority).",
        "deDE": "Mit {spell:48108} wirkt {spell:42891} sofort: sofort wirken (die erste Priorität des Leitfadens)."
      }
    },
    {
      "id": "living-bomb", "cast": "livingBomb", "when": [{ "debuff": "livingBomb", "mine": true, "up": false }],
      "notes": {
        "enGB": "Keep {spell:55360} on the target but let it explode: cast it only when the target has none of yours (one on its way counts), never as a refresh.",
        "deDE": "{spell:55360} auf dem Ziel halten, aber explodieren lassen: nur wirken, wenn das Ziel keine von dir hat (eine unterwegs zählt), nie zum Auffrischen."
      }
    },
    {
      "id": "evocation", "cast": "evocation", "when": [{ "manaBelow": 35 }],
      "notes": {
        "enGB": "Not in the guide's rotation: below 35 % mana, {spell:12051} (60 % of your mana over its channel), so the bot does not run dry. Below 40 % none of it is lost at the top; 35 leaves room for the regeneration during the channel.",
        "deDE": "Nicht in der Rotation des Leitfadens: unter 35 % Mana {spell:12051} (60 % des Manas über die Kanalisierung), damit der Bot nicht leerläuft. Unter 40 % geht oben nichts verloren; 35 lässt Platz für die Regeneration während der Kanalisierung."
      }
    },
    {
      "id": "improved-scorch", "cast": "scorch", "when": [{ "debuff": "improvedScorch", "mine": true, "remainsBelow": 5 }], "off": true,
      "notes": {
        "enGB": "Not in the guide's rotation, so off: {spell:42859} when {spell:22959} on the target is missing or ends within 5 s. Turn it on when no one else in the raid brings the 5 % spell crit debuff.",
        "deDE": "Nicht in der Rotation des Leitfadens, daher aus: {spell:42859}, wenn {spell:22959} auf dem Ziel fehlt oder in 5 s endet. Einschalten, wenn sonst niemand im Schlachtzug die 5 % Zauberkritisch-Schwächung bringt."
      }
    },
    {
      "id": "fireball", "cast": "fireball",
      "notes": { "enGB": "Otherwise {spell:42833}, the guide's filler.", "deDE": "Sonst {spell:42833}, der Füller des Leitfadens." }
    },
    {
      "id": "fire-blast-moving", "cast": "fireBlast", "when": [{ "moving": true }],
      "notes": { "enGB": "While moving, when {spell:42833} cannot be cast: {spell:42873} (instant).", "deDE": "In Bewegung, wenn {spell:42833} nicht geht: {spell:42873} (sofort)." }
    }
  ]
}
```

- [ ] **Step 5: Load it**

Create `src/engine/rotations.ts`:

```ts
// The rotations by spec (KITS key), from server/rotations/: written by hand in S1c; S1d's editor saves them through the
// dev server as the playbooks are. Each is loaded and checked once, at import (rotation.ts loadRotation): a rotation with
// an unknown name, a cast outside its kit or a spell the runner does not build is an error before any fight.

import fireMage from "../../server/rotations/fire-mage.json" with { type: "json" };
import { loadRotation, type ResolvedRotation } from "./rotation.ts";

const loaded: readonly ResolvedRotation[] = [loadRotation(fireMage)];

export const ROTATIONS: Readonly<Record<string, ResolvedRotation>> = Object.freeze(Object.fromEntries(loaded.map((r) => [r.spec, r])));
```

If `tsc` or Vite refuses the JSON import from outside `src/`, read how `vite.config.ts` and `tsconfig.json` see `server/`. Then follow the code's way of loading a file there, and report the change. The playbooks are fetched by the pages and read with `readFileSync` by the tools; a rotation must also load in `node --test` and in the tactics page.

- [ ] **Step 6: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-fire-mage-rotation.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`.

- [ ] **Step 7: Stage**

`git add server/rotations/fire-mage.json src/engine/rotations.ts tests/engine-fire-mage-rotation.test.ts`

---

### Task 6: The `decision` event and the caster's decider

`casters.ts casterDecider` is the runner's decider for an enabled bot. It works in this order:
1. **Holds.** It holds when `bots.ts` says so: `unit.ai.aim` is `{ hold }`. It also holds when its threat on the target is above 90 % of the threat of the tank who holds the target.
   - This is `bots.ts`'s rule for every damage bot (MODELS, "mod-playerbots' threat strategy").
   - mod-playerbots itself stops threat actions at 80 % (PB `Ai/Base/Strategy/ThreatStrategy.cpp` l.32–34; PB `Ai/Base/Value/ThreatValues.cpp` l.35–82, `botThreat × 100 / maxThreat`).
   - The engine's 90 % is kept for parity with the other bots and is named as an open point for the owner.
2. **Decides.** It builds the view at the aim's target, calls `decide`, and returns the intent.
3. **Notes.** It emits one `decision` event:
   - for every cast it chooses;
   - while it waits, only when the entries' reasons change. While it waits, the runner asks every step; values such as mana move every step, so only the reasons' kinds count.

The event holds:
- `at`: the exact ms;
- the chosen entry, and its spell and target;
- `hold`, when it held;
- `above`: the trace.

It is plain JSON (no Infinity, no undefined), so recording and replay keep it.

**Files:**
- Modify: `src/engine/stream.ts`
- Create: `src/engine/casters.ts`
- Modify: `tests/engine-fire-mage-rotation.test.ts` (the bot's behaviour)
- Test: `tests/engine-casters.test.ts`

- [ ] **Step 1: Write the failing tests**

Create `tests/engine-casters.test.ts`:

```ts
// S1c Task 6: the caster's decider (casters.ts): holds, the threat share, the decision event, replay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, restore, run, snapshot } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { lab } from "./spell-helpers.ts";

function rotationLab(opts: { distance?: number; seed?: number } = {}) {
  const l = lab(casterDecider, opts);
  l.mage.ai.rotation = structuredClone(ROTATIONS["mage:ranged"]!);
  setAim(l.mage, { target: l.dummy.id });
  return l;
}
const decisions = (world: { events: Parameters<typeof eventsOf>[0] }, unit: number) => eventsOf(world.events, "decision").filter((e) => e.unit === unit);

test("a hold casts nothing and is noted once", () => {
  const { world, mage, systems } = rotationLab();
  setAim(mage, { hold: "fight" });
  run(world, 5000, systems);
  assert.equal(casterState(mage)!.log.length, 0);
  assert.deepEqual(decisions(world, mage.id).map((d) => [d.entry, d.hold, d.above]), [[null, "fight", []]]);
});

test("the first decision: Living Bomb at 0 ms, its trace above it, at the cast's exact ms", () => {
  const { world, mage, dummy, systems } = rotationLab();
  run(world, 100, systems);
  const first = decisions(world, mage.id)[0]!;
  assert.deepEqual([first.at, first.entry, first.spell, first.target], [0, "living-bomb", 55360, dummy.id]);
  assert.deepEqual(first.above, [{ entry: "hot-streak", cond: 0, value: false }]);
  assert.equal(casterState(mage)!.log[0]!.launched, first.at);
});

test("every cast has its decision, and only casts do while nothing blocks", () => {
  const { world, mage, systems } = rotationLab();
  run(world, 30_000, systems);
  const cast = decisions(world, mage.id).filter((d) => d.spell !== undefined);
  assert.equal(cast.length, casterState(mage)!.log.length);
  assert.ok(decisions(world, mage.id).every((d) => d.spell !== undefined), "a free caster at a dummy never waits");
});

test("waiting is noted once: moving, out of Fire Blast's range, after the instant Living Bomb", () => {
  const { world, mage, systems } = rotationLab();
  mage.move = { kind: "point", to: { x: -50, y: 0 }, speed: 7, id: 1 };
  run(world, 3000, systems);
  const all = decisions(world, mage.id);
  assert.deepEqual(all.map((d) => d.entry), ["living-bomb", null]);
  assert.deepEqual(all[1]!.above.slice(-2), [{ entry: "fireball", refused: "moving" }, { entry: "fire-blast-moving", refused: "range" }]);
});

test("threat above 90 % of the holding tank's: the caster holds (bots.ts's share; mod-playerbots' is 80 %)", () => {
  const { world, mage, dummy, systems } = rotationLab();
  const tank = addUnit(world, { kind: "player", name: "Tank", role: "tank", pos: { x: 28, y: 0 } });
  dummy.target = tank.id;
  dummy.threat[tank.id] = 1000;
  dummy.threat[mage.id] = 950;
  run(world, 2000, systems);
  assert.equal(casterState(mage)!.log.length, 0);
  assert.equal(decisions(world, mage.id)[0]!.hold, "threat");
});

test("the decision events are plain JSON, and a rewind replays them", () => {
  const { world, systems } = rotationLab();
  run(world, 10_000, systems);
  const snap = snapshot(world);
  run(world, 10_000, systems);
  const back = restore(snap);
  run(back, 10_000, systems);
  assert.equal(JSON.stringify(back.events), JSON.stringify(world.events));
  const events = eventsOf(world.events, "decision");
  assert.deepEqual(JSON.parse(JSON.stringify(events)), events);
});
```

Append to `tests/engine-fire-mage-rotation.test.ts`:

```ts
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { casterDecider, setAim } from "../src/engine/casters.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { lab } from "./spell-helpers.ts";

const FIREBALL = 42833, PYROBLAST = 42891, SCORCH = 42859, FIRE_BLAST = 42873, LIVING_BOMB = 55360, EVOCATION = 12051;
function mageAt(opts: { distance?: number; seed?: number } = {}, rotation = ROTATIONS["mage:ranged"]!) {
  const l = lab(casterDecider, opts);
  l.mage.ai.rotation = structuredClone(rotation);
  setAim(l.mage, { target: l.dummy.id });
  return l;
}
const launches = (mage: Parameters<typeof casterState>[0], spell: number) => casterState(mage)!.log.filter((l) => l.spell === spell);

test("Living Bomb only when the target lacks this mage's: never a refresh (two casts at least its duration apart, unless the first missed)", () => {
  const { world, mage, systems } = mageAt();
  run(world, 120_000, systems);
  const bombs = launches(mage, LIVING_BOMB);
  assert.ok(bombs.length >= 5, `${bombs.length} Living Bombs in 120 s`);
  const duration = auraDurations(mage, spellInfo(LIVING_BOMB)).duration;
  for (let i = 1; i < bombs.length; i++) if (!bombs[i - 1]!.miss) assert.ok(bombs[i]!.launched - bombs[i - 1]!.landed >= duration, `bomb ${i} at ${bombs[i]!.launched}`);
});

test("Pyroblast only with Hot Streak: always instant; Fireball the filler", () => {
  const { world, mage, systems } = mageAt();
  run(world, 120_000, systems);
  assert.ok(launches(mage, PYROBLAST).length >= 1, "no Hot Streak in 120 s: pick a seed with one and say so");
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.unit === mage.id && e.spell === PYROBLAST).length, 0, "a Pyroblast with a cast bar");
  assert.ok(launches(mage, FIREBALL).length > launches(mage, LIVING_BOMB).length);
});

test("moving: Fire Blast in its range, never a Fireball", () => {
  const { world, mage, systems } = mageAt({ distance: 15 });
  mage.move = { kind: "point", to: { x: -50, y: 0 }, speed: 7, id: 1 };
  run(world, 5000, systems);
  assert.ok(launches(mage, FIRE_BLAST).length >= 1);
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.unit === mage.id && e.spell === FIREBALL).length, 0);
});

test("below 35 % mana: Living Bomb first, then Evocation", () => {
  const { world, mage, systems } = mageAt();
  mage.power = Math.floor(mage.maxPower! * 0.3);
  run(world, 3000, systems);
  const chosen = eventsOf(world.events, "decision").filter((d) => d.unit === mage.id && d.spell !== undefined).map((d) => d.entry);
  assert.deepEqual(chosen.slice(0, 2), ["living-bomb", "evocation"]);
  assert.ok(eventsOf(world.events, "cast").some((e) => e.unit === mage.id && e.spell === EVOCATION));
});

test("Improved Scorch is off by default; on, Scorch goes up first when its debuff is missing", () => {
  const off = mageAt();
  run(off.world, 120_000, off.systems);
  assert.equal(launches(off.mage, SCORCH).length, 0);
  const raw = JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8")) as { entries: { id: string; off?: true }[] };
  for (const e of raw.entries) if (e.id === "improved-scorch") delete e.off;
  const on = mageAt({}, loadRotation(raw));
  run(on.world, 10_000, on.systems);
  assert.ok(launches(on.mage, SCORCH).length >= 1);
});
```

Merge the imports at the top of the file: `tsc` rejects a second `import` of the same module only if names clash, but keep one import block.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-casters.test.ts tests/engine-fire-mage-rotation.test.ts`
Expected: FAIL, because `casters.ts` does not exist.

- [ ] **Step 3: The event**

In `src/engine/stream.ts`:
- add `import type { Hold, TraceItem } from "./rotation.ts";`;
- add before the `say` member:

```ts
  /**
   * A rotation's decision (casters.ts, rotation.ts decide) at `at` (exact ms; `t` is the step's): the chosen entry with
   * its cast, or none; `hold`: why the bot did not decide; `above`: the first reason of each entry above the chosen one.
   * One per cast; while it waits, one when the reasons change.
   */
  | { t: number; e: "decision"; unit: number; at: number; entry: string | null; spell?: number; target?: number; hold?: Hold; above: TraceItem[] }
```

- [ ] **Step 4: The decider**

Create `src/engine/casters.ts`:

```ts
// The bots that cast through the spell runner (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md
// "In the fight"): a player of the raid whose class and role have a kit (character/specs.ts KITS) and a rotation
// (rotations.ts) is enabled at the scenario's start; S1's is the Fire Mage (mage:ranged). Its decider is the rotation's
// decide() over its view (spells/view.ts). Where it stands and what it attacks stay the director's and bots.ts's (the
// playbook's spots, the kill order): bots.ts writes its aim every step (setAim), the target or why it holds. The human's
// character (unit.ai.controlled) is never enabled; every other bot fights by MODELS.
//
// Not built (S2 on): bots.ts's interrupts and crowd controls stay outside the runner (no GCD, no cost); they end the
// runner's cast under way, as a new cast does (Unit::SetCurrentCastedSpell U l.3911–3912). Facing and line of sight are
// not checked, as in the runner.

import type { Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { enableCaster, type Decider } from "./spells/runner.ts";
import { casterView } from "./spells/view.ts";
import { decide, type Decision, type Hold, type ResolvedRotation } from "./rotation.ts";
import { ROTATIONS } from "./rotations.ts";

/** What a caster bot aims at this step, or why it holds (written by bots.ts). */
export type Aim = { target: number } | { hold: Hold };
export const setAim = (unit: Unit, aim: Aim): void => { unit.ai.aim = aim; };
export const aimOf = (unit: Unit): Aim => (unit.ai.aim as Aim | undefined) ?? { hold: "fight" };

/** Enables every bot whose class and role have a rotation (runner.ts enableCaster checks its kit) and gives it its own copy. */
export function enableCasters(world: World, rotations: Readonly<Record<string, ResolvedRotation>> = ROTATIONS): void {
  for (const unit of inWorld(world)) {
    if (unit.kind !== "player" || unit.ai.controlled || !unit.cls || !unit.role) continue;
    const rotation = rotations[`${unit.cls}:${unit.role}`];
    if (!rotation) continue;
    enableCaster(unit, world.time);
    unit.ai.rotation = structuredClone(rotation);
    setAim(unit, { hold: "fight" });
  }
}

/** bots.ts's threat share for damage dealers (MODELS); mod-playerbots' is 80 % (PB Ai/Base/Strategy/ThreatStrategy.cpp l.32–34). */
const THREAT_SHARE = 0.9;
/** Its threat on the target is above the share of the tank's who holds it. */
function overThreat(world: World, unit: Unit, target: Unit): boolean {
  const holder = target.target === null ? undefined : world.units[target.target];
  if (holder?.role !== "tank" || holder === unit) return false;
  return (target.threat[unit.id] ?? 0) > THREAT_SHARE * (target.threat[holder.id] ?? 0);
}

/** The runner's decider for an enabled bot: its hold, else its rotation's decision over its view; each noted in the stream. */
export const casterDecider: Decider = (world, unit, at) => {
  const rotation = unit.ai.rotation as ResolvedRotation | undefined;
  if (!rotation) return null;
  const aim = aimOf(unit);
  const target = "target" in aim ? world.units[aim.target] : undefined;
  const hold: Hold | undefined = "hold" in aim ? aim.hold : target && overThreat(world, unit, target) ? "threat" : undefined;
  if (hold) { note(world, unit, at, { entry: null, intent: null, above: [] }, hold); return null; }
  const decision = decide(casterView(world, unit, target ? target.id : null, at, rotation.spells), rotation);
  note(world, unit, at, decision);
  return decision.intent;
};

/** One decision event per cast; while it waits, one when the entries' reasons (not their values) change. */
function note(world: World, unit: Unit, at: number, d: Decision, hold?: Hold): void {
  const key = JSON.stringify([d.entry, hold ?? null, d.above.map((a) => [a.entry, "off" in a ? "off" : "refused" in a ? a.refused : a.cond])]);
  if (!d.intent && unit.ai.lastDecision === key) return;
  unit.ai.lastDecision = d.intent ? null : key;
  emit(world, { e: "decision", unit: unit.id, at, entry: d.entry, ...(d.intent ? { spell: d.intent.spell, target: d.intent.target } : {}), ...(hold ? { hold } : {}), above: d.above });
}
```

- [ ] **Step 5: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-casters.test.ts tests/engine-fire-mage-rotation.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`, since no scenario enables a caster yet.
- If a seed gives no Hot Streak, or no Fireball crit, in the window, pick another seed for that test and say so. Never loosen the rule.
- If the "waiting is noted once" trace differs because the code's order differs, follow the code and report it. For example, Hot Streak may come up during the 3 s. If the seed's first Living Bomb misses, it is cast again, rightly; pick a seed where it hits and say so.

- [ ] **Step 6: Stage**

`git add src/engine/stream.ts src/engine/casters.ts tests/engine-casters.test.ts tests/engine-fire-mage-rotation.test.ts`

---

### Task 7: The bots and the scenario (the option off)

`bots.ts` keeps everything it decides for a caster bot: the order's spot, the avoid-AoE reflex, the reactions and the kill order with its pools. In place of the model's damage, it writes the aim. Each step it also does the following, in this order:
1. **The default.** At the top of the loop, the aim is `{ hold: fighting ? "busy" : "fight" }`. Any `continue` before the target leaves the bot holding: a crowd-control cast, a flight from a shade, before the pull.
2. **Charmed.** Unit::SetCharmedBy stops its casts (U l.14297 on: `CastStop`). Cancel the runner's cast under way and hold "charmed". The charmed bot's model output against the raid stays as it is.
3. **Incapacitated** (Marrowgar's Impaled): cancel the cast under way and hold "incapacitated".
4. **The target** of the kill order (or the boss): aim at it if it lives, else hold "target". `inReach` (MODELS' reach) still picks among the pools, as before, and the runner's own range decides the cast.
5. **Interrupt and crowd control.** In `interrupts` and `crowdControl`, a caster bot chosen to cast its interrupt or its crowd control first ends its runner cast under way. Its new cast ends the old one (Unit::SetCurrentCastedSpell U l.3911–3912: "break same type spell if it is not delayed").

The scenario gets two options:
- `casters`: off by default until Task 8;
- `rotations`, for S1d's editor.

The runner's decider is `casterDecider`. With no unit enabled, the reference runs stay identical.

**Files:**
- Modify: `src/engine/bots.ts` (imports; `crowdControl` l.86–92; `interrupts` l.122–130; the loop l.280–298 and l.440–442)
- Modify: `src/engine/scenario.ts` (options, `systemsFor`, `buildScenario`)
- Test: `tests/engine-casters-bosses.test.ts`

- [ ] **Step 1: Read the stops**

Read:
- Unit::SetStunned (U l.14102–14130): `CastStop` at l.14119;
- Unit::SetCharmedBy (U l.14297–14420): `CastStop` at about l.14345;
- Unit::_EnterVehicle (U l.15311 on): `InterruptNonMeleeSpells(false)` at about l.15346;
- Unit::SetCurrentCastedSpell (U l.3900–3945);
- Impaled 69065: its SpellInfoCorrections fix (SIC l.2779 on) and, in the client's Spell.dbc, its aura types.

Expected: Impaled stuns the player or puts it on the spike as a passenger, and either way the cast under way ends. Write the lines that hold into the comments below. If Impaled does neither, report it: the hold stays, because bots.ts treats it as incapacitating, but the cast is then not cancelled.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-casters-bosses.test.ts`:

```ts
// S1c Task 7: the Fire Mage bot in the boss fights: its targets, its stops, the other bots and the human unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { aimOf } from "../src/engine/casters.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const book = (boss: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
const mageOf = (world: World) => world.units.find((u) => u.cls === "mage" && u.role === "ranged")!;

test("every unit a ranged bot can be sent to is one the raid fights (unitDef attackable), in all three modules", () => {
  for (const [boss, playbook] of [["marrowgar", book("marrowgar")], ["deathwhisper", book("deathwhisper")], ["saurfang", book("saurfang")], ["marrowgar", goldenPlaybook()]] as const) {
    const module = bossOf(boss);
    const kinds = new Set(["boss", ...module.targets.map((t) => t.unit), ...(playbook.targets ?? []).map((t) => t.unit)]);
    for (const kind of kinds) assert.equal(module.units[kind]?.attackable, true, `${boss}: ${kind}`);
  }
});

test("without the option nobody casts through the runner", () => {
  const { world } = buildScenario({ playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n" });
  assert.ok(world.units.every((u) => !casterState(u)));
});

test("with casters, the Fire Mage casts through the runner at the kill order's target, the others keep their models", () => {
  const { world, systems } = buildScenario({ playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", casters: true });
  const mage = mageOf(world);
  assert.ok(casterState(mage) && mage.ai.rotation, "the mage is enabled");
  assert.ok(world.units.filter((u) => u.kind === "player" && u !== mage).every((u) => !casterState(u)), "nobody else is");
  run(world, 40_000, systems);
  const mine = eventsOf(world.events, "damage").filter((e) => e.source === mage.id);
  assert.ok(mine.length > 0 && mine.every((e) => e.spell !== 0), "the mage's damage is its spells', never the model's");
  assert.ok(eventsOf(world.events, "damage").some((e) => e.source !== mage.id && world.units[e.source]?.role === "ranged" && e.spell === 0), "the other ranged keep MODELS");
  assert.ok(eventsOf(world.events, "decision").some((e) => e.unit === mage.id && e.spell !== undefined));
  const aim = aimOf(mage);
  if ("target" in aim) assert.ok(world.units[aim.target]!.alive);
});

test("the human's character is never enabled", () => {
  const { world } = buildScenario({ playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n", casters: true, controlled: "ranged" });
  const mage = mageOf(world);
  assert.equal(mage.ai.controlled, true, "the ranged slot's first member is the mage (DEFAULT_RAID)");
  assert.equal(casterState(mage), undefined);
});

/** Runs until the mage has a cast with a cast time under way (at most 60 s). */
function untilCasting(world: World, systems: Parameters<typeof step>[1]) {
  const mage = mageOf(world);
  for (let i = 0; i < 1200; i++) {
    step(world, systems);
    const casting = casterState(mage)!.casting;
    if (casting && !casting.channel) return mage;
  }
  throw new Error("the mage never cast with a cast time in 60 s");
}

test("charmed: the cast under way stops and the caster holds (Unit::SetCharmedBy → CastStop)", () => {
  const { world, systems } = buildScenario({ playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n", casters: true });
  const mage = untilCasting(world, systems);
  const her = world.units.find((u) => u.kind === "boss")!;
  mage.auras.push({ spell: bossOf("deathwhisper").charms[0]!, until: world.time + 10_000, source: her.id });
  step(world, systems);
  assert.equal(casterState(mage)!.casting, null);
  assert.deepEqual(aimOf(mage), { hold: "charmed" });
  const launched = casterState(mage)!.log.length;
  run(world, 2000, systems);
  assert.equal(casterState(mage)!.log.length, launched, "a charmed caster casts nothing");
});

test("impaled: the cast under way stops and the caster holds", () => {
  const { world, systems } = buildScenario({ playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n", casters: true });
  const mage = untilCasting(world, systems);
  const him = world.units.find((u) => u.kind === "boss")!;
  mage.auras.push({ spell: bossOf("marrowgar").incapacitating[0]!, until: world.time + 10_000, source: him.id });
  step(world, systems);
  assert.equal(casterState(mage)!.casting, null);
  assert.deepEqual(aimOf(mage), { hold: "incapacitated" });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-casters-bosses.test.ts`
Expected: FAIL, because the scenario has no `casters` option. The unit test passes already.

- [ ] **Step 4: The bots**

In `src/engine/bots.ts`:

1. Add to the imports:

```ts
import { casterState } from "./spells/state.ts";
import { cancelCast } from "./spells/cast.ts";
import { setAim } from "./casters.ts";
```

2. In `crowdControl`, after `const cc = CROWD_CONTROL[bot.cls ?? ""]!;` add:

```ts
      // Its crowd control ends the runner's cast under way (Unit::SetCurrentCastedSpell U l.3911–3912).
      if (casterState(bot)?.casting) cancelCast(world, bot, world.time);
```

3. In `interrupts`, before `emit(world, { e: "spell", unit: bot.id, spell: kick.spell, target: b.id });` add:

```ts
      // Its interrupt ends the runner's cast under way (Unit::SetCurrentCastedSpell U l.3911–3912).
      if (casterState(bot)?.casting) cancelCast(world, bot, world.time);
```

4. In the loop, after `if (bot.kind !== "player" || !bot.alive || !bot.role) continue;` add:

```ts
    // A caster of the spell runner (casters.ts) holds unless this step finds it a target below.
    const spells = casterState(bot);
    if (spells) setAim(bot, { hold: fighting ? "busy" : "fight" });
```

5. As the first statement inside `if (charmed(module, bot)) {` add:

```ts
      // Unit::SetCharmedBy stops its casts (CastStop, U l.14345): a charmed caster does not decide.
      if (spells) { if (spells.casting) cancelCast(world, bot, world.time); setAim(bot, { hold: "charmed" }); }
```

6. Replace

```ts
    if (bot.ai.controlled) continue;
    if (module.incapacitating.some((spell) => hasAura(bot, spell))) continue;
```

with

```ts
    if (bot.ai.controlled) continue;
    if (module.incapacitating.some((spell) => hasAura(bot, spell))) {
      // Impaled: a stunned player's casts stop (Unit::SetStunned → CastStop U l.14119), a vehicle passenger's too
      // (Unit::_EnterVehicle U l.15346); keep the line(s) Step 1 found.
      if (spells) { if (spells.casting) cancelCast(world, bot, world.time); setAim(bot, { hold: "incapacitated" }); }
      continue;
    }
```

7. Replace

```ts
    const target: Unit = chosen ?? b;
    if (target.alive) faceTo(bot, target);
    if (!target.alive || !inReach(bot, target)) continue;
```

with

```ts
    const target: Unit = chosen ?? b;
    if (target.alive) faceTo(bot, target);
    // A caster of the spell runner casts at it through its rotation (casters.ts casterDecider), in place of its model.
    if (spells) { setAim(bot, target.alive ? { target: target.id } : { hold: "target" }); continue; }
    if (!target.alive || !inReach(bot, target)) continue;
```

8. In the file's head comment, after "fight through output models", add: `(the spell runner's casters, casters.ts, through their rotations)`.

- [ ] **Step 5: The scenario**

In `src/engine/scenario.ts`:

1. Imports: replace `import { spellRunner } from "./spells/runner.ts";` with

```ts
import { spellRunner } from "./spells/runner.ts";
import { casterDecider, enableCasters } from "./casters.ts";
import type { ResolvedRotation } from "./rotation.ts";
```

2. In `ScenarioOptions` add:

```ts
  /**
   * The bots that cast through the spell runner (casters.ts; S1: the Fire Mage). Off until S1c's declared change
   * (docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8), then on unless false; false keeps every bot on its
   * model, as before S1c (the reference runs' check of that change).
   */
  casters?: boolean;
  /** The rotations by KITS key (S1d's editor passes the one being edited); absent: rotations.ts ROTATIONS. */
  rotations?: Readonly<Record<string, ResolvedRotation>>;
```

3. In the `systemsFor` comment, replace "no unit is enabled yet (S1c's bots enable the Fire Mage and give the rotation's decider)" with "its decider is casters.ts casterDecider, for the bots buildScenario enables". In the list, replace `spellRunner(() => null)` with `spellRunner(casterDecider)`.

4. In `buildScenario`, after the `if (options.controlled) { … }` block, add:

```ts
  // The spell runner's casters (casters.ts): after the human's slot is known, which is never enabled.
  if (options.casters === true) enableCasters(world, options.rotations);
```

- [ ] **Step 6: Run the tests, the suite, types, the reference runs**

Run:
- `node --test tests/engine-casters-bosses.test.ts`
- `npm test`
- `npx tsc --noEmit -p .`
- `node tools/golden.ts`

Expected: all pass; `all 36 runs identical`, since the option is off. If the charmed or impaled test cannot reach a cast with a cast time in 60 s, read why from the run's decision events and report. Never shorten the rule.

- [ ] **Step 7: Stage**

`git add src/engine/bots.ts src/engine/scenario.ts tests/engine-casters-bosses.test.ts`

---

### Task 8: The declared change: the Fire Mage casts in every run

Do the steps in this order:
1. Add the tools: `simulate`'s `casters`, `golden.ts --no-casters` and `--first-diff`, `sim.ts --dps`.
2. Measure before.
3. Turn the option on by default.
4. Check that the change is only the mage's.
5. Renew the 36 hashes.
6. Measure after.

The kill times and the mage's DPS go into the report.

**Plausible range.** The plan's estimate, to be checked in Step 8 against the logs:
- **On a target that stands still:** the premade's sheet has 2715 spell power, 26.6 % haste, 27,318 mana and S0's fixed raid buffs, and no external debuffs (no Curse of the Elements, no other spell-crit debuff). Its rotation leaves out Combustion, Mirror Image, the mana gem and trinket use. It should reach about 5,500–7,500 DPS.
- **On these bosses, less:** Marrowgar's Bone Storm and Coldflame make it move, Deathwhisper's adds switch its targets and her Mana Barrier phase is long, and Saurfang's Blood Beasts switch its targets too.
- **Real T10 fire mages in ICC 10** with full raid synergy logged more, roughly 7,000–11,000.

The `MODELS` value is 5000. The owner's Rising Gods logs override all of this once they exist.

**Files:**
- Modify: `src/engine/recording.ts` (`SimulateOptions.casters`)
- Modify: `tools/golden.ts`, `tools/sim.ts`
- Modify: `src/engine/scenario.ts` (the default)
- Modify: `tests/engine-casters-bosses.test.ts` (the "without the option" test)
- Renew: `tests/golden/marrowgar.json`
- Test: `tests/engine-casters-kills.test.ts`

- [ ] **Step 1: `simulate` passes the option**

In `src/engine/recording.ts`:
- add to `SimulateOptions`: `/** The spell runner's casters (scenario.ts ScenarioOptions.casters); false: every bot on its model. */ casters?: boolean;`;
- in `simulate`, change the `buildScenario` call to

```ts
  const { world, systems } = buildScenario({ seed: options.seed, start: options.start, difficulty: options.difficulty, playbook: options.playbook, ...(options.casters === false ? { casters: false } : {}) });
```

- [ ] **Step 2: `golden.ts` checks the change**

In `tools/golden.ts`:
- add the imports `import { buildScenario } from "../src/engine/scenario.ts";` and `import type { StreamEvent } from "../src/engine/stream.ts";`;
- extend the head comment with:
  - `node tools/golden.ts --no-casters`: compares the runs without the spell runner's casters (before S1c's declared change);
  - `node tools/golden.ts --first-diff`: checks that each run with casters differs first in a caster's own event.
- replace `goldenHashes` and the CLI block with:

```ts
/** Every reference run: "difficulty start seed". */
function* goldenRuns(): Generator<{ key: string; difficulty: World["difficulty"]; start: Start; seed: number }> {
  for (const difficulty of DIFFICULTIES) for (const start of STARTS) for (const seed of SEEDS) yield { key: `${difficulty} ${start} ${seed}`, difficulty, start, seed };
}

/** Every reference run's hash (12 hex digits of SHA-1), by "difficulty start seed"; `casters: false` without the spell runner's casters. */
export function goldenHashes(playbook: Playbook, opts: { casters?: boolean } = {}): Record<string, string> {
  const hashes: Record<string, string> = {};
  for (const { key, difficulty, start, seed } of goldenRuns()) {
    const r = simulate({ playbook, start, difficulty, seed, seconds: 150, ...(opts.casters === false ? { casters: false } : {}) });
    hashes[key] = createHash("sha1").update(JSON.stringify(r.events)).update(JSON.stringify(r.frames)).update(JSON.stringify(r.summary)).digest("hex").slice(0, 12);
  }
  return hashes;
}

/**
 * S1c's declared change (docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8): in each run, the first event,
 * decisions left out, where the run with the spell runner's casters differs from the run without them must be a caster's
 * own on one side or the other (the caster is its unit or its source). An earlier difference would be a change of
 * something else. The frames differ from the first one on: the caster's mana (runner.ts enableCaster).
 */
export function firstDifferences(playbook: Playbook): { run: string; ok: boolean; index: number; event: string }[] {
  const out: { run: string; ok: boolean; index: number; event: string }[] = [];
  const strip = (events: readonly StreamEvent[]): string[] => events.filter((e) => e.e !== "decision").map((e) => JSON.stringify(e));
  for (const { key, difficulty, start, seed } of goldenRuns()) {
    const { world } = buildScenario({ playbook, start, difficulty, seed });
    const casters = new Set(world.units.filter((u) => u.ai.rotation !== undefined).map((u) => u.id));
    const before = strip(simulate({ playbook, start, difficulty, seed, seconds: 150, casters: false }).events);
    const after = strip(simulate({ playbook, start, difficulty, seed, seconds: 150 }).events);
    let i = 0;
    while (i < before.length && i < after.length && before[i] === after[i]) i++;
    const ofCaster = (text: string | undefined): boolean => {
      if (text === undefined) return false;
      const e = JSON.parse(text) as { unit?: number; source?: number };
      return (e.unit !== undefined && casters.has(e.unit)) || (e.source !== undefined && casters.has(e.source));
    };
    out.push({ run: key, ok: casters.size > 0 && (ofCaster(after[i]) || ofCaster(before[i])), index: i, event: after[i] ?? before[i] ?? "no difference" });
  }
  return out;
}

if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/golden.ts")) {
  if (process.argv.includes("--first-diff")) {
    const diffs = firstDifferences(goldenPlaybook());
    for (const d of diffs) console.log(`${d.ok ? "ok " : "NOT"} ${d.run}: event ${d.index}: ${d.event.slice(0, 200)}`);
    const bad = diffs.filter((d) => !d.ok).length;
    console.log(bad ? `${bad} runs differ first in something other than a caster` : `all ${diffs.length} runs differ first in a caster's own event`);
    process.exitCode = bad ? 1 : 0;
  } else {
    const noCasters = process.argv.includes("--no-casters");
    const now = goldenHashes(goldenPlaybook(), noCasters ? { casters: false } : {});
    if (process.argv.includes("--write")) {
      if (noCasters) throw new Error("--write stores the runs as they play; --no-casters is a check only");
      writeFileSync(GOLDEN_FILE, `${JSON.stringify({ hashes: now }, null, 2)}\n`);
      console.log(`wrote ${Object.keys(now).length} hashes to ${GOLDEN_FILE}`);
    } else {
      const stored = (JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as { hashes: Record<string, string> }).hashes;
      const changed = Object.keys(stored).filter((run) => now[run] !== stored[run]);
      console.log(changed.length ? `changed: ${changed.join(", ")}` : `all ${Object.keys(stored).length} runs identical`);
      process.exitCode = changed.length ? 1 : 0;
    }
  }
}
```

- [ ] **Step 3: `sim.ts --dps`**

In `tools/sim.ts`:
- add to the head comment: `node tools/sim.ts --dps --playbook server/playbooks/saurfang.json --seconds 600 [--seeds 1,7,42] [--no-casters]`: kill times and damage per second by player and spell, from the pull to the boss's death;
- insert before the final `} else {` (the single-run branch):

```ts
} else if (args.has("dps")) {
  // Kill times and each player's damage per second over the fight (the pull to the boss's death), by spell: S1c's
  // declared change (docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8). Spell 0 is a model's damage.
  for (const seed of (args.get("seeds") ?? "1,7,42").split(",").map(Number)) {
    const r = simulate({ playbook, seed, start, difficulty, seconds, toEnd: true, every: 1000, ...(args.has("no-casters") ? { casters: false } : {}) });
    const first = r.frames[0]!.units;
    const kindOf = new Map(first.map((u) => [u.id, u.kind]));
    const bossId = first.find((u) => u.kind === "boss")!.id;
    const engaged = r.summary.engaged ?? 0;
    const death = eventsOf(r.events, "death").find((e) => e.unit === bossId);
    const end = death?.t ?? r.seconds * 1000;
    const fight = (end - engaged) / 1000;
    const bySpell = new Map<number, Map<number, number>>();
    for (const e of eventsOf(r.events, "damage")) {
      // A player's damage to a creature (a unit spawned later, an add, is no player); charmed players' hits on players are left out.
      if (e.t > end || kindOf.get(e.source) !== "player" || kindOf.get(e.unit) === "player") continue;
      const spells = bySpell.get(e.source) ?? new Map<number, number>();
      bySpell.set(e.source, spells);
      spells.set(e.spell, (spells.get(e.spell) ?? 0) + e.amount);
    }
    console.log(`seed ${seed}: ${death ? `killed ${fight.toFixed(1)} s after the pull` : `not killed (${r.summary.bossHp.toFixed(0)} % left after ${fight.toFixed(0)} s)`}; player deaths ${r.summary.deaths.length}`);
    for (const p of first.filter((u) => u.kind === "player")) {
      const spells = [...(bySpell.get(p.id) ?? new Map<number, number>()).entries()].sort((a, b) => b[1] - a[1]);
      const total = spells.reduce((a, [, amount]) => a + amount, 0);
      console.log(`  ${p.name} (${p.cls ?? "?"}, ${p.slot ?? "-"}): ${(total / fight).toFixed(0)} dps  [${spells.map(([s, a]) => `${s}:${(a / fight).toFixed(0)}`).join(" ")}]`);
    }
  }
```

- [ ] **Step 4: Measure before**

Run, and keep the output for the report:
- `node tools/golden.ts --no-casters`. Expected: `all 36 runs identical`. The stored runs are the ones without casters; anything else means Tasks 1–7 changed a run, so stop and report.
- `node tools/sim.ts --dps --playbook server/playbooks/marrowgar.json --start pull --difficulty 10n --seconds 600 --no-casters`
- the same with `server/playbooks/deathwhisper.json` and `server/playbooks/saurfang.json`.

Expected: each boss is killed in each seed. Note the kill times, the player deaths, and the mage's `dps` (spell 0, the model's 5000 while in reach and below the threat share).

- [ ] **Step 5: Turn it on**

In `src/engine/scenario.ts`:
- replace `if (options.casters === true) enableCasters(world, options.rotations);` with `if (options.casters !== false) enableCasters(world, options.rotations);`;
- change the option's comment to: `On unless false (S1c's declared change); false keeps every bot on its model, as before S1c (the reference runs' check, tools/golden.ts --no-casters).`

In `tests/engine-casters-bosses.test.ts`, change the test "without the option nobody casts through the runner" to "with casters false nobody casts through the runner", and pass `casters: false`.

- [ ] **Step 6: Write the kill test**

Create `tests/engine-casters-kills.test.ts`:

```ts
// S1c Task 8: the bosses still die with the Fire Mage casting its rotation (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1: the boss dies and the Fire Mage cast its rotation`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const mage = r.frames[0]!.units.find((u) => u.cls === "mage")!;
    const cast = eventsOf(r.events, "decision").filter((d) => d.unit === mage.id && d.spell !== undefined);
    assert.ok(cast.length >= 50, `${cast.length} casts`);
    assert.ok(eventsOf(r.events, "damage").every((e) => e.source !== mage.id || e.spell !== 0), "the mage's damage is its spells'");
  });
}
```

- [ ] **Step 7: Check that the change is only the mage's, then renew**

Run:
- `node tools/golden.ts`. Expected: `changed:` names all 36 runs.
- `node tools/golden.ts --first-diff`. Expected: `all 36 runs differ first in a caster's own event`. Any `NOT` line is a change of something else: stop and find its cause.
- `node tools/golden.ts --write`
- `node tools/golden.ts`. Expected: `all 36 runs identical`.

- [ ] **Step 8: Measure after; the logs' range**

Run the three `--dps` commands of Step 4 without `--no-casters`.

For each boss, note in the report:
- kill times before and after, per seed;
- player deaths before and after;
- the mage's DPS and its top spells.

Read the expected range from a public source:
- a Warcraft Logs ICC 10 fire mage ranking or a WotLK Classic guide's numbers;
- note its URL and the date you read it;
- set it beside the plan's estimate above.

A mage DPS outside the plausible range is reported with the spells' split. Never tune the rotation or the runner to reach a number.

- [ ] **Step 9: The suite, types, the timing criterion**

Run:
- `npm test`
- `npx tsc --noEmit -p .`

Expected: every test passes.
- **The timing test.** The test "criterion 2: a 30 s scenario runs in under 0.3 s" (`tests/engine-scenario.test.ts`) now includes the mage. A view costs about 0.2 ms, and is built at each decision and each waiting step. Should it fail, profile first. A cache that changes no result is fine; the criterion stays.
- **Other failing tests.** A test that fails now must fail only through the mage's changed output: a check value, a death, a stage time. For each, read the run and confirm that the cause is the mage (its damage, its threat, its movement unchanged). Then change the expectation to the new value, and name the test, the old and the new value and the cause in the report.
- **Failures with any other cause are bugs.** Fix them at their source.

- [ ] **Step 10: Stage**

`git add src/engine/recording.ts src/engine/scenario.ts tools/golden.ts tools/sim.ts tests/golden/marrowgar.json tests/engine-casters-bosses.test.ts tests/engine-casters-kills.test.ts` and every test file whose expectation Step 9 changed.

---

### Task 9: In the browser, the open points, the night report

**Files:**
- Modify: `src/engine/spells/runner.ts` (the open points above `checkKit`)
- Modify: `docs/NIGHT-REPORT.md`

- [ ] **Step 1: The tactics preview of each boss**

The preview servers `web` and `gateway` must be running (`.claude/launch.json`). For each of `marrowgar`, `deathwhisper` and `saurfang`:
1. Open `http://localhost:5174/tactics.html?locale=deDE&boss=<boss>`.
2. Play the pull to the boss's death.
3. Read the console.

Expected:
- the run plays;
- the boss dies;
- the meter shows the mage (Almaamanar) with its damage;
- the 3D view shows its casts;
- the console shows no new errors. A missing spell visual or name for the mage's spells is an error to fix, not to ignore.

Then switch the page to `enGB` once and check again. Note in the report what was seen.

- [ ] **Step 2: The training page**

Open `http://localhost:5174/training.html?locale=deDE&boss=marrowgar&watch` and let the pull play for 30 s. Expected: the mage casts (the cast bar over it), and the console shows no new errors. If the page cannot be reached, say so in the report; this check is then not verified.

- [ ] **Step 3: The open points**

Above `checkKit` in `src/engine/spells/runner.ts`, append to "Open points the S1b reviews found":
- **Interrupts and crowd controls.** `bots.ts`'s stay outside the runner: no GCD and no cost. They end the runner's cast under way (U l.3911–3912); Counterspell itself has no GCD.
- **Threat share.** A caster bot holds at 90 % of the holding tank's threat, `bots.ts`'s share; mod-playerbots' is 80 % (PB `Ai/Base/Strategy/ThreatStrategy.cpp` l.32–34).
- **Decision timing.** The decider is asked only at the GCD's or a cast's end. While it waits it is asked every step, at the step's time; a player reacts to a change at once.
- **Moving.** Moving cancels a cast from the step's start (as built); a bot whose order moves it often loses those casts. An Evocation cancelled by moving keeps its 4-minute cooldown.
- **Pending debuffs.** A debuff on its way counts only its own spell's aura. A triggered debuff (Improved Scorch from Scorch, Ignite from a crit) counts once it is queued or held: it depends on rolls a player sees only on landing.

- [ ] **Step 4: Night report and stage**

Append "Spell runner S1c: rotations and the Fire Mage bot" to `docs/NIGHT-REPORT.md`. It names:
- `canCast` and its order;
- the view and what it hides;
- the format and its checks;
- `decide` and the trace;
- the `decision` event and when it is emitted;
- the rotation and its source, and the two additions with their reasons;
- the bot's wiring: aim, holds, threat share, the stops with their AzerothCore lines;
- the declared change: the `--first-diff` result, the renewal, kill times before and after, the mage's DPS against 5000 and against the range from Step 8 of Task 8, with its source;
- the browser checks;
- what was not verified: the interrupt's and the crowd control's cancel have no test of their own, and the training page if it was not reached;
- the open points for the owner (below).

`git add src/engine/spells/runner.ts docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing)

- **Spec and brief coverage:**
  1. pure `canCast` from `startCast` (GCD, cooldown, power, range, moving with a cast time, target), used by the runner and by `decide` through the view → Task 1;
  2. the view (own buffs with remaining time and stacks, the target's debuffs from this caster, cooldowns, GCD, mana, moving, the cast under way, missiles and the queue without rolls, a debuff on its way counted as applied) → Task 2;
  3. the format with the closed condition list, names resolved against the kit, castability implicit, validation and `checkCastable` at load → Task 3;
  4. `decide` pure, with the trace (`off`, `not castable: <reason>`, the first failing condition and its value) → Task 4;
  5. the `decision` event at each decision point, accepted by recording and replay → Task 6 (the JSON and rewind test); criteria 1 and 3 of `engine-scenario.test.ts` cover it in the scenario from Task 8 on;
  6. the Fire Mage's rotation with its source, the guide's four points and the two additions with their notes → Task 5;
  7. the bot: enabled at the scenario's start, the director's target and place, moving cancels as built, other bots on `MODELS`, the human unchanged, every target kind attackable in the three modules → Tasks 6 and 7;
  8. the declared change: the check that it is only the mage's, the renewal, the kill times before and after, the DPS against 5000 and a plausible range → Task 8;
  9. the browser → Task 9.
- **Where the plan follows the code over the spec:**
  - `Rotation.spec` is the KITS key ("mage:ranged"): `SpecDef.spec` repeats across classes.
  - `Entry.notes` (Words) and `Rotation.source` are added; the spec's `Entry` has neither, and the brief asks for the source and the notes.
  - A debuff condition reads this caster's own debuffs; `mine` is accepted as `true` and implied.
  - Times are in seconds and percentages in percent, as the playbooks' `lead` and `within` are.
  - The spec's starting rotation (Hot Streak, Living Bomb, Improved Scorch, Fireball) is replaced by the brief's: the guide's four points, Improved Scorch off, Evocation added.
- **Choices to put to the owner, one at a time (with the recommendation):**
  1. The Evocation threshold of 35 % (recommended: keep 35).
  2. Improved Scorch off (recommended: off while another class's spell-crit debuff is not modelled; on when the raid lacks one).
  3. The threat share of 90 %, the bots' current one, against mod-playerbots' 80 % (recommended: 80 for all damage bots together in a later step, as its own declared change).
  4. The trace's order, conditions before castability (recommended: keep, as the Rotation tab reads it).
- **Risks:**
  - **The mage dying mid-cast:** `combat.ts kill` cancels it (S1b).
  - **Moving often:** Bone Storm and Coldflame at Marrowgar cancel casts; the instants (Living Bomb, Hot Streak's Pyroblast, Fire Blast within 26 yd) still go. The trace shows "not castable: moving".
  - **Targets switching:** a cast under way keeps its target, as a player's does; the next decision takes the new aim.
  - **Adds without a unit definition throw:** every kind of the three modules' kill orders, and the bosses, is checked attackable (Task 7's first test). A unit's kind changing mid-flight (Deathwhisper's fallen cultists) is hit: AzerothCore evades a delayed spell only on UNIT_FLAG_NON_ATTACKABLE (S l.3146–3155), and Dark Martyrdom's feign death sets UNIT_FLAG_NOT_SELECTABLE (boss_lady_deathwhisper.cpp l.760–766). Its debuffs go in mode default (spell_gen_clear_debuffs, spell_generic.cpp l.1484–1503), so Living Bomb does not explode, as the module already removes them.
  - **The timing criterion with the mage:** Task 8 Step 9.
  - **Tests that read the fight's numbers:** they change with the mage's output; Task 8 Step 9 names each.
- **Types used across tasks:**
  - `Intent`, `CastRefusal`, `CastPlan`, `planCast`, `canCast` (Task 1);
  - `auraDurations`, `CasterView`, `HeldView`, `casterView` (Task 2);
  - `Cond`, `Entry`, `Rotation`, `RotationSource`, `Check`, `CondKind`, `ResolvedEntry`, `ResolvedRotation`, `RotationTables`, `loadRotation` (Task 3);
  - `TraceItem`, `Decision`, `Hold`, `decide`, `evaluate` (Task 4);
  - `ROTATIONS` (Task 5);
  - `Aim`, `setAim`, `aimOf`, `enableCasters`, `casterDecider` (Task 6);
  - `ScenarioOptions.casters` and `.rotations` (Task 7);
  - `SimulateOptions.casters`, `firstDifferences` (Task 8).
- **Open readings marked as steps:**
  - CheckCast's order (Task 1 Step 1);
  - the guide (Task 5 Step 1);
  - how a JSON file under `server/` is imported (Task 5 Step 5);
  - the stops on stun, charm, vehicle and a new cast, and Impaled's aura types (Task 7 Step 1);
  - the logs' DPS range (Task 8 Step 8).
- **Length:** about 2,100 lines; one plan. A split, if wanted: Tasks 1–6 (pure, nothing enabled), and Tasks 7–9 (wiring and the declared change).
