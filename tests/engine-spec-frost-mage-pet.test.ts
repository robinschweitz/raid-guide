// The Frost Mage's Water Elemental (17 Dec 2026): creature 37994, a Pet with the Glyph of Eternal Water (specs.ts PET_KINDS waterElemental,
// pet.ts, character/petSheet.ts, petAI.ts petMeleeReach, scripts/mageWaterElemental.ts). AzerothCore: Pet.cpp "PET" InitStatsForLevel
// l.1069–1237, StatSystem.cpp "SS" Guardian::UpdateMaxHealth/UpdateMaxPower l.1240–1317, spell_mage.cpp "MAG" l.260–370 and l.920–965,
// PetAI.cpp "PAI" l.92–141 and l.663–674.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { enableCompanion } from "../src/engine/casters.ts";
import { petMeleeReach, ownerAttacked } from "../src/engine/petAI.ts";
import { petDataOf, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { auraScripts, spellScripts } from "../src/engine/spells/hooks.ts";
import { removePet } from "../src/engine/pet.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { summonsOf } from "../src/engine/summons.ts";
import type { Unit } from "../src/engine/types.ts";
import { KITS } from "../src/engine/character/specs.ts";

const f = Math.fround;
/** CalculatePct on an int32 (Util.h l.52–55). */
const pct = (base: number, p: number): number => Math.trunc(f(f(base * f(p)) / 100));

/**
 * The Frost Mage's runner state. While its talents' scripts are being built (17 Dec 2026), its full kit and sheet may refuse to enable
 * (runner.ts checkKit: a script not built); then the pet's tests run with an owner enabled with Frostbolt 42842 alone and without the
 * talent auras the check refuses (a script or a triggered spell's check missing), which are put back on the sheet afterwards (their numbers stay folded in it). The pet reads only
 * the owner's sheet and runner state (its power type for 61017), not his kit. `stripped` lists what was left out.
 */
export const stripped: string[] = [];
function enableOwner(me: Unit, world: NonNullable<Parameters<typeof enableCaster>[2]>): void {
  const kits = KITS as Record<string, readonly number[]>, full = kits["mage:ranged:frost"]!, auras = me.sheet!.auras;
  try {
    for (let i = 0; ; i++) {
      try { enableCaster(me, world.time, world); return; } catch (e) {
        const m = (e as Error).message;
        const aura = /: aura (\d+) \(/.exec(m);
        if (i > 40 || (!aura && !/is not built/.test(m))) throw e;
        if (aura) { me.sheet = { ...me.sheet!, auras: me.sheet!.auras.filter((id) => id !== Number(aura[1])) }; stripped.push(`aura ${aura[1]}`); }
        else if (kits["mage:ranged:frost"] !== full) throw e;
        else { kits["mage:ranged:frost"] = [42842]; stripped.push("the kit"); }
      }
    }
  } finally { kits["mage:ranged:frost"] = full; me.sheet = { ...me.sheet!, auras }; }
}

/** A Frost Mage beside the dummy, its runner state and its Water Elemental as casters.ts enableCasters gives a bot (by hand: no frost rotation yet). */
function frostMage(distance = 25) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "mage", role: "ranged", spec: "frost" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook });
  const me = world.units.find((u) => u.name === "Probe")!, dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + distance, y: dummy.pos.y };
  me.facing = Math.PI;
  enableOwner(me, world);
  enableCompanion(world, me);
  const pet = world.units[me.pet!]!;
  return { world, systems, me, dummy, pet };
}
const dist = (a: Unit, b: Unit): number => Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y);

