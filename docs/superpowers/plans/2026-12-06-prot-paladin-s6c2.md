# Protection Paladin S6c2 (the human's paladin: the off tank's bar, frames and targeting) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The human plays Durgur, the Protection Paladin, as the off tank in the training page, through the same spell runner as the bot:
- the start page offers the off tank (`&slot=ot&cls=paladin`, S3c2's `controlledClass`); it is not offered today;
- the bar holds the kit on the client's keys (WTF\defaultbindings.wtf), in a layout we set after the rotation's priority, with Avenger's
  Shield, Holy Wrath and Exorcism on it;
- the player frame shows his mana as numbers (no runes), Holy Shield's charges, Redoubt, Sacred Shield and the seal; the target frame
  Holy Vengeance's stacks and the judgement debuffs;
- Righteous Defense and Sacred Shield go through S3c2's friendly targeting and autoSelfCast; Hand of Reckoning at the selection;
- every press rule the paladin's kit reaches is in `clientInput.ts`, traced from Wow.exe with the addresses;
- the error texts are GlobalStrings': Forbearance's target aura state and Righteous Defense's BAD_TARGETS;
- the lab, the start page and the training page as the off tank are checked in the browser, deDE then enGB.

**Architecture:**
- **`src/engine/clientTargets.ts`** gains `impliedTarget`, the client's SPELL_ATTR5_IMPLIED_TARGETING (0x7ffc40), which Righteous Defense
  carries (AttributesEx5 0x800). `clientMask` stops throwing on it. `clientInput.ts` uses it at the three places Wow.exe calls 0x7ffc40
  on a press: the range test (0x809610 at 0x80973f), the target choice (0x80c790 at 0x80c8f0) and the try (0x80bc80 at 0x80bd73).
- **The human's paladin on the runner** (`specs.ts`): `HUMAN_SPECS` gains `paladin:tank`; `scenario.ts` already picks the human by slot and
  class (S3c2).
- **The bar per spec** (`actionBar.ts`): `ACTION_BARS["paladin:tank"]`; `serverError` learns a script's own CheckCast result (Forbearance's
  SPELL_FAILED_TARGET_AURASTATE) through a new `checkCastResults` on the spell script.
- **The frames** (`Hud.ts` with a pure `src/training/unitFrames.ts`): an aura's count, its stacks or its charges as the server sends it,
  shown above 1 as FrameXML does.
- **The start page** (`main.ts`, `StartPage.ts`): the off tank playable.

**Golden stays identical after every task.** No golden run has a controlled unit (`tools/golden.ts` builds every run without
`controlled`); the client's code runs only on presses; the HUD's mapping of refusals to texts is the page's; the new script field is read
only by the HUD. Every task's check runs `node tools/golden.ts` and expects `all 36 runs identical`. A change means stop and report.

**Tech Stack:** TypeScript (Node 24, `node --test`); Ghidra 11.0.1 and `tools/re/` (AGENTS.md "Reverse-engineering tools"); the client's
archives through `src/gateway/ClientArchives.ts`; the training page (`training.html`) and the tactics editor's lab (`tactics.html`), driven
headless through the scratchpad's `shoot.mjs` (CDP), because the Browser pane runs hidden and does not step the world.

**Spec:** `docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md`, section "S6c2: the human's Protection Paladin" and build step 4.
It follows S6c1 (`2026-12-06-prot-paladin-s6c1.md`: Durgur on the runner with `server/rotations/prot-paladin.json`) and the earlier human
stages S2c2 (`2026-11-24-blood-dk-s2c2.md`) and S3c2 (`2026-11-30-resto-druid-s3c2.md`).

---

## Rules for every task

- **Client behaviour comes from Wow.exe 12340 by reverse engineering.** Cite the addresses in the comment. No test sessions in the native
  client (the owner, 19 Nov 2026). FrameXML's Lua is read as data through the gateway (`ClientArchives`), with file and line.
- **Server behaviour comes from AzerothCore.** Paths under `.pb-build/src/server/`: PAL = scripts/Spells/spell_paladin.cpp, SA =
  game/Spells/Auras/SpellAuras.cpp, S = game/Spells/Spell.cpp, SI = game/Spells/SpellInfo.cpp. Where this plan and the code or the binary
  differ, the code or the binary wins: change the test to it and report it with the line or address.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit or push.** The controller commits the checked stage. Never touch `.env`, `server/runtime/`, a playbook or a rotation file.
