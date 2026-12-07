# Charmed Runners Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A charmed runner unit (bot or human) plays Lady Deathwhisper's Dominate Mind as AzerothCore's `Player::UpdateCharmedAI` does:
a 1 s timer on the unit, the nearest raid member as its victim, the core's chase, its own white swing and its own charm spell
table through the runner, with 71289's +200 % damage done and +500 % healing taken; the model bots keep a stand-in without the
"heal the boss" branch.

**Architecture:** Three new modules and changes at the edges. `src/engine/charm.ts` (created by S8a2 as a pure function) becomes a
leaf that `tools/character-data.ts` calls to export each premade's charm table (`charmSpells`: slots plus alternatives).
`src/engine/charmAi.ts` holds the timer and one decision (PU l.1977–2199) and issues the core's moves (`chase` with a range,
movement.ts), swings (`startAttack`) and casts (`requestCast`, so cost, cast time, cooldowns, procs and talents apply). `bots.ts`
calls it for a charmed runner unit in place of the stand-in; the charm's start and end (CastStop, AttackStop, shapeshifts) are an
`auraHooks` listener on the charm aura, which is now a real runner aura (applyAura) with its exported record. Player-versus-player
hits get one gate (`friendly.ts isEnemyOf`), a melee table (`melee.ts pvpTable`) and player resistances on the sheet, read only
when a player attacks a player.

**Tech Stack:** TypeScript (Node ≥ 22.18, type stripping), `node --test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`,
`node tools/sim.ts`, `node tools/parity-mutants.ts`, the reference server through `node tools/agent.ts` and `tools/parity-lock.ts`.

**Spec:** `docs/superpowers/specs/2026-12-07-charmed-runners-design.md` (approved by Fable 6 Dec 2026; her answers Q1–Q11 are not
reopened here). Abbreviations as the spec's (U, P, PH, PU, PS, O, UAI, SAE, DW, BQL, ICC, PB, SP), all under `.pb-build/src/server`
unless named otherwise; also SI = game/Spells/SpellInfo.cpp, TMG = game/Movement/MovementGenerators/TargetedMovementGenerator.cpp,
FMG = …/FleeingMovementGenerator.cpp, MM = game/Movement/MotionMaster.cpp, ST = game/Entities/Unit/StatSystem.cpp.

**Branch:** `training-engine`. Do not switch branches. Do not commit yourself: each "Commit" step is the controller's. Never edit
`server/playbooks/`. Never read or print `.env`. Comments and docs in English.

---

## The sources (read 7 Dec 2026, HEAD e194689)

