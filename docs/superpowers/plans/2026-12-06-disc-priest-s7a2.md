# Discipline Priest S7a2 (Penance, Prayer of Mending, the cooldowns, the cures, Inner Fire, mana, the provisions, the full premade) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stalorent's whole Discipline premade enables on the spell runner, with and without the ICC buffs. Every kit spell, talent,
glyph and item proc is either built as AzerothCore runs it or named under the spec's "Not in S7". The engine gains:
- a script's non-triggered channel cast (Penance), and a channel whose effects sit on two holders (the friend's DUMMY and the caster's
  periodic trigger), with the channel target 77, SPELL_ATTR5_EXTRA_INITIAL_PERIOD on a held aura, and missile heals;
- TRIGGER_SPELL_WITH_VALUE 142, TARGET_UNIT_TARGET_RAID 57 and RAID_PROC_FROM_CHARGE_WITH_VALUE 225 (Prayer of Mending);
- the cooldowns: Pain Suppression, Power Infusion (aura 72 as a held aura), Inner Focus (a cooldown that starts on the event), Divine
  Hymn and Hymn of Hope (TARGET_SRC_CASTER with TARGET_UNIT_SRC_AREA_ALLY, with their script filters);
- Dispel Magic, Abolish Disease, and the Deathwhisper module's Frost Fever as a per-cultist aura whose removal ends its ticks;
- Inner Fire as a held aura from the build, Focused Will, the mana checks;
- Renewed Hope's 63944 and Inspiration's 15359 from her real procs into S5's cast list.

No fight casts any of it yet. Stalorent stays on the model until S7c1, so **golden stays identical through all of S7a2**:
`node tools/golden.ts` must print `all 36 runs identical` after every task. If it prints anything else, stop and report
NEEDS_CONTEXT with the first difference. Never run `node tools/golden.ts --write`. Nothing in S7a2 is a declared golden step.

**Architecture:**
- **No new engine files.** Grown files:
  - `src/engine/spells/cast.ts`: the script's channel (`castTriggered` with `notTriggered` for a channel), the two-holder channel
    (`targetKind` "split" with APPLY_AURA for a channel, cancel on every holder), target 77 and 57, 22/30, TRIGGER_SPELL_WITH_VALUE,
    the missile heal, the cooldown on the event, AURAS_BUILT and EFFECTS_BUILT;
  - `src/engine/spells/auras.ts`: EXTRA_INITIAL_PERIOD on a held aura, the per-holder effect mask (`Aura.effects`), the channel target;
  - `src/engine/spells/procs.ts`: aura 225's handler, the provision hook in defaultProc;
  - `src/engine/spells/scripts/priest.ts`: spell_pri_penance, spell_pri_prayer_of_mending_heal, spell_pri_divine_hymn,
    spell_pri_hymn_of_hope;
  - `src/engine/spells/hooks.ts`: `provisionHooks`;
  - `src/engine/raidBuffs.ts`, `src/engine/modelProcs.ts`: the runner priest's provisions;
  - `src/engine/character/held.ts`, `sheet.ts`, `specs.ts`, `src/engine/spells/runner.ts`: Inner Fire held from the build;
  - `src/engine/combat.ts`: Pain Suppression on a model (MODEL_TAKEN_AURAS), `addAuraFrom` for the module;
  - `src/engine/bosses/deathwhisper/script.ts`: Frost Fever per cultist.
- `tools/character-data.ts` exports the new kit records as KITS grows (its `castIds` reads KITS and SCRIPT_CASTS) and the
  SpellInfoCorrections of 64904 (Hymn of Hope) and 64844 (Divine Hymn).

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world (`src/engine/types.ts`), the per-unit random
stream (`src/engine/rng.ts unitRng`), Math.fround for AzerothCore's floats.

**Spec:** `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`, sections "Penance" to "Each spell joins KITS in its own task",
and "S7a2" (steps 7–11), with Fable's answers and corrections of 6 Dec 2026. The S7a1 plan
(`docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md`) is done and committed (7384ed0).

---

## Questions for Fable, answered [Fable, 6 Dec 2026]

1. **Pain Suppression's 44416: follow AzerothCore, no threat change** (Task 3, Step 4). Fable verified the path: the type-2 link
   (spell_linked_spell.sql l.303) is applied by `caster->AddAura(44416, target)` (SA l.1370–1377); Unit::AddAura (U l.14824–14860)
   goes to TryRefreshStackOrCreate, which returns nothing when BuildEffectMaskForOwner finds no aura effect (SA l.242–282). No later
   update touches 44416. Task 3 pins "no threat change" with a test (the tank's threat is the same before and after a Pain
   Suppression on it), and records it as open against Rising Gods; S7b's reference run reads the tank's threat after a Pain
   Suppression, and S7b's priest mutant suite gets a mutant that applies the -5 %.
2. **Power Infusion on a model: held and inert, not an error** (Task 4, Step 4). Fable's S7 review Q3 already allows a model
   target for S7c1, and the S5 rule (S5 question 3) is that a model's output does not read haste. A throw would also be reachable
   from the human's bar in S7c2, the defect Divine Sacrifice on models had. Against the silent gap: name it in runner.ts's open
   points and pin it with a test (the aura is held on the model, obeys spell group 1122 against Heroism, and the model's output is
   unchanged). The raid-frame display is S7c2's.

**Fable's notes on the "code differs from spec" list (all nine accepted):**
- Penance's damage channel 53003 ticking 53000 is right (spell_ranks.sql l.3110–3112); the spec's kit list is corrected.
- The channel starting 1 ms after the cast is accepted, as the runner's other channels do; S7b's capture records the real gap
  between Penance's cast and the first heal.
- Prayer of Mending's done bonus at the 33110 heal is accepted; Twin Disciplines twice stays as the spec had it, for S7b.
- Task 7 adds two tests: the +20 % maximum mana (effect 1) applies before the 3 % energize (effect 2), so the 3 % is of the raised
  maximum; and mana above the old maximum is clipped when the aura ends.
- Task 5 adds a test: Aspiration's -20 % applies to the cooldown that starts at the aura's removal.
- Task 4 adds a test: Power Infusion's cost reduction reaches a Holy heal through aura 72's school mask.
- Task 10: Inner Fire's MOD_DAMAGE_DONE is read at use time on Penance's damage branch too, and the sheet test's 174 reads sheet
  plus held, once (no double count).

---

**Rules for every task:**
- **Behaviour comes from AzerothCore's source.** Cite file and line in comments. The abbreviations are S2a1's, S3a1's and S6a's (U,
  O, S, SI, SE, SA, SAE, SAD, P, PU, SS, SM, TM, SD, all under `.pb-build/src/server/game/`), plus:
  - PRI = `../scripts/Spells/spell_priest.cpp`;
  - SAU = `Spells/Auras/SpellAuras.cpp`;
  - GN = `Grids/Notifiers/GridNotifiers.h`;
  - SIC = `Spells/SpellInfoCorrections.cpp`;
  - SP = `.pb-build/data/sql` (base/db_world, updates/db_world).
- **Where this plan and AzerothCore's code differ, the code wins.** Note each such place in the task's report.
- **Every spell_proc row is read in its final state:** characters.json `spellProc`, after the base file and all updates
  [Fable, 6 Dec 2026, correction 4]. When a comment cites a row, cite the base line and the update line that made it final.
- **Numbers in test expectations.** Some name a talent's or item's number, written from the data seen while planning. The rule
  each test checks never changes. If the data contradicts a named number, the expectation follows the data; note it in the report.
- **Do not commit.** Where a step says "Stage", run `git add` on the files named, nothing else. The plan files stay untracked. The
  controller commits S7a2 after Task 16 [Fable, 6 Dec 2026, correction 9].
- **Commands.** One file: `node --test <file>`. The suite: `npm test`. Types: `npx tsc --noEmit -p .`.
- **The reference runs.** Run `node tools/golden.ts` after every task; it must print `all 36 runs identical`. If not: stop, report
  NEEDS_CONTEXT with the first difference, never `--write`.
- **Data.**
  - Run `node tools/character-data.ts` after any change to it, or to KITS, SPECS or SCRIPT_CASTS, then the tests
    (src/generated/characters.json is git-ignored).
  - `node tools/spell-dump.ts <ids>` prints Spell.dbc's fields.
  - The database is read through the docker query of tools/character-data.ts:
    `docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "…"'`.
- **The lab's sheet.** Until Task 15, the priest lab uses `priestSheet(keep)`. Each task that builds a proc names it in `keep`.
  `LATER` (tests/priest-helpers.ts) keeps 57472, 15363, 45244 and 48168 out until their task removes them from it: 48168 in Task 10,
  45244 in Task 11, 57472 and 15363 in Task 13. Task 15 deletes `LATER`.
- **The kit check.** `enableCaster` runs checkKit (runner.ts). A test that enables the priest before Task 15 passes `keep`.
- **The Deathwhisper and Marrowgar sims.** Task 9 and Task 16 compare them before and after (the command in Task 9, Step 1). They must
  be byte-identical.

**Fable's decisions (6 Dec 2026) this plan follows** (the spec's last section):
- Q4: Hymn of Hope is built; model units count as holding no mana [I] (Task 7).
- Q5: for a runner priest, Inner Fire is a held aura from the build (full charges, its 30 min), losing charges to melee and ranged
  hits; SPECS.self keeps it as the sheet buff of model priests (Task 10).
- Q6: Renewed Hope's and Inspiration's procs go through S5's cast list, one path each, pinned by tests (Task 13).
- Q8: Penance has both branches (Task 1).
- Q11 and correction 11: the Frost Fever fix at its source, with its stacking test (Task 9).
- Correction 2: Prayer of Mending's group is the whole raid (Group::IsMember, GN l.1568–1569) (Task 2).
- Correction 8: Fear Ward is not in S7.
- Corrections 9 and 10: S7a is two plans; the controller commits each.

**Where the code already differs from the spec's wording** (found while writing; the plan follows the code):
1. **Penance's damage channel is 53003, not 53001.** spell_ranks: Penance 47540, 53005, 53006, 53007 (SP base spell_ranks.sql l.2604,
   l.3113–3115); its heal channel 47757, 52986, 52987, 52988 (l.2609, l.3104–3106); its damage channel 47758, 53001, 53002, 53003
   (l.2610, l.3110–3112). spell_pri_penance casts `GetSpellWithRank(47758, rank)` (PRI l.617–632), so rank 4 is 53003, whose periodic
   trigger is 53000. 53001 is rank 2 (its trigger 52998).
2. **The channel is not cast at once.** spell_pri_penance's HandleDummy casts the channel with `CastSpell(target, id, false)`. A channel
   goes to CURRENT_CHANNELED_SPELL and starts at its first Spell::update (S l.3767–3826), as the runner's own channels do
   (runner.ts "preparing", 1 ms). The first heal therefore comes 1 ms after Penance's cast.
3. **52988's first tick is SPELL_ATTR5_EXTRA_INITIAL_PERIOD's** (AttributesEx5 0x2200: 0x200 EXTRA_INITIAL_PERIOD and 0x2000
   SPELL_HASTE_AFFECTS_PERIODIC, SD l.564, l.568). The periodic timer starts at 0, so the first tick comes at the aura's first update
   (SAE l.668–685), and GetTotalTicks counts one more (SAE l.7094–7108). Haste scales the amplitude (SAE l.645–653) and the channel's
   duration (S l.4243–4266). Three heals at 2 s with no haste.
4. **The heal channel's effects sit on two holders.** 52988's effect 0 is an APPLY_AURA DUMMY at TARGET_UNIT_TARGET_ALLY 21; effect 1 the
   PERIODIC_TRIGGER_SPELL at TARGET_UNIT_CASTER 1. The server makes one aura per holder with that holder's effects only (AddUnitTarget's
   effect mask, S l.2395–2459; the aura's effect mask, SA l.242–267). cast.ts refuses that today ("an aura with some of its effects
   only … is not built", l.1145). Task 1 builds the per-holder mask.
5. **Prayer of Mending's value gets its done bonus at the heal, not at the cast.** EffectTriggerSpell sets the three base points of 48111
   to the effect's `damage` (SE l.940–971; no SpellHealingBonusDone there). 48111's aura keeps that amount. The holder's 33110 heal goes
   through EffectHeal with the priest as the original caster, whose SpellHealingBonusDone uses 33110's spell_bonus_data 0.8057
   (SP base spell_bonus_data.sql l.787; SE l.1547–1663, the bonus at l.1646–1650).
6. **Hymn of Hope's 64904 is rewritten by SpellInfoCorrections** (SIC l.1215–1226): effect 1 becomes
   SPELL_AURA_MOD_INCREASE_ENERGY_PERCENT 132 (not 35 as the spec and the raw DBC say); effect 2 takes effect 0's ENERGIZE_PCT, its
   TargetA effect 0's TargetB (30), its radius and points; effect 0 becomes empty. HandleAuraModIncreaseEnergyPercent (SAE l.4554–4580)
   raises the maximum mana by 20 % at TOTAL_PCT. Divine Hymn's 64844 gets DmgClass MAGIC and SpellLevel 0 (SIC l.1228–1233).
7. **Inner Focus's cooldown starts when its aura goes.** 14751 has SPELL_ATTR0_COOLDOWN_ON_EVENT (AttributesEx0 0x02000000). Spell::
   SendSpellCooldown skips it (S l.4537–4542); Aura::_ApplyForTarget sets an endless cooldown (SAU l.458–469); _UnapplyForTarget sends
   the cooldown event, which starts the real cooldown then (SAU l.494–501, l.522–528; P l.11309–11320). cast.ts throws for this
   attribute on a channel only (l.887).
8. **Aura 72 is already read in the cost.** damage.ts powerCostOf applies MOD_POWER_COST_SCHOOL_PCT (l.415). Only AURAS_BUILT lacks
   it (cast.ts l.153).
