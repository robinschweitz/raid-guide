# Restoration Druid S3c1 (Khaonan heals through the runner: the pool, the chooser, the guide's rotation) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Khaonan, the raid's Restoration Druid, heals every fight through the spell runner with a rotation written as data, as Valdris
tanks since S2c1:
- a playbook field `healPool` on a healer slot says whom he heals (a set: `mainTank`, `tanks`, `raid`, `group:N`), with its editor in
  enGB and deDE;
- mod-playerbots' chooser picks the member to heal inside the pool;
- the rotation format gains a target per entry (`heal`, `mainTank`, `self`, and `cure`: a member of the pool with an aura the entry's
  dispel removes, after PB's "party member to dispel"), a healing profile per entry (`raid`, `tank`), and two conditions: "my HoT on the
  target" and "at least N pool members at or below X %" (PB's AoeHealValue);
- Remove Curse is in the bot's play (the spec, [Owner], for Deathwhisper's Curse of Torpor);
- `server/rotations/resto-druid.json` follows Wowhead's WotLK Classic Restoration Druid healing guide, with both profiles;
- the threat hold never holds a heal on a friend;
- the stream's heal event carries the overheal;
- the mana test gates the declared golden step.

**Architecture:**
- **The pool and the chooser** live in a new `src/engine/healTarget.ts`, as the threat hold lives in `threatHold.ts`: the field's check, its
  default, the profile it implies, and `healTarget(world, healer)`, PartyMemberToHeal::Calculate's raid branch over the pool's members.
- **One view per entry target.** `rotation.ts decide` takes a function from an entry's target to a `CasterView` (or one view, as today's
  callers pass). `casters.ts decideFor` builds each view lazily: the aim's target (an enemy, as before), the chooser's pick, the run's main
  tank, the caster, the member to cure. Each view also carries the pool's health percents (`poolHp`) for the count condition. An entry
  without `target` reads the aim, so the Fire Mage's and Valdris's rotations decide exactly as before.
- **The healer bot.** `bots.ts` gives a runner healer the aim `{ heal: true }` in place of the healer model's heal. Stalorent stays on the
  model and keeps the model's chooser.
- **Golden stays identical until Task 11**, the one declared step: no rotation for `druid:healer` is in `rotations.ts ROTATIONS` before
  it, so no scenario enables Khaonan; the tests pass the druid's rotation through `buildScenario`'s `rotations` option.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world, the S1–S3 spell runner (`src/engine/spells/`), the
tactics editor (`src/tactics/`), AzerothCore's source in `.pb-build/src/server/`, mod-playerbots in `.pb-build/modules/mod-playerbots/`.

**Spec:** `docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md`, section "S3c1: the bot and the fights" and build step 3. S3a
(`2026-11-25-resto-druid-s3a1.md`, `-s3a2.md`) and S3b (`2026-11-25-resto-druid-s3b.md`) are done; S3a2's "Handover notes for the S3c1
plan" are closed here: note 1 (the overheal) in Task 11, note 2 (`group:N` reads `Unit.group`) in Task 1, note 4 (Barkskin's trigger) in
Task 7. S3c2 (the human's druid, the HUD, self-cast from Wow.exe) is not in this plan.

---

## Rules for every task

- **AzerothCore's code and mod-playerbots' code win.** Cite file and line in comments. The paths:
  - under `.pb-build/src/server/game/`: U = Entities/Unit/Unit.cpp, O = Entities/Object/Object.cpp, S = Spells/Spell.cpp,
    SAE = Spells/Auras/SpellAuraEffects.cpp, D = `../scripts/Spells/spell_druid.cpp`;
  - PB = `.pb-build/modules/mod-playerbots/src/`, PBC = `.pb-build/modules/mod-playerbots/conf/playerbots.conf.dist`.

  Where this plan and the code differ, follow the code, change the test to the code's rule, and report it with the line. A "Read" step is
  part of its task: do it before that task's code.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit.** Stage with `git add` only the files a step names. Do not unstage what S3a and S3b staged. Never touch
  `server/playbooks/*.json` unless a step says so, and never `.env` or `server/runtime/`. The plan files stay untracked.
- **Tests:** `node --test <file>` for one file, `npm test` for the suite (S3b ended at 1 328 tests: 1 325 pass, 2 skipped, 1 todo;
  record the count at your start), and `npx tsc --noEmit -p .`. Each task ends with all three green.
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task except Task 11, the declared step. Any other change of
  a hash is a bug: stop and find it.
- **Sims** read the working-tree playbooks. The owner may have unstaged edits there; compare before and after on the same files.
- **Our own choices** (a threshold, an order, a reading of the guide) are marked "ours" in the comment or the rotation's note, with the
  reason.
- **Questions** go to Fable (an Agent on the fable model), not the owner. Report them as NEEDS_CONTEXT. The open ones are listed at the end.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/playbook.ts` (modify) | `HealPoolMember`; `Slot.healPool` |
| `src/engine/healTarget.ts` (create) | the pool's check and default, `healProfileOf`, `inPool`, `distance2d`, `healTarget` (PB's chooser), the health tiers, `poolHealth` (AoeHealValue), `cureTarget` (PartyMemberToDispel) |
| `src/engine/spells/dispel.ts` (modify) | export `dispelOf` (an aura's dispel type, runner or module aura) for `cureTarget` |
| `src/engine/scenario.ts` (modify) | `checkHealPools(book)` at the build |
| `src/engine/rotation.ts` (modify) | the entry's `target` (with `cure`) and `profile`; the conditions `hot` up / remainsBelow / stacksBelow and `membersBelow` with `count`; `decide(viewOf, rotation, profile?)` |
| `src/engine/spells/view.ts` (modify) | `poolHp?`, the pool's health percents (casters.ts fills it) |
| `src/engine/character/specs.ts` (modify) | `ROTATION_SPELLS["druid:healer"]` |
| `src/engine/casters.ts` (modify) | `Aim` gains `{ heal: true }`; `decideFor` builds one view per entry target; the threat hold reads the aim's enemy only |
| `src/engine/bots.ts` (modify) | a runner healer: the aim `{ heal: true }`, faces the chooser's pick, no model heal |
| `src/tactics/editing.ts`, `src/tactics/Inspector.ts` (modify) | the heal pool's editor on a healer slot |
| `src/tactics/rotationEdit.ts`, `rotationWords.ts`, `RotationTab.ts` (modify) | the entry's target and profile, the HoT condition |
| `src/tactics/labels.ts`, `docs/BROWSER-TEXT.md` (modify) | the new words in enGB and deDE |
| `server/rotations/resto-druid.json` (create) | the guide's rotation, both profiles |
| `tools/healer-mana.ts` (create) | the mana test and Khaonan's numbers in the sims |
| `tools/golden.ts` (modify) | `--ignore <field>`, `--own <name>` for `--first-diff-from` |
| `src/engine/spells/heal.ts`, `src/engine/stream.ts` (modify, Task 11) | the heal event's `overheal` |
| `src/engine/rotations.ts` (modify, Task 11) | loads resto-druid.json |
| `src/engine/spells/runner.ts` (modify, Task 12) | "Open points S3c1 adds" |
| tests (create) | `engine-heal-pool`, `engine-heal-target`, `engine-cure-target`, `engine-casters-heal`, `engine-resto-rotation`, `engine-druid-bot`, `engine-druid-bot-mana`, `engine-golden-diff`, `engine-druid-kills` |

---

### Task 1: The heal pool field

The spec's pool: a set of members on a healer slot. It mirrors PB's "focus heal targets" (PB `Ai/Base/Value/PartyMemberToHeal.cpp`
l.47–75), which is a set, not a ranking. An absent field means `["raid"]`. The field also implies the healing profile (Fable's
decision 1): a pool of tanks only (`mainTank`, `tanks`) is the tank profile, anything else the raid profile.

**Files:**
- Modify: `src/engine/playbook.ts` (`HealPoolMember`, `Slot.healPool`)
- Create: `src/engine/healTarget.ts`
- Modify: `src/engine/scenario.ts` (call `checkHealPools` after `world.playbook = book`)
- Test: `tests/engine-heal-pool.test.ts` (create)

- [ ] **Step 1: Read**
  - `src/engine/threatHold.ts` (the pattern: presets, the problem check, the reader that throws).
  - `src/engine/scenario.ts` l.76–120 (the raid's order, `unit.group`, `assign`).
  - PB `Ai/Base/Value/PartyMemberToHeal.cpp` l.47–75 (the focus branch).

- [ ] **Step 2: Write the failing test**

```ts
// S3c1 Task 1: the playbook's healPool on a healer slot (healTarget.ts): its check, its default, the profile it implies, its members.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkHealPools, healPoolOf, healPoolProblem, healProfileOf, inPool, poolOfUnit } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

test("a pool is a non-empty list of mainTank, tanks, raid and group:1 to group:5, each once", () => {
  assert.equal(healPoolProblem(["mainTank", "group:2"]), null);
  assert.match(healPoolProblem([])!, /empty/);
  assert.match(healPoolProblem(["group:6"])!, /not mainTank/);
  assert.match(healPoolProblem(["raid", "raid"])!, /twice/);
  assert.match(healPoolProblem("raid")!, /not a list/);
});

test("absent: the whole raid (the spec's declared change from the model's chooser)", () => {
  assert.deepEqual(healPoolOf(undefined), ["raid"]);
  assert.deepEqual(healPoolOf({ id: "healers", who: { role: "healer" } }), ["raid"]);
});

test("the profile: tanks only is tank healing, anything else raid healing (Fable's decision 1)", () => {
  assert.equal(healProfileOf(["mainTank"]), "tank");
  assert.equal(healProfileOf(["mainTank", "tanks"]), "tank");
  assert.equal(healProfileOf(["tanks", "group:2"]), "raid");
  assert.equal(healProfileOf(["raid"]), "raid");
});

test("a pool on a slot that is not a healer slot, or a malformed one, is the playbook's error at the build", () => {
  const b = book();
  b.slots.find((s) => s.id === "melee")!.healPool = ["raid"];
  assert.throws(() => checkHealPools(b), /not a healer slot/);
  const c = book();
  c.slots.find((s) => s.id === "healers")!.healPool = [];
  assert.throws(() => buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: c }), /empty/);
});

