// The Death Knight's runes and runic power (stage S2a1, docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Runes and
// runic power"), after Player.cpp (P), PlayerUpdates.cpp (PU) and Spell.cpp (S). Times are exact ms: the server counts the
// runes down per player update (PU l.312–316, P l.1815–1833), so a rune here can be ready up to one server tick sooner
// than there; S2b's capture compares within that tolerance. The script that converts runes (Death Rune Mastery, Reaping,
// Blood of the North: spell_dk_death_rune DK l.2652–2723, scripts/deathknight.ts) uses convertRune, removeRunesByAura and
// runeJustUsed.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { EFFECT, POWER, type SpellInfo } from "./data.ts";
import { applyModF, auraEffectsOf, auraProductF, auraSum, OP, type CastContext } from "./mods.ts";
import type { CasterState } from "./state.ts";

const f = Math.fround;

/** RuneType (Player.h l.394–401). */
export const RUNE = { BLOOD: 0, UNHOLY: 1, FROST: 2, DEATH: 3 } as const;
export type RuneType = (typeof RUNE)[keyof typeof RUNE];
/** RuneCooldowns (Player.h l.387–392). */
export const RUNE_BASE_COOLDOWN = 10000, RUNE_GRACE_PERIOD = 2500, RUNE_MISS_COOLDOWN = 1500;
/** MAX_RUNES and runeSlotTypes (P l.13819–13827). */
const SLOT_TYPES: readonly RuneType[] = [RUNE.BLOOD, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST];
/** SPELL_AURA_MOD_POWER_REGEN 85, _INTERRUPT_REGEN 94, _MOD_POWER_REGEN_PERCENT 110, _PREVENT_REGENERATE_POWER 294 (SAD l.148, 157, 173, 357). */
const MOD_POWER_REGEN = 85, INTERRUPT_REGEN = 94, MOD_POWER_REGEN_PERCENT = 110, PREVENT_REGENERATE_POWER = 294;
/** RATE_POWER_RUNICPOWER_INCOME and _LOSS (worldserver.conf Rate.RunicPower.Income/Loss), 1 by default. */
const RP_INCOME = 1, RP_LOSS = 1;

/** RuneInfo (Player.h l.403–410), with the times exact. */
export interface Rune {
  base: RuneType;
  type: RuneType;
  /** When its cooldown ends (GetRuneCooldown 0 from then on). */
  readyAt: number;
  /** RuneInfo::GracePeriod as it stood at the last use (frozen while the rune cools down). */
  grace: number;
  /**
   * Whether it is on, or came off, a cooldown since its use: only a rune that comes off a cooldown in combat starts a grace
   * (P l.1823–1824). Leaving the fight clears it on a ready rune only (exitCombat).
   */
  cycled: boolean;
  /** RuneInfo::ConvertAura: the converting aura (mods.ts auraKey or passiveKey), whether it is passive, and whether it is SPELL_AURA_CONVERT_RUNE. */
  convertedBy: { key: string; passive: boolean; convertRune: boolean } | null;
}
/** Runes (Player.h l.412–425): the six slots and the last rune type used. */
export interface RuneState { runes: Rune[]; lastUsed: RuneType }

/** Player::InitRunes (P l.13829–13851): every slot its base type, ready, no grace, no converter. */
export function initRunes(at: number): RuneState {
  return { runes: SLOT_TYPES.map((t) => ({ base: t, type: t, readyAt: at, grace: 0, cycled: false, convertedBy: null })), lastUsed: RUNE.BLOOD };
}

/** Runes::runeState (Player.h l.412–424, kept by SetRuneCooldown): bit i for a slot whose cooldown is over at `at`. */
export function runesState(state: RuneState, at: number): number {
  let mask = 0;
  state.runes.forEach((r, i) => { if (r.readyAt <= at) mask |= 1 << i; });
  return mask;
}

