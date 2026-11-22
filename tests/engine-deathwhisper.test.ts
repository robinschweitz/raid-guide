import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { simulate } from "../src/engine/recording.ts";
import { step, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dealDamage, hasAura } from "../src/engine/combat.ts";
import { DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
const S = DEATHWHISPER.spells;

function pulled(seed = 1) {
  const s = buildScenario({ playbook: book, seed, start: "pull", difficulty: "10n" });
  const her = s.world.units.find((u) => u.kind === "boss")!;
  for (let i = 0; i < 400 && !her.ai.engaged; i++) step(s.world, s.systems);
  assert.ok(her.ai.engaged, "she is pulled");
  return { ...s, her };
}

test("her figures: AzerothCore's health and mana (creature guid 201129), on her dais", () => {
  const { world } = buildScenario({ playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  assert.deepEqual([her.maxHp, her.power, her.maxPower, her.combatReach], [3346800, 3264800, 3264800, 6]);
});

// The wave is due at 5 s, but she casts Shadow Bolt then (2 s casts every 2.1 s), and no event of hers
// runs while she casts (UpdateAI l.341–342): it comes as the bolt ends, at about 6.1 s.
test("the pull: her barrier, her yell, a Shadow Bolt within 2 s and the first wave after 5 s at the left doors", () => {
  const { world, systems, her } = pulled();
  const t0 = world.time;
  assert.ok(hasAura(her, S.manaBarrier));
  assert.ok(eventsOf(world.events, "say").some((e) => e.unit === her.id && e.text === DEATHWHISPER.texts.aggro));
  run(world, 7000, systems);
  const bolt = eventsOf(world.events, "cast").find((e) => e.spell === S.shadowBolt);
  assert.ok(bolt && bolt.t - t0 <= 2050, "a Shadow Bolt is cast at 2 s");
  const wave = world.units.filter((u) => u.kind === "fanatic" || u.kind === "adherent");
  assert.deepEqual(wave.map((u) => u.kind), ["fanatic", "adherent", "fanatic"]);
  for (const u of wave) assert.ok(u.pos.y < 2175 && Math.abs(u.z! - 51) < 0.6, `${u.kind} at ${u.pos.y}, ${u.z}`);
});

test("the barrier: what she takes comes back each second from her mana; a hit at least her mana breaks it", () => {
  const { world, systems, her } = pulled();
  const p = world.units.find((u) => u.kind === "player")!;
  dealDamage(world, p, her, 0, 100000);
  const mana = her.power!;
  run(world, 1000, systems);
  assert.equal(her.hp, her.maxHp);
  assert.ok(her.power! <= mana - 100000, `mana ${her.power}`);
  her.power = 5000;
  dealDamage(world, p, her, 0, 8000);
  assert.ok(!hasAura(her, S.manaBarrier), "the barrier is gone");
  assert.equal(her.hp, her.maxHp - 3000);
  assert.ok(eventsOf(world.events, "say").some((e) => e.text === DEATHWHISPER.texts.phase2));
  assert.ok(her.threat.every((v) => v === undefined || v === 0), "threat is reset");
  const bolts = eventsOf(world.events, "cast").filter((e) => e.spell === S.shadowBolt).length;
  run(world, 10000, systems);
  assert.equal(eventsOf(world.events, "cast").filter((e) => e.spell === S.shadowBolt).length, bolts, "no Shadow Bolt in phase 2");
});

test("a reanimated fanatic takes 1 % of physical damage, a reanimated adherent 1 % of magic", () => {
  const { world, systems } = pulled();
  run(world, 7000, systems);
  const melee = world.units.find((u) => u.role === "melee")!, mage = world.units.find((u) => u.role === "ranged")!;
  const f = world.units.find((u) => u.kind === "fanatic")!, adh = world.units.find((u) => u.kind === "adherent")!;
  f.auras.push({ spell: S.fanaticsDetermination, until: Infinity, source: f.id });
  adh.auras.push({ spell: S.adherentsDetermination, until: Infinity, source: adh.id });
  const [fh, ah] = [f.hp, adh.hp];
  dealDamage(world, melee, f, 0, 10000); dealDamage(world, mage, f, 0, 10000);
  dealDamage(world, melee, adh, 0, 10000); dealDamage(world, mage, adh, 0, 10000);
  assert.equal(fh - f.hp, 100 + 10000);
  assert.equal(ah - adh.hp, 10000 + 100);
});

test("a whole 10N run after her playbook: the barrier breaks, the cultists die, the tanks hold them, and she dies", () => {
  for (const seed of [1, 2, 3]) {
    const r = simulate({ playbook: book, seed, start: "pull", difficulty: "10n", seconds: 600 });
    const value = (id: string) => r.summary.checks.find((c) => c.id === id)?.value;
    assert.equal(r.summary.over, "boss", `seed ${seed}: ${r.summary.over}, deaths ${r.summary.deaths.join(", ")}`);
    assert.ok(typeof value("barrier") === "number", `seed ${seed}: the barrier broke`);
    assert.ok((value("cultistsKilled") as number) >= 6, `seed ${seed}: cultists killed ${value("cultistsKilled")}`);
    const taunts = r.events.filter((e) => e.e === "spell" && (e.spell === 56222 || e.spell === 62124));
    assert.ok(taunts.length >= 2, `seed ${seed}: the tanks taunt the adds`);
  }
});
