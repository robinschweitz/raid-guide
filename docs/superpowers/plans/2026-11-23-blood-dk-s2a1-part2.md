# Blood Death Knight S2a1, part 2 (melee spells, the swing timer) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**This is part 2 of S2a1.** Part 1, `docs/superpowers/plans/2026-11-23-blood-dk-s2a1.md`, holds Tasks 1–7. Do it first: this part builds on its files, functions and test helpers. Its header ("Rules for every task", the abbreviations, the three places where the code differs from the spec) applies here unchanged. The plan was split because it passed 2 500 lines.

**Goal of this part:**
- melee spells as AzerothCore casts them: the weapon-damage effects, the attack-power coefficients, the melee spell's hit, crit, block and damage taken, the power each spell pays with (mana, runes, runic power);
- the swing timer per hand and the next-melee slot in the runner's exact-ms loop;
- the open points and the night report.

No fight uses any of it: the 36 reference runs stay identical.

**Spec:** `docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md`, "Melee" and "Runes and runic power".

---

## File structure (part 2)

| File | Responsibility |
| --- | --- |
| `src/engine/spells/melee.ts` (modify) | EffectWeaponDmg, MeleeSpellHitResult, isSpellBlocked, the melee spell's crit and damage taken, the melee range |
| `src/engine/spells/cast.ts` (modify) | hit results; TakePower by type before the launch phase; weapon damage at the launch; the melee damage taken at the hit; the melee range in `inRange`; the swing reset at the cast's end |
| `src/engine/spells/castable.ts` (modify) | the power check by type and the rune check; `checkNextMelee` |
| `src/engine/spells/damage.ts` (modify) | AP coefficients in `damageDone`; rune and runic-power costs; the item filter of the done percent |
| `src/engine/spells/procs.ts`, `rolls.ts`, `mods.ts`, `data.ts` (modify) | melee proc flags and hit masks; melee crit allowed; the new spell-mod ops; Blood Strike's positivity |
| `src/engine/character/specs.ts` (modify) | `KITS["deathknight:tank"] = [49930]` |
| `src/engine/spells/swing.ts` (create) | the swing timer, the 100 ms retry, the reset on a cast, the next-melee slot |
| `src/engine/spells/state.ts`, `runner.ts`, `view.ts` (modify) | the melee state; SWING work; the slot at the prepare; the view's slot |
| `docs/NIGHT-REPORT.md` (modify) | the S2a1 entry |
| `tests/engine-weapon-spells.test.ts`, `tests/engine-swing-timer.test.ts` (create) | the tests |

---

### Task 8: Melee spells: weapon damage, AP coefficients, hit, crit, block, and the power they pay with

AzerothCore's path of a melee spell:
- **The hit rolls**, at the target selection (AddUnitTarget S l.2462): MeleeSpellHitResult (U l.3359–3528) for a melee spell. Miss, dodge and parry in one roll, never glancing; a complete block only for SPELL_ATTR3_COMPLETELY_BLOCKED without SPELL_ATTR0_CU_DIRECT_DAMAGE (l.3392), which no weapon spell is (SM l.3380–3388).
- **TakePower** after the rolls (S l.4072 → l.5504–5570), with the explicit target's result: runes and runic power (Task 7), or a spender's runic power.
- **The launch** (HandleLaunchPhase S l.8617–8770): EffectWeaponDmg at the last weapon effect, all of them at once (SE l.3543–3887). Then the crit, its own roll: SpellDoneCritChance and SpellTakenCritChance for melee (U l.8892–9198), S l.8758–8760.
- **At the hit**, CalculateSpellDamageTaken's melee part (U l.1511–1653):
  - armour (IsDamageReducedByArmor U l.2210–2231);
  - the block roll, a physical spell only (isSpellBlocked U l.3305–3329, called at l.1551);
  - ×2 for a crit with its mods;
  - the shield's block value off;
  - for a non-physical school, the partial resist (CalcAbsorbResist l.1644–1652).

The attack-power coefficients (U l.8654–8680) are spell_bonus_data's ap_bonus and ap_dot_bonus × the total attack power, for spells with school damage. The S1 code throws on them today.

Blood Strike 49930 joins the kit: one blood rune, 10 runic power on a hit, normalized weapon damage + 764, then × 40 %.

**Files:**
- Modify: `src/engine/spells/melee.ts`, `cast.ts`, `castable.ts`, `damage.ts`, `procs.ts`, `rolls.ts`, `mods.ts`, `data.ts`
- Modify: `src/engine/character/specs.ts`
- Test: `tests/engine-weapon-spells.test.ts`, `tests/engine-spell-data.test.ts` (append)

- [ ] **Step 1: Read the open readings first**

Each answer goes into the code below; where it differs from this plan, the code wins, and the report says so.
1. **MeleeHitOutcome's values** (Unit.h l.299–300): MELEE_HIT_EVADE 0, MISS 1, DODGE 2, BLOCK 3, PARRY 4. `IGNORE_COMBAT_RESULT`'s misc compares with them (U l.3449–3466). Confirm DODGE 2 and PARRY 4.
2. **Rune spells with a mana cost.** Read SI l.2848–2872: ManaCost is the base cost for every power type, and the percentage is "Not implemented yet" for runes and runic power. A rune spell with ManaCost > 0 would need GetPower(POWER_RUNE) (S l.7484–7487); none exists in the kit. Make it an error (below).
3. **Heart Strike and Blood Strike's per-disease bonus.** EffectWeaponDmg reads `Effects[EFFECT_2].CalcValue()` (SE l.3739, l.3772), and both spells' effect 2 is empty in Spell.dbc 3.3.5a. Check SpellInfoCorrections.cpp and spell_dbc for a correction to 49930's or 55262's third effect:
   - `grep -n "49930\|55262\|45902" .pb-build/src/server/game/Spells/SpellInfoCorrections.cpp`;
   - `SELECT * FROM spell_dbc WHERE ID IN (49930, 55262)`.
   Note the answer for S2a2: if none exists, AzerothCore gives them no disease bonus, and the S2a2 spec's "per-disease bonus SE l.3765–3774" reads 0.

- [ ] **Step 2: Write the failing tests**

Append to `tests/engine-spell-data.test.ts`:

```ts
test("Blood Strike 49930: a rune spell (PowerType 5) of one blood rune and 10 runic power, melee range, normalized weapon damage + 764, then 40 %", () => {
  const s = (D.spells as Record<string, { name: string; effects: { effect: number; points: number }[]; cast?: { powerType: number; dmgClass: number; runeCost?: number[]; rangeFlags: number } }>)[49930]!;
  assert.equal(s.name, "Blood Strike");
  assert.deepEqual([s.cast!.powerType, s.cast!.dmgClass], [5, 2]);
  // SpellRuneCost.dbc row 787 in RuneType order (blood, unholy, frost; S l.5674–5677) and the runic power × 10.
  assert.deepEqual(s.cast!.runeCost, [1, 0, 0, 100]);
  // SpellRange.dbc row 2 "Combat Range": SPELL_RANGE_MELEE (Spell.h l.101).
  assert.equal(s.cast!.rangeFlags & 1, 1);
  assert.deepEqual(s.effects.map((e) => [e.effect, e.points]), [[121, 764], [31, 40]]);
});
```

Create `tests/engine-weapon-spells.test.ts`:

