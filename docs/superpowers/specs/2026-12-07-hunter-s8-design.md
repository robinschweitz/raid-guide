# Real characters, stage S8: the Marksmanship Hunter (design)

Owner: every class is to be really playable on the spell runner. Done: the Fire Mage (S1), the Blood DK (S2), the Restoration
Druid (S3), the raid buffs (S5), the Protection Paladin (S6); the Discipline Priest (S7) is being built; "charmed runners"
(docs/superpowers/specs/2026-12-07-charmed-runners-design.md) comes after S7 and before S8. S8 is the hunter Ocnan, the default
raid's ranged physical damage dealer (raid.ts DEFAULT_RAID, `hunter:hunter`, premade 1, self buff Aspect of the Dragonhawk 61847;
Night Elf, Looks.ts race 4). Today he is a model bot (models.ts `hunter`: 5000 damage per second, 35 yd, threat 1). S1 is the
pattern for a damage dealer, S6 and S7 for depth. Design questions are settled with Fable, not the owner. The owner is not
interrupted.

**As reviewed: Fable approved this spec on 6 Dec 2026 after the corrections below.** Her answers stand in place of the questions
at the end and are marked [Fable, 6 Dec 2026, Qn]; her corrections are folded into the text and marked
[Fable, 6 Dec 2026, correction n]. Our own choices are marked "ours"; models and guesses are marked [I].

**Every spell_proc row is cited in its final state,** after the base file and all updates (SP updates are applied in name order; a
later UPDATE or DELETE wins), as `src/generated/characters.json` `spellProc` holds it. **Every talent and spell number comes from
its Spell.dbc record** (and its spell_proc row where one exists), never from a tooltip [Fable, 6 Dec 2026, correction 3]; a number
not yet read is marked "S8a1 reads it".

Abbreviations, all under `.pb-build/src/server` unless named otherwise:
- HUN = scripts/Spells/spell_hunter.cpp;
- S = game/Spells/Spell.cpp, SE = SpellEffects.cpp, SI = SpellInfo.cpp, SIC = SpellInfoCorrections.cpp, SA = Auras/SpellAuras.cpp,
  SAE = Auras/SpellAuraEffects.cpp, SM = game/Spells/SpellMgr.cpp;
- U = game/Entities/Unit/Unit.cpp, SS = game/Entities/Unit/StatSystem.cpp, P = game/Entities/Player/Player.cpp,
  PU = game/Entities/Player/PlayerUpdates.cpp, PET = game/Entities/Pet/Pet.cpp, PD = game/Entities/Pet/PetDefines.h,
  PAI = game/AI/CoreAI/PetAI.cpp, DBCS = game/DataStores/DBCStores.cpp, TM = game/Combat/ThreatManager.cpp;
- PB = .pb-build/modules/mod-playerbots/src; PBC = .pb-build/modules/mod-playerbots/conf/playerbots.conf.dist;
- SP = .pb-build/data/sql (base/db_world, updates/db_world).

Spell.dbc, SpellCastTimes.dbc, SpellRadius.dbc, SkillLineAbility.dbc and CreatureFamily.dbc values were read on 6 Dec 2026 from the
client's enGB chain (`F:\Wow\wow_second`) through the project's own DBC reader (src/data/Dbc.ts), and from
`src/generated/characters.json` where the spell is already exported.

## Why

The hunter is the default raid's only ranged physical class and the only one with a pet. While he is a model, the raid's
Hunter's Mark is deferred (providers.ts DEFERRED 53338, "Hunter's Mark: S5b", because only a runner hunter would read it),
Misdirection does not exist, the hunter's traps and Disengage are model reactions in bots.ts, and the human cannot play him. The
new engine parts are generic: ranged attacks and their hit table, an auto-repeat attack, ammunition, and a **pet unit** that later
classes reuse (warlock, Death Knight's ghoul, shaman wolves, the Shadowfiend and Mirror Image are all guardians on the same code,
PET l.1069 on).

## What S8 delivers

Ocnan fights with his real spells on S1's runner, for the bot and for the human. The new parts are:
- **ranged weapon attacks**: Auto Shot as an auto-repeat attack, the ranged-slot cast time, the ranged hit table, ammunition;
- **the Marksmanship kit**: shots, stings, aspects, Hunter's Mark, Rapid Fire, Readiness, Kill Command, Misdirection, Silencing
  Shot, Explosive Trap, Feign Death, Disengage, Frost Trap, Volley, Multi-Shot, and the talents that change them;
- **a minimum pet unit**: a wolf with the server's stats, scaling auras, Avoidance, melee, PetAI targeting and its specials;
- **threat redirection** (Misdirection) in the threat table;
- Hunter's Mark leaves DEFERRED: Ocnan casts it;
- **the hunter's charm row** for the charmed-runners stage: his charm table, a ranged attack at a player, and his pet while he is
  charmed [Fable, 6 Dec 2026, correction 7].

## Not in S8

- Taming, feeding, pet happiness changes, pet stable, pet loyalty, and pet talents beyond the premade link (the pet is always
  happy, a recorded deviation [Fable, 6 Dec 2026, Q2]).
