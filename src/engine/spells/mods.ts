// Spell modifiers and aura sums for the spell runner: AzerothCore's Player::ApplySpellMod (P l.10035–10115)
// and SpellInfo::IsAffectedBySpellMod (SI l.1338–1370), and the Unit::GetTotalAuraModifier family over a
// unit's auras: its sheet's passive ones (talents, glyphs, raid buffs: Sheet.auraEffects) and the ones it
// holds in the fight (Unit.auras, each effect at its base points or the amount its cast gave).

import type { Aura, Unit } from "../types.ts";
import { ATTR, AURA_EFFECTS, hasAttr, recordOf, scriptNamesOf, type SpellInfo, type SpellRecord } from "./data.ts";
import { auraScripts, inScript } from "./hooks.ts";
import { totalModifier, totalMultiplier } from "./stacking.ts";
import { registeredOwner } from "../petOwners.ts";

/** SpellModOp (SpellDefines.h l.82–114). */
export const OP = {
  DAMAGE: 0, DURATION: 1, THREAT: 2, EFFECT1: 3, CHARGES: 4, RANGE: 5, RADIUS: 6, CRITICAL_CHANCE: 7, ALL_EFFECTS: 8, CASTING_TIME: 10, COOLDOWN: 11, EFFECT2: 12, IGNORE_ARMOR: 13,
  COST: 14, CRIT_DAMAGE_BONUS: 15, RESIST_MISS_CHANCE: 16, JUMP_TARGETS: 17, CHANCE_OF_SUCCESS: 18, ACTIVATION_TIME: 19, DAMAGE_MULTIPLIER: 20, GLOBAL_COOLDOWN: 21, DOT: 22, EFFECT3: 23, BONUS_MULTIPLIER: 24,
  PROC_PER_MINUTE: 26, VALUE_MULTIPLIER: 27, RESIST_DISPEL_CHANCE: 28, SPELL_COST_REFUND_ON_FAIL: 30,
} as const;

