// Aura::HandleAuraSpecificMods (.pb-build/src/server/game/Spells/Auras/SpellAuras.cpp, SAU l.1339–1925): the cases the runner builds, as a
// hooks.ts auraHooks.onSpecificMods listener registered at import (runner.ts imports this module). The spell_linked_spell part is auras.ts
// applyAuraLinks. Each case casts only the spells scripts/casts.ts SPECIFIC_MOD_CASTS declares for its aura (runner.ts checkKit).
// Built:
// - the apply part's Power Word: Shield case (SAU l.1549–1558; S7a1 Task 5): the Glyph of Power Word: Shield;
// - the apply part's Devouring Plague case (SAU l.1534–1547; the Shadow Priest, 11 Dec 2026): Improved Devouring Plague;
// - the removal part's Power Word: Shield case (SAU l.1773–1832; S7a1 Task 6): Rapture.
// - the apply-or-remove part's Kill Command case (SAU l.1979–1988; S8a2 Task 9): its Dungeon Set 3 branch throws.
// - the apply-or-remove part's Divine Illumination case (SAU l.1990–2005, 19 Dec 2026): the T10 Holy 2P bonus.
// - the apply-or-remove part's Stealth case (SAU l.1931–1960; the Assassination Rogue, 17 Dec 2026): Overkill; Master of Subtlety throws.
// Every other case of the switch is not built; the auras the runners apply reach none of them (the families' cases name their spells).
// Registered here too, at the same apply and removal points: the cooldown that starts on the aura's event (Aura::_ApplyForTarget and
// _UnapplyForTarget, SAU l.458–469, l.494–528; S7a2 Task 5: Inner Focus).

import type { Aura, Unit, World } from "../types.ts";
import { auraHooks, type RemoveMode } from "./hooks.ts";
import { castTriggered, COOLDOWN_ON_EVENT } from "./cast.ts";
import { chainOf, POWER, recordHasAttr, recordOf, spellInfo } from "./data.ts";
import { AURA, auraEffectsOf } from "./mods.ts";
import { casterState } from "./state.ts";
import { cooldownOf, damageTaken } from "./damage.ts";
import { range, unitRng } from "../rng.ts";
import { removeAuraEntry } from "../combat.ts";

/** SPELLFAMILY_PRIEST (SharedDefines.h). */
const FAMILY_PRIEST = 6;
/** The Glyph of Power Word: Shield (its DUMMY effect 0 holds the percentage) and its heal. */
const GLYPH_OF_PWS = 55672, GLYPH_HEAL = 56160;

/**
 * The apply part's SPELLFAMILY_PRIEST case for Power Word: Shield (SAU l.1549–1558), with a caster (l.1531–1532): an aura of the priest
 * family whose family flags hold [0] 0x1 and [2] 0x400, with an effect 0; the caster's 55672 effect 0 (GetAuraEffect(55672, 0), any
 * source: the glyph is the caster's own) gives heal = int32(glyph amount × the shield's effect 0 amount / 100), and the caster casts 56160
 * at the aura's owner (GetUnitOwner), triggered, with that base point and the shield's effect 0 as the triggering aura
 * (CastCustomSpell(…, true, 0, GetEffect(0))). At a new application and at every reapply (`apply` with `onReapply` too).
 */
function powerWordShield(world: World, caster: Unit, holder: Unit, aura: Aura, at: number): void {
  const record = recordOf(aura.spell);
  if (!record || record.family !== FAMILY_PRIEST || !(record.familyFlags[0] & 0x1) || !(record.familyFlags[2] & 0x400)) return;
  if (!record.effects.some((e) => e.i === 0) || aura.amounts?.[0] === undefined) return;
  const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_PWS && e.i === 0);
  if (!glyph) return;
  const heal = Math.trunc((glyph.amount * aura.amounts[0]) / 100);
  castTriggered(world, caster, holder, GLYPH_HEAL, at, { amounts: { 0: heal }, triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 0 } });
}

