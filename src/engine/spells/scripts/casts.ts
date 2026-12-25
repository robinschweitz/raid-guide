// The spells each AzerothCore script of scripts/ casts, by its spell_script_names name: every script registered in
// hooks.ts declares its list from here (AuraScript.casts, SpellScript.casts). runner.ts enableCaster checks each
// declared cast before a fight; castTriggered and queueCast refuse a cast that the running hook's script does not
// declare (hooks.ts checkScriptCast). This file imports nothing, so that tools/character-data.ts can give these spells
// cast fields before src/generated/characters.json exists (the scripts themselves need it).

/** The Fire Mage's scripts (spell_mage.cpp, MAGE; enum MageSpells l.31–80). */
export const SCRIPT_CASTS = {
  spell_warl_unstable_affliction: [31117],
  spell_warl_siphon_life: [63106],
  spell_warl_nightfall: [17941],
  spell_warl_glyph_of_life_tap: [63321],
  spell_warl_seed_of_corruption_dummy: [37826, 47834],
  spell_warl_soulshatter: [32835],
  spell_warl_haunt: [48210], // RegisterSpellAndAuraScriptPair uses the spell script's name for both.
  spell_warl_life_tap: [31818], // The Affliction raid build does not take Mana Feed.
  spell_warl_demonic_circle_summon: [62388],
  spell_warl_demonic_pact: [48090],
  // The Demonology warlock (17 Dec 2026): Demonic Empowerment's Felguard case 54508 (WARL l.581–583; the other families' casts are not built,
  // their hook throws before them); Fel Synergy's heal 54181 (WARL l.985); Demonic Knowledge and Improved Demonic Tactics cast nothing (WARL l.273–305, l.187–237).
  spell_warl_demonic_empowerment: [54508],
  spell_warl_fel_synergy: [54181],
  spell_warl_demonic_knowledge: [],
  spell_warl_improved_demonic_tactics: [],
  // The charm table's warlock spells (17 Dec 2026): Shadowflame's DoT, 47960 for rank 1 47897, else 61291 (WARL l.146–160); Banish casts
  // nothing (WARL l.517–542); Curse of Doom's Doomguard 18662 (WARL l.1066–1097) is not built: its hook throws before the cast.
  spell_warl_shadowflame: [47960, 61291],
  spell_warl_banish: [],
  spell_warl_curse_of_doom: [],
  // The Destruction Warlock (17 Dec 2026): Shadowburn's shard aura casts nothing; Fel Synergy's heal of the pet; Soul Leech's heal, Improved
  // Soul Leech's mana for caster and pet (ranks 1, 2) and Replenishment (WARL l.79–87).
  spell_warl_shadowburn: [],
  spell_warl_soul_leech: [30294, 54300, 59117, 54607, 59118, 57669],
  // The Elemental Shaman (scripts/shaman.ts): Lava Flows' haste ranks, Lightning Shield's damage rank 11, Lightning Overload's two copies.
  spell_sha_flame_shock: [64694, 65263, 65264],
  spell_sha_thunderstorm: [],
  spell_sha_lightning_shield: [49279],
  spell_sha_elemental_focus: [],
  spell_sha_lightning_overload: [45284, 45297, 49240, 49269],     // the last two: Rising Gods (scripts/shaman.ts)
  // The shamans' full kits (17 Dec 2026): Heroism's Exhaustion on each hit unit (SHA l.897–901).
  spell_sha_heroism: [57723],
  // Earthliving Weapon's proc is the default PROC_TRIGGER_SPELL's (52000); the script only checks it (SHA l.722–748).
  spell_sha_earthliving_weapon: [],
  // The totems (17 Dec 2026, scripts/totems.ts): the glyph's and Totem of Wrath's spell power 63283 (SHA l.1649–1667, l.111–131), Fire
  // Nova's triggered rank 9 61654 (spell_ranks of 8349; SHA l.789–798), Mana Tide's trigger 39610 and its energize 39609 (SHA l.1091–1145),
  // Healing Stream's heal 52042 (SHA l.840–879).
  spell_sha_glyph_of_totem_of_wrath: [63283],
  spell_sha_totem_of_wrath: [63283],
  spell_sha_fire_nova: [61654],
  spell_sha_mana_tide: [39610],
  spell_sha_mana_tide_totem: [39609],
  spell_sha_healing_stream_totem: [52042],
  // The Feral Spirit wolves' (17 Dec 2026, guardians.ts): Spirit Hunt's heal 58879 at the owner and the wolf (SHA l.1355–1357); the scaling's
  // amounts cast nothing (SHA l.207–315).
  spell_sha_spirit_hunt: [58879],
  spell_sha_feral_spirit_scaling: [],
  // The warriors (scripts/warrior.ts, 11 Dec 2026).
  spell_warr_bloodthirst: [23885],
  spell_warr_bloodthirst_heal: [],
  spell_warr_deep_wounds_aura: [12868],
  spell_warr_deep_wounds: [12721],
  // Bloodsurge's T10 4P path, and Sudden Death's (the Arms Warrior, 17 Dec 2026): 52437 and Execute GCD Reduced 71069 (WAR l.1121–1132).
  spell_warr_extra_proc: [70849, 71072, 46916, 52437, 71069],
  spell_warr_slam: [50783],
  spell_warr_heroic_strike: [],
  spell_warr_execute: [20647],
  spell_warr_concussion_blow: [],
  spell_warr_last_stand: [12976],
  spell_warr_sword_and_board: [],
  spell_warr_damage_shield: [59653],
  spell_warr_glyph_of_blocking: [58374],
  spell_warr_item_t10_prot_4p_bonus: [70845],
  // The warriors' full kits (scripts/warrior.ts, 17 Dec 2026): Charge's rage, Retaliation's strike, Vigilance's parts.
  spell_warr_charge: [34846, 65156],
  spell_warr_retaliation: [20240],
  spell_warr_mocking_blow: [],
  spell_warr_vigilance: [68066, 59665, 50725],
  spell_warr_vigilance_redirect_threat: [],
  spell_warr_vigilance_trigger: [],
  spell_warr_shattering_throw: [],
  // The Arms Warrior (scripts/warrior.ts, 17 Dec 2026): Unrelenting Assault's two triggers (WAR l.529–542).
  spell_warr_rend: [],
  spell_warr_overpower: [64849, 64850],
  spell_warr_sweeping_strikes: [12723, 26654],
  spell_warr_weapon_required_proc: [],
  spell_sha_t10_elemental_4p_bonus: [],
  spell_sha_item_t10_elemental_2p_bonus: [],
  spell_sha_clearcasting: [],
  spell_sha_chain_heal: [],
  spell_sha_earth_shield: [379],
  spell_sha_tidal_force_dummy: [],
  spell_sha_imp_water_shield: [57961],
  spell_sha_ancestral_awakening: [52759],
  spell_sha_ancestral_awakening_proc: [52752],
  spell_sha_glyph_of_earth_shield: [],
  spell_sha_t10_restoration_4p_bonus: [70809], // 48090 only for an owner with the Demonic Pact talent: not built (scripts/warlock.ts). // SPELL_WARLOCK_DEMONIC_CIRCLE_ALLOW_CAST, cast in the range tick (WARL l.903–918).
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
  // The Fire Mage's full bar (17 Dec 2026): Frostfire Bolt's Permafrost 68391 (l.1513); Combustion's stack 28682 (l.1071); Arcane Missiles'
  // T10 2P 70753 is cast only after Missile Barrage (not built: never); the wards cast only with talents the premade lacks (refused).
  spell_mage_frostfire_bolt: [68391],
  spell_mage_combustion: [28682],
  // 28682's remove takes Combustion 11129 (l.414–434): a removal, no cast.
  spell_mage_combustion_proc: [],
  // Arcane Missiles' T10 2P 70753 (l.1462–1463), cast after Missile Barrage was spent on it (the Arcane Mage, 17 Dec 2026).
  spell_mage_arcane_missiles: [70753],
  spell_mage_fire_frost_ward: [],
  // The Arcane Mage (17 Dec 2026): Arcane Potency's buffs 57529 and 57531 (l.1035–1037); Missile Barrage's talent proc check (l.1373–1393,
  // its buff 44401 is the talent's TriggerSpell) and the buff's own check and removal (l.1576–1621).
  spell_mage_arcane_potency: [57529, 57531],
  spell_mage_missile_barrage: [],
  spell_mage_missile_barrage_proc: [],
  // Mirror Image 55342 (the guardians, 17 Dec 2026): effect 2's TriggerSpell, Initialize Images 58836 (l.192–195); the summons' stats
  // (spell_mage_pet_scaling, l.260–368) are amounts only.
  spell_mage_mirror_image: [58836],
  spell_mage_pet_scaling: [],
  // Summon Water Elemental 31687 (MAG l.920–965; scripts/mageWaterElemental.ts): its CastSpell of 70908 (or 70907 without the glyph) is the
  // summon itself there (Spell::EffectSummonPet of 70908's one effect, SIC l.1104–1109), not a runner cast: nothing declared.
  spell_mage_summon_water_elemental: [],
  // The Glyph of Eternal Water 70937 (MAG l.395–415; scripts/mageWaterElemental.ts): its removal unsummons the elemental, casts nothing.
  spell_mage_glyph_of_eternal_water: [],
  // The Frost Mage's (17 Dec 2026; scripts/mageFrost.ts). Magic Absorption's mana 29442 (MAG l.1412–1418).
  spell_mage_magic_absorption: [29442],
  // Cold Snap removes cooldowns (MAG l.495–513), Ice Barrier's scripts compute amounts (l.628–707): no casts.
  spell_mage_cold_snap: [],
  spell_mage_ice_barrier: [],
  spell_mage_ice_barrier_aura: [],
  // Deep Freeze Immunity State's check only (l.1627–1633); its proc's 71757 is the effect's TriggerSpell (the default PROC_TRIGGER_SPELL).
  spell_mage_deep_freeze_immunity_state: [],
  // Fingers of Frost's 74396 removes 44544 (l.997–1000), Brain Freeze checks (l.376–387): no casts.
  spell_mage_fingers_of_frost: [],
  spell_mage_brain_freeze: [],
  // Improved Blizzard's Chilled 12484–12486 and Fingers of Frost's 44544 (MAG l.1320–1340).
  spell_mage_imp_blizzard: [12484, 12485, 12486, 44544],

  // The Death Knight's scripts (spell_dk.cpp, DK; enum DeathKnightSpells l.34–110).
  // Death Strike's heal 45470 (DK l.1660), cast not triggered.
  spell_dk_death_strike: [45470],
  // The ghouls (17 Dec 2026, src/engine/ghouls.ts): Raise Dead's reagent spell 48289 (OnCast, DK l.2157–2162) and the guardian ghoul's
  // summon 46585 (effect 1's value, DK l.2164–2183); with Master of Ghouls the pet ghoul 52150 (effect 2's value, petSummon.ts). The ghouls'
  // stats (spell_dk_pet_scaling DK l.789–928, spell_dk_army_of_the_dead_passive l.2419–2482) are amounts only.
  spell_dk_raise_dead: [48289, 46585, 52150],
  // Master of Ghouls 52143 (spell_dk_master_of_ghouls DK l.391–415): Player::SetShowDKPet only, casts nothing (scripts/ghoulPet.ts).
  spell_dk_master_of_ghouls: [],
  // The Ebon Gargoyle (src/engine/gargoyle.ts): Summon Gargoyle's script moves the destination only (DK l.480–496); the creature script
  // npc_pet_dk_ebon_gargoyle casts Sanctuary 54661 at itself when it flies away (pet_dk.cpp l.169); Gargoyle Strike's script sets a value.
  spell_dk_summon_gargoyle: [],
  npc_pet_dk_ebon_gargoyle: [54661],
  spell_pet_dk_gargoyle_strike: [],
  spell_dk_pet_scaling: [],
  spell_dk_army_of_the_dead_passive: [],
  // 43263 Ghoul Taunt (spell_dk_aotd_taunt DK l.311–336): a target filter only.
  spell_dk_aotd_taunt: [],
  // Blood Boil's runic power 65658 (DK l.1203).
  spell_dk_blood_boil: [65658],
  // Death and Decay's damage 52212, cast by the aura's tick (DK l.379); the SpellScript part on 52212 casts nothing.
  spell_dk_death_and_decay: [52212],
  // Spell Deflection and Will of the Necropolis only absorb (DK l.2308–2344, l.2361–2416).
  spell_dk_spell_deflection: [],
  spell_dk_anti_magic_shell_self: [49088],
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
  // Chains of Ice's Frost Fever (DK l.424–436).
  spell_dk_chains_of_ice: [55095],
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
  // Blood-Caked Blade's strike 50463, its effect 0's trigger, at the action target (DK l.619–620; S12a2 Task 4); the Shadowmourne branch's
  // Soul Fragment 71905 and Chaos Bane 71904 at the actor (l.623–636; scripts/items.ts shadowmourneSoulFragment, 18 Dec 2026).
  spell_dk_blood_caked_blade: [50463, 71905, 71904],
  // Unholy Blight's DoT 50536 at Death Coil's target, by CastDelayedSpellWithPeriodicAmount (DK l.2546–2565; scripts/deathknightUnholy.ts).
  spell_dk_unholy_blight: [50536],
  // Wandering Plague's damage 50526 at the disease tick's target (DK l.548–560); its own SpellScript filters the area only (l.129–178).
  spell_dk_wandering_plague_aura: [50526],
  spell_dk_wandering_plague: [],
  // Scourge Strike's shadow part 70890 and the Shadowmourne branch's 71905, 71904 (DK l.2281, l.2283–2297); Butchery's runic power 50163 (DK l.2497).
  spell_dk_scourge_strike: [70890, 71905, 71904],
  spell_dk_butchery: [50163],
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
  // The treant's (17 Dec 2026, guardians.ts): its scaling's amounts (character/petSheet.ts) and Brambles, whose daze 50411 is not built.
  spell_dru_treant_scaling: [],
  spell_dru_typhoon: [],
  spell_dru_brambles_treant: [],
  // Nourish's glyph only sets the hit heal (D l.2034–2070).
  spell_dru_nourish: [],
  // Wild Growth's target filter and its decay cast nothing (D l.1196–1236, l.2072–2111).
  spell_dru_wild_growth: [],
  // Barkskin's end only removes the Glyph of Barkskin's trigger 63058 (D l.337–340).
  spell_dru_barkskin: [],
  // Omen of Clarity's own hook casts Omen of Doom 70721 with the Balance T10 bonus (D l.280–281); its Clearcasting 16870 is the default
  // PROC_TRIGGER_SPELL's.
  spell_dru_omen_of_clarity: [70721],
  // Living Seed's seed 48504 at the healed unit (D l.733); the seed's bloom 48503 by its holder at itself (D l.755).
  spell_dru_living_seed: [48504],
  spell_dru_living_seed_proc: [48503],
  // Revitalize's mana 48542, rage 48541, energy 48540 and runic power 48543 (D l.1586–1604).
  spell_dru_revitalize: [48542, 48541, 48540, 48543],
  // The T10 4P bonus's Rejuvenation 70691, cast by the actor at no target (D l.1891); 70691's own target filter casts nothing (D l.1152–1194).
  spell_dru_t10_restoration_4p_bonus_dummy: [70691],
  spell_dru_t10_restoration_4p_bonus: [],
  // Moonkin Form (Passive)'s absorb casts nothing (D l.764–795; S7c1: a model Balance druid holding a runner priest's shield).
  spell_dru_moonkin_form_passive: [],
  spell_dru_rip: [],
  spell_dru_savage_roar: [62071], // RegisterSpellAndAuraScriptPair uses the spell script's name for both.
  spell_dru_feral_swiftness: [24867, 24864],
  spell_dru_predatory_strikes: [],
  spell_dru_glyph_of_shred: [],
  spell_dru_leader_of_the_pack: [34299, 68285],
  spell_dru_tiger_s_fury: [51178],
  spell_dru_berserk: [],
  spell_dru_enrage: [51185, 70725],
  spell_dru_frenzied_regeneration: [22845],
  spell_dru_survival_instincts: [50322],
  spell_dru_bear_form_passive: [],
  spell_dru_savage_defense: [],

  // The generic and item scripts the premades' items use (spell_generic.cpp, spell_item.cpp).
  // The Coliseum healer trinket's CheckProc only (spell_generic.cpp l.434–460).
  spell_gen_allow_proc_from_spells_with_cost: [],
  // Echoes of Light's target filter casts nothing (spell_item.cpp l.1897–1918).
  spell_item_echoes_of_light: [],
  // Val'anyr, Hammer of Ancient Kings (the Holy Priest's main hand, 17 Dec 2026): the equip aura 64415 only checks its proc (spell_item.cpp
  // l.1638–1652; its PROC_TRIGGER_SPELL casts 64411); Blessing of Ancient Kings casts the absorb 64413 at the healed (l.1675–1728).
  spell_item_valanyr_hammer_of_ancient_kings: [],
  spell_item_blessing_of_ancient_kings: [64413],
  // Blood Draining's Blood Reserve (spell_item.cpp l.1221–1250, S6a Task 11): its heal 64569 at the struck holder under 35 %.
  spell_item_blood_draining_enchant: [64569],
  // Death's Verdict's choice: Paragon of strength 67708 or of agility 67703, at the actor (spell_item.cpp l.4594–4619; S12a2 Task 9).
  // The heroic trinket 67771's: 67773 or 67772 (l.4609–4614; the 264 gear, 22 Dec 2026).
  spell_item_death_choice: [67708, 67703, 67773, 67772],
  // Deathbringer's Will's Death Knight list: Strength of the Taunka 71484, Aim of the Iron Dwarves 71491, Speed of the Vrykul 71492, at the
  // actor (spell_item.cpp l.5319, l.5333–5334; S12a2 Task 10). The other classes' buffs are not built (an error when reached).
  spell_item_deathbringers_will_normal: [71484, 71491, 71492, 71485, 71486],
  // Shadowmourne 49623 (the Unholy Death Knight, 18 Dec 2026; spell_item.cpp l.2586–2710): 71903's proc casts Soul Fragment 71905 at the holder
  // and, at 10 fragments, Chaos Bane's damage 71904 at the proc target (l.2643–2654); the fragments' stack changes cast Visual Low 72521, Visual
  // High 72523 and the Chaos Bane buff 73422 at the holder (l.2676–2695).
  spell_item_shadowmourne: [71905, 71904],
  spell_item_shadowmourne_soul_fragment: [72521, 72523, 73422],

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
  // seal's EFFECT_2 DUMMY amount: Seal of Vengeance's 31804, Seal of Righteousness's 20187 (17 Dec 2026); else 54158), JotJ's 68055 (l.991–994). The T5 holy 2P branch (l.984–988)
  // is not reached (an error in the script). Seal of Command's judgement 20425 and cleave 20424 (l.996–1010; 18 Dec 2026).
  spell_pal_judgement_of_wisdom: [20186, 31804, 20187, 20425, 54158, 68055, 20424],
  spell_pal_judgement_of_light: [20185, 31804, 20187, 20425, 54158, 68055, 20424],
  spell_pal_judgement_of_justice: [20184, 31804, 20187, 20425, 54158, 68055, 20424],
  // Seal of Command (spell_pal_seal_of_command_aura, PAL l.178–229): its 20424 with SPELLVALUE_MAX_TARGETS; Judgement of Command
  // (spell_pal_judgement_of_command, PAL l.1023–1040): the effect's value, 20467.
  spell_pal_seal_of_command: [20424],
  spell_pal_judgement_of_command: [20467],
  // Judgements of the Just (PAL l.1844–1865): 68055 at the action target.
  spell_pal_judgements_of_the_just: [68055],
  // Heart of the Crusader (PAL l.1797–1820): the effect of the talent's rank in 21183's chain (54499 at rank 3).
  spell_pal_heart_of_the_crusader: [21183, 54498, 54499],
  // Righteous Defense (PAL l.1127–1176): effect 1's trigger cast at the hit unit as 31790 (l.1158–1163).
  spell_pal_righteous_defense: [31790],
  // Savage Combat's periodic check (ROG l.69–93, S5a4) casts nothing: raidBuffs.ts KEPT_BY_PROVIDER ends it after its rogue's death.
  spell_rog_savage_combat: [],
  // The Combat Rogue (11 Dec 2026): Blade Flurry's proc casts 22482 at a second target (ROG l.141–155); Prey on the Weak's tick 58670 at the
  // rogue (ROG l.528–543).
  spell_pal_sanctified_retribution: [], spell_pal_judgements_of_the_wise: [31930, 57669], spell_gen_replenishment: [], spell_pal_swift_retribution: [], spell_pal_sheath_of_light: [54203], spell_pal_righteous_vengeance: [61840], spell_item_tiny_abomination_in_a_jar: [71432, 71433], spell_item_toc25_caster_trinket_normal: [67713, 67714], spell_item_toc25_caster_trinket_heroic: [67759, 67760], spell_gen_divine_storm_cd_reset: [], spell_pal_beacon_of_light: [53651], spell_pal_light_s_beacon: [53652, 53653, 53654], spell_pal_seal_of_light: [], spell_pal_hand_of_salvation: [], spell_pal_seal_of_righteousness: [25742, 20187], spell_pal_hand_of_sacrifice: [], spell_pal_illumination: [20272], spell_pal_improved_lay_of_hands: [20236], spell_pal_improved_concentraction_aura: [], spell_pal_infusion_of_light: [66922], spell_pal_glyph_of_holy_light_dummy: [54968], spell_pal_glyph_of_holy_light: [], spell_item_soul_preserver: [60512, 60513, 60514, 60515], spell_pal_sanctified_retribution_effect: [], spell_pri_vampiric_touch: [64085, 57669], spell_pri_mind_sear: [], spell_pri_vampiric_embrace: [15290], spell_pri_improved_spirit_tap: [], spell_pri_improved_shadowform: [], spell_pri_imp_shadowform: [], spell_gen_proc_on_victim: [33196, 33197, 33198], spell_pri_pain_and_suffering_proc: [], spell_dru_eclipse: [48517, 48518], spell_dru_glyph_of_starfire_dummy: [54846], spell_dru_glyph_of_starfire: [], spell_dru_insect_swarm: [], spell_dru_owlkin_frenzy: [], spell_dru_starfall_dummy: [53195], spell_dru_starfall_aoe: [], spell_dru_moonkin_form_passive_proc: [], spell_dru_t10_balance_4p_bonus: [71023], spell_sha_windfury_weapon: [25504, 33750], spell_sha_flametongue_weapon: [10444], spell_sha_lava_lash: [], spell_sha_maelstrom_weapon: [70831], spell_sha_shamanistic_rage: [30824], spell_sha_static_shock: [49279], spell_sha_flurry_proc: [], spell_pal_holy_shock: [48823, 48821], spell_pal_avenging_wrath: [57318], spell_pal_divine_storm: [54171], spell_pal_divine_storm_dummy: [54172], spell_rog_rupture: [],
  // 70803's trigger 70802 Mayhem (the rogue's T10 4P, its only user; spell_generic.cpp HandleProc).
  spell_gen_proc_not_self: [70802],
  spell_gen_proc_on_self: [],
  spell_rog_blade_flurry: [22482],
  spell_rog_combat_potency: [],
  spell_rog_prey_on_the_weak: [58670],
  // Killing Spree 51690 (ROG l.305–421; spell_script_names one name for the SpellScript and the AuraScript, RegisterSpellAndAuraScriptPair
  // l.1219): the aura's apply casts 61851 at the rogue (l.322–325), each tick 57840 (the teleport) and 57841 (the weapon damage) at a
  // target of its list (l.327–354).
  spell_rog_killing_spree: [61851, 57840, 57841],
  // Tricks of the Trade 57934 (ROG l.620–683, the pair registered l.1225): its proc casts 57933 at the redirect target and 59628 at the
  // rogue (l.637–648); 59628's script only unregisters (l.684–698).
  spell_rog_tricks_of_the_trade: [57933, 59628],
  spell_rog_tricks_of_the_trade_proc: [],

  // The priest's scripts (spell_priest.cpp, PRI; stage S7a).
  // Power Word: Shield (PRI l.660–768, one name for the SpellScript and the AuraScript, RegisterSpellAndAuraScriptPair l.1444): the
  // amount, the bounce check and the Reflective Shield branch (which throws: no holder takes the talent) cast nothing. Weakened Soul 6788
  // is the spell's precast (cast.ts preCastSpell), not the script's.
  spell_pri_power_word_shield: [],
  // Shadow Word: Death's backlash 32409 at the caster (l.855–875; charmed runners Task 11).
  spell_pri_shadow_word_death: [32409],
  // Renew's Empowered Renew branch (PRI l.835–845): the heal 63544 at the target (the Holy Priest, 17 Dec 2026).
  spell_pri_renew: [63544],
  // The Holy Priest's (17 Dec 2026): Circle of Healing only filters its targets (PRI l.172–199); Guardian Spirit's heal 48153 at the holder
  // (PRI l.293–335).
  spell_pri_circle_of_healing: [],
  spell_pri_guardian_spirit: [48153],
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
  // The Shadowfiend's (17 Dec 2026, src/engine/guardians.ts): Mana Leech's return 34650 at the owner (PRI l.533–537), Glyph of
  // Shadowfiend's mana 58227 (PRI l.1001–1004); the scaling's amounts cast nothing (PRI l.96–170).
  spell_pri_mana_leech: [34650],
  spell_pri_shadowfiend_death: [58227],
  spell_pri_shadowfiend_scaling: [],
  // The hunter's scripts (spell_hunter.cpp, HUN; stage S8a1).
  // Aspect of the Viper's mana 34075 (HUN l.422).
  spell_hun_ascpect_of_the_viper: [34075],
  spell_hun_piercing_shots: [63468],
  // Chimera Shot - Serpent 53353, - Viper 53358 and - Scorpid 53359 (HUN l.477–526; the last two S8a2 Task 15).
  spell_hun_chimera_shot: [53353, 53358, 53359],
  // Call of the Wild 53434 and Furious Howl (-24604) only filter their targets (HUN l.1341–1362; S8a2 Task 7).
  spell_hun_target_self_and_pet: [],
  // Invigoration's mana 53398 (HUN l.571–577): the talent's branch, the Beast Mastery Hunter (17 Dec 2026).
  spell_hun_invigoration: [53398],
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
  // 17 Dec 2026, the full bars. Mend Pet's spell_hun_check_pet_los (HUN l.92–121) only checks.
  spell_hun_check_pet_los: [],
  // The Glyph of Mend Pet's happiness 57894 at the pet (HUN l.1486–1493), built with Mend Pet.
  spell_hun_glyph_of_mend_pet: [57894],
  // The Survival Hunter (17 Dec 2026): Explosive Shot's AfterCast takes ammunition only (HUN l.1502–1520); Lock and Load's free shots 56453 and
  // marker 67544 (HUN l.1264–1271); Thrill of the Hunt's mana 34720 (HUN l.1412–1415); Hunting Party's Replenishment 57669 (HUN l.1436–1440);
  // Sniper Training's buffs by rank 64418–64420 (HUN l.762–764); Wyvern Sting's rank-6 DoT 49010 (HUN l.143–147).
  spell_hun_explosive_shot: [],
  spell_hun_lock_and_load: [56453, 67544],
  spell_hun_thrill_of_the_hunt: [34720],
  spell_hun_hunting_party: [57669],
  spell_hun_sniper_training: [64418, 64419, 64420],
  spell_hun_wyvern_sting: [49010],
  // The Beast Mastery Hunter's (17 Dec 2026, scripts/hunterBeastMastery.ts). Bestial Wrath's spell_hun_bestial_wrath (HUN l.1305–1338) only checks.
  spell_hun_bestial_wrath: [],
  // Intimidation's spell_hun_intimidation (HUN l.1284–1303) only checks its proc; the stun 24394 is the aura's own trigger.
  spell_hun_intimidation: [],
  // Cobra Strikes: the talent casts its buff 53257 at the hunter (HUN l.950–958); the buff's script only drops a stack (HUN l.966–980).
  spell_hun_cobra_strikes: [53257],
  spell_hun_cobra_strikes_triggered: [],
  // Animal Handler's pet aura 68361 only computes its amount (HUN l.155–171).
  spell_hun_animal_handler: [],
  // Vanish (ROG l.757–790): Stealth 1784 when not held (Clean Escape 23582 is not in the premade: an error where held); Vanish Purge's script
  // removes by mechanic (ROG l.727–754); Shiv casts 5940 (ROG l.593–618).
  spell_rog_vanish: [1784],
  spell_rog_vanish_purge: [],
  spell_rog_shiv: [5940],
  // Deadly Poison at five stacks applies the other weapon's rogue poisons (ROG l.252–295): the premades' Instant Poison IX 57965 (Combat's main
  // hand, Assassination's off hand: specs.ts SPECS imbues); another poison there is an error at its cast (checkScriptCast).
  spell_rog_deadly_poison: [57965],
  // The Assassination Rogue (17 Dec 2026). Mutilate's AfterCast removes Cold Blood (ROG l.1179–1212); Cold Blood's, Focused Attacks' and
  // Overkill's counter's scripts cast nothing (ROG l.1107–1141, l.1084–1104, l.826–858); Cut to the Chase refreshes Slice and Dice (l.860–882).
  spell_rog_mutilate: [],
  spell_rog_cold_blood: [],
  spell_rog_focused_attacks: [],
  spell_rog_overkill: [],
  spell_rog_cut_to_the_chase: [],
  // The Subtlety Rogue (17 Dec 2026, scripts/rogueSubtlety.ts): Preparation ends cooldowns and casts nothing (ROG l.456–514).
  spell_rog_preparation: [],
  // Cheat Death's cooldown marker 31231 and Cheating Death 45182 (ROG l.197–198).
  spell_rog_cheat_death: [31231, 45182],
  // Honor Among Thieves: the talent's aura casts its trigger 52916 (ROG l.976–986); 52916's aura casts 51699 (ROG l.1021–1028).
  spell_rog_honor_among_thieves: [52916],
  spell_rog_honor_among_thieves_proc: [51699],
  // Heartpierce's Invigoration by power type (IT l.5476–5500; the Subtlety Rogue's main hand).
  spell_item_heartpierce: [71881, 71882, 71883, 71884],
} as const satisfies Record<string, readonly number[]>;

