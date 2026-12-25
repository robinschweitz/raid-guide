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
import { extraAttackProcRefused, noteExtraAttackSpell } from "./extraAttacks.ts";
import { emit, inWorld } from "../world.ts";
import { unitRng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, dataGeneration, DMG_CLASS, EFFECT, enchantProcOf, hasAttr, isAbsentSpell, moduleSpellInfo, procConditionsOf, procOf, recordHasAttr, recordOf, scriptNamesOf, spellInfo, WEAPON_EFFECTS, type EffectData, type EnchantProcEntry, type ProcCondition, type ProcEntry, type SpellInfo, type SpellRecord } from "./data.ts";
import { applyModF, AURA, auraKey, auraModsOf, heldAmount, isAffected, OP, passiveKey, spellMod, spellModsOfOp, type CastContext } from "./mods.ts";
import { isEnemyOf, mostHpMissingInRaid } from "./friendly.ts";
import { rollChance } from "./rolls.ts";
import { auraScripts, castHooks, inScript, outsideScripts, positivity as positivityHook, provisionHooks, requireScript, type AuraScript, type HitOpts, type ProcCall } from "./hooks.ts";
import { castTriggered, isLaunching, procTriggerDamage } from "./cast.ts";
import { isImmuneToDamage } from "./immunity.ts";
import { casterState } from "./state.ts";
import { addComboPoints } from "./combo.ts";
import { hasAuraEffect } from "./scripts/common.ts";
import { isPeriodicDamage } from "./taken.ts";
import type { DamageExtra } from "../combat.ts";
import { getAttackTime } from "./swing.ts";
import { attackTypeOf, creatureOf, isRangedWeaponSpell } from "./melee.ts";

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
export const HIT = { NORMAL: 0x1, CRITICAL: 0x2, MISS: 0x4, FULL_RESIST: 0x8, DODGE: 0x10, PARRY: 0x20, BLOCK: 0x40, EVADE: 0x80, IMMUNE: 0x100, DEFLECT: 0x200, ABSORB: 0x400, FULL_BLOCK: 0x2000, INTERNAL_DOT: 0x1000000,
  /** PROC_EX_NO_OVERHEAL (SMH l.218), which a heal that healed something adds to its hit mask (S l.2869–2870). */
  NO_OVERHEAL: 0x80000,
  /** PROC_EX_INTERNAL_HOT (SMH l.225), which a HoT tick passes (SAE l.6731). */
  INTERNAL_HOT: 0x2000000 } as const;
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
  /**
   * DamageInfo::GetUnmitigatedDamage (U l.290–293): the damage + cleanDamage (armour, glancing, block, resilience) + absorb + resist;
   * set by a player's white swing and a direct spell hit, absent elsewhere (a script that needs it there throws).
   */
  unmitigated?: number;
  /** A white swing's hand (CalcDamageInfo::attackType: 0 the main hand, 1 the off hand); absent for a spell's event. */
  hand?: 0 | 1;
  /** HealInfo::GetHeal of a heal's event (the heal after absorbs, before the overheal). */
  heal?: number;
  /** HealInfo::GetEffectiveHeal of a heal's event: the gain, set by Unit::HealBySpell (U l.8178–8179); absent where not given. */
  gain?: number;
  /** HealInfo::GetHealBeforeTakenMods of a spell heal's event (S l.2836–2846; Beacon of Light). */
  healBeforeTaken?: number;
  at: number;
}

/** Acore::XP::GetGrayLevel (Formulas.h l.46–61), in uint8 arithmetic (integer division): at level 80, 80 − 9 = 71. */
export function grayLevel(level: number): number {
  if (level <= 5) return 0;
  if (level <= 39) return level - 5 - Math.floor(level / 10);
  if (level <= 59) return level - 1 - Math.floor(level / 5);
  return level - 9;
}

/** CREATURE_TYPE_CRITTER 8 and CREATURE_TYPE_TOTEM 11 (SD), CREATURE_FLAG_EXTRA_NO_XP (CreatureData.h l.46–77). */
const CREATURE_TYPE_CRITTER = 8, CREATURE_TYPE_TOTEM = 11, FLAG_EXTRA_NO_XP = 0x40;

/**
 * Player::isHonorOrXPTarget (P l.13006–13020) by numbers: false at or below the actor's gray level (the victim's GetLevel, not the level
 * for the target); for a creature also false for a critter (IsCritter: its type) or a CREATURE_FLAG_EXTRA_NO_XP creature. A pet is
 * isHonorOrXPTarget's case (a unit's kind); a totem is UNIT_MASK_TOTEM there, not built: a creature of the totem type is an error (S8a1 Task 11). `name` names the
 * victim in that error.
 */
export function xpOrHonorTarget(actorLevel: number, victimLevel: number, creature: { type: number; flagsExtra: number } | null, name = "the victim"): boolean {
  if (victimLevel <= grayLevel(actorLevel)) return false;
  if (!creature) return true;
  if (creature.type === CREATURE_TYPE_TOTEM) throw new Error(`${name}: a totem (UNIT_MASK_TOTEM) in isHonorOrXPTarget is not built`);
  return creature.type !== CREATURE_TYPE_CRITTER && (creature.flagsExtra & FLAG_EXTRA_NO_XP) === 0;
}

/**
 * The same for units: the victim's own level (GetLevel), its creature data (melee.ts creatureOf) unless it is a player. A pet (kind "pet",
 * S8a2 pet.ts) is a creature whose IsPet is true: false (P l.13014–13016), whatever its level.
 */
export function isHonorOrXPTarget(world: World, actor: Unit, victim: Unit): boolean {
  if (victim.kind === "pet") return false;
  return xpOrHonorTarget(actor.level, victim.level, victim.kind === "player" ? null : creatureOf(world, victim), victim.name);
}

/**
 * SpellMgr::CanSpellTriggerProcOnEvent (SM l.887–957). PROC_ATTR_REQ_EXP_OR_HONOR (SM l.893–897; S12a2, S8a1 Task 11): a player actor's
 * action target must be isHonorOrXPTarget; it needs the world (the victim's creature data), an error without it.
 */
export function canSpellTriggerProcOnEvent(entry: ProcEntry, ev: ProcEvent, world?: World): boolean {
  if (!(ev.typeMask & entry.procFlags)) return false;
  if ((entry.attributes & ATTR_P.REQ_EXP_OR_HONOR) && ev.actor.kind === "player" && ev.target) {
    if (!world) throw new Error("PROC_ATTR_REQ_EXP_OR_HONOR needs the world (the victim's creature data; canSpellTriggerProcOnEvent's third argument)");
    if (!isHonorOrXPTarget(world, ev.actor, ev.target)) return false;
  }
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

/** An aura that may proc: a held aura (its source the caster), or a passive one of the sheet (its holder the caster; a received buff's, its provider). */
export interface Candidate { holder: Unit; spell: number; record: SpellRecord; held: Aura | null; key: string; entry: ProcEntry; caster: Unit }

/**
 * The holder's auras with a proc entry, in spell-id order (AuraApplicationMap, a flat_multimap, Unit.h l.679), passive ones before held ones of one id.
 * `heldOnly`: without the sheet's passives (a model unit's taken procs, procModelVictim).
 */
export function candidatesOf(world: World, holder: Unit, heldOnly = false): Candidate[] {
  const held: Candidate[] = [];
  for (const aura of holder.auras) {
    const c = heldCandidate(world, holder, aura);
    if (c) held.push(c);
  }
  // Array.prototype.sort is stable: one id keeps the held in the order they came; merged after the passive ones of one id, as a stable sort
  // of the passive ones then the held ones would order them.
  held.sort((a, b) => a.spell - b.spell);
  const passive = heldOnly ? [] : passiveCandidates(world, holder);
  if (!passive.length) return held;
  const out: Candidate[] = [];
  let i = 0, j = 0;
  while (i < passive.length && j < held.length) out.push(held[j]!.spell < passive[i]!.spell ? held[j++]! : passive[i++]!);
  while (i < passive.length) out.push(passive[i++]!);
  while (j < held.length) out.push(held[j++]!);
  return out;
}

/**
 * The sheet's passive candidates in spell-id order, kept per holder while their inputs are the same (the engine-speed criterion, 13 Dec 2026:
 * made afresh at every proc event, a twentieth of a scenario's time): the sheet's aura list, the received buffs (a list replaced whole,
 * received.ts setReceived), the world (a provider's unit) and the data's generation (a test's definition, data.ts dataGeneration). Frozen, so
 * that no reader can change a shared one.
 */
interface PassiveCandidates { world: World; auras: readonly number[] | undefined; received: Unit["received"]; generation: number; list: readonly Candidate[] }
const passiveCache = new WeakMap<Unit, PassiveCandidates>();
function passiveCandidates(world: World, holder: Unit): readonly Candidate[] {
  const auras = holder.sheet?.auras, generation = dataGeneration();
  const hit = passiveCache.get(holder);
  if (hit && hit.world === world && hit.auras === auras && hit.received === holder.received && hit.generation === generation) return hit.list;
  const out: Candidate[] = [];
  for (const spell of auras ?? []) {
    const record = recordOf(spell), entry = record && procOf(spell);
    // A received buff (character/received.ts) is its provider's aura on the holder: Aura::GetCaster is the provider (S5b Task 25; the S5a3
    // gap: Focus Magic's script reads it, MAG l.597–606). A provider gone from the world is an error (a received buff keeps its unit id).
    const from = holder.received?.find((r) => r.spell === spell)?.from;
    const caster = from == null ? holder : world.units[from];
    if (!caster) throw new Error(`${holder.name}: received buff ${spell} from unit ${from}, which is not in the world`);
    if (record && entry) out.push(Object.freeze({ holder, spell, record, held: null, key: passiveKey(spell), entry, caster }));
  }
  // Array.prototype.sort is stable: one id keeps the sheet's order.
  const list = Object.freeze(out.sort((a, b) => a.spell - b.spell));
  passiveCache.set(holder, { world, auras, received: holder.received, generation, list });
  return list;
}

/**
 * A held aura's candidate, kept per entry while its inputs are the same (as passiveCandidates): the holder, the entry's spell, source and time
 * applied (its key), the world (its caster's unit) and the data's generation. Frozen. Undefined for an aura without a record or proc entry.
 */
interface HeldCandidate { holder: Unit; world: World; spell: number; source: number; since: number | undefined; generation: number; candidate: Candidate | undefined }
const heldCache = new WeakMap<Aura, HeldCandidate>();
function heldCandidate(world: World, holder: Unit, aura: Aura): Candidate | undefined {
  const generation = dataGeneration();
  const hit = heldCache.get(aura);
  if (hit && hit.holder === holder && hit.world === world && hit.spell === aura.spell && hit.source === aura.source && hit.since === aura.since && hit.generation === generation)
    return hit.candidate;
  const record = recordOf(aura.spell), entry = record && procOf(aura.spell);
  const candidate = record && entry ? Object.freeze({ holder, spell: aura.spell, record, held: aura, key: auraKey(holder.id, aura), entry, caster: world.units[aura.source] ?? holder }) : undefined;
  heldCache.set(aura, { holder, world, spell: aura.spell, source: aura.source, since: aura.since, generation, candidate });
  return candidate;
}

/**
 * Every built script's proc hooks of one kind on the aura (S12a1 Task 8; Fable, 6 Dec 2026, the S12a1 plan's Q3): "check" is DoCheckProc,
 * "proc" OnProc, a number OnEffectProc of that effect. Each runs inside its own script (hooks.ts inScript: its casts must be declared).
 * spell_script_names is a multimap (ObjectMgr.cpp l.6400): Blessing of Sanctuary's two scripts, Rime's spell_dk_rime and
 * spell_gen_no_offhand_proc.
 * - Aura::CallScriptCheckProcHandlers (SA l.2758–2772) calls every loaded script's DoCheckProc and ANDs them without a short cut: each is
 *   called even after one returned false, so a hook that draws from a random stream still draws. The result: whether all passed.
 * - Every script's OnProc (CallScriptProcHandlers SA l.2810–2825, from TriggerProcOnEvent l.2439) and every script's OnEffectProc of the
 *   effect (CallScriptEffectProcHandlers l.2840–2857, from AuraEffect::HandleProc SAE l.1310–1312) run; a PreventDefaultAction of any
 *   prevents the default. The result: whether one prevented.
 * - The order is spell_script_names' as exported [I]: the server loads one aura's scripts from an unordered query. It matters only when two
 *   scripts both draw from a random stream, or both prevent, within one kind of hook: an error until such a pair is met, never an order
 *   picked silently.
 * Every script of the aura must be built (requireScript), with proc hooks or not.
 */
/**
 * Script pairs whose hooks of one kind both prevent the default but whose order cannot be seen (sorted names joined by "+"):
 * - Improved Shadowform's 47570 (spell_script_names -47569 spell_pri_imp_shadowform and 47570 spell_pri_improved_shadowform; the Shadow
 *   Priest, 11 Dec 2026): in OnEffectProc only spell_pri_imp_shadowform draws (its roll_chance_i, PRI l.1205), and both only call
 *   RemoveMovementImpairingAuras(true) (PRI l.1153, l.1206), which a second call finds nothing for: the same draws, removals and events
 *   in either order.
 */
const ORDER_FREE_PREVENTS: ReadonlySet<string> = new Set(["spell_pri_imp_shadowform+spell_pri_improved_shadowform"]);

function runProcScripts(world: World, c: Candidate, ev: ProcEvent, kind: "check" | "proc" | number): boolean {
  const hooks: (readonly [string, (call: ProcCall) => unknown])[] = [];
  for (const name of scriptNamesOf(c.spell)) {
    const s = requireScript("aura", c.spell, name, "aura") as AuraScript;
    const h = kind === "check" ? s.checkProc : kind === "proc" ? s.proc : s.effectProc?.[kind];
    if (h) hooks.push([name, h as (call: ProcCall) => unknown]);
  }
  if (!hooks.length) return kind === "check";
  const call = callOf(world, c, ev);
  // The random streams a hook can draw from: the world's and every unit's (made on first use: a new one counts as a draw).
  const streams = (): string => [world.rng, ...world.units.map((u) => u.rng)].map((r) => (r ? `${r.s}:${r.script?.length ?? ""}` : "-")).join(",");
  let drew = 0, prevented = 0, pass = true;
  for (const [name, h] of hooks) {
    const before = hooks.length > 1 ? streams() : "";
    const out = inScript(name, () => h(call));
    if (hooks.length > 1 && streams() !== before) drew++;
    if (kind === "check") { if (!out) pass = false; }
    else if (out === "prevent") prevented++;
  }
  if (drew > 1 || (prevented > 1 && !ORDER_FREE_PREVENTS.has(hooks.map(([n]) => n).sort().join("+"))))
    throw new Error(`aura ${c.spell}: ${drew > 1 ? "two of its scripts draw" : "two of its scripts prevent the default"} in one hook (${hooks.map(([n]) => n).join(", ")}); the order of one aura's scripts (an unordered query on the server) is not built [I]`);
  return kind === "check" ? pass : prevented > 0;
}

/**
 * The scripts' boolean hooks of one kind (DoCheckEffectProc, DoPrepareProc; 17 Dec 2026): every script of the aura asked, the results
 * and-ed (SA l.2774–2789, l.2791–2808); true without a hook. A hook that draws a random number is not built: these are read-only checks.
 */
function runScriptChecks(world: World, c: Candidate, ev: ProcEvent, pick: (s: AuraScript) => ((call: ProcCall) => boolean) | undefined): boolean {
  let pass = true, call: ProcCall | null = null;
  for (const name of scriptNamesOf(c.spell)) {
    const h = pick(requireScript("aura", c.spell, name, "aura") as AuraScript);
    if (!h) continue;
    call ??= callOf(world, c, ev);
    if (!inScript(name, () => h(call!))) pass = false;
  }
  return pass;
}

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
    world, holder: c.holder, caster: c.caster, spell: c.spell, record: c.record, held: c.held, ev,
    amount: (i) => {
      if (c.held) { const e = c.record.effects.find((x) => x.i === i); return e ? heldAmount(c.held, e) : 0; }
      return c.holder.sheet?.auraEffects.find((e) => e.spell === c.spell && e.i === i)?.amount ?? 0;
    },
  };
}

/**
 * The aura types whose case in AuraEffect::CheckEffectProc (SAE l.1220–1302) is not built: spell magnet and spell reflection.
 * The crowd controls 5, 7, 12, 26 are built (charmed runners Task 8: checkEffectProc, breakableProc), the mechanic immunity 77 and
 * resistance 117 too (the warriors, 11 Dec 2026); TRANSFORM 56 shares their case (SAE l.1223–1227, 17 Dec 2026: Hex 51514 and Polymorph
 * 12826 on the bars).
 */
const CHECK_NOT_BUILT: ReadonlySet<number> = new Set([96, 74]);
/** SpellInfo::GetAllEffectsMechanicMask (SI l.1926–1935): the spell's Mechanic and each effect's, as bits (a mechanic of 0 adds nothing). */
function allEffectsMechanicMask(spell: SpellInfo): bigint {
  let mask = 0n;
  if (spell.mechanic) mask |= 1n << BigInt(spell.mechanic);
  for (const e of spell.effects) if (e.mechanic) mask |= 1n << BigInt(e.mechanic);
  return mask;
}
/**
 * The aura types whose own AuraEffect::HandleProc branch (SAE l.1316–1335) is not built: breakable crowd control, the raid proc from
 * charges 223. PROC_TRIGGER_DAMAGE 43 is built (S6a Task 5, defaultProc), RAID_PROC_FROM_CHARGE_WITH_VALUE 225 too (S7a2 Task 2).
 */
const HANDLE_NOT_BUILT: ReadonlySet<number> = new Set([223]);
/** SPELL_AURA_RAID_PROC_FROM_CHARGE_WITH_VALUE (SAD l.288). */
const RAID_PROC_FROM_CHARGE_WITH_VALUE = 225;
/** HandleRaidProcFromChargeWithValueAuraProc's spells (SAE l.7046–7050): Prayer of Mending's heal and visual. */
const PRAYER_OF_MENDING_HEAL = 33110, PRAYER_OF_MENDING_VISUAL = 41637;
/** SPELL_AURA_PROC_TRIGGER_DAMAGE (SAD l.106). */
const PROC_TRIGGER_DAMAGE = 43;
/** SPELL_AURA_PROC_TRIGGER_SPELL_WITH_VALUE (SAD l.294). */
const PROC_TRIGGER_SPELL_WITH_VALUE = 231;

/**
 * A PROC_TRIGGER_SPELL whose trigger has SPELL_EFFECT_ADD_EXTRA_ATTACKS 19 (SAE l.1278–1299; extraAttacks.ts): refused while the actor's last
 * extra attack spell is the trigger, Sword Specialization or Hack and Slash. A unit off the runner holds none (addExtraAttacks throws).
 */
function extraAttacksRefused(e: EffectData, actor: Unit): boolean {
  return !!recordOf(e.trigger)?.effects.some((x) => x.effect === EFFECT.ADD_EXTRA_ATTACKS) && extraAttackProcRefused(actor, e.trigger!);
}
const checkNotBuilt = (spell: number, e: EffectData): void => {
  if (CHECK_NOT_BUILT.has(e.aura)) throw new Error(`aura ${spell} effect ${e.i}: the proc check of aura type ${e.aura} is not built`);
};
const handleNotBuilt = (spell: number, e: EffectData): void => {
  if (HANDLE_NOT_BUILT.has(e.aura)) throw new Error(`aura ${spell} effect ${e.i}: the proc of aura type ${e.aura} is not built`);
};
/**
 * Aura::GetProcEffectMask's stealth part (SA l.2294–2300; Stealth 1784, 17 Dec 2026): an aura with SPELL_AURA_MOD_STEALTH 16 does not spend
 * its charge on a friendly event: a positive spell, an actor not hostile to the holder (IsHostileTo: isEnemyOf, friendly.ts), or a spell
 * with SPELL_ATTR0_CU_DONT_BREAK_STEALTH (spell_custom_attr 0x40: Hunter's Mark 53338 among the runners', read 17 Dec 2026; a boss
 * module's spells are not in the table's rows checked [I]). A white swing (no spell) passes. The static check (checkProcAura) has nothing to refuse.
 */
const STEALTH_KEPT_BY: ReadonlySet<number> = new Set([53338]);
const stealthKept = (world: World, c: Candidate, ev: ProcEvent): boolean => {
  if (!c.record.effects.some((e) => e.aura === 16) || !ev.spell) return false;
  return isPositiveSpell(ev.spell) || !isEnemyOf(world, ev.actor, c.holder) || STEALTH_KEPT_BY.has(ev.spell.id);
};


/**
 * AuraEffect::CheckEffectProc's script part (SAE l.1216–1218, Aura::CallScriptCheckEffectProcHandlers): each of the aura's scripts'
 * DoCheckEffectProc for the effect; one false leaves it out (the Survival Hunter's Lock and Load, 17 Dec 2026). A hook that draws while
 * another of the same aura draws too would need the scripts' order, which is not built [I].
 */
function scriptsCheckEffectProc(world: World, c: Candidate, e: EffectData, ev: ProcEvent): boolean {
  const hooks: [string, (call: ProcCall) => boolean][] = [];
  for (const name of scriptNamesOf(c.spell)) {
    const h = (requireScript("aura", c.spell, name, "aura") as AuraScript).checkEffectProc?.[e.i];
    if (h) hooks.push([name, h]);
  }
  if (hooks.length > 1) throw new Error(`aura ${c.spell}: two scripts' DoCheckEffectProc on effect ${e.i} (their order) is not built`);
  if (!hooks.length) return true;
  const [name, h] = hooks[0]!;
  return inScript(name, () => h(callOf(world, c, ev)));
}

/** AuraEffect::CheckEffectProc's aura-type part (SAE l.1220–1302); the scripts' DoCheckEffectProc (l.1216) is scriptsCheckEffectProc's. */
function checkEffectProc(c: Candidate, e: EffectData, ev: ProcEvent): boolean {
  checkNotBuilt(c.spell, e);
  switch (e.aura) {
    case AURA.MOD_CASTING_SPEED_NOT_STACK: return (ev.cast?.castTime ?? 0) > 0;
    // As the code reads (SAE l.1260–1266): it needs both a flat and a percentage cost.
    case AURA.MOD_POWER_COST_SCHOOL: case AURA.MOD_POWER_COST_SCHOOL_PCT: return !!ev.spell && (ev.school & e.misc) !== 0 && !!ev.spell.cast.manaCost && !!ev.spell.cast.manaCostPct;
    case AURA.MOD_DAMAGE_FROM_CASTER: return c.held?.source === ev.actor.id;
    // MECHANIC_IMMUNITY and MOD_MECHANIC_RESISTANCE (SAE l.1242–1247): the event's spell holds the aura's mechanic (its misc).
    case 77: case 117: return !!ev.spell && (allEffectsMechanicMask(ev.spell) & (1n << BigInt(e.misc))) !== 0n;
    // The crowd controls and TRANSFORM 56 (SAE l.1223–1240): an event with damage; the aura's own spell's damage at its apply (its duration
    // still the maximum: "called from spellcast") breaks nothing.
    case 5: case AURA.MOD_FEAR: case 12: case 26: case 56: {
      if (!ev.damage) return false;
      const held = c.held;
      if (!held) throw new Error(`aura ${c.spell}: a crowd control as a sheet's passive is not built`);
      if (ev.spell?.id === c.spell && held.until - ev.at === held.max) return false;
      return true;
    }
    case AURA.PROC_TRIGGER_SPELL: case PROC_TRIGGER_SPELL_WITH_VALUE:
      return !extraAttacksRefused(e, ev.actor);
    default: return true;
  }
}

const stacksNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: stacks as charges (SA l.2460–2463) are not built`); };
const passiveChargesNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: a passive aura with proc charges is not built`); };
/** The equipment check (SA l.2349–2387) applies: a player's passive item aura without SPELL_ATTR3_NO_PROC_EQUIP_REQUIREMENT. */
const needsEquipment = (record: SpellRecord, player: boolean): boolean =>
  recordHasAttr(record, ATTR.PASSIVE) && player && record.itemClass !== -1 && !recordHasAttr(record, NO_PROC_EQUIP_REQUIREMENT);
/** ITEM_CLASS_WEAPON 2, ITEM_CLASS_ARMOR 4 (ItemTemplate.h). */
const ITEM_CLASS = { WEAPON: 2, ARMOR: 4 } as const;
/** An armor-class equipment check (the off hand's shield, SA l.2377–2381) is not built: no runner's proc aura asks for one. */
const shieldCheckNotBuilt = (spell: number): never => { throw new Error(`aura ${spell}: the shield check of a passive armor-class proc aura (SA l.2377–2381) is not built`); };
/** Player::IsInFeralForm (Unit.h l.1982–1986): cat 1, bear 5, dire bear 8, ghost wolf 16 (UnitDefines.h l.73–88). */
const FERAL_FORMS: ReadonlySet<number> = new Set([1, 5, 8, 16]);
/** INVTYPE_WEAPON 13, INVTYPE_WEAPONMAINHAND 21, INVTYPE_WEAPONOFFHAND 22 (ItemTemplate.h). */
const INVTYPE = { WEAPON: 13, WEAPONMAINHAND: 21, WEAPONOFFHAND: 22 } as const;

/**
 * DamageInfo::GetAttackType of the event (0 BASE_ATTACK, 1 OFF_ATTACK, 2 RANGED_ATTACK), or null without a DamageInfo (CAST and
 * FINISH phases, a heal: `damage` null):
 * - a white swing: its hand (DamageInfo(CalcDamageInfo), U l.126–128, dmgInfo.attackType);
 * - a DoT tick (no cast): BASE_ATTACK (DamageInfo's first constructor, U l.106–108);
 * - a cast's damage: Spell::m_attackType (S l.629–647, passed at S l.2964, l.2985): melee the off hand with
 *   SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON, else the main hand; ranged RANGED_ATTACK for a ranged weapon spell, else BASE_ATTACK;
 *   any other class RANGED_ATTACK with SPELL_ATTR2_AUTO_REPEAT (wands), else BASE_ATTACK.
 */
function eventAttackType(ev: ProcEvent): 0 | 1 | 2 | null {
  if (ev.damage === null) return null;
  if (!ev.spell) {
    if (ev.hand === undefined) throw new Error(`a white swing's proc event without its hand (procMelee, procModelMelee)`);
    return ev.hand;
  }
  if (!ev.cast) return 0;
  return attackTypeOf(ev.spell);
}

/**
 * Item::IsFitToSpellRequirements (Item.cpp l.878–912) for an equipped weapon: the class, the subclass mask (0 any), the inventory
 * type mask (0 any), INVTYPE_WEAPON accepted for a main- or off-hand mask (l.902–906). The vellum case (l.884–888) is for
 * enchanting spells only, never a proc aura's.
 */
function weaponFits(record: SpellRecord, w: { subclass: number; inventoryType: number }): boolean {
  if (record.itemClass !== -1) {
    if (record.itemClass !== ITEM_CLASS.WEAPON) return false;
    if (record.itemSubclassMask !== 0 && (record.itemSubclassMask & (1 << w.subclass)) === 0) return false;
  }
  if (record.itemInventoryMask !== 0) {
    if (w.inventoryType === INVTYPE.WEAPON && (record.itemInventoryMask & ((1 << INVTYPE.WEAPONMAINHAND) | (1 << INVTYPE.WEAPONOFFHAND)))) return true;
    if ((record.itemInventoryMask & (1 << w.inventoryType)) === 0) return false;
  }
  return true;
}

/**
 * Aura::GetProcEffectMask's equipment check (SA l.2349–2387) for a player's passive item aura (needsEquipment): a weapon-class
 * aura never procs in a feral form (l.2360–2361); else its item is the weapon of the event's attack type (eventAttackType: the main
 * hand, the off hand, or the ranged slot, l.2363–2376), none without a DamageInfo; an armor-class aura's the off hand's shield
 * (l.2377–2381, not built); any other class has no item. No item, or one that does not fit the aura's requirements
 * (Item::IsFitToSpellRequirements), and the aura does not proc (l.2383–2384). The sheet's weapons are usable and never broken
 * (GetUseableItemByPos, Item::IsBroken: the engine has no durability). A ranged weapon (RANGED_ATTACK) is not built.
 */
