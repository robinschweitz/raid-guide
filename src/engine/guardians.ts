// The guardians of the kits (17 Dec 2026), the "guardian" layer of the generic summons (summons.ts): AzerothCore's Guardian
// (TemporarySummon.cpp "TS" below, l.357–460) made by Spell::SummonGuardian (SpellEffects.cpp "SE", l.6291–6436), its stats from
// Guardian::InitStatsForLevel (Pet.cpp "PET", l.1069–1470; character/guardianKinds.ts holds its entry's part) and its AI. Built: the
// Shadowfiend 34433 (19668), Force of Nature 33831's treants (1964) and Feral Spirit 51533's wolves (29264: their Spirit Wolf Leap's JUMP_DEST
// is spells/jump.ts, their scripts scripts/shaman.ts). A guardian is a "pet" unit of the runner (pet.ts: a Guardian of a player, its sheet, auras and swing timer), with
// `ai.guardian` set; it is never its owner's Player::GetPet (Unit.pet stays unset: ObjectAccessor::GetPet finds only HighGuid::Pet objects).
//
// What this layer does:
// - Spell::EffectSummonType's guardian cases (SE l.2479–2527, l.2632–2637): the number of units (the properties' list of `damage` counts,
//   l.2484–2507), the category PET's RemoveAllMinionsByEntry first (l.2633–2635);
// - Spell::SummonGuardian (SE l.6291–6436): the caster's level (l.6305; a player's), the duration with SPELLMOD_DURATION (l.6374–6377), each
//   unit at the destination for one, at GetRandomPoint(dest, 5) for more (l.6391–6404, Object.cpp l.1567–1586), the follow angle of several
//   (l.6417–6418: the absolute angle from the caster to the place, which MoveFollow then reads relative to his facing), MoveFollow(caster,
//   PET_FOLLOW_DIST, the angle) (l.6423–6428);
// - Map::SummonCreature (Object.cpp "O" l.2253–2360) and Guardian::InitStats (TS l.433–446): InitStatsForLevel, then the charm spells of a
//   controllable guardian (CharmInfo::InitCharmCreateSpells, CharmInfo.cpp l.98–143), REACT_AGGRESSIVE; Unit::SetMinion (Unit.cpp "U"
//   l.7604–7676): a guardian pet (category PET, Unit::IsGuardianPet) of another entry replaces the owner's old one (l.7623–7645);
// - the timer (summons.ts: TEMPSUMMON_TIMED_DESPAWN), its death (TempSummon::Update TS l.70–74: a dead summon unsummons) and its owner's
//   death or absence (Unit::setDeathState's RemoveAllControlled(true), U l.11203–11204 → l.8007–8040: a player's guardians unsummon; one
//   step after the death [I]: the layer's update).
// Its AI is petAI.ts's (PetAI for a controllable guardian: PetAI::Permissible PAI l.32–42 by UNIT_MASK_CONTROLLABLE_GUARDIAN, TS l.427–431,
// when its template has no ScriptName or AIName; CreatureAISelector.cpp l.78–89 tries the script first), aggressive (TS l.445).
// Not built (errors): a guardian of a non-player, a level other than the export's, an owner with a Pet when a guardian pet comes (Pet::Remove,
// U l.7629–7632), a destination other than TARGET_DEST_TARGET_ENEMY 53, the cast's ground point (8) and TARGET_DEST_CASTER_FRONT 47, a
// guardian with a creature script or AI name, an orc owner's racial cast on it (the Feral Spirit's Command 65223), and (at the kit check,
// summonHooks.check) one whose autocasts are not built.

