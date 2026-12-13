import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { casterState, enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { auraScripts, type RemoveMode } from "../src/engine/spells/hooks.ts";
import { expireAuras, kill, removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { mageSheet } from "./spell-helpers.ts";

function lab(decide: Decider) {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "marrowgar";
  const sheet = mageSheet();
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: 30, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}
/** A recorder stands in for Living Bomb's script (restored after): it records each removal. */
function recordRemovals(): { calls: { mode: RemoveMode; at: number }[]; undo: () => void } {
  const calls: { mode: RemoveMode; at: number }[] = [];
  const before = auraScripts["spell_mage_living_bomb"];
  auraScripts["spell_mage_living_bomb"] = { casts: [], afterRemove: { 1: (_w, _h, _a, mode, at) => { calls.push({ mode, at }); } } };
  return { calls, undo: () => { if (before) auraScripts["spell_mage_living_bomb"] = before; else delete auraScripts["spell_mage_living_bomb"]; } };
}
const castsOnce = (spell: number, times = 1): Decider => { let n = 0; return (_w, unit) => (n++ < times ? { spell, target: unit.target! } : null); };

test("an aura that runs out goes at its exact ms, after its last tick, with mode expire (U l.3780–3790)", () => {
  const r = recordRemovals();
  try {
    const { world, mage, systems } = lab(castsOnce(55360));
    run(world, 20_000, systems);
    const landed = casterState(mage)!.log[0]!;
    assert.ok(!landed.miss, "a miss applies nothing: if the seed misses, pick one that hits");
    assert.deepEqual(r.calls, [{ mode: "expire", at: landed.landed + 12_000 }]);
    const ticks = eventsOf(world.events, "damage").filter((e) => e.tick && e.spell === 55360);
    const off = world.events.findIndex((e) => e.e === "aura" && !e.on && e.spell === 55360);
    assert.equal(ticks.length, 4);
    assert.ok(world.events.indexOf(ticks[3]!) < off, "the last tick before the removal");
  } finally { r.undo(); }
});

test("a refresh is no removal (SA l.1083–1113): the hook comes once, at the second cast's expiry", () => {
  const r = recordRemovals();
  try {
    const { world, mage, systems } = lab(castsOnce(55360, 2));
    run(world, 25_000, systems);
    const hits = casterState(mage)!.log.filter((x) => !x.miss);
    assert.equal(r.calls.length, 1);
    assert.equal(r.calls[0]!.at, hits.at(-1)!.landed + 12_000);
  } finally { r.undo(); }
});

test("a refresh keeps the aura's identity: the same entry, its `since` unchanged (Aura::ModStackAmount SA l.1083–1113)", () => {
  const { world, mage, dummy, systems } = lab(castsOnce(55360, 2));
  run(world, 1_000, systems);
  const first = dummy.auras.find((a) => a.spell === 55360)!;
  const since = first.since;
  assert.equal(since, casterState(mage)!.log[0]!.landed);
  run(world, 3_000, systems);
  const hits = casterState(mage)!.log.filter((x) => !x.miss);
  assert.equal(hits.length, 2, "both casts hit (pick a seed that does)");
  const held = dummy.auras.filter((a) => a.spell === 55360);
  assert.equal(held.length, 1);
  assert.equal(held[0], first);
  assert.equal(held[0]!.since, since);
  assert.equal(held[0]!.until, hits[1]!.landed + 12_000);
});

test("death removes the runner's auras with mode death; an explicit removal passes its mode", () => {
  const r = recordRemovals();
  try {
    const { world, mage, dummy, systems } = lab(castsOnce(55360));
    run(world, 3_000, systems);
    assert.ok(!casterState(mage)!.log[0]!.miss, "pick a seed that hits");
    kill(world, dummy);
    assert.deepEqual(r.calls.map((c) => c.mode), ["death"]);
    const other = lab(castsOnce(55360));
    run(other.world, 3_000, other.systems);
    const held = other.dummy.auras.find((a) => a.spell === 55360)!;
    removeAuraEntry(other.world, other.dummy, held, "enemySpell");
    assert.equal(r.calls.at(-1)!.mode, "enemySpell");
  } finally { r.undo(); }
});

test("expireAuras removes the expired entry, not the first of its spell (by identity, with its source)", () => {
  const { world, mage, dummy } = lab(() => null);
  dummy.auras.push({ spell: 12345, until: 5_000, source: 7 }, { spell: 12345, until: 100, source: mage.id });
  world.time = 200;
  expireAuras(world);
  assert.deepEqual(dummy.auras.map((a) => a.source), [7]);
  assert.equal(eventsOf(world.events, "aura").at(-1)!.source, mage.id);
});

test("a runner's aura whose AzerothCore script is not built is an error, never skipped", () => {
  // Living Bomb's script is built (Task 8); taken out of the table for this test, the cast must throw. enableCaster
  // would refuse the kit without it (engine-spell-kit-check.test.ts), so it goes after the enable. Since every script of a spell is
  // required at its CheckCast (scriptCalls.ts spellScriptsOf, charmed runners Task 11), the error comes at the cast, before any hit.
  const real = auraScripts["spell_mage_living_bomb"];
  assert.ok(real, "the real script is registered");
  const { world, mage, systems } = lab(castsOnce(55360));
  delete auraScripts["spell_mage_living_bomb"];
  try {
    assert.throws(() => run(world, 20_000, systems), /spell_mage_living_bomb is not built/);
    assert.equal(casterState(mage)!.log.length, 0, "refused at the cast's CheckCast");
  } finally { auraScripts["spell_mage_living_bomb"] = real!; }
});