```ts
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { unitRng } from "../src/engine/rng.ts";
import { totalAttackPower, weaponDamageRange } from "../src/engine/character/sheet.ts";
import { bonusOf, defineSpellForTest, POWER, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { isSpellBlocked, meleeSpellCritChance, meleeSpellHit, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const BLOOD_STRIKE = 49930;

/** Blood Strike as a spender of 40 runic power (PowerType 6, ManaCost 400) without runes. */
const spender = (r: SpellRecord): SpellRecord => { const { runeCost: _runes, ...cast } = r.cast!; return { ...r, cast: { ...cast, powerType: POWER.RUNIC_POWER, manaCost: 400 } }; };

/** A made-up spell on Blood Strike's record (its cost, attributes or school changed): the rules under test stay AzerothCore's. */
function variant(t: TestContext, id: number, change: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(BLOOD_STRIKE)!))));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}

test("Blood Strike's launch damage: urand of the normalized range (AP / 14 × 3.3), + 764 × TOTAL_PCT, × 40 %, the DAMAGE spell mods (SE l.3543–3887)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE), w = dk.sheet!.mainHand!;
  const [min, max] = weaponDamageRange(dk.sheet!, w, f(3.3), true);
  const fixed = Math.trunc(f(764 * w.totalPct));
  const of = (weapon: number) => Math.trunc(applyModF(dk, s, OP.DAMAGE, f(Math.trunc(f(f((weapon + fixed) * 40) / 100)))));
  const rng = unitRng(world, dk);
  for (let i = 0; i < 300; i++) {
    const d = weaponEffectDamage(world, dk, dummy, s, { spell: s.id, applied: [] }, rng);
    assert.ok(d >= of(Math.trunc(min)) && d <= of(Math.trunc(max)), `${d} in ${of(Math.trunc(min))}–${of(Math.trunc(max))}`);
  }
});

test("MeleeSpellHitResult: miss, dodge and parry from one roll, never a glancing blow or a block; from behind no parry", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.sheet = { ...dk.sheet!, meleeHit: 0, meleeExpertise: [0, 0] };
  const s = spellInfo(BLOOD_STRIKE), rng = unitRng(world, dk);
  const count = (n: number) => {
    const c: Record<string, number> = {};
    for (let i = 0; i < n; i++) { const r = meleeSpellHit(world, rng, dk, dummy, s); c[r] = (c[r] ?? 0) + 1; }
    return c;
  };
  const front = count(20_000);
  assert.deepEqual(Object.keys(front).sort(), ["dodge", "hit", "miss", "parry"]);
  // Miss 8 %; dodge 585 − (−15) × 4 = 645; parry 1340 + 60 = 1400 (U l.3378–3510).
  assert.ok(Math.abs(front.miss! / 20_000 - 0.08) < 0.01 && Math.abs(front.dodge! / 20_000 - 0.0645) < 0.01 && Math.abs(front.parry! / 20_000 - 0.14) < 0.01, JSON.stringify(front));
  dummy.facing = 0;
  assert.equal(count(5000).parry ?? 0, 0);
});

test("isSpellBlocked: a creature's 5 % + (400 − 415) × 0.04 = 4.4 %, its own roll (U l.3305–3329)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE), rng = unitRng(world, dk);
  let blocked = 0;
  for (let i = 0; i < 20_000; i++) if (isSpellBlocked(world, rng, dk, dummy, s)) blocked++;
  assert.ok(Math.abs(blocked / 20_000 - 0.044) < 0.006, `${blocked}`);
});

test("the melee spell's crit: PLAYER_CRIT_PERCENTAGE + school crit, the CRITICAL_CHANCE mods, less 4.8 % against the +3 (U l.8892–9198)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const s = spellInfo(BLOOD_STRIKE);
  const done = applyModF(dk, s, OP.CRITICAL_CHANCE, f(dk.sheet!.meleeCrit));
  assert.equal(meleeSpellCritChance(world, dk, dummy, s), f(done - f(f(15 * f(0.12)) + 3)));
});

test("the AP coefficient: spell_bonus_data's ap_bonus × the total attack power, int32, before the done percent (U l.8665–8673)", (t) => {
  const { dk, dummy } = dkLab(() => null, { enable: true });
  // A frost-school spell of family 15 with Icy Touch's row (ap_bonus 0.1) and one without a coefficient.
  const fireball = recordOf(42833)!;
  for (const [id, ap] of [[990801, 0.1], [990802, 0]] as const) {
    t.after(defineSpellForTest(id, { ...fireball, family: 15, familyFlags: [0, 0, 0], school: 16 } as SpellRecord, undefined, { direct: 0, dot: 0, ap, apDot: 0 }));
  }
  const share = Math.trunc(f(f(f(0.1 * 1) * 1) * totalAttackPower(dk.sheet!)));
  // Black Ice 49661 (MOD_DAMAGE_PERCENT_DONE +4, frost and shadow) is the premade's only frost done percent.
  const done = f(1 + f(f(4) / 100));
  assert.equal(damageDone(dk, dummy, spellInfo(990801), 0, 1000, "direct"), Math.trunc(applyModF(dk, spellInfo(990801), OP.DAMAGE, f(f(1000 + share) * done))));
  assert.equal(damageDone(dk, dummy, spellInfo(990802), 0, 1000, "direct"), Math.trunc(applyModF(dk, spellInfo(990802), OP.DAMAGE, f(1000 * done))));
  assert.equal(bonusOf(990801)!.ap, 0.1);
});

test("Blood Strike through the runner: one blood rune and 10 runic power on a hit; avoided, its rune on 1 500 ms and nothing gained (S l.5504–5534)", () => {
  const seen = { hit: false, avoided: false };
  for (let seed = 1; seed <= 60 && !(seen.hit && seen.avoided); seed++) {
    let cast = false;
    const { world, dk, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: BLOOD_STRIKE, target: u.target! })), { seed, enable: true });
    run(world, 100, systems);
    const rune = casterState(dk)!.runes!.runes[0]!;
    const avoided = eventsOf(world.events, "miss").some((e) => e.spell === BLOOD_STRIKE && e.unit === dummy.id);
    if (avoided) { seen.avoided = true; assert.deepEqual([rune.readyAt, dk.power], [1500, 0]); }
    else { seen.hit = true; assert.deepEqual([rune.readyAt, dk.power], [10_000, 100]); assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === BLOOD_STRIKE)); }
  }
  assert.ok(seen.hit && seen.avoided, "60 seeds give both a hit and an avoided Blood Strike");
});

test("the power check by type: a rune spell refused without its rune, a runic-power spell without its power (CheckPower S l.7444–7490)", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  variant(t, 990803, spender);
  for (const r of casterState(dk)!.runes!.runes) if (r.base === 0) r.readyAt = 5000;
  assert.equal(canCast(world, dk, { spell: BLOOD_STRIKE, target: dummy.id }, 0), "power");
  assert.equal(canCast(world, dk, { spell: 990803, target: dummy.id }, 0), "power");
  dk.power = 400;
  assert.equal(canCast(world, dk, { spell: 990803, target: dummy.id }, 0), null);
});

test("a runic-power spell: its cost on a hit; avoided, irand(0, cost / 4) (S l.5560–5563)", (t) => {
  variant(t, 990804, spender);
  const seen = { hit: false, avoided: false };
  for (let seed = 1; seed <= 60 && !(seen.hit && seen.avoided); seed++) {
    let cast = false;
    const { world, dk, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: 990804, target: u.target! })), { seed, enable: true });
    dk.power = 1000;
    run(world, 100, systems);
    const avoided = eventsOf(world.events, "miss").some((e) => e.spell === 990804 && e.unit === dummy.id);
    if (avoided) { seen.avoided = true; assert.ok(dk.power! >= 900 && dk.power! <= 1000, `${dk.power}`); }
    else { seen.hit = true; assert.equal(dk.power, 600); }
  }
  assert.ok(seen.hit && seen.avoided);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-weapon-spells.test.ts tests/engine-spell-data.test.ts`
Expected: FAIL. 49930 is not exported (the kit is empty), and `weaponEffectDamage`, `meleeSpellHit`, `isSpellBlocked` and `meleeSpellCritChance` do not exist.

- [ ] **Step 4: The kit, the positivity, the ops**

1. `src/engine/character/specs.ts`: `"deathknight:tank": [49930],` and the doc comment's Death Knight sentence: "The Blood Death Knight (S2a1): Blood Strike 49930, the rune spell S2a1 tests melee spells and runes with; S2a2 adds the full kit." Then `node tools/character-data.ts`.
2. `src/engine/spells/procs.ts` `POSITIVITY_CHECKED`: add 49930. Add to its comment: "Blood Strike 49930 (S2a1, negative): its effects (NORMALIZED_WEAPON_DMG, WEAPON_PERCENT_DAMAGE) target TARGET_UNIT_TARGET_ENEMY 6, negative (_IsPositiveTarget SI l.3274–3295); no aura, no trigger, no spell_custom_attr row (checked 23 Nov 2026)."
3. `src/engine/spells/mods.ts` `OP`: add `IGNORE_ARMOR: 13, SPELL_COST_REFUND_ON_FAIL: 30` (SpellDefines.h l.97, l.114).
4. `src/engine/spells/data.ts` `ATTR`: add `AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM: { ex: 5, bit: 0x00010000 }` (SD l.571).

- [ ] **Step 5: The melee spell's functions in melee.ts**

Add to `src/engine/spells/melee.ts`:
- to the imports: `EFFECT` from `./data.ts`, `heldAmount` from `./mods.ts`, `effectValue` from `./damage.ts`, `rollChance` from `./rolls.ts`, `distSq` and `isMoving` from `./cast.ts`, and `totalAttackPower` from `../character/sheet.ts`;
- `meleeRange` from `../combat.ts` is not used: melee.ts computes the float range itself.

Then add:

```ts
/** MIN_MELEE_REACH and LEEWAY_BONUS_RANGE (ObjectDefines.h l.46, l.51). */
const MIN_MELEE_REACH = 2, LEEWAY = f(2.66);

/** WorldObject::GetLeewayBonusRange (O l.1765–1790): 2.66 yd when a player and its target both move (not walking: the engine has no walking). */
export const leewayOf = (unit: Unit, target: Unit): number =>
  (unit.kind === "player" || target.kind === "player") && isMoving(unit) && isMoving(target) ? LEEWAY : 0;

/** Unit::GetMeleeRange (U l.807–811), a float: both combat reaches + 4/3, at least NOMINAL_MELEE_RANGE 5. */
const meleeRangeF = (a: Unit, b: Unit): number => Math.max(f(f(f(a.combatReach) + f(b.combatReach)) + f(4 / 3)), 5);

/** Unit::IsWithinMeleeRange (U l.790–805): the 3D distance² below (dist + GetMeleeRange + the leeway)². */
export function withinMeleeRange(unit: Unit, target: Unit, dist = 0): boolean {
  const max = f(f(f(dist) + meleeRangeF(unit, target)) + leewayOf(unit, target));
  return distSq(unit, target) < f(max * max);
}

/** The aura types whose amounts the sheet's weapon numbers hold (attack power, the physical done mods, melee haste): held in the fight they are not built (S2's buffs stage). */
const HELD_MELEE_STATS: ReadonlySet<number> = new Set([99, 166, A.MOD_DAMAGE_DONE, A.MOD_DAMAGE_PERCENT_DONE, 138, 192]);
/** An error when the unit holds, in the fight, an aura that changes its weapon's numbers (the sheet holds only its passive ones). */
export function checkHeldMeleeStats(unit: Unit): void {
  for (const aura of unit.auras) for (const e of recordOf(aura.spell)?.effects ?? [])
    if (HELD_MELEE_STATS.has(e.aura) && ((e.aura !== A.MOD_DAMAGE_DONE && e.aura !== A.MOD_DAMAGE_PERCENT_DONE) || (e.misc & 1) !== 0))
      throw new Error(`${unit.name} holds aura ${aura.spell} (type ${e.aura}), which changes its weapon's numbers in the fight: not built`);
}

/** Spell::m_attackType for a melee spell (S l.631–636): the off hand for SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON, else the main hand; ranged is not built. */
export function attackTypeOf(spell: SpellInfo): Hand {
  if (spell.cast.dmgClass === 3) throw new Error(`spell ${spell.id}: ranged weapon spells are not built`);
  return hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) ? 1 : 0;
}

/** An aura effect's amount on the unit by spell and effect index (Unit::GetAuraEffect(spell, i)): the sheet's passive one or a held one; undefined if not held. */
function effectAmount(unit: Unit, spell: number, i: number): number | undefined {
  const passive = unit.sheet?.auraEffects.find((e) => e.spell === spell && e.i === i);
  if (passive) return passive.amount;
  const held = unit.auras.find((a) => a.spell === spell);
  const e = held && recordOf(spell)?.effects.find((x) => x.i === i);
  return held && e ? heldAmount(held, e) : undefined;
}

/**
 * Spell::EffectWeaponDmg (SE l.3543–3887) for one target at the launch, all weapon effects at once (the handler runs only
 * at the last weapon effect, l.3554–3568):
 * - **the family's cases** (l.3570–3810). The Death Knight's:
 *   - Plague Strike's glyph 58657 (AddPct of the total);
 *   - Rune Strike's 15 % of the attack power as spell bonus.
 *   Errors until S2a2: Blood Strike's, Heart Strike's and Obliterate's per-disease bonus when their effect 2 is not 0
 *   (it is 0 for 49930: Step 1's reading), Blood-Caked Strike, the glyphs of Blood Strike and Death Strike. Other
 *   families' cases are not built (an error);
 * - **the effects** (l.3812–3826): WEAPON_DAMAGE, _NOSCHOOL and NORMALIZED_WEAPON_DMG add their value as the fixed bonus
 *   (normalized for the last); WEAPON_PERCENT_DAMAGE sets the weapon percent;
 * - **for a physical spell** the fixed and spell bonus × the hand's TOTAL_PCT, int32 (l.3828–3846; the off hand's DK
 *   bonus doubled first, l.3838–3840);
 * - **the weapon roll**: CalculateDamage(attType, normalized, addTotalPct = physical) (l.3850–3858), urand of the range;
 * - **in effect order**: + the fixed bonus, × the weapon percent (l.3861–3876); then + the spell bonus, × the total
 *   percent (l.3878–3879);
 * - **the bonuses**: MeleeDamageBonusDone and MeleeDamageBonusTaken with the spell (l.3884–3885).
 * The weapon's second damage and SPELL_ATTR0_CU_SHARE_DAMAGE are not built.
 */
