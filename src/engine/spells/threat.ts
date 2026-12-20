// Threat the spell runner adds (stage S2a2): the taunt (Spell::EffectTaunt SE l.3512–3543, ThreatManager::
// MatchUnitThreatToHighestThreat TM l.514–532); the taunt's victim is combat.ts victim's (SPELL_AURA_MOD_TAUNT, TauntUpdate
// TM l.534–559); Spell::HandleThreatSpells (S l.5789–5845, threatSpells), which the runner calls at every cast
// (cast.ts handleThreat, where _handle_immediate_phase calls it: S l.4387–4395), since S2c1 Task 5's declared golden step.

import type { Unit, World } from "../types.ts";
import { addThreat, threatValue, victim } from "../combat.ts";
import { ATTR, hasAttr, threatEntryOf, type SpellInfo } from "./data.ts";
import type { CastContext } from "./mods.ts";
import { totalAttackPower } from "../character/sheet.ts";
import { isPositiveSpell } from "./procs.ts";
import { castTriggered, forwardAssistThreat } from "./cast.ts";
import { EFFECT_CASTS } from "./scripts/casts.ts";

/** Hand of Reckoning and the damage EffectTaunt casts for it (SE l.3524–3526; scripts/casts.ts EFFECT_CASTS[114]). */
const HAND_OF_RECKONING = 62124, HAND_OF_RECKONING_DAMAGE = EFFECT_CASTS[114]![0]!;

const f = Math.fround;

/** The school threat factor every threat path takes (damage.ts threatOf, melee.ts meleeThreat; S6a Task 3): mods.ts's, see there. */
export { schoolThreatFactor } from "./mods.ts";

/**
 * EffectTaunt at its hit target (HANDLE_HIT_TARGET):
 * - nothing for a unit that cannot have a threat list (CanHaveThreatList: a player here; SPELL_FAILED_DONT_REPORT);
 * - nothing when the caster is its current victim already (l.3533–3537);
 * - nothing for an empty threat list (l.3540); else MatchUnitThreatToHighestThreat: the caster's threat raised to the
 *   highest available reference's, AddThreat(caster, highest − own, nullptr, ignoreModifiers, ignoreRedirects). The
 *   ordered list's first reference is the taunter's when one taunts, and the next is taken when its threat is higher
 *   (l.523–528): either way the highest threat among the living on the list (available: alive, not offline).
 * - Hand of Reckoning (l.3524–3526, "cast before checking canhavethreatlist"; S6a Task 8): 62124 casts 67485 at a target whose victim is
 *   not the caster, first. Its victim is the one it attacks (Unit::GetVictim): the training dummy (NullCreatureAI, its ai.attacksNobody)
 *   attacks nobody, so it takes the damage every time (the kit capture, 19 Dec 2026).
 */
export function taunt(world: World, caster: Unit, target: Unit, spell = 0, at = world.time): void {
  if (spell === HAND_OF_RECKONING && (target.ai["attacksNobody"] || victim(world, target) !== caster.id)) castTriggered(world, caster, target, HAND_OF_RECKONING_DAMAGE, at);
  if (target.kind === "player") return;
  if (victim(world, target) === caster.id) return;
  const threats: number[] = [];
  target.threat.forEach((v, id) => { if (v !== undefined && world.units[id]?.alive) threats.push(threatValue(target, id)); });
  if (!threats.length) return;
  const highest = Math.max(...threats);
  // MatchUnitThreatToHighestThreat's AddThreat ignores the modifiers and the redirects (TM l.531).
  addThreat(target, caster, highest - threatValue(target, caster.id), { ignoreModifiers: true, ignoreRedirects: true });
}

/** SPELLFAMILY_HUNTER and the aspects' category (SpellMgr.cpp l.3525–3530). */
const FAMILY_HUNTER = 9, CATEGORY_ASPECTS = 47;
/**
 * SPELL_ATTR0_CU_NO_INITIAL_THREAT's aura types (SpellMgr::LoadSpellInfoCustomAttr, SpellMgr.cpp l.3335–3341, switched on
 * ApplyAuraName whatever the effect): TRACK_CREATURES 44, MOD_RANGED_HASTE 140, MOD_POSSESS_PET 128, MOD_INVISIBILITY_DETECT
 * 19, WATER_BREATHING 82 (SpellAuraDefines.h l.107, l.203, l.191, l.82, l.145).
 */
const NO_INITIAL_THREAT_AURAS: ReadonlySet<number> = new Set([44, 140, 128, 19, 82]);
/**
 * Its effects (SpellMgr.cpp l.3389–3399): POWER_DRAIN 8, POWER_BURN 62, HEAL_MAX_HEALTH 67, HEALTH_LEECH 9, HEAL_PCT 136,
 * ENERGIZE_PCT 137, ENERGIZE 30, HEAL_MECHANICAL 75, CREATE_ITEM 24 (SharedDefines.h l.774–903).
 */
const NO_INITIAL_THREAT_EFFECTS: ReadonlySet<number> = new Set([8, 62, 67, 9, 136, 137, 30, 75, 24]);