/**
 * Unit::SetPower for runic power (U l.12105–12131). Without `fromRegenerate` a value equal to the current one does nothing
 * (l.12107–12108; the check comes before the clamp); the value is clamped to the maximum (l.12110–12112); with
 * `withPowerUpdate` SMSG_POWER_UPDATE follows (l.12123–12130), the `powerUpdate` event. ModifyPower (U l.10841–10868) sends
 * it by default; EnergizeBySpell does not (U l.8198: ModifyPower(…, false)); the regeneration sends even an unchanged value
 * (P l.2019–2020: SetPower(power, curValue, true, true) at the 2 s tick). A negative value (a uint32 in AzerothCore, which
 * ModifyPower never passes, l.10849–10853) is an error.
 */
export function setRunicPower(world: World, unit: Unit, value: number, withPowerUpdate = true, fromRegenerate = false, power: number = POWER.RUNIC_POWER): void {
  if (!(value >= 0) || !Number.isInteger(value)) throw new Error(`${unit.name}: power ${power} at ${value} is not a uint32`);
  if (!fromRegenerate && (unit.power ?? 0) === value) return;
  const v = Math.min(value, unit.maxPower ?? 0);
  unit.power = v;
  if (withPowerUpdate) emit(world, { e: "powerUpdate", unit: unit.id, power, value: v });
}

/**
 * Unit::ModifyPower for runic power (U l.10841–10868): a change of 0 does nothing; at most the maximum, at least 0; at the
 * maximum already a gain sets nothing (l.10862); the value through SetPower with its SMSG_POWER_UPDATE unless
 * `withPowerUpdate` is false.
 */
export function modifyRunicPower(world: World, unit: Unit, delta: number, withPowerUpdate = true, power: number = POWER.RUNIC_POWER): void {
  if (delta === 0) return;
  const current = unit.power ?? 0, max = unit.maxPower ?? 0, value = current + delta;
  if (value <= 0) setRunicPower(world, unit, 0, withPowerUpdate, false, power);
  else if (value < max) setRunicPower(world, unit, value, withPowerUpdate, false, power);
  else if (current !== max) setRunicPower(world, unit, max, withPowerUpdate, false, power);
}

/**
 * Whether the cast's SMSG_SPELL_GO carries CAST_FLAG_RUNE_LIST (S l.5006–5015): a player Death Knight's spell with a
 * RuneCostID and PowerType POWER_RUNE, or any spell with SPELL_EFFECT_ACTIVATE_RUNE. Its writer (S l.5055–5076) needs the
 * caster's runes (Player::m_runes): another player's ACTIVATE_RUNE spell is an error.
 */
export function sendsRuneList(unit: Unit, spell: SpellInfo, runes: RuneState | null | undefined): boolean {
  if (unit.kind !== "player") return false;
  const dk = unit.cls === "deathknight" && !!runes;
  const flag = (dk && spell.cast.runeCost !== undefined && spell.cast.powerType === POWER.RUNE) || spell.effects.some((e) => e.effect === EFFECT.ACTIVATE_RUNE);
  if (flag && !dk) throw new Error(`spell ${spell.id}: the rune list of ${unit.name}, who has no runes, is not built`);
  return flag;
}

/**
 * SMSG_SPELL_GO's rune list (S l.5055–5076), the `runes` event: `before` is Spell::m_runesState (0 from the constructor,
 * S l.707; set by TakeRunePower S l.5678 and by each EffectActivateRune at launch SE l.6106: CastContext.runesState), `after`
 * GetRunesState() now; then for each slot in index order ready before and cooling now, uint8((baseCd − float(cooldown)) /
 * baseCd × 255) in float with baseCd = float(GetRuneBaseCooldown(i, true)): no grace (baseCooldown with grace 0), with the
 * regen-percent auras. The cast to uint8 truncates (the value lies in 0–255; outside it is an error).
 */