test("the members: mainTank is the run's main tank, tanks every tank, group:N the raid subgroup (Unit.group, five per group)", () => {
  const b = book();
  b.slots.find((s) => s.id === "healers")!.healPool = ["mainTank", "group:2"];
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: b, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const khaonan = players.find((u) => u.name === "Khaonan")!;
  const pool = poolOfUnit(world, khaonan);
  assert.deepEqual(pool, ["mainTank", "group:2"]);
  const inside = players.filter((u) => inPool(world, u, pool)).map((u) => u.name);
  // The default raid: Valdris, Durgur, Stalorent, Khaonan, Almaamanar in group 1; the main tank is the puller Valdris.
  assert.deepEqual(inside, ["Valdris", "Ocnan", "Teresa", "Stellena", "Kalexand", "Yegos"]);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-heal-pool.test.ts`
Expected: FAIL (no module `healTarget.ts`).

- [ ] **Step 4: The field**

In `playbook.ts`, above `Slot`:

```ts
/**
 * A member set of a healer slot's pool (S3c1, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "The pool"): the run's main tank
 * (RunState.mainTank, the raid's MEMBER_FLAG_MAINTANK), every tank, the whole raid, or raid subgroup N (Unit.group). The pool mirrors
 * mod-playerbots' "focus heal targets" (PB Ai/Base/Value/PartyMemberToHeal.cpp l.47–75): a set, not a ranking.
 */
export type HealPoolMember = "mainTank" | "tanks" | "raid" | `group:${1 | 2 | 3 | 4 | 5}`;
```

and in `Slot`: `/** Whom a healer bot of the slot heals (healTarget.ts); absent: the whole raid. */ healPool?: HealPoolMember[];`

- [ ] **Step 5: healTarget.ts, its first part**

```ts
// Whom a healer bot of the spell runner heals (stage S3c1, docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "Whom to heal",
// "The pool"): the healer slot's pool (playbook.ts Slot.healPool), and inside it mod-playerbots' chooser (healTarget, Task 2). The pool
// also names the rotation's healing profile: a pool of tanks only heals as the guide's tank healer, any other as its raid healer
// (Fable's decision 1, 30 Nov 2026: our reading of "chosen by the fight's damage pattern", the owner's pool being that choice).

import type { HealPoolMember, Playbook, Slot } from "./playbook.ts";
import type { Unit, World } from "./types.ts";

export const HEAL_POOL_MEMBERS: readonly HealPoolMember[] = ["mainTank", "tanks", "raid", "group:1", "group:2", "group:3", "group:4", "group:5"];
/** A slot without the field: the whole raid, mod-playerbots' raid branch (PartyMemberToHeal.cpp l.77–135). */
export const ABSENT_HEAL_POOL: readonly HealPoolMember[] = ["raid"];
/** The rotation's healing profiles (rotation.ts Entry.profile). */
export type HealProfile = "raid" | "tank";

/** Why a healPool is not valid, or null. */
export function healPoolProblem(pool: unknown): string | null {
  if (!Array.isArray(pool)) return "healPool is not a list";
  if (pool.length === 0) return "healPool is empty";
  for (const m of pool) if (!HEAL_POOL_MEMBERS.includes(m as HealPoolMember)) return `healPool's ${JSON.stringify(m)} is not mainTank, tanks, raid or group:1 to group:5`;
  if (new Set(pool).size !== pool.length) return "healPool names a member twice";
  return null;
}

/** Throws on a malformed pool, or a pool on a slot whose `who` is not a healer (buildScenario, before any bot reads it). */
export function checkHealPools(book: Playbook): void {
  for (const slot of book.slots) {
    if (slot.healPool === undefined) continue;
    if (slot.who.role !== "healer") throw new Error(`the playbook "${book.boss}": slot ${slot.id} has a healPool but is not a healer slot`);
    const problem = healPoolProblem(slot.healPool);
    if (problem) throw new Error(`the playbook "${book.boss}": slot ${slot.id}: ${problem}`);
  }
}

export const healPoolOf = (slot: Slot | undefined): readonly HealPoolMember[] => slot?.healPool ?? ABSENT_HEAL_POOL;

/** A unit's pool: its own slot's (RunState.slotOf), or the whole raid without a run or a slot. */
export function poolOfUnit(world: World, unit: Unit): readonly HealPoolMember[] {
  const slotId = world.run?.slotOf[unit.id] ?? null;
  return healPoolOf(slotId === null ? undefined : world.playbook?.slots.find((s) => s.id === slotId));
}

export const healProfileOf = (pool: readonly HealPoolMember[]): HealProfile => (pool.every((m) => m === "mainTank" || m === "tanks") ? "tank" : "raid");

/** Whether a raid player is in the pool's union. */
export function inPool(world: World, unit: Unit, pool: readonly HealPoolMember[]): boolean {
  return pool.some((m) => m === "raid" || (m === "tanks" && unit.role === "tank") || (m === "mainTank" && world.run?.mainTank === unit.id)
    || (m.startsWith("group:") && unit.group === Number(m.slice(6))));
}
```

In `scenario.ts`, after `world.playbook = book;`: `checkHealPools(book);` (import from `./healTarget.ts`).

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-heal-pool.test.ts`, then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; golden `all 36 runs identical` (no playbook has the field).

- [ ] **Step 7: Stage**

`git add src/engine/playbook.ts src/engine/healTarget.ts src/engine/scenario.ts tests/engine-heal-pool.test.ts`

---

### Task 2: mod-playerbots' chooser inside the pool

PartyMemberToHeal::Calculate's raid branch (PB `Ai/Base/Value/PartyMemberToHeal.cpp` l.77–136), with the pool as the member list:
- `MinValueCalculator calc(100)` (l.45): a member is taken only when its value is below the lowest so far, starting at 100. A member at full
  health within 38.5 yd is never chosen, and nobody hurt gives no target.
- In a raid every living member counts (l.85, `isRaid`). The run's raid is one raid group (friendly.ts); a raid of five or fewer is a party
  in PB (`Group::isRaidGroup`), whose branch also asks `IsTargetOfSpellCast` (l.85). That branch is not built: declared, open points.
- The value: health percent + distance / 10, or health percent + 30 beyond `HealDistance` 38.5 yd (l.87–95; PBC l.422;
  PlayerbotAIConfig.cpp l.114). The distance is `GetDistance2d`, less both combat reaches, at least 0 (O l.1322–1326).
- `Check` (l.139–146): not charmed, within `HealDistance × 2` = 77 yd, in line of sight. Line of sight is not built for any target in the
  runner (casters.ts); the chooser follows the runner, a declared gap.
- Pets and charms (l.108–134): the engine has none (friendly.ts). The WSG flag carrier (l.96–101): not in PvE.
- Ties: strict `<` keeps the first member probed, the group's order. Ours is the raid's order (unit ids, scenario.ts adds the raid in
  order); PB's focus branch walks its focus list instead (l.53): declared.
- `GetHealthPct` is a float (Unit.h); the sums are floats: `Math.fround`.

The health tiers (PBC l.445–448: critical 25, low 45, medium 65, almost full 85) are nested: every party-member trigger has minValue 0
(PB `Ai/Base/Trigger/HealthTriggers.h` l.87–127), so a member at 20 % meets all four. The rotation's `targetHpBelow` already reads that
way (`view.targetHp < n`, no lower bound). The tiers are exported for the rotation's notes and tests.

**Files:**
- Modify: `src/engine/healTarget.ts`
- Test: `tests/engine-heal-target.test.ts` (create)

- [ ] **Step 1: Read** PB PartyMemberToHeal.cpp l.31–146, HealthTriggers.h l.87–127, PBC l.415–450, O l.1322–1326 and l.2904–2907
  (GetObjectSize: UNIT_FIELD_COMBATREACH), `bots.ts charmed` (l.119).

- [ ] **Step 2: Write the failing test**

```ts
// S3c1 Task 2: healTarget, mod-playerbots' PartyMemberToHeal::Calculate (PB Ai/Base/Value/PartyMemberToHeal.cpp l.77–146) inside the pool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { distance2d, healTarget, HEALTH_TIERS } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { HealPoolMember, Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

/** The 10n raid at the pull, every player at full health on Khaonan's spot; `place(name, yd, pct)` moves one along x and hurts it. */
function raid(pool?: HealPoolMember[], boss = "marrowgar") {
  const book = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
  if (pool) book.slots.find((s) => s.id === "healers")!.healPool = pool;
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string): Unit => players.find((u) => u.name === name)!;
  const khaonan = by("Khaonan");
  for (const u of players) { u.pos = { ...khaonan.pos }; u.hp = u.maxHp; }
  const place = (name: string, yd: number, pct: number): Unit => {
    const u = by(name);
    u.pos = { x: khaonan.pos.x + yd + u.combatReach + khaonan.combatReach, y: khaonan.pos.y };
    u.hp = Math.round((u.maxHp * pct) / 100);
    return u;
  };
  return { world, khaonan, by, place };
}

test("nobody hurt: no target (MinValueCalculator calc(100), l.45)", () => {
  const { world, khaonan } = raid();
  assert.equal(healTarget(world, khaonan), null);
});

test("the lowest health percent plus distance / 10 wins (l.87–95)", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 30, 50);  // 50 + 3.0
  const teresa = place("Teresa", 5, 52.5); // 52.5 + 0.5
  assert.equal(healTarget(world, khaonan), teresa);
});

test("beyond HealDistance 38.5 yd: health + 30 (PBC l.422)", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 45, 60);  // 90
  const teresa = place("Teresa", 5, 85); // 85.5
  assert.equal(healTarget(world, khaonan), teresa);
});

test("beyond 77 yd (HealDistance × 2, Check l.144–145): never", () => {
  const { world, khaonan, place } = raid();
  place("Stellena", 80, 10);
  assert.equal(healTarget(world, khaonan), null);
});

test("dead and charmed members are not chosen (l.82, Check l.144)", () => {
  const { world, khaonan, place } = raid(undefined, "deathwhisper");
  const stellena = place("Stellena", 5, 10);
  addAura(world, stellena, bossOf("deathwhisper").charms[0]!, 10000);
  const teresa = place("Teresa", 5, 50);
  teresa.alive = false;
  const ocnan = place("Ocnan", 5, 70);
  assert.equal(healTarget(world, khaonan), ocnan);
});

test("ties: the first in the raid's order (strict <, l.103)", () => {
  const { world, khaonan, place } = raid();
  const ocnan = place("Ocnan", 5, 50);
  place("Teresa", 5, 50);
  assert.ok(ocnan.id < (inWorld(world).find((u) => u.name === "Teresa")!.id));
  assert.equal(healTarget(world, khaonan), ocnan);
});

test("the healer counts himself (the group's loop, l.77–106)", () => {
  const { world, khaonan } = raid();
  khaonan.hp = Math.round(khaonan.maxHp * 0.4);
  assert.equal(healTarget(world, khaonan), khaonan);
});

test("inside the pool only: tanks, the main tank, a group", () => {
  const tanks = raid(["tanks"]);
  tanks.place("Stellena", 5, 10);
  const durgur = tanks.place("Durgur", 5, 80);
  assert.equal(healTarget(tanks.world, tanks.khaonan), durgur);
  const main = raid(["mainTank"]);
  main.place("Durgur", 5, 10);
  const valdris = main.place("Valdris", 5, 90);
  assert.equal(healTarget(main.world, main.khaonan), valdris);
  main.world.run!.mainTank = main.by("Durgur").id;
  assert.equal(healTarget(main.world, main.khaonan), main.by("Durgur"));
  const g2 = raid(["group:2"]);
  g2.place("Valdris", 5, 10);
  const yegos = g2.place("Yegos", 5, 90);
  assert.equal(healTarget(g2.world, g2.khaonan), yegos);
});

test("distance2d: the 2D distance less both combat reaches, at least 0 (O l.1322–1326)", () => {
  const { khaonan, place } = raid();
  assert.ok(Math.abs(distance2d(khaonan, place("Teresa", 12, 50)) - 12) < 1e-4);
  assert.equal(distance2d(khaonan, khaonan), 0);
});

test("the health tiers are mod-playerbots' (PBC l.445–448)", () => {
  assert.deepEqual(HEALTH_TIERS, { critical: 25, low: 45, medium: 65, almostFull: 85 });
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-heal-target.test.ts`
Expected: FAIL (`healTarget` is not exported).

- [ ] **Step 4: The chooser**

Append to `healTarget.ts` (imports: `inWorld` from `./world.ts`, `bossOf` from `./bosses/index.ts`, `hasAura` from `./combat.ts`; check
that `combat.ts` does not import `healTarget.ts`, so no cycle forms):

```ts
const f = Math.fround;
/** Playerbots.HealDistance (PBC l.422; PlayerbotAIConfig.cpp l.114). */
export const HEAL_DISTANCE = 38.5;
/** The party-member health triggers' maxima (PBC l.445–448), each with minValue 0 (HealthTriggers.h l.87–127): nested. */
export const HEALTH_TIERS = { critical: 25, low: 45, medium: 65, almostFull: 85 } as const;

/** WorldObject::GetDistance2d(obj) (O l.1322–1326): the 2D distance less both objects' sizes (UNIT_FIELD_COMBATREACH, O l.2904–2907), at least 0. */
export function distance2d(a: Unit, b: Unit): number {
  const d = f(f(Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y)) - a.combatReach - b.combatReach);
  return d > 0 ? d : 0;
}

/**
 * PartyMemberToHeal::Calculate (PB Ai/Base/Value/PartyMemberToHeal.cpp l.77–136), the raid branch (l.85: every living member), over the
 * healer's pool (poolOfUnit) in the raid's order: value = health percent + distance / 10, or + 30 beyond HEAL_DISTANCE (l.87–95); the
 * lowest below 100 wins (MinValueCalculator, l.45, strict <, l.103); Check (l.139–146): not charmed (the boss module's charms), within
 * HEAL_DISTANCE × 2. Not built, declared: line of sight (the runner checks none, casters.ts), pets and charms (none in the engine),
 * the party branch's IsTargetOfSpellCast (a raid of five or fewer, l.85), the flag carrier (l.96–101). Null: nobody to heal.
 */
export function healTarget(world: World, healer: Unit): Unit | null {
  const pool = poolOfUnit(world, healer);
  const charms = world.boss ? bossOf(world.boss).charms : [];
  let best: Unit | null = null, min = 100;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || !inPool(world, u, pool)) continue;
    const health = f((100 * u.hp) / u.maxHp);
    const d = distance2d(healer, u);
    const value = d > HEAL_DISTANCE ? f(health + 30) : f(health + f(d / 10));
    if (value >= min) continue;
    if (charms.some((spell) => hasAura(u, spell)) || d >= HEAL_DISTANCE * 2) continue;
    min = value;
    best = u;
  }
  return best;
}
```

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-heal-target.test.ts`, then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS, identical (nothing calls it yet).

- [ ] **Step 6: Stage**

`git add src/engine/healTarget.ts tests/engine-heal-target.test.ts`

---

### Task 2b: The member to cure, and the pool's count of hurt members

**Remove Curse** is in S3 by the owner's decision (the spec: for Deathwhisper's Curse of Torpor, which the module's adherents cast,
`bosses/deathwhisper/script.ts` l.552–553 and l.604–607). mod-playerbots' Restoration Druid has the "cure" strategy by default (PB
`Bot/Factory/AiFactory.cpp` l.357: `"resto", "cure", …`): DruidCureStrategy's "party member remove curse" → "remove curse on party" at
57 (PB `Ai/Class/Druid/Strategy/GenericDruidStrategy.cpp` l.83–92), above every heal of RestoDruidStrategy but Nature's Swiftness (58).
The trigger and the action read one value, "party member to dispel" with DISPEL_CURSE (DruidPartyMemberRemoveCurseTrigger,
PB `Ai/Class/Druid/DruidTriggers.h` l.281–288; CastDruidRemoveCurseOnPartyAction, `Ai/Class/Druid/Action/DruidActions.h` l.329–333;
PartyMemberNeedCureTrigger, `Ai/Base/Trigger/CureTriggers.cpp` l.17–26; CurePartyMemberAction, `Ai/Base/Actions/GenericSpellActions.cpp`
l.397–400). That value, PartyMemberToDispel (PB `Ai/Base/Value/PartyMemberToDispel.cpp` l.10–30), is FindPartyMember
(PB `Ai/Base/Value/PartyMemberValue.cpp` l.30–104) with the predicate:
- **the order:** the group's members, the bot's own subgroup pushed to the front one by one (so in reverse order), the others appended
  (l.37–51); then split into healers, tanks and the others, each list keeping that order, and searched in that order (l.67–101). No master
  in the engine;
- **the predicate:** alive and `HasAuraToDispel` (PB `Bot/PlayerbotAI.cpp` l.4475–4516): a visible, not passive aura whose spell's
  Dispel is the type; with a duration left of at least DispelAuraDuration 700 ms, or none (l.4498–4500; PBC l.387); on a friend only a
  negative spell's (l.4505–4510), so a charmed member, no friend, is never chosen;
- **Check** (PartyMemberValue.cpp l.106–114): within SpellDistance × 2 = 57 yd (PBC l.420) and in line of sight (not built, declared).

Ours: the search runs over the pool's members, as the heal pick does (Fable, 30 Nov 2026). `GetDistance` is 3D less both sizes; ours is
`distance2d` (declared, as for the chooser).

**The count of hurt members** (Fable's decision 3): PB's AoeHealValue (PB `Ai/Base/Value/AoeHealValues.cpp` l.11–43) counts the group's
living members within SightDistance 100 yd (PBC l.419) whose health is **at or below** a tier (l.38–40); AoeHealTrigger is active at a count
of at least 2 (PB `Ai/Base/Trigger/HealthTriggers.cpp` l.23; `Ai/Base/TriggerContext.h` l.274–286). Ours counts the pool's members, as
Fable decided; the rotation chooses N.

**Files:**
- Modify: `src/engine/healTarget.ts`, `src/engine/spells/dispel.ts` (export `dispelOf`)
- Test: `tests/engine-cure-target.test.ts` (create)

- [ ] **Step 1: Read** the PB files above, `spells/dispel.ts` l.20–70 (`dispelOf`, `dispellableList`), and the Deathwhisper script's
  Curse of Torpor (its aura's source is the adherent).

- [ ] **Step 2: Write the failing test**

```ts
// S3c1 Task 2b: cureTarget (PB PartyMemberToDispel over FindPartyMember) and poolHealth (PB AoeHealValue), inside the pool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cureTarget, poolHealth, SIGHT_DISTANCE } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { boss } from "../src/engine/director.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const TORPOR = 71237, DISPEL_CURSE = 2;
function raid() {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string) => players.find((u) => u.name === name)!;
  const khaonan = by("Khaonan");
  for (const u of players) { u.pos = { ...khaonan.pos }; u.hp = u.maxHp; }
  const curse = (name: string, ms = 15000) => { addAura(world, by(name), TORPOR, ms, boss(world)!); return by(name); };
  return { world, khaonan, by, curse };
}

test("nobody cursed: no member to cure", () => {
  const { world, khaonan } = raid();
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), null);
});

test("healers first, then tanks, then the others (PartyMemberValue.cpp l.67–101)", () => {
  const { world, khaonan, curse } = raid();
  curse("Stellena");
  const valdris = curse("Valdris");
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), valdris);
  const stalorent = curse("Stalorent");
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), stalorent);
});

test("the own subgroup first, in reverse order (push_front, l.42–49)", () => {
  const { world, khaonan, curse } = raid();
  curse("Teresa");        // group 2, others
  curse("Almaamanar");    // group 1, others
  const kalexand = curse("Kalexand"); // group 2
  assert.notEqual(cureTarget(world, khaonan, DISPEL_CURSE), kalexand);
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE)!.name, "Almaamanar");
});

test("an aura ending within 700 ms, a charmed or dead member, or one 57 yd or farther, is not chosen", () => {
  const { world, khaonan, curse } = raid();
  curse("Stellena", 500);
  const yegos = curse("Yegos");
  yegos.pos = { x: khaonan.pos.x + 60 + yegos.combatReach + khaonan.combatReach, y: khaonan.pos.y };
  curse("Ocnan").alive = false;
  addAura(world, curse("Teresa"), bossOf("deathwhisper").charms[0]!, 10000);
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), null);
});

