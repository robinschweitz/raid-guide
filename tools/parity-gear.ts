// The reference character's gear (tools/parity-character.ts, stage S7b Task 1): the slots a class:role wears from training/Gear.ts
// (GEAR, then JEWELRY), in equip order, and the slots a read of the character still misses. Pure: the drive is parity-character.ts.
import { GEAR, JEWELRY } from "../src/training/Gear.ts";

export interface GearSlot { slot: number; item: number }
/** GEAR's slots, then JEWELRY's, each in slot order (inventory slots: 1 head … 18 ranged). A key without gear is an error. */
export function gearSlots(key: string): GearSlot[] {
  const gear = GEAR[key], jewelry = JEWELRY[key];
  if (!gear && !jewelry) throw new Error(`no gear for ${key} (src/training/Gear.ts)`);
  const of = (r: Readonly<Record<number, number>> | undefined): GearSlot[] =>
    Object.entries(r ?? {}).map(([slot, item]) => ({ slot: Number(slot), item })).sort((a, b) => a.slot - b.slot);
  return [...of(gear), ...of(jewelry)];
}
/** The wanted slots whose worn item (GetInventoryItemID) is not the wanted one; extra worn slots are not checked. */
export function missingGear(want: readonly GearSlot[], worn: ReadonlyMap<number, number>): { slot: number; item: number; worn: number | null }[] {
  return want.filter((s) => worn.get(s.slot) !== s.item).map((s) => ({ ...s, worn: worn.get(s.slot) ?? null }));
}