/** AuraType numbers the engine reads (SpellAuraDefines.h, SAD l.73–366): the runner, melee.ts and the character sheet. */
export const AURA = {
  PERIODIC_DAMAGE: 3, DUMMY: 4, MOD_CONFUSE: 5, MOD_FEAR: 7, MOD_ATTACKSPEED: 9, MOD_STUN: 12, MOD_ROOT: 26, SCHOOL_IMMUNITY: 39, MOD_SCALE: 61, AOE_CHARM: 177, MOD_THREAT: 10, MOD_DAMAGE_DONE: 13, MOD_DAMAGE_TAKEN: 14, OBS_MOD_HEALTH: 20,
  OBS_MOD_POWER: 21, MOD_RESISTANCE: 22, PERIODIC_TRIGGER_SPELL: 23, MOD_STAT: 29, MOD_SKILL: 30, MOD_INCREASE_HEALTH: 34,
  MOD_INCREASE_ENERGY: 35, MOD_SHAPESHIFT: 36, PROC_TRIGGER_SPELL: 42, MOD_PARRY_PERCENT: 47, MOD_DODGE_PERCENT: 49, MOD_BLOCK_PERCENT: 51,
  MOD_WEAPON_CRIT_PERCENT: 52, MOD_HIT_CHANCE: 54, MOD_SPELL_HIT_CHANCE: 55, MOD_SPELL_CRIT_CHANCE: 57, MOD_DAMAGE_DONE_CREATURE: 59,
  MOD_CASTING_SPEED_NOT_STACK: 65, SCHOOL_ABSORB: 69, MOD_SPELL_CRIT_CHANCE_SCHOOL: 71, MOD_POWER_COST_SCHOOL_PCT: 72,
  MOD_STALKED: 68, MOD_POWER_COST_SCHOOL: 73, MOD_DAMAGE_PERCENT_DONE: 79, MOD_PERCENT_STAT: 80, MOD_POWER_REGEN: 85, MOD_DAMAGE_PERCENT_TAKEN: 87,
  MANA_SHIELD: 97, MOD_SKILL_TALENT: 98, MOD_ATTACK_POWER: 99, MOD_RESISTANCE_PCT: 101, MOD_MELEE_ATTACK_POWER_VERSUS: 102,
  ADD_FLAT_MODIFIER: 107, ADD_PCT_MODIFIER: 108, MOD_POWER_REGEN_PERCENT: 110, OVERRIDE_CLASS_SCRIPTS: 112, MECHANIC_RESISTANCE: 117,
  MOD_OFFHAND_DAMAGE_PCT: 122, MOD_TARGET_RESISTANCE: 123, MOD_RANGED_ATTACK_POWER: 124, MOD_MELEE_DAMAGE_TAKEN: 125,
  MOD_MELEE_DAMAGE_TAKEN_PCT: 126, RANGED_ATTACK_POWER_ATTACKER_BONUS: 127, MOD_INCREASE_ENERGY_PERCENT: 132, MOD_INCREASE_HEALTH_PERCENT: 133, MOD_MANA_REGEN_INTERRUPT: 134,
  MOD_HEALING_DONE: 135, MOD_TOTAL_STAT_PERCENTAGE: 137, MOD_MELEE_HASTE: 138, MOD_RANGED_HASTE: 140, RANGED_AMMO_HASTE: 141, MOD_BASE_RESISTANCE_PCT: 142,
  MOD_RESISTANCE_EXCLUSIVE: 143, MOD_SHIELD_BLOCKVALUE_PCT: 150, MOD_SHIELD_BLOCKVALUE: 158, MOD_CRIT_DAMAGE_BONUS: 163,
  MELEE_ATTACK_POWER_ATTACKER_BONUS: 165, MOD_ATTACK_POWER_PCT: 166, MOD_RANGED_ATTACK_POWER_PCT: 167, MOD_DAMAGE_DONE_VERSUS: 168,
  MOD_CRIT_PERCENT_VERSUS: 169, MOD_SPELL_DAMAGE_OF_STAT_PERCENT: 174, MOD_SPELL_HEALING_OF_STAT_PERCENT: 175,
  MOD_ATTACKER_SPELL_CRIT_CHANCE: 179, MOD_ATTACKER_MELEE_HIT_CHANCE: 184, MOD_ATTACKER_SPELL_HIT_CHANCE: 186,
  MOD_ATTACKER_MELEE_CRIT_CHANCE: 187, MOD_RATING: 189, MOD_MELEE_RANGED_HASTE: 192, MELEE_SLOW: 193,
  MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE: 197, MOD_INCREASES_SPELL_PCT_TO_HIT: 199, IGNORE_COMBAT_RESULT: 202,
  MOD_ATTACKER_MELEE_CRIT_DAMAGE: 203, MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT: 212, HASTE_SPELLS: 216, HASTE_RANGED: 218, MOD_MANA_REGEN_FROM_STAT: 219,
  MOD_RATING_FROM_STAT: 220, MOD_SPELL_DAMAGE_OF_ATTACK_POWER: 237, MOD_SPELL_HEALING_OF_ATTACK_POWER: 238, MOD_EXPERTISE: 240,
  MOD_COMBAT_RESULT_CHANCE: 248, CONVERT_RUNE: 249, MOD_ENEMY_DODGE: 251, MOD_COMBAT_SPEED_252: 252, MOD_BLOCK_CRIT_CHANCE: 253,
  MOD_MECHANIC_DAMAGE_TAKEN_PERCENT: 255, MOD_ATTACK_POWER_OF_STAT_PERCENT: 268, MOD_IGNORE_TARGET_RESIST_MODIFIERS: 269,
  MOD_ABILITY_IGNORE_TARGET_RESIST: 270, MOD_DAMAGE_FROM_CASTER: 271, MOD_ARMOR_PENETRATION_PCT: 280, MOD_ATTACK_POWER_OF_ARMOR: 285,
  ABILITY_PERIODIC_CRIT: 286, MOD_CRIT_PCT: 290, MOD_DAMAGE_DONE_VERSUS_AURASTATE: 303, MOD_CRIT_CHANCE_FOR_CASTER: 308,
} as const;