test("poolHealth: the pool's living members within 100 yd, in percent", () => {
  const { world, khaonan, by } = raid();
  by("Stellena").hp = Math.round(by("Stellena").maxHp * 0.5);
  by("Yegos").pos = { x: khaonan.pos.x + SIGHT_DISTANCE + 10, y: khaonan.pos.y };
  const hp = poolHealth(world, khaonan);
  assert.equal(hp.length, 9);
  assert.equal(hp.filter((h) => h <= 85).length, 1);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-cure-target.test.ts`. Expected: FAIL.

- [ ] **Step 4: Build it**

In `dispel.ts`, export `dispelOf` (no change of its body). In `healTarget.ts`:

```ts
/** Playerbots.SightDistance (PBC l.419): AoeHealValue's reach (AoeHealValues.cpp l.35). */
export const SIGHT_DISTANCE = 100;
/** Playerbots.SpellDistance (PBC l.420): PartyMemberValue::Check's reach is twice it (PartyMemberValue.cpp l.112). */
export const SPELL_DISTANCE = 28.5;
/** Playerbots.DispelAuraDuration (PBC l.387): an aura ending sooner is not dispelled (PlayerbotAI.cpp l.4498–4500). */
export const DISPEL_AURA_DURATION = 700;

/**
 * AoeHealValue (PB Ai/Base/Value/AoeHealValues.cpp l.11–43) over the pool: the health percent of each living pool member within
 * SIGHT_DISTANCE (l.32–36), for the rotation's count condition (rotation.ts membersBelow: at or below, l.38–40). Ours: the pool's members,
 * not the group's (Fable, 30 Nov 2026); the distance 2D.
 */
export function poolHealth(world: World, healer: Unit): number[] {
  const pool = poolOfUnit(world, healer);
  return inWorld(world).filter((u) => u.kind === "player" && u.alive && inPool(world, u, pool) && distance2d(healer, u) < SIGHT_DISTANCE)
    .map((u) => f((100 * u.hp) / u.maxHp));
}

/**
 * PartyMemberToDispel (PB Ai/Base/Value/PartyMemberToDispel.cpp l.10–30) over the pool: FindPartyMember's order (PartyMemberValue.cpp
 * l.37–101: the own subgroup first in reverse order, the others after; healers, then tanks, then the others), the first alive member with
 * HasAuraToDispel of the type (PlayerbotAI.cpp l.4475–4516: not passive, not ending within DISPEL_AURA_DURATION, on a friend a negative
 * aura only, so a charmed member never) within SPELL_DISTANCE × 2 (l.106–114). Not built, declared: line of sight; pets (l.22–24).
 */
export function cureTarget(world: World, healer: Unit, dispelType: number): Unit | null {
  const pool = poolOfUnit(world, healer);
  const charms = world.boss ? bossOf(world.boss).charms : [];
  const members = inWorld(world).filter((u) => u.kind === "player" && inPool(world, u, pool));
  const own = members.filter((u) => u.group === healer.group).reverse(), rest = members.filter((u) => u.group !== healer.group);
  const ordered = [...own, ...rest];
  const lists = [ordered.filter((u) => u.role === "healer"), ordered.filter((u) => u.role === "tank"), ordered.filter((u) => u.role !== "healer" && u.role !== "tank")];
  const cursed = (u: Unit): boolean => u.auras.some((a) => dispelOf(a) === dispelType && a.until - world.time >= DISPEL_AURA_DURATION && !isPositiveAura(a));
  for (const list of lists) for (const u of list) {
    if (!u.alive || charms.some((spell) => hasAura(u, spell)) || !cursed(u)) continue;
    if (distance2d(healer, u) >= SPELL_DISTANCE * 2) continue;
    return u;
  }
  return null;
}
```

  `isPositiveAura`: read how dispel.ts decides an aura's positivity (`isPositiveSpell` for a runner aura; a module aura's is "not built" for
  magic) and reuse it; a module curse from a creature (Curse of Torpor) is negative by its source, an enemy. A case the engine cannot answer
  throws, naming the gap. A passive aura (the sheet's, `until` Infinity with no source) is not visible to the predicate: leave passive
  auras out explicitly, citing l.4495.

- [ ] **Step 5: Run the tests**

`node --test tests/engine-cure-target.test.ts`, then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

- [ ] **Step 6: Stage**

`git add src/engine/healTarget.ts src/engine/spells/dispel.ts tests/engine-cure-target.test.ts`

---

### Task 3: The rotation format: a target and a profile per entry, the HoT condition

`decide` has one target per decision today (rotation.ts l.299: `view.target ?? view.unit`). The spec gives each entry a target:
- `heal`: the chooser's pick (Task 2);
- `mainTank`: the run's main tank, as PB's "lifebloom on main tank" (PB `Ai/Class/Druid/Strategy/RestoDruidStrategy.cpp` l.45–46;
  BuffOnMainTankAction, PB `Ai/Base/Actions/GenericSpellActions.cpp` l.675);
- `self`: the caster;
- `cure`: the member to cure (Task 2b), for a dispel. Every `cure` entry's spell must have one dispel effect of one type
  (`ResolvedRotation.cureType`, from SPELL_EFFECT_DISPEL's MiscValue: Remove Curse's is DISPEL_CURSE 2); another is an error (`target`);
- absent: the aim, as today (an enemy). The Fire Mage's and Valdris's files have no `target` and decide exactly as before.

The **count condition** (Fable's decision 3): `{ "membersBelow": X, "count": N }` holds when at least N of the pool's members within
100 yd are at or below X % (`view.poolHp`, Task 2b's `poolHealth`; AoeHealValue's `<=`, AoeHealValues.cpp l.38–40). X is a percent, N a
whole number of 1 or more. The words say "at or below", the code's rule.

Entry conditions read the view of the entry's own target: `targetHpBelow` on a `heal` entry is the pick's health. A self spell's entry may
name `heal` as its target when its condition reads the pick (Nature's Swiftness below 25 %): castable.ts ignores the unit of a self spell
(InitExplicitTargets S l.773–783).

The **HoT condition** reads the caster's own aura on the entry's target, and a HoT on its way counts (a Regrowth being cast): `hot` with
`up`, `remainsBelow` (seconds; absent counts as ending) or `stacksBelow` (stacks; absent is 0). It is what makes PB's next action run on
the same target: CastAuraSpellAction::isUseful (GenericSpellActions.cpp l.276–283) is false while the bot's own aura is on the target
(`isOwner`), and Lifebloom's own isUseful reads its stacks and duration (PB `Ai/Class/Druid/Action/DruidActions.cpp` l.45–53).

A **profile** per entry (`raid` or `tank`; absent: both) holds the guide's two profiles in one ordered list. `decide` passes over entries of
the other profile without a trace (they are not this bot's list). A rotation with profiles needs one: decide throws without it.

**Files:**
- Modify: `src/engine/rotation.ts`
- Modify: `src/engine/character/specs.ts` (`ROTATION_SPELLS["druid:healer"]`)
- Test: extend `tests/engine-rotation-load.test.ts`, `tests/engine-rotation-decide.test.ts`

- [ ] **Step 1: Read** rotation.ts in full, `spells/view.ts` (debuffs: "the target's auras from this caster", pending), PB
  GenericSpellActions.cpp l.276–283, DruidActions.cpp l.45–53. Confirm the auras' ids with `node tools/spell-dump.ts 16870 17116 33891`:
  Clearcasting 16870 (Omen of Clarity's buff, `scripts/druid.ts` l.209), Nature's Swiftness's aura 17116 on the caster, Tree of Life 33891.

- [ ] **Step 2: Write the failing tests**

In `tests/engine-rotation-load.test.ts`, add (a druid rotation's source as the file's `SOURCE`):

```ts
const DRUID = (entries: unknown[]) => ({ spec: "druid:healer", source: SOURCE, entries });

test("an entry's target: heal, mainTank or self; absent is the aim", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "heal" }, { id: "b", cast: "lifebloom", target: "mainTank" }, { id: "c", cast: "barkskin", target: "self" }, { id: "d", cast: "nourish" }]));
  assert.deepEqual(r.entries.map((e) => e.target), ["heal", "mainTank", "self", "aim"]);
  assert.deepEqual(r.spellsByTarget, { aim: [50464], heal: [48441], mainTank: [48451], self: [22812], cure: [] });
  assert.equal(r.cureType, null);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "focus" }])), (e: RotationError) => e.problem.code === "target" && e.problem.entry === 0);
});

test("an entry's profile: raid or tank; absent is both; a rotation with one is `profiled`", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "heal", profile: "raid" }, { id: "b", cast: "nourish", target: "heal" }]));
  assert.deepEqual(r.entries.map((e) => e.profile), ["raid", null]);
  assert.equal(r.profiled, true);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", profile: "dps" }])), (e: RotationError) => e.problem.code === "profile");
});

test("the HoT condition: up, remainsBelow, stacksBelow; its words name it in the shape error", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "lifebloom", target: "mainTank", when: [{ hot: "lifebloom", stacksBelow: 3 }, { hot: "rejuvenation", up: true }, { hot: "regrowth", remainsBelow: 2 }] }]));
  assert.deepEqual(r.entries[0]!.when, [{ kind: "hotStacksBelow", spell: 48451, arg: 3 }, { kind: "hotUp", spell: 48441, arg: true }, { kind: "hotRemainsBelow", spell: 48443, arg: 2 }]);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom", stacksBelow: 0 }] }])), (e: RotationError) => e.problem.code === "stacks");
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom", mine: true, up: true }] }])), /mine/);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "lifebloom", when: [{ hot: "lifebloom" }] }])), /hot up \/ remainsBelow \/ stacksBelow/);
});

test("the count condition: membersBelow (percent) with count (whole, 1 or more)", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "wildGrowth", target: "heal", when: [{ membersBelow: 85, count: 3 }] }]));
  assert.deepEqual(r.entries[0]!.when, [{ kind: "membersBelow", spell: 0, arg: 85, count: 3 }]);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "wildGrowth", when: [{ membersBelow: 85, count: 0 }] }])), (e: RotationError) => e.problem.code === "stacks");
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "wildGrowth", when: [{ membersBelow: 85 }] }])), /membersBelow with count/);
});

test("a cure entry: its spell's dispel type is the rotation's cureType; a spell without a dispel effect is a target problem", () => {
  const r = loadRotation(DRUID([{ id: "a", cast: "removeCurse", target: "cure" }]));
  assert.equal(r.cureType, 2);
  assert.throws(() => loadRotation(DRUID([{ id: "a", cast: "rejuvenation", target: "cure" }])), (e: RotationError) => e.problem.code === "target");
});
```

In `tests/engine-rotation-decide.test.ts`, add:

```ts
import type { EntryTarget } from "../src/engine/rotation.ts";

const HEALER = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [
  { id: "lb-mt", cast: "lifebloom", target: "mainTank", profile: "tank", when: [{ hot: "lifebloom", stacksBelow: 3 }] },
  { id: "rejuv", cast: "rejuvenation", target: "heal", when: [{ hot: "rejuvenation", up: false }] },
  { id: "nourish", cast: "nourish", target: "heal", when: [{ targetHpBelow: 85 }] },
  { id: "bark", cast: "barkskin", target: "self", when: [{ healthBelow: 50 }] },
] });
const FREE_DRUID = Object.fromEntries(HEALER.spells.map((s) => [s, null])) as Record<number, CastRefusal | null>;
/** One view per entry target: the main tank 1, the pick 2, the caster 4. */
const views = (by: Partial<Record<EntryTarget, Partial<CasterView>>> = {}) => (kind: EntryTarget): CasterView =>
  view({ unit: 4, target: kind === "heal" ? 2 : kind === "mainTank" ? 1 : kind === "self" ? 4 : null, castable: FREE_DRUID, ...by[kind] });

test("each entry reads and aims at its own target's view", () => {
  const d = decide(views({ heal: { targetHp: 60, debuffs: [{ spell: 48441, remains: 9000, stacks: 1 }] } }), HEALER, "raid");
  assert.deepEqual(d, { entry: "nourish", intent: { spell: 50464, target: 2 }, above: [{ entry: "rejuv", cond: 0, value: true }] });
});

test("the other profile's entries are passed over without a trace; tank: Lifebloom at the main tank below 3 stacks", () => {
  assert.equal(decide(views(), HEALER, "raid").entry, "rejuv");
  const d = decide(views({ mainTank: { debuffs: [{ spell: 48451, remains: 5000, stacks: 2 }] } }), HEALER, "tank");
  assert.deepEqual(d.intent, { spell: 48451, target: 1 });
});

test("a HoT on its way counts as up (the cast under way, view.pending)", () => {
  const d = decide(views({ heal: { pending: [{ spell: 48441, remains: 15000, stacks: 1 }], targetHp: 90 } }), HEALER, "raid");
  assert.equal(d.entry, null);
});

test("the count condition reads view.poolHp, at or below (AoeHealValues.cpp l.38–40)", () => {
  const WG = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [{ id: "wg", cast: "wildGrowth", target: "heal", when: [{ membersBelow: 85, count: 3 }] }] });
  const free = Object.fromEntries(WG.spells.map((s) => [s, null])) as Record<number, CastRefusal | null>;
  assert.equal(decide(view({ castable: free, poolHp: [85, 80, 40, 100] }), WG).entry, "wg");
  assert.deepEqual(decide(view({ castable: free, poolHp: [86, 80, 40] }), WG).above, [{ entry: "wg", cond: 0, value: 2 }]);
});

test("a rotation with profiles needs one", () => {
  assert.throws(() => decide(views(), HEALER), /profile/);
});

test("one view as before: every entry without a target reads it (the Fire Mage's rotation unchanged)", () => {
  assert.equal(decide(view(), R).entry, "living-bomb");
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-rotation-load.test.ts tests/engine-rotation-decide.test.ts`
Expected: FAIL (no druid names, no `target`, no `hot`).

- [ ] **Step 4: The names**

In `specs.ts`, add to `ROTATION_SPELLS`, and extend the comment above it with the druid's names and their sources (the kit: KITS; Clearcasting
16870, Omen of Clarity's buff, `scripts/druid.ts`; Nature's Swiftness's aura 17116 on the caster; Tree of Life 33891, the sheet's self buff,
SPECS):

```ts
  "druid:healer": {
    healingTouch: 48378, rejuvenation: 48441, regrowth: 48443, lifebloom: 48451, swiftmend: 18562, innervate: 29166, nourish: 50464,
    wildGrowth: 53251, tranquility: 48447, naturesSwiftness: 17116, barkskin: 22812, removeCurse: 2782,
    clearcasting: 16870, treeOfLife: 33891,
  },
```

- [ ] **Step 5: The format**

In `rotation.ts`:
- **Types.**

```ts
/**
 * Whom an entry casts at (S3c1): the aim (bots.ts's target, an enemy; absent in the file), the healer's pick (healTarget.ts healTarget),
 * the run's main tank, the caster, the member to cure (healTarget.ts cureTarget, with the rotation's cureType).
 */
export type EntryTarget = "aim" | "heal" | "mainTank" | "self" | "cure";
export const ENTRY_TARGETS: readonly Exclude<EntryTarget, "aim">[] = ["heal", "mainTank", "self", "cure"];
export const HEAL_PROFILES: readonly HealProfile[] = ["raid", "tank"];
```

  (`HealProfile` from `./healTarget.ts`, a type import.)
- `Cond` gains `| { hot: string; up: boolean } | { hot: string; remainsBelow: number } | { hot: string; stacksBelow: number }
  | { membersBelow: number; count: number }`.
- **The count.** `Check` gains `count?: number`. `CondKind` gains `"membersBelow"`; SHAPES gains
  `["membersBelow", { arg: "membersBelow", type: "percent", count: true }]`, `Shape` gains `count?: true`: the shape's key set includes
  `count`, and `check` validates it as a whole number of 1 or more (problem code `stacks`) and returns `{ kind, spell: 0, arg, count }`.
  The shape error's list gains `membersBelow with count`.
- `Entry` gains `target?: Exclude<EntryTarget, "aim">; profile?: HealProfile`; `ENTRY_KEYS` gains `"target", "profile"`.
- `CondKind` gains `"hotUp" | "hotRemainsBelow" | "hotStacksBelow"`. `Shape.name` gains `"hot"`. `SHAPES` gains:

```ts
  ["hotUp", { name: "hot", arg: "up", type: "boolean" }],
  ["hotRemainsBelow", { name: "hot", arg: "remainsBelow", type: "seconds" }],
  ["hotStacksBelow", { name: "hot", arg: "stacksBelow", type: "stacks" }],
```

- The shape error's list gains `hot up / remainsBelow / stacksBelow`.
- `RotationProblemCode` gains `"target" | "profile"`.
- `ResolvedEntry` gains `target: EntryTarget; profile: HealProfile | null`. `ResolvedRotation` gains
  `spellsByTarget: Record<EntryTarget, number[]>` (each target's cast spells in entry order, unique), `profiled: boolean` and
  `cureType: number | null` (the `cure` entries' one dispel type: each such spell's effects must hold exactly one SPELL_EFFECT_DISPEL,
  and all the same MiscValue, else `err("target", …)` naming the entry; null without a `cure` entry).
- In `loadRotation`'s entry map, before the return:

```ts
    if (e.target !== undefined && !ENTRY_TARGETS.includes(e.target as never)) throw err("target", `${where}: "target" is heal, mainTank or self (absent: the aim)`, at);
    if (e.profile !== undefined && !HEAL_PROFILES.includes(e.profile as never)) throw err("profile", `${where}: "profile" is raid or tank (absent: both)`, at);
```

  and return `target: (e.target as EntryTarget | undefined) ?? "aim", profile: (e.profile as HealProfile | undefined) ?? null`.
- After the castable check:

```ts
  const spellsByTarget: Record<EntryTarget, number[]> = { aim: [], heal: [], mainTank: [], self: [], cure: [] };
  for (const e of entries) if (!spellsByTarget[e.target].includes(e.spell)) spellsByTarget[e.target].push(e.spell);
  return { spec, entries, spells, spellsByTarget, profiled: entries.some((e) => e.profile !== null), cureType: cureTypeOf(entries) };
```

  with, inside `loadRotation` (it needs `err`):

```ts
  // The `cure` entries' dispel type: each spell's one SPELL_EFFECT_DISPEL's MiscValue (Remove Curse 2782: DISPEL_CURSE), all the same.
  const cureTypeOf = (list: readonly ResolvedEntry[]): number | null => {
    let type: number | null = null;
    list.forEach((e, n) => {
      if (e.target !== "cure") return;
      const dispels = spellInfo(e.spell).effects.filter((x) => x.effect === EFFECT.DISPEL);
      if (dispels.length !== 1) throw err("target", `entry "${e.id}": a cure entry's spell needs one dispel effect`, { entry: n });
      if (type !== null && dispels[0]!.misc !== type) throw err("target", `entry "${e.id}": cure entries of two dispel types are not built`, { entry: n });
      type = dispels[0]!.misc;
    });
    return type;
  };
```

  (Check the effect record's field names in `spells/data.ts` and `dispel.ts effectDispel`, which reads the same MiscValue.)

- **decide:**

```ts
/** The view of an entry's target (casters.ts builds each one lazily). */
export type ViewOf = (target: EntryTarget) => CasterView;

/**
 * The rotation's choice (pure): the first entry of the bot's profile (others are passed over without a trace), not off, whose conditions
 * all hold over the view of its own target and whose spell that view says may be cast now. `view`: one view for every entry (today's
 * callers), or a view per target. `profile`: the bot's healing profile (healTarget.ts healProfileOf); a rotation with profiles needs one.
 */
export function decide(view: CasterView | ViewOf, rotation: ResolvedRotation, profile?: HealProfile): Decision {
  if (rotation.profiled && profile === undefined) throw new Error(`decide: the rotation "${rotation.spec}" has healing profiles and no profile was given`);
  const viewOf: ViewOf = typeof view === "function" ? view : () => view;
  const above: TraceItem[] = [];
  for (const entry of rotation.entries) {
    if (entry.profile !== null && entry.profile !== profile) continue;
    if (entry.off) { above.push({ entry: entry.id, off: true }); continue; }
    const v = viewOf(entry.target);
    // … the body as today, over `v` in place of `view`
    return { entry: entry.id, intent: { spell: entry.spell, target: v.target ?? v.unit }, above };
  }
  return { entry: null, intent: null, above };
}
```

- **evaluate:** the HoT kinds read the target's auras from this caster and those on their way, as the debuff kinds do:

```ts
    // The caster's own HoT on the entry's target (S3c1): CastAuraSpellAction::isUseful's own aura (PB GenericSpellActions.cpp l.276–283).
    case "hotUp": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.up === c.arg, value: h.up }; }
    case "hotRemainsBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.remains !== null && h.remains < n * 1000, value: seconds(h.remains) }; }
    case "hotStacksBelow": { const h = heldOf([view.debuffs, view.pending], c.spell); return { holds: h.stacks < n, value: h.stacks }; }
    // At least `count` pool members at or below n % (PB AoeHealValue, AoeHealValues.cpp l.38–40; AoeHealTrigger, HealthTriggers.cpp l.23).
    case "membersBelow": { const hurt = (view.poolHp ?? []).filter((h) => h <= n).length; return { holds: hurt >= c.count!, value: hurt }; }