import type { Unit, World } from "./types.ts";
import type { Point } from "./geometry.ts";
import { BASE_RUN_SPEED } from "./world.ts";
import { controlledOf } from "./pet.ts";
import { makeSummonUnit, placeAtCaster, registerSummonKind, summonsOf, unsummon } from "./summons.ts";
import { CASTER_DEST_TARGETS, DEST_CASTER_FRONT_SUMMON, DEST_CASTER_RANDOM, DEST_DEST, DEST_DEST_RANDOM, DEST_TARGET_ENEMY, UNIT_DEST_AREA_ENTRY, SUMMON_ROWS_LEVEL, summonCreatureOf, summonHooks, summonKindOf, summonPropertiesOf, summonStateOf, SUMMON_CATEGORY, SUMMON_TYPE, type SummonPropertiesData } from "./spells/summonData.ts";
import { petDataHooks, recordOf, spellInfo, type EffectData, type PetData, type SpellInfo } from "./spells/data.ts";
import { effectValue } from "./spells/damage.ts";
import { checkCastable, takesUnitTarget } from "./spells/cast.ts";
import { autocastSpellsOf } from "./petAI.ts";
import { applyAura } from "./spells/auras.ts";
import { casterFrontPoint } from "./spells/traps.ts";
import { petSheet } from "./character/petSheet.ts";
import { guardianKindOf } from "./character/guardianKinds.ts";
import { enablePet } from "./spells/runner.ts";
import { follow } from "./movement.ts";
import { next, unitRng } from "./rng.ts";
import { guardianScripts } from "./guardianScripts.ts";
// The guardian creature scripts register themselves (guardianScripts.ts).
import "./mirrorImage.ts";
import "./ghouls.ts";
import "./gargoyle.ts";
// SPELL_EFFECT_SUMMON_PET (Master of Ghouls' pet ghoul) fills its summonHooks slot.
import "./petSummon.ts";
import { applyModF, OP } from "./spells/mods.ts";
import type { Rng } from "./rng.ts";

const f = Math.fround;

/** A guardian's own state (Unit.ai.guardian): its entry, the summoning properties' category, its follow angle (Minion::m_followAngle). */
/**
 * `noGlobalCooldown`: a guardian of neither SUMMON_TYPE_PET nor SUMMON_CATEGORY_PET has no CharmInfo (Guardian::Guardian TS l.424–432), so its
 * casts neither check nor start a global cooldown (Spell::HasGlobalCooldown S l.9249–9262, TriggerGlobalCooldown l.9306–9310; damage.ts gcdOf).
 */
export interface GuardianState { entry: number; category: number; followAngle: number; noGlobalCooldown?: true }
export const guardianStateOf = (unit: Unit): GuardianState | undefined => unit.ai.guardian as GuardianState | undefined;

/** PET_FOLLOW_DIST 2 and PET_FOLLOW_ANGLE π/2 (PetDefines.h l.205–206): Minion's m_followAngle at its creation (TS l.357–363). */
export const PET_FOLLOW_DIST = 2, PET_FOLLOW_ANGLE = f(Math.PI / 2);
/** SummonGuardian's radius for several units (SE l.6373). */
const SUMMON_RADIUS = 5;
/** The SummonProperties ids whose effect value counts the units (SE l.2484–2507); any other summons one. */
const COUNTED_PROPERTIES: ReadonlySet<number> = new Set([64, 61, 1101, 66, 648, 2301, 1061, 1261, 629, 181, 715, 1562, 833, 1161, 713]);
/** TARGET_DEST_CASTER 18 (SharedDefines.h). */
const DEST_CASTER = 18;
/** RACE_ORC (SharedDefines.h). */
const RACE_ORC = 2;
/** SPELL_ATTR0_PASSIVE (SharedDefines.h l.376), SPELL_ATTR1_NO_AUTOCAST_AI (l.424): SpellInfo::IsAutocastable (SI l.1148–1155). */
const PASSIVE = 0x40, NO_AUTOCAST_AI = 0x20000;

/** The pet kind (Unit.ai.petKind) of a guardian entry: its PetData comes from petDataHooks.guardian below. */
export const guardianPetKind = (entry: number): string => `guardian:${entry}`;

