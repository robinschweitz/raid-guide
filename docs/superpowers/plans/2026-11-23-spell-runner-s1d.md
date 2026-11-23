# Spell Runner S1d (the lab: target dummy, meter by spell, Rotation tab and editor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The tactics editor becomes the rotation lab. The Heroic Training Dummy is its own entry in the boss list, in Lord Marrowgar's room. It never attacks and never dies, so one mage or a whole raid can be tested for ten minutes. The meter shows a player's damage by spell, with casts, hits, crits and misses. A Rotation tab shows a member's rotation and, at the timeline's cursor, the latest decision with its trace. Then the tab becomes the full flat editor: every edit is checked by `loadRotation` and replays the preview at once. Saving goes through the dev server, like the playbooks.

**Architecture:**
- `Unit.keepsHealth` and `combat.ts dealDamage`: the dummy's hits are logged in full, and its health does not move. This is AzerothCore's `npc_training_dummy` DamageTaken.
- `bosses/dummy/`: the module. Its room is Marrowgar's, its unit is creature 31146, and it is a lab target (`BossModule.lab`): the raid needs no tank, and the first player pulls when no tank does.
- `server/playbooks/dummy.json`: its default playbook, one Fire Mage. It is new and staged by its exact path.
- `tactics/meter.ts meterSpellRows`: a player's damage by spell. Direct and periodic lines are kept apart, with casts, hits, crits, misses and resisted points. `tactics/pageSpells.ts` lists every spell whose name and icon the page loads.
- `rotation.ts RotationError`: `loadRotation`'s errors carry their problem as data (a code, an entry, a condition), so the pages can word them in both locales.
- `rotations.ts`: `ROTATION_SOURCES` (the raw files) and `ROTATION_FILES` (spec to file). `rotationStore.ts`: what `/__rotation/<file>` answers, as a pure function; `vite.config.ts rotations()` serves it.
- `tactics/rotationEdit.ts`: the editor's model as pure functions (the form of a condition, the edit operations, `checkRotation`). `tactics/rotationWords.ts`: conditions, trace items, holds and problems in words.
- `TacticsPage`: holds the rotation drafts next to the playbook, with undo, dirty, save and the preview (`simulate`'s new `rotations` option).
- `tactics/RotationTab.ts`: the tab. Step one is the read-only list and the trace; step two is the form.

**Tech Stack:** TypeScript (Node 24, `node --test`), DOM building as in `src/tactics/`, Vite 6.4.3 dev server plugins.

**Spec:** `docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md`, sections "The lab and the editor" and "Checking it" point 3, build steps 7 and 8. The owner's decisions: the full rotation editor in S1, as a flat form (Fable's advice). It has add, remove, reorder and toggle, a spell per entry and an AND-list of flat conditions from the closed list, and every change replays the preview. The read-only list and trace come first, then the editor. S1 is split into five plans:
- **S1a (done, cc277b7):** data and runner core.
- **S1b (done, 6f71fb4):** procs and the Fire Mage's scripts.
- **S1b2 (done, 71c2e03):** the reference capture.
- **S1c (staged):** rotations, `decide()`, the trace, the `decision` event, the Fire Mage bot.
- **S1d (this one):** the lab.

**Rules for every task:**
- Behaviour comes from AzerothCore's source in `.pb-build/src/server/`. Cite file and line in comments. The abbreviations are S1c's, relative to `.pb-build/src/server/game/`: U = `Entities/Unit/Unit.cpp`, S = `Spells/Spell.cpp`, SD = `../shared/SharedDefines.h`. New here: NPC = `../scripts/World/npcs_special.cpp`, CD = `Entities/Creature/CreatureData.h`, AE = `Spells/Auras/SpellAuraEffects.cpp`.
- **The code wins.** Where this plan and AzerothCore's code, or this plan and the committed or staged engine code, differ, follow the code. Change the test's expectation to the code's rule and say so in the task's report, with the line. A "Read" step is part of its task: do it before writing that step's code.
- Do not commit; the owner commits (AGENTS.md). Where a step says "Stage", run `git add` on the files named, nothing else.
- **The owner's playbooks.** `server/playbooks/marrowgar.json`, `deathwhisper.json` and `saurfang.json` hold the owner's own unstaged edits. Never edit, restore, format or stage them. Never run `git add server/playbooks` or `git add -A`. The new `server/playbooks/dummy.json` is staged by its exact path only.
- Run one test file with `node --test <file>`, the whole suite with `npm test`, types with `npx tsc --noEmit -p .`.
- **The reference runs.** After every task, `node tools/golden.ts` must print `all 36 runs identical`. They are Marrowgar's alone, and nothing here changes his fight. If the hashes change, stop and report.
- Game text comes from game data: spell names from Spell.dbc through the gateway (`names.spell`), the dummy's name from `creature_template_locale`. Our own labels go in `src/tactics/labels.ts` in enGB and deDE and are listed in `docs/BROWSER-TEXT.md`. A name not loaded is an error, never a stand-in (decision 10).
- Never print `.env` or `server/runtime/`; do not modify `F:\wotlk-browser`; never print the database password (the queries below keep it inside the container).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/types.ts` (modify) | `Unit.keepsHealth` |
| `src/engine/combat.ts` (modify) | `dealDamage`: a unit that keeps its health |
| `src/engine/boss.ts` (modify) | `BossModule.lab` |
| `src/engine/raid.ts` (modify) | `raidProblem` and `raidOf` take `{ tank }` |
| `src/engine/scenario.ts` (modify) | the raid without a tank for a lab; its first player pulls; no taunt without one |
| `src/engine/bosses/dummy/index.ts`, `texts.json` (create) | the Heroic Training Dummy |
| `src/engine/bosses/index.ts` (modify) | the registry |
| `server/playbooks/dummy.json` (create) | the lab's default playbook: one Fire Mage |
| `src/engine/recording.ts` (modify) | `SimulateOptions.rotations` |
| `src/engine/rotation.ts` (modify) | `RotationError`, `RotationProblem` |
| `src/engine/rotations.ts` (modify) | `ROTATION_SOURCES`, `ROTATION_FILES` |
| `src/engine/rotationStore.ts` (create) | `rotationFile`, `rotationPost` |
| `vite.config.ts` (modify) | `rotations()`: `/__rotation/<file>`, no reload on save |
| `src/tactics/meter.ts` (modify) | `meterSpellRows` |
| `src/tactics/pageSpells.ts` (create) | `pageSpells`, `rotationSpells`, `spellIconKey` |
| `src/tactics/rotationEdit.ts` (create) | `CondForm`, `FORM`, `formOf`, `condOf`, `withForm`, `checkOf`, the edit operations, `checkRotation` |
| `src/tactics/rotationWords.ts` (create) | `condText`, `valueText`, `traceText`, `holdText`, `problemText` |
| `src/tactics/RotationTab.ts` (create) | the Rotation tab: list, trace, form |
| `src/tactics/Editor.ts`, `TacticsPage.ts`, `Inspector.ts`, `TopBar.ts`, `main.ts`, `labels.ts`, `styles.ts` (modify) | the page's state, the tab, the meter's lines, the labels |
| `src/training/main.ts` (modify) | a lab is not a training fight |
| `docs/BROWSER-TEXT.md` (modify) | the new labels |
| `tests/engine-hooks.test.ts` (modify), `tests/engine-dummy.test.ts`, `tests/tactics-meter-spells.test.ts`, `tests/engine-rotation-store.test.ts`, `tests/tactics-rotation-edit.test.ts`, `tests/tactics-rotation-words.test.ts` (create), `tests/engine-rotation-load.test.ts`, `tests/tactics-labels.test.ts` (modify) | the rules |

---

### Task 1: a unit that keeps its health

AzerothCore's `npc_training_dummy` (NPC l.310–356) is a NullCreatureAI. Its DamageTaken sets every hit's damage to 0 (NPC l.317–319). The combat log was sent before that, so the client sees the whole hit. The engine's stream is the run's combat log (the meter reads it), so the damage event keeps the hit and only the health stays.

**Files:**
- Modify: `src/engine/types.ts` (the `Unit` interface, beside `tauntImmune`)
- Modify: `src/engine/combat.ts` (`dealDamage`)
- Test: `tests/engine-hooks.test.ts` (append)

- [ ] **Step 1: Read the order of the log and the damage**

Read NPC l.310–356 and confirm the line numbers of the DamageTaken body. Then read the three places a hit is logged and dealt:
- S `DoAllEffectOnTarget` / `DoTriggersOnSpellHit`: find `SendSpellNonMeleeDamageLog` and `DealSpellDamage` and confirm the log comes first.
- AE `HandlePeriodicDamageAurasTick`: find `SendPeriodicAuraLog` and `DealDamage` and note their order.
- U `Unit::DealDamage`: find the `DamageTaken` call and confirm that it gets its own copy of `damage` (the `DamageInfo` the log and the procs read is not changed).

If the periodic log comes after `DealDamage` and carries the lowered amount, stop and report: the dummy's ticks would then log 0 and the meter would need another source.

- [ ] **Step 2: Write the failing test**

Append to `tests/engine-hooks.test.ts`:

```ts
test("a unit that keeps its health (npc_training_dummy's DamageTaken) logs the whole hit, and its health does not move", () => {
  const w = createWorld({ seed: 1, difficulty: "10n" });
  const player = addUnit(w, { kind: "player", name: "P", pos: { x: 0, y: 0 } });
  const dummy = addUnit(w, { kind: "boss", name: "D", pos: { x: 1, y: 0 }, maxHp: 1000, keepsHealth: true });
  dealDamage(w, player, dummy, 42833, 500, { crit: true });
  assert.equal(dummy.hp, 1000);
  assert.ok(dummy.alive);
  const hit = w.events.at(-1)!;
  assert.deepEqual(hit.e === "damage" ? [hit.amount, hit.crit] : null, [500, true]);
  // As for every unit, what the log counts never exceeds the health (no overkill).
  dealDamage(w, player, dummy, 42833, 5000);
  const big = w.events.at(-1)!;
  assert.deepEqual([big.e === "damage" ? big.amount : null, dummy.hp, dummy.alive], [1000, 1000, true]);
});
```

- [ ] **Step 3: Run it and see it fail**

Run: `node --test tests/engine-hooks.test.ts`
Expected: FAIL. The health drops to 500 (and `keepsHealth` is a type error for `npx tsc`).

- [ ] **Step 4: The field**

In `src/engine/types.ts`, after `tauntImmune?: boolean;`:

```ts
  /**
   * Its health never moves: npc_training_dummy's DamageTaken sets each hit's damage to 0 (npcs_special.cpp l.317–319)
   * after the combat log has it (Spell.cpp sends the log before DealSpellDamage). Its hits are logged in full.
   */
  keepsHealth?: true;
```

- [ ] **Step 5: `dealDamage`**

In `src/engine/combat.ts`, change the two lines after the hook:

```ts
  const dealt = Math.min(unit.hp, landed);
  unit.hp -= dealt;
```

to:

```ts
  const dealt = Math.min(unit.hp, landed);
  // A unit that keeps its health (the training dummy) logs the hit, as AzerothCore's combat log does, and loses nothing.
  if (!unit.keepsHealth) unit.hp -= dealt;
```

- [ ] **Step 6: Run the tests and the reference runs**

Run: `node --test tests/engine-hooks.test.ts` and expect PASS. Run `npx tsc --noEmit -p .` and expect no errors. Run `node tools/golden.ts` and expect `all 36 runs identical`.

- [ ] **Step 7: Stage**

`git add src/engine/types.ts src/engine/combat.ts tests/engine-hooks.test.ts`

---

### Task 2: the dummy's module, its playbook, and a raid without a tank

**Files:**
- Create: `src/engine/bosses/dummy/index.ts`, `src/engine/bosses/dummy/texts.json`, `server/playbooks/dummy.json`
- Modify: `src/engine/boss.ts` (`BossModule`), `src/engine/bosses/index.ts`, `src/engine/raid.ts`, `src/engine/scenario.ts` (`starter`, `buildScenario`)
- Test: `tests/engine-dummy.test.ts`

- [ ] **Step 1: Read the creature's data**

Run these three queries. The password stays inside the container, as `tools/boss-texts.ts` keeps it:

```bash
docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT entry,name,minlevel,maxlevel,\`rank\`,exp,HealthModifier,unit_class,speed_run,unit_flags,type_flags,flags_extra,ScriptName FROM creature_template WHERE entry=31146; SELECT * FROM creature_template_model WHERE CreatureID=31146; SELECT * FROM creature_model_info WHERE DisplayID=27510;" 2>&1 | grep -v Warning'
docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT level,class,basehp0,basehp1,basehp2 FROM creature_classlevelstats WHERE level=83 AND class=1;" 2>&1 | grep -v Warning'
```

The plan writer read these values on 23 Nov 2026:
- creature_template: level 83, rank 3, HealthModifier 1721.76, unit_class 1, speed_run 1, unit_flags 131072, type_flags 4, ScriptName `npc_training_dummy`.
- creature_template_model: display 27510, DisplayScale 1.
- creature_model_info 27510: CombatReach 2.5, BoundingRadius 0.75.
- creature_classlevelstats 83/1: basehp2 13945.

Read CD l.313–316 (`GenerateHealth`: `ceil(BaseHealth[expansion] × ModHealth)`). Take `BaseHealth[exp]` by the creature's `exp` column: basehp2 for exp 2. The health is then `Math.ceil(13945 * 1721.76)` = 24,009,944. Read SD for unit_flags 131072 (expected: UNIT_FLAG_PACIFIED, it cannot attack) and type_flags 4 (expected: CREATURE_TYPE_FLAG_BOSS_MOB). Where a value differs, use the database's and the code's, and say so in the report.

- [ ] **Step 2: The texts**

Run: `node tools/boss-texts.ts dummy 31146 > src/engine/bosses/dummy/texts.json`

Expected: `names` holds `"31146": { "enGB": "Heroic Training Dummy", "deDE": "Heroische Trainingsattrappe" }`, and `texts` is `[]`. The dummy has no creature_text. Create the folder first with `mkdir -p src/engine/bosses/dummy`.

- [ ] **Step 3: Write the failing test**

Create `tests/engine-dummy.test.ts`:

```ts
// S1d Task 2: the Heroic Training Dummy, the rotation lab's target (src/engine/bosses/dummy/index.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bossOf } from "../src/engine/bosses/index.ts";
import { creatureName } from "../src/engine/names.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { isAttackable, unitDef } from "../src/engine/units.ts";
import { DEFAULT_RAID, raidProblem } from "../src/engine/raid.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { lookFor } from "../src/training/Looks.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = (): Playbook => JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
const LAB = bossOf("dummy").cap;

test("the dummy is creature 31146: level 83, its health from creature_classlevelstats, its name from creature_template_locale", () => {
  const module = bossOf("dummy");
  assert.equal(module.lab, true);
  assert.equal(module.units["boss"]!.entry, 31146);
  assert.equal(creatureName(module, 31146, "enGB"), "Heroic Training Dummy");
  assert.equal(creatureName(module, 31146, "deDE"), "Heroische Trainingsattrappe");
  const { world } = buildScenario({ playbook: book(), seed: 1, start: "pull", difficulty: "10n" });
  const dummy = world.units.find((u) => u.kind === "boss")!;
  assert.equal(dummy.level, 83);
  assert.equal(dummy.maxHp, Math.ceil(13945 * 1721.76));
  assert.equal(dummy.keepsHealth, true);
  assert.equal(isAttackable(world, dummy), true, "the raid's spells and bots may hit it");
  assert.equal(unitDef(world, dummy)!.entry, 31146);
});

test("it stands in Lord Marrowgar's room; the sheets there have Chill of the Throne, which touches only dodge", () => {
  const module = bossOf("dummy"), his = bossOf("marrowgar");
  assert.equal(module.room.map, 631);
  assert.equal(module.room.floor, his.room.floor);
  assert.deepEqual(module.room.lines, []);
  const { world } = buildScenario({ playbook: book(), seed: 1, start: "pull", difficulty: "10n" });
  const mage = world.units.find((u) => u.cls === "mage")!;
  assert.deepEqual(mage.sheet, sheetOf({ cls: "mage", role: "ranged", race: lookFor(mage.name, "mage").race, icc: true }));
  const tank = (icc: boolean) => sheetOf({ cls: "deathknight", role: "tank", race: 1, icc });
  assert.notEqual(tank(true).realDodge, tank(false).realDodge);
  for (const key of ["spellCrit", "spellHit", "spellHaste", "meleeCrit", "maxHealth", "maxMana"] as const) assert.equal(tank(true)[key], tank(false)[key], key);
});

test("a mage alone: it pulls (no tank needed), the dummy never attacks or casts, and stands with its full health after ten minutes", () => {
  const r = simulate({ playbook: book(), seed: 1, start: "pull", difficulty: "10n", seconds: LAB, toEnd: true, every: 5000 });
  const first = r.frames[0]!.units;
  const dummy = first.find((u) => u.kind === "boss")!, mage = first.find((u) => u.cls === "mage")!;
  assert.equal(first.filter((u) => u.kind === "player").length, 1);
  assert.ok(eventsOf(r.events, "combat").some((e) => e.on), "the fight began");
  assert.equal(r.summary.over, null);
  assert.ok(r.seconds >= 600, `${r.seconds} s`);
  const end = r.frames.at(-1)!.units.find((u) => u.id === dummy.id)!;
  assert.deepEqual([end.alive, end.hp], [true, end.maxHp]);
  for (const ev of r.events) {
    if ((ev.e === "damage" || ev.e === "miss") && ev.source === dummy.id) assert.fail(`it attacked: ${JSON.stringify(ev)}`);
    if ((ev.e === "cast" || ev.e === "spell") && ev.unit === dummy.id) assert.fail(`it cast: ${JSON.stringify(ev)}`);
  }
  const hits = eventsOf(r.events, "damage").filter((e) => e.source === mage.id && e.unit === dummy.id);
  assert.ok(hits.length > 300 && hits.every((e) => e.amount > 0), `${hits.length} hits, each logged in full`);
  assert.equal(eventsOf(r.events, "spell").filter((e) => e.spell === 0).length, 0, "a mage who pulls casts no taunt");
});

test("a whole raid: the dummy still stands with its full health after ten minutes", () => {
  const playbook = { ...book(), raid: DEFAULT_RAID.map((m) => ({ ...m })) };
  const r = simulate({ playbook, seed: 7, start: "pull", difficulty: "10n", seconds: LAB, toEnd: true, every: 5000 });
  const end = r.frames.at(-1)!.units.find((u) => u.kind === "boss")!;
  assert.deepEqual([end.alive, end.hp, r.summary.over, r.summary.deaths], [true, end.maxHp, null, []]);
  const dealt = eventsOf(r.events, "damage").filter((e) => e.unit === end.id).reduce((a, e) => a + e.amount, 0);
  assert.ok(dealt > 1_000_000, `${dealt} dealt`);
});

test("a lab needs no tank; another fight still does", () => {
  const mage = [{ name: "A", cls: "mage", role: "ranged" as const }];
  assert.equal(raidProblem(mage), "the raid has no tank");
  assert.equal(raidProblem(mage, { tank: false }), null);
  const marrowgar = { ...(JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook), raid: mage };
  assert.throws(() => buildScenario({ playbook: marrowgar, seed: 1, start: "pull", difficulty: "10n" }), /no tank/);
});

test("the stored dummy playbook names only the engine's triggers and has both languages", async () => {
  const { missingWords } = await import("../src/engine/playbook.ts");
  const b = book();
  assert.equal(b.boss, "dummy");
  assert.deepEqual(b.phases.filter((p) => !["normal", "countdown", "pull"].includes(p.when)).map((p) => p.id), []);
  assert.deepEqual(missingWords(b), []);
});
```

