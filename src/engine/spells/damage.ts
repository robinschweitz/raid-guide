// The spell's numbers: an effect's value (SpellEffectInfo::CalcValue, SI l.409–522), damage done
// (Unit::SpellDamageBonusDone U l.8536–8708 with SpellPctDamageModsDone U l.8208–8534), damage taken
// (SpellDamageBonusTaken U l.8710–8810), crit damage (SpellCriticalDamageBonus U l.9200–9235), cast time
// (SpellInfo::CalcCastTime SI l.2777–2790 and WorldObject::ModSpellCastTime O l.3502–3538), the GCD
// (Spell::TriggerGlobalCooldown S l.9264–9305), the cooldown (Player::AddSpellAndCategoryCooldowns
// P l.11111–11195), the power cost (SpellInfo::CalcPowerCost SI l.2829–2915) and threat
// (ThreatManager::CalculateModifiedThreat TM l.716–768).
// AzerothCore computes these in float32 and int32: `f` (Math.fround) rounds each float operation in
// AzerothCore's own order, and Math.trunc stands for each conversion to an integer. A double where the
// server has a float can move a truncation by one point (Fireball's spell power share at 1500: 1724 in
// doubles, the server's 1725).

import type { ServerProfile, Unit, World } from "../types.ts";
import { range, type Rng } from "../rng.ts";
import { ATTR, AURA_EFFECTS, bonusOf, DISPEL, DMG_CLASS, effectPoints, formAttackSpeedOf, hasAttr, plainValue, POWER, rankOf, recordHasAttr, recordOf, threatPctOf, type EffectData, type SpellInfo, type SpellRecord } from "./data.ts";
import { addPct, applyModF, AURA, auraEffectsOf, auraModsOf, auraProductF, auraSum, heldAmount, isAffected, moduleCombatSpeed, OP, schoolThreatFactor, spellMod, type AuraEffectView, type CastContext } from "./mods.ts";
import { comboPointsOf } from "./combo.ts";
import { defensiveOfAura } from "../defensiveTable.ts";
import { MODEL_DEFENSIVES } from "../defensiveModels.ts";
import { totalAttackPower } from "../character/sheet.ts";
import { creatureTypeMask, ignoreTargetResistModifiers, isRangedWeaponSpell, markedForDeath } from "./melee.ts";
import { attackSpeedOf, getAttackTime } from "./swing.ts";
import { heldForm } from "./stealth.ts";
import { removeAuraEntry } from "../combat.ts";
import { handlerApplied, type GroupedEffect } from "./stacking.ts";
import { registeredOwner } from "../petOwners.ts";
import { hasFrozenState } from "./frozen.ts";
import { isTargetingArea } from "./aoe.ts";

const f = Math.fround;

/** AuraType numbers only these rules read (SpellAuraDefines.h). */
const MOD_COOLDOWN = 196; // SpellAuraDefines.h l.259
const MOD_MECHANIC_DAMAGE_TAKEN_PERCENT = 255; // SpellAuraDefines.h l.318
const MELEE_ATTACK_POWER_ATTACKER_BONUS = 165; // SpellAuraDefines.h l.228
const RANGED_ATTACK_POWER_ATTACKER_BONUS = 127; // SpellAuraDefines.h l.190

/**
 * The cast speed (UNIT_MOD_CAST_SPEED) as a float: from 1.0f, each haste source applies
 * `amount *= 100.0f / (100.0f + v)`, a negative one `amount *= (100.0f - v) / 100.0f` (ApplyCastTimePercentMod
 * U l.13153–13163 with ApplyPercentModFloatVar U l.13129–13132). The sheet's total spell haste is one step (its
 * passive auras' MOD_CASTING_SPEED_NOT_STACK included, sheet.ts); each MOD_CASTING_SPEED_NOT_STACK aura held in the
 * fight is another, at its amount (mods.ts heldAmount; HandleModCastingSpeed SAE l.4770–4792). An amount of 1000 or more
 * is instant casting (SetInstantCast, not built: an error). The spell-group rule of HandleModCastingSpeed
 * (GetHighestExclusiveSameEffectSpellGroupValue, l.4783–4788) over the held ones in the order they came (stacking.ts handlerApplied):
 * Power Infusion 10060 and Heroism 32182 share rule-3 group 1122, so only the larger counts (S7a2 Task 4); an ungrouped aura (Borrowed
 * Time's 59891, Pushing the Limit's 70753) always applies. The server's field is the product of its sources, rounded in the order they
 * were applied and removed, so a cast time or GCD can differ from it by 1 ms. MELEE_SLOW 193 held is another step of its own group
 * (HandleModCombatSpeedPct SAE l.4805–4828: Judgements of the Pure 54153).
 */
export function castSpeedOf(unit: Unit): number {
  let speed = f(100 / f(100 + f(unit.sheet?.spellHaste ?? 0)));
  const held: GroupedEffect[] = [], slow: GroupedEffect[] = [];
  for (const aura of unit.auras) {
    const record = recordOf(aura.spell);
    for (const e of record?.effects ?? []) {
      if (!AURA_EFFECTS.has(e.effect)) continue;
      if (e.aura === AURA.MOD_CASTING_SPEED_NOT_STACK) held.push({ spell: aura.spell, aura: e.aura, misc: e.misc, amount: heldAmount(aura, e) });
      // MELEE_SLOW 193's ApplyCastTimePercentMod (HandleModCombatSpeedPct SAE l.4805–4828), with its own group value.
      else if (e.aura === AURA.MELEE_SLOW) slow.push({ spell: aura.spell, aura: e.aura, misc: e.misc, amount: heldAmount(aura, e) });
    }
  }
  for (const { spell, amount: v } of [...(held.length > 1 ? handlerApplied(held) : held), ...(slow.length > 1 ? handlerApplied(slow) : slow)]) {
    if (v >= 1000) throw new Error(`aura ${spell}: instant casting (SetInstantCast) is not built`);
    speed = v > 0 ? f(speed * f(100 / f(100 + v))) : f(speed * f(f(100 - v) / 100));
  }
  for (const aura of unit.auras) { const v = moduleCombatSpeed(aura); if (v < 0) speed = f(speed * f(f(100 - v) / 100)); }
  return speed;
}

/** The first school of a school mask (GetFirstSchoolInMask, SharedDefines.h): its bit. */
const firstSchoolBit = (mask: number): number => mask & -mask;


/**
 * An effect's value (SpellEffectInfo::CalcValue, SI l.409–522): base points, + int32(level × the float
 * points per level) between the spell's levels (SI l.419–430), a roll of 1 … DieSides (SI l.433–448;
 * exported `points` already holds the +1 for DieSides > 0), then as a float the effect modifiers
 * (Unit::ApplyEffectModifiers U l.11396: ALL_EFFECTS, then EFFECT1/2/3), returned as int32 (SI l.521).
 * The caster's combo points add PointsPerComboPoint each before the modifiers (SI l.454–459; the finishers lacked it until the kit capture
 * of 19 Dec 2026). No creature scaling (SI l.464, players only).
 * `basePoints`, the cast's own amount (SPELLVALUE_BASE_POINT0…), replaces `e.points` and goes through the same
 * roll (SpellEffectInfo::CalcBaseValue, then CalcValue SI l.409–448).
 */
export function effectValue(caster: Unit, spell: SpellInfo, e: EffectData, rng: Rng, ctx?: CastContext, basePoints?: number): number {
  let points = basePoints ?? e.points;
  if (e.perLevel) {
    let level = caster.level;
    if (spell.cast.maxLevel > 0 && level > spell.cast.maxLevel) level = spell.cast.maxLevel;
    else if (level < spell.cast.baseLevel) level = spell.cast.baseLevel;
    level -= Math.max(spell.cast.baseLevel, spell.cast.spellLevel);
    points += Math.trunc(f(level * f(e.perLevel)));
  }
  if (e.dieSides > 1) points += range(rng, 0, e.dieSides - 1);
  else if (e.dieSides < 0) points += range(rng, e.dieSides, 1); // irand(DieSides, 1), no +1 in `points`
  if (e.perCombo) points = f(points + f(f(e.perCombo) * comboPointsOf(caster)));
  let value = applyModF(caster, spell, OP.ALL_EFFECTS, points, ctx);
  value = applyModF(caster, spell, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][e.i]!, value, ctx);
  return Math.trunc(value);
}

/**
 * SpellEffectInfo::CalcValue (SI l.409–522) of effect `i` of any record, an effect without an Effect too (its BasePoints and
 * DieSides, data.ts effectPoints):
 * - without a caster (`Effects[i].CalcValue()`, SE l.3718): the base points and the roll only (l.418–430 and l.453–458 need
 *   the caster);
 * - with a caster: the per-level part between the spell's levels (a record without cast fields has none: an error when its
 *   effect has points per level), then ApplyEffectModifiers (U l.11396: ALL_EFFECTS, then EFFECT1/2/3) with the caster's
 *   spell mods, unless SPELL_ATTR3_IGNORE_CASTER_MODIFIERS (SI l.1356–1360);
 * int32 of the float (SI l.521). The combo points (SI l.454–459); no creature scaling (players only), as effectValue.
 */