```

  Update `view.ts`: the doc of `debuffs` and `pending` ("the target's auras from this caster: debuffs on an enemy, HoTs on a friend"),
  and a new optional field `poolHp?: readonly number[]` ("the health percents of the caster's heal pool within 100 yd, healTarget.ts
  poolHealth; casters.ts fills it for a rotation that reads it; absent: none").
- Update the file's head comment: the entry's target and profile (S3c1), and that conditions read the entry's own target.

- [ ] **Step 6: Run the tests**

Run Step 3's command, then `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`. `tsc` names every reader of `ResolvedEntry`
and `ResolvedRotation` built by hand in tests: add the new fields there. Expected: PASS, identical.

- [ ] **Step 7: Stage**

`git add src/engine/rotation.ts src/engine/spells/view.ts src/engine/character/specs.ts tests/engine-rotation-load.test.ts tests/engine-rotation-decide.test.ts`
and any test file `tsc` made you touch.

---

### Task 4: decideFor per entry target; the runner healer in bots.ts; no threat hold on a friend

**Files:**
- Modify: `src/engine/casters.ts`
- Modify: `src/engine/bots.ts` (the runner healer before the healer model, about l.462)
- Test: `tests/engine-casters-heal.test.ts` (create)

- [ ] **Step 1: Read** casters.ts in full; bots.ts l.360–475 (the hold, the charmed branch, the healer model at l.464–472); threatHold.ts
  `overThreat` (its "victim" branch reads the target's victim, which a friend's is not a tank's in general).

- [ ] **Step 2: Write the failing test**

```ts
// S3c1 Task 4: a runner healer decides per entry target (casters.ts decideFor), never holds a heal for threat, and bots.ts aims him at
// healing in place of the healer model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { aimOf, casterDecider, setAim } from "../src/engine/casters.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { addAura, addThreat } from "../src/engine/combat.ts";
import { boss } from "../src/engine/director.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const SOURCE = { site: "Wowhead", title: "test", url: "https://example.org", read: "2026-11-30" };
const healer = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [
  { id: "rejuv", cast: "rejuvenation", target: "heal", when: [{ hot: "rejuvenation", up: false }] },
  { id: "nourish", cast: "nourish", target: "heal" },
] });
const rotations = { ...ROTATIONS, "druid:healer": healer };
const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;

function scene() {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: book(), rotations });
  const by = (name: string) => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, by, khaonan: by("Khaonan") };
}

test("Khaonan is enabled with the druid's rotation; Stalorent stays on the model", () => {
  const { khaonan, by } = scene();
  assert.ok(khaonan.ai.rotation);
  assert.equal(by("Stalorent").ai.rotation, undefined);
});

test("a heal entry casts at the chooser's pick", () => {
  const { world, khaonan, by } = scene();
  for (const u of inWorld(world)) if (u.kind === "player") u.hp = u.maxHp;
  const stellena = by("Stellena");
  stellena.pos = { ...khaonan.pos };
  stellena.hp = Math.round(stellena.maxHp / 2);
  setAim(khaonan, { heal: true });
  assert.deepEqual(casterDecider(world, khaonan, world.time), { spell: 48441, target: stellena.id });
});

test("a cure entry casts at the member to cure (Deathwhisper's Curse of Torpor 71237 on Stellena)", () => {
  const curer = loadRotation({ spec: "druid:healer", source: SOURCE, entries: [{ id: "decurse", cast: "removeCurse", target: "cure" }, { id: "nourish", cast: "nourish", target: "heal" }] });
  const dw = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: dw, rotations: { ...ROTATIONS, "druid:healer": curer } });
  const khaonan = inWorld(world).find((u) => u.name === "Khaonan")!, stellena = inWorld(world).find((u) => u.name === "Stellena")!;
  stellena.pos = { ...khaonan.pos };
  addAura(world, stellena, 71237, 15000, boss(world)!);
  setAim(khaonan, { heal: true });
  assert.deepEqual(casterDecider(world, khaonan, world.time), { spell: 2782, target: stellena.id });
});

test("the threat hold never holds a heal (the healer's threat on the boss above every tank's)", () => {
  const { world, khaonan, by } = scene();
  const b = boss(world)!;
  b.target = by("Valdris").id;
  addThreat(b, khaonan, 1e9, { ignoreModifiers: true });
  const stellena = by("Stellena");
  stellena.pos = { ...khaonan.pos };
  stellena.hp = Math.round(stellena.maxHp / 2);
  setAim(khaonan, { heal: true });
  assert.equal(casterDecider(world, khaonan, world.time)?.target, stellena.id);
  const last = eventsOf(world.events, "decision").at(-1)!;
  assert.equal(last.hold, undefined);
});

