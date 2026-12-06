# Discipline Priest S7a1 (sheet, absorbs on models, Power Word: Shield, Rapture, the heals, Divine Aegis) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stalorent's Discipline premade casts its shields and direct heals through the spell runner as AzerothCore casts them. The
engine gains the parts a shield healer needs:
- one absorb function for runner and model victims;
- the exclude-aura export, the caster and target exclusions, and the generic precast (Weakened Soul);
- Power Word: Shield with its amount script, its bounce check, Borrowed Time, the glyph heal and the T10 4P;
- Rapture, as Aura::HandleAuraSpecificMods removes a shield;
- the direct heals and their procs (Grace, the T10 2P, Renewed Hope's crit part);
- Divine Aegis.

No fight casts any of it yet. Stalorent stays on the model until S7c1, so **golden stays identical through all of S7a1**:
`node tools/golden.ts` must print `all 36 runs identical` after every task. If it prints anything else, stop and report. Nothing in
S7a1 is a declared golden step.

**Architecture:**
- **New files:**
  - `src/engine/spells/scripts/priest.ts`: every priest script the kit reaches;
  - `src/engine/spells/specificMods.ts`: the class cases of Aura::HandleAuraSpecificMods the kit reaches (the PW:S glyph at the apply,
    Rapture at the removal), as listeners of hooks.ts auraHooks;
  - `tests/priest-helpers.ts`: the priest's lab.
- **Grown files:**
  - `src/engine/spells/absorb.ts`: absorbDamage takes model victims; splitModelDamage is retired into it;
  - `src/engine/combat.ts`: dealDamage's model branch calls the runner's absorb path for a model holding a runner absorb or split;
  - `src/engine/spells/cast.ts`: the generic precast (S l.9172–9180) beside the paladin case;
  - `src/engine/spells/castable.ts`: ExcludeCasterAuraSpell (S l.6005) and ExcludeTargetAuraSpell (SI l.1860);
  - `src/engine/spells/rolls.ts`: the taken crit part's OVERRIDE_CLASS_SCRIPTS cases 7997 and 7998 (U l.9037–9041);
  - `src/engine/character/specs.ts`: `KITS["priest:healer"]` grows task by task.
- `tools/character-data.ts` exports ExcludeCasterAuraSpell and ExcludeTargetAuraSpell (Spell.dbc fields 26 and 27) and the kit's
  records as it grows (its `castIds` reads KITS and SCRIPT_CASTS).

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random
stream (`src/engine/rng.ts unitRng`), Math.fround for AzerothCore's floats.

**Spec:** `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`, sections "The premade and the kit" and "S7a", with Fable's
answers and corrections of 6 Dec 2026. The task order is the spec's S7a1 order: steps 1, 3, 2, 4, 5, 6 (correction 10: absorbs on
models before PW:S). S7a2 (steps 7–11) is a separate plan, `docs/superpowers/plans/2026-12-06-disc-priest-s7a2.md`, written after
this one is done.

**Rules for every task:**
- **Behaviour comes from AzerothCore's source.** Cite file and line in comments. The abbreviations are S2a1's, S3a1's and S6a's (U,
  O, S, SI, SE, SA, SAE, SAD, P, PU, SS, SM, TM, SD, all under `.pb-build/src/server/game/`), plus:
  - PRI = `../scripts/Spells/spell_priest.cpp`;
  - SAU = `Spells/Auras/SpellAuras.cpp`;
  - GN = `Grids/Notifiers/GridNotifiers.h`;
  - SP = `.pb-build/data/sql` (base/db_world, updates/db_world).
- **Where this plan and AzerothCore's code differ, the code wins.** Note each such place in the task's report.
- **Every spell_proc row is read in its final state:** characters.json `spellProc`, after the base file and all updates
  [Fable, 6 Dec 2026, correction 4]. When a comment cites a row, cite the base line and the update line that made it final.
- **Numbers in test expectations.** Some name a talent's or item's number, written from the data seen while planning. The rule
  each test checks never changes. If the data contradicts a named number, the expectation follows the data; note it in the report.
- **Do not commit.** Where a step says "Stage", run `git add` on the files named, nothing else. The plan files stay untracked. The
  controller commits S7a1 after Task 9 [Fable, 6 Dec 2026, correction 9].
- **Commands.** One file: `node --test <file>`. The suite: `npm test`. Types: `npx tsc --noEmit -p .`.
- **The reference runs.** Run `node tools/golden.ts` after every task.
- **Data.**
  - Run `node tools/character-data.ts` after any change to it, or to KITS, SPECS or SCRIPT_CASTS, then the tests
    (src/generated/characters.json is git-ignored).
  - `node tools/spell-dump.ts <ids>` prints Spell.dbc's fields.
  - The database is read through the docker query of tools/character-data.ts:
    `docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "…"'`.
- **The lab's sheet.** Until Task 9, the priest lab uses `priestSheet(keep)`, the S2a2 pattern. The sheet's auras that have a proc
  entry or a script leave the candidate list unless named in `keep`; their modifiers stay. Each task that builds a proc names it in
  `keep`.
  - These stay out of every S7a1 lab: Renewed Hope's 57472 (its 63944 proc goes through S5's cast list, S7a2 step 11), Inspiration's
    15363 (the same), Focused Will's 45244 and Inner Fire's 48168 (S7a2 step 11).
  - Renewed Hope's crit part (effect 0, OVERRIDE_CLASS_SCRIPTS) is a modifier and stays on the sheet.
- **The kit check.** `enableCaster` runs checkKit (runner.ts). A test that enables the priest before Task 9 passes `keep`, so that
  unbuilt premade procs stay out.

**Fable's decisions (6 Dec 2026) this plan follows** (the spec's last section):
- Q1: one absorb function for runner and model victims, not a copy. The order is CalcAbsorbResist's: the taken modifier, then
  SCHOOL_ABSORB, then S6c1's split (Task 2).
- Q2: Rapture's state is the caster's spell cooldown on 47537 (state.ts `cooldowns`), as the server holds it (Task 6). The rotation's
  condition that reads it is S7c1's.
- Q6: Renewed Hope's and Inspiration's procs go through S5's cast list (S7a2). S7a1 builds only Renewed Hope's crit part.
- Q9: Improved Flash Heal's crit part is inert, as in AzerothCore. Case 7997 is Renewed Hope rank 1's (Task 4); only Improved Flash
  Heal's cost part acts (Task 7).
- Q10 and correction 1: Borrowed Time's row is spell_proc −59887. It reaches 59891 through spell_ranks (SP updates 2026_10_15_03), at
  the cast phase with the DBC's procFlags 0x14000, so only DMG_CLASS_MAGIC spells consume it (Task 4).
- Correction 3: Rapture's tests (Task 6).
- Correction 8: Fear Ward is not in S7.
- Correction 10: absorbs on models (Task 2) before PW:S (Task 3).

**Where the code already differs from the spec's wording** (found while writing; the plan follows the code):
1. **The precast is half built.** cast.ts preCastSpell (l.1199–1209) holds the paladin case, and doTriggersOnSpellHit (l.1215–1222)
   AddAuras its result. Task 3 adds the exclude-aura case before it, in S l.9172–9180's order: the caster's id, then the target's, which
   wins, both only when negative and only for a spell of a family. The paladin's switch comes after it and overrides it, as on the
   server.
2. **The kit's exclude fields.** Spell.dbc was read on 6 Dec 2026 for every KITS spell and the priest kit:
   - only Divine Protection 498 carries one, ExcludeCasterAuraSpell 61988. 61988 is positive (procs.ts POSITIVITY_CHECKED), so it
     makes no precast;
   - PW:S 48066 carries ExcludeTargetAuraSpell 6788.
   - Task 3's caster exclusion (S l.6005) therefore also refuses Divine Protection while Durgur holds 61988. If that changes golden,
     stop and report.
3. **Model absorbs.** combat.ts dealDamage calls the split only (holdsSplit → takenHooks.modelSplit → splitModelDamage).
   tests/engine-divine-sacrifice-models.test.ts states "no general CalcAbsorbResist for models" (its header item 4). Task 2 replaces
   that path and that header item.
4. **The taken crit's class scripts are not built.** rolls.ts critChance's header names Renewed Hope among them. Task 4 builds cases
   7997 and 7998 only. Any other OVERRIDE_CLASS_SCRIPTS of the caster that affects the spell, with a misc that SpellTakenCritChance
   reads, is an error where met.
5. **The Borrowed Time talent's +40 %** is its own effect 1 (a DUMMY at icon 2899), read by CalculateSpellAmount on every PW:S. It is
   not tied to the 59891 buff.

---

## File structure

