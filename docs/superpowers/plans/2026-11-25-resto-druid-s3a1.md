# Restoration Druid S3a1 (heals, HoTs, mana, healing threat, raid targets, area auras) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The spell runner heals as AzerothCore heals, in generic parts that later healers reuse:
- one heal event: healing done (spell_bonus_data, healing power, the level penalty, the stacks), healing taken (MOD_HEALING_PCT,
  MOD_HOT_PCT, Nourish's ×1.2), the crit, the overheal;
- HoTs (PERIODIC_HEAL): the amount at apply, the per-tick MOD_HEALING_DONE_PERCENT, no haste on ticks, the refresh, stacking
  (Lifebloom and its bloom), Swiftmend's consumption;
- mana: costs with the base-mana share, the five-second rule, Spirit regeneration with Intensity and Living Spirit, Innervate
  (PERIODIC_ENERGIZE);
- healing threat over the healed target's enemies, with SpellLevel and Subtlety;
- casting at raid members (friendly targets, the friendly range);
- raid and party area auras (Tree of Life's 34123), raid subgroups.

**Golden stays identical through all of S3a.** Khaonan stays on the healer model until S3c1: no rotation for `druid:healer`
exists (casters.ts enableCasters needs one), and the human's healer slot is held off the runner until S3c2 (Task 1, HUMAN_SPECS).
`node tools/golden.ts` must print `all 36 runs identical` after every task. If it prints anything else, stop and report; nothing in
S3a is a declared golden step.

**Architecture:** heal.ts grows into the one heal path (done, taken, crit, the HoT tick, the heal log). New files in
`src/engine/spells/`:
- `friendly.ts`: friendly targets (IsValidAssistTarget for the raid, the friendly range, the raid and party checks);
- `areaAura.ts`: a unit-owned area aura's target map (UnitAura::FillTargetMap, 500 ms);
- `scripts/druid.ts`: the Druid's AzerothCore scripts (spell_druid.cpp).

auras.ts gains PERIODIC_HEAL and PERIODIC_ENERGIZE, cast.ts their ticks and the friendly target kinds, castable.ts the friendly
branch, procs.ts the HoT tick's proc event. `tools/character-data.ts` exports the druid kit (KITS["druid:healer"], grown task by
task), the friendly range, SpellShapeshiftForm's flags, the proc conditions, the module casts' dispel type.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random
stream (`src/engine/rng.ts unitRng`), Math.fround for AzerothCore's floats.

**This plan is in two files:** this one holds Tasks 1–9; `docs/superpowers/plans/2026-11-25-resto-druid-s3a2.md` holds Tasks 10–20
(the kit's remaining spells, the form rules, the procs, the items, the full premade), the self-review notes, Fable's decisions
(25 Nov 2026) and the handover notes for the S3c1 plan.

**Spec:** `docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md`, section "S3a: spells and engine", build step 1. S3 is split:
- **S3a1 (this one):** the heal event, HoTs, Lifebloom, Swiftmend, mana and Innervate, healing threat, raid targets, area auras.
- **S3a2:** Tree of Life's rules and Master Shapeshifter, Nourish and Healing Touch, Wild Growth, Tranquility, Nature's
  Swiftness, Barkskin, Remove Curse, the talents' procs, the premade's items, the full kit check.
- **S3b:** the reference captures and the deliberate errors. **S3c1:** Khaonan on the runner. **S3c2:** the human's druid.

**Rules for every task:** S2a1's header applies unchanged (its abbreviations, "the code wins", the test-number rule, "do not
commit", the commands, the reference runs after every task, the data rule), and S2a2's abbreviations. More:
- D = `../scripts/Spells/spell_druid.cpp`, O = `Entities/Object/Object.cpp`, GN = `Grids/Notifiers/GridNotifiers.h`,
  UH = `Entities/Unit/Unit.h`, CM = `Conditions/ConditionMgr.cpp`, SMH = `Spells/SpellMgr.h` (all from `.pb-build/src/server/game/`).
- **Do not commit.** Stage with `git add` on the files a step names, nothing else. The plan files stay untracked until the owner says.
- **Data reads.** `node tools/spell-dump.ts <ids>` prints Spell.dbc's fields; the database through the docker query of
  tools/character-data.ts (`docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "…"'`).
- **The lab's sheet.** Until Task 20 the druid lab uses `druidSheet(keep)`, the S2a2 pattern: the sheet's auras with a proc entry
  or a script leave the candidate list unless named, their modifiers stay. Each task that builds a proc names it in `keep`.

**Where the code differs from the spec** (found while writing; the plan follows the code):
1. **Mana regenerates at every update, not on the 2 s tick.** Player::RegenerateAll calls Regenerate(POWER_MANA) every update
   (P l.1803–1813); only health, rage and runic power wait for the 2000 ms counter (l.1835–1849). Regenerate adds the flat
   modifier × 0.001 × m_regenTimer (P l.1920–1928). runner.ts `regenerate` already does this; Task 7 tests it for the druid.
2. **A HoT's MOD_HEALING_DONE_PERCENT counts per tick, not at apply.** CalculatePeriodicData keeps
   SpellPctHealingModsDone(…, DOT, includeHealingDonePct false) (SAE l.584–592) for the amount at apply (SAE l.566–569), and the
   tick multiplies GetTotalAuraMultiplier(MOD_HEALING_DONE_PERCENT) (SAE l.6667–6668). Master Shapeshifter's +4 % (48422) thus acts
   on every tick of a HoT cast before it.
3. **Lifebloom's recast at 3 stacks recalculates its amounts and resets its tick timer.** ModStackAmount at the cap refreshes
   (RefreshTimers, SA l.1101–1107) and SetStackAmount(3) recalculates each effect's amount with the caster's bonuses now
   (SA l.1048–1078); CalculatePeriodic resets the timer of every periodic kind but PERIODIC_DAMAGE (SAE l.651–664). The spec's
   "only refreshes the duration" is the stack count only.
4. **Swiftmend takes another druid's HoT when its caster has none on the target.** AURA_STATE_SWIFTMEND is not a per-caster state
   (PER_CASTER_AURA_STATE_MASK holds Conflagrate and Deadly Poison only, SharedDefines.h l.1306–1307), and EffectHeal prefers the
   caster's own aura, else any (SE l.1583–1605). Swiftmend's heal takes no healing done or taken of its own: the else-if chain
   skips them (SE l.1577–1650); each tick's amount takes the aura caster's MOD_HEALING_DONE_PERCENT and the target's taken DOT step
   (SE l.1607–1612), then SPELLMOD_DAMAGE on the sum (l.1626–1628).
5. **Innervate's 225 %** is BasePoints 224 + 1 over GetTotalTicks 10 (D l.623–628, SAE l.7094–7108): 786 mana a second at base
   mana 3496. As the spec says; noted for the reading.
6. **Healing threat of a HoT tick goes with the modifiers, an energize tick's without** (ForwardThreatForAssistingMe's default,
   SAE l.6701–6705, against `true` at SAE l.6873).
7. **Vampiric Blood and the Tree aura do not stack.** SpellHealingBonusTaken takes the largest positive MOD_HEALING_PCT only
   (GetMaxPositiveAuraModifier, U l.9497–9499): on Valdris under Vampiric Blood (+35) the Tree aura's +6 adds nothing.
8. **The overheal is not on the stream's heal event in S3a.** Valdris casts Death Strike's heal through the runner in every golden
   run; an `overheal` field on the heal event changes the hashes. Task 2 keeps the overheal in the caster's heal log; putting it on
   the event is Fable's decision 1 (25 Nov 2026): the S3c1 plan does it (S3a2's handover notes).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/specs.ts` (modify) | `KITS["druid:healer"]` (grows task by task), `HUMAN_SPECS`, `ROTATION_SPELLS` untouched |
| `src/engine/scenario.ts` (modify) | the human's runner only for `HUMAN_SPECS`; `Unit.group` from the raid order (Task 9) |
| `tools/character-data.ts` (modify) | the friendly range, SpellShapeshiftForm's flags1, proc conditions, module casts' dispel |
| `src/engine/spells/data.ts` (modify) | `stances`/`stancesNot` on SpellRecord, `rangeFriendly`, `formFlagsOf`, `procConditionsOf`, `AURA_STATE` |
| `src/engine/spells/heal.ts` (modify) | healing done with spell_bonus_data and healing power, taken with the DOT step and Nourish, the heal log, the HoT tick |
| `src/engine/spells/friendly.ts` (create) | IsValidAssistTarget for the raid, IsInRaidWith, IsInPartyWith, the friendly range |
| `src/engine/spells/castable.ts`, `cast.ts` (modify) | the friendly branch of planCast and checkCast; TARGET_UNIT_TARGET_ALLY; Swiftmend's target aura state; the HoT and energize ticks |
| `src/engine/spells/auras.ts` (modify) | PERIODIC_HEAL and PERIODIC_ENERGIZE at apply; a stacking HoT; DoEffectCalcAmount on a periodic energize |
| `src/engine/spells/procs.ts` (modify) | the HoT tick's procs; positivity at an ally |
| `src/engine/spells/areaAura.ts` (create) | unit-owned area auras (APPLY_AREA_AURA_RAID 65, _PARTY 35) of a runner unit |
| `src/engine/spells/runner.ts`, `state.ts` (modify) | the area auras' 500 ms map; `heals` (the heal log) |
| `src/engine/spells/scripts/druid.ts` (create); `index.ts`, `casts.ts` (modify) | Lifebloom, Innervate, Rejuvenation's Moonglade check |
| `src/engine/combat.ts` (modify) | healTakenModifier reads a runner MOD_HEALING_PCT on a model unit |
| `src/engine/types.ts` (modify) | `Unit.group`; `Aura.area` (the owner of an area application) |
| `tests/druid-helpers.ts` (create) | the druid lab: Khaonan's premade, a hurt raid, a creature that threatens the tank |
| `tests/engine-druid-*.test.ts` (create, one per task) | the tests |

---

### Task 1: The data, the kit key and the druid lab

KITS["druid:healer"] starts empty here. Each later task adds its spells to KITS (and its scripts' casts to scripts/casts.ts),
runs `node tools/character-data.ts`, and so exports them, as S2a2 did; enableCaster's kit check passes after every task.

With a KITS key, scenario.ts would put a human in the healer slot on the runner (l.110), with no healer HUD until S3c2 and the
DK's bar (training/actionBar.ts ACTION_BAR). `HUMAN_SPECS` holds the specs whose human plays through the runner: the two that do
today. The druid joins in S3c2 (Fable's decision 3, 25 Nov 2026).

**Files:**
- Modify: `src/engine/character/specs.ts` (KITS, a new HUMAN_SPECS)
- Modify: `src/engine/scenario.ts:107-111`
- Modify: `tools/character-data.ts` (cast fields l.391–405, module casts l.664–671, after procConditioned l.787)
- Modify: `src/engine/spells/data.ts` (SpellRecord, CastData, D, new readers)
- Create: `tests/druid-helpers.ts`
- Test: `tests/engine-druid-data.test.ts`

- [ ] **Step 1: Read the open readings first**

Each answer goes into the code below; where it differs from this plan, the code wins, and the report says so.
1. `node tools/spell-dump.ts 48441 48443 48451 53251 50464 48378 18562 48447 48445 17116 29166 22812 2782 33778 64372`. Expected (read
   25 Nov 2026 with a scratch reader of Spell.dbc): Rejuvenation 48441 PERIODIC_HEAL bp 337 (+1), 3000 ms, 15 s in Spell.dbc, 18 % of
   base mana, TARGET_UNIT_TARGET_ALLY 21, Stances 0x2; Regrowth 48443 HEAL 2234–2494 + PERIODIC_HEAL 335 every 3 s for 21 s in
   Spell.dbc, 2000 ms cast, 29 %; Lifebloom 48451 PERIODIC_HEAL 53 every 1 s, DUMMY 776, 7 s in Spell.dbc, StackAmount 3, 28 %; Swiftmend 18562 HEAL bp 0, cooldown 15 s,
   16 %; Healing Touch 48378 HEAL 3750–4428, 3000 ms, 33 %; Innervate 29166 PERIODIC_ENERGIZE 225, 10 s, cooldown 180 s, range 30.
2. SpellRange.dbc's friendly maximum (field 4) for index 5 (40 yd) and 4 (30 yd): 40 and 30, the hostile maxima too.
3. SpellShapeshiftForm.dbc row 2 (Tree of Life), field 19 flags1: 2257 (0x8D1: SHAPESHIFT_FLAG_STANCE 0x1 set, CAN_ONLY_CAST 0x400
   not set, UnitDefines.h l.107, l.117).
4. `SELECT SourceEntry, ConditionTarget, ConditionTypeOrReference, ConditionValue1, ConditionValue2, NegativeCondition, ElseGroup FROM
   conditions WHERE SourceTypeOrReferenceId = 24`: Revitalize 48539, 48544, 48545: ConditionTarget 1 (the action target), type 1
   CONDITION_AURA, 70405 effect 0, negated (no Mutated Abomination).
5. Spell.dbc Dispel (field 2) of Curse of Torpor 71237: 2 (DISPEL_CURSE).
6. **Nature's Splendor 57865** (the premade's 1 point, characters.json): three ADD_FLAT_MODIFIER of SPELLMOD_DURATION 1: +3000 ms on class mask
   [0x12, 0, 0] (Rejuvenation 0x10), +6000 ms on [0x40, 0, 0] (Regrowth), +2000 ms on [0x200000, 0x10, 0] (Lifebloom [1] 0x10). The runner's
   durations take it (auras.ts auraDurations, CalcMaxDuration with SPELLMOD_DURATION, SA l.912–926): **Rejuvenation 18 s (6 ticks), Regrowth's
   HoT 27 s (9 ticks), Lifebloom 9 s (9 ticks)**. Every duration and tick count in this plan is the premade's, with it.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-druid-data.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { formFlagsOf, moduleCastOf, procConditionsOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { HUMAN_SPECS, KITS } from "../src/engine/character/specs.ts";
import { druidLab } from "./druid-helpers.ts";

test("the druid's kit key exists and starts empty; the human plays through the runner only as the DK or the mage until S3c2", () => {
  assert.deepEqual(KITS["druid:healer"], []);
  assert.deepEqual([...HUMAN_SPECS].sort(), ["deathknight:tank", "mage:ranged"]);
});

test("a cast record carries its friendly maximum range (SpellRange.dbc field 4, GetSpellMaxRangeForTarget O l.3974–3986)", () => {
  // Fireball 42833 (range index 5, 40 yd both ways).
  assert.equal(spellInfo(42833).cast.rangeFriendly, 40);
});

test("SpellShapeshiftForm's flags1: Tree of Life acts as a stance (SHAPESHIFT_FLAG_STANCE, SI l.1489–1494)", () => {
  assert.equal(formFlagsOf(2), 2257);
  assert.equal(formFlagsOf(2) & 0x1, 0x1);
});

test("Revitalize's proc condition: the action target must not hold Mutated Abomination 70405 (CONDITION_AURA, negated)", () => {
  assert.deepEqual(procConditionsOf(48545), [{ target: 1, type: 1, value1: 70405, value2: 0, negative: true, elseGroup: 0 }]);
});

test("a module cast carries its dispel type: Curse of Torpor is a curse (DISPEL_CURSE 2)", () => {
  assert.equal(moduleCastOf(71237).dispel, 2);
});

test("a spell record carries its Stances and StancesNot (Rejuvenation: Tree of Life's bit, Moonkin's not)", () => {
  const r = recordOf(48441)!;
  assert.deepEqual([r.stances, r.stancesNot], [0x2, 0x40000000]);
});

test("the druid lab: Khaonan in Tree of Life, a hurt Valdris and a mage, a dummy that threatens Valdris", () => {
  const { druid, tank, mage, dummy } = druidLab();
  assert.equal(druid.sheet!.form, 2);
  assert.ok(tank.hp < tank.maxHp && mage.hp < mage.maxHp);
  assert.ok(dummy.threat[tank.id]! > 0);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-druid-data.test.ts`
