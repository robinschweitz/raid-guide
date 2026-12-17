// The hunter's traps (17 Dec 2026, the Marksmanship Hunter's full bar): a summoned GAMEOBJECT_TYPE_TRAP 6 object of its owner
// (Spell::EffectSummonObject SE l.4787–4861, cast.ts summonObject) and GameObject::Update's trap part (GO l.556–1000):
// - placed at TARGET_DEST_CASTER_FRONT 47 (Spell::SelectImplicitCasterDestTargets S l.1735–1772): the effect's radius (CalcRadius, with
//   SPELLMOD_RADIUS), at least the caster's combat reach, straight before the caster (MovePositionToFirstCollision: the flat training
//   ground has nothing to collide with);
// - GO_NOT_READY → GO_READY at its first update, armed then, or startDelay s later while its owner is in combat (l.562–575: m_cooldownTime);
// - GO_READY (l.753–833): past m_cooldownTime, the nearest unit that TrapTargetCheck takes (GO l.48–72): GetDistance (exact 3D distance less
//   the object's size DEFAULT_WORLD_OBJECT_SIZE × its template size 1 and the unit's object size, its combat reach, ObjectDefines.h l.44,
//   O l.1304–1308, O l.2904–2907) below diameter × 0.5, WorldObjectSpellTargetCheck's TARGET_CHECK_ENEMY for the trap's spell (a negative
//   spell; GO l.437) validated as the owner (WorldObject::IsValidAttackTarget O l.4022–4023: isEnemyOf; CheckTarget's creature type),
//   alive, not a totem, in line of sight (flat ground: always); WorldObjectLastSearcher with the range shrinking to each match keeps the
//   nearest, the first visited of equals (unit id order here [I]); a match → GO_ACTIVATED (SetLootState with the unit);
// - GO_ACTIVATED (l.836–914): the trap's spell cast at that unit with the owner as original caster (l.892–897); trap type 1 →
//   GO_JUST_DEACTIVATED, whose update deletes the summoned object (l.920–1000: Delete for an owned object);
// - its respawn timer, the summoning spell's duration in whole seconds (SE l.4851–4852), ends it at GO_READY's first check (l.681–740:
//   not spawned by default → GO_JUST_DEACTIVATED).
// The cast is the object's (cast.ts castFromObject, 17 Dec 2026): Spell's unit caster for a GameObject caster is the original caster
// (GetUnitCasterForEffectHandlers S l.8496–8502; the hit roll from m_originalCaster, S l.2461), so damage bonuses, hit, auras, threat and the
// dynamic objects are the hunter's, while the object's place is the cast's source and destination (TARGET_SRC_CASTER, TARGET_DEST_CASTER,
// CheckDst) and its effect values have no unit caster (CalcValue SI l.415). Built: the trap's unit alone (Freezing Trap Effect 14309,
// Immolation Trap 49054), Explosive Trap Effect 49065 (its damage at the enemies around the object, 22/15, and its burning ground at 28),
// Frost Trap 63487 (its two triggers: 67035 at the unit, Frost Trap Aura 13810's ice slick at the object's place, a persistent area of three
// effects, area.ts).
// Our own timing [I]: each object updates once per world step (the server's map update), its first update the step after the summon.

import type { Unit, World } from "../types.ts";
import { inWorld } from "../world.ts";
import { dist3 } from "../geometry.ts";
import { isEnemyOf } from "./friendly.ts";
import { recordOf, spellInfo, trapObjectOf, type EffectData, type SpellInfo } from "./data.ts";
import { applyModF, OP } from "./mods.ts";
import { inCombatAt } from "./runes.ts";

/** GAMEOBJECT_TYPE_TRAP (SharedDefines.h). */
export const GAMEOBJECT_TYPE_TRAP = 6;
/** TARGET_DEST_CASTER_FRONT (SharedDefines.h). */
export const DEST_CASTER_FRONT = 47;
/** DEFAULT_WORLD_OBJECT_SIZE (ObjectDefines.h l.44), the object's size (its template size is 1 for the hunter's traps, gameobject_template, read 17 Dec 2026). */
const OBJECT_SIZE = 0.388999998569489;

const f = Math.fround;

/** A trap object's update state (GameObject's m_lootState, m_cooldownTime, m_respawnTime, _lootStateUnitGUID). */
export interface TrapState { next: number; armedAt: number | null; until: number; target: number | null }

