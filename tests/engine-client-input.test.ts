// S2c2 Tasks 1 and 3, S3c2 Task 2: the 3.3.5a client's gate on a press, as Wow.exe 12340 shows it (src/engine/clientInput.ts, its head's table),
// and what it sends to AzerothCore's handlers (spells/spellQueue.ts). One test per finding, with its address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { clientAttack, clientCancel, clientEscape, clientPress, clientSpellTargetUnit, clientStopAttack, clientStopTargeting, clientTargetUnit } from "../src/engine/clientInput.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { Unit } from "../src/engine/types.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";
import { druidLab } from "./druid-helpers.ts";
import { palLab } from "./paladin-helpers.ts";

const ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, BLOOD_TAP = 45529, RUNE_STRIKE = 56815, DARK_COMMAND = 56222, BLOOD_BOIL = 49941;

test("a press during the GCD is refused locally with SPELL_FAILED_NOT_READY and sends nothing (0x739650 → 0x807980, 0x73978c)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  assert.deepEqual(clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0), { sent: true, attack: true });
  run(world, 500, systems);
  assert.deepEqual(clientPress(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 500), { sent: false, refused: "SPELL_FAILED_NOT_READY" });
  assert.equal(casterState(dk)!.requests.length, 0, "no CMSG_CAST_SPELL");
  run(world, 50, systems);
  assert.deepEqual(eventsOf(world.events, "castFailed"), []);
});

test("the GCD ends at its exact ms: a press there is sent (0x807980: end − now = 0 is ready)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 50, systems);
  const end = casterState(dk)!.gcd[133]!;
  assert.deepEqual(clientPress(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, end - 1), { sent: false, refused: "SPELL_FAILED_NOT_READY" });
  run(world, end - world.time, systems);
  assert.equal(clientPress(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, end).sent, true);
  run(world, 50, systems);
  assert.ok(casterState(dk)!.log.some((l) => l.spell === PLAGUE_STRIKE && l.launched === end));
});

test("a spell of StartRecoveryCategory 0 is not held by the GCD: Blood Tap during the GCD is sent and cast (0x807980's GCD test by category +0x28)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 500, systems);
  assert.equal(clientPress(world, dk, { spell: BLOOD_TAP, target: dk.id }, 500).sent, true);
  run(world, 50, systems);
  assert.ok(casterState(dk)!.log.some((l) => l.spell === BLOOD_TAP && l.launched === 500));
});

test("a press while the spell's cooldown runs is refused locally with SPELL_FAILED_NOT_READY (0x807980's spell entry)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  casterState(dk)!.cooldowns[DARK_COMMAND] = 5000;
  assert.deepEqual(clientPress(world, dk, { spell: DARK_COMMAND, target: dummy.id }, 4999), { sent: false, refused: "SPELL_FAILED_NOT_READY" });
  assert.equal(clientPress(world, dk, { spell: DARK_COMMAND, target: dummy.id }, 5000).sent, true);
});

test("a dead player's press is refused locally with SPELL_FAILED_CASTER_DEAD (0x808200 at 0x80d1d8)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dk.alive = false;
  assert.deepEqual(clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0), { sent: false, refused: "SPELL_FAILED_CASTER_DEAD" });
  assert.equal(casterState(dk)!.requests.length, 0);
});

test("a spell with SPELL_ATTR1_INITIATE_COMBAT starts the attack: CMSG_ATTACKSWING after the cast when not attacking (0x80d62d, 0x80d940 → 0x6e2610, 0x6e27dc)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  assert.equal(casterState(dk)!.melee.target, null);
  const sent = clientPress(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 0);
  assert.deepEqual(sent, { sent: true, attack: true });
  assert.deepEqual(casterState(dk)!.requests.map((r) => r.kind), ["cast", "attack"], "the cast first, then the swing (0x80b4ee, then 0x6e2806)");
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, dummy.id);
});

