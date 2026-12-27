// Every boss module's cast spells (each module's show.casts), for tools/character-data.ts: the export gives them the fields
// Spell::EffectInterruptCast reads (SE l.3953–3958: PreventionType, InterruptFlags, ChannelInterruptFlags, the school), so that
// Mind Freeze can end a module's cast. This file imports nothing, so that the tool can read it before src/generated/characters.json
// exists (the modules themselves need it). tests/engine-dk-s2a3-data.test.ts keeps it equal to the modules' lists.

export const MODULE_CASTS: readonly number[] = [
  // Marrowgar: Bone Storm, Bone Spike Graveyard, Coldflame (both ids).
  69076, 69057, 69140, 72705,
  // Deathwhisper: Shadow Bolt, Frostbolt, Dark Martyrdom (both), Dark Transformation, Dark Empowerment, Deathchill Bolt and Blast, Curse of Torpor.
  71254, 71420, 71236, 70903, 70900, 70901, 70594, 70906, 71237,
  // Saurfang: Blood Nova's cast, Mark of the Fallen Champion.
  72378, 72293,
  // Festergut: Inhale Blight, Pungent Blight.
  69165, 69195,
  // Rotface: Slime Spray, his oozes' Sticky Ooze and Unstable Ooze Explosion.
  69508, 69774, 69839,
  // Putricide: Unstable Experiment, his oozes' Volatile Ooze Adhesive and Gaseous Bloat, Tear Gas, Create Concoction, Guzzle Potions.
  70351, 70447, 70672, 71617, 71621, 71893,
  // The Blood Prince Council: Shadow Lance (both), Conjure Flame (both), Kinetic Bomb, Shock Vortex (both).
  71405, 71815, 71718, 72040, 72053, 72037, 72039,
  // Valithria's scourge: Frostbolt Volley, Fireball, Suppression, Acid Burst.
  70759, 70754, 70588, 70744,
  // Valithria: Dreamslip, Dreamwalker's Rage.
  71196, 71189,
  // Sindragosa: Frost Breath (both), Tail Smash, Blistering Cold.
  69649, 73061, 71077, 70123,
  // The Lich King: Infest, Remorseless Winter, Quake, Pain and Suffering, Defile, Vile Spirits; Soul Shriek, Shockwave, Enrage, Life Siphon, Soul Rip; Summon Drudge Ghouls, Summon Shambling Horror.
  70358, 70372, 70541, 68981, 72262, 72133, 72762, 70498, 69242, 72149, 72143, 73488, 69397,
  // Halion: Flame Breath, Dark Breath, Twilight Phasing, Twilight Division.
  74525, 74806, 74808, 75063,
  // The gunships: Hurl Axe, Rocket Artillery, Below Zero.
  70161, 69679, 69705,
];

/**
 * The modules' instant casts that go through Spell::CheckCast before they go off [Fable, 24 Nov 2026]: a creature's non-triggered cast
 * of a locked school fails (S l.5913), and CheckCasterAuras (S l.6269–6273, l.7138–7226) fails it while the caster is stunned, confused or
 * fleeing (unless its SPELL_ATTR5_ALLOW_WHILE_* allows it), silenced (PreventionType SILENCE) or pacified (PreventionType PACIFY):
 * creature.ts moduleCastRefusal. Deathwhisper's Frostbolt Volley 72905 (boss_lady_deathwhisper.cpp l.429–431: CastSpell(nullptr, 72905,
 * false)); her cultists' instants (the crowd control on the cultists, 17 Dec 2026), each CastSpell(…, false) in their UpdateAI: Necrotic
 * Strike 70659 (l.736), Shadow Cleave 70670 (l.740), Vampiric Might 70674 (l.744), Frost Fever 67767 (l.849), Shroud of the Occult 70768
 * (l.865). The other modules' instant casts stay an open point (docs/GAPS.md). The export gives them the same fields as MODULE_CASTS.
 */
