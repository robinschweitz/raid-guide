// The keys: which command a key or mouse button runs, as the client's bindings do (WTF\defaultbindings.wtf, Interface\FrameXML\Bindings.xml:
// "bind <KEY> <COMMAND>", KEY with ALT-, CTRL- and SHIFT- before it in that order). A player's own keys are kept in his browser; his client's
// bindings-cache.wtf can be read in (importKeys). Pure, without the page.

import { parseBindings } from "../world/Bindings.ts";

/** The bars: the client's main bar, its four further ones, and one more (Bartender's and ElvUI's second page). */
export const BARS = 6, BAR_SIZE = 12;
/** The binding of a bar's button, by the bar (0 the main one): the client's own names, and ours for the sixth. */
const BAR_COMMANDS = ["ACTIONBUTTON", "MULTIACTIONBAR1BUTTON", "MULTIACTIONBAR2BUTTON", "MULTIACTIONBAR3BUTTON", "MULTIACTIONBAR4BUTTON", "TRAININGBAR6BUTTON"] as const;
export const slotCommand = (slot: number): string => `${BAR_COMMANDS[Math.floor(slot / BAR_SIZE)]}${(slot % BAR_SIZE) + 1}`;
const SLOTS = new Map(Array.from({ length: BARS * BAR_SIZE }, (_, slot) => [slotCommand(slot), slot]));
/** The slot (0-based over all bars) a command presses, or undefined. */
export const slotOf = (command: string): number | undefined => SLOTS.get(command);

/** Held while the key is down: the Mover's directions. */
export const MOVES = {
  MOVEFORWARD: "forward", MOVEBACKWARD: "backward", TURNLEFT: "turnLeft", TURNRIGHT: "turnRight", STRAFELEFT: "strafeLeft", STRAFERIGHT: "strafeRight",
} as const;
export type MoveCommand = keyof typeof MOVES;

/** The commands besides the bars', in the order the settings list them. Their names are the client's BINDING_NAME_ texts; TRAINING… are ours. */
export const COMMANDS: readonly { header: "MOVEMENT" | "TARGETING" | "CAMERA" | "TRAINING"; commands: readonly string[] }[] = [
  { header: "MOVEMENT", commands: ["MOVEFORWARD", "MOVEBACKWARD", "TURNLEFT", "TURNRIGHT", "STRAFELEFT", "STRAFERIGHT", "JUMP", "SITORSTAND", "TOGGLEAUTORUN", "MOVEANDSTEER"] },
  { header: "TARGETING", commands: ["TARGETNEARESTENEMY", "TARGETPREVIOUSENEMY", "TARGETSELF", "TARGETPET", "TARGETPARTYMEMBER1", "TARGETPARTYMEMBER2", "TARGETPARTYMEMBER3", "TARGETPARTYMEMBER4",
    "TARGETLASTTARGET", "TARGETMOUSEOVER", "ASSISTTARGET", "FOCUSTARGET", "TARGETFOCUS", "STARTATTACK", "STOPATTACK", "STOPCASTING", "PETATTACK", "TOGGLEGAMEMENU"] },
  { header: "CAMERA", commands: ["CAMERAZOOMIN", "CAMERAZOOMOUT"] },
  { header: "TRAINING", commands: ["TRAININGUSE"] },
];
const KNOWN: ReadonlySet<string> = new Set([...COMMANDS.flatMap((g) => g.commands), ...SLOTS.keys()]);
export const isCommand = (command: string): boolean => KNOWN.has(command);

/**
 * The keys of a new player: defaultbindings.wtf's, for the commands above (T ATTACKTARGET is our STARTATTACK: AttackTarget also ends a running
 * attack, not built). F is the training's own (the portal or the thing at hand; the client's F is ASSISTTARGET). The two keys right of 0 are "-" and
 * "=" there; a German keyboard has "ß" and "´" in their places, which press the same buttons here [I].
 */
