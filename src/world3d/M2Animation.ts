// M2 bones and animation (version 264, 3.3.5a): the skeleton, its tracks per animation, and the bone
// matrices at a moment of an animation.
//
// Layout from Onixaz/benilla-wotlk `benilla-m2` (lib.rs, timeline.rs): bones at header 0x2c, 0x58
// bytes each (key bone i32 at 0, flags at 4, parent i16 at 8, translation track at 0x10, rotation
// at 0x24 as four i16 per quaternion, `(v < 0 ? v + 32768 : v - 32767) / 32767`, scale at 0x38,
// pivot at 0x4c); a track is 0x14 bytes: interpolation u16, global sequence i16, then arrays of
// per-animation timestamp arrays (4) and value arrays (0x0c). Sequences at 0x1c, 0x40 bytes: id at
// 0, variation 2, duration 4, flags 0x0c (0x20: keys in this file, else in `<model><id>-<sub>.anim`;
// 0x40: an alias of the next), alias at 0x3e. Global sequences (durations) at 0x14.
//
// A bone's matrix: parent · T(pivot) · T(translation) · R(rotation) · S(scale) · T(−pivot). Keys are
// interpolated linearly (quaternions normalized); hermite and bezier tracks are read as linear.
// An animation without flag 0x20 keeps its keys in `<model><id, 4 digits>-<variation, 2 digits>.anim`:
// the counts and offsets stay in the M2's track arrays, the offsets pointing into that file (no header
// in 3.3.5a). `animFilePath` names it, `loadAnimFile` reads its keys into the skeleton's tracks.

export interface Track {
  globalSequence: number;
  /** Interpolation type 0: a key's value holds until the next key (Wow.exe 0x82af40, 0x82b0a0). */
  step?: boolean;
  /** Where the track's header is in the M2, for keys that arrive later in an .anim file. */
  source?: { at: number; components: number; kind: TrackKind };
  /** Per animation: key times (ms) and values (3 or 4 floats per key). */
  times: (Uint32Array | undefined)[];
  values: (Float32Array | undefined)[];
}

export interface Bone {
  /** Its key bone id (4 the spine, 6 the head, …), -1 for none. */
  key?: number;
  parent: number;
  flags: number;
  pivot: [number, number, number];
  translation: Track;
  rotation: Track;
  scale: Track;
}

export interface Sequence {
  id: number; variation: number; duration: number; flags: number;
  /** How often it is drawn among its variations (of 0x7fff), and the next variation's index (-1: the last). */
  frequency?: number; next?: number;
}

export interface Skeleton {
  bones: Bone[];
  sequences: Sequence[];
  globalSequences: number[];
  /** Sequences whose keys came from their .anim file (loadAnimFile). */
  loaded?: Set<number>;
}

/** How a track stores its values: floats, packed quaternion shorts, fixed-point shorts (/32767) or bytes. */
export type TrackKind = "float" | "quat16" | "fixed16" | "u8" | "u16";

const KIND_SIZE: Record<TrackKind, number> = { float: 4, quat16: 2, fixed16: 2, u8: 1, u16: 2 };

/**
 * An animated track (0x14 bytes: interpolation u16, global sequence i16, per-animation timestamp
 * arrays at 4, value arrays at 0x0c). A global-sequence track has one list; per-animation lists are
 * read only for animations whose keys are in this file (sequence flag 0x20).
 */
export function readTrack(bytes: Uint8Array, at: number, components: number, kind: TrackKind, sequences: readonly Sequence[]): Track {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const array = (offset: number) => [view.getUint32(offset, true), view.getUint32(offset + 4, true)] as const;
  const globalSequence = view.getInt16(at + 2, true), step = view.getUint16(at, true) === 0;
  const [timeLists, timeAt] = array(at + 4);
  const [valueLists, valueAt] = array(at + 0x0c);
  const times: (Uint32Array | undefined)[] = [];
  const values: (Float32Array | undefined)[] = [];
  const source = { at, components, kind };
  if (timeLists > 0x10000 || timeAt + timeLists * 8 > bytes.byteLength || valueAt + valueLists * 8 > bytes.byteLength) return { globalSequence, step, times, values, source };
  for (let i = 0; i < Math.min(timeLists, valueLists); i++) {
    if (globalSequence < 0 && i < sequences.length && (sequences[i]!.flags & 0x20) === 0) { times.push(undefined); values.push(undefined); continue; }
    const keys = readKeys(bytes, bytes, timeAt + i * 8, valueAt + i * 8, components, kind);
    times.push(keys?.times);
    values.push(keys?.values);
  }
  return { globalSequence, step, times, values, source };
}

