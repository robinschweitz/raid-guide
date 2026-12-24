// The engine's units and spell records as the 3.3.5a client's target and range tests read them (S3c2 Task 2), from Wow.exe 12340 by
// reverse engineering (S3c2 Task 1, read 30 Nov 2026; the findings are in clientInput.ts's head). Engine side and pure.
// - The range test of a press (0x809610, called by 0x80cce0 at 0x80d6ad) and the buttons' range (IsActionInRange 0x5a9d50 → 0x5a94c0
//   → 0x809610): spellRange.ts canTarget and spellRange (0x7ff480), measured by 0x803850. Fed here by rangeSpellOf and rangeTargetOf.
// - The press's own mask (0x80c790's switch on EffectImplicitTargetA[0], kept at 0xd3f4e0) and its try at a unit (0x80bc80), which
//   differ from 0x809610's (Task 1 (a), (l)): clientMask and pressTargetFits.
// What the client's tests read and the engine does not build is an error naming the spell: TargetCreatureType, a minimum range, a
// range mod (SPELLMOD_RANGE: the client's 0x7fd970(record, 5); the server's is built, cast.ts inRange) [Fable, 30 Nov 2026].

import type { Unit, World } from "./types.ts";
import { formCreatureTypeOf, type SpellInfo } from "./spells/data.ts";
import { creatureOf } from "./spells/melee.ts";
import { summonCreatureOf, summonStateOf } from "./spells/summonData.ts";
import { spellRange, type RangeSpell, type RangeTarget, type RangeUnit } from "./spellRange.ts";
import { isAttackable } from "./units.ts";
import { charmerOf, isInPartyWith, isInRaidWith, isValidAssistTarget } from "./spells/friendly.ts";
import { inWorld } from "./world.ts";
import { isMoving } from "./spells/reach.ts";
import { applyModF, OP } from "./spells/mods.ts";

/** AttributesEx1–7 by index into SpellRecord.attributesEx (Spell.dbc fields 5–11). */
const ex = (spell: SpellInfo, n: number): number => spell.attributesEx[n - 1] ?? 0;
/** Attributes 0x200 SPELL_ATTR0_HELD_ITEM_ONLY (SharedDefines.h l.379): 0x80c790's item branch at 0x80c96f, not built. */
const HELD_ITEM_ONLY = 0x200;
/** SpellMissile.dbc Flags of the kits' trajectory spells (24 Dec 2026, tools/dump-dbc.ts): Typhoon 61384 has row 1263, Flags 1. */
const SPELL_MISSILE_FLAGS: Readonly<Record<number, number>> = { 61384: 1 };
/** AttributesEx1 0x80000 SPELL_ATTR1_EXCLUDE_CASTER (SharedDefines.h l.426): 0x80bc80's self test (0x80bda9–0x80bdc8). */
const EXCLUDE_CASTER = 0x80000;
/**
 * AttributesEx5 0x800 SPELL_ATTR5_IMPLIED_TARGETING (SharedDefines.h l.566, "client only"): the target of target, 0x7ffc40 (S6c2 Task 1),
 * which the press's range test, target choice and try call (clientInput.ts). Righteous Defense 31789 carries it.
 */
const IMPLIED_TARGETING = 0x800;
/** Whether the spell has SPELL_ATTR5_IMPLIED_TARGETING (record +0x24 & 0x800: 0x809730, 0x80c8b4, 0x80bd52). */
export const isImpliedTargeting = (spell: SpellInfo): boolean => (ex(spell, 5) & IMPLIED_TARGETING) !== 0;
/** AttributesEx6 0x200 SPELL_ATTR6_ALLOW_ON_CHARMED_TARGETS (SharedDefines.h l.601): 0x80bc80's last 0x100 branch (0x4f5f00). */
const ALLOW_ON_CHARMED = 0x200;

/**
 * EffectImplicitTargetA 1–3 as Spell.dbc has them (CastData.implicitTargetsA: before AzerothCore's corrections, with the effects that
 * have no Effect), which the client reads; a record without them is an error.
 */
