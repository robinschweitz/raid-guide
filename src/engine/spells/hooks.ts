// The tables AzerothCore's spell and aura scripts fill (stage S1b), by their spell_script_names name, as
// SpellScriptLoader registers them (MAGE l.1641–1686). A table rather than imports, because the scripts use the
// runner's functions and combat.ts reads the removal hooks (as src/engine/hooks.ts does for the boss modules).

import type { Aura, Periodic, Unit, World } from "../types.ts";
import type { Rng } from "../rng.ts";
import type { SpellInfo, SpellRecord } from "./data.ts";
import type { ProcEvent } from "./procs.ts";
import type { CastContext } from "./mods.ts";
import type { AreaAura } from "./area.ts";
import type { DamageExtra } from "../combat.ts";
import type { MeleeOutcome } from "./meleeTable.ts";
import type { CastRefusal } from "./castable.ts";

/** AuraRemoveMode (SAD l.389–397); AURA_REMOVE_NONE is an aura still held. */
export type RemoveMode = "default" | "cancel" | "enemySpell" | "expire" | "death";
/** AfterEffectRemove (AURA_EFFECT_HANDLE_REAL) of one effect: the holder, the aura, the mode, the exact ms. */
export type RemoveHook = (world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number) => void;

/** What a DoEffectCalcAmount hook sees: the aura's caster and holder, its spell, the effect index and the amount so far. */
/** `totalTicks`: the effect's AuraEffect::GetTotalTicks (SAE l.7094–7108), as the hook may read it (Innervate, D l.625). */
/**
 * `held`: the aura entry being calculated (its `since` set; a refresh's is the same entry), for the script's own members (Aura.scripts);
 * null for a sheet's passive aura.
 */
export interface AmountCall { world: World; caster: Unit; holder: Unit; spell: number; i: number; amount: number; totalTicks?: number; held: Aura | null }
/** AfterEffectApply / AfterEffectRemove of one effect (AURA_EFFECT_HANDLE_REAL). */
export type ApplyHook = (world: World, holder: Unit, aura: Aura, at: number) => void;
/**
 * What an OnEffectPeriodic hook sees: the aura's caster (GetCaster), the holder, the aura entry (null for a sheet's passive
 * aura or an area's unit), its spell, the effect, the tick's ms; for a persistent area aura's tick its area (area.ts: the
 * aura effect's amount, GetAmount).
 */
/**
 * What an absorb hook sees (AuraScript's OnEffectAbsorb / AfterEffectAbsorb with its DamageInfo): the holder, its aura (null
 * for a sheet's passive), the spell, the effect, the damage left, its school mask, spell, type (DamageEffectType:
 * SPELL_DIRECT_DAMAGE "direct", DOT "dot", the white swing's DIRECT_DAMAGE "melee") and attacker, the exact ms.
 */
export interface AbsorbCall { world: World; holder: Unit; held: Aura | null; spell: number; i: number; damage: number; school: number; source: SpellInfo | null; kind: "direct" | "dot" | "melee"; attacker: Unit | null; at: number }
export interface PeriodicCall { world: World; caster: Unit; holder: Unit; held: Aura | null; spell: number; i: number; at: number; area?: AreaAura }

/** What a proc script sees (an AuraScript's GetTarget, GetSpellInfo, aurEff->GetAmount, ProcEventInfo). */
export interface ProcCall {
  world: World;
  /** The aura's holder (GetTarget). */
  holder: Unit;
  /** Aura::GetCaster: the held aura's source, a received buff's provider, else the holder (procs.ts candidatesOf, S5b Task 25). */
  caster: Unit;
  spell: number;
  record: SpellRecord;
  /** The held aura, or null for a sheet's passive aura (a talent). */
  held: Aura | null;
  ev: ProcEvent;
  /** AuraEffect::GetAmount of effect i. */
  amount(i: number): number;
}