/** One animation's keys: the counts and offsets at `timeEntry` / `valueEntry` of `header`, the data in `data`. */
function readKeys(header: Uint8Array, data: Uint8Array, timeEntry: number, valueEntry: number, components: number, kind: TrackKind): { times: Uint32Array; values: Float32Array } | undefined {
  const h = new DataView(header.buffer, header.byteOffset, header.byteLength);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const size = KIND_SIZE[kind];
  const [timeCount, timeOffset] = [h.getUint32(timeEntry, true), h.getUint32(timeEntry + 4, true)];
  const [valueCount, valueOffset] = [h.getUint32(valueEntry, true), h.getUint32(valueEntry + 4, true)];
  const count = Math.min(timeCount, valueCount);
  if (count === 0 || timeOffset + count * 4 > data.byteLength || valueOffset + count * components * size > data.byteLength) return undefined;
  const t = new Uint32Array(count);
  const v = new Float32Array(count * components);
  for (let k = 0; k < count; k++) {
    t[k] = view.getUint32(timeOffset + k * 4, true);
    for (let c = 0; c < components; c++) {
      const offset = valueOffset + (k * components + c) * size;
      if (kind === "float") v[k * components + c] = view.getFloat32(offset, true);
      else if (kind === "u8") v[k * components + c] = data[offset]!;
      else if (kind === "u16") v[k * components + c] = view.getUint16(offset, true);
      else {
        const raw = view.getInt16(offset, true);
        v[k * components + c] = kind === "quat16" ? (raw < 0 ? raw + 32768 : raw - 32767) / 32767 : raw / 32767;
      }
    }
  }
  return { times: t, values: v };
}

/** Whether a sequence's keys are in an .anim file that has not been read yet. */
export function needsAnimFile(skeleton: Skeleton, sequence: number): boolean {
  const record = skeleton.sequences[sequence];
  return record !== undefined && (record.flags & 0x20) === 0 && (record.flags & 0x40) === 0 && !skeleton.loaded?.has(sequence);
}

/** The .anim file of a sequence: `<model without .m2><id, 4 digits>-<variation, 2 digits>.anim`. */
export function animFilePath(modelPath: string, skeleton: Skeleton, sequence: number): string | undefined {
  const record = skeleton.sequences[sequence];
  if (!record) return undefined;
  const base = modelPath.replace(/\.m2$/i, "");
  return `${base}${String(record.id).padStart(4, "0")}-${String(record.variation).padStart(2, "0")}.anim`;
}

/** Reads a sequence's keys from its .anim file into every bone track (the counts and offsets in the M2). */
export function loadAnimFile(skeleton: Skeleton, m2: Uint8Array, sequence: number, anim: Uint8Array): void {
  const m2view = new DataView(m2.buffer, m2.byteOffset, m2.byteLength);
  for (const bone of skeleton.bones) {
    for (const track of [bone.translation, bone.rotation, bone.scale]) {
      if (!track.source || track.globalSequence >= 0) continue;
      const { at, components, kind } = track.source;
      const timeAt = m2view.getUint32(at + 8, true), valueAt = m2view.getUint32(at + 0x10, true);
      const lists = Math.min(m2view.getUint32(at + 4, true), m2view.getUint32(at + 0x0c, true));
      if (sequence >= lists) continue;
      const keys = readKeys(m2, anim, timeAt + sequence * 8, valueAt + sequence * 8, components, kind);
      while (track.times.length <= sequence) { track.times.push(undefined); track.values.push(undefined); }
      track.times[sequence] = keys?.times;
      track.values[sequence] = keys?.values;
    }
  }
  (skeleton.loaded ??= new Set()).add(sequence);
}

