// S2c1 Task 7: a creature's melee spell at a player (MeleeSpellHitResult U l.3359–3528, crit S l.8758–8760, block U l.3305–3329,
// CalculateSpellDamageTaken U l.1511–1641): two rolls, never a glancing or crushing blow. The creature is the lab's Heroic
// Training Dummy (level 83, a world boss: its skill against Valdris 415), the player Valdris (level 80: his maximum 400).
import { test } from "node:test";
import assert from "node:assert/strict";
import { armorReduced, creatureSpellCritChance, creatureSpellDamageTaken, creatureSpellHit, creatureSpellStrike, creatureTable, meleeDamageTaken } from "../src/engine/spells/melee.ts";
import { moduleSpellInfo } from "../src/engine/spells/data.ts";
import { strike } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { chanceDraw, drawFor, scripted } from "./scripted-rng.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const f = Math.fround;
const BONE_SLICE = 69055, RUNE_STRIKE_WINDOW = 56817;
const roll = (v: number): number => drawFor(0, 10000, v);

/** The spell table's band edges at Valdris, from the lines: miss, then dodge and parry each − 4 × skillDiff. */
function edges(world: ReturnType<typeof dkLab>["world"], dk: ReturnType<typeof dkLab>["dk"], dummy: ReturnType<typeof dkLab>["dummy"]) {
  const s = dk.sheet!;
  const skillDiff = 83 * 5 - 80 * 5; // GetWeaponSkillValue(BASE_ATTACK, victim): getLevelForTarget × 5 − GetMaxSkillValueForLevel(this)
  // MeleeSpellMissChance's player rule is creatureTable's miss (the same function, no dual-wield penalty for either).
  const miss = creatureTable(world, dummy, dk, 0).miss;
  const dodge = Math.trunc(f(f(s.realDodge) * 100)) - skillDiff * 4;
  const parry = Math.trunc(f(f(s.realParry) * 100)) - skillDiff * 4;
  return { miss, dodge: miss + dodge, parry: miss + dodge + parry };
}

test("Bone Slice at Valdris from the front: miss, dodge, parry bands from his sheet and the skill difference (U l.3382–3511)", () => {
  const { world, dk, dummy } = dkLab();
  const spell = moduleSpellInfo(BONE_SLICE);
  const e = edges(world, dk, dummy);
  assert.deepEqual([e.miss, e.dodge - e.miss, e.parry - e.dodge], [809, 2441 - 60, 1895 - 60]);
  const at = (v: number): string => creatureSpellHit(world, scripted([roll(v)]), dummy, dk, spell);
  assert.deepEqual([at(e.miss - 1), at(e.miss), at(e.dodge - 1), at(e.dodge), at(e.parry - 1), at(e.parry), at(10000)],
    ["miss", "dodge", "dodge", "parry", "parry", "hit", "hit"]);
});

test("from behind: a player neither dodges nor parries (l.3427–3441); a casting one neither (l.3484, l.3502)", () => {
  const { world, dk, dummy } = dkLab();
  const spell = moduleSpellInfo(BONE_SLICE);
  const e = edges(world, dk, dummy);
  const behind = secondDummy(world, { x: -3, y: 0 });
  assert.equal(creatureSpellHit(world, scripted([roll(e.miss - 1)]), behind, dk, spell), "miss");
  assert.equal(creatureSpellHit(world, scripted([roll(e.miss)]), behind, dk, spell), "hit");
  dk.cast = { spell: 49930, until: 1500, target: dummy.id, started: 0 };
  assert.equal(creatureSpellHit(world, scripted([roll(e.miss)]), dummy, dk, spell), "hit");
});

test("its crit: a creature cannot crit with spells (SpellDoneCritChance U l.8894–8896: −100), the roll drawn all the same", () => {
  const { world, dk, dummy } = dkLab();
  const chance = creatureSpellCritChance(world, dummy, dk, moduleSpellInfo(BONE_SLICE));
  // −100, less Valdris's resilience (0), + the skill difference −(503 − 415) × 0.04.
  assert.equal(chance, f(f(-100) + f(-(503 - 415) * f(0.04))));
});

test("its damage: the runner's MeleeDamageBonusTaken, armour; a block without a shield at 0.6 % takes GetShieldBlockValue; a crit doubles", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const spell = moduleSpellInfo(BONE_SLICE);
  const launched = meleeDamageTaken(world, dummy, dk, 20_000, 0, spell, 1);
  const armoured = armorReduced(world, dummy, dk, launched, spell);
  // isSpellBlocked: GetUnitBlockChance 0 without a shield, + (415 − 400) × 0.04 = 0.6 (U l.3317–3318); the block value is
  // GetShieldBlockValue without a shield (the reference character's 761 with its buffs: engine-sheet-parity.test.ts).
  const value = dk.sheet!.blockValue;
  assert.ok(value > 0);
  assert.deepEqual(creatureSpellDamageTaken(world, dummy, dk, spell, launched, false, scripted([chanceDraw(false)])), { damage: armoured, blocked: 0 });
  assert.deepEqual(creatureSpellDamageTaken(world, dummy, dk, spell, launched, false, scripted([0, drawFor(0, 99, 99)])), { damage: armoured - value, blocked: value });
  // 0.6 % exactly: a draw just below blocks, one at it does not (rolls.ts rollChance: next × 100 < chance).
  assert.equal(creatureSpellDamageTaken(world, dummy, dk, spell, launched, false, scripted([0.00599, drawFor(0, 99, 99)])).blocked, value);
  assert.equal(creatureSpellDamageTaken(world, dummy, dk, spell, launched, false, scripted([0.00601])).blocked, 0);
  assert.deepEqual(creatureSpellDamageTaken(world, dummy, dk, spell, launched, true, scripted([chanceDraw(false)])), { damage: armoured * 2, blocked: 0 });
});

