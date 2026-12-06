import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addThreat } from "../src/engine/combat.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence, secondDummy, dkSheet } from "./dk-helpers.ts";
import { canCast, type Decider } from "../src/engine/spells/runner.ts";

const HAND_OF_RECKONING = 62124, HOR_DAMAGE = 67485, RIGHTEOUS_DEFENSE = 31789, RD_TAUNT = 31790, VINDICATION = 26017;

/** The paladin's lab with a friendly Death Knight 4 yd beside him; `spells(friendId)` gives the decider's casts. */
function labWith(spells: (friend: number) => Parameters<typeof castSequence>[0], seed: number, keep: readonly number[] = []) {
  let decide: Decider = () => null;
  const lab = palLab((w, u, at) => decide(w, u, at), { seed, enable: true, keep });
  const s = dkSheet([]);
  const friend = addUnit(lab.world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
  decide = castSequence(spells(friend.id));
  return { ...lab, friend };
}

test("Hand of Reckoning at a creature whose victim is someone else: 67485's damage, then the threat copy (SE l.3524–3526, l.3540–3541)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy, friend, systems } = labWith(() => [HAND_OF_RECKONING], seed);
    addThreat(dummy, friend, 5000, { ignoreModifiers: true });
    run(world, 200, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === HAND_OF_RECKONING)) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === HOR_DAMAGE && e.unit === dummy.id));
    assert.ok((dummy.threat[pal.id] ?? 0) >= 5000);
    return;
  }
  assert.fail("40 seeds without a taunt");
});

test("Hand of Reckoning at his own victim: no 67485 (l.3524: GetVictim() != caster)", () => {
  const { world, pal, dummy, systems } = labWith(() => [HAND_OF_RECKONING], 1);
  addThreat(dummy, pal, 5000, { ignoreModifiers: true });
  run(world, 200, systems);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.spell === HOR_DAMAGE));
});

test("Hand of Reckoning with Vindication: 26017 put on the hit target (m_preCastSpell, S l.9183–9202, AddAura l.3363–3376)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, friend, systems } = labWith(() => [HAND_OF_RECKONING], seed);
    addThreat(dummy, friend, 5000, { ignoreModifiers: true });
    run(world, 200, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === HAND_OF_RECKONING)) continue;
    assert.ok(dummy.auras.some((a) => a.spell === VINDICATION));
    return;
  }
  assert.fail("40 seeds without a taunt");
});

test("Righteous Defense: refused at a friend no creature attacks (PAL l.1145–1146: BAD_TARGETS)", () => {
  const { world, pal, friend } = labWith(() => [], 1);
  assert.equal(canCast(world, pal, { spell: RIGHTEOUS_DEFENSE, target: friend.id }, 0), "target");
});

test("Righteous Defense: 31790 at 3 of the friend's 4 attackers, picked from the caster's stream (SE l.738–766); effect 1's cast at the paladin himself fails (PAL l.1158–1163, S l.6097–6106)", () => {
  const { world, pal, dummy, friend, systems } = labWith((id) => [{ spell: RIGHTEOUS_DEFENSE, target: id }], 1);
  const others = [secondDummy(world, { x: 3, y: 4 }), secondDummy(world, { x: 3, y: 6 }), secondDummy(world, { x: 3, y: 8 })];
  for (const c of [dummy, ...others]) addThreat(c, friend, 1000, { ignoreModifiers: true });
  assert.equal(canCast(world, pal, { spell: RIGHTEOUS_DEFENSE, target: friend.id }, 0), null);
  run(world, 300, systems);
  const creatures = new Set([dummy, ...others].map((c) => c.id));
  const tried = eventsOf(world.events, "spell").filter((e) => e.spell === RD_TAUNT && creatures.has(e.target!)).map((e) => e.target);
  assert.equal(new Set(tried).size, 3);
  // Effect 1's CastSpell of 31790 at himself fails its explicit target check (an enemy spell at a friend; S6b's defense capture: SMSG_CAST_FAILED
  // 31790 result 27 and no aura on him).
  assert.ok(!pal.auras.some((a) => a.spell === RD_TAUNT), "no 31790 on the paladin");
  assert.ok(!eventsOf(world.events, "spell").some((e) => e.spell === RD_TAUNT && e.target === pal.id), "no 31790 cast at the paladin");
});
