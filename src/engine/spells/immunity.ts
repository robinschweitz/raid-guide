// A creature's template immunities against a spell (S2a3): creature_immunities as Creature::LoadTemplateImmunities applies it at
// spawn (CR l.2271–2305; the export, data.ts creatureImmunityOf) and as the spell code asks it:
// - Creature::IsImmunedToSpellEffect (CR l.2338–2350) → Unit::IsImmunedToSpellEffect (U l.9898–9954): one effect;
// - Creature::IsImmunedToSpell (CR l.2308–2336) → Unit::IsImmunedToSpell (U l.9816–9885): the whole spell;
// - Unit::IsImmunedToSpell(spellInfo, MAX_EFFECT_MASK, caster) (U l.915–952), SpellHitResult's second check (O l.3769–3772).
// WorldObject::SpellHitResult (O l.3750–3777) asks them before any roll: an immune target is SPELL_MISS_IMMUNE. Spell::AddUnitTarget
// (S l.2414–2416) drops each immune effect from the target's effect mask.
// The template's mechanic mask is a bitset, bit i mechanic i (CreatureImmunities::Mechanic, SM l.75–79; HasMechanicTemplateImmunity
// CR l.2258–2268 tests 1 << mechanic); its school, dispel, effect and aura lists go into m_spellImmune the same way (CR l.2275–2292).
// Players have no template. A player's held SCHOOL_IMMUNITY auras (Ice Block 45438, Cyclone 33786, Hand of Protection 10278; charmed
// runners Task 11) fill his m_spellImmune[IMMUNITY_SCHOOL] (HandleAuraModSchoolImmunity SAE l.4012–4065: ApplySpellImmune(GetId(),
// IMMUNITY_SCHOOL, misc)), his held DAMAGE_IMMUNITY auras (Spirit of Redemption's 62371, the Holy Priest, 17 Dec 2026) his
// m_spellImmune[IMMUNITY_DAMAGE] (HandleAuraModDmgImmunity SAE l.4074–4085 → ApplyAllSpellImmunitiesTo SI l.2583–2584, the effect's misc,
// _LoadImmunityInfo SI l.2493–2497), read below as the server reads them. Not built:
// - immunities from other auras (SPELL_AURA_*_IMMUNITY on a creature: an error; on a player the ID, dispel, mechanic, effect and state
//   immunities, Icebound Fortitude's stun immunity among them: the runner's
//   open point) and from scripts other than a mechanic immunity (Unit.scriptMechanicImmune, built for Deathwhisper's cultists during Dark
//   Martyrdom, boss_lady_deathwhisper.cpp l.226–239, l.704, l.715; her phase-two taunt immunity l.326–327 is the module's tauntImmune);
// - a template school immunity (HasSchoolImmunityForMask), ImmuneAoE and ImmuneChain (none of the modules' entries has one: an error);
// - SPELL_ATTR0_CU_BYPASS_MECHANIC_IMMUNITY (spell_custom_attr: 37546 and 38510 only, read 24 Nov 2026; neither is exported).

import type { Aura, Unit, World } from "../types.ts";
import { unitDef } from "../units.ts";
import { AURA_EFFECTS, creatureImmunityOf, DIFFICULTY, EFFECT, hasAttr, moduleSpellInfo, recordOf, spellInfo, type CreatureImmunity, type EffectData, type SpellInfo } from "./data.ts";
import { appliedEffects, holdsAuraType } from "./mods.ts";
import { charmerOf, isEnemyOf } from "./friendly.ts";
import { isPositiveSpell } from "./procs.ts";
import { isPeriodicDamage } from "./aoe.ts";

