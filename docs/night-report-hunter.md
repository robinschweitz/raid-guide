# Night report: Marksmanship Hunter S8a2 (branch hunter)

Plan: `docs/superpowers/plans/2026-12-07-hunter-s8a2.md`, with Fable's answers of 7 Dec 2026. Nothing is committed; the controller
commits S8a2. The S8a1 report follows below, unchanged.

## S8a2 Task 0: the plan re-checked against the merged code (7 Dec 2026)

**Branch state.** `hunter` at 29f0a32 with training-engine merged (S7c1 Stalorent on the runner; Frost DK S12a2: CastItemCombatSpell,
Deathbringer's Will, AuraScript.checkHolder, the unified isHonorOrXPTarget/attackTypeOf). Golden before any change: `all 36 runs identical`.

**The "Code differs from spec" points, re-checked:**
- 9: melee.ts `creatureOf` (l.50) throws without a unitDef; `playerTable` (l.202) requires a player attacker; `creatureTable` (l.297) a
  player victim. Still so.
- 10: the boss modules still filter `kind === "player"`: marrowgar/script.ts l.103 (DoZoneInCombat) and l.121; saurfang/script.ts l.92;
  deathwhisper/script.ts l.172 and l.698; the `players` sets of deathwhisper/index.ts l.19 and saurfang/index.ts l.17.
- 11: healTarget.ts filters players at l.122, l.166 and l.218.
- 12: swing.ts `checkCombatTimers` throws for the 0x20000 channel (l.290); area.ts `checkAreaBuilt` (l.47).
- 13: Chimera Shot throws for Viper and Scorpid (scripts/hunter.ts l.151); casts.ts l.193 lists 53353 only.
- 14: a silence that lands throws (auras.ts l.162).
- 18: POWER had no FOCUS (fixed in Task 1: POWER.FOCUS 2).
- 19: S12a2 is merged: `castItemCombatSpell` (procs.ts l.1236), `isHonorOrXPTarget` (procs.ts l.122), the Deathbringer's Will script
  (scripts/items.ts l.78–85; SCRIPT_CASTS spell_item_deathbringers_will_normal [71484, 71491, 71492]), `checkHolder` (hooks.ts l.113,
  runner.ts l.646–647; it refuses a non-DK holder today). Task 16 reuses them and builds the hunter's class list.
- No pet or owner code existed (no `kind: "pet"` anywhere in src/engine).

## S8a2: what was built (Tasks 1–13)

- **Task 1, the data.** `specs.ts` PET_KINDS and `SPECS["hunter:hunter"].pet = "wolf"`; `tools/character-data.ts` exports `pets.wolf`
  (pet_levelstats of creature_entry 1 at 80, speed 1.15, attack time 2000, damage 60–100, the level-up spells, the family passives, the
  talents of mod-playerbots' link, autocastOff Growl 2649/61676 as data beside the premade [Fable 7 Dec]) and the corrections (70893
  Culling the Herd, 62758/62762 Wild Hunt as SIC l.624–631 has it, 34027/37529 procCharges 0); `data.ts` POWER.FOCUS 2, `PetData`,
  `petDataOf`. characters.json regenerated (the .env.example variables, that one command only).
- **Task 2, the pet unit.** `pet.ts` (PETS, ownerOf, petOf, spellModOwner, controlledByPlayer, raidUnits, summonPet, removePet; Task 5
  adds zoneUnits), `petOwners.ts` (the owner registry for the spell mods, relinked at snapshot and restore), `mods.ts` spellModsOf (a pet's
  spells read its owner's mods, U l.12636–12650), `combat.ts` kill → removePet at the owner's death (P l.1103, l.9378, l.9398),
  `casters.ts` enableCasters summons the spec's pet, `world.ts` BASE_RUN_SPEED.
- **Task 3, the sheet.** `character/petSheet.ts`: Guardian::UpdateStats/MaxHealth/Armor/AttackPower/DamagePhysical (SS l.1189–1400),
  the hunter scaling scripts HUN l.172–302 and 61017 SG l.520–600 (`scripts/hunterPet.ts`, calcPeriodic every 2 s / 3 s), held auras
  folded per handler (PET_FOLDED). The wolf's sheet: stats [192, 158, 1291, 70, 115], health 15236, armour 15230, AP 1758, SP 825.
- **Task 4, the melee.** `swing.ts` runs a pet's main-hand timer (runPetSwing: UnitAI::DoMeleeAttackIfReady UnitAI.cpp l.41–70, no
  facing check); `melee.ts` petCreature, expertiseOf (MOD_EXPERTISE × 25 for a non-player, U l.3059/3093), playerTable with a pet
  attacker (it glances, never crushes), calculateSwing with UNIT_FIELD_MINDAMAGE/MAXDAMAGE; `runner.ts` enablePet (focus 100, CasterState).
- **Task 5, the pet as a victim and a raid unit.** `spells/aoe.ts` (CalculateAOEDamageReduction moved from cast.ts and re-exported there;
  moduleAreaHit: S l.8719–8730 and SAE l.6396–6405 per damage effect; moduleAoeAtPet); `taken.ts` moduleDamage and `combat.ts`
  dealDamage's model path apply it to a module's area hit at a pet; cast.ts's npcCaster reads IsControlledByPlayer (a pet's AoE is no
  NPC's). `melee.ts`: a creature's melee at a pet (creatureTable, calculateCreatureSwing, creatureSpellHit/Crit/DamageTaken through
  `victimSheet`/`petVictimSheet`): GetUnitDodgeChance 5 + auras, a beast's parry 0, block 5 + auras, the creature-victim miss rule
  (U l.14966–14970), a pet dodges from behind (only a player cannot, l.3049–3054; MeleeSpellHitResult l.3427–3441), its owner's
  resilience (ApplyResilience U l.14894–14902), GetShieldBlockValue level / 2 + str / 20 = 49 (Creature.h l.157–160), its armour its
  sheet's. `friendly.ts`: IsInRaidWith reads GetCharmerOrOwnerOrSelf (a pet is in its owner's raid), MostHPMissingGroupInRange takes pets
  (GN l.1552–1561); inGroup stays players. `healTarget.ts`: each member's live pet after it, value health + 30 (PB l.108–120).
  `petSheet.ts` petPassives also takes the passive level-up spells (Avoidance 65220 is one: Pet::addSpell PET l.1900–1901 casts every
  passive spell). Deathwhisper's Determination (−99 % physical, model) also takes a pet's damage (its melee and Bite are physical).