test("while attacking, a melee ability sends no second CMSG_ATTACKSWING (0x71af90 at 0x80d904)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  assert.equal(clientAttack(world, dk, dummy.id, 0), true);
  run(world, 50, systems);
  assert.deepEqual(clientPress(world, dk, { spell: PLAGUE_STRIKE, target: dummy.id }, 50), { sent: true, attack: false });
  assert.equal(clientAttack(world, dk, dummy.id, 50), false, "StartAttack at the same target sends nothing");
});

test("a spell without the attack attributes starts no attack (0x7fcc70: Blood Boil has none of ATTR0 0x404, ATTR1 0x200)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  assert.deepEqual(clientPress(world, dk, { spell: BLOOD_BOIL, target: dummy.id }, 0), { sent: true, attack: false });
});

test("a next-swing spell pressed again while it waits is dropped, not toggled: nothing sent (0x80d34b–0x80d3b2)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const state = casterState(dk)!;
  state.melee.target = dummy.id;
  state.melee.next = { spell: RUNE_STRIKE, target: dummy.id, cost: 200, ctx: { spell: RUNE_STRIKE, applied: [] } };
  assert.deepEqual(clientPress(world, dk, { spell: RUNE_STRIKE, target: dummy.id }, 0), { sent: false, dropped: "pending" });
  assert.equal(state.requests.length, 0);
});

test("SpellStopCasting cancels a waiting next-swing spell with CMSG_CANCEL_CAST (0x809ea0 → 0x809a80 → 0x806200, 0x8062bb); the server empties the slot", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  const state = casterState(dk)!;
  assert.equal(clientCancel(world, dk, 0), false, "nothing to cancel: nothing sent");
  state.melee.target = dummy.id;
  state.melee.next = { spell: RUNE_STRIKE, target: dummy.id, cost: 200, ctx: { spell: RUNE_STRIKE, applied: [] } };
  assert.equal(clientCancel(world, dk, 0), true);
  run(world, 50, systems);
  assert.equal(state.melee.next, null);
  assert.equal(state.melee.target, dummy.id, "the attack goes on");
});

test("StopAttack sends CMSG_ATTACKSTOP: the attack ends", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientAttack(world, dk, dummy.id, 0);
  run(world, 50, systems);
  clientStopAttack(world, dk, 50);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, null);
});

// S3c2 Task 2: the press's target (Wow.exe 0x80cce0 → 0x80c790, 0x80bc80, the CVar autoSelfCast), the local refusals for the target
// and targeting mode (0xd3f4e4), as S3c2 Task 1 read them (clientInput.ts, the head's table). The druid's lab: Khaonan at (0, 0),
// Valdris 10 yd away (the selection), the mage at (0, 8), the dummy at 13 yd.
const REJUVENATION = 48441, HEALING_TOUCH = 48378, BARKSKIN = 22812, INNERVATE = 29166, NOURISH = 50464;
const castsOf = (unit: Unit) => casterState(unit)!.requests.flatMap((r) => (r.kind === "cast" ? [r.intent] : []));