/** SPELL_ATTR0_NO_IMMUNITIES, SPELL_ATTR3_ALWAYS_HIT, SPELL_ATTR4_NO_PARTIAL_IMMUNITY, SPELL_ATTR4_OWNER_POWER_SCALING (SD l.399, 499, 529, 543). */
const NO_IMMUNITIES = { ex: 0, bit: 0x20000000 }, ALWAYS_HIT = { ex: 3, bit: 0x00040000 };
const NO_PARTIAL_IMMUNITY = { ex: 4, bit: 0x00000800 }, OWNER_POWER_SCALING = { ex: 4, bit: 0x02000000 };
/** SPELL_AURA_TRANSFORM (SAD). */
const TRANSFORM = 56;
/** CREATURE_TYPE_MECHANICAL (SD l.2630). */
const MECHANICAL = 9;
/** SPELL_AURA_SPIRIT_OF_REDEMPTION (SAD l.239). */
const SPIRIT_OF_REDEMPTION_AURA = 176;
/**
 * The aura types that grant immunities (SAD l.100–104, 140, 210, 330): EFFECT_IMMUNITY 37, STATE_IMMUNITY 38, SCHOOL_IMMUNITY 39,
 * DAMAGE_IMMUNITY 40, DISPEL_IMMUNITY 41, MECHANIC_IMMUNITY 77, MECHANIC_IMMUNITY_MASK 147, MOD_IMMUNE_AURA_APPLY_SCHOOL 267. A creature's
 * held SCHOOL_IMMUNITY and DAMAGE_IMMUNITY are read as a player's (19 Dec 2026, Cyclone 33786 on the dummy: m_spellImmune is Unit's); the
 * others on a creature are templateOf's error.
 */
const OTHER_IMMUNITY_AURAS: readonly number[] = [37, 38, 41, 77, 147, 267];
/** The map's difficulty index (data.ts DIFFICULTY), re-exported for the spell code. */
export { DIFFICULTY };

/** The unit's template immunities: a module creature's (its entry at the world's difficulty), none for a player. */
export function templateOf(world: World, unit: Unit): CreatureImmunity | null {
  const def = unitDef(world, unit);
  if (!def) return null;
  const t = creatureImmunityOf(def.entry, DIFFICULTY[world.difficulty]);
  if (t.school || t.immuneChain) throw new Error(`${unit.name} (${def.entry}): a template school or chain immunity is not built`);
  if (holdsAuraType(unit, OTHER_IMMUNITY_AURAS)) throw new Error(`${unit.name}: an immunity granted by a held aura is not built`);
  return t;
}

/**
 * Whether an area search leaves the unit out: creature_immunities' ImmuneAoE of its template (WorldObjectSpellAreaTargetCheck, S l.9529–9545;
 * the Dark Nucleus 38369, 24 Dec 2026). A spell at the unit itself hits it.
 */
export const outOfAreas = (world: World, unit: Unit): boolean => unit.kind !== "player" && templateOf(world, unit)?.immuneAoE === true;

/** SPELL_AURA_SCHOOL_IMMUNITY 39, SPELL_AURA_DAMAGE_IMMUNITY 40 (SAD). */
const SCHOOL_IMMUNITY = 39, DAMAGE_IMMUNITY = 40;
/**
 * SPELL_ATTR1_IMMUNITY_PURGES_EFFECT, SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS (SD l.422–423), SPELL_ATTR2_NO_SCHOOL_IMMUNITIES
 * (SD l.470).
 */
const PURGES_EFFECT = { ex: 1, bit: 0x00008000 }, HOSTILE_AND_FRIENDLY = { ex: 1, bit: 0x00010000 }, NO_SCHOOL_IMMUNITIES = { ex: 2, bit: 0x04000000 };

/**
 * Whether the unit's school immunities come from its held auras alone: a player, and a pet or guardian (17 Dec 2026, a charmed Balance
 * Druid's Cyclone 33786 at his own treant: the summons have no module template here, unitDef, so their m_spellImmune holds only what
 * their auras apply, as a player's).
 */
const auraImmune = (unit: Unit): boolean => unit.kind === "player" || unit.kind === "pet";

/** One entry of a player's m_spellImmune[IMMUNITY_SCHOOL]: the school mask (the effect's misc) and the aura's spell. */
export interface SchoolImmunity { mask: number; spell: number }

/** The SCHOOL_IMMUNITY and the DAMAGE_IMMUNITY misc values of a spell's aura effects, kept per spell id. */
const recordImmunity = new Map<number, { school: number[]; damage: number[] }>();
function immunityOfRecord(spell: number): { school: number[]; damage: number[] } {
  let r = recordImmunity.get(spell);
  if (r === undefined) {
    const effects = (recordOf(spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect));
    r = { school: effects.filter((e) => e.aura === SCHOOL_IMMUNITY).map((e) => e.misc), damage: effects.filter((e) => e.aura === DAMAGE_IMMUNITY).map((e) => e.misc) };
    recordImmunity.set(spell, r);
  }
  return r;
}

