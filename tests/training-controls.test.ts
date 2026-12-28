// The training page's controls (28 Dec 2026): the mouse over the world (pointer.ts, traced from Wow.exe), the keys (keys.ts), what a player keeps
// for himself (playerSetup.ts), his macros (macros.ts), and what clicks and macros do in a fight (inputs.ts). Every binding and macro is invented.
import { test } from "node:test";
import assert from "node:assert/strict";
import { CameraFollow, ClickTest, lookBy, ZoomGlide, ZOOM_MAX, ZOOM_MIN } from "../src/training/pointer.ts";
import { bind, commandOf, DEFAULT_KEYS, importKeys, keyOf, keysOf, mouseKeyOf, readKeys, shortKey, slotCommand, slotOf, wheelKeyOf, writeKeys } from "../src/training/keys.ts";
import { addMacros, defaultSlots, PlayerSetup, readSlots, SLOT_COUNT } from "../src/training/playerSetup.ts";
import { macroFace, macroProblems, slashCommands, unitOfToken, type MacroBook, type MacroMoment } from "../src/training/macros.ts";
import { applyInputs, clientSide } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { addUnit, run } from "../src/engine/world.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";

const none = { shiftKey: false, ctrlKey: false, altKey: false };

test("a press and release at one place is a click, a drag of 200 ms and more is none, a fast flick still is (0x5f9600)", () => {
  const go = (dx: number, ms: number): string | null => { const c = new ClickTest(); c.press("left", 1000); c.move(dx, 0); return c.release("left", 1000 + ms); };
  assert.equal(go(0, 100), "left");
  assert.equal(go(7, 700), "left");
  assert.equal(go(8, 300), null);
  assert.equal(go(40, 150), "left");
  assert.equal(go(0, 800), null);
});

test("two buttons together make no click", () => {
  const c = new ClickTest();
  c.press("left", 0); c.press("right", 50);
  assert.equal(c.release("right", 80), null);
  assert.equal(c.release("left", 100), null);
  c.press("right", 200);
  assert.equal(c.release("right", 250), "right");
});

test("mouse look turns with the mouse and its speed; the wheel glides at 8.33 yards a second within the camera's bounds", () => {
  const one = lookBy(100, 50, 1.6, 1), two = lookBy(100, 50, 1.6, 2);
  assert.ok(one.yaw < 0 && one.pitch > 0);
  assert.ok(Math.abs(two.yaw - 2 * one.yaw) < 1e-9);
  const camera = { distance: 10 }, zoom = new ZoomGlide();
  zoom.notch(1);
  zoom.update(camera, 0.06);
  assert.ok(Math.abs(camera.distance - 10.4998) < 1e-6);
  zoom.update(camera, 1);
  assert.equal(camera.distance, 11);
  for (let i = 0; i < 100; i++) zoom.notch(-1);
  zoom.update(camera, 60);
  assert.equal(camera.distance, ZOOM_MIN);
  assert.ok(ZOOM_MAX > ZOOM_MIN);
});

test("the camera comes back behind a moving character, and stays aside while he stands or a button is held", () => {
  const follow = new CameraFollow();
  assert.equal(follow.update(1, false, false, 0.1), 1);
  assert.equal(follow.update(1, true, true, 0.1), 1);
  let offset = Math.PI / 2, last = offset;
  for (let i = 0; i < 5; i++) { offset = follow.update(offset, true, false, 0.05); assert.ok(offset < last); last = offset; }
  assert.equal(follow.update(offset, true, false, 1), 0);
});

test("keys have the client's names, with Alt, Ctrl and Shift in its order", () => {
  assert.equal(keyOf({ code: "KeyF", key: "f", ...none }), "F");
  assert.equal(keyOf({ code: "KeyF", key: "F", shiftKey: true, ctrlKey: true, altKey: true }), "ALT-CTRL-SHIFT-F");
  assert.equal(keyOf({ code: "ShiftLeft", key: "Shift", ...none, shiftKey: true }), undefined);
  assert.equal(mouseKeyOf({ button: 3, ...none }), "BUTTON4");
  assert.equal(mouseKeyOf({ button: 0, ...none }), undefined);
  assert.equal(wheelKeyOf({ deltaY: -1, ...none, shiftKey: true }), "SHIFT-MOUSEWHEELUP");
  assert.equal(shortKey("SHIFT-MOUSEWHEELUP"), "sMU");
});