/**
 * Guardian::InitStatsForLevel (PET l.1069–1470) of a player's guardian at the export's level, as the pet sheet reads it (character/petSheet.ts):
 * - the create stats, health, mana and armour (PET l.1146–1197): pet_levelstats of its own entry (`creature_ID`, l.1117) when it has a row
 *   (health and mana as BASE_VALUE, l.1160–1166; the armour only when above 0, l.1168–1169, else level × 50 of l.1129; the create stats);
 *   else its class's creature_classlevelstats: BaseHealth[exp] × min(1, ModHealth) × _GetHealthMod(rank) (l.1181–1191: Pet.RankMod.Health 1,
 *   worldserver.conf.dist l.2767; a normal rank's Rate.Creature.Normal.HP 1, l.3142, Creature.cpp l.1574–1579), at least 1, as uint32;
 *   BaseMana × min(1, ModMana); the stats 22, 22, 25, 28, 27 (l.1193–1197);
 * - the weapon (guardianKinds.ts `damage`), the attack time (l.1131–1137: BaseAttackTime from 1000 ms, else 2000), the melee school
 *   (l.1124–1127: dmgschool), its template's DamageModifier and BaseVariance (Creature::CalculateMinMaxDamage of a non-physical swing);
 * - the run speed: the template's speed_run (Creature::UpdateEntry, Creature.cpp l.563; InitStatsForLevel sets 1.15 only for a hunter's or a
 *   summoned pet, PET l.1112–1115);
 * - its passives: the entry's AddAura list (guardianKinds.ts), creature_template_addon's auras (Creature::LoadCreaturesAddon at Create,
 *   Creature.cpp l.1232, l.2836–2858), and its passive creature spells (CharmInfo::InitCharmCreateSpells casts them, CharmInfo.cpp l.116–120);
 * - its autocasts (InitCharmCreateSpells l.121–140): a non-passive creature spell that is autocastable and needs an explicit unit target is
 *   ACT_ENABLED; another autocastable one is ACT_DISABLED (`autocastOff`).
 */
function guardianData(entry: number): PetData {
  const creature = summonCreatureOf(entry);
  const rows = creature.guardian;
  if (!rows) throw new Error(`guardian ${entry}: no guardian rows (character/guardianKinds.ts GUARDIAN_KINDS; run node tools/character-data.ts)`);
  // A creature script runs instead of PetAI (CreatureAISelector.cpp l.78–89): only the built ones (guardianScripts.ts; mirrorImage.ts).
  if (creature.aiName || (creature.scriptName && guardianScripts[entry]?.name !== creature.scriptName))
    throw new Error(`guardian ${entry}: its creature AI ${creature.scriptName || creature.aiName} (CreatureAISelector.cpp l.78–89) is not built`);
  const kind = guardianKindOf(entry);
  const level = SUMMON_ROWS_LEVEL;
  if (rows.rank !== 0) throw new Error(`guardian ${entry}: rank ${rows.rank}'s _GetHealthMod (Creature.cpp l.1574–1595) is not built`);
  const levelStats = rows.levelStats
    ? { health: rows.levelStats.health, mana: rows.levelStats.mana, armor: rows.levelStats.armor > 0 ? rows.levelStats.armor : level * 50, stats: rows.levelStats.stats }
    : { health: Math.max(1, Math.trunc(f(rows.classStats.health * f(Math.min(1, creature.healthModifier))))),
        mana: Math.trunc(f(rows.classStats.mana * f(Math.min(1, creature.manaModifier)))), armor: level * 50, stats: [22, 22, 25, 28, 27] };
  // A guardian whose entry sets no weapon swings with Creature::SelectLevel's damage: not built, unless its script never swings (the Mirror
  // Image's CasterAI attacks with Attack(victim, false), UnitAI.cpp l.35–39): its weapon is then never read, and held as 0–0.
  if (kind.damage === null && guardianScripts[entry]?.melee !== false) throw new Error(`guardian ${entry}: its weapon damage from Creature::SelectLevel (no InitStatsForLevel case sets one) is not built`);
  // `selectLevel`: Creature::SelectLevel's BaseDamage[exp] and × 1.5 (Creature.cpp l.1553–1559) at the template's level (its export throws for a
  // level range: urand not built); InitStatsForLevel leaves them.
  if (kind.damage === "selectLevel" && !rows.selectLevel) throw new Error(`guardian ${entry}: no SelectLevel weapon row (run node tools/character-data.ts)`);
  const damage: [number, number] = kind.damage === null ? [0, 0] : kind.damage === "quarter"
    ? [level - Math.trunc(level / 4), level + Math.trunc(level / 4)]
    : kind.damage === "selectLevel" ? [f(rows.selectLevel!.baseDamage), f(f(rows.selectLevel!.baseDamage) * f(1.5))]
    : [f(f(level * f(kind.damage.mul)) - level), f(f(level * f(kind.damage.mul)) + level)];
  const autocastable = (id: number): boolean => {
    const r = recordOf(id);
    if (!r) throw new Error(`guardian ${entry} spell ${id}: no record (tools/character-data.ts)`);
    return (r.attributes & PASSIVE) === 0 && ((r.attributesEx?.[0] ?? 0) & NO_AUTOCAST_AI) === 0;
  };
  const spells = creature.spells.filter((id) => id !== 0);
  return {
    family: rows.family, levelStats, speedRate: creature.speedRun, attackTime: creature.baseAttackTime >= 1000 ? creature.baseAttackTime : 2000, damage,
    spells, passives: [...kind.auras, ...rows.addonAuras], talents: [],
    autocastOff: spells.filter((id) => autocastable(id) && !takesUnitTarget(spellInfo(id))),
    combatReach: creature.combatReach, scale: creature.scale, summon: true, entry, school: 1 << rows.school, damageModifier: creature.damageModifier, variance: rows.variance, guardian: true,
  } as PetData;
}
const dataCache = new Map<number, PetData>();
petDataHooks.guardian = (kind: string): PetData | undefined => {
  const entry = Number(kind.slice("guardian:".length));
  if (!Number.isInteger(entry)) return undefined;
  let data = dataCache.get(entry);
  if (!data) { data = guardianData(entry); dataCache.set(entry, data); }
  return data;
};

