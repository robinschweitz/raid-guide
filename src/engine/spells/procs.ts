// The proc system (stage S1b). The events come from cast.ts: a cast's CAST phase (S l.4106–4145), each target's
// HIT (S l.2771–2990), the FINISH (S l.4456–4494), each DoT tick (SAE l.6436–6456). Each is AzerothCore's
// Unit::ProcSkillsAndAuras (U l.6590–6622) → TriggerAurasProcOnEvent (U l.12574–12637): every aura of the actor,
// then of the action target, is checked (Aura::GetProcEffectMask SA l.2262–2396, with SpellMgr::
// CanSpellTriggerProcOnEvent SM l.887–957 and AuraEffect::CheckEffectProc SAE l.1214–1305) and prepared (charges,
// cooldown, SA l.2241–2260), and only then triggered (SA l.2437–2470): its AzerothCore script (hooks.ts, by
// spell_script_names' name) or its aura type's default (AuraEffect::HandleProc SAE l.1308–1338). An aura whose
// script or proc type is not built is an error, never skipped.
// The proc cooldown is world time here; AzerothCore's is the real clock (steady_clock, SA l.2216–2224), which in
// one server update is one instant: an 8 ms cooldown (Master of Elements, Burnout) stops a second proc in the same
// update there, and within 8 ms of world time here.
// cast.ts and procs.ts import each other's functions: both are function declarations, which ES modules bind before
// either file runs, and neither calls the other's at load.

import type { Aura, Unit, World } from "../types.ts";
import { unitRng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, DMG_CLASS, EFFECT, hasAttr, procOf, recordHasAttr, recordOf, scriptNameOf, WEAPON_EFFECTS, type EffectData, type ProcEntry, type SpellInfo, type SpellRecord } from "./data.ts";
import { AURA, auraEffectsOf, auraKey, heldAmount, isAffected, OP, passiveKey, spellMod, type CastContext } from "./mods.ts";
import { rollChance } from "./rolls.ts";
import { inScript, outsideScripts, requireScript, type AuraScript, type ProcCall } from "./hooks.ts";
import { castTriggered } from "./cast.ts";
import { casterState } from "./state.ts";

const f = Math.fround;

/** ProcFlags (SMH l.106–165). */
export const PROC = {
  KILLED: 0x1, KILL: 0x2, DONE_MELEE_AUTO_ATTACK: 0x4, TAKEN_MELEE_AUTO_ATTACK: 0x8, DONE_SPELL_MELEE_DMG_CLASS: 0x10, TAKEN_SPELL_MELEE_DMG_CLASS: 0x20,
  DONE_RANGED_AUTO_ATTACK: 0x40, TAKEN_RANGED_AUTO_ATTACK: 0x80, DONE_SPELL_RANGED_DMG_CLASS: 0x100, TAKEN_SPELL_RANGED_DMG_CLASS: 0x200,
  DONE_SPELL_NONE_DMG_CLASS_POS: 0x400, TAKEN_SPELL_NONE_DMG_CLASS_POS: 0x800, DONE_SPELL_NONE_DMG_CLASS_NEG: 0x1000, TAKEN_SPELL_NONE_DMG_CLASS_NEG: 0x2000,
  DONE_SPELL_MAGIC_DMG_CLASS_POS: 0x4000, TAKEN_SPELL_MAGIC_DMG_CLASS_POS: 0x8000, DONE_SPELL_MAGIC_DMG_CLASS_NEG: 0x10000, TAKEN_SPELL_MAGIC_DMG_CLASS_NEG: 0x20000,
  DONE_PERIODIC: 0x40000, TAKEN_PERIODIC: 0x80000, TAKEN_DAMAGE: 0x100000, DONE_TRAP_ACTIVATION: 0x200000, DONE_MAINHAND_ATTACK: 0x400000,
  DONE_OFFHAND_ATTACK: 0x800000, DEATH: 0x1000000,
} as const;
const P = PROC;
const AUTO_ATTACK = P.DONE_MELEE_AUTO_ATTACK | P.TAKEN_MELEE_AUTO_ATTACK | P.DONE_RANGED_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK;
const SPELL_FLAGS = P.DONE_SPELL_MELEE_DMG_CLASS | P.TAKEN_SPELL_MELEE_DMG_CLASS | P.DONE_RANGED_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK | P.DONE_SPELL_RANGED_DMG_CLASS
  | P.TAKEN_SPELL_RANGED_DMG_CLASS | P.DONE_SPELL_NONE_DMG_CLASS_POS | P.TAKEN_SPELL_NONE_DMG_CLASS_POS | P.DONE_SPELL_NONE_DMG_CLASS_NEG | P.TAKEN_SPELL_NONE_DMG_CLASS_NEG
  | P.DONE_SPELL_MAGIC_DMG_CLASS_POS | P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS | P.DONE_SPELL_MAGIC_DMG_CLASS_NEG | P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG | P.DONE_PERIODIC
  | P.TAKEN_PERIODIC | P.DONE_TRAP_ACTIVATION;
const PERIODIC_FLAGS = P.DONE_PERIODIC | P.TAKEN_PERIODIC;
const DONE_HIT = P.DONE_MELEE_AUTO_ATTACK | P.DONE_RANGED_AUTO_ATTACK | P.DONE_SPELL_MELEE_DMG_CLASS | P.DONE_SPELL_RANGED_DMG_CLASS | P.DONE_SPELL_NONE_DMG_CLASS_POS
  | P.DONE_SPELL_NONE_DMG_CLASS_NEG | P.DONE_SPELL_MAGIC_DMG_CLASS_POS | P.DONE_SPELL_MAGIC_DMG_CLASS_NEG | P.DONE_PERIODIC | P.DONE_TRAP_ACTIVATION
  | P.DONE_MAINHAND_ATTACK | P.DONE_OFFHAND_ATTACK;
const TAKEN_HIT = P.TAKEN_MELEE_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK | P.TAKEN_SPELL_MELEE_DMG_CLASS | P.TAKEN_SPELL_RANGED_DMG_CLASS | P.TAKEN_SPELL_NONE_DMG_CLASS_POS
  | P.TAKEN_SPELL_NONE_DMG_CLASS_NEG | P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS | P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG | P.TAKEN_PERIODIC | P.TAKEN_DAMAGE;
const REQ_SPELL_PHASE = SPELL_FLAGS & DONE_HIT;

/** ProcFlagsSpellPhase, ProcFlagsSpellType, ProcFlagsHit, ProcAttributes (SMH l.214–283). */
export const PHASE = { CAST: 1, HIT: 2, FINISH: 4 } as const;
export const TYPE = { DAMAGE: 1, HEAL: 2, NO_DMG_HEAL: 4, ALL: 7 } as const;
/** ProcFlagsHit; INTERNAL_DOT is PROC_EX_INTERNAL_DOT (SMH l.224), which a DoT tick passes as its hit mask (SAE l.6438). */
export const HIT = { NORMAL: 0x1, CRITICAL: 0x2, MISS: 0x4, FULL_RESIST: 0x8, DODGE: 0x10, PARRY: 0x20, BLOCK: 0x40, IMMUNE: 0x100, ABSORB: 0x400, FULL_BLOCK: 0x2000, INTERNAL_DOT: 0x1000000,
  /** PROC_EX_NO_OVERHEAL (SMH l.218), which a heal that healed something adds to its hit mask (S l.2869–2870). */
  NO_OVERHEAL: 0x80000 } as const;
