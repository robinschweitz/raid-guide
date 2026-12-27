// The direction from which a camera above a room sees most of it: the editor's 3D view opens there. Our own choice, not the client's.

/** How many directions are tried, how many places about the middle must be seen, and how far out those lie (yd). */
const DIRECTIONS = 24, PLACES = 8, OUT = 15, CHEST = 1.5;

export interface Looking { x: number; y: number; z: number; pitch: number; distance: number }

/**
 * The yaw with the most free lines from the places to the camera, `first` if none is better, else the nearest to it. `hidden` says whether
 * something drawn lies between two points.
 */
export function clearestYaw(at: Looking, first: number, hidden: (from: readonly number[], to: readonly number[]) => boolean): number {
  const places = [[0, 0], ...Array.from({ length: PLACES }, (_, i) => { const a = (i * 2 * Math.PI) / PLACES; return [Math.cos(a) * OUT, Math.sin(a) * OUT]; })];
  let best = first, most = -1;
  for (let i = 0; i < DIRECTIONS && most < places.length; i++) {
    // Outward from the first, a step to the one side, then to the other.
    const yaw = first + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * ((2 * Math.PI) / DIRECTIONS);
    const flat = Math.cos(at.pitch) * at.distance;
    const eye = [at.x - Math.cos(yaw) * flat, at.y - Math.sin(yaw) * flat, at.z + Math.sin(at.pitch) * at.distance];
    let seen = 0;
    for (const [dx, dy] of places) if (!hidden([at.x + dx!, at.y + dy!, at.z + CHEST], eye)) seen++;
    if (seen > most) { most = seen; best = yaw; }
  }
  return best;
}

/** Whether a segment passes through a box (lowest corner, then highest). */
export function throughBox(from: readonly number[], to: readonly number[], box: readonly number[]): boolean {
  let enter = 0, leave = 1;
  for (let i = 0; i < 3; i++) {
    const way = to[i]! - from[i]!;
    if (Math.abs(way) < 1e-6) {
      if (from[i]! < box[i]! || from[i]! > box[i + 3]!) return false;
      continue;
    }
    const a = (box[i]! - from[i]!) / way, b = (box[i + 3]! - from[i]!) / way;
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  return enter <= leave;
}
