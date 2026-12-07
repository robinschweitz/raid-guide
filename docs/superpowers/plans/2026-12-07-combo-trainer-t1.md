# Combo trainer T1 (the next-button hint) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While the human plays, the action-bar button his class's rotation would press lights up, with one line saying why, computed by the bots' own decision code, without any effect on the run.

**Architecture:** casters.ts `decideFor` is split into a pure `rotationDecision` (views + rotation.ts `decide`) and the part that writes (`note`). A new advisor (src/engine/advice.ts) calls `rotationDecision` for the controlled unit with his own aim and his own rotation copy (`unit.ai.advisor`, never `unit.ai.rotation`); while a cast or GCD runs it also asks for `next`, with castability at the moment he is free. A coach system (src/engine/coach.ts, last in the step) keeps the answer in `unit.ai.advice` and emits an `advice` event when it changes. The HUD lights the button and the target's frame and words the reason with the tactics editor's condition words.

**Tech Stack:** TypeScript (Node ≥ 22.18 runs .ts directly), node:test, Vite for the training page, the engine under src/engine.

**Spec:** docs/superpowers/specs/2026-12-07-combo-trainer-design.md (approved by Fable 7 Dec 2026 with corrections).

**Rules for whoever runs this plan (AGENTS.md):** never read or print `.env`; never edit `server/playbooks/` or `server/rotations/`; no commits or pushes by the implementer: each task ends by handing the diff to the controller, who commits. Comments and docs in English. A task is done only after its tests pass and, where named, the browser check; say what was not verified. Game text from game data; our labels in enGB and deDE.

---

## File structure

| File | Change | Responsibility |
| --- | --- | --- |
| `src/engine/rotation.ts` | modify | `Hold` gains `"pull"` |
| `src/tactics/labels.ts` | modify | the `pull` hold's words, enGB and deDE |
| `src/engine/spells/castable.ts` | modify | `planCast`/`canCast` option `ignoreOwnCast` (default off) |
| `src/engine/spells/view.ts` | modify | `casterView` options `askAt`, `ignoreOwnCast` (default off) |
| `src/engine/casters.ts` | modify | pure `rotationDecision`; `decideFor` = it + `note`; `playbookJudgement`; the controlled-unit guard |
| `src/engine/advice.ts` | create | `enableAdvisor`, `humanAim`, `lockOf`, `adviceFor` (pure) |
| `src/engine/coach.ts` | create | the coach system: `unit.ai.advice`, the `advice` event |
| `src/engine/stream.ts` | modify | `AdviceCast`, the `advice` event |
| `src/engine/scenario.ts` | modify | `enableAdvisor` for the human; `coach` last in `systemsFor` |
| `src/training/adviceWords.ts` | create | the hint line (pure), the hint's spells, the rotation notes by entry |
| `src/training/actionBar.ts` | modify | `hudSpells` adds the hint's spells |
| `src/training/Hud.ts` | modify | glows, the line, the assist switch, labels |
| `src/training/main.ts` | modify | hands the advisor's rotation and notes to the HUD |
| `tools/advice-cost.ts` | create | the coach's cost per call, three cases |
| `tests/engine-advice.test.ts` | create | castability options, guard, aim, `next`, purity, events |
| `tests/engine-advice-follow.test.ts` | create | a scripted human pressing the advice casts what the bot casts |
| `tests/training-advice-words.test.ts` | create | the line in both locales, bar coverage, hudSpells |
| `docs/BROWSER-TEXT.md`, `docs/GAPS.md` | modify | the new labels; T1's open points |

---

### Task 0: Re-check the cited code after the merges

T1 runs after the channel-guard stage and the hunter's S8a2 Tasks 14–18 have merged into training-engine. Both touch casters.ts, runner.ts and stream.ts. Every line this plan cites was read on 7 Dec 2026 before those merges.

**Files:** read only.

- [ ] **Step 1: Confirm the merges are in**

Run: `git log --oneline -15`
Expected: commits of the channel guard (channelGuard.ts) and of S8a2 Tasks 14–18 are in the history. If not, stop and tell the controller.

- [ ] **Step 2: Re-read each cited place and note any shift**

Run:
```bash
grep -n "function decideFor\|^function note\|export function enableCasters\|const judgement = JUDGEMENT_DEBUFFS\|export const casterDecider\|export const casterOffGcdDecider\|function gcdHeld" src/engine/casters.ts
grep -n "export function planCast\|export function canCast\|if (state.casting) return \"casting\"" src/engine/spells/castable.ts
grep -n "state.casting\|caster.cast\b" src/engine/spells/castable.ts
grep -n "export function casterView\|const ask = " src/engine/spells/view.ts
grep -n "export type Hold" src/engine/rotation.ts
grep -n "holds: {" src/tactics/labels.ts
grep -n "e: \"channelWait\"\|type WithoutTime" src/engine/stream.ts
grep -n "enableCaster(unit, world.time, world)\|export const systemsFor\|movementWith(module.room.ground)" src/engine/scenario.ts
grep -n "if (bot.ai.controlled) continue\|export const charmed" src/engine/bots.ts
grep -n "export function hudSpells\|export const ACTION_BARS" src/training/actionBar.ts
grep -n "this.#buttons(\|#els.order = el\|label.className = \"sound\"" src/training/Hud.ts
grep -n "const hud = new Hud" src/training/main.ts
```
Expected: each grep finds its line. Write the current line numbers into the task's hand-off note. Two facts must still hold; check them by reading:
1. `decideFor` still builds its views, calls `decide` inside `readingAuras`, then calls `note` (the split in Task 3 depends on this shape).
2. In castable.ts, `planCast` reads `state.casting` only in its `"casting"` refusal (the second grep shows one hit besides comments). If it reads it elsewhere, Task 2's `ignoreOwnCast` must cover that place too; tell the controller.

- [ ] **Step 3: Baseline**

Run: `npm run typecheck` then `node tools/golden.ts` then `npm test`
Expected: typecheck clean; golden "all 36 runs match" (its own wording); tests pass. Record the failures that already exist, if any: they are not this stage's.

- [ ] **Step 4: Hand to the controller** (no code changed; the note with line numbers only).

---

### Task 1: The `pull` hold

The human who is not the puller waits before the pull [Fable, 7 Dec 2026, correction 1]. No bot holds with it.