/**
 * The rank chains a script asks Unit::GetAuraOfRankedSpell for whose spells no export holds (spell_ranks by its first rank): the
 * export gives their chains (data.ts chainOf), so that the script can see an aura of one. Pestilence's Ebon Plague R1 51726 and
 * Crypt Fever R1 50508 (DK l.1958–1961; spell_ranks: 51726, 51734, 51735 and 50508, 50509, 50510, read 24 Nov 2026). Prayer of
 * Mending's heal's Spiritual Healing R1 14898 and Divine Providence R1 47562 (PRI l.799–806, GetAuraEffectOfRankedSpell; S7a2 Task 2).
 * Threat of Thassarian's off-hand chains by their first ranks (DK l.2875, GetSpellWithRank; spell_ranks base l.3512–3537): Obliterate
 * 66198 (→ 66974 r4), Frost Strike 66196 (→ 66962 r6), Blood Strike 66215 (→ 66979 r6), Death Strike 66188 (→ 66953 r5) (S12a1 Task 4).
 */
export const SCRIPT_RANK_CHAINS: readonly number[] = [51726, 50508, 14898, 47562, 66198, 66196, 66215, 66188,
  // The shaman's (scripts/shaman.ts): Lava Flows 51480 and its haste 64694, Lightning Shield's damage 26364.
  51480, 64694, 26364, 51466,
  // The shamans' full kits (17 Dec 2026): Blessing of the Eternals 51554, read by spell_sha_earthliving_weapon (SHA l.739).
  51554];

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

