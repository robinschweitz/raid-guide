# Raid buffs S5b (the playbook's choices, Heroism, the model procs, the reference capture) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The playbook decides what S5a3–S5a4 left to defaults or did not build:
- **Blessings:** a playbook field overrides mod-playerbots' planner (S5a3 Task 15) per paladin and class, with small-blessing overrides
  per member; the tactics editor shows each class with its members. Golden stays identical while the field is absent.
- **Judgements:** the playbook's choice per paladin beside the blessings, default Wisdom [Fable]: runner attackers get the real proc, model
  units a rate [I]; one judgement per paladin (SpellSpecific). **A declared golden step** (the default adds Judgement of Wisdom).
- **Heroism:** 32182 with Exhaustion 57723 (spell_shaman.cpp l.881–907, the targets' filter l.891–895, the debuff l.897–901) as a
  playbook rule shaped like the mechanic rules: once per attempt, cast by a living shaman, on the raid members without Exhaustion, spell
  group 1122 (rule 3 with Power Infusion). Tested with a test raid that holds a shaman.
- **Renewed Hope, Inspiration, Focus Magic (its target in the playbook) and Fel Intelligence.** **A declared golden step.**
- **Blessing of Sanctuary's energize 57319 for a mana runner** (the S5a3 gap).
- **A reference capture of a fully buffed Valdris** on the AzerothCore reference server: rule 3 and rule 4, Faerie Fire with Misery
  (3 %, not 6 %), Horn of Winter's agility.
- **The night report.**

**Golden:** identical after every task but Tasks 31 and 32. A declared step saves the runs and runs the sims before, explains every first
difference and every change of the sims, and writes the new runs. **It stops for the controller only when a boss stops dying (a kill before,
a wipe after, in any sim) or a difference is not explained.** Otherwise it runs `node tools/golden.ts --write` itself and reports. Nothing
is tuned.

**Architecture:**
- `src/engine/playbook.ts`: `Playbook.buffs` (`RaidBuffPlan`: `blessings`, `judgements`, `focusMagic`), keyed by raid member names;
  `Mechanic.stage` and `Mechanic.health` for the Heroism rule.
- `src/engine/raidChoices.ts` (create): the field's names (`BLESSING_BY_NAME`, `JUDGEMENTS`), its check (`raidBuffsProblem`,
  `checkRaidBuffs`), the defaults that read the raid (`focusMagicTargetOf`, PB's MageActions.cpp l.113–150).
- `src/engine/blessingPlan.ts` (create): mod-playerbots' planner as a pure function (`planBlessings`) that the engine and the editor share;
  the playbook's overrides applied inside it.
- `src/engine/heroism.ts` (create): the engine-wide mechanic kind `heroism` (`RAID_MECHANICS`, merged into every boss module by the
  registry) and its firing (`heroismRules`, called by the raid buff system).
- `src/engine/modelProcs.ts` (create): the [I] rates for model units: Judgement of Light's heal on a model attacker, Focus Magic's return
  from a model target, Renewed Hope and Inspiration from a model priest.
- `src/engine/raidBuffs.ts`: the judgements' and Focus Magic's provisions, the Renewed Hope / Inspiration / Heroism provisions, the
  `dirty` remap, Damage Reduction for Renewed Hope; `assignBlessings` through `planBlessings`.
- `src/engine/spells/procs.ts`: a received buff's proc takes its provider as caster (the S5a3 gap); `ProcCall.caster`.
- `src/engine/spells/scripts/paladin.ts`, `mage.ts`: Judgement of Wisdom's and Light's procs, Sanctuary's energize, Focus Magic's proc.
- `src/tactics/`: a "Raid buffs" section (blessings by class with members, judgements, Focus Magic), the Heroism rule's fields and its add
  button; labels in enGB and deDE (docs/BROWSER-TEXT.md).
- `tools/parity-buffs.ts` (create): the reference capture; `tests/fixtures/sheets/deathknight-tank-buffs.json`.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world, `tools/golden.ts` (`--save`, `--first-diff-from`,
`--write`), `tools/sim.ts --dps`, the reference client through `tools/agent.ts`.

**Spec:** `docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md`, "S5b: the playbook's choices" and build step 5. It follows
`docs/superpowers/plans/2026-12-02-raid-buffs-s5a3-s5a4.md` (Tasks 10–20); the tasks here go on from 21.

## Rules for every task

The S5a files' rules apply unchanged (abbreviations, "the code wins", the test-number rule, "do not commit", the commands, the data rule,
"paths that are not built throw an Error naming the gap"). More:
- SHA = `../scripts/Spells/spell_shaman.cpp`, MAG = `../scripts/Spells/spell_mage.cpp`, PL = `Entities/Player/Player.cpp`,
  PB as before (`.pb-build/modules/mod-playerbots/src`), SP = `.pb-build/data/sql/base/db_world/spell_proc.sql` with the update
  `.pb-build/data/sql/updates/db_world/2026_02_18_01.sql` (the update wins).
- **The staging option.** Until its declared step, each change of the default raid sits behind `ScenarioOptions.s5b`
  (`"judgements"`, `"extras"`), as S5a's `buffs: "composition"` did. Tests that need it pass it; the declared step removes it.
- **The golden gate** of every other task: `node tools/golden.ts` prints `all 36 runs identical`. Anything else: stop and report.
- **The sims of a declared step**, before and after, each into `.golden-before/<step>/` (git-ignored):
  `node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d> --seconds 600 --seeds 1,7,42`
  for marrowgar 10n, marrowgar 25h, deathwhisper 10n, deathwhisper 10h, saurfang 10n.
- **Names in the playbook** are raid member names (`RaidMember.name`). An unknown name, a member of the wrong class, or a choice the
  member cannot make is an error at the build (`checkRaidBuffs`), never ignored.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/playbook.ts` (modify, Tasks 22, 23, 24, 27) | `RaidBuffPlan`, `BlessingName`, `JudgementName`; `Playbook.buffs`; `Mechanic.stage`, `Mechanic.health` |
| `src/engine/raidChoices.ts` (create, Tasks 22, 23, 27) | the names, `raidBuffsProblem`, `checkRaidBuffs`, `focusMagicTargetOf` |
| `src/engine/blessingPlan.ts` (create, Tasks 21, 22) | `planBlessings`, `planInputOf` |
| `src/engine/raidBuffs.ts` (modify, Tasks 21, 23, 24, 27, 28, 29) | blessings through the planner; judgement, Focus Magic, Renewed Hope, Inspiration, Heroism provisions; `dirty`; Damage Reduction companions |
| `src/engine/heroism.ts` (create, Task 24) | `RAID_MECHANICS`, `heroismRules` |
| `src/engine/modelProcs.ts` (create, Tasks 23, 27, 28) | the model rates [I] |
| `src/engine/character/providers.ts` (modify, Tasks 23, 24, 28, 29) | `JUDGEMENT_DEBUFFS`, `HEROISM`, `EXHAUSTION`, the Fel Intelligence hand provider, DEFERRED's reasons |
| `src/engine/character/received.ts` (modify, Tasks 24, 26, 27) | BUILT_SCRIPTS (Heroism), PROC_BUILT (Sanctuary, Focus Magic) |
| `src/engine/spells/procs.ts`, `src/engine/spells/hooks.ts` (modify, Task 25) | a received buff's caster; `ProcCall.caster` |
| `src/engine/spells/scripts/paladin.ts`, `mage.ts`, `casts.ts` (modify, Tasks 23, 26, 27) | the scripts |
| `src/engine/spells/data.ts` (modify, Task 23) | `isProviderDebuff` with the judgement debuffs |
| `src/engine/boss.ts`, `src/engine/bosses/index.ts`, `src/engine/director.ts` (modify, Task 24) | the `heroism` mechanic kind |
| `src/engine/bots.ts` (modify, Tasks 23, 28) | the model hit's and model heal's rate hooks |
| `src/engine/scenario.ts`, `src/engine/types.ts` (modify, Tasks 22, 23, 24) | `checkRaidBuffs`; the `s5b` option; `RunState.heroism`, `buffs.dirty` |
| `tools/character-data.ts` (modify, Tasks 23, 24, 26, 27, 28, 29) | the new spells' records; Fel Intelligence's hand provider by spec |
| `src/tactics/editing.ts`, `Editor.ts`, `TacticsPage.ts`, `Lists.ts`, `Inspector.ts`, `labels.ts`, `pageSpells.ts` (modify, Task 30) | the editor |
| `docs/BROWSER-TEXT.md` (modify, Task 30) | the editor's new words |
| `tools/parity-buffs.ts` (create), `tools/parity-drive.ts`, `tools/parity-character.ts`, `tools/parity-spells.ts`, `tools/parity-druid.ts`, `tools/parity-mutants.ts` (modify, Task 33) | the capture and its mutants |
| `tests/fixtures/sheets/deathknight-tank-buffs.json` (create, Task 33) | the capture's fixture |
| `docs/NIGHT-REPORT.md` (modify, Task 34) | the section |
| `tests/golden/marrowgar.json` (renew, Tasks 31, 32) | the reference runs |
| Tests (create): `engine-blessing-plan`, `engine-raid-choices`, `engine-raid-judgements`, `engine-heroism`, `engine-received-procs`, `engine-sanctuary-energize`, `engine-raid-extras`, `tactics-raid-buffs`, `engine-raid-buffs-parity` | |

---

## S5b1: the playbook's fields (golden identical)

### Task 21: The blessing planner as a pure function

The editor must show the planner's choice beside the owner's (spec: "an absent field means the default"), without a world. Move the planner
out of `assignBlessings` (raidBuffs.ts l.242–329) into `blessingPlan.ts` unchanged. A refactor: golden identical.

**Files:**
- Create: `src/engine/blessingPlan.ts`
- Modify: `src/engine/raidBuffs.ts:242-329` (`assignBlessings` calls `planBlessings`; `exceptionOf` moves)
- Test: `tests/engine-blessing-plan.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-blessing-plan.test.ts`:

```ts
// S5b Task 21: mod-playerbots' blessing planner (PaladinBlessingAction.cpp l.200–290, PaladinBlessingPlan.h l.119–284) as a pure function
// the engine and the editor share; the default raid's assignment as S5a3 Task 15 has it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planBlessings, planInputOf } from "../src/engine/blessingPlan.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";

test("the default raid: Durgur's Greater Blessings by class and Valdris's small Kings, in cast order", () => {
  const { members, paladins, renewedHope } = planInputOf(DEFAULT_RAID);
  assert.equal(renewedHope, true, "Stalorent's Renewed Hope (57472) keeps Sanctuary from all but a paladin tank");
  const plan = planBlessings(members, paladins, renewedHope);
  const byMember = (name: string) => plan.filter((a) => members[a.member]!.name === name).map((a) => a.spell);
  assert.deepEqual(byMember("Valdris"), [48934, 20217], "his class's Greater Might, then the small Kings over it (a 4:4 tie)");
  assert.deepEqual(byMember("Kalexand"), [48934]);
  assert.deepEqual(byMember("Durgur"), [25899]);
  for (const name of ["Stalorent", "Khaonan", "Almaamanar", "Stellena", "Yegos"]) assert.deepEqual(byMember(name), [25898], name);
  for (const name of ["Ocnan", "Teresa"]) assert.deepEqual(byMember(name), [48934], name);
  assert.ok(plan.every((a) => members[a.member] && paladins.some((p) => p.id === a.paladin)));
});

test("no paladin, no blessing", () => {
  const { members, paladins, renewedHope } = planInputOf(DEFAULT_RAID.filter((m) => m.cls !== "paladin"));
  assert.deepEqual(planBlessings(members, paladins, renewedHope), []);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-blessing-plan.test.ts`. Expected: FAIL (the module does not exist).

- [ ] **Step 3: Write it**

Create `src/engine/blessingPlan.ts`. The body is `assignBlessings`' planner (raidBuffs.ts l.256–313) and `exceptionOf` (l.315–329), moved;
the only changes are the inputs (plain members and paladins) and the output (assignments in cast order, instead of pushes into `cast`):

```ts
// mod-playerbots' blessing planner (S5a3 Task 15 [Fable, 5 Dec 2026]; providers.ts BLESSING_PRIORITIES) as a pure function: the engine
// (raidBuffs.ts assignBlessings) and the tactics editor (the default it shows) share it. S5b: the playbook's overrides (Task 22).

import { BLESSING, BLESSING_PRIORITIES, BLESSING_SPELLS, blessingRole, RENEWED_HOPE, type BlessingCategory } from "./character/providers.ts";
import { firstRankOf, providersOf, specTalentsOf } from "./spells/data.ts";
import type { RaidMember } from "./raid.ts";

/** A raid member as the planner sees it: its place (a unit id in a run, the raid index in the editor), name, class, role. */
export interface PlanMember { id: number; name: string; cls: string; role: string }
/** A paladin: its place, its name, the blessing spells it knows (its `blessing` provisions, providers.ts). */
export interface PlanPaladin { id: number; name: string; spells: readonly number[] }
/** One blessing given: by paladin `paladin` to member `member`; `greater` false for a small one. In cast order (the arrival order, seq). */
export interface BlessingAssignment { paladin: number; member: number; spell: number; greater: boolean }

/** The planner's inputs from a raid (the editor; a run's are its units', raidBuffs.ts): ids are the raid's indices. */
export function planInputOf(raid: readonly RaidMember[]): { members: PlanMember[]; paladins: PlanPaladin[]; renewedHope: boolean } {
  const members = raid.map((m, id) => ({ id, name: m.name, cls: m.cls, role: m.role }));
  const paladins = members.filter((m) => m.cls === "paladin")
    .map((m) => ({ id: m.id, name: m.name, spells: providersOf(`${m.cls}:${m.role}`).filter((p) => p.kind === "blessing").map((p) => p.spell) }));
  // The planner reads a priest's Renewed Hope talent (PaladinBlessingHelper.h l.25–26), which its sheet holds as a passive (raidBuffs.ts).
  const renewedHope = members.some((m) => m.cls === "priest" && specTalentsOf(`${m.cls}:${m.role}`).some((t) => RENEWED_HOPE.includes(t)));
  return { members, paladins, renewedHope };
}

/** (the doc comment of assignBlessings, raidBuffs.ts l.242–255, moved here unchanged) */
export function planBlessings(members: readonly PlanMember[], paladins: readonly PlanPaladin[], renewedHope: boolean): BlessingAssignment[] {
  const out: BlessingAssignment[] = [];
  if (!paladins.length) return out;
  const spellOf = (p: PlanPaladin, cat: BlessingCategory, greater: boolean): number | undefined =>
    p.spells.find((s) => firstRankOf(s) === BLESSING_SPELLS[cat][greater ? "greater" : "small"]);
  // PaladinCanCast (PaladinBlessingPlan.h l.62–72): Kings and Sanctuary by the small blessing's spell (HasSpell), Might and Wisdom by any.
  const canCast = (p: PlanPaladin, cat: BlessingCategory): boolean =>
    cat === BLESSING.KINGS || cat === BLESSING.SANCTUARY ? spellOf(p, cat, false) !== undefined : (spellOf(p, cat, true) ?? spellOf(p, cat, false)) !== undefined;
  const ALL: readonly BlessingCategory[] = [BLESSING.MIGHT, BLESSING.WISDOM, BLESSING.KINGS, BLESSING.SANCTUARY];
  const botCanCast = new Map(ALL.map((c) => [c, paladins.some((p) => canCast(p, c))]));
  for (const cls of [...new Set(members.map((u) => u.cls))]) {
    // … raidBuffs.ts l.269–296 unchanged, with `paladins[i]` (a PlanPaladin) where it had the owner id, …
    paladins.forEach((p, i) => {
      const greater = greaters[i]!;
      if (greater === 0) return;
      const spell = spellOf(p, greater, true);
      if (spell === undefined) throw new Error(`${p.name}: the Greater Blessing of category ${greater} is not known (a small blessing class-wide is not built)`);
      for (const u of classMembers) out.push({ paladin: p.id, member: u.id, spell, greater: true });
      classMembers.forEach((u, k) => {
        if (wanted[k]!.has(greater)) return;
        const want = exceptionOf(roles[k]!, wanted[k]!, covered, greaters, i, (n, c) => canCast(paladins[n]!, c));
        if (want === 0) return;
        const small = spellOf(p, want, false);
        if (small === undefined) throw new Error(`${p.name}: the small blessing of category ${want} is not known`);
        out.push({ paladin: p.id, member: u.id, spell: small, greater: false });
      });
    });
  }
  return out;
}

/** ResolveExceptionCategory (PaladinBlessingPlan.h l.251–284): moved from raidBuffs.ts unchanged. */
function exceptionOf(/* … unchanged … */): BlessingCategory | 0 { /* … */ }
```

The `// …` lines are the moved code, character for character; rename the class's `members` to `classMembers` inside the loop (the
function's parameter is `members`). If `data.ts` exports no accessor for a spec's talents, add one beside `providersOf`:

```ts
/** A spec's talent spells (characters.json specs[key].talents, the premade's link; sheet.ts reads the same list). */
export const specTalentsOf = (key: string): readonly number[] => {
  const s = D.specs[key];
  if (!s) throw new Error(`no spec ${key} in characters.json (run node tools/character-data.ts)`);
  return s.talents;
};
```

Replace `assignBlessings` in `src/engine/raidBuffs.ts` (keep its signature; delete `exceptionOf` and the moved imports):

```ts
/** The blessings at the build: mod-playerbots' planner (blessingPlan.ts planBlessings) over the raid's units; each into the member's cast list in its order. */
export function assignBlessings(world: World, provisions: readonly RaidProvision[], cast: Record<number, CastHeld[]>): void {
  const players = inWorld(world).filter((u) => u.kind === "player" && u.cls && u.role);
  const paladins = [...new Set(provisions.filter((p) => p.kind === "blessing").map((p) => p.owner))].sort((a, b) => a - b)
    .map((id) => ({ id, name: world.units[id]!.name, spells: provisions.filter((p) => p.owner === id && p.kind === "blessing").map((p) => p.spell) }));
  const renewedHope = players.some((u) => u.cls === "priest" && u.sheet!.auras.some((a) => RENEWED_HOPE.includes(a)));
  const members = players.map((u) => ({ id: u.id, name: u.name, cls: u.cls!, role: u.role! }));
  for (const a of planBlessings(members, paladins, renewedHope)) (cast[a.member] ??= []).push({ spell: a.spell, from: a.paladin, at: world.time });
}
```

- [ ] **Step 4: Run the tests and the gates**

`node --test tests/engine-blessing-plan.test.ts tests/engine-raid-blessings.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: the same pushes in the same order).

- [ ] **Step 5: Stage**

`git add src/engine/blessingPlan.ts src/engine/raidBuffs.ts src/engine/spells/data.ts tests/engine-blessing-plan.test.ts`

---

### Task 22: The playbook's blessings

[Owner: B; Fable.] The field overrides the planner per paladin and class (the Greater Blessing that paladin gives the class) and per member
and paladin (the small blessing over that paladin's Greater one, or `none`). Absent: the planner. The field is checked at the build
(as `checkHealPools`, healTarget.ts l.32–40).

**Files:**
- Modify: `src/engine/playbook.ts:119-136` (types, `Playbook.buffs`)
- Create: `src/engine/raidChoices.ts`
- Modify: `src/engine/blessingPlan.ts` (`plan` parameter), `src/engine/raidBuffs.ts` (`assignBlessings` passes `world.playbook?.buffs?.blessings`)
- Modify: `src/engine/scenario.ts:92` (`checkRaidBuffs(book)` after `checkHealPools`)
- Test: `tests/engine-raid-choices.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-raid-choices.test.ts`:

```ts
// S5b Task 22: the playbook's blessings [Owner: B] over mod-playerbots' planner; a name or choice the raid cannot make is an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { raidBuffsProblem } from "../src/engine/raidChoices.ts";
import { DEFAULT_RAID, type RaidMember } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1 }).world;
const BLESSINGS = [25898, 25899, 48934, 48938, 20217, 20911, 48932, 48936];
const blessingsOf = (world: ReturnType<typeof build>, name: string) =>
  world.units.find((u) => u.name === name)!.received!.filter((r) => BLESSINGS.includes(r.spell)).map((r) => r.spell);