export function parseSkeleton(bytes: Uint8Array): Skeleton {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const array = (at: number) => [view.getUint32(at, true), view.getUint32(at + 4, true)] as const;
  const [globalCount, globalAt] = array(0x14);
  const globalSequences = Array.from({ length: globalCount }, (_, i) => view.getUint32(globalAt + i * 4, true));
  const [sequenceCount, sequenceAt] = array(0x1c);
  const sequences: Sequence[] = Array.from({ length: sequenceCount }, (_, i) => {
    const at = sequenceAt + i * 0x40;
    return { id: view.getUint16(at, true), variation: view.getUint16(at + 2, true), duration: view.getUint32(at + 4, true), flags: view.getUint32(at + 0x0c, true), frequency: view.getUint16(at + 0x10, true), next: view.getInt16(at + 0x3c, true) };
  });
  const track = (at: number, components: number, packed: boolean): Track => readTrack(bytes, at, components, packed ? "quat16" : "float", sequences);
  const [boneCount, boneAt] = array(0x2c);
  const bones: Bone[] = Array.from({ length: boneCount }, (_, i) => {
    const at = boneAt + i * 0x58;
    const pivot = [view.getFloat32(at + 0x4c, true), view.getFloat32(at + 0x50, true), view.getFloat32(at + 0x54, true)].map((v) => (Number.isNaN(v) ? 0 : v));
    return {
      key: view.getInt32(at, true), flags: view.getUint32(at + 4, true), parent: view.getInt16(at + 8, true), pivot: pivot as [number, number, number],
      translation: track(at + 0x10, 3, false), rotation: track(at + 0x24, 4, true), scale: track(at + 0x38, 3, false),
    };
  });
  return { bones, sequences, globalSequences };
}

/** The first sequence with this animation id (0 stand, 4 walk, 5 run), following aliases. */
export function findSequence(skeleton: Skeleton, id: number): number {
  let index = skeleton.sequences.findIndex((sequence) => sequence.id === id && sequence.variation === 0);
  if (index < 0) index = skeleton.sequences.findIndex((sequence) => sequence.id === id);
  return index;
}

/**
 * A track's value at a time of an animation, into `out`; false where it has no keys. An animation the track has no list for takes the
 * first one's (Wow.exe 0x82af40, 0x828680): an effect's colours are often given once, for its birth, hold and decay.
 */
export function sampleTrack(track: Track, sequence: number, time: number, globals: number[], components: number, out: number[]): boolean {
  let list = sequence < track.times.length ? sequence : 0;
  let t = time;
  if (track.globalSequence >= 0) {
    list = 0;
    const length = globals[track.globalSequence] ?? 0;
    t = length > 0 ? performance.now() % length : 0;
  }
  const times = track.times[list];
  const values = track.values[list];
  if (!times || !values || times.length === 0) return false;
  if (times.length === 1 || t <= times[0]!) { for (let c = 0; c < components; c++) out[c] = values[c]!; return true; }
  const last = times.length - 1;
  if (t >= times[last]!) { for (let c = 0; c < components; c++) out[c] = values[last * components + c]!; return true; }
  // The first key whose next one is not before `t`.
  let k = 0;
  for (let high = last - 1; k < high;) {
    const middle = (k + high) >> 1;
    if (times[middle + 1]! < t) k = middle + 1; else high = middle;
  }
  const span = times[k + 1]! - times[k]!;
  const f = track.step ? (t >= times[k + 1]! ? 1 : 0) : span > 0 ? (t - times[k]!) / span : 0;
  for (let c = 0; c < components; c++) out[c] = values[k * components + c]! + (values[(k + 1) * components + c]! - values[k * components + c]!) * f;
  if (components === 4) {
    // Keys of opposite sign are the same rotation; a linear blend between them would pass through 0.
    const dot = values[k * 4]! * values[(k + 1) * 4]! + values[k * 4 + 1]! * values[(k + 1) * 4 + 1]! + values[k * 4 + 2]! * values[(k + 1) * 4 + 2]! + values[k * 4 + 3]! * values[(k + 1) * 4 + 3]!;
    if (dot < 0) for (let c = 0; c < 4; c++) out[c] = values[k * 4 + c]! + (-values[(k + 1) * 4 + c]! - values[k * 4 + c]!) * f;
    const length = Math.sqrt(out[0]! * out[0]! + out[1]! * out[1]! + out[2]! * out[2]! + out[3]! * out[3]!) || 1;
    for (let c = 0; c < 4; c++) out[c] = out[c]! / length;
  }
  return true;
}

/** The camera's axes: to the right, up, and back toward the viewer (unit vectors). */
export interface CameraAxes { right: readonly number[]; up: readonly number[]; back: readonly number[] }

