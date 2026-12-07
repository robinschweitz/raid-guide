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

# S12a2 (plan docs/superpowers/plans/2026-12-07-frost-dk-s12a2.md)

## Task 1: held 101 and 137, armorOf reads folded armour, Unbreakable Armor (staged alone for main)

- held.ts folds MOD_RESISTANCE_PCT 101 of armour and MOD_TOTAL_STAT_PERCENTAGE 137 of one stat other than stamina (HandleModResistancePercent
  SAE l.4166–4186, HandleModTotalPercentStat SAE l.4366–4400); sheet.ts already read both (armour TOTAL_PCT, the stats' TOTAL_PCT).
- cast.ts AURAS_BUILT gains 101 and 137; checkEffects refuses 101 of another school and 137 of stamina or all stats.
- melee.ts armorOf accepts a held armour aura whose spell is in the sheet's `input.held` (folded by held.ts); any other still throws.
- KITS `deathknight:melee` gains Unbreakable Armor 51271; POSITIVITY_CHECKED gains it (both effects at TARGET_UNIT_CASTER 1, Attributes
  0x40010, no spell_custom_attr, spell_script_names or spell_proc row; the premade holds no Glyph of Unbreakable Armor 58635).
- Deviation from the plan's test: priestLab applies Inner Fire to a runner priest from the build (S7a2 Task 10) whatever `keep` says, so
  the plan's two labs had the same armour (6711 against 6711). The test removes the held aura in one lab (combat.ts removeAura →
  auraHooks → refreshHeld) and compares; the rule it checks is unchanged.

## Tasks 2–12 (not committed; the controller commits S12a2)

**Status:** Tasks 1–11 are done; Task 12 is this part. Nothing of Tasks 2–12 is committed. Kalexand's full premade (every proc, his gems
and enchants, with and without the ICC buffs) now enables on the runner. He is still a model in the fights until S12c1, so golden did
not move.

### One line a task

2. **Improved Blood Presence 63611** (spell_dk_improved_blood_presence_triggered, DK l.499–528): effect 1 heals the actor for 4 % of the
   damage done through 50475. Built with it:
   - PROC_ATTR_REQ_EXP_OR_HONOR (procs.ts `isHonorOrXPTarget`, Player::isHonorOrXPTarget: gray level, critter, NO_XP creature);
     canSpellTriggerProcOnEvent now takes the world;
   - the AuraScript `prevents` list: effects whose default the script always prevents leave their triggers out of the kit check [Q4].
3. **Necrosis** (spell_dk_necrosis, DK l.2608–2622): 51460 at the action target for the damage × the talent's percent; 51460 is
   exempt from the done mods (ValidateAttribute6SpellDamageMods, SI l.1669–1671).
4. **Blood-Caked Blade** (spell_dk_blood_caked_blade, DK l.608–646): 50463 at the action target; the Shadowmourne roll (75 %) is drawn on
   every proc, and its branch is an error only when the actor holds 71903. Blood-Caked Strike's disease bonus counts once (SE l.3758–3763).
5. **Player::CastItemCombatSpell** for type-1 weapon enchants (procs.ts `castItemCombatSpell`, P l.7432–7602): from white swings before
   their aura procs (melee.ts), from melee- and ranged-class spell hits after theirs (cast.ts, `itemProcsOfSpell`, S l.2969–2994).
   spell_enchant_proc_data is exported (PPM, custom chance, procEx, attributes). Razorice's Razor Frost 50401 and Frost Vulnerability
   51714 work; aura 271 (MOD_DAMAGE_FROM_CASTER) joins AURAS_BUILT (its readers existed). The S12a1 refusal of weapon enchants is gone;
   an item's own chance-on-hit spell is refused at enable instead.
6. **Rune of the Fallen Crusader** (spell_dk_rune_of_the_fallen_crusader, DK l.569–587): the SpellScript `onHitCrit` hook re-rolls the
   caster's own entry at PLAYER_CRIT_PERCENTAGE (melee.ts `playerCritPercentage`) [Q1]. Unholy Strength's 15 % strength is held (Task 1).