test("absent: the planner's (Valdris the small Kings over his class's Greater Might)", () => {
  assert.deepEqual(blessingsOf(build(golden()), "Valdris"), [20217]);
});

test("a Greater Blessing by paladin and class: Durgur gives the Death Knights Kings; Valdris and Kalexand hold Greater Kings, no small one", () => {
  const book = golden();
  book.buffs = { blessings: { greater: { Durgur: { deathknight: "kings" } } } };
  const world = build(book);
  assert.deepEqual(blessingsOf(world, "Kalexand"), [25898]);
  assert.deepEqual(blessingsOf(world, "Valdris"), [25898], "he wants Kings: the planner's exception gives no small blessing");
});

test("a small blessing by member and paladin over the Greater one; `none` takes the planner's away", () => {
  const book = golden();
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "wisdom" }, Valdris: { Durgur: "none" } } } };
  const world = build(book);
  assert.deepEqual(blessingsOf(world, "Khaonan"), [48936], "the small Wisdom replaces Greater Kings (group 1010, rule 2: the newer)");
  assert.deepEqual(blessingsOf(world, "Valdris"), [48934], "his class's Greater Might stays");
});

test("what the raid cannot make is refused, by name", () => {
  const raid: readonly RaidMember[] = DEFAULT_RAID;
  const p = (buffs: Playbook["buffs"]) => raidBuffsProblem({ ...golden(), buffs }, raid);
  assert.equal(p(undefined), null);
  assert.match(p({ blessings: { greater: { Nobody: { mage: "kings" } } } })!, /Nobody.*not a paladin of the raid/);
  assert.match(p({ blessings: { greater: { Durgur: { shaman: "kings" } } } })!, /no shaman/);
  assert.match(p({ blessings: { greater: { Durgur: { mage: "light" as never } } } })!, /not a blessing/);
  assert.match(p({ blessings: { small: { Khaonan: { Valdris: "kings" } } } })!, /Valdris.*not a paladin/);
  assert.match(p({ blessings: { small: { Nobody: { Durgur: "kings" } } } })!, /Nobody.*not in the raid/);
  assert.match(p({ other: 1 } as never)!, /fields other than/);
});