export function weaponEffectDamage(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, rng: Rng): number {
  const hand = attackTypeOf(spell);
  const sheet = caster.sheet!;
  const w = weaponOfHand(caster, hand);
  if (w.second[0] || w.second[1]) throw new Error(`${caster.name}: a weapon's second damage (item ${w.entry}) is not built`);
  checkHeldMeleeStats(caster);
  let totalPct = f(100), spellBonus = 0, normalized = false;
  const holds = (id: number): boolean => effectAmount(caster, id, 0) !== undefined;
  const diseaseBonus = (): void => {
    const e = spell.effects.find((x) => x.i === 2);
    if ((e ? effectValue(caster, spell, e, rng, ctx) : 0) !== 0 || holds(64736)) throw new Error(`spell ${spell.id}: the per-disease bonus (SE l.3735–3775) needs the diseases (S2a2)`);
  };
  if (spell.family === 0 && (spell.id === 67725 || spell.id === 67883)) throw new Error(`spell ${spell.id}: its per-disease case (SE l.3576–3583) is not built`);
  else if (spell.family === 15) {
    const [f0, f1] = spell.familyFlags;
    if (f0 & 0x1) { const glyph = effectAmount(caster, 58657, 0); if (glyph !== undefined) totalPct = f(totalPct + f(f(totalPct * glyph) / 100)); }
    else if (f0 & 0x400000) { diseaseBonus(); if (holds(59332)) throw new Error(`spell ${spell.id}: the Glyph of Blood Strike (SE l.3746–3749) is not built`); }
    else if (f0 & 0x10) { if (holds(59336)) throw new Error(`spell ${spell.id}: the Glyph of Death Strike (SE l.3752–3757) is not built`); }
    else if (f1 & 0x20000) throw new Error(`spell ${spell.id}: Obliterate (SE l.3759–3772) is not built (S4's Frost DK)`);
    else if (spell.icon === 1736) throw new Error(`spell ${spell.id}: Blood-Caked Strike (SE l.3774–3779) needs the diseases (S2a2)`);
    else if (f0 & 0x1000000) diseaseBonus();
    else if (f1 & 0x20000000) spellBonus += Math.trunc(f(f(0.15) * totalAttackPower(sheet)));
  } else if ([4, 7, 8, 9, 10, 11].includes(spell.family)) throw new Error(`spell ${spell.id}: EffectWeaponDmg's cases of family ${spell.family} (SE l.3584–3717) are not built`);
  let weaponPct = f(100), fixed = 0;
  for (const e of spell.effects) {
    if (e.effect === EFFECT.WEAPON_DAMAGE || e.effect === EFFECT.WEAPON_DAMAGE_NOSCHOOL) fixed += effectValue(caster, spell, e, rng, ctx);
    else if (e.effect === EFFECT.NORMALIZED_WEAPON_DMG) { fixed += effectValue(caster, spell, e, rng, ctx); normalized = true; }
    else if (e.effect === EFFECT.WEAPON_PERCENT_DAMAGE) weaponPct = f(f(weaponPct * effectValue(caster, spell, e, rng, ctx)) / 100);
  }
  const physical = (spell.school & 1) !== 0;
  if (physical && (fixed || spellBonus)) {
    if (hand === 1 && spell.family === 15) fixed *= 2;
    fixed = Math.trunc(f(fixed * w.totalPct));
    spellBonus = Math.trunc(f(spellBonus * w.totalPct));
  }
  const [min, max] = weaponDamageRange(sheet, w, apMultiplier(w, normalized), physical);
  let weapon = range(rng, Math.trunc(min), Math.trunc(max));
  for (const e of spell.effects) {
    if (e.effect === EFFECT.WEAPON_DAMAGE || e.effect === EFFECT.WEAPON_DAMAGE_NOSCHOOL || e.effect === EFFECT.NORMALIZED_WEAPON_DMG) weapon += fixed;
    else if (e.effect === EFFECT.WEAPON_PERCENT_DAMAGE) weapon = Math.trunc(f(f(weapon * weaponPct) / 100));
  }
  weapon += spellBonus;
  weapon = Math.trunc(f(f(weapon * totalPct) / 100));
  let damage = Math.max(weapon, 0);
  damage = meleeDamageDone(world, caster, target, damage, hand, spell, spell.school, ctx);
  return meleeDamageTaken(world, caster, target, damage, hand, spell, spell.school);
}

/** The result of a spell's hit roll at a target (SpellMissInfo): the S2a1 ones. */
export type HitResult = "hit" | "miss" | "dodge" | "parry";
/** SPELL_ATTR0_CU_DIRECT_DAMAGE (SM l.3380–3388): a school-damage, weapon-damage or heal effect. */
const isDirectDamage = (spell: SpellInfo): boolean => spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === 10 || WEAPON_EFFECT_IDS.has(e.effect));
const WEAPON_EFFECT_IDS: ReadonlySet<number> = new Set([17, 31, 58, 121]);
/** MeleeHitOutcome's DODGE and PARRY (Unit.h l.299–300), which IGNORE_COMBAT_RESULT's misc names. */
const MELEE_HIT_DODGE = 2, MELEE_HIT_PARRY = 4;

/**
 * Unit::MeleeSpellHitResult (U l.3359–3528) of a player's melee spell at a creature: one urand(0, 10000) (l.3378) through
 * the main hand's miss chance (MeleeSpellMissChance with the spell: its RESIST_MISS_CHANCE mod, no dual-wield penalty),
 * then dodge and parry, each the creature's own − 4 × the skill difference − expertise, 0 if below 0 or while it casts.
 * A creature dodges from behind but never parries from there (l.3423–3437). Not with NO_ATTACK_DODGE / NO_ATTACK_PARRY,
 * the creature's NO_DODGE / NO_PARRY, or the attacker's IGNORE_COMBAT_RESULT for the spell; nothing for
 * SPELL_ATTR0_NO_ACTIVE_DEFENSE (l.3394–3396); a hit for ALWAYS_HIT.
 * Not built (errors): a complete block (l.3392, no weapon spell has one), the victim's mechanic resist (l.3398–3401).
 */
export function meleeSpellHit(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext): HitResult {
  if (hasAttr(spell, ATTR.ALWAYS_HIT)) return "hit";
  creatureVictim(victim);
  const skillDiff = weaponSkillOf(world, attacker, 0, victim) - levelForTarget(world, victim, attacker) * 5;
  const roll = range(rng, 0, 10000);
  let tmp = Math.trunc(f(meleeMissChance(world, attacker, victim, 0, skillDiff, spell, ctx) * 100));
  if (roll < tmp) return "miss";
  if (hasAttr(spell, ATTR.COMPLETELY_BLOCKED) && !isDirectDamage(spell)) throw new Error(`spell ${spell.id}: a complete block (SPELL_MISS_BLOCK, U l.3392) is not built`);
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE)) return "hit";
  if (auraEffectsOf(victim).some((e) => e.aura === A.MECHANIC_RESISTANCE)) throw new Error(`${victim.name}: the mechanic resist (U l.3398–3401) is not built`);
  let canDodge = !hasAttr(spell, ATTR.NO_ATTACK_DODGE), canParry = !hasAttr(spell, ATTR.NO_ATTACK_PARRY);
  if (!hasInArc(victim, attacker, Math.PI)) canParry = false;
  const c = creatureOf(world, victim);
  if (c.flagsExtra & NO_DODGE) canDodge = false;
  if (c.flagsExtra & NO_PARRY) canParry = false;
  for (const e of auraEffectsOf(attacker)) if (e.aura === A.IGNORE_COMBAT_RESULT && isAffected(spell, e.family, e.classMask)) {
    if (e.misc === MELEE_HIT_DODGE) canDodge = false;
    else if (e.misc === MELEE_HIT_PARRY) canParry = false;
  }
  const expertise = expertiseOf(attacker, 0);
  const casting = isCasting(victim);
  if (canDodge) {
    let d = Math.trunc(f(dodgeOf(world, victim) * 100)) - skillDiff * 4;
    d += auraSum(attacker, A.MOD_COMBAT_RESULT_CHANCE, (e) => e.misc === VICTIMSTATE_DODGE) * 100;
    d = Math.trunc(f(d * auraProductF(attacker, A.MOD_ENEMY_DODGE)));
    d -= expertise;
    if (d < 0 || casting) d = 0;
    tmp += d;
    if (roll < tmp) return "dodge";
  }
  if (canParry) {
    let p = Math.trunc(f(parryOf(world, victim) * 100)) - skillDiff * 4 - expertise;
    if (p < 0 || casting) p = 0;
    tmp += p;
    if (roll < tmp) return "parry";
  }
  return "hit";
}

/**
 * Unit::isSpellBlocked (U l.3305–3329): never for NO_ACTIVE_DEFENSE or ALWAYS_HIT, from behind or against NO_BLOCK; else
 * roll_chance_f of the creature's block + (the attacker's weapon skill − the victim's own maximum skill) × 0.04, 0 while
 * it casts.
 */
export function isSpellBlocked(world: World, rng: Rng, attacker: Unit, victim: Unit, spell: SpellInfo): boolean {
  if (hasAttr(spell, ATTR.NO_ACTIVE_DEFENSE) || hasAttr(spell, ATTR.ALWAYS_HIT)) return false;
  if (!hasInArc(victim, attacker, Math.PI) || creatureOf(world, victim).flagsExtra & NO_BLOCK) return false;
  let chance = f(blockOf(world, victim) + f((weaponSkillOf(world, attacker, attackTypeOf(spell), victim) - victim.level * 5) * f(0.04)));
  if (chance < 0 || isCasting(victim)) chance = 0;
  return rollChance(rng, chance);
}

/**
 * The crit chance of a player's melee spell at a creature, a float:
 * - SpellDoneCritChance for melee (U l.8935–8963): PLAYER_CRIT_PERCENTAGE of the hand (meleeCritChance's), + the
 *   MOD_SPELL_CRIT_CHANCE_SCHOOL auras for the spell's school, then the CRITICAL_CHANCE spell mod (l.8973–8976);
 * - SpellTakenCritChance for melee (U l.9118–9191): the victim's MOD_ATTACKER_MELEE_CRIT_CHANCE, the skill difference,
 *   MOD_CRIT_CHANCE_FOR_CASTER from this caster and MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE.
 * SPELL_ATTR2_CANT_CRIT is 0. The druid's and warrior's cases (Rend and Tear, Victory Rush, l.9120–9145) are errors.
 */
export function meleeSpellCritChance(world: World, caster: Unit, victim: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (hasAttr(spell, ATTR.CANT_CRIT)) return 0;
  creatureVictim(victim);
  if ((spell.family === 7 && spell.familyFlags[0] & 0x00800000 && spell.icon === 1680) || (spell.family === 4 && spell.familyFlags[1] & 0x100))
    throw new Error(`spell ${spell.id}: its class case of SpellTakenCritChance (U l.9120–9145) is not built`);
  const sheet = caster.sheet!;
  let crit = f(f(f(sheet.meleeCrit) + heldSum(caster, A.MOD_WEAPON_CRIT_PERCENT)) + heldSum(caster, A.MOD_CRIT_PCT));
  crit = f(crit + auraSum(caster, A.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & spell.school) !== 0));
  crit = applyModF(caster, spell, OP.CRITICAL_CHANCE, crit, ctx);
  crit = f(crit + auraSum(victim, A.MOD_ATTACKER_MELEE_CRIT_CHANCE));
  crit = f(crit + critFromSkillDiff(world, caster, victim));
  crit = f(crit + auraSum(victim, A.MOD_CRIT_CHANCE_FOR_CASTER, (e) => e.source === caster.id));
  return f(crit + auraSum(victim, A.MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE));
}

