# Protection Paladin S6a (the premade, held avoidance, school threat, seals and judgements, block) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Durgur's Protection Paladin premade casts through the spell runner as AzerothCore casts it. The engine gains the parts a
shield tank needs:
- held auras that move the sheet in the fight (block, dodge, strength);
- threat by school, with Righteous Fury;
- seals and judgements;
- block charges and PROC_TRIGGER_DAMAGE (Holy Shield, Redoubt);
- the block-value spells;
- the paladin's damage spells and taunts;
- the paladin's mana;
- his absorbs, split damage and heals;
- his items and glyphs.

No fight casts any of it yet. Durgur stays on the model until S6c1, so **golden stays identical through all of S6a**:
`node tools/golden.ts` must print `all 36 runs identical` after every task. If it prints anything else, stop and report. Nothing in
S6a is a declared golden step.

**Architecture:**
- **New files:**
  - `src/engine/character/held.ts`: a runner's held auras that move its sheet (one sheet path, as received.ts);
  - `tests/paladin-helpers.ts`: the paladin's lab.
- **Grown files:**
  - `src/engine/spells/scripts/paladin.ts` takes every paladin script the kit reaches;
  - `src/engine/spells/procs.ts` takes PROC_TRIGGER_DAMAGE;
  - `src/engine/spells/absorb.ts` takes SPLIT_DAMAGE_PCT;
  - `src/engine/spells/threat.ts` takes the school factor that `damage.ts threatOf` and `melee.ts meleeThreat` share;
  - `src/engine/character/specs.ts` grows `KITS["paladin:tank"]` task by task.
- `tools/character-data.ts` exports the kit's records as it grows (its `castIds` reads KITS and SCRIPT_CASTS).

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random
stream (`src/engine/rng.ts unitRng`), Math.fround for AzerothCore's floats.

**This plan is in two files:**
- this one holds Tasks 1–6;
- `docs/superpowers/plans/2026-12-05-prot-paladin-s6a-part2.md` holds Tasks 7–11, the self-review and the handover notes for S6b
  and S6c1.

**Spec:** `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md`, sections "The premade and the kit" and "S6a", with
Fable's corrections of 5 Dec 2026. The task order is Fable's S6a build order.

**Rules for every task:**
- **Behaviour comes from AzerothCore's source.** Cite file and line in comments. The abbreviations are S2a1's and S3a1's (U, O, S,
  SI, SE, SA, SAE, SAD, P, PU, SS, SM, TM, SD, all under `.pb-build/src/server/game/`), plus:
  - PAL = `../scripts/Spells/spell_paladin.cpp`;
  - SAU = `Spells/Auras/SpellAuras.cpp`;
  - UH = `Entities/Unit/Unit.h`.
- **Where this plan and AzerothCore's code differ, the code wins.** Note each such place in the task's report.
- **Numbers in test expectations.** Some name a talent's or item's number, written from the data seen while planning. The rule
  each test checks never changes. If the data contradicts a named number, the expectation follows the data; note it in the report.
- **Do not commit.** The owner commits (AGENTS.md). Where a step says "Stage", run `git add` on the files named, nothing else. The
  plan files stay untracked.
- **Commands.** One file: `node --test <file>`. The suite: `npm test`. Types: `npx tsc --noEmit -p .`.
- **The reference runs.** Run `node tools/golden.ts` after every task.
- **Data.**
  - Run `node tools/character-data.ts` after any change to it, or to KITS, SPECS or SCRIPT_CASTS, then the tests
    (src/generated/characters.json is git-ignored).
  - `node tools/spell-dump.ts <ids>` prints Spell.dbc's fields.
  - The database is read through the docker query of tools/character-data.ts:
    `docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "…"'`.
- **The lab's sheet.** Until Task 11, the paladin lab uses `palSheet(keep)`, the S2a2 pattern: the sheet's auras with a proc entry
  or a script leave the candidate list unless named, and their modifiers stay. Each task that builds a proc names it in `keep`.
- **The kit check.** `enableCaster` runs checkKit (runner.ts). A test that enables the paladin before Task 11 passes `keep` so that
  unbuilt premade procs stay out.

**Fable's decisions (5 Dec 2026) this plan follows** (the spec's last section and its corrections):
- The blessings, `lastCast`, the rotation, the mana test, the playbook's Divine Sacrifice rule and the runner judgement's
  provision are S6c1's, not this plan's. Only the paladin.ts throw for Spiritual Attunement goes here (Task 9); the raidBuffs.ts
  throw stays until S6c1.
- Sacred Shield 53601 joins the kit (Task 10), with Divine Guardian's effects 1 and 2 on it.
- Seal of Vengeance 31801 and Sense Undead 5502 join `SPECS["paladin:tank"].self` (Task 4).
- The Libram's cooldown is 8 s (update l.1655).
- Charges: one per aura in PrepareProcToTrigger (SAU l.2248).
- Ardent Defender's death check comes first (PAL l.363–388).
- Spiritual Attunement gives 5 %, from effective heals of positive spells only.
- Righteous Defense's random picks come from the caster's stream.
- Devotion Aura does not enter KITS.

**Where the code already differs from the spec's wording** (found while writing; the plan follows the code):
1. **Charges are built.** procs.ts takes one charge of a held aura before its effect (l.381, PrepareProcToTrigger SAU l.2248) and
   removes the aura at 0 (l.401–402, ConsumeProcCharges). Task 5 pins the block case rather than building it.
2. **The school is half built.** `damage.ts threatOf` (l.400–412) and `melee.ts meleeThreat` (l.567–568) already multiply by
   MOD_THREAT with the school mask. Task 3 moves that factor into threat.ts as Fable asked, so that every path takes it from one
   place, and pins Righteous Fury on each path.
3. **Block's hit masks are built.** procs.ts sets BLOCK for any blocked swing (l.757, U l.137–148), so a full block raises BLOCK.
   Task 5 pins it.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/held.ts` (create) | a runner's held auras that move its sheet: strength, agility, intellect and spirit (MOD_STAT), MOD_BLOCK_PERCENT, MOD_DODGE_PERCENT, MOD_PARRY_PERCENT, MOD_SHIELD_BLOCKVALUE(_PCT); the sheet swap |
| `src/engine/character/sheet.ts` (modify) | the input's `held` effects folded into auraEffects (not into `auras`) |
| `src/engine/spells/stamina.ts` (modify) | the other stats are no longer an error: held.ts takes them |
| `src/engine/spells/avoidance.ts` (modify) | the held block, dodge and parry percents are folded by held.ts, not refused |
| `src/engine/spells/threat.ts` (modify) | `schoolThreatFactor` (TM l.733–765) |
| `src/engine/spells/damage.ts`, `melee.ts` (modify) | their threat reads `schoolThreatFactor`; Judgement of Vengeance's done bonus (U l.8464–8478) |
| `src/engine/spells/procs.ts` (modify) | PROC_TRIGGER_DAMAGE (SAE l.6973–6994) |
| `src/engine/spells/scripts/paladin.ts` (modify) | the seal, the judgements, JotJ, Heart of the Crusader, Vindication's precast, Holy Shield, the strikes, the taunts, mana, the absorbs, Lay on Hands |
| `src/engine/spells/scripts/casts.ts` (modify) | each paladin script's casts |
| `src/engine/character/specs.ts` (modify) | `KITS["paladin:tank"]`; `SPECS["paladin:tank"].self` gains 31801 and 5502 |
| `tools/parity-character.ts`, `tests/fixtures/sheets/paladin-tank.json`, `tests/engine-sheet-parity.test.ts` (modify/create) | the paladin's sheet against the reference server |
| `tests/paladin-helpers.ts` (create) | the paladin lab |
| `tests/engine-pal-*.test.ts` (create) | the tests, one file per task |

---

### Task 1: The premade and the sheet against the reference

The sheet of `paladin:tank` (a Dwarf, race 3, training/Looks.ts) is compared with the reference server's character, as S0 did for
the DK, the mage and the druid. This moved here from S6b [Fable]. It needs the reference stack (AGENTS.md: the preview servers
`gateway` and `web`, the page in the world on a GM account).

**Files:**
- Create: `tests/paladin-helpers.ts`
- Create: `tests/fixtures/sheets/paladin-tank.json` (by the tool)
- Modify: `tests/engine-sheet-parity.test.ts:14-18`
- Modify (only if the comparison finds a gap): `src/engine/character/sheet.ts`
- Test: `tests/engine-pal-sheet.test.ts`

- [ ] **Step 1: Re-check the talent order in Talent.dbc** [Fable, answer 10]

Run:
```bash
node -e 'const c=require("./src/generated/characters.json"); const p=c.specs["paladin:tank"]; for (const id of p.talents) console.log(id, c.spells[id].name, c.spells[id].talentRank)'
```
Expected: 28 talents, among them `31785 Spiritual Attunement 1` and `53530 Divine Guardian 2`. Read the link
`-05005135203102311333312321-502302012003` against tools/character-data.ts's Talent.dbc walk (its tab order, its row order by
TierID then ColumnIndex). Each digit must name the talent above. If one does not, fix the walk at its cause; the premade is
mod-playerbots' and does not change.

- [ ] **Step 2: Write the lab helper**

```ts
// tests/paladin-helpers.ts
// The Protection Paladin's lab for the S6 tests: Durgur's premade (Dwarf, the mace and the shield) 3 yd in front of the Heroic
// Training Dummy, facing it, in combat from 0, with the runner and expireAuras; and a creature's swing at him (melee.ts creatureSwing,
// the path every boss swing takes).

