# Discipline Priest S7c2 (the human's priest: her bar, frames and targeting) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The human plays Stalorent, the Discipline Priest, as a healer in the training page, through the same spell runner as the bot:
- the start page offers her (`&slot=healers&cls=priest`, S3c2's `controlledClass`; the slot she shares with Khaonan);
- the bar holds her kit on the client's keys (WTF\defaultbindings.wtf), in the spec's order;
- the raid frames show her shields with the absorb left as a number, Weakened Soul from anyone, Prayer of Mending with its charges,
  Renew, Grace's stacks, Divine Aegis, Pain Suppression and Power Infusion, each with its seconds left; the player frame shows Inner
  Fire's charges, Borrowed Time, Inner Focus and Power Infusion; mana as numbers;
- Penance and Dispel Magic go at a hostile selection (TARGET_UNIT_TARGET_ANY), as Wow.exe does it, with the addresses;
- every refusal shows the server's SpellCastResult as GlobalStrings words it, in enGB and deDE: Weakened Soul's TARGET_AURASTATE apart
  from AURA_BOUNCED, Penance's UNIT_NOT_INFRONT apart from BAD_TARGETS, NOTHING_TO_DISPEL;
- the start page and the training page as the healer are checked in the browser, deDE then enGB (the controller runs the checks).

**Architecture:**
- **The refusal's SpellCastResult at its source** (`castable.ts` planCast's optional `RefusalDetail`, `hooks.ts` `ScriptRefusal`,
  `stream.ts` castFailed `result`): where one refusal word of ours stands for several SpellCastResults, the check that refuses names the
  result AzerothCore returns there. Only the client's request path asks for it (spellQueue.ts), so the refusal words, the bots'
  decisions and golden are untouched. `actionBar.ts serverError` prefers the event's result (Question 1 for Fable, followed).
- **The human's priest on the runner** (`specs.ts` HUMAN_SPECS gains `priest:healer`); `scenario.ts` already picks her by slot and
  class (S3c2), `enableCaster` already holds her Inner Fire (S7a2 Task 10).
- **The bar per spec** (`actionBar.ts`): `ACTION_BARS["priest:healer"]` with a new `raid` list: the auras the raid frames show for this
  spec. Without a `raid` list (the druid) the raid frames keep S3c2's own HoTs.
- **The raid frames' data** (`raidFrames.ts raidAuras`, pure): the listed auras, the absorb left for a SCHOOL_ABSORB aura, else the
  count (`unitFrames.ts auraCount`) above 1. `Hud.ts` draws the text and sizes the row by the list.
- **The start page** (`main.ts`): the priest preset, playable.

**Golden stays identical after every task; no declared step.** No golden run has a controlled unit (`tools/golden.ts` builds every
run without `controlled`); planCast's `detail` is optional and passed only by spellQueue.ts's client path, which only a controlled unit
reaches; the castFailed event is emitted only there; the rest is the HUD's and the start page's. Every task's check runs
`node tools/golden.ts` and expects `all 36 runs identical` (Task 0 records the count after S7c1's declared step). A change means stop
and report.

**Tech Stack:** TypeScript (Node 24, `node --test`); Ghidra 11.0.1 and `tools/re/` (AGENTS.md "Reverse-engineering tools"); the client's
archives through `src/gateway/ClientArchives.ts` and `src/gateway/SpellRecords.ts`; the training page (`training.html`), driven headless
through the scratchpad's `shoot.mjs` (CDP).

**Spec:** `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`, section "S7c2: the human's Discipline Priest" (l.585–613), build
step 4 (l.668), Fable's answers 8 and 13. It follows S7c1 (`2026-12-07-disc-priest-s7c1.md`, Stalorent on the runner with
`server/rotations/disc-priest.json`) and the earlier human stages S3c2 (`2026-11-30-resto-druid-s3c2.md`) and S6c2
(`2026-12-06-prot-paladin-s6c2.md`). Handovers closed here: S7a1's (PW:S's two "aura" refusals), S7a2's (Penance at the hostile
selection, PoM's raid target, the UNIT_NOT_INFRONT text, Power Infusion on a model on the raid frames), S7c1's "What stays open"
(the bar, the frames, the Wow.exe trace, the refusal texts, the browser as the healer).

---

## Code differs from spec (read 7 Dec 2026, against training-engine d8b2236 with S7c1 in progress; Task 0 re-checks each)

1. **Binding Heal 48120 does not land on her with the boss selected.** Its record has AttributesEx1 0x80000 SPELL_ATTR1_EXCLUDE_CASTER
   (characters.json `attributesEx[0]` 0x80000, read 7 Dec 2026). Its press (mask 0x100, A[0] 21) fails the try at the boss (0x80bc80's
   0x100 test), then the self-cast try at herself fails at EXCLUDE_CASTER (0x80bda9–0x80bdc8, clientInput.ts head S3c2 (l)); the mask
   has no 0x80, so the client enters targeting mode (0x80d7ad → 0x80d7f1). The same with herself or nothing selected. It goes out only
   at a friend: the selection, or a raid frame's click in targeting mode. The spec lists it among the spells that land on her
   (0x80cbd1): the binary wins, as Righteous Defense in S6c2.
2. **Penance 53007 and Dispel Magic 988 have two ranges:** 30 yd at an enemy, 40 yd at a friend (characters.json `range` 30,
   `rangeFriendly` 40; 0x7ff480 picks the friendly pair for a unit the caster assists, spellRange.ts l.117–131). The spec gives 30 yd.
   With the boss between 30 yd and 40 yd the press is refused locally, SPELL_FAILED_OUT_OF_RANGE (0x809610 at 0x80d6ad, row (f)).
3. **PW:S's two "aura" refusals read as one text.** actionBar.ts serverError (l.192–206) returns the script's declared
   SPELL_FAILED_AURA_BOUNCED for every "aura" of 48066, because it looks only at CasterAuraSpell and the aura states, not at
   ExcludeTargetAuraSpell. Weakened Soul's refusal (SI l.1860–1861, SPELL_FAILED_TARGET_AURASTATE) would show "A more powerful spell is
   already active". Task 2 fixes it at the check.
4. **Penance's front refusal is "target" with BAD_TARGETS** (scripts/priest.ts l.183–192; runner.ts open points S7a2): the HUD would show
   "Invalid target" where the server sends SPELL_FAILED_UNIT_NOT_INFRONT (PRI l.645). Task 2.
5. **A paladin defect found on the way:** Divine Protection 498 carries ExcludeCasterAuraSpell 61988 since S7a1 Task 3 (castable.ts
   l.175–177, S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE), but serverError returns its script's declared TARGET_AURASTATE for every
   "aura". The two keys have the same text in both locales ("You can't do that yet" / "Das könnt Ihr noch nicht."), so nothing visible
   is wrong; the key is. Task 2's change fixes it with the priest's, and the S6c2 test `serverError("aura", 498)` follows.
6. **The raid frames show only the human's HoTs** (raidFrames.ts ownHots: APPLY_AURA of PERIODIC_HEAL). PW:S, Weakened Soul, PoM,
   Grace, Divine Aegis, Pain Suppression and Power Infusion are no HoTs; only Renew would show. Task 5 adds the spec's list.
7. **Prayer of Mending's aura is 48111, the bar's spell 48113.** The frames show an aura only when its spell is loaded (hudSpells):
   48111 joins the bar's `auras`, as do Weakened Soul 6788, Grace 47930, Divine Aegis 47753 and Borrowed Time 59891.
8. **Inner Fire's count is its charges, 32** (procCharges 20 + Improved Inner Fire's 12), from the held aura of the build (runner.ts
   enableCaster, S7a2 Task 10): a runner's sheet leaves the self buff out (CharacterInput.runner), so frameAuras never adds a timeless
   copy once its charges are gone.
9. **Penance's cooldown is 7600 ms** (runner.ts open points S7a2: 12 000 × 0.8 − 2000), not the spec's 8000: the button's sweep shows 7.6 s.
10. **An offensive Dispel Magic finds nothing in the three fights.** Every aura a boss module puts on a boss or an add has Dispel 0 in the
    enGB Spell.dbc (read 7 Dec 2026: Mana Barrier 70842, Shroud of the Occult 70768, Dark Empowerment 70901, Blood Power 72371, Bone Storm
    69076); dispel.ts dispelOf gives 0 to module auras outside MODULE_CASTS and MODULE_DAMAGE. So Dispel Magic at the boss is always
    SPELL_FAILED_NOTHING_TO_DISPEL (S l.6289–6330), never the "positivity not built" throw (dispel.ts l.59).
11. **The button dims at a Weakened Soul target, as the client's does.** IsUsableAction's 0x80b5d0 reads ExcludeTargetAuraSpell (record
    +0x6c, Spell.dbc field 27) at 0x80b976 and refuses a unit holding it at 0x80ba9f–0x80babe (the unit: the selection, or the player for
    an A[0] 21 spell whose selection it does not assist, 0x80b9e2–0x80ba0f). buttonState's DIMS already holds "aura". No change; Task 1
    writes it down. The same function reads ExcludeCasterAuraSpell (+0x68) at the player (0x80b941–0x80b967).

---

## Rules for every task

- **Client behaviour comes from Wow.exe 12340 by reverse engineering.** Cite the addresses in the comment. No test sessions in the native
  client (the owner, 19 Nov 2026). FrameXML's Lua and the DBCs are read as data through the gateway's readers, with file and line.