export const MODULE_INSTANTS: readonly number[] = [72905, 70659, 70670, 70674, 67767, 70768,
  // Valithria's scourge: Mana Void, Column of Frost, Lay Waste, Gut Spray.
  71179, 70704, 69325, 70633];

/**
 * The modules' instant debuffs a player may hold as he takes a school immunity (auras.ts purgeNegative: Ice Block), which reads their school,
 * attributes and positivity: Lady Deathwhisper's Touch of Insignificance 71204 (22 Dec 2026: in heroic she turns to a mage, too). The
 * same fields as MODULE_CASTS; the cast itself is not checked against a silence or lock, as before. Festergut's Gas Spore 69279 and Inoculated
 * 69291; Putricide's Plague Sickness 70953, Tear Gas 71615, Mutated Plague 72451, Ooze Variable 74118 and Gas Variable 74119; the Blood Prince Council's Shadow Prison 73001 (24 Dec 2026).
 */
export const MODULE_DEBUFFS: readonly number[] = [71204, 69279, 69291, 70953, 71615, 72451, 74118, 74119, 73001, 71807, 71822,
  // Lana'thel (24 Dec 2026): both essences, the thirst, Blood Mirror (both), Delirious Slash, the Pact, Swarming Shadows.
  70867, 70879, 70877, 70838, 70821, 71623, 71340, 71264,
  // Valithria's scourge: Corrosion, Flesh Rot.
  70751, 72963,
  // Sindragosa: Chilled to the Bone, Unchained Magic, Instability, Frost Beacon, Ice Tomb, Asphyxiation, Mystic Buffet.
  70106, 69762, 69766, 70126, 70157, 71665, 70127,
  // The Lich King: Necrotic Plague, Soul Reaper, Harvest Soul (both), the Val'kyr's grip.
  70337, 69409, 68980, 73654, 68985,
  // Halion: Fiery Combustion, Soul Consumption, their marks, Combustion's burning.
  74562, 74792, 74567, 74795, 75883,
  // The gunships: Wounding Strike, Rending Throw.
  69651, 70309];

/**
 * Every spell a boss module deals damage with (dealDamage, strike), for tools/character-data.ts: the export gives each its
 * full record in a store of its own (characters.json moduleSpells, data.ts moduleSpellInfo), so the runner's taken path
 * (spells/taken.ts) knows its school, damage class and effects. Not in `spells`: the runner's aura readers would see the
 * modules' auras. tests/engine-module-damage.test.ts keeps every id exported.
 */
