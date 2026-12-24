// AzerothCore's aura stacking (stage S5a1, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "Stack rules"): the spell groups
// and their rules (SpellMgr SM l.728–868, l.1712–1968), the same-effect totals (Unit::GetTotalAuraModifier U l.5998–6024,
// GetTotalAuraMultiplier l.6026–6051, GetHighestExclusiveSameEffectSpellGroupValue l.4333–4355), Aura::CanStackWith (SA l.2061–2214) and
// Unit::IsHighestExclusiveAuraEffect (U l.4367–4411). The rules: 0 default, 1 exclusive, 2 exclusive from the same caster, 3 exclusive
// same effect (both stay, the highest amount counts), 4 exclusive highest (SMH l.360–368).

import { firstRankOf, recordOf, spellGroupData, type EffectData } from "./data.ts";
import { SPELL_SPECIFIC, exclusiveBySpecific, exclusiveBySpecificPerCaster, spellSpecificOf } from "./spellSpecific.ts";

export const STACK_RULE = { DEFAULT: 0, EXCLUSIVE: 1, EXCLUSIVE_FROM_SAME_CASTER: 2, EXCLUSIVE_SAME_EFFECT: 3, EXCLUSIVE_HIGHEST: 4 } as const;

const G = spellGroupData();

/** GetSetOfSpellsInSpellGroup (SM l.750–774): a group's spells with its nested groups', each group once. */
export function spellsInGroup(group: number, used: Set<number> = new Set()): Set<number> {
  const out = new Set<number>();
  if (used.has(group)) return out;
  used.add(group);
  for (const x of G.groups[group] ?? []) if (x < 0) for (const s of spellsInGroup(-x, used)) out.add(s); else out.add(x);
  return out;
}

/**
 * mSpellSpellGroup (LoadSpellGroups SM l.1777–1787): the groups of each listed spell (first ranks). It is an unordered_multimap (SMH
 * l.353) filled in ascending group order from a std::set; equal keys iterate in reverse insertion order under libstdc++, so a spell's
 * groups come descending. [I] That order is Fable's reading of libstdc++ (5 Dec 2026), not checked against the compiled server; only
 * AddSameEffectStackRuleSpellGroups' choice (sameEffectGroup) depends on it.
 */
const BY_SPELL: ReadonlyMap<number, readonly number[]> = (() => {
  const m = new Map<number, number[]>();
  for (const g of Object.keys(G.groups).map(Number).sort((a, b) => b - a)) for (const s of spellsInGroup(g)) { const l = m.get(s) ?? []; l.push(g); m.set(s, l); }
  return m;
})();

/** A spell's groups by its first rank (GetSpellSpellGroupMapBounds SM l.728–732 takes GetFirstSpellInChain), in the map's order (descending). */
export const groupsOf = (spell: number): readonly number[] => BY_SPELL.get(firstRankOf(spell)) ?? [];
/** IsSpellMemberOfSpellGroup (SM l.734–743): through GetSpellSpellGroupMapBounds, so by the spell's first rank. */
export const isMember = (spell: number, group: number): boolean => groupsOf(spell).includes(group);
/** IsSpellMemberOfSpellGroup of a spell already at its first rank (GetFirstSpellInChain gives it back; it need not be exported). */
const firstIsMember = (first: number, group: number): boolean => (BY_SPELL.get(first) ?? []).includes(group);
/** GetSpellGroupStackRule (SM l.870–876): 0 without a row. */
export const groupRule = (group: number): number => G.rules[group] ?? STACK_RULE.DEFAULT;

/** CheckSpellGroupStackRules (SM l.823–868): the groups both first ranks share, less those a nested group of both overrides; the first rule set. */
export function checkSpellGroupStackRules(a: number, b: number): number {
  const id1 = firstRankOf(a), id2 = firstRankOf(b);
  const common: number[] = [];
  for (const g of BY_SPELL.get(id1) ?? []) {
    if (!firstIsMember(id2, g)) continue;
    const nested = (G.groups[g] ?? []).filter((x) => x < 0).map((x) => -x);
    if (nested.some((n) => firstIsMember(id1, n) && firstIsMember(id2, n))) continue;
    common.push(g);
  }
  for (const g of common.sort((x, y) => x - y)) { const rule = groupRule(g); if (rule) return rule; }
  return STACK_RULE.DEFAULT;
}

