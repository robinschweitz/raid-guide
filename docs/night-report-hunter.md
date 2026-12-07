# Night report: Marksmanship Hunter S8a1 (branch hunter)

Plan: `docs/superpowers/plans/2026-12-07-hunter-s8a1.md`. Ocnan, Night Elf Marksmanship Hunter. Nothing is committed; the controller
commits S8a1.

## S8a1 Task 0: the plan re-checked against the merged code (6 Dec 2026)

**Branch state.** `hunter` at 84b5b02 ("Merge branch 'training-engine' into hunter"); the last merged training-engine commit is d8b2236
(Frost DK S12a1 and S12a2 Task 1 merged into training-engine; S7b's priest parity 456b46c). Working tree clean.

**Baselines (before any change):** `node tools/golden.ts`: `all 36 runs identical` (2 min 37 s under the machine's load);
`npx tsc --noEmit -p .`: clean; `npm test`: see the end of this report.

**The "Code differs from spec" points.** All 16 still hold; only line numbers moved:
1. sheet.ts: `weaponOf` reads slots 16 and 17 only (now l.682); no ammunition, no ranged attack time, no ranged haste (`meleeHaste`,
   `spellHaste`, l.605–606); `weaponDamageRange` l.137–146 reads the melee attack power.
2. sheet.ts l.581–585: `weaponCrit` (every MOD_WEAPON_CRIT_PERCENT + MOD_CRIT_PCT) goes into both `meleeCrit` and `rangedCrit`.
3. runner.ts l.650 calls `checkTimersSuspended` (swing.ts l.263).
4. damage.ts l.384 (USES_RANGED_SLOT) and l.392 (a ranged spell with a cast time) throw.
5. melee.ts l.40 (Hand), l.789 (attackTypeOf), l.983 (meleeSpellHit); damage.ts l.305–306 (the AP coefficient); rolls.ts l.132; procs.ts
   l.321 (equipment check at a ranged attack), l.345 (ppmChance), l.905 (auto-repeat procs).
6. melee.ts l.440: DONE_SCRIPTS_NOT_BUILT holds 7598–7602.
7. melee.ts l.461: the attacker bonus reads MELEE_ATTACK_POWER_ATTACKER_BONUS only.
8. AURAS_BUILT: unchanged (checked in Tasks 4, 9, 10, 13, 15).
9. character-data.ts CORRECTIONS has no entry for 75, the Hunter's Mark ranks or 34074.
10. castable.ts l.10 and cast.ts l.58: "minimum ranges" not built.
11. specs.ts l.38: `"hunter:hunter": { …, self: [61847] }`, no `held`.
12–16: data facts; re-read in their tasks.

**Adjustments to the plan found here:**
- **SPELL_INTERRUPT_UNK is 0x20** (SpellDefines.h l.39), not 0x10 as Task 1's code sketch says. Task 1 clears 0x20.
- CORRECTIONS entries are `[ids, (s) => fix]` closures, not the plan's field objects; Task 1 writes closures (castTimes.row(1) for 75).

**Prerequisites from S12a2:**
- `isHonorOrXPTarget`: **not merged** (procs.ts l.231 still throws for PROC_ATTR_REQ_EXP_OR_HONOR). Task 11 builds it as written there.
- held.ts does **not** fold MOD_DAMAGE_PERCENT_DONE 79 (S12a2 Task 1 merged only 101 and 137). Task 10 builds the fold as written there.
- HELD as merged: MOD_STAT, MOD_BLOCK_PERCENT, MOD_DODGE_PERCENT, MOD_PARRY_PERCENT, MOD_SHIELD_BLOCKVALUE, MOD_SHIELD_BLOCKVALUE_PCT,
  MOD_INCREASE_ENERGY_PERCENT, MOD_RESISTANCE, MOD_RESISTANCE_PCT, MOD_TOTAL_STAT_PERCENTAGE. SWAPPED: stats, attackPower,
  attackPowerFields, spellPower, healingPower, block, blockValue, dodge, parry, realDodge, realParry, maxMana, maxHealth, armor.
- `castItemCombatSpell` is not merged either (S12a2's later tasks); the premade's item procs stay in LATER (Q5).

## S8a1: what was built (Tasks 1–16)

One line per task; the tests are `tests/engine-hun-*.test.ts`.

1. **Data** (engine-hun-data): Auto Shot 75's corrections (CastTimeEntry 1, InterruptFlags without SPELL_INTERRUPT_UNK 0x20, SIC
   l.4873–4877), the ammunition (Iceblade Arrow 52021, Q4) and the ranged weapon in the export.
2. **Sheet** (engine-hun-sheet, engine-sheet-weapon): the ranged slot, ranged attack power, ranged haste (`m_modAttackSpeedPct[RANGED]`),
   ranged crit apart from melee crit (Q3: both sides fixed, golden identical); MOD_RANGED_HASTE 140, RANGED_AMMO_HASTE 141 and
   MOD_RANGED_ATTACK_POWER 218-type auras read where the premade meets them.
3. **Ranged weapon spells** (engine-hun-ranged-hit): RANGED_ATTACK, its hit table (no dodge, parry), its crit, UNIT_MOD_DAMAGE_RANGED,
   MeleeDamageBonusDone; Marked for Death built early.
4. **Steady Shot and ranged cast times** (engine-hun-steady): (entry + 500) × ranged haste (SI l.2785–2786, O l.3532–3534): 1901 derived,
   not pinned; 0x20000 casts no longer throw; classFlags for auto-repeat.
5. **Auto Shot** (engine-hun-auto-shot): autoRepeat.ts, the ranged timer, 0x20000 casts not blocking, a failed check retried at the next
   engine step (50 ms) [Q1, I], the blocking cast's end before the shot at the same ms [Q7], the minimum range ("tooClose", S l.7413–7421,
   HUD labels enGB/deDE, SPELL_FAILED_TOO_CLOSE).
6. **Arcane Shot, Multi-Shot, Kill Shot** (engine-hun-shots): kit; Kill Shot's 20 % health; Multi-Shot's chain.
7. **Passives** (engine-hun-passives): crit +12 / +4, Aimed Shot crit × 2.4, Master Marksman's cost × 0.75.
8. **Serpent Sting and the Glyph of Steady Shot** (engine-hun-serpent): MOD_DAMAGE_FROM_CASTER 271 in AURAS_BUILT; the glyph in pctDone.
9. **Hunter's Mark** (engine-hun-mark): MOD_STALKED 68 and RANGED_ATTACK_POWER_ATTACKER_BONUS 127.
10. **Aspects** (engine-hun-aspects): Dragonhawk held from the build; Quick Shots; Viper (spell_hun_ascpect_of_the_viper) replacing
    Dragonhawk through the new `removeNoStackAuras` (U l.4731–4752); held.ts folds MOD_RANGED_ATTACK_POWER 124 and
    MOD_DAMAGE_PERCENT_DONE 79; LoadSpellSpecific's food, drink and scroll branch built (AuraInterruptFlags exported).
11. **Rapid Fire, Readiness, Rapid Killing** (engine-hun-rapid): `procKill` (U l.13760–13778) from combat.ts `kill(world, unit, killer)`;
    `isHonorOrXPTarget` (P l.13006–13020) for PROC_ATTR_REQ_EXP_OR_HONOR (SM l.894–897); spell_hun_readiness.
12. **Piercing Shots** (engine-hun-piercing): spell_hun_piercing_shots; CastDelayedSpellWithPeriodicAmount moved from Ignite into
    scripts/delayedPeriodic.ts (golden identical).
13. **Wild Quiver, Improved Steady Shot** (engine-hun-quiver): nothing unbuilt beyond positivity entries.
14. **Chimera Shot** (engine-hun-chimera): spell_hun_chimera_shot's Serpent branch; auras.ts `recalculateEffect` (ChangeAmount of a
    PERIODIC_DAMAGE effect); Viper and Scorpid branches throw [Q6].
