// S2c2 Tasks 1 and 3: the 3.3.5a client's gate on a press, as Wow.exe 12340 shows it (src/engine/clientInput.ts, its head's table),
// and what it sends to AzerothCore's handlers (spells/spellQueue.ts). One test per finding, with its address.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { clientAttack, clientCancel, clientPress, clientStopAttack } from "../src/engine/clientInput.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { dkLab } from "./dk-helpers.ts";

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
