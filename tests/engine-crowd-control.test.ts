// The crowd control stage (17 Dec 2026): the diminishing groups of the raiders' controls (SpellMgr.cpp l.107–401), their levels on a
// creature (only the "all" groups count there, Spell.cpp l.3200–3221), the confused walk of a polymorphed player
// (ConfusedMovementGenerator.cpp l.24–154), the polymorph's fast health regeneration (SAE l.2882–2891, Player.cpp l.1835–1848, l.2044–2045)
// and the damage break of a transform (CheckEffectProc SAE l.1220–1240).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { drGroupForSpell } from "../src/engine/spells/diminishing.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { removeAuraEntry, applyDamage } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dist } from "../src/engine/geometry.ts";
import { setAim } from "../src/engine/casters.ts";
import { bots } from "../src/engine/bots.ts";
import { marrowgarHazards } from "../src/engine/bosses/marrowgar/script.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { isPolymorphed } from "../src/engine/spells/polymorph.ts";
import { creatureImmunityOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { isPacified, isSilenced } from "../src/engine/creature.ts";
import { charmWorld, withCharms, holds } from "./charm-helpers.ts";
import type { Unit, World } from "../src/engine/types.ts";

const SAP = 51724, FEAR = 6215, HEX = 51514, POLYMORPH = 12826, SHACKLE = 10955, HIBERNATE = 18658, REPENTANCE = 20066, TURN_EVIL = 10326,
  FREEZING_TRAP_EFFECT = 14309, HAMMER_OF_JUSTICE = 10308, ROOTS = 53308, CYCLONE = 33786, BLIND = 2094, GOUGE = 1776, CHEAP_SHOT = 1833;

test("the controls' diminishing groups as GetDiminishingReturnsGroupForSpell, its type and limit give them (SpellMgr.cpp l.107–401)", () => {
  const g = (id: number) => { const d = drGroupForSpell(id, false)!; return [d.group, d.type, d.limit]; };
  // The mechanic branch (l.265–289): sapped, polymorph, shackle and knockout disorient; sleep; fear; a stun or root not triggered "controlled".
  assert.deepEqual(g(SAP), ["disorient", "player", 10_000]);
  assert.deepEqual(g(POLYMORPH), ["disorient", "player", 10_000]);
  assert.deepEqual(g(HEX), ["disorient", "player", 10_000]);
  assert.deepEqual(g(SHACKLE), ["disorient", "player", 10_000]);
  assert.deepEqual(g(GOUGE), ["disorient", "player", 10_000]);
  assert.deepEqual(g(HIBERNATE), ["sleep", "player", 10_000]);
  assert.deepEqual(g(FEAR), ["fear", "player", 10_000]);
  assert.deepEqual(g(HAMMER_OF_JUSTICE), ["controlledStun", "all", 10_000]);
  assert.deepEqual(g(ROOTS), ["controlledRoot", "player", 10_000]);
  // The family cases: Blind fear (l.165–166), Cheap Shot's opening stun (l.161–163), Freezing Trap's disorient (l.215–216), Turn Evil's fear
  // (l.239–241), Cyclone (l.199–200); Repentance's 6 s limit (l.349–354).
  assert.deepEqual(g(BLIND), ["fear", "player", 10_000]);
  assert.deepEqual(g(CHEAP_SHOT), ["openingStun", "all", 10_000]);
  assert.deepEqual(g(FREEZING_TRAP_EFFECT), ["disorient", "player", 10_000]);
  assert.deepEqual(g(TURN_EVIL), ["fear", "player", 10_000]);
  assert.deepEqual(g(CYCLONE), ["cyclone", "all", 10_000]);
  assert.deepEqual(g(REPENTANCE), ["disorient", "player", 6_000]);
});

/** A Retribution Paladin before the training dummy (server/playbooks/dummy.json read, not changed). */
function paladinAtDummy() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Gerecht", cls: "paladin", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 3, difficulty: "10n", start: "pull", playbook });
  const me = inWorld(world).find((u) => u.kind === "player")!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 3, y: dummy.pos.y };
  // A second into the fight: GetDiminishing reads a hit time of 0 as none (U l.11428–11429); AzerothCore's game time is never 0, the engine's
  // starts there. The paladin's own decider held, so only the test's hits land.
  setAim(me, { hold: "busy" });
  run(world, 1000, systems);
  return { world, systems, me, dummy };
}