- **Server behaviour comes from AzerothCore.** Paths under `.pb-build/src/server/`: PRI = scripts/Spells/spell_priest.cpp, S =
  game/Spells/Spell.cpp, SI = game/Spells/SpellInfo.cpp, SA = game/Spells/Auras/SpellAuras.cpp. Where this plan and the code or the binary
  differ, the code or the binary wins: change the test to it and report it with the line or address.
- **Paths that are not built throw an Error naming the gap.** They never skip silently.
- **Do not commit or push.** Stage only your task's files; the controller commits the checked stage. Never touch `.env`,
  `server/runtime/`, a playbook (`server/playbooks/`) or a rotation file (`server/rotations/`).
- **The CPU is shared with other worktrees.** `npm test` and `tools/golden.ts` run when the controller says so.
- **Tests:** `node --test <file>`, `npm test`, `npx tsc --noEmit -p .`, and `node tools/golden.ts` (`all 36 runs identical`, or Task 0's
  count). Each task ends with all four green.
- **Words:** our own labels in enGB and deDE, each recorded in `docs/BROWSER-TEXT.md`; game text from the DBCs and GlobalStrings.lua. A
  missing GlobalStrings key is an error, never the other language.
- **Questions** go to Fable through the controller (NEEDS_CONTEXT, with a recommendation), never to the owner.
- Files are written with LF line endings.

---

## File structure

| File | Responsibility |
| --- | --- |
| `src/engine/clientInput.ts` (modify) | Task 1's findings in the head's table (no code change expected) |
| `src/engine/spells/castable.ts` (modify) | `RefusalDetail`; planCast names the result at the exclude-aura checks and a script's named result |
| `src/engine/spells/hooks.ts` (modify) | `ScriptRefusal`; `checkCast` may return one |
| `src/engine/spells/scripts/priest.ts` (modify) | Penance's front refusal names SPELL_FAILED_UNIT_NOT_INFRONT |
| `src/engine/spells/spellQueue.ts`, `src/engine/stream.ts` (modify) | castFailed carries `result` |
| `src/engine/character/specs.ts` (modify) | `HUMAN_SPECS` gains `priest:healer` |
| `src/training/actionBar.ts` (modify) | `ACTION_BARS["priest:healer"]`, `ActionBar.raid`, `serverError(reason, spell, result?)` |
| `src/training/raidFrames.ts` (modify) | `raidAuras`, `absorbLeft` (pure) |
| `src/training/Hud.ts` (modify) | the event's result to serverError; the raid row's texts and width |
| `src/training/main.ts` (modify) | the priest preset on the start page |
| `docs/BROWSER-TEXT.md` (modify) | the priest's HUD row; the start page row |
| `src/engine/spells/runner.ts`, `docs/NIGHT-REPORT.md` (modify, Task 7) | "Open points S7c2 adds"; the stage's report |
| tests | `engine-refusal-result` (create), `engine-human-priest` (create), `training-hud-bar`, `training-raid-frames`, `engine-druid-data` (extend) |

---

### Task 0: Re-check "Code differs from spec" and the prerequisites after S7c1 is committed

**Files:** none changed.

- [ ] **Step 1: S7c1 is committed.**

```bash
git log --oneline -30 | grep -i "S7c1"
git status --short
ls server/rotations/disc-priest.json
grep -n "disc-priest" src/engine/rotations.ts
```

  Expected: an S7c1 commit on training-engine, a clean status for S7c1's files, the rotation file present and loaded by ROTATIONS. If
  S7c1 is not committed: **stop and report** "S7c1 not committed". This plan reads S7c1's code; it never writes S7c1's files.
- [ ] **Step 2: The list above against the code.** For each item, read the cited lines again and write "holds" or what changed:

```bash
grep -n "HUMAN_SPECS" src/engine/character/specs.ts
grep -n "\"priest:healer\"" src/training/actionBar.ts
sed -n 185,210p src/training/actionBar.ts
sed -n 170,195p src/engine/spells/scripts/priest.ts
grep -n "castFailed" src/engine/stream.ts src/engine/spells/spellQueue.ts src/training/Hud.ts
grep -n "excludeCasterAuraSpell\|excludeTargetAuraSpell\|scriptCheck" src/engine/spells/castable.ts
grep -n "controlled" src/engine/priestRules.ts src/engine/bots.ts | head
node -e 'const c=require("./src/generated/characters.json");for(const id of [48120,53007,988,48113,48066,498]){const r=c.spells[id];console.log(id,r.cast.range,r.cast.rangeFriendly,JSON.stringify(r.cast.implicitTargetsA),"0x"+(r.attributesEx[0]>>>0).toString(16),r.cast.excludeCasterAuraSpell,r.cast.excludeTargetAuraSpell)}'
```

  Expected: HUMAN_SPECS without the priest; no priest bar; serverError as described in item 3; Penance's checkCast returns "target" for
  the front; castFailed without `result`; the priest rules skip a controlled priest (S7c1 Task 8's test "the human's priest (controlled)
  never casts by rule"); the records as in items 1, 2, 5 (48120 Ex1 0x80000; 53007 and 988 30/40 and A[0] 25; 48113 A[0] 57; 498
  ExcludeCasterAuraSpell 61988). Any other answer: follow the code, and change this plan's affected task in the report.
- [ ] **Step 3: The baselines** (when the controller says no capture runs):
  - `npm test`: record pass / skip / todo;
  - `npx tsc --noEmit -p .`: clean;
  - `node tools/golden.ts`: record the line (expected `all 36 runs identical`); every later task expects this line.

---

### Task 1: Wow.exe: the priest's presses

Most of the priest's press path is traced: S3c2 Task 1 (the mask, the try, autoSelfCast, targeting mode, the bar's range and usable
state; clientInput.ts head rows (a)–(m)) and S6c2 Task 1 (EXCLUDE_CASTER beside the implied target). The spec asks that S7c2 shows from
Wow.exe that the self-cast is taken only when the spell cannot take the selection. Row (e) says it: 0x80cbd1 runs only after 0x80bc80
failed at the unit. What is new is which branch each priest spell takes, and the usable test's aura-spell reads.

**The planner's reading (7 Dec 2026), the starting point; confirm each item:**
- **0x80c790's switch for her A[0] values** (index A[0] − 1 at 0x80c7a8, the byte table 0x80cc78, the jump table 0x80cc44; read with
  pefile): 1 → 0x80c7cc (clears 0x400; Targets 0 stays 0: no unit), 21 → 0x80c7e6 (or 0x100), 25 → 0x80c7f6 (or 2), 57 → 0x80c7e1 (or 4).
- **Penance and Dispel Magic** (Targets 0, A[0] 25: mask 2). 0x80bc80's mask-2 test takes any unit without UNIT_FLAG 0x100 (0x80bfae,
  row (l); the engine's units carry no unit flags), so:
  - the boss selected: the try fits (once 0x809610 measured it within the hostile 30 yd, row (f)): sent at the boss; no self-cast;
  - a friend selected: at the friend (40 yd);
  - nothing selected: 0x80cbd1 with no unit, the try at herself fits: at herself.
  Their other attributes reach no test of 0x80bc80 or 0x809610: Penance Ex5 0x2200 (0x80bfae reads Ex5 0x200000), Dispel Magic Ex6
  0x800000 (0x80bddd reads Ex6 0x1000000; 0x80c122 reads Ex6 0x200).
- **Prayer of Mending** (A[0] 57: mask 4, raid): a raid member it assists (0x718d70 at 0x80beed, row (k)); the boss selected: the
  self-cast at herself (0x80cbd1).
- **Binding Heal** (A[0] 21, Ex1 0x80000): as "Code differs from spec" item 1 (0x80bda9–0x80bdc8, 0x80d7ad).
- **The other ally spells** (A[0] 21: PW:S, Flash Heal, Greater Heal, Renew, Prayer of Healing, Pain Suppression, Power Infusion,
  Abolish Disease): at a friend; at herself with an enemy or nothing selected (rows (h), (i)).
- **No unit** (mask 0): Divine Hymn, Hymn of Hope, Inner Focus (A[0] 1), Desperate Prayer (1), Inner Fire (1): row (b).
- **IsUsableAction's aura-spell tests in 0x80b5d0** (record offsets: Spell.dbc fields 24–27, CasterAuraSpell +0x60, TargetAuraSpell
  +0x64, ExcludeCasterAuraSpell +0x68, ExcludeTargetAuraSpell +0x6c, as Targets 16 is +0x40; tools/character-data.ts l.615–617):
  - +0x60 at the player (0x80b915–0x80b93b) and +0x68 at the player (0x80b941–0x80b967: holding it refuses);
  - +0x64 and +0x6c read at 0x80b96d–0x80b97f; the unit at 0x80b9bb–0x80ba11 (the selection; with autoSelfCast, the player when there is
    none, or when A[0] is 21, 35, 57 or 61 and 0x7293d0 does not assist the selection);
  - +0x6c held by that unit refuses at 0x80ba9f–0x80babe, unless 0x72aaf0(record) at the player says otherwise (not traced; expected a
    held SPELL_AURA_ABILITY_IGNORE_AURASTATE: the priest holds none).
  So PW:S's button is unusable at a Weakened Soul holder, and at herself when nothing or an enemy is selected and she holds it: buttonState's
  DIMS ("aura") matches.

