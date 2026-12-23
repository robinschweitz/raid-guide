// The self-resurrection a dummy aura gives at death (the warlock's Soulstone Resurrection, 47883 → Use Soulstone 47882).
// - At death: Player::setDeathState (P l.1104–1112) reads PLAYER_SELF_RES_SPELL, else Player::GetResurrectionSpellId (P l.12966–13003),
//   before Unit::setDeathState removes the auras; the field is set after (l.1133–1134). combat.ts kill calls selfResAtDeath through
//   castHooks before its aura removals.
// - The use: WorldSession::HandleSelfResOpcode (SpellHandler.cpp l.715–729): unless a PREVENT_RESURRECTION aura (without
//   SPELL_ATTR7_BYPASS_NO_RESURRECTION_AURA), CastSpell(player, id) and the field cleared. The spell's one effect is
//   SELF_RESURRECT 94 (SpellEffects.cpp l.5090–5131), applied here directly at the step: a dead caster's cast through the runner's cast
//   path (SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD in CheckCast) is not built (docs/GAPS.md).
// - Unit::setDeathState(Alive) clears the field after a resurrection by another way (P l.1136–1138): Rebirth's (resurrect.ts).
// - Reincarnation (17 Dec 2026, the shamans' full kits): GetResurrectionSpellId's prio 1 (P l.12998–13000, casts.ts REINCARNATION); its use
//   takes the Ankh unless a NO_REAGENT_USE aura covers it (Spell::TakeReagents S l.5737–5754, Player::CanNoReagentCast P l.12900–12915: the
//   Glyph of Renewed Life 58059's class mask [512, 0, 0] is 21169's family flags) and starts its cooldown (the cast's, P l.11139–11194).

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { unitRng } from "../rng.ts";
import { POWER, specKnownOf, spellInfo, type SpellInfo } from "./data.ts";
import { cooldownOf, effectValue } from "./damage.ts";
import { casterState } from "./state.ts";
import { castHooks } from "./hooks.ts";
import { REINCARNATION, SELF_RES } from "./scripts/casts.ts";
import { auraEffectsOfType } from "./mods.ts";
import { itemCount, takeItems } from "./items.ts";
import { specKeyOf } from "../character/specs.ts";

/** SPELL_EFFECT_SELF_RESURRECT (SharedDefines.h). */
const SELF_RESURRECT = 94;
/** SPELL_AURA_PREVENT_RESURRECTION (SpellAuraDefines.h l.375). */
const PREVENT_RESURRECTION = 314;
/** SPELL_AURA_NO_REAGENT_USE (SpellAuraDefines.h). */
const NO_REAGENT_USE = 256;

/** The self-resurrection spell a dying player keeps (GetResurrectionSpellId's Soulstone case, then Reincarnation), or undefined. */
export function selfResAtDeath(unit: Unit, at: number): number | undefined {
  if (unit.kind !== "player") return undefined;
  if (unit.selfRes !== undefined) return unit.selfRes;
  for (const aura of unit.auras) {
    const res = SELF_RES[aura.spell];
    if (res !== undefined && aura.since !== undefined) return res;
  }
  return reincarnationAt(unit, at) ? REINCARNATION.spell : undefined;
}

// ---- Reincarnation (17 Dec 2026, the shamans' full kits) ----
/**
 * GetResurrectionSpellId's prio 1 (P l.12998–13000): HasSpell(20608) (the premade's known spells: unit.cls and unit.role name it),
 * !HasSpellCooldown(21169) (the runner's cooldowns; a model keeps none), and HasAura(58059) (the glyph, a passive of the sheet) or
 * HasItemCount(17030). Twisting Nether 23701 (prio 2) is no premade's.
 */