test("in the fight bots.ts aims him at healing: his heals are the runner's, none the model's (spell 0)", () => {
  const { world, systems, khaonan } = scene();
  let aimed = false;
  // A Bone Spike's impale holds him ("incapacitated") for a while: the heal aim must show at some step, not at a given one.
  for (let t = 0; t < 40000; t += 1000) { run(world, 1000, systems); aimed ||= "heal" in aimOf(khaonan); }
  assert.ok(aimed, "the aim { heal: true } in the fight");
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === khaonan.id);
  assert.ok(heals.length > 0, "Khaonan heals");
  assert.ok(heals.every((e) => e.spell !== 0), "no model heal from Khaonan");
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-casters-heal.test.ts`
Expected: FAIL (no `{ heal: true }` aim; Khaonan heals with the model).

- [ ] **Step 4: casters.ts**

- `Aim` becomes `{ target: number } | { hold: Hold } | { heal: true }`, with the doc: "`heal`: a healer that fights; its entries name their
  own targets (rotation.ts EntryTarget), and an entry at the aim has none".
- `decideFor`:

```ts
function decideFor(world: World, unit: Unit, at: number, duringGcd: boolean): ReturnType<Decider> {
  const rotation = unit.ai.rotation as ResolvedRotation | undefined;
  if (!rotation) return null;
  const aim = aimOf(unit);
  const aimed = "target" in aim ? world.units[aim.target] : undefined;
  // The playbook's threat hold (threatHold.ts) reads the aim's target only, an enemy: it holds every spell at it, its area share the
  // rotation's area spells (cast.ts isAreaSpell), which decide() passes over as mod-playerbots' ThreatMultiplier weighs an AoE action 0
  // (PB Ai/Base/Strategy/ThreatStrategy.cpp l.25–30). A heal at a friend is never held (S3c1): ThreatMultiplier weighs the bot's threat on
  // its current target, an enemy (l.12–37), and a healer's aim names none.
  const hold: Hold | undefined = "hold" in aim ? aim.hold : aimed && overThreat(world, unit, aimed, false) ? "threat" : undefined;
  if (hold) { if (!duringGcd) note(world, unit, at, { entry: null, intent: null, above: [] }, hold); return null; }
  const held = duringGcd ? gcdHeld(unit, rotation.spells, at) : null;
  if (held && !rotation.entries.some((e) => !e.off && !held.has(e.spell))) return null;
  const targetOf = (kind: EntryTarget): number | null =>
    kind === "aim" ? aimed?.id ?? null
      : kind === "self" ? unit.id
        : kind === "mainTank" ? world.run?.mainTank ?? null
          : kind === "cure" ? cureTarget(world, unit, rotation.cureType!)?.id ?? null
            : healTarget(world, unit)?.id ?? null;
  const areas = areaSpells(rotation.spells);
  // The pool's health for the count condition, once per decision and only for a rotation that reads it.
  const poolHp = rotation.entries.some((e) => e.when.some((c) => c.kind === "membersBelow")) ? poolHealth(world, unit) : undefined;
  const views = new Map<EntryTarget, CasterView>();
  // One view per entry target, built when an entry first reads it (a view changes nothing in the world, view.ts).
  const viewOf: ViewOf = (kind) => {
    let view = views.get(kind);
    if (view) return view;
    const spells = rotation.spellsByTarget[kind];
    view = casterView(world, unit, targetOf(kind), at, held ? spells.filter((s) => !held.has(s)) : spells);
    if (held) for (const spell of spells) if (held.has(spell)) view.castable[spell] = (casterState(unit)!.cooldowns[spell] ?? 0) > at ? "cooldown" : "gcd";
    if (kind === "aim" && aimed && areas.length && overThreat(world, unit, aimed, true)) view.threatHeld = areas;
    if (poolHp) view.poolHp = poolHp;
    views.set(kind, view);
    return view;
  };
  const decision = decide(viewOf, rotation, rotation.profiled ? healProfileOf(poolOfUnit(world, unit)) : undefined);
  if (!duringGcd || decision.intent) note(world, unit, at, decision);
  return decision.intent;
}
```

  (imports: `type CasterView` from `./spells/view.ts`, `type EntryTarget, type ViewOf` from `./rotation.ts`, `cureTarget, healProfileOf,
  healTarget, poolHealth, poolOfUnit` from `./healTarget.ts`.) The DK and the mage: every entry reads `aim`, whose view holds the same spells as `rotation.spells`
  and the same `threatHeld`, so their decisions are unchanged (golden proves it).
- Update the head comment: S3's Khaonan (druid:healer), a healer's entries at its pick, the main tank or itself.

- [ ] **Step 5: bots.ts**

Before `const model = MODELS[bot.role];` (after `if (!fighting) { … continue; }`):

```ts
    // A healer of the spell runner (S3c1) heals through its rotation (casters.ts casterDecider): each entry names its target, the
    // chooser's pick inside the slot's pool among them (healTarget.ts). It faces the pick, as the healer model faces whom it heals. The
    // playbook moves it: PB's "reach party member to heal" (RestoDruidStrategy.cpp l.22–24) is not followed (AGENTS.md: only the plan moves a bot).
    if (spells && bot.role === "healer") {
      const pick = healTarget(world, bot);
      if (pick && pick !== bot) faceTo(bot, pick);
      setAim(bot, { heal: true });
      continue;
    }
```

The charmed branch keeps its model heal at the boss for a runner healer, as a charmed runner tank keeps the model's swing (S2c1's open
point "a charmed player's swing"): name it in Task 12's open points.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-casters-heal.test.ts tests/engine-casters.test.ts tests/engine-casters-bosses.test.ts tests/engine-threat-hold.test.ts`,
then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`. Expected: PASS, identical (ROTATIONS has no druid rotation).

A throw from the runner while Khaonan heals for 40 s (a path the druid's spells reach in a fight and not in the lab) is fixed at its
source, in the file that owns it, with its line; name it in the report.

- [ ] **Step 7: Stage**

`git add src/engine/casters.ts src/engine/bots.ts tests/engine-casters-heal.test.ts`

---

### Task 5: The editor: the heal pool

A healer slot's order view shows the pool as checkboxes (main tank, tanks, whole raid, groups 1–5), the profile it implies and a hint. An
absent field shows "whole raid" checked, with "(not set)". A change writes the field; a pool of exactly `["raid"]` removes it (absent means
the same); the last box cannot be unchecked.

**Files:**
- Modify: `src/tactics/editing.ts`, `src/tactics/Inspector.ts`, `src/tactics/labels.ts`, `docs/BROWSER-TEXT.md`
- Test: extend `tests/tactics-editing.test.ts`, `tests/tactics-labels.test.ts`

- [ ] **Step 1: Read** Inspector.ts l.141–245 (`#renderOrder`) and l.247–300 (`#renderRule`'s slot checkboxes, `#renderThreat`), editing.ts
  l.116–142, labels.ts's `threat` block (both locales), BROWSER-TEXT.md's threat row.

- [ ] **Step 2: Write the failing tests**

In `tests/tactics-editing.test.ts`:

```ts
import { healPoolChoice, setHealPoolMember } from "../src/tactics/editing.ts";

test("the heal pool in the editor: absent shows the whole raid; ['raid'] is written as absent; the last member stays", () => {
  const slot: Slot = { id: "healers", who: { role: "healer" } };
  assert.deepEqual(healPoolChoice(slot), { members: ["raid"], absent: true, profile: "raid" });
  assert.equal(setHealPoolMember(slot, "mainTank", true), true);
  assert.deepEqual(slot.healPool, ["mainTank", "raid"]);
  assert.equal(setHealPoolMember(slot, "raid", false), true);
  assert.deepEqual(healPoolChoice(slot), { members: ["mainTank"], absent: false, profile: "tank" });
  assert.equal(setHealPoolMember(slot, "mainTank", false), false, "the last member stays");
  assert.deepEqual(slot.healPool, ["mainTank"]);
  setHealPoolMember(slot, "raid", true);
  setHealPoolMember(slot, "mainTank", false);
  assert.equal(slot.healPool, undefined, "['raid'] is the absent field");
});

test("the pool keeps HEAL_POOL_MEMBERS' order", () => {
  const slot: Slot = { id: "healers", who: { role: "healer" }, healPool: ["group:3"] };
  setHealPoolMember(slot, "tanks", true);
  assert.deepEqual(slot.healPool, ["tanks", "group:3"]);
});
```

In `tests/tactics-labels.test.ts`, the existing both-locales check covers the new keys once they exist in `enGB`; add an explicit check that
`healPool.members` has a word for each of `HEAL_POOL_MEMBERS` (group words through `{n}`) in both locales.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/tactics-editing.test.ts tests/tactics-labels.test.ts`
Expected: FAIL (no `healPoolChoice`).

- [ ] **Step 4: editing.ts**

```ts
/** The heal pool as the editor shows it: its members (absent: the whole raid), whether the field is absent, and the profile it implies. */
export function healPoolChoice(slot: Slot): { members: HealPoolMember[]; absent: boolean; profile: HealProfile } {
  const members = [...healPoolOf(slot)];
  return { members, absent: slot.healPool === undefined, profile: healProfileOf(members) };
}

/**
 * Checks or unchecks one member; false when it would leave the pool empty (nothing changes). The pool keeps HEAL_POOL_MEMBERS' order;
 * exactly the whole raid is written as the absent field (the same rule).
 */
export function setHealPoolMember(slot: Slot, member: HealPoolMember, on: boolean): boolean {
  const now = healPoolOf(slot);
  const next = HEAL_POOL_MEMBERS.filter((m) => (m === member ? on : now.includes(m)));
  if (next.length === 0) return false;
  if (next.length === 1 && next[0] === "raid") delete slot.healPool;
  else slot.healPool = next;
  return true;
}
```

- [ ] **Step 5: labels.ts** (both locales; our own words, no client source; the German ones are the planner's)

| Key | enGB | deDE |
| --- | --- | --- |
| `healPool.field` | Heals | Heilt |
| `healPool.notSet` | (not set: the whole raid) | (nicht gesetzt: der ganze Schlachtzug) |
| `healPool.members.mainTank` | the main tank | den Haupttank |
| `healPool.members.tanks` | the tanks | die Tanks |
| `healPool.members.raid` | the whole raid | den ganzen Schlachtzug |
| `healPool.members.group` | group {n} | Gruppe {n} |
| `healPool.profile` | Profile of the rotation: {profile} | Profil der Rotation: {profile} |
| `healPool.lastStays` | At least one must stay. | Mindestens eines muss bleiben. |
| `healPool.hint` | Whom a healer bot of this group heals, in every stage: the members of these sets, the one with the lowest health first, nearer ones before farther ones (mod-playerbots' choice). Only tanks: the rotation's tank healing; otherwise its raid healing. Not set: the whole raid. | Wen ein Heiler-Bot dieser Gruppe heilt, in jeder Phase: die Mitglieder dieser Mengen, das mit dem wenigsten Leben zuerst, nähere vor ferneren (die Wahl von mod-playerbots). Nur Tanks: die Tankheilung der Rotation; sonst ihre Schlachtzugsheilung. Nicht gesetzt: der ganze Schlachtzug. |

The profile's names are the rotation's (`rotation.profiles.raid` / `.tank`, Task 6).

- [ ] **Step 6: Inspector.ts**

In `#renderOrder`, after the `head` line and before the stage's fields, for a slot whose `who.role` is `"healer"`:

```ts
    const slot = e.book.slots.find((s) => s.id === e.slot);
    if (slot?.who.role === "healer") this.#renderHealPool(box, slot);
```

and the method (imports: `type Slot` from `../engine/playbook.ts`, `HEAL_POOL_MEMBERS` from `../engine/healTarget.ts`,
`healPoolChoice, setHealPoolMember` from `./editing.ts`):

```ts
  /** A healer slot's pool (the playbook's healPool, healTarget.ts): a checkbox per member set, the profile it implies, the hint. */
  #renderHealPool(box: HTMLElement, slot: Slot): void {
    const e = this.#editor, w = e.l.healPool;
    const choice = healPoolChoice(slot);
    const list = document.createElement("div"); list.className = "checks-list";
    const refused = document.createElement("div"); refused.className = "missing"; refused.hidden = true; refused.textContent = w.lastStays;
    for (const member of HEAL_POOL_MEMBERS) {
      const label = document.createElement("label");
      const check = document.createElement("input"); check.type = "checkbox"; check.checked = choice.members.includes(member);
      check.addEventListener("change", () => {
        let ok = true;
        e.edit(() => { ok = setHealPoolMember(slot, member, check.checked); });
        if (!ok) { check.checked = true; refused.hidden = false; }
      });
      const words = member.startsWith("group:") ? w.members.group.replace("{n}", member.slice(6)) : w.members[member as "mainTank" | "tanks" | "raid"];
      label.append(check, ` ${words}`);
      list.append(label);
    }
    const field = this.#field(box, choice.absent ? `${w.field} ${w.notSet}` : w.field, list);
    field.append(refused);
    const profile = document.createElement("div"); profile.className = "hint";
    profile.textContent = w.profile.replace("{profile}", e.l.rotation.profiles[choice.profile]);
    box.append(profile);
    const hint = document.createElement("div"); hint.className = "hint"; hint.textContent = w.hint;
    box.append(hint);
  }
```

Check that `e.edit` with a refused change records no undo step (it runs `apply` and re-simulates): if it does, call `setHealPoolMember` on a
copy first and only `e.edit` when it returns true. Pick whichever matches `Editor.edit`'s contract and say which in the report.

- [ ] **Step 7: BROWSER-TEXT.md**

Add a row for `src/tactics/labels.ts` (the heal pool, the playbook's `healPool`) listing every word of Step 5 in both languages, with
"The editor's own words for src/engine/healTarget.ts; no client source."

- [ ] **Step 8: Run the tests**

Run: `node --test tests/tactics-editing.test.ts tests/tactics-labels.test.ts`, then `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts`. Expected: PASS, identical. The browser check is Task 12's.

- [ ] **Step 9: Stage**

`git add src/tactics/editing.ts src/tactics/Inspector.ts src/tactics/labels.ts docs/BROWSER-TEXT.md tests/tactics-editing.test.ts tests/tactics-labels.test.ts`

---

### Task 6: The editor: an entry's target and profile, the HoT condition

**Files:**
- Modify: `src/tactics/rotationEdit.ts`, `src/tactics/rotationWords.ts`, `src/tactics/RotationTab.ts`, `src/tactics/labels.ts`,
  `docs/BROWSER-TEXT.md`
- Test: extend `tests/tactics-rotation-edit.test.ts`, `tests/tactics-rotation-words.test.ts`, `tests/tactics-labels.test.ts`

- [ ] **Step 1: Read** rotationEdit.ts, rotationWords.ts and RotationTab.ts in full; the S2c1 Task 9 additions there (`health`,
  `runicPower`) are the pattern.

- [ ] **Step 2: Write the failing tests**

In `tests/tactics-rotation-edit.test.ts`:

```ts
test("the HoT kind maps to and from { hot, up | remainsBelow | stacksBelow }; stacksBelow starts at 3 (Lifebloom's)", () => {
  assert.deepEqual(formOf({ hot: "lifebloom", stacksBelow: 3 }), { kind: "hot", subject: "lifebloom", compare: "stacksBelow", value: 3 });
  assert.deepEqual(condOf({ kind: "hot", subject: "rejuvenation", compare: "down", value: null }), { hot: "rejuvenation", up: false });
  const spells = specSpells("druid:healer");
  assert.deepEqual(withForm(formOf({ hot: "lifebloom", up: true }), { compare: "stacksBelow" }, spells).value, 3);
  assert.deepEqual(checkOf({ hot: "regrowth", remainsBelow: 2 }, ROTATION_SPELLS["druid:healer"]!), { kind: "hotRemainsBelow", spell: 48443, arg: 2 });
});

test("the members kind maps to and from { membersBelow, count }; it starts at 85 % and 3 (the raid profile's Wild Growth)", () => {
  assert.deepEqual(formOf({ membersBelow: 85, count: 3 }), { kind: "members", subject: null, compare: "below", value: 85, count: 3 });
  assert.deepEqual(condOf({ kind: "members", subject: null, compare: "below", value: 70, count: 2 }), { membersBelow: 70, count: 2 });
  const spells = specSpells("druid:healer");
  assert.deepEqual(withForm(formOf({ manaBelow: 35 }), { kind: "members" }, spells), { kind: "members", subject: null, compare: "below", value: 85, count: 3 });
  assert.deepEqual(checkOf({ membersBelow: 85, count: 3 }, ROTATION_SPELLS["druid:healer"]!), { kind: "membersBelow", spell: 0, arg: 85, count: 3 });
});

test("an entry's target and profile: set, and removed for the aim and for both", () => {
  const r: Rotation = { spec: "druid:healer", source: SOURCE, entries: [{ id: "a", cast: "rejuvenation" }] };
  const t = setTarget(r, 0, "heal");
  assert.equal(t.entries[0]!.target, "heal");
  assert.equal(setTarget(t, 0, "aim").entries[0]!.target, undefined);
  const p = setProfile(r, 0, "tank");
  assert.equal(p.entries[0]!.profile, "tank");
  assert.equal(setProfile(p, 0, null).entries[0]!.profile, undefined);
  assert.equal(r.entries[0]!.target, undefined, "the input is not changed");
});
```

In `tests/tactics-rotation-words.test.ts`: the four HoT conditions and the members condition in words in both locales (`condText`),
`valueText` of `hotStacksBelow` and `membersBelow` as whole numbers, `targetText` for each EntryTarget (five), and `problemText` for the
`target` and `profile` codes.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/tactics-rotation-edit.test.ts tests/tactics-rotation-words.test.ts tests/tactics-labels.test.ts`
Expected: FAIL.

- [ ] **Step 4: rotationEdit.ts**
  - `FormKind` gains `"hot"`; `Compare` gains `"stacksBelow"`; `FORM.hot = { subject: "aura", compares: ["up", "down", "remainsBelow", "stacksBelow"] }`.
  - `takesNumber` includes `stacksBelow`; `defaultValue`: `stacksBelow` → 3 (Lifebloom's three stacks, the guide's).
  - `formOf`: `if ("hot" in o) return { kind: "hot", subject: o.hot as string, ...compare() };` with `compare()` gaining
    `"stacksBelow" in o ? { compare: "stacksBelow", value: o.stacksBelow as number | null }`.
  - `condOf`: `case "hot": return f.compare === "remainsBelow" ? { hot: s, remainsBelow: n } : f.compare === "stacksBelow" ? { hot: s, stacksBelow: n } : { hot: s, up: f.compare === "up" };`
  - `checkOf`: `case "hot": return f.compare === "remainsBelow" ? { kind: "hotRemainsBelow", spell, arg: n } : f.compare === "stacksBelow" ? { kind: "hotStacksBelow", spell, arg: n } : { kind: "hotUp", spell, arg: f.compare === "up" };`
  - **The members kind** (two numbers): `CondForm` gains `count?: number | null` (the other kinds leave it out). `FormKind` gains
    `"members"`, `FORM.members = { subject: null, compares: ["below"] }`; `defaultValue("members", "below")` → 85 and a new count default 3
    (the raid profile's Wild Growth, ours); `withForm` sets `count` to 3 when the kind becomes `members` and keeps a patched `count`;
    `formOf`: `if ("membersBelow" in o) return { kind: "members", subject: null, compare: "below", value: o.membersBelow as number | null, count: o.count as number | null };`;
    `condOf`: `case "members": return { membersBelow: n, count: f.count ?? Number.NaN };`;
    `checkOf`: `case "members": return { kind: "membersBelow", spell: 0, arg: n, count: f.count ?? Number.NaN };`.
    In RotationTab's condition row, a `members` form shows a second number input (step 1) for `count` after the percent.
  - The operations:

```ts
/** The entry's target (rotation.ts EntryTarget); the aim is the absent field. */
export function setTarget(r: Rotation, i: number, target: EntryTarget): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (target === "aim") delete entry.target; else entry.target = target;
  return next;
}
/** The entry's healing profile; null (both) is the absent field. */
export function setProfile(r: Rotation, i: number, profile: HealProfile | null): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (profile === null) delete entry.profile; else entry.profile = profile;
  return next;
}
```

- [ ] **Step 5: rotationWords.ts**
  - `condText`: `hotUp` → `c.arg ? w.hotUp : w.hotDown`, `hotRemainsBelow` → `w.hotRemainsBelow`, `hotStacksBelow` → `w.hotStacksBelow`,
    `membersBelow` → `w.membersBelow` filled with `{n}` and `{count}`.
  - `valueText`: `hotStacksBelow` and `membersBelow` as `buffStacksAtLeast` (a whole number: stacks, members).
  - `export const targetText = (l: Labels, target: EntryTarget): string => l.rotation.targets[target];`

- [ ] **Step 6: labels.ts** (both locales; our words)

| Key | enGB | deDE |
| --- | --- | --- |
| `rotation.kinds.hot` | My HoT on the target | Meine Heilung über Zeit auf dem Ziel |
| `rotation.conds.hotUp` | my {spell} is on the target (or on its way) | {spell} von mir ist auf dem Ziel (oder unterwegs) |
| `rotation.conds.hotDown` | my {spell} is not on the target (and none on its way) | {spell} von mir ist nicht auf dem Ziel (und keiner unterwegs) |
| `rotation.conds.hotRemainsBelow` | my {spell} on the target is missing or ends within {n} s | {spell} von mir auf dem Ziel fehlt oder endet in unter {n} s |
| `rotation.conds.hotStacksBelow` | my {spell} on the target has fewer than {n} stacks | {spell} von mir auf dem Ziel hat weniger als {n} Stapel |
| `rotation.compares.stacksBelow` | fewer stacks than | weniger Stapel als |
| `rotation.kinds.members` | Members of my pool | Mitglieder meines Pools |
| `rotation.conds.membersBelow` | at least {count} members of my pool are at or below {n} % | mindestens {count} Mitglieder meines Pools sind bei höchstens {n} % |
| `rotation.countField` | how many, at least | wie viele, mindestens |
| `rotation.targets.aim` | my target | mein Ziel |
| `rotation.targets.heal` | the member to heal | das zu heilende Mitglied |
| `rotation.targets.mainTank` | the main tank | der Haupttank |
| `rotation.targets.self` | myself | ich selbst |
| `rotation.targets.cure` | a member to cure | ein zu reinigendes Mitglied |
| `rotation.at` | at {target} | auf {target} |
| `rotation.profiles.both` | both profiles | beide Profile |
| `rotation.profiles.raid` | raid healing | Schlachtzugsheilung |
| `rotation.profiles.tank` | tank healing | Tankheilung |
| `rotation.problems.target` | not one of the targets (the member to heal, the main tank, myself, a member to cure with one kind of dispel) | keines der Ziele (das zu heilende Mitglied, der Haupttank, ich selbst, ein zu reinigendes Mitglied mit einer Art Reinigung) |
| `rotation.problems.profile` | not a healing profile (raid or tank) | kein Heilprofil (Schlachtzug oder Tank) |

`targets` is typed `satisfies Record<EntryTarget, string>`, `profiles` `satisfies Record<HealProfile | "both", string>`.

- [ ] **Step 7: RotationTab.ts**
  - `#entry`: the words line begins with `w.at` filled with `targetText(l, entry.target ?? "aim")`, then ` · ` and the conditions.
  - `#controls`: after the spell's select, a select of the five targets (`entry.target ?? "aim"` → `setTarget`), and for a healer spec
    (`spec.endsWith(":healer")`) a select of `both`, `raid`, `tank` (`entry.profile ?? "both"` → `setProfile(…, v === "both" ? null : v)`).
  - A `profile` badge in the head beside `off` when the entry has one.

- [ ] **Step 8: BROWSER-TEXT.md**

Extend the Rotation tab's row (the S1d lab row) with Step 6's words in both languages, marked (S3c1).

- [ ] **Step 9: Run the tests**

Run Step 3's command, then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`. Expected: PASS, identical.

- [ ] **Step 10: Stage**

`git add src/tactics/rotationEdit.ts src/tactics/rotationWords.ts src/tactics/RotationTab.ts src/tactics/labels.ts docs/BROWSER-TEXT.md tests/tactics-rotation-edit.test.ts tests/tactics-rotation-words.test.ts tests/tactics-labels.test.ts`

---

### Task 7: The guide's rotation, both profiles

**The guide: Wowhead**, "Restoration Druid Healer Rotation, Cooldowns, and Abilities – WotLK Classic", by Frankensteak, updated
2022-11-21. The controller read it in the Browser pane on 30 Nov 2026. Its points, in our words:
- **Two profiles**, chosen by the fight's damage pattern: raid healing and tank healing.
- **Raid healing:**
  1. blanket Rejuvenation on the raid, tanks first;
  2. Wild Growth when several members are hurt, and held when none is: its smart targeting would land on pets or full members;
  3. on Clearcasting, Lifebloom for free mana, unless it would delay needed healing;
  4. Regrowth on spike damage where its HoT helps;
  5. Nourish for spot healing otherwise;
  6. Swiftmend when a target may die;
  7. in an emergency with Swiftmend down, Nature's Swiftness, then Healing Touch.
- **Tank healing:** Rejuvenation and Regrowth kept up on the tanks; Wild Growth often while the tanks are hurt; three stacks of Lifebloom
  rolled on one tank, only under heavy damage (it is expensive); Nourish for spikes; Swiftmend when the tank gets low; Nature's Swiftness
  with Healing Touch in an emergency.
- **Cooldowns:** Innervate when someone runs low on mana; Barkskin; Tranquility rarely (party only, a long channel, an 8 min cooldown);
  Healing Touch only with Nature's Swiftness.

**Icy Veins** is the second source, only where Wowhead is silent (the thresholds). It refused automated fetches in S2c1. Step 1 tries it in
the Browser pane; where it gives nothing, the thresholds are mod-playerbots' tiers (Task 2) and marked ours.

**Where the format follows the guide, and where it does not** (Fable's decisions of 30 Nov 2026; each in the file's notes):
- **Rule 1, "blanket Rejuvenation on the raid": a deviation.** The chooser names one hurt member; a full-health member is never the pick
  (MinValueCalculator(100)). The entry is named honestly: `rejuvenation-hurt`, Rejuvenation on the hurt, as PB's almost-full tier does it
  (RestoDruidStrategy.cpp l.73–79), together with the main tank's Rejuvenation. mod-playerbots' own blanket (BlanketHotTargetValue, PB
  `Ai/Class/Druid/Action/DruidActions.cpp` l.266–308) is an opt-in strategy ("blanketing", RestoDruidStrategy.cpp l.121–131) that AiFactory
  does not set: not in S3c1. The night report records the deviation, to follow after the mana buffs.
- **Wild Growth "when several are hurt"** (raid profile): the count condition (Task 3), at least 3 pool members at or below 85 %. PB's
  AoeHealTrigger counts 2 (TriggerContext.h l.274–286): our 3 is marked ours. The tank profile keeps "the pick below 85 %".
- **Lifebloom on Clearcasting** comes after Regrowth on the badly hurt (< 45 %) and before Rejuvenation and Nourish: the guide never spends it
  at the cost of needed healing, and PB gives it 13 (RestoDruidStrategy.cpp l.45–46), below the medium and low tiers (20 and more,
  l.49–70) and above almost full (10, l.73–79).
- **Regrowth on the main tank** (tank profile): kept up as the guide says, by its own entry at the main tank, besides the pick's.
- **Remove Curse** (the spec, [Owner], for Deathwhisper's Curse of Torpor): an entry at the member to cure (Task 2b), with no condition: it
  waits while nobody is cursed (refused for its target). Its place follows PB's 57 (GenericDruidStrategy.cpp l.83–92): above every heal but
  the instant Healing Touch of Nature's Swiftness (PB 55 under NS's 58; ours keeps the instant heal first, as it costs nothing once NS is up).

