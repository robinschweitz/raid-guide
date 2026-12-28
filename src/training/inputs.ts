// The human's inputs for its character, each used in the step it falls in (main.ts beforeStep), so a run stays seed plus inputs
// (stage S2c2 Task 4). A bar press, a raid frame's click, Tab and Escape go through the client's own handling
// (src/engine/clientInput.ts, from Wow.exe), then to AzerothCore's handlers (spells/spellQueue.ts). Pure, without the page.

import type { Unit, World } from "../engine/types.ts";
import { inWorld } from "../engine/world.ts";
import { samePhase } from "../engine/phase.ts";
import { isAttackable } from "../engine/units.ts";
import { dist } from "../engine/geometry.ts";
import { removeAura } from "../engine/combat.ts";
import { casterState } from "../engine/spells/state.ts";
import { immobilized } from "../engine/movement.ts";
import { clientAttack, clientCancelAura, clientEscape, clientPress, clientSpellTargetUnit, clientStopTargeting, clientTarget, clientTargetGround, clientTargetUnit, type PressResult } from "../engine/clientInput.ts";
import { bossOf, incapacitated } from "../engine/bosses/index.ts";
import { cancelCast } from "../engine/spells/cast.ts";
import { useSelfRes } from "../engine/spells/selfRes.ts";
import { answerResurrect } from "../engine/spells/resurrect.ts";
import { petAction, petCommand, petReactBuilt, petSetReact, petToggleAutocast } from "../engine/petAI.ts";
import { petOf } from "../engine/pet.ts";
import type { PetButton } from "./petBar.ts";
import { ATTACK_BUTTON, clientError, type ActionBar } from "./actionBar.ts";
import { recordOf, spellInfo, type SpellInfo } from "../engine/spells/data.ts";
import { isChanneled } from "../engine/spells/cast.ts";
import { POSITIVITY_CHECKED } from "../engine/spells/procs.ts";
import { clientCancel, clientClearTarget, clientStopAttack, clientToggleHeld } from "../engine/clientInput.ts";
import { TabTargeting } from "../world/TabTarget.ts";
import { macroLines, macroStep, sequenceDone, type MacroBook, type MacroMods, type MacroMoment, type MacroSide } from "./macros.ts";
import { STANCE_SPELLS } from "../engine/character/specs.ts";

/**
 * A bar button pressed (1-based: keys 1–12, the second row by click), a raid frame clicked (S3c2: its member's unit), Tab, or
 * Escape, or the death dialog's Use Soulstone (CMSG_SELF_RES: FrameXML StaticPopup DEATH's button2 USE_SOULSTONE, spells/selfRes.ts), or the answer to
 * a resurrection (CMSG_RESURRECT_RESPONSE: StaticPopup RESURRECT_NO_SICKNESS's ACCEPT and DECLINE, spells/resurrect.ts).
 * A pet bar button (18 Dec 2026, petBar.ts): `pet` its left click (CastPetAction), `petAutocast` its right click (TogglePetAutocast), each
 * naming the button, not its slot, so a run's inputs read the same whatever the bar held. Or a buff right-clicked in the buff frame
 * (BuffButton_OnClick's CancelUnitBuff, BuffFrame.lua; cancelAura below).
 */
export type Input = { kind: "action"; n: number } | { kind: "target"; unit: number }
  /** TargetNearestEnemy: `reverse` Shift-Tab's; `seen` the units on the screen (0x77f0b0: a unit behind the camera is not taken), every one without it. */
  | { kind: "tab"; reverse?: boolean; seen?: readonly number[] }
  /** A spell of the bars pressed: at the selection, or with `self` at the player (Alt, SELFCAST). `n` is the main bar's button (1-based), which a driven creature's bar takes. */
  | { kind: "use"; spell: number; self?: boolean; n?: number }
  /** A macro's button pressed: its lines, the modifiers held, the mouse button and the unit under the mouse at that moment. */
  | { kind: "macro"; body: string; mods: MacroMods; button: number; mouseover: number | null; n?: number }
  /** A left click on nothing in the world (deselectOnClick), a right click on a unit. */
  | { kind: "clear" } | { kind: "interact"; unit: number }
  | { kind: "focus" } | { kind: "targetFocus" } | { kind: "lastTarget" } | { kind: "assist" } | { kind: "attack" } | { kind: "stopAttack" } | { kind: "stopCasting" }
  | { kind: "escape" } | { kind: "selfRes" } | { kind: "resurrect"; accept: boolean }
  | { kind: "pet"; button: PetButton } | { kind: "petAutocast"; spell: number } | { kind: "cancelAura"; spell: number }
  /** A click on the ground in targeting mode (clientTargetGround, 0x527360 → 0x80c340): the camera's ray on the floor, in the plane. */
  | { kind: "ground"; x: number; y: number }
  /** The right button in targeting mode: SpellStopTargeting (clientStopTargeting) [Owner's request, 18 Dec 2026; the client's right-click path is not traced]. */
  | { kind: "stopTargeting" }
  /** The portal at hand (BossModule.portals) or the thing in the room he can click (BossModule.use), by F or its button. */
  | { kind: "portal" };