/** An AuraScript's hooks the runner calls. A hook returning "prevent" is PreventDefaultAction. */
export interface AuraScript {
  /** DoCheckProc (Aura::CallScriptCheckProcHandlers, SA l.2330). */
  checkProc?(c: ProcCall): boolean;
  /**
   * DoCheckEffectProc by effect index (Aura::CallScriptCheckEffectProcHandlers, called first in AuraEffect::CheckEffectProc SAE l.1214–1218):
   * false leaves the effect out of the proc's effect mask (Aura::GetProcEffectMask SA l.2333–2340). Lock and Load's (the Survival Hunter).
   */
  checkEffectProc?: Record<number, (c: ProcCall) => boolean>;
  /**
   * DoPrepareProc (Aura::CallScriptPrepareProcHandlers SA l.2791–2808, Aura::PrepareProcToTrigger SA l.2241–2245): false skips the charge
   * and the proc cooldown of this event (the Frost Mage's Fingers of Frost 74396, 17 Dec 2026).
   */
  prepareProc?(c: ProcCall): boolean;
  /** OnProc: the whole aura, before its effects (Aura::TriggerProcOnEvent SA l.2439). */
  proc?(c: ProcCall): "prevent" | void;
  /** OnEffectProc by effect index (AuraEffect::HandleProc SAE l.1310–1312). */
  effectProc?: Record<number, (c: ProcCall) => "prevent" | void>;
  /** AfterEffectRemove by effect index (Aura::CallScriptAfterEffectRemoveHandlers SA l.2594–2606). */
  afterRemove?: Record<number, RemoveHook>;
  /** DoEffectCalcAmount by effect index (AuraEffect::CalculateAmount SAE l.578): the amount after the default, before the stacks. */
  calcAmount?: Record<number, (c: AmountCall) => number>;
  /**
   * DoEffectCalcSpellMod by effect index (Aura::CallScriptEffectCalcSpellModHandlers, called from AuraEffect::CalculateSpellMod SAE
   * l.690–711 after the default mod is built from the effect's SpellClassMask): the spell mod's mask. Only an ADD_FLAT_MODIFIER or
   * ADD_PCT_MODIFIER effect has a mod for it (l.694–706; mods.ts spellModMask).
   */
  calcSpellMod?: Record<number, (c: { spell: number; i: number; classMask: readonly [number, number, number] }) => [number, number, number]>;
  /** AfterEffectApply by effect index (AURA_EFFECT_HANDLE_REAL: a new aura, not a refresh). */
  afterApply?: Record<number, ApplyHook>;
  /**
   * AfterEffectApply by effect index of a handler registered with AURA_EFFECT_HANDLE_REAL_OR_REAPPLY_MASK, on a refresh: ModStackAmount always
   * calls SetStackAmount (SA l.1083–1113), whose ChangeAmount(…, onStackOrReapply true) runs HandleEffect with AURA_EFFECT_HANDLE_REAPPLY
   * (SA l.1069–1076, SAE l.713–733), so such a handler runs again (spell_mage_frostfire_bolt's Permafrost, MAGE l.1522). Not the first apply
   * (afterApply has it).
   */
  afterReapply?: Record<number, ApplyHook>;
  /**
   * OnEffectApply with AURA_EFFECT_HANDLE_CHANGE_AMOUNT by effect index: a held aura's new stack count (Aura::SetStackAmount SA l.1048–1076 →
   * AuraEffect::ChangeAmount SAE l.713–745 → HandleEffect(CHANGE_AMOUNT)), after its amounts' recalculation (the Enhancement Shaman's Maelstrom
   * Weapon, 11 Dec 2026). Not the first apply (AURA_EFFECT_HANDLE_REAL).
   */
  changeAmount?: Record<number, ApplyHook>;
  /**
   * OnEffectUpdatePeriodic by effect index (AuraEffect::UpdatePeriodic SAE l.1057, called from AuraEffect::Update l.940–943 after
   * ++m_tickNumber and before PeriodicTick): `p` is the effect's periodic state (its `tick` already advanced); SetAmount sets `p.amount`.
   */
  updatePeriodic?: Record<number, (c: PeriodicCall & { held: Aura; p: Periodic }) => void>;
  /**
   * DoEffectCalcPeriodic by effect index (AuraEffect::CalculatePeriodic SAE l.599–630: the script may make a non-periodic aura type tick):
   * the amplitude in ms for the holder, or null for none. Read for a sheet's passive auras (runner.ts passiveTimers; S8a2: the pet's
   * scaling auras, HUN l.244–249, SG l.571–578).
   */
  calcPeriodic?: Record<number, (holder: Unit) => number | null>;
  /** OnEffectPeriodic by effect index (AuraEffect::PeriodicTick SAE l.1149); "prevent" skips the default tick. */
  effectPeriodic?: Record<number, (c: PeriodicCall) => "prevent" | void>;
  /**
   * OnEffectAbsorb by effect index (Aura::CallScriptEffectAbsorbHandlers, U l.2457): from the absorb so far (the default:
   * the amount, 0 for an unlimited one), the absorb; "prevent" (PreventDefaultAction) skips this aura's absorb.
   */
  absorb?: Record<number, (c: AbsorbCall, absorb: number) => number | "prevent">;
  /** AfterEffectAbsorb by effect index (Aura::CallScriptEffectAfterAbsorbHandlers, U l.2470): the damage left and the absorbed. */
  afterAbsorb?: Record<number, (c: AbsorbCall, absorbed: number) => void>;
  /**
   * OnEffectSplit by effect index (Aura::CallScriptEffectSplitHandlers, U l.2631): the split so far in (CalculatePct of the damage), the
   * split out (its splitAmount reference). `caster` is the split aura's caster, who takes it (S6a Task 10: Divine Sacrifice).
   */
  split?: Record<number, (c: AbsorbCall & { caster: Unit }, split: number) => number>;
  /**
   * AfterDispel (Aura::CallScriptAfterDispel, U l.5020): after a dispel's ModStackAmount (dispel.ts effectDispel), with the charges it removed
   * (DispelInfo::GetRemovedCharges).
   */
  afterDispel?: (world: World, holder: Unit, aura: Aura, removed: number, at: number, dispeller: Unit) => void;
  /** The spells its hooks cast (scripts/casts.ts SCRIPT_CASTS): enableCaster checks them; any other cast is an error. */
  casts: readonly number[];
  /**
   * The effect indexes whose default proc action the script prevents on every path (PreventDefaultAction in its OnEffectProc before any
   * branch): their triggers are never cast, so the kit check does not ask for them (procs.ts checkProcAura). A test pins each one.
   */
  prevents?: readonly number[];
  /**
   * The kit check's question to a script whose hooks are built for some holders only (runner.ts checkKit, for an aura held by the
   * caster): an error for a holder whose branch is not built, so that the runner refuses it at enable rather than at its first proc
   * (Deathbringer's Will's class lists, scripts/items.ts).
   */
  checkHolder?(holder: Unit): void;
}

