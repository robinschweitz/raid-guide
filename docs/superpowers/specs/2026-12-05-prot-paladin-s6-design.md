# Real characters, stage S6: the Protection Paladin (design)

Owner: every class is to be really playable on the spell runner. Three classes are done: the Fire Mage (S1), the Blood DK (S2) and
the Restoration Druid (S3). S5 added the raid buffs. S6 is the Protection Paladin Durgur, the default raid's off tank. S2 is the
pattern, because it is also a tank. Design questions are settled with Fable, not the owner. The owner is not interrupted.

**Fable approved this spec on 5 Dec 2026, with corrections.** They are folded in below, and her decisions are marked
[Fable, 5 Dec 2026]. The ten questions and her answers are at the end.

Abbreviations, all under `.pb-build/src/server` unless named otherwise:
- PAL = scripts/Spells/spell_paladin.cpp;
- S = game/Spells/Spell.cpp, SE = SpellEffects.cpp, SA = Auras/SpellAuras.cpp, SAE = Auras/SpellAuraEffects.cpp;
- U = game/Entities/Unit/Unit.cpp, P = Entities/Player/Player.cpp, TM = game/Combat/ThreatManager.cpp;
- PB = .pb-build/modules/mod-playerbots/src.

## What S6 delivers

The Protection Paladin uses his real spells on S1's runner, as S1–S3 did. This serves both the bot Durgur and the human in the
training page. The new parts are:
- shield block in the fight, with Holy Shield's charges;
- seals and judgements;
- the paladin's mana as a tank;
- Righteous Fury's threat;
- the paladin's absorbs, split damage and taunts.

All of it follows AzerothCore and is checked against the reference server. Durgur's model goes. The buffs and debuffs he gives as
a model become his real spells' (S5 decision C, "later classes take theirs over").

**Not in S6:**
- **Reckoning:** the premade does not take it. Its spell_proc row is −20177.
- **Divine Shield, Avenging Wrath, Hammer of Justice and the Hands** (Salvation, Protection, Freedom, Sacrifice), plus Cleanse,
  Turn Evil, Divine Intervention and Redemption [Fable, 5 Dec 2026, answer 7]. The guide's Hands before the rotation and its
  Indestructible Potion before the pull are named in the rotation's notes, not built.
- **Seal of Command and its cleave.** The talent 20375 is in the premade, but Durgur wears Seal of Vengeance, so the two branches
  that need it held are never reached: spell_pal_seal_of_command_aura (PAL l.178–229) and the JotJ branch (PAL l.996–1010). The kit
  check holds 20375 as "not reached", with this reason. **A deviation from the guide**, whose AoE part switches to Seal of
  Command; it is recorded in the rotation's notes.
- **A paladin interrupt.** Deathwhisper's interrupt-frostbolt rule names the off-tank slot. Hammer of Justice is not in the kit,
  and Avenger's Shield's silence (Shield of the Templar 63529) meets her MECHANIC_SILENCE immunity (bots.ts's note on her
  creature_immunities −286). This stays as today, where a paladin has no INTERRUPT entry. S6a confirms the immunity row.
- **The other paladin specs** (Holy, Retribution), and the Horde's Seal of Corruption. Durgur is a Dwarf (training/Looks.ts,
  race 3), so he is Alliance and uses Seal of Vengeance. The shared script (PAL l.1908–2001) is built with only the Vengeance
  branch reachable.