export const MODULE_DAMAGE: readonly number[] = [
  // Marrowgar: Impale, Bone Slice (a melee spell, strike), Bone Storm's tick, Coldflame's ground damage, Impaled.
  69062, 69055, 69075, 69146, 69065,
  // Deathwhisper: Frostbolt Volley, Vengeful Blast, Shadow Bolt, Frostbolt, Death and Decay, Dark Martyrdom (Fanatic, Adherent),
  // Deathchill Bolt, Deathchill Blast, Necrotic Strike (a melee spell, strike), Shadow Cleave, Frost Fever.
  72905, 71544, 71254, 71420, 71001, 71236, 70903, 70594, 70906, 70659, 70670, 67767,
  // Saurfang: Blood Nova, Rune of Blood's leech, Boiling Blood, Mark of the Fallen Champion's damage.
  72380, 72409, 72385, 72255,
  // Festergut: Pungent Blight, Gaseous Blight, Blighted Spores, Vile Gas and what its victims spew, Gastric Bloat and Explosion, Malleable Goo.
  69195, 69159, 69290, 69240, 69244, 72219, 72227, 72297,
  // Rotface (Vile Gas as Festergut's): Slime Spray, Mutated Infection, Ooze Flood, both Radiating Oozes, Unstable Ooze Explosion, Sticky Ooze.
  69507, 69674, 69789, 69751, 69761, 69833, 69778,
  // Putricide: Slime Puddle, Volatile Ooze Adhesive, Ooze Eruption, Gaseous Bloat, Expunged Gas, Malleable Goo, Choking Gas and its explosion,
  // Unbound Plague, Mutated Plague's tick; the abomination's Mutated Transformation, Regurgitated Ooze and Mutated Slash.
  70346, 70447, 70492, 70672, 70701, 70853, 71278, 71279, 70911, 72454, 70402, 70539, 70542,
  // The Blood Prince Council: Shadow Lance (both), the Dark Nucleus on its bearer, Glittering Sparks, Flames and the inferno's flare,
  // Kinetic Bomb, Shock Vortex, Empowered Shock Vortex and what it does to neighbours, Shadow Prison's damage.
  71405, 71815, 71822, 71807, 71393, 71708, 72052, 71944, 72039, 72038, 72999,
  // Lana'thel (and her vampires' heal 70872, taken.ts MODULE_HEALS): Shroud of Sorrow, Vampiric Bite (hers, a vampire's), Blood Mirror, Delirious Slash (a melee spell and its bleed), Pact of the
  // Darkfallen, Swarming Shadows, Twilight Bloodbolt with its splash, the whirl's bolt.
  70985, 71726, 70946, 70821, 71623, 71341, 71268, 71818, 71447, 71446, 70872,
  // Valithria's scourge: Frostbolt Volley, Mana Void's burn, Column of Frost, Fireball, Lay Waste, Acid Burst, Corrosion, Gut Spray, Flesh Rot.
  70759, 71086, 70702, 70754, 69326, 70744, 70751, 70633, 72963,
  // Sindragosa: Frost Aura, Chilled to the Bone, Cleave (a melee spell, strike), Tail Smash, Frost Breath (both), Backlash, Blistering Cold,
  // Ice Tomb, Asphyxiation, Frost Bomb.
  70084, 70106, 19983, 71077, 69649, 73061, 69770, 70123, 70157, 71665, 69845,
  // The Lich King: Infest, Remorseless Winter, Pain and Suffering, Soul Shriek, Ice Pulse, Ice Burst, Defile, Soul Reaper (a melee spell and its end),
  // Shadow Trap, Life Siphon, Spirit Burst, Harvest Soul (both), Explosion, Necrotic Plague, Shockwave (a melee spell), Soul Rip.
  70541, 68983, 72133, 69242, 69099, 69108, 72754, 69409, 73529, 73488, 70503, 68980, 73654, 73576, 70337, 72149, 69397,
  // Halion: Cleave (a melee spell, strike), Tail Lash, both breaths, Meteor Strike with its fire and flames, Fiery Combustion and Soul Consumption with
  // their blasts, ground and burning, Dusk Shroud, Twilight Cutter, Twilight Pulse, Blazing Aura.
  74524, 74531, 74525, 74806, 74648, 74712, 74717, 74562, 74792, 74607, 74799, 74630, 74802, 75883, 75483, 74769, 78862, 75886,
  // The gunships: both cannon blasts, Hurl Axe, the rockets' explosion, Wounding Strike and Bladestorm (melee spells), Saurfang's Cleave and Rending Throw.
  69400, 69402, 70161, 69680, 69651, 69653, 15284, 70309,
];

/**
 * The bots' crowd controls at a charmed player (bots.ts CROWD_CONTROL: Polymorph 12826, Cyclone 33786, Hex 51514, Fear 6215, Blind 2094),
 * cast through creature.ts startCast as a module's cast is. The export gives them the same fields, so that a silence on their caster
 * reads their PreventionType (HandleAuraModSilence SAE l.3174–3185, CheckCasterAuras S l.7222–7223; the silence primitive
 * [Fable, 7 Dec 2026]). bots.ts checks that its list is this one.
 */
export const CROWD_CONTROL_CASTS: readonly number[] = [12826, 33786, 51514, 6215, 2094];
