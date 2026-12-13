// S6c2 Task 3: the human's Protection Paladin (scenario controlled "ot", class paladin: Durgur) casts through the runner on his presses;
// nothing decides for him (no rotation, and the playbook's taunt, defensive and Divine Sacrifice rules skip a controlled unit). His presses
// go through the client's target choice (clientInput.ts, S3c2 and S6c2 Task 2) and AzerothCore's spell queue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import { ownHots } from "../src/training/raidFrames.ts";
import { barOf } from "../src/training/actionBar.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { auraHooks } from "../src/engine/spells/hooks.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import type { System } from "../src/engine/world.ts";

const saurfang = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const RIGHTEOUS_FURY = 25780, SEAL_OF_VENGEANCE = 31801, SENSE_UNDEAD = 5502, DEVOTION_AURA = 48942;
const SHIELD_OF_RIGHTEOUSNESS = 61411, HOLY_VENGEANCE = 31803, HOLY_SHIELD = 48952, HAND_OF_RECKONING = 62124;
const LAY_ON_HANDS = 48788, DIVINE_PROTECTION = 498, FORBEARANCE = 25771, RIGHTEOUS_DEFENSE = 31789, DIVINE_PLEA = 54428;

/** He walks to 3 yd in front of the boss and faces him, as the human would: the engine reads the Mover's place each step (main.ts beforeStep). */
function inFront(me: Unit, boss: Unit): void {
  me.pos = { x: boss.pos.x + Math.cos(boss.facing) * 3, y: boss.pos.y + Math.sin(boss.facing) * 3 };
  me.facing = Math.atan2(boss.pos.y - me.pos.y, boss.pos.x - me.pos.x);
}

/**
 * He tanks as the human would for `ms`: in front of the boss each 50 ms step, pressing his keyed row's 969 order (SoR, Holy Shield, HotR,
 * Consecration, SoR, Judgement, HotR, Sacred Shield) whenever a press is sent; a refused press (the GCD, a cooldown) is tried again.
 */
const NINE_SIX_NINE = [SHIELD_OF_RIGHTEOUSNESS, HOLY_SHIELD, 53595, 48819, SHIELD_OF_RIGHTEOUSNESS, 53408, 53595, 53601];
function tank(world: World, systems: readonly System[], me: Unit, boss: Unit, ms: number, presses: readonly number[] = NINE_SIX_NINE): void {
  let next = 0;
  for (let t = 0; t < ms; t += 50) {
    inFront(me, boss);
    if (clientPress(world, me, { spell: presses[next % presses.length]! }, world.time).sent) next++;
    run(world, 50, systems);
  }
}

function asOffTank(book: Playbook = saurfang) {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, controlled: "ot", controlledClass: "paladin" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  return { world, systems, me, boss };
}

test("controlled ot + paladin is Durgur: a runner caster without a rotation; in 40 s of the pull nothing casts for him", () => {
  const { world, systems, me } = asOffTank();
  assert.equal(me.name, "Durgur");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 40000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id).length, 0, "no spell of his without a press: no taunt, defensive or rotation");
});

test("his self buffs are held on his sheet (Righteous Fury, Seal of Vengeance, Sense Undead: SPECS.self), and Devotion Aura is his own provision", () => {
  const { me } = asOffTank();
  for (const id of [RIGHTEOUS_FURY, SEAL_OF_VENGEANCE, SENSE_UNDEAD]) assert.ok(me.sheet!.auras.includes(id), String(id));
  assert.ok(me.received!.some((r) => r.spell === DEVOTION_AURA && r.from === me.id));
});

test("his frames' data: mana in the view, no runes and no runic power (Hud.ts #power: the numbers)", () => {
  const { world, me } = asOffTank();
  const view = casterView(world, me, me.target, world.time, []);
  assert.ok(view.maxMana > 0 && view.mana > 0);
  assert.equal(view.runes, null);
  assert.equal(view.maxRunicPower, 0);
});

test("Shield of Righteousness hits and starts his swing; his white swings stack Holy Vengeance on the boss", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  inFront(me, boss);
  clientTargetUnit(world, me, boss.id, world.time);
  const press = clientPress(world, me, { spell: SHIELD_OF_RIGHTEOUSNESS }, world.time);
  assert.deepEqual(press, { sent: true, attack: true });
  run(world, 12000, systems);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.source === me.id && e.spell === SHIELD_OF_RIGHTEOUSNESS && e.unit === boss.id));
  assert.ok(boss.auras.some((a) => a.spell === HOLY_VENGEANCE && a.source === me.id && (a.stacks ?? 1) >= 2), "his white swings stack it");
});