/**
 * A script's CheckCast refusal that names the SpellCastResult AzerothCore's script returns there (S7c2 Task 2), where its refusal word
 * also stands for another result of the same script: Penance's SPELL_FAILED_UNIT_NOT_INFRONT (PRI l.645) beside its BAD_TARGETS. Plain
 * serialisable data [Fable, 6 Dec 2026, Q1]. castable.ts planCast returns the word and passes the result to its RefusalDetail.
 */
export interface ScriptRefusal { refusal: CastRefusal; result: string }

/**
 * A SpellScript's hooks: OnEffectHitTarget by effect index, with the effect's value and the cast's explicit unit target
 * (GetExplTargetUnit, Pestilence's); "prevent" is PreventHitDefaultEffect.
 */
export interface SpellScript {
  /**
   * OnCheckCast (Spell::CallScriptCheckCastHandlers S l.6286, after the caster aura checks, before the dispel part): a refusal or null.
   * `explicit`: GetExplTargetUnit; `spell`: GetSpellInfo (S7a1 Task 3: Power Word: Shield's rank). Righteous Defense's (PAL l.1137–1150;
   * S6a Task 8).
   */
  checkCast?(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo): CastRefusal | ScriptRefusal | null;
  /**
   * The SpellCastResult behind a checkCast refusal of ours where the refusal's usual one (actionBar.ts SERVER_ERROR) is not the script's:
   * the client's error text is the result's GlobalStrings key. Lay on Hands' and Divine Protection's "aura" is SPELL_FAILED_TARGET_AURASTATE
   * (PAL l.1081–1095, l.2060–2076; S6c2 Task 4). Since S7c2 planCast names it at the script's check (castable.ts RefusalDetail), and
   * actionBar.ts serverError reads it for an event without one; the engine's decisions never read it: golden hashes our refusal words.
   */
  checkCastResults?: Partial<Record<CastRefusal, string>>;
  effectHitTarget?: Record<number, (world: World, caster: Unit, target: Unit, spell: SpellInfo, value: number, at: number, explicit: Unit | null) => "prevent" | void>;
  /**
   * OnEffectHit by effect index (CallScriptEffectHandlers at SPELL_EFFECT_HANDLE_HIT, once per cast in _handle_immediate_phase, S l.4388–4400,
   * before the targets' hits), with the effect's value: Bloodthirst's DUMMY (spell_warr_bloodthirst, WAR l.484–488). A DUMMY so handled does
   * nothing at HIT_TARGET. A missile spell with one is not built.
   */
  effectHit?: Record<number, (world: World, caster: Unit, spell: SpellInfo, value: number, at: number) => "prevent" | void>;
  /**
   * BeforeHit (Spell::CallScriptBeforeHitHandlers in DoAllEffectOnTarget, before its miss branch) with the target's SpellMissInfo: null for a
   * hit, else the miss's result. Slam's and Execute's SendMiss (WAR l.330–343, l.396–409): the triggered spell's miss log too. `at`: the
   * hit's ms (Banish's removal of the caster's own Banish, WARL l.517–542).
   */
  beforeHit?(world: World, caster: Unit, target: Unit, spell: SpellInfo, miss: "miss" | "dodge" | "parry" | "block" | "immune" | null, at: number): void;
  /**
   * OnEffectLaunch and OnEffectLaunchTarget of a TRIGGER_SPELL effect by effect index (CallScriptEffectHandlers at HANDLE_LAUNCH,
   * S l.8621–8628, and at LAUNCH_TARGET, l.8710–8714): "prevent" is PreventHitDefaultEffect, so EffectTriggerSpell casts nothing. Arcane
   * Blast's (spell_mage_arcane_blast, MAGE l.85–111; charmed runners Task 11), which casts the trigger in its AfterCast instead.
   */
  effectLaunch?: Record<number, (world: World, caster: Unit, spell: SpellInfo) => "prevent" | void>;
  /**
   * OnEffectLaunchTarget of a heal effect by effect index (CallScriptEffectHandlers at LAUNCH_TARGET, S l.8710–8714 → HandleEffects): the
   * effect's value in (GetEffectValue: `damage`), the new one out (SetEffectValue), before EffectHeal's done bonus (heal.ts launchHeal).
   * `caster` is the casting unit, `originalCaster` GetOriginalCaster (Prayer of Mending's heal, PRI l.784–811; S7a2 Task 2).
   */
  launchTarget?: Record<number, (world: World, caster: Unit, originalCaster: Unit | null, target: Unit, spell: SpellInfo, value: number) => number>;
  /**
   * OnHit (Spell::CallScriptOnHitHandlers S l.2820): the hit damage after the launch, before the crit and the taken steps;
   * returns the new one (SetHitDamage).
   */
  onHit?(world: World, caster: Unit, target: Unit, spell: SpellInfo, damage: number, at: number): number;
  /**
   * OnHit (S l.2820) setting a target's TargetInfo crit (spell_dk_rune_of_the_fallen_crusader, DK l.569–587): the crit so far in, the new one
   * out; read by cast.ts hitTarget before the heal or the damage reads it (S l.2829) [S12a2 Q1, Fable 6 Dec 2026].
   */
  onHitCrit?(world: World, caster: Unit, target: Unit, spell: SpellInfo, crit: boolean, at: number): boolean;
  /**
   * OnEffectHitTarget of a heal effect by effect index (CallScriptEffectHandlers at HIT_TARGET, S l.3121–3135, in DoSpellHitOnUnit before
   * OnHit at S l.2820): the hit heal so far in (GetHitHeal: m_healing, the launch's heal after done and taken, S l.2688–2689), the new
   * one out (SetHitHeal); the crit bonus comes after (S l.2827–2833).
   */
  healHitTarget?: Record<number, (world: World, caster: Unit, target: Unit, spell: SpellInfo, heal: number, at: number) => number>;
  /**
   * OnObjectAreaTargetSelect by effect index (Spell::SelectImplicitAreaTargets S l.1371–1374, CallScriptObjectAreaTargetSelectHandlers):
   * the effect's area targets in, the kept ones out; `chosen` holds the lists the earlier effects ended with, in effect order. "finish":
   * the script's FinishCast (SpellScript.cpp l.640–644), the cast ends before its launch (cast.ts selectTargets). `explicit`: the cast's
   * GetExplTargetUnit, or null. `at`: the cast's ms, where the selection knows it (cast.ts selectTargets of a "casterAndArea" spell: Killing
   * Spree's aura removals, ROG l.406–409). `original`: the cast's GetOriginalCaster where the selection passes it (cast.ts allyAreaLists:
   * Honor Among Thieves' 52916, ROG l.1000–1008; 17 Dec 2026).
   */
  areaTargets?: Record<number, (world: World, caster: Unit, targets: Unit[], chosen: readonly Unit[][], explicit?: Unit | null, at?: number, original?: Unit | null, ctx?: CastContext) => Unit[] | "finish">;
  /**
   * OnObjectTargetSelect by effect index (CallScriptObjectTargetSelectHandlers in SelectImplicitCasterObjectTargets, S l.1854–1905): the
   * effect's one unit in, the unit kept out, or null (no unit added). Built for an entry area's caster effect (cast.ts selectTargets
   * "entryArea": spell_dk_raise_dead's CheckTarget, DK l.2157–2162).
   */
  objectTarget?: Record<number, (world: World, caster: Unit, target: Unit) => Unit | null>;
  /**
   * OnCast (Spell::CallScriptOnCastHandlers in Spell::_cast, S l.4049: after the target selection, before SendSpellCooldown l.4082 and the
   * effects): spell_dk_raise_dead's ConsumeReagents (DK l.2164–2170). Built for a player's untriggered immediate cast (cast.ts).
   */
  onCast?(world: World, caster: Unit, spell: SpellInfo, at: number): void;
  /**
   * AfterHit (S l.3087): after the target's damage, heal and procs. `explicit`: the cast's GetExplTargetUnit, or null (Tricks of the
   * Trade's redirect target, ROG l.666–676).
   */
  afterHit?(world: World, caster: Unit, target: Unit, spell: SpellInfo, ctx: CastContext, at: number, damage: number, explicit: Unit | null): void;
  /**
   * AfterCast (Spell::CallScriptAfterCastHandlers at the end of Spell::_cast, S l.4200–4204: after handle_immediate's hits, before the cast
   * links) of an immediate spell (cast.ts launch). `targets`: the cast's unit targets in selection order; for a spell of one effect, that
   * effect's area list as its OnObjectAreaTargetSelect saw it (S8a2 Task 13: spell_hun_volley_trigger, HUN l.1165–1212).
   */
  afterCast?(world: World, caster: Unit, spell: SpellInfo, targets: readonly Unit[], at: number): void;
  /** As AuraScript.casts. */
  casts: readonly number[];
}