| What | Where | What it says |
| --- | --- | --- |
| The timer | PU l.92–103 | charmed and not possessed: `m_charmUpdateTimer += p_time`; at ≥ 1000 reset to 0, then `UpdateCharmedAI()` if the charmer lives |
| The decision | PU l.1977–2194 | the eight steps of the spec; `rnd = urand(0, 1)` is drawn **before** the Mages branch (l.2076); casters: mana < 10 % (integer percent) → chase 4 and return; ≤ 3 yd: `urand(0, 1)` → stun / root-fear / immunity (immunity `CastSpell(this, id, true)`, triggered), else `urand(0, 1)` → instant[rnd] / DoT; > 3 yd: `urand(0, 2)` → high[rnd] / instant[rnd] / DoT. Melee: > 10 yd: chase 2, charge else fast run (at itself, not triggered); then `if casting return`; `urand(0, 2)` → instant[rnd] / high[rnd] / DoT |
| The group target | PU l.2196–2220 | each group member but itself, `IsWithinDistInMap(member, d)` (3D, both object sizes, O l.1261–1269, l.1386–1389), LOS, hostile either way and `IsValidAttackTarget`; nearest by `GetDistanceOrder` (O l.1446–1466: squared 3D centre distance, strictly less, so the first in group order wins a tie) |
| The nearby target | U l.13059–13092 | every unfriendly unit within d, minus the current victim, LOS and valid; a uniform random pick |
| The distance | PU l.2042 | `GetMap()->IsDungeon() ? 100 : 30` (ICC is a raid map: a dungeon) |
| GetDistance | O l.1304–1308 | exact distance − both object sizes, at least 0 (the charm AI's 3 yd and 10 yd) |
| MoveChase(dist) | MM l.46; TMG l.252–256 | `ChaseRange(range)`: MinRange 0 (range > 0.5), MaxRange range + 0.5, MaxTolerance range; sets off beyond `range + 0.5 + chaseRange`, stops at `range + chaseRange` (chaseRange = both combat reaches) |
| The table | P l.15893–16004 | the spec's table; walks `m_spells` (unordered map, PH l.194); then each slot climbs its chain |
| Which ranks are active | P l.3170–3205; SI l.1157–1188 | a ranked spell that is not "stackable with ranks" keeps only its highest rank Active. Stackable: not passive, power mana or health, not a profession, not a paladin raid aura, not a druid form. **So a mana user's every learned rank is Active and walked; a Death Knight's (runic power, runes) only the top rank** |
| When the table is made | PS l.5717 | only at `LoadFromDB` (login): a bot whose spells change after login keeps its login table |
| Charm start | U l.14345–14346, l.14377–14378, l.14417, l.14487–14488, l.14490 | CastStop, AttackStop, the charmer's faction, no client control, shapeshifts removed (player charmed by a non-player), UNIT_STATE_CHARMED |
| Charm end | U l.14501–14626 (l.14532–14533) | faction back, CastStop, AttackStop, RevalidateCombat |
| The fleeing move | FMG l.104–216 | quiet distances 28 and 43; a point every travel time + `urand(800, 1500)` ms |
| Dominate Mind | DW l.374–411, l.645–655; SP base spell_linked_spell.sql l.52 | `RAID_MODE(0, 1, 1, 3)` targets, `CastSpell(target, 71289, true)`; 73261 by `CastCustomSpell(target, 73261, bp0 = 100, triggered)` in SpellHitTarget; (−71289, −73261) |
| Resistances | ST l.242–262; SAE l.4104–4140 | per school: BASE_VALUE (items) × BASE_PCT + TOTAL_VALUE (MOD_RESISTANCE 22, MOD_RESISTANCE_EXCLUSIVE 143 the largest per school), × TOTAL_PCT |

## Code differs from the spec (Task 0 re-checks every line here)

1. **The table function already exists.** S8a2 (`docs/superpowers/plans/2026-12-07-hunter-s8a2.md` Task 17, Fable 7 Dec Q4) creates
   `src/engine/charm.ts` with `prepareCharmAISpells(known, { level, coin })` and pins the hunter's row in
   `tests/engine-hun-charm-row.test.ts`. The spec says "tools/character-data.ts exports charmSpells". Reconciled (ours): charm.ts
   becomes a leaf (no JSON import: the records come in through a lookup argument, as providers.ts is a leaf for the export), the
   export calls it with the DBC records and writes `charmSpells` per premade, and the engine reads the export (data.ts). One
   implementation, the spec's export, S8a2's function.
2. **The ranks.** S8a2's input is the premade's `known` list, which character-data.ts filters to each chain's highest rank
   (l.468–470). The server walks every Active rank (above): every rank for mana users, the top rank for the Death Knight. A lower
   rank can take slot 2 and then climb to the same top rank as slot 1 (PU's own comment at P l.15986–15989). The export walks the
   unfiltered rank set by the stackable rule.
3. **Most known spells have no record in characters.json** (7 Dec: deathknight:tank 24 of 43, mage:ranged 47 of 56, druid:healer 44
   of 61, paladin:tank 29 of 57, priest:healer 27 of 44). The table is computed inside character-data.ts from Spell.dbc, so it
   needs none; only the spells that end up in a slot are added to the export's cast ids (they must be buildable, Task 11).
4. **Tree of Life is a sheet self buff, not a castable spell** (specs.ts SPECS `druid:healer` self [33891]; runner.ts l.364 "Tree
   of Life 33891 as a cast: the sheet's self buff", Fable 25 Nov decision 4). Q7 says "remove at the charm and leave them off; the
   rotation recasts", but no rotation can cast 33891 today. Task 4 builds the recast as a bots.ts form rule [Open question 1].
5. **bots.ts cancels a charmed runner's cast every step** (l.428: `if (spells.casting) cancelCast(...)` inside the per-step charmed
   branch). With the charm AI that would cancel its own casts. CastStop belongs to the charm's start and end only (Task 12).
6. **`castTriggered` from a creature caster is not built** (cast.ts l.1966 throws "IsValidAttackTarget … for a creature caster is
   not built"). 71289 is applied with `applyAura` from the boss, without a hit roll, as the script's `addAura` does today (Gaps).
7. **`startAttack` refuses a unit that is not a melee spec** (swing.ts l.67). The charm AI's `Attack(target, true)` is for every
   class (U l.7109): Task 6 adds a charm option.
8. **Line numbers moved** since the spec: checkCast's player gate is cast.ts l.1966–1969 (spec: l.1825–1849), castable.ts l.174–176
   (spec: l.158), melee.ts `creatureOf` throw l.58 (spec: l.55). Ranged attacks exist since S8a1 (spec: "not built").
9. **S8a2's handed items** (its Gaps row 9): Auto Shot's stop at the charm (U l.1371–1376) belongs here (Task 12, general:
   CastStop stops the auto-repeat slot); the ranged table at a player victim and the pet's targets while its owner is charmed go to
   S8c1 / the pet capture (Gaps), because Ocnan stays a model until S8c1.

## Decisions this plan takes (ours, each marked in the code)

- The charm table's pick: spells in ascending id, ties broken by the lowest id (coin 0) [Fable, Q3]; the alternatives: the
  single-assignment slots (charge, fast run, immunity, DoT, stun, root/fear) take **every** matching spell (the last in map order
  wins, so each is possible); the damage pairs by 4096 seeded shuffles × both coin outcomes [I].
- The charm AI draws its `urand`s from the unit's own stream (`unitRng`, the world's seed per unit), so Deathwhisper's own event
  draws are not moved by the charm [I] [Open question 2].
- Follow-the-charmer (no target at all) is `chase(charmer, PET_FOLLOW_DIST 1)`, a chase standing in for MoveFollow [I].
- Under a model crowd control (bots.ts CROWD_CONTROL) the timer runs and resets, the decision does nothing [I] (the server's
  decision runs but its casts fail on the confused state and its moves are the confused generator's).
- The model stand-in for a model healer: 1500 damage per second [I] (models.ts `CHARMED_STRIKE`) [Fable, Q9].

## Shortcut rules (owner 6 Dec; Fable's guards a–d)

- **Parity:** the charm AI is a new mechanic: captures 1 and 2 of the spec's S-b run (Task 16) under `tools/parity-lock.ts`, with
  record-and-restore of every server-wide change (guard b). Capture 3 (healing ×6 at a charmed player) is **left out**: MOD_HEALING_PCT
  taken is a mechanic already checked; it is covered by `tests/engine-dk-heal.test.ts` ("SpellHealingBonusTaken: AddPct of the largest
  positive MOD_HEALING_PCT", Vampiric Blood) and the druid parity (`tests/engine-druid-parity.test.ts`), and Task 1's test reads 71289's
  own 118 through the same function (guard a).
- **Mechanics left out of the capture, with the test that covers each** (guard a): melee hit table rules shared with the creature
  table (dodge from behind, parry/block from the front, expertise: `tests/engine-dk-parity.test.ts`); magic hit with the player
  multiplier 7 (`tests/engine-spell-rolls.test.ts` "miss against …"; Task 7 adds the player-victim case); armour reduction
  (`tests/engine-dk-parity.test.ts`); spell cost, cast time, cooldowns, GCD of the table's spells (each class's parity suite);
  partial resists (`tests/engine-spell-rolls.test.ts` "resist table …"; Task 7 feeds it the victim's resistance).
- **Mutants:** one suite `charm`, 8 mutants (Task 15), one per new mechanic.
- **Guard (c):** S8a2 (the pet unit) is merged into training-engine before Task 1; nothing of this plan runs while a hunter part
  runs. **Guard (d):** Task 0.

## Golden decision

**The 36 Marrowgar runs stay identical; no declared golden step.** Marrowgar's module has `charms: []`, and every new path is gated by
a charm: the charm AI and the stand-in (bots.ts charmed branch), `isEnemyOf` (a player is an enemy only under a charm), the form
rule (fires only for a runner without its spec's form, which only a charm removes), the resistances (read only by a player attacker
at a player). The export adds records (71289, 73261, the table spells) and `charmSpells`; nothing in a Marrowgar run reads them. Every
task ends with `node tools/golden.ts` → `all 36 runs identical`. **Any difference means stop and report**, with
`node tools/golden.ts --first-diff-from .golden-before/charm` (saved in Task 0) naming the first changed event per run. If Fable answers
Open question 1 with "held auras" instead, Task 4 becomes a declared golden step: `--write` on `main` only, after the verification
there, with `--first-diff-from` and `--own Khaonan` showing every first difference as Khaonan's own.

## Likely conflicts (S8a2 and the channel guard merge first)

- `src/engine/bots.ts`: S8a2 (pet moves, traps, Disengage), the channel guard (`planMove` around the four `movePoint` calls). This
  plan edits only the charmed branch (l.422–440) and the comment at l.504–506; re-find them by text.
- `src/engine/stream.ts`: the channel guard's `channelWait`, S8a2's pet events; this plan adds `charmAi`.
- `src/engine/spells/runner.ts` head comment (open points): the channel guard settles its S7c1b point; this plan removes the S6c1
  stand-in point.
- `src/engine/charm.ts`, `tests/engine-hun-charm-row.test.ts`: S8a2's; Task 3 changes the signature.
- `src/engine/movement.ts`: S8a2 may add a pet follow; Task 9 adds the chase range.
- `tests/golden/marrowgar.json`: if S8a2 or the channel guard wrote golden on main, Task 0 re-saves the baseline.
- `docs/GAPS.md`, `docs/NIGHT-REPORT.md`: append-hot; this plan edits them in Task 17 only.

## Files

- Modify `src/engine/charm.ts` (S8a2's): a leaf; `prepareCharmAISpells`, `charmAlternatives`, `activeRanks`.
- Modify `tools/character-data.ts`: 71289, 73261 and the table's spells as cast ids; `charmSpells`; item resistances; resistance racials.
- Modify `src/engine/spells/data.ts`: `charmRowOf`.
- Create `src/engine/charmAi.ts`: the timer, the targets, the decision.
- Modify `src/engine/bots.ts`: the charmed branch; the form rule.
- Modify `src/engine/models.ts`: `CHARMED_STRIKE`.
- Modify `src/engine/bosses/deathwhisper/script.ts`: `applyDominateMind`; the comment at l.66.
- Modify `src/engine/spells/cast.ts`, `castable.ts`, `area.ts`, `scripts/priest.ts`: the enemy gates through `isEnemyOf`; AURAS_BUILT.
- Modify `src/engine/spells/friendly.ts`: `isEnemyOf`.
- Modify `src/engine/spells/melee.ts`: `pvpTable`, the victim's armour from its sheet.
- Modify `src/engine/spells/swing.ts`: `startAttack(…, { charm: true })`; the player victim's boundary radius.
- Modify `src/engine/spells/rolls.ts`: `victimResistance`.
- Modify `src/engine/character/sheet.ts`, `specs.ts`: `resistances`; the resistance racials.
- Modify `src/engine/movement.ts`, `src/engine/types.ts`: chase range; the flee move.
- Modify `src/engine/stream.ts`: the `charmAi` event.
- Modify `src/engine/combat.ts`, `src/engine/spells/procs.ts`, `src/engine/spells/hooks.ts`, `src/engine/spells/runner.ts`: comments
  (SimpleCharmedAI → Player::UpdateCharmedAI), the stand-in for models only.
- Modify `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md` (l.423–427: a correction note).
- Modify `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts`: the `charm` suite.
- Create `tools/parity-charm.ts`, `tests/fixtures/charm/*.json`.
- Tests: create `tests/charm-helpers.ts` and `tests/engine-charm-*.test.ts` (each task names its file); modify
  `tests/engine-charmed-stand-in.test.ts`, `tests/engine-hun-charm-row.test.ts`.
- Docs: `docs/NIGHT-REPORT.md`, `docs/GAPS.md`, `docs/BROWSER-TEXT.md` (if the lab check finds text).

---

### Task 0: Re-check the plan against the merged code

**Files:** none changed (scratchpad and `.golden-before/` only).

- [ ] **Step 1: The merge state.** `git log --oneline -20` and `git log --merges --oneline -6`. Expected: the hunter S8a2 merge is in
  `training-engine`. If not, stop and ask the controller (guard c: this plan assumes it; S8a2 and this stage never run together). Note
  whether the channel guard (`docs/superpowers/plans/2026-12-07-channel-guard.md`) is merged and whether it declared a golden step.

- [ ] **Step 2: charm.ts as S8a2 left it.** `sed -n 1,200p src/engine/charm.ts` and `cat tests/engine-hun-charm-row.test.ts`. Record:
  the exported names, the `CharmSlots` field names (this plan uses `stun, rootOrFear, instant1, instant2, cast1, cast2, dot, charge,
  immunity, fastRun`; if S8a2 named them otherwise, use S8a2's names everywhere below), where it takes its records from, and whether
  its input is top ranks only. If charm.ts does not exist, Task 3 creates it with the names above.

- [ ] **Step 3: Re-find every code line this plan edits.** Run each and compare with the plan:
  - `git grep -n "charmedStandIn\|charmed(module" -- src/engine` (bots.ts charmed branch, combat.ts, procs.ts, hooks.ts);
  - `git grep -n "SimpleCharmedAI" -- src docs/superpowers/specs` (the texts Task 14 corrects);
  - `git grep -n "isAttackable(world" -- src/engine/spells` (the enemy gates of Task 5; the table in Task 5 lists which change);
  - `git grep -n "dominateMind\|71289" -- src/engine` and `sed -n 325,345p src/engine/bosses/deathwhisper/script.ts`;
  - `git grep -n "export function chase\|kind: \"chase\"" -- src/engine` (Task 9);
  - `git grep -n "export function startAttack" -A3 -- src/engine/spells/swing.ts`;
  - `git grep -n "applyInputs\|charms.some" -- src/training` (Task 13).
  A difference in a line number only: use the new one. A difference in meaning (a function renamed, a branch moved, S8a2 changed the
  charmed branch): stop and report before Task 1.

- [ ] **Step 4: Re-check the server lines.** `sed -n 92,103p` and `sed -n 1977,2220p` of `.pb-build/src/server/game/Entities/Player/PlayerUpdates.cpp`;
  `sed -n 15893,16004p` and `sed -n 3170,3205p` of `…/Player/Player.cpp`; `sed -n 1157,1188p .pb-build/src/server/game/Spells/SpellInfo.cpp`.
  Expected as in "The sources". If the checkout moved, update every citation in the code you write.

- [ ] **Step 5: The baselines.** Run `node tools/golden.ts` → `all 36 runs identical` (if not: stop, the tree is not clean). Then
  `node tools/golden.ts --save .golden-before/charm`. Then the sims before, saved for Task 17:

```bash
for d in 10n 10h 25n 25h; do for s in 1 7 42; do
  node tools/sim.ts --dps --playbook server/playbooks/deathwhisper.json --difficulty $d --seeds $s --seconds 600 \
    > "$SCRATCH/charm-before-$d-$s.txt"
done; done
```

  (`$SCRATCH` is the session scratchpad; the playbook is read, never edited.) Expected: the files exist; note each kill time.

- [ ] **Step 6: Report** to the controller: the merge state, the charm.ts shape, any changed line, the baselines' paths. No commit.

---

### Task 1: Dominate Mind 71289 and its scale aura 73261 as runner auras (spec build step 1, first half)

**What AzerothCore does:** DW l.399–405: `CastSpell(target, 71289, true)`; SpellHitTarget (DW l.651–655) casts 73261 at the target
with bp0 = 100. 71289: effect 0 AOE_CHARM 177, effect 1 MOD_DAMAGE_PERCENT_DONE 79 (misc 127, +200), effect 2 MOD_HEALING_PCT 118
(+500, healing **taken**, U l.9483–9499; SAE l.183). spell_linked_spell (−71289, −73261) removes 73261 with 71289 (SP base l.52).

**Files:**
- Modify: `tools/character-data.ts` (cast ids), `src/engine/spells/cast.ts` (AURAS_BUILT), `src/engine/bosses/deathwhisper/script.ts`
- Create: `tests/charm-helpers.ts`, `tests/engine-charm-aura.test.ts`

- [ ] **Step 1: Export both spells.** In `tools/character-data.ts`, after the S7a1 line `for (const id of Object.values(SPECIFIC_MOD_CASTS).flat()) castIds.add(id);`, add:

```ts
// Charmed runners Task 1: Lady Deathwhisper's Dominate Mind 71289 and its scale aura 73261 (boss_lady_deathwhisper.cpp l.399–405,
// l.651–655) as runner auras on the charmed: their records (AOE_CHARM, +200 % damage done, +500 % healing taken; MOD_SCALE) and the
// spell_linked_spell row (−71289, −73261) that removes the scale aura with the charm (spell_linked_spell.sql l.52).
for (const id of [71289, 73261]) castIds.add(id);
```

  Run `node tools/character-data.ts`. Expected: it ends without error; `node -e 'const D=require("./src/generated/characters.json");console.log(JSON.stringify(D.spells[71289].effects.map(e=>[e.i,e.effect,e.aura,e.points,e.misc])), D.removeLinks[71289])'`
  prints effect 0 aura 177, effect 1 aura 79 points 200 misc 127, effect 2 aura 118 points 500, and `[73261]` (or the export's form of
  the remove link). If the remove link is missing, the export's removeLinks reader skips spells outside a set: add 71289 there.

- [ ] **Step 2: Write the failing test.**

```ts
// tests/charm-helpers.ts
// A world with a charm for the charmed-runners tests: Marrowgar 10N from the frozen golden playbook, 20 s into the fight, with the
// module's charms set to Dominate Mind for the test's duration (the stand-in test's pattern, tests/engine-charmed-stand-in.test.ts).
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

export const DOMINATE_MIND = 71289, SCALE_AURA = 73261;

export function charmWorld(seed = 1, seconds = 20_000) {
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ seed, start: "pull", difficulty: "10n", playbook });
  run(world, seconds, systems);
  const unit = (name: string): Unit => { const u = inWorld(world).find((x) => x.name === name); if (!u) throw new Error(`no ${name}`); return u; };
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  return { world, systems, unit, boss };
}

/** Runs `body` with Marrowgar's module charming by Dominate Mind (restored after, also on a throw). */
export function withCharms<T>(body: () => T): T {
  const module = bossOf("marrowgar") as { charms: readonly number[] };
  const before = module.charms;
  module.charms = [DOMINATE_MIND];
  try { return body(); } finally { module.charms = before; }
}

export const holds = (u: Unit, spell: number): boolean => u.auras.some((a) => a.spell === spell);
export type { World, Unit };
```

```ts
// tests/engine-charm-aura.test.ts
// Charmed runners Task 1: 71289 as a runner aura (+200 % damage done, +500 % healing taken) and 73261 removed with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { heal } from "../src/engine/combat.ts";
import { healTakenModifier } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, holds, DOMINATE_MIND, SCALE_AURA } from "./charm-helpers.ts";

test("71289's record: AOE_CHARM, +200 % damage done (all schools), +500 % healing taken", async () => {
  const { recordOf } = await import("../src/engine/spells/data.ts");
  const e = recordOf(DOMINATE_MIND)!.effects.map((x) => [x.i, x.aura, x.points, x.misc]);
  assert.deepEqual(e, [[0, 177, e[0]![2], e[0]![3]], [1, 79, 200, 127], [2, 118, 500, e[2]![3]]]);
});

test("a heal at a charmed runner is six times the heal (MOD_HEALING_PCT +500, U l.9483–9499)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  assert.ok(casterState(khaonan), "a runner unit");
  applyDominateMind(world, boss, khaonan);
  khaonan.hp = 1000;
  const before = khaonan.hp;
  heal(world, boss, khaonan, 0, 1000);
  assert.equal(khaonan.hp - before, 6000);
}));

test("a model unit under the charm takes six times the heal (combat.ts healTakenModifier)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const model = unit("Yegos");
  assert.equal(casterState(model), undefined, "a model unit");
  applyDominateMind(world, boss, model);
  assert.equal(healTakenModifier(model), 6);
}));

test("the scale aura comes with the charm and goes with it (spell_linked_spell −71289 → −73261)", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const durgur = unit("Durgur");
  applyDominateMind(world, boss, durgur);
  assert.ok(holds(durgur, DOMINATE_MIND) && holds(durgur, SCALE_AURA));
  run(world, 12_100, systems);
  assert.ok(!holds(durgur, DOMINATE_MIND) && !holds(durgur, SCALE_AURA));
}));
```

  (Yegos is the Balance druid model in the golden raid; if Task 0 found another model name, use any `casterState === undefined` player.)

- [ ] **Step 3: Run it to see it fail.** `node --test tests/engine-charm-aura.test.ts`. Expected: FAIL, `applyDominateMind` is not exported.

- [ ] **Step 4: AURAS_BUILT.** In `src/engine/spells/cast.ts`, add AOE_CHARM 177 and MOD_SCALE 61 to `AURAS_BUILT` (l.193) with a comment:

```ts
// Charmed runners Task 1: SPELL_AURA_AOE_CHARM 177 (HandleCharmConvert SAE l.3787–3799 → Unit::SetCharmedBy) is the charm state, which the
// engine keeps as the boss module's charms (bots.ts charmed, friendly.ts charmerOf) and its start and end (charmAi.ts, auraHooks); its
// handler has nothing else to do here. SPELL_AURA_MOD_SCALE 61 (73261's +100 % size) changes the model's size only: nothing to compute.
```

  If `AURA` in mods.ts lacks the two names, add `AOE_CHARM: 177, MOD_SCALE: 61` there.

- [ ] **Step 5: The script.** In `src/engine/bosses/deathwhisper/script.ts`, replace the body of the EVENT_DOMINATE_MIND loop
  (`emit(...spell...)`, `addAura(world, p, S.dominateMind, 12000, boss)`, `stopMoving(world, p)`) by `applyDominateMind(world, boss, p)`,
  and add the exported function:

```ts
/**
 * Dominate Mind on a player (l.399–405: CastSpell(target, 71289, true)) and, at its hit, the scale aura 73261 at +100 % (SpellHitTarget
 * l.651–655: CastCustomSpell(target, 73261, bp0 = 100, true)). Both are runner auras with their records (applyAura from her, its
 * duration the record's 12 s); spell_linked_spell (−71289, −73261) takes 73261 with the charm (spell_linked_spell.sql l.52). The
 * charm's start and end are charmAi.ts's listener. [I] No hit roll: a creature's triggered cast at a player is not built (cast.ts
 * checkCast), and the script's addAura before landed always too (docs/GAPS.md).
 */
export function applyDominateMind(world: World, boss: Unit, target: Unit): void {
  emit(world, { e: "spell", unit: boss.id, spell: S.dominateMind, target: target.id });
  applyAura(world, boss, target, spellInfo(S.dominateMind), world.time, unitRng(world, boss));
  applyAura(world, target, target, spellInfo(SCALE_AURA), world.time, unitRng(world, target), { amounts: { 0: 100 } });
}
const SCALE_AURA = 73261;
```

  Import `applyAura` from `../../spells/auras.ts`, `spellInfo` from `../../spells/data.ts`, `unitRng` from `../../rng.ts`. Correct the
  comment at l.66 to: `dominateMind: 71289, // not in 10N: a player fights for her for 12 s (+200 % damage done, +500 % healing taken)`.
  `stopMoving` moves to the charm's start (Task 12); until then keep `stopMoving(world, target)` after the two `applyAura` calls.
  If `applyAura` throws for a boss caster (it reads `auraEffectsOf(caster)` for the duration), the fix belongs in auras.ts: a caster
  without runner state has no spell mods (its `auraEffectsOf` is empty); report the change.

- [ ] **Step 6: Run the test.** `node --test tests/engine-charm-aura.test.ts`. Expected: PASS (4 tests). If the heal test gives 6000 only
  after the runner's taken step, also check it on a model unit's path (the third test).

- [ ] **Step 7: The suite.** `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` → `all 36 runs identical`. The Deathwhisper
  tests (`tests/engine-deathwhisper*.test.ts`) still pass: the charm now carries a `since`; if a test relied on the model aura's
  shape, adapt the test, not the engine, and report it.

- [ ] **Step 8: Commit** (controller): `git add tools/character-data.ts src/engine/spells/cast.ts src/engine/spells/mods.ts src/engine/bosses/deathwhisper/script.ts tests/charm-helpers.ts tests/engine-charm-aura.test.ts`
  with message `Charmed runners Task 1: Dominate Mind and its scale aura as runner auras`.

---

### Task 2: The model bots' stand-in (spec build step 1, second half)

**What AzerothCore does:** `UpdateCharmedAI` has no healing branch (PU l.1977–2194). The model bots have no spells, so they keep the
stand-in [Fable, Q9]: one strike a second at the nearest player, the +200 % through the charm aura, an explicit healer figure [I].

**Files:**
- Modify: `src/engine/models.ts`, `src/engine/bots.ts` (the charmed branch, model units only)
- Create: `tests/engine-charm-models.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-models.test.ts
// Charmed runners Task 2: a charmed model strikes the nearest player at CHARMED_STRIKE × the charm's MOD_DAMAGE_PERCENT_DONE; a model
// healer strikes too (no "heal the boss": PU l.1977–2194 has no healing branch) [Fable, 6 Dec 2026, Q8, Q9].
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { CHARMED_STRIKE } from "../src/engine/models.ts";
import { charmedDoneFactor } from "../src/engine/bots.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

test("CHARMED_STRIKE gives every role a figure above 0, the healer's marked [I]", () => {
  for (const [role, dps] of Object.entries(CHARMED_STRIKE)) assert.ok(dps > 0, role);
});

test("the charm's factor is AddPct(1, 200) = 3 from 71289's effect 1", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const model = inWorld(world).find((u) => u.kind === "player" && u.alive && !casterState(u))!;
  assert.equal(charmedDoneFactor(model), 1);
  applyDominateMind(world, boss, model);
  assert.equal(charmedDoneFactor(model), 3);
}));

test("a charmed model healer heals nobody and strikes a player", () => withCharms(() => {
  const { world, systems, boss } = charmWorld();
  const healer = inWorld(world).find((u) => u.kind === "player" && u.alive && u.role === "healer" && !casterState(u))!;
  applyDominateMind(world, boss, healer);
  const from = world.events.length;
  run(world, 6000, systems);
  const events = world.events.slice(from);
  assert.deepEqual(eventsOf(events, "heal").filter((e) => e.source === healer.id && e.unit === boss.id), [], "no heal at the boss");
  assert.ok(eventsOf(events, "damage").some((e) => e.source === healer.id && world.units[e.unit]!.kind === "player"), "a strike at a player");
}));
```

  If the golden raid has no model healer (all healers on the runner), build the third test with `healer.role = "healer"` on a model
  ranged unit and say so in the test's comment.

- [ ] **Step 2: Run it to see it fail.** Expected: FAIL (`CHARMED_STRIKE`, `charmedDoneFactor` not exported).

- [ ] **Step 3: models.ts.** Add after MODELS:

```ts
/**
 * [I] A charmed model's stand-in strike, damage per second by role (bots.ts; charmed runners [Fable, 6 Dec 2026, Q9]): the model's dps,
 * and for the healer an explicit figure, since a model healer deals 0 and must not strike for 0 silently. The server's charmed healer
 * casts its own damage spells (PU l.2077–2152); 1500 a second stands for that until the models are calibrated.
 */
export const CHARMED_STRIKE: Record<Role, number> = { tank: 2500, healer: 1500, melee: 5000, ranged: 5000, hunter: 5000 };
```

- [ ] **Step 4: bots.ts.** Export the factor and rewrite the model part of the charmed branch (the runner part stays until Task 12):

```ts
/**
 * The charm's damage done on a charmed model's stand-in strike: AddPct of each held runner aura's MOD_DAMAGE_PERCENT_DONE whose misc holds
 * the physical school (71289 effect 1: +200, misc 127), as Unit::MeleeDamageBonusDone's TOTAL_PCT reads it (U l.10019–10037). 1 without.
 */
export function charmedDoneFactor(unit: Unit): number {
  let factor = 1;
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    for (const e of recordOf(a.spell)?.effects ?? []) if (AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_DAMAGE_PERCENT_DONE && (e.misc & 1)) factor = addPct(factor, heldAmount(a, e));
  }
  return factor;
}
```

  In the charmed branch, for a unit without runner state (`!spells`), replace the `model.hps > 0 … heal(world, bot, b, …)` / `else
  strike(…model.dps * 3…)` block with:

```ts
        // A model has no spells: the stand-in strike, one a second's worth each step at the nearest player in reach [Fable, Q9]; the
        // +200 % is the charm aura's (charmedDoneFactor). No heal at the boss: UpdateCharmedAI has no healing branch (PU l.1977–2194).
        const victimUnit = inWorld(world).filter((u) => u.kind === "player" && u.alive && u !== bot && !charmed(module, u) && inReach(bot, u))
          .sort((x, y) => dist(x.pos, bot.pos) - dist(y.pos, bot.pos) || x.id - y.id)[0];
        if (victimUnit) strike(world, bot, victimUnit, CHARMED_STRIKE[bot.role] * charmedDoneFactor(bot) * seconds, 0, { charmedStandIn: true });
```

  Keep the runner units' old stand-in (`spells` defined) unchanged for now: `strike(…, MODELS[bot.role].dps * 3 * seconds, …)` stays
  for them until Task 12. Import `CHARMED_STRIKE` from models.ts, `recordOf, AURA_EFFECTS` from spells/data.ts, `AURA, addPct, heldAmount`
  from spells/mods.ts. `heal` is still imported by the healer model path.

- [ ] **Step 5: Run the test** → PASS. **Step 6:** `npm test`, `npx tsc --noEmit -p .`, golden identical.

- [ ] **Step 7: Commit** (controller): `src/engine/models.ts src/engine/bots.ts tests/engine-charm-models.test.ts`,
  `Charmed runners Task 2: the models' stand-in with the charm aura's +200 %, no heal at the boss`.

---

### Task 3: The charm spell table per premade (spec build step 2) — then STOP for Fable

**What AzerothCore does:** P l.15893–16004 over the Active spells (P l.3170–3205, SI l.1157–1188), at login (PS l.5717).

**Files:**
- Modify: `src/engine/charm.ts` (S8a2's) to a leaf; `tools/character-data.ts`; `src/engine/spells/data.ts`;
  `tests/engine-hun-charm-row.test.ts` (the call's new signature)
- Create: `tests/engine-charm-table.test.ts`

- [ ] **Step 1: The leaf.** charm.ts imports nothing that imports `characters.json`. Its API (keep S8a2's names if they differ):

```ts
// src/engine/charm.ts
// Player::PrepareCharmAISpells (P l.15893–16004) as a pure function over records given by the caller, so that tools/character-data.ts
// (which has every Spell.dbc record) computes each premade's table and the engine reads the export (data.ts charmRowOf). A leaf: no
// JSON import. The slots are PH l.907–920's.

export interface CharmRecord {
  id: number; family: number; attributes: number; attributesEx: readonly number[]; stances: number;
  /** CalcCastTime() without a caster (SI l.2778–2792): the SpellCastTimes base, + 500 for a ranged-slot spell that is not auto-repeat. */
  castTime: number;
  baseLevel: number; spellLevel: number; maxLevel: number; powerType: number;
  effects: readonly { i: number; effect: number; aura: number; points: number; dieSides: number; perLevel: number }[];
  /** NeedsComboPoints (SPELL_ATTR1_REQ_COMBO_POINTS1|2). */
  comboPoints: boolean;
}
export interface CharmSlots { stun: number; rootOrFear: number; instant1: number; instant2: number; cast1: number; cast2: number; dot: number; charge: number; immunity: number; fastRun: number }
export type CharmSlot = keyof CharmSlots;
export interface CharmLookup { record(id: number): CharmRecord; nextRank(id: number): number | undefined; isHighRankOf(a: number, b: number): boolean }
```

  `prepareCharmAISpells(spells: readonly number[], look: CharmLookup, opts: { level: number; coin: () => 0 | 1; roll: (min: number, max: number) => number }): CharmSlots`
  follows P l.15893–16004 line by line, in the given order:
  - skip: `!family`, passive (SPELL_ATTR0_PASSIVE 0x40), `comboPoints`, `stances && !(attributesEx[1] & SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED)`,
    `castTime / 1000 > 3`;
  - per effect i in order: SCHOOL_DAMAGE 2 → `CalculateSpellDamage` = CalcValue's level part (SI l.419–430: level clamped to maxLevel /
    baseLevel, minus max(baseLevel, spellLevel), × perLevel, int32) + the die (SI l.433–448: 0 → 0, 1 → +1, else `opts.roll(1, dieSides)`);
    `ApplyEffectModifiers` (SI l.461) is **not** applied [I] [Open question 3]; `offset = cast ? 2 : 0`, `dmg = int32(dmg / cast)` in
    seconds; the two-slot update exactly as l.15929–15948, `urand(0, 1)` → `opts.coin()`; then `break`;
  - else SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT (attributesEx[6] bit, SharedDefines) → charge, break; else aura 31 → fastRun, break; aura 39 →
    immunity, break; aura 3 → if `0 < CalculateSpellDamage` → dot, break (periodic_damage is never raised, l.15961–15966); aura 12 → stun,
    break; aura 26 or 7 → rootOrFear, break;
  - then each slot climbs `nextRank` while the next rank is in `spells` (l.15990–16003).

  `activeRanks(known: readonly number[], look: { chainOf(id: number): readonly number[]; record(id: number): CharmRecord }): number[]`:
  for each known spell, its chain from the first rank up to it when the spell is "stackable with ranks" (SI l.1157–1188: not passive,
  powerType 0 (mana) or −2 (health), not a druid form (family 7 with an APPLY_AURA MOD_SHAPESHIFT), not a paladin APPLY_AREA_AURA_RAID 65);
  the spell alone otherwise; sorted ascending, no duplicates.

  `charmAlternatives(spells, look, level): Record<CharmSlot, number[]>`: the single-assignment slots: every spell that reaches that
  slot's branch (after its own climb); the damage pairs: the union over 4096 orders from a seeded Fisher–Yates (seed 1) of `spells`, each
  run with `coin` from the same stream and `roll` at both die ends alternately [I]. Sorted ascending.

- [ ] **Step 2: The export.** In `tools/character-data.ts`, after the known-spells block (l.373–471), add a block that builds a
  `CharmLookup` from Spell.dbc (`spellDbc`, the chains `chainOfSpell`, `castTimes`; the same field indices the file already reads) and
  writes, for each premade key that has a runner rotation (deathknight:tank, mage:ranged, druid:healer, paladin:tank, priest:healer; and
  hunter:hunter if S8a2 pinned his row), using the **unfiltered** known set (keep it: store `knownAll` before the highest-rank filter at
  l.469):

```ts
// Charmed runners Task 3: each premade's charm table (Player::PrepareCharmAISpells P l.15893–16004 over its Active spells, P l.3170–3205
// and SpellInfo::ComputeIsStackableWithRanks SI l.1157–1188), the pick in ascending id with the lowest id on a tie [I] [Fable, 6 Dec 2026,
// Q3], and every spell the server could put in each slot under another map order or urand outcome (the capture compares against these).
const charmSpells: Record<string, { slots: CharmSlots; alternatives: Record<CharmSlot, number[]> }> = {};
for (const key of CHARM_PREMADES) {
  const spells = activeRanks(knownAll.get(key)!, lookup);
  const slots = prepareCharmAISpells(spells, lookup, { level: LEVEL, coin: () => 0, roll: (min) => min });
  charmSpells[key] = { slots, alternatives: charmAlternatives(spells, lookup, LEVEL) };
  console.log(`charm table ${key}: ${JSON.stringify(slots)}`);
  for (const id of Object.values(slots)) if (id) castIds.add(id);
}
```

  `CHARM_PREMADES` is a constant in charm.ts (`["deathknight:tank", "mage:ranged", "druid:healer", "paladin:tank", "priest:healer"]`,
  extended by each later class's stage). The block must run before `castIds` is folded into `spellIds` (move it above l.282 or add the
  slot ids to `spellIds` too). Write `charmSpells` into the output object. In `src/engine/spells/data.ts`:

```ts
/** A premade's charm table (charm.ts, exported by tools/character-data.ts; charmed runners Task 3): an export without it is an error. */
export function charmRowOf(key: string): { slots: CharmSlots; alternatives: Record<CharmSlot, number[]> } {
  if (!D.charmSpells) throw new Error("characters.json has no charmSpells (run node tools/character-data.ts)");
  const row = D.charmSpells[key];
  if (!row) throw new Error(`${key}: no charm table (charm.ts CHARM_PREMADES; that class's stage adds its row)`);
  return row;
}
```

- [ ] **Step 3: Run the export and hand-check the five rows.** `node tools/character-data.ts 2>&1 | grep "charm table"`. For each premade,
  check every slot by hand against the record (`node -e` on Spell.dbc through the export's record or `.pb-build/data/sql` where it holds
  the spell): the effect that matched, the damage or damage per second, the climb. The spec's expectations [I]: paladin Divine Shield and
  Hammer of Justice, mage Frost Nova, Ice Block and Frostbolt, druid Moonfire and Entangling Roots, priest Psychic Scream. Expected surprise
  to look for: Valdris's fast-run slot (Unholy Presence 48265 if its effects hold MOD_INCREASE_SPEED 31; it is a presence, see Open
  question 1).

- [ ] **Step 4: Write the pinned test** with the numbers the export printed and Step 3 confirmed:

```ts
// tests/engine-charm-table.test.ts
// Charmed runners Task 3: each runner premade's charm table (P l.15893–16004), pinned after the hand check of <date> (the night report
// has the counts), with the alternatives the capture compares against.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmRowOf } from "../src/engine/spells/data.ts";
import { checkCastable } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";

const ROWS: Record<string, Record<string, number>> = {
  // Filled from Step 3, e.g. "mage:ranged": { stun: 0, rootOrFear: 42917, instant1: …, … },
};

for (const [key, want] of Object.entries(ROWS)) {
  test(`${key}'s charm table`, () => {
    const { slots, alternatives } = charmRowOf(key);
    assert.deepEqual(slots, want);
    for (const [slot, id] of Object.entries(slots)) if (id) assert.ok(alternatives[slot as keyof typeof alternatives].includes(id), `${slot}: the pick is one of its alternatives`);
  });
}

test("the Death Knight walks top ranks only, a mana user every rank (SI l.1157–1188)", () => {
  // Filled from Step 3: one DK chain whose lower rank is absent from the input, one mage chain whose lower ranks are present.
});

test("every spell in a table is buildable by the runner (an export error names it, never dropped) [Fable, 6 Dec 2026, Q2]",
  { todo: "Task 11 (4b): the spells Fable has seen" }, () => {
    for (const key of Object.keys(ROWS)) for (const id of Object.values(charmRowOf(key).slots)) if (id) checkCastable(spellInfo(id), false);
  });
```

  The `todo` comes off in Task 11 when every listed spell is built. Update `tests/engine-hun-charm-row.test.ts` to the new signature
  (the hunter's row through `charmRowOf("hunter:hunter")` if the export carries it, else the leaf call with an explicit lookup); if the
  rank walk changes his pinned row, the data wins: pin the new row, put the old one in the alternatives, and report it.

- [ ] **Step 5:** `node --test tests/engine-charm-table.test.ts tests/engine-hun-charm-row.test.ts` → PASS (one todo). `npm test`,
  `npx tsc --noEmit -p .`, golden identical.

- [ ] **Step 6: Commit** (controller): `src/engine/charm.ts tools/character-data.ts src/engine/spells/data.ts tests/engine-charm-table.test.ts tests/engine-hun-charm-row.test.ts`,
  `Charmed runners Task 3: the charm spell table per premade, with its alternatives`.

- [ ] **Step 7: CHECKPOINT A — report the real list to Fable** [Fable, 6 Dec 2026, Q2]. The controller sends Fable, per premade: the
  ten slots, each slot's alternatives, which of the spells the runner builds today (KITS or SCRIPT_CASTS) and which it does not, and the
  presence/form findings. Task 11 (4b) waits for her answer. Tasks 4–10 may run meanwhile.

---

### Task 4: Shapeshifts off at the charm; the form back by a cast (spec build step 3)

**What AzerothCore does:** `SetCharmedBy` on a player charmed by a non-player: `RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT)` (U
l.14487–14488). Nothing re-applies it at the end; PB's restoration strategy recasts "tree form" (PB Ai/Class/Druid/Strategy/
RestoDruidStrategy.cpp l.19–20: trigger "no healer dps strategy" → "tree form" 5.0; l.29 at 34.1 under "party member critical health")
[Fable, Q7].

**Design (ours, pending Open question 1):** a runner unit's form is its sheet's self buff (SPECS.self, `Sheet.form`). At the charm the
sheet is remade `without` the form self buff (CharacterInput.without, sheet.ts l.71: "the caster-form segment (without the form 33891, so
without what the form brings)"); the form's owned area aura (Tree of Life's 34123) leaves with it (the same path as death, combat.ts
l.494–497 `leaveOwnedAreas`). After the charm, a bots.ts form rule asks the runner to cast the form spell (`requestCast` with
`first: true`, as PB's trigger above the defaults); the cast takes its cost, GCD and cast time, and its hit puts the form back on the
sheet (the remade sheet without `without`). A model unit: the same removal at the charm, and the form back at its end [I] (models have no
casts; [Open question 4]).

**Files:**
- Modify: `src/engine/charmAi.ts` (create the file here with `removeForms` and `restoreModelForm`), `src/engine/bots.ts` (the form rule),
  `src/engine/spells/cast.ts` (a form spell's hit on the caster's sheet), `src/engine/character/specs.ts` (KITS `druid:healer` gains 33891)
- Create: `tests/engine-charm-forms.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-forms.test.ts
// Charmed runners Task 4: a player charmed by a creature loses every shapeshift (U l.14487–14488) and does not get it back at the end; the
// runner's form rule recasts it (PB RestoDruidStrategy.cpp l.19–20, l.29) [Fable, 6 Dec 2026, Q7].
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

const TREE = 33891, TREE_FORM = 2;

test("Khaonan leaves Tree of Life at the charm", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  assert.equal(khaonan.sheet!.form, TREE_FORM);
  applyDominateMind(world, boss, khaonan);
  assert.equal(khaonan.sheet!.form, 0);
  assert.ok(!khaonan.sheet!.auras.includes(TREE));
}));

test("the form is not back at the charm's end; the form rule casts Tree of Life after it, with its cost", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const khaonan = unit("Khaonan");
  applyDominateMind(world, boss, khaonan);
  run(world, 12_000, systems);
  const end = world.time;
  assert.equal(khaonan.sheet!.form, 0, "not re-applied by the charm's end");
  const manaBefore = khaonan.power!;
  run(world, 3000, systems);
  const cast = eventsOf(world.events, "spell").find((e) => e.unit === khaonan.id && e.spell === TREE && e.t >= end);
  assert.ok(cast, "the form rule cast Tree of Life");
  assert.equal(khaonan.sheet!.form, TREE_FORM);
  assert.ok(khaonan.power! < manaBefore + 5000, "its cost was taken (mana moved by its cost, regen aside)");
}));

test("a unit never charmed never casts its form (the rule fires only without the form): golden-neutral", () => {
  const { world, systems, unit } = charmWorld();
  run(world, 10_000, systems);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === unit("Khaonan").id && e.spell === TREE).length, 0);
});
```

- [ ] **Step 2: Run it** → FAIL.

- [ ] **Step 3: removeForms.** Create `src/engine/charmAi.ts` with (Task 10 adds the AI to it):

```ts
// The charm of a player by a creature (Lady Deathwhisper's Dominate Mind): its start and end (Unit::SetCharmedBy U l.14297–14499,
// RemoveCharmedBy U l.14501–14626) and Player::UpdateCharmedAI (PU l.1977–2194) on its 1 s timer (PU l.92–103), for runner units.

import type { Unit, World } from "./types.ts";
import { specOf } from "./character/specs.ts";
import { remadeSheet } from "./character/held.ts";
import { recordOf, AURA_EFFECTS } from "./spells/data.ts";
import { AURA } from "./spells/mods.ts";
import { castHooks } from "./spells/hooks.ts";

/** The spec's self buffs that are a shapeshift (an APPLY_AURA SPELL_AURA_MOD_SHAPESHIFT 36): Tree of Life 33891, Moonkin, Cat, Bear. */
export const formBuffsOf = (unit: Unit): number[] =>
  unit.role ? specOf(unit.cls!, unit.role).self.filter((id) => (recordOf(id)?.effects ?? []).some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT)) : [];

