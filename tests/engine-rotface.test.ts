// Rotface (24 Dec 2026): his timers in both profiles (boss_rotface.cpp; Rising Gods' logs), Mutated Infection's healing cut and the ooze it
// leaves, the oozes' merging and the explosion at five stacks, and how the bots play it: the kiter (kite.ts), the bearer who leads his Little
// Ooze to the big one, Slime Spray's cone, and the missiles nobody walks through.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import type { Zone } from "../src/engine/boss.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAura, hasAura, removeAura, stacksOf } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { exit } from "../src/engine/bots.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { burningWay, kiteSpot, leadSpot, wayDistance } from "../src/engine/kite.ts";
import { apartSpot } from "../src/engine/apart.ts";
import { burning, burnsNext, ROTFACE, RISING_GODS } from "../src/engine/bosses/rotface/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/rotface.json", "utf8")) as Playbook;
const S = ROTFACE.spells;
type Mode = "10n" | "25n" | "10h" | "25h";
function started(difficulty: Mode, profile: "rising-gods" | "azerothcore" = "rising-gods", seed = 7) {
  const s = buildScenario({ profile, playbook: book, seed, start: "pull", difficulty, consumables: true });
  return { ...s, him: s.world.units.find((u) => u?.kind === "boss")! };
}
type Fight = ReturnType<typeof started>;
const seconds = (f: Fight) => (f.world.combatStart === null ? -1 : (f.world.time - f.world.combatStart) / 1000);
function fought(difficulty: Mode, until: number, profile: "rising-gods" | "azerothcore" = "rising-gods", seed = 7) {
  const f = started(difficulty, profile, seed);
  while (seconds(f) < until) run(f.world, 50, f.systems);
  return f;
}
const times = (f: Fight, spell: number, e: "spell" | "cast" = "spell") =>
  eventsOf(f.world.events, e).filter((x) => (x.unit === f.him.id || f.world.units[x.unit]!.kind === "professor") && x.spell === spell).map((x) => (x.t - f.world.combatStart!) / 1000);
const near = (got: number[], want: number[]) => { assert.equal(got.length, want.length, `${got}`); got.forEach((t, i) => assert.ok(Math.abs(t - want[i]!) <= 0.3, `${got} for ${want}`)); };
const unit = (f: Fight, name: string): Unit => inWorld(f.world).find((u) => u.name === name)!;
const players = (f: Fight) => inWorld(f.world).filter((u) => u.kind === "player" && u.alive);

const heroic = fought("25h", 116), normal = fought("10n", 80);

test("Rising Gods: infections every 14 s and with 25 players 2 s sooner after every fourth, a flood every 20 s, Vile Gas from 30 s on three players", () => {
  // What falls into a Slime Spray's cast and channel (6.5 s) waits for its end, so a gap is that much longer at most.
  const gaps = (got: number[], want: number[]) => { assert.equal(got.length, want.length, `${got}`); got.forEach((t, i) => { const gap = t - (got[i - 1] ?? 0); assert.ok(gap >= want[i]! - 0.1 && gap <= want[i]! + 6.7, `${got} for gaps ${want}`); }); };
  gaps(times(heroic, S.mutatedInfection).slice(0, 7), [14, 14, 14, 14, 12, 12, 12]);
  gaps(times(heroic, S.oozeFlood).slice(0, 5), [8, 20, 20, 20, 20]);
  const gas = times(heroic, S.vileGas);
  assert.ok(Math.abs(gas[0]! - RISING_GODS.firstVileGas / 1000) <= 0.3, `${gas}`);
  for (const t of new Set(gas)) assert.equal(gas.filter((g) => g === t).length, 3, `at ${t}`);
  gaps(times(normal, S.mutatedInfection).slice(0, 4), [14, 14, 14, 14]);
  assert.equal(times(normal, S.vileGas).length, 0, "no Vile Gas in normal mode");
});

test("Slime Spray: first cast at 15 s, then 20 to 24 s apart; AzerothCore: every 20 s from 20 s on", () => {
  const casts = times(heroic, S.slimeSpray, "cast");
  assert.ok(Math.abs(casts[0]! - 15) <= 0.3, `${casts}`);
  casts.slice(1).forEach((t, i) => assert.ok(t - casts[i]! >= 19.9 && t - casts[i]! <= 24.3, `${casts}`));
  near(times(fought("10n", 62, "azerothcore"), S.slimeSpray, "cast"), [20, 40, 60]);
});

test("Mutated Infection cuts the healing taken: −50 %, −75 % in heroic mode", () => {
  for (const [mode, part] of [["10n", 0.5], ["25h", 0.25]] as const) {
    const f = started(mode), rogue = unit(f, "Teresa"), healer = unit(f, "Stalorent");
    const heal = spellInfo(48071), before = healingTaken(healer, rogue, heal, 10000);
    addAura(f.world, rogue, S.mutatedInfection, 12000, f.him);
    rogue.auras.find((a) => a.spell === S.mutatedInfection)!.healing = mode === "10n" ? -50 : -75;
    assert.ok(Math.abs(healingTaken(healer, rogue, heal, 10000) / before - part) < 0.01, mode);
  }
});