7. **T10 4P and Advantage** (spell_dk_advantage_t10_4p, DK l.1009–1041): Advantage only when no rune has a cooldown of 0. held.ts
   folds a physical MOD_DAMAGE_PERCENT_DONE 79 into the weapons' TOTAL_PCT; checkHeldMeleeStats accepts a folded one. DUMMY_NO_EFFECT
   gains "70657:1".
8. **Sigil of the Hanged Man 71226:** Indomitable 71227 stacks to 3 (+73 strength each) from Obliterate hits; only POSITIVITY_CHECKED
   changed.
9. **Death's Verdict 67702** (spell_item_death_choice, I l.4580–4625): Paragon of strength or agility by the sheet's stats (`deathChoiceSpell`).
10. **Deathbringer's Will 71519** (spell_item_deathbringers_will_normal, I l.5297–5341): one of the DK's three buffs by one draw. held.ts
    folds MOD_RATING of crit (bits 8–10) and haste (17–19); checkEffects accepts those ratings or the avoidance ones, not a mix;
    TRANSFORM 56 is held and inert [Q2].
11. **The full premade:** `LATER` is gone from tests/frost-helpers.ts. The kit test now checks that the full premade enables, and a 300 s
    run shows every S12a2 proc (seed 7).
12. **The close:** the mutants and sims before and after, the gates, and this report.

### Tests added and changed

Added:
- `tests/engine-fdk-blood-presence.test.ts` (5)
- `tests/engine-fdk-necrosis.test.ts` (3)
- `tests/engine-fdk-blood-caked-blade.test.ts` (6)
- `tests/engine-fdk-weapon-enchants.test.ts` (10, one more than the plan: Frost Vulnerability ×5 raises Frost Strike by 10 %)
- `tests/engine-fdk-fallen-crusader.test.ts` (6)
- `tests/engine-fdk-t10.test.ts` (3)
- `tests/engine-fdk-sigil.test.ts` (3)
- `tests/engine-fdk-deaths-verdict.test.ts` (3)
- `tests/engine-fdk-deathbringers-will.test.ts` (5)
- `tests/engine-fdk-full-premade.test.ts` (1)