/** The spells a spell casts at its hit target by Spell::m_preCastSpell (S l.9204–9211, 3370): Faerie Fire (Feral) 16857 in the bear forms its damage 60089. */
export const HIT_CASTS: Readonly<Record<number, readonly number[]>> = { 16857: [60089] };

/**
 * The spells Aura::HandleAuraSpecificMods casts by id (SAU l.1339–1925; spells/specificMods.ts), by the applied aura's spell: runner.ts checkKit
 * adds them for that spell (the caster may lack the condition, so the list holds more than a fight casts, never less); the export gives
 * them cast fields. For Power Word: Shield 48066: the Glyph of Power Word: Shield's heal 56160 at its apply (SAU l.1549–1558; S7a1 Task 5);
 * Rapture's mana 47755 for the caster and its gains for the holder by power type, 63654 mana, 63653 rage, 63655 energy, 63652 runic power,
 * at its removal by an enemy spell (SAU l.1773–1832; S7a1 Task 6).
 */
// Bestial Wrath 19574: The Beast Within's 34471 at the pet's owner (SAU l.1963–1978; the Beast Mastery Hunter, 17 Dec 2026).
// Stealth 1784: Master of Subtlety's 31665 at the apply and 31666 at the removal (SAU l.1935–1946; the Subtlety Rogue), then Overkill's 58427
// at the apply and its counter 58428 at the removal (SAU l.1947–1959; the Assassination Rogue), 17 Dec 2026 (specificMods.ts).
export const SPECIFIC_MOD_CASTS: Readonly<Record<number, readonly number[]>> = { 48066: [56160, 47755, 63654, 63653, 63655, 63652], 48300: [63675, 75999],
  1784: [31665, 31666, 58427, 58428], 19574: [34471],
  // Blood Plague and Frost Fever: Ebon Plague 51735 or Crypt Fever 50510 (SAU l.1581–1624), whose SPELL_AURA_LINKED casts 65142 (SAE
  // l.5832–5860); the Unholy Death Knight, 20 Dec 2026 (specificMods.ts).
  55078: [51735, 50510], 55095: [51735, 50510], 51735: [65142], 50510: [65142],
  // Fingers of Frost's 44544 adds its visual buff 74396 (AddAura, SAU l.1479–1490; scripts/mageFrost.ts; the Frost Mage, 17 Dec 2026).
  44544: [74396],
  // Divine Illumination: the paladin's T10 Holy 2P bonus 71166 (SAU l.1990–2005; specificMods.ts; 19 Dec 2026).
  31842: [71166] };