- **Seal of Wisdom at low mana** (mod-playerbots' "low mana" trigger) [Fable, 5 Dec 2026, answer 8].

## The premade and the kit

**The premade:** mod-playerbots `PremadeSpecName.2.1 = prot pve` (conf/playerbots.conf.dist l.1886–1889):
- link `-05005135203102311333312321-502302012003`;
- glyphs: Righteous Defense 54929, Lay on Hands 57955, Seal of Vengeance 56416, Sense Undead 57947, the Wise 57954 and Divine
  Plea 63223.

The talent ranks come from Talent.dbc through tools/character-data.ts (characters.json `specs["paladin:tank"]`, read 5 Dec 2026).
S6a re-checks only their order in the DBC, as Fable did for the druid [Fable, 5 Dec 2026, answer 10]:
- **Protection:** Divine Strength 5, Anticipation 5, Divine Sacrifice, Improved Righteous Fury 3, Toughness 5, Divine Guardian 2,
  Improved Devotion Aura 3, Blessing of Sanctuary, Sacred Duty 2, One-Handed Weapon Specialization 3, Spiritual Attunement 1
  (31785, 5 %), Holy Shield, Ardent Defender 3, Redoubt 3, Combat Expertise 3, Touched by the Light 3, Avenger's Shield, Guarded by
  the Light 2, Shield of the Templar 3, Judgements of the Just 2, Hammer of the Righteous;
- **Retribution:** Deflection 5, Improved Judgements 2, Heart of the Crusader 3, Vindication 2, Seal of Command, Pursuit of
  Justice 2, Crusade 3.

His gear is training/Gear.ts `paladin:tank`:
- Lightsworn Plate (item set 901, the T10 2P 70758 and 4P 70761);
- Cudgel of Furious Justice (a mace, so the Dwarf's Mace Specialization 59224 counts) and Neverending Winter (a shield);
- the trinkets Corroded Skeleton Key and Sindragosa's Flawless Fang;
- Libram of Valiance 47661, whose proc is 67365.

**The kit, at level-80 ranks** (KITS `"paladin:tank"`; the ids come from the premade's `known` list and the talents):
- **Damage and threat:**
  - Holy Shield 48952;
  - Avenger's Shield 48827;
  - Hammer of the Righteous 53595;
  - Shield of Righteousness 61411;
  - Consecration 48819;
  - Judgement of Wisdom 53408, Judgement of Light 20271, Judgement of Justice 53407 (all three share spell_pal_judgement, PAL
    l.954–1022, l.2304–2306);
  - Exorcism 48801, Holy Wrath 48817 and Hammer of Wrath 48806.
- **Taunts:** Hand of Reckoning 62124 (bots.ts `TAUNT.paladin` already names it) and Righteous Defense 31789, which triggers 31790.
- **Defensives:**
  - Divine Protection 498 (defensiveTable.ts `paladin`);
  - Lay on Hands 48788;
  - Divine Sacrifice 64205 (with Divine Guardian's 70940);
  - Divine Plea 54428;
  - Sacred Shield 53601. It is a trainer spell in `known` [Fable, 5 Dec 2026]. Its scripts are spell_pal_sacred_shield (58597's
    absorb, PAL l.282–318) and spell_pal_sacred_shield_dummy (PAL l.1867–1906), whose steady_clock cooldown becomes world time.
- **Self buffs** [Fable, 5 Dec 2026, answer 2], all held in `SPECS["paladin:tank"].self`:
  - Righteous Fury 25780;
  - Seal of Vengeance 31801;
  - Sense Undead 5502.
  - Devotion Aura 48942 stays the owned area aura of S5a3, and it does not go into KITS.

**Talents and procs, each built or named under "Not in S6".** checkKit refuses to start on a gap.
- **Holy Shield** 20925/48952:
  - +30 % block chance (MOD_BLOCK_PERCENT);
  - a PROC_TRIGGER_DAMAGE (aura 43) on each block, at the attacker;
  - spell_proc −20925 with HitMask 64, block (update 2026_02_18_01 l.581);
  - its charges come from the DBC;
  - spell_bonus_data 48952: 0.09 of spell power, 0.056 of attack power.
- **Redoubt** 20135:
  - MOD_SHIELD_BLOCKVALUE_PCT +30, a sheet passive;
  - a 10 % proc of 20132 on being struck (procFlags 680);
  - 20132 is +30 % block for 10 s with 5 charges, HitMask 64 (l.643–644).
- **Charges** [Fable, 5 Dec 2026]: Aura::PrepareProcToTrigger (SA l.2248) takes one charge per aura, before the effect. On one
  block, Holy Shield and Redoubt's 20132 each lose one. A full block also sets PROC_HIT_BLOCK (U l.137–148).
- **Ardent Defender** 31852, spell_pal_ardent_defender (PAL l.320–397). It is the same pattern as Will of the Necropolis
  (absorb.ts). From Fable's reading of PAL l.363–388:
  - an absorb with an unlimited amount;
  - the death check comes first: a hit that would kill him while he lacks 66233 is absorbed whole, and 66235 heals 30 % × the
    defense share, where the share is his defense skill against `level × 5 + 140`, at most 1, and the percent is truncated to an
    integer;
  - only otherwise, 20 % comes off the part of a hit below 35 % health.
- **Sacred Shield** 53601. Divine Guardian 53530's effects 1 and 2 (+100 % duration, +20 %) act on it, so without it in the kit
  checkKit has a gap [Fable, 5 Dec 2026].
- **Divine Sacrifice** 64205, spell_pal_divine_sacrifice (PAL l.604–647):
  - SPLIT_DAMAGE_PCT 30 % from his party: a party area aura over his raid subgroup (Unit.group, since S3a);
  - it ends at 40 % × the group's member count of his maximum health, or when he falls below 20 %;
  - `GetGroup()->GetMembersCount()` counts the whole raid group: 10 in the default raid.
  - **Divine Guardian** 53530 casts 70940 (raid −20 % damage taken, 6 s) through PROC_TRIGGER_SPELL_WITH_VALUE on the cast.
- **Spiritual Attunement** 31785, PAL l.1401–1449. Its CheckProc (l.1410–1425) asks for a heal by another unit, from a positive
  spell, with an effective heal [Fable, 5 Dec 2026]. 31786 gives 5 % of the effective heal as mana. paladin.ts's throw for a runner
  paladin (l.35) goes in S6a.
- **Guarded by the Light** 53585, rank 2:
  - −6 % spell damage taken;
  - a spell mod on Divine Plea;
  - the 63521 proc, at procChance 100, from his melee hits and strikes, whose script refreshes Divine Plea (PAL l.793–815). Divine
    Plea therefore runs permanently [Fable, 5 Dec 2026, answer 8].
- **Shield of the Templar** 53711:
  - −3 % damage taken;
  - Avenger's Shield silences through 63529 (spell_proc −53709, l.514);
  - the bosses are immune; the adds are not, which is checked per creature (spells/immunity.ts).
- **Judgements of the Just** 53696:
  - judgements cast 68055 (PAL l.991–994; spell_proc −53695);
  - the spell mods on judgement cooldown and on Seal of Vengeance's effects;
  - the seal procs from judgements only with JotJ (PAL l.1942–1943).
- **Heart of the Crusader** 20337 casts 54499 by rank (PAL l.1797–1820).
- **Vindication** 26016: 26017 comes as `m_preCastSpell` (S l.9186–9200), not as a normal proc. Its attack-power effect stays
  unread on creatures (raidBuffs.ts UNREAD_ON_CREATURES).
- **Touched by the Light** 53592: spell power from 60 % of strength (MOD_SPELL_DAMAGE_OF_STAT_PERCENT, MiscValueB 0 = strength,
  confirmed by Fable), healing the same, and +30 % critical healing (aura 50).
- **The passives:**
  - Divine Strength, Anticipation, Toughness, Deflection, Combat Expertise, One-Handed Weapon Specialization, Crusade, Sacred Duty
    and Improved Righteous Fury are on the sheet;
  - Improved Judgements −2 s; Pursuit of Justice.
  - S6a checks each against the reference sheet: the race, the defense skill (Ardent Defender needs it) and block.
- **The items:**
  - **Libram of Valiance:** 67365 procs at 70 % on Holy Vengeance's tick (family mask 1 0x800), giving 67371. Its cooldown is
    8 s: update 2026_02_18_01 l.1655 overrides l.1006, and the export already says 8000 [Fable, 5 Dec 2026].
  - **T10:** the 2P 70758 (not yet in the data: tools/character-data.ts exports it); the 4P 70761, by which Divine Plea casts
    Deliverance 70760 (+12 % dodge).
  - **The trinkets:** their passive parts on the sheet, and their uses in the defensive table if their records have them, as
    S2c1 did for Valdris's ICC tank trinket. Otherwise they are named under "Not in S6" [Fable, 5 Dec 2026, answer 9].
- **The glyphs:**
  - Seal of Vengeance: +10 expertise on the seal's effect;
  - the Wise: judgement cost;
  - Divine Plea: −3 % damage taken while it runs;
  - Lay on Hands: −5 min;
  - Righteous Defense: +8 % to hit;
  - Sense Undead: +1 % damage to undead while Sense Undead is on. All three bosses are undead.
- **Blessing of Sanctuary, Improved Devotion Aura and Judgement of Wisdom/Light:** their scripts were built in S5. A runner
  paladin now reaches them as the provider (S6c1).

**Missing from the export today:** 48952 and 54428 [Fable, 5 Dec 2026]. They come in when the kit enters KITS, as every kit spell's
record does (tools/character-data.ts `castIds`).

## S6a: the engine and the kit

What is new beyond S1–S5:

**The premade and the sheet against the reference first** (moved forward from S6b [Fable, 5 Dec 2026]):
- the reference character with Durgur's race, premade and gear (tools/parity-character.ts);
- its fixture `tests/fixtures/sheets/paladin-tank.json`;
- the sheet test's row: stats, block, block value, defense, spell power through Touched by the Light, mana.

**Block and Holy Shield's charges.**
- **The sheet already has block and block value:**
  - sheet.ts `block` comes from UpdateBlockPercentage, with a shield only;
  - `blockValue` is P l.5275–5282;
  - the creature table rolls block with the block value and a block crit (melee.ts; U l.1885–1897, l.3331–3336).
  - Fable confirmed block and the block-value cap.
- **New: held auras that change avoidance in the fight.** These are Holy Shield's and Redoubt's MOD_BLOCK_PERCENT, Deliverance's
  MOD_DODGE_PERCENT and the Libram's strength. avoidance.ts names all of them as errors today ("held avoidance other than
  ratings", an open point since S2c1). They are folded into the sheet as S2c1 folded the ratings. Held strength goes into attack
  power, block value and spell power through the same memoised sheet; this closes "stamina is the only stat held in the fight".
- **Charges:** procs.ts already takes one per held aura before the effect (PrepareProcToTrigger) and removes the aura at 0. S6a
  pins the block case: both auras lose one on the same block, and a full block raises BLOCK.
- **New: PROC_TRIGGER_DAMAGE** (aura 43), AuraEffect::HandleProcTriggerDamageAuraProc (SAE l.6973). procs.ts lists it as not
  built (HANDLE_NOT_BUILT). It deals Holy Shield's damage at the attacker with the done bonuses and spell_bonus_data, and threat
  under Righteous Fury.
- **Shield of Righteousness** (SE l.663–671): it adds the block value, soft-capped at level × 29.5 and hard-capped at
  level × 34.5 (Unit.h l.1190–1199). The 64882 bonus is not held. A melee spell can be blocked (isSpellBlocked U l.3305–3329,
  already built).

**The GCD rhythm: 9-6-9-6, the "969" rotation.**
- **The GCD rule** is TriggerGlobalCooldown (S l.9264):
  - 1.5 s, hasted only for StartRecoveryCategory 133 spells that are neither melee nor ranged nor abilities;
  - so Shield of Righteousness and Hammer of the Righteous (melee) are never hasted;
  - Consecration, Holy Shield and Judgement are read per record.
  - The default raid has no haste for him (no shaman).
- **Why a plain priority does not give the rhythm:**
  - The 6 s spells are Shield of Righteousness and Hammer of the Righteous.
  - The "9 s" spells are Judgement, Holy Shield, Sacred Shield and Consecration, which have 8 s cooldowns in 3.3.5 (Judgement
    with Improved Judgements).
  - A plain priority list puts the two 6 s spells back to back and leaves empty GCDs.
  - The guide's 969 alternates one 6 s spell and one 9 s spell.
- **The new condition** `lastCast` [Fable, 5 Dec 2026, answer 1]. Only the 6 s entries carry it ("the last GCD cast was not a 6"). It
  lapses after an empty GCD; without that, Hammer stays blocked after Shield until a 9 is free. Its state is serialisable and lives
  on the caster. It is built in S6c1, with the rotation.
- The off-GCD asks of S2c2 stay as they are. Divine Protection, Lay on Hands and Divine Plea are read per record.

**Spell power from strength.**
- Unit::SpellBaseDamageBonusDone (U l.8847, l.8865) and the healing form at l.9614.
- sheet.ts already folds MOD_SPELL_DAMAGE_OF_STAT_PERCENT by MiscValueB. S6a checks that its healing twin (aura 175) is read.
- Held strength (the Libram) moves spell power mid-fight, through the fold above.

**Seals and judgements.**
- **The seal:** one per caster (SPELL_SPECIFIC_SEAL); spell_proc 31801 (update l.132).
- **Seal of Vengeance** is spell_pal_seal_of_vengeance_aura (PAL l.1908–2001):
  - CheckProc refuses the seal's own damage and lets a judgement proc only with JotJ;
  - HandleSeal runs before HandleApplyDoT. It reads the stacks of Holy Vengeance 31803 and deals 42463 at the weapon percent
    × stacks / 5;
  - HandleApplyDoT stacks 31803, on white swings and Hammer of the Righteous only (icon 3023).
  - Holy Vengeance stacks to 5. spell_bonus_data 31803: 0.013 of spell power and 0.025 of attack power, per tick.
- **The judgement** is spell_pal_judgement (PAL l.954–1022):
  - It casts the judgement's debuff (20186, 20185, or 20184).
  - It casts the seal's damage spell, named by the seal's EFFECT_2 DUMMY amount, else 54158.
  - It casts 68055 with JotJ.
- **Judgement of Vengeance 31804:** +10 % per Holy Vengeance stack of the caster's (U l.8464–8478, confirmed by Fable).
  spell_bonus_data: 0.22 of spell power and 0.14 of attack power.
- **The hit roll and range** of a judgement are read from the record.
- **The debuffs from his real hits** come in S6c1 (below). In S6a his judgement already casts them in the lab.

**The paladin's mana as a tank.**
- **What he gains:**
  - Spiritual Attunement 31786, 5 % of the effective heal that others land on him with positive spells;
  - Divine Plea 54428, permanently through Guarded by the Light: its periodic mana aura (OBS_MOD_POWER 21 or PERIODIC_ENERGIZE,
    read from the record; SAE l.606, l.1200), and its −50 % healing done;
  - Judgement of Wisdom's 20268 from his own hits;
  - Blessing of Sanctuary's 57319 on his own dodges, parries and blocks (built in S5b Task 26 for a mana runner, never reached
    until now);
  - the costs, each with its base-mana share; Glyph of the Wise.
- **What he does not gain:** Spirit regeneration in combat, because he has no Intensity. The five-second rule is S3a's.
- **Lay on Hands and Divine Plea** [Fable, 5 Dec 2026]: Divine Plea's −50 % does not act on Lay on Hands. The script adds only the
  healing-taken difference (PAL l.1069–1078) to HEAL_MAX_HEALTH, which takes no done modifier. S6b checks whether 66235 (Ardent
  Defender's heal) feels the −50 %.
- **The mana test:** S3c1's `tools/healer-mana.ts` generalised to any mana runner, run in S6c1. With Divine Plea permanent, a
  failure would first be an engine bug [Fable, 5 Dec 2026, answer 8].

**Righteous Fury's threat.**
- **The threat modifier:** 25780 effect 0 is MOD_THREAT +80, misc 2 (holy), confirmed by Fable.
  - ThreatManager::CalculateModifiedThreat (TM l.716–770) multiplies by the victim's per-school modifier (l.839, built from
    GetTotalAuraMultiplierByMiscMask), after spell_threat's pctMod and SPELLMOD_THREAT.
  - **The school threat is built in S6a** [Fable, 5 Dec 2026: missing in threat.ts]. The runner's damage threat (damage.ts
    `threatOf`) and the white swing's (melee.ts `meleeThreat`) already read MOD_THREAT by school mask. S6a pins every path with
    Righteous Fury and builds the school wherever a path lacks it, threat.ts first.
  - White swings are physical: Righteous Fury does not raise them.
- **Improved Righteous Fury:** a spell mod on 25780 effect 1 (damage taken −6 %).
- **spell_threat** has no row for any kit spell; only 498, 20185 and 20470 have rows, all 0. So threat is damage × the
  modifiers, plus HandleThreatSpells' SpellLevel, as for the DK.
- **Hand of Reckoning:** at a target whose victim is not Durgur it also casts 67485 (damage, SE l.3524–3526). threat.ts's taunt
  notes that branch as "a paladin's: not reached"; S6 reaches it.
- **Righteous Defense** has two paths that both cast 31790, and S6a reads which one lands and in what order:
  - the DUMMY at SE l.738–766 takes up to 3 random attackers of the friend (urand per pick), drawn from the caster's own random
    stream [Fable, 5 Dec 2026, answer 6];
  - the script spell_pal_righteous_defense (PAL l.1127–1176) moves effect 1's trigger to its hit phase and refuses a friend with
    no attackers.

**The rest that is new:**
- **Split damage** (SPLIT_DAMAGE_PCT, U l.2625 in CalcAbsorbResist's split part). absorb.ts throws on it today.
- **Lay on Hands:** HEAL_MAX_HEALTH, the script's healing-taken difference (PAL l.1069–1078), and on himself Forbearance 25771
  and the markers 61987 and 61988 (l.1099–1105).
- **Sacred Shield:** the dummy on its target procs 58597 (the absorb) with a cooldown in world time; the absorb's amount adds
  75 % of his healing power (PAL l.282–318).
- **Exorcism:** a 100 % crit at undead and demons (U l.9079–9093, category 19). All three bosses are undead.
- **Holy Wrath:** its creature-type targets and its stun, which bosses are immune to.
- **Hammer of Wrath:** the 20 % health aura state.
- **Hammer of the Righteous:** the main-hand weapon DPS × effect 2 (SE l.641–660), and its chain.
- **Avenger's Shield:** its chain and its daze.
- **Consecration:** the dynamic object, as Death and Decay.

Each spell joins KITS in its own task, as in S3a. The full premade then enables, with and without the ICC buffs, and every guess
is marked [I].

**S6a's build order** [Fable, 5 Dec 2026]:
1. the premade and the sheet against the reference;
2. held avoidance and strength;
3. school threat and Righteous Fury;
4. seals and judgements;
5. charges, Holy Shield and Redoubt;
6. Shield of Righteousness and Hammer of the Righteous;
7. the remaining damage spells;
8. the taunts;
9. mana;
10. absorbs: Ardent Defender, Sacred Shield, the split (Divine Sacrifice and Divine Guardian), Lay on Hands;
11. items and glyphs, then the full premade.

**Golden stays identical through all of S6a.** No paladin casts through the runner in a fight before S6c1.

## S6b: parity with the reference server

This follows S2b and S3b. A paladin character with Durgur's premade and gear runs on the AzerothCore reference server, and his
packets are captured. The owner's rule holds: statistics are coarse checks only. The sheet was checked in S6a.

**The captures,** a few minutes each:
1. **The Heroic Training Dummy:** the 969 by hand from the decoder's script.
2. **An attacking level 83 NPC** (`.npc add temp`, as in S2b), with a bot healer in the party for Spiritual Attunement, and the
   paladin brought low with `.damage` for Ardent Defender.
3. **An undead NPC** for Exorcism and Holy Wrath, if the dummy is not undead (its creature_template type is read).
4. **A friend with an NPC attacking it** for Righteous Defense.

**Exact comparisons:**
- each hit and tick, with its crits:
  - Shield of Righteousness at the block value cap;
  - Hammer of the Righteous;
  - Holy Shield per block;
  - Consecration's ticks;
  - Holy Vengeance's stacks and ticks;
  - the seal's damage by stacks;
  - Judgement of Vengeance by stacks;
  - Avenger's Shield;
  - Exorcism and Holy Wrath;
  - Hand of Reckoning's 67485;
- Holy Shield's and Redoubt's charges dropping;
- Ardent Defender's absorb and its cheat-death heal, and whether 66235 feels Divine Plea's −50 %;
- Sacred Shield's absorbs and their cooldown;
- the mana from Divine Plea's ticks, Spiritual Attunement, Judgement of Wisdom, Sanctuary and the costs, with the S3b
  tolerances;
- threat with Righteous Fury, per spell;
- the taunts' threat copy.

**Coarse statistics only** (4.5 σ bands):
- block rate with and without Holy Shield;
- crit rate;
- Redoubt's 10 %;
- Judgement of Wisdom's 15 procs per minute;
- the Libram's 70 %;
- the dodge and parry rates.

**Deliberate engine errors must fail the tests.** `tools/parity-mutants.ts --suite pal` holds them, for example:
- Righteous Fury on physical damage;
- the block value uncapped;
- a charge kept after a block;
- HandleApplyDoT run before HandleSeal;
- Judgement of Vengeance without its stacks.

## S6c1: Durgur on the runner, and the fights

- **Durgur on the runner:**
  - `server/rotations/prot-paladin.json` and ROTATION_SPELLS `"paladin:tank"`;
  - the `lastCast` condition and its editor words in enGB and deDE;
  - `MELEE_SPECS` holds `paladin:tank`;
  - `enableCasters` takes him, and his model goes.
- **The off tank's playbook behaviour through the existing rules,** with no new bot code:
  - **The taunt swaps:** Saurfang's swap-rune and Deathwhisper's swap-touch, taunt-at-stacks rules. `runnerTaunts` sends Hand of
    Reckoning through the runner, because his kit holds `TAUNT.paladin`.
  - **The add pickup:**
    - Saurfang's taunt-beast, a taunt-near rule;
    - the kill order's loose-unit taunt;
    - Deathwhisper's adds through her kill order.
  - **The taunt-back:**
    - TankPaladinStrategy's "lose aggro" → "hand of reckoning" at ACTION_HIGH + 7 (PB Ai/Class/Paladin/Strategy/
      TankPaladinStrategy.cpp l.115–122);
    - its node's alternative, Righteous Defense at the attacked friend when Hand of Reckoning cannot be cast (l.52–60)
      [Fable, 5 Dec 2026, answer 6];
    - `losesAggro` already covers an off tank: any tank as the victim counts.
  - **Saurfang's defensive-blood-power:** a real cast of Divine Protection through defensiveTable.ts, as S2c1 did for Valdris.
  - **Divine Sacrifice and Divine Guardian:** a playbook rule shaped like Heroism's, set by the owner. With no rule there is no
    cast [Fable, 5 Dec 2026, answer 5]. The human casts it from the bar.
- **The buffs and debuffs he gives come from his real spells** (S5 decision C):
  - Devotion Aura: his owned area aura.
  - The judgement debuffs, JotJ, Heart of the Crusader and Vindication: from his hits. They arrive with his first judgement after
    the pull, not at the build, and only on what he judges [Fable, 5 Dec 2026, answer 3].
  - Spiritual Attunement and Sanctuary's mana: his.
  - **The blessings** stay the planner's at the build (blessingPlan.ts), as his named fixed share [Fable, 5 Dec 2026, answer 4].
    All eight blessing providers must be in `FIXED_SHARE["paladin:tank"]`, or raidBuffs.ts l.67 throws: 20217, 25898, 25899,
    48932, 48934, 48936, 48938 and 20911.
- **No double count** [Fable, 5 Dec 2026]:
  - raidBuffs.ts l.75: for a runner paladin the judgement provision goes away entirely; the throw there goes in S6c1.
  - `keepDebuff` (raidBuffs.ts l.431–432) sets a held aura's end to Infinity. With a second, model paladin in the raid,
    Durgur's real debuffs (20186, 54499, 26017, 68055) would last forever. A runner's aura is never extended; a test pins it.
    l.449's error stays.
- **The mana test:** in the three 10N sims (seeds 1, 7, 42), can he still cast his cheapest rotation spell until the boss dies?
  If he cannot, the stage stops before golden and reports the margins per run. No constant is retuned [Fable, 5 Dec 2026,
  answer 8].
- **A declared golden step,** as S2c1 and S3c1:
  - Every changed run's first difference is Durgur's own event, or follows from his play: his first decision, or a judgement
    debuff's arrival time.
  - Every boss that died before still dies in the sims.
  - No constant is retuned.
  - The categories are listed, with the sims' before-and-after table.
  - The 30 s speed criterion (`tests/engine-speed.perf.ts`) still passes.
- **Durgur is in the lab** (`server/playbooks/dummy.json`), beside Valdris.

**Fable's decisions on S6c1's two questions (6 Dec 2026).** The first mana test failed in Deathwhisper 10N: Consecration was cast into
an empty room at 20 yd.
1. **Consecration's melee gate:** a rotation condition, "my target is within melee range" [Fable, 6 Dec 2026].
   - Its editor words come in enGB and deDE, with a row in BROWSER-TEXT.md.
   - It goes on the Consecration entry and on Holy Wrath's off entry.
   - Its note says the gate is mod-playerbots', not the guide's:
     - PaladinActions.h l.42 and l.145–148;
     - the MELEE_ACTION macro, AiObject.h l.252–257;
     - CastMeleeSpellAction::isUseful, GenericSpellActions.cpp l.251–258.
   - It reads the engine's existing melee test, the one auto attack uses (reach.ts `withinMeleeRange`), not a new distance.
   - Avenger's Shield, Exorcism, Holy Shield, Shield of Righteousness, Hammer of the Righteous and the judgement get no condition.
   - Why a condition and not a decider rule: tactics stay data, visible and removable in the editor, and reusable. Warrior's
     Thunder Clap and Heroic Strike are MELEE_ACTIONs too.
   - Then the mana test runs again on all three seeds of the three 10N fights.
2. **Divine Sacrifice on models:** the model side is built, bounded, as its own task after the golden step and before the lab
   [Fable, 6 Dec 2026]. Golden must stay identical, since no playbook holds the rule.
   1. Divine Guardian's 70940 on models first: a damage-taken modifier in combat.ts `takenModifier`, 6 s, with its school mask
      confirmed in the DBC.
   2. The split on model victims: 30 % of the model's damage after its own mitigation goes to the paladin, through his real taken
      path, with the existing caps.
   3. The school of model damage is required data on each damage source. A missing school is a load error, never a default and never
      a throw mid-run.
   4. No general CalcAbsorbResist for models; only what these two auras need.

   The pinned throw test gives way to tests of both auras on a mixed raid. If giving every model damage source a school turns out
   large, step 1 lands alone, and buildScenario refuses the split at load rather than at fire time; that is reported.

   **As built (6 Dec 2026):** all four steps. The split of a magic school needs the paladin's partial resist (CalcAbsorbResist
   U l.2357), and no sheet carries player resistances. So a Divine Sacrifice rule in a fight whose module deals a magic school is
   refused at the build: Marrowgar (Coldflame 69146 is fire) and Deathwhisper refuse it, and Saurfang allows it.
3. **A charmed runner's melee procs** [Fable, 6 Dec 2026, Q3]: B now, a recorded deviation. bots.ts's charmed hit is a stand-in
   (MODELS[role].dps × 3 s), so it raises none of the runner's attacker procs (26016, 31801, 53585, 64571). Only that call site is
   exempt. AzerothCore's SimpleCharmedAI (UnitAI.cpp l.471–493) swings the player's own white swing.
   - That is the later stage "charmed runners": all charmed runners at once, before the next melee class goes on the runner.
   - Fable's note for it: "a charmed healer heals the boss" looks like a deviation too (not checked).
   - **Correction (charmed runners, 7 Dec 2026)** [Fable, 6 Dec 2026, Q1]: the cited path is dead code. `SimpleCharmedAI` (UnitAI.h
     l.447–451, UnitAI.cpp l.471) is never instantiated, and `Unit::UpdateCharmAI` returns at once for a player (Unit.cpp l.12318–12321).
     A charmed player runs `Player::UpdateCharmedAI` (PlayerUpdates.cpp l.1977–2194) on a 1 s timer (l.92–103): it chases a raid
     member, swings, and casts its own damage, stun, root/fear and immunity spells. "A charmed healer heals the boss" was a misreading
     of 71289's +500 % healing **taken**. Built in the charmed-runners stage (docs/superpowers/plans/2026-12-07-charmed-runners.md).

## S6c2: the human's Protection Paladin

- **The human's spec:**
  - `HUMAN_SPECS` holds `paladin:tank`;
  - the start page's off tank is playable (`&slot=…&cls=paladin`, through S3c2's `controlledClass`).
