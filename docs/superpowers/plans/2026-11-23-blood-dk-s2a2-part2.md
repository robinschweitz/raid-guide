# Blood Death Knight S2a2, part 2 (areas, Rune Strike, taunts, absorbs, defensives, death runes, threat) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**This is part 2 of S2a2.** Part 1, `docs/superpowers/plans/2026-11-23-blood-dk-s2a2.md`, holds Tasks 1–7. Do it first: this part builds on its files, functions and test helpers. Its header (the rules, the abbreviations, the places where the code differs from the spec) applies here unchanged.

**Goal of this part:**
- Blood Boil (its disease bonus, its runic power) and Death and Decay (a persistent area aura);
- Rune Strike (56816's proc, 56817's charge, the next swing) and Dark Command (the taunt);
- the general absorb path, with Spell Deflection and Will of the Necropolis;
- Vampiric Blood, Icebound Fortitude, Frost Presence and Blade Barrier;
- Death Rune Mastery's death runes through S2a1's rune hook;
- spell threat (HandleThreatSpells; its wiring waits for Fable);
- the kit check at enable for the full premade, the open points, the night report.

---

## File structure (part 2)

| File | Responsibility |
| --- | --- |
| `src/engine/spells/area.ts` (create) | the persistent area aura: create, target map every 500 ms, ticks, expiry, removal at the caster's death |
| `src/engine/spells/absorb.ts` (create) | CalcAbsorbResist's absorb part with OnEffectAbsorb and AfterEffectAbsorb |
| `src/engine/spells/threat.ts` (create) | HandleThreatSpells; MatchUnitThreatToHighestThreat; the taunt's victim |
| `src/engine/spells/scripts/deathknight.ts` (modify) | spell_dk_blood_boil, _death_and_decay (both), _spell_deflection, _will_of_the_necropolis, _vampiric_blood, _icebound_fortitude, _presence, _blade_barrier, _death_rune |
| `src/engine/spells/cast.ts`, `castable.ts`, `runner.ts`, `state.ts` (modify) | the destination; ENERGIZE of runic power; ATTACK_ME; absorbs at the hit and the tick; passive periodic timers; the areas in the loop |
| `src/engine/spells/damage.ts` (modify) | Blood Boil's disease bonus in ApCoeffMod |
| `src/engine/spells/auras.ts`, `src/engine/combat.ts` (modify) | MOD_INCREASE_HEALTH; the refresh of the sheet's self buff; `victim` with a runner taunt; rollMelee's guard |
| `src/engine/spells/melee.ts`, `procs.ts` (modify) | absorbs on swings and melee spells; the ABSORB hit mask |
| `tests/dk-helpers.ts`, `tests/engine-melee-swing.test.ts` (modify) | the full premade in the lab |
| `docs/NIGHT-REPORT.md` (modify) | the S2a2 entry |

---

### Task 8: Blood Boil and Death and Decay

**Blood Boil 49941** (SCHOOL_DAMAGE 180–220 shadow, magic, an area of 10 yd at the caster (Task 4), one blood rune, spell_bonus_data ap_bonus 0.06):
- Bloody Strikes' +30 % (SPELLMOD_DAMAGE on mask 0x40000).
- The diseased target's bonus (SpellDamageBonusDone U l.8636–8641): a target holding a PERIODIC_DAMAGE of family 15 with family flag [2] 0x2 from this caster (either disease) gives DoneTotal + 95 and ApCoeffMod = 1.5835 (it replaces Impurity's, set just above it).
- spell_dk_blood_boil (DK l.1181–1211):
  - Load: a player Death Knight;
  - AfterHit, once per cast, at the first target it hit: CastSpell(caster, 65658, true);
  - 65658 is ENERGIZE of runic power (misc 6) 100: 10 runic power.

EffectEnergize (SE about l.1975–2046):
- a player without that active power gets nothing; a unit whose maximum of it is 0 gets nothing;
- ModifyPower, up to the maximum;
- EnergizeBySpell's threat: half the amount, forwarded without modifiers (U l.8196–8206).

**Death and Decay 49938** (PERSISTENT_AREA_AURA of PERIODIC_DUMMY 62 every 1 000 ms, radius 10, 10 s, one rune of each type and 15 runic power, cast at a ground point: Targets 0x40 TARGET_FLAG_DEST_LOCATION, target 28):
- **CheckRange of a destination** (S l.7433–7439): IsWithinDist3d(the point, the maximum range + the leeway radius).
- **EffectPersistentAA** (SE l.1937–1971), at HANDLE_HIT once per cast (_handle_immediate_phase S l.4388–4400, before the targets):
  - a DynamicObject at the point with CalcRadius (SPELLMOD_RADIUS);
  - the aura on it (TryCreate, CalcMaxDuration with SPELLMOD_DURATION);
  - `_RegisterForTargets` then `_ApplyEffectForTargets` (SA l.122, l.786): the targets now.
- **The aura's update** (DynamicObject::Update l.134–160 → Aura::UpdateOwner SA about l.815–848):
  - the duration;
  - the target map every 500 ms (UPDATE_TARGET_MAP_INTERVAL SA l.45, UpdateTargetMap l.593–700, DynObjAura::FillTargetMap l.3013–3050 with AnyAoETargetUnitInObjectRangeCheck GN l.1102–1150);
  - then each effect's periodic timer (AuraEffect::Update SAE l.926–954): a tick on every application of the effect.
- **The tick** (spell_dk_death_and_decay_aura DK l.370–390, PreventDefaultAction): the caster casts 52212 at the target with base point 0 the aura effect's amount, triggered, with the aura.
- **52212** (SCHOOL_DAMAGE shadow, magic, TARGET_UNIT_TARGET_ANY): spell_bonus_data ap 0.04805, spell_threat pctMod 1.9. spell_dk_death_and_decay's OnHit for 52212 (DK l.339–368):
  - `GetAuraEffectDummy(70650)`: finds nothing, as 70650 is an ADD_PCT_MODIFIER (part 1's header, point 7);
  - AddPct of the Glyph of Death and Decay 58629 effect 0;
  - CalculateAOEDamageReduction for the target, a player caster.
- **The caster's death** removes its dynamic objects (Unit::setDeathState → RemoveAllDynObjects U l.12242, l.6350).

**Files:**
- Create: `src/engine/spells/area.ts`
- Modify: `src/engine/spells/damage.ts` (apCoeffMod), `cast.ts` (targetKind "dest", effectTargets, launch, landAll, effectHit ENERGIZE), `castable.ts` (Intent.dest, the destination's range), `runner.ts` (startCast, the loop's kinds and areas), `state.ts` (areas), `hooks.ts` (PeriodicCall's caster; castHooks.removeAreas), `combat.ts` (kill)
- Modify: `scripts/deathknight.ts`, `scripts/casts.ts`, `specs.ts` (KITS: + 49941, 49938), procs.ts POSITIVITY_CHECKED (+ 49941, 65658, 49938, 52212)
- Test: `tests/engine-dk-areas.test.ts`

- [ ] **Step 1: Read the open readings first**

1. **The dynamic object's distance**: GN AnyAoETargetUnitInObjectRangeCheck (l.1102–1150) and the IsWithinDistInMap it calls (Object.cpp: `IsWithinDist(obj, range, is3D, useBoundingRadius)` adds both objects' GetObjectSize; a DynamicObject's is `DEFAULT_WORLD_OBJECT_SIZE × scale`, O l.2904–2907, since its value count ends before UNIT_FIELD_COMBATREACH). Build the exact sum and name its numbers (DEFAULT_WORLD_OBJECT_SIZE in ObjectDefines.h).
2. **IsWithinDist3d(Position, dist)** for the destination's range: whether the caster's object size is added. Build what it does.
3. **AfterHit's place** (S l.3087): whether it runs for a missed target. Blood Boil's script needs a hit unit; build what the line does and fix Task 3's hitTarget if AfterHit runs for misses too.
4. **EffectEnergize**, its head (SE l.1975–2010): the checks before the by-id cases; port them for runic power.
5. **The numbers** (expected, read 23 Nov 2026): 49941 SCHOOL_DAMAGE BasePoints 179, DieSides 41, targets 18/16, radius 10, rune cost [1, 0, 0, 0]; 65658 ENERGIZE 100 misc 6 on the caster; 49938 effect 27/226 BasePoints 61 DieSides 1, Amplitude 1 000, target 28, radius 10, Duration 10 000, CategoryRecoveryTime 30 000 (Morbidity −10 000), rune cost [1, 1, 1, 150], Targets 0x40; 52212 SCHOOL_DAMAGE on target 25.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-dk-areas.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab, secondDummy } from "./dk-helpers.ts";

const BLOOD_BOIL = 49941, DEATH_AND_DECAY = 49938, DND_DAMAGE = 52212, BLOOD_PLAGUE = 55078;

test("Blood Boil hits every enemy within 10 yd; a diseased one takes + 95 and the AP share × 1.5835 (U l.8636–8641)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.auras.push({ spell: BLOOD_PLAGUE, until: 15_000, source: dk.id, since: 0, amounts: { 0: 100 } });
  const clean = secondDummy(world, { x: -6, y: 0 });
  const bb = spellInfo(BLOOD_BOIL);
  const diseased = damageDone(dk, dummy, bb, 0, 200, "direct"), plain = damageDone(dk, clean, bb, 0, 200, "direct");
  assert.ok(diseased > plain + 95, `${diseased} vs ${plain}`);
});

test("Blood Boil through the runner: one blood rune, 10 runic power from 65658 once, however many targets it hits", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_BOIL]), { enable: true });
  secondDummy(world, { x: -6, y: 0 });
  run(world, 100, systems);
  const hits = eventsOf(world.events, "damage").filter((e) => e.spell === BLOOD_BOIL);
  if (hits.length) assert.equal(dk.power, 100);
  assert.equal(eventsOf(world.events, "power").filter((e) => e.spell === 65658).length, hits.length ? 1 : 0);
  assert.equal(casterState(dk)!.runes!.runes[0]!.readyAt, 10_000);
});

test("Death and Decay: an area at the point, a tick each second for 10 s on every enemy in it, through 52212", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([{ spell: DEATH_AND_DECAY, target: 1, dest: { x: 3, y: 0 } }]), { enable: true });
  const outside = secondDummy(world, { x: 30, y: 0 });
  run(world, 11_000, systems);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE);
  assert.equal(ticks.filter((e) => e.unit === dummy.id).length, 10);
  assert.equal(ticks.filter((e) => e.unit === outside.id).length, 0);
  // The area's aura on the dummy, on at the cast and off at its end (SMSG_AURA_UPDATE of the application).
  const auras = eventsOf(world.events, "aura").filter((e) => e.spell === DEATH_AND_DECAY && e.unit === dummy.id).map((e) => e.on);
  assert.deepEqual(auras, [true, false]);
  assert.deepEqual(casterState(dk)!.areas, []);
});

test("Death and Decay: a unit that walks in is ticked after the next target-map update (every 500 ms)", () => {
  const { world, systems } = dkLab(castSequence([{ spell: DEATH_AND_DECAY, target: 1, dest: { x: 3, y: 0 } }]), { enable: true });
  const late = secondDummy(world, { x: 30, y: 0 });
  run(world, 2_200, systems);
  late.pos = { x: 4, y: 0 };
  run(world, 11_000, systems);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE && e.unit === late.id);
  // In from the map update at 2 500 ms: the ticks at 3 000 … 10 000.
  assert.equal(ticks.length, 8);
});
```

(The DnD intents' `target: 1` names the dummy's id in dkLab (the DK is 0); the cast takes `dest`.)

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-dk-areas.test.ts`
Expected: FAIL: the spells are not exported; targetKind throws for target 28; `dest` is unknown.

- [ ] **Step 4: Blood Boil's bonus in damage.ts**

`apCoeffMod` returns `{ mod: number; flat: number }`:

```ts
function apCoeffMod(caster: Unit, spell: SpellInfo, victim: Unit): { mod: number; flat: number } {
  if (spell.family !== 15) return { mod: 1, flat: 0 };
  if (spell.familyFlags[0] & 0x2000 && auraEffectsOf(caster).some((e) => e.spell === 64962)) throw new Error(`spell ${spell.id}: the Sigil of the Vengeful Heart (U l.8622–8628) is not built`);
  const impurity = caster.sheet?.auraEffects.find((e) => e.aura === AURA.DUMMY && e.i === 0 && recordOf(e.spell)?.family === 15 && recordOf(e.spell)?.icon === 1986);
  let mod = impurity ? f(1 + f(f(impurity.amount) / 100)) : 1, flat = 0;
  // Blood Boil on a target with a disease of this caster (U l.8636–8641: GetAuraEffect(PERIODIC_DAMAGE, family 15, flags [0, 0, 0x2], caster)):
  // DoneTotal + 95 and ApCoeffMod 1.5835, which replaces Impurity's.
  if (spell.familyFlags[0] & 0x00040000 && victim.auras.some((a) => {
    const r = recordOf(a.spell);
    return a.source === caster.id && r?.family === 15 && (r.familyFlags[2] & 0x2) !== 0 && r.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE);
  })) { flat = 95; mod = f(1.5835); }
  return { mod, flat };
}
```

In `damageDone`, the AP share uses `.mod`, and `total = flat + apShare + spellPowerShare(…)`, where `flat` is the `.flat` of the same call. DoneTotal's 95 is added before the AP share in AzerothCore (l.8639, then l.8673–8676), and both are int32 sums: the order of the integer sum does not matter. A class-NONE spell without a row returns before (U l.8682–8684): Blood Boil is magic.

- [ ] **Step 5: The destination in castable.ts and cast.ts**