export function emitRuneList(world: World, unit: Unit, runes: RuneState, spell: SpellInfo, before: number, at: number): void {
  const after = runesState(runes, at);
  const passed: { rune: number; value: number }[] = [];
  runes.runes.forEach((r, i) => {
    if (!(before & (1 << i)) || after & (1 << i)) return;
    const base = f(baseCooldown(unit, r, 0));
    const value = Math.trunc(f(f(f(base - f(r.readyAt - at)) / base) * 255));
    if (value < 0 || value > 255) throw new Error(`spell ${spell.id}: rune ${i}'s passed share ${value} is outside a uint8`);
    passed.push({ rune: i, value });
  });
  emit(world, { e: "runes", unit: unit.id, spell: spell.id, before, after, passed });
}

/** Whether the unit is in combat at `at`: the fight's (world.combatStart). AzerothCore's Unit::IsInCombat is the unit's own; the engine keeps one fight (open point). */
export const inCombatAt = (world: World, at: number): boolean => world.combatStart !== null && world.combatStart <= at;

/**
 * RuneInfo::GracePeriod at `at` (P l.1815–1833): while the rune cools down, the value it had at its use; once ready, 1 at the
 * ms it came off its cooldown in combat (m_regenTimer − cd + 1), else its old value, growing with the time passed while
 * above 0, up to RUNE_GRACE_PERIOD.
 */
export function graceOf(world: World, rune: Rune, at: number): number {
  if (at < rune.readyAt) return rune.grace;
  const start = rune.cycled && inCombatAt(world, rune.readyAt) ? 1 : rune.grace;
  return start > 0 ? Math.min(RUNE_GRACE_PERIOD, start + (at - rune.readyAt)) : 0;
}

/** Player::GetRuneBaseCooldown (P l.13742–13757) for a grace: 10 000 less the grace past its first 250 ms, then each MOD_POWER_REGEN_PERCENT of misc POWER_RUNE and miscB the base type: × (100 − amount) / 100, uint32. */
export function baseCooldown(unit: Unit, rune: Rune, grace: number): number {
  let cooldown = RUNE_BASE_COOLDOWN - (grace < 250 ? 0 : grace - 250);
  for (const e of auraEffectsOf(unit)) if (e.aura === MOD_POWER_REGEN_PERCENT && e.misc === POWER.RUNE && e.miscB === rune.base) cooldown = Math.trunc((cooldown * (100 - e.amount)) / 100);
  return cooldown;
}

/** SpellRuneCost's three costs in RuneType order with the COST spell mod each (S l.5638–5641). */
function runeCosts(unit: Unit, spell: SpellInfo, ctx?: CastContext): number[] {
  const src = spell.cast.runeCost!;
  return [0, 1, 2].map((i) => Math.trunc(applyModF(unit, spell, OP.COST, src[i]!, ctx)));
}

/**
 * Spell::CheckRuneCost (S l.5606–5662): whether the ready runes pay the cost. The death count starts at MAX_RUNES and each
 * ready death rune takes one off it (runeCost[RUNE_DEATH] > 0, l.5645–5650); what the other types still miss is added;
 * more than MAX_RUNES fails.
 */
export function checkRuneCost(unit: Unit, state: RuneState, spell: SpellInfo, at: number, ctx?: CastContext): boolean {
  const src = spell.cast.runeCost;
  if (!src || (!src[0] && !src[1] && !src[2])) return true;
  const cost = [...runeCosts(unit, spell, ctx), 6];
  for (const r of state.runes) if (r.readyAt <= at && cost[r.type]! > 0) cost[r.type]!--;
  for (let i = 0; i < 3; i++) if (cost[i]! > 0) cost[3]! += cost[i]!;
  return cost[3]! <= 6;
}