export const auraScripts: Record<string, AuraScript> = {};
export const spellScripts: Record<string, SpellScript> = {};

/**
 * The script of that spell_script_names name, for spell or aura `id` (`what` names it in the error): an AuraScript or
 * a SpellScript, or with `only` "aura" an AuraScript alone. A name with no script built is an error, never skipped.
 */
export function requireScript(what: "aura" | "spell", id: number, name: string, only?: "aura"): AuraScript | SpellScript {
  const script = auraScripts[name] ?? (only ? undefined : spellScripts[name]);
  if (!script) throw new Error(`${what} ${id}: its AzerothCore script ${name} is not built (src/engine/spells/scripts/)`);
  return script;
}

/**
 * The scripts whose hooks run now, innermost last; null for the engine's own work inside one (a cast the hook started
 * runs as the engine's: its triggers and procs are not the script's). castTriggered and queueCast ask checkScriptCast,
 * so a hook that casts a spell its `casts` list does not declare fails at that cast, naming the script.
 */
const running: ({ name: string; casts: readonly number[] } | null)[] = [];
/** Runs a hook of the script of that name. */
export function inScript<T>(name: string, run: () => T): T {
  running.push({ name, casts: (auraScripts[name] ?? spellScripts[name])?.casts ?? [] });
  try { return run(); } finally { running.pop(); }
}
/** Runs the engine's own work, inside a hook or not. */
export function outsideScripts<T>(run: () => T): T {
  running.push(null);
  try { return run(); } finally { running.pop(); }
}
/** A cast (or a queued one) of spell `id`: an error when the running hook's script does not declare it. */
export function checkScriptCast(id: number): void {
  const top = running.at(-1);
  if (top && !top.casts.includes(id))
    throw new Error(`script ${top.name} casts spell ${id}, which its casts list (src/engine/spells/scripts/casts.ts) does not declare; enableCaster checks only the declared ones`);
}

