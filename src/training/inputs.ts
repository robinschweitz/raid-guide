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
import { STANCE_SPELLS } from "../engine/character/specs.ts";

/**
 * A bar button pressed (1-based: keys 1–12, the second row by click), a raid frame clicked (S3c2: its member's unit), Tab, or
 * Escape, or the death dialog's Use Soulstone (CMSG_SELF_RES: FrameXML StaticPopup DEATH's button2 USE_SOULSTONE, spells/selfRes.ts), or the answer to
 * a resurrection (CMSG_RESURRECT_RESPONSE: StaticPopup RESURRECT_NO_SICKNESS's ACCEPT and DECLINE, spells/resurrect.ts).
 * A pet bar button (18 Dec 2026, petBar.ts): `pet` its left click (CastPetAction), `petAutocast` its right click (TogglePetAutocast), each
 * naming the button, not its slot, so a run's inputs read the same whatever the bar held. Or a buff right-clicked in the buff frame
 * (BuffButton_OnClick's CancelUnitBuff, BuffFrame.lua; cancelAura below).
 */
export type Input = { kind: "action"; n: number } | { kind: "target"; unit: number } | { kind: "tab" } | { kind: "escape" } | { kind: "selfRes" } | { kind: "resurrect"; accept: boolean }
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
export function applyInputs(world: World, me: Unit, bar: ActionBar, inputs: readonly Input[], charms: readonly number[]): string[] {
  if (charms.some((spell) => me.auras.some((a) => a.spell === spell))) return [];
  const errors: string[] = [];
  // Under such an aura of the fight his cast ends (a stun's CastStop, Unit::_EnterVehicle's InterruptNonMeleeSpells) and no new one begins but
  // those of SPELL_ATTR5_ALLOW_WHILE_STUNNED, which a rider has no use of either (castable.ts reads only recorded stuns).
  const stuck = incapacitated(world, me) && !drivenBy(world, me), rides = stuck && bossOf(world.boss!).rides?.(world)[me.id] !== undefined;
  if (stuck && casterState(me)?.casting) cancelCast(world, me, world.time);
  const shown = (result: PressResult | null) => { if (result && !result.sent && "refused" in result) errors.push(clientError(result.refused)); };
  for (const input of inputs) {
    const vehicle = drivenBy(world, me);
    if (vehicle && (input.kind === "action" || input.kind === "pet" || input.kind === "petAutocast" || input.kind === "portal")) {
      const { spells, press } = bossOf(world.boss!).drive!, spell = input.kind === "action" ? spells[input.n - 1] : undefined;
      const refused = spell === undefined ? null : press(world, vehicle, spell);
      if (refused !== null) errors.push(refused);
      continue;
    }
    if (input.kind === "tab") {
      const next = nearestEnemy(world, me);
      if (next) clientTarget(world, me, next.id, world.time);
      continue;
    }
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
    if (input.n === 1 && biting(world, me)) {
      const refused = biteSelected(world, me);
      if (refused) errors.push(refused);
      continue;
    }
    const spell = bar.spells[input.n - 1];
    if (spell === undefined) throw new Error(`the action bar has no button ${input.n}`);
    if (stuck && (rides || !allowedWhileStunned(spell))) { errors.push(rides ? "SPELL_FAILED_CANT_DO_THAT_RIGHT_NOW" : "SPELL_FAILED_STUNNED"); continue; }
    if (bar.pet?.includes(spell)) { petAction(world, me, spell, world.time); continue; }
    // Attack (ActionBar.attack): StartAttack at the selection, an attackable living unit; else nothing.
    if (bar.attack && spell === ATTACK_BUTTON) {
      const target = me.target == null ? undefined : world.units[me.target];
      if (target?.alive && isAttackable(world, target)) clientAttack(world, me, target.id, world.time);
      continue;
    }
    shown(clientPress(world, me, { spell }, world.time));
  }
  return errors;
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

/**
 * Tab (TARGETNEARESTENEMY, WTF\defaultbindings.wtf l.81): the nearest living enemy that is not the current target, else the
 * current one. Our own simplification of the client's (its cone and its cycle are not traced from Wow.exe).
 */
function nearestEnemy(world: World, me: Unit): Unit | undefined {
  const enemies = inWorld(world).filter((u) => u.alive && isAttackable(world, u)).sort((a, b) => dist(a.pos, me.pos) - dist(b.pos, me.pos) || a.id - b.id);
  return enemies.find((u) => u.id !== me.target) ?? enemies[0];
}