/**
 * The spells AuraEffect::HandleAuraDummy casts by id at an aura's apply (SAE l.5192–5420; spells/auraDummy.ts), by the applied aura's spell:
 * runner.ts checkKit adds them for that spell; the export gives them cast fields. Kill Command 34026: 34027 at the hunter (SAE l.5224–5243;
 * S8a2 Task 9), whose effect 2 (TRIGGER_SPELL) brings the pet's 58914 through the export's trigger closure.
 */
export const DUMMY_CASTS: Readonly<Record<number, readonly number[]>> = { 34026: [34027], 55198: [55166] };

/**
 * The spells AuraEffect::HandlePeriodicDummyAuraTick casts by id at a tick (SAE l.5975–6033; cast.ts tick), by the ticking aura's spell:
 * runner.ts checkKit adds them for that spell; the export gives them cast fields. Explosive Shot 60053 (SPELLFAMILY_HUNTER, family flags
 * [1] 0x80000000): its damage 53352 at the holder with the effect's amount (l.5980–5986; the Survival Hunter, 17 Dec 2026).
 */
export const PERIODIC_DUMMY_CASTS: Readonly<Record<number, readonly number[]>> = { 60053: [53352] };

/**
 * The spells AuraEffect::HandleAuraModShapeshift casts by id at a form's apply (SAE l.2115–2151), by the form (its MOD_SHAPESHIFT misc):
 * Furor's energy 17099 entering cat (CastCustomSpell with min(the energy before, Furor's chance), l.2128–2134) and its rage 17057 entering
 * bear or dire bear (urand(0, 99) < the chance, l.2135–2139). runner.ts checkKit adds them for a kit spell holding that form; the export
 * gives them cast fields (stance.ts setStance casts them).
 */
