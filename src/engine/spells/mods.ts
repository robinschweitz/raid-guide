// Spell modifiers and aura sums for the spell runner: AzerothCore's Player::ApplySpellMod (P l.10035–10115)
// and SpellInfo::IsAffectedBySpellMod (SI l.1338–1370), and the Unit::GetTotalAuraModifier family over a
// unit's auras: its sheet's passive ones (talents, glyphs, raid buffs: Sheet.auraEffects) and the ones it
// holds in the fight (Unit.auras, each effect at its base points or the amount its cast gave).

import type { Aura, Unit } from "../types.ts";
import { ATTR, AURA_EFFECTS, dataGeneration, hasAttr, isModuleSpell, moduleSpellInfo, recordOf, scriptNamesOf, type SpellInfo, type SpellRecord } from "./data.ts";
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
  ADD_FLAT_MODIFIER: 107, ADD_PCT_MODIFIER: 108, ADD_TARGET_TRIGGER: 109, MOD_POWER_REGEN_PERCENT: 110, OVERRIDE_CLASS_SCRIPTS: 112, MECHANIC_RESISTANCE: 117,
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
  MOD_RATING_FROM_STAT: 220, MOD_INCREASE_HEALTH_2: 230, MOD_SPELL_DAMAGE_OF_ATTACK_POWER: 237, MOD_SPELL_HEALING_OF_ATTACK_POWER: 238, MOD_EXPERTISE: 240,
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
  comboGain?: { target: number; gain: number };
  /**
   * m_needComboPoints false by a held ABILITY_IGNORE_AURASTATE affecting the spell (CheckCast S l.5978–5990: Taste for Blood 60503 for
   * Overpower): no combo point needed (S l.7073–7090) and none cleared at the finish (S l.4421–4425). castable.ts planCast sets it.
   */
  noComboPoints?: true;
  /** SPELLVALUE_FORCED_CRIT_RESULT: the hit's crit flag only (S l.2917–2921, "only visual result"), for its event and its procs. */
  forcedCrit?: true;
  /**
   * `object`: the cast's m_caster is a GameObject at this place (the hunter's trap, GameObject::Update GO l.892–897; spells/traps.ts) and the
   * casting unit is its owner, the original caster: TARGET_SRC_CASTER and TARGET_DEST_CASTER and CheckDst are the object's place (S l.1041–1046,
   * l.1431, l.1793–1797), its area check adds no target reach (S l.9503–9508: no unit caster), its effect values have no unit caster (SI l.415).
   */
  object?: { x: number; y: number; z?: number };
  /** GetCastItem: the weapon's equipment slot (16, 17) of an enchant's combat spell (cast.ts TriggerOptions.castItem). */
  castItem?: number;
  /**
   * Spell::m_hitTriggerSpells (S l.9214–9238; cast.ts prepareHitTriggers): the caster's SPELL_AURA_ADD_TARGET_TRIGGER 109 effects that affect
   * the spell, saved at Spell::_cast (S l.4047), each with its trigger and chance; DoTriggersOnSpellHit casts them at each hit unit
   * (S l.3378–3407). `aura` and `i`: the aura's spell and effect index (triggeredByAura, triggeredByEffIdx). Absent: none.
   */
  hitTriggers?: { aura: number; i: number; trigger: number; chance: number }[];
  /** CustomSpellValues' SPELLVALUE_MAX_TARGETS (S l.8856: m_spellValue->MaxAffectedTargets), which a script's target filter reads (Seal of Command's 20424). */
  maxAffectedTargets?: number }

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
export function auraEffectsOf(unit: Unit): readonly AuraEffectView[] {
  if (held?.unit === unit) return held.views.all;
  return unitViews(unit).all;
}

/**
 * Runs `read` with the unit's aura effects built once (S2c1 Task 12, the 30 s criterion): for code that only reads the world, as
 * spells/view.ts casterView's castable checks do (canCast changes nothing), so every call inside sees the views it would build. A read
 * of the same unit inside one keeps the outer views (S3c1: casters.ts decideFor reads one view per entry target inside one read); the
 * outer read's promise, nothing changes, covers it.
 */
let held: { unit: Unit; views: UnitViews } | null = null;
export function readingAuras<T>(unit: Unit, read: () => T): T {
  if (held?.unit === unit) return read();
  const before = held;
  held = { unit, views: unitViews(unit) };
  try { return read(); } finally { held = before; }
}

