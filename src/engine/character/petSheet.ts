// A hunter pet's sheet (S8a2 Tasks 2–3): Guardian::InitStatsForLevel (PET l.1069–1215) and Guardian::Update* (SS l.1189–1400), with the
// scaling auras' amounts from the owner (spell_hun_generic_scaling HUN l.172–302; spell_pet_hit_expertise_scalling SG l.520–600). The
// fields hold what AzerothCore's Creature code reads; melee.ts, swing.ts and damage.ts read it as they read a player's. The pet's own
// auras are its passives and talents (the sheet's `auraEffects`) and the runner auras it holds (with `since`): every change of either
// remakes the sheet (refreshPetSheet), as each aura handler recomputes the stat it moves.
import type { Aura, Unit, World } from "../types.ts";
import { AURA_EFFECTS, petDataOf, recordOf, scriptNamesOf, type PetData } from "../spells/data.ts";
import { addPct, AURA, auraEffectsOf, auraSum, heldAmount, heldSum, spellMod, type SpellModView } from "../spells/mods.ts";
import { totalModifier, totalMultiplier } from "../spells/stacking.ts";
import { auraHooks } from "../spells/hooks.ts";
import { healthPct, heldStamina, keepHealthPct } from "../spells/stamina.ts";
import { totalAttackPower, type CharacterInput, type Sheet, type Weapon } from "./sheet.ts";

const f = Math.fround;

/** SPELL_ATTR0_PASSIVE (SharedDefines.h): the pet's passive auras among its learnt spells and talents. */
const PASSIVE = 0x40;
/** The scaling auras (spell_pet_auras' family passives of skill line 270): 34902–34904 every 2 s (HUN l.244–249), 61017 every 3 s (SG l.571–578). */
export const PET_SCALING: Readonly<Record<number, number>> = { 34902: 2000, 34903: 2000, 34904: 2000, 61017: 3000,
  // A warlock pet's (spell_warl_generic_scaling WARL l.307–428: CalcPeriodic 2 s on every effect, l.378–382) and its hit (61013, SG l.571–578).
  34947: 2000, 34956: 2000, 34957: 2000, 34958: 2000, 61013: 3000 };
/**
 * Guardian::UpdateMaxHealth's and UpdateMaxPower's multiplicators by the pet's entry (SS l.1244–1273, l.1290–1305): the Felhunter's
 * 9.5 and 11.5 (NPC_FELHUNTER 417), the Imp's 8.4 and 4.95 (NPC_IMP 416, PetDefines.h l.96); the glyphed Water Elemental's 7.5 and 4.95
 * (NPC_WATER_ELEMENTAL_PERM 37994, SS l.1254–1256, l.1295–1298), the Felguard's 11.0 and 11.5
 * (NPC_FELGUARD 17252, SS l.1266–1268, l.1299–1304); every other entry 10 and 15 (the hunter pet's).
 */
const GUARDIAN_MULTIPLICATORS: Readonly<Record<number, readonly [number, number]>> = { 417: [9.5, 11.5], 416: [8.4, 4.95], 37994: [7.5, 4.95], 17252: [11, 11.5] };
/** NPC_IMP (PetDefines.h l.96): Guardian::UpdateAttackPowerAndDamage's "imp's attack power" (SS l.1327–1328). */
const NPC_IMP = 416;
/** UNIT_MOD_MANA's auras: MOD_INCREASE_ENERGY 35 (TOTAL_VALUE) and MOD_INCREASE_ENERGY_PERCENT 132 (TOTAL_PCT) of POWER_MANA 0 (SAE l.4511–4560). */
const MOD_INCREASE_ENERGY = 35, MOD_INCREASE_ENERGY_PERCENT = 132;
/** MOD_ATTACK_POWER_PCT 166, MOD_EXPERTISE 240, MOD_CRIT_PCT 290 (SAD). */
const MOD_ATTACK_POWER_PCT = 166, MOD_EXPERTISE = 240, MOD_CRIT_PCT = 290;
/** SPELL_HUNTER_PET_LEGGINGS_OF_BEAST_MASTERY (HUN enum): its +490 armour, +52 stamina and +70 AP are not built. */
const LEGGINGS_OF_BEAST_MASTERY = 38297;
/** SPELL_AURA_MOD_ATTACK_POWER_OF_STAT_PERCENT 268 (SAD l.331): Hunter vs. Wild (family 9, icon 3647, HUN l.219–221), not built. */
const MOD_ATTACK_POWER_OF_STAT_PERCENT = 268;

/**
 * The sheet's input: a pet is no class of character/sheet.ts, so `cls` "pet" makes sheetOf refuse it (a reader that rebuilds a player's
 * sheet from its input must branch for a pet).
 */
const PET_INPUT: CharacterInput = { cls: "pet", role: "melee", race: 0, icc: false };

/** The pet's data by its kind (pet.ts summonPet sets ai.petKind). */
export function petKindOf(pet: Unit): PetData {
  const kind = pet.ai.petKind;
  if (typeof kind !== "string") throw new Error(`${pet.name}: no pet kind (pet.ts summonPet)`);
  return petDataOf(kind);
}

/** SPELLMOD_EFFECT1 3, SPELLMOD_EFFECT2 12 (SharedDefines.h SpellModOp); SPELL_AURA_ADD_FLAT_MODIFIER 107; SPELL_SCHOOL_FROST 4. */
const SPELLMOD_EFFECT1 = 3, SPELLMOD_EFFECT2 = 12, ADD_FLAT_MODIFIER = 107, SCHOOL_FROST = 4;
/**
 * Improved Demonic Tactics' spell mods on the owner (spell_warl_improved_demonic_tactics WARL l.187–237; -54347, the Demonology premade's
 * rank 2 54348): SpellInfoCorrections (SIC l.1043–1051) makes effect 1 a copy of effect 0's DUMMY at TARGET_UNIT_CASTER and sets their misc to
 * SPELLMOD_EFFECT1 and SPELLMOD_EFFECT2; DoEffectCalcAmount gives effect 0 CalculatePct<int32, float>(PLAYER_SPELL_CRIT_PERCENTAGE1 + frost,
 * Effects[0].CalcValue()) and effect 1 the same of PLAYER_CRIT_PERCENTAGE (l.202–208: the float crit made int32 first, then int32(crit ×
 * pct / 100.0f), Util.h l.52–55); DoEffectCalcSpellMod makes each a SPELLMOD_FLAT of its misc with the mask flag96(0, 0x2000, 0), "Pet
 * Passive" (l.210–222): the pet's 35695 (MOD_SPELL_CRIT_CHANCE at effect 0, MOD_WEAPON_CRIT_PERCENT at effect 1) takes them through its
 * owner's ApplyEffectModifiers at its cast (the pet's GetSpellModOwner). The amount is recalculated every 10 s (l.196–200, l.224–228) but no
 * pet aura reads it again, so a pet's 35695 holds the amount of its summon: here the owner's sheet crit (its passives and the raid buffs it
 * assumes) [I: a crit aura the owner held at the last 10 s tick before the summon is not counted; none is held at a run's summon].
 */
function improvedDemonicTactics(owner: Unit): SpellModView[] {
  if (owner.kind !== "player" || !owner.sheet) return [];
  const talent = owner.sheet.auras.find((id) => scriptNamesOf(id).includes("spell_warl_improved_demonic_tactics"));
  if (talent === undefined) return [];
  const r = recordOf(talent)!;
  const e0 = r.effects.find((e) => e.i === 0)!;
  if (e0.dieSides > 1 || e0.perLevel) throw new Error(`spell ${talent}: a rolled or per-level CalcValue of Improved Demonic Tactics is not built`);
  const pct = f(e0.points);
  const amount = (crit: number): number => Math.trunc(f(f(Math.trunc(crit) * pct) / 100));
  const mod = (misc: number, value: number): SpellModView => ({ aura: ADD_FLAT_MODIFIER, amount: value, misc, family: r.family, classMask: [0, 0x2000, 0] });
  return [mod(SPELLMOD_EFFECT1, amount(owner.sheet.spellCritBySchool[SCHOOL_FROST]!)), mod(SPELLMOD_EFFECT2, amount(owner.sheet.meleeCrit))];
}

/**
 * The pet's passive auras: its family passives, its passive talents and its passive level-up spells (Avoidance 65220), each cast on the pet
 * when learned (Pet::addSpell PET l.1900–1901: any SPELL_ATTR0_PASSIVE spell; Dash, Rabid and Call of the Wild are cast).
 */
export const petPassives = (data: PetData): number[] =>
  [...new Set([...data.passives, ...data.talents, ...data.spells, ...(!data.guardian && data.entry === 26125 ? RISEN_GHOUL_PET_AURAS : [])])].filter((id) => ((recordOf(id)?.attributes ?? 0) & PASSIVE) !== 0);
