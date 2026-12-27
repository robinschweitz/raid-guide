// What a unit is drawn as while it is transformed or shapeshifted (UNIT_FIELD_DISPLAYID away from its native display), for both pages' 3D view.
//
// - A transforming aura (SPELL_AURA_TRANSFORM 56): the display of its creature, Spell.dbc EffectMiscValue (AuraEffect::HandleAuraTransform,
//   SpellAuraEffects.cpp l.2311 on; creature_template_model). Of several models the server draws one at random (ObjectMgr::ChooseDisplayId):
//   here one by the unit's id, so that a moment looks the same each time it is shown.
// - A form (SPELL_AURA_MOD_SHAPESHIFT): Unit::GetModelForForm (Unit.cpp l.15129–15169): player_shapeshift_model by race and hair colour
//   (ObjectMgr::GetModelForShapeshift, ObjectMgr.cpp l.1889–1919; the raid's druids are night elves), else SpellShapeshiftForm.dbc's
//   Alliance model. A harmful transformation goes before a form (HandleAuraTransform's condition, l.2321).
// The dead have neither: their auras go (Unit::RemoveAllAurasOnDeath).

import { UNIT_FIELDS as F } from "../generated/protocol.ts";
import type { WorldObject } from "../world/WorldState.ts";

const FROGS = [901, 1924, 6295, 6297], VRYKUL = [31182, 31197];
/** Displays by transforming aura. */
export const TRANSFORMS: Readonly<Record<number, readonly number[]>> = {
  12826: [856, 857], 28272: [16358, 16357, 16356], 28271: [16361, 16360, 16359], // Polymorph (creature 16372), its pig (16371) and turtle (16377)
  51514: FROGS,                                           // Hex (13321)
  71604: [30993], 71704: [30993],                         // Mutated Strength, Create Concoction: the mutated professor (38216)
  // Deathbringer's Will, both versions: the shapes of the Taunka (38273, 38292), the Vrykul (38271) and the Iron Dwarves (29370).
  71484: [23643, 23653], 71485: VRYKUL, 71486: [31015], 71487: [26212], 71491: [26212], 71492: VRYKUL,
  71556: VRYKUL, 71557: [26212], 71558: [31015], 71559: [26212], 71560: VRYKUL, 71561: [23643, 23653],
  27792: [16031], 27795: [16031],                         // Spirit of Redemption (its form 32)
};
const HARMFUL: ReadonlySet<number> = new Set([12826, 28271, 28272, 51514]);

/** player_shapeshift_model for a night elf (race 4) by hair colour 0–7. */
const CAT = [29407, 29407, 29407, 29406, 29408, 29406, 892, 29405], BEAR = [29413, 29413, 29413, 29415, 29416, 29415, 29414, 29417];
/** SpellShapeshiftForm.dbc's Alliance model by form: Tree of Life, Travel, Ghost Wolf, Metamorphosis, Moonkin, Spirit of Redemption. */
const FORMS: Readonly<Record<number, number>> = { 2: 864, 3: 918, 16: 4613, 22: 25277, 31: 15374, 32: 16031 };

export function shapeOf(id: number, auras: readonly number[], form: number | undefined, hairColor = 0): number | undefined {
  const model = (models: readonly number[]) => models[id % models.length]!;
  const shape = form === 1 ? CAT[hairColor] ?? 892 : form === 5 || form === 8 ? BEAR[hairColor] ?? 2281 : form === undefined ? undefined : FORMS[form];
  let worn: readonly number[] | undefined;
  for (const spell of auras) if (TRANSFORMS[spell] && (HARMFUL.has(spell) || shape === undefined)) worn = TRANSFORMS[spell];
  return worn ? model(worn) : shape;
}

/** The aura a specialisation's form shows, which its sheet holds (no aura of the fight's): Shadowform. */
const FORM_AURAS: Readonly<Record<number, number>> = { 28: 15473 };
export const withForm = (auras: readonly number[], form: number | undefined): readonly number[] => {
  const own = form === undefined ? undefined : FORM_AURAS[form];
  return own === undefined || auras.includes(own) ? auras : [...auras, own];
};

/** Feign Death 5384 (aura 66): the server marks the unit as dead (SpellAuraEffects.cpp l.3051-3053: UNIT_DYNFLAG_DEAD 0x20). */
const FEIGN_DEATH = 5384, DYNFLAG_DEAD = 0x20;
export function setFeigned(object: WorldObject, auras: readonly number[]): void {
  object.fields.set(F.UNIT_DYNAMIC_FLAGS, auras.includes(FEIGN_DEATH) ? DYNFLAG_DEAD : 0);
}

/** The object's display: `shape`, or its own again; and its form (UNIT_FIELD_BYTES_2's fourth byte). */
export function setShape(object: WorldObject, shape: number | undefined, form = 0): void {
  const fields = object.fields, native = fields.get(F.UNIT_FIELD_NATIVEDISPLAYID);
  if (native === undefined) return;
  fields.set(F.UNIT_FIELD_DISPLAYID, shape ?? native);
  fields.set(F.UNIT_FIELD_BYTES_2, ((fields.get(F.UNIT_FIELD_BYTES_2) ?? 0) & 0xffffff) | (form << 24));
}