/** Rapture's ranks (spell_ranks from 47535) and its spells: the caster's mana, the holder's mana, rage, energy and runic power. */
const RAPTURE_R1 = 47535, RAPTURE_R3 = 47537;
const RAPTURE_SELF = 47755, RAPTURE_MANA = 63654, RAPTURE_RAGE = 63653, RAPTURE_ENERGY = 63655, RAPTURE_RUNIC_POWER = 63652;
/** POWER_RAGE 1, POWER_ENERGY 3 (SharedDefines.h); data.ts POWER has the others. */
const POWER_RAGE = 1, POWER_ENERGY = 3;
/** 70405: the energy holder's exception (SAU l.1822: no 63655 while it holds it). */
const NO_RAPTURE_ENERGY = 70405;
/** Rapture's cooldown (AddSpellCooldown(…, 12 * IN_MILLISECONDS), SAU l.1789) and the delay at or below which a running one refuses (l.1785). */
const RAPTURE_COOLDOWN = 12_000, RAPTURE_WINDOW_DELAY = 11_500;

/**
 * The removal part's SPELLFAMILY_PRIEST case for Power Word: Shield (SAU l.1773–1832), with a caster: an aura of the priest family whose
 * family flags hold [0] 0x1, removed by AURA_REMOVE_BY_ENEMY_SPELL (absorb.ts: the absorb used up), whose caster holds a rank of Rapture
 * (GetAuraOfRankedSpell(47535): the sheet's passive talent):
 * - a player caster: a running cooldown on the rank refuses when GetSpellCooldownDelay (its end − now) is at most 11500 ms (the first
 *   500 ms let every shield one hit breaks give mana, l.1780–1787); none running, it is added for 12 s (l.1788–1789);
 * - the caster's mana: 47755 at herself with int32(CalculatePct(GetMaxPower(POWER_MANA), effect 0's amount − 0.5 for rank 1, + 0.5 for
 *   rank 3)), the pct a float (l.1793–1803);
 * - the holder: roll_chance_i(effect 1's amount) (`amount > irand(0, 99)`, from the caster's stream), then by the holder's power type: mana
 *   63654 with int32(CalculatePct(its max mana, 2)); rage 63653; energy 63655 unless it holds 70405; runic power 63652; each cast by the
 *   priest at the holder, triggered (l.1806–1830). A model holder has no power type here (decision 5, 25 Nov 2026): the roll is drawn,
 *   nothing cast.
 */
function rapture(world: World, caster: Unit, holder: Unit, aura: Aura, mode: RemoveMode, at: number): void {
  const record = recordOf(aura.spell);
  if (!record || record.family !== FAMILY_PRIEST || !(record.familyFlags[0] & 0x1) || mode !== "enemySpell") return;
  const rank = chainOf(RAPTURE_R1).find((id) => caster.sheet?.auras.includes(id) || caster.auras.some((a) => a.spell === id));
  if (rank === undefined) return;
  const state = casterState(caster);
  if (!state) throw new Error(`${caster.name}: Rapture (SAU l.1773) for a caster without the runner's state (a model priest casts no PW:S) is not built`);
  if (caster.kind === "player") {
    const end = state.cooldowns[rank];
    if (end !== undefined && end > at) {
      if (end - at <= RAPTURE_WINDOW_DELAY) return;
    } else state.cooldowns[rank] = at + RAPTURE_COOLDOWN;
  }
  const effects = auraEffectsOf(caster).filter((e) => e.spell === rank);
  const e0 = effects.find((e) => e.i === 0), e1 = effects.find((e) => e.i === 1);
  if (e0) {
    let multiplier = Math.fround(e0.amount);
    if (rank === RAPTURE_R1) multiplier = Math.fround(multiplier - 0.5); else if (rank === RAPTURE_R3) multiplier = Math.fround(multiplier + 0.5);
    if (state.powerType !== POWER.MANA) throw new Error(`${caster.name}: Rapture's GetMaxPower(POWER_MANA) of a caster without mana is not built`);
    const mana = Math.trunc(Math.fround(Math.fround((caster.maxPower ?? 0) * multiplier) / 100));
    castTriggered(world, caster, caster, RAPTURE_SELF, at, { amounts: { 0: mana } });
  }
  if (!e1) return;
  if (!(e1.amount > range(unitRng(world, caster), 0, 99))) return;
  const power = casterState(holder)?.powerType;
  if (power === undefined) return;
  if (power === POWER.MANA) {
    const gain = Math.trunc(Math.fround(Math.fround((holder.maxPower ?? 0) * 2) / 100));
    castTriggered(world, caster, holder, RAPTURE_MANA, at, { amounts: { 0: gain } });
  } else if (power === POWER_RAGE) castTriggered(world, caster, holder, RAPTURE_RAGE, at);
  else if (power === POWER_ENERGY) { if (!holder.auras.some((a) => a.spell === NO_RAPTURE_ENERGY)) castTriggered(world, caster, holder, RAPTURE_ENERGY, at); }
  else if (power === POWER.RUNIC_POWER) castTriggered(world, caster, holder, RAPTURE_RUNIC_POWER, at);
}