/**
 * Spell::TakeRunePower (S l.5664–5734) at `at`: the ready runes of each needed type in index order, then the death runes
 * in two passes (S l.5700–5729); each goes on its base cooldown on a hit (with the grace it has now, kept), on
 * RUNE_MISS_COOLDOWN on a miss. A hit restores a used death rune (RestoreBaseRune) and gives the runic power (ModifyPower,
 * with its SMSG_POWER_UPDATE). The ready mask before is kept as Spell::m_runesState (S l.5678, `ctx.runesState`) for the
 * rune list of SMSG_SPELL_GO, which cast.ts sends after the launch phase (S l.4072–4093, emitRuneList).
 */
export function takeRunePower(world: World, unit: Unit, state: CasterState, spell: SpellInfo, hit: boolean, at: number, ctx?: CastContext): void {
  const src = spell.cast.runeCost;
  const runes = state.runes;
  // NoRuneCost() && NoRunicPowerGain() (S l.5672–5674): the three costs and the gain 0.
  if (!src || !runes || (!src[0] && !src[1] && !src[2] && !src[3])) return;
  if (ctx) ctx.runesState = runesState(runes, at);
  const cost = [...runeCosts(unit, spell, ctx), 0];
  const use = (r: Rune): void => {
    const grace = graceOf(world, r, at);
    r.readyAt = at + (hit ? baseCooldown(unit, r, grace) : RUNE_MISS_COOLDOWN);
    r.grace = grace;
    r.cycled = true;
    runes.lastUsed = r.type;
  };
  for (const r of runes.runes) if (r.readyAt <= at && r.type !== RUNE.DEATH && cost[r.type]! > 0) { use(r); cost[r.type]!--; }
  for (let loop = 0; loop < 2; loop++) {
    cost[3] = cost[0]! + cost[1]! + cost[2]!;
    if (cost[3]! <= 0) continue;
    for (const r of runes.runes) {
      if (r.readyAt > at || r.type !== RUNE.DEATH || (!loop && !(cost[r.base]! > 0))) continue;
      use(r);
      cost[3]!--;
      if (!loop) cost[r.base]!--;
      // "keep Death Rune type if missed" (S l.5720–5722).
      if (hit) restoreBaseRune(world, unit, runes, runes.runes.indexOf(r));
      if (cost[3] === 0) break;
    }
  }
  // ModifyPower(POWER_RUNIC_POWER, rp) (S l.5731–5733), with its SMSG_POWER_UPDATE.
  if (hit && src[3]) modifyRunicPower(world, unit, Math.trunc(src[3] * RP_INCOME));
}

/**
 * Player::SetRuneCooldown(i, 0) and SetGracePeriod(i, IsInCombat()) of EffectActivateRune (SE l.6116–6117, l.6130–6131, l.6152–6153;
 * PH l.2566–2567): the slot ready at `at`, its grace 1 in combat, else 0 (a bool as uint32), not a cycle's end.
 */
export function activateRune(world: World, r: Rune, at: number): void {
  r.readyAt = at;
  r.grace = inCombatAt(world, at) ? 1 : 0;
  r.cycled = false;
}

/** Blood Tap, Empower Rune Weapon: the ids EffectActivateRune names (SE l.6114, l.6124, l.6144). */
const BLOOD_TAP = 45529, EMPOWER_RUNE_WEAPON = 47568;

/**
 * Spell::EffectActivateRune's rune part (SE l.6105–6157) at LAUNCH, for a player Death Knight with runes (the caller, l.6090–6103).
 * `count` is the effect's value (0 counts 1, l.6107–6108). Every slot in order that cools as the misc type (Blood Tap 45529: and
 * whose base is miscB, l.6113–6115) is readied until the count is spent (l.6109–6120); then for Blood Tap, when slots l and l + 1
 * both cool as miscB, the one with less left (a tie takes l + 1), from slot 0 until a pair fails or the count is spent
 * (l.6123–6140); then for Empower Rune Weapon 47568 at effect 0, every cooling frost or death rune (l.6143–6157), while at another
 * effect it returns here, before 47804 (l.6146–6148). Returns whether the handler goes on to cast 47804 (l.6161).
 */