- **The bar:** our layout after the rotation's priority, on the keys of defaultbindings.wtf (as S2c2 and S3c2). Avenger's Shield,
  Holy Wrath and Exorcism are on it. It is recorded, and its labels are in docs/BROWSER-TEXT.md.
- **The frames:**
  - mana as numbers, and no runes;
  - Holy Shield's charges, Redoubt and Sacred Shield on the player frame;
  - the seal on the player frame;
  - Holy Vengeance's stacks and the judgement debuffs on the target frame.
- **Targeting:**
  - Sacred Shield goes through the friendly targeting and autoSelfCast of S3c2: with the boss selected, it lands on the paladin
    himself (0x80cbd1).
  - Righteous Defense follows Wow.exe's implied targeting (SPELL_ATTR5_IMPLIED_TARGETING, AttributesEx5 0x800; 0x7ffc40, called at
    0x80973f, 0x80c8f0 and 0x80bd73) [Fable, 6 Dec 2026, (a)]: with the boss selected and attacking a friend, it is sent at that friend;
    with the boss attacking the paladin himself (EXCLUDE_CASTER, 0x80bdbe) or nobody (the mask gains 0x80 at 0x80c90b–0x80c92d), the
    client enters targeting mode (0x80d7b7–0x80d7c8); a friend selected, at the friend. The first draft had it land on himself; the
    binary wins for client-side behaviour. Whether the server accepts the cast stays AzerothCore's spell_pal_righteous_defense (PAL
    l.1137–1150).
