# Night report: Frost Death Knight S12a1 (branch frost-dk)

Plan: `docs/superpowers/plans/2026-12-07-frost-dk-s12a1.md`. Kalexand, Draenei Frost DK. Nothing is committed. The controller
commits S12a1.

**Status:** Tasks 1–9 and 11 are done. **Task 10 (Horn of Winter) is NEEDS_CONTEXT**; see below. Its 57623 is not in the kit, and
`FIXED_SHARE["deathknight:melee"]` keeps it.

## What S12a1 built, one line a task

1. **Task 1:**
   - The premade, captured as a reference sheet: Parityfdk on the shared server, written to `tests/fixtures/sheets/deathknight-melee.json`.
   - The parity row `deathknight:melee` (race 11).
   - The off hand's damage range and expertise in the parity test and in tools/parity-drive.ts.
   - `sheet.weaponEnchantProcs`, and an error for an enchant type the sheet does not read (PlayerStorage.cpp l.4414–4784).
   - checkKit refuses a runner holding a type-1 weapon enchant until S12a2.
2. **Task 2:** Obliterate:
   - diseasesByCaster mode 1, which consumes the diseases (U l.5921–5975);
   - the Annihilation roll and Effects[2]'s disease bonus (SE l.3741–3757);
   - the glyph and the T10 2P as the code has them.
3. **Task 3:**
   - Icy Touch, Plague Strike, Blood Strike;
   - class script 7277 (Merciless Combat, Tundra Stalker) in the spell path (damage.ts) and the melee path (melee.ts);
   - Glacier Rot in both paths. The stale citation is gone, and DONE_SCRIPTS_NOT_BUILT loses 7277.
4. **Task 4:** The off-hand strikes and Threat of Thassarian:
   - `spell_dk_threat_of_thassarian`, with its GetSpellWithRank over the off-hand chains (SCRIPT_RANK_CHAINS 66198, 66196, 66215, 66188);
   - **the equipment check of a passive item aura**: Aura::GetProcEffectMask SA l.2349–2387, built in procs.ts `equipmentFits`. 66192 needs a one-hand weapon.
5. **Task 5:** Frost Strike. It joined the kit in Task 3; this task pins it with tests.
6. **Task 6:** Howling Blast:
   - the "split" target kind now builds SCHOOL_DAMAGE (cast.ts targetKind);
   - DUMMY_NO_EFFECT "51411:0".
7. **Task 7:** Killing Machine:
   - the AuraScript `calcSpellMod` hook (hooks.ts) and mods.ts `spellModMask` (AuraEffect::CalculateSpellMod SAE l.690–711);
   - `spell_dk_killing_machine` and `spell_gen_no_offhand_proc`;
   - MELEE_SPECS gains `deathknight:melee`.
8. **Task 8:** Rime, Freezing Fog, Chill of the Grave:
   - procs.ts `runProcScripts` runs every script's proc hooks of an aura (Fable's Q3); it replaces scriptOf, procScriptName and hook;
   - `spell_dk_rime`.
9. **Task 9:**
   - Blood of the North's death runes: the icon-3041 path is now tested;
   - the kit gains Pestilence 50842, Blood Tap 45529, Empower Rune Weapon 47568, Mind Freeze 47528 and Death and Decay 49938.
10. **Task 10:** Horn of Winter. NEEDS_CONTEXT, nothing built.
11. **Task 11:** The kit test, the mutants and sims before and after, the gates, and this report.

The kit is `[51425, 49909, 49921, 49930, 55268, 51411, 50842, 45529, 47568, 47528, 49938]`.

## Tests added

- `tests/frost-helpers.ts`
- `tests/engine-fdk-sheet.test.ts`
- `tests/engine-fdk-obliterate.test.ts`
- `tests/engine-fdk-talents.test.ts`
- `tests/engine-fdk-off-hand.test.ts`: the plan's 6 tests, plus 2 for the equipment check.
- `tests/engine-fdk-frost-strike.test.ts`
- `tests/engine-fdk-howling-blast.test.ts`
- `tests/engine-fdk-killing-machine.test.ts`
- `tests/engine-fdk-rime.test.ts`
- `tests/engine-proc-scripts.test.ts`
- `tests/engine-fdk-death-runes.test.ts`
- `tests/engine-fdk-kit.test.ts`

Changed: `tests/engine-sheet-parity.test.ts`. Its new row is `deathknight:melee`. Melee hit and spell hit now compare the rating part
only, because GetCombatRatingBonus is the rating alone (SS l.871–888). It also gains the off hand's range and expertise.