- Beast Mastery and Survival specs; other hunter premades.
- Tracking spells other than Track Undead (Q13), Eagle Eye, Flare, Scare Beast, Feed Pet, Tame Beast, Beast Lore: known, not on
  the runner (Scare Beast and Mongoose Bite are in the charm table, below, and are built for it).
- Raptor Strike, Wing Clip: known, not on the runner.
- A quiver [Fable, 6 Dec 2026, Q14].

## The premade and the kit

From characters.json `specs["hunter:hunter"]`: "mm pve", talent link `502-035305101230013233135031351-5000002`
(PBC l.1921–1924), gear from Gear.ts (Ahn'Kahar set 50114–50118, mail, ranged slot 18: 49981 Fal'inrush, a crossbow; trinkets
50362 Deathbringer's Will and 50342 Whispering Fanged Skull).

**Glyphs** (items 42912, 43350, 45625, 43351, 43338, 42914): 56832 Serpent Sting, 57870 Mend Pet, 63065 Chimera Shot, 57903 Feign
Death, 57866 Revive Pet, 56826 Steady Shot (its amount applies while the target has the hunter's Serpent Sting, U l.8512–8517).
S8a1 reads each glyph's amount from its record.

**Talents (25).** The numbers given are read from the records; the rest S8a1 reads.

| Talent | Record and rule |
| --- | --- |
| 19556 Improved Aspect of the Hawk | two ADD_FLAT_MODIFIER (107) effects, misc 18 and 8; Hawk/Dragonhawk proc 6150 Quick Shots (spell_proc −13165, SP 2026_02_18_01 l.603) |
| 35030 Focused Fire | spell_pet_auras (35030, 0, 0, 35061): the pet casts 35061 at itself, APPLY_AREA_AURA_PET 119, MOD_DAMAGE_PERCENT_DONE +2 % all schools, held by the pet and reaching its owner within 100 yd (SA l.2967–2975); effect 1 (DUMMY 20 on Kill Command's class mask) has no reader in AzerothCore: inert [corrected in S8a2, Fable 7 Dec 2026] |
| 53622 Focused Aim | S8a1 reads it |
| 19431 Lethal Shots | S8a1 reads it |
| 34484 Careful Aim | S8a1 reads it |
| 19490 Mortal Shots | S8a1 reads it |
| 34950 Go for the Throat | ranged crit → 34952, focus to the pet (spell_proc −34950, l.561) |
| 19434 Aimed Shot | the shot |
| 34949 Rapid Killing | kill → 35099 (spell_proc −35100, l.560) |
| 19466 Improved Stings | S8a1 reads it |
| 23989 Readiness | the spell (HUN l.669–719) |
| 24691 Barrage | S8a1 reads it |
| 34476 Combat Experience | S8a1 reads it |
| 19509 Ranged Weapon Specialization | S8a1 reads it |
| 53238 Piercing Shots | rank 3, procChance 100; crit → bleed 63468 (spell_proc −53234, l.520; HUN l.1622–1661) |
| 19506 Trueshot Aura | the raid's area aura (owned, S5) |
| 35111 Improved Barrage | S8a1 reads it |
| 34489 Master Marksman | S8a1 reads it |
| 53217 Wild Quiver | rank 3, **procChance 12 %** (Spell.dbc field ProcChance; spell_proc −53215, SP 2026_02_18_01 l.522, has Chance 0, so the record's chance holds); PROC_TRIGGER_SPELL 53254 "Wild Quiver Auto Shot"; effect 0's amount 10 is not the chance, its use is read in S8a1 [Fable, 6 Dec 2026, correction 3] |
| 34490 Silencing Shot | the shot |
| 53224 Improved Steady Shot | rank 3, procChance 15 % → 53220 (spell_proc −53221, l.521) |
| 53246 Marked for Death | OVERRIDE_CLASS_SCRIPTS misc 7598; S8a1 reads the amount |
| 53209 Chimera Shot | the shot (HUN l.450–531) |
| 52788 Improved Tracking | **rank 5**: ADD_FLAT_MODIFIER (107), SPELLMOD_EFFECT2 (misc 12), +5, on the tracking spells' second effect, which is MOD_DAMAGE_DONE_VERSUS (168) with base 0 (Track Undead 19884): **+5 % damage against the tracked creature type** [Fable, 6 Dec 2026, correction 3] |
| 34496 Survival Instincts | S8a1 reads it |

**No innate Auto Shot haste** [Fable, 6 Dec 2026, correction 5]. A search of every passive spell with a ranged-haste aura (140, 141,
138, 319) that a skill line teaches found, for hunters, only Serpent's Swiftness 34466–34470 (Beast Mastery talent, not in the
premade). The premade's known and talent passives contain none. 34082 "Advantaged State (DND)" (+15 % ranged haste, skill 183)
is referenced nowhere in the AzerothCore source or the world database. So ranged speed on the sheet is the weapon's speed over
haste rating, Quick Shots 6150 and Rapid Fire only. S8b capture 2 checks the bot's ranged speed against the sheet.

**Spells on the runner** (records from the client's Spell.dbc; cast time per SpellInfo::CalcCastTime, below):

| Spell | Record | Cast |
| --- | --- | --- |
| Auto Shot 75 | WEAPON_DAMAGE; attr2 0x20 AUTO_REPEAT only (no 0x20000); 35 yd | ranged attack timer |
| Steady Shot 49052 | SCHOOL_DAMAGE 252, ammo + weapon + 0.1 RAP (SE l.593–635); attr2 0x20000 | 1500 + 500 = 2000 ms |
| Arcane Shot 49045 | SCHOOL_DAMAGE 492, category 6000; attr2 0x20000 | instant |
| Multi-Shot 49048 | NORMALIZED_WEAPON_DMG 408, category 10000; attr2 0x20000 | cast index 1 (0) + 500 = **500 ms** |
| Aimed Shot 49050 | NORMALIZED_WEAPON_DMG 408, −50 % healing taken 10 s, category 10000; attr2 0x20000 | instant |
| Chimera Shot 53209 | SCRIPT_EFFECT by sting (HUN l.450–531), WEAPON_PERCENT_DAMAGE 125, recovery 10000 (glyph read in S8a1); attr2 0x20000 | instant |
| Kill Shot 61006 | WEAPON_DAMAGE_NOSCHOOL 325 + WEAPON_PERCENT 200, +0.4 RAP (SE l.3697–3703), 45 yd, category 15000; attr2 0x20000 | instant |
| Silencing Shot 34490 | WEAPON_PERCENT 50, silence 3 s, recovery 20000; attr2 0x20000 | instant |
| Serpent Sting 49001 | PERIODIC_DAMAGE 242 / 3 s, 15 s; attr2 0x20000 | instant |
| Viper Sting 3034 | PERIODIC_MANA_LEECH, 8 s, category 15000 (HUN l.389–447); attr2 0x20000 | instant |
| Scorpid Sting 3043 | −3 % hit, 20 s; attr2 0x20000 | instant |
| Volley 58434 | channelled, PERSISTENT_AREA_AURA → 58433, 6 s (HUN l.1165–1212); attr2 0x420000 | instant start, channel |
| Hunter's Mark 53338 | +500 ranged AP for attackers (aura 127), 300 s, 100 yd | instant |
| Aspect of the Dragonhawk 61847 | +300 RAP, dodge, proc 6150 | instant |
| Aspect of the Viper 34074 | mana regeneration, −50 % damage | instant |
| Rapid Fire 3045 | +40 % ranged haste, 15 s, category 300000 (Rapid Killing reduces it) | instant |
| Readiness 23989 | recovery 180000 | instant |
| Kill Command 34026 | 30 s aura, category 60000 (SAE l.5224–5243) | instant |
| Misdirection 34477 | REDIRECT_THREAT 100 %, 30 s, 100 yd, recovery 30000 | instant |
| Explosive Trap 49067 | SUMMON_OBJECT, category 30000 | instant |
| Frost Trap 13809, Disengage 781, Feign Death 5384, Deterrence 19263 | today model reactions in bots.ts; move to the runner | instant |
| Mend Pet 48990, Call Pet 883, Revive Pet 982 | the pet's upkeep | S8a1 reads them |

## S8a: the engine and the kit

### Ranged attacks

- **Auto Shot** is an auto-repeat spell, not a swing: `Unit::_UpdateAutoRepeatSpell` (U l.3822–3879). Moving does not cancel a
  hunter's Auto Shot (l.3838). Each shot resets the ranged timer **and both melee timers** (l.3872–3877). The engine gains a
  ranged attack timer beside swing.ts's melee timers, serialised the same way.
- **Casts do not pause Auto Shot** [Fable, 6 Dec 2026, correction 1, read]: `_UpdateAutoRepeatSpell` stops a hunter's Auto
  Shot only while `IsNonMeleeSpellCast(false, false, true, true)` (l.3838), and for Auto Shot that ignores a generic or channelled
  spell carrying SPELL_ATTR2_DO_NOT_RESET_COMBAT_TIMERS 0x20000 (U l.4049–4077, the checks at l.4061 and l.4069). Every shot and
  sting in the kit carries 0x20000 in its record (table above). While such a spell is cast, `Unit::Update` suspends only the melee
  timers, and the ranged timer too only while a channel is active (U l.594–611): a Steady Shot cast lets Auto Shot fire on time,
  Volley's channel holds the ranged timer. The spell's own cast does not reset attack timers either
  (`resetAttackTimers`, S l.4095). So the guides' "Steady Shot no longer delays Auto Shot" is also AzerothCore 3.3.5a's
  behaviour; the deviation of the draft is withdrawn.
- **Cast time** [Fable, 6 Dec 2026, correction 2, read]: `SpellInfo::CalcCastTime` (SI l.2778–2792) takes the SpellCastTimes
  row's base only (no per-level or minimum term in AzerothCore), adds 500 ms for SPELL_ATTR0_USES_RANGED_SLOT unless the spell is
  auto-repeat, applies the caster's cast-time mods, and returns 0 for anything ≤ 0. The "cast −1000000" of the draft is
  SpellCastTimes row 18: base −1000000, per level 0, minimum −1000000. With the formula, −1000000 + 500 → 0: those shots are
  instant, with no special case. Row 16 (Steady Shot) is 1500 → 2000 ms; row 1 (Multi-Shot) is 0 → 500 ms.
- **Hit table:** a spell of damage class RANGED rolls as RANGED_ATTACK in `MeleeSpellHitResult` (U l.3370–3371): it can only
  miss, be resisted or be deflected, never dodged or parried (l.3405–3418). There is no glancing for ranged attacks (l.3130–3134).
  melee.ts's `ranged is not built` (l.40) goes; `meleeMissChance` already has the `ranged` flag and `rangedHitOf` exists.
- **Ammunition:** `Player::_ApplyAmmoBonuses` (P l.7860–7882) sets ammo DPS = (min + max) / 2 of the ammo item; ranged damage adds
  ammo DPS × the weapon's speed (SS l.608–611). The arrow is the one the reference bot carries (PB InitAmmo,
  PlayerbotFactory.cpp l.4008–4062, via RandomItemMgr GetAmmo), never consumed [Fable, 6 Dec 2026, Q4]. No quiver.
- **Sheet:** sheet.ts already has rangedAttackPower (hunter level × 2 + agility − 10), rangedCrit, rangedHit and haste ratings;
  the ranged weapon's damage and speed and the ammo DPS join it.

### The kit

The shots and stings above, their talents, glyphs and spell_proc rows as in the tables. Specific parts:
- **Chimera Shot** (HUN l.450–531): Serpent Sting refreshed and 40 % of its total ticks dealt at once (53353); Viper Sting: 60 %
  of its mana (53358); Scorpid: a disarm 53359 with a 60 s internal cooldown.
- **Piercing Shots** (HUN l.1622–1661): 30 % of the crit's damage spread over 63468's ticks, added to a running bleed
  (CastDelayedSpellWithPeriodicAmount).
- **Kill Command** (HUN l.1523–1544, needs a pet; SAE l.5224–5243): the hunter gains 34027 with 3 stacks and no charges
  (SIC l.685–688), +20 % a stack to the pet's special attacks' damage and periodic damage (ADD_PCT_MODIFIER, SPELLMOD_DAMAGE misc 0 and
  SPELLMOD_DOT misc 22, not crit [corrected in S8a2, Fable 7 Dec 2026]); the pet gains 58914,
  3 stacks; each pet special consumes one stack. The script name for 34026 was moved by SP 2026_02_28_01; the final state is
  `spell_hun_kill_command`.
- **Misdirection** (HUN l.885–937): 34477 on a friendly target; the hunter's next three attacks within 30 s redirect 100 % of
  their threat (SE l.6232–6243 EffectRedirectThreat; TM l.425–465 AddThreat redirect; TM l.843–870 register and unregister). Its
  spell_proc row: deleted in SP 2026_02_18_01 l.13 and re-inserted at l.20 (base l.429); the final row is the re-inserted one.
  Threat redirection is new in the threat table.
- **Readiness** (HUN l.669–719): ends the cooldown of every hunter-family spell except Readiness itself, Bestial Wrath and Gift of
  the Naaru; pet spells are not touched.
- **Aspects:** one at a time; Dragonhawk is the self buff; Viper and Dragonhawk swap on mana (S8c1).
- **Hunter's Mark:** a debuff of Ocnan's, +500 ranged attack power for ranged attackers (aura 127,
  RANGED_ATTACK_POWER_ATTACKER_BONUS). Only Ocnan's ranged attacks read it [Fable, 6 Dec 2026, Q12; correction 8]. providers.ts
  DEFERRED 53338 goes.
- **Trueshot Aura** stays the owned area aura from S5 (characters.json providers["hunter:hunter"] = 19506, radius 100/45); no
  FIXED_SHARE entry is needed.
- **Silencing Shot** moves from bots.ts's INTERRUPT table (34490, 35 yd, 20 s) to the runner path (canCast/requestCast), as the
  mage's Counterspell did. Deathwhisper's immunity row (creature_immunities −286, MECHANIC_SILENCE) still applies.
- **Explosive Trap, Frost Trap, Disengage, Feign Death, Deterrence:** the runner casts them; the traps are game objects at the
  hunter's feet (AzerothCore 3.3.5a has no Trap Launcher). Disengage needs combat (HUN l.983–1000). The trap and kite reactions
  in bots.ts (DISENGAGE 781, FROST_TRAP 13809/13810, layTrap, fleePoint) become rules on the runner with the same triggers; model
  units keep theirs [Fable, 6 Dec 2026, Q11].
- **Track Undead 19884** is a self state of the build (ours), so Improved Tracking's +5 % applies against undead bosses
  [Fable, 6 Dec 2026, Q13]; each trained boss's creature type is read from creature_template in S8a1.

### The pet unit (minimum)

A wolf (creature family 1) [Fable, 6 Dec 2026, Q1], a guardian of the hunter, a full unit in the world with its own sheet, aura list
and swing timer:
- **Stats** (Guardian::InitStatsForLevel, PET l.1069 on): pet type HUNTER_PET; run speed ×1.15; level 80 base from
  `pet_levelstats` creature_entry 1: health 5161, armour 9784, strength 192, agility 158, stamina 356, intellect 70, spirit 115
  (SP base l.126; no update touches the table); armour += level × 50 for a hunter pet; attack time 2000 ms; base damage
  level − level/4 to level + level/4 (PET l.1206–1211); no template resistances.
- **Derived stats** (SS l.1189–1400): armour += agility × 2 (l.1230–1238); health from stamina × 10 (l.1240–1287); attack power
  = 2 × strength − 20 (l.1319–1350); damage = base + AP/14 × speed, ×1.25 while happy (l.1352–1400); always happy
  [Fable, 6 Dec 2026, Q2].
- **Scaling from the hunter** (LearnPetPassives PET l.2367–2386; constants PD l.142–145; HUN l.173–303 `generic_scaling`):
  34902–34904 give 40 % of the hunter's resistances, 35 % of his armour, 45 % of his stamina, 22 % of his RAP as AP and 12.87 % of
  his RAP as spell power, refreshed every 2 s; 61017 gives the hunter's hit and expertise.
- **Avoidance 65220** [Fable, 6 Dec 2026, correction 4, found]: "Avoidance (Passive)", APPLY_AURA
  SPELL_AURA_MOD_CREATURE_AOE_DAMAGE_AVOIDANCE (310), −90 %, all schools (misc 127). It is taught by skill line 270 "Pet - Hunter"
  (SkillLineAbility; the wolf's CreatureFamily row has skill lines 208 and 270) at spell level 60, so it is not one of
  `LearnPetPassives`' level-0 passives (DBCS l.448–471 skips spells with a level) but a level-up spell
  (SM `LoadPetLevelupSpellMap` l.2678–2722; `Pet::InitLevelupSpellsForLevel` PET l.1948–1964). It reduces the damage of area
  auras, area-targeted spells and chain spells from an NPC caster (S l.8720–8726) and of their periodic ticks (SAE l.6398–6405)
  through `Unit::CalculateAOEDamageReduction` (U l.16029–16035). (PD l.137 names 32233 SPELL_PET_AVOIDANCE; that rank is taught
  by the warlock and mage pet skill lines and added to elementals and demons in PET l.1228–1302, not to hunter pets; PD l.200's
  name SPELL_DK_AVOIDANCE for 65220 is the ghoul's use of the same spell, PET l.1407.) Without it the wolf dies to Coldflame and
  Bone Storm.
- **Furious Howl** [Fable, 6 Dec 2026, correction 6, read]: the wolf's level-up spell at pet level 80 is rank 6, 64495
  (skill line 208): +320 attack power (99) and +320 ranged attack power (124), target TARGET_UNIT_CASTER_AREA_PARTY (20), radius
  index 12 = 100 yd, 20 s, recovery 40 s; autocast (below). **It reaches the party**, so S5's no-double-count rules apply: it is
  a cast provision owned by Ocnan's runner (his pet's cast), not a FIXED_SHARE, and no model figure already contains it. No
  spell_group row names it (SP base spell_group.sql and the updates), so it stacks with Battle Shout and Blessing of Might as on
  the server. Which members "party" means for a pet's cast (Ocnan's subgroup) is read in S8a2 from the area-target search [I].
- **Spell mods:** a pet's spells take the owner's spell mods (`Unit::GetSpellModOwner`, U l.12636), so Kill Command's 34027
  reaches the pet's specials.
- **PetAI** (PAI l.148 UpdateAI, l.472 OwnerAttacked, l.493–560 SelectNextTarget, l.627 DoAttack): the pet attacks what the owner
  attacks, chases it, and casts its autocast spells when they are ready. PB sets every non-passive pet spell to autocast
  (PB PlayerbotFactory::InitPet, l.1496–1627). PetAI moves the pet; playbooks do not place it [Fable, 6 Dec 2026, Q3].
- **Wild Hunt** 62758/62762 needs SpellInfoCorrections l.624–625 (its effects become APPLY_AURA DUMMY, so the scaling scripts'
  GetDummyAuraEffect(SPELLFAMILY_PET, 3748, …) find them): the stamina share AddPct(45, 20) = 54 %, the AP share AddPct(22, 15) = 25 %
  (HUN l.189–215) [corrected in S8a2, Fable 7 Dec 2026].
- **Talents:** the premade link `PremadeHunterPetLink` ferocity 0.16 = `2100003130003010101` (PBC l.1946; a level-80 pet has 16 points without Beast Mastery; the 0.20 link was corrected in S8a2, Fable 7 Dec 2026, Q1) only
  [Fable, 6 Dec 2026, Q2]. S8a2 lists what it gives (Call of the Wild only if the link holds it).
- **In the raid** [Fable, 6 Dec 2026, Q3]: the pet is a raid unit for boss targeting, AoE and cleave. For heals the healers
  follow PB's `PartyMemberToHeal` as written, pets included or not as that code decides; no priority of ours. The pet has its own
  threat on the boss.

### The hunter's charm row (for the charmed-runners stage) [Fable, 6 Dec 2026, correction 7]

- **His charm table** (P l.15893–16004 applied to the premade's known spells, computed from the records on 6 Dec 2026):

  | Slot | Spell | Why |
  | --- | --- | --- |
  | instant 1 | Arcane Shot 49045 | SCHOOL_DAMAGE 492, instant |
  | instant 2 | Mongoose Bite 53339 | SCHOOL_DAMAGE 280, instant |
  | high-damage 1 | Steady Shot 49052 | SCHOOL_DAMAGE 252 over 2.0 s |
  | DoT | Serpent Sting 49001 | PERIODIC_DAMAGE |
  | fast run | Aspect of the Pack 13159; alternative Aspect of the Cheetah 5118 (map order) | MOD_INCREASE_SPEED |
  | root or fear | Scare Beast 14327 | MOD_FEAR (beasts only, so refused at a player) |
  | stun, immunity, charge | none | |

  The shots with weapon-damage effects (Kill Shot, Chimera, Aimed, Multi-Shot, Silencing Shot) and Auto Shot have no
  SCHOOL_DAMAGE effect and are not in the table. The hunter is in the "Mages" mask (PU l.2013–2016): he chases to 15 yd, so his
  white melee swing does not reach; his fast-run slot is never used (melee branch only); Mongoose Bite needs melee range and the
  dodge state, so it is refused. **A charmed Ocnan casts Arcane Shot, Steady Shot and Serpent Sting at a raid member, and
  nothing else.** Mongoose Bite and Scare Beast are built only as far as being refused correctly. The export test pins this table
  and its alternatives.
- **A ranged attack at a player:** the shots go through the ranged hit table against the player victim's sheet (miss and
  deflect, no dodge or parry, no glancing) and its armour; Steady Shot's ammo and weapon part as against a creature. Auto Shot is
  stopped at the charm (`CastStop` interrupts every current spell, the auto-repeat one included, U l.1371–1376 with
  CURRENT_AUTOREPEAT_SPELL 3, Unit.h l.566–570) and the charm AI never starts it (`Attack` is the melee swing).
- **His pet while he is charmed** [I, decided by capture 8]: PetAI keeps its current victim (the boss). When that victim is
  gone it picks, in order, its own attacker, a taunting caster, the owner's attacker, then the owner's victim (PAI l.493–560),
  each only if `CanCreatureAttack` allows it. The owner's attacker or victim can be a raid member; whether the pet may attack
  one depends on its reaction through its affecting player (U l.6901–6935, l.7541–7550), whose charmer is a creature. Ours until
  the capture: the pet stays on the boss and never turns on the raid.

### Build steps (S8a1, S8a2)

S8a1: ranged weapon and ammo on the sheet; the ranged attack timer; Auto Shot with the attribute rules above; the ranged hit table;
the cast-time formula; Steady, Arcane, Aimed, Multi-Shot, Kill Shot, Serpent Sting, Hunter's Mark, aspects, Rapid Fire,
Readiness; the passive talents from their records; Piercing Shots; Wild Quiver; Improved Steady Shot; Chimera Shot; Track Undead
and Improved Tracking. S8a2: the pet unit, Avoidance, Furious Howl and PetAI; Kill Command; Go for the Throat; Misdirection and
threat redirection; Silencing Shot to the runner; Volley; the traps, Disengage, Feign Death and Deterrence on the runner; the
hunter's charm row. Each with its tests against the cited rules and a hand computation, as S6a and S7a.

## S8b: parity on the reference server

Captures with `tools/agent.ts` and the parity tools (`tools/parity-*.ts`), the reference server's playerbot hunter with the same
premade and `AiPlayerbot.HunterWolfPet = 1` [Fable, 6 Dec 2026, Q1]:
1. **Dummy rotation:** Auto Shot timing with and without Steady Shot casts between (shots must keep their timer through the
   cast), Volley's channel holding the timer, each shot's damage per hit, Steady Shot's 2.0 s and Multi-Shot's 0.5 s cast.
2. **Ranged speed:** the bot's Auto Shot interval against the sheet's, with and without Quick Shots and Rapid Fire (no innate
   haste).
3. **The pet:** its health, armour, attack power, attack speed and damage per hit at level 80, with the hunter's gear on; its
   auras (34902–34904, 61017, 65220); Furious Howl's reach (who gets the buff).
4. **Misdirection:** threat on the boss of the tank and the hunter for the three redirected attacks.
5. **Kill Command:** stacks on the hunter and the pet, the +20 % on the pet's specials.
6. **Chimera Shot:** the Serpent part (40 % of the ticks) and the Viper part (60 %).
7. **Piercing Shots:** the bleed's total after crits, rolled over; Wild Quiver's rate near 12 % of auto shots.
8. **The charmed hunter:** under Deathwhisper's Dominate Mind, the spells he casts and what his pet does.

Exact comparisons for the deterministic parts (cast times, timers, stacks, the bleed total); coarse statistics at 4.5 σ for damage
and crit and proc rates; mutants (`tools/parity-mutants.ts`): the ranged slot +500 ms off, a Steady Shot cast pausing Auto Shot,
glancing allowed on ranged, the pet's AP formula, Avoidance off, Misdirection redirecting 50 %, Wild Quiver at 10 %.

## S8c1: Ocnan on the runner

- **Rotation** from the guides below, as `server/rotations/mm-hunter.json`, through the rotation engine (ROTATION_SPELLS, KITS).
  The opener is rotation data with conditions, as the guides give it [Fable, 6 Dec 2026, Q6]. Arcane Shot stays below Aimed Shot
  [Fable, 6 Dec 2026, Q7].
- **Misdirection:** a rotation entry at the main tank, on cooldown, not a playbook rule; it is PB's default and the guides', and
  entries can already target the main tank [Fable, 6 Dec 2026, Q8].
- **Silencing Shot:** the interrupt rule, plus an `off` damage entry in the rotation that the owner can switch on
  [Fable, 6 Dec 2026, Q9].
- **Explosive Trap:** an `off` rotation entry, used only by a playbook rule (where a playbook keeps the hunter near adds), at his
  feet [Fable, 6 Dec 2026, Q5].
- **Trap and kite rules** where a playbook already asks a hunter to kite (bots.ts's current reactions), same triggers
  [Fable, 6 Dec 2026, Q11].
- **No double count:** the model hunter's 5000 damage per second goes; Trueshot Aura is not counted twice; Hunter's Mark leaves
  DEFERRED; Furious Howl is the pet's cast, in no fixed share.
- **Mana test** [Fable, 6 Dec 2026, Q10; correction 9]: the aspect swap at PB's thresholds, Viper below 7 % mana and Dragonhawk
  back at 60 % (PB HunterTriggers.cpp l.31–48, l.84–95), checked in the three 10N sims (seeds 1, 7, 42) and in Deathwhisper 10H,
  as for the other classes: can he keep his rotation until the boss dies? No constant is retuned.
- **Declared golden step** [Fable, 6 Dec 2026, Q15]: Ocnan is in every Marrowgar golden run, so the 36 runs change. One declared
  step at S8c1; the diff is reported (kill times, deaths, damage per member) before `--write`, and the 30 s speed criterion
  (`tests/engine-speed.perf.ts`) still passes with the pet unit in the world.
- **Sims** (`tools/sim.ts --dps … --seeds 1,7,42`): all trained fights before and after, in a table in NIGHT-REPORT.
- **Lab:** Ocnan with his wolf on the dummy, checked in the browser.

## S8c2: the human hunter

- HUMAN_SPECS gains `hunter:hunter`; the bar from defaultbindings keys as S1–S7.
- **Frames:** the pet frame (portrait, health, focus) and the pet action bar (attack, follow, stay, the autocast toggles); the
  auto-repeat state on the Auto Shot button.
- **Wow.exe traces** for: auto-repeat toggling (a second press of Auto Shot stops it; a shot cast while Auto Shot is on keeps it),
  the pet's target on the owner's attack, the pet bar's autocast right-click. Each with addresses cited.
- **Errors** from GlobalStrings and the client's game message table (out of range, no ammunition, target too close), by key,
  never our own text. The hunter's minimum range is read from Auto Shot's SpellRange row in S8a1 [I].
- **Checks** in the browser, deDE then enGB, and `node tools/check-text.ts`.

## The rotation's guide

Sources, read on 6 Dec 2026 in the Browser pane:
- Wowhead, "Marksmanship Hunter DPS Rotation, Cooldowns, and Abilities - Wrath of the Lich King Classic", by Veramos, updated
  22 Oct 2023 (patch 3.4.3). https://www.wowhead.com/wotlk/guide/classes/hunter/marksmanship/dps-rotation-cooldowns-abilities-pve
- Icy Veins, "WotLK Classic Marksmanship Hunter Rotation, Cooldowns, and Abilities", by Impakt, updated 8 Oct 2023.
  https://www.icy-veins.com/wotlk-classic/marksmanship-hunter-dps-pve-rotation-cooldowns-abilities

Paraphrase (ours): before the pull, the buffs, Aspect of the Dragonhawk and Hunter's Mark. Open with the cooldowns (Rapid Fire,
trinkets), Serpent Sting, Chimera Shot, Aimed Shot, then Readiness and Chimera and Aimed again. Then a priority: Kill Shot below
20 %; Kill Command on cooldown (off the global cooldown); keep Serpent Sting up (Chimera refreshes it); Chimera Shot; Aimed Shot;
Arcane Shot (Wowhead drops it with high armour penetration); Silencing Shot (off the global cooldown); Steady Shot as filler.
AoE: Explosive Trap, Volley for four or more, Multi-Shot. Misdirection on the tank at the pull and on cooldown. Viper Sting and
Aspect of the Viper for mana.

Deviations (ours):
- No Trap Launcher on 3.3.5a: Explosive Trap goes at the hunter's feet, so it only hits what stands near him (an `off` entry, Q5).
- No potions and no pre-pull; Call of the Wild only if the pet's premade link holds it.
- The pet guide pages (Icy Veins, Wowhead pets) returned 404 on 6 Dec 2026; the wolf is Fable's choice (Q1), not a guide's.
- Withdrawn [Fable, 6 Dec 2026, correction 1]: the draft's "a cast pauses Auto Shot on 3.3.5a". AzerothCore lets Auto Shot run
  through every shot that carries 0x20000 (above), as the guides say.

PB's list for comparison (PB MarksmanshipHunterStrategy.cpp, GenericHunterStrategy.cpp l.56–106): defaults kill command 5.8,
kill shot 5.7, serpent sting 5.6, chimera 5.5, aimed 5.4, arcane 5.3, steady 5.2, auto shot 5.1; triggers silencing shot 40,
kill command 18.5, kill shot at critical health 18, viper sting at low mana 17.5, serpent sting when no sting 17; hunter's mark
29.5, rapid fire 29, aspect of the viper 28, misdirection on the main tank 27, deterrence and feign death 35, mend pet 21/22.

## Build order

1. S8a1 (engine: ranged; the shots and passives), tests.
2. S8a2 (pet, Avoidance, Furious Howl, Kill Command, Misdirection, the rest, the charm row), tests.
3. S8b captures and comparisons; mutants.
4. S8c1 rotation, playbook rules, mana test, declared golden step, sims, lab.
5. S8c2 the human: HUD, pet frames, traces, browser checks.

## Fable's answers

1. **Pet family** [Fable, 6 Dec 2026, Q1]: a wolf, with `HunterWolfPet = 1` for the captures.
2. **Pet talents and happiness** [Fable, 6 Dec 2026, Q2]: the premade link's talents only; the pet is always happy, recorded as a
   deviation.
3. **The pet in the raid** [Fable, 6 Dec 2026, Q3]: the pet is a raid unit for targeting, AoE and cleave. For heals, follow PB's
   `PartyMemberToHeal` as written, pets included or not; do not invent a priority. No playbook placement: PetAI moves the pet.
4. **Ammunition** [Fable, 6 Dec 2026, Q4]: yes, the reference bot's arrow, never consumed.
5. **Explosive Trap without a Trap Launcher** [Fable, 6 Dec 2026, Q5]: yes, as an `off` rotation entry used only by a rule.
6. **The opener with Readiness** [Fable, 6 Dec 2026, Q6]: follow the guides, as rotation data with conditions.
7. **Arcane Shot** [Fable, 6 Dec 2026, Q7]: keep Arcane Shot below Aimed Shot.
8. **Misdirection** [Fable, 6 Dec 2026, Q8]: a rotation entry at the main tank, on cooldown, not a playbook rule. It is PB's
   default and the guide's, and entries can already target the main tank.
9. **Silencing Shot** [Fable, 6 Dec 2026, Q9]: the interrupt rule only, plus an `off` damage entry the owner can switch on.
10. **Aspect thresholds** [Fable, 6 Dec 2026, Q10]: PB's 7 % and 60 %, checked by the mana test.
11. **The model hunter's reactions** [Fable, 6 Dec 2026, Q11]: yes, rules on the runner with the same triggers; models keep
    theirs.
12. **Hunter's Mark** [Fable, 6 Dec 2026, Q12]: yes; only Ocnan's ranged attacks read Hunter's Mark.
13. **Improved Tracking** [Fable, 6 Dec 2026, Q13]: yes, Track Undead as a build self state, marked ours. The talent is rank 5
    (read: +5 % against the tracked type), so the stake is larger than "+1 %".
14. **No quiver** [Fable, 6 Dec 2026, Q14]: no quiver.
15. **The declared golden step** [Fable, 6 Dec 2026, Q15]: one declared golden step at S8c1, including the 30 s speed criterion
    with the pet unit.

Fable's corrections [Fable, 6 Dec 2026], applied above:
1. The Auto Shot pause was asserted, not read. Read: every shot carries 0x20000, so casts do not pause Auto Shot; the deviation is
   withdrawn.
2. "cast −1000000" is SpellCastTimes row 18 with a negative base; CalcCastTime's formula makes it instant, no special case.
3. Talent numbers from the records: Wild Quiver rank 3 is 12 %; Improved Tracking 52788 is rank 5, +5 %.
4. Pet Avoidance: 65220, −90 % AoE damage from NPC casters, a level-60 level-up spell of skill line 270.
5. No innate Auto Shot haste exists in the premade's passives; capture 2 checks ranged speed.
6. Furious Howl 64495 reaches the party; S5's no-double-count rules apply.
7. The hunter's charm row is added.
8. "Ocnan and his pet's shots" is removed; the pet has no shots.
9. The mana test runs the three 10N sims (seeds 1, 7, 42) plus Deathwhisper 10H.