function equipmentFits(c: Candidate, ev: ProcEvent): boolean {
  const sheet = c.holder.sheet;
  if (!sheet) throw new Error(`${c.holder.name}: aura ${c.spell}'s equipment check needs the holder's sheet`);
  if (c.record.itemClass === ITEM_CLASS.ARMOR) shieldCheckNotBuilt(c.spell);
  if (c.record.itemClass !== ITEM_CLASS.WEAPON) return false;
  if (FERAL_FORMS.has(sheet.form)) return false;
  const type = eventAttackType(ev);
  if (type === null) return false;
  // The ranged slot's weapon at a ranged attack (SA l.2371–2373; S8a1 Task 5).
  const weapon = type === 0 ? sheet.mainHand : type === 1 ? sheet.offHand : sheet.ranged;
  return weapon !== null && weaponFits(c.record, weapon);
}


/**
 * Procs per minute as a chance (stage S3a2): Aura::CalcProcChance's speed (SA l.2408–2421) and Unit::GetPPMProcChance (U l.10288–10300).
 * The speed: for an event without a spell, or of a melee or ranged-weapon spell, GetAttackTime of the damage info's attack type
 * (`hand`: the main hand unless the event is the off hand's; RANGED_ATTACK's for a ranged weapon spell, S8a1 Task 3); else the spell's base cast time
 * (SpellCastTimes' CastTime, which Nature's Swiftness and haste do not change), at least 1500. The rate takes the caster's
 * SPELLMOD_PROC_PER_MINUTE on the aura's spell (U l.10294–10297; SpellInfo::IsAffectedBySpellMod SI l.1356–1360 keeps
 * IGNORE_CASTER_MODIFIERS out); the chance is float(speed × rate / 600).
 */
export function ppmChance(caster: Unit, aura: number, spell: SpellInfo | null, hand: 0 | 1 = 0): number {
  const record = recordOf(aura), entry = procOf(aura);
  if (!record || !entry) throw new Error(`aura ${aura}: its record or proc entry is not exported`);
  let speed: number;
  if (!spell || spell.cast.dmgClass === DMG_CLASS.MELEE || isRangedWeaponSpell(spell)) {
    speed = getAttackTime(caster, spell && isRangedWeaponSpell(spell) ? 2 : hand);
  } else {
    if (spell.cast.castTime < 0) throw new Error(`spell ${spell.id}: a negative base cast time (uint32 in SA l.2416) is not built`);
    speed = Math.max(spell.cast.castTime, 1500);
  }
  return ppmOfSpeed(caster, record, speed, entry.ppm);
}

/**
 * Unit::GetPPMProcChance (U l.10288–10300): the rate with the caster's SPELLMOD_PROC_PER_MINUTE on the spell (not for IGNORE_CASTER_MODIFIERS,
 * SI l.1356–1360), then float(speed × rate / 600); 0 for a rate at or below 0.
 */
export function ppmOfSpeed(caster: Unit, record: SpellRecord, speed: number, rate: number): number {
  let ppm = f(rate);
  if (ppm <= 0) return 0;
  if (!recordHasAttr(record, IGNORE_CASTER_MODIFIERS)) ppm = spellMod(record, OP.PROC_PER_MINUTE, ppm, auraModsOf(caster), f);
  return f(f(speed * ppm) / 600);
}

/** Aura::CalcProcChance (SA l.2398–2435): procs per minute only with a damage or heal info (l.2405). */
function procChance(c: Candidate, ev: ProcEvent): number {
  let chance = f(c.entry.chance);
  if ((ev.damage !== null || ev.heal !== undefined) && c.entry.ppm) chance = ppmChance(c.caster, c.spell, ev.spell, ev.typeMask & P.DONE_OFFHAND_ATTACK ? 1 : 0);
  // Player::ApplySpellMod(GetId(), SPELLMOD_CHANCE_OF_SUCCESS) of the caster's GetSpellModOwner (l.2425–2427): a pet's owner player (the
  // Destruction Warlock, 17 Dec 2026: Empowered Imp 47223's +100 on the Imp's 54278, whose chance is 0; the Demonology Warlock: Demonic Pact
  // 53646 on a demon, its 0 % raised by the owner's talent 47240).
  if (!recordHasAttr(c.record, IGNORE_CASTER_MODIFIERS)) chance = spellMod(c.record, OP.CHANCE_OF_SUCCESS, chance, spellModsOfOp(c.caster, OP.CHANCE_OF_SUCCESS), f);
  if ((c.entry.attributes & ATTR_P.REDUCE_PROC_60) && ev.actor.level > 60) chance = Math.max(0, f(f(1 - f(f(ev.actor.level - 60) / 30)) * chance));
  return chance;
}

/** Rising Gods' overloaded Lightning Bolt (scripts/shaman.ts). */
const OVERLOADED_BOLT = 49240;

/** Aura::GetProcEffectMask (SA l.2262–2396): the effects that proc, or 0. */
function procEffectMask(world: World, c: Candidate, ev: ProcEvent): number {
  const { entry, record } = c;
  if (ev.cast) {
    // Rising Gods: an overloaded Lightning Bolt overloads again (49240, which only that profile casts; scripts/shaman.ts).
    const again = ev.cast.spell === OVERLOADED_BOLT && ev.cast.triggeredBy === c.spell;
    // Not from a spell its own proc triggered (l.2274–2275).
    if (ev.cast.triggeredBy === c.spell && !again) return 0;
    // A triggered spell procs only auras that allow it (l.2277–2287).
    if (!again && ev.cast.triggered && !recordHasAttr(record, ATTR.CAN_PROC_FROM_PROCS) && !(entry.attributes & ATTR_P.TRIGGERED_CAN_PROC)
        && !(ev.typeMask & AUTO_ATTACK) && !(ev.typeMask & (P.KILL | P.KILLED | P.DEATH)) && !(ev.spell && hasAttr(ev.spell, ATTR.NOT_A_PROC))) return 0;
  }
  // SPELL_AURA_MOD_STEALTH 16 (l.2295–2300).
  if (stealthKept(world, c, ev)) return 0;
  if (c.held?.charges === 0) return 0;
  if (cooldownOf(c) > ev.at) return 0;
  if (!canSpellTriggerProcOnEvent(entry, ev, world)) return 0;
  // The cast must have taken this aura's spell mod (l.2315–2321).
  if ((entry.attributes & ATTR_P.REQ_SPELLMOD) && (c.held?.charges !== undefined || (entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES)))
    if (!ev.cast || !ev.cast.applied.includes(c.key)) return 0;
  // Conditions (l.2323–2327): ConditionSourceInfo(actor, actionTarget). Then the script's DoCheckProc (l.2330).
  if (!conditionsMet(c.spell, ev)) return 0;
  if (!runProcScripts(world, c, ev, "check")) return 0;
  let mask = 0;
  for (const e of record.effects)
    if (AURA_EFFECTS.has(e.effect) && e.aura && !(entry.disableEffects & (1 << e.i)) && scriptsCheckEffectProc(world, c, e, ev) && checkEffectProc(c, e, ev)) mask |= 1 << e.i;
  if (!mask) return 0;
  // The equipment check (l.2349–2387).
  if (needsEquipment(record, c.holder.kind === "player") && !equipmentFits(c, ev)) return 0;
  return rollChance(unitRng(world, c.holder), procChance(c, ev)) ? mask : 0;
}

/**
 * The rows the engine builds (checkProcAura's check): ElseGroup 0 and CONDITION_AURA 1 (CM l.60–65) at the actor or the action target;
 * anything else an error naming the aura and the row.
 */
function checkConditions(spell: number, rows: readonly ProcCondition[]): void {
  for (const row of rows) {
    if (row.elseGroup !== 0) throw new Error(`aura ${spell}: a proc condition's ElseGroup ${row.elseGroup} (ConditionMgr::IsObjectMeetToConditionList) is not built`);
    if (row.type !== 1) throw new Error(`aura ${spell}: proc condition type ${row.type} (ConditionMgr::Condition::Meets) is not built`);
    if (row.target !== 0 && row.target !== 1) throw new Error(`aura ${spell}: a proc condition's ConditionTarget ${row.target} is not built`);
  }
}
/**
 * Aura::GetProcEffectMask's conditions (SA l.2323–2327): every row of the spell's CONDITION_SOURCE_TYPE_SPELL_PROC list holds (one
 * ElseGroup 0, IsObjectMeetToConditionList). CONDITION_AURA 1 (CM l.60–65): the unit (ConditionTarget 0 the actor, 1 the action target)
 * has the aura effect (Unit::HasAuraEffect(value1, value2)); NegativeCondition flips it (Condition::Meets). A missing unit meets none.
 */
function conditionsMet(spell: number, ev: ProcEvent): boolean {
  const rows = procConditionsOf(spell);
  checkConditions(spell, rows);
  for (const row of rows) {
    const unit = row.target === 0 ? ev.actor : ev.target;
    const met = !!unit && hasAuraEffect(unit, row.value1, row.value2);
    if (met === row.negative) return false;
  }
  return true;
}

/**
 * HandleProcTriggerSpellAuraProc (SAE l.6935–6950) for DUMMY and PROC_TRIGGER_SPELL, HandleProcTriggerSpellWithValueAuraProc
 * (SAE l.6952–6971) for PROC_TRIGGER_SPELL_WITH_VALUE, HandleProcTriggerDamageAuraProc (SAE l.6973–6994) for PROC_TRIGGER_DAMAGE; nothing
 * for the rest that AzerothCore leaves alone.
 */
