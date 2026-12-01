# Restoration Druid S3c2 (the human's druid: raid-frame targeting, self-cast from Wow.exe, the healer's HUD) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The human plays Khaonan, the Restoration Druid, in the training page through the same spell runner as the bot:
- a click on a raid frame targets that member, and the bar's key casts at the target [Owner: "A"]; mouseover casting is not in S3c2;
- a heal pressed with an enemy targeted or with no target follows the 3.3.5a client: its target choice, the CVar autoSelfCast and its
  friendly-target rules, read from Wow.exe with the addresses cited;
- the bar holds the druid's kit on the client's keys (WTF\defaultbindings.wtf), in a layout we set after the rotation's priority;
- the raid frames show the druid's own HoTs on each member with their time left, and the player frame his mana;
- refusals are the client's GlobalStrings texts; every press goes through `clientInput.ts`'s gate and AzerothCore's spell queue, as for
  the DK;
- the start page offers the Restoration Druid (Healer); it shows "soon" today;
- the lab and the training page as the healer are checked in the browser, in deDE and enGB.

**Architecture:**
- **`src/engine/clientInput.ts`** gains the client's target choice for a press (Wow.exe 0x80c790 with 0x80bc80, 0x7293d0, the CVar
  autoSelfCast at 0xbd0920), its local refusals for the target (range, bad targets) and its targeting mode (the spell waiting for a unit,
  0xd3f4e4; the targeting hand) [Owner, 30 Nov 2026: build it; the default follows the client, autoSelfCast on].
- **The client's target and range tests** are the reference client's reading of 0x809610, 0x7ff480 and 0x803850. Task 0 moves the file
  that holds it, `src/world/SpellRange.ts` (no imports of its own), with `git mv` to `src/engine/spellRange.ts`, and repoints the
  reference client's importers to it [Fable, 30 Nov 2026: `src/engine` imports nothing from the reference client]. Task 1 confirms each
  rule in the binary and corrects it there. A small adapter (`clientTargets.ts`) feeds it from the engine's units.
- **The human's druid on the runner** (`scenario.ts`): `HUMAN_SPECS` gains `druid:healer`; the human's character in a shared slot
  (`healers`: Stalorent and Khaonan) is chosen by slot and class.
- **The bar per spec** (`src/training/actionBar.ts`): `ACTION_BARS` by KITS key, the DK's as before and the druid's twelve. The HUD and
  `inputs.ts` take the human's bar instead of the DK's constant. A button's state is read at the target the press would take.
- **The raid frames** (`Hud.ts` with a pure `src/training/raidFrames.ts`): clickable, the selection marked, the caster's own HoTs with
  seconds left.

**Golden stays identical after every task.** No golden run has a controlled unit (`tools/golden.ts` builds every run without
`controlled`), the client's code runs only on presses, and the HUD's mapping of refusals to texts is the page's (golden hashes the
decision events with their reasons, so the refusal words stay as they are [Fable]). The new `CasterState.client` is not in the frames
(`recording.ts` does not serialise CasterState [Fable]). Every task's check runs `node tools/golden.ts` and expects `all 36 runs identical`.

**Tech Stack:** TypeScript (Node 24, `node --test`); Ghidra 11.0.1 and `tools/re/` (AGENTS.md "Reverse-engineering tools"); the
client's archives through `src/gateway/ClientArchives.ts`; the training page (`training.html`) and the tactics editor's lab
(`tactics.html`) in the Browser pane.

**Spec:** `docs/superpowers/specs/2026-11-25-resto-druid-s3-design.md`, section "S3c2: the human's druid" and build step 4. It follows
S3c1 (`2026-11-30-resto-druid-s3c1.md`, Khaonan on the runner with `server/rotations/resto-druid.json`) and S2c2
(`2026-11-24-blood-dk-s2c2.md`: `clientInput.ts`, `spellQueue.ts`, `actionBar.ts`, `inputs.ts`, the HUD's bar and error line).

---

## Rules for every task

- **Client behaviour comes from Wow.exe 12340 by reverse engineering.** Cite the addresses in the comment. No test sessions in the native
  client (the owner, 19 Nov 2026). FrameXML's Lua and XML are read as data through the gateway (`ClientArchives`), with file and line.
  The reference client's code (`src/world/Spells.ts cast()`, and `SpellRange.ts`, moved to `src/engine/spellRange.ts` by Task 0) is a
  lead, not a source: each rule taken from it is confirmed in the binary and cited with the address.
- **`src/world/` stays untouched, with one exception** [Fable]: Task 0 repoints its imports of the moved file, and Task 1 corrects
  `src/engine/spellRange.ts` where the binary differs, with `tests/spell-range.test.ts` changed to the binary's rule. The engine imports
  nothing from `src/world/`.
- **Server behaviour comes from AzerothCore.** Paths under `.pb-build/src/server/game/`: S = Spells/Spell.cpp, SI = Spells/SpellInfo.cpp,
  SH = Handlers/SpellHandler.cpp, U = Entities/Unit/Unit.cpp, P = Entities/Player/Player.cpp.

  Where this plan and the code or the binary differ, the code or the binary wins: change the test to it and report it with the line or
  address.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit.** Stage only the files a task names. Never touch `.env`, `server/runtime/`, a playbook or a rotation file.
- **Tests:** `node --test <file>`, `npm test`, `npx tsc --noEmit -p .`, and `node tools/golden.ts` (`all 36 runs identical`).
- **Words:** our own labels in enGB and deDE, each recorded in `docs/BROWSER-TEXT.md`; game text from the DBCs and GlobalStrings.lua. A
  missing GlobalStrings key is an error, never the other language.
- **Decisions** of the owner and of Fable (30 Nov 2026) are listed at the end and marked [Owner] or [Fable] where they apply. New questions
  go to Fable (technical) or, through the controller, to the owner (what the player sees or does).

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/spellRange.ts` (moved from `src/world/SpellRange.ts`, Task 0; corrected by Task 1) | the client's target mask, target test and range (0x809610, 0x7ff480, 0x803850), pure |
| `src/world/Spells.ts`, `src/world/SpellApi.ts`, `src/world/WorldClient.ts`, `tests/spell-range.test.ts` (modify, Task 0) | their import of the moved file |
| `tools/character-data.ts` (modify, Task 2) | the cast record's TargetCreatureType and minimum ranges, so the adapter can refuse them |
| `src/engine/clientInput.ts` (modify) | Task 1's findings in the head's table; `clientCastTarget`, the press's target choice; `clientTargetUnit` (TargetUnit), `clientSpellTargetUnit` and `clientStopTargeting` (targeting mode); `clientPress` and `clientEscape` use them |
| `src/engine/clientTargets.ts` (create) | The adapter from the engine's units and spell records to `spellRange.ts`'s `RangeSpell` / `RangeTarget`; it throws on what the client's tests do not build (a range mod, a creature type, a minimum range) |
| `src/engine/spells/state.ts` (modify) | `CasterState.client`: the client's spell waiting for a target (0xd3f4e4) |
| `src/engine/character/specs.ts` (modify) | `HUMAN_SPECS` gains `druid:healer` |
| `src/engine/scenario.ts` (modify) | `ScenarioOptions.controlledClass`: the human's character in a shared slot |
| `src/training/actionBar.ts` (modify) | `ACTION_BARS` by spec, `barOf`, `hudSpells(module, spec)`, `serverError(reason, spell)`, the new client refusals' keys |
| `src/training/raidFrames.ts` (create) | `ownHots`: the caster's own HoTs on a member, with ms left and stacks (pure) |
| `src/training/inputs.ts` (modify) | the inputs `target` (a raid frame's click) and the bar per spec |
| `src/training/Hud.ts` (modify) | the bar from `barOf`; raid frames clickable with the selection and the HoTs; the player's mana; a friendly target's frame; the targeting cursor |
| `src/training/main.ts` (modify) | `slot` and `cls` from the address; the bar and the HUD per spec; raid-frame clicks into the inputs |
| `src/training/StartPage.ts` (modify) | the healer playable; `StartChoice.cls` |
| `docs/BROWSER-TEXT.md` (modify) | the new texts and their sources |
| `docs/NIGHT-REPORT.md`, `src/engine/spells/runner.ts` (modify, last task) | the report and the open points |
| tests | `engine-client-input` (extend), `engine-client-targets` (create), `engine-human-druid` (create), `training-hud-bar` (extend), `training-raid-frames` (create), `engine-druid-data`, `engine-human-dk`, `pages-server-only-spells` (adjust) |

---

### Task 0: Move SpellRange.ts into the engine

`src/world/SpellRange.ts` has no imports. It is moved, not copied, so the binary has one reading in the repository [Fable, decision 1].
Its importers (read 30 Nov 2026): `src/world/Spells.ts` l.19, `src/world/SpellApi.ts` l.9, `src/world/WorldClient.ts` l.45 (not in
Fable's list, but it imports the file too), `tests/spell-range.test.ts` l.5 and l.57. `tests/engine-druid-data.test.ts` and
`tests/engine-spell-data.test.ts` name only SpellRange.dbc and import nothing to repoint. Run the grep again in case the list has changed.

**Files:**
- Move: `src/world/SpellRange.ts` → `src/engine/spellRange.ts`
- Modify: `src/world/Spells.ts`, `src/world/SpellApi.ts`, `src/world/WorldClient.ts`, `tests/spell-range.test.ts`

- [ ] **Step 1: Move and repoint**
  - `git mv src/world/SpellRange.ts src/engine/spellRange.ts`.
  - `grep -rn "SpellRange.ts\"" src tests tools`. Change every hit to the new path: `../engine/spellRange.ts` from `src/world/`,
    `../src/engine/spellRange.ts` from `tests/`.
  - In the file's head, add one line: "Moved from src/world/ in S3c2 (Fable, 30 Nov 2026): the client's own rules, used by the engine's
    clientInput.ts and by the reference client."

- [ ] **Step 2: Check**

Run `node --test tests/spell-range.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: nothing in the
engine reads the file yet).