/**
 * Unit::CalculateSpellDamageTaken's melee part (U l.1531–1609) of a player's melee spell at a creature:
 * - armour for a physical school (IsDamageReducedByArmor; not with SPELL_ATTR4_IGNORE_DAMAGE_TAKEN_MODIFIERS;
 *   SPELL_ATTR0_CU_IGNORE_ARMOR comes from spell_custom_attr, not exported: no DK spell has a row);
 * - the block roll (physical only);
 * - a crit's bonus: ×2, AddPct of the victim's MOD_ATTACKER_MELEE_CRIT_DAMAGE + the caster's MOD_CRIT_DAMAGE_BONUS sum
 *   for the school + MOD_CRIT_PERCENT_VERSUS, then the CRIT_DAMAGE_BONUS spell mod on the bonus;
 * - the shield's block value off, twice on a block crit, at most the damage.
 * Resilience: none on a creature.
 */
export function meleeSpellDamageTaken(world: World, caster: Unit, victim: Unit, spell: SpellInfo, damage: number, crit: boolean, rng: Rng, ctx?: CastContext): { damage: number; blocked: number } {
  creatureVictim(victim);
  const physical = (spell.school & 1) !== 0;
  if (physical && !hasAttr(spell, ATTR.IGNORE_DAMAGE_TAKEN_MODIFIERS)) damage = armorReduced(world, caster, victim, damage, spell, ctx);
  const isBlocked = physical && isSpellBlocked(world, rng, caster, victim, spell);
  if (crit) {
    let bonus = damage + damage;
    const mod = f(f(auraSum(victim, A.MOD_ATTACKER_MELEE_CRIT_DAMAGE) + auraSum(caster, A.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0))
      + auraSum(caster, A.MOD_CRIT_PERCENT_VERSUS, (e) => (e.misc & creatureTypeMask(world, victim)) !== 0));
    if (bonus !== 0 && mod !== 0) bonus += Math.trunc(f(f(bonus * mod) / 100));
    bonus -= damage;
    bonus = Math.trunc(applyModF(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus, ctx));
    damage += bonus;
  }
  let blocked = 0;
  if (isBlocked) {
    blocked = shieldBlockValue(victim);
    const blockCrit = auraSum(victim, A.MOD_BLOCK_CRIT_CHANCE);
    if (blockCrit > 0 && range(rng, 0, 99) < blockCrit) blocked *= 2;
    blocked = Math.min(blocked, damage);
    damage -= blocked;
  }
  return { damage: Math.max(0, damage), blocked };
}
```

Also call `checkHeldMeleeStats(attacker)` at the top of `calculateSwing` (Task 6) and name it in its doc comment.

- [ ] **Step 6: The launch in cast.ts**

In `src/engine/spells/cast.ts`:

1. **Imports.**
   - From `./data.ts`, add `POWER`, `WEAPON_EFFECTS`.
   - From `../rng.ts`, add `range`.
   - Add:

```ts
import { leewayOf, meleeSpellCritChance, meleeSpellDamageTaken, meleeSpellHit, weaponEffectDamage, withinMeleeRange, type HitResult } from "./melee.ts";
import { takeRunePower } from "./runes.ts";
```

   - Extend the head comment's import-cycle note with melee.ts.

2. **The effects built.** `EFFECTS_BUILT` adds `EFFECT.WEAPON_DAMAGE_NOSCHOOL, EFFECT.WEAPON_PERCENT_DAMAGE, EFFECT.WEAPON_DAMAGE, EFFECT.NORMALIZED_WEAPON_DMG`, with the comment "(S2a1: + the weapon-damage effects, SE l.3543–3887)".

3. **The melee range.** In `inRange`, after `let max = …`, add:

```ts
  // A melee-range spell (SPELL_RANGE_MELEE, S l.7383–7396): within melee range of the range − 2 × MIN_MELEE_REACH
  // (− MIN_MELEE_REACH with the leeway), at least 0; never the 10 % after the cast bar.
  if (spell.cast.rangeFlags & 1) return withinMeleeRange(caster, target, Math.max(f(max - (leewayOf(caster, target) > 0 ? 2 : 4)), 0));
```

   Its doc comment's "Not built: minimum ranges …, facing" stays; facing is S2c's (Self-review notes).

4. **The hit roll.** Replace `rollsMiss` with:

```ts
/**
 * WorldObject::SpellHitResult (O l.3750–3835) as the runner builds it: ALWAYS_HIT, a positive spell at a friend and the
 * caster itself are hit; class NONE as before (l.3812–3826); MAGIC the magic roll (O l.3541); MELEE MeleeSpellHitResult
 * (melee.ts, U l.3359–3528). Immunity, evade and reflection are not built.
 */
function rollHit(world: World, rng: Rng, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext): HitResult {
  if (target === caster || isPositiveSpell(spell)) return "hit";
  switch (spell.cast.dmgClass) {
    case DMG_CLASS.NONE:
      if (spell.family) return "hit";
      if (spell.effects.some((e) => e.effect !== EFFECT.SCHOOL_DAMAGE && e.aura !== AURA.PERIODIC_DAMAGE)) return "hit";
      return rollMiss(rng, missChance(caster, target, spell, ctx)) ? "miss" : "hit";
    case DMG_CLASS.MAGIC: return rollMiss(rng, missChance(caster, target, spell, ctx)) ? "miss" : "hit";
    case DMG_CLASS.MELEE: return meleeSpellHit(world, rng, caster, target, spell, ctx);
    default: throw new Error(`spell ${spell.id}: the hit roll of damage class ${spell.cast.dmgClass} is not built`);
  }
}
```

5. **Crit-capable.** `isCritCapable` also counts `WEAPON_EFFECTS.has(e.effect)` (SI l.1200–1220).

6. **The target's result.** `TargetHit` becomes `{ unit: Unit; miss: boolean; result: HitResult; damage: number; crit: boolean }` (`miss` is `result !== "hit"`). `Missile` in state.ts gains `result: HitResult` (a type import from melee.ts).

7. **launchDamage** takes `world` first. Its loop and crit become:

```ts
  // EffectWeaponDmg runs at the spell's last weapon effect, for all of them (SE l.3554–3568).
  const lastWeapon = spell.effects.reduce((last, e) => (WEAPON_EFFECTS.has(e.effect) ? e.i : last), -1);
  for (const e of spell.effects) {
    if (!target.alive) continue;
    if (e.effect === EFFECT.SCHOOL_DAMAGE) {
      const done = damageDone(caster, target, spell, e.i, Math.max(0, effectValue(caster, spell, e, rng, ctx, amounts?.[e.i])), "direct", 1, ctx);
      damage += damageTaken(caster, target, spell, done, "direct");
    } else if (e.i === lastWeapon) damage += weaponEffectDamage(world, caster, target, spell, ctx, rng);
  }
  const chance = !isCritCapable(spell) ? 0 : spell.cast.dmgClass === DMG_CLASS.MELEE ? meleeSpellCritChance(world, caster, target, spell, ctx) : critChance(caster, target, spell, ctx);
  const crit = rollChance(rng, chance);
```

8. **launchTargets** takes the results: add a last parameter `results: HitResult[] = targets.map((unit) => rollHit(world, rng, caster, unit, spell, ctx))`, which replaces its `misses` line. A missed target returns `{ unit, miss: true, result: results[i]!, damage: 0, crit: false }`, and a hit adds `result: "hit"`.

9. **launch.** Replace its body from `const targets = …` to the `launchTargets` call with:

```ts
  const targets = effectTargets(world, caster, target, spell, ctx);
  if (targets.length !== 1) throw new Error(`spell ${spell.id}: a cast with ${targets.length} targets is not built`);
  // The hit rolls come with the target selection (AddUnitTarget S l.2462), before TakePower reads them (S l.5519–5534).
  const results = targets.map((unit) => rollHit(world, rng, caster, unit, spell, ctx));
  takePower(world, caster, state, spell, target, targets, results, cost, at, ctx, rng);
  const cooldown = cooldownOf(caster, spell, ctx);
  if (cooldown) state.cooldowns[spell.id] = at + cooldown;
  const [hit] = launchTargets(world, caster, target, spell, targets, ctx, rng, at, undefined, results) as [TargetHit];
```

   - Add `result: hit.result` to the missile.
   - In `land`, pass `result: missile.result` into the TargetHit.
   - The mage's rolls stay in their order: the hit rolls first, then TakePower (no draw for mana), then the launch phase.

10. **TakePower.** Add:

```ts
/**
 * Spell::TakePower (S l.5504–5570) at the cast, after the hit rolls:
 * - mana in full, and the five-second rule's last spend (l.5566–5569);
 * - a rune spell's runes and runic power with the explicit target's hit (TakeRunePower, runes.ts);
 * - a runic-power spell's cost on a hit, else irand(0, cost / 4) of the cost after SPELLMOD_SPELL_COST_REFUND_ON_FAIL
 *   (l.5519–5534, l.5560–5563).
 * A hit is a result other than a miss, dodge or parry (l.5527: block, absorb and reflect count as hits; none is built);
 * a cast without a unit target hits. A cast by an item or a triggering aura takes none (l.5510): the runner's launch is
 * neither.
 */