/**
 * A cast's context (Spell::m_appliedMods and what the proc system asks of the cast): the keys of the auras whose
 * spell modifiers or crit chance it took; its cast time (Spell::GetCastTime, for CheckEffectProc SAE l.1250–1254);
 * whether it is triggered (TRIGGERED_FULL_MASK, SpellDefines.h l.158), and by which aura's spell; its original caster
 * (Spell::m_originalCaster), the caster of the auras it applies, when that is not the casting unit; `bloodBoilExecuted`:
 * spell_dk_blood_boil's SpellScript::_executed (DK l.1186–1205), the member of the one script object per cast (a Spell);
 * `runesState`: Spell::m_runesState (S l.707, set by TakeRunePower S l.5678 and EffectActivateRune SE l.6106), the ready
 * mask before for SMSG_SPELL_GO's rune list (runes.ts emitRuneList); absent: 0.
 */
/** `channelDest`: a channel's destination (AuraEffect::m_channelData's spellDst, SAE l.402) passed to its trigger (SetDstChannel, SAE l.6256–6259). */
export interface CastContext { spell: number; applied: string[]; castTime?: number; triggered?: true; triggeredBy?: number; originalCaster?: number; bloodBoilExecuted?: true; runesState?: number;
  channelDest?: { x: number; y: number; z?: number };
  /** `dest`: the cast's own destination (m_targets' dst, TARGET_FLAG_DEST_LOCATION), which its channel's aura keeps (SAE l.402; S8a2 Task 13). */
  dest?: { x: number; y: number; z?: number };
  /** The combo points its hits gained (m_comboTarget, m_comboPointGain; combo.ts addComboPointGain), added in its finish phase. */
  comboGain?: { target: number; gain: number } }

/**
 * ApplyAttackTimePercentMod's factor for one amount (U l.13134–13151 with ApplyPercentModFloatVar l.13129–13132): a positive amount
 * × 100 / (100 + v), a negative one × (100 − v) / 100 (−v applied), in float. The runner's swing (swing.ts attackSpeedOf) and a
 * creature's (creature.ts creatureAttackTime) read it; here, in a leaf, so that creature.ts need not import the runner.
 */
export const hasteFactor = (v: number): number => (v > 0 ? Math.fround(100 / Math.fround(100 + v)) : Math.fround(Math.fround(100 - v) / 100));

/**
 * AddPct (Util.h l.52–61): base + CalculatePct(base, pct), T(base × float(pct) / 100.0f) in float. `int`: an integer T (an
 * int32, the percent truncated); else a float T.
 */
export function addPct(base: number, pct: number, int = false): number {
  const share = Math.fround(Math.fround(base * pct) / 100);
  return int ? base + Math.trunc(share) : Math.fround(base + share);
}

/** An aura a unit holds, as AzerothCore tells auras apart (an AuraApplication): holder, spell, caster, when applied. */
export const auraKey = (holder: number, aura: { spell: number; source: number; since?: number }): string => `${holder}:${aura.spell}:${aura.source}:${aura.since ?? 0}`;
/** A passive aura of the sheet (talent, glyph, gear, raid buff): one per spell. */
export const passiveKey = (spell: number): string => `p:${spell}`;
/** Spell::m_appliedMods.insert (a set). */
export function registerApplied(ctx: CastContext, key: string): void {
  if (!ctx.applied.includes(key)) ctx.applied.push(key);
}

/**
 * One aura effect on a unit, with what the rules need of its spell: its aura's key (auraKey, passiveKey), its
 * charges when the aura uses them, its spell's EquippedItemClass.
 */
export interface AuraEffectView {
  /** `i`: the effect's index in its spell (AuraEffect::GetEffIndex; S6a Task 4: the paladin scripts' GetAuraEffect(…, EFFECT_n)). */
  spell: number; i: number; aura: number; amount: number; misc: number; miscB: number; source: number; family: number; classMask: [number, number, number];
  key: string; charges?: number; itemClass: number;
}

/**
 * A unit's aura effects: its sheet's passive ones (amounts after spell modifiers) and the auras it holds
 * (each effect at its base points times its stacks; an aura whose spell characters.json does not carry,
 * a boss's mechanic, has none of the effects these rules read).
 */
