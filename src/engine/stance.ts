// A stance cast in the fight (all classes goal, 17 Dec 2026): a druid's forms, a Death Knight's presences, a warrior's stances and Shadowform, the spells of specs.ts
// STANCE_SPELLS. The stance is the character's sheet (sheet.ts CharacterInput.stance: its form, the form's passives, the stance-bound
// talents, as the spec's own self buff makes them), so a cast swaps the sheet; around the swap the server's own steps of the change run here.
// SAE = Spells/Auras/SpellAuraEffects.cpp, SA = Spells/Auras/SpellAuras.cpp, U = Entities/Unit/Unit.cpp, P = Entities/Player/Player.cpp,
// SI = Spells/SpellInfo.cpp, SM = Spells/SpellMgr.cpp, all under .pb-build/src/server/game/.

import type { Unit, World } from "./types.ts";
import type { CharacterInput } from "./character/sheet.ts";
import { isMeleeSpec, SPECS, specKeyOf, STANCE_SPELLS } from "./character/specs.ts";
import { remadeSheet } from "./character/held.ts";
import { AURA_EFFECTS, hasAttr, POWER, recordOf, specTalentsOf, spellInfo } from "./spells/data.ts";
import { setRunicPower } from "./spells/runes.ts";
import { AURA, auraEffectsOf } from "./spells/mods.ts";
import { castHooks } from "./spells/hooks.ts";
import { casterState, type CasterState } from "./spells/state.ts";
import { maxHealthAfter } from "./spells/stamina.ts";
import { attackSpeedOf, runsRangedTimer, timerClock } from "./spells/swing.ts";
import type { AttackType } from "./spells/melee.ts";
import { castTriggered, COOLDOWN_ON_EVENT } from "./spells/cast.ts";
import { cooldownOf } from "./spells/damage.ts";
import { checkShapeshift } from "./spells/castable.ts";
import { auraEffectAmountByIcon, hasMechanic, MECHANIC_ROOT, MECHANIC_SNARE } from "./spells/scripts/common.ts";
import { keptOf, powerOf, setPowerType } from "./spells/power.ts";
import { removeAuraEntry } from "./combat.ts";
import { range, unitRng } from "./rng.ts";

const f = Math.fround;

/** The stance spell the unit's sheet holds (STANCE_SPELLS), or 0: a druid in her caster form. */
export const stanceOf = (unit: Unit): number => unit.sheet?.auras.find((id) => STANCE_SPELLS.has(id)) ?? 0;

