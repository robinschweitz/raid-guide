// Professor Putricide (24 Dec 2026): his timers and changes of phase (boss_professor_putricide.cpp; Rising Gods' logs), the two oozes, the
// plagues and the abomination, and how the bots play it: sharing the eruption, running from the cloud, handing the plague on in time
// (oozes.ts), and places in range between growing puddles (withinRange.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Order, Unit } from "../src/engine/types.ts";
import type { Zone } from "../src/engine/boss.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAura, addStack, addThreat, dealDamage, hasAura, removeAura } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { clearRound, wayRound, withinRange } from "../src/engine/withinRange.ts";
import { passSpot, shareSpot } from "../src/engine/oozes.ts";
import { bossOf, incapacitated } from "../src/engine/bosses/index.ts";
import { restsByRules } from "../src/engine/ownRules.ts";
import { overThreat } from "../src/engine/threatHold.ts";
import { atPotions, changingFor, harmless, phaseOf, PUTRICIDE, RISING_GODS } from "../src/engine/bosses/putricide/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/putricide.json", "utf8")) as Playbook;
const S = PUTRICIDE.spells;
type Mode = "10n" | "25n" | "10h" | "25h";
function started(difficulty: Mode, profile: "rising-gods" | "azerothcore" = "rising-gods", seed = 7) {
  const s = buildScenario({ profile, playbook: book, seed, start: "pull", difficulty, consumables: true });
  return { ...s, him: s.world.units.find((u) => u?.kind === "boss")! };
}
type Fight = ReturnType<typeof started>;
const seconds = (f: Fight) => (f.world.combatStart === null ? -1 : (f.world.time - f.world.combatStart) / 1000);
const step = (f: Fight, ms = 50) => run(f.world, ms, f.systems);
function until(f: Fight, done: () => boolean, limit: number): void { while (!done()) { assert.ok(seconds(f) < limit, `not within ${limit} s`); step(f); } }
function fought(difficulty: Mode, to: number, profile: "rising-gods" | "azerothcore" = "rising-gods", seed = 7) { const f = started(difficulty, profile, seed); until(f, () => seconds(f) >= to, to + 1); return f; }
const casts = (f: Fight, spell: number) => eventsOf(f.world.events, "cast").filter((e) => e.unit === f.him.id && e.spell === spell).map((e) => (e.t - f.world.combatStart!) / 1000);
const spells = (f: Fight, spell: number) => eventsOf(f.world.events, "spell").filter((e) => e.spell === spell).map((e) => (e.t - f.world.combatStart!) / 1000);
const players = (f: Fight) => inWorld(f.world).filter((u) => u.kind === "player" && u.alive);
const unit = (f: Fight, name: string): Unit => inWorld(f.world).find((u) => u.name === name)!;
const zone = (x: number, y: number, radius: number, id = 1): Zone => ({ id, pos: { x, y }, facing: 0, radius, spell: S.slimePuddleHit });

const heroic = started("10h");
until(heroic, () => phaseOf(heroic.him) === 2, 90);
const changedAt = seconds(heroic);
until(heroic, () => changingFor(heroic.world, heroic.him) === 0, changedAt + 60);
const foughtAgain = seconds(heroic);

test("phase 1: two puddles at 10 s, the experiment between 30 and 35 s, in heroic mode the Unbound Plague at 20 s", () => {
  const f = fought("25h", 24);
  const puddles = spells(f, S.slimePuddle).slice(0, 2);
  assert.equal(puddles.length, 2);
  for (const t of puddles) assert.ok(Math.abs(t - 10) <= 0.3, `${puddles}`);
  assert.ok(Math.abs(spells(f, S.unboundPlague)[0]! - 20) <= 0.3);
  const normal = started("10n");
  until(normal, () => { normal.him.hp = normal.him.maxHp; return seconds(normal) >= 36.5; }, 38); // else phase 1 is over before
  const first = casts(normal, S.unstableExperiment)[0]!;
  assert.ok(first >= 30 && first <= 35.3, `${first}`);
  assert.equal(spells(normal, S.unboundPlague).length, 0);
});

test("heroic mode: at 80 % both oozes come at once, 5 s later, and he waits 25 s at his table", () => {
  const spawned = heroic.world.units.filter((u) => u && (u.kind === "volatileOoze" || u.kind === "gasCloud"));
  assert.ok(spawned.some((u) => u!.kind === "volatileOoze") && spawned.some((u) => u!.kind === "gasCloud"));
  const drink = casts(heroic, S.createConcoction)[0]!;
  assert.ok(drink - changedAt >= 25 && drink - changedAt <= 30, `drinks ${drink - changedAt} s after the change`);
  assert.ok(Math.abs(foughtAgain - drink - 11.75) <= 0.4, `fights again after ${foughtAgain - drink} s`);
  assert.equal(casts(heroic, S.tearGas).length, 0);
});