const ATTR_P = { REQ_EXP_OR_HONOR: 0x1, TRIGGERED_CAN_PROC: 0x2, REQ_MANA_COST: 0x4, REQ_SPELLMOD: 0x8, USE_STACKS_FOR_CHARGES: 0x10, REDUCE_PROC_60: 0x80 } as const;

/** SPELL_ATTR3_NO_PROC_EQUIP_REQUIREMENT, SPELL_ATTR3_INSTANT_TARGET_PROCS (SD l.482, l.500). */
const NO_PROC_EQUIP_REQUIREMENT = { ex: 3, bit: 0x00000002 }, INSTANT_TARGET_PROCS = { ex: 3, bit: 0x00080000 };
/** SPELL_ATTR3_IGNORE_CASTER_MODIFIERS (SD l.510): no spell mods on the proc chance either (SI l.1356–1360). */
const IGNORE_CASTER_MODIFIERS = { ex: 3, bit: 0x20000000 };

/** One proc event as an aura sees it (ProcEventInfo): for the actor's auras or for the action target's (typeMask). */
export interface ProcEvent {
  actor: Unit;
  /** The action target (GetActionTarget, GetProcTarget), or null (CAST, FINISH). */
  target: Unit | null;
  typeMask: number; spellTypeMask: number; phase: number; hitMask: number;
  /** ProcEventInfo::GetSpellInfo: the cast's spell, the ticking aura's, or null for a white swing. */
  spell: SpellInfo | null;
  /** ProcEventInfo::GetSchoolMask (U l.315–327): the spell's, else the damage's (a weapon's). */
  school: number;
  /** ProcEventInfo::GetProcSpell: the cast, or null for a DoT tick. */
  cast: CastContext | null;
  /** DamageInfo::GetDamage, or null without damage info (CAST, FINISH, a heal). */
  damage: number | null;
  /** HealInfo::GetHeal of a heal's event (the heal after absorbs, before the overheal). */
  heal?: number;
  at: number;
}

/** SpellMgr::CanSpellTriggerProcOnEvent (SM l.887–957). */
export function canSpellTriggerProcOnEvent(entry: ProcEntry, ev: ProcEvent): boolean {
  if (!(ev.typeMask & entry.procFlags)) return false;
  reqExpOrHonor(entry);
  if ((entry.attributes & ATTR_P.REQ_MANA_COST) && (!ev.spell || (!ev.spell.cast.manaCost && !ev.spell.cast.manaCostPct))) return false;
  if (ev.typeMask & (P.KILLED | P.KILL | P.DEATH)) return true;
  // ProcEventInfo::GetSchoolMask: the proc spell's, else the damage info's (U l.315–327).
  if (entry.schoolMask && !(ev.school & entry.schoolMask)) return false;
  // The family only for an event with a spell (SM l.916–919).
  if ((ev.typeMask & SPELL_FLAGS) && ev.spell && !isAffected(ev.spell, entry.family, entry.familyMask)) return false;
  if ((ev.typeMask & (SPELL_FLAGS | PERIODIC_FLAGS)) && entry.spellTypeMask && !(ev.spellTypeMask & entry.spellTypeMask)) return false;
  if ((ev.typeMask & REQ_SPELL_PHASE) && !(ev.phase & entry.spellPhaseMask)) return false;
  if ((ev.typeMask & TAKEN_HIT) || ((ev.typeMask & DONE_HIT) && (!(ev.phase & PHASE.CAST) || entry.hitMask))) {
    const hitMask = entry.hitMask || ((ev.typeMask & TAKEN_HIT) ? HIT.NORMAL | HIT.CRITICAL : HIT.NORMAL | HIT.CRITICAL | HIT.ABSORB);
    if (!(ev.hitMask & hitMask)) return false;
  }
  return true;
}

/** An aura that may proc: a held aura, or a passive one of the sheet (its holder is its caster). */
export interface Candidate { holder: Unit; spell: number; record: SpellRecord; held: Aura | null; key: string; entry: ProcEntry; caster: Unit }

/** The holder's auras with a proc entry, in spell-id order (AuraApplicationMap, a flat_multimap, Unit.h l.679), passive ones before held ones of one id. */
export function candidatesOf(world: World, holder: Unit): Candidate[] {
  const out: Candidate[] = [];
  for (const spell of holder.sheet?.auras ?? []) {
    const record = recordOf(spell), entry = record && procOf(spell);
    if (record && entry) out.push({ holder, spell, record, held: null, key: passiveKey(spell), entry, caster: holder });
  }
  for (const held of holder.auras) {
    const record = recordOf(held.spell), entry = record && procOf(held.spell);
    if (record && entry) out.push({ holder, spell: held.spell, record, held, key: auraKey(holder.id, held), entry, caster: world.units[held.source] ?? holder });
  }
  // Array.prototype.sort is stable: one id keeps passive before held, and the held in the order they came.
  return out.sort((a, b) => a.spell - b.spell);
}

/** The aura's AzerothCore script, if it has one; an error when it has one that is not built. */
export function scriptOf(spell: number): AuraScript | undefined {
  const name = scriptNameOf(spell);
  return name === undefined ? undefined : (requireScript("aura", spell, name, "aura") as AuraScript);
}
/** A hook of the aura's script, run as that script (hooks.ts inScript: its casts must be declared). */
const hook = <T>(spell: number, run: () => T): T => inScript(scriptNameOf(spell)!, run);

const cooldownStore = (c: Candidate): Record<number, number> => ((c.holder.ai.procCooldown ??= {}) as Record<number, number>);
const cooldownOf = (c: Candidate): number => (c.held ? c.held.procCooldown ?? -Infinity : cooldownStore(c)[c.spell] ?? -Infinity);
/**
 * Aura::AddProcCooldown(procEntry, now) (SA l.2231–2234): now + the entry's cooldown. A cooldown of 0 sets nothing: AzerothCore's
 * IsProcOnCooldown (m_procCooldown > now) never holds for now + 0 at that instant or later, while here an event of an earlier
 * exact ms of the same step can come after it (a boss module's hit at the step's time, then the runner's events of that step,
 * stage S2c1), which the stamp would wrongly hold off.
 */
function setCooldown(c: Candidate, at: number): void {
  if (!c.entry.cooldown) return;
  const until = at + c.entry.cooldown;
  if (c.held) c.held.procCooldown = until; else cooldownStore(c)[c.spell] = until;
}

function callOf(world: World, c: Candidate, ev: ProcEvent): ProcCall {
  return {
    world, holder: c.holder, spell: c.spell, record: c.record, held: c.held, ev,
    amount: (i) => {
      if (c.held) { const e = c.record.effects.find((x) => x.i === i); return e ? heldAmount(c.held, e) : 0; }
      return c.holder.sheet?.auraEffects.find((e) => e.spell === c.spell && e.i === i)?.amount ?? 0;
    },
  };
}

