import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import "../src/engine/bosses/index.ts";
import { spawnMarrowgar, engage, MARROWGAR, marrowgarSystems } from "../src/engine/bosses/marrowgar/script.ts";
import { hasAura } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { eventsOf } from "../src/engine/stream.ts";

// The room as the playbook stands: the tank on his spot west of the boss, one player far on the right
// bait spot, one in the stack 4.6 yd behind him.
function room(seed = 1, start: "pull" | "storm" | "spikes" = "pull") {
  const w = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
  // His module (the registry, imported above): a Coldflame tick's hit roll reads its caster's creature data (spells/rolls.ts).
  w.boss = "marrowgar";
  const boss = spawnMarrowgar(w, { x: -410.8, y: 2211.3 });
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: -424.4, y: 2211.3 }, maxHp: 1e9 });
  const far = addUnit(w, { kind: "player", name: "Far", role: "ranged", pos: { x: -390, y: 2179.3 }, maxHp: 1e9 });
  const near = addUnit(w, { kind: "player", name: "Near", role: "melee", pos: { x: -406.2, y: 2211.3 }, maxHp: 1e9 });
  engage(w, boss, tank, start);
  return { w, boss, tank, far, near };
}

test("health is basehp2 13945 × HealthModifier 500 (10N), combat reach 20.25", () => {
  const { boss } = room();
  assert.equal(boss.maxHp, 6972500);
  assert.equal(boss.combatReach, 20.25);
});

test("Bone Storm: the 3 s cast 45–50 s after the pull, the storm 3.05 s after it, 20 s long in 10-man", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { w } = room(seed);
    run(w, 80000, marrowgarSystems);
    const cast = eventsOf(w.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm)!;
    assert.ok(cast.t >= 45000 && cast.t <= 50050, `cast at ${cast.t}`);
    const on = eventsOf(w.events, "aura").find((e) => e.spell === MARROWGAR.spells.boneStorm && e.on)!;
    assert.ok(on.t - cast.t >= 3000 && on.t - cast.t <= 3100);
    const off = eventsOf(w.events, "aura").find((e) => e.spell === MARROWGAR.spells.boneStorm && !e.on)!;
    assert.ok(off.t - (cast.t + 3050) >= 20000 && off.t - (cast.t + 3050) <= 20100, `storm lasted ${off.t - cast.t - 3050}`);
  }
});

test("a storm start casts Bone Storm 5 s after the pull", () => {
  const { w } = room(1, "storm");
  run(w, 9000, marrowgarSystems);
  const cast = eventsOf(w.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneStorm)!;
  assert.ok(cast.t >= 5000 && cast.t <= 5100);
});

test("the first charge goes to the farthest player inside the room, at 25 yd/s", () => {
  const { w, boss, far } = room(5, "storm");
  run(w, 9000, marrowgarSystems);
  const charge = eventsOf(w.events, "move").find((e) => e.unit === boss.id && e.speed === 25)!;
  assert.deepEqual(charge.to, far.pos);
});

test("passive through the storm he has no victim, so the tank can be charged too (UpdateVictim, AttackStop)", () => {
  const { w, boss, tank } = room(5, "storm");
  run(w, 5000, marrowgarSystems); // the warning: REACT_PASSIVE
  tank.pos = { x: -380, y: 2250 }; // the tank is now the farthest
  run(w, 4000, marrowgarSystems);
  assert.equal(boss.target, null);
  const charge = eventsOf(w.events, "move").find((e) => e.unit === boss.id && e.speed === 25)!;
  assert.equal(charge.target, tank.id);
  run(w, 25000, marrowgarSystems); // after the storm he takes his victim again
  assert.equal(boss.target, tank.id);
});

test("on arrival four storm flames start on the world diagonals", () => {
  const { w, boss } = room(5, "storm");
  run(w, 12000, marrowgarSystems);
  const arrived = eventsOf(w.events, "stop").find((e) => e.unit === boss.id && e.t > 8000)!;
  const heads = w.units.filter((u) => u.kind === "coldflame" && u.ai.head && (u.ai.born as number) >= arrived.t);
  assert.equal(heads.length, 4);
  const angles = heads.map((h) => Math.round(((h.facing / Math.PI) * 4 + 8) % 8)).sort();
  assert.deepEqual(angles, [1, 3, 5, 7]);
});

test("Coldflame goes at a random player outside his model and not impaled; with nobody outside, at anyone", () => {
  const { w, far, near } = room(11);
  run(w, 5100, marrowgarSystems);
  const flame = eventsOf(w.events, "spell").find((e) => e.spell === MARROWGAR.spells.coldflame)!;
  assert.equal(flame.target, far.id); // Near stands inside his model (4.6 yd), Far 37 yd away
  assert.notEqual(flame.target, near.id);
});

test("a Coldflame trail burns 6000 a second within 3 yd for 3 s; the stack 4.6 yd behind him is safe", () => {
  const { w, near, far } = room(11);
  run(w, 20000, marrowgarSystems);
  const hits = (id: number) => eventsOf(w.events, "damage").filter((e) => e.spell === MARROWGAR.spells.coldflameDamage && e.unit === id);
  assert.equal(hits(near.id).length, 0);
  assert.ok(hits(far.id).length > 0);
  assert.ok(hits(far.id).every((e) => e.amount === 6000));
});

test("Bone Spike Graveyard: a 3 s cast 10–15 s in, one spike in 10-man on a player who is not his victim", () => {
  const { w, tank } = room(2);
  run(w, 20000, marrowgarSystems);
  const cast = eventsOf(w.events, "cast").find((e) => e.spell === MARROWGAR.spells.boneSpikeGraveyard)!;
  assert.ok(cast.t >= 10000 && cast.t <= 15100, `cast at ${cast.t}`);
  const spikes = w.units.filter((u) => u.kind === "spike");
  assert.equal(spikes.length, 1);
  const impaled = w.units.filter((u) => hasAura(u, MARROWGAR.spells.impaled));
  assert.equal(impaled.length, 1);
  assert.notEqual(impaled[0]!.id, tank.id);
});

test("he chases his victim to 22.25 yd and stays there", () => {
  const { w, boss, tank } = room(1);
  tank.pos = { x: -460, y: 2211.3 };
  run(w, 8000, marrowgarSystems);
  assert.ok(Math.abs(dist(boss.pos, tank.pos) - 22.25) < 0.05);
});