function defaultProc(world: World, c: Candidate, e: EffectData, ev: ProcEvent): void {
  switch (e.aura) {
    case AURA.DUMMY: case AURA.PROC_TRIGGER_SPELL:
      // A trigger without a Spell.dbc entry is left (l.6946–6949); one the export lacks is an error in spellInfo.
      if (!e.trigger) return;
      // A trigger that is an S5 provision (hooks.ts provisionHooks, S7a2 Task 13) [Fable, 6 Dec 2026, Q6]: the raid buffs' cast list
      // is written instead of the cast (Renewed Hope 63944, Inspiration 15359); the proc itself, its chance and cooldown, ran as above.
      const provision = provisionHooks.get(e.trigger);
      if (provision) { provision(world, c.holder, c.holder === ev.actor ? ev.target : ev.actor, ev.at); return; }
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
    case PROC_TRIGGER_DAMAGE: {
      // At the action target when the holder is the actor, else at the actor (l.6976); none: nothing (l.6977–6978). Immune to the
      // spell's damage: the tick immune and nothing (l.6980–6984). Else the aura effect's amount dealt as the aura's spell (cast.ts
      // procTriggerDamage, l.6986–6993).
      const target = c.holder === ev.actor ? ev.target : ev.actor;
      if (!target) return;
      const info = spellInfo(c.spell);
      if (isImmuneToDamage(world, target, info, c.holder)) { emit(world, { e: "miss", source: c.holder.id, unit: target.id, spell: c.spell, outcome: "immune" }); return; }
      procTriggerDamage(world, c.holder, target, info, e.i, callOf(world, c, ev).amount(e.i), ev.at);
      return;
    }
    case RAID_PROC_FROM_CHARGE_WITH_VALUE: {
      // HandleRaidProcFromChargeWithValueAuraProc (SAE l.7044–7090; S7a2 Task 2). Only Prayer of Mending: priest family, flags[1] & 0x20
      // (l.7054–7059; another spell logs and does nothing there, which no exported aura reaches: an error here).
      const info = spellInfo(c.spell);
      if (info.family !== 6 || !(info.familyFlags[1]! & 0x20)) throw new Error(`aura ${c.spell}: aura 225 of a spell other than Prayer of Mending (SAE l.7054–7059) is not built`);
      const held = c.held;
      if (!held) throw new Error(`aura ${c.spell}: aura 225 as a sheet's passive is not built`);
      // value = GetAmount(); jumps = GetCharges(), after PrepareProcToTrigger took one (SA l.2241–2260) (l.7061–7063); SetCharges(0) and
      // SetUsingCharges: this aura ends after the proc (l.7066–7067; trigger's ConsumeProcCharges, SA l.2459–2470).
      const value = callOf(world, c, ev).amount(e.i);
      const jumps = held.charges ?? 0;
      held.charges = 0;
      // GetCaster(): the aura's caster while in the world, alive or not (l.7072); gone: no jump, the heal still (l.7089).
      const caster = world.units[held.source];
      if (jumps > 0 && caster && inWorld(world).includes(caster)) {
        // CalcRadius(caster) (l.7074; SI l.554–571): the effect's radius with the caster's SPELLMOD_RADIUS.
        const radius = applyModF(caster, info, OP.RADIUS, Math.fround(e.radius));
        const next = mostHpMissingInRaid(world, c.holder, radius, 0);
        if (next) {
          // The visual from the holder, triggered (l.7083); the aura recast with the value, by this aura effect, the priest the original
          // caster (l.7084); the new aura's charges set to the jumps (l.7085–7086).
          castTriggered(world, c.holder, next, PRAYER_OF_MENDING_VISUAL, ev.at);
          castTriggered(world, c.holder, next, c.spell, ev.at, { amounts: { 0: value }, triggeredBy: c.spell, originalCaster: caster.id, byAura: { holder: c.holder, held, effect: e.i } });
          const moved = next.auras.find((a) => a.spell === c.spell && a.source === caster.id);
          if (moved) moved.charges = jumps;
        }
      }
      // The heal at the holder with the value, by this aura effect, the aura's caster the original caster (l.7089).
      castTriggered(world, c.holder, c.holder, PRAYER_OF_MENDING_HEAL, ev.at, { amounts: { 0: value }, triggeredBy: c.spell, originalCaster: held.source, byAura: { holder: c.holder, held, effect: e.i } });
      return;
    }
    // HandleBreakableCCAuraProc (SAE l.6925–6933; TRANSFORM 56 too, l.1316–1322): the amount less the damage; at 0 or below the aura goes
    // (RemoveAura: AURA_REMOVE_BY_DEFAULT).
    case 5: case AURA.MOD_FEAR: case 12: case 26: case 56: {
      const held = c.held!;
      const left = callOf(world, c, ev).amount(e.i) - ev.damage!;
      if (left <= 0) removeAuraEntry(world, c.holder, held, "default", ev.at);
      else held.amounts = { ...held.amounts, [e.i]: left };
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

/** One holder's auras for one event: checked and prepared, all before any triggers (U l.12531–12566). `heldOnly`: candidatesOf's. */
function prepare(world: World, holder: Unit, ev: ProcEvent, heldOnly = false, only?: (c: Candidate) => boolean): [number, Candidate][] {
  const out: [number, Candidate][] = [];
  for (const c of candidatesOf(world, holder, heldOnly)) {
    if (only && !only(c)) continue;
    const mask = procEffectMask(world, c, ev);
    if (!mask) {
      if (recordHasAttr(c.record, ATTR.PROC_COOLDOWN_ON_FAILURE)) setCooldown(c, ev.at);
      continue;
    }
    if (c.entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES) stacksNotBuilt(c.spell);
    // A sheet's passive aura has no charges here; AzerothCore would give it the entry's and remove it with the last.
    if (!c.held && c.entry.charges) passiveChargesNotBuilt(c.spell);
    // Aura::PrepareProcToTrigger (SA l.2241–2260): the scripts' DoPrepareProc first (l.2243–2245: a prevented default skips the charge and
    // the cooldown; 17 Dec 2026, Fingers of Frost 74396), then one charge, and the cooldown.
    if (!runScriptChecks(world, c, ev, (s) => s.prepareProc)) { out.push([mask, c]); continue; }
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
    if (!runProcScripts(world, c, ev, "proc"))
      for (const e of c.record.effects) {
        if (!(mask & (1 << e.i))) continue;
        if (runProcScripts(world, c, ev, e.i)) continue;
        outsideScripts(() => defaultProc(world, c, e, ev));
      }
    // ConsumeProcCharges: the last charge spent removes it (Aura::Remove, AURA_REMOVE_BY_DEFAULT).
    if (c.held?.charges === 0 && c.holder.auras.includes(c.held)) removeAuraEntry(world, c.holder, c.held, "default", ev.at);
  });
}

/**
 * The spell-mod owner's part of Unit::TriggerAurasProcOnEvent (U l.12581–12595, "needed for example for Cobra Strikes, pet does the attack,
 * but aura is on owner"; the Beast Mastery Hunter, 17 Dec 2026): an actor whose GetSpellModOwner (U l.12636–12650: its owner player) is
 * another unit adds, for a spell's event, the owner's auras whose spell mods the cast took (Spell::m_appliedMods: CastContext.applied) to its
 * own list, checked against the actor's event (GetProcAurasTriggeredOnEvent with myProcEventInfo). The engine's units with a spell-mod
 * owner are those mods.ts spellModsOfOp gives one (a pet or a totem of a player): only their casts take another unit's mods, so for every
 * other actor this adds nothing. The owner's sheet passives are its auras there too (passiveKey).
 */
function modOwnerProcs(world: World, ev: ProcEvent): [number, Candidate][] {
  const actor = ev.actor, cast = ev.cast;
  if ((actor.kind !== "pet" && actor.kind !== "totem") || !cast || cast.applied.length === 0 || actor.owner === undefined) return [];
  const owner = world.units[actor.owner];
  if (!owner || owner.kind !== "player" || owner === actor) return [];
  return prepare(world, owner, ev, false, (c) => cast.applied.includes(c.key));
}

/** Unit::TriggerAurasProcOnEvent (U l.12574–12637): the actor's auras, then the action target's. */
function raise(world: World, actorEv: ProcEvent, targetEv: ProcEvent | null, actorSide = true, opts: { heldOnly?: boolean } = {}): void {
  // ProcSkillsAndAuras (U l.6591–6598): the actor's reactives, then the victim's.
  if (actorEv.typeMask && actorEv.target) attackerReactives(actorEv.actor, actorEv.target, actorEv);
  if (targetEv?.target) reactives(targetEv.target, targetEv);
  const mine = actorSide ? [...prepare(world, actorEv.actor, actorEv), ...modOwnerProcs(world, actorEv)] : [];
  const theirs = targetEv && targetEv.typeMask && targetEv.target ? prepare(world, targetEv.target, targetEv, opts.heldOnly) : [];
  // A triggered spell's event: its holders cannot proc while they trigger (IsProcDisabled, U l.12612–12615).
  const disable = actorEv.cast?.triggered === true;
  withCantProc(actorEv.actor, disable, () => { for (const [mask, c] of mine) trigger(world, mask, c, actorEv); });
  if (theirs.length) withCantProc(targetEv!.target!, disable, () => { for (const [mask, c] of theirs) trigger(world, mask, c, targetEv!); });
}

/** MELEE_BASED_TRIGGER_MASK (SpellMgr.h l.187–194): the melee and ranged auto attacks and the melee and ranged damage-class spells. */
const MELEE_BASED = P.DONE_MELEE_AUTO_ATTACK | P.TAKEN_MELEE_AUTO_ATTACK | P.DONE_SPELL_MELEE_DMG_CLASS | P.TAKEN_SPELL_MELEE_DMG_CLASS
  | P.DONE_RANGED_AUTO_ATTACK | P.TAKEN_RANGED_AUTO_ATTACK | P.DONE_SPELL_RANGED_DMG_CLASS | P.TAKEN_SPELL_RANGED_DMG_CLASS;

/**
 * Unit::ProcSkillsAndReactives' victim side (U l.12442–12505), from ProcSkillsAndAuras (l.6598) before the auras: at a melee-based hit in
 * the HIT phase, a dodge (not for a rogue: Riposte), a parry (not for a hunter: AURA_STATE_HUNTER_PARRY, not built) or a block sets
 * AURA_STATE_DEFENSE for REACTIVE_TIMER_START (CasterState.defenseUntil). Only runner units keep it (casterState). The attacker's side is
 * attackerReactives; the skill updates are not built (no weapon skill is kept).
 */
function reactives(victim: Unit, ev: ProcEvent): void {
  if (!(ev.typeMask & MELEE_BASED) || ev.phase !== PHASE.HIT) return;
  const state = casterState(victim);
  if (!state) return;
  const defense = (ev.hitMask & HIT.DODGE && victim.cls !== "rogue") || (ev.hitMask & HIT.PARRY && victim.cls !== "hunter") || (ev.hitMask & HIT.BLOCK);
  if (defense) state.defenseUntil = ev.at + 5000;
}

/**
 * Unit::ProcSkillsAndReactives' attacker side (U l.12506–12524; the Arms Warrior's Overpower, 17 Dec 2026): at a melee-based hit in the HIT
 * phase that the target dodged (not in Ghost Wolf form, l.12450–12451), a warrior adds one combo point on the target (AddComboPoints, combo.ts)
 * and starts REACTIVE_OVERPOWER for REACTIVE_TIMER_START 5000 ms (Unit.h l.623, l.1875; CasterState.overpowerUntil), whose end clears the
 * combo points (UpdateReactives U l.13038–13043, runner.ts). A hunter pet's Wolverine Bite (l.12519–12523) is no runner's: not built.
 * Only runner units keep combo points (casterState).
 */
function attackerReactives(actor: Unit, target: Unit, ev: ProcEvent): void {
  if (!(ev.typeMask & MELEE_BASED) || ev.phase !== PHASE.HIT || !(ev.hitMask & HIT.DODGE) || actor.cls !== "warrior") return;
  const state = casterState(actor);
  if (!state) return;
  addComboPoints(actor, target, 1);
  state.overpowerUntil = ev.at + 5000;
}

/**
 * What procEffectMask, prepare and trigger would throw for this aura at some event, checked without one (runner.ts
 * enableCaster), with the same errors: proc conditions the engine does not build (conditionsMet: CONDITION_AURA of ElseGroup 0, SA l.2323–2327), stealth, its
 * script, each proc effect's check (CheckEffectProc) and default handler (HandleProc), the equipment check of a
 * player's passive item aura, stacks as charges, a sheet's passive aura with charges. Procs per minute are built (S3a2 Task 16,
 * ppmChance); a ranged weapon spell's rate is an error at its event.
 * `passive`: a sheet's aura (no entry held); `player`: its holder is a player. Returns the spells its effects' default
 * handlers cast (DUMMY and PROC_TRIGGER_SPELL, SAE l.6935–6950; PROC_TRIGGER_SPELL_WITH_VALUE, l.6952–6971); a script may prevent them, so the list may hold more
 * than a fight casts, never less. An effect a script prevents on every path (AuraScript `prevents`) casts nothing and is left out. A script's own hooks are AzerothCore's code, built with it (scripts/).
 */
export function checkProcAura(id: number, passive: boolean, player: boolean): number[] {
  const record = recordOf(id);
  if (!record) throw new Error(`aura ${id}: its record is not exported (node tools/character-data.ts)`);
  const entry = procOf(id);
  if (!entry) return [];
  // Conditions (SA l.2323–2327): the rows conditionsMet builds; their auras' records are exported (tools/character-data.ts).
  const rows = procConditionsOf(id);
  checkConditions(id, rows);
  for (const row of rows) if (!recordOf(row.value1)) throw new Error(`aura ${id}: its proc condition's aura ${row.value1} is not exported (node tools/character-data.ts)`);
  for (const n of scriptNamesOf(id)) requireScript("aura", id, n, "aura");
  if (entry.attributes & ATTR_P.USE_STACKS_FOR_CHARGES) stacksNotBuilt(id);
  if (passive && entry.charges) passiveChargesNotBuilt(id);
  if (needsEquipment(record, player) && record.itemClass === ITEM_CLASS.ARMOR) shieldCheckNotBuilt(id);
  const triggers: number[] = [];
  // The effects whose default its scripts always prevent (AuraScript `prevents`): their triggers are never cast.
  const prevented = new Set(scriptNamesOf(id).flatMap((n) => auraScripts[n]?.prevents ?? []));
  for (const e of record.effects) {
    if (!AURA_EFFECTS.has(e.effect) || !e.aura || entry.disableEffects & (1 << e.i)) continue;
    checkNotBuilt(id, e);
    handleNotBuilt(id, e);
    if (prevented.has(e.i)) continue;
    if ((e.aura === AURA.DUMMY || e.aura === AURA.PROC_TRIGGER_SPELL || e.aura === PROC_TRIGGER_SPELL_WITH_VALUE) && e.trigger) triggers.push(e.trigger);
  }
  return triggers;
}

/**
 * The flags the proc events of this spell's cast raise, as procCast, procFinish, procHit and procPeriodic give them,
 * with their errors (a spell whose positivity is not checked, a melee or ranged spell): `done` on the caster; `taken`
 * on the hit target, with TAKEN_DAMAGE for school damage and a health leech (procHit's struck target); a periodic-damage aura adds
 * DONE_PERIODIC and, on its holder, TAKEN_PERIODIC and TAKEN_DAMAGE; a periodic-heal aura DONE_PERIODIC and TAKEN_PERIODIC
 * (procPeriodicHeal).
 */
export function procFlagsOf(spell: SpellInfo): { done: number; taken: number } {
  let [done, taken] = classFlags(spell, isPositiveSpell(spell));
  // A health leech's damage too (m_damage above 0 at DoAllEffectOnTarget, S l.2881, l.2954: Death Coil 47860).
  if (spell.effects.some((e) => e.effect === EFFECT.SCHOOL_DAMAGE || e.effect === EFFECT.HEALTH_LEECH || WEAPON_EFFECTS.has(e.effect))) taken |= P.TAKEN_DAMAGE;
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE)) { done |= P.DONE_PERIODIC; taken |= P.TAKEN_PERIODIC | P.TAKEN_DAMAGE; }
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === PERIODIC_HEAL)) { done |= P.DONE_PERIODIC; taken |= P.TAKEN_PERIODIC; }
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
 *   that is not hostile; cast.ts rollHit). The one positive spell here whose target is not the caster.
 * - Death Coil's damage 47632 (S2c1 Task 12, negative): its one effect SCHOOL_DAMAGE on TARGET_UNIT_TARGET_ENEMY 6 (school damage
 *   only is never positive, SI l.3086–3100); no spell_custom_attr row (checked 24 Nov 2026).
 * - Healing Touch 48378 (S3a1 Task 3, positive): one HEAL on TARGET_UNIT_TARGET_ALLY 21, no aura, no trigger, no AURA_IS_DEBUFF
 *   (Attributes 0x10000), no Mechanic; no spell_custom_attr row (checked 25 Nov 2026).
 * - Rejuvenation 48441 and Regrowth 48443 (S3a1 Task 4, positive): PERIODIC_HEAL (and Regrowth's HEAL) on TARGET_UNIT_TARGET_ALLY 21
 *   (PERIODIC_HEAL is positive, SI l.3057–3262 has no negative case for it); Attributes 0x10000, no AURA_IS_DEBUFF, no Mechanic, no
 *   trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Lifebloom 48451 (S3a1 Task 5, positive): PERIODIC_HEAL and DUMMY on TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000; its bloom 33778
 *   (one HEAL on TARGET_UNIT_CASTER 1) and its mana back 64372 (one ENERGIZE on 1), cast by its script (D l.674, l.679); no AURA_IS_DEBUFF,
 *   no Mechanic, no spell_custom_attr row for any (checked 25 Nov 2026).
 * - Swiftmend 18562 (S3a1 Task 6, positive): one HEAL on TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000, no AURA_IS_DEBUFF, no Mechanic,
 *   no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Innervate 29166 (S3a1 Task 7, positive): one PERIODIC_ENERGIZE on TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000, no AURA_IS_DEBUFF,
 *   no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Nourish 50464 (S3a2 Task 11, positive): one HEAL on TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000, no AURA_IS_DEBUFF, no Mechanic,
 *   no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Wild Growth 53251 (S3a2 Task 12, positive): PERIODIC_HEAL at 63/31 and DUMMY at 87/31 (none of _IsPositiveTarget's enemy targets,
 *   SI l.3274–3295); Attributes 0x10000, no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Tranquility 48447 (S3a2 Task 13, positive): APPLY_AREA_AURA_PARTY of a DUMMY at TARGET_DEST_DYNOBJ_ALLY 29 and PERIODIC_TRIGGER_SPELL
 *   at TARGET_UNIT_CASTER 1; its tick 48445: one HEAL at TARGET_DEST_CHANNEL_TARGET 76 with TARGET_UNIT_DEST_AREA_PARTY 34. Attributes
 *   0x10000 and 0, no AURA_IS_DEBUFF, no Mechanic; no spell_custom_attr row (checked 25 Nov 2026).
 * - Nature's Swiftness 17116 (S3a2 Task 14, positive): one ADD_PCT_MODIFIER (CASTING_TIME −100) on TARGET_UNIT_CASTER 1; Barkskin 22812
 *   (positive): REDUCE_PUSHBACK, MOD_DAMAGE_PERCENT_TAKEN −20 and PROC_TRIGGER_SPELL of 50411 on 1; Dazed 50411 (negative): one
 *   MOD_DECREASE_SPEED −50 on TARGET_UNIT_TARGET_ENEMY 6. No AURA_IS_DEBUFF on the first two, no Mechanic on any; no spell_custom_attr row
 *   (checked 25 Nov 2026).
 * - Remove Curse 2782 (S3a2 Task 15, positive): one DISPEL of DISPEL_CURSE on TARGET_UNIT_TARGET_ALLY 21; no aura, no trigger;
 *   Attributes 0x10000, no Mechanic; no spell_custom_attr row (checked 25 Nov 2026).
 * - Clearcasting 16870 (S3a2 Task 16, positive): one ADD_PCT_MODIFIER of SPELLMOD_COST −100 on TARGET_UNIT_CASTER 1 (a cost mod is
 *   negative only above 0, SI l.3213–3230); Nature's Grace's 16886 (positive): one MOD_CASTING_SPEED_NOT_STACK +20 on 1 (no case in
 *   _IsPositiveEffect). Attributes 0x40000 and 0, no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - Living Seed's seed 48504 (S3a2 Task 17, positive): one DUMMY on TARGET_UNIT_TARGET_ALLY 21; its bloom 48503 (positive): one HEAL on
 *   TARGET_UNIT_CASTER 1; Revitalize's 48542, 48541, 48540 and 48543 (positive): one ENERGIZE (mana, rage, energy, runic power) on 21 (48541
 *   and 48540 checked 17 Dec 2026: the same record shape, Attributes 0x8000000, no spell_custom_attr row). Attributes 0x8040000 and 0x8000000
 *   (ALLOW_WHILE_SITTING, DO_NOT_SHEATH: no AURA_IS_DEBUFF), no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - The T10 Restoration 4P's Rejuvenation 70691 (S3a2 Task 18, positive): one PERIODIC_HEAL at TARGET_DEST_CASTER 18 with
 *   TARGET_UNIT_DEST_AREA_ALLY 31; Attributes 0, no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - The premade's item procs (S3a2 Task 19, positive): the relic's Soothing 71184 (MOD_DAMAGE_DONE and MOD_HEALING_DONE +32, negative only below
 *   0, SI l.3121–3129), the Coliseum trinket's Energized 67696 (MOD_POWER_REGEN +16, no case) and the meta gem's 55382 (ENERGIZE 600) on
 *   TARGET_UNIT_CASTER 1; Althor's Abacus's Echoes of Light 71610 (HEAL at TARGET_DEST_TARGET_ANY 63 with TARGET_UNIT_DEST_AREA_ALLY 31).
 *   Attributes 0 (67696: 0x10, IS_ABILITY), no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 25 Nov 2026).
 * - The judgements' procs (S5b Task 23, positive): Judgement of Wisdom's mana 20268 (one ENERGIZE of mana) and Judgement of Light's heal
 *   20267 (one HEAL) on TARGET_UNIT_CASTER 1, cast by the attacker at itself (PAL l.1389–1390, l.1355–1356); Attributes 0x40000 and
 *   0x20040010 (DO_NOT_SHEATH; IS_ABILITY, NO_IMMUNITIES: no AURA_IS_DEBUFF), no Mechanic, no trigger; no spell_custom_attr row (checked
 *   5 Dec 2026).
 * - Focus Magic's return 54648 (S5b Task 27, positive): one MOD_SPELL_CRIT_CHANCE +3 on TARGET_UNIT_TARGET_ANY 25, which _IsPositiveTarget
 *   (SI l.3274–3295) does not list (as Death Coil's), cast by Focus Magic's holder at the mage (MAG l.615); Attributes 0, AttributesEx2 0x4,
 *   no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 5 Dec 2026).
 * - Blessing of Sanctuary's energize 57319 (S5b Task 26, positive): one ENERGIZE_PCT of mana on TARGET_UNIT_CASTER 1, cast by the holder
 *   at itself (PAL l.593–594); Attributes 0x20040000 (DO_NOT_SHEATH, NO_IMMUNITIES: no AURA_IS_DEBUFF), no Mechanic, no trigger; no
 *   spell_custom_attr row (checked 5 Dec 2026).
 * - The Protection Paladin's seal and judgements (S6a Task 4, negative): the judgements 53408, 20271, 53407 (one SCRIPT_EFFECT), their debuffs
 *   20184, 20185, 20186, Judgement of Vengeance 31804 and Judgement 54158 (SCHOOL_DAMAGE), Judgements of the Just 68055 (HASTE_MELEE),
 *   Heart of the Crusader 21183, 54498, 54499 (MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE), the seal's damage 42463 (WEAPON_PERCENT_DAMAGE),
 *   Holy Vengeance 31803 (PERIODIC_DAMAGE), Vindication 26017 (MOD_ATTACK_POWER −46): every effect at TARGET_UNIT_TARGET_ENEMY 6, which
 *   _IsPositiveTarget (SI l.3274–3295) makes negative; no Mechanic; no spell_custom_attr row (checked 5 Dec 2026).
 * - Holy Shield 48952 (S6a Task 5, positive): MOD_BLOCK_PERCENT +30, PROC_TRIGGER_DAMAGE and MOD_RATING 0 at TARGET_UNIT_CASTER 1; Redoubt's
 *   20132 (positive): MOD_BLOCK_PERCENT +30 at 1. No sign case of _IsPositiveEffect (SI l.3118–3133) for these aura types; Attributes
 *   0x50000 and 0x9000000, no AURA_IS_DEBUFF, no Mechanic, no trigger; no spell_custom_attr row (checked 5 Dec 2026).
 * - Shield of Righteousness 61411 and Hammer of the Righteous 53595 (S6a Task 6, negative): one SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6;
 *   no Mechanic; no spell_custom_attr row (checked 5 Dec 2026).
 * - The paladin's other damage spells (S6a Task 7, negative): Consecration 48819 (PERSISTENT_AREA_AURA of PERIODIC_DAMAGE at TARGET_DEST_CASTER
 *   18 with TARGET_UNIT_DEST_AREA_ENEMY 16), Avenger's Shield 48827 (SCHOOL_DAMAGE and MOD_DECREASE_SPEED −50 at 6), Exorcism 48801, Hammer
 *   of Wrath 48806 (SCHOOL_DAMAGE at 6), Holy Wrath 48817 (SCHOOL_DAMAGE and MOD_STUN at TARGET_UNIT_SRC_AREA_ENEMY 15), Shield of the
 *   Templar's silence 63529 (MOD_SILENCE at 6): enemy targets (_IsPositiveTarget SI l.3274–3295); no spell_custom_attr row (checked 5 Dec 2026).
 * - The taunts (S6a Task 8): Hand of Reckoning 62124 (negative: ATTACK_ME and MOD_TAUNT at 6), its damage 67485 (negative: SCHOOL_DAMAGE at
 *   6), Righteous Defense's taunt 31790 (negative: ATTACK_ME and MOD_TAUNT at 6); Righteous Defense 31789 (**positive**: a DUMMY at
 *   TARGET_UNIT_TARGET_ALLY 21 and a TRIGGER_SPELL at TARGET_UNIT_CASTER 1); its trigger 31980 (negative: a DUMMY at TARGET_UNIT_SRC_AREA_ENEMY
 *   15). No Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - The paladin's mana (S6a Task 9, positive): Divine Plea 54428 (OBS_MOD_POWER +5, ADD_PCT_MODIFIER of op 0 −50, not SPELLMOD_COST (SI
 *   l.3208–3237), MOD_DAMAGE_PERCENT_TAKEN 0), Spiritual Attunement's mana 31786 (one ENERGIZE) and Guarded by the Light's 63521 (one
 *   SCRIPT_EFFECT), every effect at TARGET_UNIT_CASTER 1; Attributes 0x10000, 0x29040000 and 0 (no AURA_IS_DEBUFF), no Mechanic, no trigger;
 *   no spell_custom_attr row (checked 6 Dec 2026).
 * - The absorbs, the split and the heals (S6a Task 10): Sacred Shield 53601 (a DUMMY at TARGET_UNIT_TARGET_ALLY 21) and its absorb 58597
 *   (SCHOOL_ABSORB and DUMMY at 21), Divine Sacrifice 64205 (APPLY_AREA_AURA_PARTY of SPLIT_DAMAGE_PCT at 1), Lay on Hands 48788 (HEAL_MAX_HEALTH
 *   and ENERGIZE at 21), Divine Protection 498 (MOD_DAMAGE_PERCENT_TAKEN at 1), Ardent Defender's heal 66235 (HEAL at 1), the markers 61987 and
 *   61988 (a DUMMY at 1), Divine Guardian's 70940 (APPLY_AREA_AURA_RAID of MOD_DAMAGE_PERCENT_TAKEN at 1): positive, no AURA_IS_DEBUFF
 *   (Attributes 0x10000, 0x8010000, 0, 0x50000, 0x50000, 0, 0x28000180, 0x28000180, 0); Ardent Defender's debuff 66233 (a DUMMY at 1) and
 *   Forbearance 25771 (MECHANIC_IMMUNITY at TARGET_UNIT_TARGET_ANY 25): **negative**, SPELL_ATTR0_AURA_IS_DEBUFF (0xAC000000, 0x24000000;
 *   SI l.3059–3061). No Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - The items' procs (S6a Task 11, positive): the T10 4P's Deliverance 70760 (MOD_DODGE_PERCENT +12), the Libram's Holy Strength 67371
 *   (MOD_STAT of strength +200), Blood Draining's Blood Reserve 64568 (PROC_TRIGGER_SPELL) and its heal 64569 (HEAL): every effect at
 *   TARGET_UNIT_CASTER 1; Attributes 0, 0, 0 and 0x9000000 (no AURA_IS_DEBUFF), no Mechanic, no trigger; no spell_custom_attr row (checked
 *   6 Dec 2026).
 * - Power Word: Shield 48066 (S7a1 Task 3, positive): one SCHOOL_ABSORB at TARGET_UNIT_TARGET_ALLY 21; Attributes 0x50000 (no
 *   AURA_IS_DEBUFF); its Mechanic MECHANIC_SHIELD 19 is not one _IsPositiveEffect reads (only MECHANIC_IMMUNE_SHIELD, SI l.3063–3069); no
 *   spell_custom_attr row (checked 6 Dec 2026).
 * - Weakened Soul 6788 (S7a1 Task 3, **negative**): MECHANIC_IMMUNITY 77 of MECHANIC_SHIELD 19 at TARGET_UNIT_TARGET_ANY 25 (a non-positive
 *   immunity, SI l.3193–3204); Attributes 0x24000000, with SPELL_ATTR0_AURA_IS_DEBUFF (SI l.3059–3061). It is Power Word: Shield's
 *   ExcludeTargetAuraSpell, so its precast (Spell::PrepareTriggersExecutedOnHit S l.9172–9180). No spell_custom_attr row (checked 6 Dec 2026).
 * - Flash Heal 48071 and Greater Heal 48063 (S7a1 Task 4, their records for Renewed Hope's crit; cast from Task 7; positive): one HEAL at
 *   TARGET_UNIT_TARGET_ALLY 21; Attributes 0x10000 (no AURA_IS_DEBUFF), no Mechanic; Borrowed Time's buff 59891 (S7a1 Task 4, positive):
 *   one MOD_CASTING_SPEED_NOT_STACK at TARGET_UNIT_CASTER 1; Attributes 0x50000, no Mechanic. No spell_custom_attr row for any (checked
 *   6 Dec 2026).
 * - The Glyph of Power Word: Shield's heal 56160 (S7a1 Task 5, positive): one HEAL at TARGET_UNIT_TARGET_ALLY 21; Attributes 0x9010000 (no
 *   AURA_IS_DEBUFF), no Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - Rapture's spells (S7a1 Task 6, positive): 47755 (ENERGIZE of mana at TARGET_UNIT_CASTER 1; Attributes 0x28040000) and 63654, 63653,
 *   63655, 63652 (ENERGIZE of mana, rage, energy and runic power at TARGET_UNIT_TARGET_ALLY 21; Attributes 0x8000000): ENERGIZE is not in
 *   the effect switch (SI l.3078–3245), the targets are positive (_IsPositiveTarget, l.3248–3249), no trigger, no AURA_IS_DEBUFF, no
 *   Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - The direct heals (S7a1 Task 7, positive): Binding Heal 48120 (HEAL at TARGET_UNIT_TARGET_ALLY 21 and at TARGET_UNIT_CASTER 1), Desperate
 *   Prayer 48173 (HEAL at 1), Renew 48068 (PERIODIC_HEAL at 21), Prayer of Healing 48072 (HEAL at 21 with TARGET_UNIT_LASTTARGET_AREA_PARTY 37):
 *   Attributes 0x10000; Grace 47930 (MOD_HEALING_RECEIVED 283 of +3 at 21; Attributes 0x50000) and the T10 2P's Blessed Healing 70772
 *   (PERIODIC_HEAL at 21; 0x50010): neither aura is in the aura switch (SI l.3119–3244), the targets are positive, no AURA_IS_DEBUFF, no
 *   Mechanic; no spell_custom_attr row for any (checked 6 Dec 2026).
 * - Divine Aegis's absorb 47753 (S7a1 Task 8, positive): one SCHOOL_ABSORB at TARGET_UNIT_TARGET_ALLY 21; Attributes 0x50000, no Mechanic; no
 *   spell_custom_attr row (checked 6 Dec 2026).
 * - Penance (S7a2 Task 1): 53007 (DUMMY at TARGET_UNIT_TARGET_ANY 25: positive, not an enemy target of _IsPositiveTarget SI l.3274–3295),
 *   its heal channel 52988 (APPLY_AURA DUMMY at 21, PERIODIC_TRIGGER_SPELL at 1 of 52985, whose HEAL is always positive,
 *   SI l.3081, so the deep check at l.3141–3159 passes: positive), the heal 52985 (HEAL at TARGET_UNIT_CHANNEL_TARGET 77: positive),
 *   the damage channel 53003 (APPLY_AURA DUMMY at TARGET_UNIT_TARGET_ENEMY 6: negative) and its damage 53000 (only
 *   SCHOOL_DAMAGE, never positive, SI l.3091–3104; at 77, not an ally target here: negative). Attributes 0x20010100 and 0x10000 (no
 *   AURA_IS_DEBUFF), no Mechanic; no spell_custom_attr row for any (checked 6 Dec 2026).
 * - Prayer of Mending (S7a2 Task 2, positive): 48113 (TRIGGER_SPELL_WITH_VALUE of 48111 and TRIGGER_SPELL of 41637 at TARGET_UNIT_TARGET_RAID
 *   57, not an enemy target; both triggers positive, so the deep check at l.3254–3259 passes), its aura 48111 (RAID_PROC_FROM_CHARGE_WITH_VALUE
 *   225 at 57: not in the aura switch, SI l.3119–3244), its heal 33110 (HEAL at 1: always positive, l.3081), its visual 41637 (DUMMY at
 *   TARGET_UNIT_TARGET_ANY 25). Attributes 0x10000, 0x10000, 0x8040000, 0x28000000 (no AURA_IS_DEBUFF), no Mechanic; no
 *   spell_custom_attr row for any (checked 6 Dec 2026).
 * - Pain Suppression 33206 (S7a2 Task 3, positive): MOD_DAMAGE_PERCENT_TAKEN 87 −40 and MOD_DISPEL_RESIST 235 +65 at TARGET_UNIT_TARGET_ALLY 21
 *   (neither aura in the switch, SI l.3119–3244: 87 is not MOD_DAMAGE_TAKEN 14); Attributes 0x50000 (no AURA_IS_DEBUFF), no Mechanic; no
 *   spell_custom_attr row (checked 6 Dec 2026).
 * - Power Infusion 10060 (S7a2 Task 4, positive): MOD_CASTING_SPEED_NOT_STACK 65 +20 and MOD_POWER_COST_SCHOOL_PCT 72 −20 at
 *   TARGET_UNIT_TARGET_ALLY 21 (neither aura in the switch, SI l.3119–3244); Attributes 0x50000 (no AURA_IS_DEBUFF), no Mechanic; no
 *   spell_custom_attr row (checked 6 Dec 2026).
 * - Inner Focus 14751 (S7a2 Task 5, positive): ADD_PCT_MODIFIER of SPELLMOD_COST −100 (a negative COST value is positive, SI l.3214–3231)
 *   and ADD_FLAT_MODIFIER of SPELLMOD_CRITICAL_CHANCE +25 at TARGET_UNIT_CASTER 1; Attributes 0x2050000 (no AURA_IS_DEBUFF), no Mechanic;
 *   no spell_custom_attr row (checked 6 Dec 2026).
 * - Divine Hymn (S7a2 Task 6, positive): 64843 (PERIODIC_TRIGGER_SPELL 23 of 64844 and a DUMMY aura at TARGET_UNIT_CASTER 1; the trigger's
 *   effects at positive targets are positive in the deep check, SI l.3141–3160, so the main cast stays positive) and its tick 64844 (HEAL,
 *   always positive, l.3081; MOD_HEALING_PCT 118 +10, not below 0, l.3124–3128; both at TARGET_SRC_CASTER 22 with TARGET_UNIT_SRC_AREA_ALLY
 *   30, not enemy targets, l.3274–3295). Attributes 0x10000 and 0 (no AURA_IS_DEBUFF), no Mechanic; spell_custom_attr: 64844 has
 *   SPELL_ATTR0_CU_POSITIVE_EFF0 | _EFF1 (0x6000000, SpellInfo.h l.202–203; IsPositiveEffect SI l.1284–1297), the same answer; 64843 no row
 *   (checked 6 Dec 2026).
 * - Hymn of Hope (S7a2 Task 7, positive): 64901 (PERIODIC_TRIGGER_SPELL 23 of 64904 and a DUMMY aura at TARGET_UNIT_CASTER 1; the
 *   trigger's effects positive in the deep check, SI l.3141–3160) and its tick 64904 after SIC l.1215–1226 (effect 0 empty, skipped;
 *   MOD_INCREASE_ENERGY_PERCENT 132 +20 at 22/30, not in the aura switch, SI l.3119–3244; ENERGIZE_PCT 137 at 30, always positive,
 *   l.3084). Attributes 0x10000 and 0 (no AURA_IS_DEBUFF), no Mechanic; spell_custom_attr: 64904 has SPELL_ATTR0_CU_POSITIVE_EFF1 | _EFF2
 *   (0xC000000), the same answer; 64901 no row (checked 6 Dec 2026).
 * - The cures (S7a2 Task 8, positive): Dispel Magic 988 (DISPEL 38 at TARGET_UNIT_TARGET_ANY 25: not in the effect switch, SI l.3077–3111,
 *   and 25 is not an enemy target, l.3274–3295, at a friend and an enemy alike), Abolish Disease 552 (PERIODIC_TRIGGER_SPELL
 *   of 10872, whose DISPEL at 21 is positive in the deep check, SI l.3141–3160, and DISPEL at TARGET_UNIT_TARGET_ALLY 21) and its tick 10872
 *   (DISPEL at 21). Attributes 0x10000, 0x50800, 0 (no AURA_IS_DEBUFF), no Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - Inner Fire 48168 (S7a2 Task 10, positive): MOD_RESISTANCE 22 +2440 (not in the aura switch), MOD_HEALING_DONE 135 +120 and
 *   MOD_DAMAGE_DONE 13 +120 (negative only below 0, SI l.3121–3129), all at TARGET_UNIT_CASTER 1; Attributes 0x10000 (no AURA_IS_DEBUFF),
 *   no Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - Focused Will's buff 45242 (S7a2 Task 11, positive): MOD_DAMAGE_PERCENT_TAKEN 87 −4 (not in the aura switch: 87 is not MOD_DAMAGE_TAKEN
 *   14) and MOD_HEALING_PCT 118 +5 (negative only below 0, SI l.3124–3128), at TARGET_UNIT_CASTER 1; Attributes 0x1000000 (no
 *   AURA_IS_DEBUFF), no Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - Revitalized 71584 (S7a2 Task 14, positive; Purified Lunar Dust 71585's trigger): MOD_POWER_REGEN 85 +304 at TARGET_UNIT_CASTER 1
 *   (85 is not in the aura switch, SI l.3113–3260; SpellInfo.cpp names it only in the food and drink check, l.2104), Attributes 0, no
 *   Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
 * - Psychic Scream 10890 (charmed runners Task 8, negative): MOD_FEAR 7 and MOD_INCREASE_SPEED 31 at TARGET_SRC_CASTER 22 /
 *   TARGET_UNIT_SRC_AREA_ENEMY 15; MOD_FEAR is negative in the aura switch (SI l.3171–3179), and 15 is not an ally target here, so
 *   isPositiveSpell gives the same answer. Attributes 0x50000 (no AURA_IS_DEBUFF), Mechanic 5 (fleeing); no spell_custom_attr row in
 *   .pb-build/data/sql/base/db_world/spell_custom_attr.sql (checked 7 Dec 2026).
 * - The charm table's spells (charmed runners Task 11, negative) [Fable, 7 Dec 2026, Checkpoint A]: Wrath 48461, Mind Blast 48127 and Shadow
 *   Word: Death 48158 (SCHOOL_DAMAGE 2 alone: never positive, SI l.3093–3106, the loop reads effIndex, so `only` stays true), Moonfire 48463
 *   and Holy Fire 48135 (the same, and PERIODIC_DAMAGE 3 at TARGET_UNIT_TARGET_ENEMY 6: not at the caster, SI l.3180–3184, so the target decides, a non-positive one, l.3248–3249, l.3274–3291),
 *   Shadow Word: Pain 48125 (PERIODIC_DAMAGE at 6), Holy Nova 48078 (SCHOOL_DAMAGE at 22/15), Hammer of Justice 10308 and Shackle Undead 10955
 *   (a single MOD_STUN 12, SI l.3163–3165), Turn Evil 10326 (MOD_FEAR 7, l.3171–3179; MOD_INCREASE_SPEED 31 at 6). Attributes 0x10000,
 *   0x50000, 0x40010000, 0x40110000 (no AURA_IS_DEBUFF 0x04000000); Mechanics none, 12 (stun), 20 (shackle), 23 (turn), none of them
 *   MECHANIC_IMMUNE_SHIELD (l.3063–3069); no spell_custom_attr row (.pb-build/data/sql/base/db_world/spell_custom_attr.sql, checked 7 Dec 2026).
 *   Entangling Roots 53308 (negative): MOD_ROOT 26 (SI l.3171–3179) and PERIODIC_DAMAGE 3 at TARGET_UNIT_TARGET_ENEMY 6; Attributes
 *   0x40010000, Mechanic 7 (root); no spell_custom_attr row.
 *   Holy Nova's heal 48076 (positive; spell_linked_spell 48078 → 48076, type 0): HEAL 10 at TARGET_UNIT_PARTY_CASTER 20, always positive
 *   (SI l.3080–3086); Attributes 0x10000, no Mechanic; no spell_custom_attr row.
 *   The school immunities (charmed runners Task 11): Ice Block 45438 (positive): Mechanic 29 MECHANIC_IMMUNE_SHIELD makes every effect
 *   positive (SI l.3063–3069) before the aura switch; its MOD_STUN and two SCHOOL_IMMUNITY effects at TARGET_UNIT_CASTER 1 (ally targets here,
 *   the same answer); Attributes 0x50000. Cyclone 33786 (negative): MOD_STUN 12 at effect 0 with effects 1 and 2 present (SI l.3163–3165:
 *   no answer), SCHOOL_IMMUNITY 39 and MOD_HEALING_PCT 118 −100 (negative below 0, l.3121–3128), all at TARGET_UNIT_TARGET_ENEMY 6
 *   (non-positive, l.3248–3249); Attributes 0x10000, Mechanic 18 (banish). Hypothermia 41425 (negative): SPELL_ATTR0_AURA_IS_DEBUFF
 *   (Attributes 0x24000000, SI l.3059–3061). No spell_custom_attr row for the three (spell_custom_attr.sql and the updates, checked 7 Dec 2026).
 *   Dominate Mind's scale aura 73261 (positive; Ice Block's purge reads every held aura's positivity, auras.ts purgeNegative): MOD_SCALE 61 at
 *   TARGET_UNIT_CASTER 1 (cast by the charmed target on itself, boss_lady_deathwhisper.cpp l.654), not in the aura switch; Attributes 0x100,
 *   no Mechanic; no spell_custom_attr row (checked 7 Dec 2026).
 *   Shadow Word: Death's backlash 32409 (negative; spell_pri_shadow_word_death, PRI l.855–875): PERIODIC_DAMAGE 3 at TARGET_UNIT_CASTER 1,
 *   negative at the caster (SI l.3180–3183, isPositiveSpell's rule); Attributes 0x200000, no Mechanic; no spell_custom_attr row (checked
 *   7 Dec 2026).
 *   Flamestrike 42926 (negative): SCHOOL_DAMAGE 2 at TARGET_UNIT_DEST_AREA_ENEMY 16 and PERSISTENT_AREA_AURA 27 at TARGET_DEST_DYNOBJ_ENEMY 28,
 *   both non-positive targets (_IsPositiveTarget SI l.3274–3290); Attributes 0x10000, no Mechanic; no spell_custom_attr row (checked 7 Dec 2026).
 *   Cone of Cold 42931 (negative): MOD_DECREASE_SPEED 33, SCHOOL_DAMAGE 2 and MOD_HEALING_PCT 118 (misc 127, amount 0) at
 *   TARGET_UNIT_CONE_ENEMY_104, a non-positive target (_IsPositiveTarget SI l.3274–3290); Attributes 0x10000, no Mechanic; no spell_custom_attr
 *   row (checked 7 Dec 2026).
 *   Arcane Blast 42897 (negative): SCHOOL_DAMAGE 2 at TARGET_UNIT_TARGET_ENEMY 6 (the school-damage case, SI l.3091–3105, and the target,
 *   l.3274–3290), and TRIGGER_SPELL 64 at the caster whose trigger 36032 is negative (l.3250–3255). Its debuff 36032 (negative):
 *   SPELL_ATTR0_AURA_IS_DEBUFF (Attributes 0x04040000, SI l.3059–3061). No spell_custom_attr row for either (checked 7 Dec 2026).
 *   Hand of Protection 10278 (positive): Mechanic 29 MECHANIC_IMMUNE_SHIELD makes every effect positive (SI l.3063–3069), before its
 *   SCHOOL_IMMUNITY 39 and MOD_PACIFY 25 at TARGET_UNIT_TARGET_RAID 57; Attributes 0x50000, no AURA_IS_DEBUFF; no spell_custom_attr row
 *   (checked 7 Dec 2026).
 *   The bots' crowd controls as module auras (charmed runners, Fable 7 Dec 2026: a control outlasts the charm and a healer's HasAuraToDispel
 *   asks its positivity; healTarget.ts positiveOn, from the module casts' export): Polymorph 12826, Hex 51514, Fear 6215 and Blind 2094
 *   (negative): every effect at TARGET_UNIT_TARGET_ENEMY 6, a non-positive target (_IsPositiveTarget SI l.3274–3290); Attributes 0x40110000,
 *   0x40110000, 0x40010000, 0x40110010 (no AURA_IS_DEBUFF 0x04000000); Mechanic 17, 17, 5, 2 (Spell.dbc field 3, read 7 Dec 2026), none
 *   MECHANIC_IMMUNE_SHIELD 29 (l.3063–3069); no spell_custom_attr row (spell_custom_attr.sql and the updates, checked 7 Dec 2026). Cyclone
 *   33786 is above.
 * - The Death Knight and druid kits (all classes goal, 17 Dec 2026; no spell_custom_attr row for any, checked 17 Dec 2026; none has
 *   SPELL_ATTR0_AURA_IS_DEBUFF or Mechanic MECHANIC_IMMUNE_SHIELD 29, SI l.3059–3069): Strangulate 47476 (negative): MOD_SILENCE 27 (SI
 *   l.3171–3179) and DUMMY at TARGET_UNIT_TARGET_ENEMY 6. Lichborne 49039 (positive): three
 *   MECHANIC_IMMUNITY 77 of mechanics 1, 5 and 10, none of the non-positive immunities (l.3196–3209), at the caster. Blood Presence 48266 and
 *   Unholy Presence 48265 (positive): MOD_DAMAGE_PERCENT_DONE +15, MOD_HEALING_PCT 118 0 (not below 0), MOD_THREAT 10, MOD_MELEE_HASTE 138
 *   and ADD_FLAT_MODIFIER 107 of SPELLMOD 21 (only SPELLMOD_COST counts, l.3210–3236), all at the caster. Tree of Life 33891 (positive):
 *   MOD_SHAPESHIFT 36 and MECHANIC_IMMUNITY of mechanic 17 at the caster, as the other forms. Feral Swiftness 24867 and 24864 (positive):
 *   MOD_DODGE_PERCENT 49 +2 and +4 at the caster. Furor's 17099 and 17057 (positive): ENERGIZE 30 and INTERRUPT_REGEN 94 at the caster. Abolish Poison 2893 and its tick
 *   3137 (positive), as Abolish Disease 552: PERIODIC_TRIGGER_SPELL of 3137, whose DISPEL at 21 is positive, and DISPEL at 21. Cower 48575
 *   (negative): THREAT 63 at TARGET_UNIT_TARGET_ENEMY 6 (a non-positive target, l.3248–3249). Bash 8983 (negative): a single MOD_STUN 12
 *   (l.3163–3165) at 6.
 * - Lady Deathwhisper's Curse of Torpor 71237 (negative; the module casts' export, read 22 Dec 2026): one APPLY_AURA of MOD_COOLDOWN 196 at
 *   TARGET_UNIT_TARGET_ENEMY 6 (a non-positive target, l.3248–3249); Attributes 0, no spell_custom_attr row. Asked by a school immunity's
 *   purge on its holder (auras.ts purgeNegative: a mage's Ice Block).
 * - Lady Deathwhisper's Touch of Insignificance 71204 (negative; the module casts' export, read 22 Dec 2026): one APPLY_AURA of MOD_THREAT 10
 *   at 6 (the aura switch's default, then the non-positive target); Attributes 0; its spell_custom_attr row 0x1000 is SPELL_ATTR0_CU_NEGATIVE_EFF0.
 * - The Shadowfiend's Mana Leech 28305 (positive; read 23 Dec 2026): DUMMY 4, MOD_EXPERTISE 240 of 55 + 1 and MOD_HIT_CHANCE 54 of 8 + 1 (none
 *   below 0), each at TARGET_UNIT_CASTER 1; no spell_custom_attr row, no SpellInfoCorrections entry. Asked when a silenced Shadowfiend's swing
 *   triggers 34650 (cast.ts checkCast).
 * - Her Frostbolt 71420 and Frostbolt Volley 72905 (negative; the module casts' export, read 23 Dec 2026): SCHOOL_DAMAGE (never positive, SI
 *   l.3093–3106) and MOD_DECREASE_SPEED 33 at TARGET_UNIT_TARGET_ENEMY 6, the Volley's at TARGET_SRC_CASTER 22 and
 *   TARGET_UNIT_SRC_AREA_ENEMY 15; no spell_custom_attr row, no SpellInfoCorrections entry.
 * - A Cult Fanatic's Vampiric Might 70674 (positive; the module casts' export, read 22 Dec 2026): MOD_DAMAGE_PERCENT_DONE 79 of 24 + 1 (not
 *   below 0) and a DUMMY aura 4, both at TARGET_UNIT_CASTER 1; Attributes 0, no spell_custom_attr row, no SpellInfoCorrections entry. Asked by
 *   a magic dispel at the fanatic (dispel.ts dispellableList: a warrior's Shield Slam 47488).
 * Tasks that add spells check them and add them here.
 */
export const POSITIVITY_CHECKED: Set<number> = new Set([70872, // A vampire's heal under Lana'thel: one HEAL at TARGET_UNIT_CASTER (positive).
  28305, 70674, 71237, 71204, 72905, 71420, 45438, 33786, 12826, 51514, 6215, 2094, 41425, 73261, 32409, 42926, 42931, 42897, 36032, 10278, 10890, 53308, 48076, 48461, 48127, 48158, 48463, 48135, 48125, 48078, 10308, 10955, 10326, 42833, 42891, 42859, 42873, 55360, 55362, 12536, 48108, 22959, 29077, 44450, 67545, 70753, 71601, 71600, 71605, 12654, 12051, 49930, 48982,
  47809, 47813, 47864, // Shadow Bolt, Corruption and Curse of Agony: damage at TARGET_UNIT_TARGET_ENEMY.
  // The charm tables of every spec (17 Dec 2026, charm.ts CHARM_PREMADES): Scare Beast 14327 (MOD_FEAR, its speed effect at the enemy too),
  // Mongoose Bite 53339, Incinerate 47838 and Heroic Throw 57755 (SCHOOL_DAMAGE alone: never positive, SI l.3093–3106), Gouge 1776 (damage,
  // combo point, MOD_STUN) and Repentance 20066 (MOD_STUN), all at TARGET_UNIT_TARGET_ENEMY: negative. Aspect of the Pack 13159 (two
  // APPLY_AREA_AURA_RAID effects at the caster): positive.
  14327, 53339, 47838, 57755, 1776, 20066, 13159,
  // The boss modules' damage spells (20 Dec 2026), read as one may hit a vanished rogue (stealthKept), all negative: a SCHOOL_DAMAGE effect (Impale 69062,
  // Bone Storm 69075, Coldflame 69146, Deathchill Bolt 70594 and Blast 70906, Shadow Cleave 70670, Dark Martyrdom 70903 and 71236, Shadow Bolt 71254, Frostbolt
  // 71420 and its volley 72905, Vengeful Blast 71544, Mark of the Fallen Champion 72255, Blood Nova 72380; SI l.3093–3106), PERIODIC_DAMAGE_PERCENT
  // (Impaled 69065), else at an enemy target (Frost Fever 67767, Bone Slice 69055, Necrotic Strike 70659, Death and Decay 71001, Boiling Blood 72385, Rune of
  // Blood 72409). None has SPELL_ATTR0_AURA_IS_DEBUFF or Mechanic IMMUNE_SHIELD; the spell_custom_attr rows of 69146 (0x20000000) and 72255
  // (0x8000) set no positivity.
  // Sindragosa's (25 Dec 2026), all negative: SCHOOL_DAMAGE, an enemy target (22/15, 24, 53, 79) or SPELL_ATTR0_AURA_IS_DEBUFF (70106, 69766, 70126, 71665).
  70084, 70106, 19983, 71077, 69649, 73061, 69770, 70123, 70157, 71665, 69845, 69762, 69766, 70126, 70127,
  // Halion's (25 Dec 2026), all negative: SCHOOL_DAMAGE, PERIODIC_DAMAGE or WEAPON_PERCENT_DAMAGE at an enemy.
  74524, 74531, 74525, 74806, 74648, 74712, 74717, 74562, 74792, 74607, 74799, 74630, 74802, 75883, 75483, 74769, 78862, 75886,
  // The gunships' (25 Dec 2026), all negative: SCHOOL_DAMAGE or WEAPON_PERCENT_DAMAGE at an enemy.
  69400, 69402, 70161, 69680, 69651, 69653, 15284, 70309,
  // The Lich King's (25 Dec 2026), all negative: SCHOOL_DAMAGE, PERIODIC_DAMAGE or WEAPON_PERCENT_DAMAGE at an enemy; the grip 68985 (CONTROL_VEHICLE
  // at an enemy target).
  70541, 68983, 72133, 69242, 69099, 69108, 72754, 69409, 73529, 73488, 70503, 68980, 73654, 73576, 70337, 72149, 69397, 68985, 72143,
  67767, 69055, 69062, 69065, 69075, 69146, 70594, 70659, 70670, 70903, 70906, 71001, 71236, 71254, 71420, 71544, 72255, 72380, 72385, 72409, 72905,
  // Festergut's (24 Dec 2026), all negative: SCHOOL_DAMAGE of Pungent Blight 69195, Gaseous Blight 69159, Gastric Bloat 72219, Gastric Explosion 72227 and
  // Malleable Goo 72297; PERIODIC_DAMAGE of Blighted Spores 69290 and Vile Gas 69240; Vile Gas 69244's SCHOOL_DAMAGE at the allies around its caster.
  69195, 69159, 69290, 69240, 69244, 72219, 72227, 72297,
  // Rotface's (24 Dec 2026), all negative: SCHOOL_DAMAGE of Slime Spray 69507, Ooze Flood 69789, the Radiating Oozes 69751 and 69761, Unstable Ooze
  // Explosion 69833 and Sticky Ooze 69778; PERIODIC_DAMAGE of Mutated Infection 69674.
  69507, 69674, 69789, 69751, 69761, 69833, 69778,
  // Putricide's (24 Dec 2026), all negative: SCHOOL_DAMAGE of Slime Puddle 70346, Ooze Eruption 70492, Expunged Gas 70701, Malleable Goo 70853, Choking
  // Gas 71278 and its explosion 71279, Mutated Plague 72454 and Mutated Transformation 70402; PERIODIC_DAMAGE of Volatile Ooze Adhesive 70447,
  // Gaseous Bloat 70672, Unbound Plague 70911 and Regurgitated Ooze 70539; Mutated Slash 70542's WEAPON_PERCENT_DAMAGE at an enemy.
  70346, 70447, 70492, 70672, 70701, 70853, 71278, 71279, 70911, 72454, 70402, 70539, 70542,
  // The debuffs Festergut and Putricide put on players, asked by a school immunity's purge (24 Dec 2026), all negative: SPELL_ATTR0_AURA_IS_DEBUFF
  // of Gas Spore 69279, Inoculated 69291, Plague Sickness 70953, Ooze Variable 74118 and Gas Variable 74119; Tear Gas 71615's MOD_STUN at the area's
  // enemies; Mutated Plague 72451's PERIODIC_TRIGGER of 72454, a damage spell.
  69279, 69291, 70953, 71615, 72451, 74118, 74119,
  // The Blood Prince Council's (24 Dec 2026), all negative: SCHOOL_DAMAGE of Shadow Lance 71405 and 71815, Flames 71393, Empowered Flare 71708, Kinetic
  // Bomb 72052, Shock Vortex 71944, 72039 and 72038 and Shadow Prison 72999; PERIODIC_DAMAGE of Glittering Sparks 71807 and Shadow Resonance 71822;
  // Shadow Prison 73001's aura 226 at the zone's players, whose script hurts them.
  71405, 71815, 71393, 71708, 72052, 71944, 72039, 72038, 72999, 71807, 71822, 73001,
  // Lana'thel's (24 Dec 2026), all negative: SCHOOL_DAMAGE of the Shroud 70985, both bites 71726 and 70946, the Pact 71341, the patches 71268 and
  // the bolts 71818, 71447 and 71446; SHARE_DAMAGE_PCT 70821; WEAPON_PERCENT_DAMAGE and PERIODIC_DAMAGE of Delirious Slash 71623; her fear 73070
  // (MOD_FEAR) and charm 70923 (AOE_CHARM).
  70985, 71726, 70946, 71341, 71268, 71818, 71447, 71446, 70821, 71623, 73070, 70923,
  // Valithria's scourge (24 Dec 2026), all negative: SCHOOL_DAMAGE of the Volley 70759, Column 70702, Fireball 70754, Lay Waste 69326, Acid Burst
  // 70744 and Gut Spray 70633, Mana Burn 71086, PERIODIC_DAMAGE of Corrosion 70751 and Flesh Rot 72963, of the nightmares 71940. Emerald Vigor 70873 and
  // Twisted Nightmares 71941 positive: PERIODIC_ENERGIZE and percents above 0.
  70759, 70702, 70754, 69326, 70744, 70633, 71086, 70751, 72963, 71940, 70873, 71941,
  // The consumables (20 Dec 2026, character/consumables.ts): HEAL 43185, ENERGIZE 43186, the flasks' and Well Fed's attack power 99 and 124,
  // MOD_DAMAGE_DONE 13, MOD_HEALING_DONE 135, MOD_STAT 29 and health 34, Indestructible's armour 22, Speed's and Wild Magic's ratings 189, every
  // value above 0 at TARGET_UNIT_CASTER 1; no AURA_IS_DEBUFF, no Mechanic, no spell_custom_attr row: positive.
  43185, 43186, 53755, 53758, 53760, 53762, 53908, 53909, 57399, 59699,
  // Glyph of Totem of Wrath 63280 (22 Dec 2026, read when a silenced Elemental shaman casts Totem of Wrath's share 63283, seed 13-24 at Lady
  // Deathwhisper 25H): one DUMMY aura of 31 at TARGET_UNIT_CASTER; Attributes 0xC0 (no AURA_IS_DEBUFF), no Mechanic, no spell_custom_attr row
  // in .pb-build's data/sql: positive.
  63280,
  // The warlock's charm table (17 Dec 2026), each read in Spell.dbc, all negative: Banish 18647 (MOD_STUN 12 at effect 0 beside effects 1 and 2:
  // no answer, SI l.3163–3165; SCHOOL_IMMUNITY 39; aura 118 MOD_HEALING_PCT −100, negative below 0, l.3121–3128; all at TARGET_UNIT_TARGET_ENEMY
  // 6, a non-positive target, l.3248–3249, l.3274–3290); Attributes 0x40010000, Mechanic 18 (banish), not MECHANIC_IMMUNE_SHIELD. Curse of
  // Doom 47867 (PERIODIC_DAMAGE 3 at 6, l.3180–3184: not at the caster, so the target decides); Attributes 0x10000. Death Coil 47860
  // (HEALTH_LEECH 9 at 6: the effect switch's default, then the target; MOD_FEAR 7 at 6, l.3171–3179); Attributes 0x10000. Shadowflame 61290
  // (SCHOOL_DAMAGE 2 alone, never positive, l.3091–3105, at TARGET_UNIT_CONE_ENEMY_104); Attributes 0. Its DoTs 61291 and 47960 (PERIODIC_DAMAGE
  // at 6; spell_warl_shadowflame, WARL l.146–160); Attributes 0x10000. None has SPELL_ATTR0_AURA_IS_DEBUFF; no spell_custom_attr row for any
  // (acore_world, checked 17 Dec 2026).
  18647, 47867, 47860, 61290, 61291, 47960,
  // The shamans' charm spells (17 Dec 2026; Spell.dbc read that day, no spell_custom_attr row for any): Thunderstorm 59159 (negative): effect 0
  // SCHOOL_DAMAGE, whose "only school damage" loop reads its own effect three times (SI l.3091–3104) and returns false, at TARGET_UNIT_SRC_AREA_ENEMY
  // 15 (non-positive, SI l.3274–3290); Attributes 0x10000, no Mechanic. Ghost Wolf 2645 (positive): MOD_SHAPESHIFT 36, MOD_INCREASE_SPEED 31 and
  // OBS_MOD_HEALTH 20 fall to the aura switch's default (SI l.3115–3246), all at TARGET_UNIT_CASTER 1; Attributes 0x18000 (no AURA_IS_DEBUFF), no
  // Mechanic, no stealth aura. Its form boost 67116 (positive; HandleShapeshiftBoosts SAE l.1433–1435): MOD_MINIMUM_SPEED 305 at 1, the same
  // default; Attributes 0x18180, no Mechanic.
  59159, 2645, 67116,
  // The Frost Mage's kit and procs (17 Dec 2026; Spell.dbc read that day; none has SPELL_ATTR0_AURA_IS_DEBUFF 0x04000000 or Mechanic
  // MECHANIC_IMMUNE_SHIELD, SI l.3059–3069; no spell_custom_attr row for any). Positive: Cold Snap 11958 (DUMMY at TARGET_UNIT_CASTER 1),
  // Summon Water Elemental 31687 (DUMMY at TARGET_DEST_CASTER_FRONT 47) and 70908 (SUMMON 56 at 87), Ice Barrier 43039 (SCHOOL_ABSORB 69 at 1,
  // the aura switch's default, SI l.3115–3246), Fingers of Frost 74396 (DUMMY 4 at 1) and 44544 (ABILITY_IGNORE_AURASTATE 262 at 1), Fireball!
  // 57761 (ADD_PCT_MODIFIER of SPELLMOD_CASTING_TIME 14 and SPELLMOD_COST 10 at −100000: only a cost above 0 counts, l.3210–3236), Magic
  // Absorption's 29442 (ENERGIZE 30 at 1). Negative: Deep Freeze 44572 (a single MOD_STUN at effect 0, l.3163–3165), its damage 71757 and
  // Blizzard's tick 42938 (SCHOOL_DAMAGE alone, l.3091–3105), Blizzard 42940 (PERSISTENT_AREA_AURA 27 at TARGET_DEST_DYNOBJ_ENEMY 28, a
  // non-positive target, l.3274–3290), Winter's Chill 12579 (MOD_ATTACKER_SPELL_CRIT_CHANCE 179 at TARGET_UNIT_TARGET_ENEMY 6).
  // Hurricane 48467 (22 Dec 2026, Spell.dbc read that day: PERSISTENT_AREA_AURA 27 of MOD_DECREASE_SPEED and MOD_MELEE_HASTE at
  // TARGET_DEST_DYNOBJ_ENEMY 28, a non-positive target) and its tick 48466 (SCHOOL_DAMAGE at 76 with 16): negative, as Blizzard; no
  // AURA_IS_DEBUFF, no Mechanic IMMUNE_SHIELD, no spell_custom_attr row.
  48467, 48466,
  // Typhoon 61384 (24 Dec 2026, Spell.dbc read that day: a DUMMY at TARGET_DEST_TRAJ 89 and TRIGGER_SPELL of 53227, a negative trigger without an
  // aura, SI l.3233–3240) and its cone 53227 (KNOCK_BACK, SCHOOL_DAMAGE and MOD_DECREASE_SPEED at TARGET_UNIT_CONE_ENEMY_104, l.3188–3192 and a
  // non-positive target): negative; no AURA_IS_DEBUFF, no Mechanic IMMUNE_SHIELD, no spell_custom_attr row.
  61384, 53227,
  // Earthliving Weapon (Passive) 52008, the Restoration Shaman's imbue's equip aura (22 Dec 2026, Spell.dbc read that day: e0 PROC_TRIGGER_SPELL 42 at
  // TARGET_UNIT_TARGET_ALLY 21, l.3157–3159: no answer, then the target; e1 MOD_HEALING_DONE 135 of +151 at TARGET_UNIT_CASTER 1, negative only
  // below 0, l.3120–3128; no AURA_IS_DEBUFF, no Mechanic, no spell_custom_attr row): positive. Asked when it triggers under a silence on its holder (cast.ts checkCast).
  52008,
  11958, 31687, 70908, 43039, 74396, 44544, 57761, 29442, 44572, 71757, 42938, 42940, 12579,
  // The Frost Mage's Charred Twilight Scale 54572 (17 Dec 2026, Spell.dbc read that day; no AURA_IS_DEBUFF, no Mechanic, no spell_custom_attr
  // row): its aura 75465 (PROC_TRIGGER_SPELL 42 at TARGET_UNIT_CASTER 1, l.3157–3159: no answer, then the target) and Twilight Flames 75466
  // (MOD_DAMAGE_DONE 13 and MOD_HEALING_DONE 135 of +763 at 1: negative only below 0, l.3120–3128): both positive.
  75465, 75466,
  // The spec forms cast back after a charm (specs.ts FORM_RECASTS): every effect at TARGET_UNIT_CASTER, positive.
  24858, 768, 9634, 15473, 71, 2458,
  // Moonkin Aura 24907 (Moonkin Form's trigger, recast with the form in the fight since 17 Dec 2026, stance.ts): two APPLY_AREA_AURA_PARTY 65
  // (MOD_SPELL_CRIT_CHANCE 57, MOD_RATING 189) at TARGET_UNIT_CASTER 1; attributes 0x10; neither aura in the negative switch: positive.
  24907,
  // Anti-Magic Shell 48707 (SCHOOL_ABSORB 69 and 267 at TARGET_UNIT_CASTER 1) and its runic power 49088 (ENERGIZE at 1): positive (25 Dec 2026).
  48707, 49088,
  // Dispersion's mana 60069 (OBS_MOD_POWER 21 of +6 % a second at TARGET_UNIT_CASTER 1; no AURA_IS_DEBUFF, no spell_custom_attr row): positive (25 Dec 2026).
  60069,
  47476, 49039, 48266, 48265, 33891, 24867, 24864, 17099, 17057, 2893, 3137, 48575, 8983, // The Death Knight and druid kits (17 Dec 2026, above).
  47843, 31117, 57946, 31818, // Unstable Affliction and its backlash; Life Tap and its mana gain on self.
  // 18 Dec 2026 (found by the ground-targeting check): Blood Pact 47982, the Imp's APPLY_AREA_AURA_PARTY 65 of MOD_INCREASE_HEALTH_2 230 +1330
  // at TARGET_UNIT_CASTER 1: positive (SI l.3057–3262). Improved Blizzard's Chilled 12484: MOD_DECREASE_SPEED 33 −25 at
  // TARGET_UNIT_TARGET_ENEMY 6 (not at the caster: negative, SI l.3185–3191) and MOD_HEALING_PCT 118 0 at 6 (negative by its target, SI l.3280).
  47982, 12484,
  // 19 Dec 2026: Chilled's other ranks 12485 (−40) and 12486 (−50), as 12484; Initiative's combo point 13977 (ADD_COMBO_POINTS 80 at 6):
  // negative by its target (SI l.3280).
  12485, 12486, 13977,
  70840, // Devious Minds: damage bonus on self (warlock T10 four-piece).
  // The Destruction Warlock (17 Dec 2026; Spell.dbc read that day; spell_custom_attr: Conflagrate's only row, CU_NO_POSITIVE_TAKEN_BONUS
  // 0x200000, db_world 2026_07_25_06.sql l.48, no CU_POSITIVE/NEGATIVE bit). Negative, at TARGET_UNIT_TARGET_ENEMY 6 (a non-positive target,
  // SI l.3248–3249) or TARGET_UNIT_DEST_AREA_ENEMY 16: Conflagrate 17962 (SCHOOL_DAMAGE, PERIODIC_DAMAGE at 6), Chaos Bolt 59172 and the Imp's
  // Firebolt 47964 (SCHOOL_DAMAGE alone, SI l.3091–3105), Shadowburn 47827 (TRIGGER_SPELL, SCHOOL_DAMAGE at 6) and its 29341 (CHANNEL_DEATH_ITEM
  // 86 at 6; Attributes 0x08010000, no AURA_IS_DEBUFF), Shadowfury 47847 (SCHOOL_DAMAGE and MOD_STUN at 16), Aftermath's daze 18118
  // (MOD_DECREASE_SPEED 33 at 6). Positive, all at TARGET_UNIT_CASTER 1 or TARGET_UNIT_MASTER 27: Backdraft 54277 (ADD_PCT_MODIFIER 108 of
  // SPELLMOD_CASTING_TIME 10 and SPELLMOD_GLOBAL_COOLDOWN 21, −30: only SPELLMOD_COST counts, SI l.3210–3236), Backlash 34936 (the same of 10,
  // −100), Pyroclasm 63244 (MOD_DAMAGE_PERCENT_DONE 79, +6: negative below 0 only, l.3121–3128), Empowered Imp 47283 (ADD_FLAT_MODIFIER 107
  // of SPELLMOD_CRITICAL_CHANCE 7, +100, at 27).
  17962, 59172, 47964, 47827, 29341, 47847, 18118, 54277, 34936, 63244, 47283,
  // Fel Synergy's 54181 (HEAL 10 at TARGET_UNIT_PET 5), Soul Leech's 30294 (HEAL at 1) and Improved Soul Leech's mana 54300, 59117 (ENERGIZE_PCT
  // 137 at 1) and 54607, 59118 (the same at 5): HEAL and ENERGIZE_PCT are always positive (SI l.3080–3086); no spell_custom_attr row.
  54181, 30294, 54300, 59117, 54607, 59118,
  // The Shadowfiend (17 Dec 2026, guardians.ts; Spell.dbc read that day, no spell_custom_attr row for any): Shadowfiend 34433 (negative:
  // effect 0 SUMMON at TARGET_DEST_TARGET_ENEMY 53, a non-positive target, SI l.3276–3287; attributes 0x50000, no AURA_IS_DEBUFF);
  // Shadowcrawl 63619, the Shadowfiend's autocast (negative: effect 0 TRIGGER_SPELL at TARGET_UNIT_TARGET_ENEMY 6); its Warp 35779
  // (positive: TELEPORT_UNITS at TARGET_UNIT_CASTER 1 with TargetB TARGET_DEST_TARGET_BACK 65, not in the negative list, as Killing Spree's
  // 57840); Mana Leech's return 34650 (positive: ENERGIZE_PCT is always positive, SI l.3080–3085, though at TARGET_UNIT_TARGET_ANY 25);
  // Glyph of Shadowfiend's mana 58227 (ENERGIZE_PCT at TARGET_UNIT_CASTER 1: positive); Shadowfiend's effect 1 trigger, Pet Aggro Spell
  // 41967 (spell_dbc: no effect at all, so each _IsPositiveEffect falls to _IsPositiveTarget(0, 0): positive).
  34433, 63619, 35779, 34650, 58227, 41967,
  // Force of Nature 33831 (17 Dec 2026, guardians.ts; Spell.dbc read that day, no spell_custom_attr row): negative (effect 1 APPLY_AURA at
  // TARGET_UNIT_DEST_AREA_ENEMY 16, a negative target, SI l.3276–3287; effect 0's SUMMON at TARGET_UNIT_DEST_AREA_ENTRY 8).
  33831,
  // Feral Spirit 51533 and its wolves' autocasts (guardians.ts; Spell.dbc and spell_custom_attr read 17 Dec 2026): 51533 positive (SUMMON at
  // TARGET_DEST_CASTER_FRONT 47 with TargetB TARGET_UNIT_CASTER 1, no AURA_IS_DEBUFF, no row); Bash 58861 negative (MOD_STUN at
  // TARGET_UNIT_TARGET_ENEMY 6); Spirit Wolf Leap 58867 negative (its row 12288: SPELL_ATTR0_CU_NEGATIVE_EFF0 | _EFF1, SpellInfo.h l.189–190,
  // read by IsPositiveEffect SI l.1288–1297; its THREAT at TARGET_UNIT_TARGET_ANY 25 and JUMP_DEST at 65/86 are no enemy targets).
  51533, 58861, 58867,
  // Spirit Hunt's heal 58879 (HEAL at TARGET_UNIT_TARGET_ANY 25: always positive, SI l.3080–3086; no spell_custom_attr row).
  58879,
  // Mirror Image 55342 and its images (mirrorImage.ts; Spell.dbc after SpellInfoCorrections and spell_custom_attr read 17 Dec 2026): 55342
  // positive (MOD_TOTAL_THREAT, TRIGGER_SPELL and PERIODIC_DUMMY at TARGET_UNIT_CASTER 1: MOD_TOTAL_THREAT is none of the sign-dependent aura
  // types, SI l.3120–3128); 58832 and the summons 58831, 58833, 58834 positive (at 1 and TARGET_DEST_CASTER 18; their rows 64 are
  // SPELL_ATTR0_CU_DONT_BREAK_STEALTH only); Initialize Images 58836 positive (TARGET_UNIT_SRC_AREA_ENTRY 7 is no negative target, SI
  // l.3274–3295); the images' Frostbolt 59638 and Fire Blast 59637 negative (at TARGET_UNIT_TARGET_ENEMY 6).
  55342, 58832, 58831, 58833, 58834, 58836, 59638, 59637,
  // The glyphed Water Elemental's Waterbolt 72898 (Spell.dbc read 17 Dec 2026, no spell_custom_attr row): negative (SCHOOL_DAMAGE at
  // TARGET_UNIT_TARGET_ENEMY 6, as the images' Frostbolt).
  72898,
  // The Mage T10 4P bonus 70748's Quad Core 70747 (Spell.dbc read 17 Dec 2026, no spell_custom_attr row), reached once the kit holds Mirror
  // Image (its spell_proc row: SpellFamilyMask1 0x200000, the cast phase): positive (MOD_DAMAGE_PERCENT_DONE 18 at TARGET_UNIT_CASTER 1, SI
  // l.3120–3128: negative only below 0).
  70747,
  59164, 48210, // Haunt at the enemy and its return heal.
  47855, // Drain Soul's channel on the enemy.
  47422, // Everlasting Affliction refreshes the caster's own Corruption on the enemy.
  17941, 63106, 63321, // Shadow Trance, Siphon Life's heal, and the Life Tap glyph buff (self).
  47893, // Fel Armor, all three effects on self.
  48477, // Rebirth: RESURRECT_NEW, no harmful effect, no implicit target, no trigger: positive (SI l.3244–3262).
  47878, 47884, // Create Healthstone (SCRIPT_EFFECT) and Create Soulstone (CREATE_ITEM) at the caster: no harmful effect, positive.
  47875, 47883, // The Fel Healthstone's heal on self; the Demonic Soulstone's DUMMY aura and SCRIPT_EFFECT at a raid member.
  48018, 48020, 62388, // Demonic Circle: the summon's PERIODIC_DUMMY on self and its object at the caster (18); the teleport's snare immunity on
  // self; the cast permission's DUMMY on self. No harmful effect: positive.
  // The Elemental Shaman: Lightning Bolt, Chain Lightning, Flame Shock (damage and its DoT), Lava Burst, Earth Shock (MOD_MELEE_HASTE and damage),
  // Frost Shock (snare and damage), Wind Shear (interrupt and threat), Purge (a dispel at the enemy 6), Lightning Shield's damage 49279 and
  // Lightning Overload's copies 45284 and 45297, on Rising Gods 49240 and 49269: all at enemies, harmful.
  49238, 49271, 49233, 60043, 49231, 49236, 57994, 8012, 49279, 45284, 45297, 49240, 49269,
  // Elemental Mastery and its haste 64701, Water Shield and its mana 57961, Lightning Shield, Lava Flows' haste ranks: on self (1), positive.
  16166, 64701, 57960, 57961, 49281, 64694, 65263, 65264,
  // Clearcasting 16246 (Elemental Focus): a cost mod of −40 (SPELLMOD_COST with a negative amount is positive, SI l.3214–3215) and
  // MOD_DAMAGE_PERCENT_DONE on self: positive.
  16246,
  // The Shaman T10 Elemental relic's 71199 (Furious, MOD_RATING on self): positive.
  71199,
  // The Restoration Shaman (11 Dec 2026), each read in Spell.dbc: Riptide 61301 (HEAL and PERIODIC_HEAL at 21), Chain Heal 55459 (HEAL at 45),
  // Healing Wave 49273 and Lesser Healing Wave 49276 (HEAL at 21), Earth Shield 49284 (DUMMY and MOD_MECHANIC_DURATION_MOD at 21) and its
  // heal 379 (at 1), Nature's Swiftness 16188 (ADD_PCT_MODIFIER at 1), Tidal Force 55198 and 55166 (DUMMY, MOD_SPELL_CRIT_CHANCE at 1),
  // Cleanse Spirit 51886 (DISPEL at 21), Ancestral Fortitude 16237 (MOD_DAMAGE_PERCENT_TAKEN below 0 at 21), Ancestral Awakening's search
  // 52759 (DUMMY at 56) and heal 52752 (at 21), Tidal Waves 53390 (spell mods at 1), the T10 4P's HoT 70809 (PERIODIC_HEAL at 21), the T10
  // 2P's Rapid Currents 70806 (MOD_MELEE_HASTE at 1), Spiritual Trance 67388 (a trinket's MOD_DAMAGE_DONE and MOD_HEALING_DONE at 1): positive.
  67388, 70806, 70809, 53390, 52752, 52759, 16237, 51886, 55166, 55198, 16188, 379, 49284, 49276, 49273, 55459, 61301,
  // The warriors (11 Dec 2026), by _IsPositiveEffect's targets (SI l.3274–3295: only the enemy targets 6, 2, 15, 16, 24, 54, 104, 28, 53 are
  // negative): harmful at the enemy 6 or the caster's area 22/15 or the cone 104: Bloodthirst 23881, Whirlwind 1680 and its off hand 44949,
  // Slam 47475/50783, Heroic Strike 47450, Cleave 47520, Execute 47471/20647, Deep Wounds 12868/12721, Sunder Armor 7386/58567, Pummel 6552,
  // Shield Slam 47488, Revenge 57823, Devastate 47498, Thunder Clap 47502, Shockwave 46968, Concussion Blow 12809, Taunt 355, Demoralizing
  // Shout 47437, Shield Bash 72, Dazed 29703, Damage Shield's 59653. Helpful on the caster 1 or the raid 56 (Battle Shout 47436, Spell
  // Reflection 23920 and the rest): Bloodthirst's heal 23885/23880, Bloodrage 2687/29131, Berserker Rage 18499/23690, Recklessness 1719, Death
  // Wish 12292, Heroic Fury 60970, Berserk 59620, Flurry 12970, Unbridled Wrath 12964, Slam! 46916, Glyph of Heroic Strike 58362, Blood
  // Drinker 70855, the T10 2P/4P 70849, 71072, 52437 and 71069, Shield Block 2565, Shield Wall 871, Last Stand 12975/12976, Shield
  // Specialization 23602, Enrage 57516, Sword and Board 50227, Glyph of Blocking 58374, the T10 Protection 4P's Stoicism 70845. No
  // spell_custom_attr row for any (checked 11 Dec 2026).
  // The Combat Rogue (11 Dec 2026), each read in Spell.dbc: harmful at the enemy 6: Sinister Strike 48638 (weapon damage and the combo
  // point), Eviscerate 48668, Rupture 48672, Expose Armor 8647, Kidney Shot 8643 (their combo-point clear DUMMY on self 1 is not
  // harmful), Kick 1766, Blade Flurry's copy 22482, Blade Twisting's daze 51585, Feint 48659 (its negative threat at 6), the combo points
  // of Ruthlessness 14157 and the T10 4P's Mayhem 70802 (ADD_COMBO_POINTS at 6: SI l.3274–3295 negative by the target). Helpful on self
  // 1: Slice and Dice 6774 (and spell_custom_attr 0x06000000, CU_POSITIVE_EFF0|EFF1), Adrenaline Rush 13750, Blade Flurry 13877,
  // Evasion 26669, Cloak of Shadows 31224 and its immunity 35729, Sprint 11305, Combat Potency's energy 35548, Prey on the Weak 58670.
  // No other spell_custom_attr row (checked 11 Dec 2026).
  58670, 70802, 35548, 51585, 14157, 8643, 11305, 35729, 31224, 26669, 48659, 22482, 13877, 13750, 1766, 8647, 48672, 6774, 48668, 48638,
  // The shaman's totems (17 Dec 2026, src/engine/totems.ts), each read in Spell.dbc: the summons (SUMMON 28 at the caster's corners 41–44,
  // not negative targets, SI l.3274–3295) 58643, 58753, 8512, 3738, 58656, 58774, 57722, 58704, 58734, 16190, 58757; the totems' area
  // auras at 1 (APPLY_AREA_AURA_RAID 65) 8515, 2895, 57663, 58646, 58655, 58754, 58777; their periodic triggers on themselves 16191,
  // 58736, 58765 (PERIODIC_TRIGGER_SPELL: the triggered 39610 and 58761 are DUMMY at the caster's party area 20, positive; Magma's 58735
  // targets the enemy area 22/15, a negative target, so it does not count, SI l.3141–3157); Mana Tide's 39610 and 39609 (ENERGIZE at
  // 21), Healing Stream's 58761 and 52042 (HEAL at 21), Totem of Wrath's glyph share 63283 (MOD_DAMAGE_DONE at 1, above 0), Fire Nova
  // 61657 (DUMMY at 1): positive. Harmful: Totem of Wrath's 30708 (APPLY_AREA_AURA_ENEMY: never positive, SI l.3088–3089; and its
  // spell_custom_attr 4096, SPELL_ATTR0_CU_NEGATIVE_EFF0), Searing Totem's 58702 (at the enemy 6), Fire Nova's 61654 and Magma's 58735
  // (SCHOOL_DAMAGE alone).
  58643, 58753, 8512, 3738, 58656, 58774, 57722, 58704, 58734, 16190, 58757, 8515, 2895, 57663, 58646, 58655, 58754, 58777, 16191, 58736,
  58765, 39610, 39609, 58761, 52042, 63283, 61657, 30708, 58702, 61654, 58735,
  // Tremor Totem (24 Dec 2026): the summon 8143, its periodic trigger 8145 on itself, and the pulse 8146 (DISPEL_MECHANIC at the raid's allies): positive.
  8143, 8145, 8146,
  // The Retribution and Holy Paladins (11 Dec 2026), by _IsPositiveEffect's targets (SI l.3274–3295). Harmful: Crusader Strike 35395,
  // Divine Storm 53385 (its weapon damage at the caster's area 22/15), Righteous Vengeance's DoT 61840, Holy Shock 48825 and its damage
  // 48823, the Tiny Abomination's Manifest Anger 71433 and the Anger Capacitor's 18350. Helpful on the caster 1, a friend 21, the raid 56/57
  // or an ally area 63: Divine Storm's heal 54171/54172, Avenging Wrath 31884 and Sanctified Wrath 57318, Divine Shield 642, Flash of Light
  // 48785 and Sheath of Light's HoT 54203, Judgements of the Wise 31930 and Replenishment 57669, The Art of War 59578, Vengeance 20053, the
  // motes 71432, 70769 (the Libram's Divine Storm reset), 71187 (the Ret T10 2P); Holy Light 48782, Holy Shock's heal
  // 48821, Beacon of Light 53563 and Light's Beacon 53651, the beacon's copies 53652/53653/53654, Divine Favor 20216, Divine Illumination
  // 31842, Seal of Wisdom 20166 and its mana 20168, Cleanse 4987, Hand of Sacrifice 6940, Hand of Freedom 1044, Illumination 20272,
  // Improved Lay on Hands' armour 20236, Light's Grace 31834, Judgements of the Pure 54153, Infusion of Light 54149 and its Flash of Light
  // HoT 66922, the Glyph of Holy Light's area heal 54968, Holiness 70757 (the T10 Holy 4P), Soul Preserver's Healing Trance 60512–60515.
  // No spell_custom_attr row for any (checked 11 Dec 2026).
  20168, 60515, 60514, 60513, 60512, 70757, 54968, 66922, 54149, 54153, 31834, 20236, 20272, 1044, 6940, 4987, 20166, 31842, 20216, 53654,
  53653, 53652, 53651, 53563, 48821, 48823, 48825, 48782, 71187, 71433, 71432, 18350, 70769, 61840, 54203, 57669, 31930, 59578, 20053, 48785,
  642, 57318, 31884, 54172, 54171, 53385, 35395,
  // The Shadow Priest's (the manual starter, 11 Dec 2026; tests/training-shadow-priest.test.ts): at the enemy Vampiric Touch 48160 and its
  // backfire 64085, Devouring Plague 48300 and Improved Devouring Plague's 63675, Mind Flay 48156 and its 58381, Mind Sear 53023 and its 53022,
  // Pain and Suffering 47948, Misery 33196–33198; at the priest Vampiric Embrace 15286 and its heal 15290 (the party too), Dispersion 47585,
  // Fade 586, Spirit Tap 15271, Improved Spirit Tap 59000, Shadowy Insight 61792, Improved Devouring Plague's heal 75999. Their spell_custom_attr
  // rows (read 11 Dec 2026): Dispersion's CU_POSITIVE_EFF0 and _EFF2 and Mind Flay 58381's CU_NEGATIVE_EFF0 give the answers above; 63675's
  // CU_NO_POSITIVE_TAKEN_BONUS is damage.ts damageTaken's.
  75999, 63675, 58381, 61792, 47948, 33198, 33197, 33196, 59000, 15271, 586, 47585, 15290, 15286, 53022, 53023, 48156, 48300, 64085, 48160,
  // The Balance Druid's (manual starter, 11 Dec 2026; probed and checked by hand): Starfire 48465, Insect Swarm 48468, Starfall 53201 and its
  // dummy 53198, star 53195 and splash 53190, the Eclipses 48517 and 48518, the Glyph of Starfire's 54846, Moonkin Form's 53506, Languish
  // 71023 (T10 4P), Vicious 71177 (the premade's relic), Omen of Doom 70721 (T10 2P). No spell_custom_attr row for any (read 11 Dec 2026).
  70721, 71177, 71023, 53506, 54846, 48518, 48517, 53190, 53195, 53198, 53201, 48468, 48465,
  // The Enhancement Shaman's (manual starter, 11 Dec 2026; probed and checked by hand): Stormstrike 17364 and its strikes 32175, 32176, Lava Lash
  // 60103, Shamanistic Rage 30823 and its energize 30824, Windfury Attack 25504 and 33750, Flametongue
  // Attack 10444, Maelstrom Weapon 53817 and Maelstrom Power 70831 (T10 4P), Elemental Rage 70829 (T10 2P), Improved Stormstrike 63375, Flurry
  // 16280, Elemental Devastation 29178. No spell_custom_attr row for any (read 11 Dec 2026).
  10444, 33750, 25504, 70829, 70831, 53817, 63375, 16280, 29178, 30824, 30823, 60103, 32176, 32175, 17364,
  // The Feral Druid's (cat form, manual starter, 11 Dec 2026; probed and checked by hand): Mangle (Cat) 48566 (its MOD_MECHANIC_DAMAGE_TAKEN_PERCENT
  // on the target), Shred 48572, Rake 48574, Rip 49800, Ferocious Bite 48577, Savage Roar 52610 and its buff 62071, Tiger's Fury 50213 and King
  // of the Jungle's energize 51178, Berserk 50334, Faerie Fire (Feral) 16857, Swipe (Cat) 62078, Claw 48570, Maim 49802, Primal Fury 16953,
  // Improved Leader of the Pack's heal 34299 and mana 68285, the Agile proc 71175. spell_custom_attr: Shred's REQ_CASTER_BEHIND_TARGET only
  // (castable.ts), no positivity row (read 11 Dec 2026).
  71175, 68285, 34299, 16953, 49802, 48570, 62078, 16857, 50334, 51178, 50213, 62071, 52610, 48577, 49800, 48574, 48572, 48566,
  // The Feral Druid as a bear (manual starter, 11 Dec 2026; probed and checked by hand): Mangle (Bear) 48564, Lacerate 48568, Maul 48480,
  // Swipe (Bear) 48562, Demoralizing Roar 48560, Growl 6795, Challenging Roar 5209, Enrage 5229 and its 51185 and 70725, Frenzied
  // Regeneration 22842 and its heal 22845, Survival Instincts 61336 and its health 50322, the procs Lightning Speed 28093, Natural Reaction
  // 59072, Infected Wounds 58181, Primal Fury 16959, Savage Defense 62600 and its absorb 62606. spell_custom_attr: no row (read 11 Dec 2026).
  // Faerie Fire (Feral)'s damage 60089 (THREAT 63 and SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6; no spell_custom_attr row, read 20 Dec 2026): negative.
  // Ebon Plague 51735, Crypt Fever 50510 and their linked 65142 (the Unholy Death Knight, 20 Dec 2026): auras at TARGET_UNIT_TARGET_ENEMY 6;
  // no spell_custom_attr row (read 20 Dec 2026): negative.
  51735, 50510, 65142,
  // Mind Trauma 48301 (the Shadow Priest's Mind Blast, 20 Dec 2026): MOD_HEALING_PCT −20 at 6: negative.
  48301, 60089, 16959, 58181, 59072, 28093, 50322, 61336, 22845, 22842, 70725, 51185, 5229, 5209, 6795, 48560, 48562, 48480, 48568, 48564, 62606, 62600,
  70845, 58374, 59653, 50227, 57516, 23602, 23920, 29703, 72, 47437, 12976, 12975, 871, 355, 2565, 12809, 46968, 47502, 47498, 57823, 47488,
  52437, 71069, 71072, 70849, 12964, 58567, 7386, 70855, 23880, 58362, 46916, 12970, 23690, 12721, 12868, 59620, 60970, 29131, 2687, 6552,
  47436, 12292, 1719, 18499, 20647, 47471, 47520, 47450, 50783, 47475, 44949, 1680, 23885, 23881,
  // The warriors' and paladins' full kits (17 Dec 2026), by _IsPositiveEffect (SI l.3057–3262) and _IsPositiveTarget (SI l.3274–3295), each
  // read in Spell.dbc. Harmful at the enemy 6, or the caster's area 22/15: Shattering Throw 64382 (SCHOOL_DAMAGE, MOD_RESISTANCE_PCT),
  // Intercept 20252 (CHARGE, TRIGGER_SPELL) and its stun 20253 (MOD_STUN, SCHOOL_DAMAGE), Charge 11578 (its DUMMY on self 1 is not harmful)
  // and its stun 7922, Challenging Shout 1161 (MOD_TAUNT at 22/15), Mocking Blow 694, Retaliation's strike 20240. Helpful at the caster 1,
  // the raid 56 or a raid member 57: Commanding Shout 47440 (MOD_INCREASE_HEALTH_2), Enraged Regeneration 55694 (OBS_MOD_HEALTH and a
  // MECHANIC_IMMUNITY of MECHANIC_ENRAGED 31, none of l.3193–3203's non-positive immunities), Battle Stance 2457 (MOD_SHAPESHIFT,
  // MOD_ARMOR_PENETRATION_PCT), Retaliation 20230 (DUMMY), Charge's rage 34846 (ENERGIZE at 1), Vigilance 50720 (PROC_TRIGGER_SPELL, l.3160–3162 break) and its 50725 (SCRIPT_EFFECT), 59665 (REDIRECT_THREAT),
  // 68066 (MOD_DAMAGE_PERCENT_TAKEN −3); the seals Seal of Justice 20164, Seal of Light 20165, Seal of Righteousness 21084, Seal of Command
  // 20375 (PROC_TRIGGER_SPELL, DUMMY, ADD_PCT_MODIFIER at 1); Hand of Salvation 1038 (PERIODIC_TRIGGER_SPELL_WITH_VALUE, whose 53055 at 1 is
  // not harmful, l.3141–3157; MOD_DAMAGE_PERCENT_TAKEN 0, l.3131–3133 negative only above 0) and its 53055 (MODIFY_THREAT_PERCENT at 22/16,
  // no enemy target). The seals' procs: Seal of Justice's stun 20170 (MOD_STUN at 6) harmful, Seal of Light's heal 20167 (at 1) helpful;
  // Seal of Righteousness's damage 25742 and its Judgement of Righteousness 20187 (SCHOOL_DAMAGE at 6) harmful.
  // No spell_custom_attr row for any.
  64382, 20252, 20253, 11578, 7922, 1161, 694, 20240, 47440, 55694, 2457, 20230, 34846, 50720, 50725, 59665, 68066, 20164,
  20165, 21084, 20375, 1038, 53055, 20170, 20167, 25742, 20187,
  // The Arms Warrior (17 Dec 2026), each read in Spell.dbc; no spell_custom_attr row for any (checked 17 Dec 2026). Harmful at the enemy 6:
  // Rend 47465 (PERIODIC_DAMAGE), Overpower 7384 (WEAPON_PERCENT_DAMAGE, DUMMY), Mortal Strike 47486 (MOD_HEALING_PCT −50, weapon damage),
  // Sweeping Strikes' hits 12723 (SCHOOL_DAMAGE) and 26654 (weapon damage); Bladestorm's Whirlwind 50622 (weapon damage at the caster's area
  // 22/15). Unrelenting Assault's 64849 and 64850 at the caster 1 but SPELL_ATTR0_AURA_IS_DEBUFF (SI l.3059–3061): harmful. Helpful at the
  // caster 1: Bladestorm 46924 (its PERIODIC_TRIGGER_SPELL of 50622, whose effects at a positive target, 50622's TRIGGER_SPELL at 22/0, are
  // positive when deep, SI l.3141–3157 and l.3262; MECHANIC_IMMUNITY_MASK, ALLOW_ONLY_ABILITY), Sweeping Strikes 12328 (DUMMY), Taste for
  // Blood 60503 (ABILITY_IGNORE_AURASTATE).
  // Trauma's debuff 46857 (MOD_MECHANIC_DAMAGE_TAKEN_PERCENT +30 at the enemy 6): harmful. Juggernaut's 65156 (ADD_FLAT_MODIFIER at 1) and
  // Wrecking Crew's Enrage 57522 (MOD_DAMAGE_PERCENT_DONE +10 at 1): helpful.
  47465, 7384, 47486, 12723, 26654, 50622, 64849, 64850, 46924, 12328, 60503, 46857, 65156, 57522,
  // No Teleport 65219, the charges' ExcludeTargetAuraSpell (preCastSpell asks it): no effect, so every _IsPositiveEffect(i) of an empty
  // effect is positive (target 0/0, l.3262) and the spell positive: no precast aura.
  65219,
  34084, // Advantage, the marker of the hunter's 34082 (spell_dbc: one DUMMY aura at the caster 1): positive (19 Dec 2026).
  71166, // The paladin's T10 Holy 2P buff (MOD_HEALING_DONE_PERCENT +35 at the caster 1): positive (19 Dec 2026).
  // Shattering Throw's linked 64380 (SCRIPT_EFFECT at the enemy 6): harmful.
  64380,
  54053, 19647, 24259, 54425, // The Felhunter's Shadow Bite (SCHOOL_DAMAGE at the enemy 6), Spell Lock (INTERRUPT_CAST and its trigger at 6) and its
  // silence 24259 (at 6): harmful. Improved Felhunter's ENERGIZE_PCT on itself (1): positive.
  47836, 47834, 37826, // Seed, its damage to enemies at the destination, and the holder's visual.
  47865, 11719, 50511, 47891, 29858, 32835, // Three curses, Shadow Ward and Soulshatter.
  32391, 64371, // Shadow Embrace's debuff at the enemy (6); Eradication's haste on the caster (1).
  49921, 49909, 55078, 55095, 58578, 55262, 49924, 45470, 49941, 65658, 49938, 52212,
  1715, // Hamstring (SCHOOL_DAMAGE and MOD_DECREASE_SPEED at the enemy 6): harmful (25 Dec 2026).
  45524, // Chains of Ice (MOD_DECREASE_SPEED and PERIODIC_DUMMY at the enemy 6): harmful (25 Dec 2026).
  56815, 56222, 56817, 71229, 55233, 48792, 48263, 61261, 64859, 47528, 45529, 47804, 70654, 47568, 50842, 43044, 71575, 49895, 47632,
  48378, 48441, 48443, 48451, 33778, 64372, 18562, 29166, 50464, 53251, 48447, 48445, 17116, 22812, 50411, 2782, 16870, 16886, 48504, 48503, 48542, 48541, 48540, 48543, 70691, 71184, 71610, 67696, 55382,
  20268, 20267, 57319, 54648,
  53408, 20271, 53407, 20184, 20185, 20186, 31804, 54158, 68055, 21183, 54498, 54499, 42463, 31803, 26017, 48952, 20132, 61411, 53595, 48819, 48827, 48801, 48817, 48806, 63529, 62124, 67485, 31790, 31789, 31980, 54428, 31786, 63521,
  // Seal of Command's judgement (18 Dec 2026; Durgur holds the seal, so his judgement casts it once exported): 20425 (DUMMY 3 alone at
  // TARGET_UNIT_TARGET_ENEMY 6, SI l.3274–3291) and its 20467 (WEAPON_DAMAGE 58, WEAPON_PERCENT_DAMAGE 31 at 6): negative; no spell_custom_attr row.
  // The seal's cleave 20424 (WEAPON_PERCENT_DAMAGE 31 at 6, chain 3): negative.
  20425, 20467, 20424,
  53601, 58597, 64205, 48788, 498, 66235, 66233, 25771, 61987, 61988, 70940, 70760, 67371, 64568, 64569,
  48066, 6788, 48071, 48063, 59891, 56160, 47755, 63654, 63653, 63655, 63652, 48120, 48173, 48068, 48072, 47930, 70772, 47753,
  53007, 52988, 52985, 53003, 53000, 48113, 48111, 33110, 41637, 33206, 10060, 14751, 64843, 64844, 64901, 64904, 988, 552, 10872, 48168, 45242, 71584,
  // The Frost DK (S12a1), each checked against its effects' targets: Obliterate 51425 (e0–e2 at TARGET_UNIT_TARGET_ENEMY 6: negative),
  // Frost Strike 55268 (e0, e1 at 6: negative); Threat of Thassarian's off-hand strikes (spell_dk_threat_of_thassarian, every effect at 6:
  // negative): Obliterate 66974 (e0–e2), Frost Strike 66962 (e0, e1), Blood Strike 66979 (e0, e1), Death Strike 66953 (e0–e2), Rune Strike
  // 66217 (e0 WEAPON_PERCENT_DAMAGE, e1), Plague Strike 66216 (e0, e1); Howling Blast 51411 (e0 DUMMY at 6, e1 SCHOOL_DAMAGE at
  // TARGET_DEST_TARGET_ENEMY 53 / TARGET_UNIT_DEST_AREA_ENEMY 16: negative); Killing Machine's buff 51124 (e0 ADD_FLAT_MODIFIER at the
  // caster 1: positive), Chill of the Grave's 50480 (e0 ENERGIZE at the caster 1: positive), Freezing Fog 59052 (e0 ADD_PCT_MODIFIER at the
  // caster 1: positive).
  51425, 55268, 66974, 66962, 66979, 66953, 66217, 66216, 51411, 51124, 50480, 59052,
  // S12a2 Task 1: Unbreakable Armor 51271 (e0 MOD_RESISTANCE_PCT 101 +25 and e1 MOD_TOTAL_STAT_PERCENTAGE 137 +20, both at TARGET_UNIT_CASTER 1,
  // read from the export; neither aura is in the switch, SI l.3113–3260): positive. Attributes 0x40010 (no AURA_IS_DEBUFF), no Mechanic; no
  // spell_custom_attr row (checked 6 Dec 2026).
  51271,
  // S12a2 Task 2: Blood Presence's heal 50475 (e0 HEAL at TARGET_UNIT_CASTER 1, read from the export; HEAL is always positive, SI l.3081):
  // positive. Attributes 0x40010 (no AURA_IS_DEBUFF), no Mechanic; no spell_custom_attr row (checked 6 Dec 2026).
  50475,
  // S12a2 Task 3: Necrosis 51460 (e0 SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6, read from the export): negative.
  51460,
  // S12a2 Task 4: Blood-Caked Strike 50463 (e0 WEAPON_PERCENT_DAMAGE 31, e1 WEAPON_DAMAGE 58 at TARGET_UNIT_TARGET_ENEMY 6, read from the
  // export): negative.
  50463,
  // S12a2 Task 5, the weapon enchants' spells, read from the export: Razor Frost 50401 (e0 WEAPON_PERCENT_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6:
  // negative), Frost Vulnerability 51714 (e0 MOD_DAMAGE_FROM_CASTER 271 at 6: negative), Unholy Strength 53365 (e0 MOD_TOTAL_STAT_PERCENTAGE
  // 137 +15 and e1 HEAL_PCT 136 at TARGET_UNIT_CASTER 1: positive; 137 is not in the aura switch, SI l.3113–3260; Attributes 0, no Mechanic).
  // No spell_custom_attr row for any (checked 6 Dec 2026).
  50401, 51714, 53365,
  // S12a2 Task 7: Advantage 70657 (e0 MOD_DAMAGE_PERCENT_DONE 79 +3 of misc 127 and e1 DUMMY at TARGET_UNIT_CASTER 1 [I: as read]: positive).
  70657,
  // Charmed runners Task 4: Tree of Life 33891 cast back after a charm (e0 MOD_SHAPESHIFT 36 of form 2, e1 MECHANIC_IMMUNITY 77 of
  // MECHANIC_POLYMORPH 17 (not among SI l.3195–3204's non-positive immunities), both at TARGET_UNIT_CASTER 1; attributes 0x50010, no
  // AURA_IS_DEBUFF, read from the export): positive.
  33891,
  // S12a2 Task 8: Indomitable 71227 (e0 MOD_STAT 29 of strength +73 at TARGET_UNIT_CASTER 1, Attributes 0, no Mechanic [I: as read]: positive).
  71227,
  // S12a2 Task 9: Paragon 67708 and 67703 (e0 MOD_STAT 29 of strength or agility +450 at TARGET_UNIT_CASTER 1, Attributes 0x50000, no
  // Mechanic [I: as read]: positive).
  67708, 67703,
  // S12a2 Task 10: Deathbringer's Will's buffs 71484, 71491, 71492 (e0 TRANSFORM 56 and e1 MOD_STAT or MOD_RATING at TARGET_UNIT_CASTER 1
  // [I: as read]: positive).
  71484, 71491, 71492,
  // S8a1 Task 3: Aimed Shot 49050 (e0 NORMALIZED_WEAPON_DMG and e1 APPLY_AURA MOD_HEALING_PCT −50, both at TARGET_UNIT_TARGET_ENEMY 6, read from
  // the export): negative. Attributes 0x10012 (no AURA_IS_DEBUFF), no Mechanic.
  // S8a1 Task 4: Auto Shot 75 (e0 WEAPON_DAMAGE at 6: negative; attributes 0x50012), Steady Shot 49052 (e0 SCHOOL_DAMAGE at 6, e1 DUMMY of
  // no target: negative; attributes 0x410012), read from the export; neither has AURA_IS_DEBUFF or a Mechanic.
  // S8a1 Task 6: Arcane Shot 49045 (e0 SCHOOL_DAMAGE at 6), Multi-Shot 49048 (e0 NORMALIZED_WEAPON_DMG at 6, chain 3), Kill Shot 61006 (e0
  // WEAPON_DAMAGE_NOSCHOOL, e1 WEAPON_PERCENT_DAMAGE, both at 6): negative; attributes 0x10002, 0x10002, 0x410012, read from the export; no
  // AURA_IS_DEBUFF, no Mechanic.
  // S8a1 Task 8: Serpent Sting 49001 (e0 PERIODIC_DAMAGE and e1 MOD_DAMAGE_FROM_CASTER 271, both at 6): negative; attributes 0x10002, read
  // from the export; no AURA_IS_DEBUFF, no Mechanic.
  // S8a1 Task 9: Hunter's Mark 53338 (e0 MOD_STALKED 68 and e1 RANGED_ATTACK_POWER_ATTACKER_BONUS 127, both at 6): negative, SPELL_ATTR0_AURA_IS_DEBUFF
  // (attributes 0x4010000, SI l.3059–3061), read from the export.
  // S8a1 Task 10: Aspect of the Dragonhawk 61847 (e0 MOD_RANGED_ATTACK_POWER +300, e1 PROC_TRIGGER_SPELL, both at TARGET_UNIT_CASTER 1;
  // attributes 0x50000): positive. Aspect of the Viper 34074 (e0 OBS_MOD_POWER, e1 MOD_DAMAGE_PERCENT_DONE −50, e2 DUMMY by SIC l.1338–1343,
  // all at 1): effect 1 alone would be negative (SI l.3119–3128), but spell_custom_attr's row (34074, 0x0E000000: SPELL_ATTR0_CU_POSITIVE_EFF0–2,
  // db_world base spell_custom_attr.sql l.193; no update names it, read 6 Dec 2026) makes every effect positive (SI l.1282–1285): positive.
  // Its mana 34075 (e0 ENERGIZE at 1; attributes 0x28040000, no AURA_IS_DEBUFF; no spell_custom_attr row): positive.
  // Dragonhawk's Quick Shots 6150 (e0 MOD_RANGED_HASTE at 1; attributes 0x40010, no AURA_IS_DEBUFF; no spell_custom_attr row): positive.
  // S8a1 Task 11: Rapid Fire 3045 (e0 MOD_RANGED_HASTE +40 at 1; attributes 0x40010), Readiness 23989 (e0 DUMMY at 1; attributes 0x40010),
  // Rapid Killing's buff 35099 (e0 ADD_PCT_MODIFIER +20 at 1; attributes 0x8000000): no AURA_IS_DEBUFF, no Mechanic, no spell_custom_attr
  // row (read 6 Dec 2026): positive.
  // S8a1 Task 12: Piercing Shots' bleed 63468 (e0 PERIODIC_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6, Mechanic 15 bleed; attributes 0; no
  // spell_custom_attr row): negative.
  // S8a1 Task 13: Wild Quiver Auto Shot 53254 (e0 WEAPON_PERCENT_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6; attributes 0x50012): negative.
  // Improved Steady Shot's buff 53220 (e0 ADD_PCT_MODIFIER DAMAGE +15, e1 ADD_PCT_MODIFIER COST −20, both at 1; attributes 0x40010): a
  // COST mod below 0 is positive (SI l.3208–3214), DAMAGE +15 too: positive. Neither has a spell_custom_attr row (read 6 Dec 2026).
  // S8a1 Task 14: Chimera Shot 53209 (e0 SCRIPT_EFFECT, e1 NORMALIZED_WEAPON_DMG, e2 WEAPON_PERCENT_DAMAGE, all at TARGET_UNIT_TARGET_ENEMY 6;
  // attributes 0x10002) and Chimera Shot - Serpent 53353 (e0 SCHOOL_DAMAGE at 6; attributes 0x10000): no AURA_IS_DEBUFF, no Mechanic, no
  // spell_custom_attr row (read 6 Dec 2026): negative.
  // S8a1 Task 15: Track Undead 19884 (e0 TRACK_CREATURES 44 misc 6, e1 MOD_DAMAGE_DONE_VERSUS 168 at 0, both at TARGET_UNIT_CASTER 1;
  // attributes 0x9040010, no AURA_IS_DEBUFF, no Mechanic; no spell_custom_attr row, read 7 Dec 2026): positive.
  // S8a2 Task 7, the wolf's autocast spells and their auras, read from the export (no AURA_IS_DEBUFF, no Mechanic; no spell_custom_attr row,
  // read 7 Dec 2026): Bite 52474 (e0 SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY 6): negative. Dash 61684 (e0 MOD_INCREASE_SPEED 31 +80 at
  // TARGET_UNIT_CASTER 1), Rabid 53401 (e0 PROC_TRIGGER_SPELL 42 at 1: "many positive auras have negative triggered spells", SI l.3160–3162),
  // Rabid Power 53403 (e0 MOD_ATTACK_POWER_PCT 166 +5 at 1), Call of the Wild 53434 and Furious Howl 64495 (MOD_ATTACK_POWER_PCT 166 /
  // MOD_RANGED_ATTACK_POWER_PCT 167, MOD_ATTACK_POWER 99 / MOD_RANGED_ATTACK_POWER 124, at TARGET_UNIT_CASTER_AREA_PARTY 20), Culling the Herd's
  // 70893 (e0 MOD_DAMAGE_PERCENT_DONE +3 at 1 and TARGET_UNIT_MASTER 27): none of these auras is in the switch with its sign (SI l.3113–3262):
  // positive. Invigoration's 53412 (e0 SCRIPT_EFFECT at TARGET_UNIT_MASTER 27; attributes 0): positive.
  // S8a2 Task 9: Kill Command 34026 (e0 DUMMY at 1; attributes 0x50000), its buff 34027 (e0 and e1 ADD_PCT_MODIFIER DAMAGE and DOT +20, e2
  // TRIGGER_SPELL, all at 1; attributes 0x50110) and the pet's 58914 (e0 DUMMY at TARGET_UNIT_PET 5; attributes 0x100): no AURA_IS_DEBUFF, no
  // Mechanic, no spell_custom_attr row (read 7 Dec 2026); DUMMY, TRIGGER_SPELL and a DAMAGE or DOT mod are not in the switch with a sign
  // (SI l.3113–3262): positive.
  // S8a2 Task 10: Go for the Throat's 34952 (e0 ENERGIZE focus 25 at TARGET_UNIT_PET 5; attributes 0) and Focused Fire's 35061 (e0
  // APPLY_AREA_AURA_PET 119 and e1 APPLY_AURA MOD_DAMAGE_PERCENT_DONE, both at 1; attributes 0x50180): no AURA_IS_DEBUFF, no Mechanic, no
  // spell_custom_attr row (read 7 Dec 2026); neither ENERGIZE nor the area effect 119 is in the switch (SI l.3080–3113): positive.
  // S8a2 Task 11: Misdirection 34477 (e0 REDIRECT_THREAT 130 at TARGET_UNIT_TARGET_RAID 57, e1 DUMMY at 1; attributes 0x2010010) and its proc
  // 35079 (e0 DUMMY at 57; attributes 0): no AURA_IS_DEBUFF, no Mechanic, no spell_custom_attr row (read 7 Dec 2026): positive.
  // S8a2 Task 12: Silencing Shot 34490 (e0 WEAPON_PERCENT_DAMAGE, e1 MOD_SILENCE with MECHANIC_SILENCE, both at TARGET_UNIT_TARGET_ENEMY 6;
  // attributes 0x10002; no spell_custom_attr row, read 7 Dec 2026): negative.
  // S8a2 Task 13: Volley 58434 (e0 PERSISTENT_AREA_AURA at TARGET_DEST_DYNOBJ_ENEMY 28, e1 PERIODIC_TRIGGER_SPELL at 1) and its tick 58433
  // (e0 SCHOOL_DAMAGE at TARGET_DEST_CHANNEL_TARGET 76 with TARGET_UNIT_DEST_AREA_ENEMY 16): 28 and 16 are non-positive targets
  // (_IsPositiveTarget SI l.3274–3295); no spell_custom_attr row (read 7 Dec 2026): negative.
  // S8a2 Task 14, read from the export (no spell_custom_attr row in .pb-build's spell_custom_attr.sql or its updates, 7 Dec 2026): Disengage 781
  // (e0 LEAP_BACK at TARGET_UNIT_CASTER 1, not in the effect switch; attributes 0x150000), Feign Death 5384 (e0 FEIGN_DEATH 66 at 1, not in the
  // aura switch; 0x2150000) and Deterrence 19263 (MOD_PARRY_PERCENT 47, DEFLECT_SPELLS 287, MOD_PACIFY 25 at 1: none in the aura switch, only
  // MOD_PACIFY_SILENCE is, SI l.3167–3170; 0x50010): no AURA_IS_DEBUFF, no Mechanic, positive.
  // Disengage's linked 56446 (spell_linked_spell base l.199; e0 LEAP_BACK, e1 SCRIPT_EFFECT 77 at TARGET_UNIT_CASTER 1; attributes 0x20040010):
  // neither in the effect switch, its targets positive, no AURA_IS_DEBUFF, no Mechanic: positive.
  781, 5384, 19263, 56446,
  // S8a2 Task 16, the premade's item and aspect procs (no spell_custom_attr rows, read 7 Dec 2026): Exploit Weakness 70728 (MOD_DAMAGE_PERCENT_DONE
  // +15 at TARGET_UNIT_CASTER 1 with TARGET_UNIT_PET 5: the switch's sign rule, positive), Stinger 71007 (MOD_ATTACK_POWER_PCT 166 and
  // MOD_RANGED_ATTACK_POWER_PCT 167 +20 at 1), Icy Rage 71401 (MOD_ATTACK_POWER 99, MOD_RANGED_ATTACK_POWER 124 +1100 at 1), Monkey Speed 60798
  // (MOD_INCREASE_SPEED 31 +30 at 1; attributes 0x10010), Deathbringer's Will's hunter buffs 71485 and 71486 (TRANSFORM 56 with MOD_STAT +600
  // or 99/124 +1200 at 1; 0x20000000): none in the aura switch but MOD_DAMAGE_PERCENT_DONE, targets positive, no AURA_IS_DEBUFF, no Mechanic.
  70728, 71007, 71401, 60798, 71485, 71486,
  // S8a2 Task 15 (no spell_custom_attr rows, read 7 Dec 2026): Viper Sting 3034 (PERIODIC_MANA_LEECH 64), Scorpid Sting 3043 (MOD_HIT_CHANCE 54)
  // and Chimera Shot's Scorpid 53359 (MOD_DISARM 67; Mechanic DISARM 3, not IMMUNE_SHIELD): none in the aura switch (SI l.3115–3246), their
  // target TARGET_UNIT_TARGET_ENEMY 6 negative (_IsPositiveTarget SI l.3274–3295): negative. Chimera Shot's Viper 53358 (ENERGIZE 30 at
  // TARGET_UNIT_CASTER 1; only ENERGIZE_PCT is always positive, SI l.3087): its target positive, no trigger: positive. Attributes 0x10002,
  // 0x10002, 0x10000, 0x10000: no AURA_IS_DEBUFF.
  3034, 3043, 53358, 53359,
  52474, 61684, 53401, 53403, 53434, 64495, 70893, 53412, 34026, 34027, 58914, 34952, 35061, 34477, 35079, 34490, 58434, 58433,
  49050, 75, 49052, 49045, 49048, 61006, 49001, 53338, 61847, 34074, 34075, 6150, 3045, 23989, 35099, 63468, 53254, 53220, 53209, 53353, 19884,
  // S7c2 Task 3: the raid debuffs (S5) a boss holds that are magic, met by the human's offensive Dispel Magic (dispel.ts dispellableList,
  // U l.5720–5726), read from the export: Shadow Mastery 17800 (e0 APPLY_AURA MOD_ATTACKER_SPELL_CRIT_CHANCE 179 at TARGET_UNIT_TARGET_ENEMY
  // 6; attributes 0x800000), Faerie Fire 770 (e0 MOD_RESISTANCE_PCT 101 and e2 MOD_ATTACKER_SPELL_HIT_CHANCE 186, both at 6; attributes
  // 0x10000), Earth and Moon 60433 (e0 MOD_DAMAGE_PERCENT_TAKEN 87 at 6; attributes 0x800000). None of the auras is in _IsPositiveEffect's
  // switch (SI l.3117–3236), no Mechanic, no stealth: _IsPositiveTarget(6) is false (SI l.3280): negative. No spell_custom_attr row
  // (.pb-build data/sql/base/db_world/spell_custom_attr.sql, read 7 Dec 2026).
  17800, 770, 60433,
  // The silence primitive [Fable, 7 Dec 2026]: CheckCast reads a triggering aura's positivity for a triggered spell with a PreventionType
  // (S l.6267–6268), as a silenced priest's Divine Aegis 47753 meets it. The talent Divine Aegis 47515 (attributes 0x1C0, PASSIVE; e0
  // APPLY_AURA DUMMY at TARGET_UNIT_CASTER 1): an ally target only, no AURA_IS_DEBUFF: positive. No spell_custom_attr row (read 7 Dec 2026).
  47515,
  // The seal Seal of Vengeance 31801 (attributes 0x50000; e0 DUMMY, e1 240 MOD_EXPERTISE, e2 DUMMY, all at TARGET_UNIT_CASTER 1): positive, as a
  // silenced paladin's seal procs meet it. No spell_custom_attr row (read 7 Dec 2026).
  31801,
  // The kits' and the models' passive PROC_TRIGGER_SPELL auras whose triggered spell is of PreventionType SILENCE (a silenced holder's proc reads
  // the aura's positivity, S l.6267–6268): Arcane Concentration 12577, Elemental Focus 16164, Omen of Clarity 16864, Vindication 26016, Light's
  // Grace 31836, Eradication 47197, Borrowed Time 52800, Shield of the Templar 53711, Rime 59057, Nature's Grace 61346, the Icecrown 25 caster
  // trinket's 71602. Each holds only APPLY_AURA effects at TARGET_UNIT_CASTER 1 and no AURA_IS_DEBUFF: positive. No spell_custom_attr row (read
  // 7 Dec 2026). Found by scanning every exported record's trigger.
  12577, 16164, 16864, 26016, 31836, 47197, 52800, 53711, 59057, 61346, 71602,
  // ---- The warlock's and the shamans' full kits (17 Dec 2026), each read from the export; no spell_custom_attr row for any (acore_world
  // spell_custom_attr, read 17 Dec 2026). Negative: Drain Life 47857 (PERIODIC_LEECH 53 at TARGET_UNIT_TARGET_ENEMY 6: the aura switch's
  // false, SI l.3171–3179), Immolate 47811 (PERIODIC_DAMAGE, SCHOOL_DAMAGE and SCRIPT_EFFECT at 6), Searing Pain 47815 and Soul Fire 47825
  // (SCHOOL_DAMAGE alone at 6, SI l.3093–3106), Rain of Fire 47820 (PERSISTENT_AREA_AURA at TARGET_DEST_DYNOBJ_ENEMY 28, a non-positive target,
  // SI l.3274–3290) and its tick 47818 (SCHOOL_DAMAGE at TARGET_DEST_CHANNEL_TARGET 76 / TARGET_UNIT_DEST_AREA_ENEMY 16), Hellfire 47823
  // (PERIODIC_DAMAGE at TARGET_UNIT_CASTER 1: "part of negative spell if casted at self", SI l.3180–3183) and its tick 47822 (SCHOOL_DAMAGE at
  // TARGET_DEST_CASTER 18 / TARGET_UNIT_DEST_AREA_ENEMY 16), Exhaustion 57723 (SPELL_ATTR0_AURA_IS_DEBUFF, Attributes 0x24000000, SI
  // l.3059–3061). Positive: Heroism 32182 (MOD_MELEE_RANGED_HASTE 192, MOD_SCALE 61, MOD_CASTING_SPEED_NOT_STACK 65 at TARGET_UNIT_CASTER_AREA_RAID
  // 56: none in the aura switch; Attributes 0x50000), Cure Toxins 526 (two DISPEL effects at TARGET_UNIT_TARGET_ALLY 21, not in the effect switch).
  47857, 47811, 47815, 47825, 47820, 47818, 47823, 47822, 57723, 32182, 526,
  // Earthliving 52000 (the Earthliving Weapon imbue's HoT: PERIODIC_HEAL at TARGET_UNIT_TARGET_ALLY 21; Attributes 0, no Mechanic): positive.
  52000,
  // Devour Magic 48011 (DISPEL 38 at TARGET_UNIT_TARGET_ANY 25, as Dispel Magic 988: not in the effect switch, SI l.3077–3111, and 25 is no
  // enemy target, l.3274–3295; Attributes 0x10000, no Mechanic) and its heal 19658 (HEAL at 25: always positive, SI l.3081–3086; Attributes 0):
  // positive, at a friend and an enemy alike. No spell_custom_attr row for either (checked 17 Dec 2026).
  48011, 19658,
  // The priests' and the Fire Mage's full bars (17 Dec 2026), each read from the export (attributes, Mechanic, effects and their targets) against
  // _IsPositiveEffect (SI l.3057–3262) and _IsPositiveTarget (l.3274–3291); none has SPELL_ATTR0_AURA_IS_DEBUFF or MECHANIC_IMMUNE_SHIELD or a
  // spell_custom_attr row. Helpful (every effect at an ally target, no aura of the switch below 0): Fear Ward 6346 (MECHANIC_IMMUNITY 77 of
  // fear 5, not one of the four non-positive immunities, l.3189–3200, at 21), Slow Fall 130 (FEATHER_FALL 105 at 57), Remove Curse 475 (DISPEL
  // at 21), Fire Ward 43010 and Frost Ward 43012 (SCHOOL_ABSORB 69 and REFLECT_SPELLS_SCHOOL 74 at 1), Combustion 11129 (ADD_PCT_MODIFIER of
  // SPELLMOD_CRIT_DAMAGE_BONUS +51 and TRIGGER_SPELL of 28682 at 1, whose trigger is positive, l.3248–3255) and its stack 28682
  // (ADD_FLAT_MODIFIER of SPELLMOD_CRITICAL_CHANCE at 1). Harmful (an enemy target, l.3274–3291, or SCHOOL_DAMAGE alone, l.3093–3106): Smite
  // 48123, Ice Lance 42914 and Arcane Explosion 42921 (SCHOOL_DAMAGE alone at 6 and 22/15), Counterspell 2139 (INTERRUPT_CAST 68 at 6;
  // Mechanic 26), Frost Nova 42917 (MOD_ROOT, l.3171–3179, and damage at 22/15), Frostbolt 42842 and Frostfire Bolt 47610 (MOD_DECREASE_SPEED
  // 33 off the caster, l.3185–3191, at 6), Arcane Missiles 42846 (DUMMY at 6; its PERIODIC_TRIGGER_SPELL at 1 triggers 42845, whose
  // SCHOOL_DAMAGE alone at the channel target 77 is not positive, l.3141–3160) and its missile 42845, Frostfire Bolt's Permafrost 68391
  // (attributes 0x190; its only effect, index 2, MOD_HEALING_PCT of 0 at 6: not below 0, but an enemy target).
  68391, 6346, 130, 475, 43010, 43012, 11129, 28682,
  48123, 42914, 42921, 2139, 42917, 42842, 47610, 42846, 42845,
  // Killing Spree, Tricks of the Trade, Horn of Winter (17 Dec 2026; no spell_custom_attr row for any, read from acore_world the same day; no
  // AURA_IS_DEBUFF, no MECHANIC_IMMUNE_SHIELD, no MOD_STEALTH). Killing Spree 51690: effect 1's TargetB TARGET_UNIT_DEST_AREA_ENEMY 16 is a
  // negative target (_IsPositiveTarget SI l.3271–3291): negative. 61851 (FORCE_DESELECT, MECHANIC_IMMUNITY_MASK, MOD_DAMAGE_PERCENT_DONE +20, all at
  // TARGET_UNIT_CASTER 1; none negative in the aura switch, SI l.3115–3246): positive. 57840 (TELEPORT_UNITS at 1 with TARGET_DEST_TARGET_BACK
  // 65, neither in the negative list): positive. 57841 and 57842 (NORMALIZED_WEAPON_DMG and TRIGGER_SPELL at
  // TARGET_UNIT_TARGET_ENEMY 6): negative. Tricks of the Trade 57934 (REDIRECT_THREAT at TARGET_UNIT_TARGET_RAID 57, a DUMMY aura at 1), 57933
  // (MOD_DAMAGE_PERCENT_DONE +15 at 57) and 59628 (DUMMY at 1): positive. Horn of Winter 57623 (MOD_STAT +155 at TARGET_UNIT_CASTER_AREA_RAID
  // 56, effect 1's TargetA 0 after SpellInfoCorrections: _IsPositiveTarget(0, 56) falls to 56): positive.
  51690, 61851, 57840, 57841, 57842, 57934, 57933, 59628, 57623,
  // The rogue T10 2P bonus's 70804 (ENERGIZE 15 energy at TARGET_UNIT_CASTER 1; attributes 0; no spell_custom_attr row): positive. Its aura
  // 70805 procs from Tricks of the Trade's cast (spell_proc: family mask [0, 0x20000, 0], NO_DMG_HEAL, HIT).
  70804,
  // The hunter's and the rogue's full bars (17 Dec 2026), each read from the export against _IsPositiveEffect (SI l.3057–3262) and
  // _IsPositiveTarget (l.3274–3291); no spell_custom_attr row with a POSITIVE_EFF/NEGATIVE_EFF bit for any (spell_custom_attr, read 17 Dec 2026:
  // Gouge 0x10000 and Backstab, Garrote, Ambush 0x20000 only, the facing bits).
  // Negative, every effect at an enemy target (TARGET_UNIT_TARGET_ENEMY 6, TARGET_UNIT_SRC_AREA_ENEMY 15, TARGET_UNIT_DEST_AREA_ENEMY 16,
  // TARGET_DEST_DYNOBJ_ENEMY 28), none with AURA_IS_DEBUFF, no MECHANIC_IMMUNE_SHIELD, no stealth aura: Wing Clip 2974 and Concussive Shot
  // 5116 (MOD_DECREASE_SPEED at 6, also l.3184–3191), Distracting Shot 20736 (THREAT 63 and MOD_TAUNT at 6), Tranquilizing Shot 19801 (two
  // DISPEL at 6), the traps' spells Explosive Trap Effect 49065 (SCHOOL_DAMAGE at 22/15, PERSISTENT_AREA_AURA at 28), Immolation Trap 49054
  // (PERIODIC_DAMAGE at 6), Freezing Trap Effect 14309 (MOD_STUN with effect 1 present, aura 308 at 6), Frost Trap 63487 (TRIGGER_SPELL at 6
  // and 18: e0 decides), its snare 67035 and Frost Trap Aura 13810 (at 6, 28); the rogue's Cheap Shot 1833, Sap 51724 (a single MOD_STUN,
  // l.3163–3165), Garrote 48676 and its silence 1330 (MOD_SILENCE, l.3171–3179), Ambush 48691, Backstab 48657, Fan of Knives 51723 and its off-hand cast link 52874 (18/16),
  // Dismantle 51722, Shiv 5938 and its 5940 (ADD_COMBO_POINTS and NORMALIZED_WEAPON_DMG at 6).
  57894, // The Glyph of Mend Pet's ENERGIZE_PCT at TARGET_UNIT_CASTER 1 (always positive, l.3084).
  2974, 5116, 20736, 19801, 49065, 49054, 14309, 63487, 67035, 13810, 1833, 51724, 48676, 1330, 48691, 48657, 51723, 52874, 51722, 5938, 5940,
  // Dazed 15571 (Aspect of the Cheetah's proc): attributes 0x0D000000 hold AURA_IS_DEBUFF (l.3059–3061): negative.
  15571,
  // The crowd control stage (17 Dec 2026): Hibernate 18658 (negative): a single MOD_STUN 12 at TARGET_UNIT_TARGET_ENEMY 6 (SI l.3163–3165),
  // Attributes 0x40110000 (no AURA_IS_DEBUFF), Mechanic 10 (sleep, not MECHANIC_IMMUNE_SHIELD 29); no spell_custom_attr row
  // (.pb-build/data/sql/base/db_world/spell_custom_attr.sql and the archive, read 17 Dec 2026). Polymorph 12826, Hex 51514, Fear 6215 and
  // Shackle Undead 10955 are above (the bots' crowd controls and the charm table).
  18658,
  // Positive, every effect at an ally target and no negative case: Mend Pet 48990 (PERIODIC_HEAL at TARGET_UNIT_PET 5), Master's Call 53271
  // (DUMMY at TARGET_UNIT_TARGET_ALLY 21, SCRIPT_EFFECT at 5), Aspect of the Cheetah 5118 (MOD_INCREASE_SPEED and PROC_TRIGGER_SPELL at 1:
  // the trigger does not decide, l.3156–3158), Stealth 1784 and Vanish's 26888 (a MOD_STEALTH aura makes every effect positive, l.3071–3075),
  // Vanish 26889 (TRIGGER_SPELL at 1 of 26888 and 18461, both positive, l.3250–3255; SANCTUARY 79 at 1), Vanish Purge 18461 (MECHANIC_IMMUNITY
  // of root 7 and snare 11, not the non-positive mechanics, l.3193–3205). The traps' summons, Freezing Trap 14311, Frost Trap 13809, Explosive
  // Trap 49067, Immolation Trap 49056 (SUMMON_OBJECT_SLOT1/2 at TARGET_DEST_CASTER_FRONT 47, not in the effect switch, a positive target).
  48990, 53271, 5118, 1784, 26888, 26889, 18461, 14311, 13809, 49067, 49056,
  // The ICC zone buff's ranks (17 Dec 2026, src/engine/iccBuff.ts): Strength of Wrynn 73762, 73824–73828 and Hellscream's Warsong 73816,
  // 73818–73822 (positive): APPLY_AURA MOD_INCREASE_HEALTH_PERCENT 133, MOD_DAMAGE_PERCENT_DONE 79 with a positive amount (SI l.3120–3128
  // tests its sign) and MOD_HEALING_DONE_PERCENT 136, all at TARGET_UNIT_CASTER 1; no SPELL_ATTR0_AURA_IS_DEBUFF.
  73762, 73824, 73825, 73826, 73827, 73828, 73816, 73818, 73819, 73820, 73821, 73822,

  // The rogue's poisons (17 Dec 2026), read from the export against _IsPositiveEffect (SI l.3057–3262) and _IsPositiveTarget (l.3274–3291); no
  // spell_custom_attr row for any (read 17 Dec 2026); no AURA_IS_DEBUFF, no stealth aura. Negative, every effect at TARGET_UNIT_TARGET_ENEMY 6:
  // Instant Poison IX 57965 (SCHOOL_DAMAGE), Deadly Poison IX 57970 (PERIODIC_DAMAGE, and MOD_ATTACKER_SPELL_AND_WEAPON_CRIT_CHANCE 197 at 0
  // in effect 2) and Savage Combat's debuff 58683 (MOD_DAMAGE_PERCENT_TAKEN +4, proc of Savage Combat 58413 from Deadly Poison).
  // Hack and Slash 66923 (ADD_EXTRA_ATTACKS 19 at TARGET_UNIT_CASTER 1: not in the effect switch, a positive target; attributes 0, no
  // spell_custom_attr row): positive.
  57965, 57970, 58683, 66923,
  // The Death Knight's ghouls (ghouls.ts; Spell.dbc and spell_custom_attr read 17 Dec 2026: rows 64, SPELL_ATTR0_CU_DONT_BREAK_STEALTH, for
  // 42650, 43263 and 43264 only; none has SPELL_ATTR0_AURA_IS_DEBUFF or Mechanic MECHANIC_IMMUNE_SHIELD). Positive: Army of the Dead 42650
  // (PERIODIC_TRIGGER_SPELL of 42651, whose effects are positive at positive targets, SI l.3143–3158; MOD_DAMAGE_PERCENT_TAKEN 87, none of the
  // sign-dependent types; SCRIPT_EFFECT; all at TARGET_UNIT_CASTER 1), 42651 (DUMMY at TARGET_DEST_CASTER_RANDOM 72, SUMMON at 86), Raise Dead
  // 46584 (SCRIPT_EFFECT at 18/8, DUMMY at 1), 46585 (SUMMON at 87/86), 48289 (DUMMY at 1), Leap 47482 (THREAT at TARGET_UNIT_TARGET_ANY 25,
  // JUMP_DEST at 65/86: no negative target, no row), Huddle 47484 (MOD_DAMAGE_PERCENT_TAKEN at 1), Periodic Taunt 43264 (PERIODIC_TRIGGER_SPELL
  // of 43263, whose targets are negative, so its check returns nothing, l.3151–3155; at 1). Negative: Claw 47468 (WEAPON_PERCENT_DAMAGE at
  // TARGET_UNIT_TARGET_ENEMY 6), Gnaw 47481 (MOD_STUN and WEAPON_PERCENT_DAMAGE at 6), Ghoul Taunt 43263 (ATTACK_ME and THREAT at TargetB
  // TARGET_UNIT_SRC_AREA_ENEMY 15), Risen Ghoul Self Stun 47466 (a single MOD_STUN, l.3162–3165).
  42650, 42651, 46584, 46585, 48289, 47482, 47484, 43264, 47468, 47481, 43263, 47466,
  // The Demonology Warlock's Metamorphosis (17 Dec 2026; Spell.dbc read that day from the export, no spell_custom_attr row for any, acore_world
  // read 17 Dec 2026). Positive: Metamorphosis 47241 (MOD_SHAPESHIFT 36, MOD_BASE_RESISTANCE_PCT 142 and MOD_DAMAGE_PERCENT_DONE 79 of +20, not
  // below 0, SI l.3118–3127, all at TARGET_UNIT_CASTER 1; Attributes 0x10, no Mechanic) and its form boosts 54817 (MECHANIC_DURATION_MOD 232,
  // MOD_ATTACK_POWER 99 at 1) and 54879 (MOD_ATTACKER_MELEE_CRIT_CHANCE 187, MOD_LANGUAGE 75, MOD_IGNORE_SHAPESHIFT 275 at 1), none in the aura
  // switch; Attributes 0x190. Negative: Immolation Aura 50589 (Attributes 0x10000): its effect 0 PERIODIC_TRIGGER_SPELL of 50590 at 1 has no
  // answer (the trigger's target 16 is not positive, l.3149–3159, so its own check is skipped), but its effect 2 MECHANIC_IMMUNITY of
  // MECHANIC_BANDAGE 16 is a non-positive immunity (l.3196–3209): negative as Hellfire 47823 (isPositiveSpell's MECHANIC_IMMUNITY rule); its
  // tick 50590 (SCHOOL_DAMAGE alone, l.3091–3105, at TARGET_DEST_CASTER 18 / TARGET_UNIT_DEST_AREA_ENEMY 16).
  47241, 54817, 54879, 50589, 50590,
  // The Felguard and the Demonology talents' pet side (17 Dec 2026; Spell.dbc read that day; no spell_custom_attr row for any, acore_world
  // checked that day; none has SPELL_ATTR0_AURA_IS_DEBUFF 0x04000000 or Mechanic MECHANIC_IMMUNE_SHIELD 29, SI l.3059–3069). Negative, each
  // at TARGET_UNIT_TARGET_ENEMY 6, a non-positive target (l.3248–3249, l.3274–3290): Cleave 47994 (WEAPON_DAMAGE 58; Attributes 0x50010),
  // Intercept 47996 (CHARGE 96 and TRIGGER_SPELL 64; 0x20050010), its stun 47995 (MOD_STUN 12 at effect 0 beside SCHOOL_DAMAGE at effect 1:
  // no answer from the stun case, l.3162–3165; 0x50010), Anguish 47993 (THREAT 63; 0). Positive, at ally targets only: Demonic Frenzy's
  // buff 32851 (MOD_ATTACK_POWER_PCT 166 at TARGET_UNIT_CASTER 1; 0x10), Demonic Empowerment 47193 (SCRIPT_EFFECT at TARGET_UNIT_PET 5)
  // and the Felguard's 54508 (MELEE_SLOW 193 +20 and MECHANIC_IMMUNITY 77 of the stun, not a non-positive immunity, l.3193–3205, at 1;
  // 0x28050010), Master Demonologist's 35706 (APPLY_AREA_AURA_PET 119, outside the aura switch, which reads APPLY_AURA and AREA_AURA_FRIEND
  // only, l.3115–3116, at 1), Demonic Knowledge's 35696 (APPLY_AREA_AURA_OWNER 143 at 1), Demonic Pact's 48090 (MOD_DAMAGE_DONE and
  // MOD_HEALING_DONE of 1, not below 0, l.3120–3128, at TARGET_UNIT_CASTER_AREA_RAID 56; 0), Fel Synergy's heal 54181 (HEAL 10, always
  // positive, l.3080–3086, at 5), Mana Feed's 32553 (ENERGIZE 30 at 5).
  47994, 47996, 47995, 47993, 32851, 47193, 54508, 35706, 35696, 48090, 54181, 32553,
  // The Demonology Warlock's procs (18 Dec 2026; Spell.dbc as exported; no spell_custom_attr row for any, acore_world read that day; none has
  // SPELL_ATTR0_AURA_IS_DEBUFF or a Mechanic), all positive, every effect at TARGET_UNIT_CASTER 1: Molten Core 71165 (ADD_PCT_MODIFIER of
  // SPELLMOD_DAMAGE 0 +18 and SPELLMOD_CASTING_TIME 10 −30, ADD_FLAT_MODIFIER of SPELLMOD_CRITICAL_CHANCE 7 +15: only SPELLMOD_COST is tested,
  // SI l.3210–3236), Decimation 63167 (ADD_PCT_MODIFIER of SPELLMOD_CASTING_TIME −40; NO_REAGENT_USE 256, not in the aura switch), the Charred
  // Twilight Scale's Twilight Flames 75466 (MOD_DAMAGE_DONE 13 and MOD_HEALING_DONE 135 +764, not below 0, l.3120–3128).
  71165, 63167, 75466,
  // The Holy Priest (17 Dec 2026), read from the export against _IsPositiveEffect (SI l.3057–3262) and _IsPositiveTarget (l.3274–3291); no
  // spell_custom_attr row for any (base and updates read 17 Dec 2026); none has SPELL_ATTR0_AURA_IS_DEBUFF or Mechanic MECHANIC_IMMUNE_SHIELD.
  // Positive: Circle of Healing 48089 (HEAL, always positive, l.3080–3086, at TARGET_DEST_TARGET_ANY 63 / TARGET_UNIT_DEST_AREA_ALLY 31),
  // Guardian Spirit 47788 (MOD_HEALING_PCT +40, not below 0, l.3120–3128, and SCHOOL_ABSORB at TARGET_UNIT_TARGET_ALLY 21) and its heal
  // 48153 (HEAL at the caster), Empowered Renew 63544 (HEAL at 21), Surge of Light 33151 (ADD_PCT_MODIFIER of SPELLMOD_COST at −100: only
  // a positive cost mod counts, l.3210–3236; of the cast time and the crit chance; at the caster), Holy Concentration 63725
  // (MOD_POWER_REGEN_PERCENT 110 at the caster), Serendipity 63734 (ADD_PCT_MODIFIER of the cast time at the caster), Inspiration 15359
  // (MOD_DAMAGE_PERCENT_TAKEN 87 −10 at 21: not in the effect switch), Val'anyr's 64415 and Blessing of Ancient Kings 64411
  // (PROC_TRIGGER_SPELL 42 / DUMMY 4 at the caster), Protection of Ancient Kings 64413 (SCHOOL_ABSORB at 21).
  48089, 47788, 48153, 63544, 33151, 63725, 63734, 15359, 64415, 64411, 64413,
  // Spirit of Redemption (17 Dec 2026, the same reading; no spell_custom_attr row, no SpellInfoCorrections case): 27827 (positive: HEAL,
  // always positive, l.3080–3086; WATER_BREATHING 82 and MOD_SHAPESHIFT 36, in no case; at the caster), 27792 (negative: MOD_ROOT 26 at
  // the caster, l.3171–3179; beside MOD_UNATTACKABLE 93 and MOD_POWER_COST_SCHOOL_PCT 72, in no case), 27795 (positive: MOD_PACIFY 25, not
  // MOD_PACIFY_SILENCE; SPIRIT_OF_REDEMPTION 176 and INTERRUPT_REGEN 94; at the caster), 62371 (positive: DAMAGE_IMMUNITY 40 at the caster).
  27827, 27792, 27795, 62371,
  // The Subtlety Rogue (17 Dec 2026), each read from the export against _IsPositiveEffect (SI l.3057–3262) and _IsPositiveTarget (l.3274–3291);
  // none has SPELL_ATTR0_AURA_IS_DEBUFF, Mechanic MECHANIC_IMMUNE_SHIELD, a stealth aura, or a spell_custom_attr POSITIVE_EFF/NEGATIVE_EFF row.
  // Negative, an effect at TARGET_UNIT_TARGET_ENEMY 6: Hemorrhage 48660 (weapon damage, MOD_DAMAGE_TAKEN +75, also negative by its sign,
  // l.3128–3131), Premeditation 14183 (ADD_COMBO_POINTS at 6), Shadowstep 36554 (effect 0's TRIGGER_SPELL at 6), Honor Among Thieves' 51699
  // (ADD_COMBO_POINTS at 6). Positive, every effect at the caster or an ally target: Shadow Dance 51713 (IGNORE_SHAPESHIFT 275, MOD_SHAPESHIFT
  // at 1), Preparation 14185 (DUMMY at 1), Shadowstep's speed 44373 (ADD_PCT_MODIFIER, not SPELLMOD_COST, at 1), Honor Among Thieves' 52916
  // (DUMMY at TARGET_UNIT_CASTER_AREA_PARTY 20), Cheat Death's 31231 (DUMMY effect at 1) and Cheating Death 45182 (DUMMY aura at 1), Invigoration
  // 71881–71884 (PERIODIC_ENERGIZE at 1, mana, energy, rage, runic power), Piercing Twilight 75458 (the Sharpened Twilight Scale's MOD_ATTACK_POWER and MOD_RANGED_ATTACK_POWER at 1);
  // Master of Subtlety's 31665 (MOD_DAMAGE_PERCENT_DONE 79 at 1, its CalcValue 1 > 0, l.3119–3127) and 31666 (SCRIPT_EFFECT after SIC l.728–735,
  // at 1); Shadowstep's 36563 (TELEPORT_UNITS at 1/TARGET_DEST_TARGET_BACK 65, mods at 1).
  31665, 31666, 48660, 14183, 36554, 51699, 51713, 14185, 44373, 52916, 31231, 45182, 71881, 71882, 71883, 71884, 36563,
  // ---- The Arcane Mage (17 Dec 2026), each read from the export; no spell_custom_attr row for any (acore_world spell_custom_attr, read 17 Dec
  // 2026). Positive: Arcane Power 12042 (three ADD_PCT_MODIFIER 108 at TARGET_UNIT_CASTER 1: SPELLMOD_DAMAGE 0, SPELLMOD_COST 14 at +20 and
  // misc 22; a positive COST mod is negative only when no other effect is positive, SI l.3208–3232: effects 0 and 2 are), Presence of Mind
  // 12043 (ADD_PCT_MODIFIER SPELLMOD_CASTING_TIME 10 at −100 at 1), Icy Veins 12472 (MOD_CASTING_SPEED_NOT_STACK 65 and ADD_PCT_MODIFIER 9 at 1:
  // neither in the aura switch), Replenish Mana 42987 (ENERGIZE 30 at 1, not in the effect switch). Negative: Arcane Barrage 44781
  // (SCHOOL_DAMAGE alone at TARGET_UNIT_TARGET_ENEMY 6, SI l.3093–3106). None has SPELL_ATTR0_AURA_IS_DEBUFF or a Mechanic.
  12042, 12043, 12472, 42987, 44781,
  // Their procs: Arcane Potency's 57529 and 57531 (MOD_SPELL_CRIT_CHANCE 57 at 1, not in the aura switch), Missile Barrage 44401 (ADD_FLAT_MODIFIER
  // DURATION and ACTIVATION_TIME, ADD_PCT_MODIFIER COST −100 at 1: a COST mod is negative only when positive, SI l.3213–3214), Reign of the
  // Unliving's Mote of Flame 67713 (DUMMY at 1): positive; its Pillar of Flame 67714 (SCHOOL_DAMAGE alone at TARGET_UNIT_TARGET_ENEMY 6): negative.
  57529, 57531, 44401, 67713, 67714,
  // The heroic trinkets of the 264 gear (training/Gear.ts GearTier, 22 Dec 2026): each record is its normal version's but for the amounts (and
  // the names), read side by side in the export: Energized 67750 (67696), Paragon 67772 and 67773 (67703, 67708), Icy Rage 71541 (71401),
  // Invigorated 71577 (71575), Mote of Flame 67759 (67713): positive; Pillar of Flame 67760 (67714): negative. No spell_custom_attr row.
  67750, 67772, 67773, 71541, 71577, 67759, 67760,
  // The Survival Hunter (17 Dec 2026; Spell.dbc and spell_custom_attr read 17 Dec 2026: no row for any; none has SPELL_ATTR0_AURA_IS_DEBUFF
  // or Mechanic MECHANIC_IMMUNE_SHIELD, SI l.3059–3069). Negative, every effect at TARGET_UNIT_TARGET_ENEMY 6 (_IsPositiveTarget SI
  // l.3274–3291): Explosive Shot 60053 (PERIODIC_DUMMY 226, not in the aura switch), its damage 53352 (SCHOOL_DAMAGE), Black Arrow 63672
  // (PERIODIC_DAMAGE, MOD_DAMAGE_FROM_CASTER 271), Wyvern Sting 49012 (a single MOD_STUN, l.3162–3165) and its DoT 49010 (PERIODIC_DAMAGE).
  // Positive, every effect at TARGET_UNIT_CASTER 1: Lock and Load's 56453 (ADD_PCT_MODIFIER of SPELLMOD_COOLDOWN and of SPELLMOD_COST at
  // −100, which only a cost above 0 makes negative, l.3210–3236; ABILITY_CONSUME_NO_AMMO 274) and its marker 67544 (DUMMY), Expose
  // Weakness 34501 (MOD_ATTACK_POWER_OF_STAT_PERCENT 268, MOD_RANGED_ATTACK_POWER_OF_STAT_PERCENT 212), Master Tactician 34837
  // (MOD_WEAPON_CRIT_PERCENT 52), Thrill of the Hunt's mana 34720 (ENERGIZE 30), Sniper Training's buffs 64418–64420 (ADD_PCT_MODIFIER of
  // SPELLMOD_DAMAGE and SPELLMOD_DOT).
  // The Sharpened Twilight Scale 54569's proc (the Survival Hunter's trinket): Piercing Twilight 75458 (positive: MOD_ATTACK_POWER 99 and
  // MOD_RANGED_ATTACK_POWER 124 at TARGET_UNIT_CASTER 1, neither in the aura switch; no spell_custom_attr row, read 17 Dec 2026).
  60053, 53352, 63672, 49012, 49010, 56453, 67544, 34501, 34837, 34720, 64418, 64419, 64420, 75458,
  // The Assassination Rogue (17 Dec 2026; Spell.dbc as exported, spell_custom_attr read 17 Dec 2026: a row for Envenom 57993 alone). Negative:
  // Mutilate 48666 (ADD_COMBO_POINTS and two TRIGGER_SPELL at TARGET_UNIT_TARGET_ENEMY 6), its strikes 48664 and 48665 (NORMALIZED_WEAPON_DMG at
  // 6), Hunger for Blood 51662 (DUMMY at 6). Positive, at TARGET_UNIT_CASTER 1, no SPELL_ATTR0_AURA_IS_DEBUFF: Hunger for Blood's buff 63848
  // (MOD_DAMAGE_PERCENT_DONE +5: SI l.3120–3128 tests its sign), Overkill 58427 (MOD_POWER_REGEN_PERCENT +30, not in the switch), Overkill's
  // counter 58428 (a SCRIPT_EFFECT since SIC l.729–735), Cold Blood 14177 (ADD_FLAT_MODIFIER on SPELLMOD_CRITICAL_CHANCE: only SPELLMOD_COST is
  // tested, SI l.3215–3240). Envenom 57993: its spell_custom_attr row 0x0E000000 is SPELL_ATTR0_CU_POSITIVE_EFF0|1|2 (SpellInfo.h l.202–204),
  // so SpellInfo::IsPositive() holds (SI l.1282–1285) although its damage effect is at 6 (CUSTOM_POSITIVITY).
  48666, 48664, 48665, 51662, 63848, 58427, 58428, 14177, 57993,
  // Its talents' casts: Seal Fate's 14189 (ADD_COMBO_POINTS at 6: negative), Master Poisoner's 45176 (APPLY_AURA MOD_CRIT_CHANCE_FOR_CASTER at
  // 6, not in the switch: negative), Focused Attacks' 51637 (ENERGIZE at TARGET_UNIT_CASTER 1: always positive, SI l.3080–3086).
  14189, 45176, 51637,
  // Its trinket Sharpened Twilight Scale's Piercing Twilight 75458 (MOD_ATTACK_POWER and MOD_RANGED_ATTACK_POWER +1304 at TARGET_UNIT_CASTER 1,
  // neither in the switch; no SPELL_ATTR0_AURA_IS_DEBUFF): positive.
  75458,
  // The SPELL_AURA_ADD_TARGET_TRIGGER 109 triggers (18 Dec 2026, cast.ts doTriggersOnSpellHit; no spell_custom_attr row for any, checked
  // 18 Dec 2026): Frostbite 12494 (negative): SPELL_ATTR0_AURA_IS_DEBUFF (Attributes 0x04800000, SI l.3059–3061), MOD_ROOT 26 at 25.
  // Shadow Weaving 15258 (positive): MOD_DAMAGE_PERCENT_DONE 79 +2 (not below 0, SI l.3112–3120) at TARGET_UNIT_CASTER 1. Predator's
  // Swiftness 69369 (positive): ADD_PCT_MODIFIER 108 of SPELLMOD_CASTING_TIME 10 (only SPELLMOD_COST counts, SI l.3210–3236) at 1. Blood
  // Frenzy 30070 (negative): MOD_DAMAGE_PERCENT_TAKEN 87 +4 (not in the switch) at TARGET_UNIT_TARGET_ENEMY 6, a non-positive target
  // (l.3248–3249); Attributes 0x100. Relentless Strikes Effect 14181 (positive): ENERGIZE 30 at 1 (always positive, SI l.3080–3086).
  12494, 15258, 69369, 30070, 14181,
  // The Beast Mastery Hunter (17 Dec 2026; Spell.dbc read that day, SI l.3057–3262): Bestial Wrath 19574 (MOD_SCALE 61, MOD_DAMAGE_PERCENT_DONE
  // 79 +50, MECHANIC_IMMUNITY 77 of MECHANIC_STUN 12, all at TARGET_UNIT_PET 5): positive; The Beast Within's buff 34471 (MOD_POWER_COST_SCHOOL_PCT
  // 72 −50, which the aura switch does not list, 79 +10, 77 stun, at 1): positive; Spirit Bond's 19579 (APPLY_AREA_AURA_PET 119, outside the
  // aura switch, at 1): positive; Intimidation 19577 (PROC_TRIGGER_SPELL 42 and SCRIPT_EFFECT 77 without a TriggerSpell, at 5): positive;
  // its stun 24394 (THREAT 63 and MOD_STUN 12 at TARGET_UNIT_TARGET_ENEMY 6): negative; Cobra Strikes' 53257 (ADD_FLAT_MODIFIER of
  // SPELLMOD_CRITICAL_CHANCE at 1): positive; the pet auras Ferocious Inspiration 75447 (APPLY_AREA_AURA_RAID 65 at 1), Kindred Spirits 57458
  // (79 +20 at 1) and 57475 (119 at 1), Animal Handler 68361 (MOD_ATTACK_POWER_PCT 166 at 1); Frenzy Effect 19615 (MOD_MELEE_HASTE 138 +30 at
  // 1); Invigoration's mana 53398 (ENERGIZE_PCT, always positive, l.3080–3085). None has SPELL_ATTR0_AURA_IS_DEBUFF.
  19574, 34471, 19579, 19577, 24394, 53257, 75447, 57458, 57475, 68361, 19615, 53398,
  // Master of Ghouls' pet ghoul (petSummon.ts; Spell.dbc and spell_custom_attr read 17 Dec 2026: no row, no SPELL_ATTR0_AURA_IS_DEBUFF): Raise
  // Dead 52150 (SUMMON_PET at 87/86, not in the effect switch, no negative target): positive.
  52150]);
/** SPELL_EFFECT_APPLY_AREA_AURA_FRIEND (SharedDefines.h l.894). */
const APPLY_AREA_AURA_FRIEND = 128;
/** SPELL_ATTR0_AURA_IS_DEBUFF (SharedDefines.h); MECHANIC_IMMUNE_SHIELD 29 (l.1342); SPELLMOD_COST 14. */
const AURA_IS_DEBUFF = 0x04000000, MECHANIC_IMMUNE_SHIELD = 29, SPELLMOD_COST = 14;
/**
 * The spell_custom_attr rows of checked spells with a SPELL_ATTR0_CU_NEGATIVE_EFFn (0x7000) or SPELL_ATTR0_CU_POSITIVE_EFFn (0xE000000) bit
 * (acore_world, read 20 Dec 2026): IsPositive (SI l.1282–1285) is the rows' answer before the rule's, a positive bit first.
 */
const CUSTOM_POSITIVITY: ReadonlyMap<number, boolean> = new Map([[6774, true], [25771, false], [30708, false], [34074, true], [47585, true], [51699, true], [57993, true], [58381, false], [58867, false], [61987, false], [61988, false], [64844, true], [64904, true]]);
/** _IsPositiveTarget's non-positive targets (SI l.3271–3291; SharedDefines.h l.1415–1512): the enemy ones; every other target is positive. */
const ENEMY_TARGETS: ReadonlySet<number> = new Set([2, 6, 15, 16, 24, 54, 104, 28, 53]);
export const positiveTarget = (a: number, b: number): boolean => !ENEMY_TARGETS.has(a) && !ENEMY_TARGETS.has(b);
/** What the rule reads of a spell. */
export interface PositivitySpell {
  id: number; attributes: number; mechanic?: number;
  effects: readonly { i?: number; effect: number; aura: number; target: number; targetB: number; misc?: number; points?: number; dieSides?: number; trigger?: number }[];
}

/**
 * SpellInfo::_IsPositiveEffect (SI l.3057–3262; the whole rule since 20 Dec 2026: the list of ally targets before it gave 15 of the 978 checked
 * spells the wrong answer, Chain Heal, Holy Shock and Slice and Dice among them). An absent effect is positive. Effects[].CalcValue()
 * without a caster is the base points and the roll: only its sign is read. A trigger that is not exported is an error, but for
 * one the server has no spell for (data.ts isAbsentSpell: Empower Rune Weapon's 53258), which GetSpellInfo does not find either.
 */
function positiveEffect(spell: PositivitySpell, i: number, deep: boolean): boolean {
  if (spell.attributes & AURA_IS_DEBUFF) return false;
  if (spell.mechanic === MECHANIC_IMMUNE_SHIELD) return true;
  if (spell.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === 16 /* MOD_STEALTH */)) return true;
  const at = (n: number) => spell.effects.find((e, k) => (e.i ?? k) === n);
  const e = at(i);
  if (!e) return true;
  const triggered = (): PositivitySpell | null => {
    if (!e.trigger) return null;
    const record = recordOf(e.trigger);
    if (!record && !isAbsentSpell(e.trigger)) throw new Error(`spell ${spell.id}: its trigger ${e.trigger} is not exported, so its positivity (SI l.3153–3166, l.3252–3257) is unknown`);
    return record ? { ...record, id: e.trigger } : null;
  };
  switch (e.effect) {
    // HEAL 10, LEARN_SPELL 36, SKILL_STEP 44, HEAL_PCT 136, ENERGIZE_PCT 137 (l.3080–3086).
    case 10: case 36: case 44: case 136: case 137: return true;
    // APPLY_AREA_AURA_ENEMY 129, GAMEOBJECT_DAMAGE 87; SCHOOL_DAMAGE 2: its loop reads its own effect each time, so `only` stays true (l.3092–3106).
    case 129: case 87: case 2: return false;
    case EFFECT.APPLY_AURA: case APPLY_AREA_AURA_FRIEND: {
      const value = (e.points ?? 0) + (e.dieSides ? 1 : 0);
      switch (e.aura) {
        // MOD_DAMAGE_DONE 13, MOD_STAT 29, MOD_SKILL 30, MOD_DODGE_PERCENT 49, MOD_HEALING_PCT 118, MOD_HEALING_DONE 135, MOD_DAMAGE_PERCENT_DONE 79.
        case 13: case 29: case 30: case 49: case 118: case 135: case 79: if (value < 0) return false; break;
        case 14: if (value > 0) return false; break; // MOD_DAMAGE_TAKEN
        case 290: case 57: if (value > 0) return true; break; // MOD_CRIT_PCT, MOD_SPELL_CRIT_CHANCE
        case 109: return true; // ADD_TARGET_TRIGGER
        // PERIODIC_TRIGGER_SPELL_WITH_VALUE 227, _FROM_CLIENT 48, PERIODIC_TRIGGER_SPELL 23: a negative effect of the trigger at a positive target.
        case 227: case 48: case 23: {
          const t = deep ? null : triggered();
          if (t?.effects.some((x, k) => positiveTarget(x.target, x.targetB) && !positiveEffect(t, x.i ?? k, true))) return false;
          break;
        }
        case 12: if (i === 0 && !at(1) && !at(2)) return false; break; // MOD_STUN alone
        case 60: return spell.id === 24740; // MOD_PACIFY_SILENCE: Wisp Costume only
        // MOD_ROOT 26, MOD_FEAR 7, MOD_SILENCE 27, GHOST 95, PERIODIC_LEECH 53, MOD_STALKED 68, PERIODIC_DAMAGE_PERCENT 89, PREVENT_RESURRECTION 314.
        case 26: case 7: case 27: case 95: case 53: case 68: case 89: case 314: return false;
        case 3: if (e.target === 1) return false; break; // PERIODIC_DAMAGE at TARGET_UNIT_CASTER
        case 33: if (e.target !== 1) return false; break; // MOD_DECREASE_SPEED
        // MECHANIC_IMMUNITY of BANDAGE 16, SHIELD 19, MOUNT 21, INVULNERABILITY 25.
        case 77: if ([16, 19, 21, 25].includes(e.misc ?? 0)) return false; break;
        // ADD_FLAT_MODIFIER 107, ADD_PCT_MODIFIER 108 raising SPELLMOD_COST, without another positive effect (an absent one counts as positive).
        case 107: case 108:
          if (e.misc === SPELLMOD_COST && value > 0 && !deep && ![0, 1, 2].some((n) => n !== i && positiveEffect(spell, n, true))) return false;
          break;
      }
    }
  }
  if (!positiveTarget(e.target, e.targetB)) return false;
  // A trigger of an effect that is no aura: its whole spell (l.3251–3257, _IsPositiveSpell).
  const t = deep || e.aura ? null : triggered();
  return !t || [0, 1, 2].every((n) => positiveEffect(t, n, true));
}