/** The camera's axes in the world, from the rows of a view-projection matrix (perspective or orthographic). */
export function cameraAxes(viewProjection: ArrayLike<number>): CameraAxes {
  const row = (i: number): number[] => unit([viewProjection[i]!, viewProjection[4 + i]!, viewProjection[8 + i]!]);
  const right = row(0), up = row(1);
  return { right, up, back: cross(right, up) };
}

/** World axes as a model placed by `matrix` (turned and evenly scaled) sees them. */
export function axesInModel(axes: CameraAxes, m: ArrayLike<number>): CameraAxes {
  const turn = (v: readonly number[]): number[] => unit([0, 4, 8].map((c) => m[c]! * v[0]! + m[c + 1]! * v[1]! + m[c + 2]! * v[2]!));
  return { right: turn(axes.right), up: turn(axes.up), back: turn(axes.back) };
}

function unit(v: number[]): number[] {
  const length = Math.hypot(v[0]!, v[1]!, v[2]!);
  return length > 2 ** -22 ? [v[0]! / length, v[1]! / length, v[2]! / length] : v;
}

function cross(a: readonly number[], b: readonly number[]): number[] {
  return [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
}

/** Bone flags: what of its parent a bone leaves out, and how it turns to the camera. */
const BONE = { ignoreTranslate: 0x1, ignoreScale: 0x2, ignoreRotation: 0x4, spherical: 0x8, lockX: 0x10, lockY: 0x20, lockZ: 0x40 } as const;

/**
 * A bone turned to the camera (flags 0x78, Wow.exe 0x82f0f0's switch; the client's matrices are in
 * view space, `axes` are the camera's in ours). Spherical: its own turn on the camera's axes, x to
 * the viewer, y right, z up; a locked axis keeps its direction, the second lies in the screen's
 * plane, the third is across both. The axes keep their lengths and the pivot its place.
 */
function faceCamera(target: Float32Array, own: readonly number[], flags: number, pivot: readonly number[], axes: CameraAxes): void {
  const [px, py, pz] = pivot as [number, number, number];
  const at = [0, 1, 2].map((r) => target[r]! * px + target[4 + r]! * py + target[8 + r]! * pz + target[12 + r]!);
  const column = (c: number): number[] => [target[c * 4]!, target[c * 4 + 1]!, target[c * 4 + 2]!];
  const lengths = [0, 1, 2].map((c) => Math.hypot(...(column(c) as [number, number, number])));
  const { right, up, back } = axes;
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  /** In the screen's plane, across `v`. */
  const across = (v: readonly number[], sign: number): number[] => {
    const x = dot(v, right) * sign, y = dot(v, up) * sign;
    return unit([0, 1, 2].map((i) => y * right[i]! - x * up[i]!));
  };
  let x: number[], y: number[], z: number[];
  if (flags & BONE.spherical) {
    [x, y, z] = [0, 1, 2].map((c) => unit([0, 1, 2].map((i) => own[c * 4]! * back[i]! + own[c * 4 + 1]! * right[i]! + own[c * 4 + 2]! * up[i]!))) as [number[], number[], number[]];
  } else if (flags & BONE.lockX) { x = unit(column(0)); y = across(x, 1); z = cross(x, y); }
  else if (flags & BONE.lockY) { y = unit(column(1)); x = across(y, -1); z = cross(x, y); }
  else { z = unit(column(2)); y = across(z, 1); x = cross(y, z); }
  [x, y, z].forEach((axis, c) => { for (let r = 0; r < 3; r++) target[c * 4 + r] = axis[r]! * lengths[c]!; });
  for (let r = 0; r < 3; r++) target[12 + r] = at[r]! - (target[r]! * px + target[4 + r]! * py + target[8 + r]! * pz);
}

/** The parent's matrix (at `at` in `all`) as a bone that leaves out some of it takes it (flags 0x7, 0x82f0f0), into `out`: the pivot stays where the parent carries it. */
function parentFor(all: Float32Array, at: number, flags: number, pivot: readonly number[], out: Float32Array): Float32Array {
  for (let k = 0; k < 16; k++) out[k] = all[at + k]!;
  for (let c = 0; c < 3; c++) {
    const i = at + c * 4;
    const length = Math.sqrt(all[i]! * all[i]! + all[i + 1]! * all[i + 1]! + all[i + 2]! * all[i + 2]!);
    for (let r = 0; r < 3; r++) {
      const direction = flags & BONE.ignoreRotation ? Number(r === c) : length > 2 ** -22 ? all[i + r]! / length : all[i + r]!;
      if (flags & (BONE.ignoreRotation | BONE.ignoreScale)) out[c * 4 + r] = direction * (flags & BONE.ignoreScale ? 1 : length);
    }
  }
  const px = pivot[0]!, py = pivot[1]!, pz = pivot[2]!;
  for (let r = 0; r < 3; r++) {
    out[12 + r] = flags & BONE.ignoreTranslate ? 0
      : all[at + r]! * px + all[at + 4 + r]! * py + all[at + 8 + r]! * pz + all[at + 12 + r]! - (out[r]! * px + out[4 + r]! * py + out[8 + r]! * pz);
  }
  return out;
}

/** An animation some bones play in place of the body's (marked in `bones`): a swing on the upper body of a running unit. */
export interface Layer { bones: Uint8Array; sequence: number; time: number }

/**
 * The bone matrices (column-major 4 × 4 each) at `time` ms into animation `sequence`; `axes`: the
 * camera's axes in the model's space, for the bones that turn to it (without them they stay as animated).
 */
export function boneMatrices(skeleton: Skeleton, sequence: number, time: number, out = new Float32Array(skeleton.bones.length * 16), axes?: CameraAxes, over?: Layer): Float32Array {
  // A raid's frame poses some 20 000 bones: nothing is made anew per bone.
  const t = POSED.t, r = POSED.r, s = POSED.s, m = POSED.m, globals = skeleton.globalSequences, bones = skeleton.bones;
  for (let i = 0; i < bones.length; i++) {
    const bone = bones[i]!, flags = bone.flags, pivot = bone.pivot;
    t[0] = t[1] = t[2] = 0; r[0] = r[1] = r[2] = 0; r[3] = 1; s[0] = s[1] = s[2] = 1;
    const layered = over !== undefined && over.bones[i] !== 0 && over.bones[i] !== undefined;
    const from = layered ? over.sequence : sequence, at = layered ? over.time : time;
    if (from >= 0) {
      sampleTrack(bone.translation, from, at, globals, 3, t);
      sampleTrack(bone.rotation, from, at, globals, 4, r);
      sampleTrack(bone.scale, from, at, globals, 3, s);
    }
    const px = pivot[0], py = pivot[1], pz = pivot[2];
    const x = r[0]!, y = r[1]!, z = r[2]!, w = r[3]!, sx = s[0]!, sy = s[1]!, sz = s[2]!;
    // R · S as columns, then the translation: pivot + t − (R·S)·pivot (the bottom row stays 0, 0, 0, 1).
    m[0] = (1 - 2 * (y * y + z * z)) * sx; m[1] = (2 * (x * y + z * w)) * sx; m[2] = (2 * (x * z - y * w)) * sx;
    m[4] = (2 * (x * y - z * w)) * sy; m[5] = (1 - 2 * (x * x + z * z)) * sy; m[6] = (2 * (y * z + x * w)) * sy;
    m[8] = (2 * (x * z + y * w)) * sz; m[9] = (2 * (y * z - x * w)) * sz; m[10] = (1 - 2 * (x * x + y * y)) * sz;
    m[12] = px + t[0]! - (m[0]! * px + m[4]! * py + m[8]! * pz);
    m[13] = py + t[1]! - (m[1]! * px + m[5]! * py + m[9]! * pz);
    m[14] = pz + t[2]! - (m[2]! * px + m[6]! * py + m[10]! * pz);
    const to = i * 16;
    if (bone.parent >= 0 && bone.parent < i) {
      let p: Float32Array = out, o = bone.parent * 16;
      if (flags & 0x7) { p = parentFor(out, o, flags, pivot, POSED.parent); o = 0; }
      for (let row = 0; row < 4; row++) {
        const a = p[o + row]!, b = p[o + 4 + row]!, c = p[o + 8 + row]!, d = p[o + 12 + row]!;
        out[to + row] = a * m[0]! + b * m[1]! + c * m[2]!;
        out[to + 4 + row] = a * m[4]! + b * m[5]! + c * m[6]!;
        out[to + 8 + row] = a * m[8]! + b * m[9]! + c * m[10]!;
        out[to + 12 + row] = a * m[12]! + b * m[13]! + c * m[14]! + d;
      }
    } else for (let k = 0; k < 16; k++) out[to + k] = m[k]!;
    if (axes && flags & 0x78) faceCamera(out.subarray(to, to + 16), m, flags, pivot, axes);
  }
  return out;
}

/** What `boneMatrices` works in: a bone's move, turn and size, its matrix (whose bottom row never changes) and its parent's as it takes it. */
const POSED = { t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1], m: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], parent: new Float32Array(16) };

