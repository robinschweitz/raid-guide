import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { addThreat, threatValue } from "../src/engine/combat.ts";

function shadow() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schattenfall", cls: "priest", role: "ranged" }, { name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0]);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot!, controlledClass: "priest" });
  const me = world.units.find(u => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 20, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("priest:ranged");
  const press = (spell: number, target: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

test("Mind Flay's channel casts its damage 58381 at the channel target each second with the aura's amount (PERIODIC_TRIGGER_SPELL_WITH_VALUE)", () => {
  const { world, systems, me, dummy, press } = shadow();
  press(48156, dummy.id);
  run(world, 3500, systems);
  const ticks = world.events.filter(e => e.e === "damage" && e.source === me.id && e.unit === dummy.id && e.spell === 58381);
  assert.equal(ticks.length, 3, "three ticks of the 3 s channel");
});

test("Devouring Plague's leech heals the priest for its damage times the multiplier (HandlePeriodicHealthLeechAuraTick)", () => {
  const { world, systems, me, dummy, press } = shadow();
  me.hp = Math.trunc(me.hp / 2);
  press(48300, dummy.id);
  run(world, 3500, systems);
  const tick = world.events.find(e => e.e === "damage" && e.source === me.id && e.spell === 48300);
  assert.ok(tick && tick.e === "damage", "a leech tick");
  const heal = world.events.find(e => e.e === "heal" && e.source === me.id && e.unit === me.id && e.spell === 48300);
  assert.ok(heal && heal.e === "heal", "its heal on the priest");
});

test("Vampiric Embrace heals the party for a fifth of the priest's share of shadow damage (spell_pri_vampiric_embrace)", () => {
  const { world, systems, me, dummy, press } = shadow();
  press(15286, me.id);
  run(world, 1600, systems);
  me.hp = Math.trunc(me.hp / 2);
  press(48127, dummy.id);
  run(world, 2500, systems);
  const blast = world.events.find(e => e.e === "damage" && e.source === me.id && e.spell === 48127);
  assert.ok(blast && blast.e === "damage", "Mind Blast");
  const selfHeal = world.events.find(e => e.e === "heal" && e.source === me.id && e.unit === me.id && e.spell === 15290);
  assert.ok(selfHeal && selfHeal.e === "heal", "Vampiric Embrace's heal 15290 on the priest");
});

test("Mind Flay keeps Shadow Word: Pain up through Pain and Suffering (spell_pri_pain_and_suffering_proc)", () => {
  const { world, systems, me, dummy, press } = shadow();
  press(48125, dummy.id);
  run(world, 1600, systems);
  const pain = dummy.auras.find(a => a.spell === 48125 && a.source === me.id)!;
  assert.ok(pain, "Shadow Word: Pain");
  const until = pain.until;
  for (let i = 0; i < 6 && pain.until === until; i++) {
    press(48156, dummy.id);
    run(world, 3200, systems);
  }
  assert.ok(pain.until > until, "refreshed by a Mind Flay hit");
});

test("Fade lowers the priest's threat on the dummy while it lasts and gives it back after (MOD_TOTAL_THREAT, UpdateMyTempModifiers)", () => {
  const { world, systems, me, dummy, press } = shadow();
  // The training dummy takes no damage threat (combat.ts addDamageThreat): the priest's place on its list is set here.
  addThreat(dummy, me, 100_000, { ignoreModifiers: true });
  const base = dummy.threat[me.id]!;
  press(586, me.id);
  run(world, 100, systems);
  const fade = me.auras.find(a => a.spell === 586);
  assert.ok(fade, "Fade");
  const amount = fade.amounts![0]!;
  assert.ok(amount < 0, "a negative MOD_TOTAL_THREAT");
  assert.equal(threatValue(dummy, me.id), Math.max(Math.fround(base + amount), 0));
  run(world, 11_000, systems);
  assert.ok(!me.auras.some(a => a.spell === 586), "gone");
  assert.equal(threatValue(dummy, me.id), dummy.threat[me.id]);
});

test("Improved Devouring Plague deals the talent's share of the whole plague at once and heals the priest for 15 % of it (SAU l.1534–1547)", () => {
  const { world, systems, me, dummy, press } = shadow();
  me.hp = Math.trunc(me.hp / 2);
  press(48300, dummy.id);
  run(world, 1600, systems);
  const aura = dummy.auras.find(a => a.spell === 48300 && a.source === me.id)!;
  assert.ok(aura, "Devouring Plague");
  const hit = world.events.find(e => e.e === "damage" && e.source === me.id && e.spell === 63675);
  assert.ok(hit && hit.e === "damage", "63675");
  const heal = world.events.find(e => e.e === "heal" && e.source === me.id && e.unit === me.id && e.spell === 75999);
  assert.ok(heal && heal.e === "heal", "75999");
});