/**
 * SetCharmedBy's RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT) for a player charmed by a non-player (U l.14487–14488): the sheet remade
 * without its form self buff (and so without what the form brings, sheet.ts CharacterInput.without), its owned area auras off (Tree of
 * Life's 34123, as at death: castHooks.leaveOwnedAreas). Nothing puts it back at the charm's end (U l.14501–14626) [Fable, Q7].
 */
export function removeForms(world: World, unit: Unit, at: number): void {
  const forms = formBuffsOf(unit).filter((id) => unit.sheet?.auras.includes(id));
  if (!forms.length || !unit.sheet) return;
  castHooks.leaveOwnedAreas?.(world, unit, at);
  unit.sheet = remadeSheet(unit.name, unit.sheet, { ...unit.sheet.input, without: [...(unit.sheet.input.without ?? []), ...forms] });
}

/** The form back on the sheet: a runner's form spell's hit on itself (cast.ts), or a model's at the charm's end [I] [Open question 4]. */
export function restoreForm(unit: Unit, form: number): void {
  if (!unit.sheet) return;
  const without = (unit.sheet.input.without ?? []).filter((id) => id !== form);
  unit.sheet = remadeSheet(unit.name, unit.sheet, { ...unit.sheet.input, without });
}
```

  If `remadeSheet` does not keep the runner's held auras folded (held.ts `refreshHeld`), call `refreshHeld(world, unit, at)` after it, as
  enableCaster does (runner.ts l.137–138). If the area aura 34123 is re-created by the next area map from the sheet, check that it is
  not while the form is off (the test asserts `sheet.auras`; add an assertion on 34123 on a party member if the area map holds it).

- [ ] **Step 4: The form spell's hit.** In `src/engine/spells/cast.ts`, where an APPLY_AURA effect is applied at the caster in
  `hitTarget`, a SPELL_AURA_MOD_SHAPESHIFT aura of a spell that is the caster's spec form self buff (`formBuffsOf(caster)`) calls
  `restoreForm(caster, spell.id)` instead of `applyAura` (the sheet holds the form, Fable's decision 4, 25 Nov 2026). Any other
  MOD_SHAPESHIFT aura stays an error (`AURAS_BUILT` does not hold 36). Add 33891 to `KITS["druid:healer"]` in specs.ts with a comment
  ("Tree of Life as a cast puts the sheet's form back: charmed runners Task 4"). checkKit at enable must pass for it.

- [ ] **Step 5: The form rule.** In `src/engine/bots.ts`, before the healer branch (`if (spells && bot.role === "healer")`), add:

```ts
    // The spec's form back after a charm took it (U l.14487–14488 removes it; nothing re-applies it): PB's form actions (RestoDruidStrategy
    // .cpp l.19–20 "tree form" whenever not in it; l.29 at 34.1 above the heals), as a request at the decider's next ask (REQUEST_FIRST).
    // Only a unit without its form asks, which only a charm makes: golden-neutral.
    if (spells && fighting && !spells.casting) {
      const form = formBuffsOf(bot).find((id) => !bot.sheet!.auras.includes(id));
      if (form !== undefined && canCast(world, bot, { spell: form, target: bot.id }, world.time) === null) requestCast(bot, { spell: form, target: bot.id }, world.time, { first: true });
    }