/**
 * AddSameEffectStackRuleSpellGroups' group choice (SM l.776–804): among the spell's groups (first rank, in the map's order) with rule 3
 * whose aura types hold `aura`, the first where another spell shares (aura, misc) (mSpellSameEffectSharedMisc), else the first; null
 * outside any. A group whose aura-type guess ties (SM l.1890–1899) is resolved under each of its candidates: one answer for all of them is
 * the answer (Faerie Fire's 1016: 101 resolves to 1019, 186 to 1051, whichever 1016 counts as [Fable, 5 Dec 2026]); two answers throw.
 */
export function sameEffectGroup(spell: number, aura: number, misc: number): number | null {
  const groups = groupsOf(spell);
  const tied = groups.filter((g) => G.ties[g] !== undefined);
  // Every assignment of a candidate aura type to each tied group.
  let assignments: Map<number, number>[] = [new Map()];
  for (const g of tied) assignments = assignments.flatMap((a) => Object.keys(G.ties[g]!).map((w) => new Map([...a, [g, Number(w)]])));
  const answers = new Set(assignments.map((a) => {
    let group: number | null = null;
    for (const g of groups) {
      const winner = a.get(g);
      const auras = winner === undefined ? G.sameEffect[g] ?? [] : HASTE_FIRST === winner ? HASTE_SUBGROUP : [winner];
      if (!auras.includes(aura)) continue;
      group ??= g;
      const shared = winner === undefined ? G.sharedMisc[g] ?? [] : G.ties[g]![winner]!;
      if (shared.some(([x, m]) => x === aura && m === misc)) return g;
    }
    return group;
  }));
  if (answers.size !== 1) throw new Error(`spell ${spell}: same-effect groups ${tied.join(", ")} tie (SM l.1890–1899) and give aura ${aura} the groups ${[...answers].join(", ")}: not built`);
  return [...answers][0]!;
}
/** The haste subgroup (SM l.1857–1885): a guess of MOD_MELEE_HASTE gives all three. */
const HASTE_FIRST = 138, HASTE_SUBGROUP: readonly number[] = [138, 192, 140];

/** One aura for the stacking tests: its spell, its caster (unit id, or −1 for a fixed share), whether it is an area aura's (Aura::IsArea). */
export interface StackAura { spell: number; caster: number; area: boolean }

const PASSIVE = 0x40;                                  // SPELL_ATTR0_PASSIVE (SD l.376)
const CHANNELED = 0x4 | 0x40;                          // SPELL_ATTR1_IS_CHANNELED, _IS_SELF_CHANNELED (IsChanneled, SI l.1301–1304)
const DOT_STACKING_RULE = 0x80;                        // SPELL_ATTR3_DOT_STACKING_RULE (SD l.488)
const CONTROL_VEHICLE = 236;                           // SAD l.299
/**
 * SA l.2131–2153: periodic aura types of different casters stack unless either effect targets an area: PERIODIC_DAMAGE 3, PERIODIC_DUMMY
 * 226, PERIODIC_HEAL 8, PERIODIC_TRIGGER_SPELL 23, PERIODIC_ENERGIZE 24, PERIODIC_MANA_LEECH 64, PERIODIC_LEECH 53, POWER_BURN 162,
 * OBS_MOD_POWER 21, OBS_MOD_HEALTH 20, PERIODIC_TRIGGER_SPELL_WITH_VALUE 227 (SAD).
 */
const PERIODIC_STACKING: ReadonlySet<number> = new Set([3, 226, 8, 23, 24, 64, 53, 162, 21, 20, 227]);
/**
 * SpellImplicitTargetInfo::IsArea (SI l.65–68): the targets whose selection category is AREA or CONE in the target table (SI l.211–330):
 * 7, 8, 15, 16, 20, 24, 30, 31, 33, 34, 37, 51, 52, 54, 56, 59, 60, 61, 93, 104, 108.
 */