| File | Responsibility |
| --- | --- |
| `tests/priest-helpers.ts` (create) | the priest lab: Stalorent, Valdris (DK, model by default, runner on request), Teresa (a model rogue), the dummy threatening Valdris, one raid group |
| `tests/fixtures/sheets/priest-healer.json` (create, by the tool) | the reference character's sheet |
| `tests/engine-sheet-parity.test.ts` (modify) | the `priest:healer` row |
| `src/engine/spells/absorb.ts` (modify) | absorbDamage for model victims; splitModelDamage retired |
| `src/engine/combat.ts` (modify) | `holdsAbsorb` (SCHOOL_ABSORB or SPLIT_DAMAGE_PCT runner aura) replaces `holdsSplit`; dealDamage's model branch |
| `src/engine/spells/hooks.ts` (modify) | `takenHooks.modelAbsorb` replaces `modelSplit`; `auraHooks.removed` (the removal's mode) |
| `src/engine/spells/runner.ts`, `src/engine/spells/melee.ts` (modify) | their model calls go to absorbDamage |
| `tools/character-data.ts` (modify) | `cast.excludeCasterAuraSpell`, `cast.excludeTargetAuraSpell` (fields 26, 27; SIC l.989–1001 for Heroism and Bloodlust) |
| `src/engine/spells/data.ts` (modify) | the two fields on SpellInfo |
| `src/engine/spells/castable.ts` (modify) | the caster's exclusion (S l.6005: "aura") and the target's (SI l.1860: "aura") |
| `src/engine/spells/cast.ts` (modify) | the exclude-aura precast (S l.9172–9180) |
| `src/engine/spells/procs.ts` (modify) | POSITIVITY_CHECKED: 6788, 59891, 47755, 63652–63655, 56160, 47930, 70772, 47753 as each task checks them |
| `src/engine/spells/rolls.ts` (modify) | the taken crit's class scripts 7997/7998 |
| `src/engine/spells/scripts/priest.ts` (create) | spell_pri_power_word_shield (aura and spell), spell_pri_divine_aegis, spell_pri_t10_heal_2p_bonus |
| `src/engine/spells/scripts/index.ts`, `scripts/casts.ts` (modify) | import priest.ts; each priest script's casts |
| `src/engine/spells/specificMods.ts` (create) | the PW:S glyph (SAU l.1549–1558), Rapture (SAU l.1773–1832) |
| `src/engine/character/specs.ts` (modify) | `KITS["priest:healer"]` |
| `tests/engine-pri-*.test.ts` (create) | the tests, one file per task |

---

### Task 1: The premade and the sheet against the reference

The sheet of `priest:healer` (a Human, race 1, training/Looks.ts `Stalorent`) is compared with the reference server's character, as
S6a Task 1 did for the paladin. It needs the reference stack (AGENTS.md: the preview servers `gateway` and `web`, the page in the world
on a GM account).

**Files:**
- Create: `tests/priest-helpers.ts`
- Create: `tests/fixtures/sheets/priest-healer.json` (by the tool)
- Modify: `tests/engine-sheet-parity.test.ts` (the REFERENCE list)
- Modify (only if the comparison finds a gap): `src/engine/character/sheet.ts`
- Test: `tests/engine-pri-sheet.test.ts`

- [ ] **Step 1: Re-check the talent order in Talent.dbc** [Fable, S6 answer 10]

Run:
```bash
node -e 'const c=require("./src/generated/characters.json"); const p=c.specs["priest:healer"]; for (const id of p.talents) console.log(id, c.spells[id]?.name, c.spells[id]?.talentRank)'
```
Expected: 28 talents, among them `52803 Twin Disciplines 5`, `47537 Rapture 3`, `47515 Divine Aegis 3`, `52800 Borrowed Time 5` and
`15363 Inspiration 3`. Read the link `0503203130300512331323231251-03520103` against tools/character-data.ts's Talent.dbc walk (its tab
order, its row order by TierID then ColumnIndex). Each digit must name the talent above. If one does not, fix the walk at its cause; the
premade is mod-playerbots' (PBC l.1996–1999) and does not change.

- [ ] **Step 2: Write the lab helper**

```ts
// tests/priest-helpers.ts
// The Discipline Priest's lab for the S7 tests: Stalorent's premade (Human, training/Looks.ts) at the origin; Valdris, the premade DK,
// 10 yd away and hurt, a model unless `runnerTank`; Teresa, a model rogue, 8 yd away and hurt; all three in raid group 0; a Heroic
// Training Dummy in front of Valdris that threatens him, so that healing threat has a creature to land on (TM l.772–797).

import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { addThreat, expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkSheet } from "./dk-helpers.ts";

/** Stalorent's race (training/Looks.ts: race 1, a Human). */
export const HUMAN = 1;

/** The procs no S7a1 lab holds (the plan's rules): Renewed Hope, Inspiration, Focused Will, Inner Fire. */
export const LATER = [57472, 15363, 45244, 48168] as const;

/** Stalorent's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function priestSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  for (const id of keep) if ((LATER as readonly number[]).includes(id)) throw new Error(`priestSheet: ${id} is S7a2's`);
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function priestLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet; runnerTank?: boolean; full?: boolean } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  // `full`: the whole premade sheet (every proc kept), for the kit check (Task 9).
  const sheet = opts.sheet ?? (opts.full ? priestSheet() : priestSheet(opts.keep ?? []));
  const priest = addUnit(world, { kind: "player", name: "Stalorent", cls: "priest", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const tankSheet = dkSheet([]);
  const tank = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 10, y: 0 }, facing: 0, maxHp: tankSheet.maxHealth, sheet: tankSheet, group: 0 });
  const rogueSheet = sheetOf({ cls: "rogue", role: "melee", race: HUMAN, icc: false, enhancements: false });
  const model = addUnit(world, { kind: "player", name: "Teresa", cls: "rogue", role: "melee", pos: { x: 0, y: 8 }, facing: 0, maxHp: rogueSheet.maxHealth, sheet: rogueSheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 13, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  addThreat(dummy, tank, 1000, { ignoreModifiers: true });
  tank.hp = Math.trunc(tank.maxHp / 2);
  model.hp = Math.trunc(model.maxHp / 2);
  if (opts.runnerTank) enableCaster(tank);
  if (opts.enable) enableCaster(priest);
  priest.target = tank.id;
  return { world, priest, tank, model, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** The sheet with every school's spell crit at 100 (a copy; rolls.ts critDoneChance reads the sheet's field), so that every heal crits. */
export function alwaysCrit(sheet: Sheet): Sheet {
  return { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map((c, i) => (i === 0 ? c : 100)) };
}

/** The sheet with every school's spell crit at 0 (a copy), so that no heal crits. */
export function neverCrit(sheet: Sheet): Sheet {
  return { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map(() => 0) };
}

/** The unit's held aura of `spell` from `source`, or undefined. */
export const heldOf = (u: Unit, spell: number, source?: Unit) => u.auras.find((a) => a.spell === spell && (source === undefined || a.source === source.id));
```

If `sheetOf` refuses `rogue:melee` or a Human rogue, use the rogue's race from training/Looks.ts `Teresa` and note it.

- [ ] **Step 3: Write the failing tests**

In `tests/engine-sheet-parity.test.ts`, add the row:

```ts
  { key: "priest:healer", race: 1 }, // Paritypri: a Human, like Stalorent (training/Looks.ts)
```

Then create `tests/engine-pri-sheet.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { priestSheet } from "./priest-helpers.ts";

test("Inner Fire with Improved Inner Fire: spell power 120 × 1.45 = 174, armour 2440 × 1.45 (14771 ALL_EFFECTS +45 %)", () => {
  const s = priestSheet();
  const fire = s.auraEffects.filter((e) => e.spell === 48168);
  assert.ok(fire.some((e) => e.amount === 174), `Inner Fire's effects ${JSON.stringify(fire.map((e) => [e.aura, e.amount]))}`);
  assert.ok(fire.some((e) => e.amount === Math.trunc(2440 * 1.45)));
});

test("Mental Strength +15 % intellect, Enlightenment +6 % spirit and +6 % spell haste, The Human Spirit +3 % spirit are on the sheet", () => {
  const s = priestSheet();
  for (const id of [18555, 34910, 20598]) assert.ok(s.auraEffects.some((e) => e.spell === id), `${id} on the sheet`);
});

test("Meditation: 50 % of the spirit regeneration while casting (14777, aura 134)", () => {
  const s = priestSheet();
  assert.equal(s.auraEffects.find((e) => e.spell === 14777 && e.aura === 134)?.amount, 50);
});
```

- [ ] **Step 4: Run the tests to see them fail**

Run: `node --test tests/engine-sheet-parity.test.ts tests/engine-pri-sheet.test.ts`
Expected: the parity row fails with ENOENT on `tests/fixtures/sheets/priest-healer.json`. A failure of engine-pri-sheet names a sheet
gap; note it. Inner Fire's charges on a sheet buff are not read here: the sheet carries its modifiers only (passiveChargesNotBuilt
fires at a proc, and LATER keeps 48168 out of the labs).

- [ ] **Step 5: Make the reference character and read it**

With the page in the world on the GM test account, as a new Human priest "Paritypri" (tools/create-test-character.ts, race 1,
class 5):
```bash
node tools/parity-character.ts setup priest:healer
node tools/parity-character.ts read priest:healer
```
Expected: `tests/fixtures/sheets/priest-healer.json` is written, with the buffs the character then held (Inner Fire among them: cast it
on the reference before `read`). If the tool throws for the wand slot, fix the tool at that slot.

- [ ] **Step 6: Run the parity test; fix the sheet at each gap's cause**

Run: `node --test tests/engine-sheet-parity.test.ts`
Expected: PASS. For a mismatch, find the AzerothCore line that makes the server's number (SS for stats, mana and regeneration) and fix
sheet.ts there, citing it. Spell power and healing power must be exact: PW:S (Task 3) and every heal read them.

- [ ] **Step 7: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. A sheet fix moves Stalorent's model sheet, which her model does not read. If golden
differs, stop and report.

- [ ] **Step 8: Stage**

```bash
git add tests/priest-helpers.ts tests/fixtures/sheets/priest-healer.json tests/engine-sheet-parity.test.ts tests/engine-pri-sheet.test.ts
```
Also stage `src/engine/character/sheet.ts` and `tools/character-data.ts` if they changed.

---

### Task 2: One absorb function for runner and model victims [Fable, 6 Dec 2026, Q1]

absorb.ts absorbDamage serves model victims too. splitModelDamage goes, and its callers call absorbDamage.

The order stays CalcAbsorbResist's: the model's taken step (combat.ts takenModifier) before the call, then SCHOOL_ABSORB (U l.2414–2490),
then SPLIT_DAMAGE_PCT (U l.2620–2690). The mana shields, the flat split and the attacker's absorb-ignoring auras stay errors, as for runner
victims. The resist part stays unbuilt for models: models take no resist roll today, and this task adds none.

The gate is `holdsAbsorb(unit)`: a model unit holding a runner aura with a SCHOOL_ABSORB or SPLIT_DAMAGE_PCT effect. It replaces
holdsSplit, with the same per-spell cache. A model without such an aura takes exactly today's path, so golden cannot move unless a
runner already puts an absorb on a model. In the default raid only Durgur's Sacred Shield exists, and his rotation casts it on himself
(server/rotations/prot-paladin.json `sacred-shield`, target `self`).

**Files:**
- Modify: `src/engine/spells/absorb.ts` (remove `splitModelDamage`; absorbDamage's header names model victims)
- Modify: `src/engine/combat.ts:400-436` (`holdsAbsorb`; dealDamage's branch)
- Modify: `src/engine/spells/hooks.ts` (`takenHooks.modelAbsorb` in place of `modelSplit`)
- Modify: `src/engine/spells/runner.ts:84-91` (the hook), `src/engine/spells/melee.ts:699-705` and `:1270-1271` (the model calls)
- Modify: `tests/engine-divine-sacrifice-models.test.ts` (header item 4 and any assertion that a model's own absorbs are unbuilt)
- Test: `tests/engine-pri-model-absorb.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pri-model-absorb.test.ts
// S7a1 Task 2 [Fable, 6 Dec 2026, Q1]: one absorb function (absorb.ts absorbDamage) for runner and model victims, in CalcAbsorbResist's
// order: the model's taken step (combat.ts takenModifier), then SCHOOL_ABSORB (U l.2414–2490), then the SPLIT_DAMAGE_PCT part (U l.2620–2690).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { dealDamage, holdsAbsorb, takenModifier } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";

const SS_ABSORB = 58597, DIVINE_SACRIFICE = 64205;

/** engine-divine-sacrifice-models.test.ts's lab: the dummy, Durgur (a runner), Teresa (a model rogue), the rule at the pull or none. */
function lab(rule: Partial<Mechanic> | null = null) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  playbook.raid = [...(playbook.raid ?? []), { name: "Teresa", cls: "rogue", role: "melee" }];
  if (rule) playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id), ...rule }];
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook });
  const unit = (name: string) => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, durgur: unit("Durgur"), teresa: unit("Teresa"), dummy: inWorld(world).find((u) => u.kind === "boss")! };
}