- [ ] **Step 3: Stage**

`git add src/engine/spellRange.ts src/world/Spells.ts src/world/SpellApi.ts src/world/WorldClient.ts tests/spell-range.test.ts`
(`git mv` stages the removal.)

---

### Task 1: Wow.exe: the press's target, autoSelfCast, targeting mode

The S2c2 head of `clientInput.ts` names the client's target and range tests as unproven. S3c2 needs them: a heal is a friendly spell, and
what the client does with an enemy or no target decides where it lands.

**The planner's reading (30 Nov 2026), the starting point; confirm each item:**
- **The CVar.** `strref.py autoSelfCast`: the name at 0xa025e4, used at 0x51dbee. Its registration (0x51dbd8–0x51dbf8, `call 0x767fc0`):
  help text 0xa025f8 "Whether spells should automatically be cast on you if you do…", default 0x9e1464 = `"1"`, flags 0x20; the CVar
  object is stored at **0xbd0920** (0x51dc02). Its value is read as `*(int*)(obj + 0x30)`.
- **Its readers.** `xref.py grep 401000 9a0000 "0xbd0920]"` finds two: **0x80cbd1 in 0x80c790** and **0x80b9d0 in 0x80b5d0**.
- **0x80c790, the press's target choice** (called from 0x80cce0 at 0x80d727; its decompile is 263 lines):
  - the needed-target mask (global 0xd3f4e0) is Spell.dbc Targets (record +0x40) adjusted by EffectImplicitTargetA[0] (+0x158): 21 and
    45 add 0x100 (UNIT_ALLY), 6 and 53 add 0x80 (UNIT_ENEMY), 57 and 61 add 4, 35 adds 8, 25 and 63–75 add 2, … A mask of 0 sends at once
    with no target (`0x80ac90(0)`);
  - the unit is the press's (CastSpellByID's unit argument), or the selection (0xbd07b0/0xbd07b4) when it is 0;
  - 0x80bc80(unit, cast) tries the unit; when it fails, and autoSelfCast is set (0x80cbd1), and there is no unit, or the unit is a unit
    (type mask bit 0x8) that 0x7293d0(unit, 0) does not assist, the active player (0x4038f0) is tried with 0x80bc80.
- **0x80bc80, the try:** by the mask: UNIT_ALLY 0x100 → 0x7293d0; UNIT_ENEMY 0x80 → 0x729740; bit 8 → 0x718ca0 and 0x7293d0; bit 4 →
  0x718d70 and 0x7293d0; UNIT 2 → any selectable unit. **Which of 4 and 8 is raid and which party is open:** the planner's note named 8
  raid and 4 party, while `spellRange.ts` and AzerothCore (TARGET_FLAG_UNIT_RAID 0x4, TARGET_FLAG_UNIT_PARTY 0x8, SpellInfo.h) have
  4 = raid, 8 = party. Step 2 (k) settles it from the binary; a dead unit (health field `+0x48 < 1`) only under the mask 0x8600 or a dynamic
  flag. A fitting unit is measured (0x803850); out of it the client refuses locally through 0x808200 with **0x61
  SPELL_FAILED_OUT_OF_RANGE** or **0x80 SPELL_FAILED_TOO_CLOSE** (l.499–516 of the decompile).
- **0x7293d0 is UnitCanAssist's test:** Lua UnitCanAssist 0x60d690 calls it at 0x60d6e8. It reads UNIT_FIELD_FLAGS (+0xd4) and the
  reaction 0x7251c0 (below 4 is not friendly).
- **0x80c790 returning 0, in 0x80cce0** (0x80d72f–0x80d8ef): with the unit argument "none" (-2/-1) the client refuses with 0xB
  SPELL_FAILED_BAD_IMPLICIT_TARGETS (0x80d73a–0x80d755); a mask with UNIT_ENEMY 0x80 is refused with 0xC SPELL_FAILED_BAD_TARGETS when
  there is a selection, 0xB when there is none (0x80d7a6–0x80d7ea); every other spell enters **targeting mode**: the cast is kept at
  0xd3f4e4 (0x80d7f1) and the cursor changes (0x616270(2), 0x616800(0x1c)).
- **0x80b5d0, the usable test** (IsUsableSpell 0x541680 calls it at 0x541765; seven other callers, e.g. 0x5aa1f7): with autoSelfCast and
  a selection that is missing or not assisted for an ally spell (implicit target 21, 35, 57, 61), its target aura-state test reads the
  player instead (0x80b9d0–0x80ba1c).
- **The reference client** (`src/world/Spells.ts cast()`, and `src/engine/spellRange.ts` after Task 0) wrote the same rules from an
  earlier reading: the mask (0x809610's loop over three implicit targets), the target test, the range (0x7ff480, 0x803850) and the
  self-cast. It took 0x80bc80 "as 0x809610's test", which Step 2 (l) checks.
- **A key press is UseAction, not CastSpellByID.** FrameXML's action button calls UseAction(action, unit, button) with no unit unless the
  SELFCAST modifier is held (Alt self-cast: later [Owner]). Lua UseAction is **0x5ac000** (`luafn.py UseAction`). The lead: UseAction →
  the action's spell → 0x80da40 → 0x80cce0 with unit 0, so that 0x80c790 takes the selection. Step 2 (m) traces it.
- **SPELLMOD_RANGE.** The client applies range mods through 0x7fd970(record, 5); `spellRange.ts` does not build them, while the server
  does (cast.ts l.61, `applyModF(…, OP.RANGE, …)`). The adapter throws when a range mod touches the spell (Task 2) [Fable].

**Files:**
- Modify: `src/engine/clientInput.ts` (the head's table only; the code is Task 2's)
- Modify where the binary differs: `src/engine/spellRange.ts`, `tests/spell-range.test.ts` (each correction cites its address)

- [ ] **Step 1: The CVar**
  - `python -I tools/re/dis.py 51dbb0` and confirm the registration, the object address 0xbd0920 and the default `"1"` at 0x9e1464.
  - Confirm the value offset +0x30 in 0x767fc0's object (the same offset stopAutoAttackOnTargetChange's readers use, 0x524f59).
  - `python -I tools/re/xref.py grep 401000 9a0000 "0xbd0920]"`: write down every reader (expected: 0x51dc02, 0x80b9d0, 0x80cbd1).

