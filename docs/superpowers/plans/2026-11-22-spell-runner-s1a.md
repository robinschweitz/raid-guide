# Spell Runner S1a (data and runner core) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A generic, data-driven spell runner in the engine that casts the Fire Mage's damage spells exactly as AzerothCore does: cast time, GCD, mana, travel time, hit, crit, partial resists, direct and periodic damage, threat. No bot uses it yet.

**Architecture:** Spells are Spell.dbc records plus AzerothCore's `spell_bonus_data` and `spell_threat`, exported by `tools/character-data.ts` into `src/generated/characters.json`. The runner lives in `src/engine/spells/`:
- `data.ts`: typed records;
- `mods.ts`: spell modifiers and aura sums;
- `rolls.ts`: hit, crit and resist;
- `damage.ts`: effect value, damage done and taken, crit damage, threat;
- `runner.ts`: casts, missiles, periodic ticks, mana and a decider callback, with millisecond times inside the 50 ms step.

A unit casts only once the runner has been enabled for it. In S1a nobody is enabled, so the 36 reference runs stay identical.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random stream (`src/engine/rng.ts unitRng`).

**Spec:** `docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md`. S1 is split into four plans:
- **S1a (this one):** data and runner core.
- **S1b:** procs and the mage's scripts (Ignite, Hot Streak, Living Bomb's explosion, Improved Scorch, Master of Elements, Evocation) and the reference capture against Paritymag.
- **S1c:** rotations, `decide()`, the trace and the Fire Mage bot.
- **S1d:** the target dummy, the meter by spell and the Rotation tab with the full editor.

**Rules for every task:**
- Behaviour comes from AzerothCore's source in `.pb-build/src/server/game/`. Cite file and line in comments (abbreviations used below: U = `Entities/Unit/Unit.cpp`, O = `Entities/Object/Object.cpp`, S = `Spells/Spell.cpp`, SI = `Spells/SpellInfo.cpp`, SAE = `Spells/Auras/SpellAuraEffects.cpp`, SA = `Spells/Auras/SpellAuras.cpp`, P = `Entities/Player/Player.cpp`, TM = `Combat/ThreatManager.cpp`).
- Comments and docs are in English.
- Some test expectations name a talent's or glyph's number (for example Burning Soul −20 % threat, Playing with Fire +3 %). These were written from the premade's talent list without running the data. The rule each test checks never changes. If the data contradicts a named number, the expectation follows the data; note the change in the task's report.
- Do not commit; the owner commits (AGENTS.md). Where a step below says "Stage", run `git add` on the files named.
- Run tests with `node --test <file>`. The whole suite: `npm test`. Types: `npx tsc --noEmit -p .`. The reference runs: `node tools/golden.ts` must print `all 36 runs identical` after every task.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/specs.ts` (modify) | `KITS`: each spec's castable spells |
| `tools/character-data.ts` (modify) | export the kit spells' cast fields, the effects' die sides, bonus multipliers and points per level, `spellBonus`, `spellThreat` |
| `src/engine/character/sheet.ts` (modify) | expose `baseMana` and the active aura effects (`auraEffects`); fix `modded` to AzerothCore's formula |
| `src/engine/spells/data.ts` (create) | typed spell records, the kit check (unknown effect or aura type is an error), constants |
| `src/engine/spells/mods.ts` (create) | `applyMod` (Player::ApplySpellMod), the unit's aura effects, sums and products by aura type |
| `src/engine/spells/rolls.ts` (create) | miss chance, crit chance, resist table and the rolls |
| `src/engine/spells/damage.ts` (create) | effect value, damage done, damage taken, crit damage, threat, cast time, power cost |
| `src/engine/spells/runner.ts` (create) | caster state, `startCast`, the `spellRunner(decide)` system |
| `src/engine/types.ts` (modify) | `Aura.periodic` |
| `src/engine/stream.ts` (modify) | damage event `crit`, `resisted`, `tick`; the `miss` event |
| `src/engine/combat.ts` (modify) | `dealDamage` passes the damage event's extra fields |
| `src/engine/scenario.ts` (modify) | the runner in the system list, with a decider that never casts |
| `tests/engine-spell-data.test.ts` (create) | the exported records |
| `tests/engine-spell-mods.test.ts` (create) | `applyMod` and the fixed `modded` |
| `tests/engine-spell-rolls.test.ts` (create) | hit, crit, resist |
| `tests/engine-spell-damage.test.ts` (create) | value, done, taken, crit damage, cast time, cost |
| `tests/engine-spell-runner.test.ts` (create) | casting, GCD, missiles, ticks, mana, threat, determinism |

---

### Task 1: The kit and its data

**Files:**
- Modify: `src/engine/character/specs.ts` (end of file)
- Modify: `tools/character-data.ts:209-268`
- Test: `tests/engine-spell-data.test.ts`

- [ ] **Step 1: Add the kit to specs.ts**

Append to `src/engine/character/specs.ts`:

```ts
/**
 * Each spec's castable spells for the spell runner (stage S1, docs/superpowers/specs/
 * 2026-11-22-spell-runner-s1-design.md), at their level-80 ranks, plus the spells they trigger. The
 * Fire Mage: Fireball 42833, Pyroblast 42891, Scorch 42859, Fire Blast 42873, Living Bomb 55360 and its
 * explosion 55362 (the ranks spell_bonus_data names). Other specs get theirs in S2–S4.
 */
export const KITS: Readonly<Record<string, readonly number[]>> = {
  "mage:ranged": [42833, 42891, 42859, 42873, 55360, 55362],
};
```

- [ ] **Step 2: Write the failing data test**

Create `tests/engine-spell-data.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };

// The kit spells' records as tools/character-data.ts exports them (Spell.dbc 3.3.5a 12340 and
// acore_world's spell_bonus_data, spell_threat).
const D = data as unknown as {
  spells: Record<string, { name: string; school: number; effects: { effect: number; aura: number; points: number; dieSides: number; amplitude: number; bonusMultiplier: number }[];
    cast?: { castTime: number; gcd: number; gcdCategory: number; duration: number; powerType: number; manaCostPct: number; range: number; speed: number; dmgClass: number } }>;
  spellBonus: Record<string, { direct: number; dot: number }>;
};

test("Fireball 42833: 3.5 s, the GCD's category 133, fire, magic, a missile, school damage and a periodic part", () => {
  const s = D.spells[42833]!;
  assert.equal(s.name, "Fireball");
  assert.equal(s.school, 4);
  assert.equal(s.cast!.castTime, 3500);
  assert.equal(s.cast!.gcd, 1500);
  assert.equal(s.cast!.gcdCategory, 133);
  assert.equal(s.cast!.dmgClass, 1);
  assert.equal(s.cast!.powerType, 0);
  assert.ok(s.cast!.manaCostPct > 0);
  assert.ok(s.cast!.speed > 0);
  assert.equal(s.effects[0]!.effect, 2);
  assert.ok(s.effects[0]!.dieSides > 1);
  assert.equal(s.effects[1]!.effect, 6);
  assert.equal(s.effects[1]!.aura, 3);
});

test("the kit's spell_bonus_data rows: Fireball 1.0, Pyroblast 1.15 / 0.05, Living Bomb 0.2 per tick, its explosion 0.4", () => {
  assert.deepEqual([D.spellBonus[42833]!.direct, D.spellBonus[42891]!.direct, D.spellBonus[42891]!.dot, D.spellBonus[55360]!.dot, D.spellBonus[55362]!.direct], [1, 1.15, 0.05, 0.2, 0.4]);
});