- **The human tank's taunt** [Fable, 6 Dec 2026, Q4]: a taunt by a human tank at the boss that the server accepts (his class taunt, or
  Righteous Defense's 31790 when it pulls the boss) moves run.mainTank to him; the bot takes the boss back only through the playbook's
  swap rules (a bot's taunt-at-stacks request). mod-playerbots makes no human/bot difference (HasAggroValue::Calculate,
  AttackerCountValues.cpp l.13–32; IsExplicitMainTank, PlayerbotAI.cpp l.2555–2567; LoseAggroTrigger, GenericTriggers.cpp l.109–115);
  without a chat or raid-frame flag the accepted taunt is the assignment. Only a human with role tank; a missed, immune or refused cast
  changes nothing; no automatic taunt-back at a human who holds it. It also settles the human DK main tank against the runner Durgur.
- **The bar's layout** as listed in actionBar.ts is confirmed [Fable, 6 Dec 2026, (b)].
  - Hand of Reckoning goes at the selection.
- **The client:** any press rule not yet in clientInput.ts's table is traced from Wow.exe with the addresses cited. None is
  expected.
- **The error texts** come from GlobalStrings: Forbearance's target aura state, and Righteous Defense's BAD_TARGETS.
- **Browser checks, deDE then enGB:**
  - the lab;
  - the start page;
  - the training page as the off tank (the 969 on the bar, a taunt swap at Saurfang, Holy Shield's charges falling, Divine Plea
    raising mana);
  - `tools/check-text.ts`.