const AREA_TARGETS: ReadonlySet<number> = new Set([7, 8, 15, 16, 20, 24, 30, 31, 33, 34, 37, 51, 52, 54, 56, 59, 60, 61, 93, 104, 108]);
const recordFor = (id: number) => { const r = recordOf(id); if (!r) throw new Error(`spell ${id}: no record for the stacking rules (tools/character-data.ts)`); return r; };
/** IsRankOf (SI l.3006–3009): the same first rank. */
const isRankOf = (a: number, b: number): boolean => firstRankOf(a) === firstRankOf(b);
const specificOf = (id: number) => { const r = recordFor(id); return spellSpecificOf({ id, firstRank: firstRankOf(id), family: r.family, familyFlags: r.familyFlags, dispel: r.dispel ?? 0, auraInterruptFlags: r.auraInterruptFlags ?? 0, attributesEx: r.attributesEx, effects: r.effects }); };
/** SpellEffectInfo::IsTargetingArea (SI l.373–376) of a spell's effect i; an index without an effect targets nothing. */
const targetsArea = (effects: readonly EffectData[], i: number): boolean => { const e = effects.find((x) => x.i === i); return !!e && (AREA_TARGETS.has(e.target) || AREA_TARGETS.has(e.targetB)); };

/**
 * Aura::CanStackWith (SA l.2061–2213) of `next` arriving where `existing` is held. A dynamic-object aura (l.2071–2078) is not passed; a cast
 * item is not passed (none of the raid's buffs has one, l.2081–2087, l.2205–2207); two vehicle auras are not built (an error).
 */
export function canStackWith(next: StackAura, existing: StackAura): boolean {
  // A pure function of the spells, whether the casters are the same, and the area flags (the fixed data): kept.
  let row = STACK_MEMO.get(next.spell);
  if (!row) STACK_MEMO.set(next.spell, (row = new Map()));
  const key = existing.spell * 4 + (next.caster === existing.caster ? 2 : 0) + (next.area ? 1 : 0);
  let hit = row.get(key);
  if (hit === undefined) { hit = canStackWithUncached(next, existing); row.set(key, hit); }
  return hit;
}
const STACK_MEMO = new Map<number, Map<number, boolean>>();
function canStackWithUncached(next: StackAura, existing: StackAura): boolean {
  const a = recordFor(next.spell), b = recordFor(existing.spell);
  const sameCaster = next.caster === existing.caster;
  if ((a.attributes & PASSIVE) && sameCaster && isRankOf(next.spell, existing.spell)) return false;            // SA l.2080–2088
  for (let i = 0; i < 3; i++)                                                                                   // SA l.2090–2096
    if (b.effects.find((e) => e.i === i)?.trigger === next.spell || a.effects.find((e) => e.i === i)?.trigger === existing.spell) return true;
  const sa = specificOf(next.spell), sb = specificOf(existing.spell);
  if (exclusiveBySpecific(sa, sb) || (sameCaster && exclusiveBySpecificPerCaster(sa, sb))) return false;         // SA l.2098–2101
  switch (checkSpellGroupStackRules(next.spell, existing.spell)) {                                               // SA l.2103–2117
    case STACK_RULE.EXCLUSIVE: case STACK_RULE.EXCLUSIVE_HIGHEST: return false;
    case STACK_RULE.EXCLUSIVE_FROM_SAME_CASTER: if (sameCaster) return false; break;
  }
  if (a.family !== b.family) return true;                                                                       // SA l.2119–2120
  if (!sameCaster) {
    if (((b.attributesEx[0] ?? 0) & CHANNELED) !== 0) return true;                                              // SA l.2124–2126
    if (((a.attributesEx[2] ?? 0) & DOT_STACKING_RULE) !== 0) return true;                                       // SA l.2128–2129
    for (const e of a.effects) if (PERIODIC_STACKING.has(e.aura)) {                                             // SA l.2131–2153
      if (targetsArea(a.effects, e.i) || targetsArea(b.effects, e.i)) continue;
      return true;
    }
  }
  if (a.effects.some((e) => e.aura === CONTROL_VEHICLE) && b.effects.some((e) => e.aura === CONTROL_VEHICLE))   // SA l.2158–2190
    throw new Error(`auras ${next.spell} and ${existing.spell}: CONTROL_VEHICLE stacking (SA l.2158–2190) is not built`);
  // SA l.2192–2211: the same rank chain, except a hunter spell with family flags word 1 0x80000000.
  if (isRankOf(next.spell, existing.spell) && !(a.family === 9 && (a.familyFlags[1] & 0x80000000) !== 0)) {
    if (!sameCaster && sa === SPELL_SPECIFIC.AURA) return true;                                                 // SA l.2195–2199
    if (((a.attributes & PASSIVE) || next.spell === 40075) && !next.area) return true; // IsMultiSlotAura (SI l.1252–1255) and not IsArea, l.2201–2203
    return false;                                                                                               // SA l.2209–2210
  }
  return true;
}