/**
 * Filled by cast.ts: Spell::cancel of the unit's cast under way (cast.ts cancelCast). combat.ts kill calls it before the
 * death removals, as Unit::setDeathState interrupts the casts (U l.11200–11201) before RemoveAllAurasOnDeath (l.11205).
 * A slot rather than an import, so that combat.ts and cast.ts do not import each other.
 */
export const castHooks: {
  cancel?: (world: World, unit: Unit, at: number) => void;
  /** Filled by area.ts: a dying unit's applications of the persistent area auras go (RemoveAllAurasOnDeath U l.5427–5434). */
  leaveAreas?: (world: World, unit: Unit) => void;
  /** Filled by areaAura.ts: a dying owner's area aura applications on the others go (its form and the form's passives go at its death). */
  leaveOwnedAreas?: (world: World, unit: Unit, at: number) => void;
  /** Filled by procs.ts: Unit::Kill's KILL proc of the killer (U l.13760–13778; procs.ts procKill, S8a1 Task 11), before the death. */
  procKill?: (world: World, killer: Unit, victim: Unit, at: number) => void;
  /** Filled by cast.ts: a persistent area's PERIODIC_DAMAGE tick on one unit (area.ts tickArea; cast.ts areaDamageTick, S6a Task 7). */
  areaDamageTick?: (world: World, caster: Unit, target: Unit, area: AreaAura, at: number) => void;
  /** Filled by cast.ts: a persistent area's PERIODIC_TRIGGER_SPELL tick on one unit (area.ts tickArea; cast.ts areaTriggerTick; Frost Trap Aura 13810). */
  areaTriggerTick?: (world: World, caster: Unit, target: Unit, area: AreaAura, at: number) => void;
  /** Filled by petAI.ts: PetAI::KilledUnit when a pet or its owner killed the victim (Unit::Kill U l.13832–13840, l.13888–13891; S8a2 Task 6). */
  killedUnit?: (world: World, killer: Unit, victim: Unit) => void;
  /**
   * Filled by auras.ts: applyAura, for a boss script that applies a runner aura (deathwhisper/script.ts applyDominateMind, charmed
   * runners Task 1). A slot, since spells/auras.ts reaches the boss modules (friendly.ts, castable.ts) and a script importing it would
   * close a cycle.
   */
  applyAura?: (world: World, caster: Unit, target: Unit, spell: SpellInfo, at: number, rng: Rng, opts?: { amounts?: Record<number, number> }) => Aura;
  /**
   * Filled by charmAi.ts: a spec form's cast puts the form a charm took back on the caster's sheet (restoreForm; charmed runners Task 4).
   * A slot, since cast.ts sits below character/held.ts (held.ts → swing.ts → cast.ts).
   */
  restoreForm?: (world: World, unit: Unit, form: number, at: number) => void;
  /**
   * Filled by stance.ts: a stance spell (specs.ts STANCE_SPELLS: a druid's forms, a Death Knight's presences) cast in the fight, or 0 for her
   * caster form (a cancelled form: HandleCancelAuraOpcode, spellQueue.ts handleCancelAura), becomes the caster's sheet's (setStance). A slot,
   * since cast.ts sits below character/held.ts.
   */
  setStance?: (world: World, unit: Unit, spell: number, at: number) => void;
  /** Filled by selfRes.ts: the self-resurrection spell a dying player keeps (Player::setDeathState P l.1104–1112), read before the aura removals. */
  selfResAtDeath?: (unit: Unit, at: number) => number | undefined;
  /** Filled by spiritOfRedemption.ts: Unit::Kill's Spirit of Redemption (U l.13786–13823); true when the unit became the spirit, not dead. */
  spiritOfRedemption?: (world: World, unit: Unit, at: number) => boolean;
} = {};