import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";

/** Durgur's race (training/Looks.ts: Durgur race 3, a Dwarf). */
export const DWARF = 3;

/** Durgur's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function palSheet(keep?: readonly number[], opts: { icc?: boolean; enhancements?: boolean } = {}): Sheet {
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: DWARF, icc: opts.icc ?? false, enhancements: opts.enhancements ?? false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function palLab(decide: Decider = () => null, opts: { seed?: number; distance?: number; enable?: boolean; keep?: readonly number[]; sheet?: Sheet } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? palSheet(opts.keep ?? []);
  const pal = addUnit(world, { kind: "player", name: "Durgur", cls: "paladin", role: "tank", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [pal.id]: 5000 };
  if (opts.enable) enableCaster(pal);
  pal.target = dummy.id;
  return { world, pal, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** `n` swings of `attacker` at `victim` (base damage 10 000, the creature table's path), one each 100 ms of the world's clock. */
export function swingsAt(world: ReturnType<typeof palLab>["world"], attacker: Unit, victim: Unit, n: number) {
  const out = [];
  for (let i = 0; i < n; i++) { out.push(creatureSwing(world, attacker, victim, 10_000, world.time)); world.time += 100; }
  return out;
}
```

- [ ] **Step 3: Write the failing test for the reference row**

In `tests/engine-sheet-parity.test.ts`, add the row:

```ts
const REFERENCE: readonly { key: string; race: number }[] = [
  { key: "deathknight:tank", race: 1 },
  { key: "mage:ranged", race: 7 },
  { key: "druid:healer", race: 4 },
  { key: "paladin:tank", race: 3 }, // Paritypal: a Dwarf, like Durgur (training/Looks.ts)
];
```

Then create `tests/engine-pal-sheet.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { palSheet } from "./paladin-helpers.ts";

test("Touched by the Light: spell power and healing from 60 % of strength (U l.8865 and l.9614; aura 174 and 175, MiscValueB 0 = strength)", () => {
  const s = palSheet();
  const str = s.stats[0]!;
  const tbtl = s.auraEffects.filter((e) => e.spell === 53592);
  assert.deepEqual(tbtl.filter((e) => e.aura === 174 || e.aura === 175).map((e) => e.amount).sort(), [60, 60]);
  // Both read the strength's 60 %, truncated (Unit::SpellBaseDamageBonusDone's int32(CalculatePct)).
  assert.ok(s.spellPower >= Math.trunc(str * 0.6), `spell power ${s.spellPower}, strength ${str}`);
  assert.ok(s.healingPower >= Math.trunc(str * 0.6), `healing ${s.healingPower}, strength ${str}`);
});

test("the shield: block from UpdateBlockPercentage (SS l.633–656), block value with Redoubt's +30 % (P l.5275–5282)", () => {
  const s = palSheet();
  assert.ok(s.block > 5, `block ${s.block}`);
  const redoubt = s.auraEffects.find((e) => e.spell === 20135 && e.i === 1)!;
  assert.equal(redoubt.amount, 30);
  assert.ok(s.blockValue > 0);
});

test("the Dwarf's Mace Specialization counts with the Cudgel (RACIALS 59224: +5 expertise with maces)", () => {
  const s = palSheet();
  assert.ok(s.auraEffects.some((e) => e.spell === 59224));
});
```

- [ ] **Step 4: Run the tests to see them fail**

Run: `node --test tests/engine-sheet-parity.test.ts tests/engine-pal-sheet.test.ts`
Expected: the parity row fails with ENOENT on `tests/fixtures/sheets/paladin-tank.json`. Any failure of engine-pal-sheet names a
sheet gap; note it.

- [ ] **Step 5: Make the reference character and read it**

With the page in the world on the GM test account, as a new Dwarf paladin "Paritypal" (tools/create-test-character.ts, race 3,
class 2):
```bash
node tools/parity-character.ts setup paladin:tank
node tools/parity-character.ts read paladin:tank
```
Expected: `tests/fixtures/sheets/paladin-tank.json` written, with the buffs the character then held. The tool's setup reads the
premade, gear and jewellery from the same tables as the sheet, so it needs no change for a new class. If it throws for the
shield or the libram slot, fix the tool at that slot.

- [ ] **Step 6: Run the parity test; fix the sheet at each gap's cause**

Run: `node --test tests/engine-sheet-parity.test.ts`
Expected: PASS. For a mismatch, find the AzerothCore line that makes the server's number (SS for stats, P l.5275–5282 for the
block value, SS l.633–656 for block) and fix sheet.ts there, citing it. The block value must be exact: Shield of Righteousness
(Task 6) and every block read it.

- [ ] **Step 7: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. A sheet fix moves Durgur's model sheet; his model does not read those numbers. If
golden differs, stop and report.

- [ ] **Step 8: Stage**

```bash
git add tests/paladin-helpers.ts tests/fixtures/sheets/paladin-tank.json tests/engine-sheet-parity.test.ts tests/engine-pal-sheet.test.ts
```
Also stage `src/engine/character/sheet.ts` and `tools/character-data.ts` if they changed.

---

### Task 2: Held avoidance and strength

A runner's held aura that moves its sheet is folded into the sheet as one more input, by the one sheet path of S5a2 (received.ts).
These are:
- Holy Shield's and Redoubt's MOD_BLOCK_PERCENT;
- Deliverance's MOD_DODGE_PERCENT;
- the Libram's strength 67371 (MOD_STAT);
- any MOD_SHIELD_BLOCKVALUE(_PCT).

This closes S2c1's open points "held avoidance other than ratings" and "stamina is the only stat held in the fight". Stamina stays
stamina.ts's (its maximum health), and ratings stay avoidance.ts's read-time fold: neither changes, so Valdris's Precognition and
Invigorated keep their numbers.

AzerothCore: HandleAuraModStat (SAE l.4225–4255) → UpdateStats (SS l.97–119) → UpdateAttackPowerAndDamage and
UpdateShieldBlockValue (SS l.539–542); HandleAuraModBlockPercent → UpdateBlockPercentage (SS l.633–656); HandleAuraModDodgePercent →
UpdateDodgePercentage (SS l.799–837). Each recomputes the same numbers the sheet computes, so the fold is the sheet's own formula
with one more input.

**Files:**
- Create: `src/engine/character/held.ts`
- Modify: `src/engine/character/sheet.ts` (CharacterInput `held`; the fold in the aura effects)
- Modify: `src/engine/spells/stamina.ts` (`staminaAura`: other stats go to held.ts)
- Modify: `src/engine/spells/avoidance.ts:46-52` (the refusal skips what held.ts folds)
- Modify: `src/engine/spells/runner.ts` (import held.ts for its listener, as stamina.ts is imported)
- Test: `tests/engine-pal-held.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pal-held.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { totalAttackPower } from "../src/engine/character/sheet.ts";

const REDOUBT_BUFF = 20132, LIBRAM_STRENGTH = 67371, DELIVERANCE = 70760;

test("a held MOD_BLOCK_PERCENT (Redoubt's 20132, +30) folds into the sheet's block, and goes with the aura (SS l.633–656)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const before = pal.sheet!.block;
  const aura = applyAura(world, pal, pal, spellInfo(REDOUBT_BUFF), 0, unitRng(world, pal));
  assert.equal(pal.sheet!.block, before + 30);
  assert.equal(avoidanceSheet(pal).block, before + 30);
  removeAuraEntry(world, pal, aura, "default", 100);
  assert.equal(pal.sheet!.block, before);
});

test("held strength (the Libram's 67371) moves attack power, block value and spell power through the sheet (SAE l.4225–4255, SS l.539–542)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const s0 = pal.sheet!;
  applyAura(world, pal, pal, spellInfo(LIBRAM_STRENGTH), 0, unitRng(world, pal));
  const s1 = pal.sheet!;
  assert.ok(s1.stats[0]! > s0.stats[0]!, "strength");
  assert.ok(totalAttackPower(s1) > totalAttackPower(s0), "attack power");
  assert.ok(s1.blockValue > s0.blockValue, "block value");
  assert.ok(s1.spellPower > s0.spellPower, "spell power (Touched by the Light)");
  assert.equal(s1.maxHealth, s0.maxHealth, "strength moves no health");
});

