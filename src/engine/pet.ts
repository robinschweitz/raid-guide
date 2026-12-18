// The pet unit (S8a2): a Guardian of a player, a full unit of the world (its sheet, auras, CasterState, swing timer). `PetDef` is the data
// per pet kind: the hunter's wolf, the warlock's felhunter and the Frost Mage's Water Elemental. The guardians (the Shadowfiend first) are pet units too, made by guardians.ts
// from their creature rows (17 Dec 2026).
import type { Unit, World } from "./types.ts";
import { addUnit, BASE_RUN_SPEED, despawn, inWorld } from "./world.ts";
import { petDataOf } from "./spells/data.ts";
import { petSheet } from "./character/petSheet.ts";
import { registerPetOwner } from "./petOwners.ts";
import { castHooks } from "./spells/hooks.ts";
import { reselectVictim } from "./combat.ts";

/**
 * A pet kind: its data name (characters.json `pets`), its name, and its follow spot: PET_FOLLOW_DIST 2 yd and PET_FOLLOW_ANGLE π/2
 * (PetDefines.h l.206–207; a Minion's m_followAngle), beyond both units' combat reaches (WorldObject::GetNearPoint2D OBJ l.2722–2761).
 */
export interface PetDef { data: string; name: string; followDist: number; followAngle: number }
export const PETS: Readonly<Record<string, PetDef>> = {
  wolf: { data: "wolf", name: "Wolf", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  // The Beast Mastery Hunter's wolf: the 20-point talent link (specs.ts PET_KINDS).
  "wolf-beast-mastery": { data: "wolf-beast-mastery", name: "Wolf", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  felhunter: { data: "felhunter", name: "Felhunter", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  // The Unholy Death Knight's Risen Ghoul 26125 with Master of Ghouls (petSummon.ts). Its name: ObjectMgr::GeneratePetNameLocale's random
  // pick of pet_name_generation (P l.9218–9224) is not drawn; the creature's own name [I].
  ghoul: { data: "ghoul", name: "Risen Ghoul", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  // The Frost Mage's glyphed Water Elemental (creature 37994, a SUMMON_PET: specs.ts PET_KINDS waterElemental; 17 Dec 2026).
  waterElemental: { data: "waterElemental", name: "Water Elemental", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  felguard: { data: "felguard", name: "Felguard", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
  imp: { data: "imp", name: "Imp", followDist: 2, followAngle: Math.fround(Math.PI / 2) },
};

/** Unit::GetOwner: the unit whose pet this is, or null. */
export const ownerOf = (world: World, unit: Unit): Unit | null => (unit.owner === undefined ? null : world.units[unit.owner] ?? null);
/** Player::GetPet: the owner's live pet, or null. */
export const petOf = (world: World, owner: Unit): Unit | null => {
  const pet = owner.pet === undefined ? null : world.units[owner.pet] ?? null;
  return pet && pet.alive ? pet : null;
};
/** Unit::GetSpellModOwner (U l.12636–12650): a player is its own; a pet's is its owner player; any other unit has none. */
export const spellModOwner = (world: World, unit: Unit): Unit | null => {
  if (unit.kind === "player") return unit;
  if (unit.kind !== "pet") return null;
  const owner = ownerOf(world, unit);
  return owner?.kind === "player" ? owner : null;
};
/** Unit::IsControlledByPlayer: a player, or a pet a player owns (m_ControlledByPlayer, set in Pet::Create for a player's pet). */
export const controlledByPlayer = (world: World, unit: Unit): boolean => unit.kind === "player" || (unit.kind === "pet" && ownerOf(world, unit)?.kind === "player");
/**
 * The raid's units: its players and their pets in the world, in world order. A pet is in its owner's party and subgroup
 * (Unit::IsInPartyWith / IsInRaidWith read GetCharmerOrOwnerOrSelf, U l.14735–14779).
 */
export const raidUnits = (world: World): Unit[] => inWorld(world).filter((u) => u.kind === "player" || (u.kind === "pet" && ownerOf(world, u)?.kind === "player"));
/**
 * Unit::m_Controlled of a player as the engine holds it (Unit::SetMinion U l.7614): his pet and his guardians (guardians.ts, Unit.ai.guardian)
 * in the world, alive or not, in world order [I: a std::set of pointers]. His totems are minions there too; they are left out here: no
 * reader of this list (OwnerAttacked, DoZoneInCombat) was built for them.
 */
export const controlledOf = (world: World, owner: Unit): Unit[] =>
  inWorld(world).filter((u) => u.owner === owner.id && u.kind === "pet" && (u.id === owner.pet || u.ai.guardian !== undefined));

/**
 * CreatureAI::DoZoneInCombat's walk (CAI l.142–161): each living player of the map (IsValidCombatTarget), then the units it controls
 * (m_Controlled: its live pet and guardians, controlledOf), in world order. `keep` filters the players (a module's own conditions); a kept
 * player's pet and guardians follow it.
 */
export function zoneUnits(world: World, keep: (player: Unit) => boolean = () => true): Unit[] {
  const out: Unit[] = [];
  for (const u of inWorld(world)) {
    if (u.kind !== "player" || !u.alive || !keep(u)) continue;
    out.push(u);
    for (const c of controlledOf(world, u)) if (c.alive) out.push(c);
  }
  return out;
}

/**
 * Pet::Create and InitStatsForLevel (PET l.1069–1215), placed as Spell::EffectSummonPet places it (SpellEffects.cpp l.5514–5516;
 * Pet::LoadPetFromDB PET l.279): GetClosePoint(pet's combat reach, PET_FOLLOW_DIST, the follow angle) from the owner's facing; its sheet,
 * full health, the owner's subgroup; run speed rate 1.15 (PET l.1112–1115: SetSpeed(MOVE_RUN, 1.15f), times baseMoveSpeed).
 */
export function summonPet(world: World, owner: Unit, kind: string, _at: number, at?: { x: number; y: number }): Unit {
  const def = PETS[kind];
  if (!def) throw new Error(`pet kind ${kind}: not built`);
  if (owner.kind !== "player") throw new Error(`${owner.name}: only a player's pet is built`);
  if (petOf(world, owner)) throw new Error(`${owner.name} has a pet already`);
  const data = petDataOf(def.data);
  const angle = owner.facing + def.followAngle;
  const dist = def.followDist + data.combatReach + owner.combatReach;
  // `at`: a place its summon chose (Spell::EffectSummonPet's GetClosePoint, petSummon.ts).
  const pos = at ?? { x: owner.pos.x + Math.cos(angle) * dist, y: owner.pos.y + Math.sin(angle) * dist };
  const pet = addUnit(world, {
    kind: "pet", name: def.name, level: owner.level, pos, facing: owner.facing, maxHp: 1, combatReach: data.combatReach,
    runSpeed: Math.fround(Math.fround(data.speedRate) * BASE_RUN_SPEED),
    ...(owner.group !== undefined ? { group: owner.group } : {}),
    ...(owner.z !== undefined ? { z: owner.z } : {}),
  });
  pet.owner = owner.id;
  pet.ai.petKind = kind;
  owner.pet = pet.id;
  registerPetOwner(pet, owner);
  pet.sheet = petSheet(world, pet, owner);
  pet.maxHp = pet.hp = pet.sheet.maxHealth;
  return pet;
}

/**
 * Player::RemovePet at the owner's death (Player::setDeathState P l.1103, before Unit::setDeathState): the pet's CombatStop (P l.9378; it
 * leaves the threat lists, as kill's CombatStop does), then AddObjectToRemoveList (P l.9398): it leaves the world, its casts and auras with
 * it (Unit::CleanupBeforeRemoveFromMap: InterruptNonMeleeSpells, RemoveAllAuras).
 */
export function removePet(world: World, owner: Unit, at: number): void {
  const pet = owner.pet === undefined ? undefined : world.units[owner.pet];
  delete owner.pet;
  if (!pet || !world.present.includes(pet.id)) return;
  castHooks.cancel?.(world, pet, at);
  for (const other of inWorld(world)) {
    if (other.threat[pet.id] === undefined) continue;
    delete other.threat[pet.id];
    if (other.threatVictim === pet.id && other.alive) reselectVictim(world, other);
  }
  pet.hp = 0;
  pet.move = { kind: "none" };
  pet.target = null;
  despawn(world, pet);
}