**Files:**
- Modify: `src/engine/clientInput.ts` (the head's table only)

- [ ] **Step 1: The switch entries**

```bash
python -I tools/re/dis.py 80c790 | head -20
python -I - <<'EOF'
import pefile, struct
pe = pefile.PE(r"F:\Wow\wow_second\Wow.exe", fast_load=True)
base = pe.OPTIONAL_HEADER.ImageBase
rd = lambda va, n: pe.get_data(va - base, n)
for a in (1, 21, 25, 57):
    idx = rd(0x80cc78 + a - 1, 1)[0]
    print(a, hex(struct.unpack("<I", rd(0x80cc44 + idx * 4, 4))[0]))
EOF
python -I tools/re/dis.py 80c7cc | head -16
```

  Expected: `1 0x80c7cc`, `21 0x80c7e6`, `25 0x80c7f6`, `57 0x80c7e1`, and the case bodies as above.
- [ ] **Step 2: The try's tests for her spells**: `python -I tools/re/dis.py 80bc80 --all > <scratchpad>/80bc80.txt`; read 0x80bda9–0x80bdc8
  (EXCLUDE_CASTER), 0x80bddd (Ex6 0x1000000), 0x80bfae (mask 2 with Ex3 0x10000000 or Ex5 0x200000), 0x80beed (mask 4) and 0x80c122
  (Ex6 0x200). Then each kit spell's Targets, A[0], Ex1, Ex3, Ex5 and Ex6 from characters.json (Task 0 Step 2's `node -e`, over the 17 ids
  of KITS `priest:healer`).
- [ ] **Step 3: The usable test**: `python -I tools/re/dis.py 80b5d0 --all > <scratchpad>/80b5d0.txt`; confirm 0x80b915–0x80babe as above;
  name 0x72aaf0 untraced (`bash tools/re/decompile.sh 72aaf0` only if it is short; else leave it named).
- [ ] **Step 4: Write the findings.** Append "S7c2 Task 1" to the table in `clientInput.ts`'s head, one row each: the switch entries for
  1, 21, 25 and 57; Penance and Dispel Magic (mask 2: the boss selected, a friend, none; the two ranges); Prayer of Mending (mask 4); Binding
  Heal (EXCLUDE_CASTER, targeting mode; the spec differs, the binary wins); the usable test's aura-spell reads. One line: no other kit
  spell reaches a rule `clientMask`, `pressTargetFits` or `impliedTarget` does not build, so no code changes. Name what stays unproven:
  0x72aaf0.
- [ ] **Step 5: Check** `npx tsc --noEmit -p .`; stage `src/engine/clientInput.ts`.

---

### Task 2: The refusal's SpellCastResult at its source

Where a refusal word of ours stands for several SpellCastResults, the check that refuses names the one AzerothCore returns there
(Question 1 for Fable, followed). The word stays as it is: bots, decision traces and golden read it.

**Files:**
- Modify: `src/engine/spells/castable.ts`, `src/engine/spells/hooks.ts`, `src/engine/spells/scripts/priest.ts`,
  `src/engine/spells/spellQueue.ts`, `src/engine/stream.ts`, `src/training/actionBar.ts`, `src/training/Hud.ts`
- Test: `tests/engine-refusal-result.test.ts` (create); `tests/training-hud-bar.test.ts` (its `serverError("aura", 498)` assertion)

- [ ] **Step 1: Write the failing test**

```ts
// S7c2 Task 2: the SpellCastResult behind a refusal word that stands for several, named by the check that refused (castable.ts
// RefusalDetail; hooks.ts ScriptRefusal): Weakened Soul's TARGET_AURASTATE (SI l.1860–1861) beside PW:S's AURA_BOUNCED (PRI l.744–760),
// Penance's UNIT_NOT_INFRONT (PRI l.645) beside BAD_TARGETS, Divine Protection's CASTER_AURASTATE (S l.6005–6006).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import { serverCastRequest } from "../src/engine/spells/spellQueue.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { serverError } from "../src/training/actionBar.ts";
import { priestLab, heldOf } from "./priest-helpers.ts";
import { palLab } from "./paladin-helpers.ts";

const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, PENANCE = 53007, DIVINE_PROTECTION = 498, AVENGING_WRATH_MARKER = 61988;

test("PW:S at a Weakened Soul holder: 'aura', TARGET_AURASTATE (CheckTarget's ExcludeTargetAuraSpell, SI l.1860–1861)", () => {
  const { world, priest, model } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_AURASTATE");
});

test("PW:S at a holder of a stronger PW:S: 'aura' with no named result, so the script's AURA_BOUNCED (PRI l.757)", () => {
  const { world, priest, model, systems } = priestLab((w, u, at) => (at === 0 ? { spell: PW_SHIELD, target: model.id } : null), { enable: true });
  run(world, 100, systems);
  const held = heldOf(model, PW_SHIELD, priest)!;
  held.amounts = { 0: 99999 };
  model.auras = model.auras.filter((a) => a.spell !== WEAKENED_SOUL);
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time + 2000, detail), "aura");
  assert.equal(detail.result, undefined);
  assert.equal(serverError("aura", PW_SHIELD, detail.result), "SPELL_FAILED_AURA_BOUNCED");
});

test("Penance at the dummy behind her: 'target', UNIT_NOT_INFRONT (spell_pri_penance CheckCast, PRI l.645); in front it plans", () => {
  const { world, priest, dummy } = priestLab(() => null, { enable: true });
  priest.facing = Math.PI; // the dummy stands at x 13, she at 0: now behind her
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, priest, { spell: PENANCE, target: dummy.id }, world.time, detail), "target");
  assert.equal(detail.result, "SPELL_FAILED_UNIT_NOT_INFRONT");
  priest.facing = 0;
  assert.equal(typeof planCast(world, priest, { spell: PENANCE, target: dummy.id }, world.time, {}), "object");
});

test("Divine Protection under 61988: 'aura', CASTER_AURASTATE (S l.6005–6006), not its script's TARGET_AURASTATE", () => {
  const { world, paladin } = palLab(() => null, { enable: true });
  assert.equal(recordOf(DIVINE_PROTECTION)!.cast!.excludeCasterAuraSpell, AVENGING_WRATH_MARKER);
  paladin.auras.push({ spell: AVENGING_WRATH_MARKER, until: world.time + 30000, source: paladin.id });
  const detail: RefusalDetail = {};
  assert.equal(planCast(world, paladin, { spell: DIVINE_PROTECTION, target: paladin.id }, world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_CASTER_AURASTATE");
});

test("without a detail the words are the same (the bots' path): planCast's return does not change", () => {
  const { world, priest, model } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  assert.equal(planCast(world, priest, { spell: PW_SHIELD, target: model.id }, world.time), "aura");
});

test("the client's request path puts the result on castFailed (SMSG_CAST_FAILED carries the SpellCastResult, S l.4831–4840)", () => {
  const { world, priest, model, systems } = priestLab(() => null, { enable: true });
  model.auras.push({ spell: WEAKENED_SOUL, until: world.time + 15000, source: priest.id });
  serverCastRequest(world, priest, { spell: PW_SHIELD, target: model.id }, world.time);
  run(world, 50, systems);
  const failed = eventsOf(world.events, "castFailed").filter((e) => e.unit === priest.id);
  assert.deepEqual(failed.map((e) => [e.spell, e.reason, e.result]), [[PW_SHIELD, "aura", "SPELL_FAILED_TARGET_AURASTATE"]]);
});

test("serverError prefers the named result; without one, a spell whose 'aura' can come from its record and its script throws", () => {
  assert.equal(serverError("aura", PW_SHIELD, "SPELL_FAILED_TARGET_AURASTATE"), "SPELL_FAILED_TARGET_AURASTATE");
  assert.equal(serverError("target", PENANCE, "SPELL_FAILED_UNIT_NOT_INFRONT"), "SPELL_FAILED_UNIT_NOT_INFRONT");
  assert.equal(serverError("target", PENANCE), "SPELL_FAILED_BAD_TARGETS");
  assert.throws(() => serverError("aura", PW_SHIELD), /cannot be told apart/);
  assert.throws(() => serverError("aura", DIVINE_PROTECTION), /cannot be told apart/);
  assert.equal(serverError("aura", DIVINE_PROTECTION, "SPELL_FAILED_CASTER_AURASTATE"), "SPELL_FAILED_CASTER_AURASTATE");
});
```

  The PW:S bounce test needs `held.amounts` to be the held amount's field (mods.ts heldAmount reads `aura.amounts?.[e.i]`); if `heldOf`
  or `palLab`'s return names differ (`tests/paladin-helpers.ts`), use theirs and say so.
- [ ] **Step 2: Run it to see it fail** (`node --test tests/engine-refusal-result.test.ts`: `RefusalDetail` is not exported).
- [ ] **Step 3: Build it.**
  - `hooks.ts`, beside `checkCastResults`:

```ts
/**
 * A script's CheckCast refusal that names the SpellCastResult AzerothCore's script returns there (S7c2 Task 2), where its refusal word
 * also stands for another: Penance's SPELL_FAILED_UNIT_NOT_INFRONT (PRI l.645) beside its BAD_TARGETS. castable.ts planCast returns the
 * word and passes the result to its RefusalDetail.
 */
export interface ScriptRefusal { refusal: CastRefusal; result: string }
```

    and `checkCast?(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo): CastRefusal | ScriptRefusal | null;`
  - `castable.ts`, above planCast:

```ts
/**
 * The SpellCastResult behind a refusal word that stands for several (S7c2 Task 2), written by planCast at the check that refused:
 * CheckCast's ExcludeCasterAuraSpell (S l.6005–6006: SPELL_FAILED_CASTER_AURASTATE), CheckTarget's ExcludeTargetAuraSpell (SI
 * l.1860–1861: SPELL_FAILED_TARGET_AURASTATE), and a script's CheckCast that names its result (hooks.ts ScriptRefusal). Only the client's
 * request path asks for it (spellQueue.ts, castFailed's `result`); the word, which the bots' decisions and golden read, does not change,
 * and the HUD maps the rest (actionBar.ts SERVER_ERROR, [Fable, 30 Nov 2026, decision 3]).
 */
export interface RefusalDetail { result?: string }

/** A refusal with its named result. */
function said(detail: RefusalDetail | undefined, refusal: CastRefusal, result: string): CastRefusal {
  if (detail) detail.result = result;
  return refusal;
}
```

    planCast gains `detail?: RefusalDetail` as its fifth parameter, and three lines change:

```ts
  if (spell.cast.excludeCasterAuraSpell && holds(caster, spell.cast.excludeCasterAuraSpell)) return said(detail, "aura", "SPELL_FAILED_CASTER_AURASTATE");
  // …
  if (unitTarget && spell.cast.excludeTargetAuraSpell && holds(target, spell.cast.excludeTargetAuraSpell)) return said(detail, "aura", "SPELL_FAILED_TARGET_AURASTATE");
  // …
  if (scriptCheck) {
    const refusal = scriptCheck(world, caster, unitTarget ? target : null, spell);
    if (refusal) return typeof refusal === "string" ? refusal : said(detail, refusal.refusal, refusal.result);
  }
```

  - `scripts/priest.ts` spell_pri_penance: `if (!hasInArc(caster, explicit, Math.PI)) return { refusal: "target", result:
    "SPELL_FAILED_UNIT_NOT_INFRONT" };` and its head comment: "the second names SPELL_FAILED_UNIT_NOT_INFRONT (hooks.ts ScriptRefusal,
    S7c2 Task 2)" instead of "the HUD's distinction of the second is S7c2's".
  - `stream.ts`: `| { t: number; e: "castFailed"; unit: number; spell: number; reason: CastRefusal; /** The SpellCastResult where the
    refusing check names one (castable.ts RefusalDetail, S7c2); else the HUD's SERVER_ERROR. */ result?: string }`.
  - `spellQueue.ts prepare`:

```ts
function prepare(world: World, unit: Unit, intent: Intent, at: number, begin: Begin): void {
  const detail: RefusalDetail = {};
  const plan = planCast(world, unit, intent, at, detail);
  if (typeof plan === "string") {
    emit(world, { e: "castFailed", unit: unit.id, spell: intent.spell, reason: plan, ...(detail.result ? { result: detail.result } : {}) });
    return;
  }
  if (!begin(intent, at)) throw new Error(`${unit.name}: spell ${intent.spell} passed planCast at ${at} but did not begin`);
}
```

  - `actionBar.ts serverError(reason, spell, result?: string)`: the named result first; then today's rule, with the exclude fields in
    the record's side of "cannot be told apart":

```ts
export function serverError(reason: CastRefusal, spell: number | SpellInfo, result?: string): string {
  if (result !== undefined) return result;
  const info = typeof spell === "number" ? spellInfo(spell) : spell;
  const casterAura = (info.cast.casterAuraSpell ?? 0) !== 0 || (info.cast.excludeCasterAuraSpell ?? 0) !== 0;
  const targetAura = (info.cast.auraStates?.[1] ?? 0) !== 0 || (info.cast.excludeTargetAuraSpell ?? 0) !== 0;
  // …the rest as today (the script's declared result, the throw when the record can refuse "aura" too, CASTER or TARGET_AURASTATE)
}
```

    Its comment names S7c2: the castFailed event's result first; without one, a spell whose "aura" can come from its record (an aura
    spell, an exclude aura spell, an aura state) and from its script throws. A spell with both a caster-side and a target-side record
    check throws as today.
  - `Hud.ts` l.392: `this.error(serverError(event.reason, event.spell, event.result), now)`.
  - `tests/training-hud-bar.test.ts`: the S6c2 assertion `serverError("aura", 498)` becomes
    `serverError("aura", 498, "SPELL_FAILED_CASTER_AURASTATE")` plus a throw without a result; name it in the report.
- [ ] **Step 4: Run** the new test, `node --test tests/engine-human-paladin.test.ts tests/training-hud-bar.test.ts`, `npm test`,
  `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

---

### Task 3: The human's priest on the runner

**Files:**
- Modify: `src/engine/character/specs.ts`, `tests/engine-druid-data.test.ts`
- Test: `tests/engine-human-priest.test.ts` (create)

- [ ] **Step 1: Write the failing test**

```ts
// S7c2 Task 3: the human's Discipline Priest (scenario controlled "healers", class priest: Stalorent) casts through the runner on her
// presses; nothing decides for her (no rotation, no priest rule: S7c1's priestRules skip a controlled unit). Her presses go through the
// client's target choice (clientInput.ts: S3c2, S6c2, S7c2 Task 1) and AzerothCore's spell queue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { clientClearTarget, clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import { rangeSpellOf, rangeTargetOf, rangeUnitOf } from "../src/engine/clientTargets.ts";
import { spellRange } from "../src/engine/spellRange.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const saurfang = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, PENANCE = 53007, PENANCE_HEAL_TICK = 52985, PENANCE_DAMAGE_TICK = 53000;
const DISPEL_MAGIC = 988, POM = 48113, POM_AURA = 48111, FLASH_HEAL = 48071, BINDING_HEAL = 48120, INNER_FIRE = 48168;
const RAPTURE_MANA = 47755;
/** The A[0] 21 spells: at herself with the boss selected (0x80cbd1). Binding Heal is not one (EXCLUDE_CASTER: Task 1). */
const ALLY_SPELLS = [PW_SHIELD, FLASH_HEAL, 48063, 48068, 48072, 33206, 10060, 552];

function asHealer() {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: saurfang, controlled: "healers", controlledClass: "priest" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  const named = (name: string): Unit => inWorld(world).find((u) => u.name === name)!;
  return { world, systems, me, boss, named };
}
/** She stands `d` yd in front of the boss, facing him (`away`: her back to him). */
function before(me: Unit, boss: Unit, d: number, away = false): void {
  me.pos = { x: boss.pos.x + Math.cos(boss.facing) * d, y: boss.pos.y + Math.sin(boss.facing) * d };
  me.facing = Math.atan2(boss.pos.y - me.pos.y, boss.pos.x - me.pos.x) + (away ? Math.PI : 0);
}
const lastIntent = (me: Unit) => casterState(me)!.requests.at(-1)!.intent;
const failed = (world: World, me: Unit, spell: number) => eventsOf(world.events, "castFailed").filter((e) => e.unit === me.id && e.spell === spell);

test("controlled healers + priest is Stalorent: a runner caster without a rotation; in 40 s of the pull nothing casts for her", () => {
  const { world, systems, me } = asHealer();
  assert.equal(me.name, "Stalorent");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 40000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id).length, 0, "no rotation, no Power Infusion or Pain Suppression rule");
});

test("Inner Fire is held from the build with 32 charges (20 + Improved Inner Fire's 12); her view has mana, no runes", () => {
  const { world, me } = asHealer();
  assert.equal(me.auras.find((a) => a.spell === INNER_FIRE && a.source === me.id)?.charges, 32);
  assert.ok(!me.sheet!.auras.includes(INNER_FIRE), "a runner's sheet leaves the self buff out (CharacterInput.runner)");
  const view = casterView(world, me, me.target, world.time, []);
  assert.ok(view.maxMana > 0 && view.mana > 0);
  assert.equal(view.runes, null);
});

test("the ally spells go at herself with the boss selected (0x80cbd1), at a friend when one is selected", () => {
  const { world, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  for (const spell of ALLY_SPELLS) {
    me.target = boss.id;
    casterState(me)!.requests.length = 0; casterState(me)!.gcd = {};
    assert.equal(clientPress(world, me, { spell }, world.time).sent, true, String(spell));
    assert.equal(lastIntent(me).target, me.id, `${spell} at herself`);
    me.target = teresa.id;
    casterState(me)!.requests.length = 0;
    assert.equal(clientPress(world, me, { spell }, world.time).sent, true, String(spell));
    assert.equal(lastIntent(me).target, teresa.id, `${spell} at Teresa`);
  }
});

test("Prayer of Mending (mask 4, raid: 0x80c7e1, 0x718d70): at the selected member; at herself with the boss selected", () => {
  const { world, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  clientTargetUnit(world, me, teresa.id, world.time);
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  assert.equal(lastIntent(me).target, teresa.id);
  casterState(me)!.requests.length = 0; casterState(me)!.gcd = {};
  me.target = boss.id;
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  assert.equal(lastIntent(me).target, me.id);
});

test("Binding Heal with the boss, herself or nothing selected: targeting mode (EXCLUDE_CASTER 0x80bda9–0x80bdc8, 0x80d7ad); a frame click on Teresa sends it there", () => {
  const { world, systems, me, boss, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  teresa.hp = Math.trunc(teresa.maxHp / 2);
  me.hp = Math.trunc(me.maxHp / 2);
  for (const select of [() => { me.target = boss.id; }, () => { me.target = me.id; }, () => clientClearTarget(me)]) {
    select();
    casterState(me)!.requests.length = 0;
    assert.deepEqual(clientPress(world, me, { spell: BINDING_HEAL }, world.time), { sent: false, targeting: true });
    assert.equal(casterState(me)!.requests.length, 0);
  }
  assert.equal(clientTargetUnit(world, me, teresa.id, world.time), true);
  assert.equal(lastIntent(me).target, teresa.id);
  run(world, 1600, systems);
  const heals = eventsOf(world.events, "heal").filter((e) => e.source === me.id && e.spell === BINDING_HEAL);
  assert.deepEqual(heals.map((e) => e.unit).sort((a, b) => a - b), [me.id, teresa.id].sort((a, b) => a - b));
});

test("Penance with the boss selected and in front: the damage channel at the boss, three ticks of 53000 (0x80c7f6: mask 2)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  assert.equal(lastIntent(me).target, boss.id);
  const from = world.events.length;
  run(world, 2600, systems);
  const ticks = world.events.slice(from).filter((e) => e.e === "damage" && e.source === me.id && e.spell === PENANCE_DAMAGE_TICK && e.unit === boss.id);
  assert.equal(ticks.length, 3);
});

test("Penance with her back to the boss: sent (the client tests no facing for 53007), refused 'target' with UNIT_NOT_INFRONT", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20, true);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, PENANCE).map((e) => [e.reason, e.result]), [["target", "SPELL_FAILED_UNIT_NOT_INFRONT"]]);
});