/**
 * Spell::EffectSummonType's guardian cases and Spell::SummonGuardian (the file's head) for one effect: the units made.
 */
function summonGuardian(world: World, owner: Unit, spell: SpellInfo, e: EffectData, properties: SummonPropertiesData, explicit: Unit | null, at: number, castDest?: Point): Unit[] {
  if (owner.kind !== "player") throw new Error(`${owner.name}: a guardian of a ${owner.kind} (SummonGuardian's caster, SE l.6297–6302) is not built`);
  if (owner.level !== SUMMON_ROWS_LEVEL) throw new Error(`${owner.name}: a guardian at level ${owner.level} (the export's stats are level ${SUMMON_ROWS_LEVEL}) is not built`);
  // SUMMON_CATEGORY_PET: Unit::RemoveAllMinionsByEntry first (SE l.2633–2635; U: each controlled summon of that entry unsummons).
  if (properties.category === SUMMON_CATEGORY.PET) for (const u of summonsOf(world, owner)) if (summonStateOf(u)!.entry === e.misc) unsummon(world, u, at);
  // The number (SE l.2484–2507): the effect's value for the listed properties (Spell::damage, CalculateDamage: SpellEffectInfo::CalcValue).
  // The destination first: SelectSpellTargets' draws come before the effect's value (Spell::_cast, S l.869–946 before HandleEffects).
  const rng = unitRng(world, owner);
  const dest = guardianDest(owner, spell, e, explicit, castDest, rng);
  const value = COUNTED_PROPERTIES.has(e.miscB) ? effectValue(owner, spell, e, rng) : 1;
  const count = COUNTED_PROPERTIES.has(e.miscB) ? (value > 0 ? value : 1) : 1;
  const data = petDataHooks.guardian!(guardianPetKind(e.misc))!;
  const creature = summonCreatureOf(e.misc);
  const total = count + controlledOf(world, owner).length;
  const out: Unit[] = [];
  for (let i = 0; i < count; i++) {
    // SE l.6391–6404: one unit at the destination, more at GetRandomPoint(dest, 5) (Object.cpp l.1567–1586: rand_norm() × 2π, then
    // rand_norm() × 5, the owner's random source [I]).
    let pos = dest;
    if (count !== 1) {
      const angle = f(f(next(rng)) * f(2 * Math.PI));
      const dist = f(f(next(rng)) * SUMMON_RADIUS);
      pos = { x: f(dest.x + f(dist * f(Math.cos(angle)))), y: f(dest.y + f(dist * f(Math.sin(angle)))) };
    }
    const unit = makeSummonUnit(world, owner, spell, e, properties, "guardian",
      { name: creature.name, level: owner.level, pos, combatReach: data.combatReach, maxHp: 1, runSpeed: f(f(data.speedRate) * BASE_RUN_SPEED) }, at);
    unit.ai.petKind = guardianPetKind(e.misc);
    const state: GuardianState = { entry: e.misc, category: properties.category, followAngle: PET_FOLLOW_ANGLE,
      ...(properties.type !== SUMMON_TYPE.PET && properties.category !== SUMMON_CATEGORY.PET ? { noGlobalCooldown: true as const } : {}) };
    unit.ai.guardian = state;
    replaceGuardianPet(world, owner, unit, properties, at);
    // Guardian::InitStats → InitStatsForLevel (TS l.433–441; PET l.1435–1470: UpdateAllStats, full health and mana).
    unit.sheet = petSheet(world, unit, owner);
    unit.maxHp = unit.hp = unit.sheet.maxHealth;
    enablePet(world, unit, at);
    // The entry's cast at itself when its owner is an orc (the Feral Spirit's Command 65223, PET l.1351–1354): not built (no premade is an orc).
    const orcCast = guardianKindOf(e.misc).orcCast;
    if (orcCast !== undefined && owner.sheet?.race === RACE_ORC) throw new Error(`${owner.name}: the orc owner's ${orcCast} on his guardian ${e.misc} (PET l.1351–1354) is not built`);
    // Creature::LoadCreaturesAddon's AddAura (Creature.cpp l.2836–2858) of a spell that is no passive one (the treant's Brambles 50419,
    // attributes 0x180): an aura the guardian holds from itself; the passive ones are its sheet's (character/petSheet.ts petPassives).
    for (const id of data.passives) if (((recordOf(id)?.attributes ?? 0) & PASSIVE) === 0) applyAura(world, unit, unit, spellInfo(id), at, unitRng(world, unit));
    // A creature script's InitializeAI (AddToMap's AI, before the rest of SummonGuardian): its follow angle, its combat (guardianScripts.ts).
    const script = guardianScripts[e.misc];
    const init = script ? script.init(world, unit, owner, spell, at) : { followAngle: PET_FOLLOW_ANGLE, inCombat: false };
    // SE l.6417–6418: several guardians follow at the absolute angle from the owner to their place (WorldObject::GetAbsoluteAngle: atan2 in
    // [0, 2π); the place itself, not where InitializeAI moved the unit).
    if (total > 1) { const a = Math.atan2(pos.y - owner.pos.y, pos.x - owner.pos.x); state.followAngle = f(a >= 0 ? a : 2 * Math.PI + a); }
    else state.followAngle = init.followAngle;
    // SE l.6421–6426: MoveFollow(caster, PET_FOLLOW_DIST, its follow angle) unless in combat.
    if (!init.inCombat) follow(unit, owner, PET_FOLLOW_DIST, state.followAngle);
    out.push(unit);
  }
  return out;
}

