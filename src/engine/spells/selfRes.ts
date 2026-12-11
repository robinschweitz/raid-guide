// The self-resurrection a dummy aura gives at death (the warlock's Soulstone Resurrection, 47883 → Use Soulstone 47882).
// - At death: Player::setDeathState (P l.1104–1112) reads PLAYER_SELF_RES_SPELL, else Player::GetResurrectionSpellId (P l.12966–13003),
//   before Unit::setDeathState removes the auras; the field is set after (l.1133–1134). combat.ts kill calls selfResAtDeath through
//   castHooks before its aura removals.
// - The use: WorldSession::HandleSelfResOpcode (SpellHandler.cpp l.715–729): unless a PREVENT_RESURRECTION aura (without
//   SPELL_ATTR7_BYPASS_NO_RESURRECTION_AURA), CastSpell(player, id) and the field cleared. The spell's one effect is
//   SELF_RESURRECT 94 (SpellEffects.cpp l.5090–5131), applied here directly at the step: a dead caster's cast through the runner's cast
//   path (SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD in CheckCast) is not built (docs/GAPS.md).
// - Unit::setDeathState(Alive) clears the field after a resurrection by another way (P l.1136–1138): no other is built.

import type { Unit, World } from "../types.ts";
import { emit } from "../world.ts";
import { unitRng } from "../rng.ts";
import { POWER, spellInfo } from "./data.ts";
import { effectValue } from "./damage.ts";
import { casterState } from "./state.ts";
import { castHooks } from "./hooks.ts";
import { SELF_RES } from "./scripts/casts.ts";

/** SPELL_EFFECT_SELF_RESURRECT (SharedDefines.h). */
const SELF_RESURRECT = 94;
/** SPELL_AURA_PREVENT_RESURRECTION (SpellAuraDefines.h l.375). */
const PREVENT_RESURRECTION = 314;

/** The self-resurrection spell a dying player keeps (GetResurrectionSpellId's Soulstone case), or undefined. */
export function selfResAtDeath(unit: Unit): number | undefined {
  if (unit.kind !== "player") return undefined;
  if (unit.selfRes !== undefined) return unit.selfRes;
  for (const aura of unit.auras) {
    const res = SELF_RES[aura.spell];
    if (res !== undefined && aura.since !== undefined) return res;
  }
  return undefined;
}

/**
 * HandleSelfResOpcode then EffectSelfResurrect: the dead player with a self-resurrection spell lives again where it died, with the
 * effect's health and mana (flat: −damage and MiscValue; percent: of the maxima), rage 0 and full energy. False: nothing to use.
 */
export function useSelfRes(world: World, unit: Unit): boolean {
  const id = unit.selfRes;
  if (unit.alive || id === undefined) return false;
  const spell = spellInfo(id);
  if (unit.auras.some((a) => a.since !== undefined && spellInfo(a.spell).effects.some((e) => e.aura === PREVENT_RESURRECTION))) return false;
  delete unit.selfRes;
  const e = spell.effects.find((x) => x.effect === SELF_RESURRECT);
  if (!e || spell.effects.length !== 1) throw new Error(`spell ${id}: a self-resurrection with other effects than SELF_RESURRECT is not built`);
  const damage = effectValue(unit, spell, e, unitRng(world, unit));
  const state = casterState(unit);
  const powerType = state?.powerType;
  const maxMana = powerType === POWER.MANA ? unit.maxPower ?? 0 : 0;
  const health = damage < 0 ? -damage : Math.trunc(unit.maxHp * damage / 100);
  const mana = damage < 0 ? e.misc : maxMana > 0 ? Math.trunc(maxMana * damage / 100) : 0;
  // Player::ResurrectPlayer(0.0f) (P l.4578–4603): setDeathState(Alive), no restore, no sickness; then SetHealth and the powers.
  unit.alive = true;
  unit.hp = Math.max(1, Math.min(unit.maxHp, health));
  if (powerType === POWER.MANA) unit.power = Math.min(maxMana, mana);
  else if (powerType === POWER.ENERGY) unit.power = unit.maxPower ?? 0;
  emit(world, { e: "resurrect", unit: unit.id, spell: id });
  return true;
}

castHooks.selfResAtDeath = selfResAtDeath;