function reincarnationAt(unit: Unit, at: number): boolean {
  if (unit.cls !== "shaman" || !unit.role || !specKnownOf(specKeyOf(unit)).includes(REINCARNATION.passive)) return false;
  if ((casterState(unit)?.cooldowns[REINCARNATION.spell] ?? 0) > at) return false;
  return (unit.sheet?.auras ?? []).includes(REINCARNATION.glyph) || unit.auras.some((a) => a.spell === REINCARNATION.glyph) || itemCount(unit, REINCARNATION.ankh) > 0;
}

/** Player::CanNoReagentCast's mask part (P l.12906–12912): the family flags against the NO_REAGENT_USE auras' class masks (SAE l.5151–5169). */
export function noReagentCast(unit: Unit, spell: SpellInfo): boolean {
  const mask = [0, 0, 0];
  for (const e of auraEffectsOfType(unit, NO_REAGENT_USE)) for (let w = 0; w < 3; w++) mask[w]! |= e.classMask[w]!;
  return spell.familyFlags.some((f, w) => (f & mask[w]!) !== 0);
}

/** Player::HasPreventResurectionAura: a held PREVENT_RESURRECTION aura (without SPELL_ATTR7_BYPASS_NO_RESURRECTION_AURA's exception). */
export const preventsResurrection = (unit: Unit): boolean =>
  unit.auras.some((a) => a.since !== undefined && spellInfo(a.spell).effects.some((e) => e.aura === PREVENT_RESURRECTION));

/** Player::ResurrectPlayer(0.0f) (P l.4578–4603) and the health and powers its callers set after it: no restore, no sickness. */
export function reviveUnit(unit: Unit, health: number, mana: number): void {
  const powerType = casterState(unit)?.powerType;
  unit.alive = true;
  delete unit.selfRes;
  delete unit.resRequest;
  unit.hp = Math.max(1, Math.min(unit.maxHp, health));
  if (powerType === POWER.MANA) unit.power = Math.min(unit.maxPower ?? 0, mana);
  else if (powerType === POWER.ENERGY) unit.power = unit.maxPower ?? 0;
}

/**
 * HandleSelfResOpcode then EffectSelfResurrect: the dead player with a self-resurrection spell lives again where it died, with the
 * effect's health and mana (flat: −damage and MiscValue; percent: of the maxima), rage 0 and full energy. False: nothing to use.
 */
export function useSelfRes(world: World, unit: Unit): boolean {
  const id = unit.selfRes;
  if (unit.alive || id === undefined) return false;
  const spell = spellInfo(id);
  if (preventsResurrection(unit)) return false;
  delete unit.selfRes;
  // The cast's reagents (CheckItems S l.7605–7645: SPELL_FAILED_REAGENTS without them, the field cleared all the same, l.726–727; TakeReagents
  // S l.5737–5754) and its cooldown (P l.11139–11194). Reincarnation's Ankh (21169); the Soulstone's 47882 has neither.
  if (spell.cast.reagents?.length && !noReagentCast(unit, spell)) {
    if (spell.cast.reagents.some(([entry, count]) => itemCount(unit, entry) < count)) return false;
    takeItems(unit, spell);
  }
  const cooldown = cooldownOf(unit, spell);
  const runner = casterState(unit);
  if (cooldown && runner) runner.cooldowns[spell.id] = world.time + cooldown;
  const e = spell.effects.find((x) => x.effect === SELF_RESURRECT);
  if (!e || spell.effects.length !== 1) throw new Error(`spell ${id}: a self-resurrection with other effects than SELF_RESURRECT is not built`);
  const damage = effectValue(unit, spell, e, unitRng(world, unit));
  const state = casterState(unit);
  const powerType = state?.powerType;
  const maxMana = powerType === POWER.MANA ? unit.maxPower ?? 0 : 0;
  const health = damage < 0 ? -damage : Math.trunc(unit.maxHp * damage / 100);
  const mana = damage < 0 ? e.misc : maxMana > 0 ? Math.trunc(maxMana * damage / 100) : 0;
  reviveUnit(unit, health, mana);
  emit(world, { e: "resurrect", unit: unit.id, spell: id });
  return true;
}

castHooks.selfResAtDeath = selfResAtDeath;
