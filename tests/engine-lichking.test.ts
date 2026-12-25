// The Lich King (25 Dec 2026): the ways the bots take round his Defiles and his winter (bosses/lichking/defile.ts), the healers who follow whom
// Infest eats out of their range, what counts as an enemy near in height, and the talents' auras a heal leaves on Terenas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { bossUnit, inWorld, run } from "../src/engine/world.ts";
import { takenModifier } from "../src/engine/combat.ts";
import { angleTo, dist, offset } from "../src/engine/geometry.ts";
import { attackersWithin } from "../src/engine/spells/view.ts";
import { elsewhere, LICH_KING } from "../src/engine/bosses/lichking/script.ts";
import { stepAside, straightOut, wayOut, winterFormation } from "../src/engine/bosses/lichking/defile.ts";

const book = JSON.parse(readFileSync("server/playbooks/lichking.json", "utf8")) as Playbook;
const S = LICH_KING.spells, centre = LICH_KING.centre;
type Mode = "10n" | "25n" | "10h" | "25h";
function started(difficulty: Mode, seconds: number, seed = 1) {
  const f = buildScenario({ profile: "rising-gods", playbook: book, seed, start: "pull", difficulty, consumables: true });
  while (f.world.combatStart === null || f.world.time - f.world.combatStart < seconds * 1000) run(f.world, 100, f.systems);
  return f;
}
type Fight = ReturnType<typeof started>;
const unit = (f: Fight, name: string): Unit => inWorld(f.world).find((u) => u.name === name)!;
const walker = (x: number, y: number) => ({ pos: { x: centre.x + x, y: centre.y + y }, runSpeed: 7 }) as Unit;

test("the way out of his winter: from the middle to the raid's side, though every way out is longer than the time left", () => {
  const rim = LICH_KING.winterRadius + 2;
  // 5 yd west of the middle, his place in the east, 5 s left (35 yd): the way over the middle is 52 yd, the shortest 42.
  const east = wayOut(walker(-5, 0), centre, 0, rim, 5000, []);
  assert.ok(angleTo(centre, east) < Math.PI / 2 && angleTo(centre, east) > -Math.PI / 2, "out in the eastern half");
  // From far out in the west he does not cross it all.
  const west = wayOut(walker(-35, 0), centre, 0, rim, 2000, []);
  assert.ok(dist(west, walker(-35, 0).pos) < 25);
  assert.ok(Math.abs(dist(west, centre) - rim) < 0.01);
});

test("the way out of his winter between two Defiles: the shortest free one, not back over the middle", () => {
  const rim = LICH_KING.winterRadius + 2, deg = Math.PI / 180, from = walker(-2, -16);
  const burns = [{ pos: offset(centre, -42 * deg, 20), radius: 13.5 }, { pos: offset(centre, -98 * deg, 31), radius: 12.5 }];
  const out = wayOut(from, centre, -60 * deg, rim, 4000, burns);
  assert.ok(dist(out, from.pos) < 45, `${dist(out, from.pos)} yd`);
  for (let i = 1; i <= 20; i++) { const q = { x: from.pos.x + (out.x - from.pos.x) * i / 20, y: from.pos.y + (out.y - from.pos.y) * i / 20 }; for (const c of burns) assert.ok(dist(q, c.pos) > c.radius); }
});

test("the winter's formation turns to where the raid stands, off a Defile, and then stays", () => {
  const defile = { pos: offset(centre, Math.PI / 2, 53), radius: 14 }, goers = [{ pos: offset(centre, 0, 20), side: 0, weight: 1 }];
  const f = winterFormation(null, centre, [defile], goers)!;
  assert.ok(dist(offset(centre, Math.PI / 2 + f.turn, 53), defile.pos) > defile.radius, "clear of it");
  assert.equal(winterFormation(f, centre, [defile], [{ pos: offset(centre, Math.PI, 20), side: 0, weight: 1 }]), f);
});

test("a Defile: who stands where it lands steps aside, who stands in it goes straight out, who is clear stays", () => {
  const open = () => true, marked = walker(0, 0);
  const aside = stepAside(walker(3, 0), marked, marked.pos, 1000, open)!;
  assert.ok(aside && dist(aside, marked.pos) >= 14);
  assert.equal(stepAside(walker(25, 0), marked, marked.pos, 1000, open), null);
  // Not into the last one, which nobody walks into: he goes the other way round.
  const old = { pos: { x: centre.x + 16, y: centre.y }, radius: 11 }, round = stepAside(walker(3, 0), marked, marked.pos, 1000, open, [old])!;
  assert.ok(round && dist(round, old.pos) > old.radius && dist(round, marked.pos) >= 14);
  const circle = { pos: centre, radius: 10 }, out = straightOut(walker(6, 0).pos, [circle], open)!;
  assert.ok(dist(out, centre) > 10 && Math.abs(angleTo(centre, out)) < 0.5, "by the nearer edge");
  assert.equal(straightOut(walker(20, 0).pos, [circle], open), null);
});

test("an enemy 13 yd up is not within 10 yd (AzerothCore's distance is in three dimensions)", () => {
  const f = started("10n", 3), him = bossUnit(f.world)!, mage = unit(f, "Almaamanar"), z = 840;
  him.z = z;
  assert.ok(attackersWithin(f.world, him.pos, 10, mage, z) >= 1);
  assert.equal(attackersWithin(f.world, him.pos, 10, mage, z + 40), 0);
});

test("Ancestral Fortitude and Inspiration on a creature: a tenth less physical damage, and no error", () => {
  const f = started("10n", 3), him = bossUnit(f.world)!, rogue = unit(f, "Teresa"), t = f.world.time;
  him.auras = [];
  const before = takenModifier(him, 1);
  for (const id of [16237, 15359]) {
    him.auras = [{ spell: id, source: rogue.id, stacks: 1, until: t + 15000, since: t, amounts: { 0: -10 } }];
    assert.ok(Math.abs(takenModifier(him, 1) / before - 0.9) < 0.001, `${id}: ${takenModifier(him, 1)}`);
    assert.equal(takenModifier(him, 32), before, "physical alone");
  }
});

test("whom Defile is cast at does nothing else, though a Val'kyr he could shoot at is near", () => {
  const f = started("25n", 12), marked = unit(f, "Yegos"), boss = bossUnit(f.world)!;
  boss.ai.phase = 2; boss.ai.defileTarget = marked.id;
  boss.cast = { spell: S.defile, start: f.world.time, until: f.world.time + 2000, target: marked.id } as Unit["cast"];
  assert.equal(elsewhere(f.world, marked), null);
});
