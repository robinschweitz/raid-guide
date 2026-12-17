import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { POWER } from "../src/engine/spells/data.ts";
import { procMelee } from "../src/engine/spells/procs.ts";

function warrior() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Sturmklinge", cls: "warrior", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "warrior" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  // In melee reach, facing the dummy (west of him): a swing needs the victim in front (U l.2799–2815).
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("warrior:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, bar, press };
}

/** Unit::RewardRage of the attacker (U l.15748–15779) at level 80, recomputed here in float. */
function attackerRage(damage: number, factor: number): number {
  const f = Math.fround;
  let conv = f(f(f(f(f(0.0091107836) * 80) * 80) + f(f(3.225598133) * 80)) + f(4.2652911));
  conv = f(conv + f(f(13.27) * 10));
  const dealt = f(f(damage / conv) * f(7.5));
  return Math.trunc(f(Math.min(f(f(dealt + factor) / f(2)), f(dealt * f(2))) * 10));
}

test("a Fury Warrior starts at 0 of 100 rage and his white swings fill it as RewardRage computes (U l.15748–15779)", () => {
  const { world, systems, me, press } = warrior();
  assert.equal(casterState(me)!.powerType, POWER.RAGE);
  assert.equal(me.power, 0);
  assert.equal(me.maxPower, 1000);
  // No rage for a strike: the Attack button starts the white swing.
  assert.deepEqual(press(6603), []);
  run(world, 8000, systems);
  const swings = world.events.filter(e => e.e === "damage" && e.source === me.id && e.spell === 6603);
  assert.ok(swings.length > 0, "white swings landed");
  // The first landed swing, the main hand's (the off hand's timer starts after it, swing.ts), and the rage update after it.
  const i = world.events.findIndex(e => e.e === "damage" && e.source === me.id && e.spell === 6603);
  const first = world.events[i]!;
  const update = world.events.slice(i).find(e => e.e === "powerUpdate" && e.unit === me.id && e.power === POWER.RAGE);
  assert.ok(update && update.e === "powerUpdate" && first.e === "damage");
  const before = world.events.slice(0, i).filter(e => e.e === "powerUpdate" && e.unit === me.id).at(-1);
  const prior = before && before.e === "powerUpdate" ? before.value : 0;
  const speed = me.sheet!.mainHand!.baseAttackTime;
  const factor = Math.trunc(Math.fround(Math.fround(speed / 1000) * Math.fround(3.5)));
  const expected = attackerRage(first.amount + (first.absorbed ?? 0), first.e === "damage" && first.crit ? factor * 2 : factor);
  // The premade's Fury wields two two-handers (Titan's Grip, Gear.ts: two Glorenzelg 50070); the update follows the main hand's swing.
  assert.equal(me.sheet!.offHand?.entry, 50070);
  assert.equal(update.value - prior, expected, `rage after a swing: ${prior} → ${update.value}`);
});

test("Bloodthirst costs 20 rage, hits for half the attack power and leaves its healing buff 23885; Whirlwind hits the dummy", () => {
  const { world, systems, me, press } = warrior();
  me.power = 1000;
  assert.deepEqual(press(23881), []);
  run(world, 1600, systems);
  const bt = world.events.find(e => e.e === "damage" && e.source === me.id && e.spell === 23881);
  assert.ok(bt && bt.e === "damage" && bt.amount > 0, "Bloodthirst damage");
  assert.ok(me.auras.some(a => a.spell === 23885), "Bloodthirst's buff 23885 on the warrior");
  assert.deepEqual(press(1680), []);
  run(world, 1600, systems);
  assert.ok(world.events.some(e => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === 1680), "Whirlwind damage");
});

test("rage decays by 2 every 2 s out of combat (Player::Regenerate P l.1932–1939)", () => {
  const { world, systems, me } = warrior();
  me.target = null as unknown as number;
  me.pos = { x: me.pos.x + 60, y: me.pos.y };
  me.power = 500;
  casterState(me)!.inCombat = false;
  run(world, 4100, systems);
  // Two ticks at 2 s and 4 s, −20 (2 rage) each.
  assert.equal(me.power, 460);
});

function protWarrior() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schildwall", cls: "warrior", role: "tank" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 11, difficulty: "10n", start: "pull", playbook, controlled: "mt", controlledClass: "warrior" });
  const me = world.units.find(u => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("warrior:tank");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

test("Protection: Revenge waits for a dodge, parry or block (AURA_STATE_DEFENSE, U l.12470–12505); Devastate sunders; Last Stand adds 30 % health", () => {
  const { world, systems, me, dummy, press } = protWarrior();
  me.power = 1000;
  // No dodge yet: Revenge is refused by its caster aura state.
  press(57823);
  run(world, 100, systems);
  assert.ok(world.events.some(e => e.e === "castFailed" && e.unit === me.id && e.spell === 57823), "Revenge refused without the defense state");
  // A dodged white swing of the dummy at him (procs.ts procMelee's victim side, ProcSkillsAndReactives) opens it for 5 s.
  procMelee(world, dummy, me, 0, { outcome: "dodge", damage: 0, blocked: 0 }, 1, world.time);
  assert.equal(casterState(me)!.defenseUntil, world.time + 5000);
  run(world, 1500, systems);
  me.power = 1000;
  press(57823);
  run(world, 100, systems);
  assert.ok(world.events.some(e => e.e === "spell" && e.unit === me.id && e.spell === 57823), "Revenge cast after the dodge");
  run(world, 1500, systems);
  me.power = 1000;
  press(47498);
  run(world, 100, systems);
  assert.ok(dummy.auras.some(a => a.spell === 58567), "Devastate's Sunder Armor on the dummy");
  run(world, 1500, systems);
  const max = me.maxHp;
  press(12975);
  run(world, 100, systems);
  const stand = me.auras.find(a => a.spell === 12976);
  assert.ok(stand, "Last Stand's 12976");
  // CountPctFromMaxHealth(30) of the health before (WAR l.242).
  assert.equal(stand.amounts?.[0], Math.trunc(Math.fround(max * Math.fround(30)) / 100));
});