castable.ts:
- `Intent` gains `/** A ground point for a spell cast at a destination (Targets TARGET_FLAG_DEST_LOCATION 0x40: Death and Decay); without it, the target unit's position. */ dest?: Vec;`
- `CastPlan` gains `dest?: Vec`;
- planCast, after the target checks: for a spell whose `spell.cast.targets & 0x40`, `const dest = intent.dest ?? world.units[intent.target]?.pos`; none is `"target"`; out of range (Step 1's IsWithinDist3d, S l.7433–7439: the distance to the point at most the RANGE-modded maximum + the leeway radius) is `"range"`. A destination spell with a cast time is not built (an error).

cast.ts:
- `targetKind` gains `"dest"`: every effect's target 28 (TARGET_DEST_DYNOBJ_ENEMY) or 87 (TARGET_DEST_DEST): the effects take no unit; effectTargets gives `[]`;
- `explicitTargetMask` leaves 28 and 87 without a unit flag (they add none, SI l.151–166);
- `launch` takes `dest?: Vec` after `ctx`, and for a "dest" spell passes it to `landAll`; its "spell" event carries `at: dest` (stream.ts already has `at?: Vec`) and `target: null`;
- `landAll` gains `dest?: Vec`, and before the targets runs the HIT-mode effects once:

```ts
  // _handle_immediate_phase's HANDLE_HIT effects (S l.4388–4400): a persistent area aura at the destination (SE l.1937–1971).
  for (const e of spell.effects) if (e.effect === EFFECT.PERSISTENT_AREA_AURA) {
    if (!dest) throw new Error(`spell ${spell.id}: a persistent area aura without a destination`);
    createArea(world, caster, state, spell, e, dest, at, ctx);
  }
```

- `EFFECTS_BUILT` gains `EFFECT.PERSISTENT_AREA_AURA`; `effectHit`'s skip list gains it (HANDLE_HIT, not HIT_TARGET);
- `checkCastable` gains, for an effect 27, `checkAreaBuilt(spell, e)` from area.ts.

runner.ts `startCast` passes `plan.dest` to `launch`.

- [ ] **Step 6: area.ts**

```ts
// The persistent area aura (stage S2a2): a DynamicObject's aura at a ground point (Spell::EffectPersistentAA SE l.1937–1971),
// its target map every 500 ms (Aura::UpdateTargetMap SA l.593–700, UPDATE_TARGET_MAP_INTERVAL SA l.45, DynObjAura::FillTargetMap
// SA l.3013–3050), its periodic effect's ticks on every application (AuraEffect::Update SAE l.926–954), its end
// (DynamicObject::Update l.134–160), and its removal at the caster's death (RemoveAllDynObjects U l.6350, l.12242). The area
// lives in its caster's state; each unit in it holds no aura entry, only the area's list (its SMSG_AURA_UPDATE is the aura
// event on and off).

import type { Unit, Vec, World } from "../types.ts";
import { emit, inWorld } from "../world.ts";
import { isAttackable } from "../units.ts";
import { scriptNamesOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, OP, type CastContext } from "./mods.ts";
import { calcValue } from "./damage.ts";
import { auraDurations } from "./auras.ts";
import { auraScripts, inScript } from "./hooks.ts";
import { unitRng } from "../rng.ts";
import type { CasterState } from "./state.ts";

const f = Math.fround;
/** UPDATE_TARGET_MAP_INTERVAL (SA l.45); SPELL_AURA_PERIODIC_DUMMY 226; DEFAULT_WORLD_OBJECT_SIZE (ObjectDefines.h, Step 1). */
const MAP_INTERVAL = 500, PERIODIC_DUMMY = 226, OBJECT_SIZE = f(0.388999998569489);

/** A persistent area aura: its spell, caster, point and radius; its duration; its periodic effect's timer and amount; the units in it; its next target map update. */
export interface AreaAura {
  spell: number; caster: number; pos: Vec; radius: number; since: number; until: number;
  effect: number; every: number; next: number; tick: number; total: number; amount: number;
  targets: number[]; mapAt: number; ctx: CastContext;
}

/** What the runner does not build for a persistent area aura: an aura type other than PERIODIC_DUMMY, or one without a script's OnEffectPeriodic. */
export function checkAreaBuilt(spell: SpellInfo, e: EffectData): void {
  if (e.aura !== PERIODIC_DUMMY) throw new Error(`spell ${spell.id}: a persistent area aura of type ${e.aura} is not built`);
  if (!scriptNamesOf(spell.id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i])) throw new Error(`spell ${spell.id}: a persistent area aura's PERIODIC_DUMMY without a script's OnEffectPeriodic is not built`);
}

/**
 * Spell::EffectPersistentAA: the dynamic object at `dest` with CalcRadius (SPELLMOD_RADIUS), the aura with CalcMaxDuration
 * (SPELLMOD_DURATION, auras.ts auraDurations), its effect's amount (AuraEffect::CalculateAmount: CalcValue with the caster's
 * spell mods, no periodic bonus for a dynamic object's aura, SAE l.556–566), its amplitude with SPELLMOD_ACTIVATION_TIME (SAE
 * l.598–650); the targets now (_RegisterForTargets, _ApplyEffectForTargets), the next map update 500 ms on, the first tick
 * one amplitude on.
 */
export function createArea(world: World, caster: Unit, state: CasterState, spell: SpellInfo, e: EffectData, dest: Vec, at: number, ctx: CastContext): void {
  checkAreaBuilt(spell, e);
  const radius = applyModF(caster, spell, OP.RADIUS, e.radius, ctx);
  const { max } = auraDurations(caster, spell, ctx);
  if (!Number.isFinite(max) || max <= 0) throw new Error(`spell ${spell.id}: a persistent area aura of duration ${max} is not built`);
  const every = Math.trunc(applyModF(caster, spell, OP.ACTIVATION_TIME, e.amplitude > 0 ? e.amplitude : 1000, ctx));
  const amount = calcValue(caster, spell, e.i, unitRng(world, caster), ctx);
  const area: AreaAura = { spell: spell.id, caster: caster.id, pos: { ...dest }, radius, since: at, until: at + max, effect: e.i, every, next: at + every, tick: 0,
    total: Math.trunc(max / every), amount, targets: [], mapAt: at + MAP_INTERVAL, ctx };
  state.areas.push(area);
  updateTargets(world, caster, area, at);
}

/**
 * AnyAoETargetUnitInObjectRangeCheck (GN l.1102–1150) from the dynamic object: a living unit the caster may attack (isAttackable:
 * the raid's view), not the caster, within the radius + the object's size + the unit's (Step 1's reading); sorted by unit id
 * (our own deterministic choice). Totems and creatures avoiding AoE are not built (none here).
 */
function inArea(world: World, caster: Unit, area: AreaAura): Unit[] {
  return inWorld(world).filter((u) => u !== caster && u.alive && isAttackable(world, u) && distanceTo(u, area.pos) <= f(f(area.radius + OBJECT_SIZE) + f(u.combatReach)));
}
const distanceTo = (u: Unit, p: Vec): number => { const dx = f(f(u.pos.x) - f(p.x)), dy = f(f(u.pos.y) - f(p.y)); return f(Math.sqrt(f(f(dx * dx) + f(dy * dy)))); };

/** Aura::UpdateTargetMap: units that left go (their aura off), units that came are applied (on); the next update 500 ms on. */
export function updateTargets(world: World, caster: Unit, area: AreaAura, at: number): void {
  area.mapAt = at + MAP_INTERVAL;
  const now = inArea(world, caster, area).map((u) => u.id);
  for (const id of area.targets) if (!now.includes(id)) emit(world, { e: "aura", unit: id, spell: area.spell, on: false, source: caster.id });
  for (const id of now) if (!area.targets.includes(id)) emit(world, { e: "aura", unit: id, spell: area.spell, on: true, source: caster.id });
  area.targets = now;
}

/** AuraEffect::Update's tick (SAE l.940–951): the tick counted, then PeriodicTick on every living unit in the area: the script's OnEffectPeriodic (checkAreaBuilt). */
export function tickArea(world: World, caster: Unit, area: AreaAura, at: number): void {
  area.tick++;
  area.next += area.every;
  for (const id of [...area.targets]) {
    const unit = world.units[id];
    if (!unit?.alive) continue;
    for (const name of scriptNamesOf(area.spell)) {
      const hook = auraScripts[name]?.effectPeriodic?.[area.effect];
      if (hook) inScript(name, () => hook({ world, caster, holder: unit, held: null, spell: area.spell, i: area.effect, at }));
    }
  }
}

/** The area's end (expiry, or its caster's death): each unit's aura off; the area gone. */
export function removeArea(world: World, caster: Unit, state: CasterState, area: AreaAura): void {
  for (const id of area.targets) emit(world, { e: "aura", unit: id, spell: area.spell, on: false, source: caster.id });
  state.areas.splice(state.areas.indexOf(area), 1);
}
```

state.ts: `CasterState` gains `/** The persistent area auras the caster made (area.ts). */ areas: AreaAura[];` (a type import). runner.ts enableCaster sets `areas: []`.

- [ ] **Step 7: The areas in the runner's loop and at the death**

In `runner.ts`:
- the kinds become `const AREA_MAP = 0, TICK = 1, EXPIRE = 2, CAST_END = 3, MISSILE = 4, QUEUE = 5, SWING = 6, POWER_TICK = 7, DECISION = 8;`, and the head's order sentence gains "an area's target map first (Aura::UpdateOwner updates the map before the effects' ticks, SA about l.832–840)";
- in the per-unit loop, after the missiles:

```ts
        // The persistent area auras (area.ts): the target map, the ticks while the duration lasts (SAE l.935–938), the end.
        state.areas.forEach((area, seq) => {
          offer(area.mapAt, AREA_MAP, unit.id, seq, () => updateTargets(world, unit, area, area.mapAt));
          if (area.next <= area.until && area.tick < area.total) offer(area.next, TICK, unit.id, 10_000 + seq, () => tickArea(world, unit, area, area.next));
          offer(area.until, EXPIRE, unit.id, 10_000 + seq, () => removeArea(world, unit, state, area));
        });
```

(the map update stops mattering once the area is gone: `removeArea` takes it from the list.)

hooks.ts: `castHooks` gains `removeAreas?: (world: World, unit: Unit, at: number) => void`; cast.ts sets it to remove every area of the unit (`for (const area of [...state.areas]) removeArea(…)`); `combat.ts kill` calls `castHooks.removeAreas?.(world, unit, world.time)` after `castHooks.cancel` (Unit::setDeathState → RemoveAllDynObjects, U l.12242).

- [ ] **Step 8: ENERGIZE of runic power in cast.ts effectHit**

Replace the ENERGIZE case's power check:

```ts
      // Spell::EffectEnergize (SE l.1975–2046, Step 1's reading): its power by misc; a player without that active power (a mana
      // unit for runic power, a Death Knight for mana) gets nothing, nor a unit whose maximum of it is 0; ModifyPower up to the
      // maximum; the threat, half the amount, forwarded without modifiers (U l.8196–8206). Mana and runic power are built.
      const runic = casterState(unit)?.powerType === POWER.RUNIC_POWER;
      if (e.misc !== POWER.MANA && e.misc !== POWER.RUNIC_POWER) throw new Error(`spell ${spell.id}: energize of power ${e.misc} is not built`);
      if ((e.misc === POWER.RUNIC_POWER) !== runic) return;
```

and the rest as it was (the mana path is unchanged for the mage).

- [ ] **Step 9: The scripts**

`scripts/casts.ts`:

```ts
  // Blood Boil's runic power 65658 (DK l.1203).
  spell_dk_blood_boil: [65658],
  // Death and Decay's damage 52212, cast by the aura's tick (DK l.379); the SpellScript part on 52212 casts nothing.
  spell_dk_death_and_decay: [52212],
```

`scripts/deathknight.ts`:

```ts
const BLOOD_BOIL_TRIGGERED = 65658, DEATH_AND_DECAY_TRIGGER = 52212, T10_TANK_2P = 70650, GLYPH_OF_DEATH_AND_DECAY = 58629;
/** SpellScript::_executed of spell_dk_blood_boil: one per cast (a Spell object), kept by the cast's context. */
const bloodBoilExecuted = new WeakSet<CastContext>();

// -48721 Blood Boil (DK l.1181–1211): Load (a player Death Knight), AfterHit once per cast.
spellScripts["spell_dk_blood_boil"] = {
  casts: SCRIPT_CASTS.spell_dk_blood_boil,
  afterHit: (world, caster, _target, _spell, ctx, at) => {
    if (caster.kind !== "player" || caster.cls !== "deathknight" || bloodBoilExecuted.has(ctx)) return;
    bloodBoilExecuted.add(ctx);
    castTriggered(world, caster, caster, BLOOD_BOIL_TRIGGERED, at);
  },
};

// -43265 and 52212 Death and Decay (DK l.339–390): a SpellScript for 52212 (OnHit) and an AuraScript for the others (its
// periodic dummy), registered as a pair under one name.
spellScripts["spell_dk_death_and_decay"] = {
  casts: SCRIPT_CASTS.spell_dk_death_and_decay,
  onHit: (_world, caster, target, spell, damage) => {
    if (spell.id !== DEATH_AND_DECAY_TRIGGER) return damage;
    // GetAuraEffectDummy(70650) reads DUMMY effects only, and SIC l.904–908 made 70650 an ADD_PCT_MODIFIER: never found.
    if (auraEffectsOf(caster).some((e) => e.spell === T10_TANK_2P && e.aura === AURA.DUMMY)) throw new Error("70650 as a DUMMY: SIC l.904–908 no longer holds");
    const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_DEATH_AND_DECAY);
    if (glyph) damage += Math.trunc(f(f(damage * glyph.amount) / 100));
    return aoeDamageReduction(target, damage, spell.school);
  },
};
auraScripts["spell_dk_death_and_decay"] = {
  casts: SCRIPT_CASTS.spell_dk_death_and_decay,
  effectPeriodic: {
    0: (c) => {
      if (c.spell === DEATH_AND_DECAY_TRIGGER) return;
      // CastCustomSpell(GetTarget(), 52212, &amount, …, true, 0, aurEff) by the aura's caster (l.376–380); PreventDefaultAction.
      const area = casterState(c.caster)?.areas.find((a) => a.spell === c.spell);
      if (!area) throw new Error(`aura ${c.spell}: its tick without its area`);
      castTriggered(c.world, c.caster, c.holder, DEATH_AND_DECAY_TRIGGER, c.at, { amounts: { 0: area.amount }, triggeredBy: c.spell, byAura: { holder: c.holder, held: null, effect: c.i } });
      return "prevent";
    },
  },
};
```

(imports: `type CastContext`, `auraEffectsOf` from mods.ts, `aoeDamageReduction` from cast.ts, `casterState` from state.ts.) A script name with both a SpellScript and an AuraScript: hooks.ts `requireScript` finds the AuraScript first, which holds `casts`; checkKit's `addScriptCasts` reads that list either way.

`scripts/index.ts` already imports deathknight.ts.

- [ ] **Step 10: The kit and the positivity**

KITS: `[…, 49941, 49938]`; `node tools/character-data.ts` (65658 and 52212 through SCRIPT_CASTS). POSITIVITY_CHECKED gains 49941, 49938, 52212 (negative: their targets are an enemy area, a dynamic object at an enemy point, an enemy; their effects damage) and 65658 (positive: ENERGIZE on the caster), each checked against SI l.3057–3262 with one comment line.

- [ ] **Step 11: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-areas.test.ts tests/engine-spell-runner.test.ts tests/engine-spell-castable.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (no area in a fight; the kinds' renumbering keeps their order; the mage's energize is mana).

- [ ] **Step 12: Stage**

`git add src/engine/spells/area.ts src/engine/spells/damage.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/runner.ts src/engine/spells/state.ts src/engine/spells/hooks.ts src/engine/combat.ts src/engine/spells/scripts/deathknight.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts src/engine/spells/procs.ts tests/engine-dk-areas.test.ts`

---

### Task 9: Rune Strike and Dark Command

**Rune Strike 56815** (WEAPON_DAMAGE 0 and WEAPON_PERCENT_DAMAGE 150 %, + 15 % of the attack power as spell bonus (S2a1), 20 runic power, no GCD, SPELL_ATTR0_ON_NEXT_SWING_NO_DAMAGE, SPELL_ATTR0_NO_ACTIVE_DEFENSE, CasterAuraSpell 56817, spell_threat pctMod 1.75). Its path:
- 56816 (the class passive, Task 1) procs on a taken melee or spell hit with hit mask dodge or parry (spell_proc HitMask 48; its DBC proc flags 0x22028) → PROC_TRIGGER_SPELL 56817.
- 56817 is a DUMMY aura on the DK, 10 s, one charge, proc flags DONE_SPELL_MELEE_DMG_CLASS with its spell_proc row: family 15, mask1 0x20000000 (Rune Strike), phase HIT, the default hit mask (normal, crit, absorb). Rune Strike's hit consumes the charge; a missed Rune Strike does not.
- Rune Strike is refused without 56817 (Task 3).
- It waits in the next-melee slot (S2a1); at the swing CheckCast(false) looks for 56817 again (Task 3: a failure other than power loses the swing).
- The T10 tank relic 71228 (in the premade's gear) procs 71229 on Rune Strike's hit: MOD_RATING 189 of the dodge rating (misc 4) +44, 5 stacks, 15 s. A held rating changes the DK's dodge, which only combat.ts rollMelee reads in a fight, from the sheet: rollMelee gets a guard that throws when its victim holds a runner aura of a dodge, parry or block rating or percent (S2c's exact chances read them). No fight holds one in S2a2.

**Dark Command 56222** (ATTACK_ME and MOD_TAUNT 3 s, magic, rage cost 0 (Task 3), no GCD, category cooldown 8 s, the Glyph of Dark Command's +8 % hit (SPELLMOD_RESIST_MISS_CHANCE)):
- **EffectTaunt** (SE l.3512–3543): nothing for a target without a threat list (a player); nothing when the caster is already its victim; else MatchUnitThreatToHighestThreat (TM l.514–532): `AddThreat(caster, highest − own, ignoreModifiers, ignoreRedirects)`.
- **MOD_TAUNT** (HandleModTaunt SAE l.3604–3615 → TauntUpdate TM l.534–559): the creature's victim is the caster of the last taunt applied by a unit on its threat list, while the aura lasts; the victim is reselected at once.

**Files:**
- Create: `src/engine/spells/threat.ts` (the taunt part; Task 13 adds HandleThreatSpells)
- Modify: `src/engine/spells/cast.ts` (EFFECTS_BUILT, AURAS_BUILT, effectHit ATTACK_ME), `src/engine/combat.ts` (victim, rollMelee's guard)
- Modify: `specs.ts` (KITS: + 56815, 56222), procs.ts POSITIVITY_CHECKED (+ 56815, 56817, 56222, 71229)
- Test: `tests/engine-dk-rune-strike.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-dk-rune-strike.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { victim, rollMelee } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const RUNE_STRIKE = 56815, ENABLER = 56816, PROC = 56817, RELIC = 71228, RELIC_BUFF = 71229, DARK_COMMAND = 56222;

test("Rune Strike is refused without 56817; a dodge of a melee hit puts it on, with one charge, for 10 s", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [ENABLER] });
  assert.equal(canCast(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), "aura");
  // The dummy's swing at the DK, dodged (the taken event the boss's melee raises in S2c).
  procMelee(world, dummy, dk, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, 0);
  const proc = dk.auras.find((a) => a.spell === PROC)!;
  assert.deepEqual([proc.charges, proc.until], [1, 10_000]);
  assert.equal(canCast(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), null);
});

test("Rune Strike at the next main-hand swing: 20 runic power, its damage, 56817 consumed by its hit", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([RUNE_STRIKE]), { seed, enable: true, keep: [ENABLER, RELIC] });
    dk.power = 500;
    procMelee(world, dummy, dk, 0, { outcome: "parry", damage: 0, blocked: 0 }, 1, 0);
    startAttack(dk, dummy.id, 0);
    // The swing at 0 ms comes before the decision at 0 ms (runner.ts: SWING before DECISION), so it is white; Rune Strike
    // waits in the slot for the next one, a swing later.
    run(world, 4000, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === RUNE_STRIKE)) continue;
    const rs = eventsOf(world.events, "damage").find((e) => e.spell === RUNE_STRIKE)!;
    assert.ok(rs);
    assert.ok(![...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].some((e) => e.spell === 6603 && e.t === rs.t), "no white hit at that swing");
    assert.equal(dk.power, 300);
    assert.ok(!dk.auras.some((a) => a.spell === PROC));
    // The relic's dodge rating, held: rollMelee cannot read it (S2c), so it refuses.
    assert.ok(dk.auras.some((a) => a.spell === RELIC_BUFF));
    assert.throws(() => rollMelee(world, dummy, dk), /holds aura 71229/);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("Rune Strike queued, 56817 gone before the swing: no swing at all (U l.2819–2836)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([RUNE_STRIKE]), { enable: true, keep: [ENABLER] });
  dk.power = 500;
  procMelee(world, dummy, dk, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, 0);
  startAttack(dk, dummy.id, 0);
  casterState(dk)!.melee.main = 15_000;
  run(world, 15_100, systems);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.t <= 15_050 && (e.spell === RUNE_STRIKE || e.spell === 6603)));
  assert.ok(!eventsOf(world.events, "miss").some((e) => e.t <= 15_050 && (e.spell === RUNE_STRIKE || e.spell === 6603)));
});

test("Dark Command: the caster's threat matched to the highest, the victim for 3 s (TM l.514–559, SE l.3512–3543)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([DARK_COMMAND]), { seed, enable: true });
    const other = addUnit(world, { kind: "player", name: "Other", cls: "warrior", role: "tank", pos: { x: 3, y: 2 } });
    dummy.threat[other.id] = 5000;
    dummy.threat[dk.id] = 100;
    run(world, 100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DARK_COMMAND)) continue;
    assert.equal(dummy.threat[dk.id], 5000);
    assert.equal(victim(world, dummy), dk.id);
    dummy.threat[other.id] = 5001;
    assert.equal(victim(world, dummy), dk.id, "the taunt holds while its aura lasts");
    run(world, 3200, systems);
    assert.equal(victim(world, dummy), other.id);
    return;
  }
  assert.fail("40 seeds without a hit");
});
```

(The no-swing test's window ends before 15 050 ms so that the swing at 15 000 is the one lost and the next comes a full swing later. If dkLab's dummy is not at id 1 or a warrior without a sheet cannot be added, the test adapts the ids, not the rule.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-dk-rune-strike.test.ts`
Expected: FAIL: Rune Strike and Dark Command are not exported; ATTACK_ME and MOD_TAUNT are not built; victim ignores taunts.

- [ ] **Step 3: The kit, the positivity, the built auras**

1. KITS: `[…, 56815, 56222]`; `node tools/character-data.ts` (56817 and 71229 come through the closure).
2. POSITIVITY_CHECKED gains 56815 and 56222 (negative: their effects target 6) and 56817, 71229 (positive: a DUMMY and MOD_RATING +44 on TARGET_UNIT_CASTER).
3. `cast.ts`: EFFECTS_BUILT gains `EFFECT.ATTACK_ME`; AURAS_BUILT gains `11` MOD_TAUNT (read by combat.ts victim) and `189` MOD_RATING (held: rollMelee's guard; the sheet holds the passive ratings), each named in the doc.

- [ ] **Step 4: The taunt in threat.ts, cast.ts and combat.ts**

Create `src/engine/spells/threat.ts`:

```ts
// Threat the spell runner adds (stage S2a2): the taunt (Spell::EffectTaunt SE l.3512–3543, ThreatManager::
// MatchUnitThreatToHighestThreat TM l.514–532; the taunt's victim is combat.ts victim's, TauntUpdate TM l.534–559). Task 13 adds
// Spell::HandleThreatSpells.

import type { Unit, World } from "../types.ts";
import { addThreat, victim } from "../combat.ts";

/**
 * EffectTaunt at its hit target: nothing for a unit without a threat list (a player, SPELL_FAILED_DONT_REPORT), nothing when
 * the caster is its victim already; else, with a threat list, MatchUnitThreatToHighestThreat: the caster's threat raised to the
 * highest on the list, unmodified (AddThreat with ignoreModifiers and ignoreRedirects). The taunting reference's own ordering
 * (TM l.524–529) is the victim's (combat.ts victim).
 */
export function taunt(world: World, caster: Unit, target: Unit): void {
  if (target.kind === "player") return;
  if (victim(world, target) === caster.id) return;
  const threats = target.threat.map((v, id) => (v !== undefined && world.units[id]?.alive ? v : undefined)).filter((v): v is number => v !== undefined);
  if (!threats.length) return;
  const highest = Math.max(...threats);
  addThreat(target, caster, highest - (target.threat[caster.id] ?? 0), { ignoreModifiers: true });
}
```

`cast.ts effectHit` gains `case EFFECT.ATTACK_ME: taunt(world, caster, unit); return;` (import from threat.ts).

The order matters here. Spell::EffectApplyAura applies each aura effect at its own index (SE l.1374–1383: `_ApplyEffectForTargets(effIndex)`), so Dark Command's EffectTaunt (index 0) reads the victim before its MOD_TAUNT (index 1) applies. The runner applies a spell's whole aura before its effects' hit handlers (cast.ts hitTarget). So in hitTarget, an ATTACK_ME effect whose index is below the spell's first aura effect runs before `applyAura`; every other effect keeps its place. Name it in hitTarget's doc: the aura first, except an earlier ATTACK_ME, which reads the target before it.

`combat.ts victim`: before the threat loop,

```ts
  // A runner taunt (SPELL_AURA_MOD_TAUNT, TauntUpdate TM l.534–559): the caster of the last such aura applied by a living unit
  // on the threat list is the victim while it lasts. The boss modules' taunts (combat.ts taunt, no `since`) keep their own rule.
  for (let i = creature.auras.length - 1; i >= 0; i--) {
    const a = creature.auras[i]!;
    if (a.since === undefined || !recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === MOD_TAUNT)) continue;
    if (creature.threat[a.source] !== undefined && world.units[a.source]?.alive) return a.source;
  }
```

with `const MOD_TAUNT = 11;` (SAD l.74).

`combat.ts rollMelee`, first line:

```ts
  // The victim's dodge, parry and block come from its sheet (the [I] chances); a runner aura that changes them in the fight
  // (a rating 189 or a percent 47, 49, 51) is S2c's exact chances' to read: an error, never a silent miss.
  const avoidance = victim.auras.find((a) => a.since !== undefined && recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && [189, 47, 49, 51].includes(e.aura)));
  if (avoidance) throw new Error(`${victim.name} holds aura ${avoidance.spell}, which changes its avoidance: rollMelee's [I] chances do not read it (S2c)`);
```

- [ ] **Step 5: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-rune-strike.test.ts tests/engine-swing-timer.test.ts tests/engine-combat.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (no runner taunt and no runner avoidance aura in a fight).

- [ ] **Step 6: Stage**

`git add src/engine/spells/threat.ts src/engine/spells/cast.ts src/engine/combat.ts src/engine/character/specs.ts src/engine/spells/procs.ts tests/engine-dk-rune-strike.test.ts`

---

### Task 10: Absorbs, with Spell Deflection and Will of the Necropolis

S2a1 throws on any absorb (melee.ts checkNoAbsorb). CalcAbsorbResist's absorb part (U l.2414–2490), after its resist:
- the attacker's MOD_TARGET_ABSORB_SCHOOL 194 and MOD_TARGET_ABILITY_ABSORB_SCHOOL 195 (`auraAbsorbMod`, l.2414–2428): none held here (an error if held);
- the victim's SCHOOL_ABSORB 69 effects, sorted by AbsorbAuraOrderPred (SpellAuraEffects.h l.351–404: wards, Sacred Shield, Fel Blossom, Divine Aegis, Ice Barrier, Sacrifice first; none of them is built, an error if held; the others keep the holder's order, our own choice, since std::sort is not stable), for each while damage is left:
  - the school (misc) must match;
  - the amount (an infinite one, below 0, is 0 for the scripts);
  - OnEffectAbsorb (it may set the absorb, or prevent the default);
  - clamped to the damage; AddPct(−auraAbsorbMod);
  - absorbed; AfterEffectAbsorb;
  - an aura counting its amount (≥ 0) loses it and goes at 0 (AURA_REMOVE_BY_ENEMY_SPELL).
- MANA_SHIELD 97 and the split auras (153, 81) are not built (errors).

The callers, each after its resist: Spell::DoAllEffectOnTarget through CalculateSpellDamageTaken (U l.1651), the melee swing (U l.1983), the DoT tick (SAE l.6425). Their DamageInfo type tells Spell Deflection SPELL_DIRECT_DAMAGE from DOT and DIRECT_DAMAGE (the white swing). The hit mask gains ABSORB for absorbed damage (U l.195–255).

**Spell Deflection 49497** (spell_dk_spell_deflection DK l.2308–2344):
- Load: absorbPct = effect 0's CalcValue with the caster (45);
- DoEffectCalcAmount: −1 (unlimited);
- OnEffectAbsorb: a SPELL_DIRECT_DAMAGE hit absorbs CalculatePct(damage, absorbPct) with the chance of GetUnitParryChance (a player's GetRealParry with a weapon, U l.3564–3579), 0 while casting or controlled; misc 126 (every school but physical).

**Will of the Necropolis 52286** (spell_dk_will_of_the_necropolis DK l.2361–2416):
- Load: absorbPct = 15;
- DoEffectCalcAmount: −1;
- OnEffectAbsorb: the talent of the same rank (`GetSpellWithRank(49189, rank)`: 50150 for rank 3) holds the threshold in its effect 0 (35);
- damage that leaves `int32(health − damage)` below `int32(CountPctFromMaxHealth(35))` absorbs CalculatePct(damage, 15).

In S2a2 nothing damages the DK through the runner (cast.ts and melee.ts refuse a player victim): the tests call the absorb path directly. S2c's boss melee and spells reach it.

**Files:**
- Create: `src/engine/spells/absorb.ts`
- Modify: `src/engine/spells/hooks.ts` (absorb hooks), `cast.ts` (hitTarget, damageTick), `melee.ts` (swing, meleeSpellDamageTaken: checkNoAbsorb goes), `procs.ts` (ABSORB), `stream.ts` and `combat.ts` (DamageExtra `absorbed`)
- Modify: `scripts/deathknight.ts`, `scripts/casts.ts`
- Test: `tests/engine-dk-absorb.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-dk-absorb.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { dkLab } from "./dk-helpers.ts";

const SPELL_DEFLECTION = 49497, WILL_OF_THE_NECROPOLIS = 52286;
const FIREBALL = 42833;

test("Will of the Necropolis: damage that leaves the DK below 35 % has 15 % absorbed; above, nothing (DK l.2397–2406)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [WILL_OF_THE_NECROPOLIS] });
  const threshold = Math.trunc(Math.fround(Math.fround(dk.maxHp * 35) / 100));
  dk.hp = threshold + 5000;
  assert.deepEqual(absorbDamage(world, dummy, dk, 4000, 1, null, "melee", 0), { damage: 4000, absorbed: 0 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 6000, 1, null, "melee", 0), { damage: 6000 - 900, absorbed: 900 });
});

test("Spell Deflection: a direct spell hit has 45 % absorbed at the parry chance; a DoT tick and a physical hit never (DK l.2327–2336)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true, keep: [SPELL_DEFLECTION] });
  dk.sheet = { ...dk.sheet!, realParry: 100 };
  const fire = spellInfo(FIREBALL);
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "direct", 0), { damage: 550, absorbed: 450 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "dot", 0), { damage: 1000, absorbed: 0 });
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 1, null, "melee", 0), { damage: 1000, absorbed: 0 });
  dk.sheet = { ...dk.sheet!, realParry: 0 };
  assert.deepEqual(absorbDamage(world, dummy, dk, 1000, 4, fire, "direct", 0), { damage: 1000, absorbed: 0 });
});

