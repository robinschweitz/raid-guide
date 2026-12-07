// S8a2 Task 2: the pet unit (kind "pet", owner), GetSpellModOwner (U l.12636–12650), RemovePet at the owner's death (P l.1103),
// raidUnits (players and their pets), the follow spot (SpellEffects.cpp l.5514–5516; PetDefines.h l.206–207) and speed (PET l.1112–1115).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ownerOf, petOf, spellModOwner, raidUnits, controlledByPlayer } from "../src/engine/pet.ts";
import { kill } from "../src/engine/combat.ts";
import { inWorld, restore, snapshot } from "../src/engine/world.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { hunterLab } from "./hunter-helpers.ts";

test("the wolf: a pet of Ocnan's, beside him, his group", () => {
  const l = hunterLab(() => null, { pet: true });
  const wolf = l.pet!;
  assert.equal(wolf.kind, "pet");
  assert.equal(ownerOf(l.world, wolf), l.hunter);
  assert.equal(petOf(l.world, l.hunter), wolf);
  assert.equal(spellModOwner(l.world, wolf), l.hunter);
  assert.equal(spellModOwner(l.world, l.hunter), l.hunter);
  assert.equal(spellModOwner(l.world, l.dummy), null);
  assert.equal(controlledByPlayer(l.world, wolf), true);
  assert.equal(controlledByPlayer(l.world, l.dummy), false);
  assert.equal(wolf.group, l.hunter.group);
  assert.deepEqual(raidUnits(l.world).map((u) => u.id), [l.hunter.id, wolf.id]);
  // GetClosePoint(1.5, PET_FOLLOW_DIST 2, π/2) from a hunter at the origin facing 0: 2 + 1.5 + 1.5 yd to his left.
  assert.ok(Math.abs(wolf.pos.x) < 1e-6);
  assert.ok(Math.abs(wolf.pos.y - 5) < 1e-6);
  assert.equal(wolf.runSpeed, Math.fround(Math.fround(1.15) * 7));
  assert.equal(wolf.hp, wolf.maxHp);
});

test("a pet's spell mods are its owner's (GetSpellModOwner), after a snapshot too", () => {
  const l = hunterLab(() => null, { pet: true });
  // Aimed Shot's cost under Ocnan's COST mods: the wolf reads the same mods.
  const aimed = spellInfo(49050);
  const own = applyModF(l.hunter, aimed, OP.COST, 1000);
  assert.notEqual(own, 1000);
  assert.equal(applyModF(l.pet!, aimed, OP.COST, 1000), own);
  const copy = restore(snapshot(l.world));
  assert.equal(applyModF(copy.units[l.pet!.id]!, aimed, OP.COST, 1000), own);
  // A pet unit never registered (a clone without relinkPets) is an error, not a pet without mods.
  const stray = structuredClone(l.pet!);
  assert.throws(() => applyModF(stray, aimed, OP.COST, 1000), /registered owner/);
});

test("the owner's death removes the pet (P l.1103): it leaves the world", () => {
  const l = hunterLab(() => null, { pet: true });
  kill(l.world, l.hunter);
  assert.equal(petOf(l.world, l.hunter), null);
  assert.equal(l.pet!.alive, false);
  assert.ok(!inWorld(l.world).includes(l.pet!));
});

test("no pet without the option: the S8a1 labs are unchanged", () => {
  const l = hunterLab();
  assert.equal(l.pet, null);
  assert.equal(petOf(l.world, l.hunter), null);
});
