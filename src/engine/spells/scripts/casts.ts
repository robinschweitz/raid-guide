// The spells each AzerothCore script of scripts/ casts, by its spell_script_names name: every script registered in
// hooks.ts declares its list from here (AuraScript.casts, SpellScript.casts). runner.ts enableCaster checks each
// declared cast before a fight; castTriggered and queueCast refuse a cast that the running hook's script does not
// declare (hooks.ts checkScriptCast). This file imports nothing, so that tools/character-data.ts can give these spells
// cast fields before src/generated/characters.json exists (the scripts themselves need it).

/** The Fire Mage's scripts (spell_mage.cpp, MAGE; enum MageSpells l.31–80). */
export const SCRIPT_CASTS = {
  // MAGE l.1550–1573: a check only.
  spell_mage_clearcasting: [],
  // Ice Block 45438's Hypothermia 41425, its ExcludeCasterAuraSpell (l.1529–1549; charmed runners Task 11).
  spell_mage_ice_block: [41425],
  spell_mage_arcane_blast: [36032],
  // Ignite's DoT 12654 (l.753), queued (MunchingBlizzlike) or cast at once.
  spell_mage_ignite: [12654],
  // Empowered Fire's mana 67545 (l.1114).
  spell_mage_empowered_fire: [67545],
  // Hot Streak's buff 48108 (l.1292).
  spell_mage_hot_streak: [48108],
  // 48108's script: the T10 2P bonus's Pushing the Limit 70753 (l.1164).
  spell_mage_gen_extra_effects: [70753],
  // Master of Elements' mana 29077 (l.865).
  spell_mage_master_of_elements: [29077],
  // Burnout's drain 44450 (l.230).
  spell_mage_burnout: [44450],
  // 44450's own hook takes the mana; it casts nothing (l.240–258).
  spell_mage_burnout_trigger: [],
  // The explosion is Living Bomb's effect 1 amount (l.783–784): 55362 for the kit's rank 55360. Another rank's explosion
  // would be an undeclared cast, an error at it.
  spell_mage_living_bomb: [55362],
  // MAGE l.160–186: a check only.
  spell_mage_molten_armor: [],
  // Focus Magic's return 54648, cast by its target at the mage (MAG l.608–616; S5b Task 27).
  spell_mage_focus_magic: [54648],

  // The Death Knight's scripts (spell_dk.cpp, DK; enum DeathKnightSpells l.34–110).
  // Death Strike's heal 45470 (DK l.1660), cast not triggered.
  spell_dk_death_strike: [45470],
  // Blood Boil's runic power 65658 (DK l.1203).
  spell_dk_blood_boil: [65658],
  // Death and Decay's damage 52212, cast by the aura's tick (DK l.379); the SpellScript part on 52212 casts nothing.
  spell_dk_death_and_decay: [52212],
  // Spell Deflection and Will of the Necropolis only absorb (DK l.2308–2344, l.2361–2416).
  spell_dk_spell_deflection: [],
  spell_dk_will_of_the_necropolis: [],
  // Vampiric Blood's and Icebound Fortitude's scripts only set amounts (DK l.2345–2359, l.1749–1784).
  spell_dk_vampiric_blood: [],
  spell_dk_icebound_fortitude: [],
  // Frost Presence's 61261 (DK l.2013) is not declared: its MOD_TOTAL_STAT_PERCENTAGE 137 (the stamina) applied in the fight is
  // not built, and the sheet holds 61261 (the presence's AfterEffectApply throws before it, scripts/deathknight.ts). The other
  // presences' casts (63611, 49772 and the Improved talents') are not in S2 either.
  spell_dk_presence: [],
  // Blade Barrier only checks its proc (DK l.2631–2650).
  spell_dk_blade_barrier: [],
  // Death Rune Mastery, Reaping and Blood of the North only convert runes (DK l.2652–2723).
  spell_dk_death_rune: [],
  // Pestilence's spreads (DK l.1933–1941) and, with the Glyph of Disease and Frost Fever refreshed, the held Icy Talons rank's buff
  // (l.1954–1955): the premade's 50887 triggers 58578.
  spell_dk_pestilence: [55078, 55095, 58578],
  // Death Coil's damage 47632 at an enemy (DK l.1409). Its heal 47633 at a friendly undead (l.1403) is not built (the script throws
  // there), so it is not declared.
  spell_dk_death_coil: [47632],
  // The off-hand strikes by GetSpellWithRank of the strike's rank (DK l.2849–2876; SM l.645–655; spell_ranks base l.3512–3537): Obliterate r4
  // 66974, Frost Strike r6 66962, Blood Strike r6 66979, Death Strike r5 66953, Rune Strike 66217 (no chain), and Plague Strike's 66216, which
  // is in no chain, so every rank casts it [Fable, 6 Dec 2026, Q4].
  spell_dk_threat_of_thassarian: [66974, 66962, 66979, 66953, 66217, 66216],
  // Killing Machine's buff 51124 (DK l.2758–2776): its spell mod's mask only, no cast (S12a1 Task 7).
  spell_dk_killing_machine: [],
  // -49188 Rime (DK l.2726–2756): a cooldown reset, no cast; its Freezing Fog 59052 is the default trigger (S12a1 Task 8).
  spell_dk_rime: [],
  // Blood Presence's heal 50475 at the actor (DK l.513–520; S12a2 Task 2).
  spell_dk_improved_blood_presence_triggered: [50475],
  // Necrosis' shadow damage 51460 at the action target (DK l.2614–2622; S12a2 Task 3).
  spell_dk_necrosis: [51460],
  // Blood-Caked Blade's strike 50463, its effect 0's trigger, at the action target (DK l.619–620; S12a2 Task 4). The Shadowmourne branch's
  // Soul Fragment and Chaos Bane (l.623–636) are not built: an error when reached.
  spell_dk_blood_caked_blade: [50463],
  // Unholy Strength's crit re-roll casts nothing (DK l.569–587; S12a2 Task 6).
  spell_dk_rune_of_the_fallen_crusader: [],
  // The T10 4P bonus casts nothing itself: its default trigger casts Advantage 70657 (DK l.1009–1041; S12a2 Task 7).
  spell_dk_advantage_t10_4p: [],

  // The Restoration Druid's scripts (spell_druid.cpp, D; enum DruidSpells l.31–105).
  // Rejuvenation's Moonglade 2P check casts nothing (D l.1290–1342).
  spell_dru_rejuvenation_moonglade_2_set: [],
  // Lifebloom's expiry (D l.651–679): the mana back 64372 at the druid (l.674), then the bloom 33778 by the holder at itself (l.679).
  spell_dru_lifebloom: [64372, 33778],
  // Innervate's DoEffectCalcAmount casts nothing (D l.618–633).
  spell_dru_innervate: [],
  // Nourish's glyph only sets the hit heal (D l.2034–2070).
  spell_dru_nourish: [],
  // Wild Growth's target filter and its decay cast nothing (D l.1196–1236, l.2072–2111).
  spell_dru_wild_growth: [],
  // Barkskin's end only removes the Glyph of Barkskin's trigger 63058 (D l.337–340).
  spell_dru_barkskin: [],
  // Omen of Clarity's own hook casts 70721 only with the Balance T10 bonus (D l.280–281: not built, an error where held); its
  // Clearcasting 16870 is the default PROC_TRIGGER_SPELL's.
  spell_dru_omen_of_clarity: [],
  // Living Seed's seed 48504 at the healed unit (D l.733); the seed's bloom 48503 by its holder at itself (D l.755).
  spell_dru_living_seed: [48504],
  spell_dru_living_seed_proc: [48503],
  // Revitalize's mana 48542 and runic power 48543 (D l.1586–1604). Its rage 48541 and energy 48540 are not declared: no runner unit has
  // rage or energy (runner.ts checkKit's "Not in S3"), and the script throws at those power types.
  spell_dru_revitalize: [48542, 48543],
  // The T10 4P bonus's Rejuvenation 70691, cast by the actor at no target (D l.1891); 70691's own target filter casts nothing (D l.1152–1194).
  spell_dru_t10_restoration_4p_bonus_dummy: [70691],
  spell_dru_t10_restoration_4p_bonus: [],
  // Moonkin Form (Passive)'s absorb casts nothing (D l.764–795; S7c1: a model Balance druid holding a runner priest's shield).
  spell_dru_moonkin_form_passive: [],

  // The generic and item scripts the premades' items use (spell_generic.cpp, spell_item.cpp).
  // The Coliseum healer trinket's CheckProc only (spell_generic.cpp l.434–460).
  spell_gen_allow_proc_from_spells_with_cost: [],
  // Echoes of Light's target filter casts nothing (spell_item.cpp l.1897–1918).
  spell_item_echoes_of_light: [],
  // Blood Draining's Blood Reserve (spell_item.cpp l.1221–1250, S6a Task 11): its heal 64569 at the struck holder under 35 %.
  spell_item_blood_draining_enchant: [64569],
  // Death's Verdict's choice: Paragon of strength 67708 or of agility 67703, at the actor (spell_item.cpp l.4594–4619; S12a2 Task 9).
  spell_item_death_choice: [67708, 67703],
  // Deathbringer's Will's Death Knight list: Strength of the Taunka 71484, Aim of the Iron Dwarves 71491, Speed of the Vrykul 71492, at the
  // actor (spell_item.cpp l.5319, l.5333–5334; S12a2 Task 10). The other classes' buffs are not built (an error when reached).
  spell_item_deathbringers_will_normal: [71484, 71491, 71492, 71485, 71486],

  // The paladin's scripts the model paladins reach (spell_paladin.cpp, PAL; S3c1). Spiritual Attunement's mana 31786 (PAL l.1439–1440) at
  // a runner paladin (S6a Task 9); a model unit keeps no power.
  spell_pal_spiritual_attunement: [31786],
  // Guarded by the Light's 63521 (PAL l.793–815, S6a Task 9) refreshes Divine Plea and casts nothing.
  spell_pal_guarded_by_the_light: [],
  // The absorbs, the split and the heals (S6a Task 10): Ardent Defender's cheat-death heal 66235 (PAL l.376–377; its 66233 comes through
  // spell_linked_spell type 0, S l.4204–4215); Sacred Shield's absorb 58597 from the dummy (PAL l.1897); the absorb's own script and Divine
  // Sacrifice's split cast nothing; Lay on Hands' and Divine Protection's Forbearance and markers (PAL l.1099–1105, l.2083–2085). Glyph of
  // Divinity's 54986 (PAL l.1106–1113) is not held: the branch throws.
  spell_pal_ardent_defender: [66235],
  spell_pal_sacred_shield_dummy: [58597],
  spell_pal_sacred_shield: [],
  spell_pal_divine_sacrifice: [],
  spell_pal_lay_on_hands: [25771, 61987, 61988],
  spell_pal_immunities: [25771, 61987, 61988],
  // Blessing of Sanctuary's proc (PAL l.586–595, S5a3): its energize 57319 at a mana runner (PAL l.593–594, S5b Task 26); a model unit
  // keeps no power. Its apply and remove (67480, PAL l.573–584) are raidBuffs.ts's received companions.
  spell_pal_blessing_of_sanctuary: [57319],
  // Damage Reduction 68066 from the target itself (GEN l.2724–2740): raidBuffs.ts's received companion; no proc hook.
  spell_gen_damage_reduction_aura: [],
  // -51123 Killing Machine, -49188 Rime (GEN l.817–830): a check only (S12a1 Task 7).
  spell_gen_no_offhand_proc: [],
  // The judgements' debuffs on their target (S5b Task 23): Wisdom's mana 20268 cast by the attacker at itself (PAL l.1380â€“1391), Light's
  // heal 20267 likewise (PAL l.1347â€“1357).
  spell_pal_judgement_of_wisdom_mana: [20268],
  spell_pal_judgement_of_light_heal: [20267],
  // Improved Devotion Aura's CheckAreaTarget (PAL l.2158–2161) casts nothing.
  spell_pal_improved_devotion_aura_effect: [],
  // The talent's apply and remove of 63514 (PAL l.2117–2133) are the provider table's (S5a3): no hook runs, nothing is cast (S6a Task 11).
  spell_pal_improved_devotion_aura: [],
  // Seal of Vengeance (spell_pal_seal_of_vengeance_aura, PAL l.1908–2001; S6a Task 4): the seal's damage 42463 (HandleSeal l.1966–1990)
  // and Holy Vengeance 31803 (HandleApplyDoT l.1946–1960). The Horde's Seal of Corruption (53736, 53742, 53739) is not reached.
  spell_pal_seal_of_vengeance: [42463, 31803],
  // The judgement (spell_pal_judgement, PAL l.954–1022): its debuff (the registered _spellId, l.2304–2306), the seal's judgement (the
  // seal's EFFECT_2 DUMMY amount: Seal of Vengeance's 31804; else 54158), JotJ's 68055 (l.991–994). The T5 holy 2P branch (l.984–988)
  // and the Seal of Command cleave (l.996–1010) are not reached: errors in the script.
  spell_pal_judgement_of_wisdom: [20186, 31804, 54158, 68055],
  spell_pal_judgement_of_light: [20185, 31804, 54158, 68055],
  spell_pal_judgement_of_justice: [20184, 31804, 54158, 68055],
  // Judgements of the Just (PAL l.1844–1865): 68055 at the action target.
  spell_pal_judgements_of_the_just: [68055],
  // Heart of the Crusader (PAL l.1797–1820): the effect of the talent's rank in 21183's chain (54499 at rank 3).
  spell_pal_heart_of_the_crusader: [21183, 54498, 54499],
  // Righteous Defense (PAL l.1127–1176): effect 1's trigger cast at the hit unit as 31790 (l.1158–1163).
  spell_pal_righteous_defense: [31790],
  // Savage Combat's periodic check (ROG l.69–93, S5a4) casts nothing: raidBuffs.ts KEPT_BY_PROVIDER ends it after its rogue's death.
  spell_rog_savage_combat: [],

  // The priest's scripts (spell_priest.cpp, PRI; stage S7a).
  // Power Word: Shield (PRI l.660–768, one name for the SpellScript and the AuraScript, RegisterSpellAndAuraScriptPair l.1444): the
  // amount, the bounce check and the Reflective Shield branch (which throws: no holder takes the talent) cast nothing. Weakened Soul 6788
  // is the spell's precast (cast.ts preCastSpell), not the script's.
  spell_pri_power_word_shield: [],
  // Shadow Word: Death's backlash 32409 at the caster (l.855–875; charmed runners Task 11).
  spell_pri_shadow_word_death: [32409],
  // Renew's Empowered Renew branch (PRI l.835–845) needs the talent, which no unit takes: it is an error there, so 63544 is not declared.
  spell_pri_renew: [],
  // The T10 2P's Blessed Healing 70772 (PRI l.1361).
  spell_pri_t10_heal_2p_bonus: [70772],
  // Divine Aegis's absorb 47753 (PRI l.229).
  spell_pri_divine_aegis: [47753],
  // Penance's channels at rank 4 (PRI l.617–632: GetSpellWithRank(47757 or 47758, rank)): the heal 52988, the damage 53003 (spell_ranks
  // l.3106, l.3112).
  spell_pri_penance: [52988, 53003],
  // Prayer of Mending's heal 33110 only sets its value (PRI l.784–811).
  spell_pri_prayer_of_mending_heal: [],
  // Divine Hymn's tick 64844 only filters its targets (PRI l.239–261).
  spell_pri_divine_hymn: [],
  // Hymn of Hope's tick 64904 only filters its targets (PRI l.338–368).
  spell_pri_hymn_of_hope: [],
  // The hunter's scripts (spell_hunter.cpp, HUN; stage S8a1).
  // Aspect of the Viper's mana 34075 (HUN l.422).
  spell_hun_ascpect_of_the_viper: [34075],
  spell_hun_piercing_shots: [63468],
  // Chimera Shot - Serpent 53353, - Viper 53358 and - Scorpid 53359 (HUN l.477–526; the last two S8a2 Task 15).
  spell_hun_chimera_shot: [53353, 53358, 53359],
  // Call of the Wild 53434 and Furious Howl (-24604) only filter their targets (HUN l.1341–1362; S8a2 Task 7).
  spell_hun_target_self_and_pet: [],
  // Invigoration's mana 53398 (HUN l.571–577): not built (Ocnan has no Invigoration talent; its presence throws).
  spell_hun_invigoration: [],
  // Kill Command 34026: a check only (HUN l.1523–1544); the aura's DUMMY handler casts 34027 (DUMMY_CASTS).
  spell_hun_kill_command: [],
  // Kill Command's pet aura 58914: stacks off its owner's 34027 and itself, casts nothing (HUN l.1546–1570).
  spell_hun_kill_command_pet: [],
  // Misdirection 34477: its proc casts 35079 at the hunter (HUN l.908–912); 35079's script only unregisters (HUN l.922–930).
  spell_hun_misdirection: [35079],
  spell_hun_misdirection_proc: [],
  // Volley's tick 58433: sends the pets at its first area target, casts nothing (HUN l.1165–1212).
  spell_hun_volley_trigger: [],
  // S8a2 Task 14: spell_hun_disengage (HUN l.983–1000) casts nothing.
  spell_hun_disengage: [],
} as const satisfies Record<string, readonly number[]>;

