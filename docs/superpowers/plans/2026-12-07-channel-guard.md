# The Channel Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A bot's plan move waits for its own channel's end or cuts it, by move kind, as mod-playerbots (PB) does: flee/kite and
formation (stage, stack) moves wait, avoid-aoe moves cut.

**Architecture:** One table in a new module `src/engine/channelGuard.ts` maps each plan move kind the engine has to "waits" or
"cuts", each row with its PB source. `bots.ts` sends each of its four bot point moves through one function, `planMove`, which
asks the table and, when the move waits, emits one `channelWait` stream event per channel and does not move. The cut itself stays
where it is (runner.ts: moving cuts a channel whose ChannelInterruptFlags hold AURA_INTERRUPT_FLAG_MOVE). `tools/healer-mana.ts`
reports waited kites and the deaths after them from the stream.

**Tech Stack:** TypeScript (Node ≥ 22.18, type stripping), `node --test`, `tsc -p tsconfig.json`.

**Decision this plan carries out** (Fable, 7 Dec 2026; docs/GAPS.md, Discipline Priest, the line beginning "A plan move (dodge,
kite, stack move) cuts a running channel"): follow PB. Not reopened here: the cut itself is faithful (64901's
ChannelInterruptFlags 0x7C2C hold AURA_INTERRUPT_FLAG_MOVE 0x8), and Hymn of Hope's target pick was checked correct.

**Branch:** `training-engine`. Do not switch branches. Do not commit yourself: each "Commit" step is the controller's.

---

## The PB sources (read 7 Dec 2026)

Line numbers are those of the patched checkout `.pb-build/modules/mod-playerbots` (the training patch adds 4 lines near the top of
`MovementActions.cpp`, so upstream commit `ecc4a53` reads 4 lower; both are given). Every check is
`bot->GetCurrentSpell(CURRENT_CHANNELED_SPELL) != nullptr`, which in AzerothCore holds from Spell::prepare on (the channel is put
in its container at prepare), so it covers our `preparing` state as well as `casting`.

| PB code | Patched l. | Upstream l. | What it does |
| --- | --- | --- | --- |
| `FleeAction::isUseful` (Ai/Base/Actions/MovementActions.cpp) | 1807–1810 | 1803–1806 | returns false while a channel runs: no flee/kite |
| `AvoidAoeAction::isUseful` (same file) | 1827–1835 | 1823–1831 | no channel check: the move runs and the movement cuts the channel |
| `CombatFormationMoveAction::isUseful` (same file) | 2258–2266, check 2263–2264 | 2254–2262 | returns false while a channel runs: no formation move |
| `FollowAction::isUseful` (Ai/Base/Actions/FollowActions.cpp) | 245–246 | same | the same refusal for following the formation |
| `ReachTargetAction::isUseful` (Ai/Base/Actions/ReachTargetActions.cpp) | 24–27 | same | the same refusal for walking into reach ("do not move while casting") |
| `PlayerbotAI::CanCastSpell` (Bot/PlayerbotAI.cpp) | 3448–3454 | same | no new cast while a channel runs (so a cast-move such as Disengage waits) |

Two non-PB references a reader will meet, recorded for the Gaps section, not followed:
- The reference server's own plan move, `WotlkTrainingMoveAction::Execute` (src/Ai/Training/WotlkTraining.cpp l.39–47, from
  server/patches/mod-playerbots-training.patch), has no channel check: on the reference server every plan move cuts.
- The reference module's Disengage reflex (server/mod-wotlk-training/src/MarrowgarTraining.cpp l.1590–1592) calls
  `InterruptNonMeleeSpells(false)` first, which interrupts a channel (AzerothCore Unit.cpp l.4079, l.4090–4091).

## The move kinds the engine has (src/engine/bots.ts, 7 Dec 2026)