test("Penance at the boss beyond the hostile range (30 yd, below the friendly 40): OUT_OF_RANGE locally (0x809610, 0x7ff480)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 1);
  const { max } = spellRange(rangeSpellOf(spellInfo(PENANCE), me), rangeUnitOf(me), rangeTargetOf(world, me, boss));
  assert.ok(max < 40, `the hostile maximum ${max}`);
  before(me, boss, max + 1);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.deepEqual(clientPress(world, me, { spell: PENANCE }, world.time), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
});

test("Penance with nothing selected: at herself (0x80cbd1, mask 2 fits), the heal channel's three heals of 52985", () => {
  const { world, systems, me } = asHealer();
  me.hp = Math.trunc(me.maxHp / 2);
  clientClearTarget(me);
  assert.equal(clientPress(world, me, { spell: PENANCE }, world.time).sent, true);
  assert.equal(lastIntent(me).target, me.id);
  run(world, 2600, systems);
  assert.equal(eventsOf(world.events, "heal").filter((e) => e.source === me.id && e.unit === me.id && e.spell === PENANCE_HEAL_TICK).length, 3);
});

test("Dispel Magic at the boss: sent at the boss (mask 2), refused 'dispel' (NOTHING_TO_DISPEL: no module aura has a Dispel type)", () => {
  const { world, systems, me, boss } = asHealer();
  run(world, 25000, systems);
  before(me, boss, 20);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: DISPEL_MAGIC }, world.time).sent, true);
  assert.equal(lastIntent(me).target, boss.id);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, DISPEL_MAGIC).map((e) => [e.reason, e.result]), [["dispel", undefined]]);
});

test("PW:S at Teresa, again after the GCD: refused 'aura' with TARGET_AURASTATE (her Weakened Soul 6788)", () => {
  const { world, systems, me, named } = asHealer();
  const teresa = named("Teresa");
  me.pos = { x: teresa.pos.x + 5, y: teresa.pos.y };
  clientTargetUnit(world, me, teresa.id, world.time);
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  run(world, 1600, systems);
  assert.ok(teresa.auras.some((a) => a.spell === PW_SHIELD && a.source === me.id));
  assert.ok(teresa.auras.some((a) => a.spell === WEAKENED_SOUL && a.source === me.id));
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  run(world, 100, systems);
  assert.deepEqual(failed(world, me, PW_SHIELD).map((e) => [e.reason, e.result]), [["aura", "SPELL_FAILED_TARGET_AURASTATE"]]);
});

test("PW:S on Valdris after the pull: when the boss breaks it, Rapture gives her mana (47755, SA l.1792–1804)", () => {
  const { world, systems, me, named } = asHealer();
  run(world, 25000, systems);
  const valdris = named("Valdris");
  me.pos = { x: valdris.pos.x + 8, y: valdris.pos.y };
  me.power = Math.trunc(me.maxPower! / 2);
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: PW_SHIELD }, world.time).sent, true);
  run(world, 10000, systems);
  assert.ok(eventsOf(world.events, "power").some((e) => e.unit === me.id && e.source === me.id && e.spell === RAPTURE_MANA && e.amount > 0));
});

test("Prayer of Mending on Valdris after the pull: it jumps when he is hit; the next holder's 48111 is hers with 4 charges", () => {
  const { world, systems, me, named } = asHealer();
  run(world, 25000, systems);
  const valdris = named("Valdris");
  me.pos = { x: valdris.pos.x + 8, y: valdris.pos.y };
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: POM }, world.time).sent, true);
  run(world, 10000, systems);
  const next = inWorld(world).find((u) => u.id !== valdris.id && u.auras.some((a) => a.spell === POM_AURA && a.source === me.id));
  assert.ok(next, "a second holder");
  assert.equal(next!.auras.find((a) => a.spell === POM_AURA)!.charges, 4);
});
```

  If clientPress's targeting answer or clientTargetUnit's return differ in shape (clientInput.ts PressResult; S6c2's Righteous Defense
  test in tests/engine-human-paladin.test.ts is the model), follow the code and say so. If the boss does not reach Valdris in the first
  10 s after the pull, raise the time and say so.
- [ ] **Step 2: Run it to see it fail** (`casterState(me)` undefined: HUMAN_SPECS lacks her).
- [ ] **Step 3: Build it:** `HUMAN_SPECS` gains `priest:healer`; its comment: "and the Discipline Priest, a healer, whose bar and frames
  came with S7c2 (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md)". The KITS comment of `priest:healer` gains "the human since
  S7c2 (HUMAN_SPECS)". `tests/engine-druid-data.test.ts` l.10's list gains `"priest:healer"`.
- [ ] **Step 4: Run** the test, `node --test tests/engine-human-druid.test.ts tests/engine-human-paladin.test.ts`, `npm test`,
  `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical). A throw in her presses (an unbuilt path) is fixed at its source and named in
  the report with its AzerothCore line or address.

---

### Task 4: The bar, its auras, the error texts

**Her layout** (the spec's list, l.589–591, ours after the rotation's priority; Question 2 for Fable, followed): the first twelve on the
keys, the rest clicked. Fixed data, as the druid's and the paladin's.

| Key | Spell |
| --- | --- |
| 1 | Power Word: Shield 48066 |
| 2 | Penance 53007 |
| 3 | Prayer of Mending 48113 |
| 4 | Flash Heal 48071 |
| 5 | Binding Heal 48120 |
| 6 | Prayer of Healing 48072 |
| 7 | Renew 48068 (`off` in the rotation) |
| 8 | Greater Heal 48063 (`off`) |
| 9 | Divine Hymn 64843 |
| 0 | Pain Suppression 33206 |
| - | Power Infusion 10060 |
| = | Inner Focus 14751 |
| clicked | Hymn of Hope 64901, Dispel Magic 988, Abolish Disease 552, Desperate Prayer 48173, Inner Fire 48168 |

**Her auras** (each a row of the client's Spell.dbc, read 7 Dec 2026 through SpellRecords; not serverOnlySpells): Borrowed Time 59891 (the
player frame), Weakened Soul 6788, Prayer of Mending's aura 48111, Grace 47930, Divine Aegis 47753 (the raid frames). Power Word:
Shield, Renew, Pain Suppression, Power Infusion, Inner Focus and Inner Fire are bar spells, loaded anyway.

**Her raid list** (`ActionBar.raid`, Task 5 draws it; Questions 3 and 4): PW:S 48066, Weakened Soul 6788 from any caster, Prayer of Mending
48111, Renew 48068, Grace 47930, Divine Aegis 47753, Pain Suppression 33206, Power Infusion 10060.

**The error keys her presses reach** (GlobalStrings.lua, read 7 Dec 2026 from the enGB and deDE chains):

| Key | enGB | deDE | When |
| --- | --- | --- | --- |
| SPELL_FAILED_TARGET_AURASTATE | You can't do that yet | Das könnt Ihr noch nicht. | PW:S at a Weakened Soul holder |
| SPELL_FAILED_AURA_BOUNCED | A more powerful spell is already active | Ein mächtigerer Zauber ist bereits aktiv. | PW:S at a stronger PW:S |
| SPELL_FAILED_NOTHING_TO_DISPEL | Nothing to dispel | Es gibt nichts zu bannen | Dispel Magic, Abolish Disease |
| SPELL_FAILED_UNIT_NOT_INFRONT | Target needs to be in front of you. | Ziel muss sich vor Euch befinden. | Penance at the boss behind her |
| SPELL_FAILED_BAD_TARGETS | Invalid target | Ungültiges Ziel | the server's other target refusals |
| SPELL_FAILED_OUT_OF_RANGE | Out of range | Außer Reichweite | the client's range test |
| SPELL_FAILED_NOT_READY | Not yet recovered | Noch nicht erholt | a cooldown or the GCD |
| ERR_OUT_OF_MANA | Not enough mana | Nicht genug Mana | her mana |

**Files:**
- Modify: `src/training/actionBar.ts`, `tests/training-hud-bar.test.ts`

- [ ] **Step 1: Write the failing tests** (in `tests/training-hud-bar.test.ts`):