test("the Water Elemental's data: pet_levelstats 37994 at 80, creature_template 37994, Waterbolt 72898, its entry's auras (PET l.1093–1236)", () => {
  const data = petDataOf("waterElemental");
  assert.equal(data.family, 0);
  assert.equal(data.entry, 37994);
  assert.equal(data.summon, true);
  assert.deepEqual(data.levelStats, { health: 7561, armor: 7782, stats: [203, 159, 118, 369, 240], mana: 2908 });
  assert.deepEqual(data.damage, [0, 0], "pet_levelstats' min_dmg and max_dmg (PET l.1213–1219)");
  assert.equal(data.attackTime, 2000, "BaseAttackTime 2000 (PET l.1131–1133)");
  assert.equal(data.speedRate, 1.15, "a mage's pet runs at 1.15 (PET l.1112–1115)");
  assert.deepEqual(data.spells, [72898], "creature_template_spell 37994 index 0 (SpellMgr::LoadPetDefaultSpells SM l.2810–2845)");
  assert.deepEqual(data.passives, [32233, 61017, 35657, 35658, 35659, 35660], "NPC_WATER_ELEMENTAL_PERM's AddAura (PET l.1228–1236)");
  assert.deepEqual(data.autocastOff, []);
  const bolt = spellInfo(72898);
  assert.equal(bolt.cast.castTime, 2500);
  assert.equal(bolt.cast.range, 45);
  assert.equal(bolt.cast.dmgClass, 1, "SPELL_DAMAGE_CLASS_MAGIC (SIC l.1092–1096)");
  const summon = recordOf(70908)!;
  assert.deepEqual(summon.effects.map((e) => [e.effect, e.misc]), [[56, 37994]], "SPELL_EFFECT_SUMMON_PET (SIC l.1104–1109)");
});

test("the Water Elemental is out beside the Frost Mage: its sheet from pet_levelstats 37994 and spell_mage_pet_scaling (SS l.1240–1317, MAG l.260–302)", () => {
  const { world, me, pet } = frostMage();
  assert.equal(pet.kind, "pet");
  assert.equal(pet.name, "Water Elemental");
  assert.equal(pet.owner, me.id);
  assert.ok(dist(pet, me) < 5, "beside its owner (pet.ts summonPet)");
  const s = pet.sheet!, scaling = pet.ai.petScaling as Record<number, number[]>;
  for (const id of [32233, 61017, 35657, 35658, 35659, 35660]) assert.ok(s.auras.includes(id), `passive ${id}`);
  // The create stats plus 30 % of the owner's stamina (35657) and intellect (35658).
  assert.equal(scaling[35657]![0], pct(me.sheet!.stats[2]!, 30));
  assert.equal(scaling[35658]![0], pct(me.sheet!.stats[3]!, 30));
  assert.equal(s.stats[2], 118 + scaling[35657]![0]!);
  assert.equal(s.stats[3], 369 + scaling[35658]![0]!);
  // Guardian::UpdateMaxHealth with NPC_WATER_ELEMENTAL_PERM's 7.5 (SS l.1254–1256), the ICC buff's 30 % as TOTAL_PCT (iccBuff.ts);
  // UpdateMaxPower's 4.95 (SS l.1295–1298).
  assert.deepEqual(world.iccBuff, { alliance: 73828, horde: 73822 });
  assert.equal(s.maxHealth, Math.trunc(f(f(7561 + f((s.stats[2]! - 118) * 7.5)) * f(1.3))));
  assert.equal(pet.maxPower, Math.trunc(f(2908 + f((s.stats[3]! - 369) * 4.95))));
  assert.equal(pet.hp, pet.maxHp);
  assert.equal(pet.power, pet.maxPower);
  // 35657's MOD_DAMAGE_DONE (all spell schools): 33 % of the owner's frost spell power.
  assert.equal(s.spellPower, pct(Math.trunc(me.sheet!.spellPower), 33));
  assert.ok(s.spellPower > 0);
});

test("the Water Elemental casts Waterbolt at its victim from range, never in melee (PAI l.92–141, l.663–674)", () => {
  const { world, systems, me, dummy, pet } = frostMage(25);
  const start = { ...pet.pos };
  ownerAttacked(world, me, dummy, world.time);
  run(world, 15000, systems);
  const bolts = world.events.filter((e) => e.e === "spell" && e.unit === pet.id && e.spell === 72898).map((e) => e.t);
  assert.ok(bolts.length >= 4, `Waterbolt autocast: ${bolts}`);
  assert.ok(bolts.slice(1).every((t, i) => t - bolts[i]! >= 2500), `one 2.5 s cast after another: ${bolts}`);
  const hits = world.events.filter((e) => e.e === "damage" && e.source === pet.id && e.unit === dummy.id);
  assert.ok(hits.length >= 3 && hits.every((e) => e.e === "damage" && e.spell === 72898 && e.amount > 0), "Waterbolt's damage, and no swing");
  assert.ok(Math.hypot(pet.pos.x - start.x, pet.pos.y - start.y) < 1, "within Waterbolt's range it does not move (ChaseRange(0, 45))");
  assert.ok(dist(pet, dummy) > 20);
});