export function auraEffectsOf(unit: Unit): AuraEffectView[] {
  if (held?.unit === unit) return [...held.all];
  return heldViews(unit, [...passiveViews(unit).all], () => true);
}

/**
 * Runs `read` with the unit's aura effects built once (S2c1 Task 12, the 30 s criterion): for code that only reads the world, as
 * spells/view.ts casterView's castable checks do (canCast changes nothing), so every call inside sees the views it would build. A read
 * of the same unit inside one keeps the outer views (S3c1: casters.ts decideFor reads one view per entry target inside one read); the
 * outer read's promise, nothing changes, covers it.
 */
let held: { unit: Unit; all: readonly AuraEffectView[]; mods: AuraEffectView[] } | null = null;
export function readingAuras<T>(unit: Unit, read: () => T): T {
  if (held?.unit === unit) return read();
  const before = held;
  held = { unit, all: heldViews(unit, [...passiveViews(unit).all], () => true), mods: heldViews(unit, [...passiveViews(unit).mods], isSpellModAura) };
  try { return read(); } finally { held = before; }
}

/**
 * The aura effects a held entry applies on its holder: every aura effect of its spell, or for an area aura's application on a unit
 * other than its owner (Aura.area) its area effects only, APPLY_AREA_AURA_PARTY 35, _RAID 65 and _PET 119 (FillTargetMap SA l.2933–2937: an
 * APPLY_AURA effect goes to the owner alone); of a channel's aura on one of its two holders, the effects of its mask (Aura.effects: the aura's
 * effect mask, SA l.242–282; S7a2 Task 1).
 */
export function appliedEffects(unit: Unit, aura: Aura, record: SpellRecord): SpellRecord["effects"] {
  const application = aura.area !== undefined && aura.area !== unit.id;
  return record.effects.filter((e) => AURA_EFFECTS.has(e.effect) && (!application || e.effect === 35 || e.effect === 65 || e.effect === 119)
    && (aura.effects === undefined || ((aura.effects >> e.i) & 1) === 1));
}

/** The held auras' effects that pass `keep` (by aura type), after `out`, in auraEffectsOf's order. */
function heldViews(unit: Unit, out: AuraEffectView[], keep: (aura: number) => boolean): AuraEffectView[] {
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    if (!record) continue;
    const key = auraKey(unit.id, aura);
    for (const e of appliedEffects(unit, aura, record)) if (e.aura && keep(e.aura)) out.push({
      spell: aura.spell, i: e.i, aura: e.aura, amount: heldAmount(aura, e), misc: e.misc, miscB: e.miscB, source: aura.source, family: record.family,
      classMask: isSpellModAura(e.aura) ? spellModMask(aura.spell, e.i, e.classMask) : e.classMask, key, itemClass: record.itemClass, ...(aura.charges !== undefined ? { charges: aura.charges } : {}),
    });
  }
  return out;
}

/**
 * The sheet's passive effects as views, built once per sheet (S2c1 Task 12: a cache that changes no result, for the 30 s criterion
 * of tests/engine-scenario.test.ts). A sheet's auraEffects is never changed in place (sheetOf builds a new sheet, the held
 * avoidance folds into a copy, spells/avoidance.ts), and the data its views read is fixed, so the views are the ones it would
 * build again; they are frozen, so that no reader can change a shared one.
 */