- [ ] **Step 4: Run it and see it fail**

Run: `node --test tests/engine-dummy.test.ts`
Expected: FAIL with `no boss module "dummy"`.

- [ ] **Step 5: `BossModule.lab`**

In `src/engine/boss.ts`, in `BossModule` after `cap: number;`:

```ts
  /**
   * A lab target (the training dummy, S1d), not a fight: the raid need not hold a tank, its first player pulls when no
   * tank does, and the training page does not offer it.
   */
  lab?: true;
```

- [ ] **Step 6: The raid without a tank**

In `src/engine/raid.ts`, change `raidProblem` and `raidOf`:

```ts
/** Why a raid cannot be fought, or null when it can; `tank: false` for a lab target (BossModule.lab), which needs none. */
export function raidProblem(raid: readonly RaidMember[], needs: { tank: boolean } = { tank: true }): string | null {
```

Change its last check to `if (needs.tank && !raid.some((m) => m.role === "tank")) return "the raid has no tank";`. Then:

```ts
/** The playbook's raid, checked; a raid that cannot be fought is an error, never another raid. */
export function raidOf(book: Playbook, needs: { tank: boolean } = { tank: true }): readonly RaidMember[] {
  const raid = book.raid ?? DEFAULT_RAID;
  const problem = raidProblem(raid, needs);
```

Grep `raidOf(` and `raidProblem(` in `src/` and `tools/`; every other caller keeps the default.

- [ ] **Step 7: The puller and the taunt**

In `src/engine/scenario.ts`, in `buildScenario`, change `raidOf(book)` to `raidOf(book, { tank: module.lab !== true })`. Change the puller's two lines:

```ts
  run.puller = tankSlot ? run.members[tankSlot.id]?.[0] ?? null : null;
  run.mainTank = run.puller;
```

to:

```ts
  const tank = tankSlot ? run.members[tankSlot.id]?.[0] ?? null : null;
  // A lab target (BossModule.lab) is pulled by the raid's first player when no tank is there to.
  run.puller = tank ?? (module.lab ? players[0]?.id ?? null : null);
  run.mainTank = tank;
```

In `starter`, change `if (run.start === "pull") emit(world, { e: "spell", unit: puller.id, spell: TAUNT[puller.cls ?? ""] ?? 0, target: b.id });` to:

```ts
  // The tank's taunt at the pull; a player without one (a mage pulling the lab's dummy) simply attacks.
  const taunt = TAUNT[puller.cls ?? ""];
  if (run.start === "pull" && taunt !== undefined) emit(world, { e: "spell", unit: puller.id, spell: taunt, target: b.id });
```

`TAUNT` (bots.ts l.30) covers warrior, paladin, deathknight and druid, which are all of `CLASS_ROLES`' tanks, so every run that had a puller keeps its event. Confirm that list before going on.

- [ ] **Step 8: The module**

Create `src/engine/bosses/dummy/index.ts`:

```ts
// The Heroic Training Dummy (stage S1d, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "The lab and the
// editor"): the rotation lab's target, its own entry in the tactics editor's boss list. AzerothCore's npc_training_dummy
// (.pb-build/src/server/scripts/World/npcs_special.cpp l.310–356) is a NullCreatureAI: it never attacks, casts or moves
// (no systems here), and its DamageTaken sets each hit's damage to 0 after the combat log has it (l.317–319), so its health
// never moves (Unit.keepsHealth) while the meter sees every hit.
// creature_template 31146: level 83, rank 3 (boss), unit_class 1, HealthModifier 1721.76, speed_run 1; its health
// ceil(basehp2 13945 × 1721.76) (creature_classlevelstats 83/1; CreatureData.h l.313–316 GenerateHealth); display 27510
// (creature_template_model, scale 1), creature_model_info 27510 CombatReach 2.5.
// It stands where Lord Marrowgar does, in his room (map 631): the sheets have Chill of the Throne, which touches only
// dodge. The lab's run is ten minutes after the pull timer (cap).
// Not built: its combat ending 5 s after a player's last direct hit (l.314–316, l.320–349); the bots never stop within
// the run. A lab target (BossModule.lab): the raid needs no tank.

import type { BossModule } from "../../boss.ts";
import type { Unit, World } from "../../types.ts";
import type { Vec } from "../../geometry.ts";
import { addUnit, emit } from "../../world.ts";
import { addThreat } from "../../combat.ts";
import { marrowgar } from "../marrowgar/index.ts";
import texts from "./texts.json" with { type: "json" };

export const DUMMY = {
  entry: 31146,
  display: 27510,
  level: 83,
  health: Math.ceil(13945 * 1721.76),
  combatReach: 2.5,
  /** 7 yd/s × creature_template speed_run 1 (it never moves). */
  runSpeed: 7,
} as const;

function spawn(world: World, at: Vec, facing: number): Unit {
  return addUnit(world, {
    kind: "boss", name: "Heroic Training Dummy", level: DUMMY.level, pos: at, facing,
    combatReach: DUMMY.combatReach, runSpeed: DUMMY.runSpeed, maxHp: DUMMY.health, keepsHealth: true,
    ai: { script: "dummy", engaged: false },
  });
}

/** Attacked, it enters combat (JustEnteredCombat, l.314–317); the engine's fight is the world's. */
function engage(world: World, dummy: Unit, by: Unit): void {
  if (dummy.ai["engaged"]) return;
  dummy.ai["engaged"] = true;
  world.combatStart = world.time;
  addThreat(dummy, by, 1);
  emit(world, { e: "combat", on: true });
}

export const dummy: BossModule = {
  id: "dummy",
  lab: true,
  // Lord Marrowgar's room, without his Bone Storm line.
  room: { ...marrowgar.room, lines: [] },
  // The pull timer (10 s) and the lab's ten minutes.
  cap: 610,
  show: { casts: [], swings: [], hud: [], timeline: [], icons: {}, zones: [] },
  texts: { names: texts.names, yells: texts.texts },
  spells: {},
  units: { boss: { entry: DUMMY.entry, display: DUMMY.display, attackable: true, staysDead: true } },
  timers: {},
  counters: {},
  triggers: [],
  zones: () => [],
  pursuits: () => [],
  marks: () => [],
  checks: [],
  incapacitating: [],
  charms: [],
  targets: [],
  mechanics: {},
  reactions: {},
  spawn,
  engage,
  systems: { ai: [], effects: [] },
  starts: [],
};
```

If `npx tsc` refuses `texts.texts` (an empty JSON array types as `never[]`), type it as `texts.texts as BossText[]` with `BossText` from `../../boss.ts`.

In `src/engine/bosses/index.ts`, import it and add it last, so the registry's first is still Marrowgar:

```ts
import { dummy } from "./dummy/index.ts";

export const BOSSES: Readonly<Record<string, BossModule>> = { marrowgar, deathwhisper, saurfang, dummy };
```

- [ ] **Step 9: The playbook**