- [ ] **Step 2: The target choice, 0x80c790**
  - `bash tools/re/decompile.sh 80c790 > <scratchpad>/80c790.c`, then 0x80bc80, 0x7293d0, 0x4038f0, 0x4cee50, 0x80ac90's head.
  - Answer, each with its address:
    - (a) the mask: only EffectImplicitTargetA[0] (+0x158, one `switch`), or all three as 0x809610's loop does? Compare 0x80c790's switch
      with 0x809610's loop (`decompile.sh 809610`). If they differ, the press uses 0x80c790's.
    - (b) a mask of 0 (Barkskin, Nature's Swiftness, Tranquility, Innervate?): read each kit spell's Targets and implicit targets from
      `src/generated/characters.json` and say which spells take a unit. Innervate (TARGET_UNIT_TARGET_ALLY) does.
    - (c) the unit tried: the press's unit, else the selection.
    - (d) what 0x80bc80 tests per mask bit, the dead-unit test (which field is +0x48, and the flag 0x20 at the dynamic flags), and the range
      refusal: 0x803850's test (squared 3D distance, inclusive at the maximum) and the error 0x61 or 0x80.
    - (e) the self-cast branch at 0x80cbd1: its conditions exactly; that the player is tried with the same 0x80bc80 (so out of range is
      impossible and a form or a dead player still fails); what 0x4cee50 is, and what the second 0x80bc80 call (l.256) does.
    - (f) **a friend out of range:** 0x80bc80 shows OUT_OF_RANGE and returns false; does 0x80c790 then return 0, and does 0x80cce0 then
      enter targeting mode after the error, or does the error end the press? Follow the return value of 0x80bc80 on the error path
      (l.516–522: `return false` after 0x808200) and the flags it clears.
    - (g) **a dead friend:** 0x80bc80 fails at the dead test with no error (0x5eeb70, `return false`); 0x7293d0 still assists, so no
      self-cast; confirm that 0x80cce0 enters targeting mode.
    - (h) **an enemy targeted, an ally spell:** 0x80bc80 fails at the mask (0x100 and not assisted), 0x7293d0 is 0 → the player.
    - (i) **no target, an ally spell:** the player.
    - (j) **autoSelfCast 0** (only for the record; the page has no option): targeting mode for (h) and (i).
    - (k) **Raid and party bits:** which of 0x718ca0 and 0x718d70 is raid membership and which party (read both: a group's subgroup
      compare is party), and so which mask bit (4 or 8) each test serves, in 0x80bc80 and in 0x809610. Compare with SpellInfo.h's
      TARGET_FLAG_UNIT_RAID 0x4 and TARGET_FLAG_UNIT_PARTY 0x8 and with `spellRange.ts canTarget`; correct `spellRange.ts` if it is wrong.
    - (l) **0x80bc80 against 0x809610:** list each test of 0x80bc80 (mask bits, unit flags 0x10000 and 0x100, AttributesEx6 0x1000000,
      TargetCreatureType, the dead test, the self test with AttributesEx1 0x80000 at l.373–380, the spell's shapeshift/aura fields at
      l.375–379) beside `spellRange.ts canTarget`. Write the table: the same, or different and how. **If they differ, Task 2 builds the
      press's own test (`pressTargetFits`) from 0x80bc80 instead of `canTarget`;** `canTarget` stays 0x809610's (the range and usable
      states, Step 5).
    - (m) **UseAction:** decompile 0x5ac000 and follow the spell action down to 0x80cce0; write the unit argument each call passes
      (expected 0, the selection) and any check it adds before the cast (the action's own usable test). If a key press passes through a
      check that CastSpellByID does not, the engine's `clientPress` follows UseAction's path.

- [ ] **Step 3: Targeting mode**
  - Decompile 0x80cce0 from 0x80d72f to 0x80d8ef (`dis.py 80d700`): the BAD_TARGETS / BAD_IMPLICIT_TARGETS branches and the entry into
    targeting mode (0xd3f4e4 written at 0x80d7f1).
  - Lua SpellIsTargeting 0x7fdcd0, SpellTargetUnit 0x80dc00, SpellCanTargetUnit 0x804190, SpellStopTargeting 0x809e30 (`luafn.py`):
    - what SpellTargetUnit does with a unit (expected: 0x80bc80 with the waiting cast, then the send or the local refusal, and the mode ends);
    - what SpellStopTargeting clears, and whether a new press while targeting replaces the waiting spell.
  - FrameXML (data, through `ClientArchives`): `Interface\FrameXML\SecureTemplates.lua`, the unit button's click (`type` "target": with
    `SpellIsTargeting()` it calls `SpellTargetUnit(unit)`, else `TargetUnit(unit)`; write the lines), and `UIParent.lua`'s
    ToggleGameMenu (l.2876–2911): where SpellStopTargeting stands against SpellStopCasting and ClearTarget.

- [ ] **Step 4: A raid frame's click**
  - Lua TargetUnit 0x525a30 (`luafn.py TargetUnit`): confirm it calls the target setter 0x524bf0 (`xref.py calls 524bf0`: 0x525a20 is a
    caller right before it).
  - The target setter on a **friendly** unit while attacking: read 0x6e4950's test for a unit the player cannot attack (the attack stops,
    stays on the old target, or a swing is sent and the server refuses). The druid does not attack in S3c2, so if it is long, name it
    unproven and keep `clientTarget`'s rule with a guard (Task 2).

- [ ] **Step 5: The bar's state at the target the press takes**
  - IsActionInRange 0x5a9d50 → 0x5a94c0 → 0x809610: which unit it measures (the selection only, or the self-cast unit too). An ally spell
    with an enemy selected: nil (the button not marked far) or measured at the player?
  - IsUsableAction 0x5a7e60: whether it reaches 0x80b5d0 (the caller at 0x5aa1f7 or another), so that Swiftmend's usable state with an
    enemy selected reads the player's auras (0x80b9d0's branch).

- [ ] **Step 6: The dead player's flags at the server**
  - The client's dead test reads UNIT_DYNAMIC_FLAGS 0x20 (UNIT_DYNFLAG_DEAD). Grep AzerothCore for `UNIT_DYNFLAG_DEAD`
    (`grep -rn UNIT_DYNFLAG_DEAD .pb-build/src/server/game`) and say whether a dead raid player has it (Unit::setDeathState,
    Player::setDeathState, BuildPlayerRepop). The adapter (Task 2) sets the flag by that.

- [ ] **Step 7: Write the findings**

Append to the table in `src/engine/clientInput.ts`'s head, one row per question (a)–(j), targeting mode, TargetUnit, the friendly
target change, the bar's range and usable state, the dead flag: question, answer, the addresses that show it. Then rewrite the
"Unproven" paragraph: the range and target tests move from unproven to traced. Name what stays unproven (expected: SPELLMOD_RANGE in
the client's range, which the adapter refuses; 0x7251c0's reaction table; the pet and game-object branches). Where `src/world/Spells.ts`
says the same, cite it as the reference client's earlier reading; where it differs, say so and leave it. Where `spellRange.ts` differs
(Step 2 (k), (l)), correct it there: a failing case in `tests/spell-range.test.ts` first, then the fix with its address, then
`node --test tests/spell-range.test.ts`.

- [ ] **Step 8: Stage**

`git add src/engine/clientInput.ts` (and `src/engine/spellRange.ts tests/spell-range.test.ts` if Step 7 corrected them)

---

### Task 2: The client's target choice in the engine

What Task 1 found becomes code in `clientInput.ts`. The client's target and range tests come from `src/engine/spellRange.ts` (Task 0)
through an adapter from the engine's units. If Task 1 (l) found 0x80bc80's test different from 0x809610's, the press uses its own
`pressTargetFits` (built here from 0x80bc80, with its addresses), and `canTarget` serves only the button states. The examples below follow
the planner's reading; where Task 1 found otherwise, follow Task 1.

**The adapter refuses what the client's tests do not build** [Fable]: it throws, naming the spell, when
- a range mod touches the spell (`applyModF(caster, spell, OP.RANGE, base) !== base`, mods.ts; the client's 0x7fd970(record, 5) is not
  built in `spellRange.ts`, the server's is, cast.ts l.61);
- the spell has a TargetCreatureType (Spell.dbc field 17) or a minimum range (SpellRange.dbc fields 1–2).

The engine's cast record carries neither field today, so `tools/character-data.ts` exports them (`targetCreatureType`, `minRange`,
`minRangeFriendly`; absent: 0) and the generated `characters.json` is rebuilt (`node tools/character-data.ts`). The withClient test of
Step 1 reads the DBCs directly as a second check; the adapter's throw is the guard that runs without a client.

**Files:**
- Create: `src/engine/clientTargets.ts`
- Modify: `src/engine/clientInput.ts`, `src/engine/spells/state.ts` (`CasterState.client`), `src/engine/spells/data.ts` (`CastData`'s
  three fields), `tools/character-data.ts`
- Test: `tests/engine-client-targets.test.ts` (create), `tests/engine-client-input.test.ts` (extend)

- [ ] **Step 1: Write the failing tests**

`tests/engine-client-targets.test.ts`:

```ts
// S3c2 Task 2: the adapter from the engine's units to the client's target and range tests (src/engine/spellRange.ts:
// 0x809610, 0x7ff480, 0x803850, confirmed in S3c2 Task 1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spellInfo } from "../src/engine/spells/data.ts";
import { rangeSpellOf, rangeTargetOf, clientMask } from "../src/engine/clientTargets.ts";
import { takesUnitTarget } from "../src/engine/spells/cast.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, BARKSKIN = 22812, INNERVATE = 29166, TRANQUILITY = 48447;
const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
const withClient = { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` };

test("the mask of 0x80c790: Rejuvenation and Innervate need an ally (0x100); Barkskin and Tranquility none", () => {
  assert.equal(clientMask(spellInfo(REJUVENATION)) & 0x100, 0x100);
  assert.equal(clientMask(spellInfo(INNERVATE)) & 0x100, 0x100);
  assert.equal(clientMask(spellInfo(BARKSKIN)), 0);
  assert.equal(clientMask(spellInfo(TRANQUILITY)), 0);
});

test("a raid player is friendly and in raid; the dummy is attackable and not friendly; a dead member's health is 0", () => {
  const { world, druid, tank, dummy } = druidLab();
  const t = rangeTargetOf(world, druid, tank);
  assert.equal(t.friendly && t.inRaid && t.isPlayer && !t.attackable, true);
  const d = rangeTargetOf(world, druid, dummy);
  assert.equal(d.attackable && !d.friendly && !d.isPlayer, true);
  tank.alive = false; tank.hp = 0;
  assert.equal(rangeTargetOf(world, druid, tank).health, 0);
});

test("a press sends no unit exactly when the runner drops the unit: clientMask 0 ⟺ !takesUnitTarget, for every bar spell", () => {
  // `{ send: null }` becomes the intent's -1, which planCast reads as the caster only for a spell without a unit (castable.ts
  // l.151–152, InitExplicitTargets S l.773–783). A spell where the two disagree would be cast at the wrong unit: fail, naming it.
  // The bars are KITS' human specs with a bar (Task 4 adds ACTION_BARS; until then, the two kits).
  for (const spec of ["deathknight:tank", "druid:healer"]) for (const id of KITS[spec]!) {
    assert.equal(clientMask(spellInfo(id)) === 0, !takesUnitTarget(spellInfo(id)), `${spec} ${id}`);
  }
});

test("the adapter throws on what the client's tests do not build: a range mod, a creature type, a minimum range", () => {
  // A made-up record with targetCreatureType 1, one with minRange 5; and the druid with a test aura of SPELLMOD_RANGE (OP.RANGE 5)
  // on Rejuvenation's family mask: rangeSpellOf (or the adapter's call with the caster) throws, naming the spell and the gap.
});

test("the cast records carry TargetCreatureType and the minimum ranges (characters.json), 0 for the human kits", () => {
  for (const spec of ["deathknight:tank", "druid:healer"]) for (const id of KITS[spec]!) {
    const c = spellInfo(id).cast;
    assert.deepEqual([c.targetCreatureType ?? 0, c.minRange ?? 0, c.minRangeFriendly ?? 0], [0, 0, 0], `${spec} ${id}`);
  }
});

test("the client's DBCs agree: no TargetCreatureType and no minimum range in the human kits", withClient, async () => {
  // Read Spell.dbc field 17 and SpellRange.dbc fields 1–2 for both kits through ClientArchives (as tests/training-hud-bar.test.ts reads
  // defaultbindings.wtf), and assert 0 for each.
});
```

Extend `tests/engine-client-input.test.ts` with one test per Task 1 finding, the address in each name (the names below are the
planner's reading):

```ts
const REJUVENATION = 48441, HEALING_TOUCH = 48378, BARKSKIN = 22812, INNERVATE = 29166;

test("a heal with the dummy targeted goes to the player: autoSelfCast's default 1 (0x9e1464) at 0x80cbd1, 0x7293d0 not assisting", () => {
  const { world, druid, dummy, systems } = druidLab(() => null, { enable: true });
  druid.target = dummy.id;
  assert.deepEqual(clientPress(world, druid, { spell: REJUVENATION }, 0), { sent: true, attack: false });
  assert.equal(casterState(druid)!.requests[0]!.intent.target, druid.id);
  run(world, 50, systems);
  assert.ok(druid.auras.some((a) => a.spell === REJUVENATION && a.source === druid.id));
});

test("a heal with no target goes to the player (0x80cbd1: no unit)", () => {});
test("a heal with a member targeted goes to the member (0x80bc80, mask 0x100, 0x7293d0)", () => {});
test("a press's own unit beats the selection (0x80c790: the unit argument; zero takes 0xbd07b0)", () => {});
test("a self spell is sent without a unit (mask 0: 0x80ac90(0)); the server takes the caster", () => {});
test("Innervate with the dummy targeted goes to the player; with a member targeted, to the member", () => {});
test("a member out of range: SPELL_FAILED_OUT_OF_RANGE locally, nothing sent, no self-cast (0x80bc80 → 0x803850, 0x808200 with 0x61)", () => {});
test("a dead member targeted: targeting mode, nothing sent (0x80bc80's dead test; 0x80d7f1)", () => {});
test("in targeting mode, SpellTargetUnit at a living member casts there and ends the mode (0x80dc00 → 0x80bc80)", () => {});
test("SpellStopTargeting ends the mode, nothing sent (0x809e30); Escape stops targeting in ToggleGameMenu's order (UIParent.lua l.…)", () => {});
test("an enemy spell with a friend targeted: SPELL_FAILED_BAD_TARGETS; with none: SPELL_FAILED_BAD_IMPLICIT_TARGETS (0x80d7a6–0x80d7ea)", () => {
  // The DK's Icy Touch (dkLab), Valdris targeting himself, then nothing targeted.
});
test("TargetUnit sets the selection (0x525a30 → 0x524bf0); a player who does not attack sends nothing", () => {});
```

Each empty body is written in full by the implementer in the pattern of the first, with the druid lab (`tests/druid-helpers.ts`), and
asserts the request's target (`casterState(…).requests`), what is sent, and `castFailed` events.

- [ ] **Step 2: Run them to see them fail**

Run `node --test tests/engine-client-targets.test.ts tests/engine-client-input.test.ts`. Expected: FAIL (no `clientTargets.ts`,
`clientPress` reads `intent.target` as given).

- [ ] **Step 3: The adapter**

```ts
// The engine's units and spell records as the client's target and range tests read them (spellRange.ts: Wow.exe 0x809610, 0x7ff480,
// 0x803850; the mask of the press's target choice 0x80c790, S3c2 Task 1). Engine side and pure.
import type { Unit, World } from "./types.ts";
import type { SpellInfo } from "./spells/data.ts";
import { targetMask, type RangeSpell, type RangeTarget, type RangeUnit } from "./spellRange.ts";
import { isAttackable } from "./units.ts";
import { isInPartyWith, isInRaidWith, isValidAssistTarget } from "./spells/friendly.ts";
import { isMoving } from "./spells/cast.ts";
import { applyModF, OP } from "./spells/mods.ts";

/**
 * The record as RangeSpell for `caster`: Attributes, AttributesEx2 and Ex6, Targets, the implicit targets, the SpellRange row. Throws,
 * naming the spell and the gap, for a TargetCreatureType, a minimum range (neither is fed to the client's tests here) or a range mod on
 * the caster that touches the spell (SPELLMOD_RANGE: the client's 0x7fd970(record, 5) is not built; the server's is, cast.ts l.61).
 */
export function rangeSpellOf(spell: SpellInfo, caster: Unit): RangeSpell

/** The needed-target mask of a press (0x80c790's switch on EffectImplicitTargetA[0], Task 1 (a)). */
export function clientMask(spell: SpellInfo): number

/**
 * A unit as RangeTarget, seen by `caster`: health (0 when dead), the dynamic flag UNIT_DYNFLAG_DEAD 0x20 as Task 1 Step 6 found it, no
 * unit flags (the engine's units have none the test reads: 0x10000, 0x100), creature type 0, friendly = UnitCanAssist (0x7293d0; the
 * engine's isValidAssistTarget, AzerothCore's rule for the same factions), attackable = isAttackable, in party and in raid.
 */
export function rangeTargetOf(world: World, caster: Unit, target: Unit): RangeTarget