interface PassiveViews { unit: number; all: readonly AuraEffectView[]; mods: readonly AuraEffectView[] }
const passiveCache = new WeakMap<object, PassiveViews>();
const NO_PASSIVES: PassiveViews = { unit: -1, all: [], mods: [] };
function passiveViews(unit: Unit): PassiveViews {
  const effects = unit.sheet?.auraEffects;
  if (!effects) return NO_PASSIVES;
  const hit = passiveCache.get(effects);
  if (hit && hit.unit === unit.id) return hit;
  const views: AuraEffectView[] = [];
  for (const e of effects) {
    // A mod whose spell is not found affects nothing (SI l.1364–1367); no fallback to family 0.
    const record = recordOf(e.spell);
    if (!record) continue;
    const classMask: [number, number, number] = record.effects.find((x) => x.i === e.i)?.classMask ?? [0, 0, 0];
    views.push(Object.freeze({ ...e, source: unit.id, family: record.family, classMask: isSpellModAura(e.aura) ? spellModMask(e.spell, e.i, classMask) : classMask, key: passiveKey(e.spell), itemClass: record.itemClass } as AuraEffectView));
  }
  const entry = { unit: unit.id, all: views, mods: views.filter((e) => isSpellModAura(e.aura)) };
  passiveCache.set(effects, entry);
  return entry;
}
const isSpellModAura = (aura: number): boolean => aura === AURA.ADD_FLAT_MODIFIER || aura === AURA.ADD_PCT_MODIFIER;
/**
 * A spell mod's mask (AuraEffect::CalculateSpellMod SAE l.690–711): the effect's SpellClassMask (l.703), then each built script's
 * DoEffectCalcSpellMod of that effect (l.710, inScript). Only Killing Machine's is built (spell_dk_killing_machine, DK l.2758–2776);
 * AzerothCore's other four (spell_dru_idol_lifebloom, spell_pal_exorcism_and_holy_wrath_damage, spell_warl_improved_demonic_tactics,
 * spell_warr_glyph_of_sunder_armor) make a mod from a DUMMY aura, which mods.ts does not read: none is held. A spell_script_names name
 * without a built script is left to the callers that require it (requireScript); here it gives no hook.
 */
function spellModMask(spell: number, i: number, classMask: [number, number, number]): [number, number, number] {
  let mask = classMask;
  for (const name of scriptNamesOf(spell)) {
    const hook = auraScripts[name]?.calcSpellMod?.[i];
    if (hook) mask = inScript(name, () => hook({ spell, i, classMask: mask }));
  }
  return mask;
}
/** auraEffectsOf's ADD_FLAT/PCT_MODIFIER effects only, in its order: the only ones spellMod reads (so its result is the same). */
const ownModsOf = (unit: Unit): readonly AuraEffectView[] => (held?.unit === unit ? held.mods : heldViews(unit, [...passiveViews(unit).mods], isSpellModAura));
/**
 * The spell mods a unit's spells take: its spell mod owner's (Unit::GetSpellModOwner U l.12636–12650; Player::ApplySpellMod reads the player's
 * m_spellMods): a player's own; a pet's its owner player's (S8a2 Task 7: Kill Command's 34027 on the hunter raises his wolf's Bite). A pet's
 * own ADD_FLAT/PCT_MODIFIER auras are never mods (AuraEffect::ApplySpellMod SAE l.813–818: a player target only).
 */
const spellModsOf = (unit: Unit): readonly AuraEffectView[] => {
  if (unit.kind !== "pet") return ownModsOf(unit);
  const owner = registeredOwner(unit);
  return owner.kind === "player" ? ownModsOf(owner) : [];
};

/**
 * A held aura effect's amount (AuraEffect::GetAmount): the one the runner computed at apply and at each reapply
 * (auras.ts applyAura: CalcValue with the caster's spell mods, times the stacks, SAE l.452–582); for an aura put on
 * by other code, its base points (the cast's own amounts, U l.4447–4454, else the DBC's) times its stacks.
 */
export const heldAmount = (aura: Aura, e: { i: number; points: number }): number => aura.amounts?.[e.i] ?? (aura.base?.[e.i] ?? e.points) * (aura.stacks ?? 1);

/** MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12 (SAD): UNIT_STATE_CONFUSED, _FLEEING, _STUNNED, which make UNIT_STATE_CONTROLLED (UnitDefines.h l.218). */
const CONTROL_AURAS: ReadonlySet<number> = new Set([5, 7, 12]);
/**
 * The modelled crowd controls (bots.ts CROWD_CONTROL: auras without a record, which auraEffectsOf cannot see) by whether
 * their Spell.dbc auras make UNIT_STATE_CONTROLLED (tools/spell-dump.ts, read 23 Nov 2026): Polymorph 12826 MOD_CONFUSE,
 * Cyclone 33786 MOD_STUN, Fear 6215 MOD_FEAR, Blind 2094 MOD_CONFUSE yes; Hex 51514 (TRANSFORM 56, MOD_PACIFY_SILENCE 60) no.
 * bots.ts checks at load that every class crowd control is listed here.
 */
