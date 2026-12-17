// The warriors' full kits (17 Dec 2026): the stances as casts (stance.ts setStance), the held stance's press (clientInput.ts
// clientToggleHeld and clientCancelAura, Wow.exe 0x802cb0/0x802f80), SPELL_EFFECT_CHARGE (spells/charge.ts), Enraged Regeneration's AURA_STATE_ENRAGE, Warbringer,
// Retaliation, Vigilance, Mocking Blow and Shattering Throw (scripts/warrior.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { auraEffectsOf } from "../src/engine/spells/mods.ts";
import { KITS } from "../src/engine/character/specs.ts";

const BATTLE = 2457, DEFENSIVE = 71, BERSERKER = 2458;

function lab(role: "melee" | "tank") {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "warrior", role }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: "warrior" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  const friend = world.units.find((u) => u.kind === "player" && u !== me)!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  friend.pos = { x: me.pos.x + 5, y: me.pos.y + 1 };
  const bar = barOf(`warrior:${role}`);
  const press = (spell: number, target = dummy.id) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const fresh = () => { me.power = me.maxPower!; casterState(me)!.cooldowns = {}; };
  const casts = (spell: number, from = 0) => world.events.slice(from).filter((e) => e.e === "spell" && e.unit === me.id && e.spell === spell);
  return { world, systems, me, dummy, friend, press, fresh, casts };
}

test("the kits hold the new spells, and every one is on the spec's bar", () => {
  for (const id of [57755, 64382, 20252, 55694, 20230, BATTLE, DEFENSIVE, BERSERKER, 355, 1161, 47502, 47437]) assert.ok(KITS["warrior:melee"]!.includes(id), `Fury ${id}`);
  for (const id of [57755, 11578, 20252, 1161, 694, 18499, 55694, 50720, BATTLE, BERSERKER, 20230, 64382, 1719, 6552]) assert.ok(KITS["warrior:tank"]!.includes(id), `Protection ${id}`);
  for (const spec of ["warrior:melee", "warrior:tank"]) for (const id of KITS[spec]!) assert.ok(barOf(spec).spells.includes(id), `${spec} ${id} on the bar`);
});

test("a stance cast changes the sheet's form and cuts rage to Stance and Tactical Mastery's 250 (SAE l.2009–2245); the held stance's press sends nothing (0x802f80)", () => {
  const { world, systems, me, press, fresh, casts } = lab("melee");
  assert.equal(me.sheet!.form, 19, "Fury starts in Berserker Stance");
  fresh();
  assert.equal(me.power, 1000);
  assert.deepEqual(press(BATTLE, me.id), []);
  run(world, 1600, systems);
  assert.equal(casts(BATTLE).length, 1);
  assert.equal(me.sheet!.form, 17, "in Battle Stance");
  assert.equal(me.power, 250, "rage cut to 25");
  assert.ok(auraEffectsOf(me).some((e) => e.spell === BATTLE), "the sheet holds Battle Stance");
  assert.ok(!auraEffectsOf(me).some((e) => e.spell === BERSERKER), "Berserker Stance gone");
  // Pressed again: SpellShapeshiftForm flags 7 hold bit 2, so 0x802f80 returns without a packet.
  const from = world.events.length;
  casterState(me)!.cooldowns = {};
  assert.deepEqual(press(BATTLE, me.id), []);
  run(world, 1600, systems);
  assert.equal(casts(BATTLE, from).length, 0, "no second cast");
});

test("Thunder Clap and Taunt are refused in Berserker Stance and allowed after Battle or Defensive Stance", () => {
  const { world, systems, me, press, fresh, casts } = lab("melee");
  fresh();
  press(47502);
  run(world, 1600, systems);
  assert.equal(casts(47502).length, 0, "Thunder Clap needs Battle or Defensive Stance");
  fresh();
  press(DEFENSIVE, me.id);
  run(world, 1600, systems);
  assert.equal(me.sheet!.form, 18);
  fresh();
  press(355);
  run(world, 1600, systems);
  assert.equal(casts(355).length, 1, "Taunt in Defensive Stance");
});

test("Enraged Regeneration needs an enrage (AURA_STATE_ENRAGE: an aura of dispel type 9); after Berserker Rage it casts", () => {
  const { world, systems, me, press, fresh, casts } = lab("melee");
  fresh();
  press(55694, me.id);
  run(world, 1600, systems);
  assert.equal(casts(55694).length, 0, "refused without an enrage");
  fresh();
  press(18499, me.id);
  run(world, 1600, systems);
  assert.ok(me.auras.some((a) => a.spell === 18499), "Berserker Rage held");
  fresh();
  press(55694, me.id);
  run(world, 1600, systems);
  assert.equal(casts(55694).length, 1, "Enraged Regeneration with Berserker Rage");
});