/** The aura types whose case in AuraEffect::CheckEffectProc (SAE l.1220–1302) is not built: the crowd controls, mechanic immunities and resistances, spell magnet and spell reflection. */
const CHECK_NOT_BUILT: ReadonlySet<number> = new Set([5, 7, 12, 26, 56, 77, 117, 96, 74]);
/** The aura types whose own AuraEffect::HandleProc branch (SAE l.1316–1335) is not built: breakable crowd control, PROC_TRIGGER_DAMAGE, the raid procs from charges. */
const HANDLE_NOT_BUILT: ReadonlySet<number> = new Set([5, 7, 12, 26, 56, 43, 223, 225]);
/** SPELL_AURA_PROC_TRIGGER_SPELL_WITH_VALUE (SAD l.294). */
const PROC_TRIGGER_SPELL_WITH_VALUE = 231;

/** SPELL_EFFECT_ADD_EXTRA_ATTACKS 19 in a PROC_TRIGGER_SPELL's trigger (SAE l.1276–1297). */
function checkExtraAttacks(spell: number, e: EffectData): void {
  if (recordOf(e.trigger)?.effects.some((x) => x.effect === 19)) throw new Error(`aura ${spell}: extra attacks are not built`);
}
const checkNotBuilt = (spell: number, e: EffectData): void => {
  if (CHECK_NOT_BUILT.has(e.aura)) throw new Error(`aura ${spell} effect ${e.i}: the proc check of aura type ${e.aura} is not built`);
};
const handleNotBuilt = (spell: number, e: EffectData): void => {
  if (HANDLE_NOT_BUILT.has(e.aura)) throw new Error(`aura ${spell} effect ${e.i}: the proc of aura type ${e.aura} is not built`);
};
const reqExpOrHonor = (entry: ProcEntry): void => {
  if (entry.attributes & ATTR_P.REQ_EXP_OR_HONOR) throw new Error("PROC_ATTR_REQ_EXP_OR_HONOR is not built (no S1 aura has it)");
};
const stealth = (spell: number, record: SpellRecord): void => {
  if (record.effects.some((e) => e.aura === 16)) throw new Error(`aura ${spell}: stealth procs are not built`);
};

/** AuraEffect::CheckEffectProc's aura-type part (SAE l.1220–1302); a script's DoCheckEffectProc (l.1216) is not built: no S1 script has one. */
function checkEffectProc(c: Candidate, e: EffectData, ev: ProcEvent): boolean {
  checkNotBuilt(c.spell, e);
  switch (e.aura) {
    case AURA.MOD_CASTING_SPEED_NOT_STACK: return (ev.cast?.castTime ?? 0) > 0;
    // As the code reads (SAE l.1260–1266): it needs both a flat and a percentage cost.
    case AURA.MOD_POWER_COST_SCHOOL: case AURA.MOD_POWER_COST_SCHOOL_PCT: return !!ev.spell && (ev.school & e.misc) !== 0 && !!ev.spell.cast.manaCost && !!ev.spell.cast.manaCostPct;
    case AURA.MOD_DAMAGE_FROM_CASTER: return c.held?.source === ev.actor.id;
    case AURA.PROC_TRIGGER_SPELL: case PROC_TRIGGER_SPELL_WITH_VALUE:
      checkExtraAttacks(c.spell, e);
      return true;
    default: return true;
  }
}

const ppmNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: procs per minute are not built`); };
const stacksNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: stacks as charges (SA l.2460–2463) are not built`); };
const passiveChargesNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: a passive aura with proc charges is not built`); };
const equipmentNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: the equipment check of a passive item aura (SA l.2349–2387) is not built`); };
/** The equipment check (SA l.2349–2387) applies: a player's passive item aura without SPELL_ATTR3_NO_PROC_EQUIP_REQUIREMENT. */
const needsEquipment = (record: SpellRecord, player: boolean): boolean =>
  recordHasAttr(record, ATTR.PASSIVE) && player && record.itemClass !== -1 && !recordHasAttr(record, NO_PROC_EQUIP_REQUIREMENT);

/** Aura::CalcProcChance (SA l.2398–2435): procs per minute only with a damage or heal info (l.2405). */
function procChance(c: Candidate, ev: ProcEvent): number {
  let chance = f(c.entry.chance);
  if (ev.damage !== null && c.entry.ppm) ppmNotBuilt(c.spell);
  // Player::ApplySpellMod(GetId(), SPELLMOD_CHANCE_OF_SUCCESS) of the caster (l.2425–2427).
  if (!recordHasAttr(c.record, IGNORE_CASTER_MODIFIERS)) chance = spellMod(c.record, OP.CHANCE_OF_SUCCESS, chance, auraEffectsOf(c.caster), f);
  if ((c.entry.attributes & ATTR_P.REDUCE_PROC_60) && ev.actor.level > 60) chance = Math.max(0, f(f(1 - f(f(ev.actor.level - 60) / 30)) * chance));
  return chance;
}

/** Aura::GetProcEffectMask (SA l.2262–2396): the effects that proc, or 0. */
function procEffectMask(world: World, c: Candidate, ev: ProcEvent): number {
  const { entry, record } = c;
  if (ev.cast) {
    // Not from a spell its own proc triggered (l.2274–2275).
    if (ev.cast.triggeredBy === c.spell) return 0;
    // A triggered spell procs only auras that allow it (l.2277–2287).
    if (ev.cast.triggered && !recordHasAttr(record, ATTR.CAN_PROC_FROM_PROCS) && !(entry.attributes & ATTR_P.TRIGGERED_CAN_PROC)
        && !(ev.typeMask & AUTO_ATTACK) && !(ev.typeMask & (P.KILL | P.KILLED | P.DEATH)) && !(ev.spell && hasAttr(ev.spell, ATTR.NOT_A_PROC))) return 0;
  }
  // SPELL_AURA_MOD_STEALTH 16 (l.2295–2300).
  stealth(c.spell, record);
  if (c.held?.charges === 0) return 0;
  if (cooldownOf(c) > ev.at) return 0;
  if (!canSpellTriggerProcOnEvent(entry, ev)) return 0;
  // The cast must have taken this aura's spell mod (l.2315–2321).
  if ((entry.attributes & ATTR_P.REQ_SPELLMOD) && (c.held?.charges !== undefined || (entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES)))
    if (!ev.cast || !ev.cast.applied.includes(c.key)) return 0;
  // Conditions (l.2323–2327) throw in procOf; then the script's DoCheckProc (l.2330).
  const script = scriptOf(c.spell);
  if (script?.checkProc && !hook(c.spell, () => script.checkProc!(callOf(world, c, ev)))) return 0;
  let mask = 0;
  for (const e of record.effects)
    if (AURA_EFFECTS.has(e.effect) && e.aura && !(entry.disableEffects & (1 << e.i)) && checkEffectProc(c, e, ev)) mask |= 1 << e.i;
  if (!mask) return 0;
  if (needsEquipment(record, c.holder.kind === "player")) equipmentNotBuilt(c.spell);
  return rollChance(unitRng(world, c.holder), procChance(c, ev)) ? mask : 0;
}

/**
 * HandleProcTriggerSpellAuraProc (SAE l.6935–6950) for DUMMY and PROC_TRIGGER_SPELL, HandleProcTriggerSpellWithValueAuraProc
 * (SAE l.6952–6971) for PROC_TRIGGER_SPELL_WITH_VALUE; nothing for the rest that AzerothCore leaves alone.
 */