/**
 * A buff of the player's right-clicked (BuffButtonTemplate's OnClick, RegisterForClicks("RightButtonUp"): CancelUnitBuff("player", index,
 * "HELPFUL")). Lua CancelUnitBuff 0x804220 (read 18 Dec 2026): for the player's own unit it finds the entry (0x72c9b0) and, when its flags
 * hold AFLAG_POSITIVE 0x10 or the spell is channelled (AttributesEx 0x4, the record's byte +0x14), calls 0x802f80 (clientInput.ts
 * clientCancelAura), which sends CMSG_CANCEL_AURA; the server's HandleCancelAuraOpcode (SH l.575–608, spellQueue.ts handleCancelAura) then
 * keeps SPELL_ATTR0_NO_AURA_CANCEL, a passive and a non-positive aura. Every entry of the buff frame is a positive one.
 * The spell the engine can take the cancel of, or null (nothing sent: docs/GAPS.md "HUD"): the engine's handler needs the spell's cast record
 * (spellInfo), its checked positivity for a non-channel (procs.ts POSITIVITY_CHECKED), and of the sheet's auras only a stance (a received
 * raid buff's or a self buff's removal from the sheet is not built).
 */
export function cancellable(me: Unit, spell: number): SpellInfo | null {
  if (!recordOf(spell)?.cast) return null;
  const info = spellInfo(spell);
  if (isChanneled(info)) return info;
  if (!POSITIVITY_CHECKED.has(spell)) return null;
  const onSheetOnly = (me.sheet?.auras ?? []).includes(spell) && !me.auras.some((a) => a.spell === spell);
  if (onSheetOnly && !STANCE_SPELLS.has(spell)) return null;
  return info;
}

/**
 * Who moves the human's character this step (charmed runners Task 13b [Fable, 7 Dec 2026]): "charm" under the boss's charm (SetCharmedBy's
 * SetClientControl(false), U l.14417: the charm AI moves it, every input dropped); "held" under a stun or a root (SetStunned and SetRooted
 * send SMSG_FORCE_MOVE_ROOT, U l.14102–14120, l.14179–14181: the client cannot move; its presses still go out and the server refuses
 * them with its own result, SPELL_FAILED_STUNNED, through castFailed); "flee" under a fear (SetFeared's MoveFleeing, U l.14013–14022: the
 * server moves it; presses refused with SPELL_FAILED_FLEEING); "confused" under a confuse (SetConfused's MoveConfused and SetClientControl(false),
 * U l.14262–14288: the server walks it; presses refused with SPELL_FAILED_CONFUSED; 17 Dec 2026); "charge" during a charge (MoveCharge, SE l.5190–5191); null when the player's mover moves it. The mover then follows the engine's
 * place (main.ts). `holds`: the fight's own auras under which he cannot act (BossModule.incapacitating: impaled, Tear Gas, an Ice Tomb), whose
 * spells have no record that `immobilized` could read; the bots stand still under them too (bots.ts).
 */
export function movedBy(me: Unit, charms: readonly number[], holds: readonly number[] = []): "charm" | "held" | "flee" | "confused" | "charge" | null {
  if (charms.some((spell) => me.auras.some((a) => a.spell === spell))) return "charm";
  if (me.move.kind === "flee") return "flee";
  if (me.move.kind === "confused") return "confused";
  // A charge (MoveCharge's spline, spells/charge.ts; 17 Dec 2026): the server's spline moves the client until it ends.
  if (me.move.kind === "point" && me.move.charge !== undefined) return "charge";
  if (immobilized(me) || me.auras.some((a) => holds.includes(a.spell))) return "held";
  return null;
}