/** Durgur's Sacred Shield absorb on the model, as his runner applies it (58597 with his DoEffectCalcAmount). */
function shieldOn(l: ReturnType<typeof lab>) {
  const aura = applyAura(l.world, l.durgur, l.teresa, spellInfo(SS_ABSORB), l.world.time, unitRng(l.world, l.durgur));
  assert.ok(aura.amounts![0]! > 0, `58597's amount ${aura.amounts![0]}`);
  return aura;
}

test("a model holding a runner's absorb: holdsAbsorb, the hit after its taken step loses the absorb, the event names it", () => {
  const l = lab();
  assert.equal(holdsAbsorb(l.teresa), false);
  const aura = shieldOn(l);
  assert.equal(holdsAbsorb(l.teresa), true);
  const amount = aura.amounts![0]!, landed = Math.round(1000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length, hp = l.teresa.hp;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1000);
  const hit = eventsOf(l.world.events.slice(from), "damage").find((e) => e.unit === l.teresa.id)!;
  const absorbed = Math.min(amount, landed);
  assert.equal(hit.absorbed, absorbed);
  assert.equal(hit.amount, landed - absorbed);
  assert.equal(l.teresa.hp, hp - (landed - absorbed));
});

test("the model's absorb counts down and goes by AURA_REMOVE_BY_ENEMY_SPELL at 0 (U l.2474–2482)", () => {
  const l = lab();
  const aura = shieldOn(l);
  const amount = aura.amounts![0]!;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1);
  assert.equal(aura.amounts![0], amount - Math.min(amount, Math.round(1 * takenModifier(l.teresa, 1))));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 100_000);
  assert.ok(!l.teresa.auras.includes(aura), "the shield is gone");
  assert.ok(eventsOf(l.world.events.slice(from), "aura").some((e) => e.spell === SS_ABSORB && !e.on));
});

test("the order: taken step, then the absorb, then Divine Sacrifice's split of what is left (U l.2414–2690)", () => {
  const l = lab({});
  for (let t = 0; t < 400 && !l.teresa.auras.some((a) => a.spell === DIVINE_SACRIFICE); t++) run(l.world, 50, l.systems);
  const aura = shieldOn(l);
  const amount = aura.amounts![0]!;
  const landed = Math.round(20_000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 20_000);
  const ev = eventsOf(l.world.events.slice(from), "damage");
  const onHer = ev.find((e) => e.unit === l.teresa.id)!, onHim = ev.find((e) => e.unit === l.durgur.id && e.spell === DIVINE_SACRIFICE)!;
  const left = landed - Math.min(amount, landed);
  // 30 % of what the absorb left goes to Durgur (spell_pal_divine_sacrifice's caps aside); the rest lands on her.
  assert.ok(onHim, "the split follows the absorb");
  assert.equal(onHer.amount + (onHer.absorbed ?? 0), landed);
  assert.ok(onHer.amount <= left);
});

test("a model without a runner absorb or split takes exactly the old path (no absorb call)", () => {
  const l = lab();
  const landed = Math.round(1000 * takenModifier(l.teresa, 1));
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.teresa, 0, 1000);
  const hit = eventsOf(l.world.events.slice(from), "damage").find((e) => e.unit === l.teresa.id)!;
  assert.equal(hit.amount, landed);
  assert.equal(hit.absorbed, undefined);
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-model-absorb.test.ts`
Expected: FAIL on the import of `holdsAbsorb`.

- [ ] **Step 3: Build it**

- combat.ts:
  - rename holdsSplit to `holdsAbsorb`. It is true for a runner aura (with `since`) that has an aura effect of SCHOOL_ABSORB
    (AURA.SCHOOL_ABSORB) or SPLIT_DAMAGE_PCT 81, cached by spell.
  - dealDamage's branch becomes
    `if (landed > 0 && holdsAbsorb(unit)) { const r = requireTaken("modelAbsorb")(…); … }`, with the same `extra.absorbed` merge.
  - The comments name CalcAbsorbResist's order and Fable's Q1.
- hooks.ts: `takenHooks.modelAbsorb` takes `modelSplit`'s signature and its doc: "the model's damage after its taken step through
  absorb.ts absorbDamage (CalcAbsorbResist's absorb and split parts) [Fable, 6 Dec 2026, Q1]".
- runner.ts l.84–91: `takenHooks.modelAbsorb = (world, source, victim, damage, school, spell, at) => { const info = …; return absorbDamage(world, source, victim, damage, school, info, kind, at); }`.
  Remove the splitModelDamage import.
- melee.ts l.699–705 and l.1270–1271: the model branch calls absorbDamage, gated by holdsAbsorb, in place of splitModelDamage.
- absorb.ts:
  - delete splitModelDamage;
  - absorbDamage's header says that the victim is a runner or a model unit, and that for a model the caller has applied its taken
    step;
  - absorbersOf already reads `victim.sheet?.auras`, so a model's sheet passives are read as the server reads them. A model's
    passive absorb that counts its amount still throws there.
- engine-divine-sacrifice-models.test.ts: item 4 of the header becomes "the model's absorbs: absorb.ts absorbDamage, one function
  (S7a1 Task 2 [Fable, 6 Dec 2026, Q1])". Change any assertion that a model's absorb is refused into the new behaviour, or remove it
  when Task 2's tests cover it.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-pri-model-absorb.test.ts tests/engine-divine-sacrifice-models.test.ts tests/engine-pal-absorbs.test.ts`
Expected: PASS.

- [ ] **Step 5: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. A difference means a runner already puts an absorb on a model in a fight: stop and report
which aura on which unit.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/absorb.ts src/engine/combat.ts src/engine/spells/hooks.ts src/engine/spells/runner.ts src/engine/spells/melee.ts tests/engine-divine-sacrifice-models.test.ts tests/engine-pri-model-absorb.test.ts
```

---

### Task 3: Power Word: Shield, Weakened Soul and the exclude auras

PW:S 48066 enters the kit with its two scripts, and Weakened Soul comes from its precast. Both are tested on a runner victim (Valdris
with `runnerTank`) and a model victim (Teresa) from the start (correction 10).

**What to build:**
- **The export:** ExcludeCasterAuraSpell and ExcludeTargetAuraSpell (Spell.dbc fields 26 and 27; spell_dbc's columns of the same
  names) as `cast.excludeCasterAuraSpell` and `cast.excludeTargetAuraSpell`. SIC l.989–1001 sets Heroism's and Bloodlust's
  ExcludeTargetAuraSpell to 57723 and 57724; it moves from the note at tools/character-data.ts l.783 into the correction table.
  heroism.ts applies Sated and Exhaustion itself, and no kit casts Heroism; Step 6 checks that heroism.ts does not read the new field
  twice.
- **The checks** (castable.ts):
  - the caster holding its ExcludeCasterAuraSpell refuses "aura" (Spell::CheckCast S l.6005: SPELL_FAILED_CASTER_AURASTATE);
  - the target holding its ExcludeTargetAuraSpell refuses "aura" inside the target checks (SpellInfo::CheckTarget SI l.1860:
    SPELL_FAILED_TARGET_AURASTATE);
  - both read GetSpellIdForDifficulty's id, the same id at 10N.
- **The precast** (cast.ts preCastSpell, S l.9172–9180): for a spell with a family, a negative ExcludeCasterAuraSpell, then a negative
  ExcludeTargetAuraSpell (which wins), become the precast. The paladin's switch follows and overrides it (S l.9183–9201). A precast id
  whose positivity is unchecked is an error (procs.ts isPositiveSpell).
- **PW:S's aura script** spell_pri_power_word_shield_aura (PRI l.701–739), DoEffectCalcAmount of effect 0, which is CalculateSpellAmount
  (PRI l.660–699):
  - `bonus = 0.8068f`, plus `CalculatePct(1.0f, borrowedTime)` from the caster's DUMMY of the priest family at icon 2899, effect 1
    (Borrowed Time 52800's 40);
  - `bonus *= SpellBaseHealingBonusDone(school)` (heal.ts healingPowerOf);
  - `bonus = ApplyEffectModifiers(spell, 0, bonus)` (ALL_EFFECTS then EFFECT1: Improved PW:S 14769, the T10 4P 70798);
  - `bonus *= CalculateLevelPenalty` (heal.ts levelPenalty);
  - `amount += int32(bonus)`;
  - AddPct of Twin Disciplines (the caster's own ADD_PCT_MODIFIER of the priest family at mask [0x400000, 0, 0]);
  - AddPct of the caster's largest positive MOD_HEALING_DONE_PERCENT (Focused Power);
  - no dampening.
  - Its AfterEffectAbsorb (Reflective Shield, l.717–732) reads talent 33201, which the premade lacks: a no-op that returns at once, with
    a test.
- **PW:S's spell script** spell_pri_power_word_shield (PRI l.740–768): CheckCast without an explicit target refuses "target"
  (SPELL_FAILED_BAD_TARGETS). If the target holds a SCHOOL_ABSORB effect 0 of the priest family at PW:S's icon whose amount exceeds the
  new CalculateSpellAmount of Effects[0].CalcValue, it refuses "aura" with `checkCastResults: { aura: "SPELL_FAILED_AURA_BOUNCED" }`.
- **KITS["priest:healer"] = [48066]**; 6788's positivity is checked (expected negative: MECHANIC_IMMUNITY with SPELL_ATTR0_AURA_IS_DEBUFF;
  read its attributes in Step 1).

**Files:**
- Modify: `tools/character-data.ts` (the two fields; SIC l.989–1001 into the correction table)
- Modify: `src/engine/spells/data.ts` (SpellInfo's cast fields)
- Modify: `src/engine/spells/castable.ts:170-182` and `:245` (the two refusals)
- Modify: `src/engine/spells/cast.ts:1190-1222` (preCastSpell)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED: 6788)
- Create: `src/engine/spells/scripts/priest.ts`
- Modify: `src/engine/spells/scripts/index.ts`, `src/engine/spells/scripts/casts.ts`
- Modify: `src/engine/character/specs.ts` (KITS)
- Test: `tests/engine-pri-shield.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 48066 6788 52800 14769 52803 33190 70798`
Expected:
- 48066: family 6, icon (note it), effect 0 SCHOOL_ABSORB misc 127, base 2230 + 1, duration 30 s, category 56 with a 4000 ms
  category cooldown, field 27 = 6788;
- 6788: MECHANIC_IMMUNITY misc 19, 15 s, attributes with AURA_IS_DEBUFF;
- 52800 effect 1: a DUMMY at icon 2899 with 40;
- 52803 effect 0: ADD_PCT_MODIFIER with class mask word 0 holding 0x400000.

If a value differs, the test follows the data; note it.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-shield.test.ts
// S7a1 Task 3: Power Word: Shield 48066 (PRI l.660–768), Weakened Soul 6788 from the precast (S l.9172–9180, DoTriggersOnSpellHit
// S l.3363–3376), the exclusions (S l.6005, SI l.1860). On a runner victim (Valdris) and a model victim (Teresa).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { canCast, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo, plainValue } from "../src/engine/spells/data.ts";
import { healingPowerOf, levelPenalty } from "../src/engine/spells/heal.ts";
import { OP, addPct, applyModF } from "../src/engine/spells/mods.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const PWS = 48066, WEAKENED_SOUL = 6788;
const f = Math.fround;

/** CalculateSpellAmount (PRI l.660–699) from the test's side, for Stalorent's sheet: base with ALL_EFFECTS, the bonus, the two AddPcts. */
function expectedAmount(priest: Parameters<typeof healingPowerOf>[0]): number {
  const spell = spellInfo(PWS);
  const base = Math.trunc(applyModF(priest, spell, OP.ALL_EFFECTS, plainValue(PWS, 0)));
  let bonus = f(0.8068 + f(40 / 100));
  bonus = f(bonus * healingPowerOf(priest, spell));
  bonus = applyModF(priest, spell, OP.EFFECT1, applyModF(priest, spell, OP.ALL_EFFECTS, bonus));
  bonus = f(bonus * levelPenalty(priest, spell));
  let amount = base + Math.trunc(bonus);
  amount = addPct(amount, 5, true); // Twin Disciplines 52803
  amount = addPct(amount, 4, true); // Focused Power 33190's MOD_HEALING_DONE_PERCENT
  return amount;
}

for (const who of ["tank", "model"] as const) {
  test(`PW:S on the ${who}: CalculateSpellAmount's amount, 30 s, then Weakened Soul 15 s from her (the precast after the aura)`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true });
    const target = l[who];
    l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: target.id }]));
    run(l.world, 100, l.systems);
    const shield = heldOf(target, PWS, l.priest)!;
    assert.ok(shield, "PW:S held");
    assert.equal(shield.until - shield.since!, 30_000);
    assert.equal(shield.amounts![0], expectedAmount(l.priest));
    const ws = heldOf(target, WEAKENED_SOUL, l.priest)!;
    assert.ok(ws, "Weakened Soul held");
    assert.equal(ws.until - ws.since!, 15_000);
    assert.ok(target.auras.indexOf(shield) < target.auras.indexOf(ws), "the shield first: DoTriggersOnSpellHit after the effects");
  });
}