export function rangeUnitOf(unit: Unit): RangeUnit
```

If `clientMask` differs from `targetMask` (Task 1 (a): one implicit target, not three), write `clientMask` from 0x80c790's switch and keep
`targetMask` for the target test, as the binary has both. The test of Step 1 that pairs `clientMask` with `takesUnitTarget` must pass for
every bar spell; a spell where they disagree is reported, not papered over.

`tools/character-data.ts` exports Spell.dbc field 17 as `targetCreatureType` and SpellRange.dbc fields 1–2 as `minRange`,
`minRangeFriendly` on each cast record (omitted when 0, as the other optional fields are); `CastData` in `data.ts` gains them as optional.
Run `node tools/character-data.ts`, then `node tools/golden.ts` (identical: no engine code reads them but the adapter).

- [ ] **Step 4: The choice in `clientInput.ts`**

```ts
/** CVar autoSelfCast (registered at 0x51dbee, default "1" at 0x9e1464, its object at 0xbd0920). Only its default is built. */
const AUTO_SELF_CAST = true;

/** The client's local refusals that are built, by their SpellCastResult names (src/generated/protocol.ts). */
export type ClientRefusal = "SPELL_FAILED_CASTER_DEAD" | "SPELL_FAILED_NOT_READY" | "SPELL_FAILED_OUT_OF_RANGE" | "SPELL_FAILED_TOO_CLOSE"
  | "SPELL_FAILED_BAD_TARGETS" | "SPELL_FAILED_BAD_IMPLICIT_TARGETS";
export type PressResult = { sent: true; attack: boolean } | { sent: false; refused: ClientRefusal } | { sent: false; dropped: "pending" }
  | { sent: false; targeting: true };

/**
 * The press's target (0x80c790, S3c2 Task 1): `{ send: id }` (CMSG_CAST_SPELL with TARGET_FLAG_UNIT), `{ send: null }` (no unit: a
 * mask of 0, 0x80ac90(0)), a local refusal, or targeting mode. `named`: CastSpellByID's or UseAction's unit; undefined takes the
 * selection (0xbd07b0). Pure: it reads, the caller acts.
 */
export function clientCastTarget(world: World, unit: Unit, spell: SpellInfo, named: number | undefined):
  { send: number | null } | { refused: ClientRefusal } | { targeting: true }
```

Its order is Task 1's (the planner's reading: the mask; the unit; 0x80bc80's try with its range refusal; the self-cast; the enemy
spell's refusal; targeting mode). The try is `pressTargetFits` if Task 1 (l) found 0x80bc80 different from 0x809610, else `canTarget`.
The press path is UseAction's (Task 1 (m)); any check UseAction adds before 0x80cce0 comes first.

`clientPress(world, unit, intent: { spell: number; target?: number }, at)`:
- `intent.target` is the press's unit; absent, the selection. The S2c2 callers pass it, so their behaviour stays.
- After the cooldown gate (0x80d6d1 comes before 0x80d727), `clientCastTarget`. A refusal returns it; targeting mode stores the spell in
  `CasterState.client.targeting` (0xd3f4e4) and returns `{ sent: false, targeting: true }`; a target sends `serverCastRequest` with it
  (`-1` for `{ send: null }`: the runner's no-unit intent, which planCast already treats as the caster for a spell without a unit).
- The attack swing stays S2c2's rule, at the sent target.

Add, each with its addresses:
- `clientTargetUnit(world, unit, target, at)`: Lua TargetUnit (0x525a30 → 0x524bf0). It is `clientTarget` (S2c2), with the friendly
  target's rule from Task 1 Step 4. If that rule was left unproven, it throws for a friendly target while attacking, naming the gap.
- `clientSpellTargetUnit(world, unit, target, at)`: SpellTargetUnit (0x80dc00): the waiting spell at `target` through the same try,
  then the mode ends.
- `clientStopTargeting(unit)`: SpellStopTargeting (0x809e30); returns whether a spell was waiting.
- `clientEscape`: SpellStopTargeting in its place in ToggleGameMenu (Task 1 Step 3).

`CasterState.client` (state.ts): `{ targeting: number | null }`, initialised in `enableCaster`. The comment says it is the client's state
(Wow.exe 0xd3f4e4), held with the caster's state so that a run stays seed plus inputs [Fable]; the frames (`recording.ts`) do not
serialise CasterState, so golden does not see it.

- [ ] **Step 5: Run the tests**

Run Step 2's command, then `node --test tests/engine-human-dk.test.ts` (S2c2's presses pass the target explicitly and must still pass; a
test that changes because the client now refuses locally, such as an out-of-range press that the server refused before, is changed to the
binary's rule and reported), `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

- [ ] **Step 6: Stage**

`git add src/engine/clientTargets.ts src/engine/clientInput.ts src/engine/spells/state.ts src/engine/spells/data.ts tools/character-data.ts tests/engine-client-targets.test.ts tests/engine-client-input.test.ts`
(and `tests/engine-human-dk.test.ts` if Step 5 changed it).

---

### Task 3: The human's druid on the runner

`HUMAN_SPECS` keeps the druid off the runner "until S3c2", and `controlled: "healers"` takes the slot's first member, Stalorent (the
priest, who has no kit). The human's character is chosen by slot and class [Fable, decision 2].

**Files:**
- Modify: `src/engine/character/specs.ts` (`HUMAN_SPECS`), `src/engine/scenario.ts` (`controlledClass`)
- Test: `tests/engine-human-druid.test.ts` (create), `tests/engine-druid-data.test.ts` (its HUMAN_SPECS assertion)

- [ ] **Step 1: Write the failing test**

```ts
// S3c2 Task 3: the human's Restoration Druid (scenario controlled "healers", class druid) casts through the runner on its presses; he is
// never decided for. His presses go through the client's target choice (clientInput.ts, S3c2 Task 2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const REJUVENATION = 48441;

function asHealer() {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  return { world, systems, me };
}

test("controlled healers + druid is Khaonan: a runner caster without a rotation; nothing casts for him; Stalorent stays on the model", () => {
  const { world, systems, me } = asHealer();
  assert.equal(me.name, "Khaonan");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 20000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id).length, 0, "no spell of his without a press");
  const stalorent = inWorld(world).find((u) => u.name === "Stalorent")!;
  assert.equal(casterState(stalorent), undefined);
});

test("a raid frame's target and a press: Rejuvenation lands on Valdris, his HoT ticks from Khaonan", () => {
  const { world, systems, me } = asHealer();
  run(world, 10000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  run(world, 3100, systems);
  assert.ok(valdris.auras.some((a) => a.spell === REJUVENATION && a.source === me.id));
  assert.ok(eventsOf(world.events, "heal").some((e) => e.unit === me.id && e.target === valdris.id));
});

test("with the boss targeted the heal goes to himself (autoSelfCast)", () => {});
test("controlled healers without a class still takes the slot's first member (S2c2's rule); a class the slot lacks is an error", () => {});
```

Read the `heal` event's field names in `src/engine/stream.ts` and use them.

- [ ] **Step 2: Run it to see it fail**

Run `node --test tests/engine-human-druid.test.ts`. Expected: FAIL (`controlledClass` unknown; no runner state on the human druid).

- [ ] **Step 3: Build it**
  - `specs.ts`: `HUMAN_SPECS` = `deathknight:tank`, `mage:ranged`, `druid:healer`; its comment says S3c2 brought the druid's HUD.
  - `tests/engine-druid-data.test.ts`: its first test's name and its HUMAN_SPECS assertion now include `druid:healer`.
  - `scenario.ts`: `ScenarioOptions.controlledClass?: string`, "the human's class within the slot (a slot shared by classes: healers)".
    The human is the first member of `run.members[controlled]` with that class; without the option the first member, as before. A class
    the slot does not hold throws, naming slot and class.

- [ ] **Step 4: Run the tests**

Run `node --test tests/engine-human-druid.test.ts tests/engine-druid-data.test.ts tests/engine-human-dk.test.ts`, `npm test`,
`npx tsc --noEmit -p .`, `node tools/golden.ts` (identical: no controlled unit in the golden runs).

- [ ] **Step 5: Stage**

`git add src/engine/character/specs.ts src/engine/scenario.ts tests/engine-human-druid.test.ts tests/engine-druid-data.test.ts`

---

### Task 4: The bar per spec, its buttons, the error texts

`ACTION_BAR` is the DK's, and the HUD, `inputs.ts` and `hudSpells` read it for any human. The bar becomes the human's spec's.

