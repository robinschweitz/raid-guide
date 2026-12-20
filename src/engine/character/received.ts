// The buffs a unit receives from others (stage S5a2, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "One sheet path for
// everyone"): an input of its sheet that may change mid-fight. The sheet is made again (sheetMemo), the maximum health moved as
// UpdateMaxHealth and SetMaxHealth do (U l.12069–12105: the health cut to a lower maximum, l.12103–12104), the mana as SetMaxPower does
// (U l.12158–12185: the power cut to a lower maximum, l.12183–12184). The same path serves runner and model units; there is no handler
// per aura type.

import type { Unit, World } from "../types.ts";
import { sheetMemo, type CharacterInput, type Sheet } from "./sheet.ts";
import { maxHealthAfter } from "../spells/stamina.ts";
import { casterState } from "../spells/state.ts";
import { AURA_EFFECTS, POWER, procOf, recordOf, scriptNamesOf } from "../spells/data.ts";
import { PERIODIC_AURAS } from "../spells/cast.ts";
import { rescaleOnSheet } from "../spells/swing.ts";
import { emit } from "../world.ts";

/** One received buff: its spell, its provider (a unit id; null: a fixed set), its caster's amounts by effect, the area effects in range (a bit mask). */
export interface Received {
  spell: number;
  from: number | null;
  amounts?: Readonly<Record<number, number>>;
  mask?: number;
  /** The ms it arrived: S5a3's resolution (raidBuffs.ts resolveReceived) reads it for rule 1's newer cast buff; receivedInput does not. */
  since?: number;
}

/** The unit's own input with this received set: the buffs in the set's order, the caster's amounts and masks where given. */
export function receivedInput(base: CharacterInput, list: readonly Received[]): CharacterInput {
  const { buffs: _b, buffAmounts: _a, buffMasks: _m, ...own } = base;
  const amounts = Object.fromEntries(list.filter((r) => r.amounts).map((r) => [r.spell, r.amounts!]));
  const masks = Object.fromEntries(list.filter((r) => r.mask !== undefined).map((r) => [r.spell, r.mask!]));
  return { ...own, buffs: list.map((r) => r.spell), ...(Object.keys(amounts).length ? { buffAmounts: amounts } : {}), ...(Object.keys(masks).length ? { buffMasks: masks } : {}) };
}