/** Improved Devouring Plague's instant damage and its heal (SAU l.1545–1546). */
const IDP_DAMAGE = 63675, IDP_HEAL = 75999;
/**
 * The apply part's SPELLFAMILY_PRIEST case for Devouring Plague (SAU l.1534–1547; the Shadow Priest, 11 Dec 2026), at a new application and
 * at every reapply: an aura of the priest family whose flags hold [0] 0x02000000, with an effect 0, and the caster's DUMMY effect 1 of the
 * priest family with SpellIconID 3790 (GetDummyAuraEffect: Improved Devouring Plague, the sheet's passive talent or a held one):
 * - damage = effect 0's amount (after the done bonus) through SpellDamageBonusTaken (DOT; damage.ts damageTaken), uint32;
 * - basepoints0 = int32 the talent's amount × GetTotalTicks × damage / 100 (integer arithmetic), heal = int32(CalculatePct(basepoints0, 15));
 * - the caster casts 63675 at the holder with basepoints0, then 75999 at himself with the heal, both triggered by effect 0.
 */
function improvedDevouringPlague(world: World, caster: Unit, holder: Unit, aura: Aura, at: number): void {
  const record = recordOf(aura.spell);
  if (!record || record.family !== FAMILY_PRIEST || !(record.familyFlags[0] & 0x02000000) || !record.effects.some((e) => e.i === 0)) return;
  const talent = auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && e.i === 1 && recordOf(e.spell)?.family === FAMILY_PRIEST && recordOf(e.spell)?.icon === 3790);
  if (!talent) return;
  const p = aura.periodic?.effect === 0 ? aura.periodic : aura.periodicAlso?.find((x) => x.effect === 0);
  if (!p || p.total === undefined) throw new Error(`aura ${aura.spell}: Improved Devouring Plague without its effect 0's periodic data`);
  const damage = damageTaken(caster, holder, spellInfo(aura.spell), p.amount, "dot", world.profile);
  const basepoints0 = Math.trunc((talent.amount * p.total * damage) / 100);
  const heal = Math.trunc(Math.fround(Math.fround(basepoints0 * 15) / 100));
  const byAura = { holder, held: aura, effect: 0 };
  castTriggered(world, caster, holder, IDP_DAMAGE, at, { amounts: { 0: basepoints0 }, triggeredBy: aura.spell, byAura });
  castTriggered(world, caster, caster, IDP_HEAL, at, { amounts: { 0: heal }, triggeredBy: aura.spell, byAura });
}

auraHooks.onSpecificMods((world, caster, holder, aura, apply, _onReapply, at, mode) => {
  if (!caster) return;
  if (apply) { powerWordShield(world, caster, holder, aura, at); improvedDevouringPlague(world, caster, holder, aura, at); }
  else if (mode) rapture(world, caster, holder, aura, mode, at);
});

/**
 * The cooldown on the event (IsCooldownStartedOnEvent, SI l.1257–1260; cast.ts launch sets none for it, S l.4537–4542), for an aura of a
 * player caster still in the world (GetCaster) and not from an item (the kits cast none):
 * - a new application (Aura::_ApplyForTarget, SAU l.458–469; not a refresh): AddSpellAndCategoryCooldowns with the infinite cooldown;
 * - its removal (_UnapplyForTarget, SAU l.494–501 and l.522–528, both SendCooldownEvent → AddSpellAndCategoryCooldowns, P l.11309–11313,
 *   the second the same): the real cooldown from now, with the COOLDOWN spell mod and no spell (damage.ts cooldownOf without a ctx).
 * A player caster without a runner's state is an error.
 */
