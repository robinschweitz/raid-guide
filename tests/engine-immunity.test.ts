import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { MODULE_ENTRIES } from "../src/engine/bosses/entries.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { creatureImmunityOf, spellInfo } from "../src/engine/spells/data.ts";
import { isImmuneToEffect, isImmuneToSpell } from "../src/engine/spells/immunity.ts";
import { casterState, enableCaster, requestCast } from "../src/engine/spells/runner.ts";

const SILENCING_SHOT = 34490, MIND_FREEZE = 47528, DARK_COMMAND = 56222, SPELL_LOCK = 19647, COUNTERSPELL = 2139;
const MECHANIC_SILENCE = 9, MECHANIC_INTERRUPT = 26;
const bit = (mask: number, i: number): boolean => Math.floor(mask / 2 ** i) % 2 === 1;
const book = (boss: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;

test("MODULE_ENTRIES is every boss module's unit entries, no more", () => {
  // A unit that is a game object in the game (Halion's portals, UnitDef.object) has no creature_template, so no immunities.
  // An inert creature that only a scene shows (scene.ts: Muradin, Tirion, a trigger) takes and deals no blow of the fight and needs none.
  const units = Object.values(BOSSES).flatMap((m) => Object.values(m.units).filter((u) => !u.object)), all = new Set(units.map((u) => u.entry)), listed = new Set(MODULE_ENTRIES);
  assert.equal(listed.size, MODULE_ENTRIES.length);
  assert.deepEqual(units.filter((u) => !u.inert && !listed.has(u.entry)).map((u) => u.entry), []);
  assert.deepEqual(MODULE_ENTRIES.filter((entry) => !all.has(entry)), []);
});

test("creature_immunities by entry and difficulty: bit i is mechanic i (−286: SILENCE 9 set, INTERRUPT 26 clear; Bone Spike −374 holds INTERRUPT)", () => {
  const her = creatureImmunityOf(36855, 0);
  assert.equal(her.mechanic, 1234599678);
  assert.ok(bit(her.mechanic, MECHANIC_SILENCE) && !bit(her.mechanic, MECHANIC_INTERRUPT));
  assert.deepEqual(her.effects, [98, 124, 144, 145]);
  // Her heroic entries (38296, 38297) are −287: also SPELL_EFFECT_ATTACK_ME 114 and SPELL_AURA_MOD_TAUNT 11.
  assert.deepEqual([creatureImmunityOf(36855, 2).effects, creatureImmunityOf(36855, 2).auras], [[98, 114, 124, 144, 145], [11]]);
  assert.ok(bit(creatureImmunityOf(36619, 0).mechanic, MECHANIC_INTERRUPT));
  // Coldflame and the shade's entries without a row or difficulty entries.
  assert.equal(creatureImmunityOf(36672, 1).mechanic, 0);
  assert.throws(() => creatureImmunityOf(1, 0), /entries\.ts/);
});

test("Silencing Shot at Deathwhisper: its silence (effect 1, MECHANIC_SILENCE) is immune, its weapon damage is not: not SPELL_MISS_IMMUNE", () => {
  const { world } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  const shot = spellInfo(SILENCING_SHOT);
  assert.deepEqual(shot.effects.map((e) => isImmuneToEffect(world, her, shot, e)), [false, true]);
  assert.equal(isImmuneToSpell(world, her, shot), false);
  // Spell Lock's INTERRUPT_CAST (effect 0) lands, its silence trigger (effect 1) does not; Mind Freeze and Counterspell land.
  assert.deepEqual(spellInfo(SPELL_LOCK).effects.map((e) => isImmuneToEffect(world, her, spellInfo(SPELL_LOCK), e)), [false, true]);
  assert.equal(isImmuneToSpell(world, her, spellInfo(MIND_FREEZE)), false);
  assert.equal(isImmuneToSpell(world, her, spellInfo(COUNTERSPELL)), false);
});

test("Marrowgar's Bone Spike (−374, MECHANIC_INTERRUPT): Mind Freeze and Counterspell are SPELL_MISS_IMMUNE", () => {
  const { world } = buildScenario({ profile: "azerothcore", playbook: book("marrowgar"), seed: 1, start: "pull", difficulty: "10n" });
  const spike = BOSSES.marrowgar!.units.spike!;
  const unit = { ...world.units.find((u) => u.kind === "boss")!, kind: "spike" };
  assert.equal(spike.entry, 36619);
  assert.equal(isImmuneToSpell(world, unit, spellInfo(MIND_FREEZE)), true);
  assert.equal(isImmuneToSpell(world, unit, spellInfo(COUNTERSPELL)), true);
  assert.equal(isImmuneToSpell(world, world.units.find((u) => u.kind === "boss")!, spellInfo(MIND_FREEZE)), false);
});

test("the table's Silencing Shot no longer cuts her Frostbolt: the shot is cast, the cast goes on", () => {
  // The first of these seeds in which the hunter gets an interrupt before the others (S2c1 Task 5: since the runner's spell
  // threat, the cultists turn to the mage earlier and seeds 1 and 2 give the hunter no turn). Since S5b's Horn of Winter step (5 Dec
  // 2026: the received Horn's agility moves Valdris's rolls) seed 42 gives her no turn either; seeds 6–8 do.
  let found: ReturnType<typeof buildScenario> | null = null;
  for (const seed of [1, 2, 3, 42, 6, 7, 8]) {
    const s = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed, start: "pull", difficulty: "10n" });
    const boss = s.world.units.find((u) => u.kind === "boss")!;
    while (s.world.time < 600_000 && boss.alive) step(s.world, s.systems);
    if (eventsOf(s.world.events, "spell").some((e) => e.spell === SILENCING_SHOT && e.target === boss.id)) { found = s; break; }
  }
  assert.ok(found, "a hunter shoots at her");
  const { world } = found;
  const hunters = new Set(world.units.filter((u) => u.cls === "hunter").map((u) => u.id));
  // His Feign Death may end a cast at him; a shot never does.
  const shots = eventsOf(world.events, "spell").filter((e) => e.spell === SILENCING_SHOT);
  assert.equal(eventsOf(world.events, "interrupt").filter((e) => hunters.has(e.by) && shots.some((s) => s.unit === e.by && e.t >= s.t && e.t <= s.t + 1000)).length, 0);
  assert.ok(eventsOf(world.events, "interrupt").length > 0, "the others still interrupt");
  // A partial immunity logs no immune miss (the target is hit, S l.2414–2416, O l.3755–3772).
  assert.equal(eventsOf(world.events, "miss").filter((e) => e.spell === SILENCING_SHOT).length, 0);
});

test("a runner cast at a target immune to all its effects is SPELL_MISS_IMMUNE: Dark Command at heroic Deathwhisper (−287)", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "phase-two", difficulty: "10h" });
  const her = world.units.find((u) => u.kind === "boss")!;
  for (let i = 0; i < 200 && !her.ai.engaged; i++) step(world, systems);
  const dk = world.units.find((u) => u.cls === "deathknight" && u.role === "tank")!;
  enableCaster(dk, world.time);
  const threat = her.threat[dk.id] ?? 0;
  requestCast(dk, { spell: DARK_COMMAND, target: her.id }, world.time);
  step(world, systems);
  assert.ok(eventsOf(world.events, "spell").some((e) => e.spell === DARK_COMMAND && e.unit === dk.id));
  assert.deepEqual(eventsOf(world.events, "miss").filter((e) => e.spell === DARK_COMMAND).map((e) => [e.unit, e.outcome]), [[her.id, "immune"]]);
  assert.ok(!her.auras.some((a) => a.spell === DARK_COMMAND));
  assert.ok((her.threat[dk.id] ?? 0) >= threat);
  assert.equal(casterState(dk)!.cooldowns[DARK_COMMAND]! > world.time - world.step, true);
});