Expected: FAIL: `KITS["druid:healer"]` undefined, `HUMAN_SPECS`, `formFlagsOf`, `procConditionsOf` not exported, `rangeFriendly`
undefined, `tests/druid-helpers.ts` missing.

- [ ] **Step 4: The kit key and HUMAN_SPECS**

In `src/engine/character/specs.ts`, add to KITS (its comment gains a line: "The Restoration Druid (S3a): its spells come task by
task, docs/superpowers/plans/2026-11-25-resto-druid-s3a1.md"):

```ts
  "druid:healer": [],
```

and after KITS:

```ts
/**
 * The specs whose human plays through the spell runner (scenario.ts): the DK (S2c2) and the mage. A kit alone does not put the
 * human on the runner: the druid's kit grows in S3a, its HUD comes with S3c2 (docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md).
 */
export const HUMAN_SPECS: ReadonlySet<string> = new Set(["deathknight:tank", "mage:ranged"]);
```

In `src/engine/scenario.ts` l.110, import HUMAN_SPECS and replace the condition:

```ts
      if (KITS[`${unit.cls}:${unit.role}`] && HUMAN_SPECS.has(`${unit.cls}:${unit.role}`)) enableCaster(unit, world.time);
```

and the comment above it: "… A class and role without a kit, or whose human HUD is not built (specs.ts HUMAN_SPECS: the druid until
S3c2), plays without spells: it moves, and nothing else."

- [ ] **Step 5: The export**

In `tools/character-data.ts`:
- SpellOut's `cast` gains `rangeFriendly: number`; in dbcRecord's cast block: `rangeFriendly: range === undefined ? 0 : spellRanges.f32(range, 4),`
  (SpellRange.dbc: 1 minimum hostile, 2 minimum friendly, 3 maximum hostile, 4 maximum friendly, 5 flags). The spell_dbc fallback
  (l.429–487) sets `rangeFriendly` from the same SpellRange row as its `range`.
- After the module casts (l.664–671), each gains `dispel: spellDbc.u32(row, 2)`; the moduleCasts type gains `dispel: number`.
- A new block before the write, the forms of the specs' self buffs (SPELL_AURA_MOD_SHAPESHIFT 36's misc), from SpellShapeshiftForm.dbc
  (DBCStructure.h l.1852–1866: field 19 flags1):

```ts
// SpellShapeshiftForm.dbc's flags1 (field 19, DBCStructure.h l.1852–1866) of every form a spec's self buff gives: CheckShapeshift
// reads SHAPESHIFT_FLAG_STANCE and SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS (SI l.1468–1520, UnitDefines.h l.107–117).
const shapeshiftForms = dbc("SpellShapeshiftForm.dbc");
const forms: Record<number, number> = {};
for (const def of Object.values(SPECS)) for (const id of def.self) for (const e of spells[id]?.effects ?? [])
  if (e.aura === 36) { const r = shapeshiftForms.row(e.misc); if (r === undefined) throw new Error(`form ${e.misc} of ${id}: no SpellShapeshiftForm row`); forms[e.misc] = shapeshiftForms.u32(r, 19); }
```

- Replace `procConditioned` (l.787) by the rows themselves:

```ts
// CONDITION_SOURCE_TYPE_SPELL_PROC 24 (SA l.2323–2327: ConditionSourceInfo(actor, actionTarget)): each exported spell's rows. The
// engine builds CONDITION_AURA 1 (CM l.60–65) and throws on any other type (data.ts procConditionsOf's readers).
const procConditions: Record<number, { target: number; type: number; value1: number; value2: number; negative: boolean; elseGroup: number }[]> = {};
for (const [entry, target, type, v1, v2, negative, elseGroup] of query("SELECT SourceEntry, ConditionTarget, ConditionTypeOrReference, ConditionValue1, ConditionValue2, NegativeCondition, ElseGroup FROM conditions WHERE SourceTypeOrReferenceId = 24"))
  if (spells[Number(entry)]) (procConditions[Number(entry)] ??= []).push({ target: Number(target), type: Number(type), value1: Number(v1), value2: Number(v2), negative: negative === "1", elseGroup: Number(elseGroup) });
```

  and write `forms` and `procConditions` into the JSON in place of `procConditioned`.

- [ ] **Step 6: The readers in data.ts**

In `src/engine/spells/data.ts`:
- SpellRecord gains `stances: number; stancesNot: number;` (the export has them for every spell: Spell.dbc fields 12 and 14).
- CastData gains `/** SpellRange.dbc's friendly maximum (field 4): GetSpellMaxRangeForTarget for a friendly target (O l.3974–3986). */ rangeFriendly: number;`.
- ModuleCast gains `dispel: number`.
- D's type: `forms: Record<string, number>; procConditions: Record<string, ProcCondition[]>` in place of `procConditioned`.
- Replace PROC_CONDITIONED and procOf's throw:

```ts
/** A CONDITION_SOURCE_TYPE_SPELL_PROC row (ConditionMgr: ConditionTarget 0 the actor, 1 the action target, SA l.2325). */
export interface ProcCondition { target: number; type: number; value1: number; value2: number; negative: boolean; elseGroup: number }
/** The spell's proc conditions (SA l.2323–2327), none for most. */
export const procConditionsOf = (id: number): readonly ProcCondition[] => D.procConditions[id] ?? [];
/** SpellShapeshiftForm.dbc's flags1 of a form (SI l.1489–1494 reads it); a form no spec takes is an error. */
export function formFlagsOf(form: number): number {
  const flags = D.forms[form];
  if (flags === undefined) throw new Error(`form ${form}: its SpellShapeshiftForm flags are not exported (tools/character-data.ts forms)`);
  return flags;
}
```

  procOf keeps its body without the condition throw; procs.ts reads the conditions (S3a2 Task 17 builds CONDITION_AURA). Until then
  procs.ts procEffectMask throws for a spell with conditions, at the same place AzerothCore checks them (SA l.2323–2327):