/**
 * A player's m_spellImmune[IMMUNITY_SCHOOL]: each held aura's SCHOOL_IMMUNITY effect (HandleAuraModSchoolImmunity SAE l.4019, at the
 * effect's REAL apply), in the order held. An area aura's application or a masked aura holds its applied effects only.
 */
export function schoolImmunitiesOf(unit: Unit): SchoolImmunity[] {
  let out: SchoolImmunity[] | undefined;
  for (const a of unit.auras) {
    const r = immunityOfRecord(a.spell);
    if (r.school.length === 0) continue;
    const misc = a.area !== undefined || a.effects !== undefined ? heldSchoolMiscs(unit, a) : r.school;
    for (const mask of misc) (out ??= []).push({ mask, spell: a.spell });
  }
  return out ?? NONE;
}
const NONE: SchoolImmunity[] = [];
/**
 * A player's m_spellImmune[IMMUNITY_DAMAGE]: each held aura's DAMAGE_IMMUNITY effect (HandleAuraModDmgImmunity SAE l.4074–4085, at the
 * effect's REAL apply), in the order held; read by the damage checks beside the school list (U l.9705–9709, l.9743–9748).
 */
export function damageImmunitiesOf(unit: Unit): SchoolImmunity[] {
  let out: SchoolImmunity[] | undefined;
  for (const a of unit.auras) {
    const r = immunityOfRecord(a.spell);
    if (r.damage.length === 0) continue;
    const misc = a.area !== undefined || a.effects !== undefined ? heldMiscs(unit, a, DAMAGE_IMMUNITY) : r.damage;
    for (const mask of misc) (out ??= []).push({ mask, spell: a.spell });
  }
  return out ?? NONE;
}
const heldMiscs = (unit: Unit, a: Aura, type: number): number[] => appliedEffects(unit, a, recordOf(a.spell)!).filter((e) => e.aura === type).map((e) => e.misc);
const heldSchoolMiscs = (unit: Unit, a: Aura): number[] => heldMiscs(unit, a, SCHOOL_IMMUNITY);

/**
 * Unit::IsFriendlyTo(unit) of the caster (IgnoresSchoolImmunityFromFriendlyCaster U l.9656): the unit itself; a player's or a pet's caster
 * not hostile to it (friendly.ts isEnemyOf: the engine's two sides, the charm's reaction); a creature caster friendly to a charmed player
 * only (the charmer's faction, every creature of a charming module its faction template 21: friendly.ts isEnemyOf's note), hostile to
 * every other player.
 */
function friendlyTo(world: World, caster: Unit, unit: Unit): boolean {
  if (caster === unit) return true;
  if (caster.kind === "player" || caster.kind === "pet") return !isEnemyOf(world, caster, unit);
  // A pet or guardian holds its owner's faction from its summoning (TempSummon::InitStats TemporarySummon.cpp l.219–254, Pet.cpp l.273),
  // which his charm does not change (SetCharmedBy sets his own, U l.14377–14378): a creature's GetFactionReactionTo (U l.7014–7040) to a
  // unit a player affects, of a faction template hostile to players (21), is hostile.
  if (unit.kind === "pet") return false;
  if (unit.kind !== "player") throw new Error(`${caster.name} at ${unit.name}: a creature's reaction to a ${unit.kind} holding a school immunity is not built`);
  return charmerOf(world, unit) !== null;
}

/**
 * Unit::IgnoresSchoolImmunityFromFriendlyCaster (U l.9654–9664): a friendly caster ignores an immunity whose spell lacks
 * SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS (Cyclone 33786 has it: a friend's heal is immune too).
 */
const ignoredByFriend = (world: World, caster: Unit | null, unit: Unit, imm: SchoolImmunity): boolean =>
  caster !== null && friendlyTo(world, caster, unit) && !hasAttr(spellInfo(imm.spell), HOSTILE_AND_FRIENDLY);

