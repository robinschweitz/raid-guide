// The human as the Mutated Abomination (BossModule.drive, use): he clicks the potions, turns as their buff ends or he clicks it off, and has
// its three spells on his keys, refused as Spell::CheckCast refuses them.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { hasAura, removeAura } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { PUTRICIDE } from "../src/engine/bosses/putricide/script.ts";
import { putricide } from "../src/engine/bosses/putricide/index.ts";
import { applyInputs, drivenBy, movedBy, usable, type Input } from "../src/training/inputs.ts";
import { barOf, hudSpells } from "../src/training/actionBar.ts";
import { raidAuras } from "../src/training/raidFrames.ts";
import { addAura } from "../src/engine/combat.ts";

const book = JSON.parse(readFileSync("server/playbooks/putricide.json", "utf8")) as Playbook;
const S = PUTRICIDE.spells, { stand } = PUTRICIDE.potions;
const EAT = 1, SPIT = 2, SLASH = 3;

function started(slot: string, controlledClass?: string) {
  const s = buildScenario({ profile: "rising-gods", playbook: book, seed: 7, start: "pull", difficulty: "10n", consumables: true, controlled: slot, ...(controlledClass ? { controlledClass } : {}) });
  const { world, systems } = s, me = world.units.find((u) => u?.ai.controlled === true)!, him = world.units.find((u) => u?.kind === "boss")!;
  const step = (ms = 50) => run(world, ms, systems);
  const press = (...inputs: Input[]) => applyInputs(world, me, { spells: [], auras: [] }, inputs, putricide.charms);
  const key = (n: number) => press({ kind: "action", n });
  const until = (done: () => boolean, ms: number) => { const end = world.time + ms; while (!done()) { assert.ok(world.time < end, "in time"); step(); } };
  // A human main tank has to pull.
  until(() => { if (slot === "mt" && !world.run!.counting) me.pos = { x: him.pos.x, y: him.pos.y - 8 }; return world.combatStart !== null; }, 60000);
  return { world, me, him, step, press, key, until, spells: (spell: number) => eventsOf(world.events, "spell").filter((e) => e.spell === spell) };
}
type Fight = ReturnType<typeof started>;
function turned(f: Fight): Unit {
  f.me.pos = { ...stand };
  f.press({ kind: "portal" });
  f.press({ kind: "cancelAura", spell: S.drinkMe });
  f.step();
  return drivenBy(f.world, f.me)!;
}

test("a human off tank is the one the plan sends to the table, and nobody drinks in his place", () => {
  const f = started("ot");
  f.step(200);
  assert.ok(putricide.use!.wanted(f.world, f.me));
  assert.deepEqual(f.world.run!.orders[f.me.id]!.spot, stand);
  assert.notEqual(f.world.run!.mainTank, f.me.id);
  assert.ok(!usable(f.world, f.me));
  f.press({ kind: "portal" });
  assert.ok(!hasAura(f.me, S.drinkMe));
  f.step(12000);
  assert.equal(f.spells(S.drinkMe).length, 0);
});

test("he drinks at the table and turns when he clicks the buff off, or when it runs out", () => {
  const f = started("ot");
  f.me.pos = { ...stand };
  assert.ok(usable(f.world, f.me));
  f.press({ kind: "portal" });
  assert.ok(hasAura(f.me, S.drinkMe));
  assert.ok(!usable(f.world, f.me), "one potion at a time");
  const from = f.world.time;
  f.until(() => drivenBy(f.world, f.me) !== null, 6000);
  assert.ok(Math.abs(f.world.time - from - 5000) <= 100, `after ${f.world.time - from} ms`);

  const g = started("ot"), beast = turned(g);
  assert.equal(beast.kind, "abomination");
  assert.ok(hasAura(g.me, S.transformation));
  assert.equal(beast.power, 0);
});

test("another player may drink before the off tank does; a bot off tank then stays a tank", () => {
  const f = started("ranged"), beast = turned(f);
  assert.equal(beast.summoner, f.me.id);
  f.step(10000);
  assert.equal(f.spells(S.drinkMe).length, 1);
});

