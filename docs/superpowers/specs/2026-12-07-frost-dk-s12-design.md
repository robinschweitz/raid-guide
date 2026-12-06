# Real characters, stage S12: the Frost Death Knight (design)

Owner: every class is to be really playable on the spell runner. Done: the Fire Mage (S1), the Blood DK (S2), the Restoration
Druid (S3), the raid buffs (S5), the Protection Paladin (S6); the Discipline Priest (S7) is being built on main. S12 is the Frost
Death Knight Kalexand, the default raid's melee damage dealer (raid.ts l.39, `deathknight:melee`, premade 1, self buff Blood Presence
48266). Today he is a model bot (models.ts `melee`: 5000 damage per second). S2 is the pattern, because he shares the class, the runes
and much of the code with Valdris; S6 is the pattern for depth. S2 named him "S4's Frost DK" and deferred him; S4 never ran, so its
open items (Obliterate, Glacier Rot, Blood-Caked Strike, presence switches, the pets) land here or are named out below. Design
questions are settled with Fable, not the owner. The owner is not interrupted.

**As reviewed: approved by Fable after corrections (6 Dec 2026),** except the rotation (S12c1's "The rotation" and "The rotation's
guide"), which Q6 leaves unapproved until the guide is read and brought back to Fable. Fable answered the nine questions and gave four
corrections; both are applied below and marked [Fable, 6 Dec 2026, Qn] or [Fable, 6 Dec 2026, correction n]. The answers are collected at
the end. Fable verified in the source: P l.14202 and Gear.ts l.60 (16: 50046, 17: 50046); Glacier Rot at U l.10126–10131; the off-hand
doubling under isPhysical at SE l.3809–3823; Threat of Thassarian's GetSpellWithRank, and that 66216 is absent from the base
spell_ranks.sql. Fable did not check the spell_proc rows, the item scripts, the DBC values or mod-playerbots' list. Our own choices are
marked "ours"; models and guesses are marked [I].

**Kalexand is the next melee class** [Fable, 6 Dec 2026, correction 1]. The charmed-runners stage
(docs/superpowers/specs/2026-12-07-charmed-runners-design.md) comes before the next melee class goes on the runner in a fight. S12a and
S12b may run before it; S12c1 comes after it.

**Every spell_proc row is cited in its final state,** after the base file and all updates (SP updates are applied in name order; a later
UPDATE or DELETE wins), as S7 does. A spell without a row gets SpellMgr's generated entry (SM l.2200–2328; data.ts procOf builds it).

Abbreviations, all under `.pb-build/src/server` unless named otherwise:
- DK = scripts/Spells/spell_dk.cpp; GEN = scripts/Spells/spell_generic.cpp; ITM = scripts/Spells/spell_item.cpp;
- S = game/Spells/Spell.cpp, SE = SpellEffects.cpp, SM = SpellMgr.cpp, SIC = SpellInfoCorrections.cpp, SAE = Auras/SpellAuraEffects.cpp;
- U = game/Entities/Unit/Unit.cpp, P = game/Entities/Player/Player.cpp, IT = game/Entities/Item/ItemTemplate.h;
- PB = .pb-build/modules/mod-playerbots/src;
- SP = .pb-build/data/sql (base/db_world, updates/db_world); "SP 2026_02_18_01" is updates/db_world/2026_02_18_01.sql.

Spell.dbc values below were read on 6 Dec 2026 from the client's enGB Spell.dbc (F:\Wow\wow_second) and from
`src/generated/characters.json` (tools/character-data.ts) where the spell is already exported. "Runes" is SpellRuneCost
[blood, unholy, frost, runic power gain × 10].

## Why

Kalexand is the default raid's only melee damage dealer and its last model DK. While he is a model, a fifth of the raid's damage is a
number per second with no runes, no procs and no position, and the human cannot play him. Frost is also the first dual-wielder on the
runner: the off hand's white swings, the off-hand strikes of Threat of Thassarian, the per-hand weapon enchant procs and the dual-wield
miss penalty are built in the engine (swing.ts, sheet.ts, melee.ts l.104–114) but no fight has used them. The new parts are generic:
every later dual-wielder (the Enhancement Shaman, the rogues, the Fury Warrior) and every weapon enchant (Berserking, Mongoose, the
other runeforges) reuses them.

## What S12 delivers

Kalexand deals damage with his real spells on S1's runner, as S1–S3 and S6 did, for both the bot and the human in the training page.
The new parts are:
- **Obliterate** and its off-hand strike, with Annihilation's disease consumption (SE l.3741–3757);
- **Threat of Thassarian:** the off-hand strikes of Plague Strike, Blood Strike, Frost Strike and Obliterate (DK l.2816–2884);
- **Frost Strike** and **Howling Blast**, with Killing Machine, Rime and Freezing Fog (charge procs that a spell mod consumes);
- **the Frost class scripts:** Merciless Combat, Tundra Stalker (U l.10072–10087, l.8343–8362) and Glacier Rot (U l.10126–10131,
  l.8525–8529), errors today;
- **the white-swing procs** of his Unholy talents: Necrosis (DK l.2599–2631) and Blood-Caked Blade (DK l.609–646);
- **weapon enchant procs** (Player::CastItemCombatSpell, P l.7430–7604): Rune of Razorice and Rune of the Fallen Crusader;
- **held percent auras in a fight:** MOD_TOTAL_STAT_PERCENTAGE 137 (Unbreakable Armor, Unholy Strength), MOD_RESISTANCE_PCT 101
  (Unbreakable Armor), physical MOD_DAMAGE_PERCENT_DONE 79 (Advantage, the T10 4P), and held crit and haste ratings
  (Deathbringer's Will);
- **Horn of Winter** as his cast, and Improved Icy Talons as his owned area aura.

All of it follows AzerothCore and is checked against the reference server. Kalexand's model goes. The buffs he gives as a model become his
real spells', without double count.

**Not in S12** (each with its reason; checkKit names them):
- **The pets: Raise Dead 46584, Army of the Dead 42650, Ghoul Frenzy, Death Pact 48743.** The owner deferred pets (S2 design, "Später").
  Glyph of Raise Dead 60200 is therefore inert; Ravenous Dead's ghoul effect (49572 e1) too. Its strength part (+3 %) is a sheet talent.
- **Presence switches** (Unholy Presence 48265, Frost Presence 48263 in the fight): Blood Presence stays the sheet's self buff, as
  Valdris's Frost Presence does (specs.ts SPECS; scripts/deathknight.ts l.169–183). No guide switches presence in a raid fight.
- **Chains of Ice 45524, Strangulate 47476, Anti-Magic Shell 48707, Death Grip, Dark Command, Rune Strike, Death Strike, Heart Strike,
  Blood Boil:** the guides' Frost rotation does not use them; Rune Strike needs a dodge or parry (no tank presence).
- **Hungering Cold, Deathchill, Lichborne, Chilblains:** not in his talents.

## The premade and the kit

**The premade** (`specs["deathknight:melee"]` in characters.json: "frost pve", premade 1), link `-32002350352203012300033101351-230200305003`:
- **Frost (51):** Improved Icy Touch 3/3 (51456), Runic Power Mastery 2/2 (50147), Black Ice 2/5 (49661), Nerves of Cold Steel 3/3 (50138),
  Icy Talons 5/5 (50887), Annihilation 3/3 (51473), Killing Machine 5/5 (51130), Chill of the Grave 2/2 (50115), Endless Winter 2/2
  (49657), Glacier Rot 3/3 (49791), Improved Icy Talons 1/1 (55610), Merciless Combat 2/2 (49538), Rime 3/3 (59057), Threat of Thassarian
  3/3 (66192), Blood of the North 3/3 (54637), Unbreakable Armor (51271), Frost Strike (49143), Guile of Gorefiend 3/3 (50191), Tundra
  Stalker 5/5 (50130), Howling Blast (49184).
- **Unholy (20):** Vicious Strikes 2/2 (51746), Virulence 3/3 (49568), Epidemic 2/2 (49562), Ravenous Dead 3/3 (49572), Necrosis 5/5
  (51465), Blood-Caked Blade 3/3 (49628). No Blood talents.
- **Glyphs:** Disease 63334 (built, S2a3), Raise Dead 60200 (inert, above), Obliterate 58671, Horn of Winter 58680 (+60 s), Pestilence 59309
  (+5 yd, built), Frost Strike 58647 (SPELLMOD_COST −80: 40 → 32 runic power).
- **Race:** Draenei (Looks.ts race 11 → RACIALS 28878 Heroic Presence +1 % hit).
- **Gear** (src/training/Gear.ts l.60, l.101): Scourgelord's Battlegear 897 (2P 70655, 4P 70656), PLATE, the Winding Sheet, two
  Quel'Delar, Cunning of the Shadows 50046; Lana'thel's Chain of Flagellation 50180, Ashen Band of Might 52569, Might of Blight 50414,
  Death's Verdict 47115 (equip 67702), Deathbringer's Will 50362 (equip 71519), Sigil of the Hanged Man 50459 (equip 71226).
- **Enchants** (enhancements.json `deathknight:melee`): main hand Rune of Razorice 3370 (ITEM_ENCHANTMENT_TYPE_COMBAT_SPELL 1: 50401
  amount 100, 51714 amount 100); off hand Rune of the Fallen Crusader 3368 (type 1: 53365, amount 0; spell_enchant_proc_data base l.72
  `(3368,0,2,0,0)`: PPM 2). sheet.ts reads enchant types 2, 3, 4 and 5 only (l.334, l.372, l.509, l.649); type 1 is silently dropped
  today. S12a1 makes an unread type an error first, after checking every premade [Fable, 6 Dec 2026, correction 2].

**The gear has a fault, fixed on main first** [Fable, 6 Dec 2026, Q1]. Quel'Delar, Cunning of the Shadows carries
ITEM_FLAG_UNIQUE_EQUIPPABLE (item_template base l.44220, Flags 524288 = 0x80000; IT l.166); P l.14202 refuses the second. It is also an
agility and armour-penetration sword, not a strength weapon. The reference character cannot wear the pair, so S12b cannot capture this
premade as it stands. **The prerequisite on main** (not an S12a step):
- Gear.ts's `deathknight:melee` main and off hand become the one-hand strength weapons of Wowhead's WotLK Classic Phase 4 Frost DK
  best-in-slot list, each in its lowest version in item_template, as Gear.ts does for the cloaks; Razorice and Fallen Crusader stay on
  the hands that guide names;
- a test: no premade wears a unique-equippable item (ITEM_FLAG_UNIQUE_EQUIPPABLE) twice;
- a declared golden step (Kalexand's model sheet changes), as its own commit on main after S7a2 is committed and before S7c1; frost-dk is
  then rebased onto it. Golden steps happen on one branch only.

**The kit** (`KITS["deathknight:melee"]`, each spell joining in its own task): Icy Touch 49909, Plague Strike 49921, Blood Strike 49930,
Obliterate 51425, Frost Strike 55268, Howling Blast 51411, Pestilence 50842, Blood Tap 45529, Empower Rune Weapon 47568, Unbreakable
Armor 51271, Horn of Winter 57623, Mind Freeze 47528 (the playbook's interrupt rule), Death and Decay 49938 (the guides' AoE). The
spells they trigger join the export: the off-hand strikes 66974 (Obliterate r4), 66962 (Frost Strike r6), 66979 (Blood Strike r6), 66216
(Plague Strike, below), 66953 (Death Strike r5, for ToT's map); Killing Machine 51124, Freezing Fog 59052, Icy Talons 58578, Chill of
the Grave's 50480, Necrosis 51460, Blood-Caked Strike 50463, Razor Frost 50401, Frost Vulnerability 51714, Unholy Strength 53365,
Advantage 70657, Indomitable 71227, Paragon 67708, Deathbringer's Will's 71484, 71491, 71492, Blood Presence's 63611.

**Missing exports** (tools/character-data.ts): the off-hand ranks above and their rank chains (spell_ranks base l.3512–3537); the item
enchant proc rows (spell_enchant_proc_data); every listed record; the 66216 record outside a chain.

## S12a: the engine and the kit

### The premade and the sheet against the reference first

As S6a and S7a did: a `deathknight-melee` sheet fixture (tests/fixtures/sheets) from the reference character's own sheet, before any spell.
It checks both hands (weaponOf, the off hand's 0.5 × Nerves of Cold Steel's MOD_OFFHAND_DAMAGE_PCT +25 %, sheet.ts l.662), expertise per
hand (Tundra Stalker's MOD_EXPERTISE 240 +5), hit (Nerves of Cold Steel +3 one-hand, Virulence's spell hit +3, Heroic Presence),
Improved Icy Talons' MOD_MELEE_RANGED_HASTE 192 +5 % on himself, Runic Power Mastery's 1300 maximum, the strength percent talents
(Ravenous Dead +3 %, Endless Winter +4 %: MOD_TOTAL_STAT_PERCENTAGE at the sheet, built), Black Ice (+4 % frost and shadow), Blood Presence
(aura 79 misc 127 +15 %, aura 118 0, aura 10 −20 % threat). It uses the weapons of the prerequisite on main [Fable, 6 Dec 2026, Q1].

### Obliterate and Annihilation

Obliterate 51425: family w1 0x20000, physical, melee class, 5 yd; e0 NORMALIZED_WEAPON_DMG 584, e1 WEAPON_PERCENT_DAMAGE 80, e2 DUMMY 25;
runes [0, 1, 1, 150]; GCD 1500. Today melee.ts l.831 throws.
- The disease bonus (SE l.3741–3757): the damage percent × (1 + e2 × GetDiseasesByCaster(caster, consume) / 200), 12.5 % per disease of
  this caster on the victim. The same call consumes them unless `roll_chance_i(Annihilation's e0)` (51473 DUMMY icon 2710, 100 at 3/3).
  **The roll draws at 100 too:** ours draws where AzerothCore draws, so the stream stays aligned with the reference. The T8 4P 64736 in
  the same block stays an error (not held).
- Glyph of Obliterate 58671: e0 ADD_FLAT_MODIFIER misc 12 (EFFECT2, here the weapon percent e1) +20, 80 → 100; e1 DUMMY −50 misc 3, which
  no source reads (grep of DK and SE: none) and stays inert.
- T10 2P 70655: ADD_PCT_MODIFIER +10 % on Obliterate and Scourge Strike (w1 0x8020000); its e1 is Heart Strike's.
- Annihilation's e1: crit +3 on Plague, Death, Blood, Heart, Frost Strike, Obliterate, Rune Strike, Scourge Strike (spell mod, built).
- Guile of Gorefiend: CRIT_DAMAGE_BONUS +45 % on Blood Strike, Howling Blast, Frost Strike, Obliterate (the spell mod after ×2, U
  l.1552–1578, built in melee.ts l.1034–1052).
- Rime's e0 +15 % crit on Icy Touch and Obliterate (ADD_FLAT misc 7, built as a spell mod).

### The off hand and Threat of Thassarian

Threat of Thassarian 66192: e0 DUMMY 100. spell_proc −65661 final (SP 2026_02_25_05 l.6–8): ProcFlags 0x10 (done melee-class spell),
SpellTypeMask 0, phase 2 (hit), HitMask 0x477 so it also fires on the main-hand strike's miss, dodge or parry; Chance 100.
spell_dk_threat_of_thassarian (DK l.2816–2884):
- `roll_chance_i(amount)` first (draws at 100), then `haveOffhandWeapon`;
- the spell by family flag: Plague Strike 0x1 → 66216, Death Strike 0x10 → 66188, Blood Strike 0x400000 → 66215, Frost Strike w1 0x4 →
  66196, Obliterate w1 0x20000 → 66198, Rune Strike w1 0x20000000 → 66217;
- then GetSpellWithRank(id, rank of the proc's spell) (SM l.645–655) through the chains of spell_ranks base l.3512–3537: 66188 → 66953
  (r5), 66196 → 66962 (r6), 66198 → 66974 (r4), 66215 → 66979 (r6);
- cast triggered at the victim.

**The Plague Strike quirk** [Fable, 6 Dec 2026, Q4]: Plague Strike's off-hand chain starts at 59133 (… 66992 r6), and 66216 is in no chain, so
GetSpellWithRank(66216, 6) answers 66216 itself (rank 1, base 62). AzerothCore as written casts rank 1 for rank-6 Plague Strike. We follow it (rank 1), name it in the code, and open it against Rising Gods.

The off-hand strikes carry SPELL_ATTR3_REQ_OFFHAND (66974 attr3 0x1040000), so they hit with OFF_ATTACK (melee.ts attackTypeOf, built):
- 66974 Obliterate OH: e0 NORMALIZED 292 (half), the same 80 %, no runes, range 100;
- 66962 Frost Strike OH: e0 NORMALIZED 125, e1 55 %.
- **The off-hand doubling is physical only** (SE l.3809–3823): `if (isPhysical && …)` doubles a DK's off-hand fixed bonus; a non-physical
  spell also gets no TOTAL_PCT (CalculateDamage(attType, normalized, addTotalPct = isPhysical)). So Obliterate OH's 292 becomes 584 and
  Frost Strike OH keeps 125. melee.ts l.851 must check the school (today it doubles unconditionally) [I: no off-hand spell has met it].

### Frost Strike

Frost Strike 55268 (rank 6): family w1 0x4, frost school, melee class; e0 NORMALIZED 250, e1 55 %; 40 runic power (32 with the glyph,
SPELLMOD_COST, built for runic power by the S2 cost path).
- A frost-school melee-class spell: the melee hit table (MeleeSpellHitResult), melee-class crit (U l.1552), the weapon's damage without the
  physical TOTAL_PCT (above); armour does not apply (not physical); frost resistance applies [I: bosses have none].
- SIC l.898–902 sets SPELL_ATTR3_COMPLETELY_BLOCKED on it; moot, because MeleeSpellHitResult's block needs !CU_DIRECT_DAMAGE (U l.3393)
  and CalculateSpellDamageTaken blocks only physical (U l.1545–1550).
- Blood of the North's e1 +10 % on Blood Strike and Frost Strike (ADD_PCT, built as a spell mod).

### Howling Blast, Rime and Freezing Fog

Howling Blast 51411 (rank 4): family w1 0x2, frost, magic class, 20 yd; e0 DUMMY 150 (no handler in AzerothCore: inert), e1
SCHOOL_DAMAGE 518 + 45 at TARGET_DEST_TARGET_ENEMY 53 / TARGET_UNIT_DEST_AREA_ENEMY 16, radius 10 yd; runes [0, 1, 1, 150]; 8 s cooldown,
category 1248. spell_bonus_data 0.2 (SP base l.1027). Area enemies at the target's place: area.ts (Death and Decay, Blood Boil) [I: the
first DEST_TARGET_ENEMY area; check its target-place handling]. Marrowgar's Bone Spikes and Deathwhisper's adds are enemies in its
radius.

**Rime** 59057: e0 ADD_FLAT crit +15 on Icy Touch and Obliterate; e1 PROC_TRIGGER_SPELL 59052; DBC procFlags 0x11110, chance 15.
- spell_proc −49188 final (SP 2026_03_07_02 l.3–5): family 15, w1 0x20000, phase 2, SpellTypeMask 0: "only proc from Obliterate".
- spell_dk_rime (DK l.2726–2756): on effect 1's proc, RemoveSpellCooldown of every Howling Blast rank.
- spell_gen_no_offhand_proc (spell_script_names base l.91–92; GEN l.815–830): an off-hand attack does not proc it, so Obliterate's
  off-hand strike never procs Rime.

**Freezing Fog** 59052: ADD_PCT_MODIFIER misc 14 (COST) −100 % on Howling Blast; procFlags 0x10000; 1 charge; 15 s. No spell_proc row:
the generated entry (SM l.2200–2328: phase hit, PROC_ATTR_REQ_SPELLMOD from charges plus a modifier aura, l.2297–2308; charges l.2324),
data.ts procOf, built. SPELLMOD_COST applies to rune costs (S l.5640–5642, l.5684–5686; runes.ts l.142–145, built). A free Howling Blast
still gives its 15 runic power [I: S l.5540's energize reads the record; check].

### Killing Machine

Killing Machine 51130: PROC_TRIGGER_SPELL 51124; DBC procFlags 0x4 (white swing); spell_proc PPM 5 (base l.599–604, ranks 51123–51130).
spell_gen_no_offhand_proc on −51123 (base l.78; GEN l.815–830): off-hand swings do not proc it. The PPM uses the main hand's attack time
(GetPPMProcChance; procs.ts ppmChance by hand, l.268, built).

The buff 51124: ADD_FLAT_MODIFIER misc 7 (crit) +100, 30 s, ProcCharges 1 (SIC l.261–277). spell_dk_killing_machine's
DoEffectCalcSpellMod (DK l.2758–2776) sets the mod's mask to flag96(2, 6, 0): Icy Touch, Frost Strike, Howling Blast. Its spell_proc row
final: base l.600, deleted by SP 2026_02_18_01 l.13, inserted at l.24, updated at l.1570: SpellTypeMask 1, phase 4 (finish),
Attributes 8 (REQ_SPELLMOD), ProcFlags 0x10010, 1 charge. It is consumed by the spell whose crit it changed (procs.ts l.291).
- hooks.ts has no DoEffectCalcSpellMod hook: S12a adds one (the spell mod's mask from a script), not a special case in mods.ts.
- Frost Strike's off-hand strike 66962 is the same family flag: it reads the mod too, if it is still there at its cast (it is cast
  inside the main strike's hit, before the finish phase that consumes the charge) [I: checked in S12b's capture].

### The other procs and talents

- **Icy Talons** 50887 → 58578 (MOD_MELEE_HASTE +20 %, 20 s): built in S2a2 (spell_proc −50880, SP 2026_02_18_01 l.1399).
- **Improved Icy Talons** 55610: e0 APPLY_AREA_AURA_RAID MOD_MELEE_HASTE +20 %, 100 yd; spell_group 1020 (base l.335) inside 1022
  (l.338) with Windfury. S5 made it a provision; on the runner it becomes his owned area aura (areaAura.ts) in S12c1. swing.ts l.113
  throws for a held haste aura in an exclusive same-effect group: the received area aura is the sheet's (S5a3), not held; checked.
- **Chill of the Grave** 50115: aura 231 → 50480 (energize 5 runic power) on Icy Touch, Chains of Ice, Howling Blast, Obliterate
  (spell_proc −49149, base l.113, SP 2026_02_18_01 l.535). Aura 231 built (S2).
- **Blood of the North** 54637: e0 PERIODIC_DUMMY 226 (icon 3041), spell_proc −54639 (base l.69; SP 2026_02_18_01 l.88, l.1389: cooldown
  100 ms, phase 2, Blood Strike 0x400000 and Pestilence w1 0x10000). spell_dk_death_rune (DK l.2653–2724): a blood rune that just went
  on cooldown becomes a death rune. Built for Valdris's Death Rune Mastery; the icon path differs (non-2622): its test is S12a's.
- **Merciless Combat** 49538: OVERRIDE_CLASS_SCRIPTS 7277, 12 %, below 35 % health: melee (U l.10072–10079, `!HealthAbovePct(35)`) and
  spell (U l.8343–8362, only Icy Touch w0 0x2 and Howling Blast w1 0x2).
- **Tundra Stalker** 50130: class script 7277 at 15 % when the victim holds Frost Fever 55095 of any caster (U l.10080–10087,
  `victim->HasAura(55095)`); e1 expertise +5 (sheet). melee.ts DONE_SCRIPTS_NOT_BUILT (l.432) loses 7277.
- **Glacier Rot** 49791: DUMMY icon 196, 20 % on Icy Touch, Howling Blast and Frost Strike when the victim has this caster's diseases
  (GetDiseasesByCaster(owner) > 0): melee U l.10126–10131, spell U l.8525–8529. Errors today at melee.ts l.466–467 (its comment cites
  l.10112–10119, stale) and damage.ts l.171. The S12a1 task that removes the melee.ts error also fixes that citation [Fable, 6 Dec 2026,
  correction 3].
- **Improved Icy Touch** 51456: e0 DUMMY 15 (U l.8519–8524, built); e1, e2 −6 on Frost Fever's two slows (built, S5).
- **Necrosis** 51465: 20 % of a white swing's damage as 51460 (shadow) (spell_proc −51459, base l.103, SP 2026_02_18_01 l.74, ProcFlags
  4; spell_dk_necrosis DK l.2599–2631). Both hands.
- **Blood-Caked Blade** 49628: 30 % on white swings (spell_proc −49219, base l.107, SP 2026_02_18_01 l.534); spell_dk_blood_caked_blade
  (DK l.609–646) casts 50463 (WEAPON_PERCENT 25, +12.5 % per disease, SE l.3759–3763; SIC l.856–860 SUPPRESS_CASTER_PROCS). The script's
  Shadowmourne branch draws `roll_chance_i(75)` on every proc: ours draws it too. melee.ts l.832's error goes.
- **Unbreakable Armor** 51271: e0 MOD_RESISTANCE_PCT 101 misc 1 +25 % (armour), e1 MOD_TOTAL_STAT_PERCENTAGE 137 +20 % strength; 1 frost
  rune, 10 runic power, 60 s, 20 s. Held 101 and 137 are not built in a fight (held.ts folds MOD_STAT, block, dodge, parry and block value
  only): S12a builds both, with the attack power and armour they move. Frost Presence's 61261 (S4's) would reuse 137.
- **Horn of Winter** 57623: MOD_STAT +155 strength and agility, raid 30 yd, 2 min (3 min with the glyph); category 1253, 20 s; 10 runic
  power. SIC l.846–851 sets e1's TargetA 0; TargetB 56 still selects the raid (S5b). Cast through cast.ts's raid targets [I: built for
  Stalorent's prayers in S7a2 on main; check after the merge].
- **Empower Rune Weapon, Blood Tap, Pestilence, Icy Touch, Plague Strike, Blood Strike, Mind Freeze, Death and Decay:** built (S2).
- **Vicious Strikes, Virulence, Epidemic, Black Ice, Endless Winter, Runic Power Mastery:** spell mods and sheet auras, built.

### Weapon enchants (Player::CastItemCombatSpell)

P l.7430–7604, called from U l.2140 (a white swing) and S l.2971 / l.2994 (a melee- or ranged-class spell, with and without damage,
for a player, unless SPELL_ATTR0_CANCELS_AUTO_ATTACK_COMBAT or SPELL_ATTR4_SUPPRESS_WEAPON_PROCS; without damage only on a normal
or critical hit): the hand's item's enchants, main-hand on BASE_ATTACK, off-hand on
OFF_ATTACK. A type-1 enchant's chance is its amount, or the PPM of spell_enchant_proc_data by the hand's attack time (GetPPMProcChance),
then SPELLMOD_CHANCE_OF_SUCCESS; the cast is TRIGGERED_FULL_MASK & ~IGNORE_SPELL_AND_CATEGORY_CD at the holder for a positive spell, else
at the target. Built generally for type-1 enchants [Fable, 6 Dec 2026, Q3], in procs.ts beside the aura procs. A weapon's own
chance-on-hit spell (the item's ITEM_SPELLTRIGGER_CHANCE_ON_HIT, the same function) stays an error until a premade wears one:
- **Rune of Razorice** (main hand): 50401 Razor Frost (WEAPON_PERCENT 2 %, frost, triggered) and 51714 Frost Vulnerability (aura 271
  MOD_DAMAGE_FROM_CASTER +2 % frost per stack, 5 stacks, 20 s, the DK's class mask; damage.ts l.313, built), each at chance 100 (P l.7570).
- **Rune of the Fallen Crusader** (off hand): 53365 Unholy Strength (137 +15 % strength, HEAL_PCT 3 %, 15 s), PPM 2; its script
  spell_dk_rune_of_the_fallen_crusader (DK l.570–587, spell_script_names base l.1566) re-rolls the heal's crit with his crit chance.
- sheet.ts keeps reading types 2–5; type 1 goes to the fight's proc table.

### The items

- **T10 4P** 70656: PROC_TRIGGER 70657; DBC procFlags 0x15550; spell_proc base l.856, SP 2026_02_18_01 l.1351 (phase 1, cast).
  spell_dk_advantage_t10_4p (DK l.1010–1042): only when every rune's cooldown is non-zero. TakePower (S l.4072, runes l.5540) runs before
  the cast-phase procs (S l.4144), so the spell's own runes count as spent. Advantage 70657: MOD_DAMAGE_PERCENT_DONE 79 misc 127 +3 %,
  15 s. The held physical 79 errors today (melee.ts checkHeldMeleeStats l.763): S12a builds it (UpdateDamagePctDoneMods U l.11808–11844).
- **Sigil of the Hanged Man** 71226 → Indomitable 71227: MOD_STAT strength +73, 3 stacks, 15 s, on Obliterate, Scourge Strike, Death
  Strike (spell_proc base l.888, SP 2026_02_18_01 l.1047). Held MOD_STAT is built.
- **Death's Verdict** 67702 (spell_item_death_choice, ITM l.4579–4620): 67708 Paragon (MOD_STAT strength +450) when strength > agility;
  spell_proc SP 2026_02_18_01 l.1018 and l.1660 (cooldown 45 s, SchoolMask 1).
- **Deathbringer's Will** 71519 (ITM l.5296–5339): one of 71484 Strength of the Taunka (strength +600), 71491 Aim of the Iron Dwarves
  (crit rating +600), 71492 Speed of the Vrykul (haste rating +600) by SelectRandomContainerElement; cooldown 105 s (SP 2026_02_18_01
  l.252). Held crit and haste ratings are new: crit into the melee crit chance, haste into both hands' timers (swing.ts l.165, the sheet's
  haste moving). The pick draws from the run's seeded stream where AzerothCore draws (after the proc roll); its three outcomes are
  compared only as coarse statistics [Fable, 6 Dec 2026, Q7].

### The shared engine files S12a changes

The Discipline Priest's branch (S7a2, main) changes the same core files in parallel: cast.ts, auras.ts, castable.ts, damage.ts, data.ts,
dispel.ts, friendly.ts, heal.ts, hooks.ts, mods.ts, procs.ts, runner.ts, scripts/casts.ts, specificMods.ts, state.ts, types.ts,
character/held.ts, character/specs.ts, tools/character-data.ts. S12a merges main before each plan and keeps its changes in small,
separate functions. The files S12a touches:
- **src/engine/spells/melee.ts:** Obliterate and Blood-Caked Strike in weaponEffectDamage (l.785–865), the physical-only off-hand doubling
  (l.851), class script 7277 and Glacier Rot (l.432, l.464–467), checkHeldMeleeStats (l.763) for 79, 101, 137 and the ratings;
- **src/engine/spells/damage.ts:** Glacier Rot (l.153–171) and Merciless Combat's spell path;
- **src/engine/spells/procs.ts:** the weapon enchant procs, Threat of Thassarian's HitMask on a main-hand miss, the T10 4P check;
- **src/engine/spells/hooks.ts and mods.ts:** the DoEffectCalcSpellMod hook (Killing Machine's mask);
- **src/engine/spells/cast.ts:** the off-hand strikes cast inside a hit, Howling Blast's area at the target;
- **src/engine/spells/castable.ts, auras.ts, state.ts, types.ts:** the new held auras' state and Rime's cooldown removal;
- **src/engine/spells/runes.ts:** only if Freezing Fog's free cast shows a gap;
- **src/engine/spells/area.ts:** TARGET_DEST_TARGET_ENEMY with TARGET_UNIT_DEST_AREA_ENEMY, if not built;
- **src/engine/spells/swing.ts:** held haste ratings on both hands;
- **src/engine/spells/runner.ts:** checkKit's lists and the "Not in S12" names;
- **src/engine/spells/scripts/deathknight.ts:** killing_machine, rime, threat_of_thassarian, necrosis, blood_caked_blade,
  rune_of_the_fallen_crusader, advantage_t10_4p, and the death_rune icon path;
- **src/engine/spells/scripts/generic.ts:** spell_gen_no_offhand_proc;
- **src/engine/spells/scripts/items.ts:** spell_item_death_choice, Deathbringer's Will;
- **src/engine/character/held.ts:** 101, 137, physical 79, crit and haste ratings;
- **src/engine/character/sheet.ts:** an unread enchant type is an error; type 1 to the proc table;
- **src/engine/character/specs.ts:** KITS and ROTATION_SPELLS `deathknight:melee`, MELEE_SPECS (S12c1), HUMAN_SPECS (S12c2);
- **src/engine/character/providers.ts and src/engine/raidBuffs.ts:** Horn of Winter and Improved Icy Talons (S12c1);
- **tools/character-data.ts:** the exports above;
- **src/training/Gear.ts:** not on the branch: the weapons are the prerequisite on main [Fable, 6 Dec 2026, Q1].

### S12a is two plans

[Fable, 6 Dec 2026, Q2: yes, as proposed.] Each ends with its tests passing, golden identical, and a commit by the controller, and is
merged into main as soon as it is checked (the parallel branch rules below). Implementers never commit.

**S12a1** (plan `docs/superpowers/plans/2026-12-07-frost-dk-s12a1.md`), on the rebased branch (the weapons are already main's):
1. the exports, the sheet fixture against the reference character; then **every premade's enchants checked** for type 1 and other types
   sheet.ts does not read (Valdris's and Durgur's included). If none is held by a runner already in the fights, an unread type becomes an
   error. If one is, building it changes golden: that is a declared step on main, put to Fable first, and S12a1 stops there
   [Fable, 6 Dec 2026, correction 2];
2. Obliterate with Annihilation, the glyph and the T10 2P; Blood Strike, Icy Touch and Plague Strike with the Frost talents
   (Merciless Combat, Tundra Stalker, Glacier Rot; with melee.ts's stale Glacier Rot citation fixed, correction 3);
3. the off-hand strikes and Threat of Thassarian (the physical-only doubling; the Plague Strike quirk);
4. Frost Strike; Howling Blast; Killing Machine with the DoEffectCalcSpellMod hook; Rime and Freezing Fog; Chill of the Grave;
5. Blood of the North's death runes; Pestilence and Horn of Winter in the lab. **Detailed after S7a2 is committed:** Horn of Winter
   goes through cast.ts's raid targets, which S7a2 builds [Fable, 6 Dec 2026, correction 4].

**S12a2** (plan `-s12a2.md`):
6. the white-swing procs: Necrosis, Blood-Caked Blade (both hands, the off-hand exclusions);
7. weapon enchant procs: Razorice and Fallen Crusader;
8. held 101 and 137: Unbreakable Armor, Unholy Strength;
9. the items: T10 4P with Advantage (held 79), the sigil, Death's Verdict, Deathbringer's Will (held ratings);
10. the full premade with and without the ICC buffs; every guess marked [I].

**Golden stays identical through all of S12a.** Kalexand is a model in every fight until S12c1. Checked per step: no runner holds a
Frost talent, a type-1 enchant, a dual wield or a held 79/101/137; Valdris's Icy Touch and Frost Fever do not meet the new class scripts
(he has no Merciless Combat, Tundra Stalker or Glacier Rot). The weapons' golden step is main's, before the branch is rebased
[Fable, 6 Dec 2026, Q1]; a type-1 enchant held by a fighting runner is main's too (step 1, correction 2). frost-dk never writes golden.

## S12b: parity with the reference server (designed only)

This follows S2b and S6b. A DK with Kalexand's race, premade and gear runs on the AzerothCore reference server, and his packets are captured
(tools/agent.ts, the decoders of tools/parity-spells-decode.ts, a new tools/parity-frostdk.ts). The owner's rule holds: statistics are
coarse checks only. The sheet was checked in S12a.

**The captures,** about 12–20 minutes each:
1. **The dummy:** white swings of both hands; the full rotation (Icy Touch, Plague Strike, Obliterate, Blood Strike, Frost Strike, Howling
   Blast, Pestilence, Horn of Winter, Unbreakable Armor, Blood Tap, Empower Rune Weapon): Killing Machine, Rime and Freezing Fog, Threat
   of Thassarian (with the main hand missed, dodged or parried from the front), Necrosis, Blood-Caked Blade, Razorice stacks, Fallen
   Crusader, Chill of the Grave, Blood of the North's death runes, Advantage when all runes are down, the trinkets and the sigil.
2. **Below 35 %:** an NPC brought down with `.damage` (Merciless Combat on Obliterate, Frost Strike, Icy Touch, Howling Blast).
3. **Diseases:** Tundra Stalker with and without Frost Fever, with another DK's Frost Fever (a second character), Glacier Rot with only the
   other DK's diseases (it must not apply), Annihilation's 12.5 % per disease.
4. **Howling Blast's area:** three NPCs from `.npc add temp`, at and around the target.

**Exact comparisons:** every strike's damage of both hands (the off-hand fixed bonus doubled for Obliterate, not for Frost Strike), the
disease bonus, Glyph of Obliterate, T10 2P, Guile of Gorefiend's crit damage, Frost Vulnerability per stack, Necrosis's 20 %, Blood-Caked
Strike's disease bonus, Unholy Strength's strength and heal, Unbreakable Armor's armour and strength, the runic power of every spell (Chill of
the Grave, Freezing Fog's free Howling Blast, Glyph of Frost Strike's 32), each rune's conversion and cooldown, the Plague Strike off-hand
rank, the cooldowns (Howling Blast reset by Rime, UA 60 s, the trinkets 45 s and 105 s), Advantage's runes-down condition, threat
(Blood Presence −20 %).

**Coarse statistics only** (4.5 σ bands, n recorded): Killing Machine at PPM 5 on the main hand only; Rime 15 % on Obliterate only; Threat of
Thassarian 100 %; Necrosis and Blood-Caked Blade 30 %; Fallen Crusader PPM 2 by the off hand; Deathbringer's Will's three buffs a third each;
the dual-wield miss rate (+19 on white swings, U l.14960–14963).

**Deliberate engine errors must fail the tests.** `tools/parity-mutants.ts --suite frostdk` holds them, for example:
- Obliterate consuming the diseases with Annihilation 3/3;
- the off-hand fixed bonus doubled for Frost Strike;
- Killing Machine proccing from the off hand;
- Threat of Thassarian not firing on a main-hand miss;
- Glacier Rot from another caster's diseases;
- Merciless Combat at 40 %;
- the Plague Strike off-hand strike at rank 6;
- Rime proccing from Icy Touch;
- Killing Machine's charge not consumed by Frost Strike.

## S12c1: Kalexand on the runner, and the fights

**On main, after S7c1 and after the charmed-runners stage** [Fable, 6 Dec 2026, correction 1; the parallel branch rules].

**His charm-table row** [Fable, 6 Dec 2026, correction 1]: a task of S12c1, before he fights. The charmed-runners stage exports
`charmSpells` per premade (tools/character-data.ts, following Player::PrepareCharmAISpells, P l.15893–16004). Kalexand's row is computed
from his premade's known spells and checked by that stage's hand-count test. Expected [I, to be computed by the tool]: the instant and
high-damage slots from his SCHOOL_DAMAGE spells (Icy Touch, Death Coil, Howling Blast's e1), probably no DoT slot (Frost Fever and Blood
Plague are triggered auras, not known spells), no stun, root or fear slot (Chains of Ice is a slow; Hungering Cold is not taken), no
charge or fast-run slot. Every slot's spell climbs its rank chain to the highest known rank; the row's spells outside his kit are
named, as that stage requires.

**Kalexand on the runner:**
- `server/rotations/frost-dk.json` and ROTATION_SPELLS `"deathknight:melee"`; MELEE_SPECS takes him (swing.ts's gating);
- `enableCasters` takes him, and his model goes (models.ts `melee` stays for other model melee);
- his place: the playbook's melee slot, as the owner's playbooks set it (never edited here). If it stands in front of the boss, the boss
  parries and its parry haste shortens the tank's swing gaps (melee.ts parryHaste). S12c1 reports whether he stands behind the boss;
  playbook edits wait for the owner [Fable, 6 Dec 2026, Q8];
- the threat hold: the playbook's `threatHold` applies to him as to every damage dealer (threatHold.ts); Blood Presence's −20 % counts.

**The provisions of S5, moved onto real spells** [Fable, 6 Dec 2026, Q5]:
- Horn of Winter joins his kit, so its provision is his casts (raidBuffs.ts raidProvisions skips a cast provision whose `via` the kit
  holds); Valdris's FIXED_SHARE 57623 (providers.ts l.144) goes, so the raid has one source. The pull: his sheet holds it (as Valdris's
  does today), his rotation renews it. A test pins exactly one 57623 source in the default raid;
- Improved Icy Talons becomes his owned area aura (areaAura.ts), not a provision; the no-double-count test as in S5a3;
- Frost Fever from two DKs: spell_group 1059 (base l.404), rule 3 (spell_group_stack_rules l.69): both stay, the highest slow counts
  (stacking.ts, built); Tundra Stalker reads either; Glacier Rot only his own.

**The rotation** (the guide below; thresholds marked "ours"). **Not approved** [Fable, 6 Dec 2026, Q6]: the guide is unread, so this
list is a draft; S12c1 reads the guide in full and brings the rotation back to Fable before it is built.
1. Horn of Winter when missing, or as a runic power filler when no rune is ready;
2. Icy Touch and Plague Strike when his own diseases are missing or end within the next global cooldown (ours: 1.5 s);
3. Pestilence to renew both diseases with the glyph (and on two or more targets);
4. Howling Blast when Rime's Freezing Fog is up;
5. Obliterate whenever its runes allow (death runes included);
6. Blood Strike with the blood runes (death runes through Blood of the North);
7. Frost Strike with Killing Machine, or at the runic power cap (ours: 100 of 130 after the glyph), else between rune strikes;
8. Unbreakable Armor on cooldown with Blood Tap; Empower Rune Weapon when all runes are down (with the trinkets);
9. AoE (three or more targets in 10 yd, ours): Pestilence, Death and Decay, Howling Blast.

**The declared golden step:** golden's Marrowgar runs change once, when Kalexand leaves the model. Its sims (10N, 10H, 25N; Deathwhisper
10H) are run and recorded with his damage per second against the model's 5000 [I].

**No class in the lab:** the S12a lab tests do not move into the fights; the fights only run the kit.

## S12c2: the human's Frost Death Knight

- HUMAN_SPECS takes `deathknight:melee`;
- his bar on the defaultbindings keys (as S2c's), with the kit's spells; the runes and runic power frame (built, S2c); Killing Machine and
  Freezing Fog as buff icons, Frost Vulnerability on the target frame;
- targeting and the auto attack: S2c's (Wow.exe's tab targeting, built);
- GlobalStrings error texts for runes, runic power and range (as S2c);
- browser checks in deDE, then enGB; `node tools/check-text.ts`.

## The rotation's guide

**Guide to be read in full in the Browser pane at S12c1's start.** The sources found on 6 Dec 2026:
- Wowhead, "Frost Death Knight DPS Rotation, Cooldowns, and Abilities – Wrath of the Lich King Classic", by Deance, last updated
  19 Sep 2022 (patch 3.4.3), https://www.wowhead.com/wotlk/guide/classes/death-knight/frost/dps-rotation-cooldowns-abilities-pve
  (the fetch returned only the page shell: to be read);
- Icy Veins, "Frost Death Knight DPS Rotation, Cooldowns, and Abilities (WotLK)",
  https://icy-veins.com/wotlk-classic/frost-death-knight-dps-pve-rotation-cooldowns-abilities (HTTP 403 to the fetch: to be read);
- Warcraft Tavern, "PvE Frost Death Knight Rotation & Cooldowns", by Nevermore, no date shown,
  https://www.warcrafttavern.com/wotlk/guides/pve-frost-death-knight-rotation-cooldowns/ (read in part, 6 Dec 2026).

What the read parts say (a paraphrase): open with Horn of Winter, Blood Tap and Unbreakable Armor, Icy Touch, Plague Strike, Blood Strike,
Obliterate; Obliterate whenever runes allow; Blood Strike or Pestilence to turn blood runes into death runes, Pestilence renewing the
diseases with the glyph; Frost Strike between rune strikes, without capping runic power; Howling Blast only on Rime; Unbreakable Armor on
cooldown; Empower Rune Weapon early, with the trinkets; Horn of Winter for runic power when runes are down; Raise Dead optional; AoE
with Pestilence, Death and Decay and Howling Blast.

**Deviations:** no Raise Dead, no Army of the Dead, no Death Pact, Glyph of Raise Dead inert (pets out); no presence switch, Blood
Presence stays the sheet's self buff [Fable, 6 Dec 2026, Q9]. Killing Machine's spender is open until the guide is read in full and
brought back to Fable [Fable, 6 Dec 2026, Q6].

**mod-playerbots' Frost list, for comparison** (PB Ai/Class/Dk/Strategy/FrostDKStrategy.cpp l.89–164): by default Obliterate (+0.7),
Frost Strike (+0.4), Horn of Winter (+0.1), melee; triggers: Unbreakable Armor (+0.6, after Blood Tap), Howling Blast on Freezing Fog
(+0.5), Blood Strike on a high blood rune (+0.2), Icy Touch and Plague Strike when missing (high + 2), Army of the Dead (high + 6, out
here), Howling Blast at medium AoE (high + 4); every strike wants Blood Presence first. It names no Killing Machine spender.

## Parallel branch rules [Fable, 6 Dec 2026]

- Only S12a1, S12a2 and S12b run on frost-dk. Each S12a part ends golden-identical and is merged into main as soon as it is checked; the
  branch is short-lived.
- S12c1 and S12c2 run on main, serially, after S7c1 and after the charmed-runners stage.
- frost-dk never runs `golden --write`; golden is written on main only.
- The reference server is shared state. Captures, reference characters and playerbots.conf changes are serialized and restored.
- The append-hot files (NIGHT-REPORT.md, BROWSER-TEXT.md, runner.ts's open-points header) are not edited on the branch. The branch's
  report goes to docs/night-report-frost-dk.md until the merge.
- The worktree generates its own src/generated/. Browser checks run one worktree at a time.
- The order: S7a2 commit, the weapons fix on main, S12a1 on the branch alongside S7b and S7c1, merge, S12a2, merge, S12b, charmed
  runners, S12c1.

## Build order

0. **On main:** the weapons fix with its unique-equip test and its declared golden step, after S7a2's commit [Fable, 6 Dec 2026, Q1];
   frost-dk is rebased onto it.
1. **S12a1 and S12a2 (frost-dk):** the ten steps above, in two plans. Each ends tested, with golden identical; the controller commits it
   and it is merged into main once checked. S12a1 step 5 is detailed after S7a2 (correction 4).
2. **S12b (frost-dk):** the decoders for the off-hand strikes, the rune conversions and the enchant procs; the four captures, serialized on
   the shared reference server; the exact and coarse comparisons; the `frostdk` mutants.
3. **Charmed runners (main):** the stage before the next melee class [Fable, 6 Dec 2026, correction 1].
4. **S12c1 (main, after S7c1 and the charmed runners):** his charm-table row; the guide read in full and the rotation brought back to
   Fable (Q6); Kalexand on the runner; the provisions (Horn of Winter with the one-source test, Improved Icy Talons, two Frost Fevers);
   the declared golden step and the sims.
5. **S12c2 (main):** the human's Frost DK, the HUD, the browser.

## Fable's answers (6 Dec 2026)

1. **The weapons** [Q1]: fix it, but on main, not on frost-dk. It is a Gear.ts change with a declared golden step, and golden steps happen
   on one branch only. It is its own commit after S7a2 is committed and before S7c1; then frost-dk is rebased. The source is as
   recommended: the guide's best-in-slot one-hand strength weapons, lowest version. A test checks that no premade wears a
   unique-equippable item twice. It is a prerequisite on main, not an S12a step.
2. **The S12a split** [Q2]: yes, S12a1 and S12a2 as proposed.
3. **Weapon enchant procs** [Q3]: build CastItemCombatSpell generally for type-1 enchants. A weapon's own chance-on-hit spell stays an
   error until a premade wears one.
4. **The Plague Strike off-hand rank** [Q4]: follow AzerothCore as written (rank 1), name it in the code, and open it against Rising Gods.
5. **Horn of Winter's source** [Q5]: Kalexand casts Horn of Winter, and Valdris's fixed share goes at S12c1. A test pins exactly one 57623
   source.
6. **Killing Machine's spender** [Q6]: not decided now. The guide is unread, so the rotation section is not approved; S12c1 brings the
   read guide back to Fable.
7. **Deathbringer's Will's random pick** [Q7]: draw from the seeded stream where AzerothCore draws; coarse statistics only.
8. **Kalexand's place at the boss** [Q8]: the playbook's slot; S12c1 reports whether he stands behind the boss. Playbook edits wait for
   the owner.
9. **Pets and presences** [Q9]: out, as recommended, recorded as deviations in the rotation's notes.

**Corrections** [Fable, 6 Dec 2026]:
1. Kalexand is the next melee class: the charmed-runners stage comes before he goes on the runner in a fight. S12a and S12b may run
   before it; S12c1 comes after it. His charm-table row (PrepareCharmAISpells, P l.15893–16004) is an S12c1 task.
2. "An unread enchant type is an error" can break existing premades: S12a1 step 1 checks every premade. If a runner already in the fights
   holds a type-1 enchant, building it changes golden: a declared step on main, put to Fable first.
3. The stale Glacier Rot citation in melee.ts is fixed inside the S12a task that removes the error there.
4. Horn of Winter through cast.ts's raid targets depends on S7a2's code: S12a1 step 5 is detailed after S7a2 is committed.