## The rotation's guide

**The source,** recorded in `server/rotations/prot-paladin.json`: Wowhead, "Protection Paladin Tank Rotation, Cooldowns, and
Abilities – Wrath of the Lich King Classic", by WaltherLeopold, updated 2023-02-22 (patch 3.4.3), read 2026-12-05 by the
controller in the Browser pane:
`https://www.wowhead.com/wotlk/guide/classes/paladin/protection/tank-rotation-cooldowns-abilities-pve`.

**The guide:**
- **969:** alternate a 6-second spell with a 9-second spell, and never two of one kind in a row (its own example of a mistake
  is 6699). The 8 s cooldowns go on the 9 because of the GCD.
- **The 6s:** Shield of Righteousness and Hammer of the Righteous.
- **The 9s:** Holy Shield (always up), Consecration, and Judgement of Wisdom (the weakest, skipped first when the rotation
  breaks).
- **Hammer of Wrath** at or below 20 % is cast as a 9 and replaces a damage 9.
- **Sacred Shield** ranks above any 9 when the rotation breaks, preferably above Judgement, then above Consecration.
- **Before the pull:** Seal of Vengeance and Holy Shield; an Indestructible Potion (not modelled).
- **Avenger's Shield and Holy Wrath** are for AoE; on a single target the guide is hesitant. Exorcism opens a ranged pull. When
  they are used, they replace Judgement.