/**
 * SpellInfo's SPELL_ATTR0_CU_NO_INITIAL_THREAT as LoadSpellInfoCustomAttr sets it (SpellMgr.cpp l.3335–3341, l.3389–3399,
 * l.3525–3530). spell_custom_attr's rows can set it too (l.3213–3288): none of the kit's or the Fire Mage's spells has a row
 * (procs.ts POSITIVITY_CHECKED's notes).
 */
export function noInitialThreat(spell: SpellInfo): boolean {
  if (spell.family === FAMILY_HUNTER && spell.cast.category === CATEGORY_ASPECTS) return true;
  return spell.effects.some((e) => NO_INITIAL_THREAT_EFFECTS.has(e.effect) || NO_INITIAL_THREAT_AURAS.has(e.aura));
}

/**
 * SPELL_ATTR0_CU_DIRECT_DAMAGE's effects (SpellMgr::LoadSpellInfoCustomAttr, SpellMgr.cpp l.3380–3388): SCHOOL_DAMAGE 2, WEAPON_DAMAGE
 * 58, WEAPON_DAMAGE_NOSCHOOL 17, NORMALIZED_WEAPON_DMG 121, WEAPON_PERCENT_DAMAGE 31, HEAL 10. spell_custom_attr's rows can set it too
 * (l.3213–3288): none of the druid's, the Death Knight's or the Fire Mage's spells has a row (procs.ts POSITIVITY_CHECKED's notes).
 */
const DIRECT_DAMAGE_EFFECTS: ReadonlySet<number> = new Set([2, 58, 17, 121, 31, 10]);
/** SpellInfo's SPELL_ATTR0_CU_DIRECT_DAMAGE (stage S3a2, Omen of Clarity's CheckProc D l.262). */
export const directDamage = (spell: SpellInfo): boolean => spell.effects.some((e) => DIRECT_DAMAGE_EFFECTS.has(e.effect));

/**
 * HandleThreatSpells' amount before the split (S l.5801–5811), a float: with a spell_threat row its apPctMod × the caster's
 * GetTotalAttackPowerValue(BASE_ATTACK) when not 0, plus its flatMod; else the spell's SpellLevel unless NO_INITIAL_THREAT.
 */
export function initialThreat(caster: Unit, spell: SpellInfo): number {
  const entry = threatEntryOf(spell.id);
  if (entry) {
    let threat = 0;
    if (entry.apPct !== 0) {
      if (!caster.sheet) throw new Error(`spell ${spell.id}: spell_threat's AP share for a caster without a sheet (${caster.name}) is not built`);
      threat = f(threat + f(f(entry.apPct) * totalAttackPower(caster.sheet)));
    }
    return f(threat + f(entry.flat));
  }
  return noInitialThreat(spell) ? 0 : spell.cast.spellLevel;
}

/**
 * Spell::HandleThreatSpells (S l.5789–5845) for the cast's unique targets (m_UniqueTargetInfo, with their miss):
 * - nothing without targets (l.5791–5792), for SPELL_ATTR1_NO_THREAT or SPELL_ATTR3_SUPPRESS_TARGET_PROCS (l.5794–5795);
 * - the amount from the original caster (l.5797: m_originalCaster, else the caster), initialThreat; 0 stops (l.5813–5814);
 * - split evenly over the targets (l.5817), a missed target 0 (l.5821–5823);
 * - a positive spell (_IsPositiveSpell, procs.ts isPositiveSpell) forwards it to the creatures the target threatens, with the
 *   modifiers (ForwardThreatForAssistingMe, TM l.772–798, cast.ts forwardAssistThreat; l.5830–5832);
 * - a negative one adds it to the target's list unmodified (AddThreat ignoreModifiers, l.5835–5842), for a target with a
 *   threat list (CanHaveThreatList: not a player here).
 * AddThreat puts the two in combat first and adds nothing when it cannot (TM l.465–467: SetInCombatWith, CombatManager.cpp
 * l.214–234): a dead unit has no combat reference left and cannot begin one (CanBeginCombat l.47), so a dead caster adds no
 * threat at all, and a dead target (a missile's, killed in flight) none on its own list. AddThreat(0) for a missed target
 * still puts the caster on the list.
 * IsFromPreDeathAura's skip (l.5839–5840: a dead caster's aura on a target not engaged by it) is covered by the dead caster's
 * case: no caller casts from a dead caster's aura yet.
 */
export function threatSpells(world: World, caster: Unit, spell: SpellInfo, targets: readonly { unit: Unit; miss: boolean }[], ctx?: CastContext): void {
  if (!targets.length || hasAttr(spell, ATTR.NO_THREAT) || hasAttr(spell, ATTR.SUPPRESS_TARGET_PROCS)) return;
  const by = ctx?.originalCaster !== undefined ? world.units[ctx.originalCaster] : caster;
  if (!by) throw new Error(`spell ${spell.id}: its original caster ${ctx!.originalCaster} is not in the world`);
  if (!by.alive) return;
  let threat = initialThreat(by, spell);
  if (threat === 0) return;
  threat = f(threat / targets.length);
  const positive = isPositiveSpell(spell);
  for (const t of targets) {
    const amount = t.miss ? 0 : threat;
    if (positive) forwardAssistThreat(world, by, t.unit, amount, spell, { modifiers: true });
    else if (t.unit.kind !== "player" && t.unit.alive) addThreat(t.unit, by, amount, { ignoreModifiers: true, world });
  }
}