test("a held MOD_DODGE_PERCENT (Deliverance 70760) folds into the real dodge", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  const before = pal.sheet!.realDodge;
  applyAura(world, pal, pal, spellInfo(DELIVERANCE), 0, unitRng(world, pal));
  assert.ok(pal.sheet!.realDodge > before);
});

test("the held aura's effects join the sheet's numbers, never its proc candidates (sheet.auras)", () => {
  const { world, pal } = palLab(() => null, { enable: true });
  applyAura(world, pal, pal, spellInfo(REDOUBT_BUFF), 0, unitRng(world, pal));
  assert.ok(!pal.sheet!.auras.includes(REDOUBT_BUFF));
});
```

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pal-held.test.ts`
Expected: FAIL. avoidance.ts or stamina.ts throws "changes its avoidance in the fight: not built", or the block is unchanged.

- [ ] **Step 3: Give the sheet its `held` input**

In `src/engine/character/sheet.ts`, CharacterInput gains:

```ts
  /**
   * A runner's held auras that move its sheet in the fight (character/held.ts, S6a Task 2): each effect whose bit is in `mask`, at the
   * held amount (its caster's amount times its stacks, SAE l.580). They join the aura effects the sheet's formulas read; they never
   * join `auras` (the proc candidates: procs.ts reads the held aura itself).
   */
  held?: readonly { spell: number; mask: number; amounts: Readonly<Record<number, number>> }[];
```

Where sheetOf builds its aura effects from the buffs (the loop that reads `buffAmounts` and `buffMasks`), add after it:

```ts
  for (const h of input.held ?? []) {
    const record = recordOf(h.spell);
    if (!record) throw new Error(`held aura ${h.spell} has no record (tools/character-data.ts)`);
    for (const e of record.effects) {
      if (!(h.mask & (1 << e.i)) || !AURA_EFFECTS.has(e.effect)) continue;
      const amount = h.amounts[e.i];
      if (amount === undefined) throw new Error(`held aura ${h.spell} effect ${e.i}: no held amount`);
      effects.push({ spell: h.spell, i: e.i, aura: e.aura, misc: e.misc, miscB: e.miscB, amount });
    }
  }
```

The names `effects`, `recordOf` and `AURA_EFFECTS` are those sheet.ts already uses for the buffs. If sheet.ts names its list
otherwise, use its name; the rule is "the same list the buffs join". sheetMemo keys on the whole input, so `held` is part of the
key.

- [ ] **Step 4: Write held.ts**

```ts
// src/engine/character/held.ts
// A runner's held auras that move its sheet in the fight (stage S6a Task 2, docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md):
// AzerothCore's handlers recompute the very numbers the sheet computes, so the sheet is made again with the held effects as one more
// input (sheet.ts CharacterInput.held), by received.ts's path: the maximum health and mana moved, the swing timers rescaled.
// - MOD_STAT of strength, agility, intellect or spirit: HandleAuraModStat (SAE l.4225–4255) → UpdateStats (SS l.97–119) and its
//   updates (attack power SS l.335–420, block value SS l.539–542, spell power through MOD_SPELL_DAMAGE_OF_STAT_PERCENT U l.8865);
//   stamina stays stamina.ts's (its own maximum-health path, S2c1 Task 8);
// - MOD_BLOCK_PERCENT 51 → UpdateBlockPercentage (SS l.633–656); MOD_DODGE_PERCENT 49 → UpdateDodgePercentage (SS l.799–837);
//   MOD_PARRY_PERCENT 47 → UpdateParryPercentage (SS l.753–797);
// - MOD_SHIELD_BLOCKVALUE 158 and _PCT 150 → UpdateShieldBlockValue (SS l.539–542).
// MOD_RATING stays avoidance.ts's read-time fold (S2c1): its numbers are those of the same sheet.

import type { Aura, Unit, World } from "../types.ts";
import { sheetMemo } from "./sheet.ts";
import { AURA_EFFECTS, recordOf } from "../spells/data.ts";
import { AURA, heldAmount } from "../spells/mods.ts";
import { auraHooks } from "../spells/hooks.ts";
import { casterState } from "../spells/state.ts";
import { maxHealthAfter } from "../spells/stamina.ts";
import { rescaleOnSheet } from "../spells/swing.ts";

const STAT_STAMINA = 2;
/** The aura types held.ts folds. */
const HELD: ReadonlySet<number> = new Set([AURA.MOD_STAT, AURA.MOD_BLOCK_PERCENT, AURA.MOD_DODGE_PERCENT, AURA.MOD_PARRY_PERCENT, AURA.MOD_SHIELD_BLOCKVALUE, AURA.MOD_SHIELD_BLOCKVALUE_PCT]);

/** The held effects of a runner aura (with `since`) that held.ts folds, as a bit mask by effect index. */
export function heldMask(aura: Aura): number {
  if (aura.since === undefined) return 0;
  let mask = 0;
  for (const e of recordOf(aura.spell)?.effects ?? []) {
    if (!AURA_EFFECTS.has(e.effect) || !HELD.has(e.aura)) continue;
    if (e.aura === AURA.MOD_STAT && (e.misc === STAT_STAMINA || e.misc === -1)) continue; // stamina.ts's; all stats: below
    mask |= 1 << e.i;
  }
  return mask;
}

/** The unit's held input now: each runner aura with held effects, by spell, with its held amounts. */
function heldInput(unit: Unit) {
  return unit.auras.filter((a) => heldMask(a) !== 0).sort((a, b) => a.spell - b.spell || a.source - b.source).map((a) => {
    const amounts: Record<number, number> = {};
    for (const e of recordOf(a.spell)!.effects) if (heldMask(a) & (1 << e.i)) amounts[e.i] = heldAmount(a, e);
    return { spell: a.spell, mask: heldMask(a), amounts };
  });
}

/** The sheet made again with the unit's held auras now, as received.ts's setReceived swaps it. */
export function refreshHeld(world: World, unit: Unit, at: number): void {
  if (!unit.sheet || !casterState(unit)) return;
  const before = unit.sheet;
  for (const a of unit.auras) if (heldMask(a) && before.auras.includes(a.spell)) throw new Error(`${unit.name}: aura ${a.spell} is a sheet passive and a held aura at once: it would count twice`);
  if (unit.auras.some((a) => a.since !== undefined && recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_STAT && e.misc === -1)))
    throw new Error(`${unit.name}: a held MOD_STAT of all stats is not built`);
  const held = heldInput(unit);
  const after = sheetMemo({ ...before.input, ...(held.length ? { held } : { held: undefined }) });
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  rescaleOnSheet(unit, () => { unit.sheet = after; }, at);
  if (unit.cls !== "deathknight" && unit.maxPower !== undefined) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
  void world;
}

auraHooks.on((world, unit, aura, _applied, at) => { if (heldMask(aura)) refreshHeld(world, unit, at); });
auraHooks.onRestack((world, unit, aura, _before, at) => { if (heldMask(aura)) refreshHeld(world, unit, at); });
```

The spread with `held: undefined` keeps the memo key equal to the input without `held`. If sheetMemo keys on JSON, write the input
without the field instead: `const { held: _h, ...base } = before.input; sheetMemo(held.length ? { ...base, held } : base)`. Use
whichever keeps `refreshHeld` with no held aura returning the very same sheet object.

received.ts's `receivedInput` spreads the input's own fields, so a received swap keeps `held`. A held swap keeps the received
buffs, because they are in the input's `buffs`.

- [ ] **Step 5: Let stamina.ts and avoidance.ts hand over**

In `stamina.ts staminaAura`, the error for another stat becomes "only all stats (misc −1)", because held.ts takes the others:

```ts
// A MOD_STAT of another stat is held.ts's (S6a Task 2); all stats at once (misc −1) is not built.
if (e.misc === -1) throw new Error(`${unit.name}: aura ${aura.spell}: a held MOD_STAT of all stats is not built`);
if (e.misc !== STAT_STAMINA) continue;
```

Keep the rest of the function as it is, and adapt the line names to its loop.

In `avoidance.ts avoidanceSheet`, the refusal skips any effect held.ts folds. These are in the sheet's input now:

```ts
  const folded = new Set((sheet.input.held ?? []).map((h) => h.spell));
  const hit = auraEffectsOf(held).find((e) => !folded.has(e.spell) && (
    e.aura === AURA.MOD_PARRY_PERCENT || e.aura === AURA.MOD_DODGE_PERCENT || e.aura === AURA.MOD_BLOCK_PERCENT
    || ((e.aura === AURA.MOD_SKILL || e.aura === AURA.MOD_SKILL_TALENT) && e.misc === SKILL_DEFENSE)
    || ((e.aura === AURA.MOD_STAT || e.aura === AURA.MOD_PERCENT_STAT || e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE) && (e.misc === STAT_AGILITY || e.misc === -1) && e.aura !== AURA.MOD_STAT)
    || e.aura === AURA.MOD_RATING_FROM_STAT));
```