/** One effect's SpellInfo::_immunityInfo (SpellInfo.h ImmunityInfo): what an aura of that effect makes its holder immune to. */
interface ImmunityInfo { school: number; harmfulApply: number; mechanics: ReadonlySet<number>; dispel: number; effects: ReadonlySet<number>; auras: ReadonlySet<number> }
/**
 * SPELL_AURA_MECHANIC_IMMUNITY's spells with their own mechanic mask in _LoadImmunityInfo (SI l.2422–2440): The Beast Within, Bestial Wrath,
 * the PvP trinkets, Medallion of Immunity, Every Man for Himself, Bullheaded, Supremacy of the Alliance and of the Horde, Honorable
 * Medallion, Gladiator's Medallion, Demonic Empowerment.
 */
const OWN_MECHANIC_MASK: ReadonlySet<number> = new Set([34471, 19574, 42292, 46227, 59752, 53490, 65547, 134946, 134956, 195710, 208683, 54508]);
/** SPELL_AURA_MECHANIC_IMMUNITY 77, SPELL_AURA_MECHANIC_IMMUNITY_MASK 147, SPELL_AURA_EFFECT_IMMUNITY 37, SPELL_AURA_STATE_IMMUNITY 38, SPELL_AURA_DISPEL_IMMUNITY 41, SPELL_AURA_MOD_IMMUNE_AURA_APPLY_SCHOOL 267 (SAD). */
/** Demonic Empowerment's Felguard spell; MECHANIC_SNARE 11, MECHANIC_ROOT 7, MECHANIC_STUN 12 (SharedDefines.h). */
const DEMONIC_EMPOWERMENT_FELGUARD = 54508, MECHANIC_SNARE_11 = 11, MECHANIC_ROOT_7 = 7, MECHANIC_STUN_12 = 12;
const MECHANIC_IMMUNITY = 77, MECHANIC_IMMUNITY_MASK = 147, EFFECT_IMMUNITY = 37, STATE_IMMUNITY = 38, DISPEL_IMMUNITY = 41, IMMUNE_AURA_APPLY_SCHOOL = 267;
/**
 * SpellInfo::_LoadImmunityInfo (SI l.2256–2512) for one effect of `spell`, keyed by its ApplyAuraName (whatever the effect). Not built, an
 * error: SPELL_AURA_MECHANIC_IMMUNITY_MASK (its misc cases and their aura types, l.2277–2414) and the MECHANIC_IMMUNITY spells with their
 * own mask (OWN_MECHANIC_MASK). SPELL_AURA_DAMAGE_IMMUNITY's mask (l.2493–2497) is read by no check here.
 */
function immunityInfoOf(spell: SpellInfo, e: EffectData): ImmunityInfo {
  const info = { school: 0, harmfulApply: 0, mechanics: new Set<number>(), dispel: 0, effects: new Set<number>(), auras: new Set<number>() };
  switch (e.aura) {
    case MECHANIC_IMMUNITY_MASK: throw new Error(`spell ${spell.id}: the immunity info of SPELL_AURA_MECHANIC_IMMUNITY_MASK (SI l.2277–2414) is not built`);
    case MECHANIC_IMMUNITY:
      // Demonic Empowerment's Felguard 54508 (SI l.2461–2463): the snare 11, the root 7 and the stun 12 in place of its misc (the Demonology
      // warlock, 17 Dec 2026).
      if (spell.id === DEMONIC_EMPOWERMENT_FELGUARD) { for (const m of [MECHANIC_SNARE_11, MECHANIC_ROOT_7, MECHANIC_STUN_12]) info.mechanics.add(m); break; }
      if (OWN_MECHANIC_MASK.has(spell.id)) throw new Error(`spell ${spell.id}: its own mechanic immunity mask (SI l.2422–2440) is not built`);
      if (e.misc >= 1) info.mechanics.add(e.misc);
      break;
    case EFFECT_IMMUNITY: info.effects.add(e.misc); break;
    case STATE_IMMUNITY: info.auras.add(e.misc); break;
    case SCHOOL_IMMUNITY: info.school |= e.misc; break;
    case IMMUNE_AURA_APPLY_SCHOOL: info.harmfulApply |= e.misc; break;
    case DISPEL_IMMUNITY: info.dispel = e.misc; break;
  }
  return info;
}