Every bot point move is one of four `movePoint` calls in `bots.ts` (the other `movePoint` caller is Marrowgar's charge, a boss):

| Kind | Call site (bots.ts) | movePoint id | What issues it |
| --- | --- | --- | --- |
| `walk` | l.497 | 1 | walking to the director's order spot: every placement mode (fixed, boss, spread, each, pull, stay), the tank's hold walk-back (`holdBoss`), and the mechanic rules that move (`reach` = far-spike, `trap`'s walk to the boss) |
| `avoid-aoe` | l.493 | 2 | the playbook's allowed reflex out of burning ground (`allow: ["avoid aoe"]`) |
| `flee` | l.477 | 3 | a placement's `react` whose reaction has capability `flee` (Deathwhisper's `flee-shade`) |
| `disengage` | l.381 (via `disengage()`, called at l.453 trap and l.484 reaction) | 781 | Disengage (a spell): the `disengage` reaction (Marrowgar) and the trap rule's leap back |

Not move kinds (out of scope, see Gaps): the crowd-control rule's `stopMoving` plus `cancelCast` (bots.ts l.191–195), the
human's own movement (client input; `bot.ai.controlled` skips the human in bots.ts).

## The table (what Task 1 builds)

| Kind | Channel | PB source |
| --- | --- | --- |
| `walk` | waits | `CombatFormationMoveAction::isUseful` MovementActions.cpp l.2263–2264 (also FollowActions.cpp l.245–246, ReachTargetActions.cpp l.24–27) |
| `flee` | waits | `FleeAction::isUseful` MovementActions.cpp l.1809–1810 |
| `avoid-aoe` | cuts | `AvoidAoeAction::isUseful` MovementActions.cpp l.1827–1835 (no channel check) |
| `disengage` | waits | `PlayerbotAI::CanCastSpell` PlayerbotAI.cpp l.3448–3454 (a cast is refused while a channel runs) |

## What the change does to the reference runs (measured before writing, 7 Dec 2026)

A scratch probe (Task 0 Step 4 recreates it) over the 36 golden runs counted channels that ended early while their caster was
alive, by the caster's move after the step:

| Caster, channel | walk (id 1) | avoid-aoe (id 2) | no move |
| --- | --- | --- | --- |
| Stalorent, Penance heal 52988 | 40 cuts in 29 runs | 7 cuts in 7 runs | 2 (25H storm 42; lost target, not a move) |
| Stalorent, Divine Hymn 64843 | 1 (25H pull 42) | 0 | 0 |
| Almaamanar, Evocation 12051 | 1 (25H storm 7) | 2 | 2 |

No flee and no disengage cut a channel in the golden runs (Marrowgar has no flee reaction, and the hunter has no channel).
**Golden decision: the 36 runs cannot stay the same.** At least 29 change (walks that now wait; the new `channelWait` event).
This plan declares a golden step (Task 5): `node tools/golden.ts --write` only on `main`, after the verification there.

## Shortcut rules

- **Reference server parity: does not apply.** This is bot behaviour, not a new game mechanic: the PB source above is the
  reference (and the reference server's own training move differs from PB, see Gaps). No AzerothCore reference run.
- **Mutants: no 6–8 mutant suite.** The mutant suites (tools/parity-mutants.ts) are per class spell parity; this is one bot
  table. Instead each table row has a test that fails when the row is flipped (Task 1 Step 7 flips them by hand once).

## Files

- Create: `src/engine/channelGuard.ts` — the table, `channelling`, `planMove`, `waitedKites`.
- Modify: `src/engine/stream.ts` — the `channelWait` event.
- Modify: `src/engine/bots.ts` — the four bot `movePoint` calls go through `planMove`.
- Modify: `src/engine/spells/runner.ts` — the S7c1b open point in the head comment is settled (comment only).
- Modify: `tools/healer-mana.ts` — waited moves and deaths after a waited kite, per run.
- Create: `tests/engine-channel-guard.test.ts` — the table, each kind on a channelling runner, the bots.ts path, the report helper.
- Modify: `docs/GAPS.md`, `docs/NIGHT-REPORT.md`.
- On `main` only (Task 5): `tests/golden/marrowgar.json`.

**Conflicts with the hunter branch (S8a2, merged into training-engine before this runs):** S8a2 changes
`src/engine/movement.ts`; this plan does not touch movement.ts, but its Task 0 must re-read it (a new move kind such as a pet's
follow, or a change to `movePoint`'s signature, changes Task 2). Likely textual conflicts: `src/engine/bots.ts` (S8a2 may touch
`disengage`, `layTrap`, the trap rule or add pet moves), `src/engine/stream.ts` (if S8a2 adds events), `docs/GAPS.md`,
`docs/NIGHT-REPORT.md`, and `tests/golden/marrowgar.json` (if S8a2 declares its own golden step, re-measure Task 0 Step 4 after it).

---

### Task 0: Re-check the plan against the code

**Files:** none changed (scratchpad only).

- [ ] **Step 1: Confirm the merge state.** Run `git log --oneline -15` and `git log --oneline --merges -5`. Expected: the hunter
  S8a2 merge is in `training-engine`. If it is not, stop and ask the controller (this plan assumes it).

- [ ] **Step 2: Re-find the move kinds.** Run
  `git grep -n "movePoint(" -- src/engine` and `git grep -n "stopMoving(\|chase(" -- src/engine/bots.ts src/engine/casters.ts src/engine/director.ts`.
  Expected: in bots.ts exactly the four bot calls of the "move kinds" table (ids 1, 2, 3 and DISENGAGE), plus Marrowgar's charge
  in bosses/marrowgar/script.ts. If S8a2 added a bot or pet move (e.g. a pet's follow or a hunter's step back), add a row to the
  table in Task 1 with its PB source (find the PB action it stands for under `.pb-build/modules/mod-playerbots/src/Ai/` and read
  its `isUseful` for the channel check) and a test in Task 1 Step 3; a pet move never waits for its owner's channel (the check is
  on `bot`, the channeller itself).

- [ ] **Step 3: Re-check the PB lines.** Run
  `sed -n 1805,1812p .pb-build/modules/mod-playerbots/src/Ai/Base/Actions/MovementActions.cpp`,
  `sed -n 1825,1836p` and `sed -n 2256,2266p` on the same file. Expected: the two `CURRENT_CHANNELED_SPELL` checks at l.1809 and
  l.2263, none in `AvoidAoeAction::isUseful`. If the lines moved (a new patch), update every citation in this plan's tasks.

- [ ] **Step 4: Measure the cuts before the change.** Write this probe to the scratchpad as `channel-cuts.ts` (absolute
  `file:///` imports: Node on Windows refuses `F:` paths) and run it with `node <scratchpad>/channel-cuts.ts` (about 2 minutes):

```ts
// Scratch probe: channels that end early while their caster lives, by the caster's move after the step, over the 36 golden runs.
import { readFileSync } from "node:fs";
import { buildScenario } from "file:///F:/wotlk-web/src/engine/scenario.ts";
import { step } from "file:///F:/wotlk-web/src/engine/world.ts";
import { casterState } from "file:///F:/wotlk-web/src/engine/spells/state.ts";
const book = JSON.parse(readFileSync("F:/wotlk-web/tests/golden/marrowgar.playbook.json", "utf8"));
const counts: Record<string, number> = {}, runs: Record<string, Set<string>> = {};
for (const difficulty of ["10n", "10h", "25n", "25h"] as const) for (const start of ["storm", "pull", "spikes"] as const) for (const seed of [1, 7, 42]) {
  const { world, systems } = buildScenario({ seed, start, difficulty, playbook: book });
  while (world.time < 150000) {
    const before = new Map<number, number>();
    for (const u of world.units) { const c = casterState(u)?.casting; if (c?.channel === "casting" && c.ends > world.time + world.step) before.set(u.id, c.spell); }
    step(world, systems);
    for (const [id, spell] of before) {
      const u = world.units[id]!, c = casterState(u)?.casting;
      if ((c && c.spell === spell) || !u.alive) continue;
      const key = `${u.name} ${spell} ${u.move.kind === "point" ? `point:${u.move.id}` : u.move.kind}`;
      counts[key] = (counts[key] ?? 0) + 1;
      (runs[key] ??= new Set()).add(`${difficulty} ${start} ${seed}`);
    }
  }
}
for (const [k, n] of Object.entries(counts)) console.log(k, n, "cuts in", runs[k]!.size, "runs");
```

  Expected (7 Dec 2026, before S8a2): the figures of "What the change does to the reference runs". Keep the output for the night
  report. If S8a2 changed the golden runs, these figures change too; note the new ones.

- [ ] **Step 5: Check the golden baseline.** Run `node tools/golden.ts`. Expected: all 36 the same. If not, stop: the branch is
  not at a clean golden state and the declared change of Task 5 could not be told apart.

- [ ] **Step 6: Save the runs before the change.** Run `node tools/golden.ts --save .golden-before/channel-guard`. Expected: 36
  `.jsonl` files and 36 summaries in that git-ignored directory.

---

### Task 1: The table, the guard and its event

**Files:**
- Create: `src/engine/channelGuard.ts`
- Modify: `src/engine/stream.ts` (the union, after the `castFailed` member)
- Create: `tests/engine-channel-guard.test.ts`

- [ ] **Step 1: Write the failing tests (table and each kind on Hymn of Hope).**

```ts
// The channel guard [Fable, 7 Dec 2026, docs/GAPS.md]: a bot's plan move waits for its own channel's end or cuts it, by kind, as
// mod-playerbots does (src/engine/channelGuard.ts CHANNEL_GUARD). The channeller is the Discipline Priest's lab runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { CHANNEL_GUARD, PLAN_MOVE_KINDS, channelling, planMove, type PlanMoveKind } from "../src/engine/channelGuard.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const HYMN = 64901, PENANCE = 53007, PENANCE_HEAL_CHANNEL = 52988;

test("the table: one row per plan move kind, as mod-playerbots", () => {
  assert.deepEqual([...PLAN_MOVE_KINDS].sort(), ["avoid-aoe", "disengage", "flee", "walk"]);
  const expected: Record<PlanMoveKind, "waits" | "cuts"> = { walk: "waits", flee: "waits", "avoid-aoe": "cuts", disengage: "waits" };
  for (const kind of PLAN_MOVE_KINDS) {
    assert.equal(CHANNEL_GUARD[kind].channel, expected[kind], kind);
    assert.match(CHANNEL_GUARD[kind].source, /\.cpp l\.\d+/, `${kind} cites its PB source`);
  }
});

/** The priest in Hymn of Hope (on herself), 1.1 s in: its channel runs (8 s, a tick every 2 s). */
function inHymn() {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  run(l.world, 1100, l.systems);
  assert.equal(channelling(l.priest), HYMN, "Hymn of Hope runs");
  return l;
}

for (const kind of ["walk", "flee", "disengage"] as const) {
  test(`${kind}: waits for the channel's end, one channelWait event, then goes`, () => {
    const l = inHymn();
    const from = l.world.events.length;
    const to = { x: l.priest.pos.x + 10, y: l.priest.pos.y };
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), false);
    assert.equal(l.priest.move.kind, "none");
    run(l.world, 400, l.systems);
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), false, "still waiting");
    assert.equal(channelling(l.priest), HYMN, "not cut");
    assert.ok(heldOf(l.priest, HYMN, l.priest), "the channel's aura stays");
    const waits = eventsOf(l.world.events.slice(from), "channelWait");
    assert.deepEqual(waits.map((e) => ({ unit: e.unit, move: e.move, spell: e.spell })), [{ unit: l.priest.id, move: kind, spell: HYMN }], "once per channel and kind");
    run(l.world, 7000, l.systems);
    assert.equal(channelling(l.priest), null, "the channel ran out");
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), true);
    assert.equal(l.priest.move.kind, "point");
  });
}