- **Tests:** `node --test <file>`, `npm test`, `npx tsc --noEmit -p .`, and `node tools/golden.ts` (`all 36 runs identical`).
- **Words:** our own labels in enGB and deDE, each recorded in `docs/BROWSER-TEXT.md`; game text from the DBCs and GlobalStrings.lua. A
  missing GlobalStrings key is an error, never the other language.
- **Questions** go to Fable through the controller (NEEDS_CONTEXT, with a recommendation), never to the owner.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/clientInput.ts` (modify) | Task 1's findings in the head's table; `clientRangeRefusal`, `clientCastTarget`, `clientSpellTargetUnit` with the implied target |
| `src/engine/clientTargets.ts` (modify) | `impliedTarget` (0x7ffc40); `clientMask` no longer throws on IMPLIED_TARGETING |
| `src/engine/character/specs.ts` (modify) | `HUMAN_SPECS` gains `paladin:tank` |
| `src/engine/spells/hooks.ts`, `src/engine/spells/scripts/paladin.ts` (modify) | `checkCastResults`: the SpellCastResult a script's CheckCast returns for each refusal it answers |
| `src/training/actionBar.ts` (modify) | `ACTION_BARS["paladin:tank"]`; `serverError` reads `checkCastResults` |
| `src/training/unitFrames.ts` (create) | `auraCount`: an aura's stacks or charges as SMSG_AURA_UPDATE sends them (pure) |
| `src/training/Hud.ts` (modify) | the count on the frames' auras |
| `src/training/main.ts`, `src/training/StartPage.ts` (modify) | the off tank playable |
| `docs/BROWSER-TEXT.md` (modify) | the paladin's bar, the counts, the error keys |
| `src/engine/spells/runner.ts`, `docs/NIGHT-REPORT.md` (modify, last tasks) | the open points and the report |
| tests | `engine-client-input`, `engine-client-targets` (extend), `engine-human-paladin` (create), `training-hud-bar` (extend), `training-unit-frames` (create), `engine-druid-data` (its HUMAN_SPECS assertion) |

---

### Task 1: Wow.exe: the paladin's presses

The spec expects no new press rule. The planner's reading (6 Dec 2026) found one: **Righteous Defense 31789 has AttributesEx5 0x800,
SPELL_ATTR5_IMPLIED_TARGETING** (SharedDefines.h: "Implied targeting (client only)"), and `clientMask` throws on it today
("0x80c790 → 0x7ffc40, not built"). Every other kit spell's press path is S2c2's and S3c2's.

**The planner's reading, the starting point; confirm each item:**
- **0x7ffc40, the implied target** (ECX = the unit, EBX = the needed-target mask, EAX = the record, the stack argument = the caster):
  - a mask with 0x10c (ally, party, raid): when the caster can attack the unit (UnitCanAttack 0x729740 at 0x7ffc5a), the unit's
    UNIT_FIELD_TARGET (descriptor +0xd0 → +0x30, the unit fields' index 0x12) is looked up (0x4d4db0 at 0x7ffc81) and returned if the caster
    assists it (0x7293d0 at 0x7ffcae, with AttributesEx6 >> 3 & 1) and it passes the mask: 8 a party member (0x718ca0), 4 a raid member
    (0x718d70), or 0x100; else 0. A unit the caster cannot attack is returned as it is;
  - a mask with 0x80 and none of 0x10c: when the caster assists the unit, its target if the caster can attack it, else 0; else the unit;
  - any other mask: the unit.
- **Its callers** (`xref.py calls 7ffc40`): 0x80973f in 0x809610 (the range test), 0x80c8f0 in 0x80c790 (the target choice), 0x80bd73 in
  0x80bc80 (the try), 0x803b1f in 0x803a50 (SpellCanTargetUnit, not used).
- **0x809610:** for a unit and a spell with Ex5 0x800 (0x809730), the unit becomes 0x7ffc40's (with the 16-bit mask); 0 ends the test
  unmeasured (0x8099be, return 0).
- **0x80c790** (0x80c8b4–0x80c92d): the press's unit (param 3/4: UseAction passes the selection) looked up; with it and 0x7ffc40's answer
  another unit, that unit's GUID is taken; with no unit or no answer, the mask gains 0x80 (`(mask & 8) | 0x104` at 0x80c912–0x80c915 is
  never 0, so 0x80c91d always runs; the 0x100 branch at 0x80c924 is dead).
- **0x80bc80** (0x80bd52–0x80bda4): the unit becomes 0x7ffc40's; 0 fails (0x80c2f5, return 0, silent); else the mask loses 0x80 if it has
  0x10c, or 0x100 if it has 0x80 (the global 0xd3f4e0, so a later try and 0x80cce0's answer see it). The fit writes the new unit's GUID
  into the cast's target (0x80c143–0x80c15f and the other branches): the send goes there.
- **0x80cce0 on 0** (0x80d7a6–0x80d7ef): a mask with 0x80 and a spell with Ex5 0x800 and a mask with 0x10c waits for a unit (targeting
  mode), as already in the table.
- **Righteous Defense's paths** (mask 0x100, AttributesEx1 0x80000 EXCLUDE_CASTER, Targets 0, EffectImplicitTargetA [21, 1, 0]):
  - the boss selected, attacking a friend: sent at the friend (the boss's target);
  - the boss selected, attacking the paladin himself: the try at himself fails (EXCLUDE_CASTER, 0x80bdbe); no self-cast (he assists
    himself); targeting mode;
  - the boss selected without a target, or nothing selected: the mask 0x180, the try fails, the self-cast try at himself takes 0x80 off
    again (0x80bd94) and fails at EXCLUDE_CASTER; targeting mode;
  - a friend selected: at the friend; himself selected: targeting mode.
  **This differs from the spec,** which has him land on himself with the boss selected (0x80cbd1). The binary wins: report it.
- **Sacred Shield 53601** (EffectImplicitTargetA[0] 21, no Ex5 0x800): with the boss selected, the self-cast (0x80cbd1) lands it on him,
  as the spec says. **Hand of Reckoning 62124** (A[0] 6): at the selection; a friend selected is SPELL_FAILED_BAD_TARGETS locally.
- **The rest of the kit:** Holy Shield, Consecration, Holy Wrath, Divine Plea, Divine Sacrifice and Divine Protection have a mask of 0
  (sent with no unit); the judgements, Shield of Righteousness, Hammer of the Righteous, Avenger's Shield, Exorcism and Hammer of Wrath
  take the selection (0x80); Lay on Hands is an ally spell (0x100, self-cast with an enemy selected). No kit spell has another flag
  `clientMask` or `pressTargetFits` refuses (Task 2's test runs `clientMask` over every bar spell).

**Files:**
- Modify: `src/engine/clientInput.ts` (the head's table only; the code is Task 2's)

- [ ] **Step 1: Confirm 0x7ffc40 and its callers**
  - `python -I tools/re/dis.py 7ffc40`, `bash tools/re/decompile.sh 7ffc40`; `python -I tools/re/xref.py calls 7ffc40`.
  - `python -I tools/re/dis.py 80c8b4`, `dis.py 809700`, `dis.py 80bd40`, `dis.py 80d727`; the fit's write in `dis.py 80bc80 --all`.
  - Confirm that UNIT_FIELD_TARGET is +0x30 of the unit-field block (+0xd0 points past the six object fields: health +0x48 is index 0x18,
    UNIT_FIELD_FLAGS +0xd4 index 0x3b, as S3c2 read them).
- [ ] **Step 2: Each kit spell's mask and flags**

Read each kit spell's Targets, EffectImplicitTargetA, Attributes, AttributesEx1/5/6 from `src/generated/characters.json` and say which
branch of 0x80c790 and 0x80bc80 each takes. Expected: only Righteous Defense has Ex5 0x800 or Ex1 0x80000.
- [ ] **Step 3: Write the findings**

Append "S6c2 Task 1" to the table in `clientInput.ts`'s head: 0x7ffc40, each call site, Righteous Defense's paths, and that no other kit
spell reaches a new rule. Name what stays unproven (0x803a50).

---

### Task 2: Implied targeting in the engine

**Files:**
- Modify: `src/engine/clientTargets.ts`, `src/engine/clientInput.ts`
- Test: `tests/engine-client-targets.test.ts`, `tests/engine-client-input.test.ts` (extend)

- [ ] **Step 1: Write the failing tests**

In `tests/engine-client-targets.test.ts`:

```ts
test("Righteous Defense's mask is 0x100 (A[0] 21) and clientMask takes its IMPLIED_TARGETING (Ex5 0x800) without throwing", () => {
  assert.equal(clientMask(spellInfo(31789)), 0x100);
});
test("impliedTarget (0x7ffc40): an ally spell at an enemy is the enemy's target when assisted; at a friend the friend; an enemy without a target null", () => {
  // palLab with a raid friend: the dummy's target set to the friend, to the paladin, to none.
});
```

In `tests/engine-client-input.test.ts` (a Saurfang or palLab world with Valdris beside Durgur), one test per path of Task 1:

```ts
test("Righteous Defense with the boss selected, the boss on Valdris: sent at Valdris (0x80c8f0 → 0x7ffc40)", () => {});
test("Righteous Defense with the boss on the paladin himself: targeting mode (EXCLUDE_CASTER 0x80bdbe, no self-cast)", () => {});
test("Righteous Defense with nothing selected, or the boss without a target: targeting mode (0x80c91d, 0x80bd94)", () => {});
test("Righteous Defense with Valdris selected: at Valdris; with the boss on Valdris out of 40 yd: SPELL_FAILED_OUT_OF_RANGE (0x80973f)", () => {});
test("in targeting mode a frame click on Valdris sends Righteous Defense there (0x80dc00 → 0x80bc80 → 0x7ffc40)", () => {});
test("Sacred Shield with the boss selected lands on the paladin (0x80cbd1); Hand of Reckoning goes at the selection, a friend selected is BAD_TARGETS", () => {});
```

- [ ] **Step 2: Run them to see them fail**

`node --test tests/engine-client-targets.test.ts tests/engine-client-input.test.ts`. Expected: FAIL (clientMask throws for 31789).

- [ ] **Step 3: Build it**
  - `clientTargets.ts`: `impliedTarget(world, caster, spell, mask, unit): Unit | null` after Task 1, with its addresses. UNIT_FIELD_TARGET
    is the engine's `Unit.target` (a creature's victim through creature.ts updateVictim, the selection for a player). `clientMask` keeps
    its other throws and documents the implied flag as handled by the callers.
  - `clientInput.ts`:
    - `clientRangeRefusal`: the measured unit is 0x7ffc40's for an implied spell (with 0x809610's 16-bit mask, spellRange.ts targetMask);
      null ends the test unmeasured;
    - `clientCastTarget`: 0x80c790's implied step before the try (the mask gains 0x80 when it fails), and the try's own step (the unit
      replaced, the mask adjusted as 0x80bd88–0x80bda4) on the local mask, which the self-cast try and the last answer then read; an
      implied spell with 0x10c in its mask waits for a unit instead of a BAD_TARGETS (0x80d7b7–0x80d7c8);
    - `clientSpellTargetUnit`: the try's implied step.
- [ ] **Step 4: Run the tests**

Step 2's command, `node --test tests/engine-human-dk.test.ts tests/engine-human-druid.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
`node tools/golden.ts`.