/**
 * SpellInfo::IsPositive (SI l.1282–1285) for a checked spell (any other is an error): its spell_custom_attr row, else every effect positive
 * (SpellMgr.cpp l.3501–3508). The exported record is read where there is one, so a SpellInfo and its record give one answer.
 */
positivityHook.isPositive = (id: number): boolean => {
  const record = recordOf(id);
  if (!record) throw new Error(`spell ${id}: no record for its positivity`);
  return isPositiveSpell({ id, ...record });
};
/**
 * A talent's passive at its holder (22 Dec 2026, the 25-player raid's talents under Lady Deathwhisper's silences): a record with a talent
 * rank, SPELL_ATTR0_PASSIVE and every effect an APPLY_AURA at TARGET_UNIT_CASTER alone (or an untargeted DUMMY, below). Its answer is the port's (positiveEffect: the
 * whole _IsPositiveEffect, its aura types with their values, the positive caster target), which needs no other read: such a spell counts
 * as checked. Any other spell still has to be on POSITIVITY_CHECKED.
 */
function selfTalentPassive(spell: PositivitySpell): boolean {
  const record = recordOf(spell.id);
  return !!record?.talentRank && (record.attributes & 0x40) !== 0
    && record.effects.length > 0 && record.effects.every((e) => (e.effect === 6 && e.target === 1 && (e.targetB ?? 0) === 0)
      // A DUMMY with no target and no trigger (Threat of Thassarian 66192's second effect): _IsPositiveTarget(0, 0) holds, nothing else asks.
      || (e.effect === 3 && (e.target ?? 0) === 0 && (e.targetB ?? 0) === 0 && !e.trigger));
}
export function isPositiveSpell(spell: PositivitySpell): boolean {
  if (!POSITIVITY_CHECKED.has(spell.id) && !selfTalentPassive(spell)) throw new Error(`spell ${spell.id}: its positivity (SpellInfo::_IsPositiveEffect SI l.3057–3262) is not checked; check it and add it to procs.ts POSITIVITY_CHECKED`);
  const known = positivity.get(spell.id);
  if (known !== undefined) return known;
  const record = recordOf(spell.id), read: PositivitySpell = record ? { ...record, id: spell.id } : spell;
  const positive = CUSTOM_POSITIVITY.get(spell.id) ?? [0, 1, 2].every((i) => positiveEffect(read, i, false));
  if (record) positivity.set(spell.id, positive);
  return positive;
}
/** The answers for exported spells: static data, so kept. */
const positivity = new Map<number, boolean>();