```

- [ ] **Step 6: Wire the removal.** In charmAi.ts, register the charm's start for now (Task 12 adds the rest of the start and end):

```ts
auraHooks.on((world, unit, aura, applied, at) => {
  if (unit.kind !== "player" || !world.boss || !bossOf(world.boss).charms.includes(aura.spell)) return;
  if (applied) removeForms(world, unit, at);
  else if (!casterState(unit)) for (const id of formBuffsOf(unit)) restoreForm(unit, id);
});
```

  Make sure charmAi.ts is imported by the scenario (import it from bots.ts).

- [ ] **Step 7:** the test → PASS; `npm test`; `npx tsc --noEmit -p .`; golden identical (the third test is its unit-level twin). If
  golden changes, stop: the rule fired without a charm.

- [ ] **Step 8: Commit** (controller): `src/engine/charmAi.ts src/engine/bots.ts src/engine/spells/cast.ts src/engine/character/specs.ts tests/engine-charm-forms.test.ts`,
  `Charmed runners Task 4: shapeshifts off at the charm, the form recast after it`.

---

### Task 5: Spells and areas at a charmed player (spec build step 4a, part 1)

**What AzerothCore does:** `_IsValidAttackTarget` (U l.10554–10684): a charmed player has the charmer's faction (U l.14377–14378) and
no affecting player, so he and the raid are hostile both ways; two under the same charmer are friends (friendly.ts l.29–57 already
models the assist side). The spell's explicit target check (SI l.1884–1900) and the area checks (S l.9411–9416) ask the same.

**Files:**
- Modify: `src/engine/spells/friendly.ts` (`isEnemyOf`), `src/engine/spells/castable.ts`, `src/engine/spells/cast.ts`,
  `src/engine/spells/area.ts`, `src/engine/spells/scripts/priest.ts`
- Create: `tests/engine-charm-pvp-spells.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-pvp-spells.test.ts
// Charmed runners Task 5: a player is an enemy of a player only through a charm (_IsValidAttackTarget U l.10554–10684): a charmed member
// may be targeted by the raid's hostile spells and areas and may target them; nobody else changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { isEnemyOf } from "../src/engine/spells/friendly.ts";
import { canCast } from "../src/engine/spells/runner.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

const AVENGERS_SHIELD = 48827;

test("isEnemyOf: no player is the enemy of a player without a charm; a charmed one is, both ways; two under one charmer are not", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const [a, b, c] = [unit("Durgur"), unit("Valdris"), unit("Almaamanar")];
  assert.equal(isEnemyOf(world, a, b), false);
  applyDominateMind(world, boss, a);
  assert.equal(isEnemyOf(world, a, b), true);
  assert.equal(isEnemyOf(world, b, a), true);
  applyDominateMind(world, boss, c);
  assert.equal(isEnemyOf(world, a, c), false);
  assert.equal(isEnemyOf(world, a, boss), false, "the charmer is his friend");
}));

test("a hostile spell at a player: refused without a charm, castable at a charmed player", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  durgur.pos = { ...valdris.pos, x: valdris.pos.x + 5 };
  assert.equal(canCast(world, durgur, { spell: AVENGERS_SHIELD, target: valdris.id }, world.time), "target");
  applyDominateMind(world, boss, durgur);
  assert.notEqual(canCast(world, durgur, { spell: AVENGERS_SHIELD, target: valdris.id }, world.time), "target");
}));

test("the raid's area damage hits a charmed member and no uncharmed one", () => withCharms(() => {
  // A runner's area spell centred on a charmed member: cast.ts areaAround takes him; the same call without the charm takes no player.
  // Fill with the area helper the S2/S6 tests use (Consecration 48819 or Death and Decay 49938 around the caster).
}));
```

  Complete the third test with the area path the existing tests drive (`tests/engine-pal-consecration*.test.ts` or the DK's D&D test):
  cast at a point by a charmed member, assert the damage events' victims.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: isEnemyOf.** In `src/engine/spells/friendly.ts`:

```ts
/**
 * Unit::_IsValidAttackTarget's reaction part for the runner (U l.10554–10684) from `by`'s side: a unit the raid fights (units.ts
 * isAttackable) when it is not a player; between two players, hostile only through a charm (charmerOf): a charmed player has his
 * charmer's faction and no affecting player (SetCharmedBy U l.14377–14378; GetAffectingPlayer O l.7541–7550), so he and the raid are
 * enemies both ways; two under the same charmer are not (IsFriendlyTo through GetCharmerOrOwnerOrSelf, U l.6901). Its charmer is no
 * enemy of the charmed.
 */
export function isEnemyOf(world: World, by: Unit, target: Unit): boolean {
  if (!target.alive || target === by) return false;
  const byCharmer = by.kind === "player" ? charmerOf(world, by) : null;
  if (target.kind !== "player") return byCharmer === target.id ? false : isAttackable(world, target);
  if (by.kind !== "player") return false;
  return byCharmer !== charmerOf(world, target);
}
```

  (Import `isAttackable` from `../units.ts`.) `charmerOf` throws without `world.boss`; guard it with `world.boss ? … : null` there if a
  test world has none.

- [ ] **Step 4: The gates.** Replace the enemy gates that ask "may a player's hostile spell take this unit" by `isEnemyOf(world, caster, u)`.
  The gates (7 Dec; Task 0 re-found them):

| File:line | Today | Change |
| --- | --- | --- |
| cast.ts l.588 `areaAround` | `isAttackable(world, u)` | `isEnemyOf(world, caster, u)` |
| cast.ts l.674 (chain candidates) | `isAttackable(world, u)` | `isEnemyOf(world, caster, u)` |
| cast.ts l.787 `rollHit` | `isPositiveSpell(spell) && !isAttackable(world, target)` | `… && !isEnemyOf(world, caster, target)` |
| cast.ts l.1966–1969 `checkCast` | creature caster throws; `enemy && unit.kind !== "player" && isAttackable` | `enemy && isEnemyOf(world, by, unit)`; the creature-caster throw stays |
| castable.ts l.174–176 (planCast) | throws for an enemy target without a unit definition | skip the throw when `target.kind === "player"` (a player has none; `targetFits` decides) |
| castable.ts l.282 (`checkNextMelee`), l.296, l.302 (`targetFits`) | `isAttackable(world, target)` | `isEnemyOf(world, caster, target)` |
| area.ts l.95 (persistent areas) | `isAttackable(world, u)` | `isEnemyOf(world, caster, u)` |
| scripts/priest.ts l.188 | `!isAttackable(world, explicit)` | `!isEnemyOf(world, caster, explicit)` |

  Do **not** change the threat and combat gates (they ask "has a threat list"): cast.ts l.1310 (`attacked`), l.1606, l.1642, melee.ts
  l.682, spellQueue.ts l.154 (the client's own target test; Task 13 checks the human never targets while charmed). Each changed line
  gets the comment `// isEnemyOf: a charmed player is an enemy (charmed runners Task 5)`.

- [ ] **Step 5:** the test → PASS. `npm test`; `npx tsc --noEmit -p .`; golden identical (no player is an enemy without a charm).

- [ ] **Step 6: Commit** (controller): `src/engine/spells/friendly.ts src/engine/spells/cast.ts src/engine/spells/castable.ts src/engine/spells/area.ts src/engine/spells/scripts/priest.ts tests/engine-charm-pvp-spells.test.ts`,
  `Charmed runners Task 5: a charmed player is an enemy of the raid, both ways`.

---

### Task 6: The player-versus-player white swing (spec build step 4a, part 2)

**What AzerothCore does:** `RollMeleeOutcomeAgainst` (U l.2990–3189) with a player attacker and a player victim: miss by
MeleeSpellMissChance (U l.14949–14996: GetUnitMissChance of the victim U l.3591–3604, 0.04 per skill point the victim lacks; the
attacker's hit, +19 for a dual-wield white swing); no dodge from behind for a player victim (l.3047–3049); parry and block from the front
only (l.3081–3084); none while the victim casts or is controlled (l.3065, l.3096, l.3112); **no glancing** (a player victim, l.3130–3134);
**no crushing** (a player attacker, l.3151–3155); crit GetUnitCriticalChance (U l.3629–3691) minus the victim's resilience (0 on PvE
gear, Task 7 refuses any). The victim's armour from its sheet. `Attack(target, true)` for any class (U l.7109–7262).