test("a paladin cannot give a blessing it does not know: a holy paladin's Greater Sanctuary is an error at the build", () => {
  const book = golden();
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Durgur" ? { name: "Durgur", cls: "paladin", role: "healer" as const } : m));
  book.buffs = { blessings: { greater: { Durgur: { warrior: "sanctuary" } } } };
  assert.throws(() => build(book), /no warrior/);
  book.buffs = { blessings: { greater: { Durgur: { deathknight: "sanctuary" } } } };
  assert.throws(() => build(book), /Durgur.*Sanctuary.*not known/);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-raid-choices.test.ts`. Expected: FAIL (`raidChoices.ts` does not exist; `buffs` is not a playbook field).

- [ ] **Step 3: Write it**

In `src/engine/playbook.ts`, before `export interface Playbook` (l.119):

```ts
/** A blessing by its category (providers.ts BLESSING): the Greater or the small one of it. */
export type BlessingName = "might" | "wisdom" | "kings" | "sanctuary";
/** The judgement a paladin keeps on the boss (raidChoices.ts JUDGEMENTS); absent: Wisdom [Fable, S5b]. */
export type JudgementName = "wisdom" | "light";
/**
 * The raid's buffs the playbook chooses (stage S5b, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "S5b"), by raid member name:
 * - `blessings.greater[paladin][class]`: the Greater Blessing that paladin gives the class (TARGET_CHECK_RAID_CLASS, Spell.cpp
 *   l.9432–9434); a class absent: mod-playerbots' planner's (blessingPlan.ts);
 * - `blessings.small[member][paladin]`: the small blessing over that paladin's Greater one (group 1010, rule 2: the newer), or `none`
 *   (no small one, the planner's exception off); absent: the planner's;
 * - `judgements[paladin]`: its judgement; absent: Wisdom;
 * - `focusMagic[mage]`: the member its Focus Magic is on; absent: mod-playerbots' choice (raidChoices.ts focusMagicTargetOf).
 */
export interface RaidBuffPlan {
  blessings?: { greater?: Record<string, Record<string, BlessingName>>; small?: Record<string, Record<string, BlessingName | "none">> };
  judgements?: Record<string, JudgementName>;
  focusMagic?: Record<string, string>;
}
```

and in `Playbook` (after `threatHold`): `/** The raid's buffs the playbook chooses (RaidBuffPlan); absent: the defaults. */ buffs?: RaidBuffPlan;`

Create `src/engine/raidChoices.ts`:

```ts
// The playbook's raid buff choices (playbook.ts RaidBuffPlan, stage S5b): their names, their check at the build, and the defaults that
// read the raid. The planner that applies the blessings is blessingPlan.ts; raidBuffs.ts gives the rest.

import type { BlessingName, Playbook } from "./playbook.ts";
import type { RaidMember } from "./raid.ts";
import { raidOf } from "./raid.ts";
import { BLESSING, type BlessingCategory } from "./character/providers.ts";

export const BLESSING_BY_NAME: Readonly<Record<BlessingName, BlessingCategory>> = { might: BLESSING.MIGHT, wisdom: BLESSING.WISDOM, kings: BLESSING.KINGS, sanctuary: BLESSING.SANCTUARY };
export const BLESSING_NAMES = Object.keys(BLESSING_BY_NAME) as BlessingName[];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const onlyKeys = (v: Record<string, unknown>, keys: readonly string[], what: string): string | null =>
  Object.keys(v).some((k) => !keys.includes(k)) ? `${what} has fields other than ${keys.join(", ")}` : null;

/** Why the playbook's `buffs` cannot be made by this raid, or null. Knowledge (a talent a paladin lacks) is the planner's error at the build. */
export function raidBuffsProblem(book: Playbook, raid: readonly RaidMember[]): string | null {
  const b = book.buffs as unknown;
  if (b === undefined) return null;
  if (!isObject(b)) return "buffs is not an object";
  const keys = onlyKeys(b, ["blessings", "judgements", "focusMagic"], "buffs");
  if (keys) return keys;
  const member = (name: string) => raid.find((m) => m.name === name);
  const paladin = (name: string) => member(name)?.cls === "paladin";
  const classes = new Set(raid.map((m) => m.cls));
  if (b["blessings"] !== undefined) {
    const s = b["blessings"];
    if (!isObject(s)) return "buffs.blessings is not an object";
    const k = onlyKeys(s, ["greater", "small"], "buffs.blessings");
    if (k) return k;
    for (const [who, byClass] of Object.entries((s["greater"] ?? {}) as Record<string, unknown>)) {
      if (!paladin(who)) return `buffs.blessings.greater: ${who} is not a paladin of the raid`;
      if (!isObject(byClass)) return `buffs.blessings.greater.${who} is not an object`;
      for (const [cls, name] of Object.entries(byClass)) {
        if (!classes.has(cls)) return `buffs.blessings.greater.${who}: the raid has no ${cls}`;
        if (!BLESSING_NAMES.includes(name as BlessingName)) return `buffs.blessings.greater.${who}.${cls}: ${JSON.stringify(name)} is not a blessing (${BLESSING_NAMES.join(", ")})`;
      }
    }
    // Two paladins giving one class the same Greater Blessing: the second is wasted (one holder, raidBuffs.ts resolveReceived): refused.
    const pairs = Object.values((s["greater"] ?? {}) as Record<string, Record<string, string>>).flatMap((byClass) => Object.entries(byClass).map(([c, n]) => `${c}/${n}`));
    const twice = pairs.find((x, i) => pairs.indexOf(x) !== i);
    if (twice) return `buffs.blessings.greater: two paladins give ${twice.replace("/", " ")}`;
    for (const [who, byPaladin] of Object.entries((s["small"] ?? {}) as Record<string, unknown>)) {
      if (!member(who)) return `buffs.blessings.small: ${who} is not in the raid`;
      if (!isObject(byPaladin)) return `buffs.blessings.small.${who} is not an object`;
      for (const [from, name] of Object.entries(byPaladin)) {
        if (!paladin(from)) return `buffs.blessings.small.${who}: ${from} is not a paladin of the raid`;
        if (name !== "none" && !BLESSING_NAMES.includes(name as BlessingName)) return `buffs.blessings.small.${who}.${from}: ${JSON.stringify(name)} is not a blessing or none`;
      }
    }
  }
  return null;
}

/** Throws on `buffs` this raid cannot make (buildScenario, before the raid's buffs are given). */
export function checkRaidBuffs(book: Playbook): void {
  const problem = raidBuffsProblem(book, raidOf(book, { tank: false }));
  if (problem) throw new Error(`the playbook "${book.boss}": ${problem}`);
}
```

In `src/engine/blessingPlan.ts`, `planBlessings` takes a fourth parameter `plan: NonNullable<RaidBuffPlan["blessings"]> = {}` and, per class
after the planner's `greaters` (step 4) and before `covered`:

```ts
    // The playbook's Greater Blessings [Owner: B]: by paladin name and class, over the planner's. A paladin that does not know the
    // Greater one of the category is an error (the small one class-wide is not built).
    paladins.forEach((p, i) => {
      const name = plan.greater?.[p.name]?.[cls];
      if (name === undefined) return;
      const cat = BLESSING_BY_NAME[name];
      if (spellOf(p, cat, true) === undefined || !canCast(p, cat)) throw new Error(`${p.name}: Greater Blessing of ${name[0]!.toUpperCase()}${name.slice(1)} is not known`);
      greaters[i] = cat;
    });
```

and in the members' loop, before the planner's `if (wanted[k]!.has(greater)) return;`:

```ts
        // The playbook's small blessing by member and paladin [Owner: B]: over the planner's exception; `none` gives none.
        const own = plan.small?.[u.name]?.[p.name];
        if (own === "none") return;
        if (own !== undefined) {
          const small = spellOf(p, BLESSING_BY_NAME[own], false);
          if (small === undefined) throw new Error(`${p.name}: the small Blessing of ${own} is not known`);
          if (BLESSING_BY_NAME[own] !== greater) out.push({ paladin: p.id, member: u.id, spell: small, greater: false });
          return;
        }
```

Import `BLESSING_BY_NAME` from raidChoices.ts and `RaidBuffPlan` from playbook.ts. In `assignBlessings` pass
`world.playbook?.buffs?.blessings`. In `scenario.ts` after `checkHealPools(book);` add `checkRaidBuffs(book);` with its import.

- [ ] **Step 4: Run the tests and the gates**

`node --test tests/engine-raid-choices.test.ts tests/engine-blessing-plan.test.ts tests/engine-raid-blessings.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no golden playbook has `buffs`).

- [ ] **Step 5: Stage**

`git add src/engine/playbook.ts src/engine/raidChoices.ts src/engine/blessingPlan.ts src/engine/raidBuffs.ts src/engine/scenario.ts tests/engine-raid-choices.test.ts`

---

### Task 23: The judgements (behind `s5b: ["judgements"]`)

[Fable.] Each paladin keeps one judgement's debuff on the boss and the kill order's adds, as S5a4's debuffs (`keepDebuff`): Wisdom
20186 by default, Light 20185 by the playbook. The judgement spells (53408 Wisdom, 20271 Light) cast them (spell_pal_judgement PAL
l.953–1010, `CastSpell(GetHitUnit(), _spellId)` l.983); one per paladin (SPELL_SPECIFIC_JUDGEMENT, SI l.2198–2199, per caster SI
l.1454–1461: spellSpecific.ts l.66, l.105). Their procs:
- Wisdom (spell_pal_judgement_of_wisdom_mana PAL l.1365–1398): CheckProc, the actor's power type is mana (l.1375–1378); HandleProc, the
  actor casts 20268 at itself with CalculatePct(its GetCreateMana, 20268's effect 0) (l.1380–1391). PPM 15 (SP l.301, update l.107).
- Light (spell_pal_judgement_of_light_heal PAL l.1337–1363): the actor casts 20267 at itself with CountPctFromMaxHealth(the aura's amount).
- A **runner** attacker gets the real proc: its hit raises the victim's side (procs.ts procHit / raise), the boss's held 20186 with Durgur as
  its caster (candidatesOf l.125), CalcProcChance's PPM from the aura's caster (SA l.2398–2435; procs.ts procChance l.254–261).
- A **model** attacker [I]: a model keeps no power (Fable's decision 5, 25 Nov 2026), so Wisdom gives it nothing; Light heals it at the
  rate a continuous attacker would see: each model hit step at a target holding 20185 rolls `min(1, 15 × seconds / 60)` (modelProcs.ts).
  Question 1 at the end.

**Files:**
- Modify: `src/engine/character/providers.ts` (`JUDGEMENT_DEBUFFS`)
- Modify: `src/engine/raidChoices.ts` (`judgements` in `raidBuffsProblem`)
- Modify: `src/engine/spells/data.ts:422` (`PROVIDER_DEBUFFS` with the judgement debuffs)
- Modify: `src/engine/raidBuffs.ts` (`raidProvisions` adds each paladin's judgement; the option)
- Modify: `src/engine/scenario.ts:29-50, 177` (`s5b` option → `initRaidBuffs(world, options.s5b ?? [])`), `src/engine/types.ts:241` (`buffs.s5b`)
- Modify: `src/engine/spells/scripts/paladin.ts`, `src/engine/spells/scripts/casts.ts`
- Create: `src/engine/modelProcs.ts`; modify `src/engine/bots.ts:577` (the model hit's hook)
- Modify: `tools/character-data.ts:243-249` (the records)
- Test: `tests/engine-raid-judgements.test.ts`

- [ ] **Step 1: Read the open readings**

1. `node tools/spell-dump.ts 20186 20185 20268 20267 53408 20271`: 20186's and 20185's effect 0 (DUMMY 4; Light's amount, expected 2),
   their duration (20 s); 20268's and 20267's effect 0 (expected ENERGIZE 30 with 2, HEAL 10). Record them in the code's comments.
2. 20186's and 20185's `procFlags` (Spell.dbc field 34, after `node tools/character-data.ts` in Step 3: `recordOf(20186).procFlags`):
   which of the victim's TAKEN flags (melee, ranged, spell) they hold. A spell hit (Almaamanar's Fireball) procs only if one of the
   TAKEN_SPELL flags is set; write the answer into the test's comment.
3. SA l.2398–2435: CalcProcChance's PPM reads `GetCaster()`'s attack time (the paladin's) for a weapon hit, the spell's cast time
   otherwise; procs.ts `ppmChance` (l.236–251) does the same with `c.caster`. Durgur is a model with a sheet: confirm `getAttackTime`
   (swing.ts) answers for a unit without caster state; if it throws, report it (not built), do not work around it.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-raid-judgements.test.ts`:

```ts
// S5b Task 23: the judgements [Fable]: one per paladin on the boss and the adds (SPELL_SPECIFIC_JUDGEMENT, SI l.2198–2199, l.1454–1461),
// Wisdom by default; Wisdom's proc gives a mana runner 20268 (PAL l.1365–1398, PPM 15); a model keeps no power (decision 5, 25 Nov 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook, s5b: ("judgements" | "extras")[] = ["judgements"]) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1, s5b });

test("without the option nothing changes: no judgement debuff on the boss", () => {
  const { world } = build(golden(), []);
  assert.ok(!world.units.find((u) => u.kind === "boss")!.auras.some((a) => a.spell === 20186 || a.spell === 20185));
});

test("default: Durgur's Judgement of Wisdom on the boss from the build, beside Judgements of the Just", () => {
  const { world } = build(golden());
  const boss = world.units.find((u) => u.kind === "boss")!, durgur = world.units.find((u) => u.name === "Durgur")!;
  assert.ok(boss.auras.some((a) => a.spell === 20186 && a.source === durgur.id && a.until === Infinity));
  assert.ok(boss.auras.some((a) => a.spell === 68055 && a.source === durgur.id), "68055 is not a judgement by SpellSpecific: both stay");
});

test("the playbook's Light: 20185 instead; a second paladin gives its own judgement beside it (one per caster)", () => {
  const book = golden();
  book.raid = [...(book.raid ?? DEFAULT_RAID).filter((m) => m.name !== "Teresa"), { name: "Teresa", cls: "paladin", role: "melee" }];
  book.buffs = { judgements: { Durgur: "light" } };
  const { world } = build(book);
  const boss = world.units.find((u) => u.kind === "boss")!;
  const of = (name: string) => boss.auras.filter((a) => a.source === world.units.find((u) => u.name === name)!.id && (a.spell === 20185 || a.spell === 20186)).map((a) => a.spell);
  assert.deepEqual(of("Durgur"), [20185]);
  assert.deepEqual(of("Teresa"), [20186]);
});

test("Wisdom's proc: Almaamanar's hits on the boss bring 20268 energizes; Valdris's never (runic power, PAL l.1375–1378)", () => {
  const { world, systems } = build(golden());
  run(world, systems, 60000);
  const almaamanar = world.units.find((u) => u.name === "Almaamanar")!, valdris = world.units.find((u) => u.name === "Valdris")!;
  const energize = (u: number) => world.events.filter((e) => e.e === "energize" && e.unit === u && e.spell === 20268).length;
  assert.ok(energize(almaamanar.id) > 0, "Fireball's hits proc it (the TAKEN_SPELL flags of Step 1's reading)");
  assert.equal(energize(valdris.id), 0);
});

test("refused: a judgement of someone who is not a paladin, or one that is not a judgement", async () => {
  const { raidBuffsProblem } = await import("../src/engine/raidChoices.ts");
  assert.match(raidBuffsProblem({ ...golden(), buffs: { judgements: { Valdris: "wisdom" } } }, DEFAULT_RAID)!, /Valdris.*not a paladin/);
  assert.match(raidBuffsProblem({ ...golden(), buffs: { judgements: { Durgur: "justice" as never } } }, DEFAULT_RAID)!, /not a judgement/);
});
```

(The energize event's name and fields follow `stream.ts`: use the event the runner emits for an energize; if it is named otherwise, the
test follows the code.)

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-raid-judgements.test.ts`. Expected: FAIL (`s5b` is not an option; no judgement debuff).

- [ ] **Step 4: Write the data**

`src/engine/character/providers.ts`, after `HAND_PROVIDERS`:

```ts
/**
 * The judgements a paladin keeps on the boss (S5b [Fable]: the playbook's choice per paladin, default Wisdom: the default raid has no
 * Replenishment): the judgement spell it knows (a trainer spell) and the debuff its hit casts (spell_pal_judgement PAL l.953–1010, l.983).
 * One per paladin (SPELL_SPECIFIC_JUDGEMENT SI l.2198–2199, per caster l.1454–1461). Justice 20184 is not offered: its only effect
 * (no fleeing) does nothing against these bosses.
 */
export const JUDGEMENT_DEBUFFS: Readonly<Record<"wisdom" | "light", { judgement: number; debuff: number; script: string }>> = {
  wisdom: { judgement: 53408, debuff: 20186, script: "spell_pal_judgement (PAL l.953–1010) casts 20186; spell_pal_judgement_of_wisdom_mana (PAL l.1365–1398)" },
  light: { judgement: 20271, debuff: 20185, script: "spell_pal_judgement (PAL l.953–1010) casts 20185; spell_pal_judgement_of_light_heal (PAL l.1337–1363)" },
};
export const DEFAULT_JUDGEMENT = "wisdom" as const;
```

`tools/character-data.ts`, beside l.249: the debuffs with cast fields (keepDebuff's `applyAura` needs them):
`// S5b Task 23: the judgements' debuffs (providers.ts JUDGEMENT_DEBUFFS), cast by keepDebuff.` and
`for (const j of Object.values(JUDGEMENT_DEBUFFS)) castIds.add(j.debuff);` placed before `for (const id of castIds) spellIds.add(id);`
(l.260). Their procs' casts come through SCRIPT_CASTS (below). Run `node tools/character-data.ts`.

`src/engine/spells/data.ts` l.422: `PROVIDER_DEBUFFS` also holds `Object.values(JUDGEMENT_DEBUFFS).map((j) => j.debuff)` (providerDied
then gives a dead paladin's judgement its own 20 s; isProviderDebuff keeps a model's damage from reading it). providers.ts is a leaf, so
the import adds no cycle.

- [ ] **Step 5: Write the provisions, the option and the check**

`raidChoices.ts` `raidBuffsProblem`, after the blessings:

```ts
  for (const [who, name] of Object.entries((b["judgements"] ?? {}) as Record<string, unknown>)) {
    if (!paladin(who)) return `buffs.judgements: ${who} is not a paladin of the raid`;
    if (name !== "wisdom" && name !== "light") return `buffs.judgements.${who}: ${JSON.stringify(name)} is not a judgement (wisdom, light)`;
  }
```

`scenario.ts` `ScenarioOptions`:

```ts
  /**
   * S5b's changes of the default raid before their declared golden steps (Tasks 31, 32): "judgements" (each paladin's judgement),
   * "extras" (Renewed Hope, Inspiration, Focus Magic, Fel Intelligence). Absent: neither. The declared steps remove the option.
   */
  s5b?: readonly ("judgements" | "extras")[];
```

and `initRaidBuffs(world, options.s5b ?? [])` at l.177. `types.ts` l.241: `buffs?: { …; s5b: readonly string[]; dirty?: boolean }`.

`raidBuffs.ts`: `initRaidBuffs(world, s5b: readonly string[] = [])` stores `run.buffs = { provisions, cast, mapAt, s5b }`; `raidProvisions(world, s5b)`
appends after the table's provisions of a paladin:

```ts
    // The playbook's judgement [Fable, S5b]: one debuff per paladin, kept on the boss and the adds as the table's debuffs (keepDebuff).
    if (s5b.includes("judgements") && u.cls === "paladin") {
      const j = JUDGEMENT_DEBUFFS[world.playbook?.buffs?.judgements?.[u.name] ?? DEFAULT_JUDGEMENT];
      out.push({ spell: j.debuff, via: j.judgement, kind: "debuff", reach: "enemy", effects: [{ i: 0, radius: 0 }], duration: recordOf(j.debuff)!.cast!.duration,
        source: "hand", script: j.script, owner: u.id, amounts: castAmounts(u.sheet, j.debuff), fixed: false });
    }
```

(No paladin runs on the spell runner, so the judgement is never a runner's fixed share.)

- [ ] **Step 6: Write the scripts and the model rate**

`src/engine/spells/scripts/paladin.ts`, after Sanctuary:

```ts
// 20186 Judgement of Wisdom on its target (spell_pal_judgement_of_wisdom_mana, PAL l.1365–1398; S5b):
// - CheckProc (l.1375–1378): the actor's power type is mana. A model actor raises no proc event (combat.ts dealDamage); a model keeps no
//   power (Fable's decision 5, 25 Nov 2026) and gets nothing (modelProcs.ts);
// - HandleProc (l.1380–1391): PreventDefaultAction; the actor casts 20268 at itself with BASE_POINT0 = CalculatePct(GetCreateMana, 20268's
//   effect 0), triggered.
auraScripts["spell_pal_judgement_of_wisdom_mana"] = {
  checkProc: (c) => casterState(c.ev.actor)?.powerType === POWER.MANA,
  effectProc: {
    0: (c) => {
      const pct = recordOf(JOW_MANA)!.effects[0]!.points;
      castTriggered(c.world, c.ev.actor, c.ev.actor, JOW_MANA, c.ev.at, { amounts: { 0: pctOf(c.ev.actor.sheet!.baseMana, pct) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_judgement_of_wisdom_mana,
};
// 20185 Judgement of Light on its target (spell_pal_judgement_of_light_heal, PAL l.1337–1363): HandleProc, the actor casts 20267 at itself
// with CountPctFromMaxHealth(the aura effect's amount) (l.1347–1357). A runner actor only (a model's is modelProcs.ts's rate [I]).
auraScripts["spell_pal_judgement_of_light_heal"] = {
  effectProc: {
    0: (c) => {
      castTriggered(c.world, c.ev.actor, c.ev.actor, JOL_HEAL, c.ev.at, { amounts: { 0: pctOf(c.ev.actor.maxHp, c.amount(0)) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_pal_judgement_of_light_heal,
};
```

with `const JOW_MANA = 20268, JOL_HEAL = 20267;` and the imports (`castTriggered` from ../cast.ts, `recordOf` from ../data.ts). In
`scripts/casts.ts` beside l.96: `spell_pal_judgement_of_wisdom_mana: [20268], spell_pal_judgement_of_light_heal: [20267],` with a comment
naming PAL's lines. Run `node tools/character-data.ts` (SCRIPT_CASTS gives 20268 and 20267 their cast fields).

Create `src/engine/modelProcs.ts`:

```ts
// The [I] rates by which model units take part in procs they cannot raise (stage S5b): a model unit has no casts, swings or crits of
// its own (models.ts: output per second), so a proc that a real hit, heal or crit would roll is rolled per step at the rate such a unit
// would see. Each is named where it is used; the guide or code each rate stands for is cited beside it. Fable's decision 5 (25 Nov 2026)
// stands: a model keeps no power, so a mana proc gives it nothing.

import type { Unit, World } from "./types.ts";
import { heal } from "./combat.ts";
import { unitRng } from "./rng.ts";
import { recordOf } from "./spells/data.ts";

/** Judgement of Light 20185's procs per minute (SP l.300; update 2026_02_18_01 l.106): 15. */
const JOL_PPM = 15;
/**
 * [I] A model's hit step at `target` (bots.ts): Judgement of Light on the target heals the attacker as a continuous attacker's procs would,
 * one roll a step at min(1, 15 × seconds / 60), CountPctFromMaxHealth of the aura's amount (PAL l.1347–1357). Wisdom gives a model nothing.
 */
export function modelHit(world: World, attacker: Unit, target: Unit, seconds: number): void {
  const jol = target.auras.find((a) => a.spell === 20185);
  if (!jol || !attacker.alive) return;
  if (unitRng(world, attacker).next() >= Math.min(1, (JOL_PPM * seconds) / 60)) return;
  const pct = recordOf(20185)!.effects[0]!.points;
  heal(world, world.units[jol.source] ?? attacker, attacker, 20267, Math.trunc((attacker.maxHp * pct) / 100));
}
```

(`unitRng(world, u).next()` follows rng.ts' API; use the method it has.) `src/engine/bots.ts` after `dealDamage(world, bot, target, 0, amount);`
(l.577): `modelHit(world, bot, target, seconds);` with the import. It draws only when the target holds 20185, which no golden run has.

- [ ] **Step 7: Run the tests and the gates**

`node --test tests/engine-raid-judgements.test.ts tests/engine-raid-debuffs.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: the option is off).

- [ ] **Step 8: Stage**

`git add src/engine/character/providers.ts src/engine/raidChoices.ts src/engine/spells/data.ts src/engine/raidBuffs.ts src/engine/scenario.ts src/engine/types.ts src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/modelProcs.ts src/engine/bots.ts tools/character-data.ts tests/engine-raid-judgements.test.ts`

---

### Task 24: Heroism, a playbook rule

Heroism 32182 (SHA l.881–907): the shaman casts it on the raid within 100 yd (TARGET_UNIT_CASTER_AREA_RAID, radius 100; Spell.dbc: effect
0 MOD_MELEE_RANGED_HASTE 192 +30, effect 1 aura 61, effect 2 HASTE_SPELLS 65 +30; 40 s; recovery 300 s); its target filter removes those
holding Exhaustion 57723 or Sated 57724 (l.891–895); each target hit casts Exhaustion at itself (l.897–901; 600 s). Spell group 1122 (rule
3) with Bloodlust and Power Infusion: only the highest haste counts (S5a3 Task 10's `handlerApplied`). The raid is Alliance (Looks.ts
CLASS_RACES: a shaman is a Draenei, 11), so Heroism, not Bloodlust.

The rule (playbook `mechanics`, `kind: "heroism"`): once per attempt; its caster the first living shaman of its slots whose Heroism is
ready; it fires once the boss is engaged (`world.combatStart`) and, if given, its `stage` holds (`run.stage`) and the boss's health is at or
below `health` %. Heroism goes through the received set (a cast buff of 40 s, the sheet's haste through the handlers); Exhaustion is a held
aura (`applyAura`, the target its own caster), so `kill()` keeps it at a death exactly when its AttributesEx3 says so (combat.ts l.423–431,
SI l.1262–1265). Model units hold Heroism in their sheets; their output models do not read haste (spec "Model bots keep their output
models"; Question 3).

**Files:**
- Modify: `src/engine/boss.ts:52-72` (`MechanicDef` gets `{ rule: "heroism"; icon: string; label: Words }`)
- Modify: `src/engine/playbook.ts:73-90` (`Mechanic.stage`, `Mechanic.health`)
- Create: `src/engine/heroism.ts`
- Modify: `src/engine/bosses/index.ts:10` (the registry merges `RAID_MECHANICS` and the icon)
- Modify: `src/engine/director.ts:246-247` (a heroism rule moves nobody)
- Modify: `src/engine/raidBuffs.ts` (the shamans' Heroism provision; the system calls `heroismRules`; `dirty`)
- Modify: `src/engine/types.ts` (`RunState.heroism`)
- Modify: `src/engine/character/providers.ts` (`HEROISM`, `EXHAUSTION`, `SATED`), `src/engine/character/received.ts:41` (BUILT_SCRIPTS)
- Modify: `tools/character-data.ts` (32182, 57723, 57724 with cast fields)
- Test: `tests/engine-heroism.test.ts`

- [ ] **Step 1: Read**

1. Exhaustion's AttributesEx3 (Spell.dbc field 8; after Step 4's export, `recordHasAttr(recordOf(57723)!, ATTR.ALLOW_AURA_WHILE_DEAD)`):
   does it survive death (SPELL_ATTR3_ALLOW_AURA_WHILE_DEAD 0x00100000, SD l.501; RemoveAllAurasOnDeath U l.5423–5444)? Write the answer
   into the test name and the night report. SpellInfoCorrections l.992 and l.999 (ExcludeTargetAuraSpell) belong to other spells: name them.
2. Heroism's effect 1 (aura 61): what SAD l.61 names, and whether `sheet.ts` reads it (it must not throw; an unread visual aura is fine).
3. `node tools/spell-dump.ts 32182 57723 57724`: durations and radius as above.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-heroism.test.ts`:

```ts
// S5b Task 24: Heroism 32182 as a playbook rule (SHA l.881–907): once per attempt, by a living shaman, on the raid within 100 yd
// without Exhaustion 57723; Exhaustion on each target (l.897–901). The default raid has no shaman: a test raid with Stellena a shaman.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const withShaman = (rule: Partial<NonNullable<Playbook["mechanics"]>[number]> = {}) => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  book.raid = (book.raid ?? DEFAULT_RAID).map((m) => (m.name === "Stellena" ? { name: "Stellena", cls: "shaman", role: "ranged" as const } : m));
  book.mechanics = [...(book.mechanics ?? []), { id: "lust", kind: "heroism", slots: book.slots.map((s) => s.id), ...rule }];
  return book;
};
const build = (book: Playbook) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1 });
const holds = (u: { received?: { spell: number }[] }) => !!u.received?.some((r) => r.spell === 32182);

test("at the pull: every raid member within 100 yd gets Heroism from Stellena for 40 s, and Exhaustion; once", () => {
  const { world, systems } = build(withShaman());
  run(world, systems, (world.combatStart ?? 0) + 6000);
  const stellena = world.units.find((u) => u.name === "Stellena")!;
  const players = world.units.filter((u) => u.kind === "player");
  for (const u of players) {
    assert.ok(holds(u), u.name);
    assert.ok(u.received!.some((r) => r.spell === 32182 && r.from === stellena.id));
    assert.ok(u.auras.some((a) => a.spell === 57723 && a.source === u.id), `${u.name}: Exhaustion its own (SHA l.900)`);
  }
  const at = world.run!.heroism!["lust"]!;
  run(world, systems, at + 41000);
  for (const u of players) assert.ok(!holds(u), `${u.name}: 40 s`);
  run(world, systems, at + 120000);
  assert.ok(!players.some(holds), "once per attempt");
});

test("Valdris's swing and Almaamanar's cast speed by +30 % (rule 3 in 1122: the highest only)", () => {
  const { world, systems } = build(withShaman());
  const valdris = world.units.find((u) => u.name === "Valdris")!, almaamanar = world.units.find((u) => u.name === "Almaamanar")!;
  const before = { swing: valdris.sheet!.mainHand!.swing, haste: almaamanar.sheet!.spellHaste };
  run(world, systems, (world.combatStart ?? 0) + 6000);
  assert.ok(Math.abs(before.swing / valdris.sheet!.mainHand!.swing - 1.3) < 1e-6);
  assert.ok(Math.abs((1 + almaamanar.sheet!.spellHaste / 100) / (1 + before.haste / 100) - 1.3) < 1e-6);
});

test("its moment: a stage, then the boss's health; no living shaman, no Heroism", () => {
  const book = withShaman({ health: 50 });
  const { world, systems } = build(book);
  run(world, systems, (world.combatStart ?? 0) + 6000);
  assert.ok(!world.units.some(holds), "the boss is above 50 %");
  const dead = build(withShaman());
  kill(dead.world, dead.world.units.find((u) => u.name === "Stellena")!);
  run(dead.world, dead.systems, (dead.world.combatStart ?? 0) + 6000);
  assert.ok(!dead.world.units.some(holds));
});

test("a member holding Exhaustion is no target (SHA l.893); Exhaustion and death follow its AttributesEx3 (Step 1)", async () => {
  const { applyAura } = await import("../src/engine/spells/auras.ts");
  const { spellInfo, recordOf, recordHasAttr, ATTR } = await import("../src/engine/spells/data.ts");
  const { unitRng } = await import("../src/engine/rng.ts");
  const { world, systems } = build(withShaman());
  const valdris = world.units.find((u) => u.name === "Valdris")!, khaonan = world.units.find((u) => u.name === "Khaonan")!;
  applyAura(world, valdris, valdris, spellInfo(57723), world.time, unitRng(world, valdris));
  run(world, systems, (world.combatStart ?? 0) + 6000);
  assert.ok(!holds(valdris), "Exhaustion keeps him out of the targets");
  assert.ok(holds(khaonan));
  kill(world, khaonan);
  const persists = recordHasAttr(recordOf(57723)!, ATTR.ALLOW_AURA_WHILE_DEAD);
  assert.equal(khaonan.auras.some((a) => a.spell === 57723), persists, `Exhaustion through death: ${persists} (SI l.1262–1265, U l.5423–5444)`);
  assert.ok(!holds(khaonan), "Heroism, a cast buff, goes with the receiver's death (S5a3 Task 12)");
});

test("the rule is refused where it cannot work: an unknown stage, a health outside 1–99", async () => {
  const { checkHeroismRules } = await import("../src/engine/heroism.ts");
  assert.throws(() => checkHeroismRules(withShaman({ stage: "nowhere" })), /stage "nowhere"/);
  assert.throws(() => checkHeroismRules(withShaman({ health: 0 })), /health/);
});
```

Rename the fourth test once Step 1 has read the attribute ("Exhaustion survives death" or "… goes at death"); its assertion reads the
attribute, so it holds either way, and the name records the answer.

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-heroism.test.ts`. Expected: FAIL (`heroism` is no mechanic kind).

- [ ] **Step 4: Write the data**

`providers.ts`: `export const HEROISM = 32182, EXHAUSTION = 57723, SATED = 57724;` with the comment citing SHA l.43, l.60, l.881–907.
`tools/character-data.ts` after Task 23's line: `for (const id of [HEROISM, EXHAUSTION, SATED]) castIds.add(id);` with the comment "S5b Task
24: Heroism's rule casts them (heroism.ts)". Run `node tools/character-data.ts`.

- [ ] **Step 5: Write the rule**

`playbook.ts` `Mechanic`: after `power?`:

```ts
  /** heroism: the stage at whose first moment it is cast; absent: the pull. */
  stage?: string;
  /** heroism: cast once the boss's health is at or below this percent (1–99); absent: no health condition. */
  health?: number;
```

`boss.ts` `MechanicDef`: `| { rule: "heroism"; icon: string; label: Words }` with the doc "Heroism (heroism.ts): engine-wide, merged into
every module (bosses/index.ts)".

Create `src/engine/heroism.ts`:

```ts
// Heroism as a playbook rule (stage S5b, spec "S5b": "Bloodlust/Heroism is a playbook rule, with its timing set by the owner"): an
// engine-wide mechanic kind every boss module carries (bosses/index.ts), fired by the raid buff system (raidBuffs.ts).
// Heroism 32182 (spell_sha_heroism SHA l.881–907): TARGET_UNIT_CASTER_AREA_RAID within 100 yd; the targets holding Exhaustion 57723 or
// Sated 57724 removed (l.891–895); each target hit casts Exhaustion at itself (l.897–901). The raid is Alliance (Looks.ts CLASS_RACES).

import type { MechanicDef } from "./boss.ts";
import type { Mechanic, Playbook } from "./playbook.ts";
import type { Unit, World } from "./types.ts";
import { isHeroic } from "./types.ts";
import { inWorld } from "./world.ts";
import { EXHAUSTION, HEROISM, SATED } from "./character/providers.ts";
import { applyAura } from "./spells/auras.ts";
import { spellInfo } from "./spells/data.ts";
import { unitRng } from "./rng.ts";
import { dist3 } from "./geometry.ts";

export const RAID_MECHANICS: Readonly<Record<string, MechanicDef>> = {
  heroism: {
    rule: "heroism", icon: "heroism",
    label: {
      enGB: "{spell:32182}: a living shaman of these slots casts it once per attempt, at the pull or at the rule's stage or boss health, on every raid member within 100 yd without {spell:57723}.",
      deDE: "{spell:32182}: Ein lebender Schamane dieser Gruppen wirkt ihn einmal pro Versuch, beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, auf jedes Schlachtzugsmitglied in 100 m ohne {spell:57723}.",
    },
  },
};

/** Throws on a heroism rule that cannot fire as written: a stage the playbook lacks, a health outside 1–99 (buildScenario). */
export function checkHeroismRules(book: Playbook): void {
  for (const rule of book.mechanics ?? []) {
    if (rule.kind !== "heroism") continue;
    if (rule.stage !== undefined && !book.phases.some((p) => p.id === rule.stage)) throw new Error(`the playbook "${book.boss}": heroism rule ${rule.id}: no stage "${rule.stage}"`);
    if (rule.health !== undefined && !(rule.health >= 1 && rule.health <= 99)) throw new Error(`the playbook "${book.boss}": heroism rule ${rule.id}: health must be 1–99`);
  }
}

/** The rule's caster: the first living shaman of its slots (raid order) whose Heroism is ready (its 300 s recovery, Spell.dbc). */
function casterOf(world: World, rule: Mechanic): Unit | undefined {
  const run = world.run!;
  return inWorld(world).find((u) => u.kind === "player" && u.cls === "shaman" && u.alive && rule.slots.includes(run.slotOf[u.id] ?? "")
    && (run.heroismReady?.[u.id] ?? 0) <= world.time);
}

/**
 * The heroism rules at this step: each fires once per attempt when the boss is engaged and its conditions hold. Its targets: the living
 * raid members within 100 yd of the caster (3D, TARGET_UNIT_CASTER_AREA_RAID) without Exhaustion or Sated (UnitAuraCheck, SHA l.893–894).
 * Each gets Heroism in its cast list for 40 s (a received buff: the sheet's haste, raidBuffs.ts) and Exhaustion as its own held aura.
 * Returns whether a cast list changed (the system remaps).
 */
export function heroismRules(world: World): boolean {
  const run = world.run!, b = run.buffs!;
  const boss = inWorld(world).find((u) => u.kind === "boss");
  if (world.combatStart === null || !boss?.alive) return false;
  const heroic = isHeroic(world);
  let changed = false;
  for (const rule of world.playbook?.mechanics ?? []) {
    if (rule.kind !== "heroism" || run.heroism?.[rule.id] !== undefined) continue;
    if (rule.difficulty && (rule.difficulty === "heroic") !== heroic) continue;
    if (rule.stage !== undefined && run.stage !== rule.stage) continue;
    if (rule.health !== undefined && boss.hp * 100 > rule.health * boss.maxHp) continue;
    const caster = casterOf(world, rule);
    if (!caster) continue;
    const info = spellInfo(HEROISM), radius = info.effects[0]!.radius;
    for (const u of inWorld(world)) {
      if (u.kind !== "player" || !u.alive || dist3(u.pos, u.z, caster.pos, caster.z) > radius) continue;
      if (u.auras.some((a) => a.spell === EXHAUSTION || a.spell === SATED)) continue;
      const list = (b.cast[u.id] ??= []).filter((r) => r.spell !== HEROISM);
      list.push({ spell: HEROISM, from: caster.id, at: world.time, until: world.time + info.cast.duration });
      b.cast[u.id] = list;
      applyAura(world, u, u, spellInfo(EXHAUSTION), world.time, unitRng(world, u));
    }
    (run.heroism ??= {})[rule.id] = world.time;
    (run.heroismReady ??= {})[caster.id] = world.time + info.cast.recovery;
    changed = true;
  }
  return changed;
}
```

(`dist3`, `info.effects[0].radius` and `info.cast.duration` / `recovery` follow geometry.ts and the record's fields; the test's numbers
come from Step 1.) `types.ts` `RunState`: `/** The heroism rules fired (rule id → ms) and each shaman's next ready Heroism (heroism.ts). */
heroism?: Record<string, number>; heroismReady?: Record<number, number>;`.

`bosses/index.ts` l.10: every module carries the engine-wide kinds (a module's own kind of the same id wins) and Heroism's icon:

```ts
const withRaidRules = (m: BossModule): BossModule => ({ ...m, mechanics: { ...RAID_MECHANICS, ...m.mechanics }, show: { ...m.show, icons: { heroism: HEROISM, ...m.show.icons } } });
export const BOSSES: Readonly<Record<string, BossModule>> = Object.fromEntries(Object.entries({ marrowgar, deathwhisper, saurfang, dummy }).map(([k, m]) => [k, withRaidRules(m)]));
```

`director.ts` l.246–247, after `if (!def) throw …`: `if (def.rule === "heroism") continue; // cast by the raid buff system (heroism.ts); it moves nobody`.
Check every other `def.rule` switch (`grep -n "def.rule ===" src/engine src/tactics`) handles an unknown rule by skipping; add the same
`continue` where one would throw or move a bot.

`scenario.ts`: `checkHeroismRules(book);` after `checkRaidBuffs(book);`.

`raidBuffs.ts`:
- `raidProvisions`: each shaman gives the Heroism provision, so `offersTo` finds it:
  `if (u.cls === "shaman") out.push({ spell: HEROISM, via: HEROISM, kind: "cast", reach: "raid", effects: recordOf(HEROISM)!.effects.map((e) => ({ i: e.i, radius: e.radius })), duration: recordOf(HEROISM)!.cast!.duration, source: "hand", script: "spell_sha_heroism (SHA l.881–907): the playbook's heroism rule (heroism.ts)", owner: u.id, amounts: castAmounts(u.sheet, HEROISM), fixed: false });`
  (a shaman is never a runner: no KITS entry).
- the system (l.359–372): after the expiry loop, `if (heroismRules(world)) changed = true;`; and a `b.dirty` flag (set by Tasks 27–28's
  rates) counts as changed and is cleared after the remap.

`received.ts` BUILT_SCRIPTS: `spell_sha_heroism: "OnObjectAreaTargetSelect and AfterHit: heroism.ts heroismRules (the targets, Exhaustion)",`.

- [ ] **Step 6: Run the tests and the gates**

`node --test tests/engine-heroism.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no golden playbook has
the rule; the registry's merge changes no run).

- [ ] **Step 7: Stage**

`git add src/engine/boss.ts src/engine/playbook.ts src/engine/heroism.ts src/engine/bosses/index.ts src/engine/director.ts src/engine/raidBuffs.ts src/engine/types.ts src/engine/scenario.ts src/engine/character/providers.ts src/engine/character/received.ts tools/character-data.ts tests/engine-heroism.test.ts`

---

### Task 25: A received buff's proc takes its provider as caster

The S5a3 gap (night report "Gaps"): `candidatesOf` (procs.ts l.117–130) gives a sheet aura its holder as caster, also for a received buff,
whose caster is its provider (`Received.from`). Focus Magic's script reads `GetCaster()` (MAG l.597–606). `ProcCall` gets the caster. No
golden run changes: Moonkin Aura's proc never fires (chance 0) and Sanctuary's hooks read the holder.

**Files:**
- Modify: `src/engine/spells/procs.ts:117-130`, the place that builds a `ProcCall` from a `Candidate`
- Modify: `src/engine/spells/hooks.ts:41-52` (`ProcCall.caster`)
- Test: `tests/engine-received-procs.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
// S5b Task 25: a received buff's proc candidate has its provider as caster (Aura::GetCaster); the holder's own passives keep the holder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { candidatesOf } from "../src/engine/spells/procs.ts";
import type { Playbook } from "../src/engine/playbook.ts";

test("Moonkin Aura 24907 on Khaonan: its candidate's caster is Yegos; Khaonan's own talents keep him", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const { world } = buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const khaonan = world.units.find((u) => u.name === "Khaonan")!, yegos = world.units.find((u) => u.name === "Yegos")!;
  const cands = candidatesOf(world, khaonan);
  assert.equal(cands.find((c) => c.spell === 24907)!.caster, yegos);
  for (const c of cands.filter((x) => !khaonan.received!.some((r) => r.spell === x.spell))) assert.equal(c.caster, c.held ? world.units[c.held.source] : khaonan);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-received-procs.test.ts`. Expected: FAIL (the caster is Khaonan).

- [ ] **Step 3: Write it**

procs.ts l.121:

```ts
    // A received buff (character/received.ts) is its provider's aura on the holder: Aura::GetCaster is the provider (S5b; the S5a3 gap).
    const from = holder.received?.find((r) => r.spell === spell)?.from;
    if (record && entry) out.push({ holder, spell, record, held: null, key: passiveKey(spell), entry, caster: from != null ? world.units[from]! : holder });
```

hooks.ts `ProcCall`: `/** Aura::GetCaster: the held aura's source, a received buff's provider, else the holder. */ caster: Unit;` and set
it from the candidate where the call is built (`grep -n "amount(i" src/engine/spells/procs.ts` finds it).

- [ ] **Step 4: Run the tests and the gates**

`node --test tests/engine-received-procs.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

- [ ] **Step 5: Stage**

`git add src/engine/spells/procs.ts src/engine/spells/hooks.ts tests/engine-received-procs.test.ts`

---

### Task 26: Blessing of Sanctuary's energize for a mana runner

The S5a3 gap: Sanctuary's HandleProc casts 57319 at the target (PAL l.591–595); CheckProc needs mana (l.586–589); the proc's hit mask is
dodge, parry or block (112, SP l.305, l.336; update l.673, l.1327). With the playbook's blessings (Task 22) the owner can give Khaonan or
Almaamanar Sanctuary. No golden run changes (one paladin's Sanctuary reaches no mana runner).

**Files:**
- Modify: `src/engine/spells/scripts/paladin.ts:40-60`, `src/engine/spells/scripts/casts.ts:96`
- Modify: `src/engine/character/received.ts:50-56` (PROC_BUILT for 20911 and 25899 goes)
- Test: `tests/engine-sanctuary-energize.test.ts`

- [ ] **Step 1: Read**

`node tools/spell-dump.ts 57319`: its effect (expected ENERGIZE_PCT 137 of mana, 2 %? record it) and 20911's procFlags (`recordOf(20911)`):
which TAKEN flags (melee auto attack, melee spell class) it holds.

- [ ] **Step 2: Write the failing test**

```ts
// S5b Task 26: Blessing of Sanctuary's energize 57319 on a mana runner (PAL l.586–595): Khaonan, given the small Sanctuary by the playbook,
// dodges a blow and gains its mana.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { procModelMelee, procModuleHit } from "../src/engine/spells/procs.ts";
import type { Playbook } from "../src/engine/playbook.ts";

test("Khaonan under Sanctuary: a dodged blow gives 57319's mana; a hit does not (hit mask 112)", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "sanctuary" } } } };
  const { world } = buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const khaonan = world.units.find((u) => u.name === "Khaonan")!, boss = world.units.find((u) => u.kind === "boss")!;
  assert.ok(khaonan.received!.some((r) => r.spell === 20911));
  khaonan.power = 1000;
  // A melee-class module spell of the boss (Saber Lash: TAKEN_SPELL_MELEE_DMG_CLASS), dodged, then hit. If Step 1 found 20911's procFlags
  // without that flag, use the flag it holds (a white swing: procModelMelee) and say so in the report.
  const saberLash = moduleSpellInfo(MARROWGAR.spells.saberLash);
  procModuleHit(world, boss, khaonan, saberLash, { damage: 0, absorbed: 0, periodic: false, result: "dodge" }, world.time);
  const gain = Math.trunc((khaonan.maxPower! * ENERGIZE_PCT) / 100); // ENERGIZE_PCT: 57319's effect 0, Step 1's reading
  assert.equal(khaonan.power, 1000 + gain);
  procModuleHit(world, boss, khaonan, saberLash, { damage: 100, absorbed: 0, periodic: false, result: "hit" }, world.time + 1);
  assert.equal(khaonan.power, 1000 + gain, "a hit is no dodge, parry or block (hit mask 112)");
});
```

with the imports `moduleSpellInfo` (spells/data.ts, as procs.ts uses it) and `MARROWGAR` (bosses/marrowgar), and `const ENERGIZE_PCT =
<57319's effect 0 points>;` written from Step 1. If the module's spell constant is named otherwise, use its name.

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-sanctuary-energize.test.ts`. Expected: FAIL (the build throws "Blessing of Sanctuary's energize 57319 on a
mana runner (PAL l.591–595) is not built").

- [ ] **Step 4: Write it**

paladin.ts Sanctuary's `effectProc[0]`:

```ts
    0: (c) => {
      // A model unit keeps no power (decision 5): nothing. A mana runner casts the energize at itself, triggered (PAL l.593–594).
      if (casterState(c.holder) !== undefined) castTriggered(c.world, c.holder, c.holder, SANCTUARY_ENERGIZE, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
```

with `const SANCTUARY_ENERGIZE = 57319;` and the comment block above it updated (the energize is built). casts.ts:
`spell_pal_blessing_of_sanctuary: [57319],` (its comment: "the energize, PAL l.593–594"). received.ts: delete PROC_BUILT's 20911/25899
entry and its doc's sentence on the gap; if PROC_BUILT is empty, `checkReceivable` keeps the lookup with an empty table (Task 27 adds Focus
Magic). Run `node tools/character-data.ts`.

- [ ] **Step 5: Run the tests and the gates**

`node --test tests/engine-sanctuary-energize.test.ts tests/engine-raid-blessings.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical).

- [ ] **Step 6: Stage**

`git add src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/character/received.ts tests/engine-sanctuary-energize.test.ts`

---

### Task 27: Focus Magic (behind `s5b: ["extras"]`)

Focus Magic 54646 (single ally, not the mage; MOD_SPELL_CRIT_CHANCE +3; 30 min): its holder's spell crits (SP l.639: hit mask 2, update
l.871) make it cast 54648 at the mage (spell_mage_focus_magic MAG l.582–622: CheckProc the caster lives, l.597–606; HandleProc
l.608–616). The target is the playbook's (`buffs.focusMagic[mage]`); absent, mod-playerbots' choice (CastFocusMagicOnPartyAction::GetTarget,
PB Ai/Class/Mage/MageActions.cpp l.113–150): in the group's order, skipping the mage, the dead, those farther than SpellDistance and those
already holding it, the first other mage; else the first caster damage dealer; else the first healer; else the first member. In the
default raid: Stellena (the first caster damage dealer). The mage is the provider in the received set (a `cast` provision of reach raid with
one effect, held by the target only).
- A **runner** target: the real proc through Task 25 (its candidate's caster is the mage).
- A **model** target [I]: it casts every `MODEL_CAST_MS` (2.5 s) and crits by its sheet's spell crit: each step rolls
  `min(1, step / 2500) × spellCrit / 100`, and a hit gives the mage 54648 (10 s) through `applyAura` (Question 2).

**Files:**
- Modify: `src/engine/raidChoices.ts` (`focusMagic` in the check; `focusMagicTargetOf`)
- Modify: `src/engine/raidBuffs.ts` (the provision and the cast entry at the build)
- Modify: `src/engine/modelProcs.ts` (`focusMagicRate`), the system's call
- Modify: `src/engine/spells/scripts/mage.ts`, `scripts/casts.ts`; `src/engine/character/received.ts` (PROC_BUILT for 54646)
- Modify: `src/engine/character/providers.ts:79-84` (DEFERRED's reasons), `tools/character-data.ts` (54648)
- Test: `tests/engine-raid-extras.test.ts` (created here; Tasks 28–29 add to it)

- [ ] **Step 1: Read**

1. PB `PlayerbotAI::IsCaster`, `IsDps`, `IsHeal` (PB Bot/PlayerbotAI.cpp): by class and spec; map them onto our `cls` and `role`
   (expected: a caster is a priest, mage, warlock, an elemental or restoration shaman, a balance or restoration druid; a dps is not a tank
   or a healer). `Playerbots.SpellDistance` (playerbots.conf, read one key as parity-drive.ts readConfig does, or PB's config default).
2. GroupReference order: the raid's member order (our raid order, unit id), as S5a3's blessing planner reads it.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-raid-extras.test.ts`:

```ts
// S5b Tasks 27–29: Focus Magic, Renewed Hope, Inspiration, Fel Intelligence in the default raid (behind s5b: ["extras"] until Task 32).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { focusMagicTargetOf } from "../src/engine/raidChoices.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const build = (book: Playbook) => buildScenario({ playbook: book, start: "pull", difficulty: "10n", seed: 1, s5b: ["extras"] });
const unit = (world: ReturnType<typeof build>["world"], name: string) => world.units.find((u) => u.name === name)!;

test("Focus Magic's default target is mod-playerbots' (MageActions.cpp l.113–150): Stellena, the first caster damage dealer", () => {
  assert.equal(focusMagicTargetOf(DEFAULT_RAID, "Almaamanar"), "Stellena");
  const two = [...DEFAULT_RAID.filter((m) => m.name !== "Teresa"), { name: "Teresa", cls: "mage", role: "ranged" as const }];
  assert.equal(focusMagicTargetOf(two, "Almaamanar"), "Teresa", "another mage first");
});

test("Stellena holds 54646 from Almaamanar (+3 % spell crit in her sheet); nobody else does", () => {
  const { world } = build(golden());
  const al = unit(world, "Almaamanar");
  for (const u of world.units.filter((x) => x.kind === "player")) assert.equal(u.received!.some((r) => r.spell === 54646 && r.from === al.id), u.name === "Stellena", u.name);
});

test("a model target's rate [I]: Almaamanar holds 54648 at times in a minute of the fight", () => {
  const { world, systems } = build(golden());
  run(world, systems, (world.combatStart ?? 0) + 60000);
  assert.ok(world.events.some((e) => e.e === "aura" && e.spell === 54648 && e.unit === unit(world, "Almaamanar").id));
});

test("the playbook's target: a runner (Khaonan) procs it for real (MAG l.597–616, Task 25's caster)", () => {
  const book = golden();
  book.buffs = { focusMagic: { Almaamanar: "Khaonan" } };
  const { world, systems } = build(book);
  run(world, systems, (world.combatStart ?? 0) + 120000);
  const al = unit(world, "Almaamanar");
  assert.ok(unit(world, "Khaonan").received!.some((r) => r.spell === 54646 && r.from === al.id) || !unit(world, "Khaonan").alive);
  assert.ok(world.events.some((e) => e.e === "aura" && e.spell === 54648 && e.unit === al.id), "Khaonan's critical heals");
});

test("refused: Focus Magic of a non-mage, on the mage itself, on someone not in the raid", async () => {
  const { raidBuffsProblem } = await import("../src/engine/raidChoices.ts");
  const p = (f: Record<string, string>) => raidBuffsProblem({ ...golden(), buffs: { focusMagic: f } }, DEFAULT_RAID);
  assert.match(p({ Valdris: "Khaonan" })!, /Valdris.*not a mage/);
  assert.match(p({ Almaamanar: "Almaamanar" })!, /itself/);
  assert.match(p({ Almaamanar: "Nobody" })!, /Nobody.*not in the raid/);
});
```

(Khaonan's heals are spells with the magic damage class; 54646's procFlags 87040 = DONE_SPELL_MAGIC_DMG_CLASS_POS | NEG | DONE_PERIODIC?
Read it in Step 1 and, if a heal cannot proc it, change the fourth test's runner to Almaamanar's own target choice that crits with
damage: say so in the report.)

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-raid-extras.test.ts`. Expected: FAIL.

- [ ] **Step 4: Write it**

`raidChoices.ts`:

```ts
/** PlayerbotAI::IsCaster / IsDps / IsHeal by our class and role (Step 1's reading of PB Bot/PlayerbotAI.cpp). */
const isCaster = (m: RaidMember) => ["priest", "mage", "warlock"].includes(m.cls) || (m.cls === "shaman" && m.role !== "melee") || (m.cls === "druid" && (m.role === "ranged" || m.role === "healer"));
const isDps = (m: RaidMember) => m.role !== "tank" && m.role !== "healer";
/**
 * The member a mage's Focus Magic is on without the playbook's choice: CastFocusMagicOnPartyAction::GetTarget (PB
 * Ai/Class/Mage/MageActions.cpp l.113–150) in the raid's order: another mage, else the first caster damage dealer, else the first healer,
 * else the first member. At the build everyone stands at the entrance, within SpellDistance; the dead and holders are none yet.
 */
export function focusMagicTargetOf(raid: readonly RaidMember[], mage: string): string | undefined {
  const others = raid.filter((m) => m.name !== mage);
  return (others.find((m) => m.cls === "mage") ?? others.find((m) => isCaster(m) && isDps(m)) ?? others.find((m) => m.role === "healer") ?? others[0])?.name;
}
```

and in `raidBuffsProblem`:

```ts
  for (const [who, target] of Object.entries((b["focusMagic"] ?? {}) as Record<string, unknown>)) {
    if (member(who)?.cls !== "mage") return `buffs.focusMagic: ${who} is not a mage of the raid`;
    if (typeof target !== "string" || !member(target)) return `buffs.focusMagic.${who}: ${JSON.stringify(target)} is not in the raid`;
    if (target === who) return `buffs.focusMagic.${who}: Focus Magic cannot be cast on the mage itself`;
  }
```

`raidBuffs.ts`: in `raidProvisions`, for a mage whose spec defers 54646 (`deferredOf(key).some((d) => d.spell === FOCUS_MAGIC)`) and with
`s5b.includes("extras")`: a provision `{ spell: 54646, via: 54646, kind: "cast", reach: "raid", effects: [{ i: 0, radius: 0 }], duration:
<54646's duration>, source: "hand", script: "spell_mage_focus_magic (MAG l.582–622)", single: true, owner, amounts, fixed: false }`. Not a
runner's fixed share: Almaamanar's kit does not cast it, and the provision is the playbook's, so `raidProvisions` adds it after the table's
loop without the FIXED_SHARE check. In `initRaidBuffs`, after `assignBlessings`: each such mage's target (the playbook's, else
`focusMagicTargetOf(raidOf(book), mage.name)`) gets `{ spell: 54646, from: mage.id, at: world.time }` in its cast list. The `isCast` filter of
`initRaidBuffs` (l.344) leaves `single` provisions out of everyone's list (it pushes kind "cast" by reach): add `&& !p.single`.

`scripts/mage.ts`:

```ts
// 54646 Focus Magic on its target (spell_mage_focus_magic MAG l.582–622; S5b): CheckProc, its caster (the mage) lives (l.597–606);
// HandleProc, PreventDefaultAction and the target casts 54648 at the mage, triggered (l.608–616).
auraScripts["spell_mage_focus_magic"] = {
  checkProc: (c) => c.caster !== c.holder && c.caster.alive,
  effectProc: { 0: (c) => { castTriggered(c.world, c.holder, c.caster, FOCUS_MAGIC_PROC, c.ev.at, { triggeredBy: c.spell }); return "prevent"; } },
  casts: SCRIPT_CASTS.spell_mage_focus_magic,
};
```

with `const FOCUS_MAGIC_PROC = 54648;` and `casts.ts` `spell_mage_focus_magic: [54648],`. received.ts PROC_BUILT: `54646: () => null`
(built: its script, Task 25's caster). Run `node tools/character-data.ts`.

`modelProcs.ts`:

```ts
/** [I] A model caster's cast interval (ms): a 2.5 s cast, the guides' Shadow Bolt / Greater Heal; used where a model's casts are rolled. */
export const MODEL_CAST_MS = 2500;
/**
 * [I] Focus Magic on a model target (Question 2): each step the target, alive and in the fight, crits a cast with
 * min(1, step / MODEL_CAST_MS) × its sheet's spell crit / 100; a crit gives the mage 54648 (MAG l.608–616) through applyAura.
 * Returns nothing; the mage's held aura is the runner's (castSpeedOf, the crit chance), not a received buff.
 */
export function focusMagicRate(world: World): void {
  if (world.combatStart === null) return;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || casterState(u)) continue;
    const fm = u.received?.find((r) => r.spell === 54646 && r.from !== null);
    const mage = fm && world.units[fm.from!];
    if (!mage?.alive) continue;
    if (unitRng(world, u).next() >= Math.min(1, world.step / MODEL_CAST_MS) * (u.sheet!.spellCrit / 100)) continue;
    applyAura(world, u, mage, spellInfo(54648), world.time, unitRng(world, u));
  }
}
```

modelProcs.ts's imports grow by `inWorld` (world.ts), `casterState` (spells/state.ts), `applyAura` (spells/auras.ts) and `spellInfo`
(spells/data.ts). The raid buff system calls `focusMagicRate(world)` first in each step (before its early return), when `b.s5b.includes("extras")`.
DEFERRED's 54646 reason becomes "Focus Magic: the playbook's target (raidBuffs.ts, S5b Task 27)".

- [ ] **Step 5: Run the tests and the gates**

`node --test tests/engine-raid-extras.test.ts tests/engine-received-procs.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical: the option is off).

- [ ] **Step 6: Stage**

`git add src/engine/raidChoices.ts src/engine/raidBuffs.ts src/engine/modelProcs.ts src/engine/spells/scripts/mage.ts src/engine/spells/scripts/casts.ts src/engine/character/received.ts src/engine/character/providers.ts tools/character-data.ts tests/engine-raid-extras.test.ts`

---

### Task 28: Renewed Hope and Inspiration, a model priest's procs (behind `extras`)

[Fable, 2 Dec 2026: "a model healer's proc rate".] Stalorent's talents (characters.json, read 5 Dec 2026):
- Renewed Hope 57472: PROC_TRIGGER_SPELL 63944 on a Power Word: Shield cast (family mask [1,0,0]), 15 s cooldown (spell_proc). 63944: a
  raid cast within 100 yd (TARGET_UNIT_CASTER_AREA_RAID), 60 s, DUMMY with spell_gen_damage_reduction_aura: each target casts Damage
  Reduction 68066 at itself (GEN l.2722–2738), the same 68066 Sanctuary brings (raidBuffs.ts sanctuaryCompanions, one at a time).
- Inspiration 15363: on a critical heal (hit mask 2) of its family mask, 15359 on the healed target: MOD_DAMAGE_PERCENT_TAKEN −10
  physical, 15 s.

The rates [I] (Question 4): Renewed Hope, the guide's discipline priest shields at least every `SHIELD_MS` = 6 s (each step rolls
`step / SHIELD_MS`, the 15 s cooldown honoured); Inspiration, every model heal step rolls `min(1, seconds × 1000 / MODEL_CAST_MS) × spell
crit / 100` for the step's heal target (bots.ts l.476–480). Both are up from the pull for Renewed Hope (the spec: "They are up from the pull";
the raid is shielded before it) and from the first crit for Inspiration. Both are cast buffs with `until` (S5a3 Task 12's lists).

**Files:**
- Modify: `src/engine/modelProcs.ts` (`priestRates`, `modelHeal`), `src/engine/bots.ts:480` (the model heal's hook)
- Modify: `src/engine/raidBuffs.ts` (the provisions; Renewed Hope at the build; `sanctuaryCompanions` → `damageReductionOf` with 63944)
- Modify: `src/engine/character/providers.ts` (DEFERRED's reasons; `RENEWED_HOPE_BUFF = 63944`, `INSPIRATION = 15359`)
- Test: `tests/engine-raid-extras.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/engine-raid-extras.test.ts`:

```ts
test("Renewed Hope from Stalorent: every member within 100 yd holds 63944 and Damage Reduction 68066 from the pull (GEN l.2722–2726)", () => {
  const { world } = build(golden());
  const st = unit(world, "Stalorent");
  for (const u of world.units.filter((x) => x.kind === "player")) {
    assert.ok(u.received!.some((r) => r.spell === 63944 && r.from === st.id), u.name);
    assert.equal(u.received!.filter((r) => r.spell === 68066).length, 1, `${u.name}: one Damage Reduction (Durgur's Sanctuary brings the same)`);
  }
});

test("Renewed Hope ends 60 s after Stalorent's death (no more shields); its 68066 with it unless Sanctuary holds (GEN l.2728–2738)", async () => {
  const { kill } = await import("../src/engine/combat.ts");
  const { world, systems } = build(golden());
  run(world, systems, (world.combatStart ?? 0) + 2000);
  kill(world, unit(world, "Stalorent"));
  run(world, systems, world.time + 61000);
  assert.ok(!unit(world, "Valdris").received!.some((r) => r.spell === 63944 || r.spell === 68066));
  assert.ok(unit(world, "Durgur").received!.some((r) => r.spell === 68066), "Sanctuary's");
});

test("Inspiration [I]: members Stalorent heals hold 15359 from him at times in two minutes", () => {
  const { world, systems } = build(golden());
  run(world, systems, (world.combatStart ?? 0) + 120000);
  assert.ok(world.events.some((e) => e.e === "received" && e.spell === 15359 && e.on));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-raid-extras.test.ts`. Expected: the three new tests FAIL.

- [ ] **Step 3: Write it**

providers.ts DEFERRED: 63944 and 15359's reasons become "a model priest's proc rate (modelProcs.ts, S5b Task 28) [Fable, 2 Dec 2026]";
`export const RENEWED_HOPE_BUFF = 63944, INSPIRATION = 15359;`.

raidBuffs.ts `raidProvisions` (with `extras`), for each priest whose spec defers them:

```ts
      // Renewed Hope's raid cast and Inspiration's single one, from a model priest's rates (modelProcs.ts) [Fable, 2 Dec 2026].
      for (const d of deferredOf(key).filter((x) => x.spell === RENEWED_HOPE_BUFF || x.spell === INSPIRATION)) {
        if (runner) throw new Error(`${u.name}: a runner priest's ${d.spell} is not built (no priest kit)`);
        const rec = recordOf(d.spell)!;
        out.push({ spell: d.spell, via: d.via, kind: "cast", reach: "raid", effects: rec.effects.map((e) => ({ i: e.i, radius: e.radius })), duration: rec.cast!.duration,
          source: "proc", owner: u.id, amounts: castAmounts(u.sheet, d.spell), fixed: false, ...(d.spell === INSPIRATION ? { single: true as const } : {}) });
      }
```

Renewed Hope is `kind: "cast"` and must not join everyone's list at the build by `initRaidBuffs`' generic push (its arrival is the rate's):
add `&& p.spell !== RENEWED_HOPE_BUFF` there and give it at the build through `renewedHopeFrom(world, priest)` (the same function the rate
calls):

```ts
/** A priest's Renewed Hope cast (57472's trigger): the living raid members within 63944's radius get it for its duration, replacing his older one. */
export function renewedHopeFrom(world: World, priest: Unit): void {
  const b = world.run!.buffs!, rec = recordOf(RENEWED_HOPE_BUFF)!;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || dist3(u.pos, u.z, priest.pos, priest.z) > rec.effects[0]!.radius) continue;
    b.cast[u.id] = [...(b.cast[u.id] ?? []).filter((r) => !(r.spell === RENEWED_HOPE_BUFF && r.from === priest.id)),
      { spell: RENEWED_HOPE_BUFF, from: priest.id, at: world.time, until: world.time + rec.cast!.duration }];
  }
  b.dirty = true;
}
```

A cast entry with `until` set from the start runs out by the system's expiry loop; its provider's death sets no shorter `until` (unitDied
skips an entry with `until`), so Renewed Hope lasts its 60 s after the last shield.

`sanctuaryCompanions` → `damageReductionOf` (rename it and its call): the receiver's own 68066 comes with a received Sanctuary **or** Renewed
Hope 63944 (GEN l.2706–2745: the script is on both), one at a time; 67480 only with Sanctuary.

modelProcs.ts:

```ts
/** [I] A discipline priest's shield interval (ms): Renewed Hope's trigger (Question 4). */
export const SHIELD_MS = 6000;
/** [I] Each step a living model priest with Renewed Hope (57472) in the fight shields with step / SHIELD_MS, honouring the 15 s cooldown (spell_proc). */
export function priestRates(world: World): void {
  if (world.combatStart === null) return;
  const run = world.run!;
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || u.cls !== "priest" || !u.alive || casterState(u) || !u.sheet!.auras.includes(57472)) continue;
    if ((run.renewedHopeReady?.[u.id] ?? 0) > world.time) continue;
    if (unitRng(world, u).next() >= world.step / SHIELD_MS) continue;
    renewedHopeFrom(world, u);
    (run.renewedHopeReady ??= {})[u.id] = world.time + 15000;
  }
}
/** [I] A model healer's heal step (bots.ts): Inspiration (15363) on the healed target at the cast rate times its spell crit. */
export function modelHeal(world: World, healer: Unit, target: Unit, seconds: number): void {
  const b = world.run?.buffs;
  if (!b?.s5b.includes("extras") || !healer.sheet!.auras.includes(15363)) return;
  if (unitRng(world, healer).next() >= Math.min(1, (seconds * 1000) / MODEL_CAST_MS) * (healer.sheet!.spellCrit / 100)) return;
  const rec = recordOf(INSPIRATION)!;
  b.cast[target.id] = [...(b.cast[target.id] ?? []).filter((r) => !(r.spell === INSPIRATION && r.from === healer.id)),
    { spell: INSPIRATION, from: healer.id, at: world.time, until: world.time + rec.cast!.duration }];
  b.dirty = true;
}
```

(`renewedHopeReady` joins `RunState` beside `heroismReady`. The talent ids are characters.json's: if the premade holds another rank, read
it from the talent list and name it.) bots.ts after the model heal (l.480's `heal(…)`): `modelHeal(world, bot, hurt, seconds);`. The system
calls `priestRates(world)` beside `focusMagicRate` when `extras` is on. `initRaidBuffs` calls `renewedHopeFrom(world, priest)` for each
priest with the provision, after the cast lists and before the first `remap`.

- [ ] **Step 4: Run the tests and the gates**

`node --test tests/engine-raid-extras.test.ts tests/engine-raid-blessings.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts` (identical).

- [ ] **Step 5: Stage**

`git add src/engine/modelProcs.ts src/engine/bots.ts src/engine/raidBuffs.ts src/engine/types.ts src/engine/character/providers.ts tests/engine-raid-extras.test.ts`

---

### Task 29: Fel Intelligence (behind `extras`)

The felhunter's party aura 57567 (SPELL_EFFECT_APPLY_AREA_AURA_PARTY 65, 100 yd: intellect +48, spirit +64; group 1124 with Arcane
Brilliance and 1125 with Divine Spirit, both rule 3: only the highest counts). An affliction warlock bot summons the felhunter (PB
Bot/Factory/AiFactory.cpp l.559–560; PlayerbotFactory.cpp l.3668 teaches 691); the pet goes at its owner's death (RemovePet, PL
l.1102–1103). [I] The pet stands where its warlock stands, so the warlock is the area's owner. In the default raid it adds nothing to the
sheets (Arcane Brilliance's 60 and Prayer of Spirit's 80 are higher) but is held and logged.

**Files:**
- Modify: `src/engine/character/providers.ts:71-77` (a hand provider by spec: `keys`), `tools/character-data.ts:1062` (the condition)
- Modify: `src/engine/raidBuffs.ts` (`extras` filter for 57567)
- Modify: `tests/engine-providers.test.ts` (Fable's list now holds Fel Intelligence), `tests/engine-raid-extras.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/engine-raid-extras.test.ts`:

```ts
test("Fel Intelligence from Stellena's felhunter [I at her place]: her subgroup within 100 yd holds 57567; it goes at her death (PL l.1102–1103)", async () => {
  const { kill } = await import("../src/engine/combat.ts");
  const { world, systems } = build(golden());
  const st = unit(world, "Stellena");
  for (const u of world.units.filter((x) => x.kind === "player")) assert.equal(u.received!.some((r) => r.spell === 57567 && r.from === st.id), u.group === st.group, u.name);
  kill(world, st);
  run(world, systems, world.time + 600);
  assert.ok(!world.units.some((u) => u.received?.some((r) => r.spell === 57567)));
});
```

and in `tests/engine-providers.test.ts`, `warlock:ranged`'s providers include `{ spell: 57567, kind: "area", reach: "party", source: "hand" }`;
the "Fable's list" test no longer prints Fel Intelligence as lacking.

- [ ] **Step 2: Run them to see them fail**

`node --test tests/engine-raid-extras.test.ts tests/engine-providers.test.ts`. Expected: FAIL.

- [ ] **Step 3: Write it**

providers.ts: `Provision` gets `/** A hand provider of these specs only (KITS keys), not by a talent. */ keys?: string[];` and HAND_PROVIDERS:

```ts
  { spell: 57567, via: 691, kind: "area", reach: "party", effects: [{ i: 0, radius: 100 }, { i: 1, radius: 100 }], duration: -1, source: "hand", keys: ["warlock:ranged"],
    script: "the felhunter's party aura (an affliction bot summons it, PB AiFactory.cpp l.559–560; PlayerbotFactory.cpp l.3668 teaches 691); [I] at its warlock's place; RemovePet at the owner's death (PL l.1102–1103)" },
```

character-data.ts l.1062: `for (const h of HAND_PROVIDERS) if (h.keys ? h.keys.includes(key) : s.talents.includes(h.via)) {`. Run
`node tools/character-data.ts`. raidBuffs.ts `raidProvisions`: skip 57567 unless `s5b.includes("extras")` (the table holds it from now on).

- [ ] **Step 4: Run the tests and the gates**

`node --test tests/engine-raid-extras.test.ts tests/engine-providers.test.ts tests/engine-raid-provisions.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

- [ ] **Step 5: Stage**

`git add src/engine/character/providers.ts tools/character-data.ts src/engine/raidBuffs.ts tests/engine-raid-extras.test.ts tests/engine-providers.test.ts`

---

### Task 30: The editor: raid buffs and the Heroism rule

[Owner: B.] The left column gets a section "Raid buffs" (after "Threat") with three rows: the blessings, the judgements, Focus Magic (each
with a summary: the planner's / the owner's). Selecting a row shows its view in the inspector (as `selectThreat`, TacticsPage.ts
l.294–298). The blessings view shows **each class of the raid with its members under it** [Fable, 3 Dec 2026]: per class, per paladin, a
select of the Greater Blessing (the planner's marked); under the class, per member, per paladin, a select of the small blessing (the
planner's, none, or one of the four). The judgements view: per paladin, Wisdom or Light. Focus Magic: per mage, its target. The Rules
section gets an "Add Heroism" button while the raid holds a shaman and no heroism rule exists; the rule's view adds its stage and health
fields and a remove button. Spell and class names come from Spell.dbc and ChrClasses.dbc; our own words are in labels.ts in enGB and deDE
and in docs/BROWSER-TEXT.md.

**Files:**
- Modify: `src/tactics/editing.ts` (pure helpers)
- Modify: `src/tactics/Editor.ts:79-101`, `src/tactics/TacticsPage.ts:244-298, 481` (`buffs` selection, `ruleLabel` for heroism)
- Modify: `src/tactics/Lists.ts:24-46, 140-155` (the section, the add button)
- Modify: `src/tactics/Inspector.ts:141-150, 281-312, 337-383` (`#renderBuffs`, the heroism fields, the raid edits keep `buffs` tidy)
- Modify: `src/tactics/labels.ts` (enGB and deDE), `src/tactics/pageSpells.ts:50-55`
- Modify: `docs/BROWSER-TEXT.md`
- Test: `tests/tactics-raid-buffs.test.ts`; `tests/tactics-labels.test.ts` (unchanged: it checks both locales' keys)

- [ ] **Step 1: Write the failing test**

Create `tests/tactics-raid-buffs.test.ts`:

```ts
// S5b Task 30: the editor's raid buff helpers (editing.ts): the view by class with members, the owner's overrides written and taken back,
// the field kept tidy when the raid changes, the Heroism rule added and removed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addHeroismRule, blessingView, removeRule, renameInBuffs, setGreater, setJudgement, setSmall, setFocusMagic, tidyBuffs } from "../src/tactics/editing.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const golden = () => ({ ...(JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook), raid: [...DEFAULT_RAID] });

test("the blessings by class, each with its members, the planner's choice and the owner's", () => {
  const book = golden();
  const view = blessingView(book);
  const dk = view.classes.find((c) => c.cls === "deathknight")!;
  assert.deepEqual(dk.members.map((m) => m.name), ["Valdris", "Kalexand"]);
  assert.deepEqual(dk.greater, [{ paladin: "Durgur", planner: "might", own: undefined }]);
  assert.deepEqual(dk.members[0]!.small, [{ paladin: "Durgur", planner: "kings", own: undefined }]);
  setGreater(book, "Durgur", "deathknight", "kings");
  assert.deepEqual(book.buffs, { blessings: { greater: { Durgur: { deathknight: "kings" } } } });
  setGreater(book, "Durgur", "deathknight", undefined);
  assert.equal(book.buffs, undefined, "taking the last override back removes the field");
  setSmall(book, "Valdris", "Durgur", "none");
  assert.deepEqual(book.buffs, { blessings: { small: { Valdris: { Durgur: "none" } } } });
});

test("judgements and Focus Magic: set, and the default written as absent", () => {
  const book = golden();
  setJudgement(book, "Durgur", "light");
  assert.deepEqual(book.buffs, { judgements: { Durgur: "light" } });
  setJudgement(book, "Durgur", "wisdom");
  assert.equal(book.buffs, undefined, "Wisdom is the default");
  setFocusMagic(book, "Almaamanar", "Yegos");
  assert.deepEqual(book.buffs, { focusMagic: { Almaamanar: "Yegos" } });
  setFocusMagic(book, "Almaamanar", "Stellena");
  assert.equal(book.buffs, undefined, "mod-playerbots' own target");
});

test("the raid changes: a renamed member keeps its entries, a removed or reclassed one loses them", () => {
  const book = golden();
  book.buffs = { blessings: { small: { Khaonan: { Durgur: "wisdom" } } }, judgements: { Durgur: "light" }, focusMagic: { Almaamanar: "Khaonan" } };
  renameInBuffs(book, "Khaonan", "Kha");
  assert.deepEqual(book.buffs.blessings!.small, { Kha: { Durgur: "wisdom" } });
  assert.equal(book.buffs.focusMagic!["Almaamanar"], "Kha");
  book.raid = book.raid!.map((m) => (m.name === "Durgur" ? { ...m, cls: "warrior" } : m));
  tidyBuffs(book);
  assert.deepEqual(book.buffs, { focusMagic: { Almaamanar: "Kha" } }, "Durgur is no paladin now");
});

test("the Heroism rule: added once with every slot, removed again", () => {
  const book = golden();
  const id = addHeroismRule(book);
  assert.deepEqual(book.mechanics!.find((m) => m.id === id), { id, kind: "heroism", slots: book.slots.map((s) => s.id) });
  assert.throws(() => addHeroismRule(book), /already/);
  removeRule(book, id);
  assert.ok(!book.mechanics!.some((m) => m.kind === "heroism"));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/tactics-raid-buffs.test.ts`. Expected: FAIL (the helpers do not exist).

- [ ] **Step 3: Write the helpers**

Append to `src/tactics/editing.ts` (imports: `planBlessings`, `planInputOf` from ../engine/blessingPlan.ts; `BLESSING_BY_NAME`,
`focusMagicTargetOf` from ../engine/raidChoices.ts; `BLESSING_SPELLS` from ../engine/character/providers.ts; `raidOf`, `DEFAULT_RAID`):

```ts
const NAME_OF: Readonly<Record<number, BlessingName>> = Object.fromEntries(Object.entries(BLESSING_BY_NAME).map(([n, c]) => [c, n])) as Record<number, BlessingName>;
const categoryOf = (spell: number): number => Number(Object.entries(BLESSING_SPELLS).find(([, s]) => [s.greater, s.small].includes(firstRankOf(spell)))![0]);

export interface BlessingChoice { paladin: string; planner: BlessingName | "none"; own: BlessingName | "none" | undefined }
/** The blessings as the editor shows them: each class of the raid with its members, the planner's choice and the owner's, per paladin. */
export function blessingView(book: Playbook): { paladins: string[]; classes: { cls: string; greater: BlessingChoice[]; members: { name: string; small: BlessingChoice[] }[] }[] } {
  const raid = book.raid ?? DEFAULT_RAID;
  const { members, paladins, renewedHope } = planInputOf(raid);
  const plan = planBlessings(members, paladins, renewedHope);
  const own = book.buffs?.blessings;
  const classes = [...new Set(raid.map((m) => m.cls))].map((cls) => ({
    cls,
    greater: paladins.map((p) => {
      const a = plan.find((x) => x.greater && x.paladin === p.id && members[x.member]!.cls === cls);
      return { paladin: p.name, planner: a ? NAME_OF[categoryOf(a.spell)]! : "none" as const, own: own?.greater?.[p.name]?.[cls] };
    }),
    members: members.filter((m) => m.cls === cls).map((m) => ({ name: m.name, small: paladins.map((p) => {
      const a = plan.find((x) => !x.greater && x.paladin === p.id && x.member === m.id);
      return { paladin: p.name, planner: a ? NAME_OF[categoryOf(a.spell)]! : "none" as const, own: own?.small?.[m.name]?.[p.name] };
    }) })),
  }));
  return { paladins: paladins.map((p) => p.name), classes };
}

/** Removes empty objects up to `book.buffs` itself (an absent field is the default). */
function prune(book: Playbook): void {
  const b = book.buffs;
  if (!b) return;
  for (const part of ["greater", "small"] as const) {
    const map = b.blessings?.[part] as Record<string, Record<string, unknown>> | undefined;
    if (!map) continue;
    for (const k of Object.keys(map)) if (!Object.keys(map[k]!).length) delete map[k];
    if (!Object.keys(map).length) delete b.blessings![part];
  }
  if (b.blessings && !Object.keys(b.blessings).length) delete b.blessings;
  for (const k of ["judgements", "focusMagic"] as const) if (b[k] && !Object.keys(b[k]!).length) delete b[k];
  if (!Object.keys(b).length) delete book.buffs;
}

/** The Greater Blessing `paladin` gives `cls`; undefined takes the owner's back (the planner's). */
export function setGreater(book: Playbook, paladin: string, cls: string, name: BlessingName | undefined): void {
  const g = (((book.buffs ??= {}).blessings ??= {}).greater ??= {});
  if (name === undefined) delete g[paladin]?.[cls]; else (g[paladin] ??= {})[cls] = name;
  prune(book);
}
/** The small blessing `member` gets from `paladin` (or none); undefined takes the owner's back. */
export function setSmall(book: Playbook, member: string, paladin: string, name: BlessingName | "none" | undefined): void {
  const s = (((book.buffs ??= {}).blessings ??= {}).small ??= {});
  if (name === undefined) delete s[member]?.[paladin]; else (s[member] ??= {})[paladin] = name;
  prune(book);
}
/** A paladin's judgement; Wisdom (the default) is written as absent. */
export function setJudgement(book: Playbook, paladin: string, name: JudgementName): void {
  const j = ((book.buffs ??= {}).judgements ??= {});
  if (name === DEFAULT_JUDGEMENT) delete j[paladin]; else j[paladin] = name;
  prune(book);
}
/** A mage's Focus Magic target; mod-playerbots' own (focusMagicTargetOf) is written as absent. */
export function setFocusMagic(book: Playbook, mage: string, target: string): void {
  const f = ((book.buffs ??= {}).focusMagic ??= {});
  if (target === focusMagicTargetOf(book.raid ?? DEFAULT_RAID, mage)) delete f[mage]; else f[mage] = target;
  prune(book);
}
const renameKey = <T>(map: Record<string, T> | undefined, from: string, to: string): void => {
  if (!map || !(from in map)) return;
  map[to] = map[from]!;
  delete map[from];
};
/** A member renamed (the raid view): its name in every entry of `buffs`, as a key at each level and as Focus Magic's target. */
export function renameInBuffs(book: Playbook, from: string, to: string): void {
  const b = book.buffs;
  if (!b) return;
  renameKey(b.blessings?.greater, from, to);
  renameKey(b.blessings?.small, from, to);
  for (const byPaladin of Object.values(b.blessings?.small ?? {})) renameKey(byPaladin, from, to);
  renameKey(b.judgements, from, to);
  renameKey(b.focusMagic, from, to);
  for (const [mage, target] of Object.entries(b.focusMagic ?? {})) if (target === from) b.focusMagic![mage] = to;
}
/** After a raid change: drops the entries raidChoices.ts raidBuffsProblem would refuse for this raid, then the empty objects. */
export function tidyBuffs(book: Playbook): void {
  const b = book.buffs;
  if (!b) return;
  const raid = book.raid ?? DEFAULT_RAID;
  const cls = (name: string) => raid.find((m) => m.name === name)?.cls;
  const classes = new Set(raid.map((m) => m.cls));
  for (const [p, byClass] of Object.entries(b.blessings?.greater ?? {})) {
    if (cls(p) !== "paladin") { delete b.blessings!.greater![p]; continue; }
    for (const c of Object.keys(byClass)) if (!classes.has(c)) delete byClass[c];
  }
  for (const [m, byPaladin] of Object.entries(b.blessings?.small ?? {})) {
    if (cls(m) === undefined) { delete b.blessings!.small![m]; continue; }
    for (const p of Object.keys(byPaladin)) if (cls(p) !== "paladin") delete byPaladin[p];
  }
  for (const p of Object.keys(b.judgements ?? {})) if (cls(p) !== "paladin") delete b.judgements![p];
  for (const [mage, target] of Object.entries(b.focusMagic ?? {})) if (cls(mage) !== "mage" || cls(target) === undefined || target === mage) delete b.focusMagic![mage];
  prune(book);
}
/** Adds the Heroism rule (heroism.ts) with every slot; one per playbook in the editor. Returns its id. */
export function addHeroismRule(book: Playbook): string {
  if (book.mechanics?.some((m) => m.kind === "heroism")) throw new Error("the playbook already has a heroism rule");
  (book.mechanics ??= []).push({ id: "heroism", kind: "heroism", slots: book.slots.map((s) => s.id) });
  return "heroism";
}
export function removeRule(book: Playbook, id: string): void { book.mechanics = (book.mechanics ?? []).filter((m) => m.id !== id); }
```

- [ ] **Step 4: Wire the page**

- `Editor.ts`: `readonly buffs: "blessings" | "judgements" | "focusMagic" | null;` and `selectBuffs(part): void;`. `TacticsPage.ts`:
  `#buffs` beside `#threat`, cleared by every other select (l.294–298) and setting the others null; `ruleLabel(id)` falls back to
  `this.names.spells.get(HEROISM)` for a heroism rule without a label.
- `Lists.ts`: `<h3 class="h-buffs"></h3><ul class="buffs"></ul>` after the threat section; three rows (`l.buffs.blessings`,
  `l.buffs.judgements`, the spell name of 54646), each with its summary (`l.buffs.planner` or `l.buffs.own`; `l.buffs.none` when the raid
  has no paladin, or no mage); a click calls `e.selectBuffs(part)`. In `#renderRules`, after the rows: a button `l.buffs.addHeroism`
  (with `{spell}` filled by 32182's name) shown when `e.raid()` has a shaman and no heroism rule; its click runs
  `e.edit(() => { addHeroismRule(e.book); })` and selects the rule.
- `Inspector.ts`:
  - `#renderOrder`: `if (e.buffs) { this.#renderBuffs(box); return; }` before the threat check.
  - `#renderBuffs`: for "blessings", `blessingView(e.book)`: a heading per class (`e.names.className(cls)`), the class's members' names
    under it, per paladin a select `[planner: "{name} ({l.buffs.planner})", the four Greater Blessings by Spell.dbc name]` calling
    `setGreater`, and per member per paladin a select `[planner, none (l.buffs.noSmall), the four small blessings]` calling `setSmall`; no
    paladin: `l.buffs.noPaladin`. For "judgements": per paladin a select of 20186's and 20185's names (Spell.dbc), Wisdom marked
    `l.buffs.default`. For "focusMagic": per mage a select of the other members, the default marked `l.buffs.planner`. Each with its hint.
  - `#renderRule` for `def.rule === "heroism"`: a select `l.buffs.ruleStage` of `[["", l.buffs.atPull], …stages]` setting `rule.stage`,
    a number `l.buffs.ruleHealth` (empty: none) setting `rule.health`, a hint `l.buffs.noShaman` when the raid has no shaman, and a
    button `l.buffs.removeRule` (`e.edit(() => removeRule(e.book, rule.id))`, then `e.selectSlot(e.slot)`).
  - `#renderMember`: the rename's edit also calls `renameInBuffs(e.book, m.name, value)`; the class change and the remove call
    `tidyBuffs(e.book)` inside their `e.edit`.
- `pageSpells.ts` `pageSpells`: add `raidBuffSpells()` = the Greater and small blessings' first ranks (BLESSING_SPELLS), 20186, 20185,
  54646, 32182, 57723.

- [ ] **Step 5: The labels**

`labels.ts`, enGB after `healPool`:

```ts
  /** The raid's buffs the playbook chooses (the playbook's `buffs`, src/engine/raidChoices.ts; S5b): our own words, spell names from Spell.dbc. */
  buffs: {
    heading: "Raid buffs",
    blessings: "Blessings",
    judgements: "Judgements",
    planner: "mod-playerbots' choice",
    own: "own",
    default: "default",
    none: "none in this raid",
    noSmall: "no small blessing",
    noPaladin: "No paladin in the raid: no blessings.",
    noMage: "No mage in the raid.",
    greaterFrom: "From {paladin}",
    smallFrom: "Small blessing from {paladin}",
    blessingsHint: "Each paladin gives every class one Greater Blessing; a member who needs another gets the small one of it from the same paladin. Not set: what mod-playerbots' paladins would give.",
    judgementsHint: "The judgement each paladin keeps on the boss. Wisdom gives mana to those who hit the boss; Light heals them.",
    focusMagicHint: "Whom the mage's Focus Magic is on. Not set: another mage, else the first caster dealing damage, else a healer (mod-playerbots' choice).",
    addHeroism: "Add {spell}",
    ruleStage: "When",
    atPull: "at the pull",
    ruleHealth: "From the boss's health (%)",
    noShaman: "No shaman in the raid: the rule does nothing.",
    removeRule: "Remove rule",
  },
```

deDE:

```ts
  buffs: {
    heading: "Schlachtzugsbuffs",
    blessings: "Segen",
    judgements: "Richturteile",
    planner: "Wahl von mod-playerbots",
    own: "eigene",
    default: "Standard",
    none: "keiner in diesem Schlachtzug",
    noSmall: "kein kleiner Segen",
    noPaladin: "Kein Paladin im Schlachtzug: keine Segen.",
    noMage: "Kein Magier im Schlachtzug.",
    greaterFrom: "Von {paladin}",
    smallFrom: "Kleiner Segen von {paladin}",
    blessingsHint: "Jeder Paladin gibt jeder Klasse einen großen Segen; wer einen anderen braucht, bekommt dessen kleinen Segen vom selben Paladin. Nicht gesetzt: was die Paladine von mod-playerbots geben würden.",
    judgementsHint: "Das Richturteil, das jeder Paladin auf dem Boss hält. Weisheit gibt denen Mana, die den Boss treffen; Licht heilt sie.",
    focusMagicHint: "Auf wem die Fokussierte Magie des Magiers liegt. Nicht gesetzt: ein anderer Magier, sonst der erste Zauberer, der Schaden macht, sonst ein Heiler (die Wahl von mod-playerbots).",
    addHeroism: "{spell} hinzufügen",
    ruleStage: "Wann",
    atPull: "beim Pull",
    ruleHealth: "Ab Lebenspunkten des Bosses (%)",
    noShaman: "Kein Schamane im Schlachtzug: die Regel tut nichts.",
    removeRule: "Regel entfernen",
  },
```

(The deDE hint names Focus Magic in our words; the select and the row show Spell.dbc's name. If `check-text.ts` flags "Fokussierte Magie"
as client text in our label, use `{spell}` there as well.)

`docs/BROWSER-TEXT.md`: one row after the heal pool's:

| `src/tactics/labels.ts` (the raid's buffs, the playbook's `buffs`, S5b) | The left column's section `Raid buffs` / `Schlachtzugsbuffs` with the rows `Blessings` / `Segen`, `Judgements` / `Richturteile` and Focus Magic (Spell.dbc's name), each `mod-playerbots' choice` / `Wahl von mod-playerbots` or `own` / `eigene` or `none in this raid` / `keiner in diesem Schlachtzug`; the views' `From {paladin}` / `Von {paladin}`, `Small blessing from {paladin}` / `Kleiner Segen von {paladin}`, `no small blessing` / `kein kleiner Segen`, `default` / `Standard`, `No paladin in the raid: no blessings.` / `Kein Paladin im Schlachtzug: keine Segen.`, `No mage in the raid.` / `Kein Magier im Schlachtzug.`, the three hints (`Each paladin gives every class one Greater Blessing; …` / `Jeder Paladin gibt jeder Klasse einen großen Segen; …`, `The judgement each paladin keeps on the boss. …` / `Das Richturteil, das jeder Paladin auf dem Boss hält. …`, `Whom the mage's Focus Magic is on. …` / `Auf wem die Fokussierte Magie des Magiers liegt. …`); the Heroism rule's `Add {spell}` / `{spell} hinzufügen`, `When` / `Wann`, `at the pull` / `beim Pull`, `From the boss's health (%)` / `Ab Lebenspunkten des Bosses (%)`, `No shaman in the raid: the rule does nothing.` / `Kein Schamane im Schlachtzug: die Regel tut nichts.`, `Remove rule` / `Regel entfernen`; the rule's description in heroism.ts (`{spell:32182}: a living shaman of these slots casts it once per attempt, …` / `{spell:32182}: Ein lebender Schamane dieser Gruppen wirkt ihn einmal pro Versuch, …`) | The editor's own words for src/engine/raidChoices.ts and heroism.ts; the blessings', judgements' and spells' names are Spell.dbc's, the classes' ChrClasses.dbc's. The German words are the planner's. |

- [ ] **Step 6: Run the tests, the gates and the browser**

`node --test tests/tactics-raid-buffs.test.ts tests/tactics-labels.test.ts tests/tactics-editing.test.ts tests/tactics-meter-spells.test.ts`,
`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical). In the browser (preview server `web`, the tactics page for
Marrowgar, enGB then deDE): the section and its three rows; the blessings view shows Todesritter with Valdris and Kalexand, Durgur's
Greater Might marked as mod-playerbots' choice, Valdris's small Kings; choosing Greater Kings for the Death Knights writes the field and
the run is simulated again; the judgements view; Focus Magic on Stellena; with Stellena made a shaman (unsaved), "Add Heroism" adds the
rule, its stage and health fields work, Remove takes it away. Name what was not checked.

- [ ] **Step 7: Stage**

`git add src/tactics/editing.ts src/tactics/Editor.ts src/tactics/TacticsPage.ts src/tactics/Lists.ts src/tactics/Inspector.ts src/tactics/labels.ts src/tactics/pageSpells.ts docs/BROWSER-TEXT.md tests/tactics-raid-buffs.test.ts`

---

## S5b2: the declared golden steps

### Task 31: The judgements' declared golden step

**Files:**
- Modify: `src/engine/raidBuffs.ts`, `src/engine/scenario.ts` (the option's `"judgements"` goes: always on), `tests/engine-raid-judgements.test.ts`
  (the "without the option" test goes; the others drop `s5b: ["judgements"]`)
- Renew: `tests/golden/marrowgar.json`

- [ ] **Step 1: Save and measure before**

`node tools/golden.ts --save .golden-before/s5b1`; the five sims into `.golden-before/s5b1/sim-<boss>-<d>.txt`; `node tools/raid-buffs.ts`
for the three playbooks into `.golden-before/s5b1/raid-buffs-<boss>.txt`.

- [ ] **Step 2: Wire it**

`raidProvisions`: the judgement for every paladin (no `s5b` check). `ScenarioOptions.s5b` keeps `"extras"` only. Run `npm test`,
`npx tsc --noEmit -p .`.

- [ ] **Step 3: Every first difference explained**

`node tools/golden.ts --first-diff-from .golden-before/s5b1`. Expected categories, per run:
- (a) the boss's (and an add's) `aura` event of 20186 from Durgur at the build;
- (b) a runner's energize 20268 (Almaamanar; Khaonan only if he hits a judged target) and what that mana changes later (a cast that was
  refused for mana, a wait);
- (c) a death or a kill time moved by (b).

A table: run, event index, before, after, category. Anything else stops the task: report it.

- [ ] **Step 4: Measure after and explain**

The same sims into `after-sim-<boss>-<d>.txt`. A table per configuration (seed: kill time or wipe %, deaths). Explain each change by
Almaamanar's mana (the number of 20268 energizes and their mana per minute, from the run's events). **If a boss that died before no longer
dies in any sim, or a change has no explanation: stop and report to the controller.** Otherwise go on.

- [ ] **Step 5: Write**

`node tools/golden.ts --write`, then `node tools/golden.ts` (`all 36 runs identical`). Report the tables.

- [ ] **Step 6: Stage**

`git add src/engine/raidBuffs.ts src/engine/scenario.ts tests/engine-raid-judgements.test.ts tests/golden/marrowgar.json`

---

### Task 32: Renewed Hope, Inspiration, Focus Magic and Fel Intelligence: the declared golden step

**Files:**
- Modify: `src/engine/raidBuffs.ts`, `src/engine/modelProcs.ts`, `src/engine/scenario.ts`, `src/engine/types.ts` (the `s5b` option and
  `buffs.s5b` go), `tests/engine-raid-extras.test.ts`, `tests/engine-raid-judgements.test.ts`, `tests/engine-heroism.test.ts` (no `s5b`)
- Renew: `tests/golden/marrowgar.json`

- [ ] **Step 1: Save and measure before**

As Task 31 Step 1, into `.golden-before/s5b2`.

- [ ] **Step 2: Wire it**

Every `s5b` / `extras` check goes; `ScenarioOptions.s5b` and `RunState.buffs.s5b` go. `npm test`, `npx tsc --noEmit -p .`.

- [ ] **Step 3: Every first difference explained**

`node tools/golden.ts --first-diff-from .golden-before/s5b2`. Expected categories:
- (a) `received` events at the build: 63944 and 68066 on every member (Renewed Hope; Durgur's 68066 stays Sanctuary's), 57567 in
  Stellena's subgroup, 54646 on Stellena;
- (b) a unit's damage taken −3 % (68066, MOD_DAMAGE_PERCENT_TAKEN) or −10 % physical (15359): name the hit;
- (c) Almaamanar's crit with 54648 held (the model rate's `aura` event before it);
- (d) the rng draws of the rates: a model unit's later rolls shift (`unitRng` per unit): name the unit and the first event that reads it;
- (e) a death or kill time moved by (b)–(d).

Table as Task 31. Anything else stops the task.

- [ ] **Step 4: Measure after and explain**

As Task 31 Step 4: name for each change the buff (Renewed Hope's −3 % for everyone is expected to save deaths: Coldflame, Saber Lash, Shadow
Bolt). Stop only if a boss stops dying or a change is unexplained.

- [ ] **Step 5: Write**

`node tools/golden.ts --write`; `node tools/golden.ts` (identical). Report.

- [ ] **Step 6: Stage**

`git add src/engine/raidBuffs.ts src/engine/modelProcs.ts src/engine/scenario.ts src/engine/types.ts tests/engine-raid-extras.test.ts tests/engine-raid-judgements.test.ts tests/engine-heroism.test.ts tests/golden/marrowgar.json`

---

## S5b3: the reference capture, the report

### Task 33: A fully buffed Valdris against the reference server

[Fable.] In the S0 / S2b / S3b pattern: a tool drives the reference client (`tools/agent.ts`), writes a fixture, and a test compares the
engine with it. Valdris (Human Death Knight, `bash tools/parity-login.sh Valdris`) gets each buff set by `.aura` (his own aura: no caster
talents, so the engine side uses the record's amounts, as tests/engine-sheet-parity.test.ts does), and the server's stats are read with
parity-character's reader. Three checks:
1. **Rules 3 and 4 on the sheet:** pairs from one group, each alone and together; the full default-raid set.
2. **Faerie Fire with Misery on a target: 3 %, not 6 %** (group 1051, rule 3; S5a4's unverified group order [I]). Measured by Icy Touch's
   misses at a Heroic Training Dummy (31146, level 83) under Misery alone and under both: equal miss rates confirm rule 3; three points
   fewer refute it.
3. **Horn of Winter's agility:** a party member casts it; does Valdris's agility rise (S5a1's reading of Spell.cpp l.2077–2133 says only
   the caster's)?

**Files:**
- Modify: `tools/parity-drive.ts` (`readSheetStats`, moved from parity-character.ts's `read`; `placeDummy`, `removeDummy` from
  parity-spells.ts; `makePartyBot`, `removePartyBot` from parity-druid.ts), `tools/parity-character.ts`, `tools/parity-spells.ts`,
  `tools/parity-druid.ts` (call them)
- Create: `tools/parity-buffs.ts`
- Modify: `tools/parity-mutants.ts` (a `buffs` suite)
- Create: `tests/fixtures/sheets/deathknight-tank-buffs.json` (by the tool)
- Test: `tests/engine-raid-buffs-parity.test.ts`

- [ ] **Step 1: Read**

1. The sets' spells by `node -e` over characters.json's `spellGroups` / `spellGroupRules`: rule 4, group 1004 (1002 Blessing of Might
   48932 with 1003 Battle Shout 47436): attack power; rule 4, the stamina group holding Power Word: Fortitude 48161 (1084?) and its partner
   (Commanding Shout 47440, if in it); rule 3, 1124 (Arcane Brilliance 43002 with Fel Intelligence 57567): intellect; rule 3, 1125
   (Prayer of Spirit 48074 with Fel Intelligence): spirit. Use the groups the data names; record them in the tool's SETS comment.
2. Misery's debuff id with effect MOD_ATTACKER_SPELL_HIT_CHANCE 186 +3 (`node tools/spell-dump.ts 33196 33197 33198`), Improved Faerie
   Fire's rank 3 talent id (`spell-dump` 33600 33601 33602: the spell mod on Faerie Fire's effect 186), Icy Touch 49909's damage class
   (magic: MagicSpellHitResult O l.3580–3640, the victim's 186 auras at l.3600–3601 through GetTotalAuraModifierByMiscMask U l.6106–6114,
   which runs the spell groups).
3. AzerothCore's `.cast self` (cs_cast.cpp: the selected unit casts at itself) and `.cast` with `triggered`; that a triggered `.cast`
   still rolls the hit (no ALWAYS_HIT).
4. Valdris's spell hit against level 83 from his fixture (tests/fixtures/sheets/deathknight-tank.json `spellHit`): the expected miss rates
   (base 17 % less his hit, less 3 for Misery; 3 more points off if rule 3 fails). The number of casts per set for four standard errors
   between the two outcomes (about 1000 at an 8 % miss rate): `--n`'s default.

- [ ] **Step 2: Move the reader**

`tools/parity-drive.ts`: `export function readSheetStats(): { buffs: number[]; stats: Record<string, number> }` with parity-character.ts's
`read` Lua (l.63–77) and its buff list (l.79), unchanged; parity-character.ts's `read` calls it and writes its fixture as before. Run
`npm test` (parity-character has no test of its own; the tool still type-checks: `npx tsc --noEmit -p .`).

- [ ] **Step 3: Write the tool**

Create `tools/parity-buffs.ts`:

```ts
// The raid buffs' check against the AzerothCore reference server (stage S5b, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md
// "Checks" [Fable]): Valdris, fully buffed, through the reference client's chat (GM commands) and Lua.
//   bash tools/parity-login.sh Valdris
//   node tools/parity-buffs.ts setup             .gm off, .cheat god off, Improved Faerie Fire learnt, the dummy 31146 placed and targeted,
//                                                 a party bot (mod-wotlk-training's raid, as parity-druid's setup) for Horn of Winter
//   node tools/parity-buffs.ts sheets            each SETS entry: .unaura all, his self buffs, the set by .aura, the stats (readSheetStats)
//   node tools/parity-buffs.ts horn              his agility, then the bot casts Horn of Winter at itself (.cast self 57623 triggered), again
//   node tools/parity-buffs.ts hit [--n 1000]    Icy Touch (.cast 49909 triggered) at the dummy under Misery, then Misery and Faerie Fire
//   node tools/parity-buffs.ts done              the dummy and the bot go, the talent unlearnt
// → tests/fixtures/sheets/deathknight-tank-buffs.json (each command its part; resumable by part)
// One tab in the world as Valdris (GM level 3), the preview servers gateway (--test-login --agent) and web. Everything goes through
// `node tools/agent.ts` (parity-drive.ts); this tool reads no configuration or credentials.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { lua, markPackets, packetsOf, playerGuid, readSheetStats, say, sleep } from "./parity-drive.ts";
import { decodeSpellLogMiss, decodeSpellNonMeleeDamageLog } from "./parity-spells-decode.ts";
import { specOf } from "../src/engine/character/specs.ts";

const FILE = "tests/fixtures/sheets/deathknight-tank-buffs.json";
/** The sets (Step 1's groups): each alone and together. `full` is Valdris's received set in the default raid (the engine's, Task 33 Step 4). */
const SETS: Readonly<Record<string, readonly number[]>> = {
  might: [48932], shout: [47436], "might+shout": [48932, 47436],              // 1004, rule 4: the larger
  brilliance: [43002], fel: [57567], "brilliance+fel": [43002, 57567],        // 1124, rule 3: the highest counts
  spirit: [48074], "spirit+fel": [48074, 57567],                              // 1125, rule 3
  full: [/* Step 4 fills this from buildScenario: Valdris's received spells, default raid, seed 1 */],
};
const SELF = specOf("deathknight", "tank").self;
const fixture = (): Record<string, unknown> => (existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { key: "deathknight:tank", source: "AzerothCore reference server via the reference client (tools/parity-buffs.ts), without gems and enchants" });
const save = (part: string, value: unknown) => { const f = fixture(); f[part] = value; f["read"] = new Date().toISOString().slice(0, 10); writeFileSync(FILE, `${JSON.stringify(f, null, 1)}\n`); };
const auras = async (ids: readonly number[]) => { say([".unaura all"]); await sleep(800); say([...SELF, ...ids].map((s) => `.aura ${s}`)); await sleep(1500); };

const [command, ...args] = process.argv.slice(2);
if (command === "sheets") {
  const out: Record<string, unknown> = {};
  for (const [name, ids] of Object.entries(SETS)) { await auras(ids); out[name] = { set: ids, ...readSheetStats() }; }
  save("sheets", out);
} else if (command === "horn") {
  await auras([]);
  const before = readSheetStats().stats["stat2"];
  // The bot is the party member setup made; select it, have it cast Horn of Winter at itself (its party within the radius).
  lua("TargetUnit('party1')"); say([".cast self 57623 triggered"]); await sleep(1500);
  lua("ClearTarget()");
  save("horn", { agilityBefore: before, agilityAfter: readSheetStats().stats["stat2"], held: readSheetStats().buffs.includes(57623) });
} else if (command === "hit") {
  const n = Number(args[args.indexOf("--n") + 1] ?? 1000) || 1000;
  const me = playerGuid();
  const tally = async (debuffs: number[]) => {
    say([".unaura all"]);  // Valdris's own; the dummy stays targeted (setup)
    let hits = 0, misses = 0;
    for (let done = 0; done < n; done += 50) {
      // On the dummy, from Valdris (his learnt talent's mod on Faerie Fire), before every batch: a dummy that resets loses its debuffs.
      for (const d of debuffs) say([`.cast ${d} triggered`]);
      await sleep(500);
      markPackets();
      for (let i = 0; i < 50; i++) { say([".cast 49909 triggered"]); await sleep(120); }
      await sleep(1500);
      for (const p of packetsOf(["SMSG_SPELLNONMELEEDAMAGELOG"])) { const d = decodeSpellNonMeleeDamageLog(p.hex); if (d.spell === 49909 && d.caster === me) hits++; }
      for (const p of packetsOf(["SMSG_SPELLLOGMISS"])) { const d = decodeSpellLogMiss(p.hex); if (d.spell === 49909 && d.caster === me) misses += d.misses.filter((m) => m.reason === 1).length; }
    }
    return { debuffs, hits, misses };
  };
  save("hit", { misery: await tally([/* Misery's debuff, Step 1 */]), both: await tally([/* Misery's, 770 */]) });
} else if (command === "setup") {
  // Improved Faerie Fire rank 3 (Step 1's id) learnt: its spell mod reaches Faerie Fire 770 by family (SpellInfo::IsAffectedBySpellMod),
  // whoever casts it. The dummy as parity-spells.ts places it (DISTANCE ahead, targeted, faced); the party bot as parity-druid.ts's setup
  // makes its raid, one member kept, made passive.
  say([".gm off", ".cheat god off", `.learn ${IMPROVED_FAERIE_FIRE}`]); await sleep(1000);
  placeDummy();                                   // parity-spells.ts's `setup` steps for 31146, moved into parity-drive.ts as placeDummy
  makePartyBot();                                 // parity-druid.ts's `setup` steps for one bot, moved into parity-drive.ts as makePartyBot
  console.log(JSON.stringify(lua("return UnitName('target'), UnitName('party1')")));
} else if (command === "done") {
  say([".unaura all", `.unlearn ${IMPROVED_FAERIE_FIRE}`]); removeDummy(); removePartyBot();
} else throw new Error("usage: node tools/parity-buffs.ts setup|sheets|horn|hit|done");
```

`placeDummy`, `removeDummy`, `makePartyBot` and `removePartyBot` are the existing tools' setup and done steps moved unchanged into
parity-drive.ts (parity-spells.ts and parity-druid.ts then call them); `IMPROVED_FAERIE_FIRE` is Step 1's id. If the server refuses a GM
`.cast` of Faerie Fire from a Death Knight, stop and report.

- [ ] **Step 4: Capture**

`bash tools/parity-login.sh Valdris`; fill SETS.full from the engine (print Valdris's `received` spells of the default raid at seed 1:
`node -e` over `buildScenario`); `node tools/parity-buffs.ts setup`, `sheets`, `horn`, `hit`, `done`. Each writes its part of the fixture.

- [ ] **Step 5: Write the test**

Create `tests/engine-raid-buffs-parity.test.ts`:

```ts
// S5b Task 33: the stack rules on a fully buffed Valdris against the AzerothCore reference server (tools/parity-buffs.ts): rule 4 the
// larger, rule 3 the highest only, Faerie Fire with Misery 3 % (group 1051), Horn of Winter's agility.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sheetOf, shownAttackPower } from "../src/engine/character/sheet.ts";

const F = JSON.parse(readFileSync("tests/fixtures/sheets/deathknight-tank-buffs.json", "utf8")) as {
  sheets: Record<string, { set: number[]; buffs: number[]; stats: Record<string, number> }>;
  horn: { agilityBefore: number; agilityAfter: number; held: boolean };
  hit: { misery: { hits: number; misses: number }; both: { hits: number; misses: number } };
};
const ours = (buffs: number[]) => sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false, buffs });

for (const [name, s] of Object.entries(F.sheets)) {
  test(`the set "${name}": the sheet equals the server's (stats, armour, health, attack power)`, () => {
    const o = ours(s.buffs);
    o.stats.forEach((v, i) => assert.equal(v, s.stats[`stat${i + 1}`], `stat${i + 1}`));
    assert.equal(o.maxHealth, s.stats["health"]);
    assert.equal(o.armor, s.stats["armor"]);
    assert.equal(shownAttackPower(o.attackPowerFields), s.stats["ap"]);
  });
}

test("Faerie Fire with Misery: the miss rate under both equals Misery's alone within 4 standard errors (rule 3 in 1051: 3 %, not 6 %)", () => {
  const rate = (x: { hits: number; misses: number }) => x.misses / (x.hits + x.misses);
  const a = rate(F.hit.misery), b = rate(F.hit.both), n = F.hit.both.hits + F.hit.both.misses;
  const se = Math.sqrt((a * (1 - a)) / n + (b * (1 - b)) / n);
  assert.ok(Math.abs(a - b) < 4 * se, `Misery ${a}, both ${b}: a difference of ${a - b} (3 points would mean the two add)`);
  assert.ok(Math.abs(a - b - 0.03) > 4 * se, "the capture separates the two outcomes");
});

test("Horn of Winter from another member: Valdris's agility <the capture's answer> (S5a1's reading, Spell.cpp l.2077–2133)", () => {
  assert.ok(F.horn.held);
  assert.equal(F.horn.agilityAfter, F.horn.agilityBefore /* + 155 if the server gives the agility to the party: then the provider table is wrong; report */);
});
```

Write the Horn test's expectation from the capture. **If it shows the agility reaching the party, the derivation's reading is wrong:**
stop, report to the controller with the numbers (it goes back to Fable: the provider's effect list changes the golden runs). Likewise a
failing set: report which rule and which numbers; nothing is tuned.

- [ ] **Step 6: Run the tests and a mutant**

`node --test tests/engine-raid-buffs-parity.test.ts`, `npm test`, `npx tsc --noEmit -p .`. Add a suite `buffs: [the new test file]` to
`tools/parity-mutants.ts` SUITES with two mutants (rule 3 summed: `stacking.ts` totalModifier's same-effect step skipped; rule 4 summed:
`highestExclusive` answering "keep") and run `node tools/parity-mutants.ts --suite buffs`: both must be caught.

- [ ] **Step 7: Stage**

`git add tools/parity-drive.ts tools/parity-character.ts tools/parity-spells.ts tools/parity-druid.ts tools/parity-buffs.ts tools/parity-mutants.ts tests/fixtures/sheets/deathknight-tank-buffs.json tests/engine-raid-buffs-parity.test.ts`

---

### Task 34: The browser check and the night report

**Files:**
- Modify: `docs/NIGHT-REPORT.md` (a dated section)

- [ ] **Step 1: Check in the browser**

The tactics editor (Task 30 Step 6, again after the golden steps), and the training page (Marrowgar 10N, enGB and deDE): the boss frame
lists Judgement of Wisdom (Richturteil der Weisheit) beside S5a4's debuffs. Run `node tools/check-text.ts`. Name what was not verified.

- [ ] **Step 2: The night report**

A section "Raid buffs S5b: the playbook's choices, Heroism, the model procs (date)" in `docs/NIGHT-REPORT.md`, as S5a3's and S5a4's:
what was built (per task); Fable's decisions; the two declared steps' tables and explanations; the capture's numbers (each set, the
miss rates and their standard error, Horn of Winter's answer) and what they confirm; Exhaustion's death persistence as read; the [I]
rates (MODEL_CAST_MS, SHIELD_MS, Judgement of Light's model rate) with their reasons; the gaps:
- model units ignore haste (Heroism changes only the runners' numbers), crit (Focus Magic's own +3 % on a model target does nothing but the
  return) and mana (Judgement of Wisdom gives them nothing);
- Hunter's Mark still deferred (Question 5);
- a runner priest's Renewed Hope and Inspiration, Bloodlust (Horde), Power Infusion and the other later playbook steps (spec "Not in S5").

- [ ] **Step 3: Stage**

`git add docs/NIGHT-REPORT.md`

---

## Self-review notes

- **Coverage.** Blessings in the playbook and the editor with class and members, golden identical while absent: Tasks 21, 22, 30.
  Judgements (choice, default Wisdom, runner proc, model rate, one per paladin, declared step): Tasks 23, 31. Heroism (rule shape, once
  per attempt, living shaman, no Exhaustion, group 1122, death persistence read, test raid with a shaman): Task 24. Renewed Hope,
  Inspiration, Focus Magic (target in the playbook), Fel Intelligence: Tasks 27–29, 32. Sanctuary's energize: Task 26 (with Task 25's
  caster). The capture (rules 3 and 4, Faerie Fire with Misery, Horn of Winter): Task 33. The night report: Task 34. Labels in enGB and
  deDE, BROWSER-TEXT.md: Task 30.
- **Names across tasks:** `RaidBuffPlan`, `BlessingName`, `JudgementName`, `Playbook.buffs`, `Mechanic.stage`, `Mechanic.health`,
  `raidBuffsProblem`, `checkRaidBuffs`, `BLESSING_BY_NAME`, `BLESSING_NAMES`, `focusMagicTargetOf`, `planBlessings`, `planInputOf`,
  `PlanMember`, `PlanPaladin`, `BlessingAssignment`, `specTalentsOf`, `JUDGEMENT_DEBUFFS`, `DEFAULT_JUDGEMENT`, `HEROISM`, `EXHAUSTION`,
  `SATED`, `RENEWED_HOPE_BUFF`, `INSPIRATION`, `RAID_MECHANICS`, `checkHeroismRules`, `heroismRules`, `RunState.heroism`,
  `heroismReady`, `renewedHopeReady`, `buffs.dirty`, `buffs.s5b`, `ScenarioOptions.s5b`, `modelHit`, `focusMagicRate`, `priestRates`,
  `modelHeal`, `renewedHopeFrom`, `damageReductionOf`, `MODEL_CAST_MS`, `SHIELD_MS`, `ProcCall.caster`, `Provision.keys`,
  `blessingView`, `setGreater`, `setSmall`, `setJudgement`, `setFocusMagic`, `renameInBuffs`, `tidyBuffs`, `addHeroismRule`,
  `removeRule`, `selectBuffs`, `readSheetStats`.
- **Not reread against the running code:** the event names the tests read (`energize`, `aura`, `received`), `unitRng`'s method, `dist3`'s
  arguments and the records' field names. Each task's first run shows them; the test follows the code.

## Questions for Fable

1. **Judgement of Wisdom on model units.** A model keeps no power (decision 5, 25 Nov 2026), so "model units get a rate" has nothing to
   fill for Wisdom; the plan gives models nothing for Wisdom and rolls Light's heal at the continuous rate (15 PPM per second of hitting).
   **Recommendation:** accept; the night report names it.
2. **Focus Magic on a model target.** Its return 54648 needs the target's crits, which a model does not roll. The plan rolls a cast every
   2.5 s [I] at the target's sheet crit (about 75 % uptime for Stellena). **Recommendation:** accept the rate; the alternative (54648 always
   up while the target lives) overstates it.
3. **Heroism and the models.** The models' output does not read haste (spec: "Model bots keep their output models"), so Heroism speeds
   only the runners; seven of ten in the default raid gain nothing. **Recommendation:** keep the spec's rule for S5b and name it; a model's
   haste factor belongs to the models' own calibration (decision 10), not to S5b.
4. **The priest's rates.** Renewed Hope: a shield every 6 s [I] (with its 60 s duration it never drops while the priest lives); Inspiration:
   a heal every 2.5 s [I] at the priest's sheet crit, on the model's heal target. **Recommendation:** accept, the constants named once in
   modelProcs.ts and in the night report, to be replaced by Rising Gods logs when recorded.
5. **Hunter's Mark** (spec: "belongs here") is not in this plan: only hunters read ranged attacker power, and the default raid's hunter is a
   model. **Recommendation:** leave it deferred with that reason until a hunter runs on the spell runner.
6. **Judgement of Justice** is not offered (its only effect, no fleeing, does nothing against these bosses). **Recommendation:** accept.