auraHooks.onSpecificMods((_world, caster, _holder, aura, apply, onReapply, at) => {
  if (!caster || caster.kind !== "player" || aura.since === undefined) return;
  const record = recordOf(aura.spell);
  if (!record || !recordHasAttr(record, COOLDOWN_ON_EVENT) || (apply && onReapply)) return;
  const spell = spellInfo(aura.spell);
  const state = casterState(caster);
  if (!state) throw new Error(`aura ${aura.spell}: its cooldown on the event for ${caster.name}, who is not a runner caster, is not built`);
  state.cooldowns[aura.spell] = apply ? Infinity : at + cooldownOf(caster, spell);
});

/** Kill Command and the Dungeon Set 3 bonus that the case reads (SAU l.1979–1988). */
const KILL_COMMAND = 34026, DUNGEON_SET_3 = 37483;
/**
 * The apply-or-remove part's SPELLFAMILY_HUNTER case for Kill Command 34026 (SAU l.1979–1988; S8a2 Task 9): a caster holding the Dungeon Set
 * 3 bonus 37483 casts 37482 at himself at the apply. Not built (37482 is not exported): a caster holding 37483 is an error; without it nothing.
 */
auraHooks.onSpecificMods((_world, caster, _holder, aura, apply) => {
  if (aura.spell !== KILL_COMMAND || !apply || !caster) return;
  if (caster.sheet?.auras.includes(DUNGEON_SET_3) || caster.auras.some((a) => a.spell === DUNGEON_SET_3))
    throw new Error(`${caster.name}: Kill Command's Dungeon Set 3 case (37483 casts 37482, SAU l.1979–1988) is not built`);
});

/** Overkill's talent, its buff and its counter (SAU l.1948–1959); Master of Subtlety's first rank (l.1935). */
const OVERKILL_TALENT = 58426, OVERKILL_BUFF = 58427, OVERKILL_COUNTER = 58428, MASTER_OF_SUBTLETY = 31221;
/** Master of Subtlety's buff and its counter (SAU l.1938–1945). */
const MOS_BUFF = 31665, MOS_COUNTER = 31666;
/** Master of Subtlety's ranks (spell_ranks from 31221). */
const MOS_RANKS: ReadonlySet<number> = new Set([MASTER_OF_SUBTLETY, 31222, 31223]);
/**
 * The apply-or-remove part's SPELLFAMILY_ROGUE case for Stealth (SAU l.1931–1960; the Assassination Rogue, 17 Dec 2026): an aura of the rogue
 * family whose flags hold [0] 0x00400000, at its holder (with or without a caster):
 * - Master of Subtlety, when the holder has the talent's effect 0 (GetAuraEffectOfRankedSpell(31221, 0): the sheet's talent, l.1935–1946; the
 *   Subtlety Rogue, 17 Dec 2026): at the apply the counter 31666 goes and the holder casts 31665 at herself with the talent's amount
 *   (CastCustomSpell, triggered); at the removal she casts 31666 (its SCRIPT_EFFECT gives 31665 6 s, cast.ts);
 * - Overkill, while the holder holds 58426 (HasAura: the sheet's passive talent or a held one, l.1948–1959): at the apply the counter 58428 goes
 *   (RemoveAurasDueToSpell) and the holder casts 58427 at herself, triggered; at the removal she casts 58428 at herself, triggered (its
 *   SCRIPT_EFFECT gives 58427 20 s, cast.ts). At every apply, a reapply too (the case reads no onReapply).
 */
auraHooks.onSpecificMods((world, _caster, holder, aura, apply, _onReapply, at) => {
  const record = recordOf(aura.spell);
  if (!record || record.family !== 8 || !(record.familyFlags[0]! & 0x00400000)) return;
  // A held Stealth only (a since): the Subtlety Rogue's check of 17 Dec 2026, kept from her own listener.
  const mos = aura.since === undefined ? undefined : auraEffectsOf(holder).find((e) => e.i === 0 && MOS_RANKS.has(e.spell));
  if (mos) {
    if (!apply) castTriggered(world, holder, holder, MOS_COUNTER, at);
    else {
      for (const held of holder.auras.filter((a) => a.spell === MOS_COUNTER)) removeAuraEntry(world, holder, held, "default", at);
      castTriggered(world, holder, holder, MOS_BUFF, at, { amounts: { 0: mos.amount } });
    }
  }
  if (!holder.sheet?.auras.includes(OVERKILL_TALENT) && !holder.auras.some((a) => a.spell === OVERKILL_TALENT)) return;
  if (!apply) { castTriggered(world, holder, holder, OVERKILL_COUNTER, at); return; }
  for (const held of holder.auras.filter((a) => a.spell === OVERKILL_COUNTER)) removeAuraEntry(world, holder, held, "default", at);
  castTriggered(world, holder, holder, OVERKILL_BUFF, at);
});