test("a heal with the dummy targeted goes to the player: autoSelfCast's default 1 (0x9e1464) at 0x80cbd1, 0x7293d0 not assisting", () => {
  const { world, druid, dummy, systems } = druidLab(() => null, { enable: true });
  druid.target = dummy.id;
  assert.deepEqual(clientPress(world, druid, { spell: REJUVENATION }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(druid), [{ spell: REJUVENATION, target: druid.id }]);
  run(world, 50, systems);
  assert.ok(druid.auras.some((a) => a.spell === REJUVENATION && a.source === druid.id));
});

test("a heal with no target goes to the player (0x80cbdd: no unit)", () => {
  const { world, druid } = druidLab(() => null, { enable: true });
  druid.target = null;
  assert.deepEqual(clientPress(world, druid, { spell: HEALING_TOUCH }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(druid), [{ spell: HEALING_TOUCH, target: druid.id }]);
});

test("a heal with a member targeted goes to the member (0x80bc80: mask 0x100 and 0x7293d0)", () => {
  const { world, druid, tank, systems } = druidLab(() => null, { enable: true });
  assert.equal(druid.target, tank.id);
  assert.equal(clientPress(world, druid, { spell: REJUVENATION }, 0).sent, true);
  assert.deepEqual(castsOf(druid), [{ spell: REJUVENATION, target: tank.id }]);
  run(world, 50, systems);
  assert.ok(tank.auras.some((a) => a.spell === REJUVENATION && a.source === druid.id));
});

test("a press's own unit beats the selection (0x80c790: the unit argument; none takes the selection 0xbd07b0)", () => {
  const { world, druid, mage } = druidLab(() => null, { enable: true });
  assert.equal(clientPress(world, druid, { spell: REJUVENATION, target: mage.id }, 0).sent, true);
  assert.deepEqual(castsOf(druid), [{ spell: REJUVENATION, target: mage.id }]);
});

test("a self spell is sent without a unit (mask 0: 0x80ac90(0)); the server takes the caster", () => {
  const { world, druid, dummy, systems } = druidLab(() => null, { enable: true });
  druid.target = dummy.id;
  assert.deepEqual(clientPress(world, druid, { spell: BARKSKIN }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(druid), [{ spell: BARKSKIN, target: -1 }]);
  run(world, 50, systems);
  assert.ok(druid.auras.some((a) => a.spell === BARKSKIN));
});

test("Innervate with the dummy targeted goes to the player; with a member targeted, to the member", () => {
  const lab = druidLab(() => null, { enable: true });
  lab.druid.target = lab.dummy.id;
  clientPress(lab.world, lab.druid, { spell: INNERVATE }, 0);
  assert.deepEqual(castsOf(lab.druid), [{ spell: INNERVATE, target: lab.druid.id }]);
  const other = druidLab(() => null, { enable: true });
  other.druid.target = other.mage.id;
  clientPress(other.world, other.druid, { spell: INNERVATE }, 0);
  assert.deepEqual(castsOf(other.druid), [{ spell: INNERVATE, target: other.mage.id }]);
});

test("a member out of range: SPELL_FAILED_OUT_OF_RANGE locally, nothing sent, no self-cast (0x809610 at 0x80d6ad, 0x61 at 0x8098fa)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true, tankAt: 50 });
  assert.equal(druid.target, tank.id);
  assert.deepEqual(clientPress(world, druid, { spell: REJUVENATION }, 0), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
  assert.equal(casterState(druid)!.requests.length, 0);
  assert.equal(casterState(druid)!.client.targeting, null, "the press ends (0x80d249): no targeting mode");
});

test("the range refusal comes before the cooldown test: in the GCD a far member is OUT_OF_RANGE (0x80d6ad before 0x739650 at 0x80d6d1)", () => {
  const { world, druid, tank, mage, systems } = druidLab(() => null, { enable: true, tankAt: 50 });
  assert.equal(clientPress(world, druid, { spell: REJUVENATION, target: mage.id }, 0).sent, true);
  run(world, 50, systems);
  assert.deepEqual(clientPress(world, druid, { spell: NOURISH, target: tank.id }, 50), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
  assert.deepEqual(clientPress(world, druid, { spell: NOURISH, target: mage.id }, 50), { sent: false, refused: "SPELL_FAILED_NOT_READY" });
});

test("a dead member targeted: targeting mode, nothing sent (0x80bc80's dead test; 0x7293d0 still assists; 0x80d7f1)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  assert.deepEqual(clientPress(world, druid, { spell: REJUVENATION }, 0), { sent: false, targeting: true });
  assert.equal(casterState(druid)!.requests.length, 0);
  assert.equal(casterState(druid)!.client.targeting, REJUVENATION);
});

test("in targeting mode, SpellTargetUnit at a living member casts there and ends the mode (0x80dc00 → 0x80dbd0 → 0x80bc80; 0x80b4f6)", () => {
  const { world, druid, tank, mage, dummy, systems } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  // A unit the waiting spell cannot take: nothing, the mode stays (0x80bc80 false, no error).
  assert.deepEqual(clientSpellTargetUnit(world, druid, dummy.id, 0), { sent: false, targeting: true });
  assert.equal(casterState(druid)!.client.targeting, REJUVENATION);
  assert.deepEqual(clientSpellTargetUnit(world, druid, mage.id, 0), { sent: true, attack: false });
  assert.equal(casterState(druid)!.client.targeting, null);
  assert.deepEqual(castsOf(druid), [{ spell: REJUVENATION, target: mage.id }]);
  run(world, 50, systems);
  assert.ok(mage.auras.some((a) => a.spell === REJUVENATION && a.source === druid.id));
  assert.equal(clientSpellTargetUnit(world, druid, mage.id, 50), null, "no spell waiting: SpellTargetUnit does nothing (0x80dc00)");
});

test("in targeting mode, a member out of range: OUT_OF_RANGE, and the refusal ends the mode (0x808200 → 0x7fecc0 at 0x808b75, 0x7fee85)", () => {
  const { world, druid, tank, mage } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  mage.pos = { x: 0, y: 60 };
  assert.deepEqual(clientSpellTargetUnit(world, druid, mage.id, 0), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
  assert.equal(casterState(druid)!.client.targeting, null);
  assert.equal(casterState(druid)!.requests.length, 0);
});

test("SpellStopTargeting ends the mode, nothing sent (0x809e30 → 0x806200: no CMSG_CANCEL_CAST for the waiting cast)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  assert.equal(clientStopTargeting(druid), false);
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  assert.equal(clientStopTargeting(druid), true);
  assert.equal(casterState(druid)!.client.targeting, null);
  assert.equal(casterState(druid)!.requests.length, 0);
});

test("Escape stops targeting after a cast and before the target (UIParent.lua ToggleGameMenu l.2893, 2894, 2896)", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  assert.equal(clientEscape(world, druid, 0), "stopTargeting");
  assert.equal(druid.target, tank.id, "the target stays");
  assert.equal(clientEscape(world, druid, 0), "clear");
  assert.equal(clientEscape(world, druid, 0), null);
});

test("a new press ends the waiting spell first (0x809a60 at 0x80d3ce); the waiting spell pressed again only ends it (UseAction: 0x7fd630 at 0x80db7a)", () => {
  const { world, druid, tank, dummy } = druidLab(() => null, { enable: true });
  tank.alive = false; tank.hp = 0;
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  assert.deepEqual(clientPress(world, druid, { spell: REJUVENATION }, 0), { sent: false, dropped: "stopTargeting" });
  assert.equal(casterState(druid)!.client.targeting, null);
  assert.equal(casterState(druid)!.requests.length, 0);
  clientPress(world, druid, { spell: REJUVENATION }, 0);
  druid.target = dummy.id;
  assert.deepEqual(clientPress(world, druid, { spell: HEALING_TOUCH }, 0), { sent: true, attack: false }, "at the player: autoSelfCast");
  assert.equal(casterState(druid)!.client.targeting, null);
});

test("an enemy spell with a friend targeted: SPELL_FAILED_BAD_TARGETS; with none: SPELL_FAILED_BAD_IMPLICIT_TARGETS (0x80d7ad–0x80d7e1, 0x80d74b)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  dk.target = dk.id;
  assert.deepEqual(clientPress(world, dk, { spell: ICY_TOUCH }, 0), { sent: false, refused: "SPELL_FAILED_BAD_TARGETS" });
  dk.target = null;
  assert.deepEqual(clientPress(world, dk, { spell: ICY_TOUCH }, 0), { sent: false, refused: "SPELL_FAILED_BAD_IMPLICIT_TARGETS" });
  assert.equal(casterState(dk)!.requests.length, 0);
  assert.equal(casterState(dk)!.client.targeting, null);
});

test("TargetUnit sets the selection (0x525a30 → 0x5259e0 → 0x524bf0 at 0x525a20); a player who does not attack sends nothing", () => {
  const { world, druid, mage } = druidLab(() => null, { enable: true });
  assert.equal(clientTargetUnit(world, druid, mage.id, 0), false);
  assert.equal(druid.target, mage.id);
  assert.equal(casterState(druid)!.requests.length, 0);
});

test("TargetUnit at a unit the player cannot attack, while attacking: CMSG_ATTACKSTOP, then CMSG_CANCEL_CAST for the pending next-swing spell (0x6e2610: 0x729a70 false at 0x6e26a8 → 0x6e1660 → 0x7559e0, 0x806480)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientAttack(world, dk, dummy.id, 0);
  run(world, 50, systems);
  const state = casterState(dk)!;
  state.melee.next = { spell: RUNE_STRIKE, target: dummy.id, cost: 200, ctx: { spell: RUNE_STRIKE, applied: [] } };
  assert.equal(clientTargetUnit(world, dk, dk.id, 50), false, "no swing");
  assert.equal(dk.target, dk.id, "the selection is the new unit (0x524bf0 wrote it before 0x6e4950)");
  assert.deepEqual(state.requests.map((r) => r.kind === "cancel" ? `cancel ${r.spell}` : r.kind), ["stop", `cancel ${RUNE_STRIKE}`]);
  run(world, 50, systems);
  assert.equal(state.melee.target, null, "the attack ended");
  assert.equal(state.melee.next, null);
});