test("Weakened Soul refuses a second PW:S at its holder: TARGET_AURASTATE ('aura'), from any priest (SI l.1860)", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  casterState(l.priest)!.gcd = {};
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), "aura");
});

test("PW:S's cooldown is 0 (4 s category recovery − Soul Warding's 4 s): a second PW:S at another target after the GCD", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }, { spell: PWS, target: l.model.id }]));
  run(l.world, 1600, l.systems);
  assert.ok(heldOf(l.model, PWS, l.priest), "the second shield at 1.5 s");
});

test("AURA_BOUNCED: a held PW:S with more left than the new amount refuses ('aura'; checkCastResults SPELL_FAILED_AURA_BOUNCED)", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const shield = heldOf(l.tank, PWS)!;
  l.tank.auras = l.tank.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  shield.amounts = { 0: expectedAmount(l.priest) + 1 };
  casterState(l.priest)!.gcd = {};
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), "aura");
  assert.equal(spellScripts["spell_pri_power_word_shield"]!.checkCastResults!.aura, "SPELL_FAILED_AURA_BOUNCED");
  shield.amounts = { 0: expectedAmount(l.priest) };
  assert.equal(canCast(l.world, l.priest, { spell: PWS, target: l.tank.id }, l.world.time), null, "equal does not bounce (>)");
});

test("the shield absorbs on the model and on the runner, and goes at 0", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.model.id }]));
  run(l.world, 100, l.systems);
  dealDamage(l.world, l.dummy, l.model, 0, 100_000);
  assert.equal(heldOf(l.model, PWS), undefined);
});

test("the exclusions read the export: 48066's excludeTargetAuraSpell is 6788; Divine Protection 498's excludeCasterAuraSpell is 61988", () => {
  assert.equal(spellInfo(PWS).cast.excludeTargetAuraSpell, WEAKENED_SOUL);
  assert.equal(spellInfo(498).cast.excludeCasterAuraSpell, 61988);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node tools/character-data.ts && node --test tests/engine-pri-shield.test.ts`
Expected: FAIL. Before the build, enableCaster refuses the missing kit.

- [ ] **Step 4: Build it**

Build it as "What to build" says, in this order:
1. the export;
2. data.ts;
3. castable.ts;
4. the precast;
5. priest.ts with both scripts, registered in index.ts, `SCRIPT_CASTS.spell_pri_power_word_shield_aura = []` and
   `spell_pri_power_word_shield = []`;
6. KITS;
7. POSITIVITY_CHECKED 6788, with the reason in the comment block above it (procs.ts l.640–652 style).

PW:S's CheckCast reads the held aura's current amount (absorb.ts counts it down in `amounts`); "the same icon" reads characters.json's
`icon`. Then run `node tools/character-data.ts`.

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-pri-shield.test.ts tests/engine-pri-model-absorb.test.ts tests/engine-pal-absorbs.test.ts tests/engine-heroism.test.ts`
Expected: PASS.

- [ ] **Step 6: Check Heroism and Divine Protection**

Run: `rg -n "excludeTargetAuraSpell|excludeCasterAuraSpell" src/engine`
Expected: only castable.ts, cast.ts and data.ts read them; heroism.ts does not. In tests/engine-pal-absorbs.test.ts Divine
Protection's tests still pass. If Durgur's DP is now refused under 61988 somewhere it was not before, note where.

- [ ] **Step 7: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. If golden differs (the caster exclusion on Durgur's Divine Protection is the only candidate),
stop and report.

- [ ] **Step 8: Stage**

```bash
git add tools/character-data.ts src/engine/spells/data.ts src/engine/spells/castable.ts src/engine/spells/cast.ts src/engine/spells/procs.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/index.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts tests/engine-pri-shield.test.ts
```

---

### Task 4: Borrowed Time and Renewed Hope's crit part

**Borrowed Time:**
- The talent 52800's effect 0 procs 59891 on PW:S. Its row is spell_proc −52795 (final: SP updates 2026_02_18_01 l.523; family mask
  [1, 0, 0], hit phase).
- The buff 59891's row is spell_proc −59887 (base l.60; final: 2026_02_18_01 l.1300; ProcFlags 0, SpellPhaseMask 1). It reaches 59891
  through spell_ranks (2026_10_15_03 l.3–9). The positive row 59891 of 2026_02_18_01 l.1264 is deleted again at l.1750 [Fable, 6 Dec
  2026, correction 1; the spec's note].
- ProcFlags 0 takes the DBC's 0x14000 (DONE_SPELL_MAGIC_DMG_CLASS_POS | _NEG). So the next non-triggered magic spell consumes it at its
  CAST phase (procs.ts PHASE.CAST, the raise at l.728–733), an instant included; a non-magic spell does not.
- Its +25 % MOD_CASTING_SPEED_NOT_STACK is read at the next cast's start.

**Renewed Hope's crit part** (U l.9037–9041, in SpellTakenCritChance's loop over the caster's OVERRIDE_CLASS_SCRIPTS that affect the
spell):
- case 7997 (Renewed Hope rank 1, 57470) and case 7998 (rank 2, 57472): +amount when the victim holds 6788.
- Improved Flash Heal 63506's effect 0 is a DUMMY 4 with misc 7997, not an OVERRIDE_CLASS_SCRIPTS, so it is not in that loop: inert
  [Fable, 6 Dec 2026, Q9; correction 5].
- rolls.ts critChance builds this one switch; any other misc of that switch that the caster holds and that affects the spell is an
  error.

**Files:**
- Modify: `src/engine/spells/rolls.ts:42-75` (the class scripts 7997/7998)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED 59891, as checked)
- Test: `tests/engine-pri-borrowed-time.test.ts`

- [ ] **Step 1: Pin the rows**

Run:
```bash
node -e 'const c=require("./src/generated/characters.json"); for (const id of [52800, 59891, 57472]) console.log(id, JSON.stringify(c.spellProc[id]))'
node tools/spell-dump.ts 59891 63506 57472
```
Expected:
- 52800: family 6, mask [1, 0, 0], phase 2;
- 59891: phase 1, procFlags 0;
- 57472: cooldown 15000;
- 59891's DBC procFlags 0x14000;
- 63506 effect 0: aura 4, misc 7997;
- 57472 effect 0: aura 112, misc 7998, amount 4.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-borrowed-time.test.ts
// S7a1 Task 4: Borrowed Time 52800 → 59891 (spell_proc −52795, −59887 via spell_ranks; procFlags 0x14000 at the CAST phase) and Renewed
// Hope's crit part (U l.9037–9041; 63506's DUMMY misc 7997 is not read) [Fable, 6 Dec 2026, Q9, Q10; corrections 1 and 5].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { procCast } from "../src/engine/spells/procs.ts";
import { unitRng } from "../src/engine/rng.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const PWS = 48066, BORROWED_TIME = 52800, BT_BUFF = 59891, WEAKENED_SOUL = 6788, FLASH_HEAL = 48071, RENEWED_HOPE = 57472;

test("PW:S gives her 59891 (6 s, +25 % cast speed); the next PW:S (an instant magic spell) consumes it at its CAST phase", () => {
  const l = priestLab(() => null, { enable: true, keep: [BORROWED_TIME, BT_BUFF] });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const bt = heldOf(l.priest, BT_BUFF)!;
  assert.ok(bt, "59891 on her");
  assert.equal(bt.until - bt.since!, 6000);
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.model.id }]));
  run(l.world, 1600, l.systems);
  // The second PW:S consumed the first's buff and gave a new one: the held 59891 is the second's.
  const now = heldOf(l.priest, BT_BUFF)!;
  assert.ok(now && now !== bt && now.since! >= 1500, "the first 59891 consumed, a new one from the second PW:S");
});

