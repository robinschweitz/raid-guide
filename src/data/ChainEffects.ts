// The beams of spells: SpellChainEffects.dbc, which a kit names in a CharProc of type 0 or 12 (Wow.exe 0x7265c0, on to the chain's
// creator 0x7fc5f0). 3.3.5a keeps 177-byte records of 48 fields (0x8b73b0): 39 of four bytes, five single bytes (alpha, red, green, blue,
// blend mode), then four of four bytes; Dbc reads whole four-byte fields only, so this reads the bytes itself. The fields' meanings after
// Onixaz/benilla-wotlk (benilla-formats spell_visual/chain_effects.rs), checked in Wow.exe where Beam.ts uses them.

/** What a row's flags do (column 8). */
export const CHAIN = {
  /** Column 9 gives the joints, not the length (0x9ab2e0). */
  fixedJoints: 0x1,
  /** Minor joints about major ones (0x9a9dc0). */
  hierarchy: 0x2,
  /** A joint whose time runs out takes a new place (0x9ab3b0). */
  jumps: 0x4,
  /** The wave winds about the beam (0x9a9b30). */
  spiral: 0x8,
  /** It goes on and off (0x9ab3b0). */
  flicker: 0x10,
  /** A stretch of it is lit and runs along it (0x9a9490); `loops`: again and again. */
  pulse: 0x20,
  loops: 0x40,
  /** One flat band (0x9aa210). */
  flat: 0x80,
  /** The texture repeats every `textureLength` yards; `tileOffset`: and is moved on by the length. */
  tiled: 0x100,
  tileOffset: 0x200,
  /** The wave starts at `wavePhase`, not anywhere (0x9a8ec0). */
  fixedPhase: 0x400,
} as const;

type Range = readonly [number, number];

export interface ChainEffect {
  id: number;
  segment: number;
  halfWidth: number;
  /** How far the joints stray: per yard of the beam, and in yards. */
  noise: number;
  radius: number;
  /** Texture lengths a second. */
  scroll: number;
  /** One hop's life, the wait before the first and between two (ms). */
  life: number;
  delay: number;
  stagger: number;
  texture: string;
  flags: number;
  joints: number;
  perMinor: number;
  perMajor: number;
  minorScale: number;
  majorScale: number;
  drift: number;
  smoothness: number;
  jump: Range;
  waveHeight: number;
  waveFrequency: number;
  waveSpeed: number;
  waveAngle: Range;
  waveSpin: Range;
  arcHeight: number;
  arcAngle: Range;
  arcSpin: Range;
  on: Range;
  off: Range;
  pulseSpeed: number;
  pulseLength: number;
  pulseFade: number;
  /** 0–1. */
  color: readonly [number, number, number, number];
  blend: number;
  /** The rows drawn with it. */
  combo: readonly number[];
  layer: number;
  textureLength: number;
  wavePhase: number;
}

const RECORD = 177, FIELDS = 48, HEADER = 20;
/** The most rows one beam draws, itself among them (0x7fc92a). */
const MAX_ROWS = 12;

/** A combined row's id: its bytes' low bits are kept in the high byte, so that no byte is 0 (0x9a8ce0). */
export function comboId(word: number): number {
  const bits = (word & 0xfefefefe) >>> 0;
  let high = (bits >>> 7) & 0x200000;
  high = ((high | (bits & 0x20000000)) >>> 3) | (bits & 0x2000000);
  high = ((high >>> 4) | (bits & 0x40000000)) >>> 3;
  high |= bits & 0x4000000;
  return ((high >>> 11) | ((((bits >>> 4) & 0xff800000) | bits) & 0xffffff)) >>> 0;
}

/** The table's rows by id. */
export function readChainEffects(bytes: Uint8Array): Map<number, ChainEffect> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(4, true), fields = view.getUint32(8, true), size = view.getUint32(12, true);
  if (view.getUint32(0, true) !== 0x43424457 || fields !== FIELDS || size !== RECORD) throw new Error(`SpellChainEffects.dbc has ${fields} fields in ${size} bytes, not ${FIELDS} in ${RECORD}`);
  const strings = HEADER + count * RECORD;
  const text = (offset: number): string => {
    let end = strings + offset;
    while (end < bytes.length && bytes[end] !== 0) end++;
    return new TextDecoder().decode(bytes.subarray(strings + offset, end));
  };
  const rows = new Map<number, ChainEffect>();
  for (let r = 0; r < count; r++) {
    const at = HEADER + r * RECORD;
    const f = (field: number) => view.getFloat32(at + field * 4, true);
    const i = (field: number) => view.getInt32(at + field * 4, true);
    const pair = (field: number): Range => [f(field), f(field + 1)];
    // The combined rows stand as words at the string's place, read past its end (0x7fc8ea).
    const combo: number[] = [], first = strings + view.getUint32(at + 161, true);
    for (let k = 0; k < MAX_ROWS - 1 && first + 4 * k + 4 <= bytes.length; k++) {
      const id = comboId(view.getUint32(first + 4 * k, true));
      if (!id) break;
      combo.push(id);
    }
    const byte = (k: number) => bytes[at + 156 + k]!;
    rows.set(i(0), {
      id: i(0), segment: f(1), halfWidth: f(2), noise: f(3), scroll: f(4), life: i(5), delay: i(6), texture: text(view.getUint32(at + 28, true)),
      flags: i(8), joints: i(9), radius: f(10), perMinor: i(11), perMajor: i(12), minorScale: f(13), majorScale: f(14), drift: f(15), smoothness: f(16),
      jump: pair(17), waveHeight: f(19), waveFrequency: f(20), waveSpeed: f(21), waveAngle: pair(22), waveSpin: pair(24), arcHeight: f(26),
      arcAngle: pair(27), arcSpin: pair(29), stagger: Math.trunc(f(31)), on: pair(32), off: pair(34), pulseSpeed: f(36), pulseLength: f(37), pulseFade: f(38),
      color: [byte(1) / 255, byte(2) / 255, byte(3) / 255, byte(0) / 255], blend: byte(4), combo,
      layer: view.getInt32(at + 165, true), textureLength: view.getFloat32(at + 169, true), wavePhase: view.getFloat32(at + 173, true),
    });
  }
  // The walk also ends at the first id without a row (0x7fc906).
  for (const [id, row] of rows) {
    const end = row.combo.findIndex((each) => !rows.has(each));
    if (end >= 0) rows.set(id, { ...row, combo: row.combo.slice(0, end) });
  }
  return rows;
}