/**
 * The trap object's template checked at enable for the summoning spell (cast.ts checkEffects): a GAMEOBJECT_TYPE_TRAP of trap type 1 with a
 * diameter and an exported spell, which it returns; the spell's shape is cast.ts objectShape's (checkObjectCastable).
 */
export function checkTrap(spell: SpellInfo, e: EffectData): number {
  const trap = trapObjectOf(e.misc);
  if (trap.type !== GAMEOBJECT_TYPE_TRAP) throw new Error(`spell ${spell.id}: gameobject ${e.misc} of type ${trap.type} at TARGET_DEST_CASTER_FRONT is not built`);
  if (trap.trapType !== 1) throw new Error(`spell ${spell.id}: trap ${e.misc} of trap type ${trap.trapType} (GO l.880–914) is not built`);
  if (!trap.diameter) throw new Error(`spell ${spell.id}: trap ${e.misc} without a diameter (GO l.785–795) is not built`);
  if (!recordOf(trap.spell)) throw new Error(`spell ${spell.id}: trap ${e.misc}'s spell ${trap.spell} is not exported`);
  return trap.spell;
}

/** SelectImplicitCasterDestTargets' TARGET_DEST_CASTER_FRONT (S l.1735–1772): the point before the caster. */
export function casterFrontPoint(caster: Unit, spell: SpellInfo, e: EffectData): { x: number; y: number } {
  let dist = applyModF(caster, spell, OP.RADIUS, e.radius);
  if (dist < caster.combatReach) dist = caster.combatReach;
  return { x: f(caster.pos.x + dist * Math.cos(caster.facing)), y: f(caster.pos.y + dist * Math.sin(caster.facing)) };
}

/** The trap's state at its summon: its first update a step on, its respawn timer the summoning spell's duration. */
export function trapStateAt(world: World, spell: SpellInfo, at: number): TrapState {
  const duration = spell.cast.duration;
  if (!(duration > 0)) throw new Error(`spell ${spell.id}: a trap without a duration (SetRespawnTime(0), SE l.4851–4852) is not built`);
  return { next: at + world.step, armedAt: null, until: at + duration, target: null };
}

type Owned = NonNullable<Unit["objects"]>[number];

/**
 * One GameObject::Update of a trap (GO l.556–1000). Returns "gone" when the object leaves the world (the caller removes it, cast.ts
 * removeObject), else nothing; `cast` casts the trap's spell at its unit for the owner.
 */
export function updateTrap(world: World, owner: Unit, object: Owned, at: number, cast: (target: Unit, spell: number) => void): "gone" | void {
  const trap = object.trap!;
  trap.next = at + world.step;
  const t = trapObjectOf(object.entry);
  // GO_ACTIVATED (l.880–914): the spell at the unit found, then trap type 1's GO_JUST_DEACTIVATED and its delete.
  if (trap.target !== null) {
    const target = world.units[trap.target];
    if (target) cast(target, t.spell);
    return "gone";
  }
  // GO_NOT_READY (l.562–575): armed at once, or startDelay s on while the owner is in combat; then GO_READY in the same update (l.677).
  if (trap.armedAt === null) trap.armedAt = inCombatAt(world, at) ? at + t.startDelay * 1000 : at;
  // GO_READY's respawn timer first (l.681–740).
  if (at >= trap.until) return "gone";
  if (at < trap.armedAt) return;
  const spell = spellInfo(t.spell);
  let range = f(t.diameter * 0.5);
  let found: Unit | null = null;
  for (const u of inWorld(world)) {
    if (!u.alive || u === owner || !isEnemyOf(world, owner, u)) continue;
    const d = f(dist3(object.pos, object.z, u.pos, u.z) - OBJECT_SIZE - u.combatReach);
    const dist = d > 0 ? d : 0;
    if (dist >= range) continue;
    if (!checkCreatureType(world, spell, u)) continue;
    range = dist;
    found = u;
  }
  if (found) trap.target = found.id;
}

/** SpellInfo::CheckTarget's creature type (SI l.1819–1825), set by cast.ts (it sits above this module). */
let checkCreatureType: (world: World, spell: SpellInfo, u: Unit) => boolean = () => { throw new Error("traps.ts: cast.ts has not set the creature type check"); };
export function setTrapTargetCheck(check: (world: World, spell: SpellInfo, u: Unit) => boolean): void { checkCreatureType = check; }