/**
 * The aura effects a held entry applies on its holder: every aura effect of its spell, or for an area aura's application on a unit
 * other than its owner (Aura.area) its area effects only, APPLY_AREA_AURA_PARTY 35, _RAID 65 and _PET 119 (FillTargetMap SA l.2933–2937: an
 * APPLY_AURA effect goes to the owner alone); of a channel's aura on one of its two holders, the effects of its mask (Aura.effects: the aura's
 * effect mask, SA l.242–282; S7a2 Task 1). A persistent area aura's application (Aura.dynamic, area.ts): its PERSISTENT_AREA_AURA 27 effects
 * of its mask (the DynObjAura's effects on the unit, SA l.3013–3071), no other.
 */
export function appliedEffects(unit: Unit, aura: Aura, record: SpellRecord): SpellRecord["effects"] {
  if (aura.dynamic) return record.effects.filter((e) => e.effect === 27 && aura.effects !== undefined && ((aura.effects >> e.i) & 1) === 1);
  const application = aura.area !== undefined && aura.area !== unit.id;
  // APPLY_AREA_AURA_OWNER 143 (Demonic Knowledge 35696): UnitAura::FillTargetMap's OWNER case targets the aura owner's GetCharmerOrOwner
  // only, never the aura owner itself (SA l.2970–2979, unlike the PET case's fallthrough), so the holder of its own cast has no such effect.
  return record.effects.filter((e) => AURA_EFFECTS.has(e.effect) && (application ? e.effect === 35 || e.effect === 65 || e.effect === 119 || e.effect === 143 : e.effect !== 143)
    && (aura.effects === undefined || ((aura.effects >> e.i) & 1) === 1));
}

/**
 * The views of every aura effect a unit holds, kept while nothing they read changes (the engine-speed criterion, 13 Dec 2026: building
 * them afresh at every read was a sixth of a scenario's time). The cache changes no result: an entry's views are a function of the entry's
 * spell, its record, the holder's id, its area owner and effect mask (appliedEffects), its source and time applied (auraKey), its charges
 * and each effect's heldAmount, and the spell mod masks' scripts (spellModMask: their hooks read only their arguments; the data's generation,
 * data.ts dataGeneration, for a test's scripts); each read compares all of these and builds the views again when one differs. They are frozen, as the passive ones, so that no reader can change a shared one.
 * - `all`: the sheet's passive views, then the held ones by entry (auraEffectsOf's order); `mods` the same of ADD_FLAT/PCT_MODIFIER only;
 *   `held` the held ones alone (heldSum).
 */
interface EntryViews {
  unit: number; spell: number; record: SpellRecord; source: number; since: number | undefined; area: number | undefined; effects: number | undefined;
  charges: number | undefined; generation: number; applied: SpellRecord["effects"]; views: readonly AuraEffectView[];
}
const entryCache = new WeakMap<Aura, EntryViews>();
function entryViews(unit: Unit, aura: Aura): EntryViews | undefined {
  const record = recordOf(aura.spell);
  if (!record) return undefined;
  const hit = entryCache.get(aura), generation = dataGeneration();
  if (hit && hit.generation === generation && hit.unit === unit.id && hit.spell === aura.spell && hit.record === record && hit.source === aura.source && hit.since === aura.since
    && hit.area === aura.area && hit.effects === aura.effects && hit.charges === aura.charges && sameAmounts(hit, aura)) return hit;
  const applied = appliedEffects(unit, aura, record).filter((e) => e.aura);
  const key = auraKey(unit.id, aura);
  const views = applied.map((e) => Object.freeze({
    spell: aura.spell, i: e.i, aura: e.aura, amount: heldAmount(aura, e), misc: e.misc, miscB: e.miscB, source: aura.source, family: record.family,
    classMask: isSpellModAura(e.aura) ? spellModMask(aura.spell, e.i, e.classMask) : e.classMask, key, itemClass: record.itemClass, ...(aura.charges !== undefined ? { charges: aura.charges } : {}),
  }) as AuraEffectView);
  const entry: EntryViews = { unit: unit.id, spell: aura.spell, record, source: aura.source, since: aura.since, area: aura.area, effects: aura.effects, charges: aura.charges, generation, applied, views: Object.freeze(views) };
  entryCache.set(aura, entry);
  return entry;
}
function sameAmounts(hit: EntryViews, aura: Aura): boolean {
  for (let k = 0; k < hit.applied.length; k++) if (!Object.is(heldAmount(aura, hit.applied[k]!), hit.views[k]!.amount)) return false;
  return true;
}

/** Whether a kept entry's views are still the ones entryViews would build (its record: the data's generation, compared by unitViews). */
const stillHolds = (entry: EntryViews, unit: Unit, aura: Aura): boolean =>
  entry.unit === unit.id && entry.spell === aura.spell && entry.source === aura.source && entry.since === aura.since && entry.area === aura.area
    && entry.effects === aura.effects && entry.charges === aura.charges && sameAmounts(entry, aura);