/**
 * Guardian::InitStatsForLevel's AddAura list of NPC_RISEN_GHOUL as a Pet (PET l.1435–1458; Master of Ghouls, specs.ts PET_KINDS `ghoul`):
 * SPELL_ORC_RACIAL_COMMAND_DK 65221, SPELL_NIGHT_OF_THE_DEAD_AVOIDANCE 62137, SPELL_PET_SCALING_MASTER_03 67557 and _06 67561, all passive;
 * the scaling 01–03 are a guardian's only (`!IsPet()`, l.1450–1455): the Pet holds 54566 and 51996 as its family's passives
 * (CREATURE_FAMILY_GHOUL 40's skill line, Pet::LearnPetPassives PET l.2367–2386; the export's `passives`), and no 61697. Its
 * SPELL_RISEN_GHOUL_SELF_STUN 47466 is no passive: petSummon.ts applies it. 62137's amount: the owner's Night of the Dead 55623 (ADD_FLAT_
 * MODIFIER of family 15, icon 2718, effect 0) sets −Effects[EFFECT_2].CalcValue() (l.1444–1447), and 55623 has no effect 2 in Spell.dbc (two
 * effects; no spell_dbc row, no SpellInfoCorrections case): 0, the DBC's own amount, with the talent or without.
 */
const RISEN_GHOUL_PET_AURAS: readonly number[] = [65221, 62137, 67557, 67561];

/**
 * The owner's numbers the scaling scripts read: GetStat(STAT_STAMINA) with the stamina he holds in the fight (stamina.ts), GetResistance
 * (NORMAL) his armour, GetTotalAttackPowerValue(RANGED_ATTACK) and m_modRangedHitChance (sheet.rangedHit).
 */
function ownerStamina(owner: Unit): number {
  const s = owner.sheet!.staminaParts;
  return Math.trunc(((s.create + s.base) * s.basePct + s.total + heldStamina(owner)) * s.totalPct);
}

/**
 * The scaling auras' amounts, as their DoEffectCalcAmount hooks give them (each effect's index → amount):
 * - 34902 (HUN l.191–242): stamina CalculatePct(owner stamina, AddPct(45, Wild Hunt e0)); AP CalculatePct(int32(owner RAP), AddPct(22,
 *   Wild Hunt e1)); spell damage CalculatePct(int32(owner RAP), AddPct(12.87f, Wild Hunt e1)); Wild Hunt is GetDummyAuraEffect(
 *   SPELLFAMILY_PET 17, icon 3748) on the pet;
 * - 34903, 34904 (HUN l.176–189): 40 % of the owner's resistance of the effect's school, 35 % of his armour (misc 1); the sheet holds no
 *   resistances but armour (0 for the schools: GetResistance of a school with nothing in it);
 * - 61017 (SG l.526–567): a hunter owner's m_modRangedHitChance / 8 × 8 hit, × 17 spell hit, × 26 expertise, int32.
 */
export function scalingAmounts(pet: Unit, owner: Unit, spell: number, wildHunt: readonly [number, number]): number[] {
  const o = owner.sheet;
  if (!o) throw new Error(`${owner.name}: a pet's owner without a sheet`);
  if (spell === HIT_EXPERTISE_SCALING && owner.cls !== "hunter") return hitExpertiseScaling(owner);
  if (SHADOWFIEND_SCALING.has(spell)) return shadowfiendScaling(owner, spell);
  if (TREANT_SCALING.has(spell)) return treantScaling(owner, spell);
  if (FERAL_SPIRIT_SCALING.has(spell)) return feralSpiritScaling(owner, spell);
  if (MIRROR_IMAGE_SCALING.has(spell)) return mirrorImageScaling(owner, spell);
  if (DK_PET_SCALING.has(spell)) return dkPetScaling(pet, owner, spell);
  if (spell === PET_SCALING_MASTER_03) return intellectSpiritScaling(owner, spell);
  if (spell === PET_SCALING_MASTER_06) return spellHitExpertiseScaling(owner);
  if (spell === ARMY_OF_THE_DEAD_PASSIVE) return armyPassiveScaling(owner, spell);
  if (owner.cls === "warlock") return warlockScaling(owner, spell, pet);
  if (owner.cls !== "hunter") throw new Error(`${pet.name}: the scaling of a ${owner.cls ?? owner.kind}'s pet (SG l.537–541: by power type) is not built`);
  if (o.auras.includes(LEGGINGS_OF_BEAST_MASTERY) || owner.auras.some((a) => a.spell === LEGGINGS_OF_BEAST_MASTERY)) throw new Error(`${owner.name}: the Leggings of Beast Mastery's pet bonus (HUN l.184–187, 205–208, 225–228) is not built`);
  const pct = (base: number, p: number): number => Math.trunc(f(f(base * f(p)) / 100)); // CalculatePct, Util.h l.52–55
  const addPctInt = (base: number, p: number): number => base + pct(base, p);           // AddPct on an int32, Util.h l.58–61
  const ownerRap = (): number => f(totalAttackPower({ attackPowerFields: o.rangedAttackPowerFields }));
  const rap = (): number => Math.max(0, Math.trunc(ownerRap()));
  // The AP part's Hunter vs. Wild (HUN l.217–221; the Survival Hunter, 17 Dec 2026): the owner's first MOD_ATTACK_POWER_OF_STAT_PERCENT of
  // the hunter's family with SpellIconID 3647 on effect 0 (GetAuraEffect(type, family, icon, EFFECT_0)) adds CalculatePct(GetStat(STAT_STAMINA),
  // its amount) to the float ranged attack power before the 22 %. The spell damage part (l.235–246) has none of it.
  const apRap = (): number => {
    const hvw = auraEffectsOf(owner).find((e) => e.i === 0 && e.aura === MOD_ATTACK_POWER_OF_STAT_PERCENT && e.family === 9 && recordOf(e.spell)?.icon === 3647);
    const ap = hvw ? f(ownerRap() + f(f(ownerStamina(owner) * hvw.amount) / 100)) : ownerRap();
    return Math.max(0, Math.trunc(ap));
  };
  switch (spell) {
    case 34902: {
      const sp = addPct(f(12.87), wildHunt[1]);                                                 // AddPct(float modifier, …)
      return [pct(Math.max(0, ownerStamina(owner)), addPctInt(45, wildHunt[0])), pct(apRap(), addPctInt(22, wildHunt[1])), Math.trunc(f(f(rap() * sp) / 100))];
    }
    case 34903: case 34904: {
      const record = recordOf(spell)!;
      return record.effects.map((e) => (e.misc === 1 ? pct(Math.max(0, o.armor), 35) : 0));
    }
    case 61017: {
      const ratio = (max: number) => Math.trunc(f(f(f(o.rangedHit) / 8) * max));               // CalculatePercent(hit, 8, max), SG l.526–529
      return [ratio(8), ratio(17), ratio(26)];
    }
    default: throw new Error(`spell ${spell}: not a pet scaling aura`);
  }
}

/**
 * A warlock pet's scaling auras (spell_warl_generic_scaling WARL l.307–428, spell_pet_hit_expertise_scalling SG l.520–600):
 * - MOD_STAT (34947 e0 stamina, 34956 e0 intellect; l.326–335): CalculatePct(max(0, owner GetStat), 75 for stamina, else 30);
 * - MOD_RESISTANCE (34956 e1–2, 34957, 34958 e0; l.311–324): CalculatePct(max(0, owner GetResistance(mask)), 35 for armour, else 40); the
 *   Void Star Talisman's +130 is not built (an error);
 * - MOD_ATTACK_POWER (34947 e1; l.337–359): 57 % and MOD_DAMAGE_DONE (34947 e2; l.361–375): 15 % of max(owner
 *   SpellBaseDamageBonusDone(FIRE), (SHADOW)); a Felguard's AP adds its owner's Glyph of Felguard (felguardGlyph);
 * - every other effect has no calculation: its DBC points (0);
 * - 61013 (SG l.526–567): a mana owner's m_modSpellHitChance / 17 × 8 hit, × 17 spell hit, × 26 expertise, int32.
 */
const VOID_STAR_TALISMAN = 37386;
/** NPC_FELGUARD (PetDefines.h l.101) and SPELL_GLYPH_OF_FELGUARD (l.153). */
export const NPC_FELGUARD = 17252, GLYPH_OF_FELGUARD = 56246;
/** The owner's Glyph of Felguard amount (GetAuraEffect(SPELL_GLYPH_OF_FELGUARD, EFFECT_0)), for a Felguard pet; 0 otherwise. */
function felguardGlyphAmount(pet: Unit, owner: Unit): number {
  if (pet.ai.petKind === undefined || petKindOf(pet).entry !== NPC_FELGUARD) return 0;
  return auraEffectsOf(owner).find((e) => e.spell === GLYPH_OF_FELGUARD && e.i === 0)?.amount ?? 0;
}
/**
 * The Glyph of Felguard (spell_warl_generic_scaling::CalculateAPAmount WARL l.350–357, "99% sure this is a HACK"): for NPC_FELGUARD with the
 * owner's glyph, amount += CalculatePct(pet->GetTotalAuraModValue(UNIT_MOD_ATTACK_POWER) − aurEff->GetAmount() + amount, glyph amount):
 * GetTotalAuraModValue (U l.11868–11884) is (BASE_VALUE × BASE_PCT + TOTAL_VALUE) × TOTAL_PCT in float, 0 for a TOTAL_PCT of 0 or less; the
 * pet's sheet holds those fields (BASE_PCT 1), its TOTAL_VALUE with this effect's current amount, which the formula takes back off. CalculatePct
 * of a float stays float (Util.h l.52–55); `amount +=` truncates to int32. Without a sheet yet (the apply at the summon) it is 0 here; petSheet
 * takes the second pass (AuraEffect's constructor reads its own m_amount uninitialised there, SAE l.384–393 [I]: we take 0, the value the
 * periodic recalculation every 2 s keeps).
 */