test("a human main tank keeps the boss: the bot off tank drinks", () => {
  const f = started("mt");
  f.until(() => f.spells(S.drinkMe).length > 0, 9000);
  assert.notEqual(f.spells(S.drinkMe)[0]!.unit, f.me.id);
  assert.equal(f.world.run!.mainTank, f.me.id);
});

test("it goes where he goes, and its eating needs a puddle's pulse on it", () => {
  const f = started("ot"), beast = turned(f);
  f.me.pos = { x: 4350, y: 3220 };
  f.step();
  assert.deepEqual(beast.pos, f.me.pos);
  assert.deepEqual(f.key(EAT), ["SPELL_FAILED_CASTER_AURASTATE"]);
  const puddles = (f.him.ai as unknown as { puddles: { x: number; y: number; from: number; stacks: number }[] });
  f.until(() => puddles.puddles.some((p) => f.world.time >= p.from), 30000);
  const puddle = puddles.puddles.find((p) => f.world.time >= p.from)!;
  f.me.pos = { x: puddle.x, y: puddle.y };
  f.step(1100);
  const stacks = puddle.stacks, there = puddles.puddles.length;
  assert.deepEqual(f.key(EAT), []);
  assert.equal(beast.power, PUTRICIDE.eat.energy);
  assert.ok(puddle.stacks === stacks - PUTRICIDE.eat.stacks || puddles.puddles.length === there - 1);
  assert.deepEqual(f.key(EAT), ["SPELL_FAILED_NOT_READY"]);
  f.me.pos = { x: puddle.x + 40, y: puddle.y };
  f.step(2100);
  assert.deepEqual(f.key(EAT), ["SPELL_FAILED_CASTER_AURASTATE"]);
});

test("Regurgitated Ooze costs 45 energy, slows an ooze and burns it", () => {
  const f = started("ot"), beast = turned(f);
  // Whole again each step: at 80 % he would change before his first experiment.
  f.until(() => { f.him.hp = f.him.maxHp; return inWorld(f.world).some((u) => u.kind === "volatileOoze" || u.kind === "gasCloud"); }, 60000);
  const ooze = inWorld(f.world).find((u) => u.kind === "volatileOoze" || u.kind === "gasCloud")!;
  assert.deepEqual((f.me.target = null, f.key(SPIT)), ["SPELL_FAILED_BAD_TARGETS"]);
  f.me.target = ooze.id;
  f.me.pos = { x: ooze.pos.x, y: ooze.pos.y + 20 };
  f.step();
  assert.deepEqual(f.key(SPIT), ["ERR_OUT_OF_ENERGY"]);
  beast.power = 60;
  assert.deepEqual(f.key(SPIT), []);
  assert.equal(beast.power, 15);
  assert.equal(ooze.auras.find((a) => a.spell === S.regurgitatedOoze)?.speed, -50);
  f.step(2200);
  assert.ok(eventsOf(f.world.events, "damage").some((e) => e.spell === S.regurgitatedOoze && e.unit === ooze.id));
});

test("Mutated Slash starts its attack; it swings only at whom it looks at", () => {
  const f = started("ot"), beast = turned(f);
  const swings = () => eventsOf(f.world.events, "damage").filter((e) => e.source === beast.id && e.spell === 0).length;
  const beside = (facing: number) => { f.me.pos = { x: f.him.pos.x + 5, y: f.him.pos.y }; f.me.facing = facing; f.step(); };
  f.me.target = f.him.id;
  f.me.pos = { x: f.him.pos.x, y: f.him.pos.y - 40 };
  f.step();
  assert.deepEqual(f.key(SLASH), ["SPELL_FAILED_OUT_OF_RANGE"]);
  for (let i = 0; i < 60; i++) beside(Math.PI);
  assert.equal(swings(), 0, "no swing before an attack");
  assert.deepEqual(f.key(SLASH), []);
  assert.ok(f.spells(S.mutatedSlash).length === 1);
  for (let i = 0; i < 80; i++) beside(Math.PI);
  assert.ok(swings() >= 2, `${swings()} swings in 4 s`);
  const before = swings();
  // 9 yd from him, looking away.
  for (let i = 0; i < 80; i++) { f.me.pos = { x: f.him.pos.x + 9, y: f.him.pos.y }; f.me.facing = 0; f.step(); }
  assert.equal(swings(), before);
});