## Numbers checked

**The gates after each task** (npm test, tsc, golden):

| After task | npm test (tests / pass / fail) | tsc | golden |
| --- | --- | --- | --- |
| 1 | only the fixed-share test failed; fixed by FIXED_SHARE `deathknight:melee: [57623]` | clean | all 36 runs identical |
| 2 and 3 | 2009 / 2006 / 0 | clean | all 36 runs identical |
| 4 and 5 | 2021 / 2018 / 0 | clean | all 36 runs identical |
| 6 and 7 | 2030 / 2027 / 0 | clean | all 36 runs identical |
| 8 | 2038 / 2035 / 0 | clean | all 36 runs identical |
| 9 | 2042 / 2039 / 0 | clean | all 36 runs identical |
| 11 (final) | 2044 / 2041 / 0 (2 skipped, 1 todo; perf test passing) | clean | all 36 runs identical |

- After Tasks 2 and 3, the perf test (criterion 2) failed once under CPU load. Run alone, it passed twice.
- Golden stayed identical after Task 7's MELEE_SPECS change. That is the proof that only enabled bots swing ("code differs" item 6).

**The mutants** (`node tools/parity-mutants.ts --suite …`). Before (at efb4987) and after are the same, and every run exited 0:

| Suite | Before | After |
| --- | --- | --- |
| dk | 16 killed, 1 expected survivor of 17 | 16 killed, 1 expected survivor of 17 |
| druid | 20 killed, 1 expected survivor of 21 | 20 killed, 1 expected survivor of 21 |
| buffs | 2 killed of 2 | 2 killed of 2 |
| paladin | 15 killed, 2 expected survivors of 17 | 15 killed, 2 expected survivors of 17 |

There is no priest suite in this tree.

**The sims.** Deathwhisper and Marrowgar 10n at seeds 1, 7 and 42, 600 s, with `--dps`. The "before" files were made in a temporary
worktree at efb4987, which has since been removed. `cmp` of each after file against its before file printed nothing: both are
byte-identical.

## The capture and the server state

- **Made:** one new character, Parityfdk (guid 109, account 2, Draenei Death Knight), created through the glue UI.
- **Changed on that character only:** level 80, `.maxskill`, reputation 1156, the spec's talents and glyphs, Kalexand's gear (two Havoc's
  Call 50012), and the fixture's buffs through `.aura`.
- **Restored:** logged out and the tab closed.
- **Not changed:** no config, no other character, no creatures.
- **Kept on purpose:** Parityfdk, for S12b. It is not deleted.
- **Not used:** server/runtime/ and `.env`.

## Where AzerothCore or the data differed from the plan

- **Task 1:**
  - Kalexand's two Havoc's Call are the same item, 50012. It is not unique-equipped (no 0x80000 flag), so the test checks one item in both
    hands, not the plan's `notEqual`.
  - The server gives a Draenei DK Heroic Presence 6562, while RACIALS[11] has 28878. Their effects are identical. Open point.
  - ApplyEnchantment is in PlayerStorage.cpp l.4414–4784, not P l.5045–5250.
- **Task 2:** The tests use sheets without Merciless Combat 49538 and Tundra Stalker 50130. Tundra Stalker's 15 % with Frost Fever
  would mix into the disease ratios.
- **Task 4:**
  - 66192 has EquippedItemClass 2 (weapon), subclass mask 41105. Its proc needs AzerothCore's equipment check (SA l.2349–2387). The
    plan did not foresee this. It is built:
    - the weapon of the event's attack type: DamageInfo::GetAttackType, and Spell::m_attackType S l.629–647;
    - no item without a DamageInfo;
    - nothing in a feral form;
    - Item::IsFitToSpellRequirements, Item.cpp l.878–912.
  - ProcEvent gains `hand` for a white swing. The armour-class (shield) check and a ranged attack's are errors, not built.
  - The off-hand Obliterate 66974 carries Obliterate's family flag and its own e2 DUMMY 25. EffectWeaponDmg's Obliterate branch
    therefore applies to it as well: the disease bonus, the Annihilation roll and the consumption. DUMMY_NO_EFFECT gains "66974:2".
  - The off-hand Death Strike 66953 has e2 DUMMY, and only the chain -49998 has spell_dk_death_strike. So it heals nothing:
    DUMMY_NO_EFFECT "66953:2".
  - Every off-hand strike joins POSITIVITY_CHECKED: all are negative, at target 6.
  - `spellWithRank` uses `chainOf(id)` directly: the R1 constants are first ranks. This is the plan's fallback; `firstRankOf` refuses
    unexported first ranks.