export function activateRunes(world: World, runes: RuneState, spellId: number, e: { i: number; misc: number; miscB: number }, count: number, at: number): boolean {
  let left = count === 0 ? 1 : count;
  const cooling = (r: Rune): boolean => r.readyAt > at;
  for (const r of runes.runes) {
    if (!left) break;
    if (!cooling(r) || r.type !== e.misc) continue;
    if (spellId === BLOOD_TAP && r.base !== e.miscB) continue;
    activateRune(world, r, at);
    left--;
  }
  if (spellId === BLOOD_TAP) {
    for (let l = 0; l < 6 && left > 0; l++) {
      const a = runes.runes[l]!, b = runes.runes[l + 1];
      // GetRuneCooldown(l + 1) past the last slot is not modelled: a pair of slot 5 is never reached (l.6128 breaks first).
      if (!b) throw new Error(`spell ${spellId}: EffectActivateRune's pair loop past slot 5 (SE l.6128) is not built`);
      if (!(cooling(a) && a.type === e.miscB && cooling(b) && b.type === e.miscB)) break;
      // "Should always update the rune with the lowest cd": slot l + 1 when l's cooldown left is at least l + 1's.
      if (a.readyAt - at >= b.readyAt - at) l++;
      activateRune(world, runes.runes[l]!, at);
      left--;
    }
  }
  if (spellId === EMPOWER_RUNE_WEAPON) {
    if (e.i !== 0) return false;
    for (const r of runes.runes) if (cooling(r) && (r.type === RUNE.FROST || r.type === RUNE.DEATH)) activateRune(world, r, at);
  }
  return true;
}

/**
 * AuraEffect::HandleAuraConvertRune's apply (SAE l.5798–5827): `amount` ready runes of the misc type, in slot order, become miscB,
 * held by the aura (Player::AddRuneByAuraEffect PH l.2569: `passive` false for a cast aura, SPELL_AURA_CONVERT_RUNE). The caller
 * checks the holder is a player Death Knight with runes (l.5805–5811).
 */
export function convertRunesByAura(world: World, unit: Unit, runes: RuneState, key: string, passive: boolean, e: { misc: number; miscB: number }, amount: number, at: number): void {
  let left = amount;
  for (let i = 0; i < 6 && left; i++) {
    const r = runes.runes[i]!;
    if (r.type !== e.misc || r.readyAt > at) continue;
    convertRune(world, unit, runes, i, e.miscB as RuneType, { key, passive, convertRune: true });
    left--;
  }
}

/**
 * Player::RestoreBaseRune (P l.13771–13788): back to its base type through ConvertRune (its SMSG_CONVERT_RUNE, also when the
 * type is the base already), unless a non-passive converting aura still holds it (l.13774–13776). Removing a spent
 * SPELL_AURA_CONVERT_RUNE aura is not built (an error).
 */
export function restoreBaseRune(world: World, unit: Unit, state: RuneState, index: number): void {
  const r = state.runes[index]!;
  const by = r.convertedBy;
  if (by && !by.passive) return;
  convertRune(world, unit, state, index, r.base, null);
  if (by?.convertRune) throw new Error(`rune converted by ${by.key} (SPELL_AURA_CONVERT_RUNE): removing its aura (P l.13780–13787) is not built`);
}

/**
 * Player::AddRuneByAuraEffect and ConvertRune (Player.h l.2569, P l.13790–13798): the slot becomes `type`, held by `by`
 * (null: SetRuneConvertAura(i, nullptr)); ConvertRune sends SMSG_CONVERT_RUNE at every call, the `runeType` event.
 */
export function convertRune(world: World, unit: Unit, state: RuneState, index: number, type: RuneType, by: Rune["convertedBy"]): void {
  const r = state.runes[index]!;
  r.type = type;
  r.convertedBy = by;
  emit(world, { e: "runeType", unit: unit.id, index, type });
}

