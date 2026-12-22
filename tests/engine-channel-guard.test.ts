// The channel guard [Fable, 7 Dec 2026, docs/GAPS.md]: a bot's plan move waits for its own channel's end or cuts it, by kind, as
// mod-playerbots does (src/engine/channelGuard.ts CHANNEL_GUARD). The channeller is the Discipline Priest's lab runner.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run } from "../src/engine/world.ts";
import { eventsOf, type StreamEvent } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { requestCast, spellRunner } from "../src/engine/spells/runner.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { angleTo, dist, offset } from "../src/engine/geometry.ts";
import { CHANNEL_GUARD, PLAN_MOVE_KINDS, channelling, planMove, waitedKites, waitedMoves, type PlanMoveKind } from "../src/engine/channelGuard.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const HYMN = 64901, PENANCE = 53007, PENANCE_HEAL_CHANNEL = 52988;

test("the table: one row per plan move kind, as mod-playerbots", () => {
  assert.deepEqual([...PLAN_MOVE_KINDS].sort(), ["avoid-aoe", "disengage", "flee", "set-behind", "walk"]);
  const expected: Record<PlanMoveKind, "waits" | "cuts"> = { walk: "waits", flee: "cuts", "avoid-aoe": "cuts", disengage: "waits", "set-behind": "waits" };
  for (const kind of PLAN_MOVE_KINDS) {
    assert.equal(CHANNEL_GUARD[kind].channel, expected[kind], kind);
    assert.match(CHANNEL_GUARD[kind].source, /\.cpp l\.\d+/, `${kind} cites its PB source`);
  }
});

/** The priest in Hymn of Hope (on herself), 1.1 s in: its channel runs (8 s, a tick every 2 s). */
function inHymn() {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: HYMN, target: l.priest.id }])));
  run(l.world, 1100, l.systems);
  assert.equal(channelling(l.priest), HYMN, "Hymn of Hope runs");
  return l;
}

for (const kind of ["walk", "disengage"] as const) {
  test(`${kind}: waits for the channel's end, one channelWait event, then goes`, () => {
    const l = inHymn();
    const from = l.world.events.length;
    const to = { x: l.priest.pos.x + 10, y: l.priest.pos.y };
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), false);
    assert.equal(l.priest.move.kind, "none");
    run(l.world, 400, l.systems);
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), false, "still waiting");
    assert.equal(channelling(l.priest), HYMN, "not cut");
    assert.ok(heldOf(l.priest, HYMN, l.priest), "the channel's aura stays");
    const waits = eventsOf(l.world.events.slice(from), "channelWait");
    assert.deepEqual(waits.map((e) => ({ unit: e.unit, move: e.move, spell: e.spell })), [{ unit: l.priest.id, move: kind, spell: HYMN }], "once per channel and kind");
    run(l.world, 7000, l.systems);
    assert.equal(channelling(l.priest), null, "the channel ran out");
    assert.equal(planMove(l.world, l.priest, kind, to, 7, 1), true);
    assert.equal(l.priest.move.kind, "point");
  });
}

for (const kind of ["avoid-aoe", "flee"] as const) test(`${kind}: moves at once and the movement cuts the channel (runner.ts, ChannelInterruptFlags 0x8)`, () => {
  const l = inHymn();
  const from = l.world.events.length;
  assert.equal(planMove(l.world, l.priest, kind, { x: l.priest.pos.x + 10, y: l.priest.pos.y }, 7, 2), true);
  run(l.world, 100, l.systems);
  assert.equal(channelling(l.priest), null, "cut");
  assert.equal(heldOf(l.priest, HYMN, l.priest), undefined, "its aura went with the cancel");
  assert.equal(eventsOf(l.world.events.slice(from), "channelWait").length, 0);
});

test("Penance (a channel on another unit, split targets): a walk waits too", () => {
  const l = priestLab(() => null, { enable: true });
  l.tank.hp = Math.trunc(l.tank.maxHp / 2);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PENANCE, target: l.tank.id }])));
  run(l.world, 600, l.systems);
  assert.equal(channelling(l.priest), PENANCE_HEAL_CHANNEL, "Penance's heal channel 52988 runs (spell_pri_penance, scripts/casts.ts)");
  assert.equal(planMove(l.world, l.priest, "walk", { x: l.priest.pos.x + 10, y: l.priest.pos.y }, 7, 1), false);
  run(l.world, 300, l.systems);
  assert.equal(channelling(l.priest), PENANCE_HEAL_CHANNEL);
});

