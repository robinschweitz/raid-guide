// Playing: what the player's keys, clicks and pointer do on the training page. Everything that reaches the fight goes as an input of the step it
// falls in (inputs.ts), so a run stays its seed and its inputs. The page (main.ts) gives the view and the fight, the HUD the bars.

import type { Unit, World } from "../engine/types.ts";
import type { WorldView } from "../world3d/WorldView.ts";
import type { GroundMark } from "../world3d/GroundMarks.ts";
import type { Mover } from "../world3d/Mover.ts";
import { inWorld } from "../engine/world.ts";
import { isAttackable } from "../engine/units.ts";
import { casterState } from "../engine/spells/state.ts";
import { clientGroundTargeting } from "../engine/clientInput.ts";
import { selectionColor } from "../world/Units.ts";
import { CURSOR, worldCursor } from "../world/WorldCursor.ts";
import { cursorFileById } from "../ui/cursorFiles.ts";
import { installControls, type Controls } from "./Controls.ts";
import type { Hud } from "./Hud.ts";
import { biting, drivenBy, type ClientSide, type Input } from "./inputs.ts";
import { BAR_SIZE, slotOf } from "./keys.ts";
import { macroFace, unitOfToken, type MacroBook, type MacroMoment } from "./macros.ts";
import type { PlayerSetup } from "./playerSetup.ts";
import { GUID_BASE } from "./unitObject.ts";

export interface PlayHost {
  world: World;
  me: Unit;
  view: WorldView;
  canvas: HTMLCanvasElement;
  mover: Mover;
  hud: Hud;
  setup: PlayerSetup;
  side: ClientSide;
  push(input: Input): void;
  /** The floor under a point of the window. */
  ground(x: number, y: number): readonly [number, number, number] | undefined;
  /** A cursor of the client as an image's address. */
  cursorUrl(file: string): Promise<string | undefined>;
  /** Escape closes a window of the page first; true when one was open. */
  closeWindow(): boolean;
}

/** How often the unit under a resting pointer is looked for anew: the units move under it. */
const HOVER_MS = 60;

export class Play {
  readonly #host: PlayHost;
  readonly controls: Controls;
  /** The unit under the pointer, in the world or on a frame of the HUD. */
  mouseover: number | null = null;
  #pointer: { x: number; y: number; over: EventTarget | null } | null = null;
  #hovered = 0;
  readonly #cursors = new Map<number, string | null>();