function defaultProc(world: World, c: Candidate, e: EffectData, ev: ProcEvent): void {
  switch (e.aura) {
    case AURA.DUMMY: case AURA.PROC_TRIGGER_SPELL:
      // A trigger without a Spell.dbc entry is left (l.6946–6949); one the export lacks is an error in spellInfo.
      if (!e.trigger) return;
      // Cast with the triggering aura: its caster is the original caster (Unit::CastSpell U l.1387–1389).
      castTriggered(world, c.holder, c.holder === ev.actor ? ev.target : ev.actor, e.trigger, ev.at, { triggeredBy: c.spell, originalCaster: c.caster.id, byAura: { holder: c.holder, held: c.held, effect: e.i } });
      return;
    case PROC_TRIGGER_SPELL_WITH_VALUE: {
      // The holder casts the trigger at the proc target (the action target when it is the actor, else the actor), its
      // effect 0's base points the aura effect's amount (CastCustomSpell with basepoints0 = GetAmount(), triggered, with this
      // aura effect, l.6954–6965). A trigger without a Spell.dbc entry is left (l.6967–6970); one the export lacks is an
      // error in spellInfo.
      if (!e.trigger) return;
      const amount = callOf(world, c, ev).amount(e.i);
      castTriggered(world, c.holder, c.holder === ev.actor ? ev.target : ev.actor, e.trigger, ev.at,
        { amounts: { 0: amount }, triggeredBy: c.spell, originalCaster: c.caster.id, byAura: { holder: c.holder, held: c.held, effect: e.i } });
      return;
    }
    default:
      handleNotBuilt(c.spell, e);
  }
}

/**
 * Unit::SetCantProc (U l.13373–13382): while a unit's auras trigger from a triggered spell's event
 * (TRIGGERED_DISALLOW_PROC_EVENTS, part of TRIGGERED_FULL_MASK, U l.12612–12615), or one aura with
 * SPELL_ATTR3_INSTANT_TARGET_PROCS triggers (l.12623–12624), a spell hitting that unit raises no HIT procs
 * (S l.2703). Only held during one synchronous trigger, so it never outlives the call.
 */
const procDeep = new WeakMap<Unit, number>();
/** Unit::CanProc (Unit.h l.1574). */
export const canProc = (unit: Unit): boolean => !procDeep.get(unit);
function withCantProc(unit: Unit, apply: boolean, run: () => void): void {
  if (!apply) { run(); return; }
  procDeep.set(unit, (procDeep.get(unit) ?? 0) + 1);
  try { run(); } finally { procDeep.set(unit, procDeep.get(unit)! - 1); }
}

/** One holder's auras for one event: checked and prepared, all before any triggers (U l.12531–12566). */
function prepare(world: World, holder: Unit, ev: ProcEvent): [number, Candidate][] {
  const out: [number, Candidate][] = [];
  for (const c of candidatesOf(world, holder)) {
    const mask = procEffectMask(world, c, ev);
    if (!mask) {
      if (recordHasAttr(c.record, ATTR.PROC_COOLDOWN_ON_FAILURE)) setCooldown(c, ev.at);
      continue;
    }
    if (c.entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES) stacksNotBuilt(c.spell);
    // A sheet's passive aura has no charges here; AzerothCore would give it the entry's and remove it with the last.
    if (!c.held && c.entry.charges) passiveChargesNotBuilt(c.spell);
    // Aura::PrepareProcToTrigger (SA l.2241–2260): one charge, and the cooldown. Its script hook (DoPrepareProc) is not built: no S1 script has one.
    if (c.held?.charges && !(ev.spell && hasAttr(ev.spell, ATTR.DO_NOT_CONSUME_RESOURCES))) c.held.charges--;
    setCooldown(c, ev.at);
    out.push([mask, c]);
  }
  return out;
}

/** Aura::TriggerProcOnEvent and ConsumeProcCharges (SA l.2437–2470). */
function trigger(world: World, mask: number, c: Candidate, ev: ProcEvent): void {
  // Removed since it was prepared (U l.12619–12620).
  if (c.held && !c.holder.auras.includes(c.held)) return;
  withCantProc(c.holder, recordHasAttr(c.record, INSTANT_TARGET_PROCS), () => {
    const script = scriptOf(c.spell), call = callOf(world, c, ev);
    if ((script?.proc ? hook(c.spell, () => script.proc!(call)) : undefined) !== "prevent")
      for (const e of c.record.effects) {
        if (!(mask & (1 << e.i))) continue;
        const effectProc = script?.effectProc?.[e.i];
        if (effectProc && hook(c.spell, () => effectProc(call)) === "prevent") continue;
        outsideScripts(() => defaultProc(world, c, e, ev));
      }
    // ConsumeProcCharges: the last charge spent removes it (Aura::Remove, AURA_REMOVE_BY_DEFAULT).
    if (c.held?.charges === 0 && c.holder.auras.includes(c.held)) removeAuraEntry(world, c.holder, c.held, "default", ev.at);
  });
}

/** Unit::TriggerAurasProcOnEvent (U l.12574–12637): the actor's auras, then the action target's. */
function raise(world: World, actorEv: ProcEvent, targetEv: ProcEvent | null, actorSide = true): void {
  const mine = actorSide ? prepare(world, actorEv.actor, actorEv) : [];
  const theirs = targetEv && targetEv.typeMask && targetEv.target ? prepare(world, targetEv.target, targetEv) : [];
  // A triggered spell's event: its holders cannot proc while they trigger (IsProcDisabled, U l.12612–12615).
  const disable = actorEv.cast?.triggered === true;
  withCantProc(actorEv.actor, disable, () => { for (const [mask, c] of mine) trigger(world, mask, c, actorEv); });
  if (theirs.length) withCantProc(targetEv!.target!, disable, () => { for (const [mask, c] of theirs) trigger(world, mask, c, targetEv!); });
}

/**
 * What procEffectMask, prepare and trigger would throw for this aura at some event, checked without one (runner.ts
 * enableCaster), with the same errors: conditions on its proc (procOf), PROC_ATTR_REQ_EXP_OR_HONOR, stealth, its
 * script, each proc effect's check (CheckEffectProc) and default handler (HandleProc), the equipment check of a
 * player's passive item aura, procs per minute (refused here for every candidate, which is stricter than a fight: there
 * only an event with damage info refuses them), stacks as charges, a sheet's passive aura with charges.
 * `passive`: a sheet's aura (no entry held); `player`: its holder is a player. Returns the spells its effects' default
 * handlers cast (DUMMY and PROC_TRIGGER_SPELL, SAE l.6935–6950; PROC_TRIGGER_SPELL_WITH_VALUE, l.6952–6971); a script may prevent them, so the list may hold more
 * than a fight casts, never less. A script's own hooks are AzerothCore's code, built with it (scripts/).
 */