/**
 * The S5 provisions a runner's real proc gives (S7a2 Task 13) [Fable, 6 Dec 2026, Q6]: where defaultProc would cast the trigger
 * (procs.ts, PROC_TRIGGER_SPELL), the raid buffs' cast list is written instead; raidBuffs.ts registers them (Renewed Hope 63944,
 * Inspiration 15359). Ours: the provision model of S5 stands for the aura. The target is the proc's (the healed unit), null for none.
 */
export const provisionHooks = new Map<number, (world: World, holder: Unit, target: Unit | null, at: number) => void>();
/**
 * The kit spells whose cast's buff is a raid provision (Fable's decision on S12a1 Task 10, 6 Dec 2026, route (B): Horn of Winter 57623, the
 * Frost DK): the runner casts the spell (its cost, runic power gain, cooldown, GCD, CAST and FINISH procs: cast.ts launch) and its provision
 * hook (above) writes the buff into the raid's cast lists (raidBuffs.ts) instead of its aura effects. A fixed list, not registered beside the
 * hook: the rotations are checked when their module loads (rotations.ts), which may come before raidBuffs.ts's (17 Dec 2026, after the totems'
 * imports); the hook itself is read at the cast (cast.ts launch), where a missing one is an error.
 */
export const castProvisions: ReadonlySet<number> = new Set([57623]);