test("avoid-aoe: moves at once and the movement cuts the channel (runner.ts, ChannelInterruptFlags 0x8)", () => {
  const l = inHymn();
  const from = l.world.events.length;
  assert.equal(planMove(l.world, l.priest, "avoid-aoe", { x: l.priest.pos.x + 10, y: l.priest.pos.y }, 7, 2), true);
  run(l.world, 100, l.systems);
  assert.equal(channelling(l.priest), null, "cut");
  assert.equal(heldOf(l.priest, HYMN, l.priest), undefined, "its aura went with the cancel");
  assert.equal(eventsOf(l.world.events.slice(from), "channelWait").length, 0);
});

test("Penance (a channel on another unit, split targets): a walk waits too", () => {
  const l = priestLab(() => null, { enable: true });
  l.tank.hp = Math.trunc(l.tank.maxHp / 2);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PENANCE, target: l.tank.id }])));
  run(l.world, 600, l.systems);
  assert.equal(channelling(l.priest), PENANCE_HEAL_CHANNEL, "Penance's heal channel 52988 runs (spell_pri_penance, scripts/casts.ts)");
  assert.equal(planMove(l.world, l.priest, "walk", { x: l.priest.pos.x + 10, y: l.priest.pos.y }, 7, 1), false);
  run(l.world, 300, l.systems);
  assert.equal(channelling(l.priest), PENANCE_HEAL_CHANNEL);
});