/**
 * SpellInfo::CanSpellProvideImmunityAgainstAura (SI l.2605–2685): one effect of `spell` whose immunity info covers the aura's spell: its
 * school (unless the aura's spell has SPELL_ATTR2_NO_SCHOOL_IMMUNITIES), its Mechanic, its Dispel, or every effect of it (the effect type,
 * its mechanic, and its aura type, or for a negative effect the harmful-apply school). An effect with an empty info covers nothing unless
 * the aura's spell has no effect at all. Not built, an error: the per-effect positivity (SpellInfo::IsPositiveEffect) the harmful-apply
 * school needs (no runner spell with SPELL_ATTR1_IMMUNITY_PURGES_EFFECT has SPELL_AURA_MOD_IMMUNE_AURA_APPLY_SCHOOL and an effect immunity).
 */
function canProvideImmunityAgainst(spell: SpellInfo, aura: SpellInfo): boolean {
  for (const e of spell.effects) {
    if (!e.effect) continue;
    const info = immunityInfoOf(spell, e);
    if (!hasAttr(aura, NO_SCHOOL_IMMUNITIES) && (aura.school & info.school) !== 0) return true;
    if (info.mechanics.has(aura.mechanic ?? 0)) return true;
    if (info.dispel && (aura.dispel ?? 0) === info.dispel) return true;
    let all = true;
    for (const a of aura.effects) {
      if (!a.effect) continue;
      if (!info.effects.has(a.effect)) { all = false; break; }
      if (a.mechanic && !info.mechanics.has(a.mechanic)) { all = false; break; }
      if (a.aura) {
        let immune = info.auras.has(a.aura);
        if (!immune && info.harmfulApply && !hasAttr(aura, NO_SCHOOL_IMMUNITIES)) throw new Error(`spell ${spell.id} against ${aura.id}: SpellInfo::IsPositiveEffect for the harmful-apply immunity (SI l.2665–2671) is not built`);
        if (!immune) { all = false; break; }
      }
    }
    if (all) return true;
  }
  return false;
}

/**
 * SpellInfo::CanPierceImmuneAura (SI l.1375–1382): a spell with SPELL_ATTR1_IMMUNITY_PURGES_EFFECT that could make the unit immune to the
 * immunity's aura (canProvideImmunityAgainst). Abolish Disease 552 has the attribute and no immunity effect: it pierces nothing, so at a
 * cycloned player (Cyclone 33786) it is immune, as any spell (HasSchoolImmunityForMask).
 */
const pierces = (spell: SpellInfo, imm: SchoolImmunity): boolean => hasAttr(spell, PURGES_EFFECT) && canProvideImmunityAgainst(spell, spellInfo(imm.spell));

/**
 * Unit::HasSchoolImmunityForMask (U l.9666–9691): the union of the school immunities that count covers the whole mask. A positive
 * spell's own immunity does not count against itself (l.9675–9677); a friendly caster's ignored ones (l.9681–9682) and the pierced
 * ones (l.9684–9685, pierces) do not either.
 */
function hasSchoolImmunityForMask(world: World, unit: Unit, mask: number, caster: Unit | null, spell: SpellInfo): boolean {
  if (mask === 0) return false;
  const list = schoolImmunitiesOf(unit);
  if (list.length === 0) return false;
  let acc = 0;
  for (const imm of list) {
    if (imm.spell === spell.id && isPositiveSpell(spell)) continue;
    if (ignoredByFriend(world, caster, unit, imm)) continue;
    if (pierces(spell, imm)) continue;
    acc |= imm.mask;
  }
  return (acc & mask) === mask;
}

/**
 * Unit::IsImmunedToDamage(caster, spellInfo) (U l.9712–9752): the school and damage immunities (m_spellImmune IMMUNITY_SCHOOL and
 * IMMUNITY_DAMAGE). A template's school immunity is templateOf's error, so a template here holds none; the held auras' count for every unit: none with SPELL_ATTR0_NO_IMMUNITIES or SPELL_ATTR2_NO_SCHOOL_IMMUNITIES (l.9717–9718); else the union of his school
 * immunities, without a friendly caster's ignored ones and the pierced ones, covers the spell's school mask (l.9724–9741), or the union
 * of his damage immunities the same way (l.9743–9748). (S6a Task 5: HandleProcTriggerDamageAuraProc's check, SAE l.6980.)
 */