test("a held SCHOOL_ABSORB with an amount: it absorbs up to it and goes at 0 (AURA_REMOVE_BY_ENEMY_SPELL)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  // 52286's record held with an amount of 300 (pushed, so no DoEffectCalcAmount made it −1): its script's OnEffectAbsorb keeps
  // the default above 35 % health, and the default absorbs min(300, damage), then the aura goes at 0.
  dk.hp = dk.maxHp;
  const r = absorbDamage(world, dummy, dk, 1000, 1, null, "melee", 0);
  assert.deepEqual(r, { damage: 700, absorbed: 300 });
  assert.ok(!dk.auras.some((a) => a.spell === WILL_OF_THE_NECROPOLIS));
});
```

(The last test leans on the script's own Absorb setting the amount only below 35 %: OnEffectAbsorb receives the default amount (300) and leaves it; check that the hook's signature passes it through. If the implementer finds the script's absorb replaces the amount in every case (DK l.2397–2406 sets `absorbAmount` only in the branch), the expectation stays.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-dk-absorb.test.ts`
Expected: FAIL: absorb.ts does not exist.

- [ ] **Step 3: The hooks**

hooks.ts:

```ts
/** What an absorb hook sees (AuraScript's OnEffectAbsorb / AfterEffectAbsorb with DamageInfo): the holder, its aura (null for a sheet's passive), the effect, the damage left, its school, spell, type and attacker. */
export interface AbsorbCall { world: World; holder: Unit; held: Aura | null; spell: number; i: number; damage: number; school: number; source: SpellInfo | null; kind: "direct" | "dot" | "melee"; attacker: Unit | null; at: number }
```