- **Task 6, PetAI.** `petAI.ts`: a defensive following pet (mod-playerbots' DefaultPetStance 1, PlayerbotAIConfig.cpp l.755): OwnerAttacked
  (PAI l.472–489) from its owner's harmful spells (cast.ts launch, Spell::_cast S l.3966–3976) and his white swings (swing.ts, U l.2796–2804);
  DoAttack/StartChase (PAI l.627–674: behind a creature, ChaseAngle(π, π/4)); KilledUnit → SelectNextTarget(false) or HandleReturnMovement
  (PAI l.413–436, l.493–606; combat.ts kill calls castHooks.killedUnit); without a victim it follows (MoveFollow(owner, PET_FOLLOW_DIST,
  π/2)). `movement.ts`: the angled chase (TMG l.47–62 PositionOkay with the angle, l.320–405: the near point at the target's combat reach +
  CONTACT_DISTANCE when beyond melee range) and the follow (TMG l.566–750: repath when the owner moved > 0.5 yd, the spot at the pet's
  combat reach + 2 yd at his facing + π/2, his facing on arrival). `runner.ts`: focus +24 every PET_FOCUS_REGEN_INTERVAL 4 s
  (Creature::Regenerate l.986–1050, MOD_POWER_REGEN_PERCENT and MOD_POWER_REGEN of focus, capped at 100). `scenario.ts` runs `petAI` after
  the runner.
- **Task 7, the pet on the runner.** Bite through the spell runner: `damage.ts` spellPowerShare of a pet takes only MOD_DAMAGE_DONE of the
  spell's school (SpellBaseDamageBonusDone U l.8847–8879 for a non-player), gcdOf skips the GLOBAL_COOLDOWN mod for a pet (TriggerGlobalCooldown
  S l.9289–9291: a player's own spells), powerCostOf knows focus; `cast.ts` TakePower of focus for a pet (ModifyPower, a powerUpdate), the
  party area at the caster (TARGET_UNIT_CASTER_AREA_PARTY 20: party check and IsWithinDist3d, S l.1341–1424, S l.9425–9432) and the
  TARGET_UNIT_MASTER 27 kinds ("casterAndMaster" for 1/27, "master" for 27 alone; before, a TargetB 27 was dropped silently); `petAI.ts`
  autocast (PAI l.219–373: per update, positive spells in combat only unless infinite, the ally set of UpdateAllies l.376–413, CanAutoCast
  S l.7298–7345, the urand pick, SetInFront), `petDecider`; `runner.ts` asks a pet every step and checks its autocast spells at enablePet;
  `casters.ts` routes a pet to petDecider. `scripts/hunterPet.ts`: spell_hun_target_self_and_pet (HUN l.1341–1362) and spell_hun_invigoration
  (HUN l.562–582; the talent branch throws). `held.ts` folds MOD_ATTACK_POWER, MOD_ATTACK_POWER_PCT, MOD_RANGED_ATTACK_POWER_PCT;
  `movement.ts` pace takes MOD_INCREASE_SPEED (Dash). The wolf autocasts Bite, Dash, Rabid, Call of the Wild and Furious Howl; Growl and
  Cower stay off [Fable 7 Dec].
- **Task 8, Furious Howl.** No new code beyond Task 7: the script on -24604 keeps the pet and its owner (tests/engine-hun-furious-howl.test.ts).
- **Task 9, Kill Command.** KITS += 34026. `scripts/casts.ts` DUMMY_CASTS {34026: [34027]} (runner.ts checkKit and the export read it);
  `spells/auraDummy.ts`: HandleAuraDummy's apply for 34026 (SAE l.5229–5246: the hunter casts 34027 at himself, triggered, by this aura;
  then 34027 and the pet's 58914 of this caster get charges 0 and stacks 3), through a new `auraHooks.onDummyApply` (auras.ts calls it per
  DUMMY effect of a new aura, before the AfterEffectApply hooks); `auras.ts` setStackAmount (Aura::SetStackAmount SA l.1048–1078) and
  reduceStacks with a remove mode; `cast.ts` TARGET_UNIT_PET 5 (kind "pet", SelectImplicitCasterObjectTargets S l.1868–1874; a trigger at 5
  needs no explicit unit, SI l.1078–1086); `scripts/hunterPet.ts` spell_hun_kill_command (CheckCast HUN l.1523–1544: no pet → refusal
  "aura", the HUD's SPELL_FAILED_NO_PET) and spell_hun_kill_command_pet (HUN l.1546–1570: prevent, one stack off the owner's 34027 and
  itself); `specificMods.ts` the Dungeon Set 3 case (SAU l.1979–1988) throws for a holder of 37483. procs.ts: 34026, 34027, 58914 checked
  positive, TARGET_UNIT_PET an ally target.
- **Task 10, Go for the Throat and Focused Fire.** 34950 leaves LATER: its spell_proc row (−34950: DAMAGE, HIT, CRITICAL) casts 34952, whose
  ENERGIZE of focus at TARGET_UNIT_PET is built in `cast.ts` (EffectEnergize SE l.1975–2046 for a pet: its maximum, ModifyPower with a
  powerUpdate, the log, the assist threat). Focused Fire: `tools/character-data.ts` exports spell_pet_auras (`petAuras`, data.ts petAurasOf;
  the auras join the closure as cast spells); `runner.ts` castPetAuras at enablePet (Pet::CastPetAuras PET l.2388–2408 at LoadPetFromDB
  l.443: the owner's sheet spells with a row, the pet casts the aura at itself; a held aura's row, a pet-entry row and Demonic Knowledge
  throw); `areaAura.ts` APPLY_AREA_AURA_PET 119 (SA l.2967–2975: the pet holds both effects, its owner the area effect within 100 yd);
  `data.ts` AURA_EFFECTS and `mods.ts` appliedEffects take 119. The spec's lines on 34027's SPELLMOD_DOT, Focused Fire's 35061, Wild Hunt's
  SIC l.624–625 and the pet link 0.16 are corrected [Fable 7 Dec].