9. **Inner Fire's spell power must stay a held aura read at use time.** heal.ts healingPowerOf (l.82–86) adds the held
   MOD_HEALING_DONE to the sheet's healing power; folding 135 into the sheet would count it twice. Only its armour (MOD_RESISTANCE 22,
   misc 1) goes through held.ts.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/spells/cast.ts` (modify) | the script's channel; the two-holder channel; targets 57, 77, 22/30; TRIGGER_SPELL_WITH_VALUE; the missile heal; the cooldown on the event; AURAS_BUILT, EFFECTS_BUILT |
| `src/engine/spells/state.ts` (modify) | `Missile.heal` |
| `src/engine/types.ts` (modify) | `Aura.effects` (the holder's effect mask), `Aura.channelTarget` |
| `src/engine/spells/auras.ts` (modify) | EXTRA_INITIAL_PERIOD on a held aura; the effect mask at apply; checkAuraBuilt |
| `src/engine/spells/mods.ts` (modify) | appliedEffects honours `Aura.effects` |
| `src/engine/spells/procs.ts` (modify) | aura 225 (HandleRaidProcFromChargeWithValueAuraProc); provision triggers |
| `src/engine/spells/friendly.ts` (modify) | `mostHpMissingInRaid` (MostHPMissingGroupInRange, GN l.1538–1586) |
| `src/engine/spells/scripts/priest.ts` (modify) | spell_pri_penance, spell_pri_prayer_of_mending_heal, spell_pri_divine_hymn, spell_pri_hymn_of_hope |
| `src/engine/spells/scripts/casts.ts` (modify) | the scripts' casts (52988, 53003; 33110, 41637, 48111) |
| `src/engine/spells/hooks.ts` (modify) | `provisionHooks` |
| `src/engine/spells/runner.ts` (modify) | enableCaster's held self buffs; checkKit's provision triggers; the open-points block |
| `src/engine/spells/castable.ts` (modify) | UNIT_RAID in the decider's target check |
| `src/engine/spells/dispel.ts` (read; modify only if Task 8 finds a gap) | Dispel Magic, Abolish Disease |
| `src/engine/combat.ts` (modify) | MODEL_TAKEN_AURAS gains 33206; `addAuraFrom` |
| `src/engine/bosses/deathwhisper/script.ts` (modify) | Frost Fever per cultist |
| `src/engine/character/specs.ts` (modify) | KITS grows; `SPECS["priest:healer"].held` |
| `src/engine/character/sheet.ts` (modify) | `CharacterInput.runner` leaves the held self buffs out of `self`; the held MOD_RESISTANCE and MOD_INCREASE_ENERGY_PERCENT |
| `src/engine/character/held.ts` (modify) | HELD gains MOD_RESISTANCE (armour) and MOD_INCREASE_ENERGY_PERCENT; SWAPPED gains `armor` |
| `src/engine/raidBuffs.ts`, `src/engine/modelProcs.ts` (modify) | the runner priest's 63944 and 15359 through the cast list |
| `tools/character-data.ts` (modify) | CORRECTIONS for 64904 and 64844 |
| `tests/priest-helpers.ts` (modify) | `LATER` shrinks, then goes |
| `tests/engine-pri-*.test.ts` (create) | one file per task |
| `tests/engine-deathwhisper-frost-fever.test.ts` (create) | the Frost Fever fix |
| `tests/engine-pri-kit.test.ts` (modify) | the full premade enables |

---

### Task 1: Penance, both branches [Fable, 6 Dec 2026, Q8]

**What AzerothCore does** (spell_pri_penance, PRI l.589–656, registered l.1443):
- Load (l.593–596): a player caster only.
- CheckCast (l.634–652): no explicit target → SPELL_FAILED_BAD_TARGETS; a hostile target that is not a valid attack target →
  BAD_TARGETS; a hostile target not in front (`HasInArc(M_PI, target)`) → SPELL_FAILED_UNIT_NOT_INFRONT.
- HandleDummy, OnEffectHitTarget on effect 0 (l.617–632): a dead hit unit → nothing; a friend → `CastSpell(target,
  GetSpellWithRank(47757, rank), false)`, else 47758's rank. Rank 4: 52988 (heal), 53003 (damage).
- The channels:
  - 52988: 2000 ms, 40 yd, no cost, no GCD; effect 0 APPLY_AURA DUMMY at 21; effect 1 PERIODIC_TRIGGER_SPELL at 1, every 1000 ms, of
    52985; AttributesEx5 0x2200.
  - 53003: effect 0 DUMMY at TARGET_UNIT_TARGET_ENEMY 6; effect 1 PERIODIC_TRIGGER_SPELL at 1 of 53000; FacingCasterFlags 1.
- The ticks: 52985 (HEAL 1484 + 1d193, at TARGET_UNIT_CHANNEL_TARGET 77, speed 40); 53000 (SCHOOL_DAMAGE 375, at 77, speed 40). Each is
  cast by the aura's caster (NeedsToBeTriggeredByCaster, SI l.1083–1126: 77 provides a unit) at the channel's target, read from the
  caster's UNIT_FIELD_CHANNEL_OBJECT (SAE l.398–401 m_channelData; SetObjectTargetChannel SAE l.6252–6265; SelectImplicitChannelTargets
  S l.1104–1120).
- The ticks' count: EXTRA_INITIAL_PERIOD (the differences list, item 3).
- The cooldown: 53007 category 1230, 12 000 ms category recovery; Glyph of Penance 63235 −2000 ms flat, Aspiration × 0.8: 8000 ms.

**What the engine lacks, built in this task's order:**
1. the per-holder effect mask (`Aura.effects`): applyAura with a mask, appliedEffects honouring it, periodics only for masked effects;
2. a "split" channel: targetKind accepts APPLY_AURA effects at 21/6 and 1 for a channel, `launch` accepts a channel whose targets are
   the explicit target and the caster, `cancelCast` removes the channel's aura from every holder;
3. EXTRA_INITIAL_PERIOD on a held aura (area.ts l.63–85 is the precedent for persistent areas);
4. target 77 and the aura's channel target;
5. missile heals;
6. the script's non-triggered channel;
7. spell_pri_penance; 53007 joins KITS.

**Files:**
- Modify: `src/engine/types.ts`, `src/engine/spells/auras.ts`, `src/engine/spells/mods.ts`, `src/engine/spells/cast.ts`,
  `src/engine/spells/state.ts`, `src/engine/spells/scripts/priest.ts`, `src/engine/spells/scripts/casts.ts`,
  `src/engine/character/specs.ts`
- Test: `tests/engine-pri-penance.test.ts`

- [ ] **Step 1: Read the records and the rows**

Run: `node tools/spell-dump.ts 53007 52988 52985 53003 53000 63235` and
`docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT * FROM spell_bonus_data WHERE entry IN (47750,47666,52985,53000); SELECT * FROM spell_script_names WHERE spell_id IN (47540,-47540,53007); SELECT * FROM spell_ranks WHERE first_spell_id IN (47540,47757,47758);"'`
Expected:
- the records as above;
- spell_bonus_data on the rank-1 ticks (47750 heal 0.5362, 47666 damage 0.1905; the spec's figures). spell_bonus_data is by first
  rank (SpellMgr::GetSpellBonusData). If the rows differ, the data wins;
- spell_pri_penance on −47540.
Add 53007 to `KITS["priest:healer"]` now (specs.ts l.191–195), then run `node tools/character-data.ts`, so that the records export.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-penance.test.ts
// S7a2 Task 1: Penance (spell_pri_penance PRI l.589–656) [Fable, 6 Dec 2026, Q8]: the script's channel, cast not triggered
// (CastSpell(…, false)) and started at its first update (S l.3767–3826); the heal channel 52988's aura on the friend (effect 0) and on
// the caster (effect 1, the periodic trigger); EXTRA_INITIAL_PERIOD (SAE l.668–685, l.7094–7108): three ticks; 52985 at the channel
// target 77, a missile (speed 40); the damage channel 53003 → 53000; the cooldown 8000 ms (Glyph of Penance, Aspiration).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const PENANCE = 53007, HEAL_CHANNEL = 52988, HEAL_TICK = 52985, DAMAGE_CHANNEL = 53003, DAMAGE_TICK = 53000;

function penanceAt(target: "tank" | "model" | "dummy" | "priest", setup?: (l: ReturnType<typeof priestLab>) => void) {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  setup?.(l);
  l.systems[0] = spellRunner(castSequence([{ spell: PENANCE, target: l[target].id }]));
  const from = l.world.events.length;
  return { l, from };
}
const spellsOf = (l: ReturnType<typeof priestLab>, from: number, spell: number) => eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === spell);

test("Penance at Valdris: the heal channel starts 1 ms after the cast; its DUMMY aura on him, its periodic aura on her", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 1, l.systems);
  const cast = spellsOf(l, from, PENANCE)[0]!;
  run(l.world, 1, l.systems);
  const channel = spellsOf(l, from, HEAL_CHANNEL)[0]!;
  assert.equal(channel.t, cast.t + 1);
  assert.equal(channel.target, l.tank.id);
  const onTank = heldOf(l.tank, HEAL_CHANNEL, l.priest)!, onPriest = heldOf(l.priest, HEAL_CHANNEL, l.priest)!;
  assert.equal(onTank.effects, 0b01, "effect 0 only on the friend");
  assert.equal(onPriest.effects, 0b10, "effect 1 only on the caster");
  assert.equal(onPriest.channelTarget, l.tank.id);
});

test("three heal ticks: at the channel's start and one amplitude apart (hasted alike); each 52985 lands after its travel", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 4000, l.systems);
  const ticks = spellsOf(l, from, HEAL_TICK);
  assert.equal(ticks.length, 3);
  const start = spellsOf(l, from, HEAL_CHANNEL)[0]!.t;
  assert.equal(ticks[0]!.t, start);
  assert.equal(ticks[1]!.t - ticks[0]!.t, ticks[2]!.t - ticks[1]!.t);
  const heals = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK);
  assert.equal(heals.length, 3);
  for (const [k, h] of heals.entries()) {
    assert.equal(h.unit, l.tank.id);
    assert.equal(h.source, l.priest.id);
    assert.ok(h.t > ticks[k]!.t, "a missile: it lands after the tick");
  }
  assert.equal(heldOf(l.tank, HEAL_CHANNEL), undefined, "gone at the channel's end");
  assert.equal(heldOf(l.priest, HEAL_CHANNEL), undefined);
});

test("the cooldown: (12000 − 2000 glyph) × 0.8 Aspiration = 8000 ms from the cast; no cost, no GCD for the channel", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 1, l.systems);
  const at = spellsOf(l, from, PENANCE)[0]!.t;
  assert.equal(casterState(l.priest)!.cooldowns[PENANCE], at + 8000);
  const power = eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.priest.id && e.spell === HEAL_CHANNEL);
  assert.equal(power.length, 0, "52988 costs nothing");
});

test("Penance at herself heals her (TARGET_UNIT_TARGET_ANY; the friend branch)", () => {
  const { l, from } = penanceAt("priest", (x) => { x.priest.hp = Math.trunc(x.priest.maxHp / 2); });
  run(l.world, 4000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK && e.unit === l.priest.id).length, 3);
});

test("Penance at Teresa (a model): the same three heals", () => {
  const { l, from } = penanceAt("model");
  run(l.world, 4000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK && e.unit === l.model.id).length, 3);
});

test("Penance at the dummy: the damage channel 53003, three 53000 hits on it", () => {
  const { l, from } = penanceAt("dummy");
  run(l.world, 4000, l.systems);
  assert.equal(spellsOf(l, from, DAMAGE_CHANNEL).length, 1);
  assert.equal(eventsOf(l.world.events.slice(from), "damage").filter((e) => e.spell === DAMAGE_TICK && e.unit === l.dummy.id).length, 3);
});

test("Penance at the dummy behind her: SPELL_FAILED_UNIT_NOT_INFRONT (PRI l.645–649), nothing cast, no cooldown", () => {
  const { l, from } = penanceAt("dummy", (x) => { x.priest.facing = Math.PI; });
  run(l.world, 2000, l.systems);
  assert.equal(spellsOf(l, from, PENANCE).length, 0);
  assert.equal(casterState(l.priest)!.cooldowns[PENANCE], undefined);
});

test("moving cancels the heal channel: both holders lose 52988, no more ticks", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 1200, l.systems);
  const before = spellsOf(l, from, HEAL_TICK).length;
  l.priest.moving = true; // the lab's way to move: use what engine-runner tests use (isMoving); adjust and note it
  run(l.world, 2000, l.systems);
  assert.equal(heldOf(l.tank, HEAL_CHANNEL), undefined);
  assert.equal(heldOf(l.priest, HEAL_CHANNEL), undefined);
  assert.equal(spellsOf(l, from, HEAL_TICK).length, before);
});
```

The move in the last test: read how the existing channel tests (Evocation, Tranquility) move a unit (runner.ts `isMoving`) and do the
same. 52988's channel interrupt flags must include moving; if they do not, the test asserts that moving does not cancel it, as the record
says. Note it.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-penance.test.ts`
Expected: FAIL (no script for 53007; "implicit targets … are not built").

- [ ] **Step 4: The per-holder effect mask**

- types.ts `Aura`: `effects?: number`, "the effect indices this holder's aura has (AddUnitTarget's effect mask, S l.2395–2459; the
  aura's, SA l.242–267); absent: all".
- cast.ts hitTarget (l.1145): replace the throw "an aura with some of its effects only" by passing `mask: t.mask` to applyAura when the
  spell is a channel. Any other partial mask stays an error, with the same message.
- auras.ts applyAura: `opts.mask` sets `held.effects` when it is not every aura effect. Create periodics only for masked effects.
- mods.ts appliedEffects (l.121–124): also filter `e => aura.effects === undefined || (aura.effects & (1 << e.i))`. Then
  `grep -n "recordOf(a.spell)\|recordOf(aura.spell)\|recordOf(held.spell)" src/engine -r` and check each reader of a held aura's
  effects. A reader that walks the record's effects for a held aura must use appliedEffects or honour `effects`. List the readers you
  changed in the report.

- [ ] **Step 5: The two-holder channel**

- cast.ts targetKind's "split" branch (l.637–643): accept, for a channel (`isChanneled(spell)`), APPLY_AURA effects at 21/0, 6/0 or 1/0.
  The comment cites S l.869–946 and l.995–1007 and names 52988 and 53003.
- `launch` (l.912–913): a channel may have two targets when targetKind is "split" and they are the explicit target and the caster. Any
  other multi-target channel stays an error.
- `cancelCast` (l.1092–1100) and runner.ts CAST_END: remove the channel's aura from every holder. Holders are the target and the
  caster, `a.spell === casting.spell && a.source === caster.id`. Spell::cancel → SendChannelUpdate(0) → RemoveOwnedAura on each target,
  S l.3829–3911. The runner's lost-aura check (runner.ts l.700–705) keeps reading the target's aura.

- [ ] **Step 6: EXTRA_INITIAL_PERIOD on a held aura**

- auras.ts: remove EXTRA_INITIAL_PERIOD from checkAuraBuilt's throw (l.120). AURA_UNIQUE stays an error.
- In the periodic setup of applyAura, as area.ts does (l.63–85): with the attribute, the first tick is due at the aura's creation
  (`next = at`) and the total ticks are GetTotalTicks + 1 (SAE l.7094–7108). The tick at `at` comes in the runner's TICK at that ms,
  before the channel's CAST_END (TICK 1 < CAST_END 3, runner.ts l.721). The last tick at the duration's end comes before EXPIRE (2).
- The comment at auras.ts l.373 changes accordingly.

- [ ] **Step 7: Target 77 and the channel target**

- types.ts `Aura.channelTarget?: number`: "the caster's channel object at the aura's creation (SAE l.398–401)".
- cast.ts hitTarget (l.1150–1154): beside `channelDest`, a created channel aura gets `channelTarget` = the cast's explicit unit target
  (SendChannelStart sets UNIT_FIELD_CHANNEL_OBJECT to it, S l.5383–5404).
- UNIT_OBJECT_TARGETS (l.1567) gains 77 (SI l.290: TARGET_UNIT_CHANNEL_TARGET, object UNIT).
- targetKind: a spell all of whose effects are at 77 is "explicit" with the explicit unit given by the trigger. The periodic trigger
  (cast.ts l.1536–1553) passes `world.units[held.channelTarget]` as the explicit target when the trigger's effects are at 77. With no
  channel target, or a dead or gone one, nothing is cast (SelectImplicitChannelTargets finds none, S l.1104–1120). Comment it.

- [ ] **Step 8: Missile heals**

- state.ts `Missile`: `heal: number`.
- cast.ts `launch` (l.926–928) and `castTriggeredNow` (l.1873): remove the two "a missile's heal is not built" throws, and push
  `heal: hit.heal` into the missile.