test("TargetUnit at a unit the player cannot attack, while attacking, with no next-swing spell: only CMSG_ATTACKSTOP (0x806480 finds no cast with Attributes 0x404)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientAttack(world, dk, dummy.id, 0);
  run(world, 50, systems);
  clientTargetUnit(world, dk, dk.id, 50);
  assert.deepEqual(casterState(dk)!.requests.map((r) => r.kind), ["stop"]);
});

test("a target change to a dead enemy while attacking stops the attack: 0x729a70's health test (0x729b02–0x729b1c) fails before UnitCanAttack", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  const other = secondDummy(world, { x: 0, y: 3 });
  other.alive = false; other.hp = 0;
  clientAttack(world, dk, dummy.id, 0);
  run(world, 50, systems);
  assert.equal(clientTargetUnit(world, dk, other.id, 50), false);
  assert.deepEqual(casterState(dk)!.requests.map((r) => r.kind), ["stop"]);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, null);
});

// S6c2 Task 2: the paladin's presses (S6c2 Task 1, clientInput.ts's head). Righteous Defense 31789: an ally spell (0x100) with
// SPELL_ATTR5_IMPLIED_TARGETING (0x7ffc40) and SPELL_ATTR1_EXCLUDE_CASTER. The paladin's lab: Durgur at (0, 0), the dummy at 3 yd (the
// selection), Valdris at (8, 4) with the dummy attacking him.
const RIGHTEOUS_DEFENSE = 31789, SACRED_SHIELD = 53601, HAND_OF_RECKONING = 62124, LAY_ON_HANDS = 48788;