export const MODELLED_CONTROL: Readonly<Record<number, boolean>> = { 12826: true, 33786: true, 6215: true, 2094: true, 51514: false };
/**
 * Unit::HasUnitState(UNIT_STATE_CONTROLLED): a stun, a confuse or a fear, from the auras with a record (a runner aura, a
 * sheet's) and the modelled crowd controls (MODELLED_CONTROL). The boss modules' other auras without a record are
 * mechanics none of which stuns, confuses or fears (Impaled 69065 lost its MOD_STUN, SIC l.2778–2782).
 */
export const isControlled = (unit: Unit): boolean =>
  unit.auras.some((a) => MODELLED_CONTROL[a.spell] === true) || auraEffectsOf(unit).some((e) => CONTROL_AURAS.has(e.aura));

/**
 * isControlled from the held auras alone (no sheet's passive aura stuns, confuses or fears): the modelled crowd controls and the runner auras
 * (with `since`) of a control type. For the bots' every step (bots.ts; charmed runners Task 8: a feared runner does nothing).
 */
export const holdsControl = (unit: Unit): boolean =>
  unit.auras.some((a) => MODELLED_CONTROL[a.spell] === true || (a.since !== undefined && recordControlOf(a.spell) !== null && recordOf(a.spell) !== undefined));

/** A runner aura's control kind by its record's aura effects (a stun first, then a confuse, then a fear), kept per spell id (castable.ts asks at each cast). */
const recordControl = new Map<number, "stun" | "confuse" | "flee" | null>();
function recordControlOf(spell: number): "stun" | "confuse" | "flee" | null {
  let kind = recordControl.get(spell);
  if (kind === undefined) {
    const types = (recordOf(spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect)).map((e) => e.aura);
    kind = types.includes(12) ? "stun" : types.includes(5) ? "confuse" : types.includes(7) ? "flee" : MODELLED_CONTROL[spell] ? MODELLED_STATE[spell] ?? null : null;
    recordControl.set(spell, kind);
  }
  return kind;
}
/** The modelled crowd controls' UNIT_STATE (MODELLED_CONTROL's list, its Spell.dbc auras). */
const MODELLED_STATE: Readonly<Record<number, "stun" | "confuse" | "flee">> = { 12826: "confuse", 33786: "stun", 6215: "flee", 2094: "confuse" };
/** AURA_INTERRUPT_FLAG_TAKE_DAMAGE (SpellDefines.h l.52). */
const TAKE_DAMAGE = 0x2;
/**
 * The two aura tests of ThreatReference::ShouldBeSuppressed (TM l.129–132; charmed runners Task 11): Unit::HasAuraType(SPELL_AURA_MOD_CONFUSE)
 * and HasBreakableByDamageAuraType(SPELL_AURA_MOD_STUN) (U l.957–965: a MOD_STUN aura whose AuraInterruptFlags hold TAKE_DAMAGE), from the held
 * auras: those with a record by their aura effects, a modelled crowd control by MODELLED_STATE (its record not exported: none breaks on damage).
 */
export function holdsConfuseOrBreakableStun(unit: Unit): boolean {
  for (const a of unit.auras) {
    const record = recordOf(a.spell);
    if (!record) { if (MODELLED_STATE[a.spell] === "confuse") return true; continue; }
    for (const e of record.effects) {
      if (!AURA_EFFECTS.has(e.effect)) continue;
      if (e.aura === 5 || (e.aura === 12 && ((record.auraInterruptFlags ?? 0) & TAKE_DAMAGE) !== 0)) return true;
    }
  }
  return false;
}

/**
 * Which of UNIT_FLAG_STUNNED, _CONFUSED, _FLEEING the unit's held auras give, in CheckCasterAuras' order (S l.7182–7217: a stun first, then a
 * confuse, then a fear), or null: holdsControl's auras (a runner aura's record, or a modelled one's MODELLED_STATE).
 */