Create `server/playbooks/dummy.json`. The dummy faces east (Marrowgar's spawn facing, 0). The raid is one Fire Mage; the owner adds players in the raid setup.

```json
{
  "version": 2,
  "boss": "dummy",
  "title": "Heroic Training Dummy",
  "middle": [-401.4, 2211.1],
  "allow": ["avoid aoe"],
  "raid": [{ "name": "Almaamanar", "cls": "mage", "role": "ranged" }],
  "slots": [
    { "id": "mt", "label": { "enGB": "Main tank", "deDE": "Haupttank" }, "color": "#c79c6e", "who": { "role": "tank", "index": 1 } },
    { "id": "ot", "label": { "enGB": "Off tank", "deDE": "Offtank" }, "color": "#a0784a", "who": { "role": "tank", "index": 2 } },
    { "id": "melee", "label": { "enGB": "Melee", "deDE": "Nahkämpfer" }, "color": "#ff7d0a", "who": { "role": "melee" } },
    { "id": "ranged", "label": { "enGB": "Ranged", "deDE": "Fernkämpfer" }, "color": "#69ccf0", "who": { "role": "ranged" } },
    { "id": "healers", "label": { "enGB": "Healers", "deDE": "Heiler" }, "color": "#40c040", "who": { "role": "healer" } },
    { "id": "hunters", "label": { "enGB": "Hunters", "deDE": "Jäger" }, "color": "#abd473", "who": { "role": "hunter" } }
  ],
  "phases": [
    {
      "id": "normal",
      "label": { "enGB": "Lab", "deDE": "Labor" },
      "when": "normal",
      "notes": {
        "enGB": "The rotation lab: everyone hits the dummy for ten minutes. It never attacks and never dies.",
        "deDE": "Das Rotationslabor: Alle schlagen zehn Minuten auf die Attrappe. Sie greift nie an und stirbt nie."
      },
      "places": {
        "mt": { "mode": "fixed", "at": [-398.4, 2211.1] },
        "ot": { "mode": "fixed", "at": [-398.4, 2213.6] },
        "melee": { "mode": "boss", "distance": 3, "angle": 180 },
        "ranged": { "mode": "spread", "center": "point", "at": [-419.4, 2211.1], "radius": 5 },
        "healers": { "mode": "fixed", "at": [-414.4, 2218.1] },
        "hunters": { "mode": "fixed", "at": [-419.4, 2203.1] }
      }
    }
  ]
}
```

- [ ] **Step 10: Run the tests**

Run: `node --test tests/engine-dummy.test.ts tests/engine-boss-modules.test.ts tests/engine-names.test.ts tests/engine-hooks.test.ts`
Expected: PASS. The whole-raid test takes a few seconds.

- [ ] **Step 11: The whole suite, types and the reference runs**

Run `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`. Expected: all pass, `all 36 runs identical`.

- [ ] **Step 12: Stage**

`git add src/engine/boss.ts src/engine/bosses/index.ts src/engine/bosses/dummy/index.ts src/engine/bosses/dummy/texts.json src/engine/raid.ts src/engine/scenario.ts server/playbooks/dummy.json tests/engine-dummy.test.ts`

---

### Task 3: the meter by spell

A player's damage gets lines by spell. A spell's direct hits and its periodic ticks are separate lines; the periodic one is labelled as such. So Pyroblast has two lines, Living Bomb's ticks (55360) and its explosion (55362) are two, and Ignite (12654) is its own. Each line counts:
- casts: the player's `spell` events of that spell (for a triggered spell, such as Ignite or the explosion, the times it went off). They go on the direct line, or on the periodic one when the spell has no direct line.
- hits and crits: its damage events, non-crit and crit.
- misses: its `miss` events, on the same line as the casts.
- resisted: the points partial resists took.

Only spells that dealt damage or missed get a line, so Evocation does not.

**Files:**
- Modify: `src/tactics/meter.ts`, `src/tactics/Inspector.ts` (`renderMeter`), `src/tactics/labels.ts`, `src/tactics/styles.ts`, `src/tactics/main.ts` (the spells it loads)
- Create: `src/tactics/pageSpells.ts`
- Test: `tests/tactics-meter-spells.test.ts`

- [ ] **Step 1: Read what the mage's events carry**

Read `src/engine/spells/scripts/mage.ts` l.55–100 (Ignite: `castTriggered` and the queued cast 400 ms later) and l.225–240 (Living Bomb's explosion). Read `src/engine/spells/cast.ts` l.257–275 (`launch`: the `spell` event at launch, before the hit) and l.500–520 (a tick's damage with `tick: true`). Confirm that a queued Ignite emits its `spell` event when it goes off. If it does not, its line shows 0 casts; say so in the report.

- [ ] **Step 2: Write the failing test**

Create `tests/tactics-meter-spells.test.ts`:

```ts
// S1d Task 3: a player's damage by spell (tactics/meter.ts meterSpellRows) and the spells the page loads (pageSpells.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { meterRows, meterSpellRows } from "../src/tactics/meter.ts";
import { pageSpells } from "../src/tactics/pageSpells.ts";
import { simulate, type FrameUnit, type Recording } from "../src/engine/recording.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { DEFAULT_RAID } from "../src/engine/raid.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const D = 0, M = 1, P = 2;
const unit = (id: number, kind: string, name: string, cls?: string): FrameUnit =>
  ({ id, kind, name, slot: null, cls, x: 0, y: 0, facing: 0, hp: 1, maxHp: 1, alive: true, auras: [], auraEnds: [] }) as FrameUnit;
const recording = (events: StreamEvent[]): Recording => ({
  boss: "dummy", seconds: 60, events,
  summary: { over: null, bossOff: 0, deaths: [], stages: [], bossHp: 100, engaged: 0, checks: [] },
  frames: [{ t: 0, stage: null, bossFrame: 0, orders: {}, marks: [], units: [unit(D, "boss", "Dummy"), unit(M, "player", "Mage", "mage"), unit(P, "player", "Priest", "priest")] }],
});

const events: StreamEvent[] = [
  { t: 1000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 1800, e: "damage", source: M, unit: D, spell: 42833, amount: 10000 },
  { t: 2000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 2800, e: "miss", source: M, unit: D, spell: 42833 },
  { t: 3000, e: "spell", unit: M, spell: 42833, target: D },
  { t: 3800, e: "damage", source: M, unit: D, spell: 42833, amount: 20000, crit: true, resisted: 700 },
  { t: 4200, e: "spell", unit: M, spell: 12654, target: D },
  { t: 6200, e: "damage", source: M, unit: D, spell: 12654, amount: 800, tick: true },
  { t: 8000, e: "spell", unit: M, spell: 55360, target: D },
  { t: 8200, e: "damage", source: M, unit: D, spell: 12654, amount: 800, tick: true },
  { t: 11000, e: "damage", source: M, unit: D, spell: 55360, amount: 1500, tick: true },
  { t: 14000, e: "damage", source: M, unit: D, spell: 55360, amount: 1600, tick: true, crit: true },
  { t: 20000, e: "spell", unit: M, spell: 55362, target: D },
  { t: 20000, e: "damage", source: M, unit: D, spell: 55362, amount: 4000 },
  { t: 21000, e: "spell", unit: M, spell: 42891, target: D },
  { t: 22000, e: "damage", source: M, unit: D, spell: 42891, amount: 15000 },
  { t: 25000, e: "damage", source: M, unit: D, spell: 42891, amount: 500, tick: true },
  { t: 30000, e: "spell", unit: M, spell: 12051, target: M },
  { t: 31000, e: "damage", source: M, unit: P, spell: 42833, amount: 999 },
  { t: 50000, e: "damage", source: M, unit: D, spell: 42833, amount: 7777 },
];

test("damage by spell: direct and periodic lines apart; casts and misses on the direct line, else the periodic one", () => {
  const rows = meterSpellRows(recording(events), 40000, M);
  const line = (key: string) => rows.find((r) => r.key === key);
  assert.deepEqual(rows.map((r) => r.key), ["42833:hit", "42891:hit", "55362:hit", "55360:tick", "12654:tick", "42891:tick"]);
  assert.deepEqual(line("42833:hit"), { key: "42833:hit", spell: 42833, periodic: false, total: 30000, share: 30000 / 54200, casts: 3, hits: 1, crits: 1, misses: 1, resisted: 700 });
  assert.deepEqual([line("12654:tick")!.casts, line("12654:tick")!.hits, line("12654:tick")!.total], [1, 2, 1600]);
  assert.deepEqual([line("55360:tick")!.casts, line("55360:tick")!.hits, line("55360:tick")!.crits], [1, 1, 1], "Living Bomb's ticks carry its casts");
  assert.deepEqual([line("55362:hit")!.casts, line("55362:hit")!.hits], [1, 1], "the explosion is its own line");
  assert.deepEqual([line("42891:hit")!.casts, line("42891:tick")!.casts, line("42891:tick")!.hits], [1, 0, 1], "Pyroblast's casts on its direct line");
  assert.equal(rows.some((r) => r.spell === 12051), false, "Evocation dealt no damage");
  assert.ok(Math.abs(rows.reduce((a, r) => a + r.share, 0) - 1) < 1e-9);
  assert.deepEqual(meterSpellRows(recording(events), 0, M), []);
});

test("a spell that only missed has a line with its casts and misses", () => {
  const rows = meterSpellRows(recording([
    { t: 1000, e: "spell", unit: M, spell: 42873, target: D },
    { t: 1000, e: "miss", source: M, unit: D, spell: 42873 },
  ]), 5000, M);
  assert.deepEqual(rows.map((r) => [r.key, r.casts, r.misses, r.total]), [["42873:hit", 1, 1, 0]]);
});

test("in a dummy run the lines add up to the player's damage, with Ignite and Living Bomb's ticks and explosion apart", () => {
  const book = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  const r = simulate({ playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 120, every: 1000 });
  const mage = r.frames[0]!.units.find((u) => u.cls === "mage")!;
  const end = r.seconds * 1000;
  const rows = meterSpellRows(r, end, mage.id);
  assert.equal(rows.reduce((a, x) => a + x.total, 0), meterRows(r, "done", end).find((x) => x.id === mage.id)!.total);
  for (const key of ["42833:hit", "12654:tick", "55360:tick", "55362:hit"]) assert.ok(rows.some((x) => x.key === key), key);
});

test("the page loads every spell a player's damage or miss names, in the dummy's and Marrowgar's runs", () => {
  const dummyBook = { ...(JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook), raid: DEFAULT_RAID.map((m) => ({ ...m })) };
  const golden = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  for (const [boss, playbook] of [["dummy", dummyBook], ["marrowgar", golden]] as const) {
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 120, every: 5000 });
    const players = new Set(r.frames[0]!.units.filter((u) => u.kind === "player").map((u) => u.id));
    const loaded = new Set(pageSpells(bossOf(boss)));
    const named = new Set(r.events.flatMap((e) => ((e.e === "damage" || e.e === "miss") && players.has(e.source) && e.spell !== 0 ? [e.spell] : [])));
    assert.deepEqual([...named].filter((id) => !loaded.has(id)), [], boss);
  }
});
```

Check the expected order of the first test by hand. The lines' totals are 30000 (`42833:hit`), 15000 (`42891:hit`), 4000 (`55362:hit`), 3100 (`55360:tick`), 1600 (`12654:tick`) and 500 (`42891:tick`), in that order. The sum is 54200.

- [ ] **Step 3: Run it and see it fail**

Run: `node --test tests/tactics-meter-spells.test.ts`
Expected: FAIL. `meterSpellRows` and `pageSpells.ts` do not exist.

- [ ] **Step 4: `meterSpellRows`**

Append to `src/tactics/meter.ts`. Also extend the file's header comment: "and a player's damage by spell (meterSpellRows)".

```ts
/**
 * A spell's line in a player's damage: its direct hits, or (periodic) its ticks. Casts (the player's spell events of it:
 * for a triggered spell, the times it went off) and misses go on its direct line, or on its periodic one when it has no
 * direct line. Hits are its non-crit damage events, crits its crit ones; resisted: the points partial resists took.
 */
export interface MeterSpellRow { key: string; spell: number; periodic: boolean; total: number; share: number; casts: number; hits: number; crits: number; misses: number; resisted: number }

/** One player's damage by spell up to `upTo` (ms of the run), largest first: only spells that dealt damage or missed. */
export function meterSpellRows(r: Recording, upTo: number, player: number): MeterSpellRow[] {
  const units = unitsOf(r);
  const onEnemy = (id: number) => units.get(id)?.kind !== "player";
  const rows = new Map<string, MeterSpellRow>();
  const row = (spell: number, periodic: boolean): MeterSpellRow => {
    const key = `${spell}:${periodic ? "tick" : "hit"}`;
    let have = rows.get(key);
    if (!have) { have = { key, spell, periodic, total: 0, share: 0, casts: 0, hits: 0, crits: 0, misses: 0, resisted: 0 }; rows.set(key, have); }
    return have;
  };
  const casts = new Map<number, number>(), misses = new Map<number, number>();
  for (const e of r.events) {
    if (e.t > upTo) break;
    if (e.e === "damage" && e.source === player && onEnemy(e.unit)) {
      const line = row(e.spell, e.tick === true);
      line.total += e.amount;
      if (e.crit) line.crits++; else line.hits++;
      line.resisted += e.resisted ?? 0;
    } else if (e.e === "miss" && e.source === player && onEnemy(e.unit)) misses.set(e.spell, (misses.get(e.spell) ?? 0) + 1);
    else if (e.e === "spell" && e.unit === player && e.spell !== 0) casts.set(e.spell, (casts.get(e.spell) ?? 0) + 1);
  }
  // A spell that only missed gets a direct line.
  for (const spell of misses.keys()) if (!rows.has(`${spell}:hit`) && !rows.has(`${spell}:tick`)) row(spell, false);
  for (const line of rows.values()) {
    if (line.periodic && rows.has(`${line.spell}:hit`)) continue;
    line.casts = casts.get(line.spell) ?? 0;
    line.misses = misses.get(line.spell) ?? 0;
  }
  const sum = [...rows.values()].reduce((a, x) => a + x.total, 0);
  return [...rows.values()].map((x) => ({ ...x, share: sum > 0 ? x.total / sum : 0 })).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}
```

- [ ] **Step 5: The spells the page loads**

Create `src/tactics/pageSpells.ts`:

```ts
// The spells whose names and icons the tactics editor loads from the gateway (Spell.dbc in the page's locale): the boss
// module's (names.ts spellsNamed and its vocabulary), the tanks' defensives, and the rotations' (S1d): every kit spell,
// every name a rotation may use (character/specs.ts KITS, ROTATION_SPELLS) and every {spell:…} in the rotations' notes.
// A name not loaded is an error in the page (decision 10), so tests/tactics-meter-spells.test.ts checks that every spell a
// player's damage names is here.

import type { BossModule } from "../engine/boss.ts";
import { spellsNamed } from "../engine/names.ts";
import { DEFENSIVE_SPELLS } from "../engine/defensives.ts";
import { KITS, ROTATION_SPELLS } from "../engine/character/specs.ts";
import { ROTATION_SOURCES } from "../engine/rotations.ts";

/** The Icons key of a spell's icon (the rotation list, the meter). */
export const spellIconKey = (spell: number): string => `spell:${spell}`;

/** Every spell the rotations and the meter's caster lines can name. */
export function rotationSpells(): number[] {
  const ids = new Set<number>([...Object.values(KITS).flat(), ...Object.values(ROTATION_SPELLS).flatMap((names) => Object.values(names))]);
  for (const raw of Object.values(ROTATION_SOURCES)) for (const m of JSON.stringify(raw).matchAll(/\{spell:(\d+)\}/g)) ids.add(Number(m[1]));
  return [...ids];
}

/** Every spell the page names for this boss. */
export function pageSpells(module: BossModule): number[] {
  return [...new Set([...spellsNamed(module), ...Object.values(module.spells), ...DEFENSIVE_SPELLS, ...rotationSpells()])];
}
```

`ROTATION_SOURCES` comes in Task 4. For this task, add it to `src/engine/rotations.ts` now. Replace its body below the imports:

```ts
/** The rotation files as written (server/rotations/<file>.json), by file name. */
export const ROTATION_SOURCES: Readonly<Record<string, unknown>> = { "fire-mage": fireMage };

const loaded = Object.entries(ROTATION_SOURCES).map(([file, raw]) => ({ file, rotation: loadRotation(raw) }));

export const ROTATIONS: Readonly<Record<string, ResolvedRotation>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.rotation])));
```

In `src/tactics/main.ts`, import `pageSpells`, `rotationSpells` and `spellIconKey` from `./pageSpells.ts`. Change the line `const spellIds = [...new Set([...spellsNamed(module), ...Object.values(module.spells), ...DEFENSIVE_SPELLS])];` to `const spellIds = pageSpells(module);`, and fix the comment above it. Remove `spellsNamed` from that file's import if it is now unused, and keep `DEFENSIVE_SPELLS` (the icons use it). Add these icons to the `Icons.load` map:

```ts
      // The rotations' spells (the Rotation tab's list).
      ...Object.fromEntries(rotationSpells().map((id) => [spellIconKey(id), record(id).icon])),
```

- [ ] **Step 6: The labels**

In `src/tactics/labels.ts`, add after `meterPlayers` in enGB:

```ts
  meterBySpell: "By spell",
  meterByTarget: "By target",
  meterPeriodic: "(periodic)",
  meterCounts: "{casts} casts · {hits} hits · {crits} crits ({rate} %) · {misses} misses",
  meterResisted: "{n} resisted",
```

and in deDE:

```ts
  meterBySpell: "Nach Zauber",
  meterByTarget: "Nach Ziel",
  meterPeriodic: "(periodisch)",
  meterCounts: "Wirken {casts} · Treffer {hits} · Kritisch {crits} ({rate} %) · Verfehlt {misses}",
  meterResisted: "{n} widerstanden",
```

- [ ] **Step 7: The meter's lines in the Inspector**

In `src/tactics/Inspector.ts`, import `meterSpellRows` beside `meterParts`. In `renderMeter`, after `const sub = document.createElement("h3"); sub.textContent = picked.name; root.append(sub);`, add:

```ts
    // Damage by spell (meter.ts meterSpellRows): direct and periodic lines apart, with casts, hits, crits and misses.
    if (this.#meterMode === "done") {
      const spells = meterSpellRows(r, upTo, picked.id);
      const stop = spells[0]?.total ?? 0;
      const by = document.createElement("h3"); by.textContent = l.meterBySpell; root.append(by);
      for (const s of spells) {
        const line = document.createElement("div"); line.className = "meter-row part";
        line.innerHTML = `<i></i><span class="n"></span><span class="v"></span>`;
        const bar = line.querySelector("i")!;
        bar.style.width = `${stop > 0 ? ((s.total / stop) * 100).toFixed(1) : 0}%`;
        bar.style.background = "#b8702a";
        line.querySelector(".n")!.textContent = s.spell === 0 ? l.meterModel : `${e.names.spell(s.spell)}${s.periodic ? ` ${l.meterPeriodic}` : ""}`;
        line.querySelector(".v")!.textContent = `${whole2(s.total)} (${formatNumber(l, s.share * 100, 1, true)} %)`;
        if (s.resisted > 0) line.title = l.meterResisted.replace("{n}", whole2(s.resisted));
        const landed = s.hits + s.crits;
        const counts = document.createElement("div"); counts.className = "meter-counts";
        counts.textContent = l.meterCounts.replace("{casts}", String(s.casts)).replace("{hits}", String(s.hits)).replace("{crits}", String(s.crits))
          .replace("{rate}", formatNumber(l, landed > 0 ? (s.crits / landed) * 100 : 0, 1, true)).replace("{misses}", String(s.misses));
        root.append(line, counts);
      }
      const byTarget = document.createElement("h3"); byTarget.textContent = l.meterByTarget; root.append(byTarget);
    }
```

The existing breakdown (by target kind for damage) follows unchanged. `e.names.spell` throws for a spell not loaded, as decision 10 wants; the last test of step 2 keeps that from happening.

In `src/tactics/styles.ts`, add after the `.meter-row .v` rule:

```css
#tactics .meter-counts { color: #8b95a3; font-size: 11px; margin: 0 6px 4px; }
```

- [ ] **Step 8: Run the tests**

Run: `node --test tests/tactics-meter-spells.test.ts tests/tactics-meter.test.ts tests/tactics-labels.test.ts`
Expected: PASS. If the last test of step 2 names a spell, add its source to `pageSpells` (for example a bot's ability table) and cite it there. Never filter the test.

- [ ] **Step 9: Types, suite, reference runs; stage**

Run `npx tsc --noEmit -p .`, `npm test` and `node tools/golden.ts` (`all 36 runs identical`). Then stage:

`git add src/tactics/meter.ts src/tactics/pageSpells.ts src/tactics/Inspector.ts src/tactics/labels.ts src/tactics/styles.ts src/tactics/main.ts src/engine/rotations.ts tests/tactics-meter-spells.test.ts`

---

### Task 4: rotation problems as data, and the store

`loadRotation`'s errors stay English messages for the tools. Each one now also carries its problem as data: a code, and the entry and condition it is in, 0-based. The pages word them in both locales. The dev server's `/__rotation/<file>` is keyed by file name, because a spec such as `mage:ranged` has a colon. It reads and writes `server/rotations/<file>.json` and refuses anything `loadRotation` refuses.

**Files:**
- Modify: `src/engine/rotation.ts` (`loadRotation`, new `RotationError`), `src/engine/rotations.ts` (`ROTATION_FILES`), `vite.config.ts`
- Create: `src/engine/rotationStore.ts`
- Test: `tests/engine-rotation-load.test.ts` (append), `tests/engine-rotation-store.test.ts`

- [ ] **Step 1: Write the failing tests**

Append to `tests/engine-rotation-load.test.ts`. Use the file's existing imports; add `RotationError` to the import from `../src/engine/rotation.ts` and `readFileSync` if it is missing.

```ts
test("a refused rotation's error carries its problem as data: the code, the entry and the condition (0-based)", () => {
  const base = JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8"));
  const problem = (change: (r: any) => void) => {
    const r = structuredClone(base);
    change(r);
    try { loadRotation(r); } catch (error) { assert.ok(error instanceof RotationError, String(error)); return error.problem; }
    return null;
  };
  assert.deepEqual(problem((r) => { r.entries[2].when[0].manaBelow = 0; }), { code: "percent", entry: 2, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[0].when[0] = { buff: "hotStreak", stacksAtLeast: 0 }; }), { code: "stacks", entry: 0, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[1].when[0] = { debuff: "livingBomb", mine: true, remainsBelow: null }; }), { code: "seconds", entry: 1, cond: 0 });
  assert.deepEqual(problem((r) => { r.entries[4].cast = "hotStreak"; }), { code: "kit", entry: 4 });
  assert.deepEqual(problem((r) => { r.entries[4].cast = "frostbolt"; }), { code: "spell", entry: 4 });
  assert.deepEqual(problem((r) => { r.entries[5].id = r.entries[0].id; }), { code: "id", entry: 5 });
  assert.deepEqual(problem((r) => { r.entries = []; }), { code: "entries" });
  assert.deepEqual(problem((r) => { delete r.source; }), { code: "source" });
  assert.equal(problem(() => {}), null);
});
```

Create `tests/engine-rotation-store.test.ts`:

```ts
// S1d Task 4: the dev server's rotation store (/__rotation/<file>, src/engine/rotationStore.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rotationFile, rotationPost } from "../src/engine/rotationStore.ts";
import { ROTATION_FILES } from "../src/engine/rotations.ts";

const text = readFileSync("server/rotations/fire-mage.json", "utf8");

test("the files are the rotations', by file name: fire-mage holds mage:ranged", () => {
  assert.deepEqual(ROTATION_FILES, { "mage:ranged": "fire-mage" });
  assert.deepEqual(rotationFile("fire-mage"), { status: 200, text: "ok", spec: "mage:ranged" });
  assert.equal(rotationFile("Fire_Mage").status, 400);
  assert.equal(rotationFile("frost-mage").status, 404);
});

test("a save is written as two-space JSON with a newline, only when loadRotation takes it and it is this file's spec", () => {
  const ok = rotationPost("fire-mage", text);
  assert.equal(ok.status, 200);
  assert.deepEqual(JSON.parse(ok.write!), JSON.parse(text));
  assert.ok(ok.write!.endsWith("}\n") && ok.write!.includes('\n  "spec": "mage:ranged"'));
  assert.equal(rotationPost("fire-mage", "{ nope").status, 400);
  assert.match(rotationPost("fire-mage", JSON.stringify({ ...JSON.parse(text), spec: "warlock:ranged" })).text, /not the rotation of mage:ranged/);
  const bad = JSON.parse(text);
  bad.entries[2].when[0].manaBelow = 0;
  const refused = rotationPost("fire-mage", JSON.stringify(bad));
  assert.deepEqual([refused.status, refused.write], [400, undefined]);
  assert.match(refused.text, /manaBelow/);
  assert.equal(rotationPost("frost-mage", text).status, 404);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/engine-rotation-load.test.ts tests/engine-rotation-store.test.ts`
Expected: FAIL. `RotationError`, `ROTATION_FILES` and `rotationStore.ts` do not exist.

- [ ] **Step 3: `RotationError` and the codes**

In `src/engine/rotation.ts`, add before `loadRotation`:

```ts
/** What is wrong with a rotation, as data for the pages (tactics/rotationWords.ts): a code and where (0-based). */
export type RotationProblemCode = "shape" | "spec" | "source" | "words" | "spell" | "kit" | "id" | "boolean" | "seconds" | "stacks" | "percent" | "entries" | "castable";
export interface RotationProblem { code: RotationProblemCode; entry?: number; cond?: number }
/** loadRotation's error: its message names the rotation and the entry (the tools'); `problem` says the same as data. */
export class RotationError extends Error {
  readonly problem: RotationProblem;
  constructor(problem: RotationProblem, message: string) {
    super(message);
    this.name = "RotationError";
    this.problem = problem;
  }
}
```

The project has `erasableSyntaxOnly`, so the class uses no parameter properties. Then rewrite `loadRotation`'s error sites. The messages stay word for word; each `err` gains a code and a place:

```ts
export function loadRotation(raw: unknown, tables: RotationTables = { kits: KITS, names: ROTATION_SPELLS }): ResolvedRotation {
  const r = (raw ?? {}) as Record<string, unknown>;
  type At = { entry?: number; cond?: number };
  const err = (code: RotationProblemCode, what: string, at: At = {}): RotationError =>
    new RotationError({ code, ...at }, `rotation "${typeof r.spec === "string" ? r.spec : "?"}": ${what}`);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw err("shape", "a rotation is an object");
  for (const key of Object.keys(r)) if (!ROTATION_KEYS.includes(key)) throw err("shape", `unknown field "${key}"`);
  const spec = r.spec;
  if (typeof spec !== "string" || !tables.kits[spec]) throw err("spec", `spec ${JSON.stringify(spec)} has no kit (src/engine/character/specs.ts KITS)`);
  const kit = tables.kits[spec]!;
  const names = tables.names[spec];
  if (!names) throw err("spec", `no spell names for ${spec} (src/engine/character/specs.ts ROTATION_SPELLS)`);
  const s = r.source as Record<string, unknown> | undefined;
  if (!s || typeof s !== "object" || !["site", "title", "url", "read"].every((k) => typeof s[k] === "string" && (s[k] as string).length > 0))
    throw err("source", "its source (site, title, url, read: the guide it follows) is missing");
  const words = (w: unknown, path: string, at: At = {}): void => {
    if (w === undefined) return;
    if (typeof w !== "object" || w === null || CLIENT_LOCALES.some((l) => typeof (w as Record<string, unknown>)[l] !== "string")) throw err("words", `${path} needs both enGB and deDE`, at);
  };
  words(r.notes, "its notes");
  const spellOf = (name: unknown, path: string, at: At): number => {
    if (typeof name !== "string") throw err("spell", `${path}: a spell name is a string`, at);
    const id = names[name];
    if (id === undefined) throw err("spell", `${path}: unknown spell name "${name}" (src/engine/character/specs.ts ROTATION_SPELLS["${spec}"])`, at);
    return id;
  };
  const kitSpell = (name: unknown, path: string, at: At): number => {
    const id = spellOf(name, path, at);
    if (!kit.includes(id)) throw err("kit", `${path}: ${String(name)} (${id}) is not a spell of the kit (src/engine/character/specs.ts KITS["${spec}"])`, at);
    return id;
  };
  const check = (rawCond: unknown, path: string, at: At): Check => {
    if (typeof rawCond !== "object" || rawCond === null || Array.isArray(rawCond)) throw err("shape", `${path}: a condition is an object`, at);
    const c = rawCond as Record<string, unknown>;
    const keys = Object.keys(c).filter((k) => k !== "mine").sort().join(",");
    const found = SHAPES.find(([, shape]) => [shape.name, shape.arg].filter((k) => k !== undefined).sort().join(",") === keys);
    if (!found) throw err("shape", `${path}: ${JSON.stringify(rawCond)} is not one of the conditions (buff up / remainsBelow / stacksAtLeast, debuff up / remainsBelow, cooldownReady, manaBelow, targetHpBelow, moving)`, at);
    const [kind, shape] = found;
    if ("mine" in c && (shape.name !== "debuff" || c.mine !== true)) throw err("shape", `${path}: "mine" can only be true, on a debuff (a debuff condition reads this caster's own debuffs)`, at);
    const spell = shape.name === "cooldownReady" ? kitSpell(c.cooldownReady, path, at) : shape.name ? spellOf(c[shape.name], path, at) : 0;
    const value = shape.arg === undefined ? true : c[shape.arg];
    switch (shape.type) {
      case "boolean": if (typeof value !== "boolean") throw err("boolean", `${path}: "${shape.arg}" needs a boolean`, at); break;
      case "seconds": if (typeof value !== "number" || !Number.isFinite(value) || value < 0) throw err("seconds", `${path}: "${shape.arg}" needs seconds, 0 or more`, at); break;
      case "stacks": if (typeof value !== "number" || !Number.isInteger(value) || value < 1) throw err("stacks", `${path}: "${shape.arg}" needs a whole number of stacks, 1 or more`, at); break;
      case "percent": if (typeof value !== "number" || !(value > 0 && value <= 100)) throw err("percent", `${path}: "${shape.arg}" needs a percentage between 0 and 100`, at); break;
      case "none": break;
    }
    return { kind, spell, arg: value as number | boolean };
  };
  if (!Array.isArray(r.entries) || r.entries.length === 0) throw err("entries", "no entries");
  const ids = new Set<string>();
  const entries = (r.entries as unknown[]).map((rawEntry, n): ResolvedEntry => {
    const at = { entry: n };
    if (typeof rawEntry !== "object" || rawEntry === null || Array.isArray(rawEntry)) throw err("shape", `entry ${n}: an entry is an object`, at);
    const e = rawEntry as Record<string, unknown>;
    for (const key of Object.keys(e)) if (!ENTRY_KEYS.includes(key)) throw err("shape", `entry ${n}: unknown field "${key}"`, at);
    if (typeof e.id !== "string" || !/^[a-z0-9-]+$/.test(e.id)) throw err("id", `entry ${n}: entry id ${JSON.stringify(e.id)} must be lower-case letters, digits and dashes`, at);
    if (ids.has(e.id)) throw err("id", `entry "${e.id}" twice`, at);
    ids.add(e.id);
    const where = `entry "${e.id}"`;
    if (e.off !== undefined && e.off !== true) throw err("shape", `${where}: "off" is true or absent`, at);
    if (e.when !== undefined && !Array.isArray(e.when)) throw err("shape", `${where}: "when" is a list of conditions`, at);
    words(e.notes, `${where}'s notes`, at);
    const when = ((e.when ?? []) as unknown[]).map((c, i) => check(c, `${where} condition ${i}`, { entry: n, cond: i }));
    return { id: e.id, spell: kitSpell(e.cast, `${where} cast`, at), off: e.off === true, when };
  });
  const spells = [...new Set(entries.map((e) => e.spell))];
  for (const id of spells) {
    try { checkCastable(spellInfo(id), false); } catch (error) {
      const name = Object.keys(names).find((k) => names[k] === id) ?? String(id);
      throw err("castable", `${name} (${id}): ${(error as Error).message}`, { entry: entries.findIndex((e) => e.spell === id) });
    }
  }
  return { spec, entries, spells };
}
```

Before pasting, diff it against the staged `loadRotation` (`git diff --cached src/engine/rotation.ts`). Only the `err` calls and the `at` arguments may differ. If the staged code has changed since this plan was written, keep its rules and add the codes to it.

- [ ] **Step 4: `ROTATION_FILES`**

In `src/engine/rotations.ts`, add below `ROTATIONS` (Task 3 made `loaded`):

```ts
/** Each spec's rotation file (server/rotations/<file>.json), by KITS key: the dev server's /__rotation/<file> store. */
export const ROTATION_FILES: Readonly<Record<string, string>> = Object.freeze(Object.fromEntries(loaded.map((l) => [l.rotation.spec, l.file])));
if (Object.keys(ROTATION_FILES).length !== loaded.length) throw new Error("rotations.ts: two rotation files hold the same spec");
```

Update the file's header comment: S1d's editor saves the files through the dev server (`rotationStore.ts`, `vite.config.ts rotations()`).

- [ ] **Step 5: The store**

Create `src/engine/rotationStore.ts`:

```ts
// The rotation files' store (stage S1d): what the dev server's /__rotation/<file> (vite.config.ts rotations()) answers, as
// pure functions, so its rules are tested without a server. A file is one of rotations.ts ROTATION_FILES. A save must be
// that file's spec's rotation and pass loadRotation, the check the engine makes at import: an invalid rotation is never
// written. Written as two-space JSON with a newline, as the playbooks are.

import { loadRotation } from "./rotation.ts";
import { ROTATION_FILES } from "./rotations.ts";

export interface StoreAnswer { status: number; text: string; write?: string; spec?: string }

/** The spec a rotation file holds (status 200), or the answer refusing the name. */
export function rotationFile(name: string): StoreAnswer {
  if (!/^[a-z0-9-]+$/.test(name)) return { status: 400, text: "bad name" };
  const spec = Object.keys(ROTATION_FILES).find((s) => ROTATION_FILES[s] === name);
  if (!spec) return { status: 404, text: `no rotation file "${name}" (src/engine/rotations.ts ROTATION_FILES)` };
  return { status: 200, text: "ok", spec };
}

/** A POST's answer: the file's text to write, or why not. */
export function rotationPost(name: string, body: string): StoreAnswer {
  const file = rotationFile(name);
  if (file.status !== 200) return file;
  let parsed: unknown;
  try { parsed = JSON.parse(body); } catch { return { status: 400, text: "not JSON" }; }
  if ((parsed as { spec?: unknown } | null)?.spec !== file.spec) return { status: 400, text: `not the rotation of ${file.spec}` };
  try { loadRotation(parsed); } catch (error) { return { status: 400, text: error instanceof Error ? error.message : String(error) }; }
  return { status: 200, text: "ok", write: `${JSON.stringify(parsed, null, 2)}\n` };
}
```

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-rotation-load.test.ts tests/engine-rotation-store.test.ts tests/engine-rotation-decide.test.ts`
Expected: PASS. The old messages are unchanged, so S1c's tests keep passing.

- [ ] **Step 7: Read Vite's hot update and config bundling**

Read `node_modules/vite/dist/node/index.d.ts` for `handleHotUpdate` (its context's `file`, and that returning `[]` sends no update). Find in Vite's code (`node_modules/vite/dist/node/chunks/`, grep `onFileChange` and `handleHotUpdate`) that the module graph is invalidated before the plugins' `handleHotUpdate` runs. Then the next page load gets the saved file, while no page reloads on a save. If Vite 6.4.3 runs it the other way round, say so in the report. The editor reads its drafts through GET either way (Task 6), so only the training page's static import would be stale until it reloads.

- [ ] **Step 8: The dev server's store**

In `vite.config.ts`, import `normalizePath` from `"vite"` beside `defineConfig`, and `rotationFile` and `rotationPost` from `"./src/engine/rotationStore.ts"`. Add after `playbooks()`:

```ts
/**
 * The rotation editor's store (src/tactics/RotationTab.ts, stage S1d), dev server only: GET and POST /__rotation/<file>
 * read and write server/rotations/<file>.json, by src/engine/rotationStore.ts's rules. A saved rotation does not reload
 * the open pages (handleHotUpdate): the editor holds its own drafts, and the next page load imports the new file.
 */
function rotations(): Plugin {
  const folder = resolve(import.meta.dirname, "server/rotations");
  return {
    name: "wotlk-web-rotations",
    handleHotUpdate({ file }) {
      if (normalizePath(file).startsWith(`${normalizePath(folder)}/`)) return [];
    },
    configureServer(server) {
      server.middlewares.use("/__rotation/", (request, response) => {
        const name = (request.url ?? "").replace(/^\//, "").split("?")[0] ?? "";
        const known = rotationFile(name);
        if (known.status !== 200) { response.statusCode = known.status; response.end(known.text); return; }
        const file = resolve(folder, `${name}.json`);
        if (request.method === "GET") {
          readFile(file, "utf8").then((text) => { response.setHeader("content-type", "application/json"); response.end(text); },
            () => { response.statusCode = 404; response.end("no rotation"); });
          return;
        }
        if (request.method !== "POST") { response.statusCode = 405; response.end(); return; }
        let body = "";
        request.on("data", (chunk) => { body += chunk; if (body.length > 1_000_000) request.destroy(); });
        request.on("end", () => {
          const answer = rotationPost(name, body);
          if (answer.write === undefined) { response.statusCode = answer.status; response.end(answer.text); return; }
          writeFile(file, answer.write).then(() => response.end("ok"), (error: unknown) => { response.statusCode = 500; response.end(String(error)); });
        });
      });
    },
  };
}
```

Add it to `plugins: [playbooks(), rotations(), grounds()]`.

- [ ] **Step 9: Check the store in the running dev server**

Start the preview server `web` (`.claude/launch.json`). Vite now bundles the engine into its config, through `rotationStore.ts`. If the server does not start, read its log (`preview_logs`) and fix the cause. If the cause is the engine's JSON imports in Vite's config bundler, stop and report. Then:

```bash
curl -s http://127.0.0.1:5174/__rotation/fire-mage | head -c 80
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:5174/__rotation/frost-mage
curl -s -X POST --data-binary '{"spec":"mage:ranged"}' http://127.0.0.1:5174/__rotation/fire-mage
```

Expected: the file's first bytes, `404`, and a 400 text naming the missing source. Never POST a valid body here: it would rewrite the staged file.

- [ ] **Step 10: Types, suite, reference runs; stage**

Run `npx tsc --noEmit -p .`, `npm test` and `node tools/golden.ts` (`all 36 runs identical`). Then stage:

`git add src/engine/rotation.ts src/engine/rotations.ts src/engine/rotationStore.ts vite.config.ts tests/engine-rotation-load.test.ts tests/engine-rotation-store.test.ts`

---

### Task 5: the editor's model and its words

The form of one condition is flat:
- a kind: buff on me, my debuff on the target, cooldown, my mana, the target's health, moving;
- a subject: a spell name, for buff, debuff and cooldown;
- a comparison;
- a number, where the comparison takes one.

It maps one to one onto the closed list of `Cond`. The edit operations are pure: they return a new rotation and never change their input. `checkRotation` runs `loadRotation` on the draft as it would be saved (JSON, so an empty number is `null`) and returns its problem as data. The words are our own labels; spell names are filled in by the page from Spell.dbc.

**Files:**
- Create: `src/tactics/rotationEdit.ts`, `src/tactics/rotationWords.ts`
- Modify: `src/tactics/labels.ts` (`rotation`)
- Test: `tests/tactics-rotation-edit.test.ts`, `tests/tactics-rotation-words.test.ts`, `tests/tactics-labels.test.ts` (append)

- [ ] **Step 1: Write the failing tests**

Create `tests/tactics-rotation-edit.test.ts`:

```ts
// S1d Task 5: the rotation editor's model (tactics/rotationEdit.ts): the condition form, the edit operations, checkRotation.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Rotation } from "../src/engine/rotation.ts";
import { ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import {
  FORM, addCond, addEntry, checkOf, checkRotation, condOf, formOf, moveEntry, newCond, newId, removeCond, removeEntry, setCast, setCond,
  specSpells, toggleEntry, withForm, type FormKind,
} from "../src/tactics/rotationEdit.ts";

const base = JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8")) as Rotation;
const spells = specSpells("mage:ranged");

test("the casts are the kit's named spells; the subjects every name, the auras the rotation reads first", () => {
  assert.deepEqual(spells.kit, ["fireball", "pyroblast", "scorch", "fireBlast", "livingBomb", "evocation"]);
  assert.equal(spells.aura[0], "hotStreak");
  assert.deepEqual([...spells.aura].sort(), Object.keys(ROTATION_SPELLS["mage:ranged"]!).sort());
});

test("every condition of the starting rotation reads into the form and back unchanged", () => {
  for (const entry of base.entries) for (const c of entry.when ?? []) assert.deepEqual(condOf(formOf(c)), c);
});

test("checkOf: a condition as decide() reads it", () => {
  const names = ROTATION_SPELLS["mage:ranged"]!;
  assert.deepEqual(checkOf({ debuff: "livingBomb", mine: true, up: false }, names), { kind: "debuffUp", spell: 55360, arg: false });
  assert.deepEqual(checkOf({ manaBelow: 35 }, names), { kind: "manaBelow", spell: 0, arg: 35 });
  assert.deepEqual(checkOf({ cooldownReady: "fireBlast" }, names), { kind: "cooldownReady", spell: 42873, arg: true });
});

test("withForm: a new kind keeps a subject it can take, else takes its first; a new comparison takes its default number", () => {
  const stacks = { kind: "buff", subject: "hotStreak", compare: "stacksAtLeast", value: 2 } as const;
  assert.deepEqual(withForm(stacks, { kind: "debuff" }, spells), { kind: "debuff", subject: "hotStreak", compare: "up", value: null });
  assert.deepEqual(withForm(stacks, { kind: "mana" }, spells), { kind: "mana", subject: null, compare: "below", value: 35 });
  assert.deepEqual(withForm(stacks, { kind: "targetHp" }, spells), { kind: "targetHp", subject: null, compare: "below", value: 20 });
  assert.deepEqual(withForm(stacks, { kind: "cooldown" }, spells), { kind: "cooldown", subject: "fireball", compare: "ready", value: null });
  assert.deepEqual(withForm(stacks, { compare: "remainsBelow" }, spells), { kind: "buff", subject: "hotStreak", compare: "remainsBelow", value: 3 });
  assert.deepEqual(withForm(stacks, { value: null }, spells), { ...stacks, value: null });
  assert.deepEqual(condOf(formOf(newCond(spells))), { buff: "hotStreak", up: true });
});

test("every kind and comparison, from its defaults, makes a valid rotation", () => {
  for (const kind of Object.keys(FORM) as FormKind[]) for (const compare of FORM[kind].compares) {
    const form = withForm(withForm(formOf(newCond(spells)), { kind }, spells), { compare }, spells);
    assert.equal(checkRotation(addCond(base, 4, condOf(form))).ok, true, `${kind} ${compare}`);
  }
});

test("the entry operations: add, remove, move, toggle, set the spell; the input is never changed", () => {
  const frozen = JSON.stringify(base);
  const added = addEntry(base, "scorch");
  assert.deepEqual(added.entries.at(-1), { id: "scorch", cast: "scorch" });
  assert.equal(addEntry(added, "scorch").entries.at(-1)!.id, "scorch-2");
  assert.equal(newId(base, "fireBlast"), "fire-blast");
  assert.deepEqual(moveEntry(base, 4, 0).entries.map((e) => e.id), ["fireball", "hot-streak", "living-bomb", "evocation", "improved-scorch", "fire-blast-moving"]);
  assert.equal(moveEntry(base, 0, -1), base);
  assert.equal(moveEntry(base, 5, 6), base);
  assert.equal(toggleEntry(base, 3).entries[3]!.off, undefined);
  assert.equal(toggleEntry(base, 0).entries[0]!.off, true);
  assert.deepEqual(removeEntry(base, 5).entries.map((e) => e.id), base.entries.slice(0, 5).map((e) => e.id));
  assert.equal(setCast(base, 4, "scorch").entries[4]!.cast, "scorch");
  assert.equal(JSON.stringify(base), frozen);
  for (const r of [added, moveEntry(base, 4, 0), toggleEntry(base, 3), removeEntry(base, 5), setCast(base, 4, "scorch")]) assert.equal(checkRotation(r).ok, true);
});

test("the condition operations: add, set, remove; removing the last leaves no when", () => {
  assert.equal(removeCond(base, 0, 0).entries[0]!.when, undefined);
  assert.deepEqual(setCond(base, 2, 0, { manaBelow: 20 }).entries[2]!.when, [{ manaBelow: 20 }]);
  assert.deepEqual(addCond(base, 4, { moving: false }).entries[4]!.when, [{ moving: false }]);
});

test("an invalid draft is a problem with its place, never a valid rotation", () => {
  const empty = setCond(base, 2, 0, condOf(withForm(formOf(base.entries[2]!.when![0]!), { value: null }, spells)));
  assert.deepEqual(checkRotation(empty), { ok: false, problem: { code: "percent", entry: 2, cond: 0 } });
  assert.deepEqual(checkRotation(setCond(base, 0, 0, { buff: "hotStreak", stacksAtLeast: 0 })), { ok: false, problem: { code: "stacks", entry: 0, cond: 0 } });
  const none = base.entries.reduce((acc) => removeEntry(acc, 0), base);
  assert.deepEqual(checkRotation(none), { ok: false, problem: { code: "entries" } });
});
```

Create `tests/tactics-rotation-words.test.ts`:

```ts
// S1d Task 5: a rotation in words (tactics/rotationWords.ts), our own labels with the spells' names from game data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LABELS } from "../src/tactics/labels.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { condText, holdText, problemText, traceText, valueText } from "../src/tactics/rotationWords.ts";

const EN: Record<number, string> = { 48108: "Hot Streak", 55360: "Living Bomb", 22959: "Improved Scorch", 42873: "Fire Blast" };
const DE: Record<number, string> = { 48108: "Kampfeshitze", 55360: "Lebende Bombe", 22959: "Verbessertes Versengen", 42873: "Feuerschlag" };
const en = (id: number) => EN[id]!, de = (id: number) => DE[id]!;
const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8")));

test("conditions in words, in each language", () => {
  assert.equal(condText(LABELS.enGB, { kind: "buffUp", spell: 48108, arg: true }, en), "Hot Streak is on me");
  assert.equal(condText(LABELS.deDE, { kind: "buffUp", spell: 48108, arg: false }, de), "Kampfeshitze ist nicht auf mir");
  assert.equal(condText(LABELS.deDE, { kind: "debuffRemainsBelow", spell: 22959, arg: 2.5 }, de), "Verbessertes Versengen von mir auf dem Ziel fehlt oder endet in unter 2,5 s");
  assert.equal(condText(LABELS.enGB, { kind: "debuffUp", spell: 55360, arg: false }, en), "my Living Bomb is not on the target (and none on its way)");
  assert.equal(condText(LABELS.enGB, { kind: "cooldownReady", spell: 42873, arg: true }, en), "Fire Blast is off cooldown");
  assert.equal(condText(LABELS.enGB, { kind: "manaBelow", spell: 0, arg: Number.NaN }, en), "my mana is below ? %");
  assert.equal(condText(LABELS.deDE, { kind: "moving", spell: 0, arg: true }, de), "ich bewege mich");
});

test("the seen value in the reader's way", () => {
  assert.equal(valueText(LABELS.deDE, { kind: "manaBelow", spell: 0, arg: 35 }, 41.27), "41,3 %");
  assert.equal(valueText(LABELS.enGB, { kind: "debuffRemainsBelow", spell: 22959, arg: 5 }, null), "no end");
  assert.equal(valueText(LABELS.enGB, { kind: "targetHpBelow", spell: 0, arg: 20 }, null), "no target");
  assert.equal(valueText(LABELS.deDE, { kind: "buffUp", spell: 48108, arg: true }, false), "nein");
  assert.equal(valueText(LABELS.enGB, { kind: "buffStacksAtLeast", spell: 48108, arg: 2 }, 1), "1");
});

test("trace items, holds and problems in words", () => {
  assert.equal(traceText(LABELS.enGB, { entry: "improved-scorch", off: true }, rotation, en), "switched off");
  assert.equal(traceText(LABELS.enGB, { entry: "evocation", cond: 0, value: 80 }, rotation, en), "my mana is below 35 %: no (seen: 80.0 %)");
  assert.equal(traceText(LABELS.deDE, { entry: "hot-streak", cond: 0, value: false }, rotation, de), "Kampfeshitze ist auf mir: nein (gesehen: nein)");
  assert.equal(traceText(LABELS.deDE, { entry: "fireball", refused: "gcd" }, rotation, de), "jetzt nicht wirkbar: globale Abklingzeit");
  assert.throws(() => traceText(LABELS.enGB, { entry: "fireball", cond: 3, value: 1 }, rotation, en), /condition 3 of entry "fireball"/);
  assert.equal(holdText(LABELS.deDE, "fight"), "wartet auf den Kampf");
  assert.equal(problemText(LABELS.enGB, { code: "percent", entry: 2, cond: 0 }), "Entry 3, condition 1: a percentage above 0, at most 100");
  assert.equal(problemText(LABELS.deDE, { code: "entries" }), "mindestens ein Eintrag");
});
```

Append to `tests/tactics-labels.test.ts`:

```ts
test("the rotation's labels have every key in both languages", () => {
  const { enGB, deDE } = LABELS;
  const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v).map((x) => `${k}.${x}`) : [k])).sort();
  assert.deepEqual(keys(deDE.rotation), keys(enGB.rotation));
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test tests/tactics-rotation-edit.test.ts tests/tactics-rotation-words.test.ts tests/tactics-labels.test.ts`
Expected: FAIL. The modules and `LABELS.enGB.rotation` do not exist.

- [ ] **Step 3: The labels**

In `src/tactics/labels.ts`, add at the end of enGB (before `editTactics`). The `satisfies` clauses make each table name every code, refusal and hold; import `CastRefusal`, `Hold` and `RotationProblemCode` as types.

```ts
  /** The Rotation tab (S1d): {spell} is a spell's name from Spell.dbc, {n} a number in the reader's way. */
  rotation: {
    hint: "Every bot of this class and role casts by this list, in every fight: the first entry that is on, whose conditions all hold and whose spell can be cast now (cooldown, mana, range and moving are checked by themselves).",
    file: "Saved in {file}.",
    and: "and",
    always: "always",
    off: "off",
    on: "on",
    traceAt: "Decision at {time} s",
    traceNone: "No decision yet at this moment.",
    chose: "casts {spell}",
    nothing: "nothing to cast: every entry was passed over",
    traceOff: "switched off",
    traceFailed: "{condition}: no (seen: {value})",
    traceRefused: "cannot be cast now: {reason}",
    yes: "yes",
    no: "no",
    noEnd: "no end",
    noTarget: "no target",
    lastValid: "The preview shows the last valid rotation.",
    invalidStatus: "A rotation is not valid: not saved",
    addEntry: "Add an entry",
    removeEntry: "Remove",
    addCond: "Add a condition (all must hold)",
    removeCond: "Remove this condition",
    problemEntry: "Entry {entry}",
    problemCond: "Entry {entry}, condition {cond}",
    conds: {
      buffUp: "{spell} is on me", buffDown: "{spell} is not on me",
      buffRemainsBelow: "{spell} on me is missing or ends within {n} s",
      buffStacksAtLeast: "{spell} on me has at least {n} stacks",
      debuffUp: "my {spell} is on the target (or on its way)", debuffDown: "my {spell} is not on the target (and none on its way)",
      debuffRemainsBelow: "my {spell} on the target is missing or ends within {n} s",
      cooldownReady: "{spell} is off cooldown",
      manaBelow: "my mana is below {n} %", targetHpBelow: "the target's health is below {n} %",
      moving: "I am moving", standing: "I am standing still",
    },
    kinds: { buff: "Buff on me", debuff: "My debuff on the target", cooldown: "Cooldown", mana: "My mana", targetHp: "Target's health", moving: "Moving" },
    compares: { up: "is up", down: "is not up", remainsBelow: "missing or ends within (s)", stacksAtLeast: "stacks at least", ready: "is ready", below: "below (%)", yes: "yes", no: "no" },
    refusals: { casting: "a cast is under way", dead: "dead", cooldown: "on cooldown", gcd: "global cooldown", target: "no valid target", range: "out of range", power: "not enough mana", moving: "moving" } satisfies Record<CastRefusal, string>,
    holds: { fight: "waits for the fight", busy: "busy with another order (crowd control, trap, flight)", charmed: "charmed", incapacitated: "cannot act", target: "no living target", threat: "holds back: its threat is close to the tank's" } satisfies Record<Hold, string>,
    problems: {
      shape: "not a rotation's structure", spec: "no spells for this class and role", source: "the guide it follows is missing",
      words: "a note lacks a language", spell: "an unknown spell", kit: "not one of the class's spells", id: "the entry's name is taken or not valid",
      boolean: "yes or no", seconds: "seconds, 0 or more", stacks: "a whole number of stacks, 1 or more", percent: "a percentage above 0, at most 100",
      entries: "at least one entry", castable: "the engine cannot cast this spell yet",
    } satisfies Record<RotationProblemCode, string>,
  },
```

And in deDE:

```ts
  rotation: {
    hint: "Jeder Bot dieser Klasse und Rolle wirkt nach dieser Liste, in jedem Kampf: der erste Eintrag, der an ist, dessen Bedingungen alle gelten und dessen Zauber jetzt wirkbar ist (Abklingzeit, Mana, Reichweite und Bewegung werden von selbst geprüft).",
    file: "Gespeichert in {file}.",
    and: "und",
    always: "immer",
    off: "aus",
    on: "an",
    traceAt: "Entscheidung bei {time} s",
    traceNone: "In diesem Moment noch keine Entscheidung.",
    chose: "wirkt {spell}",
    nothing: "nichts zu wirken: jeder Eintrag wurde übergangen",
    traceOff: "ausgeschaltet",
    traceFailed: "{condition}: nein (gesehen: {value})",
    traceRefused: "jetzt nicht wirkbar: {reason}",
    yes: "ja",
    no: "nein",
    noEnd: "kein Ende",
    noTarget: "kein Ziel",
    lastValid: "Die Vorschau zeigt die letzte gültige Rotation.",
    invalidStatus: "Eine Rotation ist ungültig: nicht gespeichert",
    addEntry: "Eintrag hinzufügen",
    removeEntry: "Entfernen",
    addCond: "Bedingung hinzufügen (alle müssen gelten)",
    removeCond: "Diese Bedingung entfernen",
    problemEntry: "Eintrag {entry}",
    problemCond: "Eintrag {entry}, Bedingung {cond}",
    conds: {
      buffUp: "{spell} ist auf mir", buffDown: "{spell} ist nicht auf mir",
      buffRemainsBelow: "{spell} auf mir fehlt oder endet in unter {n} s",
      buffStacksAtLeast: "{spell} auf mir hat mindestens {n} Stapel",
      debuffUp: "{spell} von mir ist auf dem Ziel (oder unterwegs)", debuffDown: "{spell} von mir ist nicht auf dem Ziel (und keiner unterwegs)",
      debuffRemainsBelow: "{spell} von mir auf dem Ziel fehlt oder endet in unter {n} s",
      cooldownReady: "{spell} hat keine Abklingzeit",
      manaBelow: "mein Mana ist unter {n} %", targetHpBelow: "das Leben des Ziels ist unter {n} %",
      moving: "ich bewege mich", standing: "ich stehe still",
    },
    kinds: { buff: "Stärkung auf mir", debuff: "Meine Schwächung auf dem Ziel", cooldown: "Abklingzeit", mana: "Mein Mana", targetHp: "Leben des Ziels", moving: "Bewegung" },
    compares: { up: "ist aktiv", down: "ist nicht aktiv", remainsBelow: "fehlt oder endet in unter (s)", stacksAtLeast: "Stapel mindestens", ready: "ist bereit", below: "unter (%)", yes: "ja", no: "nein" },
    refusals: { casting: "ein Zauber läuft", dead: "tot", cooldown: "Abklingzeit", gcd: "globale Abklingzeit", target: "kein gültiges Ziel", range: "außer Reichweite", power: "nicht genug Mana", moving: "in Bewegung" },
    holds: { fight: "wartet auf den Kampf", busy: "mit einer anderen Anweisung beschäftigt (Kontrolle, Falle, Flucht)", charmed: "beherrscht", incapacitated: "handlungsunfähig", target: "kein lebendes Ziel", threat: "hält sich zurück: seine Bedrohung ist nahe der des Tanks" },
    problems: {
      shape: "keine Rotationsstruktur", spec: "keine Zauber für diese Klasse und Rolle", source: "der Leitfaden, dem sie folgt, fehlt",
      words: "einer Notiz fehlt eine Sprache", spell: "ein unbekannter Zauber", kit: "keiner der Zauber der Klasse", id: "der Name des Eintrags ist vergeben oder ungültig",
      boolean: "ja oder nein", seconds: "Sekunden, 0 oder mehr", stacks: "eine ganze Zahl Stapel, 1 oder mehr", percent: "ein Prozentwert über 0, höchstens 100",
      entries: "mindestens ein Eintrag", castable: "die Engine kann diesen Zauber noch nicht wirken",
    },
  },
```

Also add the tab's name and the lab's training note to both. enGB, after `tabMeter`: `tabRotation: "Rotation",` and, after `saveFirst`: `labNoTraining: "The lab has no training run yet",`. deDE: `tabRotation: "Rotation",` and `labNoTraining: "Das Labor hat noch keinen Trainingslauf",`.

- [ ] **Step 4: The model**

Create `src/tactics/rotationEdit.ts`:

```ts
// The Rotation tab's editor model (stage S1d; the owner's choice: a flat form, Fable's advice): one condition as a flat
// form (kind, subject, comparison, number) that maps one to one onto rotation.ts's closed list of conditions, and the edit
// operations on a rotation as pure functions (each returns a new rotation, never changes its input). checkRotation is
// loadRotation on the draft as it would be saved; an invalid draft is its problem, as data, never a rotation.

import { loadRotation, RotationError, type Check, type Cond, type ResolvedRotation, type Rotation, type RotationProblem } from "../engine/rotation.ts";
import { KITS, ROTATION_SPELLS } from "../engine/character/specs.ts";

export type FormKind = "buff" | "debuff" | "cooldown" | "mana" | "targetHp" | "moving";
export type Compare = "up" | "down" | "remainsBelow" | "stacksAtLeast" | "ready" | "below" | "yes" | "no";
/** One condition in the form: its kind, its spell name (buff, debuff, cooldown), its comparison and its number (null when empty). */
export interface CondForm { kind: FormKind; subject: string | null; compare: Compare; value: number | null }

/** Per kind: the names its subject is one of (any name a rotation reads, or the kit's casts, or none) and its comparisons, the first the default. */
export const FORM: Readonly<Record<FormKind, { subject: "aura" | "kit" | null; compares: readonly Compare[] }>> = {
  buff: { subject: "aura", compares: ["up", "down", "remainsBelow", "stacksAtLeast"] },
  debuff: { subject: "aura", compares: ["up", "down", "remainsBelow"] },
  cooldown: { subject: "kit", compares: ["ready"] },
  mana: { subject: null, compares: ["below"] },
  targetHp: { subject: null, compares: ["below"] },
  moving: { subject: null, compares: ["yes", "no"] },
};

export const takesNumber = (compare: Compare): boolean => compare === "remainsBelow" || compare === "stacksAtLeast" || compare === "below";
/** A comparison's starting number: 3 s, 1 stack, 35 % mana (the starting rotation's Evocation), 20 % health. */
function defaultValue(kind: FormKind, compare: Compare): number | null {
  if (compare === "remainsBelow") return 3;
  if (compare === "stacksAtLeast") return 1;
  if (compare === "below") return kind === "mana" ? 35 : 20;
  return null;
}

/** A spec's names (character/specs.ts): the kit's casts in table order, and every name, those outside the kit (auras) first. */
export interface SpecSpells { kit: string[]; aura: string[] }
export function specSpells(spec: string): SpecSpells {
  const names = ROTATION_SPELLS[spec], kit = KITS[spec];
  if (!names || !kit) throw new Error(`no rotation spells for ${spec} (src/engine/character/specs.ts)`);
  const all = Object.keys(names);
  const casts = all.filter((n) => kit.includes(names[n]!));
  return { kit: casts, aura: [...all.filter((n) => !casts.includes(n)), ...casts] };
}

/** A condition from the file into the form; one outside the closed list is an error (the drafts come checked). */
export function formOf(c: Cond): CondForm {
  const o = c as Record<string, unknown>;
  const compare = (): Pick<CondForm, "compare" | "value"> =>
    "up" in o ? { compare: o.up ? "up" : "down", value: null }
    : "remainsBelow" in o ? { compare: "remainsBelow", value: o.remainsBelow as number | null }
    : { compare: "stacksAtLeast", value: o.stacksAtLeast as number | null };
  if ("buff" in o) return { kind: "buff", subject: o.buff as string, ...compare() };
  if ("debuff" in o) return { kind: "debuff", subject: o.debuff as string, ...compare() };
  if ("cooldownReady" in o) return { kind: "cooldown", subject: o.cooldownReady as string, compare: "ready", value: null };
  if ("manaBelow" in o) return { kind: "mana", subject: null, compare: "below", value: o.manaBelow as number | null };
  if ("targetHpBelow" in o) return { kind: "targetHp", subject: null, compare: "below", value: o.targetHpBelow as number | null };
  if ("moving" in o) return { kind: "moving", subject: null, compare: o.moving ? "yes" : "no", value: null };
  throw new Error(`not a condition of the closed list: ${JSON.stringify(c)}`);
}

/** The form as the file writes it (a debuff is always the caster's own, `mine`); an empty number stays empty (NaN, null in JSON). */
export function condOf(f: CondForm): Cond {
  const s = f.subject ?? "", n = f.value ?? Number.NaN;
  switch (f.kind) {
    case "buff": return f.compare === "remainsBelow" ? { buff: s, remainsBelow: n } : f.compare === "stacksAtLeast" ? { buff: s, stacksAtLeast: n } : { buff: s, up: f.compare === "up" };
    case "debuff": return f.compare === "remainsBelow" ? { debuff: s, mine: true, remainsBelow: n } : { debuff: s, mine: true, up: f.compare === "up" };
    case "cooldown": return { cooldownReady: s };
    case "mana": return { manaBelow: n };
    case "targetHp": return { targetHpBelow: n };
    case "moving": return { moving: f.compare === "yes" };
  }
}

/**
 * A change to a form: a new kind keeps a subject it can take (else its first) and a comparison it has (else its first);
 * a new kind or comparison takes its starting number, unless the change names one.
 */
export function withForm(form: CondForm, patch: Partial<CondForm>, spells: SpecSpells): CondForm {
  const kind = patch.kind ?? form.kind;
  const shape = FORM[kind];
  const list = shape.subject ? spells[shape.subject] : [];
  const subject = shape.subject === null ? null : patch.subject ?? (form.subject !== null && list.includes(form.subject) ? form.subject : list[0] ?? null);
  const compare = patch.compare ?? (shape.compares.includes(form.compare) ? form.compare : shape.compares[0]!);
  const value = "value" in patch ? patch.value ?? null : kind !== form.kind || compare !== form.compare ? defaultValue(kind, compare) : form.value;
  return { kind, subject, compare, value };
}

/** A new condition: the first aura is up. */
export const newCond = (spells: SpecSpells): Cond => condOf(withForm({ kind: "buff", subject: null, compare: "up", value: null }, {}, spells));

/** A condition as decide() reads it (rotation.ts Check), for its words; the draft's own spell names. */
export function checkOf(c: Cond, names: Readonly<Record<string, number>>): Check {
  const f = formOf(c);
  const spell = f.subject === null ? 0 : names[f.subject] ?? 0;
  const n = f.value ?? Number.NaN;
  switch (f.kind) {
    case "buff": return f.compare === "remainsBelow" ? { kind: "buffRemainsBelow", spell, arg: n } : f.compare === "stacksAtLeast" ? { kind: "buffStacksAtLeast", spell, arg: n } : { kind: "buffUp", spell, arg: f.compare === "up" };
    case "debuff": return f.compare === "remainsBelow" ? { kind: "debuffRemainsBelow", spell, arg: n } : { kind: "debuffUp", spell, arg: f.compare === "up" };
    case "cooldown": return { kind: "cooldownReady", spell, arg: true };
    case "mana": return { kind: "manaBelow", spell: 0, arg: n };
    case "targetHp": return { kind: "targetHpBelow", spell: 0, arg: n };
    case "moving": return { kind: "moving", spell: 0, arg: f.compare === "yes" };
  }
}

const clone = (r: Rotation): Rotation => structuredClone(r);

/** A new entry's id from its spell's name ("fireBlast" → "fire-blast"), numbered when taken. */
export function newId(r: Rotation, cast: string): string {
  const stem = cast.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  let id = stem, n = 2;
  while (r.entries.some((e) => e.id === id)) id = `${stem}-${n++}`;
  return id;
}
export function addEntry(r: Rotation, cast: string): Rotation { const next = clone(r); next.entries.push({ id: newId(r, cast), cast }); return next; }
export function removeEntry(r: Rotation, i: number): Rotation { const next = clone(r); next.entries.splice(i, 1); return next; }
/** The entry at `i` moved to `to`; out of bounds, the rotation as it is. */
export function moveEntry(r: Rotation, i: number, to: number): Rotation {
  if (to < 0 || to >= r.entries.length || i === to) return r;
  const next = clone(r);
  const [entry] = next.entries.splice(i, 1);
  next.entries.splice(to, 0, entry!);
  return next;
}
export function toggleEntry(r: Rotation, i: number): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  if (entry.off) delete entry.off; else entry.off = true;
  return next;
}
export function setCast(r: Rotation, i: number, cast: string): Rotation { const next = clone(r); next.entries[i]!.cast = cast; return next; }
export function addCond(r: Rotation, i: number, cond: Cond): Rotation { const next = clone(r); (next.entries[i]!.when ??= []).push(cond); return next; }
export function setCond(r: Rotation, i: number, j: number, cond: Cond): Rotation { const next = clone(r); next.entries[i]!.when![j] = cond; return next; }
export function removeCond(r: Rotation, i: number, j: number): Rotation {
  const next = clone(r), entry = next.entries[i]!;
  entry.when!.splice(j, 1);
  if (!entry.when!.length) delete entry.when;
  return next;
}

/** The draft as it would be saved (JSON: an empty number is null), through loadRotation: the rotation, or its problem. */
export function checkRotation(r: Rotation): { ok: true; rotation: ResolvedRotation } | { ok: false; problem: RotationProblem } {
  try { return { ok: true, rotation: loadRotation(JSON.parse(JSON.stringify(r))) }; } catch (error) {
    if (error instanceof RotationError) return { ok: false, problem: error.problem };
    throw error;
  }
}
```

- [ ] **Step 5: The words**

Create `src/tactics/rotationWords.ts`:

```ts
// A rotation in words (stage S1d): conditions, the values decide() saw, trace items, holds and problems, in our own labels
// (labels.ts rotation, enGB and deDE) with the spells' names from Spell.dbc, which the page passes as `spell`.

import type { Check, Hold, ResolvedRotation, RotationProblem, TraceItem } from "../engine/rotation.ts";
import { formatNumber, type Labels } from "./labels.ts";

const fill = (template: string, values: Record<string, string>): string => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? `{${key}}`);
/** A condition's number; an empty or invalid one (a draft being edited) as "?". */
const number = (l: Labels, v: number | boolean): string => (typeof v === "number" && Number.isFinite(v) ? formatNumber(l, v, 1) : "?");

export function condText(l: Labels, c: Check, spell: (id: number) => string): string {
  const w = l.rotation.conds;
  const t = (template: string) => fill(template, { spell: c.spell ? spell(c.spell) : "", n: number(l, c.arg) });
  switch (c.kind) {
    case "buffUp": return t(c.arg ? w.buffUp : w.buffDown);
    case "buffRemainsBelow": return t(w.buffRemainsBelow);
    case "buffStacksAtLeast": return t(w.buffStacksAtLeast);
    case "debuffUp": return t(c.arg ? w.debuffUp : w.debuffDown);
    case "debuffRemainsBelow": return t(w.debuffRemainsBelow);
    case "cooldownReady": return t(w.cooldownReady);
    case "manaBelow": return t(w.manaBelow);
    case "targetHpBelow": return t(w.targetHpBelow);
    case "moving": return t(c.arg ? w.moving : w.standing);
  }
}

/** What decide() saw for a condition (rotation.ts evaluate): yes or no, seconds, stacks or percent; null as no end or no target. */
export function valueText(l: Labels, c: Check, value: number | boolean | null): string {
  const w = l.rotation;
  if (typeof value === "boolean") return value ? w.yes : w.no;
  if (value === null) return c.kind === "targetHpBelow" ? w.noTarget : w.noEnd;
  if (c.kind === "buffStacksAtLeast") return formatNumber(l, value, 0);
  if (c.kind === "manaBelow" || c.kind === "targetHpBelow") return `${formatNumber(l, value, 1, true)} %`;
  return `${formatNumber(l, value, 1, true)} s`;
}

/** Why an entry above the chosen one was passed over, by the rotation the run used. */
export function traceText(l: Labels, item: TraceItem, rotation: ResolvedRotation | undefined, spell: (id: number) => string): string {
  const w = l.rotation;
  if ("off" in item) return w.traceOff;
  if ("refused" in item) return fill(w.traceRefused, { reason: w.refusals[item.refused] });
  const check = rotation?.entries.find((e) => e.id === item.entry)?.when[item.cond];
  if (!check) throw new Error(`the trace names condition ${item.cond} of entry "${item.entry}", which the run's rotation does not have`);
  return fill(w.traceFailed, { condition: condText(l, check, spell), value: valueText(l, check, item.value) });
}

export const holdText = (l: Labels, hold: Hold): string => l.rotation.holds[hold];

/** A problem with its place, counted from 1 for the reader. */
export function problemText(l: Labels, p: RotationProblem): string {
  const w = l.rotation;
  const at = p.entry === undefined ? "" : p.cond === undefined ? fill(w.problemEntry, { entry: String(p.entry + 1) })
    : fill(w.problemCond, { entry: String(p.entry + 1), cond: String(p.cond + 1) });
  return at ? `${at}: ${w.problems[p.code]}` : w.problems[p.code];
}
```

- [ ] **Step 6: Run the tests**

Run: `node --test tests/tactics-rotation-edit.test.ts tests/tactics-rotation-words.test.ts tests/tactics-labels.test.ts`
Expected: PASS. If `formatNumber(deDE, 41.27, 1, true)` is not `41,3`, check `labels.ts formatNumber` and follow it.

- [ ] **Step 7: Types, suite, reference runs; stage**

Run `npx tsc --noEmit -p .`, `npm test` and `node tools/golden.ts` (`all 36 runs identical`). Then stage:

`git add src/tactics/rotationEdit.ts src/tactics/rotationWords.ts src/tactics/labels.ts tests/tactics-rotation-edit.test.ts tests/tactics-rotation-words.test.ts tests/tactics-labels.test.ts`

---

### Task 6: the page holds the rotations

The page keeps each rotation's draft beside the playbook. Undo covers both, dirty is either, and Save (the button and Ctrl+S) writes whatever is dirty. An invalid draft is shown and never saved; the preview keeps the last valid one. Every valid edit simulates again with the drafts, through `simulate`'s new `rotations` option. A lab is not a training fight: the training page does not offer it, and the editor's "Play in training" is off for it.

**Files:**
- Modify: `src/engine/recording.ts` (`SimulateOptions`, `simulate`), `src/tactics/Editor.ts`, `src/tactics/TacticsPage.ts`, `src/tactics/TopBar.ts`, `src/tactics/Inspector.ts` (`#renderMember`), `src/tactics/main.ts`, `src/training/main.ts`
- Test: `tests/tactics-rotation-edit.test.ts` (append)

- [ ] **Step 1: Write the failing test**

Append to `tests/tactics-rotation-edit.test.ts`. Add `simulate` from `../src/engine/recording.ts`, `eventsOf` from `../src/engine/stream.ts` and `type Playbook` from `../src/engine/playbook.ts` to its imports.

```ts
test("the preview casts by the edited rotation (simulate's rotations option)", () => {
  const book = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  const casts = (r: Rotation | null, spell: number) => {
    const ok = r ? checkRotation(r) : null;
    if (ok && !ok.ok) assert.fail(JSON.stringify(ok.problem));
    const run = simulate({ playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 90, every: 5000, ...(ok ? { rotations: { "mage:ranged": ok.rotation } } : {}) });
    const mage = run.frames[0]!.units.find((u) => u.cls === "mage")!;
    return eventsOf(run.events, "spell").filter((e) => e.unit === mage.id && e.spell === spell).length;
  };
  assert.equal(casts(null, 42859), 0, "the guide's rotation casts no Scorch");
  assert.ok(casts(toggleEntry(base, 3), 42859) > 0, "Improved Scorch switched on: Scorch is cast");
  assert.ok(casts(null, 42891) > 0);
  assert.equal(casts(moveEntry(base, 4, 0), 42891), 0, "Fireball first: no Pyroblast");
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `node --test tests/tactics-rotation-edit.test.ts`
Expected: FAIL. `simulate` ignores `rotations` (and `npx tsc` refuses the option).

- [ ] **Step 3: `simulate`'s rotations**

In `src/engine/recording.ts`, add to `SimulateOptions` after `casters`:

```ts
  /** The rotations by KITS key (scenario.ts ScenarioOptions.rotations): the tactics editor's drafts; absent, the files'. */
  rotations?: ScenarioOptions["rotations"];
```

Import `type ScenarioOptions` from `./scenario.ts`. In `simulate`, pass it on: add `...(options.rotations ? { rotations: options.rotations } : {})` to the `buildScenario` options.

Run the test again; expected PASS.

- [ ] **Step 4: Read the training page's bosses**

Read every `bossOf(` and `BOSSES` in `src/training/main.ts` (l.77, l.103, l.143 when this plan was written). Then change them:
- The start page's list and its default: `const fights = Object.values(BOSSES).filter((each) => !each.lab);`. The default boss is `fights[0]!.id`, and `bosses:` maps `fights`.
- After each `bossOf(...)` that picks the page's boss, add `if (module.lab) throw new Error(\`${module.id} is a lab target: it has no training run (stage S2)\`);`. Use the variable's real name there. This is a developer error: no page links a lab there once the editor's button is off.

- [ ] **Step 5: The editor's interface**

In `src/tactics/Editor.ts`, import `type { ResolvedRotation, Rotation, RotationProblem } from "../engine/rotation.ts"`. Add to `PageData`:

```ts
  /** The rotations (S1d) by KITS key, as their files hold them (the dev server's /__rotation/<file>). */
  rotations: readonly { spec: string; file: string; raw: Rotation }[];
  saveRotation(file: string, rotation: Rotation): Promise<void>;
```

Add to `Editor`, after `batch`:

```ts
  /** Whether a rotation draft is not valid (nothing can be saved). */
  readonly invalid: boolean;
```

and after `playInTraining(): void;`:

```ts
  /** A spec's rotation draft (KITS key), as its file would hold it; undefined when the spec has none. */
  rotation(spec: string): Rotation | undefined;
  /** Its file's name (server/rotations/<file>.json). */
  rotationFile(spec: string): string;
  /** A change to a draft: remembered for undo, checked (rotationEdit.ts checkRotation); when valid the run is simulated again. */
  editRotation(spec: string, change: (draft: Rotation) => Rotation): void;
  /** Why the draft is not valid, or null. */
  rotationProblem(spec: string): RotationProblem | null;
  /** The rotation the shown run used: the last valid draft. */
  usedRotation(spec: string): ResolvedRotation | undefined;
  /** A raid member's unit in the shown run (by its name), or null. */
  memberUnit(index: number): number | null;
```

- [ ] **Step 6: The page's state**

In `src/tactics/TacticsPage.ts`, import `type { ResolvedRotation, Rotation, RotationProblem } from "../engine/rotation.ts"` and `checkRotation` from `./rotationEdit.ts`. Add the fields beside `#saved`:

```ts
  /** The rotation drafts (S1d) by KITS key, their saved text, their files, their problems, and the valid ones the run uses. */
  readonly #rotations: Record<string, Rotation> = {};
  readonly #savedRotations: Record<string, string> = {};
  readonly #rotationFiles: Record<string, string> = {};
  readonly #problems: Record<string, RotationProblem | null> = {};
  readonly #used: Record<string, ResolvedRotation> = {};
```

In the constructor, after `this.#saved = JSON.stringify(this.#book);`:

```ts
    for (const { spec, file, raw } of data.rotations) {
      this.#rotations[spec] = structuredClone(raw);
      this.#savedRotations[spec] = JSON.stringify(raw);
      this.#rotationFiles[spec] = file;
      this.#check(spec);
      if (this.#problems[spec]) throw new Error(`the rotation file ${file} is not valid: ${JSON.stringify(this.#problems[spec])}`);
    }
```

Replace the `dirty` getter and add `invalid`:

```ts
  get dirty(): boolean {
    return JSON.stringify(this.#book) !== this.#saved || Object.keys(this.#rotations).some((spec) => JSON.stringify(this.#rotations[spec]) !== this.#savedRotations[spec]);
  }
  get invalid(): boolean { return Object.values(this.#problems).some((p) => p !== null); }
```

Add the rotation actions after `playInTraining()`:

```ts
  // ---- Editor: rotations (S1d) ----
  rotation(spec: string): Rotation | undefined { return this.#rotations[spec]; }
  rotationFile(spec: string): string {
    const file = this.#rotationFiles[spec];
    if (!file) throw new Error(`no rotation file for ${spec}`);
    return file;
  }
  rotationProblem(spec: string): RotationProblem | null { return this.#problems[spec] ?? null; }
  usedRotation(spec: string): ResolvedRotation | undefined { return this.#used[spec]; }

  editRotation(spec: string, change: (draft: Rotation) => Rotation): void {
    const draft = this.#rotations[spec];
    if (!draft) return;
    this.#remember();
    this.#rotations[spec] = change(draft);
    this.#check(spec);
    // An invalid draft is shown, not run: the preview keeps the last valid rotation.
    if (this.#problems[spec]) { this.#render(); return; }
    this.#changed(true);
  }

  memberUnit(index: number): number | null {
    const name = this.raid()[index]?.name;
    return this.#recording?.frames[0]?.units.find((u) => u.kind === "player" && u.name === name)?.id ?? null;
  }

  /** A draft checked: the run's rotation when valid, its problem otherwise. */
  #check(spec: string): void {
    const result = checkRotation(this.#rotations[spec]!);
    if (result.ok) { this.#used[spec] = result.rotation; this.#problems[spec] = null; } else this.#problems[spec] = result.problem;
  }
```

Undo covers both. Replace `#remember`'s push with `this.#history.push(JSON.stringify({ book: this.#book, rotations: this.#rotations }));`. Replace `undo` with:

```ts
  undo(): void {
    const last = this.#history.pop();
    if (!last) return;
    const { book, rotations } = JSON.parse(last) as { book: Playbook; rotations: Record<string, Rotation> };
    this.#book = book;
    for (const spec of Object.keys(rotations)) { this.#rotations[spec] = rotations[spec]!; this.#check(spec); }
    this.#changed(true);
  }
```

Save writes what is dirty. The saved marks take the text that was sent, so an edit made while saving stays dirty. Replace `save` with:

```ts
  save(): void {
    if (this.invalid) { this.#saveStatus = this.l.rotation.invalidStatus; this.#render(); return; }
    const book = JSON.stringify(this.#book);
    const rotations = Object.keys(this.#rotations).map((spec) => [spec, JSON.stringify(this.#rotations[spec])] as const).filter(([spec, text]) => text !== this.#savedRotations[spec]);
    void Promise.all([
      ...(book !== this.#saved ? [this.#data.save(JSON.parse(book) as Playbook).then(() => { this.#saved = book; })] : []),
      ...rotations.map(([spec, text]) => this.#data.saveRotation(this.rotationFile(spec), JSON.parse(text) as Rotation).then(() => { this.#savedRotations[spec] = text; })),
    ]).then(() => { this.#saveStatus = this.l.saved; }, (error: unknown) => {
      this.#saveStatus = `${this.l.saveFailed}: ${String(error)}`;
    }).then(() => this.#render());
  }
```

The preview and the ten seeds run the valid drafts. In `#simulate`, add `rotations: { ...this.#used }` to the `simulate({ ... })` options. In `runBatch`, add the same to its `simulate` call (take the copy beside `const book = structuredClone(this.#book)` so the ten runs share it).

- [ ] **Step 7: The top bar and the raid setup**

In `src/tactics/TopBar.ts` `render()`, replace the save, training and status lines:

```ts
    this.#save.disabled = !e.dirty || e.invalid;
    // A lab target (the dummy) has no training run (BossModule.lab); a change must be saved before the training reads it.
    const lab = bossOf(e.book.boss).lab === true;
    this.#training.disabled = e.dirty || lab;
    this.#training.title = lab ? l.labNoTraining : e.dirty ? l.saveFirst : "";
    this.#status.textContent = e.invalid ? l.rotation.invalidStatus : e.dirty ? l.unsaved : e.saveStatus || `${l.simulated} ${e.num(e.simMs, 0)} ms`;
    this.#status.classList.toggle("dirty", e.dirty || e.invalid);
```

In `src/tactics/Inspector.ts` `#renderMember`, a lab's raid may lose its last tank (`raid.ts raidProblem`). Change `const lastTank = m.role === "tank" && tanks === 1;` to:

```ts
    const lastTank = bossOf(e.book.boss).lab !== true && m.role === "tank" && tanks === 1;
```

- [ ] **Step 8: The page loads the rotations and saves them**

In `src/tactics/main.ts`, import `ROTATION_FILES` from `../engine/rotations.ts` and `loadRotation, type Rotation` from `../engine/rotation.ts`. After the playbook's fetch, read each rotation through the dev server, as the playbook is read:

```ts
  // The rotations (S1d), through the dev server's store, checked as the engine checks them; a broken file is an error.
  const rotations = await Promise.all(Object.entries(ROTATION_FILES).map(async ([spec, file]) => {
    const response = await fetch(`/__rotation/${file}`);
    if (!response.ok) throw new Error(`the rotation ${file}: ${response.status}`);
    const raw = (await response.json()) as Rotation;
    loadRotation(raw);
    return { spec, file, raw };
  }));
```

Pass `rotations` in the `TacticsPage` data, and after `save`:

```ts
    saveRotation: async (file, rotation) => {
      const response = await fetch(`/__rotation/${file}`, { method: "POST", body: JSON.stringify(rotation) });
      if (!response.ok) throw new Error(await response.text());
    },
```

- [ ] **Step 9: Types, suite, reference runs; stage**

Run `npx tsc --noEmit -p .`, `npm test` and `node tools/golden.ts` (`all 36 runs identical`). Then stage:

`git add src/engine/recording.ts src/tactics/Editor.ts src/tactics/TacticsPage.ts src/tactics/TopBar.ts src/tactics/Inspector.ts src/tactics/main.ts src/training/main.ts tests/tactics-rotation-edit.test.ts`

---

### Task 7: the Rotation tab, step one (the list and the trace)

The tab sits on the right, beside Order, Texts, Results and Meter. It is shown while a raid member is selected whose class and role have a rotation. It shows:
- the head: the member's class (ChrClasses.dbc) and role, what the list means, and its file;
- the entries in order, each with on or off, the spell's icon and name (Spell.dbc), and its conditions in words, or "always";
- at the timeline's cursor, the latest `decision` event of the member's bot: when, what it cast or why it held, and per entry above the chosen one why it was passed over.

The list is read-only in this step.

**Files:**
- Create: `src/tactics/RotationTab.ts`
- Modify: `src/tactics/Inspector.ts`, `src/tactics/TacticsPage.ts` (`#showMoment`), `src/tactics/styles.ts`

- [ ] **Step 1: The tab**

Create `src/tactics/RotationTab.ts`:

```ts
// The Rotation tab (stage S1d, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md "The lab and the editor"):
// for a raid member whose class and role have a rotation (rotations.ts), its entries in order and, at the timeline's
// moment, its bot's latest decision with the trace (the stream's decision event, casters.ts). Step two (Task 8) adds the
// flat editor. Every change goes through the page's editRotation. Spell names come from Spell.dbc, the words are ours
// (rotationWords.ts).

import type { Editor } from "./Editor.ts";
import { Icons } from "./Icons.ts";
import { spellIconKey } from "./pageSpells.ts";
import { checkOf } from "./rotationEdit.ts";
import { condText, holdText, problemText, traceText } from "./rotationWords.ts";
import { formatNumber } from "./labels.ts";
import { ROTATION_SPELLS } from "../engine/character/specs.ts";
import { fillNames } from "../engine/names.ts";
import { eventsOf, type StreamEvent } from "../engine/stream.ts";
import type { Entry, Rotation } from "../engine/rotation.ts";

type DecisionEvent = Extract<StreamEvent, { e: "decision" }>;

export class RotationTab {
  readonly #editor: Editor;
  /** The member's decisions in the shown run, kept while the run and the member stay. */
  #cache: { recording: unknown; unit: number | null; list: DecisionEvent[] } = { recording: null, unit: null, list: [] };
  #traceKey = "";

  constructor(editor: Editor) { this.#editor = editor; }

  /** The selected member's spec (KITS key) when it has a rotation, else null. */
  spec(): string | null {
    const e = this.#editor;
    const m = e.member === null ? undefined : e.raid()[e.member];
    const spec = m ? `${m.cls}:${m.role}` : null;
    return spec && e.rotation(spec) ? spec : null;
  }

  render(box: HTMLElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const spec = this.spec();
    if (!spec) return;
    const m = e.raid()[e.member!]!;
    const draft = e.rotation(spec)!;
    const head = document.createElement("div"); head.className = "why";
    head.innerHTML = "<b></b>";
    head.querySelector("b")!.textContent = `${l.tabRotation} · ${e.names.className(m.cls)} (${l.roles[m.role] ?? m.role})`;
    box.append(head);
    const hint = document.createElement("div"); hint.className = "hint";
    hint.textContent = `${w.hint} ${w.file.replace("{file}", `server/rotations/${e.rotationFile(spec)}.json`)}`;
    box.append(hint);
    const problem = e.rotationProblem(spec);
    if (problem) {
      const note = document.createElement("div"); note.className = "missing";
      note.textContent = `${problemText(l, problem)} · ${w.lastValid}`;
      box.append(note);
    }
    const list = document.createElement("ol"); list.className = "rotation";
    draft.entries.forEach((entry, i) => list.append(this.#entry(spec, draft, entry, i)));
    box.append(list);
    const trace = document.createElement("div"); trace.className = "rotation-trace";
    box.append(trace);
    this.#traceKey = "";
    this.renderTrace(box);
  }

  /** One entry: on or off, the spell's icon and name, its conditions in words (its notes on hover). */
  #entry(spec: string, _draft: Rotation, entry: Entry, i: number): HTMLLIElement {
    const e = this.#editor, l = e.l, w = l.rotation;
    const names = ROTATION_SPELLS[spec]!;
    const problem = e.rotationProblem(spec);
    const li = document.createElement("li");
    li.className = `rotation-entry${entry.off ? " off" : ""}${problem?.entry === i && problem.cond === undefined ? " bad" : ""}`;
    const head = document.createElement("div"); head.className = "rotation-head";
    const id = names[entry.cast]!;
    const sprite = e.icons?.spell(spellIconKey(id));
    if (sprite) head.append(Icons.element(sprite, 20));
    const name = document.createElement("span"); name.className = "rotation-name"; name.textContent = e.names.spell(id);
    head.append(name);
    if (entry.off) { const badge = document.createElement("span"); badge.className = "badge"; badge.textContent = w.off; head.append(badge); }
    li.append(head);
    const words = document.createElement("div"); words.className = "hint rotation-words";
    const conds = entry.when ?? [];
    words.textContent = conds.length ? conds.map((c) => condText(l, checkOf(c, names), (s) => e.names.spell(s))).join(` ${w.and} `) : w.always;
    li.append(words);
    if (entry.notes) li.title = fillNames(entry.notes[e.locale], e.names);
    return li;
  }

  /** The member's bot's latest decision at or before the timeline's moment, with the trace. */
  renderTrace(box: HTMLElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const out = box.querySelector<HTMLElement>(".rotation-trace");
    const spec = this.spec();
    const r = e.recording;
    if (!out || !spec || !r || e.member === null) return;
    const unit = e.memberUnit(e.member);
    if (this.#cache.recording !== r || this.#cache.unit !== unit) {
      this.#cache = { recording: r, unit, list: unit === null ? [] : eventsOf(r.events, "decision").filter((d) => d.unit === unit) };
      this.#traceKey = "";
    }
    const list = this.#cache.list;
    // The list is in time order: the count of decisions at or before the moment.
    let lo = 0, hi = list.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid]!.at <= e.t) lo = mid + 1; else hi = mid; }
    const key = `${spec}|${unit}|${lo}`;
    if (key === this.#traceKey) return;
    this.#traceKey = key;
    out.innerHTML = "";
    const d = list[lo - 1];
    const h = document.createElement("h3");
    out.append(h);
    if (!d) { h.textContent = w.traceNone; return; }
    h.textContent = w.traceAt.replace("{time}", formatNumber(l, (d.at - (r.summary.engaged ?? 0)) / 1000, 1, true));
    const used = e.usedRotation(spec);
    const spell = (id: number) => e.names.spell(id);
    const line = (text: string, cls: string) => { const div = document.createElement("div"); div.className = cls; div.textContent = text; out.append(div); };
    if (d.hold) line(holdText(l, d.hold), "why chosen");
    else line(d.spell !== undefined ? w.chose.replace("{spell}", spell(d.spell)) : w.nothing, "why chosen");
    for (const item of d.above) {
      const entry = used?.entries.find((x) => x.id === item.entry);
      if (!entry) throw new Error(`the trace names entry "${item.entry}", which the run's rotation does not have`);
      line(`${spell(entry.spell)}: ${traceText(l, item, used, spell)}`, "why");
    }
  }
}
```

- [ ] **Step 2: The Inspector's fifth tab**

In `src/tactics/Inspector.ts`:
- `type Tab = "order" | "texts" | "results" | "meter" | "rotation";`.
- In the constructor's `innerHTML`, add `<button data-tab="rotation"></button>` after the meter's button. In `names`, add `rotation: l.tabRotation`. In the saved-tab check, accept `saved === "rotation"` too.
- A field `readonly #rotation: RotationTab;`, set in the constructor with `this.#rotation = new RotationTab(editor);` (import it).

Then `render()` shows the tab only for a member with a rotation, and falls back to the order otherwise. The remembered tab stays, so the next mage opens on it:

```ts
  render(): void {
    const e = this.#editor;
    const rotationShown = this.#rotation.spec() !== null;
    const tab: Tab = this.#tab === "rotation" && !rotationShown ? "order" : this.#tab;
    for (const button of this.#tabs.querySelectorAll<HTMLButtonElement>("button")) {
      button.setAttribute("aria-pressed", String(button.dataset["tab"] === tab));
      if (button.dataset["tab"] === "rotation") button.hidden = !rotationShown;
      // The texts tab is marked while any text it shows lacks a language.
      if (button.dataset["tab"] === "texts") button.classList.toggle("missing-dot", textsMissing(e.book, e.stage, e.slot, e.rule));
    }
    const box = this.#body;
    box.innerHTML = "";
    if (tab === "order") this.#renderOrder(box);
    else if (tab === "texts") this.#renderTexts(box);
    else if (tab === "meter") this.renderMeter();
    else if (tab === "rotation") this.#rotation.render(box);
    else this.renderChecks();
  }

  /** The Rotation tab's trace at the timeline's moment (each moment shown). */
  renderRotation(): void {
    if (this.#tab === "rotation" && this.#rotation.spec() !== null) this.#rotation.renderTrace(this.#body);
  }
```

In `src/tactics/TacticsPage.ts` `#showMoment`, add `this.#inspector.renderRotation();` after `this.#inspector.renderMeter();`.

- [ ] **Step 3: The styles**

In `src/tactics/styles.ts`, replace the `.tabs` rule's `grid-template-columns: repeat(4, 1fr);` with `grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr);`, and add:

```css
#tactics .tabs button[hidden] { display: none; }
#tactics ol.rotation { list-style: none; margin: 6px 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
#tactics li.rotation-entry { display: block; cursor: default; background: #161b22; border: 1px solid #262e3a; border-radius: 4px; padding: 4px 6px; }
#tactics li.rotation-entry:hover { background: #161b22; }
#tactics li.rotation-entry.off { opacity: .55; }
#tactics li.rotation-entry.bad, #tactics .rotation-cond.bad { border-color: #ffb36b; }
#tactics .rotation-head { display: flex; align-items: center; gap: 6px; }
#tactics .rotation-head .rotation-name, #tactics .rotation-head select { flex: 1; min-width: 0; }
#tactics .rotation-words { margin: 3px 0 0; }
#tactics .rotation-trace .why.chosen { color: #8fe39d; font-weight: 600; }
```

`#tactics li` is a grid for the lists on the left. `li.rotation-entry` overrides it.

- [ ] **Step 4: Types and suite**

Run `npx tsc --noEmit -p .` and `npm test`. Expected: no errors, all pass.

- [ ] **Step 5: Check step one in the browser**

Start the preview servers `gateway` and `web`. Open `http://localhost:5174/tactics.html?locale=deDE`. Then:
1. The boss list shows "Heroische Trainingsattrappe" beside the three bosses. Open it.
2. The top bar shows its name. The map is Marrowgar's hall, with the dummy in the middle and the mage 18 yd west. The timeline runs about 610 s. "Im Training spielen" is off, with "Das Labor hat noch keinen Trainingslauf" on hover. Results: deaths none, boss health 100 %.
3. Meter, Damage, the mage: the lines by spell for Feuerball, Pyroschlag, Pyroschlag (periodisch), Lebende Bombe, Lebende Bombe (periodisch) and Entzünden (periodisch) (names as Spell.dbc has them), each with its counts. There is no Versengen line, and the target breakdown follows.
4. Raid setup, the mage: the Rotation tab appears. Its entries are Pyroschlag (Kampfeshitze ist auf mir), Lebende Bombe, Hervorrufung (mein Mana ist unter 35 %), Versengen marked "aus", Feuerball (immer) and Feuerschlag (ich bewege mich), with icons. A hover shows an entry's notes with the spell names filled in.
5. Scrub the timeline: the trace follows. Before the pull it reads "wartet auf den Kampf". Find a moment just after a crit pair with "wirkt Pyroschlag", and one where the hot-streak entry reads "Kampfeshitze ist auf mir: nein (gesehen: nein)" above "wirkt Feuerball".
6. Select a slot or the stage: the Rotation tab hides and the order shows. Select the mage again: the Rotation tab is back.
7. The console has no errors (`read_console_messages`).

Fix any cause found and run the tests again. Record what you saw for the report.

- [ ] **Step 6: Stage**

`git add src/tactics/RotationTab.ts src/tactics/Inspector.ts src/tactics/TacticsPage.ts src/tactics/styles.ts`

---

### Task 8: the Rotation tab, step two (the editor)

Each entry gains its controls:
- on or off, the spell (a dropdown of the kit's casts, by their Spell.dbc names), earlier, later, remove (off for the last entry), and "add a condition";
- each condition as a row: its kind, its subject (for buff, debuff and cooldown), its comparison (when the kind has more than one), its number (when the comparison takes one), and remove.

Below the list sits "add an entry". Every control goes through `editRotation` with an operation from `rotationEdit.ts`. A valid change replays the preview at once; an invalid one marks its entry or condition and the problem, and Save stays off.

**Files:**
- Modify: `src/tactics/RotationTab.ts`, `src/tactics/styles.ts`

- [ ] **Step 1: The controls**

In `src/tactics/RotationTab.ts`, widen the import from `./rotationEdit.ts`:

```ts
import { FORM, addCond, addEntry, checkOf, condOf, formOf, moveEntry, newCond, removeCond, removeEntry, setCast, setCond, specSpells, takesNumber, toggleEntry, withForm, type Compare, type CondForm, type FormKind } from "./rotationEdit.ts";
```

In `render`, after `box.append(list);`, add the button for a new entry:

```ts
    const add = document.createElement("button"); add.textContent = w.addEntry;
    add.addEventListener("click", () => e.editRotation(spec, (d) => addEntry(d, specSpells(spec).kit[0]!)));
    box.append(add);
```

In `#entry`, rename `_draft` to `draft`, and call the controls before `return li;`: `this.#controls(spec, draft, entry, i, li);`. Then add the two methods:

```ts
  /** A select of value and label pairs that runs `set` on a change. */
  #select(options: readonly (readonly [string, string])[], value: string, set: (v: string) => void): HTMLSelectElement {
    const s = document.createElement("select");
    for (const [v, label] of options) { const o = document.createElement("option"); o.value = v; o.textContent = label; s.append(o); }
    s.value = value;
    s.addEventListener("change", () => set(s.value));
    return s;
  }

  /** The entry's controls: on, its spell, earlier, later, remove, a new condition; then each condition's row. */
  #controls(spec: string, draft: Rotation, entry: Entry, i: number, li: HTMLLIElement): void {
    const e = this.#editor, l = e.l, w = l.rotation;
    const names = ROTATION_SPELLS[spec]!, spells = specSpells(spec);
    const change = (op: (d: Rotation) => Rotation) => e.editRotation(spec, op);
    const spellLabel = (name: string) => e.names.spell(names[name]!);
    const head = li.querySelector(".rotation-head")!;
    const on = document.createElement("input"); on.type = "checkbox"; on.checked = !entry.off; on.title = w.on;
    on.addEventListener("change", () => change((d) => toggleEntry(d, i)));
    head.prepend(on);
    head.querySelector(".rotation-name")!.replaceWith(this.#select(spells.kit.map((k) => [k, spellLabel(k)] as const), entry.cast, (v) => change((d) => setCast(d, i, v))));
    const buttons = document.createElement("div"); buttons.className = "rotation-buttons";
    const button = (text: string, disabled: boolean, op: (d: Rotation) => Rotation) => {
      const b = document.createElement("button"); b.textContent = text; b.disabled = disabled;
      b.addEventListener("click", () => change(op));
      buttons.append(b);
    };
    button(l.earlier, i === 0, (d) => moveEntry(d, i, i - 1));
    button(l.later, i === draft.entries.length - 1, (d) => moveEntry(d, i, i + 1));
    button(w.removeEntry, draft.entries.length === 1, (d) => removeEntry(d, i));
    button(w.addCond, false, (d) => addCond(d, i, newCond(spells)));
    li.append(buttons);
    const problem = e.rotationProblem(spec);
    (entry.when ?? []).forEach((c, j) => {
      const form = formOf(c);
      const set = (patch: Partial<CondForm>) => change((d) => setCond(d, i, j, condOf(withForm(form, patch, spells))));
      const row = document.createElement("div");
      row.className = `rotation-cond${problem?.entry === i && problem.cond === j ? " bad" : ""}`;
      row.append(this.#select((Object.keys(FORM) as FormKind[]).map((k) => [k, w.kinds[k]] as const), form.kind, (v) => set({ kind: v as FormKind })));
      const subject = FORM[form.kind].subject;
      if (subject) row.append(this.#select(spells[subject].map((k) => [k, spellLabel(k)] as const), form.subject ?? "", (v) => set({ subject: v })));
      if (FORM[form.kind].compares.length > 1) row.append(this.#select(FORM[form.kind].compares.map((k) => [k, w.compares[k]] as const), form.compare, (v) => set({ compare: v as Compare })));
      if (takesNumber(form.compare)) {
        const input = document.createElement("input"); input.type = "number"; input.step = form.compare === "stacksAtLeast" ? "1" : "0.5";
        input.value = form.value === null || Number.isNaN(form.value) ? "" : String(form.value);
        input.addEventListener("change", () => set({ value: input.value === "" ? null : Number(input.value) }));
        row.append(input);
      }
      const remove = document.createElement("button"); remove.textContent = "×"; remove.title = w.removeCond;
      remove.addEventListener("click", () => change((d) => removeCond(d, i, j)));
      row.append(remove);
      li.append(row);
    });
  }
```

The words line (`.rotation-words`) stays under the head as the entry's sentence. The page re-renders after each change, as the order tab does (inputs commit on `change`).

- [ ] **Step 2: The styles**

In `src/tactics/styles.ts`, add:

```css
#tactics .rotation-buttons { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
#tactics .rotation-buttons button { padding: 2px 8px; }
#tactics .rotation-cond { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; margin-top: 4px; padding: 4px 0 0; border-top: 1px dashed #262e3a; border-left: 2px solid transparent; }
#tactics .rotation-cond button { padding: 2px 8px; justify-self: end; }
```

- [ ] **Step 3: Types and suite**

Run `npx tsc --noEmit -p .` and `npm test`. Expected: no errors, all pass.

- [ ] **Step 4: Check the editor in the browser**

On the dummy's page (deDE), with the mage selected and the Rotation tab open:
1. Switch Versengen on: the preview runs again (the status shows the new sim time). The meter's lines gain Versengen. The trace at a moment after the pull shows "wirkt Versengen" once the debuff is missing.
2. Undo (Ctrl+Z): Versengen is off and its lines are gone.
3. Move Feuerball to the top with "Früher" four times: no Pyroschlag line any more. The trace shows Feuerball chosen with nothing above it. Undo four times.
4. Hervorrufung's condition: clear its number. The condition is marked, the problem reads "Eintrag 3, Bedingung 1: ein Prozentwert über 0, höchstens 100 · Die Vorschau zeigt die letzte gültige Rotation.", Save is off, and the status says the rotation is invalid. Type 35 again: valid, and Save is off again once the draft equals the file.
5. Add a condition to Feuerball: kind Bewegung, comparison nein. The sentence reads "immer" no more but "ich stehe still"; the run is unchanged, since the mage stands. Change its kind to Leben des Ziels: the number shows 20. Remove the condition.
6. Add an entry: Feuerball at the end, with the id `fireball-2`. Remove it. "Entfernen" is off while one entry remains (try it on a copy: remove down to one, then undo back).
7. Save with Versengen switched on (Ctrl+S): the status says saved and the page does not reload. `git diff server/rotations/fire-mage.json` shows the one change, plus the store's reformatting. Reload the page: Versengen is still on. Then restore the staged file with `git restore server/rotations/fire-mage.json`, reload, and see Versengen off.
8. The whole raid: in the raid setup add a tank, a healer and other players up to ten. The run takes longer; note the sim time in the status. After it, at the timeline's end, the dummy stands at full health, and Results shows no deaths. Remove the members again with Undo. Never save the dummy's playbook here; if it was saved, restore it from the index with `git restore server/playbooks/dummy.json`.
9. Lord Marrowgar's page: his raid's mage (Almaamanar) has the Rotation tab too. An edit there replays his fight, and he still dies. Undo it.
10. The console has no errors.

Fix any cause found and run the tests again. Record what you saw for the report, with the sim times of step 8.

- [ ] **Step 5: Stage**

`git add src/tactics/RotationTab.ts src/tactics/styles.ts`

---

### Task 9: the text list, both locales, and the whole check

**Files:**
- Modify: `docs/BROWSER-TEXT.md`

- [ ] **Step 1: The text list**

In `docs/BROWSER-TEXT.md`, in the training page's table, add a row after the `src/tactics/labels.ts` row:

```markdown
| `src/tactics/labels.ts` (the lab, S1d) | The meter's `By spell` / `Nach Zauber`, `By target` / `Nach Ziel`, `(periodic)` / `(periodisch)`, the counts line (`{casts} casts · {hits} hits · {crits} crits ({rate} %) · {misses} misses` / `Wirken {casts} · Treffer {hits} · Kritisch {crits} ({rate} %) · Verfehlt {misses}`) and `{n} resisted` / `{n} widerstanden`; `The lab has no training run yet` / `Das Labor hat noch keinen Trainingslauf`; the Rotation tab (`Rotation`): its hint, `Saved in {file}.` / `Gespeichert in {file}.`, `and` / `und`, `always` / `immer`, `on` / `an`, `off` / `aus`, the trace (`Decision at {time} s` / `Entscheidung bei {time} s`, `casts {spell}` / `wirkt {spell}`, `switched off` / `ausgeschaltet`, `{condition}: no (seen: {value})` / `{condition}: nein (gesehen: {value})`, `cannot be cast now: {reason}` / `jetzt nicht wirkbar: {reason}`, `yes`/`ja`, `no`/`nein`, `no end` / `kein Ende`, `no target` / `kein Ziel`), the conditions in words (`{spell} is on me` / `{spell} ist auf mir`, …, `I am moving` / `ich bewege mich`), the form's kinds (`Buff on me` / `Stärkung auf mir`, `My debuff on the target` / `Meine Schwächung auf dem Ziel`, `Cooldown` / `Abklingzeit`, `My mana` / `Mein Mana`, `Target's health` / `Leben des Ziels`, `Moving` / `Bewegung`) and comparisons, the refusals (`global cooldown` / `globale Abklingzeit`, …), the holds (`waits for the fight` / `wartet auf den Kampf`, …), the problems (`a percentage above 0, at most 100` / `ein Prozentwert über 0, höchstens 100`, …), the buttons (`Add an entry` / `Eintrag hinzufügen`, `Remove` / `Entfernen`, `Add a condition (all must hold)` / `Bedingung hinzufügen (alle müssen gelten)`, `Remove this condition` / `Diese Bedingung entfernen`, and `×`), `The preview shows the last valid rotation.` / `Die Vorschau zeigt die letzte gültige Rotation.`, `A rotation is not valid: not saved` / `Eine Rotation ist ungültig: nicht gespeichert` | The editor's own words; no client source. Spell names (the entries, the conditions' subjects, the meter's lines) come from Spell.dbc through the gateway, class names from ChrClasses.dbc, the dummy's name from creature_template_locale (`Heroic Training Dummy` / `Heroische Trainingsattrappe`). The rotation's notes are the rotation file's own text in enGB and deDE (`loadRotation` refuses a missing half). |
| `src/engine/bosses/dummy/index.ts` | none of our own | The Heroic Training Dummy has no words of its own for the editor: its name is game data, it has no triggers, rules or checks. |
```

- [ ] **Step 2: The text check**

`node tools/check-text.ts` walks the FrameXML reference client (login, character select, the world's windows) through the gateway's agent. It does not read the tactics editor, so it does not apply to this plan's pages. The editor's text is checked in three ways instead:
- `tests/tactics-labels.test.ts`: every label in both locales, the rotation's nested ones too;
- `tests/tactics-rotation-words.test.ts`: the words in each language;
- step 4's walk in both locales.

Say so in the report. Run the check only if the owner asks.

- [ ] **Step 3: The whole suite**

Run `npm test`, `npx tsc --noEmit -p .` and `node tools/golden.ts`.
Expected: all pass (about 441 tests plus this plan's, 2 skipped), no type errors, `all 36 runs identical`.

- [ ] **Step 4: Both locales in the browser**

Walk Task 7 step 5 and Task 8 step 4's points 1, 4 and 7 again on `?locale=enGB` and `?locale=deDE`:
- Read every text of the Rotation tab, the meter's lines and the top bar's status. None may be in the other locale or untranslated.
- Read the spell names: they are the locale's Spell.dbc names (Fireball / Feuerball).
- The numbers use the locale's decimal mark (35 / 2.5 in enGB, 2,5 in deDE).
- The language switch on the start list rebuilds the page in the other locale.

Restore `server/rotations/fire-mage.json` from the index again if a save touched it. Then check that `git status` shows no change to `server/rotations/` beyond what is staged, and that the owner's three playbooks are as they were (modified, unstaged, untouched by this plan).

- [ ] **Step 5: Stage**

`git add docs/BROWSER-TEXT.md`

Then `git diff --cached --stat` lists only this plan's files and S1c's. Report what was verified, in the browser and by the tests, and name what was not verified (see below).

---

## Self-review notes

**Spec coverage.**

| Spec or brief point | Where |
| --- | --- |
| The dummy: creature 31146, level 83, boss rank, name from game data | Task 2: steps 1–2 and 8; the first test |
| The dummy in Marrowgar's room, with Chill of the Throne (dodge only) | Task 2: `room: { ...marrowgar.room }`; the second test |
| It never attacks, never dies within ten minutes, is attackable through `unitDef` | Task 1 (`keepsHealth`); Task 2 tests 1, 3 and 4 |
| It is in the boss list with a default playbook | Task 2: registry, `dummy.json`; Task 7 browser step 1 |
| The raid setup works, one mage or a whole raid | Task 2 (`lab`, puller, `raidProblem`); Task 6 step 7; Task 8 browser step 8 |
| Golden identical | Every task's golden run; Marrowgar is untouched |
| The meter by spell, with casts, hits, crits and misses; Ignite, Living Bomb's ticks and explosion apart | Task 3 |
| The Rotation tab, read-only first, then the full flat editor | Tasks 7 and 8 |
| Save through the dev server: POST, Ctrl+S, the Save button | Tasks 4 and 6 |
| The preview uses the edited rotation | Task 6: `simulate`'s `rotations`, `#used` |
| Labels in both locales and in BROWSER-TEXT.md | Tasks 3, 5 and 9 |
| Tests for the module, the meter, the editor model and the store | Tasks 2–6 |
| `check-text` where it applies | Task 9 step 2 (it does not apply to the editor; said why) |
| Browser checks | Task 7 step 5, Task 8 step 4, Task 9 step 4 |

**Choices made here, for the owner to see.**
1. **The dummy's health.** AzerothCore's dummy logs each hit and loses nothing (`DamageTaken` sets the damage to 0). The plan follows that with `Unit.keepsHealth` rather than the existing damage hook. The hook's result is what the stream logs: `tests/engine-hooks.test.ts` asserts that, and Deathwhisper's meter depends on it. A plain huge health would have let a whole raid kill it: 24,009,944 health against about 50k raid dps for 600 s.
2. **A lab target needs no tank.** Its first player pulls, and a puller without a taunt emits none. Every other fight's raid still needs a tank, and its puller and events are unchanged.
3. **The store is keyed by file name** (`/__rotation/fire-mage`), not by spec, because `mage:ranged` has a colon. S1c's plan already named it `/__rotation/<file>`.
4. **A save does not reload the page.** `handleHotUpdate` returns `[]` for `server/rotations/`, since the static import would otherwise reload the editor and drop the undo history. The editor reads its drafts through GET.
5. **The lab is not a training fight** (the human plays no mage before S2). The training page does not list it, and "Play in training" is off for it, with our label.
6. **Casts** on a meter line count the player's `spell` events of that spell. For a triggered spell (Ignite, the explosion) that is the number of times it went off. They go on the direct line, or on the periodic line when the spell has none.
7. **The new labels' words** (deDE "Stärkung", "Schwächung", "beherrscht") are the plan writer's. The owner may want other words.

**Open readings, as steps.**
- Task 1 step 1: the order of the log and the damage in Spell.cpp, AuraEffects and DealDamage. It stops if periodic logs carry the lowered amount.
- Task 2 step 1: the creature's rows and flags (`exp` decides basehp2).
- Task 2 step 7: TAUNT covers every tank class.
- Task 3 step 1: whether a queued Ignite emits its `spell` event.
- Task 4 step 3: diff against the staged `loadRotation`.
- Task 4 step 7: Vite 6.4.3's `handleHotUpdate` and module invalidation.
- Task 4 step 9: Vite's config bundling with the engine imported.
- Task 6 step 4: every `bossOf` of the training page.

**Risks.**
- **Vite's config now imports the engine** (`rotationStore.ts` imports rotations.ts, rotation.ts and the spell data JSON). If esbuild's config bundling refuses the import attributes or the 1 MB `characters.json`, the dev server will not start. Task 4 step 9 checks it first. The fallback, to be asked: the server checks only the shape and the spec, and the page checks the rest.
- **The preview's time.** A whole raid for 610 s simulates far longer than a mage alone. Task 8 step 8 measures it. If it is too slow while editing, a shorter lab run is the owner's call (the spec says ten minutes).
- **A save reformats `fire-mage.json`** to two-space JSON (one condition per several lines) on the owner's first save. That is a one-time diff, as the playbooks' store writes them.
- **The trace reads the rotation the shown run used** (`usedRotation`). It is updated only together with a new run, so the trace and the run cannot disagree; an invalid draft keeps both.
- **Undo now holds the rotations too** (the history entries are larger). It keeps the existing 200-step limit.

**Not verified by this plan, and not built.**
- The dummy's combat ending 5 s after a player's last direct hit (NPC l.320–349), its threat once its damage is 0 (it never picks a victim, so nothing reads it), and the training page with a lab.
- Timeline marks for the member's decisions (the trace follows the cursor instead).
- The mage's buffs and the dummy's debuffs on the raid and boss frames.
- A rotation per raid member (the rotation is per class and role, as S1c built it).
- Nested or/not conditions, which are not in S1.

**Placeholder scan.** Every code step shows its code. The "Read" steps name the file, the lines and what to confirm, and they say what to do if the code differs.

**Type consistency.**
- `RotationProblem` and `RotationProblemCode` are defined in Task 4, and used in Task 5 (labels, words, `checkRotation`) and Task 6 (the page).
- `CondForm`, `FormKind`, `Compare`, `FORM`, `takesNumber` and `specSpells` are defined in Task 5 and used in Task 8.
- `Editor.rotation`, `rotationFile`, `editRotation`, `rotationProblem`, `usedRotation`, `memberUnit` and `invalid` are defined in Task 6 and used in Tasks 7 and 8.
- `spellIconKey` and `rotationSpells` are defined in Task 3 and used in Tasks 3 and 7.
- `ROTATION_SOURCES` is added in Task 3 (`pageSpells` needs it) and `ROTATION_FILES` in Task 4.
- `editRotation` takes `(draft) => Rotation`, matching the pure operations.

**Size.** About 2,300 lines: under the 2,500 limit, so one plan, no split needed.