export function checkProcAura(id: number, passive: boolean, player: boolean): number[] {
  const record = recordOf(id);
  if (!record) throw new Error(`aura ${id}: its record is not exported (node tools/character-data.ts)`);
  const entry = procOf(id);
  if (!entry) return [];
  reqExpOrHonor(entry);
  stealth(id, record);
  scriptOf(id);
  // Stricter than a fight, which refuses procs per minute only at an event with damage info (procChance): no candidate
  // may have them.
  if (entry.ppm) ppmNotBuilt(id);
  if (entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES) stacksNotBuilt(id);
  if (passive && entry.charges) passiveChargesNotBuilt(id);
  if (needsEquipment(record, player)) equipmentNotBuilt(id);
  const triggers: number[] = [];
  for (const e of record.effects) {
    if (!AURA_EFFECTS.has(e.effect) || !e.aura || entry.disableEffects & (1 << e.i)) continue;
    checkNotBuilt(id, e);
    handleNotBuilt(id, e);
    if (e.aura === AURA.PROC_TRIGGER_SPELL || e.aura === PROC_TRIGGER_SPELL_WITH_VALUE) checkExtraAttacks(id, e);
    if ((e.aura === AURA.DUMMY || e.aura === AURA.PROC_TRIGGER_SPELL || e.aura === PROC_TRIGGER_SPELL_WITH_VALUE) && e.trigger) triggers.push(e.trigger);
  }
  return triggers;
}

/**
 * The flags the proc events of this spell's cast raise, as procCast, procFinish, procHit and procPeriodic give them,
 * with their errors (a spell whose positivity is not checked, a melee or ranged spell): `done` on the caster; `taken`
 * on the hit target, with TAKEN_DAMAGE for school damage (procHit's struck target); a periodic-damage aura adds
 * DONE_PERIODIC and, on its holder, TAKEN_PERIODIC and TAKEN_DAMAGE.
 */
export function procFlagsOf(spell: SpellInfo): { done: number; taken: number } {
  let [done, taken] = classFlags(spell, isPositiveSpell(spell));
  if (spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || WEAPON_EFFECTS.has(e.effect))) taken |= P.TAKEN_DAMAGE;
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE)) { done |= P.DONE_PERIODIC; taken |= P.TAKEN_PERIODIC | P.TAKEN_DAMAGE; }
  return { done, taken };
}

/**
 * Whether an event with these flags, of one of these spells, may meet the entry: the static part of
 * SpellMgr::CanSpellTriggerProcOnEvent (SM l.887–957): a flag in common and, for the spell flags, the school and the
 * family mask of one of the spells. True for more events than a fight raises, never for fewer.
 */
export function canMeet(entry: ProcEntry, flags: number, spells: readonly SpellInfo[]): boolean {
  const met = entry.procFlags & flags;
  if (!met) return false;
  if (met & ~SPELL_FLAGS) return true;
  return spells.some((s) => (!entry.schoolMask || (s.school & entry.schoolMask) !== 0) && isAffected(s, entry.family, entry.familyMask));
}

