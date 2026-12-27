// The size of the circle the client draws under a selected unit (Textures\UnitSelectTexture.blp,
// projected onto the ground; set up at Wow.exe 0x7460c0, drawn for a unit at 0x725980, which spans the
// texture over the unit's position ± the radius kept at CGUnit +0xb0c).
//
// The radius (Wow.exe 0x720330):
//   box   = CreatureModelData.dbc fields 17..22 (GeoBox min x, y, z, max x, y, z) of the unit's display
//           (0x71ed80 through 0x717a20: CreatureDisplayInfo field 1 → CreatureModelData);
//   half  = half the box's diagonal across the ground: sqrt(width² + depth²) × 0.5 (0x9e2ec4);
//   f     = half × the unit's scale (its vtable +0x7c, 0x71c0e0: the model scale of 0x71c110 times
//           OBJECT_FIELD_SCALE_X; the further factor at +0x990, used when +0x98c is set, is a mount's, 0x73d5d0);
//   r     = sqrt(f), plus (f − 5)² × 0.06 when f > 5 (0x9ebf34, 0xa34c50);
//   r is at most 10 yards (0x9e30cc); a box with no width and no depth (both under 2^−22, 0x9ea27c)
//   gives 1.2 yards (0xa34c54).

export const SELECTION_MAX = 10;
export const SELECTION_DEFAULT = 1.2;

/** The selection circle's radius (yards) for a model box (GeoBox) and the unit's scale. */
export function selectionRadius(box: readonly [number, number, number, number, number, number], scale: number): number {
  const width = box[3] - box[0], depth = box[4] - box[1];
  const tiny = 2 ** -22;
  if (Math.abs(width) < tiny && Math.abs(depth) < tiny) return SELECTION_DEFAULT;
  const f = Math.hypot(depth, width) * 0.5 * scale;
  let r = Math.sqrt(f);
  if (f > 5) r = (f - 5) * (f - 5) * 0.06 + Math.sqrt(f);
  return Math.min(r, SELECTION_MAX);
}
