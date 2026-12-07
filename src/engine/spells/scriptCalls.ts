// A spell's SpellScripts, all of them [Fable, 7 Dec 2026, Hand of Protection; the aura scripts' rule of S12a1, procs.ts runProcScripts]:
// spell_script_names is a multimap (ObjectMgr.cpp l.6400–6404, _spellScriptsStore), and Spell::LoadScripts keeps every script of the spell (Hand of Protection
// 10278: spell_pal_hand_of_protection and spell_pal_immunities). The cast path asks for them through one lookup (spellScriptsOf) and one
// helper per way of calling a hook kind:
// - eachScript: every script's hook of the kind, in turn (Spell::CallScript*Handlers loop over m_loadedScripts and call each);
// - oneScript: a hook whose value replaces the cast's (the hit damage, the crit, a heal's value, an area list): two scripts with one are an
//   error until such a pair is met, rather than a silent order;
// - scriptCheckCast: every script's OnCheckCast, the first result that is not OK returned (CallScriptCheckCastHandlers S l.8973–8990 calls
//   each and keeps the first failure), so a later check still runs and still draws.
// The order is spell_script_names' as exported [I]: the server loads one spell's scripts from an unordered query. Two hooks of one kind that
// both draw from a random stream are an error for the same reason.

import type { Unit, World } from "../types.ts";
import { scriptNamesOf, type SpellInfo } from "./data.ts";
import { inScript, requireScript, spellScripts, type SpellScript } from "./hooks.ts";
import type { CastRefusal } from "./castable.ts";

export interface NamedSpellScript { name: string; script: SpellScript }

/**
 * Every SpellScript of the spell, in spell_script_names' export order [I]. Every name must be built (requireScript), an AuraScript too; an
 * AuraScript name has no SpellScript hooks and is left out.
 */
export function spellScriptsOf(spell: SpellInfo): NamedSpellScript[] {
  const out: NamedSpellScript[] = [];
  for (const name of scriptNamesOf(spell.id)) {
    requireScript("spell", spell.id, name);
    const script = spellScripts[name];
    if (script) out.push({ name, script });
  }
  return out;
}

/** The random streams a hook can draw from: the world's and every unit's (one made on first use counts as a draw). */
const streams = (world: World): string => [world.rng, ...world.units.map((u) => u.rng)].map((r) => (r ? `${r.s}:${r.script?.length ?? ""}` : "-")).join(",");

/**
 * Every script's hook of one kind (`kind` names it in an error), called in turn inside its own script (inScript: its casts must be declared);
 * the outputs in that order. Two of them that draw from a random stream are an error [I].
 */
export function eachScript<H, R>(world: World, spell: SpellInfo, kind: string, pick: (s: SpellScript) => H | undefined, call: (hook: H) => R): R[] {
  const hooks = spellScriptsOf(spell).flatMap(({ name, script }) => { const h = pick(script); return h ? [{ name, h }] : []; });
  const outs: R[] = [];
  let drew = 0;
  for (const { name, h } of hooks) {
    const before = hooks.length > 1 ? streams(world) : "";
    outs.push(inScript(name, () => call(h)));
    if (hooks.length > 1 && streams(world) !== before) drew++;
  }
  if (drew > 1) throw new Error(`spell ${spell.id}: two of its scripts draw in ${kind} (${hooks.map((x) => x.name).join(", ")}); the order of one spell's scripts (an unordered query on the server) is not built [I]`);
  return outs;
}

/** Whether any script of the spell has a hook of the kind. */
export function anyScript(spell: SpellInfo, pick: (s: SpellScript) => unknown): boolean {
  return spellScriptsOf(spell).some(({ script }) => pick(script) !== undefined);
}

/**
 * The one script's hook of a kind whose result replaces a value of the cast (SetHitDamage, the crit, SetEffectValue, SetHitHeal, an area
 * list): two scripts with one are an error [I], the order of their replacements not being the server's to rely on.
 */
export function oneScript<H>(spell: SpellInfo, kind: string, pick: (s: SpellScript) => H | undefined): { name: string; hook: H } | undefined {
  const found = spellScriptsOf(spell).flatMap(({ name, script }) => { const hook = pick(script); return hook !== undefined ? [{ name, hook }] : []; });
  if (found.length > 1) throw new Error(`spell ${spell.id}: two of its scripts replace the same value in ${kind} (${found.map((x) => x.name).join(", ")}); the order of one spell's scripts (an unordered query on the server) is not built [I]`);
  return found[0];
}

/**
 * Spell::CallScriptCheckCastHandlers (S l.8973–8990): every script's OnCheckCast in turn; the first result that is not SPELL_CAST_OK is the
 * cast's (`retVal` is set only while it is still OK), the later checks still called. The refusal word and, when the script names it, the
 * SpellCastResult (SpellScript.checkCastResults, ScriptRefusal); null when all passed.
 */
export function scriptCheckCast(world: World, caster: Unit, explicit: Unit | null, spell: SpellInfo): { refusal: CastRefusal; result?: string } | null {
  let first: { refusal: CastRefusal; result?: string } | null = null;
  eachScript(world, spell, "OnCheckCast", (s) => (s.checkCast ? s : undefined), (s) => {
    const r = s.checkCast!(world, caster, explicit, spell);
    if (r && !first) {
      if (typeof r !== "string") first = r;
      else { const result = s.checkCastResults?.[r]; first = result !== undefined ? { refusal: r, result } : { refusal: r }; }
    }
  });
  return first;
}