test("however an infection ends, a Little Ooze stands there and is after its bearer", () => {
  const f = fought("10n", 13.9), infected = () => players(f).find((p) => hasAura(p, S.mutatedInfection));
  while (!infected() && seconds(f) < 20) run(f.world, 50, f.systems);
  const bearer = infected()!;
  assert.ok(bearer, "someone is infected");
  assert.equal(bearer.auras.find((a) => a.spell === S.mutatedInfection)!.healing, -50);
  removeAura(f.world, bearer, S.mutatedInfection); // a dispel
  run(f.world, 100, f.systems);
  const ooze = inWorld(f.world).find((u) => u.kind === "littleOoze")!;
  assert.ok(ooze, "the Little Ooze");
  assert.equal(ooze.target, bearer.id);
});

test("two Little Oozes become a Big Ooze, which does not swing for 2.5 s; the off tank has it", () => {
  const { world } = heroic, big = world.units.find((u) => u?.kind === "bigOoze")!;
  assert.ok(big, "a Big Ooze");
  const born = eventsOf(world.events, "spell").find((e) => e.spell === S.unstableOoze)!.t;
  const swings = eventsOf(world.events, "damage").filter((e) => e.source === big.id && (e.spell === 0 || e.spell === 6603));
  for (const swing of swings) assert.ok(swing.t - born >= RISING_GODS.bigOozeFirstSwing, `${swing.t - born}`);
  const f = fought("10n", 45), ooze = inWorld(f.world).find((u) => u.kind === "bigOoze")!;
  assert.equal(f.world.units[ooze.target!]!.name, "Durgur");
});

test("the fifth Unstable Ooze sets the explosion off: 4 s, then a missile at 5 yd/s to where each player stood", () => {
  const { world } = heroic;
  const cast = eventsOf(world.events, "cast").find((e) => e.spell === S.unstableExplosion)!;
  assert.ok(cast, "an explosion in the first 105 s");
  const ooze = world.units[cast.unit]!;
  assert.equal(stacksOf(ooze, S.unstableOoze), 5);
  const lands = eventsOf(world.events, "spell").filter((e) => e.spell === S.unstableExplosionHit).map((e) => e.t - cast.t);
  assert.ok(lands.length >= 20, `${lands.length} missiles`);
  assert.ok(Math.min(...lands) >= 4000 + ((10 / 5) * 1000), `the first after ${Math.min(...lands)} ms: nobody stood within 10 yd`);
  const hit = eventsOf(world.events, "damage").filter((e) => e.spell === S.unstableExplosionHit).length;
  assert.ok(hit <= 5, `${hit} hits by ${lands.length} missiles`);
});