test("every kit spell has its cast record and a name", () => {
  for (const id of [42833, 42891, 42859, 42873, 55360, 55362]) {
    assert.ok(D.spells[id]?.cast, `cast record of ${id}`);
    assert.ok(D.spells[id]!.name.length > 0, `name of ${id}`);
  }
  assert.deepEqual([42891, 42859, 42873, 55360].map((id) => D.spells[id]!.name), ["Pyroblast", "Scorch", "Fire Blast", "Living Bomb"]);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-data.test.ts`
Expected: FAIL. `cast` is undefined, and `spellBonus` is undefined.

- [ ] **Step 4: Export the kit's fields in tools/character-data.ts**

1. In the import from `../src/engine/character/specs.ts`, add `KITS`.
2. After the line `for (const def of Object.values(SPECS)) for (const id of def.self) spellIds.add(id);`, add:

```ts
// The kits' spells (stage S1): their cast fields too.
const kitIds = new Set(Object.values(KITS).flat());
for (const id of kitIds) spellIds.add(id);
```

3. Replace the `SpellOut` interface's `effects` line and add `cast`:

```ts
  /** `i`: the effect's index (0–2), which spell modifiers name (SPELLMOD_EFFECT1/2/3). `points` is the
   * smallest value (BasePoints + 1 when DieSides > 0); a roll adds 0 … dieSides − 1 (SpellEffectInfo::CalcValue). */
  effects: { i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number; misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number] }[];
  /** A kit spell's cast fields (stage S1); absent for passive spells. */
  cast?: { castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
    powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[]; baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number };
```

4. Extend the Spell.dbc comment above `const spellDbc = dbc("Spell.dbc");` with the new fields:

```ts
// For the kits (S1): 1 Category, 5–11 AttributesEx1–7, 28 CastingTimeIndex (SpellCastTimes.dbc 1: ms),
// 29 RecoveryTime, 30 CategoryRecoveryTime, 37 maxLevel, 38 baseLevel, 39 spellLevel, 40 DurationIndex
// (SpellDuration.dbc 1 base, 3 max), 41 powerType, 42 manaCost, 46 rangeIndex (SpellRange.dbc 3: max
// hostile), 47 speed, 49 StackAmount, 77–79 EffectRealPointsPerLevel, 86–88 EffectImplicitTargetA, 204
// ManaCostPercentage, 205 StartRecoveryCategory, 206 StartRecoveryTime, 213 DmgClass, 229–231
// EffectBonusMultiplier.
```

5. Replace the `effects.push(...)` line in the Spell.dbc loop:

```ts
    effects.push({ i: e, effect: u(71 + e), aura: u(95 + e), points: i32(80 + e) + (i32(74 + e) > 0 ? 1 : 0), dieSides: i32(74 + e), perLevel: spellDbc.f32(row, 77 + e),
      bonusMultiplier: spellDbc.f32(row, 229 + e), target: u(86 + e), misc: i32(110 + e), miscB: i32(113 + e), trigger: u(116 + e), amplitude: u(98 + e), classMask: [u(122 + 3 * e), u(123 + 3 * e), u(124 + 3 * e)] });
```

6. After `spells[id] = { … };` in the same loop, add:

```ts
  if (kitIds.has(id)) {
    const cast = castTimes.row(u(28)), duration = durations.row(u(40)), range = spellRanges.row(u(46));
    spells[id]!.cast = {
      castTime: cast === undefined ? 0 : castTimes.i32(cast, 1), recovery: u(29), categoryRecovery: u(30), category: u(1), gcdCategory: u(205), gcd: u(206),
      duration: duration === undefined ? 0 : durations.i32(duration, 1), maxDuration: duration === undefined ? 0 : durations.i32(duration, 3),
      powerType: i32(41), manaCost: u(42), manaCostPct: u(204), range: range === undefined ? 0 : spellRanges.f32(range, 3), speed: spellDbc.f32(row, 47),
      dmgClass: u(213), attributesEx: [5, 6, 7, 8, 9, 10, 11].map(u), baseLevel: u(38), spellLevel: u(39), maxLevel: u(37), stackAmount: u(49),
    };
  }
```

7. Before the loop, next to `const spellDbc = dbc("Spell.dbc");`, add:

```ts
const castTimes = dbc("SpellCastTimes.dbc"), durations = dbc("SpellDuration.dbc"), spellRanges = dbc("SpellRange.dbc");
```

8. In the `spell_dbc` fallback, give each effect the new fields: replace `amplitude: n(8 + 7 * i), classMask` with `amplitude: n(8 + 7 * i), dieSides: n(5 + 7 * i), perLevel: 0, bonusMultiplier: 1, target: 0, classMask`.

9. After the line `for (const id of spellIds) if (!spells[id]) throw …`, add:

```ts
// AzerothCore's coefficients and threat for the kits (U l.8628–8660: spell_bonus_data before the
// effect's BonusMultiplier; TM l.716–727: spell_threat's pctMod).
const kitList = [...kitIds].join(",");
const spellBonus: Record<number, { direct: number; dot: number; ap: number; apDot: number }> = {};
for (const [entry, direct, dot, ap, apDot] of query(`SELECT entry, direct_bonus, dot_bonus, ap_bonus, ap_dot_bonus FROM spell_bonus_data WHERE entry IN (${kitList})`))
  spellBonus[Number(entry)] = { direct: Number(direct), dot: Number(dot), ap: Number(ap), apDot: Number(apDot) };
const spellThreat: Record<number, number> = {};
for (const [entry, pct] of query(`SELECT entry, pctMod FROM spell_threat WHERE entry IN (${kitList})`)) spellThreat[Number(entry)] = Number(pct);
```

10. Add `spellBonus, spellThreat` to the object written by `writeFileSync` (after `enhancements`), and add `spell_bonus_data, spell_threat` to its `source` text.

- [ ] **Step 5: Regenerate and run the test**

Run: `node tools/character-data.ts` and then `node --test tests/engine-spell-data.test.ts`
Expected: the tool prints `wrote src/generated/characters.json: …`, and all three tests PASS.

If a name differs (for example the client calls 42873 something else), the kit's id is wrong. Look it up in `spell_bonus_data`'s `comments` column and fix `KITS`; never fix the test.

- [ ] **Step 6: Check nothing else moved**

Run: `node --test tests/engine-sheet-parity.test.ts tests/engine-sheet.test.ts` and `node tools/golden.ts`
Expected: all pass, and `all 36 runs identical`.

- [ ] **Step 7: Stage**

`git add src/engine/character/specs.ts tools/character-data.ts tests/engine-spell-data.test.ts`

---

### Task 2: Spell modifiers as AzerothCore applies them; the sheet's aura effects

AzerothCore's `Player::ApplySpellMod` (P l.10035–10115) works as follows:
- **Flat mods** add up into `totalflat`. A THREAT flat mod is divided by 100.
- **Percent mods** are skipped when the base is 0. On DAMAGE and DOT they multiply (`totalmul *= (100 + v) / 100`); on every other op they add (`totalmul += v / 100`).
- **The result:** for CASTING_TIME, DURATION and COST it is `(base + flat) × mul`, or 0 when `base + flat ≤ 0`. For every other op it is `base × mul + flat`.
- **CASTING_TIME and COST:** mods are skipped once the running value is ≤ 0.

A mod affects a spell when `SpellInfo::IsAffectedBySpellMod` (SI l.1338–1370) holds:
- the spell is not SPELL_ATTR3_IGNORE_CASTER_MODIFIERS, which is AttributesEx3 0x20000000 (DURATION is exempt from this check);
- and `IsAffected(mod spell's family, mod mask)` holds: a family of 0 affects every spell; otherwise the families must match, and a non-zero mask must meet the spell's family flags.

S0's `modded` in `sheet.ts` uses `(base + flat) × (1 + Σpct)` for every op and skips family-0 mods. Both differ from the above; this task fixes them at their source.

**Files:**
- Create: `src/engine/spells/data.ts`
- Create: `src/engine/spells/mods.ts`
- Modify: `src/engine/character/sheet.ts` (the `modded` function, the `Sheet` interface, the return object)
- Test: `tests/engine-spell-mods.test.ts`

- [ ] **Step 1: Write data.ts**

Create `src/engine/spells/data.ts`:

```ts
// The spell runner's records (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md):
// Spell.dbc as tools/character-data.ts exports it, AzerothCore's spell_bonus_data and spell_threat.

import data from "../../generated/characters.json" with { type: "json" };

export interface EffectData {
  i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number; bonusMultiplier: number; target: number;
  misc: number; miscB: number; trigger: number; amplitude: number; classMask: [number, number, number];
}
export interface CastData {
  castTime: number; recovery: number; categoryRecovery: number; category: number; gcdCategory: number; gcd: number; duration: number; maxDuration: number;
  powerType: number; manaCost: number; manaCostPct: number; range: number; speed: number; dmgClass: number; attributesEx: number[];
  baseLevel: number; spellLevel: number; maxLevel: number; stackAmount: number;
}
export interface SpellRecord {
  name: string; rank: string; attributes: number; family: number; familyFlags: [number, number, number]; school: number; effects: EffectData[]; cast?: CastData;
}
/** A castable spell: its record with its cast fields, and its id. */
export type SpellInfo = SpellRecord & { id: number; cast: CastData };

const D = data as unknown as { spells: Record<string, SpellRecord>; spellBonus: Record<string, { direct: number; dot: number; ap: number; apDot: number }>; spellThreat: Record<string, number> };

/** SpellEffects (SharedDefines.h). */
export const EFFECT = { SCHOOL_DAMAGE: 2, DUMMY: 3, APPLY_AURA: 6, TRIGGER_SPELL: 64 } as const;
/** SpellDmgClass. */
export const DMG_CLASS = { NONE: 0, MAGIC: 1, MELEE: 2, RANGED: 3 } as const;
/** Attribute bits read by the runner, by AttributesEx index (attributesEx[0] is AttributesEx1). */
export const ATTR = {
  /** AttributesEx2 0x20000000 SPELL_ATTR2_CANT_CRIT. */
  CANT_CRIT: { ex: 2, bit: 0x20000000 },
  /** AttributesEx3 0x00040000 SPELL_ATTR3_ALWAYS_HIT. */
  ALWAYS_HIT: { ex: 3, bit: 0x00040000 },
  /** AttributesEx3 0x20000000 SPELL_ATTR3_IGNORE_CASTER_MODIFIERS. */
  IGNORE_CASTER_MODIFIERS: { ex: 3, bit: 0x20000000 },
  /** AttributesEx5 0x00002000 SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC. */
  HASTE_AFFECTS_PERIODIC: { ex: 5, bit: 0x00002000 },
} as const;

export const hasAttr = (spell: SpellInfo, attr: { ex: number; bit: number }): boolean => ((spell.cast.attributesEx[attr.ex - 1] ?? 0) & attr.bit) !== 0;

/** A spell's record, or undefined when characters.json does not carry it (a boss's spell). */
export const recordOf = (id: number): SpellRecord | undefined => D.spells[id];

/** A castable spell; an error when it is not a kit spell (run node tools/character-data.ts). */
export function spellInfo(id: number): SpellInfo {
  const record = D.spells[id];
  if (!record?.cast) throw new Error(`spell ${id} is not a kit spell in characters.json (src/engine/character/specs.ts KITS, then node tools/character-data.ts)`);
  return { ...record, id, cast: record.cast };
}

/** spell_bonus_data's row (U l.8628–8660), if any. */
export const bonusOf = (id: number): { direct: number; dot: number } | undefined => D.spellBonus[id];
/** spell_threat's pctMod (TM l.721–723), 1 without a row. */
export const threatPctOf = (id: number): number => D.spellThreat[id] ?? 1;
```

Check the attribute bits against `.pb-build/src/server/game/Miscellaneous/SharedDefines.h` (`SPELL_ATTR2_CANT_CRIT`, `SPELL_ATTR3_ALWAYS_HIT`, `SPELL_ATTR3_IGNORE_CASTER_MODIFIERS`, `SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC`) and correct a wrong value before going on. The SharedDefines value wins over this plan.

- [ ] **Step 2: Write the failing mods test**

Create `tests/engine-spell-mods.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMod, OP } from "../src/engine/spells/mods.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Unit } from "../src/engine/types.ts";

const mage = (): Unit => ({ id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7,
  hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {},
  sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });

test("cast time: (3500 + Improved Fireball's −500) × 1 (P l.10109: CASTING_TIME is (base + flat) × mul)", () => {
  assert.equal(applyMod(mage(), spellInfo(42833), OP.CASTING_TIME, 3500), 3000);
});

test("bonus multiplier: 1.0 × 1 + Empowered Fire's 15 % as 0.15 when the caller works in percent (U l.8664–8668)", () => {
  assert.equal(applyMod(mage(), spellInfo(42833), OP.BONUS_MULTIPLIER, 100), 115);
});

test("damage percent mods multiply (P l.10088–10089): Fire Power 10 % × Spell Impact 6 % on Fireball", () => {
  assert.ok(Math.abs(applyMod(mage(), spellInfo(42833), OP.DAMAGE, 1000) - 1000 * 1.1 * 1.06) < 1e-6);
});

test("a percent mod on a base of 0 does nothing (P l.10075)", () => {
  assert.equal(applyMod(mage(), spellInfo(42833), OP.DAMAGE, 0), 0);
});
```

These expectations name the Fire Mage's premade talents: Improved Fireball 12341 (−500 cast time), Empowered Fire 31658 (+15 bonus multiplier), Fire Power 12400 (+10 % damage), Spell Impact 12469 (+6 % damage). If a test fails, check first that each talent's class mask covers Fireball's family flags (`node -e` on `src/generated/characters.json`). The rule in this task stays as AzerothCore has it; correct only an expectation the talent data contradicts, and say which in the step's notes.

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-mods.test.ts`
Expected: FAIL with `Cannot find module …/spells/mods.ts`.

- [ ] **Step 4: Expose the sheet's active aura effects and base mana**

In `src/engine/character/sheet.ts`:

1. In `interface Sheet`, after `auras: number[];`, add:

```ts
  /** The active passive auras' effects with their amounts after spell modifiers (the runner's talent and buff source). */
  auraEffects: { spell: number; i: number; aura: number; amount: number; misc: number; miscB: number }[];
  /** The class's base mana at its level (GetCreateMana): a percentage power cost's base (SI l.2840–2846). */
  baseMana: number;
```

2. In `sheetOf`, change the `effects` array's element type and its push to carry `i`:

```ts
  const effects: { aura: number; amount: number; misc: number; miscB: number; spell: number; i: number }[] = [];
```

and in the push, add `i: e.i` to the object. If the Heart of the Wild push builds an effect too, give it `i: e.i` as well.

3. In the returned object, add `auraEffects: effects.map(({ spell, i, aura, amount, misc, miscB }) => ({ spell, i, aura, amount, misc, miscB })), baseMana: klass.mana,`.

- [ ] **Step 5: Write mods.ts**

Create `src/engine/spells/mods.ts`:

```ts
// Spell modifiers and aura sums for the spell runner: AzerothCore's Player::ApplySpellMod (P l.10035–10115)
// and SpellInfo::IsAffectedBySpellMod (SI l.1338–1370), and the Unit::GetTotalAuraModifier family over a
// unit's auras: its sheet's passive ones (talents, glyphs, raid buffs: Sheet.auraEffects) and the ones it
// holds in the fight (Unit.auras, each effect at its base points).

import type { Unit } from "../types.ts";
import { ATTR, hasAttr, recordOf, type SpellInfo } from "./data.ts";

/** SpellModOp (SpellDefines.h l.82–114). */
export const OP = {
  DAMAGE: 0, DURATION: 1, THREAT: 2, EFFECT1: 3, RANGE: 5, CRITICAL_CHANCE: 7, ALL_EFFECTS: 8, CASTING_TIME: 10, COOLDOWN: 11, EFFECT2: 12,
  COST: 14, CRIT_DAMAGE_BONUS: 15, RESIST_MISS_CHANCE: 16, ACTIVATION_TIME: 19, GLOBAL_COOLDOWN: 21, DOT: 22, EFFECT3: 23, BONUS_MULTIPLIER: 24,
} as const;

/** AuraType numbers the runner reads (SpellAuraDefines.h). */
export const AURA = {
  PERIODIC_DAMAGE: 3, DUMMY: 4, MOD_THREAT: 10, PROC_TRIGGER_SPELL: 42, MOD_SPELL_HIT_CHANCE: 55, MOD_SPELL_CRIT_CHANCE: 57,
  MOD_SPELL_CRIT_CHANCE_SCHOOL: 71, MOD_POWER_COST_SCHOOL_PCT: 72, MOD_POWER_COST_SCHOOL: 73, MOD_DAMAGE_PERCENT_DONE: 79,
  MOD_DAMAGE_PERCENT_TAKEN: 87, ADD_FLAT_MODIFIER: 107, ADD_PCT_MODIFIER: 108, OVERRIDE_CLASS_SCRIPTS: 112, MOD_CRIT_DAMAGE_BONUS: 163,
  MOD_ATTACKER_SPELL_CRIT_CHANCE: 179, MOD_ATTACKER_SPELL_HIT_CHANCE: 186, MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE: 197,
  MOD_INCREASES_SPELL_PCT_TO_HIT: 199, MOD_DAMAGE_FROM_CASTER: 271, ABILITY_PERIODIC_CRIT: 286, MOD_CRIT_CHANCE_FOR_CASTER: 308,
} as const;

/** One aura effect on a unit, with what the rules need of its spell. */
export interface AuraEffectView { spell: number; aura: number; amount: number; misc: number; miscB: number; source: number; family: number; classMask: [number, number, number] }

/**
 * A unit's aura effects: its sheet's passive ones (amounts after spell modifiers) and the auras it holds
 * (each effect at its base points; an aura whose spell characters.json does not carry, a boss's
 * mechanic, has none of the effects these rules read).
 */
export function auraEffectsOf(unit: Unit): AuraEffectView[] {
  const out: AuraEffectView[] = [];
  for (const e of unit.sheet?.auraEffects ?? []) {
    const record = recordOf(e.spell);
    out.push({ ...e, source: unit.id, family: record?.family ?? 0, classMask: record?.effects.find((x) => x.i === e.i)?.classMask ?? [0, 0, 0] });
  }
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    if (!record) continue;
    for (const e of record.effects) if (e.effect === 6 && e.aura) out.push({ spell: aura.spell, aura: e.aura, amount: e.points, misc: e.misc, miscB: e.miscB, source: aura.source, family: record.family, classMask: e.classMask });
  }
  return out;
}

/** Sum of the amounts of one aura type that pass the filter (Unit::GetTotalAuraModifier). */
export const auraSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)).reduce((a, e) => a + e.amount, 0);