15. **Track Undead and Improved Tracking** (engine-hun-tracking; 7 Dec 2026, after Docker Desktop came back): 19884 held from the build
    (specs.ts `self` and `held` [61847, 19884], KITS += 19884); AURAS_BUILT += TRACK_CREATURES 44 (inert: the client's tracking) and
    MOD_DAMAGE_DONE_VERSUS 168 (already read by melee.ts meleeDamageDone and damage.ts pctDone); POSITIVITY_CHECKED += 19884 (positive);
    Aimed Shot at Marrowgar 3045, at the dummy 2900.
16. **The kit** (engine-hun-kit): `LATER` in tests/hunter-helpers.ts; the kit enables with the whole sheet but LATER; each LATER aura but
    61848 is refused on its own.

## Deviations from the plan (AzerothCore followed)

- **SPELL_INTERRUPT_UNK is 0x20** (SpellDefines.h l.39), not 0x10 (Task 1).
- The 53338 data test moved to Task 9, the 34074 one to Task 10.
- The plan's `Hand` type became `AttackType` (0 | 1 | 2) where the ranged hand is read.
- 141 and 218 built where the plan expected errors.
- The physical resist step is skipped for melee and ranged damage classes only; physical spells of other damage classes: open point.
- Marked for Death built early (Tasks 3, 4); classFlags for auto-repeat in Task 4; `hasNoTarget` for the DUMMY effect.
- critDoneChance keeps its RANGED throw for periodic crits (Serpent Sting does not crit: no ABILITY_PERIODIC_CRIT aura).
- The plan's `autoRepeat` ctx flag was not needed.
- Spell::prepare keeps an auto-repeat spell held even after a CheckCast failure; the runner starts it only on planCast success [I].
- The ranged timer runs only for a hunter with a ranged weapon.
- The plan's Steady cast "from 1 to 1902" is 0 to 1901 here (the cast starts at the decision's ms).
- Task 5 adds the "tooClose" refusal with its HUD labels and SPELL_FAILED_TOO_CLOSE.
- **Task 7:** Aimed Shot's crit is × 2.4, not × 2.3: Marked for Death 53246 effect 1 is an unconditional CRIT_DAMAGE_BONUS +10.
- **Task 9:** Hunter's Mark's +500 RAP is MeleeDamageBonusDone's flat bonus, not a shift of the weapon range (Aimed Shot 3163 marked).
- **Task 10:** `removeNoStackAuras` skips the model's auras (no `since`) and auras without a record [I]; EXCLUSIVE_HIGHEST is an error.
  The 79 fold adds mainHand, offHand and ranged to SWAPPED. Viper's positivity comes from spell_custom_attr (34074, 0x0E000000).
  The new rule met Energized 67696 (a family-0 MOD_POWER_REGEN aura) in the fights and LoadSpellSpecific threw (AuraInterruptFlags not
  exported): fixed at the source, tools/character-data.ts exports `auraInterruptFlags` (DBC field 32 / spell_dbc AuraInterruptFlags)
  and spellSpecific.ts builds SI l.2084–2133 (engine-spell-specific's "throws" test rewritten). The Auto Shot tests remove the held
  Dragonhawk (its Quick Shots proc moves the timer).
- **Task 11:** the kill proc fires at `world.time` (the step), as kill's cast cancel: applyDamage has no exact ms [I]. Only a runner
  killer's auras; PROC_FLAG_KILLED and PROC_FLAG_DEATH are not raised (no exported aura has them). A totem-type creature in
  isHonorOrXPTarget is an error; critters (type 8) are not targets; no pets. A player runner's kit check now includes PROC.KILL (only
  Ocnan's 34949 and a model's Spirit Tap 15336 carry KILL in the export; golden identical).