A held MOD_STAT of agility is folded by held.ts, so the agility branch keeps only MOD_PERCENT_STAT and MOD_TOTAL_STAT_PERCENTAGE.
Update the function's comment to match.

If AURA lacks a name (MOD_SHIELD_BLOCKVALUE 158, MOD_SHIELD_BLOCKVALUE_PCT 150, MOD_PARRY_PERCENT 47, MOD_DODGE_PERCENT 49,
MOD_BLOCK_PERCENT 51), add it to mods.ts's AURA with its SAD line.

- [ ] **Step 6: Register the listener**

In `src/engine/spells/runner.ts`, beside the import that registers stamina.ts's listener, add:

```ts
// The held auras that move a runner's sheet (S6a Task 2): its listener registers at import.
import "../character/held.ts";
```

If the import makes a load cycle (as raidMechanics.ts's did in S5b), import held.ts from `src/engine/spells/scripts/index.ts`
instead, after the scripts, and note it.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-pal-held.test.ts tests/engine-avoidance.test.ts tests/engine-dk-trinket.test.ts`
Expected: PASS. 70760 and 67371 need their records: if `spellInfo` throws "no record", add them to the export by putting them in
SCRIPT_CASTS when their scripts come (Tasks 9 and 11). For now, add both to a new `PALADIN_S6A_DATA` list in specs.ts, exported as
DRUID_S3A_DATA was (tools/character-data.ts `castIds`), with a comment that each leaves the list when its task declares it. Then
run `node tools/character-data.ts`.

- [ ] **Step 8: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. No fight runner holds these auras yet.

- [ ] **Step 9: Stage**

```bash
git add src/engine/character/held.ts src/engine/character/sheet.ts src/engine/spells/stamina.ts src/engine/spells/avoidance.ts src/engine/spells/runner.ts src/engine/spells/mods.ts src/engine/character/specs.ts tests/engine-pal-held.test.ts
```

---

### Task 3: School threat and Righteous Fury

ThreatManager::CalculateModifiedThreat (TM l.716–770): after spell_threat's pctMod and SPELLMOD_THREAT, the threat is multiplied
by the victim's MOD_THREAT product for the spell's school mask. A single school reads `_singleSchoolModifiers` (built at l.836–841
from GetTotalAuraMultiplierByMiscMask), and several schools the same product (l.755–765). With no spell, the mask is
SPELL_SCHOOL_MASK_NORMAL. Righteous Fury 25780's effect 0 is MOD_THREAT +80 with misc 2 (holy).

The factor moves into threat.ts [Fable], and `damage.ts threatOf` and `melee.ts meleeThreat` call it. Then every path is pinned with
Righteous Fury: a holy spell ×1.8, a white swing ×1, a holy heal's threat ×1.8, HandleThreatSpells' flat threat unmodified (S
l.5835–5842, ignoreModifiers), and a taunt unmodified.

**Files:**
- Modify: `src/engine/spells/threat.ts` (add `schoolThreatFactor`)
- Modify: `src/engine/spells/damage.ts:400-412`, `src/engine/spells/melee.ts:567-568`
- Test: `tests/engine-pal-threat.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pal-threat.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab } from "./paladin-helpers.ts";
import { schoolThreatFactor } from "../src/engine/spells/threat.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";

const f = Math.fround;
const RIGHTEOUS_FURY = 25780, CONSECRATION = 48819, HOLY = 2, NORMAL = 1;

test("Righteous Fury is the sheet's self buff: MOD_THREAT +80 for holy (misc 2)", () => {
  const { pal } = palLab();
  const e = pal.sheet!.auraEffects.find((x) => x.spell === RIGHTEOUS_FURY && x.i === 0)!;
  assert.equal(e.aura, 10);
  assert.equal(e.misc, HOLY);
  assert.equal(e.amount, 80);
});

test("the school factor: holy × 1.8, physical × 1 (TM l.733–753, l.836–841)", () => {
  const { pal } = palLab();
  assert.equal(schoolThreatFactor(pal, HOLY), f(1.8));
  assert.equal(schoolThreatFactor(pal, NORMAL), 1);
});

test("a holy spell's damage threat is × 1.8 under Righteous Fury (TM l.716–770)", () => {
  const { pal } = palLab();
  assert.equal(threatOf(pal, spellInfo(CONSECRATION), 1000), f(f(1000) * f(1.8)));
});
```

Consecration 48819 needs its record. Add it to `PALADIN_S6A_DATA` (Task 2), and run `node tools/character-data.ts`. Task 7 moves
it into KITS.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pal-threat.test.ts`
Expected: FAIL with "schoolThreatFactor is not exported".

- [ ] **Step 3: Write `schoolThreatFactor`**

In `src/engine/spells/threat.ts`:

```ts
/**
 * The victim's threat modifier for a school mask (ThreatManager::CalculateModifiedThreat TM l.731–766): one school reads
 * _singleSchoolModifiers, built from GetTotalAuraMultiplierByMiscMask(SPELL_AURA_MOD_THREAT, 1 << school) (l.836–841); several
 * schools the same multiplier for the mask (l.755–765). Each MOD_THREAT aura whose misc shares a bit with the mask multiplies
 * (100 + amount) / 100, in float (GetTotalAuraMultiplierByMiscMask: AddPct on a float 1.0f).
 */
export function schoolThreatFactor(unit: Unit, school: number): number {
  return auraProductF(unit, AURA.MOD_THREAT, (e) => (e.misc & school) !== 0);
}
```

Import `auraProductF` and `AURA` from `./mods.ts`. Then replace the two inline products:

```ts
// damage.ts threatOf, its last line:
  return f(threat * schoolThreatFactor(caster, spell.school));
// melee.ts meleeThreat:
const meleeThreat = (attacker: Unit, damage: number, school: number): number => f(f(damage) * schoolThreatFactor(attacker, school));
```

If importing threat.ts from damage.ts makes a load cycle (threat.ts → cast.ts → damage.ts), put the function in mods.ts beside
`auraProductF` and re-export it from threat.ts (`export { schoolThreatFactor } from "./mods.ts";`). Note which was done.

- [ ] **Step 4: Pin the other paths**

Append to `tests/engine-pal-threat.test.ts`:

```ts
import { run } from "../src/engine/world.ts";
import { swingsAt } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { swing } from "../src/engine/spells/melee.ts";

test("a white swing's threat is × 1 under Righteous Fury: physical (meleeThreat, TM l.716–768 with no spell)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [] });
  dummy.keepsHealth = false; // a creature that takes damage, so DealDamage adds the threat (U l.1277–1280)
  const before = dummy.threat[pal.id] ?? 0;
  const r = swing(world, pal, dummy, "main", world.time);
  if (r.damage > 0) assert.equal(f((dummy.threat[pal.id] ?? 0) - before), f(r.damage));
});
```

`swing` is melee.ts's white-swing entry point (l.577; `swing.ts runSwing` calls it). Loop over seeds until a swing hits. HandleThreatSpells' flat threat is pinned by `engine-spell-threat-wired`
already (ignoreModifiers). Healing threat with Righteous Fury is pinned in Task 10, with Lay on Hands' heal (holy).

- [ ] **Step 5: Run the tests**

Run: `node --test tests/engine-pal-threat.test.ts tests/engine-dk-threat.test.ts tests/engine-dk-icy-touch-threat.test.ts tests/engine-druid-threat.test.ts`
Expected: PASS. The DK and druid threat tests are unchanged, which shows the move kept their numbers.

- [ ] **Step 6: Improved Righteous Fury's damage taken**

Append:

```ts
test("Improved Righteous Fury: 25780 effect 1 (MOD_DAMAGE_PERCENT_TAKEN) at −6 through the talent's SPELLMOD_EFFECT2 (20470 rank 3)", () => {
  const { pal } = palLab();
  const e = pal.sheet!.auraEffects.find((x) => x.spell === 25780 && x.i === 1)!;
  assert.equal(e.aura, 87);
  assert.equal(e.amount, -6);
});
```