- `land` (l.1061): pass the missile's heal to the hit as the launched heal, as handle_delayed does (S l.4310–4385). The crit was rolled
  at the launch (S l.2462); keep it.

- [ ] **Step 9: The script's non-triggered channel**

`castTriggered` with `notTriggered` (cast.ts l.1839–1888) is built for instants only. Grow it for a channel:
- after the existing checks (no cost, cooldown, GCD or cast time: 52988 and 53003 have none), when `isChanneled(spell)`:
  - run checkCast;
  - set `state.casting = { spell, target: explicit.id, started: at, ends: at + 1, cost: 0, ctx, channel: "preparing" }`, as runner.ts
    startCast (l.596–598);
  - return. The runner's CAST_END at `at + 1` launches it (runner.ts l.750–753).
- A caster without casterState, or one already casting, is an error.
- `checkTriggered` (l.1793–1799) keeps throwing for a triggered channel. A notTriggered channel skips that throw.

- [ ] **Step 10: spell_pri_penance**

In priest.ts:

```ts
// 47540 - Penance (spell_pri_penance PRI l.589–656; on −47540, SP spell_script_names).
const PENANCE_HEAL_R1 = 47757, PENANCE_DAMAGE_R1 = 47758;
spellScripts["spell_pri_penance"] = {
  // CheckCast (l.634–652).
  checkCast: (world, caster, explicit) => {
    if (!explicit) return "target";
    if (!isFriendlyTo(world, caster, explicit)) {
      if (!isValidAttackTarget(world, caster, explicit)) return "target";
      if (!hasInArc(caster, explicit, Math.PI)) return "infront";
    }
    return null;
  },
  checkCastResults: { target: "SPELL_FAILED_BAD_TARGETS", infront: "SPELL_FAILED_UNIT_NOT_INFRONT" },
  // HandleDummy, OnEffectHitTarget effect 0 (l.617–632): the rank's channel at the hit unit, not triggered.
  effectHitTarget: { 0: (c) => {
    if (!c.target.alive) return;
    const rank = rankOf(c.spell.id);
    const id = spellWithRank(isFriendlyTo(c.world, c.caster, c.target) ? PENANCE_HEAL_R1 : PENANCE_DAMAGE_R1, rank);
    castTriggered(c.world, c.caster, c.target, id, c.at, { notTriggered: true });
  } },
  casts: [52988, 53003],
};
```

- Use the hook signatures as hooks.ts declares them (`checkCast(world, caster, explicit, spell)`, `effectHitTarget`). Use the friendly
  and attack helpers that castable.ts uses (`isValidAttackTarget`, IsFriendlyTo); name them in the report.
- Read the rank through data.ts's rank helpers (the spell_ranks export). If there is none, add `spellWithRank(first, rank)` to data.ts
  from characters.json's ranks.
- Load (l.593–596): a caster that is not a player is an error.
- Add 52988 and 53003 to scripts/casts.ts (`SCRIPT_CASTS`), then run `node tools/character-data.ts`.

- [ ] **Step 11: Run the tests, then everything**

Run: `node --test tests/engine-pri-penance.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. The per-holder mask touches appliedEffects, which every runner reads. If golden moves,
stop and report the first difference.

- [ ] **Step 12: Stage**

```bash
git add src/engine/types.ts src/engine/spells/auras.ts src/engine/spells/mods.ts src/engine/spells/cast.ts src/engine/spells/state.ts src/engine/spells/runner.ts src/engine/spells/data.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts tests/engine-pri-penance.test.ts
```

---

### Task 2: Prayer of Mending and aura 225

**What AzerothCore does:**
- **The cast** 48113: 40 yd, category 1181, 10 s; effect 0 TRIGGER_SPELL_WITH_VALUE 142 of 48111 with 1043 at TARGET_UNIT_TARGET_RAID 57;
  effect 1 TRIGGER_SPELL 64 of 41637 (a visual, family 0, DUMMY at 25) at 57.
  - EffectTriggerSpell at LAUNCH_TARGET (SE l.808–812). 48111 needs an explicit unit, so it goes at the unit target (l.940–942).
  - TRIGGERED_FULL_MASK & ~TRIGGERED_NO_PERIODIC_RESET; the original caster is the priest. For 142, BASE_POINT0–2 = `damage`
    (l.963–971): the effect value with the caster's spell mods, no done bonus.
- **CheckExplicitTarget for UNIT_RAID** (SI l.1869–1900): IsInRaidWith and IsValidAssistTarget. Target 57's row is SI l.270.
- **The aura** 48111: RAID_PROC_FROM_CHARGE_WITH_VALUE 225, radius 20, 30 s, 5 charges; procFlags 0xaa2a8 (damage taken).
  - spell_proc −41635: base spell_proc.sql l.147, deleted at 2026_02_18_01 l.503, reinserted at l.558, final at l.1415.
  - Its final row: SpellTypeMask 1, SpellPhaseMask 0, AttributesMask 2 (PROC_ATTR_TRIGGERED_CAN_PROC), HitMask 0, ProcFlags 0, so the
    DBC's flags apply.
  - spell_ranks 41635 → 48110, 48111 (l.2432, l.2715–2716).
- **The proc**, HandleRaidProcFromChargeWithValueAuraProc (SAE l.1336–1337 → l.7044–7090):
  - only family 6 with flags[1] & 0x20;
  - `value = GetAmount()`; `jumps = GetCharges()`, after PrepareProcToTrigger's decrement (SA l.2241–2260);
  - this aura's charges go to 0, so ConsumeProcCharges removes it (SA l.2437–2470);
  - with jumps > 0 and the caster alive in the world: the next holder is MostHPMissingGroupInRange(holder, CalcRadius, 0)
    (GN l.1538–1586), which takes a unit that is:
    - not the holder;
    - a player, or a player's pet, in the holder's group: Group::IsMember, the whole raid [correction 2];
    - alive, not hostile, within the radius;
    - missing at least as much health as the best so far (`>=`). UnitLastSearcher keeps the last match: among equals, the later one in
      raid order [I], since the grid's visiting order is not modelled.
  - then the holder casts 41637 at the next holder, CastCustomSpell(next, 48111, value, …, the priest's GUID), and sets the new aura's
    charges to `jumps`;
  - finally the holder casts 33110 at itself with `value`, the priest as the original caster (l.7087).
- **The heal** 33110 (HEAL bp 1, at 1, DmgClass MAGIC; spell_bonus_data 0.8057, base l.787), spell_pri_prayer_of_mending_heal
  (PRI l.769–817, spell_script_names base l.757). OnEffectLaunchTarget on effect 0 reads GetOriginalCaster's auras and adds AddPct of:
  - the T9 2P 67201 (not worn);
  - Twin Disciplines (GetAuraEffectOfRankedSpell of rank 1);
  - Spiritual Healing;
  - Divine Providence (not taken).
  SIC l.1235–1246 adds PoM to Twin Disciplines' and Spiritual Healing's masks, so their spell mods act again in the done bonus.
  AzerothCore applies them twice as written; S7a follows it (spec, Prayer of Mending).

**Files:**
- Modify: `src/engine/spells/cast.ts` (EFFECTS_BUILT 142; EXPLICIT_TARGETS and TARGET_REFERENCE_FLAGS for 57; TF.NOT_BUILT loses 0x4;
  the launch trigger with value), `src/engine/spells/castable.ts` (UNIT_RAID), `src/engine/spells/procs.ts` (225),
  `src/engine/spells/friendly.ts` (`mostHpMissingInRaid`), `src/engine/spells/scripts/priest.ts`, `src/engine/spells/scripts/casts.ts`,
  `src/engine/character/specs.ts`
- Test: `tests/engine-pri-mending.test.ts`

- [ ] **Step 1: Read the records and the rows**

Run: `node tools/spell-dump.ts 48113 48111 33110 41637` and
`docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT * FROM spell_proc WHERE SpellId IN (-41635,41635,48111); SELECT * FROM spell_bonus_data WHERE entry IN (33110,48113,33076); SELECT * FROM spell_script_names WHERE spell_id IN (33110,48111,-41635);"'`
Expected: as above. Add 48113 to KITS, 33110 and 41637 (and 48111 if `castIds` misses it) to SCRIPT_CASTS as the 225 handler's
casts, then run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-mending.test.ts
// S7a2 Task 2: Prayer of Mending. 48113's TRIGGER_SPELL_WITH_VALUE (SE l.808–980) puts 48111 with 1043 at the raid target (57); 48111's
// aura 225 (SAE l.7044–7090): at a damage taken, the holder heals itself with 33110 (the priest's done bonus, PRI l.769–817) and the
// aura jumps with one charge less to the raid member within 20 yd missing the most health (GN l.1538–1586, the whole raid).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const POM = 48113, POM_AURA = 48111, POM_HEAL = 33110, POM_VISUAL = 41637;

function mended(target: "tank" | "model" | "priest") {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.systems[0] = spellRunner(castSequence([{ spell: POM, target: l[target].id }]));
  run(l.world, 200, l.systems);
  return l;
}

test("48113 at Valdris: 48111 from her, 5 charges, 30 s, amount 1043 with her spell mods (no done bonus at the cast)", () => {
  const l = mended("tank");
  const aura = heldOf(l.tank, POM_AURA, l.priest)!;
  assert.ok(aura);
  assert.equal(aura.charges, 5);
  assert.equal(aura.until! - aura.since!, 30000);
  assert.equal(aura.amounts?.[0], 1043, "the value: 48113's effect 0 with her spell mods (none touch it: follow the data)");
});

test("a hit on Valdris: he heals himself with 33110 from her, and 48111 jumps to Teresa (most health missing within 20 yd) with 4 charges", () => {
  const l = mended("tank");
  l.model.hp = Math.trunc(l.model.maxHp / 4);
  l.model.pos = { x: 10, y: 8 };
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.tank, 0, 1000);
  const heals = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL);
  assert.equal(heals.length, 1);
  assert.equal(heals[0]!.unit, l.tank.id);
  assert.equal(heals[0]!.source, l.priest.id, "the priest is the original caster (SE l.1547–1663)");
  assert.equal(heldOf(l.tank, POM_AURA), undefined);
  const next = heldOf(l.model, POM_AURA, l.priest)!;
  assert.equal(next.charges, 4);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === POM_VISUAL && e.unit === l.tank.id && e.target === l.model.id).length, 1);
});

test("the jump never goes to the holder, nor beyond 20 yd; with no one in range the aura ends after the heal", () => {
  const l = mended("tank");
  l.model.pos = { x: 40, y: 0 };
  l.priest.pos = { x: -30, y: 0 };
  dealDamage(l.world, l.dummy, l.tank, 0, 1000);
  assert.equal(heldOf(l.tank, POM_AURA), undefined);
  assert.equal(heldOf(l.model, POM_AURA), undefined);
  assert.equal(heldOf(l.priest, POM_AURA), undefined);
});

test("five hits, five heals; the last holder's aura ends with no jump", () => {
  const l = mended("tank");
  let heals = 0;
  for (let k = 0; k < 5; k++) {
    const holder = [l.tank, l.model, l.priest].find((u) => heldOf(u, POM_AURA, l.priest))!;
    const from = l.world.events.length;
    dealDamage(l.world, l.dummy, holder, 0, 500);
    heals += eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL).length;
    l.world.time += 100;
  }
  assert.equal(heals, 5);
  assert.ok(![l.tank, l.model, l.priest].some((u) => heldOf(u, POM_AURA)));
});

test("ties go to the later member in raid order [I]: everyone at full health, the jump from Valdris goes to the last in range", () => {
  const l = mended("tank");
  l.model.hp = l.model.maxHp; l.priest.hp = l.priest.maxHp;
  l.model.pos = { x: 10, y: 5 };
  dealDamage(l.world, l.dummy, l.tank, 0, 500);
  // Raid order is unit id order: Stalorent, Valdris, Teresa. The last match among equals wins (UnitLastSearcher).
  assert.ok(heldOf(l.model, POM_AURA, l.priest));
});

test("PoM at a model: Teresa's hit by a model swing procs it (procModelVictim)", () => {
  const l = mended("model");
  const from = l.world.events.length;
  dealDamage(l.world, l.dummy, l.model, 0, 500);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === POM_HEAL && e.unit === l.model.id).length, 1);
});

test("the heal adds Twin Disciplines twice (the script's AddPct, then the spell mod in the done bonus), as AzerothCore does", () => {
  // Compare 33110's base with Twin Disciplines' rank amounts: read 47586–47590 (rank 5 on her sheet) from the sheet and check that
  // the script raised the value by AddPct(value, amount) before the done bonus. Use neverCrit for a fixed result.
  // The implementer writes the exact numbers from the data (rules: numbers follow data) and names them in the report.
});
```

The last test's body is written in Step 4, after the script reads the sheet. It must assert the value before the done bonus. If the
heal event shows only the result, record `c.amount` from a hook spy (`spellScripts` wrapper in the test), as
engine-pri-heals.test.ts does for Grace.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-mending.test.ts`
Expected: FAIL ("CheckExplicitTarget of the target flags 4 is not built" or "the proc of aura type 225 is not built").

- [ ] **Step 4: Build it**

- **cast.ts:**
  - EFFECTS_BUILT gains EFFECT 142 (TRIGGER_SPELL_WITH_VALUE). In launchTargets' TRIGGER_SPELL path, a 142 casts its trigger with
    `amounts: { 0: v, 1: v, 2: v }`, where `v` is the effect's calculated value (effectValue with spell mods: the same `damage`
    EffectTriggerSpell reads), and `originalCaster` the cast's.
  - EXPLICIT_TARGETS gains 57.
  - TARGET_REFERENCE_FLAGS' 57 keeps 0x4; TF gains `UNIT_RAID: 0x4`, and NOT_BUILT loses 0x4.
  - launchTriggerNeedsTarget (l.858–866) accepts 57 as explicit.
- **castable.ts:** the decider's explicit-target check takes UNIT_RAID: `isInRaidWith(caster, target) && isValidAssistTarget(world,
  caster, target)` (SI l.1869–1900), as clientTargets.ts pressTargetFits does (l.148).
- **friendly.ts:**

```ts
/**
 * Acore::MostHPMissingGroupInRange (GN l.1538–1586) with UnitLastSearcher: not `obj`; a player or a player's pet in its group (Group::
 * IsMember: the whole raid, GN l.1568–1569 [Fable, 6 Dec 2026, correction 2]); alive, not hostile, within `range` (IsWithinDistInMap,
 * 3D with the combat reach as the grid does); missing at least `hp` and at least the best so far (`>=`), so among equals the last in
 * raid order (unit id) wins [I]: the grid's visiting order is not modelled.
 */