test("no channel: every kind moves, no event", () => {
  const l = priestLab(() => null, { enable: true });
  for (const kind of PLAN_MOVE_KINDS) {
    assert.equal(planMove(l.world, l.priest, kind, { x: l.priest.pos.x + 5, y: l.priest.pos.y }, 7, 1), true, kind);
  }
  assert.equal(eventsOf(l.world.events, "channelWait").length, 0);
});
```

- [ ] **Step 2: Run them to see them fail.**
  Run: `node --test tests/engine-channel-guard.test.ts`
  Expected: FAIL, `Cannot find module '../src/engine/channelGuard.ts'`.

- [ ] **Step 3: Add the stream event.** In `src/engine/stream.ts`, add the type import at the top
  (`import type { PlanMoveKind } from "./channelGuard.ts";`) and this member to `StreamEvent`, after the `castFailed` member:

```ts
  /**
   * A bot's plan move held back by its own channel (channelGuard.ts, the channel guard [Fable, 7 Dec 2026]): the move's kind and the
   * channel's spell, once per channel and kind. The move goes once the channel ends; a death after a waited `flee` is reported by
   * tools/healer-mana.ts (channelGuard.ts waitedKites).
   */
  | { t: number; e: "channelWait"; unit: number; move: PlanMoveKind; spell: number }
```

  (Move the `;` that ends the union from the `castFailed` member to the new one.)

- [ ] **Step 4: Write the module.** Create `src/engine/channelGuard.ts`:

```ts
// The channel guard [Fable, 7 Dec 2026, docs/GAPS.md, Discipline Priest]: whether a bot's plan move waits for its own channel's end
// or cuts it, by the move's kind, as mod-playerbots (PB, .pb-build/modules/mod-playerbots; line numbers of the patched checkout,
// upstream ecc4a53 reads 4 lower in MovementActions.cpp) decides: its flee and formation moves refuse while
// GetCurrentSpell(CURRENT_CHANNELED_SPELL) holds one, its avoid-aoe does not check. That container holds a channel from
// Spell::prepare on, so our `preparing` state counts as well as `casting`. The cut itself is the runner's (spells/runner.ts: moving
// cancels a channel whose ChannelInterruptFlags hold AURA_INTERRUPT_FLAG_MOVE, e.g. 64901's 0x7C2C), not this module's.
// Bots only: the human's own movement is the client's.

import type { Unit, World } from "./types.ts";
import type { StreamEvent } from "./stream.ts";
import type { Vec } from "./geometry.ts";
import { movePoint } from "./movement.ts";
import { casterState } from "./spells/state.ts";
import { emit } from "./world.ts";

/** A bot's point move, by what issues it (bots.ts). */
export type PlanMoveKind = "walk" | "avoid-aoe" | "flee" | "disengage";
export const PLAN_MOVE_KINDS: readonly PlanMoveKind[] = ["walk", "avoid-aoe", "flee", "disengage"];

/** The table: what a channel under way does to each kind, with its PB source. */
export const CHANNEL_GUARD: Readonly<Record<PlanMoveKind, { channel: "waits" | "cuts"; source: string }>> = {
  // The walk to the director's order spot: every placement, the tank's hold walk-back, the reach and trap rules' walks. PB's
  // formation and follow moves refuse during a channel; so does its walk into reach.
  walk: { channel: "waits", source: "PB Ai/Base/Actions/MovementActions.cpp l.2263–2264 (CombatFormationMoveAction::isUseful); FollowActions.cpp l.245–246; ReachTargetActions.cpp l.24–27" },
  // The kite from a hunter (a placement's flee reaction).
  flee: { channel: "waits", source: "PB Ai/Base/Actions/MovementActions.cpp l.1809–1810 (FleeAction::isUseful)" },
  // Out of burning ground (the playbook's allowed "avoid aoe"): no channel check, so the move runs and cuts the channel.
  "avoid-aoe": { channel: "cuts", source: "PB Ai/Base/Actions/MovementActions.cpp l.1827–1835 (AvoidAoeAction::isUseful, no channel check)" },
  // Disengage is a cast: PB casts nothing new while a channel runs.
  disengage: { channel: "waits", source: "PB Bot/PlayerbotAI.cpp l.3448–3454 (PlayerbotAI::CanCastSpell)" },
};