AuraScript gains:

```ts
  /** OnEffectAbsorb by effect index (Aura::CallScriptEffectAbsorbHandlers, U l.2452): from the default absorb, the absorb; "prevent" skips this aura. */
  absorb?: Record<number, (c: AbsorbCall, absorb: number) => number | "prevent">;
  /** AfterEffectAbsorb by effect index (U l.2467). */
  afterAbsorb?: Record<number, (c: AbsorbCall, absorbed: number) => void>;
```

- [ ] **Step 4: absorb.ts**

```ts
// Absorbs (stage S2a2): the absorb part of Unit::CalcAbsorbResist (U l.2414–2490), after the caller's resist, for a direct spell
// hit (CalculateSpellDamageTaken U l.1651), a melee swing (U l.1983) and a DoT tick (SAE l.6425). SPELL_AURA_SCHOOL_ABSORB with its
// scripts' DoEffectCalcAmount, OnEffectAbsorb and AfterEffectAbsorb; the rest are errors where met.

import type { Aura, Unit, World } from "../types.ts";
import { removeAuraEntry } from "../combat.ts";
import { recordOf, scriptNamesOf, type SpellInfo } from "./data.ts";
import { auraEffectsOf, heldAmount } from "./mods.ts";
import { auraScripts, inScript, type AbsorbCall } from "./hooks.ts";

/** SPELL_AURA_SCHOOL_ABSORB 69, MANA_SHIELD 97, MOD_TARGET_ABSORB_SCHOOL 194, MOD_TARGET_ABILITY_ABSORB_SCHOOL 195, SPLIT_DAMAGE_PCT 81, SPLIT_DAMAGE_FLAT 153 (SAD). */
const SCHOOL_ABSORB = 69, MANA_SHIELD = 97, TARGET_ABSORB = 194, TARGET_ABILITY_ABSORB = 195, SPLIT_PCT = 81, SPLIT_FLAT = 153;

/** AbsorbAuraOrderPred's special auras (SpellAuraEffects.h l.351–404): not built. */
function checkOrder(spell: number): void {
  const r = recordOf(spell)!;
  const category = r.cast?.category ?? -1;
  if (((r.family === 3 || r.family === 5) && category === 56) || spell === 58597 || spell === 28527 || spell === 47753 || category === 471 || (r.family === 5 && r.icon === 693))
    throw new Error(`aura ${spell}: its place in AbsorbAuraOrderPred (SpellAuraEffects.h l.351–404) is not built`);
}

/** One SCHOOL_ABSORB effect on the victim: its holder's aura (null for a sheet's passive), the spell, the effect index, its amount. */
interface Absorber { held: Aura | null; spell: number; i: number; amount: number }

/**
 * The victim's SCHOOL_ABSORB effects in order: the sheet's passive ones (amount: the scripts' DoEffectCalcAmount on the sheet's,
 * AuraEffect::CalculateAmount SAE l.578), then the held ones (their amounts, applyAura's). A passive one that counts its amount
 * (≥ 0 after its scripts) would need its own remaining amount: not built.
 */
function absorbersOf(world: World, victim: Unit): Absorber[] {
  const out: Absorber[] = [];
  for (const e of victim.sheet?.auraEffects ?? []) {
    if (e.aura !== SCHOOL_ABSORB) continue;
    let amount = e.amount;
    for (const name of scriptNamesOf(e.spell)) {
      const calc = auraScripts[name]?.calcAmount?.[e.i];
      if (calc) amount = inScript(name, () => calc({ world, caster: victim, holder: victim, spell: e.spell, i: e.i, amount }));
    }
    if (amount >= 0) throw new Error(`aura ${e.spell}: a passive absorb that counts its amount is not built`);
    out.push({ held: null, spell: e.spell, i: e.i, amount });
  }
  for (const a of victim.auras) for (const e of recordOf(a.spell)?.effects ?? []) if (e.aura === SCHOOL_ABSORB) out.push({ held: a, spell: a.spell, i: e.i, amount: heldAmount(a, e) });
  for (const x of out) checkOrder(x.spell);
  return out;
}

/**
 * CalcAbsorbResist's absorb part (U l.2414–2490) for `damage` of `school` on `victim` at `at`: returns the damage left and the
 * absorbed. `kind`: SPELL_DIRECT_DAMAGE ("direct"), DOT ("dot") or the white swing's DIRECT_DAMAGE ("melee").
 */
export function absorbDamage(world: World, attacker: Unit | null, victim: Unit, damage: number, school: number, source: SpellInfo | null, kind: "direct" | "dot" | "melee", at: number): { damage: number; absorbed: number } {
  if (!victim.alive || damage <= 0) return { damage, absorbed: 0 };
  const victimAuras = auraEffectsOf(victim);
  if (victimAuras.some((e) => e.aura === MANA_SHIELD || e.aura === SPLIT_PCT || e.aura === SPLIT_FLAT)) throw new Error(`${victim.name}: mana shields and split damage (U l.2492–2600) are not built`);
  if (attacker && auraEffectsOf(attacker).some((e) => e.aura === TARGET_ABSORB || e.aura === TARGET_ABILITY_ABSORB)) throw new Error(`${attacker.name}: ignoring absorbs (U l.2414–2428) is not built`);
  if (!victimAuras.some((e) => e.aura === SCHOOL_ABSORB)) return { damage, absorbed: 0 };
  let left = damage, absorbed = 0;
  for (const x of absorbersOf(world, victim)) {
    if (left <= 0) break;
    if (x.held && !victim.auras.includes(x.held)) continue;
    const misc = recordOf(x.spell)!.effects.find((e) => e.i === x.i)!.misc;
    if (!(misc & school)) continue;
    let current = x.amount < 0 ? 0 : x.amount;
    const call: AbsorbCall = { world, holder: victim, held: x.held, spell: x.spell, i: x.i, damage: left, school, source, kind, attacker, at };
    let prevented = false;
    for (const name of scriptNamesOf(x.spell)) {
      const hook = auraScripts[name]?.absorb?.[x.i];
      if (!hook) continue;
      const r = inScript(name, () => hook(call, current));
      if (r === "prevent") prevented = true; else current = r;
    }
    if (prevented) continue;
    current = Math.min(Math.max(current, 0), left);
    left -= current;
    absorbed += current;
    for (const name of scriptNamesOf(x.spell)) {
      const hook = auraScripts[name]?.afterAbsorb?.[x.i];
      if (hook) inScript(name, () => hook({ ...call, damage: left }, current));
    }
    if (x.held && x.amount >= 0) {
      x.held.amounts = { ...(x.held.amounts ?? {}), [x.i]: x.amount - current };
      if (x.amount - current <= 0) removeAuraEntry(world, victim, x.held, "enemySpell", at);
    }
  }
  return { damage: left, absorbed };
}
```

(A held absorb's script amount: applyAura's DoEffectCalcAmount (Task 3) already ran.)

- [ ] **Step 5: The callers**

- `cast.ts hitTarget`: in the magic branch after `rollResist`, `const ab = absorbDamage(world, caster, target, damage - resisted, spell.school, spell, "direct", at); dealt = ab.damage;` and the event gains `absorbed`; the melee branch the same after its resist. `procHit` gets `absorbed: ab.absorbed`.
- `cast.ts damageTick`: after its resist, `absorbDamage(…, "dot", at)`; `procPeriodic` gets the absorbed.
- `melee.ts calculateSwing`: remove `checkNoAbsorb(victim)`; `swing` applies `absorbDamage(world, attacker, victim, r.damage, school, null, "melee", at)` before `applyDamage` (U l.1983, after the outcome), and passes `absorbed` to the event and to procMelee.
- `melee.ts meleeSpellDamageTaken`: remove `checkNoAbsorb`; cast.ts applies the absorb after it (above). Remove `checkNoAbsorb` itself.
- `procs.ts`: procHit, procPeriodic and procMelee take `absorbed?: number`; the hit mask gains `HIT.ABSORB` when it is above 0 (U l.195–255: `if (GetAbsorb()) hitMask |= PROC_HIT_ABSORB`).
- `combat.ts DamageExtra` and `stream.ts`'s damage event gain `absorbed?: number`.

