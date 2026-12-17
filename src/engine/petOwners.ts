// Each pet unit's owner unit, for the readers that have no world (mods.ts spellModsOf: a pet's spell mods are its owner's,
// Unit::GetSpellModOwner U l.12636–12650). A totem's likewise (totems.ts, 17 Dec 2026: GetSpellModOwner returns a totem's owner player too). The world stays plain data (types.ts head): this WeakMap sits beside it, filled by
// pet.ts summonPet and rebuilt by relinkPets for every structuredClone of a world (world.ts snapshot and restore).
import type { Unit, World } from "./types.ts";

const owners = new WeakMap<Unit, Unit>();

export const registerPetOwner = (pet: Unit, owner: Unit): void => { owners.set(pet, owner); };

/** The registered owner of a pet unit; an error for a pet that was never registered (a world cloned without relinkPets). */
export function registeredOwner(pet: Unit): Unit {
  const owner = owners.get(pet);
  if (!owner) throw new Error(`${pet.name}: a pet without a registered owner (pet.ts summonPet; a cloned world needs relinkPets)`);
  return owner;
}

/** After a structuredClone of a world: register its pets' and totems' owners again (the clone's units are new objects). */
export function relinkPets(world: World): World {
  for (const unit of world.units) if ((unit.kind === "pet" || unit.kind === "totem") && unit.owner !== undefined) owners.set(unit, world.units[unit.owner]!);
  return world;
}
