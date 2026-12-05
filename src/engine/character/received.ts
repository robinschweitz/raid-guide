// The buffs a unit receives from others (stage S5a2, docs/superpowers/specs/2026-12-02-raid-buffs-s5-design.md "One sheet path for
// everyone"): an input of its sheet that may change mid-fight. The sheet is made again (sheetMemo), the maximum health moved as
// UpdateMaxHealth and SetMaxHealth do (U l.12069–12105: the health cut to a lower maximum, l.12103–12104), the mana as SetMaxPower does
// (U l.12158–12185: the power cut to a lower maximum, l.12183–12184). The same path serves runner and model units; there is no handler
// per aura type.

import type { Unit, World } from "../types.ts";
import { sheetMemo, type CharacterInput, type Sheet } from "./sheet.ts";
import { maxHealthAfter } from "../spells/stamina.ts";
import { casterState } from "../spells/state.ts";
import { AURA_EFFECTS, procOf, recordOf, scriptNamesOf } from "../spells/data.ts";
import { PERIODIC_AURAS } from "../spells/cast.ts";

/** One received buff: its spell, its provider (a unit id; null: a fixed set), its caster's amounts by effect, the area effects in range (a bit mask). */
export interface Received { spell: number; from: number | null; amounts?: Readonly<Record<number, number>>; mask?: number }

/** The unit's own input with this received set: the buffs in the set's order, the caster's amounts and masks where given. */
export function receivedInput(base: CharacterInput, list: readonly Received[]): CharacterInput {
  const { buffs: _b, buffAmounts: _a, buffMasks: _m, ...own } = base;
  const amounts = Object.fromEntries(list.filter((r) => r.amounts).map((r) => [r.spell, r.amounts!]));
  const masks = Object.fromEntries(list.filter((r) => r.mask !== undefined).map((r) => [r.spell, r.mask!]));
  return { ...own, buffs: list.map((r) => r.spell), ...(Object.keys(amounts).length ? { buffAmounts: amounts } : {}), ...(Object.keys(masks).length ? { buffMasks: masks } : {}) };
}

const same = (a: readonly Received[], b: readonly Received[]): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * What a received spell would need that the runner does not build on a received buff: a proc entry or a proc trigger aura, a periodic
 * effect (the passives' ticks are set once at enableCaster, runner.ts passiveTimers), a script. An error naming the spell. A model unit
 * (no caster state) reads only its sheet's numbers, so it takes any received spell with a record.
 */
function checkReceivable(unit: Unit, spell: number): void {
  const record = recordOf(spell);
  if (!record) throw new Error(`${unit.name}: received buff ${spell} has no record (tools/character-data.ts)`);
  if (!casterState(unit)) return;
  if (procOf(spell) || record.procFlags) throw new Error(`${unit.name}: received buff ${spell} has a proc entry: a proc on a received buff is not built`);
  if (record.effects.some((e) => AURA_EFFECTS.has(e.effect) && PERIODIC_AURAS.has(e.aura))) throw new Error(`${unit.name}: received buff ${spell} has a periodic effect: not built`);
  const scripts = scriptNamesOf(spell);
  if (scripts.length) throw new Error(`${unit.name}: received buff ${spell} has a script (${scripts.join(", ")}): not built`);
}

/**
 * The unit receives `list` from `at` on: its sheet made again from its own input with the set; the maximum health moved (maxHealthAfter:
 * the fight parts held), the health cut to a lower one; a runner's maximum mana set to the sheet's, its mana cut to a lower one. The same
 * set again does nothing. A Death Knight's maximum runic power that moves is not built: an error (no provider's buff moves it).
 */
export function setReceived(_world: World, unit: Unit, list: readonly Received[], _at: number): void {
  if (!unit.sheet) throw new Error(`${unit.name}: received buffs need a sheet`);
  if (unit.received && same(unit.received, list)) return;
  for (const r of list) if (!unit.received?.some((x) => x.spell === r.spell)) checkReceivable(unit, r.spell);
  const before: Sheet = unit.sheet;
  const after = sheetMemo(receivedInput(before.input, list));
  const state = casterState(unit);
  if (state && unit.cls === "deathknight" && after.maxRunicPower !== before.maxRunicPower)
    throw new Error(`${unit.name}: a received buff that moves the maximum runic power (${before.maxRunicPower} to ${after.maxRunicPower}) is not built`);
  unit.received = list.map((r) => ({ ...r }));
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  unit.sheet = after;
  if (state && unit.cls !== "deathknight") {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
}