function implicitTargetsA(spell: SpellInfo): readonly [number, number, number] {
  const a = spell.cast.implicitTargetsA;
  if (!a) throw new Error(`spell ${spell.id}: its record has no implicitTargetsA (Spell.dbc fields 86–88, tools/character-data.ts); the client's tests read them`);
  return a;
}

/**
 * The needed-target mask of a press: 0x80c790's switch (0x80c7c5, its table at 0x80cc44) on EffectImplicitTargetA[0] only (record
 * +0x158, read at 0x80c79f; the DBC's value), over the whole Targets word (+0x40, 0x80c7a5; 0x809610 keeps 16 bits). 1 clears 0x400;
 * 5 clears 0x8000; 6 and 53 add 0x80 (UNIT_ENEMY); 21 and 45 add 0x100 (UNIT_ALLY); 23 adds 0x800; 25, 63–71, 74 and 75 add 2 (UNIT); 26 adds 0x4000; 35 adds 8 (party); 57 and 61
 * add 4 (raid); 90 adds 0x10000; 16 keeps Targets (the unit path skipped: built for a ground spell only). Not built, each an error: 16 without Targets 0x40, 89 (Targets 0x40 cleared by an item), Targets
 * 0x2000 (a string, 0x80c84d) and Attributes HELD_ITEM_ONLY (0x80c96f, 0x80d771). AttributesEx5 IMPLIED_TARGETING is the callers'
 * (0x80c8b4 → 0x7ffc40, after this switch: clientInput.ts clientCastTarget, S6c2).
 */
export function clientMask(spell: SpellInfo): number {
  let mask = spell.cast.targets >>> 0;
  const a = implicitTargetsA(spell)[0];
  // 16 (0x80c80b): the mask stays Targets and a flag ([ebp−1]) skips the unit at 0x80c932 → 0x80cc3b, as a unit −1/−1 does. A ground spell
  // (Targets 0x40: Flamestrike 42926, 17 Dec 2026) never reaches the unit path (clientInput.ts clientCastTarget's DEST_LOCATION rule), so
  // there the flag changes nothing; without 0x40 the skipped unit (targeting mode) is not built.
  if (a === 0x10 && (mask & 0x40) === 0) throw new Error(`spell ${spell.id}: EffectImplicitTargetA[0] 16 without Targets 0x40 in the client's press (0x80c790: the unit skipped, 0x80c932) is not built`);
  // 0x59 (0x80c821–0x80c83c): the spell's SpellMissile row (0x65c290 on the store 0xad4934 by the record's +0x28c, Spell.dbc field 227
  // SpellMissileID); bit 1 of its Flags takes 0x40 off, and the press is sent at once with no point.
  if (a === 0x59) {
    const flags = SPELL_MISSILE_FLAGS[spell.id];
    if (flags === undefined) throw new Error(`spell ${spell.id}: its SpellMissile flags for EffectImplicitTargetA[0] 89 in the client's press (0x80c82d) are not read`);
    if (flags & 1) mask &= ~0x40;
  }
  if (a === 1) mask &= ~0x400;
  else if (a === 5) mask &= ~0x8000;
  else if (a === 6 || a === 0x35) mask |= 0x80;
  else if (a === 0x15 || a === 0x2d) mask |= 0x100;
  else if (a === 0x17) mask |= 0x800;
  else if (a === 0x19 || (a >= 0x3f && a <= 0x47) || a === 0x4a || a === 0x4b) mask |= 2;
  else if (a === 0x1a) mask |= 0x4000;
  else if (a === 0x23) mask |= 8;
  else if (a === 0x39 || a === 0x3d) mask |= 4;
  else if (a === 0x5a) mask |= 0x10000;
  if (mask & 0x2000) throw new Error(`spell ${spell.id}: Targets 0x2000 (TARGET_FLAG_STRING) in the client's press (0x80c790) is not built`);
  if (mask !== 0 && spell.attributes & HELD_ITEM_ONLY) throw new Error(`spell ${spell.id}: SPELL_ATTR0_HELD_ITEM_ONLY (0x80c790's item branch, 0x80d771) is not built`);
  return mask >>> 0;
}