export const DEFAULT_KEYS: ReadonlyMap<string, string> = new Map([
  ["W", "MOVEFORWARD"], ["UP", "MOVEFORWARD"], ["S", "MOVEBACKWARD"], ["DOWN", "MOVEBACKWARD"], ["A", "TURNLEFT"], ["LEFT", "TURNLEFT"], ["D", "TURNRIGHT"], ["RIGHT", "TURNRIGHT"],
  ["Q", "STRAFELEFT"], ["E", "STRAFERIGHT"], ["SPACE", "JUMP"], ["NUMPAD0", "JUMP"], ["X", "SITORSTAND"], ["NUMLOCK", "TOGGLEAUTORUN"], ["BUTTON4", "TOGGLEAUTORUN"], ["BUTTON3", "MOVEANDSTEER"],
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="].map((key, i) => [key, slotCommand(i)] as const), ["ß", slotCommand(10)], ["´", slotCommand(11)],
  ["TAB", "TARGETNEARESTENEMY"], ["SHIFT-TAB", "TARGETPREVIOUSENEMY"], ["F1", "TARGETSELF"], ["SHIFT-F1", "TARGETPET"],
  ["F2", "TARGETPARTYMEMBER1"], ["F3", "TARGETPARTYMEMBER2"], ["F4", "TARGETPARTYMEMBER3"], ["F5", "TARGETPARTYMEMBER4"], ["T", "STARTATTACK"], ["SHIFT-T", "PETATTACK"],
  ["ESCAPE", "TOGGLEGAMEMENU"], ["MOUSEWHEELUP", "CAMERAZOOMIN"], ["MOUSEWHEELDOWN", "CAMERAZOOMOUT"], ["F", "TRAININGUSE"],
]);

const NAMED: Readonly<Record<string, string>> = {
  Enter: "ENTER", NumpadEnter: "ENTER", Escape: "ESCAPE", Tab: "TAB", Space: "SPACE", Backspace: "BACKSPACE", Delete: "DELETE", Insert: "INSERT", Home: "HOME", End: "END",
  PageUp: "PAGEUP", PageDown: "PAGEDOWN", ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT", NumLock: "NUMLOCK", NumpadAdd: "NUMPADPLUS", NumpadSubtract: "NUMPADMINUS",
  NumpadMultiply: "NUMPADMULTIPLY", NumpadDivide: "NUMPADDIVIDE", NumpadDecimal: "NUMPADDECIMAL",
};
export interface Modifiers { shift: boolean; ctrl: boolean; alt: boolean }
interface KeyLike { code: string; key: string; shiftKey: boolean; ctrlKey: boolean; altKey: boolean }
const prefixOf = (e: Pick<KeyLike, "shiftKey" | "ctrlKey" | "altKey">): string => `${e.altKey ? "ALT-" : ""}${e.ctrlKey ? "CTRL-" : ""}${e.shiftKey ? "SHIFT-" : ""}`;

/** The characters of the layout's keys without Shift, as they were typed: Shift changes a key's character, not the key. */
const plain = new Map<string, string>();

/** The client's name of a keyboard key with its modifiers, or undefined for a modifier alone. */
export function keyOf(event: KeyLike): string | undefined {
  if (["Shift", "Control", "Alt", "AltGraph", "Meta", "OS"].includes(event.key)) return undefined;
  const { code } = event;
  let key: string;
  if (NAMED[code]) key = NAMED[code]!;
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^Numpad\d$/.test(code)) key = `NUMPAD${code.slice(6)}`;
  else if (/^F\d{1,2}$/.test(code)) key = code;
  else {
    // A letter or a sign of the layout: a German Z is a Z (its code is KeyY).
    if (!event.shiftKey && !event.altKey && !event.ctrlKey) plain.set(code, event.key === "Dead" ? (code === "Equal" ? "´" : "^") : event.key);
    const typed = event.key === "Dead" ? (code === "Equal" ? "´" : "^") : event.key;
    key = (plain.get(code) ?? typed).toLocaleUpperCase("en");
    if (key === "SS") key = "ß";
  }
  return prefixOf(event) + key;
}
/** A mouse button by its MouseEvent.button: the middle and the two thumb buttons (BUTTON3–5); the first two belong to the world. */
export const mouseKeyOf = (event: Omit<KeyLike, "code" | "key"> & { button: number }): string | undefined => {
  const n = { 1: 3, 3: 4, 4: 5 }[event.button];
  return n === undefined ? undefined : `${prefixOf(event)}BUTTON${n}`;
};
export const wheelKeyOf = (event: Omit<KeyLike, "code" | "key"> & { deltaY: number }): string => `${prefixOf(event)}${event.deltaY < 0 ? "MOUSEWHEELUP" : "MOUSEWHEELDOWN"}`;

/** `key` without its modifiers ("CTRL--" is the minus with Ctrl). */
export const bareKey = (key: string): string => key.replace(/^(?:ALT-)?(?:CTRL-)?(?:SHIFT-)?(?=.)/, "");

/**
 * The command of a key: its own binding, else that of the key without its modifiers [I: running on with Shift held], with `self` when Alt was one of
 * them (SELFCAST's modified click, "ALT" by default: the bar's button casts on the player).
 */