**Files:**
- Modify: `src/engine/rotation.ts` (`export type Hold`, about l.285)
- Modify: `src/tactics/labels.ts` (enGB `holds`, about l.290; deDE `holds`, about l.568)
- Modify: `docs/BROWSER-TEXT.md` (the `src/tactics/labels.ts` threat-hold row lists the Rotation tab's words; add a row, below)

- [ ] **Step 1: Extend the type**

In `src/engine/rotation.ts` replace the `Hold` comment and type:
```ts
/**
 * Why a caster bot does not decide (casters.ts): before the fight; busy with something else (bots.ts: a crowd control, a
 * flight, a trap); charmed; incapacitated; no living target; its threat too close to the tank's. `pull` (combo trainer T1,
 * advice.ts humanAim [Fable, 7 Dec 2026]): the human who does not pull waits for the pull; no bot holds with it.
 */
export type Hold = "fight" | "busy" | "charmed" | "incapacitated" | "target" | "threat" | "pull";
```

- [ ] **Step 2: Run the typecheck to see it fail**

Run: `npm run typecheck`
Expected: FAIL in src/tactics/labels.ts: the enGB `holds` object does not satisfy `Record<Hold, string>` (property `pull` missing).

- [ ] **Step 3: Add the words**

enGB `holds` (append before the closing brace): `pull: "waits for the pull"`.
deDE `holds`: `pull: "wartet auf den Pull"`.

- [ ] **Step 4: Typecheck passes**

Run: `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: BROWSER-TEXT.md**

Add a row to the training-page table:
```
| `src/tactics/labels.ts` (the combo trainer's hold, T1) | `waits for the pull` / `wartet auf den Pull` (the `pull` hold) | The hint line's words for the human who does not pull (advice.ts humanAim [Fable, 7 Dec 2026]); no client source. |
```

- [ ] **Step 6: Hand to the controller** (message: `Combo trainer T1 Task 1: the pull hold`).

---

### Task 2: Castability at another moment, the own cast taken as finished

`next` asks castability at the moment the human is free, with the cast under way taken as finished. Both options are off by default, so every existing caller is unchanged.

**Files:**
- Modify: `src/engine/spells/castable.ts` (`planCast` about l.158, its `"casting"` refusal about l.178; `canCast` about l.325)
- Modify: `src/engine/spells/view.ts` (`casterView` about l.126)
- Test: `tests/engine-advice.test.ts` (create)

- [ ] **Step 1: Write the failing test**

Create `tests/engine-advice.test.ts`:
```ts
// Combo trainer T1 (docs/superpowers/plans/2026-12-07-combo-trainer-t1.md): the advisor (advice.ts), the coach (coach.ts) and the
// options they need. Marrowgar 10N from the server's playbook; the human's presses through the client's path (clientInput.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { clientPress } from "../src/engine/clientInput.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const FLASH_HEAL = 48071;

/** Marrowgar 10N, the human as Stalorent (healers, priest), past the 10 s countdown. */
function priestAtThePull() {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "priest" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  run(world, 10000, systems);
  return { world, systems, me };
}

test("castability at the free moment with the own cast taken as finished (planCast ignoreOwnCast, casterView askAt)", () => {
  const { world, systems, me } = priestAtThePull();
  assert.equal(clientPress(world, me, { spell: FLASH_HEAL, target: me.id }, world.time).sent, true);
  run(world, 50, systems);
  const state = casterState(me)!;
  assert.ok(state.casting, "Flash Heal is under way (1.5 s cast)");
  const free = Math.max(state.casting!.ends, ...Object.values(state.gcd));
  assert.equal(canCast(world, me, { spell: FLASH_HEAL, target: me.id }, world.time), "casting", "default: unchanged");
  assert.equal(canCast(world, me, { spell: FLASH_HEAL, target: me.id }, free, { ignoreOwnCast: true }), null);
  const view = casterView(world, me, me.id, world.time, [FLASH_HEAL], { askAt: free, ignoreOwnCast: true });
  assert.equal(view.castable[FLASH_HEAL], null);
  const plain = casterView(world, me, me.id, world.time, [FLASH_HEAL]);
  assert.equal(plain.castable[FLASH_HEAL], "casting", "a view without the options is as before");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-advice.test.ts`
Expected: FAIL (typecheck is not run by node, so the failure is at runtime: `canCast(..., { ignoreOwnCast: true })` still answers `"casting"`).

- [ ] **Step 3: Implement**

In `src/engine/spells/castable.ts`, above `planCast`:
```ts
/**
 * Options of a castability ask (combo trainer T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"):
 * `ignoreOwnCast` takes the caster's cast under way as finished, so the advisor can ask what may begin once he is free (its cost
 * is not yet paid then [I]). Off by default: every caller of before is unchanged.
 */
export interface CastOptions { ignoreOwnCast?: true }
```
Change the signature and the refusal:
```ts
export function planCast(world: World, caster: Unit, intent: Intent, at: number, detail?: RefusalDetail, opts: CastOptions = {}): CastPlan | CastRefusal {
```
```ts
  if (state.casting && !opts.ignoreOwnCast) return "casting";
```
And `canCast`:
```ts
export function canCast(world: World, caster: Unit, intent: Intent, at: number, opts: CastOptions = {}): CastRefusal | null {
  const plan = planCast(world, caster, intent, at, undefined, opts);
  return typeof plan === "string" ? plan : null;
}
```
In `src/engine/spells/view.ts`, the options type and the ask:
```ts
export function casterView(world: World, unit: Unit, target: number | null, at: number, spells: readonly number[], opts: { lazy?: boolean; shared?: { part?: CasterPart }; askAt?: number; ignoreOwnCast?: true } = {}): CasterView {
```
```ts
  // Combo trainer T1: `askAt` asks the castability at another moment (the advisor's `next`: when the caster is free), `ignoreOwnCast`
  // takes the cast under way as finished (castable.ts CastOptions). The view's own part stays at `at`.
  const ask = (spell: number): CastRefusal | null => canCast(world, unit, { spell, target: target ?? -1 }, opts.askAt ?? at, opts.ignoreOwnCast ? { ignoreOwnCast: true } : {});
```
Add to the doc comment above `casterView` one bullet: `- askAt, ignoreOwnCast (combo trainer T1): the castability at another moment, the own cast taken as finished (advice.ts next).`

- [ ] **Step 4: Run the test and the golden runs**

Run: `node --test tests/engine-advice.test.ts` then `npm run typecheck` then `node tools/golden.ts`
Expected: PASS; typecheck clean; all 36 golden runs match.

- [ ] **Step 5: Hand to the controller** (message: `Combo trainer T1 Task 2: castability at the free moment (default off)`).

---

### Task 3: The pure decision core and the guard

**Files:**
- Modify: `src/engine/casters.ts` (`enableCasters` about l.49–64, `decideFor` about l.82–151)
- Test: `tests/engine-advice.test.ts`

- [ ] **Step 1: Write the failing test**

Append to `tests/engine-advice.test.ts` (add the imports at the top: `import { ROTATIONS } from "../src/engine/rotations.ts";`):
```ts
test("the runner never casts the human's rotation: a controlled unit with ai.rotation is an error", () => {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.ai.rotation = structuredClone(ROTATIONS["deathknight:tank"]!);
  assert.throws(() => run(world, 1000, systems), /human's character/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-advice.test.ts`
Expected: FAIL: `run` does not throw (the runner decides for him).

- [ ] **Step 3: Split `decideFor`**

In `src/engine/casters.ts`:

(a) Below `aimOf`, the judgement helper, and use it in `enableCasters` (replace its `const judgement = …` line with `const judgement = playbookJudgement(world, unit);`):
```ts
/** The judgement a paladin casts for the playbook's buffs (Wisdom by default): its rotation's playbook-judgement entry (rotation.ts PLAYBOOK_JUDGEMENT). */
export const playbookJudgement = (world: World, unit: Unit): number =>
  JUDGEMENT_DEBUFFS[world.playbook?.buffs?.judgements?.[unit.name] ?? DEFAULT_JUDGEMENT].judgement;
```

(b) Replace `decideFor` by the two functions below. The body of `rotationDecision` is `decideFor`'s, moved unchanged, with three differences: it takes `rotation` and `aim` as arguments, passes `askAt` and `ignoreOwnCast` to `casterView`, and returns instead of calling `note`.
```ts
/**
 * How a rotation decision asks (combo trainer T1): `duringGcd`, the runner's off-GCD ask (casterOffGcdDecider); `askAt` and
 * `ignoreOwnCast`, the advisor's look ahead (advice.ts `next`: the castability when the caster is free, view.ts casterView).
 */
export interface DecisionMode { duringGcd: boolean; askAt?: number; ignoreOwnCast?: true }
/** A rotation decision: why it holds, or the decision (null: during the GCD every entry's spell is held by it). */
export type DecisionResult = { hold: Hold } | { decision: Decision | null };

/**
 * The rotation's decision for `unit` at `at` with `aim` (combo trainer T1: the bots' and the advisor's one core). Pure: it builds the
 * views (which change nothing, view.ts) and asks rotation.ts decide; it writes nothing, emits nothing, draws no random number.
 */
export function rotationDecision(world: World, unit: Unit, rotation: ResolvedRotation, aim: Aim, at: number, mode: DecisionMode): DecisionResult {
  const duringGcd = mode.duringGcd;
  const aimed = "target" in aim ? world.units[aim.target] : undefined;
  // (the threat-hold comment of before, unchanged)
  const hold: Hold | undefined = "hold" in aim ? aim.hold : aimed && overThreat(world, unit, aimed, false) ? "threat" : undefined;
  if (hold) return { hold };
  // (the GCD comment of before, unchanged)
  const held = duringGcd ? gcdHeld(unit, rotation.spells, at) : null;
  if (held && !rotation.entries.some((e) => !e.off && !held.has(e.spell))) return { decision: null };
  // ... keyOf, targetOf, areas, poolHp exactly as before ...
  const views = new Map<string, CasterView>();
  const shared: { part?: CasterPart } = {};
  const ahead = { ...(mode.askAt !== undefined ? { askAt: mode.askAt } : {}), ...(mode.ignoreOwnCast ? { ignoreOwnCast: true as const } : {}) };
  const viewOf: ViewOf = (kind, entry) => {
    // ... as before, with the casterView call:
    view = casterView(world, unit, target, at, held ? spells.filter((s) => !held.has(s)) : spells, { lazy: true, shared, ...ahead });
    // ... rest as before ...
  };
  // (the readingAuras comment of before, unchanged)
  return { decision: readingAuras(unit, () => decide(viewOf, rotation, rotation.profiled ? healProfileOf(poolOfUnit(world, unit)) : undefined)) };
}

function decideFor(world: World, unit: Unit, at: number, duringGcd: boolean): ReturnType<Decider> {
  const rotation = unit.ai.rotation as ResolvedRotation | undefined;
  if (!rotation) return null;
  // The human's character casts by his presses only (scenario.ts); his rotation is the advisor's (advice.ts, unit.ai.advisor).
  if (unit.ai.controlled) throw new Error(`${unit.name} is the human's character and holds ai.rotation: the runner would cast it for him (his rotation belongs in ai.advisor, advice.ts)`);
  const result = rotationDecision(world, unit, rotation, aimOf(unit), at, { duringGcd });
  if ("hold" in result) { if (!duringGcd) note(world, unit, at, { entry: null, intent: null, above: [] }, result.hold); return null; }
  const decision = result.decision;
  if (!decision) return null;
  if (!duringGcd || decision.intent) note(world, unit, at, decision);
  return decision.intent;
}
```
Write out the elided parts by moving the existing lines; do not retype them from memory. Add `type Decision` to the existing import from `./rotation.ts` if it is not there.

- [ ] **Step 4: Run the tests and the golden runs**

Run: `node --test tests/engine-advice.test.ts` then `npm run typecheck` then `node tools/golden.ts` then `npm test`
Expected: PASS; clean; all 36 golden runs match (the split changes no decision); the suite passes.

- [ ] **Step 5: Hand to the controller** (message: `Combo trainer T1 Task 3: casters.ts rotationDecision, the controlled-unit guard`).

---

### Task 4: The advisor

**Files:**
- Create: `src/engine/advice.ts`
- Test: `tests/engine-advice.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/engine-advice.test.ts` (imports at the top: `import { adviceFor, enableAdvisor, humanAim } from "../src/engine/advice.ts";`, `import { dkLab } from "./dk-helpers.ts";`):
```ts
const ICY_TOUCH = 49909;
const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;

test("the human's aim: the puller's opener, the others wait for the pull; a healer heals; a selection or none", () => {
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  me.target = boss.id;
  assert.deepEqual(humanAim(world, me), { target: boss.id }, "mt is the playbook's pulling slot");
  me.target = null;
  assert.deepEqual(humanAim(world, me), { hold: "target" });
  const ot = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "ot" });
  const paladin = inWorld(ot.world).find((u) => u.ai.controlled)!;
  paladin.target = ot.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(humanAim(ot.world, paladin), { hold: "pull" }, "not the pulling slot [Fable, 7 Dec 2026]");
  ot.world.combatStart = ot.world.time;
  assert.deepEqual(humanAim(ot.world, paladin), { target: paladin.target });
  const healers = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const druid = inWorld(healers.world).find((u) => u.ai.controlled)!;
  assert.deepEqual(humanAim(healers.world, druid), { hold: "pull" });
  healers.world.combatStart = healers.world.time;
  assert.deepEqual(humanAim(healers.world, druid), { heal: true });
  const lab = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "ot" });
  const labPaladin = inWorld(lab.world).find((u) => u.ai.controlled)!;
  labPaladin.target = lab.world.units.find((u) => u.kind === "boss")!.id;
  assert.deepEqual(humanAim(lab.world, labPaladin), { target: labPaladin.target }, "a lab: the opener whenever an enemy is selected");
});

test("now and next on the dummy: Icy Touch, then during its GCD Plague Strike next, then Plague Strike now", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  dk.ai.controlled = true;
  enableAdvisor(world, dk);
  let advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, false);
  assert.equal(advice.now?.entry, "icy-touch");
  assert.equal(clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, world.time).sent, true);
  run(world, 50, systems);
  advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, true);
  assert.equal(advice.now, null, "no off-GCD spell is castable (Rune Strike needs its window)");
  assert.equal(advice.next?.entry, "plague-strike");
  run(world, 1500, systems);
  advice = adviceFor(world, dk, world.time);
  assert.equal(advice.locked, false);
  assert.equal(advice.now?.entry, "plague-strike");
});