const same = (a: readonly Received[], b: readonly Received[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The scripts of a received buff whose every hook is built elsewhere, with where: Improved Devotion Aura's 63514 registers only a
 * CheckAreaTarget (spell_pal_improved_aura_effect, PAL l.2146–2170: GetAuraOfRankedSpell of the caster's Devotion Aura), which the
 * provision's `requires` is (raidBuffs.ts resolveReceived).
 */
const BUILT_SCRIPTS: Readonly<Record<string, string>> = {
  spell_pal_improved_devotion_aura_effect: "CheckAreaTarget: providers.ts `requires`, raidBuffs.ts resolveReceived",
  // Sanctified Retribution 63531 (the Retribution Paladin, 11 Dec 2026): any of the caster's auras, the provision's `requires` (an array).
  spell_pal_sanctified_retribution_effect: "CheckAreaTarget: providers.ts `requires` (any of), raidBuffs.ts resolveReceived",
  // Blessing of Sanctuary (S5a3 [Fable, 5 Dec 2026]): its apply and remove are raidBuffs.ts's companions (67480 from the caster,
  // 68066 the receiver's own); its proc is scripts/paladin.ts's (the energize 57319 for a mana runner, S5b Task 26): PROC_BUILT.
  spell_pal_blessing_of_sanctuary: "AfterEffectApply/Remove: raidBuffs.ts sanctuaryCompanions; CheckProc and HandleProc: scripts/paladin.ts",
  spell_gen_damage_reduction_aura: "OnEffectApply/Remove: raidBuffs.ts sanctuaryCompanions (68066)",
  // Heroism (S5b Task 24): its target filter and AfterHit's Exhaustion are the playbook's heroism rule's.
  spell_sha_heroism: "OnObjectAreaTargetSelect and AfterHit: heroism.ts heroismRules (the targets, Exhaustion)",
  // Focus Magic (S5b Task 27): CheckProc and HandleProc, scripts/mage.ts (the caster through procs.ts candidatesOf): PROC_BUILT.
  spell_mage_focus_magic: "CheckProc and HandleProc: scripts/mage.ts",
  // Honor Among Thieves (the Subtlety Rogue, 17 Dec 2026): CheckProc and HandleProc, scripts/rogueSubtlety.ts (the rogue through procs.ts
  // candidatesOf): PROC_BUILT.
  spell_rog_honor_among_thieves: "CheckProc and HandleProc: scripts/rogueSubtlety.ts",
};

/**
 * A received buff whose proc is built (its script, procs.ts candidatesOf with the provider as caster): the reason it is not for this
 * receiver, or null. Blessing of Sanctuary's proc (PAL l.586–595) is built for every receiver since S5b Task 26 (the energize 57319 of a
 * mana runner; CheckProc keeps a Death Knight's out); Focus Magic's since Task 27.
 */
const PROC_BUILT: Readonly<Record<number, (unit: Unit) => string | null>> = {
  ...Object.fromEntries([20911, 25899].map((id) => [id, () => null])),
  // Focus Magic (S5b Task 27): its script (scripts/mage.ts), its caster the provider (procs.ts candidatesOf).
  54646: () => null,
  // Elemental Oath 51470 (13 Dec 2026, the Elemental bot's raid buff): its spell_proc entry names SpellFamilyName 11 with family mask
  // [0, 0x4000, 0] (a shaman's Clearcasting spells), and SpellMgr::CanSpellTriggerProcOnEvent refuses an event spell of another family (SpellMgr.cpp l.918, IsAffected):
  // a receiver that is no shaman never meets it. A shaman receiver (20 Dec 2026: the default raid's Elemental beside an Enhancement or Restoration
  // shaman) holds the area effect 0 alone (MOD_SPELL_CRIT_CHANCE 57; effect 1, the spell mod on Clearcasting, is the caster's: target 0), and
  // AuraEffect::HandleProc has no case for type 57 (SAE l.1308–1345); no charges, no cooldown: its proc does nothing.
  51470: () => null,
  // Honor Among Thieves 51701 (the Subtlety Rogue's party aura, 17 Dec 2026): its spell_proc entry (a damage or heal crit, 1 s cooldown per
  // holder) and its script (scripts/rogueSubtlety.ts), the rogue its caster (procs.ts candidatesOf).
  51701: () => null,
};

/**
 * A proc entry that never fires: Aura::CalcProcChance (SA l.2398–2435) gives 0 without procs per minute and without a CHANCE_OF_SUCCESS
 * spell mod (none of the premades has one: checked 5 Dec 2026), so roll_chance_f (SA l.2390) never passes; no charges, no cooldown to
 * spend. Moonkin Aura 24907's generated entry (procFlags 0x10000, its ProcChance 0, SM's generated entries take the DBC's chance). The
 * runner still rolls it (procs.ts procMask), as the server does, with the holder as its caster (procs.ts candidatesOf: a sheet aura's).
 */
const neverFires = (spell: number): boolean => { const e = procOf(spell); return !!e && e.chance === 0 && e.ppm === 0 && e.charges === 0 && e.cooldown === 0; };

/**
 * What a received spell would need that the runner does not build on a received buff: a proc entry or a proc trigger aura that can fire,
 * a periodic effect (the passives' ticks are set once at enableCaster, runner.ts passiveTimers), a script whose hooks are not built
 * elsewhere (BUILT_SCRIPTS). An error naming the spell. A model unit (no caster state) reads only its sheet's numbers, so it takes any
 * received spell with a record.
 */
function checkReceivable(unit: Unit, spell: number): void {
  const record = recordOf(spell);
  if (!record) throw new Error(`${unit.name}: received buff ${spell} has no record (tools/character-data.ts)`);
  if (!casterState(unit)) return;
  if ((procOf(spell) || record.procFlags) && !neverFires(spell)) {
    const built = PROC_BUILT[spell];
    if (!built) throw new Error(`${unit.name}: received buff ${spell} has a proc entry: a proc on a received buff is not built`);
    const gap = built(unit);
    if (gap) throw new Error(`${unit.name}: received buff ${spell}: ${gap} is not built`);
  }
  if (record.effects.some((e) => AURA_EFFECTS.has(e.effect) && PERIODIC_AURAS.has(e.aura))) throw new Error(`${unit.name}: received buff ${spell} has a periodic effect: not built`);
  const scripts = scriptNamesOf(spell).filter((n) => !BUILT_SCRIPTS[n]);
  if (scripts.length) throw new Error(`${unit.name}: received buff ${spell} has a script (${scripts.join(", ")}): not built`);
}

/**
 * The unit receives `list` from `at` on: its sheet made again from its own input with the set; the maximum health moved (maxHealthAfter:
 * the fight parts held), the health cut to a lower one; a runner's maximum mana set to the sheet's, its mana cut to a lower one. The same
 * set again does nothing. A Death Knight's maximum runic power that moves is not built: an error (no provider's buff moves it).
 * Each change by spell and provider is a `received` event (S5a3 [Fable, 2 Dec 2026]: the stream is the run log), those that go first; a
 * change of amounts or mask alone emits nothing (the same buff from the same provider).
 *
 * What the runner took from the sheet at enableCaster (runner.ts) follows the swap as AzerothCore's handlers do:
 * - the maximum mana: SetMaxPower (U l.12158–12185), here; the runic power's maximum: the error above;
 * - the swing timers: a haste that moves rescales each hand's remaining timer (ApplyAttackTimePercentMod U l.13138–13151;
 *   swing.ts rescaleOnSheet); the off hand's timer exists by the weapon alone (initMelee), which no buff changes;
 * - the passives' ticks (passiveTimers), the kit check's proc auras and the owned areas (areaAuras) are the unit's own passives, which
 *   a received set does not change: a received buff with a periodic effect, a proc or a script is refused (checkReceivable), so none of
 *   them needs to follow.
 */
export function setReceived(world: World, unit: Unit, list: readonly Received[], at: number): void {
  if (!unit.sheet) throw new Error(`${unit.name}: received buffs need a sheet`);
  if (unit.received && same(unit.received, list)) return;
  for (const r of list) if (!unit.received?.some((x) => x.spell === r.spell)) checkReceivable(unit, r.spell);
  const before: Sheet = unit.sheet;
  const after = sheetMemo(receivedInput(before.input, list));
  const state = casterState(unit);
  if (state && unit.cls === "deathknight" && after.maxRunicPower !== before.maxRunicPower)
    throw new Error(`${unit.name}: a received buff that moves the maximum runic power (${before.maxRunicPower} to ${after.maxRunicPower}) is not built`);
  const key = (r: Received) => `${r.spell}/${r.from}`;
  const had = new Set((unit.received ?? []).map(key)), has = new Set(list.map(key));
  for (const r of unit.received ?? []) if (!has.has(key(r))) emit(world, { e: "received", unit: unit.id, spell: r.spell, from: r.from, on: false });
  for (const r of list) if (!had.has(key(r))) emit(world, { e: "received", unit: unit.id, spell: r.spell, from: r.from, on: true });
  unit.received = list.map((r) => ({ ...r }));
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  rescaleOnSheet(unit, () => { unit.sheet = after; }, at);
  // A mana user's maximum follows the sheet's mana; runic power and rage keep theirs (the warriors, 11 Dec 2026).
  if (state?.powerType === POWER.MANA) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
  // A druid's mana kept beside her form's power (spells/power.ts) is cut to a lower maximum as well (SetMaxPower U l.12183–12184).
  const kept = state?.kept?.mana;
  if (kept && kept.value > after.maxMana) kept.value = after.maxMana;
}