export function controlStateOf(unit: Unit): "stun" | "confuse" | "flee" | null {
  let state: "stun" | "confuse" | "flee" | null = null;
  for (const a of unit.auras) {
    const kind = a.since !== undefined ? recordControlOf(a.spell) : MODELLED_CONTROL[a.spell] ? MODELLED_STATE[a.spell] ?? null : null;
    if (kind === "stun") return "stun";
    if (kind === "confuse" || (kind === "flee" && state === null)) state = kind;
  }
  return state;
}

/**
 * Sum of the amounts of one aura type that pass the filter (Unit::GetTotalAuraModifier, U l.5998–6024): a same-effect group's (rule 3)
 * largest amount once (stacking.ts totalModifier).
 */
export const auraSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  totalModifier(auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)));

/**
 * auraSum over the auras the unit holds in the fight only. A sheet's numbers (spellHit, spellCrit, meleeHit, meleeCrit:
 * sheet.ts) already count its passive auras, so adding them again would count them twice.
 */
export const heldSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number => {
  if (!unit.auras.length) return 0;
  const { sheet: _sheet, ...held } = unit;
  return auraSum(held, aura, keep);
};

/**
 * The product of (100 + amount) / 100 of one aura type in float32 (Unit::GetTotalAuraMultiplier
 * U l.6026–6051): AddPct(multiplier, amount) per effect, multiplier + CalculatePct(multiplier, amount)
 * (Util.h l.52–61), in the order the unit holds them; a same-effect group's (rule 3, U l.6041) largest amount
 * once, after the others, the groups ascending (stacking.ts totalMultiplier).
 */
export const auraProductF = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  totalMultiplier(auraEffectsOf(unit).filter((e) => e.aura === aura && keep(e)), (m, a) => addPct(m, a), 1);

/**
 * The threatening unit's threat modifier for a school mask (ThreatManager::CalculateModifiedThreat TM l.729–766): one school reads
 * _singleSchoolModifiers, built from GetTotalAuraMultiplierByMiscMask(SPELL_AURA_MOD_THREAT, 1 << school) (UpdateMySpellSchoolModifiers
 * l.836–841); several schools the same multiplier for the mask (l.755–765); no spell, SPELL_SCHOOL_MASK_NORMAL (l.731). Each MOD_THREAT
 * aura whose misc shares a bit with the mask multiplies (100 + amount) / 100 in float (AddPct on a float 1.0f). Righteous Fury 25780's
 * +80 holy (S6a Task 3). Here beside auraProductF and re-exported by threat.ts [Fable, 5 Dec 2026: the school threat in threat.ts],
 * because damage.ts importing threat.ts would close a load cycle (threat.ts → cast.ts → damage.ts).
 */
export const schoolThreatFactor = (unit: Unit, school: number): number => auraProductF(unit, AURA.MOD_THREAT, (e) => (e.misc & school) !== 0);

/** SpellInfo::IsAffected (SI l.1338–1350): family 0 affects all; else the family and, when set, the mask. */
export function isAffected(spell: { family: number; familyFlags: [number, number, number] }, family: number, mask: [number, number, number]): boolean {
  if (!family) return true;
  if (family !== spell.family) return false;
  if ((mask[0] | mask[1] | mask[2]) && !((mask[0] & spell.familyFlags[0]) | (mask[1] & spell.familyFlags[1]) | (mask[2] & spell.familyFlags[2]))) return false;
  return true;
}

/** A spell modifier: an ADD_FLAT_MODIFIER or ADD_PCT_MODIFIER effect, with its spell's family and class mask. */
export type SpellModView = Pick<AuraEffectView, "aura" | "amount" | "misc" | "family" | "classMask"> & { key?: string; charges?: number };

/**
 * Player::ApplySpellMod (P l.10035–10115) of the unit's ADD_FLAT/PCT_MODIFIER auras on one op, in
 * float32 as AzerothCore computes it (P l.10041–10113): totalmul is a float, each percent is
 * CalculatePct(1.0f, v) (Util.h l.52–55), and the result is float; int32 callers truncate it, as the
 * assignment back to T does. `ctx` is the cast as the spell mod taking spell (Player::m_spellModTakingSpell,
 * P l.10102–10104): the auras whose mods it takes register in it (ApplyModToSpell P l.10264–10275). Without it
 * nothing is registered and no aura counts as applied (a sheet's number, a DoT's tick).
 */
