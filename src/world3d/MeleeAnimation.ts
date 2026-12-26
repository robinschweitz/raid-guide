// White swings and what they do to the one they meet, as the client animates them.
//
// Wow.exe 0x756800 takes SMSG_ATTACKERSTATEUPDATE: the attacker plays the attack of his weapon and hand (0x755130). The rest waits for
// the events of that sequence in his model (0x756240): at $CPP the victim parries, dodges or blocks (0x73b050, animations 30 and 24); at
// $AH0 to $AH3 or $CAH, whichever comes first, the hit arrives: the victim flinches (0x755e40, 0x736640) and a swing that missed or was
// dodged goes on at half its speed (0x735cc0 with 0x9e2ec4, 0.5).
//
// An animation a model lacks is replaced by AnimationData.dbc's fallback, field 5, step by step (0x825f40). Of a sequence's variations one
// is drawn by their frequencies (0x826e60: rand, 0 to 0x7fff, against u16 0x10 of each, the next by u16 0x3c).

import { findSequence, type Skeleton } from "./M2Animation.ts";

/** What the choice needs of a held item (Item.dbc): class 2 is a weapon. */
export interface HeldKind { itemClass: number; subclass: number }

const WEAPON = 2;
/** Item subclasses of a weapon (ItemSubClass.dbc, class 2). */
const ONE_HAND = new Set([0, 4, 7, 11, 14]), TWO_HAND = new Set([1, 5, 8, 12]), LONG = new Set([6, 10, 17, 20]), DAGGER = 15, FIST = 13, FISHING_POLE = 20;

export const DODGE = 30, SHIELD_BLOCK = 24, STAND_WOUND = 8, COMBAT_WOUND = 9, COMBAT_CRITICAL = 10;

/** The attack animation of a swing (0x755130): AnimationData ids. */
export function attackAnimation(main: HeldKind | undefined, off: HeldKind | undefined, offhand: boolean): number {
  if (offhand) return off?.itemClass !== WEAPON ? 117 : off.subclass === DAGGER ? 88 : 87;
  if (main?.itemClass !== WEAPON) return 16;
  if (ONE_HAND.has(main.subclass)) return 17;
  // A two-handed weapon beside something in the other hand (Titan's Grip) swings as a one-handed one.
  if (TWO_HAND.has(main.subclass)) return off ? 17 : 18;
  if (LONG.has(main.subclass)) return 19;
  return main.subclass === DAGGER ? 85 : 16;
}

/** The parry animation (0x73b050), none for a ranged weapon in the main hand; a unit with its weapons stowed parries unarmed. */
export function parryAnimation(main: HeldKind | undefined, off: HeldKind | undefined, drawn: boolean): number | undefined {
  if (main?.itemClass !== WEAPON || !drawn || main.subclass === FIST) return 20;
  if (ONE_HAND.has(main.subclass) || main.subclass === DAGGER || main.subclass === FISHING_POLE) return 21;
  if (TWO_HAND.has(main.subclass)) return off ? 21 : 22;
  return LONG.has(main.subclass) ? 23 : undefined;
}

/** A white swing as SMSG_ATTACKERSTATEUPDATE tells of it. */
export interface Swing {
  victim?: bigint;
  offhand?: boolean;
  /** How it was avoided; absent for a hit. */
  avoided?: "miss" | "dodge" | "parry" | "immune";
  crit?: boolean;
  /** The victim blocked some of it. */
  blocked?: boolean;
}

/** What a victim plays at the swing's $CPP. */
export function avoidance(swing: Swing): "parry" | "dodge" | "block" | undefined {
  if (swing.avoided) return swing.avoided === "parry" || swing.avoided === "dodge" ? swing.avoided : undefined;
  return swing.blocked ? "block" : undefined;
}

/** Whether the victim flinches (HITINFO_AFFECTS_VICTIM: AzerothCore sets it on every swing but a miss or one an immunity took, Unit.cpp l.1953). */
export const wounds = (swing: Swing): boolean => swing.avoided !== "miss" && swing.avoided !== "immune";

/** Whether the swing's rest goes on at half its speed. */
export const slowed = (swing: Swing): boolean => swing.avoided === "miss" || swing.avoided === "dodge";