For every creature victim (the dummy, the bosses) nothing changes: none holds a SCHOOL_ABSORB, and absorbDamage returns at once.

- [ ] **Step 6: The scripts**

`scripts/casts.ts`: `spell_dk_spell_deflection: []`, `spell_dk_will_of_the_necropolis: []` (both only absorb).

`scripts/deathknight.ts`:

```ts
const WOTN_TALENT_R1 = 49189;

// -49145 Spell Deflection (DK l.2308–2344).
auraScripts["spell_dk_spell_deflection"] = {
  casts: SCRIPT_CASTS.spell_dk_spell_deflection,
  // DoEffectCalcAmount (l.2320–2324): unlimited.
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      // Load (l.2314–2318): absorbPct = Effects[0].CalcValue(GetCaster()) (the holder is its caster: a passive talent).
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, unitRng(c.world, c.holder));
      // GetUnitParryChance of a player with a weapon: GetRealParry (U l.3564–3579); 0 while casting or controlled (l.2329–2330).
      const chance = isCasting(c.holder) ? 0 : (c.holder.sheet?.mainHand || c.holder.sheet?.offHand ? c.holder.sheet!.realParry : 0);
      if (c.kind === "direct" && rollChance(unitRng(c.world, c.holder), chance)) return Math.trunc(f(f(c.damage * absorbPct) / 100));
      return absorb;
    },
  },
};

// -52284 Will of the Necropolis (DK l.2361–2416).
auraScripts["spell_dk_will_of_the_necropolis"] = {
  casts: SCRIPT_CASTS.spell_dk_will_of_the_necropolis,
  calcAmount: { 0: () => -1 },
  absorb: {
    0: (c, absorb) => {
      const rng = unitRng(c.world, c.holder);
      const absorbPct = calcValue(c.holder, { ...recordOf(c.spell)!, id: c.spell }, 0, rng);
      // The talent of the same rank (GetSpellWithRank(49189, GetRank()), l.2397–2399) holds the threshold in its effect 0.
      const talent = chainOf(WOTN_TALENT_R1)[rankOf(c.spell) - 1];
      if (talent === undefined) throw new Error(`aura ${c.spell}: its talent rank ${rankOf(c.spell)} is not exported`);
      const remaining = Math.trunc(c.holder.hp - c.damage);
      const minHp = Math.trunc(pctOfMaxHealth(c.holder, calcValue(c.holder, { ...recordOf(talent)!, id: talent }, 0, rng)));
      return remaining < minHp ? Math.trunc(f(f(c.damage * absorbPct) / 100)) : absorb;
    },
  },
};
```

(imports: `chainOf`, `rankOf` from data.ts, `isCasting` from melee.ts, `rollChance` from rolls.ts.) The talent's chain needs 49189's rank chain exported: `rankChains` holds chains by first rank for exported spells (data.ts chainOf); 50150 and 52286 are exported, so both chains are (tools/character-data.ts l.532–539). If 49189's chain is missing, export it (the tool's rank loop over exported spells covers 50150, whose chain starts at 49189).

Spell Deflection's roll is roll_chance_f (rolls.ts rollChance); its order against Will of the Necropolis is the sheet's (Spell Deflection is a talent, 52286 a learned spell added after the talents): our own choice, named in the open points.

- [ ] **Step 7: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-absorb.test.ts tests/engine-melee-swing.test.ts tests/engine-spell-runner.test.ts tests/engine-spell-parity.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (no victim in a fight holds a runner or passive SCHOOL_ABSORB that the runner's damage reaches: the boss modules' damage goes through combat.ts dealDamage, not absorbDamage).

- [ ] **Step 8: Stage**

`git add src/engine/spells/absorb.ts src/engine/spells/hooks.ts src/engine/spells/cast.ts src/engine/spells/melee.ts src/engine/spells/procs.ts src/engine/stream.ts src/engine/combat.ts src/engine/spells/scripts/deathknight.ts src/engine/spells/scripts/casts.ts tests/engine-dk-absorb.test.ts`

---

### Task 11: Vampiric Blood, Icebound Fortitude, Frost Presence and Blade Barrier

- **Vampiric Blood 55233** (one blood rune, 10 runic power, 60 s, 10 s; no GCD):
  - effect 0 MOD_HEALING_PCT +35 (read by heal.ts healingTaken, Task 5);
  - effect 1 MOD_INCREASE_HEALTH, whose amount spell_dk_vampiric_blood sets to CountPctFromMaxHealth(15) (DK l.2345–2359, DoEffectCalcAmount).
  - HandleAuraModIncreaseHealth (SAE l.4484–4509): at the apply, the maximum health + the amount (UNIT_MOD_HEALTH TOTAL_VALUE: the premade has no MOD_INCREASE_HEALTH_PERCENT 133, so TOTAL_PCT is 1) and, alive, the health + the amount; at the removal, alive, the health − the amount when it is above it, else 1, then the maximum − the amount.