/**
 * The spells whose positivity has been checked against SpellInfo::IsPositive (SI l.1282–1285, from _IsPositiveEffect
 * SI l.3057–3262 per effect): for each, the simplified rule below gives the code's answer.
 * - The kit (negative): 42833 Fireball, 42891 Pyroblast, 42859 Scorch, 42873 Fire Blast, 55360 Living Bomb,
 *   55362 its explosion.
 * - Triggered and scripted (S1b Task 4): 12536, 48108, 29077, 44450, 67545, 70753, 71601, 71600, 71605 (positive);
 *   22959, 12654 (negative).
 * - Evocation 12051 (S1b Task 9, positive): Mechanic 0, no SPELL_ATTR0_AURA_IS_DEBUFF (Attributes 0x10000), no stealth;
 *   its OBS_MOD_POWER and OBS_MOD_HEALTH effects fall to the default of the aura switch (SI l.3115–3246), and their
 *   target TARGET_UNIT_CASTER is positive (_IsPositiveTarget SI l.3274–3295); no trigger; no spell_custom_attr row.
 * - Blood Strike 49930 (S2a1, negative): its effects (NORMALIZED_WEAPON_DMG, WEAPON_PERCENT_DAMAGE) target
 *   TARGET_UNIT_TARGET_ENEMY 6, negative (_IsPositiveTarget SI l.3274–3295); no aura, no trigger, no spell_custom_attr row
 *   (checked 23 Nov 2026).
 * - Rune Tap 48982 (S2a2, positive): one HEAL_PCT effect on TARGET_UNIT_CASTER 1 (_IsPositiveTarget SI l.3274–3295), no aura,
 *   no trigger, no spell_custom_attr row (checked 23 Nov 2026).
 * - Plague Strike 49921, Icy Touch 49909 (S2a2, negative): every effect targets TARGET_UNIT_TARGET_ENEMY 6; their triggers
 *   are the diseases below; no spell_custom_attr row (checked 23 Nov 2026).
 * - Blood Plague 55078, Frost Fever 55095 (S2a2, negative): PERIODIC_DAMAGE (and Frost Fever's MOD_MELEE_HASTE and
 *   MOD_RANGED_HASTE −15, slows) on TARGET_UNIT_TARGET_ENEMY 6, negative in _IsPositiveEffect (SI l.3115–3246); no
 *   spell_custom_attr row (Frost Fever's spell_group 1059 is no positivity rule; checked 23 Nov 2026).
 * - Icy Talons' buff 58578 (S2a2, positive): MOD_MELEE_HASTE +20 on TARGET_UNIT_CASTER 1, no trigger, no spell_custom_attr
 *   row (checked 23 Nov 2026).
 * - Heart Strike 55262, Death Strike 49924 (S2a2, negative): every effect (the weapon effects, Death Strike's DUMMY) targets
 *   TARGET_UNIT_TARGET_ENEMY 6; no aura, no trigger, no spell_custom_attr row (checked 23 Nov 2026).
 * - Death Strike's heal 45470 (S2a2, positive): one HEAL effect on TARGET_UNIT_CASTER 1, no aura, no trigger, no
 *   spell_custom_attr row (checked 23 Nov 2026).
 * - Blood Boil 49941 (S2a2, negative): SCHOOL_DAMAGE only, which cannot be positive (SI l.3091–3104), on TARGET_DEST_CASTER 18
 *   with TARGET_UNIT_DEST_AREA_ENEMY 16; no trigger, no spell_custom_attr row (checked 23 Nov 2026).
 * - Blood Boil's runic power 65658 (S2a2, positive): one ENERGIZE on TARGET_UNIT_CASTER 1, no aura, no trigger, no
 *   spell_custom_attr row (checked 23 Nov 2026).
 * - Death and Decay 49938 (S2a2, negative): SPELL_ATTR0_AURA_IS_DEBUFF (Attributes 0x04000000, SI l.3059–3061), and its
 *   PERSISTENT_AREA_AURA's target TARGET_DEST_DYNOBJ_ENEMY 28 is negative (_IsPositiveTarget SI l.3274–3295); no
 *   spell_custom_attr row (checked 23 Nov 2026).
 * - Death and Decay's damage 52212 (S2a2, negative): AURA_IS_DEBUFF and SCHOOL_DAMAGE only (its TARGET_UNIT_TARGET_ANY 25 is
 *   no negative target); no spell_custom_attr row (checked 23 Nov 2026).
 * - Rune Strike 56815, Dark Command 56222 (S2a2, negative): every effect (the weapon effects; ATTACK_ME and MOD_TAUNT)
 *   targets TARGET_UNIT_TARGET_ENEMY 6 (_IsPositiveTarget SI l.3274–3295); no trigger, no spell_custom_attr row (checked
 *   23 Nov 2026).
 * - Rune Strike's charge 56817 and the relic's Precognition 71229 (S2a2, positive): a DUMMY and a MOD_RATING +44 on
 *   TARGET_UNIT_CASTER 1, no AURA_IS_DEBUFF (Attributes 0x180 and 0), no trigger, no spell_custom_attr row (checked
 *   23 Nov 2026).
 * - Vampiric Blood 55233, Icebound Fortitude 48792, Frost Presence 48263 and 61261, Blade Barrier's 64859 (S2a2 Task 11,
 *   positive): every effect on TARGET_UNIT_CASTER 1; no AURA_IS_DEBUFF (Attributes 0x50010, 0x40010, 0xA9050010, 0xA9050090,
 *   0x50010); MOD_HEALING_PCT +35 (not below 0, l.3124–3130), MECHANIC_IMMUNITY of the stun 12 (not bandage, shield, mount or
 *   invulnerability, l.3193–3207), ADD_PCT_MODIFIER of op 2 (not SPELLMOD_COST, l.3209–3237), MOD_DAMAGE_PERCENT_TAKEN,
 *   MOD_INCREASE_HEALTH, MOD_THREAT, MOD_BASE_RESISTANCE_PCT, MOD_TOTAL_STAT_PERCENTAGE, DUMMY: no case; no spell_custom_attr
 *   row (checked 23 Nov 2026).
 * - Mind Freeze 47528 (S2a3, negative): INTERRUPT_CAST on TARGET_UNIT_TARGET_ENEMY 6 (_IsPositiveTarget SI l.3274–3295), no aura,
 *   no trigger, no spell_custom_attr row (checked 24 Nov 2026).
 * - Blood Tap 45529 and its 47804 Rune Test Spell (S2a3, positive): every effect on TARGET_UNIT_CASTER 1; no AURA_IS_DEBUFF
 *   (Attributes 0 and 0x10000); Blood Tap's ACTIVATE_RUNE, ENERGIZE and CONVERT_RUNE and 47804's DUMMY have no case in
 *   _IsPositiveEffect (SI l.3057–3262) and fall to the target's default; no spell_custom_attr row (checked 24 Nov 2026).
 * - Blood Armor 70654 (S2a3, positive), the T10 tank 4P bonus 70652's trigger, which Blood Tap's family flag 0x8 meets: its one
 *   effect MOD_DAMAGE_PERCENT_TAKEN −12 on TARGET_UNIT_CASTER 1 (no case, as Icebound Fortitude's); Attributes 0; no
 *   spell_custom_attr, spell_script_names or spell_linked_spell row (checked 24 Nov 2026).
 * - Empower Rune Weapon 47568 (S2a3, positive): every effect on TARGET_UNIT_CASTER 1 (two ACTIVATE_RUNE, the TRIGGER_SPELL of the
 *   absent 53258: no case); no AURA_IS_DEBUFF (Attributes 0x40000); no spell_custom_attr row (checked 24 Nov 2026).
 * - Pestilence 50842 (S2a3, negative): DUMMY, DUMMY and SCRIPT_EFFECT at the enemy targets 6, 47 and 53/16 (_IsPositiveTarget
 *   SI l.3274–3295); its Mechanic MECHANIC_INFECTED 22 has no positive case; no aura, no trigger; no spell_custom_attr row (checked
 *   24 Nov 2026).
 * - Molten Armor's 43044 (S2c1, negative), which Molten Armor 43046 casts at a melee attacker: its one effect SCHOOL_DAMAGE 170 on
 *   TARGET_UNIT_TARGET_ENEMY 6 (_IsPositiveTarget SI l.3274–3295); no aura; no spell_custom_attr or spell_script_names row
 *   (checked 23 Nov 2026).
 * - Invigorated 71575 (S2c1 Task 8, positive), the ICC 10 tank trinket 71576's proc: its one effect MOD_STAT of stamina +24 on
 *   TARGET_UNIT_CASTER 1 (MOD_STAT is negative only below 0, SI l.3121–3129); Attributes 0, no Mechanic; no spell_custom_attr,
 *   spell_script_names, spell_linked_spell or spell_group row (checked 23 Nov 2026).
 * - Death Coil 49895 (S2c1 Task 12, **positive**): its one effect DUMMY on TARGET_UNIT_TARGET_ANY 25, which _IsPositiveTarget
 *   (SI l.3274–3295) does not list, and DUMMY has no case in _IsPositiveEffect; no AURA_IS_DEBUFF (Attributes 0x40000), no
 *   Mechanic, no trigger; the empty effects 1 and 2 are positive too (_IsPositiveSpell SI l.3264–3271). No spell_custom_attr row
 *   (checked 24 Nov 2026). It still rolls its hit at an enemy (SpellHitResult O l.3760–3766: the positive pass is for a target
 *   that is not hostile; cast.ts rollHit). The one positive spell here whose target is not the caster (POSITIVE_AT_TARGET).
 * - Death Coil's damage 47632 (S2c1 Task 12, negative): its one effect SCHOOL_DAMAGE on TARGET_UNIT_TARGET_ENEMY 6 (school damage
 *   only is never positive, SI l.3086–3100); no spell_custom_attr row (checked 24 Nov 2026).
 * Tasks that add spells check them and add them here.
 */
export const POSITIVITY_CHECKED: Set<number> = new Set([42833, 42891, 42859, 42873, 55360, 55362, 12536, 48108, 22959, 29077, 44450, 67545, 70753, 71601, 71600, 71605, 12654, 12051, 49930, 48982,
  49921, 49909, 55078, 55095, 58578, 55262, 49924, 45470, 49941, 65658, 49938, 52212,
  56815, 56222, 56817, 71229, 55233, 48792, 48263, 61261, 64859, 47528, 45529, 47804, 70654, 47568, 50842, 43044, 71575, 49895, 47632]);
/** The checked positive spells whose effects do not all target the caster (above: Death Coil 49895, TARGET_UNIT_TARGET_ANY). */
const POSITIVE_AT_TARGET: ReadonlySet<number> = new Set([49895]);

/**
 * SpellInfo::IsPositive for a checked spell: positive when every effect targets the caster, or one of POSITIVE_AT_TARGET; any
 * other spell is an error.
 */
export function isPositiveSpell(spell: SpellInfo): boolean {
  if (!POSITIVITY_CHECKED.has(spell.id)) throw new Error(`spell ${spell.id}: its positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262) is not checked; check it and add it to procs.ts POSITIVITY_CHECKED`);
  return POSITIVE_AT_TARGET.has(spell.id) || spell.effects.every((e) => e.target === 1);
}