test("enableAdvisor keeps the rotation in ai.advisor, never in ai.rotation; a bot gets none", () => {
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  enableAdvisor(world, me);
  assert.equal(me.ai.rotation, undefined);
  assert.equal((me.ai.advisor as { rotation: { spec: string } }).rotation.spec, "deathknight:tank");
  const bot = inWorld(world).find((u) => u.name === "Durgur")!;
  enableAdvisor(world, bot);
  assert.equal(bot.ai.advisor, undefined);
});
```
Note: after Task 5 `buildScenario` calls `enableAdvisor` itself; the third test then still passes (a second call writes the same).

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-advice.test.ts`
Expected: FAIL: cannot find module `../src/engine/advice.ts`.

- [ ] **Step 3: Implement `src/engine/advice.ts`**

```ts
// The combo trainer's advisor (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"): what the class's
// rotation would cast for the human's character, by the bots' own decision (casters.ts rotationDecision) over the same data
// (server/rotations, rotations.ts), with the human's aim. Pure: it reads the world and writes nothing; the coach (coach.ts) keeps
// its answer and the HUD draws it. One truth: no rule here that the bots do not follow, except the human's aim (ours, humanAim).

import type { Unit, World } from "./types.ts";
import { bossOf } from "./bosses/index.ts";
import { hasAura } from "./combat.ts";
import { isAttackable } from "./units.ts";
import { casterState } from "./spells/state.ts";
import { playbookJudgement, rotationDecision, type Aim } from "./casters.ts";
import { withJudgement, type Decision, type Hold, type ResolvedRotation } from "./rotation.ts";
import { ROTATIONS } from "./rotations.ts";

/** The human's own copy of his spec's rotation (unit.ai.advisor): never unit.ai.rotation, which the runner would cast (casters.ts decideFor). */
export interface Advisor { rotation: ResolvedRotation }
export const advisorOf = (unit: Unit): Advisor | undefined => unit.ai.advisor as Advisor | undefined;

/** Gives a controlled unit whose spec has a rotation its advisor, with the playbook's judgement for his name (as enableCasters does for bots). */
export function enableAdvisor(world: World, unit: Unit, rotations: Readonly<Record<string, ResolvedRotation>> = ROTATIONS): void {
  if (!unit.ai.controlled) return;
  const rotation = rotations[`${unit.cls}:${unit.role}`];
  if (!rotation) return;
  unit.ai.advisor = { rotation: structuredClone(withJudgement(rotation, playbookJudgement(world, unit))) } satisfies Advisor;
}

/**
 * The human's aim (ours; bots.ts's kill order is the bots', a human picks his own target):
 * - charmed or incapacitated by the fight's module: the bots' holds;
 * - before combat, only the puller opens [Fable, 7 Dec 2026, correction 1]: in a lab (BossModule.lab) whoever has an enemy selected,
 *   in a boss run the playbook's pulling slot (the puller's slot, scenario.ts run.puller); everyone else and every healer holds `pull`;
 * - a healer in combat heals (bots.ts's `{ heal: true }`); anyone else aims at his selection when it is a living enemy, else holds `target`.
 */
export function humanAim(world: World, unit: Unit): Aim {
  const module = bossOf(world.boss!);
  if (module.charms.some((spell) => hasAura(unit, spell))) return { hold: "charmed" };
  if (module.incapacitating.some((spell) => hasAura(unit, spell))) return { hold: "incapacitated" };
  const selected = unit.target === null ? undefined : world.units[unit.target];
  const enemy = selected && selected.alive && isAttackable(world, selected) ? selected : undefined;
  if (world.combatStart === null) {
    const run = world.run;
    const slot = run?.slotOf[unit.id] ?? null;
    const pulls = module.lab === true || (run !== undefined && run !== null && run.puller !== null && slot !== null && slot === (run.slotOf[run.puller] ?? null));
    if (!pulls || unit.role === "healer") return { hold: "pull" };
  } else if (unit.role === "healer") return { heal: true };
  return enemy ? { target: enemy.id } : { hold: "target" };
}

/** Whether a cast or a GCD holds the caster at `at`, and the moment he is free (the latest of the cast's end and every running GCD). */
export function lockOf(unit: Unit, at: number): { locked: boolean; free: number } {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} has no caster state: no advice without the runner`);
  let free = at;
  if (state.casting) free = Math.max(free, state.casting.ends);
  for (const end of Object.values(state.gcd)) free = Math.max(free, end);
  return { locked: free > at, free };
}