- **Icebound Fortitude 48792** (20 runic power, 120 s, 12 s, no GCD):
  - effect 0 MECHANIC_IMMUNITY (stun, misc 12): held; no runner effect stuns, and the modules' stuns do not read it (an open point);
  - effect 1 DUMMY;
  - effect 2 MOD_DAMAGE_PERCENT_TAKEN −30, which spell_dk_icebound_fortitude makes `−30 − int32((defense − 400) × 0.15)` for a defense above 400 (`uint32(GetSkillValue(SKILL_DEFENSE) + GetRatingBonusValue(CR_DEFENSE_SKILL))`, the sheet's `defense`), capped by the Glyph of Icebound Fortitude 58625 (not in the premade: an error if held) (DK l.1749–1784).
- **Frost Presence 48263** (one frost rune, category 47 with 1 000 ms): the sheet holds it as its self buff (SPECS.self) with 61261. A cast refreshes that aura: no new entry and no REAL hook (part 1's header, point 8). spell_dk_presence (DK l.1974–2053) is built for checkKit and for a held presence (S4's switches):
  - AfterEffectApply on effect 0: Frost Presence casts 61261; the other presences and the Improved talents are not in S2 (an error);
  - AfterEffectRemove on effect 0: 63611, 63622, 61261 and 49772 go.
- **Blade Barrier 55226** (rank 5, PROC_TRIGGER_SPELL 64859, spell_proc phase CAST, the DBC's done-spell flags), spell_dk_blade_barrier's CheckProc (DK l.2631–2650): the event has a spell, its actor is a player Death Knight, and both base blood slots are on cooldown (IsBaseRuneSlotsOnCooldown P l.13853–13860: no slot of base blood with cooldown 0). 64859 is MOD_DAMAGE_PERCENT_TAKEN −5 for 10 s.

**Files:**
- Modify: `src/engine/spells/auras.ts` (MOD_INCREASE_HEALTH at apply), `src/engine/combat.ts` (removeAuraEntry), `src/engine/spells/cast.ts` (AURAS_BUILT; hitTarget's refresh of the sheet's self buff)
- Modify: `scripts/deathknight.ts`, `scripts/casts.ts`, `specs.ts` (KITS: + 55233, 48792, 48263), procs.ts POSITIVITY_CHECKED (+ 55233, 48792, 48263, 61261, 64859)
- Test: `tests/engine-dk-defensives.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-dk-defensives.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const VAMPIRIC_BLOOD = 55233, ICEBOUND = 48792, FROST_PRESENCE = 48263, BLADE_BARRIER = 55226, BARRIER_BUFF = 64859, BLOOD_STRIKE = 49930, HEART_STRIKE = 55262;

test("Vampiric Blood: + 15 % of the maximum health to both the maximum and the health; at its end the health − that, at least 1", () => {
  const { world, dk, systems } = dkLab(castSequence([VAMPIRIC_BLOOD]), { enable: true });
  const max = dk.maxHp, extra = Math.trunc(Math.fround(Math.fround(max * 15) / 100));
  dk.hp = 1000;
  run(world, 100, systems);
  assert.deepEqual([dk.maxHp, dk.hp], [max + extra, 1000 + extra]);
  removeAuraEntry(world, dk, dk.auras.find((a) => a.spell === VAMPIRIC_BLOOD)!, "cancel", 200);
  assert.deepEqual([dk.maxHp, dk.hp], [max, 1000]);
});

test("Icebound Fortitude: −30 % − 0.15 a defense point above 400 (DK l.1760–1765)", () => {
  const { world, dk, systems } = dkLab(castSequence([ICEBOUND]), { enable: true });
  dk.power = 1000;
  run(world, 100, systems);
  const ibf = dk.auras.find((a) => a.spell === ICEBOUND)!;
  const def = Math.trunc(dk.sheet!.defense);
  assert.equal(ibf.amounts![2], -30 - (def > 400 ? Math.trunc((def - 400) * 0.15) : 0));
  assert.equal(dk.power, 800);
});

test("Frost Presence cast while held: the sheet's aura refreshed, no second entry, its frost rune and category cooldown", () => {
  const { world, dk, systems } = dkLab(castSequence([FROST_PRESENCE]), { enable: true });
  run(world, 100, systems);
  assert.ok(!dk.auras.some((a) => a.spell === FROST_PRESENCE));
  assert.equal(casterState(dk)!.runes!.runes[4]!.readyAt, 10_000);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === FROST_PRESENCE).length, 1);
});

test("Blade Barrier: a spell cast with both base blood runes on cooldown puts 64859 on; with one ready, not (DK l.2637–2645)", () => {
  const { world, systems } = dkLab(castSequence([BLOOD_STRIKE, HEART_STRIKE]), { enable: true, keep: [BLADE_BARRIER] });
  // Blood Strike at 0 ms, Heart Strike after its GCD at 1 500 ms.
  run(world, 2000, systems);
  // Blood Strike's CAST phase: one blood slot still ready; Heart Strike's: both on cooldown (a hit or a miss puts them there).
  const ons = eventsOf(world.events, "aura").filter((e) => e.spell === BARRIER_BUFF && e.on);
  assert.equal(ons.length, 1);
  assert.ok(ons[0]!.t >= 1500);
});
```

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-dk-defensives.test.ts`
Expected: FAIL: the spells are not exported; auras 34, 118, 77 and 87 are not built; spell_dk_blade_barrier is not built.

- [ ] **Step 3: The kit, the positivity, the built auras**

1. KITS: `[…, 55233, 48792, 48263]`; scripts/casts.ts: `spell_dk_vampiric_blood: []`, `spell_dk_icebound_fortitude: []`, `spell_dk_presence: [61261]` (the other presences' casts are not in S2: an undeclared cast is an error at it), `spell_dk_blade_barrier: []`; `node tools/character-data.ts`.
2. POSITIVITY_CHECKED gains 55233, 48792, 48263, 61261, 64859 (positive: their effects target TARGET_UNIT_CASTER; checked against SI l.3057–3262: MOD_DAMAGE_PERCENT_TAKEN below 0, MOD_HEALING_PCT, MOD_INCREASE_HEALTH, MECHANIC_IMMUNITY, MOD_THREAT and the stat auras are positive there).
3. AURAS_BUILT gains:
   - 34 MOD_INCREASE_HEALTH (applyAura and removeAuraEntry);
   - 118 MOD_HEALING_PCT (heal.ts);
   - 87 MOD_DAMAGE_PERCENT_TAKEN (damage.ts damageTaken, melee.ts meleeDamageTaken);
   - 77 MECHANIC_IMMUNITY (held: nothing in the runner stuns; open point);
   - 10 MOD_THREAT and 142 MOD_BASE_RESISTANCE_PCT, for Frost Presence's record (its cast refreshes, so they never apply; the sheet holds them).

- [ ] **Step 4: MOD_INCREASE_HEALTH**

`auras.ts applyAura`, after the AfterEffectApply hooks of a new aura (index < 0):

```ts
    // HandleAuraModIncreaseHealth's apply (SAE l.4484–4497): the maximum + the amount (UNIT_MOD_HEALTH TOTAL_VALUE; a sheet with
    // MOD_INCREASE_HEALTH_PERCENT would scale it: not built), the health + the amount when alive.
    for (const e of spell.effects) if (AURA_EFFECTS.has(e.effect) && e.aura === MOD_INCREASE_HEALTH) {
      if (target.sheet?.auraEffects.some((x) => x.aura === 133)) throw new Error(`${target.name}: MOD_INCREASE_HEALTH with a MOD_INCREASE_HEALTH_PERCENT sheet is not built`);
      const amount = held.amounts![e.i]!;
      target.maxHp += amount;
      if (target.alive) target.hp += amount;
    }
```

with `const MOD_INCREASE_HEALTH = 34;` (SAD l.97). A refresh changes the amount in AzerothCore through AURA_EFFECT_HANDLE_CHANGE_AMOUNT (the handler runs for the old and new amount): a refresh of a held MOD_INCREASE_HEALTH aura is not built (an error in the refresh branch).

`combat.ts removeAuraEntry`, after the splice and the modelled `aura.health` line, for an entry with `since`:

```ts
  // HandleAuraModIncreaseHealth's removal (SAE l.4498–4508) of a runner aura: alive, the health − the amount when above it, else 1;
  // then the maximum − the amount.
  if (aura.since !== undefined) for (const e of recordOf(aura.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === 34) {
    const amount = aura.amounts?.[e.i] ?? 0;
    if (unit.alive) unit.hp = unit.hp > amount ? unit.hp - amount : 1;
    unit.maxHp -= amount;
  }
```

- [ ] **Step 5: The refresh of the sheet's self buff**

`cast.ts hitTarget`, the aura line:

```ts
  // An aura the caster's sheet holds as its self buff (SPECS.self: the presence it keeps) is the same aura: a cast refreshes it
  // (Unit::_TryStackingOrRefreshingExistingAura U l.4418–4472), and an endless one has nothing to refresh; its REAL hooks do not
  // run again. No second entry.
  const holder = auraHolder(caster, target, spell);
  const sheetSelf = holder === auraCaster && (holder.sheet?.auras ?? []).includes(spell.id) && spell.cast.duration === -1;
  if (spell.effects.some((e) => e.effect === EFFECT.APPLY_AURA) && !sheetSelf) applyAura(world, auraCaster, holder, spell, at, rng, { ctx, ...(amounts ? { amounts } : {}) });
```

- [ ] **Step 6: The scripts**

`scripts/deathknight.ts`:

```ts
const FROST_PRESENCE = 48263, FROST_PRESENCE_TRIGGERED = 61261, GLYPH_OF_ICEBOUND_FORTITUDE = 58625;
/** The presences' triggered auras that spell_dk_presence removes (DK l.2036–2043). */
const PRESENCE_TRIGGERED = [63611, 63622, 61261, 49772];

// 55233 Vampiric Blood (DK l.2345–2359): DoEffectCalcAmount on effect 1: CountPctFromMaxHealth(amount).
auraScripts["spell_dk_vampiric_blood"] = { casts: SCRIPT_CASTS.spell_dk_vampiric_blood, calcAmount: { 1: (c) => pctOfMaxHealth(c.holder, c.amount) } };

// 48792 Icebound Fortitude (DK l.1749–1784): DoEffectCalcAmount on effect 2 (Load: a player caster).
auraScripts["spell_dk_icebound_fortitude"] = {
  casts: SCRIPT_CASTS.spell_dk_icebound_fortitude,
  calcAmount: {
    2: (c) => {
      if (c.caster.kind !== "player" || !c.caster.sheet) return c.amount;
      let value = c.amount;
      // uint32(GetSkillValue(SKILL_DEFENSE) + GetRatingBonusValue(CR_DEFENSE_SKILL)): the sheet's defense (l.1764).
      const defense = Math.trunc(c.caster.sheet.defense);
      if (defense > 400) value -= Math.trunc((defense - 400) * 0.15);
      if (auraEffectsOf(c.caster).some((e) => e.spell === GLYPH_OF_ICEBOUND_FORTITUDE)) throw new Error("the Glyph of Icebound Fortitude (DK l.1769–1775) is not in the premade: not built");
      return value;
    },
  },
};

// 48263, 48265, 48266 the presences (DK l.1974–2053).
auraScripts["spell_dk_presence"] = {
  casts: SCRIPT_CASTS.spell_dk_presence,
  afterApply: {
    0: (world, holder, aura, at) => {
      // HandleImprovedFrostPresence (l.2008–2017): Frost Presence casts 61261. Blood and Unholy Presence and the Improved
      // presence talents (l.1996–2006, l.2019–2034) are not in S2.
      if (aura.spell !== FROST_PRESENCE) throw new Error(`aura ${aura.spell}: spell_dk_presence for another presence is not in S2`);
      castTriggered(world, holder, holder, FROST_PRESENCE_TRIGGERED, at);
    },
  },
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      for (const spell of PRESENCE_TRIGGERED) for (const held of holder.auras.filter((a) => a.spell === spell)) removeAuraEntry(world, holder, held, "default", at);
    },
  },
};

// -49182 Blade Barrier (DK l.2631–2650): CheckProc.
auraScripts["spell_dk_blade_barrier"] = {
  casts: SCRIPT_CASTS.spell_dk_blade_barrier,
  checkProc: (c) => {
    const state = casterState(c.ev.actor);
    if (!c.ev.spell || c.ev.actor.kind !== "player" || c.ev.actor.cls !== "deathknight" || !state?.runes) return false;
    // IsBaseRuneSlotsOnCooldown(RUNE_BLOOD) (P l.13853–13860): no slot of base blood with cooldown 0.
    return state.runes.runes.every((r) => r.base !== RUNE.BLOOD || r.readyAt > c.ev.at);
  },
};
```

(imports: `removeAuraEntry` from combat.ts, `RUNE` from runes.ts.) The Blade Barrier proc fires at the CAST phase (spell_proc phase 1), after TakeRunePower (S l.4072 before l.4106–4145).

- [ ] **Step 7: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-defensives.test.ts tests/engine-damage-path.test.ts tests/engine-runes.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (the boss modules' modelled Vampiric Blood keeps `aura.health`; only runner auras take the new branch).

- [ ] **Step 8: Stage**

`git add src/engine/spells/auras.ts src/engine/combat.ts src/engine/spells/cast.ts src/engine/spells/scripts/deathknight.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts src/engine/spells/procs.ts tests/engine-dk-defensives.test.ts`

---

### Task 12: Death runes: Death Rune Mastery through S2a1's rune hook

spell_dk_death_rune (DK l.2652–2723) serves Death Rune Mastery (icon 2622), Reaping and Blood of the North; the premade has Death Rune Mastery 50034 (rank 3). Its proc entry is spell_proc's (family 15, mask [0x10, 0x20000, 0]: Death Strike and Obliterate; phase HIT) with the DBC's done-spell flags. The script:
- **CheckProc:** the actor is a player Death Knight.
- **OnProc** (the whole aura):
  - its effect 0's ResetPeriodic(true) (SpellAuraEffects.h l.89): the periodic timer at a full amplitude (30 000 ms), the tick count 0;
  - then up to two runes (one for the others) not of base blood (Death Rune Mastery; of base blood for the others), in slot order, whose cooldown equals GetRuneBaseCooldown(i, false) (they went on cooldown at this ms), become death runes held by the aura effect (AddRuneByAuraEffect).
- **OnEffectPeriodic** of effect 0 (PERIODIC_DUMMY, every 30 000 ms, the passive aura's timer that runs all the time, AuraEffect::Update SAE l.926–954 for a passive aura): RemoveRunesByAuraEffect: every rune it converted goes back to its base type.

TakeRunePower runs at the cast (S l.4072), the proc at Death Strike's HIT (DoAllEffectOnTarget): the runes it spent are on their fresh cooldown then (runes.ts runeJustUsed). A death rune spent on a hit goes back to its base (RestoreBaseRune: its converter is passive, runes.ts restoreBaseRune).

**A passive aura's periodic timer** is new to the runner. For a sheet aura with a periodic effect whose script has an OnEffectPeriodic hook, CasterState keeps its next tick (from enableCaster + its amplitude, our own phase like eventOffset). The runner ticks it as a TICK at its exact ms, and a script may reset it. A sheet aura with a periodic effect and no such hook is an error at enable (a passive periodic aura is not built).

**Files:**
- Modify: `src/engine/spells/state.ts` (passiveTicks), `runner.ts` (enableCaster, checkKit, the loop), `scripts/deathknight.ts`, `scripts/casts.ts`
- Test: `tests/engine-dk-death-runes.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-dk-death-runes.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { RUNE } from "../src/engine/spells/runes.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const DEATH_STRIKE = 49924, DRM = 50034;

test("Death Rune Mastery: Death Strike's hit turns its unholy and frost runes into death runes; 30 s after the proc they go back", () => {
  for (let seed = 1; seed <= 40; seed++) {
    // Death Strike at 5 000 ms: the proc resets the passive's 30 s timer (enabled at 0, so unreset it would tick at 30 000).
    let cast = false;
    const { world, dk, systems } = dkLab((_w, u, at) => (at >= 5000 && !cast ? ((cast = true), { spell: DEATH_STRIKE, target: u.target! }) : null), { seed, enable: true, keep: [DRM] });
    run(world, 5100, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE)) continue;
    const runes = casterState(dk)!.runes!.runes;
    // Slots 2 (unholy) and 4 (frost) went on cooldown at 5 000 (P l.13819–13827's order) and are death runes now.
    assert.deepEqual(runes.map((r) => r.type), [RUNE.BLOOD, RUNE.BLOOD, RUNE.DEATH, RUNE.UNHOLY, RUNE.DEATH, RUNE.FROST]);
    // run() counts a duration: 5 100 + 29 800 = 34 900 ms, past the unreset 30 000 and before the reset 35 000; then past it.
    run(world, 29_800, systems);
    assert.equal(runes[2]!.type, RUNE.DEATH);
    run(world, 300, systems);
    assert.deepEqual(runes.map((r) => r.type), [RUNE.BLOOD, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST]);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a missed Death Strike converts nothing: its runes' 1 500 ms is not the base cooldown, and a miss does not proc", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_STRIKE]), { seed, enable: true, keep: [DRM] });
    run(world, 100, systems);
    if (!eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE)) continue;
    assert.ok(!casterState(dk)!.runes!.runes.some((r) => r.type === RUNE.DEATH));
    return;
  }
  assert.fail("60 seeds without a miss");
});

test("a death rune spent on a hit goes back to its base type (RestoreBaseRune: a passive converter)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, systems } = dkLab(castSequence([DEATH_STRIKE, 49930, 49930, 49930]), { seed, enable: true, keep: [DRM] });
    run(world, 10_500, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === DEATH_STRIKE || e.spell === 49930)) continue;
    // Two Blood Strikes (1 500, 3 000 ms) spend both blood runes; the third waits for a rune and takes the first death rune
    // ready (slot 2, at 10 000 ms, before blood slot 0 at 11 500), in TakeRunePower's second pass; a hit restores it to unholy.
    const runes = casterState(dk)!.runes!.runes;
    assert.deepEqual([runes[2]!.type, runes[4]!.type], [RUNE.UNHOLY, RUNE.DEATH]);
    return;
  }
  assert.fail("40 seeds without four hits");
});
```

(The third test's runes follow S2a1's TakeRunePower: Blood Strike's blood cost takes a ready blood rune first, then a death rune in the two passes; the death runes' base types (unholy, frost) have no cost, so only the second pass takes one. castSequence waits until a cast may begin.)

- [ ] **Step 2: Run it to see it fail**

Run: `node --test tests/engine-dk-death-runes.test.ts`
Expected: FAIL: spell_dk_death_rune is not built (the proc check throws at the first Death Strike).

- [ ] **Step 3: The passive timer in state.ts and runner.ts**

state.ts: `CasterState` gains `/** A sheet aura's periodic effect with a script hook: its next tick (exact ms) and amplitude, by spell (AuraEffect::m_periodicTimer of a passive aura). */ passiveTicks: Record<number, { next: number; every: number; effect: number }>;`.

runner.ts:
- `enableCaster` fills it:

```ts
  // A passive aura's periodic effect (AuraEffect::Update SAE l.928: a passive aura ticks all the time) with a script's
  // OnEffectPeriodic: its timer from `at` (our own phase, as eventOffset), its amplitude with ACTIVATION_TIME (none in the kit).
  const passiveTicks: CasterState["passiveTicks"] = {};
  for (const id of unit.sheet.auras) for (const e of recordOf(id)?.effects ?? []) {
    if (!AURA_EFFECTS.has(e.effect) || !PERIODIC_AURA_TYPES.has(e.aura)) continue;
    if (!scriptNamesOf(id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i])) throw new Error(`${unit.name}: the passive aura ${id}'s periodic effect ${e.i} (type ${e.aura}) has no script hook; a passive periodic aura is not built`);
    passiveTicks[id] = { next: at + e.amplitude, every: e.amplitude, effect: e.i };
  }
```

with `PERIODIC_AURA_TYPES` the set of cast.ts's PERIODIC_AURAS (export it there). checkKit's sheet loop names the same error (enableCaster runs it before checkKit? No: checkKit runs first; move this block into checkKit's "every passive aura of the sheet" loop as a check, and fill the timers in enableCaster).
- the loop, per unit after the areas:

```ts
        // The passive auras' periodic effects (Task 12): the script's OnEffectPeriodic at its exact ms.
        for (const [id, p] of Object.entries(state.passiveTicks)) offer(p.next, TICK, unit.id, 20_000 + Number(id), () => {
          const at = p.next;
          p.next += p.every;
          for (const name of scriptNamesOf(Number(id))) {
            const hook = auraScripts[name]?.effectPeriodic?.[p.effect];
            if (hook) inScript(name, () => hook({ world, caster: unit, holder: unit, held: null, spell: Number(id), i: p.effect, at }));
          }
        });
```

A dead unit's passive timer stands still like the 2 s counter (shift `next` by the step in the dead branch at the loop's end).

- [ ] **Step 4: spell_dk_death_rune**

scripts/casts.ts: `spell_dk_death_rune: []`.

scripts/deathknight.ts:

```ts
const ICON_DEATH_RUNE_MASTERY = 2622;