**The druid's layout** (ours, after the rotation's priority, [Owner]): the kit's twelve spells in the order of their first entry in
`server/rotations/resto-druid.json` (read 30 Nov 2026), all on the keyed row `1`–`0`, `-`, `=`; no second row:

| Key | Spell | First entry |
| --- | --- | --- |
| 1 | Healing Touch 48378 | `healing-touch-swiftness` |
| 2 | Remove Curse 2782 | `remove-curse` |
| 3 | Swiftmend 18562 | `swiftmend` |
| 4 | Nature's Swiftness 17116 | `natures-swiftness` |
| 5 | Innervate 29166 | `innervate` |
| 6 | Barkskin 22812 | `barkskin` |
| 7 | Rejuvenation 48441 | `rejuvenation-main-tank` |
| 8 | Wild Growth 53251 | `wild-growth-raid` |
| 9 | Regrowth 48443 | `regrowth-raid` |
| 0 | Lifebloom 48451 | `lifebloom-clearcasting` |
| - | Nourish 50464 | `nourish-raid` |
| = | Tranquility 48447 | `tranquility` (an `off` entry) |

The table is recorded in `actionBar.ts`'s comment. The layout is fixed data: a later change of the rotation does not move the keys.

**Files:**
- Modify: `src/training/actionBar.ts`, `tests/training-hud-bar.test.ts`, `tests/pages-server-only-spells.test.ts`
- Test: `tests/training-hud-bar.test.ts` (extend)

- [ ] **Step 1: Write the failing tests**

```ts
test("the druid's bar is his kit, every spell once, in the rotation's order of first entries (resto-druid.json, 30 Nov 2026)", () => {
  const bar = barOf("druid:healer");
  assert.deepEqual([...bar.spells].sort((a, b) => a - b), [...KITS["druid:healer"]!].sort((a, b) => a - b));
  assert.deepEqual(bar.spells, [48378, 2782, 18562, 17116, 29166, 22812, 48441, 53251, 48443, 48451, 50464, 48447]);
  assert.equal(bar.spells.length, BAR_KEYS.length, "all on keys");
});

test("the DK's bar is unchanged (S2c2); a spec without a bar is an error naming it", () => {
  assert.deepEqual(barOf("deathknight:tank").spells, [56815, 49909, 49921, 50842, 49924, 55262, 48982, 49941, 49938, 45529, 56222, 47528, 47568, 55233, 48792, 49930, 49895]);
  assert.throws(() => barOf("mage:ranged"), /mage:ranged.*no action bar/);
});

test("a server refusal's text: Swiftmend's \"aura\" is its target's aura state, Rune Strike's the caster's (CheckTarget SI l.1850–1851, S l.6003–6006)", () => {
  assert.equal(serverError("aura", 18562), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("aura", 56815), "SPELL_FAILED_CASTER_AURASTATE");
  assert.equal(serverError("power", 48441), "ERR_OUT_OF_MANA");
});

test("serverError throws for a spell with both CasterAuraSpell and a TargetAuraState: \"aura\" cannot be told apart [Fable]", () => {
  // A made-up record with casterAuraSpell and auraStates[1] set.
});

test("every bar spell sends no unit exactly when the runner drops it (clientMask 0 ⟺ !takesUnitTarget), over ACTION_BARS", () => {
  for (const [spec, bar] of Object.entries(ACTION_BARS)) for (const id of bar.spells)
    assert.equal(clientMask(spellInfo(id)) === 0, !takesUnitTarget(spellInfo(id)), `${spec} ${id}`);
});

test("every key the druid's HUD can show is in GlobalStrings.lua in both locales", withClient, async () => {
  // SERVER_ERROR's values, serverError's TARGET_AURASTATE, and the client refusals OUT_OF_RANGE, TOO_CLOSE, BAD_TARGETS,
  // BAD_IMPLICIT_TARGETS: errorText on each locale's parsed GlobalStrings (parseGlobalStrings) returns a text.
});

test("a heal's button with the dummy selected is read at the player (Task 1 Step 5): not far, Swiftmend dim without his own Rejuvenation", () => {
  // buttonStates(world, me, bar, at) on the druid lab: the views by the target each press would take.
});
```

In `pages-server-only-spells.test.ts`, `hudSpells(module)` becomes `hudSpells(module, spec)` for each spec with a bar.

- [ ] **Step 2: Run them to see them fail**

Run `node --test tests/training-hud-bar.test.ts tests/pages-server-only-spells.test.ts`. Expected: FAIL.

- [ ] **Step 3: Build it**

```ts
/** A human spec's bar: its spells (the first BAR_KEYS.length on the keys, the rest clicked) and the auras its frames show. */
export interface ActionBar { spells: readonly number[]; auras: readonly number[] }

/**
 * The bars by KITS key. The DK's is S2c2's (unchanged). The druid's (S3c2): the kit in the order of the first entries of
 * server/rotations/resto-druid.json (read 30 Nov 2026; the table in docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md Task 4), all
 * on keys; its auras: Tree of Life 33891, Clearcasting 16870, Living Seed 48504, Nature's Grace 16886 (each checked in Step 4).
 */
export const ACTION_BARS: Readonly<Record<string, ActionBar>> = {
  "deathknight:tank": { spells: [/* S2c2's ACTION_BAR */], auras: [55078, 55095, 64859] },
  "druid:healer": { spells: [48378, 2782, 18562, 17116, 29166, 22812, 48441, 53251, 48443, 48451, 50464, 48447], auras: [33891, 16870, 48504, 16886] },
};

/** A spec's bar; a spec without one is an error naming it (the human plays it without a HUD: not built). */
export function barOf(spec: string): ActionBar

/** The spells the page loads from Spell.dbc: the bar's, its auras, the boss's (spellsNamed). */
export function hudSpells(module: BossModule, spec: string | null): number[]

/**
 * The GlobalStrings key for a server refusal of `spell`. "aura" is CheckCast's caster aura state (S l.6003–6006) or CheckTarget's target
 * aura state (SI l.1850–1851): the record says which (castable.ts returns "aura" at the target test only for a spell with
 * TargetAuraState, auraStates[1]). A spell with both CasterAuraSpell and a TargetAuraState throws: the two cannot be told apart [Fable].
 * Mapped here, not split in castable.ts, because golden hashes the decision events with their reasons.
 */
export function serverError(reason: CastRefusal, spell: number): string

/** The buttons' states with each spell's view at the target its press would take (clientCastTarget; Task 1 Step 5). */
export function buttonStates(world: World, me: Unit, bar: ActionBar, at: number): ButtonState[]
```

- `ACTION_BAR` is removed; its uses take `barOf(spec)`. `SERVER_ERROR` stays as the per-reason table, and `serverError` reads it except
  for the target aura state.
- `buttonStates` groups the bar's spells by the target `clientCastTarget` would choose (a self-cast heal at the player, a self spell
  at the player, an enemy spell at the selection), builds one `casterView` per group, and maps each with `buttonState`. A spell whose
  press would enter targeting mode or refuse locally is drawn as the client draws it per Task 1 Step 5 (expected: usable, not far).
- `clientError` maps the new client refusals to their own keys (the SpellCastResult name is the GlobalStrings key, as for NOT_READY).

- [ ] **Step 4: The auras' ids**