/**
 * How an outside hit reached the taken path, beyond its event: `charmedStandIn` marks bots.ts's charmed model's hit (combat.ts strike),
 * whose attacker procs are not raised (procs.ts procModelMelee) [Fable, 6 Dec 2026, S6c1 Q3 answer B]; a charmed runner plays
 * Player::UpdateCharmedAI (charmAi.ts) and never strikes through it. `caster`: a persistent area tick's caster where the module deals the
 * damage as another unit (Coldflame 69146: the Coldflame NPC 36672 casts it, the module deals it as Lord Marrowgar's), whose hit roll
 * it is (combat.ts dealDamage, rolls.ts persistentAreaTickHit); absent: the damage's source. Not in the damage event.
 */
export interface HitOpts { readonly charmedStandIn?: true; readonly caster?: Unit }

/** A creature's white swing as a proc reads it (combat.ts strikeHit; melee.ts SwingResult's fields). */
export interface StrikeHit { readonly outcome: MeleeOutcome; readonly damage: number; readonly blocked: number; readonly fullBlock: boolean; readonly absorbed?: number; readonly immune?: true }

/**
 * The runner's taken path for outside damage and heals (spells/taken.ts moduleDamage, modelHeal), set by runner.ts: combat.ts
 * reaches it without an import cycle. `swing` and `meleeSpell`: a creature's white swing and a module's melee spell at a player
 * (melee.ts creatureSwing and creatureSpellStrike, S2c1 Tasks 6 and 7), for a runner victim and a model one alike.
 */
export const takenHooks: {
  damage?: (world: World, source: Unit, victim: Unit, spell: number, amount: number, extra: DamageExtra, opts?: HitOpts) => void;
  heal?: (world: World, source: Unit, victim: Unit, spell: number, amount: number) => void;
  /**
   * Unit::DealDamage's "owner was attacked" signal (U l.1014–1021: each controlled creature's OwnerAttackedBy(attacker), unless the damage is a
   * DOT or the attacker is the victim), at combat.ts applyDamage; petAI.ts dispatches it to the guardian scripts that build it (ghouls.ts).
   */
  ownerAttackedBy?: (world: World, owner: Unit, attacker: Unit) => void;
  /** A rage user's rage from damage taken (spells/rage.ts takenRage), at combat.ts applyDamage. */
  rage?: (world: World, source: Unit, victim: Unit, damage: number, absorbed: number) => void;
  swing?: (world: World, attacker: Unit, victim: Unit, base: number, at: number) => StrikeHit;
  meleeSpell?: (world: World, attacker: Unit, victim: Unit, base: number, spell: number, at: number) => MeleeOutcome;
  /**
   * A model unit's taken procs (stage S3a2 Task 17, Fable's decision 5, 25 Nov 2026): combat.ts dealDamage's model branch, after the
   * damage (procs.ts procModelVictim). `dealt`: applyDamage's.
   */
  modelVictim?: (world: World, source: Unit, victim: Unit, spell: number, dealt: number, extra: DamageExtra, at: number) => void;
  /**
   * The model's damage after its taken step through absorb.ts absorbDamage (CalcAbsorbResist's absorb and split parts) [Fable, 6 Dec 2026,
   * Q1]: combat.ts dealDamage's model branch, for a model holding a runner's absorb or split (combat.ts holdsAbsorb), before the damage.
   * Returns the model's damage left and the absorbed (the split counted as absorbed).
   */
  modelAbsorb?: (world: World, source: Unit, victim: Unit, damage: number, school: number, spell: number, at: number) => { damage: number; absorbed: number };
  /**
   * A player's school immunity against a hit from outside the runner (immunity.ts isImmuneToOutsideHit; charmed runners Task 11): combat.ts
   * dealDamage and strike ask it first. Without runner.ts no runner aura, so no school immunity, is held.
   */
  immuneOutside?: (world: World, source: Unit, victim: Unit, spell: number, tick: boolean) => boolean;
  /** The same against a model's heal (immunity.ts isImmuneToModelHeal): combat.ts heal. */
  immuneModelHeal?: (world: World, source: Unit, victim: Unit) => boolean;
  /**
   * Unit::IsImmunedToDamage(SpellSchoolMask) of a player for the physical school (immunity.ts isImmuneToPhysical): ThreatReference::
   * ShouldBeSuppressed's first test (TM l.127), a creature's melee school being physical (combat.ts shouldBeSuppressed).
   */
  physicalImmune?: (unit: Unit) => boolean;
} = {};