test("a key's own binding goes first, else the bare key's; a key belongs to one command", () => {
  const keys = bind(bind(DEFAULT_KEYS, "F", slotCommand(12)), "SHIFT-F", slotCommand(13));
  assert.deepEqual(commandOf(keys, "SHIFT-F"), { command: slotCommand(13), self: false });
  assert.equal(commandOf(keys, "CTRL-F")!.command, slotCommand(12));
  assert.equal(commandOf(keys, "ALT-F")!.self, true);
  const again = bind(keys, "F", "JUMP");
  assert.equal(again.get("F"), "JUMP");
  assert.ok(!keysOf(again, slotCommand(12)).includes("F"));
  assert.equal(slotOf(slotCommand(71)), 71);
  assert.deepEqual([...readKeys(writeKeys(again))!], [...again]);
});

test("a bindings-cache.wtf is laid over the defaults: the client's bars, Bartender's and ElvUI's, NONE frees a key, a bag is left out", () => {
  const { keys, taken, left } = importKeys(["bind F ACTIONBUTTON5", "bind SHIFT-R MULTIACTIONBAR1BUTTON2", "bind C CLICK BT4Button3:LeftButton", "bind V ELVUIBAR1BUTTON4", "bind Q NONE", "bind B OPENALLBAGS"].join("\r\n"));
  assert.equal(keys.get("F"), slotCommand(4));
  assert.equal(keys.get("SHIFT-R"), slotCommand(13));
  assert.equal(keys.get("C"), slotCommand(2));
  assert.equal(keys.get("V"), slotCommand(3));
  assert.equal(keys.has("Q"), false);
  assert.equal(keys.get("W"), "MOVEFORWARD");
  assert.equal(taken, 5);
  assert.deepEqual(left, ["OPENALLBAGS"]);
});

const memory = () => { const kept = new Map<string, string>(); return { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } }; };

test("a player's bars, macros and keys are there again; a removed macro leaves its button empty, and a spell of another spec does not come along", () => {
  const bar = barOf("deathknight:tank"), store = memory(), setup = new PlayerSetup("deathknight:tank", bar, store);
  assert.deepEqual(setup.slots, defaultSlots(bar));
  assert.equal(setup.slots.length, SLOT_COUNT);
  const macro = setup.newMacro("Taunt", "/cast Dark Command");
  setup.place(30, { macro: macro.id });
  setup.place(31, setup.slots[0]!, 0);
  setup.setKeys(bind(setup.keys, "F", slotCommand(30)));
  const again = new PlayerSetup("deathknight:tank", bar, store);
  assert.deepEqual(again.slots, setup.slots);
  assert.equal(again.slots[0], null);
  assert.equal(again.keys.get("F"), slotCommand(30));
  again.setMacros([]);
  assert.equal(again.slots[30], null);
  assert.equal(readSlots(JSON.stringify([{ spell: 1 }]), bar, [])![0], null);
});

test("a macros-cache.txt is added once", () => {
  const text = 'MACRO 1 "Opener" INV_Misc_QuestionMark\r\n#showtooltip\r\n/cast Icy Touch\r\nEND\r\n';
  const once = addMacros([], text);
  assert.equal(once.added, 1);
  assert.equal(once.macros[0]!.name, "Opener");
  assert.match(once.macros[0]!.body, /Icy Touch/);
  assert.equal(addMacros(once.macros, text).added, 0);
});

const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, DEATH_GRIP = 56222;
const NAMES: Record<number, string[]> = { [ICY_TOUCH]: ["icy touch", "eisige berührung"], [PLAGUE_STRIKE]: ["plague strike"], [DEATH_GRIP]: ["dark command"] };
const book: MacroBook = {
  commands: slashCommands(new Map([["SLASH_CAST1", "/wirken"]])), spells: new Map(Object.entries(NAMES).flatMap(([id, names]) => names.map((n) => [n, Number(id)] as const))), names: (id) => NAMES[id] ?? [],
};
function lab() {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true }), add = secondDummy(world, { x: 3, y: 2 }), side = clientSide(book);
  const friend = addUnit(world, { kind: "player", name: "Orren", cls: "druid", role: "healer", pos: { x: -3, y: 0 }, facing: 0, maxHp: 20000 });
  const moment = (more: Partial<MacroMoment> = {}): MacroMoment => ({ world, me: dk, side, mods: { shift: false, ctrl: false, alt: false }, button: 1, mouseover: null, ...more });
  return { world, systems, dk, dummy, add, friend, side, moment, face: (body: string, more?: Partial<MacroMoment>) => macroFace(body, moment(more), book) };
}