test("a phase that ends while the green ooze brews: on Rising Gods one green ooze comes, in AzerothCore two, the first at once", () => {
  for (const [profile, greens] of [["rising-gods", 1], ["azerothcore", 2]] as const) {
    const f = started("10h", profile);
    until(f, () => { f.him.hp = f.him.maxHp; return ((f.him.ai as { brewing: unknown[] }).brewing).length > 0; }, 40);
    step(f, 1000);
    const from = f.world.units.length, at = seconds(f);
    f.him.hp = f.him.maxHp * 0.79;
    until(f, () => seconds(f) >= at + 7, at + 8);
    const came = f.world.units.slice(from).map((u) => u!.kind);
    assert.equal(came.filter((k) => k === "volatileOoze").length, greens, profile);
    assert.equal(came.filter((k) => k === "gasCloud").length, 1, profile);
  }
});

test("normal mode: Tear Gas for everyone as phase 1 ends, taken back as he fights again", () => {
  const f = started("10n");
  until(f, () => phaseOf(f.him) === 2, 120);
  until(f, () => players(f).some((p) => hasAura(p, S.tearGasAura)), seconds(f) + 4);
  until(f, () => changingFor(f.world, f.him) === 0, seconds(f) + 30);
  assert.ok(players(f).every((p) => !hasAura(p, S.tearGasAura)));
});

test("25 heroic: each half of the raid can hurt only one of the two oozes", () => {
  const f = started("25h"), [a, b] = players(f);
  addAura(f.world, a!, S.oozeVariable, 9999, a!); addAura(f.world, b!, S.gasVariable, 9999, b!);
  const green = { kind: "volatileOoze" } as Unit, cloud = { kind: "gasCloud" } as Unit;
  assert.deepEqual([harmless(a!, green), harmless(a!, cloud), harmless(b!, green), harmless(b!, cloud)], [false, true, true, false]);
});

test("the off tank runs to the table at the pull and drinks there; as the potion's buff goes he is the abomination, and eats puddles", () => {
  const { world } = heroic, driver = unit(heroic, "Valdris");
  const drunk = spells(heroic, S.drinkMe)[0]!, turned = spells(heroic, S.transformation)[0]!;
  // Rising Gods' logs: drunk 2.5 to 9 s after the pull.
  assert.ok(drunk >= 2.5 && drunk <= 9, `drinks at ${drunk} s`);
  assert.ok(turned - drunk >= 1 && turned - drunk <= 1.3, `turns ${turned - drunk} s later`);
  assert.ok(spells(heroic, S.eatOoze).length >= 5);
  assert.ok(hasAura(driver, S.transformation));
  assert.notEqual(world.run!.mainTank, driver.id);
});

test("he drinks only at the table, and the end of the buff turns him there, whoever takes it off", () => {
  const f = started("10n"), driver = unit(f, "Valdris"), his = f.him.ai as unknown as { drankAt: number | null };
  until(f, () => seconds(f) >= 1, 2);
  assert.equal(his.drankAt, null);
  assert.ok(!atPotions(driver));
  until(f, () => hasAura(driver, S.drinkMe), 9);
  assert.ok(atPotions(driver) && driver.move.kind === "none");
  assert.ok(!hasAura(driver, S.transformation));
  removeAura(f.world, driver, S.drinkMe);
  step(f);
  assert.ok(hasAura(driver, S.transformation));
  assert.ok(inWorld(f.world).some((u) => u.kind === "abomination" && dist(u.pos, driver.pos) < 1));
});

test("the eruption is shared: more than half of the raid stands in every one before phase 2", () => {
  const f = heroic, erupted = eventsOf(f.world.events, "spell").filter((e) => e.spell === S.eruption);
  for (const e of erupted) {
    const hit = eventsOf(f.world.events, "damage").filter((d) => d.spell === S.eruption && d.t === e.t).length;
    assert.ok(hit >= 4, `${hit} shared the eruption at ${(e.t - f.world.combatStart!) / 1000} s`);
  }
});

test("sharers stand well clear of a puddle that grows beside the held player, and within the eruption's reach", () => {
  const f = fought("10h", 12), holder = unit(f, "Almaamanar"), sharer = unit(f, "Khaonan");
  const x = book.middle[0], y = book.middle[1];
  holder.pos = { x, y }; sharer.pos = { x: x + 12, y };
  addAura(f.world, holder, S.adhesive, Infinity, f.him);
  const puddle = zone(x + 6, y, 4), to = shareSpot(f.world, sharer, S.adhesive, ["volatileOoze"], [puddle], undefined, 0)!.spot;
  assert.ok(dist(to, puddle.pos) > 6, `${dist(to, puddle.pos)} yd from the puddle's middle`);
  assert.ok(dist(to, holder.pos) <= 9.5);
});