test("out of Waterbolt's range the Water Elemental closes to it and no further; without its mana it neither chases nor swings", () => {
  const { world, systems, me, dummy, pet } = frostMage(70);
  ownerAttacked(world, me, dummy, world.time);
  run(world, 10000, systems);
  const d = dist(pet, dummy);
  // MoveChase ChaseRange(0, 45): MaxRange 45, MaxTolerance 44.5 between the combat reaches (MotionMaster.cpp l.47).
  assert.ok(d <= 45 + pet.combatReach + dummy.combatReach + 0.01 && d > 40, `${d} yd from the dummy`);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === pet.id && e.spell === 72898 && e.amount > 0), "Waterbolt from range");
  assert.deepEqual(petMeleeReach(pet), { melee: true, combatRange: 45 });
  pet.power = 0;
  assert.deepEqual(petMeleeReach(pet), { melee: false, combatRange: 0 }, "no mana for Waterbolt: _canMeleeAttack false (PAI l.120–137)");
});

test("spell_mage_pet_scaling recalculates every 2 s on the Water Elemental (a Pet), not on the Mirror Images (guardians) (MAG l.316–349)", () => {
  const { world, systems, me, pet } = frostMage();
  const before = pet.sheet!.spellPower;
  // A higher spell power of the owner (his sheet is frozen: a new one).
  me.sheet = { ...me.sheet!, spellPower: me.sheet!.spellPower + 1000 };
  run(world, 2100, systems);
  assert.equal(pet.sheet!.spellPower, pct(Math.trunc(me.sheet!.spellPower), 33), "the recalculated 33 %");
  assert.ok(pet.sheet!.spellPower > before);

  // The Mirror Images of a Fire Mage: their scaling stays at the summon's.
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Wächter", cls: "mage", role: "ranged" }];
  const r = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "ranged", controlledClass: "mage" });
  const mage = r.world.units.find((u) => u.ai.controlled)!, dummy = r.world.units[0]!;
  mage.target = 0;
  mage.pos = { x: dummy.pos.x + 25, y: dummy.pos.y };
  mage.facing = Math.PI;
  const bar = barOf("mage:ranged");
  for (let i = 0; i < 30 && summonsOf(r.world, mage).length === 0; i++) {
    applyInputs(r.world, mage, bar, [{ kind: "action", n: bar.spells.indexOf(55342) + 1 }], []);
    run(r.world, 100, r.systems);
  }
  const images = summonsOf(r.world, mage);
  assert.equal(images.length, 3);
  const at = images.map((u) => u.sheet!.spellPower);
  mage.sheet = { ...mage.sheet!, spellPower: mage.sheet!.spellPower + 1000 };
  run(r.world, 4100, r.systems);
  assert.deepEqual(images.map((u) => u.sheet!.spellPower), at, "no periodic recalculation on a guardian");
});

test("Summon Water Elemental 31687 with the glyph: a dead pet is replaced, a living one is moved to the mage with full health and mana (MAG l.920–965, SE l.3371–3470)", () => {
  const { world, me, pet } = frostMage();
  const hit = spellScripts["spell_mage_summon_water_elemental"]!.effectHit![0]!;
  pet.hp = 1;
  pet.power = 10;
  pet.pos = { x: me.pos.x + 20, y: me.pos.y + 20 };
  hit(world, me, spellInfo(31687), 0, world.time);
  assert.equal(me.pet, pet.id, "the same Pet (OldSummon of the same entry)");
  assert.equal(pet.hp, pet.maxHp);
  assert.equal(pet.power, pet.maxPower);
  assert.ok(dist(pet, me) <= me.combatReach + pet.combatReach + 1e-3, "before the mage (GetClosePoint)");
  removePet(world, me, world.time);
  assert.equal(me.pet, undefined);
  hit(world, me, spellInfo(31687), 0, world.time);
  const fresh = world.units[me.pet!]!;
  assert.equal(fresh.ai.petKind, "waterElemental");
  assert.ok(fresh.alive && fresh.hp === fresh.maxHp);
  // The glyph's removal unsummons it (spell_mage_glyph_of_eternal_water, MAG l.395–415).
  auraScripts["spell_mage_glyph_of_eternal_water"]!.afterRemove![0]!(world, me, me.auras[0]!, "default", world.time);
  assert.equal(me.pet, undefined);
  assert.ok(!fresh.alive);
});