test("Righteous Defense with the boss selected and attacking Valdris: sent at Valdris (0x80c8f0 → 0x7ffc40; 0x80bd73; the fit's target 0x80c143)", () => {
  const { world, pal, friend } = palLab(() => null, { enable: true, friendAt: 8 });
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(pal), [{ spell: RIGHTEOUS_DEFENSE, target: friend!.id }]);
});

test("Righteous Defense with the boss on the paladin himself: targeting mode, nothing sent (EXCLUDE_CASTER 0x80bdbe; he assists himself, no self-cast; 0x80d7b7)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, friendAt: 8 });
  dummy.target = pal.id;
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: false, targeting: true });
  assert.deepEqual(castsOf(pal), []);
  assert.equal(casterState(pal)!.client.targeting, RIGHTEOUS_DEFENSE);
});

test("Righteous Defense with the boss without a target, or nothing selected: targeting mode (0x80c91d adds 0x80; the self-cast try takes it off, 0x80bd94; 0x80d7b7)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, friendAt: 8 });
  dummy.target = null;
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: false, targeting: true });
  clientStopTargeting(pal);
  pal.target = null;
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: false, targeting: true });
  assert.deepEqual(castsOf(pal), []);
});

test("Righteous Defense with Valdris selected goes to Valdris; himself selected: targeting mode", () => {
  const { world, pal, friend } = palLab(() => null, { enable: true, friendAt: 8 });
  pal.target = friend!.id;
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(pal), [{ spell: RIGHTEOUS_DEFENSE, target: friend!.id }]);
  const second = palLab(() => null, { enable: true, friendAt: 8 });
  second.pal.target = second.pal.id;
  assert.deepEqual(clientPress(second.world, second.pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: false, targeting: true });
});

