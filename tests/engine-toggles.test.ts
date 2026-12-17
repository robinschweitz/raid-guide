// The toggles (17 Dec 2026): the press of a spell whose own aura the player holds cancels it (UseAction 0x80da80 → 0x802cb0 → 0x802f80,
// clientInput.ts clientToggleHeld and clientCancelAura; CMSG_CANCEL_AURA, HandleCancelAuraOpcode SH l.575–608, spellQueue.ts), and the
// button is lit while it holds (GetActionTexture's ActiveIconID, 0x5a995f; actionBar.ts buttonStates). Stealth (and Vanish's Stealth),
// Ghost Wolf, the aspects, Ice Block and Shadowform, whose leaving lifts its refusal of the holy spells (StancesNot FORM_SHADOW).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, buttonStates } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { hasStealthAura, heldForm } from "../src/engine/spells/stealth.ts";
import { stanceOf } from "../src/engine/stance.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { clientCancelAura, clientPress, clientToggleHeld } from "../src/engine/clientInput.ts";
import { assignedSlots } from "../src/engine/director.ts";

const STEALTH = 1784, VANISH = 26889, VANISH_BUFF = 26888, GHOST_WOLF = 2645, CHEETAH = 5118, DRAGONHAWK = 61847, VIPER = 34074,
  ICE_BLOCK = 45438, SHADOWFORM = 15473, FLASH_HEAL = 48071, RENEW = 48068, MIND_BLAST = 48127, BATTLE = 2457;

function human(cls: string, role: string) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls, role }, { name: "Valdris", cls: "deathknight", role: "tank" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: cls });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.target = dummy.id;
  me.pos = { x: dummy.pos.x - 20, y: dummy.pos.y };
  me.facing = 0;
  const bar = barOf(`${cls}:${role}`);
  const press = (spell: number, target = dummy.id) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const lit = (spell: number) => buttonStates(world, me, bar, world.time)[bar.spells.indexOf(spell)]!.lit;
  const cancels = (spell: number, from: number) => casterState(me)!.requests.filter((r) => r.kind === "cancelAura" && r.spell === spell && r.at >= from).length;
  return { world, systems, me, dummy, bar, press, lit, cancels };
}

test("Stealth: lit while held; its press cancels it (CMSG_CANCEL_AURA), FORM_STEALTH goes and its cooldown starts at the removal (COOLDOWN_ON_EVENT)", () => {
  const { world, systems, me, press, lit } = human("rogue", "melee");
  me.pos = { x: world.units[0]!.pos.x - 2, y: world.units[0]!.pos.y };
  assert.equal(lit(STEALTH), false);
  assert.deepEqual(press(STEALTH), []);
  run(world, 50, systems);
  assert.ok(hasStealthAura(me));
  assert.equal(lit(STEALTH), true, "the held Stealth lights its button (0x802cb0: the aura of its id, AFLAG_POSITIVE)");
  assert.equal(casterState(me)!.cooldowns[STEALTH], Infinity, "the infinite cooldown while held (SAU l.457–468)");
  const at = world.time;
  assert.deepEqual(clientPress(world, me, { spell: STEALTH }, at), { sent: true, attack: false });
  run(world, 50, systems);
  assert.ok(!hasStealthAura(me), "cancelled");
  assert.equal(heldForm(me), 0);
  assert.equal(me.sheet!.form, 0);
  assert.equal(lit(STEALTH), false);
  assert.ok(world.events.some((e) => e.e === "aura" && e.unit === me.id && e.spell === STEALTH && !e.on), "its removal");
  assert.ok(casterState(me)!.cooldowns[STEALTH]! > at && casterState(me)!.cooldowns[STEALTH]! < Infinity, "the cooldown from the cancel (SendCooldownEvent)");
});

test("Vanish's Stealth: the Stealth button lights and cancels it; Vanish's own button never (no aura of 26889: 0x802cb0 false)", () => {
  const { world, systems, me, press, lit } = human("rogue", "melee");
  me.pos = { x: world.units[0]!.pos.x - 2, y: world.units[0]!.pos.y };
  me.power = 100;
  assert.deepEqual(press(VANISH, me.id), []);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === STEALTH) && me.auras.some((a) => a.spell === VANISH_BUFF));
  assert.equal(lit(STEALTH), true);
  assert.equal(lit(VANISH), false, "Vanish's ActiveIconID 30 shows only with an aura of its own id");
  assert.equal(clientToggleHeld(me, spellInfo(VANISH)), false);
  assert.deepEqual(press(STEALTH, me.id), []);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === STEALTH), "Vanish's Stealth cancelled");
});

test("Ghost Wolf: held as a form (16), lit; its press cancels it and the form goes", () => {
  const { world, systems, me, press, lit } = human("shaman", "melee");
  assert.deepEqual(press(GHOST_WOLF, me.id), []);
  run(world, 3000, systems);
  assert.ok(me.auras.some((a) => a.spell === GHOST_WOLF), "Ghost Wolf held");
  assert.equal(me.sheet!.form, 16);
  assert.equal(lit(GHOST_WOLF), true);
  assert.deepEqual(press(GHOST_WOLF, me.id), []);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === GHOST_WOLF));
  assert.equal(me.sheet!.form, 0);
  assert.equal(lit(GHOST_WOLF), false);
});