export function calcValue(caster: Unit | null, record: SpellRecord & { id: number }, i: number, rng: Rng, ctx?: CastContext): number {
  const { points: base, dieSides, perLevel } = effectPoints(record, i);
  let points = base;
  if (caster && perLevel) {
    if (!record.cast) throw new Error(`spell ${record.id} effect ${i}: points per level without the spell's levels (no cast fields) are not built`);
    let level = caster.level;
    if (record.cast.maxLevel > 0 && level > record.cast.maxLevel) level = record.cast.maxLevel;
    else if (level < record.cast.baseLevel) level = record.cast.baseLevel;
    level -= Math.max(record.cast.baseLevel, record.cast.spellLevel);
    points += Math.trunc(f(level * f(perLevel)));
  }
  // `points` holds the +1 for DieSides > 0 already (data.ts effectPoints), as effectValue's.
  if (dieSides > 1) points += range(rng, 0, dieSides - 1);
  else if (dieSides < 0) points += range(rng, dieSides, 1);
  // The combo points' part (SI l.454–459): value += PointsPerComboPoint × the caster's points, in float, before the modifiers.
  let pts = f(points);
  const perCombo = record.effects.find((x) => x.i === i)?.perCombo;
  if (caster && perCombo) { const cp = comboPointsOf(caster); if (cp) pts = f(pts + f(perCombo * cp)); }
  if (!caster || recordHasAttr(record, ATTR.IGNORE_CASTER_MODIFIERS)) return Math.trunc(pts);
  const mods = auraModsOf(caster);
  let value = spellMod(record, OP.ALL_EFFECTS, pts, mods, f, ctx);
  value = spellMod(record, [OP.EFFECT1, OP.EFFECT2, OP.EFFECT3][i]!, value, mods, f, ctx);
  return Math.trunc(value);
}

/**
 * SpellPctDamageModsDone (U l.8208–8534) for a player's spell, as a float: MOD_DAMAGE_PERCENT_DONE by school
 * (U l.8235), and Molten Fury (OVERRIDE_CLASS_SCRIPTS 4919/4920, AddPct of its amount against a target with
 * AURA_STATE_HEALTHLESS_35_PERCENT, U l.8281–8287: alive and health below CountPctFromMaxHealth(35), the
 * uint32 of maxHp × 35.0f / 100.0f, U l.639, Unit.h l.1130 and l.1135). IGNORE_CASTER_MODIFIERS gives 1
 * (U l.8214).
 * The equipped-item filter of MOD_DAMAGE_PERCENT_DONE (U l.8238–8256) is built for the sheet's passive auras (below).
 * The Death Knight's Improved Icy Touch (U l.8519–8524), Glacier Rot (l.8525–8529) and the class script 7277 (Merciless Combat, Tundra
 * Stalker, l.8345–8362) are built (S12a1 Task 3). The paladin's Judgement of
 * Vengeance (l.8463–8479) is built (S6a Task 4).
 * MOD_DAMAGE_DONE_VERSUS (U l.8258–8262): the product of the caster's auras whose creature-type mask holds the victim's type
 * (Crusade's +3 % against humanoids, demons, undead and elementals, Spell.dbc 31868 effect 0 misc 108; S6b found it missing: every holy
 * hit at the humanoid NPC 32854 3 % low), after MOD_DAMAGE_PERCENT_DONE.
 * The mage's scripted damage (U l.8406–8429; the Frost Mage, 17 Dec 2026): Ice Lance (SpellIconID 186) × 3 against a target that answers
 * HasAuraState(AURA_STATE_FROZEN, spell, caster) (frozen.ts), × 4 with the owner's Glyph of Ice Lance 56377 at a victim of a higher level
 * (l.8410–8420); Torment the Weak (w0 0x20600021 or w1 0x9000) AddPct of the caster's GetAuraEffect(DUMMY, SPELLFAMILY_GENERIC, icon 3263,
 * effect 0) while the victim holds an aura of the snare or slow attack mechanic (HasAuraWithMechanic U l.5892–5907: the aura's spell's
 * Mechanic or an effect's) (l.8422–8426).
 * The priest's and the warlock's (Mind Flay, Smite, Shadow Word: Death; Twisted Faith, Death's Embrace, Soul Siphon) since 20 Dec 2026: the
 * damage against Rising Gods found them missing (the kit parity's dummy held no other debuff).
 * Not built, as no kit aura meets them (tests/engine-class-scripts.test.ts): _VERSUS_AURASTATE (U l.8266), Starfire's 5481 (l.8337–8342),
 * Brambles on Thorns (l.8480–8488).
 * Every one of these filters calls ValidateAttribute6SpellDamageMods (U l.8245, l.8263, l.8269, l.8278).
 */
