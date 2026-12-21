import { auraScripts, spellScripts } from "../hooks.ts";
import { castTriggered, nearTeleport, removeObject } from "../cast.ts";
import { calcValue, damageDone, spellBaseDamageBonusDone } from "../damage.ts";
import { recordOf, spellInfo } from "../data.ts";
import { dist3 } from "../../geometry.ts";
import { unitRng } from "../../rng.ts";
import { AURA, auraEffectsOf, auraEffectsOfType, isAffected } from "../mods.ts";
import { SCRIPT_CASTS, SCRIPT_ITEMS } from "./casts.ts";
import { addItem, canStore } from "../items.ts";
import { removeAuraEntry } from "../../combat.ts";
import { auraEffectAmountByIcon, hasMechanic, MECHANIC_SNARE } from "./common.ts";
import type { Aura, Unit, World } from "../../types.ts";
import { auraDurations, recalculateEffect, refreshDuration } from "../auras.ts";
import { isHonorOrXPTarget } from "../procs.ts";
import { rollChance } from "../rolls.ts";
import { petOf } from "../../pet.ts";
import { changeAreaAmounts } from "../areaAura.ts";
import { petKindOf } from "../../character/petSheet.ts";
import { emit } from "../../world.ts";

const f = Math.fround;

// spell_warlock.cpp:769–807, 1389–1407, 1467–1486. Proc eligibility and chance come from spell_proc.
for (const [name, trigger] of [["spell_warl_nightfall", 17941], ["spell_warl_glyph_of_life_tap", 63321]] as const) {
  auraScripts[name] = { casts: SCRIPT_CASTS[name], prevents: [0], effectProc: { 0: c => {
    castTriggered(c.world, c.holder, c.holder, trigger, c.ev.at);
    return "prevent";
  } } };
}
auraScripts.spell_warl_siphon_life = { casts: SCRIPT_CASTS.spell_warl_siphon_life, prevents: [0],
  checkProc: c => c.holder.alive && (c.ev.damage ?? 0) > 0,
  effectProc: { 0: c => {
    const base = Math.trunc(c.ev.damage! * c.amount(0) / 100);
    const glyph = auraEffectsOf(c.holder).find(e => e.spell === 56216 && e.i === 0)?.amount ?? 0;
    castTriggered(c.world, c.holder, c.holder, 63106, c.ev.at, { amounts: { 0: base + Math.trunc(base * glyph / 100) } });
    return "prevent";
  } },
};

// spell_warlock.cpp:673–691. Refresh only the caster's Corruption. RefreshTimersWithMods
// updates duration and amplitude without starting the current tick over; the crit snapshot stays.
spellScripts.spell_warl_everlasting_affliction = { casts: [], effectHitTarget: { 0: (world, caster, target, _spell, _value, at) => {
  const aura = target.auras.find(a => a.source === caster.id && a.spell === 47813);
  if (!aura) return;
  aura.max = auraDurations(caster, spellInfo(aura.spell)).max;
  refreshDuration(world, target, aura, at);
  recalculateEffect(world, target, aura, 0, at, true);
} } };

// spell_warlock.cpp:743–766, 1142–1164. Max-rank Shadow Ward has no downranking penalty.
auraScripts.spell_warl_shadow_ward = { casts: [], calcAmount: { 0: c => c.amount + Math.trunc(Math.fround(Math.fround(0.8068) * (c.caster.sheet?.spellPower ?? 0))) } };
spellScripts.spell_warl_soulshatter = { casts: SCRIPT_CASTS.spell_warl_soulshatter,
  effectHitTarget: { 0: (world, caster, target, _spell, _value, at) => {
    if ((target.threat[caster.id] ?? 0) > 0) castTriggered(world, caster, target, 32835, at);
    return "prevent";
  } },
};