export const SHAPESHIFT_CASTS: Readonly<Record<number, readonly number[]>> = { 1: [17099], 5: [17057], 8: [17057] };

/**
 * The spells Spell::EffectSchoolDMG casts by id, by the damage spell: runner.ts checkKit adds them; the export gives them cast fields.
 * Shadow Bite 54053: Improved Felhunter's mana 54425 for the pet of an owner with the talent (SE l.445–458).
 */
export const SCHOOL_DMG_CASTS: Readonly<Record<number, readonly number[]>> = { 54053: [54425], 48127: [48301] };

/**
 * The spells Spell::EffectDummy casts by id (SE l.691–806), by the spell: runner.ts checkKit adds them; the export gives them cast fields.
 * Hunger for Blood 51662: 63848 at the caster (SE l.769–776; the Assassination Rogue, 17 Dec 2026).
 */
export const EFFECT_DUMMY_CASTS: Readonly<Record<number, readonly number[]>> = { 51662: [63848] };

/**
 * The spells Spell::EffectDispel casts by id on a success, by the dispel spell (17 Dec 2026, the warlock's full kit): runner.ts checkKit adds
 * them; the export gives them cast fields. Devour Magic 48011 (SPELLFAMILY_WARLOCK, SPELLCATEGORY_DEVOUR_MAGIC 12, SpellMgr.h l.43): its heal
 * 19658 at the felhunter, and at an owner holding the Glyph of Felhunter 56249 (SE l.2822–2832; dispel.ts).
 */