/** Whether any bone turns to the camera (`boneMatrices`' `axes`). */
export const facesCamera = (skeleton: Skeleton): boolean => skeleton.bones.some((bone) => (bone.flags & 0x78) !== 0);

/** An attachment point: the bone it rides and its place in the model's bind pose. */
export interface Attachment { bone: number; position: [number, number, number] }

/** The id parseAttachments keeps a model's $CSL event under, beside the client's attachment ids (below 60). */
export const CASTING_HAND = 1000;

/**
 * A model's attachment points by id (1 right hand, 2 left hand, 0 shield arm, 5/6 shoulders,
 * 11 helm, 26–33 the sheaths): the v264 header's attachments at 0xF0 (count, offset), each 0x28
 * bytes: id u32, bone u16, unknown u16, position 3 floats, then an animated "show" track.
 */
export function parseAttachments(bytes: Uint8Array): Map<number, Attachment> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const points = new Map<number, Attachment>();
  if (bytes.byteLength < 0xf8) return points;
  const count = view.getUint32(0xf0, true), offset = view.getUint32(0xf4, true);
  if (offset + count * 0x28 > bytes.byteLength) return points;
  for (let i = 0; i < count; i++) {
    const at = offset + i * 0x28;
    const id = view.getUint32(at, true);
    if (points.has(id)) continue;
    points.set(id, {
      bone: view.getUint16(at + 4, true),
      position: [view.getFloat32(at + 8, true), view.getFloat32(at + 12, true), view.getFloat32(at + 16, true)],
    });
  }
  // The event $CSL (header 0x100, 0x24 bytes each: name, data u32, bone u32, position): the hand a beam leaves a caster by (Wow.exe 0x7faa40).
  const events = view.getUint32(0x100, true), first = view.getUint32(0x104, true);
  for (let i = 0; i < events && first + (i + 1) * 0x24 <= bytes.byteLength; i++) {
    const at = first + i * 0x24;
    if (view.getUint32(at, false) !== 0x2443534c) continue;
    points.set(CASTING_HAND, { bone: view.getUint32(at + 8, true), position: [view.getFloat32(at + 12, true), view.getFloat32(at + 16, true), view.getFloat32(at + 20, true)] });
    break;
  }
  return points;
}