/**
 * The advice at `at`. `now`: the bots' decision now (free: their full ask; locked: their off-GCD ask, kept only when it casts). `next`
 * (locked only): the same rotation over the same views with the castability asked when he is free and his cast under way taken as
 * finished; its conditions are read at `at` [ours, I: near a threshold the choice may change by then; exact again once free].
 * `hold`: why there is none.
 */
export interface Advice { at: number; locked: boolean; hold?: Hold; now: Decision | null; next: Decision | null }

export function adviceFor(world: World, unit: Unit, at: number, rotation: ResolvedRotation | undefined = advisorOf(unit)?.rotation): Advice {
  if (!rotation) throw new Error(`${unit.name} has no advisor (advice.ts enableAdvisor)`);
  const aim = humanAim(world, unit);
  const { locked, free } = lockOf(unit, at);
  const now = rotationDecision(world, unit, rotation, aim, at, { duringGcd: locked });
  if ("hold" in now) return { at, locked, hold: now.hold, now: null, next: null };
  const ahead = locked ? rotationDecision(world, unit, rotation, aim, at, { duringGcd: false, askAt: free, ignoreOwnCast: true }) : null;
  return {
    at, locked,
    now: locked ? (now.decision?.intent ? now.decision : null) : now.decision,
    next: ahead && "decision" in ahead ? ahead.decision : null,
  };
}
```
If `world.run` is typed `RunState | null` (not `| undefined`), simplify the `pulls` test accordingly; the typecheck says which.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-advice.test.ts` then `npm run typecheck`
Expected: PASS; clean. If "now and next" fails on `plague-strike`, print `advice.next?.above` and compare with blood-dk.json's order before changing anything: the rotation file is the truth, not this test's expectation.

- [ ] **Step 5: Hand to the controller** (message: `Combo trainer T1 Task 4: the advisor (advice.ts)`).

---

### Task 5: The coach, the `advice` event, the scenario's wiring, purity