/**
 * The step's inputs of `me` with the human's bar `bar` (actionBar.ts barOf), in the order they came; returns the GlobalStrings keys
 * of the client's own refusals (the HUD's error line; the server's come as castFailed events). Under a charm of the boss (`charms`,
 * BossModule.charms: Dominate Mind) the character is not the player's: every input is dropped (bots.ts fights with it).
 * - A bar press is UseAction without a unit (FrameXML's ActionButton passes none; the Alt self-cast modifier is later [Owner]): the
 *   client takes the selection (clientPress, S3c2 Task 1 (m)).
 * - A raid frame's click is SECURE_ACTIONS.target (Interface\FrameXML\SecureTemplates.lua l.402–415, read as data 30 Nov 2026): with a
 *   spell waiting for a unit (SpellIsTargeting, 0x7fdcd0) SpellTargetUnit (l.407–408, clientSpellTargetUnit), else TargetUnit (l.412,
 *   clientTargetUnit).
 * - Targeting mode (a press waiting for a unit) shows no error.
 * - At the controls of a creature (BossModule.drive) the bar is its own (CMSG_PET_CAST_SPELL): his spells, his pet and the portals are out of reach.
 */
export function applyInputs(world: World, me: Unit, bar: ActionBar, inputs: readonly Input[], charms: readonly number[], side: ClientSide = clientSide()): string[] {
  if (charms.some((spell) => me.auras.some((a) => a.spell === spell))) return [];
  const errors: string[] = [];
  // Under such an aura of the fight his cast ends (a stun's CastStop, Unit::_EnterVehicle's InterruptNonMeleeSpells) and no new one begins but
  // those of SPELL_ATTR5_ALLOW_WHILE_STUNNED, which a rider has no use of either (castable.ts reads only recorded stuns).
  const stuck = incapacitated(world, me) && !drivenBy(world, me), rides = stuck && bossOf(world.boss!).rides?.(world)[me.id] !== undefined;
  if (stuck && casterState(me)?.casting) cancelCast(world, me, world.time);
  const shown = (result: PressResult | null) => { if (result && !result.sent && "refused" in result) errors.push(clientError(result.refused)); };
  const target = (unit: number): void => { clientTargetUnit(world, me, unit, world.time); };
  const nearest = (reverse: boolean, seen?: readonly number[]): void => {
    const next = nextEnemy(world, me, side, reverse, seen);
    if (next !== undefined) clientTarget(world, me, next, world.time);
  };
  const attack = (unit: Unit | undefined): void => { if (unit?.alive && isAttackable(world, unit)) clientAttack(world, me, unit.id, world.time); };
  /** A spell of the bars pressed: at the selection, or at the unit named. */
  const cast = (spell: number, unit?: number): void => {
    if (stuck && (rides || !allowedWhileStunned(spell))) { errors.push(rides ? "SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW" : "SPELL_FAILED_STUNNED"); return; }
    if (bar.pet?.includes(spell)) { petAction(world, me, spell, world.time); return; }
    // Attack (ActionBar.attack): StartAttack at the selection, an attackable living unit; else nothing.
    if (bar.attack && spell === ATTACK_BUTTON) { attack(world.units[unit ?? me.target ?? -1]); return; }
    shown(clientPress(world, me, { spell, ...(unit === undefined ? {} : { target: unit }) }, world.time));
  };
  const macro = (input: Extract<Input, { kind: "macro" }>): void => {
    const { book } = side;
    if (!book) throw new Error("a macro without the player's words (ClientSide.book)");
    const moment: MacroMoment = { world, me, side, mods: input.mods, button: input.button, mouseover: input.mouseover };
    for (const line of macroLines(input.body)) {
      const step = macroStep(line, moment, book);
      if (step === "stop") return;
      if (step) macroDo(world, me, step, moment, side, { cast, target, nearest, attack, errors });
    }
  };
  let selected = me.target;
  for (const input of inputs) {
    // TargetLastTarget's unit: the selection before the present one.
    if (me.target !== selected) { if (selected !== null) side.last = selected; selected = me.target; }
    const vehicle = drivenBy(world, me);
    if (vehicle && (input.kind === "action" || input.kind === "use" || input.kind === "macro" || input.kind === "pet" || input.kind === "petAutocast" || input.kind === "portal")) {
      const { spells, press } = bossOf(world.boss!).drive!, spell = "n" in input && input.n !== undefined ? spells[input.n - 1] : undefined;
      const refused = spell === undefined ? null : press(world, vehicle, spell);
      if (refused !== null) errors.push(refused);
      continue;
    }
    if (input.kind === "tab") {
      nearest(input.reverse === true, input.seen);
      continue;
    }
    if (input.kind === "macro") { macro(input); continue; }
    // The click in the world (0x4f7880): the left button on a unit is the raid frame's click below; on nothing it clears the selection
    // (0x527360, deselectOnClick "1" at 0x51d9cf) unless a spell waits for its unit; the right button selects the unit (0x5277b0 → 0x524bf0) and
    // runs its right click (vtable +0xb0), which attacks what the player can attack.
    if (input.kind === "clear") { if (casterState(me)?.client.targeting == null) clientClearTarget(me); continue; }
    if (input.kind === "interact") { target(input.unit); attack(world.units[input.unit]); continue; }
    if (input.kind === "focus") { side.focus = me.target; continue; }
    if (input.kind === "targetFocus") { if (side.focus !== null) target(side.focus); continue; }
    if (input.kind === "lastTarget") { if (side.last !== null) target(side.last); continue; }
    if (input.kind === "assist") { const whose = me.target === null ? null : world.units[me.target]?.target ?? null; if (whose !== null) target(whose); continue; }
    if (input.kind === "attack") { attack(me.target === null ? undefined : world.units[me.target]); continue; }
    if (input.kind === "stopAttack") { clientStopAttack(world, me, world.time); continue; }
    if (input.kind === "stopCasting") { clientCancel(world, me, world.time); continue; }
    if (input.kind === "escape") { clientEscape(world, me, world.time); continue; }
    if (input.kind === "selfRes") { useSelfRes(world, me); continue; }
    if (input.kind === "resurrect") { answerResurrect(world, me, input.accept); continue; }
    if (input.kind === "ground") { shown(clientTargetGround(world, me, { x: input.x, y: input.y }, world.time)); continue; }
    if (input.kind === "portal" && usable(world, me)) { bossOf(world.boss!).use!.use(world, me); continue; }
    if (input.kind === "portal") { const gate = portalAtHand(world, me); if (gate) bossOf(world.boss!).portals!.enter(world, me, gate); continue; }
    if (input.kind === "stopTargeting") { clientStopTargeting(me); continue; }
    if (input.kind === "pet") { petPress(world, me, input.button); continue; }
    if (input.kind === "petAutocast") { petAutocastPress(world, me, input.spell); continue; }
    if (input.kind === "cancelAura" && bossOf(world.boss!).clickedOff?.includes(input.spell)) { if (me.auras.some((a) => a.spell === input.spell)) removeAura(world, me, input.spell); continue; }
    if (input.kind === "cancelAura") { const info = cancellable(me, input.spell); if (info) clientCancelAura(world, me, info, world.time); continue; }
    if (input.kind === "target") {
      if (casterState(me)?.client.targeting != null) shown(clientSpellTargetUnit(world, me, input.unit, world.time));
      else clientTargetUnit(world, me, input.unit, world.time);
      continue;
    }
    // Under a thirst that has to bite somebody (BossModule.bites: Frenzied Bloodthirst, whose aura 293 lays an override bar with the bite over the
    // client's own) the first button is the bite at the selected player.
    if ((input.kind === "action" || input.kind === "use") && input.n === 1 && biting(world, me)) {
      const refused = biteSelected(world, me);
      if (refused) errors.push(refused);
      continue;
    }
    if (input.kind === "use") { cast(input.spell, input.self ? me.id : undefined); continue; }
    const spell = bar.spells[input.n - 1];
    if (spell === undefined) throw new Error(`the action bar has no button ${input.n}`);
    cast(spell);
  }
  if (me.target !== selected && selected !== null) side.last = selected;
  return errors;
}