export function isImmuneToDamage(world: World, unit: Unit, spell: SpellInfo, caster: Unit | null): boolean {
  if (!auraImmune(unit)) templateOf(world, unit);
  if (hasAttr(spell, NO_IMMUNITIES) || hasAttr(spell, NO_SCHOOL_IMMUNITIES) || spell.school === 0) return false;
  const covers = (list: SchoolImmunity[]): boolean => {
    if (list.length === 0) return false;
    let acc = 0;
    for (const imm of list) {
      if (ignoredByFriend(world, caster, unit, imm)) continue;
      if (pierces(spell, imm)) continue;
      acc |= imm.mask;
    }
    return (acc & spell.school) === spell.school;
  };
  return covers(schoolImmunitiesOf(unit)) || covers(damageImmunitiesOf(unit));
}

/**
 * Unit::IsImmunedToAuraPeriodicTick (U l.9776–9809), a periodic heal's or energize's tick (SAE l.6574, l.6603, l.6821, l.6854): as
 * isImmuneToDamage with the school immunities only and no pierce. A creature's template holds none (templateOf).
 */
export function isImmuneToPeriodicTick(world: World, unit: Unit, spell: SpellInfo, caster: Unit | null): boolean {
  if (!auraImmune(unit)) templateOf(world, unit);
  if (hasAttr(spell, NO_IMMUNITIES) || hasAttr(spell, NO_SCHOOL_IMMUNITIES) || spell.school === 0) return false;
  const list = schoolImmunitiesOf(unit);
  if (list.length === 0) return false;
  let acc = 0;
  for (const imm of list) if (!ignoredByFriend(world, caster, unit, imm)) acc |= imm.mask;
  return (acc & spell.school) === spell.school;
}

/**
 * Unit::IsImmunedToDamageOrSchool (U l.9768–9774) with IsImmunedToDamage(mask) (U l.9693–9710) and IsImmunedToSchool (l.9754–9766): one
 * school or damage immunity alone covers the whole mask; no caster, so no friendly exception. The white swing's check per damage part
 * (CalculateMeleeDamage U l.1728–1747). A creature: its template holds none (templateOf).
 */
export function isImmuneToSchoolMask(world: World, unit: Unit, mask: number): boolean {
  if (!auraImmune(unit)) templateOf(world, unit);
  if (mask === 0) return false;
  return schoolImmunitiesOf(unit).some((imm) => (imm.mask & mask) === mask) || damageImmunitiesOf(unit).some((imm) => (imm.mask & mask) === mask);
}

const holdsMechanic = (t: CreatureImmunity, mechanic: number | undefined): boolean => mechanic !== undefined && mechanic > 0 && Math.floor(t.mechanic / 2 ** mechanic) % 2 === 1;

/**
 * A script's mechanic immunity (Unit::scriptMechanicImmune: ApplySpellImmune(0, IMMUNITY_MECHANIC, …), U l.10246–10275) holds `mechanic`: an
 * entry of m_spellImmune[IMMUNITY_MECHANIC] beside the template's, read where Unit::IsImmunedToSpell (U l.9845–9853) and
 * Unit::IsImmunedToSpellEffect (U l.9926–9934) read that list (not by Creature::HasMechanicTemplateImmunity, CR l.2258–2268).
 */
const scriptHolds = (unit: Unit, mechanic: number | undefined): boolean =>
  mechanic !== undefined && mechanic > 0 && unit.scriptMechanicImmune !== undefined && Math.floor(unit.scriptMechanicImmune / 2 ** mechanic) % 2 === 1;

/** Creature::IsImmunedToSpellEffect (CR l.2338–2350, U l.9898–9954) of the template and the unit's script immunities for effect `e`. */
function immuneEffect(unit: Unit, t: CreatureImmunity, spell: SpellInfo, e: EffectData): boolean {
  if (holdsMechanic(t, e.mechanic)) return true;
  if (t.type === MECHANICAL && e.effect === EFFECT.HEAL) return true;
  if (hasAttr(spell, OWNER_POWER_SCALING) || hasAttr(spell, NO_IMMUNITIES)) return false;
  if (t.effects.includes(e.effect)) return true;
  // The mechanic again through m_spellImmune (U l.9926–9934): the template's, already asked above; a script's here.
  if (scriptHolds(unit, e.mechanic)) return true;
  if (!hasAttr(spell, ALWAYS_HIT) && e.aura && t.auras.includes(e.aura)) return true;
  return false;
}