/** The done and taken flags by damage class and positivity (S l.2789–2814, l.4113–4125). */
export function classFlags(spell: SpellInfo, positive: boolean): [number, number] {
  if (spell.cast.dmgClass === DMG_CLASS.MAGIC) return positive ? [P.DONE_SPELL_MAGIC_DMG_CLASS_POS, P.TAKEN_SPELL_MAGIC_DMG_CLASS_POS] : [P.DONE_SPELL_MAGIC_DMG_CLASS_NEG, P.TAKEN_SPELL_MAGIC_DMG_CLASS_NEG];
  if (spell.cast.dmgClass === DMG_CLASS.NONE) return positive ? [P.DONE_SPELL_NONE_DMG_CLASS_POS, P.TAKEN_SPELL_NONE_DMG_CLASS_POS] : [P.DONE_SPELL_NONE_DMG_CLASS_NEG, P.TAKEN_SPELL_NONE_DMG_CLASS_NEG];
  // prepareDataForTriggerSystem (S l.2314–2321): a melee spell's done flags with its hand's, the taken one.
  if (spell.cast.dmgClass === DMG_CLASS.MELEE)
    return [P.DONE_SPELL_MELEE_DMG_CLASS | (hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) ? P.DONE_OFFHAND_ATTACK : P.DONE_MAINHAND_ATTACK), P.TAKEN_SPELL_MELEE_DMG_CLASS];
  // prepareDataForTriggerSystem (S l.2322–2334): a ranged spell's (a boss module's Blood Nova 72380); an auto-repeat one (SPELL_ATTR2_AUTO_REPEAT:
  // Auto Shot) is a ranged auto attack (S l.2324–2328; S8a1 Task 4). It is never PROC_EX_INTERNAL_TRIGGERED (S l.2371–2380): the triggered
  // check of procEffectMask skips the auto attacks' events (AUTO_ATTACK).
  if (spell.cast.dmgClass === DMG_CLASS.RANGED) {
    if (hasAttr(spell, ATTR.AUTO_REPEAT)) return [P.DONE_RANGED_AUTO_ATTACK, P.TAKEN_RANGED_AUTO_ATTACK];
    return [P.DONE_SPELL_RANGED_DMG_CLASS, P.TAKEN_SPELL_RANGED_DMG_CLASS];
  }
  throw new Error(`spell ${spell.id}: damage class ${spell.cast.dmgClass} is not one of SpellDmgClass`);
}