**Files:**
- Modify: `src/engine/stream.ts` (after the last event of the union, before `type WithoutTime`)
- Create: `src/engine/coach.ts`
- Modify: `src/engine/scenario.ts` (the human's `enableCaster` line about l.153; `systemsFor` about l.94)
- Test: `tests/engine-advice.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/engine-advice.test.ts` (imports: `import { step } from "../src/engine/world.ts";` merged into the existing world import, `import { eventsOf } from "../src/engine/stream.ts";`, `import { coach } from "../src/engine/coach.ts";`, `import { applyInputs } from "../src/training/inputs.ts";`, `import { barOf } from "../src/training/actionBar.ts";`, `import { bossOf } from "../src/engine/bosses/index.ts";`, `import type { World } from "../src/engine/types.ts";`):
```ts
/** 70 s of Marrowgar 10N as `slot`/`cls`, the same presses in every run: from the pull, every 1.6 s the next of buttons 1–8 at the boss. */
function scripted(slot: string, cls: string | undefined, withCoach: boolean): World {
  const { world, systems } = buildScenario({ seed: 3, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  assert.ok(systems.includes(coach), "the coach is one of the step's systems");
  const used = withCoach ? systems : systems.filter((s) => s !== coach);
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

for (const [slot, cls] of [["mt", undefined], ["ot", undefined], ["healers", "druid"], ["healers", "priest"]] as const) {
  test(`the coach changes nothing in the run (${slot}${cls ? ` ${cls}` : ""}): events, random states, the serialised world`, () => {
    const a = scripted(slot, cls, true), b = scripted(slot, cls, false);
    assert.ok(eventsOf(a.events, "advice").length > 0, "the coach advised");
    assert.deepEqual(a.events.filter((e) => e.e !== "advice"), b.events);
    assert.deepEqual([a.rng.s, ...a.units.map((u) => u.rng?.s ?? null)], [b.rng.s, ...b.units.map((u) => u.rng?.s ?? null)]);
    assert.equal(serialised(a), serialised(b));
  });
}

test("without a human there is no advice: a bots-only run emits no advice event", () => {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar });
  run(world, 20000, systems);
  assert.equal(eventsOf(world.events, "advice").length, 0);
});

test("the advice event: once per change, the human's own, with the advice the HUD reads", () => {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.target = world.units.find((u) => u.kind === "boss")!.id;
  run(world, 2000, systems);
  const events = eventsOf(world.events, "advice");
  assert.ok(events.length >= 1 && events.every((e) => e.unit === me.id));
  assert.equal(events[0]!.now?.entry, "icy-touch", "the lab's opener before the pull");
  for (let i = 1; i < events.length; i++) assert.notDeepEqual({ ...events[i], t: 0, at: 0 }, { ...events[i - 1], t: 0, at: 0 }, "no repeat without a change");
  assert.equal((me.ai.advice as { now: { entry: string } | null }).now?.entry, "icy-touch");
});
```
If `rng` is not on `world` under that name, use the field `types.ts` declares for the world's stream (the Task 0 note).

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-advice.test.ts`
Expected: FAIL: cannot find module `../src/engine/coach.ts`.

- [ ] **Step 3: The event**

In `src/engine/stream.ts`, beside the other imports add nothing new (the `Hold` type is already imported). Above `export type StreamEvent`, add:
```ts
/** A cast the combo trainer advises (coach.ts): the rotation's entry, its spell and its target. */
export interface AdviceCast { entry: string; spell: number; target: number }
```
At the end of the union (after the last member, before the `;`):
```ts
  /**
   * The combo trainer's advice for a human's character (coach.ts, T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md): at
   * the end of a step, when it changed. `locked`: a cast or a GCD holds him; `now`: what the bots would cast now (locked: an off-GCD
   * spell only); `next`: what they would cast once he is free (locked only); `hold`: why none. Only a controlled unit has one.
   */
  | { t: number; e: "advice"; unit: number; at: number; locked: boolean; now?: AdviceCast; next?: AdviceCast; hold?: Hold }
```

- [ ] **Step 4: The coach**

Create `src/engine/coach.ts`:
```ts
// The combo trainer's coach (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The advisor"): at the end of each
// step, for every controlled unit with an advisor, the advice (advice.ts adviceFor) kept in unit.ai.advice for the HUD, and the stream's
// `advice` event when it changed. A world without a human has none: the golden runs are unchanged by construction.

import { emit, inWorld, type System } from "./world.ts";
import { adviceFor, advisorOf } from "./advice.ts";
import type { Decision } from "./rotation.ts";
import type { AdviceCast } from "./stream.ts";

const castOf = (d: Decision | null): AdviceCast | undefined =>
  d?.entry && d.intent ? { entry: d.entry, spell: d.intent.spell, target: d.intent.target } : undefined;

export const coach: System = (world) => {
  for (const unit of inWorld(world)) {
    if (!unit.ai.controlled || !advisorOf(unit)) continue;
    if (!unit.alive) { unit.ai.advice = null; continue; }
    const advice = adviceFor(world, unit, world.time);
    unit.ai.advice = advice;
    const now = castOf(advice.now), next = castOf(advice.next);
    const key = JSON.stringify([advice.locked, now ?? null, next ?? null, advice.hold ?? null]);
    if (unit.ai.adviceKey === key) continue;
    unit.ai.adviceKey = key;
    emit(world, { e: "advice", unit: unit.id, at: advice.at, locked: advice.locked, ...(now ? { now } : {}), ...(next ? { next } : {}), ...(advice.hold ? { hold: advice.hold } : {}) });
  }
};
```

- [ ] **Step 5: Wire the scenario**

In `src/engine/scenario.ts`: import `import { enableAdvisor } from "./advice.ts";` and `import { coach } from "./coach.ts";`. In the human's block replace
```ts
      if (KITS[`${unit.cls}:${unit.role}`] && HUMAN_SPECS.has(`${unit.cls}:${unit.role}`)) enableCaster(unit, world.time, world);
```
by
```ts
      // His rotation goes to the combo trainer's advisor (advice.ts), never to ai.rotation (the runner would cast it).
      if (KITS[`${unit.cls}:${unit.role}`] && HUMAN_SPECS.has(`${unit.cls}:${unit.role}`)) { enableCaster(unit, world.time, world); enableAdvisor(world, unit, options.rotations); }
```
In `systemsFor`, append `coach` after `movementWith(module.room.ground)` and add to its comment: `The combo trainer's coach (coach.ts, T1) last: it reads the world as the step leaves it, the world the HUD draws.`

- [ ] **Step 6: Run the tests, golden and the suite**

Run: `node --test tests/engine-advice.test.ts` then `npm run typecheck` then `node tools/golden.ts` then `npm test`
Expected: PASS (the four purity tests take a few seconds each); clean; all 36 golden runs match; the suite passes. If `JSON.stringify` throws on a cycle, stop and report: the world is meant to be plain data (types.ts head). If a purity test fails, find the first differing event or JSON position and the advisor code that wrote it; never loosen the comparison.

- [ ] **Step 7: Hand to the controller** (message: `Combo trainer T1 Task 5: the coach, the advice event, purity`).

---

### Task 6: A human who presses the advice casts what the bot casts

The check that the advice is the bots' rotation in play, not only in a unit test.

**Files:**
- Test: `tests/engine-advice-follow.test.ts` (create)

- [ ] **Step 1: Write the test**

```ts
// Combo trainer T1 Task 6: on the dummy, a scripted human who presses the advised button each step (through the client's path,
// inputs.ts applyInputs) casts the rotation's spells in the order the bot in his slot casts them on the same seed. The first six
// only [I]: the human presses at step times, the bot decides at exact ms, so runes and cooldowns may part later.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { Advice } from "../src/engine/advice.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const dummyBook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;

const rotationCasts = (world: World, unit: number, spells: readonly number[], n: number): number[] =>
  eventsOf(world.events, "spell").filter((e) => e.unit === unit && spells.includes(e.spell)).slice(0, n).map((e) => e.spell);

for (const [slot, spec] of [["mt", "deathknight:tank"], ["ot", "paladin:tank"]] as const) {
  test(`${spec}: pressing the advice casts the bot's first six rotation spells on the dummy`, () => {
    const spells = ROTATIONS[spec]!.spells;
    const bot = buildScenario({ seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook });
    const botUnit = inWorld(bot.world).find((u) => `${u.cls}:${u.role}` === spec)!;
    run(bot.world, 40000, bot.systems);
    const expected = rotationCasts(bot.world, botUnit.id, spells, 6);
    assert.equal(expected.length, 6);

    const human = buildScenario({ seed: 7, start: "pull", difficulty: "10n", playbook: dummyBook, controlled: slot });
    const me = inWorld(human.world).find((u) => u.ai.controlled)!;
    const dummy = human.world.units.find((u) => u.kind === "boss")!;
    const bar = barOf(spec);
    while (human.world.time < 40000) {
      const advice = me.ai.advice as Advice | null | undefined;
      const cast = advice?.now?.intent;
      if (!human.world.run!.counting && cast) {
        me.target = dummy.id;
        applyInputs(human.world, me, bar, [{ kind: "action", n: bar.spells.indexOf(cast.spell) + 1 }], bossOf("dummy").charms);
      }
      step(human.world, human.systems);
    }
    assert.deepEqual(rotationCasts(human.world, me.id, spells, 6), expected);
  });
}
```

- [ ] **Step 2: Run it**

Run: `node --test tests/engine-advice-follow.test.ts`
Expected: PASS. If a spell differs, compare the bot's `decision` event at that cast with `adviceFor` for the human at his press (print both traces). A difference from the human's aim or timing is reported, not hidden by changing the expected list; a difference in the decision core is a bug in Tasks 3–5.

- [ ] **Step 3: Hand to the controller** (message: `Combo trainer T1 Task 6: the scripted human follows the bot`).

---

### Task 7: The hint line's words

**Files:**
- Create: `src/training/adviceWords.ts`
- Test: `tests/training-advice-words.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
// Combo trainer T1 Task 7: the hint line (adviceWords.ts) in both locales; the spells it names are loaded (hudSpells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LABELS } from "../src/tactics/labels.ts";
import { hintLine, HINT_WORDS, hintSpells, rotationNotes } from "../src/training/adviceWords.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { ACTION_BARS, hudSpells } from "../src/training/actionBar.ts";
import { JUDGEMENT_DEBUFFS } from "../src/engine/character/providers.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Advice } from "../src/engine/advice.ts";

const DK = ROTATIONS["deathknight:tank"]!;
const names = (spells: Record<number, string>) => ({
  spell: (id: number) => { const n = spells[id]; if (!n) throw new Error(`no name ${id}`); return n; },
  unit: (id: number) => (id === 1 ? "Heroic Training Dummy" : `unit ${id}`),
});
const icyTouch: Advice = { at: 0, locked: false, now: { entry: "icy-touch", intent: { spell: 49909, target: 1 }, above: [] }, next: null };

test("the line: spell, target and the entry's conditions in the tactics editor's words, enGB and deDE", () => {
  const en = hintLine(LABELS.enGB, HINT_WORDS.enGB, icyTouch, DK, names({ 49909: "Icy Touch", 55095: "Frost Fever" }));
  assert.equal(en.spell, 49909);
  assert.equal(en.target, 1);
  assert.equal(en.text, "Icy Touch → Heroic Training Dummy: my Frost Fever is not on the target (and none on its way)");
  const de = hintLine(LABELS.deDE, HINT_WORDS.deDE, icyTouch, DK, names({ 49909: "Eisige Berührung", 55095: "Frostfieber" }));
  assert.equal(de.text, "Eisige Berührung → Heroic Training Dummy: Frostfieber von mir ist nicht auf dem Ziel (und keiner unterwegs)");
});

test("the line: an entry without conditions, a hold, nothing castable", () => {
  const ds: Advice = { at: 0, locked: false, now: { entry: "death-strike", intent: { spell: 49924, target: 1 }, above: [] }, next: null };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, ds, DK, names({ 49924: "Death Strike" })).text, `Death Strike → Heroic Training Dummy: ${HINT_WORDS.enGB.firstReady}`);
  const pull: Advice = { at: 0, locked: false, hold: "pull", now: null, next: null };
  assert.equal(hintLine(LABELS.deDE, HINT_WORDS.deDE, pull, DK, names({})).text, "wartet auf den Pull");
  const wait: Advice = { at: 0, locked: false, now: { entry: null, intent: null, above: [{ entry: "icy-touch", refused: "runes" }] }, next: null };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, wait, DK, names({})).text, HINT_WORDS.enGB.wait.replace("{reason}", LABELS.enGB.rotation.refusals.runes));
});