function felguardGlyph(pet: Unit, owner: Unit, i: number, amount: number): number {
  const glyph = felguardGlyphAmount(pet, owner);
  if (!glyph || !pet.sheet) return amount;
  const fields = pet.sheet.attackPowerFields;
  const totalPct = f(1 + fields.multiplier);
  const total = totalPct <= 0 ? 0 : f(f(fields.base + fields.mods) * totalPct);
  const old = (pet.ai.petScaling as Record<number, number[]> | undefined)?.[34947]?.[i] ?? 0;
  const base = f(f(total - old) + amount);
  return Math.trunc(f(amount + f(f(base * glyph) / 100)));
}
function warlockScaling(owner: Unit, spell: number, pet: Unit): number[] {
  const o = owner.sheet!;
  if (o.auras.includes(VOID_STAR_TALISMAN) || owner.auras.some((a) => a.spell === VOID_STAR_TALISMAN)) throw new Error(`${owner.name}: the Void Star Talisman's pet resistances (WARL l.318–322) are not built`);
  const pct = (base: number, p: number): number => Math.trunc(f(f(base * f(p)) / 100));        // CalculatePct, Util.h l.52–55
  // SpellBaseDamageBonusDone of a school (U l.8847–8879): the sheet's spell power (its passives) and the held MOD_DAMAGE_DONE of that school
  // needing no item (damage.ts spellPowerShare's reading).
  const power = (mask: number): number => Math.trunc(o.spellPower) + heldSum(owner, AURA.MOD_DAMAGE_DONE, (e) => (e.misc & mask) !== 0 && e.itemClass === -1);
  const spellPower = (): number => Math.max(0, Math.max(power(4), power(32)));
  const record = recordOf(spell)!;
  if (spell === 61013) {
    const ratio = (max: number) => Math.trunc(f(f(f(o.spellHit) / 17) * max));                // CalculatePercent(hit, 17, max), SG l.526–529
    return [ratio(8), ratio(17), ratio(26)];
  }
  return record.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.aura === AURA.MOD_STAT && (spell === 34947 || spell === 34956)) {
      const stat = e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!;
      return pct(Math.max(0, stat), e.misc === 2 ? 75 : 30);
    }
    if (e.aura === AURA.MOD_RESISTANCE && spell !== 34947) {
      // GetResistance(mask) of a single school: its index in the sheet's resistances (armour first).
      const school = 31 - Math.clz32(e.misc);
      if (e.misc !== 1 << school) throw new Error(`spell ${spell} effect ${e.i}: a resistance of several schools`);
      return pct(Math.max(0, o.resistances[school] ?? 0), school === 0 ? 35 : 40);
    }
    if (spell === 34947 && e.aura === AURA.MOD_ATTACK_POWER) return felguardGlyph(pet, owner, e.i, pct(spellPower(), 57));
    if (spell === 34947 && e.aura === AURA.MOD_DAMAGE_DONE) return pct(spellPower(), 15);
    return e.points;
  });
}

/** SPELL_HUNTER_PET_SCALING_04 61017 (PetDefines.h l.142): the guardians' hit and expertise as well (PET l.1316, l.1331, l.1345, l.1362). */
const HIT_EXPERTISE_SCALING = 61017;
/**
 * 61017 of a non-hunter's guardian (spell_pet_hit_expertise_scalling SG l.523–600, by GetSpellModOwner: a guardian's owner, U l.12636–12650):
 * a mana user's m_modSpellHitChance / 17 × 8 hit, × 17 spell hit, × 26 expertise; anyone else's m_modMeleeHitChance / 8 × the same (SG
 * l.531–563), int32. The owner's power type is his runner's (CasterState.powerType).
 */
function hitExpertiseScaling(owner: Unit): number[] {
  const o = owner.sheet!;
  const power = (owner.ai.caster as { powerType?: number } | undefined)?.powerType;
  if (power === undefined) throw new Error(`${owner.name}: a guardian's 61017 needs its owner's power type (getPowerType, SG l.537): an owner on the runner`);
  const [hit, cap] = power === 0 ? [o.spellHit, 17] : [o.meleeHit, 8];
  const ratio = (max: number) => Math.trunc(f(f(f(hit) / cap) * max));                         // CalculatePercent(hit, cap, max), SG l.526–529
  return [ratio(8), ratio(17), ratio(26)];
}

/** SPELL_SHADOWFIEND_SCALING_01–04 35661–35664 (PetDefines.h l.177–180; spell_dbc rows, read 17 Dec 2026). */
export const SHADOWFIEND_SCALING: ReadonlySet<number> = new Set([35661, 35662, 35663, 35664]);
/**
 * The Shadowfiend's scaling (spell_pri_shadowfiend_scaling PRI l.96–170), its DoEffectCalcAmount hooks on the owner (GetUnitOwner()->GetOwner()):
 * - MOD_RESISTANCE of 35662–35664 (l.100–109, registered for all but 35661, l.156–157): CalculatePct(max(0, owner GetResistance(mask)), 35
 *   for armour, 40 for a magic school);
 * - MOD_STAT of 35661 and 35662 (l.111–119, l.159–160): CalculatePct(max(0, owner GetStat(stat)), 65 for stamina, 30 otherwise);
 * - MOD_ATTACK_POWER of 35661 (l.121–129): CalculatePct(max(0, owner SpellBaseDamageBonusDone(SHADOW)), 300);
 * - MOD_DAMAGE_DONE of 35661 (l.131–143): CalculatePct(max(0, the same), 30) (PLAYER_PET_SPELL_POWER is the client's field only).
 * No CalcPeriodic: the amounts stay as at the apply. OnEffectApply's ApplySpellImmune (l.145–152: IMMUNITY_STATE of each aura type, MOD_ATTACK_
 * POWER_PCT and MOD_TOTAL_STAT_PERCENTAGE to positive spells) keeps the raid's buffs of those types off it: no buff reaches a guardian in the
 * engine (raidBuffs.ts provides players only).
 */
function shadowfiendScaling(owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  const shadow = Math.max(0, ownerSpellBase(owner, 32));
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.aura === AURA.MOD_RESISTANCE && spell !== 35661) return ownerResistanceShare(o, spell, e);
    if (e.aura === AURA.MOD_STAT && (spell === 35661 || spell === 35662)) return pct(Math.max(0, e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!), e.misc === 2 ? 65 : 30);
    if (e.aura === AURA.MOD_ATTACK_POWER && spell === 35661) return pct(shadow, 300);
    if (e.aura === AURA.MOD_DAMAGE_DONE && spell === 35661) return pct(shadow, 30);
    throw new Error(`spell ${spell} effect ${e.i}: aura ${e.aura} without spell_pri_shadowfiend_scaling's amount`);
  });
}

/** CalculatePct on an int32 (Util.h l.52–55). */
const pct = (base: number, p: number): number => Math.trunc(f(f(base * f(p)) / 100));
/**
 * SpellBaseDamageBonusDone of a school mask of the owner (U l.8847–8877): damage.ts spellBaseDamageBonusDone's reading (the sheet's spell
 * power and the held MOD_DAMAGE_DONE of the school needing no item), not imported: damage.ts reaches this module.
 */
function ownerSpellBase(owner: Unit, mask: number): number {
  const { sheet, ...fight } = owner;
  const held = owner.auras.length === 0 ? 0 : auraSum(fight, AURA.MOD_DAMAGE_DONE, (e) => (e.misc & mask) !== 0 && e.itemClass === -1 && recordOf(e.spell)?.itemInventoryMask === 0);
  return Math.trunc(sheet!.spellPower) + held;
}
/** The guardians' resistance share (PRI l.100–109, DRU l.378–387, SHA l.211–220): CalculatePct(max(0, owner GetResistance(mask)), 35 for armour, 40 else). */
function ownerResistanceShare(o: Sheet, spell: number, e: { i: number; misc: number }): number {
  const school = 31 - Math.clz32(e.misc);
  if (e.misc !== 1 << school) throw new Error(`spell ${spell} effect ${e.i}: a resistance of several schools`);
  return pct(Math.max(0, o.resistances[school] ?? 0), school === 0 ? 35 : 40);
}