---

### Task 3: The human's paladin on the runner

**Files:**
- Modify: `src/engine/character/specs.ts`, `tests/engine-druid-data.test.ts`
- Test: `tests/engine-human-paladin.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
function asOffTank(book = saurfang) {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: book, controlled: "ot", controlledClass: "paladin" });
  return { world, systems, me: inWorld(world).find((u) => u.ai.controlled)! };
}
test("controlled ot + paladin is Durgur: a runner caster without a rotation; nothing casts for him (no rotation, taunt, defensive or Divine Sacrifice rule)", () => {});
test("his self buffs are held (Righteous Fury, Seal of Vengeance, Sense Undead); Devotion Aura is his own area aura", () => {});
test("a press of Shield of Righteousness with the boss selected hits it and starts his swing; Holy Vengeance stacks from his swings", () => {});
test("Lay on Hands under Forbearance: the server's castFailed \"aura\" (spell_pal_lay_on_hands CheckCast, PAL l.1081–1095)", () => {});
test("Righteous Defense at a friend with no attackers: castFailed \"target\" (spell_pal_righteous_defense CheckCast, PAL l.1139–1146)", () => {});
test("Holy Shield's charges fall by one per block (Aura::PrepareProcToTrigger SA l.2248)", () => {});
test("Divine Plea raises his mana over its ticks", () => {});
test("ownHots over the raid with the human paladin throws for no aura of his (raidFrames.ts isHot)", () => {});
```