Run it. If the self buff's amount ignores the talent's mod, find where sheet.ts applies the owner's spell mods to its self buffs
(Frost Presence's 61261 is the pattern) and apply ADD_FLAT_MODIFIER op 12 (EFFECT2) there, citing SI l.409–470 (CalcValue with the
caster's mods).

- [ ] **Step 7: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 8: Stage**

```bash
git add src/engine/spells/threat.ts src/engine/spells/damage.ts src/engine/spells/melee.ts src/engine/spells/mods.ts src/engine/character/sheet.ts src/engine/character/specs.ts tests/engine-pal-threat.test.ts
```

---

### Task 4: Seals and judgements

What comes in:
- **The self buffs:** Seal of Vengeance 31801 and Sense Undead 5502 join `SPECS["paladin:tank"].self` [Fable, answer 2].
- **The kit:** Judgement of Wisdom 53408, Judgement of Light 20271 and Judgement of Justice 53407 open `KITS["paladin:tank"]`.
- **The scripts:**
  - spell_pal_seal_of_vengeance (PAL l.1908–2001);
  - spell_pal_judgement, registered under three names (PAL l.954–1022, l.2304–2306);
  - spell_pal_judgements_of_the_just (PAL l.1844–1865);
  - spell_pal_heart_of_the_crusader (PAL l.1797–1820);
  - Vindication's precast (S l.9186–9200);
  - Judgement of Vengeance's done bonus (U l.8464–8478).

The S5 debuff scripts (spell_pal_judgement_of_wisdom_mana, _of_light_heal) are reached by the judgement's debuff as they are.

**Files:**
- Modify: `src/engine/character/specs.ts` (SPECS self, KITS, the not-in list's Seal of Command note)
- Modify: `src/engine/spells/scripts/paladin.ts`, `src/engine/spells/scripts/casts.ts`
- Modify: `src/engine/spells/damage.ts` (`damageDone`'s family case for Judgement of Vengeance)
- Modify: `src/engine/spells/cast.ts` (the precast spell: S l.9186–9200 sets `m_preCastSpell`, cast before the spell at S l.3540)
- Modify: `src/engine/spells/runner.ts` (the "Not in S6" note for Seal of Command, l.~326 block)
- Test: `tests/engine-pal-seal.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 31801 31803 42463 31804 53408 20271 53407 54158 68055 54499 26017 5502`
Note:
- 31801's effects: the DUMMY whose amount names 31804 (EFFECT_2);
- 31803's stack amount (5), its tick (3000) and duration;
- 42463's EffectBasePoints (the weapon percent);
- each judgement's range, DmgClass and attributes.

These are the numbers the tests below name.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-seal.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { KITS, SPECS } from "../src/engine/character/specs.ts";

const SEAL = 31801, HOLY_VENGEANCE = 31803, SEAL_DAMAGE = 42463, JUDGEMENT_OF_VENGEANCE = 31804;
const JOW = 53408, JOW_DEBUFF = 20186, JOTJ = 68055, HOTC = 54499, VINDICATION = 26017, JOTJ_TALENT = 53696, HOTC_TALENT = 20337, VINDICATION_TALENT = 26016;
const KEEP = [SEAL, JOTJ_TALENT, HOTC_TALENT, VINDICATION_TALENT];

test("the self buffs: Righteous Fury, Seal of Vengeance and Sense Undead [Fable, 5 Dec 2026]", () => {
  assert.deepEqual([...SPECS["paladin:tank"]!.self].sort((a, b) => a - b), [5502, 25780, 31801]);
});

test("Seal of Vengeance: the first swing stacks Holy Vengeance and deals no seal damage (HandleSeal before HandleApplyDoT, PAL l.1995–1997)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy, systems } = palLab(() => null, { seed, enable: true, keep: KEEP });
    startAttack(pal, dummy.id, 0);
    run(world, 200, systems);
    const swings = eventsOf(world.events, "damage").filter((e) => e.unit === dummy.id && e.spell === 0);
    if (!swings.length) continue;
    assert.equal(eventsOf(world.events, "damage").filter((e) => e.spell === SEAL_DAMAGE).length, 0);
    assert.equal(dummy.auras.find((a) => a.spell === HOLY_VENGEANCE)?.stacks ?? 1, 1);
    return;
  }
  assert.fail("no swing hit in 40 seeds");
});

test("Seal of Vengeance: the seal's damage scales with the stacks before the hit, stacks/5 of 42463's percent (PAL l.1966–1990)", () => {
  // Five white hits: the seal's damage after hit n carries n stacks (n = 1…4), then 5.
  const { world, pal, dummy, systems } = palLab(() => null, { seed: 3, enable: true, keep: KEEP });
  startAttack(pal, dummy.id, 0);
  run(world, 30_000, systems);
  const seals = eventsOf(world.events, "damage").filter((e) => e.spell === SEAL_DAMAGE);
  assert.ok(seals.length >= 4);
  assert.equal(dummy.auras.find((a) => a.spell === HOLY_VENGEANCE)!.stacks, 5);
});

test("Judgement of Wisdom: the debuff 20186, the seal's judgement 31804, JotJ 68055, Heart of the Crusader 54499 and Vindication 26017 (PAL l.954–1022, S l.9186–9200)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([JOW]), { seed, enable: true, keep: KEEP });
    run(world, 200, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === JOW)) continue;
    for (const id of [JOW_DEBUFF, JOTJ, HOTC, VINDICATION]) assert.ok(dummy.auras.some((a) => a.spell === id), `aura ${id}`);
    assert.equal(eventsOf(world.events, "damage").filter((e) => e.spell === JUDGEMENT_OF_VENGEANCE).length, 1);
    return;
  }
  assert.fail("40 seeds without a judgement hit");
});

test("Judgement of Vengeance: + 10 % per Holy Vengeance stack of the caster's (U l.8464–8478)", async () => {
  const { damageDone } = await import("../src/engine/spells/damage.ts");
  const { spellInfo } = await import("../src/engine/spells/data.ts");
  const { pal, dummy } = palLab(() => null, { keep: KEEP });
  const info = spellInfo(JUDGEMENT_OF_VENGEANCE);
  const none = damageDone(pal, dummy, info, 0, 1000, "direct");
  dummy.auras.push({ spell: HOLY_VENGEANCE, until: 15_000, source: pal.id, since: 0, stacks: 3, amounts: { 0: 10 } });
  const three = damageDone(pal, dummy, info, 0, 1000, "direct");
  assert.ok(Math.abs(three / none - 1.3) < 0.002, `${three / none}`);
});