function pctDone(world: World, caster: Unit, victim: Unit, spell: SpellInfo, kind: "direct" | "dot"): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return 1;
  // An aura needing an item (U l.8238–8256): none for a spell needing none when the aura is physical and lacks
  // SPELL_ATTR5_AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM (Two-Handed Weapon Specialization on a spell, l.8239–8243);
  // else it counts when an equipped item fits, which the sheet's passive auras do (sheet.ts makes them active only so);
  // a held one is not built.
  const keep = (e: AuraEffectView): boolean => {
    if (e.itemClass !== -1 && spell.itemClass === -1 && e.misc === 1 && !recordHasAttr(recordOf(e.spell)!, ATTR.AURA_AFFECTS_NOT_JUST_REQ_EQUIPPED_ITEM)) return false;
    if (!validateAttribute6(spell, kind, e, caster) || !(e.misc & spell.school)) return false;
    if (e.itemClass !== -1 && !e.key.startsWith("p:")) throw new Error(`spell ${spell.id}: a held MOD_DAMAGE_PERCENT_DONE aura that needs an item (U l.8248–8255) is not built`);
    return true;
  };
  let mod = auraProductF(caster, AURA.MOD_DAMAGE_PERCENT_DONE, keep);
  // Fire and Brimstone (U l.8491–8501; the Destruction Warlock, 17 Dec 2026): Incinerate or Chaos Bolt (flag [1] & 0x00020040) at a victim with
  // AURA_STATE_CONFLAGRATE (any unit's Immolate or Shadowflame): AddPct of the caster's first DUMMY whose spell's icon is 3173.
  if (spell.family === 5 && (spell.familyFlags[1]! & 0x00020040) && holdsConflagrateState(victim)) {
    const brimstone = auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && recordOf(e.spell)?.icon === 3173);
    if (brimstone) mod = addPct(mod, brimstone.amount);
  }
  // Unit.cpp:8503–8506, Drain Soul snapshots the execute bonus at or below 25%.
  if (spell.family === 5 && (spell.familyFlags[0] & 0x4000) && victim.hp <= Math.trunc(victim.maxHp / 4)) mod = f(mod * 4);
  // Shadow Bite (U l.8507–8510): a pet's, AddPct(15 × the victim's PERIODIC_DAMAGE(_PERCENT) aura effects by its owner, GetDoTsByCaster
  // U l.5975–5996).
  const PERIODIC_DAMAGE_PERCENT = 89; // SPELL_AURA_PERIODIC_DAMAGE_PERCENT (SpellAuraDefines.h)
  if (spell.family === 5 && (spell.familyFlags[1]! & 0x400000) && caster.kind === "pet" && caster.owner !== undefined) {
    const dots = victim.auras.filter((a) => a.source === caster.owner).reduce((n, a) => n + (recordOf(a.spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && (e.aura === AURA.PERIODIC_DAMAGE || e.aura === PERIODIC_DAMAGE_PERCENT)).length, 0);
    if (dots) mod = addPct(mod, 15 * dots);
  }
  // The victim's type is read only for a caster with such an aura (the product of none is 1).
  if (auraEffectsOf(caster).some((e) => e.aura === AURA.MOD_DAMAGE_DONE_VERSUS)) {
    const typeMask = creatureTypeMask(world, victim);
    mod = f(mod * auraProductF(caster, AURA.MOD_DAMAGE_DONE_VERSUS, (e) => (e.misc & typeMask) !== 0 && validateAttribute6(spell, kind, e, caster)));
  }
  const healthless35 = victim.alive && victim.hp < Math.trunc(f(f(victim.maxHp * 35) / 100));
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && (e.misc === 4919 || e.misc === 4920) && healthless35 && validateAttribute6(spell, kind, e, caster)) mod = addPct(mod, e.amount);
  // The class scripts after IsAffectedOnSpell (U l.8291–8292): Merciless Combat and Tundra Stalker's 7277 (l.8345–8362). No caster holds
  // both a Molten Fury and a 7277 effect, so their order inside the server's one loop (Molten Fury first, per aura) cannot differ.
  // Marked for Death's 7598–7602 (l.8379–8388; S8a1 Task 4): + its amount while the victim holds a Hunter's Mark (melee.ts markedForDeath).
  // Dirty Deeds' 6427, 6428, 6579, 6580 (l.8389–8402; the Subtlety Rogue, 17 Dec 2026): dirtyDeeds.
  for (const e of auraEffectsOf(caster))
    if (e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && (e.misc === 7277 || e.misc === RAGE_OF_RIVENDARE || (e.misc >= 7598 && e.misc <= 7602) || DIRTY_DEEDS_SPELL.has(e.misc) || PRIEST_WARLOCK_SCRIPTS.has(e.misc)) && validateAttribute6(spell, kind, e, caster) && isAffected(spell, e.family, e.classMask)) {
      if (e.misc === 7277) mod = addPct(mod, classScript7277(victim, e, spell));
      else if (e.misc === RAGE_OF_RIVENDARE) mod = addPct(mod, rageOfRivendare(victim, e));
      else if (PRIEST_WARLOCK_SCRIPTS.has(e.misc)) mod = addPct(mod, priestWarlockScript(caster, victim, e, healthless35));
      else if (DIRTY_DEEDS_SPELL.has(e.misc)) mod = addPct(mod, dirtyDeeds(caster, victim, e, spell));
      else if (markedForDeath(victim)) mod = addPct(mod, e.amount);
    }
  // The priest's (U l.8429–8462; 20 Dec 2026): Mind Flay's damage 58381 (w0 0x800000) while the victim holds the caster's Shadow Word: Pain,
  // the Glyph of Mind Flay 55687's effect 0, then Twisted Faith's effect 1 (GetAuraEffect(OVERRIDE_CLASS_SCRIPTS, PRIEST, icon 2848, 1)); Smite
  // (w0 0x80) with the Glyph of Smite 55692 at the caster's Holy Fire; Shadow Word: Death (w1 0x2) with its glyph 55682's effect 1 below 35 %.
  if (spell.family === 6) {
    const glyph = (id: number, i: number) => auraEffectsOf(caster).find((e) => e.spell === id && e.i === i);
    if (spell.familyFlags[0] & 0x800000) {
      if (holdsDot(victim, 6, 0x8000, caster)) {
        const flay = glyph(55687, 0), faith = auraEffectsOf(caster).find((e) => e.aura === AURA.OVERRIDE_CLASS_SCRIPTS && e.family === 6 && e.i === 1 && recordOf(e.spell)?.icon === 2848);
        if (flay) mod = addPct(mod, flay.amount);
        if (faith) mod = addPct(mod, faith.amount);
      }
    } else if (spell.familyFlags[0] & 0x80) {
      const smite = glyph(55692, 0);
      if (smite && holdsDot(victim, 6, 0x100000, caster)) mod = addPct(mod, smite.amount);
    } else if (spell.familyFlags[1] & 0x2) {
      const death = glyph(55682, 1);
      if (death && healthless35) mod = addPct(mod, death.amount);
    }
  }
  // The mage's (U l.8406–8429): Ice Lance's frozen triple, then Torment the Weak (doc above).
  if (spell.family === 3) {
    if (spell.icon === ICON_ICE_LANCE && hasFrozenState(caster, victim, spell)) {
      // `owner` (U l.8273: GetOwner, else the caster itself): a pet's or totem's registered owner.
      const owner = caster.kind === "pet" || caster.kind === "totem" ? registeredOwner(caster) : caster;
      mod = f(mod * (holdsAura(owner, GLYPH_OF_ICE_LANCE) && victim.level > owner.level ? 4 : 3));
    }
    if ((spell.familyFlags[0] & 0x20600021) || (spell.familyFlags[1] & 0x9000)) {
      if (hasAuraWithMechanic(victim, (1 << MECHANIC_SNARE) | (1 << MECHANIC_SLOW_ATTACK))) {
        const torment = auraEffectsOf(caster).find((e) => e.aura === AURA.DUMMY && e.i === 0 && e.family === 0 && recordOf(e.spell)?.icon === ICON_TORMENT_THE_WEAK);
        if (torment) mod = addPct(mod, torment.amount);
      }
    }
  }
  // The Death Knight's cases (U l.8519–8530): Improved Icy Touch, GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, icon 2721,
  // effect 0) (U l.5597–5609 over the DUMMY auras), AddPct of its amount for Icy Touch (family flag[0] 0x2): the sheet's passive
  // talent or a held aura alike (auraEffectsOf).
  if (spell.family === 15) {
    if (spell.familyFlags[0] & 0x2) {
      const iit = dkDummyAmount(caster, 2721);
      if (iit !== undefined) mod = addPct(mod, iit);
    }
    // Glacier Rot (U l.8525–8529): w0 0x2 or w1 0x6, GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, icon 196, 0), AddPct of its amount when
    // the victim holds a disease of this caster (GetDiseasesByCaster(owner) > 0). As the melee path (melee.ts meleeDamageDone).
    if (spell.familyFlags[0] & 0x2 || spell.familyFlags[1] & 0x6) {
      const rot = dkDummyAmount(caster, 196);
      if (rot !== undefined && diseasesByCaster(victim, caster) > 0) mod = addPct(mod, rot);
    }
  }
  // Judgement of Vengeance / of Corruption (U l.8463–8479, S6a Task 4): SPELLFAMILY_PALADIN, flags[1] 0x400000 and SpellIconID 2292: the
  // stacks of the first of the victim's PERIODIC_DAMAGE effects that is Holy Vengeance 31803 or Blood Corruption 53742 cast by the caster,
  // AddPct(DoneTotalMod, 10 × stacks).
  if (spell.family === 10 && (spell.familyFlags[1]! & 0x400000) && spell.icon === 2292) {
    const dot = victim.auras.find((a) => (a.spell === 31803 || a.spell === 53742) && a.source === caster.id && recordOf(a.spell)?.effects.some((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_DAMAGE));
    if (dot) mod = addPct(mod, 10 * (dot.stacks ?? 1));
  }
  // The hunter's case (U l.8512–8517; S8a1 Task 8): Steady Shot (SPELLFAMILY_HUNTER, flags[1] 0x1) with the caster's Glyph of Steady Shot
  // 56826 (GetAuraEffect(56826, 0): the sheet's passive glyph or a held one alike) gains AddPct of its amount while the victim holds a
  // PERIODIC_DAMAGE of the hunter's family with flags[0] 0x4000 (Serpent Sting) from this caster (GetAuraEffect(type, family, flags, …,
  // casterGUID), the spell's family flags).
  if (spell.family === 9 && (spell.familyFlags[1]! & 0x1)) {
    const glyph = auraEffectsOf(caster).find((e) => e.spell === GLYPH_OF_STEADY_SHOT && e.i === 0);
    if (glyph && auraEffectsOf(victim).some((e) => e.aura === AURA.PERIODIC_DAMAGE && e.source === caster.id && e.family === 9 && (recordOf(e.spell)!.familyFlags[0] & 0x4000) !== 0))
      mod = addPct(mod, glyph.amount);
  }
  return mod;
}

/** Ice Lance's SpellIconID 186, the Glyph of Ice Lance 56377 (U l.8410–8416); Torment the Weak's SpellIconID 3263 (U l.8425). */
const ICON_ICE_LANCE = 186, GLYPH_OF_ICE_LANCE = 56377, ICON_TORMENT_THE_WEAK = 3263;
/** MECHANIC_SLOW_ATTACK 8, MECHANIC_SNARE 11 (SharedDefines.h l.1321, l.1324). */
const MECHANIC_SLOW_ATTACK = 8, MECHANIC_SNARE = 11;
const holdsAura = (u: Unit, spell: number): boolean => (u.sheet?.auras ?? []).includes(spell) || u.auras.some((a) => a.spell === spell);
/**
 * Unit::HasAuraWithMechanic (U l.5892–5907) over the unit's applied auras: the spell's Mechanic, or an effect's with an Effect. A sheet's
 * passive aura counts too (a player's own; none has these mechanics).
 */
export function hasAuraWithMechanic(u: Unit, mask: number): boolean {
  const has = (id: number): boolean => {
    const r = recordOf(id);
    if (!r) return false;
    if (r.mechanic && (mask & (1 << r.mechanic))) return true;
    return r.effects.some((e) => e.effect !== 0 && e.mechanic !== undefined && e.mechanic !== 0 && (mask & (1 << e.mechanic)) !== 0);
  };
  return u.auras.some((a) => has(a.spell)) || (u.sheet?.auras ?? []).some(has);
}

/** The Glyph of Steady Shot (U l.8515). */
const GLYPH_OF_STEADY_SHOT = 56826;

/**
 * OVERRIDE_CLASS_SCRIPTS 7277's percent, or 0 (U l.10072–10088 melee, l.8345–8362 spell): Merciless Combat (SpellIconID 2656) at
 * !HealthAbovePct(35) (health ≤ CountPctFromMaxHealth(35): uint32(maxHealth × 35.0f / 100.0f), Unit.h l.1132–1135), on the spell path
 * only for w0 0x2 or w1 0x2 (Icy Touch, Howling Blast; l.8350); Tundra Stalker while the victim holds Frost Fever 55095 of any caster
 * (HasAura(55095)). The melee path passes no `spell`: it has no family test (l.10075–10079). The caller has checked IsAffectedOnSpell.
 */
export function classScript7277(victim: Unit, e: { spell: number; amount: number }, spell: SpellInfo | null): number {
  if (recordOf(e.spell)?.icon === 2656) {
    if (spell && !((spell.familyFlags[0] & 0x2) || (spell.familyFlags[1] & 0x2))) return 0;
    return victim.hp <= Math.trunc(f(f(victim.maxHp * 35) / 100)) ? e.amount : 0;
  }
  return victim.auras.some((a) => a.spell === 55095) ? e.amount : 0;
}