/**
 * The record as RangeSpell for `caster`: Attributes, AttributesEx2 and Ex6, Targets, the three implicit targets (0x809610's loop), the
 * SpellRange row. The implicit targets are the DBC's (Heart Strike's third, 25, on an effect without an Effect, makes 0x809610 take any
 * unit).
 */
export function rangeSpellOf(spell: SpellInfo, caster: Unit): RangeSpell {
  const c = spell.cast;
  const range: RangeSpell = {
    attributes: spell.attributes, attributesEx2: ex(spell, 2), attributesEx6: ex(spell, 6), targets: c.targets, targetCreatureType: c.targetCreatureType ?? 0,
    implicitTargets: [...implicitTargetsA(spell)],
    // 0x7fd970(record, 5): feed the character's modified maximum to both client range checks.
    range: c.rangeIndex > 0 ? { minHostile: c.minRange ?? 0, minFriendly: c.minRangeFriendly ?? 0, maxHostile: applyModF(caster, spell, OP.RANGE, c.range), maxFriendly: applyModF(caster, spell, OP.RANGE, c.rangeFriendly), flags: c.rangeFlags } : undefined,
  };
  // 0x809610 tests TargetCreatureType (record +0x44) against the unit's type (0x71f300, rangeTargetOf; 17 Dec 2026: Repentance 20066's 118,
  // Turn Evil 10326's 36). Holy Wrath 48817's 36, its targets the caster's area, is never measured (its mask takes no unit).
  // SpellRange.dbc's minimum (fields 1–2) as the record holds it: 0x7ff480 reads the row's own minimum (spellRange.ts; no range mod touches it,
  // 0x7fd970(record, 5) feeds the maximum only). Intercept 20252's 8 yd (the warriors, 17 Dec 2026).
  return range;
}

/** A unit's position, combat reach and movement (MOVEMENTFLAG 0x100d: the engine's moving units) for 0x7ff480 and 0x803850. */
export function rangeUnitOf(unit: Unit): RangeUnit {
  return { x: unit.pos.x, y: unit.pos.y, z: unit.z ?? 0, combatReach: unit.combatReach, moving: isMoving(unit) };
}

/**
 * A unit as RangeTarget, seen by `caster`: health (0 when dead); no dynamic flags (AzerothCore sets UNIT_DYNFLAG_DEAD 0x20 only for
 * Feign Death, SpellAuraEffects.cpp l.3053 and l.3070, which is not built: S3c2 Task 1 Step 6); no unit flags (the engine's units have
 * none the tests read: 0x10000, 0x100, 0x200); the creature type of 0x71f300 (clientCreatureType); friendly = UnitCanAssist (0x7293d0; the engine's isValidAssistTarget,
 * AzerothCore's rule for the same raid), with and without the immunity flags alike; attackable = isAttackable (UnitCanAttack 0x729740);
 * in party (0x718ca0, read only for the mask 8: a run without subgroups throws there) and in raid (0x718d70).
 */
export function rangeTargetOf(world: World, caster: Unit, target: Unit): RangeTarget {
  const friendly = isValidAssistTarget(world, caster, target);
  return {
    ...rangeUnitOf(target), health: target.alive ? target.hp : 0, dynamicFlags: 0, unitFlags: 0, isPlayer: target.kind === "player",
    friendly, assistIgnoringImmune: friendly, attackable: isAttackable(world, target),
    // Read only for a spell with a TargetCreatureType (spellRange.ts targetFits).
    get creatureType() { return clientCreatureType(world, target); },
    get inParty() { return isInPartyWith(caster, target, world); },
    inRaid: isInRaidWith(caster, target),
  };
}