For each of 33891, 16870, 48504, 16886: confirm the id is the aura the client shows (the buff the druid holds: `characters.json` and
the runner's procs, `src/engine/spells/scripts/druid.ts`) and that the locale's Spell.dbc has a row (the gateway's `/v1/<locale>/spells`
answers it; `pages-server-only-spells.test.ts` fails on a server-only spell). An id that is wrong is replaced and reported.

- [ ] **Step 5: Run the tests**

Run Step 2's command, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

- [ ] **Step 6: Stage**

`git add src/training/actionBar.ts tests/training-hud-bar.test.ts tests/pages-server-only-spells.test.ts`

---

### Task 5: Inputs and the page: raid-frame targeting, the bar per spec

**Files:**
- Modify: `src/training/inputs.ts`, `src/training/main.ts`, `tests/engine-human-dk.test.ts` (its `ACTION_BAR` use)
- Test: `tests/engine-human-druid.test.ts` (extend)

- [ ] **Step 1: Write the failing tests**

```ts
test("the page's inputs: a frame click targets the member; the bar's key casts at him; Nourish in the GCD is NOT_READY", () => {
  const { world, systems, me } = asHealer();
  run(world, 10000, systems);
  const bar = barOf("druid:healer");
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "target", unit: valdris.id }, { kind: "action", n: bar.spells.indexOf(48441) + 1 }], []), []);
  assert.equal(me.target, valdris.id);
  run(world, 50, systems);
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(50464) + 1 }], []), ["SPELL_FAILED_NOT_READY"]);
});

test("in targeting mode a frame click casts at the member instead of targeting him (SecureTemplates.lua l.…: SpellTargetUnit)", () => {});
test("Escape in targeting mode stops targeting first (UIParent.lua ToggleGameMenu l.…)", () => {});
```

Targeting mode is built [Owner, 30 Nov 2026]: it appears exactly where Task 1 found the client entering it.

- [ ] **Step 2: Run them to see them fail**

Run `node --test tests/engine-human-druid.test.ts`. Expected: FAIL (`applyInputs` takes no bar; no `target` input).

- [ ] **Step 3: Build it**
  - `inputs.ts`:
    - `Input` gains `{ kind: "target"; unit: number }`, a raid frame's click: with a spell waiting for a target,
      `clientSpellTargetUnit`, else `clientTargetUnit` (SecureTemplates.lua's unit button, Task 1 Step 3);
    - `applyInputs(world, me, bar, inputs, charms)`: the press is `clientPress(world, me, { spell: bar.spells[n − 1] }, world.time)`,
      with no unit, so the client takes the selection (UseAction without a unit: FrameXML's ActionButton passes none);
    - a refusal's key goes to the error line as before; `{ targeting: true }` returns no error.
  - `main.ts`:
    - `slot` and `cls` from the address (`&slot=healers&cls=druid`); `buildScenario`'s `controlledClass` from `cls`;
    - the bar: `barOf(`${me.cls}:${me.role}`)` for a human with a runner state, none for a watcher; `hudSpells(module, spec)`;
    - the HUD gets the bar (Task 6) and its `onMember(id)` pushes `{ kind: "target", unit: id }`.
  - `tests/engine-human-dk.test.ts`: `ACTION_BAR` becomes `barOf("deathknight:tank").spells`, and `applyInputs` takes the bar.

- [ ] **Step 4: Run the tests**

Run `node --test tests/engine-human-druid.test.ts tests/engine-human-dk.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts`.

- [ ] **Step 5: Stage**

`git add src/training/inputs.ts src/training/main.ts tests/engine-human-druid.test.ts tests/engine-human-dk.test.ts`

---

### Task 6: The HUD: raid frames, HoTs, mana, the friendly target

**Our look** (decision 7: our own HUD): each raid member's row is clickable; the selected member has a light outline; the human's own
HoTs on a member show as small icons at the row's right end, each with its whole seconds left (`Math.ceil`), Lifebloom with its stacks.
The 3.3.5a default raid frames show no HoTs; this is our ElvUI-like choice and is recorded in BROWSER-TEXT.md (numbers only).

**Files:**
- Create: `src/training/raidFrames.ts`
- Modify: `src/training/Hud.ts`
- Test: `tests/training-raid-frames.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
// S3c2 Task 6: the caster's own HoTs on a raid member, as the raid frames show them (src/training/raidFrames.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { ownHots } from "../src/training/raidFrames.ts";
import { castOnce, druidLab, threeLifeblooms } from "./druid-helpers.ts";

test("Rejuvenation from the druid shows on Valdris with its ms left; another caster's does not", () => {
  const { world, druid, tank, systems } = druidLab(castOnce(48441, () => tank), { enable: true });
  run(world, 3050, systems);
  const hots = ownHots(tank, druid.id, world.time, [48441]);
  assert.equal(hots.length, 1);
  assert.equal(hots[0]!.spell, 48441);
  assert.ok(hots[0]!.left > 11000 && hots[0]!.left <= 15000);
  assert.deepEqual(ownHots(tank, tank.id, world.time, [48441]), []);
});

test("Lifebloom shows its stacks; the order is the bar's", () => {
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 6000, systems);
  assert.equal(ownHots(tank, druid.id, world.time, [48441, 48451])[0]!.stacks, 3);
});

test("only periodic heals count (an APPLY_AURA effect with SPELL_AURA_PERIODIC_HEAL 8): Tree of Life's area aura does not", () => {});
```

- [ ] **Step 2: Run it to see it fail**

Run `node --test tests/training-raid-frames.test.ts`. Expected: FAIL (no module).

- [ ] **Step 3: `raidFrames.ts`**

```ts
// The raid frames' data (S3c2 Task 6): the human's own HoTs on each member. Pure: the HUD draws it.
import type { Unit } from "../engine/types.ts";
import { spellInfo } from "../engine/spells/data.ts";

export interface HotView { spell: number; left: number; stacks: number }

/** SPELL_AURA_PERIODIC_HEAL (SpellAuraDefines.h; auras.ts PERIODIC_HEAL). */
const PERIODIC_HEAL = 8;

/** `caster`'s auras on `member` whose spell has an APPLY_AURA effect of PERIODIC_HEAL, still running at `at`, in `order`'s order. */
export function ownHots(member: Unit, caster: number, at: number, order: readonly number[]): HotView[]
```

- [ ] **Step 4: Draw it (`Hud.ts`)**
  - The constructor takes the bar (`ActionBar | null`) instead of reading `ACTION_BAR`; the bar's rows are built from it.
  - **The raid** (`raid interactive`): each row has `data-unit`; `mousedown` calls `onMember(id)` (prevent default, stop propagation, as
    the bar's buttons do); the row of `me.target` has the class `selected` (a light outline); a `.hots` box holds `ownHots(m, me.id, …,
    bar.spells)` as icons (`#setIcon`) with seconds and stacks.
  - **The player's mana:** a `.mana` bar in the player frame for a mana user (`view.maxMana > 0`), `{now} / {max}` as numbers, in the
    client's PowerBarColor MANA (the CSS's `.mana`). Runic power and runes stay hidden for him.
  - **The target frame:** for a friendly target (`isValidAssistTarget`), its health bar is `.hp` (green) instead of `.enemy`; its mana bar
    shows for a mana user.
  - **Targeting mode, the targeting hand** [Owner]: while `casterState(me).client.targeting` is set, the page shows the client's
    targeting cursor over the 3D view and the raid rows, and the waiting spell's button is lit. The cursor is the client's own image if
    Task 1 Step 3 names it (0x616800(0x1c): find the cursor table entry 0x1c and its file under `Interface\Cursor\`, read through the
    gateway as a BLP and set as a CSS cursor); else a CSS `crosshair`, named in the open points.
  - **The bar's states:** `buttonStates(world, me, bar, world.time)` (Task 4) instead of one view at `me.target`.
  - **The error line:** a `castFailed` of `me` shows `serverError(event.reason, event.spell)`.

- [ ] **Step 5: Run the tests**

Run `node --test tests/training-raid-frames.test.ts`, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

- [ ] **Step 6: Stage**

`git add src/training/raidFrames.ts src/training/Hud.ts tests/training-raid-frames.test.ts`

---

### Task 7: The start page and the words

**Files:**
- Modify: `src/training/StartPage.ts`, `src/training/main.ts` (the preset), `docs/BROWSER-TEXT.md`

- [ ] **Step 1: Build it**
  - `StartCharacter` gains `cls: string` (the engine's class key); `StartChoice` gains `cls`. The presets: `mt` deathknight playable,
    `bait2` mage not (still "soon"), `healers` druid **playable**.
  - `main.ts startPage`: the next address carries `slot` and `cls` (`&slot=healers&cls=druid`); `boot` passes `cls` to `buildScenario`.
  - No new labels of our own are needed: the healer's line is GlobalStrings HEALER with TalentTab's "Restoration" and ChrClasses'
    "Druid". If the implementer adds one, it is in `OWN` in both locales.

- [ ] **Step 2: BROWSER-TEXT.md**

Add to the training page's table, row `src/training/Hud.ts`, `src/training/actionBar.ts`, `src/training/raidFrames.ts` (S3c2):
- none of our own words: the raid frames' HoTs are icons with seconds and stacks, the mana numbers `{now} / {max}`;
- the druid's bar names and icons from Spell.dbc; the keys the client's (`WTF\defaultbindings.wtf` l.39–50);
- the error line's new keys and their texts in enGB and deDE, read from GlobalStrings.lua through `ClientArchives` on the day:
  SPELL_FAILED_OUT_OF_RANGE, SPELL_FAILED_TOO_CLOSE, SPELL_FAILED_BAD_TARGETS, SPELL_FAILED_BAD_IMPLICIT_TARGETS,
  SPELL_FAILED_TARGET_AURASTATE, ERR_OUT_OF_MANA, SPELL_FAILED_NOTHING_TO_DISPEL.

In the start page's row, note that the healer is playable since S3c2 and that `soon` / `bald` remains for the mage.

- [ ] **Step 3: Check and stage**

Run `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.
`git add src/training/StartPage.ts src/training/main.ts docs/BROWSER-TEXT.md`

---

### Task 8: Open points, golden, the night report

- [ ] **Step 1: Open points**

Add to `runner.ts` above `checkKit`, "Open points S3c2 adds":
- only autoSelfCast's default is built (no options page), as stopAutoAttackOnTargetChange;
- mouseover casting is not built [Owner: later];
- whatever Task 1 left unproven, with its address (expected: SPELLMOD_RANGE in the client's range test; the reaction table 0x7251c0;
  pets, game objects and corpses as targets);
- the client's range test is inclusive at the maximum (0x803850) and the server's strict (CheckRange, cast.ts inRange): a press at the
  exact edge is sent and the server refuses it ("range");
- SPELLMOD_RANGE in the client's range test (0x7fd970(record, 5)) is not built: the adapter throws when a range mod touches a pressed
  spell, as it does for a TargetCreatureType or a minimum range;
- `spellRange.ts` moved from `src/world/` (Task 0), with the corrections Task 1 made;
- the mage is in HUMAN_SPECS without a bar: choosing him throws (barOf), and the start page keeps him "soon".

- [ ] **Step 2: Golden and the full checks**

Run `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (`all 36 runs identical`), `node tools/parity-mutants.ts` (unchanged).

- [ ] **Step 3: The night report**

Append "Resto Druid S3c2: the human's druid (30 Nov 2026)" to `docs/NIGHT-REPORT.md`:
- Task 1's findings with their addresses (the CVar, 0x80c790, 0x80bc80, 0x7293d0, targeting mode, TargetUnit, the bar's state);
- the layout of the druid's bar (Task 4's table) and why;
- the raid frames, the HoTs, the mana;
- the start page;
- golden identical, and why;
- Fable's and the owner's answers;
- what was not verified (the browser is Task 9's; `tools/check-text.ts` drives the reference client, not the training page).

`git add src/engine/spells/runner.ts docs/NIGHT-REPORT.md`

---

### Task 9: Browser checks (for the controller)

Use the preview servers `web` and `gateway` from `.claude/launch.json`; do not restart them. Read text with `get_page_text` and
`read_page`, errors with `read_console_messages`; take a screenshot only where the look matters. Put the pane in front while the world
runs (a background pane is throttled, S2c2's note).

- [ ] **Step 1: The lab**

Open `http://localhost:5174/tactics.html?locale=deDE&boss=dummy`:
- the preview plays with Valdris and the mage as before (the bar change touched no lab code); the mage's numbers as S2c2 saw them;
- console: no new errors.

Then `tactics.html?locale=deDE&boss=marrowgar`: Khaonan's heals in the meter by spell, his Rotation tab with its targets. Repeat both in
`enGB` for the words.

- [ ] **Step 2: The start page**

Open `http://localhost:5174/training.html?locale=deDE&boss=marrowgar`: the healer button reads "Wiederherstellung – Druide" with "Heiler",
no "bald", and is selectable; Start goes to `&slot=healers&cls=druid`. The mage still shows "bald". Repeat in `enGB` ("Restoration –
Druid", "Healer", "soon" for the mage).

- [ ] **Step 3: The training page as the healer** (deDE, Marrowgar 10N, pull)
- the player frame is Khaonan's, with a mana bar and numbers; no runes, no runic power;
- the bar shows the twelve spells with their DBC names in Task 4's order, keys `1`–`=`;
- a click on Valdris's raid row targets him (the target frame green, the row outlined); key 7 casts Rejuvenation: its icon appears on his
  row with seconds counting down; key 0 three times stacks Lifebloom to 3 (the stack count shows);
- Tab to Marrowgar, then key 7: the Rejuvenation lands on Khaonan (autoSelfCast), on his own row;
- Escape clears the target, then key 9 (Regrowth): on himself;
- Swiftmend (key 3) at a member without Rejuvenation or Regrowth: the error line shows the client's SPELL_FAILED_TARGET_AURASTATE text in
  deDE (read it with `get_page_text`);
- a member far away: the client's "Außer Reichweite" text, nothing cast;
- a press in the GCD: "Noch nicht erholt";
- a dead member targeted, then a heal: the targeting hand appears; a click on a living member's row casts there; Escape ends it;
- mana falls with the casts; Innervate (key 5) raises it over its ticks.

One screenshot of the HUD with HoTs on the raid frames. Repeat the texts in `enGB`. Read the console: no new errors.

- [ ] **Step 4: Report**

Append what was seen, and what could not be checked, to the S3c2 entry of `docs/NIGHT-REPORT.md`. `git add docs/NIGHT-REPORT.md`

---

## What stays open after S3c2

- Mouseover casting [Owner: later, like DBM].
- An options page for autoSelfCast (and stopAutoAttackOnTargetChange): only the defaults are built.
- The Alt self-cast modifier (FrameXML's SELFCAST): later, with mouseover [Owner, decision 2]. F1–F5 (TARGETSELF,
  TARGETPARTYMEMBER1–4 in defaultbindings.wtf) are not asked for.
- The druid in the lab: not offered [Owner, decision 3]; the dummy never attacks, so nobody there needs healing.
- Rebirth and Abolish Poison (S3's "not in S3").
- The mage as the human (no bar; "soon").
- Network latency (one clock, S2c2's open point).

## Self-review notes

- Spec coverage: targeting by raid-frame click (Tasks 2, 5, 6); self-cast from Wow.exe (Tasks 1–2); the bar's keys from
  defaultbindings.wtf and our layout recorded (Task 4); HoTs on the frames with time left and mana in the player frame (Task 6); error texts
  from GlobalStrings and presses through the gate and the queue (Tasks 2, 4, 5); words recorded (Task 7); the start page (Task 7); the
  browser in deDE and enGB (Task 9); golden identical (header, every task).
- The empty test bodies in Tasks 2–6 are named by finding and written by the implementer against Task 1's answers, which this plan
  cannot know; the first test of each group shows the pattern in full.

## Decisions (30 Nov 2026)

### The owner's

1. **Targeting mode: build it.** The default follows the client (autoSelfCast on); the targeting hand appears where Wow.exe shows it
   (Tasks 1–2, 5, 6, 9).
2. **Alt self-cast: later,** together with mouseover.
3. **The druid in the lab: no.**

### Fable's

1. **The engine imports nothing from `src/world/`.** `SpellRange.ts` has no imports: it moves with `git mv` to `src/engine/spellRange.ts`,
   and the reference client's importers and `tests/spell-range.test.ts` are repointed (Task 0). "Do not change `src/world/`" is relaxed for
   exactly this, so that Task 1 can correct deviations in the moved file.
2. **The human is picked by slot plus class** (`controlledClass`; `scenario.ts` l.110 takes `[0]` today) (Task 3).
3. **Swiftmend's text is mapped in the HUD** (`serverError`), as golden hashes the decision events with their reasons; `serverError`
   throws for a spell with both `casterAuraSpell` and a target aura state (Task 4).
4. **The targeting state lives in `CasterState`** (`client.targeting`); the frames (`recording.ts`) do not serialise CasterState, so golden
   holds (Task 2).
5. **The range edge stays open** (client inclusive, server strict). SPELLMOD_RANGE (0x7fd970) is not built in `spellRange.ts` while the
   server applies it (cast.ts l.61): the adapter throws when a range mod touches the spell (Task 2).

### Gaps closed in this revision

- `{ send: null }` → `-1` holds only if `clientMask == 0` matches `!takesUnitTarget` (castable.ts l.151–152): a test over every bar spell
  (Tasks 2 and 4).
- Raid and party bits (4 or 8) in 0x80bc80: settled from the binary in Task 1 (k).
- A key press is UseAction (0x5ac000), not CastSpellByID: Task 1 (m) traces it down to 0x80cce0 with unit 0.
- 0x80bc80 against 0x809610: Task 1 (l) compares them; if they differ, Task 2 builds `pressTargetFits` instead of using `canTarget`.
- TargetCreatureType and the minimum ranges: exported by `tools/character-data.ts` and refused by the adapter itself, so the guard runs
  without a client (Task 2).

## Questions for Fable

None open. New ones from Task 1's findings go to Fable with a recommendation.

## Questions for the owner

None open.