/**
 * TARGET_DEST_DEST_RANDOM 86 on a destination (SelectImplicitDestDestTargets S l.1818–1851): CalcDirectionAngle's rand_norm() × 2π first (SI
 * l.95–120), then the radius (CalcRadius(m_caster): with the caster's SPELLMOD_RADIUS, SI l.554–571) × rand_norm(), from the destination by the
 * caster's MovePositionToFirstCollision (the angle turned by the caster's orientation, O l.2993), drawn even for a radius of 0. The room is open:
 * no collision moves it [I]; the draws are the server's rand, here the caster's stream [I] (as jump.ts jumpDestOf).
 */
function destDestRandom(owner: Unit, spell: SpellInfo, e: EffectData, from: Point, rng: Rng): Point {
  const angle = f(f(f(next(rng)) * f(2 * Math.PI)) + owner.facing);
  const dist = f(applyModF(owner, spell, OP.RADIUS, f(e.radius), undefined) * f(next(rng)));
  return { x: f(from.x + f(dist * f(Math.cos(angle)))), y: f(from.y + f(dist * f(Math.sin(angle)))) };
}

/**
 * TARGET_DEST_CASTER_RANDOM 72 (SelectImplicitCasterDestTargets' default branch, S l.1735–1772): the angle rand_norm() × 2π (CalcDirectionAngle),
 * the radius with the caster's SPELLMOD_RADIUS; above the caster's combat reach it is reach + (radius − reach) × rand_norm() (l.1745–1748), at
 * least the reach (l.1762–1765); from the caster by MovePositionToFirstCollision (the angle turned by his orientation). Open room, his stream [I].
 */