function takePower(world: World, caster: Unit, state: CasterState, spell: SpellInfo, target: Unit, targets: Unit[], results: HitResult[], cost: number, at: number, ctx: CastContext, rng: Rng): void {
  const i = targets.indexOf(target);
  const hit = i < 0 || results[i] === "hit";
  switch (spell.cast.powerType) {
    case POWER.MANA:
      caster.power = (caster.power ?? 0) - cost;
      if (cost > 0) state.lastSpend = at;
      return;
    case POWER.RUNE: takeRunePower(world, caster, state, spell, hit, at, ctx); return;
    case POWER.RUNIC_POWER: {
      const taken = hit ? cost : range(rng, 0, Math.trunc(Math.trunc(applyModF(caster, spell, OP.SPELL_COST_REFUND_ON_FAIL, cost, ctx)) / 4));
      caster.power = Math.max(0, (caster.power ?? 0) - taken);
      return;
    }
    default: throw new Error(`spell ${spell.id}: power type ${spell.cast.powerType} is not built`);
  }
}
```

11. **castTriggeredNow** calls `launchTargets` as before (its results default to the rolls).

12. **The melee damage at the hit.** In `hitTarget`:
   - the miss branch's event becomes `{ e: "miss", source: caster.id, unit: target.id, spell: spell.id, ...(t.result === "dodge" || t.result === "parry" ? { outcome: t.result } : {}) }`, and its `procHit` gets `result: t.result`;
   - replace the damage block with:

```ts
  let dealt = 0, blocked = 0;
  if (t.damage > 0) {
    if (spell.cast.dmgClass === DMG_CLASS.MELEE) {
      // CalculateSpellDamageTaken's melee part (melee.ts, U l.1531–1609), then for a non-physical school the partial
      // resist (CalcAbsorbResist U l.1644–1652; U l.2359 skips the physical).
      const r = meleeSpellDamageTaken(world, caster, target, spell, t.damage, t.crit, rng, ctx);
      blocked = r.blocked;
      const resisted = spell.school & 1 ? 0 : rollResist(rng, r.damage, caster.level, target.level, 0);
      dealt = r.damage - resisted;
      strike(world, caster, target, spell, dealt, { ...(t.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}), ...(blocked ? { blocked } : {}) }, ctx);
    } else {
      const damage = t.crit ? critDamage(caster, target, spell, t.damage, ctx) : t.damage;
      const resisted = rollResist(rng, damage, caster.level, target.level, 0);
      dealt = damage - resisted;
      strike(world, caster, target, spell, dealt, { ...(t.crit ? { crit: true as const } : {}), ...(resisted ? { resisted } : {}) }, ctx);
    }
  }
  procHit(world, caster, target, spell, ctx, { damage: dealt, crit: t.crit, miss: false, launched: t.damage, result: "hit", ...(blocked ? { blocked } : {}) }, at);
```

- [ ] **Step 7: Procs, crit, costs and the power check**

1. **procs.ts.**
   - `classFlags`: before its throw, add:

```ts
  // prepareDataForTriggerSystem (S l.2314–2321): a melee spell's done flags with its hand's, the taken one.
  if (spell.cast.dmgClass === DMG_CLASS.MELEE)
    return [P.DONE_SPELL_MELEE_DMG_CLASS | (hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) ? P.DONE_OFFHAND_ATTACK : P.DONE_MAINHAND_ATTACK), P.TAKEN_SPELL_MELEE_DMG_CLASS];
```

     Change the throw's text to "procs of ranged spells are not built".
   - `procFlagsOf`: count TAKEN_DAMAGE for weapon effects too: `if (spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || WEAPON_EFFECTS.has(e.effect))) taken |= P.TAKEN_DAMAGE;`.
   - `procHit`'s `r` gains `result?: string; blocked?: number`, and its hit mask becomes (the DamageInfo of U l.199–255):

```ts
    hitMask: (r.miss ? (r.result === "dodge" ? HIT.DODGE : r.result === "parry" ? HIT.PARRY : HIT.MISS) : struck && r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0),
```

2. **rolls.ts** `checkCritBuilt`: after the CANT_CRIT/NONE line, add `if (spell.cast.dmgClass === DMG_CLASS.MELEE) return; // melee.ts meleeSpellCritChance`.

3. **damage.ts `powerCostOf`.**
   - Replace the mana-only throw with: `if (spell.cast.powerType !== POWER.MANA && spell.cast.powerType !== POWER.RUNE && spell.cast.powerType !== POWER.RUNIC_POWER) throw new Error(\`spell ${spell.id}: power type ${spell.cast.powerType} is not built yet\`);`.
   - A rune spell with a cost is an error (Step 1, reading 2): `if (spell.cast.powerType === POWER.RUNE && spell.cast.manaCost) throw new Error(\`spell ${spell.id}: a rune spell with a ManaCost (GetPower(POWER_RUNE), S l.7484–7487) is not built\`);`.
   - The percentage only for mana: `if (spell.cast.manaCostPct && spell.cast.powerType === POWER.MANA) cost += …`, with the comment "(runes and runic power: 'Not implemented yet', SI l.2868–2871)".
   - Update the doc comment: "Mana, runes (cost 0: the runes are runes.ts's) and runic power (ManaCost × 10 in Spell.dbc)".

4. **damage.ts `damageDone`, the AP coefficients.** Replace `if (row && (row.ap > 0 || row.apDot > 0)) throw …` with the code below, and add `apShare` to `total`: `const total = apShare + spellPowerShare(…)`.

```ts
  // spell_bonus_data's attack-power coefficients (U l.8654–8680): int32(coefficient × stack × ApCoeffMod × (the victim's
  // MELEE_ATTACK_POWER_ATTACKER_BONUS + the total attack power)), for the main hand (a ranged weapon spell not built).
  const apCoefficient = row ? (kind === "dot" ? row.apDot : row.ap) : 0;
  let apShare = 0;
  if (apCoefficient > 0) {
    if (!caster.sheet) throw new Error(`spell ${spell.id}: an attack-power coefficient needs the caster's sheet`);
    if (spell.cast.dmgClass === DMG_CLASS.RANGED) throw new Error(`spell ${spell.id}: a ranged spell's attack-power coefficient is not built`);
    const ap = f(auraSum(victim, 165) + totalAttackPower(caster.sheet));
    apShare = Math.trunc(f(f(f(f(apCoefficient) * stack) * apCoeffMod(caster, spell, victim)) * ap));
  }
```

   And add, after `damageDone`:

```ts
/**
 * ApCoeffMod (U l.8562, l.8620–8642): 1, + Impurity (the Death Knight's DUMMY of icon 1986, effect 0: AddPct) for a family-15
 * spell. Blood Boil's disease bonus (l.8636–8641) and the Sigil of the Vengeful Heart (l.8626–8632) are S2a2's: errors.
 */
function apCoeffMod(caster: Unit, spell: SpellInfo, victim: Unit): number {
  if (spell.family !== 15) return 1;
  if (spell.familyFlags[0] & 0x00040000 && victim.auras.length) throw new Error(`spell ${spell.id}: Blood Boil's disease bonus (U l.8636–8641) is S2a2's`);
  if (spell.familyFlags[0] & 0x2000 && caster.auras.some((a) => a.spell === 64962)) throw new Error(`spell ${spell.id}: the Sigil of the Vengeful Heart (U l.8626–8632) is not built`);
  const impurity = caster.sheet?.auraEffects.find((e) => e.aura === AURA.DUMMY && e.i === 0 && recordOf(e.spell)?.family === 15 && recordOf(e.spell)?.icon === 1986);
  return impurity ? f(1 + f(f(impurity.amount) / 100)) : 1;
}
```

   Import `POWER` from `./data.ts` and `totalAttackPower` from `../character/sheet.ts`. sheet.ts imports data.ts and mods.ts only, so there is no cycle. Update `damageDone`'s doc comment: the AP coefficients are built (U l.8654–8680).

5. **damage.ts `pctDone`, the item filter of U l.8238–8256.** It replaces S1's throw for an item-dependent aura; the S1 mage meets no such aura, so its numbers stay:

```ts
  // An aura needing an item (U l.8238–8256): none for a spell needing none when the aura is physical and lacks
  // SPELL_ATTR5_AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM (Two-Handed Weapon Specialization on a spell, l.8239–8243);
  // else it counts when an equipped item fits, which the sheet's passive auras do (sheet.ts makes them active only so);
  // a held one is not built.
  const keep = (e: AuraEffectView): boolean => {
    if (e.itemClass !== -1 && spell.itemClass === -1 && e.misc === 1 && !recordHasAttr(recordOf(e.spell)!, ATTR.AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM)) return false;
    if (!validateAttribute6(spell, kind) || !(e.misc & spell.school)) return false;
    if (e.itemClass !== -1 && !e.key.startsWith("p:")) throw new Error(`spell ${spell.id}: a held MOD_DAMAGE_PERCENT_DONE aura that needs an item (U l.8248–8255) is not built`);
    return true;
  };
  let mod = auraProductF(caster, AURA.MOD_DAMAGE_PERCENT_DONE, keep);
```

   Import `recordHasAttr`.

6. **castable.ts, the power check by type.** Add:

```ts
/**
 * Spell::CheckPower (S l.7444–7490) after the cost: a rune spell's runes (CheckRuneCost, runes.ts; a caster without runes
 * is not a Death Knight, which AzerothCore lets through, S l.5626–5627), else the power of the spell's type, which a
 * caster of another power type has none of.
 */