// -49208 Reaping, -49467 Death Rune Mastery, -54639 Blood of the North (DK l.2652–2723).
auraScripts["spell_dk_death_rune"] = {
  casts: SCRIPT_CASTS.spell_dk_death_rune,
  // CheckProc (l.2662–2673): a player Death Knight acts.
  checkProc: (c) => c.ev.actor.kind === "player" && c.ev.actor.cls === "deathknight",
  // HandleProc (l.2675–2711), OnProc: the timer reset, then the runes that just went on cooldown.
  proc: (c) => {
    const state = casterState(c.ev.actor);
    if (!state?.runes) throw new Error(`aura ${c.spell}: its holder has no runes`);
    const timer = state.passiveTicks[c.spell];
    if (!timer) throw new Error(`aura ${c.spell}: its periodic timer is not held (a held death-rune aura is not built)`);
    // ResetPeriodic(true) (SpellAuraEffects.h l.89): the timer at a full amplitude.
    timer.next = c.ev.at + timer.every;
    const record = recordOf(c.spell)!;
    const mastery = record.icon === ICON_DEATH_RUNE_MASTERY;
    let left = mastery ? 2 : 1;
    for (let i = 0; i < 6 && left; i++) {
      const r = state.runes.runes[i]!;
      if (mastery ? r.base === RUNE.BLOOD : r.base !== RUNE.BLOOD) continue;
      if (!runeJustUsed(c.world, c.ev.actor, state.runes, i, c.ev.at)) continue;
      left--;
      convertRune(state.runes, i, RUNE.DEATH, { key: passiveKey(c.spell), passive: true, convertRune: false });
    }
  },
  // PeriodicTick (l.2713–2716): RemoveRunesByAuraEffect.
  effectPeriodic: {
    0: (c) => {
      const state = casterState(c.holder);
      if (state?.runes) removeRunesByAura(state.runes, passiveKey(c.spell));
    },
  },
};
```

(imports: `convertRune`, `removeRunesByAura`, `runeJustUsed`, `RUNE` from runes.ts, `passiveKey` from mods.ts.) The hook is the whole aura's OnProc: procs.ts `trigger` calls `script.proc` before the effects; DRM's only effect is the PERIODIC_DUMMY, whose default proc does nothing (it is not a trigger aura effect with a default handler: procs.ts defaultProc's `default` branch, `handleNotBuilt` throws only for its list, which 226 is not on).

runes.ts's head comment loses "are S2a2's: convertRune, removeRunesByAura and runeJustUsed are their part here" and names the script.

- [ ] **Step 5: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-death-runes.test.ts tests/engine-runes.test.ts tests/engine-spell-procs.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (the mage's sheet has no passive periodic aura; if it has one, enable would throw in a test: then the mage's aura is named and the check's scope reported, not weakened).

- [ ] **Step 6: Stage**

`git add src/engine/spells/state.ts src/engine/spells/runner.ts src/engine/spells/cast.ts src/engine/spells/runes.ts src/engine/spells/scripts/deathknight.ts src/engine/spells/scripts/casts.ts tests/engine-dk-death-runes.test.ts`

---

### Task 13: Threat: HandleThreatSpells, the heal's and the taunt's threat, Frost Presence's modifiers

**Spell::HandleThreatSpells** (S l.5790–5845), at _handle_immediate_phase (S l.4388–4395), before the targets' hits (a missile's at its first arrival, handle_delayed):
- nothing without unique targets, or for SPELL_ATTR1_NO_THREAT or SPELL_ATTR3_SUPPRESS_TARGET_PROCS;
- the threat comes from the original caster:
  - with a spell_threat row: apPctMod × the total attack power (main hand) + flatMod;
  - without one: the spell's SpellLevel, unless SPELL_ATTR0_CU_NO_INITIAL_THREAT (SM l.3335–3341: the aura types TRACK_CREATURES 44, MOD_RANGED_HASTE 140, MOD_POSSESS_PET 128, MOD_INVISIBILITY_DETECT, WATER_BREATHING; SM l.3389–3399: the effects POWER_DRAIN 8, POWER_BURN 62, HEAL_MAX_HEALTH 67, HEALTH_LEECH 9, HEAL_PCT 136, ENERGIZE_PCT 137, ENERGIZE 30, HEAL_MECHANICAL 75, CREATE_ITEM 24; SM l.3525–3530: the hunter's aspects);
- 0 stops; else divided by the unique targets;
- per target, 0 for a missed one:
  - a positive spell forwards it to the creatures that threaten the target (ForwardThreatForAssistingMe, with the modifiers);
  - a negative one adds it to the target's list unmodified (AddThreat ignoreModifiers), for a target with a threat list.

The kit's numbers (expected, checked in the test):
- 80 for each strike (SpellLevel 80) and 78 for Icy Touch (78);
- Rune Strike and 52212 have rows with flat 0 and AP 0: nothing;
- Rune Tap (HEAL_PCT), 65658 (ENERGIZE) and Frost Fever (MOD_RANGED_HASTE): no initial threat;
- Blood Plague 0 (SpellLevel 0); Dark Command 65; Frost Presence 57 and Icebound Fortitude 62 (positive: forwarded);
- Vampiric Blood 0; 45470 1 (forwarded).

**The damage threat** (S2a1's threatOf, TM l.716–768) holds Frost Presence's two modifiers:
- MOD_THREAT +45 % for every school (48263 effect 1);
- 61261's ADD_PCT_MODIFIER SPELLMOD_THREAT +600 on Icy Touch (mask 0x2): × 7.
- Rune Strike's pctMod 1.75 and 52212's 1.9 come first.

Damage on the dummy adds none (Fable's decision); HandleThreatSpells and the taunt do.

**The wiring decision (Fable).** HandleThreatSpells gives the Fire Mage's spells their SpellLevel too, which changes the 36 reference runs, since casters.ts holds the mage at 90 % of the tank's threat:
- Fireball has SpellLevel 78;
- no Fire Mage spell has a spell_threat row;
- Evocation's OBS_MOD effects are on neither NO_INITIAL_THREAT list (Step 1), so Evocation forwards its SpellLevel too. Steps 1–5 build and test it with direct calls; Step 6 wires it into every cast only with Fable's yes, and renews the reference runs, declared. Without the yes, Step 6 moves to S2c (its own golden renewal) and the open point names it.

**Files:**
- Modify: `src/engine/spells/threat.ts` (HandleThreatSpells)
- Modify (Step 6 only): `src/engine/spells/cast.ts` (launch, land, castTriggeredNow), `tests/golden/marrowgar.json`
- Test: `tests/engine-dk-threat.test.ts`

- [ ] **Step 1: Read the open readings first**

1. SM l.3335–3341 and l.3389–3399: the exact aura-type list (by name in SpellAuraDefines.h: SPELL_AURA_TRACK_CREATURES, MOD_RANGED_HASTE, MOD_POSSESS_PET, MOD_INVISIBILITY_DETECT, WATER_BREATHING) and the effect list; build both as sets with their numbers.
2. Evocation 12051's effects (OBS_MOD_POWER, OBS_MOD_HEALTH): not in the lists, so SpellLevel applies to it (positive: forwarded to the creatures threatening the mage). Note it for the decision.
3. `Spell::handle_delayed` (grep it): where `_handle_immediate_phase` runs for a missile (its first arrival), for Step 6.

- [ ] **Step 2: Write the failing test**

Create `tests/engine-dk-threat.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spellInfo } from "../src/engine/spells/data.ts";
import { threatSpells, initialThreat } from "../src/engine/spells/threat.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { dkLab } from "./dk-helpers.ts";

const f = Math.fround;

test("HandleThreatSpells' amounts for the kit: SpellLevel, spell_threat's flat and AP share, or nothing (S l.5800–5811)", () => {
  const { dk } = dkLab(() => null, { enable: true });
  const expected: Record<number, number> = { 49930: 80, 55262: 80, 49924: 80, 49921: 80, 49909: 78, 49941: 78, 56222: 65, 56815: 0, 52212: 0, 48982: 0, 65658: 0, 55095: 0, 55078: 0, 48263: 57, 48792: 62, 55233: 0, 45470: 1, 49938: 80 };
  for (const [id, threat] of Object.entries(expected)) assert.equal(initialThreat(dk, spellInfo(Number(id))), threat, `spell ${id}`);
});

test("a negative spell's threat lands on its target unmodified, even the dummy; a missed target gets none", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  threatSpells(world, dk, spellInfo(49930), [{ unit: dummy, miss: false }]);
  assert.equal(dummy.threat[dk.id], 80);
  threatSpells(world, dk, spellInfo(49930), [{ unit: dummy, miss: true }]);
  assert.equal(dummy.threat[dk.id], 80);
});

test("a positive spell's threat is forwarded with the modifiers to the creatures threatening the caster (TM l.772–798)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.threat[dk.id] = 0;
  threatSpells(world, dk, spellInfo(48792), [{ unit: dk, miss: false }]);
  // 62 × the THREAT spell mods (none on 48792) × MOD_THREAT for its school (Frost Presence's +45 %).
  assert.equal(dummy.threat[dk.id], threatOf(dk, spellInfo(48792), 62));
});

test("Frost Presence's threat on damage: Icy Touch × 7 (61261's SPELLMOD_THREAT +600) × 1.45 (MOD_THREAT); Rune Strike × 1.75 first", () => {
  const { dk } = dkLab(() => null, { enable: true });
  const it = spellInfo(49909);
  assert.equal(applyModF(dk, it, OP.THREAT, 1000), f(7000));
  assert.equal(threatOf(dk, it, 1000), f(f(7000) * f(1.45)));
  assert.equal(threatOf(dk, spellInfo(56815), 1000), f(f(f(1000) * f(1.75)) * f(1.45)));
});
```

(The SpellLevels are Spell.dbc's as read on 23 Nov 2026; a different one is the data's, and the expectation follows it. Frost Presence's MOD_THREAT amount is the premade's 45: S2a1's tests named it.)

- [ ] **Step 3: Run it to see it fail**

Run: `node --test tests/engine-dk-threat.test.ts`
Expected: FAIL: `threatSpells` and `initialThreat` do not exist.

- [ ] **Step 4: HandleThreatSpells in threat.ts**

```ts
/** SPELL_ATTR1_NO_THREAT, SPELL_ATTR3_SUPPRESS_TARGET_PROCS (SD l.417, l.498). */
const NO_THREAT = { ex: 1, bit: 0x00000400 };
/** SPELL_ATTR0_CU_NO_INITIAL_THREAT's sources (SM l.3335–3341, l.3389–3399, l.3525–3530; Step 1's reading). */
const NO_INITIAL_THREAT_AURAS: ReadonlySet<number> = new Set([44, 140, 128, 19, 82]);
const NO_INITIAL_THREAT_EFFECTS: ReadonlySet<number> = new Set([8, 62, 67, 9, 136, 137, 30, 75, 24]);

/** SpellInfo's SPELL_ATTR0_CU_NO_INITIAL_THREAT (SpellMgr::LoadSpellInfoCustomAttr). */
export function noInitialThreat(spell: SpellInfo): boolean {
  if (spell.family === 9 && spell.cast.category === 47) return true;
  return spell.effects.some((e) => NO_INITIAL_THREAT_EFFECTS.has(e.effect) || (AURA_EFFECTS.has(e.effect) && NO_INITIAL_THREAT_AURAS.has(e.aura)));
}

/** HandleThreatSpells' amount before the split (S l.5800–5811): spell_threat's apPctMod × the attack power + flatMod, else SpellLevel unless NO_INITIAL_THREAT. */
export function initialThreat(caster: Unit, spell: SpellInfo): number {
  const entry = threatEntryOf(spell.id);
  if (entry) {
    let threat = 0;
    if (entry.apPct !== 0) threat = f(threat + f(f(entry.apPct) * totalAttackPower(caster.sheet!)));
    return f(threat + entry.flat);
  }
  return noInitialThreat(spell) ? 0 : spell.cast.spellLevel;
}

/**
 * Spell::HandleThreatSpells (S l.5790–5845) for the cast's unique targets: nothing for NO_THREAT or SUPPRESS_TARGET_PROCS; the
 * amount from the original caster (initialThreat), split evenly; a missed target 0; a positive spell forwarded with the
 * modifiers to the creatures threatening the target (cast.ts forwardAssistThreat), a negative one added unmodified to the
 * target's list (a player has none). A dead-caster aura's tick (IsFromPreDeathAura) is not built here (no such cast reaches it).
 */
export function threatSpells(world: World, caster: Unit, spell: SpellInfo, targets: readonly { unit: Unit; miss: boolean }[], ctx?: CastContext): void {
  if (!targets.length || hasAttr(spell, NO_THREAT) || hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS)) return;
  const by = ctx?.originalCaster !== undefined ? world.units[ctx.originalCaster]! : caster;
  let threat = initialThreat(by, spell);
  if (threat === 0) return;
  threat = f(threat / targets.length);
  for (const t of targets) {
    const amount = t.miss ? 0 : threat;
    if (isPositiveSpell(spell)) forwardAssistThreat(world, by, t.unit, amount, spell, { modifiers: true });
    else if (t.unit.kind !== "player") addThreat(t.unit, by, amount, { ignoreModifiers: true });
  }
}
```

(imports: `ATTR`, `AURA_EFFECTS`, `hasAttr`, `threatEntryOf`, `type SpellInfo` from data.ts; `type CastContext` from mods.ts; `totalAttackPower` from character/sheet.ts; `isPositiveSpell` from procs.ts; `forwardAssistThreat` exported from cast.ts; `addThreat` from combat.ts; `const f = Math.fround`.) The aura numbers: TRACK_CREATURES 44, MOD_RANGED_HASTE 140, MOD_POSSESS_PET 128, MOD_INVISIBILITY_DETECT 19, WATER_BREATHING 82 (SAD l.107, l.203, l.191, l.82, l.145).

- [ ] **Step 5: Run the tests, the reference runs and the types**

Run: `node --test tests/engine-dk-threat.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
Expected: PASS; `all 36 runs identical` (nothing calls threatSpells yet).

Stage: `git add src/engine/spells/threat.ts src/engine/spells/cast.ts tests/engine-dk-threat.test.ts`

- [ ] **Step 6: Only with Fable's yes: wire HandleThreatSpells into every cast and renew the reference runs**