// The human tank's accepted taunt at the boss moves run.mainTank to him (bots.ts, S6c2 [Fable, 6 Dec 2026, Q4]): the bot main tank no
// longer taunts back; the way back is the playbook's swap rule only.

test("after the pull, Hand of Reckoning at the boss takes him and he keeps him: run.mainTank is his [Fable, Q4]", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  inFront(me, boss);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: HAND_OF_RECKONING }, world.time).sent, true);
  run(world, 100, systems);
  assert.equal(boss.target, me.id, "the taunt");
  assert.equal(world.run!.mainTank, me.id);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  const from = world.events.length;
  tank(world, systems, me, boss, 4000);
  assert.equal(boss.target, me.id, "no taunt-back while he builds threat");
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.unit === valdris.id && e.spell === 56222), "Valdris casts no Dark Command");
});

test("the way back is the playbook's swap rule: at the Rune of Blood on Durgur, Valdris (taunt-at-stacks) takes the boss and the main tank", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  inFront(me, boss);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: HAND_OF_RECKONING }, world.time).sent, true);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  let back = -1;
  for (let t = 0; t < 60000 && back < 0; t += 500) {
    tank(world, systems, me, boss, 500);
    if (boss.target === valdris.id) back = world.time;
  }
  assert.ok(back > 0, "Valdris takes him back");
  assert.ok(me.auras.some((a) => a.spell === 72410), "with the Rune of Blood on Durgur");
  assert.equal(world.run!.mainTank, valdris.id);
});

test("Holy Shield's charges fall under the boss's blows (Aura::PrepareProcToTrigger SA l.2248: one per block)", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  inFront(me, boss);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: HAND_OF_RECKONING }, world.time).sent, true);
  tank(world, systems, me, boss, 1600, [SHIELD_OF_RIGHTEOUSNESS]);
  inFront(me, boss);
  const shield = () => me.auras.find((a) => a.spell === HOLY_SHIELD && a.source === me.id);
  for (let t = 0; t < 2000 && !shield(); t += 50) { clientPress(world, me, { spell: HOLY_SHIELD }, world.time); run(world, 50, systems); }
  assert.equal(shield()?.charges, 8);
  tank(world, systems, me, boss, 8000, [53595, 48819, SHIELD_OF_RIGHTEOUSNESS, 53408]);
  const left = shield()?.charges ?? 0;
  assert.ok(left < 8, `charges left ${left}`);
});

test("Lay on Hands under Forbearance: the server refuses it, castFailed \"aura\" (spell_pal_lay_on_hands CheckCast, PAL l.1081–1095)", () => {
  const { world, systems, me } = asOffTank();
  run(world, 1000, systems);
  assert.equal(clientPress(world, me, { spell: DIVINE_PROTECTION }, world.time).sent, true);
  run(world, 100, systems);
  assert.ok(me.auras.some((a) => a.spell === FORBEARANCE));
  assert.equal(clientPress(world, me, { spell: LAY_ON_HANDS }, world.time).sent, true, "self-cast with the boss selected (0x80cbd1)");
  run(world, 100, systems);
  assert.ok(eventsOf(world.events, "castFailed").some((e) => e.unit === me.id && e.spell === LAY_ON_HANDS && e.reason === "aura"));
});

test("Righteous Defense at a friend nobody attacks: castFailed \"target\" (spell_pal_righteous_defense CheckCast, PAL l.1139–1146)", () => {
  const { world, systems, me } = asOffTank();
  run(world, 1000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  inFront(me, valdris);
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: RIGHTEOUS_DEFENSE }, world.time).sent, true);
  run(world, 100, systems);
  assert.ok(eventsOf(world.events, "castFailed").some((e) => e.unit === me.id && e.spell === RIGHTEOUS_DEFENSE && e.reason === "target"));
});

test("Divine Plea raises his mana over its ticks", () => {
  const { world, systems, me } = asOffTank();
  run(world, 25000, systems);
  me.power = Math.trunc((me.maxPower ?? 0) / 2);
  const before = me.power;
  assert.equal(clientPress(world, me, { spell: DIVINE_PLEA }, world.time).sent, true);
  run(world, 3200, systems);
  assert.ok(eventsOf(world.events, "power").some((e) => e.unit === me.id && e.spell === DIVINE_PLEA && e.amount > 0));
  assert.ok((me.power ?? 0) > before);
});