```ts
  // Conditions (SA l.2323–2327): built in S3a2 Task 17.
  if (procConditionsOf(c.spell).length) throw new Error(`aura ${c.spell}: its proc conditions (SA l.2323–2327) are not built`);
```

  and checkProcAura throws the same way (the old procOf throw's place at enable).

- [ ] **Step 7: The druid lab**

Create `tests/druid-helpers.ts`:

```ts
// The Restoration Druid's lab for the S3 tests: Khaonan's premade (Night Elf, Tree of Life) 10 yd from Valdris, the premade DK, and a
// Fire Mage, both hurt; a Heroic Training Dummy (the dummy module's spawn) in front of Valdris that threatens him, so that healing
// threat has a creature to land on (ForwardThreatForAssistingMe TM l.772–797: the creatures with the healed unit on their list).

import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { addThreat, expireAuras } from "../src/engine/combat.ts";
import { procOf, procConditionsOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { dkSheet } from "./dk-helpers.ts";
import { mageSheet } from "./spell-helpers.ts";

/** Khaonan's premade sheet; `keep` as dkSheet's: the proc and script auras leave the candidates unless named (their mods stay). */
export function druidSheet(keep?: readonly number[]): Sheet {
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, enhancements: false });
  if (!keep) return sheet;
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

export function druidLab(decide: Decider = () => null, opts: { seed?: number; enable?: boolean; keep?: readonly number[]; tankAt?: number } = {}) {
  const world = createWorld({ seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = druidSheet(opts.keep ?? []);
  const druid = addUnit(world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const tankSheet = dkSheet([]);
  const tank = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: opts.tankAt ?? 10, y: 0 }, facing: 0, maxHp: tankSheet.maxHealth, sheet: tankSheet });
  const mSheet = mageSheet();
  const mage = addUnit(world, { kind: "player", name: "Almaamanar", cls: "mage", role: "ranged", pos: { x: 0, y: 8 }, facing: 0, maxHp: mSheet.maxHealth, sheet: mSheet });
  const dummy = dummyModule.spawn(world, { x: (opts.tankAt ?? 10) + 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  addThreat(dummy, tank, 1000, { ignoreModifiers: true });
  tank.hp = Math.trunc(tank.maxHp / 2);
  mage.hp = Math.trunc(mage.maxHp / 2);
  if (opts.enable) enableCaster(druid);
  druid.target = tank.id;
  return { world, druid, tank, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}

/** A decider that casts `spell` at `target` once, as soon as canCast lets it begin. */
export function castOnce(spell: number, target: () => Unit): Decider {
  let done = false;
  return (_w, _u) => { if (done) return null; done = true; return { spell, target: target().id }; };
}
```

- [ ] **Step 8: Run the export and the tests**

Run: `node tools/character-data.ts`, then `node --test tests/engine-druid-data.test.ts`
Expected: PASS (7 tests). Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`: all pass, `all 36 runs identical`.

- [ ] **Step 9: Stage**

`git add src/engine/character/specs.ts src/engine/scenario.ts tools/character-data.ts src/engine/spells/data.ts src/engine/spells/procs.ts tests/druid-helpers.ts tests/engine-druid-data.test.ts`

---

### Task 2: The heal event: healing done, healing taken, the crit, the overheal

heal.ts's done step throws for a spell_bonus_data row and for the healing-power share (S2a2's DK heals had neither). Here they are
built (U l.9364–9482), and the taken step gains the DOT path, the stacks and Nourish (U l.9484–9608). The healing power is
SpellBaseHealingBonusDone (U l.9614–9642): the sheet's `healingPower` holds the item spell power, MOD_HEALING_DONE and the stat and
attack-power shares of the passive auras; the auras held in the fight add their MOD_HEALING_DONE for the spell's school (misc 0, or
the school's bit), as damage.ts spellPowerShare does for MOD_DAMAGE_DONE.

**Files:**
- Modify: `src/engine/spells/heal.ts` (healingDone, healingTaken, healBySpell, a new levelPenalty)
- Modify: `src/engine/spells/state.ts` (CasterState.heals), `src/engine/spells/runner.ts` (enableCaster's state)
- Modify: `src/engine/spells/cast.ts:831-839` (the hit's heal passes the caster state's log)
- Test: `tests/engine-druid-heal.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-heal.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { bonusOf, spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { critHeal, healBySpell, healingDone, healingTaken, levelPenalty } from "../src/engine/spells/heal.ts";
import { addAura } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378, REJUVENATION = 48441, NOURISH = 50464;

test("healing done: (amount + healing power × spell_bonus_data's coefficient with BONUS_MULTIPLIER × the level penalty) × the done percent, then SPELLMOD_DAMAGE (U l.9364–9482)", () => {
  const { druid, tank } = druidLab();
  const ht = spellInfo(HEALING_TOUCH);
  assert.equal(bonusOf(HEALING_TOUCH)!.direct, f(1.61));
  // SpellBaseHealingBonusDone (U l.9614–9642): the sheet's healing power (no aura held).
  const power = druid.sheet!.healingPower;
  // ×100, SPELLMOD_BONUS_MULTIPLIER (Empowered Touch +40), ÷100 (l.9446–9450); the level penalty of a level-79 spell is 1 (U l.3248–3266).
  const coeff = f(f(applyModF(druid, ht, OP.BONUS_MULTIPLIER, f(f(1.61) * 100))) / 100);
  assert.equal(levelPenalty(druid, ht), 1);
  const total = Math.trunc(f(f(power * coeff) * 1));
  // DoneTotalMod: MOD_HEALING_DONE_PERCENT of the sheet (none passive on the druid: 48422 comes with S3a2 Task 10).
  const heal = Math.trunc(applyModF(druid, ht, OP.DAMAGE, f(f(4000 + total) * 1)));
  assert.equal(healingDone(druid, tank, ht, 0, 4000), heal);
});

test("healing done of a HoT (DOT): the dot coefficient, the DOT spell mod, and no MOD_HEALING_DONE_PERCENT with includeDonePct false (SAE l.584–592)", () => {
  const { druid, tank } = druidLab();
  const rejuv = spellInfo(REJUVENATION);
  const coeff = f(f(applyModF(druid, rejuv, OP.BONUS_MULTIPLIER, f(f(0.376) * 100))) / 100);
  const total = Math.trunc(f(f(druid.sheet!.healingPower * coeff) * 1));
  assert.equal(healingDone(druid, tank, rejuv, 0, 338, undefined, { kind: "dot", includeDonePct: false }), Math.trunc(applyModF(druid, rejuv, OP.DOT, f(338 + total))));
});

test("healing taken: the largest positive MOD_HEALING_PCT only (U l.9497–9499): Vampiric Blood's +35 and nothing more", (t) => {
  const { world, druid, tank } = druidLab();
  addAura(world, tank, 55233, 10_000, tank); // a model's Vampiric Blood: its record's MOD_HEALING_PCT +35
  assert.equal(healingTaken(druid, tank, spellInfo(HEALING_TOUCH), 10_000), Math.trunc(f(10_000 * f(1.35))));
});

test("Nourish's taken ×1.2 needs the caster's own Rejuvenation, Regrowth, Lifebloom or Wild Growth on the target (U l.9512–9530)", () => {
  const { world, druid, tank, mage } = druidLab();
  const nourish = spellInfo(NOURISH);
  assert.equal(healingTaken(druid, tank, nourish, 10_000), 10_000);
  // Another druid's Rejuvenation does not count; the caster's does.
  tank.auras.push({ spell: REJUVENATION, until: 15_000, source: mage.id, since: 0 });
  assert.equal(healingTaken(druid, tank, nourish, 10_000), 10_000);
  tank.auras.push({ spell: REJUVENATION, until: 15_000, source: druid.id, since: 0 });
  assert.equal(healingTaken(druid, tank, nourish, 10_000), Math.trunc(f(10_000 * f(1.2))));
  void world;
});

test("a heal's crit: +50 % for a magic heal, then MOD_CRITICAL_HEALING_AMOUNT (U l.9239–9276)", () => {
  const { druid } = druidLab();
  assert.equal(critHeal(druid, spellInfo(HEALING_TOUCH), 5000), 7500);
});

test("the heal log keeps the overheal; the stream's heal event the gain (DealHeal U l.7873–7905, SendHealSpellLog U l.8152–8167)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.hp = tank.maxHp - 100;
  const gain = healBySpell(world, druid, tank, spellInfo(HEALING_TOUCH), 1000, false, { at: 0 });
  assert.equal(gain, 100);
  assert.deepEqual(casterState(druid)!.heals.at(-1), { spell: HEALING_TOUCH, target: tank.id, at: 0, heal: 1000, gain: 100, overheal: 900, crit: false, tick: false });
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-heal.test.ts`
Expected: FAIL: healingDone throws "a heal's spell_bonus_data row (U l.9412–9433) is not built"; `levelPenalty` not exported; healBySpell
takes no options; `heals` undefined.

- [ ] **Step 3: The heal log in the caster state**

In `src/engine/spells/state.ts`, CasterState gains:

```ts
  /**
   * Every heal the caster's spells gave (SendHealSpellLog's fields, U l.8152–8167; a HoT tick's SPELL_PERIODIC_AURA_LOG, SAE l.6694):
   * the heal before the overheal, the gain, the overheal, the crit, whether it is a tick. The stream's heal event carries the gain
   * only (golden: S3a; Fable's decision 1: the event gains it in S3c1); S3b's comparisons read this log.
   */
  heals: { spell: number; target: number; at: number; heal: number; gain: number; overheal: number; crit: boolean; tick: boolean }[];
```

and runner.ts enableCaster's state literal gains `heals: []`.

- [ ] **Step 4: Healing done**

In `src/engine/spells/heal.ts`, add `levelPenalty` and replace `healingDone`:

```ts
/** Unit::CalculateLevelPenalty (U l.3248–3266) for a player: 1 for SpellLevel 0 or at or above MaxLevel; else AddPct(min(1, (SpellLevel + 6) / level), −penalty below 20). */
export function levelPenalty(caster: Unit, spell: SpellInfo): number {
  if (caster.kind !== "player") return 1;
  const lvl = spell.cast.spellLevel, max = spell.cast.maxLevel;
  if (lvl <= 0 || lvl >= max) return 1;
  const penalty = lvl < 20 ? f(f(20 - lvl) * f(3.75)) : 0;
  let factor = f(f(lvl + 6) / caster.level);
  if (factor > 1) factor = 1;
  return addPct(factor, -penalty);
}

/**
 * SpellBaseHealingBonusDone (U l.9614–9642): the sheet's healing power (items' spell power, MOD_HEALING_DONE, the stat and attack-power
 * shares of the passive auras, sheet.ts) and the MOD_HEALING_DONE auras held in the fight for the school (misc 0 or the school's bit).
 */
function healingPowerOf(caster: Unit, spell: SpellInfo): number {
  const { sheet, ...fight } = caster;
  const held = caster.auras.length === 0 ? 0 : auraSum(fight, AURA.MOD_HEALING_DONE, (e) => !e.misc || (e.misc & spell.school) !== 0);
  return Math.trunc(sheet?.healingPower ?? 0) + held;
}

export interface HealOpts { kind?: "direct" | "dot"; stack?: number; includeDonePct?: boolean }

/**
 * Unit::SpellHealingBonusDone (U l.9364–9482) of a player's heal:
 * - a potion's amount as it is (l.9372–9373); DoneTotalMod is SpellPctHealingModsDone (l.9377), with includeHealingDonePct false for
 *   a HoT's amount at apply (CalculatePeriodicData SAE l.584–592: the tick multiplies it, SAE l.6667–6668);
 * - the class scripts' DoneAdvertisedBenefit (l.9381–9396): an error where met (checkHealClassScripts);
 * - spell_bonus_data's direct or dot coefficient (l.9414–9433; its AP shares are an error: no druid row has one); without a row, a
 *   DAMAGE_CLASS_NONE spell returns the amount (l.9436–9440), else the effect's BonusMultiplier;
 * - DoneTotal += int32(power × coeff (×100, BONUS_MULTIPLIER, ÷100) × the level penalty × stack) when the power is not 0 (l.9443–9452);
 * - leech and funnel auras: none built (l.9454–9467);
 * - float(amount + DoneTotal) × DoneTotalMod, the DOT or DAMAGE spell mod, uint32 of at least 0 (l.9470–9481).
 */
export function healingDone(caster: Unit, _victim: Unit, spell: SpellInfo, i: number, amount: number, ctx?: CastContext, opts: HealOpts = {}): number {
  const kind = opts.kind ?? "direct", stack = opts.stack ?? 1;
  if (spell.family === FAMILY_POTION) return amount;
  checkHealClassScripts(caster, spell);
  const mod = pctHealingDone(caster, spell, opts.includeDonePct ?? true);
  const row = bonusOf(spell.id);
  let coeff: number;
  if (row) {
    if ((kind === "dot" ? row.apDot : row.ap) > 0) throw new Error(`spell ${spell.id}: a heal's spell_bonus_data AP share (U l.9418–9431) is not built`);
    coeff = f(kind === "dot" ? row.dot : row.direct);
  } else {
    if (spell.cast.dmgClass === DMG_CLASS.NONE) return amount;
    coeff = f(spell.effects.find((e) => e.i === i)?.bonusMultiplier ?? 0);
  }
  let total = 0;
  const power = healingPowerOf(caster, spell);
  if (power) {
    const factorMod = f(levelPenalty(caster, spell) * stack);
    coeff = f(f(applyModF(caster, spell, OP.BONUS_MULTIPLIER, f(coeff * 100), ctx)) / 100);
    total = Math.trunc(f(f(power * coeff) * factorMod));
  }
  let heal = f(f(amount + total) * mod);
  heal = applyModF(caster, spell, kind === "dot" ? OP.DOT : OP.DAMAGE, heal, ctx);
  return Math.max(0, Math.trunc(heal));
}
```

pctHealingDone gains the parameter `includeDonePct: boolean` (U l.9298–9299: `if (includeHealingDonePct) DoneTotalMod *= …`); its by-id
throws stay. Rune Tap and Death Strike's heal keep their numbers: neither has a row, Death Strike's 45470 is DAMAGE_CLASS_NONE, and Rune
Tap's BonusMultiplier is 0, so `total` stays 0 (U l.9443 with coeff 0); `tests/engine-dk-heal.test.ts` must pass unchanged.

- [ ] **Step 5: Healing taken**

Replace `healingTaken`:

```ts
/** SPELL_AURA_MOD_HOT_PCT 259 (SAD l.322). */
const MOD_HOT_PCT = 259;
/** Rejuvenation, Regrowth, Lifebloom, Wild Growth: SpellFamilyFlags 0x50, 0x4000010, 0 (U l.9520–9524). */
const NOURISH_HOTS: [number, number, number] = [0x50, 0x4000010, 0];
const PERIODIC_HEAL = 8;

/**
 * Unit::SpellHealingBonusTaken (U l.9484–9608):
 * - AddPct of the smallest negative, then the largest positive MOD_HEALING_PCT (l.9487–9499); Tenacity is an error (never held in a raid);
 * - Nourish (a druid spell of family flags [1] 0x2000000): × 1.2 when the target holds a PERIODIC_HEAL of the caster's whose spell is
 *   Rejuvenation, Regrowth, Lifebloom or Wild Growth (l.9512–9529, flag96::HasFlag: any bit);
 * - DOT: AddPct of the smallest negative, then the largest positive MOD_HOT_PCT (l.9531–9541);
 * - without a bonus row a DAMAGE_CLASS_NONE spell returns uint32(amount × that) (l.9549–9556);
 * - MOD_HEALING (flat, of the school) with its default coefficient: an error where met (l.9558–9576);
 * - × MOD_HEALING_RECEIVED of this caster on the spell (l.9578–9584); a positive bonus dropped for SPELL_ATTR6_IGNORE_HEALTH_MODIFIERS
 *   (l.9599–9604); uint32 of at least 0.
 * `stack` only scales the flat MOD_HEALING share, which is an error here.
 */
export function healingTaken(caster: Unit, victim: Unit, spell: SpellInfo, amount: number, opts: { kind?: "direct" | "dot" } = {}): number {
  const held = auraEffectsOf(victim);
  let mod = f(1);
  const pcts = held.filter((e) => e.aura === MOD_HEALING_PCT).map((e) => e.amount);
  const minval = Math.min(0, ...pcts), maxval = Math.max(0, ...pcts);
  if (minval) mod = addPct(mod, minval);
  if (maxval) mod = addPct(mod, maxval);
  if (held.some((e) => e.spell === TENACITY)) throw new Error(`${victim.name}: Tenacity's healing taken (U l.9502–9504) is not built`);
  if (spell.family === FAMILY_DRUID && spell.familyFlags[1] & 0x2000000
    && held.some((e) => e.aura === PERIODIC_HEAL && e.source === caster.id && e.family === FAMILY_DRUID && isAffected({ family: FAMILY_DRUID, familyFlags: recordOf(e.spell)!.familyFlags }, FAMILY_DRUID, NOURISH_HOTS)))
    mod = f(mod * f(1.2));
  if (opts.kind === "dot") {
    const hots = held.filter((e) => e.aura === MOD_HOT_PCT).map((e) => e.amount);
    const lo = Math.min(0, ...hots), hi = Math.max(0, ...hots);
    if (lo) mod = addPct(mod, lo);
    if (hi) mod = addPct(mod, hi);
  }
  if (!bonusOf(spell.id) && spell.cast.dmgClass === DMG_CLASS.NONE) return Math.max(0, Math.trunc(f(f(amount) * mod)));
  const flat = held.filter((e) => e.aura === MOD_HEALING && (e.misc & spell.school) !== 0).reduce((a, e) => a + e.amount, 0);
  if (flat) throw new Error(`${victim.name}: the MOD_HEALING taken bonus (U l.9559–9576) is not built`);
  mod = f(mod * auraProductF(victim, MOD_HEALING_RECEIVED, (e) => e.source === caster.id && isAffected(spell, e.family, e.classMask)));
  if (hasAttr(spell, IGNORE_HEALTH_MODIFIERS) && mod > 1) mod = f(1);
  return Math.max(0, Math.trunc(f(f(amount) * mod)));
}
```

(isAffected here is mods.ts's, over the HoT's own family flags: the spell's flags against the Nourish mask. Import `recordOf`, `auraSum`.)

- [ ] **Step 6: The overheal in healBySpell**

Replace `healBySpell`:

```ts
/**
 * HealBySpell (U l.8169–8183): a heal absorb is an error (CalcHealAbsorb U l.2704); DealHeal (U l.7873–7905): ModifyHealth up to the
 * maximum; the heal event with the gain (the stream's, unchanged in S3a); the caster's heal log with the heal, the gain and the
 * overheal (SendHealSpellLog U l.8152–8167: overheal = heal − gain). Returns the gain.
 */
export function healBySpell(world: World, healer: Unit, target: Unit, spell: SpellInfo, heal: number, crit: boolean, opts: { at: number; tick?: boolean }): number {
  if (auraEffectsOf(target).some((e) => e.aura === SCHOOL_HEAL_ABSORB && (e.misc & spell.school) !== 0)) throw new Error(`${target.name}: heal absorbs (CalcHealAbsorb U l.2704) are not built`);
  if (!target.alive || heal <= 0) return 0;
  const gain = Math.min(heal, target.maxHp - target.hp);
  target.hp += gain;
  emit(world, { e: "heal", source: healer.id, unit: target.id, spell: spell.id, amount: gain, ...(crit ? { crit: true as const } : {}) });
  casterState(healer)?.heals.push({ spell: spell.id, target: target.id, at: opts.at, heal, gain, overheal: heal - gain, crit, tick: opts.tick ?? false });
  return gain;
}
```

The stream event stays exactly as it was (no `tick`, no `overheal`): a tick's heal event comes with Task 4 and carries `tick: true`
only for PERIODIC_HEAL, which no golden run has. In cast.ts hitTarget (l.835) pass `{ at }`.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-druid-heal.test.ts tests/engine-dk-heal.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 8: Stage**

`git add src/engine/spells/heal.ts src/engine/spells/state.ts src/engine/spells/runner.ts src/engine/spells/cast.ts tests/engine-druid-heal.test.ts`

---

### Task 3: Casting at raid members (Healing Touch)

The runner's casts go at enemies and at the caster. A heal goes at a friend: TARGET_UNIT_TARGET_ALLY 21. AzerothCore's checks:
- CheckExplicitTarget (SI l.1870–1903): TARGET_FLAG_UNIT_ALLY 0x100 (SpellInfo.h l.53) needs IsValidAssistTarget;
- CheckTarget (SI l.1806–1807): a dead target fails;
- CheckRange (S l.7347–7404) with GetSpellMaxRangeForTarget (O l.3974–3986): the friendly maximum for a friendly target;
- line of sight (S l.6131–6150): not built, as for any target (runner.ts head; the spec's declared gap);
- the hit: a positive spell at a target that is not hostile is hit (O l.3760–3766, cast.ts rollHit).

Raid membership: every player unit of the world is in the one raid (scenario.ts makes the raid of the playbook; no pets, no other
group). IsInRaidWith (Unit.cpp) is that; IsInPartyWith needs the subgroup (Task 9).

**Files:**
- Create: `src/engine/spells/friendly.ts`
- Modify: `src/engine/spells/cast.ts` (EXPLICIT_TARGETS, explicitTargetMask, TF, inRange, checkCast)
- Modify: `src/engine/spells/castable.ts:113-160` (planCast)
- Modify: `src/engine/spells/procs.ts` (isPositiveSpell, POSITIVITY_CHECKED)
- Modify: `src/engine/character/specs.ts` (KITS += 48378)
- Test: `tests/engine-druid-targets.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-targets.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const HEALING_TOUCH = 48378;

test("Healing Touch at a raid member: a 3000 ms cast, hasted; the heal lands on Valdris, positive (_IsPositiveTarget SI l.3274–3295)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  const before = tank.hp, time = castTimeOf(druid, spellInfo(HEALING_TOUCH));
  assert.ok(isPositiveSpell(spellInfo(HEALING_TOUCH)));
  run(world, time + 100, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === HEALING_TOUCH)!;
  assert.equal(heal.unit, tank.id);
  assert.equal(tank.hp, before + heal.amount);
  assert.equal(casterState(druid)!.heals[0]!.gain, heal.amount);
});

test("the friendly maximum range (GetSpellMaxRangeForTarget O l.3974–3986): 40 yd plus both combat reaches, strict", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true, tankAt: 45 });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "range");
  tank.pos = { x: 30, y: 0 };
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), null);
});