/** What the player's client keeps between two inputs: his focus, his last target, Tab's list, where his sequences stand, and the words of his macros. */
export interface ClientSide extends MacroSide { tab: TabTargeting; book: MacroBook | null }
export const clientSide = (book: MacroBook | null = null): ClientSide => ({ focus: null, last: null, sequences: new Map(), tab: new TabTargeting(), book });

/** One step of a macro (macros.ts), by the same ways as the keys and buttons. */
function macroDo(world: World, me: Unit, step: Exclude<ReturnType<typeof macroStep>, "stop" | null>, moment: MacroMoment, side: ClientSide, by: {
  cast(spell: number, unit?: number): void; target(unit: number): void; nearest(reverse: boolean): void; attack(unit: Unit | undefined): void; errors: string[];
}): void {
  const pet = (order: "follow" | "stay"): void => { const mine = petOf(world, me); if (mine && petTakesOrders(mine)) petCommand(world, me, order, world.time); };
  const react = (state: "passive" | "defensive" | "aggressive"): void => { const mine = petOf(world, me); if (mine && petReactBuilt(mine, state)) petSetReact(world, me, state); };
  switch (step.do) {
    case "cast": {
      if (step.onlyOn && recordOf(step.spell)?.cast && clientToggleHeld(me, spellInfo(step.spell))) return;
      const refused = by.errors.length;
      by.cast(step.spell, step.unit?.id);
      if (step.sequence && by.errors.length === refused) sequenceDone(moment, step.sequence, step);
      return;
    }
    case "target": by.target(step.unit.id); return;
    case "assist": if (step.unit.target !== null) by.target(step.unit.target); return;
    case "focus": side.focus = step.unit.id; return;
    case "clearfocus": side.focus = null; return;
    case "startattack": by.attack(step.unit); return;
    case "stopattack": clientStopAttack(world, me, world.time); return;
    case "stopcasting": clientCancel(world, me, world.time); return;
    case "cleartarget": clientClearTarget(me); return;
    case "targetlasttarget": if (side.last !== null) by.target(side.last); return;
    case "targetenemy": by.nearest(step.reverse); return;
    case "cancelaura": case "cancelform": {
      const held = [...me.auras.map((a) => a.spell), ...(me.sheet?.auras ?? [])];
      const spell = held.find((id) => (step.do === "cancelform" ? STANCE_SPELLS.has(id) : step.do === "cancelaura" && side.book!.names(id).includes(step.name)));
      const info = spell === undefined ? null : cancellable(me, spell);
      if (info) clientCancelAura(world, me, info, world.time);
      return;
    }
    case "petattack": { const mine = petOf(world, me); if (mine && petTakesOrders(mine) && step.unit.alive && isAttackable(world, step.unit) && step.unit.id === me.target) petCommand(world, me, "attack", world.time); return; }
    case "petfollow": pet("follow"); return;
    case "petstay": pet("stay"); return;
    case "petpassive": react("passive"); return;
    case "petdefensive": react("defensive"); return;
    case "petaggressive": react("aggressive"); return;
  }
}