/** Ebon Plaguebringer 51161's Ebon Plague and Crypt Fever 49632's (the premade's ranks), by the talent (SAU l.1605–1622). */
const PLAGUES: Readonly<Record<number, number>> = { 51161: 51735, 49632: 50510 };
/** SPELL_AURA_LINKED 284 (SpellAuraDefines.h l.347). */
const AURA_LINKED = 284;
/**
 * The apply part's SPELLFAMILY_DEATHKNIGHT case for Blood Plague and Frost Fever (family 15, flags [2] 0x2; SAU l.1581–1624; the Unholy Death
 * Knight, 20 Dec 2026), at every apply and reapply: not at the caster itself; the caster's OVERRIDE_CLASS_SCRIPTS 7282, the first with
 * SpellIconID 1766 (Ebon Plaguebringer), else the last (Crypt Fever), casts its plague at the holder, triggered by effect 0.
 * AuraEffect::HandleAuraLinked (SAE l.5832–5860) of that plague: at its real apply (no reapply) the caster (65142 needs one:
 * TARGET_UNIT_TARGET_ENEMY) casts the trigger at the holder with the effect's amount as the base points; at its removal the trigger goes too.
 */
auraHooks.onSpecificMods((world, caster, holder, aura, apply, onReapply, at) => {
  const record = recordOf(aura.spell);
  if (!record || record.family !== 15) return;
  if (apply && caster && caster.id !== holder.id && (record.familyFlags[2]! & 0x2)) {
    const talents = auraEffectsOf(caster).filter((e) => e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && e.misc === 7282);
    const talent = talents.find((e) => recordOf(e.spell)?.icon === 1766) ?? talents.at(-1);
    if (talent) {
      const plague = PLAGUES[talent.spell];
      if (!plague) throw new Error(`talent ${talent.spell}: its rank of Crypt Fever or Ebon Plague (SAU l.1605–1622) is not built`);
      castTriggered(world, caster, holder, plague, at, { triggeredBy: aura.spell, byAura: { holder, held: aura, effect: 0 } });
    }
  }
  const linked = record.effects.find((e) => e.aura === AURA_LINKED);
  if (!linked) return;
  if (!apply) { for (const a of holder.auras.filter((x) => x.spell === linked.trigger && x.source === aura.source)) removeAuraEntry(world, holder, a, "default", at); }
  else if (!onReapply && caster) castTriggered(world, caster, holder, linked.trigger, at, { amounts: { 0: linked.points }, triggeredBy: aura.spell, byAura: { holder, held: aura, effect: linked.i } });
});

/** Divine Illumination, the paladin's T10 Holy 2P bonus and its buff (SAU l.1996–2003). */
const DIVINE_ILLUMINATION = 31842, T10_HOLY_2P = 70755, T10_HOLY_2P_BUFF = 71166;
/**
 * The apply-or-remove part's SPELLFAMILY_PALADIN case for Divine Illumination 31842 (SAU l.1990–2005; found missing by the kit capture, 19 Dec
 * 2026): with a caster holding the set bonus 70755, the holder casts 71166 at itself, triggered, at every apply; at the removal it goes.
 */
auraHooks.onSpecificMods((world, caster, holder, aura, apply, _onReapply, at) => {
  if (aura.spell !== DIVINE_ILLUMINATION || !caster) return;
  if (!caster.sheet?.auras.includes(T10_HOLY_2P) && !caster.auras.some((a) => a.spell === T10_HOLY_2P)) return;
  if (apply) castTriggered(world, holder, holder, T10_HOLY_2P_BUFF, at);
  else for (const held of holder.auras.filter((a) => a.spell === T10_HOLY_2P_BUFF)) removeAuraEntry(world, holder, held, "default", at);
});