**Files:**
- Modify: `src/engine/spells/melee.ts` (`pvpTable`, the player victim's armour and boundary), `src/engine/spells/swing.ts`
  (`startAttack` charm option; `withinBoundaryRadius` for a player victim)
- Create: `tests/engine-charm-pvp-melee.test.ts`

- [ ] **Step 1: Write the failing test** (hand computation from the two sheets):

```ts
// tests/engine-charm-pvp-melee.test.ts
// Charmed runners Task 6: a player's white swing at a player (RollMeleeOutcomeAgainst U l.2990–3189): no glancing, no crushing, dodge
// only from the front half, the victim's armour.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pvpTable } from "../src/engine/spells/melee.ts";
import { charmWorld } from "./charm-helpers.ts";

test("Durgur at Valdris, face to face: the table from both sheets", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  valdris.facing = Math.atan2(durgur.pos.y - valdris.pos.y, durgur.pos.x - valdris.pos.x);
  const t = pvpTable(world, durgur, valdris, 0);
  const vs = valdris.sheet!, as = durgur.sheet!;
  assert.equal(t.glancing, null);
  assert.equal(t.crushing, null);
  assert.equal(t.dodge, Math.trunc(Math.fround(vs.realDodge * 100)) - Math.trunc(Math.fround(as.meleeExpertise[0] / 4) * 100));
  assert.equal(t.parry, Math.trunc(Math.fround(vs.realParry * 100)) - Math.trunc(Math.fround(as.meleeExpertise[0] / 4) * 100));
  // miss: 5 + the victim's missFromDefense, − the attacker's melee hit, + 0.04 × (the victim's defence − 400 attacker skill) when it lacks.
});

test("from behind: no dodge, parry or block for a player victim (l.3047–3049, l.3081–3084)", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  valdris.facing = Math.atan2(valdris.pos.y - durgur.pos.y, valdris.pos.x - durgur.pos.x);
  const t = pvpTable(world, durgur, valdris, 0);
  assert.deepEqual([t.dodge, t.parry, t.block], [0, 0, 0]);
});

test("a caster's swing starts with the charm option, and is refused without it (swing.ts startAttack)", async () => {
  const { startAttack } = await import("../src/engine/spells/swing.ts");
  const { world, unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  assert.throws(() => startAttack(mage, valdris.id, world.time), /not a melee spec/);
  startAttack(mage, valdris.id, world.time, { charm: true });
});
```

  Fill the miss line with the formula and the sheets' numbers; record the expected integers in the test's comment (n = 1 sheet pair).

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: pvpTable** in melee.ts, beside `playerTable`, from the attacker side of `playerTable` (weapon skill, the attacker's hit
  and crit, expertise, MOD_COMBAT_RESULT_CHANCE, MOD_ENEMY_DODGE) and the victim side of `creatureTable` (`checkPlayerVictim`'s sheet:
  missFromDefense, realDodge, realParry, block, defense; the casting/controlled rule). Doc comment with the lines above. Then in the
  swing's damage path (`swing` → the white swing's CalculateMeleeDamage), the victim's armour reduction reads `victim.sheet.armor` with
  the held armour auras (the sheet's `armor`, `armorReduction` in combat.ts reads a player's) when `victim.kind === "player"`, where l.410
  reads `creatureOf(world, victim).armor`. `playerTable`'s callers pick `pvpTable` for a player victim; `creatureVictim(victim)` keeps
  its throw for the other callers.

- [ ] **Step 4: swing.ts.** `startAttack(unit, target, at, opts: { charm?: true } = {})`: `if (!opts.charm && !isMeleeSpec(unit)) throw …`
  (comment: "Unit::Attack is any unit's (U l.7109–7262); a charmed player of any class attacks (PU l.2072)"). `withinBoundaryRadius`
  for a player victim: `UNIT_FIELD_BOUNDINGRADIUS` of a player is its object size [I: DEFAULT_PLAYER_BOUNDING_RADIUS 0.388999998569489,
  Unit.h; read and cite it]; use `max(that, MIN_MELEE_REACH)` instead of `creatureOf`.

- [ ] **Step 5:** test → PASS; `npm test`; tsc; golden identical. The procs of a player's swing at a runner victim (the victim's taken
  procs from a player actor) may throw "not built": fix at the source if the rule is clear in procs.ts, else record the throw in the
  report and in Gaps; never catch it.

- [ ] **Step 6: Commit** (controller): `src/engine/spells/melee.ts src/engine/spells/swing.ts tests/engine-charm-pvp-melee.test.ts`,
  `Charmed runners Task 6: the player-versus-player white swing`.

---

### Task 7: Player resistances on the sheet, read only by a player attacker (spec build step 4a, part 3)

**What AzerothCore does:** Player::UpdateResistances (ST l.242–262); MOD_RESISTANCE 22 adds to TOTAL_VALUE by school mask (SAE l.4127–
4140), MOD_RESISTANCE_EXCLUSIVE 143 the largest per school (SAE l.4104–4125); items' resistances to BASE_VALUE. GetEffectiveResistChance
(U l.2306–2342) reads the victim's resistance; the magic hit against a player victim uses multiplier 7 (O l.3573–3580, already in
rolls.ts). **Only player attackers read the victim player's resistances in this stage** [Fable, Q6]; boss spells keep 0.

**Files:**
- Modify: `tools/character-data.ts` (items: `holy_res, fire_res, nature_res, frost_res, shadow_res, arcane_res`), `src/engine/character/specs.ts`
  (RACIALS: the resistance racials), `src/engine/character/sheet.ts` (`resistances`, refusing resilience and MOD_RESISTANCE_PCT of a magic
  school as before), `src/engine/spells/rolls.ts` (`victimResistance`), the resist callers in cast.ts (`rollResist(…, 0)` → `victimResistance`)
- Create: `tests/engine-charm-resist.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-resist.test.ts
// Charmed runners Task 7: the five magic resistances on the sheet (ST l.242–262), read by a player's spell at a player only [Fable, Q6].
import { test } from "node:test";
import assert from "node:assert/strict";
import { victimResistance } from "../src/engine/spells/rolls.ts";
import { charmWorld } from "./charm-helpers.ts";

const FIRE = 4;

test("the sheet's resistances: items + racials + MOD_RESISTANCE + the largest MOD_RESISTANCE_EXCLUSIVE, by school", () => {
  const { unit } = charmWorld();
  const valdris = unit("Valdris");
  // Hand count from his items (characters.json items' *_res), his race's racial, his received buffs (Gift of the Wild's effects by
  // record): fill each school's number here.
  assert.equal(valdris.sheet!.resistances.length, 7);
});

test("a player attacker reads the player victim's resistance; a creature attacker reads 0 (boss spells unchanged)", () => {
  const { unit, boss } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  valdris.sheet!.resistances[2] = 75; // fire school index 2 (SPELL_SCHOOL_FIRE)
  assert.equal(victimResistance(mage, valdris, FIRE), 75);
  assert.equal(victimResistance(boss, valdris, FIRE), 0);
});

test("a player victim's magic miss uses multiplier 7 (O l.3573–3580): 80 at 80 is 4 % (96 % hit) before hit rating", async () => {
  const { missChance } = await import("../src/engine/spells/rolls.ts");
  const { spellInfo } = await import("../src/engine/spells/data.ts");
  const { unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  const hit = Math.trunc(mage.sheet!.spellHit * 100);
  assert.equal(missChance(mage, valdris, spellInfo(42833)), Math.max(0, 10000 - Math.min(10000, 9600 + hit)));
});
```

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: The export.** Add the six `*_res` columns to the item query (l.147) and to `items[entry]` as `resist: [holy, fire, nature,
  frost, shadow, arcane]`. RACIALS (specs.ts): add the Alliance resistance racials by race with a comment citing their records: Dwarf Frost
  Resistance 20596, Night Elf Nature Resistance 20583, Gnome Arcane Resistance 20592, Draenei Shadow Resistance 59221 (check each id's
  effect is MOD_RESISTANCE 22 in the export; a different id or aura: the data wins, report it). Run the export.

- [ ] **Step 4: sheet.ts.** `resistances: number[]` (index = school 0–6, 0 = armour as `armor` already is, 1–6 holy … arcane): BASE from
  the items' `resist`, + the sum of MOD_RESISTANCE effects whose misc holds the school bit, + the largest MOD_RESISTANCE_EXCLUSIVE per
  school; MOD_RESISTANCE_PCT (101) of a magic school stays an error (as today); SPELL_AURA_MOD_RESISTANCE_OF_STAT_PERCENT (182) an error.
  The doc comment cites ST l.242–262 and SAE l.4104–4140. Held auras fold in through `held` as the armour's do.

- [ ] **Step 5: rolls.ts.**

```ts
/**
 * The victim's resistance to `school` (a school mask; its lowest magic school) that GetEffectiveResistChance reads (U l.2306–2342): a
 * player victim's sheet when the attacker is a player (charmed runners [Fable, 6 Dec 2026, Q6]); 0 otherwise: creature victims carry
 * none yet (rollResist's head), and boss spells keep ignoring player resistances until their own declared golden step (Gaps).
 */
export function victimResistance(attacker: Unit, victim: Unit, school: number): number {
  if (attacker.kind !== "player" || victim.kind !== "player" || !victim.sheet) return 0;
  const index = Math.trunc(Math.log2(school & -school));
  return index >= 1 && index <= 6 ? victim.sheet.resistances[index]! : 0;
}
```

  Every `rollResist(rng, damage, caster.level, holder.level, 0)` call in the runner's paths takes `victimResistance(caster, holder,
  spell.school)` instead. The holy school against players is skipped by U l.2359 (rollResist's head names it): keep that rule where it is.

- [ ] **Step 6:** test → PASS; `npm test`; tsc; golden identical (Marrowgar has no player attacker at a player).

- [ ] **Step 7: Commit** (controller): `tools/character-data.ts src/engine/character/specs.ts src/engine/character/sheet.ts src/engine/spells/rolls.ts src/engine/spells/cast.ts tests/engine-charm-resist.test.ts`,
  `Charmed runners Task 7: player resistances on the sheet, read by player attackers only`.

---

### Task 8: Fear on a player victim: the fleeing move (spec build step 4c)

**What AzerothCore does:** SPELL_AURA_MOD_FEAR on a player → MoveFleeing (FMG l.104–216): a point at `MovePositionToFirstCollision`
with the distance and angle of GetPoint (l.174–216: quiet distances 28 and 43 from the fear's caster), a new point every travel time +
`urand(800, 1500)` ms; the unit is UNIT_STATE_FLEEING (controlled: no casts, no swing, no plan move).

**Files:**
- Modify: `src/engine/types.ts` (Move `{ kind: "flee"; from: number; next: number; to?: Vec }`), `src/engine/movement.ts` (the flee
  move), `src/engine/spells/cast.ts` (AURAS_BUILT: MOD_FEAR 7 on a player target, its apply starts the flee move and its removal stops it),
  `src/engine/bots.ts` (a fleeing unit does nothing: `isControlled`)
- Create: `tests/engine-charm-fear.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-fear.test.ts
// Charmed runners Task 8: a feared player flees (FleeingMovementGenerator l.104–216): away from the fear's caster when nearer than 28 yd,
// a new point after each arrival plus urand(800, 1500) ms, no casts or plan moves meanwhile; it stops with the aura.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fleePointFor } from "../src/engine/movement.ts";
import { createRng } from "../src/engine/rng.ts";

test("GetPoint within 28 yd: away from the caster, 0.4–1.3 × (28 − distance), ±π/8 (FMG l.202–206)", () => {
  const rng = createRng(1);
  for (let i = 0; i < 200; i++) {
    const p = fleePointFor({ x: 0, y: 0 }, 0, { x: -10, y: 0 }, 0, 0, rng);
    const d = Math.hypot(p.x, p.y), a = Math.atan2(p.y, p.x);
    assert.ok(d >= 0.4 * 18 - 1e-6 && d <= 1.3 * 18 + 1e-6, `distance ${d}`);
    assert.ok(Math.abs(a) <= Math.PI / 8 + 1e-6, `angle ${a}`);
  }
});

test("a feared runner flees and casts nothing until the fear ends", () => {
  // Apply the table's fear (Psychic Scream's rank from Task 3's priest row, if it is there; else a test fear record via
  // defineSpellForTest) from a charmed Stalorent at Valdris within 8 yd; run 3 s: Valdris's distance from Stalorent grows, his
  // runner casts nothing (no spell events from him), his plan moves none; after the aura ends his plan move resumes.
});
```

  Write the second test against Task 3's priest row (fill its spell id); if no fear is in any table, this task builds only the move and
  its unit test, and says so.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: The move.** In movement.ts, `fleePointFor(pos, facing, casterPos, casterReach, ownReach, rng)` as GetPoint (FMG l.174–216:
  `casterDistance` = GetDistance (centre distance − both sizes), the three bands, `frand` from `next(rng)`; the angle relative to the world
  as MovePositionToFirstCollision adds the orientation back), and the "flee" kind in `moveAll`: walk at run speed × pace to `to`; at
  arrival set `next = arrival + range(rng, 800, 1500)` (FMG l.170); at `next` pick a new point. Collision: the room's ground (`ground`)
  as the other moves; a point off the floor is refused and retried after 100 ms (FMG l.145–150) [I: no path generator]. The unit's own
  stream (`unitRng`).

- [ ] **Step 4: The aura.** MOD_FEAR 7 in AURAS_BUILT for a player holder: on apply `unit.move = { kind: "flee", from: source, next: at }`
  and `cancelCast` (a controlled unit's cast is interrupted: U l.4058–4093 InterruptNonMeleeSpells on SetControlled), on removal
  `stopMoving`. `mods.ts CONTROL_AURAS` already holds MOD_FEAR if `isControlled` reads it (check; add it with its citation if not), so
  bots.ts and the runner hold a fleeing unit (the existing "incapacitated" hold path or a new `if (isControlled(bot))` before the plan's
  moves, which must not overwrite the flee move).

- [ ] **Step 5:** tests → PASS; `npm test`; tsc; golden identical.

- [ ] **Step 6: Commit** (controller): `src/engine/types.ts src/engine/movement.ts src/engine/spells/cast.ts src/engine/spells/mods.ts src/engine/bots.ts tests/engine-charm-fear.test.ts`,
  `Charmed runners Task 8: a feared player flees`.

---

### Task 9: The chase with a range (MoveChase(target, dist))

**What AzerothCore does:** MM l.46 and TMG l.252–256 (see "The sources"): with a range the chaser sets off beyond
`range + 0.5 + chaseRange` and stops at `range + chaseRange`; without one the engine's current chase (melee range, CONTACT_DISTANCE).

**Files:**
- Modify: `src/engine/types.ts` (chase Move gains `range?: number`), `src/engine/movement.ts` (`chase(unit, target, range?)`, `moveAll`)
- Create: `tests/engine-chase-range.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-chase-range.test.ts
// Charmed runners Task 9: MoveChase(target, dist) (MotionMaster.cpp l.46, TargetedMovementGenerator.cpp l.252–256): sets off beyond
// dist + 0.5 + both combat reaches, stops at dist + both reaches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chase, movement } from "../src/engine/movement.ts";
import { createWorld, run } from "../src/engine/world.ts";
import { addUnit } from "../src/engine/units.ts";

function pair(gap: number) {
  const world = createWorld({ seed: 1 });
  const base = { kind: "player", level: 80, facing: 0, combatReach: 1.5, runSpeed: 7, maxHp: 1000, ai: {} } as const;
  const a = addUnit(world, { ...base, name: "A", pos: { x: 0, y: 0 } });
  const b = addUnit(world, { ...base, name: "B", pos: { x: gap, y: 0 } });
  return { world, a, b };
}