test("it is over as phase 3 begins: he stands where it stood, and the table gives nothing more", () => {
  const f = started("ot"), beast = turned(f);
  f.me.pos = { x: 4350, y: 3215 };
  f.step();
  f.him.hp = f.him.maxHp * 0.79;
  const phase = () => putricide.counters!.phase!(f.world, f.him);
  f.until(() => phase() === 2, 90000);
  f.until(() => putricide.counters!.changing!(f.world, f.him) === 0, 60000);
  f.him.hp = f.him.maxHp * 0.34;
  f.until(() => drivenBy(f.world, f.me) === null, 90000);
  if (!f.me.alive) return;
  assert.ok(!hasAura(f.me, S.transformation));
  assert.ok(dist(f.me.pos, beast.pos) < 1);
  f.me.pos = { ...stand };
  f.until(() => phase() === 3 && putricide.counters!.changing!(f.world, f.him) === 0, 60000);
  if (hasAura(f.me, S.tearGasAura)) removeAura(f.world, f.me, S.tearGasAura);
  assert.ok(!usable(f.world, f.me));
});

test("the page loads the names of what he can press and click off, and the hint names one of its spells", () => {
  for (const spell of [S.eatOoze, S.regurgitatedOoze, S.mutatedSlash, S.drinkMe]) assert.ok(hudSpells(putricide, "warrior:tank").includes(spell), String(spell));
  const f = started("ot"), beast = turned(f);
  f.step();
  assert.ok(putricide.drive!.spells.includes(putricide.drive!.advice(f.world, beast)!.spell));
});

test("the raid frames read a potion he drank as no HoT of his", () => {
  const f = started("ot");
  f.me.pos = { ...stand };
  f.press({ kind: "portal" });
  assert.deepEqual(raidAuras(f.me, f.me.id, f.world.time, barOf("druid:healer"), new Set(Object.values(putricide.spells))), []);
});

test("under Tear Gas a human neither moves nor casts, but a spell a stun allows goes out; as the abomination he moves until it holds it too", () => {
  const f = started("mt"), bar = barOf("paladin:tank");
  const refused = (spell: number) => applyInputs(f.world, f.me, bar, [{ kind: "action", n: bar.spells.indexOf(spell) + 1 }], []);
  const CONSECRATION = 48819, HAND_OF_FREEDOM = 1044, DIVINE_SHIELD = 642;
  assert.ok([CONSECRATION, HAND_OF_FREEDOM, DIVINE_SHIELD].every((s) => bar.spells.includes(s)));
  f.me.target = f.him.id;
  assert.equal(movedBy(f.me, [], putricide.incapacitating), null);
  addAura(f.world, f.me, S.tearGasAura, 20000, f.him);
  assert.equal(movedBy(f.me, [], putricide.incapacitating), "held");
  assert.deepEqual(refused(CONSECRATION), ["SPELL_FAILED_STUNNED"]);
  assert.deepEqual(refused(DIVINE_SHIELD), ["SPELL_FAILED_STUNNED"]);
  assert.ok(!refused(HAND_OF_FREEDOM).includes("SPELL_FAILED_STUNNED"));

  const g = started("ot"), beast = turned(g);
  assert.ok(!putricide.drive!.held(g.world, beast));
  addAura(g.world, g.me, S.tearGasAura, 20000, g.him);
  assert.ok(putricide.drive!.held(g.world, beast));
  assert.deepEqual(g.key(EAT), ["SPELL_FAILED_STUNNED"]);
  const at = { ...beast.pos };
  g.me.pos = { x: 4340, y: 3200 };
  g.step();
  assert.deepEqual([beast.pos, g.me.pos], [at, at]);
});