test("the plague's bearer keeps near who can take it, and both start early enough for the way between them", () => {
  const f = fought("10h", 12), bearer = unit(f, "Yegos"), all = players(f), x = book.middle[0], y = book.middle[1];
  for (const u of all) u.pos = { x, y: y - 20 };
  bearer.pos = { x, y: y + 14 };
  addAura(f.world, bearer, S.unboundPlague, 60000, f.him);
  const may = () => true;
  const waits = passSpot(f.world, bearer, { x, y: y + 30 }, S.unboundPlague, 8, may, [])!;
  assert.equal(waits.to, bearer);
  assert.ok(dist(waits.spot, { x, y: y - 20 }) <= 13, "not 50 yd away behind the boss");
  // 34 yd between them at 14 yd/s together: at two seconds left they are already on their way.
  const goes = passSpot(f.world, bearer, { x, y }, S.unboundPlague, 2, may, [])!;
  assert.notEqual(goes.to, bearer);
  assert.equal(passSpot(f.world, goes.to, { x, y }, S.unboundPlague, 2, may, [])!.to, bearer);
  // Who had it before, or is low already, does not wait with it (25 Dec 2026).
  assert.equal(passSpot(f.world, bearer, { x, y }, S.unboundPlague, 8, (u) => u !== bearer, [])!.to, goes.to);
  bearer.hp = 0.4 * bearer.maxHp;
  assert.equal(passSpot(f.world, bearer, { x, y }, S.unboundPlague, 8, may, [])!.to, goes.to);
});

test("a healer whose place burns or lies out of range takes a clear one from which he reaches the tank", () => {
  const f = fought("10h", 12), healer = unit(f, "Stalorent"), tank = unit(f, "Durgur"), at = f.him.pos;
  f.him.target = tank.id; tank.pos = { ...at };
  const order = (x: number, y: number): Order => ({ mode: "each", spot: { x, y }, leash: 1.5 }) as Order;
  healer.pos = { x: at.x, y: at.y - 45 };
  delete f.world.run!.orders[healer.id];
  const far = withinRange(f.world, f.him, healer, order(at.x, at.y - 50), [], undefined, 0);
  assert.ok(dist(far.spot, tank.pos) <= 33, `${dist(far.spot, tank.pos)}`);
  const burning = [zone(at.x, at.y - 20, 6)], moved = withinRange(f.world, f.him, healer, order(at.x, at.y - 20), burning, undefined, 0);
  assert.ok(dist(moved.spot, burning[0]!.pos) >= 8.4 && dist(moved.spot, tank.pos) <= 33);
  const fine = order(at.x + 10, at.y);
  assert.equal(withinRange(f.world, f.him, healer, fine, burning, undefined, 0), fine, "a good place stays");
});

test("walks go round the puddles, not through them, also between two that touch", () => {
  const from = { x: 0, y: 0 }, to = { x: 30, y: 0 }, zones = [zone(15, 0, 6), zone(15, 10, 6, 2)], open = () => true;
  assert.equal(wayRound(from, to, [], open), to);
  let at = from, turns = 0;
  while (dist(at, to) > 0.01) {
    const next = wayRound(at, to, zones, open);
    for (let i = 0; i <= 20; i++) { const p = { x: at.x + ((next.x - at.x) * i) / 20, y: at.y + ((next.y - at.y) * i) / 20 }; assert.ok(zones.every((z) => dist(z.pos, p) > z.radius), `${p.x}, ${p.y} burns`); }
    at = next;
    assert.ok(++turns < 8);
  }
  const beside = clearRound({ x: 0, y: 0 }, { x: 3, y: 0 }, [zone(4, 0, 2)]);
  assert.ok(Math.abs(dist(beside, { x: 0, y: 0 }) - 3) < 0.01 && dist(beside, { x: 4, y: 0 }) > 2.5);
});

test("whoever the cloud runs down leaves his channel for it: that order is urgent", () => {
  const f = fought("10h", 12), priest = unit(f, "Teresa");
  const cloud = addUnit(f.world, {
    kind: "gasCloud", name: "Gas Cloud", level: 82, pos: { x: priest.pos.x + 12, y: priest.pos.y }, z: PUTRICIDE.z, facing: 0, combatReach: PUTRICIDE.cloud.combatReach,
    runSpeed: PUTRICIDE.cloud.runSpeed, maxHp: 1e9, summoner: f.him.id, tauntImmune: true,
    ai: { script: "gasCloud", timers: [], pickAt: null, prey: priest.id, next: Infinity, search: Infinity, spat: 0 },
  });
  cloud.target = priest.id;
  addThreat(cloud, priest, 500000000);
  addAura(f.world, priest, S.bloat, Infinity, cloud);
  priest.auras.find((a) => a.spell === S.bloat)!.stacks = 10;
  step(f, 400);
  const order = f.world.run!.orders[priest.id]!;
  assert.equal(order.rule, "cloud");
  assert.equal(order.urgent, true);
});