export function mostHpMissingInRaid(world: World, obj: Unit, range: number, hp: number): Unit | null {
  let best: Unit | null = null, bestMissing = hp;
  for (const u of inWorld(world)) {
    if (u === obj || !u.alive || u.kind !== "player" || !isInRaidWith(obj, u) || isHostileTo(world, obj, u)) continue;
    if (!withinDist3(obj, u, range)) continue;
    const missing = u.maxHp - u.hp;
    if (missing >= bestMissing) { best = u; bestMissing = missing; }
  }
  return best;
}
```

  Use the distance check the engine already uses for IsWithinDistInMap (read castable.ts's range or area.ts's `withinDist`). Name it
  and its line in the comment. The pet case (no pets in the raid) is an error if met.
- **procs.ts:** HANDLE_NOT_BUILT loses 225; defaultProc gains its case:

```ts
    case RAID_PROC_FROM_CHARGE_WITH_VALUE: {
      // HandleRaidProcFromChargeWithValueAuraProc (SAE l.7044–7090).
      const info = spellInfo(c.spell);
      if (info.family !== 6 || !(info.familyFlags[1] & 0x20)) throw new Error(`aura ${c.spell}: aura 225 of another spell (SAE l.7054–7059) is not built`);
      const held = c.held;
      if (!held) throw new Error(`aura ${c.spell}: aura 225 as a passive is not built`);
      const value = callOf(world, c, ev).amount(e.i);
      const jumps = held.charges ?? 0; // PrepareProcToTrigger already took one (SA l.2241–2260)
      held.charges = 0; // l.7063–7067: trigger() removes it after the proc (ConsumeProcCharges SA l.2437–2470)
      const caster = world.units[held.source];
      if (jumps > 0 && caster?.alive) {
        const next = mostHpMissingInRaid(world, c.holder, effectRadius(info, e), 0);
        if (next) {
          castTriggered(world, c.holder, next, VISUAL_41637, ev.at, { triggeredBy: c.spell, originalCaster: caster.id });
          castTriggered(world, c.holder, next, c.spell, ev.at, { amounts: { 0: value }, triggeredBy: c.spell, originalCaster: caster.id });
          const moved = next.auras.find((a) => a.spell === c.spell && a.source === caster.id);
          if (moved) moved.charges = jumps;
        }
      }
      castTriggered(world, c.holder, c.holder, PRAYER_OF_MENDING_HEAL, ev.at, { amounts: { 0: value }, triggeredBy: c.spell, originalCaster: held.source });
      return;
    }
```

  - Read l.7044–7090 again before writing it. The order of the visual, the recast, SetCharges and the heal is the code's. A caster
    that is gone or dead skips the jump only. The comment names each line.
  - `effectRadius` is the radius helper cast.ts uses for areas (CalcRadius with the RADIUS spell mod); export it if needed.
  - A model holder (Teresa) casts through castTriggered, as Living Seed's holder does.
  - Check that EffectHeal's healer is the original caster in heal.ts, for 33110 cast by the holder with `originalCaster` the priest.
    If heal.ts reads the casting unit, that is the gap to fix at its source (SE l.1547–1563: `unitCaster = GetOriginalCaster()`); name
    the line.
- **priest.ts:** spell_pri_prayer_of_mending_heal, an OnEffectLaunchTarget on effect 0 that sets the effect value. Use the hook
  hooks.ts offers for a launch-target amount (the one Nourish or Death Strike's heal uses); if there is none, add `launchTarget` to
  SpellScript and call it in launchDamage before the done bonus (S l.2462 → HandleEffects LAUNCH_TARGET). The script reads the
  original caster's auras with `auraEffectAndRankOf` or common.ts `holds` (T9 2P 67201; Twin Disciplines 47586's rank; Spiritual
  Healing 14898's rank; Divine Providence 47562's rank, by GetAuraEffectOfRankedSpell, effect 0) and applies `addPct` in the code's
  order.
- **specs.ts:** KITS gains 48113 (Step 1).

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-mending.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/procs.ts src/engine/spells/friendly.ts src/engine/spells/heal.ts src/engine/spells/hooks.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts tests/engine-pri-mending.test.ts
```

---

### Task 3: Pain Suppression

**What AzerothCore does:**
- 33206: on the GCD, 40 yd, 8 s, 3 min. Effect 0 MOD_DAMAGE_PERCENT_TAKEN −40 % (misc 127) and effect 1 MOD_DISPEL_RESIST 235 +65 %, both
  at TARGET_UNIT_TARGET_ALLY 21.
- The cooldown: 180 000 × 0.8 Aspiration = 144 000 ms.
- spell_linked_spell (33206, 44416, 2): base spell_linked_spell.sql l.303; no update touches it. HandleAuraSpecificMods' type-2 link
  calls `caster->AddAura(44416, target)` (SAU l.1365–1378). 44416 has no aura effect, so Unit::AddAura creates nothing (Question 1).
- dispel.ts reads MOD_DISPEL_RESIST (l.24).

**Files:**
- Modify: `src/engine/spells/cast.ts` (AURAS_BUILT 235), `src/engine/combat.ts` (MODEL_TAKEN_AURAS 33206),
  `src/engine/character/specs.ts`, and the linked-aura path where Question 1's answer needs it
- Test: `tests/engine-pri-pain-suppression.test.ts`

- [ ] **Step 1: Read the records and the rows**

Run: `node tools/spell-dump.ts 33206 44416` and
`docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT * FROM spell_linked_spell WHERE spell_trigger IN (33206,-33206);"'`
Add 33206 to KITS; run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-pain-suppression.test.ts
// S7a2 Task 3: Pain Suppression 33206: −40 % damage taken and +65 % dispel resistance on the friend for 8 s; cooldown 144 s (Aspiration).
// Its linked 44416 (SAU l.1365–1378 AddAura) creates no aura (Unit::AddAura U l.14824–14858; SA l.242–267, l.278–280) [Question 1].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const PS = 33206, LINKED = 44416;

function suppressed(target: "tank" | "model") {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PS, target: l[target].id }]));
  run(l.world, 100, l.systems);
  return l;
}
const taken = (l: ReturnType<typeof priestLab>, unit: { id: number }, from: number) =>
  eventsOf(l.world.events.slice(from), "damage").filter((e) => e.unit === unit.id).reduce((a, e) => a + e.amount, 0);

test("on Valdris (a runner): the aura for 8 s, a module hit takes 40 % less; the cooldown 144 s", () => {
  const l = suppressed("tank");
  const aura = heldOf(l.tank, PS, l.priest)!;
  assert.equal(aura.until! - aura.since!, 8000);
  assert.equal(casterState(l.priest)!.cooldowns[PS], aura.since! + 144_000);
  // Compare with the same hit after the aura (hit at the same armour; a spell hit of the dummy's school avoids armour if there is one).
  const a = l.world.events.length; dealDamage(l.world, l.dummy, l.tank, 0, 10_000); const during = taken(l, l.tank, a);
  run(l.world, 8100, l.systems);
  const b = l.world.events.length; dealDamage(l.world, l.dummy, l.tank, 0, 10_000); const after = taken(l, l.tank, b);
  assert.ok(Math.abs(during / after - 0.6) < 0.01, `${during} / ${after}`);
});

test("on Teresa (a model): takenModifier reads it (MODEL_TAKEN_AURAS)", () => {
  const l = suppressed("model");
  const a = l.world.events.length; dealDamage(l.world, l.dummy, l.model, 0, 10_000);
  assert.equal(taken(l, l.model, a), Math.round(10_000 * 0.6 * l.model.sheet!.physicalTaken));
});

test("44416 makes no aura and moves no threat (AzerothCore as written) [Question 1]", () => {
  const l = suppressed("tank");
  assert.equal(heldOf(l.tank, LINKED), undefined);
  // Threat on the dummy unchanged by the cast: compare the dummy's threat list for Valdris before and after (read it as the
  // threat tests do, combat.ts threatOf or the dummy's list).
});
```

Write the threat assertion with the threat reader the engine has (grep `export function threatOf\|threatList` in src/engine).

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-pain-suppression.test.ts`
Expected: FAIL (aura 235 not in AURAS_BUILT; or checkNoRunnerAura on the model).

- [ ] **Step 4: Build it**

- **Question 1 is answered: follow AzerothCore** [Fable, 6 Dec 2026]. The linked-spell path (`applyAuraLinks`, auras.ts) gets the
  AddAura rule. A type-2 link whose spell has no aura effect creates nothing (U l.14824–14860, SA l.242–282); comment it. If
  applyAuraLinks today throws or casts for such a spell, that is the change. 44416 needs no record beyond its effects; export it if
  checkKit asks. The test pins that the tank's threat is unchanged by a Pain Suppression on it, and runner.ts's open points record
  "44416's -5 % threat does nothing in AzerothCore; open against Rising Gods; S7b reads it".
- cast.ts AURAS_BUILT gains 235 (MOD_DISPEL_RESIST); dispel.ts reads it.
- combat.ts MODEL_TAKEN_AURAS (l.325) gains 33206, with a comment: "Pain Suppression (S7a2): AddPct of its held −40 % in takenModifier,
  as Divine Guardian".
- The runner's taken path reads MOD_DAMAGE_PERCENT_TAKEN already (damage.ts damageTaken); check it, and name the line.

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-pain-suppression.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/cast.ts src/engine/spells/auras.ts src/engine/combat.ts src/engine/character/specs.ts tests/engine-pri-pain-suppression.test.ts
```

---

### Task 4: Power Infusion (aura 72)

**What AzerothCore does:**
- 10060: no GCD, 30 yd, 15 s, 2 min. Effect 0 MOD_CASTING_SPEED_NOT_STACK 65 +20 %; effect 1 MOD_POWER_COST_SCHOOL_PCT 72 −20 % (misc 126,
  the magic schools); both at 21; procFlags 0.
- The cooldown: 120 000 × 0.8 = 96 000 ms.
- HandleModPowerCostPCT (SAE l.5108–5118): UNIT_FIELD_POWER_COST_MULTIPLIER per school, read by SpellInfo::CalcPowerCost; damage.ts
  powerCostOf applies it (l.415).
- Spell group 1122 with Heroism and Bloodlust, rule 3: the highest haste wins (stacking.ts).

**Files:**
- Modify: `src/engine/spells/cast.ts` (AURAS_BUILT 72), `src/engine/character/specs.ts`
- Test: `tests/engine-pri-power-infusion.test.ts`

- [ ] **Step 1: Read the record**

Run: `node tools/spell-dump.ts 10060`. Add 10060 to KITS; run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-power-infusion.test.ts
// S7a2 Task 4: Power Infusion 10060: +20 % casting speed, −20 % mana cost of magic spells (aura 72, SAE l.5108–5118, damage.ts
// powerCostOf), 15 s, cooldown 96 s; off the GCD.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { castSpeedOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const PI = 10060, GREATER_HEAL = 48063;

test("on herself: the aura 15 s; casting speed ÷ 1.2; Greater Heal's cost × 0.8; the cooldown 96 s; no GCD", () => {
  const l = priestLab(() => null, { enable: true });
  const speed = castSpeedOf(l.priest);
  const cost = powerCostOf(l.priest, spellInfo(GREATER_HEAL), { spell: GREATER_HEAL, applied: [] });
  l.systems[0] = spellRunner(castSequence([{ spell: PI, target: l.priest.id }]));
  run(l.world, 50, l.systems);
  const aura = heldOf(l.priest, PI, l.priest)!;
  assert.equal(aura.until! - aura.since!, 15000);
  assert.equal(casterState(l.priest)!.cooldowns[PI], aura.since! + 96_000);
  assert.equal(casterState(l.priest)!.gcd[spellInfo(PI).cast.gcdCategory] ?? 0, 0);
  assert.ok(Math.abs(castSpeedOf(l.priest) - speed / 1.2) < 1e-6);
  assert.equal(powerCostOf(l.priest, spellInfo(GREATER_HEAL), { spell: GREATER_HEAL, applied: [] }), Math.trunc(cost * 0.8));
});

test("on Valdris (a runner): the aura on him, no change to his runic power costs (misc 126: the magic schools only)", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.systems[0] = spellRunner(castSequence([{ spell: PI, target: l.tank.id }]));
  run(l.world, 50, l.systems);
  assert.ok(heldOf(l.tank, PI, l.priest));
});
```

The cost line: CalcPowerCost's order is (base + mods) × the multiplier; follow powerCostOf's own rounding, and fix the expectation
from it ("numbers follow data").

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-power-infusion.test.ts`
Expected: FAIL ("aura type 72 is not built").

- [ ] **Step 4: Build it**

- cast.ts AURAS_BUILT gains AURA.MOD_POWER_COST_SCHOOL_PCT, with the comment "read by damage.ts powerCostOf (SAE l.5108–5118)".
- Per Question 2's answer, an applyAura of 10060 on a model is held and inert: no error. Tests:
  - the aura is held on the model (Teresa) after the cast;
  - spell group 1122 holds against Heroism on the model as on a runner (the test raid with a shaman from S5b);
  - the model's output over 10 s is unchanged by it (same damage events with and without the aura, same seed).
  - the cost test: Power Infusion's -20 % reaches a Holy heal through aura 72's school mask.
  Add "Power Infusion on a model is held but inert: a model's output does not read haste or costs (S5 Q3) [Fable, 6 Dec 2026]"
  to runner.ts's open points.

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-power-infusion.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/cast.ts src/engine/combat.ts src/engine/character/specs.ts tests/engine-pri-power-infusion.test.ts
```

---

### Task 5: Inner Focus

**What AzerothCore does:**
- 14751: no GCD, endless (duration −1), procFlags 0x15550, 1 charge. Effect 0 ADD_PCT_MODIFIER SPELLMOD_COST (14) −100 %; effect 1
  ADD_FLAT_MODIFIER SPELLMOD_CRITICAL_CHANCE (7) +25.
- Its spell_proc row was inserted at 2026_02_20_07 l.7–9 and deleted at 2026_02_23_06 l.10 ("now auto-generated with
  PROC_ATTR_REQ_SPELLMOD"). So it takes the generated entry (data.ts generatedProcEntry, SM l.2298–2310): one charge, consumed by the
  next spell the mods touch (procs.ts REQ_SPELLMOD, as the druid's Clearcasting).
- SPELL_ATTR0_COOLDOWN_ON_EVENT: the differences list, item 7. The cooldown: 180 000 × 0.8 = 144 000 ms from the aura's removal.

**Files:**
- Modify: `src/engine/spells/cast.ts` (launch: no cooldown for COOLDOWN_ON_EVENT; the endless cooldown at the aura's apply and the real
  one at its removal), `src/engine/character/specs.ts`
- Test: `tests/engine-pri-inner-focus.test.ts`

- [ ] **Step 1: Read the record and the generated entry**

Run: `node tools/spell-dump.ts 14751` and `node -e "const c=require('./src/generated/characters.json');console.log(c.spellProc[14751])"`
(after adding 14751 to KITS and running `node tools/character-data.ts`).
Expected: no row; `procOf(14751)` gives the generated entry with REQ_SPELLMOD.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-inner-focus.test.ts
// S7a2 Task 5: Inner Focus 14751: the next spell costs nothing and has +25 % crit; the charge goes with it (generated proc entry with
// PROC_ATTR_REQ_SPELLMOD, SM l.2298–2310). Its cooldown starts at the aura's removal (SPELL_ATTR0_COOLDOWN_ON_EVENT: SAU l.458–469,
// l.494–528; S l.4537–4542): 144 s with Aspiration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const INNER_FOCUS = 14751, FLASH_HEAL = 48071;

test("Inner Focus, then Flash Heal: Flash Heal costs nothing and takes the charge; the cooldown starts then, 144 s", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: INNER_FOCUS, target: l.priest.id }, { spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 1, l.systems);
  assert.ok(heldOf(l.priest, INNER_FOCUS));
  assert.equal(casterState(l.priest)!.cooldowns[INNER_FOCUS], Infinity, "endless while the aura is held (SAU l.458–469)");
  const from = l.world.events.length;
  run(l.world, 3000, l.systems);
  const power = eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.priest.id && e.spell === FLASH_HEAL);
  assert.equal(power.length, 0, "no mana spent");
  const gone = eventsOf(l.world.events.slice(from), "aura").find((e) => e.spell === INNER_FOCUS && !e.on)!;
  assert.ok(gone);
  assert.equal(casterState(l.priest)!.cooldowns[INNER_FOCUS], gone.t + 144_000);
});