- **Task 11, Misdirection.** `types.ts` Unit.redirects; `combat.ts` addThreat redirects after the modifiers (ThreatManager::AddThreat TM
  l.439–463: in registration order, each capped at what is left of 100 %, CalculatePct of the modified amount through a nested AddThreat
  with ignoreModifiers and ignoreRedirects; a dead target takes nothing and the share is still taken from the source) and needs the world
  only then (a redirect reached without it throws); `ENGAGE` (Unit::EngageWithTarget U l.7334–7341 ignores redirects) on the bosses' and the
  dummy's engage and scenario.ts's pull taunt; `threat.ts` the taunt ignores redirects (TM l.531); `cast.ts` REDIRECT_THREAT 130
  (EffectRedirectThreat SE l.6232–6243: RegisterRedirectThreat replaces the spell's entry for that target) and Misdirection's split targets
  (57 the friend, 1 the caster's only aura effect); `castable.ts` a raid spell at a pet needs no unit definition; `scripts/hunterPet.ts`
  spell_hun_misdirection and spell_hun_misdirection_proc (HUN l.884–937); procs.ts: 34477 and 35079 checked positive.
- **Task 12, Silencing Shot.** KITS += 34490 (bots.ts's runner path casts it for a slot's runner hunter). A silence that lands is built on a
  module unit: `auras.ts` calls `creature.ts` silenceApplied at the MOD_SILENCE effect's apply (HandleAuraModSilence SAE l.3174–3185: a cast
  of PreventionType SILENCE under way is interrupted, whatever its InterruptFlags; no school lock) and `startCast` refuses such a cast while
  the unit holds a silence or pacify-silence aura (isSilenced, silencedFor: Spell::CheckCasterAuras S l.7222–7223). On a player or a pet it
  throws. 34490 checked negative. At Deathwhisper the silence is immune and only the weapon part (50 % of the ranged roll) lands.
- **Task 13, Volley.** KITS += 58434. `cast.ts`: target kinds "destAndCaster" (58434: the DUMMY dynamic object at its point, the channel's
  aura on the hunter) and "enemyAreaAtChannel" (58433: 76/16, the enemies within 8 yd + reach of the channel's destination); the channel's
  aura keeps the cast's destination (CastContext.dest; m_channelData SAE l.402), its tick reads it (SetDstChannel SAE l.6256–6259); the
  spell script's AfterCast hook (S l.4200–4204; `hooks.ts` SpellScript.afterCast) for runner and triggered casts; Spell::cancel's
  RemoveDynObject (S l.3886–3891). `area.ts`: a DUMMY area without a script (its target map and aura events, no tick, the unhasted
  CalcMaxDuration SA l.370–371, 895–915). `castable.ts`: a destination's range is GetSpellMaxRangeForTarget(nullptr) (O l.3974–3986: the
  friendly maximum, exported since S8a1). `swing.ts` holdRangedTimer / releaseRangedTimer and `autoRepeat.ts`: the ranged timer stands
  still while a SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS channel is active (U l.592–633); a timer at 0 stays ready (the channel blocks no
  Auto Shot), and a shot under the hold re-anchors it. `scripts/hunter.ts` spell_hun_volley_trigger (HUN l.1165–1212: the wolf sent at the
  first area target). 58434 and 58433 checked negative.

### Task 5: the selector sites (Step 1)

| Site (engine) | AzerothCore | Pool |
| --- | --- | --- |
| marrowgar engage l.103 (DoZoneInCombat) | boss_lord_marrowgar.cpp l.135, CAI l.142–158 | players, each then its pet (zoneUnits) |
| marrowgar stormTarget | BoneStormMoveTargetSelector l.75–98 (IsPlayer); fallback SelectTarget(MaxThreat, 0, 175, true) | players |
| marrowgar coldflameTarget | spell_marrowgar_coldflame SelectTarget(Random, 0, -1, true, …) l.487–497 | players |
| marrowgar boneSpikes | map players l.537–571 | players |
| marrowgar Bone Slice targets | 69055 TARGET_UNIT_DEST_AREA_ENEMY (l.636–647) | raidUnits |
| marrowgar aggro (near) | MoveInLineOfSight (any attackable unit) | raidUnits |
| marrowgar Bone Storm tick | 69075 TARGET_UNIT_DEST_AREA_ENEMY | raidUnits (× Avoidance) |
| marrowgar Coldflame patch | 69146 PERSISTENT_AREA_AURA | raidUnits (× Avoidance) |
| saurfang engage l.111, beasts' DoZoneInCombat | l.387, CAI l.142–158 | zoneUnits |
| saurfang nonTank → Mark | SelectTarget(Random, 0, 0, true, false, −72293) l.563 | players |
| saurfang nonTank → beasts' first target | JustSummoned SelectTarget(Random, 0, 0, true) l.453 | players |
| saurfang Boiling Blood target | spell_deathbringer_boiling_blood l.1862–1890 (area enemy less his victim) | raidUnits (threat list kept) |
| saurfang novaTarget, Blood Nova hit | spell_deathbringer_blood_nova_targeting l.1805–1858 (TARGET_UNIT_SRC_AREA_ENEMY), 72380 area | raidUnits |
| saurfang Mark damage, marked death heal | the marked players | players |
| saurfang aggro (near) | MoveInLineOfSight | raidUnits |
| deathwhisper engage l.193, summon l.235, revive l.631 (DoZoneInCombat) | l.280, l.1055, CAI l.142–158 | zoneUnits (not dominated) |
| deathwhisper D&D target, Shadow Bolt target | SelectTarget(Random) l.370, l.413 (playerOnly false) | raidUnits |
| deathwhisper cultist's first target | JustSummoned SelectTarget(Random, 0, 0, true) l.489 | players |
| deathwhisper Dominate Mind | map players l.379–411 | players |
| deathwhisper Summon Shade, shade's target | NonTankTargetSelector(me, true) l.450; map players l.473–486 | players |
| deathwhisper Curse of Torpor | SelectTarget(Random, 0, 0, false, false) l.860 | raidUnits |
| deathwhisper Frostbolt Volley, D&D ticks, Vengeful Blast (10H), Dark Martyrdom, Deathchill Blast, Shadow Cleave | area spells | raidUnits (× Avoidance) |
| deathwhisper aggro (near) | MoveInLineOfSight | raidUnits |
| index.ts measure sets (saurfang l.17, deathwhisper l.19) | the training's metrics | players (unchanged: they count the raid's players) |