/** The moments (ms) of a sequence at which the weapon is heard ($CSS), the victim avoids the swing and the hit arrives; `custom`: which of the attacker's own sounds the hit has ($AH0 to $AH3). */
export interface SwingTimes { swing?: number; avoid?: number; hit?: number; custom?: number }

const CSS = 0x24435353, CPP = 0x24435050, OWN = 0x24414830, HITS = new Set([0x24414830, 0x24414831, 0x24414832, 0x24414833, 0x24434148]);

/** The swing events of a model by sequence (header 0x100: 0x24 bytes each, name, data, bone, position, then the times per sequence at 0x1c). */
export function parseSwingTimes(bytes: Uint8Array, skeleton: Skeleton): Map<number, SwingTimes> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), found = new Map<number, SwingTimes>();
  if (bytes.byteLength < 0x108) return found;
  const count = view.getUint32(0x100, true), first = view.getUint32(0x104, true);
  for (let i = 0; i < count && first + (i + 1) * 0x24 <= bytes.byteLength; i++) {
    const at = first + i * 0x24, name = view.getUint32(at, false);
    if (name !== CPP && name !== CSS && !HITS.has(name)) continue;
    const lists = view.getUint32(at + 0x1c, true), offset = view.getUint32(at + 0x20, true);
    for (let s = 0; s < lists && s < skeleton.sequences.length && offset + (s + 1) * 8 <= bytes.byteLength; s++) {
      // The times of a sequence kept in an .anim file are in that file, which is not read for them.
      if (!(skeleton.sequences[s]!.flags & 0x20)) continue;
      const times = view.getUint32(offset + s * 8, true), where = view.getUint32(offset + s * 8 + 4, true);
      if (times === 0 || where + 4 > bytes.byteLength) continue;
      const time = view.getUint32(where, true), entry = found.get(s) ?? {};
      if (name === CSS) entry.swing = Math.min(time, entry.swing ?? Infinity);
      else if (name === CPP) entry.avoid = Math.min(time, entry.avoid ?? Infinity);
      else {
        if (name - OWN >= 0 && name - OWN < 4 && time < (entry.hit ?? Infinity)) entry.custom = name - OWN;
        entry.hit = Math.min(time, entry.hit ?? Infinity);
      }
      found.set(s, entry);
    }
  }
  return found;
}

/** The sequence for an animation: the first of its fallbacks the model has, a variation drawn by `roll` (0 to 0x7fff); -1 for none. */
export function pickSequence(skeleton: Skeleton, id: number, fallbacks: (id: number) => readonly number[], roll: number): number {
  for (const wanted of [id, ...fallbacks(id)]) {
    const first = findSequence(skeleton, wanted);
    if (first < 0) continue;
    for (let at = first, left = roll, seen = 0; at >= 0 && at < skeleton.sequences.length && seen < skeleton.sequences.length; seen++) {
      const sequence = skeleton.sequences[at]!, frequency = sequence.frequency ?? 0x7fff;
      if (left < frequency) return at;
      left -= frequency;
      at = sequence.next ?? -1;
    }
    return first;
  }
  return -1;
}

/** An animation played once over what a unit does: its sequence, when it began, and when it slows to half its speed (ms into it). */
export interface Action { sequence: number; since: number; slowAt?: number }

/** Where an action is at a moment, or undefined once it is over. */
export function actionTime(action: Action, duration: number, now: number): number | undefined {
  const elapsed = now - action.since, slowAt = action.slowAt;
  const time = slowAt !== undefined && elapsed > slowAt ? slowAt + (elapsed - slowAt) / 2 : elapsed;
  return time < duration ? Math.max(0, time) : undefined;
}

/** The bones an action over a moving or busy body plays on: those under key bone 4 (the spine), else 6 (the head); undefined without either (0x73e8f3 to 0x73e952). */
export function upperBody(skeleton: Skeleton): Uint8Array | undefined {
  let root = skeleton.bones.findIndex((bone) => bone.key === 4);
  if (root < 0) root = skeleton.bones.findIndex((bone) => bone.key === 6);
  if (root < 0) return undefined;
  const mask = new Uint8Array(skeleton.bones.length);
  mask[root] = 1;
  // A parent comes before its children (boneMatrices relies on it too).
  skeleton.bones.forEach((bone, i) => { if (bone.parent >= 0 && bone.parent < i && mask[bone.parent]) mask[i] = 1; });
  return mask;
}