/** Unit::GetAuraEffect(SPELL_AURA_PERIODIC_DAMAGE, family, flags [0], 0, 0, caster) (U l.5611–5625): a DoT of the family and flags by this caster. */
const holdsDot = (victim: Unit, family: number, flags0: number, caster: Unit): boolean =>
  auraEffectsOf(victim).some((e) => e.aura === AURA.PERIODIC_DAMAGE && e.source === caster.id && e.family === family && (recordOf(e.spell)!.familyFlags[0] & flags0) !== 0);

/** Death's Embrace at the victim 6917, 6926, 6928 and at the caster 6916, 6925, 6927; Soul Siphon 4992, 4993; Twisted Faith 7377. */
const EMBRACE_VICTIM: ReadonlySet<number> = new Set([6917, 6926, 6928]), EMBRACE_SELF: ReadonlySet<number> = new Set([6916, 6925, 6927]);
const PRIEST_WARLOCK_SCRIPTS: ReadonlySet<number> = new Set([...EMBRACE_VICTIM, ...EMBRACE_SELF, 4992, 4993, 7377]);
/**
 * The percent of those class scripts, or 0 (U l.8294–8336, l.8371–8377; 20 Dec 2026). The caller has checked IsAffectedOnSpell.
 * - Death's Embrace (l.8296–8303, l.8331–8336): its amount at a victim below 35 % health, or (the Drain Life effect) while the caster is below 20 %;
 * - Soul Siphon (l.8305–8330): effect 0's value for each stack of the victim's warlock auras (any warlock's) with w1 0x0004071B or w0 0x8044C402,
 *   at most its amount;
 * - Twisted Faith (l.8371–8377): its amount while the victim holds the caster's Shadow Word: Pain (w0 0x8000).
 */
function priestWarlockScript(caster: Unit, victim: Unit, e: AuraEffectView, healthless35: boolean): number {
  if (e.misc === 7377) return holdsDot(victim, 6, 0x8000, caster) ? e.amount : 0;
  if (EMBRACE_VICTIM.has(e.misc)) return healthless35 ? e.amount : 0;
  if (EMBRACE_SELF.has(e.misc)) return caster.alive && caster.hp < Math.trunc(f(f(caster.maxHp * 20) / 100)) ? e.amount : 0;
  const step = plainValue(e.spell, 0);
  let percent = 0;
  for (const a of victim.auras) {
    const r = recordOf(a.spell);
    if (r?.family === 5 && ((r.familyFlags[1]! & 0x0004071b) || (r.familyFlags[0]! & 0x8044c402))) percent += step * (a.stacks ?? 1);
  }
  return Math.min(percent, e.amount);
}

/** OVERRIDE_CLASS_SCRIPTS 7293, Rage of Rivendare (U l.8364–8369 spell, l.10089–10094 melee). */
export const RAGE_OF_RIVENDARE = 7293;
/**
 * Rage of Rivendare's percent, or 0 (U l.8364–8369 spell, l.10089–10094 melee; the Unholy Death Knight, 18 Dec 2026): while the victim holds a
 * SPELL_AURA_PERIODIC_DAMAGE effect of SPELLFAMILY_DEATHKNIGHT with family flags [1] 0x02000000 (Blood Plague) of any caster
 * (Unit::GetAuraEffect(type, family, f0, f1, f2) without a caster GUID), GetSpellInfo()->GetRank() × 2.0f (its talent rank: 50121 is rank 5, +10).
 * The caller has checked IsAffectedOnSpell.
 */
export function rageOfRivendare(victim: Unit, e: { spell: number }): number {
  const plagued = victim.auras.some((a) => {
    const r = recordOf(a.spell);
    return !!r && r.family === 15 && (r.familyFlags[1]! & 0x02000000) !== 0 && r.effects.some((x) => AURA_EFFECTS.has(x.effect) && x.aura === AURA.PERIODIC_DAMAGE);
  });
  if (!plagued) return 0;
  const rank = rankOf(e.spell);
  if (rank === 0) throw new Error(`aura ${e.spell}: Rage of Rivendare without a talent rank (SpellInfo::GetRank)`);
  return f(rank * 2);
}

/** Dirty Deeds' class scripts in SpellDamageBonusDone (U l.8390–8393) and in MeleeDamageBonusDone (U l.10108–10109). */
const DIRTY_DEEDS_SPELL: ReadonlySet<number> = new Set([6427, 6428, 6579, 6580]);
export const DIRTY_DEEDS_MELEE: ReadonlySet<number> = new Set([6427, 6428]);
/** SPELL_AURA_ABILITY_IGNORE_AURASTATE 262 (SpellAuraDefines.h). */
const ABILITY_IGNORE_AURASTATE = 262;

/**
 * Dirty Deeds' OVERRIDE_CLASS_SCRIPTS (U l.8389–8402 and l.10107–10117; the Subtlety Rogue, 17 Dec 2026): when the victim
 * HasAuraState(AURA_STATE_HEALTHLESS_35_PERCENT, spell, caster) (U l.7463–7487: alive and HealthBelowPct(35), U l.639), the percent is minus
 * the amount of the same aura's effect 0 ("effect 0 has expected value but in negative state": Dirty Deeds' MOD_DAMAGE_PERCENT_TAKEN −10/−20);
 * else 0. The caller has checked IsAffectedOnSpell. A caster's ABILITY_IGNORE_AURASTATE affecting the spell (U l.7469–7472) is not built.
 */
export function dirtyDeeds(caster: Unit, victim: Unit, e: { spell: number; key: string }, spell: SpellInfo): number {
  const ignore = auraEffectsOf(caster).find((x) => x.aura === ABILITY_IGNORE_AURASTATE && isAffected(spell, x.family, x.classMask));
  if (ignore) throw new Error(`${caster.name}: ABILITY_IGNORE_AURASTATE of aura ${ignore.spell} in HasAuraState (U l.7469–7472) is not built`);
  if (!(victim.alive && victim.hp < Math.trunc(f(f(victim.maxHp * 35) / 100)))) return 0;
  // GetBase()->GetEffect(0): the same aura's (mods.ts: one key per aura).
  const first = auraEffectsOf(caster).find((x) => x.key === e.key && x.i === 0);
  if (!first) throw new Error(`${caster.name}: Dirty Deeds ${e.spell} without its effect 0`);
  return -first.amount;
}

/** SPELL_AURA_LINKED 284 (SAD l.347): Crypt Fever and Ebon Plague. */
const AURA_LINKED = 284;

/**
 * Unit::GetDiseasesByCaster (U l.5921–5975): the target's PERIODIC_DAMAGE, then SPELL_AURA_LINKED aura effects of a DISPEL_DISEASE
 * spell cast by `caster`, each counted (an aura with both would count twice; no kit disease has). `consume` is mode 1 (l.5945–5950,
 * Obliterate without Annihilation's luck): each counted aura is removed by its id and caster (RemoveAura(id, casterGUID): every aura of
 * that id from that caster, AURA_REMOVE_BY_DEFAULT) and the walk of that aura type starts again; a removed aura's other effects leave the
 * lists with it, so mode 1 counts one per removed aura (no kit disease has two effects of one counted type). The Dancing Rune Weapon's
 * diseases (l.5933–5934, l.5942) are S4's.
 */
export function diseasesByCaster(target: Unit, caster: Unit, consume?: { world: World; at: number }): number {
  let count = 0;
  for (const type of [AURA.PERIODIC_DAMAGE, AURA_LINKED])
    for (let i = 0; i < target.auras.length; i++) {
      const a = target.auras[i]!;
      const record = recordOf(a.spell);
      if (!record || a.source !== caster.id || (record.dispel ?? 0) !== DISPEL.DISEASE) continue;
      const n = record.effects.filter((e) => AURA_EFFECTS.has(e.effect) && e.aura === type).length;
      if (!n) continue;
      if (!consume) { count += n; continue; }
      count += 1;
      for (const same of target.auras.filter((x) => x.spell === a.spell && x.source === caster.id)) removeAuraEntry(consume.world, target, same, "default", consume.at);
      i = -1;
    }
  return count;
}

/**
 * Unit::GetDummyAuraEffect(SPELLFAMILY_DEATHKNIGHT, icon, EFFECT_0) (Unit.h l.1454: GetAuraEffect over the DUMMY auras, U l.5597–5609): the sheet's passive effect,
 * then a held aura's (by its record's effect index); its amount, or undefined. Annihilation 2710, Improved Icy Touch 2721, Glacier Rot 196.
 */
export function dkDummyAmount(caster: Unit, icon: number): number | undefined {
  const isDk = (spell: number): boolean => recordOf(spell)?.family === 15 && recordOf(spell)?.icon === icon;
  const passive = caster.sheet?.auraEffects.find((e) => e.aura === AURA.DUMMY && e.i === 0 && isDk(e.spell));
  if (passive) return passive.amount;
  for (const a of caster.auras) {
    const e = isDk(a.spell) ? recordOf(a.spell)!.effects.find((x) => x.i === 0 && AURA_EFFECTS.has(x.effect) && x.aura === AURA.DUMMY) : undefined;
    if (e) return heldAmount(a, e);
  }
  return undefined;
}

/**
 * SpellInfo::ValidateAttribute6SpellDamageMods (SI l.1655–1677): without SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS every
 * done mod counts; with it a DoT takes none (l.1675–1676), and a direct spell (Lightning Overload's 45284 and 45297, SIC l.910–915) only an
 * aura that lowers it, or one of its own spell family the caster cast itself, not from an item (the views do not carry the cast item: no
 * item's passive of a class family is a done-percent aura); Scourge Strike's 70890 special case is built.
 * Necrosis' 51460 takes none (l.1669–1671).
 */