/** A runner aura (with `since`) came (`applied`) or went on a unit at `at`. */
export type AuraChanged = (world: World, unit: Unit, aura: Aura, applied: boolean, at: number) => void;
/** A held runner aura's stacks changed on a reapply: its amounts before (the new ones are the aura's). */
export type AuraRestacked = (world: World, unit: Unit, aura: Aura, before: Readonly<Record<number, number>>, at: number) => void;
/**
 * Aura::HandleAuraSpecificMods (SAU l.1339–1925) for a runner aura: `apply` at a new application (Unit::_ApplyAura U l.4602, before the
 * aura's effects apply) and at a reapply (`onReapply`: Aura::SetStackAmount SA l.1066–1078, from every ModStackAmount refresh, after the
 * effects' amounts are recalculated); and not `apply` at a removal (Unit::_UnapplyAura U l.4698, after the effects' removal and their
 * AfterEffectRemove hooks; combat.ts removeAuraEntry), with its `mode` (AuraApplication::GetRemoveMode; null for an application still held).
 * `caster` is the aura's (Aura::GetCaster), null when it is gone.
 */
export type AuraSpecificMods = (world: World, caster: Unit | null, holder: Unit, aura: Aura, apply: boolean, onReapply: boolean, at: number, mode: RemoveMode | null) => void;
/**
 * AuraEffect::HandleAuraDummy's apply (SAE l.5192–5420: AURA_EFFECT_HANDLE_REAL, `apply`) of one DUMMY effect of a new runner aura, before its
 * AfterEffectApply hooks (AuraEffect::HandleEffect SAE l.786–801). `caster` is the aura's (GetCaster). spells/auraDummy.ts.
 */
export type AuraDummyApply = (world: World, caster: Unit, holder: Unit, aura: Aura, effect: number, at: number) => void;
const dummyApplyListeners: AuraDummyApply[] = [];
const specificModsListeners: AuraSpecificMods[] = [];
const changedListeners: AuraChanged[] = [];
const restackedListeners: AuraRestacked[] = [];
/**
 * The spell code's handlers that change a unit's numbers when a runner aura (with `since`) comes or goes (AuraApplication's
 * apply and unapply): ApplyAttackTimePercentMod's timer (swing.ts rescaleOnHaste), HandleAuraModStat's stamina (stamina.ts,
 * S2c1 Task 8). `restacked`: a held aura's stacks changed on a reapply, which changes its amounts through
 * AuraEffect::ChangeAmount (SAE l.713–745: the effect's handler unapplied, then applied with the new amount). Listeners rather
 * than imports, so that combat.ts and swing.ts do not import each other; each module registers with `on` / `onRestack`.
 */
/**
 * SpellInfo::IsPositive by spell id (procs.ts isPositiveSpell sets it at its load), late-bound so that a module procs.ts reaches does not
 * import it (polymorph.ts's active transform, 21 Dec 2026).
 */
export const positivity = {
  isPositive(id: number): boolean { throw new Error(`spell ${id}: procs.ts is not loaded, its positivity is unknown`); },
};

export const auraHooks = {
  changed(world: World, unit: Unit, aura: Aura, applied: boolean, at: number): void { for (const l of changedListeners) l(world, unit, aura, applied, at); },
  restacked(world: World, unit: Unit, aura: Aura, before: Readonly<Record<number, number>>, at: number): void { for (const l of restackedListeners) l(world, unit, aura, before, at); },
  on(listener: AuraChanged): void { if (!changedListeners.includes(listener)) changedListeners.push(listener); },
  onRestack(listener: AuraRestacked): void { if (!restackedListeners.includes(listener)) restackedListeners.push(listener); },
  specificMods(world: World, caster: Unit | null, holder: Unit, aura: Aura, apply: boolean, onReapply: boolean, at: number, mode: RemoveMode | null = null): void {
    for (const l of specificModsListeners) l(world, caster, holder, aura, apply, onReapply, at, mode);
  },
  onSpecificMods(listener: AuraSpecificMods): void { if (!specificModsListeners.includes(listener)) specificModsListeners.push(listener); },
  dummyApplied(world: World, caster: Unit, holder: Unit, aura: Aura, effect: number, at: number): void { for (const l of dummyApplyListeners) l(world, caster, holder, aura, effect, at); },
  onDummyApply(listener: AuraDummyApply): void { if (!dummyApplyListeners.includes(listener)) dummyApplyListeners.push(listener); },
};
