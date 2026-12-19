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
// Not built: a polymorph from a creature caster (the regen clock is not moved, and a mana user's clock is not kept by the runner), a second
// transform aura beside the polymorph (setTransForm's order, SAE l.2877–2880).

import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, recordOf, type SpellRecord } from "./data.ts";
import { auraHooks } from "./hooks.ts";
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

/** Unit::IsPolymorphed: a held transform aura that is a mage's polymorph; a second transform beside it is an error. */
export function isPolymorphed(unit: Unit): boolean {
  let poly = false, transforms = 0;
  for (const a of unit.auras) {
    if (a.since === undefined) continue;
    const r = recordOf(a.spell);
    if (!isTransform(r)) continue;
    transforms++;
    if (isMagePolymorph(r)) poly = true;
  }
  if (poly && transforms > 1) throw new Error(`${unit.name}: a polymorph beside another transform aura (the active transform, SAE l.2877–2880) is not built`);
  return poly;
}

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
