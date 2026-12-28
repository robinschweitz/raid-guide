// The mouse over the 3D world as Wow.exe 3.3.5a (12340) takes it, without the page (read 28 Dec 2026; addresses in the comments).

import type { Camera } from "../world3d/Camera.ts";

const DEGREE = Math.PI / 180;

/** A release later than this after the press is no click (0x5f9600: 800 ms, 0x320). */
const CLICK_LATEST_MS = 800;
/** One that moved this far on an axis (8.0f at 0xa1de4c, the sum of |dx| and of |dy|, 0x5fbaeb and 0x5fbafd) is none either after 200 ms (0xc8). */
const CLICK_TRAVEL = 8, CLICK_QUICK_MS = 200;

export type WorldButton = "left" | "right";

/**
 * Which releases are clicks. CameraOrSelectOrMoveStart (0x5fc6c0) and TurnOrActionStart (0x5fc610) note the button when neither was held, the
 * second one held with it takes the note back (0x5fa406), and the release of the last (0x5fa450) hands the click to the world frame
 * (0x4f7880 with 1 for the left and 4 for the right button) unless it was a drag (0x5f9600).
 */
export class ClickTest {
  #button: WorldButton | null = null;
  #since = 0;
  #dx = 0;
  #dy = 0;
  readonly #held = new Set<WorldButton>();

  press(button: WorldButton, now: number): void {
    if (this.#held.size === 0) { this.#button = button; this.#since = now; this.#dx = this.#dy = 0; }
    else if (!this.#held.has(button)) this.#button = null;
    this.#held.add(button);
  }

  move(dx: number, dy: number): void { this.#dx += Math.abs(dx); this.#dy += Math.abs(dy); }

  /** The button clicked, when this release makes a click. */
  release(button: WorldButton, now: number): WorldButton | null {
    if (!this.#held.delete(button) || this.#held.size) return null;
    const clicked = this.#button, after = now - this.#since;
    this.#button = null;
    if (after >= CLICK_LATEST_MS) return null;
    return (this.#dx >= CLICK_TRAVEL || this.#dy >= CLICK_TRAVEL) && after >= CLICK_QUICK_MS ? null : clicked;
  }

  reset(): void { this.#held.clear(); this.#button = null; }
}

/** cameraYawMoveSpeed "180" and cameraPitchMoveSpeed "90" (0x5fda8c, 0x5fda64), their factors at 0xa1e904 and 0xa1e900. */
const YAW_SPEED = 180 * DEGREE * 0.00125, PITCH_SPEED = 90 * DEGREE * 0.0016666667;

/**
 * Mouse look (0x6020b0): the way of the mouse over the screen's normalised width and height (0x47c020 divides by 0xac0cb4 and 0xac0cb8: the sides
 * of a rectangle of diagonal 1 in the screen's aspect), times the factors above. [I] The way is in pixels; `speed` is the client's mouseSpeed.
 */
export function lookBy(dx: number, dy: number, aspect: number, speed: number): { yaw: number; pitch: number } {
  const diagonal = Math.hypot(aspect, 1);
  return { yaw: -(dx * speed * diagonal / aspect) * YAW_SPEED, pitch: dy * speed * diagonal * PITCH_SPEED };
}

/** cameraDistanceMoveSpeed "8.33" (0x5fda3f): yards a second. */
const ZOOM_SPEED = 8.33;
/** cameraDistanceMax goes to 50 [I: the client's default is 15, and the training keeps the whole way]. [I] 1: the character's model is not hidden in first person. */
export const ZOOM_MIN = 1, ZOOM_MAX = 50;

/** CameraZoomIn and CameraZoomOut (0x6017e0 → 0x5ff950): each notch, one yard (Bindings.xml CAMERAZOOMIN), adds its time at 8.33 yards a second to the glide. */
export class ZoomGlide {
  #left = 0;
  /** `yards` out (positive) or in. A turn of the wheel the other way starts anew [I]. */
  notch(yards: number): void { this.#left = Math.sign(yards) === Math.sign(this.#left) ? this.#left + yards : yards; }
  update(camera: Pick<Camera, "distance">, seconds: number): void {
    if (this.#left === 0) return;
    const step = Math.sign(this.#left) * Math.min(Math.abs(this.#left), ZOOM_SPEED * seconds);
    this.#left -= step;
    const wanted = camera.distance + step;
    camera.distance = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, wanted));
    if (camera.distance !== wanted) this.#left = 0;
  }
}

/** cameraYawSmoothSpeed "180" (0x5fdbc0); cameraSmoothTimeMin "0.1" and Max "2.0". */
const RETURN_SPEED = 180 * DEGREE, RETURN_MIN = 0.1, RETURN_MAX = 2;
/** An angle this small counts as reached (0xa1e34c). */
const CLOSE = 0.001;

export const wrapAngle = (angle: number): number => { const a = angle % (2 * Math.PI); return a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a; };

/**
 * The camera's way back behind the character while he moves (0x602760 with cameraSmoothStyle 4, the default: factor 1 for Move, Strafe and Turn, 0
 * for Idle and Stop, so a camera turned aside while he stands stays there). The time is the angle at 180° a second, at least 0.1 s and at most 2 s
 * (0x601410), along the cosine curve (0x8ca080, stepped at 0x6042ce). A held mouse button ends it (0x602680). Not built: the pitch's own way
 * back (docs/GAPS.md).
 */
export class CameraFollow {
  #way: { from: number; elapsed: number; time: number } | null = null;

  /** One frame: `offset` is the camera's yaw less the character's facing; returns the new offset. */
  update(offset: number, moving: boolean, held: boolean, seconds: number): number {
    if (!moving || held) { this.#way = null; return offset; }
    if (!this.#way) {
      const from = wrapAngle(offset);
      if (Math.abs(from) < CLOSE) return offset;
      this.#way = { from, elapsed: 0, time: Math.max(RETURN_MIN, Math.min(RETURN_MAX, Math.abs(from) / RETURN_SPEED)) };
    }
    const way = this.#way;
    way.elapsed += seconds;
    const s = way.elapsed / way.time;
    if (s >= 1) { this.#way = null; return 0; }
    return way.from * (1 + Math.cos(Math.PI * s)) / 2;
  }
}