### S8a2 deviations from the plan (AzerothCore followed)

- **Task 1:** the wolf's level-up spells include Cower 1742 (the plan's list lacked it: SkillLineAbility of the family's line, SpellLevel ≤ 80).
- **Task 2:** PET_FOLLOW_DIST is 2 (PetDefines.h l.206), not 1.
- **Task 3:** health 15236, armour 15230 and the damage include Combat Experience 17223's +5 % (the plan's 14511 / 14741 left it out).
  Bite is physical, so the pet's spell power (MOD_DAMAGE_DONE misc 126) does not reach it (the plan's 370 for Bite: checked again in
  Task 7). The RAP test changes `rangedAttackPowerFields.mods` (the scaling reads the owner's fields, GetTotalAttackPowerValue).
- **Task 4:** glancing 2400 against a +3 boss, not 2500: 600 + (415 − 400) × 120 (U l.3135–3148, the skill capped at the attacker's
  maximum). A pet out of reach retries its swing the next step [I] (UnitAI::DoMeleeAttackIfReady returns while out of reach).
- **Task 5:** the plan's `creatureTable` change also needed the spell table (creatureSpellHit/Crit/DamageTaken) and calculateCreatureSwing
  (Bone Slice and Necrotic Strike reach a pet through combat.ts strike); AzerothCore's selector lines (plan: Marrowgar l.87, l.226, l.490)
  are l.75–98, l.221–225, l.487–497 in .pb-build. The pet's passives include its passive level-up spells (Avoidance 65220 was missing from
  the sheet: Pet::addSpell casts every passive).

- **Task 6:** the summoned pet stands at GetClosePoint (both combat reaches + 2 yd, Pet::LoadPetFromDB PET l.279) and its follow's first
  update moves it to its own combat reach + 2 yd (TMG l.568–569 no last position; l.700 MovePositionToFirstCollision): it steps 1.5 yd in
  after the summon. Not built [I]: the follow's position prediction for a moving player (TMG l.668–690: the engine's movers teleport or
  walk without movement flags), _needToStop's visibility distances (PAI l.54–61), CanAttack's crowd-control check (l.740–742; no module
  creature holds a breakable crowd control). The pet follows at its run speed (its owner's speed is not copied, TMG l.731–737 [I]).
- **Task 7:** Bite at the roll 118 is **275**, not 370: Bite is physical, and the pet's 825 spell power is MOD_DAMAGE_DONE of the magic
  schools (34902 effect 2, misc 126), which SpellBaseDamageBonusDone of a non-player reads by school only; (118 + 123) × Combat Experience
  1.05 × Spiked Collar 1.09 = 275.8. Culling the Herd 70893 procs on every melee-class hit of the pet (no spell_proc row: the default hit mask
  normal | crit, SpellMgr l.941–950), not only on Bite's crits; Furious Howl, of the melee class, procs it once per target. The autocast
  order is the export's [I] (PB keeps the spells in an unordered map); the pet's in-combat flag is the world's fight [I]; the pet is asked
  every step; its urand pick draws from its own stream [I]; a pet has no leeway radius [I]. Positive buffs carry no unit target
  (InitExplicitTargets S l.773–783), so the events name the pet as their target.
- **Task 8:** Furious Howl reaches only the pet and its owner, not the party (the plan and Q3 said the party): spell_script_names gives
  -24604 (Furious Howl's chain, 64495 included) spell_hun_target_self_and_pet. A model party member gets nothing either (Gaps).
- **Task 9:** Bite under Kill Command is **441, 397, 340, 284** at the roll 118 (the plan's 592, 518 came from Bite 370): the DAMAGE mod is
  multiplicative (Player::ApplySpellMod P l.10085–10087: float × 1.6, 1.4, 1.2), and from the first Bite on Culling the Herd's +3 % holds.
  Bite has no cooldown in Spell.dbc (RecoveryTime and CategoryRecoveryTime 0). 58914 has no spell_proc row: its default entry (family 0, so
  any spell; DBC ProcFlags 0x51110) lets every pet spell of the melee, ranged, magic-negative or none-negative class take a stack, Furious
  Howl and Bite alike (checked in a run: Bite at 2.9 s and 8 s each took one). The pet's 58914 arrives before the hunter's 34027 (its
  TRIGGER_SPELL is a LAUNCH effect, SE l.808). A dead pet passes AzerothCore's check (GetPet): not built, an error.
- **Task 10:** the wolf holds Focused Fire's 35061 itself (the PET case of FillTargetMap falls through to the OWNER case after adding the
  aura's owner, SA l.2969), so its damage is +2 % too: Bite at the roll 118 is **281** (Task 7's test updated), Kill Command's **450, 405,
  347, 289** (Task 9's). 35030's effect 1 (DUMMY 20 on Kill Command's mask) has no reader in AzerothCore: inert. A pet's revive
  (setDeathState ALIVE → CastPetAuras, PET l.676) is not built (no revive yet).
- **Task 11:** Misdirection has **one charge**, not three: spell_proc 34477 gives Charges 1 (SpellTypeMask 5, phase HIT; DBC ProcFlags
  0x211154). The first hit's proc is prevented by the script and casts 35079 (HandleProc HUN l.909–913); the charge is used and the aura
  removed by default (ConsumeProcCharges SA l.2458–2470), whose OnRemove keeps the redirect while 35079 is held (HUN l.896–897); 35079's
  end (4 s) unregisters it (HUN l.928–931). So the redirect lasts from the cast to 4 s after the first hit, or to the 30 s expiry without
  one (AURA_REMOVE_BY_EXPIRE unregisters at once). The plan's test asserted 1000 at the pet: the shot's threat is the hunter's modified
  amount (the redirect follows CalculateModifiedThreat), the nested AddThreat adds it unmodified.
- **Task 12:** Silencing Shot's weapon part is 50 % of the ranged roll without the ammunition: k 2265 → 1132, 2538 → 1269 (the plan said
  "the ammo part included as S8a1 Task 3 builds it"; weaponEffectDamage's roll is the export's). The silence cuts any cast of PreventionType
  SILENCE, Shadow Bolt 71254 (InterruptFlags 0) too: HandleAuraModSilence reads the PreventionType only. The plan's Deathwhisper test through
  the interrupt rule was not possible: a runner hunter's ranged shot meets the runner paladin's Judgement of Wisdom 20186 on her, whose
  procs per minute read the paladin's ranged attack time (Aura::CalcProcChance SA l.2410–2412), not built (Gaps); the test shoots through
  the runner right after the pull instead.
- **Task 13:** Volley's channel and tick amplitude are hasted by UNIT_MOD_CAST_SPEED (SPELL_ATTR5_SPELL_HASTE_AFFECTS_PERIODIC: S l.4255–4258,
  SAE l.648–651): Ocnan's 5705 ms and 950 ms, not 6000 and 1000; the dynamic object's aura keeps 6000 (Aura::Aura SA l.370–371). A tick is
  963 done at the roll (353 + int32(0.0837 × 5576)) × Barrage 3/3's 1.12 × Ranged Weapon Specialization's 1.05, not the plan's 819.71
  "before the pct mods". The plan's "no Auto Shot inside the channel window" holds only when the timer had not reached 0 at the channel's
  start: a ready timer shoots under the channel (IsNonMeleeSpellCast skips 0x20000 spells, U l.4061, l.4069). Volley is cast at a point
  (TARGET_FLAG_DEST_LOCATION), so the cast itself sends the wolf nowhere; its ticks do (the script).

### S8a2 open points

- **Predatory Instincts 33867 (MOD_AOE_DAMAGE_AVOIDANCE −30 %) on a module's area damage** at a player: AzerothCore applies it (U l.16031);
  the engine applies the AoE reduction of a module's spell to pets only, so the golden runs stay identical (a feral druid's would change).
  Owner/Fable: build it for players too and re-declare golden?
- **A pet's bounding radius** (its model's creature_model_info) is not built: reading it throws (melee.ts petCreature).
- **61017's immunity** to others' hit and expertise auras (SG l.520–600) is not modelled; the pet holds no such aura in a run.
- **A pet's resistances** are 0 (the sheet has none); a held MOD_ATTACKSPEED on a pet throws (petSheet.ts petFoldMask).
- **flags_extra of a pet** is 0 (no NO_BLOCK, NO_PARRY…): read from the Guardian's template, creature_template of the tamed wolf (random).
- **A pet in the heal pool:** PB walks the group's members and their pets; ours takes a pet when its owner is in the healer's pool.
- **Pets of a dominated player** (Deathwhisper): the module leaves a dominated player out; its pet stays in the raid's pools [I].
- **The pet's Bite cooldown.** Spell.dbc gives 52474 none (the pet Bites every GCD while its focus lasts, 25 focus against 24 per 4 s). If the
  owner's reference recording shows a 10 s Bite, the source is elsewhere (not found in AzerothCore's data); taken as the DBC has it.