/** A model's camera: where it looks from and at (model space), its diagonal field of view and clip planes. */
export interface M2Camera { fov: number; near: number; far: number; position: [number, number, number]; target: [number, number, number] }

/**
 * The camera the model's camera lookup names first (header 0x118; the portrait camera, as the
 * client picks it for unit portraits): v264 cameras at header 0x110, 0x64 bytes each: type u32, fov
 * (diagonal, radians) 0x04, far clip 0x08, near clip 0x0c, position track 0x10, position base 0x24,
 * target track 0x30, target base 0x44, roll track 0x50 (Onixaz/benilla-wotlk portrait/mod.rs and
 * framing.rs). The bases only: portraits are a still.
 */
export function parsePortraitCamera(bytes: Uint8Array): M2Camera | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 0x120) return undefined;
  const count = view.getUint32(0x110, true), offset = view.getUint32(0x114, true);
  const lookupCount = view.getUint32(0x118, true), lookupOffset = view.getUint32(0x11c, true);
  if (count === 0 || offset + count * 0x64 > bytes.byteLength) return undefined;
  const index = lookupCount > 0 && lookupOffset + 2 <= bytes.byteLength ? view.getInt16(lookupOffset, true) : 0;
  if (index < 0 || index >= count) return undefined;
  const at = offset + index * 0x64;
  const vec = (o: number): [number, number, number] => [view.getFloat32(at + o, true), view.getFloat32(at + o + 4, true), view.getFloat32(at + o + 8, true)];
  return { fov: view.getFloat32(at + 4, true), far: view.getFloat32(at + 8, true), near: view.getFloat32(at + 0x0c, true), position: vec(0x24), target: vec(0x44) };
}