**Barkskin's trigger** (S3a2's handover note 4) is the rotation's entry, after PB: GenericDruidStrategy's "almost full health" →
"barkskin" (PB `Ai/Class/Druid/Strategy/GenericDruidStrategy.cpp` l.57–58), the bot's own health in [65, 85) (AlmostFullHealthTrigger,
HealthTriggers.h l.78–86). Our `healthBelow 85` has no lower bound: below 65 % he casts it too (ours, marked; Fable's decision 4).

**Innervate:** the guide's "someone low on mana" read as himself, after PB's "medium mana" → "innervate" (RestoDruidStrategy.cpp l.81–82;
Playerbots.MediumMana 40, PBC l.450): ours, marked. ConserveManaStrategy is not used (the spec).

**Files:**
- Create: `server/rotations/resto-druid.json`
- Test: `tests/engine-resto-rotation.test.ts` (create)

- [ ] **Step 1: Read**
  - Open the Wowhead guide in the Browser pane (`mcp__Claude_Browser__navigate`, then `get_page_text`) only to copy its exact URL and title
    from the page; the controller's reading above is the content, and its reading date is 2026-11-30. If the pane cannot open it, write
    the URL as `https://www.wowhead.com/wotlk/guide/classes/druid/restoration/healer-rotation-cooldowns-abilities-pve` and report it.
  - Open Icy Veins' WotLK Classic Restoration Druid rotation page in the pane. If it renders, note its thresholds for Swiftmend, Nature's
    Swiftness, Regrowth and Nourish and its reading date; where it names one, the entry follows it and the file's `source` lists both guides.
    If it does not render, say so in the report; the thresholds stay PB's tiers, marked ours.
  - PB RestoDruidStrategy.cpp l.15–86, GenericDruidStrategy.cpp l.52–58, DruidActions.cpp l.45–53.

- [ ] **Step 2: Write the failing test**

```ts
// S3c1 Task 7: the Restoration Druid's rotation (server/rotations/resto-druid.json, Wowhead's guide) over hand-built views, both profiles.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decide, loadRotation, type EntryTarget } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import type { CastRefusal } from "../src/engine/spells/castable.ts";

const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/resto-druid.json", "utf8")));
const HT = 48378, REJUV = 48441, REGROWTH = 48443, LB = 48451, SM = 18562, INNERVATE = 29166, NOURISH = 50464, WG = 53251, TRANQ = 48447, NS = 17116, BARK = 22812, RC = 2782, CC = 16870;
const MT = 1, PICK = 2, ME = 4, CURSED = 7;
const free = (): Record<number, CastRefusal | null> => Object.fromEntries(rotation.spells.map((s) => [s, null]));
function view(target: number | null, over: Partial<CasterView> = {}): CasterView {
  return { at: 0, unit: ME, target, targetHp: 100, hp: 100, buffs: [], debuffs: [], pending: [], cooldowns: {}, gcd: {}, mana: 30000, maxMana: 30000,
    moving: false, runes: null, runicPower: 0, maxRunicPower: 0, casting: null, missiles: [], queued: [], castable: free(), attacking: null, nextMelee: null, ...over };
}
type Over = { heal?: Partial<CasterView>; mt?: Partial<CasterView>; self?: Partial<CasterView>; cure?: Partial<CasterView>; all?: Partial<CasterView> };
/**
 * The views by target. The main tank holds my Rejuvenation and Regrowth unless `mt` says otherwise; nobody is cursed unless `cure` is
 * given (then member 7 is; without it Remove Curse is refused for its target); `all` goes into every view (my buffs, mana, refusals, the
 * pool's health).
 */
function views(o: Over = {}) {
  const mine = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  return (kind: EntryTarget): CasterView =>
    kind === "heal" ? view(PICK, { targetHp: 90, ...o.all, ...o.heal })
      : kind === "mainTank" ? view(MT, { debuffs: mine, ...o.all, ...o.mt })
        : kind === "cure" ? (o.cure ? view(CURSED, { ...o.all, ...o.cure }) : view(null, { ...o.all, castable: { ...(o.all?.castable ?? free()), [RC]: "target" } }))
          : view(ME, { targetHp: 100, ...o.all, ...o.self });
}
const refused = (ids: number[], why: CastRefusal = "cooldown") => ({ castable: { ...free(), ...Object.fromEntries(ids.map((id) => [id, why])) } });

test("the file loads: its source is Wowhead's guide (Frankensteak, 2022-11-21, read 2026-11-30); notes in both languages", () => {
  const raw = JSON.parse(readFileSync("server/rotations/resto-druid.json", "utf8"));
  const sources = Array.isArray(raw.source) ? raw.source : [raw.source];
  assert.equal(sources[0].author, "Frankensteak");
  assert.equal(sources[0].updated, "2022-11-21");
  assert.equal(sources[0].read, "2026-11-30");
  assert.ok(rotation.profiled);
  assert.equal(rotation.cureType, 2);
});

for (const profile of ["raid", "tank"] as const) {
  test(`${profile}: Nature's Swiftness up: Healing Touch at the pick, before a curse`, () => {
    assert.deepEqual(decide(views({ all: { buffs: [{ spell: NS, remains: null, stacks: 1 }] }, heal: { targetHp: 30 }, cure: {} }), rotation, profile).intent, { spell: HT, target: PICK });
  });
  test(`${profile}: a cursed member: Remove Curse at him, above Swiftmend (PB 57 over 34)`, () => {
    assert.deepEqual(decide(views({ heal: { targetHp: 40 }, cure: {} }), rotation, profile).intent, { spell: RC, target: CURSED });
  });
  test(`${profile}: the pick below 45 %: Swiftmend`, () => {
    assert.equal(decide(views({ heal: { targetHp: 40 } }), rotation, profile).intent?.spell, SM);
  });
  test(`${profile}: below 25 % with Swiftmend down: Nature's Swiftness`, () => {
    assert.equal(decide(views({ heal: { targetHp: 20 }, all: refused([SM]) }), rotation, profile).intent?.spell, NS);
  });
  test(`${profile}: my mana below 40 %: Innervate on me`, () => {
    assert.deepEqual(decide(views({ all: { mana: 10000 } }), rotation, profile).intent, { spell: INNERVATE, target: ME });
  });
  test(`${profile}: my health below 85 %: Barkskin`, () => {
    assert.equal(decide(views({ all: { hp: 80 } }), rotation, profile).intent?.spell, BARK);
  });
  test(`${profile}: the main tank without my Rejuvenation: Rejuvenation at him`, () => {
    assert.deepEqual(decide(views({ mt: { debuffs: [{ spell: REGROWTH, remains: 20000, stacks: 1 }] } }), rotation, profile).intent, { spell: REJUV, target: MT });
  });
  test(`${profile}: Tranquility is off`, () => {
    assert.ok(rotation.entries.find((e) => e.spell === TRANQ)!.off);
  });
}

test("raid: three pool members at or below 85 %: Wild Growth; one alone: not (Rejuvenation on the hurt instead); nobody hurt: nothing", () => {
  assert.equal(decide(views({ heal: { targetHp: 80 }, all: { poolHp: [80, 85, 70, 100] } }), rotation, "raid").intent?.spell, WG);
  assert.equal(decide(views({ heal: { targetHp: 80 }, all: { poolHp: [80, 100, 100] } }), rotation, "raid").intent?.spell, REJUV);
  const none = decide(views({ heal: { target: null, targetHp: null, ...refused([REJUV, REGROWTH, NOURISH, WG, SM, HT], "target") } }), rotation, "raid");
  assert.equal(none.intent, null);
});

test("raid: the pick below 45 % without my Regrowth comes before Lifebloom on Clearcasting (Swiftmend and Wild Growth down)", () => {
  const cc = { buffs: [{ spell: CC, remains: 10000, stacks: 1 }] };
  assert.equal(decide(views({ heal: { targetHp: 40 }, all: { ...cc, ...refused([SM, WG]) } }), rotation, "raid").intent?.spell, REGROWTH);
});

test("raid: Clearcasting: Lifebloom at the main tank, before Rejuvenation and Nourish", () => {
  assert.deepEqual(decide(views({ heal: { targetHp: 80 }, all: { buffs: [{ spell: CC, remains: 10000, stacks: 1 }] } }), rotation, "raid").intent, { spell: LB, target: MT });
});

test("raid: the pick at 90 % without my Rejuvenation: Rejuvenation; with it: nothing (Nourish only below 85 %)", () => {
  assert.equal(decide(views(), rotation, "raid").intent?.spell, REJUV);
  assert.equal(decide(views({ heal: { debuffs: [{ spell: REJUV, remains: 12000, stacks: 1 }] } }), rotation, "raid").intent, null);
});

test("tank: the main tank below 65 % with fewer than 3 Lifeblooms: Lifebloom at him; 3 stacks ending within 2 s: refreshed", () => {
  const mine = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  assert.deepEqual(decide(views({ mt: { targetHp: 60, debuffs: [...mine, { spell: LB, remains: 5000, stacks: 2 }] } }), rotation, "tank").intent, { spell: LB, target: MT });
  assert.deepEqual(decide(views({ mt: { targetHp: 90, debuffs: [...mine, { spell: LB, remains: 1500, stacks: 3 }] } }), rotation, "tank").intent, { spell: LB, target: MT });
});

test("tank: the main tank without my Regrowth: Regrowth at him", () => {
  assert.deepEqual(decide(views({ mt: { debuffs: [{ spell: REJUV, remains: 12000, stacks: 1 }] } }), rotation, "tank").intent, { spell: REGROWTH, target: MT });
});