for (const range of [15, 4, 2]) {
  test(`chase at ${range} yd: stops at ${range} + 3 from the target's centre`, () => {
    const { world, a, b } = pair(40);
    chase(a, b, range);
    run(world, 10_000, [movement]);
    assert.ok(Math.abs(b.pos.x - a.pos.x - (range + 3)) < 0.01, `${b.pos.x - a.pos.x}`);
  });
  test(`chase at ${range} yd: does not set off within ${range} + 0.5 + 3`, () => {
    const { world, a, b } = pair(range + 3.4);
    chase(a, b, range);
    run(world, 1000, [movement]);
    assert.equal(a.pos.x, 0);
  });
}
```

  (Use the helpers the existing movement tests use if `createWorld`/`addUnit` have other names; Task 0 Step 3 notes them.)

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3:** `chase(unit, target, range?)`: a new chase when the target **or the range** differs (`MoveChase` replaces the generator).
  In `moveAll`: `const maxRange = move.range === undefined ? meleeRange(unit, target) : move.range + CONTACT_DISTANCE + chaseRange;`
  (sets off beyond it, centre distance) and `const cut = move.range === undefined ? CONTACT_DISTANCE + chaseRange : move.range + chaseRange;`
  with the TMG lines in the comment. The no-range case stays byte-for-byte the old code path (golden).

- [ ] **Step 4:** test → PASS; `npm test`; tsc; golden identical.

- [ ] **Step 5: Commit** (controller): `src/engine/types.ts src/engine/movement.ts tests/engine-chase-range.test.ts`, `Charmed runners Task 9: MoveChase with a range`.

---

### Task 10: The charm AI: timer, targets, decision (spec build step 5)

**What AzerothCore does:** PU l.92–103, l.1977–2220, U l.13059–13092 (see "The sources").

**Files:**
- Modify: `src/engine/charmAi.ts` (the AI), `src/engine/stream.ts` (the `charmAi` event)
- Create: `tests/engine-charm-ai.test.ts`

- [ ] **Step 1: Write the failing test** (the spec's step 5 list):

```ts
// tests/engine-charm-ai.test.ts
// Charmed runners Task 10: Player::UpdateCharmedAI on its 1 s timer (PU l.92–103, l.1977–2194).
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmStep, charmDistance, MAGES, CHARM_TICK } from "../src/engine/charmAi.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { charmWorld, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";

const steps = (world: { step: number }, ms: number) => ms / world.step;

test("the first decision comes at 1000 ms, picks a target and casts nothing (PU l.2048–2073)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  applyDominateMind(world, boss, mage);
  for (let i = 0; i < steps(world, 950); i++) { charmStep(world, mage); world.time += world.step; }
  assert.equal(eventsOf(world.events, "charmAi").filter((e) => e.unit === mage.id).length, 0);
  charmStep(world, mage);
  const d = eventsOf(world.events, "charmAi").filter((e) => e.unit === mage.id);
  assert.equal(d.length, 1);
  assert.equal(d[0]!.act, "target");
  assert.equal(casterState(mage)!.requests.length, 0, "no spell in the targeting decision");
  assert.equal(mage.move.kind === "chase" && mage.move.range, 15, "Mages chase to 15");
}));

test("the timer's remainder carries into the next charm (m_charmUpdateTimer is never cleared, P l.410, PU l.94–98)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  applyDominateMind(world, boss, mage);
  for (let i = 0; i < steps(world, 1600); i++) { charmStep(world, mage); world.time += world.step; }
  assert.equal(mage.ai.charmTimer, 600);
  const charm = mage.auras.find((a) => a.spell === DOMINATE_MIND)!;
  removeAuraEntry(world, mage, charm, "expire");
  assert.equal(mage.ai.charmTimer, 600, "kept at the end");
  assert.equal(mage.ai.charmAi, undefined, "the per-charm state cleared");
  applyDominateMind(world, boss, mage);
  for (let i = 0; i < steps(world, 400); i++) { charmStep(world, mage); world.time += world.step; }
  assert.equal(eventsOf(world.events, "charmAi").filter((e) => e.unit === mage.id).length, 2, "the second charm's first decision after 400 ms");
}));

test("chase distances: Mages 15, melee 4; a melee class beyond 10 yd chases to 2 (PU l.2072, l.2155)", () => withCharms(() => {
  // Durgur (paladin: not in the Mages mask) charmed with his victim 20 yd away (GetDistance): after the second decision his chase range
  // is 2 and, with no charge in his table, his fast-run slot (if any) is requested at himself.
}));

test("a caster below 10 % mana chases to 4 and casts nothing (PU l.2080–2084)", () => withCharms(() => {
  // Almaamanar charmed, victim chosen, mana set to 9 % of max (integer percent): the next decision sets chase range 4, no request.
}));

test("within 3 yd the stun branch: the stun slot when off cooldown (PU l.2086–2100)", () => withCharms(() => {
  // A caster whose table has a stun (or root/fear) at GetDistance ≤ 3 from his victim; script the unit's stream (rng.script) so that
  // rnd = 0, then urand(0, 1) = 1: the stun is requested; with the stun on cooldown, the root/fear; with both, the immunity cast
  // triggered at himself (castTriggered, no request).
}));

test("the Mages mask: mage, warlock, druid, hunter, priest (PU l.2013–2016)", () => {
  assert.deepEqual([...MAGES].sort(), ["druid", "hunter", "mage", "priest", "warlock"]);
});

test("GetDistance: centre distance minus both sizes, at least 0 (O l.1304–1308)", () => {
  const a = { pos: { x: 0, y: 0 }, combatReach: 1.5 } as never, b = { pos: { x: 6, y: 0 }, combatReach: 1.5 } as never;
  assert.equal(charmDistance(a, b), 3);
});
```

  Fill the four described tests with the unit's stream scripted (`rng.script`, rng.ts: the `script` array feeds `next`) so each branch is
  forced; assert the requested spell ids from Task 3's rows.

- [ ] **Step 2: Run** → FAIL.

- [ ] **Step 3: stream.ts** — add to the event union:

```ts
  /**
   * A charmed runner's decision (charmAi.ts, Player::UpdateCharmedAI PU l.1977–2194) at its 1 s tick: `act` what it did — "target" (a new
   * victim, chase and attack, no spell), "follow" (no target: the charmer), "chase" (a caster below 10 % mana, or a melee class's 2 yd), "cast"
   * (the slot and spell asked), "none" (casting, a slot empty or on cooldown, under a crowd control).
   */
  | { t: number; e: "charmAi"; unit: number; act: "target" | "follow" | "chase" | "cast" | "none"; target: number | null; slot?: string; spell?: number }
```

- [ ] **Step 4: The AI** in charmAi.ts (beside Task 4's code):

```ts
/** The class mask "Mages" (PU l.2013–2016): CLASS_MAGE, CLASS_WARLOCK, CLASS_DRUID, CLASS_HUNTER, CLASS_PRIEST. */
export const MAGES: ReadonlySet<string> = new Set(["mage", "warlock", "druid", "hunter", "priest"]);
/** Player::Update's charm timer step (PU l.95–96). */
export const CHARM_TICK = 1000;
/** Map::IsDungeon for ICC (a raid map): 100 yd, else 30 (PU l.2042). Every module with a charm is a raid map. */
const TARGET_SEARCH = 100;
/** PET_FOLLOW_DIST (PetDefines.h): the follow when nothing can be attacked [I: a chase at it stands for MoveFollow]. */
const PET_FOLLOW_DIST = 1;

interface CharmAiState { victim: number }
/** m_charmUpdateTimer (P l.410): on the unit, outside the charm's state, never cleared [Fable, 6 Dec 2026]. */
const timerOf = (unit: Unit): number => (unit.ai.charmTimer as number | undefined) ?? 0;

/** WorldObject::GetDistance (O l.1304–1308): exact distance less both object sizes, at least 0. */
export function charmDistance(a: Unit, b: Unit): number {
  const d = dist3(a.pos, a.z, b.pos, b.z) - a.combatReach - b.combatReach;
  return d > 0 ? d : 0;
}

/**
 * Player::Update's charm part (PU l.92–103) for one engine step: the timer adds the step; at 1000 or more it is reset to 0 and, the charmer
 * alive, one UpdateCharmedAI runs. A unit not charmed does nothing (the timer keeps its value).
 */
export function charmStep(world: World, unit: Unit): void {
  const charmer = charmerOf(world, unit);
  if (charmer === null) return;
  unit.ai.charmTimer = timerOf(unit) + world.step;
  if (timerOf(unit) < CHARM_TICK) return;
  unit.ai.charmTimer = 0;
  const by = world.units[charmer]!;
  if (by.alive) updateCharmedAI(world, unit, by);
}
```

  `updateCharmedAI(world, unit, charmer)` follows PU l.1977–2194 in order, with `rng = unitRng(world, unit)` [Open question 2] and
  `state = casterState(unit)!`:
  1. (l.1986–2003, the evade kill) not built: comment "Lana'thel's Uncontrollable Frenzy, with Lana'thel [Fable, Q10]".
  2. `victim = state.melee.target === null ? null : world.units[state.melee.target]`; if victim, `unit.facing = angleTo(unit.pos, victim.pos)` (SetInFront).
  3. `if (state.casting) { note("none"); return; }`.
  4. `mages = MAGES.has(unit.cls)`.
  5. (l.2018–2040: a player charmer) skipped: the charmer is always a creature here; an assert throws for a player charmer.
  6. `if (!victim || !isEnemyOf(world, unit, victim))`: `target = selectCharmedAIGroupTarget(world, unit, TARGET_SEARCH) ?? selectNearbyTarget(world, unit, TARGET_SEARCH, victim, rng)`;
     none → `chase(unit, charmer, PET_FOLLOW_DIST)`, note "follow", return; else `chase(unit, target, mages ? 15 : 4)`,
     `startAttack(unit, target.id, world.time, { charm: true })`, `ai.charmAi = { victim: target.id }`, note "target", return.
  7. `const d = charmDistance(unit, victim)`, `const rnd = range(rng, 0, 1)` (drawn here, l.2076, before every branch).
  8. Mages: `Math.trunc(unit.power! * 100 / unit.maxPower!) < 10` → `chase(unit, victim, 4)`, note "chase", return. `d <= 3`: `if (range(rng, 0, 1))`
     stun → rootOrFear → immunity (each `slot && !onCooldown`; the immunity by `castTriggered(world, unit, unit, id, world.time)`, triggered:
     no cost, cooldown or GCD, as `CastSpell(this, id, true)`); else `range(rng, 0, 1)`: 0 → instant[rnd], 1 → dot. `d > 3`: `range(rng, 0, 2)`:
     0 → cast[rnd] (cast1/cast2), 1 → instant[rnd], 2 → dot.
  9. Melee: `d > 10` → `chase(unit, victim, 2)`; charge `slot && !onCooldown` → request at victim; else fastRun → request at itself. Then
     `if (state.casting) return` (the state before this decision's requests: every charge and fast-run spell of the five tables is instant
     (Task 3 report), so the server's own check reads the same [I]); `range(rng, 0, 2)`: 0 → instant[rnd], 1 → cast[rnd], 2 → dot.
  Each cast is `requestCast(unit, { spell, target }, world.time)` (not triggered: cost, cast time, cooldowns, refusals as CastSpell(…, false)).
  `onCooldown(state, id, at) = (state.cooldowns[id] ?? 0) > at` (HasSpellCooldown). Slots from `charmRowOf(`${unit.cls}:${unit.role}`).slots`.
  Under a model crowd control (`isControlled(unit)`) step 2 onwards are skipped, note "none" [I].

  `selectCharmedAIGroupTarget(world, unit, d)` (PU l.2196–2220): `inWorld(world)` players in id order (the raid's group order, scenario.ts:
  five per group in raid order), skipping itself; within `d` by `_IsWithinDist` (3D centre distance ≤ d + both sizes); line of sight not
  built (as every target here, casters.ts); `isEnemyOf(world, unit, m)`; nearest by squared 3D centre distance, strictly less to replace.
  `selectNearbyTarget(world, unit, d, victim, rng)` (U l.13059–13092): every unit with `isEnemyOf(world, unit, u)` within `d` (both sizes),
  minus `victim`; `pick(rng, list)` of the list in id order; null when empty. `note(act, …)` emits the `charmAi` event.

  At the charm's end (Task 4's listener, `!applied`): `delete unit.ai.charmAi` (never `charmTimer`).

- [ ] **Step 5:** tests → PASS; `npm test`; tsc; golden identical (charmAi.ts runs only through Task 12's wiring and the tests).

- [ ] **Step 6: Commit** (controller): `src/engine/charmAi.ts src/engine/stream.ts tests/engine-charm-ai.test.ts`, `Charmed runners Task 10: Player::UpdateCharmedAI`.

---

### Task 11: The table's spells the runner lacks (spec build step 4b) — after Fable's answer to Checkpoint A

**This task is a template, one sub-task per spell Fable approved at Checkpoint A** (Task 11.1, 11.2, …; the controller lists them here
from her answer before execution). For each spell `S` (id, slot, premade):

- [ ] **Step 1: The record.** `node -e` print `S`'s effects, attributes, target types, cast fields from characters.json (Task 3 added
  it to the cast ids). Name every effect and aura the runner does not build (`checkCastable(spellInfo(S), false)` throws with the name).
- [ ] **Step 2: The failing test** `tests/engine-charm-spell-<S>.test.ts`: `S` cast by its charmed premade at a player victim through
  `requestCast` in `charmWorld` under `withCharms`: the cast's events (spell, damage or aura on the victim, cost taken, cooldown set) by hand
  computation from the record and the caster's sheet, with its AzerothCore lines (SpellEffects.cpp handler, SAE handler).
- [ ] **Step 3: Build** the missing effect or aura at its source file (cast.ts handlers, auras.ts, a class script under
  `src/engine/spells/scripts/`), with the AzerothCore citation. A presence or form spell (Unholy Presence 48265, if in Valdris's row):
  as Fable answered Open question 1 (the sheet's self buff swapped by the cast, Task 4's path).
- [ ] **Step 4:** the test → PASS; `npm test`; tsc; golden identical. **Step 5: Commit** (controller) per spell:
  `Charmed runners Task 11.n: <spell name> <id> for the charm table`.

After the last sub-task: remove the `todo` from `tests/engine-charm-table.test.ts`'s "every spell in a table is buildable" and run it →
PASS. A spell that cannot be built is reported to the controller, never dropped from the table [Fable, Q2].

---

### Task 12: Wiring: a charmed runner runs the charm AI (spec build step 5, the run)

**Files:**
- Modify: `src/engine/bots.ts` (the charmed branch), `src/engine/charmAi.ts` (the start and end), `src/engine/bosses/deathwhisper/script.ts`
  (`stopMoving` moves to the start), `tests/engine-charmed-stand-in.test.ts` (runner cases go; model cases stay)
- Create: `tests/engine-charm-run.test.ts`

- [ ] **Step 1: Write the failing test.**

```ts
// tests/engine-charm-run.test.ts
// Charmed runners Task 12: charmed Khaonan, Durgur and Almaamanar in a run: each leaves its spot, chases a raid member, swings or casts
// its table's spells through the runner, the raid's areas may hit it, and it returns to the plan after the charm.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { charmRowOf } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms } from "./charm-helpers.ts";