test("a heal at an enemy or a dead friend is refused (CheckExplicitTarget SI l.1884–1900, CheckTarget SI l.1806–1807)", () => {
  const { world, druid, tank, dummy } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: dummy.id }, 0), "target");
  tank.alive = false;
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "target");
});

test("a heal's threat goes to the creatures that threaten the healed unit: 0.5 × the gain with the druid's modifiers (S l.2861–2865)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, dummy, systems } = lab;
  run(world, 4000, systems);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-targets.test.ts`
Expected: FAIL: enableCaster's kit check passes (empty kit), then planCast throws "which has no unit definition … or the target is a
player" at Valdris; isPositiveSpell throws for 48378 (not checked).

- [ ] **Step 3: friendly.ts**

Create `src/engine/spells/friendly.ts`:

```ts
// Friendly targets (stage S3a1): the raid of a run is every player unit of the world (scenario.ts builds one raid from the playbook; no
// pets, no second group). IsInRaidWith is that; IsInPartyWith is the same raid subgroup (Unit.group, Task 9). IsValidAssistTarget
// (Object.cpp, WorldObject::_IsValidAssistTarget) for the raid's players: a player of the raid, not hostile; the dead are the caller's
// check (CheckTarget SI l.1806–1807). The friendly maximum range: GetSpellMaxRangeForTarget (O l.3974–3986).

import type { Unit } from "../types.ts";
import type { SpellInfo } from "./data.ts";

/** Unit::IsInRaidWith: both players of the world's one raid (a unit with itself too). */
export const isInRaidWith = (a: Unit, b: Unit): boolean => a.kind === "player" && b.kind === "player";
/** Unit::IsInPartyWith: the same raid subgroup (Group::SameSubGroup); a unit with itself. Units without a group: an error. */
export function isInPartyWith(a: Unit, b: Unit): boolean {
  if (a === b) return true;
  if (!isInRaidWith(a, b)) return false;
  if (a.group === undefined || b.group === undefined) throw new Error(`${a.name} or ${b.name} has no raid subgroup (Unit.group, scenario.ts)`);
  return a.group === b.group;
}
/** WorldObject::IsValidAssistTarget for the runner: a raid player (no PvP, no charm here: a charmed player is hostile, an error). */
export function isValidAssistTarget(caster: Unit, target: Unit): boolean {
  if (target.ai["charmed"]) throw new Error(`${target.name} is charmed: assisting a charmed player (IsValidAssistTarget) is not built`);
  return isInRaidWith(caster, target);
}
/** GetSpellMaxRangeForTarget (O l.3974–3986): the friendly maximum at a friendly target, else the hostile one. */
export const maxRangeFor = (caster: Unit, target: Unit, spell: SpellInfo): number =>
  isInRaidWith(caster, target) && caster !== target ? spell.cast.rangeFriendly : spell.cast.range;
```

(Check the charm flag's name before writing: `grep -n "charm" src/engine/bots.ts src/engine/types.ts`; Deathwhisper's Dominate Mind
sets it. Use that flag.)

- [ ] **Step 4: The target kinds and masks in cast.ts**

- `EXPLICIT_TARGETS`: add 21 (TARGET_UNIT_TARGET_ALLY, SharedDefines.h l.1429); its comment names it.
- `TF`: add `UNIT_ALLY: 0x100`; remove 0x100 from `NOT_BUILT`.
- `explicitTargetMask`: `else if (k === 21) mask |= TF.UNIT_ALLY;` (SI l.151–166: reference TARGET, check ALLY).
- `inRange(caster, target, spell, strict, ctx)`: the base range is `maxRangeFor(caster, target, spell)` in place of `spell.cast.range`.
- `checkCast`: replace the player-range throw and the enemy branch by CheckExplicitTarget's order (SI l.1884–1900):

```ts
  const ally = (needed & TF.UNIT_ALLY) !== 0;
  if ((enemy || ally) && !skipExplicit) {
    const by = ctx.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
    if (by.kind !== "player") throw new Error(`spell ${spell.id}: IsValidAttackTarget or IsValidAssistTarget for a creature caster is not built`);
    const ok = (enemy && unit.kind !== "player" && isAttackable(world, unit)) || (ally && isValidAssistTarget(by, unit));
    if (!ok) return false;
  }
  if (!unit.alive && !hasAttr(spell, ALLOW_DEAD_TARGET) && !(needed & TF.DEAD)) return false;
  if (unit !== caster && spell.cast.rangeIndex !== 1 && !inRange(caster, unit, spell, true, ctx)) return false;
```

  (`isAttackable` asks the unit definition; a player has none, hence the kind check first.)

- [ ] **Step 5: planCast's friendly branch**

In `src/engine/spells/castable.ts` planCast, replace the unit-definition throw and the target check:

```ts
  const ally = unitTarget && (explicitTargetMask(spell) & 0x100) !== 0;
  // A friendly spell's target is a raid player (friendly.ts); a hostile one's needs a unit definition (isAttackable).
  if (unitTarget && !ally && target?.alive && !unitDef(world, target)) throw new Error(/* as before */);
  …
  // CheckExplicitTarget (SI l.1884–1900): an enemy for an enemy spell, an assist target for an ally spell; CheckTarget's death (SI l.1806).
  if (!target?.alive) return "target";
  if (unitTarget && !(ally ? isValidAssistTarget(caster, target) : target.kind !== "player" && isAttackable(world, target))) return "target";
```

A spell whose mask holds both UNIT_ENEMY and UNIT_ALLY (TARGET_UNIT_TARGET_ANY 25 with an ally flag) is an error here: none of the
kit's (Death Coil 49895 has only 25, mask UNIT 0x2, and stays as it is).

- [ ] **Step 6: Positivity at an ally**

In `src/engine/spells/procs.ts`:

```ts
/**
 * The ally targets _IsPositiveTarget lets through (SI l.3274–3295 lists only enemy targets as negative): TARGET_UNIT_TARGET_ALLY 21,
 * TARGET_UNIT_DEST_AREA_ALLY 31, TARGET_UNIT_DEST_AREA_PARTY 34, TARGET_DEST_TARGET_ANY 63, TARGET_DEST_DYNOBJ_ALLY 29,
 * TARGET_DEST_CASTER 18, TARGET_DEST_CHANNEL_TARGET 76 (the druid kit's, S3a).
 */
const ALLY_TARGETS: ReadonlySet<number> = new Set([1, 18, 21, 29, 31, 34, 63, 76]);
```

isPositiveSpell becomes `POSITIVE_AT_TARGET.has(spell.id) || spell.effects.every((e) => ALLY_TARGETS.has(e.target) && (e.targetB === 0 || ALLY_TARGETS.has(e.targetB)))`.
Every spell already checked targets 1 or an enemy target, so their answers do not change. Healing Touch 48378 joins POSITIVITY_CHECKED with
its note: "one HEAL on TARGET_UNIT_TARGET_ALLY 21, no aura, no trigger, no AURA_IS_DEBUFF (Attributes 0x10000), no spell_custom_attr row
(check: `SELECT * FROM spell_custom_attr WHERE spell_id = 48378`)".

- [ ] **Step 7: The kit**

KITS["druid:healer"] = `[48378]`. Run `node tools/character-data.ts`.

- [ ] **Step 8: Run the tests**

Run: `node --test tests/engine-druid-targets.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 9: Stage**

`git add src/engine/spells/friendly.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/engine-druid-targets.test.ts`

---

### Task 4: HoTs: Rejuvenation and Regrowth

PERIODIC_HEAL 8 at apply (AuraEffect::CalculateAmount SAE l.452–582): CalcValue, then SpellHealingBonusDone(owner, spell, amount, DOT,
index, m_pctMods, 1) (l.566–569), m_pctMods being SpellPctHealingModsDone(…, DOT, false) (CalculatePeriodicData l.584–592), the script's
DoEffectCalcAmount (l.578), × the stacks (l.580). The crit chance: CalcPeriodicCritChance (SAE l.1060–1080): 0 without an
ABILITY_PERIODIC_CRIT aura for the spell (the premade has none). The amplitude: no haste (SAE l.645–650: only PERIODIC_HASTE or
SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC, neither on 48441 or 48443: AttributesEx5 0). A reapply resets a HoT's timer (SAE l.651–664),
as applyAura already does for every kind but PERIODIC_DAMAGE.

The tick (HandlePeriodicHealAurasTick SAE l.6598–6736): nothing for a dead target (l.6600–6601); max(m_amount, 0) (l.6618); ×
the caster's MOD_HEALING_DONE_PERCENT (l.6667–6668); SpellHealingBonusTaken DOT with the stacks (l.6670); the crit roll (l.6673–6675);
CalcHealAbsorb (an error, as healBySpell); DealHeal; SPELL_PERIODIC_AURA_LOG (the heal event with `tick: true`); the threat, 0.5 × the gain
(halved for a paladin) forwarded with the modifiers (l.6701–6705); the procs: DONE_PERIODIC and TAKEN_PERIODIC, PROC_EX_INTERNAL_HOT with
NORMAL or CRITICAL (l.6729–6735), with the heal info (spell type HEAL).

Regrowth is a direct heal and a HoT: its heal at the launch, its aura at the hit (cast.ts hitTarget: the aura first, then the heal; the
DoAllEffectOnTarget order, S l.2747 then l.2827).

Rejuvenation's script spell_dru_rejuvenation_moonglade_2_set (-774, D l.1290–1342) applies 35 dodge rating with the Moonglade 2P bonus
37288 (D l.1305–1316); the premade does not hold it. Built as its check: an error when the caster holds 37288.

**Files:**
- Modify: `src/engine/spells/auras.ts` (PERIODIC_KINDS, periodicOf)
- Modify: `src/engine/spells/cast.ts` (AURAS_BUILT, tick's PERIODIC_HEAL case)
- Modify: `src/engine/spells/heal.ts` (healTick)
- Modify: `src/engine/spells/procs.ts` (procPeriodicHeal, HIT.INTERNAL_HOT)
- Create: `src/engine/spells/scripts/druid.ts`; Modify: `scripts/index.ts`, `scripts/casts.ts`
- Modify: `src/engine/character/specs.ts` (KITS += 48441, 48443)
- Test: `tests/engine-druid-hots.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-hots.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { effectValue } from "../src/engine/spells/damage.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, REGROWTH = 48443;

test("Nature's Splendor in the premade: SPELLMOD_DURATION +3000 and +6000 ms: Rejuvenation 18 s, Regrowth's HoT 27 s (SA l.912–926)", () => {
  const { druid } = druidLab();
  assert.deepEqual([48441, 48443].map((id) => auraDurations(druid, spellInfo(id)).max), [18_000, 27_000]);
});

test("Rejuvenation: 6 ticks over its 18 s (Nature's Splendor), every 3000 ms whatever the haste (SAE l.645–650); each the amount at apply, taken DOT", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  assert.ok(druid.sheet!.spellHaste > 30);
  run(world, 25_000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick);
  // 6 and no more: the run goes 7 s past the last (GetTotalTicks: 18 000 / 3000, SAE l.7094–7108).
  assert.deepEqual(ticks.map((h) => h.at), [3000, 6000, 9000, 12_000, 15_000, 18_000]);
  const value = effectValue(druid, spellInfo(REJUVENATION), spellInfo(REJUVENATION).effects[0]!, unitRng(world, druid));
  const amount = healingDone(druid, tank, spellInfo(REJUVENATION), 0, value, undefined, { kind: "dot", includeDonePct: false });
  assert.equal(ticks[0]!.heal, healingTaken(druid, tank, spellInfo(REJUVENATION), amount, { kind: "dot" }));
  assert.ok(ticks.every((h) => !h.crit));
  assert.ok(eventsOf(world.events, "heal").filter((e) => e.spell === REJUVENATION).every((e) => e.tick === true));
});

test("a recast refreshes Rejuvenation: its duration and its tick timer start again (SAE l.651–664; not a DoT)", () => {
  let n = 0;
  const lab = druidLab((_w, _u, at) => (n === 0 || (n === 1 && at >= 4000) ? (n++, { spell: REJUVENATION, target: lab.tank.id }) : null), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 30_000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).map((h) => h.at);
  // The first cast at 0 ticks at 3000; the recast at 4000 restarts the timer and the count (RefreshDuration's ResetTicks, SA l.956–959):
  // 7000, 10 000, …, 22 000, six more, and none after its 18 s.
  assert.deepEqual(ticks, [3000, 7000, 10_000, 13_000, 16_000, 19_000, 22_000]);
});

test("Regrowth: its direct heal at the hit, then its HoT every 3 s for 27 s (Nature's Splendor): 9 ticks", () => {
  const lab = druidLab(castOnce(REGROWTH, () => lab.tank), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 40_000, systems);
  const heals = casterState(druid)!.heals.filter((h) => h.spell === REGROWTH);
  assert.equal(heals.filter((h) => !h.tick).length, 1);
  assert.equal(heals.filter((h) => h.tick).length, 9);
});

test("a HoT tick's threat: 0.5 × the gain to the healed unit's creatures, with the druid's modifiers (SAE l.6701–6705)", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, dummy, systems } = lab;
  run(world, 3100, systems);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-hots.test.ts`
Expected: FAIL: enableCaster throws (checkEffects: "aura 8 is not built"; Rejuvenation's script not built).

- [ ] **Step 3: The HoT at apply**

In `src/engine/spells/auras.ts`: `PERIODIC_KINDS` gains PERIODIC_HEAL; periodicOf's non-damage return becomes:

```ts
  if (e.aura === PERIODIC_HEAL) {
    // CalculateAmount (SAE l.566–569): SpellHealingBonusDone(…, DOT, index, m_pctMods, 1) over the effect's value; m_pctMods without
    // MOD_HEALING_DONE_PERCENT (CalculatePeriodicData SAE l.584–592), which the tick adds (l.6667–6668); × the stacks (l.580).
    const amount = healingDone(caster, target, spell, e.i, value, ctx, { kind: "dot", includeDonePct: false }) * stacks;
    const crit = casterAuras.some((x) => x.aura === AURA.ABILITY_PERIODIC_CRIT && isAffected(spell, x.family, x.classMask)) ? critDoneChance(caster, spell, ctx) : 0;
    return { amount, every, next: at + every, effect: e.i, crit, tick: 0, total, old: value * stacks, kind: PERIODIC_HEAL };
  }
```

(The DoEffectCalcAmount throw for periodic effects stays for PERIODIC_DAMAGE and PERIODIC_HEAL: Wild Growth's hook, S3a2 Task 12, builds
it for the heal. `checkAuraBuilt`'s stacking throw stays for PERIODIC_DAMAGE only.)

- [ ] **Step 4: The tick**

In `src/engine/spells/heal.ts`:

```ts
/**
 * HandlePeriodicHealAurasTick (SAE l.6598–6736) of a PERIODIC_HEAL: nothing for a dead holder (l.6600); max(amount, 0) × the caster's
 * MOD_HEALING_DONE_PERCENT (l.6667–6668, int32), SpellHealingBonusTaken DOT (l.6670), the crit (SpellCriticalHealingBonus with the
 * victim, l.6673–6675; +50 %), DealHeal (healBySpell, `tick`), the threat (0.5 × gain, a paladin's halved, with the modifiers,
 * l.6701–6705), the procs (procs.ts procPeriodicHeal, l.6729–6735). Immunity to periodic ticks and Health Funnel are none of the runner's.
 */
export function healTick(world: World, caster: Unit, holder: Unit, held: Aura, p: Periodic, at: number): void {
  p.tick = (p.tick ?? 0) + 1;
  if (!holder.alive) return;
  const spell = spellInfo(held.spell);
  let heal = Math.trunc(f(f(Math.max(p.amount, 0)) * f(auraProductF(caster, MOD_HEALING_DONE_PERCENT))));
  heal = healingTaken(caster, holder, spell, heal, { kind: "dot" });
  const crit = rollChance(unitRng(world, caster), p.crit);
  if (crit) heal = critHeal(caster, spell, heal);
  const gain = healBySpell(world, caster, holder, spell, heal, crit, { at, tick: true });
  forwardAssistThreat(world, caster, holder, f(f(gain * 0.5) * (caster.cls === "paladin" ? 0.5 : 1)), spell, { modifiers: true });
  procPeriodicHeal(world, caster, holder, spell, { heal, crit }, at);
}
```

healBySpell's event gains `...(opts.tick ? { tick: true as const } : {})`, and stream.ts's heal event type gains `tick?: true`. In cast.ts
`tick`: `case PERIODIC_HEAL: healTick(world, caster, holder, held, p, at); return;` and AURAS_BUILT gains 8 (its comment: "PERIODIC_HEAL 8
(S3a1): auras.ts periodicOf, heal.ts healTick").

- [ ] **Step 5: The tick's procs**

In `src/engine/spells/procs.ts`: HIT gains `INTERNAL_HOT: 0x2000000` (PROC_EX_INTERNAL_HOT, SMH l.225), and:

```ts
/**
 * A HoT's tick (SAE l.6729–6735): DONE_PERIODIC on the caster, TAKEN_PERIODIC on the holder, phase HIT, PROC_EX_INTERNAL_HOT with
 * CRITICAL or NORMAL; the heal info (spell type HEAL for a heal above 0, U l.6613–6614). A heal absorb's ABSORB is not built.
 */
export function procPeriodicHeal(world: World, caster: Unit, holder: Unit, spell: SpellInfo, r: { heal: number; crit: boolean }, at: number): void {
  const base = { actor: caster, target: holder, spellTypeMask: r.heal > 0 ? TYPE.HEAL : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: HIT.INTERNAL_HOT | (r.crit ? HIT.CRITICAL : HIT.NORMAL), spell, school: spell.school, cast: null, damage: null, heal: r.heal, at };
  raise(world, { ...base, typeMask: P.DONE_PERIODIC }, { ...base, typeMask: P.TAKEN_PERIODIC });
}
```

procFlagsOf: a PERIODIC_HEAL aura adds DONE_PERIODIC to `done` and TAKEN_PERIODIC to `taken` (no TAKEN_DAMAGE).

- [ ] **Step 6: The script**

Create `src/engine/spells/scripts/druid.ts`:

```ts
// The Restoration Druid's AzerothCore scripts (spell_druid.cpp, D; enum DruidSpells l.31–105), by spell_script_names name (stage S3a).

import { auraScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { holds } from "./common.ts";

/** The Moonglade Regalia's 2P bonus (SPELL_DRUID_MOONGLADE_2P_BONUS, D l.47 enum): read it with `grep -n MOONGLADE spell_druid.cpp`. */
const MOONGLADE_2P_BONUS = 37288;

// -774 Rejuvenation (D l.1290–1342): with the Moonglade 2P bonus on the caster, 35 dodge rating on a player holder while it lasts
// (ApplyRatingMod l.1310, l.1323). The premade holds no Moonglade item: its check only.
auraScripts["spell_dru_rejuvenation_moonglade_2_set"] = {
  afterApply: {
    0: (world, holder, aura) => {
      const caster = world.units[aura.source];
      if (caster && holds(caster, MOONGLADE_2P_BONUS)) throw new Error(`${caster.name}: the Moonglade 2P bonus's dodge rating (D l.1305–1316) is not built`);
      void holder;
    },
  },
  casts: SCRIPT_CASTS.spell_dru_rejuvenation_moonglade_2_set,
};
```

(Read the enum value of SPELL_DRUID_MOONGLADE_2P_BONUS in D's enum before writing; the plan's 37288 is the Moonglade 2P "Dodge rating"
spell to confirm.) `scripts/casts.ts` gains `spell_dru_rejuvenation_moonglade_2_set: []` under a heading "The Restoration Druid's scripts
(spell_druid.cpp, D)". `scripts/index.ts` imports `./druid.ts`.

- [ ] **Step 7: Positivity and the kit**

POSITIVITY_CHECKED gains 48441 and 48443 with their note (PERIODIC_HEAL, HEAL on TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000; no
spell_custom_attr row: check). KITS["druid:healer"] = `[48378, 48441, 48443]`. Run `node tools/character-data.ts`.

- [ ] **Step 8: Run the tests**

Run: `node --test tests/engine-druid-hots.test.ts tests/engine-druid-targets.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 9: Stage**

`git add src/engine/spells/auras.ts src/engine/spells/cast.ts src/engine/spells/heal.ts src/engine/spells/procs.ts src/engine/stream.ts src/engine/spells/scripts/druid.ts src/engine/spells/scripts/index.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts tests/engine-druid-hots.test.ts`

---

### Task 5: Lifebloom: stacks, the bloom, the mana back, Gift of the Earthmother's GCD

Lifebloom 48451: PERIODIC_HEAL 53 every 1 s and a DUMMY 776, 9 s with Nature's Splendor (7 s in Spell.dbc), StackAmount 3. A recast adds a stack up to 3 (ModStackAmount SA
l.1083–1100); at 3 it refreshes (l.1101–1107) and SetStackAmount(3) recalculates both amounts with the caster's bonuses (SA l.1048–1078):
"the code wins" point 3. Each change: the HoT amount at apply × the stacks (SAE l.580); the tick timer resets (a HoT, SAE l.651–664).

spell_dru_lifebloom (-33763, D l.637–711), AfterEffectRemove on effect 1 (DUMMY), only for AURA_REMOVE_BY_EXPIRE (l.656–657):
- the bloom: healAmount = effect 1's amount (776 × the stacks, SAE l.580), SpellHealingBonusDone(target, 33778, healAmount, HEAL, 1, 0, stack)
  and SpellHealingBonusTaken(caster, 33778, …, HEAL, stack) (l.665–666), cast by the holder at itself as CastCustomSpell 33778 with that
  amount, triggered, the druid its original caster (l.679);
- the mana: ManaCostPercentage 28 × GetCreateMana × stack / 100 / 2 in int32 (l.669), halved with Aura of Despair (an error where held,
  l.670–671), CastCustomSpell(caster, 64372, &returnmana, triggered) (l.674): ENERGIZE of mana at the druid.
33778's EffectHeal adds no done or taken (SE l.1645: `m_spellInfo->Id != 33778`); SIC l.1256–1261 makes it DAMAGE_CLASS_MAGIC, SpellLevel 0,
family flags (0, 0x10, 0). The dispel's bloom (AfterDispel, D l.681–702) comes with dispels (S3a2 Task 15).

Gift of the Earthmother 51183 effect 1: SPELLMOD_GLOBAL_COOLDOWN −150 on Lifebloom (family flags [1] 0x10): gcdOf takes it before the
haste (S l.9283–9296), at least 1000 ms.

**Files:**
- Modify: `tools/character-data.ts` (SIC l.1256–1261 for 33778)
- Modify: `src/engine/spells/auras.ts` (checkAuraBuilt: a stacking HoT)
- Modify: `src/engine/spells/heal.ts` (launchHeal: 33778's case)
- Modify: `src/engine/spells/scripts/druid.ts`, `scripts/casts.ts`
- Modify: `src/engine/spells/procs.ts` (POSITIVITY_CHECKED: 48451, 33778, 64372)
- Modify: `src/engine/character/specs.ts` (KITS += 48451)
- Test: `tests/engine-druid-lifebloom.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-lifebloom.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSpeedOf, gcdOf } from "../src/engine/spells/damage.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { druidLab } from "./druid-helpers.ts";

const LIFEBLOOM = 48451, BLOOM = 33778, MANA_BACK = 64372;
const stackCasts = (n: number) => { let cast = 0; return (lab: { tank: { id: number } }) => (_w: unknown, _u: unknown) => (cast < n ? (cast++, { spell: LIFEBLOOM, target: lab.tank.id }) : null); };

test("Nature's Splendor: Lifebloom lasts 9 s (+2000 ms on [1] 0x10), 9 ticks of one stack", () => {
  const decide = stackCasts(1);
  const lab = druidLab((w, u) => decide(lab)(w, u), { enable: true });
  assert.equal(auraDurations(lab.druid, spellInfo(LIFEBLOOM)).max, 9000);
  run(lab.world, 12_000, lab.systems);
  assert.equal(casterState(lab.druid)!.heals.filter((h) => h.spell === LIFEBLOOM && h.tick).length, 9);
});

test("three Lifeblooms stack to 3; a fourth refreshes at 3 (SA l.1083–1107); the bloom heals for the stacks at expiry (D l.653–679)", () => {
  const decide = stackCasts(4);
  const lab = druidLab((w, u, at) => decide(lab)(w, u), { enable: true });
  const { world, druid, tank, systems } = lab;
  // Four casts on the GCD end by about 4 s; the last refresh's 9 s run out by about 13 s.
  run(world, 16_000, systems);
  const aurasOn = eventsOf(world.events, "aura").filter((e) => e.spell === LIFEBLOOM && e.on);
  assert.deepEqual(aurasOn.map((e) => e.stacks), [1, 2, 3]);
  const bloom = casterState(druid)!.heals.filter((h) => h.spell === BLOOM);
  assert.equal(bloom.length, 1);
  // The bloom's amount: 776 × 3 with SpellHealingBonusDone (stack 3) and Taken.
  const done = healingDone(druid, tank, spellInfo(BLOOM), 1, 776 * 3, undefined, { stack: 3 });
  const crit = bloom[0]!.crit;
  const base = healingTaken(druid, tank, spellInfo(BLOOM), done);
  assert.ok(bloom[0]!.heal === base || (crit && bloom[0]!.heal === base + Math.trunc(base / 2)));
});

test("the bloom gives back half the base cost per stack: 28 × 3496 × 3 / 100 / 2 (D l.669), as 64372's energize", () => {
  const decide = stackCasts(3);
  const lab = druidLab((w, u, at) => decide(lab)(w, u), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 15_000, systems);
  const back = eventsOf(world.events, "power").find((e) => e.spell === MANA_BACK)!;
  assert.equal(back.amount, Math.trunc(Math.trunc((28 * druid.sheet!.baseMana * 3) / 100) / 2));
});

test("no bloom when Lifebloom is cancelled or its holder dies (AURA_REMOVE_BY_EXPIRE only, D l.656–657)", () => {
  const decide = stackCasts(1);
  const lab = druidLab((w, u, at) => decide(lab)(w, u), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 3000, systems);
  const held = tank.auras.find((a) => a.spell === LIFEBLOOM)!;
  // A cancel (mode "cancel"): combat.ts removeAuraEntry.
  removeAuraEntry(world, tank, held, "cancel", world.time);
  run(world, 10_000, systems);
  assert.equal(casterState(druid)!.heals.filter((h) => h.spell === BLOOM).length, 0);
});

test("Gift of the Earthmother: Lifebloom's GCD 1500 − 150, then hasted, at least 1000 (S l.9283–9301)", () => {
  const { druid } = druidLab(() => null, { enable: true });
  const f = Math.fround;
  assert.equal(gcdOf(druid, spellInfo(LIFEBLOOM)), Math.max(1000, Math.trunc(f(f(1350) * castSpeedOf(druid)))));
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-lifebloom.test.ts`
Expected: FAIL: Lifebloom not in the kit; once in it, its script spell_dru_lifebloom is not built.

- [ ] **Step 3: The correction in the export**

In `tools/character-data.ts` CORRECTIONS, after the SIC l.1235–1254 row, in file order:

```ts
  // SIC l.1256–1261: Lifebloom's final bloom: SPELL_DAMAGE_CLASS_MAGIC, SpellLevel 0 (cast spells only), family flags (0, 0x10, 0).
  [[33778], (s) => { if (s.cast) { s.cast.dmgClass = 1; s.cast.spellLevel = 0; } s.familyFlags = [0, 0x10, 0]; }],
```

- [ ] **Step 4: A stacking HoT, and the bloom's heal**

In `auras.ts` checkAuraBuilt nothing changes (it refuses stacking PERIODIC_DAMAGE only). In applyAura, a stacking aura's refresh at the
top already recalculates `values`, resets non-DoT timers (periodicOf with `at`) and keeps `stacks` at the cap; add a test-backed comment
citing SA l.1101–1107 and SA l.1048–1078.

In `heal.ts` launchHeal, replace the 33778 part of the throw:

```ts
  // Lifebloom's bloom (SE l.1645): no done or taken here; its amount is the script's (CastCustomSpell's base point 0, D l.679), as is.
  if (e.effect === EFFECT.HEAL && spell.id === 33778) return target.alive ? Math.max(0, amounts?.[e.i] ?? 0) : 0;
```

(effectValue would add the roll of DieSides 1, `points + 0`: the amount stays as given; read effectValue: `basePoints` replaces `points`
with no extra roll for DieSides 1. Use effectValue for consistency: `effectValue(healer, spell, e, rng, ctx, amounts?.[e.i])`.)

- [ ] **Step 5: The script**

In `scripts/druid.ts`:

```ts
const LIFEBLOOM_FINAL_HEAL = 33778, LIFEBLOOM_ENERGIZE = 64372, AURA_OF_DESPAIR = [62692, 64848];

// -33763 Lifebloom (D l.637–711): AfterEffectRemove of effect 1 (DUMMY), on expiry only (l.656–657).
auraScripts["spell_dru_lifebloom"] = {
  afterRemove: {
    1: (world, holder, aura, mode, at) => {
      if (mode !== "expire") return;
      const caster = world.units[aura.source];
      const stack = aura.stacks ?? 1;
      let heal = aura.amounts?.[1] ?? 0;
      if (caster) {
        const bloom = spellInfo(LIFEBLOOM_FINAL_HEAL);
        heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack });
        heal = healingTaken(caster, holder, bloom, heal);
        // int32: ManaCostPercentage × GetCreateMana × stack / 100 / 2 (l.669).
        let mana = Math.trunc(Math.trunc(spellInfo(aura.spell).cast.manaCostPct * caster.sheet!.baseMana * stack / 100) / 2);
        if (AURA_OF_DESPAIR.some((id) => holds(caster, id))) throw new Error(`${caster.name}: Aura of Despair's halving (D l.670–671) is not built`);
        castTriggered(world, caster, caster, LIFEBLOOM_ENERGIZE, at, { amounts: { 0: mana } });
        void mana;
      }
      castTriggered(world, holder, holder, LIFEBLOOM_FINAL_HEAL, at, { amounts: { 0: heal }, ...(caster ? { originalCaster: caster.id } : {}) });
    },
  },
  casts: SCRIPT_CASTS.spell_dru_lifebloom,
};
```

(`castTriggered`'s `originalCaster` is TriggerOptions' field; the heal's healer in hitTarget is the original caster, so the bloom's threat
and heal log are the druid's, as `GetCasterGUID()` passed as the original caster at l.679. `let mana` becomes `const`.) `scripts/casts.ts`:
`spell_dru_lifebloom: [64372, 33778]` with its note (D l.674, l.679). Order: the energize first, then the heal, as l.674 then l.679.

The holder is a player: castTriggered at a player is new (an energize at the caster is Blood Boil's kind; a heal at a player self is
Death Strike's). ENERGIZE at a mana runner unit is built (cast.ts effectHit).

- [ ] **Step 6: Positivity and the kit**

POSITIVITY_CHECKED gains 48451 (PERIODIC_HEAL and DUMMY at 21), 33778 (HEAL at the caster 1) and 64372 (ENERGIZE at 1), with notes.
KITS["druid:healer"] += 48451. Run `node tools/character-data.ts`.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-druid-lifebloom.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 8: Stage**

`git add tools/character-data.ts src/engine/spells/auras.ts src/engine/spells/heal.ts src/engine/spells/scripts/druid.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/engine-druid-lifebloom.test.ts`

---

### Task 6: Swiftmend: the aura state, its heal, the consumption

Swiftmend 18562: TargetAuraState AURA_STATE_SWIFTMEND 15 (Spell.dbc field 21: read `node tools/spell-dump.ts 18562` and the export's
`auraStates`; expected [0, 15, 0, 0]). CheckTarget (SI l.1850–1851): the target must have the state, which a druid's Rejuvenation or
Regrowth sets (SpellInfo::GetAuraState SI l.2026–2027: family 7, flags [0] & 0x50), any caster's (not per caster, SharedDefines.h
l.1306–1307), unless the caster holds ABILITY_IGNORE_AURASTATE for it (U l.7469–7472; none in the premade: an error where held).

EffectHeal's case (SE l.1577–1635): the shortest-lasting Rejuvenation or Regrowth of the caster on the target, else of anyone; tickheal
= its amount × the aura caster's MOD_HEALING_DONE_PERCENT (int32), then SpellHealingBonusTaken(auraCaster, aura's spell, …, DOT) (l.1607–1612);
× 4 for Rejuvenation, 6 for Regrowth (l.1617–1623); + the effect's value (bp 0 + 1 → 1, as `addhealth = damage` l.1562); SPELLMOD_DAMAGE of
the caster (Genesis +5 %, l.1626–1628); without the Glyph of Swiftmend 54824 the aura goes (RemoveAura, AURA_REMOVE_BY_DEFAULT, l.1633–1635).
No done or taken for Swiftmend itself (the else-if chain, l.1644–1650).

**Files:**
- Modify: `src/engine/spells/data.ts` (AURA_STATE)
- Modify: `src/engine/spells/cast.ts` (checkEffects' aura-state guard; checkCast's target state)
- Modify: `src/engine/spells/castable.ts` (planCast: the target aura state, refusal "aura")
- Modify: `src/engine/spells/heal.ts` (launchHeal: Swiftmend's case)
- Modify: `src/engine/spells/procs.ts`, `src/engine/character/specs.ts` (KITS += 18562)
- Test: `tests/engine-druid-swiftmend.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-swiftmend.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { applyModF, auraProductF, OP } from "../src/engine/spells/mods.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, REGROWTH = 48443, SWIFTMEND = 18562, GLYPH = 54824;