test("Borrowed Time is consumed by a magic spell's CAST phase, not by a DMG_CLASS_NONE spell's (procFlags 0x14000)", () => {
  // procs.ts procCast is the CAST phase (S l.4106–4145). Icebound Fortitude 48792 is of damage class 0 and its positivity is checked
  // (procs.ts POSITIVITY_CHECKED); it stands in for a non-magic spell of hers, which the priest kit lacks: the matcher reads only the event.
  const l = priestLab(() => null, { enable: true, keep: [BORROWED_TIME, BT_BUFF] });
  applyAura(l.world, l.priest, l.priest, spellInfo(BT_BUFF), 0, unitRng(l.world, l.priest));
  assert.equal(spellInfo(48792).cast.dmgClass, 0);
  procCast(l.world, l.priest, spellInfo(48792), { spell: 48792, applied: [] }, false, 0);
  assert.ok(heldOf(l.priest, BT_BUFF), "still held after a DMG_CLASS_NONE cast");
  assert.equal(spellInfo(FLASH_HEAL).cast.dmgClass, 1);
  procCast(l.world, l.priest, spellInfo(FLASH_HEAL), { spell: FLASH_HEAL, applied: [] }, false, 0);
  assert.equal(heldOf(l.priest, BT_BUFF), undefined, "consumed by a magic cast");
});

test("Renewed Hope: +4 % crit for Flash Heal at a target under Weakened Soul (case 7998); Improved Flash Heal's misc 7997 DUMMY adds nothing", () => {
  const l = priestLab(() => null, { enable: true, keep: [] });
  const fh = spellInfo(FLASH_HEAL);
  l.tank.hp = Math.trunc(l.tank.maxHp * 0.4); // at or below 50 %: Improved Flash Heal's condition, which AzerothCore does not read
  const before = critChance(l.priest, l.tank, fh, undefined, true);
  applyAura(l.world, l.priest, l.tank, spellInfo(WEAKENED_SOUL), 0, unitRng(l.world, l.priest));
  assert.equal(critChance(l.priest, l.tank, fh, undefined, true), before + 4);
  assert.ok(priestSheet().auraEffects.some((e) => e.spell === RENEWED_HOPE && e.aura === 112 && e.misc === 7998));
});

test("Renewed Hope's crit is for its class mask only: PW:S's chance does not move under Weakened Soul", () => {
  const l = priestLab(() => null, { enable: true });
  const pws = spellInfo(PWS);
  const before = critChance(l.priest, l.tank, pws, undefined, true);
  applyAura(l.world, l.priest, l.tank, spellInfo(WEAKENED_SOUL), 0, unitRng(l.world, l.priest));
  assert.equal(critChance(l.priest, l.tank, pws, undefined, true), before);
});
```

The Flash Heal tests need 48071's record: add 48071 to KITS here, without casting it (it is cast in Task 7). If 48792's record is not
loaded in the priest's world (data.ts reads one export, so it is), use another DMG_CLASS_NONE spell from POSITIVITY_CHECKED and name it.

- [ ] **Step 3: Run them to see them fail**

Run: `node tools/character-data.ts && node --test tests/engine-pri-borrowed-time.test.ts`
Expected: the crit tests fail (no class scripts in the taken part). The Borrowed Time tests may pass already if procs.ts reads the
phase and the DBC's procFlags; then they pin it.

- [ ] **Step 4: Build it**

- In rolls.ts critChance, after the done part and for a caster with a sheet: for each of the caster's OVERRIDE_CLASS_SCRIPTS effects that
  affects the spell (mods.ts isAffected with its family and class mask), switch on the misc:
  - 7997 and 7998: `if (holds(victim, 6788)) chance += amount`;
  - the other cases of U l.9010–9175 that the caster holds and that affect the spell: an error naming the misc.
  - Update the header's "Not built" list.
- POSITIVITY_CHECKED: 59891.
- KITS: add 48071.

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-borrowed-time.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. The druid's and the paladin's heals take the same crit code: an error from another misc
in their tests names a class script they hold; report it.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/rolls.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/engine-pri-borrowed-time.test.ts
```

---

### Task 5: The Glyph of Power Word: Shield and the T10 4P

**The glyph** (Aura::HandleAuraSpecificMods' apply part, SAU l.1549–1558):
- When an aura of the priest family with family flags [0] & 0x1 and [2] & 0x400 (PW:S) is applied with its effect 0, and the caster
  holds 55672's effect 0, the caster casts 56160 at the holder, triggered. The base point is `glyph amount × the shield's effect 0
  amount / 100` (int32), with the shield as the triggering aura.
- 56160 is a heal. Its done bonus and crit come from its own record; Divine Aegis procs on its crit (Task 8).
- It lives in the new specificMods.ts as an apply listener: auraHooks.changed with `applied`, or a new `auraHooks.applied` if
  `changed` fires on refreshes too. HandleAuraSpecificMods runs at a new application and at a reapply (read SAU l.1339 on for
  `apply`/`onReapply`, and follow it).

**The T10 4P** 70798 is a sheet aura: ALL_EFFECTS +5 % at PW:S's class mask. Task 3's amount already reads ALL_EFFECTS on the base and
on the bonus. This task pins it.

**Files:**
- Create: `src/engine/spells/specificMods.ts` (imported by runner.ts)
- Modify: `src/engine/spells/hooks.ts` (if a listener kind is missing)
- Modify: `src/engine/spells/scripts/casts.ts` (the specific mods' casts: 56160, declared as SCRIPT_CASTS are)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED 56160)
- Test: `tests/engine-pri-glyph.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pri-glyph.test.ts
// S7a1 Task 5: the Glyph of Power Word: Shield 55672 (SAU l.1549–1558: 56160 at the holder with 20 % of the absorb) and the T10 4P 70798
// (ALL_EFFECTS +5 % on PW:S).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const PWS = 48066, GLYPH = 55672, GLYPH_HEAL = 56160, T10_4P = 70798;

for (const who of ["tank", "model"] as const) {
  test(`the glyph: PW:S on the ${who} heals it at once by 56160 with 20 % of the absorb as its base point`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true, sheet: neverCrit(priestSheet([GLYPH])) });
    const target = l[who];
    l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: target.id }]));
    run(l.world, 100, l.systems);
    const shield = heldOf(target, PWS)!;
    const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === GLYPH_HEAL && e.unit === target.id);
    assert.ok(heal, "56160 on the holder");
    // The base point is int32(20 × amount / 100); the heal adds 56160's own done and taken bonuses (its spell_bonus_data, if any).
    assert.ok(heal.amount + (heal.overheal ?? 0) >= Math.trunc((20 * shield.amounts![0]!) / 100));
  });
}

test("without the glyph in the sheet no 56160", () => {
  const sheet = priestSheet([]);
  const l = priestLab(() => null, { enable: true, sheet: { ...sheet, auras: sheet.auras.filter((a) => a !== GLYPH), auraEffects: sheet.auraEffects.filter((e) => e.spell !== GLYPH) } });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  assert.equal(eventsOf(l.world.events, "heal").filter((e) => e.spell === GLYPH_HEAL).length, 0);
});