/** The channel the unit has under way (preparing or casting), by spell; null without one or off the runner. */
export function channelling(unit: Unit): number | null {
  const casting = casterState(unit)?.casting;
  return casting?.channel ? casting.spell : null;
}

/**
 * A bot's point move through the guard (movement.ts movePoint's arguments, and its kind): false and no move while its kind waits for
 * the bot's channel (one channelWait event per channel and kind), else the move, true.
 */
export function planMove(world: World, bot: Unit, kind: PlanMoveKind, to: Vec, speed: number, id: number): boolean {
  const spell = channelling(bot);
  if (spell !== null && CHANNEL_GUARD[kind].channel === "waits") {
    const key = `${spell}:${casterState(bot)!.casting!.started}:${kind}`;
    if (bot.ai.channelWait !== key) {
      bot.ai.channelWait = key;
      emit(world, { e: "channelWait", unit: bot.id, move: kind, spell });
    }
    return false;
  }
  movePoint(world, bot, to, speed, id);
  return true;
}

/**
 * The waited kites of a run, from its stream (tools/healer-mana.ts): per unit name, how many `flee` moves waited, and for each player
 * who died after at least one, the seconds from its last waited kite to its death. No threshold: the reader judges.
 */
export function waitedKites(events: readonly StreamEvent[], nameOf: (unit: number) => string): { waited: Record<string, number>; deathsAfter: { name: string; after: number; spell: number }[] } {
  const waited: Record<string, number> = {};
  const last = new Map<number, { t: number; spell: number }>();
  const deathsAfter: { name: string; after: number; spell: number }[] = [];
  for (const e of events) {
    if (e.e === "channelWait" && e.move === "flee") {
      waited[nameOf(e.unit)] = (waited[nameOf(e.unit)] ?? 0) + 1;
      last.set(e.unit, { t: e.t, spell: e.spell });
    } else if (e.e === "death" && last.has(e.unit)) {
      const w = last.get(e.unit)!;
      deathsAfter.push({ name: nameOf(e.unit), after: (e.t - w.t) / 1000, spell: w.spell });
    }
  }
  return { waited, deathsAfter };
}
```

  Check before running: `emit` is exported by `src/engine/world.ts` (bots.ts imports it from there);
  `casterState(...).casting.started` exists (spells/state.ts l.58); the `import type` cycle stream.ts ↔ channelGuard.ts is types only.

- [ ] **Step 5: Run the tests.**
  Run: `node --test tests/engine-channel-guard.test.ts`
  Expected: PASS (7 tests). If the Penance test finds no channel at 600 ms, print `casterState(l.priest)?.casting` and the
  priest's decisions: the lab's Penance needs a hurt friendly target in range and in front (castable.ts); adjust only the test's
  set-up (the tank's place or health), never the guard.

- [ ] **Step 6: Typecheck.**
  Run: `npm run typecheck`
  Expected: no errors (the new event is part of `StreamEvent`; no exhaustive switch over events breaks — if one does, add the
  `channelWait` case there doing nothing, with a comment that the event is a report only).

- [ ] **Step 7: Check that each row's test bites.** Flip `walk` to `"cuts"`, run the test file: the `walk` test and the table test
  fail. Restore. Flip `avoid-aoe` to `"waits"`: the avoid-aoe test fails. Restore. Change `channelling` to read only
  `casting?.channel === "casting"`: no test should fail here (the lab's preparing lasts 1 ms); note that in the night report as
  "preparing: by reading, untested". Restore. Rerun: PASS.

- [ ] **Step 8: Commit (controller).**

```bash
git add src/engine/channelGuard.ts src/engine/stream.ts tests/engine-channel-guard.test.ts
git commit -m "Channel guard: the table of plan move kinds (wait or cut a channel, as mod-playerbots)"
```

---

### Task 2: The bots move through the guard

**Files:**
- Modify: `src/engine/bots.ts` (l.17 import; `disengage` l.379–382; the flee l.477; the avoid-aoe l.493; the walk l.497)
- Test: `tests/engine-channel-guard.test.ts` (append)

- [ ] **Step 1: Write the failing test through the bots system (a Marrowgar run).**

```ts
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { dist, offset, angleTo } from "../src/engine/geometry.ts";