const auraOf = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell);
/** One hit that lands or is immune: a resisted one (the level-83 dummy's spell miss chance) is tried again, as it changes no level (S l.3200). */
function land(world: World, me: Unit, victim: Unit, spell: number): { duration: number | null; immune: boolean } {
  for (let i = 0; i < 20; i++) {
    const from = world.events.length;
    castTriggered(world, me, victim, spell, world.time);
    const a = auraOf(victim, spell);
    const misses = eventsOf(world.events.slice(from), "miss").filter((e) => e.unit === victim.id && e.spell === spell);
    if (!a && misses.some((e) => e.outcome !== "immune")) continue;
    const duration = a ? a.until - world.time : null;
    if (a) removeAuraEntry(world, victim, a, "cancel");
    return { duration, immune: misses.some((e) => e.outcome === "immune") };
  }
  throw new Error(`${spell} missed twenty times`);
}

test("Hammer of Justice on a creature: the stun group counts on every unit (DRTYPE_ALL, l.296–303; U l.11443–11466): 6 s, 3, 1.5, then immune", () => {
  const { world, me, dummy } = paladinAtDummy();
  assert.deepEqual(land(world, me, dummy, HAMMER_OF_JUSTICE), { duration: 6000, immune: false });
  assert.deepEqual(land(world, me, dummy, HAMMER_OF_JUSTICE), { duration: 3000, immune: false });
  assert.deepEqual(land(world, me, dummy, HAMMER_OF_JUSTICE), { duration: 1500, immune: false });
  assert.deepEqual(land(world, me, dummy, HAMMER_OF_JUSTICE), { duration: null, immune: true }, "the immune level: SPELL_MISS_IMMUNE (S l.3286–3297)");
  // The 15 s reset (Unit::GetDiminishing U l.11421–11430): a level unused for 15 s starts over.
  world.time += 15_001;
  assert.deepEqual(land(world, me, dummy, HAMMER_OF_JUSTICE), { duration: 6000, immune: false });
});

test("Entangling Roots on a creature without CREATURE_FLAG_EXTRA_ALL_DIMINISH: a DRTYPE_PLAYER group neither counts nor limits there (S l.3209–3219, U l.11469–11478)", () => {
  // Entangling Roots 53308 (no TargetCreatureType; Repentance's 118 refuses the mechanical dummy, and a fear on it is not built), 27 s,
  // cast by the paladin through castTriggered.
  const { world, me, dummy } = paladinAtDummy();
  assert.equal(land(world, me, dummy, ROOTS).duration, 27_000);
  assert.equal(land(world, me, dummy, ROOTS).duration, 27_000);
  assert.equal(dummy.diminishing?.controlledRoot, undefined, "no level kept");
});

/**
 * Almaamanar's Polymorph on Stalorent under Dominate Mind (the trained use: a mind-controlled raider sheeped), in the charm world without the
 * bots system and Marrowgar's hazards, every other runner's decider held, Stalorent 30 yd from the boss.
 */
function sheepWorld(victimName = "Stalorent") {
  const { world, systems, unit, boss } = charmWorld();
  const mage = unit("Almaamanar"), victim = unit(victimName);
  applyDominateMind(world, boss, victim);
  for (const u of world.present.map((id) => world.units[id]!)) if (u.kind === "player" && casterState(u)) setAim(u, { hold: u === victim ? "charmed" : "busy" });
  victim.pos = { x: boss.pos.x + 30, y: boss.pos.y };
  mage.pos = { x: victim.pos.x + 20, y: victim.pos.y };
  if (victim.z !== undefined) mage.z = victim.z;
  const without = systems.filter((s) => s !== bots && s !== marrowgarHazards);
  return { world, mage, victim, run: (ms: number) => run(world, ms, without) };
}

test("Polymorph on a mind-controlled player: 10 s at most (U l.11469–11478), the confused walk within 2 yd of each axis at 2.5 yd/s, half the next time", () => withCharms(() => {
  const { world, mage, victim, run } = sheepWorld();
  const start = { ...victim.pos }, from = world.events.length;
  castTriggered(world, mage, victim, POLYMORPH, world.time);
  const sheep = auraOf(victim, POLYMORPH)!;
  assert.ok(sheep, "the polymorph on him");
  assert.equal(sheep.until - world.time, 10_000, "50 s limited to 10 s, a player's on a player");
  assert.equal(victim.move.kind, "confused");
  assert.ok(isPolymorphed(victim));
  let moved = 0;
  for (let t = 0; t < 4000; t += world.step) {
    run(world.step);
    const d = dist(victim.pos, start);
    moved = Math.max(moved, d);
    assert.ok(Math.abs(victim.pos.x - start.x) <= 2.001 && Math.abs(victim.pos.y - start.y) <= 2.001, `within the waypoints' square: ${d}`);
  }
  assert.ok(moved > 0, "he wandered");
  const moves = eventsOf(world.events.slice(from), "move").filter((e) => e.unit === victim.id);
  assert.ok(moves.length > 0 && moves.every((e) => e.speed === 2.5), `walk speed: ${moves.map((e) => e.speed)}`);
  assert.deepEqual(eventsOf(world.events.slice(from), "cast").filter((e) => e.unit === victim.id).map((e) => e.spell), [], "no casts while confused");
  // Its removal ends the walk (SetConfused(false): StopMoving, U l.14269–14277); the next one is at the half level, 5 s.
  removeAuraEntry(world, victim, sheep, "cancel");
  assert.notEqual(victim.move.kind, "confused");
  castTriggered(world, mage, victim, POLYMORPH, world.time);
  assert.equal(auraOf(victim, POLYMORPH)!.until - world.time, 5000);
}));

