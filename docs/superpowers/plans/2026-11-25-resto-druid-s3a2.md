# Restoration Druid S3a2 (the kit, Tree of Life, the procs, the items, the full premade) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The Restoration Druid's whole premade enables on the spell runner, as AzerothCore casts it:
- Tree of Life's form rules (CheckShapeshift), its cost and Master Shapeshifter's 48422;
- Nourish (its ×1.2 and its glyph), Healing Touch's talents, Wild Growth (the raid's lowest, its decay, its glyph, the T10 2P), Tranquility
  (a channel over the caster's party), Nature's Swiftness, Barkskin, Remove Curse (dispels, Lifebloom's dispel bloom);
- the premade's talents with a proc or a script: Omen of Clarity (procs per minute) and Clearcasting, Nature's Grace, Living Seed,
  Revitalize (its proc condition);
- the premade's items with a proc: the T10 2P (Wild Growth's) and 4P, the relic, the two trinkets, the meta gem;
- checkKit's "Not in S3" list; the full sheet passes enableCaster.

**Golden stays identical through all of S3a** (part 1's header): Khaonan stays on the healer model until S3c1. `node tools/golden.ts` must
print `all 36 runs identical` after every task; anything else: stop and report.

**Architecture, tech stack, rules:** part 1's (`docs/superpowers/plans/2026-11-25-resto-druid-s3a1.md`), with its abbreviations, the
lab (`tests/druid-helpers.ts`, `druidSheet(keep)`), "do not commit", the commands. New script hooks in hooks.ts: a SpellScript's
OnObjectAreaTargetSelect (Wild Growth, Echoes of Light, the T10 4P's Rejuvenation), a heal's OnEffectHitTarget with GetHitHeal/SetHitHeal
(Nourish's glyph), an AuraScript's OnEffectUpdatePeriodic (Wild Growth's decay) and AfterDispel (Lifebloom).

**Where the code differs from the spec** (part 1's list continues):
9. **Healing Touch and Nourish are castable in Tree of Life.** Form 2's flags1 2257 holds SHAPESHIFT_FLAG_STANCE, so CheckShapeshift
   treats it as a stance (SI l.1489–1494, l.1503–1508): a spell is refused only by its StancesNot (l.1477–1478), or by Stances that leave
   out the form without SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED. No kit spell is refused in the form.
10. **Omen of Clarity's procs per minute read the spell's base cast time, at least 1500 ms** (CalcProcChance SA l.2405–2421, GetPPMProcChance
   U l.10288–10300: chance = speed × 3.5 / 600). An instant procs at the 1.5 s rate; the spec's "at least 1.5 s" is that floor, not a filter.
   Nature's Swiftness does not change the cast time the rate reads (CastTimeEntry, the DBC's).
11. **Living Seed's 30 is the seed's share, its chance 100.** spell_proc's Chance 0 takes the DBC's procChance 100 (SM l.2119–2126); 48500's
   effect 0 amount 30 is the percent of the heal the seed keeps (D l.722–733).
12. **Wild Growth falls by 1.4 % a tick with the premade's T10 2P bonus.** The gear holds two T10 pieces (70658, amount 30): AddPct(2, −30)
   (D l.2084–2088). Without it 2 %.
13. **The premade's gear has item procs** (T10 2P and 4P, the relic 71178, Althor's Abacus 71611, the Coliseum trinket 67698, the meta gem
   55381): enableCaster's kit check walks the sheet's auras, so each is built (Tasks 18–19) or Khaonan cannot enable in S3c1.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/character/sheet.ts`, `specs.ts` (modify) | Master Shapeshifter's 48422 in Tree form; KITS grows to the full kit; checkKit's list |
| `src/engine/spells/castable.ts` (modify) | CheckShapeshift (refusal "shapeshift"); the dispel's NOTHING_TO_DISPEL (refusal "dispel") |
| `src/tactics/labels.ts` (modify) | the refusals' words, enGB and deDE |
| `src/engine/spells/cast.ts` (modify) | TARGET_DEST_TARGET_ANY 63 / TARGET_UNIT_DEST_AREA_ALLY 31; the channel's dest and party area 76/34; EffectDispel |
| `src/engine/spells/hooks.ts` (modify) | the new hooks |
| `src/engine/spells/dispel.ts` (create) | GetDispellableAuraList, EffectDispel, RemoveAurasDueToSpellByDispel, AfterDispel |
| `src/engine/spells/procs.ts` (modify) | procs per minute; proc conditions (CONDITION_AURA); the model units' taken procs (Task 17, Fable's decision 5) |
| `src/engine/spells/scripts/druid.ts`, `generic.ts`, `items.ts` (modify, create) | the druid's scripts; spell_gen_allow_proc_from_spells_with_cost; spell_item_echoes_of_light |
| `src/engine/spells/runner.ts` (modify) | regeneration with held MOD_POWER_REGEN; checkKit's lists |
| `tools/character-data.ts` (modify) | SIC l.1296–1300 (Glyph of Barkskin), the module auras' dispel |
| `tests/engine-druid-*.test.ts` (create) | the tests |

---

### Task 10: Tree of Life: the form rules, its cost, Master Shapeshifter

The sheet holds Tree of Life 33891 as the spec's self buff (SPECS.self), form 2, with its passives 5420 (−20 % cost on Rejuvenation,
Regrowth, Lifebloom, Wild Growth: SPELLMOD_COST on family flags [0x50, 0x4000010, 0]) and 34123 (the raid's +6 %, part 1 Task 9), and
Improved Tree of Life 48537 (armour +200 %, healing from 15 % of Spirit), which the sheet already reads and the reference server confirms
(tests/fixtures/sheets/druid-healer.json: heal 2419 = sp 2239 + 15 % of 1201 Spirit).

Master Shapeshifter (HandleShapeshiftBoosts SAE l.1602–1607): in Tree form, the DUMMY of family 0 and icon 2851 (48412, amount 4) casts
48422 with that amount: MOD_HEALING_DONE_PERCENT +4 on the druid. The sheet adds 48422 with base points 4, as it adds the form's passives.
The healer model does not read the druid's done mods (bots.ts's heals are figures): golden stays identical; the test runs it.

CheckShapeshift (SI l.1468–1520), from CheckCast (S l.5943–5967, strict, not for a triggered cast; MOD_IGNORE_SHAPESHIFT skips it): the
talent-learned exception (l.1471–1473), StancesNot, Stances, actAsShifted from the form's flags1 (l.1489–1494), NOT_SHAPESHIFTED or Stances
for a shifted form (l.1496–1502), Stances without ALLOW_WHILE_NOT_SHAPESHIFTED for a stance or no form (l.1503–1508), CAN_ONLY_CAST (l.1514–1518).

Tree of Life 33891 itself stays out of the castable kit, as Frost Presence did in S2 (Fable's decision 4, 25 Nov 2026; the spec line is updated): the sheet holds it always.

**Files:**
- Modify: `src/engine/character/sheet.ts` (the form's boosts: 48422), `src/engine/character/specs.ts` (FORM_PASSIVES' note)
- Modify: `src/engine/spells/castable.ts` (planCast: checkShapeshift), `src/engine/spells/data.ts` (ATTR bits)
- Modify: `src/tactics/labels.ts` (refusal "shapeshift": enGB "Can't do that while shapeshifted", deDE from GlobalStrings
  SPELL_FAILED_NOT_SHAPESHIFT: read both locales' GlobalStrings.lua with `node tools/agent.ts lua "SPELL_FAILED_NOT_SHAPESHIFT"`, or the
  client's file through the gateway, and use the strings verbatim)
- Test: `tests/engine-druid-tree.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { checkShapeshift } from "../src/engine/spells/castable.ts";
import { auraProductF } from "../src/engine/spells/mods.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { druidLab } from "./druid-helpers.ts";

test("Master Shapeshifter in Tree form: 48422, MOD_HEALING_DONE_PERCENT +4 (SAE l.1602–1607)", () => {
  const { druid } = druidLab();
  assert.ok(druid.sheet!.auras.includes(48422));
  assert.equal(auraProductF(druid, 136), Math.fround(1.04));
});

test("the sheet's healing power and armour in Tree form match the reference server (Improved Tree of Life 48537)", () => {
  const fx = JSON.parse(readFileSync("tests/fixtures/sheets/druid-healer.json", "utf8"));
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, buffs: fx.buffs, enhancements: false });
  assert.equal(sheet.healingPower, fx.stats.heal);
  assert.equal(sheet.armor, fx.stats.armor);
});

test("CheckShapeshift in Tree of Life (form 2, a stance by its flags): Healing Touch and Nourish pass; a spell whose StancesNot holds the form fails", (t) => {
  for (const id of [48378, 50464, 48441, 53251, 22812, 2782, 17116, 29166]) assert.equal(checkShapeshift(spellInfo(id), 2), null, String(id));
  const r = structuredClone(recordOf(48378)!);
  t.after(defineSpellForTest(991301, { ...r, stancesNot: 0x2 }));
  assert.equal(checkShapeshift(spellInfo(991301), 2), "shapeshift");
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-tree.test.ts`. Expected: FAIL: no 48422 on the sheet, no checkShapeshift.

- [ ] **Step 3: 48422 on the sheet**

In sheet.ts, after the form's passives (l.323): Master Shapeshifter's boost, with its amount from the talent (the DUMMY of family 0, icon 2851):

```ts
  // Master Shapeshifter (HandleShapeshiftBoosts SAE l.1584–1608): in Tree of Life the talent's DUMMY (family 0, icon 2851, effect 0) casts 48422
  // with its amount as base points (MOD_HEALING_DONE_PERCENT); the other forms' casts (48418, 48420, 48421) are not built (no premade has them in form).
  const shapeshifter = form ? auras.find((id) => { const s = spellOf(id); return s.family === 0 && s.icon === 2851; }) : undefined;
  if (shapeshifter && form !== 2) throw new Error(`Master Shapeshifter in form ${form} (SAE l.1584–1600) is not built`);
  if (shapeshifter) { add(48422); masterShapeshifter = spellOf(shapeshifter).effects[0]!.points; }
```

and where the effects are listed (l.355–360), 48422's effect 0 amount is `masterShapeshifter` (CastCustomSpell's bp, not the DBC's 0).
tools/character-data.ts exports 48422 (add it to FORM_PASSIVES' note's spells or a `FORM_BOOSTS` list read by the export). Run the export.

- [ ] **Step 4: CheckShapeshift**

In castable.ts:

```ts
/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (SD l.386), SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (SD l.465); SHAPESHIFT_FLAG_STANCE 0x1, CAN_ONLY_CAST 0x400. */
const NOT_SHAPESHIFTED = { ex: 0, bit: 0x10000 }, ALLOW_WHILE_NOT_SHAPESHIFTED = { ex: 2, bit: 0x80000 };

/**
 * SpellInfo::CheckShapeshift (SI l.1468–1520) for the caster's form (the sheet's: Sheet.form): null, or "shapeshift" for
 * SPELL_FAILED_NOT_SHAPESHIFT and SPELL_FAILED_ONLY_SHAPESHIFT (one refusal; the client words both the same way: check GlobalStrings).
 * The talent-learned exception (l.1471–1473) is a talent spell with LEARN_SPELL: none is cast.
 */
export function checkShapeshift(spell: SpellInfo, form: number): "shapeshift" | null {
  const mask = form ? 1 << (form - 1) : 0;
  if (mask & spell.stancesNot) return "shapeshift";
  if (mask & spell.stances) return null;
  const flags = form ? formFlagsOf(form) : 0;
  const shifted = form > 0 && !(flags & 0x1);
  if (shifted) { if (hasAttr(spell, NOT_SHAPESHIFTED) || spell.stances !== 0) return "shapeshift"; }
  else if (!hasAttr(spell, ALLOW_WHILE_NOT_SHAPESHIFTED) && spell.stances !== 0) return "shapeshift";
  if (form && flags & 0x400 && !(mask & spell.stances)) return "shapeshift";
  return null;
}
```

planCast calls it after the caster aura spell (CheckCast's order: S l.5943–5967 comes before the caster aura states at l.5992): for a
player with a sheet, when no held SPELL_AURA_MOD_IGNORE_SHAPESHIFT 275 (SpellAuraDefines.h l.338)
affects the spell (one held is an error, not built). CastRefusal gains "shapeshift"; labels.ts its words.

- [ ] **Step 5: Run, check, stage**

`node --test tests/engine-druid-tree.test.ts` PASS; `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).
`git add src/engine/character/sheet.ts src/engine/character/specs.ts tools/character-data.ts src/engine/spells/castable.ts src/engine/spells/data.ts src/tactics/labels.ts tests/engine-druid-tree.test.ts`

---

### Task 11: Nourish and Healing Touch's talents

Nourish 50464: HEAL 1883–2187, 1500 ms, coefficient 0.672 (spell_bonus_data). Its taken ×1.2 is part 1 Task 2's. Its script spell_dru_nourish
(D l.2034–2070): OnEffectHitTarget of effect 0 (HEAL): with the Glyph of Nourish 62971 (effect 0 amount 6), AddPct(heal, 6 × the number of
PERIODIC_HEAL effects of the caster on the target) (l.2048–2060), SetHitHeal. GetHitHeal is the launch's heal (m_healing, after done and taken:
TargetInfo's negative damage, S l.2688–2689); the crit bonus comes after the hook (S l.2820 then l.2827–2833). Lifebloom at 3 stacks is one
effect; Regrowth's HoT one.

Healing Touch's talents are spell mods (Empowered Touch's BONUS_MULTIPLIER +40 %, Nature's Bounty's crit +20 % on Regrowth and Nourish,
Gift of Nature's +10 %, Genesis's +5 % on HoTs and Swiftmend, Improved and Empowered Rejuvenation, Nature's Majesty's crit): the runner applies
them through applyModF; tests pin each one's effect on a number.

**Files:**
- Modify: `src/engine/spells/hooks.ts` (SpellScript.effectHitTarget on a heal: its value is the hit heal; the return sets it)
- Modify: `src/engine/spells/cast.ts` (hitTarget: a heal's OnEffectHitTarget before the crit; effectHit skips HEAL as now)
- Modify: `src/engine/spells/heal.ts` (the HEAL family-7 throw lets Nourish through), `scripts/druid.ts`, `scripts/casts.ts`, procs.ts, specs.ts (KITS += 50464)
- Test: `tests/engine-druid-nourish.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { addPct, applyModF, OP } from "../src/engine/spells/mods.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab } from "./druid-helpers.ts";

const NOURISH = 50464, REJUVENATION = 48441, LIFEBLOOM = 48451, REGROWTH = 48443;

test("Nourish with the glyph: AddPct(hit heal, 6 × the caster's PERIODIC_HEAL effects on the target) (D l.2048–2060), after the ×1.2", () => {
  const lab = druidLab(castSequence([REJUVENATION, LIFEBLOOM, REGROWTH, NOURISH].map((spell) => ({ spell, target: 1 }))), { enable: true });
  const { world, druid, tank, systems } = lab;
  // The script's own step, on the launch's heal: three HoT effects (Rejuvenation, Lifebloom, Regrowth's HoT).
  const hook = spellScripts["spell_dru_nourish"]!.healHitTarget![0]!;
  run(world, 10_000, systems);
  assert.equal(tank.auras.filter((a) => a.source === druid.id && [REJUVENATION, LIFEBLOOM, REGROWTH].includes(a.spell)).length, 3);
  assert.equal(hook(world, druid, tank, spellInfo(NOURISH), 10_000, 0), addPct(10_000, 18, true));
  // The heal the runner gave: the launch's done and taken (with ×1.2 and the Tree aura), then the hook, then the crit.
  const n = casterState(druid)!.heals.find((h) => h.spell === NOURISH)!;
  const launched = healingTaken(druid, tank, spellInfo(NOURISH), healingDone(druid, tank, spellInfo(NOURISH), 0, n.rolled!));
  const hit = addPct(launched, 18, true);
  assert.equal(n.heal, n.crit ? hit + Math.trunc(hit / 2) : hit);
});

test("Nature's Bounty: +20 % crit on Regrowth and Nourish (SPELLMOD_CRITICAL_CHANCE flat, U l.8975–8976), not on Healing Touch", () => {
  const { druid, tank } = druidLab();
  const base = critChance(druid, tank, spellInfo(48378), undefined, true);
  assert.equal(critChance(druid, tank, spellInfo(NOURISH), undefined, true), Math.fround(base + 20));
});
```

The first test reads the effect's rolled value: the heal log gains `rolled?: number` (the effect's value before done, which launchHeal
knows), set for direct heals in this task. Imports: `spellScripts` from hooks.ts, `healingDone, healingTaken` from heal.ts.

- [ ] **Step 2: Run it to see it fail**

Expected: FAIL: Nourish not in the kit; then "Nourish's taken bonus … not built" is gone (part 1), but spell_dru_nourish is not built.

- [ ] **Step 3: The heal's OnEffectHitTarget**

hooks.ts SpellScript gains:

```ts
  /**
   * OnEffectHitTarget of a heal effect (CallScriptEffectHandlers at HIT_TARGET, S l.3121–3135): the hit heal so far (GetHitHeal:
   * m_healing) in, the new one out (SetHitHeal); its crit comes after (S l.2827–2833).
   */
  healHitTarget?: Record<number, (world: World, caster: Unit, target: Unit, spell: SpellInfo, heal: number, at: number) => number>;
```

cast.ts hitTarget: before `if (t.heal > 0)`, for each heal effect in the target's mask with a healHitTarget hook, `t.heal = hook(…)`
(in effect order); the existing "OnHit of a heal is not built" stays for onHit.

- [ ] **Step 4: The script**

```ts
// 50464 Nourish (D l.2034–2070): OnEffectHitTarget of effect 0: with the Glyph of Nourish (62971, effect 0), AddPct(heal, amount × the
// caster's PERIODIC_HEAL effects on the target) (int32 AddPct, Util.h l.57–61), SetHitHeal.
spellScripts["spell_dru_nourish"] = {
  healHitTarget: {
    0: (world, caster, target, _spell, heal) => {
      const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_NOURISH && e.i === 0);
      if (!glyph) return heal;
      let count = 0;
      for (const a of target.auras) if (a.source === caster.id) for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === 8) count++;
      void world;
      return addPct(heal, glyph.amount * count, true);
    },
  },
  casts: SCRIPT_CASTS.spell_dru_nourish,
};
```

(GetAuraEffectsByType(SPELL_AURA_PERIODIC_HEAL) lists each effect of each aura held; a Lifebloom of 3 stacks is one effect.) casts.ts:
`spell_dru_nourish: []`. heal.ts launchHeal's family-7 throw now only refuses Druid HEAL spells other than Nourish, Healing Touch,
Regrowth, Swiftmend and 33778 that are not built (list them by id with the reason).

- [ ] **Step 5: Kit, positivity, run, stage**

POSITIVITY_CHECKED += 50464. KITS += 50464. Export; `node --test tests/engine-druid-nourish.test.ts` PASS; `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts`. `git add src/engine/spells/hooks.ts src/engine/spells/cast.ts src/engine/spells/heal.ts src/engine/spells/scripts/druid.ts src/engine/spells/scripts/casts.ts src/engine/spells/procs.ts src/engine/character/specs.ts tests/engine-druid-nourish.test.ts`

---

### Task 12: Wild Growth

Wild Growth 53251: effect 0 PERIODIC_HEAL 206 every 1 s for 7 s, effect 1 DUMMY; both TARGET_DEST_TARGET_ANY 63 with TARGET_UNIT_DEST_AREA_ALLY
31, radius 15 yd (SpellRadius 18); category 1237 with a 6 s category cooldown; coefficient 0.115 (dot).

Targets (Spell::SelectImplicitAreaTargets S l.1341–1386 with TARGET_CHECK_ALLY S l.9420–9424: friendly, alive; the radius from the
destination, the explicit target's position, S l.1781–1789 for 63; no combat-reach bonus between players, S l.9502–9519):
spell_dru_wild_growth's OnObjectAreaTargetSelect on effect 0 (D l.1196–1236): remove those not in the caster's raid (RaidCheck GN l.1750–1762),
keep 5 (6 with the Glyph of Wild Growth 62970) after a sort by health percent ascending (HealthPctOrderPred UH l.2315–2330, a stable
std::list::sort); effect 1 takes the same list (SetTargets). The area order before the sort is by unit id (the engine's area rule).

The decay (spell_dru_wild_growth_aura, D l.2072–2111): DoEffectCalcAmount keeps the base tick (after done) and the reduction 2, AddPct(−the
T10 2P's amount) (70658 effect 0: 30) when the caster holds it; OnEffectUpdatePeriodic before each tick (SAE l.941–943, UpdatePeriodic):
amount = int32(base + CalculatePct(base, 6 − reduction × (tickNumber − 1))).

**Files:**
- Modify: `src/engine/spells/cast.ts` (targetKind "allyArea"; effectTargets; selectTargets' script filter)
- Modify: `src/engine/spells/hooks.ts` (SpellScript.areaTargets, AuraScript.updatePeriodic), `src/engine/spells/auras.ts` (calcAmount on a HoT: the base tick after done), `runner.ts`/`cast.ts` tick (updatePeriodic before the tick)
- Modify: `scripts/druid.ts`, `scripts/casts.ts`, procs.ts, specs.ts (KITS += 53251)
- Test: `tests/engine-druid-wild-growth.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const WILD_GROWTH = 53251;

function raidOf(lab: ReturnType<typeof druidLab>, n: number) {
  // n more raid members around Valdris (within 15 yd), at decreasing health percent by id.
  const out = [];
  for (let i = 0; i < n; i++) {
    const sheet = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, enhancements: false });
    const u = addUnit(lab.world, { kind: "player", name: `R${i}`, cls: "rogue", role: "melee", pos: { x: 10 + (i % 3), y: 1 + i }, facing: 0, maxHp: sheet.maxHealth, sheet });
    u.hp = Math.trunc(u.maxHp * (0.9 - i * 0.1));
    out.push(u);
  }
  return out;
}

test("Wild Growth takes the 6 lowest health percent of the raid within 15 yd of its target with the glyph (D l.1205–1220)", () => {
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true });
  const extra = raidOf(lab, 7);
  run(lab.world, 200, lab.systems);
  const holders = lab.world.units.filter((u) => u.auras.some((a) => a.spell === WILD_GROWTH)).map((u) => u.id);
  // The 6 lowest by percent: Valdris (50 %), the mage is 8 yd from the druid but 12.8 yd from Valdris (in), and the rogues at 30–90 %.
  const ranked = [lab.tank, lab.mage, ...extra].filter((u) => Math.hypot(u.pos.x - lab.tank.pos.x, u.pos.y - lab.tank.pos.y) <= 15)
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 6).map((u) => u.id).sort((a, b) => a - b);
  assert.deepEqual(holders.sort((a, b) => a - b), ranked);
});

test("Wild Growth's ticks: +6 % at the first, then −1.4 % a tick with the T10 2P (D l.2084–2098): int32(base + CalculatePct(base, bonus))", () => {
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 50, systems);
  const held = tank.auras.find((a) => a.spell === WILD_GROWTH && a.source === druid.id)!;
  const state = wildGrowthState(druid, held);
  assert.equal(state.reduction, addPct(f(2), -30));
  run(world, 8000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === WILD_GROWTH && h.target === tank.id);
  assert.equal(ticks.length, 7);
  ticks.forEach((h, n) => {
    const amount = Math.trunc(f(state.base + f(f(state.base * f(6 - f(state.reduction * n))) / 100)));
    const done = Math.trunc(f(f(amount) * auraProductF(druid, 136)));
    assert.equal(h.heal, healingTaken(druid, tank, spellInfo(WILD_GROWTH), done, { kind: "dot" }), `tick ${n + 1}`);
  });
});

test("a recast on a running Wild Growth recalculates: SetTickHeal's AddPct(−30) again, 2 → 1.4 → 0.98, and the ticks count from 1 (SA l.1072–1074, SAE l.578)", () => {
  // Wild Growth lasts 7 s and its category cooldown is 6 s: a recast at 6 s finds the first still on Valdris.
  let n = 0;
  const lab = druidLab((_w, _u, at) => (n < 2 && at >= n * 6000 ? (n++, { spell: WILD_GROWTH, target: lab.tank.id }) : null), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 6100, systems);
  const held = tank.auras.find((a) => a.spell === WILD_GROWTH && a.source === druid.id)!;
  assert.equal(n, 2, "recast at 6 s");
  assert.equal(wildGrowthState(druid, held).reduction, addPct(addPct(f(2), -30), -30));
  // RefreshDuration's ResetTicks (SA l.956–959): the first tick after the recast is tick 1 again, +6 %.
  run(world, 1000, systems);
  const after = casterState(druid)!.heals.filter((h) => h.spell === WILD_GROWTH && h.target === tank.id && h.at > 6000);
  const s = wildGrowthState(druid, held);
  const first = Math.trunc(f(s.base + f(f(s.base * 6) / 100)));
  assert.equal(after[0]!.heal, healingTaken(druid, tank, spellInfo(WILD_GROWTH), Math.trunc(f(f(first) * auraProductF(druid, 136))), { kind: "dot" }));
  // A new aura (after the old one ran out) has a new script object: its reduction starts from 2 again (one AddPct: 1.4).
});
```

Imports: `addPct, auraProductF` (mods.ts), `healingTaken` (heal.ts), `spellInfo` (data.ts), `wildGrowthState` (scripts/druid.ts, exported for
the tests), `const f = Math.fround`. The lab's Valdris holds the Tree aura's application (+6 %) in every tick: healingTaken reads it.

- [ ] **Step 2: Run it to see it fail.** Expected: FAIL: implicit targets 63/31 not built.

- [ ] **Step 3: The ally area at a destination**

cast.ts: `isAllyAreaAtTarget = (spell) => spell.effects.length > 0 && spell.effects.every((e) => e.target === 63 && e.targetB === 31)`; targetKind
returns "allyArea" for it (MaxAffectedTargets must be 0, one radius; its explicit target a raid player); effectTargets: the raid's living players
within the radius (with SPELLMOD_RADIUS) of the explicit target's position, exact 3D distance ≤ radius, by unit id; the caster included
(TARGET_CHECK_ALLY lets the caster through: `grep -n "TARGET_CHECK_ALLY" -A 6 Spell.cpp` at S l.9420 to confirm). Then the spell script's
`areaTargets[effect]` hook (OnObjectAreaTargetSelect, S l.1371–1374) filters the list; every effect of one target pair shares it (S l.995–1007;
SetTargets gives effect 1 effect 0's list: a hook per effect index, each called).

- [ ] **Step 4: The scripts**

```ts
// -48438 Wild Growth, the SpellScript (D l.1196–1236): effect 0's targets: in the caster's raid, 5 (6 with 62970) by health percent ascending.
spellScripts["spell_dru_wild_growth"] = {
  areaTargets: {
    0: (world, caster, targets) => {
      const raid = targets.filter((u) => isInRaidWith(caster, u));
      const max = holds(caster, GLYPH_OF_WILD_GROWTH) ? 6 : 5;
      if (raid.length <= max) return raid;
      const pct = (u: Unit) => (u.maxHp ? f(f(u.hp) / f(u.maxHp)) : 0);
      return [...raid].sort((a, b) => pct(a) - pct(b)).slice(0, max); // Array sort is stable, as std::list::sort
    },
    1: (_world, _caster, _targets, chosen) => chosen[0]!, // SetTargets: effect 0's list
  },
  casts: SCRIPT_CASTS.spell_dru_wild_growth,
};
// -48438 Wild Growth, the AuraScript (D l.2072–2111), registered under the same name (RegisterSpellAndAuraScriptPair, D l.2145):
// SetTickHeal at every CalculateAmount (the create and each recast's SetStackAmount, SA l.1072–1074; SAE l.578): _baseTick = the amount after
// the done bonus, and with the T10 2P (70658 effect 0) AddPct(_baseReduction, −amount) on the member, which the aura keeps: 2 → 1.4 → 0.98 …
// HandleTickUpdate (OnEffectUpdatePeriodic, SAE l.941–943 before the tick): amount = int32(_baseTick + CalculatePct(_baseTick, 6 − reduction ×
// (tickNumber − 1))).
auraScripts["spell_dru_wild_growth"] = {
  calcAmount: {
    0: ({ caster, holder, held, amount }) => {
      const s = wildGrowthStateOf(holder, held);
      s.base = f(amount);
      const bonus = auraEffectsOf(caster).find((e) => e.spell === T10_2P && e.i === 0);
      if (bonus) s.reduction = addPct(s.reduction, -bonus.amount);
      return amount;
    },
  },
  updatePeriodic: {
    0: ({ caster, holder, held, p }) => {
      void caster;
      const s = wildGrowthStateOf(holder, held!);
      const reduction = f(s.reduction * (p.tick! - 1));
      p.amount = Math.trunc(f(s.base + f(f(s.base * f(6 - reduction)) / 100)));
    },
  },
  casts: SCRIPT_CASTS.spell_dru_wild_growth,
};
```

The script object's members (`_baseTick` float, `_baseReduction` float 2.f, D l.2109–2110) live as long as the Aura: `wildGrowthStateOf` keeps
`{ base, reduction }` in common.ts scriptState under the aura's key (mods.ts auraKey of the holder and the entry, whose `since` a refresh keeps),
made with `reduction: 2` when absent; a new aura entry (a new `since`) gets a new state. hooks.ts AmountCall gains `held: Aura`: applyAura passes
the entry it holds or builds (its `since` set before the hooks run), so the key is the entry's; `wildGrowthState(caster, held)` is the test's
reader (`wildGrowthStateOf(held's holder, held)`). hooks.ts: AuraScript gains `updatePeriodic?: Record<number, (c: PeriodicCall & { p: Periodic }) => void>`, called by cast.ts tick before
the tick's handler, after `p.tick` is advanced (SAE l.940–943: ++m_tickNumber, UpdatePeriodic, then PeriodicTick); healTick then reads
`p.tick` without advancing it again (move the ++ out of healTick into tick for every kind with an updatePeriodic hook; the others keep theirs).
The DoEffectCalcAmount of a HoT runs after the done bonus (SAE l.566–569 then l.578): auras.ts periodicOf calls the hook on the amount after
healingDone, before the stacks.

- [ ] **Step 5: Kit, positivity, run, stage**

POSITIVITY_CHECKED += 53251. KITS += 53251. casts.ts: `spell_dru_wild_growth: []`. Export, tests, `npm test`, tsc, golden. Stage the files named.

---

### Task 13: Tranquility, a channel over the caster's party

Tranquility 48447: a self channel (SPELL_ATTR1_IS_SELF_CHANNELED 0x40), 8 s; effect 0 APPLY_AREA_AURA_PARTY 35 of a DUMMY (radius 30 yd), effect 1
PERIODIC_TRIGGER_SPELL every 2 s of 48445 at the caster; category cooldown 480 s; 70 % of base mana. 48445: HEAL 3035 at TARGET_DEST_CHANNEL_TARGET
76 with TARGET_UNIT_DEST_AREA_PARTY 34 (30 yd), coefficient 0.538; 4 ticks (8000 / 2000).

- The trigger of a channeled aura (NeedsToBeTriggeredByCaster SI l.1083–1126): 48445's effects provide no unit target (76 is a destination), so
  it is not "by caster": the holder (the druid) casts it (SAE l.6248–6267).
- TARGET_DEST_CHANNEL_TARGET (SelectImplicitChannelTargets S l.1107–1140): the channel's target, here the caster itself, its position.
- TARGET_UNIT_DEST_AREA_PARTY 34: SelectImplicitAreaTargets with TARGET_CHECK_PARTY (S l.9425–9430: IsInPartyWith of the referer, the caster:
  friendly.ts isInPartyWith over Unit.group), alive.
- The channel's own area aura on the party (effect 0, DUMMY): the owned area of part 1 Task 9 for a held aura, until the channel ends.
- Moving cancels it (its ChannelInterruptFlags 0x7c2c hold AURA_INTERRUPT_FLAG_MOVE 0x8: the runner's existing rule).

**Files:** cast.ts (periodicTrigger and launchTriggerNeedsTarget for a channel; targetKind "partyAreaAtChannel"), areaAura.ts (a held owner's
aura), procs.ts (48447, 48445), specs.ts (KITS += 48447), tests/engine-druid-tranquility.test.ts.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const TRANQUILITY = 48447, TICK = 48445;

test("Tranquility: 4 ticks, every 2 s of the channel, on the caster's party within 30 yd only (S l.9425–9430)", () => {
  const lab = druidLab(castOnce(TRANQUILITY, () => lab.druid), { enable: true });
  const { world, druid, tank, mage, systems } = lab;
  druid.group = 1; tank.group = 1; mage.group = 2;
  run(world, 9000, systems);
  const heals = casterState(druid)!.heals.filter((h) => h.spell === TICK);
  assert.equal(new Set(heals.map((h) => h.at)).size, 4);
  assert.ok(heals.some((h) => h.target === tank.id));
  assert.ok(!heals.some((h) => h.target === mage.id), "another group");
});

test("moving ends Tranquility: no tick after the move (ChannelInterruptFlags AURA_INTERRUPT_FLAG_MOVE)", () => {
  const lab = druidLab(castOnce(TRANQUILITY, () => lab.druid), { enable: true });
  const { world, druid, systems } = lab;
  druid.group = 1; lab.tank.group = 1; lab.mage.group = 2;
  run(world, 2500, systems);
  druid.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(world, 6000, systems);
  assert.equal(new Set(casterState(druid)!.heals.filter((h) => h.spell === TICK).map((h) => h.at)).size, 1);
});
```

(Read isMoving in reach.ts to set the move the runner sees; the DK and mage channel tests use the same.)

- [ ] **Step 2: Run to fail.** Expected: "a trigger of a channeled aura … is not built".
- [ ] **Step 3: Build** periodicTrigger's channel branch per NeedsToBeTriggeredByCaster l.1112–1123 (a unit-providing effect other than at the
  caster makes it "by caster"; else the holder), the 76/34 target kind (the channel's target position: casting.target's unit, the caster for a
  self channel; party members within the radius by exact distance, alive; the referer the caster), and the held area owner (areaAura.ts:
  `OwnedArea.until` = the held aura's until; removeAreaApplications at its removal, through auraHooks.changed).
- [ ] **Step 4: Kit, positivity (48447, 48445), export, tests, `npm test`, tsc, golden, stage.**

---

### Task 14: Nature's Swiftness and Barkskin

Nature's Swiftness 17116: no GCD, cooldown 180 s; the aura SPELLMOD_CASTING_TIME −100 % on the nature heals (its class mask), one charge;
spell_proc: phase CAST, spell type all, PROC_ATTR_REQ_SPELLMOD (8): the charge goes at the CAST phase of a cast that took its mod (SA
l.2315–2321; the existing REQ_SPELLMOD path, as Clearcasting's in S1b). A Healing Touch under it is instant; Omen's rate reads the base cast
time (Task 16).

Barkskin 22812: MOD_DAMAGE_PERCENT_TAKEN −20, REDUCE_PUSHBACK 149, and a PROC_TRIGGER_SPELL of 50411 (Dazed) on taken melee whose DBC procChance
is 0: it never procs (the generated entry's chance 0, SM l.2208–2329). spell_dru_barkskin (D l.327–346): AfterEffectRemove of effect 1 removes the
Glyph of Barkskin's trigger 63058 (SIC l.1296–1300 makes its aura MOD_ATTACKER_MELEE_CRIT_CHANCE). Pushback (REDUCE_PUSHBACK 149, Nature's Focus's
SPELLMOD 9) reads nothing: the runner has no spell pushback (an open point, Task 20); 149 is held without a reader.

**Files:** procs.ts (17116, 22812, 50411's positivity), cast.ts AURAS_BUILT (149: held, no reader; its note), scripts/druid.ts (spell_dru_barkskin),
tools/character-data.ts (SIC l.1296–1300), specs.ts (KITS += 17116, 22812), tests/engine-druid-defensive.test.ts.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageTaken } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab } from "./druid-helpers.ts";

test("Nature's Swiftness makes the next Healing Touch instant, and its charge goes at that cast (PROC_ATTR_REQ_SPELLMOD)", () => {
  const lab = druidLab(castSequence([{ spell: 17116, target: 0 }, { spell: 48378, target: 1 }]), { enable: true, keep: [17116] });
  const { world, druid, systems } = lab;
  run(world, 1600, systems);
  assert.ok(casterState(druid)!.heals.some((h) => h.spell === 48378), "healed within the GCD: instant");
  assert.ok(!druid.auras.some((a) => a.spell === 17116));
});

test("Barkskin: −20 % damage taken of every school (MOD_DAMAGE_PERCENT_TAKEN misc 127)", () => {
  const lab = druidLab(castSequence([{ spell: 22812, target: 0 }]), { enable: true });
  run(lab.world, 100, lab.systems);
  assert.equal(damageTaken(lab.dummy, lab.druid, spellInfo(42833), 10_000, "direct"), 8000);
});
```

- [ ] **Step 2–4:** fail, build (positivity notes, the script, the correction, AURAS_BUILT 149), KITS, export, tests, `npm test`, tsc, golden, stage.

---

### Task 15: Dispels: Remove Curse, and Lifebloom's dispel bloom

Remove Curse 2782: one SPELL_EFFECT_DISPEL 38 of DISPEL_CURSE 2 at an ally (TARGET_UNIT_TARGET_ALLY 21), damage 1 (bp 0 + 1: one dispel),
8 % of base mana, the GCD.
- **CheckCast** (S l.6286–6332): a spell whose effects are all dispels, none targeting an area and without SPELL_ATTR1_INITIATE_COMBAT, not
  triggered, with a unit target: SPELL_FAILED_NOTHING_TO_DISPEL when GetDispellableAuraList is empty (castable.ts refusal "dispel"; the
  sanctuary case l.6314–6324 needs PvP: not reached).
- **GetDispellableAuraList** (U l.5682–5742): no passive aura (l.5715); the aura's dispel mask (1 << Dispel) meets the effect's (l.5718); a magic
  aura only when its positivity differs from the target's reaction to the caster (l.5720–5726): **a friend removes no positive magic, an enemy
  no negative magic**; a banish only with SPELL_ATTR0_NO_IMMUNITIES (an error where met); its count is its charges with
  SPELL_ATTR7_DISPEL_REMOVES_CHARGES, else its stacks (l.5736–5739). The reaction: a raid player to a raid player is friendly (friendly.ts
  isInRaidWith), a creature to a player hostile.
- **EffectDispel** (SE l.2721–2817) at HIT_TARGET: `damage` times (l.2746), a random entry (urand over the list, l.2749), its CalcDispelChance
  (SA l.1255–1274: 100 − the aura caster's SPELLMOD_RESIST_DISPEL_CHANCE 28 on the aura's spell − for an offensive dispel the target's
  SPELL_AURA_MOD_DISPEL_RESIST, within 0–100); a chance of 0 leaves the list without counting (l.2752–2756); roll_chance_i: a success counts one
  charge for that aura, merged per aura (l.2757–2773), a failure counts too (l.2774–2783: SMSG_DISPEL_FAILED, which our stream does not log).
  For a friendly target the assist threat 0 (l.2785–2787). Then each success: RemoveAurasDueToSpellByDispel (U l.5002–5022): OnDispel (none of
  the kit's), ModCharges or ModStackAmount(−removed, AURA_REMOVE_BY_ENEMY_SPELL) (SA l.1083–1100: at 0 the aura goes with mode "enemySpell"; above 0
  no refresh, SetStackAmount recalculates the amounts), then AfterDispel.
- **The auras:** a runner aura by its record's Dispel and positivity (procs.ts isPositiveSpell); a boss module's aura (no `since`) by
  moduleCastOf(spell).dispel (Task 1's export) when its spell is a module cast. Curse of Torpor 71237 is a curse: no positivity is asked. A magic
  dispel meeting a module aura is an error (its positivity is not built). A module aura is one application: removed whole (combat.ts
  removeAuraEntry, mode "enemySpell").
- **Lifebloom's AfterDispel** (D l.681–702): healAmount = Effects[1].CalcValue(caster) (776 with the caster's spell mods) × the removed charges;
  SpellHealingBonusDone(…, HEAL, EFFECT_1, 0, removed) and Taken (l.689–690); mana = CalculatePct(GetCreateMana, 28) × removed / 2 (l.692), halved
  with Aura of Despair (an error where held); the energize 64372 at the caster (l.697), then the bloom 33778 at the holder with the druid as
  original caster (l.699). Lifebloom's AfterEffectRemove (Task 5) does nothing for mode "enemySpell" (it blooms on expiry only).

**The enemy dispeller in the test.** The kit never dispels a friend's Lifebloom: a friend removes no positive magic. Only an enemy does, and the runner
has no creature caster (cast.ts checkCast: "IsValidAttackTarget for a creature caster is not built"). The test therefore calls the effect's
handler, dispel.ts `effectDispel`, with the Heroic Training Dummy as the dispelling caster. That is EffectDispel's own path from HIT_TARGET on
(SE l.2721–2817), the one a creature's cast reaches after its target selection; no boss module of S3 dispels. A creature's cast through the runner
stays not built (Task 20's open points).

**Files:**
- Create: `src/engine/spells/dispel.ts`
- Modify: `src/engine/spells/data.ts` (EFFECT.DISPEL 38), `src/engine/spells/mods.ts` (OP.RESIST_DISPEL_CHANCE 28)
- Modify: `src/engine/spells/cast.ts` (EFFECTS_BUILT += 38; effectHit's DISPEL case)
- Modify: `src/engine/spells/castable.ts` (the refusal "dispel"), `src/tactics/labels.ts` (its words: GlobalStrings SPELL_FAILED_NOTHING_TO_DISPEL in
  enGB and deDE, read with `node tools/agent.ts lua "SPELL_FAILED_NOTHING_TO_DISPEL"` in each locale, used verbatim)
- Modify: `src/engine/spells/auras.ts` (reduceStacks), `src/engine/spells/hooks.ts` (AuraScript.afterDispel)
- Modify: `src/engine/spells/scripts/druid.ts` (Lifebloom's afterDispel), `src/engine/spells/procs.ts` (2782), `src/engine/character/specs.ts` (KITS += 2782)
- Modify: `tests/druid-helpers.ts` (`threeLifeblooms`)
- Test: `tests/engine-druid-dispel.test.ts`

- [ ] **Step 1: Write the failing test**

Add to `tests/druid-helpers.ts`:

```ts
/** A decider for the lab built after it: three Lifeblooms at Valdris (the lab's unit 1), then nothing. */
export function threeLifeblooms(): Decider {
  let n = 0;
  return () => (n < 3 ? (n++, { spell: 48451, target: 1 }) : null);
}
```

Create `tests/engine-druid-dispel.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { effectDispel } from "../src/engine/spells/dispel.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { healingDone, healingTaken } from "../src/engine/spells/heal.ts";
import { calcValue } from "../src/engine/spells/damage.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castOnce, druidLab, threeLifeblooms } from "./druid-helpers.ts";

const f = Math.fround;
const REMOVE_CURSE = 2782, CURSE_OF_TORPOR = 71237, LIFEBLOOM = 48451, BLOOM = 33778, MANA_BACK = 64372;

/** A magic dispel for the tests: Remove Curse's record with DISPEL_MAGIC 1 as its effect's misc. */
function magicDispel(t: { after: (fn: () => void) => void }): number {
  const r = structuredClone(recordOf(REMOVE_CURSE)!);
  r.effects = r.effects.map((e) => ({ ...e, misc: 1 }));
  t.after(defineSpellForTest(991501, r));
  POSITIVITY_CHECKED.add(991501);
  t.after(() => POSITIVITY_CHECKED.delete(991501));
  return 991501;
}

test("Remove Curse at a friend without a curse: SPELL_FAILED_NOTHING_TO_DISPEL (S l.6326–6330)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: REMOVE_CURSE, target: tank.id }, 0), "dispel");
});

test("Remove Curse takes Deathwhisper's Curse of Torpor off Valdris (a module aura, DISPEL_CURSE: no positivity rule for a curse)", () => {
  const lab = druidLab(castOnce(REMOVE_CURSE, () => lab.tank), { enable: true });
  const { world, druid, tank, dummy, systems } = lab;
  addAura(world, tank, CURSE_OF_TORPOR, 15_000, dummy);
  run(world, 100, systems);
  assert.ok(!tank.auras.some((a) => a.spell === CURSE_OF_TORPOR));
  assert.ok(eventsOf(world.events, "aura").some((e) => e.spell === CURSE_OF_TORPOR && !e.on));
  // The friendly target's assist threat 0 (SE l.2785–2787) and Remove Curse's SpellLevel: the druid is on the dummy's list.
  assert.ok(dummy.threat[druid.id] !== undefined);
});

test("a friend removes no positive magic (U l.5720–5726): a magic dispel at Valdris under the druid's Lifebloom has nothing to dispel", (t) => {
  const id = magicDispel(t);
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 4000, systems);
  assert.equal(tank.auras.find((a) => a.spell === LIFEBLOOM)?.stacks, 3);
  assert.equal(canCast(world, druid, { spell: id, target: tank.id }, world.time), "dispel");
});

test("an enemy's magic dispel takes one stack of Lifebloom at 70 % (Subtlety's +30 resist, SA l.1255–1274); a success blooms for 1 stack (D l.681–702)", (t) => {
  const id = magicDispel(t);
  const spell = spellInfo(id);
  let success = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const { world, druid, tank, dummy, systems } = druidLab(threeLifeblooms(), { enable: true, seed });
    run(world, 4000, systems);
    const held = tank.auras.find((a) => a.spell === LIFEBLOOM)!;
    assert.equal(held.stacks, 3);
    effectDispel(world, dummy, tank, spell, spell.effects[0]!, unitRng(world, dummy), world.time);
    const blooms = casterState(druid)!.heals.filter((h) => h.spell === BLOOM);
    if (held.stacks === 2) {
      success++;
      assert.equal(blooms.length, 1);
      // 776 × 1 removed, done with stack 1, taken (Valdris holds the Tree aura's +6 %).
      const amount = calcValue(druid, { ...recordOf(LIFEBLOOM)!, id: LIFEBLOOM }, 1, unitRng(world, druid));
      const heal = healingTaken(druid, tank, spellInfo(BLOOM), healingDone(druid, tank, spellInfo(BLOOM), 1, amount, undefined, { stack: 1 }));
      assert.ok(blooms[0]!.heal === heal || (blooms[0]!.crit && blooms[0]!.heal === heal + Math.trunc(heal / 2)), `${blooms[0]!.heal} vs ${heal}`);
      // CalculatePct(3496, 28) × 1 / 2: 978 / 2 = 489.
      const back = eventsOf(world.events, "power").filter((e) => e.spell === MANA_BACK).at(-1)!;
      assert.equal(back.amount, Math.trunc(Math.trunc(f(f(3496 * 28) / 100)) / 2));
    } else {
      assert.equal(held.stacks, 3, "a failed dispel leaves it");
      assert.equal(blooms.length, 0);
    }
  }
  const p = 0.7, sd = Math.sqrt(200 * p * (1 - p));
  assert.ok(Math.abs(success - 200 * p) < 4 * sd, `${success} of 200`);
});
```

(Three Lifeblooms land within 4 s: Gift of the Earthmother's GCD at the premade's haste is near 1 s, Task 5. The bloom's calcValue draws no roll:
DieSides 1, damage.ts calcValue rolls only for `dieSides > 1`.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-dispel.test.ts`
Expected: FAIL: dispel.ts and threeLifeblooms missing; then Remove Curse's effect 38 is not built.

- [ ] **Step 3: dispel.ts**

Read first: `grep -n "MOD_DISPEL_RESIST" .pb-build/src/server/game/Spells/Auras/SpellAuraDefines.h` and
`grep -n "DISPEL_REMOVES_CHARGES\|NO_IMMUNITIES" .pb-build/src/server/shared/SharedDefines.h`; write their values into the constants below
(read 25 Nov 2026: SPELL_AURA_MOD_DISPEL_RESIST 235, SpellAuraDefines.h l.298; SPELL_ATTR7_DISPEL_REMOVES_CHARGES 0x00000400, SharedDefines.h l.639; SPELL_ATTR1_INITIATE_COMBAT 0x200, l.416; roll_chance_i is `chance > irand(0, 99)`, Random.h l.63–66).

Create `src/engine/spells/dispel.ts`:

```ts
// Dispels (stage S3a2): GetDispellableAuraList (U l.5682–5742), Spell::EffectDispel (SE l.2721–2817) and RemoveAurasDueToSpellByDispel
// (U l.5002–5022) with the AfterDispel hook; CheckCast's NOTHING_TO_DISPEL (S l.6286–6332) is castable.ts's. The random pick and the roll come
// from the dispelling caster's unit stream (urand and roll_chance_i draw from the server's one generator; ours is per unit, as everywhere).

import type { Aura, Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { range, type Rng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { moduleCastOf, recordHasAttr, recordOf, scriptNamesOf, spellInfo, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, auraSum, OP, type CastContext } from "./mods.ts";
import { isPositiveSpell } from "./procs.ts";
import { forwardAssistThreat } from "./cast.ts";
import { effectValue } from "./damage.ts";
import { isInRaidWith } from "./friendly.ts";
import { reduceStacks } from "./auras.ts";
import { auraScripts, inScript } from "./hooks.ts";

const DISPEL_MAGIC = 1, MECHANIC_BANISH = 18, MOD_DISPEL_RESIST = 235;
const DISPEL_REMOVES_CHARGES = { ex: 7, bit: 0x00000400 };

/** An aura's Dispel: a runner aura's record's; a module aura's from its module cast (bosses/casts.ts export); else none. */
function dispelOf(aura: Aura): number {
  if (aura.since !== undefined) return recordOf(aura.spell)?.dispel ?? 0;
  return isModuleCast(aura.spell) ? moduleCastOf(aura.spell).dispel : 0;
}

/** GetDispellableAuraList (U l.5682–5742): the target's auras the mask meets, each with its count (charges or stacks). */
export function dispellableList(caster: Unit, target: Unit, mask: number): { aura: Aura; count: number }[] {
  const friendly = isInRaidWith(caster, target);
  const out: { aura: Aura; count: number }[] = [];
  for (const aura of target.auras) {
    const type = dispelOf(aura);
    if (!type || !((1 << type) & mask)) continue;
    const record = recordOf(aura.spell);
    if (type === DISPEL_MAGIC) {
      if (aura.since === undefined) throw new Error(`${target.name}'s module aura ${aura.spell}: a magic dispel needs its positivity, not built`);
      // Not a positive aura of a friend, nor a negative one of an enemy (l.5720–5726).
      if (isPositiveSpell(spellInfo(aura.spell)) === friendly) continue;
    }
    if (record?.mechanic === MECHANIC_BANISH) throw new Error(`aura ${aura.spell}: a banish's dispel (U l.5729–5732) is not built`);
    const count = record && recordHasAttr(record, DISPEL_REMOVES_CHARGES) ? aura.charges ?? 0 : aura.stacks ?? 1;
    if (count > 0) out.push({ aura, count });
  }
  return out;
}

/** Aura::CalcDispelChance (SA l.1255–1274): 100 − the aura caster's RESIST_DISPEL_CHANCE − (offensive) the target's MOD_DISPEL_RESIST, in 0–100. */
function dispelChance(world: World, aura: Aura, target: Unit, offensive: boolean): number {
  let resist = 0;
  const auraCaster = world.units[aura.source];
  if (auraCaster?.sheet && aura.since !== undefined) resist = Math.trunc(applyModF(auraCaster, spellInfo(aura.spell), OP.RESIST_DISPEL_CHANCE, 0));
  if (offensive) resist += auraSum(target, MOD_DISPEL_RESIST);
  return 100 - Math.min(100, Math.max(0, resist));
}

/** Spell::EffectDispel (SE l.2721–2817) at HIT_TARGET. */
export function effectDispel(world: World, caster: Unit, target: Unit, spell: SpellInfo, e: EffectData, rng: Rng, at: number, ctx?: CastContext): void {
  const list = dispellableList(caster, target, 1 << e.misc);
  if (!list.length) return;
  const friendly = isInRaidWith(caster, target);
  const count = effectValue(caster, spell, e, rng, ctx);
  const success: { aura: Aura; removed: number }[] = [];
  for (let n = 0; n < count && list.length;) {
    const i = range(rng, 0, list.length - 1);
    const entry = list[i]!;
    const chance = dispelChance(world, entry.aura, target, !friendly);
    if (!chance) { list.splice(i, 1); continue; }
    // roll_chance_i (Random.h): irand(0, 99) < chance.
    if (range(rng, 0, 99) < chance) {
      const known = success.find((s) => s.aura === entry.aura);
      if (known) known.removed++; else success.push({ aura: entry.aura, removed: 1 });
      if (--entry.count <= 0) list.splice(i, 1);
    }
    n++;
  }
  if (friendly) forwardAssistThreat(world, caster, target, 0, spell);
  for (const { aura, removed } of success) {
    emit(world, { e: "dispel", source: caster.id, unit: target.id, spell: spell.id, aura: aura.spell });
    if (aura.since === undefined) removeAuraEntry(world, target, aura, "enemySpell", at);
    else reduceStacks(world, target, aura, removed, at);
    for (const name of scriptNamesOf(aura.spell)) {
      const hook = auraScripts[name]?.afterDispel;
      if (hook) inScript(name, () => hook(world, target, aura, removed, at));
    }
  }
}
```

`isModuleCast(id)`: data.ts, `D.moduleCasts[id] !== undefined`. stream.ts gains the event `{ e: "dispel"; source; unit; spell; aura }`
(SMSG_SPELLDISPELLOG, SE l.2792–2803); no golden run dispels. A charges-based aura (DISPEL_REMOVES_CHARGES) goes through ModCharges: an error in
reduceStacks until met.

auras.ts reduceStacks:

```ts
/**
 * Aura::ModStackAmount(−removed, AURA_REMOVE_BY_ENEMY_SPELL) (SA l.1083–1113): at 0 or below the aura goes (mode "enemySpell"); else no refresh
 * (stackAmount < GetStackAmount, l.1100), SetStackAmount: each effect's amount recalculated with the caster (SA l.1048–1078: the HoT's periodic
 * amount too, its timer kept), the aura event with the stacks.
 */
export function reduceStacks(world: World, holder: Unit, aura: Aura, removed: number, at: number): void {
  const left = (aura.stacks ?? 1) - removed;
  if (left <= 0) { removeAuraEntry(world, holder, aura, "enemySpell", at); return; }
  const caster = world.units[aura.source];
  if (!caster) throw new Error(`aura ${aura.spell}: SetStackAmount without its caster (SA l.1052–1061) is not built`);
  aura.stacks = left;
  recalculateAmounts(world, caster, holder, aura, at); // the applyAura amount path, factored out: values × stacks, each periodic's amount, timers kept
  emit(world, { e: "aura", unit: holder.id, spell: aura.spell, on: true, source: caster.id, stacks: left });
}
```

applyAura's amount computation (CalcValue, DoEffectCalcAmount, × stacks, periodicOf's amounts) moves into `recalculateAmounts`, which applyAura
calls; for reduceStacks it keeps each periodic's `next`, `tick` and `every` and takes only the new `amount` (ChangeAmount, SAE l.713–745, does not
touch the timer).

- [ ] **Step 4: The cast's path**

data.ts: EFFECT.DISPEL 38. mods.ts: OP.RESIST_DISPEL_CHANCE 28. cast.ts: EFFECTS_BUILT gains 38; effectHit:
`case EFFECT.DISPEL: effectDispel(world, caster, unit, spell, e, rng, at, ctx); return;`. castable.ts planCast: read S l.6252 (the range) and
l.6286 (the dispel check) and keep their order; a spell all of whose effects are DISPEL, none targeting an area (cast.ts isTargetingArea), without
SPELL_ATTR1_INITIATE_COMBAT, whose target gives an empty `dispellableList(caster, target, mask)` (the mask the OR of 1 << each effect's misc) is
"dispel". CastRefusal gains "dispel"; labels.ts its words.

- [ ] **Step 5: Lifebloom's AfterDispel**

hooks.ts AuraScript gains `afterDispel?: (world: World, holder: Unit, aura: Aura, removed: number, at: number) => void` (CallScriptAfterDispel,
U l.5021). In scripts/druid.ts, spell_dru_lifebloom gains:

```ts
  afterDispel: (world, holder, aura, removed, at) => {
    const caster = world.units[aura.source];
    // Effects[EFFECT_1].CalcValue(caster ? caster : target) × the removed charges (l.688).
    const by = caster ?? holder;
    let heal = calcValue(by, { ...recordOf(aura.spell)!, id: aura.spell }, 1, unitRng(world, by)) * removed;
    if (caster) {
      const bloom = spellInfo(LIFEBLOOM_FINAL_HEAL);
      heal = healingDone(caster, holder, bloom, 1, heal, undefined, { stack: removed });
      heal = healingTaken(caster, holder, bloom, heal);
      // CalculatePct(GetCreateMana, ManaCostPercentage) × removed / 2 (l.692), int32 at each step.
      const mana = Math.trunc((pctOf(caster.sheet!.baseMana, spellInfo(aura.spell).cast.manaCostPct) * removed) / 2);
      if (AURA_OF_DESPAIR.some((id) => holds(caster, id))) throw new Error(`${caster.name}: Aura of Despair's halving (D l.693–694) is not built`);
      castTriggered(world, caster, caster, LIFEBLOOM_ENERGIZE, at, { amounts: { 0: mana } });
    }
    castTriggered(world, holder, holder, LIFEBLOOM_FINAL_HEAL, at, { amounts: { 0: heal }, ...(caster ? { originalCaster: caster.id } : {}) });
  },
```

- [ ] **Step 6: Kit, positivity, run, stage**

POSITIVITY_CHECKED += 2782 (a DISPEL at 21; no aura; Attributes 0x10000; check spell_custom_attr). KITS += 2782. Run `node tools/character-data.ts`;
`node --test tests/engine-druid-dispel.test.ts` PASS; `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`).
`git add src/engine/spells/dispel.ts src/engine/spells/data.ts src/engine/spells/mods.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/tactics/labels.ts src/engine/spells/auras.ts src/engine/spells/hooks.ts src/engine/spells/scripts/druid.ts src/engine/spells/procs.ts src/engine/stream.ts src/engine/character/specs.ts tests/druid-helpers.ts tests/engine-druid-dispel.test.ts`

---

### Task 16: Procs I: procs per minute, Omen of Clarity and Clearcasting, Nature's Grace

- **PPM** (CalcProcChance SA l.2398–2435): with damage or heal info and a rate, the chance is GetPPMProcChance(speed, ppm, aura) (U l.10288–10300:
  the rate with SPELLMOD_PROC_PER_MINUTE of the caster, then speed × rate / 600): speed is the attack time for a spell-less event or a melee or
  ranged spell, else the spell's base cast time (SpellCastTimes, at least 1500). Then SPELLMOD_CHANCE_OF_SUCCESS (l.2425–2427). procs.ts
  procChance replaces ppmNotBuilt; checkProcAura no longer refuses a rate. (SPELLMOD_PROC_PER_MINUTE 26, SpellDefines.h l.110: mods.ts OP gains it.)
- **Omen of Clarity 16864** (D l.233–289): its CheckProc (no spell: true; passive: false; CREATE_ITEM or ENERGIZE effect: false; a melee-class
  event only for next-swing spells; a spell without SPELL_ATTR0_CU_DIRECT_DAMAGE or _NO_INITIAL_THREAT: a druid spell that is not a shapeshift,
  else false; Revitalize's icon 2862: false). The custom attributes come from SpellMgr::LoadSpellInfoCustomAttr: SPELL_ATTR0_CU_DIRECT_DAMAGE for a
  spell with SCHOOL_DAMAGE … (read SM l.3335–3420 for the exact list; threat.ts noInitialThreat has the NO_INITIAL_THREAT part). Its HandleProc casts
  70721 only with the T10 Balance bonus 70718 (not held): an error where held. The default proc casts Clearcasting 16870.
- **Clearcasting 16870**: SPELLMOD_COST −100 % on its mask; spell_proc phase CAST, attributes REQ_MANA_COST | REQ_SPELLMOD: the charge goes at
  the CAST of a cast that took it (built in S1b for the mage's 12536).
- **Nature's Grace 61346** (rank 3 of −16880): schools nature and arcane, its family masks, phase CAST | HIT, hit mask CRITICAL: a heal's crit at
  HIT procs 16886 (MOD_CASTING_SPEED_NOT_STACK +20, 3 s), held haste castSpeedOf reads.

**Files:** procs.ts (procChance, checkProcAura), threat.ts or data.ts (customAttr: DIRECT_DAMAGE), scripts/druid.ts (spell_dru_omen_of_clarity),
casts.ts, procs.ts positivity (16870, 16886), tests/engine-druid-procs.test.ts; the lab's keep gains 16864, 61346.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { ppmChance } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { druidLab } from "./druid-helpers.ts";

test("Omen of Clarity: 3.5 per minute at the spell's base cast time, at least 1.5 s (SA l.2405–2421, U l.10288–10300)", () => {
  const { druid } = druidLab(() => null, { enable: true, keep: [16864] });
  assert.equal(ppmChance(druid, 16864, spellInfo(48378)), Math.fround(3000 * 3.5 / 600));
  assert.equal(ppmChance(druid, 16864, spellInfo(48441)), Math.fround(1500 * 3.5 / 600));
});

test("Omen of Clarity over 400 Rejuvenations: the Clearcasting rate within 4 σ of 8.75 %; never from Revitalize", () => {
  let procs = 0, casts = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lab = druidLab((_w, u) => ({ spell: 48441, target: lab.tank.id }), { enable: true, seed, keep: [16864] });
    lab.druid.power = lab.druid.maxPower;
    run(lab.world, 15_000, lab.systems);
    casts += eventsOf(lab.world.events, "spell").filter((e) => e.spell === 48441 && e.unit === lab.druid.id).length;
    procs += eventsOf(lab.world.events, "aura").filter((e) => e.spell === 16870 && e.on).length;
  }
  const p = 1500 * 3.5 / 600 / 100, sd = Math.sqrt(casts * p * (1 - p));
  assert.ok(Math.abs(procs - casts * p) < 4 * sd, `${procs} of ${casts}`);
});

test("Nature's Grace: a heal crit gives 16886, +20 % casting speed for 3 s (castSpeedOf reads the held MOD_CASTING_SPEED_NOT_STACK)", () => {
  const sheet = alwaysCrit(druidSheet([61346]));
  const lab = druidLab(castSequence([{ spell: 48378, target: 1 }, { spell: 48378, target: 1 }]), { enable: true, sheet });
  const { world, druid, systems } = lab;
  const plain = castTimeOf(druid, spellInfo(48378));
  run(world, plain + 50, systems);
  assert.ok(druid.auras.some((a) => a.spell === 16886));
  const hasted = castTimeOf(druid, spellInfo(48378));
  assert.equal(hasted, Math.trunc(f(3000 * castSpeedOf(druid))));
  assert.ok(hasted < plain);
});
```

`alwaysCrit(sheet)` (tests/druid-helpers.ts, made here): the sheet with `spellCritBySchool` all 100 (a copy; the crit roll reads the sheet's
field, rolls.ts critDoneChance), so every heal crits; Tasks 17 and 18 use it. Imports: `castTimeOf, castSpeedOf` (damage.ts), `castSequence`
(dk-helpers.ts), `druidSheet, alwaysCrit`, `const f = Math.fround`.

- [ ] **Step 2–4:** fail, build, export, tests, `npm test`, tsc, golden, stage.

---

### Task 17: Procs II: Living Seed, Revitalize, proc conditions, a model unit's taken procs

- **Living Seed 48500** (−48496, D l.713–762): spell_proc family masks [0x60, 0x2000002, 0] (Healing Touch, Regrowth; Nourish, Swiftmend), phase
  HIT, hit mask CRITICAL, chance 100 (the DBC's, "the code wins" point 11). OnEffectProc: PreventDefaultAction; with heal info and a proc target,
  CastCustomSpell 48504 at the proc target with BASE_POINT0 = CalculatePct(GetHeal, 30) (GetHeal: the heal before overheal and absorbs), triggered,
  with the aura effect. 48504 (the seed): a DUMMY on its holder, 15 s, one charge, its DBC proc flags (taken hits 0xa22a8) with spell_proc's spell
  type DAMAGE and PROC_ATTR_TRIGGERED_CAN_PROC; spell_dru_living_seed_proc (D l.742–762): PreventDefaultAction, the holder casts 48503 at itself with
  the aura's amount (no original caster passed: the holder is the healer); the charge goes.
- **Revitalize 48545** (−48539, D l.1562–1611): spell_proc DONE_PERIODIC, Rejuvenation and Wild Growth ([0x10, 0x4000000, 0]), spell type HEAL,
  phase HIT; its condition (below). OnEffectProc: PreventDefaultAction; **roll_chance_i(15) first (l.1579–1580)**, then by the action target's
  power type 48542 (mana), 48541 (rage), 48540 (energy), 48543 (runic power), cast by the actor at the target. 48542's EffectEnergize case:
  CalculatePct(the target's maximum mana, 1) (SE l.2029–2030).
- **Proc conditions** (procs.ts procEffectMask, after the REQ_SPELLMOD check, before DoCheckProc, SA l.2323–2327): every row of the spell must
  hold (ElseGroup 0; another ElseGroup: an error where met). CONDITION_AURA 1 (CM l.60–65): the unit (ConditionTarget 0 the actor, 1 the action
  target) holds an aura of spell value1 with effect value2 (HasAuraEffect: a held entry, or a sheet passive, with that effect); NegativeCondition
  flips it. Any other type: an error. checkProcAura no longer throws for type 1.
- **A model unit's taken procs (Fable's decision 5, 25 Nov 2026).** A model unit hit by a module or a model (combat.ts dealDamage's model branch)
  raises the victim's side of the proc event for the **runner auras it holds** (entries with `since`: a Living Seed); its sheet's passive auras stay
  its figure's, as today, and draw nothing. The event (procs.ts `procModelVictim`): no actor side (the module or model attacker raises none, as
  procModelMelee); a model's melee (spell 0) TAKEN_MELEE_AUTO_ATTACK with TAKEN_DAMAGE, physical, no spell; a module spell
  (moduleSpellInfo) its damage class's taken flag, negative, with TAKEN_DAMAGE; a tick (`extra.tick`) TAKEN_PERIODIC with TAKEN_DAMAGE; the hit
  mask NORMAL (CRITICAL with `extra.crit`); the spell type DAMAGE for damage dealt. A model unit holding no runner aura with a proc entry takes the
  path's first check and returns: no golden run has one, so the hashes stay.
- **Revitalize at a model unit** (decision 5): the 15 % roll is drawn (it comes before the power switch, l.1579–1580, so the actor's random stream
  is the one AzerothCore's order gives), and then nothing is given: a model unit keeps no mana ([I], declared in Task 20's open points).

**Files:**
- Modify: `src/engine/spells/procs.ts` (conditions; procModelVictim; `raise`'s held-only option)
- Modify: `src/engine/combat.ts` (dealDamage's model branch calls `takenHooks.modelVictim` after applyDamage), `src/engine/spells/hooks.ts`, `runner.ts`
  (sets the hook)
- Modify: `src/engine/spells/cast.ts` (ENERGIZE: 48542's case)
- Modify: `src/engine/spells/scripts/druid.ts` (spell_dru_living_seed, spell_dru_living_seed_proc, spell_dru_revitalize), `scripts/casts.ts`
  (48504, 48503, 48540–48543)
- Modify: `tools/character-data.ts` (the conditions' auras, 70405, join spellIds), procs.ts POSITIVITY_CHECKED (48504, 48503, 48540–48543)
- Test: `tests/engine-druid-seed.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-druid-seed.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { casterState, enableCaster } from "../src/engine/spells/runner.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { alwaysCrit, druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const HEALING_TOUCH = 48378, REJUVENATION = 48441, SEED = 48504, SEED_HEAL = 48503, REVITALIZE_MANA = 48542;

function plantSeed(opts: { tankOnRunner: boolean }) {
  const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }]), { enable: true, sheet: alwaysCrit(druidSheet([48500])) });
  if (opts.tankOnRunner) enableCaster(lab.tank);
  run(lab.world, 3500, lab.systems);
  return lab;
}

test("Living Seed: a Healing Touch crit plants 30 % of the heal on Valdris (on the runner); his next hit blooms it (D l.722–762)", () => {
  const { world, druid, tank, dummy } = plantSeed({ tankOnRunner: true });
  const ht = casterState(druid)!.heals.find((h) => h.spell === HEALING_TOUCH)!;
  assert.ok(ht.crit);
  const seed = tank.auras.find((a) => a.spell === SEED)!;
  assert.equal(seed.amounts![0], Math.trunc(f(f(ht.heal * 30) / 100)));
  dealDamage(world, dummy, tank, 0, 1000); // a model's swing: the runner's taken path (spells/taken.ts moduleDamage) raises his procs
  assert.ok(!tank.auras.some((a) => a.spell === SEED));
  const bloom = eventsOf(world.events, "heal").find((e) => e.spell === SEED_HEAL)!;
  assert.equal(bloom.unit, tank.id);
});

test("Living Seed on a model unit (Fable's decision 5): Valdris on the model blooms it at a model's hit too", () => {
  const { world, tank, dummy } = plantSeed({ tankOnRunner: false });
  const seed = tank.auras.find((a) => a.spell === SEED)!;
  const amount = seed.amounts![0]!;
  tank.hp = 1000;
  dealDamage(world, dummy, tank, 0, 500); // combat.ts dealDamage's model branch, then procModelVictim
  assert.ok(!tank.auras.some((a) => a.spell === SEED));
  const bloom = eventsOf(world.events, "heal").find((e) => e.spell === SEED_HEAL)!;
  assert.equal(bloom.unit, tank.id);
  assert.ok(bloom.amount <= amount + Math.trunc(amount / 2));
});

test("Revitalize: Rejuvenation ticks on the mage (on the runner) restore 1 % of her maximum mana at 15 % (D l.1579–1609, SE l.2029–2030)", () => {
  let ticks = 0, procs = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: 2 }), { enable: true, seed, keep: [48545] });
    enableCaster(lab.mage);
    lab.mage.power = 0;
    run(lab.world, 19_000, lab.systems);
    ticks += casterState(lab.druid)!.heals.filter((h) => h.spell === REJUVENATION && h.tick).length;
    const gains = eventsOf(lab.world.events, "power").filter((e) => e.spell === REVITALIZE_MANA);
    procs += gains.length;
    assert.ok(gains.every((e) => e.amount === Math.trunc(f(f(lab.mage.maxPower! * 1) / 100))));
  }
  const p = 0.15, sd = Math.sqrt(ticks * p * (1 - p));
  assert.ok(Math.abs(procs - ticks * p) < 4 * sd, `${procs} of ${ticks}`);
});

test("Revitalize at a model unit (Fable's decision 5): the 15 % roll is drawn, then nothing is given", () => {
  const lab = druidLab(() => null, { enable: true, keep: [48545] });
  const { world, druid, mage } = lab;
  const record = recordOf(48545)!;
  const hook = auraScripts["spell_dru_revitalize"]!.effectProc![0]!;
  const before = { ...druid.rng! };
  const ev = { actor: druid, target: mage, typeMask: 0x40000, spellTypeMask: 2, phase: 2, hitMask: 0x2000001, spell: null, school: 8, cast: null, damage: null, heal: 100, at: 0 };
  assert.equal(hook({ world, holder: druid, spell: 48545, record, held: null, ev, amount: () => 15 }), "prevent");
  // One draw: druid.rng advanced exactly as one next() call advances it.
  const once = { ...before };
  next(once);
  assert.deepEqual(druid.rng, once);
  assert.equal(eventsOf(world.events, "power").length, 0);
});

test("Revitalize's condition: no proc at a target holding Mutated Abomination 70405 (CONDITION_AURA negated, SA l.2323–2327)", () => {
  let procs = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: 2 }), { enable: true, seed, keep: [48545] });
    enableCaster(lab.mage);
    lab.mage.auras.push({ spell: 70405, until: Infinity, source: lab.mage.id });
    run(lab.world, 19_000, lab.systems);
    procs += eventsOf(lab.world.events, "power").filter((e) => e.spell === REVITALIZE_MANA).length;
  }
  assert.equal(procs, 0);
});
```

(Import `next` from `../src/engine/rng.ts`. In the lab, `unitRng(world, druid)` makes `druid.rng` on first use; the Revitalize hook test calls
`unitRng(world, druid)` once before copying it, so that the stream exists. The mage is unit 2.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-druid-seed.test.ts`
Expected: FAIL: the scripts are not built; procOf's conditions throw (Task 1's temporary throw).

- [ ] **Step 3: The conditions**

procs.ts, in procEffectMask after the REQ_SPELLMOD check:

```ts
  // Conditions (SA l.2323–2327): ConditionSourceInfo(actor, actionTarget); all rows of ElseGroup 0 must hold.
  for (const c of procConditionsOf(c0.spell)) {
    if (c.elseGroup !== 0) throw new Error(`aura ${c0.spell}: a proc condition's ElseGroup ${c.elseGroup} is not built`);
    if (c.type !== 1) throw new Error(`aura ${c0.spell}: proc condition type ${c.type} (ConditionMgr) is not built`);
    const unit = c.target === 0 ? ev.actor : ev.target;
    // CONDITION_AURA (CM l.60–65): Unit::HasAuraEffect(value1, value2).
    const met = !!unit && hasAuraEffect(unit, c.value1, c.value2);
    if (met === c.negative) return 0;
  }
```

(`c0` stands for the candidate, the function's `c`: rename the loop variable `row`.) `hasAuraEffect(unit, spell, i)`: a held entry of that
spell whose record has effect i, or a sheet passive with it (common.ts, next to `holds`). checkProcAura accepts type 1 conditions and throws on others.

- [ ] **Step 4: A model unit's taken procs**

procs.ts:

```ts
/**
 * A model unit hit by a module or a model (combat.ts dealDamage's model branch; Fable's decision 5, 25 Nov 2026): the victim's side of the proc
 * event, for the runner auras it holds only (its sheet's passives are its figure's). No actor side (procModelMelee's rule for a model attacker; a
 * module creature's procs are not built). The flags: a model's melee (spell 0) TAKEN_MELEE_AUTO_ATTACK, a module spell its class's taken flag
 * (negative), a tick TAKEN_PERIODIC; TAKEN_DAMAGE for damage dealt; the hit mask NORMAL or CRITICAL.
 */
export function procModelVictim(world: World, source: Unit, victim: Unit, spell: number, dealt: number, extra: DamageExtra, at: number): void {
  if (!victim.auras.some((a) => a.since !== undefined && procOf(a.spell))) return;
  if (!canProc(victim)) return;
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  const taken = extra.tick ? P.TAKEN_PERIODIC : info ? classFlags(info, false)[1] : P.TAKEN_MELEE_AUTO_ATTACK;
  const ev = { actor: source, target: victim, typeMask: taken | (dealt > 0 ? P.TAKEN_DAMAGE : 0), spellTypeMask: dealt > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL,
    phase: PHASE.HIT, hitMask: (extra.tick ? HIT.INTERNAL_DOT : 0) | (extra.crit ? HIT.CRITICAL : HIT.NORMAL), spell: info, school: info?.school ?? 1, cast: null, damage: dealt, at };
  raise(world, ev, ev, false, { heldOnly: true });
}
```

`raise` and `prepare` gain `opts.heldOnly`: candidatesOf without the sheet's passives. combat.ts dealDamage, model branch: compute `landed`,
`applyDamage(...)`, then `takenHooks.modelVictim?.(world, source, unit, spell, landed, extra, world.time)`; runner.ts sets
`takenHooks.modelVictim = procModelVictim` (hooks.ts takenHooks gains the slot). The dealt amount: applyDamage's (it returns it; today it returns
void: make it return `dealt`).

- [ ] **Step 5: The scripts**

```ts
const LIVING_SEED_PROC = 48504, LIVING_SEED_HEAL = 48503;
const REVITALIZE = { [POWER.MANA]: 48542, 1: 48541, 3: 48540, [POWER.RUNIC_POWER]: 48543 } as Record<number, number>;

// -48496 Living Seed (D l.713–740): PreventDefaultAction; with heal info and a proc target, 48504 at it with CalculatePct(GetHeal, amount).
auraScripts["spell_dru_living_seed"] = {
  effectProc: {
    0: (c) => {
      if (c.ev.heal === undefined || !c.ev.target) return "prevent";
      const amount = pctOf(c.ev.heal, c.amount(0));
      castTriggered(c.world, c.holder, c.ev.target, LIVING_SEED_PROC, c.ev.at, { amounts: { 0: amount }, triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_living_seed,
};
// 48504 Living Seed (D l.742–762): PreventDefaultAction; the holder casts 48503 at itself with the aura's amount.
auraScripts["spell_dru_living_seed_proc"] = {
  effectProc: { 0: (c) => { castTriggered(c.world, c.holder, c.holder, LIVING_SEED_HEAL, c.ev.at, { amounts: { 0: c.amount(0) }, triggeredBy: c.spell }); return "prevent"; } },
  casts: SCRIPT_CASTS.spell_dru_living_seed_proc,
};
// -48539 Revitalize (D l.1562–1611): PreventDefaultAction; roll_chance_i(amount) first; then by the action target's power type, the actor casts.
auraScripts["spell_dru_revitalize"] = {
  effectProc: {
    0: (c) => {
      const rng = unitRng(c.world, c.holder);
      if (!(c.amount(0) > range(rng, 0, 99))) return "prevent";
      const target = c.ev.target!;
      const power = casterState(target)?.powerType;
      // A model unit keeps no power (Fable's decision 5): the roll is drawn, nothing is given ([I]).
      if (power === undefined) return "prevent";
      const id = REVITALIZE[power];
      if (id === undefined) return "prevent"; // the default case (l.1602–1603)
      castTriggered(c.world, c.ev.actor, target, id, c.ev.at, { triggeredBy: c.spell });
      return "prevent";
    },
  },
  casts: SCRIPT_CASTS.spell_dru_revitalize,
};
```

(The roll draws from the holder's stream, the druid's: roll_chance_i is the server's generator; the holder is the actor here, since Revitalize
is the druid's passive.) casts.ts: `spell_dru_living_seed: [48504]`, `spell_dru_living_seed_proc: [48503]`, `spell_dru_revitalize: [48540, 48541,
48542, 48543]`. 48541 (rage) and 48540 (energy) at a runner unit: no runner unit has rage or energy, so the switch never reaches them; checkKit
checks them as declared casts (ENERGIZE of power 1 and 3 is cast.ts's error "energize of power … is not built": add 48540 and 48541 to the
"Not in S3" list instead of the casts, and let the script throw for those power types, naming the list).

cast.ts ENERGIZE, before the power checks: `if (spell.id === 48542) value = pctOf(unit.maxPower!, value);` (SE l.2029–2030: CalculatePct of the
target's maximum mana).

- [ ] **Step 6: Export, positivity, run, stage**

tools/character-data.ts: the auras the conditions name (value1 of each type-1 row: 70405) join spellIds. POSITIVITY_CHECKED gains 48504 (a DUMMY
at 21), 48503 (a HEAL at 1), 48542, 48543 (ENERGIZE at 21), with notes. The lab's default keep strips 48500 and 48545 unless named.
`node tools/character-data.ts`; `node --test tests/engine-druid-seed.test.ts` PASS; `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`
(`all 36 runs identical`). `git add` the files named.

---

### Task 18: The T10 4P bonus: a Rejuvenation at another raid member

70664 (spell_dru_t10_restoration_4p_bonus_dummy, D l.1859–1899): spell_proc DONE_PERIODIC, Rejuvenation ([0x10]), spell type HEAL, phase HIT; the
DBC's chance 2 % (procChance 2, the row's Chance 0). CheckProc: an event spell other than 70691 itself; heal info with a heal above 0; a player
actor; `caster->GetGroup() || caster != eventInfo.GetActionTarget()` (in the raid: always). HandleProc: PreventDefaultAction;
CastCustomSpell(70691, BASE_POINT0 = GetHeal, nullptr, triggered, the aura effect).

70691 (spell_dru_t10_restoration_4p_bonus, D l.1152–1194; SIC l.1270–1274: SPELL_ATTR3_IGNORE_CASTER_MODIFIERS): PERIODIC_HEAL every 3 s for 15 s at
TARGET_DEST_CASTER 18 with TARGET_UNIT_DEST_AREA_ALLY 31, 40 yd (SpellRadius 23). Cast at no target: TARGET_DEST_CASTER puts the destination on the
caster's position (SelectImplicitCasterDestTargets, S l.1431, the rule cast.ts isCasterArea cites). FilterTargets on effect 0 (OnObjectAreaTargetSelect):
without a group the caster alone; else without the explicit target (none here), the units in the caster's raid without
`GetAuraEffect(SPELL_AURA_PERIODIC_HEAL, SPELLFAMILY_DRUID, 64, EFFECT_0)`, sorted by health percent, the first; none: FinishCast(SPELL_FAILED_DONT_REPORT).
That GetAuraEffect is the 4-argument overload (type, family, iconId, effIndex), UH l.1451: an aura of PERIODIC_HEAL, family 7, **SpellIconID 64**,
effect 0: Rejuvenation's icon (Spell.dbc field 133: confirm 64 with `node tools/spell-dump.ts 48441` or characters.json's `icon` once exported). Its
amount: IGNORE_CASTER_MODIFIERS: no done percent (U l.9286–9287), no spell mod (IsAffectedBySpellMod SI l.1356–1360), coefficient 0 (no bonus row,
BonusMultiplier 0): the tick is BASE_POINT0 as given; the taken step at the tick as any.

**Files:** cast.ts (targetKind "allyCasterArea": 18/31), scripts/druid.ts (both scripts), casts.ts (`spell_dru_t10_restoration_4p_bonus_dummy: [70691]`,
`spell_dru_t10_restoration_4p_bonus: []`), tools/character-data.ts (SIC l.1270–1274 for 70691), procs.ts (70691 positivity), tests/engine-druid-t10.test.ts.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, T10_REJUVENATION = 70691;

test("the T10 4P: 2 % of Rejuvenation's ticks cast 70691 with the tick's heal at the lowest raid member without a Rejuvenation (D l.1152–1194, l.1859–1899)", () => {
  let ticks = 0, procs = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: 1 }), { enable: true, seed, keep: [70664] });
    const { world, druid, tank, mage, systems } = lab;
    mage.hp = Math.trunc(mage.maxHp * 0.3); // the lowest by percent; Valdris holds Rejuvenation; Khaonan is full
    run(world, 19_000, systems);
    const log = casterState(druid)!.heals;
    ticks += log.filter((h) => h.spell === REJUVENATION && h.tick && h.target === tank.id).length;
    const t10 = mage.auras.filter((a) => a.spell === T10_REJUVENATION);
    procs += world.events.filter((e) => e.e === "aura" && e.spell === T10_REJUVENATION && e.on).length;
    for (const a of t10) {
      // Its tick amount is the triggering tick's heal (BASE_POINT0, IGNORE_CASTER_MODIFIERS: no done step).
      assert.ok(log.some((h) => h.spell === REJUVENATION && h.tick && h.heal === a.periodic!.amount), "the tick's heal");
      assert.equal(a.until - a.since!, 15_000);
    }
    assert.ok(!tank.auras.some((a) => a.spell === T10_REJUVENATION), "not on a unit with a druid's Rejuvenation");
  }
  const p = 0.02, sd = Math.sqrt(ticks * p * (1 - p));
  assert.ok(Math.abs(procs - ticks * p) < 4 * sd, `${procs} of ${ticks}`);
  assert.ok(procs > 0);
});

test("the T10 4P with nobody to take it (everyone holds a Rejuvenation or is the explicit target): SPELL_FAILED_DONT_REPORT, nothing cast", () => {
  // Valdris, the mage and Khaonan each under the druid's Rejuvenation: FilterTargets finds none (l.1176–1181).
  let cast = 0;
  for (let seed = 1; seed <= 60; seed++) {
    let n = 0;
    const lab = druidLab((_w, _u) => (n < 3 ? { spell: REJUVENATION, target: n++ } : null), { enable: true, seed, keep: [70664] });
    run(lab.world, 19_000, lab.systems);
    cast += lab.world.events.filter((e) => e.e === "aura" && e.spell === T10_REJUVENATION).length;
  }
  assert.equal(cast, 0);
});
```

(The proc's rate test is coarse: 150 seeds × 6 ticks ≈ 900 ticks, 18 procs expected; a 4 σ band. 70691's 15 s duration: no Nature's Splendor,
IGNORE_CASTER_MODIFIERS.)

- [ ] **Step 2: Run it to see it fail.** Expected: FAIL: the scripts and the 18/31 target kind are not built.

- [ ] **Step 3: Build**

cast.ts: `isAllyAreaAtCaster = (spell) => spell.effects.every((e) => e.target === 18 && e.targetB === 31)`: targetKind "allyCasterArea", effectTargets
the raid's living players within the radius of the caster's position (exact 3D distance), by unit id, then the script's areaTargets hook (Task 12).
A hook that returns an empty list with "dontReport" ends the cast: `areaTargets` may return `"finish"` (FinishCast(SPELL_FAILED_DONT_REPORT)): the
cast stops before its launch, nothing is logged. castTriggered at no target (`explicit` null) is allowed for a destination-at-caster kind.
Scripts:

```ts
// 70664 (D l.1859–1899): CheckProc, then 70691 with the heal as BASE_POINT0, at no target.
auraScripts["spell_dru_t10_restoration_4p_bonus_dummy"] = {
  checkProc: (c) => !!c.ev.spell && c.ev.spell.id !== T10_REJUVENATION && (c.ev.heal ?? 0) > 0 && c.ev.actor.kind === "player"
    && (inWorld(c.world).some((u) => u !== c.ev.actor && isInRaidWith(c.ev.actor, u)) || c.ev.actor !== c.ev.target),
  effectProc: { 0: (c) => { castTriggered(c.world, c.ev.actor, null, T10_REJUVENATION, c.ev.at, { amounts: { 0: c.ev.heal! }, triggeredBy: c.spell }); return "prevent"; } },
  casts: SCRIPT_CASTS.spell_dru_t10_restoration_4p_bonus_dummy,
};
// 70691 (D l.1152–1194): FilterTargets on effect 0.
spellScripts["spell_dru_t10_restoration_4p_bonus"] = {
  areaTargets: {
    0: (world, caster, targets) => {
      const inGroup = inWorld(world).some((u) => u !== caster && isInRaidWith(caster, u));
      if (!inGroup) return [caster];
      const pct = (u: Unit) => (u.maxHp ? f(f(u.hp) / f(u.maxHp)) : 0);
      const left = targets.filter((u) => isInRaidWith(caster, u) && !hasRejuvenationByIcon(u));
      if (!left.length) return "finish";
      return [[...left].sort((a, b) => pct(a) - pct(b))[0]!];
    },
  },
  casts: SCRIPT_CASTS.spell_dru_t10_restoration_4p_bonus,
};
```

`hasRejuvenationByIcon(u)`: common.ts auraEffectByIcon(u, PERIODIC_HEAL 8, 7, 64, 0) !== undefined (GetAuraEffect(type, family, icon, effIndex),
U l.5597–5609). The `checkProc`'s group rule: "GetGroup()": the raid (the lab's three players). tools/character-data.ts CORRECTIONS (file order):
`// SIC l.1270–1274: Item T10 Restoration 4P Bonus: SPELL_ATTR3_IGNORE_CASTER_MODIFIERS 0x20000000. [[70691], (s) => setAttrEx(s, 3, 0x20000000)],`.

- [ ] **Step 4: Positivity (70691: PERIODIC_HEAL at 18/31), export, tests, `npm test`, tsc, golden, stage.**

---

### Task 19: The relic, the two trinkets, the meta gem; held MOD_POWER_REGEN

Read first: `node tools/spell-dump.ts 71178 71184 71611 71610 67698 67696 55381 55382` and their spell_proc and spell_script_names rows. Expected
(read 25 Nov 2026):
- **71178** (the T10 relic): DONE_PERIODIC of Rejuvenation ([0, 0x10, 0]? the row's mask [16, 0, 0]: Rejuvenation), spell type HEAL, 100 %:
  PROC_TRIGGER_SPELL 71184 Soothing, MOD_DAMAGE_DONE and MOD_HEALING_DONE +32 each a stack (misc 1918 and 127), up to 8, 15 s. heal.ts healingPowerOf
  reads a held MOD_HEALING_DONE (part 1 Task 2); damage.ts spellPowerShare the held MOD_DAMAGE_DONE.
- **71611** (Althor's Abacus): heals (spell type HEAL, phase HIT), the DBC's 30 %, cooldown 45 s: PROC_TRIGGER_SPELL 71610 Echoes of Light, HEAL
  5550–6450 at TARGET_DEST_TARGET_ANY 63 / TARGET_UNIT_DEST_AREA_ALLY 31, 40 yd; spell_item_echoes_of_light (spell_item.cpp l.1897–1918): with two or
  more targets, the first by health percent (HealthPctOrderPred); SIC l.3684–3693: DAMAGE_CLASS_MAGIC, SpellLevel 0 (the export applies it). The
  default proc casts it at the action target (procs.ts defaultProc: `c.holder === ev.actor ? ev.target : ev.actor`), the healed unit: the area's
  destination is that unit's position (63).
- **67698** (the Coliseum healer trinket, spell_gen_allow_proc_from_spells_with_cost, spell_generic.cpp l.434–460): phase CAST, spell types DAMAGE and
  HEAL, 100 %; CheckProc: a spell; a NONE-class spell of the physical school alone does not count (l.444–446); the priest and paladin exceptions
  (l.448–453) are none of the druid's; else a ManaCost or ManaCostPercentage above 0. PROC_TRIGGER_SPELL 67696 Energized: MOD_POWER_REGEN +16 (mp5) a
  stack, up to 8, 10 s.
- **55381** (Insightful Earthsiege's): spells (DONE_SPELL_NONE_POS, MAGIC_POS and MAGIC_NEG 0x15400), phase CAST, the DBC's 5 %, cooldown 15 s: 55382,
  ENERGIZE 600 mana at the caster.

**Held MOD_POWER_REGEN** (Energized). Player::UpdateManaRegen (StatSystem.cpp l.939–971) puts (GetTotalAuraModifierByMiscValue(MOD_POWER_REGEN, POWER_MANA)
+ m_baseManaRegen) / 5 into both fields (l.954, l.966–969), as a float, at each change. runner.ts regenerate reads the sheet's mp5Casting and
mp5Resting; it gains the held MOD_POWER_REGEN of misc 0 (POWER_MANA): `perSecond = f((mp5 + held) / 5)` where `held` is mods.ts heldSum over the
runner's entries (the sheet's passive ones are in its mp5 already). No other caster holds one in a golden run (the mage's and the DK's kits
have none): the hashes stay.

**Files:** scripts/generic.ts (create: spell_gen_allow_proc_from_spells_with_cost), scripts/items.ts (create: spell_item_echoes_of_light),
scripts/index.ts, casts.ts (`spell_gen_allow_proc_from_spells_with_cost: []`, `spell_item_echoes_of_light: []`), runner.ts (regenerate), cast.ts
AURAS_BUILT (85 MOD_POWER_REGEN), procs.ts positivity (71184, 71610, 67696, 55382), tests/engine-druid-items.test.ts.

- [ ] **Step 1: Write the failing test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { healingDone } from "../src/engine/spells/heal.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const REJUVENATION = 48441, HEALING_TOUCH = 48378;

test("the relic 71178: every Rejuvenation tick adds a stack of Soothing 71184, +32 healing power a stack, up to 8", () => {
  const lab = druidLab(castSequence([{ spell: REJUVENATION, target: 1 }]), { enable: true, keep: [71178] });
  const { world, druid, tank, systems } = lab;
  run(world, 19_000, systems);
  const soothing = druid.auras.find((a) => a.spell === 71184)!;
  assert.equal(soothing.stacks, 6);
  // SpellBaseHealingBonusDone + 6 × 32 (U l.9614–9642), through Healing Touch's coefficient with Empowered Touch's BONUS_MULTIPLIER; the done
  // percent Master Shapeshifter's 1.04 (Task 10); then SPELLMOD_DAMAGE (U l.9474–9479).
  const ht = spellInfo(HEALING_TOUCH);
  const coeff = f(f(applyModF(druid, ht, OP.BONUS_MULTIPLIER, f(f(1.61) * 100))) / 100);
  const total = Math.trunc(f(f((druid.sheet!.healingPower + 32 * 6) * coeff) * 1));
  assert.equal(healingDone(druid, tank, ht, 0, 4000), Math.trunc(applyModF(druid, ht, OP.DAMAGE, f(f(4000 + total) * f(1.04)))));
});

test("Althor's Abacus 71611: a heal's 30 % (cooldown 45 s) heals the raid's lowest percent within 40 yd of the healed unit (spell_item.cpp l.1897–1918)", () => {
  let procs = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }, { spell: HEALING_TOUCH, target: 1 }]), { enable: true, seed, keep: [71611] });
    lab.mage.hp = Math.trunc(lab.mage.maxHp * 0.2);
    run(lab.world, 8000, lab.systems);
    const echoes = eventsOf(lab.world.events, "heal").filter((e) => e.spell === 71610);
    assert.ok(echoes.length <= 1, "its 45 s cooldown");
    for (const e of echoes) assert.equal(e.unit, lab.mage.id, "the lowest by health percent");
    procs += echoes.length;
  }
  assert.ok(procs > 0);
});

test("the Coliseum trinket 67698: a mana spell's cast adds Energized 67696; the regeneration gains 16 mp5 a stack while casting (SS l.954–969)", () => {
  const lab = druidLab(castSequence([REJUVENATION, REJUVENATION, REJUVENATION].map((spell) => ({ spell, target: 1 }))), { enable: true, keep: [67698] });
  const { world, druid, systems } = lab;
  run(world, 4000, systems);
  const energized = druid.auras.find((a) => a.spell === 67696)!;
  assert.equal(energized.stacks, 3);
  const at = druid.power!;
  run(world, 1000, systems);
  const s = druid.sheet!;
  assert.ok(Math.abs(druid.power! - at - f((s.mp5Casting + 16 * 3) / 5)) <= 1, `${druid.power! - at}`);
});

test("the meta gem 55381: 5 % of spell casts (cooldown 15 s) give 600 mana", () => {
  let procs = 0, casts = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: 1 }), { enable: true, seed, keep: [55381] });
    run(lab.world, 14_000, lab.systems);
    casts += eventsOf(lab.world.events, "spell").filter((e) => e.spell === REJUVENATION).length;
    const gains = eventsOf(lab.world.events, "power").filter((e) => e.spell === 55382);
    assert.ok(gains.every((e) => e.amount === 600));
    assert.ok(gains.length <= 1, "its 15 s cooldown");
    procs += gains.length;
  }
  assert.ok(procs > 0 && procs < casts * 0.05 + 4 * Math.sqrt(casts * 0.05));
});
```

Imports also `applyModF, OP` from mods.ts. The meta gem test is coarse: its cooldown caps it near one proc per 15 s.

- [ ] **Step 2: Run it to see it fail.** Expected: FAIL: the generic and item scripts are not built; MOD_POWER_REGEN 85 is not in AURAS_BUILT.

- [ ] **Step 3: Build**

scripts/generic.ts:

```ts
// The generic AzerothCore scripts the premades' items use (spell_generic.cpp, G).
// spell_gen_allow_proc_from_spells_with_cost (G l.434–460): CheckProc only.
auraScripts["spell_gen_allow_proc_from_spells_with_cost"] = {
  checkProc: (c) => {
    const spell = c.ev.spell;
    if (!spell) return false;
    if (c.ev.typeMask & (PROC.DONE_SPELL_NONE_DMG_CLASS_NEG | PROC.DONE_SPELL_NONE_DMG_CLASS_POS) && spell.school === 1) return false;
    if (spell.family === 6 && spell.icon === 1874) throw new Error(`spell ${spell.id}: Holy Nova's exception (G l.448–450) is not built`);
    return spell.cast.manaCost > 0 || spell.cast.manaCostPct > 0 || (spell.family === 10 && spell.icon === 156);
  },
  casts: SCRIPT_CASTS.spell_gen_allow_proc_from_spells_with_cost,
};
```

scripts/items.ts: `spellScripts["spell_item_echoes_of_light"] = { areaTargets: { 0: (_w, _c, targets) => targets.length < 2 ? targets : [[...targets].sort(byHealthPct)[0]!] }, casts: [] };`
with `byHealthPct` the HealthPctOrderPred of Task 12 (move it to common.ts). runner.ts regenerate: the held MOD_POWER_REGEN as above; AURAS_BUILT += 85
with its note ("MOD_POWER_REGEN 85 (S3a2 Task 19): runner.ts regenerate, StatSystem.cpp l.954").

- [ ] **Step 4: Positivity, export, tests, `npm test`, tsc, golden, stage.**

---

### Task 20: The full premade enables; checkKit's "Not in S3"; the defensives; the open points

KITS["druid:healer"] is the spec's kit: Rejuvenation 48441, Regrowth 48443, Lifebloom 48451, Wild Growth 53251, Nourish 50464, Healing Touch 48378,
Swiftmend 18562, Tranquility 48447, Nature's Swiftness 17116, Innervate 29166, Barkskin 22812, Remove Curse 2782. Tree of Life 33891 stays the sheet's
self buff (Fable's decision 4). druidSheet() without `keep` (the full sheet) must pass enableCaster: the kit check walks every proc aura the kit's casts
can meet.

**The druid's class defensives (Fable's decision 6, 25 Nov 2026).** defensiveTable.ts's druid order is Barkskin 22812 and Survival Instincts 61336
(aura 50322). Survival Instincts is a feral talent: the healer's premade has none. The entry gains `feral: true`; defensives.ts's runner branch skips a
`feral` entry for a spec whose kit lacks it, and keeps the error for any other class defensive missing from the kit, so Barkskin's check stays strict.
The models' order is unchanged (golden).

**Files:** specs.ts (KITS' note, the full list), defensiveTable.ts (61336 `feral: true`), defensives.ts (the runner branch), runner.ts (checkKit's doc:
"Not in S3" and "Open points S3a adds"), tests/engine-druid-kit.test.ts, docs/NIGHT-REPORT.md (the S3a entry, as S2's).

- [ ] **Step 1: Write the test**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { useDefensive } from "../src/engine/defensives.ts";

function khaonan(icc: boolean, enhancements: boolean) {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc, enhancements });
  const druid = addUnit(world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  return { world, druid };
}

test("the Restoration Druid's full premade enables, with and without the ICC buffs and the guide's gems", () => {
  for (const icc of [false, true]) for (const enhancements of [false, true]) {
    const { druid } = khaonan(icc, enhancements);
    assert.doesNotThrow(() => enableCaster(druid));
  }
  assert.deepEqual([...KITS["druid:healer"]!].sort((a, b) => a - b), [2782, 17116, 18562, 22812, 29166, 48378, 48441, 48443, 48447, 48451, 50464, 53251]);
});

test("the runner druid healer's defensive is Barkskin: Survival Instincts is feral and skipped (Fable's decision 6)", () => {
  const { world, druid } = khaonan(false, false);
  enableCaster(druid);
  assert.equal(useDefensive(world, druid), 22812);
});
```

- [ ] **Step 2: Run it.** Every throw names an aura or a spell: build it at its source (a missed rule of Tasks 10–19), or, where the spec allows it,
  list it below with its reason. Re-run until it passes.

- [ ] **Step 3: checkKit's lists** (runner.ts, above checkKit):

"Not in S3, with the reasons (docs/superpowers/plans/2026-11-25-resto-druid-s3a*.md):
- Abolish Poison 2893, Rebirth 48477: the spec leaves them out (a battle res needs its own playbook rule).
- The Glyphs of Unburdened Rebirth 57857, of the Wild 57855, of Dash 59219: their spells (Rebirth, Mark of the Wild, Dash) are not cast; the sheet
  holds them.
- Lunar Guidance, Nurturing Instinct: not in the premade (link 05320031--230033312031502431053313051).
- Intensity 17108's rage on Enrage (35359): its proc entry's family mask (Enrage, 0x80000) meets no kit spell.
- Natural Shapeshifter 16835, Nature's Focus 17066 (pushback: no spell pushback in the runner), Subtlety's dispel resist (SPELLMOD 28: read by enemies'
  dispels only, Task 15): spell mods without a reader in the kit's casts.
- Revitalize's rage and energy 48541, 48540: no runner unit has rage or energy; the script throws for those power types.
- Tree of Life 33891 as a cast: the sheet's self buff (Fable's decision 4)."

"Open points S3a adds:
- The overheal is in the caster's heal log, not on the stream's heal event (Fable's decision 1: S3c1 adds it).
- Line of sight for heals (as for every target).
- Spell pushback (REDUCE_PUSHBACK 149, Nature's Focus): no damage pushes a cast back in the runner.
- Raid subgroups: the raid's order, five per group (Fable's decision 2).
- A model unit's MOD_HEALING_PCT: healTakenModifier takes the runner Tree aura by AzerothCore's rule and multiplies the modelled defensives' [I] healing
  on top.
- A model unit's taken procs: only its runner auras raise them, on its victim side (Fable's decision 5); Revitalize at a model unit rolls and gives
  nothing ([I]).
- A creature's cast through the runner is not built; Task 15's enemy dispel is tested through EffectDispel's handler.
- A dispel's random pick (urand) and the area order by unit id (the S1b point) set the rolls.
- The druid's class defensives: the runner skips Survival Instincts (feral) for the healer (Fable's decision 6)."

- [ ] **Step 4: The night report**

Add "## Restoration Druid S3a: the kit, heals, HoTs, mana (date)" to docs/NIGHT-REPORT.md in the S2 entries' form: built, where AzerothCore differed
(this plan's list and what the tasks found), Fable's decisions, the open points, checked (`npm test` counts, tsc, golden `all 36 runs identical`), not
looked at (the browser: S3a is engine only).

- [ ] **Step 5: The checks**

`npm test` (0 fail), `npx tsc --noEmit -p .` (clean), `node tools/golden.ts` (`all 36 runs identical`). Stage the files named, not the plans.

---

## Self-review notes

- **Spec coverage.** The heal event (Task 2); HoTs, no haste, the refresh, Nature's Splendor's durations (Task 4); Lifebloom (5, its dispel 15); Swiftmend
  with both paths (6); Nourish (2, 11); Wild Growth with its recast (12); Tranquility (13); Tree of Life's aura (9), cost, form rules and Master
  Shapeshifter (10); Gift of the Earthmother (5's GCD; its haste is the sheet's); healing threat (8); mana, Intensity, Living Spirit, Innervate (7);
  casting at raid members (3); the procs (16, 17); the items (18, 19); the glyphs (6, 11, 12; the minor ones listed, 20); Remove Curse (15); checkKit's
  list (20). "Prepared for S3b": the lab's hurt raid and the creature that threatens it (Task 1's druidLab) and the heal log (Task 2).
- **Golden.** No task enables a druid in a fight: no rotation for druid:healer (casters.ts), the human gate (Task 1). The changes that touch shared paths
  keep the DK's and the mage's numbers: healingDone without a bonus row and with a coefficient 0 (Task 2); healTakenModifier without a runner
  MOD_HEALING_PCT (Task 9); `Unit.group`, which recording.ts frameOf (l.121) does not write (Task 9); procChance without a rate (Task 16); the model
  victim's procs only for held runner proc auras (Task 17); the regeneration without held MOD_POWER_REGEN (Task 19); the defensives' runner branch,
  which no golden unit of class druid takes (Task 20).
- **Names.** `healingDone(caster, victim, spell, i, amount, ctx?, opts?)`, `healingTaken(caster, victim, spell, amount, opts?)`,
  `healBySpell(world, healer, target, spell, heal, crit, { at, tick? })`, `launchHeal(world, healer, target, spell, e, rng, ctx, at, amounts?)`,
  `effectDispel(world, caster, target, spell, e, rng, at, ctx?)`, `reduceStacks(world, holder, aura, removed, at)`, `procModelVictim(world, source,
  victim, spell, dealt, extra, at)`: the callers are updated in the task that changes them.

## Fable's decisions (25 Nov 2026)

1. **The overheal** stays in the caster's heal log through S3a and S3b; the stream's heal event gains it in S3c1 (handover note 1).
2. **Raid subgroups:** five per group in the raid's order (scenario.ts, part 1 Task 9). recording.ts frameOf (l.121) does not write `group`, so golden
   is unchanged.
3. **The human healer** stays off the runner through `HUMAN_SPECS` until S3c2 (part 1 Task 1).
4. **Tree of Life 33891** is the sheet's self buff and not castable (Task 10, Task 20's list); the spec line is updated.
5. **Model units raise their taken procs** for the runner auras they hold (Task 17). Revitalize at a model unit rolls its 15 % and then gives nothing: the
   roll comes before the power switch (D l.1579–1580), so the random stream is AzerothCore's order.
6. **Survival Instincts:** the runner uses the kit's spells only; 61336 is marked feral in defensiveTable.ts, so Barkskin's check stays strict (Task 20).

## Handover notes for the S3c1 plan

1. **The overheal on the stream's heal event** (decision 1): add `overheal` (heal − gain, SendHealSpellLog U l.8152–8167) to the heal event from
   heal.ts healBySpell's heal log, in S3c1's declared golden step (Khaonan on changes every run anyway; Valdris's Death Strike heals gain the field
   too). The tests that read heal events (engine-dk-heal, the meter by spell) are checked then.
2. **Raid subgroups** are set (decision 2); the pool's `group:N` reads `Unit.group`.
3. **The human healer:** S3c2 adds "druid:healer" to HUMAN_SPECS with its HUD.
4. **The druid's defensive** for the bot is Barkskin (Task 20); its trigger in bots.ts or defensives.ts is S3c1's.