test("bots.ts: Stalorent off her spot during Hymn of Hope walks back only after the channel (Marrowgar 10N, seed 1)", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8"));
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: book });
  run(world, 30_000, systems);
  const priest = world.units.find((u) => u.name === "Stalorent")!;
  assert.ok(priest.alive && world.run!.orders[priest.id], "in the fight with an order");
  // Her own Hymn of Hope, through the runner's request path (the bots' own casts' path).
  for (let i = 0; i < 40 && channelling(priest) !== HYMN; i++) {
    if (!casterState(priest)!.casting) requestCast(priest, { spell: HYMN, target: priest.id }, world.time, { first: true });
    run(world, 100, systems);
  }
  assert.equal(channelling(priest), HYMN, "Hymn of Hope runs");
  // Put her 6 yd off her order spot, away from the boss, out of any burning ground.
  const order = world.run!.orders[priest.id]!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  priest.pos = offset(order.spot, angleTo(boss.pos, order.spot), order.leash + 6);
  const zones = bossOf(world.boss!).zones(world);
  assert.ok(zones.every((z) => dist(z.pos, priest.pos) > z.radius + 3), "precondition: no burning ground there (else pick another seed)");
  const from = world.events.length;
  run(world, 1000, systems);
  assert.equal(channelling(priest), HYMN, "the walk waited");
  assert.notEqual(priest.move.kind, "point");
  assert.ok(eventsOf(world.events.slice(from), "channelWait").some((e) => e.unit === priest.id && e.move === "walk" && e.spell === HYMN));
  run(world, 8000, systems);
  assert.equal(channelling(priest), null);
  assert.ok(dist(priest.pos, world.run!.orders[priest.id]!.spot) <= world.run!.orders[priest.id]!.leash + 0.5 || priest.move.kind === "point", "she walks once it ends");
});
```

  Check before running: `Zone` has `radius` (boss.ts l.26–35; if it is named otherwise, use bots.ts's `inside(z)` reading of it),
  and `requestCast`'s fourth argument (runner.ts l.692: `opts: { first?: boolean }`).

- [ ] **Step 2: Run it to see it fail.**
  Run: `node --test --test-name-pattern "bots.ts: Stalorent" tests/engine-channel-guard.test.ts`
  Expected: FAIL at "the walk waited" (bots.ts still calls `movePoint` directly; the walk cuts Hymn).

- [ ] **Step 3: Route the four moves through `planMove`.** In `src/engine/bots.ts`:

  Import (next to the movement import, l.17): `import { planMove } from "./channelGuard.ts";` (keep `movePoint` only if another
  bots.ts line still uses it; after this step none should, so the import becomes `import { stopMoving } from "./movement.ts";`).

  `disengage` (l.379–382) becomes:

```ts
/** Disengage away from `from`: the leap backwards (its spell, then a 20 yd move at 30 yd/s); none while the bot channels (channelGuard.ts). */
function disengage(world: World, bot: Unit, from: Unit): boolean {
  if (!planMove(world, bot, "disengage", offset(bot.pos, angleTo(from.pos, bot.pos), 20), 30, DISENGAGE)) return false;
  emit(world, { e: "spell", unit: bot.id, spell: DISENGAGE, target: null });
  return true;
}
```

  (The spell event now follows the move event; both carry the same `t`. Its callers: at the trap (l.453) set
  `bot.ai.disengageReady` only when `disengage(...)` returned true; at the reaction (l.482–486) set `run.reacted[bot.id]` only when
  it returned true, so a waited Disengage is tried again on the next step while the pursuit lasts.)

  The trap call becomes:

```ts
      if (world.time >= ((bot.ai.disengageReady as number | undefined) ?? 0) && disengage(world, bot, b)) bot.ai.disengageReady = world.time + DISENGAGE_COOLDOWN;
```

  The reaction becomes:

```ts
      if (reaction.capability === "disengage" && pursuit && source && run.reacted[bot.id] !== pursuit.key && dist(source.pos, bot.pos) <= (order.reactDistance ?? 10)) {
        if (disengage(world, bot, source)) run.reacted[bot.id] = pursuit.key;
        continue;
      }
```

  The flee (l.477):

```ts
          if (!heading || dist(heading, source.pos) < dist(bot.pos, source.pos) + 2) planMove(world, bot, "flee", fleePoint(module, bot, source, order.spot), RUN, 3);
```

  The avoid-aoe (l.493):

```ts
      if (bot.move.kind !== "point" || bot.move.id !== 2) planMove(world, bot, "avoid-aoe", exit(bot.pos, fire, walking ? order.spot : null, zones), RUN, 2);
```

  The walk (l.497):

```ts
      if (!heading || dist(heading, to) > 0.5) planMove(world, bot, "walk", to, RUN, 1);
```

  Comment above the flee branch, one line added: `// A flee waits for the bot's own channel (channelGuard.ts, PB FleeAction::isUseful l.1809–1810); it still does nothing else.`

- [ ] **Step 4: Run the guard tests and the bots tests.**
  Run: `node --test tests/engine-channel-guard.test.ts tests/engine-bots.test.ts`
  Expected: PASS. A bots test that pinned a Disengage's event order (spell before move) fails: change only its expected order, and
  say so in the night report.

- [ ] **Step 5: Run the whole suite and the typecheck.**
  Run: `npm run typecheck` then `npm test`
  Expected: typecheck clean. Tests: PASS except tests that pin a whole run's figures where a walk now waits (kill times, healer
  mana, a death); for each, re-run its run before (`git stash`) and after, confirm the first difference is a `channelWait` (use
  `node tools/sim.ts --start <s> --seed <n> --out <scratchpad>/before.jsonl` and `after.jsonl`, then compare by hand), and update
  the expected figure with a comment naming this stage. Any other first difference is a bug: stop and debug
  (superpowers:systematic-debugging).

- [ ] **Step 6: Commit (controller).**

```bash
git add src/engine/bots.ts tests/engine-channel-guard.test.ts
git commit -m "Channel guard: the bots' walks, kites and Disengage wait for their channel; avoid-aoe cuts it"
```

---

### Task 3: Deaths after a waited kite, reported

The cheapest honest way: the run's own stream already holds `death`; Task 1 added `channelWait`. `tools/healer-mana.ts` already
runs every boss per seed and prints each run's deaths, so it prints the waited kites and the deaths after them from the stream
(no threshold; the seconds are printed for the reader). Deathwhisper's Vengeful Shades are where kites happen.

