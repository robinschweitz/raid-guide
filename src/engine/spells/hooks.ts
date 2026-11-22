// The tables AzerothCore's spell and aura scripts fill (stage S1b), by their spell_script_names name, as
// SpellScriptLoader registers them (MAGE l.1641–1686). A table rather than imports, because the scripts use the
// runner's functions and combat.ts reads the removal hooks (as src/engine/hooks.ts does for the boss modules).

import type { Aura, Unit, World } from "../types.ts";
import type { SpellInfo, SpellRecord } from "./data.ts";
import type { ProcEvent } from "./procs.ts";

/** AuraRemoveMode (SAD l.389–397); AURA_REMOVE_NONE is an aura still held. */
export type RemoveMode = "default" | "cancel" | "enemySpell" | "expire" | "death";
/** AfterEffectRemove (AURA_EFFECT_HANDLE_REAL) of one effect: the holder, the aura, the mode, the exact ms. */
export type RemoveHook = (world: World, holder: Unit, aura: Aura, mode: RemoveMode, at: number) => void;

/** What a proc script sees (an AuraScript's GetTarget, GetSpellInfo, aurEff->GetAmount, ProcEventInfo). */
export interface ProcCall {
  world: World;
  /** The aura's holder (GetTarget). */
  holder: Unit;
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
  /** OnProc: the whole aura, before its effects (Aura::TriggerProcOnEvent SA l.2439). */
  proc?(c: ProcCall): "prevent" | void;
  /** OnEffectProc by effect index (AuraEffect::HandleProc SAE l.1310–1312). */
  effectProc?: Record<number, (c: ProcCall) => "prevent" | void>;
  /** AfterEffectRemove by effect index (Aura::CallScriptAfterEffectRemoveHandlers SA l.2594–2606). */
  afterRemove?: Record<number, RemoveHook>;
  /** The spells its hooks cast (scripts/casts.ts SCRIPT_CASTS): enableCaster checks them; any other cast is an error. */
  casts: readonly number[];
}

/** A SpellScript's hooks: OnEffectHitTarget by effect index, with the effect's value; "prevent" is PreventHitDefaultEffect. */
export interface SpellScript {
  effectHitTarget?: Record<number, (world: World, caster: Unit, target: Unit, spell: SpellInfo, value: number, at: number) => "prevent" | void>;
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
export const castHooks: { cancel?: (world: World, unit: Unit, at: number) => void } = {};