/** Whether the unit is immune to effect `e` of the spell (an effect AddUnitTarget drops from the target's mask, S l.2414–2416). */
export function isImmuneToEffect(world: World, unit: Unit, spell: SpellInfo, e: EffectData, caster: Unit | null = null): boolean {
  const t = templateOf(world, unit);
  return t !== null ? immuneEffect(unit, t, spell, e) : caster !== null && refusesHarmful(world, unit, spell, e, caster);
}

/**
 * The harmful-apply immunity of a player (Unit::IsImmunedToSpellEffect, U l.9936–9957): an aura effect of a spell of a school in the misc of
 * a held MOD_IMMUNE_AURA_APPLY_SCHOOL 267 (Anti-Magic Shell 48707), from a caster who is not friendly to him or by a spell with
 * SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS; not with SPELL_ATTR3_ALWAYS_HIT or SPELL_ATTR2_NO_SCHOOL_IMMUNITIES. For the spells
 * the runner casts; a boss module's own debuffs do not ask it (docs/GAPS.md).
 */
function refusesHarmful(world: World, unit: Unit, spell: SpellInfo, e: EffectData, caster: Unit): boolean {
  if (!e.aura || !holdsAuraType(unit, [IMMUNE_AURA_APPLY_SCHOOL]) || hasAttr(spell, ALWAYS_HIT) || hasAttr(spell, NO_SCHOOL_IMMUNITIES)) return false;
  const covered = unit.auras.some((a) => recordOf(a.spell)?.effects.some((x) => x.aura === IMMUNE_AURA_APPLY_SCHOOL && (x.misc & spell.school) !== 0));
  return covered && (hasAttr(spell, HOSTILE_AND_FRIENDLY) || !friendlyTo(world, caster, unit));
}

/** SPELL_AURA_MECHANIC_IMMUNITY (SAD l.140). */
const MECHANIC_IMMUNITY_AURA = 77;
/** The aura that makes a player immune to a spell of this mechanic (U l.9845–9853): Fear Ward, Berserker Rage; the one with a charge last. */
export function mechanicWard(unit: Unit, mechanic: number | undefined): Aura | undefined {
  if (!mechanic) return undefined;
  const wards = unit.auras.filter((a) => a.since !== undefined && recordOf(a.spell)?.effects.some((e) => e.aura === MECHANIC_IMMUNITY_AURA && e.misc === mechanic));
  return wards.find((a) => a.charges === undefined) ?? wards[0];
}

/**
 * SpellHitResult's immunity (O l.3750–3772) for a hostile spell: Creature::IsImmunedToSpell (CR l.2308–2336: the spell's Mechanic,
 * every effect immune, then Unit::IsImmunedToSpell U l.9816–9885: the dispel type after NO_IMMUNITIES), then Unit::IsImmunedToSpell
 * with every effect (U l.915–952: one immune effect is enough with SPELL_ATTR4_NO_PARTIAL_IMMUNITY). A spell with no effect is immune
 * to the creature's check, as AzerothCore's loop leaves immunedToAllEffects true.
 */
export function isImmuneToSpell(world: World, unit: Unit, spell: SpellInfo, caster: Unit | null = null): boolean {
  const t = templateOf(world, unit);
  // A player (no template; U l.9816–9885): no ID, dispel, mechanic or effect immunity; SPELL_ATTR0_NO_IMMUNITIES hits unless he holds a
  // SPIRIT_OF_REDEMPTION aura (l.9835–9836; Spirit of Redemption's 27795, 17 Dec 2026); then, without SPELL_ATTR2_NO_SCHOOL_IMMUNITIES,
  // HasSchoolImmunityForMask with the spell's school mask (l.9876–9880). SpellHitResult's caster is the casting unit (U l.9893).
  if (!t && !hasAttr(spell, NO_IMMUNITIES) && mechanicWard(unit, spell.mechanic)) return true;
  if (!t) return auraImmune(unit) && (!hasAttr(spell, NO_IMMUNITIES) || holdsAuraType(unit, [SPIRIT_OF_REDEMPTION_AURA])) && !hasAttr(spell, NO_SCHOOL_IMMUNITIES) && hasSchoolImmunityForMask(world, unit, spell.school, caster, spell);
  if (holdsMechanic(t, spell.mechanic)) return true;
  if (spell.effects.every((e) => immuneEffect(unit, t, spell, e))) return true;
  if (hasAttr(spell, NO_IMMUNITIES)) return false;
  if (spell.dispel && Math.floor(t.dispel / 2 ** spell.dispel) % 2 === 1) return true;
  // Unit::IsImmunedToSpell's m_spellImmune[IMMUNITY_MECHANIC] for the spell's Mechanic (U l.9845–9853): a script's (the template's above).
  if (scriptHolds(unit, spell.mechanic)) return true;
  // Its held school immunities (Unit::IsImmunedToSpell l.9876–9880), as a player's.
  if (!hasAttr(spell, NO_SCHOOL_IMMUNITIES) && hasSchoolImmunityForMask(world, unit, spell.school, caster, spell)) return true;
  // One immune effect makes a SPELL_AURA_TRANSFORM spell immune (U l.9861–9862), any spell with SPELL_ATTR4_NO_PARTIAL_IMMUNITY (U l.938–939).
  const partly = spell.effects.some((e) => immuneEffect(unit, t, spell, e));
  return partly && (hasAttr(spell, NO_PARTIAL_IMMUNITY) || spell.effects.some((e) => e.aura === TRANSFORM));
}