**Files:**
- Modify: `tools/healer-mana.ts` (the per-run record l.60–68, its fill l.117–121, the two print lines l.144 and l.157)
- Test: `tests/engine-channel-guard.test.ts` (append)

- [ ] **Step 1: Write the failing helper test.**

```ts
import { waitedKites } from "../src/engine/channelGuard.ts";
import type { StreamEvent } from "../src/engine/stream.ts";

test("waitedKites: counts waited flees by name; a death after one reports the seconds since the last", () => {
  const events: StreamEvent[] = [
    { t: 1000, e: "channelWait", unit: 3, move: "flee", spell: 64901 },
    { t: 1200, e: "channelWait", unit: 3, move: "walk", spell: 64901 },
    { t: 5000, e: "channelWait", unit: 3, move: "flee", spell: 52988 },
    { t: 6500, e: "death", unit: 3 },
    { t: 7000, e: "death", unit: 4 },
  ];
  const names = ["", "", "", "Stalorent", "Khaonan"];
  assert.deepEqual(waitedKites(events, (u) => names[u]!), { waited: { Stalorent: 2 }, deathsAfter: [{ name: "Stalorent", after: 1.5, spell: 52988 }] });
});
```

- [ ] **Step 2: Run it.**
  Run: `node --test --test-name-pattern waitedKites tests/engine-channel-guard.test.ts`
  Expected: PASS already (Task 1 wrote the helper). If it fails, fix the helper, not the test.

- [ ] **Step 3: Print it in healer-mana.ts.** Add to the per-run record (l.60):
  `waitedKites: Record<string, number>; deathsAfterKite: { name: string; after: number; spell: number }[];`
  fill it where `deaths` is filled (l.121):

```ts
    ...(({ waited, deathsAfter }) => ({ waitedKites: waited, deathsAfterKite: deathsAfter }))(waitedKites(world.events, (u) => world.units[u]!.name)),
```

  (import `waitedKites` from `../src/engine/channelGuard.ts`), and append to both print lines (l.144 and l.157), after the deaths:

```ts
+ `; waited kites ${Object.entries(r.waitedKites).map(([n, k]) => `${n} ${k}`).join(", ") || "none"}`
+ `${r.deathsAfterKite.length ? `; DIED AFTER A WAITED KITE: ${r.deathsAfterKite.map((d) => `${d.name} ${d.after.toFixed(1)} s after (channel ${d.spell})`).join(", ")}` : ""}`
```

  Also add one sentence to the head comment's "Prints per run:" list: "the waited kites (a flee held back by the unit's own
  channel, channelGuard.ts) and each death after one, with the seconds since the last".

- [ ] **Step 4: Run it.**
  Run: `node tools/healer-mana.ts --unit Stalorent --bosses deathwhisper --seeds 1,7,42 --difficulty 25n` and the same with
  `--difficulty 10h`, then `node tools/healer-mana.ts --unit Khaonan --bosses deathwhisper --seeds 1,7,42`.
  Expected: each run line ends with "waited kites …" (none is an honest result). Keep the output for the night report. A
  verdict that changed from the S7c1b night report is reported there with the waited kites beside it, not tuned away.

- [ ] **Step 5: Commit (controller).**

```bash
git add tools/healer-mana.ts tests/engine-channel-guard.test.ts
git commit -m "healer-mana: waited kites and the deaths after them"
```

---

### Task 4: The probe after the change, and the browser

**Files:** none changed (scratchpad, browser).

- [ ] **Step 1: Re-run Task 0 Step 4's probe.**
  Expected: no line with `point:1` (walk) or `point:3` (flee); `point:2` (avoid-aoe) lines remain (they cut, as PB). Lines with
  `none` (a lost target, a run-out) may stay. Any `point:1` left is a walk that bypassed the guard: stop and find its call site.

- [ ] **Step 2: First differences against the saved runs.**
  Run: `node tools/golden.ts --first-diff-from .golden-before/channel-guard --own Stalorent`, then the same with `--own Almaamanar`
  and `--own Khaonan`.
  Expected: each changed run is `own` in one of the three; its first differing event is that unit's `channelWait` (against the
  saved run's `move` of the same unit at the same `t`). A run `NOT own` in all three: read it by hand; any first difference that is
  not a channeller's own is a bug.

- [ ] **Step 3: Browser check (AGENTS.md: done only after the running browser).** Start the preview server `web`, open the
  training page with a Marrowgar 10N run and a Deathwhisper 10N run (as the S7c1b/S7c2 browser checks in docs/NIGHT-REPORT.md),
  let each play at least 60 s from the pull. Expected: no errors in the console (`read_console_messages --onlyErrors`); Stalorent
  stands through a Penance or Hymn when the stack moves and joins after it. Name in the night report what was not seen (a waited
  kite is rare and likely not seen in a 60 s look).

---

### Task 5: Golden (declared step) and docs