/** Product of (100 + amount) / 100 of one aura type (Unit::GetTotalAuraMultiplier). */
export const auraProduct = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)).reduce((a, e) => a * (100 + e.amount) / 100, 1);

/** SpellInfo::IsAffected (SI l.1338–1350): family 0 affects all; else the family and, when set, the mask. */
export function isAffected(spell: { family: number; familyFlags: [number, number, number] }, family: number, mask: [number, number, number]): boolean {
  if (!family) return true;
  if (family !== spell.family) return false;
  if ((mask[0] | mask[1] | mask[2]) && !((mask[0] & spell.familyFlags[0]) | (mask[1] & spell.familyFlags[1]) | (mask[2] & spell.familyFlags[2]))) return false;
  return true;
}

/** Player::ApplySpellMod (P l.10035–10115) of the unit's ADD_FLAT/PCT_MODIFIER auras on one op. */
export function applyMod(unit: Unit, spell: SpellInfo, op: number, base: number): number {
  if (op !== OP.DURATION && hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return base;
  let flat = 0, mul = 1;
  for (const e of auraEffectsOf(unit)) {
    if ((e.aura !== 107 && e.aura !== 108) || e.misc !== op || !isAffected(spell, e.family, e.classMask)) continue;
    if ((op === OP.CASTING_TIME || op === OP.COST) && (base + flat) * mul <= 0) continue;
    if (e.aura === 107) flat += op === OP.THREAT ? Math.trunc(e.amount / 100) : e.amount;
    else {
      if (base === 0 || mul === 0) continue;
      if (op === OP.DAMAGE || op === OP.DOT) mul *= (100 + e.amount) / 100; else mul += e.amount / 100;
    }
  }
  if (op === OP.CASTING_TIME || op === OP.DURATION || op === OP.COST) return base + flat > 0 ? (base + flat) * mul : 0;
  return base * mul + flat;
}
```

- [ ] **Step 6: Fix S0's `modded` the same way**

In `src/engine/character/sheet.ts`, replace the body of `modded`'s inner `apply` and its use with:

```ts
    // Player::ApplySpellMod (P l.10035–10115): percent mods add up (DAMAGE and DOT multiply; not used
    // here), the result is base × mul + flat; a mod of family 0 affects every spell (SI l.1338–1350).
    const apply = (op: number, value: number) => {
      let flat = 0, mul = 1;
      for (const { family, e } of mods) {
        if (e.misc !== op) continue;
        if (family && family !== s.family) continue;
        const mask = e.classMask;
        if (family && (mask[0] | mask[1] | mask[2]) && !((mask[0] & s.familyFlags[0]) | (mask[1] & s.familyFlags[1]) | (mask[2] & s.familyFlags[2]))) continue;
        if (e.aura === 107) flat += e.points; else if (value !== 0) mul += e.points / 100;
      }
      return value * mul + flat;
    };
    return Math.trunc(apply([3, 12, 23][index] ?? -1, apply(8, amount)));
```

Keep the existing doc comment of `modded`, but correct its formula text to `base × (1 + Σpct) + flat`.

- [ ] **Step 7: Run the tests**

Run: `node --test tests/engine-spell-mods.test.ts tests/engine-sheet-parity.test.ts tests/engine-sheet.test.ts`
Expected: all PASS. The parity tests must still pass.

If a parity test fails, the S0 change altered a passive aura. Find it (print the amounts before and after for the failing spec) and report it before going on; do not weaken the rule.

Then run `node tools/golden.ts`. Expected: `all 36 runs identical`. If the hashes change, the sheet changed; stop and report it.

- [ ] **Step 8: Stage**

`git add src/engine/spells/data.ts src/engine/spells/mods.ts src/engine/character/sheet.ts tests/engine-spell-mods.test.ts`

---

### Task 3: Hit, crit and resist

**Files:**
- Create: `src/engine/spells/rolls.ts`
- Test: `tests/engine-spell-rolls.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-spell-rolls.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { critChance, missChance, resistTable, rollResist } from "../src/engine/spells/rolls.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { createRng } from "../src/engine/rng.ts";
import type { Unit } from "../src/engine/types.ts";

const base = { pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" as const }, threat: [], auras: [], cast: null, swingAt: 0, ai: {} };
const mage = (): Unit => ({ ...base, id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
const boss = (level = 83): Unit => ({ ...base, id: 1, kind: "boss", name: "Dummy", level });

test("miss against a level-83 creature: 94 − (3 − 2) × 11 = 83 % base, + the sheet's spell hit, in hundredths (O l.3566–3611)", () => {
  const m = mage();
  const hit = Math.min(10000, Math.max(100, 8300 + Math.trunc(m.sheet!.spellHit * 100)));
  // The Fire Mage's premade has Arcane Focus (+3 % hit to arcane spells only), so Fireball gets none of it.
  assert.equal(missChance(m, boss(), spellInfo(42833)), 10000 - hit);
});

test("miss against a level-80 creature: 96 % base (levelDiff < 3)", () => {
  const m = mage();
  assert.equal(missChance(m, boss(80), spellInfo(42833)), 10000 - Math.min(10000, 9600 + Math.trunc(m.sheet!.spellHit * 100)));
});

test("crit against a level-83 creature: the sheet's fire crit + spell mods − 2.1 (U l.9111–9115)", () => {
  const m = mage();
  const at80 = critChance(m, boss(80), spellInfo(42833));
  const at83 = critChance(m, boss(83), spellInfo(42833));
  assert.ok(Math.abs(at80 - at83 - 2.1) < 1e-9);
  assert.ok(at80 > m.sheet!.spellCrit, "World in Flames and the Glyph of Fireball add crit to Fireball");
});

test("resist table at level 80 against 83: 15 / (15 + 400) average; 0, 10, 20 % weighted 1 − 7.5a, 5a, 2.5a (U l.2306–2389)", () => {
  const a = 15 / 415;
  const table = resistTable(80, 83, 0);
  assert.ok(Math.abs(table[0]! - (1 - 7.5 * a)) < 1e-6);
  assert.ok(Math.abs(table[1]! - 5 * a) < 1e-6);
  assert.ok(Math.abs(table[2]! - 2.5 * a) < 1e-6);
  assert.equal(table.slice(3).reduce((x, y) => x + y, 0), 0);
});

test("resist over many rolls averages about 3.6 % of the damage", () => {
  const rng = createRng(7);
  let resisted = 0;
  for (let i = 0; i < 20000; i++) resisted += rollResist(rng, 1000, 80, 83, 0);
  assert.ok(Math.abs(resisted / 20000 / 1000 - 15 / 415) < 0.003);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-spell-rolls.test.ts`
Expected: FAIL with `Cannot find module …/spells/rolls.ts`.

- [ ] **Step 3: Write rolls.ts**

Create `src/engine/spells/rolls.ts`:

```ts
// The spell's rolls against its target: hit (WorldObject::MagicSpellHitResult, O l.3541–3660), crit
// (Unit::SpellDoneCritChance U l.8892–8980, SpellTakenCritChance U l.8982–9180), partial resists
// (Unit::GetEffectiveResistChance U l.2306–2342, CalcAbsorbResist U l.2344–2389). The player's rolls use
// its own random stream (rng.ts unitRng).

import type { Unit } from "../types.ts";
import { next, type Rng } from "../rng.ts";
import { ATTR, DMG_CLASS, hasAttr, type SpellInfo } from "./data.ts";
import { applyMod, auraSum, AURA, OP } from "./mods.ts";

/**
 * The chance to miss in hundredths of a percent (O l.3566–3633): a level-based hit chance, the spell
 * mod RESIST_MISS_CHANCE, the caster's MOD_INCREASES_SPELL_PCT_TO_HIT and the victim's
 * MOD_ATTACKER_SPELL_HIT_CHANCE by school, times 100, plus the caster's spell hit (rating and
 * MOD_SPELL_HIT_CHANCE, m_modSpellHitChance), clamped to 100–10000. Rate.MissChanceMultiplier is the
 * reference server's: 11 against creatures, 7 against players.
 */
export function missChance(caster: Unit, victim: Unit, spell: SpellInfo): number {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return 0;
  const levelDiff = victim.level - caster.level;
  const multiplier = victim.kind === "player" ? 7 : 11;
  let modHit = levelDiff < 3 ? 96 - levelDiff : 94 - (levelDiff - 2) * multiplier;
  modHit = Math.trunc(applyMod(caster, spell, OP.RESIST_MISS_CHANCE, modHit));
  modHit += auraSum(caster, AURA.MOD_INCREASES_SPELL_PCT_TO_HIT, (e) => (e.misc & spell.school) !== 0);
  modHit += auraSum(victim, AURA.MOD_ATTACKER_SPELL_HIT_CHANCE, (e) => (e.misc & spell.school) !== 0);
  // m_modSpellHitChance: the rating's share (the sheet's spellHit) and the MOD_SPELL_HIT_CHANCE auras the
  // unit holds in the fight (the sheet's passive ones are in spellHit's rating only, so they count here).
  const spellHit = (caster.sheet?.spellHit ?? 0) + auraSum(caster, AURA.MOD_SPELL_HIT_CHANCE);
  const hit = Math.min(10000, Math.max(100, modHit * 100 + Math.trunc(spellHit * 100)));
  return 10000 - hit;
}

/** The hit roll: irand(1, 10000) < the miss chance is a miss (O l.3629–3633). */
export const rollMiss = (rng: Rng, chance: number): boolean => 1 + Math.floor(next(rng) * 10000) < chance;

/**
 * The crit chance in percent against the victim (U l.8892–9180), for a magic spell of a player: the
 * sheet's spell crit of the spell's school (PLAYER_SPELL_CRIT_PERCENTAGE1 + school; the parity check
 * reads the fire school's), plus the crit auras the caster holds in the fight, then the spell mod
 * CRITICAL_CHANCE; on the victim its ATTACKER_SPELL_CRIT_CHANCE auras, a creature's level penalty
 * (2: −0.3, 3+: −2.1 − 0.7 per level beyond 3), CRIT_CHANCE_FOR_CASTER from this caster and
 * ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE.
 */
export function critChance(caster: Unit, victim: Unit, spell: SpellInfo): number {
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  if (spell.cast.dmgClass !== DMG_CLASS.MAGIC) throw new Error(`spell ${spell.id}: crit of damage class ${spell.cast.dmgClass} is not built yet`);
  if (spell.school & 1) return 0;
  const inFight = (aura: number) => caster.auras.length === 0 ? 0 : auraSum({ ...caster, sheet: undefined }, aura, (e) => aura === AURA.MOD_SPELL_CRIT_CHANCE || (e.misc & spell.school) !== 0);
  let chance = (caster.sheet?.spellCrit ?? 0) + inFight(AURA.MOD_SPELL_CRIT_CHANCE) + inFight(AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL);
  chance = applyMod(caster, spell, OP.CRITICAL_CHANCE, chance);
  chance += auraSum(victim, AURA.MOD_ATTACKER_SPELL_CRIT_CHANCE, (e) => (e.misc & spell.school) !== 0);
  if (victim.kind !== "player") {
    const diff = victim.level - caster.level;
    if (diff === 2) chance -= 0.3; else if (diff >= 3) chance -= 2.1 + (diff - 3) * 0.7;
  }
  chance += auraSum(victim, AURA.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === caster.id);
  chance += auraSum(victim, AURA.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE);
  return chance;
}

/** roll_chance_f: rand_chance() < chance, rand_chance in [0, 100) (S l.8760). */
export const rollChance = (rng: Rng, chance: number): boolean => next(rng) * 100 < Math.max(0, chance);

/**
 * The resist steps' weights, 0 % to 100 % in tenths (U l.2306–2367): the average resist is the victim's
 * resistance plus 5 per level it has above the caster, over that plus the caster level's constant
 * (150 + (L − 60)(L − 67.5) above 60: 400 at 80), at most 0.75.
 */
export function resistTable(casterLevel: number, victimLevel: number, resistance: number): number[] {
  const resist = Math.max(resistance, 0) + Math.max((victimLevel - casterLevel) * 5, 0);
  const L = casterLevel;
  const constant = L > 60 ? 150 + (L - 60) * (L - 67.5) : L > 20 ? 50 + (L - 20) * 2.5 : 50;
  const average = Math.min(resist / (resist + constant), 0.75);
  const p = Array.from({ length: 11 }, (_, i) => Math.max(0, 0.5 - 2.5 * Math.abs(0.1 * i - average)));
  if (average <= 0.1) { p[0] = 1 - 7.5 * average; p[1] = 5 * average; p[2] = 2.5 * average; }
  return p;
}

/** The damage resisted (U l.2369–2378): a step from the table, damage × step / 10 in whole points. */
export function rollResist(rng: Rng, damage: number, casterLevel: number, victimLevel: number, resistance: number): number {
  const p = resistTable(casterLevel, victimLevel, resistance);
  const r = next(rng);
  let i = 0, sum = p[0]!;
  while (r >= sum && i < 10) sum += p[++i]!;
  return Math.trunc((damage * i) / 10);
}
```

The resist path ignores four things, with reasons:
- **Penetration:** the victim's resistance comes from the creature, and the units carry none yet (0). Spell penetration (`GetSpellPenetrationItemMod`) is not on the sheet; the Fire Mage's gear has none.
- **Holy and physical:** U l.2357 skips resists for spells with the physical bit and for holy against players. The runner's spells are fire.
- **Binary spells:** they never get a partial resist (SPELL_ATTR0_CU_BINARY_SPELL). Every fire spell of the kit has a school-damage or periodic-damage effect, so none is binary (SpellMgr.cpp l.3440–3492).
- **Absorbs:** none.

Write these four as a comment above `rollResist`.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-spell-rolls.test.ts`
Expected: all PASS.

If the crit test's second assertion fails, look up whether World in Flames (12350, op 7 flat +6) and the Glyph of Fireball (56368) reach Fireball by class mask. If they do not, replace that assertion with the one the data supports and note it in the step.

- [ ] **Step 5: Stage**

`git add src/engine/spells/rolls.ts tests/engine-spell-rolls.test.ts`

---

### Task 4: Damage, cast time, cost and threat

**Files:**
- Create: `src/engine/spells/damage.ts`
- Test: `tests/engine-spell-damage.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-spell-damage.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { castTimeOf, critDamage, damageDone, damageTaken, gcdOf, powerCostOf, threatOf, effectValue } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyMod, OP } from "../src/engine/spells/mods.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { createRng } from "../src/engine/rng.ts";
import type { Unit } from "../src/engine/types.ts";

const base = { pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7, hp: 1000000, maxHp: 1000000, alive: true, target: null, move: { kind: "none" as const }, threat: [], auras: [], cast: null, swingAt: 0, ai: {} };
const mage = (): Unit => ({ ...base, id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
const boss = (): Unit => ({ ...base, id: 1, kind: "boss", name: "Dummy", level: 83 });

test("Fireball's value: points … points + dieSides − 1 (SI CalcValue)", () => {
  const s = spellInfo(42833), e = s.effects[0]!, rng = createRng(1);
  for (let i = 0; i < 200; i++) {
    const v = effectValue(mage(), s, e, rng);
    assert.ok(v >= e.points && v <= e.points + e.dieSides - 1, String(v));
  }
});

test("damage done (U l.8536–8708): (value + SP × coefficient × bonus-multiplier mod) × done mods, then the DAMAGE spell mod", () => {
  const m = mage(), s = spellInfo(42833);
  const coefficient = applyMod(m, s, OP.BONUS_MULTIPLIER, 1.0 * 100) / 100;
  const fromPower = Math.trunc(m.sheet!.spellPower * coefficient);
  // Playing with Fire: MOD_DAMAGE_PERCENT_DONE +3 % on all magic schools; Molten Fury only below 35 %.
  const expected = Math.trunc(applyMod(m, s, OP.DAMAGE, (1000 + fromPower) * 1.03));
  assert.equal(damageDone(m, boss(), s, 0, 1000, "direct"), expected);
});

test("Molten Fury: +12 % below 35 % health (U l.8281–8287)", () => {
  const m = mage(), s = spellInfo(42833), low = { ...boss(), hp: 300000 };
  assert.ok(Math.abs(damageDone(m, low, s, 0, 1000, "direct") / damageDone(m, boss(), s, 0, 1000, "direct") - 1.12) < 0.002);
});

test("damage taken on a dummy without auras is the damage (U l.8710–8800)", () => {
  assert.equal(damageTaken(mage(), boss(), spellInfo(42833), 5000, "direct"), 5000);
});

test("crit damage: +50 % for a magic spell, then Burnout's CRIT_DAMAGE_BONUS +50 % on the bonus part (U l.9200–9226)", () => {
  const m = mage(), s = spellInfo(42833);
  const bonus = Math.trunc(applyMod(m, s, OP.CRIT_DAMAGE_BONUS, 2000 + Math.trunc(2000 / 2) - 2000));
  assert.equal(critDamage(m, boss(), s, 2000), bonus + 2000);
});

test("cast time: (3500 − 500) × the cast speed, whole ms (SI l.2778–2788, O l.3502–3530)", () => {
  const m = mage(), speed = 1 / (1 + m.sheet!.spellHaste / 100);
  assert.equal(castTimeOf(m, spellInfo(42833)), Math.trunc(3000 * speed));
});

test("GCD: 1500 × the cast speed for category 133, at least 1000 (S l.9264–9305)", () => {
  const m = mage(), speed = 1 / (1 + m.sheet!.spellHaste / 100);
  assert.equal(gcdOf(m, spellInfo(42833)), Math.max(1000, Math.trunc(1500 * speed)));
});

test("power cost: base mana × percentage, then the COST spell mod (SI l.2829–2915)", () => {
  const m = mage(), s = spellInfo(42833);
  const cost = Math.max(0, Math.trunc(applyMod(m, s, OP.COST, Math.trunc((m.sheet!.baseMana * s.cast.manaCostPct) / 100) + s.cast.manaCost)));
  assert.equal(powerCostOf(m, s), cost);
});

test("threat: damage × spell_threat × the THREAT mod × MOD_THREAT by school (TM l.716–760): Burning Soul −20 % fire", () => {
  const m = mage(), s = spellInfo(42833);
  assert.ok(Math.abs(threatOf(m, s, 1000) - applyMod(m, s, OP.THREAT, 1000) * 0.8) < 1e-6);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-spell-damage.test.ts`
Expected: FAIL with `Cannot find module …/spells/damage.ts`.

- [ ] **Step 3: Write damage.ts**

Create `src/engine/spells/damage.ts`:

```ts
// The spell's numbers: an effect's value (SpellEffectInfo::CalcValue, SI), damage done (Unit::SpellDamageBonusDone
// U l.8536–8708 with SpellPctDamageModsDone U l.8208–8534), damage taken (SpellDamageBonusTaken U l.8710–8800),
// crit damage (SpellCriticalDamageBonus U l.9200–9226), cast time (SpellInfo::CalcCastTime SI l.2778–2788 and
// WorldObject::ModSpellCastTime O l.3502–3530), the GCD (Spell::TriggerGlobalCooldown S l.9264–9305), the
// power cost (SpellInfo::CalcPowerCost SI l.2829–2915) and threat (ThreatManager::CalculateModifiedThreat
// TM l.716–760).

import type { Unit } from "../types.ts";
import { range, type Rng } from "../rng.ts";
import { bonusOf, DMG_CLASS, threatPctOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyMod, auraProduct, auraSum, auraEffectsOf, AURA, isAffected, OP } from "./mods.ts";

/** The cast speed (UNIT_MOD_CAST_SPEED): each haste source divides it by (100 + v) / 100 (U l.13129–13163); the sheet's spell haste is their product. */
export const castSpeedOf = (unit: Unit): number => 1 / (1 + (unit.sheet?.spellHaste ?? 0) / 100);

/**
 * An effect's value (SpellEffectInfo::CalcValue): base points, points per level between the spell's
 * levels, a roll of 1 … DieSides (exported `points` already holds the +1), then the effect modifiers
 * (Unit::ApplyEffectModifiers: ALL_EFFECTS, then EFFECT1/2/3).
 */
export function effectValue(caster: Unit, spell: SpellInfo, e: EffectData, rng: Rng): number {
  let value = e.points;
  if (e.perLevel) {
    let level = caster.level;
    if (spell.cast.maxLevel > 0 && level > spell.cast.maxLevel) level = spell.cast.maxLevel;
    else if (level < spell.cast.baseLevel) level = spell.cast.baseLevel;
    value += Math.trunc((level - Math.max(spell.cast.baseLevel, spell.cast.spellLevel)) * e.perLevel);
  }
  if (e.dieSides > 1) value += range(rng, 0, e.dieSides - 1);
  value = applyMod(caster, spell, OP.ALL_EFFECTS, value);
  return applyMod(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][e.i]!, value);
}

/**
 * SpellPctDamageModsDone (U l.8208–8534) for a player: MOD_DAMAGE_PERCENT_DONE by school, and Molten
 * Fury (OVERRIDE_CLASS_SCRIPTS 4919/4920, +amount % against a target below 35 % health, U l.8281–8287).
 * Not built, as no S1 spell meets them: MOD_DAMAGE_DONE_VERSUS (creature types), _VERSUS_AURASTATE,
 * the other classes' scripted cases, Torment the Weak (needs a snared target, U l.8424–8428).
 */
function pctDone(caster: Unit, victim: Unit, spell: SpellInfo): number {
  let mod = auraProduct(caster, AURA.MOD_DAMAGE_PERCENT_DONE, (e) => (e.misc & spell.school) !== 0);
  for (const e of auraEffectsOf(caster)) if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && (e.misc === 4919 || e.misc === 4920) && victim.hp < victim.maxHp * 0.35) mod *= (100 + e.amount) / 100;
  return mod;
}

/**
 * Damage done (U l.8536–8708): the coefficient is spell_bonus_data's (direct or DoT) when the spell has
 * a row, else the effect's BonusMultiplier; it takes the BONUS_MULTIPLIER spell mod in percent; the
 * spell power share is whole points; (value + share) × the done mods, then the DAMAGE or DOT spell mod.
 * The level penalty (CalculateLevelPenalty) is 1 for every kit spell (all above level 20).
 */
export function damageDone(caster: Unit, victim: Unit, spell: SpellInfo, index: number, value: number, kind: "direct" | "dot", stack = 1): number {
  const row = bonusOf(spell.id);
  let coefficient = row ? (kind === "dot" ? row.dot : row.direct) : spell.effects.find((e) => e.i === index)?.bonusMultiplier ?? 0;
  let total = 0;
  const power = caster.sheet?.spellPower ?? 0;
  if (coefficient && power) {
    coefficient = applyMod(caster, spell, OP.BONUS_MULTIPLIER, coefficient * 100) / 100;
    total += Math.trunc(power * coefficient * stack);
  }
  const damage = applyMod(caster, spell, kind === "dot" ? OP.DOT : OP.DAMAGE, (value + total) * pctDone(caster, victim, spell));
  return Math.max(0, Math.trunc(damage));
}

/**
 * Damage taken (U l.8710–8800): MOD_DAMAGE_PERCENT_TAKEN by school and MOD_DAMAGE_FROM_CASTER from
 * this caster. Not built: mechanic damage taken, SpellBaseDamageBonusTaken (no S1 target has them).
 */
export function damageTaken(caster: Unit, victim: Unit, spell: SpellInfo, damage: number, _kind: "direct" | "dot"): number {
  let mod = auraProduct(victim, AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & spell.school) !== 0);
  mod *= auraProduct(victim, AURA.MOD_DAMAGE_FROM_CASTER, (e) => e.source === caster.id && isAffected(spell, e.family, e.classMask));
  return Math.max(0, Math.trunc(damage * mod));
}

/** Crit damage (U l.9200–9226): +50 % (integer half) for magic, the CRIT_DAMAGE_BONUS auras by school, then the spell mod on the bonus part. */
export function critDamage(caster: Unit, _victim: Unit, spell: SpellInfo, damage: number): number {
  let bonus = damage + (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED ? damage : Math.trunc(damage / 2));
  const mod = auraSum(caster, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0);
  if (bonus !== 0 && mod !== 0) bonus += Math.trunc((bonus * mod) / 100);
  bonus -= damage;
  bonus = Math.trunc(applyMod(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus));
  return bonus + damage;
}

/** Cast time in whole ms: the base, the CASTING_TIME spell mod, then × the cast speed for magic spells. */
export function castTimeOf(caster: Unit, spell: SpellInfo): number {
  let time = Math.trunc(applyMod(caster, spell, OP.CASTING_TIME, spell.cast.castTime));
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC) time = Math.trunc(time * castSpeedOf(caster));
  return Math.max(0, time);
}

/** The GCD: StartRecoveryTime with the GLOBAL_COOLDOWN mod; hasted for category 133 at 1500 for non-melee, non-ranged; 1000–1500. */
export function gcdOf(caster: Unit, spell: SpellInfo): number {
  let gcd = spell.cast.gcd;
  if (!gcd) return 0;
  if (gcd >= 1000 && gcd <= 1500) {
    gcd = Math.trunc(applyMod(caster, spell, OP.GLOBAL_COOLDOWN, gcd));
    if (spell.cast.gcdCategory === 133 && spell.cast.gcd === 1500 && spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.RANGED)
      gcd = Math.trunc(gcd * castSpeedOf(caster));
    gcd = Math.min(1500, Math.max(1000, gcd));
  }
  return gcd;
}

/** The spell's cooldown: the larger of RecoveryTime and CategoryRecoveryTime (SI GetRecoveryTime), with the COOLDOWN mod. */
export const cooldownOf = (caster: Unit, spell: SpellInfo): number => Math.max(0, Math.trunc(applyMod(caster, spell, OP.COOLDOWN, Math.max(spell.cast.recovery, spell.cast.categoryRecovery))));

/** The mana cost: flat + base mana × percentage, MOD_POWER_COST_SCHOOL, the COST mod, × (1 + MOD_POWER_COST_SCHOOL_PCT). */
export function powerCostOf(caster: Unit, spell: SpellInfo): number {
  let cost = spell.cast.manaCost;
  if (spell.cast.manaCostPct) cost += Math.trunc(((caster.sheet?.baseMana ?? 0) * spell.cast.manaCostPct) / 100);
  cost += auraSum(caster, AURA.MOD_POWER_COST_SCHOOL, (e) => (e.misc & spell.school) !== 0);
  cost = Math.trunc(applyMod(caster, spell, OP.COST, cost));
  cost = Math.trunc(cost * (1 + auraSum(caster, AURA.MOD_POWER_COST_SCHOOL_PCT, (e) => (e.misc & spell.school) !== 0) / 100));
  return Math.max(0, cost);
}

/** Threat of damage: × spell_threat's pctMod, the THREAT spell mod, × the caster's MOD_THREAT by school (TM l.716–760). */
export function threatOf(caster: Unit, spell: SpellInfo, damage: number): number {
  const threat = applyMod(caster, spell, OP.THREAT, damage * threatPctOf(spell.id));
  return threat * auraProduct(caster, AURA.MOD_THREAT, (e) => (e.misc & spell.school) !== 0);
}
```

Before running, read TM l.729–760 and confirm that a single-school spell's threat takes `_singleSchoolModifiers[school]` from the caster's MOD_THREAT auras of that school (multiplied). If AzerothCore adds those modifiers instead of multiplying them, change `threatOf` to match and cite the line.

Then read SI l.2895–2915 and confirm the order: `UNIT_FIELD_POWER_COST_MODIFIER`, then the COST spell mod, then `× (1 + POWER_COST_MULTIPLIER)`. If the order differs, follow the code.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/engine-spell-damage.test.ts`
Expected: all PASS.

The threat test assumes Burning Soul (12351 effect 1: MOD_THREAT misc 4, −20). If the premade's rank gives −10, use the data's amount in the expectation and note it.

- [ ] **Step 5: Stage**

`git add src/engine/spells/damage.ts tests/engine-spell-damage.test.ts`

---

### Task 5: Stream and aura fields

**Files:**
- Modify: `src/engine/stream.ts:17`
- Modify: `src/engine/types.ts` (interface `Aura`)
- Modify: `src/engine/combat.ts:126-136` (`dealDamage`)

- [ ] **Step 1: Extend the damage event and add the miss event**

In `src/engine/stream.ts`, replace the `damage` line with:

```ts
  /** `crit`: a critical hit; `resisted`: the points a partial resist took; `tick`: a periodic effect's tick (the spell runner's spells). */
  | { t: number; e: "damage"; source: number; unit: number; spell: number; amount: number; crit?: true; resisted?: number; tick?: true }
  /** A spell that missed its target (the spell runner's hit roll). */
  | { t: number; e: "miss"; source: number; unit: number; spell: number }
```

- [ ] **Step 2: Give auras a periodic part**

In `src/engine/types.ts`, inside `interface Aura`, after `health?: number;`, add:

```ts
  /**
   * A periodic damage effect (the spell runner's DoTs): the amount per tick after the caster's done
   * bonuses (taken at apply, SAE l.1060–1080 and the tick at HandlePeriodicDamageAurasTick), the tick
   * interval, the next tick's time, its effect index and its crit chance (0 unless the caster has an
   * ABILITY_PERIODIC_CRIT aura for the spell, SAE l.1060–1075).
   */
  periodic?: { amount: number; every: number; next: number; effect: number; crit: number };
```

- [ ] **Step 3: Let dealDamage carry the extra fields**

In `src/engine/combat.ts`, change `dealDamage`'s signature and its emit:

```ts
export function dealDamage(world: World, source: Unit, unit: Unit, spell: number, amount: number, extra: { crit?: true; resisted?: number; tick?: true } = {}): void {
```

and

```ts
  emit(world, { e: "damage", source: source.id, unit: unit.id, spell, amount: dealt, ...extra });
```

- [ ] **Step 4: Typecheck, test and reference runs**

Run:
- `npx tsc --noEmit -p .`
- `npm test`
- `node tools/golden.ts`

Expected: no type errors; everything passes; `all 36 runs identical`. The new fields are optional and nothing sets them yet.

- [ ] **Step 5: Stage**

`git add src/engine/stream.ts src/engine/types.ts src/engine/combat.ts`

---

### Task 6: The runner

The runner keeps each caster's state in `unit.ai.caster`:
- the GCD's end;
- cooldowns by spell;
- the cast under way;
- missiles in flight;
- mana bookkeeping.

It processes everything due up to `world.time` in time order, at the exact millisecond. A cast that ends at 2,143 ms launches at 2,143 ms. The caster's next decision is asked for at 2,143 ms, so casts chain without gaps; this models a player without latency, and S1c's bots decide there. Events keep the step's time stamp; the numbers are exact. Within one millisecond the order is ticks, cast ends, missiles, decisions (as runner.ts documents it): ticks first, so that a reapply landing on a tick's millisecond does not swallow that tick.

AzerothCore's sequence, which the runner follows:
1. **Cast start** (Spell::prepare): the target is valid and in range, the caster is not moving for a spell with a cast time, there is enough mana, and the cooldown has run out. The GCD starts.
2. **Cast end** (Spell::cast and HandleLaunchPhase):
   - the mana is spent;
   - the cooldown starts;
   - the hit result is rolled (S l.2462);
   - per effect, the value and the damage done are taken, and the crit is rolled (S l.8735–8760);
   - a missile leaves when the spell has a speed: `floor(max(distance − caster size, 5) / speed × 1000)` ms (S l.2468–2478, O l.1316–1320);
   - moving during the cast cancels it without cost.
3. **Arrival** (Spell::DoAllEffectOnTarget):
   - a miss sends a miss event;
   - else each school-damage effect is reduced by taken, raised by the crit, partially resisted, dealt, and causes threat;
   - each periodic-damage aura effect is applied with its amount after damage done (as DOT, at apply);
   - a dummy aura effect is applied as an aura;
   - an unknown effect is an error.
4. **Periodic tick** (SAE HandlePeriodicDamageAurasTick): damage taken, a crit only with an ABILITY_PERIODIC_CRIT aura, the resist, damage, threat.
   - The first tick comes one interval after the apply.
   - A reapplied DoT keeps its tick timer (SAE l.659–664: no reset for PERIODIC_DAMAGE). Its duration starts again, and its amount is the new cast's.
5. **Mana:** a tick every 2,000 ms of the spirit-and-MP5 regeneration. Within 5 s of the last spend it is the sheet's casting rate (mp5Casting), else its resting rate. Fractions carry over (Player::Regenerate, the five-second rule).

**Files:**
- Create: `src/engine/spells/runner.ts`
- Test: `tests/engine-spell-runner.test.ts`

- [ ] **Step 1: Read the regeneration rule before writing it**

Read `Player::RegenerateAll` and `Player::Regenerate` in P: find them with `grep -n "void Player::Regenerate" .pb-build/src/server/game/Entities/Player/Player.cpp`. Confirm three points:
- the mana tick interval (2,000 ms);
- the five-second-rule condition (`IsUnderLastManaUseEffect`, 5,000 ms);
- that the amount per tick is the per-second rate × the elapsed ms / 1000.

Put the line numbers in `regenerate`'s comment below. If AzerothCore differs, follow the code and change the test's expectation to the code's rule.

- [ ] **Step 2: Write the failing runner test**

Create `tests/engine-spell-runner.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { castTimeOf, gcdOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { expireAuras } from "../src/engine/combat.ts";
import type { World } from "../src/engine/types.ts";

function setup(decide: Decider, seed = 1) {
  const world = createWorld({ seed, difficulty: "10n" });
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false });
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: 30, y: 0 }, maxHp: 50_000_000, combatReach: 3 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}
const fireballs: Decider = (_w, unit) => ({ spell: 42833, target: unit.target! });
const events = (world: World, e: string) => world.events.filter((x) => x.e === e);

test("Fireballs chain without gaps: each cast starts when the last ends (cast time > GCD)", () => {
  const { world, mage, systems } = setup(fireballs);
  run(world, 30_000, systems);
  const cast = castTimeOf(mage, spellInfo(42833));
  const launches = events(world, "spell").filter((x) => (x as { unit: number }).unit === mage.id).length;
  assert.equal(launches, Math.floor(30_000 / cast));
});

test("a missile lands floor(max(distance − caster size, 5) / speed × 1000) ms after launch", () => {
  const { world, mage, dummy, systems } = setup(fireballs);
  run(world, 10_000, systems);
  const state = mage.ai.caster as { log: { spell: number; launched: number; landed: number }[] };
  const first = state.log.find((x) => x.spell === 42833)!;
  const delay = Math.floor((Math.max(Math.hypot(dummy.pos.x - mage.pos.x, dummy.pos.y - mage.pos.y) - mage.combatReach, 5) / spellInfo(42833).cast.speed) * 1000);
  assert.equal(first.landed - first.launched, delay);
});

test("an instant spell's casts are a GCD apart", () => {
  const { world, mage, systems } = setup((_w, unit) => ({ spell: 42873, target: unit.target! }));
  // Fire Blast has a cooldown: the decider casts it whenever it can; between two casts lies its cooldown, at least the GCD.
  run(world, 30_000, systems);
  const times = (mage.ai.caster as { log: { spell: number; launched: number }[] }).log.map((x) => x.launched);
  for (let i = 1; i < times.length; i++) assert.ok(times[i]! - times[i - 1]! >= gcdOf(mage, spellInfo(42873)));
});

test("mana: each Fireball costs its power cost; the caster stops when it cannot pay", () => {
  const { world, mage, systems } = setup(fireballs);
  run(world, 3_000_000, systems);
  assert.ok(mage.power! < powerCostOf(mage, spellInfo(42833)) + 1000, "it ran down");
});

// Pyroblast, not Fireball: the Fire Mage wears the Glyph of Fireball, which takes Fireball's DoT away
// (how AzerothCore does that is S1b's to read; its capture against Paritymag checks it).
test("Pyroblast's DoT ticks on the target and its ticks are marked", () => {
  const { world, dummy, systems } = setup((_w, unit) => ({ spell: 42891, target: unit.target! }));
  run(world, 20_000, systems);
  const ticks = events(world, "damage").filter((x) => (x as { tick?: true; spell: number }).tick && (x as { spell: number }).spell === 42891);
  assert.ok(ticks.length > 0);
  assert.ok(dummy.threat[0]! > 0, "the mage has threat on the dummy");
});

test("same seed, same run; another seed, other rolls", () => {
  const a = setup(fireballs, 5), b = setup(fireballs, 5), c = setup(fireballs, 6);
  for (const s of [a, b, c]) run(s.world, 60_000, s.systems);
  assert.deepEqual(a.world.events, b.world.events);
  assert.notDeepEqual(a.world.events, c.world.events);
});

test("moving cancels a cast without cost", () => {
  const { world, mage, systems } = setup(fireballs);
  run(world, 1_000, systems);
  const before = mage.power!;
  mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(world, 100, systems);
  assert.equal(mage.cast, null);
  assert.equal(mage.power, before);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-spell-runner.test.ts`
Expected: FAIL with `Cannot find module …/spells/runner.ts`.

- [ ] **Step 4: Write runner.ts**

Create `src/engine/spells/runner.ts`:

```ts
// The spell runner (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md): a player's
// casts as AzerothCore runs them, with exact millisecond times inside the engine's 50 ms step. A unit
// casts once enableCaster has given it the state; what it casts comes from the decider (S1c: the
// rotation's decide()), asked at the exact moment the caster is free again.

import type { Aura, Unit, World } from "../types.ts";
import { emit, inWorld, type System } from "../world.ts";
import { unitRng } from "../rng.ts";
import { dist3 } from "../geometry.ts";
import { addThreat, dealDamage } from "../combat.ts";
import { isAttackable } from "../units.ts";
import { EFFECT, spellInfo, type SpellInfo } from "./data.ts";
import { AURA, applyMod, auraEffectsOf, isAffected, OP } from "./mods.ts";
import { critChance, missChance, rollChance, rollMiss, rollResist } from "./rolls.ts";
import { castTimeOf, cooldownOf, critDamage, damageDone, damageTaken, effectValue, gcdOf, powerCostOf, threatOf } from "./damage.ts";

/** What the caster wants to cast next. */
export interface Intent { spell: number; target: number }
/** The caster's choice at time `at`, or null to wait (asked again next step). Pure in S1c. */
export type Decider = (world: World, unit: Unit, at: number) => Intent | null;

interface Missile { spell: number; target: number; launched: number; lands: number; miss: boolean; hits: { index: number; done: number; crit: boolean }[] }
export interface CasterState {
  gcdUntil: number;
  cooldowns: Record<number, number>;
  /** The cast under way: its spell, target, start and end (exact ms). */
  casting: { spell: number; target: number; started: number; ends: number } | null;
  /** When to ask the decider next (exact ms). */
  readyAt: number;
  missiles: Missile[];
  /** The last mana spend (the five-second rule) and the regeneration tick's clock and fraction. */
  lastSpend: number;
  regenAt: number;
  regenFraction: number;
  /** Every launch and landing, for tests and the meter (S1d). */
  log: { spell: number; launched: number; landed: number; miss: boolean }[];
}

const stateOf = (unit: Unit): CasterState | undefined => unit.ai.caster as CasterState | undefined;

/** Gives a player the runner's state and its mana (the sheet's), so it casts. */
export function enableCaster(unit: Unit): void {
  if (!unit.sheet) throw new Error(`${unit.name} has no sheet; the runner needs one`);
  unit.maxPower = unit.sheet.maxMana;
  unit.power = unit.sheet.maxMana;
  const state: CasterState = { gcdUntil: 0, cooldowns: {}, casting: null, readyAt: 0, missiles: [], lastSpend: -1e9, regenAt: 2000, regenFraction: 0, log: [] };
  unit.ai.caster = state;
}

const reach = (spell: SpellInfo, caster: Unit, target: Unit): number => applyMod(caster, spell, OP.RANGE, spell.cast.range) + caster.combatReach + target.combatReach;

/** Spell::prepare's checks and start; false when the cast cannot begin. */
function startCast(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const spell = spellInfo(intent.spell);
  const target = world.units[intent.target];
  if (!caster.alive || !target?.alive || !isAttackable(world, target)) return false;
  if ((state.cooldowns[spell.id] ?? 0) > at || state.gcdUntil > at) return false;
  if (dist3(caster.pos, caster.z, target.pos, target.z) > reach(spell, caster, target)) return false;
  if ((caster.power ?? 0) < powerCostOf(caster, spell)) return false;
  const time = castTimeOf(caster, spell);
  if (time > 0 && caster.move.kind !== "none") return false;
  const gcd = gcdOf(caster, spell);
  if (gcd) state.gcdUntil = at + gcd;
  if (time > 0) {
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + time };
    caster.cast = { spell: spell.id, until: at + time, target: target.id, started: at };
    emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: time });
    state.readyAt = at + time;
  } else {
    launch(world, caster, state, spell, target, at);
    state.readyAt = Math.max(state.gcdUntil, at);
  }
  return true;
}

/** Spell::cast and its launch phase: mana, cooldown, the hit roll, value, done and crit per effect, the missile. */
function launch(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, at: number): void {
  const rng = unitRng(world, caster);
  const cost = powerCostOf(caster, spell);
  caster.power = (caster.power ?? 0) - cost;
  if (cost > 0) state.lastSpend = at;
  const cooldown = cooldownOf(caster, spell);
  if (cooldown) state.cooldowns[spell.id] = at + cooldown;
  emit(world, { e: "spell", unit: caster.id, spell: spell.id, target: target.id });
  const miss = rollMiss(rng, missChance(caster, target, spell));
  const hits: Missile["hits"] = [];
  if (!miss) {
    const crit = rollChance(rng, critChance(caster, target, spell));
    for (const e of spell.effects) {
      if (e.effect === EFFECT.SCHOOL_DAMAGE) hits.push({ index: e.i, done: damageDone(caster, target, spell, e.i, effectValue(caster, spell, e, rng), "direct"), crit });
      else if (e.effect === EFFECT.APPLY_AURA && (e.aura === AURA.PERIODIC_DAMAGE || e.aura === AURA.DUMMY)) hits.push({ index: e.i, done: 0, crit: false });
      else throw new Error(`spell ${spell.id} effect ${e.i}: effect ${e.effect} aura ${e.aura} is not built in the runner`);
    }
  }
  const distance = Math.max(dist3(caster.pos, caster.z, target.pos, target.z) - caster.combatReach, 5);
  const lands = spell.cast.speed > 0 ? at + Math.floor((distance / spell.cast.speed) * 1000) : at;
  state.missiles.push({ spell: spell.id, target: target.id, launched: at, lands, miss, hits });
}

/** Spell::DoAllEffectOnTarget for one missile. */
function land(world: World, caster: Unit, state: CasterState, missile: Missile): void {
  const spell = spellInfo(missile.spell);
  const target = world.units[missile.target]!;
  state.log.push({ spell: spell.id, launched: missile.launched, landed: missile.lands, miss: missile.miss });
  if (!target.alive) return;
  if (missile.miss) { emit(world, { e: "miss", source: caster.id, unit: target.id, spell: spell.id }); return; }
  const rng = unitRng(world, caster);
  for (const hit of missile.hits) {
    const e = spell.effects.find((x) => x.i === hit.index)!;
    if (e.effect === EFFECT.SCHOOL_DAMAGE) {
      let damage = damageTaken(caster, target, spell, hit.done, "direct");
      if (hit.crit) damage = critDamage(caster, target, spell, damage);
      const resisted = rollResist(rng, damage, caster.level, target.level, 0);
      strike(world, caster, target, spell, damage - resisted, { ...(hit.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) });
    } else applyAura(world, caster, target, spell, e.i, e.aura, missile.lands, rng);
  }
}

function strike(world: World, caster: Unit, target: Unit, spell: SpellInfo, damage: number, extra: { crit?: true; resisted?: number; tick?: true }): void {
  dealDamage(world, caster, target, spell.id, damage, extra);
  if (isAttackable(world, target) && damage > 0) addThreat(target, caster, threatOf(caster, spell, damage));
}

/** An aura effect at apply: a DoT's amount after damage done (as DOT), its interval; a reapply keeps the tick timer (SAE l.659–664). */
function applyAura(world: World, caster: Unit, target: Unit, spell: SpellInfo, index: number, aura: number, at: number, rng: ReturnType<typeof unitRng>): void {
  const duration = Math.trunc(applyMod(caster, spell, OP.DURATION, spell.cast.duration));
  const existing = target.auras.find((a) => a.spell === spell.id && a.source === caster.id);
  const held: Aura = existing ?? { spell: spell.id, until: at + duration, source: caster.id };
  held.until = at + duration;
  if (aura === AURA.PERIODIC_DAMAGE) {
    const e = spell.effects.find((x) => x.i === index)!;
    const amount = damageDone(caster, target, spell, index, effectValue(caster, spell, e, rng), "dot");
    const every = e.amplitude || 1000;
    const crit = auraEffectsOf(caster).some((x) => x.aura === AURA.ABILITY_PERIODIC_CRIT && isAffected(spell, x.family, x.classMask)) ? critChance(caster, target, spell) : 0;
    held.periodic = { amount, every, next: existing?.periodic?.next ?? at + every, effect: index, crit };
  }
  if (!existing) {
    target.auras.push(held);
    emit(world, { e: "aura", unit: target.id, spell: spell.id, on: true, source: caster.id });
  }
}

/** A DoT's tick (SAE HandlePeriodicDamageAurasTick): damage taken, a crit by its chance, the resist. */
function tick(world: World, caster: Unit, target: Unit, held: Aura): void {
  const spell = spellInfo(held.spell);
  const p = held.periodic!;
  const rng = unitRng(world, caster);
  let damage = damageTaken(caster, target, spell, p.amount, "dot");
  const crit = p.crit > 0 && rollChance(rng, p.crit);
  if (crit) damage = critDamage(caster, target, spell, damage);
  const resisted = rollResist(rng, damage, caster.level, target.level, 0);
  strike(world, caster, target, spell, damage - resisted, { tick: true, ...(crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) });
}

/** Mana regeneration every 2 s (Player::Regenerate, P l.<from Step 1>): casting rate within 5 s of a spend, else resting. */
function regenerate(caster: Unit, state: CasterState, at: number): void {
  const sheet = caster.sheet!;
  const perSecond = (at - state.lastSpend < 5000 ? sheet.mp5Casting : sheet.mp5Resting) / 5;
  const amount = perSecond * 2 + state.regenFraction;
  const whole = Math.trunc(amount);
  state.regenFraction = amount - whole;
  caster.power = Math.min(caster.maxPower ?? 0, (caster.power ?? 0) + whole);
  state.regenAt = at + 2000;
}

/** The runner as a system: everything due up to world.time, in time order, at its exact ms. */
export function spellRunner(decide: Decider): System {
  return (world) => {
    for (;;) {
      // The earliest due item over all casters and DoTs; ties within one ms: DoT ticks, then cast ends, missiles,
      // decisions; within a kind by unit id, then by the unit's own order (its auras as held, its missiles as launched).
      let best: { at: number; run: () => void } | null = null;
      const offer = (at: number, run: () => void) => { if (at <= world.time && (!best || at < best.at)) best = { at, run }; };
      for (const unit of inWorld(world)) {
        const state = stateOf(unit);
        if (state && unit.alive) {
          const casting = state.casting;
          if (casting) {
            if (unit.move.kind !== "none") { state.casting = null; unit.cast = null; state.readyAt = Math.max(state.gcdUntil, world.time - world.step); continue; }
            offer(casting.ends, () => {
              state.casting = null; unit.cast = null;
              const target = world.units[casting.target];
              if (target?.alive) launch(world, unit, state, spellInfo(casting.spell), target, casting.ends);
            });
          }
          for (const missile of state.missiles) offer(missile.lands, () => { state.missiles.splice(state.missiles.indexOf(missile), 1); land(world, unit, state, missile); });
          offer(state.regenAt, () => regenerate(unit, state, state.regenAt));
          if (!casting) offer(state.readyAt, () => {
            const at = state.readyAt;
            const intent = decide(world, unit, at);
            if (!intent || !startCast(world, unit, state, intent, at)) state.readyAt = world.time + world.step;
          });
        }
        for (const held of unit.auras) {
          if (!held.periodic) continue;
          const caster = world.units[held.source]!;
          const p = held.periodic;
          if (p.next <= held.until) offer(p.next, () => { p.next += p.every; if (caster.alive && unit.alive) tick(world, caster, unit, held); });
        }
      }
      if (!best) return;
      (best as { run: () => void }).run();
    }
  };
}
```

Replace `P l.<from Step 1>` in `regenerate`'s comment with the lines you read in Step 1.

- [ ] **Step 5: Run the runner tests**

Run: `node --test tests/engine-spell-runner.test.ts`
Expected: all PASS.

If the chaining test is off by one cast, check two things:
- that `readyAt` is the cast's end, not the step after;
- that the GCD (shorter than Fireball's cast) does not delay the next start.

If the moving test fails, check that the cancel path leaves `power` untouched; mana is spent only in `launch`.

- [ ] **Step 6: Stage**

`git add src/engine/spells/runner.ts tests/engine-spell-runner.test.ts`

---

### Task 7: The runner in the scenario, nobody enabled

**Files:**
- Modify: `src/engine/scenario.ts:56`

- [ ] **Step 1: Add the runner to the system list**

In `src/engine/scenario.ts`:
- add the import `import { spellRunner } from "./spells/runner.ts";`;
- change the system list to put the runner after `abilities`, before the module's effects and `expireAuras`, so a DoT's last tick comes before its aura expires:

```ts
  [starter, director, ...module.systems.ai, bots, abilities, spellRunner(() => null), ...module.systems.effects, expireAuras, movementWith(module.room.ground)];
```

with a comment above it: `// The spell runner (S1): no unit is enabled yet; S1c's bots enable the Fire Mage and give the rotation's decider.`

- [ ] **Step 2: Reference runs, tests, types**

Run:
- `node tools/golden.ts`
- `npm test`
- `npx tsc --noEmit -p .`

Expected: `all 36 runs identical`, every test passes, no type errors.

- [ ] **Step 3: A look in the browser**

The preview servers `web` and `gateway` must be running (`.claude/launch.json`). Open `http://localhost:5174/tactics.html?locale=deDE&boss=saurfang`, play the pull and read the console for errors. Expected: the run plays as before and the console shows no new errors. Note it in the report.

- [ ] **Step 4: Night report and stage**

Append an entry to `docs/NIGHT-REPORT.md` under a heading "Spell runner S1a". It names:
- the files;
- the rules with their AzerothCore lines;
- the S0 fix to `modded` (AzerothCore's `base × mul + flat`, family-0 mods);
- that no unit casts through the runner yet;
- what was checked: tests, types, the reference runs identical, the browser.

`git add src/engine/scenario.ts docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing)

- **Spec coverage, S1a's part:**
  - data export → Task 1;
  - cast pipeline with millisecond timing, GCD, haste, cooldowns, mana and travel → Tasks 4 and 6;
  - hit, crit, partial resist → Task 3;
  - direct and periodic damage with spell modifiers → Tasks 2, 4 and 6;
  - threat → Tasks 4 and 6;
  - unknown effect is an error → Task 6 `launch`.
- **Moved to S1b:** procs and the mage's scripts, Evocation, the reference capture.
- **The Glyph of Fireball's removal of Fireball's DoT:** S1b reads and builds it.
- **Where an unknown effect type fails:** it is an error when the spell is cast (`launch`). S1c adds a check when a rotation is loaded, so a kit with an unknown effect fails at load, as the spec says.
- **Types used across tasks:**
  - `SpellInfo`, `EffectData` and `CastData` (Task 2 `data.ts`);
  - `applyMod`, `OP`, `AURA`, `auraSum`, `auraProduct`, `auraEffectsOf` and `isAffected` (Task 2 `mods.ts`);
  - `missChance`, `rollMiss`, `critChance`, `rollChance` and `rollResist` (Task 3);
  - `effectValue`, `damageDone`, `damageTaken`, `critDamage`, `castTimeOf`, `gcdOf`, `cooldownOf`, `powerCostOf` and `threatOf` (Task 4);
  - `Decider`, `Intent`, `enableCaster` and `spellRunner` (Task 6).
- **Open readings marked as steps:**
  - the attribute bits (Task 2 Step 1);
  - threat's school modifiers and the cost order (Task 4 Step 3);
  - the regeneration rule (Task 6 Step 1).

  Each says to follow AzerothCore's code where this plan differs.