/** SPELL_TREANT_SCALING_01–04 35669–35672 (PetDefines.h; spell_dbc rows, read 17 Dec 2026). */
export const TREANT_SCALING: ReadonlySet<number> = new Set([35669, 35670, 35671, 35672]);
/**
 * The treant's scaling (spell_dru_treant_scaling DRU l.374–449), its DoEffectCalcAmount hooks on the owner (GetUnitOwner()->GetOwner()):
 * - MOD_RESISTANCE of 35670–35672 (l.378–387, registered for all but 35669, l.438–439): 35 % of armour, 40 % of a magic school;
 * - MOD_STAT of 35669 and 35670 (l.389–397, l.441–442): CalculatePct(max(0, owner GetStat(stat)), 30);
 * - MOD_ATTACK_POWER of 35669 (l.399–411): CalculatePct(max(0, owner SpellBaseDamageBonusDone(NATURE)), 105), with AddPct of the owner's
 *   Brambles (GetAuraEffect(ADD_FLAT_MODIFIER, SPELLFAMILY_DRUID, icon 53, effect 2)): not built, an error (no premade has the talent);
 * - MOD_DAMAGE_DONE of 35669 (l.413–425): CalculatePct(max(0, the same), 15).
 * No CalcPeriodic. OnEffectApply's immunity (l.427–434) as the Shadowfiend's: no buff reaches a guardian in the engine.
 */
function treantScaling(owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  const brambles = o.auras.concat(owner.auras.map((a) => a.spell)).some((id) => {
    const r = recordOf(id);
    return r?.family === 7 && r.icon === 53 && r.effects.some((e) => e.i === 2 && AURA_EFFECTS.has(e.effect) && e.aura === AURA.ADD_FLAT_MODIFIER);
  });
  if (brambles) throw new Error(`${owner.name}: Brambles' share of the treant's attack power (DRU l.407–409) is not built`);
  const nature = Math.max(0, ownerSpellBase(owner, 8));
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.aura === AURA.MOD_RESISTANCE && spell !== 35669) return ownerResistanceShare(o, spell, e);
    if (e.aura === AURA.MOD_STAT && (spell === 35669 || spell === 35670)) return pct(Math.max(0, e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!), 30);
    if (e.aura === AURA.MOD_ATTACK_POWER && spell === 35669) return pct(nature, 105);
    if (e.aura === AURA.MOD_DAMAGE_DONE && spell === 35669) return pct(nature, 15);
    throw new Error(`spell ${spell} effect ${e.i}: aura ${e.aura} without spell_dru_treant_scaling's amount`);
  });
}

/** SPELL_FERAL_SPIRIT_SCALING_01–03 35674–35676 (PetDefines.h; spell_dbc rows, read 17 Dec 2026). */
export const FERAL_SPIRIT_SCALING: ReadonlySet<number> = new Set([35674, 35675, 35676]);
/** SPELL_SHAMAN_GLYPH_OF_FERAL_SPIRIT (SHA l.34). */
const GLYPH_OF_FERAL_SPIRIT = 63271;
/**
 * The Feral Spirit's scaling (spell_sha_feral_spirit_scaling SHA l.207–315), its DoEffectCalcAmount hooks on the owner (GetUnitOwner()->GetOwner()),
 * registered by m_scriptSpellId (l.295–304):
 * - 35675's MOD_RESISTANCE (l.211–220): CalculatePct(max(0, owner GetResistance(mask)), 35 for armour, 40 for a magic school);
 * - 35674's MOD_STAT (l.222–230): CalculatePct(max(0, owner GetStat(stat)), 30); its MOD_ATTACK_POWER (l.232–243) and MOD_DAMAGE_DONE (l.245–260):
 *   CalculatePct(max(0, owner GetTotalAttackPowerValue(BASE_ATTACK)), 30 + the owner's Glyph of Feral Spirit 63271 effect 0 amount);
 * - 35676 has no amount hook: its MOD_RESISTANCE effects (shadow, arcane, armour) keep the DBC's 0, as each periodic RecalculateAmount does.
 * Each effect ticks every 1 s (CalcPeriodic l.272–276; scripts/shaman.ts), recalculated from the owner (HandlePeriodic l.278–292).
 */
function feralSpiritScaling(owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  const glyph = o.auras.includes(GLYPH_OF_FERAL_SPIRIT) || owner.auras.some((a) => a.spell === GLYPH_OF_FERAL_SPIRIT)
    ? recordOf(GLYPH_OF_FERAL_SPIRIT)!.effects.find((e) => e.i === 0)!.points : 0;
  const ap = Math.max(0, Math.trunc(totalAttackPower(o)));
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (spell === 35675 && e.aura === AURA.MOD_RESISTANCE) return ownerResistanceShare(o, spell, e);
    if (spell === 35674 && e.aura === AURA.MOD_STAT) return pct(Math.max(0, e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!), 30);
    if (spell === 35674 && (e.aura === AURA.MOD_ATTACK_POWER || e.aura === AURA.MOD_DAMAGE_DONE)) return pct(ap, 30 + glyph);
    if (spell === 35676) return e.points;
    throw new Error(`spell ${spell} effect ${e.i}: aura ${e.aura} without spell_sha_feral_spirit_scaling's amount`);
  });
}

/** SPELL_MAGE_PET_SCALING_01–04 35657–35660 (PetDefines.h; spell_dbc rows, read 17 Dec 2026). */
export const MIRROR_IMAGE_SCALING: ReadonlySet<number> = new Set([35657, 35658, 35659, 35660]);
/**
 * The Mirror Image's scaling (spell_mage_pet_scaling, spell_mage.cpp "MAG" l.260–368), its DoEffectCalcAmount hooks on the owner
 * (GetUnitOwner()->GetOwner()), registered by m_scriptSpellId (l.351–361):
 * - MOD_RESISTANCE of all but 35657 (l.264–273): CalculatePct(max(0, owner GetResistance(mask)), 35 for armour, 40 for a magic school);
 * - MOD_STAT of 35657 and 35658 (l.275–283): CalculatePct(max(0, owner GetStat(stat)), 30);
 * - MOD_ATTACK_POWER of 35657 (l.285–288): the hook leaves the amount, the DBC's value;
 * - MOD_DAMAGE_DONE of 35657 (l.290–302): CalculatePct(max(0, owner SpellBaseDamageBonusDone(FROST)), 33) (PLAYER_PET_SPELL_POWER is the
 *   client's field only).
 * No periodic recalculation for the images: CalcPeriodic (l.316–323) makes it periodic only for IsPet, which a guardian is not; the glyphed
 * Water Elemental, a Pet, recalculates every 2 s (HandlePeriodic l.325–349; scripts/mageWaterElemental.ts). OnEffectApply's immunity
 * (l.304–314, a non-Pet's only) as the Shadowfiend's: no buff reaches a guardian in the engine.
 */
function mirrorImageScaling(owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  const frost = Math.max(0, ownerSpellBase(owner, 16));
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.aura === AURA.MOD_RESISTANCE && spell !== 35657) return ownerResistanceShare(o, spell, e);
    if (e.aura === AURA.MOD_STAT && (spell === 35657 || spell === 35658)) return pct(Math.max(0, e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!), 30);
    if (e.aura === AURA.MOD_ATTACK_POWER && spell === 35657) return e.points;
    if (e.aura === AURA.MOD_DAMAGE_DONE && spell === 35657) return pct(frost, 33);
    throw new Error(`spell ${spell} effect ${e.i}: aura ${e.aura} without spell_mage_pet_scaling's amount`);
  });
}

/** SPELL_DK_PET_SCALING_01–03 54566, 51996, 61697 (PetDefines.h; spell_dk_pet_scaling, DK l.785–928). */
export const DK_PET_SCALING: ReadonlySet<number> = new Set([54566, 51996, 61697]);
/** SPELL_PET_SCALING_MASTER_03 67557, _06 67561 (PetDefines.h), SPELL_DK_ARMY_OF_THE_DEAD_PASSIVE 49040 (PetDefines.h l.201). */
export const PET_SCALING_MASTER_03 = 67557, PET_SCALING_MASTER_06 = 67561, ARMY_OF_THE_DEAD_PASSIVE = 49040;
/** NPC_RISEN_GHOUL 26125 (PetDefines.h l.122). */
const NPC_RISEN_GHOUL = 26125;
/** NPC_EBON_GARGOYLE 27829 (PetDefines.h l.124). */
const NPC_EBON_GARGOYLE = 27829;
/** Impurity: GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, 1986, EFFECT_0) (DK l.836); SPELL_AURA_DUMMY 4 (SAD). */
const IMPURITY_ICON = 1986, AURA_DUMMY = 4;
/** Unit::IsPetGhoul (TemporarySummon.h l.95): the Risen Ghoul 26125 and 30230. */
const PET_GHOULS: ReadonlySet<number> = new Set([26125, 30230]);
/** SPELL_DK_GLYPH_OF_THE_GHOUL 58686 (DK enum); Ravenous Dead: GetAuraEffect(MOD_TOTAL_STAT_PERCENTAGE, SPELLFAMILY_DEATHKNIGHT 15, icon 3010, 0). */
const GLYPH_OF_THE_GHOUL = 58686, FAMILY_DEATHKNIGHT = 15, RAVENOUS_DEAD_ICON = 3010;
/** SPELL_AURA_MELEE_SLOW 193, SPELL_AURA_MOD_TARGET_RESISTANCE 123 (SAD). */
const MELEE_SLOW = 193, MOD_TARGET_RESISTANCE = 123;
/** SPELL_SCHOOL_MASK_SPELL 126 (SharedDefines.h): every school but the physical. */
const SCHOOL_MASK_SPELL = 126;
/**
 * What the scaling scripts read from the owner that this module cannot reach without an import cycle: m_modAttackSpeedPct[BASE_ATTACK] with
 * the held haste (spells/swing.ts attackSpeedOf), set by ghouls.ts.
 */
