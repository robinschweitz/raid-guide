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
  const onKey = (down: boolean) => (event: KeyboardEvent) => {
    if (event.repeat && down) { if (event.code === "Tab") event.preventDefault(); return; }
    const move = MOVES[event.code];
    if (move) {
      // With the right button held, A/D strafe (WoW's mouse steering).
      const steered = buttons.has(2) && (move === "turnLeft" || move === "turnRight") ? (move === "turnLeft" ? "strafeLeft" : "strafeRight") : move;
      host.mover.key(steered, down);
      if (steered !== move) host.mover.key(move, false);
      event.preventDefault();
      return;
    }
    if (!down) return;
    if (event.code === "Space") { host.mover.jump(); event.preventDefault(); }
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
    if (buttons.has(0) && buttons.has(2)) host.mover.mouseRun(true);
    if (event.button === 2) host.mover.face(host.camera.yaw);
  };
  const mouseUp = (event: MouseEvent) => {
    buttons.delete(event.button);
    host.mover.mouseRun(false);
  };
  const mouseMove = (event: MouseEvent) => {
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
  host.canvas.addEventListener("mousedown", mouseDown);
  window.addEventListener("mouseup", mouseUp);
  window.addEventListener("mousemove", mouseMove);
  host.canvas.addEventListener("wheel", wheel, { passive: false });
  host.canvas.addEventListener("contextmenu", noMenu);
  return () => {
    window.removeEventListener("keydown", keyDown);
    window.removeEventListener("keyup", keyUp);
    host.canvas.removeEventListener("mousedown", mouseDown);
    window.removeEventListener("mouseup", mouseUp);
    window.removeEventListener("mousemove", mouseMove);
    host.canvas.removeEventListener("wheel", wheel);
    host.canvas.removeEventListener("contextmenu", noMenu);
  };
}
