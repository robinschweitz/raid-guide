// A creature's template immunities against a spell (S2a3): creature_immunities as Creature::LoadTemplateImmunities applies it at
// spawn (CR l.2271–2305; the export, data.ts creatureImmunityOf) and as the spell code asks it:
// - Creature::IsImmunedToSpellEffect (CR l.2338–2350) → Unit::IsImmunedToSpellEffect (U l.9898–9954): one effect;
// - Creature::IsImmunedToSpell (CR l.2308–2336) → Unit::IsImmunedToSpell (U l.9816–9885): the whole spell;
// - Unit::IsImmunedToSpell(spellInfo, MAX_EFFECT_MASK, caster) (U l.915–952), SpellHitResult's second check (O l.3769–3772).
// WorldObject::SpellHitResult (O l.3750–3777) asks them before any roll: an immune target is SPELL_MISS_IMMUNE. Spell::AddUnitTarget
// (S l.2414–2416) drops each immune effect from the target's effect mask.
// The template's mechanic mask is a bitset, bit i mechanic i (CreatureImmunities::Mechanic, SM l.75–79; HasMechanicTemplateImmunity
// CR l.2258–2268 tests 1 << mechanic); its school, dispel, effect and aura lists go into m_spellImmune the same way (CR l.2275–2292).
// Players have no template. Not built:
// - immunities from auras (SPELL_AURA_*_IMMUNITY on a creature: an error; on a player, Icebound Fortitude's stun immunity, the runner's
//   open point) and from scripts (ApplySpellImmune in a boss script: Deathwhisper's cultists during Dark Martyrdom,
//   boss_lady_deathwhisper.cpp l.226–238, l.704, l.817; her phase-two taunt immunity l.326–327, the module's tauntImmune);
// - a template school immunity (HasSchoolImmunityForMask), ImmuneAoE and ImmuneChain (none of the modules' entries has one: an error);
// - SPELL_ATTR0_CU_BYPASS_MECHANIC_IMMUNITY (spell_custom_attr: 37546 and 38510 only, read 24 Nov 2026; neither is exported).

import type { Unit, World } from "../types.ts";
import { unitDef } from "../units.ts";
import { creatureImmunityOf, DIFFICULTY, EFFECT, hasAttr, type CreatureImmunity, type EffectData, type SpellInfo } from "./data.ts";
import { auraEffectsOf } from "./mods.ts";

/** SPELL_ATTR0_NO_IMMUNITIES, SPELL_ATTR3_ALWAYS_HIT, SPELL_ATTR4_NO_PARTIAL_IMMUNITY, SPELL_ATTR4_OWNER_POWER_SCALING (SD l.399, 499, 529, 543). */
const NO_IMMUNITIES = { ex: 0, bit: 0x20000000 }, ALWAYS_HIT = { ex: 3, bit: 0x00040000 };
const NO_PARTIAL_IMMUNITY = { ex: 4, bit: 0x00000800 }, OWNER_POWER_SCALING = { ex: 4, bit: 0x02000000 };
/** SPELL_AURA_TRANSFORM (SAD). */
const TRANSFORM = 56;
/** CREATURE_TYPE_MECHANICAL (SD l.2630). */
const MECHANICAL = 9;
/**
 * The aura types that grant immunities (SAD l.100–104, 140, 210, 330): EFFECT_IMMUNITY 37, STATE_IMMUNITY 38, SCHOOL_IMMUNITY 39,
 * DAMAGE_IMMUNITY 40, DISPEL_IMMUNITY 41, MECHANIC_IMMUNITY 77, MECHANIC_IMMUNITY_MASK 147, MOD_IMMUNE_AURA_APPLY_SCHOOL 267.
 */
const IMMUNITY_AURAS: ReadonlySet<number> = new Set([37, 38, 39, 40, 41, 77, 147, 267]);
/** The map's difficulty index (data.ts DIFFICULTY), re-exported for the spell code. */
export { DIFFICULTY };