export const scalingHooks: { meleeSpeedPct?: (owner: Unit) => number } = {};

/** The owner's aura effects of one type, the sheet's and the held ones, as GetAuraEffect finds them (by spell, family and icon). */
function ownerAuraEffect(owner: Unit, aura: number, family: number, icon: number, index: number): { spell: number; amount: number } | null {
  const o = owner.sheet!;
  const fromSheet = o.auraEffects.find((e) => e.aura === aura && e.i === index && recordOf(e.spell)?.family === family && recordOf(e.spell)?.icon === icon);
  if (fromSheet) return { spell: fromSheet.spell, amount: fromSheet.amount };
  const held = owner.auras.find((a) => { const r = recordOf(a.spell); return r?.family === family && r.icon === icon && r.effects.some((e) => e.i === index && AURA_EFFECTS.has(e.effect) && e.aura === aura); });
  if (held) throw new Error(`${owner.name}: a held ${held.spell} read by a ghoul's scaling (GetAuraEffect) is not built`);
  return null;
}

/**
 * The Death Knight's guardian scaling (spell_dk_pet_scaling DK l.785–928), its DoEffectCalcAmount hooks on the owner (GetUnitOwner()->GetOwner()),
 * registered by m_scriptSpellId (l.909–919):
 * - 54566's MOD_STAT (CalculateStatAmount l.792–823): for the Risen Ghoul CalculatePct(max(0, owner GetStat(stat)), 70 for strength, 30
 *   otherwise), the modifier first AddPct'ed by the owner's Ravenous Dead (its effect 1, l.812–816) and raised by his Glyph of the Ghoul's
 *   effect 0 amount (l.818–820); for the Ebon Gargoyle's stamina CalculatePct(max(0, owner GetStat(STAMINA)), 30) (l.799–803); for any other
 *   entry or stat the DBC's amount (l.797–804: the hook returns);
 * - 54566's MOD_DAMAGE_DONE (CalculateSPAmount l.825–845): for the Ebon Gargoyle CalculatePct(max(0, int32 owner GetTotalAttackPowerValue
 *   (BASE_ATTACK)), 75 AddPct'ed by the owner's Impurity amount, l.836–837), the sheet's attack power as the Army's (no held attack power is
 *   read [I]); else the DBC's;
 * - 51996's MELEE_SLOW (CalculateHasteAmount l.847–856): int32((1 / clamp(owner m_modAttackSpeedPct[BASE_ATTACK], 1e-6, 1) − 1) × 100);
 * - every other effect has no hook: the DBC's amount (0).
 * No CalcPeriodic for a guardian (l.880–887: IsPet only; the pet ghoul's 2 s recalculation is scripts/ghoulPet.ts). OnEffectApply's immunities (l.858–878: the haste auras, and for a non-Pet MOD_STAT,
 * MOD_TOTAL_STAT_PERCENTAGE, MOD_ATTACK_POWER(_PCT) to positive spells) as the Shadowfiend's: no buff reaches a guardian in the engine.
 */
function dkPetScaling(pet: Unit, owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  const ghoul = petKindOf(pet).entry === NPC_RISEN_GHOUL, gargoyle = petKindOf(pet).entry === NPC_EBON_GARGOYLE;
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (spell === 54566 && e.aura === AURA.MOD_STAT && ghoul) {
      let modifier = e.misc === 0 ? 70 : 30;
      const ravenous = ownerAuraEffect(owner, AURA.MOD_TOTAL_STAT_PERCENTAGE, FAMILY_DEATHKNIGHT, RAVENOUS_DEAD_ICON, 0);
      if (ravenous) modifier += pct(modifier, recordOf(ravenous.spell)!.effects.find((x) => x.i === 1)!.points);  // AddPct(int32, CalcValue())
      const glyph = o.auras.includes(GLYPH_OF_THE_GHOUL) ? recordOf(GLYPH_OF_THE_GHOUL)!.effects.find((x) => x.i === 0)!.points : 0;
      if (owner.auras.some((a) => a.spell === GLYPH_OF_THE_GHOUL)) throw new Error(`${owner.name}: a held Glyph of the Ghoul is not built`);
      return pct(Math.max(0, e.misc === 2 ? ownerStamina(owner) : o.stats[e.misc]!), modifier + glyph);
    }
    if (spell === 54566 && e.aura === AURA.MOD_STAT && gargoyle && e.misc === 2) return pct(Math.max(0, ownerStamina(owner)), 30);
    if (spell === 54566 && e.aura === AURA.MOD_DAMAGE_DONE && gargoyle) {
      let modifier = 75;
      const impurity = ownerAuraEffect(owner, AURA_DUMMY, FAMILY_DEATHKNIGHT, IMPURITY_ICON, 0);
      if (impurity) modifier += pct(modifier, impurity.amount);  // AddPct(int32, GetAmount())
      return pct(Math.max(0, Math.trunc(totalAttackPower(o))), modifier);
    }
    if (spell === 51996 && e.aura === MELEE_SLOW) {
      if (!scalingHooks.meleeSpeedPct) throw new Error(`spell ${spell}: the owner's m_modAttackSpeedPct (ghouls.ts scalingHooks) is not set`);
      const speed = Math.min(1, Math.max(f(1e-6), scalingHooks.meleeSpeedPct(owner)));
      return Math.trunc(f(f(f(1 / speed) - 1) * 100));
    }
    return e.points;
  });
}

/**
 * spell_pet_intellect_spirit_resilience_scaling (spell_generic.cpp "SG" l.5504–5550) on the spell mod owner (GetSpellModOwner: a guardian's
 * owner): MOD_STAT intellect and spirit CalculatePct(max(0, GetStat), 30) (l.5508–5518); effect 2's resilience has no hook (l.5543–5544): the
 * DBC's. No CalcPeriodic for a guardian (l.5525–5532).
 */
function intellectSpiritScaling(owner: Unit, spell: number): number[] {
  const o = owner.sheet!;
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.aura === AURA.MOD_STAT && (e.misc === 3 || e.misc === 4) && e.i <= 1) return pct(Math.max(0, o.stats[e.misc]!), 30);
    return e.points;
  });
}

/**
 * spell_pet_spellhit_expertise_spellpen_scaling (SG l.5553–5609) on the spell mod owner: MOD_SPELL_HIT_CHANCE CalculatePercent(owner
 * m_modMeleeHitChance, 8, 17) and MOD_EXPERTISE (…, 8, 26) (l.5557–5572: (hit / cap) × max as int32), MOD_TARGET_RESISTANCE the owner's
 * GetTotalAuraModifierByMiscMask(MOD_TARGET_RESISTANCE, SPELL_SCHOOL_MASK_SPELL) (l.5574–5578). No CalcPeriodic for a guardian (l.5585–5592).
 */
function spellHitExpertiseScaling(owner: Unit): number[] {
  const o = owner.sheet!;
  const ratio = (max: number) => Math.trunc(f(f(f(o.meleeHit) / 8) * max));
  const { sheet, ...fight } = owner;
  const pen = o.auraEffects.filter((e) => e.aura === MOD_TARGET_RESISTANCE && (e.misc & SCHOOL_MASK_SPELL) !== 0).reduce((a, e) => a + e.amount, 0)
    + (owner.auras.length === 0 ? 0 : auraSum(fight, MOD_TARGET_RESISTANCE, (e) => (e.misc & SCHOOL_MASK_SPELL) !== 0));
  void sheet;
  return [ratio(17), ratio(26), pen];
}

/**
 * spell_dk_army_of_the_dead_passive (DK l.2419–2482) on the owner (GetUnitOwner()->GetOwner()): MOD_ATTACK_POWER and MOD_DAMAGE_DONE
 * CalculatePct(max(0, owner GetTotalAttackPowerValue(BASE_ATTACK)), 6.5f) (l.2423–2442), MOD_INCREASE_HEALTH CountPctFromMaxHealth(20) of the
 * owner (l.2430–2435: CalculatePct(GetMaxHealth(), 20)). No CalcPeriodic for a guardian (l.2459–2466). OnEffectApply's immunities (l.2444–2457:
 * the stat and attack power buffs, Heroism 32182 and Bloodlust 2825 by id) as the Shadowfiend's: no buff reaches a guardian in the engine.
 */
