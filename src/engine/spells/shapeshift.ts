// SpellInfo::CheckShapeshift (SI l.1468–1520) over a spell's record and the form's SpellShapeshiftForm flags1: a leaf (no JSON import),
// so that tools/character-data.ts (the provider table, stage S5a1) and castable.ts (the runner) use one check. castable.ts's
// checkShapeshift comment holds the rule's lines; this is its body, unchanged.

/** SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (SD l.386), SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (SD l.463). */
const NOT_SHAPESHIFTED = 0x00010000, ALLOW_WHILE_NOT_SHAPESHIFTED = 0x00080000;
/** SpellShapeshiftForm.dbc's flags1: SHAPESHIFT_FLAG_STANCE 0x1, SHAPESHIFT_FLAG_CAN_ONLY_CAST_SHAPESHIFT_SPELLS 0x400 (UnitDefines.h l.107, l.117). */
const SHAPESHIFT_FLAG_STANCE = 0x1, CAN_ONLY_CAST_SHAPESHIFT_SPELLS = 0x400;

/** What CheckShapeshift reads of a spell: Stances, StancesNot, Attributes and AttributesEx1–7 (AttributesEx2 is index 1). */
export interface ShapeshiftRecord { stances: number; stancesNot: number; attributes: number; attributesEx: readonly number[] }

/** CheckShapeshift for `form` (0 none) with its flags1 (`formFlags`, 0 without a form): null, or "shapeshift". */
export function checkShapeshiftWith(spell: ShapeshiftRecord, form: number, formFlags: number): "shapeshift" | null {
  const mask = form ? 1 << (form - 1) : 0;
  if (mask & spell.stancesNot) return "shapeshift";
  if (mask & spell.stances) return null;
  if (form && !(formFlags & SHAPESHIFT_FLAG_STANCE)) { if ((spell.attributes & NOT_SHAPESHIFTED) || spell.stances !== 0) return "shapeshift"; }
  else if (!((spell.attributesEx[1] ?? 0) & ALLOW_WHILE_NOT_SHAPESHIFTED) && spell.stances !== 0) return "shapeshift";
  if (formFlags & CAN_ONLY_CAST_SHAPESHIFT_SPELLS) return "shapeshift";
  return null;
}