/** The done and taken flags by damage class and positivity (S l.2789–2814, l.4113–4125). */
function classFlags(spell: SpellInfo, positive: boolean): [number, number] {
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC) return positive ? [P.DONE_SPELL_MAGIC_DMG_CLASS_POS, P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS] : [P.DONE_SPELL_MAGIC_DMG_CLASS_NEG, P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG];
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return positive ? [P.DONE_SPELL_NONE_DMG_CLASS_POS, P.TAKEN_SPELL_NONE_DMG_CLASS_POS] : [P.DONE_SPELL_NONE_DMG_CLASS_NEG, P.TAKEN_SPELL_NONE_DMG_CLASS_NEG];
  // prepareDataForTriggerSystem (S l.2314–2321): a melee spell's done flags with its hand's, the taken one.
  if (spell.cast.dmgClass === DMG_CLASS.MELEE)
    return [P.DONE_SPELL_MELEE_DMG_CLASS | (hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) ? P.DONE_OFFHAND_ATTACK : P.DONE_MAINHAND_ATTACK), P.TAKEN_SPELL_MELEE_DMG_CLASS];
  // prepareDataForTriggerSystem (S l.2322–2334): a ranged spell's (a boss module's Blood Nova 72380); an auto-repeat one
  // (SPELL_ATTR2_AUTO_REPEAT, a ranged auto attack) is not built.
  if (spell.cast.dmgClass === DMG_CLASS.RANGED) {
    if (hasAttr(spell, AUTO_REPEAT)) throw new Error(`spell ${spell.id}: procs of auto-repeat ranged spells are not built`);
    return [P.DONE_SPELL_RANGED_DMG_CLASS, P.TAKEN_SPELL_RANGED_DMG_CLASS];
  }
  throw new Error(`spell ${spell.id}: damage class ${spell.cast.dmgClass} is not one of SpellDmgClass`);
}
/** SPELL_ATTR2_AUTO_REPEAT (SD l.449). */
const AUTO_REPEAT = { ex: 2, bit: 0x00000020 };

/**
 * A boss module's damage spell hitting a runner unit (spells/taken.ts moduleDamage), the victim's side of
 * DoAllEffectOnTarget's HIT (S l.2771–2990) or of a periodic tick (SAE l.6436–6456):
 * - a direct hit: the taken flags of its damage class, negative (every module damage spell targets the enemy: its effects'
 *   implicit targets are not the caster, SI _IsPositiveEffect), with TAKEN_DAMAGE when it dealt or an absorb took some
 *   (the launch's m_damage > 0, S l.2954); the hit mask NORMAL, with ABSORB for an absorbed one (U l.246–247): a module's
 *   spell rolls no hit and no crit of its own, but for its melee spells at players (melee.ts creatureSpellStrike), which bring
 *   their `result` (MISS, DODGE or PARRY, as procHit's: no damage, no TAKEN_DAMAGE), `crit` (CRITICAL), `blocked` (BLOCK) and
 *   `launched` (the damage after the taken step, before armour and block: m_damage at the launch, S l.8741);
 * - a tick: procPeriodic's taken side.
 * The module creature is the actor: a creature holding a proc aura that the hit's done flags meet (a creature's own runner
 * proc) is not built, an error.
 */
export function procModuleHit(world: World, source: Unit, victim: Unit, spell: SpellInfo,
  r: { damage: number; absorbed: number; periodic: boolean; result?: "hit" | "miss" | "dodge" | "parry"; crit?: boolean; blocked?: number; launched?: number }, at: number): void {
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS) || !canProc(victim)) return;
  const [done, taken] = r.periodic ? [P.DONE_PERIODIC, P.TAKEN_PERIODIC] : classFlags(spell, false);
  const actor = candidatesOf(world, source).find((c) => (c.entry.procFlags || c.record.procFlags) & done);
  if (actor) throw new Error(`${source.name} holds the proc aura ${actor.spell}: a creature's procs from a module's spell are not built`);
  const miss = r.result !== undefined && r.result !== "hit";
  const struck = !miss && (r.launched ?? r.damage + r.absorbed) > 0;
  const hitMask = r.periodic ? HIT.INTERNAL_DOT | (r.damage > 0 ? HIT.NORMAL : 0)
    : miss ? (r.result === "dodge" ? HIT.DODGE : r.result === "parry" ? HIT.PARRY : HIT.MISS) : (r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0);
  const base = { actor: source, target: victim, spellTypeMask: !miss && r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: hitMask | (r.absorbed ? HIT.ABSORB : 0), spell, school: spell.school, cast: null, damage: miss ? 0 : r.damage, at };
  raise(world, { ...base, typeMask: done }, { ...base, typeMask: taken | (struck ? P.TAKEN_DAMAGE : 0) });
}

/** The CAST phase (S l.4106–4145): after the launch, not for a triggered cast; NORMAL, + CRITICAL if a hit target crit. No action target. */
export function procCast(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, crit: boolean, at: number): void {
  if (ctx.triggered) return;
  raise(world, { actor: caster, target: null, typeMask: classFlags(spell, isPositiveSpell(spell))[0], spellTypeMask: TYPE.ALL, phase: PHASE.CAST,
    hitMask: HIT.NORMAL | (crit ? HIT.CRITICAL : 0), spell, school: spell.school, cast: ctx, damage: null, at }, null);
}

/** The FINISH phase (S l.4456–4494): after all targets, triggered casts too. No action target (it is a trap's only). */
export function procFinish(world: World, caster: Unit, spell: SpellInfo, ctx: CastContext, crit: boolean, at: number): void {
  raise(world, { actor: caster, target: null, typeMask: classFlags(spell, isPositiveSpell(spell))[0], spellTypeMask: TYPE.ALL, phase: PHASE.FINISH,
    hitMask: HIT.NORMAL | (crit ? HIT.CRITICAL : 0), spell, school: spell.school, cast: ctx, damage: null, at }, null);
}

/**
 * The HIT phase for one target (DoAllEffectOnTarget S l.2771–2990):
 * - nothing when the spell has SUPPRESS_CASTER_PROCS or the target cannot proc now (canEffectTrigger, S l.2703);
 *   SUPPRESS_TARGET_PROCS does not stop it (it only spares threat and combat, S l.3046, l.3180);
 * - negative when the launch gave the target damage (m_damage > 0), else as its effects are (S l.2774–2787);
 * - the hit mask of the damage info (U l.195–255): MISS, DODGE, PARRY or IMMUNE (l.225–227), else CRITICAL or NORMAL, with BLOCK for a
 *   blocked hit and ABSORB for an absorbed one (l.246–247); a spell without damage is NORMAL;
 * - TAKEN_DAMAGE for a target the launch gave damage (S l.2954), DAMAGE when damage was dealt, else NO_DMG_HEAL
 *   (U l.6613–6617).
 * `launched`: the damage at the launch (TargetInfo::damage), when it differs from the damage dealt; `result`: the hit
 * roll's (cast.ts HitResult); `blocked`: the points a block took off; `absorbed`: the points an absorb took.
 */