/** One effect for IsHighestExclusiveAuraEffect: its spell, the effect's amount, the aura's effect mask, GetMaxDuration (−1 infinite). */
export interface ExclusiveEffect { spell: number; amount: number; mask: number; maxDuration: number }

/**
 * IsHighestExclusiveAuraEffect (U l.4367–4411) of `next` against one held effect in a rule-4 group: "remove" (the held one goes: diff > 0),
 * "refuse" (the new one is not applied: diff < 0), "keep" (neither, diff 0).
 */
export function highestExclusive(next: ExclusiveEffect, held: ExclusiveEffect): "remove" | "refuse" | "keep" {
  let diff = Math.abs(next.amount) - Math.abs(held.amount);
  if (!diff) for (let i = 0; i < 3; i++) diff += ((next.mask >> i) & 1) - ((held.mask >> i) & 1);
  if (!diff && firstRankOf(next.spell) !== firstRankOf(held.spell)) {
    if (next.maxDuration === -1 && held.maxDuration !== -1) diff = 1;
    else if (next.maxDuration !== -1 && held.maxDuration === -1) diff = -1;
    else diff = next.maxDuration - held.maxDuration;
  }
  return diff > 0 ? "remove" : diff < 0 ? "refuse" : "keep";
}

/** One effect for the totals: its spell (the group lookup's), aura type, misc value and amount. */
export interface GroupedEffect { spell: number; aura: number; misc: number; amount: number }

/** sameEffectGroup by (spell, aura, misc), kept: a pure function of the fixed data, read on every aura sum of the runner. */
const GROUP_MEMO = new Map<number, Map<number, Map<number, number | null>>>();
function groupOfEffect(e: GroupedEffect): number | null {
  let bySpell = GROUP_MEMO.get(e.spell);
  if (!bySpell) GROUP_MEMO.set(e.spell, (bySpell = new Map()));
  let byAura = bySpell.get(e.aura);
  if (!byAura) bySpell.set(e.aura, (byAura = new Map()));
  let g = byAura.get(e.misc);
  if (g === undefined) { g = sameEffectGroup(e.spell, e.aura, e.misc); byAura.set(e.misc, g); }
  return g;
}

/**
 * AddSameEffectStackRuleSpellGroups' accumulation (SM l.806–818): per group the largest amount by absolute value, the first on a tie;
 * the ungrouped effects go to `each` in their order. The groups come back ascending (std::map<SpellGroup, int32>, U l.6003, l.6032).
 */
const NO_GROUPS: readonly number[] = Object.freeze([]);
function splitGroups(effects: readonly GroupedEffect[], each: (amount: number) => void): readonly number[] {
  let best: Map<number, number> | undefined;
  for (const e of effects) {
    const g = groupOfEffect(e);
    if (g === null) { each(e.amount); continue; }
    best ??= new Map();
    const cur = best.get(g);
    if (cur === undefined || Math.abs(cur) < Math.abs(e.amount)) best.set(g, e.amount);
  }
  return best ? [...best].sort((x, y) => x[0] - y[0]).map(([, a]) => a) : NO_GROUPS;
}

/** GetTotalAuraModifier (U l.5998–6024): the ungrouped amounts, plus each same-effect group's largest by absolute value (the first on a tie). */
export function totalModifier(effects: readonly GroupedEffect[]): number {
  let sum = 0;
  for (const a of splitGroups(effects, (x) => { sum += x; })) sum += a;
  return sum;
}