function destCasterRandom(owner: Unit, spell: SpellInfo, e: EffectData, rng: Rng): Point {
  const angle = f(f(f(next(rng)) * f(2 * Math.PI)) + owner.facing);
  let dist = applyModF(owner, spell, OP.RADIUS, f(e.radius), undefined);
  const reach = f(owner.combatReach);
  if (dist > reach) dist = f(reach + f(f(dist - reach) * f(next(rng))));
  if (dist < reach) dist = reach;
  return { x: f(owner.pos.x + f(dist * f(Math.cos(angle)))), y: f(owner.pos.y + f(dist * f(Math.sin(angle)))) };
}

/**
 * The effect's destination (m_destTargets, SummonGuardian's destTarget):
 * - TARGET_DEST_TARGET_ENEMY 53 (Spell::SelectImplicitTargetDestTargets S l.1781–1815): the explicit unit's position;
 * - TARGET_UNIT_DEST_AREA_ENTRY 8 (summonData.ts): the cast's ground point (AddDestTarget of m_targets' dst, S l.899–900);
 * - TARGET_DEST_DEST 87 with TargetB TARGET_DEST_DEST_RANDOM 86 (Raise Dead's 46585): the destination its caster set (castDest; 87 keeps it,
 *   S l.1829–1834), then destDestRandom;
 * - TARGET_DEST_DEST_RANDOM 86 as TargetA after one earlier effect at TARGET_DEST_CASTER_RANDOM 72 and none else (Army of the Dead's 42651):
 *   SelectSpellTargets takes the effects in order (S l.869–946): effect 0's destCasterRandom, then this one's destDestRandom on it (ModDst).
 */
function guardianDest(owner: Unit, spell: SpellInfo, e: EffectData, explicit: Unit | null, castDest: Point | undefined, rng: Rng): Point {
  if (e.target === DEST_DEST) {
    if (!castDest) throw new Error(`spell ${spell.id}: TARGET_DEST_DEST without the destination its caster set`);
    if (e.targetB !== DEST_DEST_RANDOM) throw new Error(`spell ${spell.id}: TARGET_DEST_DEST with TargetB ${e.targetB} is not built`);
    return destDestRandom(owner, spell, e, castDest, rng);
  }
  if (e.target === DEST_DEST_RANDOM) {
    const before = spell.effects.filter((x) => x.i < e.i);
    if (before.length !== 1 || before[0]!.target !== DEST_CASTER_RANDOM || before[0]!.targetB !== 0 || spell.effects.some((x) => x.i > e.i))
      throw new Error(`spell ${spell.id}: TARGET_DEST_DEST_RANDOM after effects other than one at TARGET_DEST_CASTER_RANDOM is not built`);
    return destDestRandom(owner, spell, e, destCasterRandom(owner, spell, before[0]!, rng), rng);
  }
  if (e.target === DEST_TARGET_ENEMY) {
    if (!explicit) throw new Error(`spell ${spell.id}: TARGET_DEST_TARGET_ENEMY without its explicit unit`);
    return { x: explicit.pos.x, y: explicit.pos.y };
  }
  if (e.target === UNIT_DEST_AREA_ENTRY) {
    if (!castDest) throw new Error(`spell ${spell.id}: a summon at the cast's destination without one (castable.ts planCast)`);
    return { x: castDest.x, y: castDest.y };
  }
  // TARGET_DEST_CASTER 18 (SelectImplicitCasterDestTargets S l.1431–1440): the caster's place (the Mirror Image's summons after
  // SpellInfoCorrections l.1116–1121).
  if (e.target === DEST_CASTER) return { x: owner.pos.x, y: owner.pos.y };
  // TARGET_DEST_CASTER_FRONT 47 (SelectImplicitCasterDestTargets S l.1735–1772): the effect's radius before the caster.
  if (e.target === DEST_CASTER_FRONT_SUMMON) return casterFrontPoint(owner, spell, e);
  // TARGET_DEST_CASTER_FRONT_LEFT 44 and the other corners (SelectImplicitCasterDestTargets' default case, S l.1735–1771): the effect's radius at
  // the direction's angle (summons.ts placeAtCaster; Summon Gargoyle 49206's effect 0, radius 3). Its script's height (spell_dk_summon_gargoyle,
  // DK l.480–496: 15 yd up when in line of sight) is gargoyle.ts's.
  if (CASTER_DEST_TARGETS.has(e.target)) return placeAtCaster(owner, e);
  throw new Error(`spell ${spell.id}: a guardian at target ${e.target} is not built`);
}

