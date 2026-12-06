# Discipline Priest S7b (the priest against the AzerothCore reference server) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

## Fable's answers (6 Dec 2026)

The six questions of the first draft, each as put and with Fable's answer. The tasks below follow the answers.

1. **The shield breaker.** The spec names "an attacking level 83 NPC". 32854 hits for about 290 a swing, so one PW:S (about
   6 500 with Paritypri's 2608 spell power) needs about 20 swings, and Rapture's 12 s cooldown would never be the limit.
   **Answer: as recommended.** Risen Reavers 28242 (level 80 elite, DamageModifier 5, no AI or script; S6b's undead capture used
   them) break the shields. For "two shields broken by one hit", a spawned creature casts one area spell with
   `.cast self <id> triggered` (CC l.162–185), the spell picked by Task 9 Step 1's criteria and recorded.
   - **Caveat:** a level-80 attacker rarely crits a level-80 player, so Focused Will may get few samples. The n is reported in the
     comparison (14p) and in the night report.
   - (Tasks 6, 9, 14, 19.)
2. **Rapture's rage and energy are not built** (S7a1: 63653 and 63655 are an error where reached). **Answer: as recommended.** The
   captures keep PW:S off the warrior and the rogue bots. PW:S's cast threat is read from shields on Paritypri herself while she is
   on the NPCs' lists. Rage and energy are named under "not verified". (Tasks 5, 8, 9.)
3. **Restoring the shared state.** **Answer: as recommended, with two conditions.** Each capture records what it changes:
   - Paritypri's spot, auras, learned spells and group;
   - the bots' strategies (`playerbots_db_store`) and their spells (`character_spell`), read select-only;
   - the temporary creatures.
   `restore` puts all of it back and checks it with the same selects. The kit spells the setup learns are unlearned again.
   - **Condition 1:** the recorded state is written to disk before the first change, so `restore` works after a crashed capture.
   - **Condition 2:** `restore` is safe to run twice.
   - S6b left its bot priest without 48066, 47515, 47788 and 33206: parity-paladin.ts `done` (l.999–1012) never learns them back.
     Task 7 learns them back on that bot if the select finds them missing (as written).
   - (Tasks 6, 7, 11.)
4. **A lock for the shared reference server.** **Answer: build it.** A lock file `wotlk-reference.lock` in the OS temp folder
   (`tools/parity-lock.ts`). `setup` takes it with the worktree and the task and refuses while another worktree holds it; `restore`
   releases it.
   - Task 4 is committed to main on its own, before any live task, so frost-dk gets it with its next merge. The implementer stages
     Task 4 alone and stops for the controller's commit before Task 6.
   - A stale lock is never taken over automatically: the tool names the holder and stops, and the lock is released by hand.
   - (Tasks 4, 6.)
5. **What the reachable n cannot show.** Two rules are invisible at the n a capture can reach:
   - Renewed Hope's +4 % on Flash Heal. 57472's class mask leaves Flash Heal out, so AzerothCore gives none (S7a1).
   - Improved Flash Heal's +10 % at or below 50 %, inert as AzerothCore is written.
   **Answer: the `flash50` segment, with two conditions so the band tests one thing.** About 400 Flash Heals at members below 50 %,
   under `.cheat power` (CH l.39; the segment's mana is not compared). At that n σ is about 2.2 points, so a 10-point difference is
   about 4.5 σ: coarse.
   - **Condition 1:** no Weakened Soul on the `flash50` targets (Renewed Hope's case cannot mix in).
   - **Condition 2:** no Inner Focus during the segment (its +25 % cannot mix in).
   - Renewed Hope's +4 % band on Greater Heal and Penance at Weakened Soul targets stays a recorded coarse check (it cannot fail at
     this n). Flash Heal's exclusion is checked by the class mask in `tests/engine-pri-heals.test.ts`.
   - Both are recorded as coarse in the night report. (Tasks 5, 6, 8, 16.)
6. **Hymn of Hope's mana spread.** `.modify mana` sets the maximum too (CMOD l.163–164), which would break every percentage.
   **Answer: as recommended.** The mana users spend their own mana. Each attacks an NPC for a different time (`co -passive`,
   `attack`, then `co +passive`, `stay`), and their mana is read from the update values.
   - The gaps between the members' mana percentages are more than ten points, so regeneration during the channel cannot swap the
     three lowest. (Task 10.)

**Further corrections from the same review:**
- Task 9 Step 1: if no area spell fits and `window` falls back to two Reavers, the report says exactly that the 500 ms window was not
  verified by one damage source.
- Task 18 Step 3: if a generic fix moves golden, the task stops and the implementer reports the first differing event as
  NEEDS_CONTEXT.
- Task 18 Step 4: the points already open against Rising Gods (44416, Improved Flash Heal's crit part) stay open even when the
  reference agrees with AzerothCore.
- The spec's Borrowed Time text is corrected: an instant does not consume Borrowed Time (SAE l.1249–1253), which matches the guide
  [Fable, 6 Dec 2026, S7b review].

---

**Goal:** The Discipline Priest of S7a checked against the AzerothCore reference server. Paritypri, the priest's reference
character (Stalorent's race, premade and gear; made in S7a1 Task 1), heals a raid of player bots through the reference client's
real cast path, shields members that NPCs break, uses her cooldowns and cures. A tool stores what the server sent. Tests replay the
logged events through the engine's own code and compare:
- **exactly:**
  - every heal and tick with its crit and overheal;
  - PW:S's amount (Borrowed Time's +40 %) and its two refusals;
  - Weakened Soul;
  - Divine Aegis's amount, stacking and cap;
  - the absorb order and countdown;
  - Rapture's mana, cooldown and window;
  - Prayer of Mending's jumps and charges;
  - Borrowed Time's consumption;
  - Penance's three heals and their timing;
  - Divine Hymn's and Hymn of Hope's targets;
  - the mana;
  - the cooldowns;
  - healing threat, PW:S's cast threat and PoM's threat;
  - Pain Suppression's −40 % and its threat (44416 inert);
  - Renewed Hope's timing;
  - Inner Fire's charges and Focused Will;
  - the cures;
- **coarsely, in 4.5 σ bands** (the owner's rule): the crit rate, Renewed Hope's +4 %, Improved Flash Heal's crit part, the T10
  2P's 33 %, Althor's Abacus' 30 % and Purified Lunar Dust's 10 %.

Deliberate engine errors must fail these tests (`tools/parity-mutants.ts --suite priest`).

It also settles what S7a left to S7b. The sources are the night report "Discipline Priest S7a1" and "S7a2", runner.ts "Open points
S7a1 and S7a2 add", and the S7a2 plan's handover:
- Borrowed Time is not consumed by an instant (SAE l.1249–1253), against the spec's reading. Also checked with a non-magic instant
  (Inner Focus, and the wand's Shoot).
- Renewed Hope's crit is not Flash Heal's (57472's class mask): coarse [Fable, 6 Dec 2026, S7b Q5].
- Penance's timing: the gap between 53007's go, 52988's channel and the first 52985 heal. Its cooldown: 7600 ms as built, against
  the spec's 8000.
- Prayer of Mending's 33110 with Twin Disciplines twice (PRI l.788–806 with SIC's mask): AzerothCore as written.
- Divine Hymn's three targets; Hymn of Hope's mana (the +20 % before the 3 %, the cut at the end).
- Pain Suppression's 44416, inert as built (SA l.242–282) [Fable, 6 Dec 2026, Q1]: the tank's threat at the application.
- Inner Focus's cooldown from its event (SA l.490–530, P l.11309–11320) with Aspiration's −20 %.
- 56160's and 70772's numbers. They have no spell_bonus_data, so heal.ts uses its fallback (U l.9414–9452).
- Paritypri's wand gap: `tools/parity-character.ts setup` did not equip 50033 and did not throw (Task 1).

**Architecture:**
- **No engine change before the captures.** S7a built the priest; S7b reads it. The one tool fix before the captures is the
  wand gap (Task 1). Engine fixes come only from findings (Task 18), each at its source with the AzerothCore line, and golden stays
  identical: S7b changes no fight, because Stalorent stays on the model until S7c1.
- **Decoders** (Task 2) in `tools/parity-spells-decode.ts`. New: MSG_CHANNEL_START and MSG_CHANNEL_UPDATE (Penance's and the
  hymns' channels), SMSG_COOLDOWN_EVENT (Inner Focus), SMSG_SPELLDISPELLOG and SMSG_DISPEL_FAILED (the cures). The heal,
  periodic, energize, damage, aura, threat, update-value and cast-failed decoders exist; they get priest-shaped tests.
- **Folds** (Task 3) in `tools/parity-priest-folds.ts`: pure functions over decoded packets that turn the log into the things the
  spec compares.
  - `auraIntervals`: each aura's life per unit and slot, with its stacks or charges per update. This is Weakened Soul's, Borrowed
    Time's, PoM's, Grace's, Inner Fire's and the shields' decoder.
  - `absorbHits`: each damage log with an absorb, with the absorb auras held then and the removals of the same update.
  - `pomChains`: each Prayer of Mending from its cast through every jump: holder, charges, heal, next holder.
  - `channelRuns`: each channel's start, updates and end.
  - `cooldownMeasures`: each cooldown from the probes and the spell queue.
- **The tool** `tools/parity-priest.ts` (Tasks 5–6). It runs on the shared drive (`tools/parity-drive.ts`) and on S2b's and S3b's
  exports:
  - from `tools/parity-dk.ts`: `ServerClock`, `stampClocks`, `jsonable`, `guidText`, `goXyz`, `spawn`, `target`, `objects` and
    `position`;
  - from `tools/parity-druid.ts`: `KEPT`, `decodeDruidKept`, `GROUPS` and `hurtPlan`, read before reuse.
  It makes four captures of about 8–20 minutes each, `tests/fixtures/spells/paritypri-{raid,shields,cooldowns,cures}.json`, and
  a `restore` that puts the reference back.
- **The view** `tests/parity-priest-view.ts` (Task 12), after S6b's `PalView` and S3b's `DruidView` (no 1 ms replay, as S6b):
  - Paritypri's sheet from the buffs the log shows;
  - a unit per member with its group, power type, health, maximum and mana from the update values, its position from the round;
  - the auras of each moment;
  - each packet's server time.
  The exact tests call the engine's own functions per logged event on the units as the view holds them then (S1b2's method:
  `rollsGiving` finds the rolls a logged value implies). Ledgers replay what has a history: threat, mana, the absorbs held,
  Rapture's cooldown.

**Tech Stack:** TypeScript (Node 24, `node --test`). The reference client is the FrameXML browser client of tag
`full-client-2026-11-20`, run against the AzerothCore containers, mod-playerbots and mod-wotlk-training, through `tools/agent.ts`.

**Spec:** `docs/superpowers/specs/2026-12-06-disc-priest-s7-design.md`, section "S7b: parity with the reference server" (l.438–490;
build step 2), and every "S7b checks / confirms" in it (l.186–187, l.305–306, l.333). The pattern is S3b
(`2026-11-25-resto-druid-s3b.md`, a healer with a raid of bots) and S6b (`2026-12-06-prot-paladin-s6b.md`, the per-event view and
the mutant suite). It checks S7a1 and S7a2 (committed: 7384ed0, 9d37f7b).

---

## Rules for every task

- **AzerothCore's code wins.** Cite file and line. The abbreviations follow the spec (PRI, GEN, S, SE, SI, SIC, SA, SAE, U, GN, TM,
  PB, PBC, SP), all under `.pb-build/src/server`. Also:
  - P = game/Entities/Player/Player.cpp, PU = game/Entities/Player/PlayerUpdates.cpp;
  - CM = scripts/Commands/cs_misc.cpp, CC = scripts/Commands/cs_cast.cpp, CMOD = scripts/Commands/cs_modify.cpp,
    CH = scripts/Commands/cs_cheat.cpp;
  - SD = shared/SharedDefines.h;
  - MGT = `server/mod-wotlk-training/src/MarrowgarTraining.cpp`.
  Where this plan and the code differ, follow the code and report it.
- **Do not commit, do not push.** Stage only the files a task names. The controller commits the checked stage.
- **Golden:** `node tools/golden.ts` prints `all 36 runs identical` after every task that touches `src/`. S7b has no declared
  golden step. A finding's fix that changes golden means stop and report (Task 18).
  - Another agent changes `src/training/Gear.ts` and golden in parallel. If golden differs while S7b touched nothing in `src/`, the
    difference is not S7b's: stop, report, never `--write`.
- **Tests:** `npm test` (1984 pass, 2 skipped and 1 todo at S7a2's end; read the current numbers at the start), `npx tsc --noEmit -p .`.
- **Questions** go to Fable through the controller: report NEEDS_CONTEXT with the question and a recommendation. Never ask the
  owner.
- **The reference server is shared state** (owner, 6 Dec 2026; rules by Fable, "Parallel branches"):
  - captures, reference characters and playerbots.conf changes are serialized and restored;
  - `setup` takes the lock (Task 4) and `restore` releases it;
  - each live task's table "Server state" names what it changes and how `restore` puts it back;
  - a live task ends with `restore` and its check, also after a failure. A capture that throws is resumed or restored, never left.
  - **playerbots.conf is not changed by S7b.**
- **Live constraints (Tasks 7–11):**
  - **One browser tab** with the reference client: the preview servers `gateway` (run with `--test-login --agent`) and `web`. The
    controller keeps it open. Browser work runs in one worktree at a time.
  - **Never edit `src/` while a capture runs.** Tasks 1–6 are done and staged before Task 7.
  - **Never touch `.env`, `server/runtime/` or credentials, and never type or print a password.** Database reads run inside the
    container with its own variable (`docker exec … sh -c 'mysql -uroot -p"$MYSQL_ROOT_PASSWORD" …'`), `select` only. Config values
    are read by key (`readConfig`).
  - GM commands act only on Paritypri, her bots and the units she spawns.
    - `.aura`, `.unaura`, `.learn`, `.unlearn`, `.damage`, `.cooldown`, `.revive` and `.cast` act on the selection (CM l.651,
      l.722, l.1276–1302, l.3240–3270; CC l.116–216). The tool clears or sets the target before each.
    - `.aura` makes the holder its own caster (CM l.672, TryRefreshStackOrCreate(…, target, target)).
    - `.damage` is DealDamage without CalcAbsorbResist and without procs (CM l.3264). It never touches an absorb and never makes
      Prayer of Mending jump. Only NPC damage does.
  - Through the Bash tool, set `MSYS_NO_PATHCONV=1` for anything that types a leading `/` or `.`.
  - **No god mode** (it rewrites damage logs). **`.gm off`:** CombatManager.cpp l.68 refuses combat with a game master, so a
    GM's heals give no threat.
  - **`.cheat power`** is on only in the `flash50` segment [Fable, 6 Dec 2026, S7b Q5] and is off at its end; `restore` checks it is off.
- **What S2b, S3b, S5b and S6b learned live, kept here:**
  - placement through `.go xyz` with the map and an orientation (`goXyz`);
  - members are targeted with `TargetUnit("raidN")` in Lua, NPCs by click with retries (`target`), and every targeting is checked
    with `UnitGUID('target')`;
  - every kit spell, premade talent and glyph is checked with `IsSpellKnown`, and the missing ones are `.learn`ed (recorded for
    `restore`);
  - one whisper to a bot per call; one `.aura` per world update, in the order wanted;
  - the clock is measured per run (ServerClock), and every time tolerance is `MapUpdateInterval + jitter`;
  - casts go through `CastSpellByID` at the current target (SpellApi.ts l.170 ignores a unit argument). The reference client
    sends a cast without checking the cooldown (src/world/Spells.ts l.271–322), so the server answers every probe;
  - triggered spells without a visual send no SMSG_SPELL_GO;
  - the page's packet log keeps 3000 entries. Ten members' update objects fill it in about a minute, so the tool reads it every
    5 s (S3b).

---

## The character, the raid, the units

**Paritypri:** a Human (race 1) Priest, level 80, on account 2 (WEBTEST, GM level 3). S7a1 Task 1 made her with
`tools/create-test-character.ts` and `tools/parity-character.ts setup priest:healer`. Her sheet fixture is
`tests/fixtures/sheets/priest-healer.json` (6 Dec 2026: spell power 2608, mana 27643, health 21730, armour 8105). Her guid, map and
spot are read select-only in Task 7 and written into the fixture. Stalorent is a Human too (src/training/Looks.ts).

**The raid: `.mgt raid heal` (MGT l.768–834)**, as S3b:
- Composition (MGT l.594–611), with `heal` dropping the shaman: Paritypri plus nine bots. Two tanks (warrior and paladin, prot),
  a holy priest, and the mage, hunter, rogue, warlock, frost death knight and balance druid.
- Groups by `SetRaidSubgroup` (S3b's `GROUPS`):
  - group 1: Paritypri, warrior, paladin, priest, mage;
  - group 2: hunter, rogue, warlock, deathknight, druid.
- Power types:
  - mana: Paritypri, paladin, priest, mage, hunter, warlock, druid;
  - rage: warrior; energy: rogue; runic power: deathknight.
- **The bots are passive** (`co +passive`, `nc +passive`, `stay`; PB PassiveMultiplier.cpp l.13–31), except where a segment wakes
  one. `.unaura all` runs on each after its buffs, and Paritypri's own list is put back (S2b's `Buffs`). The warrior stays active
  in `raid` and `cooldowns` and tanks the two NPCs.
- **Vigilance 50720 never on anyone of hers** (S3b): `.unlearn 50720` on the warrior, learned back by `restore`.
- **The bot priest is passive and casts nothing.** S7b does not unlearn its spells. A PW:S, Divine Aegis, Weakened Soul, PoM,
  Renew or Inspiration from it on a member is the view's error (Task 12): it would mean the passive strategy failed.
- **Place:** GM Island (`acore_world.game_tele` 424, map 1 at 16226, 16257), flat and quiet, as S3b.

**The units** (acore_world `creature_template`, read select-only in Task 7):

| Entry | Name | Level | Use |
| --- | --- | --- | --- |
| 32854 | Unkillable Test Dummy 83 Warrior | 83 | the two NPCs on the warrior (`raid`, `cooldowns`): healing threat's split, Pain Suppression |
| 28242 | Risen Reaver | 80 elite, DamageModifier 5, no script | the shield breakers (`shields`) [Fable, 6 Dec 2026, S7b Q1] |
| chosen in Task 9 | a creature that casts the area spell | — | `window`: one hit breaks two shields [Fable, 6 Dec 2026, S7b Q1] |

**What the server sends, and where the comparisons read it:**

| What | Writer | Read for |
| --- | --- | --- |
| heals | SMSG_SPELLHEALLOG U l.8152–8167 (exists): heal, overheal, absorbed, crit | every heal (13a–e) |
| ticks | SMSG_PERIODICAURALOG U l.6628–6674 (exists): Renew 48068, Blessed Healing 70772, Frost Fever 67767 | 13b, 15k |
| energizes | SMSG_SPELLENERGIZELOG U l.8188–8192 (exists): 47755, 63654, 63652, 64904, 71584's, 10872's none | Rapture, Hymn of Hope, mana |
| absorbs | SMSG_ATTACKERSTATEUPDATE U l.6700–6785 (absorbed per part; HITINFO_FULL_ABSORB 0x20, _PARTIAL_ABSORB 0x40, Unit.h l.105–106) and SMSG_SPELLNONMELEEDAMAGELOG U l.6510–6560 (absorb) | 14a–d |
| auras, stacks, charges | SMSG_AURA_UPDATE(_ALL) SA l.189–221: the byte is the stack amount, or the charges without one (l.211–213) | Weakened Soul, BT, PoM's charges, Grace's stacks, Inner Fire's charges, Focused Will |
| a cast | SMSG_SPELL_START/GO (exist): cast time, hit list, the power left (S l.4950–4951, l.5052–5053) | casts, cast times, costs, PoM's 41637 jump |
| a refusal | SMSG_CAST_FAILED S l.4831–4840 (exists): AURA_BOUNCED 9, BAD_TARGETS 12, NOT_READY 67, NOTHING_TO_DISPEL 86, TARGET_AURASTATE 111 (SD l.946, 949, 1004, 1023, 1048) | refusals, probes |
| channels | MSG_CHANNEL_START S l.5383–5405, MSG_CHANNEL_UPDATE l.5364–5381 (**new**) | Penance, Divine Hymn, Hymn of Hope |
| cooldown on event | SMSG_COOLDOWN_EVENT P l.11309–11320, sent from SA l.490–530 (**new**) | Inner Focus |
| dispels | SMSG_SPELLDISPELLOG SE l.2806–2816, SMSG_DISPEL_FAILED SE l.2745, l.2783–2794 (**new**) | cures |
| threat | SMSG_(HIGHEST_)THREAT_UPDATE TM l.888–906 (exists) | threat (15g–i) |
| health, mana, maximum | SMSG_(COMPRESSED_)UPDATE_OBJECT values (exists, S3b) | overheal, PoM's choice, Divine Hymn, Hymn of Hope, mana |

---

## File structure

| File | Responsibility |
| --- | --- |
| `tools/parity-gear.ts` (create) | pure: the slots a key wears, the equip order, the slots still missing |
| `tests/parity-gear.test.ts` (create) | its tests |
| `tools/parity-character.ts` (modify) | `setup` adds and equips one item at a time and throws on a missing slot; new `verify` |
| `tools/parity-spells-decode.ts` (modify) | `decodeChannelStart`, `decodeChannelUpdate`, `decodeCooldownEvent`, `decodeSpellDispelLog`, `decodeDispelFailed` |
| `tests/parity-spells-decode.test.ts` (modify) | their tests, and priest-shaped tests of the existing decoders |
| `tools/parity-priest-folds.ts` (create) | `auraIntervals`, `absorbHits`, `pomChains`, `channelRuns`, `cooldownMeasures` |
| `tests/parity-priest-folds.test.ts` (create) | their tests |
| `tools/parity-lock.ts` (create) | the reference server's lock [Fable, 6 Dec 2026, S7b Q4] |
| `tests/parity-lock.test.ts` (create) | its tests |
| `tools/parity-priest.ts` (create) | `setup`, `probe`, `config`, `raid`, `shields`, `cooldowns`, `cures`, `restore`; the program; the fixture type |
| `tests/parity-priest.test.ts` (create) | the tool's pure parts |
| `tests/fixtures/spells/paritypri-raid.json`, `-shields.json`, `-cooldowns.json`, `-cures.json` (create, by the tool) | the captures |
| `tests/parity-priest-view.ts`, `tests/parity-priest-view.test.ts` (create) | the view and its own check |
| `tests/engine-pri-parity.test.ts` (create) | the exact comparisons |
| `tests/engine-pri-parity-stats.test.ts` (create) | the coarse statistics |
| `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts` (modify) | the `priest` suite |
| `src/engine/…` (modify only for a finding, Task 18) | the fix at its source |
| `docs/NIGHT-REPORT.md`, `src/engine/spells/runner.ts` (modify, Task 19) | the S7b entry; the open points S7b settles |

---

### Task 1: Paritypri's wand gap

`parity-character.ts setup` added all 16 items first (`.additem` in batches of 8) and equipped them after. The wand 50033 comes last
(JEWELRY slot 18). A new character's backpack has 16 slots, and the Hearthstone and starting gear already take some. So the last
`.additem` found no space and the server only said so in chat. The loop then found no 50033 in the bags and equipped nothing,
silently. Step 1 confirms the cause before the fix.

**Files:**
- Create: `tools/parity-gear.ts`, `tests/parity-gear.test.ts`
- Modify: `tools/parity-character.ts`

- [ ] **Step 1: Confirm the cause.** Read CM's HandleAddItemCommand (`grep -n "HandleAddItemCommand" .pb-build/src/server/scripts/Commands/cs_misc.cpp`):
  - what it does when `CanStoreNewItem` fails: the message, and no item created;
  - `playercreateinfo_item` and the priest's starting outfit (select-only), to count the bag slots a new priest uses.
  Write the count into the tool's comment. If the bags had room for 16, the cause is elsewhere. Then find it (the wand's
  AutoEquipCursorItem: Wands skill 228 for a priest, `.maxskill`), and stop and report before Step 2.
- [ ] **Step 2: The failing tests** (`tests/parity-gear.test.ts`):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { gearSlots, missingGear } from "../tools/parity-gear.ts";

test("the priest wears 16 items, the wand in slot 18 last (Gear.ts GEAR and JEWELRY)", () => {
  const slots = gearSlots("priest:healer");
  assert.equal(slots.length, 16);
  assert.deepEqual(slots.at(-1), { slot: 18, item: 50033 });
});
test("a slot without its item is missing, by slot and item; an extra item is not", () => {
  const want = gearSlots("priest:healer");
  const worn = new Map(want.filter((s) => s.slot !== 18).map((s) => [s.slot, s.item]));
  assert.deepEqual(missingGear(want, worn), [{ slot: 18, item: 50033, worn: null }]);
  worn.set(18, 50033); worn.set(19, 5976);
  assert.deepEqual(missingGear(want, worn), []);
});
test("a wrong item in a slot is missing, naming what is worn", () => {
  const want = gearSlots("priest:healer");
  const worn = new Map(want.map((s) => [s.slot, s.item]));
  worn.set(16, 1);
  assert.deepEqual(missingGear(want, worn), [{ slot: 16, item: want.find((s) => s.slot === 16)!.item, worn: 1 }]);
});
```

- [ ] **Step 3: Run them to see them fail:** `node --test tests/parity-gear.test.ts` (module not found).
- [ ] **Step 4: Write `tools/parity-gear.ts`:**

```ts
// The reference character's gear (tools/parity-character.ts, stage S7b Task 1): the slots a class:role wears from training/Gear.ts
// (GEAR, then JEWELRY), in equip order, and the slots a read of the character still misses. Pure: the drive is parity-character.ts.
import { GEAR, JEWELRY } from "../src/training/Gear.ts";

export interface GearSlot { slot: number; item: number }
/** GEAR's slots, then JEWELRY's, each in slot order (inventory slots: 1 head … 18 ranged). A key without gear is an error. */
export function gearSlots(key: string): GearSlot[] {
  const gear = GEAR[key], jewelry = JEWELRY[key];
  if (!gear && !jewelry) throw new Error(`no gear for ${key} (src/training/Gear.ts)`);
  const of = (r: Readonly<Record<number, number>> | undefined): GearSlot[] =>
    Object.entries(r ?? {}).map(([slot, item]) => ({ slot: Number(slot), item })).sort((a, b) => a.slot - b.slot);
  return [...of(gear), ...of(jewelry)];
}
/** The wanted slots whose worn item (GetInventoryItemID) is not the wanted one; extra worn slots are not checked. */
export function missingGear(want: readonly GearSlot[], worn: ReadonlyMap<number, number>): { slot: number; item: number; worn: number | null }[] {
  return want.filter((s) => worn.get(s.slot) !== s.item).map((s) => ({ ...s, worn: worn.get(s.slot) ?? null }));
}
```

- [ ] **Step 5: Change `tools/parity-character.ts`:**
  - **`setup`:** for each `gearSlots(key)` entry, `.additem` it, wait about 1.2 s, and equip it at once (the existing
    PickupContainerItem / EquipCursorItem Lua). A swapped-out starting item takes the freed bag slot. Then wait.
  - After the loop, read the worn items (the existing `GetInventoryItemID` loop) into a Map. With `missingGear` non-empty, throw
    naming each slot, the wanted item, the worn one and the last 6 chat lines (S6b's `chatTail`).
  - **`verify <key>`:** read-only. Read the worn items and print `missingGear`; exit 1 when it is non-empty. Task 7 runs it on
    Paritypri.
  - The usage line and the head comment name `verify`.
- [ ] **Step 6:** `node --test tests/parity-gear.test.ts` passes; `npx tsc --noEmit -p .` is clean.
- [ ] **Step 7: Stage:** `git add tools/parity-gear.ts tests/parity-gear.test.ts tools/parity-character.ts`.

---

### Task 2: The packet decoders

**Files:**
- Modify: `tools/parity-spells-decode.ts`, `tests/parity-spells-decode.test.ts`

- [ ] **Step 1: Read the writers.** Confirm each field with its line:
  - MSG_CHANNEL_START (S l.5383–5405): packed caster, u32 spell, u32 duration (l.5394–5396);
  - MSG_CHANNEL_UPDATE (l.5364–5381): packed caster, u32 time (l.5376–5378); 0 ends the channel (l.5370–5374);
  - SMSG_COOLDOWN_EVENT (P l.11309–11320): u32 spell, then the player's **full** u64 GUID (l.11317–11318);
  - SMSG_SPELLDISPELLOG (SE l.2806–2816): packed victim, packed caster, u32 spell, u8 0, u32 count, then per entry u32 spell and u8
    (0 dispelled, else cleansed);
  - SMSG_DISPEL_FAILED (SE l.2745, l.2783–2794): **full** u64 caster, **full** u64 victim, u32 spell, then a u32 per failed aura;
  - SMSG_ATTACKERSTATEUPDATE of a swing fully absorbed (HITINFO_FULL_ABSORB 0x20, Unit.h l.105) and partly absorbed (0x40): the
    absorbed u32 per part and the victim state (U l.6700–6785).
- [ ] **Step 2: Write the failing tests** (the file's `packed`, `u32`, `u64`, `f32` and `hex` helpers exist):

```ts
const PRI = 0x000000000000006cn, BOT = 0x00000000000000f1n, NPC = 0xf130006ea2000201n;

test("MSG_CHANNEL_START: Penance's heal channel 52988, 2000 ms (Spell.cpp l.5394–5396)", () => {
  assert.deepEqual(decodeChannelStart(hex([...packed(PRI), ...u32(52988), ...u32(2000)])), { caster: PRI, spell: 52988, duration: 2000 });
});
test("MSG_CHANNEL_UPDATE: the time left; 0 ends it (Spell.cpp l.5370–5378)", () => {
  assert.deepEqual(decodeChannelUpdate(hex([...packed(PRI), ...u32(0)])), { caster: PRI, left: 0 });
});
test("SMSG_COOLDOWN_EVENT: Inner Focus 14751 and the full GUID (Player.cpp l.11317–11318)", () => {
  assert.deepEqual(decodeCooldownEvent(hex([...u32(14751), ...u64(PRI)])), { spell: 14751, unit: PRI });
});
test("SMSG_SPELLDISPELLOG: Abolish Disease removes Frost Fever (SpellEffects.cpp l.2806–2816)", () => {
  const bytes = [...packed(BOT), ...packed(PRI), ...u32(552), 0, ...u32(1), ...u32(67767), 0];
  assert.deepEqual(decodeSpellDispelLog(hex(bytes)), { target: BOT, caster: PRI, spell: 552, removed: [{ spell: 67767, cleansed: false }] });
});
test("SMSG_DISPEL_FAILED: full GUIDs, then the failed auras (SpellEffects.cpp l.2783–2794)", () => {
  const bytes = [...u64(PRI), ...u64(NPC), ...u32(988), ...u32(48161), ...u32(48073)];
  assert.deepEqual(decodeDispelFailed(hex(bytes)), { caster: PRI, target: NPC, spell: 988, failed: [48161, 48073] });
});
test("SMSG_AURA_UPDATE: PoM's 48111 charges and Inner Fire's charges share the stack byte (SA l.211–213)", () => {
  const flags = 0x01 | 0x20; // effect 0, AFLAG_DURATION; the caster written (not the holder)
  const pom = [...packed(BOT), 7, ...u32(48111), flags, 80, 4, ...packed(PRI), ...u32(30_000), ...u32(29_500)];
  assert.equal((decodeAuraUpdate(hex(pom)).auras[0] as { stacks: number }).stacks, 4);
});
test("SMSG_CAST_FAILED: TARGET_AURASTATE 111 and AURA_BOUNCED 9 for PW:S (SD l.946, l.1048)", () => {
  assert.equal(decodeCastFailed(hex([1, ...u32(48066), 111])).result, 111);
  assert.equal(decodeCastFailed(hex([2, ...u32(48066), 9])).result, 9);
});
test("SMSG_ATTACKERSTATEUPDATE: a Reaver swing fully absorbed by PW:S (HITINFO_FULL_ABSORB, U l.6700–6785)", () => {
  // Built after Step 1's field order: damage 0, the part's absorbed = the whole swing, the victim state read there.
});
```

  The last test is filled from Step 1's reading.
- [ ] **Step 3: Run them to see them fail:** `node --test tests/parity-spells-decode.test.ts` (the new imports are missing).
- [ ] **Step 4: Write the decoders** beside the others, each with its writer's lines in the comment:

```ts
/** MSG_CHANNEL_START (Spell::SendChannelStart, Spell.cpp l.5383–5405, SendMessageToSet): the caster, the spell, the duration in ms. */
export function decodeChannelStart(hex: string): { caster: bigint; spell: number; duration: number } {
  const r = reader(hex);
  const caster = r.packedGuid(), spell = r.u32(), duration = r.u32(); // l.5394–5396
  return finish(r, { caster, spell, duration });
}
/** MSG_CHANNEL_UPDATE (Spell::SendChannelUpdate, l.5364–5381): the caster, the time left in ms; 0 ends the channel (l.5370–5374). */
export function decodeChannelUpdate(hex: string): { caster: bigint; left: number } {
  const r = reader(hex);
  const caster = r.packedGuid(), left = r.u32(); // l.5377–5378
  return finish(r, { caster, left });
}
/** SMSG_COOLDOWN_EVENT (Player::SendCooldownEvent, Player.cpp l.11309–11320): the spell, the player's full GUID (not packed). */
export function decodeCooldownEvent(hex: string): { spell: number; unit: bigint } {
  const r = reader(hex);
  const spell = r.u32(), unit = r.u64(); // l.11317–11318
  return finish(r, { spell, unit });
}
/** SMSG_SPELLDISPELLOG (Spell::EffectDispel, SpellEffects.cpp l.2806–2816): victim and caster packed, the dispel spell, a 0 byte,
 *  then each removed aura's spell and a byte (0 dispelled, otherwise cleansed). */
export function decodeSpellDispelLog(hex: string): { target: bigint; caster: bigint; spell: number; removed: { spell: number; cleansed: boolean }[] } {
  const r = reader(hex);
  const target = r.packedGuid(), caster = r.packedGuid(), spell = r.u32();
  r.u8(); // l.2811: not used
  const removed = Array.from({ length: r.u32() }, () => ({ spell: r.u32(), cleansed: r.u8() !== 0 })); // l.2812–2815
  return finish(r, { target, caster, spell, removed });
}
/** SMSG_DISPEL_FAILED (SpellEffects.cpp l.2745, l.2783–2794): caster and victim as full GUIDs, the dispel spell, then each aura
 *  that resisted. Its length is the payload's: the count is not written. */
export function decodeDispelFailed(hex: string): { caster: bigint; target: bigint; spell: number; failed: number[] } {
  const r = reader(hex);
  const caster = r.u64(), target = r.u64(), spell = r.u32();
  const failed: number[] = [];
  while (r.remaining > 0) failed.push(r.u32());
  return { caster, target, spell, failed };
}
```

- [ ] **Step 5:** `node --test tests/parity-spells-decode.test.ts` passes. A failing *existing* decoder is a finding: fix it after its
  writer. Then `npx tsc --noEmit -p .`.
- [ ] **Step 6: Stage:** `git add tools/parity-spells-decode.ts tests/parity-spells-decode.test.ts`.

---

### Task 3: The folds: Weakened Soul and the auras, the absorbs, PoM's jumps, the channels, the cooldowns

**Files:**
- Create: `tools/parity-priest-folds.ts`, `tests/parity-priest-folds.test.ts`

The folds read a fixture's decoded packets. In the fixture JSON, GUIDs are hex strings without `0x`, as `guidText` writes them.
Every packet has `serverAt`, its time on the server's clock (stampClocks). They decide nothing about the engine; they only
reshape the log.

- [ ] **Step 1: The types and the tests.** Write the tests first, with packets built in the fixture's shape.
  `tests/parity-priest-folds.test.ts`:

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { auraIntervals, absorbHits, pomChains, channelRuns, cooldownMeasures, type FoldPacket } from "../tools/parity-priest-folds.ts";

const PRI = "6c", A = "f1", B = "f2", C = "f3", NPC = "f130006ea2000201";
let seq = 0;
const p = (serverAt: number, opcode: string, d: unknown): FoldPacket => ({ seq: ++seq, at: serverAt, serverAt, opcode, d, run: 0 });
const aura = (at: number, unit: string, slot: number, spell: number, caster: string, stacks = 0, duration = 15_000) =>
  p(at, "SMSG_AURA_UPDATE", { unit, auras: spell ? [{ slot, spell, flags: 0x21, level: 80, stacks, caster, maxDuration: duration, duration }] : [{ slot, spell: 0 }] });

test("auraIntervals: Weakened Soul from its apply to its removal, a refresh kept in the same life", () => {
  const log = [aura(1000, A, 5, 6788, PRI), aura(9000, A, 5, 6788, PRI), aura(24_000, A, 5, 0, PRI)];
  const [ws] = auraIntervals(log);
  assert.equal(ws!.spell, 6788); assert.equal(ws!.fromAt, 1000); assert.equal(ws!.toAt, 24_000);
  assert.deepEqual(ws!.updates.map((u) => u.serverAt), [1000, 9000]);
});
test("auraIntervals: another spell in the slot ends the life before it; AURA_UPDATE_ALL closes the slots it leaves out", () => {
  const log = [aura(1000, A, 5, 6788, PRI), aura(2000, A, 5, 48066, PRI, 0, 30_000),
    p(3000, "SMSG_AURA_UPDATE_ALL", { unit: A, auras: [] })];
  const lives = auraIntervals(log);
  assert.deepEqual(lives.map((l) => [l.spell, l.toAt]), [[6788, 2000], [48066, 3000]]);
});
test("absorbHits: each absorbed hit with the absorb auras held then and the removals of that server update", () => {
  const log = [aura(1000, A, 1, 47753, PRI, 0, 12_000), aura(1010, A, 2, 48066, PRI, 0, 30_000),
    p(5000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: A, damage: 300, absorbed: 2500, outcome: "normal" }),
    aura(5000, A, 1, 0, PRI)];
  const [hit] = absorbHits(auraIntervals(log), log, A, new Set([47753, 48066]));
  assert.equal(hit!.absorbed, 2500); assert.deepEqual(hit!.held.map((h) => h.spell), [47753, 48066]);
  assert.deepEqual(hit!.removed, [47753]);
});
test("absorbHits: an absorbed hit with no absorb aura held is an error naming the packet", () => {
  const log = [p(5000, "SMSG_ATTACKERSTATEUPDATE", { attacker: NPC, target: A, damage: 0, absorbed: 300, outcome: "normal" })];
  assert.throws(() => absorbHits(auraIntervals(log), log, A, new Set([48066])), /no absorb aura held/);
});
test("pomChains: the cast, then each jump: the heal on the holder, 41637 to the next, 48111 with one charge less", () => {
  const log = [
    p(1000, "SMSG_SPELL_GO", { caster: PRI, spell: 48113, hits: [A], misses: [] }), aura(1000, A, 3, 48111, PRI, 5, 30_000),
    p(4000, "SMSG_SPELLHEALLOG", { target: A, caster: A, spell: 33110, heal: 4000, overheal: 0, absorbed: 0, crit: false }),
    p(4000, "SMSG_SPELL_GO", { caster: A, spell: 41637, hits: [B], misses: [] }), aura(4000, A, 3, 0, PRI),
    aura(4000, B, 4, 48111, PRI, 4, 30_000),
  ];
  const [chain] = pomChains(auraIntervals(log), log, PRI, 20);
  assert.deepEqual(chain!.links.map((l) => [l.holder, l.charges, l.jumpTo ?? null]), [[A, 5, B], [B, 4, null]]);
  assert.equal(chain!.links[0]!.heal!.heal, 4000);
});
test("channelRuns: Penance's 52988 from its start to the update 0", () => {
  const log = [p(1000, "MSG_CHANNEL_START", { caster: PRI, spell: 52988, duration: 2000 }), p(3010, "MSG_CHANNEL_UPDATE", { caster: PRI, left: 0 })];
  assert.deepEqual(channelRuns(log, PRI).map((r) => [r.spell, r.startAt, r.endAt]), [[52988, 1000, 3010]]);
});
test("cooldownMeasures: the queued probe marks the end; an earlier refusal bounds it below (PU l.2392–2415)", () => {
  const go = (at: number) => p(at, "SMSG_SPELL_GO", { caster: PRI, spell: 10060, hits: [PRI], misses: [] });
  const log = [go(1000), p(96_000, "SMSG_CAST_FAILED", { castCount: 1, spell: 10060, result: 67 }), go(97_010)];
  const probes = [{ spell: 10060, sentAt: 95_990, serverAt: 96_000, answer: "not-ready" as const },
    { spell: 10060, sentAt: 96_790, serverAt: 96_800, answer: "accepted" as const }];
  assert.deepEqual(cooldownMeasures(log, probes, PRI)[0], { spell: 10060, fromAt: 1000, from: "go", refusedAt: [96_000], acceptedAt: 97_010, lower: 95_000, upper: 96_010 });
});
```

- [ ] **Step 2: Run them to see them fail:** `node --test tests/parity-priest-folds.test.ts`.
- [ ] **Step 3: Write `tools/parity-priest-folds.ts`.** The head comment names the plan and states that the folds are pure. Then:

```ts
/** A fixture's packet, decoded (GUIDs as hex text) and stamped with its time on the server's clock (parity-dk.ts stampClocks). */
export interface FoldPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }

/** One aura's life in one slot of one unit, from SMSG_AURA_UPDATE(_ALL) (SA l.189–221). */
export interface AuraInterval {
  unit: string; slot: number; spell: number; caster: string;
  fromAt: number; toAt: number | null;
  /** Each update of this life: its stack byte (stacks, or charges without a stack amount, SA l.211–213) and durations. */
  updates: { seq: number; serverAt: number; stacks: number; duration: number; maxDuration: number }[];
}
/**
 * Per unit and slot: a spell other than 0 that differs (spell or caster) from the open life closes it at that packet and opens a new one;
 * the same spell and caster is an update of the open life (a refresh, a stack, a charge); spell 0 closes it (l.191–195). An
 * SMSG_AURA_UPDATE_ALL lists every aura of the unit (P l.12365–12371): it closes the open lives in slots it does not list.
 */
export function auraIntervals(packets: readonly FoldPacket[]): AuraInterval[] { /* as described; lives in order of fromAt */ }

/** One damage log with an absorb on the holder. */
export interface AbsorbHit {
  seq: number; serverAt: number; source: string; spell: number | null; damage: number; absorbed: number;
  /** The absorb auras (of `absorbSpells`) held at the hit, by the order their lives began. */
  held: AuraInterval[];
  /** The absorb auras whose life ends in the same server update as the hit (within 1 ms of its serverAt). */
  removed: number[];
}
/**
 * The holder's SMSG_ATTACKERSTATEUPDATE (absorbed of the parts) and SMSG_SPELLNONMELEEDAMAGELOG and SMSG_PERIODICAURALOG damage
 * (absorb), each with absorbed > 0, joined with the absorb auras held. Absorbed with nothing held is an error naming the packet. The
 * logs cannot split one hit's absorb between two auras: the test does it with the engine (AbsorbAuraOrderPred, absorb.ts orderRank).
 */
export function absorbHits(lives: readonly AuraInterval[], packets: readonly FoldPacket[], holder: string, absorbSpells: ReadonlySet<number>): AbsorbHit[] { /* … */ }

export interface PomLink {
  holder: string; charges: number; appliedAt: number;
  /** The 33110 heal on the holder (its log's caster as logged: the holder or the priest, U l.8152–8167). */
  heal?: { serverAt: number; heal: number; overheal: number; crit: boolean; caster: string };
  /** The 41637 go from the holder in the heal's server update, and its hit. */
  jumpTo?: string; jumpAt?: number;
  endedAt: number | null;
}
export interface PomChain { castAt: number; target: string; links: PomLink[] }
/**
 * Each Prayer of Mending of `priest` from its 48113 go: the 48111 life on the go's hit, then for each 33110 heal on the holder, the
 * 41637 go from the holder in the same update and the 48111 life the priest's aura starts on its hit (SAE l.7044–7090). A jump
 * whose new life is not found within `toleranceMs` is an error; a chain ends at a life with no heal (expiry or removal).
 */
export function pomChains(lives: readonly AuraInterval[], packets: readonly FoldPacket[], priest: string, toleranceMs: number): PomChain[] { /* … */ }

export interface ChannelRun { caster: string; spell: number; startAt: number; duration: number; endAt: number | null; updates: { serverAt: number; left: number }[] }
/** Each MSG_CHANNEL_START of `caster`, with its MSG_CHANNEL_UPDATEs until the one with 0 (S l.5364–5405); a new start ends an open one. */
export function channelRuns(packets: readonly FoldPacket[], caster: string): ChannelRun[] { /* … */ }

export interface Probe { spell: number; sentAt: number; serverAt: number; answer: "not-ready" | "accepted" }
export interface CooldownMeasure {
  spell: number; fromAt: number; from: "go" | "event"; refusedAt: number[]; acceptedAt: number | null;
  /** The server's cooldown lies in (lower, upper]: lower = the last NOT_READY's serverAt − fromAt; upper = the accepted go − fromAt. */
  lower: number; upper: number | null;
}
/**
 * The cooldown of each probed spell. It is measured from the go that started it, or from its SMSG_COOLDOWN_EVENT for
 * SPELL_ATTR0_COOLDOWN_ON_EVENT (Inner Focus, SA l.490–530). With SpellQueue on, a cast sent while the remaining cooldown is
 * within the window is held and cast when the cooldown ends (Player::CanRequestSpellCast PU l.2392–2415; ProcessSpellQueue). So
 * the accepted probe's go marks the end within one update. A probe sent earlier is refused with SPELL_FAILED_NOT_READY 67.
 */
export function cooldownMeasures(packets: readonly FoldPacket[], probes: readonly Probe[], caster: string): CooldownMeasure[] { /* … */ }
```

  Fill the bodies so that the tests pass. Use no engine import; the folds read only the log.
- [ ] **Step 4:** `node --test tests/parity-priest-folds.test.ts` passes; `npx tsc --noEmit -p .` is clean.
- [ ] **Step 5: Stage:** `git add tools/parity-priest-folds.ts tests/parity-priest-folds.test.ts`.

---

### Task 4: The lock for the shared reference server [Fable, 6 Dec 2026, S7b Q4]

**Files:**
- Create: `tools/parity-lock.ts`, `tests/parity-lock.test.ts`

- [ ] **Step 1: The tests** (each with its own lock path in a temp folder):

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lockHolder, releaseLock, takeLock } from "../tools/parity-lock.ts";

const at = () => join(mkdtempSync(join(tmpdir(), "lock-test-")), "wotlk-reference.lock");
test("take, hold, release", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.equal(lockHolder(path)!.task, "S7b Task 8");
  releaseLock("F:/wotlk-web", path);
  assert.equal(lockHolder(path), undefined);
});
test("another worktree is refused, naming the holder", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.throws(() => takeLock("S9b Task 3", "F:/wotlk-web-frostdk", path), /held by F:\/wotlk-web \(S7b Task 8/);
  assert.throws(() => releaseLock("F:/wotlk-web-frostdk", path), /held by F:\/wotlk-web/);
});
test("a stale lock of another worktree is not taken over, however old (S7b Q4)", () => {
  const path = at();
  writeFileSync(path, JSON.stringify({ worktree: "F:/wotlk-web-frostdk", task: "S9b Task 3", since: "2020-01-01T00:00:00.000Z", pid: 1 }));
  assert.throws(() => takeLock("S7b Task 8", "F:/wotlk-web", path), /S9b Task 3, since 2020-01-01/);
  assert.equal(lockHolder(path)!.worktree, "F:/wotlk-web-frostdk");
});
test("the same worktree may take it again (a resumed capture)", () => {
  const path = at();
  takeLock("S7b Task 8", "F:/wotlk-web", path);
  assert.doesNotThrow(() => takeLock("S7b Task 8 resumed", "F:/wotlk-web", path));
});
```

- [ ] **Step 2: Run them to see them fail.**
- [ ] **Step 3: Write `tools/parity-lock.ts`:**

```ts
// The AzerothCore reference server is shared by the worktrees (owner, 6 Dec 2026; Fable's rules "Parallel branches": captures,
// reference characters and playerbots.conf changes are serialized and restored). A capture tool takes this lock in its setup and its
// restore releases it. The lock is a file in the OS temp folder, shared by every worktree on this machine. It is a guard, not a
// queue: a refused take is an error for the controller. A lock of another worktree is never taken over, however old (Fable, 6 Dec
// 2026, S7b Q4): the error names the holder, and a stale lock is released by hand.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export interface Lock { worktree: string; task: string; since: string; pid: number }
export const LOCK_PATH = join(tmpdir(), "wotlk-reference.lock");
const norm = (p: string) => resolve(p).replace(/\\/g, "/").toLowerCase();

export function lockHolder(path = LOCK_PATH): Lock | undefined {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Lock : undefined;
}
export function takeLock(task: string, worktree = process.cwd(), path = LOCK_PATH): void {
  const held = lockHolder(path);
  if (held && norm(held.worktree) !== norm(worktree)) throw new Error(`the reference server is held by ${held.worktree} (${held.task}, since ${held.since})`);
  writeFileSync(path, `${JSON.stringify({ worktree, task, since: new Date().toISOString(), pid: process.pid } satisfies Lock)}\n`);
}
export function releaseLock(worktree = process.cwd(), path = LOCK_PATH): void {
  const held = lockHolder(path);
  if (!held) return;
  if (norm(held.worktree) !== norm(worktree)) throw new Error(`the reference server is held by ${held.worktree} (${held.task}), not by ${worktree}`);
  rmSync(path);
}
```

  The test's `/held by F:\/wotlk-web \(S7b Task 8/` matches the message as written. If `resolve` changes the drive letter's case,
  match on the task name instead.
- [ ] **Step 4:** the tests pass; tsc is clean.
- [ ] **Step 5: Stage Task 4 alone and stop** [Fable, 6 Dec 2026, S7b Q4]. Task 4 is committed to main on its own, before any live
  task, so that the frost-dk worktree gets the lock with its next merge.
  - Nothing else may be staged then: `git diff --cached --name-only` must list exactly `tools/parity-lock.ts` and
    `tests/parity-lock.test.ts`. If Tasks 1–3 are staged already, the controller decides the order of the commits; ask before
    unstaging anything.
  - `git add tools/parity-lock.ts tests/parity-lock.test.ts`, then report DONE and stop. The controller commits it (and brings it to
    main) before Task 6 starts. Task 5 may run meanwhile; Task 6 does not.

---

### Task 5: The tool's pure parts: the program, the hurt plan, the segments, the probes

**Files:**
- Create: `tools/parity-priest.ts` (head and pure parts), `tests/parity-priest.test.ts`

- [ ] **Step 1: Read what to reuse.** In `tools/parity-druid.ts`, read `GROUPS`, `hurtPlan`, `KEPT` and `decodeDruidKept`; in
  `tools/parity-paladin.ts`, read `chatTail`, `whisper`, `selfDamage` and `damageToHealth`. Import what is exported. Copy only what
  is not exported, and say so in a comment naming the source.
- [ ] **Step 2: The tests:**

```ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { roundPlan, SPELL, AURA, PRI_KIT, priHurtPlan, probeTimes, SHIELD_HOLDERS, KEPT_PRI } from "../tools/parity-priest.ts";

test("every kit spell the raid capture compares is cast within six rounds", () => {
  const cast = new Set(Array.from({ length: 6 }, (_, r) => roundPlan(r).steps.map((s) => s.spell)).flat());
  for (const id of [SPELL.shield, SPELL.penance, SPELL.mending, SPELL.flashHeal, SPELL.bindingHeal, SPELL.greaterHeal, SPELL.renew,
    SPELL.prayerOfHealing, SPELL.desperatePrayer, SPELL.divineHymn]) assert.ok(cast.has(id), `spell ${id}`);
});
test("Borrowed Time's order: PW:S, then an instant PW:S on herself (not consumed, SAE l.1249–1253), then Flash Heal (consumed)", () => {
  const s = roundPlan(0).steps;
  const i = s.findIndex((x) => x.spell === SPELL.shield);
  assert.deepEqual(s.slice(i, i + 3).map((x) => [x.spell, x.at]), [[SPELL.shield, "lowest"], [SPELL.shield, "self"], [SPELL.flashHeal, "lowest"]]);
});
test("PW:S at a Weakened Soul holder every third round, expecting TARGET_AURASTATE 111", () => {
  assert.ok(roundPlan(2).steps.some((x) => x.spell === SPELL.shield && x.at === "soul" && x.expect === 111));
  assert.ok(!roundPlan(1).steps.some((x) => x.at === "soul"));
});
test("no PW:S on the warrior or the rogue: Rapture's rage and energy are not built [Fable, 6 Dec 2026, S7b Q2]", () => {
  for (let r = 0; r < 12; r++) for (const s of roundPlan(r).steps) if (s.spell === SPELL.shield) assert.ok(s.at !== "tank");
  assert.ok(!SHIELD_HOLDERS.includes("warrior") && !SHIELD_HOLDERS.includes("rogue"));
});
test("the hurt plan: distinct shares, at least seven members hurt, Paritypri below 85 % for Binding Heal, the tank left to the NPCs", () => {
  const plan = priHurtPlan(3);
  const shares = plan.map((x) => x.share);
  assert.equal(new Set(shares).size, shares.length);
  assert.ok(plan.filter((x) => x.share < 1).length >= 7);
  assert.ok(plan.find((x) => x.role === "priest")!.share < 0.85);
  assert.ok(!plan.some((x) => x.role === "tank"));
});
test("probe times: one at the expected end − 1000 ms (refused), then each 100 ms from − 300 ms until accepted (PU l.2392–2415)", () => {
  assert.deepEqual(probeTimes(96_000).slice(0, 4), [95_000, 95_700, 95_800, 95_900]);
});
test("the kept opcodes add the channels, the cooldown event and the dispel logs to S3b's", () => {
  for (const o of ["MSG_CHANNEL_START", "MSG_CHANNEL_UPDATE", "SMSG_COOLDOWN_EVENT", "SMSG_SPELLDISPELLOG", "SMSG_DISPEL_FAILED"]) assert.ok(KEPT_PRI.includes(o));
});
```

- [ ] **Step 3: Run them to see them fail.**
- [ ] **Step 4: Write the head and the pure parts:**
  - the head comment lists every command (Task 6), the one-tab rule, the lock, and the reference client's cast path;
  - `SPELL`: the kit, KITS["priest:healer"];
  - `AURA`: Weakened Soul 6788, Borrowed Time 59891, Renewed Hope 63944, Grace 47930, Inspiration 15359, Divine Aegis 47753, PoM
    48111, Inner Fire 48168, Inner Focus 14751, Power Infusion 10060, Pain Suppression 33206, Focused Will 45242, Divine Hymn's
    64844, Hymn of Hope's 64904, Revitalized 71584, Blessed Healing 70772, Frost Fever 67767;
  - `LOGGED`: 52985, 52988, 53007, 33110, 41637, 56160, 47755, 63652, 63654, 71610, 10872;
  - `PRI_KIT`, `SHIELD_HOLDERS`, `KEPT_PRI`, `priHurtPlan`, `roundPlan`, `probeTimes`:

```ts
/** The members whose shields may break: never the warrior (rage) or the rogue (energy), whose Rapture gains are not built [Fable, 6 Dec 2026, S7b Q2]. */
export const SHIELD_HOLDERS: readonly string[] = ["priest-self", "paladin", "priest", "mage", "hunter", "warlock", "deathknight", "druid"];
/** S3b's kept opcodes (parity-druid.ts KEPT) and the priest's new ones (Task 2). */
export const KEPT_PRI: readonly string[] = [...KEPT, "MSG_CHANNEL_START", "MSG_CHANNEL_UPDATE", "SMSG_COOLDOWN_EVENT", "SMSG_SPELLDISPELLOG", "SMSG_DISPEL_FAILED"];

export type At = "tank" | "self" | "lowest" | "group1" | "group2" | "soul";
export interface Step { spell: number; at: At; expect?: 9 | 111; before?: string[] }
export interface Round { steps: Step[] }
/**
 * The raid capture's round r (about 40 s). `lowest` is the member the round hurt most, never the tank. `soul` is the round's first
 * PW:S target, which still holds Weakened Soul.
 * - every round: PW:S lowest; PW:S self (an instant after PW:S: Borrowed Time stays, SAE l.1249–1253); Flash Heal lowest (it
 *   consumes Borrowed Time; its cast time is hasted 25 %); PoM tank; Penance lowest; Renew group1; Binding Heal group2 (she is
 *   hurt); Greater Heal tank; Prayer of Healing at group2 in odd rounds, group1 in even ones (its party only);
 * - r % 3 === 2: PW:S at `soul`, expecting SPELL_FAILED_TARGET_AURASTATE 111 (SI l.1860);
 * - r % 4 === 3: Desperate Prayer on herself after `.cooldown 48173` (her share is below 60 % that round);
 * - r % 5 === 4: Divine Hymn after `.cooldown 64843` (its 8 min cooldown is not compared).
 */
export function roundPlan(r: number): Round { /* as described */ }
/** Each member's share of maximum health for round r: distinct, ≥ 7 below 1, her own below 0.85, the tank absent (the NPCs hurt him). */
export function priHurtPlan(r: number): { unit: string; role: "priest" | "tank" | "other"; group: 1 | 2; share: number }[] { /* after S3b's hurtPlan */ }
/** The probe send times (page clock offsets from the start) for a cooldown expected to end at `end`: end − 1000, then end − 300 + 100k. */
export function probeTimes(end: number, count = 12): number[] { return [end - 1000, ...Array.from({ length: count }, (_, k) => end - 300 + 100 * k)]; }
```

- [ ] **Step 5: The fixture type** (beside the program; S3b's `DruidFixture` plus the priest's parts):

```ts
export type PriCapture = "raid" | "shields" | "cooldowns" | "cures";
export type PriSegmentKind = "round" | "bounce" | "flash50" | "break" | "self" | "aegis" | "window" | "mending"
  | "suppress" | "infusion" | "focus" | "probe" | "hymn" | "regen" | "disease" | "magic" | "offensive";
export interface PriPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run: number }
export interface PriSegment { kind: PriSegmentKind; run: number; fromAt: number; toAt: number; from: number; to: number; round?: number; note?: string }
export interface PriMember { name: string; guid: string; cls: string; group: 1 | 2; role: "priest" | "tank" | "other"; power: "mana" | "rage" | "energy" | "runic"; pos: { x: number; y: number; z: number } }
export interface PriFixture {
  source: string; taken: string; capture: PriCapture; commits: { azerothcore: string; playerbots: string };
  config: { mapUpdateInterval: number; minWorldUpdateTime: number; manaRate: number; spellQueue: boolean; spellQueueWindow: number };
  player: string; members: PriMember[]; units: { entry: number; guid: string; role: "npc" | "breaker" | "caster" }[];
  buffs: number[]; gear: Record<number, number>;
  clock: { offset: number; jitter: number }; clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: PriSegment[];
  refusals: { serverAt: number; spell: number; result: number; error: string }[];
  /** Every GM command the tool sent, with the server time it took effect (its own log where one comes, else the page clock). */
  commands: { serverAt: number; text: string; unit: string | null }[];
  probes: { spell: number; sentAt: number; serverAt: number; answer: "not-ready" | "accepted" }[];
  packets: PriPacket[]; counts: Record<string, number>;
  wanted: { minutes?: number; stopped?: string; choice: string };
}
```

- [ ] **Step 6:** the tests pass; tsc is clean.
- [ ] **Step 7: Stage:** `git add tools/parity-priest.ts tests/parity-priest.test.ts`.

---

### Task 6: The tool's live parts

**Files:**
- Modify: `tools/parity-priest.ts`

- [ ] **Step 1: Read what the commands need** in the reference client and the server:
  - `IsUsableSpell`, `GetSpellCooldown`, `UnitPower('player', 0)`, `TargetUnit('raidN')`, `SetRaidSubgroup`, `GetRaidRosterInfo`;
  - `CastSpellByID` of Shoot 5019 (the wand) at the current target;
  - PB's `attack` whisper and the `co`, `nc` and `stay` strategies (PB Ai/Base/…);
  - `.cheat power` (CH l.39; its uses S l.5515, l.5620, l.7457), to confirm it removes only the cost;
  - `.revive` (CM) for a dead bot.
- [ ] **Step 2: The snapshot and `restore`** [Fable, 6 Dec 2026, S7b Q3, Q4]. The snapshot file is
  `join(tmpdir(), "wotlk-reference", "paritypri-before.json")`, never in the repository.
  - **`setup <capture>` first:**
    - `takeLock("S7b " + capture)`. A lock held by another worktree is never taken over, however old: the tool names the holder
      (worktree, task, since) and stops. A stale lock is released by hand [Fable, 6 Dec 2026, S7b Q4].
    - writes the snapshot **to disk before the first change** to the server, unless one exists from this worktree (a resumed
      capture), so that `restore` works after a crashed capture [S7b Q3, condition 1]:
      - Paritypri's spot (`position()`, map), her auras (`UnitBuff` and `UnitDebuff`), her known kit spells (`IsSpellKnown`), her group;
      - for every bot of the raid, its strategies (`select key, value from acore_playerbots.playerbots_db_store where guid = …`) and
        its `character_spell` rows for 50720 and for 48066, 47515, 47788, 33206 (select-only).
      The bots of `.mgt raid heal` are known only after the summon. Their part of the snapshot is written right after the summon
      and before any whisper, `.unaura` or `.unlearn` to them.
    - records each change into the snapshot file **before** it sends it: every spell it `.learn`s, every bot it un-passives,
      every `.unlearn`, every unit it spawns (its GUID written right after the spawn answers), `.cheat power` on. A crash between
      the record and the command leaves an entry whose undo is a no-op.
    - prints the S6b bot priest's four spells if the select finds them missing (S6b's leftover, Task 7 Step 6).
  - **`restore`** (safe to run twice [S7b Q3, condition 2]: every step undoes only what the snapshot records and is a no-op when
    already undone; the snapshot file is removed only after the check below passes):
    - `.npc delete` on each recorded unit that still exists (`objects()`); a gone unit is skipped;
    - the bots back to their recorded strategies: whispers of the inverse `co`/`nc` changes; `stay`. A bot not online is logged in
      first (`.playerbots bot add <name>`) when its strategies or spells differ from the snapshot;
    - `.learn 50720` on the warrior when the select shows it missing;
    - the bots logged out with `.playerbots bot remove <name>`, as S6b did; a bot already gone is skipped;
    - Paritypri: `.unaura` of every aura not in the snapshot, `.unlearn` of every recorded spell she still knows, `.cheat power`
      off (sent whatever its state: `off` is idempotent, CH l.39), `.go xyz` back to her spot, leaving the raid if in one;
    - then the same selects as the snapshot: equal, or `restore` throws naming each difference and keeps the snapshot file;
    - the snapshot file removed, then `releaseLock()`. Without a snapshot file and without a lock of this worktree, `restore`
      prints "nothing to restore" and exits 0.
- [ ] **Step 3: The commands** (each through the drive, as parity-druid.ts):
  - **`setup raid|shields|cooldowns|cures`:**
    - the lock and the snapshot (Step 2), S1b2's collector, `ClearTarget()`, `.gm off`, `.cheat god off`;
    - `.go xyz` to GM Island;
    - `.learn` every missing kit spell, premade talent and glyph (`kitCheckFor`; refuse on a gap);
    - `.mgt raid heal`, the groups (S3b's), the bots passive and `stay`, `.unaura all` on each bot;
    - Paritypri's buffs: `specOf("priest","healer").self` and RAID_BUFFS, one `.aura` per world update (her Inner Fire held, S7a2
      Task 10);
    - then per capture:
      - `raid`: two 32854 at the stack, the warrior active and holding them (S3b);
      - `shields`: no NPC yet (each segment spawns its own);
      - `cooldowns`: as `raid`;
      - `cures`: one 32854 out of combat 10 yd away (the offensive dispel), nobody fighting.
  - **`probe`:** one PW:S, one Flash Heal, one Penance at a member; print the decoded packets, the clock and the auras.
  - **`config`:** `readConfig` with MapUpdateInterval, MinWorldUpdateTime, Rate.Mana, SpellQueue.Enabled and SpellQueue.Window.
  - **`raid [--minutes 18]`:** the rounds of `roundPlan` with `priHurtPlan`'s `.damage` (each logged in `commands`).
    - Every 6th round adds a `bounce` segment:
      - `.aura` of a spell power buff on her;
      - PW:S at a passive member X;
      - `.unaura` of the buff;
      - other casts for 15 s, until X's Weakened Soul ends;
      - PW:S at X, expecting AURA_BOUNCED 9 (PRI l.744–760). X's first shield still holds: nobody hits a passive member.
      Pick the buff: a flask or elixir from the export with only MOD_HEALING_DONE / MOD_DAMAGE_DONE, confirmed with
      `node tools/spell-dump.ts <id>`, and recorded.
    - Then the `flash50` segment [Fable, 6 Dec 2026, S7b Q5]: `.cheat power` on; Flash Heals at members kept at 30–45 % by
      `.damage`, until about 400 are logged; `.cheat power` off. So that the band tests one thing:
      - **no Weakened Soul on its targets:** no PW:S in the segment, and it starts only when no member holds 6788 (`UnitDebuff`
        on each); a Flash Heal is sent only at a target without 6788;
      - **no Inner Focus:** none cast in the segment, and it starts only when 14751 is not held.
      The segment stops (and saves) if either is seen in the log; the stats test also drops any such heal and prints the count.
  - **`shields [--segment break|self|aegis|window|mending] [--minutes n]`:**
    - `break`: two Reavers 28242 spawned at the mage and the death knight; each bot un-passived (`co -passive`) and whispered
      `attack` with its Reaver targeted. Paritypri keeps PW:S on both, heals them, and builds Divine Aegis with crits. Each break
      is a Rapture chance: mana 63654 for the mage, runic power 63652 for the DK.
    - `self`: Paritypri wands a Reaver (Shoot: it attacks her; also a non-magic instant after a PW:S: Borrowed Time must stay) and
      keeps PW:S and Divine Aegis on herself. Rapture gives her both 47755 and 63654. Her Inner Fire charges fall per swing; Focused
      Will comes on crits taken. `.damage` on herself keeps her low for the heals.
    - `aegis`: the Reaver gone (`.npc delete`). Paritypri `.damage`s herself to 30 % and Greater Heals herself (Inner Focus when
      ready) until Divine Aegis has stacked to its cap; Shoot at a new Reaver then breaks it. Repeat until 3 capped breaks are
      logged.
    - `window`: Paritypri and two shielded bots stand within the area spell's radius of the creature chosen in Task 9 Step 1;
      `.cast self <id> triggered` on it, once per round, after every shield is fresh. Then the same with two Reavers on two
      shielded bots, until two breaks within 500 ms are logged.
    - `mending`: three bots each fight a Reaver, their health set by `.damage` so the most-missing order is known. PoM at one of
      them; logged until 10 chains with ≥ 3 jumps.
  - **`cooldowns [--segment suppress|infusion|focus|probe|hymn|regen]`:**
    - `suppress`: the warrior made passive 3 s before Pain Suppression on him and active 3 s after, so his threat stands still;
      no heal of hers on him in that window. Three casts, each with `probeTimes(144_000)`.
    - `infusion`: Power Infusion on herself, then Flash Heals (cast time and cost); two casts with `probeTimes(96_000)`.
    - `focus`: PW:S at a member, then Inner Focus (a non-magic instant: Borrowed Time must stay), then Flash Heal (cost 0, the
      +25 % crit, Borrowed Time consumed); the next Inner Focus by `probeTimes(144_000)` from the SMSG_COOLDOWN_EVENT.
    - `probe`: Penance by `probeTimes(7_600)` (8000 if that refuses), and PW:S at two members one GCD apart (0 s).
    - `hymn` [Fable, 6 Dec 2026, S7b Q6]: the mana users attack an NPC for different times (`co -passive`, `attack`, then
      `co +passive`, `stay`), then Hymn of Hope; Paritypri's own mana low from casting. Three hymns, `.cooldown 64901` between them.
      - **The spread:** before each hymn, the mana percentages of the seven mana users (from the update values) must be at least
        ten points apart, sorted. So the attack times are not fixed: the tool reads each bot's mana and lets the next one attack
        until it is more than ten points below the one before (a pure `manaSpreadOk(pcts)` in the tool, tested: `[95, 80, 62, 45]`
        passes, `[95, 88, 62]` fails). Hymn of Hope is cast only when it passes. Regeneration during the 8 s channel then cannot
        swap the three lowest.
    - `regen`: no cast for 30 s in combat and 30 s out of combat, with a spend at the start of each: Meditation's 50 % inside the
      five-second rule and the full rate after it (S3b's windows).
  - **`cures [--segment disease|magic|offensive]`:**
    - `disease`: `.aura 67767` on a passive member; Abolish Disease at it; `.aura 67767` again 4 s later (its next 10872 tick
      removes it). Ten rounds.
    - `magic`: three harmful magic auras by `.aura` on a member (the slow is Slow 31589 or Frostbolt's chill; confirm dispel type 1
      and negative with spell-dump), then Dispel Magic (removes 2). Ten rounds.
    - `offensive`: two magic buffs by `.aura` on the NPC, Dispel Magic at it, then once more with none left
      (NOTHING_TO_DISPEL 86).
  - **`restore`:** Step 2.
- [ ] **Step 3b: Test the snapshot's two conditions** in `tests/parity-priest.test.ts`. Keep the snapshot's pure part (the record,
  the undo list, the diff of two select results) as exported functions over a JSON object, and add:

```ts
test("the snapshot is recorded before each change: a crash after the record leaves an undo that is a no-op (S7b Q3, condition 1)", () => {
  const s = newSnapshot({ spot: { map: 1, x: 16226, y: 16257, z: 13 }, auras: [48168], kit: [], group: [], bots: [] });
  const s2 = recordChange(s, { kind: "learn", spell: 48066 });
  assert.deepEqual(undoList(s2, { known: [] }), []);              // never learned: nothing to undo
  assert.deepEqual(undoList(s2, { known: [48066] }), [".unlearn 48066"]);
});
test("restore twice: the second undo list is empty (S7b Q3, condition 2)", () => {
  const s = recordChange(newSnapshot({ spot: { map: 1, x: 0, y: 0, z: 0 }, auras: [], kit: [], group: [], bots: [] }), { kind: "learn", spell: 48066 });
  assert.deepEqual(undoList(s, { known: [] }), []);
});
```

  `newSnapshot`, `recordChange`, `undoList` and `diffSelects` are pure; the live `restore` sends `undoList`'s commands, then reads
  the selects and calls `diffSelects`. Extend `undoList`'s state argument to every kind of change (auras, units, bots' strategies,
  50720, `.cheat power`) with one test each.
- [ ] **Step 4: Saving.** As S3b: read every 5 s, the fixture saved after each round or segment, `--resume` continues a run.
  A capture stops (and saves) on:
  - a member farther than 15 yd from the stack;
  - a 50720 on anyone of hers;
  - a foreign absorb, Weakened Soul or Prayer of Mending on a member (from the bot priest);
  - a death of Paritypri;
  - the lock held by another worktree.
- [ ] **Step 5:** tsc and the pure tests.
- [ ] **Step 6: Stage:** `git add tools/parity-priest.ts`.

---

### Task 7: Paritypri after a fresh login, the gear, the sheet, the setup (live)

From here to the end of Task 11, `src/` is not edited.

**Server state:**

| Changes | Restored by |
| --- | --- |
| the lock | `restore` |
| Paritypri's auras (the buff list for the sheet read), her spot | `restore` (snapshot) |
| S6b's bot priest's four spells, learned back if the select finds them missing [Fable, 6 Dec 2026, S7b Q3] | stays learned (it puts back the state S6b left changed) |

- [ ] **Step 1:** `git status --short src/training/Gear.ts`. If it is changed, or if `GEAR["priest:healer"]` differs from the gear
  in `tests/fixtures/sheets/priest-healer.json`'s read, stop. The other agent's gear change and Paritypri must be reconciled by
  the controller first.
- [ ] **Step 2:** `bash tools/parity-login.sh Paritypri`, then `node tools/parity-character.ts verify priest:healer`. It must print
  `[]`: the wand by hand in S7a1 and every other slot.
- [ ] **Step 3:** `node tools/parity-priest.ts setup raid`, stopped after the buffs (`--until buffs`). Then
  `node tools/parity-character.ts read priest:healer` into a scratch copy (move the written file to the scratchpad and
  `git checkout tests/fixtures/sheets/priest-healer.json`). Compare it with the fixture: equal, or the difference is a finding.
- [ ] **Step 4:** `node tools/parity-priest.ts config`. Rate.Mana must be 1 (runner.ts `MANA_RATE`) and MapUpdateInterval 10.
  Write SpellQueue.Enabled and SpellQueue.Window into the report: the probes depend on them.
- [ ] **Step 5:** the rest of `setup raid`, then `probe`. Expect:
  - the decoded PW:S with 6788 at the target, 59891 on her, 63944 on the raid and 56160 at the target;
  - Penance's 53007 go, MSG_CHANNEL_START 52988 and three 52985 heals;
  - a clock jitter of tens of ms.
- [ ] **Step 6: S6b's leftover** [Fable, 6 Dec 2026, S7b Q3], while the lock is still held. If the setup's print shows the S6b bot
  priest without 48066, 47515, 47788 or 33206: log that bot in (`.playerbots bot add <name>`), select it, `.learn` each missing
  spell, and read `character_spell` again (select-only): all four present. Then `.playerbots bot remove <name>`. Report the bot's
  name and the spells learned. This change is not in the snapshot: `restore` must not undo it.
- [ ] **Step 7:** `node tools/parity-priest.ts restore`; it must end without a difference. Run it a second time: it must again end
  without a difference and change nothing (Condition 2 of S7b Q3).

---

### Task 8: The raid capture (live, about 18 minutes, then `flash50`)

**Server state:**

| Changes | Restored by |
| --- | --- |
| the lock; Paritypri's spot, auras, learned kit spells, group; `.cheat power` in `flash50` | `restore` |
| nine bots summoned, grouped, passive, `.unaura all`; the warrior's 50720 unlearned | `restore`: strategies back, 50720 learned, bots removed |
| two temporary 32854 | `restore`: `.npc delete` (TempSummons also go at a restart) |

- [ ] **Step 1:** `node tools/parity-priest.ts setup raid`, then `raid --minutes 18` in the background. Watch it with
  `node tools/agent.ts state`, and use `--resume` after an interruption.
- [ ] **Step 2: Read it before writing tests.** Note in the report:
  - the heal log's caster of 33110 (the holder or Paritypri);
  - the Penance gap: 53007's go → 52988's channel start → the first 52985 heal → the next two;
  - every Divine Hymn tick's three targets against the health shares;
  - Renewed Hope's 63944 times against the PW:S casts;
  - the counts: heals per spell, crits, ticks, refusals 111 and 9, threat updates, PoM first jumps, `flash50`'s n.
- [ ] **Step 3:** `node tools/parity-priest.ts restore` (no difference).
- [ ] **Step 4: Stage:** `git add tests/fixtures/spells/paritypri-raid.json`.

---

### Task 9: The shields capture (live, about 20 minutes)

**Server state:**

| Changes | Restored by |
| --- | --- |
| the lock; Paritypri's spot, auras, kit spells, group | `restore` |
| bots summoned; the mage, the DK and three `mending` bots un-passived and fighting; a dead bot `.revive`d | `restore`: strategies back, bots removed |
| temporary Reavers 28242 and the area-spell creature | `.npc delete` at each segment's end and in `restore` |

- [ ] **Step 1: The area spell** [Fable, 6 Dec 2026, S7b Q1]. Criteria:
  - SCHOOL_DAMAGE, with fixed base points or a small range;
  - TARGET_SRC_CASTER with UNIT_SRC_AREA_ENEMY, radius ≥ 8 yd;
  - no other effect (no knockback, stun or periodic part), instant;
  - castable by a creature with `.cast self … triggered` (CC l.162–185).
  Search with `node tools/spell-dump.ts` on candidates. Record the chosen spell, the creature entry that casts it and the reason in
  the tool's comment. If none fits, the `window` segment uses only the two-Reaver timing, and the Task 9 report and the night
  report say exactly: "the 500 ms window was not verified by one damage source" [Fable, 6 Dec 2026, S7b review]. Task 19 lists it
  under "Not verified".
- [ ] **Step 2:** run the segments in order: `setup shields`; then `shields --segment break --minutes 5`, `self --minutes 4`,
  `aegis`, `window`, `mending`.
- [ ] **Step 3: Read it:**
  - each shield's absorbed total from apply to break;
  - Divine Aegis before PW:S in the same hit;
  - Rapture's 47755, 63654 and 63652 against the break times: the 12 s cooldown and the 500 ms window;
  - Inner Fire's charges per Reaver swing (and whether a fully absorbed swing takes one);
  - Focused Will's stacks per crit taken;
  - the PoM chains with their charges;
  - Borrowed Time after Shoot.
- [ ] **Step 4:** `restore`; stage `tests/fixtures/spells/paritypri-shields.json`.

---

### Task 10: The cooldowns capture (live, about 15 minutes)

**Server state:**

| Changes | Restored by |
| --- | --- |
| the lock; Paritypri's spot, auras, kit spells, group; her cooldowns (`.cooldown` before `hymn`'s casts) | `restore`; cooldowns lapse by themselves |
| bots summoned; the warrior passive around Pain Suppression; the mana users un-passived in `hymn` | `restore`: strategies back, bots removed |
| two temporary 32854 | `restore` |

- [ ] **Step 1:** `setup cooldowns`; the segments `suppress`, `infusion`, `focus`, `probe`, `hymn`, `regen`.
- [ ] **Step 2: Read it:**
  - each cooldown measure (`cooldownMeasures`);
  - the warrior's threat on both NPCs in the updates around each Pain Suppression;
  - the NPC swings at him with and without it;
  - Flash Heal's cast times under Power Infusion and Borrowed Time;
  - Hymn of Hope's targets and the members' maximum mana in the update values.
- [ ] **Step 3:** `restore`; stage `tests/fixtures/spells/paritypri-cooldowns.json`.

---

### Task 11: The cures capture (live, about 8 minutes), and the final restore

**Server state:**

| Changes | Restored by |
| --- | --- |
| the lock; Paritypri's spot, auras, kit spells, group | `restore` |
| bots summoned; `.aura` debuffs on members, buffs on the NPC | `restore`: `.unaura` on each, bots removed |
| one temporary 32854 | `restore` |

- [ ] **Step 1:** `setup cures`; the segments `disease`, `magic`, `offensive`.
- [ ] **Step 2: Read it:**
  - the dispel logs;
  - Frost Fever's last tick against its removal;
  - 10872's ticks every 3 s;
  - the two removed of three;
  - the offensive removals and the 86.
- [ ] **Step 3:** `restore`. Then confirm that the lock file is gone, that Paritypri's selects equal the first snapshot, and
  that `git status` shows only the four fixtures besides Tasks 1–6.
- [ ] **Step 4: Stage:** `git add tests/fixtures/spells/paritypri-cures.json`.

---

### Task 12: The view

**Files:**
- Create: `tests/parity-priest-view.ts`, `tests/parity-priest-view.test.ts`

- [ ] **Step 1: Read the engine paths the tests call,** with their lines:
  - heal.ts `launchHeal`, `critHeal`, `healingDone` and `healingTaken` (MOD_HEALING_RECEIVED of the caster, Grace);
  - absorb.ts `absorbDamage` and `orderRank`;
  - scripts/priest.ts `powerWordShieldAmount`, the Divine Aegis script, the PoM heal's `launchTarget`, `divineHymnTargets` and
    Hymn of Hope's sort;
  - specificMods.ts `rapture` and the glyph's 56160;
  - procs.ts aura 225 (PoM's jump), friendly.ts `mostHpMissingInRaid`;
  - cast.ts `preCastSpell`, `targetFits` (Weakened Soul), `cooldownOf` and `powerCostOf`;
  - auras.ts the periodic timer (EXTRA_INITIAL_PERIOD) and GetTotalTicks;
  - threat.ts `threatSpells` and `forwardAssistThreat`;
  - dispel.ts;
  - runner.ts `regenerate`.
  Then list every draw from the priest's random stream per event kind, in order: the heal roll, the crit roll, each proc's chance
  roll, Rapture's roll, the dispel's pick, the T10 2P's roll. Write the list in the view's head comment.
- [ ] **Step 2: The view** (`PriView`, after `PalView` and `DruidView`):
  - **Paritypri's sheet:** `sheetOf({ cls: "priest", role: "healer", race: 1, icc: false, enhancements: false, buffs })` from the
    auras the log shows on her at that packet. Inner Fire is held (S7a2 Task 10, held.ts): its charges come from the stack byte.
  - **Each member:** a player unit of its class, its group, its `PriMember.power`, and its health, maximum and mana from the update
    values at the packet. Mana users and the DK get the runner's state with that power type, so that Rapture's holder part reads it
    (specificMods.ts `casterState(holder)?.powerType`). Report the fields the heal path reads from a sheet. A member without a sheet
    gets a minimal one with its logged maximum health.
  - **The NPCs:** creatures as S3b's (32854) and S6b's (28242), with their threat maps from the first threat update.
  - **Auras per GUID** from `auraIntervals`, as engine Auras with their records:
    - absorb amounts are not logged, so a shield's amount is the engine's at its apply (the ledger, Task 14);
    - charges for PoM and Inner Fire, stacks for Grace and Focused Will.
  - **Positions** from the round's start (members `stay`).
  - `priAt(i)`, `unitAt(guid, i)`, `serverTimes`, and `toleranceOf(c, run) = MapUpdateInterval + that run's jitter`.
  - **The aura check:** an aura on Paritypri or a member that changes healing done or taken, crit, mana, absorbs or threat and that
    the view does not know is an error naming it and the packet. Any absorb, Weakened Soul, PoM, Renew, Grace or Inspiration whose
    caster is the bot priest is an error.
- [ ] **Step 3: The view's own check** (`tests/parity-priest-view.test.ts`):
  - In `priestLab` (tests/priest-helpers.ts) with members and an NPC, the engine's runner plays a fixed sequence: PW:S at a member,
    PoM, Penance, Flash Heal, a swing that breaks the shield, Divine Hymn.
  - Its events are turned into a `PriFixture`: goes, heals, ticks, energizes, aura updates with stacks and charges, channel starts,
    update values every 10 ms, damage logs with absorbs.
  - At each heal, `priAt` and `unitAt` must give the auras, health and power the engine held then, and the folds must give the
    engine's PoM chain and channel.
  If they differ, the view is wrong: fix the view.
- [ ] **Step 4:** `node --test tests/parity-priest-view.test.ts` passes.
- [ ] **Step 5: Stage:** `git add tests/parity-priest-view.ts tests/parity-priest-view.test.ts`.

---

### Task 13: The exact comparisons: heals and ticks

**Files:**
- Create: `tests/engine-pri-parity.test.ts`

Each part prints its count and its tolerance. "Equal" means equal; no amount has a tolerance. A failure is a finding for Task 18,
not a test to loosen.

- **(a) Every direct heal is one roll of the engine's chain:** Flash Heal, Binding Heal (both heals), Greater Heal, Prayer of
  Healing, Desperate Prayer, Penance's 52985, PoM's 33110, the glyph's 56160 and Divine Hymn's 64844.
  - Call `launchHeal` on the view's Paritypri and target at that packet. Some roll k of its range (`rollsGiving`), with the logged
    crit, gives the logged heal; `critHeal` applies when the heal crit.
  - The engine draws exactly the draws given.
  - 56160 and 70772 have no spell_bonus_data, so heal.ts uses its fallback (U l.9414–9452). Their exact match settles the open
    point.
- **(b) Every HoT tick** of Renew 48068 and Blessed Healing 70772: the engine's tick of the aura made at its apply, in order. The tick
  count per aura is equal, and each tick's time is within `toleranceOf`.
- **(c) Overheal:** the engine's `heal − min(heal, max − health)` with the view's health equals the logged overheal. A heal in an
  update with an unlogged change (a regeneration tick) counts as ambiguous, at most 10 % (S3b).
- **(d) Prayer of Healing's party only:** each cast's heal logs land on the target's group, within 30 yd (TARGET_UNIT_LASTTARGET_AREA_PARTY
  37), and equal the engine's party list as a set.
- **(e) PoM's 33110 with Twin Disciplines twice:** covered by (a). The test also prints the heal of the same roll with one
  application (the script's AddPct removed) and asserts that the logged value matches only the twice value. The printed ratio is
  the night report's.
- **(f) Penance's timing:** per Penance (`channelRuns`):
  - 53007's go → 52988's MSG_CHANNEL_START: the gap is logged and printed;
  - exactly three 52985 heals at the target;
  - the first at the channel's start (EXTRA_INITIAL_PERIOD, auras.ts) plus 52985's travel time (cast.ts travelTime, from the
    distance), the next two at +1000 and +2000 ms, each within `toleranceOf`;
  - the channel's end at +2000 ms.
  The engine's 1 ms start (S7a2, Fable's note) is compared with the logged gap. If the gap is ≥ one update, it is a finding for
  Task 18 (the runner's channel start).
- **(g) Divine Hymn's targets:** for each 64844 tick (heal logs in one update), the target set equals `divineHymnTargets` on the
  view's units within 40 yd: the raid's three lowest by health percent. The heal and its MOD_HEALING_PCT aura land on the same three
  (S l.988–1007).

---

### Task 14: The exact comparisons: shields, Divine Aegis, Rapture, PoM, Borrowed Time

In `tests/engine-pri-parity.test.ts`:
- **(h) PW:S's amount, with Borrowed Time's +40 %.** For each shield life that ends at a hit (`absorbHits`, the PW:S in `removed`)
  with no other absorb held: the sum of its absorbs equals `powerWordShieldAmount` at its apply's packet. The +40 % is the talent's
  DUMMY at icon 2899, always on with the talent (PRI l.666–668). The test prints the amount without it, which must differ.
- **(i) PW:S's refusals:** each SPELL_FAILED_TARGET_AURASTATE 111 came at a target holding 6788 (SI l.1860). Each AURA_BOUNCED 9 came
  at a target whose held shield is stronger than the engine's new amount (PRI l.744–760). The engine's checkCast at those packets
  gives the same refusals, and no logged accepted PW:S is refused by it.
- **(j) Weakened Soul:** every accepted PW:S puts 6788 on its target in the same update, 15 s (S l.9172–9180; `auraIntervals`), as
  the engine's precast does; no other cast does.
- **(k) Divine Aegis:** for each crit heal of hers (any of (a)), 47753 comes on the target in the same update. Its amount is checked
  through the breaks:
  - each 47753 life that ends at a hit sums its absorbs to `min(30 % × logged heal (overheal included) + the held amount, level × 125)`
    (PRI l.218–226);
  - stacking: a second crit before the break adds to the held amount;
  - the `aegis` segment's capped breaks absorb exactly 10 000.
- **(l) The absorb order and the countdown:** in each hit with both held, the engine's `absorbDamage` on the view's holder, with the
  shields at their ledger amounts (Divine Aegis first, absorb.ts orderRank, SpellAuraEffects.h l.351–404), gives the logged absorbed
  and removes the same auras in that update. The ledger carries each shield's remaining amount from hit to hit.
- **(m) Rapture** (SA l.1773–1832), at each break (`removed` holding a PW:S of hers):
  - the engine's `rapture` with the ledger's cooldown state gives 47755 to her (2.5 % of her maximum mana: amount + 0.5, l.1793–1803)
    and the holder's gain: 63654 at 2 % of the holder's maximum mana, 63652 for the DK; the logged energizes are the same;
  - its cooldown: a break 500 ms to 12 s after the first proc gives nothing, and one within 500 ms gives mana again without moving
    the end (l.1780–1790). The test counts each case and requires at least 2 window procs and 5 refused ones;
  - a shield that expires (30 s) or is replaced gives nothing.
- **(n) Prayer of Mending's jumps** (`pomChains`): for each link with a jump, `mostHpMissingInRaid(view, holder, 20 with the radius
  mods, 0)` at the heal's packet is the logged next holder. Ties are named as [I] (raid order) and counted; a tie that went the
  other way is a finding, not a failure. Each link's charges are one less (5, 4, …, SAE l.7076–7086). The 33110 heal is (a)'s.
- **(o) Borrowed Time** (`auraIntervals` of 59891 on her):
  - every PW:S hit applies or refreshes it;
  - it survives an instant PW:S, Inner Focus and Shoot (non-magic) (SAE l.1249–1253; the proc row −59887, ProcFlags 0 → the DBC's
    0x14000);
  - the next cast-time magic spell (Flash Heal, Greater Heal, Binding Heal, Prayer of Healing) removes it at its cast phase;
  - that spell's SPELL_START cast time equals the engine's with +25 % haste.
- **(p) Inner Fire's charges and Focused Will:**
  - 48168's stack byte falls by one per Reaver hit the engine counts (spell_proc 48168: damage; procFlags 0x2A8). The test prints
    whether a fully absorbed swing took one;
  - every crit taken brings 45242 with the engine's stacks. A level-80 attacker rarely crits a level-80 player, so the samples may
    be few [Fable, 6 Dec 2026, S7b Q1]: the test prints n (crits taken, 45242 applications seen), and Task 19's night report
    states it. An n of 0 is not a pass: the check is then reported as not verified.

---

### Task 15: The exact comparisons: mana, cooldowns, threat, Pain Suppression, Renewed Hope, the hymns, the cures

In `tests/engine-pri-parity.test.ts`:
- **(q) Mana:**
  - an instant's `start.power − go.power` (same update) equals `powerCostOf`:
    - Mental Agility −10 % on instants;
    - Soul Warding −15 % on PW:S;
    - Improved Flash Heal −15 % and the glyph on Flash Heal;
    - Inner Focus's 0;
    - Power Infusion's −20 % (aura 72, by school mask);
  - a cast-time spell's difference is the cost less the regeneration over its cast, within `manaToleranceOf`;
  - the energizes: 47755, 63654, Revitalized 71584's, and Hymn of Hope's 64904 (3 % of the raised maximum);
  - regeneration per window between known values (S3b's (j)): Meditation's 50 % within 5 s of a spend (aura 134), the full rate
    after; in and out of combat in `regen`. `flash50` is excluded (`.cheat power`).
- **(r) The cooldowns** (`cooldownMeasures`): each measured end equals the engine's `cooldownOf` (cast.ts) within `toleranceOf`:
  - PW:S 0 (category 4 s − Soul Warding 4 s);
  - Penance 7600 (S7a2's base × mul + flat, P l.10109–10112), against the spec's 8000;
  - Power Infusion 96 s, Pain Suppression 144 s;
  - Inner Focus 144 s **from its SMSG_COOLDOWN_EVENT** (SA l.490–530; Aspiration applied).
- **(s) Threat** (S6b's (n) method): for each NPC threat update listing Paritypri, her value equals `uint32(engine threat × 100)`,
  summed in f32 from her logged events in the server's order:
  - heals on the tank (0.5 × effective, TM l.772–797, split over the two NPCs);
  - Binding Heal's spell_threat pct 0.5 on its heal part (SP spell_threat 32546);
  - HandleThreatSpells' SpellLevel for PW:S and the other positive casts, forwarded (S l.5790–5845, l.5832), PW:S on herself
    included [Fable, 6 Dec 2026, S7b Q2];
  - 56160's heal;
  - energizes on herself without modifiers (U l.8203);
  - the dispel's 0 forward (SE l.2797–2798).
  **PoM's threat:** the logged values say whose it is, the holder's or hers. The engine's choice must be the same.
  An event within `toleranceOf` of an update may fall on either side (at most 10 % ambiguous). No heal on a passive member changes
  either NPC's value.
- **(t) Pain Suppression:**
  - each NPC swing at the warrior while 33206 is held equals one roll of the engine's creature swing chain (S2b's `swingOf`) with the
    −40 % taken, and without it otherwise;
  - the warrior's threat on both NPCs at the first update after the application equals the last one before it (44416 inert, SA
    l.242–282) [Fable, 6 Dec 2026, Q1]. The segment held him passive, so his threat stood still.
- **(u) Renewed Hope:** each 63944 application follows a PW:S hit of hers in the same update, and none comes within 15 s of the
  previous (spell_proc −57470, cooldown 15000; SP updates 2026_02_18_01 l.510).
- **(v) Hymn of Hope** (PRI l.338–368): each 64904 tick's three targets are the engine's three lowest by mana percent among the mana
  users within range. The maximum mana rises by 20 % (MOD_INCREASE_ENERGY 35, the update values) before the 3 % energize, which is of
  the raised maximum. At the aura's end the mana above the old maximum is cut (S7a2's tests).
- **(w) The cures:**
  - Abolish Disease's go removes 67767 in its update (SMSG_SPELLDISPELLOG), and Frost Fever's ticks stop then;
  - 10872 ticks every 3 s for 12 s (4) and removes a fever applied after the cast at its next tick;
  - Dispel Magic at a friend removes exactly 2 of 3 harmful magic auras (which two is the server's random pick: counted, [I]);
  - at the NPC it removes up to 2 beneficial magic auras, and with none left SMSG_CAST_FAILED 86 (S l.6289–6330);
  - the engine's dispel.ts gives the same counts and the same refusal.

- [ ] **Run:** `node --test tests/engine-pri-parity.test.ts`. All PASS, or each failure goes to Task 18 with its packet, the engine's
  values and the view's auras printed.
- [ ] **Stage:** `git add tests/engine-pri-parity.test.ts`.

---

### Task 16: The coarse statistics

**Files:**
- Create: `tests/engine-pri-parity-stats.test.ts`

S2b's method: the z of an observed count against the sum of the engine's chances at each moment (the view), BAND 4.5. Each test prints
n, observed, expected and z.
- **Heal crits:** each direct heal of (a) against the engine's crit chance (Holy Specialization +5 % holy, Focused Will +3 %, Inner
  Focus +25 % when held).
- **Renewed Hope's +4 %:** Greater Heal and Penance at Weakened Soul holders, against the engine's chance with the +4 % (rolls.ts
  classScriptCrit). The file's head says this band cannot see 4 points at this n [Fable, 6 Dec 2026, S7b Q5]. Flash Heal's exclusion is the class
  mask's, `tests/engine-pri-heals.test.ts`.
- **Improved Flash Heal's crit part:** `flash50`'s Flash Heals (targets at or below 50 %) against the engine's chance without the
  +10 % (inert in AzerothCore as written, U l.9037–9041) [Fable, 6 Dec 2026, Q9]. Only heals at targets without Weakened Soul
  6788 and with no Inner Focus 14751 held count (the segment's conditions); the test drops any other and prints how many
  [Fable, 6 Dec 2026, S7b Q5]. The file and the night report call it coarse: about 4.5 σ for 10 points at n ≈ 400.
- **The T10 2P's 33 %:** each Flash Heal against Blessed Healing 70772's applications (spell_proc 70770).
- **Althor's Abacus' 30 %:** each heal event the engine lets roll, against Echoes of Light 71610.
- **Purified Lunar Dust's 10 %:** each cast the engine lets roll, against Revitalized 71584.
- **Grace's 100 % and Inspiration on a crit** are exact, not statistics: each Flash Heal, Greater Heal and Penance heal applies or
  refreshes 47930 on its target (one target at a time, SPELL_ATTR5_LIMIT_N), and each crit of the listed heals brings 15359 (S5's
  cast list in the engine; the reference's aura on the target). Write these two in `tests/engine-pri-parity.test.ts` as (x).

Known limits in the file's head: the n of each band and the smallest difference it sees.

- [ ] **Run:** `node --test tests/engine-pri-parity-stats.test.ts`. A z at or above the band is a finding; do not widen it.
- [ ] **Stage:** `git add tests/engine-pri-parity-stats.test.ts tests/engine-pri-parity.test.ts`.

---

### Task 17: The priest mutant suite

**Files:**
- Modify: `tools/parity-mutants.ts`, `tests/parity-mutants.test.ts`

- [ ] **Step 1: The suite.** `Suite` gains `"priest"`, and the head comment's usage line names it:

```ts
export const R_EXACT = "tests/engine-pri-parity.test.ts", R_STATS = "tests/engine-pri-parity-stats.test.ts", R_VIEW = "tests/parity-priest-view.test.ts";
// SUITES: { …, priest: [R_EXACT, R_STATS, R_VIEW] }
const PRIEST = "src/engine/spells/scripts/priest.ts", SPECIFIC = "src/engine/spells/specificMods.ts", FRIENDLY = "src/engine/spells/friendly.ts";
```

- [ ] **Step 2: The mutants.** Each `find` must occur exactly once; `tests/parity-mutants.test.ts` asserts it, and Step 3 corrects any
  text that moved. They were read on 6 Dec 2026:

```ts
  { suite: "priest", name: "PW:S without Borrowed Time's 40 %", file: PRIEST, find: "if (borrowed) bonus = f(bonus + f(f(1 * borrowed.amount) / 100));", replace: "", fails: [R_EXACT] },
  { suite: "priest", name: "no Weakened Soul after PW:S", file: CAST, find: "if (!isPositiveSpell(spellInfo(ex))) precast = ex;", replace: "", fails: [R_EXACT] },
  { suite: "priest", name: "Divine Aegis from the effective heal", file: PRIEST, find: "Math.trunc(c.ev.heal ?? 0) * f(c.amount(0))", replace: "Math.trunc(c.ev.gain ?? 0) * f(c.amount(0))", fails: [R_EXACT] },
  { suite: "priest", name: "Divine Aegis without its cap", file: PRIEST, find: "absorb = Math.min(absorb, target.level * DIVINE_AEGIS_CAP_PER_LEVEL);", replace: "", fails: [R_EXACT] },
  { suite: "priest", name: "Rapture without its 500 ms window", file: SPECIFIC, find: "if (end - at <= RAPTURE_WINDOW_DELAY) return;", replace: "return;", fails: [R_EXACT] },
  { suite: "priest", name: "Rapture without its cooldown", file: SPECIFIC, find: "} else state.cooldowns[rank] = at + RAPTURE_COOLDOWN;", replace: "}", fails: [R_EXACT] },
  { suite: "priest", name: "Rapture's holder gets 2.5 %", file: SPECIFIC, find: "Math.fround((holder.maxPower ?? 0) * 2) / 100", replace: "Math.fround((holder.maxPower ?? 0) * 2.5) / 100", fails: [R_EXACT] },
  { suite: "priest", name: "PoM jumps to the lowest health percent", file: FRIENDLY, find: "const missing = u.maxHp - u.hp;", replace: "const missing = (u.maxHp - u.hp) / u.maxHp;", fails: [R_EXACT] },
  { suite: "priest", name: "Twin Disciplines once on PoM", file: PRIEST, find: "for (const first of [TWIN_DISCIPLINES_R1, SPIRITUAL_HEALING_R1, DIVINE_PROVIDENCE_R1])", replace: "for (const first of [SPIRITUAL_HEALING_R1, DIVINE_PROVIDENCE_R1])", fails: [R_EXACT] },
  { suite: "priest", name: "Penance with two heals", file: AURAS, find: "\n      const initial = hasAttr(spell, EXTRA_INITIAL_PERIOD);", replace: "\n      const initial = false;", fails: [R_EXACT] },
  { suite: "priest", name: "Divine Hymn by missing health", file: PRIEST, find: "[...kept].sort(byHealthPct).slice(0, DIVINE_HYMN_TARGETS)", replace: "[...kept].sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp)).slice(0, DIVINE_HYMN_TARGETS)", fails: [R_EXACT] },
  { suite: "priest", name: "the glyph's heal at 25 %", file: SPECIFIC, find: "const heal = Math.trunc((glyph.amount * aura.amounts[0]) / 100);", replace: "const heal = Math.trunc(((glyph.amount + 5) * aura.amounts[0]) / 100);", fails: [R_EXACT] },
  { suite: "priest", name: "Pain Suppression's 44416 takes 5 % threat", file: AURAS, find: "    if (!linked.effects.some((e) => AURA_EFFECTS.has(e.effect))) continue;", replace: "    if (!linked.effects.some((e) => AURA_EFFECTS.has(e.effect))) { if (link === 44416) for (const u of Object.values(world.units)) if (u.threat?.[target.id] !== undefined) u.threat[target.id] = Math.fround(u.threat[target.id]! * 0.95); continue; }", fails: [R_EXACT] },
  { suite: "priest", name: "Inner Focus's cooldown from the cast", file: CAST, find: "if (cooldown && !hasAttr(spell, COOLDOWN_ON_EVENT)) state.cooldowns[spell.id] = at + cooldown;", replace: "if (cooldown) state.cooldowns[spell.id] = at + cooldown;", fails: [R_EXACT] },
  { suite: "priest", name: "Blessed Healing over 4 ticks", file: PRIEST, find: "const BLESSED_HEALING = 70772, BLESSED_HEALING_TICKS = 3;", replace: "const BLESSED_HEALING = 70772, BLESSED_HEALING_TICKS = 4;", fails: [R_EXACT] },
  { suite: "priest", name: "Grace counted on another healer's heals", file: HEAL, find: "(e) => e.source === caster.id && isAffected(spell, e.family, e.classMask)", replace: "(e) => isAffected(spell, e.family, e.classMask)", fails: [],
    expectedSurvivor: "no other healer heals in the captures: every bot but the warrior is passive", killedBy: "tests/engine-pri-heals.test.ts" },
```

  Add one mutant for each part Task 13–15 found worth guarding. If the view's own check catches a mutant first, `fails` names
  R_VIEW too.
- [ ] **Step 3: Check the texts and the expected survivor:**
  - `node --test tests/parity-mutants.test.ts`, then fix any `find` to the source;
  - Penance's mutant must give two heals in `tests/engine-pri-penance.test.ts`. If it does not, change its `find` to the tick
    count, auras.ts GetTotalTicks's `const initial` (l.414), and say so;
  - the Grace survivor's `killedBy` must fail with it. If `tests/engine-pri-heals.test.ts` has no test of Grace from another
    caster, add one there: a second runner priest's Flash Heal at a target holding Stalorent's 47930 gets no +3 % per stack
    (U l.9578–9584: MOD_HEALING_RECEIVED of this caster).
- [ ] **Step 4: Run:** `node tools/parity-mutants.ts --suite priest`, then `node tools/parity-mutants.ts` (all suites). Every priest
  mutant is killed except the named survivor. A survivor is a finding: strengthen the comparison, never the mutant; or mark it
  `expectedSurvivor` with the reason and a `killedBy`.
- [ ] **Step 5: Stage:** `git add tools/parity-mutants.ts tests/parity-mutants.test.ts tests/engine-pri-heals.test.ts`.

---

### Task 18: The findings: a fix or a Fable question for every check that disagrees

Work through every failing comparison or band from Tasks 13–17 in this order, one finding at a time:
1. **The view or the fold first.** Rerun the view's own check (Task 12 Step 3) on a lab case shaped like the failing packet. A
   view or fold error is fixed there, with no engine change.
2. **Find the server's rule** that produced the logged value: file and line in `.pb-build/src/server`.
3. **The engine differs from that code:** fix the engine at its source with the line cited (`src/` is free after Task 11). Then run:
   - the failing test, `npm test`, `npx tsc --noEmit -p .`;
   - `node tools/golden.ts`: `all 36 runs identical`. Stalorent is a model in every fight, so a priest fix cannot move golden. A
     generic fix in heal.ts, absorb.ts, auras.ts or cast.ts can. If golden moves, the task stops: do not update golden, and
     report NEEDS_CONTEXT with the first differing event (run, step, event, golden's and the new value) and the fix that moved
     it [Fable, 6 Dec 2026, S7b review]. S7b has no declared golden step;
   - the sims for Deathwhisper and Marrowgar
     (`node tools/sim.ts --dps --playbook server/playbooks/<boss>.json --start pull --difficulty 10n --seconds 600 --seeds 1,7,42`),
     before and after: byte-identical.
4. **The engine follows an earlier decision and the reference differs:** report NEEDS_CONTEXT with the packet, the AzerothCore line
   and a recommendation (normally: follow the reference, since it runs AzerothCore's code). The decisions that may meet this:
   - Borrowed Time not consumed by an instant (S7a1, SAE l.1249–1253);
   - Twin Disciplines twice on 33110 (spec, Prayer of Mending);
   - 44416 inert [Fable, 6 Dec 2026, Q1];
   - Improved Flash Heal's crit part inert [Q9];
   - Penance's 7600 against the spec's 8000;
   - a heal's value from the original caster where AzerothCore uses m_caster (runner.ts, S7a2's open point);
   - the 1 ms channel start [Fable's S7a2 note];
   - the ties [I] (PoM by raid order, the hymns by unit id).

   The points already open against Rising Gods, 44416 and Improved Flash Heal's crit part, stay open even when the reference
   agrees with AzerothCore [Fable, 6 Dec 2026, S7b review]: the reference runs AzerothCore's code, so its agreement does not
   settle what Rising Gods does. The night report lists both as open against Rising Gods.
5. **The reference cannot decide** (n too small, a random pick): a named [I] or coarse point in the night report, not a fix.

Each fix or answer is listed in the night report with its line. Stage every changed file with its test.

---

### Task 19: The night report and the gates

**Files:**
- Modify: `docs/NIGHT-REPORT.md`, `src/engine/spells/runner.ts` (the open-points header)

If this plan runs in a branch worktree, the parallel-branches rule applies. The entry goes to `docs/night-report-<branch>.md`,
and runner.ts's header is changed only after the merge.

- [ ] **Step 1: Append "Discipline Priest S7b: parity with the reference server (date)"**, as S6b's entry:
  - **Built:** the wand fix; the decoders; the folds; the lock; the tool and its commands; the view.
  - **The setup:**
    - Paritypri after a fresh login, `verify`, the sheet re-read;
    - GM Island and `.mgt raid heal`, the groups, the passive bots;
    - the NPCs and the Reavers; the area spell chosen;
    - `.damage`'s plan, `.cheat power` in `flash50`, no god mode, `.gm off`.
  - **The values read:** Rate.Mana, MapUpdateInterval and the spell queue; the clocks (jitter per run) and the tolerances used.
  - **The captures:** a table as S6b's (packets, runs, content) and the counts, among them:
    - heals per spell, crits, ticks, shields broken, Divine Aegis caps;
    - Rapture procs, window procs and refused ones;
    - PoM chains and jumps, ties;
    - probes, threat updates and the ambiguous share.
  - **What the captures showed about AzerothCore:**
    - 33110's logged caster;
    - Penance's gap;
    - PoM's threat;
    - Inner Fire on a fully absorbed swing;
    - Borrowed Time after Shoot and Inner Focus;
    - the measured cooldowns;
    - 44416.
  - **Findings:** each fix with its line, and each Fable answer.
  - **The mutants:** killed, and the survivor with its reason.
  - **Open [I] points** and **coarse points** [Fable, 6 Dec 2026, S7b Q5].
  - **Open against Rising Gods:** 44416 and Improved Flash Heal's crit part, whatever the reference showed [Fable, 6 Dec 2026,
    S7b review].
  - **Focused Will's n:** crits taken and 45242 applications seen (14p) [Fable, 6 Dec 2026, S7b Q1].
  - **Not verified:**
    - Rapture's 500 ms window by one damage source, if Task 9 Step 1 found no area spell: the sentence "the 500 ms window was not
      verified by one damage source", verbatim;
    - Focused Will, if 14p saw no crit taken;
    - Rapture's rage and energy (not built, kept off the captures);
    - Holy and Shadow;
    - Rising Gods;
    - the browser (S7b shows nothing new);
    - the grid's visiting order for ties.
  - **The restores:** each capture's restore check, and S6b's leftover.
  - **The checks.**
- [ ] **Step 2: runner.ts's "Open points S7a1 and S7a2 add":** replace each "S7b checks it on the reference" or "S7b reads" with
  what S7b found, in one line each, with the fixture named. Add "Open points S7b adds" for new [I] points.
- [ ] **Step 3: Gates:**
  - `npm test`;
  - `npx tsc --noEmit -p .`;
  - `node tools/golden.ts`: `all 36 runs identical`;
  - `node tools/parity-mutants.ts`: dk, druid, buffs, paladin and priest, all exit 0, with the counts written in the entry.
- [ ] **Step 4: Line endings:** `git diff --cached --stat` and a check that no staged file holds CR (`git diff --cached | grep -c $'\r'`
  prints 0).
- [ ] **Step 5: Stage:** `git add docs/NIGHT-REPORT.md src/engine/spells/runner.ts`.

---

## Self-review (written with the plan)

**The spec's S7b, covered:**
- **Capture 1, raid healing:** Task 8, the `raid` capture with `bounce` and `flash50`.
  - Members brought down by `.damage` in two groups: `priHurtPlan`.
  - Two NPCs on the healed tank: the split, (s).
  - Every listed spell is in `roundPlan`.
- **Capture 2, shields breaking:** Task 9, the `shields` capture.
  - The attacking NPC is a Reaver [Fable, 6 Dec 2026, S7b Q1].
  - Two shields broken by one hit: `window`.
  - Inner Fire's charges and Focused Will: `self`.
- **Capture 3, cooldowns:** Task 10.
- **Capture 4, cures:** Task 11.
- **Added for the night reports:** the non-magic instants (Shoot, Inner Focus); PoM's chains (`mending`); Divine Aegis's cap
  (`aegis`); the probes for each cooldown; Hymn of Hope's mana spread (`hymn`); `flash50`.
- **Exact:**
  - heals and ticks → 13a–d, f, g;
  - PoM's Twin Disciplines → 13e;
  - PW:S's amount and refusals → 14h–j;
  - Divine Aegis → 14k;
  - order and countdown → 14l;
  - Rapture → 14m;
  - PoM's jumps → 14n;
  - Borrowed Time → 14o;
  - mana → 15q; cooldowns → 15r; threat (Binding Heal's half, PW:S's cast threat, PoM's) → 15s;
  - Pain Suppression → 15t; Renewed Hope → 15u; Hymn of Hope → 15v; cures → 15w; Grace and Inspiration → (x).
- **Coarse:** Task 16.
- **Mutants:** every example of the spec's list is in Task 17, plus 44416 (the S7a2 plan's Question 1), the cap, the glyph,
  Inner Focus's event and Blessed Healing.
- **The night reports' list:**
  - Borrowed Time with an instant and a non-magic instant → 14o;
  - Renewed Hope on Flash Heal → Task 16 [Fable, 6 Dec 2026, S7b Q5];
  - Penance's timing and gap → 13f; its cooldown → 15r;
  - PoM with Twin Disciplines twice → 13e;
  - Divine Hymn's targets → 13g; Hymn of Hope's mana → 15v;
  - Pain Suppression's threat → 15t; Inner Focus's cooldown → 15r;
  - the wand gap → Task 1.

**Where exactness has a tolerance, and why:** times within one update plus the run's jitter; mana per window between known values
(S3b); threat events and overheals on an update's edge (either side, at most 10 % ambiguous); cooldowns within one update of the
queued probe's go. Every amount is exact.

**Risks:**
- the passive bot priest casting after all (the view's check, the capture's stop);
- passive bots dying to Reavers (`.revive`, segment breaks);
- the packet log overflowing with ten members (5 s reads);
- the area spell not found (the two-Reaver timing stays);
- the spell queue's window making the first probe accepted (then the measure has only an upper bound, and the test says so);
- the parallel Gear.ts change (Task 7 Step 1).

**Placeholders:** the steps that say "read" name the function or line to read. The rule each comparison applies is fixed; only a
line number may move.

**Types:**
- `gearSlots`, `missingGear` (Task 1);
- `decodeChannelStart`, `decodeChannelUpdate`, `decodeCooldownEvent`, `decodeSpellDispelLog`, `decodeDispelFailed` (Task 2);
- `FoldPacket`, `AuraInterval`, `auraIntervals`, `AbsorbHit`, `absorbHits`, `PomLink`, `PomChain`, `pomChains`, `ChannelRun`,
  `channelRuns`, `Probe`, `CooldownMeasure`, `cooldownMeasures` (Task 3);
- `Lock`, `LOCK_PATH`, `lockHolder`, `takeLock`, `releaseLock` (Task 4);
- `SPELL`, `AURA`, `LOGGED`, `PRI_KIT`, `SHIELD_HOLDERS`, `KEPT_PRI`, `At`, `Step`, `Round`, `roundPlan`, `priHurtPlan`,
  `probeTimes`, `PriCapture`, `PriSegmentKind`, `PriPacket`, `PriSegment`, `PriMember`, `PriFixture` (Task 5);
- `PriView`, `priAt`, `unitAt`, `toleranceOf` (Task 12);
- `R_EXACT`, `R_STATS`, `R_VIEW` and the suite `priest` (Task 17).