```ts
const PRIEST_KEYED = [48066, 53007, 48113, 48071, 48120, 48072, 48068, 48063, 64843, 33206, 10060, 14751];

test("the priest's bar is her kit, every spell once, in the spec's order (l.589–591), twelve on keys", () => {
  const bar = barOf("priest:healer");
  assert.deepEqual([...bar.spells].sort((a, b) => a - b), [...KITS["priest:healer"]!].sort((a, b) => a - b));
  assert.equal(new Set(bar.spells).size, bar.spells.length);
  assert.deepEqual(bar.spells.slice(0, BAR_KEYS.length), PRIEST_KEYED);
  assert.deepEqual(bar.spells.slice(BAR_KEYS.length), [64901, 988, 552, 48173, 48168]);
});

test("her auras are client spells; every raid-list spell is loaded (a bar spell or a bar aura)", () => {
  const bar = barOf("priest:healer");
  assert.deepEqual([...bar.auras], [59891, 6788, 48111, 47930, 47753]);
  for (const id of bar.auras) assert.equal(isServerOnlySpell(id), false, String(id));
  assert.deepEqual(bar.raid!.map((r) => [r.spell, r.anyCaster ?? false]),
    [[48066, false], [6788, true], [48111, false], [48068, false], [47930, false], [47753, false], [33206, false], [10060, false]]);
  for (const r of bar.raid!) assert.ok(bar.spells.includes(r.spell) || bar.auras.includes(r.spell), String(r.spell));
});

test("a press sends no unit exactly when the runner drops the unit, over her bar too (clientMask 0 ⟺ !takesUnitTarget)", () => {
  for (const id of barOf("priest:healer").spells) assert.equal(clientMask(spellInfo(id)) === 0, !takesUnitTarget(spellInfo(id)), String(id));
});

test("her errors: dispel is NOTHING_TO_DISPEL; Penance's target BAD_TARGETS unless the event names UNIT_NOT_INFRONT", () => {
  assert.equal(serverError("dispel", 988), "SPELL_FAILED_NOTHING_TO_DISPEL");
  assert.equal(serverError("dispel", 552), "SPELL_FAILED_NOTHING_TO_DISPEL");
  assert.equal(serverError("target", 53007), "SPELL_FAILED_BAD_TARGETS");
  assert.equal(serverError("target", 53007, "SPELL_FAILED_UNIT_NOT_INFRONT"), "SPELL_FAILED_UNIT_NOT_INFRONT");
});

test("every key the priest's HUD can show is in GlobalStrings.lua in both locales, with the texts read on 7 Dec 2026", withClient, async () => {
  const want = {
    enGB: { SPELL_FAILED_TARGET_AURASTATE: "You can't do that yet", SPELL_FAILED_AURA_BOUNCED: "A more powerful spell is already active",
      SPELL_FAILED_NOTHING_TO_DISPEL: "Nothing to dispel", SPELL_FAILED_UNIT_NOT_INFRONT: "Target needs to be in front of you." },
    deDE: { SPELL_FAILED_TARGET_AURASTATE: "Das könnt Ihr noch nicht.", SPELL_FAILED_AURA_BOUNCED: "Ein mächtigerer Zauber ist bereits aktiv.",
      SPELL_FAILED_NOTHING_TO_DISPEL: "Es gibt nichts zu bannen", SPELL_FAILED_UNIT_NOT_INFRONT: "Ziel muss sich vor Euch befinden." },
  } as const;
  for (const locale of ["enGB", "deDE"] as const) {
    const chain = await ClientArchives.open(CLIENT_DIR, locale);
    try {
      const strings = parseGlobalStrings(new TextDecoder().decode(chain.read("Interface\\FrameXML\\GlobalStrings.lua")));
      for (const [key, text] of Object.entries(want[locale])) assert.equal(errorText(strings, key), text, `${locale} ${key}`);
    } finally { chain.close(); }
  }
});

test("buttonStates over her bar with the boss selected: 17 states; Binding Heal usable and not far; Penance far beyond 30 yd only", () => {
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook: SAURFANG, controlled: "healers", controlledClass: "priest" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  run(world, 25000, systems);
  const bar = barOf("priest:healer");
  const at = (d: number) => {
    me.pos = { x: boss.pos.x + Math.cos(boss.facing) * d, y: boss.pos.y + Math.sin(boss.facing) * d };
    me.facing = Math.atan2(boss.pos.y - me.pos.y, boss.pos.x - me.pos.x);
    me.target = boss.id;
    return buttonStates(world, me, bar, world.time);
  };
  const near = at(20);
  assert.equal(near.length, 17);
  const binding = near[bar.spells.indexOf(48120)]!, penance = () => bar.spells.indexOf(53007);
  assert.equal(binding.unusable, false);
  assert.equal(binding.far, false);
  assert.equal(near[penance()]!.far, false);
  assert.equal(at(35)[penance()]!.far, true, "35 yd: beyond the hostile 30, within the friendly 40");
});
```

  `SAURFANG` is the playbook read as in tests/engine-human-priest.test.ts (`server/playbooks/saurfang.json`); add the imports
  (`buildScenario`, `run`, `inWorld`, `buttonStates`) the file lacks. Binding Heal is not far at the boss because the client measures it
  at the unit the press would use (actionBar.ts buttonStates, clientTargets.ts impliedTarget); if the code measures it at the boss and
  says far, follow the code and report it (the bar's range row of the S3c2 head in clientInput.ts).
- [ ] **Step 2: Run them to see them fail** (`barOf("priest:healer")` throws).
- [ ] **Step 3: Build it.**
  - `ActionBar` gains `raid?: readonly RaidAura[]` and the type:

```ts
/**
 * An aura the raid frames show for a spec (S7c2): the human's own, or any caster's with `anyCaster` (Weakened Soul: another priest's
 * blocks her shield too, SI l.1860). Without a `raid` list the frames show the human's own HoTs (S3c2, raidFrames.ts ownHots).
 */
export interface RaidAura { spell: number; anyCaster?: true }
```

  - `ACTION_BARS["priest:healer"]`:

```ts
  "priest:healer": {
    spells: [48066, 53007, 48113, 48071, 48120, 48072, 48068, 48063, 64843, 33206, 10060, 14751, 64901, 988, 552, 48173, 48168],
    auras: [59891, 6788, 48111, 47930, 47753],
    raid: [{ spell: 48066 }, { spell: 6788, anyCaster: true }, { spell: 48111 }, { spell: 48068 }, { spell: 47930 }, { spell: 47753 },
      { spell: 33206 }, { spell: 10060 }],
  },
```

  - The head comment of ACTION_BARS gains the priest's paragraph with the two tables above (layout; auras; raid list), and the note that
    Binding Heal has no self-cast (EXCLUDE_CASTER, clientInput.ts S7c2 Task 1).
- [ ] **Step 4: Run** the tests, `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

---

### Task 5: The raid frames: shields with their absorb, Weakened Soul, PoM's charges

**Our look** (decision 7, our own HUD; [Fable, 6 Dec 2026, Q13]; Question 3): S3c2's icons with the whole seconds left at the bottom right;
at the top left, for an aura with a SCHOOL_ABSORB effect (PW:S, Divine Aegis), the absorb it holds now as a whole number (mods.ts heldAmount,
counted down by absorb.ts), shown while above 0; for any other aura the count auraCount gives (Prayer of Mending's charges, Grace's stacks),
shown above 1 as FrameXML does. The 3.3.5a SMSG_AURA_UPDATE carries no absorb: the number is ours, recorded in BROWSER-TEXT.md.

**Files:**
- Modify: `src/training/raidFrames.ts`, `src/training/Hud.ts`
- Test: `tests/training-raid-frames.test.ts` (extend)

- [ ] **Step 1: Write the failing tests:**

```ts
import { raidAuras, absorbLeft } from "../src/training/raidFrames.ts";
import { barOf } from "../src/training/actionBar.ts";
import { priestLab, heldOf } from "./priest-helpers.ts";

const PW_SHIELD = 48066, WEAKENED_SOUL = 6788, POM_AURA = 48111, GRACE = 47930, RENEW = 48068, DIVINE_AEGIS = 47753;

test("her PW:S shows the absorb it holds now; Weakened Soul from any caster; Renew without a number; in the raid list's order", () => {
  const { world, priest, model, tank, systems } = priestLab((w, u, at) => (at === 0 ? { spell: PW_SHIELD, target: model.id } : null), { enable: true });
  run(world, 100, systems);
  heldOf(model, PW_SHIELD, priest)!.amounts = { 0: 1234 };
  model.auras.push({ spell: RENEW, until: world.time + 9000, source: priest.id });
  const views = raidAuras(model, priest.id, world.time, barOf("priest:healer"));
  assert.deepEqual(views.map((v) => [v.spell, v.text]), [[PW_SHIELD, "1234"], [WEAKENED_SOUL, ""], [RENEW, ""]]);
  tank.auras.push({ spell: WEAKENED_SOUL, until: world.time + 5000, source: tank.id });
  assert.deepEqual(raidAuras(tank, priest.id, world.time, barOf("priest:healer")).map((v) => v.spell), [WEAKENED_SOUL]);
});

test("Prayer of Mending shows its charges, Grace its stacks, each above 1 only; an ended aura is not shown", () => {
  const { world, priest, model } = priestLab();
  model.auras.push({ spell: POM_AURA, until: world.time + 30000, source: priest.id, charges: 4 },
    { spell: GRACE, until: world.time + 15000, source: priest.id, stacks: 1 });
  assert.deepEqual(raidAuras(model, priest.id, world.time, barOf("priest:healer")).map((v) => [v.spell, v.text]), [[POM_AURA, "4"], [GRACE, ""]]);
  model.auras.find((a) => a.spell === GRACE)!.stacks = 3;
  assert.equal(raidAuras(model, priest.id, world.time, barOf("priest:healer")).find((v) => v.spell === GRACE)!.text, "3");
  assert.deepEqual(raidAuras(model, priest.id, world.time + 30000, barOf("priest:healer")), []);
});

test("another priest's PW:S is not shown (only Weakened Soul is any caster's); Divine Aegis shows its absorb", () => {
  const { world, priest, model } = priestLab();
  model.auras.push({ spell: PW_SHIELD, until: world.time + 30000, source: 999, amounts: { 0: 500 } },
    { spell: DIVINE_AEGIS, until: world.time + 12000, source: priest.id, amounts: { 0: 2500 } });
  assert.deepEqual(raidAuras(model, priest.id, world.time, barOf("priest:healer")).map((v) => [v.spell, v.text]), [[DIVINE_AEGIS, "2500"]]);
  assert.equal(absorbLeft(model.auras.find((a) => a.spell === DIVINE_AEGIS)!), 2500);
  assert.equal(absorbLeft({ spell: RENEW, until: 1, source: priest.id }), null);
});

test("without a raid list (the druid) the frames show his own HoTs as before, stacks above 1", () => {
  const { world, druid, tank, systems } = druidLab(threeLifeblooms(), { enable: true });
  run(world, 6000, systems);
  const views = raidAuras(tank, druid.id, world.time, barOf("druid:healer"));
  assert.deepEqual(views.map((v) => [v.spell, v.text]), ownHots(tank, druid.id, world.time, barOf("druid:healer").spells).map((h) => [h.spell, h.stacks > 1 ? String(h.stacks) : ""]));
});
```

  If the Aura type names `amounts` differently or needs another field to be pushed (types.ts Aura), follow it and say so.
- [ ] **Step 2: Run them to see them fail** (`raidAuras` is not exported).
- [ ] **Step 3: Build it.**
  - `raidFrames.ts` (its head comment gains "S7c2: a spec's raid list, ActionBar.raid"):

```ts
import type { Aura, Unit } from "../engine/types.ts";
import { EFFECT, recordOf } from "../engine/spells/data.ts";
import { heldAmount } from "../engine/spells/mods.ts";
import { auraCount } from "./unitFrames.ts";
import type { ActionBar } from "./actionBar.ts";

/** SPELL_AURA_SCHOOL_ABSORB (SpellAuraDefines.h): Power Word: Shield's and Divine Aegis' effect 0. */
const SCHOOL_ABSORB = 69;

/** An aura on a raid frame: its spell, the ms left, and the text at its icon's top left ("" for none). */
export interface RaidAuraView { spell: number; left: number; text: string }

/**
 * The absorb an aura holds now: the sum of its SCHOOL_ABSORB effects' amounts as absorb.ts counts them down (mods.ts heldAmount); null for
 * an aura without one. An aura without a record is an error naming it.
 */
export function absorbLeft(aura: Aura): number | null {
  const record = recordOf(aura.spell);
  if (!record) throw new Error(`aura ${aura.spell}: no spell record in characters.json; the raid frame cannot tell whether it absorbs`);
  const effects = record.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && e.aura === SCHOOL_ABSORB);
  return effects.length ? effects.reduce((sum, e) => sum + heldAmount(aura, e), 0) : null;
}