/** CREATURE_TYPE_HUMANOID: ChrRaces.dbc's CreatureType (field 8) of every playable race (1–8, 10, 11; read 17 Dec 2026). */
const RACE_CREATURE_TYPE = 7;
/**
 * The unit's creature type as the client reads it (0x71f300, decompiled 17 Dec 2026): its form's SpellShapeshiftForm creatureType (UNIT_FIELD_BYTES_2
 * byte 3, the entry's +0x10: DBC field 20) when at least 1; else a creature's cached template type (+0x964's +0x10: creature_template.type, the
 * engine's melee.ts creatureOf, a totem's or guardian's its summonCreatures row); else its race's ChrRaces type (+0x20: field 8). A player's form is its sheet's; a creature has none. As the
 * server's Unit::GetCreatureType (U l.11598–11611).
 */
export function clientCreatureType(world: World, unit: Unit): number {
  const form = unit.sheet?.form ?? 0;
  if (form) { const type = formCreatureTypeOf(form); if (type >= 1) return type; }
  if (unit.kind === "player") return RACE_CREATURE_TYPE;
  const summon = summonStateOf(unit);
  return summon ? summonCreatureOf(summon.entry).type : creatureOf(world, unit).type;
}

/** 0x803850 at the range 0x7ff480 gives: in, too far (its flag set: 0x61) or too close (0x80). Inclusive at both ends. */
function reach(world: World, caster: Unit, spell: SpellInfo, target: Unit): "fits" | "far" | "close" {
  const t = rangeTargetOf(world, caster, target);
  const { min, max } = spellRange(rangeSpellOf(spell, caster), rangeUnitOf(caster), t);
  const c = rangeUnitOf(caster);
  const d2 = (t.x - c.x) ** 2 + (t.y - c.y) ** 2 + (t.z - c.z) ** 2;
  return d2 < min * min ? "close" : d2 > max * max ? "far" : "fits";
}

/**
 * 0x80bc80, the press's try at a unit with the mask `mask` (clientMask), for a unit (OBJECT_FIELD_TYPE has TYPE_UNIT 0x8):
 * - no: the caster itself with SPELL_ATTR1_EXCLUDE_CASTER (0x80bda9–0x80bdc8); UNIT_FLAG 0x10000 without ATTR6 0x1000000 (0x80bddd,
 *   0x80bde6; the engine's units have no unit flags); a TargetCreatureType (the record's +0x44) without the unit's; dead (health +0x48 below 1)
 *   without UNIT_DYNFLAG_DEAD (+0x124), the mask 0x8600 or AttributesEx2 0x1, or alive with the mask 0x400 (0x80be2f–0x80be78, silent);
 * - then, in its order: 8 a party member it assists (0x718ca0 at 0x80be8e, 0x7293d0); 4 a raid member it assists (0x718d70 at
 *   0x80beed); 0x100 one it assists (0x7293d0 at 0x80bf38, with AttributesEx6 >> 3 & 1); 0x80 one it can attack (0x729740 at 0x80bf64); 2 any without UNIT_FLAG 0x100 (or
 *   with AttributesEx3 0x10000000 or Ex5 0x200000); 0x8000 a dead friendly player; 0x200 a dead player it does not assist; 0x10000 a
 *   creature of type 12 (none); 0x100 with AttributesEx6 0x200, a unit that charms another and that it cannot attack (0x4f5f00 at 0x80c122);
 * - a unit that fits is measured (0x803850 at 0x80c2b1): out of range the client shows 0x61 or 0x80 through 0x808200 (0x80c2bc–0x80c2de).
 * "fits", "far", "close" or "no".
 */