test("Swiftmend needs AURA_STATE_SWIFTMEND on the target (SI l.1850–1851): refused without a Rejuvenation or Regrowth", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: SWIFTMEND, target: tank.id }, 0), "aura");
});

test("Swiftmend heals 4 Rejuvenation ticks (the tick × done percent, taken DOT), + 1, × Genesis's DAMAGE; the glyph keeps the HoT (SE l.1577–1635)", () => {
  const lab = druidLab(castSequence([{ spell: REJUVENATION, target: 1 }, { spell: SWIFTMEND, target: 1 }]), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 2000, systems);
  const held = tank.auras.find((a) => a.spell === REJUVENATION)!;
  const tick = healingTaken(druid, tank, spellInfo(REJUVENATION), Math.trunc(f(f(held.periodic!.amount) * auraProductF(druid, 136))), { kind: "dot" });
  const expected = Math.trunc(applyModF(druid, spellInfo(SWIFTMEND), OP.DAMAGE, 1 + tick * 4));
  const heal = casterState(druid)!.heals.find((h) => h.spell === SWIFTMEND)!;
  assert.ok(heal.heal === expected || (heal.crit && heal.heal === expected + Math.trunc(expected / 2)), `${heal.heal} vs ${expected}`);
  assert.ok(tank.auras.some((a) => a.spell === REJUVENATION), "the Glyph of Swiftmend keeps it");
});