- **Divine Plea** is strong with the T10 4P.

**The rotation for S6c1** [Fable, 5 Dec 2026]:
- the 6s: Shield of Righteousness, Hammer of the Righteous, each with `lastCast` "not a 6";
- the 9s: Holy Shield > Sacred Shield (when missing on him) > Consecration > Judgement;
- Hammer of Wrath under 20 % is a 9 and comes in place of Judgement;
- Avenger's Shield, Holy Wrath and Exorcism are in the kit and on the bar, but their bot entries are `off` (AoE and the ranged
  pull, as Blood Boil and Death and Decay in S2);
- Divine Plea on cooldown (the T10 4P), not at 65 % mana. This is our rule, marked as ours;
- the "judgement" entry resolves through the playbook's judgement choice;
- the potion and the Hands are noted, not built;
- Seal of Command in AoE is the recorded deviation (above).

**Our own choices** are marked as ours, as in blood-dk.json. Where the guide gives no threshold, mod-playerbots' are used: Lay
on Hands at critical health 25 % (conf l.445; GenericPaladinStrategy.cpp l.26).

**mod-playerbots' tank list, for comparison:**
- the defaults: Shield of Righteousness, Hammer of the Righteous, then Judgement of Wisdom (TankPaladinStrategy.cpp l.68–76);
- the triggers: Holy Shield at ACTION_HIGH + 10, Righteous Fury, the seal, Consecration while mana is above 65 %, Avenger's
  Shield on 2 or more enemies within 8 yd, Hammer of Wrath at the target's critical health, and Divine Sacrifice (l.78–186).