test("a polymorphed player regains maxHealth / 3 at the 2 s block, the first 1000 ms after the apply (SAE l.2882–2891, P l.2044–2045)", () => withCharms(() => {
  const { world, mage, victim, run } = sheepWorld();
  victim.hp = 1000;
  const at = world.time;
  castTriggered(world, mage, victim, POLYMORPH, at);
  assert.equal(casterState(victim)!.powerTickAt, at + 1000);
  run(900);
  assert.equal(victim.hp, 1000, "not before the block");
  run(200);
  assert.equal(victim.hp, 1000 + Math.trunc(Math.fround(victim.maxHp / 3)));
  run(2000);
  assert.equal(victim.hp, Math.min(victim.maxHp, 1000 + 2 * Math.trunc(Math.fround(victim.maxHp / 3))));
}));

test("a polymorphed Death Knight's health comes once a 2 s block, before his runic power's tick moves the clock (runner.ts polyRegenAt)", () => withCharms(() => {
  // 22 Dec 2026: the runner offered his health again at the same ms without end (Lady Deathwhisper 10H, a mind-controlled Death Knight).
  const { world, mage, victim, run } = sheepWorld("Valdris");
  assert.equal(victim.cls, "deathknight");
  // The healers' heals over time on the tank go first: only the blocks raise his health.
  for (const held of [...victim.auras]) if (held.periodic && held.source !== victim.id) removeAuraEntry(world, victim, held, "cancel");
  victim.hp = 1000;
  castTriggered(world, mage, victim, POLYMORPH, world.time);
  // A block is a third of his maximum health at the tick (his trinket's Invigorated 71575 stacks raise it meanwhile).
  const third = () => Math.trunc(Math.fround(victim.maxHp / 3)), first = casterState(victim)!.powerTickAt;
  while (world.time < first) run(world.step);
  const one = third();
  assert.equal(victim.hp, 1000 + one, "one block's health at the tick");
  run(2000);
  assert.equal(victim.hp, Math.min(victim.maxHp, 1000 + one + third()), "and one at the next");
}));

test("damage past its cap breaks the polymorph (TRANSFORM and CONFUSE in CheckEffectProc SAE l.1223–1227; DealDamage's TAKE_DAMAGE U l.1037–1048)", () => withCharms(() => {
  const { world, mage, victim } = sheepWorld();
  castTriggered(world, mage, victim, POLYMORPH, world.time);
  assert.ok(holds(victim, POLYMORPH));
  applyDamage(world, mage, victim, 42833, 500);
  assert.ok(!holds(victim, POLYMORPH), "AURA_INTERRUPT_FLAG_TAKE_DAMAGE 0x2 (Polymorph's 0x80002)");
  assert.notEqual(victim.move.kind, "confused");
}));

test("who takes which control: the cultists', Blood Beast's and bosses' creature_immunities against the controls' mechanics (Creature::IsImmunedToSpell CR l.2308–2336)", () => {
  const mechanicOf = (id: number) => recordOf(id)!.mechanic ?? 0;
  // The spells' Mechanic (Spell.dbc as AzerothCore corrects it): Sap 30 sapped, Fear 5, Hex and Polymorph 17, Shackle Undead 20, Hibernate 10
  // sleep, Repentance 14 knockout, Turn Evil 23, Hammer of Justice 12 stun, Entangling Roots 7 root, Freezing Trap's effect 13 freeze.
  assert.deepEqual([SAP, FEAR, HEX, POLYMORPH, SHACKLE, HIBERNATE, REPENTANCE, TURN_EVIL, HAMMER_OF_JUSTICE, ROOTS, FREEZING_TRAP_EFFECT].map(mechanicOf),
    [30, 5, 17, 17, 20, 10, 14, 23, 12, 7, 13]);
  const takes = (entry: number) => {
    const t = creatureImmunityOf(entry, 0);
    return [SAP, FEAR, HEX, SHACKLE, HIBERNATE, REPENTANCE, TURN_EVIL, HAMMER_OF_JUSTICE, ROOTS, FREEZING_TRAP_EFFECT]
      .filter((id) => Math.floor(t.mechanic / 2 ** mechanicOf(id)) % 2 === 0);
  };
  // Deathwhisper's Cult Adherent 37949 and Cult Fanatic 37890 (humanoids): fear, polymorph, knockout, stun, freeze; not sapped, sleep,
  // shackle, turn, root.
  for (const cultist of [37890, 37949]) {
    assert.equal(creatureImmunityOf(cultist, 0).type, 7);
    assert.deepEqual(takes(cultist), [FEAR, HEX, REPENTANCE, HAMMER_OF_JUSTICE, FREEZING_TRAP_EFFECT], String(cultist));
  }
  // Their transformed forms (undead: Reanimated Fanatic 38009, Reanimated Adherent 38010, Deformed Fanatic 38135) neither fear nor polymorph.
  for (const risen of [38009, 38010, 38135]) assert.deepEqual(takes(risen), [REPENTANCE, HAMMER_OF_JUSTICE, FREEZING_TRAP_EFFECT], String(risen));
  // Saurfang's Blood Beast 38508 (a beast): stun, root and knockout only.
  assert.deepEqual(takes(38508), [REPENTANCE, HAMMER_OF_JUSTICE, ROOTS]);
  // The bosses (Marrowgar 36612, Deathwhisper 36855, Saurfang 37813): none.
  for (const boss of [36612, 36855, 37813]) assert.deepEqual(takes(boss), [], String(boss));
});