test("the T10 4P: PW:S's amount is 5 % higher on base and bonus with 70798 than without", () => {
  const amountWith = (has: boolean) => {
    const s = priestSheet([]);
    const sheet = has ? s : { ...s, auras: s.auras.filter((a) => a !== T10_4P), auraEffects: s.auraEffects.filter((e) => e.spell !== T10_4P) };
    const l = priestLab(() => null, { enable: true, sheet });
    l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
    run(l.world, 100, l.systems);
    return heldOf(l.tank, PWS)!.amounts![0]!;
  };
  const a = amountWith(true), b = amountWith(false);
  assert.ok(a > b, `${a} > ${b}`);
  assert.ok(Math.abs(a / b - 1.05) < 0.01, `ratio ${a / b}`);
});
```

Check that the Gear.ts set gives 70798 on the sheet. If it does not, the test's sheet adds it the way sheet.ts adds set bonuses; note
it.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-glyph.test.ts`
Expected: the glyph tests fail (no 56160).

- [ ] **Step 3: Build it**

specificMods.ts registers the apply listener at import and casts through cast.ts castTriggered
`(world, caster, holder, 56160, at, { amounts: { 0: heal }, byAura: … })`. runner.ts imports it. KITS gets nothing: 56160 is a
specific mod's cast, declared where enableCaster checks the scripts' casts (scripts/casts.ts; a `SPECIFIC_MOD_CASTS` entry if
SCRIPT_CASTS is keyed by script name only). The glyph's effect 0 amount comes from the caster's sheet (`auraEffects` of 55672 at i 0).

- [ ] **Step 4: Run the tests, then everything**

Run: `node --test tests/engine-pri-glyph.test.ts tests/engine-pri-shield.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

```bash
git add src/engine/spells/specificMods.ts src/engine/spells/hooks.ts src/engine/spells/runner.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts tests/engine-pri-glyph.test.ts
```

---

### Task 6: Rapture

Rapture lives in Aura::HandleAuraSpecificMods' removal part (SAU l.1773–1832), as a removal listener in specificMods.ts, called with the
remove mode (hooks.ts `auraHooks.removed`, raised by combat.ts removeAuraEntry where it already marks "spell_linked_spell after the
effects (U l.4698 → Aura::HandleAuraSpecificMods)").

- **When:** a PW:S (family flags [0] & 0x1) removed by "enemySpell", whose caster holds a rank of 47535 (GetAuraOfRankedSpell). In the
  lab, the talent is in her sheet; read the rank's id from the sheet, 47537.
- **The cooldown** [Fable, 6 Dec 2026, Q2]:
  - a player caster;
  - if `cooldowns[47537]` is running, the proc is refused unless the cooldown is at most 500 ms old: the server breaks when
    GetSpellCooldownDelay ≤ 11500 (SAU l.1782–1787);
  - if no cooldown is running, set `cooldowns[47537] = at + 12000` (l.1788–1789). A proc inside the window does not set it again.
- **The caster's mana:** 47755 at herself with `int32(CalculatePct(maxMana, amount + 0.5))` for 47537 (−0.5 for 47535), triggered
  (l.1792–1804). 47537's effect 0 amount comes from the sheet.
- **The target:** roll effect 1's amount, 100 at rank 3, from the caster's stream (roll_chance_i), then by the holder's power type:
  - mana: 63654 with `int32(CalculatePct(maxMana, 2))`;
  - rage: 63653;
  - energy: 63655, unless the holder has 70405;
  - runic power: 63652.
  - Each is cast by the priest at the holder, triggered (l.1806–1830).
  - A model holder has no power (Fable's decision 5, 25 Nov 2026), so after the roll nothing is cast. The roll still draws from the
    stream, as on the server.

**Files:**
- Modify: `src/engine/spells/hooks.ts` (`auraHooks.removed` and its listeners)
- Modify: `src/engine/combat.ts` (raise it at the HandleAuraSpecificMods point of removeAuraEntry, runner auras only)
- Modify: `src/engine/spells/specificMods.ts`
- Modify: `src/engine/spells/scripts/casts.ts` (47755, 63652–63655)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED 47755, 63652, 63653, 63654, 63655)
- Test: `tests/engine-pri-rapture.test.ts`

- [ ] **Step 1: Write the failing tests** [Fable, 6 Dec 2026, correction 3]

```ts
// tests/engine-pri-rapture.test.ts
// S7a1 Task 6: Rapture (SAU l.1773–1832): a PW:S removed by AURA_REMOVE_BY_ENEMY_SPELL; the cooldown on 47537 of 12 s, held in her
// cooldowns, added by the first proc only, with the 500 ms window (GetSpellCooldownDelay <= 11500 breaks) [Fable, 6 Dec 2026, Q2;
// correction 3].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage, removeAuraEntry } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const PWS = 48066, RAPTURE = 47537, RAPTURE_SELF = 47755, RAPTURE_MANA = 63654, RAPTURE_RP = 63652;
const pct = (max: number, p: number) => Math.trunc(Math.fround(Math.fround(max * p) / 100));

/** Shields on the targets (one PW:S each, a GCD apart), from 0. */
function shielded(targets: ("tank" | "model" | "priest")[]) {
  const l = priestLab(() => null, { enable: true, runnerTank: true, keep: [RAPTURE] });
  l.systems[0] = spellRunner(castSequence(targets.map((t) => ({ spell: PWS, target: l[t].id }))));
  run(l.world, 1500 * targets.length + 100, l.systems);
  for (const t of targets) assert.ok(heldOf(l[t], PWS), `PW:S on ${t}`);
  return l;
}
const powerEvents = (l: ReturnType<typeof priestLab>, from: number, spell: number) => eventsOf(l.world.events.slice(from), "power").filter((e) => e.spell === spell);

test("a broken shield: 47755 gives her 2.5 % of her max mana, 63652 gives Valdris runic power; the cooldown ends 12 s after", () => {
  const l = shielded(["tank"]);
  const from = l.world.events.length, at = l.world.time;
  dealDamage(l.world, l.dummy, l.tank, 0, 100_000);
  assert.equal(heldOf(l.tank, PWS), undefined);
  const self = powerEvents(l, from, RAPTURE_SELF);
  assert.equal(self.length, 1);
  assert.equal(self[0]!.amount, pct(l.priest.maxPower!, 2.5));
  assert.equal(powerEvents(l, from, RAPTURE_RP).length, 1);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], at + 12_000);
});

test("a shield on herself gives both 47755 and 63654 (2 % of her max mana)", () => {
  const l = shielded(["priest"]);
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.priest, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 1);
  const mana = powerEvents(l, from, RAPTURE_MANA);
  assert.equal(mana.length, 1);
  assert.equal(mana[0]!.amount, pct(l.priest.maxPower!, 2));
});

test("a shield that runs out after 30 s gives nothing; nor does one removed by a friend (default) or cancelled", () => {
  const l = shielded(["tank", "model"]);
  const from = l.world.events.length;
  removeAuraEntry(l.world, l.model, heldOf(l.model, PWS)!, "default");
  run(l.world, 31_000, l.systems);
  assert.equal(heldOf(l.tank, PWS), undefined, "expired");
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 0);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], undefined);
});

test("two shields broken within 500 ms both give mana; the cooldown is the first proc's + 12 s; a third 1 s later gives nothing", () => {
  const l = shielded(["tank", "model", "priest"]);
  const from = l.world.events.length, at = l.world.time;
  dealDamage(l.world, l.dummy, l.tank, 0, 100_000);
  l.world.time += 400;
  dealDamage(l.world, l.dummy, l.model, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 2);
  assert.equal(casterState(l.priest)!.cooldowns[RAPTURE], at + 12_000, "not added again inside the window");
  l.world.time += 1000;
  dealDamage(l.world, l.dummy, l.priest, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 2, "refused after the window");
});

test("a model holder gets nothing after the roll (no power), and her 47755 still comes", () => {
  const l = shielded(["model"]);
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.model, 0, 100_000);
  assert.equal(powerEvents(l, from, RAPTURE_SELF).length, 1);
  assert.equal(eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.model.id).length, 0);
});
```

Adjust the times to the lab's real GCD: the shields go out 1.5 s apart, so the first may have lost time. If `dealDamage` on the priest
needs the dummy's threat, use `takenHooks` as engine-pri-model-absorb.test.ts does, or the runner's own damage path; note it.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-rapture.test.ts`
Expected: FAIL (no 47755).

- [ ] **Step 3: Build it**

- hooks.ts: `auraHooks.removed(world, unit, aura, mode, at)` with `onRemove(listener)`, as `changed` and `on`.
- combat.ts removeAuraEntry: raise it for a runner aura after the effects' AfterEffectRemove hooks, at the HandleAuraSpecificMods
  comment. On the server the linked spells come first in HandleAuraSpecificMods (SAU l.1364–1402) and the class cases after; keep that
  order.
- specificMods.ts: the Rapture listener as above. The cooldown is world time in `casterState(caster).cooldowns`. A caster without
  casterState (a model priest) has no player cooldowns here and cannot reach this: it casts no PW:S. Throw if it does.

- [ ] **Step 4: Run the tests, then everything**