test("the range test measures the implied unit: the boss selected, Valdris 60 yd away: SPELL_FAILED_OUT_OF_RANGE, nothing sent (0x809610: 0x7ffc40 at 0x80973f)", () => {
  const { world, pal } = palLab(() => null, { enable: true, friendAt: 60 });
  assert.deepEqual(clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0), { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
  assert.deepEqual(castsOf(pal), []);
});

test("in targeting mode, SpellTargetUnit at Valdris sends Righteous Defense there and ends the mode (0x80dc00 → 0x80bc80 → 0x7ffc40)", () => {
  const { world, pal, dummy, friend } = palLab(() => null, { enable: true, friendAt: 8 });
  dummy.target = pal.id;
  clientPress(world, pal, { spell: RIGHTEOUS_DEFENSE }, 0);
  assert.deepEqual(clientSpellTargetUnit(world, pal, pal.id, 0), { sent: false, targeting: true }, "himself: EXCLUDE_CASTER, the mode stays");
  assert.deepEqual(clientSpellTargetUnit(world, pal, friend!.id, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(pal), [{ spell: RIGHTEOUS_DEFENSE, target: friend!.id }]);
  assert.equal(casterState(pal)!.client.targeting, null);
});

test("Sacred Shield and Lay on Hands with the boss selected land on the paladin (0x80cbd1); with Valdris selected on Valdris", () => {
  const { world, pal, friend } = palLab(() => null, { enable: true, friendAt: 8 });
  assert.deepEqual(clientPress(world, pal, { spell: SACRED_SHIELD }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(pal), [{ spell: SACRED_SHIELD, target: pal.id }]);
  const second = palLab(() => null, { enable: true, friendAt: 8 });
  second.pal.target = second.friend!.id;
  assert.deepEqual(clientPress(second.world, second.pal, { spell: LAY_ON_HANDS }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(second.pal), [{ spell: LAY_ON_HANDS, target: second.friend!.id }]);
  void friend;
});

test("Hand of Reckoning goes at the selection; a friend selected is SPELL_FAILED_BAD_TARGETS locally (0x80d7e1)", () => {
  const { world, pal, dummy, friend } = palLab(() => null, { enable: true, friendAt: 8 });
  assert.deepEqual(clientPress(world, pal, { spell: HAND_OF_RECKONING }, 0), { sent: true, attack: false });
  assert.deepEqual(castsOf(pal), [{ spell: HAND_OF_RECKONING, target: dummy.id }]);
  const second = palLab(() => null, { enable: true, friendAt: 8 });
  second.pal.target = second.friend!.id;
  assert.deepEqual(clientPress(second.world, second.pal, { spell: HAND_OF_RECKONING }, 0), { sent: false, refused: "SPELL_FAILED_BAD_TARGETS" });
  void friend;
});