test("Hex on a mind-controlled player: silenced and pacified, not confused nor polymorphed; damage past its cap breaks it through the TRANSFORM effect (SAE l.1223–1227)", () => withCharms(() => {
  // Cast by Almaamanar through castTriggered (the charm world has no shaman; the hit is the same).
  const { world, mage, victim, run } = sheepWorld();
  castTriggered(world, mage, victim, HEX, world.time);
  const hex = auraOf(victim, HEX)!;
  assert.ok(hex, "Hex on him");
  assert.equal(hex.until - world.time, 10_000, "60 s limited to 10 s, a player's on a player");
  assert.ok(isSilenced(victim) && isPacified(victim));
  assert.notEqual(victim.move.kind, "confused");
  assert.equal(isPolymorphed(victim), false, "a shaman's transform is not SPELL_SPECIFIC_MAGE_POLYMORPH (SI l.2147–2148)");
  // Its only damage-break is the proc (Hex's AuraInterruptFlags 0x80000 lack TAKE_DAMAGE): the TRANSFORM effect's amount caps the damage.
  const cap = hex.amounts![0]!;
  assert.ok(cap > 0, `the TRANSFORM effect's damage cap: ${cap}`);
  // The mage's Fireballs at him, through the runner's hit (its TAKEN procs, procs.ts): the hits add up past the cap.
  let taken = 0;
  for (let i = 0; i < 20 && holds(victim, HEX); i++) {
    const hp = victim.hp;
    castTriggered(world, mage, victim, 42833, world.time);
    run(1500);
    taken += Math.max(0, hp - victim.hp);
    if (holds(victim, HEX)) assert.ok(taken < cap, `held at ${taken} of ${cap}`);
  }
  assert.ok(!holds(victim, HEX), `past the cap it breaks: ${taken} of ${cap}`);
  assert.ok(taken >= cap, `broken at ${taken} of ${cap}`);
}));

test("a player polymorphed or feared under a stun: the state is held, the walk or flight begins at the stun's end, and a stun stops a flight that then goes on (SetControlled U l.14001–14024, l.14068–14096)", () => withCharms(() => {
  const { world, mage, victim, run } = sheepWorld();
  const moves = (): string => victim.move.kind;
  const put = (spell: number) => applyAura(world, mage, victim, spellInfo(spell), world.time, unitRng(world, mage));
  put(HAMMER_OF_JUSTICE);
  const stun = auraOf(victim, HAMMER_OF_JUSTICE)!;
  put(POLYMORPH);
  assert.ok(isPolymorphed(victim));
  run(500);
  assert.equal(moves(), "none", "stunned: he stands");
  removeAuraEntry(world, victim, stun, "cancel");
  assert.equal(moves(), "confused", "the polymorph moves him now");
  // A fear under the polymorph waits for its end.
  put(FEAR);
  assert.equal(moves(), "confused");
  removeAuraEntry(world, victim, auraOf(victim, POLYMORPH)!, "cancel");
  assert.equal(moves(), "flee");
  // A stun on the fleeing player: he stands, and flees on after it.
  put(HAMMER_OF_JUSTICE);
  assert.equal(moves(), "none");
  removeAuraEntry(world, victim, auraOf(victim, HAMMER_OF_JUSTICE)!, "cancel");
  assert.equal(moves(), "flee");
  removeAuraEntry(world, victim, auraOf(victim, FEAR)!, "cancel");
  assert.equal(moves(), "none");
}));
