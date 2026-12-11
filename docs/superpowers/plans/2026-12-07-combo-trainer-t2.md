# Combo trainer T2 (the review) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After an attempt the human sees a review: how often he pressed the advised button (graded against the advice at his own cast's ms), his idle GCD time, his procs and kept-up auras, and his output against the bot playing his slot on the same seed.

**Architecture:** The spell runner gains an optional advise callback (`spellRunner(decide, offGcd, advise?)`), injected by scenario.ts as the deciders are. It wraps `begin` for a client's request only (direct or from the spell queue): the advice (advice.ts `clientCastAdvice`, the bots' decision at that exact ms) is asked before the cast begins, and on success a `clientCast` event carries it into the stream. A new pure module, src/engine/review.ts, reads the stream only (`clientCast`, `advice`, `aura`, `damage`, `heal`, `spell`, `death`, `combat`, `castFailed`) and the rotation's data. The bot baseline (src/engine/baseline.ts) is the same scenario without `controlled`, run headless to the attempt's end; the training page runs it in a Web Worker. A words module (src/training/reviewWords.ts) turns review and baseline into text cells in enGB and deDE; Review.ts draws them over the paused world, with "End attempt", "Again, same seed", "New seed" and the client's Close. tools/review.ts is the headless twin.

**Tech Stack:** TypeScript (Node ≥ 22.18 runs .ts directly), node:test, Vite (the training page and its module Web Worker), the engine under src/engine.

**Spec:** docs/superpowers/specs/2026-12-07-combo-trainer-design.md ("The review", stage T2; approved by Fable 7 Dec 2026). T1's plan (docs/superpowers/plans/2026-12-07-combo-trainer-t1.md) and docs/GAPS.md "Combo trainer (T1)" ("For T2: the review grades agreement against the advice at the human's own cast moment; the output comparison against the bot stays per attempt").

**Rules for whoever runs this plan (AGENTS.md):** never read or print `.env`; never edit `server/playbooks/` or `server/rotations/`; no commits or pushes by the implementer: each task ends by handing the diff to the controller, who commits. Comments and docs in English. A task is done only after its tests pass and, where named, the browser check; say what was not verified. Game text from game data (Spell.dbc names, GlobalStrings); our labels in enGB and deDE, never a fallback. Golden (`node tools/golden.ts`) must print "all 36 runs identical" after every task; never run it with `--write`. If an existing test fails only because it now sees `clientCast` events of a human run, report it with its name to the controller; do not edit it silently.

---

## Open questions for Fable

The spec leaves these choices open. The plan is written on each recommendation; the controller puts them to Fable (memory: questions to Fable) before Task 3 starts, and a different answer changes only the named task.

1. **Kept-up rule (b) and "self".** The spec counts "a `self` or `mainTank` entry's cast [that] applies an aura whose duration covers its cooldown" and expects Holy Shield, but Holy Shield's entry names no target (it is an `aim` entry; its auras land on the caster, Spell.dbc implicit target 1, TARGET_UNIT_CASTER). Nature's Swiftness and Inner Focus have duration −1 (until used). **Recommendation:** an `aim` entry whose every APPLY_AURA effect has implicit target TARGET_UNIT_CASTER counts as a self entry; "covers" needs a positive duration ≥ max(RecoveryTime, CategoryRecoveryTime). This yields exactly the spec's four pinned lists (checked against Spell.dbc on 7 Dec 2026: DK Frost Fever 55095 and Blood Plague 55078 at the aim; paladin Holy Shield 48952 and Sacred Shield 53601 on himself; druid Rejuvenation 48441, Lifebloom 48451, Regrowth 48443 on the main tank; priest Power Word: Shield 48066 on the main tank and Inner Fire 48168 on himself). Prayer of Mending falls out by its data (no APPLY_AURA effect: 142 and 64), so no exclusion by name is needed; the test pins its absence. (Task 4.)
2. **The client's own refusals are not in the stream.** clientInput.ts's refusals (inputs.ts `applyInputs` returns their GlobalStrings keys for the error line) never reach the engine; only the server's come as `castFailed`. **Recommendation:** the page and tools/review.ts count the client's keys beside the stream from the countdown's end on and pass them to the panel; the server's come from `castFailed`. They enter the stream with the human-requests stage after T3 (spec Gaps), which designs all of the client's input events together. (Tasks 3, 8, 9.)
3. **Holders and time bases of the measures.** **Recommendation:** an `aim` aura is measured on the fight's boss (the first unit spawned with kind `boss`), a `mainTank` aura on `run.mainTank` at the attempt's end (the bot run: at its end), a `self` aura on him; uptime and output are per ms of combat inside the span (the world's `combat` on/off events), not cut at his death; idle time is per ms of combat while he is alive; damage done counts targets spawned as neither `player` nor `pet`; casts per minute are his kit's (specs.ts KITS) `spell` events. (Tasks 3–5.)
4. **The advice a cast is graded against.** **Recommendation:** the advice's `now` at the cast's ms (free: the bots' full ask; under the GCD: their off-GCD ask), never `next`; a cast under a hold counts as not agreed and the confusion list names the hold; the denominator is his casts of any spell an entry names (off entries too, named "off in the rotation"); casts before the attempt's start are out. (Tasks 1, 3.)
5. **`fit` and the exact match for healers.** **Recommendation:** only for a unit of role `healer`: `fit` = he cast the advised spell and the advised entry's conditions also hold over the view of his actual target (a `self` entry: over himself; a pool or group count as the decision core builds it); another spell is never fit. Exact = the advised spell at the advised target (a `self` entry: the spell alone, since castable.ts ignores a self spell's target). (Tasks 1, 3.)
6. **The attempt and the panel.** **Recommendation:** an attempt runs from the countdown's end (or an earlier first `combat` on: a lab pulled during the countdown) until the fight is over, he dies, or he presses "End attempt". The button shows for every human run with an advisor (boss runs too: T2's Marrowgar druid check needs it), disabled during the countdown. "Close" (GlobalStrings `CLOSE`) hides the panel over the still paused world, no resume; "Again, same seed" and "New seed" reload the page with `&seed=`. (Task 9.)
7. **tools/review.ts's scripted human.** **Recommendation:** each step after the countdown he presses the advised `now` spell through `applyInputs`, first selecting a friendly target by a raid-frame click (a `self` entry needs none); he walks to his plan's spot (movement.ts `movePoint` at his run speed) when he is outside its leash and not casting, and presses nothing while a walk runs; he stops at the fight's end or his death. Without the walk a healer left standing on Marrowgar falls out of range and the comparison measures standing, not the rotation. The thresholds (agreement ≥ 95 %, output within 10 %) are [I] and are reported, never tuned; `--follow` exits 1 on a miss. (Task 7.)

**Fable's answers [Fable, 7 Dec 2026].**
1. Accepted as recommended [Fable, 7 Dec 2026]. The test that pins the four lists stays (Task 4).
2. Accepted as recommended [Fable, 7 Dec 2026]. The review's Gaps entry says that the client-refusal figure cannot be recomputed from the stream until the human-requests stage.
3. Accepted, with two additions [Fable, 7 Dec 2026]:
   (a) If he dies, the review says so plainly, with the time of death, next to every figure his death shortens: uptime, output and idle time (review.ts `Review.died`, reviewWords.ts).
   (b) Main-tank auras: measured on the main tank of each moment if the stream shows main-tank changes. Checked 7 Dec 2026: it does not (stream.ts has no main-tank event; `run.mainTank` is written by bots.ts l.139, l.606, l.617 without one). So the plan's rule stays (the main tank at the attempt's end), and the tank-swap case (Saurfang) is recorded in Gaps by name.
4. Accepted as recommended [Fable, 7 Dec 2026].
5. Accepted as recommended [Fable, 7 Dec 2026].
6. Accepted as recommended [Fable, 7 Dec 2026].
7. Accepted [Fable, 7 Dec 2026]. The 95 % agreement and 10 % output thresholds are [I] here, in tools/review.ts and in the GAPS entry: a check of the tool, not a grade of the human. `--follow` exits 1 on a miss. The numbers are never tuned; a miss is reported as a finding.