## Build order

1. **S6a:** the eleven steps above (plan `docs/superpowers/plans/2026-12-05-prot-paladin-s6a.md`).
2. **S6b:** the decoders for block, charges, seal and judgement packets; the four captures; the exact and coarse comparisons; the
   `pal` mutants.
3. **S6c1:**
   - the guide's rotation, with `lastCast`;
   - Durgur on the runner;
   - his buffs and debuffs from his spells, the fixed share, and the no-double-count tests;
   - the off-tank rules and the Divine Sacrifice rule;
   - the mana test, which may stop here;
   - the declared golden step;
   - the lab.
4. **S6c2:** the human's paladin, the HUD, the Wow.exe check, the browser.

## Fable's decisions on the ten questions (5 Dec 2026)

1. **The 969 rhythm.** Yes to `lastCast`, on the 6s only. It lapses after an empty GCD. Its state is serialisable on the caster.
2. **Seal of Vengeance and Sense Undead.** Yes: both in `SPECS.self`.
3. **The judgement debuffs from his real hits only.** Yes.
4. **The blessings.** Yes, the planner's at the build as fixed share; all eight blessing providers in FIXED_SHARE.
5. **Divine Sacrifice and Divine Guardian.** Yes, a playbook rule; without the rule there is no cast.
6. **Righteous Defense in the add pickup.** Yes (TankPaladinStrategy l.52–60); its random pick uses the unit's random stream.
7. **Divine Shield and Avenging Wrath.** Yes, not in S6.
8. **The mana test fails.** Yes, stop before golden. Divine Plea runs permanently (53585 rank 2, procChance 100), so a failure
   would first be an engine bug. No Seal of Wisdom.
9. **The on-use trinkets.** Yes, as Valdris's.
10. **Spiritual Attunement.** 5 % (31785, points 5); S6a re-checks only the DBC order.