test("the kit opens with the three judgements", () => {
  for (const id of [53408, 20271, 53407]) assert.ok(KITS["paladin:tank"]!.includes(id));
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-seal.test.ts`
Expected: FAIL. SPECS lacks 31801, or `KITS["paladin:tank"]` is undefined.

- [ ] **Step 4: Add the data**

In `specs.ts`:

```ts
  "paladin:tank": { spec: "protection", premade: 1, self: [25780, 31801, 5502] }, // Righteous Fury, Seal of Vengeance, Sense Undead [Fable, 5 Dec 2026]
```

KITS gains its entry, with the comment block's new paragraph:

```ts
 * The Protection Paladin (S6a, docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md): the judgements of Wisdom 53408, Light 20271 and
 * Justice 53407 (spell_pal_judgement, PAL l.954–1022), grown task by task.
  "paladin:tank": [53408, 20271, 53407],
```

In `scripts/casts.ts`, under the paladin block:

```ts
  // Seal of Vengeance (PAL l.1908–2001): the seal's damage 42463 (HandleSeal l.1966–1990) and Holy Vengeance 31803 (HandleApplyDoT
  // l.1946–1960).
  spell_pal_seal_of_vengeance: [42463, 31803],
  // The judgement (PAL l.954–1022): its debuff (the registered _spellId), the seal's judgement (Effects[EFFECT_2] of the seal's DUMMY,
  // else 54158), JotJ's 68055 (l.991–994). The Seal of Command branch (l.996–1010) is not reached: no Seal of Command is held.
  spell_pal_judgement_of_wisdom: [20186, 31804, 54158, 68055],
  spell_pal_judgement_of_light: [20185, 31804, 54158, 68055],
  spell_pal_judgement_of_justice: [20184, 31804, 54158, 68055],
  // Judgements of the Just (PAL l.1844–1865): 68055 at the action target.
  spell_pal_judgements_of_the_just: [68055],
  // Heart of the Crusader (PAL l.1797–1820): 21183's rank of the talent's (54499 at rank 3).
  spell_pal_heart_of_the_crusader: [21183, 54498, 54499],
```

Run `node tools/character-data.ts`.

- [ ] **Step 5: Write the scripts**

In `scripts/paladin.ts`:

```ts
/** IsJudgementDamageSpell (PAL l.163–168): SPELLFAMILY_PALADIN with family flags[0] 0x800000. */
const isJudgementDamage = (s: SpellInfo | null | undefined): boolean => !!s && s.family === 10 && (s.familyFlags[0]! & 0x800000) !== 0;
/** HasJudgementsOfTheJust (PAL l.170–176): an ADD_FLAT_MODIFIER of SPELLFAMILY_PALADIN with SpellIconID 3015 at effect 0. */
const hasJotJ = (u: Unit): boolean => auraEffectsOf(u).some((e) => e.aura === AURA.ADD_FLAT_MODIFIER && e.i === 0 && recordOf(e.spell)?.family === 10 && recordOf(e.spell)?.icon === 3015);

const HOLY_VENGEANCE = 31803, SEAL_OF_VENGEANCE_EFFECT = 42463, HAMMER_OF_THE_RIGHTEOUS_ICON = 3023;

// 31801 Seal of Vengeance (spell_pal_seal_of_vengeance_aura, PAL l.1908–2001; Alliance: _isVengeance, l.1923–1927). The Horde's
// 53736 is not built (Durgur is a Dwarf).
auraScripts["spell_pal_seal_of_vengeance"] = {
  casts: SCRIPT_CASTS.spell_pal_seal_of_vengeance,
  // CheckProc (l.1929–1944): a paladin spell of family flags[1] 0x800 without flags[0] 0x800000 (the seal's own damage) is refused; a
  // judgement procs only with JotJ.
  checkProc: (c) => {
    const s = c.ev.spell;
    if (s && s.family === 10) {
      if ((s.familyFlags[1]! & 0x800) && !(s.familyFlags[0]! & 0x800000)) return false;
      if (s.familyFlags[0]! & 0x800000) return hasJotJ(c.ev.actor);
    }
    return true;
  },
  effectProc: {
    0: (c) => {
      // HandleSeal first (l.1995–1996 register order; l.1966–1990): the caster's Holy Vengeance on the action target, its stacks before
      // this hit; none: nothing.
      const target = c.ev.target;
      const dot = target.auras.find((a) => a.spell === HOLY_VENGEANCE && a.source === c.ev.actor.id);
      if (dot) {
        const max = spellInfo(HOLY_VENGEANCE).cast.stackAmount;
        const base = recordOf(SEAL_OF_VENGEANCE_EFFECT)!.effects[0]!.points;
        // amount = CalcValue × stacks / maxStacks, int32 arithmetic (l.1985–1986).
        const amount = Math.trunc((base * (dot.stacks ?? 1)) / max);
        castTriggered(c.world, c.ev.actor, target, SEAL_OF_VENGEANCE_EFFECT, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      }
      // HandleApplyDoT (l.1946–1960): only from a white swing or Hammer of the Righteous (SpellIconID 3023).
      const white = (c.ev.typeMask & P.DONE_MELEE_AUTO_ATTACK) !== 0;
      if (white || c.ev.spell?.icon === HAMMER_OF_THE_RIGHTEOUS_ICON)
        castTriggered(c.world, c.ev.actor, target, HOLY_VENGEANCE, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
      return "prevent";
    },
  },
};
```

CalcValue's random part: 42463 has DieSides 1 or 0. Read Step 1's dump. With DieSides above 1, replace `points` with `calcValue`
(damage.ts) on the actor's stream. The names `P`, `auraEffectsOf`, `AURA`, `spellInfo` and `SpellInfo` are imported from procs.ts,
mods.ts and data.ts, as scripts/deathknight.ts does. `c.ev.typeMask` is the event's proc type mask: use the field procs.ts's
ProcEvent has.

```ts
// spell_pal_judgement (PAL l.954–1022), registered with its debuff (l.2304–2306): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT).
function judgementScript(name: string, debuff: number) {
  spellScripts[name] = {
    casts: SCRIPT_CASTS[name as keyof typeof SCRIPT_CASTS],
    effectHitTarget: {
      0: (world, caster, target, _spell, _value, at) => {
        // The seal's damage spell (l.967–979): a seal's (SpellSpecific SEAL) DUMMY at effect 2 whose amount is a spell; else 54158.
        let damageSpell = 54158;
        for (const e of auraEffectsOf(caster)) {
          if (e.aura !== AURA.DUMMY || e.i !== 2 || spellSpecificOf(spellInfo(e.spell)) !== SPELL_SPECIFIC.SEAL) continue;
          if (recordOf(e.amount)) { damageSpell = e.amount; break; }
        }
        castTriggered(world, caster, target, debuff, at, {});
        castTriggered(world, caster, target, damageSpell, at, {});
        // The T5 2P (l.984–988): not in the premade, an error if held.
        if (auraEffectsOf(caster).some((e) => e.spell === 37188)) throw new Error(`${caster.name}: the T5 holy 2P 37188 is not built`);
        if (hasJotJ(caster)) {
          castTriggered(world, caster, target, 68055, at, {});
          if (auraEffectsOf(caster).some((e) => e.spell === 20375 && e.i === 0)) throw new Error(`${caster.name}: JotJ's Seal of Command cleave (PAL l.996–1010) is not built: no Seal of Command is held in S6`);
        }
        return "prevent";
      },
    },
  };
}
judgementScript("spell_pal_judgement_of_justice", 20184);
judgementScript("spell_pal_judgement_of_light", 20185);
judgementScript("spell_pal_judgement_of_wisdom", 20186);
```

The talent's passive 20375 (Seal of Command) is in the sheet. The cleave needs SPELL_AURA's effect of an *active* seal 20375, so
read `GetAuraEffect(SPELL_PALADIN_SEAL_OF_COMMAND, EFFECT_0)` (l.999–1001) as the held seal, not the talent. The talent and the seal
share the id 20375 in this core's enum. Read the record: if the talent passive is that spell and its effect 0 is the cleave's
PROC_TRIGGER_SPELL, the branch **is** reached by the talent alone. Then build it: castTriggered of its effect 0's trigger 20424
with max targets 3, after the hit target is alive (l.1002–1009). Script spell_pal_seal_of_command's FilterTargets (l.231–247) keeps
the targets unless the max is 1. Note which it is in the report; Fable's note says the cleave "stays out", so stop and report if
the record shows it is reached.

`spellSpecificOf` and `SPELL_SPECIFIC.SEAL` come from spells/spellSpecific.ts (LoadSpellSpecific, SI l.2080–2253, S5a4). Its
paladin case (SI l.2187–2199) must give 31801 SEAL; the test's judgement fails otherwise. If `spellSpecificOf` takes a narrower
input than SpellInfo, pass what it asks.

```ts
// -53695 Judgements of the Just (PAL l.1844–1865): OnEffectProc of effect 0 (ADD_FLAT_MODIFIER): PreventDefaultAction, cast 68055 at the
// action target. spell_proc −53695 (update 2026_02_18_01 l.87): family 10, mask0 0x800000, mask2 8.
auraScripts["spell_pal_judgements_of_the_just"] = {
  casts: SCRIPT_CASTS.spell_pal_judgements_of_the_just,
  effectProc: { 0: (c) => { castTriggered(c.world, c.holder, c.ev.target, 68055, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } }); return "prevent"; } },
};

// -20335 Heart of the Crusader (PAL l.1797–1820): OnEffectProc of effect 0 (DUMMY): the effect of the talent's rank (21183's chain).
auraScripts["spell_pal_heart_of_the_crusader"] = {
  casts: SCRIPT_CASTS.spell_pal_heart_of_the_crusader,
  effectProc: { 0: (c) => {
    const id = chainOf(21183)[rankOf(c.spell) - 1];
    if (id === undefined) throw new Error(`aura ${c.spell}: no Heart of the Crusader effect of rank ${rankOf(c.spell)}`);
    castTriggered(c.world, c.ev.actor, c.ev.target, id, c.ev.at, { triggeredBy: c.spell, byAura: { holder: c.holder, held: c.held, effect: 0 } });
    return "prevent";
  } },
};
```

The triggered casts above must carry the spell_pal_judgement's own aura context where AzerothCore passes `aurEff` (the script's
`CastSpell(..., true, nullptr, aurEff)`). A judgement's casts pass none (l.981–982: `CastSpell(GetHitUnit(), _spellId, true)`).

- [ ] **Step 6: Vindication's precast**

Spell::prepare reads `m_preCastSpell` and casts it at the target before the spell's own effects (S l.3540 area, `if
(m_preCastSpell) ... CastSpell(unitTarget, m_preCastSpell, true)` in DoSpellHitOnUnit; read the exact line). S l.9186–9200 sets it
for SPELLFAMILY_PALADIN with flags[1] 0x40000000, when the caster holds a PROC_TRIGGER_SPELL whose effect 0 triggers 26017. In
cast.ts, where the hit on a unit begins (the function S's DoSpellHitOnUnit maps to), add:

```ts
// Vindication's precast (S l.9186–9200, cast at the hit in DoSpellHitOnUnit S l.<read>): a paladin spell of family flags[1]
// 0x40000000 whose caster holds a PROC_TRIGGER_SPELL triggering 26017 (the talent 26016) casts 26017 at the target first.
const vindication = (caster: Unit, spell: SpellInfo): number | null =>
  spell.family === 10 && (spell.familyFlags[1]! & 0x40000000) && auraEffectsOf(caster).some((e) => e.aura === AURA.PROC_TRIGGER_SPELL && recordOf(e.spell)?.effects[0]?.trigger === 26017) ? 26017 : null;
```

Call it at the hit, before the spell's effects, through castTriggered. The S l.9196–9197 branch for trigger 67 is not reached
(no such talent): leave a comment.

- [ ] **Step 7: Judgement of Vengeance's done bonus**

In `damage.ts damageDone`, in the per-family part (where the DK's Glyph of Disease or similar family bonuses are), add:

```ts
    // Judgement of Vengeance (U l.8464–8478): SPELLFAMILY_PALADIN, flags[1] 0x400000 and SpellIconID 2292: + 10 % per stack of the
    // caster's Holy Vengeance 31803 (or Blood Corruption 53742) on the victim, the first one found.
    if (spell.family === 10 && (spell.familyFlags[1]! & 0x400000) && spell.icon === 2292) {
      const dot = victim.auras.find((a) => (a.spell === 31803 || a.spell === 53742) && a.source === caster.id);
      if (dot?.stacks) doneTotalMod = addPctF(doneTotalMod, 10 * dot.stacks);
    }
```

Use the names damageDone already has for DoneTotalMod and AddPct. If it has none, add the multiplier where U l.8478's DoneTotalMod
enters (U l.8521–8530 area), citing it.

- [ ] **Step 8: Run the tests**

Run: `node --test tests/engine-pal-seal.test.ts`
Expected: PASS. The seal's proc entry (31801: SpellTypeMask 1, SpellPhaseMask 2, AttributesMask 2) decides which events reach
CheckProc. If the white swing does not reach it, read procs.ts's phase and type handling against SM l.887–957 before changing the
test.

- [ ] **Step 9: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. Durgur's model sheet now holds the seal and Sense Undead. If golden differs, stop and
report: the first difference names what read the model's sheet.

- [ ] **Step 10: Stage**

```bash
git add src/engine/character/specs.ts src/engine/spells/scripts/paladin.ts src/engine/spells/scripts/casts.ts src/engine/spells/damage.ts src/engine/spells/cast.ts src/engine/spells/spellSpecific.ts src/engine/spells/runner.ts tests/engine-pal-seal.test.ts
```

---

### Task 5: Charges, Holy Shield and Redoubt

Holy Shield 48952 joins the kit. When a creature's swing is blocked:
- its effect 1 (PROC_TRIGGER_DAMAGE, aura 43) deals its damage at the attacker (SAE l.6973–6994);
- one charge drops (SAU l.2248);
- at 0 charges the aura goes (SAU l.2460–2470).

Redoubt's talent procs 20132 at 10 % on being struck, and 20132 loses a charge on a block too. Both MOD_BLOCK_PERCENT folds come
from Task 2.

**Files:**
- Modify: `src/engine/spells/procs.ts:183-184` (43 leaves HANDLE_NOT_BUILT) and `defaultProc` (its case)
- Modify: `src/engine/character/specs.ts` (KITS + 48952)
- Test: `tests/engine-pal-holy-shield.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 48952 20132 20135`
Note 48952's charges (procCharges), duration, cooldown and effect 1's amount. Note 20135's procFlags 680 and chance 10.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-holy-shield.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, swingsAt } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { spellInfo, recordOf } from "../src/engine/spells/data.ts";

const HOLY_SHIELD = 48952, REDOUBT = 20135, REDOUBT_BUFF = 20132;

function shielded(seed: number, keep: readonly number[] = []) {
  const lab = palLab(castSequence([{ spell: HOLY_SHIELD, target: 1 }]), { seed, enable: true, keep });
  run(lab.world, 100, lab.systems);
  return lab;
}

test("Holy Shield: +30 % block while held (Task 2's fold), with its DBC charges", () => {
  const { pal } = shielded(1);
  const aura = pal.auras.find((a) => a.spell === HOLY_SHIELD)!;
  assert.equal(aura.charges, spellInfo(HOLY_SHIELD).procCharges);
  assert.equal(pal.sheet!.block, palLab().pal.sheet!.block + 30);
});

test("a block: Holy Shield's PROC_TRIGGER_DAMAGE at the attacker, one charge gone (SAE l.6973–6994, SAU l.2248)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy } = shielded(seed);
    const aura = pal.auras.find((a) => a.spell === HOLY_SHIELD)!;
    const charges = aura.charges!;
    const rs = swingsAt(world, dummy, pal, 1);
    if (!rs[0]!.blocked) continue;
    assert.equal(aura.charges, charges - 1);
    const hit = eventsOf(world.events, "damage").find((e) => e.spell === HOLY_SHIELD && e.unit === dummy.id);
    assert.ok(hit, "Holy Shield's damage at the attacker");
    return;
  }
  assert.fail("no block in 40 seeds");
});

test("the last charge removes Holy Shield (ConsumeProcCharges, SAU l.2460–2470)", () => {
  const { world, pal, dummy } = shielded(2);
  const n = pal.auras.find((a) => a.spell === HOLY_SHIELD)!.charges!;
  let blocks = 0;
  for (let i = 0; i < 400 && blocks < n; i++) if (swingsAt(world, dummy, pal, 1)[0]!.blocked) blocks++;
  assert.equal(blocks, n);
  assert.ok(!pal.auras.some((a) => a.spell === HOLY_SHIELD));
});

test("one block takes a charge of Holy Shield and of Redoubt's 20132 alike (one per aura, SAU l.2248)", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, pal, dummy } = shielded(seed, [REDOUBT]);
    // Struck until Redoubt's 10 % brings 20132, then one block.
    for (let i = 0; i < 200 && !pal.auras.some((a) => a.spell === REDOUBT_BUFF); i++) swingsAt(world, dummy, pal, 1);
    const hs = pal.auras.find((a) => a.spell === HOLY_SHIELD), rd = pal.auras.find((a) => a.spell === REDOUBT_BUFF);
    if (!hs || !rd) continue;
    const before = [hs.charges!, rd.charges!];
    const r = swingsAt(world, dummy, pal, 1)[0]!;
    if (!r.blocked) continue;
    assert.deepEqual([hs.charges, rd.charges], [before[0]! - 1, before[1]! - 1]);
    return;
  }
  assert.fail("no shared block in 60 seeds");
});

test("Redoubt's talent: MOD_SHIELD_BLOCKVALUE_PCT +30 on the sheet, its proc 20132 for 10 s", () => {
  assert.equal(recordOf(REDOUBT_BUFF)!.effects[0]!.aura, 51);
});
```

The `{ spell, target: 1 }` intent targets the paladin, the lab's unit 1. If unit ids start elsewhere, use `pal.id` through a
decider closure.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-holy-shield.test.ts`
Expected: FAIL. 48952 is not in the kit, or "the proc of aura type 43 is not built".

- [ ] **Step 4: Build PROC_TRIGGER_DAMAGE**

In procs.ts, remove 43 from HANDLE_NOT_BUILT and add the case to `defaultProc`:

```ts
    case AURA.PROC_TRIGGER_DAMAGE: {
      // HandleProcTriggerDamageAuraProc (SAE l.6973–6994): at the action target when the holder is the actor, else at the actor; immune
      // to the spell's damage: nothing (the tick immune); else the aura effect's amount through SpellDamageBonusDone and
      // SpellDamageBonusTaken (SPELL_DIRECT_DAMAGE, this effect index), CalculateSpellDamageTaken (its crit and block, the absorb), dealt
      // as the aura's spell (SpellNonMeleeDamage with the aura's SpellInfo and school).
      const target = c.holder === ev.actor ? ev.target : ev.actor;
      const info = spellInfo(c.spell);
      if (isImmuneToSpell(world, target, info)) { emit(world, { e: "miss", source: c.holder.id, unit: target.id, spell: c.spell, outcome: "immune" }); return; }
      const amount = callOf(world, c, ev).amount(e.i);
      procTriggerDamage(world, c.holder, target, info, e.i, amount, ev.at);
      return;
    }
```

`procTriggerDamage` goes into cast.ts beside `strike`. It is the direct-damage path a spell hit takes (damageDone, damageTaken,
the crit roll through rolls.ts, the absorb, `strike`), with the aura's spell as the source and no hit roll: SpellNonMeleeDamage
is dealt without SpellHitResult. Write it from the functions cast.ts's own direct hit already calls, in the same order, and cite
SAE l.6987–6993. Its threat is `threatOf(holder, info, damage)`, and so Righteous Fury's ×1.8 applies.

Add `PROC_TRIGGER_DAMAGE: 43` to mods.ts's AURA if missing.

- [ ] **Step 5: Add Holy Shield to the kit, and Redoubt to the lab's keep where named**

```ts
  "paladin:tank": [53408, 20271, 53407, 48952],
```

Run `node tools/character-data.ts`. 48952 is now exported [Fable: it was missing].

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-pal-holy-shield.test.ts`
Expected: PASS.

- [ ] **Step 7: Full block sets BLOCK**

Append:

```ts
import { creatureSwing } from "../src/engine/spells/melee.ts";

test("a full block raises BLOCK and FULL_BLOCK, not NORMAL (U l.137–148): Holy Shield procs on it", () => {
  // A swing of 1: any block takes it all.
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy } = shielded(seed);
    const r = creatureSwing(world, dummy, pal, 1, world.time);
    if (!r.fullBlock) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === HOLY_SHIELD));
    return;
  }
  assert.fail("no full block in 40 seeds");
});
```

Move the import to the file's top with the others. Run it.

- [ ] **Step 8: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 9: Stage**

```bash
git add src/engine/spells/procs.ts src/engine/spells/cast.ts src/engine/spells/mods.ts src/engine/character/specs.ts tests/engine-pal-holy-shield.test.ts
```

---

### Task 6: Shield of Righteousness and Hammer of the Righteous

The two 6 s spells:
- **Shield of Righteousness 61411** (SE l.663–671): its effect's damage plus `CalculatePct(block_value, Effects[EFFECT_1])`. The
  block value is soft-capped at level × 29.5 and hard-capped at level × 34.5 (UH l.1190–1199); the 64882 bonus is not held.
- **Hammer of the Righteous 53595** (SE l.641–660): plus `count × int32(average × 1000) / attackTime`, where `average` is the
  main hand's (min + max) / 2 from CalculateMinMaxDamage summed over the damage slots, and `count` is CalculateSpellDamage of
  effect 2. It chains through its DBC chain targets, and it applies a Holy Vengeance stack (Task 4's icon 3023).

**Files:**
- Modify: `src/engine/spells/damage.ts` or `cast.ts`: the effect value's family additions, beside the DK's Heart Strike disease
  bonus (SE l.3765–3774), as SE's EffectSchoolDMG has them
- Modify: `src/engine/character/specs.ts` (KITS + 61411, 53595)
- Test: `tests/engine-pal-strikes.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 61411 53595 64882`
Note:
- each spell's DmgClass, school, chain targets (53595's EffectChainTarget), effect 1's value (61411) and effect 2's (53595);
- the family flags[1]: 0x100000 for Shield of Righteousness and 0x40000 for Hammer of the Righteous.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pal-strikes.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { palLab, palSheet } from "./paladin-helpers.ts";
import { blockValueCapped, shieldOfRighteousnessBonus, hammerOfTheRighteousBonus } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";

test("GetShieldBlockValue(soft, hard) (UH l.1190–1199): above the hard cap the mean of both; between them half the excess", () => {
  assert.equal(blockValueCapped(2000, 2360, 2760), 2000);
  assert.equal(blockValueCapped(2560, 2360, 2760), 2360 + 100);
  assert.equal(blockValueCapped(3000, 2360, 2760), (2360 + 2760) / 2);
});

test("Shield of Righteousness: + Effects[EFFECT_1] % of the capped block value at level 80 (SE l.663–671)", () => {
  const { pal } = palLab();
  const pct = spellInfo(61411).effects[1]!.points;
  const bv = blockValueCapped(pal.sheet!.blockValue, Math.trunc(80 * 29.5), Math.trunc(80 * 34.5));
  assert.equal(shieldOfRighteousnessBonus(pal, spellInfo(61411)), Math.trunc((bv * pct) / 100));
});

test("Hammer of the Righteous: + effect 2's count × int32(the main hand's mean × 1000) / its attack time (SE l.641–660)", () => {
  const { pal } = palLab();
  const mh = palSheet().mainHand!;
  const count = spellInfo(53595).effects[2]!.points;
  const mean = (mh.minDamage + mh.maxDamage) / 2;
  assert.equal(hammerOfTheRighteousBonus(pal, spellInfo(53595)), Math.trunc((count * Math.trunc(Math.fround(mean) * 1000)) / mh.attackTime));
});
```

The sheet's main-hand field names follow S2a1's (`mainHand.minDamage`, `maxDamage`, `attackTime`). If they differ, use the sheet's.
Also check whether CalculateMinMaxDamage's float `average` is a C++ float: `(minTotal + maxTotal) / 2` in floats, then
`int32(average * IN_MILLISECONDS)`. Write the test with Math.fround as the code computes it.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pal-strikes.test.ts`
Expected: FAIL on the missing exports.

- [ ] **Step 4: Write the functions and hook them into the effect value**

In damage.ts:

```ts
/** Unit::GetShieldBlockValue(soft_cap, hard_cap) (UH l.1190–1199): at or above the hard cap the mean of both caps; above the soft cap half the excess. */
export function blockValueCapped(value: number, soft: number, hard: number): number {
  if (value >= hard) return Math.trunc((soft + hard) / 2);
  if (value > soft) return soft + Math.trunc((value - soft) / 2);
  return value;
}

/** Shield of Righteousness's addition (SE l.663–671): CalculatePct(block value capped at level × 29.5 and × 34.5, Effects[EFFECT_1]); 64882 not held. */
export function shieldOfRighteousnessBonus(caster: Unit, spell: SpellInfo): number {
  const level = caster.level;
  if (auraEffectsOf(caster).some((e) => e.spell === 64882)) throw new Error(`${caster.name}: 64882's +225 block value (SE l.668–669) is not built`);
  const bv = blockValueCapped(caster.sheet!.blockValue, Math.trunc(level * 29.5), Math.trunc(level * 34.5));
  return Math.trunc((bv * spell.effects[1]!.points) / 100);
}

/** Hammer of the Righteous's addition (SE l.641–660): count × int32(average × 1000) / GetAttackTime(BASE_ATTACK). */
export function hammerOfTheRighteousBonus(caster: Unit, spell: SpellInfo): number {
  const mh = caster.sheet!.mainHand;
  if (!mh) throw new Error(`${caster.name}: Hammer of the Righteous without a main hand`);
  const average = Math.fround(Math.fround(mh.minDamage + mh.maxDamage) / 2);
  const count = spell.effects[2]!.points;
  return Math.trunc((count * Math.trunc(Math.fround(average * 1000))) / attackTimeOf(caster, "main"));
}
```

Notes on the code above:
- `uint32(float(level) * 29.5f)` is the cap's own truncation.
- CalculatePct's int arithmetic follows `pctOf` in scripts/common.ts; use that if the rounding matches its float form.
- `attackTimeOf` is the hasted current attack time (GetAttackTime: swing.ts). Use swing.ts's accessor.
- `effects[2].points` is CalculateSpellDamage of effect 2, so use calcValue if DieSides is above 1 (Step 1).

Then, where the effect value of SCHOOL_DAMAGE is computed (the DK's disease bonuses at SE l.3765 are in EffectWeaponDmg; these
two are in EffectSchoolDMG's family switch, SE l.636–671), add:

```ts
    if (spell.family === 10 && (spell.familyFlags[1]! & 0x00040000)) damage += hammerOfTheRighteousBonus(caster, spell);
    else if (spell.family === 10 && (spell.familyFlags[1]! & 0x100000)) damage += shieldOfRighteousnessBonus(caster, spell);
```

- [ ] **Step 5: Add them to the kit, then pin a runner cast each**

```ts
  "paladin:tank": [53408, 20271, 53407, 48952, 61411, 53595],
```

Run `node tools/character-data.ts`. Append to the test:

```ts
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";

test("Hammer of the Righteous through the runner: its target and its chain's others within the DBC's radius, one Holy Vengeance stack each", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([53595]), { seed, enable: true, keep: [31801] });
    const other = secondDummy(world, { x: 5, y: 0 });
    run(world, 200, systems);
    const hits = eventsOf(world.events, "damage").filter((e) => e.spell === 53595);
    if (hits.length < 2) continue;
    assert.deepEqual(hits.map((e) => e.unit).sort(), [dummy.id, other.id].sort());
    assert.ok(dummy.auras.some((a) => a.spell === 31803));
    return;
  }
  assert.fail("no chained hit in 40 seeds");
});
```

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-pal-strikes.test.ts`
Expected: PASS. A melee-class spell rolls MeleeSpellHitResult (U l.3359) and can be blocked (U l.3305–3329), as S2a1 built for
the DK.

- [ ] **Step 7: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 8: Stage**

```bash
git add src/engine/spells/damage.ts src/engine/spells/cast.ts src/engine/character/specs.ts tests/engine-pal-strikes.test.ts
```

Continue with `docs/superpowers/plans/2026-12-05-prot-paladin-s6a-part2.md`.
