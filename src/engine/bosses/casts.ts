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
export const MODULE_INSTANTS: readonly number[] = [72905, 70659, 70670, 70674, 67767, 70768];

/**
 * The modules' instant debuffs a player may hold as he takes a school immunity (auras.ts purgeNegative: Ice Block), which reads their school,
 * attributes and positivity: Lady Deathwhisper's Touch of Insignificance 71204 (22 Dec 2026: in heroic she turns to a mage, too). The
 * same fields as MODULE_CASTS; the cast itself is not checked against a silence or lock, as before.
 */
export const MODULE_DEBUFFS: readonly number[] = [71204];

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
];

/**
 * The bots' crowd controls at a charmed player (bots.ts CROWD_CONTROL: Polymorph 12826, Cyclone 33786, Hex 51514, Fear 6215, Blind 2094),
 * cast through creature.ts startCast as a module's cast is. The export gives them the same fields, so that a silence on their caster
 * reads their PreventionType (HandleAuraModSilence SAE l.3174–3185, CheckCasterAuras S l.7222–7223; the silence primitive
 * [Fable, 7 Dec 2026]). bots.ts checks that its list is this one.
 */
export const CROWD_CONTROL_CASTS: readonly number[] = [12826, 33786, 51514, 6215, 2094];