export function lacksPower(caster: Unit, state: CasterState, spell: SpellInfo, cost: number, at: number, ctx?: CastContext): boolean {
  if (spell.cast.powerType === POWER.RUNE) return state.runes !== null && !checkRuneCost(caster, state.runes, spell, at, ctx);
  return (spell.cast.powerType === state.powerType ? caster.power ?? 0 : 0) < cost;
}
```

   In `planCast`, replace `if ((caster.power ?? 0) < cost) return "power";` with `if (lacksPower(caster, state, spell, cost, at, ctx)) return "power";`.
   Imports: `POWER` (data.ts), `checkRuneCost` (runes.ts), `type CasterState` (state.ts).

- [ ] **Step 8: Run the tests**

Run: `node --test tests/engine-weapon-spells.test.ts tests/engine-spell-data.test.ts tests/engine-spell-runner.test.ts tests/engine-spell-damage.test.ts tests/engine-spell-kit-check.test.ts tests/engine-spell-castable.test.ts`, then `npm test`, then `npx tsc --noEmit -p .`
Expected: all PASS, no type errors.

Failures to look for:
- **The runner test's rune cooldown is 9 250, not 10 000:** the first use had a grace. The first use of a rune never has one (`cycled` false).
- **The crit expectation is off:** a held crit aura or a school crit aura the test does not name. Name it, and widen the test's expectation to the code's formula, never the rule.

- [ ] **Step 9: Reference runs and stage**

Run `node tools/golden.ts`: `all 36 runs identical`. The mage pays as before, its rolls keep their order, and its spells' ranges have no melee flag. If a run differs, find the change in the mage's path (`inRange`, `takePower`, `pctDone`) and fix it there.
`git add src/engine/spells/melee.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/damage.ts src/engine/spells/procs.ts src/engine/spells/rolls.ts src/engine/spells/mods.ts src/engine/spells/data.ts src/engine/spells/state.ts src/engine/character/specs.ts tests/engine-weapon-spells.test.ts tests/engine-spell-data.test.ts`

---

### Task 9: The swing timer and the next-melee slot

AzerothCore's swing:
- **The timer.** Each hand's m_attackTimer counts down every update (U l.590–625); it is not suspended by a cast unless the spell has SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS.
- **The swing** (Player::Update PU l.158–225), while the player attacks (UNIT_STATE_MELEE_ATTACKING) and does not cast (UNIT_STATE_CASTING):
  - a ready main hand swings if the victim is within melee range and within 120° in front;
  - else its timer is set to 100 ms;
  - the off hand swings in a later update than the main hand, and its facing failure sets the main hand's timer (l.217–218);
  - a swing resets its hand's timer: int32(GetAttackTime × m_modAttackSpeedPct) (U l.769–772).
- **The reset on a cast.** Spell::_cast resets the timers at its end (S l.4095–4106, l.4179–4196) for a spell that IsAutoActionResetSpell (S l.8453–8466):
  - not triggered, with SPELL_INTERRUPT_FLAG_INTERRUPT;
  - not an instant with SPELL_ATTR6_DOESNT_RESET_SWING_TIMER_IF_INSTANT;
  - not SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS;
  - no IGNORE_MELEE_RESET aura for it;
  - not a spell with a cast time that was made instant.
- **The next-melee slot.** A next-swing spell (SPELL_ATTR0_ON_NEXT_SWING or _NO_DAMAGE) goes into CURRENT_MELEE_SPELL at its prepare (S l.8298–8308), out of range or not (S l.3668–3675). The next main-hand swing casts it instead of the white hit (U l.2814–2840) after CheckCast(false):
  - a failure for power gives the white hit anyway;
  - any other failure gives no swing at all.

The runner swings at the exact ms the timer reaches 0. AzerothCore swings at the first update with the timer at 0 or below, and the reset drops the overshoot. So a swing there is up to one update later than here, and each one shifts the next: S2b's capture compares the swing times with that tolerance.

Only melee specs keep a timer (specs.ts MELEE_SPECS): the mage casts on with no swing state touched, and the golden runs stay identical.

**Files:**
- Create: `src/engine/spells/swing.ts`
- Modify: `src/engine/spells/state.ts`, `runner.ts`, `cast.ts` (launch's end, cancelCast), `castable.ts` (`checkNextMelee`), `view.ts`, `melee.ts` (the dual-wield check reads the typed state)
- Test: `tests/engine-swing-timer.test.ts`

- [ ] **Step 1: Read the open readings first**

Where an answer differs from this plan, the code wins, and the report says so.
1. **The boundary radius** (PU l.186–187, `IsWithinBoundaryRadius`, U l.828–836). The facing check is skipped within max(the victim's UNIT_FIELD_BOUNDINGRADIUS, 2 yd). Read `WorldObject::IsInDist` (Object.h/.cpp: whether the distance includes object sizes) and creature_model_info 27510's BoundingRadius (`SELECT BoundingRadius FROM creature_model_info WHERE DisplayID=27510`).
   - If it can be built with one exported number per creature, add `boundingRadius` to `CreatureCombat` and skip the facing check within it.
   - Otherwise leave the facing check at every distance, and keep the open point that Task 10 writes.
2. **The first swing.** Unit::Attack (U l.7109–7240) does not touch the timers, so a timer at 0 swings at once. Confirm that `Player::Update` reads `isAttackReady` (timer ≤ 0) the same way for a fresh attack.

- [ ] **Step 2: Write the failing tests**

Create `tests/engine-swing-timer.test.ts`:

```ts
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState, enableCaster } from "../src/engine/spells/runner.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { AUTO_ATTACK, playerTable } from "../src/engine/spells/melee.ts";
import { defineSpellForTest, POWER, recordOf, type SpellRecord } from "../src/engine/spells/data.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { dkLab } from "./dk-helpers.ts";

const swings = (events: readonly StreamEvent[]) => events.filter((e) => (e.e === "damage" || e.e === "miss") && e.spell === AUTO_ATTACK && e.source === 0);
const once = (spell: number, at = 0): Decider => { let done = false; return (w, u) => (done || w.time < at ? null : ((done = true), { spell, target: u.target! })); };
function variant(t: TestContext, id: number, change: (r: SpellRecord) => SpellRecord): void {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(49930)!))));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
}
/** Blood Strike as a runic-power spell without runes (40 runic power), with `extra` attributes or cast fields. */
const spender = (attributes = 0, cast: Partial<NonNullable<SpellRecord["cast"]>> = {}) => (r: SpellRecord): SpellRecord => {
  const { runeCost: _runes, ...rest } = r.cast!;
  return { ...r, attributes: r.attributes | attributes, cast: { ...rest, powerType: POWER.RUNIC_POWER, manaCost: 400, ...cast } };
};

test("a melee spec swings at once, then every int32(GetAttackTime × m_modAttackSpeedPct) ms", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  startAttack(dk, dummy.id, 0);
  run(world, 36_000, systems);
  const swing = dk.sheet!.mainHand!.swing;
  assert.equal(swings(world.events).length, Math.floor(36_000 / swing) + 1);
});

test("out of melee range the swing is retried every 100 ms (PU l.177–184) and comes on the first retry in reach", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true, distance: 10 });
  startAttack(dk, dummy.id, 0);
  run(world, 1000, systems);
  assert.equal(swings(world.events).length, 0);
  dk.pos = { x: 7, y: 0 };
  run(world, 1000, systems);
  // The retry at 1 000 found it out of reach (the step moved it after); the next is 1 100.
  assert.equal(swings(world.events)[0]!.t, 1100);
});

test("facing away it is retried every 100 ms too (PU l.186–193)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  dk.facing = Math.PI;
  startAttack(dk, dummy.id, 0);
  run(world, 3000, systems);
  assert.equal(swings(world.events).length, 0);
  dk.facing = 0;
  run(world, 200, systems);
  assert.equal(swings(world.events).length, 1);
});

test("a cast with a cast time and SPELL_INTERRUPT_FLAG_INTERRUPT: no swing during it, the timer reset at its end (S l.4179–4196)", (t) => {
  variant(t, 990901, spender(0, { castTime: 1500, interruptFlags: 0x8, gcd: 0, gcdCategory: 0 }));
  const { world, dk, dummy, systems } = dkLab(once(990901, 1000), { enable: true });
  dk.power = 1000;
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  run(world, 2500 + swing - 50, systems);
  assert.equal(swings(world.events).length, 1, "only the swing at 0");
  run(world, 100, systems);
  assert.equal(swings(world.events).length, 2, "the next at the cast's end + a swing");
});

test("an instant without the interrupt flag (Blood Strike, InterruptFlags 0) leaves the swing timer alone", () => {
  const { world, dk, dummy, systems } = dkLab(once(49930, 1000), { enable: true });
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  run(world, swing + 50, systems);
  assert.equal(swings(world.events).length, 2);
});

test("the next-melee slot: the main-hand swing casts the queued spell instead of the white hit (U l.2814–2840)", (t) => {
  variant(t, 990902, spender(0x4, { gcd: 0, gcdCategory: 0 }));
  const { world, dk, dummy, systems } = dkLab(once(990902), { enable: true });
  dk.power = 1000;
  startAttack(dk, dummy.id, 0);
  const swing = dk.sheet!.mainHand!.swing;
  // At 0 the white swing comes first (SWING before DECISION in the ms); the decision queues the spell for the next.
  run(world, swing + 50, systems);
  assert.equal(swings(world.events).length, 1);
  assert.ok(world.events.some((e) => e.e === "spell" && e.spell === 990902));
  assert.ok(dk.power! < 1000 || world.events.some((e) => e.e === "miss" && e.spell === 990902));
  assert.equal(casterState(dk)!.melee.next, null);
});

test("the slot's spell short of power: the white hit anyway (U l.2826–2830); refused otherwise (its cooldown): no swing at all", (t) => {
  variant(t, 990903, spender(0x4, { gcd: 0, gcdCategory: 0 }));
  const poor = dkLab(once(990903), { enable: true });
  poor.dk.power = 400;
  startAttack(poor.dk, poor.dummy.id, 0);
  run(poor.world, 50, poor.systems);
  poor.dk.power = 0;
  run(poor.world, poor.dk.sheet!.mainHand!.swing, poor.systems);
  assert.equal(swings(poor.world.events).length, 2);
  assert.ok(!poor.world.events.some((e) => e.e === "spell" && e.spell === 990903));
  const cooling = dkLab(once(990903), { enable: true });
  cooling.dk.power = 1000;
  startAttack(cooling.dk, cooling.dummy.id, 0);
  run(cooling.world, 50, cooling.systems);
  casterState(cooling.dk)!.cooldowns[990903] = 1e9;
  run(cooling.world, cooling.dk.sheet!.mainHand!.swing, cooling.systems);
  assert.equal(swings(cooling.world.events).length, 1);
  assert.ok(!cooling.world.events.some((e) => e.e === "spell" && e.spell === 990903));
});

