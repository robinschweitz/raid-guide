// Keys and mouse on the training page. What a key does is the player's binding (keys.ts; the client's defaults: W/S forward and back, A/D turn, Q/E
// strafe, 1–0 the bar, Tab the next enemy, Escape …); the mouse is the client's (pointer.ts): the left button turns the camera, the right the
// character with it, both run, a click without a drag goes to the world, the wheel zooms by its binding.

import type { Mover } from "../world3d/Mover.ts";
import type { Camera } from "../world3d/Camera.ts";
import { commandOf, keyOf, mouseKeyOf, MOVES, wheelKeyOf, type MoveCommand } from "./keys.ts";
import { CameraFollow, ClickTest, lookBy, ZoomGlide, type WorldButton } from "./pointer.ts";
import { PITCH_LIMIT } from "../world3d/Camera.ts";

export interface ControlsHost {
  mover: Mover;
  camera: Camera;
  canvas: HTMLCanvasElement;
  keys(): ReadonlyMap<string, string>;
  /** The client's mouseSpeed: 1 by default. */
  mouseSpeed(): number;
  /** Whether the camera comes back behind the character as he moves (cameraSmoothStyle: "Smarter" by default, "Never"). */
  follows(): boolean;
  /** A key's command, by its press; `self` when Alt was held for a key that has no binding with it. */
  command(command: string, self: boolean): void;
  /** A click in the world at a point of the window. */
  click(button: WorldButton, x: number, y: number): void;
}

export interface Controls {
  /** One frame after the Mover's: the zoom's glide and the camera's way back. `turned`: what the character's facing changed by in it. */
  frame(seconds: number, turned: number): void;
  /** Whether a mouse button turns the camera now. */
  readonly looking: boolean;
  /** Shift, Ctrl and Alt as they are held (a macro's [mod]). */
  readonly mods: { shift: boolean; ctrl: boolean; alt: boolean };
  dispose(): void;
}

type Move = (typeof MOVES)[MoveCommand];
const isMove = (command: string): command is MoveCommand => command in MOVES;
/** Typing in a field of the page is not playing. */
const typing = (event: Event): boolean => event.target instanceof HTMLElement && (event.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName));
/** The way of a held button after which the pointer is caught, so a turn does not end at the window's edge. */
const CATCH_TRAVEL = 4;