test("the raid frames' HoTs read every aura of his on the raid without an error (raidFrames.ts isHot): his bar's order, none a HoT", () => {
  const { world, systems, me } = asOffTank();
  run(world, 30000, systems);
  const bar = barOf("paladin:tank");
  for (const m of inWorld(world).filter((u) => u.kind === "player")) assert.deepEqual(ownHots(m, me.id, world.time, bar.spells), []);
});

test("a taunt the server refuses moves nothing: Hand of Reckoning out of range is refused by the client, run.mainTank stays Valdris's", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  clientTargetUnit(world, me, boss.id, world.time);
  const press = clientPress(world, me, { spell: HAND_OF_RECKONING }, world.time);
  assert.deepEqual(press, { sent: false, refused: "SPELL_FAILED_OUT_OF_RANGE" });
  run(world, 500, systems);
  assert.equal(world.run!.mainTank, inWorld(world).find((u) => u.name === "Valdris")!.id);
});

test("Righteous Defense at Valdris while the boss attacks him pulls the boss (31790) and moves the main tank to Durgur [Fable, Q4]", () => {
  const { world, systems, me, boss } = asOffTank();
  run(world, 25000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  assert.equal(boss.target, valdris.id);
  inFront(me, boss);
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: RIGHTEOUS_DEFENSE }, world.time).sent, true);
  run(world, 300, systems);
  assert.ok(boss.auras.some((a) => a.spell === 31790 && a.source === me.id), "31790 hits the boss (seed 1)");
  assert.equal(world.run!.mainTank, me.id);
  assert.equal(boss.target, me.id);
});

test("the human DK main tank's taunt at the Rune of Blood on Durgur returns the main tank from the runner Durgur, who then keeps off [Fable, Q4]", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: saurfang, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  // Durgur has the boss by threat from 11 s (the human idles); the human takes him, holds him until the Rune of Blood lands on him and
  // Durgur's taunt-at-stacks takes the boss and the main tank (S2c1's swap rule), then taunts him back when the next Rune of Blood is on Durgur.
  const DK_PRESSES = [49909, 49921, 55262, 49924, 56815];
  run(world, 12000, systems);
  inFront(me, boss);
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: 56222 }, world.time).sent, true);
  for (let t = 0; t < 40000 && world.run!.mainTank !== durgur.id; t += 500) tank(world, systems, me, boss, 500, DK_PRESSES);
  assert.equal(world.run!.mainTank, durgur.id, "Durgur's taunt-at-stacks at the Rune of Blood on the human");
  // The playbook's moment for the human: the Rune of Blood on Durgur, none on himself (else Durgur's rule takes the boss off him again).
  const rune = (u: Unit) => u.auras.some((a) => a.spell === 72410);
  for (let t = 0; t < 40000 && !(rune(durgur) && !rune(me)); t += 500) tank(world, systems, me, boss, 500, DK_PRESSES);
  assert.ok(rune(durgur) && !rune(me), "the Rune of Blood on Durgur");
  for (let t = 0; t < 8000 && !clientPress(world, me, { spell: 56222 }, world.time).sent; t += 50) { inFront(me, boss); run(world, 50, systems); }
  run(world, 100, systems);
  assert.equal(world.run!.mainTank, me.id);
  const from = world.events.length;
  // Icy Touch, Plague Strike, Heart Strike, Death Strike, Rune Strike: his threat after the taunt.
  tank(world, systems, me, boss, 3000, DK_PRESSES);
  assert.equal(boss.target, me.id);
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.unit === durgur.id && e.spell === HAND_OF_RECKONING));
});

test("bound 1: a taunt aura from a human who is not a tank (the druid healer) moves no main tank; neither does a bot's [Fable, Q4]", () => {
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: saurfang, controlled: "healers", controlledClass: "druid" });
  const boss = world.units.find((u) => u.kind === "boss")!;
  const druid = inWorld(world).find((u) => u.ai.controlled)!;
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  const before = world.run!.mainTank;
  auraHooks.changed(world, boss, { spell: 56222, until: 3000, source: druid.id, since: 0 }, true, 0);
  assert.equal(world.run!.mainTank, before);
  auraHooks.changed(world, boss, { spell: 62124, until: 3000, source: durgur.id, since: 0 }, true, 0);
  assert.equal(world.run!.mainTank, before, "a bot's taunt moves it only through the taunt-at-stacks request");
});