test("tank: the pick without my Regrowth: Regrowth before Rejuvenation; the pick below 85 %: Wild Growth without a count", () => {
  assert.deepEqual(decide(views({ heal: { targetHp: 90 } }), rotation, "tank").intent, { spell: REGROWTH, target: PICK });
  const hots = [{ spell: REJUV, remains: 12000, stacks: 1 }, { spell: REGROWTH, remains: 20000, stacks: 1 }];
  assert.equal(decide(views({ heal: { targetHp: 80, debuffs: hots } }), rotation, "tank").intent?.spell, WG);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-resto-rotation.test.ts`
Expected: FAIL (no file).

- [ ] **Step 4: The file**

Create `server/rotations/resto-druid.json` (URL and title as Step 1 found them; a second source only if Icy Veins rendered):

```json
{
  "spec": "druid:healer",
  "source": {
    "site": "Wowhead",
    "title": "Restoration Druid Healer Rotation, Cooldowns, and Abilities – WotLK Classic",
    "url": "https://www.wowhead.com/wotlk/guide/classes/druid/restoration/healer-rotation-cooldowns-abilities-pve",
    "read": "2026-11-30",
    "author": "Frankensteak",
    "updated": "2022-11-21"
  },
  "notes": {
    "enGB": "The guide's two profiles: raid healing and tank healing. The healer slot's pool chooses the profile: only tanks is tank healing, anything else raid healing. \"The member to heal\" is mod-playerbots' choice inside the pool: the lowest health, nearer before farther. The thresholds are mod-playerbots' health tiers (25, 45, 65, 85 %), ours where the guide names none. Not as the guide: its blanket of Rejuvenation on the whole raid; here Rejuvenation goes on the main tank and on the hurt.",
    "deDE": "Die zwei Profile des Leitfadens: Schlachtzugsheilung und Tankheilung. Der Pool der Heilergruppe wählt das Profil: nur Tanks ist Tankheilung, alles andere Schlachtzugsheilung. \"Das zu heilende Mitglied\" ist die Wahl von mod-playerbots im Pool: das wenigste Leben, nähere vor ferneren. Die Schwellen sind die Lebensstufen von mod-playerbots (25, 45, 65, 85 %), unsere Wahl, wo der Leitfaden keine nennt. Anders als im Leitfaden: seine Decke aus Verjüngung auf dem ganzen Schlachtzug; hier geht Verjüngung auf den Haupttank und auf die Verletzten."
  },
  "entries": [
    { "id": "healing-touch-swiftness", "cast": "healingTouch", "target": "heal", "when": [{ "buff": "naturesSwiftness", "up": true }],
      "notes": { "enGB": "{spell:17116} up: an instant {spell:48378}. The guide: {spell:48378} only with {spell:17116}.", "deDE": "{spell:17116} aktiv: eine sofortige {spell:48378}. Der Leitfaden: {spell:48378} nur mit {spell:17116}." } },
    { "id": "remove-curse", "cast": "removeCurse", "target": "cure",
      "notes": { "enGB": "{spell:2782} on a cursed member of my pool (Deathwhisper's {spell:71237}), above the heals as mod-playerbots ranks it.", "deDE": "{spell:2782} auf einem verfluchten Mitglied meines Pools ({spell:71237} bei Todeswisper), über den Heilungen, wie mod-playerbots es reiht." } },
    { "id": "swiftmend", "cast": "swiftmend", "target": "heal", "when": [{ "targetHpBelow": 45 }],
      "notes": { "enGB": "The guide: {spell:18562} when a target may die. Below 45 % is ours (mod-playerbots' low tier).", "deDE": "Der Leitfaden: {spell:18562}, wenn ein Ziel sterben könnte. Unter 45 % ist unsere Wahl (die niedrige Stufe von mod-playerbots)." } },
    { "id": "natures-swiftness", "cast": "naturesSwiftness", "target": "heal", "when": [{ "targetHpBelow": 25 }],
      "notes": { "enGB": "The guide's emergency with {spell:18562} down: {spell:17116}, then {spell:48378}. Below 25 % is ours (mod-playerbots' critical tier). A spell on myself; the member to heal is whose health it reads.", "deDE": "Der Notfall des Leitfadens, wenn {spell:18562} nicht bereit ist: {spell:17116}, dann {spell:48378}. Unter 25 % ist unsere Wahl (die kritische Stufe von mod-playerbots). Ein Zauber auf mich; das zu heilende Mitglied ist, wessen Leben er liest." } },
    { "id": "innervate", "cast": "innervate", "target": "self", "when": [{ "manaBelow": 40 }],
      "notes": { "enGB": "The guide: {spell:29166} when someone runs low on mana. Ours: on myself below 40 %, mod-playerbots' \"medium mana\".", "deDE": "Der Leitfaden: {spell:29166}, wenn jemandem das Mana ausgeht. Unsere Wahl: auf mich unter 40 %, \"medium mana\" von mod-playerbots." } },
    { "id": "barkskin", "cast": "barkskin", "target": "self", "when": [{ "healthBelow": 85 }],
      "notes": { "enGB": "The guide lists {spell:22812} without a moment. Ours, after mod-playerbots (from 85 % of my health; it stops at 65 %, we do not).", "deDE": "Der Leitfaden nennt {spell:22812} ohne Zeitpunkt. Unsere Wahl nach mod-playerbots (ab 85 % meines Lebens; dort nur bis 65 %, bei uns nicht)." } },
    { "id": "rejuvenation-main-tank", "cast": "rejuvenation", "target": "mainTank", "when": [{ "hot": "rejuvenation", "up": false }],
      "notes": { "enGB": "The guide: {spell:48441} on the tanks first (raid healing), kept up on the tanks (tank healing).", "deDE": "Der Leitfaden: {spell:48441} zuerst auf den Tanks (Schlachtzugsheilung), auf den Tanks aufrecht (Tankheilung)." } },
    { "id": "wild-growth-raid", "cast": "wildGrowth", "target": "heal", "profile": "raid", "when": [{ "membersBelow": 85, "count": 3 }],
      "notes": { "enGB": "The guide: {spell:53251} when several are hurt, held when nobody is. At least 3 members of my pool at or below 85 % is ours (mod-playerbots counts 2); the spell itself takes the six lowest near the member to heal.", "deDE": "Der Leitfaden: {spell:53251}, wenn mehrere verletzt sind, zurückgehalten, wenn niemand es ist. Mindestens 3 Mitglieder meines Pools bei höchstens 85 % ist unsere Wahl (mod-playerbots zählt 2); der Zauber selbst nimmt die sechs niedrigsten nahe dem zu heilenden Mitglied." } },
    { "id": "regrowth-raid", "cast": "regrowth", "target": "heal", "profile": "raid", "when": [{ "targetHpBelow": 45 }, { "hot": "regrowth", "up": false }],
      "notes": { "enGB": "The guide: {spell:48443} on spike damage where its HoT helps. Below 45 % is ours (mod-playerbots' low tier).", "deDE": "Der Leitfaden: {spell:48443} bei Schadensspitzen, wo seine Heilung über Zeit hilft. Unter 45 % ist unsere Wahl (die niedrige Stufe von mod-playerbots)." } },
    { "id": "lifebloom-clearcasting", "cast": "lifebloom", "target": "mainTank", "profile": "raid", "when": [{ "buff": "clearcasting", "up": true }],
      "notes": { "enGB": "The guide: on {spell:16870}, {spell:48451} for free mana, never at the cost of needed healing: after Regrowth on the badly hurt, before Rejuvenation and Nourish (mod-playerbots' order). At the main tank: mod-playerbots'.", "deDE": "Der Leitfaden: bei {spell:16870} {spell:48451} für freies Mana, nie auf Kosten nötiger Heilung: nach Nachwachsen auf den schwer Verletzten, vor Verjüngung und Pflege (die Reihenfolge von mod-playerbots). Auf den Haupttank: wie mod-playerbots." } },
    { "id": "rejuvenation-hurt", "cast": "rejuvenation", "target": "heal", "profile": "raid", "when": [{ "hot": "rejuvenation", "up": false }],
      "notes": { "enGB": "{spell:48441} on the hurt (mod-playerbots' almost-full tier), not the guide's blanket on the whole raid.", "deDE": "{spell:48441} auf den Verletzten (die Stufe \"fast voll\" von mod-playerbots), nicht die Decke des Leitfadens auf dem ganzen Schlachtzug." } },
    { "id": "nourish-raid", "cast": "nourish", "target": "heal", "profile": "raid", "when": [{ "targetHpBelow": 85 }],
      "notes": { "enGB": "The guide: {spell:50464} for spot healing. Below 85 % is ours (mod-playerbots' almost-full tier).", "deDE": "Der Leitfaden: {spell:50464} für gezielte Heilung. Unter 85 % ist unsere Wahl (die Stufe \"fast voll\" von mod-playerbots)." } },
    { "id": "lifebloom-roll", "cast": "lifebloom", "target": "mainTank", "profile": "tank", "when": [{ "targetHpBelow": 65 }, { "hot": "lifebloom", "stacksBelow": 3 }],
      "notes": { "enGB": "The guide: three stacks of {spell:48451} on one tank, only under heavy damage. Heavy damage is ours: the main tank below 65 % (mod-playerbots' medium tier).", "deDE": "Der Leitfaden: drei Stapel {spell:48451} auf einem Tank, nur bei schwerem Schaden. Schwerer Schaden ist unsere Wahl: der Haupttank unter 65 % (die mittlere Stufe von mod-playerbots)." } },
    { "id": "lifebloom-refresh", "cast": "lifebloom", "target": "mainTank", "profile": "tank", "when": [{ "hot": "lifebloom", "up": true }, { "hot": "lifebloom", "remainsBelow": 2 }],
      "notes": { "enGB": "Rolling: {spell:48451} renewed before it ends (within 2 s, mod-playerbots' Lifebloom).", "deDE": "Rollend: {spell:48451} erneuert, bevor sie endet (in unter 2 s, wie mod-playerbots)." } },
    { "id": "regrowth-main-tank", "cast": "regrowth", "target": "mainTank", "profile": "tank", "when": [{ "hot": "regrowth", "up": false }],
      "notes": { "enGB": "The guide: {spell:48443} kept up on the tank.", "deDE": "Der Leitfaden: {spell:48443} auf dem Tank aufrecht." } },
    { "id": "regrowth-tank", "cast": "regrowth", "target": "heal", "profile": "tank", "when": [{ "hot": "regrowth", "up": false }],
      "notes": { "enGB": "The guide: {spell:48443} kept up on the tanks.", "deDE": "Der Leitfaden: {spell:48443} auf den Tanks aufrecht." } },
    { "id": "rejuvenation-tank", "cast": "rejuvenation", "target": "heal", "profile": "tank", "when": [{ "hot": "rejuvenation", "up": false }],
      "notes": { "enGB": "The guide: {spell:48441} kept up on the tanks.", "deDE": "Der Leitfaden: {spell:48441} auf den Tanks aufrecht." } },
    { "id": "wild-growth-tank", "cast": "wildGrowth", "target": "heal", "profile": "tank", "when": [{ "targetHpBelow": 85 }],
      "notes": { "enGB": "The guide: {spell:53251} often while the tanks are hurt. Below 85 % is ours.", "deDE": "Der Leitfaden: {spell:53251} oft, solange die Tanks verletzt sind. Unter 85 % ist unsere Wahl." } },
    { "id": "nourish-tank", "cast": "nourish", "target": "heal", "profile": "tank", "when": [{ "targetHpBelow": 85 }],
      "notes": { "enGB": "The guide: {spell:50464} for spikes. Below 85 % is ours.", "deDE": "Der Leitfaden: {spell:50464} bei Spitzen. Unter 85 % ist unsere Wahl." } },
    { "id": "tranquility", "cast": "tranquility", "target": "self", "off": true,
      "notes": { "enGB": "Off: the guide uses {spell:48447} rarely (my group only, a long channel, an 8 min cooldown). Switch it on for a fight that needs it.", "deDE": "Aus: der Leitfaden nutzt {spell:48447} selten (nur meine Gruppe, eine lange Kanalisierung, 8 Min. Abklingzeit). Für einen Kampf einschalten, der es braucht." } }
  ]
}
```

The order inside each profile is ours where neither the guide nor PB settles it: the instant Healing Touch, Remove Curse (PB 57), the
emergency and the cooldowns first, then the guide's list, with Lifebloom on Clearcasting at PB's place. Do **not** add the file
to `rotations.ts` yet; Task 11 does that, as its declared change.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-resto-rotation.test.ts`. A failing case means the file's order or a threshold differs from this plan: fix the
file, never the test's expectation, unless the guide's reading says otherwise (then report it). Then `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical).

- [ ] **Step 6: Stage**

`git add server/rotations/resto-druid.json tests/engine-resto-rotation.test.ts`

---

### Task 8: Khaonan on the runner in the sims (not yet in ROTATIONS)

The fights reach paths the lab did not (a Bone Spike's impale on the pick, Coldflame, Saurfang's marks, Deathwhisper's adds; Tree of Life's
area aura over the moving raid). This task runs them with the druid's rotation passed in, and fixes each throw at its source.

**Files:**
- Test: `tests/engine-druid-bot.test.ts` (create)
- Modify: whatever file owns a throw the runs reach (name each)

- [ ] **Step 1: Write the test**

```ts
// S3c1 Task 8: Khaonan heals the three 10N fights through the runner (the druid's rotation passed in; ROTATIONS still has none).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const rotations = { ...ROTATIONS, "druid:healer": loadRotation(JSON.parse(readFileSync("server/rotations/resto-druid.json", "utf8"))) };

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1, 90 s: Khaonan casts his rotation at raid members; no model heal from him`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 90, every: 1000, rotations });
    const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
    const players = new Set(r.frames[0]!.units.filter((u) => u.kind === "player").map((u) => u.id));
    const casts = eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined);
    assert.ok(casts.length >= 20, `${casts.length} casts`);
    assert.ok(casts.every((d) => players.has(d.target!)), "every cast at a raid member");
    const heals = eventsOf(r.events, "heal").filter((e) => e.source === khaonan.id);
    assert.ok(heals.length > 0 && heals.every((e) => e.spell !== 0));
  });
}

test("deathwhisper 10n, pull, seed 1, 180 s: a cursed member is decursed by Khaonan (Curse of Torpor 71237, Remove Curse 2782)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 180, every: 1000, rotations });
  const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
  const cursed = eventsOf(r.events, "aura").filter((e) => e.spell === 71237 && e.on);
  assert.ok(cursed.length > 0, "the adherents cursed someone (else pick a seed where they do, and say so)");
  const decurses = eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell === 2782);
  assert.ok(decurses.length > 0, "Khaonan chose Remove Curse");
  // The dispel event (stream.ts l.21): Khaonan removed Curse of Torpor from a member, before its 15 s ran out.
  const removed = eventsOf(r.events, "dispel").filter((e) => e.source === khaonan.id && e.aura === 71237);
  assert.ok(removed.length > 0, "a curse dispelled by Khaonan");
  for (const d of removed) {
    const on = cursed.filter((c) => c.unit === d.unit && c.t <= d.t).at(-1)!;
    assert.ok(d.t - on.t < 15000, "before the curse's end");
  }
});
```

A seed without a curse on the pool in 180 s is replaced by one with it, named in the test's title. Read `stream.ts`'s dispel event
(S3a2 Task 15) to confirm its fields before running.

- [ ] **Step 2: Run it**

Run: `node --test tests/engine-druid-bot.test.ts`. Expected: PASS once every throw is fixed at its source. For each throw: read the
AzerothCore code the throw names, build the path there with its test, and name it in the report. Do not tune the rotation to dodge a
throw. A path whose AzerothCore rule is unclear goes to Fable (NEEDS_CONTEXT).

- [ ] **Step 3: Run the checks**

`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: the golden runs do not pass `rotations`).

- [ ] **Step 4: Stage**

`git add tests/engine-druid-bot.test.ts` and each file a fix touched, with its test.

---

### Task 9: The mana test (it may stop the plan here)

The spec [Owner: "A"]: with Khaonan on the runner in the sims (Marrowgar, Deathwhisper and Saurfang 10N; seeds 1, 7 and 42), can he still
cast his cheapest heal until the boss dies? **If not, the plan stops after this task:** the mana buffs (Replenishment, Blessing of Wisdom,
Mana Spring) come forward as the first part of the raid-buff stage, and golden is not written until then.

The measure, at every 50 ms step from the pull to the boss's death while Khaonan lives: his mana against the cheapest of his heals that need
no precondition, at its cost now (`damage.ts powerCostOf`, with Clearcasting's and Tree of Life's modifiers as they stand): Healing Touch,
Rejuvenation, Regrowth, Lifebloom, Nourish, Wild Growth. Swiftmend (it needs a HoT) and Tranquility (an 8 min channel) are left out: ours.
The test passes when the margin (mana − that cost) is never negative.

**Files:**
- Create: `tools/healer-mana.ts`
- Test: `tests/engine-druid-bot-mana.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
// S3c1 Task 9: tools/healer-mana.ts's measure: the healer's mana against his cheapest heal's cost at each step.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cheapestHeal, CHEAPEST_OF } from "../tools/healer-mana.ts";
import { druidLab } from "./druid-helpers.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";

test("the cheapest heal is the lowest powerCostOf of CHEAPEST_OF at the moment", () => {
  const { druid } = druidLab(() => null, { enable: true });
  const c = cheapestHeal(druid);
  assert.equal(c.cost, Math.min(...CHEAPEST_OF.map((id) => powerCostOf(druid, spellInfo(id)))));
  assert.ok(CHEAPEST_OF.includes(c.spell));
});

test("the margin is the mana less that cost; a druid at 0 mana is short", () => {
  const { druid } = druidLab(() => null, { enable: true });
  druid.power = 0;
  assert.ok(cheapestHeal(druid).margin < 0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-bot-mana.test.ts`. Expected: FAIL (no tool).

- [ ] **Step 3: The tool**

```ts
// The mana test of S3c1 (docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md "Mana" [Owner: "A"]): Khaonan on the runner in the
// 10N sims; at every step from the pull to the boss's death, while he lives, his mana against his cheapest heal's cost now.
//   node tools/healer-mana.ts [--bosses marrowgar,deathwhisper,saurfang] [--seeds 1,7,42] [--rotations-only]
// `--rotations-only` passes resto-druid.json as a test rotation (before Task 11 puts it in ROTATIONS); without it ROTATIONS is used.
// Prints per run: the kill time or the wipe, deaths, the lowest margin and when, the time with a negative margin, Innervate's casts, his
// healing done, overheal and casts by spell, and PASS or FAIL. Exit code 1 on any FAIL.

import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { fightOver, step } from "../src/engine/world.ts";
import { boss } from "../src/engine/director.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { readingAuras } from "../src/engine/spells/mods.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

/** Healing Touch, Rejuvenation, Regrowth, Lifebloom, Nourish, Wild Growth: the heals without a precondition (ours: no Swiftmend, no Tranquility). */
export const CHEAPEST_OF: readonly number[] = [48378, 48441, 48443, 48451, 50464, 53251];

export function cheapestHeal(unit: Unit): { spell: number; cost: number; margin: number } {
  const costs = readingAuras(unit, () => CHEAPEST_OF.map((spell) => ({ spell, cost: powerCostOf(unit, spellInfo(spell)) })));
  const best = costs.reduce((a, b) => (b.cost < a.cost ? b : a));
  return { ...best, margin: (unit.power ?? 0) - best.cost };
}

export function manaRun(bossId: string, seed: number, rotationsOnly: boolean) {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${bossId}.json`, "utf8")) as Playbook;
  const rotations = rotationsOnly ? { ...ROTATIONS, "druid:healer": loadRotation(JSON.parse(readFileSync("server/rotations/resto-druid.json", "utf8"))) } : ROTATIONS;
  const { world, systems } = buildScenario({ seed, start: "pull", difficulty: "10n", playbook, rotations });
  const khaonan = world.units.find((u) => u.name === "Khaonan")!;
  if (!casterState(khaonan)) throw new Error("Khaonan is not on the runner: no druid:healer rotation");
  let lowest = { margin: Infinity, at: 0, spell: 0 }, shortMs = 0;
  while (world.time < 600_000 && !fightOver(world)) {
    step(world, systems);
    if (world.combatStart === null || !khaonan.alive) continue;
    const c = cheapestHeal(khaonan);
    if (c.margin < lowest.margin) lowest = { margin: c.margin, at: world.time - world.combatStart, spell: c.spell };
    if (c.margin < 0) shortMs += world.step;
  }
  const b = boss(world)!;
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === khaonan.id);
  const log = casterState(khaonan)!.heals;
  return { boss: bossId, seed, killed: !b.alive, seconds: (world.time - (world.combatStart ?? 0)) / 1000, deaths: world.units.filter((u) => u.kind === "player" && !u.alive).map((u) => u.name),
    lowest, shortMs, innervates: eventsOf(world.events, "decision").filter((d) => d.unit === khaonan.id && d.spell === 29166).length,
    healing: heals.reduce((a, e) => a + e.amount, 0), overheal: log.reduce((a, h) => a + h.overheal, 0), pass: shortMs === 0 };
}
```

  …and the CLI part (`if (process.argv[1]?.replaceAll("\\", "/").endsWith("tools/healer-mana.ts"))`) that loops the bosses and seeds,
  prints one line per run plus his healing and casts by spell, and sets `process.exitCode = 1` on any FAIL. Read `world.ts step`'s
  signature and `fightOver`'s before writing; adapt the calls to them.

- [ ] **Step 4: Run the test, then the mana test**

Run `node --test tests/engine-druid-bot-mana.test.ts` (PASS). Then `node tools/healer-mana.ts --rotations-only` and keep its output for
the night report.

- [ ] **Step 5: The gate**
  - **All nine PASS:** go on to Task 10.
  - **Any FAIL:** stop. Write the night report entry (Task 12 Step 3's form, the parts done so far) with the nine lines, the margins and
    when each ran dry, and "the mana buffs come first (the spec, Mana [Owner: "A"])". Say there too that the overheal on the stream's
    heal event (S3a2's handover note 1, Task 11 part 1) then stays open, since it belongs to the declared step that is not taken. Report
    DONE_WITH_CONCERNS naming the failing runs.
    Do not tune the rotation to save mana: a change of the guide's rotation for mana is a question for Fable.

- [ ] **Step 6: The checks and stage**

`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical). `git add tools/healer-mana.ts tests/engine-druid-bot-mana.test.ts`

---

### Task 10: golden.ts: `--ignore <field>` and `--own <name>`

The declared step (Task 11) changes two things at once, and the check must tell them apart:
- the heal event's new `overheal` field changes Valdris's Death Strike heals in every run without changing any behaviour:
  `--first-diff-from <dir> --ignore overheal` drops the field on both sides before comparing;
- Khaonan's own events: `--own Khaonan` marks each run whose first difference has Khaonan as `unit` or `source`, on either side (the S1c rule,
  `firstDifferences` l.49–72), and fails the others for a reading by hand.

**Files:**
- Modify: `tools/golden.ts`
- Test: `tests/engine-golden-diff.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
// S3c1 Task 10: tools/golden.ts's first difference with ignored fields, and whose it is.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstDiffOf, ownedBy } from "../tools/golden.ts";

const a = [JSON.stringify({ t: 0, e: "heal", source: 1, unit: 1, spell: 49924, amount: 10 }), JSON.stringify({ t: 50, e: "decision", unit: 4, at: 50 })];
const b = [JSON.stringify({ t: 0, e: "heal", source: 1, unit: 1, spell: 49924, amount: 10, overheal: 5 }), JSON.stringify({ t: 50, e: "decision", unit: 4, at: 50 })];

test("an ignored field makes the lines equal; without it they differ at 0", () => {
  assert.equal(firstDiffOf(a, b), 0);
  assert.equal(firstDiffOf(a, b, ["overheal"]), null);
});

test("ownedBy: the event's unit or source", () => {
  assert.equal(ownedBy(b[1]!, 4), true);
  assert.equal(ownedBy(b[0]!, 4), false);
  assert.equal(ownedBy(undefined, 4), false);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-golden-diff.test.ts`. Expected: FAIL.

- [ ] **Step 3: Build it**

```ts
/** A line with the named fields dropped (JSON key order kept). */
const without = (line: string, ignore: readonly string[]): string => {
  if (!ignore.length) return line;
  const e = JSON.parse(line) as Record<string, unknown>;
  for (const k of ignore) delete e[k];
  return JSON.stringify(e);
};
/** The index of the first differing line, the named fields ignored; null when both are the same. */
export function firstDiffOf(saved: readonly string[], lines: readonly string[], ignore: readonly string[] = []): number | null {
  let i = 0;
  while (i < saved.length && i < lines.length && without(saved[i]!, ignore) === without(lines[i]!, ignore)) i++;
  return i === saved.length && i === lines.length ? null : i;
}
/** Whether an event line names the unit as its `unit` or `source`. */
export function ownedBy(line: string | undefined, id: number): boolean {
  if (line === undefined || line === "(none)") return false;
  const e = JSON.parse(line) as { unit?: number; source?: number };
  return e.unit === id || e.source === id;
}
```

  - `runEvents` yields `difficulty`, `start`, `seed` too.
  - `firstDiffsFrom(playbook, dir, opts: { ignore?: readonly string[]; own?: string } = {})` uses `firstDiffOf`; with `own`, it builds each
    run's scenario (`buildScenario`, as `firstDifferences` does) to find the unit's id by name, and adds `own: ownedBy(before) || ownedBy(after)`.
    A saved summary is compared after `without(…, ignore)` too.
  - The CLI: `--ignore <field>` (repeatable) and `--own <name>`; each line prints `own` or `NOT own`; the last line counts both, and the
    exit code is 1 when `--own` is given and a run is NOT own. Update the head comment.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-golden-diff.test.ts tests/engine-golden.test.ts`, then `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical).

- [ ] **Step 5: Stage**

`git add tools/golden.ts tests/engine-golden-diff.test.ts`

---

### Task 11: The overheal on the heal event and Khaonan on (declared golden step)

**One declared step, one `--write`, in two separately proven parts** (Fable, 30 Nov 2026):
- **Part 1, the overheal, before Khaonan is enabled** (Steps 1–3): the heal event gains `overheal`; against the runs saved before it,
  `--first-diff-from … --ignore overheal` must give **0 differences** in all 36 runs. Only then is Khaonan turned on.
- **Part 2, Khaonan on** (Steps 4–7): against the same saved runs, `--ignore overheal --own Khaonan`: every changed run's first difference
  is an event of Khaonan's, or follows from his healing (the S1c rule, `tools/golden.ts` l.49).
- `node tools/golden.ts --write` runs once, at the end of part 2, and never between the parts.

As for S2c1's Valdris (Task 12 there): every boss that died before still dies in the sims, and no constant is retuned.

**Files:**
- Modify: `src/engine/stream.ts` (the heal event's `overheal?: number`), `src/engine/spells/heal.ts` (`healBySpell`)
- Modify: `src/engine/rotations.ts` (resto-druid.json in `ROTATION_SOURCES`)
- Modify: `tests/engine-druid-heal.test.ts`
- Test: `tests/engine-druid-kills.test.ts` (create)
- Renew: `tests/golden/marrowgar.json`

- [ ] **Step 1: Save and measure before**
  - `node tools/golden.ts --save .golden-before/khaonan`
  - The sims: `node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42`
    for marrowgar, deathwhisper and saurfang; keep the output.

- [ ] **Step 2: The overheal, test first**

In `tests/engine-druid-heal.test.ts`, change the S3a1 test "the heal log keeps the overheal; the stream's heal event the gain" to:

```ts
test("the heal log and the stream's heal event carry the overheal (DealHeal U l.7873–7905, SendHealSpellLog U l.8152–8167)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.hp = tank.maxHp - 100;
  const gain = healBySpell(world, druid, tank, spellInfo(HEALING_TOUCH), 1000, false, { at: 0 });
  assert.equal(gain, 100);
  assert.deepEqual(casterState(druid)!.heals.at(-1), { spell: HEALING_TOUCH, target: tank.id, at: 0, heal: 1000, gain: 100, overheal: 900, crit: false, tick: false });
  const event = eventsOf(world.events, "heal").at(-1)!;
  assert.equal(event.amount, 100);
  assert.equal(event.overheal, 900);
  tank.hp = 0 + 1;
  healBySpell(world, druid, tank, spellInfo(HEALING_TOUCH), 500, false, { at: 0 });
  assert.equal(eventsOf(world.events, "heal").at(-1)!.overheal, undefined, "no overheal: no field");
});
```

Run it (FAIL), then:
- `stream.ts`: the heal event gains `overheal?: number` ("heal − gain, SendHealSpellLog's overheal (U l.8152–8167); absent at 0; the
  runner's heals only: a model heal emits its gain alone").
- `heal.ts healBySpell`: `...(heal - gain > 0 ? { overheal: heal - gain } : {})` after `amount`, and the comment above it (Fable's decision
  1 of 25 Nov 2026, S3a2's handover note 1).

Run it (PASS).

- [ ] **Step 3: Part 1's proof: the overheal changes nothing else**

`node tools/golden.ts --first-diff-from .golden-before/khaonan --ignore overheal`. Expected: `0 runs differ`. Anything else stops the
task: find it before Khaonan is enabled. Without `--ignore`, every first difference is a `heal` event of a runner unit (Valdris's Death
Strike, Rune Tap) gaining `overheal`; note the count for the night report. Do not `--write` here.

- [ ] **Step 4: Write the kill test**

```ts
// S3c1 Task 11: the bosses still die with Khaonan healing through the runner (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1: the boss dies; Khaonan healed through his rotation, never the model`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
    assert.ok(eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined).length >= 50);
    assert.ok(eventsOf(r.events, "heal").every((e) => e.source !== khaonan.id || e.spell !== 0), "no model heal from Khaonan");
  });
}
```

Run it: FAIL (no decisions from Khaonan: ROTATIONS has no druid rotation).

- [ ] **Step 5: Turn him on**

In `rotations.ts`, import `server/rotations/resto-druid.json` and add `"resto-druid": restoDruid` to `ROTATION_SOURCES`. Extend
`casters.ts`'s head comment: S3's Khaonan (druid:healer, server/rotations/resto-druid.json); Stalorent and the other bots on MODELS.

- [ ] **Step 6: Run, fix at the source**

`node --test tests/engine-druid-kills.test.ts`. A throw from a path the 25-player or heroic golden runs reach (Task 8 ran 10N only) is
fixed at its source with its test, and named. A boss that no longer dies is reported with the healers' and tanks' numbers: healing done
and taken, overheal, deaths and when. Do not tune the rotation, the bots' figures or the models to make it die: that is a question for
Fable.

- [ ] **Step 7: The declared change**
  - Part 2's proof: `node tools/golden.ts --first-diff-from .golden-before/khaonan --ignore overheal --own Khaonan`. Expected: every run `own`. Read each
    `NOT own` line by hand: it must follow from his healing (a member's health a heal changed, a death that did not happen, a Living Seed or
    Echoes of Light proc of his, healing threat on a creature), else it is a bug to find. Name each in the report.
  - `npm test`: for each test that now fails, name it with its old and new value and its cause (Khaonan's real heals, his healing threat,
    his mana, his place in the meter's spells). Change it only after confirming the cause in its run. Expected among them, as for Valdris:
    `engine-casters-bosses` (the runner units), `engine-rotation-store` (the rotation files), `tactics-meter-spells` (his triggered heals:
    Lifebloom's bloom 33778, Living Seed's 48504, Echoes of Light 71610, the T10 4P's 70691), and the frames' powers.
  - The sims after: the three bosses (seeds 1, 7, 42), as in Step 1, and `node tools/healer-mana.ts` (now without `--rotations-only`; all
    nine PASS, else stop as in Task 9 Step 5). Report: kill times and deaths before and after; Khaonan's healing per second, overheal share,
    casts by spell, and Innervates; the healer model's healing he replaced (`MODELS.healer.hps` 8 000 per second, `models.ts` l.12) against
    his; the tanks' damage taken per second.
  - `node tools/golden.ts --write` (the step's one write, after both proofs), then `node tools/golden.ts`. Expected: `all 36 runs identical`.
  - The timing criterion "a 30 s scenario runs in under 0.3 s" (`tests/engine-scenario.test.ts`). If it fails, profile first: a cache that
    changes no event is fine (check with `--first-diff-from` that 0 runs differ); the criterion stays.

- [ ] **Step 8: Stage**

`git add src/engine/stream.ts src/engine/spells/heal.ts src/engine/rotations.ts src/engine/casters.ts tests/engine-druid-heal.test.ts tests/engine-druid-kills.test.ts tests/golden/marrowgar.json`
and every test Step 7 changed.

---

### Task 12: The browser, the open points, the night report

**Files:**
- Modify: `src/engine/spells/runner.ts` (above `checkKit`), `docs/NIGHT-REPORT.md`

- [ ] **Step 1: The browser** (AGENTS.md: done only after checking it in the running browser)

Start the preview server `web` (`.claude/launch.json`), open `http://localhost:5174/tactics.html?locale=deDE&boss=marrowgar`, then the same
with `locale=enGB`. Check, and read the page as text (`get_page_text`), with a screenshot only where the look matters:
- the healers group's order view shows the pool's checkboxes, "(nicht gesetzt: der ganze Schlachtzug)", the profile line and the hint;
- checking "den Haupttank" and unchecking "den ganzen Schlachtzug" re-simulates, the profile line says "Tankheilung", and undo restores it;
  unchecking the last box is refused with its words; nothing is saved (do not press save: the playbook is the owner's file);
- Khaonan's Rotation tab lists the entries with "auf das zu heilende Mitglied" / "auf den Haupttank" / "auf ich selbst" / "auf ein zu
  reinigendes Mitglied" and the profile badges; a HoT condition's row offers "weniger Stapel als"; Wild Growth's row shows the members
  condition with its percent and its count; the trace at a moment in the fight names his decision and its target;
- the same with `boss=deathwhisper`: a Remove Curse decision in the trace, at a cursed member;
- no text of the other locale shows in either.

Report what was seen, and what was not checked.

- [ ] **Step 2: The open points**

Above `checkKit`, add "Open points S3c1 adds", each with its lines:
- **Line of sight** for the chooser and the heals: not built (PB PartyMemberToHeal.cpp l.145; the runner checks none).
- **A raid of five or fewer** is a party in PB: its branch's IsTargetOfSpellCast (l.85) is not built; the run's raid is one raid group.
- **Pets and charms** among the members (l.108–134): the engine has none.
- **Ties** follow the raid's order; PB's focus branch walks its focus list (l.53).
- **Reaching the pick** (RestoDruidStrategy.cpp l.22–24, "reach party member to heal"): not followed; the playbook moves the bots.
- **The guide's blanket of Rejuvenation** (its raid rule 1): a deviation. The rotation casts Rejuvenation on the hurt (PB's almost-full
  tier) and on the main tank; PB's blanket (DruidActions.cpp l.266–308) is an opt-in strategy AiFactory does not set (Fable's decision 2).
  To follow after the mana buffs.
- **The count condition** counts the pool's members, AoeHealValue the group's (AoeHealValues.cpp l.28–41); its distance is 2D.
- **The member to cure:** line of sight, pets (PartyMemberValue.cpp l.22–24) and `GetDistance`'s 3D are not built; the pool limits the search.
- **A charmed runner healer** heals the boss through the model (bots.ts's charmed branch), as a charmed runner tank swings through it.
- **The model heals' overheal** is not on their heal event (only the runner's heals carry it).

- [ ] **Step 3: The night report**

Append "## Resto Druid S3c1: Khaonan heals through the runner (date)" to `docs/NIGHT-REPORT.md`, after the S3b entry, in the S2c1 entry's
form:
- what was built, task by task;
- where AzerothCore or mod-playerbots differed from this plan (with lines);
- the guide and its reading (Wowhead, Frankensteak, 2022-11-21, read 2026-11-30; Icy Veins: read or not), and each choice marked ours;
- the mana test's nine lines;
- the deviation from the guide's raid rule 1 (Rejuvenation on the hurt, not the blanket), to follow after the mana buffs (Fable's decision 2);
- Remove Curse in the fights: the Deathwhisper curses, their dispels and how soon;
- the declared step: the first differences (the overheal part, Khaonan's part), the counts, the kill times and deaths before and after;
- Khaonan's numbers (healing per second, overheal, casts by spell, Innervates) beside the model's 8 000 per second;
- Fable's decisions;
- the open points (Step 2);
- not verified: Khaonan against a live mod-playerbots Restoration Druid on the reference server; line of sight; `tools/check-text.ts`
  (it drives the reference client); the human's druid (S3c2);
- the checks (`npm test` counts, tsc, golden).

- [ ] **Step 4: The checks and stage**

`npm test` (0 fail), `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).
`git add src/engine/spells/runner.ts docs/NIGHT-REPORT.md`

---

## What stays open after S3c1

- The human's druid: self-cast from Wow.exe, the HUD's raid frames with the druid's HoTs, the bar, the browser in the lab and the training
  page (S3c2).
- The mana buffs and the other raid buffs (their own stage; first, if Task 9 fails).
- The guide's blanket of Rejuvenation (raid rule 1), after the mana buffs (Fable's decision 2).
- Rebirth in the bot's play (not in S3).
- Stalorent and the other healers stay on the model.

## Self-review notes

- **Spec coverage.** The pool field, its editor and labels (Tasks 1, 5); PB's chooser with its value, the 38.5 / 77 yd rules, the tiers and
  the declared line-of-sight gap (Task 2, Task 12's open points); the per-entry target and the HoT condition in rotation.ts, casters.ts,
  the editor and the words (Tasks 3, 4, 6); the threat hold not on friendly heals (Task 4); the guide's rotation with both profiles and our
  choices marked (Task 7); the profile's choice (Task 1, Fable's decision 1); Remove Curse at the member to cure (Tasks 2b, 3, 7, 8);
  the count condition (Tasks 2b, 3, 6, 7); the overheal on the event (Task 11, S3a2's handover note 1); Khaonan in
  the sims first (Task 8); the mana test and its stop (Task 9); the declared golden step and the night report (Tasks 11, 12). Handover
  note 2 (`group:N` reads `Unit.group`): Task 1. Note 4 (Barkskin's trigger): Task 7's entry.
- **Golden.** Identical through Tasks 1–10: no rotation for druid:healer in ROTATIONS; the entries without `target` read the aim view with
  the same spells and threat hold; `checkHealPools` throws on nothing in the golden playbook; the bots.ts branch takes runner healers only.
- **Names.** `healTarget(world, healer)`, `poolOfUnit(world, unit)`, `healProfileOf(pool)`, `inPool(world, unit, pool)`,
  `distance2d(a, b)`, `HEALTH_TIERS`, `HEAL_DISTANCE`, `EntryTarget`, `ViewOf`, `decide(view | viewOf, rotation, profile?)`,
  `ResolvedRotation.spellsByTarget`, `.profiled` and `.cureType`, `poolHealth`, `cureTarget`, `dispelOf` (exported),
  `view.poolHp`, `Check.count`, `setTarget`, `setProfile`, `healPoolChoice`, `setHealPoolMember`, `cheapestHeal`,
  `CHEAPEST_OF`, `firstDiffOf`, `ownedBy`: each defined in the task that first uses it.

## Fable's decisions (30 Nov 2026)

1. **The profile comes from the pool:** tanks only (`mainTank`, `tanks`) is tank healing, anything else raid healing (Task 1).
2. **No blanket target in S3c1.** PB has blanketing only as an opt-in strategy (RestoDruidStrategy.cpp l.121–131; AiFactory does not set
   it). The entry is named honestly, `rejuvenation-hurt`: Rejuvenation on the hurt, as PB l.73–79, not the guide's blanket. The night
   report records it as a deviation from the guide's raid rule 1, to follow after the mana buffs.
3. **Wild Growth uses a count:** the rotation condition "at least N pool members at or below X %" (PB's AoeHealValue, AoeHealValues.cpp
   l.11–43, with AoeHealTrigger, HealthTriggers.cpp l.23, count 2 in TriggerContext.h l.274–286). The raid profile: 85 % and N = 3, marked
   ours (PB uses 2). The tank profile keeps "the pick below 85 %".
4. **Barkskin:** `healthBelow 85` without a lower bound, marked ours.
5. **The thresholds:** PB's tiers where Wowhead is silent, marked ours.
6. **If the mana test fails, stop** (Task 9), and say in the stop report that the overheal then stays open.

Further, from the same review:
- **Lifebloom on Clearcasting** comes after Regrowth on the badly hurt (< 45 %) and before Rejuvenation and Nourish: the guide never spends
  it at the cost of needed healing; PB ranks it 13, below the medium and low tiers (20 and more), above almost full (10).
- **Remove Curse stays in S3** (the spec, by the owner's decision, for Deathwhisper's Curse of Torpor): the target kind `cure` after PB's
  cure actions (Task 2b), an entry in the rotation, and a Deathwhisper test where a cursed member is decursed (Task 8).
- **Regrowth on the main tank** in the tank profile, so it stays up on the tank as the guide says.
- **Golden:** one declared step with one `--write`, in two separately proven parts: the overheal with `--ignore overheal` (0 differences)
  before Khaonan is enabled, then `--own Khaonan` (Task 11).

## Questions for Fable

None open. A question that comes up while building goes to Fable as NEEDS_CONTEXT, as the rules say.