/** isImmuneToSchoolMask for the physical school, of a player (a creature's template holds no school immunity): combat.ts's suppression. */
export const isImmuneToPhysical = (unit: Unit): boolean =>
  auraImmune(unit) && (schoolImmunitiesOf(unit).some((imm) => (imm.mask & 1) === 1) || damageImmunitiesOf(unit).some((imm) => (imm.mask & 1) === 1));

/**
 * A hit from outside the runner (combat.ts dealDamage and strike: a boss module's spell, a model's or a charmed stand-in's [I] hit) at a
 * player holding a school immunity, as the server would have asked it: a model's hit (spell 0) is a white swing, physical
 * (IsImmunedToDamageOrSchool, CalculateMeleeDamage U l.1734–1747); a module spell's tick or periodic spell IsImmunedToDamage
 * (HandlePeriodicDamageAurasTick SAE l.6312); a module spell's direct hit SpellHitResult's IsImmunedToSpell (O l.3755–3758), by the source.
 * Not a player: false (a creature's template holds no school immunity, templateOf).
 */
export function isImmuneToOutsideHit(world: World, source: Unit, victim: Unit, spell: number, tick: boolean): boolean {
  if (!auraImmune(victim) || (schoolImmunitiesOf(victim).length === 0 && damageImmunitiesOf(victim).length === 0)) return false;
  if (spell === 0) return isImmuneToSchoolMask(world, victim, 1);
  const info = moduleSpellInfo(spell);
  if (tick || isPeriodicDamage(info)) return isImmuneToDamage(world, victim, info, source);
  // A direct hit: SpellHitResult's IsImmunedToSpell, then for a spell of damage effects only IsImmunedToDamage (O l.3776); another spell's
  // damage is 0 against the damage immunity (DoAllEffectOnTarget S l.2889–2892): nothing taken either way.
  return isImmuneToSpell(world, victim, info, source) || isImmuneToDamage(world, victim, info, source);
}

/** The magic schools, SPELL_SCHOOL_MASK_MAGIC (SD l.300). */
const MAGIC = 126;
/**
 * A model's heal (spell 0, combat.ts heal) at a player holding a school immunity, by the healer: its spell is the model's [I] figure, a
 * heal of a magic school (holy or nature), so a school immunity the healer does not ignore (IgnoresSchoolImmunityFromFriendlyCaster: Cyclone
 * 33786's SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS) and that covers every magic school makes it immune whatever its school
 * (SpellHitResult O l.3755–3758, HasSchoolImmunityForMask U l.9666–9691). One covering some magic schools only is not built (an error).
 */
export function isImmuneToModelHeal(world: World, source: Unit, victim: Unit): boolean {
  if (!auraImmune(victim)) return false;
  let acc = 0;
  for (const imm of schoolImmunitiesOf(victim)) if (!ignoredByFriend(world, source, victim, imm)) acc |= imm.mask;
  if ((acc & MAGIC) === 0) return false;
  if ((acc & MAGIC) === MAGIC) return true;
  throw new Error(`${source.name}'s model heal at ${victim.name}, immune to the schools ${acc}: a model heal's school is not built`);
}