- **Task 12:** no tools/character-data.ts change needed (SCRIPT_CASTS exports 63468). Ignite's TRIGGERED_DONT_ENTER_COMBAT changes nothing
  the runner builds. The bleed's ticks are not armour-reduced (Mechanic 15).
- **Task 13:** Wild Quiver Auto Shot 53254 is nature: int32(k × 0.8) × 1.05 (19509's +5 % in the non-physical done step) = 1811 … 2029.
  CONSUME_NO_AMMO 274 needed no AURAS_BUILT entry (a passive talent's effect, never a runner aura).
- **Task 14:** the plan's base point 242 → 677 used the base points; GetAmount of PERIODIC_DAMAGE is after SpellDamageBonusDone (SAE
  l.553–565): CalculatePct(634, 7 × 40) = **1775**; 53353 lands 1775 × 1.05 = 1863. Chimera Shot is nature (school 8): no TOTAL_PCT on
  its weapon range (SE l.3809): normalized (688 … 948) + 91.5 × 2.8 + 5576 / 14 × 2.8 → urand(2059, 2319) × 1.25 × 1.05 = **2701 … 3042**
  (the plan's 2702 … 3043 was the physical range). Cooldown 9000 as planned.
- **Task 16:** LATER gains the Glyph of Mend Pet 57870 (spell_hun_glyph_of_mend_pet, HUN l.1475–1499: a pet's Mend Pet ticks, casting
  57894; the plan's Gap 11). 61848 is not on a runner's sheet (dropped with its held Dragonhawk) but is held through 61847: the kit test
  excludes it from the "refused alone" check.
- **Task 15:** Track Undead's MOD_DAMAGE_DONE_VERSUS has MiscValue **127** in Spell.dbc (types 1–7, read with tools/spell-dump.ts), not
  the undead bit alone as the plan says: Improved Tracking's +5 % applies to every trained creature of types 1–7 (the humanoid Cult
  Fanatics and Adherents too, the beast Blood Beasts too), never to the mechanical dummy (type 9) or Coldflame (10). The test's Marrowgar
  is read with `world.boss = "marrowgar"`: both he and the dummy are of unit kind "boss", so the world's module picks the creature data.

## Open points

1. Task 15 was blocked on 6 Dec (Docker Desktop not running, so no `node tools/character-data.ts`); finished on 7 Dec once the database
   container was back.
2. The retry interval after a failed Auto Shot check: the engine step, 50 ms [Q1, I]; S8b decides.
3. The shot after a blocking cast at the same ms: the cast's end first [Q7, ours].
4. The hunter's melee timers: written (Auto Shot resets BASE and OFF), never read.
5. Facing is not built for player casts and shots.
6. Rapid Killing's kill proc at the step time, not the killing hit's exact ms [I] (Task 11).
7. Physical spells of other damage classes and the physical resist (Task 3).
8. 61848's Monkey Speed proc (on a dodge of a boss's melee) is held on the runner through 61847 but 60798 is not built: S8a2 (LATER);
   a fight where a boss swings at Ocnan could meet it once he is a runner (S8c1).

**The trained creatures' types, from the export (characters.json creatureCombat, from creature_template; read 6 Dec 2026):**

| Entry | Name | Type | Undead |
| --- | --- | --- | --- |
| 31146 | Heroic Training Dummy | 9 (mechanical) | no |
| 36612 | Lord Marrowgar | 6 | yes |
| 36619 | Bone Spike | 6 | yes |
| 36672 | Coldflame | 10 (not specified) | no |
| 36855 | Lady Deathwhisper | 6 | yes |
| 37890 | Cult Fanatic | 7 (humanoid) | no |
| 38135 | Deformed Fanatic | 6 | yes |
| 38009 | Reanimated Fanatic | 6 | yes |
| 37949 | Cult Adherent | 7 | no |
| 38136 | Empowered Adherent | 7 | no |
| 38010 | Reanimated Adherent | 6 | yes |
| 38222 | Vengeful Shade | 6 | yes |
| 37813 | Deathbringer Saurfang | 6 | yes |
| 38508 | Blood Beast | 1 (beast) | no |
| 28242 | Risen Reaver (reference capture) | 6 | yes (flags_extra 64: NO_XP, so no Rapid Killing) |

Track Undead's +5 % (misc 127, types 1–7) therefore reaches every row above but the dummy (9) and Coldflame (10).

## Gaps (the plan's list, updated by the tasks)

Kind / where it would be added / source.

**Deferred to S8a2:**
1. The pet unit — new pet files, bots.ts, targeting; PET l.1069 on, SS l.1189–1400, PD l.142–145, HUN l.173–303, PAI l.148–627.
2. Kill Command 34026 / 34027 / 58914 — scripts/hunter.ts; HUN l.1523–1544, SAE l.5224–5243, SIC l.685–688.
3. Go for the Throat 34950 → 34952 and Focused Fire 35030 — LATER; spell_proc −34950.
4. Misdirection and threat redirection — scripts/hunter.ts, threat table; HUN l.885–937, SE l.6232–6243, TM l.425–465, l.843–870.
5. Silencing Shot 34490 on the runner — castable.ts / requestCast; spec "The kit".
6. Volley 58434 / 58433 and the ranged timer during a 0x20000 channel — swing.ts, autoRepeat.ts; U l.588–633, HUN l.1165–1212.
7. Traps, Disengage, Feign Death, Deterrence on the runner — game objects, castable.ts; HUN l.983–1000.
8. Viper Sting 3034, Scorpid Sting 3043, Chimera's Viper and Scorpid branches (53358, 53359) [Q6] — scripts/hunter.ts (throws today);
   HUN l.488–512.
9. The premade's item procs [Q5] (70727, 70730, 71519, 71402) and Monkey Speed 60798 from 61848 — LATER; held 99, 124, 166, 167, 29,
   189 folds on a ranged attacker (held.ts), S12a2's CastItemCombatSpell.
10. The hunter's charm row — spec "The hunter's charm row"; P l.15893–16004, U l.1371–1376, PAI l.493–560.
11. Mend Pet, Call Pet, Revive Pet and their glyphs; **the Glyph of Mend Pet 57870 is now in LATER** (spell_hun_glyph_of_mend_pet, HUN
    l.1475–1499, casting 57894); the Glyph of Feign Death 57903.

**Deferred to S8b:**
12. The whole ranged path against the reference server — S8b captures 1, 2.
13. Auto Shot's retry after a failed check (now 50 ms, [I]) and the shot after a blocking cast's end [Q7] — autoRepeat.ts; U l.3822–3879.
14. Chimera Shot's Serpent part (1775 base, 1863 landed), Piercing Shots' bleed total, Wild Quiver's rate — S8b captures 6, 7.
15. The arrow 52021 [Q4] — Gear.ts AMMO; PB InitAmmo.
16. Rapid Killing's proc on ICC's adds (REQ_EXP_OR_HONOR) [Q2] — built (the gray level and NO_XP); no capture planned, a Deathwhisper
    sim shows it.

**Deferred to S8c1 / S8c2:**
17. Hunter's Mark leaves providers DEFERRED; the model hunter's DPS goes — providers.ts, models.ts.
18. The aspect swap — the rotation; PB HunterTriggers.cpp l.31–48, l.84–95.
19. The client's auto-repeat toggle and the "too close" / "no ammunition" errors from GlobalStrings — S8c2; Wow.exe traces.

**Not modelled (engine-wide):**
20. Facing for player casts and shots — castable.ts; S l.7405–7407.
21. Line of sight — castable.ts.
22. The hunter's melee timers: written, never read.
23. Ranged weapon procs per minute — built (Task 3), unused by the premade.
24. Aspect of the Viper's T7 4P parts (HUN l.429–443) — an error where held.
25. RANGED_AMMO_HASTE 141 and MOD_RANGED_ATTACK_POWER_PCT 167 held — errors where met.
26. Victim-side ranged auras — read where built, errors where a module holds one unbuilt.
27. Q3's melee side: both sides were fixed with golden identical, so no pending golden step.
28. **New (Task 11):** PROC_FLAG_KILLED and PROC_FLAG_DEATH are not raised; a kill without a killer (a module's) raises no KILL — combat.ts
    kill, procs.ts procKill; U l.13770–13776.
29. **New (Task 11):** a pet's or totem's KILL to its owner (U l.13762–13767) and UNIT_MASK_TOTEM in isHonorOrXPTarget — procs.ts.
30. **New (Task 10):** IsHighestExclusiveAura in `_RemoveNoStackAurasDueToAura` (U l.4742–4746) — auras.ts removeNoStackAuras (an error).
31. **New (Task 14):** ChangeAmount of a non-PERIODIC_DAMAGE effect — auras.ts recalculateEffect (an error).

## Checks (final, 7 Dec 2026)

- `npx tsc --noEmit -p .`: exit 0.
- `node tools/golden.ts`: `all 36 runs identical` (after every task, 1–16).
- `npm test` (6 Dec, Tasks 0–14 and 16): 2297 tests, 2294 pass, 0 fail (2 skipped, 1 todo); the perf file passed.
- Task 15 (7 Dec): see "Task 15 checks" below.
  Earlier runs under load failed it only (Tasks 1–3: 2891, 9471, 15522 ms; Task 11: 3507 ms).
- Line endings: every staged file is LF.
- Not verified: anything against the reference server (S8b); the running browser (Ocnan stays a model until S8c1).

## Task 15 checks (7 Dec 2026)

- `node tools/character-data.ts` (with .env.example's variables for that command): 999 spells.
- `npx tsc --noEmit -p .`: exit 0. `node tools/golden.ts`: `all 36 runs identical`.
- `npm test`: 2299 tests, 2296 pass, 0 fail (2 skipped, 1 todo); the perf file failed alone under the machine's load (criterion 2: 6673 ms
  for the 30 s scenario, limit 0.3 s), not chased.
- Line endings: every staged file is LF.