test("Flash Heal under Inner Focus has +25 % crit chance (SPELLMOD_CRITICAL_CHANCE through rolls.ts)", () => {
  // Read the crit chance the cast used: rolls.ts critDoneChance with the ctx after applying the mods; compare with and without.
  // Write it with the reader rolls.ts exports (name it in the report).
});
```

Write the second test's body with rolls.ts's exported chance function. If it reads the ctx's applied mods, build a ctx through
`applyModF` as engine-pri-heals.test.ts does.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-inner-focus.test.ts`
Expected: FAIL (the cooldown is set at the cast, or never Infinity).

- [ ] **Step 4: Build it**

- cast.ts launch (l.916–917) and castTriggered: no `state.cooldowns[id]` for a spell with COOLDOWN_ON_EVENT (S l.4537–4542).
- The aura's apply and removal, for a runner caster:
  - at the aura's creation (auras.ts applyAura, when created), `casterState(caster).cooldowns[id] = Infinity` (SAU l.458–469:
    AddSpellAndCategoryCooldowns with the infinite cooldown);
  - at its removal (an `auraHooks.removed` listener, which S7a1 Task 6 built), `cooldowns[id] = at + cooldownOf(caster, spell)` with
    the COOLDOWN spell mod and no ctx (SAU l.494–501, l.522–528; P l.11309–11320 → AddSpellAndCategoryCooldowns).
  - A caster without casterState is an error.
- startChannel's throw for COOLDOWN_ON_EVENT (l.887) stays.
- canCast must refuse 14751 while `cooldowns[14751]` is Infinity; check that castable.ts's cooldown test handles Infinity.
- KITS gains 14751 (Step 1).

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-inner-focus.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/cast.ts src/engine/spells/auras.ts src/engine/spells/specificMods.ts src/engine/spells/castable.ts src/engine/character/specs.ts tests/engine-pri-inner-focus.test.ts
```

---

### Task 6: Divine Hymn

**What AzerothCore does:**
- 64843: an 8 s channel on the GCD, 8 min; effect 0 PERIODIC_TRIGGER_SPELL at 1, every 2000 ms, of 64844; effect 1 DUMMY bp 3;
  AttributesEx5 0x2000 (haste, no initial tick): four ticks; ChannelInterruptFlags 0x7c2c.
- 64844: effect 0 HEAL 3024 + 1d319 and effect 1 MOD_HEALING_PCT 118 +10 % for 8 s, both at TARGET_SRC_CASTER 22 with
  TARGET_UNIT_SRC_AREA_ALLY 30, radius 40. SIC l.1228–1233 sets DmgClass MAGIC and SpellLevel 0.
- spell_pri_divine_hymn (PRI l.239–261), OnObjectAreaTargetSelect on EFFECT_ALL, TARGET_UNIT_SRC_AREA_ALLY:
  - removes those not in her raid (RaidCheck, GN l.1750–1762);
  - with more than 3 left, sorts by health percent ascending (HealthPctOrderPred, Unit.h l.2315–2327: std::list::sort, stable) and keeps
    3.
- Both effects share one selection (same pair and radius, S l.995–1007), so one filter.

**Files:**
- Modify: `src/engine/spells/cast.ts` (the 22/30 kind "allyCasterArea" with a shared selection; 22 and 30 in the object-type sets;
  cast.ts l.1567–1568), `src/engine/spells/scripts/priest.ts`, `src/engine/spells/scripts/casts.ts`, `tools/character-data.ts` (the
  64844 correction), `src/engine/character/specs.ts`
- Test: `tests/engine-pri-divine-hymn.test.ts`

- [ ] **Step 1: Read the records and the correction**

Run: `node tools/spell-dump.ts 64843 64844`. Check that tools/character-data.ts's CORRECTIONS (l.703 on) has SIC l.1228–1233 for 64844;
add it if not. Add 64843 to KITS; run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-divine-hymn.test.ts
// S7a2 Task 6: Divine Hymn 64843: four ticks of 64844 at 2 s (hasted), each healing the 3 raid members with the lowest health percent
// within 40 yd (spell_pri_divine_hymn PRI l.239–261) and giving them +10 % healing taken for 8 s.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addUnit } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { HUMAN, heldOf, priestLab } from "./priest-helpers.ts";

const HYMN = 64843, HYMN_TICK = 64844;

function hymnLab() {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  const s = sheetOf({ cls: "warrior", role: "melee", race: HUMAN, icc: false, enhancements: false });
  const fourth = addUnit(l.world, { kind: "player", name: "Kord", cls: "warrior", role: "melee", pos: { x: 2, y: 2 }, facing: 0, maxHp: s.maxHealth, sheet: s, group: 0 });
  l.priest.hp = Math.trunc(l.priest.maxHp * 0.9);
  l.tank.hp = Math.trunc(l.tank.maxHp * 0.3);
  l.model.hp = Math.trunc(l.model.maxHp * 0.5);
  fourth.hp = Math.trunc(fourth.maxHp * 0.6);
  l.systems[0] = spellRunner(castSequence([{ spell: HYMN, target: l.priest.id }]));
  return { ...l, fourth };
}

test("four ticks; each heals the three lowest by health percent (Valdris, Teresa, Kord), not her at 90 %", () => {
  const l = hymnLab();
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  const first = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HYMN_TICK);
  assert.deepEqual(first.map((e) => e.unit).sort(), [l.tank.id, l.model.id, l.fourth.id].sort());
  run(l.world, 8000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === HYMN_TICK).length, 4);
});

test("the healed hold 64844's +10 % healing taken from her for 8 s", () => {
  const l = hymnLab();
  run(l.world, 100, l.systems);
  for (const u of [l.tank, l.model, l.fourth]) assert.ok(heldOf(u, HYMN_TICK, l.priest), u.name);
  assert.equal(heldOf(l.priest, HYMN_TICK), undefined);
});

test("three or fewer in range: all of them, no sort", () => {
  const l = hymnLab();
  l.fourth.pos = { x: 60, y: 0 };
  l.priest.pos = { x: 0, y: 0 };
  const from = l.world.events.length;
  run(l.world, 100, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HYMN_TICK).length, 3, "her, Valdris, Teresa");
});
```

Check the first tick's time: no EXTRA_INITIAL_PERIOD, so the first tick is one amplitude after the channel's start. 2100 ms covers it
with no haste. If her premade's haste makes the amplitude shorter, keep 2100: it still covers one tick only. If it covers more, assert
on the first tick's events, by time.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-divine-hymn.test.ts`
Expected: FAIL ("implicit targets 22/30 … are not built" or "the object type of implicit target 22").

- [ ] **Step 4: Build it**

- cast.ts:
  - `isAllyAreaAtCaster` (l.328) also takes every effect at 22/30, with a comment: SelectImplicitAreaTargets with the SRC reference,
    the centre the caster (S l.1393–1401; TARGET_SRC_CASTER sets the source at the caster, S l.1431). Check the moving caster's leeway
    (l.1393–1401) and build it, or throw where it applies: Divine Hymn is a channel, and moving cancels it.
  - targetKind's ally-area branch (l.618–625): build effects that share one target pair and radius as one selection. A spell whose
    effects all share it (64844) selects once, runs the script's area filter once, and every effect takes that list (S l.995–1007).
    A mix stays an error.
  - DEST_OBJECT_TARGETS (l.1568) gains 22, with a comment: TARGET_SRC_CASTER, object type SRC, provides no unit (SI l.234;
    GetProvidedTargetMask SI l.573–576). UNIT_OBJECT_TARGETS gains 30 (SI l.242).
- priest.ts:

```ts
// 64844 - Divine Hymn (spell_pri_divine_hymn PRI l.239–261): OnObjectAreaTargetSelect, EFFECT_ALL, TARGET_UNIT_SRC_AREA_ALLY.
spellScripts["spell_pri_divine_hymn"] = {
  areaTargets: (c, targets) => {
    const kept = targets.filter((u) => isInRaidWith(c.caster, u)); // RaidCheck(GetCaster(), false) removes the others (GN l.1750–1762)
    if (kept.length <= 3) return kept;
    // HealthPctOrderPred ascending (Unit.h l.2315–2327) with std::list::sort, stable: equals keep the selection's order.
    return stableSort(kept, (a, b) => f(a.hp / a.maxHp) - f(b.hp / b.maxHp)).slice(0, 3);
  },
};
```

  - Use the `areaTargets` hook's real signature from hooks.ts. The selection's order is the area search's (unit id order in the engine:
    the grid's order is not modelled [I]).
  - Compare with floats as the code does: `float(GetHealth()) / float(GetMaxHealth())`, so `Math.fround` each part.
- AURAS_BUILT: MOD_HEALING_PCT 118, if missing. Check that a model holder's heals taken read it (heal.ts's taken side for a model
  target). If not, build it there with the citation of SpellHealingBonusTaken (U, the MOD_HEALING_PCT line), or name the gap and report
  NEEDS_CONTEXT.
- KITS gains 64843 (Step 1).

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-divine-hymn.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. The shared ally-area selection touches the T10 druid 4P's 70691 and Wild Growth: their
tests must pass unchanged.

- [ ] **Step 6: Stage**

```bash
git add src/engine/spells/cast.ts src/engine/spells/heal.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts tools/character-data.ts src/engine/character/specs.ts tests/engine-pri-divine-hymn.test.ts
```

---

### Task 7: Hymn of Hope [Fable, 6 Dec 2026, Q4]

**What AzerothCore does:**
- 64901: an 8 s channel on the GCD, 6 min, no cost; effect 0 PERIODIC_TRIGGER_SPELL every 2000 ms of 64904; haste only.
- 64904 after SIC l.1215–1226 (the differences list, item 6):
  - effect 0 empty;
  - effect 1 MOD_INCREASE_ENERGY_PERCENT 132 +20 % (misc 0, mana) at 22/30, 8 s;
  - effect 2 ENERGIZE_PCT 137 3 % at 30.
- spell_pri_hymn_of_hope (PRI l.338–368), EFFECT_ALL, TARGET_UNIT_SRC_AREA_ALLY:
  - removes non-mana units (PowerCheck(POWER_MANA, false), GN l.1736–1748); model units count as holding no mana [I] [Q4];
  - removes those outside her raid (RaidCheck);
  - with more than 3 left, keeps the 3 lowest by mana percent (PowerPctOrderPred, Unit.h l.2288–2300; a zero maximum counts 0).
- Effects 1 and 2 have different target pairs, so two selections, each filtered by the script (S l.995–1007). Effect 2's centre is
  the source effect 1 set (S l.1393–1401) [I: read SelectImplicitAreaTargets' SRC case and confirm].
- HandleAuraModIncreaseEnergyPercent (SAE l.4554–4580): the maximum mana × 1.2 at TOTAL_PCT; the current mana stays (SetMaxPower only
  cuts, U l.12183–12184).

**Files:**
- Modify: `tools/character-data.ts` (the 64904 correction), `src/engine/spells/cast.ts` (AURAS_BUILT 132; a TargetA 30 with no TargetB
  in the ally-area kind), `src/engine/character/held.ts` and `sheet.ts` (MOD_INCREASE_ENERGY_PERCENT of mana held: the maximum mana),
  `src/engine/spells/scripts/priest.ts`, `src/engine/spells/scripts/casts.ts`, `src/engine/character/specs.ts`
- Test: `tests/engine-pri-hymn-of-hope.test.ts`

- [ ] **Step 1: Read the record and write the correction**

Run: `node tools/spell-dump.ts 64901 64904`. Add SIC l.1215–1226 to tools/character-data.ts's CORRECTIONS. Check that the exporter keeps
an empty effect 0 out of `effects` (or with effect 0, which every reader skips): read how other corrections clear an effect. Add 64901
to KITS; run `node tools/character-data.ts`; run `node tools/spell-dump.ts 64904` again: it shows the raw DBC, so read the record from
characters.json instead.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-hymn-of-hope.test.ts
// S7a2 Task 7: Hymn of Hope 64901 [Fable, 6 Dec 2026, Q4]: four ticks of 64904 (SIC l.1215–1226): 3 % of maximum mana and +20 % maximum
// mana for 8 s (SAE l.4554–4580) to the 3 raid members with mana and the lowest mana percent (PRI l.338–368); models hold no mana [I].
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const HYMN = 64901, HYMN_TICK = 64904;

test("on her alone (the only runner with mana in the lab): +3 % mana a tick, four ticks; her maximum mana × 1.2 while held", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  l.priest.power = Math.trunc(l.priest.maxPower! / 2);
  const max = l.priest.maxPower!;
  l.systems[0] = spellRunner(castSequence([{ spell: HYMN, target: l.priest.id }]));
  const from = l.world.events.length;
  run(l.world, 2100, l.systems);
  assert.ok(heldOf(l.priest, HYMN_TICK, l.priest));
  assert.equal(l.priest.maxPower, Math.trunc(max * 1.2), "follow the sheet's rounding (TOTAL_PCT)");
  run(l.world, 8000, l.systems);
  const gains = eventsOf(l.world.events.slice(from), "power").filter((e) => e.spell === HYMN_TICK && e.unit === l.priest.id);
  assert.equal(gains.length, 4);
  assert.equal(heldOf(l.tank, HYMN_TICK), undefined, "Valdris runs on runic power (PowerCheck)");
  assert.equal(heldOf(l.model, HYMN_TICK), undefined, "Teresa, a model, holds no mana [I]");
});

test("after 8 s her maximum mana is back; her mana is cut to it if above", () => {
  const l = priestLab(() => null, { enable: true });
  const max = l.priest.maxPower!;
  l.systems[0] = spellRunner(castSequence([{ spell: HYMN, target: l.priest.id }]));
  run(l.world, 20_000, l.systems);
  assert.equal(l.priest.maxPower, max);
  assert.ok(l.priest.power! <= max);
});
```

Each ENERGIZE_PCT tick is 3 % of the maximum at that moment, the raised one after the first tick's aura. Assert the amounts only if
the order of effects 1 and 2 in the tick is read from the code (S l.995–1007 and the effect order): which comes first decides whether the
first 3 % is of the raised maximum.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-hymn-of-hope.test.ts`
Expected: FAIL.

- [ ] **Step 4: Build it**

- cast.ts: AURAS_BUILT gains 132. The ally-area kind takes an effect at 30 with no TargetB beside a 22/30 effect: its own selection with
  the same centre. The script filter runs for each selection.