/** Player::RemoveRunesByAuraEffect (P l.13759–13769): every slot `key` converted goes back to its base type (ConvertRune, its packet). */
export function removeRunesByAura(world: World, unit: Unit, state: RuneState, key: string): void {
  state.runes.forEach((r, i) => { if (r.convertedBy?.key === key) convertRune(world, unit, state, i, r.base, null); });
}

/** spell_dk_death_rune's check (DK l.2706–2707): the slot's cooldown equals GetRuneBaseCooldown(i, false) now: it went on cooldown at this ms. */
export function runeJustUsed(world: World, unit: Unit, state: RuneState, index: number, at: number): boolean {
  const r = state.runes[index]!;
  return r.readyAt > at && r.readyAt - at === baseCooldown(unit, r, graceOf(world, r, at));
}

/**
 * Player::AtExitCombat (PU l.1571–1578) at `at`: every rune's grace 0. A rune still cooling down keeps `cycled`: coming off
 * its cooldown in a fight entered again, it starts a grace (P l.1823–1824); a ready rune does not until its next use.
 */
export function exitCombat(state: RuneState, at: number): void {
  for (const r of state.runes) {
    r.grace = 0;
    if (r.readyAt <= at) r.cycled = false;
  }
}

/**
 * Player::Regenerate(POWER_RUNIC_POWER) (P l.1886–2024) at one 2 s tick (P l.1835–1848), in float:
 * - out of combat and without INTERRUPT_REGEN, −30 × the loss rate (l.1951–1957);
 * - × MOD_POWER_REGEN_PERCENT of misc 6 (l.1970);
 * - in combat + MOD_POWER_REGEN of misc 6 × m_regenTimerCount (2 000 at an exact tick) / 5 000 (l.1973–1974);
 * - nothing below 0 or above the maximum; the fraction carried (m_powerFraction, l.1977–2016);
 * - nothing while PREVENT_REGENERATE_POWER for it (misc 6 + 1) is held (l.1911–1912);
 * - the value through SetPower(power, curValue, true, true) (l.2019–2020; at the tick m_regenTimerCount is 2 000), so its
 *   SMSG_POWER_UPDATE goes out even when the value did not change (setRunicPower's fromRegenerate).
 */
export function regenRunicPower(world: World, unit: Unit, state: CasterState, at: number, power: number = POWER.RUNIC_POWER): void {
  const max = unit.maxPower ?? 0;
  if (!max) return;
  const auras = auraEffectsOf(unit);
  if (auras.some((e) => e.aura === PREVENT_REGENERATE_POWER && e.misc === power + 1)) return;
  const inCombat = inCombatAt(world, at);
  let add = 0;
  // Rage (P l.1932–1939): −20 × RATE_POWER_RAGE_LOSS (1) out of combat; runic power −30 (l.1951–1957).
  if (!inCombat && !auras.some((e) => e.aura === INTERRUPT_REGEN)) add = f((power === POWER.RAGE ? -20 : -30) * RP_LOSS);
  add = f(add * auraProductF(unit, MOD_POWER_REGEN_PERCENT, (e) => e.misc === power));
  // MOD_POWER_REGEN: rage's always, runic power's in combat only (l.1972–1974: "Butchery requires combat").
  if (inCombat || power !== POWER.RUNIC_POWER) add = f(add + f(f(auraSum(unit, MOD_POWER_REGEN, (e) => e.misc === power) * 2000) / 5000));
  const current = unit.power ?? 0;
  if (add < 0 ? current === 0 : add > 0 ? current === max : true) return;
  add = f(add + state.powerFraction);
  const whole = Math.trunc(Math.abs(add));
  let value: number;
  if (add < 0) {
    if (current > whole) { value = current - whole; state.powerFraction = f(add + whole); }
    else { value = 0; state.powerFraction = 0; }
  } else if (current + whole >= max) { value = max; state.powerFraction = 0; }
  else { value = current + whole; state.powerFraction = f(add - whole); }
  setRunicPower(world, unit, value, true, true, power);
}