test("a missile on its way: out by the nearest clear side, and not through the next one", () => {
  const blast = (id: number, x: number, y: number): Zone => ({ id, pos: { x, y }, facing: 0, radius: 6, spell: S.unstableExplosionHit, lands: true });
  const own = blast(1, 0, 0), beside = blast(2, 9, 0);
  const to = exit({ x: 1, y: 0 }, own, { x: -20, y: 0 }, [own, beside]);
  assert.ok(dist(to, own.pos) > 6.5 && dist(to, beside.pos) > 6.5, `${to.x}, ${to.y}`);
  assert.ok(dist(to, { x: 1, y: 0 }) < 9.1, "a short way: at most across his own missile's circle, towards his place");
  assert.equal(wayDistance({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 3);
  assert.equal(wayDistance({ x: -4, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5);
});

test("the kiter: ahead of the ooze at the outside, clear of the flood and of the one to come", () => {
  const f = fought("10n", 45), tank = unit(f, "Durgur"), ooze = inWorld(f.world).find((u) => u.kind === "bigOoze")!;
  const middle = { x: book.middle[0], y: book.middle[1] }, zones = burning(f.world);
  tank.pos = { x: middle.x + 31, y: middle.y }; ooze.pos = { x: middle.x + 27, y: middle.y - 6 }; ooze.target = tank.id;
  delete tank.ai.kite;
  const spot = kiteSpot(tank, ooze, middle, zones, burnsNext(f.world));
  assert.ok(dist(spot, middle) >= 30.9, "outside the raid's places");
  assert.ok(dist(spot, ooze.pos) >= 14, `${dist(spot, ooze.pos)} yd from it`);
  assert.ok(!zones.some((z) => dist(z.pos, spot) <= z.radius), "on dry ground");
  assert.deepEqual(kiteSpot(tank, ooze, middle, zones, []), spot, "he keeps to it");
});

test("the bearer: 12 yd beside the Big Ooze while he waits, through it once his Little Ooze follows him", () => {
  const f = fought("10n", 45), rogue = unit(f, "Teresa"), ooze = inWorld(f.world).find((u) => u.kind === "bigOoze")!, middle = { x: book.middle[0], y: book.middle[1] };
  for (const u of inWorld(f.world)) if (u.kind === "littleOoze") u.alive = false;
  for (const p of players(f)) removeAura(f.world, p, S.mutatedInfection);
  const spot = () => leadSpot(f.world, rogue, S.mutatedInfection, ["littleOoze"], ["bigOoze", "littleOoze"], S.unstableExplosion, middle, [], []);
  assert.equal(spot(), null, "nothing to bring");
  addAura(f.world, rogue, S.mutatedInfection, 12000, f.him);
  assert.ok(Math.abs(dist(spot()!.spot, ooze.pos) - 12) < 0.01);
  assert.equal(spot()!.at, ooze);
});

test("Slime Spray: whoever can walk is out of the cone when it hits", () => {
  const hits = eventsOf(normal.world.events, "damage").filter((e) => e.spell === S.slimeSprayHit).length, casts = times(normal, S.slimeSpray, "cast").length;
  assert.ok(casts >= 3);
  assert.ok(hits <= casts, `${hits} hits in ${casts} sprays`);
});

test("the places: sixteen, more than 8 yd apart and farther from him than Vile Gas's 14.5 yd, half of them never flooded", () => {
  const places = book.phases.find((p) => p.id === "normal")!.places;
  const spots = ["ranged", "healers", "hunters", "tank-healer"].flatMap((s) => (places[s] as { spots: [number, number][] }).spots).map(([x, y]) => ({ x, y }));
  assert.equal(spots.length, 16);
  for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) assert.ok(dist(a, b) > ROTFACE.vileGasRadius, `${dist(a, b)}`);
  for (const s of spots) assert.ok(dist(s, ROTFACE.home) > 14.5);
  const dry = spots.filter((s) => ROTFACE.puddles.flat().every((c) => dist(c, s) > ROTFACE.floodRadius));
  assert.equal(dry.length, 8);
});

test("the kiter does not cross the flood to a dry place behind it (25H seeds 56 and 58: it slowed him to a stand)", () => {
  const f = fought("10n", 45), tank = unit(f, "Durgur"), ooze = inWorld(f.world).find((u) => u.kind === "bigOoze")!;
  const middle = { x: book.middle[0], y: book.middle[1] };
  const flood = (id: number, x: number, y: number): Zone => ({ id, pos: { x: middle.x + x, y: middle.y + y }, facing: 0, radius: 12, spell: S.oozeFloodHit });
  // He runs west before the ooze behind him in the east; the ring just west of him is flooded, dry ground lies past it.
  const zones = [flood(1, 8, 33), flood(2, 0, 34)];
  tank.pos = { x: middle.x + 24, y: middle.y + 26 }; ooze.pos = { x: middle.x + 30, y: middle.y + 10 }; ooze.target = tank.id;
  delete tank.ai.kite;
  assert.ok(burningWay(tank.pos, { x: middle.x - 22, y: middle.y + 26 }, zones) >= 20);
  const spot = kiteSpot(tank, ooze, middle, zones, []);
  assert.ok(burningWay(tank.pos, spot, zones) <= 2, `${burningWay(tank.pos, spot, zones)} yd of flood on his way`);
  // A place he already has is given up once the flood lies across the way to it.
  tank.ai.kite = { x: middle.x - 25, y: middle.y + 24 };
  assert.ok(burningWay(tank.pos, kiteSpot(tank, ooze, middle, zones, []), zones) <= 2);
});

test("clear ground beside a puddle keeps the raid more than 8 yd apart, and a melee in reach of him", () => {
  const f = fought("25h", 12), run = f.world.run!, healer = unit(f, "Hesparo"), rogue = unit(f, "Teresa");
  const place = (u: Unit) => book.phases.find((p) => p.id === "normal")!.places[run.slotOf[u.id]!]!;
  const at = f.him.pos, burns = (p: { x: number; y: number }) => dist(p, at) <= 6.5;
  const spot = apartSpot(f.world, ROTFACE.vileGasRadius, f.him, rogue, place(rogue), { x: at.x, y: at.y }, burns)!;
  const each = Object.values(run.orders).filter((o) => o?.mode === "each").map((o) => o!.spot);
  assert.ok(each.length >= 14, `${each.length} own places`);
  assert.ok(!burns(spot) && each.every((q) => dist(q, spot) > ROTFACE.vileGasRadius), "clear and apart");
  assert.ok(dist(spot, at) < 14, "still at him");
  assert.equal(apartSpot(f.world, 8, f.him, healer, place(healer), healer.pos, () => true), null, "nowhere clear");
});