/**
 * The rank chains a script asks Unit::GetAuraOfRankedSpell for whose spells no export holds (spell_ranks by its first rank): the
 * export gives their chains (data.ts chainOf), so that the script can see an aura of one. Pestilence's Ebon Plague R1 51726 and
 * Crypt Fever R1 50508 (DK l.1958–1961; spell_ranks: 51726, 51734, 51735 and 50508, 50509, 50510, read 24 Nov 2026). Prayer of
 * Mending's heal's Spiritual Healing R1 14898 and Divine Providence R1 47562 (PRI l.799–806, GetAuraEffectOfRankedSpell; S7a2 Task 2).
 * Threat of Thassarian's off-hand chains by their first ranks (DK l.2875, GetSpellWithRank; spell_ranks base l.3512–3537): Obliterate
 * 66198 (→ 66974 r4), Frost Strike 66196 (→ 66962 r6), Blood Strike 66215 (→ 66979 r6), Death Strike 66188 (→ 66953 r5) (S12a1 Task 4).
 */
export const SCRIPT_RANK_CHAINS: readonly number[] = [51726, 50508, 14898, 47562, 66198, 66196, 66215, 66188];

/**
 * The spells AzerothCore's effect handlers cast by id, by the effect (SpellEffects): EffectActivateRune casts 47804 "Rune Test
 * Spell" at its end (SE l.6162). runner.ts checkKit adds them for a spell with that effect; the export gives them cast fields.
 */
