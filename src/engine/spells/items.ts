// The items a runner carries: a count per item_template entry on the unit (Unit.items), the starting ones from its spec (specs.ts
// SpecDef.carry). Spell::CheckItems' reagent, cast-item and CREATE_ITEM store parts (S l.7493–7740), TakeReagents (S l.5737–5783),
// TakeCastItem (S l.5437–5490), DoCreateItem's count (SE l.1739–1790) and an item spell's cooldown (P l.11111–11145). Bags, bank,
// soulbound and trade are not modelled: a player's bags hold anything (EQUIP_ERR_INVENTORY_FULL is never met).

import type { Unit } from "../types.ts";
import { ATTR, AURA_EFFECTS, carriedItem, carriedItems, hasAttr, type SpellInfo } from "./data.ts";
import { auraEffectsOfType } from "./mods.ts";
import { casterState, type CasterState } from "./state.ts";

/** SPELL_AURA_NO_REAGENT_USE (SpellAuraDefines.h). */
const NO_REAGENT_USE = 256;
/**
 * Player::CanNoReagentCast (P l.12899–12914; the Demonology Warlock's Decimation 63167 on Soul Fire, 18 Dec 2026): the spell's family flags
 * against PLAYER_NO_REAGENT_COST_1, which AuraEffect::HandleNoReagentUseAura (SAE l.5150–5169) sets to the OR of the SpellClassMask of every
 * NO_REAGENT_USE effect the player holds. The flags only, no family check (flag96 &). SPELL_ATTR5_NO_REAGENT_COST_WITH_AURA with
 * UNIT_FLAG_PREPARATION (l.12902–12903) is an arena's: no runner has the flag.
 */
export function canNoReagentCast(caster: Unit, spell: SpellInfo): boolean {
  const mask = [0, 0, 0];
  for (const e of auraEffectsOfType(caster, NO_REAGENT_USE)) for (let i = 0; i < 3; i++) mask[i]! |= e.classMask[i]!;
  return ((spell.familyFlags[0] & mask[0]!) | (spell.familyFlags[1] & mask[1]!) | (spell.familyFlags[2] & mask[2]!)) !== 0;
}

/** Player::GetItemCount. */
export const itemCount = (unit: Unit, entry: number): number => unit.items?.[entry] ?? 0;

/**
 * The item whose on-use spell this is (the cast's m_CastItem), or null for a spell cast without an item: the first carried item in entry order
 * whose on-use spell it is, looked up in an index kept per item table (the table is data, never changed in place; the engine-speed criterion,
 * 13 Dec 2026: every cast check asked it by walking the table).
 */
const USE_INDEX = new WeakMap<object, ReadonlyMap<number, number>>();
export function castItemOf(spell: number): number | null {
  const items = carriedItems();
  let index = USE_INDEX.get(items);
  if (!index) {
    const built = new Map<number, number>();
    for (const [entry, item] of Object.entries(items)) if (item.use?.spell !== undefined && !built.has(item.use.spell)) built.set(item.use.spell, Number(entry));
    USE_INDEX.set(items, (index = built));
  }
  return index.get(spell) ?? null;
}

/**
 * Player::CanStoreNewItem's limits for `count` more of `entry`: its maxcount (EQUIP_ERR_CANT_CARRY_MORE_OF_THIS) and its ItemLimitCategory's
 * quantity over every item of the category (EQUIP_ERR_ITEM_MAX_LIMIT_CATEGORY_COUNT_EXCEEDED). Free bag space is not modelled.
 */
export function canStore(unit: Unit, entry: number, count: number): boolean {
  const item = carriedItem(entry);
  if (item.maxCount > 0 && itemCount(unit, entry) + count > item.maxCount) return false;
  if (item.limitCategory) {
    let held = 0;
    for (const [other, def] of Object.entries(carriedItems())) if (def.limitCategory === item.limitCategory) held += itemCount(unit, Number(other));
    if (held + count > item.limitCount!) return false;
  }
  return true;
}

/** Player::StoreNewItem of `count` (DoCreateItem: at least 1, at most GetMaxStackSize, SE l.1786–1789). */
export function addItem(unit: Unit, entry: number, count: number): void {
  const n = Math.min(Math.max(count, 1), Math.max(carriedItem(entry).stackable, 1));
  if (!canStore(unit, entry, n)) throw new Error(`${unit.name}: cannot store ${n} of item ${entry} (CheckItems refuses such a cast first)`);
  (unit.items ??= {})[entry] = itemCount(unit, entry) + n;
}

/** Player::DestroyItemCount. */
function destroyItems(unit: Unit, entry: number, count: number): void {
  const left = itemCount(unit, entry) - count;
  if (left < 0) throw new Error(`${unit.name}: destroys ${count} of item ${entry} but holds ${itemCount(unit, entry)}`);
  if (left === 0) delete unit.items![entry]; else unit.items![entry] = left;
}