function armyPassiveScaling(owner: Unit, spell: number): number[] {
  const ap = Math.max(0, Math.trunc(totalAttackPower(owner.sheet!)));
  return recordOf(spell)!.effects.map((e) => {
    if (!AURA_EFFECTS.has(e.effect)) return 0;
    if (e.i === 0 && e.aura === AURA.MOD_ATTACK_POWER) return pct(ap, 6.5);
    if (e.i === 1 && e.aura === AURA.MOD_INCREASE_HEALTH) return pct(owner.maxHp, 20);
    if (e.i === 2 && e.aura === AURA.MOD_DAMAGE_DONE) return pct(ap, 6.5);
    throw new Error(`spell ${spell} effect ${e.i}: aura ${e.aura} without spell_dk_army_of_the_dead_passive's amount`);
  });
}

/** The scaling auras whose amounts a script computes from the owner (scalingAmounts): the periodic ones (PET_SCALING) and the guardians'. */
const SCALED: ReadonlySet<number> = new Set([...Object.keys(PET_SCALING).map(Number), ...SHADOWFIEND_SCALING, ...TREANT_SCALING, ...FERAL_SPIRIT_SCALING, ...MIRROR_IMAGE_SCALING,
  ...DK_PET_SCALING, PET_SCALING_MASTER_03, PET_SCALING_MASTER_06, ARMY_OF_THE_DEAD_PASSIVE]);

/** The pet's current scaling amounts (ai.petScaling, by spell), set at the summon and at each periodic recalculation. */
export const scalingOf = (pet: Unit): Record<number, number[]> => {
  const s = pet.ai.petScaling as Record<number, number[]> | undefined;
  if (!s) throw new Error(`${pet.name}: no scaling amounts (pet.ts summonPet)`);
  return s;
};

/**
 * GetDummyAuraEffect(SPELLFAMILY_PET, 3748, EFFECT_0/1): Wild Hunt's two amounts on the pet, or 0 without it (HUN l.198–200, l.214–216).
 * After SIC l.624–631 both effects are APPLY_AURA DUMMY.
 */
export function wildHuntOf(data: PetData): [number, number] {
  const id = petPassives(data).find((s) => { const r = recordOf(s); return r?.family === 17 && r.icon === 3748; });
  if (id === undefined) return [0, 0];
  const r = recordOf(id)!;
  const amount = (i: number) => { const e = r.effects.find((x) => x.i === i); if (!e || e.aura !== AURA.DUMMY) throw new Error(`Wild Hunt ${id} effect ${i}: not a DUMMY aura (SIC l.624–631)`); return e.points; };
  return [amount(0), amount(1)];
}

/** Each scaling aura's amounts now, from the owner (AuraEffect::CalculateAmount at the apply: pet.ts summonPet). */
export function initialScaling(pet: Unit, owner: Unit): Record<number, number[]> {
  const data = petKindOf(pet), wildHunt = wildHuntOf(data);
  const out: Record<number, number[]> = {};
  for (const id of petPassives(data)) if (SCALED.has(id)) out[id] = scalingAmounts(pet, owner, id, wildHunt);
  return out;
}

/** One aura effect the sheet's formulas read. */
interface Eff { spell: number; i: number; aura: number; amount: number; misc: number; miscB: number }

/**
 * The pet's sheet: its passives' effects (their amounts: the DBC's, after the owner's spell mods, Unit::ApplyEffectModifiers on the spell
 * mod owner, U l.11396–11414; the scaling auras' from `ai.petScaling`) and its held runner auras' effects, then the Guardian formulas.
 */