/**
 * A unit's views, kept with the entries they came from: read again, each entry is compared as entryViews compares it (with the data's
 * generation once for every record), so a unit whose auras did not change gets the same frozen lists. `allByType` and `heldByType` index
 * `all` and `held` by aura type, filled on first read (auraEffectsOfType), in their order.
 */
interface UnitViews {
  passives: PassiveViews; generation: number; auras: readonly Aura[]; spells: readonly number[]; entries: readonly (EntryViews | undefined)[];
  all: readonly AuraEffectView[]; mods: readonly AuraEffectView[]; held: readonly AuraEffectView[];
  allByType: (readonly AuraEffectView[] | undefined)[]; heldByType: (readonly AuraEffectView[] | undefined)[];
  /** By spell mod op, `mods`' effects of that op (modsOfOp), filled on first read. */
  modsByOp: (readonly AuraEffectView[] | undefined)[];
  /** By aura type, the indices of the entries whose record has an effect of that type (typedViews), filled on first read. */
  relevant: (readonly number[] | undefined)[];
}
const unitCache = new WeakMap<Unit, UnitViews>();
function unitViews(unit: Unit): UnitViews {
  const passives = passiveViews(unit), generation = dataGeneration();
  const hit = unitCache.get(unit);
  const auras = unit.auras;
  let same = hit !== undefined && hit.generation === generation && hit.auras.length === auras.length;
  for (let k = 0; same && k < auras.length; k++) {
    const aura = auras[k]!, entry = hit!.entries[k];
    same = hit!.auras[k] === aura && hit!.spells[k] === aura.spell && (entry === undefined || stillHolds(entry, unit, aura));
  }
  if (same && hit!.passives === passives) return hit!;
  let own: readonly AuraEffectView[], entries: readonly (EntryViews | undefined)[];
  if (same) ({ held: own, entries } = hit!);
  else {
    entries = auras.map((a) => entryViews(unit, a));
    own = Object.freeze(entries.flatMap((e) => e?.views ?? []));
  }
  const all = Object.freeze([...passives.all, ...own]);
  const mods = Object.freeze([...passives.mods, ...own.filter((e) => isSpellModAura(e.aura))]);
  const views: UnitViews = { passives, generation, auras: [...auras], spells: auras.map((a) => a.spell), entries, all, mods, held: own,
    allByType: [], heldByType: same ? hit!.heldByType : [], modsByOp: [], relevant: same ? hit!.relevant : [] };
  unitCache.set(unit, views);
  return views;
}

/**
 * The unit's views for a read of these aura types only: the kept views when the aura list holds the same entries of the same spells (the
 * data's generation and the sheet's passive views the same) and each entry whose record has an effect of one of the types still holds
 * (stillHolds); else unitViews. An entry whose record has no effect of a type has no view of it, whatever its other fields, so the lists of
 * those types (allOfType, the held ones, the spell mods) are the ones unitViews would give (the engine-speed criterion, 13 Dec 2026: most reads
 * ask one type, and comparing every entry at each was a twentieth of a scenario's time).
 */
function typedViews(unit: Unit, types: readonly number[]): UnitViews {
  const hit = unitCache.get(unit), auras = unit.auras;
  if (!hit || hit.generation !== dataGeneration() || hit.passives !== passiveViews(unit) || hit.auras.length !== auras.length) return unitViews(unit);
  for (let k = 0; k < auras.length; k++) if (hit.auras[k] !== auras[k] || hit.spells[k] !== auras[k]!.spell) return unitViews(unit);
  for (const type of types) {
    for (const k of (hit.relevant[type] ??= relevantEntries(hit, type))) if (!stillHolds(hit.entries[k]!, unit, auras[k]!)) return unitViews(unit);
  }
  return hit;
}
function relevantEntries(views: UnitViews, type: number): readonly number[] {
  const out: number[] = [];
  views.entries.forEach((e, k) => { if (e && e.record.effects.some((x) => x.aura === type)) out.push(k); });
  return out;
}
const MOD_TYPES: readonly number[] = [AURA.ADD_FLAT_MODIFIER, AURA.ADD_PCT_MODIFIER];
function ofType(byType: (readonly AuraEffectView[] | undefined)[], list: readonly AuraEffectView[], aura: number): readonly AuraEffectView[] {
  return byType[aura] ??= Object.freeze(list.filter((e) => e.aura === aura));
}
/**
 * `all`'s effects of one aura type, in its order: the passive ones of the type (kept per sheet), then the held ones of the type; the
 * passive list itself when no held effect is of the type.
 */
