// A resurrection by another player (spells/resurrect.ts; Spell::EffectResurrectNew SE l.249–277, Player::ResurectUsingRequestData
// P l.13161–13189), and the bots' use of it and of their own (bots.ts comeBack, ownRules.ts "fallen").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast, requestCast } from "../src/engine/spells/runner.ts";
import { serverCancelAura } from "../src/engine/spells/spellQueue.ts";
import { answerResurrect } from "../src/engine/spells/resurrect.ts";
import { mayComeBack } from "../src/engine/ownRules.ts";
import { aliveIntervals } from "../src/engine/review.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const REBIRTH = 48477, MOONKIN = 24858;

function fight(edit?: (book: Playbook) => void) {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  edit?.(playbook);
  const built = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "25h" });
  while (built.world.combatStart === null) run(built.world, 250, built.systems);
  run(built.world, 3000, built.systems);
  const named = (name: string) => built.world.units.find((u) => u?.name === name)!;
  return { ...built, named };
}
const without = (book: Playbook) => { book.rules = book.rules!.filter((r) => r.id !== "rebirth"); };

test("Rebirth is refused at the living and allowed at the dead in reach; the offer brings him to the druid with 6400 health and 4700 mana", () => {
  const { world, systems, named } = fight();
  const khaonan = named("Khaonan"), dead = named("Fenwyck");
  dead.pos = { x: khaonan.pos.x + 10, y: khaonan.pos.y }; dead.move = { kind: "none" };
  assert.equal(canCast(world, khaonan, { spell: REBIRTH, target: dead.id }, world.time + 5000, { ignoreOwnCast: true }), "target", "he lives");
  kill(world, dead);
  dead.ai.controlled = true; delete dead.ai.rotation; // the player's own answer
  for (let i = 0; i < 40 && !dead.resRequest; i++) run(world, 250, systems);
  assert.ok(dead.resRequest, "offered");
  const druid = world.units[dead.resRequest.by]!;
  assert.equal(dead.alive, false, "dead until he accepts");
  assert.ok(druid.sheet!.auras.includes(57857) && !druid.items![44614], "the Glyph of Unburdened Rebirth: no Flintweed Seed asked");
  assert.ok(casterState(druid)!.cooldowns[REBIRTH]! > world.time + 580_000, "10 min cooldown");
  const place = { ...dead.resRequest!.pos };
  assert.ok(answerResurrect(world, dead, true));
  assert.ok(dead.alive);
  assert.deepEqual(dead.pos, place, "at the druid's place");
  assert.equal(dead.hp, 6400);
  assert.equal(dead.power, 4700);
  run(world, 5000, systems);
});

test("a declined offer leaves him dead", () => {
  const { world, named } = fight(without);
  const dead = named("Fenwyck");
  kill(world, dead);
  dead.resRequest = { by: named("Khaonan").id, spell: REBIRTH, pos: { x: 0, y: 0 }, health: 6400, mana: 4700 };
  assert.equal(answerResurrect(world, dead, false), false);
  assert.equal(dead.alive, false);
  assert.equal(dead.resRequest, undefined);
});

test("the playbook's rule: the druids raise a tank before a damage dealer, each of the fallen once, and the Balance druid takes his form again", () => {
  const { world, systems, named } = fight();
  const druids = ["Khaonan", "Yegos", "Lunvarra"].map(named);
  const fallen = ["Fenwyck", "Orsolde", "Durgur"].map(named);
  for (const u of fallen) { u.pos = { ...druids[1]!.pos }; kill(world, u); }
  const from = world.events.length;
  run(world, 25_000, systems);
  const casts = (world.events.slice(from) as { e: string; unit?: number; spell?: number; target?: number }[]).filter((e) => e.e === "spell" && e.spell === REBIRTH);
  assert.ok(casts.length >= 2, `${casts.length} Rebirths`);
  assert.equal(new Set(casts.map((c) => c.target)).size, casts.length, "no two at one");
  assert.equal(casts[0]!.target, named("Durgur").id, "the tank first");
  for (const c of casts) assert.ok((world.events as { e: string; unit?: number }[]).some((e) => e.e === "resurrect" && e.unit === c.target), "he accepted");
  for (const d of druids.slice(1)) if (d.alive) assert.ok(d.sheet!.auras.includes(MOONKIN), `${d.name} is a moonkin again`);
});

test("a dead shaman bot uses his Reincarnation", () => {
  const { world, systems } = fight(without);
  const shaman = world.units.find((u) => u?.cls === "shaman" && u.alive)!;
  kill(world, shaman);
  assert.equal(shaman.selfRes, 21169);
  run(world, 6000, systems);
  assert.ok((world.events as { e: string; unit?: number }[]).some((e) => e.e === "resurrect" && e.unit === shaman.id));
});

test("a Balance druid who died out of his form takes it at the moment he is raised, before the raid's buffs are mapped again", () => {
  const { world, systems, named } = fight(without);
  const druid = named("Lunvarra");
  serverCancelAura(world, druid, MOONKIN, world.time);
  run(world, 50, systems);
  assert.equal(druid.sheet!.form, 0);
  kill(world, druid);
  druid.resRequest = { by: named("Khaonan").id, spell: REBIRTH, pos: { ...named("Khaonan").pos }, ...(named("Khaonan").z !== undefined ? { z: named("Khaonan").z! } : {}), health: 6400, mana: 4700 };
  assert.ok(answerResurrect(world, druid, true));
  assert.ok(!druid.sheet!.auras.includes(24907), "Moonkin Aura not mapped yet");
  const state = casterState(druid)!;
  state.gcd = {}; state.readyAt = world.time; // his last cast lies back
  requestCast(druid, { spell: MOONKIN, target: druid.id }, world.time, { first: true });
  run(world, 1000, systems);
  assert.ok(druid.sheet!.auras.includes(MOONKIN) && druid.sheet!.auras.includes(24907));
});

test("a dead player may come back while a druid of the rule has Rebirth, an offer lies there, or he has his own way; else not", () => {
  const { world, named } = fight();
  const dead = named("Fenwyck"), druids = ["Khaonan", "Yegos", "Lunvarra"].map(named);
  kill(world, dead);
  assert.ok(mayComeBack(world, dead));
  for (const d of druids) casterState(d)!.cooldowns[REBIRTH] = world.time + 600_000;
  assert.ok(!mayComeBack(world, dead), "every Rebirth used");
  dead.selfRes = 47882;
  assert.ok(mayComeBack(world, dead), "his Soulstone");
  delete dead.selfRes;
  const bare = fight(without), other = bare.named("Fenwyck");
  kill(bare.world, other);
  assert.ok(!mayComeBack(bare.world, other), "no rule raises anyone");
});

test("the review counts his time from the resurrection on", () => {
  const events = [{ t: 5000, e: "death", unit: 3 }, { t: 9000, e: "resurrect", unit: 3, spell: REBIRTH, source: 4 }, { t: 9500, e: "death", unit: 4 }, { t: 20000, e: "death", unit: 3 }] as StreamEvent[];
  assert.deepEqual(aliveIntervals(events, 3), [[-Infinity, 5000], [9000, 20000]]);
  assert.deepEqual(aliveIntervals(events, 5), [[-Infinity, Infinity]]);
});