test("without the glyph Swiftmend consumes the shortest of the caster's Rejuvenation and Regrowth (SE l.1583–1605, l.1633–1635)", () => {
  const full = druidSheet([]);
  const sheet = { ...full, auras: full.auras.filter((id) => id !== GLYPH), auraEffects: full.auraEffects.filter((e) => e.spell !== GLYPH) };
  const lab = druidLab(castSequence([{ spell: REGROWTH, target: 1 }, { spell: REJUVENATION, target: 1 }, { spell: SWIFTMEND, target: 1 }]), { enable: true, sheet });
  const { world, tank, systems } = lab;
  run(world, 6000, systems);
  // Regrowth (27 s from about 1.5 s) outlasts Rejuvenation (18 s from about 2.6 s): Rejuvenation goes, 4 ticks.
  assert.ok(!tank.auras.some((a) => a.spell === REJUVENATION));
  assert.ok(tank.auras.some((a) => a.spell === REGROWTH));
});
```

(The lab's tank id is 1: the druid is 0, Valdris 1, the mage 2, the dummy 3. castSequence's intents name their target. The third test
gives the lab a sheet without the glyph through `opts.sheet`, added in this task.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-swiftmend.test.ts`
Expected: FAIL: enableCaster's checkEffects throws "aura states 0, 15, 0, 0 (CheckCast S l.5997–6001) are not built in the runner".

- [ ] **Step 3: The aura state**