1. cast.ts `landAll` (immediate casts): `threatSpells(world, caster, spell, hits, ctx)` after the HIT-mode effects' place is decided (AzerothCore: HandleThreatSpells first in _handle_immediate_phase, S l.4395, then the HANDLE_HIT effects, then the targets), so before them.
2. cast.ts `land` (a missile): at its arrival, before `hitTarget` (handle_delayed runs _handle_immediate_phase at the first arrival, Step 1's reading; a one-target missile arrives once).
3. `castTriggeredNow`: before the hits, after the "spell" event.
4. Run `node tools/golden.ts`: it names the runs that differ. Run `node tools/golden.ts --first-diff` and check that each run's first difference is a caster's own event (a decision held by the 90 % rule, or a target change). Then `node tools/golden.ts --write`, and name the renewal in the night report: "HandleThreatSpells wired (S l.5790–5845): the mage's SpellLevel threat; the 36 runs renewed, first differences a caster's own".
5. Stage `src/engine/spells/cast.ts tests/golden/marrowgar.json`.

Without the yes: skip this step; Task 14's open points say "HandleThreatSpells is built (threat.ts) but called by no cast: its wiring changes the mage's threat in the reference runs and waits for S2c's renewal (Fable, 23 Nov 2026)".

---

### Task 14: The kit check at enable, the open points, the night report, the full check

**Files:**
- Modify: `tests/dk-helpers.ts`, `tests/engine-melee-swing.test.ts:109-114`
- Modify: `src/engine/spells/runner.ts` (the comment above `checkKit`)
- Modify: `docs/NIGHT-REPORT.md`
- Test: `tests/engine-dk-kit.test.ts`

- [ ] **Step 1: Write the failing test**

Create `tests/engine-dk-kit.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

test("the Blood DK's full premade enables: every reachable spell, proc and script of its kit and sheet is built", () => {
  for (const icc of [false, true]) {
    const world = createWorld({ seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc });
    const dk = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    assert.doesNotThrow(() => enableCaster(dk));
  }
});

test("the kit is S2's Blood kit", () => {
  assert.deepEqual([...KITS["deathknight:tank"]!].sort((a, b) => a - b),
    [48263, 48792, 48982, 49909, 49921, 49924, 49930, 49938, 49941, 55233, 55262, 56222, 56815]);
});
```

In `tests/engine-melee-swing.test.ts`, the test "the Death Knight's full premade sheet fails at enable, naming a script S2a2 builds" becomes "… enables (S2a2 built its scripts)": `assert.doesNotThrow(() => enableCaster(full));`.

- [ ] **Step 2: Run it**

Run: `node --test tests/engine-dk-kit.test.ts tests/engine-melee-swing.test.ts`
Expected: PASS, or a FAIL naming an aura, a spell or a script. For each name: it is either one of S2a2's (a task missed a piece: build it in the task's files, with its AzerothCore lines), or not reachable from the kit (checkKit's canMeet), or it goes in the "Not in S2" list below with its reason, as the user brief and checkKit require. With `icc: true` the sheet holds Chill of the Throne and ICC gear passives (55344, 13889, 62157): each is checked the same way.

- [ ] **Step 3: The lab's sheet**

`tests/dk-helpers.ts`: `dkSheet()` without `keep` returns the full sheet (the filter goes; `keep` stays accepted and unused, or is removed with its callers, whichever keeps the tests' intent). Its doc: "The premade's full sheet (S2a2 built its procs and scripts)". Run `npm test`: a test that relied on a missing aura (an Icy Talons haste on a test that swings, Blade Barrier on a test that counts auras) adapts its expectation to the full premade, or names `keep`-style exclusions in its own setup; the rule it tests stays.

- [ ] **Step 4: The open points above checkKit**

In `runner.ts`:
- Remove from "Open points S2a1 adds":
  - "The diseases' bonuses (S2a2)" and "absorbs" from "Not built";
  - "HandleThreatSpells is not built" (or keep it reworded as Task 13 Step 6 says);
  - "Rune conversion …" (S2a2's scripts convert);
  - the haste sentence's "A haste change does not rescale a running swing timer": replace it with "A haste change rescales a running swing timer (U l.13136–13152, built in S2a2); the attack speed is recomputed from the sheet at each change, so a float can differ from the server's incremental one by an ulp".
- Replace the "Not in S2a1:" paragraph with:

  "Not in S2, with the reasons (docs/superpowers/plans/2026-11-23-blood-dk-s2a2*.md):
  - Butchery, Scent of Blood, Improved Blood Presence, Bloody Vengeance, Blood-Caked Blade, Reaping, Blood of the North, the Glyph of Icebound Fortitude: not in the premade's talents and glyphs (link 0055021533303310201020131-305020510002-00522). spell_dk_death_rune serves Reaping and Blood of the North as written; Icebound Fortitude's script throws for the glyph.
  - Mark of Blood 49005, Hysteria 49016, Lichborne 49039: active talents outside the kit. Mark of Blood heals from the marked enemy's attacks, which need the boss's melee as proc events (S2c). Hysteria is cast on another player (a second caster). Lichborne's immunities meet no runner effect.
  - The T10 tank 4P bonus 70652: its proc meets no kit spell (spell_proc family 15 mask0 0x8, positive done flags): unchecked, as it never procs.
  - The ICC 10 tank trinket 71576 and Rune Strike's enabler 56816: taken melee hits, which the runner raises only from a creature's runner melee (none until S2c's boss melee). 56816 is built and tested with a raised event; 71576's buff 71575 (MOD_STAT) is unchecked.
  - Dancing Rune Weapon and Army of the Dead: pets (S4)."
- Add "Open points S2a2 adds:"
  - **The DK as a victim.** The boss modules' damage on the DK goes through combat.ts dealDamage: no absorbs (Spell Deflection, Will of the Necropolis), no taken procs (Rune Strike's 56816, the ICC trinket), and takenModifier reads a runner-cast Icebound Fortitude as its modelled −30 %. S2c moves the boss's melee and spells to the runner's taken path.
  - **Held avoidance.** combat.ts rollMelee throws for a victim holding a runner dodge, parry or block aura (the Runestrike relic's 71229): S2c's exact chances read them.
  - **Frost Fever's slow** on a creature: held (MOD_MELEE_HASTE −15, MOD_RANGED_HASTE −15); the boss modules' swing timers do not read it (the boss debuffs stage). Its spell group 1059 (exclusive slows) is not built.
  - **Icebound Fortitude's stun immunity** (MECHANIC_IMMUNITY): held; nothing in the runner stuns, and the modules' stuns do not read it.
  - **Frost Presence** stays the sheet's passive self buff; a cast refreshes it. Switching presences (Blood, Unholy) is S4's.
  - **Absorb order.** Spell Deflection and Will of the Necropolis absorb in the sheet's order (AbsorbAuraOrderPred leaves them equal; std::sort is not stable).
  - **Areas.** A persistent area aura's units hold no aura entry (the area's list; the aura events on and off); its target map is exact ms, the server's at its updates; the dynamic object's size is DEFAULT_WORLD_OBJECT_SIZE.
  - **Death runes.** Death Rune Mastery's 30 s timer starts at enableCaster (our phase); its first proc resets it.
  - **Chains.** Only a melee chain is built (Heart Strike); bouncing chains and chain heals are errors.
  - **Script casts not triggered.** Built for a spell without cost, cooldown, GCD or cast time (Death Strike's heal).
  - **Heals.** Healing power shares, MOD_HEALING, MOD_HEALING_RECEIVED and heal absorbs are errors where met (no DK heal meets them).

- [ ] **Step 5: The night report**

Append to `docs/NIGHT-REPORT.md` a section "## Blood DK S2a2: the Blood kit, its talents, absorbs, threat (23 Nov 2026)", in the S2a1 entry's form:
- **Built:** the kit spell by spell; the general paths (several targets, heals, absorbs, held haste, taunts, areas, script hooks, passive timers, HandleThreatSpells); the premade's talents (Death Rune Mastery, Blade Barrier, Icy Talons, Spell Deflection, Will of the Necropolis, and the spell mods of the others).
- **Where AzerothCore differs from the plan or the spec:** the premade's missing talents; Heart Strike's and Blood Strike's empty effect 2 (S2a1's "reads 0" was wrong); the swing timer's rescale (S2a1's open point was wrong); the Glyph of Death and Decay counted twice and the T10 2P's dummy check finding nothing; HandleThreatSpells' SpellLevel for the mage; and every deviation the tasks reported.
- **Decision taken with Fable:** the wiring of HandleThreatSpells (Task 13 Step 6), as answered.
- **Open points:** see runner.ts.
- **Checked:** the commands' results; **not looked at:** the browser (S2a2 is engine only; S2c shows the kit).

- [ ] **Step 6: The full check**

Run:
- `npm test`;
- `npx tsc --noEmit -p .`;
- `node tools/golden.ts`;
- `node tools/check-text.ts`, for the refusal label "aura" (Task 3), only when the reference client runs; else name it as not run.

Expected:
- every test passes (2 skipped is normal);
- no type errors;
- `all 36 runs identical`, or the renewed hashes of Task 13 Step 6;
- check-text: no text of the other locale.

- [ ] **Step 7: Stage**

`git add tests/dk-helpers.ts tests/engine-melee-swing.test.ts tests/engine-dk-kit.test.ts src/engine/spells/runner.ts docs/NIGHT-REPORT.md`, and any test adapted in Step 3.

---

## Self-review notes (done while writing, for both parts)

- **Brief coverage:**
  - the kit and its export (KITS, the trigger closure, spell_bonus_data, spell_proc, spell_threat) → Task 1 (the export), and each spell's task (KITS);
  - Plague Strike, Icy Touch → Task 6; Heart Strike with its chain, Death Strike with its heal by disease count (DK l.1637–1665) → Tasks 4, 7;
  - Blood Boil's disease bonus (U l.8636–8641), Death and Decay's persistent area aura (DK l.339–390) → Task 8;
  - Rune Strike (56816 on dodge or parry, spell_proc rows; 56817 consumed by family 15 0x20000000; +15 % AP; the next-melee slot; ON_NEXT_SWING_NO_DAMAGE confirmed: Attributes 0x240014) → Task 9;
  - Dark Command, Rune Tap, Vampiric Blood, Icebound Fortitude, Frost Presence → Tasks 5, 9, 11;
  - the diseases as DoTs with AP coefficients → Task 6;
  - Heart Strike's disease bonus (SE l.3765–3774, the empty effect 2's base points) → Tasks 1, 7;
  - the talents and procs, built or named → Tasks 6, 10, 11, 12, and Task 14's "Not in S2" list;
  - absorbs (SPELL_AURA_SCHOOL_ABSORB, the script hooks) → Task 10;
  - threat (spell_threat, HandleThreatSpells, Frost Presence's modifiers, the taunt; damage on the dummy adds none) → Tasks 9, 13;
  - the death-rune conversion through S2a1's hook → Task 12;
  - the kit check at enable → Task 14.
- **Deviations from the spec and the brief, following the code:** part 1's header, points 1–9.
- **Golden safety, by construction:** no DK caster in a fight; every new path is reached only by a DK spell, a held runner aura, a runner area or taunt; the shared refactors keep the mage's order (landAll for one target equals land; the fire crit's double is unchanged; the loop's kinds keep their order); `golden.ts` after every task catches the rest. Task 13 Step 6 is the one planned change, gated.
- **Order:** each task adds its spells to KITS when it builds them, so enableCaster's kit check passes after every task; dkSheet keeps the premade's procs and scripts out until Task 14, except those a task names.
- **Open readings marked as steps:** spell_dbc's 56817 and the mage's rows (Task 1); SpellPctHealingModsDone, SpellCriticalHealingBonus, the heal's taken crit, CalcHealAbsorb (Task 5); HandleProcTriggerSpellWithValueAuraProc, SPELL_AURA_LINKED (Task 6); GetAuraEffect by icon (Task 7); the dynamic object's distance, IsWithinDist3d, AfterHit's place, EffectEnergize's head (Task 8); the NO_INITIAL_THREAT lists, handle_delayed (Task 13).
- **Types used across tasks:**
  - `effectPoints`, `threatEntryOf`, `ThreatEntry`, `DISPEL`, the new EFFECT ids (Task 1);
  - `spellCritBySchool`, `dkSheet(keep)` (Task 2);
  - `calcValue`, `holdsAura`, the refusal "aura", `AmountCall`, `ApplyHook`, `PeriodicCall`, `TriggerOptions.notTriggered` (Task 3);
  - `isCasterArea`, `aoeDamageReduction`, `landAll`, `secondDummy`, `castSequence`, `OP.JUMP_TARGETS`, `OP.DAMAGE_MULTIPLIER` (Task 4);
  - `healingDone`, `healingTaken`, `launchHeal`, `critHeal`, `healBySpell`, `pctOfMaxHealth`, `forwardAssistThreat`'s `modifiers` (Task 5);
  - `diseasesByCaster`, `attackSpeedOf`, `swingOf`/`swingTime`, `rescaleOnHaste`, `auraHooks` (Task 6);
  - `auraEffectAmountByIcon`, scripts/common.ts (Task 7);
  - `Intent.dest`, `AreaAura`, `createArea`, `updateTargets`, `tickArea`, `removeArea`, `checkAreaBuilt`, `castHooks.removeAreas` (Task 8);
  - `taunt` (threat.ts) (Task 9);
  - `absorbDamage`, `AbsorbCall` (Task 10);
  - `passiveTicks` (Task 12);
  - `initialThreat`, `noInitialThreat`, `threatSpells` (Task 13).
- **Where the plan may be wrong, so the implementer checks:**
  - the line numbers cited (read while writing; a moved line is fixed in the comment);
  - the SpellLevels and amounts named in tests (the expectation follows the data);
  - `tsc` on made-up records in tests (the new fields are optional for that reason);
  - Task 4's chain positions against the dummies' combat reach;
  - Task 6's swing time against the sheet's `attackTime` (the note in Step 7);
  - Task 10's third test's reading of WotN's absorb branch;
  - Task 12's rune slots after Death Strike (S2a1's TakeRunePower order).