- held.ts: HELD gains MOD_INCREASE_ENERGY_PERCENT for misc 0 (mana). sheet.ts: maxMana's TOTAL_PCT multiplies by each held amount
  (UNIT_MOD_POWER_START + POWER_MANA, StatSystem's UpdateMaxPower). SWAPPED holds maxMana already. refreshHeld cuts the mana to a
  lower maximum (held.ts l.71–74).
- priest.ts:

```ts
// 64904 - Hymn of Hope (spell_pri_hymn_of_hope PRI l.338–368): OnObjectAreaTargetSelect, EFFECT_ALL, TARGET_UNIT_SRC_AREA_ALLY.
spellScripts["spell_pri_hymn_of_hope"] = {
  areaTargets: (c, targets) => {
    // PowerCheck(POWER_MANA, false) (GN l.1736–1748): a runner whose power type is mana; a model holds no mana [I] [Fable, 6 Dec 2026, Q4].
    const kept = targets.filter((u) => casterState(u)?.powerType === POWER.MANA && isInRaidWith(c.caster, u));
    if (kept.length <= 3) return kept;
    // PowerPctOrderPred(POWER_MANA) ascending (Unit.h l.2288–2300), stable.
    const pct = (u: Unit) => (u.maxPower ? f(f(u.power ?? 0) / f(u.maxPower)) : 0);
    return stableSort(kept, (a, b) => pct(a) - pct(b)).slice(0, 3);
  },
};
```

- KITS gains 64901 (Step 1).

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-hymn-of-hope.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add tools/character-data.ts src/engine/spells/cast.ts src/engine/character/held.ts src/engine/character/sheet.ts src/engine/spells/scripts/priest.ts src/engine/spells/scripts/casts.ts src/engine/character/specs.ts tests/engine-pri-hymn-of-hope.test.ts
```

---

### Task 8: Dispel Magic and Abolish Disease

**What AzerothCore does:**
- Dispel Magic 988: at TARGET_UNIT_TARGET_ANY 25 (30 yd friend, 40 enemy), on the GCD; DISPEL of DISPEL_MAGIC (misc 1), 2 auras.
  Harmful ones from a friend, beneficial ones from an enemy (Spell::EffectDispel SE l.2721 on). With none,
  SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330). dispel.ts builds both (S3a2).
- Abolish Disease 552: 40 yd, on the GCD, 12 s; effect 0 PERIODIC_TRIGGER_SPELL every 3000 ms of 10872 (DISPEL of DISPEL_DISEASE at
  21); effect 1 DISPEL of DISPEL_DISEASE, 1, at once.
- A boss module's disease (Frost Fever 67767, dispel 3) is removed whole with "enemySpell" (dispel.ts dispelOf, bosses/casts.ts
  MODULE_CASTS l.34). A module's magic aura is an error (its positivity).

**Files:**
- Modify: `src/engine/character/specs.ts`; `src/engine/spells/dispel.ts` only if a test finds a gap
- Test: `tests/engine-pri-cures.test.ts`

- [ ] **Step 1: Read the records**

Run: `node tools/spell-dump.ts 988 552 10872`. Add 988 and 552 to KITS; run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-cures.test.ts
// S7a2 Task 8: Dispel Magic 988 (2 magic auras: harmful from a friend, beneficial from an enemy) and Abolish Disease 552 (1 disease at once,
// then one every 3 s for 12 s through 10872).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { unitRng } from "../src/engine/rng.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const DISPEL_MAGIC = 988, ABOLISH = 552, ABOLISH_TICK = 10872, FROST_FEVER = 67767;

test("Abolish Disease on Teresa removes a module's Frost Fever at once (dispel.ts: whole, enemySpell)", () => {
  const l = priestLab(() => null, { enable: true });
  addAura(l.world, l.model, FROST_FEVER, 15000, l.dummy);
  l.systems[0] = spellRunner(castSequence([{ spell: ABOLISH, target: l.model.id }]));
  run(l.world, 50, l.systems);
  assert.ok(!l.model.auras.some((a) => a.spell === FROST_FEVER));
  assert.ok(heldOf(l.model, ABOLISH, l.priest), "the periodic aura stays its 12 s");
});

test("Abolish Disease's 10872 removes a disease that comes after: at the next 3 s tick", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: ABOLISH, target: l.model.id }]));
  run(l.world, 50, l.systems);
  addAura(l.world, l.model, FROST_FEVER, 15000, l.dummy);
  const from = l.world.events.length;
  run(l.world, 3100, l.systems);
  assert.ok(!l.model.auras.some((a) => a.spell === FROST_FEVER));
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === ABOLISH_TICK).length, 1);
});

test("Dispel Magic at the dummy with no magic buff: refused, nothing to dispel; no GCD taken", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(castSequence([{ spell: DISPEL_MAGIC, target: l.dummy.id }]));
  const from = l.world.events.length;
  run(l.world, 100, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === DISPEL_MAGIC).length, 0);
});

test("Dispel Magic on Valdris removes a harmful magic runner aura from the dummy's side", () => {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  // A harmful magic aura with a record: pick an exported spell with dispel 1 and a negative aura (for example Chains of Ice 45524 if
  // exported). Apply it with applyAura from the dummy, name the spell in the report.
  const harmful = 45524;
  applyAura(l.world, l.dummy, l.tank, spellInfo(harmful), l.world.time, unitRng(l.world, l.dummy));
  l.systems[0] = spellRunner(castSequence([{ spell: DISPEL_MAGIC, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  assert.equal(heldOf(l.tank, harmful), undefined);
});
```

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-cures.test.ts`
Expected: FAIL (the kit spells are not built in checkKit, or not exported before Step 1).

- [ ] **Step 4: Build what fails**

Most of this is S3a2's dispel.ts. Build only what a test shows missing, at its source, with citations. Note in the report what was
already there.

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-cures.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/character/specs.ts src/engine/spells/dispel.ts tests/engine-pri-cures.test.ts
```

---

### Task 9: The Frost Fever fix [Fable, 6 Dec 2026, Q11; correction 11]

**The fault:** EVENT_FROST_FEVER (bosses/deathwhisper/script.ts l.591–599) adds the aura through combat.ts `addAura`, which merges by
spell regardless of source (combat.ts l.559–566). The ticks come from the cultist's own `ai.dots` list (l.652–658) and ignore the aura,
so a dispelled Frost Fever keeps ticking.

**What AzerothCore does:**
- 67767 (heroic 67933) is a periodic aura: PERIODIC_DAMAGE every 3000 ms, 15 s; family 0, dispel 3 (disease). Its removal ends its
  ticks.
- Aura::CanStackWith (SA l.2061–2155): the same spell from different casters stacks when a non-area effect is PERIODIC_DAMAGE
  (l.2122–2151). Two cultists' Frost Fevers on one target are two auras, each ticking for its own caster. The same cultist's refreshes
  his own.

**The fix** keeps the ticks' timing identical, so the sims stay identical:
- combat.ts gains `addAuraFrom(world, unit, spell, durationMs, source)`: as `addAura`, but it finds and refreshes only the aura
  of `source`, and adds a new one beside another source's. `addAura` stays as it is for every other caller (Marrowgar's included).
- EVENT_FROST_FEVER calls `addAuraFrom`.
- A tick needs the target to hold that cultist's 67767: `target.auras.some((a) => a.spell === S.frostFever && a.source === unit.id)`.
  If it does not, the dot entry is dropped.
- The 5th tick at `until` still sees the aura: scenario.ts runs the module's AI before the runner and expireAuras (scenario.ts l.89),
  so the aura that ends at `until` is still held when its last tick comes. Comment it.

**Files:**
- Modify: `src/engine/combat.ts`, `src/engine/bosses/deathwhisper/script.ts`
- Test: `tests/engine-deathwhisper-frost-fever.test.ts`

- [ ] **Step 1: The sims before the change**

Run the sims in the working tree before changing anything in this task. Tasks 1–8 do not touch the fights, so this is the base.
Do not stash or reset. Save the outputs in the scratchpad:

```bash
node tools/sim.ts --dps --playbook server/playbooks/deathwhisper.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42 > <scratchpad>/dw-before.txt
node tools/sim.ts --dps --playbook server/playbooks/marrowgar.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42 > <scratchpad>/mg-before.txt
```

Check the playbook file names under `server/playbooks/` and use the S7a1 night report's command if it differs.

- [ ] **Step 2: Write the failing tests**

Build the test world as the existing Deathwhisper module tests do: grep `tests/` for `deathwhisper` and reuse their helper that spawns
an adherent and runs its AI. Then:

```ts
// tests/engine-deathwhisper-frost-fever.test.ts
// S7a2 Task 9: Frost Fever 67767 as the server holds it (SA l.2061–2155): one aura per cultist on a target, refreshed by its own caster;
// a tick needs that cultist's aura, so a cure ends its ticks [Fable, 6 Dec 2026, Q11; correction 11].
import { test } from "node:test";
import assert from "node:assert/strict";
import { addAura, addAuraFrom } from "../src/engine/combat.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
// … the Deathwhisper test helper (spawn two adherents beside one player; their AI with Frost Fever's timer forced to fire)

test("addAuraFrom: a second source adds a second aura; the same source refreshes its own", () => {
  // two adherents A and B; addAuraFrom(world, p, 67767, 15000, A) twice and once from B:
  // p.auras.filter(a => a.spell === 67767) has length 2, one per source; A's until moved to the later call.
});

test("addAura (unchanged): still merges by spell, for Marrowgar and the other callers", () => {
  // addAura twice from two sources: one aura, the first source kept, the until moved.
});

test("a cured Frost Fever stops ticking: removing A's aura ends A's ticks; B's keep theirs", () => {
  // both cultists cast it; run 3.1 s: two ticks (one each); remove A's aura (removeAuraEntry with "enemySpell" as dispel.ts does);
  // run 3 s more: one tick, B's.
});

test("five ticks over 15 s, the last at the aura's end, as before the fix", () => {
  // one cultist; the damage events of 67767 at t+3000 … t+15000: five.
});
```

The test bodies use the real helper's names: write them out fully when you have them. The rule each test checks is fixed above.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-deathwhisper-frost-fever.test.ts`
Expected: FAIL (`addAuraFrom` missing).

- [ ] **Step 4: Build it**

```ts
// combat.ts, beside addAura
/**
 * A module's aura of one caster (Aura::CanStackWith SA l.2061–2155: the same spell from another caster with a non-area PERIODIC_DAMAGE
 * effect stacks, l.2122–2151): refreshes `source`'s own, else adds one beside the others' (S7a2 Task 9, Frost Fever).
 */
export function addAuraFrom(world: World, unit: Unit, spell: number, durationMs: number, source: Unit): void {
  const existing = unit.auras.find((aura) => aura.spell === spell && aura.source === source.id);
  if (existing) existing.until = world.time + durationMs;
  else {
    unit.auras.push({ spell, until: world.time + durationMs, source: source.id });
    emit(world, { e: "aura", unit: unit.id, spell, on: true, source: source.id });
  }
}
```

script.ts:

```ts
    case EVENT_FROST_FEVER: // l.830–833
      if (target) {
        emit(world, { e: "spell", unit: unit.id, spell: S.frostFever, target: target.id });
        // One aura per cultist (combat.ts addAuraFrom; SA l.2122–2151).
        addAuraFrom(world, target, S.frostFever, 15000, unit);
        …
```

and in cultistsAI's tick loop:

```ts
      const target = world.units[d.target]!;
      // The tick is the aura's (HandlePeriodicDamageAurasTick): a cured or gone aura ticks no more. The aura's last tick at `until`
      // still finds it: the module's AI runs before expireAuras (scenario.ts l.89).
      if (!target.auras.some((a) => a.spell === S.frostFever && a.source === unit.id)) { d.until = -1; continue; }
      if (target.alive) dealDamage(world, unit, target, S.frostFever, roll(world, S.frostFever));
```

Keep the filter `ai.dots = ai.dots.filter((d) => d.until > world.time)` after it, so the dropped entry goes.

- [ ] **Step 5: Run the tests, then everything, then the sims after**

Run: `node --test tests/engine-deathwhisper-frost-fever.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.
Then run the two sim commands of Step 1 in the working tree, into `dw-after.txt` and `mg-after.txt`, and
`diff <scratchpad>/dw-before.txt <scratchpad>/dw-after.txt && diff <scratchpad>/mg-before.txt <scratchpad>/mg-after.txt`.
Expected: no difference. If two cultists' Frost Fevers on one player now make a second aura event and the sim's output shows it,
stop and report NEEDS_CONTEXT with the first difference: Fable decides whether that is the fix's intended change.

- [ ] **Step 6: Stage**

```bash
git add src/engine/combat.ts src/engine/bosses/deathwhisper/script.ts tests/engine-deathwhisper-frost-fever.test.ts
```

---

### Task 10: Inner Fire as a held aura [Fable, 6 Dec 2026, Q5]

**What AzerothCore does:**
- 48168: 30 min; effect 0 MOD_RESISTANCE 22 +2440 (misc 1, armour); effect 1 MOD_HEALING_DONE 135 +120 (misc 127); effect 2
  MOD_DAMAGE_DONE 13 +120 (misc 126). 20 charges; procFlags 0x2a8 (melee and ranged hits taken).
- Improved Inner Fire 3 (14771): +45 % ALL_EFFECTS, +12 charges (SPELLMOD_CHARGES): 32 charges.
- spell_proc −588: base l.244, deleted at 2026_02_18_01 l.1297, final at l.1314: SpellTypeMask 1 (damage), SpellPhaseMask 0, so the DBC's
  procFlags (characters.json 48168: typeMask 1). Rank chain 588 … 48168 (spell_ranks l.84 … l.2737).
- HandleAuraModResistance (SAE l.4127–4143): UNIT_MOD_RESISTANCE_START + school, TOTAL_VALUE; for the armour, the player's armour.

**The engine:**
- SPECS["priest:healer"] gains `held: [48168]`: "the self buffs a runner holds as an aura from the build" (ours). `self` keeps 48168,
  so a model priest's sheet holds it as today.
- `CharacterInput.runner?: true`: sheetOf leaves `SPECS[key].held` out of the self buffs. The runner's sheet then has no 48168, so
  refreshHeld (held.ts) does not refuse the pair.
- enableCaster gains an optional `world`. For a spec with `held`:
  - it swaps the sheet to `sheetOf({ ...unit.sheet.input, runner: true })`, keeping the candidate list's filter (a lab's `keep`), as
    refreshHeld keeps `auras`;
  - it applies each held spell with the priest as caster: `applyAura(world, unit, unit, spellInfo(id), at, unitRng(world, unit))`.
    Its amounts, charges (maxCharges: OP.CHARGES) and duration come from her spell mods;
  - then it runs refreshHeld.
  - Without `world` for such a spec, it throws: "enableCaster(${name}): the held self buffs need the world".
  - Call sites: scenario.ts l.147 and casters.ts enableCasters pass the world; tests/priest-helpers.ts priestLab passes it.
- held.ts HELD gains MOD_RESISTANCE for misc 1 (armour) only; another school is an error where met. SWAPPED gains `armor`. sheet.ts's
  armour formula takes the held amount at TOTAL_VALUE (armorMod.total, sheet.ts l.513).
- Effects 1 and 2 stay out of HELD: heal.ts healingPowerOf and damage.ts's spell power read the held aura at use time (the differences
  list, item 9).
- The charges: a sheet passive with charges is an error (procs.ts passiveChargesNotBuilt). The held aura has its charges, and
  prepare/trigger take them; at 0 it goes ("default").

**Files:**
- Modify: `src/engine/character/specs.ts`, `src/engine/character/sheet.ts`, `src/engine/character/held.ts`, `src/engine/spells/runner.ts`
  (enableCaster), `src/engine/scenario.ts`, `src/engine/casters.ts`, `tests/priest-helpers.ts` (priestLab passes the world; LATER loses
  48168), `tests/engine-sheet-parity.test.ts` (the priest row reads her sheet with the held aura)
- Test: `tests/engine-pri-inner-fire.test.ts`

- [ ] **Step 1: Read the record, the talent and the row**

Run: `node tools/spell-dump.ts 48168 14771` and
`docker exec wotlk-browser-ac-database sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" -B acore_world -e "SELECT * FROM spell_proc WHERE SpellId IN (-588,588,48168);"'`
Add 48168 to KITS (the rotation recasts it when gone, S7c1); run `node tools/character-data.ts`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/engine-pri-inner-fire.test.ts
// S7a2 Task 10: Inner Fire 48168 held from the build for a runner priest [Fable, 6 Dec 2026, Q5]: 32 charges (Improved Inner Fire +12), 30 min,
// armour 2440 × 1.45 through held.ts (HandleAuraModResistance SAE l.4127–4143), spell power read at use time; one charge per melee or
// ranged hit taken (spell_proc −588 final at 2026_02_18_01 l.1314; procFlags 0x2a8). A model priest keeps it on the sheet.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { healingPowerOf } from "../src/engine/spells/heal.ts";
import { HUMAN, heldOf, priestLab, priestSheet } from "./priest-helpers.ts";