// spell_warlock.cpp:1529–1592. Remove before the explosion, so it cannot proc its own seed again.
function detonate(world: World, holder: Unit, caster: Unit, at: number): void {
  castTriggered(world, holder, holder, 37826, at);
  castTriggered(world, caster, holder, 47834, at);
}
auraScripts.spell_warl_seed_of_corruption_dummy = {
  casts: SCRIPT_CASTS.spell_warl_seed_of_corruption_dummy, prevents: [1],
  calcAmount: { 1: c => damageDone(c.world, c.caster, c.holder, spellInfo(c.spell), c.i, c.amount, "direct") },
  effectProc: { 1: c => {
    if (c.ev.damage && c.held?.amounts) {
      const left = c.amount(1) - c.ev.damage;
      c.held.amounts[1] = left;
      if (left <= 0 || c.holder.hp - c.ev.damage < Math.trunc(c.holder.maxHp / 100)) {
        removeAuraEntry(c.world, c.holder, c.held, "default", c.ev.at);
        detonate(c.world, c.holder, c.caster, c.ev.at);
      }
    }
    return "prevent";
  } },
  afterRemove: { 0: (world, holder, aura, mode, at) => {
    const caster = world.units[aura.source];
    if (mode === "death" && caster) detonate(world, holder, caster, at);
  } },
};
// The training engine has no terrain line-of-sight filter between the burst and nearby adds.
spellScripts.spell_warl_seed_of_corruption_damage = { casts: [] };

// Drain Soul: the damage channel is the periodic effect. The training roster has no shard inventory.
// The Affliction premade has no Improved Drain Soul mana talent; the on-kill hook prevents the default trigger.
auraScripts.spell_warl_drain_soul = { casts: [], prevents: [2],
  checkProc: c => !!c.ev.target?.auras.some(a => a.spell === 47855 && a.source === c.caster.id),
  effectProc: { 2: () => "prevent" },
};

// spell_warlock.cpp:996–1034. Each caster's Haunt stores its own return heal.
spellScripts.spell_warl_haunt = { casts: SCRIPT_CASTS.spell_warl_haunt, afterHit(_world, caster, target, spell, _ctx, _at, damage) {
  const aura = target.auras.find(a => a.source === caster.id && a.spell === spell.id);
  if (aura?.amounts) aura.amounts[1] = Math.trunc((aura.amounts[1] ?? 0) * damage / 100);
} };
auraScripts.spell_warl_haunt = { casts: SCRIPT_CASTS.spell_warl_haunt,
  afterRemove: { 1: (world, holder, aura, _mode, at) => {
    const caster = world.units[aura.source];
    if (caster) castTriggered(world, holder, caster, 48210, at, { amounts: { 0: aura.amounts?.[1] ?? 0 }, originalCaster: caster.id });
  } },
};

// spell_warlock.cpp:1038–1062. The backlash is based on the effect value, not its buffed tick.
auraScripts.spell_warl_unstable_affliction = {
  casts: SCRIPT_CASTS.spell_warl_unstable_affliction,
  afterDispel(world, _holder, aura, _removed, at, dispeller) {
    const caster = world.units[aura.source];
    if (caster) castTriggered(world, caster, dispeller, 31117, at, { amounts: { 0: 9 * calcValue(caster, spellInfo(aura.spell), 0, unitRng(world, caster)) } });
  },
};

// spell_warlock.cpp:811–879. At level 80 the trained rank gets its full shadow spell power bonus.
spellScripts.spell_warl_life_tap = {
  casts: SCRIPT_CASTS.spell_warl_life_tap,
  checkCast: (world, caster, _target, spell) => caster.hp > calcValue(caster, spell, 0, unitRng(world, caster)) ? null : { refusal: "health", result: "SPELL_FAILED_FIZZLE" },
  effectHitTarget: { 0: (world, caster, target, _spell, cost, at) => {
    target.hp -= cost;
    const bonus = auraEffectsOf(caster).find(e => e.i === 0 && (e.spell === 18182 || e.spell === 18183))?.amount ?? 0;
    const mana = Math.round(cost + caster.sheet!.spellPower / 2);
    castTriggered(world, caster, target, 31818, at, { amounts: { 0: mana + Math.trunc(mana * bonus / 100) } });
    return "prevent";
  } },
};