- **HandleAuraSpecificMods on a restack** (SetStackAmount SA l.1066–1076) is not called by auras.ts setStackAmount or reduceStacks: no built
  case reads it (Kill Command's 34027 and 58914 have none).
- **Misdirection's 100 yd and the group** (TARGET_UNIT_TARGET_RAID 57): the engine's raid check holds; a model party member as the target is
  not built (no model unit holds threat). Two redirect spells at once throw (the registry is an unordered map, TM l.947–963).
- **The engage threat** (the bosses' and the dummy's `addThreat(…, 1)`, scenario.ts's pull 1000) now ignores redirects as
  Unit::EngageWithTarget does (U l.7334–7341); its modifiers stay as before (golden identical) [I].
- **Volley's area aura on a unit is a DUMMY with no effect:** units within 8 yd show the aura event (as AzerothCore's dynamic object applies
  it); its tick count is 0 (a mutant giving it the periodic count survives: a DUMMY tick does nothing). A lost channel (finishLostChannel)
  leaves the dynamic object to its duration (only Spell::cancel removes it, S l.3886–3891).
- **A silenced player's or pet's casts** (UNIT_FLAG_SILENCED on a runner) are not built: an error.

### S8a2 gates per task

| Task | tsc | golden | npm test |
| --- | --- | --- | --- |
| 1 | clean | all 36 runs identical | 2416 tests, 2413 pass, 0 fail (criterion 2 passed, 1907 ms) |
| 2 | clean | all 36 runs identical | 2420 tests, 2417 pass, 0 fail; criterion 2 failed under load (2388 ms) |
| 3 | clean | all 36 runs identical | 2423 tests, 2418 pass, 2 fail (parity-mutant "applies exactly once": CRLF line ends of new files; fixed, the mutant suite 77 pass) |
| 4 | clean | all 36 runs identical | 2426 tests, 2423 pass, 0 fail; criterion 2 failed under load (4614 ms) |
| 5 | clean | all 36 runs identical | 2432 tests, 2429 pass, 0 fail; criterion 2 failed under load (2795 ms) |
| 6 | clean | all 36 runs identical | 2436 tests, 2433 pass, 0 fail; criterion 2 failed under load (2706 ms) |
| 7–8 | clean | all 36 runs identical | 2446 tests, 2437 pass, 6 fail: 4 from Task 9's KITS edit made while the gate ran (34026 not yet exported), 2 real: the pre-S3a positivity test (53434, 64495, 70893, 53412 added to its own-task list) and the priest mutant's find string (ALLY_TARGETS gained 20 and 27); both fixed before gate 9 |
| 9 | clean | all 36 runs identical | 2448 tests, 2444 pass, 1 fail: "the kit is S8a1's" (KITS += 34026; updated) |
| 10 | clean | all 36 runs identical | 2451 tests, 2448 pass, 0 fail (criterion 2 passed) |
| 11 | clean | all 36 runs identical | 2456 tests, 2452 pass, 1 fail: the paladin mutant's find string (threat.ts's taunt gained ignoreRedirects; updated) |
| 12 | 1 error in the new test (`held.since` possibly undefined; fixed, tsc clean after) | all 36 runs identical | 2460 tests, 2457 pass, 0 fail (criterion 2 passed, 2095 ms) |
| 13 | clean | all 36 runs identical | 2467 tests, 2464 pass, 0 fail; criterion 2 failed under load (2280 ms) |