for (const name of ["Khaonan", "Durgur", "Almaamanar", "Valdris", "Stalorent"]) {
  test(`${name} charmed for 12 s: decisions each second, only his table's spells, no stand-in hit, the plan after`, () => withCharms(() => {
    const { world, systems, unit, boss } = charmWorld();
    const u = unit(name);
    const spot = { ...u.pos };
    applyDominateMind(world, boss, u);
    const from = world.events.length;
    run(world, 12_000, systems);
    const ev = world.events.slice(from);
    const decisions = eventsOf(ev, "charmAi").filter((e) => e.unit === u.id);
    assert.ok(decisions.length >= 11 && decisions.length <= 12, `${decisions.length} decisions`);
    const table = new Set(Object.values(charmRowOf(`${u.cls}:${u.role}`).slots).filter(Boolean));
    const cast = eventsOf(ev, "spell").filter((e) => e.unit === u.id).map((e) => e.spell);
    // Its own casts are table spells, or spells those trigger (their triggered ids: list them from the records).
    for (const s of cast) assert.ok(table.has(s) || TRIGGERED_OK.has(s), `${name} cast ${s}`);
    assert.ok(Math.hypot(u.pos.x - spot.x, u.pos.y - spot.y) > 0.5 || decisions.some((d) => d.act === "target"), "it left its spot or chose a victim");
    run(world, 4000, systems);
    assert.equal(u.ai.charmAi, undefined);
  }));
}
const TRIGGERED_OK = new Set<number>([/* from the records of the table spells, Task 11 */]);

test("the charm's start stops the cast under way and the swing once (U l.14345–14346), not every step", () => withCharms(() => {
  // Almaamanar mid-cast (a Fireball requested, 1 s in): at the charm the cast ends with a cancel event; a table cast requested by the
  // charm AI 2 s later runs to its end (a spell event from him after its cast time).
}));

test("Auto Shot stops at the charm (CastStop's auto-repeat slot, U l.1371–1376) — only if a runner hunter exists", { skip: "Ocnan is a model until S8c1" }, () => {});
```

- [ ] **Step 2: Run** → FAIL (the runner still uses the stand-in).

- [ ] **Step 3: The start and end** in charmAi.ts's listener (Task 4's), for a runner unit (`casterState(unit)`):
  - applied (SetCharmedBy U l.14345–14346, l.14487–14488): `cancelCast(world, unit, at)` (CastStop: the current spells, the channel and
    the auto-repeat slot: also `state.autoRepeat = null`, U l.1371–1376), `stopAttack(unit)` (AttackStop), `stopMoving(world, unit)`,
    `removeForms` (Task 4), `setAim(unit, { hold: "charmed" })`;
  - removed (RemoveCharmedBy U l.14532–14533): `cancelCast`, `stopAttack`, `stopMoving` (the core's chase ends), `delete unit.ai.charmAi`;
    the rotation and the plan resume at the next step (bots.ts sets the aim again).
  - For a model unit: `stopMoving` at both, the forms as Task 4.
  Remove `stopMoving(world, target)` from `applyDominateMind` (now the listener's).

- [ ] **Step 4: bots.ts.** The charmed branch becomes:

```ts
    if (charmed(module, bot)) {
      // A charmed runner unit (the human's character too) plays Player::UpdateCharmedAI on its 1 s timer (charmAi.ts, PU l.92–103,
      // l.1977–2194): the core's chase, its own swing and its charm table's spells through the runner; the plan does not move it [Fable, Q5].
      // Its start and end (CastStop, AttackStop, shapeshifts) are charmAi.ts's aura listener, not this per-step branch.
      if (spells) { setAim(bot, { hold: "charmed" }); if (fighting) charmStep(world, bot); }
      else if (fighting && !controlled(bot)) { /* Task 2's model stand-in, unchanged */ }
      continue;
    }
```

  The per-step `cancelCast`/`stopAttack` lines go. `strike(…, { charmedStandIn: true })` stays for models only. Correct the comment at
  l.504–506 ("A charmed runner healer keeps the model's heal at the boss above, as a charmed runner tank keeps the model's swing") to
  "A charmed runner plays the charm AI above (charmAi.ts)".

- [ ] **Step 5: The stand-in test.** In `tests/engine-charmed-stand-in.test.ts` the three tests use Durgur, a runner: rewrite the file to
  the model stand-in (a model unit's hit raises no attacker side, `procModelMelee`) and delete the runner cases with a header comment
  pointing at `tests/engine-charm-run.test.ts`. procs.ts `procModelMelee` keeps `charmedStandIn` for models; its runner exemption goes:
  `if (opts.charmedStandIn && casterState(attacker)) throw new Error(`${attacker.name}: a runner unit never strikes through the charmed stand-in (charmAi.ts)`)`.

- [ ] **Step 6:** `node --test tests/engine-charm-run.test.ts tests/engine-charmed-stand-in.test.ts` → PASS. `npm test`; tsc; golden
  identical. Then the Deathwhisper suite: `node --test tests/engine-deathwhisper*.test.ts` → PASS (a changed expectation in a DW test is
  reported, with the log lines that explain it, before changing the test).

- [ ] **Step 7: Commit** (controller): `src/engine/bots.ts src/engine/charmAi.ts src/engine/bosses/deathwhisper/script.ts src/engine/spells/procs.ts tests/engine-charm-run.test.ts tests/engine-charmed-stand-in.test.ts`,
  `Charmed runners Task 12: charmed runners play Player::UpdateCharmedAI`.

---

### Task 13: The human's character (spec build step 6)

**What AzerothCore does:** `SetClientControl(false)` (U l.14417): the client's inputs do nothing; the AI plays [Fable, Q11]. No extra HUD.

**Files:**
- Create: `tests/engine-charm-human.test.ts`
- Modify (only if the test finds it): `src/training/inputs.ts`, `src/training/main.ts`

- [ ] **Step 1: Write the test.**

```ts
// tests/engine-charm-human.test.ts
// Charmed runners Task 13: the human's runner character under the charm: its inputs are dropped (inputs.ts applyInputs, U l.14417), the
// charm AI plays it (bots.ts charmed branch before the `controlled` skip), and its control is back at the end.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyInputs } from "../src/training/inputs.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";

test("a controlled runner under the charm: inputs dropped, the AI decides, control back after", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const me = unit("Khaonan");
  me.ai.controlled = true;
  applyDominateMind(world, boss, me);
  assert.deepEqual(applyInputs(world, me, { buttons: [] } as never, [{ kind: "tab" }], [DOMINATE_MIND]), []);
  run(world, 3000, systems);
  assert.ok(eventsOf(world.events, "charmAi").some((e) => e.unit === me.id));
  run(world, 10_000, systems);
  assert.equal(me.ai.charmAi, undefined);
}));
```

  (Use the bar builder `actionBar.ts barOf` if `applyInputs` needs a real bar; Task 0 Step 3 notes the signature.)

- [ ] **Step 2:** run → PASS expected without code changes (the branch order already runs the AI for a controlled unit). If it fails, fix
  in bots.ts or inputs.ts at the cause. `npm test`; tsc; golden identical.

- [ ] **Step 3: Browser steps for the controller** (deDE, then enGB; preview servers `gateway` and `web`; the training page, Deathwhisper
  25 normal, the human as Khaonan): when charmed, the player frame shows 71289 and the hold text "charmed"; keys and clicks do nothing;
  the camera follows the character as it chases; Tree of Life is gone and comes back by the form rule's cast after the charm; no text of
  the other locale (`node tools/check-text.ts` style reading of the HUD). Record in docs/BROWSER-TEXT.md only if a new text appears.

- [ ] **Step 4: Commit** (controller): `tests/engine-charm-human.test.ts` (and any fixed file), `Charmed runners Task 13: the human under the charm`.

---

### Task 14: The corrections of earlier text (spec build step 7) [Fable, Q1]

**Files:** `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md` (l.423–427), `src/engine/spells/runner.ts` (l.326–329,
l.450–456, l.549–550), `src/engine/combat.ts` (l.91–102), `src/engine/spells/procs.ts` (l.1127–1147), `src/engine/spells/hooks.ts`
(l.237–240), `src/engine/spells/taken.ts` (l.2, l.10, l.39).

- [ ] **Step 1: The S6 spec.** After its Q3 answer (l.423–427), add:

```md
   - **Correction (charmed runners, 7 Dec 2026)** [Fable, 6 Dec 2026, Q1]: the cited path is dead code. `SimpleCharmedAI` (UnitAI.h
     l.447–451, UnitAI.cpp l.471) is never instantiated, and `Unit::UpdateCharmAI` returns at once for a player (Unit.cpp l.12318–12321).
     A charmed player runs `Player::UpdateCharmedAI` (PlayerUpdates.cpp l.1977–2194) on a 1 s timer (l.92–103): it chases a raid
     member, swings, and casts its own damage, stun, root/fear and immunity spells. "A charmed healer heals the boss" was a misreading
     of 71289's +500 % healing **taken**. Built in the charmed-runners stage (docs/superpowers/plans/2026-12-07-charmed-runners.md).
```

- [ ] **Step 2: runner.ts open points.** Delete the "Charmed runner: stand-in hit, no procs" point (l.450–456) and the S7c1 point on
  Deathwhisper 25N seed 42 (l.549–550) **only if** Task 17's sims show seed 42 killed again (else reword it to the new cause); rewrite
  l.326–329 to "A charmed runner plays charmAi.ts (Player::UpdateCharmedAI): its own swing (melee.ts pvpTable) and spells with its
  procs; a charmed model strikes through the stand-in (MODELS-based CHARMED_STRIKE × the charm's +200 %), which raises no attacker procs".
- [ ] **Step 3: The code comments** citing SimpleCharmedAI or "a charmed player's [I] swing" in combat.ts, procs.ts, hooks.ts, taken.ts:
  each now says the stand-in is a charmed **model's**, and cites `Player::UpdateCharmedAI` for runners. `git grep -n "SimpleCharmedAI" -- src docs/superpowers/specs`
  → only the correction note above and the charmed-runners spec.
- [ ] **Step 4:** `npm test`; tsc; golden identical. **Commit** (controller): `Charmed runners Task 14: the corrections of the S6 answer and the runner's open points`.

---

### Task 15: The mutant suite `charm` (8 mutants)

**Files:** `tools/parity-mutants.ts` (Suite `"charm"`, SUITES `charm: [the charm test files]`), `tests/parity-mutants.test.ts` (the
`find` texts occur once).

- [ ] **Step 1: The suite's files:** `tests/engine-charm-ai.test.ts`, `tests/engine-charm-aura.test.ts`, `tests/engine-charm-forms.test.ts`,
  `tests/engine-chase-range.test.ts`, `tests/engine-charm-resist.test.ts`, `tests/engine-charm-pvp-melee.test.ts`, and (after Task 16)
  `tests/engine-charm-parity.test.ts`.
- [ ] **Step 2: The mutants** (one per new mechanic; each `find` copied from the final code, `fails` the file that must catch it):

| Name | File | Mutation | Fails |
| --- | --- | --- | --- |
| the timer at 999 ms | charmAi.ts | `CHARM_TICK = 1000` → `999` | engine-charm-ai |
| the timer cleared at the charm's end | charmAi.ts | in the end branch add `unit.ai.charmTimer = 0;` | engine-charm-ai |
| the chase distances swapped | charmAi.ts | `mages ? 15 : 4` → `mages ? 4 : 15` | engine-charm-ai |
| healing taken not ×6 | cast.ts / heal.ts | drop 118 from the read of 71289 (the `MOD_HEALING_PCT` filter → `-1`) | engine-charm-aura |
| the shapeshift not removed | charmAi.ts | `if (applied) removeForms(world, unit, at);` → `if (applied) {}` | engine-charm-forms |
| a boss spell reading player resistances | rolls.ts | `if (attacker.kind !== "player" \|\| …` → `if (victim.kind !== "player" \|\| …` | engine-charm-resist |
| rnd drawn after the Mages branch | charmAi.ts | move `const rnd = range(rng, 0, 1)` below the mana check | engine-charm-ai (the scripted-stream branch tests) |
| glancing against a player | melee.ts | `pvpTable`'s `glancing: null` → `glancing: 600` | engine-charm-pvp-melee |