/**
 * A boss module's damage spell hitting a runner unit (spells/taken.ts moduleDamage), the victim's side of
 * DoAllEffectOnTarget's HIT (S l.2771–2990) or of a periodic tick (SAE l.6436–6456):
 * - a direct hit: the taken flags of its damage class, negative (every module damage spell targets the enemy: its effects'
 *   implicit targets are not the caster, SI _IsPositiveEffect), with TAKEN_DAMAGE when it dealt or an absorb took some
 *   (the launch's m_damage > 0, S l.2954); the hit mask NORMAL, with ABSORB for an absorbed one (U l.246–247): a module's
 *   spell rolls no hit and no crit of its own, but for its melee spells at players (melee.ts creatureSpellStrike), which bring
 *   their `result` (MISS, DODGE, PARRY, or RESIST and DEFLECT from taken.ts holderHitRoll; U l.193–240, as procHit's: no damage, no TAKEN_DAMAGE), `crit` (CRITICAL), `blocked` (BLOCK) and
 *   `launched` (the damage after the taken step, before armour and block: m_damage at the launch, S l.8741);
 * - a tick: procPeriodic's taken side.
 * The module creature is the actor: a creature holding a proc aura that the hit's done flags meet (a creature's own runner
 * proc) is not built, an error.
 */