export function pressTargetFits(world: World, caster: Unit, spell: SpellInfo, mask: number, target: Unit): "fits" | "far" | "close" | "no" {
  rangeSpellOf(spell, caster);
  if (target === caster && ex(spell, 1) & EXCLUDE_CASTER) return "no";
  // TargetCreatureType (record +0x44; 0x71f300's type, as 0x809610's): another type does not fit, silently (Hex 51514 at an undead boss).
  const types = spell.cast.targetCreatureType ?? 0;
  if (types !== 0) { const type = clientCreatureType(world, target); if (type === 0 || (types & (1 << (type - 1))) === 0) return "no"; }
  const dead = !target.alive;
  if (dead ? (mask & 0x8600) === 0 && (ex(spell, 2) & 1) === 0 : (mask & 0x400) !== 0) return "no";
  const assists = () => isValidAssistTarget(world, caster, target);
  const player = target.kind === "player";
  const fits = (mask & 8 && isInPartyWith(caster, target, world) && assists())
    || (mask & 4 && isInRaidWith(caster, target) && assists())
    || (mask & 0x100 && assists())
    || (mask & 0x80 && isAttackable(world, target))
    || (mask & 2)
    || (mask & 0x8000 && dead && player && assists())
    || (mask & 0x200 && dead && player && !assists());
  if (!fits) {
    // 0x100 with AttributesEx6 0x200 (0x80c104–0x80c166): 0x4f5f00 (ECX the unit, at 0x80c122) is true when the unit's UNIT_FIELD_CHARM
    // (descriptor +0x18/+0x1c, the unit it charms) is set; then a unit the caster cannot attack (0x729740 at 0x80c136) fits. The engine's
    // charms are a boss module's on raid players (friendly.ts charmerOf): the unit charms when it is one's charmer.
    if (mask & 0x100 && ex(spell, 6) & ALLOW_ON_CHARMED && inWorld(world).some((u) => charmerOf(world, u) === target.id) && !isAttackable(world, target))
      return reach(world, caster, spell, target);
    return "no";
  }
  return reach(world, caster, spell, target);
}

/**
 * 0x7ffc40, SPELL_ATTR5_IMPLIED_TARGETING's unit (S6c2 Task 1; ECX the unit, EBX the needed-target mask, the stack argument the caster):
 * - a mask with 0x10c (ally, party, raid; 0x7ffc44): a unit the caster can attack (UnitCanAttack 0x729740 at 0x7ffc5a: isAttackable)
 *   gives way to its UNIT_FIELD_TARGET (+0xd0 → +0x30, looked up by 0x4d4db0 at 0x7ffc81), if the caster assists that one (0x7293d0 at
 *   0x7ffcae: isValidAssistTarget) and it passes the mask: 8 a party member (0x718ca0 at 0x7ffcbf), 4 a raid member (0x718d70 at
 *   0x7ffcd4), or 0x100 (0x7ffcdd); else null (0x7ffce5). A unit it cannot attack stays (0x7ffd56);
 * - a mask with 0x80 and none of 0x10c (0x7ffced): a unit the caster assists (0x7293d0 at 0x7ffd11) gives way to its target if the caster
 *   can attack that one (0x729740 at 0x7ffd45), else null (0x7ffd4e); a unit it does not assist stays;
 * - any other mask: the unit.
 * UNIT_FIELD_TARGET is the engine's Unit.target: a creature's victim (creature.ts updateVictim, combat.ts taunt), a player's selection.
 * A target the world does not hold is an error (the client's lookup gives 0 for an object it does not know; the engine knows all).
 * The record gives 0x7293d0 its AttributesEx6 >> 3 & 1 (0x7ffc8f–0x7ffc97), the immunity flags, which the engine's isValidAssistTarget
 * does not tell apart (as rangeTargetOf's assistIgnoringImmune).
 */
export function impliedTarget(world: World, caster: Unit, _spell: SpellInfo, mask: number, unit: Unit): Unit | null {
  const targetOf = (u: Unit): Unit | null => {
    if (u.target === null) return null;
    const t = world.units[u.target];
    if (!t) throw new Error(`${u.name}'s target ${u.target} is not in the world (0x7ffc40's lookup 0x4d4db0)`);
    return t;
  };
  if (mask & 0x10c) {
    if (!isAttackable(world, unit)) return unit;
    const t = targetOf(unit);
    if (!t || !isValidAssistTarget(world, caster, t)) return null;
    if ((mask & 8 && isInPartyWith(caster, t, world)) || (mask & 4 && isInRaidWith(caster, t)) || mask & 0x100) return t;
    return null;
  }
  if (mask & 0x80) {
    if (!isValidAssistTarget(world, caster, unit)) return unit;
    const t = targetOf(unit);
    return t && isAttackable(world, t) ? t : null;
  }
  return unit;
}
