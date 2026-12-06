# Protection Paladin S6c1 (Durgur on the runner, and the fights) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Durgur, the default raid's off tank (paladin:tank, a Dwarf), fights every boss through the spell runner with the guide's 969 rotation
written as data, as Valdris tanks since S2c1 and Khaonan heals since S3c1:
- a new rotation condition `lastCast` ("my last spell on the global cooldown was / was not this one"), which lapses after an empty GCD,
  with its editor words in enGB and deDE;
- `server/rotations/prot-paladin.json` follows Wowhead's WotLK Classic protection paladin guide (WaltherLeopold); its `judgement` entry
  resolves through the playbook's judgement choice;
- his buffs and debuffs come from his real spells, with no double count: the blessings stay the planner's as his fixed share, the
  playbook's judgement provision goes away for a runner paladin, and `keepDebuff` never extends a runner's aura;
- the off tank's playbook behaviour through the existing rules (taunt swaps, add pickup, taunt-back with Righteous Defense as Hand of
  Reckoning's alternative, Divine Protection through defensiveTable.ts), and Divine Sacrifice only through a new playbook rule shaped like
  Heroism's;
- the mana test (tools/healer-mana.ts generalised) gates the declared golden step;
- Durgur in the lab beside Valdris.

**Architecture:**
- **`lastCast`** is runner state, not decider state: `CasterState.lastGcd` is written where TriggerGlobalCooldown runs (runner.ts
  startCast and queueNextMelee), so a taunt request or a client cast counts as much as a rotation decision. The view carries it as
  `lastGcd: { spell, remains }`, and rotation.ts `evaluate` reads it. It is plain data on the caster (serialisable). It lapses one GCD
  length after the GCD it started ended ("an empty GCD", Fable's answer 1).
- **The playbook's judgement** is a rotation name (`judgement`) that loads as Judgement of Wisdom 53408 (the playbook's default) and is
  flagged on the resolved entry; `casters.ts enableCasters` swaps it for the unit's playbook choice (providers.ts JUDGEMENT_DEBUFFS).
- **Raid buffs:** providers.ts `FIXED_SHARE["paladin:tank"]` names the eight blessing providers; raidBuffs.ts drops the judgement provision
  for a runner paladin; `keepDebuff` leaves a runner's held debuff alone.