export function commandOf(keys: ReadonlyMap<string, string>, key: string): { command: string; self: boolean } | undefined {
  const own = keys.get(key);
  if (own) return { command: own, self: false };
  const bare = bareKey(key), command = bare === key ? undefined : keys.get(bare);
  return command ? { command, self: key.startsWith("ALT-") } : undefined;
}

/** What a button shows of its key, short as the bar addons do: s, c, a for the modifiers, M4 and the like for the mouse. */
export function shortKey(key: string): string {
  const bare = bareKey(key);
  const short: Record<string, string> = { MOUSEWHEELUP: "MU", MOUSEWHEELDOWN: "MD", SPACE: "Sp", BACKSPACE: "BS", DELETE: "Del", INSERT: "Ins", HOME: "Hm", END: "End", PAGEUP: "PU", PAGEDOWN: "PD", ENTER: "Ent", ESCAPE: "Esc", CAPSLOCK: "Cap", UP: "↑", DOWN: "↓", LEFT: "←", RIGHT: "→" };
  const mods = key.slice(0, key.length - bare.length).replace("ALT-", "a").replace("CTRL-", "c").replace("SHIFT-", "s");
  return mods + (short[bare] ?? bare.replace(/^BUTTON/, "M").replace(/^NUMPAD/, "N"));
}

/** The keys of a command, in the order they were bound. */
export const keysOf = (keys: ReadonlyMap<string, string>, command: string): string[] => [...keys].filter(([, c]) => c === command).map(([key]) => key);

/** Binds `key` to `command` (its other command loses it); null frees it. */
export function bind(keys: ReadonlyMap<string, string>, key: string, command: string | null): Map<string, string> {
  const next = new Map(keys);
  next.delete(key);
  if (command !== null) next.set(key, command);
  return next;
}

/** A bar page's slots in the client's 120 action slots, as Bartender numbers its buttons (BT4Button61 is the bottom left bar's first): page → our bar. */
const PAGE_BAR = [0, 5, 3, 4, 2, 1];

/** Our command for one of a player's file: the client's own, Bartender's `CLICK BT4Button61:LeftButton`, ElvUI's `ELVUIBAR3BUTTON2` (its bars by their number). */
function ownCommand(command: string): string | null {
  if (command === "NONE") return null;
  if (command === "ATTACKTARGET") return "STARTATTACK";
  if (isCommand(command)) return command;
  const bt = /^BT4Button(\d+):/i.exec(command), elv = /^ELVUIBAR(\d+)BUTTON(\d+)$/i.exec(command);
  if (bt) {
    const n = Number(bt[1]) - 1, bar = PAGE_BAR[Math.floor(n / BAR_SIZE)];
    return n < 0 || bar === undefined ? null : slotCommand(bar * BAR_SIZE + (n % BAR_SIZE));
  }
  if (elv) {
    const bar = Number(elv[1]) - 1, n = Number(elv[2]) - 1;
    return bar < 0 || bar >= BARS || n < 0 || n >= BAR_SIZE ? null : slotCommand(bar * BAR_SIZE + n);
  }
  return null;
}

/**
 * A client's bindings-cache.wtf laid over the default keys: the file holds what differs from them ("bind <KEY> NONE" frees one). `taken` are the
 * bindings used, `left` the commands the training has no use for (a bag, the map).
 */
export function importKeys(text: string): { keys: Map<string, string>; taken: number; left: string[] } {
  // parseBindings takes one word as the command; Bartender's are two ("CLICK BT4Button1:LeftButton").
  const read = parseBindings(text.replace(/^(\s*bind\s+\S+\s+)CLICK\s+/gim, "$1")).keys;
  let keys = new Map(DEFAULT_KEYS), taken = 0;
  const left: string[] = [];
  for (const [key, command] of read) {
    const own = ownCommand(command);
    if (own === null && command !== "NONE") { left.push(command); keys = bind(keys, key, null); continue; }
    keys = bind(keys, key, own);
    taken++;
  }
  return { keys, taken, left };
}

export const writeKeys = (keys: ReadonlyMap<string, string>): string => JSON.stringify([...keys]);
/** Kept keys; null when the text holds none. */
export function readKeys(text: string | null): Map<string, string> | null {
  if (!text) return null;
  try {
    const list = JSON.parse(text) as unknown;
    if (!Array.isArray(list)) return null;
    return new Map(list.filter((e): e is [string, string] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "string" && isCommand(e[1])));
  } catch { return null; }
}