In `data.ts`: `export const AURA_STATE = { SWIFTMEND: 15 } as const;` (SharedDefines.h l.1295). In cast.ts checkEffects, the aura-state
guard lets through exactly `[0, 15, 0, 0]` (CasterAuraState, TargetAuraState, …: the export's order) and throws on any other. A helper
in cast.ts:

```ts
/**
 * Unit::HasAuraState(AURA_STATE_SWIFTMEND, spell, caster) (U l.7463–7487): ABILITY_IGNORE_AURASTATE of the caster for the spell is an error
 * (none built); the state is not per caster (SharedDefines.h l.1306–1307): any druid's Rejuvenation or Regrowth on the target sets it
 * (GetAuraState SI l.2026–2027: family 7, flags [0] & 0x50).
 */
export function hasSwiftmendState(caster: Unit, target: Unit): boolean {
  if (auraEffectsOf(caster).some((e) => e.aura === 262)) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE (U l.7469–7472) is not built`);
  return target.auras.some((a) => { const r = recordOf(a.spell); return !!r && r.family === 7 && (r.familyFlags[0] & 0x50) !== 0 && a.until > 0; });
}
```

(SPELL_AURA_ABILITY_IGNORE_AURASTATE is 262, SpellAuraDefines.h l.325.) planCast, after the target check and before
the range: `if (spell.cast.auraStates?.[1] === AURA_STATE.SWIFTMEND && !hasSwiftmendState(caster, target)) return "aura";` (CheckTarget
SI l.1850 runs inside CheckExplicitTarget's turn, S l.6109–6113, before the range at l.6252). checkCast (triggered) the same, returning false.

- [ ] **Step 4: The heal**

In heal.ts launchHeal, before the general path, the Swiftmend case:

```ts
  // Swiftmend (SE l.1577–1635), by its TargetAuraState.
  if (e.effect === EFFECT.HEAL && spell.cast.auraStates?.[1] === 15) {
    if (!target.alive) return 0;
    const value = effectValue(healer, spell, e, rng, ctx, amounts?.[e.i]);
    if (value < 0) return 0;
    const candidates = target.auras.filter((a) => { const r = recordOf(a.spell); return !!r && r.family === 7 && (r.familyFlags[0] & 0x50) !== 0 && a.periodic?.kind === 8; });
    const shortest = (list: Aura[]) => list.reduce<Aura | undefined>((m, a) => (!m || a.until < m.until ? a : m), undefined);
    const own = shortest(candidates.filter((a) => a.source === healer.id));
    const aura = own ?? shortest(candidates.filter((a) => a.source !== healer.id));
    // "has aurastate AURA_STATE_SWIFTMEND but no matching aura": nothing (l.1600–1604).
    if (!aura) return 0;
    const auraCaster = world.units[aura.source];
    let tick = aura.periodic!.amount;
    if (auraCaster) {
      tick = Math.trunc(f(f(tick) * f(auraProductF(auraCaster, MOD_HEALING_DONE_PERCENT))));
      tick = healingTaken(auraCaster, target, spellInfo(aura.spell), tick, { kind: "dot" });
    }
    const count = recordOf(aura.spell)!.familyFlags[0] & 0x10 ? 4 : 6;
    const heal = Math.trunc(applyModF(healer, spell, OP.DAMAGE, value + tick * count, ctx));
    if (!holds(healer, 54824)) removeAuraEntry(world, target, aura, "default", at);
    return heal;
  }
```

launchHeal needs `world` and `at`: its callers in cast.ts (launchDamage) pass them; the signature becomes
`launchHeal(world, healer, target, spell, e, rng, ctx, at, amounts?)`. The HEAL case's family-7 throw stays for the druid spells not built
(it now excepts Swiftmend's state and 33778).

- [ ] **Step 5: Positivity, the kit, the lab option**

POSITIVITY_CHECKED gains 18562 (HEAL at 21). KITS += 18562. druidLab gains `sheet?: Sheet` (used in place of druidSheet(keep)). Run
`node tools/character-data.ts`.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-druid-swiftmend.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 7: Stage**

`git add src/engine/spells/data.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/heal.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/druid-helpers.ts tests/engine-druid-swiftmend.test.ts`

---

### Task 7: Mana: costs, the five-second rule, Spirit regeneration, Innervate

Built already, checked here for the druid: the cost (damage.ts powerCostOf, SI l.2829–2915: ManaCost + CalculatePct(GetCreateMana,
ManaCostPercentage), the COST mods: Moonglow −9 %, Tree of Life's 5420 −20 % on Rejuvenation, Regrowth, Lifebloom and Wild Growth); the
five-second rule (TakePower S l.5566–5569, IsUnderLastManaUseEffect U l.13330–13333); the regeneration at every update (runner.ts
regenerate, P l.1886–1930) from the sheet's mp5Casting and mp5Resting (StatSystem.cpp l.939–971: sqrt(Int) × Spirit × the class ratio,
Intensity's MOD_MANA_REGEN_INTERRUPT 50 % while casting, Living Spirit's +15 % Spirit in the stats).

New: Innervate 29166's PERIODIC_ENERGIZE 24 (HandlePeriodicEnergizeAuraTick SAE l.6844–6876): a player holder needs the power as its
active one (l.6848–6849), alive with a maximum (l.6851–6852); max(amount, 0) (l.6865); SPELL_PERIODIC_AURA_LOG (the power event);
ModifyPower; the threat 0.5 × the gain forwarded without modifiers (l.6873). Its amount: spell_dru_innervate's DoEffectCalcAmount
(D l.618–633): int32(CalculatePct(the caster's GetCreateMana, amount) / GetTotalTicks), 225 % over 10 ticks.

**Files:**
- Modify: `src/engine/spells/auras.ts` (PERIODIC_KINDS += 24; DoEffectCalcAmount on a periodic energize)
- Modify: `src/engine/spells/cast.ts` (AURAS_BUILT += 24, tick's PERIODIC_ENERGIZE case)
- Modify: `src/engine/spells/scripts/druid.ts`, `scripts/casts.ts`, `src/engine/spells/procs.ts`, `specs.ts` (KITS += 29166)
- Test: `tests/engine-druid-mana.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-mana.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, INNERVATE = 29166;

test("Rejuvenation's cost: int32(3496 × 18 / 100) with the COST mods, Moonglow and Tree of Life's 5420 (SI l.2852, l.2891–2893)", () => {
  const { druid } = druidLab(() => null, { enable: true });
  assert.equal(druid.sheet!.baseMana, 3496);
  const base = Math.trunc(f(f(3496 * 18) / 100));
  assert.equal(powerCostOf(druid, spellInfo(REJUVENATION)), Math.trunc(applyModF(druid, spellInfo(REJUVENATION), OP.COST, base)));
});

test("the sheet's regeneration against the reference server: Intensity's 50 % while casting (fixture druid-healer)", () => {
  const fx = JSON.parse(readFileSync("tests/fixtures/sheets/druid-healer.json", "utf8"));
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: fx.buffs, enhancements: false });
  assert.ok(Math.abs(sheet.mp5Casting - fx.stats.mp5Casting) < 0.01, `${sheet.mp5Casting}`);
  assert.ok(Math.abs(sheet.mp5Resting - fx.stats.mp5Resting) < 0.01, `${sheet.mp5Resting}`);
});

test("the five-second rule: the casting rate for 5000 ms after a spend, then the resting rate, at every update (P l.1920–1928)", () => {
  const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
  const { world, druid, systems } = lab;
  run(world, 100, systems);
  const after = druid.power!;
  run(world, 4900, systems);
  const casting = druid.power! - after;
  const s = druid.sheet!;
  assert.ok(Math.abs(casting - s.mp5Casting / 5 * 4.9) <= 1, `${casting}`);
  run(world, 5000, systems);
  assert.ok(Math.abs(druid.power! - after - casting - s.mp5Resting / 5 * 5) <= 2 || druid.power === druid.maxPower);
});

test("Innervate: 225 % of the caster's base mana over 10 one-second ticks, int32 each (D l.623–628), at its holder", () => {
  const lab = druidLab(castOnce(INNERVATE, () => lab.druid), { enable: true });
  const { world, druid, systems } = lab;
  druid.power = 0;
  casterState(druid)!.lastSpend = 0;
  run(world, 11_000, systems);
  const ticks = eventsOf(world.events, "power").filter((e) => e.spell === INNERVATE);
  assert.equal(ticks.length, 10);
  assert.ok(ticks.every((e) => e.amount === Math.trunc(Math.trunc(f(f(3496 * 225) / 100)) / 10)));
});

test("Innervate at the mage: the druid's base mana's share; its threat 0.5 × the gain, forwarded without modifiers (SAE l.6873)", () => {
  const lab = druidLab(castOnce(INNERVATE, () => lab.mage), { enable: true });
  const { world, druid, mage, dummy, systems } = lab;
  // The mage on the runner too (a runner unit's mana: cast.ts's energize needs its power type), on the dummy's list.
  enableCaster(mage);
  mage.power = 0;
  addThreat(dummy, mage, 1, { ignoreModifiers: true });
  const before = dummy.threat[druid.id] ?? 0;
  run(world, 11_000, systems);
  const ticks = eventsOf(world.events, "power").filter((e) => e.spell === INNERVATE && e.unit === mage.id);
  assert.equal(ticks.length, 10);
  assert.ok(ticks.every((e) => e.amount === Math.trunc(Math.trunc(f(f(3496 * 225) / 100)) / 10)));
  // The energize ticks' threat (the mage's gain, never capped here) without modifiers, plus Innervate's SpellLevel 40 with them.
  const gained = ticks.reduce((a, e) => a + e.amount, 0);
  const expected = f(before + f(gained * 0.5) + threatOf(druid, spellInfo(INNERVATE), 40));
  assert.ok(Math.abs((dummy.threat[druid.id] ?? 0) - expected) < 1, `${dummy.threat[druid.id]} vs ${expected}`);
});
```

The file's imports add `enableCaster` from `../src/engine/spells/runner.ts`, `addThreat` from `../src/engine/combat.ts` and `threatOf`
from `../src/engine/spells/damage.ts`. The tick-by-tick threat sums in float; the tolerance of 1 covers the order of the additions,
which addThreat applies per tick.

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-mana.test.ts`
Expected: the cost and sheet tests PASS (built); Innervate FAILS (aura 24 not built; script not built).

- [ ] **Step 3: PERIODIC_ENERGIZE at apply**