/**
 * A model's camera with its tracks (v264, header 0x110, 0x64 bytes each; as parsePortraitCamera):
 * position and target spline tracks (value, in and out tangent per key; the value is used) added to
 * their bases, and the roll track. A Model frame's SetCamera(index) takes the index straight
 * (Wow.exe 0x95f9f0 checks it against the count at header 0x110), not through the lookup.
 */
export interface AnimatedCamera extends M2Camera { positionTrack: Track; targetTrack: Track; rollTrack: Track }

export function parseCameras(bytes: Uint8Array, sequences: readonly Sequence[]): AnimatedCamera[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 0x120) return [];
  const count = view.getUint32(0x110, true), offset = view.getUint32(0x114, true);
  if (count > 64 || offset + count * 0x64 > bytes.byteLength) return [];
  const cameras: AnimatedCamera[] = [];
  for (let i = 0; i < count; i++) {
    const at = offset + i * 0x64;
    const vec = (o: number): [number, number, number] => [view.getFloat32(at + o, true), view.getFloat32(at + o + 4, true), view.getFloat32(at + o + 8, true)];
    cameras.push({
      fov: view.getFloat32(at + 4, true), far: view.getFloat32(at + 8, true), near: view.getFloat32(at + 0x0c, true),
      position: vec(0x24), target: vec(0x44),
      positionTrack: readTrack(bytes, at + 0x10, 9, "float", sequences),
      targetTrack: readTrack(bytes, at + 0x30, 9, "float", sequences),
      rollTrack: readTrack(bytes, at + 0x50, 3, "float", sequences),
    });
  }
  return cameras;
}

/** Where a camera is at `time` of `sequence`: eye and target (bases plus their tracks) and roll. */
export function cameraAt(camera: AnimatedCamera, sequence: number, time: number, globals: number[]): { eye: number[]; target: number[]; roll: number } {
  const p = new Array<number>(9).fill(0), t = new Array<number>(9).fill(0), r = [0, 0, 0];
  sampleTrack(camera.positionTrack, sequence, time, globals, 9, p);
  sampleTrack(camera.targetTrack, sequence, time, globals, 9, t);
  sampleTrack(camera.rollTrack, sequence, time, globals, 3, r);
  return {
    eye: [camera.position[0] + p[0]!, camera.position[1] + p[1]!, camera.position[2] + p[2]!],
    target: [camera.target[0] + t[0]!, camera.target[1] + t[1]!, camera.target[2] + t[2]!],
    roll: r[0]!,
  };
}

/**
 * A model's lights (v264, header 0x108, 0x9c bytes each): type u16 (0 directional/ambient, 1
 * point), bone i16, position at 4, then tracks: ambient colour 0x10, ambient intensity 0x24,
 * diffuse colour 0x38, diffuse intensity 0x4c, attenuation start 0x60 and end 0x74, visibility 0x88.
 */
export interface ModelLightDef {
  type: number; bone: number; position: [number, number, number];
  ambientColor: Track; ambientIntensity: Track; diffuseColor: Track; diffuseIntensity: Track;
  attenuationStart: Track; attenuationEnd: Track; visibility: Track;
}

export function parseLights(bytes: Uint8Array, sequences: readonly Sequence[]): ModelLightDef[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 0x110) return [];
  const count = view.getUint32(0x108, true), offset = view.getUint32(0x10c, true);
  if (count > 64 || offset + count * 0x9c > bytes.byteLength) return [];
  const lights: ModelLightDef[] = [];
  for (let i = 0; i < count; i++) {
    const at = offset + i * 0x9c;
    lights.push({
      type: view.getUint16(at, true), bone: view.getInt16(at + 2, true),
      position: [view.getFloat32(at + 4, true), view.getFloat32(at + 8, true), view.getFloat32(at + 12, true)],
      ambientColor: readTrack(bytes, at + 0x10, 3, "float", sequences),
      ambientIntensity: readTrack(bytes, at + 0x24, 1, "float", sequences),
      diffuseColor: readTrack(bytes, at + 0x38, 3, "float", sequences),
      diffuseIntensity: readTrack(bytes, at + 0x4c, 1, "float", sequences),
      attenuationStart: readTrack(bytes, at + 0x60, 1, "float", sequences),
      attenuationEnd: readTrack(bytes, at + 0x74, 1, "float", sequences),
      visibility: readTrack(bytes, at + 0x88, 1, "u8", sequences),
    });
  }
  return lights;
}
