// Small helpers of the maps' overhead marks (auraIcons.ts draws them).

import type { Recording } from "../engine/recording.ts";
import type { UnitDef } from "../engine/boss.ts";
import { bossOf } from "../engine/bosses/index.ts";

/** [I] How high over an add's feet the 3D view draws its health bar (yd): above a Blood Beast's head. */
export const ADD_BAR_HEIGHT = 3.2;

/** A unit kind's definition in the recording's boss module. */
export function recordingDef(recording: Recording | null, kind: string): UnitDef | undefined {
  return recording ? bossOf(recording.boss).units[kind] : undefined;
}

/** A share as a percentage with one decimal in this number format ("45,6 %"). */
export function percent(numbers: string, share: number): string {
  return `${new Intl.NumberFormat(numbers, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.max(0, share) * 100)} %`;
}