/** GetTotalAuraMultiplier (U l.6026–6051) with the caller's AddPct (the runner's float addPct, the sheet's doubles), from `start`. */
export function totalMultiplier(effects: readonly GroupedEffect[], addPct: (m: number, pct: number) => number, start = 1): number {
  let m = start;
  for (const a of splitGroups(effects, (x) => { m = addPct(m, x); })) m = addPct(m, a);
  return m;
}

/**
 * GetHighestExclusiveSameEffectSpellGroupValue (U l.4333–4355) for one effect against the others held: in each of the effect's rule-3
 * groups (its first rank's, l.4336), the largest amount by absolute value among the other effects of that aura type (and misc, for
 * MOD_STAT: checkMiscValue, SAE l.4237) that are members (U l.4345). HandleAuraModStat, HandleModCastingSpeed, HandleModCombatSpeedPct
 * and HandleModMeleeSpeedPct (SAE l.4237, 4784, 4812, 4847) add only what exceeds it.
 *
 * U l.4345 passes the other aura's own id to IsSpellMemberOfSpellGroup, but that goes through GetSpellSpellGroupMapBounds, which takes
 * GetFirstSpellInChain (SM l.728–743): a higher rank of a member is found, as in CheckSpellGroupStackRules. (The plan's "own-id quirk",
 * S5a1–S5a2 plan finding 2, does not hold; S5a2 Task 6 reports it.) "Itself" is skipped by spell, aura and misc: AzerothCore compares the
 * AuraEffect pointer; no provider spell has two effects of one aura type and misc (Task 6 Step 1's script). `byIdentity`: itself by the
 * object, as the pointer compare, for held auras where one spell comes from several casters (two DKs' Frost Fever: the second is another
 * AuraEffect and counts; charmed runners Task 7).
 */
export function handlerGroupValue(effect: { spell: number; aura: number; misc: number }, others: readonly GroupedEffect[], checkMisc = false, byIdentity = false): number {
  let val = 0;
  for (const g of groupsOf(effect.spell)) {
    if (groupRule(g) !== STACK_RULE.EXCLUSIVE_SAME_EFFECT) continue;
    for (const o of others) {
      if (byIdentity ? o === effect : o.spell === effect.spell && o.aura === effect.aura && o.misc === effect.misc) continue;
      if (o.aura !== effect.aura || (checkMisc && o.misc !== effect.misc) || !isMember(o.spell, g)) continue;
      if (Math.abs(val) < Math.abs(o.amount)) val = o.amount;
    }
  }
  return val;
}

/**
 * The effects a group-value handler leaves applied, the auras arriving in the list's order (HandleModCastingSpeed SAE l.4770–4792 for
 * MOD_CASTING_SPEED_NOT_STACK 65 and HASTE_SPELLS 216; HandleModCombatSpeedPct l.4806–4828 for MELEE_SLOW 193; HandleModMeleeSpeedPct
 * l.4840–4857 for MOD_MELEE_HASTE 138; HandleAuraModStat l.4237 by stat): one whose group value (handlerGroupValue over all those before
 * it, held or not, as GetAuraEffectsByType reads every aura of the type) is at least its amount by absolute value adds nothing; else the
 * group value's share is taken off (the applied effect of that amount leaves the list) and its own is added. `checkMisc` for MOD_STAT;
 * `byIdentity` as handlerGroupValue's.
 */
export function handlerApplied<T extends GroupedEffect>(effects: readonly T[], checkMisc = false, byIdentity = false): T[] {
  const applied: T[] = [];
  effects.forEach((e, n) => {
    const v = handlerGroupValue(e, effects.slice(0, n), checkMisc, byIdentity);
    if (v !== 0 && Math.abs(v) >= Math.abs(e.amount)) return;
    if (v !== 0) {
      const shares = (x: T) => groupsOf(e.spell).some((g) => groupRule(g) === STACK_RULE.EXCLUSIVE_SAME_EFFECT && isMember(x.spell, g));
      const k = applied.findIndex((x) => x.amount === v && x.aura === e.aura && (!checkMisc || x.misc === e.misc) && shares(x));
      if (k >= 0) applied.splice(k, 1);
    }
    applied.push(e);
  });
  return applied;
}