/** The unit's template immunities: a module creature's (its entry at the world's difficulty), none for a player. */
export function templateOf(world: World, unit: Unit): CreatureImmunity | null {
  const def = unitDef(world, unit);
  if (!def) return null;
  const t = creatureImmunityOf(def.entry, DIFFICULTY[world.difficulty]);
  if (t.school || t.immuneAoE || t.immuneChain) throw new Error(`${unit.name} (${def.entry}): a template school, AoE or chain immunity is not built`);
  if (auraEffectsOf(unit).some((e) => IMMUNITY_AURAS.has(e.aura))) throw new Error(`${unit.name}: an immunity granted by a held aura is not built`);
  return t;
}

/**
 * Unit::IsImmunedToDamage(caster, spellInfo) (U l.9712–9766): the school and damage immunities (m_spellImmune IMMUNITY_SCHOOL and
 * IMMUNITY_DAMAGE). A template's school immunity and an immunity aura are templateOf's errors, so a template here holds none: false.
 * Players have none. (S6a Task 5: HandleProcTriggerDamageAuraProc's check, SAE l.6980.)
 */
export function isImmuneToDamage(world: World, unit: Unit, _spell: SpellInfo): boolean {
  templateOf(world, unit);
  return false;
}

const holdsMechanic = (t: CreatureImmunity, mechanic: number | undefined): boolean => mechanic !== undefined && mechanic > 0 && Math.floor(t.mechanic / 2 ** mechanic) % 2 === 1;

/** Creature::IsImmunedToSpellEffect (CR l.2338–2350, U l.9898–9954) of the template for effect `e`. */
function immuneEffect(t: CreatureImmunity, spell: SpellInfo, e: EffectData): boolean {
  if (holdsMechanic(t, e.mechanic)) return true;
  if (t.type === MECHANICAL && e.effect === EFFECT.HEAL) return true;
  if (hasAttr(spell, OWNER_POWER_SCALING) || hasAttr(spell, NO_IMMUNITIES)) return false;
  if (t.effects.includes(e.effect)) return true;
  // The mechanic again through m_spellImmune (U l.9926–9934): the template's, already asked above.
  if (!hasAttr(spell, ALWAYS_HIT) && e.aura && t.auras.includes(e.aura)) return true;
  return false;
}

/** Whether the unit is immune to effect `e` of the spell (an effect AddUnitTarget drops from the target's mask, S l.2414–2416). */
export function isImmuneToEffect(world: World, unit: Unit, spell: SpellInfo, e: EffectData): boolean {
  const t = templateOf(world, unit);
  return t !== null && immuneEffect(t, spell, e);
}

/**
 * SpellHitResult's immunity (O l.3750–3772) for a hostile spell: Creature::IsImmunedToSpell (CR l.2308–2336: the spell's Mechanic,
 * every effect immune, then Unit::IsImmunedToSpell U l.9816–9885: the dispel type after NO_IMMUNITIES), then Unit::IsImmunedToSpell
 * with every effect (U l.915–952: one immune effect is enough with SPELL_ATTR4_NO_PARTIAL_IMMUNITY). A spell with no effect is immune
 * to the creature's check, as AzerothCore's loop leaves immunedToAllEffects true.
 */
export function isImmuneToSpell(world: World, unit: Unit, spell: SpellInfo): boolean {
  const t = templateOf(world, unit);
  if (!t) return false;
  if (holdsMechanic(t, spell.mechanic)) return true;
  if (spell.effects.every((e) => immuneEffect(t, spell, e))) return true;
  if (hasAttr(spell, NO_IMMUNITIES)) return false;
  if (spell.dispel && Math.floor(t.dispel / 2 ** spell.dispel) % 2 === 1) return true;
  // One immune effect makes a SPELL_AURA_TRANSFORM spell immune (U l.9861–9862), any spell with SPELL_ATTR4_NO_PARTIAL_IMMUNITY (U l.938–939).
  const partly = spell.effects.some((e) => immuneEffect(t, spell, e));
  return partly && (hasAttr(spell, NO_PARTIAL_IMMUNITY) || spell.effects.some((e) => e.aura === TRANSFORM));
}