test("locked: the line is next's", () => {
  const locked: Advice = { at: 0, locked: true, now: null, next: { entry: "plague-strike", intent: { spell: 49921, target: 1 }, above: [] } };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, locked, DK, names({ 49921: "Plague Strike", 55078: "Blood Plague" })).spell, 49921);
});

test("every rotation spell (the judgement choices too) is on its spec's bar; the hint's spells are loaded", () => {
  for (const [spec, bar] of Object.entries(ACTION_BARS)) {
    const rotation = ROTATIONS[spec];
    if (!rotation) continue;
    const judgements = spec === "paladin:tank" ? Object.values(JUDGEMENT_DEBUFFS).map((j) => j.judgement) : [];
    for (const spell of [...rotation.spells, ...judgements]) assert.ok(bar.spells.includes(spell), `${spec}: ${spell} is not on the bar`);
    const loaded = new Set(hudSpells(bossOf("dummy"), spec));
    for (const spell of hintSpells(spec)) assert.ok(loaded.has(spell), `${spec}: hint spell ${spell} is not loaded`);
    assert.ok(rotationNotes(spec).size > 0, `${spec}: its entries' notes`);
  }
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/training-advice-words.test.ts`
Expected: FAIL: cannot find module `../src/training/adviceWords.ts`.

- [ ] **Step 3: Implement `src/training/adviceWords.ts`**

```ts
// The combo trainer's hint line (stage T1, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The hint in the HUD"): the advised
// spell, whom it goes at, and why, in the reader's language. The conditions, holds and refusals in the tactics editor's words
// (tactics/rotationWords.ts, labels.ts: enGB and deDE); spell names from Spell.dbc and unit names, both the page's; our two own phrases
// below. Pure: the HUD draws it, the tests read it.

import type { ClientLocale } from "../locale/ClientLocale.ts";
import type { Labels } from "../tactics/labels.ts";
import { condText, holdText } from "../tactics/rotationWords.ts";
import { usableSpellOf } from "../tactics/pageSpells.ts";
import type { Advice } from "../engine/advice.ts";
import type { Decision, ResolvedRotation } from "../engine/rotation.ts";
import type { Words } from "../engine/playbook.ts";
import { ROTATION_FILES, ROTATION_SOURCES, ROTATIONS } from "../engine/rotations.ts";

/** Our own phrases of the line (docs/BROWSER-TEXT.md). */
export interface HintWords { firstReady: string; wait: string }
export const HINT_WORDS: Readonly<Record<ClientLocale, HintWords>> = {
  enGB: { firstReady: "highest ready spell of the priority", wait: "wait: {reason}" },
  deDE: { firstReady: "höchster bereiter Zauber der Priorität", wait: "warten: {reason}" },
};

export interface HintNames { spell(id: number): string; unit(id: number): string }
/** The line: the spell and target to light (null: none), the text. */
export interface HintLine { spell: number | null; target: number | null; entry: string | null; text: string }

/** The decision the hint shows: next's while a cast or the GCD holds him, else now's. */
export const shownDecision = (advice: Advice): Decision | null => (advice.locked ? advice.next : advice.now);

export function hintLine(l: Labels, w: HintWords, advice: Advice, rotation: ResolvedRotation, names: HintNames): HintLine {
  if (advice.hold) return { spell: null, target: null, entry: null, text: holdText(l, advice.hold) };
  const d = shownDecision(advice);
  if (!d?.intent || !d.entry) {
    const refused = d?.above.find((a) => "refused" in a);
    const reason = refused && "refused" in refused ? l.rotation.refusals[refused.refused] : l.rotation.nothing;
    return { spell: null, target: null, entry: null, text: w.wait.replace("{reason}", reason) };
  }
  const entry = rotation.entries.find((e) => e.id === d.entry);
  if (!entry) throw new Error(`the advice names entry "${d.entry}", which the rotation "${rotation.spec}" does not have`);
  const why = entry.when.length ? entry.when.map((c) => condText(l, c, names.spell)).join(` ${l.rotation.and} `) : w.firstReady;
  return { spell: d.intent.spell, target: d.intent.target, entry: d.entry, text: `${names.spell(d.intent.spell)} → ${names.unit(d.intent.target)}: ${why}` };
}

/** A spec's rotation entries' notes by entry id, as written (server/rotations/<file>.json): the line's tooltip. */
export function rotationNotes(spec: string): Map<string, Words> {
  const file = ROTATION_FILES[spec];
  if (!file) throw new Error(`no rotation for ${spec}`);
  const raw = ROTATION_SOURCES[file] as { entries: { id: string; notes?: Words }[] };
  return new Map(raw.entries.flatMap((e) => (e.notes ? [[e.id, e.notes] as const] : [])));
}

/** The spells the line and its tooltip can name for a spec: its conditions' (a server-only aura by its client spell) and its notes'. */
export function hintSpells(spec: string): number[] {
  const rotation = ROTATIONS[spec];
  if (!rotation) return [];
  const ids = new Set<number>();
  for (const e of rotation.entries) for (const c of e.when) if (c.spell) ids.add(usableSpellOf(c.spell) ?? c.spell);
  for (const notes of rotationNotes(spec).values()) for (const text of Object.values(notes)) for (const m of text.matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1]));
  return [...ids];
}
```

- [ ] **Step 4: hudSpells**

In `src/training/actionBar.ts`, import `import { hintSpells } from "./adviceWords.ts";` and change `hudSpells`'s return:
```ts
  return [...new Set([...(bar?.spells ?? []), ...(bar?.auras ?? []), ...(spec === null ? [] : hintSpells(spec)), ...spellsNamed(module), ...providerDebuffSpells()])];
```
Add to its doc comment: `and (combo trainer T1) the spells the hint line names (adviceWords.ts hintSpells).`

- [ ] **Step 5: Run the tests**

Run: `node --test tests/training-advice-words.test.ts` then `npm run typecheck` then `npm test`
Expected: PASS; clean; suite passes (tests/training-hud-bar.test.ts reads hudSpells too: still passes).

- [ ] **Step 6: Hand to the controller** (message: `Combo trainer T1 Task 7: the hint line's words`).

---

### Task 8: The HUD

**Files:**
- Modify: `src/training/Hud.ts` (`LABELS`, `HudOptions`, `CSS`, the constructor, `update`)
- Modify: `src/training/main.ts` (the `new Hud(...)` call, about l.213)
- Modify: `docs/BROWSER-TEXT.md`

- [ ] **Step 1: Options and labels**