Run: `node --test tests/engine-pri-rapture.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

```bash
git add src/engine/spells/hooks.ts src/engine/combat.ts src/engine/spells/specificMods.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts tests/engine-pri-rapture.test.ts
```

---

### Task 7: The direct heals and their procs

**What to build:**
- **Kit spells:** Flash Heal 48071 (already a record since Task 4), Greater Heal 48063, Binding Heal 48120, Desperate Prayer 48173,
  Renew 48068, Prayer of Healing 48072, each with its spell_bonus_data row (the spec's list, keyed by first rank; S7a re-reads the
  updates).
- **Binding Heal:** two HEAL effects, at the target (21) and at the caster (1); spell_threat 32546 pct 0.5. The heal threat follows
  S3a's: 0.5 × the effective heal × 0.5, split over the target's creatures (TM l.772–797).
- **Renew:** PERIODIC_HEAL every 3 s for 15 s, with Improved Renew 17191's +15 %. spell_pri_renew (PRI l.819–854): the Empowered Renew
  branch needs icon 3021, which the premade lacks; the hook returns at once, with a test.
- **Prayer of Healing:** the target's party within 30 yd (TARGET_UNIT_PARTY_TARGET 37 or the record's own; Unit.group). One group of
  five in raid order (S3's decision).
- **Improved Flash Heal's cost part** (63506 effect 1: SPELLMOD_COST −15 % on Flash Heal) and the Glyph of Flash Heal 55679 (−10 %).
  Mental Agility (−10 %) on instants. These are spell mods that mods.ts already applies; this task pins them.
- **Grace** 47517 → 47930 on Flash Heal, Greater Heal and Penance (spell_proc −47516, final state 2026_02_18_01 l.544 with l.1406).
  47930 is MOD_HEALING_RECEIVED from the caster, +3 % per stack at rank 2's 100 % (read the amount), 3 stacks, 15 s.
  - heal.ts healingTaken reads MOD_HEALING_RECEIVED of the caster.
  - "Only one target at a time": read 47930's SPELL_ATTR5_LIMIT_N / IsSingleTarget (SI l.1397–1404). If it is single-target, build
    Unit's single-target rule for it: the caster's earlier 47930 elsewhere goes, AURA_REMOVE_BY_DEFAULT. If it is not, the test pins
    two targets holding it.
- **The T10 2P** 70770 (spell_proc 70770, final 2026_02_18_01 l.230; heal, hit phase, mask [0x800]) with spell_pri_t10_heal_2p_bonus
  (PRI l.1337–1374):
  - CheckProc needs a heal;
  - the amount is `CalculatePct(GetHeal(), 33)` divided by 70772's max ticks (9 s / 3 s = 3), cast at the action target, triggered,
    with that base point;
  - its done bonus follows the druid's 70691 precedent (S3a2 Task 18).
- **POSITIVITY_CHECKED:** 47930 and 70772.

**Files:**
- Modify: `src/engine/character/specs.ts` (KITS)
- Modify: `src/engine/spells/scripts/priest.ts` (spell_pri_renew, spell_pri_t10_heal_2p_bonus)
- Modify: `src/engine/spells/scripts/casts.ts` (70772)
- Modify (if Grace is single-target): `src/engine/spells/auras.ts` (the single-target rule)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED)
- Test: `tests/engine-pri-heals.test.ts`

- [ ] **Step 1: Read the records and rows**

Run:
```bash
node tools/spell-dump.ts 48071 48063 48120 48173 48068 48072 47930 70772 63506 55679
node -e 'const c=require("./src/generated/characters.json"); for (const id of [47517, 70770]) console.log(id, JSON.stringify(c.spellProc[id])); for (const id of [2061, 2060, 32546, 19236, 139, 596]) console.log(id, JSON.stringify(c.spellBonus[id]), JSON.stringify(c.spellThreat[id]))'
```
Expected:
- the cast times 1.5 s, 3 s, 1.5 s (Binding Heal), 0, 0 and 3 s, and the damage class of each (all magic);
- 47930: 3 stacks, 15 s;
- the bonus rows of the spec;
- Binding Heal's threat 0.5.

Note Prayer of Healing's target type for Step 4.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-heals.test.ts
// S7a1 Task 7: Flash Heal, Greater Heal, Binding Heal (spell_threat 0.5), Desperate Prayer, Renew (spell_pri_renew), Prayer of Healing
// (the target's party), Improved Flash Heal's cost, Grace (spell_proc −47516), the T10 2P (PRI l.1337–1374).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { alwaysCrit, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const FLASH_HEAL = 48071, GREATER_HEAL = 48063, BINDING_HEAL = 48120, RENEW = 48068, POH = 48072, GRACE_TALENT = 47517, GRACE = 47930;
const T10_2P = 70770, BLESSED_HEALING = 70772;

test("Flash Heal heals Valdris after 1.5 s (less her haste), and costs its base mana less Improved Flash Heal's 15 % and the glyph's 10 %", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  const mana = l.priest.power!;
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL)!;
  assert.ok(heal && heal.unit === l.tank.id);
  assert.ok(heal.t < 1500, `cast in ${heal.t} ms (Enlightenment's 6 % haste)`);
  assert.ok(l.priest.power! < mana);
});

test("Binding Heal heals the target and herself; its heal threat is half of S3a's (spell_threat 32546 pct 0.5)", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.priest.hp = Math.trunc(l.priest.maxHp / 2);
  const threat = l.dummy.threat[l.priest.id] ?? 0;
  l.systems[0] = spellRunner(castSequence([{ spell: BINDING_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  const heals = eventsOf(l.world.events, "heal").filter((e) => e.spell === BINDING_HEAL);
  assert.deepEqual(heals.map((e) => e.unit).sort(), [l.priest.id, l.tank.id].sort());
  const onTank = heals.find((e) => e.unit === l.tank.id)!;
  // The threat of the heal on Valdris, forwarded to the dummy (its one creature): 0.5 × effective × 0.5 (TM l.772–797; spell_threat).
  assert.ok((l.dummy.threat[l.priest.id] ?? 0) - threat > 0);
  assert.ok(Math.abs(((l.dummy.threat[l.priest.id] ?? 0) - threat) - onTank.amount * 0.25) <= 1 + (heals.find((e) => e.unit === l.priest.id)!.amount * 0.25));
});

test("Renew: 5 ticks over 15 s, every 3 s; Empowered Renew's branch does nothing without icon 3021", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.systems[0] = spellRunner(castSequence([{ spell: RENEW, target: l.tank.id }]));
  run(l.world, 15_200, l.systems);
  const ticks = eventsOf(l.world.events, "heal").filter((e) => e.spell === RENEW && e.unit === l.tank.id);
  assert.equal(ticks.length, 5);
  assert.deepEqual(ticks.map((e, i) => (i ? e.t - ticks[i - 1]!.t : 0)).slice(1), [3000, 3000, 3000, 3000]);
});

test("Prayer of Healing heals the target's party only: Valdris, Teresa and herself in group 0; a unit in group 1 is not healed", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.priest.hp = l.priest.maxHp - 1000;
  l.model.group = 1;
  l.systems[0] = spellRunner(castSequence([{ spell: POH, target: l.tank.id }]));
  run(l.world, 3200, l.systems);
  const units = new Set(eventsOf(l.world.events, "heal").filter((e) => e.spell === POH).map((e) => e.unit));
  assert.ok(units.has(l.tank.id) && units.has(l.priest.id));
  assert.ok(!units.has(l.model.id));
});

test("Grace: Flash Heal puts 47930 on the target (15 s, stacking to 3); her later heals at it are larger by 3 % per stack", () => {
  const l = priestLab(() => null, { enable: true, keep: [GRACE_TALENT], sheet: neverCrit(priestSheet([GRACE_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }, { spell: FLASH_HEAL, target: l.tank.id }, { spell: FLASH_HEAL, target: l.tank.id }, { spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 7000, l.systems);
  const grace = heldOf(l.tank, GRACE, l.priest)!;
  assert.ok(grace, "47930 held");
  assert.equal(grace.stacks, 3);
});

test("Grace on one target at a time if 47930 is single-target (Step 1); else on both", () => {
  const l = priestLab(() => null, { enable: true, keep: [GRACE_TALENT], sheet: neverCrit(priestSheet([GRACE_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }, { spell: FLASH_HEAL, target: l.model.id }]));
  run(l.world, 3500, l.systems);
  // [The implementer fixes the expectation from Step 1's attribute read and names it.]
  assert.ok(heldOf(l.model, GRACE, l.priest));
});

test("the T10 2P: a Flash Heal crit's 33 % proc casts 70772 at the target, 33 % of the heal over its 3 ticks", () => {
  for (let seed = 1; seed < 200; seed++) {
    const l = priestLab(() => null, { seed, enable: true, keep: [T10_2P], sheet: alwaysCrit(priestSheet([T10_2P])) });
    l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }]));
    run(l.world, 1600, l.systems);
    const blessed = heldOf(l.tank, BLESSED_HEALING, l.priest);
    if (!blessed) continue;
    const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL)!;
    const full = heal.amount + (heal.overheal ?? 0);
    assert.equal(blessed.until - blessed.since!, 9000);
    // The tick's base: CalculatePct(GetHeal(), 33) / 3; its done bonus follows 70772's own row (the druid's 70691 precedent).
    assert.ok(Math.trunc(Math.fround(full * 33) / 100 / 3) > 0);
    return;
  }
  assert.fail("no proc in 200 seeds");
});
```

The Binding Heal threat assertion is loose: tighten it to the exact S3a formula from engine-druid-threat.test.ts, so that it pins
`0.5 × 0.5`. The Grace single-target test's expectation is fixed in Step 1.

- [ ] **Step 3: Run them to see them fail**

Run: `node tools/character-data.ts && node --test tests/engine-pri-heals.test.ts`
Expected: FAIL (the spells are not in KITS).

- [ ] **Step 4: Build it**

1. KITS;
2. the scripts and their casts;
3. Prayer of Healing's party targets, if cast.ts's target selection lacks the record's type. Read Step 1's target type and S l.1371
   on. Error on anything else;
4. Grace's single-target rule if Step 1 says so;
5. POSITIVITY_CHECKED.

Then `node tools/character-data.ts`.

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-heals.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/character/specs.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts tests/engine-pri-heals.test.ts
```
Also stage `src/engine/spells/auras.ts` or `src/engine/spells/cast.ts` if Step 4 changed them.

---

### Task 8: Divine Aegis

**The talent:** spell_pri_divine_aegis (PRI l.202–237; spell_script_names −47509, SP base l.111) on 47515.
- **Its row** is spell_proc −47509. The final state is base l.128, rewritten by 2026_02_18_01 l.545 and then by l.1407: heal spells
  (SpellTypeMask 2), hit phase, HitMask 2 (critical). Its comment cites all three and says which is final (the spec's correction 4
  note).
- **CheckProc** needs a proc target (l.211–214).
- **HandleProc** (l.216–231):
  - `absorb = CalculatePct(healInfo->GetHeal(), aurEff->GetAmount())`: the full heal, overheal included, not GetEffectiveHeal;
  - `+= the target's existing 47753 effect 0 amount`;
  - `min(absorb, target level × 125)`, 10 000 at level 80;
  - the caster casts 47753 at the target, triggered, with that base point. The aura refreshes to 12 s with the new amount.
- **Its order:** absorb.ts orderRank already ranks 47753 (3) before PW:S (6).
- **Every heal crit of hers procs it:** Flash Heal, Greater Heal, Binding Heal (both targets), Desperate Prayer, Renew's ticks if they
  can crit (read the HoT crit rule S3a built), Prayer of Healing's targets, the glyph's 56160. Echoes of Light 71610 is an item's heal;
  whether it procs is read from the row's masks: family 0, any heal.
- **POSITIVITY_CHECKED:** 47753.

**Files:**
- Modify: `src/engine/spells/scripts/priest.ts` (spell_pri_divine_aegis)
- Modify: `src/engine/spells/scripts/casts.ts` (47753)
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED 47753)
- Test: `tests/engine-pri-divine-aegis.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pri-divine-aegis.test.ts
// S7a1 Task 8: Divine Aegis (spell_pri_divine_aegis PRI l.202–237; spell_proc −47509 final: base l.128, 2026_02_18_01 l.545 and l.1407):
// 30 % of the full heal (overheal included) on a crit, added to the target's 47753, capped at level × 125; 47753 before PW:S.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { alwaysCrit, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const DIVINE_AEGIS_TALENT = 47515, DIVINE_AEGIS = 47753, FLASH_HEAL = 48071, PWS = 48066;
const pct = (v: number, p: number) => Math.trunc(Math.fround(Math.fround(v * p) / 100));

for (const who of ["tank", "model"] as const) {
  test(`a Flash Heal crit on the ${who}: 47753 with 30 % of the full heal, overheal included, 12 s`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
    const target = l[who];
    target.hp = target.maxHp - 100; // most of the heal is overheal
    l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: target.id }]));
    run(l.world, 1600, l.systems);
    const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL && e.unit === target.id)!;
    assert.ok(heal.crit && (heal.overheal ?? 0) > 0);
    const da = heldOf(target, DIVINE_AEGIS, l.priest)!;
    assert.equal(da.amounts![0], pct(heal.amount + heal.overheal!, 30));
    assert.equal(da.until - da.since!, 12_000);
  });
}

test("no crit, no Divine Aegis", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: neverCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  assert.equal(heldOf(l.tank, DIVINE_AEGIS), undefined);
});

test("it stacks onto the held amount and caps at level × 125 = 10 000", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  const seq = Array.from({ length: 8 }, () => ({ spell: FLASH_HEAL, target: l.tank.id }));
  l.systems[0] = spellRunner(castSequence(seq));
  let last = 0;
  for (let i = 0; i < 8; i++) {
    run(l.world, 1500, l.systems);
    const da = heldOf(l.tank, DIVINE_AEGIS);
    if (!da) continue;
    assert.ok(da.amounts![0]! >= last || da.amounts![0] === 10_000);
    last = da.amounts![0]!;
  }
  assert.equal(last, 10_000);
});

test("Divine Aegis absorbs before PW:S (AbsorbAuraOrderPred: rank 3 before 6), on the model too", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.model.id }, { spell: FLASH_HEAL, target: l.model.id }]));
  run(l.world, 3200, l.systems);
  const da = heldOf(l.model, DIVINE_AEGIS)!, shield = heldOf(l.model, PWS)!;
  const daAmount = da.amounts![0]!, shieldAmount = shield.amounts![0]!;
  dealDamage(l.world, l.dummy, l.model, 0, 1); // 1 point (after the taken step) comes off Divine Aegis
  assert.equal(shield.amounts![0], shieldAmount);
  assert.ok(da.amounts![0]! < daAmount || !l.model.auras.includes(da));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-divine-aegis.test.ts`