export function petSheet(_world: World, pet: Unit, owner: Unit): Sheet {
  const data = petKindOf(pet);
  if (!pet.ai.petScaling) {
    pet.ai.petScaling = initialScaling(pet, owner);
    // The Glyph of Felguard reads the pet's attack power (felguardGlyph): its sheet first, then 34947 again with it.
    if (!pet.sheet && felguardGlyphAmount(pet, owner)) {
      pet.sheet = petSheet(_world, pet, owner);
      scalingOf(pet)[34947] = scalingAmounts(pet, owner, 34947, wildHuntOf(data));
    }
  }
  const scaling = scalingOf(pet);
  const ownerMods = [...(owner.sheet?.spellMods ?? []), ...improvedDemonicTactics(owner)];
  const passives = petPassives(data);
  const own: Eff[] = [];
  for (const id of passives) {
    const r = recordOf(id);
    if (!r) throw new Error(`pet passive ${id}: no record (tools/character-data.ts pets)`);
    for (const e of r.effects) {
      if (!AURA_EFFECTS.has(e.effect) || !e.aura) continue;
      const scaled = scaling[id]?.[e.i];
      // ApplyEffectModifiers (U l.11396–11414): ALL_EFFECTS, then the effect's own op, on the owner's mods (the pet's spell mod owner).
      const modded = (v: number) => Math.trunc(spellMod(r, [3, 12, 23][e.i] ?? -1, spellMod(r, 8, v, ownerMods, (x) => x), ownerMods, (x) => x));
      own.push({ spell: id, i: e.i, aura: e.aura, amount: scaled ?? modded(e.points), misc: e.misc, miscB: e.miscB });
    }
  }
  const held: Eff[] = [];
  const folded: { spell: number; mask: number; amounts: Record<number, number> }[] = [];
  for (const a of petHeld(pet)) {
    const mask = petFoldMask(a);
    if (!mask) continue;
    const amounts: Record<number, number> = {};
    for (const e of recordOf(a.spell)!.effects) if (mask & (1 << e.i)) { amounts[e.i] = heldAmount(a, e); held.push({ spell: a.spell, i: e.i, aura: e.aura, amount: amounts[e.i]!, misc: e.misc, miscB: e.miscB }); }
    folded.push({ spell: a.spell, mask, amounts });
  }
  const all = [...own, ...held];
  const of = (aura: number, when: (e: Eff) => boolean = () => true) => all.filter((e) => e.aura === aura && when(e));
  // GetTotalAuraModifier / GetTotalAuraMultiplier (U l.5998–6051) as character/sheet.ts reads them (rule 3's groups: stacking.ts).
  const sum = (aura: number, when?: (e: Eff) => boolean) => totalModifier(of(aura, when));
  // The pct groups as ApplyStatPctModifier builds them (U l.11645–11667): AddPct of each float, in order.
  const product = (aura: number, when?: (e: Eff) => boolean) => totalMultiplier(of(aura, when), (m, a) => addPct(m, a));

  // ---- stats: Unit::GetTotalStatValue (create + BASE_VALUE) × BASE_PCT + TOTAL_VALUE, × TOTAL_PCT; Guardian::UpdateStats SetStat(int32) ----
  const create = data.levelStats.stats;
  const stats = create.map((c, i) => {
    const total = sum(AURA.MOD_STAT, (e) => e.misc < 0 || e.misc === i);
    const basePct = product(AURA.MOD_PERCENT_STAT, (e) => e.misc === -1 || e.misc === i);
    const totalPct = product(AURA.MOD_TOTAL_STAT_PERCENTAGE, (e) => e.misc === -1 || e.misc === i);
    return Math.trunc(f(f(f(f(c) * basePct) + total) * totalPct));
  });
  // ---- health: Guardian::UpdateMaxHealth (SS l.1239–1283), multiplicator 10 for a hunter pet, by entry for a demon ----
  const [healthPerStamina, manaPerIntellect] = (data.entry !== undefined ? GUARDIAN_MULTIPLICATORS[data.entry] : undefined) ?? [10, 15];
  const healthTotalPct = product(AURA.MOD_INCREASE_HEALTH_PERCENT);
  const fromStamina = f(Math.max(stats[2]! - create[2]!, 0) * f(healthPerStamina));
  const maxHealth = Math.trunc(f(f(f(data.levelStats.health) + f(sum(AURA.MOD_INCREASE_HEALTH) + sum(AURA.MOD_INCREASE_HEALTH_2) + fromStamina)) * healthTotalPct));
  // ---- mana: Guardian::UpdateMaxPower(POWER_MANA) (SS l.1285–1317): pet_levelstats' mana as BASE_VALUE (PET l.1166–1168) × BASE_PCT 1
  // + TOTAL_VALUE + (intellect − create) × the multiplicator, × TOTAL_PCT; a hunter pet has none (focus, PET l.1166) ----
  const ofMana = (e: Eff) => e.misc === 0;
  const maxMana = !data.summon ? 0 : Math.trunc(f(f(f(data.levelStats.mana ?? 0) + f(sum(MOD_INCREASE_ENERGY, ofMana) + f(Math.max(stats[3]! - create[3]!, 0) * f(manaPerIntellect))))
    * product(MOD_INCREASE_ENERGY_PERCENT, ofMana)));
  // ---- armour: Guardian::UpdateArmor (SS l.1229–1237): pet_levelstats' armour (PET l.1170–1171) × BASE_PCT + agility × 2 + TOTAL_VALUE, × TOTAL_PCT ----
  const physical = (e: Eff) => (e.misc & 1) !== 0;
  const armorBasePct = product(AURA.MOD_BASE_RESISTANCE_PCT, physical);
  const armorTotal = sum(AURA.MOD_RESISTANCE, physical);
  const armorTotalPct = product(AURA.MOD_RESISTANCE_PCT, physical);
  const armor = Math.trunc(f(f(f(f(f(data.levelStats.armor) * armorBasePct) + f(Math.max(stats[1]! - create[1]!, 0) * 2)) + armorTotal) * armorTotalPct));
  // ---- attack power: Guardian::UpdateAttackPowerAndDamage (SS l.1319–1350): BASE_VALUE 2 × str − 20, the Imp's str − 10 (l.1327–1328), a
  // ghoul's (IsPetGhoul, l.1328–1329) 589 + str + agi; mods TOTAL_VALUE; multiplier TOTAL_PCT − 1 ----
  const apBase = data.entry === NPC_IMP ? Math.trunc(f(stats[0]! - 10))
    : data.entry !== undefined && PET_GHOULS.has(data.entry) ? Math.trunc(f(f(589 + stats[0]!) + stats[1]!)) : Math.trunc(f(2 * stats[0]! - 20));
  const apMods = Math.trunc(sum(AURA.MOD_ATTACK_POWER));
  const apMultiplier = f(product(MOD_ATTACK_POWER_PCT) - 1);
  const attackPowerFields = { base: apBase, mods: apMods, multiplier: apMultiplier };
  const attackPower = Math.trunc(totalAttackPower({ attackPowerFields }));
  // ---- the main hand: UpdateAllDamagePctDoneMods (U l.11808–11844): the physical MOD_DAMAGE_PERCENT_DONE product is UNIT_MOD_DAMAGE_MAINHAND's TOTAL_PCT ----
  const totalPct = product(AURA.MOD_DAMAGE_PERCENT_DONE, physical);
  // UpdateDamageDoneMods (U l.11772–11800): the physical MOD_DAMAGE_DONE is UNIT_MOD_DAMAGE_MAINHAND's TOTAL_VALUE.
  const totalValue = sum(AURA.MOD_DAMAGE_DONE, physical);
  // MOD_ATTACKSPEED (HandleModAttackSpeed SAE l.4830–4839 → ApplyAttackTimePercentMod(BASE_ATTACK) U l.13134–13151): field and percent alike.
  // A passive MELEE_SLOW (the ghouls' 51996, HandleModCombatSpeedPct SAE l.4805–4828: one such aura, no spell group value) alike for the main hand.
  let field = f(data.attackTime), speedPct = f(1);
  if (own.filter((e) => e.aura === MELEE_SLOW && e.amount !== 0).length > 1) throw new Error(`${pet.name}: several passive MELEE_SLOW auras (their group value, SAE l.4811–4821) are not built`);
  for (const e of [...of(AURA.MOD_ATTACKSPEED), ...own.filter((x) => x.aura === MELEE_SLOW)]) {
    if (!e.amount) continue;
    const k = e.amount > 0 ? f(100 / f(100 + e.amount)) : f(f(100 - e.amount) / 100);
    field = f(field * k); speedPct = f(speedPct * k);
  }
  const mainHand = petWeapon(data, attackPowerFields, totalValue, totalPct, field, speedPct);
  // The same passive MELEE_SLOW's ApplyCastTimePercentMod (HandleModCombatSpeedPct SAE l.4805–4828, U l.13153–13163): the cast speed's step
  // 100 / (100 + v) as damage.ts castSpeedOf reads spellHaste (the Ebon Gargoyle's Gargoyle Strike, 17 Dec 2026). A slowing one is not built.
  const castSlow = own.find((x) => x.aura === MELEE_SLOW && x.amount !== 0)?.amount ?? 0;
  if (castSlow < 0) throw new Error(`${pet.name}: a passive MELEE_SLOW below 0 on its cast speed is not built`);
  // ---- hit, expertise, crit (creature readers: HandleModHitChance SAE l.4687–4704 non-player m_modMeleeHitChance; MOD_EXPERTISE read
  // as GetTotalAuraModifier × 25 at the roll, U l.3059; GetUnitCriticalChance U l.3635–3690: 5 + MOD_WEAPON_CRIT_PERCENT + MOD_CRIT_PCT) ----
  // These read the passives only: melee.ts adds the held auras of these types itself (meleeHitOf, playerCritPercentage, expertiseOf).
  const meleeHit = sum(AURA.MOD_HIT_CHANCE);
  const spellHit = sum(AURA.MOD_SPELL_HIT_CHANCE);
  const expertise = sum(MOD_EXPERTISE);
  const meleeCrit = f(f(5 + sum(AURA.MOD_WEAPON_CRIT_PERCENT)) + sum(MOD_CRIT_PCT));
  // ---- spell damage: SpellBaseDamageBonusDone (U l.8847–8879) of a non-player: the MOD_DAMAGE_DONE auras of the school (34902 e2: misc 126,
  // the magic schools); `spellPower` is that magic-school amount ----
  const spellPower = sum(AURA.MOD_DAMAGE_DONE, (e) => (e.misc & 126) === 126);
  // ---- avoidance as a victim (U l.3547–3633): dodge 5 + MOD_DODGE_PERCENT, parry MOD_PARRY_PERCENT (a beast, no humanoid's 5), block 5 + MOD_BLOCK_PERCENT ----
  const dodge = Math.max(0, f(5 + sum(AURA.MOD_DODGE_PERCENT)));
  const parry = Math.max(0, sum(AURA.MOD_PARRY_PERCENT));
  const block = Math.max(0, f(5 + sum(AURA.MOD_BLOCK_PERCENT)));
  // ---- spell crit of a non-player (SpellDoneCritChance U l.8930–8934): m_baseSpellCritChance 5 (U l.418) + the passives'
  // MOD_SPELL_CRIT_CHANCE_SCHOOL of the school (rolls.ts adds the held ones); the physical school has none (l.8910–8911) ----
  const spellCritBySchool = [0, 1, 2, 3, 4, 5, 6].map((school) => (school === 0 ? 0 : f(5 + sum(AURA.MOD_SPELL_CRIT_CHANCE_SCHOOL, (e) => (e.misc & (1 << school)) !== 0))));
  const level = pet.level;
  return {
    cls: "pet", race: 0, spec: String(pet.ai.petKind), level, input: folded.length ? { ...PET_INPUT, held: folded } : PET_INPUT, form: 0, stats, maxHealth,
    staminaParts: { create: create[2]!, base: 0, basePct: product(AURA.MOD_PERCENT_STAT, (e) => e.misc === -1 || e.misc === 2), total: sum(AURA.MOD_STAT, (e) => e.misc < 0 || e.misc === 2), totalPct: product(AURA.MOD_TOTAL_STAT_PERCENTAGE, (e) => e.misc === -1 || e.misc === 2) },
    healthParts: { base: data.levelStats.health, classHp: 0, basePct: 1, total: sum(AURA.MOD_INCREASE_HEALTH) + sum(AURA.MOD_INCREASE_HEALTH_2), totalPct: healthTotalPct },
    // A hunter pet has no mana (PET l.1162: focus); its focus is the runner's (CasterState).
    // A pet's magic resistances (its owner's share, Pet::UpdateResistances) are not built: no spell reads them (rolls.ts victimResistance
    // reads a player victim's only).
    maxMana, armor, resistances: [armor, 0, 0, 0, 0, 0, 0],
    attackPower, rangedAttackPower: 0, attackPowerFields, rangedAttackPowerFields: { base: 0, mods: 0, multiplier: 0 },
    spellPower, healingPower: 0,
    meleeCrit, rangedCrit: 0, spellCrit: spellCritBySchool[1]!, spellCritBySchool,
    meleeHit, rangedHit: 0, spellHit, meleeHaste: f(100 / speedPct) - 100, rangedHaste: 0, spellHaste: castSlow, expertise,
    // GetDefenseSkillValue of a non-player: GetUnitMeleeSkill, level × 5 (U l.3532–3545).
    defense: level * 5,
    dodge, parry, block, realDodge: dodge, realParry: parry, missFromDefense: 0, blockValue: 0, resilience: 0,
    attackerMeleeHit: sum(AURA.MOD_ATTACKER_MELEE_HIT_CHANCE),
    mp5Casting: 0, mp5Resting: 0, ratings: [], physicalTaken: 1, magicTaken: 1,
    auras: passives, auraEffects: own,
    // A pet holds no spell mods (AuraEffect::ApplySpellMod SAE l.813–818: a player target only); its spells read its owner's (mods.ts).
    spellMods: [], baseMana: data.levelStats.mana ?? 0, baseHealth: data.levelStats.health,
    mainHand, offHand: null, ranged: null, meleeExpertise: [0, 0],
    // GetWeaponSkillValue of a non-player: GetUnitMeleeSkill, level × 5 (U l.3707–3745).
    weaponSkill: [level * 5, 0, 0], armorPenetration: 0, maxRunicPower: 0, weaponEnchantProcs: [], itemOnHitSpells: [],
  };
}