- **The off tank:** bots.ts `tauntBack` gains TankPaladinStrategy's node alternative (Righteous Defense at the attacked friend). The rest
  is already general (runnerTaunts reads `TAUNT.paladin` in his kit; defensives.ts casts a runner's class defensive).
- **Divine Sacrifice:** a raid-wide mechanic kind `divine-sacrifice` (raidMechanics.ts), fired by `divineSacrifice.ts` from bots.ts:
  the first living runner paladin of its slots whose kit holds 64205 requests it once per attempt at the rule's moment.
- **Golden stays identical until Task 9**, the one declared step: no `paladin:tank` rotation is in `rotations.ts ROTATIONS` before it,
  so no scenario enables Durgur; the tests pass the rotation through `buildScenario`'s `rotations` option.

**Tech Stack:** TypeScript (Node 24, `node --test`), the engine's plain-data world, the spell runner (`src/engine/spells/`), the tactics
editor (`src/tactics/`), AzerothCore's source in `.pb-build/src/server/`, mod-playerbots in `.pb-build/modules/mod-playerbots/`.

**Spec:** `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md`, section "S6c1: Durgur on the runner, and the fights", "The
rotation's guide" and build step 3. S6a (39bfab8, d6bb2f2) and S6b (e599262) are committed. Their handover to S6c1
(`2026-12-05-prot-paladin-s6a-part2.md` "Handover") is closed here: the rotation with `lastCast` (Tasks 1–3), FIXED_SHARE and the l.75
throw (Task 4), the keepDebuff guard (Task 4), the Divine Sacrifice rule (Task 6), Righteous Defense as the alternative (Task 5), the mana
test (Task 7), the declared golden step (Task 9). S6c2 (the human's paladin, the HUD, the browser as the off tank) is not in this plan.

---

## Rules for every task

- **AzerothCore's code and mod-playerbots' code win.** Cite file and line in comments. The paths:
  - under `.pb-build/src/server/`: PAL = scripts/Spells/spell_paladin.cpp, S = game/Spells/Spell.cpp, SE = SpellEffects.cpp,
    U = game/Entities/Unit/Unit.cpp;
  - PB = `.pb-build/modules/mod-playerbots/src/`, PBC = `.pb-build/modules/mod-playerbots/conf/playerbots.conf.dist`.

  Where this plan and the code differ, follow the code, change the test to the code's rule, and report it with the line.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit, do not push.** The controller commits the checked stage. Never touch the owner's boss playbooks
  (`server/playbooks/marrowgar.json`, `deathwhisper.json`, `saurfang.json`); `server/playbooks/dummy.json` is the lab file the spec names
  (Task 10 only). Never `.env` or `server/runtime/`.
- **Tests:** `node --test <file>` for one file, `npm test` for the suite (S6b ended at 1 790 pass, 2 skipped, 1 todo: the known
  Deathwhisper wave test), and `npx tsc --noEmit -p .`. Each task ends with all three green.
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task except Task 9, the declared step. Any other change of
  a hash is a bug: stop and find it.
- **Sims:** `node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty <d> --seconds 600 --seeds 1,7,42`
  for Marrowgar 10N and 25H, Deathwhisper 10N and 10H, Saurfang 10N.
- **Our own choices** (an order, a threshold, a reading of the guide) are marked "ours" in the rotation's notes or the comment.
- **Questions** go to Fable through the controller (NEEDS_CONTEXT), never to the owner.
- Files are written with LF line endings.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/spells/state.ts` (modify) | `CasterState.lastGcd` |
| `src/engine/spells/runner.ts` (modify) | enableCaster's `lastGcd: null`; startCast and queueNextMelee write it; "Open points S6c1 adds" (Task 11) |
| `src/engine/spells/view.ts` (modify) | `CasterView.lastGcd` (the caster's part) |
| `src/engine/rotation.ts` (modify) | the condition `lastCast` (`is`); `ResolvedEntry.judgement`; `withJudgement` |
| `src/tactics/rotationEdit.ts`, `rotationWords.ts`, `labels.ts`, `docs/BROWSER-TEXT.md` (modify) | the condition in the editor, enGB and deDE |
| `src/engine/character/specs.ts` (modify) | `ROTATION_SPELLS["paladin:tank"]`; KITS comment |
| `src/engine/casters.ts` (modify) | enableCasters swaps the playbook's judgement; head comment (Task 9) |
| `server/rotations/prot-paladin.json` (create) | the guide's rotation |
| `src/engine/character/providers.ts` (modify) | `FIXED_SHARE["paladin:tank"]` |
| `src/engine/raidBuffs.ts` (modify) | no judgement provision for a runner paladin; keepDebuff's runner guard |
| `src/engine/bots.ts` (modify) | tauntBack's Righteous Defense alternative; the Divine Sacrifice rule's call |
| `src/engine/raidMechanics.ts`, `src/engine/divineSacrifice.ts` (create), `src/engine/bosses/index.ts`, `src/engine/scenario.ts` (modify) | the rule kind, its firing, its icon, its check at the build |
| `src/tactics/editing.ts`, `Lists.ts`, `Inspector.ts`, `TacticsPage.ts`, `labels.ts` (modify) | the Divine Sacrifice rule in the editor |
| `tools/healer-mana.ts` (modify) | the mana test for any mana runner (`--unit`, `--spec`, `--rotation`) |
| `src/engine/rotations.ts` (modify, Task 9) | loads prot-paladin.json |
| `server/playbooks/dummy.json` (modify, Task 10) | Durgur in the lab |
| tests (create) | `engine-last-cast`, `engine-pal-rotation`, `engine-pal-buffs-runner`, `engine-pal-tank-bot`, `engine-divine-sacrifice-rule`, `engine-pal-kills` |

---

### Task 1: The `lastCast` condition

The guide's 969: never two 6 s spells in a row. Fable's answer 1: a condition on the 6s only, "the last GCD cast was not a 6"; it lapses
after an empty GCD (without the lapse, Hammer stays blocked after Shield until a 9 is free); its state is serialisable on the caster.

**Files:** `src/engine/spells/state.ts`, `src/engine/spells/runner.ts`, `src/engine/spells/view.ts`, `src/engine/rotation.ts`;
test `tests/engine-last-cast.test.ts` (create).

- [ ] **Step 1: Read** runner.ts startCast and queueNextMelee (TriggerGlobalCooldown, S l.3821, l.9264–9305), view.ts casterPart,
  rotation.ts SHAPES and evaluate.
- [ ] **Step 2: Write the failing test**

```ts
// S6c1 Task 1: lastCast, the 969's condition (spec "The rotation for S6c1", Fable's answer 1).
test("the GCD's cast is remembered on the caster: spell and its lapse, one GCD length after the GCD's end", ...);
test("a spell off the GCD (Hand of Reckoning, category 0) does not change it", ...);
test("evaluate: lastCast is / is not, before and after the lapse (an empty GCD)", ...);
test("loadRotation: lastCast names a kit spell and needs a boolean `is`", ...);
test("plain data: structuredClone keeps it (serialisable)", ...);
```

  The lab (`buildScenario` with `server/playbooks/dummy.json` and Durgur added by the test) casts Shield of Righteousness through
  `requestCast`; `casterState(durgur).lastGcd` is `{ spell: 61411, lapses: at + 3000 }` (GCD 1500 ms, unhasted: a melee spell,
  S l.9276–9283).
- [ ] **Step 3: Run it to see it fail.**
- [ ] **Step 4: Build it**
  - `CasterState.lastGcd: { spell: number; lapses: number } | null`; enableCaster sets null.
  - startCast and queueNextMelee: after `gcdOf`, `if (gcd) state.lastGcd = { spell: spell.id, lapses: at + 2 * gcd }`.
  - `CasterPart.lastGcd: { spell: number; remains: number } | null` (null once lapsed).
  - `Cond` gains `{ lastCast: string; is: boolean }`; `CondKind` `"lastCast"`; SHAPES `["lastCast", { name: "lastCast", arg: "is",
    type: "boolean" }]`; the name must be a kit spell (as cooldownReady). evaluate: `const last = view.lastGcd?.spell ?? null;
    holds: (last === c.spell) === c.arg, value: last === c.spell`.
- [ ] **Step 5: Run** the test, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no rotation reads it).

---

### Task 2: `lastCast` in the editor, enGB and deDE

**Files:** `src/tactics/rotationEdit.ts` (FormKind `lastCast`, subject `kit`, compares `yes`/`no`; formOf, condOf, checkOf),
`src/tactics/rotationWords.ts` (condText, valueText), `src/tactics/labels.ts` (kinds, conds, both locales), `docs/BROWSER-TEXT.md`;
tests in `tests/tactics-rotation-edit.test.ts` and the words test (whichever exist: grep `membersBelow` in tests/).

- [ ] **Step 1: Write the failing tests:** the form round trip (`{ lastCast: "shieldOfRighteousness", is: false }` ↔ form ↔ cond), the
  words in both locales, `withForm` to and from `lastCast`.
- [ ] **Step 2: Build it.** The words (ours; the German is the planner's):
  - kind: `My last spell on the global cooldown` / `Mein letzter Zauber mit globaler Abklingzeit`;
  - conds: `my last spell on the global cooldown was {spell}` / `mein letzter Zauber mit globaler Abklingzeit war {spell}`;
    `my last spell on the global cooldown was not {spell} (or an empty global cooldown followed it)` / `mein letzter Zauber mit globaler
    Abklingzeit war nicht {spell} (oder eine leere globale Abklingzeit folgte ihm)`.
- [ ] **Step 3: Run** the tests, `npm test`, tsc, golden.

---

### Task 3: The guide's rotation, and the playbook's judgement

**Files:** `src/engine/character/specs.ts` (ROTATION_SPELLS), `src/engine/rotation.ts` (`ResolvedEntry.judgement`, `withJudgement`),
`src/engine/casters.ts` (enableCasters), `server/rotations/prot-paladin.json` (create); test `tests/engine-pal-rotation.test.ts`.

- [ ] **Step 1: Read** the spec's "The rotation's guide" and the guide summary; PB TankPaladinStrategy.cpp l.68–186 and
  GenericPaladinStrategy.cpp l.26 (Lay on Hands at critical health); PBC l.445 (critical health 25).
- [ ] **Step 2: Write the failing test**

```ts
// S6c1 Task 3: prot-paladin.json in the lab (the dummy, Durgur added by the test; ROTATIONS does not hold it yet).
test("it loads: every name a kit spell or an aura, the source Wowhead's guide", ...);
test("the 969: over 60 s at the dummy no 6 follows a 6 (61411, 53595), and no GCD stays empty while a 6 or 9 is ready", ...);
test("Holy Shield is kept up; Sacred Shield on himself when missing; Divine Plea on cooldown", ...);
test("the judgement entry casts the playbook's choice: Wisdom 53408 by default, Light 20271 with buffs.judgements.Durgur = light", ...);
test("Avenger's Shield, Holy Wrath and Exorcism are off; Hammer of Wrath only under 20 %", ...);
```

- [ ] **Step 3: Build it.**
  - `ROTATION_SPELLS["paladin:tank"]`: the kit's casts by name (`judgement` 53408 stands for the playbook's judgement; `judgementOfLight`
    20271, `judgementOfJustice` 53407, `holyShield`, `shieldOfRighteousness`, `hammerOfTheRighteous`, `consecration`, `avengersShield`,
    `exorcism`, `holyWrath`, `hammerOfWrath`, `handOfReckoning`, `righteousDefense`, `divinePlea`, `sacredShield`, `divineSacrifice`,
    `layOnHands`, `divineProtection`) and the auras `righteousFury` 25780, `sealOfVengeance` 31801, `holyVengeance` 31803, `forbearance`
    25771.
  - `PLAYBOOK_JUDGEMENT = "judgement"`: loadRotation flags an entry whose cast is that name (`judgement: true`, absent otherwise);
    `withJudgement(rotation, spell)` swaps its spell in `entries`, `spells` and `spellsByTarget`. enableCasters applies it from
    `JUDGEMENT_DEBUFFS[world.playbook?.buffs?.judgements?.[unit.name] ?? DEFAULT_JUDGEMENT].judgement`.
  - The rotation (Fable's "The rotation for S6c1"):
    1. `lay-on-hands` (self, `healthBelow 25`; mod-playerbots' critical health, ours as the threshold source);
    2. `shield-of-righteousness`, `hammer-of-the-righteous`: each `lastCast` is false for both 6s;
    3. `holy-shield`; `sacred-shield` (self, `buff sacredShield up false`); `divine-plea` (on cooldown, ours: T10 4P, not at 65 %);
       `consecration`; `hammer-of-wrath` (`targetHpBelow 20`, in place of Judgement); `judgement`;
    4. off: `avengers-shield`, `holy-wrath`, `exorcism`.
  - The notes name the guide's potion and Hands (not built), Seal of Command in AoE (the deviation), the taunts and defensives as tactics.
- [ ] **Step 4: Run** the test, `npm test`, tsc, golden (identical).

---

### Task 4: His buffs and debuffs from his real spells, no double count

**Files:** `src/engine/character/providers.ts` (FIXED_SHARE), `src/engine/raidBuffs.ts` (l.72–79, keepDebuff l.431–432); test
`tests/engine-pal-buffs-runner.test.ts`.

- [ ] **Step 1: Write the failing test**

```ts
test("Durgur on the runner: the build does not throw; the eight blessings are his fixed share", ...);
test("no judgement provision for a runner paladin; his 20186 arrives with his first judgement, on what he judged only", ...);
test("Heart of the Crusader 54499, JotJ 68055, Vindication 26017 come from his hits, not at the build", ...);
test("keepDebuff never extends a runner's aura: with a second, model paladin, Durgur's 20186 keeps its own end", ...);
test("Devotion Aura 48942 and Improved Devotion Aura 63514 stay his owned area auras", ...);
```

- [ ] **Step 2: Build it.** FIXED_SHARE `"paladin:tank": [20217, 25898, 25899, 48932, 48934, 48936, 48938, 20911]` [Fable, answer 4];
  the provision loop skips a runner paladin's judgement (the throw goes); keepDebuff: `if (held) { if (!casterState(source) &&
  source.alive) held.until = Infinity; return; }`. l.449's error (a provider debuff replacing a runner aura) stays.
- [ ] **Step 3: Run** the test, `npm test`, tsc, golden (identical: Durgur is no runner in golden).

---

### Task 5: The off tank's behaviour

**Files:** `src/engine/bots.ts` (tauntBack); test `tests/engine-pal-tank-bot.test.ts`.

- [ ] **Step 1: Read** PB TankPaladinStrategy.cpp l.52–60 (hand_of_reckoning's alternative "righteous defense") and l.115–122 ("lose
  aggro" at ACTION_HIGH + 7); PB's righteous defense action's target (grep `righteous defense` in PB Ai/Class/Paladin).
- [ ] **Step 2: Write the failing test** (Saurfang 10N and Deathwhisper 10N with prot-paladin.json as a test rotation):
  - the rune swap's taunts from Durgur are Hand of Reckoning 62124 through the runner (spell events, its cooldown set);
  - Saurfang's defensive-blood-power rule makes Durgur cast Divine Protection 498 through the runner when he holds the boss;
  - Deathwhisper's adds: Durgur picks up a loose add with his taunt;
  - tauntBack: Hand of Reckoning on cooldown and the target on a friend → Righteous Defense 31789 at that friend (a direct unit test).
- [ ] **Step 3: Build it.** tauntBack: when Hand of Reckoning cannot be cast (canCast refuses) and the kit holds Righteous Defense, ask
  31789 at the target's victim (a friend; PB's node alternative), through the runner.
- [ ] **Step 4: Run** the tests, `npm test`, tsc, golden (identical).

---

### Task 6: The Divine Sacrifice rule

Fable's answer 5: a playbook rule shaped like Heroism's, set by the owner; without the rule there is no cast.

**Files:** `src/engine/raidMechanics.ts` (`divine-sacrifice`), `src/engine/boss.ts` (MechanicDef), `src/engine/bosses/index.ts` (icon),
`src/engine/divineSacrifice.ts` (create: check and firing), `src/engine/scenario.ts` (the check), `src/engine/bots.ts` (the call),
`src/tactics/editing.ts`, `Lists.ts`, `Inspector.ts`, `TacticsPage.ts`, `labels.ts`, `docs/BROWSER-TEXT.md`; test
`tests/engine-divine-sacrifice-rule.test.ts`.

- [ ] **Step 1: Write the failing test:** no rule, no 64205; a rule at the pull → one 64205 from Durgur through the runner and 70940 on
  the raid; at a boss health → only at or below it; a stage that does not exist → the build throws; once per attempt.
- [ ] **Step 2: Build it.** Fires when the boss is engaged and the rule's difficulty, stage and health hold; its caster is the first
  living runner paladin of its slots (raid order) whose kit holds 64205 and whom canCast allows; it records the rule as fired only once
  the request is made. The editor: an "Add {spell}" button while the raid holds a paladin tank and the playbook has no such rule; the
  Inspector's moment fields (as Heroism's), a hint when no paladin tank is in the raid.
- [ ] **Step 3: Run** the tests, `npm test`, tsc, golden (identical: no playbook has the rule).

---

### Task 7: The mana test (it may stop the plan here)

**Files:** `tools/healer-mana.ts` (generalised); test in `tests/engine-pal-rotation.test.ts` (the cheapest-spell helper).

- [ ] **Step 1: Generalise:** `--unit <name>` (default Khaonan), `--spec` and `--rotation <file>` for a test rotation; the cheapest list
  per spec (`CHEAPEST_OF`: the druid's heals; the paladin's rotation spells without a precondition: Shield of Righteousness, Hammer of the
  Righteous, Holy Shield, Consecration, the judgement; ours).
- [ ] **Step 2: Run** `node tools/healer-mana.ts --unit Durgur --spec paladin:tank --rotation server/rotations/prot-paladin.json` over the
  three 10N bosses, seeds 1, 7, 42. **A FAIL stops the plan before Task 9:** report the margins per run; no constant is retuned
  [Fable, answer 8]. A FAIL is first suspected as an engine bug (Divine Plea runs permanently).

---

### Task 8: The sims with Durgur, before golden

- [ ] Run the sims with prot-paladin.json passed as a test rotation (a scratch script or `--rotation` on sim.ts if simple) and fix every
  throw at its source (each named in the report). A boss that stops dying is reported with the numbers, never tuned.

---

### Task 9: Durgur on (the declared golden step)

**Files:** `src/engine/rotations.ts`, `src/engine/casters.ts` (head comment), `tests/engine-pal-kills.test.ts` (create),
`tests/golden/marrowgar.json`.

- [ ] **Step 1:** `node tools/golden.ts --save .golden-before/durgur` and the sims before (done before any S6c1 code).
- [ ] **Step 2: The kill test:** each 10N boss, seed 1, dies; Durgur cast his rotation (≥ 50 casts), swung (6603), and no model damage
  from him.
- [ ] **Step 3:** `rotations.ts` loads prot-paladin.json.
- [ ] **Step 4: The declared change.** `node tools/golden.ts --first-diff-from .golden-before/durgur --own Durgur`: every changed run's
  first difference is Durgur's own event or follows from his play. `npm test`: each test that changes is named with its cause. The sims
  after, with the before-and-after table; every boss that died still dies. `tests/engine-speed.perf.ts` passes. Then
  `node tools/golden.ts --write` and `node tools/golden.ts` (`all 36 runs identical`). Otherwise stop and report.

---

### Task 10: Durgur in the lab

**Files:** `server/playbooks/dummy.json` (the raid gains `{ "name": "Durgur", "cls": "paladin", "role": "tank" }`).

- [ ] Diff the working tree first. Confirm the mage's and Valdris's lab numbers are unchanged (`node tools/sim.ts --dps --playbook
  server/playbooks/dummy.json --seconds 600 --seeds 1`, before and after). The dummy never attacks: Durgur's taunts and defensives stay
  quiet; his 969 shows in the lab's meter and the Rotation tab's trace.
- [ ] Browser: the lab headless with the scratchpad's shoot.mjs (the preview pane runs hidden): Durgur's lines in the meter by spell,
  his Rotation tab with the `lastCast` words, deDE then enGB. Say what was checked.

---

### Task 11: The open points, the night report

- [ ] runner.ts: "Open points S6c1 adds" (and remove the S6a points closed here: MELEE_SPECS's note, Improved Devotion Aura's hooks if
  reached).
- [ ] `docs/NIGHT-REPORT.md`: "Protection Paladin S6c1: Durgur on the runner, and the fights (6 Dec 2026)": built, deviations, Fable
  decisions used, the sims table, the mana margins, open [I] points, not verified, checks.
- [ ] Gates: `npm test`, tsc, golden written or identical, the parity mutant suites (dk, druid, buffs, pal).

---

## What stays open after S6c1

- The human's paladin (S6c2): the bar, the frames, targeting, the browser as the off tank.
- The lab editor shows the `judgement` entry by Judgement of Wisdom's name whatever the playbook chooses (the decision trace names the
  spell cast).
- Righteous Defense's attackers in unit id order [I]; Divine Sacrifice's group size [I] (S6a's).

## Self-review against the spec

- Durgur on the runner: rotation file and ROTATION_SPELLS (Task 3), `lastCast` and its words (Tasks 1–2), MELEE_SPECS (already since
  S6a Task 4, noted), enableCasters takes him and the model goes (Task 9: a runner unit never reaches MODELS in bots.ts).
- Off tank: taunt swaps and add pickup through runnerTaunts (Task 5 tests), taunt-back with Righteous Defense (Task 5), Divine
  Protection through defensiveTable.ts (Task 5 test), Divine Sacrifice only by rule (Task 6).
- Buffs and debuffs from his spells, fixed share, no double count (Task 4).
- The mana test that may stop (Task 7); the declared golden step with first differences, kills, no retuning, the speed test (Task 9);
  the lab (Task 10).
- The guide: every guide item is either an entry, an off entry, or a note (Task 3); Seal of Command's deviation in the notes.

## Questions for Fable

None open at writing. If the mana test fails (Task 7) or a boss stops dying (Tasks 8–9), the stage stops and reports.

## Execution note (6 Dec 2026)

Tasks 1–7 were carried out. The mana test (Task 7) failed in Deathwhisper 10N on all three seeds (lowest margin −219), so the stage
stopped before Task 8, as the spec demands. The cause: in phase one Consecration and Holy Shield are cast on cooldown with no enemy in
reach. The question to Fable is in docs/NIGHT-REPORT.md (S6c1): Consecration under mod-playerbots' melee gate (CastMeleeSpellAction::isUseful).
Tasks 8–11 wait for the answer.

## Fable's decisions (6 Dec 2026) and the tasks they add

1. **Consecration's melee gate:** a rotation condition, "my target is within melee range" (`targetInMeleeRange`) [Fable, 6 Dec 2026].
   It reads reach.ts `withinMeleeRange`, the test auto attack uses (swing.ts).
   - It goes on Consecration and on Holy Wrath's off entry, with a note naming mod-playerbots' gate (PaladinActions.h l.42, l.145–148;
     AiObject.h l.252–257; GenericSpellActions.cpp l.251–258).
   - No other entry gets it.
   - The editor words come in enGB and deDE, with a row in BROWSER-TEXT.md.
   - **Task 7b:** the condition with TDD (rotation.ts shape and evaluate, view.ts, rotationEdit, rotationWords, labels), the rotation file,
     then the mana test again (three seeds × three 10N fights).
2. **Divine Sacrifice on models**, bounded [Fable, 6 Dec 2026]. Golden stays identical.
   - **Task 9b**, after the golden step and before the lab:
     1. Divine Guardian's 70940 in combat.ts `takenModifier` for models, with its DBC school mask confirmed.
     2. The split on model victims: 30 % after the model's own mitigation, to the paladin through his real taken path, with the caps.
     3. A school as required data on each model damage source, checked at load.
     4. No general CalcAbsorbResist.
   - The throw test is replaced by mixed-raid tests of both auras.
   - The fallback: if giving every source a school is large, step 1 lands alone, and buildScenario refuses the split at load.

## Results (6 Dec 2026)

- **Task 7b** is built. The mana test passes on all nine runs: lowest margins 5353–6894.
- **Task 8:** the sims ran with Durgur on.
- **Task 9:** Durgur is on.
  - The first diff: 36/36 runs, all "own". At t = 0 the models' 54499 from Durgur is gone.
  - The perf test passes, and the snapshot is saved as `.golden-before/durgur-on`.
  - **Not written:** Deathwhisper 10H seed 42 throws in procs.ts `procModelMelee`. A charmed Durgur's model strike meets his done-melee
    proc auras. That is a new question for Fable (docs/NIGHT-REPORT.md, S6c1 continued).
- **Task 9b** is built with all four steps. The magic schools' split is refused at the build: the paladin's partial resist
  (CalcAbsorbResist U l.2357) needs player resistances that no sheet carries. So Marrowgar and Deathwhisper refuse the rule, and
  Saurfang allows it.
  - A fix found on the way: the rule's request was starved by the unit's own decisions, so `requestCast(…, { first: true })` at the new
    order REQUEST_FIRST.
  - Golden is identical after 9b.
- **Task 10:** Durgur is in the lab raid. The browser check of the tactics page was done in deDE and enGB.
- **Task 11:** the night report has the results, and runner.ts lists the open points.

## Fable's answer to Q3 (6 Dec 2026) and the end

- **Q3, the charmed runner: B now** [Fable], a recorded deviation. bots.ts's charmed stand-in hit (`strike(…, { charmedStandIn: true })`)
  raises none of the runner's attacker procs (procs.ts `procModelMelee`). Every other such hit still throws.
  - Test: tests/engine-charmed-stand-in.test.ts.
  - **A** becomes the later stage "charmed runners": all charmed runners at once, before the next melee class goes on the runner.
    It also covers Fable's note that "a charmed healer heals the boss" looks like a deviation.
- Deathwhisper 10H seed 42 now runs: a wipe at 77 %, as before Durgur (75 %).
- Golden is written: 36 hashes, matching `.golden-before/durgur-on`.
- The end gates pass. The night report has the final sims table.
