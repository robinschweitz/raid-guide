// S8a2 Task 15: Viper Sting 3034 (HandlePeriodicManaLeechAuraTick SAE l.6739–6800), Scorpid Sting 3043 (MOD_HIT_CHANCE −3 at a creature,
// read by the creature table at a runner victim), Chimera Shot's Viper and Scorpid parts (HUN l.488–512) [Q 8].
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { addUnit, run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { creatureImmunityOf, spellInfo } from "../src/engine/spells/data.ts";
import { isImmuneToSpell } from "../src/engine/spells/immunity.ts";
import { casterState, enableCaster, requestCast } from "../src/engine/spells/runner.ts";
import { creatureTable } from "../src/engine/spells/melee.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab, hunterSheet } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

const VIPER = 3034, SCORPID = 3043, CHIMERA = 53209, CHIMERA_VIPER = 53358, CHIMERA_SCORPID = 53359;
const MECHANIC_DISARM = 3;
const bit = (mask: number, i: number): boolean => Math.floor(mask / 2 ** i) % 2 === 1;
const book = (boss: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
const powerOf = (world: World, spell: number, unit: number) => eventsOf(world.events, "power").filter((e) => e.spell === spell && e.unit === unit).map((e) => e.amount);

/**
 * Ocnan at 10-man Deathwhisper (3 264 800 mana: creature_classlevelstats × ManaModifier, the export), 25 yd off on her platform (her height),
 * facing her; a unit of no group, held out of the bots' decisions (ai.controlled).
 */
function atDeathwhisper(): { world: World; systems: ReturnType<typeof buildScenario>["systems"]; her: Unit; hunter: Unit } {
  // The reference bots (tests/reference-rotations.ts): the raid's own Ocnan stays a model, without a wolf, beside the hunter added here.
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n", rotations: REFERENCE_ROTATIONS });
  const her = world.units.find((u) => u.kind === "boss")!;
  const sheet = hunterSheet([]);
  const hunter = addUnit(world, { kind: "player", name: "Ocnan", cls: "hunter", role: "hunter", pos: { x: her.pos.x + 25, y: her.pos.y }, ...(her.z !== undefined ? { z: her.z } : {}),
    facing: Math.PI, maxHp: sheet.maxHealth, sheet });
  hunter.ai.controlled = true;
  enableCaster(hunter, world.time, world);
  hunter.target = her.id;
  // The raid's buffs land at the first step and refill every player (raidBuffs.ts); his mana is set after them.
  step(world, systems);
  hunter.power = 5000;
  return { world, systems, her, hunter };
}

test("the trained bosses are immune to MECHANIC_DISARM (creature_immunities), the training dummy 31146 is not [Q 8]", () => {
  // Marrowgar 36612, Deathwhisper 36855, Saurfang 37813, each difficulty (37957–37959, 38106/38296/38297, 38402/38582/38583).
  for (const entry of [36612, 36855, 37813]) for (const d of [0, 1, 2, 3]) assert.ok(bit(creatureImmunityOf(entry, d).mechanic, MECHANIC_DISARM), `${entry} difficulty ${d}`);
  assert.equal(bit(creatureImmunityOf(31146, 0).mechanic, MECHANIC_DISARM), false);
});

test("Viper Sting at the dummy (no mana: basemana 0): four ticks of nothing, no gain, no threat from them", () => {
  const l = hunterLab(castSequence([VIPER]), { enable: true });
  run(l.world, 1000, l.systems);
  const threat = l.dummy.threat[l.hunter.id];
  run(l.world, 9000, l.systems);
  assert.deepEqual(powerOf(l.world, VIPER, l.dummy.id), [0, 0, 0, 0]);
  assert.deepEqual(powerOf(l.world, VIPER, l.hunter.id), []);
  assert.equal(l.dummy.threat[l.hunter.id], threat);
});

test("Viper Sting at Deathwhisper: min(1 % of 3 264 800, CalculatePct(his maximum, 2)) drained, × 3 to Ocnan, half of it as threat", () => {
  const { world, systems, her, hunter } = atDeathwhisper();
  // His maximum in the raid (the runner's sheet with the received buffs) is not the lab's 16 841: the cap follows it.
  const cap = Math.trunc(Math.fround(Math.fround(hunter.maxPower! * 2) / 100));
  assert.ok(cap < 32648);
  requestCast(hunter, { spell: VIPER, target: her.id }, world.time);
  const until = world.time + 2600;
  let threat = 0;
  while (world.time < until) { if (!powerOf(world, VIPER, her.id).length) threat = her.threat[hunter.id] ?? 0; step(world, systems); }
  assert.ok(heldOf(her, VIPER, hunter), "the sting is held");
  assert.deepEqual(powerOf(world, VIPER, her.id), [-cap]);
  assert.deepEqual(powerOf(world, VIPER, hunter.id), [3 * cap]);
  // AddThreat(caster, gained × 0.5) with the modifiers: Ocnan's threat factor is 1 (no threat aura), the hunter's spell has no THREAT mod.
  assert.equal(her.threat[hunter.id], Math.fround(threat + Math.fround(1.5 * cap)));
});

test("Chimera Shot on Viper Sting at Deathwhisper: min(32 648, 1 × his maximum / 50) × 240 % mana (53358)", () => {
  const { world, systems, her, hunter } = atDeathwhisper();
  const bp = Math.trunc(hunter.maxPower! / 50);
  requestCast(hunter, { spell: VIPER, target: her.id }, world.time);
  step(world, systems);
  requestCast(hunter, { spell: CHIMERA, target: her.id }, world.time + 1500);
  const until = world.time + 4000;
  while (world.time < until && !powerOf(world, CHIMERA_VIPER, hunter.id).length) step(world, systems);
  assert.deepEqual(powerOf(world, CHIMERA_VIPER, hunter.id), [Math.trunc(Math.fround(Math.fround(bp * 240) / 100))]);
});

test("Chimera Shot on Scorpid Sting at Deathwhisper: 53359 immune, its 60 s cooldown; a second Chimera within it casts no 53359", () => {
  const { world, systems, her, hunter } = atDeathwhisper();
  assert.equal(isImmuneToSpell(world, her, spellInfo(CHIMERA_SCORPID)), true);
  requestCast(hunter, { spell: SCORPID, target: her.id }, world.time);
  step(world, systems);
  requestCast(hunter, { spell: CHIMERA, target: her.id }, world.time + 1500);
  const until = world.time + 14000;
  let first: number | undefined;
  while (world.time < until) {
    step(world, systems);
    if (first === undefined && casterState(hunter)!.cooldowns[CHIMERA_SCORPID] !== undefined) {
      first = casterState(hunter)!.cooldowns[CHIMERA_SCORPID];
      requestCast(hunter, { spell: CHIMERA, target: her.id }, world.time + 10000);
    }
  }
  const chimeras = casterState(hunter)!.log.filter((x) => x.spell === CHIMERA);
  assert.equal(chimeras.length, 2);
  const scorpids = casterState(hunter)!.log.filter((x) => x.spell === CHIMERA_SCORPID);
  assert.equal(scorpids.length, 1);
  assert.equal(first, scorpids[0]!.launched + 60000);
  assert.deepEqual(eventsOf(world.events, "miss").filter((e) => e.spell === CHIMERA_SCORPID).map((e) => e.outcome), ["immune"]);
  assert.ok(!her.auras.some((a) => a.spell === CHIMERA_SCORPID));
});

test("Chimera Shot on Scorpid Sting at the dummy: the disarm lands and changes nothing, for it never swings (HandleAuraModDisarm SAE l.3098–3163)", () => {
  const l = hunterLab(castSequence([SCORPID, CHIMERA]), { enable: true });
  run(l.world, 4000, l.systems);
  assert.ok(heldOf(l.dummy, CHIMERA_SCORPID, l.hunter), "held");
});

test("Scorpid Sting: the dummy holds −3 hit; the creature table at a runner victim misses 300 hundredths more", () => {
  const l = hunterLab(castSequence([SCORPID]), { enable: true });
  const before = creatureTable(l.world, l.dummy, l.hunter, 0).miss;
  run(l.world, 1000, l.systems);
  const held = heldOf(l.dummy, SCORPID, l.hunter);
  assert.ok(held, "the sting is held");
  assert.equal(held!.amounts?.[0], -3);
  assert.equal(creatureTable(l.world, l.dummy, l.hunter, 0).miss, before + 300);
});