/**
 * The pet's BASE_ATTACK hand: Guardian::UpdateDamagePhysical (SS l.1352–1400): base_value = AP / 14 × GetAttackTime / 1000 (the unhasted
 * time), ((base_value + the weapon's damage, PET l.1196–1197: level ∓ level / 4) × BASE_PCT 1 + TOTAL_VALUE 0) × TOTAL_PCT, in float;
 * × 1.25 for a happy hunter pet (l.1376–1398; the trained pet is always happy), never for a demon (IsHunterPet, l.1376). `minDamage`/`maxDamage` hold UNIT_FIELD_MINDAMAGE/MAXDAMAGE.
 */
function petWeapon(data: PetData, attackPowerFields: Sheet["attackPowerFields"], totalValue: number, totalPct: number, field: number, speedPct: number): Weapon {
  const attackTime = Math.trunc(f(field / speedPct));
  const school = data.school ?? 1;
  let min: number, max: number;
  if (school & 1) {
    const base = f(f(totalAttackPower({ attackPowerFields }) / 14) * f(attackTime / 1000));
    const end = (weapon: number) => { const v = f(f(f(f(base + weapon) * 1) + totalValue) * totalPct); return v < 0 || v > 1e7 ? 0 : v; };
    min = end(data.damage[0]);
    max = end(data.damage[1]);
  } else {
    // A non-physical weapon (a guardian's dmgschool): CalculateDamage(BASE_ATTACK, false, addTotalPct false) reads Creature::CalculateMinMaxDamage
    // (U l.3197–3214, SS l.1117–1181): ((weapon + BASE_VALUE 0 + AP / 14 × BaseVariance) × DamageModifier × BASE_PCT 1 × GetAPMultiplier
    // (GetAttackTime / 1000 for a creature, U l.13305–13308) + TOTAL_VALUE) × 1 (no TOTAL_PCT); the Guardian's own UNIT_FIELD_MINDAMAGE is
    // not read.
    if (data.damageModifier === undefined || data.variance === undefined) throw new Error(`a pet of melee school ${school} without its creature's DamageModifier and BaseVariance`);
    const baseValue = f(f(totalAttackPower({ attackPowerFields }) / 14) * f(data.variance));
    const basePct = f(1 * f(attackTime / 1000));
    const end = (weapon: number) => { const v = f(f(f(f(f(weapon) + baseValue) * f(data.damageModifier!)) * basePct) + totalValue); return v < 0 || v > 1e9 ? 0 : v; };
    min = end(data.damage[0]);
    max = end(data.damage[1]);
  }
  if (min > max) min = max;
  return {
    entry: 0, min: data.damage[0], max: data.damage[1], delay: data.attackTime, school, second: [0, 0], inventoryType: 0, subclass: 0,
    totalValue, totalPct, speedPct, baseAttackTime: field, attackTime, swing: Math.trunc(f(attackTime * speedPct)),
    minDamage: data.summon ? min : f(min * f(1.25)), maxDamage: data.summon ? max : f(max * f(1.25)), ammoDps: 0,
  };
}

/**
 * The sheet made again after its auras or the scaling changed (each handler's Update*, and HandlePeriodic HUN l.255–280): the health
 * stays, cut to a new lower maximum (Unit::SetMaxHealth U l.12069–12105).
 */
export function refreshPetSheet(world: World, pet: Unit): void {
  const owner = pet.owner === undefined ? undefined : world.units[pet.owner];
  if (!owner) throw new Error(`${pet.name}: a pet sheet without its owner`);
  pet.sheet = petSheet(world, pet, owner);
  pet.maxHp = pet.sheet.maxHealth;
  if (pet.hp > pet.maxHp) pet.hp = pet.maxHp;
  // A demon's mana: its maximum again, the mana cut to it (HandlePeriodic WARL l.398–402: SetPower(min(max, current))).
  // A ghoul's energy (runner.ts enablePet) keeps its maximum: Guardian::UpdateMaxPower(POWER_ENERGY) gives GetCreatePowers' 100 again.
  const powerType = (pet.ai.caster as { powerType?: number } | undefined)?.powerType;
  if (petKindOf(pet).summon && pet.ai.caster && powerType === 0) { pet.maxPower = pet.sheet.maxMana; if ((pet.power ?? 0) > pet.maxPower) pet.power = pet.maxPower; }
}

/**
 * A scaling aura's periodic recalculation (HandlePeriodic HUN l.255–280, SG l.580–584): its amounts from the owner now; the sheet again.
 * pet.ts and the scripts call it at each tick.
 */
export function recalculateScaling(world: World, pet: Unit, spell: number): void {
  const owner = pet.owner === undefined ? undefined : world.units[pet.owner];
  if (!owner) throw new Error(`${pet.name}: a pet's scaling without its owner`);
  scalingOf(pet)[spell] = scalingAmounts(pet, owner, spell, wildHuntOf(petKindOf(pet)));
  refreshPetSheet(world, pet);
}

/** The pet's runner auras (with `since`). */
export const petHeld = (pet: Unit): Aura[] => pet.auras.filter((a) => a.since !== undefined);

/**
 * The held aura types the pet's sheet folds (each handler recomputes the field: HandleAuraModStat, HandleAuraModResistance and its pct
 * twins, HandleAuraModIncreaseHealth(Percent), HandleAuraModAttackPower(Percent), HandleModDamageDone and HandleModDamagePercentDone
 * of the physical school). The other types stay out of the sheet: their readers add the held auras themselves (melee.ts, damage.ts).
 * MOD_ATTACKSPEED held on a pet (its swing timer's rescale) is not built: an error.
 */
const PET_FOLDED: ReadonlySet<number> = new Set([AURA.MOD_STAT, AURA.MOD_PERCENT_STAT, AURA.MOD_TOTAL_STAT_PERCENTAGE, AURA.MOD_RESISTANCE, AURA.MOD_BASE_RESISTANCE_PCT,
  AURA.MOD_RESISTANCE_PCT, AURA.MOD_INCREASE_HEALTH, AURA.MOD_INCREASE_HEALTH_2, AURA.MOD_INCREASE_HEALTH_PERCENT, AURA.MOD_ATTACK_POWER, MOD_ATTACK_POWER_PCT, AURA.MOD_DAMAGE_DONE, AURA.MOD_DAMAGE_PERCENT_DONE]);
/** The effects of a pet's runner aura the sheet folds, as a bit mask by effect index. */
export function petFoldMask(aura: Aura): number {
  if (aura.since === undefined) return 0;
  let mask = 0;
  for (const e of recordOf(aura.spell)?.effects ?? []) {
    if (!AURA_EFFECTS.has(e.effect)) continue;
    if (e.aura === AURA.MOD_ATTACKSPEED) throw new Error(`aura ${aura.spell}: MOD_ATTACKSPEED held on a pet (its swing's rescale) is not built`);
    if (!PET_FOLDED.has(e.aura)) continue;
    if ((e.aura === AURA.MOD_DAMAGE_DONE || e.aura === AURA.MOD_DAMAGE_PERCENT_DONE) && (e.misc & 1) === 0) continue;
    mask |= 1 << e.i;
  }
  return mask;
}

// A runner aura with folded effects came, went or restacked on a pet: its sheet again (held.ts refreshHeld's twin for a pet). A folded
// MOD_INCREASE_HEALTH_PERCENT keeps the pet's health percent (HandleAuraModIncreaseHealthPercent SAE l.4590–4604; the ICC zone buff that
// Pet::AddToWorld adds, iccBuff.ts, 17 Dec 2026).
auraHooks.on((world, unit, aura) => {
  if (unit.kind !== "pet") return;
  const mask = petFoldMask(aura);
  if (!mask) return;
  const percent = (recordOf(aura.spell)?.effects ?? []).some((e) => (mask & (1 << e.i)) !== 0 && e.aura === AURA.MOD_INCREASE_HEALTH_PERCENT) ? healthPct(unit) : null;
  // MOD_INCREASE_HEALTH_2 (Blood Pact on the Imp and the raid's pets; HandleAuraModIncreaseMaxHealth SAE l.4511–4532): the health percent as
  // a double before, the health ceil(the new maximum × it), at least 1, when the old health was above 0.
  const keep2 = (recordOf(aura.spell)?.effects ?? []).some((e) => (mask & (1 << e.i)) !== 0 && e.aura === AURA.MOD_INCREASE_HEALTH_2);
  const old = unit.hp, ratio = unit.maxHp ? unit.hp / unit.maxHp : 0;
  refreshPetSheet(world, unit);
  if (percent !== null) keepHealthPct(unit, percent);
  if (keep2 && old > 0) unit.hp = Math.max(1, Math.min(unit.maxHp, Math.ceil(unit.maxHp * ratio)));
});
auraHooks.onRestack((world, unit, aura) => { if (unit.kind === "pet" && petFoldMask(aura)) refreshPetSheet(world, unit); });