/**
 * A member's auras as the human's raid frame shows them (S7c2): with `bar.raid`, its listed auras in its order, the human's own unless the
 * entry says `anyCaster`, still running at `at`; the text is the absorb left for an absorb (while above 0) [Fable, 6 Dec 2026, Q13], else
 * the count (unitFrames.ts auraCount: stacks or charges) above 1. Without `bar.raid`, his own HoTs (ownHots, S3c2), their stacks above 1.
 */
export function raidAuras(member: Unit, me: number, at: number, bar: ActionBar): RaidAuraView[] {
  if (!bar.raid) return ownHots(member, me, at, bar.spells).map((h) => ({ spell: h.spell, left: h.left, text: h.stacks > 1 ? String(h.stacks) : "" }));
  const out: RaidAuraView[] = [];
  for (const entry of bar.raid) {
    const aura = member.auras.find((a) => a.spell === entry.spell && a.until > at && (entry.anyCaster === true || a.source === me));
    if (!aura) continue;
    const absorb = absorbLeft(aura);
    const count = auraCount(aura);
    const text = absorb !== null ? (absorb > 0 ? String(Math.trunc(absorb)) : "") : count > 1 ? String(count) : "";
    out.push({ spell: aura.spell, left: aura.until - at, text });
  }
  return out;
}
```

  - `Hud.ts`:
    - the raid loop calls `this.#hots(box, raidAuras(m, me.id, world.time, this.#bar))`; `#hots` takes `RaidAuraView[]` and writes
      `hot.text` into the `<b>`; its comment names raidAuras;
    - the row's width follows the list: the raid element gets `style.setProperty("--icons", String(bar.raid?.length ?? 4))` and the CSS
      becomes `#hud .raid.hots-on .member { width: calc(152px + var(--icons) * 22px); }`, `> span { right: calc(var(--icons) * 22px +
      6px); }`, `.mark { right: calc(var(--icons) * 22px + 36px); }` (240 px, 94 px and 124 px for the druid's 4, as today);
    - `#hud .member .hot > b` gains `white-space: nowrap;` (a four-digit absorb overlaps the icon's top, ours).
- [ ] **Step 4: Run** the tests, `node --test tests/engine-human-druid.test.ts`, `npm test`, `npx tsc --noEmit -p .`,
  `node tools/golden.ts` (identical).

---

### Task 6: The start page and the words

**Files:**
- Modify: `src/training/main.ts` (the preset and its comment), `src/training/StartPage.ts` (the `cls` comment names the priest),
  `docs/BROWSER-TEXT.md`

- [ ] **Step 1: Build it:** `preset("healers", "priest", 5, 0, "HEALER", "#ffffff", true)` after the druid's (ChrClasses 5, TalentTab order
  0 Discipline; RAID_CLASS_COLORS PRIEST 1.0, 1.0, 1.0); main.ts's comment: "the healers' priest (the Discipline Priest, Stalorent) since
  S7c2". The address carries `&slot=healers&cls=priest`. No new labels of our own: the line is TalentTab "Discipline" / "Disziplin" and
  ChrClasses "Priest" / "Priester" with GlobalStrings HEALER "Healer" / "Heiler".
- [ ] **Step 2: BROWSER-TEXT.md:**
  - the start page's row: "Since S7c2 the healers' priest (`Discipline – Priest` / `Disziplin – Priester`, GlobalStrings HEALER) is
    playable and its address carries `&slot=healers&cls=priest`";
  - a row for the priest's HUD (S7c2): none of our own words; the bar's names from Spell.dbc (enGB and deDE as read 7 Dec 2026: Power Word:
    Shield / Machtwort: Schild, Penance / Sühne, Prayer of Mending / Gebet der Besserung, Flash Heal / Blitzheilung, Binding Heal /
    Verbindende Heilung, Prayer of Healing / Gebet der Heilung, Renew / Erneuerung, Greater Heal / Große Heilung, Divine Hymn /
    Gotteshymne, Pain Suppression / Schmerzunterdrückung, Power Infusion / Seele der Macht, Inner Focus / Innerer Fokus, Hymn of Hope /
    Hymne der Hoffnung, Dispel Magic / Magiebannung, Abolish Disease / Krankheit aufheben, Desperate Prayer / Verzweifeltes Gebet, Inner
    Fire / Inneres Feuer; the auras Weakened Soul / Geschwächte Seele, Grace / Barmherzigkeit, Divine Aegis / Göttliche Aegis, Borrowed Time
    / Zeit schinden); the keys the client's; the raid frames' absorb left as a number (ours, [Fable, Q13]) and counts above 1; the error
    keys of Task 4's table with both texts.
- [ ] **Step 3: Check:** `npm test`, `npx tsc --noEmit -p .`, `node tools/golden.ts` (identical).

---

### Task 7: Open points, gates, the night report

- [ ] **Step 1:** "Open points S7c2 adds" in `runner.ts` above `checkKit`:
  - the refusal's SpellCastResult is named at the exclude-aura checks and by a script's ScriptRefusal; every other word keeps the HUD's
    mapping (SERVER_ERROR), so a dead target still reads BAD_TARGETS where the server says TARGETS_DEAD (SI l.1807; the client refuses a
    dead target first, row (g));
  - Binding Heal has no self-cast (EXCLUDE_CASTER; the spec differed, the binary wins);
  - 0x72aaf0 in the usable test is not traced;
  - the raid frames' absorb number is ours (the server sends none); the list is the spec's plus Pain Suppression and Power Infusion
    (Question 4); another priest's shield is not shown;
  - the bar's layout is the spec's list (Question 2); Renew and Greater Heal on keys while the cures are clicked.
  - Remove S7a2's line "Penance out of the front is refused as "target" …; the HUD's own text is S7c2's" and the PW:S "aura" note: now
    built.
- [ ] **Step 2: Gates:** `npm test` (the known todo allowed), `npx tsc --noEmit -p .`, `node tools/golden.ts` (Task 0's line),
  `node tools/parity-mutants.ts --suite dk|druid|buffs|paladin|priest` (each exit 0).
- [ ] **Step 3:** the S7c2 entry in `docs/NIGHT-REPORT.md`: what was built, where the code differed from the plan, Fable's decisions used,
  open points, what was not verified, the checks, and a "Gaps" section in the ledger's form (this plan's "Gaps", updated). The two GAPS.md
  lines this stage closes are named for the controller: "The human priest (…) — not modelled — S7c2" and "PW:S's two refusals share
  "aura"; Penance out of the front reads "target" — simplified — actionBar.ts serverError (S7c2)".

---

### Task 8: Browser checks, deDE then enGB (the controller runs them)

Use the running preview servers `web` (5174) and `gateway`. Drive the pages headless with the scratchpad's `shoot.mjs` (steps `wait`, `js`,
`eval`, `key`, `down`/`up`, `clickel`, `click`, `shot`), reading the world through `window.training`. No dev-server restart; nothing
saved. Screenshots go to the scratchpad's `s7c2shots\`.