const INNER_FIRE = 48168;

test("a runner priest holds Inner Fire from the build: 32 charges, 30 min, her own", () => {
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  const aura = heldOf(l.priest, INNER_FIRE, l.priest)!;
  assert.equal(aura.charges, 32);
  assert.equal(aura.until! - aura.since!, 1_800_000);
  assert.ok(!l.priest.sheet!.auras.includes(INNER_FIRE), "not on her sheet as well");
});

test("her armour and healing power equal the model sheet's with Inner Fire (one source each, no double count)", () => {
  const model = priestSheet([INNER_FIRE]);
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  assert.equal(l.priest.sheet!.armor, model.armor);
  assert.equal(healingPowerOf(l.priest), model.healingPower);
});

test("a melee hit takes one charge; 32 hits remove it, and her armour falls by 2440 × 1.45", () => {
  const l = priestLab(() => null, { enable: true, keep: [INNER_FIRE] });
  const armour = l.priest.sheet!.armor;
  dealDamage(l.world, l.dummy, l.priest, 0, 10);
  assert.equal(heldOf(l.priest, INNER_FIRE)!.charges, 31);
  for (let k = 0; k < 31; k++) { l.world.time += 10; dealDamage(l.world, l.dummy, l.priest, 0, 10); }
  assert.equal(heldOf(l.priest, INNER_FIRE), undefined);
  assert.equal(armour - l.priest.sheet!.armor, Math.trunc(2440 * 1.45), "follow the data: the amount with ALL_EFFECTS");
});

test("enableCaster without the world, for a spec with held self buffs: an error", () => {
  const world = createWorld({ seed: 1, difficulty: "10n" });
  const sheet = sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: false, enhancements: false });
  const priest = addUnit(world, { kind: "player", name: "Stalorent", cls: "priest", role: "healer", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  assert.throws(() => enableCaster(priest), /held self buffs need the world/);
});

test("a model priest keeps Inner Fire on the sheet (SPECS.self)", () => {
  assert.ok(sheetOf({ cls: "priest", role: "healer", race: HUMAN, icc: false, enhancements: false }).auras.includes(INNER_FIRE));
});
```

The dummy's hit must be a melee hit (spell 0): read how a runner victim takes a module's spell-0 hit (spells/taken.ts moduleDamage)
and check that it raises TAKEN_MELEE_AUTO_ATTACK.

- [ ] **Step 3: Run them to see them fail**

Run: `node --test tests/engine-pri-inner-fire.test.ts`
Expected: FAIL (`priestSheet: 48168 is S7a2's`, then no held aura).

- [ ] **Step 4: Build it**

As above. In tests/priest-helpers.ts, LATER loses 48168, and priestLab calls `enableCaster(priest, 0, world)` (and the tank's with the
world too). The sheet parity test (tests/engine-sheet-parity.test.ts, the `priest:healer` row) compares the reference with the sheet
the runner holds after enable. If the row compares `sheetOf` without the runner, keep it: the model sheet must equal the reference.
Add a second check that the runner's sheet after enableCaster equals it on armour and healing power (healingPowerOf).

- [ ] **Step 5: Run the tests, then everything**

Run: `node --test tests/engine-pri-inner-fire.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. No golden unit has a spec with `held`.

- [ ] **Step 6: Stage**

```bash
git add src/engine/character/specs.ts src/engine/character/sheet.ts src/engine/character/held.ts src/engine/spells/runner.ts src/engine/scenario.ts src/engine/casters.ts tests/priest-helpers.ts tests/engine-sheet-parity.test.ts tests/engine-pri-inner-fire.test.ts
```

---

### Task 11: Focused Will

**What AzerothCore does:**
- 45244 (a passive talent): effect 0 PROC_TRIGGER_SPELL 42 of 45242; effect 1 MOD_SPELL_CRIT_CHANCE 57 +3; procFlags 0x222a8.
- spell_proc −45234: base l.140; final at 2026_02_18_01 l.554 with l.1412: SpellTypeMask 1 (damage), HitMask 2 (CRITICAL), ProcFlags 0
  (the DBC's).
- 45242: MOD_DAMAGE_PERCENT_TAKEN −4 % (misc 127) and MOD_HEALING_PCT +5 %, both at the caster, 8 s, 3 stacks.

**Files:**
- Modify: `tests/priest-helpers.ts` (LATER loses 45244); `src/engine/spells/procs.ts` (POSITIVITY_CHECKED 45242) if needed
- Test: `tests/engine-pri-focused-will.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pri-focused-will.test.ts
// S7a2 Task 11: Focused Will 45244 (spell_proc −45234, final 2026_02_18_01 l.554 with l.1412: damage, HitMask CRITICAL): a crit taken gives
// 45242 (−4 % damage taken, +5 % healing taken, 8 s, up to 3 stacks).
import { test } from "node:test";
import assert from "node:assert/strict";
import { dealDamage } from "../src/engine/combat.ts";
import { heldOf, priestLab } from "./priest-helpers.ts";

const FOCUSED_WILL = 45244, BUFF = 45242;

test("a crit taken gives one stack; a normal hit none; three crits three stacks, a fourth refreshes", () => {
  const l = priestLab(() => null, { enable: true, keep: [FOCUSED_WILL] });
  dealDamage(l.world, l.dummy, l.priest, 0, 100);
  assert.equal(heldOf(l.priest, BUFF), undefined);
  dealDamage(l.world, l.dummy, l.priest, 0, 100, { crit: true });
  assert.equal(heldOf(l.priest, BUFF)!.stacks ?? 1, 1);
  for (let k = 0; k < 3; k++) { l.world.time += 100; dealDamage(l.world, l.dummy, l.priest, 0, 100, { crit: true }); }
  assert.equal(heldOf(l.priest, BUFF)!.stacks, 3);
});

test("her sheet's spell crit holds the +3 (effect 1, a passive modifier)", () => {
  // compare priestSheet([FOCUSED_WILL]).spellCrit with the same sheet input with talent 45244 left out, or read auraEffects for 45244's 57.
});
```

Write the second test as engine-pri-sheet.test.ts reads talent effects (`auraEffects.some(e => e.spell === … && e.aura === 57)`).

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-focused-will.test.ts`
Expected: FAIL (`priestSheet: 45244 is S7a2's`).

- [ ] **Step 3: Build it**

Remove 45244 from LATER. Then build what the test finds missing: the positivity check of 45242, stacks on reapply (auras.ts), and
MOD_HEALING_PCT on herself. The taken-crit's hit mask on a module hit comes from procs.ts's victim side (HIT.CRITICAL from `extra.crit`).

- [ ] **Step 4: Run the tests, then everything**

Run: `node --test tests/engine-pri-focused-will.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

```bash
git add tests/priest-helpers.ts src/engine/spells/procs.ts tests/engine-pri-focused-will.test.ts
```

---

### Task 12: Her mana

**The rules** (spec "Inner Fire and her mana"): the costs with their base-mana share; spirit regeneration with Meditation 50 % in the
five-second rule (runner.ts regenerate); Rapture (S7a1); Revitalized 71584 (MOD_POWER_REGEN, Task 14); Hymn of Hope (Task 7).

**Files:**
- Test: `tests/engine-pri-mana.test.ts`; code only where a test fails

- [ ] **Step 1: Write the tests**

```ts
// tests/engine-pri-mana.test.ts
// S7a2 Task 12: her costs (SpellInfo::CalcPowerCost: the base-mana share, then the COST spell mods, then the school multiplier) and her
// regeneration in and out of the five-second rule (Player::Regenerate P l.1886–2026; Meditation 14777: 50 % while casting).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { priestLab } from "./priest-helpers.ts";

const cost = (l: ReturnType<typeof priestLab>, id: number) => powerCostOf(l.priest, spellInfo(id), { spell: id, applied: [] });

test("the costs: Penance, PoM, PW:S (Soul Warding, Mental Agility), Flash Heal (Improved Flash Heal, its glyph)", () => {
  const l = priestLab(() => null, { enable: true });
  // Each expected figure from CalcPowerCost (SI: ManaCostPercentage of her base mana, then ApplySpellMod COST, flat then pct; mods.ts),
  // written as a number from the records and her talents, each mod named in a comment beside it.
  assert.equal(cost(l, 53007), /* 16 % of base mana, −10 % Mental Agility (an instant) */ 0);
  assert.equal(cost(l, 48113), /* 15 % of base mana, −10 % Mental Agility */ 0);
  assert.equal(cost(l, 48066), /* 23 % of base mana, −15 % Soul Warding, −10 % Mental Agility */ 0);
  assert.equal(cost(l, 48071), /* 18 % of base mana, −15 % Improved Flash Heal, −10 % Glyph of Flash Heal */ 0);
});

test("regeneration: in the five-second rule her spirit regeneration is 50 % (Meditation); outside 100 %", () => {
  const l = priestLab(() => null, { enable: true });
  l.priest.power = 1000;
  l.systems[0] = spellRunner(castSequence([{ spell: 48071, target: l.tank.id }]));
  run(l.world, 1600, l.systems); // one Flash Heal: the rule starts
  const a = l.priest.power!; run(l.world, 2000, l.systems); const inside = l.priest.power! - a;
  run(l.world, 5000, l.systems);
  const b = l.priest.power!; run(l.world, 2000, l.systems); const outside = l.priest.power! - b;
  assert.ok(Math.abs(inside / outside - l.priest.sheet!.mp5Casting / l.priest.sheet!.mp5Resting) < 0.02);
});
```

The `0`s are to be replaced: compute each figure from the records (ManaCostPercentage, `node tools/spell-dump.ts`) and her base
mana (her sheet's input), with the talents' mods in ApplySpellMod's order, then write the number. Check the base mana and the
percentages against the record before trusting the comment. Each figure follows the data. Name in the report which mods each figure
has.

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-pri-mana.test.ts`
Expected: they pass if the S3a and S7a1 code holds. If one fails, it is a gap: build it at its source with citations, then rerun.

- [ ] **Step 3: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 4: Stage**

```bash
git add tests/engine-pri-mana.test.ts
```

(and any source file a failing test made you change)

---

### Task 13: The S5 provisions from her procs [Fable, 6 Dec 2026, Q6]

**Today:** Renewed Hope 63944 and Inspiration 15359 are DEFERRED provisions (providers.ts). A model priest gives them through
modelProcs.ts: `priestRates` renews 63944 every 15 s, skipping a unit with casterState (l.63–75), and `modelHeal` rolls Inspiration's
cast-list write (l.81–90). raidBuffs.ts raidProvisions throws for a runner priest (l.86–88).

**The records:**
- 57472's effect 1: PROC_TRIGGER_SPELL of 63944 (family mask [1, 0, 0]: PW:S); spell_proc −57470 (base l.64; 2026_02_18_01 l.510)
  with a 15 000 ms cooldown.
- 63944: an aura at TARGET_UNIT_CASTER_AREA_RAID 56, radius 100, 60 s.
- 15363: PROC_TRIGGER_SPELL of 15359 at the proc target; spell_proc −14892 (base l.212; 2026_02_18_01 l.599 with l.1436): HitMask 2,
  attributes 2.
- 15359: MOD_DAMAGE_PERCENT_TAKEN −10 % (misc 1, physical) at the target, 15 s.