In `src/training/Hud.ts` imports add:
```ts
import { LABELS as TACTICS_LABELS } from "../tactics/labels.ts";
import { HINT_WORDS, hintLine, shownDecision } from "./adviceWords.ts";
import { fillNames } from "../engine/names.ts";
import type { Advice } from "../engine/advice.ts";
import type { ResolvedRotation } from "../engine/rotation.ts";
import type { Words } from "../engine/playbook.ts";
```
`LABELS` gains the assist levels (TRAINING-DESIGN §2.6's names, the only ones [Fable, 7 Dec 2026, correction 3]):
```ts
  enGB: { yourSpot: "Your place", onSpot: "on your place", away: "yd off", assistFull: "Full", assistHints: "Hints only", assistNone: "None (exam)" },
  deDE: { yourSpot: "Dein Platz", onSpot: "auf deinem Platz", away: "m daneben", assistFull: "Voll", assistHints: "Nur Hinweise", assistNone: "Keine (Prüfung)" },
```
`HudOptions` gains:
```ts
  /**
   * The combo trainer's hint (T1): the human's advisor's rotation and its entries' notes; null for a watcher or a human without a
   * rotation. The advice itself is the coach's (coach.ts, unit.ai.advice).
   */
  advice: { rotation: ResolvedRotation; notes: ReadonlyMap<string, Words> } | null;
```
Below `ERROR_LINE` add:
```ts
/** TRAINING-DESIGN §2.6's assist levels: full = the button and the line, hints only = the button, none (exam) = nothing. */
type Assist = "full" | "hints" | "none";
const ASSIST_KEY = "wotlk-training.assist";
const storedAssist = (): Assist => { try { const v = localStorage.getItem(ASSIST_KEY); return v === "hints" || v === "none" ? v : "full"; } catch { return "full"; } };
```

- [ ] **Step 2: CSS**

Append to `CSS`:
```css
#hud .action.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 12px #3cf06e; }
#hud .action.advised-now { animation: advise-pulse .6s ease-in-out infinite alternate; }
@keyframes advise-pulse { from { box-shadow: 0 0 0 2px rgba(60,240,110,.3); } to { box-shadow: 0 0 0 3px #3cf06e, 0 0 14px #3cf06e; } }
#hud .member.advised, #hud .frame.advised { box-shadow: 0 0 0 2px #3cf06e, 0 0 10px rgba(60,240,110,.7); }
#hud .hint { position: absolute; left: 50%; bottom: 166px; transform: translateX(-50%); background: rgba(10,26,16,.82); border: 1px solid #3cf06e; border-radius: 6px; padding: 4px 12px; font-size: 13px; max-width: 720px; text-align: center; }
#hud .assist { position: absolute; right: 14px; bottom: 46px; display: flex; gap: 4px; pointer-events: auto; }
#hud .assist button { font: 12px system-ui, sans-serif; padding: 3px 8px; background: rgba(10,12,16,.7); color: #ccc; border: 1px solid #3a3f4a; border-radius: 5px; cursor: pointer; }
#hud .assist button[aria-pressed="true"] { color: #3cf06e; border-color: #3cf06e; }
```

- [ ] **Step 3: Constructor**

Fields: `#assist: Assist = storedAssist();`. After `this.#els.order = el("order");` add:
```ts
    this.#els.hint = el("hint");
    this.#els.hint.hidden = true;
    if (options.advice) {
      // The assist switch (visual, never chat-only): TRAINING-DESIGN §2.6's three levels.
      const box = document.createElement("div");
      box.className = "assist";
      const levels: [Assist, string][] = [["full", this.#labels.assistFull!], ["hints", this.#labels.assistHints!], ["none", this.#labels.assistNone!]];
      for (const [level, text] of levels) {
        const b = document.createElement("button");
        b.textContent = text;
        b.dataset.level = level;
        b.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
        b.addEventListener("click", () => {
          this.#assist = level;
          try { localStorage.setItem(ASSIST_KEY, level); } catch { /* a blocked store keeps the choice for this page */ }
          for (const other of box.children) (other as HTMLElement).setAttribute("aria-pressed", String((other as HTMLElement).dataset.level === level));
        });
        b.setAttribute("aria-pressed", String(level === this.#assist));
        box.append(b);
      }
      root.append(box);
    }
```

- [ ] **Step 4: Drawing the advice**

At the very end of `update` (after the raid rows are built and drawn, so a rebuilt row gets its glow in the same frame), add `if (me) this.#advise(world, me);`. Add the method:
```ts
  /**
   * The combo trainer's hint (T1): the advised button glows (next's while locked, now's when free), an off-GCD spell castable during the
   * GCD pulses [Fable, 7 Dec 2026, Q6]; the advised target's frame glows (a raid row for a member to heal, shield or cure and the main
   * tank, a pet's by its owner's row; the player frame for himself; the target frame for his aim); the line at level "full".
   */
  #advise(world: World, me: Unit): void {
    const options = this.#options.advice;
    const advice = this.#assist === "none" || !options ? null : (me.ai.advice as Advice | null | undefined) ?? null;
    const shown = advice ? shownDecision(advice) : null;
    const offGcd = advice?.locked && advice.now?.intent ? advice.now : null;
    (this.#bar?.spells ?? []).forEach((spell, i) => {
      this.#actions[i]!.classList.toggle("advised", shown?.intent?.spell === spell);
      this.#actions[i]!.classList.toggle("advised-now", offGcd?.intent?.spell === spell);
    });
    const kind = shown?.entry ? options!.rotation.entries.find((e) => e.id === shown.entry)?.target ?? null : null;
    const target = shown?.intent?.target ?? null;
    const unit = target === null ? undefined : world.units[target];
    const rowOf = unit?.kind === "pet" && unit.owner !== undefined ? unit.owner : target;
    const onRow = kind === "heal" || kind === "shield" || kind === "cure" || kind === "mainTank";
    for (const row of this.#els.raid!.children) (row as HTMLElement).classList.toggle("advised", onRow && (row as HTMLElement).dataset.unit === String(rowOf));
    this.#els.player!.classList.toggle("advised", kind === "self");
    this.#els.target!.classList.toggle("advised", kind === "aim");
    const hint = this.#els.hint!;
    hint.hidden = !advice || this.#assist !== "full";
    if (hint.hidden || !advice) return;
    const l = TACTICS_LABELS[this.#options.locale];
    const spellName = (id: number) => { const s = this.#spells.get(id); if (!s) throw new Error(`the hint names spell ${id}, whose Spell.dbc record is not loaded (actionBar.ts hudSpells)`); return s.name; };
    const line = hintLine(l, HINT_WORDS[this.#options.locale], advice, options!.rotation, { spell: spellName, unit: (id) => this.#options.nameOf(world.units[id]!) });
    hint.textContent = line.text;
    const notes = line.entry ? options!.notes.get(line.entry)?.[this.#options.locale] : undefined;
    hint.title = notes ? fillNames(notes, { spell: spellName, creature: (entry) => { throw new Error(`a rotation note names creature ${entry}: not built`); } }) : "";
  }
```
In the `ROW` loop that builds the raid rows nothing changes (rows keep `dataset.unit`). If `Unit.owner` is named otherwise, use the field petOwners.ts reads (`unit.owner`, l.19).

- [ ] **Step 5: main.ts**

Imports: `import { advisorOf } from "../engine/advice.ts";`, `import { rotationNotes } from "./adviceWords.ts";`. In the `new Hud(...)` options add:
```ts
    advice: me && spec !== null && advisorOf(me) ? { rotation: advisorOf(me)!.rotation, notes: rotationNotes(spec) } : null,
```

- [ ] **Step 6: Typecheck and tests**

Run: `npm run typecheck` then `npm test`
Expected: clean; pass.

- [ ] **Step 7: BROWSER-TEXT.md**

Add to the training-page table:
```
| `src/training/Hud.ts`, `src/training/adviceWords.ts` (the combo trainer's hint, T1) | The assist switch's three levels, TRAINING-DESIGN §2.6's names: `Full` / `Voll`, `Hints only` / `Nur Hinweise`, `None (exam)` / `Keine (Prüfung)`; in the hint line `highest ready spell of the priority` / `höchster bereiter Zauber der Priorität` and `wait: {reason}` / `warten: {reason}`; the arrow `→` | The hint is the owner's combo trainer (7 Dec 2026); no client source. The rest of the line is game data or the tactics editor's words: spell names from Spell.dbc, unit names from the playbook's raid and creature_template_locale, the conditions, holds and refusals from src/tactics/labels.ts (`rotation.conds`, `holds`, `refusals`), the tooltip the rotation's entry notes (server/rotations, both locales). |
```

- [ ] **Step 8: Hand to the controller** (message: `Combo trainer T1 Task 8: the hint in the HUD`). The browser check is Task 10.

---

### Task 9: The coach's cost

Measured where it is most expensive: a healer with a 25-member pool [Fable, 7 Dec 2026, correction 6].

**Files:**
- Create: `tools/advice-cost.ts`

- [ ] **Step 1: Write the tool**

```ts
// The combo trainer's cost (T1 Task 9 [Fable, 7 Dec 2026]): adviceFor's time per call, which the coach pays once per step and human.
// Three cases: the DK on the dummy; the Discipline Priest in Marrowgar's 10-player raid; the same priest with 15 more players in her
// pool (RAID_MAX is 10, raid.ts: the 25 members are added to the built world for this measure only, standing near the raid with fixed
// health between 40 and 95 %, in groups 3 to 5). Each case: 30 s into the fight, 300 warm-up calls, then 3000 calls in batches of 100
// timed with performance.now; prints the median and the 95th percentile per call in microseconds. Target: under 1000 µs per call [I].
//   node tools/advice-cost.ts

import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, inWorld, run } from "../src/engine/world.ts";
import { adviceFor } from "../src/engine/advice.ts";
import { offset } from "../src/engine/geometry.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const book = (name: string) => JSON.parse(readFileSync(`server/playbooks/${name}.json`, "utf8")) as Playbook;

function measure(label: string, world: World, me: Unit): void {
  for (let i = 0; i < 300; i++) adviceFor(world, me, world.time);
  const perCall: number[] = [];
  for (let b = 0; b < 30; b++) {
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) adviceFor(world, me, world.time);
    perCall.push(((performance.now() - t0) / 100) * 1000);
  }
  perCall.sort((x, y) => x - y);
  const median = perCall[Math.floor(perCall.length / 2)]!, p95 = perCall[Math.floor(perCall.length * 0.95)]!;
  console.log(`${label}: median ${median.toFixed(0)} µs, p95 ${p95.toFixed(0)} µs per call ${p95 < 1000 ? "(under 1 ms)" : "(OVER 1 ms)"}`);
}

function fight(playbook: Playbook, slot: string, cls?: string): { world: World; me: Unit } {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  me.target = world.units.find((u) => u.kind === "boss")!.id;
  run(world, 40000, systems);
  return { world, me };
}

{ const { world, me } = fight(book("dummy"), "mt"); measure("DK on the dummy", world, me); }
{ const { world, me } = fight(book("marrowgar"), "healers", "priest"); measure("Disc Priest, Marrowgar 10", world, me); }
{
  const { world, me } = fight(book("marrowgar"), "healers", "priest");
  const raid = inWorld(world).filter((u) => u.kind === "player");
  for (let i = 0; i < 15; i++) {
    const from = raid[i % raid.length]!;
    const extra = addUnit(world, { kind: "player", name: `Extra${i + 1}`, role: from.role, cls: from.cls, level: from.level, pos: offset(from.pos, i, 3), maxHp: from.maxHp, sheet: from.sheet });
    extra.hp = Math.round(extra.maxHp * (0.4 + 0.55 * (((i * 37) % 100) / 100)));
    extra.group = 3 + Math.floor(i / 5);
    if (world.run) world.run.slotOf[extra.id] = null;
  }
  measure("Disc Priest, 25-member pool", world, me);
}
```
If `addUnit` needs other fields (the typecheck says which), copy them from the source member as above.

- [ ] **Step 2: Run it**

Run: `node tools/advice-cost.ts`
Expected: three lines. Write the numbers into the task's hand-off note and, in Task 11, into docs/GAPS.md if any p95 is over 1 ms (then the controller decides with Fable whether the coach must ask less often; do not change the coach here).

- [ ] **Step 3: Hand to the controller** (message: `Combo trainer T1 Task 9: tools/advice-cost.ts`, with the three lines).

---

### Task 10: Browser checks

**Files:** none (checks only). Use the preview servers `gateway` and `web` (.claude/launch.json); the training page is `http://localhost:5174/training.html?...`. Read the page through `window.training` (main.ts l.~343: `world`, `driver`, `renderNow`) and the DOM; screenshots only where the look matters.

- [ ] **Step 1: The DK on the dummy, deDE**

Open `http://localhost:5174/training.html?locale=deDE&boss=dummy&start=pull&mode=10n&slot=mt&cls=deathknight&seed=7`. Before the pull (the countdown), with the dummy selected (main.ts sets `me.target = 0`): Icy Touch's button has class `advised`; `.hint` reads `{Eisige Berührung's name from Spell.dbc} → Heroische Trainingsattrappe: {Frostfieber's name} von mir ist nicht auf dem Ziel (und keiner unterwegs)`. Check with:
```js
document.querySelector("#hud .action.advised")?.title; document.querySelector("#hud .hint").textContent
```
Press `2` after the countdown; during its GCD Plague Strike's button glows; after it, Plague Strike still glows until pressed; with both diseases up, Death Strike or Heart Strike as the runes allow. Hover the line: the entry's note in German.

- [ ] **Step 2: The same in enGB**

`locale=enGB`: the same line in English, no German word on the HUD.

- [ ] **Step 3: The paladin on Marrowgar, not the puller**

`boss=marrowgar&slot=ot&cls=paladin`: before the pull the line reads `wartet auf den Pull` and no button glows; after the pull the judgement or Holy Shield glows by the rotation.

- [ ] **Step 4: The Discipline Priest on Marrowgar**

`slot=healers&cls=priest`: in the fight a raid row glows (`#hud .member.advised`), its unit is the line's target; click the row, press the glowing key: the cast goes to that member (`eventsOf(training.world.events, "spell")` last entry's target). A self entry (Inner Fire before the pull is held; in the fight when it is gone) lights the player frame.