// spell_warlock.cpp:1324–1360. Snapshot before changing the first tick of this application.
auraScripts["spell_warl_curse_of_agony"] = {
  casts: [],
  updatePeriodic: { 0: ({ p }) => {
    const base = p.baseTickAmount ??= p.amount;
    switch (p.tick) {
      case 1: p.amount = Math.trunc(base / 2); break;
      case 5: p.amount = base; break;
      case 9: p.amount = Math.trunc((base + 1) * 3 / 2); break;
      case 13: p.amount = base * 2; break;
    }
  } },
};

// spell_warlock.cpp:602–670. The Fel Healthstone of Create Healthstone's rank 8 (47878, the kit's; another rank is not exported), by the
// caster's Improved Healthstone (the warlock dummy aura of icon 284: 18692 rank 1, 18693 rank 2). CheckCast: room for the plain one
// (CanStoreNewItem of iTypes[rank − 1][0]: the shared ItemLimitCategory refuses any second healthstone).
const FEL_HEALTHSTONES = SCRIPT_ITEMS.spell_warl_create_healthstone!;
spellScripts.spell_warl_create_healthstone = {
  casts: [],
  checkCast: (_world, caster, _explicit, spell) => {
    if (spell.id !== 47878) throw new Error(`spell ${spell.id}: Create Healthstone below rank 8 is not exported (spell_warl_create_healthstone)`);
    return caster.kind !== "player" || canStore(caster, FEL_HEALTHSTONES[0]!, 1) ? null : { refusal: "items", result: "SPELL_FAILED_TOO_MANY_OF_ITEM" };
  },
  effectHitTarget: { 0: (_world, _caster, target) => {
    if (target.kind !== "player") return;
    const improved = auraEffectsOf(target).find(e => e.i === 0 && (e.spell === 18692 || e.spell === 18693))?.spell;
    addItem(target, FEL_HEALTHSTONES[improved === 18693 ? 2 : improved === 18692 ? 1 : 0]!, 1);
  } },
};

// spell_warlock.cpp:883–926 (48018 Demonic Circle: Summon). The summon's aura removes the circle and the cast permission with it (HandleRemove:
// our remove modes hold no REAPPLY, a refresh removes nothing); its one-second PERIODIC_DUMMY tick gives the permission 62388 within the
// teleport's friendly maximum range of the circle and takes it beyond (HandleDummyTick). IsWithinDist (Object.cpp _IsWithinDist, 3D) adds
// both object sizes: the player's combat reach and the object's DEFAULT_WORLD_OBJECT_SIZE.
const CIRCLE_SUMMON = 48018, CIRCLE_ALLOW_CAST = 62388, CIRCLE_TELEPORT = 48020;
/** DEFAULT_WORLD_OBJECT_SIZE (ObjectDefines.h l.44): a game object's size at scale 1. */
const OBJECT_SIZE = 0.388999998569489;
const circleOf = (unit: Unit) => unit.objects?.find((o) => o.spell === CIRCLE_SUMMON);
auraScripts.spell_warl_demonic_circle_summon = {
  casts: SCRIPT_CASTS.spell_warl_demonic_circle_summon,
  afterRemove: { 0: (world, holder, _aura, _mode, at) => {
    for (const o of (holder.objects ?? []).filter((x) => x.spell === CIRCLE_SUMMON)) removeObject(world, holder, o);
    for (const a of holder.auras.filter((x) => x.spell === CIRCLE_ALLOW_CAST)) removeAuraEntry(world, holder, a, "default", at);
  } },
  effectPeriodic: { 0: (c) => {
    const circle = circleOf(c.holder);
    if (!circle) return;
    const teleport = spellInfo(CIRCLE_TELEPORT).cast;
    const within = dist3(c.holder.pos, c.holder.z, circle.pos, circle.z) <= Math.max(teleport.range, teleport.rangeFriendly) + c.holder.combatReach + OBJECT_SIZE;
    const allowed = c.holder.auras.find((a) => a.spell === CIRCLE_ALLOW_CAST);
    if (within) { if (!allowed) castTriggered(c.world, c.holder, c.holder, CIRCLE_ALLOW_CAST, c.at); }
    else if (allowed) removeAuraEntry(c.world, c.holder, allowed, "default", c.at);
  } },
};