- [ ] **Step 3:** `node --test tests/parity-mutants.test.ts` → PASS; `node tools/parity-mutants.ts --suite charm` → every mutant killed.
  A survivor: strengthen its test, never the mutant list (or mark an expected survivor with Fable's consent only).
- [ ] **Step 4: Commit** (controller): `Charmed runners Task 15: the charm mutant suite`.

---

### Task 16: Parity captures on the reference server (spec S-b 1 and 2)

**What it checks:** capture 1: one charmed caster bot (mage) and one charmed melee bot (DK): the spells cast and their order, the chase
distance, the time from the charm to the first action; each spell against its slot's alternatives. Capture 2: whether the bot's own
strategies cast during the charm [Fable, Q4: any bot cast goes back to Fable]. Coarse statistics (spells per charm, hits per charm) at
4.5 σ as S6b/S7b. Capture 3 left out (see "Shortcut rules").

**Files:**
- Create: `tools/parity-charm.ts`, `tests/fixtures/charm/charm-mage.json`, `tests/fixtures/charm/charm-dk.json`,
  `tests/engine-charm-parity.test.ts`

- [ ] **Step 1: The tool's frame** after `tools/parity-priest.ts` (its head comment l.1–27 is the pattern): `setup` takes
  `tools/parity-lock.ts`'s lock and writes the snapshot to disk before the first change [S7b Q3]; `restore` puts everything back, checks
  it and releases the lock (safe twice); every command through `node tools/agent.ts`. What the snapshot records and restore undoes
  (guard b): the bots' positions and deaths (revive), the charm (`.unaura 71289` on each bot), any spawned NPC (`.npc delete`), the GM
  state, and **any server-wide config the capture changes** (none planned; if a `playerbots.conf` key must change, it is recorded and
  restored by key).
- [ ] **Step 2: The bots relog first.** PrepareCharmAISpells runs only at login (PS l.5717): `setup` relogs each captured bot
  (`.playerbots bot remove` / `add`, or the training module's own command) after its spells are final, and logs the table by checking
  its first casts against the export's alternatives in the probe.
- [ ] **Step 3: The charm.** In ICC's Deathwhisper room (a dungeon map: the 100 yd search, PU l.2042), a raid of player bots from
  mod-wotlk-training (`.mgt raid …`, as parity-priest's `setup raid`), Lady Deathwhisper spawned with `.npc add temp 36855` and engaged
  so she has a victim (a tank bot), then `.cast target 71289` with her selected (cs_cast.cpp l.186–200: she casts at her victim) — the
  victim is the bot to be charmed: make the mage, then the DK, her victim in turn. 25 charms each (n recorded in the fixture).
- [ ] **Step 4: What is stored** per charm (decoded packets, `node tools/agent.ts packets --match SPELL|MOVE|ATTACK`, and the world log):
  the charm's aura time; each SMSG_SPELL_START/GO from the bot (spell, target, time); SMSG_ATTACKSTART; the bot's positions (its distance
  to its victim when it stops); whether any cast came from a spell outside the bot's charm table (capture 2).
- [ ] **Step 5: The tests** `tests/engine-charm-parity.test.ts` against the fixtures:
  - every cast spell is in the union of its premade's alternatives (exact);
  - the first action ≥ 1000 ms − the previous charm's remainder (within one server update plus the measured jitter, read from the fixture,
    as S2b's rule);
  - the chase stop distance: 15 + reaches (mage) / 4 + reaches or 2 + reaches (DK), within 0.5 yd [I: path smoothing];
  - capture 2: no cast outside the table; if there is one, the test is `todo` and the controller sends the cases to Fable;
  - spells per charm and swings per charm: engine (the same setup in `charmWorld` with Deathwhisper's numbers, 1000 runs by seed) within
    4.5 σ of the capture's mean, n recorded.
- [ ] **Step 6:** `node --test tests/engine-charm-parity.test.ts` → PASS; add it to the `charm` suite and rerun `node tools/parity-mutants.ts --suite charm`.
- [ ] **Step 7: Commit** (controller): `tools/parity-charm.ts tests/fixtures/charm tests/engine-charm-parity.test.ts tools/parity-mutants.ts`,
  `Charmed runners Task 16: the charm parity captures`.

---

### Task 17: Golden, sims, the lab, the reports (spec build step 8)

- [ ] **Step 1: Golden.** `node tools/golden.ts` → `all 36 runs identical`. Not identical: stop; run
  `node tools/golden.ts --first-diff-from .golden-before/charm` and report the first changed event per run to the controller (no
  `--write`: this stage declares no golden step).
- [ ] **Step 2: Sims after** with the same loop as Task 0 Step 5 into `charm-after-*`. Table in docs/NIGHT-REPORT.md: difficulty, seed,
  kill time before/after, deaths before/after, charms, the charmed units' casts by spell. Expected: 10N identical (no charm: `RAID_MODE(0, …)`);
  10H, 25N, 25H changed, each change explained by log lines of the charmed units' own actions (`node tools/sim.ts … --out run.jsonl --trace`,
  then the `charmAi` events and the charmed units' spell and damage events). Say whether 25N seed 42 is killed again (the S7c1 accepted
  exception) and whether 25H still wipes at 100 %.
- [ ] **Step 3: The lab (controller, browser):** a charmed Khaonan, Durgur and Almaamanar each in the lab (deDE then enGB): the unit leaves
  its spot, chases, swings and casts its table's spells; the raid's AoE hits it; it returns to its spot after 12 s. List what was not seen.
- [ ] **Step 4: docs/GAPS.md** (the controller moves the entries): delete the closed rows ("Charmed runners: Player::UpdateCharmedAI …",
  "A charmed runner strikes through the stand-in", "A charmed healer heals the boss", "71289's +200 % … not exported", "The S6 spec's Q3
  answer … SimpleCharmedAI", "Player resistances on the sheet" (its PvP half), and the 25N seed 42 row if killed); add this plan's Gaps below.
- [ ] **Step 5: Final checks:** `npm test`, `npx tsc --noEmit -p .`, `node tools/parity-mutants.ts --suite charm`, golden identical.
- [ ] **Step 6: Commit** (controller): `docs/NIGHT-REPORT.md docs/GAPS.md`, `Charmed runners: sims, lab, gaps`.

---

## Gaps (kind — where — source)

- **Dominate Mind's hit roll** (a creature's triggered cast at a player: MagicSpellHitResult) — simplified (always lands, as before) —
  cast.ts checkCast's creature caster; deathwhisper/script.ts applyDominateMind — O l.3750–3835; DW l.405.
- **The charm AI's evade kill and Uncontrollable Frenzy 70923** — not modelled — with Lana'thel — PU l.1986–2003; BQL l.559–566,
  l.741–755 [Fable, Q10].
- **A player charmer's branch (REACT_PASSIVE/DEFENSIVE, follow)** — not modelled (an assert) — charmAi.ts — PU l.2018–2040.
- **Follow the charmer as a chase at 1 yd** — simplified [I] — charmAi.ts — MM MoveFollow; PU l.2054–2060.
- **Line of sight in the charm AI's target picks** — not modelled (as every target) — charmAi.ts — PU l.2207; U l.13075.
- **CalculateSpellDamage's ApplyEffectModifiers in the table's ranking** — not modelled [I] — charm.ts — SI l.461 [Open question 3].
- **The table's urand ties and map order** — simplified (ascending ids, coin 0; alternatives exported) — charm.ts — P l.15901,
  l.15931, l.15943 [Fable, Q3].
- **Decisions under a model crowd control do nothing** — simplified [I] — charmAi.ts — PU l.1977–2194 with UNIT_STATE_CONFUSED.
- **The casting check after a charge or fast-run reads the state before the requests** — simplified [I] — charmAi.ts — PU l.2177.
- **A charmed model's stand-in (CHARMED_STRIKE, the healer's 1500)** — simplified [I] — models.ts, bots.ts — spec [Fable, Q9].
- **A model's form back at the charm's end** — simplified [I] — charmAi.ts restoreForm — U l.14487–14488 [Open question 4].
- **The fleeing move without a path generator** (a point off the floor retried after 100 ms) — simplified [I] — movement.ts — FMG
  l.131–150.
- **Boss spells reading player resistances** — not modelled (a separate declared golden step, with the Rising Gods check) —
  rolls.ts victimResistance — spec [Fable, Q6].
- **PvP resilience** — not modelled (refused on the sheet) — sheet.ts — U l.14888.
- **SPELL_AURA_MOD_RESISTANCE_PCT and _OF_STAT_PERCENT for magic schools** — not modelled (errors) — sheet.ts — ST l.250–261.
- **The ranged table at a player victim; Auto Shot's stop at the charm for a runner hunter** — not modelled until Ocnan is a runner — S8c1
  — U l.1371–1376; spec S8 "The hunter's charm row".
- **The pet's targets while its owner is charmed** — simplified (stays on the boss) [I] — petAI.ts — PAI l.493–560; spec S8 [capture 8].
- **The hunter's and the Frost DK's charm rows** — hunter: as S8a2 pinned it; Frost DK: not modelled — charm.ts CHARM_PREMADES — S8c1,
  S12c1.
- **Capture 3 (healing ×6 at a charmed player)** — not checked against the reference (shortcut: MOD_HEALING_PCT covered) —
  tests/engine-dk-heal.test.ts — spec S-b 3.
- **Each table spell Fable did not approve at Checkpoint A** — not modelled (the AI's request for it throws, naming it) — Task 11 — spec
  [Fable, Q2]. (Filled from her answer.)

## Open questions for Fable

1. **Tree of Life after the charm (and Frost Presence if Valdris's fast-run slot is Unholy Presence).** Both are sheet self buffs, not
   castable, so "the rotation recasts" (Q7) has no path today. **Recommendation:** a bots.ts form rule that requests the form spell through
   the runner (PB's "tree form" trigger, RestoDruidStrategy.cpp l.19–20, l.29), whose hit puts the form back on the sheet (Task 4); it
   fires only after a charm, so golden stays identical. The alternative (forms as held runner auras) is more faithful but a declared golden
   step for Khaonan and Valdris.
2. **Which stream the charm AI's urand draws from.** **Recommendation:** the unit's own stream (`unitRng`, seeded from the world's seed),
   as every player roll in the engine, so Deathwhisper's own event draws stay where they were and the before/after sims compare.
3. **Talent spell mods in the table's damage ranking** (CalcValue's ApplyEffectModifiers, SI l.461, at LoadFromDB — whether the talents'
   mods are applied by then is not clear from PS l.5600–5717). **Recommendation:** rank without them [I] and let capture 1 decide; the
   alternatives already cover a reordered damage pair.
4. **A model unit's form at the charm** (a model druid's Moonkin or Bear on its sheet). **Recommendation:** off at the charm, back at its end
   [I], standing in for PB's recast, since a model has no casts.

## Fable's answers (7 Dec 2026)

- **Q1 (forms after the charm): a bots.ts form rule, with two conditions.** (a) Death Knight presences are shapeshift auras
  too: the server's removal takes Valdris's and Kalexand's presences, not only Tree of Life. Task 4 checks each premade's self
  buffs against the shapeshift aura type, and the rule covers every one that is. (b) The recast is not free: it takes a GCD
  and the form's cost from the record (mana for Tree of Life, a rune for a presence), marked [I] (no cast path; PB recasts
  forms through its own triggers). For the human the same rule restores the form (no button for a sheet self buff); record
  that in Gaps until forms are castable.
- **Q2:** the charm AI draws from the charmed unit's own random stream.
- **Q3:** talent spell mods stay out of the table's ranking; capture 1 decides (the server ranks at login from the spell
  records, no cast in progress).
- **Q4:** a model's form goes off at the charm and comes back at its end, marked [I].
- **Accepted as written:** Checkpoint A (the real table to Fable before anything is built from it); CastStop and AttackStop only
  at the charm's start and end; capture 3 left out with tests/engine-dk-heal.test.ts covering it; the bots relog before the
  captures.
- **Gaps wording:** the entry "71289 lands without a hit roll" says that this makes the charm slightly more frequent than on
  the server, so later charm counts are not read as exact.
- **Reminder from the spec review:** the charm timer carries across charms, so it lives outside the state cleared at the
  charm's end. Task 10 checks that the `charmAi` state does so.

## Fable's answers at Checkpoint A [Fable, 7 Dec 2026]

The real tables (Task 3) went to Fable with two findings and three questions. Binding:

- **Finding 1 accepted:** in this AzerothCore a talent sits in m_talents (`addTalent` P l.3009–3050); only a talent with Talent.dbc's
  addToSpellBook (field 19) that is neither passive nor a LEARN_SPELL spell is learnt into m_spells (LearnTalent P l.14431–14437), with
  every talent's LEARN_SPELL triggers. Glyphs are not learnt spells. The table walks that set.
- **Finding 2 accepted:** the Death Knight presences carry no SPELL_AURA_MOD_SHAPESHIFT (Frost 48263: auras 142, 10, 87; Unholy 48265: 138,
  107, 10; Blood 48266: 79, 118, 10), so SetCharmedBy's RemoveAurasByType (U l.14488) leaves them on.
- **Q1:** the form rule covers Tree of Life only; GAPS.md records that the presences stay, with the three records' aura lists.
- **Q2:** a spell a player victim refuses (Shackle Undead 10955, Turn Evil 10326, Hibernate 18658, Hammer of Wrath 48806 above 20 %) is built
  as its refusal only. The failed cast still uses that second's decision and the random draws that led to it.
- **Q3:** Ice Block 45438 is built as a self-cast immunity plus stun, with Hypothermia 41425 (it outlasts the charm and blocks his own later
  Ice Block).
- **How much to build:** everything the AI can pick against a player.
  - Not built: Dash 33357 (the druid is in the Mages group, which never uses the fast-run slot; the melee classes' slot is empty) and the
    alternatives the lowest-id rule does not choose (Frost Nova 42917, Hibernate 18658, Holy Wrath 48817 in its stun role, Divine Shield
    642): Gaps, as alternatives the server could pick.
  - Refusal only: Q2's four.
  - Built, in this order: (1) the damage spells lacking only positivity, targets or a script: Wrath 48461, Moonfire 48463, Mind Blast
    48127, Holy Fire 48135, Shadow Word: Pain 48125, Holy Nova 48078, Shadow Word: Death 48158, Cone of Cold 42931, Flamestrike 42926,
    Arcane Blast 42897; (2) three shared control primitives, each built once: a stun hold (Hammer of Justice 10308, Ice Block, Cyclone's
    "cannot act"), a root hold (Entangling Roots 53308), school immunity (Ice Block, Hand of Protection 10278, Cyclone 33786); (3) fear with
    fleeing (Psychic Scream 10890: Task 8).
  - A spell that needs a new engine part beyond those primitives: stop and report it; never dropped.
- **Two added tasks:** Task 11b (cures of the AI's debuffs) and Task 13b (the human as the victim), below.

### Task 11b: Cures of the charm AI's debuffs [Fable, 7 Dec 2026]

Entangling Roots, Hammer of Justice, Psychic Scream and every other magic debuff the AI lands on a raid member: positivity and dispel type
checked, so that Dispel Magic and the healers' cure picks (healTarget.ts, dispel.ts) remove them instead of throwing. A test per debuff.

### Task 13b: The human as the victim [Fable, 7 Dec 2026]

A stunned, rooted or feared human: inputs dropped while stunned, no movement while rooted, the unit moving on its own while feared, each
with the game's own error text from game data (GlobalStrings / the client's game message table). A task of its own, or a named prerequisite
of the browser check; not implied.

## Exit check added after the channel guard [Fable, 7 Dec 2026]

The channel guard's declared golden step broke the S7 criterion for Deathwhisper 25N seed 7 (now a wipe, like seed 42), both through the
charmed stand-in. This stage's last task reruns `node tools/healer-mana.ts --unit Stalorent --rotations-only --bosses deathwhisper` for
25N seeds 7 and 42 and 10H seeds 1, 7 and 42, and reports each against NIGHT-REPORT "Channel guard (7 Dec 2026)". If 25N still wipes
with the real charm AI, it goes to Fable as its own question: the exception does not carry over. This stage is the next on main after
S8a2's remaining tasks merge, ahead of the combo trainer's T1 if both compete for the slot.

## Fable's answers after Task 8 [Fable, 7 Dec 2026]

- **Q1 Psychic Scream's target limit:** build the limited-target pick from the server's algorithm (Spell::SelectImplicitAreaTargets
  S l.1413–1418, Acore::Containers::RandomResize) on the caster's random source, as the general rule for every area spell with a target
  limit (the "not built" throws in cast.ts go for all of them). The order the candidates are found in is [I]: raid order, then unit id
  (the server's grid order is not modelled).
- **Q2 the crowd controls' damage cap:** confirmed (CalculateAmount SAE l.488–522: a level-80 warrior's base health / 4.75), only for a
  spell with ProcFlags and without a PROC_TRIGGER_SPELL effect (l.499): a stun or root without proc flags does not break on damage. Class
  script 7801 (the glyphs of Fear and Frost Nova, l.508–519) held by the caster is an error, not ignored. The server's five types there:
  confuse, fear, stun, root, transform; transform's break is not built (Gaps).
- **Q3 the Frost Fever slow group:** confirmed, the bug fix kept. Once Kalexand is on the runner beside Valdris (S12c1) the rule goes live
  in the fights: GAPS.md names it as an expected difference for S12c1. A test: two Frost Fevers from different casters on one target, one
  slow counts, and when the stronger ends the other takes over.
- **Gaps wording:** the resistance racials are aura 186 (attackers' spell hit −2 %), not resistances; kept out because boss spells reading
  them is its own declared golden step.

## Fable's answer on diminishing returns [Fable, 7 Dec 2026]

Build diminishing returns once as a general part: the 10 s PvP cap and the levels, a player attacker on a player victim only. A charmed druid
recasts roots or Cyclone on the same member within one charm; without levels he chain-controls a healer, and the Deathwhisper reruns the two
accepted exceptions hang on would rest on a known-wrong control length. Bounds:
1. The diminishing group and type are exported only for the charm tables' control spells; a control spell without one is an error.
2. Player on player only; a creature's control on a player stays as it is (Gaps: no trained fight has one).
3. The state is plain data on the victim (it serialises with the world).
4. Tests: the cap on Entangling Roots; three casts in a row and the immune fourth; the reset after the server's interval; two groups apart.
5. Psychic Scream and Hammer of Justice go through it too.
Built in spells/diminishing.ts (tests/engine-charm-diminishing.test.ts).