- [ ] **Step 5: The assist switch**

Click `Nur Hinweise`: the button glows, the line hides. `Keine (Prüfung)`: nothing glows. Reload: the level is kept. `Voll` again.

- [ ] **Step 6: Frame time**

`training.frameTimes` median over 600 frames, Marrowgar priest, with the level `Voll` and with `Keine (Prüfung)` (the coach runs in both; the difference is the HUD's drawing). Note both.

- [ ] **Step 7: Hand to the controller** with what was seen per step, and what was not verified.

---

### Task 11: Close the stage

**Files:**
- Modify: `docs/GAPS.md`

- [ ] **Step 1: The full checks**

Run: `npm run typecheck` then `npm test` then `node tools/golden.ts`
Expected: clean; pass; all 36 golden runs match.

- [ ] **Step 2: docs/GAPS.md**

Add a section "Combo trainer (T1)" with the entries of the Gaps list below (one bullet each, in GAPS.md's form: **what** — kind — where — source), and the Task 9 numbers if any p95 was over 1 ms.

- [ ] **Step 3: Hand to the controller** (message: `Combo trainer T1: GAPS.md`), with the stage report: tasks done, tests, browser checks, what was not verified, and the Gaps section.

---

## Gaps

- **`next` reads the conditions at `at`, the castability at the free moment, without the cost of the cast under way** — simplified [I] — src/engine/advice.ts `adviceFor` — spec "The advisor".
- **The human's aim is ours**: his selection, not the playbook's kill order; the opener rule before the pull [Fable, 7 Dec 2026] — simplified — advice.ts `humanAim` — spec "The advisor".
- **The hold words are the bots'** ("waits for the fight", "no living target") shown to a human; only `pull` is new — simplified — src/tactics/labels.ts `holds` — spec Gaps.
- **The scripted-human check compares six casts only** (presses at step times, the bot at exact ms) — not checked beyond — tests/engine-advice-follow.test.ts — Task 6.
- **The 25-member cost is measured on an enlarged built world**, not in a fight (RAID_MAX 10) — not checked — tools/advice-cost.ts, raid.ts l.27 — [Fable, 7 Dec 2026].
- **A pet target glows its owner's raid row** (the frames have no pet rows) — simplified — Hud.ts `#advise` — Task 8.
- **The human's requests and movement are not in the stream**: a human run is not yet replay and rewind (owner decision 8); T2's `clientCast` is the first half, the rest its own stage after T3 — not modelled — stream.ts, training/main.ts `beforeStep` — spec Gaps [Fable, 7 Dec 2026].
- **The Fire Mage, Frost DK and hunter have no bar**: no hint for them — missing — training/actionBar.ts ACTION_BARS — GAPS.md status table.
- **The review (T2) and the dummy practice (T3) are not in T1**: the start page still offers a healer on the dummy, which throws in buildScenario — known wrong until T3 — training/main.ts `startPage`, scenario.ts l.142–147 — spec "Dummy practice".