- **Task 5:**
  - The tests passed at Step 2, because 55268 was already in the kit (Task 3).
  - The armour test is rewritten against meleeSpellDamageTaken, which holds the armour step. weaponEffectDamage has none, so changing
    the dummy's armour there would test nothing. The test now shows that Obliterate's physical 1000 is reduced and Frost Strike's is not.
- **Task 6:**
  - The "split" kind threw for SCHOOL_DAMAGE. It is built now: launchDamage already adds only the effects of the target's mask.
  - In the cooldown test, the lab's cast happens in its first step (at 0), and the step's events carry its end (50). The test asserts
    8000, as engine-dk-blood-tap does. It also asserts the runes spent: 2 (unholy) and 4 (frost).
- **Task 7:** The plan's test used an empty hook mask [0, 0, 0] to leave Frost Strike unaffected. SpellInfo::IsAffected (SI
  l.1338–1350) takes a zero mask as the whole family, so the test uses [2, 2, 0] (Icy Touch and Howling Blast only).
- **Task 8:** The rune check reads `readyAt`; there is no `cooldown` field. Chill of the Grave gives 200, as the plan expected: the
  off-hand strike does not proc it.
- **Task 9:**
  - The Blood Strike tests passed before any change ("code differs" item 8).
  - The Pestilence test casts the diseases itself (Plague Strike, Icy Touch). diseased()'s placed auras have no maximum duration, and
    the Glyph of Disease's refresh needs runner auras.
  - It passed before the kit step, and fails without Blood of the North kept.
- **Task 11:**
  - The kit test leaves out 57623 (Task 10).
  - The full premade's first refusal is Improved Blood Presence 63611. Its script spell_dk_improved_blood_presence_triggered (DK
    l.499–528) is not built; it heals 4 % of the damage done through 50475. The plan's S12a2 list did not name it, so the test's pattern
    adds it.

## Task 10 (Horn of Winter): NEEDS_CONTEXT

The plan says Horn of Winter goes "through cast.ts's raid targets, which S7a2 builds for Stalorent's prayers". That does not hold
in the current tree:

- cast.ts has no target kind for TARGET_UNIT_CASTER_AREA_RAID 56. targetKind would throw "implicit targets … are not built" for
  57623 (e0 56/0, e1 0/56 after SIC l.846–851).
- S7a2 never casts the prayers (Prayer of Fortitude 48162 and Prayer of Spirit 48074 have no cast fields in the export).
- S7a2's raid-buff casts take another route: the **provision hooks into the cast list** (raidBuffs.ts renewedHopeFrom, inspirationOn,
  `provisionHooks`). They have no held aura: "no aura stands in for the provision anywhere" [Fable, 6 Dec 2026, Q6].
- Kalexand's sheet already holds a static 57623: the fixture's buffs, and FIXED_SHARE `deathknight:melee`.

A held cast aura on top would count the strength twice, unless the sheet leaves it out as SpecDef.held does for Inner Fire. And every
other raid member would hold both the provided and the cast one.

**The design question:** should a runner's Horn of Winter be:

- **(A)** a held aura, through a new cast.ts raid-area kind (56: Spell::SelectImplicitAreaTargets with TARGET_CHECK_RAID), with the
  provision removed for the members it reaches? or
- **(B)** a cast that writes the raid's cast list through a provision hook, as Renewed Hope does?

**Recommendation: (B), moved to S12c1** together with moving the S5 provision onto the real spell, which the plan already gives to
S12c1. It follows S7a2's decided pattern, and it changes no fight until Kalexand fights. If the owner and Fable want (A), it needs:

- the raid-area kind in cast.ts;
- the sheet rule for the caster's own static 57623;
- a spell_group check for 57623 and 57330 (not read here).

## Not verified

- No reference capture of a strike, a proc or a Horn of Winter. Only the sheet was captured (Task 1). Strike and proc captures are
  S12b's.
- The browser was not used. No task needed it.
- The S12a2 parts stay out of every lab (`LATER` in frost-helpers.ts): Necrosis, Blood-Caked Blade, the weapon enchant procs, the
  T10 4P, the items, and Improved Blood Presence's script.