test("a macro's conditions choose as the client's: modifiers, the unit under the mouse, friend or foe, the rest", () => {
  const { face, dummy, add, friend } = lab();
  const body = "#showtooltip\n/cast [mod:shift] Plague Strike; [@mouseover,harm] Dark Command; Icy Touch";
  assert.equal(face(body)!.spell, ICY_TOUCH);
  assert.equal(face(body, { mods: { shift: true, ctrl: false, alt: false } })!.spell, PLAGUE_STRIKE);
  const over = face(body, { mouseover: add.id })!;
  assert.equal(over.spell, DEATH_GRIP);
  assert.equal(over.unit!.id, add.id);
  assert.equal(face(body, { mouseover: friend.id })!.spell, ICY_TOUCH);
  assert.equal(face("/wirken Eisige Berührung(Rang 5)")!.spell, ICY_TOUCH);
  assert.equal(face("/cast [@focus] Icy Touch"), null);
  assert.ok(dummy.alive);
});

test("the units' names: the raid by name, a unit's target, nobody", () => {
  const { moment, dk, dummy, friend } = lab();
  friend.target = dummy.id;
  assert.equal(unitOfToken("orren", moment()), friend);
  assert.equal(unitOfToken("mouseovertarget", moment({ mouseover: friend.id })), dummy);
  assert.equal(unitOfToken("player", moment()), dk);
  assert.equal(unitOfToken("focus", moment()), undefined);
});

test("a macro that cannot work says so by its line", () => {
  assert.deepEqual(macroProblems("#showtooltip\n/cast [flying] Icy Touch\n/say Hallo\n/cast Fireball", book), [
    { line: 2, kind: "condition", what: "flying" }, { line: 3, kind: "command", what: "/say" }, { line: 4, kind: "spell", what: "Fireball" },
  ]);
});

test("in a fight: a click selects, one on nothing clears, a right click attacks, and the last target and the focus come back", () => {
  const { world, systems, dk, dummy, add, friend, side } = lab(), bar = barOf("deathknight:tank");
  const go = (...inputs: Parameters<typeof applyInputs>[3]): string[] => applyInputs(world, dk, bar, inputs, [], side);
  go({ kind: "clear" });
  assert.equal(dk.target, null);
  go({ kind: "interact", unit: add.id });
  assert.equal(dk.target, add.id);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, add.id);
  go({ kind: "focus" }, { kind: "target", unit: dummy.id });
  assert.deepEqual([side.focus, dk.target], [add.id, dummy.id]);
  go({ kind: "targetFocus" });
  assert.equal(dk.target, add.id);
  go({ kind: "lastTarget" });
  assert.equal(dk.target, dummy.id);
  // A friend is selected, not attacked.
  go({ kind: "interact", unit: friend.id });
  assert.equal(dk.target, friend.id);
  run(world, 50, systems);
  assert.notEqual(casterState(dk)!.melee.target, friend.id);
});

test("in a fight: a macro casts at the unit under the mouse and leaves the target alone; /focus and /stopmacro", () => {
  const { world, systems, dk, dummy, add, side } = lab(), bar = barOf("deathknight:tank"), mods = { shift: false, ctrl: false, alt: false };
  dk.target = dummy.id;
  const macro = (body: string, mouseover: number | null = null): string[] => applyInputs(world, dk, bar, [{ kind: "macro", body, mods, button: 1, mouseover }], [], side);
  assert.deepEqual(macro("/focus [@mouseover]\n/stopmacro\n/cast Plague Strike", add.id), []);
  assert.equal(side.focus, add.id);
  assert.deepEqual(macro("/cast [@focus,harm] Icy Touch"), []);
  run(world, 500, systems);
  assert.equal(dk.target, dummy.id);
  const cast = world.events.find((e) => e.e === "spell" && e.spell === ICY_TOUCH);
  assert.ok(cast && cast.e === "spell");
  assert.equal(cast.target, add.id);
});

test("a cast sequence goes on with each press that goes out, and starts anew after its reset time", () => {
  const { world, systems, dk, dummy, side, face } = lab(), bar = barOf("deathknight:tank"), body = "/castsequence reset=5 Icy Touch, Plague Strike";
  dk.target = dummy.id;
  assert.equal(face(body)!.spell, ICY_TOUCH);
  applyInputs(world, dk, bar, [{ kind: "macro", body, mods: { shift: false, ctrl: false, alt: false }, button: 1, mouseover: null }], [], side);
  assert.equal(face(body)!.spell, PLAGUE_STRIKE);
  run(world, 5100, systems);
  assert.equal(face(body)!.spell, ICY_TOUCH);
});