// spell_warlock.cpp:929–955 (48020 Demonic Circle: Teleport). At the MECHANIC_IMMUNITY effect's apply: NearTeleportTo the circle's place and
// orientation, then RemoveAurasWithMechanic(1 << MECHANIC_SNARE) (Unit::RemoveAurasWithMechanic: the spell's Mechanic or an effect's,
// GetAllEffectsMechanicMask; AURA_REMOVE_BY_DEFAULT).
auraScripts.spell_warl_demonic_circle_teleport = {
  casts: [],
  afterApply: { 0: (world, holder, _aura, at) => {
    const circle = holder.kind === "player" ? circleOf(holder) : undefined;
    if (!circle) return;
    nearTeleport(world, holder, circle.pos, circle.z, circle.facing);
    for (const a of holder.auras.filter((x) => hasMechanic(x.spell, MECHANIC_SNARE))) removeAuraEntry(world, holder, a, "default", at);
  } },
};

/** WARLOCK_ICON_ID_DEMONIC_PACT (WARL l.100); SPELL_WARLOCK_DEMONIC_PACT_PROC 48090 (l.38). */
const ICON_DEMONIC_PACT = 3220, DEMONIC_PACT_PROC = 48090;
/** SPELL_SCHOOL_MASK_MAGIC (SharedDefines.h): every school but physical. */
const SCHOOL_MASK_MAGIC = 126;
/**
 * A custom base point's DieSides 1 (SpellEffectInfo::CalcValue SI l.412–440): AzerothCore adds its +1 to the custom value as to the DBC's
 * (`basePoints = bp ? *bp : BasePoints`, then `case 1: basePoints += 1`). Our effectValue takes a custom base as the final base (damage.ts:
 * the exported points hold the +1), so a script whose cast has a DieSides-1 effect adds it here. 0 for DieSides 0; another DieSides is an error.
 */