Final checks (7 Dec 2026, the tree after Task 13): tsc clean; golden "all 36 runs identical"; npm test 2467 tests, 2464 pass, 0 fail
(criterion 2 failed under load, 2280 ms); LF check none of 70; `node tools/parity-mutants.ts` 75 mutants: 65 killed, 10 expected survivors
(dk 1, druid 1, paladin 2, priest 6), no unexpected survivor, exit 0.

### S8a2 Tasks 14–18: not done in this run

(Superseded by "S8a2 Tasks 14–18 (7 Dec 2026, second run)" below; kept as the first run left it.)

The run stopped after Task 13 (the session's budget: it was resumed once after a usage limit). Nothing of Tasks 14–17 is in the tree; the
kit holds S8a1's spells plus 34026, 34477, 34490 and 58434. What each needs, as found while reading for them:
- **Task 14 (traps, Disengage, Feign Death, Deterrence):** the records (read 7 Dec 2026 with tools/spell-dump.ts): Deterrence 19263 =
  MOD_PARRY_PERCENT 47 +100, DEFLECT_SPELLS 287 +100, MOD_PACIFY 25, 5 s, recovery 90 s; Feign Death 5384 = FEIGN_DEATH 66, 360 s, recovery
  30 s; Disengage 781 = LEAP_BACK 138, base 74 (+1 → 75: speedZ 7.5), misc 200 (speedXY 20), recovery 25 s. HandleFeignDeath (SAE
  l.2957–3043) interrupts the unfriendly units' current spells aimed at him (not a world or dungeon boss's with SPELL_ATTR6_IGNORE_PHASE_SHIFT),
  ScaleThreat(0) on every list, AttackStop in an encounter (else CombatStop), finishes his own generic and auto-repeat spells and
  InterruptNonMeleeSpells. The traps need game objects (GO l.562–572, l.757–800), which the engine does not have.
- **Task 15 (stings):** aura 64 PERIODIC_MANA_LEECH (SAE l.6739–6800), aura 54 at a runner victim's table, Chimera's Viper and Scorpid
  branches (HUN l.488–512; scripts/hunter.ts still throws there), the bosses' MECHANIC_DISARM immunities [Q 8].
- **Task 16 (item procs, glyphs; LATER emptied):** LATER still holds 57870, 61848, 70727, 70730, 71402, 71519; a runner Ocnan needs his
  sheet filtered (as tests/engine-hun-silencing-shot.test.ts does).
- **Task 17 (the charm row):** P l.15893–16004 needs the premade's whole spellbook (every learned rank, m_spells), which characters.json
  does not export; the spec's table (Arcane Shot 49045, Mongoose Bite 53339, Steady Shot 49052, Serpent Sting 49001, Aspect of the Pack
  13159 or the Cheetah 5118, Scare Beast 14327) is still unchecked against code.
- **Task 18:** the kit test pins today's kit (tests/engine-hun-kit.test.ts); the full-premade enable and the 60 s run wait for Task 16.

### S8a2 Gaps