/** SPELL_ATTR5_ALLOW_WHILE_STUNNED (Hand of Freedom, Barkskin; neither Divine Shield nor Ice Block). */
const allowedWhileStunned = (spell: number): boolean => ((recordOf(spell)?.attributesEx[4] ?? 0) & 0x8) !== 0;

/** The nearest portal the human could take next (rule "portal"), open or about to open, and whether it takes him now. */
export function portalAhead(world: World, me: Unit): { unit: Unit; opens: number } | null {
  const portals = world.boss === undefined ? undefined : bossOf(world.boss).portals;
  if (!portals || !me.alive || portals.travels(me)) return null;
  const seats = (portals.seats?.(world) ?? []).filter((s) => s.driver === null || s.driver === me.id).map((s) => ({ unit: s.unit, opens: 0 }));
  return [...portals.now(world), ...seats].filter((g) => samePhase(g.unit, me) && portals.side?.(g.unit.pos) === portals.side?.(me.pos)).sort((a, b) => dist(a.unit.pos, me.pos) - dist(b.unit.pos, me.pos))[0] ?? null;
}
const portalAtHand = (world: World, me: Unit): Unit | null => portalAhead(world, me)?.unit ?? null;

/** The creature of the fight the human drives now, or null. */
export const drivenBy = (world: World, me: Unit): Unit | null => (world.boss === undefined || !me.alive ? null : bossOf(world.boss).drive?.driven(world, me) ?? null);
/** Whether he can click the room's thing (BossModule.use) now. */
export const usable = (world: World, me: Unit): boolean => world.boss !== undefined && bossOf(world.boss).use?.near(world, me) === true;