function allOfType(views: UnitViews, aura: number): readonly AuraEffectView[] {
  let list = views.allByType[aura];
  if (list) return list;
  const passive = ofType(views.passives.byType, views.passives.all, aura);
  let out: AuraEffectView[] | null = null;
  for (const e of views.held) if (e.aura === aura) (out ??= [...passive]).push(e);
  return (views.allByType[aura] = out ? Object.freeze(out) : passive);
}
/** auraEffectsOf's effects of one aura type, in its order (the same list as filtering it by type). */
export function auraEffectsOfType(unit: Unit, aura: number): readonly AuraEffectView[] {
  return allOfType(held?.unit === unit ? held.views : typedViews(unit, [aura]), aura);
}
/** Whether auraEffectsOf holds an effect of any of these aura types (the views read once). */
export function holdsAuraType(unit: Unit, auras: readonly number[]): boolean {
  const views = held?.unit === unit ? held.views : typedViews(unit, auras);
  return auras.some((aura) => allOfType(views, aura).length > 0);
}

/**
 * The sheet's passive effects as views, built once per sheet (S2c1 Task 12: a cache that changes no result, for the 30 s criterion
 * of tests/engine-scenario.test.ts). A sheet's auraEffects is never changed in place (sheetOf builds a new sheet, the held
 * avoidance folds into a copy, spells/avoidance.ts), and the data its views read is fixed, so the views are the ones it would
 * build again; they are frozen, so that no reader can change a shared one.
 */