**The decided path** [Q6]:
- Her real procs run as on the server (their spell_proc rows, the Renewed Hope cooldown in the proc's own cooldown). Where defaultProc
  would cast 63944 or 15359, the S5 cast list is written instead:
  - 63944 → `renewedHopeFrom(world, priest)` (raidBuffs.ts l.287);
  - 15359 → the cast-list write modelHeal does, as a shared `inspirationOn(world, healer, target)` in raidBuffs.ts. modelHeal calls it
    after its roll.
- The provision stays (not fixed share, not a held aura), so `byHolderOrder` and the S5 resolution work unchanged. raidProvisions
  gives a runner priest the same 63944 and 15359 provisions as a model priest.
- priestRates already skips a runner. modelHeal throws for a runner healer: she is no model healer.
- A world without S5's raid buffs (`world.run?.buffs` absent: a lab) has no cast list: the hook does nothing there, and the trigger is
  not cast either. This is our own rule, commented and tested.

**Files:**
- Modify: `src/engine/spells/hooks.ts` (`provisionHooks`), `src/engine/spells/procs.ts` (defaultProc's PROC_TRIGGER_SPELL asks it),
  `src/engine/spells/runner.ts` (checkKit skips a provision trigger's castability), `src/engine/raidBuffs.ts` (remove the throw;
  `inspirationOn`; register the hooks), `src/engine/modelProcs.ts` (modelHeal calls inspirationOn; throws for a runner),
  `tests/priest-helpers.ts` (LATER loses 57472 and 15363)
- Test: `tests/engine-pri-provisions.test.ts`

- [ ] **Step 1: Write the failing tests**

```ts
// tests/engine-pri-provisions.test.ts
// S7a2 Task 13: a runner priest's Renewed Hope 63944 and Inspiration 15359 come from her real procs (57472 on PW:S, 15 s cooldown; 15363
// on a heal's crit) into S5's cast list, one path each [Fable, 6 Dec 2026, Q6]: no 15 s timer, no model roll.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { enableCaster, requestCast } from "../src/engine/spells/runner.ts";
import { raidProvisions } from "../src/engine/raidBuffs.ts";
import { modelHeal } from "../src/engine/modelProcs.ts";
import { alwaysCrit, heldOf, priestLab } from "./priest-helpers.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const PWS = 48066, FLASH_HEAL = 48071, RENEWED_HOPE = 63944, INSPIRATION = 15359;
const golden = () => JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
const unit = (world: World, name: string) => world.units.find((u) => u.name === name)!;

function runnerPriest() {
  const { world, systems } = buildScenario({ playbook: golden(), start: "pull", difficulty: "10n", seed: 1 });
  const st = unit(world, "Stalorent");
  enableCaster(st, world.time, world);
  return { world, systems, st };
}

test("raidProvisions: a runner priest gives 63944 and 15359 as a model priest does (source proc, not fixed)", () => {
  const { world, st } = runnerPriest();
  const mine = raidProvisions(world).filter((p) => p.owner === st.id && (p.spell === RENEWED_HOPE || p.spell === INSPIRATION));
  assert.deepEqual(mine.map((p) => [p.spell, p.source, p.fixed]).sort(), [[INSPIRATION, "proc", false], [RENEWED_HOPE, "proc", false]]);
});

test("no 15 s timer for a runner priest: without a PW:S her 63944 entries are not renewed", () => {
  const { world, systems, st } = runnerPriest();
  const v = unit(world, "Valdris");
  const first = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at;
  run(world, 46_000, systems);
  const now = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id);
  assert.ok(!now || now.at === first);
});

test("her PW:S procs 57472: renewedHopeFrom writes 63944 for every member within 100 yd; a second PW:S within 15 s does not", () => {
  const { world, systems, st } = runnerPriest();
  const v = unit(world, "Valdris");
  requestCast(st, { spell: PWS, target: v.id }, world.time);
  run(world, 100, systems);
  const at = world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at;
  assert.ok(at >= world.time - 100);
  assert.equal(heldOf(v, RENEWED_HOPE), undefined, "no aura: the cast list only");
  // A second shield on another member 2 s later: the 15 s proc cooldown holds it back.
  run(world, 2000, systems);
  const t = unit(world, "Teresa");
  requestCast(st, { spell: PWS, target: t.id }, world.time);
  run(world, 100, systems);
  assert.equal(world.run!.buffs!.cast[v.id]!.find((r) => r.spell === RENEWED_HOPE && r.from === st.id)!.at, at);
});

test("her heal's crit procs 15363: Teresa's cast list holds 15359 from her for 15 s; no aura", () => {
  const { world, systems, st } = runnerPriest();
  st.sheet = alwaysCrit(st.sheet!);
  const t = unit(world, "Teresa");
  requestCast(st, { spell: FLASH_HEAL, target: t.id }, world.time);
  run(world, 2000, systems);
  const entry = world.run!.buffs!.cast[t.id]!.find((r) => r.spell === INSPIRATION && r.from === st.id)!;
  assert.equal(entry.until, entry.at + 15000);
  assert.equal(heldOf(t, INSPIRATION), undefined);
});

test("modelHeal is not hers: it throws for a runner healer (no model roll)", () => {
  const { world, st } = runnerPriest();
  assert.throws(() => modelHeal(world, st, unit(world, "Teresa"), 2), /runner/);
});

test("a lab without raid buffs: her procs write nothing and cast nothing", () => {
  const l = priestLab(() => null, { enable: true, keep: [57472, 15363] });
  // a PW:S at Valdris: no 63944 aura anywhere, no error
});
```

Write the last test's body with castSequence as the Rapture tests do. Check that Stalorent in the golden playbook is not under a
playbook rule that casts (the model bot): after enableCaster his model step must not run. If bots.ts still drives him, stop and report
NEEDS_CONTEXT.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/engine-pri-provisions.test.ts`
Expected: FAIL (raidProvisions throws "a runner priest's 63944 is not built").

- [ ] **Step 3: Build it**

- hooks.ts:

```ts
/**
 * The S5 provisions a runner's real proc gives (S7a2 Task 13) [Fable, 6 Dec 2026, Q6]: where defaultProc would cast the trigger, the
 * raid buffs' cast list is written instead (raidBuffs.ts registers them). Ours: the provision model of S5 stands for the aura.
 */
export const provisionHooks = new Map<number, (world: World, holder: Unit, target: Unit | null, at: number) => void>();
```

- procs.ts defaultProc, PROC_TRIGGER_SPELL: before castTriggered, `const provision = provisionHooks.get(e.trigger); if (provision) {
  provision(world, c.holder, procTarget, ev.at); return; }`.
- raidBuffs.ts:
  - remove the throw at l.86–88; the comment names both paths (the model's modelProcs.ts, the runner's proc);
  - `export function inspirationOn(world, healer, target)` holds the cast-list write of modelHeal (modelProcs.ts l.86–89);
  - register `provisionHooks.set(RENEWED_HOPE_BUFF, (w, priest) => { if (w.run?.buffs) renewedHopeFrom(w, priest); })` and
    `provisionHooks.set(INSPIRATION, (w, healer, target) => { if (w.run?.buffs && target) inspirationOn(w, healer, target); })`;
    and comment the no-buffs case.
  - The hooks must be registered whenever a world may hold a runner priest: import raidBuffs.ts in runner.ts if it is not imported
    yet, or register in a module runner.ts imports. Avoid an import cycle; name the module you chose.
- modelProcs.ts modelHeal: `if (casterState(healer)) throw new Error(`${healer.name} is a runner healer: modelHeal is a model's`)`, then
  the roll, then `inspirationOn`.
- runner.ts checkKit: a PROC_TRIGGER_SPELL whose trigger has a provision hook is not walked as a triggered cast (its trigger is never
  cast). Comment it.
- tests/priest-helpers.ts: LATER loses 57472 and 15363.

- [ ] **Step 4: Run the tests, then everything**

Run: `node --test tests/engine-pri-provisions.test.ts tests/engine-raid-extras.test.ts tests/engine-raid-blessings.test.ts && npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`. In golden, Stalorent is a model: priestRates and modelHeal run as before, and
modelHeal's write is the same function now.

- [ ] **Step 5: Stage**

```bash
git add src/engine/spells/hooks.ts src/engine/spells/procs.ts src/engine/spells/runner.ts src/engine/raidBuffs.ts src/engine/modelProcs.ts tests/priest-helpers.ts tests/engine-pri-provisions.test.ts
```

---

### Task 14: Items and glyphs

**What the premade holds** (spec "The premade"):
- the glyphs Power Word: Shield 55672 (S7a1 Task 5), Flash Heal 55679 (S7a1 Task 7: the cost), Penance 63235 (Task 1: the cooldown), and
  Fortitude 58009, Shadowfiend 58228, Fading 57985, which are inert (spec, "Not in S7");
- the T10 2P 70770 and 4P 70798 (S7a1);
- Althor's Abacus 71611 → Echoes of Light 71610 (scripts/items.ts, S3a2) and Purified Lunar Dust 71585 → Revitalized 71584
  (MOD_POWER_REGEN 304, read by runner.ts regenerate).

**Files:**
- Test: `tests/engine-pri-items.test.ts`; code only where a test fails

- [ ] **Step 1: Write the tests**

```ts
// tests/engine-pri-items.test.ts
// S7a2 Task 14: her trinkets' procs on the runner (Echoes of Light 71610 from a heal; Revitalized 71584 from a heal: MOD_POWER_REGEN read
// by runner.ts regenerate) and the inert glyphs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { priestLab, priestSheet } from "./priest-helpers.ts";

test("the premade's glyphs: 55672, 58009, 55679, 58228, 57985, 63235 on her sheet", () => {
  for (const g of [55672, 58009, 55679, 58228, 57985, 63235]) assert.ok(priestSheet().auras.includes(g), `${g}`);
});

test("heals over a minute: Revitalized 71584 and Echoes of Light 71610 both proc at least once (their procs kept)", () => {
  const keep = [71585, 71611];
  const l = priestLab(() => null, { enable: true, keep });
  l.tank.hp = 1;
  const seq = Array.from({ length: 40 }, () => ({ spell: 48071, target: l.tank.id }));
  l.systems[0] = spellRunner(castSequence(seq));
  run(l.world, 60_000, l.systems);
  assert.ok(l.world.events.some((e) => e.e === "aura" && e.spell === 71584 && e.on));
  assert.ok(l.world.events.some((e) => e.e === "aura" && e.spell === 71610 && e.on));
});
```

Read the two trinkets' proc chances and cooldowns (characters.json spellProc for 71585 and 71611, and their PPM) before fixing the
number of heals: pick enough that a miss of both over the seed is impossible by the data. Name the figures in the report.

- [ ] **Step 2: Run them**

Run: `node --test tests/engine-pri-items.test.ts`
Expected: PASS if S3a2's items and the runner's regenerate hold; else build at the source with citations.

- [ ] **Step 3: Run everything and stage**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

```bash
git add tests/engine-pri-items.test.ts
```

(and any source file a failing test made you change)

---

### Task 15: The full premade enables, with and without the ICC buffs

- [ ] **Step 1: Turn the kit test into the enable test**

In `tests/engine-pri-kit.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { KITS } from "../src/engine/character/specs.ts";
import { priestLab, priestSheet } from "./priest-helpers.ts";

test("S7a's kit: S7a1's seven, then Penance, PoM, Pain Suppression, Power Infusion, Inner Focus, Divine Hymn, Hymn of Hope, Dispel Magic, Abolish Disease, Inner Fire", () => {
  assert.deepEqual([...KITS["priest:healer"]!].sort((a, b) => a - b),
    [48066, 48071, 48063, 48120, 48173, 48068, 48072, 53007, 48113, 33206, 10060, 14751, 64843, 64901, 988, 552, 48168].sort((a, b) => a - b));
});

for (const icc of [false, true]) {
  test(`the full premade enables on the runner (checkKit passes), ${icc ? "with" : "without"} the ICC buffs`, () => {
    priestLab(() => null, { enable: true, sheet: priestSheet(undefined, { icc }) });
  });
}
```

Delete `S7A1_PROCS` and the old throw test.

- [ ] **Step 2: Delete LATER**

In tests/priest-helpers.ts, delete `LATER` and its check in priestSheet; update the file's comments. grep `tests/` for `LATER`: nothing
else may use it.

- [ ] **Step 3: Run it**

Run: `node --test tests/engine-pri-kit.test.ts`
Expected: PASS. If checkKit names an aura:
- an item of the spec's "Not in S7" list: it must be named in checkKit's not-in-S7 handling as the spec says. Find how S6 named its
  "not in" items (runner.ts checkKit, the paladin's), and do the same;
- anything else is a gap of S7a2: build it with citations, or report NEEDS_CONTEXT if it is a design question.

- [ ] **Step 4: Run everything**

Run: `npm test && npx tsc --noEmit -p . && node tools/golden.ts`
Expected: all pass; `all 36 runs identical`.

- [ ] **Step 5: Stage**

```bash
git add tests/engine-pri-kit.test.ts tests/priest-helpers.ts
```

(and any source file Step 3 made you change)

---

### Task 16: S7a2's close

- [ ] **Step 1: The whole suite and the gates**

Run:
```bash
npm test && npx tsc --noEmit -p . && node tools/golden.ts && node tools/parity-mutants.ts --suite dk && node tools/parity-mutants.ts --suite druid && node tools/parity-mutants.ts --suite buffs && node tools/parity-mutants.ts --suite paladin
```
Expected: all pass; `all 36 runs identical`; the mutants are caught as in S7a1's night report (dk 16/17, druid 20/21, buffs 2/2,
paladin 15/17). A lower count is a regression: report it.

- [ ] **Step 2: The sims stay as they were**

Run the Deathwhisper and Marrowgar 10N sims, seeds 1, 7 and 42, at the base commit (7384ed0, in a worktree) and in the working tree,
with Task 9 Step 1's commands. Expected: byte-identical.

- [ ] **Step 3: runner.ts's open points**

Replace the block above checkKit (runner.ts l.460–474, "Open points S7a1 adds") with "Open points S7a1 and S7a2 add". Keep S7a1's items
that still hold and add:
- Pain Suppression's 44416 as Question 1 decided (AzerothCore: inert), open against Rising Gods;
- Power Infusion at a model as Question 2 decided;
- PoM's ties by raid order [I]; Divine Hymn's and Hymn of Hope's ties by the selection's order [I];
- Hymn of Hope: models hold no mana [I] [Q4];
- the provisions' no-buffs rule (a lab: nothing written, nothing cast);
- what each task's report named as a deviation.

- [ ] **Step 4: The night report**

Append an entry "Discipline Priest S7a2" to `docs/NIGHT-REPORT.md` in S7a1's format (Built / Where AzerothCore differed / Fable's
decisions / Open points / Not verified / Checks). Include:
- the tasks, one line each;
- the code-differs list above, and what each task found;
- the Questions for Fable and their answers;
- not verified: no reference run (S7b), no browser check (no HUD change);
- the checks: the test count, golden, the mutants, the sims.

- [ ] **Step 5: Stage and report**

```bash
git add src/engine/spells/runner.ts docs/NIGHT-REPORT.md
```

Report the tasks' deviations, the AzerothCore lines that won over this plan, and the files. The controller reviews and commits S7a2.

---

## Self-review against the spec

- **Spec coverage (S7a2 = steps 7–11):**
  - step 7 (Penance, both branches, Q8) → Task 1;
  - step 8 (PoM and aura 225) → Task 2;
  - step 9:
    - Pain Suppression with 44416 → Task 3 (Question 1);
    - Power Infusion (aura 72) → Task 4 (Question 2);
    - Inner Focus → Task 5;
    - Divine Hymn → Task 6;
    - Hymn of Hope (Q4) → Task 7;
  - step 10 (the cures; the Frost Fever fix with its tests, Q11, correction 11) → Tasks 8 and 9;
  - step 11:
    - Inner Fire held (Q5) → Task 10;
    - Focused Will → Task 11;
    - mana → Task 12;
    - the S5 provisions (Q6) → Task 13;
    - items and glyphs → Task 14;
    - the full premade with and without the ICC buffs → Task 15;
  - the close (tested, golden identical, sims identical, mutants, night report, open points, commit by the controller) → Task 16.
- **Each spell joins KITS in its own task:** 53007 (1), 48113 (2), 33206 (3), 10060 (4), 14751 (5), 64843 (6), 64901 (7), 988 and 552 (8),
  48168 (10).
- **Placeholders:** some test bodies are left to the data or to a helper's real name, as the rules allow:
  - Task 2's Twin Disciplines figure;
  - Task 3's threat reader;
  - Task 5's crit chance reader;
  - Task 9's Deathwhisper helper;
  - Task 10's fourth test;
  - Task 12's cost figures;
  - Task 13's lab test;
  - Task 14's proc counts.
  Each names the rule it checks and where its numbers come from.
- **Type consistency:**
  - `Aura.effects` and `Aura.channelTarget` (Task 1) are read in Task 1 only;
  - `addAuraFrom` (Task 9);
  - `provisionHooks` and `inspirationOn` (Task 13);
  - `enableCaster(unit, at, world)` (Task 10) is used in Task 13's tests;
  - `mostHpMissingInRaid` (Task 2).
- **Golden:** every task ends with `node tools/golden.ts`. Possible movers:
  - Task 1's appliedEffects mask (every runner reads it);
  - Task 6's shared ally-area selection (Wild Growth, the T10 druid 4P);
  - Task 9's Frost Fever (Deathwhisper only, not golden);
  - Task 13's modelHeal refactor (the same write).

## Handover notes for S7b and S7c1

- **S7b:**
  - checks Penance's three heals and their timing, PoM's 33110 with Twin Disciplines twice, Divine Hymn's targets, Hymn of Hope's mana,
    Pain Suppression's threat (Question 1), and Inner Focus's cooldown from the event against the reference server;
  - adds a priest mutant suite that applies Twin Disciplines once.
- **S7c1:**
  - Stalorent goes on the runner in the fights; golden's declared step;
  - the rotation's conditions: Rapture's cooldown (`casterState(priest).cooldowns[47537]`), Inner Focus's Infinity while held,
    Inner Fire's recast when gone;
  - the target of Power Infusion (Question 2).
- **S7c2 (the human):**
  - Penance at the hostile selection;
  - PoM's raid target;
  - the refusal text for SPELL_FAILED_UNIT_NOT_INFRONT.