/**
 * Spell::CheckItems (S l.7493–7740) for a player's untriggered cast: its cast item held (SPELL_FAILED_ITEM_NOT_READY, l.7511–7524), the
 * reagents, counting the cast item once more when it is one of them and is used up (SPELL_FAILED_REAGENTS, l.7605–7645), and a CREATE_ITEM
 * effect's item storable at the explicit target or the caster (l.7697–7735: without an ItemLimitCategory SPELL_FAILED_DONT_REPORT with
 * EQUIP_ERR_CANT_CARRY_MORE_OF_THIS, whose client text is ERR_ITEM_MAX_COUNT; with one SPELL_FAILED_TOO_MANY_OF_ITEM). The SpellCastResult
 * (a GlobalStrings key) or null. A creature's cast is not asked (l.7499–7509). Totems and spell focus are none of the kits'.
 */
export function checkItems(caster: Unit, spell: SpellInfo, target: Unit | null): string | null {
  if (caster.kind !== "player") return null;
  const castItem = castItemOf(spell.id);
  if (castItem !== null && itemCount(caster, castItem) < 1) return "SPELL_FAILED_ITEM_NOT_READY";
  // No item target: the required item must be equipped (S l.7595–7602, Player::HasItemFitToSpellRequirements P l.12825–12860), for a weapon
  // class spell (17 Dec 2026: Backstab and Ambush need a dagger; the Combat Rogue wears axes, Gear.ts). An armour-class requirement (a shield)
  // is left as it was [I].
  if (spell.itemClass === ITEM_CLASS_WEAPON && !hasWeaponFitToSpell(caster, spell)) return "SPELL_FAILED_EQUIPPED_ITEM_CLASS";
  // checkReagents (S l.7607): not when CanNoReagentCast.
  if (!canNoReagentCast(caster, spell)) for (const [entry, count] of spell.cast.reagents ?? []) {
    const usedUp = castItem === entry && (carriedItem(entry).use?.charges ?? 0) < 0;
    if (itemCount(caster, entry) < count + (usedUp ? 1 : 0)) return "SPELL_FAILED_REAGENTS";
  }
  for (const e of spell.effects) {
    if (e.effect !== CREATE_ITEM || !e.item) continue;
    const at = target?.kind === "player" ? target : caster;
    const item = carriedItem(e.item);
    if (!canStore(at, e.item, Math.min(Math.max(e.points, 1), Math.max(item.stackable, 1)))) return item.limitCategory ? "SPELL_FAILED_TOO_MANY_OF_ITEM" : "ERR_ITEM_MAX_COUNT";
  }
  // The weapon presence of SPELL_ATTR3_REQUIRES_MAIN_HAND_WEAPON and _OFF_HAND_WEAPON (S l.8059–8090; as cast.ts weaponRefusal for a triggered cast).
  if (spell.itemClass >= 0) {
    if (hasAttr(spell, ATTR.REQUIRES_MAIN_HAND_WEAPON) && !fitsSpell(caster.sheet?.mainHand, spell)) return "SPELL_FAILED_EQUIPPED_ITEM_CLASS_MAINHAND";
    if (hasAttr(spell, ATTR.REQUIRES_OFF_HAND_WEAPON) && !fitsSpell(caster.sheet?.offHand, spell)) return "SPELL_FAILED_EQUIPPED_ITEM_CLASS_OFFHAND";
  }
  return null;
}

/** ITEM_CLASS_WEAPON (ItemTemplate.h). */
const ITEM_CLASS_WEAPON = 2;
/** INVTYPE_WEAPON, INVTYPE_WEAPONMAINHAND, INVTYPE_WEAPONOFFHAND (ItemTemplate.h). */
const INVTYPE_WEAPON = 13, INVTYPE_WEAPONMAINHAND = 21, INVTYPE_WEAPONOFFHAND = 22;
/**
 * Item::IsFitToSpellRequirements for a weapon (Item.cpp l.878–911): the spell's item class and subclass mask, then its inventory type mask,
 * which a one-hander (INVTYPE_WEAPON) passes when the mask holds the main or the off hand (l.902–905). The vellum case is enchanting's only.
 */
const fitsSpell = (w: { subclass: number; inventoryType: number } | null | undefined, spell: SpellInfo): boolean => {
  if (!w || spell.itemClass !== ITEM_CLASS_WEAPON) return false;
  if (spell.itemSubclassMask !== 0 && (spell.itemSubclassMask & (1 << w.subclass)) === 0) return false;
  if (spell.itemInventoryMask === 0) return true;
  if (w.inventoryType === INVTYPE_WEAPON && (spell.itemInventoryMask & ((1 << INVTYPE_WEAPONMAINHAND) | (1 << INVTYPE_WEAPONOFFHAND)))) return true;
  return (spell.itemInventoryMask & (1 << w.inventoryType)) !== 0;
};
/**
 * HasItemFitToSpellRequirements' weapon case (P l.12834–12860): a usable item in the main-hand, off-hand or ranged slot fit to the spell;
 * else, for a spell that is not passive, with no fitting item in those slots at all, any aura effect passes (l.12841–12857: disarmed auras
 * such as Bladestorm). The sheet's weapons are the usable ones (no disarm or broken item is modelled).
 */