- [ ] **Step 1: The start page:** `training.html?locale=deDE&boss=saurfang`. Expected: a character button "Disziplin – Priester" with the
  role "Heiler", selectable (not "bald"); "Wiederherstellung – Druide" still there; Start leads to an address with
  `&slot=healers&cls=priest`. Then `locale=enGB`: "Discipline – Priest", "Healer".
- [ ] **Step 2: The training page as the healer:** `training.html?locale=deDE&boss=saurfang&start=pull&mode=10n&slot=healers&cls=priest&seed=7`.
  Expected, each with a screenshot:
  - the bar: keys 1–= in Task 4's order with Spell.dbc's icons and names (titles), the clicked row of five; no console error;
  - the player frame: mana as numbers; Inneres Feuer with 32 at its top left;
  - **shields on the raid frames:** Teresa selected (a raid frame click), key 1: on her row Machtwort: Schild with its absorb as a number and
    its seconds, and Geschwächte Seele;
  - **Weakened Soul blocks a second PW:S:** key 1 again after the GCD: the error line "Das könnt Ihr noch nicht." (the button is dimmed
    while she is selected);
  - **Prayer of Mending bouncing:** after the pull, Valdris selected, key 3: Gebet der Besserung on his row with "5" (its
    charges), then on another row with "4" after he is hit;
  - **Penance's three heals:** a hurt member selected, key 2: three heals of 52985 on that member 1 s apart (`window.training` events),
    then the button's sweep of 7.6 s;
  - **Penance at the boss:** the boss selected, in front within 30 yd, key 2: three damage ticks 53000 at the boss; with her back to him:
    "Ziel muss sich vor Euch befinden."; beyond 30 yd: "Außer Reichweite";
  - **Dispel Magic at the boss** (clicked): "Es gibt nichts zu bannen";
  - **Binding Heal with the boss selected** (key 5): the targeting cursor; a raid frame click on Teresa heals her and Stalorent;
  - **Rapture's mana when a shield breaks:** PW:S on Valdris after the pull: when it is gone by the boss's hits, her mana rises by 2.5 % of
    its maximum at that moment (a power event 47755 from her to her);
  - **Pain Suppression from the bar** (key 0) with Valdris selected: Schmerzunterdrückung on his row with its seconds; Power Infusion (key
    -) with Almaamanar selected: Seele der Macht on his row.
  Then the same in enGB: "You can't do that yet", "Target needs to be in front of you.", "Out of range", "Nothing to dispel", and the
  names in English.
- [ ] **Step 3:** `node tools/check-text.ts` in both locales (it drives the reference client; it needs the client page open with
  `?autologin` and the AzerothCore containers). If they are not running, say so: "not verified".
- [ ] **Step 4:** append what was seen, each screenshot and what it proves, and what was not verified to the S7c2 entry.

---

## What stays open after S7c2

- Mouseover casting, the Alt self-cast modifier, an options page for the CVars (S3c2's).
- Pre-pull casts for every class (spec l.63–64); the Shadowfiend unless S7c1's mana test needed it.
- "Weakened Soul down" with a second priest in the raid (S7c1, Fable's answer 4).
- The open points of S7a1, S7a2, S7b and S7c1 that stay open against Rising Gods.

## Self-review against the spec

- **HUMAN_SPECS `priest:healer`:** Task 3. **The start page:** Task 6 (`&slot=healers&cls=priest`, through `controlledClass`).
- **The bar** with the spec's spells and order, its labels recorded: Tasks 4, 6.
- **The frames:** mana numbers (Task 3's view test; Hud.ts #power is the druid's and the paladin's); the raid frames' PW:S with the absorb
  number, Weakened Soul from anyone, PoM's charges, Renew, Grace's stacks, Divine Aegis with time left (Task 5); the player frame's Inner
  Fire charges, Borrowed Time, Inner Focus, Power Infusion (Task 4's auras and the bar spells, drawn by S6c2's frameAuras).
- **Targeting:** the friendly spells through autoSelfCast (Task 3), Binding Heal by the binary (Task 1, "Code differs" item 1); Penance and
  Dispel Magic at the hostile selection from Wow.exe with the addresses (Task 1, Task 3); the self spells without a unit (Task 1).
- **The client's press rules:** Task 1; none new beyond the table rows.
- **The error texts** from GlobalStrings, enGB and deDE: TARGET_AURASTATE, AURA_BOUNCED, NOTHING_TO_DISPEL, UNIT_NOT_INFRONT, BAD_TARGETS
  (Tasks 2, 4).
- **The browser checks,** deDE then enGB, and check-text: Task 8.
- **Golden:** identical in every task; no declared step.
- **Types:** `RefusalDetail`, `ScriptRefusal`, `RaidAura`, `RaidAuraView`, `raidAuras`, `absorbLeft`, `serverError(reason, spell, result?)`
  are defined in Tasks 2, 4, 5 and used with those names in Tasks 3–5 and 8.

---

## Questions for Fable

Each with a recommendation; the plan follows the recommendation until Fable answers.

1. **Where the SpellCastResult of a refusal is decided.** The S7a1 handover suggested that the HUD re-run the script's CheckCast when it
   shows the text. That reads the world one step later than the refusal and needs the press's target, which castFailed does not carry.
   **Recommendation:** decide it at its source, as AzerothCore does: planCast names the result at the two exclude-aura checks and takes a
   script's named result (ScriptRefusal), passed out through an optional RefusalDetail that only the client's request path asks for;
   castFailed carries it (SMSG_CAST_FAILED carries the SpellCastResult). The refusal words, the bots' decisions and golden do not change;
   the HUD's SERVER_ERROR keeps every other mapping ([Fable, 30 Nov 2026, decision 3] stands). Task 2.
2. **The bar's layout.** The spec's list (l.589–591) puts Renew and Greater Heal (both `off` in the rotation) on keys 7 and 8, and Hymn of
   Hope, Dispel Magic, Abolish Disease, Desperate Prayer and Inner Fire on the clicked row; the druid's precedent was the rotation's
   first-entry order, which would put Pain Suppression and Desperate Prayer on keys 1 and 2. **Recommendation:** the spec's list as
   written (approved 6 Dec 2026): it puts the guide's frequent casts first; the owner can bind the rest later. Task 4.
3. **The absorb number's form.** **Recommendation:** the whole absorb left (no rounding to thousands, no decimal sign, so no locale form),
   at the icon's top left, for every SCHOOL_ABSORB aura on her raid list (PW:S and Divine Aegis), shown while above 0; the target and
   player frames keep S6c2's counts. Task 5.
4. **Pain Suppression and Power Infusion on the raid frames.** The spec's raid list omits them; S7a2's handover gave the raid-frame display
   of Power Infusion on a model to S7c2 (it is held and inert there). **Recommendation:** show both, her own, with their seconds: the
   human then sees whom she gave them to. Task 4's list, Task 5.

---

## Gaps

In the ledger's form: kind — where it would be added — source.

- **Mouseover casting and the Alt self-cast modifier** — not modelled — clientInput.ts, inputs.ts — S3c2 [Owner, 30 Nov 2026: later].
- **0x72aaf0, the usable test's exception after an aura-spell check** (expected a held SPELL_AURA_ABILITY_IGNORE_AURASTATE) — not traced —
  clientInput.ts head, actionBar.ts buttonState — Wow.exe 0x80b5d0 (0x80ba9f–0x80babe).
- **A dead target's SPELL_FAILED_TARGETS_DEAD** reads BAD_TARGETS — known wrong, unreachable by the human's presses (the client refuses a
  dead target first, row (g)) — castable.ts planCast with a RefusalDetail — SI l.1807.
- **FacingCasterFlags in CheckRange** (Penance's damage channel 53003 has facing 1) — not modelled — castable.ts / cast.ts inRange — S
  l.7406. Redundant behind spell_pri_penance's own arc test (PRI l.645) except within the boundary radius, which the script's isInFront does
  not exempt.
- **The raid frames' absorb number** — simplified (ours; the 3.3.5a client receives no absorb) — raidFrames.ts — [Fable, 6 Dec 2026, Q13].
- **Another priest's PW:S, Renew or PoM on the raid frames** — not shown (only Weakened Soul is any caster's) — actionBar.ts ACTION_BARS raid
  list — ours.
- **The bar's layout** (Renew and Greater Heal keyed, the cures clicked) — owner decision pending (the spec's list, Question 2) —
  actionBar.ts.
- **The client's local power and reagent tests before its range test** (0x8091d0, 0x8093d0) — not modelled (the server refuses after the
  packet) — clientInput.ts — the S3c2 head's "Unproven".

## Fable's answers (6 Dec 2026)

These override the recommendations above where they differ.

- **Q1: yes.** The engine decides the result at its source and the stream carries it; the HUD only maps it to the GlobalStrings
  text. `RefusalDetail` and `ScriptRefusal` stay plain serialisable data (the stream is also the log and the replay).
- **Q2: one change.** Dispel Magic and Abolish Disease go on keys; Renew and Greater Heal are clicked. The rotation has both cures
  as high-priority entries and Renew and Greater Heal switched off, and a human healer needs the cures under a finger in
  Deathwhisper. This keeps the earlier rule: keys follow the rotation's priority, the rest is clicked. The other keys stay in the
  spec's order.
- **Q3: yes.** The whole absorb left, at the icon's top left, for PW:S and Divine Aegis while above 0, each on its own icon.
  BROWSER-TEXT records it as our own display.
- **Q4: yes.** Both are shown, her own, with seconds left.
- **Binding Heal:** follow the binary (targeting is client-side behaviour); correct the spec's line and cite 0x80bda9–0x80bdc8 in
  the code comment.