  constructor(host: PlayHost) {
    this.#host = host;
    const { hud, setup, push } = host;
    this.controls = installControls({
      mover: host.mover, camera: host.view.camera, canvas: host.canvas,
      keys: () => setup.keys, mouseSpeed: () => setup.feel.mouseSpeed, follows: () => setup.feel.follow,
      command: (command, self) => this.#command(command, self),
      click: (button, x, y) => this.#click(button, x, y),
    });
    hud.onSlot = (slot, button) => this.press(slot, false, button);
    hud.onAction = (n) => { push({ kind: "action", n }); hud.pressed(n, performance.now()); };
    window.addEventListener("mousemove", (event) => { this.#pointer = { x: event.clientX, y: event.clientY, over: event.target }; });
    document.addEventListener("mouseleave", () => { this.#pointer = null; });
  }

  /** What a macro reads its conditions from now. */
  moment(button = 1): MacroMoment {
    const { world, me, side } = this.#host;
    return { world, me, side, mods: this.controls.mods, button, mouseover: this.mouseover };
  }

  /** A button of the bars. */
  press(slot: number, self: boolean, button = 1): void {
    const { world, me, setup, hud, push } = this.#host;
    // The main bar's buttons are a driven creature's spells, and the first one a thirsting vampire's bite, whatever lies on them.
    if (slot < BAR_SIZE && (drivenBy(world, me) || (slot === 0 && biting(world, me)))) { push({ kind: "action", n: slot + 1 }); hud.pressed(slot + 1, performance.now()); return; }
    const content = setup.slots[slot];
    if (!content) return;
    hud.bars?.pressed(slot, performance.now());
    if ("spell" in content) { push({ kind: "use", spell: content.spell, ...(self ? { self } : {}) }); return; }
    const macro = setup.macro(content.macro);
    if (macro) push({ kind: "macro", body: macro.body, mods: { ...this.controls.mods }, button, mouseover: this.mouseover });
  }

  #command(command: string, self: boolean): void {
    const { world, me, push } = this.#host, slot = slotOf(command);
    if (slot !== undefined) { this.press(slot, self); return; }
    const target = (token: string): void => { const unit = unitOfToken(token, this.moment()); if (unit) push({ kind: "target", unit: unit.id }); };
    const party = /^TARGETPARTYMEMBER(\d)$/.exec(command);
    if (party) { target(`party${party[1]}`); return; }
    switch (command) {
      case "TARGETNEARESTENEMY": case "TARGETPREVIOUSENEMY": push({ kind: "tab", reverse: command === "TARGETPREVIOUSENEMY", seen: this.#inView(world, me) }); return;
      case "TARGETSELF": target("player"); return;
      case "TARGETPET": target("pet"); return;
      case "TARGETMOUSEOVER": target("mouseover"); return;
      case "TARGETLASTTARGET": push({ kind: "lastTarget" }); return;
      case "ASSISTTARGET": push({ kind: "assist" }); return;
      case "FOCUSTARGET": push({ kind: "focus" }); return;
      case "TARGETFOCUS": push({ kind: "targetFocus" }); return;
      case "STARTATTACK": push({ kind: "attack" }); return;
      case "STOPATTACK": push({ kind: "stopAttack" }); return;
      case "STOPCASTING": push({ kind: "stopCasting" }); return;
      case "PETATTACK": push({ kind: "pet", button: { kind: "command", command: "attack" } }); return;
      case "TRAININGUSE": push({ kind: "portal" }); return;
      case "TOGGLEGAMEMENU": if (!this.#host.closeWindow()) push({ kind: "escape" }); return;
      default: throw new Error(`the command ${command} is not built`);
    }
  }

  /** The enemies before the camera (0x77f0b0). */
  #inView(world: World, me: Unit): number[] {
    const { view } = this.#host, width = (window.innerWidth * 768) / window.innerHeight, seen: number[] = [];
    for (const [object, at] of view.placedUnits()) {
      const unit = world.units[Number(object.guid - GUID_BASE)];
      if (unit && unit.id !== me.id && isAttackable(world, unit) && view.project([at.x, at.y, at.z], width)) seen.push(unit.id);
    }
    return seen;
  }

  /** The unit whose model a point of the window meets; the player's own is seen through. */
  #unitAt(x: number, y: number): Unit | undefined {
    const { view, world, me } = this.#host, h = window.innerHeight;
    const own = GUID_BASE + BigInt(drivenBy(world, me)?.id ?? me.id);
    const guid = view.pick((x * 768) / h, ((h - y) * 768) / h, (window.innerWidth * 768) / h, own);
    const unit = guid === undefined ? undefined : world.units[Number(guid - GUID_BASE)];
    return unit && inWorld(world).includes(unit) ? unit : undefined;
  }

  /** A click in the world (0x4f7880): on the floor for a spell that waits for a place, else on the unit there, else on nothing. */
  #click(button: "left" | "right", x: number, y: number): void {
    const { me, push } = this.#host, waiting = clientGroundTargeting(me) !== null;
    if (button === "right" && (waiting || casterState(me)?.client.targeting != null)) { push({ kind: "stopTargeting" }); return; }
    if (waiting) {
      const point = this.#host.ground(x, y);
      if (point) push({ kind: "ground", x: point[0], y: point[1] });
      return;
    }
    const unit = this.#unitAt(x, y);
    if (button === "left") push(unit ? { kind: "target", unit: unit.id } : { kind: "clear" });
    else if (unit) push({ kind: "interact", unit: unit.id });
  }

  /** One frame, after the Mover's: the camera, and what the pointer is over. */
  frame(seconds: number, turned: number, now: number): void {
    this.controls.frame(seconds, turned);
    if (now - this.#hovered < HOVER_MS) return;
    this.#hovered = now;
    const { world, me, canvas, hud } = this.#host, at = this.#pointer;
    let unit: Unit | undefined;
    if (at && !this.controls.looking) {
      const frame = at.over instanceof HTMLElement ? at.over.closest<HTMLElement>("[data-unit]") : null;
      unit = frame ? world.units[Number(frame.dataset.unit)] : at.over === canvas ? this.#unitAt(at.x, at.y) : undefined;
    }
    this.mouseover = unit?.id ?? null;
    hud.hover(world, at?.over === canvas ? unit : undefined);
    this.#cursor(at?.over === canvas ? unit : undefined, me);
  }

  /** The client's cursor over an enemy: the sword, the grey one out of reach (0x4f5f40). */
  #cursor(unit: Unit | undefined, me: Unit): void {
    const { world, canvas } = this.#host;
    const id = unit && unit.alive && isAttackable(world, unit) ? worldCursor({
      npcFlags: 0, dynamicFlags: 0, unitFlags: 0, combatReach: unit.combatReach ?? 1.5, dead: false, friendly: false, attackable: true,
      distance2: (unit.pos.x - me.pos.x) ** 2 + (unit.pos.y - me.pos.y) ** 2,
    }, me.combatReach ?? 1.5, false) : CURSOR.point;
    if (typeof id !== "number") return;
    const url = this.#cursors.get(id);
    if (url === undefined) {
      this.#cursors.set(id, null);
      const file = cursorFileById(id);
      if (file) void this.#host.cursorUrl(file).then((made) => { if (made) this.#cursors.set(id, made); });
      return;
    }
    const css = url === null ? "" : `url(${url}) 0 0, default`;
    if (canvas.style.cursor !== css) canvas.style.cursor = css;
  }

  /** The circle under the selected unit (Textures\UnitSelectTexture.blp: ours is a ring of its size and colour; Units.ts selectionColor). */
  selection(): GroundMark | undefined {
    const { world, me, view } = this.#host, unit = me.target === null ? undefined : world.units[me.target];
    if (!unit?.alive) return undefined;
    const guid = GUID_BASE + BigInt(unit.id);
    for (const [object, at] of view.placedUnits()) {
      if (object.guid !== guid) continue;
      const [r, g, b] = selectionColor(isAttackable(world, unit) ? 1 : 5, unit.kind === "player", false);
      return { kind: "ring", x: at.x, y: at.y, z: at.z + 1, radius: at.circle, color: [r, g, b, 0.9], fill: [r, g, b, 0.1], width: Math.max(0.08, at.circle * 0.09) };
    }
    return undefined;
  }

  /** The spell a macro stands for now, for the settings' preview. */
  face(body: string, book: MacroBook): number | null { return macroFace(body, this.moment(), book)?.spell ?? null; }
}