export function validateAttribute6(spell: SpellInfo, kind: "direct" | "dot", aura?: Pick<AuraEffectView, "spell" | "amount" | "source" | "family">, caster?: Unit): boolean {
  if (!hasAttr(spell, ATTR.IGNORE_CASTER_DAMAGE_MODIFIERS)) return true;
  // Scourge Strike's shadow part 70890 with an aura effect (SI l.1661–1667; the Unholy Death Knight, 18 Dec 2026): the aura's spell has icon
  // 3086, or is SPELLFAMILY_DEATHKNIGHT with family flags & flag96(8388608, 64, 16) or icon 235 or 154. Without one it falls through to the
  // last line, which needs an aura effect: false.
  if (spell.id === 70890) {
    const r = aura ? recordOf(aura.spell) : undefined;
    if (!r) return false;
    return r.icon === 3086 || (r.family === 15 && ((r.familyFlags[0]! & 8388608) !== 0 || (r.familyFlags[1]! & 64) !== 0 || (r.familyFlags[2]! & 16) !== 0 || r.icon === 235 || r.icon === 154));
  }
  // Necrosis' damage: no profits for done and taken (SI l.1669–1671; S12a2 Task 3).
  if (spell.id === 51460) return false;
  return kind !== "dot" && aura !== undefined && (aura.amount < 0 || (aura.source === caster?.id && aura.family === spell.family));
}

/**
 * The spell power share of damage done (U l.8650–8700), DoneTotal's int32: the coefficient is
 * spell_bonus_data's (direct or DoT, U l.8654–8680, a float) when the spell has a row, else the effect's
 * BonusMultiplier (U l.8652); × 100, the BONUS_MULTIPLIER spell mod, ÷ 100 (U l.8692–8697); then
 * int32(spell power × coefficient × level penalty × stack) (U l.8699). The level penalty
 * (CalculateLevelPenalty) is 1 for every kit spell (all above level 20).
 */
/**
 * Unit::SpellBaseDamageBonusDone (U l.8847–8877) of a school mask: the sheet's spell power holds its passive auras (sheet.ts l.377); the
 * MOD_DAMAGE_DONE auras held in the fight add theirs for the school, when their spell needs no item (EquippedItemClass -1 and no inventory type).
 */
export function spellBaseDamageBonusDone(caster: Unit, schoolMask: number): number {
  const { sheet, ...fight } = caster;
  const ofSchool = (e: AuraEffectView): boolean => (e.misc & schoolMask) !== 0 && e.itemClass === -1 && recordOf(e.spell)?.itemInventoryMask === 0;
  // A non-player (a pet, S8a2 Task 7) has no base spell power and no stat or attack power share (l.8858–8877: the player's part): its
  // MOD_DAMAGE_DONE of the spell's school alone, passives and held auras alike (the hunter pet's 825 is misc 126, so none for Bite).
  if (caster.kind === "pet") return auraSum(caster, AURA.MOD_DAMAGE_DONE, ofSchool);
  const held = caster.auras.length === 0 ? 0 : auraSum(fight, AURA.MOD_DAMAGE_DONE, ofSchool);
  return Math.trunc(sheet?.spellPower ?? 0) + held;
}

export function spellPowerShare(caster: Unit, spell: SpellInfo, index: number, kind: "direct" | "dot", stack = 1, ctx?: CastContext): number {
  const row = bonusOf(spell.id);
  let coefficient = f(row ? (kind === "dot" ? row.dot : row.direct) : spell.effects.find((e) => e.i === index)?.bonusMultiplier ?? 0);
  const power = spellBaseDamageBonusDone(caster, spell.school);
  if (!coefficient || !power) return 0;
  const factorMod = f(1 * stack);
  coefficient = f(coefficient * 100);
  coefficient = applyModF(caster, spell, OP.BONUS_MULTIPLIER, coefficient, ctx);
  coefficient = f(coefficient / 100);
  return Math.trunc(f(f(power * coefficient) * factorMod));
}

/**
 * Damage done (U l.8536–8708): IGNORE_CASTER_MODIFIERS returns the value (U l.8541); a spell of damage class
 * NONE without a bonus row gets no spell power and no DAMAGE mod (U l.8681–8686); else (value + the spell
 * power share) × the done mods, then the DAMAGE or DOT spell mod on the float, as uint32 (U l.8702–8707).
 * SPELL_ATTR6_IGNORE_CASTER_DAMAGE_MODIFIERS filters the done-percent auras (pctDone, validateAttribute6) and skips the
 * flat versus bonus (U l.8570–8576), which the runner does not build anyway; a class-NONE DoT with it and no bonus row
 * (Ignite 12654) deals its base points (U l.8681–8686).
 * The attack-power coefficients are built (U l.8654–8680, apCoeffMod). Left out: MOD_FLAT_SPELL_DAMAGE_VERSUS (creature
 * types, U l.8573) and the class-script flat bonuses (U l.8579–8600), which no kit aura has.
 */
export function damageDone(world: World, caster: Unit, victim: Unit, spell: SpellInfo, index: number, value: number, kind: "direct" | "dot", stack = 1, ctx?: CastContext): number {
  if (hasAttr(spell, ATTR.IGNORE_CASTER_MODIFIERS)) return value;
  // A totem's damage takes its owner's bonus (totems.ts, 17 Dec 2026): SpellDamageBonusDone returns the owner's (U l.8544–8552), whose
  // SpellPctDamageModsDone is the owner's too (l.8216–8224).
  if (caster.kind === "totem") return damageDone(world, registeredOwner(caster), victim, spell, index, value, kind, stack, ctx);
  const row = bonusOf(spell.id);
  // spell_bonus_data's attack-power coefficients (U l.8654–8680): int32(coefficient × stack × ApCoeffMod × (the victim's
  // MELEE_ATTACK_POWER_ATTACKER_BONUS + the total attack power)), for the main hand (a ranged spell is not built).
  const apCoefficient = row ? (kind === "dot" ? row.apDot : row.ap) : 0;
  let apShare = 0;
  // ApCoeffMod and the class scripts' DoneTotal (U l.8562, l.8620–8642), read before the coefficients (Blood Boil's + 95).
  const scripted = apCoeffMod(caster, spell, victim);
  if (apCoefficient > 0) {
    if (!caster.sheet) throw new Error(`spell ${spell.id}: an attack-power coefficient needs the caster's sheet`);
    // RANGED_ATTACK for a ranged weapon spell that is not melee (U l.8661, l.8673; S8a1 Task 4): the victim's RANGED_ATTACK_POWER_ATTACKER_BONUS
    // 127 + the total ranged attack power (GetTotalAttackPowerValue(RANGED_ATTACK) U l.11969–11994); a ranged-class spell otherwise reads
    // BASE_ATTACK (Avenger's Shield, Hammer of Wrath: S6a Task 7).
    const ap = spell.cast.dmgClass !== DMG_CLASS.MELEE && isRangedWeaponSpell(spell)
      ? f(auraSum(victim, RANGED_ATTACK_POWER_ATTACKER_BONUS) + totalAttackPower({ attackPowerFields: caster.sheet.rangedAttackPowerFields }))
      : f(auraSum(victim, MELEE_ATTACK_POWER_ATTACKER_BONUS) + totalAttackPower(caster.sheet));
    apShare = Math.trunc(f(f(f(f(apCoefficient) * stack) * scripted.mod) * ap));
  }
  const done = pctDone(world, caster, victim, spell, kind);
  // A class-NONE spell without a row (U l.8682–8684): (pdamage + DoneTotal) × DoneTotalMod.
  if (!row && spell.cast.dmgClass === DMG_CLASS.NONE) return Math.max(0, Math.trunc(f(f(value + scripted.flat) * done)));
  // DoneTotal: the scripts' flat part (l.8639), the AP share (l.8673–8676) and the spell power share (l.8699), int32 sums.
  const total = scripted.flat + apShare + spellPowerShare(caster, spell, index, kind, stack, ctx);
  const damage = applyModF(caster, spell, kind === "dot" ? OP.DOT : OP.DAMAGE, f(f(value + total) * done), ctx);
  return Math.max(0, Math.trunc(damage));
}

/**
 * The Death Knight's case of SpellDamageBonusDone (U l.8620–8642): ApCoeffMod (`mod`: 1, + Impurity, the DUMMY of icon 1986,
 * effect 0: AddPct) and DoneTotal's flat part (`flat`). The Sigil of the Vengeful Heart (l.8622–8628) is an error. Blood
 * Boil (family flag [0] 0x40000) on a victim with a PERIODIC_DAMAGE of family 15 and flag [2] 0x2 from this caster
 * (GetAuraEffect(type, family, 0, 0, 0x2, caster) U l.5611–5625: either disease, Spell.dbc 55078 and 55095 [0, …, 2]):
 * DoneTotal + 95 and ApCoeffMod 1.5835, which replaces Impurity's, set just above it (l.8636–8641).
 */