test("Mutated Plague: the first after 23.5 s, in heroic mode 36.5 s; a tank who dies with it heals him", () => {
  assert.deepEqual(RISING_GODS.mutatedPlagueAfter, { heroic: 36500, normal: 23500 });
  const f = fought("10n", 5), tank = unit(f, "Valdris"); // (the paladin would survive the blow: Ardent Defender)
  for (let i = 0; i < 2; i++) addStack(f.world, tank, S.mutatedPlague, 180000, f.him, 50);
  f.him.hp = f.him.maxHp / 2;
  const before = f.him.hp;
  dealDamage(f.world, f.him, tank, S.gasBombBlast, 10 * tank.maxHp);
  assert.ok(!tank.alive);
  const heal = eventsOf(f.world.events, "heal").find((e) => e.unit === f.him.id && e.spell === S.mutatedPlague);
  assert.equal(heal?.amount, 600000, `${before}`);
});

test("nobody holds back at an ooze for want of a tank's threat: it follows the one its spell chose", () => {
  const f = fought("10h", 12), mage = unit(f, "Almaamanar"), prey = unit(f, "Khaonan");
  const ooze = addUnit(f.world, { kind: "volatileOoze", name: "Volatile Ooze", level: 82, pos: { ...PUTRICIDE.ooze.at }, z: PUTRICIDE.z, facing: 0, combatReach: 2, maxHp: 1e9, summoner: f.him.id, tauntImmune: true, ai: { script: "test" } });
  ooze.target = prey.id;
  addThreat(ooze, mage, 1e6);
  assert.equal(overThreat(f.world, mage, ooze, false), false);
  f.him.target = unit(f, "Durgur").id;
  f.him.threat[mage.id] = 1e12;
  assert.equal(overThreat(f.world, mage, f.him, false), true, "at him the hold stays");
});

test("rest rules: with an ooze about the damage dealers stop at him below 84 %, and go on above it", () => {
  const f = fought("10h", 12), mage = unit(f, "Almaamanar");
  addUnit(f.world, { kind: "gasCloud", name: "Gas Cloud", level: 82, pos: { ...PUTRICIDE.cloud.at }, z: PUTRICIDE.z, facing: 0, combatReach: 2, maxHp: 1e9, summoner: f.him.id, tauntImmune: true, ai: { script: "test" } });
  f.him.hp = f.him.maxHp * 0.86;
  assert.equal(restsByRules(f.world, mage, f.him), false);
  f.him.hp = f.him.maxHp * 0.83;
  assert.equal(restsByRules(f.world, mage, f.him), true);
  assert.equal(restsByRules(f.world, unit(f, "Khaonan"), f.him), false, "the healers' slot is not in the rule");
});

test("the driver of the abomination casts no spells of his own, and whom the cloud follows is healed first", () => {
  const f = heroic, driver = unit(f, "Valdris"), mage = unit(f, "Almaamanar"), module = bossOf(f.world.boss!);
  assert.equal(incapacitated(f.world, driver), true);
  assert.equal(incapacitated(f.world, mage), false);
  const g = fought("10h", 12), prey = unit(g, "Almaamanar");
  assert.equal(module.healFirst!(g.world, prey), 0);
  addAura(g.world, prey, S.adhesive, 9999, g.him);
  assert.equal(module.healFirst!(g.world, prey), 40);
  addAura(g.world, prey, S.bloat, 9999, g.him);
  assert.equal(module.healFirst!(g.world, prey), 60);
});

test("a green ooze that has not chosen yet and no cloud about: the raid stands 20 to 25 yd off it, and the tanks stay", () => {
  const f = fought("25h", 12), mid = { x: book.middle[0], y: book.middle[1] };
  const ooze = addUnit(f.world, { kind: "volatileOoze", name: "Volatile Ooze", level: 83, pos: { x: mid.x + 8, y: mid.y }, facing: 0, combatReach: 2, runSpeed: 5, maxHp: 1e6, ai: { script: "putricide" } as never });
  for (const p of players(f)) p.pos = { ...mid };
  const to = (name: string) => shareSpot(f.world, unit(f, name), S.adhesive, ["volatileOoze"], [], undefined, 0)!;
  for (const name of ["Almaamanar", "Khaonan", "Teresa"]) {
    const d = dist(to(name).spot, ooze.pos);
    assert.ok(d >= 19.9 && d <= 25.1, `${name} ${d}`);
  }
  assert.ok(!to("Valdris") || dist(to("Valdris").spot, ooze.pos) < 20);
});