interface PassiveViews { all: readonly AuraEffectView[]; mods: readonly AuraEffectView[]; byType: (readonly AuraEffectView[] | undefined)[] }
/** By sheet and unit id: units with the same input share a sheet (sheet.ts sheetMemo), and each has views of its own (`source`). */
const passiveCache = new WeakMap<object, (PassiveViews | undefined)[]>();
const NO_PASSIVES: PassiveViews = { all: [], mods: [], byType: [] };
function passiveViews(unit: Unit): PassiveViews {
  const effects = unit.sheet?.auraEffects;
  if (!effects) return NO_PASSIVES;
  let kept = passiveCache.get(effects);
  if (!kept) passiveCache.set(effects, (kept = []));
  const hit = kept[unit.id];
  if (hit) return hit;
  const views: AuraEffectView[] = [];
  for (const e of effects) {
    // A mod whose spell is not found affects nothing (SI l.1364–1367); no fallback to family 0.
    const record = recordOf(e.spell);
    if (!record) continue;
    const classMask: [number, number, number] = record.effects.find((x) => x.i === e.i)?.classMask ?? [0, 0, 0];
    views.push(Object.freeze({ ...e, source: unit.id, family: record.family, classMask: isSpellModAura(e.aura) ? spellModMask(e.spell, e.i, classMask) : classMask, key: passiveKey(e.spell), itemClass: record.itemClass } as AuraEffectView));
  }
  const entry = { all: views, mods: views.filter((e) => isSpellModAura(e.aura)), byType: [] };
  kept[unit.id] = entry;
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
const ownModsOf = (unit: Unit): readonly AuraEffectView[] => (held?.unit === unit ? held.views.mods : typedViews(unit, MOD_TYPES).mods);
/**
 * auraEffectsOf's ADD_FLAT/PCT_MODIFIER effects of the unit itself, in its order: what spellMod reads of auraEffectsOf (it passes over every
 * other effect), so spellMod over either gives the same.
 */
export const auraModsOf = ownModsOf;
const NO_MODS: readonly AuraEffectView[] = Object.freeze([]);
/**
 * The spell mods of one op a unit's spells take: its spell mod owner's (Unit::GetSpellModOwner U l.12636–12650; Player::ApplySpellMod reads the
 * player's m_spellMods): a player's own; a pet's its owner player's (S8a2 Task 7: Kill Command's 34027 on the hunter raises his wolf's Bite). A
 * pet's own ADD_FLAT/PCT_MODIFIER auras are never mods (AuraEffect::ApplySpellMod SAE l.813–818: a player target only). Those of the op only,
 * in their order, kept with the views (the engine-speed criterion, 13 Dec 2026: a sheet holds dozens of talent mods and each cast asks several
 * ops): spellMod passes over an effect of another op before it changes anything, so it gives the same.
 */
export function spellModsOfOp(unit: Unit, op: number): readonly AuraEffectView[] {
  let owner = unit;
  // A totem's too (totems.ts; GetSpellModOwner U l.12636–12650: IsPet() || IsTotem() → the owner player).
  if (unit.kind === "pet" || unit.kind === "totem") {
    owner = registeredOwner(unit);
    if (owner.kind !== "player") return NO_MODS;
  }
  const views = held?.unit === owner ? held.views : typedViews(owner, MOD_TYPES);
  return views.modsByOp[op] ??= Object.freeze(views.mods.filter((e) => e.misc === op));
}

/**
 * A held aura effect's amount (AuraEffect::GetAmount): the one the runner computed at apply and at each reapply
 * (auras.ts applyAura: CalcValue with the caster's spell mods, times the stacks, SAE l.452–582); for an aura put on
 * by other code, its base points (the cast's own amounts, U l.4447–4454, else the DBC's) times its stacks.
 */
export const heldAmount = (aura: Aura, e: { i: number; points: number }): number => aura.amounts?.[e.i] ?? (aura.base?.[e.i] ?? e.points) * (aura.stacks ?? 1);

/** SPELL_AURA_MOD_COMBAT_SPEED_PCT (SpellAuraDefines.h). */
const MOD_COMBAT_SPEED_PCT = 252;
/**
 * The amount of a boss module's aura that changes its holder's cast and attack speed (HandleModCombatSpeedPct SAE l.4806–4828: every cast and all
 * three attack times), or 0: Putricide's Malleable Goo 72297 at Festergut (−250). Module auras have no record in the runner's store.
 */
export const moduleCombatSpeed = (aura: Aura): number =>
  aura.since === undefined && isModuleSpell(aura.spell) ? moduleSpellInfo(aura.spell).effects.reduce((sum, e) => sum + (e.aura === MOD_COMBAT_SPEED_PCT ? e.points : 0), 0) : 0;

/** The boss modules' auras that change the healing `unit` takes (Aura.healing), beside its runner auras' MOD_HEALING_PCT. */
export const moduleHealingPcts = (unit: Unit): number[] => unit.auras.flatMap((a) => a.healing === undefined ? [] : [a.healing]);

/** MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12 (SAD): UNIT_STATE_CONFUSED, _FLEEING, _STUNNED, which make UNIT_STATE_CONTROLLED (UnitDefines.h l.218). */
const CONTROL_AURAS: readonly number[] = [5, 7, 12];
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
  unit.auras.some((a) => MODELLED_CONTROL[a.spell] === true) || holdsAuraType(unit, CONTROL_AURAS);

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
  totalModifier(auraEffectsOfType(unit, aura).filter(keep));

/**
 * auraSum over the auras the unit holds in the fight only. A sheet's numbers (spellHit, spellCrit, meleeHit, meleeCrit:
 * sheet.ts) already count its passive auras, so adding them again would count them twice.
 */
export const heldSum = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number => {
  if (!unit.auras.length) return 0;
  const views = typedViews(unit, [aura]);
  return totalModifier(ofType(views.heldByType, views.held, aura).filter(keep));
};

/**
 * auraProductF over the auras the unit holds in the fight only (as heldSum: a sheet's numbers already count its passive auras). A held
 * effect in a same-effect group with a passive one would need the whole group: none of the kits' (Holy Concentration 63725, the Holy
 * Priest, 17 Dec 2026, has no group).
 */
export const heldProductF = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number => {
  if (!unit.auras.length) return 1;
  const views = typedViews(unit, [aura]);
  return totalMultiplier(ofType(views.heldByType, views.held, aura).filter(keep), (m, a) => addPct(m, a), 1);
};

/**
 * The product of (100 + amount) / 100 of one aura type in float32 (Unit::GetTotalAuraMultiplier
 * U l.6026–6051): AddPct(multiplier, amount) per effect, multiplier + CalculatePct(multiplier, amount)
 * (Util.h l.52–61), in the order the unit holds them; a same-effect group's (rule 3, U l.6041) largest amount
 * once, after the others, the groups ascending (stacking.ts totalMultiplier).
 */
export const auraProductF = (unit: Unit, aura: number, keep: (e: AuraEffectView) => boolean = () => true): number =>
  totalMultiplier(auraEffectsOfType(unit, aura).filter(keep), (m, a) => addPct(m, a), 1);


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
  return spellMod(spell, op, Math.fround(base), spellModsOfOp(unit, op), Math.fround, ctx);
}

/**
 * The arithmetic of Player::ApplySpellMod (P l.10041–10113) over a list of modifiers, for both the runner
 * (applyModF) and the character sheet (sheet.ts), both in float32, the caller truncating.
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