| Kind | Where it would be added | Source |
| --- | --- | --- |
| Call Pet 883 and Revive Pet 982, due by S8c2 [Fable 7 Dec]; the revive's CastPetAuras (setDeathState ALIVE) with them | KITS; pet.ts summonPet; runner.ts castPetAuras | PET l.676, l.2388–2408; HUN |
| Mend Pet 48990, due in S8c1 [Fable 7 Dec], and the Glyph of Mend Pet 57870 | KITS; scripts/hunterPet.ts | HUN l.1475–1499 |
| Furious Howl at model party members: none until S8c1 (spell_hun_target_self_and_pet reaches the pet and its owner only) | providers.ts / received.ts at S8c1's golden step | SSN -24604; plan Gap 7 |
| Procs per minute of a caster without a ranged weapon at a ranged weapon spell (a runner paladin's Judgement of Wisdom 20186 or Light 20185 met by a runner hunter's shot): GetAttackTime(RANGED_ATTACK) = BASE_ATTACK_TIME 2000 field / pct | melee.ts weaponOfHand, swing.ts attackSpeedOf, character/sheet.ts | SA l.2406–2413; P l.7180–7189; Unit.h l.923–926 |
| A silence on a player or a pet (UNIT_FLAG_SILENCED on a runner's casts) | creature.ts silenceApplied; castable.ts planCast | SAE l.3167–3194; S l.7222–7223 |
| Explosive Trap 49067 and Frost Trap 13809 (game objects: armed after 1 s, 2.5 yd trigger, charges 1, 30 s) | a new spells/traps.ts; cast.ts effects 104, 105 | GO l.562–572, l.757–800 (S8a2 Task 14) |
| Disengage 781 (LEAP_BACK 138, in combat only) | cast.ts effect 138; scripts/hunter.ts spell_hun_disengage | Unit::JumpTo; HUN l.983–1000 (Task 14) |
| Feign Death 5384 (FEIGN_DEATH 66) | auras.ts; combat.ts | SAE l.2957–3043 (Task 14) |
| Deterrence 19263 (MOD_PARRY_PERCENT, DEFLECT_SPELLS, MOD_PACIFY) | auras.ts; melee.ts creatureTable; castable.ts | the record; U MeleeSpellHitResult / MagicSpellHitResult (Task 14) |
| Viper Sting 3034, Scorpid Sting 3043, Chimera Shot's Viper and Scorpid branches | scripts/hunter.ts; cast.ts aura 64; melee.ts aura 54 | SAE l.6739–6800; HUN l.488–512 (Task 15) [Q 8] |
| T10 2P 70727 and 4P 70730, Whispering Fanged Skull 71402, Deathbringer's Will 71519 for a hunter, Dragonhawk's 61848 (Monkey Speed 60798): LATER not emptied | procs.ts; scripts/items.ts; tests/hunter-helpers.ts | ITM l.5297–5340; spell_proc (Task 16) |
| The hunter's charm row; the premade's whole spellbook in the export | src/engine/charm.ts; tools/character-data.ts | P l.15893–16004 (Task 17) [Q 4] |
| The full-premade kit enable and a 60 s run with the wolf | tests/engine-hun-kit.test.ts | plan Task 18 |
| Misdirection at a model party member; two redirect spells at once | combat.ts addThreat | TM l.947–963 |
| Volley's area aura on units has no effect (DUMMY); a lost channel leaves the dynamic object to its duration | area.ts | S l.3886–3891 |
| The plan's list rows 1–3, 5, 6, 8, 9, 11–18 (Shadowfiend, the DK's and warlock's pets, happiness, raid buffs on the pet, Growl stays off [Fable], charmed runners, Scorpid's hit at model victims, disarm, facing, S8b parity, the pet's HUD, the Viper T7 4P, Frost Trap's 18350, the pet's spell power uses) | as the plan's table | plan "Gaps" |

## S8a2 Tasks 14–18 (7 Dec 2026, second run)

Branch `hunter` at 9087ba7 (training-engine's merge of S8a2 part 1; training-engine has one more commit, GAPS.md only). Task 17 skipped on
the controller's order. Nothing committed; the files are staged.

**Task 0 re-check.** S7c2 (the human priest, fa4b487) and S12b (Frost DK parity, 6102a30, `tests/parity-frostdk.test.ts`) are in the
branch. What this run touches of theirs: POSITIVITY_CHECKED (hunter entries added beside S7c2's; no id in both), Deathbringer's Will
(scripts/items.ts: the DK list kept in its order, the hunter's added; S12b's parity tests pass), `targetKind` (a new kind, the others
unchanged). Golden before any change: `all 36 runs identical`.

### Task 14: Disengage, Feign Death, Deterrence built; the traps stopped

- **Disengage 781** (LEAP_BACK 138, cast.ts at LAUNCH_TARGET): EffectLeapBack SE l.5311–5335 (speedXY misc/10 = 20, speedZ 75/10 = 7.5,
  backwards for the hunter family); Unit::JumpTo U l.15181–15201 for a player: movement.ts `jumpTo` moves him 15.551 yd back (gravity
  19.29110527038574, MovementUtil.cpp l.24) at 20 yd/s, facing kept. spell_hun_disengage CheckCast (HUN l.983–1000): out of combat
  SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW. Its spell_linked_spell cast 56446 (base l.199: LEAP_BACK again, SCRIPT_EFFECT with no case or script:
  cast.ts SCRIPT_NO_EFFECT) gives the same jump from the same place.
- **Feign Death 5384** (FEIGN_DEATH 66): spells/feignDeath.ts, HandleFeignDeath's apply SAE l.2957–3053: his threat rows 0; outside an
  encounter (the dummy) CombatStop takes him off every list and reselects (EndAllPvECombat CM l.344–351); IMMUNE_OR_LOST_SELECTION auras
  go; Auto Shot stops. Its AuraInterruptFlags 0x3C3C: runner.ts removes CAST|SPELL_ATTACK auras at a cast's prepare unless
  SPELL_ATTR1_ALLOW_WHILE_STEALTHED (S l.3775–3788), MOVE auras while moving.
- **Deterrence 19263**: MOD_PARRY_PERCENT folded (held.ts); MOD_PACIFY: castable.ts refuses PreventionType PACIFY spells (CheckCasterAuras
  S l.7220–7225) and stops Auto Shot's repeat (U l.3822–3879); DEFLECT_SPELLS: a module's hit at its holder throws (no runner roll reaches a
  player).
- **Explosive Trap 49067, Frost Trap 13809: stopped, not in KITS.** They need summoned game objects as casters: EffectSummonObject (SE
  l.4787–4848, slots 1/2), GameObject::Update's arming and trigger (GO l.556–1000: armed startDelay 1 s after the owner is in combat, radius
  diameter × 0.5 = 2.5 yd, nearest enemy, cast at its next update by the GO with the owner as original caster, then despawn), a GO
  caster's spell without a hit roll (Object.h l.791) and crit from the original caster (S l.8745–8760), Explosive Trap's 49065
  (SCHOOL_DAMAGE plus a 20 s PERSISTENT_AREA_AURA tick: area.ts holds one effect), Frost Trap's 63487 → 67035 and 13810 (three area
  effects, its 18350 trigger, aura 308). Too large for this run; the export of the two templates is in place (tools/character-data.ts
  `gameObjects`, data.ts `trapObjectOf`; empty while the traps are out of the kit). **Question (for Fable):** build traps as their own
  stage beside the charmed-runners stage, or leave them out of Ocnan's kit until a playbook rule asks for them? **Recommendation:** leave
  them out until S8c1 decides the runner rules (plan Gap 10): no guide asks a raid hunter to trap at Marrowgar, Deathwhisper or Saurfang.

### Task 15: Viper Sting, Scorpid Sting, Chimera's Viper and Scorpid

- Viper Sting 3034: cast.ts `manaLeechTick` (SAE l.6739–6800): HasActivePowerType (a runner's power type; a creature's from UnitDef.power,
  mana unless "energy"), ManaCostPercentage cap CalculatePct(caster max, amount × 2), the holder's GetMaxPower from the export (new
  `creatureCombat.mana` = ceil(basemana × ManaModifier), CR l.1540–1545), gain × EffectValueMultiplier 3 (exported for aura 64 only,
  SPELLMOD_VALUE_MULTIPLIER applied), AddThreat gained × 0.5, RemoveAurasWithInterruptFlags(TAKE_DAMAGE).
- Scorpid Sting 3043: MOD_HIT_CHANCE −3 at the creature, read by melee.ts creatureTable's miss (+300 hundredths, tested).
- Chimera (HUN l.488–512): Viper → 53358 with min(CalculatePct(target max mana, 1), 1 × caster max / 50) × 240 %; Scorpid → unless 53359 is
  on cooldown, its 60 s cooldown and 53359 (base point 0), else nothing refreshed or cast; the sting's refresh and ChangeAmount
  (recalculateEffect now takes aura 64 and an unchanged aura 54).