test("Intercept moves the warrior at 42 yd/s to the dummy and stuns it (SE l.5164–5203); within 8 yd the client refuses it", () => {
  const { world, systems, me, dummy, press, fresh } = lab("melee");
  fresh();
  assert.deepEqual(press(20252), ["SPELL_FAILED_TOO_CLOSE"], "SpellRange's 8 yd minimum (0x809610)");
  me.pos = { x: dummy.pos.x + 15, y: dummy.pos.y };
  fresh();
  const from = world.events.length;
  assert.deepEqual(press(20252), []);
  run(world, 100, systems);
  assert.equal(me.move.kind, "point", "charging");
  run(world, 1000, systems);
  const reach = Math.hypot(me.pos.x - dummy.pos.x, me.pos.y - dummy.pos.y);
  assert.ok(reach < 5, `arrived beside the dummy (${reach.toFixed(2)} yd)`);
  assert.ok(world.events.slice(from).some((e) => e.e === "aura" && e.unit === dummy.id && e.spell === 20253 && e.on), "Intercept's stun 20253");
});

test("Protection charges in Defensive Stance and in combat through Warbringer, gaining Charge's 15 rage (34846)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab("tank");
  assert.equal(me.sheet!.form, 18);
  me.pos = { x: dummy.pos.x + 15, y: dummy.pos.y };
  fresh();
  me.power = 0;
  assert.deepEqual(press(11578), []);
  run(world, 1500, systems);
  assert.equal(casts(11578).length, 1);
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === 34846), "Charge's rage 34846");
  assert.ok(me.power >= 150, `rage ${me.power}`);
});

test("Retaliation strikes back at a melee attacker in front of the warrior (spell_warr_retaliation, WAR l.898–925)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab("melee");
  fresh();
  press(BATTLE, me.id);
  run(world, 1600, systems);
  fresh();
  press(20230, me.id);
  run(world, 100, systems);
  assert.equal(casts(20230).length, 1);
  const from = world.events.length;
  procMelee(world, dummy, me, 0, { outcome: "hit", damage: 100, blocked: 0 }, 1, world.time);
  assert.ok(world.events.slice(from).some((e) => e.e === "spell" && e.unit === me.id && e.spell === 20240), "Retaliation's strike 20240");
});

test("Vigilance on a friend: 68066 on the friend, the redirect 59665, and a hit taken resets Taunt (spell_warr_vigilance, WAR l.719–800)", () => {
  const { world, systems, me, dummy, friend, press, fresh, casts } = lab("tank");
  fresh();
  press(50720, friend.id);
  run(world, 1600, systems);
  assert.equal(casts(50720).length, 1);
  assert.ok(friend.auras.some((a) => a.spell === 50720 && a.source === me.id), "Vigilance on the friend");
  assert.ok(friend.auras.some((a) => a.spell === 68066), "the damage reduction 68066");
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === friend.id && e.spell === 59665), "the threat redirect 59665");
  casterState(me)!.cooldowns[355] = world.time + 8000;
  procMelee(world, dummy, friend, 0, { outcome: "hit", damage: 100, blocked: 0 }, 1, world.time);
  assert.ok((casterState(me)!.cooldowns[355] ?? 0) <= world.time, "Taunt's cooldown reset by 50725");
});

test("Mocking Blow casts in Defensive Stance; Shattering Throw needs Battle Stance and its 1.5 s cast", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab("tank");
  fresh();
  press(694);
  run(world, 1600, systems);
  assert.equal(casts(694).length, 1, "Mocking Blow in Defensive Stance");
  fresh();
  press(64382);
  run(world, 2000, systems);
  assert.equal(casts(64382).length, 0, "Shattering Throw refused in Defensive Stance");
  fresh();
  press(BATTLE, me.id);
  run(world, 1600, systems);
  fresh();
  const from = world.events.length;
  press(64382);
  run(world, 1000, systems);
  assert.equal(casts(64382, from).length, 0, "still casting");
  run(world, 1000, systems);
  assert.equal(casts(64382, from).length, 1, "Shattering Throw after its cast");
  assert.ok(world.events.slice(from).some((e) => e.e === "damage" && e.unit === dummy.id && e.spell === 64382), "its damage");
});

test("Fury's Charge in Battle Stance: out of combat it charges and engages the dummy; in the fight it is refused (SPELL_ATTR0_NOT_IN_COMBAT_ONLY_PEACEFUL, S l.6008–6009)", () => {
  const { world, systems, me, dummy, press, fresh, casts } = lab("melee");
  fresh();
  press(BATTLE, me.id);
  run(world, 1600, systems);
  assert.equal(world.combatStart, null, "the dummy is out of combat until attacked (bosses/dummy)");
  me.pos = { x: dummy.pos.x + 15, y: dummy.pos.y };
  fresh();
  press(11578);
  run(world, 1000, systems);
  assert.equal(casts(11578).length, 1, "Charge out of combat");
  assert.ok(Math.hypot(me.pos.x - dummy.pos.x, me.pos.y - dummy.pos.y) < 5, "arrived");
  assert.ok(world.combatStart !== null, "in combat after the charge");
  me.pos = { x: dummy.pos.x + 15, y: dummy.pos.y };
  me.move = { kind: "none" };
  fresh();
  const from = world.events.length;
  press(11578);
  run(world, 200, systems);
  assert.equal(casts(11578).length, 1, "refused in combat without Warbringer");
  assert.ok(world.events.slice(from).some((e) => JSON.stringify(e).includes("SPELL_FAILED_AFFECTING_COMBAT")), "SPELL_FAILED_AFFECTING_COMBAT");
});