export function installControls(host: ControlsHost): Controls {
  const buttons = new Set<number>(), clicks = new ClickTest(), zoom = new ZoomGlide(), follow = new CameraFollow();
  /** The keys held, each with the command it went down with: a modifier let go before it changes nothing. */
  const held = new Map<string, string>();
  const mods = { shift: false, ctrl: false, alt: false };
  let active = new Set<Move>(), steering = false, travel = 0, pressed = { x: 0, y: 0 };
  const sync = () => {
    const next = new Set<Move>(), turning = buttons.has(2) || steering;
    for (const command of held.values()) {
      if (!isMove(command)) continue;
      const move = MOVES[command];
      // With the right button held, turning is strafing (WoW's mouse steering).
      next.add(turning && move === "turnLeft" ? "strafeLeft" : turning && move === "turnRight" ? "strafeRight" : move);
    }
    for (const move of active) if (!next.has(move)) host.mover.key(move, false);
    for (const move of next) if (!active.has(move)) host.mover.key(move, true);
    active = next;
    // Both buttons run (0x5fa170), and MOVEANDSTEER (BUTTON3) does with one.
    host.mover.mouseRun((buttons.has(0) && buttons.has(2)) || steering);
  };
  const letGo = () => { if (document.pointerLockElement === host.canvas) document.exitPointerLock(); };
  const reset = () => { held.clear(); buttons.clear(); clicks.reset(); steering = false; host.mover.climb = 0; mods.shift = mods.ctrl = mods.alt = false; sync(); letGo(); };
  const visibility = () => { if (document.hidden) reset(); };

  /** A key, mouse button or wheel notch went down; false when nothing is bound to it. */
  const down = (id: string, key: string): boolean => {
    const found = commandOf(host.keys(), key);
    if (!found) return false;
    const { command, self } = found;
    held.set(id, command);
    if (isMove(command)) sync();
    // In flight JUMP climbs and SITORSTAND sinks while held; on the ground JUMP jumps.
    else if (command === "JUMP") { host.mover.climb = 1; host.mover.jump(); }
    else if (command === "SITORSTAND") host.mover.climb = -1;
    else if (command === "TOGGLEAUTORUN") host.mover.toggleAutoRun();
    else if (command === "MOVEANDSTEER") { steering = true; host.mover.face(host.camera.yaw); sync(); }
    else if (command === "CAMERAZOOMIN") zoom.notch(-1);
    else if (command === "CAMERAZOOMOUT") zoom.notch(1);
    else host.command(command, self);
    return true;
  };
  const up = (id: string): void => {
    const command = held.get(id);
    if (command === undefined) return;
    held.delete(id);
    if (command === "JUMP" && host.mover.climb === 1) host.mover.climb = 0;
    if (command === "SITORSTAND" && host.mover.climb === -1) host.mover.climb = 0;
    if (command === "MOVEANDSTEER") steering = false;
    sync();
  };
  const noteMods = (event: KeyboardEvent | MouseEvent) => { mods.shift = event.shiftKey; mods.ctrl = event.ctrlKey; mods.alt = event.altKey; };

  const keyDown = (event: KeyboardEvent) => {
    noteMods(event);
    if (typing(event)) return;
    // Alt alone would open the browser's menu.
    if (event.key === "Alt") { event.preventDefault(); return; }
    const key = keyOf(event);
    if (key === undefined) return;
    if (event.repeat ? held.has(event.code) : down(event.code, key)) event.preventDefault();
  };
  const keyUp = (event: KeyboardEvent) => { noteMods(event); if (event.key === "Alt" && !typing(event)) event.preventDefault(); up(event.code); };

  const worldButton = (button: number): WorldButton | undefined => (button === 0 ? "left" : button === 2 ? "right" : undefined);
  const look = (event: MouseEvent) => {
    const { yaw, pitch } = lookBy(event.movementX, event.movementY, window.innerWidth / Math.max(1, window.innerHeight), host.mouseSpeed());
    host.camera.yaw += yaw;
    host.camera.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, host.camera.pitch + pitch));
    if (buttons.has(2) || steering) host.mover.face(host.camera.yaw);
  };
  const mouseDown = (event: MouseEvent) => {
    noteMods(event);
    const world = worldButton(event.button);
    if (world) {
      if (event.target !== host.canvas && document.pointerLockElement !== host.canvas) return;
      // A field of the page that had the keyboard gives it back to the game.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (buttons.size === 0) { travel = 0; pressed = { x: event.clientX, y: event.clientY }; }
      buttons.add(event.button);
      clicks.press(world, performance.now());
      if (event.button === 2) host.mover.face(host.camera.yaw);
      sync();
      return;
    }
    const key = mouseKeyOf(event);
    if (key && !typing(event) && down(`mouse${event.button}`, key)) event.preventDefault();
  };
  const mouseUp = (event: MouseEvent) => {
    const world = worldButton(event.button);
    // The thumb buttons would leave the page (back, forward).
    if (!world) { if (held.has(`mouse${event.button}`)) event.preventDefault(); up(`mouse${event.button}`); return; }
    if (!buttons.delete(event.button)) return;
    const clicked = clicks.release(world, performance.now());
    if (buttons.size === 0) letGo();
    sync();
    if (clicked) host.click(clicked, pressed.x, pressed.y);
  };
  const mouseMove = (event: MouseEvent) => {
    // A release outside the window may arrive only as the next mousemove's button mask.
    for (const [button, bit] of [[0, 1], [2, 2]] as const) if (!(event.buttons & bit) && buttons.delete(button)) { clicks.reset(); sync(); }
    if (buttons.size === 0 && !steering) return;
    clicks.move(event.movementX, event.movementY);
    travel += Math.abs(event.movementX) + Math.abs(event.movementY);
    if (travel >= CATCH_TRAVEL && document.pointerLockElement !== host.canvas && buttons.size) {
      // Refused (a page in the background, a browser without it): the turn goes on with the free pointer.
      try { void Promise.resolve(host.canvas.requestPointerLock()).catch(() => undefined); } catch { /* as above */ }
    }
    look(event);
  };
  const wheel = (event: WheelEvent) => {
    if (event.target !== host.canvas || event.deltaY === 0) return;
    event.preventDefault();
    noteMods(event);
    const key = wheelKeyOf(event);
    down("wheel", key);
    up("wheel");
  };
  const noMenu = (event: Event) => event.preventDefault();

  const added: (() => void)[] = [];
  const on = <T extends Event>(target: EventTarget, type: string, run: (event: T) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(type, run as EventListener, options);
    added.push(() => target.removeEventListener(type, run as EventListener, options));
  };
  on(window, "keydown", keyDown); on(window, "keyup", keyUp); on(window, "blur", reset); on(document, "visibilitychange", visibility);
  on(window, "mousedown", mouseDown); on(window, "mouseup", mouseUp); on(window, "mousemove", mouseMove);
  on(window, "wheel", wheel, { passive: false }); on(host.canvas, "contextmenu", noMenu);

  return {
    mods,
    get looking() { return buttons.size > 0 || steering; },
    frame(seconds, turned) {
      zoom.update(host.camera, seconds);
      host.camera.yaw += turned;
      if (!host.follows()) return;
      const { facing } = host.mover.position, offset = host.camera.yaw - facing;
      const next = follow.update(offset, active.size > 0 || host.mover.autoRun, buttons.size > 0 || steering, seconds);
      if (next !== offset) host.camera.yaw = facing + next;
    },
    dispose() { reset(); for (const remove of added) remove(); },
  };
}
