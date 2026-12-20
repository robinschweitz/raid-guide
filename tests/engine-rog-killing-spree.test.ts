// tests/engine-rog-killing-spree.test.ts
// Killing Spree 51690 on the Combat Rogue's runner (17 Dec 2026): spell_rog_killing_spree (ROG l.375–421) lists the enemies within 10 yd
// (effect 1's DUMMY at TARGET_DEST_CASTER / TARGET_UNIT_DEST_AREA_ENEMY) on the rogue's aura, or finishes the cast with
// SPELL_FAILED_OUT_OF_RANGE when there are none; spell_rog_killing_spree_aura (ROG l.305–372): 61851 (+20 % damage) for the aura's 2 s and,
// at each of its five ticks (500 ms, SPELL_ATTR5_EXTRA_INITIAL_PERIOD), 57840 (the teleport behind a random listed enemy) and 57841 (the
// weapon strike, its off hand 57842). ALLOW_ONLY_ABILITY (effect 2) refuses the rogue's own casts meanwhile (CheckCast S l.5896–5899).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { creatureOf } from "../src/engine/spells/melee.ts";

const KILLING_SPREE = 51690, DMG_BUFF = 61851, STRIKE = 57841, OFF_HAND = 57842, SINISTER_STRIKE = 48638;
const f = Math.fround;

function lab() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "rogue" });
  const me = world.units.find((u) => u.ai.controlled)!;
  me.target = 0;
  const dummy = world.units[0]!;
  // Beside the dummy, in front of it: the teleport puts the rogue behind it.
  me.pos = { x: dummy.pos.x + Math.cos(dummy.facing) * 2, y: dummy.pos.y + Math.sin(dummy.facing) * 2 };
  me.facing = dummy.facing + Math.PI;
  const bar = barOf("rogue:melee");
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}

const held = (u: { auras: { spell: number }[] }, spell: number) => u.auras.find((a) => a.spell === spell);

test("Killing Spree: five strikes at 500 ms, the rogue behind the dummy, +20 % for 2 s, his own casts refused meanwhile", () => {
  const { world, systems, me, dummy, press } = lab();
  me.power = 100;
  const from = world.events.length, start = world.time;
  press(KILLING_SPREE);
  run(world, 20, systems);
  assert.ok(held(me, KILLING_SPREE), "the aura on the rogue");
  assert.ok(held(me, DMG_BUFF), "61851 at its apply (ROG l.320–323)");
  assert.deepEqual(me.auras.find((a) => a.spell === KILLING_SPREE)!.scripts?.["spell_rog_killing_spree"], { "0": dummy.id }, "the dummy listed (ROG l.412–419)");
  // Behind the dummy: its radius 2 + the dummy's bounding radius, facing as the dummy (S l.1781–1816, SE l.1281–1283).
  const dist = f(2 + f(creatureOf(world, dummy).boundingRadius));
  assert.ok(Math.abs(me.pos.x - (dummy.pos.x - Math.cos(dummy.facing) * dist)) < 1e-3 && Math.abs(me.pos.y - (dummy.pos.y - Math.sin(dummy.facing) * dist)) < 1e-3, `behind the dummy: ${JSON.stringify(me.pos)}`);
  assert.equal(me.facing, dummy.facing);
  assert.ok(world.events.slice(from).some((e) => e.e === "teleport" && e.unit === me.id));
  // ALLOW_ONLY_ABILITY: SPELL_FAILED_SPELL_IN_PROGRESS for Sinister Strike (the "casting" refusal).
  assert.equal(planCast(world, me, { spell: SINISTER_STRIKE, target: dummy.id }, world.time), "casting");
  run(world, 2100, systems);
  const strikes = world.events.slice(from).filter((e) => (e.e === "damage" || e.e === "miss") && "source" in e && e.source === me.id && "spell" in e && e.spell === STRIKE);
  assert.equal(strikes.length, 5, "a tick at the apply and at 500, 1000, 1500, 2000 ms");
  const offHand = world.events.slice(from).filter((e) => (e.e === "damage" || e.e === "miss") && "source" in e && e.source === me.id && "spell" in e && e.spell === OFF_HAND);
  assert.ok(offHand.length > 0, "the off hand's 57842 through 57841's TRIGGER_SPELL");
  assert.equal(held(me, KILLING_SPREE), undefined, "2 s");
  assert.equal(held(me, DMG_BUFF), undefined, "61851 goes with it (ROG l.352–355)");
  // 2 min, 45 s less with the premade's Glyph of Killing Spree 63252 (its SPELLMOD_COOLDOWN on 51690).
  const glyph = me.sheet!.auras.includes(63252);
  assert.equal((casterState(me)!.cooldowns[KILLING_SPREE] ?? 0) - start, glyph ? 75000 : 120000, "the cooldown");
  assert.notEqual(planCast(world, me, { spell: SINISTER_STRIKE, target: dummy.id }, world.time), "casting");
});

test("no enemy within 10 yd: FinishCast(SPELL_FAILED_OUT_OF_RANGE), no cooldown, the GCD taken (S l.4035–4042, l.3817–3821)", () => {
  const { world, systems, me, press } = lab();
  me.pos = { x: me.pos.x + 30, y: me.pos.y };
  me.power = 100;
  const from = world.events.length;
  press(KILLING_SPREE);
  run(world, 20, systems);
  assert.equal(held(me, KILLING_SPREE), undefined);
  const failed = world.events.slice(from).find((e) => e.e === "castFailed" && e.unit === me.id);
  assert.ok(failed && failed.e === "castFailed" && failed.spell === KILLING_SPREE && failed.reason === "range");
  const state = casterState(me)!;
  assert.equal(state.cooldowns[KILLING_SPREE] ?? 0, 0, "no cooldown");
  assert.ok((state.gcd[133] ?? 0) > world.time, "the GCD");
});

test("a listed enemy out of the teleport's range at a tick: the casts fail and the aura runs its 2 s (no aura effect named, ROG l.339, l.345)", () => {
  // Found on Deathwhisper 10N (rising-gods, seed 5, 17 Dec 2026): she was listed at the cast and stood 18.6 yd off at a later tick (the
  // rogue teleported behind a cultist meanwhile). CastSpell(target, id, true) passes no triggering aura effect (Unit.h l.1692), so the
  // failed cast leaves the aura as it is (S l.3656–3666 needs m_triggeredByAuraSpell).
  const { world, systems, me, dummy, press } = lab();
  me.power = 100;
  const from = world.events.length;
  press(KILLING_SPREE);
  run(world, 20, systems);
  const aura = me.auras.find((a) => a.spell === KILLING_SPREE)!;
  const until = aura.until;
  dummy.pos = { x: dummy.pos.x + 120, y: dummy.pos.y }; // beyond 57840's 100 yd (SpellInfoCorrections.cpp l.766–770)
  run(world, 1000, systems);
  assert.equal(me.auras.find((a) => a.spell === KILLING_SPREE)?.until, until, "the aura keeps its end");
  const strikes = world.events.slice(from).filter((e) => (e.e === "damage" || e.e === "miss") && "source" in e && e.source === me.id && "spell" in e && e.spell === STRIKE);
  assert.equal(strikes.length, 1, "only the strike at the apply");
  run(world, 1100, systems);
  assert.equal(held(me, KILLING_SPREE), undefined, "gone after 2 s");
});