// EffectTaunt casts 67485 for Hand of Reckoning 62124 (SE l.3524–3526; S6a Task 8).
export const EFFECT_CASTS: Readonly<Record<number, readonly number[]>> = { 146: [47804], 114: [67485] };

/**
 * The spells an aura type's own proc handler casts by id (AuraEffect::HandleProc's branches, SAE l.1316–1340), by the aura type: runner.ts
 * checkKit adds them for a spell applying that aura; the export gives them cast fields. HandleRaidProcFromChargeWithValueAuraProc (225,
 * SAE l.7044–7090; S7a2 Task 2): Prayer of Mending's visual 41637 and heal 33110 (its recast of the aura itself is the aura's own spell).
 */
export const AURA_CASTS: Readonly<Record<number, readonly number[]>> = { 225: [41637, 33110] };

/**
 * The spells Aura::HandleAuraSpecificMods casts by id (SAU l.1339–1925; spells/specificMods.ts), by the applied aura's spell: runner.ts checkKit
 * adds them for that spell (the caster may lack the condition, so the list holds more than a fight casts, never less); the export gives
 * them cast fields. For Power Word: Shield 48066: the Glyph of Power Word: Shield's heal 56160 at its apply (SAU l.1549–1558; S7a1 Task 5);
 * Rapture's mana 47755 for the caster and its gains for the holder by power type, 63654 mana, 63653 rage, 63655 energy, 63652 runic power,
 * at its removal by an enemy spell (SAU l.1773–1832; S7a1 Task 6).
 */
export const SPECIFIC_MOD_CASTS: Readonly<Record<number, readonly number[]>> = { 48066: [56160, 47755, 63654, 63653, 63655, 63652] };

/**
 * The spells AuraEffect::HandleAuraDummy casts by id at an aura's apply (SAE l.5192–5420; spells/auraDummy.ts), by the applied aura's spell:
 * runner.ts checkKit adds them for that spell; the export gives them cast fields. Kill Command 34026: 34027 at the hunter (SAE l.5224–5243;
 * S8a2 Task 9), whose effect 2 (TRIGGER_SPELL) brings the pet's 58914 through the export's trigger closure.
 */
export const DUMMY_CASTS: Readonly<Record<number, readonly number[]>> = { 34026: [34027] };