Two further instructions with the answers [Fable, 7 Dec 2026]: Task 2's purity test also compares the serialised world with and without the advise callback, as T1's did; Task 6's worker loads the same generated data as the page, and an unset or unknown locale is an error in the worker too, never a fallback (with a test).

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/stream.ts` | modify | `AdvisedCast`, the `clientCast` event |
| `src/engine/casters.ts` | modify | `entryFits`: an entry's conditions at another target (the core's view) |
| `src/engine/advice.ts` | modify | `clientCastAdvice`: the advice at a client cast's ms, `fit` |
| `src/engine/spells/runner.ts` | modify | `Advise`; `spellRunner`'s third argument; `clientCast` around a client's `begin` |
| `src/engine/scenario.ts` | modify | `systemsFor(module, { coach })`: the advise and the coach on by default |
| `src/engine/review.ts` | create | spans, agreement, refusals, idle, procs, kept-up auras, output, `reviewOf` (pure over events) |
| `src/engine/baseline.ts` | create | `botBaseline`: the human's slot as a bot on the same seed, its output and kept-up auras |
| `src/training/baselineWorker.ts` | create | the Web Worker around `botBaseline` |
| `tools/review.ts` | create | the headless twin: scripted human, review, baseline, thresholds |
| `src/training/reviewWords.ts` | create | the review as text cells, enGB and deDE (pure) |
| `src/training/actionBar.ts` | modify | `hudSpells` adds the spec's kit spells (the casts per minute) |
| `src/training/Review.ts` | create | the panel and the "End attempt" button |
| `src/training/main.ts` | modify | the attempt: refusal tally, end, review, worker, reloads |
| `tests/engine-review-cast.test.ts` | create | `entryFits`, `clientCastAdvice`, `clientCast` direct and queued, purity |
| `tests/engine-review.test.ts` | create | review.ts over built streams and over a scripted run |
| `tests/engine-baseline.test.ts` | create | the bot baseline |
| `tests/training-review-words.test.ts` | create | the panel's words in both locales; hudSpells coverage |
| `docs/BROWSER-TEXT.md`, `docs/GAPS.md` | modify | the new labels; T2's open points |

---

### Task 0: Re-check the cited code

Every line this plan cites was read on 7 Dec 2026 at HEAD 2e4e065 (T1 committed).

**Files:** read only.

- [x] **Step 1: Confirm the base**

Run: `git log --oneline -3`
Expected: `2e4e065 Combo trainer T1: the next-button hint ...` at or below HEAD. If later commits touched runner.ts, spellQueue.ts, scenario.ts, stream.ts or main.ts, note them for Step 2.

- [x] **Step 2: Re-read each cited place and note any shift**

Run:
```bash
grep -n "export function spellRunner\|const begin = (intent: Intent, at: number): boolean\|handleCastRequest(world, unit, state, r.intent, r.at, begin)\|processSpellQueue(world, unit, state, at, begin)\|import { executableAt, handleAttack" src/engine/spells/runner.ts
grep -n "export type Begin\|export function handleCastRequest\|export function processSpellQueue\|export function serverCastRequest" src/engine/spells/spellQueue.ts
grep -n "export const systemsFor\|import { enableAdvisor } from\|enableAdvisor(world, unit, options.rotations)" src/engine/scenario.ts
grep -n "export interface AdviceCast\|e: \"advice\"; unit: number" src/engine/stream.ts
grep -n "export function rotationDecision\|^function decideFor\|import { decide, withJudgement" src/engine/casters.ts
grep -n "export function adviceFor\|export interface Advice \|^import" src/engine/advice.ts
grep -n "export function hudSpells\|^import" src/training/actionBar.ts
grep -n "const hud = new Hud\|driver.beforeStep = \|for (const key of applyInputs\|driver.advance(elapsed, now)\|if (mover && me?.alive)\|Object.assign(window, { training\|^import { inWorld }\|^import { barOf, hudSpells }" src/training/main.ts
grep -rn "systemsFor(" src tools tests --include=*.ts
```
Expected: each grep finds its line (runner.ts about l.84, l.895, l.1073, l.1086, l.1096; spellQueue.ts l.77, l.103, l.118, l.128; scenario.ts l.19, l.95, l.157; stream.ts l.10, l.102; casters.ts l.24, l.98, l.152; advice.ts l.68–70; actionBar.ts l.14, l.157; main.ts l.6, l.27, l.216, l.243, l.262, l.301, l.307, l.336). `systemsFor(` is called only in scenario.ts. Write the current line numbers into the hand-off note. Two facts must still hold; check them by reading:
1. In runner.ts, a client's request goes through `handleCastRequest(..., begin)` and the queue's front through `processSpellQueue(..., begin)`, both with the same per-unit `begin` (Task 2 wraps that `begin`).
2. In spellQueue.ts, `prepare` calls `begin` only after `planCast` passed (so a wrapped `begin` is reached only by a cast that may begin).

- [x] **Step 3: Baseline**

Run: `npm run typecheck` then `node tools/golden.ts` then `npm test`
Expected: typecheck clean; golden "all 36 runs identical"; tests pass. Record failures that already exist, if any: they are not this stage's.

- [x] **Step 4: Hand to the controller** (no code changed; the note with line numbers only).

---

### Task 1: The advice at a client's cast, and `fit`

Pure functions first: the runner's callback (Task 2) only calls them.

**Files:**
- Modify: `src/engine/stream.ts` (above `export type StreamEvent`, beside `AdviceCast`)
- Modify: `src/engine/casters.ts` (below `rotationDecision`, about l.150; the import from `./rotation.ts`, l.24)
- Modify: `src/engine/advice.ts` (imports; append the new function)
- Test: `tests/engine-review-cast.test.ts` (create)

- [x] **Step 1: Write the failing tests**

Create `tests/engine-review-cast.test.ts`:
```ts
// Combo trainer T2 (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md): the advice at a client's cast (advice.ts clientCastAdvice),
// a healer's `fit` (casters.ts entryFits), the runner's `clientCast` event, and that none of it changes the run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import { entryFits } from "../src/engine/casters.ts";
import { adviceFor, advisorOf, clientCastAdvice } from "../src/engine/advice.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, REJUVENATION = 48441, NOURISH = 50464;

/** The human on the dummy as Valdris (mt), the dummy selected (main.ts `me.target = 0`), past the 10 s countdown. */
function dkOnTheDummy() {
  const { world, systems } = buildScenario({ seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const dummy = world.units.find((u) => u.kind === "boss")!;
  me.target = dummy.id;
  run(world, 10000, systems);
  return { world, systems, me, dummy };
}

/** The human on Marrowgar 10N as Khaonan (healers, druid). */
function druidOnMarrowgar() {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  return { world, systems, me };
}

test("clientCastAdvice: the advice's now at that ms; no fit for a tank", () => {
  const { world, me, dummy } = dkOnTheDummy();
  const advice = adviceFor(world, me, world.time);
  assert.equal(advice.now?.entry, "icy-touch");
  assert.deepEqual(clientCastAdvice(world, me, { spell: ICY_TOUCH, target: dummy.id }, world.time), { advised: { entry: "icy-touch", spell: ICY_TOUCH, target: dummy.id } });
  assert.deepEqual(clientCastAdvice(world, me, { spell: PLAGUE_STRIKE, target: dummy.id }, world.time), { advised: { entry: "icy-touch", spell: ICY_TOUCH, target: dummy.id } }, "the advice does not depend on what he casts");
});

test("clientCastAdvice: a hold is the advice; a unit without an advisor has none", () => {
  const ot = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "ot" });
  const paladin = inWorld(ot.world).find((u) => u.ai.controlled)!;
  paladin.target = ot.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(clientCastAdvice(ot.world, paladin, { spell: 48952, target: paladin.target }, ot.world.time), { advised: { entry: null, hold: "pull" } });
  const bot = inWorld(ot.world).find((u) => u.name === "Valdris")!;
  assert.equal(clientCastAdvice(ot.world, bot, { spell: ICY_TOUCH, target: paladin.target }, ot.world.time), null);
});

test("entryFits: an entry's conditions over another target's view (the druid's Rejuvenation on the main tank)", () => {
  const { world, systems, me } = druidOnMarrowgar();
  run(world, 10000, systems);
  const rotation = advisorOf(me)!.rotation;
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", valdris.id, world.time), true, "no Rejuvenation of his on Valdris");
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  run(world, 100, systems);
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", valdris.id, world.time), false, "his Rejuvenation is on Valdris now");
  assert.equal(entryFits(world, me, rotation, "rejuvenation-main-tank", durgur.id, world.time), true, "Durgur has none of his");
  assert.throws(() => entryFits(world, me, rotation, "no-such-entry", durgur.id, world.time), /no entry "no-such-entry"/);
});

test("clientCastAdvice for a healer: fit for the advised spell, never for another", () => {
  const { world, systems, me } = druidOnMarrowgar();
  run(world, 10000, systems);
  let advice = adviceFor(world, me, world.time);
  while (!advice.now?.intent && world.time < 40000) { run(world, 50, systems); advice = adviceFor(world, me, world.time); }
  const d = advice.now!;
  assert.ok(d.intent && d.entry, "a heal is advised in the fight");
  const same = clientCastAdvice(world, me, d.intent, world.time)!;
  assert.deepEqual(same.advised, { entry: d.entry, spell: d.intent.spell, target: d.intent.target });
  assert.equal(same.fit, true, "the advised spell at the advised target");
  const other = { spell: d.intent.spell === REJUVENATION ? NOURISH : REJUVENATION, target: d.intent.target };
  assert.equal(clientCastAdvice(world, me, other, world.time)!.fit, false);
});
```

- [x] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-review-cast.test.ts`
Expected: FAIL: `entryFits` and `clientCastAdvice` are not exported.

- [x] **Step 3: The type in stream.ts**

In `src/engine/stream.ts`, below `AdviceCast`:
```ts
/**
 * What the combo trainer advised at a client cast's exact ms (T2, advice.ts clientCastAdvice): the entry and its cast, or none (`entry`
 * null) and, for a hold, why.
 */
export interface AdvisedCast { entry: string | null; spell?: number; target?: number; hold?: Hold }
```

- [x] **Step 4: `entryFits` in casters.ts**

In `src/engine/casters.ts`, add `evaluate` to the import from `./rotation.ts`:
```ts
import { decide, evaluate, withJudgement, type Decision, type EntryTarget, type Hold, type ResolvedEntry, type ResolvedRotation, type ViewOf } from "./rotation.ts";
```
Below `rotationDecision` (before `function decideFor`):
```ts
/**
 * Whether the entry's conditions hold over the view of `target` at `at` (combo trainer T2, the review's `fit` for a healer [ours; Fable,
 * 7 Dec 2026, Q3]): the view rotationDecision builds for an entry (the pool's health for a pool count, the target's subgroup for a group
 * count), at another target; a self entry reads the caster. Pure, as rotationDecision.
 */
export function entryFits(world: World, unit: Unit, rotation: ResolvedRotation, entryId: string, target: number, at: number): boolean {
  const entry = rotation.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error(`entryFits: the rotation "${rotation.spec}" has no entry "${entryId}"`);
  const of = entry.target === "self" ? unit.id : target;
  const view = casterView(world, unit, of, at, [], { lazy: true });
  if (entry.when.some((c) => c.kind === "membersBelow" && !c.group)) view.poolHp = poolHealth(world, unit);
  if (entry.when.some((c) => c.kind === "membersBelow" && c.group)) view.groupHp = groupHealth(world, unit, world.units[of] ?? null);
  return readingAuras(unit, () => entry.when.every((c) => evaluate(view, c).holds));
}
```

- [x] **Step 5: `clientCastAdvice` in advice.ts**

In `src/engine/advice.ts`, change the casters import and add two type imports:
```ts
import { entryFits, playbookJudgement, rotationDecision, type Aim } from "./casters.ts";
import type { Intent } from "./spells/castable.ts";
import type { AdvisedCast } from "./stream.ts";
```
Append:
```ts
/** The advice that goes into the stream with a client's cast (runner.ts spellRunner's advise, T2). */
export interface CastAdvice { advised: AdvisedCast; fit?: boolean }

/**
 * The advice at a client cast's exact ms, asked before the cast begins (combo trainer T2, spec "The review" 1): the bots' decision there,
 * the advice's `now` (free: their full ask; under the GCD: their off-GCD ask), never `next` [open question 4]; or its hold. A healer's cast
 * also gets `fit` [ours; Fable, 7 Dec 2026, Q3; open question 5]: he cast the advised spell and its entry's conditions also hold over the
 * view of his target. Null for a unit without an advisor. Pure.
 */
export function clientCastAdvice(world: World, unit: Unit, intent: Intent, at: number): CastAdvice | null {
  const advisor = advisorOf(unit);
  if (!advisor) return null;
  const advice = adviceFor(world, unit, at, advisor.rotation);
  const now = advice.now;
  const advised: AdvisedCast = advice.hold ? { entry: null, hold: advice.hold }
    : now?.entry && now.intent ? { entry: now.entry, spell: now.intent.spell, target: now.intent.target } : { entry: null };
  if (unit.role !== "healer") return { advised };
  const fit = advised.entry !== null && advised.spell === intent.spell && entryFits(world, unit, advisor.rotation, advised.entry, intent.target, at);
  return { advised, fit };
}
```

- [x] **Step 6: Run the tests, typecheck, golden**

Run: `node --test tests/engine-review-cast.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; clean; "all 36 runs identical" (nothing calls the new functions in a run yet). If "a heal is advised in the fight" fails, print `advice` at 40 s and report; do not change the rotation.

- [x] **Step 7: Hand to the controller** (message: `Combo trainer T2 Task 1: the advice at a client's cast, fit`).

---

### Task 2: The runner's advise callback and the `clientCast` event

**Files:**
- Modify: `src/engine/stream.ts` (the union's last member, about l.102)
- Modify: `src/engine/spells/runner.ts` (the spellQueue import about l.84; `spellRunner` about l.895; `begin` about l.1073–1078; the two calls about l.1086 and l.1096)
- Modify: `src/engine/scenario.ts` (imports about l.19; `systemsFor` about l.86–96)
- Test: `tests/engine-review-cast.test.ts`

- [x] **Step 1: Write the failing tests**

Append to `tests/engine-review-cast.test.ts`; merge into the existing imports: `step` into the world import (`import { inWorld, run, step } from "../src/engine/world.ts";`), `systemsFor` into the scenario import, and add:
```ts
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { serverCastRequest } from "../src/engine/spells/spellQueue.ts";
import { coach } from "../src/engine/coach.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { World } from "../src/engine/types.ts";
```
Tests:
```ts
test("clientCast: a direct request carries the advice at its ms, before it began", () => {
  const { world, systems, me, dummy } = dkOnTheDummy();
  const expected = adviceFor(world, me, world.time).now!;
  const pressAt = world.time;
  assert.equal(clientPress(world, me, { spell: ICY_TOUCH, target: dummy.id }, pressAt).sent, true);
  run(world, 50, systems);
  const [cast, ...more] = eventsOf(world.events, "clientCast");
  assert.equal(more.length, 0);
  assert.deepEqual({ ...cast!, t: 0 }, { t: 0, e: "clientCast", unit: me.id, at: pressAt, spell: ICY_TOUCH, target: dummy.id, advised: { entry: expected.entry, spell: expected.intent!.spell, target: expected.intent!.target } });
});

test("clientCast: a queued request carries the advice at the ms it leaves the queue (the GCD's end)", () => {
  const { world, systems, me, dummy } = dkOnTheDummy();
  assert.equal(clientPress(world, me, { spell: ICY_TOUCH, target: dummy.id }, world.time).sent, true);
  run(world, 50, systems);
  const gcdEnd = casterState(me)!.gcd[spellInfo(PLAGUE_STRIKE).cast.gcdCategory]!;
  while (gcdEnd - world.time > 400) run(world, 50, systems);
  // The server's handler directly (spellQueue.ts): the client refuses a press during its own GCD, so only this path queues.
  serverCastRequest(world, me, { spell: PLAGUE_STRIKE, target: dummy.id }, world.time);
  run(world, 500, systems);
  const casts = eventsOf(world.events, "clientCast");
  assert.equal(casts.length, 2);
  assert.equal(casts[1]!.spell, PLAGUE_STRIKE);
  assert.equal(casts[1]!.at, gcdEnd, "the queue's front executes at the GCD's exact end");
  assert.deepEqual(casts[1]!.advised, { entry: "plague-strike", spell: PLAGUE_STRIKE, target: dummy.id });
});

test("clientCast: never for a bot's cast; a healer's carries fit", () => {
  const bots = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar });
  run(bots.world, 20000, bots.systems);
  assert.equal(eventsOf(bots.world.events, "clientCast").length, 0, "a bots-only run has none");
  const { world, systems, me } = druidOnMarrowgar();
  run(world, 14000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  run(world, 5000, systems);
  const casts = eventsOf(world.events, "clientCast");
  assert.ok(casts.length === 1 && casts[0]!.unit === me.id && casts[0]!.target === valdris.id);
  assert.equal(typeof casts[0]!.fit, "boolean");
});

/** 70 s of Marrowgar 10N as `slot`/`cls`, the same presses in every run (T1's purity script); `coached` false: no coach, no advise. */
function scripted(slot: string, cls: string | undefined, coached: boolean): World {
  const { world, systems } = buildScenario({ seed: 3, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const used = coached ? systems : systemsFor(bossOf("marrowgar"), { coach: false });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  const bar = barOf(`${me.cls}:${me.role}`);
  for (let k = 0; world.time < 70000; k++) {
    if (world.time >= 10000 && k % 32 === 0) {
      me.target = boss.id;
      applyInputs(world, me, bar, [{ kind: "action", n: ((k / 32) % 8) + 1 }], bossOf("marrowgar").charms);
    }
    step(world, used);
  }
  return world;
}

/** The world as JSON without its events and the advisor's own keys [Fable, 7 Dec 2026, correction 2]. */
const serialised = (world: World): string =>
  JSON.stringify({ ...world, events: undefined }, (key, value) => (key === "advice" || key === "adviceKey" || key === "advisor" ? undefined : value));

test("systemsFor without the coach: no coach system", () => {
  assert.ok(!systemsFor(bossOf("marrowgar"), { coach: false }).includes(coach));
  assert.ok(systemsFor(bossOf("marrowgar")).includes(coach));
});

for (const [slot, cls] of [["mt", undefined], ["ot", undefined], ["healers", "druid"], ["healers", "priest"]] as const) {
  test(`the advise changes nothing in the run (${slot}${cls ? ` ${cls}` : ""}): events, random states, the serialised world`, () => {
    const a = scripted(slot, cls, true), b = scripted(slot, cls, false);
    assert.ok(eventsOf(a.events, "clientCast").length > 0, "his casts were advised");
    assert.equal(eventsOf(b.events, "clientCast").length, 0);
    assert.deepEqual(a.events.filter((e) => e.e !== "advice" && e.e !== "clientCast"), b.events);
    assert.deepEqual([a.rng.s, ...a.units.map((u) => u.rng?.s ?? null)], [b.rng.s, ...b.units.map((u) => u.rng?.s ?? null)]);
    assert.equal(serialised(a), serialised(b));
  });
}
```
If `rng` is named otherwise on world or unit, use the field T1's purity test (tests/engine-advice.test.ts) reads.

- [x] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-review-cast.test.ts`
Expected: FAIL: no `clientCast` events; `systemsFor(..., { coach: false })` still has the coach.

- [x] **Step 3: The event**

In `src/engine/stream.ts`, after the `advice` member (end the `advice` line with no `;` and put it after this one):
```ts
  /**
   * A cast a client's request began (CMSG_CAST_SPELL, direct or from the spell queue: spellQueue.ts; combo trainer T2): its exact ms, spell
   * and target (null: none named), and the combo trainer's advice at that ms, asked before it began (advice.ts clientCastAdvice: the bots'
   * decision there). `fit`, a healer's: he cast the advised spell and the advised entry's conditions also hold at his target [ours; Fable,
   * 7 Dec 2026, Q3]. The first half of the human's requests in the stream (spec Gaps). Only a world whose runner has the advise has it.
   */
  | { t: number; e: "clientCast"; unit: number; at: number; spell: number; target: number | null; advised: AdvisedCast; fit?: boolean };
```

- [x] **Step 4: The runner**

In `src/engine/spells/runner.ts`:

(a) The spellQueue import gains the `Begin` type, and a type import of the stream's `AdvisedCast`:
```ts
import { executableAt, handleAttack, handleAttackStop, handleCancelCast, handleCastRequest, processSpellQueue, type Begin } from "./spellQueue.ts";
import type { AdvisedCast } from "../stream.ts";
```

(b) Above `spellRunner`:
```ts
/**
 * The combo trainer's advice at a client cast's exact ms (T2; scenario.ts injects advice.ts clientCastAdvice, so the runner imports no
 * advisor): null when the unit has none. Asked before the cast begins; the `clientCast` event carries it once the cast began.
 */
export type Advise = (world: World, unit: Unit, intent: Intent, at: number) => { advised: AdvisedCast; fit?: boolean } | null;
```
and its signature, with one line added to its doc comment (`advise (combo trainer T2): the advice that goes with a client's cast into the stream (clientCast).`):
```ts
export function spellRunner(decide: Decider, offGcd?: Decider, advise?: Advise): System {
```

(c) Below `const begin = ...` (after its closing `};`):
```ts
        // A client's request (direct or from the spell queue) begins as any request; with the combo trainer's advise (T2) the advice at its
        // exact ms, asked before it begins, goes into the stream with it (clientCast), only for a cast that began.
        const clientBegin: Begin = advise ? (intent, at) => {
          const advice = advise(world, unit, intent, at);
          if (!begin(intent, at)) return false;
          if (advice) emit(world, { e: "clientCast", unit: unit.id, at, spell: intent.spell, target: intent.target >= 0 ? intent.target : null, advised: advice.advised, ...(advice.fit !== undefined ? { fit: advice.fit } : {}) });
          return true;
        } : begin;
```
(d) The two client paths use it:
```ts
          if (r.origin === "client") return handleCastRequest(world, unit, state, r.intent, r.at, clientBegin);
```
```ts
          offer(at, SPELL_QUEUE, unit.id, 0, () => processSpellQueue(world, unit, state, at, clientBegin));
```

- [x] **Step 5: The scenario**

In `src/engine/scenario.ts` change the advice import to `import { clientCastAdvice, enableAdvisor } from "./advice.ts";` and replace `systemsFor`:
```ts
/**
 * (the comment of before, unchanged, plus:) The runner's advise (advice.ts clientCastAdvice, T2) puts the combo trainer's advice into the
 * stream with each client cast. `coach: false` (tests only) leaves out the coach and the advise: the run is the same (purity).
 */
export const systemsFor = (module: BossModule, opts: { coach?: boolean } = {}): readonly System[] => {
  const coached = opts.coach !== false;
  return [starter, director, threatUpdates, ...module.systems.ai, bots, spellRunner(casterDecider, casterOffGcdDecider, coached ? clientCastAdvice : undefined), petAI, raidBuffs, ...module.systems.effects, expireAuras, movementWith(module.room.ground), ...(coached ? [coach] : [])];
};
```
Keep the existing comment's text and add the two sentences; do not retype it from memory.

- [x] **Step 6: Run the tests, golden and the suite**

Run: `node --test tests/engine-review-cast.test.ts` then `node --test tests/engine-advice.test.ts tests/engine-advice-follow.test.ts` then `npm run typecheck` then `node tools/golden.ts` then `npm test`
Expected: PASS (the four purity tests take a few seconds each); T1's tests pass; clean; "all 36 runs identical" (no golden run has a client request); the suite passes. If a purity test fails, find the first differing event or JSON position and the advise code that wrote it; never loosen the comparison. If the queued test's second cast is missing, print `casterState(me).spellQueue` and the `castFailed` events and report.

- [x] **Step 7: Hand to the controller** (message: `Combo trainer T2 Task 2: the runner's advise, the clientCast event`).

---

### Task 3: review.ts: spans, agreement, refusals, idle time

**Files:**
- Create: `src/engine/review.ts`
- Test: `tests/engine-review.test.ts` (create)

- [x] **Step 1: Write the failing tests**

Create `tests/engine-review.test.ts`:
```ts
// Combo trainer T2 (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md): the review (review.ts) over small built streams, then over a
// scripted human's run on the dummy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { agreementOf, attemptSpan, idleOf, serverRefusalsOf } from "../src/engine/review.ts";
import type { AdvisedCast, StreamEvent } from "../src/engine/stream.ts";

const DK = ROTATIONS["deathknight:tank"]!, DRUID = ROTATIONS["druid:healer"]!;
const IT = 49909, PS = 49921, HS = 55262, DS = 49924, BS = 49930, IBF = 48792;
const DUMMY = 0, ME = 1, VALDRIS = 2, DURGUR = 3;
const SPAN = { from: 10000, to: 20000 };

const adv = (entry: string, spell: number, target = DUMMY): AdvisedCast => ({ entry, spell, target });
const cast = (at: number, spell: number, advised: AdvisedCast, extra: { target?: number | null; fit?: boolean } = {}): StreamEvent =>
  ({ t: at, e: "clientCast", unit: ME, at, spell, target: extra.target === undefined ? DUMMY : extra.target, advised, ...(extra.fit !== undefined ? { fit: extra.fit } : {}) });
const advice = (at: number, locked: boolean, now: string | null): StreamEvent =>
  ({ t: at, e: "advice", unit: ME, at, locked, ...(now ? { now: { entry: now, spell: 1, target: DUMMY } } : {}) });

test("attemptSpan: from the countdown's end, or the first combat before it", () => {
  assert.deepEqual(attemptSpan([], 10000, 70000), { from: 10000, to: 70000 });
  assert.deepEqual(attemptSpan([{ t: 9500, e: "combat", on: true }], 10000, 70000), { from: 9500, to: 70000 });
  assert.deepEqual(attemptSpan([{ t: 12000, e: "combat", on: true }], 10000, 70000), { from: 10000, to: 70000 });
});

test("agreement: the advised spell, the confusion list, an off entry's spell, spells the rotation does not name, the span", () => {
  const events = [
    cast(9000, IT, adv("icy-touch", IT)),
    cast(10000, IT, adv("icy-touch", IT)),
    cast(11500, PS, adv("plague-strike", PS)),
    cast(13000, HS, adv("icy-touch", IT)),
    cast(14500, BS, adv("death-strike", DS)),
    cast(16000, HS, adv("heart-strike", HS)),
    cast(16500, IBF, { entry: null }),
    cast(18000, HS, adv("icy-touch", IT)),
    cast(19500, DS, { entry: null, hold: "target" }),
  ];
  const a = agreementOf(events, ME, DK, SPAN);
  assert.equal(a.casts, 7, "the one before the span and the one the rotation does not name are out");
  assert.equal(a.agreed, 3);
  assert.equal(a.exact, 3);
  assert.equal(a.fit, null);
  assert.deepEqual(a.confusion, [
    { advised: "icy-touch", spell: HS, off: false, count: 2 },
    { advised: "death-strike", spell: BS, off: true, count: 1 },
    { advised: null, hold: "target", spell: DS, off: false, count: 1 },
  ]);
  assert.deepEqual(a.others, [{ spell: IBF, count: 1 }]);
});

test("a healer's agreement: fit is the headline, the exact pick beside it; a self entry's exact is its spell", () => {
  const REJUV = 48441, NOURISH = 50464, BARKSKIN = 22812;
  const events = [
    cast(10000, REJUV, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: VALDRIS, fit: true }),
    cast(11500, REJUV, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: DURGUR, fit: true }),
    cast(13000, NOURISH, adv("rejuvenation-main-tank", REJUV, VALDRIS), { target: VALDRIS, fit: false }),
    cast(14500, BARKSKIN, adv("barkskin", BARKSKIN, ME), { target: VALDRIS, fit: true }),
  ];
  const a = agreementOf(events, ME, DRUID, SPAN);
  assert.deepEqual([a.casts, a.agreed, a.fit, a.exact], [4, 3, 3, 2]);
});

test("the server's refusals in the span, by spell, reason and result", () => {
  const events: StreamEvent[] = [
    { t: 9950, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10050, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10100, e: "castFailed", unit: ME, spell: HS, reason: "runes" },
    { t: 10150, e: "castFailed", unit: ME, spell: IT, reason: "cooldown" },
    { t: 10200, e: "castFailed", unit: 5, spell: IT, reason: "cooldown" },
  ];
  assert.deepEqual(serverRefusalsOf(events, ME, SPAN), [{ spell: HS, reason: "runes", count: 2 }, { spell: IT, reason: "cooldown", count: 1 }]);
});

test("idle: free with a cast now and none of his begun, in combat and alive", () => {
  const events: StreamEvent[] = [
    advice(9000, false, "icy-touch"),
    { t: 10000, e: "combat", on: true },
    cast(10300, IT, adv("icy-touch", IT)),
    advice(10350, true, null),
    advice(11850, false, "plague-strike"),
    cast(12000, PS, adv("plague-strike", PS)),
    advice(12050, true, "rune-strike"),
    advice(13550, false, null),
    advice(14000, false, "heart-strike"),
    { t: 15000, e: "death", unit: ME },
    { t: 16000, e: "combat", on: false },
  ];
  const idle = idleOf(events, ME, SPAN);
  assert.equal(idle.ms, 300 + 150 + 1000, "10000–10300 (the advice of 9000 still stands), 11850–12000, 14000 to his death");
  assert.equal(idle.combatMs, 5000, "combat 10000–16000, alive until 15000");
});
```

- [x] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-review.test.ts`
Expected: FAIL: cannot find module `../src/engine/review.ts`.

- [x] **Step 3: Implement the first part of `src/engine/review.ts`**

```ts
// The combo trainer's review (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): an attempt read from the
// stream only. Agreement from the `clientCast` events (the advice at his own cast's ms, runner.ts), idle GCD time from the `advice` events
// (coach.ts), procs and kept-up auras from the rotation's data and the `aura` events, output and casts from `damage`, `heal`, `death` and
// `spell` events. Keyed by the rotation's entry ids, so a lesson can later read it (spec "Hooks for the lessons"). Pure.
// The measures' time bases and holders are ours (docs/superpowers/plans/2026-12-07-combo-trainer-t2.md, open question 3).

import { eventsOf, type StreamEvent } from "./stream.ts";
import type { Hold, ResolvedEntry, ResolvedRotation } from "./rotation.ts";
import type { CastRefusal } from "./spells/castable.ts";

/** The attempt's span in world ms, both ends included. */
export interface ReviewSpan { from: number; to: number }
type Interval = readonly [number, number];

/** The attempt's start: the countdown's end, or the fight's first `combat` before it (a lab pulled during the countdown) [ours]. */
export function attemptSpan(events: readonly StreamEvent[], countdownEnd: number, to: number): ReviewSpan {
  const pulled = eventsOf(events, "combat").find((e) => e.on)?.t;
  return { from: Math.min(countdownEnd, pulled ?? Infinity), to };
}

const inSpan = (span: ReviewSpan, t: number): boolean => t >= span.from && t <= span.to;
const total = (list: readonly Interval[]): number => list.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
function intersect(a: readonly Interval[], b: readonly Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [a0, a1] of a) for (const [b0, b1] of b) {
    const s = Math.max(a0, b0), e = Math.min(a1, b1);
    if (e > s) out.push([s, e]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

/** The fight's combat inside the span: the world's `combat` on and off events. */
export function combatIntervals(events: readonly StreamEvent[], span: ReviewSpan): Interval[] {
  const out: Interval[] = [];
  let on: number | null = null;
  for (const e of eventsOf(events, "combat")) {
    if (e.on && on === null) on = e.t;
    else if (!e.on && on !== null) { out.push([on, e.t]); on = null; }
  }
  if (on !== null) out.push([on, Infinity]);
  return intersect(out, [[span.from, span.to]]);
}

/** When the unit died (its first `death` event), else never. */
const deathOf = (events: readonly StreamEvent[], unit: number): number => eventsOf(events, "death").find((e) => e.unit === unit)?.t ?? Infinity;

/** An advised entry (or none, and why) and the spell he cast instead, how often; `off`: every entry of that spell is off. */
export interface Confusion { advised: string | null; hold?: Hold; spell: number; off: boolean; count: number }
export interface Agreement {
  /** His casts in the span of a spell an entry names (off entries too) [open question 4]. */
  casts: number;
  /** Of them, the advised spell. */
  agreed: number;
  /** Of them, the advised spell at the advised target; a self entry's by its spell alone (castable.ts ignores a self spell's target). */
  exact: number;
  /** A healer's: of them, `fit` [Fable, 7 Dec 2026, Q3]; null when no cast carries `fit` (not a healer). */
  fit: number | null;
  /** What was advised and what he cast instead, most frequent first (first seen first among equals). */
  confusion: Confusion[];
  /** His casts of spells the rotation does not name (the playbook's taunts, interrupts, defensives), most frequent first. */
  others: { spell: number; count: number }[];
}

export function agreementOf(events: readonly StreamEvent[], unit: number, rotation: ResolvedRotation, span: ReviewSpan): Agreement {
  const named = new Set(rotation.entries.map((e) => e.spell));
  const entryOf = (id: string): ResolvedEntry => {
    const entry = rotation.entries.find((e) => e.id === id);
    if (!entry) throw new Error(`the review: the advice names entry "${id}", which the rotation "${rotation.spec}" does not have`);
    return entry;
  };
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit && inSpan(span, e.at));
  const confusion = new Map<string, Confusion>();
  const others = new Map<number, number>();
  let mine = 0, agreed = 0, exact = 0, fit: number | null = null;
  for (const c of casts) {
    if (!named.has(c.spell)) { others.set(c.spell, (others.get(c.spell) ?? 0) + 1); continue; }
    mine++;
    if (c.fit !== undefined) fit = (fit ?? 0) + (c.fit ? 1 : 0);
    if (c.advised.entry !== null && c.advised.spell === c.spell) {
      agreed++;
      if (entryOf(c.advised.entry).target === "self" || c.advised.target === c.target) exact++;
      continue;
    }
    const key = `${c.advised.entry ?? `hold:${c.advised.hold ?? ""}`}>${c.spell}`;
    const known = confusion.get(key);
    if (known) known.count++;
    else confusion.set(key, { advised: c.advised.entry, ...(c.advised.hold ? { hold: c.advised.hold } : {}), spell: c.spell, off: rotation.entries.filter((e) => e.spell === c.spell).every((e) => e.off), count: 1 });
  }
  return {
    casts: mine, agreed, exact, fit,
    confusion: [...confusion.values()].sort((a, b) => b.count - a.count),
    others: [...others].map(([spell, count]) => ({ spell, count })).sort((a, b) => b.count - a.count),
  };
}

/** The server's refusals of his casts (`castFailed`) in the span, by spell, reason and result; the client's own are not in the stream [open question 2]. */
export interface ServerRefusal { spell: number; reason: CastRefusal; result?: string; count: number }
export function serverRefusalsOf(events: readonly StreamEvent[], unit: number, span: ReviewSpan): ServerRefusal[] {
  const out = new Map<string, ServerRefusal>();
  for (const e of eventsOf(events, "castFailed")) {
    if (e.unit !== unit || !inSpan(span, e.t)) continue;
    const key = JSON.stringify([e.spell, e.reason, e.result ?? null]);
    const known = out.get(key);
    if (known) known.count++;
    else out.set(key, { spell: e.spell, reason: e.reason, ...(e.result !== undefined ? { result: e.result } : {}), count: 1 });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/**
 * Idle GCD time (spec "The review" 2): in combat while alive, from an `advice` event that says free with a cast `now` until the next
 * `advice` event or his next cast's ms, whichever comes first. At step resolution (50 ms) [I]: it includes his reaction after each GCD.
 * `combatMs`: the time in combat while alive in the span.
 */
export interface Idle { ms: number; combatMs: number }
export function idleOf(events: readonly StreamEvent[], unit: number, span: ReviewSpan): Idle {
  const live = intersect(combatIntervals(events, span), [[-Infinity, deathOf(events, unit)]]);
  const advice = eventsOf(events, "advice").filter((e) => e.unit === unit);
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit).map((e) => e.at);
  const idle: Interval[] = [];
  advice.forEach((a, i) => {
    if (a.locked || !a.now) return;
    const end = Math.min(advice[i + 1]?.at ?? Infinity, casts.find((at) => at >= a.at) ?? Infinity);
    if (end > a.at) idle.push([a.at, end]);
  });
  return { ms: total(intersect(idle, live)), combatMs: total(live) };
}
```

- [x] **Step 4: Run the tests, typecheck, golden**

Run: `node --test tests/engine-review.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; clean; "all 36 runs identical".

- [x] **Step 5: Hand to the controller** (message: `Combo trainer T2 Task 3: review.ts agreement, refusals, idle`).

---

### Task 4: review.ts: procs and kept-up auras

Written on open question 1's recommendation.

**Files:**
- Modify: `src/engine/review.ts`
- Test: `tests/engine-review.test.ts`

- [x] **Step 1: Write the failing tests**

Append to `tests/engine-review.test.ts`; the review import becomes `import { agreementOf, attemptSpan, holdersOf, idleOf, keptUpList, keptUpOf, procList, procsOf, serverRefusalsOf } from "../src/engine/review.ts";`:
```ts
test("the proc and kept-up lists from the rotations' data, per spec (pinned)", () => {
  const procs = (spec: string) => procList(ROTATIONS[spec]!).map((p) => [p.aura, p.entry, p.spell]);
  assert.deepEqual(procs("deathknight:tank"), [[56817, "rune-strike", 56815]], "Rune Strike's window, its CasterAuraSpell");
  assert.deepEqual(procs("paladin:tank"), []);
  assert.deepEqual(procs("druid:healer"), [[17116, "healing-touch-swiftness", 48378], [16870, "lifebloom-clearcasting", 48451]]);
  assert.deepEqual(procs("priest:healer"), [[14751, "divine-hymn", 64843]], "Borrowed Time's entry is off");
  const kept = (spec: string) => keptUpList(ROTATIONS[spec]!).map((k) => [k.aura, k.holder]);
  assert.deepEqual(kept("deathknight:tank"), [[55095, "aim"], [55078, "aim"]]);
  assert.deepEqual(kept("paladin:tank"), [[48952, "self"], [53601, "self"]], "Holy Shield's auras land on the caster (open question 1)");
  assert.deepEqual(kept("druid:healer"), [[48441, "mainTank"], [48451, "mainTank"], [48443, "mainTank"]]);
  assert.deepEqual(kept("priest:healer"), [[48066, "mainTank"], [48168, "self"]]);
  assert.ok(!keptUpList(ROTATIONS["priest:healer"]!).some((k) => k.aura === 48113), "Prayer of Mending jumps: its data applies no aura of its own");
});

test("proc windows: used when the entry's spell began inside (its end included); an unused window still open at the end is not counted", () => {
  const CC = 16870, LB = 48451;
  const aura = (t: number, on: boolean): StreamEvent => ({ t, e: "aura", unit: ME, spell: CC, on, source: ME });
  const events = [
    aura(10000, true), cast(10500, LB, adv("lifebloom-clearcasting", LB, VALDRIS), { target: VALDRIS, fit: true }), aura(10500, false),
    aura(12000, true), aura(27000, false),
    aura(30000, true),
  ];
  const p = procsOf(events, ME, DRUID, { from: 10000, to: 40000 }).find((x) => x.aura === CC)!;
  assert.deepEqual([p.windows, p.used], [2, 1]);
});

test("kept up: his own aura on its holder in combat; a refresh changes nothing; another's does not count; its lapses", () => {
  const FF = 55095, OTHER = 7;
  const ff = (t: number, on: boolean, source = ME): StreamEvent => ({ t, e: "aura", unit: DUMMY, spell: FF, on, source });
  const events: StreamEvent[] = [
    { t: 0, e: "spawn", unit: DUMMY, name: "dummy", kind: "boss", pos: { x: 0, y: 0 }, hp: 1 },
    { t: 10000, e: "combat", on: true },
    ff(11000, true), ff(12000, true), ff(16000, false), ff(18000, true),
    ff(19000, true, OTHER), ff(19500, false, OTHER),
    { t: 20000, e: "combat", on: false },
  ];
  const holders = holdersOf(events, ME, null);
  assert.deepEqual(holders, { aim: DUMMY, self: ME, mainTank: null });
  const [k] = keptUpOf(events, ME, [{ aura: FF, holder: "aim" }], holders, { from: 10000, to: 30000 });
  assert.equal(k!.uptime, 0.7, "11–16 s and 18–20 s of 10 s in combat");
  assert.equal(k!.lapses, 1);
});
```

- [x] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-review.test.ts`
Expected: FAIL: `procList` and the others are not exported.

- [x] **Step 3: Implement**

In `src/engine/review.ts` add the import `import { EFFECT, spellInfo } from "./spells/data.ts";` and append:
```ts
/** When `aura` was up on `holder` (from `source`; null: any source), from its `aura` events: an `on` while up (a refresh, a stack) changes nothing. */
function upIntervals(events: readonly StreamEvent[], holder: number, aura: number, source: number | null): Interval[] {
  const out: Interval[] = [];
  let since: number | null = null;
  for (const e of eventsOf(events, "aura")) {
    if (e.unit !== holder || e.spell !== aura || (source !== null && e.source !== source)) continue;
    if (e.on && since === null) since = e.t;
    else if (!e.on && since !== null) { out.push([since, e.t]); since = null; }
  }
  if (since !== null) out.push([since, Infinity]);
  return out;
}

/**
 * A proc the rotation waits for (spec "The review" 3): the aura of a `buff … up: true` or `stacksAtLeast` condition (Clearcasting →
 * Lifebloom, Nature's Swiftness → Healing Touch, Inner Focus → Divine Hymn), or a cast spell's CasterAuraSpell (Rune Strike's window 56817,
 * a server-only aura whose `aura` events the engine still emits), and the entry that spends it. Off entries wait for nothing.
 */
export interface ProcDef { aura: number; entry: string; spell: number }
export function procList(rotation: ResolvedRotation): ProcDef[] {
  const out: ProcDef[] = [];
  const add = (p: ProcDef): void => { if (!out.some((o) => o.aura === p.aura && o.spell === p.spell)) out.push(p); };
  for (const e of rotation.entries) {
    if (e.off) continue;
    for (const c of e.when) if ((c.kind === "buffUp" && c.arg === true) || c.kind === "buffStacksAtLeast") add({ aura: c.spell, entry: e.id, spell: e.spell });
    const window = spellInfo(e.spell).cast.casterAuraSpell ?? 0;
    if (window !== 0) add({ aura: window, entry: e.id, spell: e.spell });
  }
  return out;
}

/**
 * Each proc's windows on him that opened in the span (his `aura` events for it, any source): used if a cast of the entry's spell began
 * inside it, its end included (the cast that spends it ends it at the same ms). An unused window still open at the span's end is not
 * counted. Expiry and use by another spell are not told apart [simplified, spec].
 */
export interface ProcResult extends ProcDef { windows: number; used: number }
export function procsOf(events: readonly StreamEvent[], unit: number, rotation: ResolvedRotation, span: ReviewSpan): ProcResult[] {
  const casts = eventsOf(events, "clientCast").filter((e) => e.unit === unit);
  return procList(rotation).map((p) => {
    let windows = 0, used = 0;
    for (const [a, b] of upIntervals(events, unit, p.aura, null)) {
      if (!inSpan(span, a)) continue;
      const hit = casts.some((c) => c.spell === p.spell && c.at >= a && c.at <= b);
      if (b === Infinity && !hit) continue;
      windows++;
      if (hit) used++;
    }
    return { ...p, windows, used };
  });
}

/** Whose aura it is: the aim's (the fight's boss), his own, the main tank's [open question 3]. */
export type Holder = "aim" | "self" | "mainTank";
export interface KeptUpDef { aura: number; holder: Holder }
/** EffectImplicitTargetA TARGET_UNIT_CASTER (SharedDefines.h Targets 1). */
const TARGET_UNIT_CASTER = 1;
const KEEPS = new Set(["debuffRemainsBelow", "buffRemainsBelow", "hotRemainsBelow", "hotStacksBelow"]);
/** Whether the spell's own cast applies `aura`: its APPLY_AURA (the spell is the aura) or a TRIGGER_SPELL of it (Icy Touch → Frost Fever 55095). */
const applies = (spell: number, aura: number): boolean =>
  spellInfo(spell).effects.some((x) => (x.effect === EFFECT.APPLY_AURA && spell === aura) || (x.effect === EFFECT.TRIGGER_SPELL && x.trigger === aura));

/**
 * The auras the rotation keeps up (spec "The review" 4), in entry order, from entries at the aim, himself or the main tank (not off):
 * (a) a condition that wants the aura (re)applied (`up: false`, `remainsBelow`, `stacksBelow`) whose entry's own cast applies it; a buff is
 * his own, a debuff or HoT the entry target's;
 * (b) the entry's own aura when its duration (positive: −1 is "until used") covers its cooldown; an aim entry whose every APPLY_AURA lands
 * on the caster counts as a self entry (Holy Shield) [open question 1].
 * Prayer of Mending has no APPLY_AURA of its own and falls out by its data.
 */
export function keptUpList(rotation: ResolvedRotation): KeptUpDef[] {
  const out: KeptUpDef[] = [];
  const add = (d: KeptUpDef): void => { if (!out.some((o) => o.aura === d.aura && o.holder === d.holder)) out.push(d); };
  for (const e of rotation.entries) {
    if (e.off || (e.target !== "aim" && e.target !== "self" && e.target !== "mainTank")) continue;
    for (const c of e.when) {
      const wants = ((c.kind === "debuffUp" || c.kind === "buffUp" || c.kind === "hotUp") && c.arg === false) || KEEPS.has(c.kind);
      if (wants && applies(e.spell, c.spell)) add({ aura: c.spell, holder: c.kind.startsWith("buff") ? "self" : e.target });
    }
    const info = spellInfo(e.spell);
    const auras = info.effects.filter((x) => x.effect === EFFECT.APPLY_AURA);
    const onCaster = auras.length > 0 && auras.every((x) => x.target === TARGET_UNIT_CASTER);
    const holder: Holder | null = e.target === "mainTank" ? "mainTank" : e.target === "self" || onCaster ? "self" : null;
    const cooldown = Math.max(info.cast.recovery, info.cast.categoryRecovery);
    if (holder && auras.length > 0 && info.cast.duration > 0 && info.cast.duration >= cooldown) add({ aura: e.spell, holder });
  }
  return out;
}

/** The units that hold each kind of aura: the fight's boss (the first unit spawned with kind `boss`), him, the main tank [open question 3]. */
export interface Holders { aim: number | null; self: number; mainTank: number | null }
export const holdersOf = (events: readonly StreamEvent[], unit: number, mainTank: number | null): Holders =>
  ({ aim: eventsOf(events, "spawn").find((e) => e.kind === "boss")?.unit ?? null, self: unit, mainTank });

/**
 * Each kept-up aura's uptime (his own, `aura` events with his `source`, on its holder) as a share of the combat time in the span, and its
 * lapses: each time it went down in combat and was not up again at that ms [ours].
 */
export interface KeptUpResult extends KeptUpDef { uptime: number; lapses: number }
export function keptUpOf(events: readonly StreamEvent[], unit: number, defs: readonly KeptUpDef[], holders: Holders, span: ReviewSpan): KeptUpResult[] {
  const combat = combatIntervals(events, span);
  const combatMs = total(combat);
  return defs.map((d) => {
    const holder = holders[d.holder];
    if (holder === null) return { ...d, uptime: 0, lapses: 0 };
    const up = intersect(upIntervals(events, holder, d.aura, unit), combat);
    let lapses = 0;
    up.forEach(([, end], i) => {
      const inside = combat.some(([a, b]) => end > a && end < b);
      if (inside && (up[i + 1]?.[0] ?? Infinity) > end) lapses++;
    });
    return { ...d, uptime: combatMs > 0 ? total(up) / combatMs : 0, lapses };
  });
}
```

- [x] **Step 4: Run the tests, typecheck, golden**

Run: `node --test tests/engine-review.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; clean; "all 36 runs identical". If a pinned list differs, print `spellInfo(id).effects` and `.cast` of the entry's spell and report the difference to the controller: the list is the spec's (Fable), the data is Spell.dbc's; neither is changed here.

- [x] **Step 5: Hand to the controller** (message: `Combo trainer T2 Task 4: review.ts procs and kept-up auras`).

---

### Task 5: review.ts: output, casts, the result, `reviewOf`

**Files:**
- Modify: `src/engine/review.ts`
- Test: `tests/engine-review.test.ts`

- [x] **Step 1: Write the failing tests**

Append to `tests/engine-review.test.ts`; the review import gains `outputOf, reviewOf`; add:
```ts
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { advisorOf, type Advice } from "../src/engine/advice.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
```
Tests:
```ts
test("output: damage to enemies, effective healing and overheal, damage taken, deaths, his kit's casts, the result", () => {
  const PET = 3;
  const spawn = (unit: number, kind: string): StreamEvent => ({ t: 0, e: "spawn", unit, name: `u${unit}`, kind, pos: { x: 0, y: 0 }, hp: 10 });
  const events: StreamEvent[] = [
    spawn(DUMMY, "boss"), spawn(ME, "player"), spawn(VALDRIS, "player"), spawn(PET, "pet"),
    { t: 10000, e: "combat", on: true },
    { t: 10050, e: "damage", source: ME, unit: DUMMY, spell: HS, amount: 1000 },
    { t: 10100, e: "damage", source: ME, unit: VALDRIS, spell: HS, amount: 500 },
    { t: 10150, e: "damage", source: ME, unit: PET, spell: HS, amount: 500 },
    { t: 10200, e: "damage", source: DUMMY, unit: ME, spell: 6603, amount: 300 },
    { t: 10250, e: "heal", source: ME, unit: VALDRIS, spell: 48441, amount: 800, overheal: 200 },
    { t: 10300, e: "spell", unit: ME, spell: HS, target: DUMMY },
    { t: 10350, e: "spell", unit: ME, spell: 12345, target: DUMMY },
    { t: 12000, e: "death", unit: DUMMY },
    { t: 12000, e: "combat", on: false },
    { t: 25000, e: "damage", source: ME, unit: DUMMY, spell: HS, amount: 9999 },
  ];
  assert.deepEqual(outputOf(events, ME, "deathknight:tank", SPAN), {
    combatMs: 2000, damage: 1000, healing: 600, overheal: 200, taken: 300, deaths: 0, result: "boss", casts: [{ spell: HS, count: 1 }],
  });
});

const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;

test("a scripted human who presses the advice on the dummy: the review over his run", () => {
  const { world, systems } = buildScenario({ seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const dummy = world.units.find((u) => u.kind === "boss")!;
  const bar = barOf("deathknight:tank");
  me.target = dummy.id;
  while (world.time < 40000) {
    const cast = (me.ai.advice as Advice | null | undefined)?.now?.intent;
    if (!world.run!.counting && cast) applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(cast.spell) + 1 }], bossOf("dummy").charms);
    step(world, systems);
  }
  const span = attemptSpan(world.events, world.run!.countdownEnd, world.time);
  const review = reviewOf(world.events, { unit: me.id, spec: "deathknight:tank", rotation: advisorOf(me)!.rotation, span, mainTank: world.run!.mainTank });
  assert.equal(review.name, "Valdris");
  const a = review.agreement;
  assert.equal(a.casts, eventsOf(world.events, "clientCast").filter((e) => e.unit === me.id && e.at >= span.from).length);
  assert.ok(a.casts >= 10, `${a.casts} casts in 30 s`);
  assert.ok(a.agreed / a.casts >= 0.95, `agreement ${a.agreed} of ${a.casts}: ${JSON.stringify(a.confusion)}`);
  assert.ok(review.idle.ms <= 0.05 * review.idle.combatMs, `idle ${review.idle.ms} of ${review.idle.combatMs} ms`);
  assert.deepEqual(review.keptUp.map((k) => k.aura), [55095, 55078]);
  for (const k of review.keptUp) assert.ok(k.uptime > 0.5 && k.uptime <= 1, `${k.aura}: uptime ${k.uptime}`);
  assert.deepEqual(review.procs.map((p) => [p.aura, p.windows]), [[56817, 0]], "the dummy never swings: no Rune Strike window");
  assert.ok(review.output.damage > 0 && review.output.combatMs > 20000);
});
```

- [x] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-review.test.ts`
Expected: FAIL: `outputOf` and `reviewOf` are not exported.

- [x] **Step 3: Implement**

In `src/engine/review.ts` add `import { KITS } from "./character/specs.ts";` and append:
```ts
/** How the fight ended by the span's end: the boss (a unit spawned with kind `boss`) died, every player died, or neither. */
export function resultOf(events: readonly StreamEvent[], span: ReviewSpan): "boss" | "raid" | null {
  const spawned = eventsOf(events, "spawn");
  const dead = new Set(eventsOf(events, "death").filter((e) => e.t <= span.to).map((e) => e.unit));
  if (spawned.some((e) => e.kind === "boss" && dead.has(e.unit))) return "boss";
  const players = spawned.filter((e) => e.kind === "player");
  return players.length > 0 && players.every((e) => dead.has(e.unit)) ? "raid" : null;
}

/**
 * His output in the span (spec "The review" 5) [open question 3]: damage done to enemies (targets spawned as neither `player` nor `pet`),
 * effective healing (`amount` − `overheal`) and the overheal, damage taken, his deaths, the fight's result, and his casts of his kit's
 * spells (specs.ts KITS; `spell` events), most first. Per second or minute of `combatMs` (combat inside the span) in the words.
 */
export interface Output {
  combatMs: number; damage: number; healing: number; overheal: number; taken: number; deaths: number;
  result: "boss" | "raid" | null;
  casts: { spell: number; count: number }[];
}
export function outputOf(events: readonly StreamEvent[], unit: number, spec: string, span: ReviewSpan): Output {
  const kit = KITS[spec];
  if (!kit) throw new Error(`the review: no kit for ${spec} (specs.ts KITS)`);
  const kinds = new Map(eventsOf(events, "spawn").map((e) => [e.unit, e.kind]));
  const enemy = (id: number): boolean => { const kind = kinds.get(id); return kind !== undefined && kind !== "player" && kind !== "pet"; };
  let damage = 0, taken = 0, healing = 0, overheal = 0;
  for (const e of eventsOf(events, "damage")) {
    if (!inSpan(span, e.t)) continue;
    if (e.source === unit && enemy(e.unit)) damage += e.amount;
    if (e.unit === unit) taken += e.amount;
  }
  for (const e of eventsOf(events, "heal")) if (e.source === unit && inSpan(span, e.t)) { healing += e.amount - (e.overheal ?? 0); overheal += e.overheal ?? 0; }
  const casts = new Map<number, number>();
  for (const e of eventsOf(events, "spell")) if (e.unit === unit && inSpan(span, e.t) && kit.includes(e.spell)) casts.set(e.spell, (casts.get(e.spell) ?? 0) + 1);
  return {
    combatMs: total(combatIntervals(events, span)), damage, healing, overheal, taken,
    deaths: eventsOf(events, "death").filter((e) => e.unit === unit && inSpan(span, e.t)).length,
    result: resultOf(events, span),
    casts: [...casts].map(([spell, count]) => ({ spell, count })).sort((a, b) => b.count - a.count),
  };
}

/** What the review needs beside the stream: his unit and spec, his advisor's rotation, the span, the run's main tank at its end. */
export interface ReviewInput { unit: number; spec: string; rotation: ResolvedRotation; span: ReviewSpan; mainTank: number | null }
/** The review of one attempt (spec "The review" 1–5; "not exercised here" is T3's). `name`: his unit's, from its `spawn` event. */
export interface Review {
  unit: number; name: string; spec: string; span: ReviewSpan;
  agreement: Agreement; refusals: ServerRefusal[]; idle: Idle; procs: ProcResult[]; keptUp: KeptUpResult[]; output: Output;
}
export function reviewOf(events: readonly StreamEvent[], input: ReviewInput): Review {
  const { unit, spec, rotation, span } = input;
  const name = eventsOf(events, "spawn").find((e) => e.unit === unit)?.name;
  if (name === undefined) throw new Error(`the review: unit ${unit} never spawned in this stream`);
  return {
    unit, name, spec, span,
    agreement: agreementOf(events, unit, rotation, span),
    refusals: serverRefusalsOf(events, unit, span),
    idle: idleOf(events, unit, span),
    procs: procsOf(events, unit, rotation, span),
    keptUp: keptUpOf(events, unit, keptUpList(rotation), holdersOf(events, unit, input.mainTank), span),
    output: outputOf(events, unit, spec, span),
  };
}
```

- [x] **Step 4: Run the tests, typecheck, golden**

Run: `node --test tests/engine-review.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; clean; "all 36 runs identical". If the scripted-run test misses a threshold, print the review (`JSON.stringify(review, null, 1)`) into the hand-off note and report: the thresholds are [I]; the controller decides, not the implementer.

- [x] **Step 5: Hand to the controller** (message: `Combo trainer T2 Task 5: review.ts output and reviewOf`).

---

### Task 6: The bot baseline and its Web Worker

The bot baseline is the same scenario without `controlled` (spec: "simulate with the same seed, start, difficulty and playbook and no controlled"), run with buildScenario and run (simulate's own path, without its frames), to the attempt's end.

**Files:**
- Create: `src/engine/baseline.ts`
- Create: `src/training/baselineWorker.ts`
- Test: `tests/engine-baseline.test.ts` (create)

- [x] **Step 1: Write the failing test**

Create `tests/engine-baseline.test.ts`:
```ts
// Combo trainer T2: the bot baseline (baseline.ts): the human's slot played by its bot on the same seed, to the attempt's end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { botBaseline, type BaselineRequest } from "../src/engine/baseline.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (name: string) => JSON.parse(readFileSync(`server/playbooks/${name}.json`, "utf8")) as Playbook;

function requestFor(playbook: Playbook, slot: string, cls?: string): BaselineRequest {
  const human = buildScenario({ seed: 7, start: "pull", difficulty: "10n", playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const me = inWorld(human.world).find((u) => u.ai.controlled)!;
  return { playbook, seed: 7, start: "pull", difficulty: "10n", unit: me.id, name: me.name, span: { from: 10000, to: 40000 } };
}

test("the bot baseline on the dummy: Valdris as a bot, his damage and diseases; deterministic and cloneable", () => {
  const request = requestFor(book("dummy"), "mt");
  const a = botBaseline(request), b = botBaseline(request);
  assert.deepEqual(a, b, "the same seed, the same run");
  assert.deepEqual(structuredClone(a), a, "plain data for the worker's message");
  assert.equal(a.name, "Valdris");
  assert.ok(a.output.damage > 0 && a.output.combatMs > 20000);
  assert.deepEqual(a.keptUp.map((k) => k.aura), [55095, 55078]);
  assert.ok(a.keptUp.every((k) => k.uptime > 0.5), JSON.stringify(a.keptUp));
  assert.throws(() => botBaseline({ ...request, name: "Durgur" }), /not Durgur/);
});

test("the bot baseline on Marrowgar: Khaonan heals", () => {
  const a = botBaseline(requestFor(book("marrowgar"), "healers", "druid"));
  assert.equal(a.name, "Khaonan");
  assert.ok(a.output.healing > 0);
  assert.deepEqual(a.keptUp.map((k) => [k.aura, k.holder]), [[48441, "mainTank"], [48451, "mainTank"], [48443, "mainTank"]]);
});
```

- [x] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-baseline.test.ts`
Expected: FAIL: cannot find module `../src/engine/baseline.ts`.

- [x] **Step 3: Implement `src/engine/baseline.ts`**

```ts
// The combo trainer's bot baseline (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review" 5): the scenario of
// the human's attempt without a human (the same seed, start, difficulty and playbook; recording.ts simulate's path without its frames), so
// the same named unit plays his slot as a bot with the same rotation, run to the attempt's end. Its output and kept-up auras, measured as
// his (review.ts), plain data for the Web Worker's message (training/baselineWorker.ts) [Fable, 7 Dec 2026, Q5]. The two runs part at his
// first different action: totals per attempt are compared, never moment by moment.

import { buildScenario, type Start } from "./scenario.ts";
import { run } from "./world.ts";
import type { Playbook } from "./playbook.ts";
import type { World } from "./types.ts";
import type { ResolvedRotation } from "./rotation.ts";
import { holdersOf, keptUpList, keptUpOf, outputOf, type KeptUpResult, type Output, type ReviewSpan } from "./review.ts";

export interface BaselineRequest { playbook: Playbook; seed: number; start: Start; difficulty: World["difficulty"]; unit: number; name: string; span: ReviewSpan }
export interface BotBaseline { name: string; output: Output; keptUp: KeptUpResult[] }
export type BaselineAnswer = { ok: true; baseline: BotBaseline } | { ok: false; error: string };

export function botBaseline(request: BaselineRequest): BotBaseline {
  const { world, systems } = buildScenario({ seed: request.seed, start: request.start, difficulty: request.difficulty, playbook: request.playbook });
  const bot = world.units[request.unit];
  if (!bot || bot.name !== request.name) throw new Error(`the bot baseline: unit ${request.unit} is ${bot?.name ?? "nobody"}, not ${request.name} (the same raid gives the same ids)`);
  const rotation = bot.ai.rotation as ResolvedRotation | undefined;
  if (!rotation || !bot.cls || !bot.role) throw new Error(`the bot baseline: ${bot.name} plays no rotation as a bot (casters.ts enableCasters)`);
  run(world, Math.max(0, request.span.to - world.time), systems);
  return {
    name: bot.name,
    output: outputOf(world.events, bot.id, `${bot.cls}:${bot.role}`, request.span),
    keptUp: keptUpOf(world.events, bot.id, keptUpList(rotation), holdersOf(world.events, bot.id, world.run!.mainTank), request.span),
  };
}
```

- [x] **Step 4: The worker**

Create `src/training/baselineWorker.ts`:
```ts
// The combo trainer's bot baseline off the page's thread (stage T2 [Fable, 7 Dec 2026, Q5]): a module Web Worker (main.ts creates it with
// `new Worker(new URL("./baselineWorker.ts", import.meta.url), { type: "module" })`) that answers one BaselineRequest with the baseline or
// the error's message. The engine imports no DOM: it runs here as in Node.

import { botBaseline, type BaselineAnswer, type BaselineRequest } from "../engine/baseline.ts";

addEventListener("message", (event: MessageEvent<BaselineRequest>) => {
  let answer: BaselineAnswer;
  try { answer = { ok: true, baseline: botBaseline(event.data) }; } catch (error) { answer = { ok: false, error: error instanceof Error ? error.message : String(error) }; }
  postMessage(answer);
});
```

- [x] **Step 5: Run the test, typecheck, golden**

Run: `node --test tests/engine-baseline.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; clean (the worker typechecks under the DOM lib: `addEventListener("message", …)` and `postMessage(message)`); "all 36 runs identical". If Khaonan's kept-up list differs, compare with Task 4's pinned druid list (it must be the same function) and report.

- [x] **Step 6: Hand to the controller** (message: `Combo trainer T2 Task 6: the bot baseline and its worker`).

---

### Task 7: tools/review.ts, the headless twin

Written on open question 7's recommendation.

**Files:**
- Create: `tools/review.ts`

- [x] **Step 1: Write the tool**

```ts
// The combo trainer's review headless (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): a human's
// attempt, its review and the bot baseline on the same seed, printed; with --follow the check that agreement is near 100 % and the output
// near the bot's [I: at least 95 %, within 10 %; the scripted human presses at step times, the bot decides at exact ms].
//   node tools/review.ts --playbook server/playbooks/dummy.json --slot mt [--cls deathknight] --seed 7 --seconds 120 --follow
//   [--start pull] [--difficulty 10n]
// --follow (open question 7): each step after the countdown he presses the advised `now` spell through the client's path (inputs.ts
// applyInputs), first selecting a friendly target by a raid frame's click when it is not his selection (a self entry needs none); he walks
// to his plan's spot (movement.ts movePoint at his run speed) when outside its leash and not casting, and presses nothing while a walk
// runs. The attempt ends at --seconds, the fight's end or his death. Without --follow he stands and presses nothing. Exits 1 when --follow
// misses a threshold: report it, never tune it.

import { readFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { fightOver, inWorld, step } from "../src/engine/world.ts";
import { dist } from "../src/engine/geometry.ts";
import { movePoint } from "../src/engine/movement.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { advisorOf, type Advice } from "../src/engine/advice.ts";
import { attemptSpan, reviewOf, type Output } from "../src/engine/review.ts";
import { botBaseline } from "../src/engine/baseline.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs, type Input } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i]!.replace(/^--/, "");
  const value = process.argv[i + 1] && !process.argv[i + 1]!.startsWith("--") ? process.argv[++i]! : "1";
  args.set(key, value);
}
const playbook = JSON.parse(readFileSync(args.get("playbook") ?? "server/playbooks/dummy.json", "utf8")) as Playbook;
const slot = args.get("slot") ?? "mt", cls = args.get("cls");
const seed = Number(args.get("seed") ?? 7), seconds = Number(args.get("seconds") ?? 120);
const start = (args.get("start") ?? "pull") as Start, difficulty = (args.get("difficulty") ?? "10n") as World["difficulty"];
const follow = args.has("follow");

const { world, systems } = buildScenario({ seed, start, difficulty, playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
const me = inWorld(world).find((u) => u.ai.controlled);
if (!me) throw new Error(`the slot ${slot} holds no human`);
const advisor = advisorOf(me);
if (!advisor) throw new Error(`${me.name} has no advisor (advice.ts enableAdvisor)`);
const spec = `${me.cls}:${me.role}`;
const bar = barOf(spec);
const charms = bossOf(playbook.boss).charms;
// The training page selects the boss at the start (main.ts `me.target = 0`).
me.target = world.units.find((u) => u.kind === "boss")!.id;
const clientRefusals = new Map<string, number>();

while (world.time < seconds * 1000) {
  const run = world.run!;
  if (!run.counting && (!me.alive || fightOver(world) !== null)) break;
  if (follow && me.alive && !run.counting) {
    const order = run.orders[me.id];
    const walking = me.move.kind === "point";
    const away = order !== null && order !== undefined && dist(me.pos, order.spot) > order.leash;
    if (away && !walking && casterState(me)!.casting === null) movePoint(world, me, order!.spot, me.runSpeed);
    if (!away && !walking) {
      const now = (me.ai.advice as Advice | null | undefined)?.now;
      const inputs: Input[] = [];
      if (now?.entry && now.intent) {
        const entry = advisor.rotation.entries.find((e) => e.id === now.entry)!;
        const n = bar.spells.indexOf(now.intent.spell) + 1;
        if (n === 0) throw new Error(`the advised spell ${now.intent.spell} is not on the ${spec} bar`);
        if (entry.target !== "self" && entry.target !== "aim" && me.target !== now.intent.target) inputs.push({ kind: "target", unit: now.intent.target });
        inputs.push({ kind: "action", n });
      }
      for (const key of applyInputs(world, me, bar, inputs, charms)) clientRefusals.set(key, (clientRefusals.get(key) ?? 0) + 1);
    }
  }
  step(world, systems);
}

const span = attemptSpan(world.events, world.run!.countdownEnd, world.time);
const review = reviewOf(world.events, { unit: me.id, spec, rotation: advisor.rotation, span, mainTank: world.run!.mainTank });
const t0 = performance.now();
const bot = botBaseline({ playbook, seed, start, difficulty, unit: me.id, name: me.name, span });
const botMs = performance.now() - t0;

const name = (id: number) => `${spellInfo(id).name} (${id})`;
const pct = (n: number, of: number) => (of > 0 ? `${((100 * n) / of).toFixed(1)} %` : "–");
const perSecond = (o: Output, v: number) => (o.combatMs > 0 ? v / (o.combatMs / 1000) : 0);
const perMinute = (o: Output, spell: number) => (o.combatMs > 0 ? ((o.casts.find((c) => c.spell === spell)?.count ?? 0) / (o.combatMs / 60000)) : 0);
const a = review.agreement;
console.log(`${review.name} (${spec}), seed ${seed}: attempt ${(span.from / 1000).toFixed(1)}–${(span.to / 1000).toFixed(1)} s, combat ${(review.output.combatMs / 1000).toFixed(1)} s`);
console.log(`agreement ${pct(a.agreed, a.casts)} (${a.agreed} of ${a.casts}), exact ${pct(a.exact, a.casts)}${a.fit !== null ? `, fit ${pct(a.fit, a.casts)}` : ""}`);
for (const c of a.confusion.slice(0, 5)) console.log(`  ${c.advised ?? `(${c.hold ?? "none"})`} → ${name(c.spell)}${c.off ? " (off)" : ""}: ${c.count}×`);
if (a.others.length) console.log(`others: ${a.others.map((o) => `${name(o.spell)} ${o.count}×`).join(", ")}`);
console.log(`refused: server ${review.refusals.reduce((s, r) => s + r.count, 0)} (${review.refusals.map((r) => `${r.reason} ${r.count}`).join(", ")}), client ${[...clientRefusals].map(([k, n]) => `${k} ${n}`).join(", ") || "0"}`);
console.log(`idle ${(review.idle.ms / 1000).toFixed(1)} s (${pct(review.idle.ms, review.idle.combatMs)} of combat alive)`);
for (const p of review.procs) console.log(`proc ${name(p.aura)} → ${name(p.spell)}: ${p.used} of ${p.windows}`);
for (const k of review.keptUp) console.log(`kept up ${name(k.aura)} on ${k.holder}: you ${pct(k.uptime, 1)} (${k.lapses} lapses), bot ${pct(bot.keptUp.find((b) => b.aura === k.aura && b.holder === k.holder)?.uptime ?? 0, 1)}`);
const o = review.output, b = bot.output;
console.log(`per second: damage you ${perSecond(o, o.damage).toFixed(0)} bot ${perSecond(b, b.damage).toFixed(0)}; healing you ${perSecond(o, o.healing).toFixed(0)} bot ${perSecond(b, b.healing).toFixed(0)}; taken you ${perSecond(o, o.taken).toFixed(0)} bot ${perSecond(b, b.taken).toFixed(0)}`);
console.log(`deaths you ${o.deaths} bot ${b.deaths}; result you ${o.result ?? "–"} bot ${b.result ?? "–"}; bot run ${botMs.toFixed(0)} ms`);
for (const spell of [...new Set([...o.casts.map((c) => c.spell), ...b.casts.map((c) => c.spell)])]) console.log(`  ${name(spell)}: you ${perMinute(o, spell).toFixed(1)}/min, bot ${perMinute(b, spell).toFixed(1)}/min`);
if (follow) {
  const healer = me.role === "healer";
  const mine = perSecond(o, healer ? o.healing : o.damage), theirs = perSecond(b, healer ? b.healing : b.damage);
  const agreementOk = a.casts > 0 && (healer ? a.fit ?? 0 : a.agreed) / a.casts >= 0.95;
  const outputOk = theirs > 0 && Math.abs(mine - theirs) / theirs <= 0.1;
  console.log(`check: agreement ≥ 95 %: ${agreementOk ? "yes" : "NO"}; ${healer ? "effective healing" : "damage"} within 10 % of the bot's: ${outputOk ? "yes" : "NO"} (${pct(mine - theirs, theirs)})`);
  if (!agreementOk || !outputOk) process.exitCode = 1;
}
```
An `aim` entry needs no click: the boss is his selection from the start (as on the page); a click would go through `clientTargetUnit`, the raid frame's path, built for members.

- [x] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean.

- [x] **Step 3: Run the four cases**

Run, one after another:
```bash
node tools/review.ts --playbook server/playbooks/dummy.json --slot mt --seed 7 --seconds 120 --follow
node tools/review.ts --playbook server/playbooks/dummy.json --slot ot --seed 7 --seconds 120 --follow
node tools/review.ts --playbook server/playbooks/marrowgar.json --slot healers --cls druid --seed 7 --seconds 180 --follow
node tools/review.ts --playbook server/playbooks/marrowgar.json --slot healers --cls priest --seed 7 --seconds 180 --follow
```
Expected: each prints the review and a `check:` line. Copy all four outputs into the hand-off note. A `NO` is reported with its numbers and the confusion list, never tuned away; the controller takes it to Fable (the thresholds are [I]). Also note each run's "bot run … ms" (the worker's cost in Node).

- [ ] **Step 4: Golden**

Run: `node tools/golden.ts`
Expected: "all 36 runs identical".

- [ ] **Step 5: Hand to the controller** (message: `Combo trainer T2 Task 7: tools/review.ts`, with the four outputs).

---

### Task 8: The review's words

**Files:**
- Create: `src/training/reviewWords.ts`
- Modify: `src/training/actionBar.ts` (`hudSpells`, about l.150–160; import `KITS`)
- Test: `tests/training-review-words.test.ts` (create)

- [ ] **Step 1: Write the failing tests**

Create `tests/training-review-words.test.ts`:
```ts
// Combo trainer T2 Task 8: the review panel's words (reviewWords.ts) in enGB and deDE, and that every spell they name is loaded (hudSpells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { keptUpList, procList, type Review } from "../src/engine/review.ts";
import type { BotBaseline } from "../src/engine/baseline.ts";
import { usableSpellOf } from "../src/tactics/pageSpells.ts";
import { ACTION_BARS, hudSpells, serverError } from "../src/training/actionBar.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { REVIEW_WORDS, reviewModel, type ReviewNames } from "../src/training/reviewWords.ts";

const DK = ROTATIONS["deathknight:tank"]!;
const IT = 49909, HS = 55262, IBF = 48792, FF = 55095, BP = 55078, RS = 56815, WINDOW = 56817;
const NAMES: Record<string, Record<number, string>> = {
  enGB: { [IT]: "Icy Touch", [HS]: "Heart Strike", [IBF]: "Icebound Fortitude", [FF]: "Frost Fever", [BP]: "Blood Plague", [RS]: "Rune Strike" },
  deDE: { [IT]: "Eisige Berührung", [HS]: "Herzstoß", [IBF]: "Eisige Gegenwehr", [FF]: "Frostfieber", [BP]: "Blutseuche", [RS]: "Runenstoß" },
};
const names = (locale: "enGB" | "deDE"): ReviewNames => ({
  spell: (id) => { const n = NAMES[locale]![id]; if (!n) throw new Error(`no name ${id}`); return n; },
  error: (key) => `<${key}>`,
});
const output = (damage: number, casts: { spell: number; count: number }[]) =>
  ({ combatMs: 30000, damage, healing: 0, overheal: 0, taken: 60000, deaths: 0, result: null, casts });
const REVIEW: Review = {
  unit: 1, name: "Valdris", spec: "deathknight:tank", span: { from: 10000, to: 40000 },
  agreement: { casts: 4, agreed: 3, exact: 3, fit: null, confusion: [{ advised: "icy-touch", spell: HS, off: false, count: 1 }], others: [{ spell: IBF, count: 1 }] },
  refusals: [],
  idle: { ms: 1500, combatMs: 12500 },
  procs: [{ aura: WINDOW, entry: "rune-strike", spell: RS, windows: 0, used: 0 }],
  keptUp: [{ aura: FF, holder: "aim", uptime: 0.96, lapses: 1 }, { aura: BP, holder: "aim", uptime: 0.9, lapses: 2 }],
  output: output(103680, [{ spell: HS, count: 10 }, { spell: IT, count: 3 }]),
};
const BOT: BotBaseline = { name: "Valdris", output: output(108000, [{ spell: HS, count: 11 }, { spell: IT, count: 3 }]), keptUp: [{ aura: FF, holder: "aim", uptime: 0.98, lapses: 0 }, { aura: BP, holder: "aim", uptime: 0.97, lapses: 0 }] };
const texts = (cells: { text: string }[][]) => cells.map((row) => row.map((c) => c.text));

test("the review in enGB: decisions, idle, procs, kept up, output and casts beside the bot", () => {
  const m = reviewModel("enGB", REVIEW, DK, { state: "done", baseline: BOT }, new Map([["SPELL_FAILED_NOT_READY", 2]]), names("enGB"));
  assert.equal(m.title, "Review of the attempt");
  const [decisions, idle, procs, kept, out, casts] = m.blocks;
  assert.deepEqual(decisions!.lines, ["Advised button pressed: 75 % (3 of 4 casts)", "Other casts (not in the rotation): Icebound Fortitude 1×", "Presses refused: 2, mostly <SPELL_FAILED_NOT_READY>"]);
  assert.deepEqual(texts(decisions!.rows), [["Icy Touch — my Frost Fever is not on the target (and none on its way)", "→ Heart Strike", "1×"]]);
  assert.deepEqual(idle!.lines, ["1.5 s (12 % of the fight)"]);
  assert.deepEqual(texts(procs!.rows), [["Rune Strike is usable → Rune Strike", "0 of 0 used"]]);
  assert.deepEqual(texts([kept!.head!]), [["", "You", "Valdris as a bot"]]);
  assert.deepEqual(texts(kept!.rows), [["Frost Fever — my target", "96 % (lapses: 1)", "98 %"], ["Blood Plague — my target", "90 % (lapses: 2)", "97 %"]]);
  assert.deepEqual(texts(out!.rows), [["Damage", "3,456", "3,600"], ["Damage taken", "2,000", "2,000"], ["Deaths", "0", "0"], ["Result", "not decided", "not decided"]]);
  assert.equal(out!.lines[0], REVIEW_WORDS.enGB.divergence);
  assert.deepEqual(texts(casts!.rows), [["Heart Strike", "20.0", "22.0"], ["Icy Touch", "6.0", "6.0"]]);
});

test("the review in deDE; the bot's column while it is computed and when it failed", () => {
  const m = reviewModel("deDE", REVIEW, DK, { state: "computing" }, new Map(), names("deDE"));
  const [decisions, idle, , kept, out] = m.blocks;
  assert.equal(m.title, "Auswertung des Versuchs");
  assert.deepEqual(decisions!.lines, ["Empfohlene Taste gedrückt: 75 % (3 von 4 Zaubern)", "Andere Zauber (nicht in der Rotation): Eisige Gegenwehr 1×"]);
  assert.deepEqual(texts(decisions!.rows), [["Eisige Berührung — Frostfieber von mir ist nicht auf dem Ziel (und keiner unterwegs)", "→ Herzstoß", "1×"]]);
  assert.deepEqual(idle!.lines, ["1,5 s (12 % des Kampfes)"]);
  assert.deepEqual(texts(kept!.rows)[0], ["Frostfieber — mein Ziel", "96 % (Lücken: 1)", "…"]);
  assert.deepEqual(texts(out!.rows)[0], ["Schaden", "3.456", "…"]);
  assert.deepEqual(out!.lines, [REVIEW_WORDS.deDE.divergence, REVIEW_WORDS.deDE.computing]);
  const failed = reviewModel("deDE", REVIEW, DK, { state: "failed", error: "x" }, new Map(), names("deDE"));
  assert.equal(failed.blocks[4]!.lines[1], "der Lauf des Bots ist fehlgeschlagen: x");
});

test("a healer's decisions: fit first, the exact pick beside; overheal; the server's refusals by the client's key", () => {
  const DRUID = ROTATIONS["druid:healer"]!;
  const healer: Review = { ...REVIEW, spec: "druid:healer", agreement: { ...REVIEW.agreement, fit: 4, exact: 2, confusion: [], others: [] },
    refusals: [{ spell: HS, reason: "cooldown", count: 3 }], output: { ...REVIEW.output, damage: 0, healing: 90000, overheal: 10000 } };
  const m = reviewModel("enGB", healer, DRUID, { state: "computing" }, new Map(), names("enGB"));
  assert.deepEqual(m.blocks[0]!.lines, ["Fits the advice (spell and target): 100 % (4 of 4 casts)", "Exactly the advised target: 50 % (2 of 4 casts)", `Presses refused: 3, mostly <${serverError("cooldown", HS)}>`]);
  assert.deepEqual(texts(m.blocks[4]!.rows).slice(0, 2), [["Effective healing", "3,000", "…"], ["Overheal", "10 %", "…"]]);
});

test("every spell the review names for a spec is loaded: its kit, its kept-up auras, its procs' spells and their conditions' client spells", () => {
  for (const spec of Object.keys(ACTION_BARS)) {
    const rotation = ROTATIONS[spec];
    if (!rotation) continue;
    const loaded = new Set(hudSpells(bossOf("dummy"), spec));
    const named = [...KITS[spec]!, ...keptUpList(rotation).map((k) => k.aura), ...procList(rotation).flatMap((p) => [p.spell, usableSpellOf(p.aura) ?? p.aura])];
    for (const spell of named) assert.ok(loaded.has(spell), `${spec}: spell ${spell} is not loaded`);
  }
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/training-review-words.test.ts`
Expected: FAIL: cannot find module `../src/training/reviewWords.ts`.

- [ ] **Step 3: hudSpells**

In `src/training/actionBar.ts` add `import { KITS } from "../engine/character/specs.ts";` and change `hudSpells`'s return:
```ts
  return [...new Set([...(bar?.spells ?? []), ...(bar?.auras ?? []), ...(spec === null ? [] : [...hintSpells(spec), ...(KITS[spec] ?? [])]), ...spellsNamed(module), ...providerDebuffSpells()])];
```
Add to its doc comment: `and (combo trainer T2) the spec's kit spells, which the review's casts per minute name (specs.ts KITS).`

- [ ] **Step 4: Implement `src/training/reviewWords.ts`**

```ts
// The combo trainer's review in words (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): the panel's
// blocks as text cells in the reader's language. Our labels (enGB and deDE, docs/BROWSER-TEXT.md); spell names from the page (Spell.dbc);
// the conditions, holds and entry targets in the tactics editor's words (tactics/labels.ts); the refusals in the client's own
// (GlobalStrings: actionBar.ts serverError for the server's, the client's keys as inputs.ts gives them). Pure: Review.ts draws it.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import { LABELS as TACTICS_LABELS } from "../tactics/labels.ts";
import { condText, holdText, targetText } from "../tactics/rotationWords.ts";
import type { ResolvedRotation } from "../engine/rotation.ts";
import type { Confusion, Output, Review } from "../engine/review.ts";
import type { BotBaseline } from "../engine/baseline.ts";
import { serverError } from "./actionBar.ts";

export interface ReviewWords {
  title: string; endAttempt: string; again: string; newSeed: string;
  decisions: string; agreement: string; fit: string; exact: string; ofCasts: string; noCasts: string; nothingAdvised: string; offEntry: string; others: string; refused: string;
  idle: string; idleValue: string;
  procs: string; procValue: string; noProcs: string;
  keptUp: string; you: string; botColumn: string; lapses: string; noKeptUp: string;
  output: string; damage: string; healing: string; overheal: string; taken: string; deaths: string; result: string; resultBoss: string; resultRaid: string; resultNone: string;
  casts: string; divergence: string; computing: string; failed: string;
}
export const REVIEW_WORDS: Readonly<Record<ClientLocale, ReviewWords>> = {
  enGB: {
    title: "Review of the attempt", endAttempt: "End attempt", again: "Again, same seed", newSeed: "New seed",
    decisions: "Decisions", agreement: "Advised button pressed", fit: "Fits the advice (spell and target)", exact: "Exactly the advised target",
    ofCasts: "{pct} % ({n} of {total} casts)", noCasts: "no casts of the rotation", nothingAdvised: "nothing advised", offEntry: "off in the rotation",
    others: "Other casts (not in the rotation)", refused: "Presses refused: {n}, mostly {reason}",
    idle: "Idle global cooldown", idleValue: "{seconds} s ({pct} % of the fight)",
    procs: "Procs", procValue: "{used} of {windows} used", noProcs: "this rotation waits for no proc",
    keptUp: "Kept up", you: "You", botColumn: "{name} as a bot", lapses: "lapses: {n}", noKeptUp: "this rotation keeps no aura up",
    output: "Per second of the fight", damage: "Damage", healing: "Effective healing", overheal: "Overheal", taken: "Damage taken", deaths: "Deaths",
    result: "Result", resultBoss: "boss defeated", resultRaid: "raid defeated", resultNone: "not decided",
    casts: "Casts per minute",
    divergence: "Your fight parts from the bot's at your first different action: totals per attempt are compared, never moment by moment.",
    computing: "the bot's run is being computed …", failed: "the bot's run failed: {error}",
  },
  deDE: {
    title: "Auswertung des Versuchs", endAttempt: "Versuch beenden", again: "Nochmal, gleicher Seed", newSeed: "Neuer Seed",
    decisions: "Entscheidungen", agreement: "Empfohlene Taste gedrückt", fit: "Passt zur Empfehlung (Zauber und Ziel)", exact: "Genau das empfohlene Ziel",
    ofCasts: "{pct} % ({n} von {total} Zaubern)", noCasts: "keine Zauber der Rotation", nothingAdvised: "nichts empfohlen", offEntry: "in der Rotation aus",
    others: "Andere Zauber (nicht in der Rotation)", refused: "Abgelehnte Tastendrücke: {n}, meist {reason}",
    idle: "Ungenutzte globale Abklingzeit", idleValue: "{seconds} s ({pct} % des Kampfes)",
    procs: "Procs", procValue: "{used} von {windows} genutzt", noProcs: "diese Rotation wartet auf keinen Proc",
    keptUp: "Aufrechterhalten", you: "Du", botColumn: "{name} als Bot", lapses: "Lücken: {n}", noKeptUp: "diese Rotation hält keine Aura aufrecht",
    output: "Pro Sekunde des Kampfes", damage: "Schaden", healing: "Effektive Heilung", overheal: "Überheilung", taken: "Erlittener Schaden", deaths: "Tode",
    result: "Ergebnis", resultBoss: "Boss besiegt", resultRaid: "Schlachtzug besiegt", resultNone: "nicht entschieden",
    casts: "Zauber pro Minute",
    divergence: "Dein Kampf trennt sich von dem des Bots bei deiner ersten anderen Aktion: verglichen werden die Summen des Versuchs, nie Moment für Moment.",
    computing: "der Lauf des Bots wird berechnet …", failed: "der Lauf des Bots ist fehlgeschlagen: {error}",
  },
};

/** A table cell: its text and, for a spell, the spell whose Spell.dbc icon goes before it. */
export interface Cell { text: string; spell?: number }
export interface Block { title: string; lines: string[]; head?: Cell[]; rows: Cell[][] }
export interface ReviewModel { title: string; blocks: Block[] }
export type BaselineState = { state: "computing" } | { state: "failed"; error: string } | { state: "done"; baseline: BotBaseline };
/** The page's names: a spell's from Spell.dbc, a GlobalStrings key's text (actionBar.ts errorText). */
export interface ReviewNames { spell(id: number): string; error(key: string): string }

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = values[key];
    if (value === undefined) throw new Error(`review words: no value for {${key}} in "${text}"`);
    return value;
  });
}

/**
 * The review as six blocks (decisions, idle, procs, kept up, output, casts per minute), the bot's column from `bot` ("…" while computed).
 * `clientRefusals`: the client's own refusals by GlobalStrings key, counted beside the stream [open question 2].
 */
export function reviewModel(locale: ClientLocale, review: Review, rotation: ResolvedRotation, bot: BaselineState, clientRefusals: ReadonlyMap<string, number>, names: ReviewNames): ReviewModel {
  const l = TACTICS_LABELS[locale], w = REVIEW_WORDS[locale];
  const format = new Intl.NumberFormat(locale === "deDE" ? "de-DE" : "en-GB", { maximumFractionDigits: 0 });
  const format1 = new Intl.NumberFormat(locale === "deDE" ? "de-DE" : "en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const done = bot.state === "done" ? bot.baseline : null;
  const role = review.spec.split(":")[1];
  const head: Cell[] = [{ text: "" }, { text: w.you }, { text: fill(w.botColumn, { name: review.name }) }];
  const pending: Cell = { text: "…" };

  // Decisions (spec "The review" 1).
  const a = review.agreement;
  const share = (k: number) => fill(w.ofCasts, { pct: format.format(a.casts > 0 ? (100 * k) / a.casts : 0), n: String(k), total: String(a.casts) });
  const lines = a.casts === 0 ? [w.noCasts] : a.fit !== null ? [`${w.fit}: ${share(a.fit)}`, `${w.exact}: ${share(a.exact)}`] : [`${w.agreement}: ${share(a.agreed)}`];
  if (a.others.length) lines.push(`${w.others}: ${a.others.map((o) => `${names.spell(o.spell)} ${o.count}×`).join(", ")}`);
  const refused = new Map(clientRefusals);
  for (const r of review.refusals) { const key = serverError(r.reason, r.spell, r.result); refused.set(key, (refused.get(key) ?? 0) + r.count); }
  const refusedTotal = [...refused.values()].reduce((sum, n) => sum + n, 0);
  if (refusedTotal > 0) lines.push(fill(w.refused, { n: String(refusedTotal), reason: names.error([...refused].sort((x, y) => y[1] - x[1])[0]![0]) }));
  const advisedCell = (c: Confusion): Cell => {
    if (c.advised === null) return { text: c.hold ? holdText(l, c.hold) : w.nothingAdvised };
    const entry = rotation.entries.find((e) => e.id === c.advised);
    if (!entry) throw new Error(`review words: the rotation "${rotation.spec}" has no entry "${c.advised}"`);
    const why = entry.when.map((cond) => condText(l, cond, names.spell)).join(` ${l.rotation.and} `);
    return { text: why ? `${names.spell(entry.spell)} — ${why}` : names.spell(entry.spell), spell: entry.spell };
  };
  const decisions: Block = {
    title: w.decisions, lines,
    rows: a.confusion.slice(0, 5).map((c) => [advisedCell(c), { text: `→ ${names.spell(c.spell)}${c.off ? ` (${w.offEntry})` : ""}`, spell: c.spell }, { text: `${c.count}×` }]),
  };

  // Idle (2).
  const idle: Block = { title: w.idle, rows: [], lines: [fill(w.idleValue, { seconds: format1.format(review.idle.ms / 1000), pct: format.format(review.idle.combatMs > 0 ? (100 * review.idle.ms) / review.idle.combatMs : 0) })] };

  // Procs (3): the aura's condition in the tactics editor's words (a server-only window reads as its client spell being usable).
  const procs: Block = {
    title: w.procs, lines: review.procs.length ? [] : [w.noProcs],
    rows: review.procs.map((p) => [
      { text: `${condText(l, { kind: "buffUp", spell: p.aura, arg: true }, names.spell)} → ${names.spell(p.spell)}`, spell: p.spell },
      { text: fill(w.procValue, { used: String(p.used), windows: String(p.windows) }) },
    ]),
  };

  // Kept up (4).
  const percent = (x: number) => `${format.format(x * 100)} %`;
  const kept: Block = {
    title: w.keptUp, lines: review.keptUp.length ? [] : [w.noKeptUp], head,
    rows: review.keptUp.map((k) => {
      const theirs = done?.keptUp.find((b) => b.aura === k.aura && b.holder === k.holder);
      return [{ text: `${names.spell(k.aura)} — ${targetText(l, k.holder)}`, spell: k.aura }, { text: `${percent(k.uptime)} (${fill(w.lapses, { n: String(k.lapses) })})` }, theirs ? { text: percent(theirs.uptime) } : pending];
    }),
  };

  // Output (5), by role: damage for all but healers, healing and overheal for healers, damage taken for tanks.
  const perSecond = (o: Output, v: number) => format.format(o.combatMs > 0 ? v / (o.combatMs / 1000) : 0);
  const measures: [string, (o: Output) => string][] = [
    ...(role !== "healer" ? [[w.damage, (o: Output) => perSecond(o, o.damage)] as [string, (o: Output) => string]] : []),
    ...(role === "healer" ? [
      [w.healing, (o: Output) => perSecond(o, o.healing)] as [string, (o: Output) => string],
      [w.overheal, (o: Output) => percent(o.healing + o.overheal > 0 ? o.overheal / (o.healing + o.overheal) : 0)] as [string, (o: Output) => string],
    ] : []),
    ...(role === "tank" ? [[w.taken, (o: Output) => perSecond(o, o.taken)] as [string, (o: Output) => string]] : []),
    [w.deaths, (o) => String(o.deaths)],
    [w.result, (o) => (o.result === "boss" ? w.resultBoss : o.result === "raid" ? w.resultRaid : w.resultNone)],
  ];
  const out: Block = {
    title: w.output, head,
    lines: [w.divergence, ...(bot.state === "computing" ? [w.computing] : bot.state === "failed" ? [fill(w.failed, { error: bot.error })] : [])],
    rows: measures.map(([label, of]) => [{ text: label }, { text: of(review.output) }, done ? { text: of(done.output) } : pending]),
  };

  // Casts per minute (5), his and the bot's spells, his most cast first.
  const perMinute = (o: Output, spell: number) => format1.format(o.combatMs > 0 ? (o.casts.find((c) => c.spell === spell)?.count ?? 0) / (o.combatMs / 60000) : 0);
  const spells = [...new Set([...review.output.casts.map((c) => c.spell), ...(done?.output.casts.map((c) => c.spell) ?? [])])];
  const casts: Block = {
    title: w.casts, lines: [], head,
    rows: spells.map((spell) => [{ text: names.spell(spell), spell }, { text: perMinute(review.output, spell) }, done ? { text: perMinute(done.output, spell) } : pending]),
  };
  return { title: w.title, blocks: [decisions, idle, procs, kept, out, casts] };
}
```
If the typecheck rejects `{ kind: "buffUp", spell, arg: true }` as a `Check`, import `type Check` from `../engine/rotation.ts` and write `{ kind: "buffUp", spell: p.aura, arg: true } satisfies Check`.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/training-review-words.test.ts` then `npm run typecheck` then `npm test` then `node tools/golden.ts`
Expected: PASS; clean; the suite passes (tests/training-hud-bar.test.ts and training-advice-words.test.ts read hudSpells too); "all 36 runs identical". If the deDE condition or target words differ from the expected strings, the test's expectation is wrong only if labels.ts says otherwise: copy labels.ts's words into the test and say so in the hand-off note. The enGB and deDE number formats come from Node's ICU (`Intl.NumberFormat`); if it prints other separators, report the Node version.

- [ ] **Step 6: Hand to the controller** (message: `Combo trainer T2 Task 8: the review's words`).

---

### Task 9: The panel, "End attempt" and the training page

Written on open questions 2 and 6's recommendations.

**Files:**
- Create: `src/training/Review.ts`
- Modify: `src/training/main.ts` (imports l.6, l.27; after `const hud = new Hud(...)` about l.225; `beforeStep`'s `applyInputs` loop about l.262; the frame loop about l.301–307; `window.training` about l.336)
- Modify: `docs/BROWSER-TEXT.md`

- [ ] **Step 1: The panel**

Create `src/training/Review.ts`:
```ts
// The combo trainer's review panel (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): over the paused
// world after an attempt it draws reviewWords.ts's model, spell icons from Spell.dbc before their names; its buttons "Again, same seed",
// "New seed" (ours) and the client's Close (GlobalStrings CLOSE). The "End attempt" button sits above the assist switch (visual, never
// chat-only). Our labels: reviewWords.ts REVIEW_WORDS (enGB and deDE).

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { SpellInfo } from "./Hud.ts";
import { errorText } from "./actionBar.ts";
import { REVIEW_WORDS, type Cell, type ReviewModel } from "./reviewWords.ts";

export interface ReviewPanelOptions {
  locale: ClientLocale;
  strings: ReadonlyMap<string, string>;
  spells: ReadonlyMap<number, SpellInfo>;
  iconUrl(icon: string): Promise<string | undefined>;
  onEnd(): void;
  onAgain(): void;
  onNewSeed(): void;
}

const CSS = `
#hud .attempt-end { position: absolute; right: 14px; bottom: 78px; font: 12px system-ui, sans-serif; padding: 4px 10px; background: rgba(40,12,12,.8); color: #f2d0d0; border: 1px solid #a33; border-radius: 5px; cursor: pointer; pointer-events: auto; }
#hud .attempt-end:disabled { opacity: .4; cursor: default; }
#hud .review { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(780px, 92vw); max-height: 86vh; overflow: auto; background: rgba(10,12,16,.95); border: 1px solid #3a3f4a; border-radius: 8px; padding: 14px 18px; pointer-events: auto; font-size: 13px; }
#hud .review h2 { margin: 0 0 8px; font-size: 17px; }
#hud .review h3 { margin: 12px 0 4px; font-size: 14px; color: #3cf06e; }
#hud .review table { border-collapse: collapse; width: 100%; margin-top: 4px; }
#hud .review td, #hud .review th { padding: 2px 6px; text-align: left; vertical-align: middle; font-weight: normal; }
#hud .review th { color: #aaa; }
#hud .review .icon { display: inline-block; width: 18px; height: 18px; margin-right: 5px; vertical-align: middle; border-radius: 3px; background: #222 center/cover; }
#hud .review .buttons { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
#hud .review button { font: 13px system-ui, sans-serif; padding: 5px 12px; background: #1b1e24; color: #ddd; border: 1px solid #3a3f4a; border-radius: 5px; cursor: pointer; }
`;

export class ReviewPanel {
  readonly #options: ReviewPanelOptions;
  readonly #end: HTMLButtonElement;
  readonly #panel: HTMLElement;

  constructor(root: HTMLElement, options: ReviewPanelOptions) {
    this.#options = options;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    this.#end = this.#button(REVIEW_WORDS[options.locale].endAttempt, () => options.onEnd());
    this.#end.className = "attempt-end";
    this.#end.disabled = true;
    root.append(this.#end);
    this.#panel = document.createElement("div");
    this.#panel.className = "review";
    this.#panel.hidden = true;
    root.append(this.#panel);
  }

  /** The end button usable: after the countdown, before the attempt has ended. */
  endable(on: boolean): void { if (this.#end.disabled === on) this.#end.disabled = !on; }

  show(model: ReviewModel): void {
    const w = REVIEW_WORDS[this.#options.locale];
    const p = this.#panel;
    p.replaceChildren();
    const title = document.createElement("h2");
    title.textContent = model.title;
    p.append(title);
    for (const block of model.blocks) {
      const h = document.createElement("h3");
      h.textContent = block.title;
      p.append(h);
      for (const line of block.lines) { const d = document.createElement("div"); d.textContent = line; p.append(d); }
      if (block.rows.length) {
        const table = document.createElement("table");
        if (block.head) table.append(this.#row(block.head, "th"));
        for (const row of block.rows) table.append(this.#row(row, "td"));
        p.append(table);
      }
    }
    const buttons = document.createElement("div");
    buttons.className = "buttons";
    buttons.append(
      this.#button(w.again, () => this.#options.onAgain()),
      this.#button(w.newSeed, () => this.#options.onNewSeed()),
      this.#button(errorText(this.#options.strings, "CLOSE"), () => { p.hidden = true; }),
    );
    p.append(buttons);
    p.hidden = false;
  }

  #row(cells: readonly Cell[], tag: "td" | "th"): HTMLTableRowElement {
    const tr = document.createElement("tr");
    for (const cell of cells) {
      const td = document.createElement(tag);
      if (cell.spell !== undefined) {
        const icon = document.createElement("span");
        icon.className = "icon";
        const name = this.#options.spells.get(cell.spell)?.icon;
        if (name) void this.#options.iconUrl(name).then((url) => { if (url) icon.style.backgroundImage = `url(${url})`; });
        td.append(icon);
      }
      td.append(cell.text);
      tr.append(td);
    }
    return tr;
  }

  #button(text: string, click: () => void): HTMLButtonElement {
    const b = document.createElement("button");
    b.textContent = text;
    // The game's canvas does not see the click (the assist switch does the same, Hud.ts).
    b.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
    b.addEventListener("click", click);
    return b;
  }
}
```

- [ ] **Step 2: main.ts**

(a) Imports: `import { fightOver, inWorld } from "../engine/world.ts";`, `import { barOf, errorText, hudSpells } from "./actionBar.ts";`, and:
```ts
import { attemptSpan, reviewOf, type Review } from "../engine/review.ts";
import type { BaselineAnswer, BaselineRequest } from "../engine/baseline.ts";
import { ReviewPanel } from "./Review.ts";
import { reviewModel, type BaselineState, type ReviewNames } from "./reviewWords.ts";
```

(b) Right after the `const hud = new Hud(...)` statement:
```ts
  // The combo trainer's review (T2): an attempt runs from the pull (review.ts attemptSpan) until the fight is over, the human dies, or he
  // ends it by the button; the world then pauses, the review opens, and the bot's run on the same seed (baseline.ts) is computed in a Web
  // Worker [Fable, 7 Dec 2026, Q5] and filled in when it comes. The client's own refusals are counted beside the stream (open question 2).
  const advisor = me ? advisorOf(me) : undefined;
  const clientRefusals = new Map<string, number>();
  let attempt: { review: Review; bot: BaselineState } | null = null;
  const reviewNames: ReviewNames = {
    spell: (id) => { const s = spells.get(id); if (!s) throw new Error(`the review names spell ${id}, whose Spell.dbc record is not loaded (actionBar.ts hudSpells)`); return s.name; },
    error: (key) => errorText(strings, key),
  };
  const reload = (next: number): void => { const p = new URLSearchParams(location.search); p.set("seed", String(next)); location.search = p.toString(); };
  const panel = me && spec !== null && advisor ? new ReviewPanel(document.getElementById("hud")!, {
    locale, strings, spells, iconUrl,
    onEnd: () => endAttempt(), onAgain: () => reload(seed), onNewSeed: () => reload(Math.floor(Math.random() * 1e9)),
  }) : null;
  const drawReview = (): void => { if (attempt && panel && advisor) panel.show(reviewModel(locale, attempt.review, advisor.rotation, attempt.bot, clientRefusals, reviewNames)); };
  const endAttempt = (): void => {
    if (attempt || !me || !advisor || spec === null || !panel || world.run!.counting) return;
    driver.paused = true;
    const span = attemptSpan(world.events, world.run!.countdownEnd, world.time);
    const current = { review: reviewOf(world.events, { unit: me.id, spec, rotation: advisor.rotation, span, mainTank: world.run!.mainTank }), bot: { state: "computing" } as BaselineState };
    attempt = current;
    drawReview();
    const worker = new Worker(new URL("./baselineWorker.ts", import.meta.url), { type: "module" });
    const done = (bot: BaselineState): void => { worker.terminate(); current.bot = bot; drawReview(); };
    worker.addEventListener("message", (event: MessageEvent<BaselineAnswer>) => done(event.data.ok ? { state: "done", baseline: event.data.baseline } : { state: "failed", error: event.data.error }));
    worker.addEventListener("error", (event) => done({ state: "failed", error: event.message }));
    worker.postMessage({ playbook, seed, start, difficulty, unit: me.id, name: me.name, span } satisfies BaselineRequest);
  };
```

(c) In `beforeStep`, replace
```ts
      for (const key of applyInputs(w, me, bar, step, module.charms)) hud.error(key, performance.now());
```
by
```ts
      for (const key of applyInputs(w, me, bar, step, module.charms)) {
        hud.error(key, performance.now());
        // The review's count of the client's own refusals (T2), from the pull on.
        if (!w.run!.counting) clientRefusals.set(key, (clientRefusals.get(key) ?? 0) + 1);
      }
```

(d) In `frame`, the Mover stands while the world is paused: `if (mover && me?.alive && !driver.paused) {`; and after `driver.advance(elapsed, now);`:
```ts
    // The attempt ends by itself when the fight is over or the human died (T2); the end button only between the pull and its end.
    if (panel && me && !attempt && !world.run!.counting && (fightOver(world) !== null || !me.alive)) endAttempt();
    panel?.endable(!attempt && !world.run!.counting);
```

(e) `window.training` gains `endAttempt` and `attempt: () => attempt` (for the browser checks).

- [ ] **Step 3: BROWSER-TEXT.md**

Add to the training-page table:
```
| `src/training/reviewWords.ts`, `src/training/Review.ts` (the combo trainer's review, T2) | `End attempt` / `Versuch beenden`; `Again, same seed` / `Nochmal, gleicher Seed`; `New seed` / `Neuer Seed`; the panel's title, block titles and phrases in REVIEW_WORDS (`Review of the attempt` / `Auswertung des Versuchs`, `Decisions` / `Entscheidungen`, `Advised button pressed` / `Empfohlene Taste gedrückt`, `Fits the advice (spell and target)` / `Passt zur Empfehlung (Zauber und Ziel)`, `Idle global cooldown` / `Ungenutzte globale Abklingzeit`, `Kept up` / `Aufrechterhalten`, `{name} as a bot` / `{name} als Bot`, `Per second of the fight` / `Pro Sekunde des Kampfes`, `Casts per minute` / `Zauber pro Minute`, the divergence line, and the rest of the record) | The review is the owner's combo trainer (7 Dec 2026); no client source. The rest is game data or the tactics editor's words: spell names and icons from Spell.dbc, the conditions, holds and targets from src/tactics/labels.ts, the refusals' texts and the Close button from GlobalStrings (`CLOSE`, the server's SPELL_FAILED_* by actionBar.ts serverError). |
```

- [ ] **Step 4: Typecheck, tests, golden**

Run: `npm run typecheck` then `npm test` then `node tools/golden.ts`
Expected: clean; pass; "all 36 runs identical".

- [ ] **Step 5: Hand to the controller** (message: `Combo trainer T2 Task 9: the review panel and the attempt`). The browser check is Task 10.

---

### Task 10: Browser checks

**Files:** none (checks only). Use the preview servers `gateway` and `web` (.claude/launch.json); the training page is `http://localhost:5174/training.html?...`. Read the page through `window.training` (`world`, `driver`, `frameTimes`, `endAttempt`, `attempt()`) and the DOM; screenshots only where the look matters. To play the advice without a human, click the glowing button and, for a healer, the glowing raid row, through their own mousedown handlers (the visual controls' real path), for example:
```js
window.__press = setInterval(() => {
  const row = document.querySelector("#hud .member.advised");
  if (row && row.dataset.unit !== String(training.world.units.find((u) => u.ai.controlled).target)) row.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  document.querySelector("#hud .action.advised")?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
}, 100);
```
(`clearInterval(window.__press)` before ending the attempt.)

- [ ] **Step 1: The DK on the dummy, deDE, 60 s, ended by the button**

Open `http://localhost:5174/training.html?locale=deDE&boss=dummy&start=pull&mode=10n&slot=mt&cls=deathknight&seed=7`. During the countdown "Versuch beenden" is disabled. Start the press loop; at 70 s world time (`training.world.time`) stop it and click "Versuch beenden". The world pauses (`training.driver.paused`); the panel "Auswertung des Versuchs" shows: the agreement line ("Empfohlene Taste gedrückt: … %"), the idle line, the procs row for Runenstoß (0 von 0), Frostfieber and Blutseuche with your uptime against "Valdris als Bot", Schaden pro Sekunde against the bot, the casts per minute side by side. Note how long the bot's column took to fill (`performance.now()` before the click and when `training.attempt().bot.state` is "done") and whether `training.frameTimes` stayed low meanwhile (the worker is off the page's thread). No English word in the panel.

- [ ] **Step 2: "Nochmal, gleicher Seed"**

Click it: the address keeps `seed=7`, the page restarts the countdown, the first advice is Icy Touch again. Run the press loop for 20 s and compare the first five `clientCast` events (`spell`, `at`) with Step 1's (copy them there before the reload): the same.

- [ ] **Step 3: The same in enGB; "New seed" and the client's Close**

`locale=enGB`: the panel in English ("Review of the attempt", "Valdris as a bot"), no German word. "Close" (GlobalStrings) hides the panel; the world stays paused. "New seed" reloads with another `seed=`.

- [ ] **Step 4: Marrowgar as the druid**

`boss=marrowgar&slot=healers&cls=druid&seed=7` (deDE and enGB): run the press loop (rows and buttons) until the fight ends or the druid dies (the review opens by itself), or end at 90 s. The decisions block leads with "Passt zur Empfehlung (Zauber und Ziel)" and "Genau das empfohlene Ziel"; the output block shows "Effektive Heilung" and "Überheilung" against "Khaonan als Bot"; the kept-up block Rejuvenation, Lifebloom, Regrowth on the main tank.

- [ ] **Step 5: Console**

`read_console_messages` with errors only: none from the review, the worker or the panel.

- [ ] **Step 6: Hand to the controller** with what was seen per step (the numbers: agreement, idle, uptimes, damage and healing per second, the worker's time), and what was not verified.

---

### Task 11: Close the stage

**Files:**
- Modify: `docs/GAPS.md`

- [ ] **Step 1: The full checks**

Run: `npm run typecheck` then `npm test` then `node tools/golden.ts`
Expected: clean; pass; "all 36 runs identical".

- [ ] **Step 2: docs/GAPS.md**

Add a section "Combo trainer (T2)" below "Combo trainer (T1)" with the entries of the Gaps list below (one bullet each, in GAPS.md's form: **what** — kind — where — source), Fable's answers to the open questions where they changed a choice, Task 7's four `check:` lines and Task 10's worker time. In "Combo trainer (T1)", the bullet on the human's requests now reads that `clientCast` (T2) is in the stream.

- [ ] **Step 3: Hand to the controller** (message: `Combo trainer T2: GAPS.md`), with the stage report: tasks done, tests, tools/review.ts's four results, browser checks, what was not verified, and the Gaps section.

---

## Gaps

- **The client's own refusals are not in the stream**: the page and tools/review.ts count them beside it — not modelled — training/main.ts beforeStep, tools/review.ts — open question 2; the human-requests stage after T3.
- **The human's requests and movement are still only half in the stream**: `clientCast` names what began and when; the presses, selections, refused presses and movement are not, so a human run is not yet replay and rewind (owner decision 8) — not modelled — stream.ts, training/main.ts beforeStep — spec Gaps [Fable, 7 Dec 2026].
- **An `aim` aura's uptime is measured on the fight's boss, the main tank's on `run.mainTank` at the attempt's end** (a swap during the attempt, or diseases on an add, are not followed) — simplified — engine/review.ts holdersOf — open question 3.
- **Kept-up rule (b) reads "self" as the aura's holder** (an aim entry whose auras land on the caster) and needs a positive duration — ours — engine/review.ts keptUpList — open question 1.
- **Idle time at step resolution (50 ms)**, including the human's reaction after each GCD — simplified [I] — engine/review.ts idleOf — spec.
- **Proc windows do not tell expiry from use by another spell, and are timed by the aura events' step stamp** against the cast's exact ms — simplified — engine/review.ts procsOf — spec.
- **The heal target's grading (`fit`) is ours** — simplified (Fable approved it as the headline, 7 Dec 2026, Q3) — engine/advice.ts clientCastAdvice, casters.ts entryFits — open question 5.
- **The bot baseline is one seed; no spread** — simplified — engine/baseline.ts — spec Gaps.
- **A client cast of a human without an advisor writes no `clientCast`** (none exists today: every human spec with a kit has a rotation) — simplified — spells/runner.ts — this plan.
- **tools/review.ts's scripted human walks straight to his spot and avoids no burning ground**; its thresholds (95 %, 10 %) are [I] — simplified — tools/review.ts — open question 7.
- **The review is not kept**: closing the panel leaves the paused world; no history of attempts — missing — training/Review.ts — open question 6.
- **"Not exercised here" (spec "The review" 6), the attempt length and the start page's availability are T3's** — not built — spec "Stages".
- **The worker loads the engine's data a second time** (characters.json and the rotations) for each attempt — not measured beyond Task 10 — training/baselineWorker.ts.