test("the aspects: the build's Aspect of the Dragonhawk is lit and its press cancels it; the Cheetah's press toggles it on and off", () => {
  const { world, systems, me, press, lit } = human("hunter", "hunter");
  assert.ok(me.auras.some((a) => a.spell === DRAGONHAWK), "held from the build");
  assert.equal(lit(DRAGONHAWK), true);
  assert.equal(lit(VIPER), false);
  assert.deepEqual(press(DRAGONHAWK, me.id), []);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === DRAGONHAWK), "Dragonhawk cancelled");
  assert.equal(lit(DRAGONHAWK), false);
  run(world, 1600, systems);
  assert.deepEqual(press(CHEETAH, me.id), []);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === CHEETAH));
  assert.equal(lit(CHEETAH), true);
  assert.deepEqual(press(CHEETAH, me.id), []);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === CHEETAH), "the Cheetah cancelled by its own press, during its GCD (the toggle comes first)");
});

test("Ice Block: its press while held cancels it, before the cooldown test (0x80da80's toggle precedes 0x80cce0)", () => {
  const { world, systems, me, press, lit } = human("mage", "ranged");
  assert.deepEqual(press(ICE_BLOCK, me.id), []);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === ICE_BLOCK));
  assert.equal(lit(ICE_BLOCK), true);
  assert.ok((casterState(me)!.cooldowns[ICE_BLOCK] ?? 0) > world.time, "its cooldown runs");
  assert.deepEqual(press(ICE_BLOCK, me.id), []);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === ICE_BLOCK), "cancelled");
});

test("Shadowform: lit from the build; its press leaves the form (FORM_NONE, its boosts gone, the 1.5 s cooldown from the cancel); again it comes back", () => {
  const { world, systems, me, press, lit } = human("priest", "ranged");
  assert.equal(stanceOf(me), SHADOWFORM);
  assert.equal(me.sheet!.form, 28);
  assert.ok(me.sheet!.auras.includes(49868), "the form's boost 49868 (HandleShapeshiftBoosts SAE l.1429–1431)");
  assert.equal(lit(SHADOWFORM), true);
  assert.equal(planCast(world, me, { spell: FLASH_HEAL, target: me.id }, world.time), "shapeshift", "Flash Heal refused in the form (StancesNot FORM_SHADOW)");
  const at = world.time;
  assert.deepEqual(press(SHADOWFORM, me.id), []);
  run(world, 50, systems);
  assert.equal(stanceOf(me), 0);
  assert.equal(me.sheet!.form, 0);
  assert.ok(!me.sheet!.auras.includes(49868) && !me.sheet!.auras.includes(SHADOWFORM));
  assert.ok(me.auras.some((a) => a.spell === 48168), "the held Inner Fire stays (its Stances FORM_SHADOW with SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED, SA l.1158–1161)");
  assert.equal(lit(SHADOWFORM), false);
  assert.equal(casterState(me)!.cooldowns[SHADOWFORM], at + 1500, "category 39's 1.5 s from the cancel (SendCooldownEvent)");
  assert.notEqual(planCast(world, me, { spell: FLASH_HEAL, target: me.id }, world.time), "shapeshift", "Flash Heal allowed out of the form");
  assert.deepEqual(press(RENEW, me.id), []);
  run(world, 1600, systems);
  assert.ok(me.auras.some((a) => a.spell === RENEW), "Renew cast out of the form");
  assert.deepEqual(press(SHADOWFORM, me.id), []);
  run(world, 1600, systems);
  assert.equal(stanceOf(me), SHADOWFORM);
  assert.equal(me.sheet!.form, 28);
  assert.equal(casterState(me)!.cooldowns[SHADOWFORM], Infinity, "the infinite cooldown while held (SAU l.457–468)");
  assert.equal(lit(SHADOWFORM), true);
});

test("Flash Heal pressed in Shadowform: the client cancels the form first (autoUnshift, 0x80ac90 → 0x726ce0 → 0x802f80) and the heal is cast", () => {
  const { world, systems, me, press, cancels } = human("priest", "ranged");
  me.hp = Math.trunc(me.hp / 2);
  const from = world.time;
  assert.deepEqual(press(FLASH_HEAL, me.id), []);
  assert.equal(cancels(SHADOWFORM, from), 1, "one CMSG_CANCEL_AURA before the cast");
  run(world, 2000, systems);
  assert.equal(stanceOf(me), 0);
  assert.ok(world.events.some((e) => e.e === "heal" && e.source === me.id && e.spell === FLASH_HEAL), "Flash Heal landed");
  // Mind Blast needs no form: it is cast out of the form as well.
  run(world, 1000, systems);
  assert.deepEqual(press(MIND_BLAST), []);
  run(world, 2000, systems);
  assert.equal(stanceOf(me), 0, "no form came back");
});

test("0x802f80: a warrior's held stance keeps its form (flags bit 2), nothing sent; a spell without an aura effect sends nothing", () => {
  const { world, me } = human("warrior", "melee");
  const at = world.time;
  const held = stanceOf(me) || BATTLE;
  assert.equal(clientToggleHeld(me, spellInfo(held)), true);
  assert.equal(clientCancelAura(world, me, spellInfo(held), at), "kept");
  assert.equal(clientCancelAura(world, me, spellInfo(VANISH), at), "none", "Vanish: TRIGGER_SPELL and SANCTUARY (0x7fdf20 false)");
  assert.equal(casterState(me)!.requests.filter((r) => r.kind === "cancelAura").length, 0);
});