function hasWeaponFitToSpell(caster: Unit, spell: SpellInfo): boolean {
  const sheet = caster.sheet;
  if (fitsSpell(sheet?.mainHand, spell) || fitsSpell(sheet?.offHand, spell) || fitsSpell(sheet?.ranged, spell)) return true;
  return !hasAttr(spell, ATTR.PASSIVE) && spell.effects.some((e) => AURA_EFFECTS.has(e.effect));
}

/** SPELL_EFFECT_CREATE_ITEM. */
export const CREATE_ITEM = 24;

/**
 * Spell::_cast's TakeReagents (S l.4069–4074, after TakePower, before the effects) and TakeCastItem (S l.4152 for a missile, l.4300 after
 * handle_immediate): the reagents, and the cast item's charges when its template has any (S l.5463–5488): the item's charges (the template's
 * at creation, Item::Create) one nearer to 0, kept on the item only when its stack size is 1 (l.5479–5480, Unit.itemCharges); an expendable
 * item (negative charges) is used up at 0 (l.5490–5500: one of it destroyed). The Fel Healthstone's −1 goes at its first use, the Mana
 * Sapphire's −3 at its third (17 Dec 2026). An item of positive charges keeps itself at 0: not built, none carried has one. The charges are
 * the first item's of its entry: two expendable items of one entry with charges above 1 are not built (an ItemLimitCategory keeps each carried
 * one single).
 */
export function takeItems(caster: Unit, spell: SpellInfo): void {
  if (caster.kind !== "player") return;
  // TakeReagents returns early when CanNoReagentCast (S l.5753–5754).
  if (!canNoReagentCast(caster, spell)) for (const [entry, count] of spell.cast.reagents ?? []) destroyItems(caster, entry, count);
  const castItem = castItemOf(spell.id);
  if (castItem === null) return;
  const item = carriedItem(castItem), charges = item.use!.charges;
  if (charges > 0) throw new Error(`item ${castItem}: an item with positive charges (TakeCastItem S l.5463–5490) is not built`);
  if (charges === 0) return;
  if (charges < -1 && itemCount(caster, castItem) > 1) throw new Error(`${caster.name}: two items ${castItem} of ${-charges} charges each (one charge count per entry) are not built`);
  const left = (caster.itemCharges?.[castItem] ?? charges) + 1;
  if (left === 0) {
    destroyItems(caster, castItem, 1);
    if (caster.itemCharges) delete caster.itemCharges[castItem];
  } else if (item.stackable === 1) (caster.itemCharges ??= {})[castItem] = left;
}

/** Whether the spell is a potion's (its cast item ItemTemplate::IsPotion). */
export const isPotionSpell = (spell: number): boolean => { const item = castItemOf(spell); return item !== null && carriedItem(item).potion === true; };
/**
 * Spell::CheckCast's potion test (S l.5909–5911, SPELL_FAILED_NOT_READY): a potion while m_lastPotionId is set, "using a potion in combat for the
 * 2nd+ time. Cooldown is added only after caster gets out of combat".
 */
export const potionHeld = (caster: Unit, spell: number): boolean => casterState(caster)?.lastPotion !== undefined && isPotionSpell(spell);
/**
 * A potion's cooldown: SendSpellCooldown keeps its item in m_lastPotionId and adds none (S l.4528–4534); Player::UpdatePotionCooldown starts it
 * as soon as the player is out of combat (PlayerUpdates.cpp l.1580–1611, asked at the spell's finish S l.4710 and when the combat ends, Unit.cpp
 * l.10497): the item's category time on its spell and on every other potion's of the category (AddSpellAndCategoryCooldowns P l.11198–11240;
 * ObjectMgr.cpp l.3886 puts the item spells in their item's category).
 */
export function potionUsed(state: CasterState, spell: number, at: number): void {
  state.lastPotion = castItemOf(spell)!;
  if (!state.inCombat) startPotionCooldown(state, at);
}
export function startPotionCooldown(state: CasterState, at: number): void {
  if (state.lastPotion === undefined) return;
  const use = carriedItem(state.lastPotion).use!;
  delete state.lastPotion;
  for (const item of Object.values(carriedItems())) if (item.potion && item.use?.category === use.category) state.cooldowns[item.use.spell] = at + use.categoryCooldown;
}

/**
 * An item spell's cooldown (Player::AddSpellAndCategoryCooldowns P l.11122–11145): the item's own spell cooldown, else its category's,
 * when the item gives either; null when the spell's own apply (no cast item, or an item without them). A category cooldown shared by
 * several spells is not built: each item spell keeps its own.
 */
export function itemCooldownOf(spell: number): number | null {
  const castItem = castItemOf(spell);
  const use = castItem === null ? undefined : carriedItem(castItem).use;
  if (!use || (use.cooldown < 0 && use.categoryCooldown < 0)) return null;
  return use.cooldown > 0 ? use.cooldown : Math.max(use.categoryCooldown, 0);
}