/**
 * Unit::SetMinion's guardian pet (U l.7623–7645; Unit::IsGuardianPet: the category PET): an old guardian pet of the owner is replaced when it
 * or the new one is a Pet, or their entries differ; a Pet's Pet::Remove is not built.
 */
function replaceGuardianPet(world: World, owner: Unit, unit: Unit, properties: SummonPropertiesData, at: number): void {
  if (properties.category !== SUMMON_CATEGORY.PET) return;
  if (owner.pet !== undefined && world.units[owner.pet]?.alive) throw new Error(`${owner.name}: a guardian pet beside his Pet (Pet::Remove, U l.7629–7632) is not built`);
  for (const old of controlledOf(world, owner)) {
    const s = guardianStateOf(old);
    if (old !== unit && s && s.category === SUMMON_CATEGORY.PET && s.entry !== guardianStateOf(unit)!.entry && world.present.includes(old.id)) unsummon(world, old, at);
  }
}

/**
 * The kit check of a guardian summon (summonData.ts summonHooks.check, from cast.ts checkEffects at enable): its creature's data (guardianData's
 * errors) and its autocasts' cast checks (enablePet's, petAI.ts autocastSpellsOf), so that a kit spell whose guardian is not built is refused
 * at enable, not at its summon in the fight.
 */
summonHooks.check = (spell, e) => {
  if (summonKindOf(summonPropertiesOf(e.miscB)) !== "guardian") return;
  let data: PetData;
  try { data = petDataHooks.guardian!(guardianPetKind(e.misc))!; } catch (error) { throw new Error(`spell ${spell.id}: ${(error as Error).message}`); }
  for (const id of autocastSpellsOf(data)) {
    try { checkCastable(spellInfo(id), false); } catch (error) { throw new Error(`spell ${spell.id}: its guardian ${e.misc}'s autocast ${id}: ${(error as Error).message}`); }
  }
};

registerSummonKind("guardian", {
  health() { throw new Error("guardians.ts: a guardian's units come from its own summon (SummonLayer.summon)"); },
  init() { throw new Error("guardians.ts: a guardian's units come from its own summon (SummonLayer.summon)"); },
  summon: summonGuardian,
  update(world, unit, at) {
    // TempSummon::Update (TS l.70–74): a dead summon unsummons.
    if (!unit.alive) { unsummon(world, unit, at); return; }
    // Unit::setDeathState's RemoveAllControlled(true) (U l.11203–11204, l.8031–8032): a player owner's guardians unsummon at his death.
    const owner = unit.owner === undefined ? undefined : world.units[unit.owner];
    if (!owner || !world.present.includes(owner.id) || !owner.alive) unsummon(world, unit, at);
  },
});