const MISS_MASK = { miss: HIT.MISS, dodge: HIT.DODGE, parry: HIT.PARRY, resist: HIT.FULL_RESIST, deflect: HIT.DEFLECT } as const;
export function procModuleHit(world: World, source: Unit, victim: Unit, spell: SpellInfo,
  r: { damage: number; absorbed: number; periodic: boolean; result?: "hit" | "miss" | "dodge" | "parry" | "resist" | "deflect"; crit?: boolean; blocked?: number; launched?: number }, at: number): void {
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS) || !canProc(victim)) return;
  const [done, taken] = r.periodic ? [P.DONE_PERIODIC, P.TAKEN_PERIODIC] : classFlags(spell, false);
  const actor = candidatesOf(world, source).find((c) => (c.entry.procFlags || c.record.procFlags) & done);
  if (actor) throw new Error(`${source.name} holds the proc aura ${actor.spell}: a creature's procs from a module's spell are not built`);
  const miss = r.result !== undefined && r.result !== "hit";
  const struck = !miss && (r.launched ?? r.damage + r.absorbed) > 0;
  const hitMask = r.periodic ? HIT.INTERNAL_DOT | (r.damage > 0 ? HIT.NORMAL : 0)
    : miss ? MISS_MASK[r.result as keyof typeof MISS_MASK] : (r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0);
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
  // SetLastExtraAttackSpell (S l.4440–4443), after the combo points, before the finish procs (extraAttacks.ts).
  noteExtraAttackSpell(caster, spell);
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
  r: { damage: number; crit: boolean; miss: boolean; launched?: number; result?: string; blocked?: number; absorbed?: number; heal?: number; gain?: number; beforeTaken?: number; unmitigated?: number; mask?: number }, at: number): void {
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS) || !canProc(target)) return;
  if (r.heal !== undefined) {
    // A heal (S l.2827–2878): positive (m_healing > 0, S l.2778–2780); the HealInfo's hit mask CRITICAL or NORMAL, with
    // PROC_EX_NO_OVERHEAL when it healed something (l.2869–2870); the spell type HEAL for a heal above 0 (GetHeal, before
    // the overheal: U l.6613–6614), no damage info, no TAKEN_DAMAGE.
    const [done, taken] = classFlags(spell, true);
    const base = { actor: caster, target, spellTypeMask: r.heal > 0 ? TYPE.HEAL : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
      hitMask: (r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.gain ? HIT.NO_OVERHEAL : 0), spell, school: spell.school, cast: ctx, damage: null, heal: r.heal, ...(r.gain !== undefined ? { gain: r.gain } : {}), ...(r.beforeTaken !== undefined ? { healBeforeTaken: r.beforeTaken } : {}), at };
    raise(world, { ...base, typeMask: done }, { ...base, typeMask: taken });
    return;
  }
  const struck = !r.miss && (r.launched ?? r.damage) > 0;
  // DoAllEffectOnTarget's positivity of a hit without damage or heal (S l.2777–2789): every effect of the target's mask IsPositiveEffect. The
  // spell's own answer stands for every mask (isPositiveSpell), but for a mask of always-positive effects alone (HEAL, HEAL_PCT, ENERGIZE_PCT,
  // LEARN_SPELL, SKILL_STEP: _IsPositiveEffect SI l.3080–3086, before any target check) in a negative spell: Thunderstorm 59159's caster,
  // whose mask holds its ENERGIZE_PCT alone (cast.ts selectTargets), takes the POS flags.
  const [done, taken] = classFlags(spell, !struck && (isPositiveSpell(spell) || (r.mask !== undefined && alwaysPositiveMask(spell, r.mask))));
  const base = { actor: caster, target, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    // SPELL_MISS_BLOCK gives PROC_HIT_BLOCK (DamageInfo U l.219–221).
    hitMask: (r.miss ? (r.result === "dodge" ? HIT.DODGE : r.result === "parry" ? HIT.PARRY : r.result === "block" ? HIT.BLOCK : r.result === "immune" ? HIT.IMMUNE : HIT.MISS) : struck && r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0)
      | (r.absorbed ? HIT.ABSORB : 0),
    spell, school: spell.school, cast: ctx, damage: r.miss ? 0 : r.damage, ...(r.unmitigated !== undefined && !r.miss ? { unmitigated: r.unmitigated } : {}), at };
  raise(world, { ...base, typeMask: done }, { ...base, typeMask: taken | (struck ? P.TAKEN_DAMAGE : 0) });
}