In `auras.ts`: PERIODIC_KINDS gains 24; applyAura's DoEffectCalcAmount throw for periodic effects keeps PERIODIC_DAMAGE and PERIODIC_HEAL
only (their done bonuses are periodicOf's); for 24 the hook's result is the value (`values[i]`), and periodicOf's generic return
(`amount: value * stacks`) takes it.

- [ ] **Step 4: The energize tick**

In `cast.ts` tick:

```ts
    case PERIODIC_ENERGIZE: {
      // HandlePeriodicEnergizeAuraTick (SAE l.6844–6876): the misc's power, a player's active one (l.6848–6849: else nothing); alive with
      // a maximum (l.6851–6852); a permanent aura at full power nothing (l.6860–6862); max(amount, 0); the log (the power event, its
      // amount); ModifyPower up to the maximum; the threat 0.5 × the gain, forwarded without modifiers (l.6873).
      p.tick = (p.tick ?? 0) + 1;
      const e = spellInfo(held.spell).effects.find((x) => x.i === p.effect)!;
      const active = casterState(holder)?.powerType;
      if (holder.kind === "player" && active === undefined) throw new Error(`aura ${held.spell}: energize of ${holder.name}, which is not a runner caster, is not built`);
      if (e.misc !== active || !holder.alive || !holder.maxPower) return;
      if (held.until === Infinity && holder.power === holder.maxPower) return;
      const amount = Math.max(p.amount, 0);
      emit(world, { e: "power", source: caster.id, unit: holder.id, spell: held.spell, amount });
      const before = holder.power ?? 0;
      if (e.misc === POWER.RUNIC_POWER) modifyRunicPower(world, holder, amount, false); else holder.power = Math.min(holder.maxPower, before + amount);
      forwardAssistThreat(world, caster, holder, f((holder.power! - before) * 0.5), spellInfo(held.spell));
      return;
    }
```

AURAS_BUILT gains 24 with its comment.

- [ ] **Step 5: The script**

In `scripts/druid.ts`:

```ts
// 29166 Innervate (D l.618–633): DoEffectCalcAmount of effect 0, int32(CalculatePct(GetCreateMana, amount) / GetTotalTicks); 0 without a caster.
auraScripts["spell_dru_innervate"] = {
  calcAmount: { 0: ({ caster, spell, amount }) => Math.trunc(pctOf(caster.sheet!.baseMana, amount) / maxTicksOf(spellInfo(spell))) },
  casts: SCRIPT_CASTS.spell_dru_innervate,
};
```

pctOf is common.ts's CalculatePct (an integer T: CalculatePct<uint32>(GetCreatePowers, amount) returns uint32, then int32 of / ticks).
maxTicksOf: GetTotalTicks of the aura (SAE l.7094–7108: max duration / amplitude), exported from auras.ts as `totalTicksOf(spell, maxDuration)`:
10 for Innervate. casts.ts: `spell_dru_innervate: []`.

- [ ] **Step 6: Positivity, the kit, the last test**

POSITIVITY_CHECKED gains 29166 (PERIODIC_ENERGIZE at 21). KITS += 29166. Write the mage test of Step 1 in full (see its note). Run
`node tools/character-data.ts`.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-druid-mana.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 8: Stage**

`git add src/engine/spells/auras.ts src/engine/spells/cast.ts src/engine/spells/scripts/druid.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/engine-druid-mana.test.ts`

---

### Task 8: Healing threat, as AzerothCore splits it

Built in S2 for the DK's heals; checked here over the druid's: the heal's threat 0.5 × the gain (S l.2861–2865) and a HoT tick's
(SAE l.6701–6705) through ForwardThreatForAssistingMe (TM l.772–797, cast.ts forwardAssistThreat): split evenly over the creatures that
have the healed unit on their threat list, the controlled ones left out of the split and given 0; each share through
CalculateModifiedThreat (damage.ts threatOf: spell_threat's pct, SPELLMOD_THREAT, MOD_THREAT). Subtlety 17120 effect 0 is SPELLMOD_THREAT
−30 % on the druid's heals (its class mask, characters.json). HandleThreatSpells adds the spell's SpellLevel as flat threat, split over
the cast's unique targets (S l.5803–5832, threat.ts threatSpells), forwarded for a positive spell. Tree of Life has no threat modifier
(33891's and 34123's effects: none of MOD_THREAT; read with spell-dump).

No code is expected. If a test fails, the cause is found and fixed at its source, and the report names it.

**Files:**
- Test: `tests/engine-druid-threat.test.ts`

- [ ] **Step 1: Write the test**

Create `tests/engine-druid-threat.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { addThreat } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378;

test("a heal's threat is split over the two creatures that threaten Valdris: each 0.5 × gain / 2 with Subtlety, + SpellLevel 79 / 1 forwarded", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  const second = dummyModule.spawn(world, { x: 13, y: 2 }, Math.PI);
  second.ai["engaged"] = true;
  addThreat(second, tank, 500, { ignoreModifiers: true });
  run(world, 4000, systems);
  const gain = casterState(druid)!.heals.find((h) => h.spell === HEALING_TOUCH)!.gain;
  const spell = spellInfo(HEALING_TOUCH);
  // HandleThreatSpells first (S l.5803–5832): SpellLevel 79, one unique target, forwarded with the modifiers over two creatures.
  const level = threatOf(druid, spell, f(79 / 2));
  const heal = threatOf(druid, spell, f(f(gain * 0.5) / 2));
  for (const c of [dummy, second]) assert.ok(Math.abs((c.threat[druid.id] ?? 0) - f(level + heal)) < 0.01, `${c.threat[druid.id]}`);
  // Subtlety: −30 % (SPELLMOD_THREAT).
  assert.equal(threatOf(druid, spell, 100), f(70));
});

test("a controlled creature takes no share; it gets 0 and the druid on its list (TM l.779–797)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  const sheep = dummyModule.spawn(world, { x: 13, y: 2 }, Math.PI);
  addThreat(sheep, tank, 500, { ignoreModifiers: true });
  sheep.auras.push({ spell: 12826, until: 60_000, source: tank.id }); // a modelled Polymorph (mods.ts MODELLED_CONTROL)
  run(world, 4000, systems);
  assert.equal(sheep.threat[druid.id], 0);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});
```

(Check Subtlety's −30 against the data: `threatOf(druid, spell, 100)` is 100 × (1 − 0.30) through applyModF: f(70).)

- [ ] **Step 2: Run it**

Run: `node --test tests/engine-druid-threat.test.ts`
Expected: PASS. A failure is a bug at its source (forwardAssistThreat, threatSpells), fixed there and named in the report.

- [ ] **Step 3: Stage**

`npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`); then `git add tests/engine-druid-threat.test.ts` and any fix.

---

### Task 9: Raid subgroups and area auras: Tree of Life's 34123

34123 (Tree of Life's passive, HandleShapeshiftBoosts SAE l.1380–1381) is APPLY_AREA_AURA_RAID 65 of MOD_HEALING_PCT +6, radius 100 yd
(SpellRadius 12). UnitAura::FillTargetMap (SA l.2926–2985): the owner and every unit AnyGroupedUnitInObjectRangeCheck lets through (GN
l.1034–1059: in the raid for 65, in the party for 35, not hostile, alive, IsWithinDistInMap of the owner at the radius); the map is
rebuilt every UPDATE_TARGET_MAP_INTERVAL 500 ms (SA l.45, l.832–835) and at the aura's creation (SA l.599). A unit that left the map
loses its application at the next rebuild.

Here: a runner unit's sheet auras and held auras with an area effect (35, 65) own an area aura (`state.areaAuras`), whose applications are
aura entries on the other units: `{ spell, source: owner, since, until, area: owner }`. The owner's own effect is its sheet's (a passive)
or its held entry. Only runner units own them: Khaonan on the model keeps his sheet's 34123 for himself only, as before (golden).

A model unit holding a runner MOD_HEALING_PCT (the Tree aura) throws in combat.ts healTakenModifier today (checkNoRunnerAura). With a
runner druid in the raid every model heal would throw, so the models' heal step reads it, as modelHealingTaken does for a runner unit: the
smallest negative and the largest positive MOD_HEALING_PCT, AddPct (U l.9487–9499), × the modelled defensives' healing as before. No golden
run has a runner druid: identical.

Raid subgroups: AzerothCore's party is the raid subgroup (Group::SameSubGroup). The engine has none. `Unit.group` is set by scenario.ts
in the raid's order, five per group (Fable's decision 2, 25 Nov 2026); nothing reads it before Tranquility (S3a2 Task 13). recording.ts frameOf
(l.121) does not write `group`, so the frames, and golden, stay as they are.

**Files:**
- Modify: `src/engine/types.ts` (Unit.group, Aura.area)
- Modify: `src/engine/scenario.ts` (groups)
- Create: `src/engine/spells/areaAura.ts`
- Modify: `src/engine/spells/state.ts`, `runner.ts` (the 500 ms map, AREA_MAP's kind, enableCaster)
- Modify: `src/engine/combat.ts` (healTakenModifier; kill removes the dead owner's applications)
- Modify: `src/engine/spells/cast.ts` (checkEffects: 35 and 65 effects of a held aura)
- Test: `tests/engine-druid-area-aura.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-area-aura.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { heal } from "../src/engine/combat.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import { druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const TREE_AURA = 34123;

test("Tree of Life's 34123: the raid within 100 yd holds it from the first map (SA l.599), +6 % healing taken (GetMaxPositiveAuraModifier)", () => {
  const { world, druid, tank, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  for (const u of [tank, mage]) assert.ok(u.auras.some((a) => a.spell === TREE_AURA && a.source === druid.id), u.name);
  assert.equal(healingTaken(druid, mage, spellInfo(48378), 10_000), Math.trunc(f(10_000 * f(1.06))));
});

test("out of range at a map rebuild (every 500 ms, SA l.832–835), the application goes; back in range it comes again", () => {
  const { world, druid, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  mage.pos = { x: 0, y: 150 };
  run(world, 500, systems);
  assert.ok(!mage.auras.some((a) => a.spell === TREE_AURA));
  mage.pos = { x: 0, y: 8 };
  run(world, 500, systems);
  assert.ok(mage.auras.some((a) => a.spell === TREE_AURA && a.source === druid.id));
});

test("the owner's death takes its applications (RemoveAllAurasOnDeath, the area auras of a dead owner)", () => {
  const { world, druid, tank, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  kill(world, druid);
  assert.ok(!tank.auras.some((a) => a.spell === TREE_AURA));
});

test("a model heal on a model unit under the runner Tree aura: × 1.06 (the models' taken step reads it; U l.9487–9499)", () => {
  const { world, druid, mage, systems } = druidLab(() => null, { enable: true });
  run(world, 50, systems);
  mage.hp = 1000;
  heal(world, druid, mage, 0, 1000);
  assert.equal(mage.hp, 1000 + Math.round(1000 * Math.fround(1.06)));
});

test("raid subgroups: five per group in the raid's order (scenario.ts); every golden run's units have one", () => {
  const { world } = buildScenario({ playbook: goldenPlaybook(), start: "pull", difficulty: "10n", seed: 1 });
  const players = world.units.filter((u) => u.kind === "player");
  assert.deepEqual(players.map((u) => u.group), [1, 1, 1, 1, 1, 2, 2, 2, 2, 2]);
});
```

(Import `heal, kill` from `../src/engine/combat.ts`. In the fourth test the lab's mage is not a runner unit: heal() takes its model
branch. healTakenModifier's factor is `addPct(1, 6)` in float (mods.ts addPct): f(1.06); heal() rounds `amount × factor`, so the
assertion is `Math.round(1000 * Math.fround(1.06))`, which is 1060.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-area-aura.test.ts`
Expected: FAIL: no application; `group` undefined.

- [ ] **Step 3: The types and the groups**

types.ts: Unit gains `/** Its raid subgroup (Group::SubGroup), 1–8; absent outside a raid. */ group?: number;` and Aura gains
`/** An area aura's application (UnitAura::FillTargetMap SA l.2926–2985): the owner's unit id; the entry goes with the owner's map. */ area?: number;`.
scenario.ts, where the raid's players are made (l.88–92): `unit.group = Math.floor(index / 5) + 1` in the raid's order, with the comment
naming Fable's decision 2.

- [ ] **Step 4: areaAura.ts**

Create `src/engine/spells/areaAura.ts`:

```ts
// Unit-owned area auras (stage S3a1): APPLY_AREA_AURA_PARTY 35 and _RAID 65 of a runner unit's auras, its sheet's passive ones (Tree of
// Life's 34123, HandleShapeshiftBoosts SAE l.1380–1381) and the ones it holds (Tranquility's DUMMY, S3a2). UnitAura::FillTargetMap
// (SA l.2926–2985) with AnyGroupedUnitInObjectRangeCheck (GN l.1034–1059): in the raid (65) or the party (35, friendly.ts), not hostile,
// alive, within the radius of the owner (IsWithinDistInMap: the exact 3D distance at most the radius plus both object sizes, O l.1359–1362);
// rebuilt every UPDATE_TARGET_MAP_INTERVAL 500 ms (SA l.45, l.832–835) and at the aura's start (SA l.599). The owner holds its own effect
// (the sheet's passive or its entry); the others an application entry (Aura.area).
// Not built: the BANISHED state (SA l.2942), vehicles (GN l.1040), an area aura of a creature.

import type { Aura, Unit, World } from "../types.ts";
import { emit, inWorld } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { recordOf } from "./data.ts";
import { distSq } from "./reach.ts";
import { isInPartyWith, isInRaidWith } from "./friendly.ts";

const f = Math.fround;
export const UPDATE_TARGET_MAP_INTERVAL = 500;

/** An owned area aura: its spell, its effects' kind (35 or 65) and radius, the next map, and its applications by unit id. */
export interface OwnedArea { spell: number; raid: boolean; radius: number; mapAt: number; until: number }

/** The area effects of a spell (35, 65): their kind and their one radius; several radii or kinds are an error. */
export function areaOf(spell: number): { raid: boolean; radius: number } | null {
  const effects = (recordOf(spell)?.effects ?? []).filter((e) => e.effect === 35 || e.effect === 65);
  if (!effects.length) return null;
  if (new Set(effects.map((e) => `${e.effect}/${e.radius}`)).size !== 1) throw new Error(`spell ${spell}: area aura effects of different kinds or radii are not built`);
  return { raid: effects[0]!.effect === 65, radius: effects[0]!.radius };
}

/** UnitAura::UpdateTargetMap (SA l.2926–2985) of one owned area at `at`: applications on and off; the next rebuild 500 ms on. */
export function updateAreaTargets(world: World, owner: Unit, area: OwnedArea, at: number): void {
  area.mapAt = at + UPDATE_TARGET_MAP_INTERVAL;
  const inside = (u: Unit): boolean => u !== owner && u.alive && (area.raid ? isInRaidWith(owner, u) : isInPartyWith(owner, u))
    && distSq(owner, u) <= f(f(area.radius + f(owner.combatReach) + f(u.combatReach)) ** 2);
  for (const u of inWorld(world)) {
    const held = u.auras.find((a) => a.spell === area.spell && a.area === owner.id);
    if (inside(u) && !held) {
      u.auras.push({ spell: area.spell, until: area.until, source: owner.id, since: at, area: owner.id });
      emit(world, { e: "aura", unit: u.id, spell: area.spell, on: true, source: owner.id });
    } else if (!inside(u) && held) removeAuraEntry(world, u, held, "default", at);
  }
}

/** The owner's area applications go (its death, its aura's end): each entry with mode `mode`. */
export function removeAreaApplications(world: World, owner: Unit, spell: number | null, at: number): void {
  for (const u of inWorld(world)) for (const a of [...u.auras]) if (a.area === owner.id && (spell === null || a.spell === spell)) removeAuraEntry(world, u, a, "default", at);
}
```

(Check the IsWithinDistInMap rule in O before writing: `grep -n "bool WorldObject::IsWithinDistInMap" -A 6 Object.cpp` and _IsWithinDist; use
its exact form, 3D with the heights when the room has a floor, as area.ts pointDistSq does.)

- [ ] **Step 5: The runner and the removals**

- state.ts CasterState gains `areaAuras: OwnedArea[]`. runner.ts enableCaster: for each sheet aura with `areaOf(id)`, an OwnedArea
  `{ spell: id, …, mapAt: at, until: Infinity }`.
- runner.ts spellRunner offers each OwnedArea's `mapAt` as kind AREA_MAP (seq 3 × AREA_SEQ + index) to `updateAreaTargets`, for a living owner.
- combat.ts kill: after the runner's death sweep, `removeAreaApplications(world, unit, null, world.time)` through a castHooks slot
  (`castHooks.leaveOwnedAreas`), so that combat.ts does not import areaAura.ts. A dead holder's application goes with the dead holder's auras
  as any (the existing sweep).
- combat.ts healTakenModifier:

```ts
export function healTakenModifier(unit: Unit): number {
  // A runner MOD_HEALING_PCT on a model unit (an area application of a runner druid's Tree aura, S3a1 Task 9): SpellHealingBonusTaken's
  // part that needs no spell (U l.9487–9499), the smallest negative then the largest positive, AddPct, as spells/heal.ts modelHealingTaken.
  const runner = unit.auras.filter((a) => a.since !== undefined).flatMap((a) => (recordOf(a.spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_HEALING_PCT).map((e) => heldAmount(a, e)));
  let factor = 1;
  const lo = Math.min(0, ...runner), hi = Math.max(0, ...runner);
  if (lo) factor = addPct(factor, lo);
  if (hi) factor = addPct(factor, hi);
  for (const aura of unit.auras) { if (aura.since !== undefined) continue; const d = defensiveOfAura(aura.spell), healing = d && MODEL_DEFENSIVES[d.spell]?.healing; if (healing) factor *= 1 + healing / 100; }
  return factor;
}
```

  (The checkNoRunnerAura call for "heal" goes; for a model unit with a model defensive's healing and the Tree aura both, AzerothCore takes
  the larger positive only: the modelled defensive is [I] and multiplies, an open point named in runner.ts's list, S3a2 Task 20.)

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-druid-area-aura.test.ts`
Expected: PASS. Then `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).

- [ ] **Step 7: Stage**

`git add src/engine/types.ts src/engine/scenario.ts src/engine/spells/areaAura.ts src/engine/spells/state.ts src/engine/spells/runner.ts src/engine/combat.ts src/engine/spells/hooks.ts src/engine/spells/cast.ts tests/engine-druid-area-aura.test.ts`

---

## Continued in part 2

Tasks 10–20, the self-review notes, Fable's decisions and the handover notes for S3c1: `docs/superpowers/plans/2026-11-25-resto-druid-s3a2.md`.