export function applyModF(unit: Unit, spell: SpellInfo, op: number, base: number, ctx?: CastContext): number {
  // SpellInfo::IsAffectedBySpellMod (SI l.1356–1360): DURATION ignores IGNORE_CASTER_MODIFIERS.
  if (op !== OP.DURATION && hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return Math.fround(base);
  // Player::IsAffectedBySpellmod (P l.10027–10029): no +duration for an infinite spell.
  if (op === OP.DURATION && spell.cast.duration === -1) return Math.fround(base);
  return spellMod(spell, op, Math.fround(base), spellModsOf(unit), Math.fround, ctx);
}

/**
 * The arithmetic of Player::ApplySpellMod (P l.10041–10113) over a list of modifiers, for both the runner
 * (applyModF: float32) and the character sheet (sheet.ts: doubles, `f` the identity, the caller truncating).
 * Effects other than ADD_FLAT/PCT_MODIFIER, and those of another op or not affecting the spell
 * (SpellInfo::IsAffected), are skipped. The value is not rounded beyond `f`: AzerothCore's T is int32 for
 * some ops and float for others, so the caller truncates where it works in int32. The spell's own checks
 * (IGNORE_CASTER_MODIFIERS, an infinite duration) are the caller's. `ctx` is the cast (applyModF); the sheet
 * passes none.
 */
export function spellMod(spell: { family: number; familyFlags: [number, number, number] }, op: number, base: number, mods: readonly SpellModView[], f: (x: number) => number, ctx?: CastContext): number {
  let flat = 0, mul = 1;
  for (const e of mods) {
    if ((e.aura !== AURA.ADD_FLAT_MODIFIER && e.aura !== AURA.ADD_PCT_MODIFIER) || e.misc !== op || !isAffected(spell, e.family, e.classMask)) continue;
    // Player::IsAffectedBySpellmod (P l.10023–10024): out of charges, it affects only a cast it already applied to.
    if (ctx && e.charges === 0 && e.key !== undefined && !ctx.applied.includes(e.key)) continue;
    // Already instant or free (P l.10050–10056).
    if ((op === OP.CASTING_TIME || op === OP.COST) && f(f(base + flat) * mul) <= 0) continue;
    if (e.aura === AURA.ADD_FLAT_MODIFIER) {
      // At most one 100 % crit mod (P l.10061–10062); THREAT is sent × 100 (P l.10067–10068, int32 division).
      if (op === OP.CRITICAL_CHANCE && flat >= 100) continue;
      flat += op === OP.THREAT ? Math.trunc(e.amount / 100) : e.amount;
    } else {
      // No percent on a base of 0 (P l.10075), nor "instant" on a cast of 10 s or more (P l.10079–10080).
      if (base === 0 || mul === 0) continue;
      if (op === OP.CASTING_TIME && base >= 10000 && e.amount <= -100) continue;
      // Percent CRITICAL_CHANCE and GLOBAL_COOLDOWN need their aura applied to the cast already (P l.10081–10086,
      // HasSpellModApplied P l.10278–10284): without a cast, never.
      if ((op === OP.CRITICAL_CHANCE || op === OP.GLOBAL_COOLDOWN) && !(ctx && e.key !== undefined && ctx.applied.includes(e.key))) continue;
      // DAMAGE and DOT multiply, the rest add (P l.10088–10093).
      if (op === OP.DAMAGE || op === OP.DOT) mul = f(mul * f((100 + e.amount) / 100)); else mul = f(mul + f(e.amount / 100));
    }
    // ApplyModToSpell (P l.10264–10275): the cast keeps the aura, unless it is out of charges.
    if (ctx && e.key !== undefined && e.charges !== 0) registerApplied(ctx, e.key);
  }
  // P l.10110–10113.
  if (op === OP.CASTING_TIME || op === OP.DURATION || op === OP.COST) return base + flat > 0 ? f(f(base + flat) * mul) : 0;
  return f(f(base * mul) + flat);
}