- [ ] **Step 2: Run it to see it fail** (`casterState(me)` undefined: HUMAN_SPECS lacks him).
- [ ] **Step 3: Build it:** `HUMAN_SPECS` gains `paladin:tank`, with S6c2 in its comment; the test of HUMAN_SPECS in
  `engine-druid-data.test.ts` follows.
- [ ] **Step 4: Run the tests**, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

---

### Task 4: The bar, its auras, the error texts

**The paladin's layout** (ours, after the rotation's priority): the keyed row is `server/rotations/prot-paladin.json`'s entries in their
order (read 6 Dec 2026), the judgement as Judgement of Wisdom (the playbook's default), without Lay on Hands, an emergency with an 11 min
cooldown that leaves the keyed row as Empower Rune Weapon left the DK's, and with Hand of Reckoning on `=`, as Fable put the DK's taunt on
the keyed row (24 Nov 2026). The second row is clicked.

| Key | Spell | Entry |
| --- | --- | --- |
| 1 | Shield of Righteousness 61411 | `shield-of-righteousness` (a 6) |
| 2 | Hammer of the Righteous 53595 | `hammer-of-the-righteous` (a 6) |
| 3 | Holy Shield 48952 | `holy-shield` (a 9) |
| 4 | Sacred Shield 53601 | `sacred-shield` |
| 5 | Divine Plea 54428 | `divine-plea` |
| 6 | Consecration 48819 | `consecration` (a 9) |
| 7 | Hammer of Wrath 48806 | `hammer-of-wrath` |
| 8 | Judgement of Wisdom 53408 | `judgement` (a 9) |
| 9 | Avenger's Shield 48827 | `avengers-shield` (off) |
| 0 | Holy Wrath 48817 | `holy-wrath` (off) |
| - | Exorcism 48801 | `exorcism` (off) |
| = | Hand of Reckoning 62124 | the taunt (the tactics') |
| clicked | Lay on Hands 48788, Righteous Defense 31789, Divine Protection 498, Divine Sacrifice 64205, Judgement of Light 20271, Judgement of Justice 53407 | |

Its auras: Redoubt 20132, Sacred Shield's absorb 58597, Seal of Vengeance 31801, Righteous Fury 25780, Forbearance 25771 (the player
frame); Holy Vengeance 31803, Judgement of Wisdom 20186, of Light 20185, of Justice 20184 (the target frame). Holy Shield 48952, Sacred
Shield 53601 and Divine Plea 54428 are bar spells, loaded anyway. Each must have a row in the client's Spell.dbc.

**The error texts:** Righteous Defense's "target" is SERVER_ERROR's SPELL_FAILED_BAD_TARGETS (PAL l.1139–1146), as is. Lay on Hands' and
Divine Protection's "aura" come from their scripts' CheckCast, which return SPELL_FAILED_TARGET_AURASTATE (PAL l.1081–1095, l.2060–2076),
where `serverError` would say CASTER_AURASTATE (their records have no aura state). The script registry declares it: `SpellScript.
checkCastResults?: Partial<Record<CastRefusal, string>>`, read only by the HUD (golden hashes the refusal words, not this). A spell whose
record can give the same refusal by itself and whose script declares a result throws in `serverError`, as Fable's rule for "aura".

**Files:**
- Modify: `src/training/actionBar.ts`, `src/engine/spells/hooks.ts`, `src/engine/spells/scripts/paladin.ts`, `tests/training-hud-bar.test.ts`

- [ ] **Step 1: Write the failing tests** (`training-hud-bar.test.ts`): the bar is the kit, every spell once, in the table's order, twelve
  on keys; its auras as listed, each a client spell; `serverError("aura", 48788)` and `("aura", 498)` are TARGET_AURASTATE, `("target",
  31789)` BAD_TARGETS, `("aura", 53408)` CASTER_AURASTATE (the seal's aura state), `("aura", 48806)` TARGET_AURASTATE; the paladin's
  error keys are in both locales' GlobalStrings.lua (withClient); `buttonStates` over the paladin's bar does not throw, with the boss
  selected (Righteous Defense not far, Sacred Shield read at himself).
- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Build it** after the table above, with the table in `actionBar.ts`'s comment.
- [ ] **Step 4: Run the tests**, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

---

### Task 5: The frames: counts, mana

**Our look** (decision 7): the frames' auras keep S3c2's icons with the seconds left; a count goes at the icon's top left when it is
above 1. The count is what the server sends in SMSG_AURA_UPDATE, `StackAmount ? GetStackAmount() : GetCharges()`
(AuraApplication::BuildUpdatePacket, SA l.211–213), shown by FrameXML only above 1 (BuffFrame.lua l.208–209; TargetFrame.lua
l.372–373 and l.433–434, the same in enGB and deDE, read 6 Dec 2026). So Holy Shield shows its charges (8 down to 2), Redoubt its
charges, Holy Vengeance its stacks.

**Files:**
- Create: `src/training/unitFrames.ts`; Modify: `src/training/Hud.ts`
- Test: `tests/training-unit-frames.test.ts` (create)

- [ ] **Step 1: Write the failing test:** `auraCount` is the stacks for a spell with StackAmount (Holy Vengeance 31803), the charges for
  one without (Holy Shield 48952, Redoubt 20132), 0 when neither; the paladin's casterView has mana and no runes or runic power (the
  player frame's numbers, Hud.ts #power).
- [ ] **Step 2: Run it to see it fail.**
- [ ] **Step 3: Build it:** `auraCount(aura)`; `Hud.ts #auras` draws it (a `<b>` like the raid frames' stacks), above 1 only.
- [ ] **Step 4: Run the tests**, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

---

### Task 6: The start page and the words

**Files:**
- Modify: `src/training/main.ts` (the preset), `src/training/StartPage.ts` (its comment), `docs/BROWSER-TEXT.md`

- [ ] **Step 1: Build it:** `preset("ot", "paladin", 2, 1, "TANK", CLASS_COLOR.paladin, true)` beside the DK, the mage and the druid; the
  address carries `&slot=ot&cls=paladin`. No new labels of our own: the line is TalentTab "Protection" and ChrClasses "Paladin" with
  GlobalStrings TANK.
- [ ] **Step 2: BROWSER-TEXT.md:** a row for the paladin's HUD (S6c2): the bar's names from Spell.dbc, the keys the client's, the counts as
  numbers, the error keys read from GlobalStrings.lua on the day (SPELL_FAILED_TARGET_AURASTATE, SPELL_FAILED_BAD_TARGETS,
  SPELL_FAILED_CASTER_AURASTATE, SPELL_FAILED_BAD_IMPLICIT_TARGETS); the start page's row notes the off tank.
- [ ] **Step 3: Check:** `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts`.

---

### Task 7: Open points, gates, the night report

- [ ] **Step 1:** "Open points S6c2 adds" in `runner.ts` above `checkKit`: the implied targeting built for Righteous Defense only (0x803a50
  not traced); the bar's layout ours (the taunt on `=`, Lay on Hands clicked); the judgement key fixed at Wisdom whatever the playbook
  chooses; the counts our reading of FrameXML on our HUD.
- [ ] **Step 2: Gates:** `npm test` (the known todo Deathwhisper wave test allowed), `npx tsc --noEmit -p .`, `node tools/golden.ts`
  (`all 36 runs identical`), `node tools/parity-mutants.ts --suite dk|druid|buffs|pal`.
- [ ] **Step 3:** the S6c2 entry in `docs/NIGHT-REPORT.md`: built, where the code differed from the plan, Fable's decisions used, open
  points, not verified, checks.

---

### Task 8: Browser checks, deDE then enGB

Use the running preview servers `web` (5174) and `gateway` (8092). Drive the pages headless with the scratchpad's `shoot.mjs` (steps
`wait`, `js`, `eval`, `key`, `down`/`up`, `clickel`, `click`, `shot`), reading the world through `window.training`. Screenshots go to the
scratchpad's `s6c2shots\`.

- [ ] **Step 1: The lab:** `tactics.html?locale=deDE&boss=dummy`: Valdris, the mage and Durgur play; no console errors. Then enGB.
- [ ] **Step 2: The start page:** `training.html?locale=deDE&boss=saurfang`: "Schutz – Paladin" with the role, selectable; Start carries
  `&slot=ot&cls=paladin`. Then enGB.
- [ ] **Step 3: The training page as the off tank** (Saurfang 10N, pull): the bar's twelve keys in Task 4's order; the 969 pressed (keys
  1, 3, 2, 6, …) with Holy Shield's charges on the player frame; the seal, Righteous Fury and Sacred Shield on it; Holy Vengeance's stacks
  and Judgement of Wisdom on the boss; a taunt (key `=`) when the Rune of Blood is on Valdris, the boss turning to Durgur; Holy Shield's
  charges falling under his hits; Divine Plea (key 5) raising mana; Righteous Defense clicked with the boss on Valdris; the error line's
  texts. Then the texts in enGB.
- [ ] **Step 4:** `node tools/check-text.ts` in both locales (it drives the reference client; it needs the client page open with
  `?autologin` and the AzerothCore containers).
- [ ] **Step 5:** append what was seen, with each screenshot and what it proves, to the S6c2 entry.

---

## What stays open after S6c2

- Mouseover casting, the Alt self-cast modifier, an options page for the CVars (S3c2's).
- The judgement on the bar follows the playbook's choice only through the clicked row (Light and Justice); the key is Wisdom's.
- Seal of Command, the Hands, Divine Shield, Avenging Wrath, Hammer of Justice (not in S6).
- The mage as the human (no bar; "soon").

## Self-review notes

- Spec coverage: HUMAN_SPECS and the start page (Tasks 3, 6); the bar with Avenger's Shield, Holy Wrath and Exorcism, recorded with its
  labels (Tasks 4, 6); the frames: mana numbers without runes, Holy Shield's charges, Redoubt, Sacred Shield, the seal, Holy Vengeance's
  stacks, the judgement debuffs (Tasks 4, 5); targeting: Righteous Defense and Sacred Shield through S3c2's friendly targeting and
  autoSelfCast, Hand of Reckoning at the selection (Tasks 1–3); the press rule from Wow.exe (Tasks 1–2: one was found, IMPLIED_TARGETING);
  the error texts (Task 4); the browser checks and check-text (Task 8); golden identical (header, every task).
- The spec's "Righteous Defense lands on him with the boss selected" meets Wow.exe's implied targeting and EXCLUDE_CASTER: the binary
  wins (Task 1), reported in the night report.
- The bar's taunt key and Lay on Hands' place are ours by analogy with Fable's DK decision; listed for confirmation.

## Decisions used

- [Fable, 24 Nov 2026] The DK's taunt on the keyed row (Dark Command in Empower Rune Weapon's place): taken by analogy for Hand of
  Reckoning.
- [Fable, 30 Nov 2026] S3c2's decisions hold: the targeting state in CasterState, the refusal texts mapped in the HUD (`serverError`) because
  golden hashes the refusal words, the engine imports nothing from `src/world/`.
- [Owner, 30 Nov 2026] Targeting mode built, autoSelfCast at its default; Alt self-cast later.
- [Fable, 5 Dec 2026] The spec's S6 decisions (the kit, the rotation, Sacred Shield in `known`).

## Fable's decisions during the stage (6 Dec 2026)

- **Q4, the human's taunt and run.mainTank** [Fable]: yes. A taunt by a human tank at the boss that the server accepts (class taunt, or
  Righteous Defense's 31790 when it pulls the boss) moves run.mainTank to him; the way back is only the playbook's swap rules. Bounds:
  role tank only; only an accepted taunt (a runner MOD_TAUNT aura of his applied on the boss); no automatic taunt-back at a human who holds
  it; it also settles the human DK main tank against the runner Durgur. Built in bots.ts (an auraHooks listener); the two swap tests are
  real tests, with a Righteous Defense case, the human DK case and the non-tank bound.
- **(a) Righteous Defense's targeting** [Fable]: the binary's (clientInput.ts's head, Task 1), not the first spec text; the spec is
  corrected with the addresses. The server's acceptance stays spell_pal_righteous_defense.
- **(b) The bar's layout** [Fable]: confirmed as listed in Task 4.