test("creatureSpellStrike: the hit roll, the crit roll, the block roll, in that order; the event carries the module's spell", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const e = edges(world, dk, dummy);
  dummy.rng = scripted([roll(e.parry), chanceDraw(false), chanceDraw(false)]);
  assert.equal(creatureSpellStrike(world, dummy, dk, 20_000, BONE_SLICE, world.time), "normal");
  assert.deepEqual(dummy.rng.script, []);
  const spell = moduleSpellInfo(BONE_SLICE);
  const expected = armorReduced(world, dummy, dk, meleeDamageTaken(world, dummy, dk, 20_000, 0, spell, 1), spell);
  const hit = eventsOf(world.events, "damage").at(-1)!;
  assert.deepEqual([hit.source, hit.unit, hit.spell, hit.amount + (hit.absorbed ?? 0), hit.crushing, hit.glancing], [dummy.id, dk.id, BONE_SLICE, expected, undefined, undefined]);
});

test("a dodge or parry: the miss event with its outcome and the victim's TAKEN_SPELL_MELEE_DMG_CLASS procs (Rune Strike's 56817)", () => {
  for (const outcome of ["dodge", "parry"] as const) {
    const { world, dk, dummy } = dkLab(() => null, { enable: true });
    const e = edges(world, dk, dummy);
    dummy.rng = scripted([roll(outcome === "dodge" ? e.miss : e.dodge)]);
    assert.equal(strike(world, dummy, dk, 20_000, BONE_SLICE), outcome);
    assert.deepEqual(eventsOf(world.events, "miss").at(-1), { t: world.time, e: "miss", source: dummy.id, unit: dk.id, spell: BONE_SLICE, outcome });
    assert.equal(eventsOf(world.events, "damage").length, 0);
    assert.ok(dk.auras.some((a) => a.spell === RUNE_STRIKE_WINDOW), `Rune Strike's window after a ${outcome}`);
  }
});

test("a model victim: takenModifier at MeleeDamageBonusTaken's place, no procs; a plain miss sends no outcome", () => {
  const { world, dk, dummy } = dkLab();
  dummy.rng = scripted([roll(0)]);
  assert.equal(strike(world, dummy, dk, 20_000, BONE_SLICE), "miss");
  assert.deepEqual(eventsOf(world.events, "miss").at(-1), { t: world.time, e: "miss", source: dummy.id, unit: dk.id, spell: BONE_SLICE });
  assert.ok(!dk.auras.some((a) => a.spell === RUNE_STRIKE_WINDOW));
});

test("Necrotic Strike 70659 (DAMAGE_CLASS_NONE, WEAPON_PERCENT_DAMAGE): always hits (O l.3812–3826), armour, no block; the crit roll drawn", () => {
  const NECROTIC_STRIKE = 70659;
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const spell = moduleSpellInfo(NECROTIC_STRIKE);
  assert.equal(spell.cast.dmgClass, 0);
  assert.equal(creatureSpellCritChance(world, dummy, dk, spell), 0);
  // One draw only: the crit roll (no hit roll, no block roll).
  dummy.rng = scripted([chanceDraw(true)]);
  assert.equal(strike(world, dummy, dk, 7000, NECROTIC_STRIKE), "normal");
  assert.deepEqual(dummy.rng.script, []);
  const expected = armorReduced(world, dummy, dk, meleeDamageTaken(world, dummy, dk, 7000, 0, spell, 1), spell);
  const hit = eventsOf(world.events, "damage").at(-1)!;
  assert.deepEqual([hit.spell, hit.amount + (hit.absorbed ?? 0), hit.blocked], [NECROTIC_STRIKE, expected, undefined]);
});

test("Deathwhisper's fanatics: Necrotic Strike's aura only on a target its strike reached (boss_lady_deathwhisper.cpp l.736: the spell alone)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const r = simulate({ profile: "azerothcore", playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 150 });
  const NECROTIC_STRIKE = 70659;
  const auras = eventsOf(r.events, "aura").filter((e) => e.spell === NECROTIC_STRIKE && e.on);
  const struck = new Set(eventsOf(r.events, "damage").filter((e) => e.spell === NECROTIC_STRIKE).map((e) => `${e.t}:${e.unit}`));
  assert.ok(auras.length > 0, "the fanatics strike");
  for (const a of auras) assert.ok(struck.has(`${a.t}:${a.unit}`), `aura at ${a.t} on ${a.unit} without its hit`);
  // DAMAGE_CLASS_NONE: never missed, dodged or parried (O l.3812–3826).
  assert.equal(eventsOf(r.events, "miss").filter((e) => e.spell === NECROTIC_STRIKE).length, 0);
});