/** SPELL_AURA_PERIODIC_HEAL 8 (SAD). */
const PERIODIC_HEAL = 8;

/**
 * The effects _IsPositiveEffect calls positive before the target checks (SI l.3080–3086; SharedDefines.h l.776, l.802, l.810, l.902–903): HEAL 10,
 * LEARN_SPELL 36, SKILL_STEP 44, HEAL_PCT 136, ENERGIZE_PCT 137. Only SPELL_ATTR0_AURA_IS_DEBUFF (l.3059–3061), MECHANIC_IMMUNE_SHIELD (positive,
 * l.3063–3069) and a stealth aura (positive, l.3071–3076) come before; no spell_custom_attr row of the spells met (checked 17 Dec 2026).
 */
const ALWAYS_POSITIVE_EFFECTS: ReadonlySet<number> = new Set([10, 36, 44, 136, 137]);
/** A target's effect mask that holds effects and only always-positive ones (ALWAYS_POSITIVE_EFFECTS), of a spell without AURA_IS_DEBUFF. */
const alwaysPositiveMask = (spell: SpellInfo, mask: number): boolean => {
  if (spell.attributes & 0x04000000) return false;
  const held = spell.effects.filter((e) => (mask & (1 << e.i)) !== 0);
  return held.length > 0 && held.every((e) => ALWAYS_POSITIVE_EFFECTS.has(e.effect));
};

/**
 * A HoT's tick (SAE l.6729–6735): DONE_PERIODIC on the caster, TAKEN_PERIODIC on the holder, phase HIT, PROC_EX_INTERNAL_HOT with
 * CRITICAL or NORMAL; the heal info (spell type HEAL for a heal above 0, U l.6613–6614). A heal absorb's ABSORB is not built (heal.ts
 * healBySpell throws at one).
 */
export function procPeriodicHeal(world: World, caster: Unit, holder: Unit, spell: SpellInfo, r: { heal: number; crit: boolean; gain?: number }, at: number): void {
  const base = { actor: caster, target: holder, spellTypeMask: r.heal > 0 ? TYPE.HEAL : TYPE.NO_DMG_HEAL, phase: PHASE.HIT,
    hitMask: HIT.INTERNAL_HOT | (r.crit ? HIT.CRITICAL : HIT.NORMAL), spell, school: spell.school, cast: null, damage: null, heal: r.heal,
    ...(r.gain !== undefined ? { gain: r.gain } : {}), at };
  raise(world, { ...base, typeMask: P.DONE_PERIODIC }, { ...base, typeMask: P.TAKEN_PERIODIC });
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
export function procMelee(world: World, attacker: Unit, victim: Unit, hand: 0 | 1, r: { outcome: string; damage: number; blocked: number; fullBlock?: boolean; absorbed?: number; immune?: true; clean?: number }, school: number, at: number): void {
  const hitMask = meleeHitMask(r);
  const base = { actor: attacker, target: victim, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : 0, phase: PHASE.HIT, hitMask, spell: null, school, cast: null, damage: r.damage,
    ...(r.clean !== undefined ? { unmitigated: r.damage + r.clean + (r.absorbed ?? 0) } : {}), hand, at };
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
 *   not raised. An open point (runner.ts, S2c1);
 * - bots.ts's charmed hit (`opts.charmedStandIn`, combat.ts strike) is a charmed model's only (CHARMED_STRIKE × the charm's +200 %): no
 *   attacker side [Fable, 6 Dec 2026, S6c1 Q3 answer B]. A charmed runner plays Player::UpdateCharmedAI (charmAi.ts, PU l.1977–2194) with
 *   his own swing and its procs, so a stand-in hit from a runner unit is an error (charmed runners Task 12).
 */
export function procModelMelee(world: World, attacker: Unit, victim: Unit, r: { damage: number; absorbed: number; crit?: boolean }, at: number, opts: HitOpts = {}): void {
  if (!canProc(victim)) return;
  const done = P.DONE_MELEE_AUTO_ATTACK | P.DONE_MAINHAND_ATTACK;
  // A MODELS player (a charmed bot) raises no attacker side; a runner unit or a creature does, and its done procs are not built.
  if (opts.charmedStandIn && attacker.kind !== "player") throw new Error(`${attacker.name}: a charmed stand-in hit from a creature`);
  if (opts.charmedStandIn && casterState(attacker)) throw new Error(`${attacker.name}: a runner unit never strikes through the charmed stand-in (charmAi.ts)`);
  const actorSide = !opts.charmedStandIn && (attacker.kind !== "player" || casterState(attacker) !== undefined);
  const actor = actorSide ? candidatesOf(world, attacker).find((c) => (c.entry.procFlags || c.record.procFlags) & done) : undefined;
  if (actor) throw new Error(`${attacker.name} holds the proc aura ${actor.spell}: the attacker's procs of a model's melee hit are not built`);
  const fullAbsorb = r.absorbed > 0 && r.damage === 0;
  const base = { actor: attacker, target: victim, spellTypeMask: r.damage > 0 ? TYPE.DAMAGE : 0, phase: PHASE.HIT,
    // MELEE_HIT_CRIT gives CRITICAL in place of NORMAL, neither when the damage is nullified (a full absorb) (DamageInfo U l.150–177).
    hitMask: (r.absorbed ? HIT.ABSORB : 0) | (fullAbsorb ? 0 : r.crit ? HIT.CRITICAL : HIT.NORMAL), spell: null, school: 1, cast: null, damage: r.damage, hand: 0 as const, at };
  raise(world, { ...base, typeMask: done }, { ...base, typeMask: P.TAKEN_MELEE_AUTO_ATTACK | (r.damage > 0 ? P.TAKEN_DAMAGE : 0) }, actorSide);
}

/**
 * A model unit hit by a module or a model (combat.ts dealDamage's model branch; Fable's decision 5, 25 Nov 2026): the victim's side of
 * the proc event, for the runner auras it holds only (heldOnly: its sheet's passives are its [I] figure's and draw nothing). No actor
 * side: a model's or a module creature's attacker procs are not built (procModelMelee's rule). The event, as procModuleHit's and
 * procModelMelee's victim side:
 * - a model's hit (spell 0): TAKEN_MELEE_AUTO_ATTACK, no spell, the physical school;
 * - a module spell's tick (extra.tick, or a periodic-damage spell, taken.ts isPeriodicDamage): TAKEN_PERIODIC, INTERNAL_DOT with NORMAL
 *   for damage;
 * - a module spell's direct hit: its damage class's taken flag, negative (S l.2774–2787), NORMAL or CRITICAL (extra.crit);
 * - TAKEN_DAMAGE and the spell type DAMAGE when it dealt damage, else NO_DMG_HEAL.
 * A model unit without a held runner aura that has a proc entry returns at the first check: no golden run has one.
 */
export function procModelVictim(world: World, source: Unit, victim: Unit, spell: number, dealt: number, extra: DamageExtra, at: number): void {
  if (!victim.auras.some((a) => a.since !== undefined && procOf(a.spell))) return;
  if (!canProc(victim)) return;
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  const periodic = !!info && (extra.tick === true || isPeriodicDamage(info));
  const taken = info === null ? P.TAKEN_MELEE_AUTO_ATTACK : periodic ? P.TAKEN_PERIODIC : classFlags(info, false)[1];
  const hitMask = periodic ? HIT.INTERNAL_DOT | (dealt > 0 ? HIT.NORMAL : 0) : extra.crit ? HIT.CRITICAL : HIT.NORMAL;
  const ev: ProcEvent = { actor: source, target: victim, typeMask: taken | (dealt > 0 ? P.TAKEN_DAMAGE : 0), spellTypeMask: dealt > 0 ? TYPE.DAMAGE : TYPE.NO_DMG_HEAL,
    phase: PHASE.HIT, hitMask, spell: info, school: info?.school ?? 1, cast: null, damage: dealt, at };
  raise(world, ev, ev, false, { heldOnly: true });
}

/**
 * Unit::Kill's KILL proc (U l.13760–13778; S8a1 Task 11): ProcSkillsAndAuras(killer, victim, PROC_FLAG_KILL, PROC_FLAG_KILLED,
 * PROC_EX_NONE, …) for the unit that landed the killing blow, before the victim's death (setDeathState: combat.ts kill calls this first).
 * No spell and no damage info (the killing spell's context is not passed, l.13761): the spell type mask 0 (U l.6604–6618), the phase HIT
 * (the default), the hit mask 0, the school 0. Only a runner killer's auras: a model's procs are its [I] figure's (procModelMelee's rule)
 * and a module creature holds no KILL aura. Not raised: the victim's PROC_FLAG_KILLED (the same call) and PROC_FLAG_DEATH (l.13776), which
 * no exported aura has (Spirit Tap 15336 and Rapid Killing 34949 are the export's only KILL auras, read 6 Dec 2026), and a pet's or totem's
 * owner (l.13762–13767: no pets).
 */
export function procKill(world: World, killer: Unit, victim: Unit, at: number): void {
  if (killer === victim || !casterState(killer)) return;
  raise(world, { actor: killer, target: victim, typeMask: P.KILL, spellTypeMask: 0, phase: PHASE.HIT, hitMask: 0, spell: null, school: 0, cast: null, damage: null, at }, null);
}
castHooks.procKill = procKill;

/** The event's spell, for a script that reads it where AzerothCore's own check holds it: an error naming the aura when there is none (a white swing). */
export function eventSpell(c: ProcCall): SpellInfo {
  if (!c.ev.spell) throw new Error(`aura ${c.spell}: its script reads the event's spell, and a white swing has none`);
  return c.ev.spell;
}

/**
 * A white swing's DamageInfo hit mask (U l.115–180): BLOCK, FULL_BLOCK, ABSORB, then MISS, DODGE or PARRY, else CRITICAL or NORMAL unless a
 * full block or a full absorb nullifies it (l.150–151).
 */
export function meleeHitMask(r: { outcome: string; damage: number; blocked: number; fullBlock?: boolean; absorbed?: number; immune?: true }): number {
  // An immune swing (melee.ts SwingResult.immune): VICTIMSTATE_IS_IMMUNE gives IMMUNE (U l.130–132), its hitOutCome MELEE_HIT_EVADE EVADE (l.162–164).
  if (r.immune) return HIT.IMMUNE | HIT.EVADE;
  const fullAbsorb = !!r.absorbed && r.damage === 0;
  return (r.blocked ? HIT.BLOCK : 0) | (r.fullBlock ? HIT.FULL_BLOCK : 0) | (r.absorbed ? HIT.ABSORB : 0) | (r.outcome === "miss" ? HIT.MISS : r.outcome === "dodge" ? HIT.DODGE : r.outcome === "parry" ? HIT.PARRY
    : r.fullBlock || fullAbsorb ? 0 : r.outcome === "crit" ? HIT.CRITICAL : HIT.NORMAL);
}

/** Shiv 5938 (P l.7585). */
const SHIV = 5938;
/** ENCHANT_PROC_ATTR_EXCLUSIVE, ENCHANT_PROC_ATTR_WHITE_HIT (SMH l.306–307). */
const ENCHANT_ATTR = { EXCLUSIVE: 0x1, WHITE_HIT: 0x2 } as const;
/** FORM_GHOSTWOLF (UnitDefines.h l.88). */
const FORM_GHOST_WOLF = 0x10;
/** SPELL_ATTR0_CANCELS_AUTO_ATTACK_COMBAT (SD l.390), SPELL_ATTR4_SUPPRESS_WEAPON_PROCS (SD l.541). */
const CANCELS_AUTO_ATTACK_COMBAT = { ex: 0, bit: 0x00100000 }, SUPPRESS_WEAPON_PROCS = { ex: 4, bit: 0x00800000 };

/**
 * One type-1 enchant's hit test (P l.7535–7550): the row's procEx against the hit mask, else TAKEN_DAMAGE in procVictim; with
 * ENCHANT_PROC_ATTR_WHITE_HIT not from a spell (procVictim within SPELL_PROC_FLAG_MASK, SMH l.159–169, procs.ts SPELL_FLAGS).
 */
export function enchantProcApplies(entry: EnchantProcEntry | undefined, procVictim: number, hitMask: number): boolean {
  if (entry && entry.procEx) { if (!(entry.procEx & hitMask)) return false; }
  else if (!(procVictim & P.TAKEN_DAMAGE)) return false;
  return !(entry && (entry.attributes & ENCHANT_ATTR.WHITE_HIT) && (procVictim & SPELL_FLAGS));
}

/**
 * Player::CastItemCombatSpell (P l.7430–7604) for a runner player (models have no runner state) [Fable, 6 Dec 2026, S12 Q3]:
 * - nothing for a target dead or the player itself, a hand the player cannot use (no weapon; disarms are not built) or Ghost Wolf
 *   (l.7432–7438); nothing drawn for a sheet without enchant spells (every runner in the fights before S12c1);
 * - an item's own chance-on-hit spell (l.7476–7519) is refused at enable (runner.ts checkKit), so never met here;
 * - each type-1 enchant spell of the hand's weapon (the main hand's on BASE_ATTACK, the off hand's on OFF_ATTACK; l.7448–7468; the sheet
 *   carries type 1 on the two weapon slots only, sheet.ts, so RANGED_ATTACK has none), in the sheet's order (the enchant's effects,
 *   l.7522–7531): enchantProcApplies; EXCLUSIVE: not while the cast's unit (the player for a positive spell) holds it from the player
 *   (l.7561–7568); the chance: the amount, else GetWeaponProcChance (not built: an error), replaced by the row's PPM on the hand's attack
 *   time (GetPPMProcChance) or its custom chance (l.7570–7578); then SPELLMOD_CHANCE_OF_SUCCESS (l.7581); Shiv's 100 % for a temporary
 *   enchant (l.7584–7586: a rogue's poison, sheet.ts tempProcs); charges (l.7590–7600): none on the sheet's enchants; roll_chance_f (one
 *   draw from the player's stream); the cast at the player for a positive spell, else the target, TRIGGERED_FULL_MASK &
 *   ~TRIGGERED_IGNORE_SPELL_AND_CATEGORY_CD, with the weapon as its cast item (l.7601–7602): castTriggered with castItem the hand's slot,
 *   whose ignored cooldowns no enchant spell has (checkKit refuses one with a cooldown).
 */
export function castItemCombatSpell(world: World, player: Unit, target: Unit, hand: 0 | 1 | 2, procVictim: number, hitMask: number, at: number): void {
  const sheet = player.sheet;
  if (player.kind !== "player" || !sheet || !casterState(player) || !sheet.weaponEnchantProcs.length) return;
  if (!target.alive || target === player || hand === 2) return;
  if (!(hand === 0 ? sheet.mainHand : sheet.offHand) || sheet.form === FORM_GHOST_WOLF) return;
  for (const p of sheet.weaponEnchantProcs) {
    if (p.hand !== hand) continue;
    const entry = enchantProcOf(p.enchant);
    if (!enchantProcApplies(entry, procVictim, hitMask)) continue;
    const spell = spellInfo(p.spell), record = recordOf(p.spell)!;
    const on = isPositiveSpell(spell) ? player : target;
    if (entry && (entry.attributes & ENCHANT_ATTR.EXCLUSIVE) && on.auras.some((a) => a.spell === p.spell && a.source === player.id)) continue;
    if (!p.amount && !entry?.ppm && !entry?.customChance)
      throw new Error(`enchant ${p.enchant}: spell ${p.spell} without an amount or a spell_enchant_proc_data chance takes GetWeaponProcChance (U l.10277–10286): not built`);
    let chance = f(p.amount);
    if (entry?.ppm) chance = ppmOfSpeed(player, record, getAttackTime(player, hand), entry.ppm);
    else if (entry?.customChance) chance = f(entry.customChance);
    if (!recordHasAttr(record, IGNORE_CASTER_MODIFIERS)) chance = spellMod(record, OP.CHANCE_OF_SUCCESS, chance, auraModsOf(player), f);
    // Shiv applies the temporary enchant's poison always (l.7584–7586): FindCurrentSpellBySpellId(5938), Shiv launching now (cast.ts).
    if (p.temporary && isLaunching(player, SHIV)) chance = 100;
    if (!rollChance(unitRng(world, player), chance)) continue;
    // The enchant's charges (l.7590–7600): an imbue has none (tools/character-data.ts refuses one with charges).
    castTriggered(world, player, on, p.spell, at, { castItem: hand === 0 ? 16 : 17 });
  }
}

/**
 * The callers in a spell's hit (S l.2969–2971 with damage, S l.2990–2994 without): a player caster's melee- or ranged-class spell
 * without SPELL_ATTR0_CANCELS_AUTO_ATTACK_COMBAT or SPELL_ATTR4_SUPPRESS_WEAPON_PROCS, inside canEffectTrigger (procHit's guard, S l.2703),
 * after the HIT procs, for a hit (a launch with damage: TAKEN_DAMAGE set at S l.2954; without: NORMAL or CRITICAL only, every hit
 * here, with TAKEN_DAMAGE added at S l.2994); the procVictim as procHit's, the hit mask as the damage info's (U l.195–255).
 */
export function itemProcsOfSpell(world: World, caster: Unit, target: Unit, spell: SpellInfo, r: { struck: boolean; crit: boolean; blocked: number; absorbed: number }, at: number): void {
  if (caster.kind !== "player" || !caster.sheet?.weaponEnchantProcs.length) return;
  if (hasAttr(spell, ATTR.SUPPRESS_CASTER_PROCS) || !canProc(target)) return;
  if (hasAttr(spell, CANCELS_AUTO_ATTACK_COMBAT) || hasAttr(spell, SUPPRESS_WEAPON_PROCS)) return;
  if (spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.RANGED) return;
  const taken = classFlags(spell, !r.struck && isPositiveSpell(spell))[1];
  const hitMask = (r.struck && r.crit ? HIT.CRITICAL : HIT.NORMAL) | (r.blocked ? HIT.BLOCK : 0) | (r.absorbed ? HIT.ABSORB : 0);
  castItemCombatSpell(world, caster, target, attackTypeOf(spell), taken | P.TAKEN_DAMAGE, hitMask, at);
}