- [I] The off-hand Frost Strike reads Killing Machine while it is held. It is cast inside the main strike's hit, before the finish that
  spends the buff. Not tested; S12b's capture checks it.

## [I] left in the code

- procs.ts runProcScripts: one aura's scripts run in spell_script_names' order as exported. Two scripts that both draw, or both
  prevent, in one hook are an error.

## Open points for the merge

For the controller to move into runner.ts's open-points header and docs/NIGHT-REPORT.md on main:

- MELEE_SPECS holds `deathknight:melee` from S12a1 Task 7 (the lab's white swings for Killing Machine), not from S12c1 as the spec has it.
  It changes no fight, because only enabled bots swing (bots.ts) and Kalexand has no rotation before S12c1. Golden stayed identical.
- A runner holding a weapon enchant's type-1 spell is refused at enable (checkKit) until S12a2 builds Player::CastItemCombatSpell.
- Threat of Thassarian casts Plague Strike's off-hand rank 1 (66216) for every rank, as AzerothCore writes it [Fable Q4]. Open
  against Rising Gods.
- [I] The off-hand Frost Strike reads Killing Machine while it is held (cast inside the main strike's hit). S12b's capture checks it.
- procs.ts runs every script's proc hooks of an aura (Rime's two scripts) in one function, in spell_script_names' order as exported
  [I] (the server's order is an unordered query's). Two scripts of one aura that both draw, or both prevent, in one hook are an error
  until such a pair is met [Fable, 6 Dec 2026].
- **Task 10, Horn of Winter: NEEDS_CONTEXT** (above). Recommendation: S12c1, by the provision-hook route (B). Until then 57623 stays in
  FIXED_SHARE `deathknight:melee`, and providers.ts's comment ("until Task 10") should then read "until S12c1".
- The equipment check of a passive item aura is built (procs.ts equipmentFits, SA l.2349–2387). Not built, each an error: the
  armour-class (shield) check, and a ranged attack's weapon.
- The split target kind deals SCHOOL_DAMAGE (Howling Blast). Only DUMMY, SCRIPT_EFFECT, HEAL, SCHOOL_DAMAGE and a channel's APPLY_AURA
  are built there.
- The off-hand Obliterate 66974 consumes diseases and rolls Annihilation like the main one (EffectWeaponDmg's family-flag branch). S12b's
  capture should show it.
- The off-hand Death Strike 66953 heals nothing: no script row for its chain. It is outside the Frost kit.
- The full premade's first refusal is Improved Blood Presence 63611's script (DK l.499–528), a part the S12a2 list should add.
- A Draenei DK gets Heroic Presence 6562 on the server, while RACIALS[11] has 28878. The effects are identical; check which one the
  sheet should name.
- sheet.ts `itemFits` lacks Item::IsFitToSpellRequirements' INVTYPE_WEAPON case for main-hand and off-hand masks (Item.cpp l.902–906).
  procs.ts `weaponFits` has it. No current spell is known to differ; check it when an item spell with such a mask appears.
- The reference character Parityfdk (guid 109) is kept on the shared server for S12b.

## Fable's decision on Task 10 (6 Dec 2026)

Horn of Winter takes route (B), in S12c1. The buff reaches the raid through the cast list by a provision hook, as S5 decision C and
the S7 answer Q6 do for raid buffs: one source, and no held aura on top of the sheet's. Route (A) would add a raid-area target kind,
a sheet rule and a spell_group check to shared files for one spell, and it risks the double count. Until S12c1, 57623 stays in
FIXED_SHARE `deathknight:melee` and out of S12a1's kit test.

Conditions for S12c1:
1. The cast itself goes through the runner, with its global cooldown, its 20 s cooldown and its runic power gain, because the
   rotation uses it as a filler. Only the buff effect goes through the provision hook.
2. The provision can lapse. It lasts 2 min (3 min with the glyph) from his last cast, and ends if he dies and nobody renews it.
3. The hook either checks the 30 yd radius or records "raid-wide regardless of range" as a marked deviation. Either way, it is
   stated.
4. The test "exactly one 57623 source" (S12 Q5) still applies when Valdris's fixed share goes.

Further notes for the merge's open points:
- Improved Blood Presence 63611 joins S12a2's list. It is needed before the full premade enables.
- The general equipment check (procs.ts equipmentFits) is the one path for these checks. The hunter (S8) needs its ranged case. Any
  existing shield requirement on Durgur's spells moves onto this path rather than a second one.
