// A polymorphed player's fast health regeneration (17 Dec 2026, the crowd control stage: Polymorph 12826 on a charmed player):
// - Unit::IsPolymorphed (U l.12815–12825): the unit's active transform spell (getTransForm, set by HandleAuraTransform SAE l.2877–2880) is
//   SPELL_SPECIFIC_MAGE_POLYMORPH: a mage spell with SpellFamilyFlags[0] & 0x1000000 whose effect 0 is MOD_CONFUSE (SI l.2147–2148);
// - HandleAuraTransform's polymorph case (SAE l.2882–2891): a player polymorphed by a player caster has m_regenTimerCount set to 1000, so
//   its 2 s regeneration block (Player::RegenerateAll P l.1835–1848) comes 1000 ms later: the runner's 2 s clock (state.powerTickAt, the
//   rage and runic power ticks' too) moves to the apply's ms + 1000;
// - in that block, while polymorphed, Player::RegenerateHealth (P l.2025–2077): health below its maximum gains maxHealth / 3 (float), plus
//   the MOD_HEALTH_REGEN_IN_COMBAT total and m_baseHealthRegen / 2.5, as int32 (ModifyHealth: no heal event, no threat). The premades' items
//   carry no ITEM_MOD_HEALTH_REGEN 46 stat (characters.json, read 17 Dec 2026): m_baseHealthRegen is 0.
// A polymorphed creature's regeneration (Creature::Update CR l.907–935, Creature::RegenerateHealth CR l.1052–1083) is its module's: the
// cultists' (bosses/deathwhisper/script.ts regenerate; the crowd control on the cultists, 17 Dec 2026), the only module creatures a polymorph
// lands on (auras.ts applyAura).
// - the active transform (Unit::m_transform, 21 Dec 2026: Deathbringer's Will's 71491 on a player Deathwhisper charms, then a mage's
//   Polymorph): HandleAuraTransform's apply sets it when none is set, the new spell has SPELL_ATTR0_NO_IMMUNITIES or is negative, or the set
//   one is positive (SAE l.2875–2878); its remove clears it when it is this spell, then Unit::RestoreDisplayId (U l.12850–12910) applies the
//   newest forced transform (NO_IMMUNITIES or negative) again, else, without a shapeshift, the newest transform.
// Not built: a polymorph from a creature caster (the regen clock is not moved, and a mana user's clock is not kept by the runner); a
// transform's remove beside a shapeshift with no forced transform held (RestoreDisplayId's shapeshift branch, l.12894–12901).

import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, recordOf, type SpellRecord } from "./data.ts";
import { auraHooks, positivity } from "./hooks.ts";
import { AURA, heldSum } from "./mods.ts";
import { casterState } from "./state.ts";

/** SPELL_AURA_TRANSFORM 56, SPELL_AURA_MOD_HEALTH_REGEN_IN_COMBAT 161 (SAD). */
const TRANSFORM = 56, HEALTH_REGEN_IN_COMBAT = 161;
/** SPELLFAMILY_MAGE (SharedDefines.h). */
const FAMILY_MAGE = 3;

const isTransform = (r: SpellRecord | undefined): boolean => !!r?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === TRANSFORM);
/** SpellInfo::GetSpellSpecific's SPELL_SPECIFIC_MAGE_POLYMORPH (SI l.2147–2148). */
const isMagePolymorph = (r: SpellRecord | undefined): boolean =>
  !!r && r.family === FAMILY_MAGE && (r.familyFlags[0] & 0x1000000) !== 0 && AURA_EFFECTS.has(r.effects[0]?.effect ?? 0) && r.effects[0]!.i === 0 && r.effects[0]!.aura === AURA.MOD_CONFUSE;

/** SPELL_ATTR0_NO_IMMUNITIES (SharedDefines.h l.399). */
const NO_IMMUNITIES = 0x20000000;
const forced = (id: number): boolean => (recordOf(id)!.attributes & NO_IMMUNITIES) !== 0 || !positivity.isPositive(id);
/** The active transform spell (Unit::getTransForm), 0 for none. */
const transformOf = (unit: Unit): number => (unit.ai.transform as number | undefined) ?? 0;

/** HandleAuraTransform's setTransForm at an apply (SAE l.2875–2878). */
function setTransformOnApply(unit: Unit, id: number): void {
  const current = transformOf(unit);
  if (!current || forced(id) || positivity.isPositive(current)) unit.ai.transform = id;
}

/** Unit::IsPolymorphed (U l.12815–12825): the active transform is a mage's polymorph. */
export function isPolymorphed(unit: Unit): boolean {
  const current = transformOf(unit);
  return current !== 0 && isMagePolymorph(recordOf(current));
}

// The active transform (above): at a held transform aura's apply and remove, before the polymorph's own handling below.
auraHooks.on((_world: World, unit: Unit, aura: Aura, applied: boolean) => {
  const r = recordOf(aura.spell);
  if (!r || !isTransform(r)) return;
  if (applied) { setTransformOnApply(unit, aura.spell); return; }
  if (transformOf(unit) === aura.spell) delete unit.ai.transform;
  // RestoreDisplayId (U l.12850–12910): the held transforms from the newest; a forced one first, else the newest without a shapeshift.
  const held = unit.auras.filter((a) => a !== aura && a.since !== undefined && isTransform(recordOf(a.spell))).reverse();
  if (!held.length) return;
  const pick = held.find((a) => forced(a.spell));
  if (pick) { setTransformOnApply(unit, pick.spell); return; }
  if (unit.auras.some((a) => a.since !== undefined && recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT)))
    throw new Error(`${unit.name}: a transform's remove beside a shapeshift (RestoreDisplayId's shapeshift branch, U l.12894–12901) is not built`);
  setTransformOnApply(unit, held[0]!.spell);
});

// HandleAuraTransform's polymorph case (SAE l.2882–2891) at a player's apply: the 2 s regeneration clock 1000 ms on.
auraHooks.on((world: World, unit: Unit, aura: Aura, applied: boolean, at: number) => {
  if (unit.kind !== "player" || !isMagePolymorph(recordOf(aura.spell))) return;
  if (!applied) { const s = casterState(unit); if (s?.polymorphed && !isPolymorphed(unit)) delete s.polymorphed; return; }
  if (!isPolymorphed(unit)) return;
  const caster = world.units[aura.source];
  if (caster?.kind !== "player") throw new Error(`${unit.name}: a polymorph from ${caster?.name ?? "nobody"} (not a player: m_regenTimerCount kept, SAE l.2886–2887) is not built`);
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name}: a polymorphed player without a runner state (its regeneration clock) is not built`);
  state.powerTickAt = at + 1000;
  state.polymorphed = true;
});

/** Player::RegenerateHealth's polymorph case (P l.2044–2045, l.2071–2076) at the 2 s block. */
export function regenPolymorphed(unit: Unit): void {
  if (!unit.alive || unit.hp >= unit.maxHp) return;
  const add = Math.trunc(Math.fround(Math.fround(unit.maxHp / 3) + heldSum(unit, HEALTH_REGEN_IN_COMBAT) + (unit.sheet?.auraEffects ?? []).filter((e) => e.aura === HEALTH_REGEN_IN_COMBAT).reduce((s, e) => s + e.amount, 0)));
  if (add <= 0) return;
  unit.hp = Math.min(unit.maxHp, unit.hp + add);
}