function apCoeffMod(caster: Unit, spell: SpellInfo, victim: Unit): { mod: number; flat: number } {
  if (spell.family !== 15) return { mod: 1, flat: 0 };
  if (spell.familyFlags[0] & 0x2000 && auraEffectsOf(caster).some((e) => e.spell === 64962)) throw new Error(`spell ${spell.id}: the Sigil of the Vengeful Heart (U l.8622–8628) is not built`);
  const impurity = caster.sheet?.auraEffects.find((e) => e.aura === AURA.DUMMY && e.i === 0 && recordOf(e.spell)?.family === 15 && recordOf(e.spell)?.icon === 1986);
  let mod = impurity ? f(1 + f(f(impurity.amount) / 100)) : 1, flat = 0;
  if (spell.familyFlags[0] & 0x00040000 && auraEffectsOf(victim).some((e) => e.aura === AURA.PERIODIC_DAMAGE && e.family === 15 && e.source === caster.id && (recordOf(e.spell)!.familyFlags[2] & 0x2) !== 0)) {
    flat = 95;
    mod = f(1.5835);
  }
  return { mod, flat };
}

/**
 * The spells whose aura is AURA_STATE_CONFLAGRATE (SpellInfo::LoadAuraState SI l.2005–2011): a warlock's (family 5) Immolate (flags [0] & 4)
 * or Shadowflame's DoT (flags [2] & 2).
 */
export function setsConflagrateState(spell: number): boolean {
  const r = recordOf(spell);
  return !!r && r.family === 5 && ((r.familyFlags[0]! & 4) !== 0 || (r.familyFlags[2]! & 2) !== 0);
}
/**
 * AURA_STATE_CONFLAGRATE in the unit's UNIT_FIELD_AURASTATE (Unit::HasAuraState without a caster, U l.7463–7487): set while any unit's aura with
 * that state is on it (_ApplyAura's ModifyAuraState U l.4581–4590; _UnapplyAura clears it when none is left, l.4644–4688).
 */
export const holdsConflagrateState = (unit: Unit): boolean => unit.auras.some((a) => setsConflagrateState(a.spell));

/**
 * The runners' spells with SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS 0x00200000 (SpellInfo.h l.198) in spell_custom_attr (read 11 Dec 2026; the
 * table is not exported): Improved Devouring Plague's 63675; Conflagrate 17962 (db_world 2026_07_25_06.sql l.48, read 17 Dec 2026); Wandering Plague's damage 50526 (attributes 2097152, read 18 Dec 2026).
 */
const NO_POSITIVE_TAKEN_BONUS: ReadonlySet<number> = new Set([63675, 17962, 50526]);

/** SpellInfo::GetAllEffectsMechanicMask (SI l.1926–1935): the spell's Mechanic and each effect's (an effect that is one), as a set. */
export function allEffectsMechanics(spell: SpellRecord): Set<number> {
  const out = new Set<number>();
  if (spell.mechanic) out.add(spell.mechanic);
  for (const e of spell.effects) if (e.effect && e.mechanic) out.add(e.mechanic);
  return out;
}

/**
 * Damage taken (U l.8710–8810), as a float: MOD_DAMAGE_PERCENT_TAKEN by school (U l.8720) and
 * MOD_DAMAGE_FROM_CASTER from this caster on the spell's family and mask (U l.8725–8733), as uint32
 * (U l.8806–8808).
 * Mechanic damage taken (U l.8735–8762; the Feral Druid, 11 Dec 2026): for a spell with mechanics (GetAllEffectsMechanicMask), the victim's
 * MOD_MECHANIC_DAMAGE_TAKEN_PERCENT of one of them (ValidateAttribute6SpellDamageMods; a Death Knight's only from this caster): the largest
 * positive amount and the smallest negative one, each AddPct. On Rising Gods (`profile`) the Death Knight's counts for everyone: a Shadow
 * Priest's Devouring Plague ticks 1.34 times his Shadow Word: Pain with an Unholy Death Knight's Ebon Plague in the raid (the median of 67
 * players), 1.02 times without (24; uwu-logs, December 2026), so its 30 % on diseases reaches it.
 * SpellBaseDamageBonusTaken (flat, U l.8764–8787; the Subtlety Rogue's Hemorrhage 48660, 17 Dec 2026): spellBaseDamageBonusTaken.
 * Not built (no S1 target has them): the victim's dummy auras (processDummyAuras U l.8812). Sanctified Wrath's bypass (U l.8796–8805) is
 * melee.ts ignoreTargetResistModifiers.
 */
export function damageTaken(caster: Unit, victim: Unit, spell: SpellInfo, damage: number, _kind: "direct" | "dot", profile: ServerProfile = "azerothcore"): number {
  // The modelled defensives (defensiveModels.ts, put on without the runner: no `since`) count only in combat.ts
  // dealDamage's takenModifier. The runner's taken step cannot see them: an error. A runner unit casts its defensives through
  // the runner (defensives.ts useDefensive, S2c1 Task 10); only a model unit puts a modelled one on.
  const modelled = victim.auras.find((a) => a.since === undefined && MODEL_DEFENSIVES[defensiveOfAura(a.spell)?.spell ?? -1]?.taken);
  if (modelled) throw new Error(`spell ${spell.id}: unit ${victim.id} holds the modelled defensive ${modelled.spell} (defensiveModels.ts), which only combat.ts dealDamage counts; the runner's damage on it is not built`);
  let mod = auraProductF(victim, AURA.MOD_DAMAGE_PERCENT_TAKEN, (e) => (e.misc & spell.school) !== 0);
  mod = f(mod * auraProductF(victim, AURA.MOD_DAMAGE_FROM_CASTER, (e: AuraEffectView) => e.source === caster.id && isAffected(spell, e.family, e.classMask)));
  const mechanics = allEffectsMechanics(spell);
  if (mechanics.size) {
    let max = 0, min = 0;
    for (const e of auraEffectsOf(victim)) {
      if (e.aura !== MOD_MECHANIC_DAMAGE_TAKEN_PERCENT || !validateAttribute6(spell, _kind, e, caster)) continue;
      if (profile !== "rising-gods" && recordOf(e.spell)?.family === 15 && e.source !== caster.id) continue;
      if (!mechanics.has(e.misc)) continue;
      if (e.amount > 0) { if (e.amount > max) max = e.amount; } else if (e.amount < min) min = e.amount;
    }
    mod = addPct(addPct(mod, max), min);
  }
  const total = takenFlat(caster, victim, spell, _kind);
  // SPELL_ATTR0_CU_NO_POSITIVE_TAKEN_BONUS (U l.8789–8794): a TakenTotalMod above 1 becomes 1 and TakenTotal 0, before Sanctified Wrath's part
  // (l.8796–8805).
  const noBonus = NO_POSITIVE_TAKEN_BONUS.has(spell.id) && mod > 1;
  if (noBonus) mod = 1;
  mod = ignoreTargetResistModifiers(caster, mod, spell.school);
  // float(pdamage) + TakenTotal, × TakenTotalMod, uint32 of at least 0 (l.8807–8809).
  return Math.max(0, Math.trunc(f(f(damage + (noBonus ? 0 : total)) * mod)));
}

/** PROC_FLAG_TAKEN_PERIODIC (SpellMgr.h l.130). */
const PROC_FLAG_TAKEN_PERIODIC = 0x00080000;

/**
 * Unit::SpellBaseDamageBonusTaken (U l.8881–8890; the Subtlety Rogue, 17 Dec 2026): the victim's MOD_DAMAGE_TAKEN of the spell's school; a DoT
 * leaves out an aura that uses charges and procs on PROC_FLAG_TAKEN_PERIODIC (Xinef's case; Hemorrhage 48660 has no such flag, so its +75
 * counts for Rupture's and Garrote's ticks).
 */
export function spellBaseDamageBonusTaken(victim: Unit, schoolMask: number, kind: "direct" | "dot"): number {
  return auraSum(victim, AURA.MOD_DAMAGE_TAKEN, (e) => (e.misc & schoolMask) !== 0
    && !(kind === "dot" && e.charges !== undefined && ((recordOf(e.spell)?.procFlags ?? 0) & PROC_FLAG_TAKEN_PERIODIC) !== 0));
}

/**
 * TakenTotal (U l.8764–8787): int32(SpellBaseDamageBonusTaken × the coefficient × the victim's CalculateLevelPenalty × stack). The coefficient is
 * spell_bonus_data's (dot or direct) when the spell has a row and it is above 0, else the caster's CalculateDefaultCoefficient (× stack: 1 here,
 * the ticks' and the direct damage's). 0 without a flat benefit.
 */
function takenFlat(caster: Unit, victim: Unit, spell: SpellInfo, kind: "direct" | "dot"): number {
  const benefit = spellBaseDamageBonusTaken(victim, spell.school, kind);
  if (!benefit) return 0;
  const row = bonusOf(spell.id);
  let coeff = f(row ? (kind === "dot" ? row.dot : row.direct) : 0);
  if (coeff <= 0) coeff = defaultCoefficient(caster, spell, kind);
  // CalculateLevelPenalty of the victim (U l.3248–3267): 1 for a non-player; a player victim's is not built.
  if (victim.kind === "player") throw new Error(`spell ${spell.id} at ${victim.name}: a player victim's taken flat benefit (CalculateLevelPenalty, U l.3248–3267) is not built`);
  return Math.trunc(f(f(benefit * coeff) * 1));
}

