// Keys and mouse as WoW's defaults: W/S forward and back, A/D turn, Q/E strafe, Space jump; the left
// mouse button turns the camera, the right turns the character with it, both run; the wheel zooms;
// the action bar's first row on 1–0, - and = (the client's ACTIONBUTTON1–12, WTF\defaultbindings.wtf l.39–50; actionBar.ts
// BAR_KEYS), its buttons also by click (Hud.ts); Tab the nearest enemy (TARGETNEARESTENEMY, l.81); Escape (TOGGLEGAMEMENU, l.126)
// stops a cast, else clears the target (clientInput.ts clientEscape).

import type { Mover } from "../world3d/Mover.ts";
import type { Camera } from "../world3d/Camera.ts";
import { buttonOfKey } from "./actionBar.ts";

export interface ControlsHost {
  mover: Mover;
  camera: Camera;
  canvas: HTMLCanvasElement;
  /** Presses action bar button `n` (1-based; keys 1–12). */
  action(n: number): void;
  /** Tab: the next enemy as the target. */
  tab(): void;
  /** F: the portal at hand. */
  use(): void;
  /** Escape. */
  escape(): void;
}

const MOVES: Record<string, "forward" | "backward" | "strafeLeft" | "strafeRight" | "turnLeft" | "turnRight"> = {
  KeyW: "forward", ArrowUp: "forward", KeyS: "backward", ArrowDown: "backward",
  KeyA: "turnLeft", ArrowLeft: "turnLeft", KeyD: "turnRight", ArrowRight: "turnRight",
  KeyQ: "strafeLeft", KeyE: "strafeRight",
};

export function installControls(host: ControlsHost): () => void {
  const buttons = new Set<number>();
  const keys = new Set<string>();
  type Move = (typeof MOVES)[string];
  let active = new Set<Move>();
  const sync = () => {
    const next = new Set<Move>();
    for (const code of keys) {
      const move = MOVES[code]!;
      next.add(buttons.has(2) && move === "turnLeft" ? "strafeLeft" : buttons.has(2) && move === "turnRight" ? "strafeRight" : move);
    }
    for (const move of active) if (!next.has(move)) host.mover.key(move, false);
    for (const move of next) if (!active.has(move)) host.mover.key(move, true);
    active = next;
    host.mover.mouseRun(buttons.has(0) && buttons.has(2));
  };
  const reset = () => { host.mover.climb = 0; keys.clear(); buttons.clear(); sync(); };
  const visibility = () => { if (document.hidden) reset(); };
  const onKey = (down: boolean) => (event: KeyboardEvent) => {
    if (event.repeat && down) { if (event.code === "Tab") event.preventDefault(); return; }
    const move = MOVES[event.code];
    if (move) {
      // With the right button held, A/D strafe (WoW's mouse steering).
      if (down) keys.add(event.code); else keys.delete(event.code);
      sync();
      event.preventDefault();
      return;
    }
    // In flight Space climbs and X sinks while held (WTF\defaultbindings.wtf: JUMP, SITORSTAND); on the ground Space jumps.
    if (event.code === "Space" || event.code === "KeyX") {
      const way = event.code === "Space" ? 1 : -1;
      if (down) { host.mover.climb = way; if (way === 1) host.mover.jump(); } else if (host.mover.climb === way) host.mover.climb = 0;
      event.preventDefault();
      return;
    }
    if (!down) return;
    if (event.code === "KeyF") { host.use(); event.preventDefault(); }
    else if (event.code === "Tab") { host.tab(); event.preventDefault(); }
    else if (event.code === "Escape") host.escape();
    else {
      const n = buttonOfKey(event.code);
      if (n !== undefined) { host.action(n); event.preventDefault(); }
    }
  };
  const keyDown = onKey(true), keyUp = onKey(false);
  const mouseDown = (event: MouseEvent) => {
    buttons.add(event.button);
    sync();
    if (event.button === 2) host.mover.face(host.camera.yaw);
  };
  const mouseUp = (event: MouseEvent) => {
    buttons.delete(event.button);
    sync();
  };
  const mouseMove = (event: MouseEvent) => {
    // A release outside the window may arrive only as the next mousemove's button mask.
    if (!(event.buttons & 1) && buttons.delete(0)) sync();
    if (!(event.buttons & 2) && buttons.delete(2)) sync();
    if (!buttons.has(0) && !buttons.has(2)) return;
    host.camera.yaw -= event.movementX * 0.006;
    host.camera.pitch = Math.max(-1.2, Math.min(1.45, host.camera.pitch + event.movementY * 0.006));
    if (buttons.has(2)) host.mover.face(host.camera.yaw);
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    host.camera.distance = Math.max(2, Math.min(50, host.camera.distance * (event.deltaY > 0 ? 1.12 : 1 / 1.12)));
  };
  const noMenu = (event: Event) => event.preventDefault();
  window.addEventListener("keydown", keyDown);
  window.addEventListener("keyup", keyUp);
  window.addEventListener("blur", reset);
  document.addEventListener("visibilitychange", visibility);
  host.canvas.addEventListener("mousedown", mouseDown);
  window.addEventListener("mouseup", mouseUp);
  window.addEventListener("mousemove", mouseMove);
  host.canvas.addEventListener("wheel", wheel, { passive: false });
  host.canvas.addEventListener("contextmenu", noMenu);
  return () => {
    reset();
    window.removeEventListener("blur", reset);
    document.removeEventListener("visibilitychange", visibility);
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    host.canvas.removeEventListener("mousedown", mouseDown);
    window.removeEventListener("mouseup", mouseUp);
    window.removeEventListener("mousemove", mouseMove);
    host.canvas.removeEventListener("wheel", wheel);
    host.canvas.removeEventListener("contextmenu", noMenu);
  };
}