export const DISPEL_CASTS: Readonly<Record<number, readonly number[]>> = { 48011: [19658] };

/**
 * The items a script makes (spells/items.ts addItem), by script name, for tools/character-data.ts to export (characters.json `carried`):
 * spell_warl_create_healthstone's iTypes row 8, the Fel Healthstone without and with Improved Healthstone 1 and 2 (WARL l.660–670).
 */
export const SCRIPT_ITEMS: Readonly<Record<string, readonly number[]>> = { spell_warl_create_healthstone: [36892, 36893, 36894] };

/**
 * The spells a script reads but does not cast, by script name, for tools/character-data.ts to export their effects (characters.json `spells`):
 * spell_sha_windfury_weapon's Windfury Weapon rank 1 8232, whose effect 1 value it takes (SHA l.2160–2161).
 */
export const SCRIPT_READS: Readonly<Record<string, readonly number[]>> = { spell_sha_windfury_weapon: [8232] };

/**
 * The self-resurrection spell a dummy aura gives at death (Player::GetResurrectionSpellId, P l.12966–13003): Soulstone Resurrection's
 * ranks by the aura's id, prio 3. Read at death by spells/selfRes.ts; exported by tools/character-data.ts. Rank 7 only: the kit's.
 */
export const SELF_RES: Readonly<Record<number, number>> = { 47883: 47882 };
/**
 * Reincarnation (17 Dec 2026, the shamans' full kits): GetResurrectionSpellId's prio 1 (P l.12998–13000), when no aura gave one: the shaman
 * knows the passive 20608, Reincarnation 21169 is off cooldown, and he holds the Glyph of Renewed Life 58059 or carries an Ankh 17030.
 * Exported by tools/character-data.ts; read by spells/selfRes.ts.
 */
export const REINCARNATION = { passive: 20608, spell: 21169, glyph: 58059, ankh: 17030 } as const;

/**
 * Spirit of Redemption (the Holy Priest, 17 Dec 2026): Unit::Kill (U l.13786–13823) has a priest player holding the talent 20711's DUMMY
 * cast 27827 at itself instead of dying; 27827's form (FORM_SPIRITOFREDEMPTION) casts 27792 and 27795 (HandleShapeshiftBoosts SAE
 * l.1425–1428); its SPIRIT_OF_REDEMPTION aura casts the damage immunity 62371 (HandleSpiritOfRedemption SAE l.1914–1918). Exported by
 * tools/character-data.ts; read by spells/spiritOfRedemption.ts.
 */
export const SPIRIT_OF_REDEMPTION = { talent: 20711, spell: 27827, form: [27792, 27795], immunity: 62371 } as const;