test("no channel: every kind moves, no event", () => {
  const l = priestLab(() => null, { enable: true });
  for (const kind of PLAN_MOVE_KINDS) {
    assert.equal(planMove(l.world, l.priest, kind, { x: l.priest.pos.x + 5, y: l.priest.pos.y }, 7, 1), true, kind);
  }
  assert.equal(eventsOf(l.world.events, "channelWait").length, 0);
});

/** Hymn of Hope's periodic trigger (64901 → 64904 each tick). */
const HYMN_TICK = 64904;

test("bots.ts: Stalorent off her spot during Hymn of Hope walks back only after the channel (Marrowgar 10N, seed 2)", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8"));
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 2, start: "pull", difficulty: "10n", playbook: book });
  run(world, 30_000, systems);
  const priest = world.units.find((u) => u.name === "Stalorent")!;
  assert.ok(priest.alive && world.run!.orders[priest.id], "in the fight with an order");
  // Her own Hymn of Hope, through the runner's request path (the bots' own casts' path).
  for (let i = 0; i < 40 && channelling(priest) !== HYMN; i++) {
    if (!casterState(priest)!.casting) requestCast(priest, { spell: HYMN, target: priest.id }, world.time, { first: true });
    run(world, 100, systems);
  }
  assert.equal(channelling(priest), HYMN, "Hymn of Hope runs");
  // Put her 6 yd off her order spot, away from the boss, out of any burning ground.
  const order = world.run!.orders[priest.id]!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  priest.pos = offset(order.spot, angleTo(boss.pos, order.spot), order.leash + 6);
  const zones = bossOf(world.boss!).zones(world);
  assert.ok(zones.every((z) => dist(z.pos, priest.pos) > z.radius + 3), "precondition: no burning ground there (else pick another seed)");
  const from = world.events.length;
  run(world, 1000, systems);
  assert.equal(channelling(priest), HYMN, "the walk waited");
  assert.notEqual(priest.move.kind, "point");
  assert.ok(eventsOf(world.events.slice(from), "channelWait").some((e) => e.unit === priest.id && e.move === "walk" && e.spell === HYMN));
  const mid = world.events.length;
  run(world, 8000, systems);
  // The Hymn is over; her next channel may have begun since (a Penance 52988 at her spot: seed 2 since be31a7b, 3 s after she arrived).
  assert.notEqual(channelling(priest), HYMN);
  const after = world.events.slice(mid);
  const lastTick = Math.max(...after.filter((e) => e.e === "spell" && e.unit === priest.id && e.spell === HYMN_TICK).map((e) => e.t));
  const walk = after.find((e) => e.e === "move" && e.unit === priest.id);
  assert.ok(walk && walk.t >= lastTick, `she walks once it ends: the walk at ${walk?.t}, the last tick at ${lastTick}`);
  assert.ok(dist(priest.pos, world.run!.orders[priest.id]!.spot) <= world.run!.orders[priest.id]!.leash + 0.5 || priest.move.kind === "point", "back at her spot");
});

test("waitedKites: counts waited flees by name; a death after one reports the seconds since the last", () => {
  const events: StreamEvent[] = [
    { t: 1000, e: "channelWait", unit: 3, move: "flee", spell: 64901 },
    { t: 1200, e: "channelWait", unit: 3, move: "walk", spell: 64901 },
    { t: 5000, e: "channelWait", unit: 3, move: "flee", spell: 52988 },
    { t: 6500, e: "death", unit: 3 },
    { t: 7000, e: "death", unit: 4 },
  ];
  const names = ["", "", "", "Stalorent", "Khaonan"];
  assert.deepEqual(waitedKites(events, (u) => names[u]!), { waited: { Stalorent: 2 }, deathsAfter: [{ name: "Stalorent", after: 1.5, spell: 52988 }] });
});

test("waitedMoves: every unit's waited moves by kind [Fable, 7 Dec 2026: all units, not only healers]", () => {
  const events: StreamEvent[] = [
    { t: 1000, e: "channelWait", unit: 3, move: "flee", spell: 64901 },
    { t: 1200, e: "channelWait", unit: 3, move: "walk", spell: 64901 },
    { t: 3000, e: "channelWait", unit: 4, move: "walk", spell: 12051 },
    { t: 5000, e: "channelWait", unit: 3, move: "walk", spell: 52988 },
    { t: 6500, e: "death", unit: 3 },
  ];
  const names = ["", "", "", "Stalorent", "Almaamanar"];
  assert.deepEqual(waitedMoves(events, (u) => names[u]!), { Stalorent: { flee: 1, walk: 2 }, Almaamanar: { walk: 1 } });
});