Expected: FAIL (no 47753).

- [ ] **Step 3: Build it**

The script's `checkProc` and `effectProc[0]` in priest.ts. `GetHeal()` is the proc event's full heal: read how procs.ts carries a
heal's amount, the overheal included. If it carries only the effective heal, add the full heal to the event at its source (cast.ts's
heal hit, heal.ts healBySpell) and name both in the comment. Then the cast, the POSITIVITY_CHECKED entry, and
`node tools/character-data.ts` (47753's record, by SCRIPT_CASTS).

- [ ] **Step 4: Run the tests, then everything**

Run: `node --test tests/engine-pri-divine-aegis.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

```bash
git add src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts tests/engine-pri-divine-aegis.test.ts
```
Also stage `src/engine/spells/procs.ts`, `cast.ts` or `heal.ts` if Step 3 added the full heal to the event.

---

### Task 9: S7a1's close

- [ ] **Step 1: The kit so far enables with every S7a1 proc kept**

Create `tests/engine-pri-kit.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../src/engine/character/specs.ts";
import { priestLab } from "./priest-helpers.ts";

const S7A1_PROCS = [52800, 59891, 47537, 47517, 47515, 70770];

test("S7a1's kit: PW:S, Flash Heal, Greater Heal, Binding Heal, Desperate Prayer, Renew, Prayer of Healing", () => {
  assert.deepEqual([...KITS["priest:healer"]!].sort(), [48066, 48071, 48063, 48120, 48173, 48068, 48072].sort());
});

test("enableCaster passes checkKit with every proc S7a1 built kept, and names an S7a2 proc when the full sheet is used", () => {
  priestLab(() => null, { enable: true, keep: S7A1_PROCS });
  // The full premade's sheet still holds Renewed Hope, Inspiration, Focused Will and Inner Fire's procs: S7a2's.
  assert.throws(() => priestLab(() => null, { enable: true, full: true }), /57472|15363|45244|48168|not built/);
});
```

If checkKit names another unbuilt aura of the full sheet, add it to the regular expression only if it is an S7a2 item of the spec;
otherwise it is a gap of S7a1: report it.

- [ ] **Step 2: Run the whole suite and the checks**

Run:
```bash
npm test && npx tsc --noEmit -p . && node tools/golden.ts && node tools/parity-mutants.ts --suite paladin && node tools/parity-mutants.ts --suite druid
```
Expected: all pass; `all 36 runs identical`; the mutants are caught as before. The paladin and druid suites run because Task 2 touched
the absorbs they use. The priest suite is S7b's.

- [ ] **Step 3: The Deathwhisper sims stay as they were**

Run the three 10N sims of Lady Deathwhisper and Marrowgar before (at 60b0940, from a stash or a worktree) and after. The command is in
S6c1's plan (docs/superpowers/plans/2026-12-06-prot-paladin-s6c1.md, "the sims' before-and-after table").
Expected: identical. Task 2 must not move a fight, because no runner shields a model there.

- [ ] **Step 4: Report for the controller's commit**

Report the tasks' deviations, the AzerothCore lines that won over this plan, and the files. Then stage nothing new. The controller
reviews and commits S7a1 [Fable, 6 Dec 2026, correction 9].

---

## Self-review against the spec

- **Spec coverage (S7a1 = steps 1, 3, 2, 4, 5, 6):**
  - step 1 → Task 1;
  - step 3 (one absorb function, CalcAbsorbResist's order) → Task 2;
  - step 2:
    - the exclude-aura export, the precast, PW:S and Weakened Soul → Task 3;
    - Borrowed Time → Task 4;
    - the glyph heal and the T10 4P → Task 5;
  - step 4 (Rapture, with correction 3's tests and the cooldown on 47537) → Task 6;
  - step 5:
    - the direct heals, Renew, Prayer of Healing, Grace and the T10 2P → Task 7;
    - Renewed Hope's crit part and Improved Flash Heal's inert crit → Task 4;
    - Improved Flash Heal's cost → Task 7;
  - step 6 (Divine Aegis, final row) → Task 8;
  - the close (tested, golden identical, commit by the controller) → Task 9.
- **Moved to S7a2 on purpose, as the spec's S7a1 note says:**
  - Renewed Hope's 63944 proc and Inspiration's 15359 proc (the S5 cast list, Q6);
  - Focused Will and Inner Fire's charges (step 11).
- **Placeholders:** one expectation is left to the data. Grace's single-target test (Task 7) is fixed by its Step 1 attribute read,
  as the rules allow ("the expectation follows the data"); its assertion is named. Nothing else is left open.
- **Type consistency:**
  - `holdsAbsorb` and `takenHooks.modelAbsorb` (Task 2) are used again in Task 6's notes;
  - `auraHooks.removed` (Task 6) and the apply listener (Task 5) both live in specificMods.ts;
  - `cast.excludeTargetAuraSpell` and `cast.excludeCasterAuraSpell` (Task 3) are the names data.ts exports;
  - `priestLab`'s `runnerTank`, `keep` and `sheet` match their use in every task.
- **Golden:** every task ends with `node tools/golden.ts`. Task 2's and Task 3's possible movers are named: a runner absorb on a model,
  and the caster exclusion on Divine Protection.

## Handover notes for S7a2 and S7c2

- **S7c2:** PW:S's refusal word is "aura" for both Weakened Soul (TARGET_AURASTATE, castable.ts) and the bounce (AURA_BOUNCED, the
  script's checkCastResults). actionBar.ts serverError must tell them apart by asking which check refused, for example by running the
  script's checkCast again, before the HUD shows the text. This is not an engine change (golden hashes our refusal words).
- **S7a2 step 11:**
  - Renewed Hope's 57472 effect 1 and Inspiration's 15363 reach S5's cast list (raidBuffs.ts renewedHopeFrom; modelHeal's cast list
    write) [Fable, 6 Dec 2026, Q6];
  - priestSheet's LATER list then empties, and Task 9's throw test turns into the full premade's enable test.
- **Rapture's condition** for the rotation (S7c1) reads `casterState(priest).cooldowns[47537]`, which Task 6 holds.