/** SpellInfo::CalcCastTime without a caster (SI l.2777–2792): the base, +500 for a ranged-slot spell that is not auto-repeat, at least 0. */
function baseCastTime(spell: SpellInfo): number {
  let time = spell.cast.castTime;
  if (hasAttr(spell, ATTR.USES_RANGED_SLOT) && !hasAttr(spell, ATTR.AUTO_REPEAT)) time += 500;
  return Math.max(0, time);
}

/** SPELL_ATTR1_IS_CHANNELED, _IS_SELF_CHANNELED (SpellInfo::IsChanneled, SI l.1301–1304). */
const isChanneledSpell = (spell: SpellInfo): boolean => hasAttr(spell, ATTR.IS_CHANNELED) || hasAttr(spell, ATTR.IS_SELF_CHANNELED);

/** SpellInfo::GetMaxTicks (SI l.2794–2822): the duration (at most 30 s) over the first periodic damage, heal, leech or client trigger's amplitude; 1 without a duration, else 6. */
function maxTicks(spell: SpellInfo): number {
  let duration = spell.cast.duration;
  if (duration === 0) return 1;
  if (duration > 30000) duration = 30000;
  for (const e of spell.effects) {
    // PERIODIC_DAMAGE 3, PERIODIC_HEAL 8, PERIODIC_TRIGGER_SPELL_FROM_CLIENT 48, PERIODIC_LEECH 53.
    if (e.effect === EFFECT_APPLY_AURA && (e.aura === AURA.PERIODIC_DAMAGE || e.aura === 8 || e.aura === 48 || e.aura === 53) && e.amplitude)
      return Math.trunc(duration / e.amplitude);
  }
  return 6;
}

/**
 * Unit::CalculateDefaultCoefficient (U l.13283–13303) with GetCastingTimeForBonus (U l.13165–13253): (CastingTime / 3500) × DotFactor, a DoT's
 * DotFactor (duration / 15000) / GetMaxTicks for a non-channel. The casting time from CalcCastTime (a channel's its duration): 1500 to 7000, a
 * non-channel DoT's 3500; a spell with periodic damage and direct damage splits it by the portion over time; an area halves it; a leech halves
 * it; −5 % per other aura effect. A creature caster's 0 (not a pet: 3500) is not built for the runner's casters (players and pets).
 */
function defaultCoefficient(caster: Unit, spell: SpellInfo, kind: "direct" | "dot"): number {
  if (caster.kind !== "player" && caster.kind !== "pet") throw new Error(`spell ${spell.id}: CalculateDefaultCoefficient for a ${caster.kind} caster (U l.13168–13169) is not built`);
  const channeled = isChanneledSpell(spell);
  let dotFactor = f(1);
  if (kind === "dot") {
    const duration = spell.cast.duration;
    if (!channeled && duration > 0) dotFactor = f(duration / 15000);
    const ticks = maxTicks(spell);
    if (ticks) dotFactor = f(dotFactor / ticks);
  }
  let casting = channeled ? spell.cast.duration : baseCastTime(spell);
  // GetCastingTimeForBonus (uint32 arithmetic).
  if (casting > 7000) casting = 7000;
  if (casting < 1500) casting = 1500;
  if (kind === "dot" && !channeled) casting = 3500;
  let overTime = 0, effects = 0, direct = false, area = false;
  for (const e of spell.effects) {
    if (DIRECT_EFFECTS.has(e.effect)) direct = true;
    else if (e.effect === EFFECT_APPLY_AURA) {
      if (e.aura === AURA.PERIODIC_DAMAGE || e.aura === 8 || e.aura === 53) { if (spell.cast.duration) overTime = spell.cast.duration; }
      else effects++;
    }
    if (isTargetingArea(e)) area = true;
  }
  if (overTime > 0 && direct) {
    let original = baseCastTime(spell);
    if (original > 7000) original = 7000;
    if (original < 1500) original = 1500;
    const ptot = f(f(overTime / 15000) / f(f(overTime / 15000) + f(original / 3500)));
    if (kind === "dot") casting = Math.trunc(f(casting * ptot));
    else casting = ptot < 1 ? Math.trunc(f(casting * f(1 - ptot))) : 0;
  }
  if (area) casting = Math.trunc(casting / 2);
  if (spell.effects.some((e) => e.effect === 9 || (e.effect === EFFECT_APPLY_AURA && e.aura === 53))) casting = Math.trunc(casting / 2);
  for (let i = 0; i < effects; i++) casting = Math.trunc(f(casting * f(0.95)));
  return f(f(casting / f(3500)) * dotFactor);
}
/** SPELL_EFFECT_APPLY_AURA; the direct effects of GetCastingTimeForBonus (U l.13186–13193): SCHOOL_DAMAGE 2, POWER_DRAIN 8, HEALTH_LEECH 9, ENVIRONMENTAL_DAMAGE 7, POWER_BURN 62, HEAL 10. */
const EFFECT_APPLY_AURA = 6, DIRECT_EFFECTS: ReadonlySet<number> = new Set([2, 8, 9, 7, 62, 10]);

/**
 * Crit damage (U l.9200–9235): +100 % for melee and ranged, else +50 % (integer half); the caster's
 * CRIT_DAMAGE_BONUS auras by school, AddPct on the int32 (int32(bonus × mod / 100.0f), U l.9218–9222); then
 * the CRIT_DAMAGE_BONUS spell mod on the bonus part alone (U l.9226–9230). Not built: MOD_CRIT_PERCENT_VERSUS
 * (creature types, U l.9221); the units carry no creature type yet.
 */
export function critDamage(caster: Unit, _victim: Unit, spell: SpellInfo, damage: number, ctx?: CastContext): number {
  let bonus = damage + (spell.cast.dmgClass === DMG_CLASS.MELEE || spell.cast.dmgClass === DMG_CLASS.RANGED ? damage : Math.trunc(damage / 2));
  const mod = auraSum(caster, AURA.MOD_CRIT_DAMAGE_BONUS, (e) => (e.misc & spell.school) !== 0);
  if (bonus !== 0 && mod !== 0) bonus += Math.trunc(f(f(bonus * mod) / 100));
  bonus -= damage;
  bonus = Math.trunc(applyModF(caster, spell, OP.CRIT_DAMAGE_BONUS, bonus, ctx));
  return bonus + damage;
}

/**
 * Cast time in whole ms (SpellInfo::CalcCastTime SI l.2777–2792, WorldObject::ModSpellCastTime O l.3502–3538): the SpellCastTimes base, +500
 * for SPELL_ATTR0_USES_RANGED_SLOT unless auto-repeat (SI l.2785–2786); a negative time is not modified (O l.3504–3505); the CASTING_TIME
 * spell mod (int32); int32(float(time) × UNIT_MOD_CAST_SPEED) for magic spells and for class NONE with SPELL_HASTE_AFFECTS_PERIODIC;
 * int32(float(time) × m_modAttackSpeedPct[RANGED_ATTACK]) for ranged ones (O l.3532–3534: swing.ts attackSpeedOf's ranged percent, the held
 * haste included; S8a1 Task 4); at least 0. The cast speed's float is castSpeedOf's (a 1 ms difference from the server is possible there).
 * A ranged spell with a cast time from a unit without a ranged weapon is not built (an error); an instant stays 0 (the judgements). Left
 * out: the instant-cast cheat, mounts.
 */
export function castTimeOf(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  let time = spell.cast.castTime;
  if (hasAttr(spell, ATTR.USES_RANGED_SLOT) && !hasAttr(spell, ATTR.AUTO_REPEAT)) time += 500;
  if (time < 0) return 0; // O l.3504–3505, then SI l.2791
  time = Math.trunc(applyModF(caster, spell, OP.CASTING_TIME, time, ctx));
  const dmgClass = spell.cast.dmgClass;
  if (dmgClass === DMG_CLASS.MAGIC || (dmgClass === DMG_CLASS.NONE && hasAttr(spell, ATTR.HASTE_AFFECTS_PERIODIC))) time = Math.trunc(f(f(time) * castSpeedOf(caster)));
  else if (dmgClass === DMG_CLASS.RANGED && time !== 0) {
    if (!caster.sheet?.ranged) throw new Error(`spell ${spell.id}: a ranged cast time without a ranged weapon (m_modAttackSpeedPct[RANGED_ATTACK] from the rating and auras alone) is not built`);
    time = Math.trunc(f(f(time) * attackSpeedOf(caster, 2).pct));
  }
  return Math.max(0, time);
}

/**
 * The GCD (S l.9264–9305): StartRecoveryTime; 0 is none (S l.9270–9276, the charmed-pet case aside). Between
 * 1000 and 1500 it takes the GLOBAL_COOLDOWN spell mod (int32), int32(float(gcd) × UNIT_MOD_CAST_SPEED) for
 * category 133 at 1500 when the spell is neither melee, ranged, a ranged-slot spell nor an ability
 * (S l.9292–9296), then stays in 1000–1500 (S l.9298–9301). Outside that range it is unmodified.
 */