**Files:**
- Modify: `src/engine/spells/runner.ts` (the head comment's S7c1b bullet, l.542–546)
- Modify: `docs/GAPS.md` (Discipline Priest section, l.204–208)
- Modify: `docs/NIGHT-REPORT.md` (a new section at the end)
- On `main` only: `tests/golden/marrowgar.json`

- [ ] **Step 1: runner.ts comment.** Replace the sentence "Whether a plan move should wait for a channel, or a channel wait for a
  plan move, is open (mod-playerbots' flee and formation moves refuse during a channel, MovementActions.cpp l.1809–1810,
  l.2263–2264; its avoid-aoe does not, l.1827–1835)." with: "Since the channel guard [Fable, 7 Dec 2026] a walk, a kite and a
  Disengage wait for the bot's own channel and avoid-aoe cuts it, as mod-playerbots (channelGuard.ts CHANNEL_GUARD)."

- [ ] **Step 2: GAPS.md.** Replace the five lines l.204–208 by:

```markdown
- **A plan move and a running channel** — done (the channel guard, 7 Dec 2026): walk, flee and Disengage wait for the bot's own
  channel, avoid-aoe cuts it, as PB — channelGuard.ts CHANNEL_GUARD — PB MovementActions.cpp l.1809–1810, l.2263–2264,
  l.1827–1835; PlayerbotAI.cpp l.3448–3454; NR channel guard.
```

  and add the rows of this plan's "Gaps" section below it, each as `- **what** — open — where — source.`

- [ ] **Step 3: Night report.** Append a section "## The channel guard (date)" with: the table; the probe before and after
  (Task 0 Step 4, Task 4 Step 1); the golden runs that changed and their first differences (Task 4 Step 2); the healer-mana
  lines with waited kites and deaths after them (Task 3 Step 4); tests changed in Task 2 Step 5 and why; the browser check;
  **Not verified:** the `preparing` state (by reading only, Task 1 Step 7), a waited Disengage (no hunter channels), a waited
  kite seen in the browser, the reference server (not run: bot behaviour, PB is the reference); and a **Gaps** section (this
  plan's).

- [ ] **Step 4: Commit (controller).**

```bash
git add src/engine/spells/runner.ts docs/GAPS.md docs/NIGHT-REPORT.md
git commit -m "Channel guard: GAPS and night report"
```

- [ ] **Step 5: The declared golden step (controller, on `main` only, after the merge and after Task 4's checks pass there).**
  Run on `main`: `node tools/golden.ts` (expected: the changed runs of Task 4 Step 2, no others), then
  `node tools/golden.ts --write`, then `node tools/golden.ts` (expected: all 36 the same).
  Why: a walk that waited for Penance (29 of 36 runs before the change), Divine Hymn or Evocation moves later, and the new
  `channelWait` event is in the hashed stream.

```bash
git add tests/golden/marrowgar.json
git commit -m "Golden: the channel guard's declared change (walks wait for the bot's channel)"
```

---

## Gaps

| Kind | Where | Source |
| --- | --- | --- |
| The reference server's plan move cuts every channel (no channel check), unlike PB's formation moves; our engine now differs from the reference server here | server/patches/mod-playerbots-training.patch, WotlkTraining.cpp `WotlkTrainingMoveAction` l.39–47 | PB MovementActions.cpp l.2263–2264 |
| The reference module's Disengage reflex interrupts a channel first; ours waits (PB's CanCastSpell). Untested in a fight: no hunter has a channel | bots.ts `disengage`; MarrowgarTraining.cpp l.1590–1592 | AzerothCore Unit.cpp l.4090–4091; PB PlayerbotAI.cpp l.3448–3454 |
| The crowd-control rule cancels a runner's cast under way, a channel included (bots.ts l.191); PB would refuse the CC cast during a channel | bots.ts `crowdControl` | PB PlayerbotAI.cpp l.3448–3454 |
| A waited move during a long channel (Hymn of Hope, Divine Hymn, Tranquility, Evocation: 6–8 s) leaves the bot off its spot that long; PB has the same wait, no cancel-channel-to-move rule in our plan (PB's CancelChannelAction is not in our bots) | bots.ts | PB Ai/Base/Actions/CancelChannelAction.cpp l.13–15 |
| The `preparing` state is guarded by reading, not by a test (it lasts 1 ms) | channelGuard.ts `channelling` | AzerothCore Spell::prepare (the channel's container) |
| Tranquility and Evocation have no test of their own (the guard does not look at the spell) | tests/engine-channel-guard.test.ts | — |

## Open questions for Fable

1. **Disengage while channelling: wait (PB) or cut (our reference module's reflex)?** The plan follows PB (waits). Recommendation:
   keep "waits"; it matters only once a hunter channels (Volley is not in the kit).
2. **Should the reference server's training move get the same channel check**, so the reference and the engine agree? Recommendation:
   no for now (the shortcut rules: bot behaviour, PB is the reference); record it as a gap (above) and revisit with the next
   playerbots patch.

## Fable's answers (7 Dec 2026)

- **Q1 (Disengage during a channel): wait, as PB.** Disengage is a new cast and PB starts nothing new while a channel runs; the
  reference module's reflex (MarrowgarTraining.cpp l.1590–1592) is our own older code, not the standard. It matters once the
  hunter channels Volley: note that in the table row.
- **Q2 (the reference server's training move, WotlkTraining.cpp l.39–47): record it as a gap, do not patch now.** The engine is
  the product and PB the standard for bot moves; bot movement is in no parity capture. Revisit with the next playerbots patch.
- **Also:** the waited-move listing in tools/healer-mana.ts covers every unit, not only healers, so a tank's walk-back or a
  positioning move the fight depends on cannot be delayed by a channel without showing in the report. The crowd-control note
  (the rule cancels a runner's channel where PB would refuse the cast) gets its own GAPS.md entry.