/** The form a stance spell gives: its SPELL_AURA_MOD_SHAPESHIFT 36's misc (a druid's form); 0 for a presence (no shapeshift aura) and for none. */
export function formOfStance(spell: number): number {
  if (!spell) return 0;
  const record = recordOf(spell);
  if (!record) throw new Error(`stance ${spell}: not exported (node tools/character-data.ts)`);
  return record.effects.find((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_SHAPESHIFT)?.misc ?? 0;
}

/** FORM_CAT 1, FORM_TREE 2, FORM_TRAVEL 3, FORM_AQUA 4, FORM_BEAR 5, FORM_DIREBEAR 8, FORM_FLIGHT_EPIC 27, FORM_FLIGHT 29, FORM_MOONKIN 31 (UnitDefines.h). */
const FORM = { CAT: 1, BEAR: 5, DIREBEAR: 8 } as const;
/** The forms whose apply removes the movement impairing auras (HandleAuraModShapeshift SAE l.2068–2098). */
const UNSHIFT_REMOVES = new Set([1, 2, 3, 4, 5, 8, 27, 29, 31]);
/** Furor's dummy: GetDummyAuraEffect(SPELLFAMILY_DRUID 7, icon 238, effect 0) (SAE l.2122–2124); its energy 17099 and its rage 17057 (l.2128–2139). */
const FUROR = { family: 7, icon: 238 } as const, FUROR_ENERGY = 17099, FUROR_RAGE = 17057;
/** SPELL_ATTR0_PASSIVE 0x40, SPELL_ATTR0_NOT_SHAPESHIFTED 0x10000 (Attributes); SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED 0x80000 (AttributesEx2) (SharedDefines.h). */
const PASSIVE = 0x40, NOT_SHAPESHIFTED = 0x10000, ALLOW_WHILE_NOT_SHAPESHIFTED = 0x80000;
/** The aura types that give SPELL_ATTR0_CU_AURA_CC (SM l.3363–3373): MOD_POSSESS 2, MOD_CONFUSE 5, MOD_CHARM 6, MOD_FEAR 7, MOD_STUN 12, AOE_CHARM 177. */
const CC_AURAS = new Set([2, 5, 6, 7, 12, 177]);
/** SPELLFAMILY_WARRIOR 4, SPELLFAMILY_DRUID 7 (SharedDefines.h). */
const WARRIOR = 4, DRUID = 7;

/**
 * SPELL_ATTR0_CU_AURA_CC (SM l.3363–3373, l.3513–3524): an aura effect of a control type, a warrior's shout (SpellFamilyFlags[0] & 0x20000 or
 * [1] & 0x20) or a druid's roar ([0] & 0x8).
 */
function isAuraCc(id: number): boolean {
  const r = recordOf(id);
  if (!r) return false;
  if (r.effects.some((e) => AURA_EFFECTS.has(e.effect) && CC_AURAS.has(e.aura))) return true;
  const flags = r.familyFlags;
  if (r.family === WARRIOR) return ((flags[0] ?? 0) & 0x20000) !== 0 || ((flags[1] ?? 0) & 0x20) !== 0;
  if (r.family === DRUID) return ((flags[0] ?? 0) & 0x8) !== 0;
  return false;
}

/**
 * Unit::RemoveAurasByShapeShift (U l.5338–5352): every aura whose spell or an effect has MECHANIC_SNARE or MECHANIC_ROOT, unless it is
 * SPELL_ATTR0_CU_AURA_CC (a warrior's spell of SpellFamilyFlags[1] & 0x20 goes all the same).
 */
function removeAurasByShapeShift(world: World, unit: Unit, at: number): void {
  for (const a of unit.auras.filter((x) => hasMechanic(x.spell, MECHANIC_SNARE) || hasMechanic(x.spell, MECHANIC_ROOT))) {
    const r = recordOf(a.spell)!;
    if (!isAuraCc(a.spell) || (r.family === WARRIOR && ((r.familyFlags[1] ?? 0) & 0x20) !== 0)) removeAuraEntry(world, unit, a, "default", at);
  }
}

/**
 * The removal half of HandleShapeshiftBoosts for the form left (SAE l.1617–1659), with `form` the one taken (0: none): every aura the unit
 * holds that Aura::IsRemovedOnShapeLost (SA l.1158–1161: cast by itself, with Stances, neither SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED nor
 * SPELL_ATTR0_NOT_SHAPESHIFTED) and whose Stances miss the new form or which is passive; then CURRENT_MELEE_SPELL cancelled when it fails
 * CheckShapeshift in the new form (Spell::cancel: the next-swing spell dropped, its cost never taken). The new stance mask is 1 << (form − 1)
 * (l.1641), for none a shift by −1, which x86's SHL masks to 31 (bit 31: no spell here has it). The form's own passives go with the sheet.
 */
function shapeLost(world: World, unit: Unit, state: CasterState, form: number, at: number): void {
  const mask = (1 << ((form - 1) & 31)) >>> 0;
  for (const a of [...unit.auras]) {
    if (a.source !== unit.id) continue;
    const r = recordOf(a.spell);
    if (!r || !r.stances || (r.attributesEx[1] ?? 0) & ALLOW_WHILE_NOT_SHAPESHIFTED || r.attributes & NOT_SHAPESHIFTED) continue;
    if (((r.stances >>> 0) & mask) === 0 || r.attributes & PASSIVE) removeAuraEntry(world, unit, a, "default", at);
  }
  const next = state.melee.next;
  if (next && checkShapeshift(spellInfo(next.spell), form) !== null) state.melee.next = null;
}

/**
 * The unit's sheet made from `input`, swapped in as received.ts setReceived swaps one: the maximum health moved (maxHealthAfter), the health
 * cut to a lower maximum (SetMaxHealth U l.12103–12104), a mana caster's maximum mana set and its mana cut to a lower one (SetMaxPower U
 * l.12183–12184; a druid's kept mana as well). The swing timers: a form's attack time (Player::InitDataForForm's SetAttackTime, P
 * l.10778–10785) leaves m_attackTimer as it is; only a change of the attack speed percentage moves each hand's remaining timer
 * (ApplyAttackTimePercentMod U l.13138–13151, as the form's passives apply before the new attack time: timer × new % / old %). The raid
 * buffs map again (an owned area aura of the form comes and goes with the sheet's auras: raidBuffs.ts offersTo).
 */
export function swapSheet(world: World, unit: Unit, input: CharacterInput, at: number): void {
  const before = unit.sheet!;
  const after = remadeSheet(unit.name, before, input);
  if (after === before) return;
  unit.maxHp = maxHealthAfter(unit, before, after);
  if (unit.hp > unit.maxHp) unit.hp = unit.maxHp;
  const state = casterState(unit);
  // The hands whose timers run (swing.ts rescaleOnSheet's: the melee hands of a melee spec, the ranged timer of a unit that runs one).
  const hands: AttackType[] = state ? ([...(isMeleeSpec(unit.cls, unit.role) ? [0, 1] as const : []), ...(runsRangedTimer(unit) ? [2] as const : [])] as AttackType[])
    .filter((h) => (h === 0 ? state.melee.main : h === 1 ? state.melee.off : state.melee.ranged) !== null) : [];
  const pct = hands.map((h) => attackSpeedOf(unit, h).pct);
  unit.sheet = after;
  hands.forEach((hand, n) => {
    const now = attackSpeedOf(unit, hand).pct, was = pct[n]!;
    if (now === was) return;
    const timer = hand === 0 ? state!.melee.main : hand === 1 ? state!.melee.off! : state!.melee.ranged;
    const clock = timerClock(state!.melee, hand, at);
    const next = clock + Math.trunc(f(f(Math.max(timer - clock, 0) * now) / was));
    if (hand === 0) state!.melee.main = next; else if (hand === 1) state!.melee.off = next; else state!.melee.ranged = next;
  });
  if (state?.powerType === POWER.MANA && unit.maxPower !== undefined) {
    unit.maxPower = after.maxMana;
    if ((unit.power ?? 0) > unit.maxPower) unit.power = unit.maxPower;
  }
  const kept = state ? keptOf(state, POWER.MANA) : undefined;
  if (kept && kept.value > after.maxMana) kept.value = after.maxMana;
  if (world.run?.buffs) world.run.buffs.dirty = true;
}

/** The unit's input with `spell` as its stance: the spec's own self buff leaves CharacterInput.stance out; a charm's taken forms come back. */
function inputWith(unit: Unit, spell: number): CharacterInput {
  const { stance: _s, without, ...rest } = unit.sheet!.input;
  const own = SPECS[specKeyOf(unit)]?.self.find((id) => STANCE_SPELLS.has(id)) ?? 0;
  const left = (without ?? []).filter((id) => !STANCE_SPELLS.has(id));
  return { ...rest, ...(left.length ? { without: left } : {}), ...(spell === own ? {} : { stance: spell }) };
}

/**
 * A stance spell's hit on its caster, or 0 for a druid's caster form (a cancelled form, spellQueue.ts handleCancelAura): the change as
 * the server makes it.
 * - A presence (a Death Knight's: SPELL_SPECIFIC_PRESENCE, one per caster, SI l.1405–1445): the old presence and what its script cast go
 *   and the new one comes (spell_dk_presence, the sheet's SCRIPT_TRIGGERS): the sheet's swap.
 * - A druid's form (HandleAuraModShapeshift SAE l.2009–2270): entering a form, the movement impairing auras go (l.2070–2098; polymorph is
 *   not on a player here); the old form's aura goes (RemoveAurasByType SHAPESHIFT, l.2100–2102), with its boosts' removal (shapeLost); in
 *   cat or bear the power type changes (setPowerType, l.2107–2114) and Furor rolls (l.2116–2148): in cat the energy goes to 0 and 17099
 *   gives min(the energy before, Furor's chance); in bear or dire bear urand(0, 99) < the chance casts 17057. Then SetShapeshiftForm and
 *   the new form's boosts (l.2157, l.2252: the sheet), and Player::InitDataForForm's power type (l.2255, P l.10787–10810: mana outside cat
 *   and bear). Leaving every form (l.2171–2184): SetShapeshiftForm(FORM_NONE), the power type mana, the movement impairing auras go, then
 *   the boosts' removal.
 * The form spell's cost and GCD were the cast's. ai.formsTaken (a charm's, charmAi.ts) is cleared: the new stance replaces it.
 */
export function setStance(world: World, unit: Unit, spell: number, at: number): void {
  const state = casterState(unit);
  if (!state || !unit.sheet) throw new Error(`${unit.name}: a stance change off the runner is not built`);
  if (spell && !STANCE_SPELLS.has(spell)) throw new Error(`${unit.name}: spell ${spell} is not a stance (specs.ts STANCE_SPELLS)`);
  const before = stanceOf(unit);
  if (before === spell) return;
  delete unit.ai.formsTaken;
  const oldForm = formOfStance(before), form = formOfStance(spell);
  if (!oldForm && !form) {
    if (unit.cls !== "deathknight") throw new Error(`${unit.name}: a stance without a form outside a Death Knight's presences is not built`);
    swapSheet(world, unit, inputWith(unit, spell), at);
    // A sheet that is not its input's memoised one keeps only the auras it had (remadeSheet's filter): an error, not a lost presence.
    if (spell && !unit.sheet.auras.includes(spell)) throw new Error(`${unit.name}: the presence ${spell} is not on its sheet (a changed sheet's candidate filter, remadeSheet)`);
    return;
  }
  if (unit.cls === "warrior") {
    warriorStance(world, unit, state, spell, oldForm, form, at);
    return;
  }
  if (unit.cls === "priest") {
    shadowform(world, unit, state, spell, oldForm, form, at);
    return;
  }
  if (unit.cls !== "druid") throw new Error(`${unit.name}: a form outside a druid's, a warrior's and a priest's is not built`);
  if (form) {
    if (UNSHIFT_REMOVES.has(form)) removeAurasByShapeShift(world, unit, at);
    if (oldForm) shapeLost(world, unit, state, form, at);
    const power = form === FORM.CAT ? POWER.ENERGY : form === FORM.BEAR || form === FORM.DIREBEAR ? POWER.RAGE : POWER.MANA;
    if (power !== POWER.MANA) {
      const oldPower = powerOf(unit, power);
      setPowerType(unit, state, power);
      const chance = Math.max(auraEffectAmountByIcon(unit, AURA.DUMMY, FUROR.family, FUROR.icon, 0)?.amount ?? 0, 0);
      if (form === FORM.CAT) {
        unit.power = 0;
        castTriggered(world, unit, unit, FUROR_ENERGY, at, { amounts: { 0: Math.min(oldPower, chance) } });
      } else if (range(unitRng(world, unit), 0, 99) < chance) castTriggered(world, unit, unit, FUROR_RAGE, at);
    }
    swapSheet(world, unit, inputWith(unit, spell), at);
    if (power === POWER.MANA) setPowerType(unit, state, POWER.MANA);
    return;
  }
  setPowerType(unit, state, POWER.MANA);
  removeAurasByShapeShift(world, unit, at);
  shapeLost(world, unit, state, 0, at);
  swapSheet(world, unit, inputWith(unit, 0), at);
}

/** FORM_BATTLESTANCE 17, FORM_DEFENSIVESTANCE 18, FORM_BERSERKERSTANCE 19 (UnitDefines.h). */
const FORM_BATTLESTANCE = 17, FORM_DEFENSIVESTANCE = 18, FORM_BERSERKERSTANCE = 19;
/** Stance Mastery's and Tactical Mastery's SpellIconID 139 (SAE l.2224, l.2235). */
const STANCE_MASTERY_ICON = 139;
/** SPELL_AURA_OVERRIDE_CLASS_SCRIPTS 112 of misc 831: Defensive Tactics (Unit::IsScriptOverriden, SAE l.2209–2213). */
const OVERRIDE_CLASS_SCRIPTS = 112, DEFENSIVE_TACTICS = 831;

/**
 * The rage a warrior keeps when he leaves a stance (HandleAuraModShapeshift's removal, SAE l.2203–2242), the warrior's power rule beside the
 * druid's energy and rage ones (setStance): Defensive Tactics' amount × 10 when leaving Defensive Stance (a held OVERRIDE_CLASS_SCRIPTS 831:
 * neither premade has the talent, an error if held), plus × 10 the effect 0 value of every warrior spell of SpellIconID 139 in his spell
 * map (Stance Mastery 12678, the trainer's: specs.ts CLASS_PASSIVES) and his talent map (Tactical Mastery 12677; a passive talent is not
 * in the spell map, Player::_addTalentAurasAndSpells P l.3126–3141, so it counts once). Stance Mastery 10 and Tactical Mastery 15: 250.
 */
function keptRage(unit: Unit, form: number): number {
  let keep = 0;
  if (form === FORM_DEFENSIVESTANCE && auraEffectsOf(unit).some((e) => e.aura === OVERRIDE_CLASS_SCRIPTS && e.misc === DEFENSIVE_TACTICS)) {
    throw new Error(`${unit.name}: Defensive Tactics' rage at a stance change (SAE l.2209–2213) is not built`);
  }
  for (const id of new Set([...unit.sheet!.auras, ...specTalentsOf(specKeyOf(unit))])) {
    const r = recordOf(id);
    if (!r || r.family !== WARRIOR || r.icon !== STANCE_MASTERY_ICON) continue;
    const e0 = r.effects.find((e) => e.i === 0);
    if (!e0 || e0.dieSides > 1 || e0.perLevel) throw new Error(`spell ${id}: a rolled or levelled rage kept at a stance change is not built`);
    keep += e0.points * 10;
  }
  return keep;
}

/**
 * A warrior's stance (17 Dec 2026): the new stance's apply (HandleAuraModShapeshift SAE l.2009–2175; its forms 17–19 are not among those
 * that remove the movement impairing auras, l.2068–2098) removes the old stance (RemoveAurasByType(SPELL_AURA_MOD_SHAPESHIFT), l.2100–2102),
 * whose removal cuts the rage to keptRage (SetPower with its SMSG_POWER_UPDATE, only when he has more, l.2239–2240) and runs
 * HandleShapeshiftBoosts' removal (shapeLost: his own auras the new stance does not allow, the waiting next-swing spell it forbids). The
 * power stays rage (l.2107–2114 change it only for cat and bear). The new stance's passive and its stance-bound talents are the sheet's
 * (swapSheet). A stance a charm took (oldForm 0) leaves nothing to remove.
 */
function warriorStance(world: World, unit: Unit, state: CasterState, spell: number, oldForm: number, form: number, at: number): void {
  const stances = [FORM_BATTLESTANCE, FORM_DEFENSIVESTANCE, FORM_BERSERKERSTANCE];
  if (!stances.includes(form) || (oldForm && !stances.includes(oldForm))) throw new Error(`${unit.name}: a warrior's form ${oldForm} → ${form} outside the stances is not built`);
  if (oldForm) {
    const keep = keptRage(unit, oldForm);
    if ((unit.power ?? 0) > keep) setRunicPower(world, unit, keep, true, false, POWER.RAGE);
    shapeLost(world, unit, state, form, at);
  }
  swapSheet(world, unit, inputWith(unit, spell), at);
  if (unit.sheet!.form !== form) throw new Error(`${unit.name}: stance ${spell} did not come onto the sheet (a changed sheet's candidate filter, held.ts remadeSheet)`);
}

/** FORM_SHADOW 28 (UnitDefines.h). */
const FORM_SHADOW = 28;

/**
 * The Shadow Priest's Shadowform 15473 (the toggles, 17 Dec 2026), HandleAuraModShapeshift for FORM_SHADOW (SAE l.2009–2290):
 * - its apply: FORM_SHADOW is not among the forms that remove the movement impairing auras (l.2068–2098), the other shapeshifts go
 *   (RemoveAurasByType, l.2100–2102: a priest holds none), the power stays mana (l.2017, l.2056, l.2107), SetShapeshiftForm (l.2157) and the boosts
 *   49868 and 71167 (HandleShapeshiftBoosts l.1429–1431, specs.ts FORM_PASSIVES 28): the sheet's swap;
 * - its removal: with no other shapeshift held, SetShapeshiftForm(FORM_NONE) (l.2175–2177; the druid's power and movement steps,
 *   l.2178–2183, are not a priest's), the boosts' removal (shapeLost: the priest's own auras whose Stances need the form; Inner Fire 48168
 *   has SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED and stays) and the sheet's swap. InitDataForForm (P l.10773–10818) keeps a priest's mana
 *   and his attack time (SpellShapeshiftForm 28's attackSpeed 0).
 * Its SPELL_ATTR0_COOLDOWN_ON_EVENT (IsCooldownStartedOnEvent SI l.1257–1260; cast.ts launch sets no cooldown for it): the apply sets the
 * infinite cooldown (Aura::_ApplyForTarget SAU l.457–468, AddSpellAndCategoryCooldowns), the removal its cooldown from now (_UnapplyForTarget
 * l.494–500 and l.522–528, SendCooldownEvent: category 39's 1.5 s, damage.ts cooldownOf), as specificMods.ts does for a runner aura. [I] A
 * sheet's Shadowform from the build carries no infinite cooldown: only the HUD's cooldown sweep reads it while the form is held (the client's
 * toggle press comes before its cooldown test, 0x80da80; the server's cancel reads none).
 */
function shadowform(world: World, unit: Unit, state: CasterState, spell: number, oldForm: number, form: number, at: number): void {
  if ((form && form !== FORM_SHADOW) || (oldForm && oldForm !== FORM_SHADOW) || (form && oldForm)) throw new Error(`${unit.name}: a priest's form ${oldForm} → ${form} outside Shadowform is not built`);
  const shadow = spellInfo(form ? spell : stanceOf(unit));
  if (!form) shapeLost(world, unit, state, 0, at);
  swapSheet(world, unit, inputWith(unit, spell), at);
  if (unit.sheet!.form !== form) throw new Error(`${unit.name}: form ${form} did not come onto the sheet (a changed sheet's candidate filter, held.ts remadeSheet)`);
  if (!hasAttr(shadow, COOLDOWN_ON_EVENT)) throw new Error(`spell ${shadow.id}: Shadowform without SPELL_ATTR0_COOLDOWN_ON_EVENT is not this branch's`);
  state.cooldowns[shadow.id] = form ? Infinity : at + cooldownOf(unit, shadow);
}

castHooks.setStance = setStance;