/** Whether the first button bites now. */
export const biting = (world: World, me: Unit): boolean => world.boss !== undefined && me.alive && bossOf(world.boss).bites?.thirsts(me) === true;

/** The bite at the selected player; the GlobalStrings key of its refusal. [I] The client's own check order (target, then range). */
function biteSelected(world: World, me: Unit): string | null {
  const bites = bossOf(world.boss!).bites!, target = me.target == null ? undefined : world.units[me.target];
  if (!target || !bites.may(world, me, target)) return "SPELL_FAILED_BAD_TARGETS";
  if (!bites.inRange(me, target)) return "SPELL_FAILED_OUT_OF_RANGE";
  return bites.bite(world, me, target) ? null : "SPELL_FAILED_BAD_TARGETS";
}

/**
 * Whether the pet takes an order other than a spell (Wow.exe 0x5d3e80 → 0x5d3310, src/world/PetApi.ts): the player is not charmed (applyInputs
 * drops every input then) and the pet is not stunned, fleeing or confused (UNIT_FIELD_FLAGS 0x40000, 0x800000, 0x400000: a held stun or root,
 * movement.ts immobilized [I: the root is not in the client's test], or a fear's or confuse's move). A spell's own refusal there (its
 * AttributesEx5) is not built: a pet spell goes out.
 */
function petTakesOrders(pet: Unit): boolean {
  return !immobilized(pet) && pet.move.kind !== "flee" && pet.move.kind !== "confused";
}

/**
 * A pet bar button's left click, CastPetAction (0x5d67b0 → 0x5d4210 with the player's target, src/world/PetApi.ts), as CMSG_PET_ACTION:
 * a command (PetWait, PetFollow, PetAttack: petAI.ts petCommand; the client sends Attack only at a target it can attack, 0x72bdb0, here
 * isAttackable), a react state (petSetReact; one the engine does not build for the pet is not sent: its button is dim), or a spell (petAction).
 */
function petPress(world: World, me: Unit, button: PetButton): void {
  const pet = petOf(world, me);
  if (!pet) return;
  if (button.kind === "spell") { petAction(world, me, button.spell, world.time); return; }
  if (!petTakesOrders(pet)) return;
  if (button.kind === "react") { if (petReactBuilt(pet, button.react)) petSetReact(world, me, button.react); return; }
  if (button.command === "attack") {
    const target = me.target == null ? undefined : world.units[me.target];
    if (!target?.alive || !isAttackable(world, target)) return;
  }
  petCommand(world, me, button.command, world.time);
}

/**
 * A pet bar button's right click, TogglePetAutocast (0x5d66f0 → 0x5d5d20): for an entry that allows autocast, its bit 30 flipped and sent as
 * CMSG_PET_SET_ACTION (petAI.ts petToggleAutocast). The client's test of the pet's state (0x5d3e80) applies as for a command.
 */
function petAutocastPress(world: World, me: Unit, spell: number): void {
  const pet = petOf(world, me);
  if (!pet || !petTakesOrders(pet)) return;
  petToggleAutocast(world, me, spell);
}

/** Tab and Shift-Tab (TARGETNEARESTENEMY, TARGETPREVIOUSENEMY; WTF\defaultbindings.wtf l.81): the client's cycle (world/TabTarget.ts, 0x524fc0 with mode 1), over the units of his phase. */
function nextEnemy(world: World, me: Unit, side: ClientSide, reverse: boolean, seen?: readonly number[]): number | undefined {
  const passes = (unit: Unit | undefined): boolean => unit !== undefined && unit.alive && isAttackable(world, unit) && samePhase(unit, me);
  const next = side.tab.press({
    now: world.time + 1, mode: 1, reverse, current: me.target === null ? undefined : BigInt(me.target),
    collect: () => ({
      mover: { x: me.pos.x, y: me.pos.y, z: me.z ?? 0, facing: me.facing },
      units: inWorld(world).filter((u) => passes(u) && (!seen || seen.includes(u.id))).map((u) => ({ guid: BigInt(u.id), x: u.pos.x, y: u.pos.y, z: u.z ?? me.z ?? 0 })),
    }),
    passes: (guid) => passes(world.units[Number(guid)]),
  });
  return next === undefined ? undefined : Number(next);
}