export function gcdOf(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  let gcd = spell.cast.gcd;
  if (!gcd) return 0;
  // A guardian without CharmInfo has no global cooldown (guardians.ts GuardianState.noGlobalCooldown; S l.9249–9262, l.9306–9310).
  if ((caster.ai.guardian as { noGlobalCooldown?: true } | undefined)?.noGlobalCooldown) return 0;
  if (gcd >= 1000 && gcd <= 1500) {
    // "gcd modifier auras are applied only to own spells and only players have such mods" (S l.9289–9291): a pet's GCD takes none of its owner's.
    if (caster.kind !== "pet") gcd = Math.trunc(applyModF(caster, spell, OP.GLOBAL_COOLDOWN, gcd, ctx));
    if (spell.cast.gcdCategory === 133 && spell.cast.gcd === 1500 && spell.cast.dmgClass !== DMG_CLASS.MELEE && spell.cast.dmgClass !== DMG_CLASS.RANGED
      && !hasAttr(spell, ATTR.USES_RANGED_SLOT) && !hasAttr(spell, ATTR.IS_ABILITY))
      gcd = Math.trunc(f(f(gcd) * castSpeedOf(caster)));
    gcd = Math.min(1500, Math.max(1000, gcd));
  }
  return gcd;
}

/**
 * The spell's own cooldown (P l.11139–11194): RecoveryTime and CategoryRecoveryTime each take the COOLDOWN
 * spell mod when above 0 (the category's unless NO_CATEGORY_COOLDOWN_MODS), negatives become 0, and the
 * spell's time is RecoveryTime, or the category's when that is 0 (P l.11192–11193).
 * MOD_COOLDOWN (P l.11176–11183) applies only to spells the player knows, which the runner cannot tell yet:
 * a caster holding it is an error. Left out: item cooldowns, auto-repeat shots.
 */
export function cooldownOf(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (auraSum(caster, MOD_COOLDOWN) !== 0) throw new Error(`spell ${spell.id}: MOD_COOLDOWN on unit ${caster.id} is not built yet`);
  let rec = spell.cast.recovery, catrec = spell.cast.categoryRecovery;
  if (rec > 0) rec = Math.trunc(applyModF(caster, spell, OP.COOLDOWN, rec, ctx));
  if (catrec > 0 && !hasAttr(spell, ATTR.NO_CATEGORY_COOLDOWN_MODS)) catrec = Math.trunc(applyModF(caster, spell, OP.COOLDOWN, catrec, ctx));
  rec = Math.max(0, rec);
  catrec = Math.max(0, catrec);
  return rec || catrec;
}

/**
 * The category's time after the COOLDOWN spell mod (catrecTime, P l.11163–11194), which the category's other spells of the
 * same family take (P l.11198–11240; cast.ts shareCategoryCooldown). 0 without a category.
 */
export function categoryCooldownOf(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  if (!spell.cast.category) return 0;
  let catrec = spell.cast.categoryRecovery;
  if (catrec > 0 && !hasAttr(spell, ATTR.NO_CATEGORY_COOLDOWN_MODS)) catrec = Math.trunc(applyModF(caster, spell, OP.COOLDOWN, catrec, ctx));
  return Math.max(0, catrec);
}

/**
 * The mana cost (SI l.2829–2915): ManaCost + int32(CalculatePct(base mana, ManaCostPercentage)) (SI l.2852,
 * GetCreateMana), + UNIT_FIELD_POWER_COST_MODIFIER of the mask's first school (MOD_POWER_COST_SCHOOL,
 * SI l.2868–2871, SAE l.5121–5131), the COST spell mod (SI l.2891–2893, int32), × (1 +
 * UNIT_FIELD_POWER_COST_MULTIPLIER of that school: the float sum of CalculatePct(1.0f, MOD_POWER_COST_SCHOOL_PCT),
 * SI l.2908, SAE l.5108–5119), at least 0. Mana, runes (cost 0: the runes are runes.ts's) and runic power (ManaCost × 10
 * in Spell.dbc); another power type with a cost of 0 costs 0 (Dark Command's rage), with a cost it is an error.
 * A health cost (POWER_HEALTH, Blood Tap): its percentage of GetCreateHealth (SI l.2853–2856, the sheet's baseHealth); the
 * school's flat mod, the COST spell mod and the multiplier as for mana (SI l.2868–2908: none asks the power type, and
 * HandleModPowerCost and HandleModPowerCostPCT SAE l.5108–5131 set them by school only).
 */
/** SPELL_ATTR4_WEAPON_SPEED_COST_SCALING, SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON (SharedDefines.h l.528, l.505). */
const WEAPON_SPEED_COST_SCALING = { ex: 4, bit: 0x00000400 }, REQUIRES_OFF_HAND_WEAPON = { ex: 3, bit: 0x01000000 };
export function powerCostOf(caster: Unit, spell: SpellInfo, ctx?: CastContext): number {
  // Rage as runic power (ManaCost × 10 in Spell.dbc; the warriors, 11 Dec 2026). Energy (the rogues, 11 Dec 2026) as Spell.dbc has it, its
  // percentage of GetMaxPower (SI l.2863–2867); SPELL_ATTR4_WEAPON_SPEED_COST_SCALING (0x00000400, SharedDefines.h l.528: Shiv, l.2882–2896) below. The others are not
  // built; a cost of 0 in them is 0 (Dark Command's rage), which CheckPower passes and
  // TakePower skips (S l.7484–7487, l.5543–5544).
  // Focus (S8a2 Task 7): a hunter pet's, its ManaCost as Spell.dbc has it (Bite's 25), with the same mods (SI l.2847–2911 ask no power type).
  const known = spell.cast.powerType === POWER.MANA || spell.cast.powerType === POWER.RUNE || spell.cast.powerType === POWER.RUNIC_POWER || spell.cast.powerType === POWER.RAGE || spell.cast.powerType === POWER.HEALTH || spell.cast.powerType === POWER.FOCUS || spell.cast.powerType === POWER.ENERGY;
  if (hasAttr(spell, WEAPON_SPEED_COST_SCALING) && spell.cast.powerType !== POWER.ENERGY) throw new Error(`spell ${spell.id}: SPELL_ATTR4_WEAPON_SPEED_COST_SCALING on a cost other than energy is not built`);
  if (spell.cast.powerType === POWER.RUNE && spell.cast.manaCost) throw new Error(`spell ${spell.id}: a rune spell with a ManaCost (GetPower(POWER_RUNE), S l.7484–7487) is not built`);
  const school = firstSchoolBit(spell.school);
  let cost = spell.cast.manaCost;
  // The percentage for mana and health (runes and runic power: "Not implemented yet", SI l.2868–2871).
  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.MANA) cost += Math.trunc(f(f((caster.sheet?.baseMana ?? 0) * spell.cast.manaCostPct) / 100));
  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.ENERGY) cost += Math.trunc(f(f((caster.maxPower ?? 0) * spell.cast.manaCostPct) / 100));
  if (spell.cast.manaCostPct && spell.cast.powerType === POWER.HEALTH) {
    if (!caster.sheet) throw new Error(`spell ${spell.id}: a health cost needs ${caster.name}'s base health (GetCreateHealth, the sheet's)`);
    cost += Math.trunc(f(f(caster.sheet.baseHealth * spell.cast.manaCostPct) / 100));
  }
  cost += auraSum(caster, AURA.MOD_POWER_COST_SCHOOL, (e) => (e.misc & school) !== 0);
  // SPELL_ATTR4_WEAPON_SPEED_COST_SCALING (SI l.2882–2896; Shiv 5938, 17 Dec 2026): + the speed / 100, the form's attackSpeed for a form with
  // a SpellShapeshiftForm row (Stealth's 0), else GetAttackTime of the off hand for SPELL_ATTR3_REQUIRES_OFF_HAND_WEAPON, of the main hand otherwise.
  if (hasAttr(spell, WEAPON_SPEED_COST_SCALING)) {
    const form = heldForm(caster);
    const speed = form ? formAttackSpeedOf(form) : getAttackTime(caster, hasAttr(spell, REQUIRES_OFF_HAND_WEAPON) ? 1 : 0);
    cost += Math.trunc(speed / 100);
  }
  cost = Math.trunc(applyModF(caster, spell, OP.COST, cost, ctx));
  const multiplier = auraEffectsOf(caster).filter((e) => e.aura === AURA.MOD_POWER_COST_SCHOOL_PCT && (e.misc & school) !== 0).reduce((a, e) => f(a + f(e.amount / 100)), 0);
  cost = Math.trunc(f(cost * f(1 + multiplier)));
  if (!known && (cost > 0 || spell.cast.manaCostPct)) throw new Error(`spell ${spell.id}: power type ${spell.cast.powerType} is not built yet`);
  return Math.max(0, cost);
}

/**
 * Threat of damage, a float (TM l.716–768): × spell_threat's pctMod when not 1 (TM l.721–723), the THREAT
 * spell mod of the threatening unit (TM l.725–726), × its MOD_THREAT auras for the spell's school mask,
 * multiplied (GetTotalAuraMultiplierByMiscMask: _singleSchoolModifiers for one school, TM l.733–753 and
 * l.836–841; the same product for a mask of several schools, TM l.755–765).
 */
export function threatOf(caster: Unit, spell: SpellInfo, damage: number, ctx?: CastContext): number {
  let threat = f(damage);
  const pct = threatPctOf(spell.id);
  if (pct !== 1) threat = f(threat * f(pct));
  threat = applyModF(caster, spell, OP.THREAT, threat, ctx);
  return f(threat * schoolThreatFactor(caster, spell.school));
}