export function procHit(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext,
  r: { damage: number; crit: boolean; miss: boolean; launched?: number; result?: string; blocked?: number; absorbed?: number; heal?: number; gain?: number }, at: number): void {
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS) || !canProc(target)) return;
  if (r.heal !== undefined) {
    // A heal (S l.2827–2878): positive (m_healing > 0, S l.2778–2780); the HealInfo's hit mask CRITICAL or NORMAL, with
    // PROC_EX_NO_OVERHEAL when it healed something (l.2869–2870); the spell type HEAL for a heal above 0 (GetHeal, before
    // the overheal: U l.6613–6614), no damage info, no TAKEN_DAMAGE.
    const [done, taken] = classFlags(spell, true);
    const base = { actor: caster, target, spellTypeMask: r.heal > 0 ? TYPE.HEAL : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
      hitMask: (r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.gain ? HIT.NO_OVERHEAL : 0), spell, school: spell.school, cast: ctx, damage: null, heal: r.heal, at };
    raise(world, { ...base, typeMask: done }, { ...base, typeMask: taken });
    return;
  }
  const struck = !r.miss && (r.launched ?? r.damage) > 0;
  const [done, taken] = classFlags(spell, !struck && isPositiveSpell(spell));
  const base = { actor: caster, target, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: (r.miss ? (r.result === "dodge" ? HIT.DODGE : r.result === "parry" ? HIT.PARRY : r.result === "immune" ? HIT.IMMUNE : HIT.MISS) : struck && r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0)
      | (r.absorbed ? HIT.ABSORB : 0),
    spell, school: spell.school, cast: ctx, damage: r.miss ? 0 : r.damage, at };
  raise(world, { ...base, typeMask: done }, { ...base, typeMask: taken | (struck ? P.TAKEN_DAMAGE : 0) });
}

/**
 * A DoT's tick (SAE l.6436–6456): DONE_PERIODIC and TAKEN_PERIODIC, phase HIT, INTERNAL_DOT with CRITICAL or NORMAL when it
 * dealt damage (after the absorb), ABSORB when an absorb took some (l.6440–6441).
 */
export function procPeriodic(world: World, caster: Unit, holder: Unit, spell: SpellInfo, r: { damage: number; crit: boolean; absorbed?: number }, at: number): void {
  const base = { actor: caster, target: holder, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: HIT.INTERNAL_DOT | (r.damage > 0 ? (r.crit ? HIT.CRITICAL : HIT.NORMAL) : 0) | (r.absorbed ? HIT.ABSORB : 0), spell, school: spell.school, cast: null, damage: r.damage, at };
  raise(world, { ...base, typeMask: P.DONE_PERIODIC }, { ...base, typeMask: P.TAKEN_PERIODIC | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) });
}

/**
 * A white swing's procs (AttackerStateUpdate U l.2862–2864 → ProcSkillsAndAuras U l.6590–6622), phase HIT (the default,
 * Unit.h l.1577):
 * - the attacker's DONE_MELEE_AUTO_ATTACK and the hand's DONE_MAINHAND_ATTACK or DONE_OFFHAND_ATTACK (U l.1715–1722);
 * - the victim's TAKEN_MELEE_AUTO_ATTACK, with TAKEN_DAMAGE for damage (U l.1965);
 * - the hit mask of DamageInfo(CalcDamageInfo) (U l.115–180): BLOCK for a block, FULL_BLOCK (and no NORMAL) when the
 *   shield's value exceeded the damage (VICTIMSTATE_BLOCKS, l.1893–1897), ABSORB for an absorbed swing (HITINFO_PARTIAL_ABSORB
 *   or FULL_ABSORB, l.141–142; a full absorb, nothing left, nullifies it: no NORMAL or CRITICAL, l.150–151), MISS, DODGE,
 *   PARRY, CRITICAL, else NORMAL;
 * - the spell type DAMAGE for damage, else none (no spell, U l.6613–6617).
 * No spell: the school is the weapon's.
 */
export function procMelee(world: World, attacker: Unit, victim: Unit, hand: 0 | 1, r: { outcome: string; damage: number; blocked: number; fullBlock?: boolean; absorbed?: number }, school: number, at: number): void {
  const fullAbsorb = !!r.absorbed && r.damage === 0;
  const hitMask = (r.blocked ? HIT.BLOCK : 0) | (r.fullBlock ? HIT.FULL_BLOCK : 0) | (r.absorbed ? HIT.ABSORB : 0) | (r.outcome === "miss" ? HIT.MISS : r.outcome === "dodge" ? HIT.DODGE : r.outcome === "parry" ? HIT.PARRY
    : r.fullBlock || fullAbsorb ? 0 : r.outcome === "crit" ? HIT.CRITICAL : HIT.NORMAL);
  const base = { actor: attacker, target: victim, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : 0, phase: PHASE.HIT, hitMask, spell: null, school, cast: null, damage: r.damage, at };
  raise(world, { ...base, typeMask: P.DONE_MELEE_AUTO_ATTACK | (hand ? P.DONE_OFFHAND_ATTACK : P.DONE_MAINHAND_ATTACK) },
    { ...base, typeMask: P.TAKEN_MELEE_AUTO_ATTACK | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) });
}

/**
 * A model's or a charmed player's [I] melee hit that landed on a runner unit (spells/taken.ts moduleDamage, spell 0): the
 * victim's side of a white swing's procs (procMelee): TAKEN_MELEE_AUTO_ATTACK, with TAKEN_DAMAGE for damage (U l.1965), phase
 * HIT, the spell type DAMAGE for damage, no spell, the physical school; the hit mask NORMAL with ABSORB for an absorbed hit, a
 * full absorb without NORMAL (U l.141–151). The model's own roll (rollMelee's crit, block, crushing) does not reach here: the
 * creature's white swing on creatureTable brings its outcome (S2c1 Task 6). Molten Armor 43046 thus casts 43044 at the
 * attacker, as AzerothCore's swing does. The attacker's side (DONE_MELEE_AUTO_ATTACK, DONE_MAINHAND_ATTACK):
 * - a runner attacker or a creature holding a proc aura those flags meet is an error (not built);
 * - a MODELS attacker (a charmed bot of the models, bots.ts) has none: its procs are its [I] figure's, as on every model hit
 *   (combat.ts dealDamage runs no attacker procs for a model), so its sheet's passives (a rogue's Blade Twisting 31126) are
 *   not raised. An open point (runner.ts, S2c1).
 */
export function procModelMelee(world: World, attacker: Unit, victim: Unit, r: { damage: number; absorbed: number }, at: number): void {
  if (!canProc(victim)) return;
  const done = P.DONE_MELEE_AUTO_ATTACK | P.DONE_MAINHAND_ATTACK;
  // A MODELS player (a charmed bot) raises no attacker side; a runner unit or a creature does, and its done procs are not built.
  const actorSide = attacker.kind !== "player" || casterState(attacker) !== undefined;
  const actor = actorSide ? candidatesOf(world, attacker).find((c) => (c.entry.procFlags || c.record.procFlags) & done) : undefined;
  if (actor) throw new Error(`${attacker.name} holds the proc aura ${actor.spell}: the attacker's procs of a model's melee hit are not built`);
  const fullAbsorb = r.absorbed > 0 && r.damage === 0;
  const base = { actor: attacker, target: victim, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : 0, phase: PHASE.HIT,
    hitMask: (r.absorbed ? HIT.ABSORB : 0) | (fullAbsorb ? 0 : HIT.NORMAL), spell: null, school: 1, cast: null, damage: r.damage, at };
  raise(world, { ...base, typeMask: done }, { ...base, typeMask: P.TAKEN_MELEE_AUTO_ATTACK | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) }, actorSide);
}

/** The event's spell, for a script that reads it where AzerothCore's own check holds it: an error naming the aura when there is none (a white swing). */
export function eventSpell(c: ProcCall): SpellInfo {
  if (!c.ev.spell) throw new Error(`aura ${c.spell}: its script reads the event's spell, and a white swing has none`);
  return c.ev.spell;
}