Changed:
- `tests/engine-fdk-kit.test.ts`: the refusal test is replaced by two enable tests (ICC buffs off and on).
- `tests/engine-fdk-sheet.test.ts`: the S12a1 weapon-enchant refusal test is removed (Task 5 builds what it refused).
- `tests/frost-helpers.ts`: `LATER` shrank task by task and is gone.
- `tools/parity-mutants.ts`: the mutant "Omen of Clarity at 7 procs a minute" searched for `let ppm = f(entry.ppm);`, which Task 5's
  extraction of `ppmOfSpeed` changed. It now replaces `return ppmOfSpeed(caster, record, speed, entry.ppm);` in ppmChance, with the same
  effect (Omen of Clarity's rate 7). The mutant test showed the stale string (npm test after Task 6: 2079 / 2075 / 1 fail).

### Advantage counted once: the hand computation (Task 7)

- **Frost Strike** (frost school, BASE_ATTACK): EffectWeaponDmg's `isPhysical` is false (SE l.3809), so the bonuses are not scaled by
  TOTAL_PCT (l.3810–3831), and CalculateDamage(…, isPhysical false) takes totalPct 1.0 (StatSystem.cpp l.582). MeleeDamageBonusDone
  applies MOD_DAMAGE_PERCENT_DONE only to a non-physical school (U l.10024–10026): 70657's misc 127 & frost → ×1.03 once.
- **Obliterate** (physical): UpdateDamagePctDoneMods puts 70657 (misc & 1) into the main hand's TOTAL_PCT (U l.11808–11844); the bonuses
  and the weapon damage are scaled by it (SE l.3810–3831, StatSystem.cpp l.582); MeleeDamageBonusDone skips the percent mods for a
  physical school (U l.10024) → ×1.03 once.
- **The engine:** Obliterate 2563 → 2640 (×1.0300), Frost Strike 1224 → 1261 (×1.0302), at the scripted draws 0.5. The weapon's
  totalPct goes from 1.15 to 1.1845.

### Gates

| After task | npm test (tests / pass / fail) | tsc | golden |
| --- | --- | --- | --- |
| 1 (committed 4cf10dd) | 2050 / 2047 / 1: only the perf test (514 ms alone; 516 ms at HEAD with the engine changes stashed) | clean | all 36 runs identical |
| 2–4 | subsets (fdk, dk, spells: 475 tests) pass | clean | all 36 runs identical |
| 5 and 6 | 2079 / 2075 / 1: the stale mutant string, fixed in Task 7's step | clean | all 36 runs identical |
| 7 | fdk subsets pass | clean | all 36 runs identical |
| 8 and 9 | fdk subsets pass | clean | all 36 runs identical |
| 10 and 11 | 2095 / 2092 / 0 (2 skipped, 1 todo); the perf test then failed at 10 071 ms while Task 12's before-side data generation ran beside it | clean | all 36 runs identical |
| 12 (final) | 2095 / 2092 / 0 (2 skipped, 1 todo), and the perf run 1 / 1 / 0; `npm test` exit 0 | clean | all 36 runs identical |

**The mutants** (`node tools/parity-mutants.ts --suite …`). Before (a temporary worktree at 40eed5a) and after are the same, and every
run exited 0:

| Suite | Before | After |
| --- | --- | --- |
| dk | 16 killed, 1 expected survivor of 17 | 16 killed, 1 expected survivor of 17 |
| druid | 20 killed, 1 expected survivor of 21 | 20 killed, 1 expected survivor of 21 |
| buffs | 2 killed of 2 | 2 killed of 2 |
| paladin | 15 killed, 2 expected survivors of 17 | 15 killed, 2 expected survivors of 17 |

There is no priest suite in this tree.

**The sims.** Deathwhisper and Marrowgar 10n at seeds 1, 7 and 42, 600 s, with `--dps`, every run exiting 0. `cmp` of each after file
against its before file printed nothing: both are byte-identical.

**The before side's setup:** the 40eed5a worktree had no AzerothCore checkout for tools/generate-protocol.ts (`.azerothcore`; this
branch's worktree has none either, only the `.pb-build` junction). So `src/generated/protocol.ts` and `game-messages.ts` were copied
from this worktree (they come from the AzerothCore headers and Wow.exe, which S12a2 does not touch), `.pb-build` was linked as here,
and only `node tools/character-data.ts` ran. The worktree and its junctions are removed; `git worktree list` no longer shows it.

### Where AzerothCore or the data differed from the plan

- **Task 2:** the training dummy's creature row is type 9 with flags_extra 0x40000, not the plan's guessed type 7 (creatureCombatOf(31146)).
- **Task 4:** the export lacked SIC l.858–862 (50463 gets SPELL_ATTR3_SUPPRESS_CASTER_PROCS), so "Blood-Caked Strike procs nothing"
  passed without it. tools/character-data.ts CORRECTIONS gains it; the test also asserts the attribute.
- **Task 5:** Task 5's tests need Task 6's script first (the off hand's Fallen Crusader), so both were built together. Aura 271 had to
  join AURAS_BUILT.
- **Task 7:** held.ts folds an aura only on a unit with the runner's caster state (refreshHeld), so the ratio test's labs are enabled
  (`frostLab(undefined, { enable: true })`), not the plan's plain `frostLab()`.
- **Task 9:** the second test also checks the 15 s duration through the aura's "off" events; its title names Paragon of strength.
- **Task 10:**
  - **GetAttackTime does not move with haste.** It is the field over the percent (Unit.h l.923–927), and ApplyAttackTimePercentMod
    scales both alike (U l.13134–13151). What the haste moves is the swing, resetAttackTimer's GetAttackTime × m_modAttackSpeedPct
    (U l.769–772). The test compares `swingTime` and checks that GetAttackTime stays.
  - **The gear's haste rating:** ApplyRatingMod takes the old rating's percent off and puts the new one's on (P l.5460–5464). Kalexand's
    gear has haste rating, so the expected swing is `before × (100 + gear %) / (100 + gear % + 600 / 25.22)`, not `before / 1.2379`.
  - The [I] figures match the data: 25.2231 haste rating and 45.906 crit rating per 1 % for a level-80 DK (gtCombatRatings over the
    class scalar).
  - The buff tests use enabled labs, for the same reason as Task 7.
- **Task 11:** seed 7 shows every proc in 300 s; no other seed was needed.

### Not verified

- No reference capture of any S12a2 proc: that is S12b's.
- The browser was not used; no task needed it.
- The tools/parity-mutants.ts suites run against the engine only; the changed Omen of Clarity mutant was checked to apply exactly once
  (tests/parity-mutants.test.ts), and it is still caught (the druid suite below).

### [I] left in the code (S12a2)

- procs.ts `isHonorOrXPTarget`: IsTotem and IsPet are false for every engine unit.
- POSITIVITY_CHECKED: Advantage 70657, Indomitable 71227, Paragon 67708 and 67703, Deathbringer's Will's 71484, 71491 and 71492 are
  positive as read (every effect at TARGET_UNIT_CASTER, no debuff attribute).

## Open points for the merge (S12a2)

For the controller to move into runner.ts's open-points header and docs/NIGHT-REPORT.md on main:
- Player::CastItemCombatSpell is built for type-1 weapon enchants (procs.ts castItemCombatSpell): from white swings before their procs,
  from melee- and ranged-class spell hits after theirs. Not built, each an error: an item's own chance-on-hit spell (refused at enable),
  an enchant spell with a cooldown, GetWeaponProcChance (an enchant without amount and without a spell_enchant_proc_data chance),
  temporary enchants (Shiv, charges).
- A white swing's TAKEN_DAMAGE: the item procs read the damage before absorbs (U l.1974–1978); procMelee's aura procs still read it after
  absorbs. Changing procMelee would move golden for absorbed swings: a declared golden step on main, not branch work; open.
- held.ts folds 101 (armour), 137 (not stamina), physical 79 and MOD_RATING of crit and haste; armorOf accepts the folded armour (this also
  covers Inner Fire's MOD_RESISTANCE on main's runner priest; check main's armorOf at the merge).
- PROC_ATTR_REQ_EXP_OR_HONOR is built (Player::isHonorOrXPTarget): IsTotem and IsPet are false for every engine unit [I].
- AuraScript `prevents` (effects whose default the script always prevents) leaves their triggers out of the kit check [Q4].
- SpellScript `onHitCrit` (OnHit's TargetInfo crit; the launch crit still drawn, the script's roll always drawn, the caster's entry
  only) [Q1]; TRANSFORM 56 held and inert, display-only on the server too [Q2].
- held armour in armorOf went to main ahead of the rest (Task 1, staged alone).
- Advantage counts once per strike: a physical one through the weapon's TOTAL_PCT, a non-physical one (Frost Strike) through
  MeleeDamageBonusDone only (SE l.3809–3843, StatSystem.cpp l.582, U l.10024–10026) [Fable, 6 Dec 2026].
- Blood-Caked Blade's Shadowmourne branch draws its 75 % and is an error only when the actor holds 71903.
- held.ts folds an aura only on a runner (a unit with caster state). A test that wants a held aura's numbers on a sheet must enable the lab.
- The haste a held aura or rating gives moves the swing, not GetAttackTime (Unit.h l.923–927, U l.13134–13151). Tests that read
  getAttackTime for haste see no change; swingTime is the number.
- tools/parity-mutants.ts's Omen of Clarity mutant now patches ppmChance's call of ppmOfSpeed (Task 5's extraction); main's copy needs
  the same change when procs.ts merges.
- 50463's SIC correction (SPELL_ATTR3_SUPPRESS_CASTER_PROCS, SIC l.858–862) is now in tools/character-data.ts's CORRECTIONS.
- The training dummy 31146 is creature type 9, flags_extra 0x40000 (not NO_XP 0x40): it gives procs that need XP or honour.
- Deathbringer's Will builds only the Death Knight's list; any other class is an error (I l.5311–5323). Death's Verdict builds only the
  normal trinket (the heroic 67771 is an error, I l.4609–4614).

## Gaps

- MOD_RESISTANCE_PCT 101 of a magic school (the resistances) held on a runner: not built, refused in cast.ts checkEffects
  (SAE l.4166–4186; needs resistances on the sheet). No kit spell needs it.
- MOD_TOTAL_STAT_PERCENTAGE 137 of stamina or of all stats held on a runner: not built, refused in cast.ts checkEffects (SAE l.4366–4400;
  stamina's maximum-health path is spells/stamina.ts). No kit spell needs it.
- A held armour aura on a player that held.ts does not fold (MOD_BASE_RESISTANCE_PCT 142, MOD_RESISTANCE_EXCLUSIVE 143, or 22/101 of a
  model's aura without `since`): melee.ts armorOf still throws (UpdateArmor SS l.269–291). No golden run meets one.
- Unbreakable Armor is checked only in the lab (sheet, duration, rune, runic power, cooldown); not against the reference server (S12b
  captures the new mechanics only; held armour and stat percentages are not a new mechanic per the Shortcuts rule, so S12b may leave it out).
  Kalexand casts it only from S12c1 (rotation).
- Glyph of Unbreakable Armor 58635 (not in the premade): not built, not needed.

Gaps after Tasks 2–12:

- **No S12a2 proc is checked against the reference server:** Improved Blood Presence, Necrosis, Blood-Caked Blade, Razorice, Fallen
  Crusader, the T10 4P, the sigil, Death's Verdict, Deathbringer's Will. Where: S12b's captures (the plan's handover notes).
- **Fallen Crusader's crit re-roll answers only for the caster's own target entry.** On the server, OnHit re-rolls the caster's entry
  whichever target's OnHit runs (DK l.569–587). Kalexand's 53365 has only the caster entry, so nothing differs today. Where: cast.ts
  hitTarget / hooks.ts onHitCrit, if a spell with more entries gets the script.
- **GetWeaponProcChance is not built:** an enchant without an amount and without a spell_enchant_proc_data chance is an error
  (P l.7570). Where: procs.ts castItemCombatSpell.
- **Not built:** temporary weapon enchants, Shiv's 100 % and enchant charges (P l.7584–7586, l.7590–7600). Where: procs.ts
  castItemCombatSpell.
- **An enchant spell with a cooldown** (recovery or category recovery) is refused at enable: the cast keeps its cooldowns (P l.7602,
  TRIGGERED_FULL_MASK without IGNORE_SPELL_AND_CATEGORY_CD). Where: runner.ts checkKit, procs.ts.
- **An item's own chance-on-hit spell** (ITEM_SPELLTRIGGER_CHANCE_ON_HIT, P l.7476–7519) is refused at enable. No premade item has one.
  Where: procs.ts castItemCombatSpell, sheet.ts itemOnHitSpells.
- **Blood-Caked Blade's Shadowmourne branch** (Soul Fragments, Chaos Bane, DK l.623–636) is an error when the actor holds 71903. Where:
  scripts/deathknight.ts.
- **IsTotem and IsPet are assumed false** in isHonorOrXPTarget [I] (Player::isHonorOrXPTarget). Where: procs.ts, when totems or pets
  exist.
- **procMelee's TAKEN_DAMAGE reads the damage after absorbs.** The item procs read it before absorbs (U l.1974–1978). Open for the merge,
  because the fix moves golden. Where: procs.ts procMelee.
- **held.ts folds only on a runner** (a unit with caster state). A model unit's held 79, 101, 137 or crit and haste rating does not move
  its sheet. Where: character/held.ts refreshHeld. No golden run meets one.
- **MOD_RATING of a rating other than avoidance, crit or haste** is refused when held (e.g. hit, expertise, armour penetration; cast.ts
  checkEffects). So is a mix of avoidance with crit or haste in one effect. Where: character/held.ts and cast.ts (Unit.h l.232–255 for
  the bits).
- **A spell crit or haste a test changed on a sheet stays as set** when a held rating folds (held.ts remadeSheet keeps changed fields;
  SWAPPED lists meleeCrit, meleeHaste and ratings, not spellCrit or spellHaste). Where: held.ts SWAPPED, if a runner caster ever holds
  spell crit or haste rating.
- **Death's Verdict's heroic 67771 and Deathbringer's Will's heroic 71562 and other classes' lists** are not built (I l.4609–4614,
  l.5311–5323, l.5344 on). Where: scripts/items.ts.
- **The T8 4P bonus 64736** in the disease bonuses (SE l.3720–3722, 3752–3754, 3769–3771) is an error when held. It is not in the
  premade. Where: melee.ts weaponEffectDamage.
- **Horn of Winter 57623:** S12c1, the provision-hook route. Until then it stays in FIXED_SHARE `deathknight:melee`.
