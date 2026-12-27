// What the views are told of the bosses' fights (27 Dec 2026): who rides whom, and where the bursts are that a helper creature casts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { angleTo, dist } from "../src/engine/geometry.ts";
import { hasAura } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { linksOf } from "../src/engine/links.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { spellsAhead } from "../src/training/Visuals.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";
import { PUTRICIDE } from "../src/engine/bosses/putricide/script.ts";
import { SINDRAGOSA } from "../src/engine/bosses/sindragosa/script.ts";
import { LANATHEL } from "../src/engine/bosses/lanathel/script.ts";
import { shotFlight } from "../src/engine/bosses/gunship/script.ts";
import { lookOf } from "../src/training/unitObject.ts";

type Mode = "10n" | "25n" | "10h" | "25h";
function fight(boss: string, difficulty: Mode, seed = 7) {
  const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
  const s = buildScenario({ profile: "rising-gods", playbook, seed, start: "pull", difficulty, consumables: true });
  return { ...s, him: s.world.units.find((u) => u?.kind === "boss")! };
}
type Fight = ReturnType<typeof fight>;
const step = (f: Fight, ms = 50) => run(f.world, ms, f.systems);
function until(f: Fight, done: () => boolean, limit: number): void {
  while (!done()) { assert.ok(f.world.combatStart === null || f.world.time - f.world.combatStart < limit * 1000, `not within ${limit} s`); step(f); }
}
const rides = (f: Fight) => bossOf(f.world.boss!).rides?.(f.world) ?? {};
const spells = (f: Fight, spell: number) => eventsOf(f.world.events, "spell").filter((e) => e.spell === spell);

test("Marrowgar: whom a Bone Spike has impaled hangs on it until it falls", () => {
  const f = fight("marrowgar", "10n");
  until(f, () => inWorld(f.world).some((u) => u.kind === "spike" && u.alive), 60);
  const spike = inWorld(f.world).find((u) => u.kind === "spike" && u.alive)!, victim = spike.ai.impaled as number;
  assert.equal(rides(f)[victim], spike.id);
  assert.ok(hasAura(f.world.units[victim]!, MARROWGAR.spells.impaled));
  until(f, () => !spike.alive, 90);
  assert.notEqual(rides(f)[victim], spike.id);
});

test("the gunship: each cannon's gunner sits in it", () => {
  const f = fight("gunship", "10n");
  until(f, () => Object.keys(rides(f)).length > 0, 60);
  for (const [rider, on] of Object.entries(rides(f))) {
    assert.equal(f.world.units[on]!.kind, "cannon");
    assert.equal(f.world.units[Number(rider)]!.kind, "player");
  }
});

test("Putricide: the abomination's driver sits in it; a Malleable Goo bursts where it lands, met or not", () => {
  const f = fight("putricide", "10n");
  until(f, () => Object.keys(rides(f)).length > 0, 40);
  const [[driver, beast]] = Object.entries(rides(f)) as [[string, number]];
  assert.equal(f.world.units[beast]!.kind, "abomination");
  assert.deepEqual(f.world.units[Number(driver)]!.pos, f.world.units[beast]!.pos);
  until(f, () => spells(f, PUTRICIDE.spells.malleableGooHit).length > 0, 200);
  const thrown = spells(f, PUTRICIDE.spells.malleableGoo)[0]!, burst = spells(f, PUTRICIDE.spells.malleableGooHit)[0]!;
  assert.ok(burst.t > thrown.t, "it flies first");
  assert.ok(burst.at && thrown.at && dist(burst.at, thrown.at) < 0.01, "where it was thrown to");
});

test("Sindragosa: her tail strikes about the point 20 yd behind her, and a Frost Bomb bursts where it falls", () => {
  const f = fight("sindragosa", "10n");
  until(f, () => f.him.cast?.spell === SINDRAGOSA.spells.tailSmash, 60);
  const tail = f.him.cast!.at!;
  assert.ok(Math.abs(dist(tail, f.him.pos) - 20) < 0.01, `${dist(tail, f.him.pos)}`);
  assert.ok(Math.cos(angleTo(f.him.pos, tail) - f.him.facing) < -0.99, "behind her");
  until(f, () => spells(f, SINDRAGOSA.spells.frostBomb).length > 0, 150);
  const bomb = spells(f, SINDRAGOSA.spells.frostBomb)[0]!;
  assert.ok(bomb.from && !bomb.at, "the bomb casts it, not she");
  assert.ok(dist(bomb.from, f.him.pos) > 5);
});

test("Lana'thel: the Blood Mirror ties the tank to whoever shares his wounds", () => {
  const f = fight("lanathel", "10n");
  const mirror = () => linksOf(f.world).find((l) => l.spell === LANATHEL.spells.bloodMirror || l.spell === LANATHEL.spells.bloodMirrorDamage || l.spell === LANATHEL.spells.mirrorVisual);
  until(f, () => mirror() !== undefined, 30);
  const pair = f.him.ai.mirror as { tank: number; other: number }, link = mirror()!;
  assert.deepEqual([link.from, ...link.to].sort((a, b) => a - b), [pair.tank, pair.other].sort((a, b) => a - b));
});

test("the spells whose models load ahead: the boss's and each player's, in a raid with pets too", () => {
  for (const [boss, module] of Object.entries(BOSSES)) {
    if (boss === "dummy") continue;
    const f = fight(boss, "25h");
    const spells = spellsAhead(f.world, module.spells);
    assert.ok(Object.values(module.spells).every((id) => spells.includes(id)), boss);
    assert.ok(spells.includes(42833), `${boss}: the mage's Fireball`);
  }
});

test("a creature with several looks has one of them by its id, and a crowd shows them all", () => {
  const marine = bossOf("saurfang").units.marine!, all = [marine.display, ...marine.looks!];
  const seen = Array.from({ length: 60 }, (_, id) => lookOf(marine, id));
  assert.deepEqual([...new Set(seen)].sort(), [...all].sort());
  assert.equal(lookOf(marine, 7), lookOf(marine, 7));
  assert.equal(lookOf(bossOf("saurfang").units.boss!, 7), bossOf("saurfang").units.boss!.display);
});

test("a cannon's shot flies at 90 yd/s in a flat arc (SpellMissile.dbc 2675)", () => {
  assert.equal(shotFlight(0), 0);
  // sin 2a = 81 · 30 / 90² = 0.3: a = 8.73°, 81 / (90 · 0.9884) s.
  assert.equal(shotFlight(81), 911);
  assert.ok(shotFlight(240) > (240 / 90) * 1000);
});