function customDieSides(spell: number, i: number): number {
  const e = recordOf(spell)?.effects.find((x) => x.i === i);
  if (!e) throw new Error(`spell ${spell} effect ${i}: no record`);
  if (e.dieSides === 0) return 0;
  if (e.dieSides === 1) return 1;
  throw new Error(`spell ${spell} effect ${i}: a custom base point with DieSides ${e.dieSides} (a roll) is not built`);
}
// 53646 Demonic Pact, every demon's family passive (spell_warl_demonic_pact WARL l.1431–1464; spell_proc 53646: SpellTypeMask 1, HitMask 2
// (a critical hit), Cooldown 20 s; DBC chance 0, raised to 100 by the talent's SPELLMOD_CHANCE_OF_SUCCESS on the owner, procs.ts procChance):
// CheckProc the actor is a pet (l.1440–1443); OnEffectProc 0 PreventDefaultAction (l.1447), then with the owner's GetDummyAuraEffect(WARLOCK,
// icon 3220, 0), the talent 47240 (its effect 0, 10 at rank 5): bp = int32((amount × SpellBaseDamageBonusDone(SPELL_SCHOOL_MASK_MAGIC) +
// 100.0f) / 100.0f), cast by the owner at himself with bp for effects 0 and 1, triggered (l.1449–1455). 48090: MOD_DAMAGE_DONE and
// MOD_HEALING_DONE at TARGET_UNIT_CASTER_AREA_RAID 56, 100 yd, 45 s; spell_group 1047 in 1048 (EXCLUSIVE_HIGHEST with Flametongue Totem
// 52109 and Totem of Wrath 57658, stacking.ts). Without the talent the proc does nothing.
auraScripts["spell_warl_demonic_pact"] = {
  casts: SCRIPT_CASTS.spell_warl_demonic_pact,
  prevents: [0],
  checkProc: (c) => c.ev.actor.kind === "pet",
  effectProc: {
    0: (c) => {
      const owner = c.ev.actor.owner === undefined ? undefined : c.world.units[c.ev.actor.owner];
      const talent = owner && auraEffectAmountByIcon(owner, AURA.DUMMY, 5, ICON_DEMONIC_PACT, 0);
      if (!owner || !talent) return "prevent";
      const bp = Math.trunc(f(f(talent.amount * spellBaseDamageBonusDone(owner, SCHOOL_MASK_MAGIC) + 100) / 100));
      castTriggered(c.world, owner, owner, DEMONIC_PACT_PROC, c.ev.at, { amounts: { 0: bp + customDieSides(DEMONIC_PACT_PROC, 0), 1: bp + customDieSides(DEMONIC_PACT_PROC, 1) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

/** SPELL_WARLOCK_FEL_SYNERGY_HEAL (WARL l.51). */
const FEL_SYNERGY_HEAL = 54181;
// -47230 Fel Synergy (spell_warl_fel_synergy WARL l.956–993; spell_proc -47230: SpellTypeMask 1 damage, SpellPhaseMask 2 hit, AttributesMask
// 2 PROC_ATTR_TRIGGERED_CAN_PROC): CheckProc a damage info with damage and a guardian pet or charm (GetGuardianPet || GetCharm, l.964–975;
// no runner unit charms another, only the boss modules charm players, friendly.ts charmerOf: the warlock's pet alone); OnEffectProc PreventDefaultAction, then CalculatePct(int32 damage, the amount) as base point
// 0 of 54181, triggered, at TARGET_UNIT_PET (l.979–986).
auraScripts["spell_warl_fel_synergy"] = {
  casts: SCRIPT_CASTS.spell_warl_fel_synergy,
  prevents: [0],
  // (The Destruction Warlock's copy of this script, 17 Dec 2026, merged here: its pet test petOf, a live pet in the world.)
  checkProc: (c) => !!c.ev.damage && petOf(c.world, c.holder) !== null,
  effectProc: {
    0: (c) => {
      const heal = Math.trunc((c.ev.damage! * c.amount(0)) / 100);
      castTriggered(c.world, c.holder, null, FEL_SYNERGY_HEAL, c.ev.at, { amounts: { 0: heal + customDieSides(FEL_SYNERGY_HEAL, 0) }, triggeredBy: c.spell });
      return "prevent";
    },
  },
};

/** SPELL_WARLOCK_DEMONIC_EMPOWERMENT_FELGUARD (WARL l.48); CREATURE_FAMILY_FELGUARD 29 (SharedDefines.h). */
const DEMONIC_EMPOWERMENT_FELGUARD = 54508, FAMILY_FELGUARD = 29;
// 47193 Demonic Empowerment (spell_warl_demonic_empowerment WARL l.544–599): OnEffectHitTarget of effect 0 (SCRIPT_EFFECT at TARGET_UNIT_PET)
// on a hit creature that is a pet, by its template's family (l.562–593): the Felguard casts 54508 at itself, triggered (l.581–583: +20 %
// MELEE_SLOW, the attack speed, and MECHANIC_IMMUNITY, widened to stun, snare and root, SI l.2461–2463; 15 s). The other families' casts
// (Succubus 54435, Voidwalker 54443, Felhunter 54509, Imp 54444) are not built: an error.
spellScripts["spell_warl_demonic_empowerment"] = {
  casts: SCRIPT_CASTS.spell_warl_demonic_empowerment,
  effectHitTarget: {
    0: (world, _caster, target, _spell, _value, at) => {
      if (target.kind !== "pet") return;
      const family = petKindOf(target).family;
      if (family !== FAMILY_FELGUARD) throw new Error(`${target.name}: Demonic Empowerment for creature family ${family} (WARL l.568–591) is not built`);
      castTriggered(world, target, target, DEMONIC_EMPOWERMENT_FELGUARD, at);
    },
  },
};

// -35696 Demonic Knowledge (spell_warl_demonic_knowledge WARL l.273–305), the Felguard's AREA_AURA_OWNER aura on the warlock (runner.ts
// castPetAuras, Unit::CastPetAura's custom base point: the talent's 12 at rank 3). DoEffectCalcAmount of effect 0 (MOD_DAMAGE_DONE): with its
// caster (the pet), pct = uint8(GetBaseAmount() + GetDieSides()) (the custom 12 + DieSides 1 = 13: AzerothCore's sum, not the tooltip's 12 %),
// amount = CalculatePct(float(Stamina + Intellect) of the pet, pct) as int32 (l.280–284; Util.h l.52–55). DoEffectCalcPeriodic 5 s (l.287–291);
// OnEffectPeriodic PreventDefaultAction and RecalculateAmount (l.293–297): the new amount on the pet's aura and its application on the owner
// (areaAura.ts changeAreaAmounts).
const demonicKnowledge = (pet: Unit, held: Aura | null): number => {
  if (!held) throw new Error(`${pet.name}: Demonic Knowledge on a sheet's passive is not built`);
  if (pet.kind !== "pet" || !pet.sheet) throw new Error(`${pet.name}: Demonic Knowledge's caster is not a pet with a sheet`);
  const base = held.base?.[0];
  if (base === undefined) throw new Error(`${pet.name}: Demonic Knowledge without Unit::CastPetAura's custom base point`);
  const pct = (base + (recordOf(35696)!.effects.find((e) => e.i === 0)!.dieSides)) & 0xff;
  return Math.trunc(f(f(f(pet.sheet.stats[2]! + pet.sheet.stats[3]!) * pct) / 100));
};
auraScripts["spell_warl_demonic_knowledge"] = {
  casts: SCRIPT_CASTS.spell_warl_demonic_knowledge,
  calcAmount: { 0: (c) => demonicKnowledge(c.caster, c.held) },
  calcPeriodic: { 0: () => 5000 },
  effectPeriodic: {
    0: (c) => {
      if (!c.held || c.holder !== c.caster) throw new Error(`Demonic Knowledge's tick off its pet is not built`);
      changeAreaAmounts(c.world, c.holder, c.held, 0, demonicKnowledge(c.caster, c.held));
      return "prevent";
    },
  },
};

// -54347 Improved Demonic Tactics (spell_warl_improved_demonic_tactics WARL l.187–237), the Demonology premade's rank 2 54348: Load for a
// player owner (l.191–194); its DUMMY effects tick every 10 s (DoEffectCalcPeriodic l.196–200) and RecalculateAmount (OnEffectPeriodic with
// PreventDefaultAction, l.224–228). Their amounts and spell mods are character/petSheet.ts improvedDemonicTactics, read when the pet's sheet
// takes its 35695 (no pet aura reads the mod again in AzerothCore), so the tick changes nothing here.
auraScripts["spell_warl_improved_demonic_tactics"] = {
  casts: SCRIPT_CASTS.spell_warl_improved_demonic_tactics,
  calcPeriodic: { 0: (holder) => { if (holder.kind !== "player") throw new Error(`${holder.name}: Improved Demonic Tactics off a player (Load, WARL l.191–194) is not built`); return 10000; } },
  effectPeriodic: { 0: () => "prevent" },
};

// -63156 Decimation (spell_warl_decimation WARL l.1410–1428; spell_proc -63156: Shadow Bolt mask0 0x1, Incinerate and Soul Fire mask1 0xC0,
// SpellTypeMask 1, SpellPhaseMask 2, DisableEffectsMask 2: effect 1's DUMMY 35 does nothing; chance and ProcFlags the DBC's): DoCheckProc with a
// spell, the action target's HasAuraState(AURA_STATE_HEALTHLESS_35_PERCENT, spell, actor) (U l.7463–7486): the actor's
// ABILITY_IGNORE_AURASTATE 262 affecting the spell answers yes; the state is not per caster (PER_CASTER_AURA_STATE_MASK), so the target's
// UNIT_FIELD_AURASTATE, which Unit::Update sets while alive and HealthBelowPct(35) (U l.639; read at the check, as cast.ts
// hasHealthless20State). The proc is the default PROC_TRIGGER_SPELL of 63167 (Soul Fire's −40 % cast time and NO_REAGENT_USE, items.ts
// canNoReagentCast). The Demonology Warlock, 18 Dec 2026.
const ABILITY_IGNORE_AURASTATE = 262;
auraScripts.spell_warl_decimation = { casts: [], checkProc: (c) => {
  const spell = c.ev.spell, target = c.ev.target;
  if (!spell || !target) return false;
  if (auraEffectsOfType(c.ev.actor, ABILITY_IGNORE_AURASTATE).some((e) => isAffected(spell, e.family, e.classMask))) return true;
  return target.alive && target.hp < Math.trunc(f(f(target.maxHp * 35) / 100));
} };

// -30143 Demonic Aegis (spell_warl_demonic_aegis WARL l.257–271): only an OnEffectRemove of effect 0 (AURA_EFFECT_HANDLE_REAL), which takes the
// warlock's Fel Armor and Demon Armor (family flags[1] 0x20000020) when the talent goes; a runner's talents never go (its sheet's passives
// stay for the attempt), so nothing to build. Its +30 % on the armours is its ADD_PCT_MODIFIER (mods.ts) and its periodic heal bonus
// HandlePeriodicHealAurasTick's (SAE l.6654–6658: cast.ts obsHealthTakenMod). The Demonology Warlock, 18 Dec 2026.
auraScripts.spell_warl_demonic_aegis = { casts: [] };

// The charm table's warlock spells (17 Dec 2026; a charmed Affliction warlock's Banish 18647, Shadowflame 61290 and Curse of Doom 47867).

// -47897 Shadowflame (spell_warl_shadowflame, WARL l.146–160): OnEffectHitTarget of effect 0 (SCHOOL_DAMAGE) at each hit unit, the caster
// casts the DoT at it, triggered (CastSpell(target, id, true): no original caster or triggering aura): 47960 for rank 1 47897, else 61291.
spellScripts.spell_warl_shadowflame = { casts: SCRIPT_CASTS.spell_warl_shadowflame, effectHitTarget: { 0: (world, caster, target, spell, _value, at) => {
  castTriggered(world, caster, target, spell.id === 47897 ? 47960 : 61291, at);
} } };

// -710 Banish (spell_warl_banish, WARL l.517–542): BeforeHit with SPELL_MISS_IMMUNE removes the caster's own Banish of this id from the
// target (GetAura(GetSpellInfo()->Id, GetCaster()->GetGUID()) → Aura::Remove(), AURA_REMOVE_BY_DEFAULT): a second Banish ends the first.
spellScripts.spell_warl_banish = { casts: SCRIPT_CASTS.spell_warl_banish, beforeHit: (world, caster, target, spell, miss, at) => {
  if (miss !== "immune") return;
  const banished = target.auras.find((a) => a.spell === spell.id && a.source === caster.id);
  if (banished) removeAuraEntry(world, target, banished, "default", at);
} };

// -603 Curse of Doom (spell_warl_curse_of_doom, WARL l.1066–1097): Load needs a player caster (l.1075–1078; a script not loaded runs no hook,
// so an aura of another caster does nothing). AfterEffectRemove of effect 0 (PERIODIC_DAMAGE): a caster gone, nothing (l.1082–1083); only a
// removal by death of an expired aura (l.1085–1087: Aura::IsExpired, !GetDuration(), SpellAuras.h l.140; the runner's last tick at the
// aura's end kills, runner.ts) at an isHonorOrXPTarget holder casts the Doomguard 18662 (l.1089–1090). The summon (creature 11859, a SmartAI
// guardian) is not built. At the fight's boss (21 Dec 2026, Marrowgar 25N seed 1: the curse's one hit at 60 s killed him) the cast is
// shown and the Doomguard left out: his death ends the run (world.ts fightOver), so it would come after the fight. Any other holder is an
// error, never skipped (docs/GAPS.md).
auraScripts.spell_warl_curse_of_doom = { casts: SCRIPT_CASTS.spell_warl_curse_of_doom, afterRemove: { 0: (world, holder, aura, mode, at) => {
  const caster = world.units[aura.source];
  if (!caster || caster.kind !== "player") return;
  if (mode !== "death" || aura.until > at) return;
  if (!isHonorOrXPTarget(world, caster, holder)) return;
  if (holder.kind === "boss") { emit(world, { e: "spell", unit: caster.id, spell: 18662, target: holder.id }); return; }
  throw new Error(`${caster.name}: Curse of Doom's Doomguard 18662 at ${holder.name}'s death (spell_warl_curse_of_doom, WARL l.1089–1090) is not built`);
} } };

// -29341 Shadowburn's soul-shard aura (spell_warl_shadowburn, WARL l.1279–1297; the Destruction Warlock, 17 Dec 2026): OnEffectRemove of
// effect 0 (CHANNEL_DEATH_ITEM) prevents the default unless the removal is by death of an isHonorOrXPTarget holder. The default, a Soul Shard
// for the caster (AuraEffect::HandleChannelDeathItem), is not built for any holder (aura 86 is only held, cast.ts AURAS_BUILT; Drain Soul's
// as well): a kill under Shadowburn gives no shard (docs/GAPS.md), so the script has nothing to prevent.
auraScripts.spell_warl_shadowburn = { casts: SCRIPT_CASTS.spell_warl_shadowburn };

// -30293 Soul Leech (spell_warl_soul_leech, WARL l.1634–1687; the Destruction Warlock, 17 Dec 2026). OnEffectProc of effect 0 (DUMMY), the
// default prevented: without damage nothing (l.1659–1661); the actor heals himself, 30294 triggered with base point 0 = CalculatePct(damage,
// the amount) (l.1663–1665). Then Improved Soul Leech of the holder (GetAuraEffectOfRankedSpell 54117 effect 1, the holder's own talent):
// its rank's mana for the actor (54300, 59117: ENERGIZE_PCT at TARGET_UNIT_CASTER) and for his pet (54607, 59118: ENERGIZE_PCT at
// TARGET_UNIT_PET), then Replenishment 57669 with effect 1's amount as the chance in percent (roll_chance_i, l.1668–1680).
const SOUL_LEECH_HEAL = 30294, REPLENISHMENT = 57669;
const IMPROVED_SOUL_LEECH: Readonly<Record<number, { self: number; pet: number }>> = { 54117: { self: 54300, pet: 54607 }, 54118: { self: 59117, pet: 59118 } };
auraScripts.spell_warl_soul_leech = { casts: SCRIPT_CASTS.spell_warl_soul_leech, prevents: [0],
  effectProc: { 0: c => {
    if (!c.ev.damage) return "prevent";
    const actor = c.ev.actor;
    castTriggered(c.world, actor, actor, SOUL_LEECH_HEAL, c.ev.at, { amounts: { 0: Math.trunc(c.ev.damage * c.amount(0) / 100) } });
    const improved = auraEffectsOf(c.holder).find(e => IMPROVED_SOUL_LEECH[e.spell] !== undefined && e.i === 1 && e.source === c.holder.id);
    if (!improved) return "prevent";
    const rank = IMPROVED_SOUL_LEECH[improved.spell]!;
    castTriggered(c.world, actor, null, rank.self, c.ev.at);
    // CastSpell at TARGET_UNIT_PET without a pet selects no target (S l.1868–1874): nothing.
    if (petOf(c.world, actor)) castTriggered(c.world, actor, null, rank.pet, c.ev.at);
    if (rollChance(unitRng(c.world, actor), improved.amount)) castTriggered(c.world, actor, actor, REPLENISHMENT, c.ev.at);
    return "prevent";
  } },
};