test("dual wield: the off hand swings one ms after the main hand, and a white swing misses 19 % more (U l.14958–14961)", () => {
  const { world, dk, dummy } = dkLab();
  const single = playerTable(world, dk, dummy, 0).miss;
  // A made-up second weapon (the main hand's copy): only the hands' count is the test's.
  dk.sheet = { ...dk.sheet!, offHand: { ...dk.sheet!.mainHand! } };
  assert.equal(playerTable(world, dk, dummy, 0).miss, single + 1900);
  const lab = dkLab();
  lab.dk.sheet = { ...lab.dk.sheet!, offHand: { ...lab.dk.sheet!.mainHand! } };
  enableCaster(lab.dk);
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 50, lab.systems);
  assert.equal(swings(lab.world.events).length, 2);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-swing-timer.test.ts`
Expected: FAIL: `src/engine/spells/swing.ts` does not exist.

- [ ] **Step 4: Create swing.ts**

Create `src/engine/spells/swing.ts`:

```ts
// The swing timer and the next-melee slot (stage S2a1, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Melee"):
// each hand's m_attackTimer as the exact ms it reaches 0, the swing in Player::Update (PU l.158–225), the reset at a
// cast's end (S l.4095–4196), CURRENT_MELEE_SPELL (U l.2814–2840). The runner runs the swings at their exact ms; a server
// swings at its first update past them, dropping the overshoot (U l.769–772), so S2b compares within one update.

import type { Unit, World } from "../types.ts";
import { MELEE_SPECS } from "../character/specs.ts";
import { ATTR, hasAttr, spellInfo, type SpellInfo } from "./data.ts";
import { auraEffectsOf, isAffected, type CastContext } from "./mods.ts";
import type { CasterState } from "./state.ts";
import { checkHeldMeleeStats, hasInArc, swing, weaponOfHand, withinMeleeRange, type Hand } from "./melee.ts";
import { launch } from "./cast.ts";
import { checkNextMelee } from "./castable.ts";

/** SPELL_INTERRUPT_FLAG_INTERRUPT (SpellDefines.h l.37); SPELL_AURA_IGNORE_MELEE_RESET (SAD l.335). */
const INTERRUPT_FLAG_INTERRUPT = 0x8, IGNORE_MELEE_RESET = 272;

/** The spell in CURRENT_MELEE_SPELL: its target, the cost taken at its prepare (m_powerCost) and its cast's context. */
export interface NextMelee { spell: number; target: number; cost: number; ctx: CastContext }

/** A unit's melee (in CasterState.melee). */
export interface MeleeState {
  /** The unit it attacks (UNIT_STATE_MELEE_ATTACKING, Unit::m_attacking), or null. */
  target: number | null;
  /** When each hand's timer reaches 0, exact ms; `off` null without an off-hand weapon. */
  main: number;
  off: number | null;
  /** The earliest ms a swing may come: after a cast's end (UNIT_STATE_CASTING blocks it, PU l.158) and the attack's start; the off hand's one ms after a main-hand swing (PU l.211–212). */
  resume: number;
  offResume: number;
  /** CURRENT_MELEE_SPELL. */
  next: NextMelee | null;
}

/** The timers at 0 (U l.367–369): a fresh attack swings at once. */
export function initMelee(unit: Unit, at: number): MeleeState {
  return { target: null, main: at, off: unit.sheet?.offHand ? at : null, resume: at, offResume: at, next: null };
}

const isMeleeSpec = (unit: Unit): boolean => MELEE_SPECS.has(`${unit.cls}:${unit.role}`);

/** Unit::Attack (U l.7109–7240) with melee: it attacks `target` from `at`; the timers keep their values. Only a melee spec. */
export function startAttack(unit: Unit, target: number, at: number): void {
  if (!isMeleeSpec(unit)) throw new Error(`${unit.name} (${unit.cls}:${unit.role}) is not a melee spec (specs.ts MELEE_SPECS)`);
  const state = unit.ai.caster as CasterState | undefined;
  if (!state) throw new Error(`${unit.name} attacks but is not a caster (enableCaster)`);
  state.melee.target = target;
  state.melee.resume = Math.max(state.melee.resume, at);
}

/** Unit::AttackStop: no more swings; the slot stays (AzerothCore clears it only when the spell finishes). */
export function stopAttack(unit: Unit): void {
  const state = unit.ai.caster as CasterState | undefined;
  if (state) state.melee.target = null;
}

/** The hand's swing time (resetAttackTimer U l.769–772): the sheet's; held haste is not built (melee.ts checkHeldMeleeStats). */
function swingOf(unit: Unit, hand: Hand): number {
  checkHeldMeleeStats(unit);
  return weaponOfHand(unit, hand).swing;
}

/** The hand that swings next and when, or null: attacking a living unit, alive, not casting (PU l.158). */
export function swingDue(world: World, unit: Unit, state: CasterState): { at: number; hand: Hand } | null {
  const m = state.melee;
  if (!unit.alive || m.target === null || state.casting || !world.units[m.target]?.alive) return null;
  const main = Math.max(m.main, m.resume);
  const off = m.off === null ? Infinity : Math.max(m.off, m.resume, m.offResume);
  return off < main ? { at: off, hand: 1 } : { at: main, hand: 0 };
}

/**
 * Player::Update's melee for the hand due at `at` (PU l.158–225):
 * - out of melee range its timer is 100 ms (l.177–184, l.215–216);
 * - outside 120° in front the main hand's timer is 100 ms, for either hand (l.186–193, l.217–218), so a failing off hand
 *   tries again the next ms. Within the victim's boundary radius the facing does not count: not built (Task 9 Step 1);
 * - else AttackerStateUpdate, and the hand's timer reset; after the main hand the off hand waits for a later update.
 */
export function runSwing(world: World, unit: Unit, state: CasterState, hand: Hand, at: number): void {
  const m = state.melee;
  const victim = world.units[m.target!]!;
  if (!withinMeleeRange(unit, victim)) {
    if (hand === 0) m.main = at + 100; else m.off = at + 100;
    return;
  }
  if (!hasInArc(unit, victim, (2 * Math.PI) / 3)) {
    m.main = at + 100;
    if (hand === 1) m.offResume = at + 1;
    return;
  }
  attackerStateUpdate(world, unit, state, victim, hand, at);
  if (hand === 0) { m.main = at + swingOf(unit, 0); m.offResume = at + 1; }
  else m.off = at + swingOf(unit, 1);
}

/**
 * AttackerStateUpdate (U l.2767–2874): on the main hand, the slot's spell in place of the white hit after its
 * CheckCast(false); short of power the white hit anyway, any other failure no swing (l.2814–2840); else the white swing.
 */
function attackerStateUpdate(world: World, unit: Unit, state: CasterState, victim: Unit, hand: Hand, at: number): void {
  const next = hand === 0 ? state.melee.next : null;
  if (next) {
    state.melee.next = null;
    const refusal = checkNextMelee(world, unit, next, at);
    if (refusal === null) { launch(world, unit, state, spellInfo(next.spell), world.units[next.target]!, at, next.cost, next.ctx); return; }
    if (refusal !== "power") return;
  }
  swing(world, unit, victim, hand, at);
}

/**
 * Spell::_cast's reset of the swing timers (S l.4095–4106, l.4179–4196) with IsAutoActionResetSpell (S l.8453–8466), for a
 * melee spec's cast: not triggered, SPELL_INTERRUPT_FLAG_INTERRUPT, not an instant with DOESNT_RESET_SWING_TIMER_IF_INSTANT,
 * not DO_NOT_RESET_COMBAT_TIMERS, no IGNORE_MELEE_RESET aura for it, not a spell with a cast time made instant.
 */
export function resetSwingOnCast(unit: Unit, state: CasterState, spell: SpellInfo, ctx: CastContext, at: number): void {
  if (!isMeleeSpec(unit) || ctx.triggered || !(spell.cast.interruptFlags & INTERRUPT_FLAG_INTERRUPT)) return;
  const castTime = ctx.castTime ?? 0;
  if (!castTime && hasAttr(spell, ATTR.DOESNT_RESET_SWING_TIMER_IF_INSTANT)) return;
  if (hasAttr(spell, ATTR.DO_NOT_RESET_COMBAT_TIMERS)) return;
  if (auraEffectsOf(unit).some((e) => e.aura === IGNORE_MELEE_RESET && isAffected(spell, e.family, e.classMask))) return;
  if (castTime === 0 && spell.cast.castTime > 0) return;
  state.melee.main = at + swingOf(unit, 0);
  if (state.melee.off !== null) state.melee.off = at + swingOf(unit, 1);
}

/** A cast with a cast time or a channel under SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS suspends the timers (U l.591–625): not built. */
export function checkTimersSuspended(spell: SpellInfo): void {
  if (hasAttr(spell, ATTR.DO_NOT_RESET_COMBAT_TIMERS)) throw new Error(`spell ${spell.id}: a cast that suspends the swing timers (SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS, U l.591–625) is not built`);
}
```

- [ ] **Step 5: The state, the slot's check, the runner's work**

1. **state.ts.** Add `import type { MeleeState } from "./swing.ts";` and to `CasterState`: `/** The swing timers and the next-melee slot (swing.ts). */ melee: MeleeState;`. Then simplify melee.ts's dual-wield read to `casterState(attacker)?.melee.next` (Task 5's note).

2. **castable.ts.** Add the slot's check at the swing:

```ts
/**
 * Spell::CheckCast(false) of the slot's spell when the swing comes (U l.2819): the caster alive, its cooldown, its GCD
 * (S l.5924; a category 0 has none), the target alive and attackable, the power against the cost taken at its prepare
 * (CheckPower S l.7444–7490). The range is not checked for an instant when not strict (CheckRange S l.7350–7352).
 */
export function checkNextMelee(world: World, caster: Unit, next: { spell: number; target: number; cost: number; ctx: CastContext }, at: number): CastRefusal | null {
  const state = casterState(caster)!;
  const spell = spellInfo(next.spell);
  const target = world.units[next.target];
  if (!caster.alive) return "dead";
  if ((state.cooldowns[spell.id] ?? 0) > at) return "cooldown";
  if (spell.cast.gcdCategory && (state.gcd[spell.cast.gcdCategory] ?? 0) > at) return "gcd";
  if (!target?.alive || !isAttackable(world, target)) return "target";
  if (lacksPower(caster, state, spell, next.cost, at, next.ctx)) return "power";
  return null;
}
```

3. **runner.ts.**
   - Imports: `isNextMeleeSpell` (data.ts), `powerCostOf` with `gcdOf` (damage.ts), and `initMelee`, `swingDue`, `runSwing`, `checkTimersSuspended` (swing.ts).
   - `enableCaster`'s state literal gets `melee: initMelee(unit, at)`.
   - In `startCast`, before `planCast`:

```ts
  const spell0 = spellInfo(intent.spell);
  if (isNextMeleeSpell(spell0)) return queueNextMelee(world, caster, state, intent, at);
```

     Rename `spell0` if it clashes. After `planCast` succeeds, for a cast with a cast time or a channel: `if (time > 0 || channel) checkTimersSuspended(spell);`.
   - Add after `startCast`:

```ts
/**
 * Spell::prepare of a next-swing spell (S l.3564–3826): its CheckCast, where out of range does not stop it (l.3668–3675);
 * it waits in CURRENT_MELEE_SPELL (S l.8298–8308) with the cost taken now (m_powerCost, l.3647), with no cast bar and no
 * cast time; the GCD as any spell (l.3821). A second one replaces it (Unit::SetCurrentCastedSpell). A next-swing spell
 * with a cast time is not built.
 */
function queueNextMelee(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const spell = spellInfo(intent.spell);
  if (spell.cast.castTime > 0) throw new Error(`spell ${spell.id}: a next-swing spell with a cast time is not built`);
  const plan = planCast(world, caster, intent, at);
  let ctx: CastContext, cost: number;
  if (plan === "range") { ctx = { spell: spell.id, applied: [], castTime: 0 }; cost = powerCostOf(caster, spell, ctx); }
  else if (typeof plan === "string") return false;
  else ({ ctx, cost } = plan);
  state.melee.next = { spell: spell.id, target: intent.target, cost, ctx };
  const gcd = gcdOf(caster, spell, ctx);
  if (gcd) state.gcd[spell.cast.gcdCategory] = at + gcd;
  state.readyAt = Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}
```

   - In the loop, after the QUEUE offers and before the power tick:

```ts
        // The swing (PU l.158–225) at its exact ms; the hand as the unit's own order (main 0, off 1).
        const due = swingDue(world, unit, state);
        if (due) offer(due.at, SWING, unit.id, due.hand, () => runSwing(world, unit, state, due.hand, due.at));
```

   - In the CAST_END handler, as its first line after `state.casting = null; unit.cast = null;`: `state.melee.resume = Math.max(state.melee.resume, casting.ends);` (the swing may come again from the cast's end).
   - Import `type CastContext` from `./mods.ts` if not imported.

4. **cast.ts.**
   - At the end of `launch` (after the channel or the land), add `resetSwingOnCast(caster, state, spell, ctx, at);` (S l.4179–4196: after handle_immediate or the missile's launch), and before the missile's early `return` too: put it before `state.missiles.push(missile); return;` as well.
   - In `cancelCast`, before each `state.readyAt = …`, add `state.melee.resume = Math.max(state.melee.resume, at);`.
   - Import `resetSwingOnCast` from `./swing.ts`.

5. **view.ts.** Add to `CasterView`:

```ts
  /** The unit it attacks and the spell queued for its next main-hand swing (CURRENT_MELEE_SPELL). */
  attacking: number | null; nextMelee: { spell: number; target: number } | null;
```

   Fill them with `attacking: state.melee.target, nextMelee: state.melee.next ? { spell: state.melee.next.spell, target: state.melee.next.target } : null`.

- [ ] **Step 6: Run the tests**

Run: `node --test tests/engine-swing-timer.test.ts tests/engine-weapon-spells.test.ts tests/engine-runes.test.ts tests/engine-spell-runner.test.ts tests/engine-spell-evocation.test.ts tests/engine-spell-view.test.ts`, then `npm test`, then `npx tsc --noEmit -p .`
Expected: all PASS, no type errors.

Failures to look for:
- **The cadence test is one swing short:** the first swing waited for a full timer. The timer starts at 0 (`initMelee`).
- **The cast-reset test sees a swing during the cast:** `swingDue` must return null while `state.casting` holds.

- [ ] **Step 7: Reference runs and stage**

Run `node tools/golden.ts`: `all 36 runs identical`. `resetSwingOnCast` returns for the mage, a ranged spec; no mage swings.
`git add src/engine/spells/swing.ts src/engine/spells/state.ts src/engine/spells/castable.ts src/engine/spells/runner.ts src/engine/spells/cast.ts src/engine/spells/view.ts src/engine/spells/melee.ts tests/engine-swing-timer.test.ts`

---

### Task 10: The open points, the night report, the full check

**Files:**
- Modify: `src/engine/spells/runner.ts` (the comment above `checkKit`)
- Modify: `docs/NIGHT-REPORT.md`

- [ ] **Step 1: The open points above checkKit**

In `runner.ts`, remove the S1 point "Damage on a player target would count the taken modifiers twice …": Task 1 fixed it.

Add a block "Open points S2a1 adds:" with:
- **The boss's melee.** combat.ts rollMelee keeps its [I] chances (doubles; no facing, no casting victim, no clamp of the miss chance), rolled through meleeTable.ts's table; its damage keeps the [I] armour (no ceil, no armour penetration) and its `dealDamage`. S2c moves it to melee.ts's exact chances with the declared golden renewal.
- **Spell facing.** FacingCasterFlags (S l.7398–7400) is exported but not checked: a mage bot's facing is not kept towards its target, and the check would change the reference runs. S2c builds it with the renewal. The swing's facing (PU l.186–193) is built.
- **The boundary radius.** The facing exemption within it (PU l.186–187) is what Task 9 Step 1 found: built, or not built for want of the creature's BoundingRadius.
- **Combat.** "In combat" is the fight's (world.combatStart), not Unit::IsInCombat per unit: a rune's grace and runic power's decay follow the fight.
- **Server ticks.**
  - Runes, grace, runic power's 2 s ticks and the swings are exact ms. The server's come at its updates: the 2 s counter's phase is 0 here (the login's there), a swing up to one update later, the overshoot dropped. S2b measures them.
  - A dead unit's clocks are shifted by whole steps, not from the death's ms.
- **Haste.** A haste change does not rescale a running swing timer (ApplyAttackTimePercentMod U l.13138–13150); held haste auras are errors (melee.ts checkHeldMeleeStats). The sheet applies the haste rating as one value, while the server applies each item's change, so a swing can differ by 1 ms.
- **Creatures.** Only the dummy carries `UnitDef.creature`: melee against another creature is an error until S2c exports theirs. Their auras without a record are not seen by the melee code (no armour debuffs yet) and are skipped as proc candidates (the S1b point).
- **Not built (errors where met):** unarmed swings, a weapon's second damage, ranged weapons and spells, a complete block, item-dependent armour penetration and damage percent held in the fight, absorbs, the class scripts of MeleeDamageBonusDone, the diseases' bonuses (S2a2), PvP.
- **Rune conversion.** Removing a spent SPELL_AURA_CONVERT_RUNE aura (RestoreBaseRune P l.13780–13787) is not built; S2a2's death-rune scripts convert with passive auras.

Add to the "Not in S1b" style list: "The Blood DK's proc and scripted auras (Blade Barrier, Death Rune Mastery, Spell Deflection, Icy Talons, the T10 4P, the ICC tank trinket, the Runestrike relic, Frost Presence's script spell_dk_presence) are S2a2's: enableCaster on the premade's full sheet fails, naming the first (tests/engine-melee-swing.test.ts)."

- [ ] **Step 2: The night report**

Append to `docs/NIGHT-REPORT.md` a section "Blood Death Knight S2a1: melee, runes and runic power (23 Nov 2026)". It names:
- **One damage-taken path.** `applyDamage` and `dealDamage`, why `dealDamage` keeps `takenModifier`, and the Frost Presence example (9 200, not 8 464).
- **The tables.** meleeTable.ts shared by the boss and the player; the player's chances against the dummy (miss 8 %, dodge 6.45 %, parry 14 %, block 5.6 %, glancing 24 %, crit −4.8 %); expertise as a float.
- **The white swing.** Its damage path, the threat with Frost Presence, its procs (an event without a spell).
- **Melee spells.** EffectWeaponDmg, MeleeSpellHitResult, the separate crit and block rolls, the AP coefficients, Blood Strike in the kit.
- **The swing timer and the next-melee slot.**
- **Runes and runic power.**
- **The three places where the code differs from the spec:** the slot order, the swing reset, the SpellRuneCost column order.
- **Step 1's readings in Tasks 8 and 9:** Heart Strike's empty effect 2 for S2a2, the boundary radius.
- **What was checked.** The tests, the types, the reference runs identical, the weapon's parity fixture (or that its step is BLOCKED), and that nothing changes in the browser (no fight uses it): name it as not looked at, since S2a1 shows nothing new.

- [ ] **Step 3: The full check**

Run:
- `npm test`;
- `npx tsc --noEmit -p .`;
- `node tools/golden.ts`;
- `node tools/check-text.ts` only if a label was added (none is in S2a1).

Expected:
- every test passes (about 441 + the new ones; 2 skipped is normal);
- no type errors;
- `all 36 runs identical`.

- [ ] **Step 4: Stage**

`git add src/engine/spells/runner.ts docs/NIGHT-REPORT.md`

---

## Self-review notes (done while writing, for both parts)

- **Spec coverage, S2a1's part:**
  - the double taken-modifier → Task 1;
  - `melee.ts` with both tables (white swing U l.2990–3175; melee spell U l.3359, crit S l.8758–8760, block U l.1551) → Tasks 2, 5, 8;
  - glancing on white swings only → Task 5 (the player's table), Task 8 (MeleeSpellHitResult has none);
  - expertise, weapon skill against level 83, armour → Tasks 4, 5, 6;
  - the boss's rollMelee as a caller with its results kept → Task 2 (the 40 000-roll equivalence test);
  - the swing timer (main, off, the 100 ms retry, the reset on a cast) → Task 9;
  - the next-melee slot, with the white hit when short of power → Task 9;
  - weapon-damage effects (percent, normalized, bonus) → Task 8;
  - the AP coefficients → Task 8;
  - runes (slots, base cooldown, haste-free, grace, index order and death runes in two passes, the miss cooldown, the death-rune hook, the view) → Task 7;
  - runic power (×10, 1 000, decay out of combat, gained and spent per spell from Spell.dbc and SpellRuneCost.dbc) → Tasks 7, 8;
  - the data export (SpellRuneCost, the weapon's fields, KITS) → Tasks 3, 8;
  - the sheet with the parity fixture → Task 4.
- **Deviations from the spec, following the code:**
  - the slot order (blood, blood, unholy, unholy, frost, frost);
  - the swing reset for instants with SPELL_INTERRUPT_FLAG_INTERRUPT;
  - the SpellRuneCost columns in RuneType order;
  - power type 5 for rune spells (the spec's "power type 6" is the spenders');
  - the table in a leaf module (meleeTable.ts), re-exported by melee.ts, against an import cycle through the boss modules.
- **Order:** the kit stays empty until Task 8, so that enableCaster works for the DK in Tasks 6–7 before the weapon effects are built. Blood Strike's data test moved to Task 8 with it.
- **Golden safety, by construction:**
  - no DK caster in a fight;
  - the boss's chances unchanged (proved roll for roll);
  - `dealDamage`'s arithmetic unchanged;
  - the mage's path: its rolls keep their order (hit rolls, then TakePower without a draw, then the launch); no melee range flag; no item-dependent done percent; `resetSwingOnCast` returns for a ranged spec;
  - `golden.ts` after every task catches anything else.
- **Open readings marked as steps:**
  - the dummy's creature_template and armour (Task 5 Step 3);
  - the reference's weapon damage (Task 4 Step 5, BLOCKED if the reference cannot run);
  - MeleeHitOutcome's values, a rune spell's mana cost, Heart Strike's effect 2 (Task 8 Step 1);
  - the boundary radius, the first swing (Task 9 Step 1).
- **Types used across tasks:**
  - `DamageExtra`, `applyDamage` (Task 1);
  - `MeleeOutcome`, `MeleeTable`, `meleeOutcome`, `hasInArc` (Task 2);
  - `Weapon`, `totalAttackPower`, `weaponDamageRange`, the sheet's new fields (Task 4);
  - `CreatureCombat`, `Hand`, `A`, `creatureOf`, `levelForTarget`, `creatureTypeMask`, `weaponSkillOf`, `defenseSkillOf`, `isCasting`, `meleeMissChance`, `dodgeOf`, `parryOf`, `blockOf`, `shieldBlockValue`, `meleeCritChance`, `expertiseOf`, `playerTable` (Task 5);
  - `AUTO_ATTACK`, `weaponOfHand`, `apMultiplier`, `armorReduced`, `meleeDamageDone`, `meleeDamageTaken`, `SwingResult`, `calculateSwing`, `swing`, `procMelee`, `eventSpell` (Task 6);
  - `RUNE`, `RuneType`, `Rune`, `RuneState`, `initRunes`, `inCombatAt`, `graceOf`, `baseCooldown`, `checkRuneCost`, `takeRunePower`, `restoreBaseRune`, `convertRune`, `removeRunesByAura`, `runeJustUsed`, `exitCombat`, `regenRunicPower` (Task 7);
  - `leewayOf`, `withinMeleeRange`, `checkHeldMeleeStats`, `attackTypeOf`, `weaponEffectDamage`, `HitResult`, `meleeSpellHit`, `isSpellBlocked`, `meleeSpellCritChance`, `meleeSpellDamageTaken`, `lacksPower` (Task 8);
  - `NextMelee`, `MeleeState`, `initMelee`, `startAttack`, `stopAttack`, `swingDue`, `runSwing`, `resetSwingOnCast`, `checkTimersSuspended`, `checkNextMelee` (Task 9).
- **Where the plan may be wrong, so the implementer checks:**
  - the line numbers cited from the AzerothCore checkout (read while writing; a moved line is fixed in the comment);
  - `tsc`'s list of literal `CastData` in tests (Task 3);
  - whether `bosses/dummy/index.ts`'s `spawn` is reachable as `dummy.spawn` (dk-helpers.ts);
  - the premade's exact auras, where a test names Frost Presence's 45 % threat, Black Ice's 4 % or Two-Handed Weapon Specialization's 4 % (the expectation follows the data).
