// A room's floor, baked from the client's map (decided 21 Nov 2026: a baked height field per room,
// RoomDef.ground). A grid of cells, each the list of floors there, highest first; a body stands on
// the highest one at most a step above its feet, as WorldView.groundAt decides it in the client.
// Baked in the tactics page (src/tactics/groundBake.ts) and stored as runs of equal cells.

/** The step a body climbs: the player's step-up height and the snap slack (src/world3d/Mover.ts, benilla-wotlk player/state.rs). */
export const STEP_UP = 1.0 + 1 / 36;

export interface HeightFieldBox {
  /** Map.dbc id the field was baked from. */
  map: number;
  /** The first cell's centre, the cell size (yd) and the cells per row and column. */
  x0: number; y0: number; step: number; nx: number; ny: number;
  /** The heights the bake searched between; floors outside are not the room's. */
  zLow: number; zHigh: number;
}

export interface HeightFieldData extends HeightFieldBox {
  /** base64 of records [repeat: LEB128][n: byte][n × int16 LE, z × 10], cells row-major, floors highest first. */
  runs: string;
}

export interface HeightField {
  /** The highest floor at (x, y) at most a step above `nearZ`; undefined off the floor or outside the field. */
  at(x: number, y: number, nearZ: number): number | undefined;
}

const key = (floors: readonly number[]) => floors.map((z) => Math.round(z * 10)).join(",");

/** Encodes cells (row-major, each its floors) as runs of equal cells. */
export function encodeHeightField(box: HeightFieldBox, cells: readonly (readonly number[])[]): HeightFieldData {
  if (cells.length !== box.nx * box.ny) throw new Error(`a ${box.nx}×${box.ny} field has ${box.nx * box.ny} cells, not ${cells.length}`);
  const bytes: number[] = [];
  for (let c = 0; c < cells.length;) {
    const here = key(cells[c]!);
    let repeat = 1;
    while (c + repeat < cells.length && key(cells[c + repeat]!) === here) repeat++;
    for (let r = repeat; ; ) { const b = r & 0x7f; r >>>= 7; bytes.push(r ? b | 0x80 : b); if (!r) break; }
    const floors = [...cells[c]!].sort((a, b) => b - a);
    if (floors.length > 255) throw new Error(`a cell holds ${floors.length} floors`);
    bytes.push(floors.length);
    for (const z of floors) { const q = Math.round(z * 10); bytes.push(q & 0xff, (q >> 8) & 0xff); }
    c += repeat;
  }
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.slice(i, i + 0x8000));
  return { ...box, runs: btoa(text) };
}

/** Decodes a baked field once; `at` is then a lookup. */
export function heightField(data: HeightFieldData): HeightField {
  const raw = atob(data.runs);
  const cells = data.nx * data.ny;
  const start = new Uint32Array(cells + 1);
  const zs: number[] = [];
  let c = 0;
  for (let p = 0; p < raw.length;) {
    let repeat = 0;
    for (let shift = 0; ; shift += 7) { const b = raw.charCodeAt(p++); repeat |= (b & 0x7f) << shift; if (!(b & 0x80)) break; }
    const n = raw.charCodeAt(p++);
    const floors: number[] = [];
    for (let k = 0; k < n; k++, p += 2) { const q = raw.charCodeAt(p) | (raw.charCodeAt(p + 1) << 8); floors.push((q << 16 >> 16) / 10); }
    for (let r = 0; r < repeat; r++, c++) { start[c] = zs.length; zs.push(...floors); }
  }
  if (c !== cells) throw new Error(`the field holds ${c} cells, not ${cells}`);
  start[cells] = zs.length;
  const heights = Float64Array.from(zs);
  return {
    at(x, y, nearZ) {
      const i = Math.round((x - data.x0) / data.step), j = Math.round((y - data.y0) / data.step);
      if (i < 0 || j < 0 || i >= data.nx || j >= data.ny) return undefined;
      const cell = j * data.nx + i, top = nearZ + STEP_UP;
      for (let k = start[cell]!; k < start[cell + 1]!; k++) if (heights[k]! <= top) return heights[k]!;
      return undefined;
    },
  };
}