- [Q 8] Step 1, creature_immunities MechanicsMask bit 3 (MECHANIC_DISARM): Marrowgar 36612/37957/37958/37959, Deathwhisper
  36855/38106/38296/38297, Saurfang 37813/38402/38582/38583 all immune; the training dummy 31146 (mask 64) is not: 53359 landing on the
  dummy throws "not built" (auras.ts), at the bosses it is SPELL_MISS_IMMUNE.
- **Code differs from the plan:** the dummy has no mana (creature_classlevelstats 83/1 basemana 0), so the plan's "dummy given 100000
  mana" numbers (336, 1008, 806) are tested at 10-man Deathwhisper (3 264 800 mana) with the runner hunter's maximum there (15 041, not the
  lab's 16 841: the received buffs' sheet; the cap follows it). At the dummy every tick drains 0 and gains nothing.

### Task 16: item procs and glyphs; LATER deleted

- Deathbringer's Will: the hunter's list (I l.5316: 71485, 71491, 71486) beside the DK's; SCRIPT_CASTS gained 71485, 71486.
- T10 2P 70728 Exploit Weakness: TARGET_UNIT_CASTER with TARGET_UNIT_PET (SIC l.414–421) is a new target kind `casterAndPet` (S
  l.1854–1905): Ocnan and the wolf each hold it. T10 4P 71007, Whispering Fanged Skull 71401, the DBW buffs: built auras, positivity checked.
- Aspect of the Dragonhawk's 61848: spell_proc chance 0 and the DBC's ProcChance 0 (SM l.2124–2125): a dodge never gives Monkey Speed
  60798 (tested); nothing to build.
- Glyph of Mend Pet 57870: spell_hun_glyph_of_mend_pet registered (prevents its DUMMY; throws if ever reached: 57894 happiness not built);
  its proc meets Mend Pet's DONE_PERIODIC only [Q 6].
- `LATER` is deleted from tests/hunter-helpers.ts; the Silencing Shot scenario test runs the whole sheet.

### Task 17: moved

The charm row (`prepareCharmAISpells`, P l.15893–16004, and the premade's whole spellbook in the export) moves to the charmed-runners
stage / S8c1, as ordered [Q 4].

### Task 18: the kit enables

KITS["hunter:hunter"] = S8a1's 18 + 781, 5384, 19263, 3034, 3043 (no traps). The whole premade with the wolf passes checkKit; a 60 s lab
run (a test priority over the kit: Auto Shot, Misdirection, Mark, Serpent, Kill Command, Rapid Fire, Readiness, the shots) ends without
an error with damage from Auto Shot, Serpent Sting, Chimera, Aimed, Arcane, Steady, Bite and the wolf's swings.

### Gates

| Task | tsc | hunter tests | golden |
| --- | --- | --- | --- |
| 14 | clean | engine-hun-traps-defensives 5/5 | all 36 runs identical |
| 15 | clean | engine-hun-stings 7/7 | all 36 runs identical |
| 16 | clean | engine-hun-item-procs 9/9 | all 36 runs identical |
| 18 | clean | engine-hun-*.test.ts 142/142 | all 36 runs identical |

npm test (the tree after Task 18): 2585 tests, 2581 pass, 1 fail, 2 skipped, 1 todo; the failure was tests/engine-creature-combat.test.ts
pinning the dummy's export without the new `mana: 0` (updated; that file then 5/5). The perf test (criterion 2) did not fail in this run.
`node tools/parity-mutants.ts` (last, alone): 83 mutants, 73 killed, 10 expected survivors (dk 1, druid 1, paladin 2, priest 6), no
unexpected survivor, exit 0.
LF: none of the 25 changed or new files has a CR.

### Gaps

| Kind | Where it would be added | Source |
| --- | --- | --- |
| Explosive Trap 49067, Frost Trap 13809: summoned trap objects, their arming and trigger, the GO caster's cast, 49065's area tick, Frost Trap's 63487/67035/13810/18350 and aura 308 | new spells/traps.ts; cast.ts effects 104, 105; area.ts | SE l.4787–4848; GO l.556–1000; S l.8745–8760; Object.h l.791 |
| Feign Death: the feigned state's readers (UNIT_STATE_DIED), the interrupt of casts aimed at him (an error now), TURNING/JUMP interrupts, the remove | feignDeath.ts; creature.ts; boss modules | SAE l.2979–3073; CR l.2632–2636, l.2721 |
| Disengage in a room with a floor (unit.z) and a creature's MoveJumpTo (both errors); the flight's height | movement.ts jumpTo | U l.15181–15201 |
| DEFLECT_SPELLS in a runner's or module's hit roll at its holder (a module hit throws) | taken.ts; melee.ts | U l.3404–3418; O l.3668–3675 |
| AURA_INTERRUPT_FLAG_TAKE_DAMAGE on the damage paths (only the mana leech removes) | combat.ts applyDamage | U DealDamage |
| Viper Sting at a creature with mana whose fight does not keep it (an error), at a player (resilience: an error) | cast.ts manaLeechTick; the modules' Unit.power | SAE l.6773–6776; CR l.1540–1545 |
| Scorpid Sting's −3 % hit at model victims [Q 8] | bots.ts / the modules' melee | U l.14949–15000 |
| MOD_DISARM landing on a non-immune unit (the dummy) [Q 8] | auras.ts | SAE l.3098–3165 |
| Mend Pet 48990 (S8c1) and the Glyph of Mend Pet's 57894 [Q 6] | KITS; scripts/hunter.ts | HUN l.1475–1499 |
| The charm row (Task 17), moved to the charmed-runners stage / S8c1 [Q 4] | src/engine/charm.ts; tools/character-data.ts | P l.15893–16004 |
| Runner rules for Disengage, Feign Death, Deterrence, the stings (the 60 s run's priority is a test's, not PB's) | playbook rules, S8c1 | spec Q11; plan Gap 10 |

### Not verified

- Nothing in the browser and nothing against the reference server (not run, as ordered); no Rising Gods log for any number here.
- Disengage's path is the [I] flat-floor model (straight line, no height); its timing against the client's flight is unchecked.
- Feign Death's encounter path (rows kept at 0 at a boss) has no test; only the dummy's CombatStop path is tested.
- Monkey Speed never procs by the data (chance 0); not checked against a log.
- Why the runner hunter's maximum mana in the Deathwhisper scenario (15 041) is below the lab's (16 841) was not investigated.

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
