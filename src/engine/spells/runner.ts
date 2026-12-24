// The spell runner (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md): a player's
// casts as AzerothCore runs them, with exact millisecond times inside the engine's 50 ms step. A unit
// casts once enableCaster has given it the state; what it casts comes from the decider (S1c: the
// rotation's decide()), asked at the exact moment the caster is free again. This models a player without
// latency. The stream's events keep the step's time stamp (emit); the times inside are exact.
//
// AzerothCore's order (S = Spells/Spell.cpp):
// - Spell::prepare (S l.3564–3826): the cost is taken now and kept (m_powerCost, S l.3659); the checks
//   (CheckCast strict: target, cooldown, GCD S l.5924, range, power); no cast time while moving
//   (S l.3688–3698); an instant casts at once (S l.3819); then the GCD (S l.3821).
//   castable.ts planCast holds prepare's checks, shared with the decider's view (view.ts).
// - Spell::_cast at the cast's end (S l.3931–4237): CheckCast again for a spell with a cast time (S l.3990,
//   range with its tolerance S l.7377–7379, power); the targets with the hit roll and the travel time
//   (SelectSpellTargets, AddUnitTarget S l.2460–2478); the power (TakePower S l.5504–5570); the cooldown
//   (SendSpellCooldown); the launch phase (HandleLaunchPhase S l.8617–8770: per school-damage effect its
//   value, damage done and damage taken, EffectSchoolDMG SpellEffects.cpp l.676–687; then one crit roll
//   per target).
// - Spell::DoAllEffectOnTarget at the arrival (S l.2623–2960): a target that died in flight takes nothing
//   (S l.2663); the aura effects first (DoSpellHitOnUnit S l.3091–3340), then the damage: crit bonus,
//   resist (CalculateSpellDamageTaken U l.1511–1653), dealt, threat.
// The launch, the hits, triggered casts and DoT ticks are cast.ts's, their procs procs.ts's; this file is the loop.
//
// Order within one millisecond, our own deterministic choice: an area's target map first (Aura::UpdateOwner updates the
// map before the effects' ticks, SA l.829–837), DoT ticks and the areas' ticks, then aura and area expiry, cast ends,
// missiles, the delayed queue, swings, the 2 s power tick, decisions; within a kind by unit id, then by the unit's own order (its auras as
// held, its missiles as launched, its areas as made, after its auras). Ticks first, so that a reapply landing on a tick's millisecond does not
// swallow that tick; expiry after them, as Unit::_UpdateSpells removes an expired aura after its update ticked it
// (U l.3780–3790).
// AzerothCore differs within one update: Map::Update runs the players before the creatures (Map.cpp
// l.441–457) and a unit's spell events before its aura updates (U l.517), so a missile landing in the
// same update as a tick can reset the DoT's timer before the tick.
//
// A channel (Evocation; Spell.cpp, SpellEvent::Execute S l.8526–8590):
// - Spell::prepare casts an instant at once only from the generic container (S l.3817); a channel is in
//   CURRENT_CHANNELED_SPELL (GetCurrentContainer S l.8298–8308), so it is cast by its SpellEvent, added 1 ms on
//   (S l.3628): Spell::update in SPELL_STATE_PREPARING with its timer 0 calls cast(true), without a second CheckCast
//   (S l.4578–4591). The runner runs that update at its exact ms, 1 ms after the prepare (AzerothCore: the caster's
//   next update). The GCD is the prepare's (S l.3821), the cost, cooldown and launch the cast's (S l.4072–4090).
// - handle_immediate starts the channel (S l.4243–4266, cast.ts startChannel); the caster stays in it until its timer
//   runs out (Spell::update SPELL_STATE_CASTING S l.4593–4615), then Spell::finish takes the cast's spell mods
//   (S l.4713–4716) and the caster is free. The aura's own duration ends it at the same ms (S l.3307–3309).
// - Moving (Unit::UpdatePosition U l.15709 → RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_MOVE) U l.5268–5280,
//   for a channel in SPELL_STATE_CASTING whose ChannelInterruptFlags hold it) interrupts it: Spell::cancel in
//   SPELL_STATE_CASTING (S l.3853–3878) removes its aura from each hit target with AURA_REMOVE_BY_CANCEL and takes the
//   spell mods; the GCD stays (CancelGlobalCooldown is the PREPARING state's, S l.3841–3842). In PREPARING, moving does
//   not cancel it (S l.4566–4575 needs a cast timer; U l.5271 the CASTING state). The other ChannelInterruptFlags (a
//   player's own cast, talking, using, attacking) are not raised in S1: the decider is not asked during a channel.
// - Death cancels it in either state (Unit::setDeathState → InterruptNonMeleeSpells U l.11200–11201, before
//   RemoveAllAurasOnDeath l.11205): combat.ts kill calls cast.ts cancelCast through spells/hooks.ts castHooks.

import { dueAuras } from "./auraDue.ts";
import { takenRage } from "./rage.ts";
import "./scripts/index.ts";
import type { Aura, Periodic, Unit, World } from "../types.ts";
import { emit, inWorld, type System } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { ATTR, AURA_EFFECTS, carriedItem, EFFECT, hasAttr, isAbsentSpell, isNextMeleeSpell, moduleSpellInfo, petAurasOf, petDataOf, POWER, procOf, recordOf, scriptNamesOf, spellInfo, trapObjectOf, type ProcEntry, type SpellInfo } from "./data.ts";
import { DEST_CASTER_FRONT } from "./traps.ts";
import { auraScripts, castProvisions, inScript, provisionHooks, requireScript, takenHooks } from "./hooks.ts";
import { isImmuneToModelHeal, isImmuneToOutsideHit, isImmuneToPhysical } from "./immunity.ts";
import { AURA, auraKey, auraProductF, auraSum, heldProductF, heldSum, type CastContext } from "./mods.ts";
import { isMeleeSpec, KITS, RAID_CARRY, SPECS, specKeyOf } from "../character/specs.ts";
import { guardianKindOf } from "../character/guardianKinds.ts";
import { summonCreatureOf } from "./summonData.ts";
import { unitRng } from "../rng.ts";
import { gcdOf, powerCostOf } from "./damage.ts";
import { casterState, type CasterState, type Missile } from "./state.ts";
import { clearComboPoints } from "./combo.ts";
import { initialKept, keptOf, maxPowerOf } from "./power.ts";
import { autocastSpells } from "../petAI.ts";
import { auraOnCaster, cancelCast, castTriggered, finishLostChannel, checkCastable, checkObjectCastable, inRange, isChanneled, isMoving, isTriggerEffect, land, launch, PERIODIC_AURAS, runTrap, targetKind, tick, tooClose, type TriggerAura } from "./cast.ts";
import { canMeet, checkProcAura, PROC, procFlagsOf, procModelVictim } from "./procs.ts";
import { applyAura, AURA_INTERRUPT, removeAurasWithInterruptFlags, removeSpellMods } from "./auras.ts";
import { exitCombat, initRunes, regenRunicPower } from "./runes.ts";
import { isPolymorphed, regenPolymorphed } from "./polymorph.ts";
import { isResurrection, raisable } from "./resurrect.ts";
import { canCast, destInRange, lacksPower, planCast, targetFits, type Intent } from "./castable.ts";
import { extraAttackerStateUpdate, holdMeleeTimers, initMelee, releaseMeleeTimers, releaseRangedTimer, runSwing, swingDue } from "./swing.ts";
import { extraAttacksDue, runExtraAttacks } from "./extraAttacks.ts";
import { autoShotDue, runAutoShot, startAutoRepeat } from "./autoRepeat.ts";
// The stamina aura held in the fight registers its aura hooks (S2c1 Task 8).
import "./stamina.ts";
// The held auras that move a runner's sheet (S6a Task 2): its listener registers at import.
import { refreshHeld, remadeSheet } from "../character/held.ts";
import { AURA_CASTS, DISPEL_CASTS, DUMMY_CASTS, PERIODIC_DUMMY_CASTS, SCHOOL_DMG_CASTS, EFFECT_CASTS, HIT_CASTS, SPECIFIC_MOD_CASTS, EFFECT_DUMMY_CASTS, SPIRIT_OF_REDEMPTION } from "./scripts/casts.ts";
// Aura::HandleAuraSpecificMods' cases (S7a1 Task 5): its listener registers at import.
import "./specificMods.ts";
import "./auraDummy.ts";
import "./selfRes.ts";
import "./spiritOfRedemption.ts";
import { removeArea, tickArea, updateTargets } from "./area.ts";
import { updateAreaTargets } from "./areaAura.ts";
import { isPeriodicDamage, modelHeal, moduleDamage } from "./taken.ts";
import { absorbDamage } from "./absorb.ts";
import { creatureSpellStrike, creatureSwing, type Hand } from "./melee.ts";
import { executableAt, handleAttack, handleAttackStop, handleCancelAura, handleCancelCast, handleCastRequest, processSpellQueue, type Begin } from "./spellQueue.ts";
import type { AdvisedCast } from "../stream.ts";
import { checkItems, startPotionCooldown } from "./items.ts";
import { potionsOf } from "../character/consumables.ts";
// The S5 provision hooks (raidBuffs.ts registers provisionHooks, S7a2 Task 13): loaded wherever a runner can proc.
import "../raidBuffs.ts";

// The runner's taken path for damage and heals from outside it (spells/taken.ts, stage S2c1): combat.ts dealDamage and heal
// branch on a runner unit through these; combat.ts strike reaches the creatures' exact melee at players (melee.ts) through the
// other two (S2c1 Tasks 6 and 7).
takenHooks.damage = moduleDamage;
takenHooks.heal = modelHeal;
takenHooks.rage = takenRage;
takenHooks.swing = creatureSwing;
takenHooks.meleeSpell = creatureSpellStrike;
takenHooks.modelVictim = procModelVictim;
takenHooks.immuneOutside = isImmuneToOutsideHit;
takenHooks.immuneModelHeal = isImmuneToModelHeal;
takenHooks.physicalImmune = isImmuneToPhysical;
// A model's hit after its taken step through the one absorb function [Fable, 6 Dec 2026, Q1]. A model's hit (spell 0) is the white swing's
// kind; a module spell's as taken.ts moduleDamage reads it (a periodic aura's tick: DOT).
takenHooks.modelAbsorb = (world, source, victim, damage, school, spell, at) => {
  const info = spell === 0 ? null : moduleSpellInfo(spell);
  return absorbDamage(world, source, victim, damage, school, info, info === null ? "melee" : isPeriodicDamage(info) ? "dot" : "direct", at);
};

export { casterState, type CasterState } from "./state.ts";

const f = Math.fround;

export { canCast, planCast, type CastPlan, type CastRefusal, type Intent } from "./castable.ts";
/** The caster's choice at time `at`, or null to wait (asked again next step). S1c's is casters.ts casterDecider, around the pure rotation.ts decide(). */
export type Decider = (world: World, unit: Unit, at: number) => Intent | null;

/**
 * Gives a player the runner's state and its mana (the sheet's), so it casts from `at` on. Its kit (KITS by
 * class and role) is checked here: a kit spell with an effect the runner does not build is an error now,
 * not at its first cast.
 * A spec with `held` self buffs (specs.ts SpecDef.held; Inner Fire 48168, S7a2 Task 10 [Fable, 6 Dec 2026, Q5]) needs the world: its sheet
 * becomes the runner's (CharacterInput.runner: without them; the candidate list keeps the old sheet's filter, a lab's `keep`, as
 * refreshHeld keeps `auras`), then each is applied as her own aura from the build (auras.ts applyAura: its amounts, charges and duration
 * from her spell mods, as a cast's) and the held effects fold into the sheet (character/held.ts refreshHeld).
 */
export function enableCaster(unit: Unit, at = 0, world?: World): void {
  if (!unit.sheet) throw new Error(`${unit.name} has no sheet; the runner needs one`);
  // A unit without a spec key (no class or role, a pet; a class in a role it cannot play; an unknown spec) has no kit: refused, the
  // key's own error as the reason.
  let key: string | undefined, why = "";
  try { key = specKeyOf(unit); } catch (error) { why = ` (${(error as Error).message})`; }
  const kit = key === undefined ? undefined : KITS[key];
  if (key === undefined || !kit) throw new Error(`${unit.name} (${key ?? `${unit.cls}:${unit.role}`}) has no kit in src/engine/character/specs.ts KITS; the runner cannot cast for it${why}`);
  const held = SPECS[key]?.held ?? [];
  if (held.length) {
    if (!world) throw new Error(`enableCaster(${unit.name}): the held self buffs need the world`);
    unit.sheet = remadeSheet(unit.name, unit.sheet, { ...unit.sheet.input, runner: true });
  }
  // The carried items' use spells (RAID_CARRY, SpecDef.carry) are checked as the kit's: the human's bar has them (actionBar.ts barOf).
  // With the raid's consumables its potions too (consumables.ts, 20 Dec 2026).
  const carry: Record<number, number> = unit.kind === "player" ? { ...RAID_CARRY, ...SPECS[key]?.carry, ...(world?.consumables ? potionsOf(key) : {}) } : {};
  const uses = Object.keys(carry).flatMap((entry) => { const use = carriedItem(Number(entry)).use?.spell; return use !== undefined && !kit.includes(use) ? [use] : []; });
  checkKit(unit, [...kit, ...uses]);
  // The power by class (ChrClasses.dbc DisplayPower): a Death Knight's runic power starts at 0 (P l.13829 InitRunes; its
  // maximum the sheet's), a warrior's rage at 0 of 1000 (Player::InitStatsForLevel: SetPower(POWER_RAGE, 0), its maximum
  // GetCreatePowers 1000), a rogue's energy full at 100 (P l.1687 SetPower(POWER_ENERGY, GetMaxPower), GetCreatePowers 100; Vigor's
  // MOD_INCREASE_ENERGY is not built: the sheet folds no energy), the others' mana full.
  // A druid's power is her form's (Player::InitDataForForm P l.10786–10799: setPowerType POWER_ENERGY in cat, POWER_RAGE in bear and dire bear;
  // Unit::setPowerType gives rage its maximum and 0, energy its maximum GetCreatePowers 100 and the energy she had, full before the pull:
  // Player::Regenerate refills every power, l.~1760; the Feral Druid, 11 Dec 2026). Her mana in the form, and her energy out of cat form,
  // are kept beside it, full (CasterState.kept, spells/power.ts initialKept: InitStatsForLevel's SetPower of both, P l.2548–2549).
  const druidForm = unit.cls === "druid" ? unit.sheet.form : 0;
  const runic = unit.cls === "deathknight", rage = unit.cls === "warrior" || druidForm === 5 || druidForm === 8, energy = unit.cls === "rogue" || druidForm === 1;
  // The starting items (specs.ts RAID_CARRY and SpecDef.carry; spells/items.ts), for a player once per attempt.
  if (unit.kind === "player" && !unit.items) unit.items = Object.fromEntries(Object.entries(carry).map(([entry, n]) => [Number(entry), n]));
  unit.maxPower = runic ? unit.sheet.maxRunicPower : rage ? 1000 : energy ? 100 : unit.sheet.maxMana;
  unit.power = runic || rage ? 0 : energy ? 100 : unit.sheet.maxMana;
  const state: CasterState = { gcd: {}, cooldowns: {}, casting: null, lastGcd: null, readyAt: at, offGcdAt: Infinity, missiles: [], queue: [], eventOffset: 0, lastSpend: -1e9, regenAt: at, regenFraction: 0, log: [], heals: [],
    powerType: runic ? POWER.RUNIC_POWER : rage ? POWER.RAGE : energy ? POWER.ENERGY : POWER.MANA, runes: runic ? initRunes(at) : null, powerTickAt: at + 2000, powerFraction: 0, inCombat: false, ...(unit.cls === "druid" ? { kept: initialKept(unit, runic ? POWER.RUNIC_POWER : rage ? POWER.RAGE : energy ? POWER.ENERGY : POWER.MANA) } : {}),
    melee: initMelee(unit, at), areas: [], areaAuras: [], passiveTicks: passiveTimers(unit, at), requests: [], spellQueue: [], client: { targeting: null }, autoRepeat: null };
  unit.ai.caster = state;
  for (const id of held) applyAura(world!, unit, unit, spellInfo(id), at, unitRng(world!, unit));
  if (held.length) refreshHeld(world!, unit, at);
}

/**
 * A pet on the runner (S8a2): its CasterState, with focus as its power (Pet::LoadPetFromDB PET l.321 setPowerType(POWER_FOCUS): maximum and
 * value GetCreatePowers' 100, U l.6842–6844, l.12196), its melee timers and its passive auras' timers (the scaling auras' periodic
 * recalculations). Its regeneration (+24 every PET_FOCUS_REGEN_INTERVAL 4 s, Pet::Update PET l.736–743, Creature::Regenerate l.1005–1009)
 * runs from `powerTickAt`.
 */
/** PET_FOCUS_REGEN_INTERVAL 4 s (PetDefines.h); CREATURE_REGEN_INTERVAL 2 s (CreatureData.h l.32). */
const PET_FOCUS_REGEN_INTERVAL = 4000, CREATURE_REGEN_INTERVAL = 2000;

/**
 * Creature::Regenerate(POWER_MANA) of a controlled creature (Creature.cpp l.1018–1033): nothing at the maximum; (spirit / 5 + 17) × Rate.Mana 1
 * as uint32 unless IsUnderLastManaUseEffect (less than 5 s since a spend, U l.13330–13333); the Imp's and the water elementals' (NPC_IMP 416,
 * NPC_WATER_ELEMENTAL_TEMP 510, NPC_WATER_ELEMENTAL_PERM 37994; l.1024–1027) uint32(spirit / (8 under that effect, else 5) + 17), without
 * Rate.Mana; × MOD_POWER_REGEN_PERCENT of mana, + MOD_POWER_REGEN of mana × 2000 / 5000 (l.1046–1047); ModifyPower(int32).
 */
const SPIRIT_REGEN_ENTRIES: ReadonlySet<number> = new Set([416, 510, 37994]);
function regenPetMana(world: World, unit: Unit, state: CasterState, at: number): void {
  const max = unit.maxPower ?? 0, current = unit.power ?? 0;
  if (current >= max) return;
  const f = Math.fround;
  const underLastManaUse = at - state.lastSpend < 5000;
  const entry = petDataOf(String(unit.ai.petKind)).entry;
  let add = entry !== undefined && SPIRIT_REGEN_ENTRIES.has(entry) ? Math.trunc(f(f(f(unit.sheet!.stats[4]!) / (underLastManaUse ? 8 : 5)) + 17))
    : underLastManaUse ? 0 : Math.trunc(f(f(f(unit.sheet!.stats[4]!) / 5) + 17) * MANA_RATE);
  add = f(add * auraProductF(unit, AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === POWER.MANA));
  add = f(add + Math.trunc((auraSum(unit, AURA.MOD_POWER_REGEN, (e) => e.misc === POWER.MANA) * CREATURE_REGEN_INTERVAL) / 5000));
  const delta = Math.trunc(add);
  if (delta === 0) return;
  const value = Math.max(0, Math.min(max, current + delta));
  if (value === current) return;
  unit.power = value;
  emit(world, { e: "powerUpdate", unit: unit.id, power: POWER.MANA, value });
}

/**
 * Creature::Regenerate(POWER_ENERGY) of a ghoul (Creature.cpp l.986–1050; called every CREATURE_REGEN_INTERVAL 2 s for an energy creature,
 * l.927–930; a player-owned creature regenerates without UNIT_FLAG2_REGENERATE_POWER, l.991–993): nothing at the maximum; 20 (l.1013–1017),
 * × GetTotalAuraMultiplierByMiscValue(MOD_POWER_REGEN_PERCENT, ENERGY), + MOD_POWER_REGEN of ENERGY × 2000 / 5000, then ModifyPower(int32).
 * Creature::Update runs it out of evade too (l.911: only the health waits for !IsInEvadeMode) [I: the evade is instant here].
 */
function regenPetEnergy(world: World, unit: Unit): void {
  const max = unit.maxPower ?? 0, current = unit.power ?? 0;
  if (current >= max) return;
  const f = Math.fround;
  let add = f(20);
  add = f(add * auraProductF(unit, AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === POWER.ENERGY));
  add = f(add + Math.trunc((auraSum(unit, AURA.MOD_POWER_REGEN, (e) => e.misc === POWER.ENERGY) * CREATURE_REGEN_INTERVAL) / 5000));
  const delta = Math.trunc(add);
  if (delta === 0) return;
  const value = Math.max(0, Math.min(max, current + delta));
  if (value === current) return;
  unit.power = value;
  emit(world, { e: "powerUpdate", unit: unit.id, power: POWER.ENERGY, value });
}

/**
 * Creature::Regenerate(POWER_FOCUS) (Creature.cpp l.986–1050): nothing at the maximum (l.1000–1001); 24 × Rate.Focus 1 (l.1005–1009), ×
 * GetTotalAuraMultiplierByMiscValue(MOD_POWER_REGEN_PERCENT, FOCUS) (l.1046), + MOD_POWER_REGEN of FOCUS × 4000 / 5000 in integers (l.1047:
 * the int32 sum times PET_FOCUS_REGEN_INTERVAL's count over 5000), then ModifyPower(int32) (at most the maximum, U l.10841–10868) with its
 * SMSG_POWER_UPDATE.
 */
function regenFocus(world: World, unit: Unit): void {
  const max = unit.maxPower ?? 0, current = unit.power ?? 0;
  if (current >= max) return;
  const f = Math.fround;
  let add = f(24 * 1);
  add = f(add * auraProductF(unit, AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === POWER.FOCUS));
  add = f(add + Math.trunc((auraSum(unit, AURA.MOD_POWER_REGEN, (e) => e.misc === POWER.FOCUS) * PET_FOCUS_REGEN_INTERVAL) / 5000));
  const delta = Math.trunc(add);
  if (delta === 0) return;
  const value = Math.max(0, Math.min(max, current + delta));
  if (value === current) return;
  unit.power = value;
  emit(world, { e: "powerUpdate", unit: unit.id, power: POWER.FOCUS, value });
}

/** Unit::IsPetGhoul (TemporarySummon.h l.95): the Risen Ghoul 26125 and the Raise Ally ghoul 30230. */
const PET_GHOUL_ENTRIES: ReadonlySet<number> = new Set([26125, 30230]);
export function enablePet(world: World, pet: Unit, at = 0): void {
  if (pet.kind !== "pet") throw new Error(`${pet.name} is not a pet`);
  if (!pet.sheet) throw new Error(`${pet.name} has no sheet (pet.ts summonPet)`);
  if (pet.owner === undefined || !world.units[pet.owner]) throw new Error(`${pet.name}: a pet without its owner`);
  // Its autocasts (petAI.ts autocastSpells, S8a2 Task 7) pass the cast checks a fight would raise, now (checkCastable, as enableCaster's kit).
  for (const id of autocastSpells(pet)) {
    try { checkCastable(spellInfo(id), false); } catch (error) { throw new Error(`${pet.name}'s autocast ${id}: ${(error as Error).message}`); }
  }
  // A demon has mana (Pet::InitStatsForLevel PET l.1166–1168, full at the summon); its regeneration is Creature::Update's every
  // CREATURE_REGEN_INTERVAL 2 s from the creation (Creature.cpp l.274, l.908–936).
  // A guardian (guardians.ts) has mana too: a creature's power type is POWER_MANA unless Unit::SetMinion changes it, full at
  // InitStatsForLevel's end (PET l.1462); Creature::Update regenerates it alike.
  // The ghouls' energy (17 Dec 2026): Unit::SetMinion of NPC_RISEN_GHOUL and NPC_ARMY_OF_THE_DEAD sets POWER_ENERGY (U l.7663–7665), whose
  // setPowerType makes the maximum ceil(GetCreatePowers(ENERGY) 100 × the template's ModMana) (U l.6809–6862, l.12187–12212) and fills nothing;
  // the risen ghoul's InitStatsForLevel fills it (PET l.1437–1438), the army ghoul starts at 0 (character/guardianKinds.ts `energy`).
  const data = petDataOf(String(pet.ai.petKind));
  const guardianEntry = data.guardian ? (pet.ai.guardian as { entry?: number } | undefined)?.entry : undefined;
  // The pet ghoul (Master of Ghouls, specs.ts PET_KINDS `ghoul`): Unit::IsPetGhoul by entry (TemporarySummon.h l.95), POWER_ENERGY likewise;
  // setPowerType's multiplier is 1 for a Pet (U l.6828–6831: ModMana for a creature that is no Pet). Full here: a ghoul raised before the
  // pull has regenerated it; its summon in the fight sets what Player::SummonPet leaves (petSummon.ts).
  const petGhoul = !data.guardian && data.entry !== undefined && PET_GHOUL_ENTRIES.has(data.entry);
  const energy = guardianEntry !== undefined ? guardianKindOf(guardianEntry).energy : petGhoul ? { full: true } : undefined;
  const demon = data.summon === true && !energy;
  pet.maxPower = energy ? (petGhoul ? 100 : Math.ceil(f(100 * f(summonCreatureOf(guardianEntry!).manaModifier)))) : demon ? pet.sheet.maxMana : 100;
  pet.power = energy && !energy.full ? 0 : pet.maxPower;
  const state: CasterState = { gcd: {}, cooldowns: {}, casting: null, lastGcd: null, readyAt: at, offGcdAt: Infinity, missiles: [], queue: [], eventOffset: 0, lastSpend: -1e9, regenAt: at, regenFraction: 0, log: [], heals: [],
    powerType: energy ? POWER.ENERGY : demon ? POWER.MANA : POWER.FOCUS, runes: null, powerTickAt: at + (demon || energy ? CREATURE_REGEN_INTERVAL : 4000), powerFraction: 0, inCombat: false,
    melee: initMelee(pet, at), areas: [], areaAuras: [], passiveTicks: passiveTimers(pet, at), requests: [], spellQueue: [], client: { targeting: null }, autoRepeat: null };
  pet.ai.caster = state;
  // Pet::CastPetAuras runs for a Pet only (PET l.443, l.676, l.2076): a guardian casts none.
  if (!data.guardian) castPetAuras(world, pet, at);
}

/**
 * Pet::CastPetAuras (PET l.2388–2408) at the summon (Pet::LoadPetFromDB l.443, after its passives): a player owner's pet auras (m_petAuras,
 * filled by Unit::AddPetAura U l.13384–13394 from the DUMMY effect of each spell he holds with a spell_pet_auras row: a talent's passive cast
 * reaches EffectDummy's pet-aura part, SE l.781–787; a DUMMY aura's apply HandleAuraDummy's, SAE l.5199–5207), each cast by the pet at
 * itself, triggered (Unit::CastPetAura U l.13408–13421). Its aura is PetAura::GetAura(the pet's entry) (SpellMgr.h l.485–494): the row of
 * that entry, else the row of entry 0, else none (Master Demonologist 23825's 35706 for the Felguard 17252, the Demonology warlock 17 Dec
 * 2026). Demonic Knowledge 35696 is cast with the custom base points PetAura::GetDamage (l.13414–13417): the talent effect's CalcValue()
 * that LoadSpellPetAuras stored (SM l.2476–2535; data.ts effectPoints holds it: the base points with the +1 of DieSides 1, no caster). The
 * owner's held auras with such a row are not built (an error).
 * IsPermanentPetFor (PET l.2317–2333): a hunter's pet is; a warlock's SUMMON_PET of CREATURE_TYPE_DEMON is (all PET_KINDS demons).
 */
function castPetAuras(world: World, pet: Unit, at: number): void {
  const owner = world.units[pet.owner!]!;
  if (owner.kind !== "player") return;
  for (const held of owner.auras) if (petAurasOf(held.spell).length) throw new Error(`${owner.name}: the pet aura of his held aura ${held.spell} (HandleAuraDummy SAE l.5199–5207) is not built`);
  const entry = petDataOf(String(pet.ai.petKind)).entry ?? 0;
  for (const id of owner.sheet?.auras ?? []) {
    const rows = petAurasOf(id);
    if (!rows.length) continue;
    // One PetAura per spell and effect (mSpellPetAuraMap's key (spell << 8) + eff, SM l.2503): Kindred Spirits 56318 has two, 57458 and 57475.
    for (const effect of [...new Set(rows.map((r) => r.effect))].sort((a, b) => a - b)) {
      const own = rows.filter((r) => r.effect === effect);
      const row = own.find((r) => r.pet === entry) ?? own.find((r) => r.pet === 0);
      if (!row) continue;
      if (row.aura === 35696) {
        const e = recordOf(id)?.effects.find((x) => x.i === row.effect);
        if (!e || e.dieSides > 1 || e.perLevel) throw new Error(`spell ${id}: Demonic Knowledge's PetAura damage of a random or per-level CalcValue is not built`);
        castTriggered(world, pet, pet, row.aura, at, { amounts: { 0: e.points } });
      } else castTriggered(world, pet, pet, row.aura, at);
    }
  }
}

/**
 * The sheet's passive auras' periodic effects (AuraEffect::Update SAE l.926–954: a passive aura ticks all the time) whose
 * script has an OnEffectPeriodic hook (checkKit refuses one without): each timer from `at` (our own phase, as eventOffset)
 * plus its amplitude. No kit aura has SPELL_ATTR5_START_PERIODIC_AT_APPLY or an ACTIVATION_TIME mod on its amplitude.
 */
function passiveTimers(unit: Unit, at: number): CasterState["passiveTicks"] {
  const out: CasterState["passiveTicks"] = {};
  for (const id of unit.sheet!.auras) for (const e of passivePeriodicEffects(id)) out[id] = { next: at + e.amplitude, every: e.amplitude, effect: e.i };
  // A script's DoEffectCalcPeriodic (hooks.ts calcPeriodic; SAE l.630) makes an aura of another type tick: the pet's scaling auras (S8a2).
  // Their effects share the amplitude and the apply, so they tick together: one timer at the first such effect, whose hook does them all.
  for (const id of unit.sheet!.auras) {
    if (out[id]) continue;
    for (const name of scriptNamesOf(id)) {
      const calc = auraScripts[name]?.calcPeriodic;
      if (!calc) continue;
      const first = (recordOf(id)?.effects ?? []).find((e) => AURA_EFFECTS.has(e.effect) && calc[e.i]?.(unit) != null);
      if (!first) continue;
      const every = calc[first.i]!(unit)!;
      out[id] = { next: at + every, every, effect: first.i };
    }
  }
  return out;
}

/**
 * Passive periodic triggers that do nothing in the fight, never ticked: the Shaman T10 shoulder visual 72958 (PERIODIC_TRIGGER_SPELL every 85 s
 * of 72957, a lone DUMMY effect without a script: EffectDummy does nothing, SE), its trigger the client's look; Cat Form 768's effect 2
 * (PERIODIC_TRIGGER_SPELL every 5 s of TriggerSpell 0: HandlePeriodicTriggerSpellAuraTick SAE l.6032–6171 finds no spell and has no druid case).
 */
const COSMETIC_PASSIVE_TRIGGERS: ReadonlySet<number> = new Set([72958, 768]);

/** A sheet aura's periodic aura effects (cast.ts PERIODIC_AURAS). */
const passivePeriodicEffects = (id: number) => (recordOf(id)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && PERIODIC_AURAS.has(e.aura));

/**
 * The kit's check at enable (S1b Task 10): what a fight would find not built is an error now, naming the aura or the
 * spell, not at the first proc of a rare aura. It walks what the caster can cast:
 * - the kit's spells, cast by the decider; the spells the scripts of every spell and aura below declare they cast
 *   (hooks.ts AuraScript.casts and SpellScript.casts, scripts/casts.ts), triggered; the triggers of all of them
 *   (TRIGGER_SPELL effects, PERIODIC_TRIGGER_SPELL auras), triggered; EFFECT_CASTS' spells are added for a spell with that
 *   effect (47804 for ACTIVATE_RUNE); an absent trigger (data.ts isAbsentSpell) is skipped, as EffectTriggerSpell does nothing
 *   for it (SE l.931–937);
 * - the auras that can proc from them (procs.ts canMeet): the sheet's passive auras and the auras of those spells, with
 *   a proc entry whose flags meet the flags their events raise on that holder (procFlagsOf: done on the caster, taken on
 *   the caster for its self spells and on the target for the rest), of a school and family one of the spells has. Their
 *   default handlers' triggers join the spells cast, until nothing new comes.
 * Each spell passes cast.ts checkCastable, each such aura procs.ts checkProcAura; and every passive aura of the sheet
 * with a ScriptName has it built.
 * An aura whose flags the kit never meets stays unchecked, as it never procs: Molten Armor's damage proc (taken melee
 * and spell hits: the runner raises no taken events on players from others until S2). (The T10 4P bonus 70748, Mirror
 * Image's family mask, is met since the kit holds Mirror Image 55342, 17 Dec 2026.)
 *
 * Not in S1b, with the reasons (docs/superpowers/plans/2026-11-22-spell-runner-s1b.md, Task 10):
 * - Combustion 11129: the spec leaves it out of S1; its aura appears only when cast, and no rotation casts it.
 * - Focus Magic 54646: cast on another player; its proc (spell_mage_focus_magic) needs a second caster.
 * - Torment the Weak 55340: a DUMMY read by SpellPctDamageModsDone for a snared target (U l.8424–8428); nothing in the
 *   kit or on the dummy snares.
 * - Molten Armor's damage proc 43044: taken melee and spell hits only; no taken events on players until S2.
 * - Burning Determination, Fiery Payback, Arcane Potency, Missile Barrage, Brain Freeze, Fingers of Frost: not in the
 *   premade's talents.
 * - The passive modifiers without proc flags (Pyromaniac, Critical Mass, World in Flames, Fire Power, Spell Impact,
 *   Playing with Fire, Molten Fury, Burning Soul, Improved Fireball, Flame Throwing, the glyphs): the sheet and the spell
 *   modifiers hold them; nothing to build.
 * Open points the S1b reviews found, each kept as AzerothCore's difference:
 * - combat.ts kill removes the auras at the step's time, not at the killing blow's exact ms.
 * - Aura::CalcMaxCharges' uint8 truncation (SA l.1014) is not modelled: no S1 aura reaches 256 charges.
 * - Player::m_spellModTakingSpell (P l.10102–10104) is not modelled for triggered casts: a triggered cast during an outer
 *   cast takes its spell mods in its own context (cast.ts head).
 * - procs.ts isPositiveSpell answers by its port of SpellInfo::_IsPositiveEffect (SI l.3057–3262) for a checked spell only
 *   (POSITIVITY_CHECKED, and a talent's passive at its holder); any other is an error, here at enable.
 * - A dead caster's damage (its DoTs, Living Bomb's explosion) still adds threat; AzerothCore skips the combat of an
 *   aura applied before the death unless the caster is already engaged (S l.3616–3621, U l.1011, l.1277).
 * - A channel whose aura went with more than 300 ms left is a finish() at the next step's start (S l.4620–4626, cast.ts
 *   finishLostChannel, S7c1); its range part (S l.3526–3531) is not built.
 * - Only the MOVE channel interrupt (AURA_INTERRUPT_FLAG_MOVE) is raised; the decider is not asked during a channel.
 * - Damage on a player target holding a modelled defensive (defensiveTable.ts, no `since`) is an error (damage.ts
 *   damageTaken): only combat.ts dealDamage's takenModifier counts those, until S2c casts them for real.
 * - Area targets are ordered by unit id, not in the grid's order (cast.ts effectTargets); the order sets the rolls.
 * - Line of sight is not built (CheckCast S l.6131–6150, CheckEffectTarget S l.8417–8429): no S1 arena has walls.
 * - The event clock's phase (CasterState.eventOffset, Ignite's 400 ms munching slot) stays 0: the phase is the player's
 *   EventProcessor clock against the world's, set by when it logged in. The S1b2 capture measured one window, for one
 *   login (Ignite's SMSG_SPELL_GO at 137–202 ms mod 400 of GameTime); another login has another. The slot rule is
 *   checked against it (tests/engine-spell-parity.test.ts), and a 0 is as right as any phase.
 * - procs.ts candidatesOf skips a held aura without an exported record, silently: a boss module's auras and other
 *   players' auras meet this in S2, where it must become an error or an export.
 * - The proc cooldown is world time; AzerothCore's is the real clock (SA l.2216–2224), one instant per server update.
 * - Aura::RefreshSpellMods (SA l.1104) is not built: a refreshed aura does not leave other casts' applied mods.
 * - combat.ts kill removes only the runner's auras; a boss module's auras on a dead unit stay (the reference runs
 *   stay identical).
 * - The delayed queue runs each cast at its exact ms; AzerothCore runs an event at its owner's first update that has
 *   reached it (EventProcessor.cpp l.46), so up to one world tick late.
 * - TRIGGERED_DONT_ENTER_COMBAT (Living Bomb's explosion, MAGE l.783–784) spares combat only (S l.2693, l.3042), which
 *   the runner does not model.
 * - The equipment check of a player's passive item aura (SA l.2349–2387) is an error (procs.ts), not built; no premade
 *   aura needs it.
 * - The scripts' own state on unit.ai.scripts (scripts/mage.ts scriptState, Hot Streak's _critStreak) is never pruned
 *   when its aura goes; a new aura entry has a new key, so it only grows.
 * - stealth (procs.ts) is checked for every proc candidate in a fight, but at enable only for the auras the kit's casts
 *   can meet; an aura they never meet gets no stealth check, as it never procs.
 * Open points S1c adds:
 * - Interrupts and crowd controls. bots.ts's crowd controls, and its table interrupts, stay outside the runner: no GCD and no
 *   cost. They end the runner's cast under way (U l.3911–3912); Counterspell itself has no GCD. A unit whose kit has its
 *   class interrupt casts it through the runner (S2a3, requestCast). A request while the unit casts is refused ("casting",
 *   as a client's cast is, S l.3638–3642), where a bot's server-side cast without m_cast_count would end the cast under way
 *   (U l.3911–3912): no DK kit spell has a cast time or a channel, so a DK never casts when asked.
 * - Threat share. A caster bot holds at 90 % of the holding tank's threat, bots.ts's share; mod-playerbots' is 80 % (PB
 *   Ai/Base/Strategy/ThreatStrategy.cpp l.32–34).
 * - Decision timing. The decider is asked at the GCD's or a cast's end; while it waits it is asked every step, at the step's
 *   time; a player reacts to a change at once. Since S2c2, while it waits for the GCD its decision started, the runner's offGcd
 *   decider (casters.ts casterOffGcdDecider) is asked at each step's time for a spell the GCD does not hold, as mod-playerbots'
 *   engine runs at each AI update (PB Bot/PlayerbotAI.cpp l.253–447). mod-playerbots' cadence is its react delay (YieldThread
 *   l.446; GetReactDelay l.6879–6932: 100 ms with a real player as master, 5 × 100 ms in combat otherwise, Playerbots.ReactDelay
 *   100 and DynamicReactDelay 1, playerbots.conf.dist l.390–393); ours is the 50 ms step. Not during a cast or a channel:
 *   mod-playerbots waits for a cast in PREPARING (l.312–394).
 * - Moving. Moving cancels a cast from the step's start (as built); a bot whose order moves it often loses those casts. An
 *   Evocation cancelled by moving keeps its 4-minute cooldown.
 * - Pending debuffs. A debuff on its way counts only its own spell's aura. A triggered debuff (Improved Scorch from
 *   Scorch, Ignite from a crit) counts once it is queued or held: it depends on rolls a player sees only on landing.
 * Open points S2a1 adds:
 * - Spell facing. FacingCasterFlags (S l.7398–7400) is exported but not checked: a mage bot's facing is not kept towards its
 *   target, and the check would change the reference runs. S2c builds it with the renewal. The swing's facing (PU
 *   l.186–193) is built.
 * - The boundary radius. The facing exemption within it (PU l.186–187) is built (swing.ts withinBoundaryRadius, the
 *   creature's BoundingRadius against the minimum melee reach).
 * - Combat. "In combat" is the fight's (world.combatStart), not Unit::IsInCombat per unit: a rune's grace and runic power's
 *   decay follow the fight.
 * - Server ticks. Runes, grace, runic power's 2 s ticks and the swings are exact ms. The server's come at its updates: the
 *   2 s counter's phase is 0 here (the login's there), a swing up to one update later, the overshoot dropped. S2b measures
 *   them. A dead unit's clocks are shifted by whole steps, not from the death's ms.
 * - Haste. A haste change rescales a running swing timer (U l.13136–13152, built in S2a2); the attack speed is recomputed from
 *   the sheet at each change, so a float can differ from the server's incremental one by an ulp. The sheet applies the haste
 *   rating as one value, while the server applies each item's change, so a swing can differ by 1 ms.
 * - Creatures' auras without a record are not seen by the melee code (no armour debuffs yet) and are skipped as proc
 *   candidates (the S1b point).
 * - Not built (errors where met): unarmed swings, a weapon's second damage, ranged weapons and spells, a complete block,
 *   item-dependent armour penetration and damage percent held in the fight, the class scripts of MeleeDamageBonusDone,
 *   removing a spent SPELL_AURA_CONVERT_RUNE aura (RestoreBaseRune P l.13780–13787; the death-rune script converts with a
 *   passive aura), PvP.
 * - Damage on the training dummy adds no threat, as in AzerothCore (npcs_special.cpp l.319–321, U l.1002, l.1144–1157; Fable,
 *   23 Nov 2026); a heal's and an energize's assist threat, taunts and direct AddThreat calls still land.
 * - A dual-wield off hand facing away retries every ms.
 * - Runic power for other classes stays 0, while GetCreatePowers gives every class 1000.
 * Not in S2, with the reasons (docs/superpowers/plans/2026-11-23-blood-dk-s2a2*.md):
 * - Butchery, Scent of Blood, Improved Blood Presence, Bloody Vengeance, Blood-Caked Blade, Reaping, Blood of the North, the
 *   Glyph of Icebound Fortitude: not in the premade's talents and glyphs (link 0055021533303310201020131-305020510002-00522).
 *   spell_dk_death_rune serves Reaping and Blood of the North as written; Icebound Fortitude's script throws for the glyph.
 * - Frost Presence 48263 as a cast: out of the kit (specs.ts KITS). The sheet holds it as its self buff (SPECS.self); a cast
 *   where the sheet does not hold it would apply it in the fight, and spell_dk_presence's AfterEffectApply casts 61261, whose
 *   MOD_TOTAL_STAT_PERCENTAGE 137 held in the fight is not built. The script declares no cast, so this check cannot see that
 *   throw; out of the kit, no decider casts it and the human's HUD (S2c) does not offer it. Switching presences is S4's.
 * - Mark of Blood 49005, Hysteria 49016, Lichborne 49039: active talents outside the kit. Mark of Blood heals from the marked
 *   enemy's attacks, which need the boss's melee as proc events (S2c). Hysteria is cast on another player (a second caster).
 *   Lichborne's immunities meet no runner effect.
 * - The T10 tank 4P bonus 70652: its proc (spell_proc family 15 mask0 0x8, positive done flags) meets Blood Tap 45529 from
 *   S2a3: checked, its Blood Armor 70654 (MOD_DAMAGE_PERCENT_TAKEN −12) held as Icebound Fortitude's (the S2a2 point below).
 * - Dancing Rune Weapon and Army of the Dead: pets (S4).
 * - Horn of Winter 57623: with the raid buffs (its own stage); the sheet holds the static 57623 it would refresh [Fable, 24 Nov 2026].
 * - Death Grip 49576: pull positioning, later [Fable, 24 Nov 2026].
 * - The Glyph of Blood Tap: not in the premade's glyphs (63334, 60200, 58613, 58680, 59309, 58629).
 * Open points S2a3 adds (docs/superpowers/plans/2026-11-24-blood-dk-s2a3.md):
 * - The school lock and the modules' instant casts [Fable, 24 Nov 2026]: creature.ts schoolLocked refuses a locked school in
 *   startCast and before Deathwhisper's Frostbolt Volley 72905 (skipped, its reschedule kept: boss_lady_deathwhisper.cpp
 *   l.430–431, S l.5913). Her shadow instants and triggered casts are unaffected; the modules' other instant casts (the
 *   Adherent's Frost Fever and the like) are not checked until S2c, nor the module casts whose state assumes the cast completes.
 * - Table interrupts lock schools: bots.ts's INTERRUPT table goes through creature.ts's one interrupt path, as every interrupt
 *   does on the server; Deathwhisper's runs changed by it (Marrowgar's golden runs did not).
 * - Immunities: creature_immunities are exported for the modules' entries (bosses/entries.ts) and checked at every runner hit
 *   (spells/immunity.ts) and by the table interrupts; an immune effect leaves the target's effect mask (cast.ts selectTargets).
 *   Not built: immunities from auras (an error on a creature; on a player Icebound Fortitude's, the S2a2 point) and from scripts
 *   (ApplySpellImmune: Deathwhisper's cultists in Dark Martyrdom). Her taunt immunity: the S2c1 point below.
 * - Partial masks: an aura with only some of its effects in a target's mask, a chain, a missile or weapon damage at a partly
 *   immune target, and a hit target with no effect left are errors (not built).
 * - Interrupts of a player's cast or a module channel: not built (errors).
 * - Requests and SPELL_IN_PROGRESS: a request while casting is refused ("casting") for a bot as for a client; AzerothCore lets a
 *   bot's server-side cast end the cast under way (S l.3638, U l.3911–3912). No DK kit spell has a cast time.
 * - A runner unit's interrupt in bots.ts retries the next step after a miss, with whoever is ready (mod-playerbots' action
 *   loop is not modelled).
 * - Blood Tap's health cost logs nothing (AzerothCore sends no combat log line); frames carry the health.
 * - Rune activation's time: exact ms; the server's rune update follows at its next tick (S2b's tolerance covers it).
 * - Pestilence's spreads take the area's units by id order (the S1b area point); RefreshDuration logs nothing (no refresh event
 *   in our stream).
 * Open points S2a2 adds:
 * - Frost Fever's slow on a creature: held (MOD_MELEE_HASTE −15, MOD_RANGED_HASTE −15); the boss modules' swing timers do not
 *   read it (the boss debuffs stage). Its spell group 1059 (exclusive slows) is not built.
 * - Icebound Fortitude's stun immunity (MECHANIC_IMMUNITY): held; nothing in the runner stuns, and the modules' stuns do not
 *   read it.
 * - Frost Presence stays the sheet's passive self buff; a cast refreshes it (cast.ts hitTarget, tested, but out of the kit).
 *   Its 61261 (MOD_TOTAL_STAT_PERCENTAGE) applied in the fight is not built.
 * - Absorb order. Spell Deflection and Will of the Necropolis absorb in the sheet's order (AbsorbAuraOrderPred leaves them
 *   equal; std::sort is not stable). Absorbs come after the resist (CalcAbsorbResist), as AzerothCore orders them.
 * - Areas. A persistent area aura's units hold no aura entry (the area's list; the aura events on and off); its target map
 *   is exact ms, the server's at its updates; the dynamic object's size is DEFAULT_WORLD_OBJECT_SIZE. Death and Decay ticks
 *   11 times (the extra initial period) and keeps ticking after its caster dies, as the dynamic object outlives it.
 * - Death runes. Death Rune Mastery's 30 s timer (passiveTicks) starts at enableCaster (our phase); its first proc resets it.
 *   A passive aura's periodic effect without a script hook is an error at enable.
 * - Chains. Only a melee chain is built (Heart Strike, chained from the caster's position); bouncing chains and chain heals
 *   are errors.
 * - Script casts not triggered. Built for a spell without cost, cooldown, GCD or cast time (Death Strike's heal).
 * - Heals. Healing power shares, MOD_HEALING, MOD_HEALING_RECEIVED and heal absorbs are errors where met (no DK heal meets
 *   them). Rune Tap never crits (SPELL_ATTR2_CANT_CRIT).
 * Open points S2c1 adds (docs/superpowers/plans/2026-11-24-blood-dk-s2c1.md):
 * - Combat at the dummy: the dummy module ends the fight's combat 5 s after the last direct hit, not each player's
 *   (npcs_special.cpp l.335–352 keeps a timer per attacker).
 * - Model done steps: the modules' damage figures are [I]; a creature's done steps (MeleeDamageBonusDone, SpellDamageBonusDone)
 *   are the figures', and a creature holding a runner done aura is an error (melee.ts checkCreatureDone).
 * - A charmed runner plays charmAi.ts (Player::UpdateCharmedAI, PlayerUpdates.cpp l.1977–2194): its own swing (melee.ts pvpTable) and
 *   spells with its procs; a charmed model strikes through the stand-in (models.ts CHARMED_STRIKE × the charm's +200 %), which raises no
 *   attacker procs (procs.ts procModelMelee: its procs are its figure's, as on every model hit); any other runner or creature attacker
 *   holding a done proc is an error (charmed runners Task 14).
 * - The model heals read MOD_HEALING_PCT only; a model heal on a unit holding MOD_HEALING or MOD_HEALING_RECEIVED is an error
 *   (spells/taken.ts modelHeal).
 * - Rune Strike queued is passed over by the decider (PB Ai/Base/Value/SpellCastUsefulValue.cpp l.21–28), not by AzerothCore.
 * - Main tank on a taunt request: run.mainTank moves when a runner tank's taunt is requested, not when it lands (bots.ts).
 * - Heroic Deathwhisper's taunt immunity [Fable, 23 Nov 2026]: her creature_immunities row −287 (ATTACK_ME, MOD_TAUNT) holds it
 *   from her spawn (Creature.cpp l.700); the module's tauntImmune is derived from it (spells/data.ts templateTauntImmune),
 *   no second flag; her script's Reset (boss_lady_deathwhisper.cpp l.260–261) does not lift it. Open against Rising Gods.
 * - Stamina is held in the fight (spells/stamina.ts); one other stat held in the fight moves the sheet (character/held.ts, S6a
 *   Task 2); all stats held at once (misc −1) are an error.
 * - Held avoidance: a rating aura held in the fight (MOD_RATING of defence, dodge, parry, block, melee crit taken: the Runestrike
 *   relic's Precognition 71229) is folded into the sheet as a buff with its stacks (spells/avoidance.ts, sheetOf's own
 *   StatSystem formula); MOD_DODGE_PERCENT, MOD_PARRY_PERCENT, MOD_BLOCK_PERCENT and MOD_STAT held in the fight are folded into
 *   the sheet's input (character/held.ts, S6a Task 2); Defense skill, agility percents and MOD_RATING_FROM_STAT held in the fight
 *   are errors.
 * - The models' threat cap (bots.ts, 90 % of the holder's) applies only while the boss targets a tank; mod-playerbots compares
 *   with the group's highest tank threat whatever the boss's victim (PB Ai/Base/Value/ThreatValues.cpp ThreatValue::Calculate).
 *   During Marrowgar's Bone Storm (no victim) the model damage dealers pass a runner tank's threat (S2c1 Task 12's finding).
 * Open points S2c2 adds (docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md):
 * - A client's requests (clientInput.ts, spellQueue.ts) run at their exact ms, and the spell queue's front at the first ms it can
 *   execute; the server reads packets and runs ProcessSpellQueue at its updates (PU l.75). No latency between the client and the
 *   server (Fable, 23 Nov 2026): the client's GCD (from the press, Wow.exe 0x805d70) and the server's start at the same ms, so the
 *   queue meets only what the client lets through (a press during a cast longer than its GCD, an off-GCD spell).
 * - A client's request during a channel is refused ("casting", planCast) as a bot's; AzerothCore's prepare skips channels
 *   (IsNonMeleeSpellCast(false, true, true), S l.3638) and the new cast ends the channel (U l.3911–3912). No DK kit spell channels.
 * - Category cooldowns are kept by spell, not by SpellCategory: the client's and the queue's category tests read the spell's own.
 * Not in S3, with the reasons (docs/superpowers/plans/2026-11-25-resto-druid-s3a*.md):
 * - The Glyphs of the Wild 57855 and of Dash 59219: their spells (Mark of the Wild, Dash) are not cast; the sheet holds them.
 * - Lunar Guidance, Nurturing Instinct: not in the premade (link 05320031--230033312031502431053313051).
 * - Intensity 17108's rage on Enrage (35359): its proc entry's family mask (Enrage, 0x80000) meets no kit spell.
 * - Natural Shapeshifter 16835, Nature's Focus 17066 (pushback: no spell pushback in the runner), Subtlety's dispel resist (SPELLMOD 28:
 *   read by enemies' dispels only, S3a2 Task 15): spell mods without a reader in the kit's casts.
 * - Tree of Life 33891 as a cast: the sheet's self buff (Fable's decision 4, 25 Nov 2026).
 * - The Balance T10 bonus 70718 (Omen of Clarity's 70721, D l.280–281): not in the premade; the script throws where it is held.
 * Open points S3a adds (docs/superpowers/plans/2026-11-25-resto-druid-s3a1.md, -s3a2.md):
 * - The overheal is in the caster's heal log, not on the stream's heal event (Fable's decision 1: S3c1 adds it).
 * - Line of sight for heals (as for every target).
 * - Spell pushback (REDUCE_PUSHBACK 149, Nature's Focus): no damage pushes a cast back in the runner; Barkskin's REDUCE_PUSHBACK is held
 *   and read by nobody.
 * - Barkskin's PROC_TRIGGER_SPELL of Dazed 50411: its generated entry's chance 0 (DBC procChance 0) never procs; its event path is not walked
 *   by a test.
 * - Raid subgroups: the raid's order, five per group (Fable's decision 2).
 * - A model unit's MOD_HEALING_PCT: healTakenModifier takes the runner Tree aura by AzerothCore's rule and multiplies the modelled defensives'
 *   [I] healing on top (AzerothCore would take only the largest positive, GetMaxPositiveAuraModifier U l.9497–9499).
 * - Abomination's Might 53138 (the Death Knight's raid area aura) stays on its owner alone until the raid-buff stage (areaAura.ts
 *   SELF_ONLY_OWN [Fable, 25 Nov 2026]: owning it changes every golden run).
 * - A model unit's taken procs: only its runner auras raise them, on its victim side (Fable's decision 5); Revitalize at a model unit rolls
 *   and gives nothing ([I]: a model unit keeps no power).
 * - Procs per minute of a white swing or a melee spell read the main hand's attack time unless the event is the off hand's; a ranged
 *   weapon spell's rate is an error. No runner unit holds such a rate yet.
 * - A creature's cast through the runner is not built; Task 15's enemy dispel is tested through EffectDispel's handler.
 * - A dispel's random pick (urand) and the area order by unit id (the S1b point) set the rolls.
 * - The druid's class defensives: the runner skips Survival Instincts (feral) for the healer (Fable's decision 6).
 * Open points S3c2 adds (docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md; the client's findings in clientInput.ts's head):
 * - Only the CVars' defaults are built, autoSelfCast "1" (0x9e1464) and stopAutoAttackOnTargetChange "0": no options page.
 * - Mouseover casting and the Alt self-cast modifier (FrameXML's SELFCAST) are not built [Owner: later, with DBM].
 * - The client's power and reagent tests (0x8091d0, 0x8093d0), which stand before its range test in 0x80cce0, and 0x739650's other
 *   codes (charmed, stunned, silenced, pacified, shapeshift) are not built: the server refuses the same casts after the packet, so a
 *   press without mana at a friend out of range shows OUT_OF_RANGE where the client shows the power error.
 * - The client's range test is inclusive at the maximum (0x803850, squared 3D distance) and the server's strict (CheckRange, cast.ts
 *   inRange): a press at the exact edge is sent and the server refuses it ("range") [Fable, decision 5].
 * - SPELLMOD_RANGE in the client's range (0x7fd970(record, 5)) is not built in spellRange.ts: clientTargets.ts rangeSpellOf throws when a
 *   range mod touches a pressed spell, as it does for a TargetCreatureType or a minimum range (none in the human kits).
 * - Unproven in Wow.exe: the reaction table 0x7251c0 that UnitCanAssist (0x7293d0) reads (the engine's isValidAssistTarget stands for
 *   it); the pet, game-object and corpse branches of 0x80c790 and 0x80bc80; a named unit the client does not know (0x80cb6c–0x80cbab);
 *   0x80bc80's own range refusal after 0x809610 passed (clientCastTarget throws); 0x80bc80's branch for SPELL_ATTR6_ALLOW_ON_CHARMED
 *   (0x4f5f00); a ground spell's targeting mode (Targets 0x40: Death and Decay keeps S2c2's rule, the target's feet);
 *   SpellCanTargetUnit (0x804190); whether SMSG_CAST_FAILED clears the client's GCD entry.
 * - A target change to a unit the player cannot attack while he attacks (0x524bf0 → 0x6e4950 → 0x6e2610 → 0x729a70 false → 0x6e1660)
 *   stops the attack: CMSG_ATTACKSTOP, then CMSG_CANCEL_CAST for a pending next-swing spell (clientInput.ts clientTarget).
 * - Targeting mode's cursor is cursor 0x1c, Interface\Cursor\UnableCast.blp (0x80d7fc; the table at 0xad2808). Its switch to another
 *   cursor over a unit the spell can take (the mode 2 at 0xc25de4, set at 0x80d7f7, read at 0x616260 and 0x616920) and the cursor's
 *   hot spot are not traced: the page keeps UnableCast with the hot spot at its top left. That the waiting spell's button is lit is the
 *   owner's call; whether IsCurrentSpell (0x806030) counts 0xd3f4e4 is not traced.
 * - spellRange.ts moved from src/world/ (S3c2 Task 0); Task 1 corrected its 0x100 test (AttributesEx6 >> 3 & 1, 0x80bf38, 0x80984b).
 * - The mage is in HUMAN_SPECS without a bar: choosing him throws (actionBar.ts barOf), and the start page keeps him "soon".
 * Not in S6, with the reasons (docs/superpowers/specs/2026-12-05-prot-paladin-s6-design.md, plan -s6a.md):
 * - Seal of Command and its cleave: the talent 20375 teaches the seal, which Durgur does not wear (he wears Seal of Vengeance), so
 *   spell_pal_seal_of_command_aura (PAL l.178–229) and the JotJ cleave (PAL l.996–1010) are not reached; the judgement script throws if
 *   a Seal of Command is held. A deviation from the guide's AoE part.
 * - Reckoning (spell_proc −20177): not in the premade.
 * - Divine Shield, Avenging Wrath, Hammer of Justice and the Hands [Fable, 5 Dec 2026, answer 7].
 * - Seal of Corruption (Horde), the T5 holy 2P 37188, Glyph of Divinity 54939, the T8 holy 4P 64895: not held; their branches throw.
 * - The trinkets' uses (S6a Task 11): Corroded Skeleton Key 50356's Hardened Skin 71586 (SCHOOL_ABSORB 6400, 10 s) and Sindragosa's Flawless
 *   Fang 50361's Aegis of Dalaran 71635 (MOD_RESISTANCE +239 to the magic schools, 10 s) are on-use item spells (item_template
 *   spelltrigger_1 0). The runner casts no item spell (no item cooldowns, no shared trinket category), and defensiveTable.ts `paladin` feeds
 *   the model Durgur too (no model numbers for them), so they are not in the defensive table: not in S6 [Fable, 5 Dec 2026, answer 9]. Their
 *   passive parts are the items' stats on the sheet.
 * Open points S6a adds:
 * - Vindication 26017 comes through its own proc (spell_proc −9452, PPM 3) and as Hand of Reckoning's precast aura (S l.9183–9202,
 *   l.3363–3376, cast.ts doTriggersOnSpellHit; Task 8). The precast's spell is chosen at the hit, not at the cast's prepare (l.4047): the
 *   same unless the caster's procs change between them.
 * - MELEE_SPECS holds paladin:tank from Task 4 (the seal's white swings in the lab), not S6c1 as the spec has it: it changes no fight,
 *   because only enabled bots swing (bots.ts) and Durgur has no rotation before S6c1.
 * - Righteous Defense's attackers in unit id order (AzerothCore's std::set by pointer) [I].
 * - Divine Sacrifice's group size is the players in a group (Group::GetMembersCount) [I]; its split onto the paladin of a magic school's
 *   damage (the partial resist on him, U l.2357) is not built: since S6c1 a rule in a fight whose module deals a magic school is refused
 *   at the build (divineSacrifice.ts). The models' side is built since S6c1 Task 9b (below).
 * - Glyph of the Wise 57954 lowers Seal of Wisdom's cost (its class mask), not the judgements' as the plan had it; Durgur uses no Seal of Wisdom.
 * - Blood Draining's script casts its heal twice under 35 % (I l.1234–1245, as written) [I]: open against Rising Gods.
 * - Improved Devotion Aura's talent hooks (PAL l.2117–2133) are the provider table's 63514 (S5a3); a runner paladin's own is S6c1's.
 * - A silence that lands on an add (Shield of the Templar's 63529) is an error, as Holy Wrath's stun (auras.ts applyAura).
 * - Sacred Shield's cooldown is world time, not steady_clock [Fable, 5 Dec 2026]; Divine Guardian's EFFECT1 makes it 7 s.
 * Open points S6c1 adds (docs/superpowers/plans/2026-12-06-prot-paladin-s6c1.md):
 * - `lastCast` (state.ts lastGcd) is our bookkeeping beside TriggerGlobalCooldown, not a server field; it lapses one GCD length after the
 *   GCD's end ("an empty GCD", Fable's answer 1).
 * - The rotation's `judgement` entry loads as Judgement of Wisdom's id and is swapped for the playbook's choice at enableCasters
 *   (rotation.ts withJudgement); the lab editor names it by Wisdom's spell whatever the playbook chooses.
 * - Divine Sacrifice on model members (Task 9b [Fable, 6 Dec 2026]): Divine Guardian's 70940 is the one runner MOD_DAMAGE_PERCENT_TAKEN aura
 *   the models' taken step reads (combat.ts takenModifier, by the hit's school); the split takes the model's damage after that step. Since
 *   S7a1 Task 2 [Fable, 6 Dec 2026, Q1] that is absorb.ts absorbDamage, the runner victims' function: the model's absorbs, then the split
 *   (CalcAbsorbResist's order); its resist part and mana shields stay unbuilt for models. A model hit's school is its
 *   module spell's record, a model's own hit the white swing's physical (combat.ts modelDamageSchool), checked at the build.
 * - The Divine Sacrifice rule's request comes before the caster's own decision of that ms (requestCast `first`), timed at his next
 *   decision: mod-playerbots' trigger priority ACTION_HIGH + 5 above the rotation's defaults. Asked after the decision, it waited for a
 *   moment the rotation had nothing to cast (16 s in the lab).
 * - Consecration and Holy Wrath carry mod-playerbots' melee gate as the rotation's targetInMeleeRange condition [Fable, 6 Dec 2026]
 *   (PaladinActions.h l.42, l.145–148; CastMeleeSpellAction::isUseful, GenericSpellActions.cpp l.251–258), not the guide's.
 *
 * Open points S6c2 adds (docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md):
 * - SPELL_ATTR5_IMPLIED_TARGETING (0x7ffc40, clientTargets.ts impliedTarget) is built for the client's press and range test only; Righteous
 *   Defense is the one kit spell with it. SpellCanTargetUnit's caller 0x803a50 (0x803b1f) is not traced: nothing of ours calls it.
 * - Righteous Defense with the boss selected: Wow.exe sends it at the boss's victim when that is a friend, and enters targeting mode when
 *   the boss attacks the paladin himself or nobody (clientInput.ts's head, S6c2 Task 1); the binary's, not the first spec text [Fable,
 *   6 Dec 2026, (a)]. The server's acceptance stays spell_pal_righteous_defense's.
 * - The human tank's accepted taunt at the boss moves run.mainTank to him (bots.ts, an auraHooks listener) [Fable, 6 Dec 2026, Q4]: when it
 *   lands, not when it is pressed, where a bot's taunt-at-stacks request moves it at the request.
 * - The bar's layout is ours (actionBar.ts ACTION_BARS), confirmed [Fable, 6 Dec 2026, (b)]; the judgement key is fixed at Judgement of
 *   Wisdom whatever the playbook's choice.
 * - The frames' counts (unitFrames.ts auraCount) are our reading of SMSG_AURA_UPDATE and FrameXML; the spec's self buffs held on the sheet
 *   (Righteous Fury, Seal of Vengeance; also Frost Presence and Tree of Life where loaded) are shown without time from the sheet, not as
 *   fight auras.
 * - Holy Wrath's TargetCreatureType 36 is left out of the client's range test, as 0x809610 never measures a unit for a spell whose mask
 *   takes none (clientTargets.ts rangeSpellOf); the creature types stay unfed for every other spell.
 *
 * Open points S7a1 and S7a2 add (docs/superpowers/plans/2026-12-06-disc-priest-s7a1.md and -s7a2.md; Stalorent stays on the model in
 * the fights until S7c1). S7a1's:
 * - Borrowed Time's 59891 is not consumed by an instant: AuraEffect::CheckEffectProc skips a proc spell without cast time for
 *   MOD_CASTING_SPEED_NOT_STACK (SAE l.1249–1253), against the spec's reading "an instant included". S7b saw it on the reference (paritypri-shields.json, the self segment): 11 Shoots
 *   after a PW:S took no 59891; each of its lives ended at its 6 s (about 5997 ms).
 * - Renewed Hope's crit part (rolls.ts classScriptCrit) reaches Greater Heal and Penance's heals by 57472's class mask, not Flash Heal.
 * - Rapture's roll_chance_i draws from the priest's own stream [I], as every roll here (the server has one generator).
 * - Prayer of Healing's party after its target in unit id order [I] (AzerothCore's is the grid's): it orders the crit rolls.
 * - Grace 47930 is single-target (SPELL_ATTR5_LIMIT_N): auras.ts removeSingleTargetAuras builds Unit::_AddAura's rule for every LIMIT_N
 *   aura of a runner caster (also Sacred Shield 53601, Focus Magic 54646; golden stayed identical).
 * - Not built, an error where reached: Reflective Shield (PRI l.722–731), Empowered Renew (PRI l.835–845), Rapture's rage and energy gains
 *   63653 and 63655 at a runner holder (cast.ts EffectEnergize builds mana and runic power), a CONTROL_VEHICLE aura.
 * - canCast does not ask whether the spell is in the caster's kit: one spellRunner decides for every runner caster, so a test's cast
 *   sequence reaches Valdris too (tests/priest-helpers.ts byPriest). A fight's deciders are per unit (rotations), so no fight is moved.
 * - The glyph's 56160 and Blessed Healing 70772 have no spell_bonus_data: 56160 takes its effect's BonusMultiplier (0), 70772 (class NONE)
 *   none (heal.ts healingDone, U l.9414–9452). S7b: every logged 56160 (raid 22, shields 52, cooldowns 3) and every 70772 tick equals
 *   the engine's (engine-pri-parity.test.ts (a), (b)).
 * S7a2's:
 * - Pain Suppression's link 44416 (MODIFY_THREAT_PERCENT −5 %) does nothing, as in AzerothCore: TryRefreshStackOrCreate builds no aura
 *   without a unit aura effect (SA l.242–282) [Fable, 6 Dec 2026, Q1]. S7b (paritypri-cooldowns.json, (t)): across 4 Pain Suppressions
 *   the warrior's threat on the NPCs never fell (8 checks), as AzerothCore's code has it. Still open against Rising Gods.
 * - Power Infusion on a model is held and inert (a model's output reads no haste, S5 question 3) [Fable, 6 Dec 2026, Q2]; the human's
 *   raid frames show hers since S7c2 (actionBar.ts ACTION_BARS raid list).
 * - Ties [I]: Prayer of Mending's jump among equal candidates by raid order; Divine Hymn's and Hymn of Hope's selections by unit id
 *   (AzerothCore's is the grid's). ImplicitTargetConditions is not exported: a shared selection compares target pair, radius and hook.
 * - Hymn of Hope: a model holds no mana, so it is never chosen [I] [Fable, 6 Dec 2026, Q4].
 * - Renewed Hope 63944 and Inspiration 15359 from a runner's procs write S5's cast list (hooks.ts provisionHooks) [Q6]; in a world
 *   without S5's raid buffs (a lab) they write nothing and are not cast (ours).
 * - A heal's and a HoT's effect value is computed with the original caster; AzerothCore's m_caster is the holder (PoM's 33110). No
 *   number differs today: the priest has no EFFECT or ALL_EFFECTS mod on 33110.
 * - Penance's cooldown is 7600 ms (12 000 × 0.8 Aspiration − 2000 the glyph: ApplySpellMod base × mul + flat, P l.10109–10112).
 * - SPELL_ATTR0_COOLDOWN_ON_EVENT is general (Inner Focus): Nature's Swiftness 17116 also starts its cooldown at its aura's removal.
 * - castable.ts targetFits: TARGET_UNIT_TARGET_ANY takes any unit (SI l.1884–1902); Death Coil 49895 stays enemy-only (its script).
 *
 * Open points S7b adds (docs/superpowers/plans/2026-12-07-disc-priest-s7b.md; the captures tests/fixtures/spells/paritypri-*.json):
 * - Fixed: Prayer of Healing 48072 (targets 21/37) is positive, as SpellInfo::_IsPositiveTarget lists only enemy targets (SI l.3274–3295):
 *   procs.ts isPositiveSpell takes 37, so its SpellLevel threat is forwarded (S l.5830–5832). The raid capture's threat updates showed it.
 * - Prayer of Healing also heals the members' pets on the reference (paritypri-raid.json: 10 hits); a run has no pets, so nothing differs.
 * - Rapture: the 500 ms window was not verified by one damage source (paritypri-shields.json's window segment: 62465 broke no shield),
 *   and no break fell in its 12 s cooldown; its gain was (24 breaks, 24 × 47755 at 2.5 %, 24 holder gains).
 * - Hymn of Hope's targets and its 3 % of the raised maximum are not verified: the bots' mana spread failed (paritypri-cooldowns.json).
 * - Focused Will 45242: 5 crits taken and 3 updates in paritypri-shields.json, 1 and 1 in paritypri-cures.json; n too small for a rate.
 * - Improved Flash Heal's crit part, inert as AzerothCore has it: flash50's 137 crits of 388 lie at z 1.72 of the engine's chance without
 *   it (coarse). Still open against Rising Gods.
 *
 * Open points S7c1 adds (docs/superpowers/plans/2026-12-07-disc-priest-s7c1.md; Stalorent on the runner, server/rotations/disc-priest.json):
 * - `shield` is PB's chooser inside the pool (healTarget.ts shieldTarget, PriestActions.cpp l.83–107); ties go to the later member
 *   (MinValueCalculator `>=`); charmed members are not skipped, and castability refuses them.
 * - `noTanks` leaves every role tank out, the off tank included (ours, accepted by Fable). A priest rule's target is a slot's first living
 *   member in raid order (the raid order ours), waiting while that member cannot be targeted, the next living one when it is dead
 *   [Fable, 6 Dec 2026, answer 2].
 * - "Weakened Soul down" reads only her own Weakened Soul (the `debuff` condition); another priest's is refused by castability. Revisit it
 *   when a second priest can be in a raid [Fable, 6 Dec 2026, answer 4].
 * - The `group` flag reads the target's subgroup within 100 yd (mod-playerbots' AoeHealValue, AoeHealValues.cpp l.32–36); that the slot's
 *   pool is not applied is ours [Fable, 6 Dec 2026, answer 5].
 * - The priest rules fire once per rule per attempt; a second moment is a second rule [Fable, 6 Dec 2026, answer 1].
 * - Mana-test runs in which she died early are "not verified" after her death [Fable, 6 Dec 2026, answer 3]. Deathwhisper 10H is open:
 *   she runs short of mana in all three seeds (tools/healer-mana.ts; docs/NIGHT-REPORT.md S7c1), with no retuning [Fable, 6 Dec 2026].
 * - The raid profile's binding-heal and flash-heal answer below 65 %, mod-playerbots' medium health tier (DiscPriestStrategy.cpp
 *   l.72–81, Playerbots.MediumHealth 65); the guide names no number [Fable, 6 Dec 2026]. Between 65 and 85 % only Penance and the shields
 *   answer, so she still stands idle with a member hurt (docs/NIGHT-REPORT.md S7c1, her time use); Renew stays off.
 * - S7c1b [Fable, 7 Dec 2026]: those two 65 % entries hold only while her mana is at least 61 % (rotation.ts manaAtLeast; mod-playerbots'
 *   HealerAutoSaveManaMultiplier saves at `uint8` mana ≤ 60, ConserveManaStrategy.cpp l.92–127, Playerbots.SaveManaThreshold 60); at or
 *   below it the 45 % entries (binding-heal-save-mana, flash-heal-save-mana) and the 25 % ones remain. Keeping them is ours: saving,
 *   mod-playerbots drops Flash Heal (LOW) on a non-tank at any health and keeps Binding Heal (MEDIUM) below 65 % (PriestActions.h l.74,
 *   l.86). The gate gives back Deathwhisper 25N seed 1 as at 45 % (she lives, the kill at 387.9 s) and 25N seed 7's mana (lowest margin
 *   184); Deathwhisper 10H still wipes in all three seeds, short of mana in each (docs/NIGHT-REPORT.md S7c1b).
 * - S7c1b, Hymn of Hope with nothing to her: the channel was cut by her own movement before its first 2 s tick (64901's
 *   ChannelInterruptFlags 0x7C2C hold AURA_INTERRUPT_FLAG_MOVE, as above), not a target fault: Deathwhisper 10H seed 42 by the module's
 *   reflex out of a fanatic's Dark Martyrdom 71236, 25N seed 1 (at 45 %) by the kite from a Vengeful Shade that held her. She was among
 *   the three lowest mana users both times. Since the channel guard [Fable, 7 Dec 2026] a walk, a kite and a Disengage wait for the bot's
 *   own channel and avoid-aoe cuts it, as mod-playerbots (channelGuard.ts CHANNEL_GUARD): the Deathwhisper 25N kite now waits, the 10H
 *   reflex out of Dark Martyrdom still cuts.
 * - Inner Focus can be spent by a higher entry between its cast and Divine Hymn (ours, as written).
 * - Deathwhisper 25N seed 42 still wipes after the charmed runners' stage: the charmed model druid's stand-in (spell 0, models.ts
 *   CHARMED_STRIKE × the charm's +200 %) kills three players with hits of 11–20k. Known wrong; the declared exception to the S7
 *   criterion "every boss that died before still dies" [Fable, 6 Dec 2026; coordinator, 7 Dec 2026] closes class by class as the
 *   remaining models become runners (docs/GAPS.md, witness seed 42).
 * - No pre-pull casts; no Shadowfiend 34433 (and its glyph 58228) until the pet unit exists (hunter S8a2).
 * - Moonkin Form's passive absorb 69366 (spell_dru_moonkin_form_passive, D l.764–795) is built for a shielded model moonkin: −1 (unlimited)
 *   with the stunned-only absorb (built 23 Dec 2026), as a PW:S on Yegos reads his passive absorbs.
 *
 * Open points S7c2 adds (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md; the human's Discipline Priest, the client's findings in
 * clientInput.ts's head):
 * - The refusal's SpellCastResult is named at the exclude-aura checks and by a script (its ScriptRefusal, or the result it declares for a
 *   plain word: castable.ts RefusalDetail); every other word keeps the HUD's mapping (actionBar.ts SERVER_ERROR), so a dead target still
 *   reads BAD_TARGETS where the server says SPELL_FAILED_TARGETS_DEAD (SI l.1807; the client refuses a dead target first, row (g)).
 * - Binding Heal has no self-cast (EXCLUDE_CASTER, Wow.exe 0x80bda9–0x80bdc8): with the boss, herself or nothing selected the client
 *   enters targeting mode. The S7 design differed; the binary wins [Fable, 6 Dec 2026].
 * - 0x72aaf0's test in IsUsableAction (aura type 262 SPELL_AURA_ABILITY_IGNORE_AURASTATE affecting the spell, 0x72ab4c) is read; the
 *   affect test inside 0x7283a0 is not traced (the priest holds no such aura).
 * - The raid frames' absorb number is ours (the 3.3.5a client receives none) [Fable, 6 Dec 2026, Q3]; the list is the spec's plus Pain
 *   Suppression and Power Infusion [Q4]; another priest's shield, Renew or Prayer of Mending is not shown (only Weakened Soul is any
 *   caster's).
 * - The bar's layout is the spec's list with Fable's change [Q2]: Dispel Magic and Abolish Disease keyed, Renew and Greater Heal clicked.
 * - An offensive Dispel Magic at a boss meets the raid's magic debuffs (Shadow Mastery 17800, Faerie Fire 770, Earth and Moon 60433: all
 *   negative, procs.ts POSITIVITY_CHECKED), so it is refused NOTHING_TO_DISPEL; the module auras still have Dispel 0.
 */
function checkKit(unit: Unit, kit: readonly number[]): void {
  // An item's own chance-on-hit spell (Player::CastItemCombatSpell P l.7476–7519) is not built: a runner wearing one is refused [S12a2 Q3,
  // Fable 6 Dec 2026]. The weapons' type-1 enchants are built (procs.ts castItemCombatSpell, S12a2 Task 5).
  const onHit = unit.sheet!.itemOnHitSpells;
  if (onHit.length) throw new Error(`${unit.name}: the items' chance-on-hit spells ${onHit.map((x) => `${x.spell} (slot ${x.slot})`).join(", ")} (ITEM_SPELLTRIGGER_CHANCE_ON_HIT, Player::CastItemCombatSpell P l.7476–7519) are not built`);
  const where = (what: string, run: () => void): void => {
    try { run(); } catch (error) { throw new Error(`${unit.name} (${unit.cls}:${unit.role}): ${what}: ${(error as Error).message}`); }
  };
  const player = unit.kind === "player";
  const named = (id: number): string => `${id} (${recordOf(id)?.name ?? "not exported"})`;
  // Every spell the caster can cast: whether it is cast triggered, and who casts it (for the error).
  // `object`: cast by a trap object (cast.ts castFromObject; checkObjectCastable), as are its triggers.
  const spells = new Map<number, { spell: SpellInfo; triggered: boolean; by: string; object?: true }>();
  const add = (id: number, triggered: boolean, by: string, object = false): void => {
    const known = spells.get(id);
    if (known) {
      if (!!known.object !== object) where(by, () => { throw new Error(`spell ${id} cast both by a trap object and by a unit is not built`); });
      known.triggered ||= triggered; return;
    }
    let spell!: SpellInfo;
    where(by, () => { spell = spellInfo(id); });
    spells.set(id, { spell, triggered, by, ...(object ? { object: true as const } : {}) });
    addScriptCasts("spell", id, `spell ${named(id)}`);
    // The spells its aura's specific mods cast (scripts/casts.ts SPECIFIC_MOD_CASTS: the Glyph of PW:S's 56160, SAU l.1549–1558).
    for (const cast of SPECIFIC_MOD_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s aura casts ${cast} (Aura::HandleAuraSpecificMods)`);
    for (const cast of HIT_CASTS[id] ?? []) add(cast, true, `spell ${named(id)} casts ${cast} at its hit (Spell::DoTriggersOnSpellHit)`);
    // The spells its aura's DUMMY handler casts (scripts/casts.ts DUMMY_CASTS: Kill Command's 34027, SAE l.5224–5243).
    for (const cast of DUMMY_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s aura casts ${cast} (AuraEffect::HandleAuraDummy)`);
    // The spells its PERIODIC_DUMMY's tick casts (scripts/casts.ts PERIODIC_DUMMY_CASTS: Explosive Shot's 53352, SAE l.5980–5986).
    for (const cast of PERIODIC_DUMMY_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s periodic dummy casts ${cast} (AuraEffect::HandlePeriodicDummyAuraTick)`);
    // The spells its damage effect casts (scripts/casts.ts SCHOOL_DMG_CASTS: Shadow Bite's Improved Felhunter 54425, SE l.445–458).
    for (const cast of SCHOOL_DMG_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s damage casts ${cast} (Spell::EffectSchoolDMG)`);
    // The spells its DUMMY effect casts (scripts/casts.ts EFFECT_DUMMY_CASTS: Hunger for Blood's 63848, SE l.769–776).
    for (const cast of EFFECT_DUMMY_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s dummy casts ${cast} (Spell::EffectDummy)`);
    // The spells its dispel casts on a success (scripts/casts.ts DISPEL_CASTS: Devour Magic's 19658, SE l.2822–2832).
    for (const cast of DISPEL_CASTS[id] ?? []) add(cast, true, `spell ${named(id)}'s dispel casts ${cast} (Spell::EffectDispel)`);
    for (const e of spell.effects) {
      // The spells an effect handler casts by id (scripts/casts.ts EFFECT_CASTS: EffectActivateRune's 47804, SE l.6161).
      for (const cast of EFFECT_CASTS[e.effect] ?? []) add(cast, true, `spell ${named(id)} effect ${e.i} casts ${cast} (its effect handler)`);
      // The spells an aura type's proc handler casts by id (scripts/casts.ts AURA_CASTS: aura 225's 41637 and 33110, SAE l.7044–7090).
      if (AURA_EFFECTS.has(e.effect)) for (const cast of AURA_CASTS[e.aura] ?? []) add(cast, true, `spell ${named(id)} effect ${e.i} casts ${cast} (its aura's proc handler)`);
      // A trap's object casts its spell (TARGET_DEST_CASTER_FRONT 47; traps.ts, cast.ts castFromObject; 17 Dec 2026).
      if (e.effect >= 104 && e.effect <= 107 && e.target === DEST_CASTER_FRONT) add(trapObjectOf(e.misc).spell, true, `spell ${named(id)} effect ${e.i}'s trap ${e.misc} casts ${trapObjectOf(e.misc).spell}`, true);
      if (!e.trigger) continue;
      // A trigger no store has (Empower Rune Weapon's 53258): EffectTriggerSpell logs and does nothing (SE l.931–937).
      if (isTriggerEffect(e) && isAbsentSpell(e.trigger)) continue;
      // A trap object's TRIGGER_SPELL is cast by the object too (EffectTriggerSpell's m_caster, SE l.974); a persistent area's periodic trigger
      // by the area's caster (HandlePeriodicTriggerSpellAuraTick SAE l.6252: Frost Trap Aura 13810's 18350).
      if (isTriggerEffect(e)) add(e.trigger, true, `spell ${named(id)} effect ${e.i} casts ${e.trigger}`, object);
      else if ((AURA_EFFECTS.has(e.effect) || e.effect === EFFECT.PERSISTENT_AREA_AURA) && e.aura === AURA.PERIODIC_TRIGGER_SPELL) add(e.trigger, true, `spell ${named(id)} effect ${e.i} casts ${e.trigger}`);
    }
  };
  // The spells a spell's or an aura's scripts declare they cast (a hook that casts another is an error at that cast).
  const addScriptCasts = (kind: "aura" | "spell", id: number, what: string): void => {
    for (const name of scriptNamesOf(id)) {
      let casts: readonly number[] = [];
      where(what, () => { casts = requireScript(kind, id, name).casts; });
      // A script's channel is cast not triggered (cast.ts castTriggered's channel, S7a2 Task 1: spell_pri_penance's 52988 and 53003, PRI
      // l.626–629): checked as a cast of the caster's own; a triggered channel stays an error at its cast (cast.ts checkTriggered).
      for (const cast of casts) { let channel = false; where(what, () => { channel = isChanneled(spellInfo(cast)); }); add(cast, !channel, `${what}'s script ${name} casts ${cast}`); }
    }
  };
  for (const id of kit) add(id, false, `kit spell ${id}`);
  // Spirit of Redemption's casts at the death (spiritOfRedemption.ts: Unit::Kill U l.13821, HandleShapeshiftBoosts SAE l.1454, l.1461,
  // HandleSpiritOfRedemption SAE l.1916–1917), checked as the kit's when the sheet holds the talent.
  if (unit.sheet!.auras.includes(SPIRIT_OF_REDEMPTION.talent))
    for (const id of [SPIRIT_OF_REDEMPTION.spell, ...SPIRIT_OF_REDEMPTION.form, SPIRIT_OF_REDEMPTION.immunity]) add(id, true, `Spirit of Redemption ${SPIRIT_OF_REDEMPTION.talent} casts ${named(id)}`);
  // The weapons' type-1 enchant spells, cast triggered by procs.ts castItemCombatSpell (P l.7521–7604; S12a2 Task 5). That cast keeps the
  // spell's own cooldowns (TRIGGERED_FULL_MASK & ~TRIGGERED_IGNORE_SPELL_AND_CATEGORY_CD, l.7602), which castTriggered ignores: one with a
  // cooldown is not built.
  for (const p of unit.sheet!.weaponEnchantProcs) {
    add(p.spell, true, `weapon enchant ${p.enchant}'s combat spell ${named(p.spell)} (Player::CastItemCombatSpell)`);
    const s = spells.get(p.spell)!.spell;
    if (s.cast.recovery || s.cast.categoryRecovery) where(`weapon enchant ${p.enchant}`, () => { throw new Error(`spell ${p.spell}'s cooldown on an item cast (P l.7602) is not built`); });
  }
  for (const id of unit.sheet!.auras) where(`aura ${named(id)}`, () => {
    for (const name of scriptNamesOf(id)) requireScript("aura", id, name, "aura");
    // A passive aura's periodic effect ticks only through its script's OnEffectPeriodic (passiveTimers): one without that
    // hook, or two such effects on one aura, is not built.
    const periodic = passivePeriodicEffects(id);
    if (periodic.length > 1) throw new Error(`the passive aura's ${periodic.length} periodic effects: more than one on a passive aura is not built`);
    for (const e of periodic) if (!COSMETIC_PASSIVE_TRIGGERS.has(id) && !scriptNamesOf(id).some((name) => auraScripts[name]?.effectPeriodic?.[e.i]))
      throw new Error(`its periodic effect ${e.i} (aura type ${e.aura}) has no script hook: a passive periodic aura is not built`);
  });

  const checked = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    const all = [...spells.values()];
    let onCaster = 0, onTarget = 0;
    for (const { spell, by } of all) where(by, () => {
      const flags = procFlagsOf(spell);
      onCaster |= flags.done;
      // A provision cast hits no unit (cast.ts launch: hooks.ts castProvisions), so its taken flags reach nobody.
      if (castProvisions.has(spell.id)) return;
      if (targetKind(spell) === "caster") onCaster |= flags.taken; else onTarget |= flags.taken;
    });
    const spellInfos = all.map((x) => x.spell);
    // Every player runner can land a killing blow: Unit::Kill's PROC_FLAG_KILL on the killer (U l.13760–13778, procs.ts procKill; S8a1
    // Task 11). The export's KILL auras are Spirit Tap 15336 (a model's sheet) and Rapid Killing 34949 (the hunter's).
    if (player) onCaster |= PROC.KILL;
    // A melee spec's white swings (stage S2a1, procs.ts procMelee): DONE_MELEE_AUTO_ATTACK with the hand's flag on the
    // caster, TAKEN_MELEE_AUTO_ATTACK and TAKEN_DAMAGE on the target.
    if (isMeleeSpec(unit.cls, unit.role)) {
      onCaster |= PROC.DONE_MELEE_AUTO_ATTACK | PROC.DONE_MAINHAND_ATTACK | (unit.sheet!.offHand ? PROC.DONE_OFFHAND_ATTACK : 0);
      onTarget |= PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE;
    }
    // The candidates: the sheet's passive auras on the caster, and each cast spell's aura on its holder.
    const candidates: { id: number; passive: boolean; holder: "caster" | "target"; holderIsPlayer: boolean }[] = unit.sheet!.auras.map((id) => ({ id, passive: true, holder: "caster", holderIsPlayer: player }));
    for (const { spell } of all) {
      // A provision cast's aura is held by nobody: its buff is the raid's received set (raidBuffs.ts).
      if (!spell.effects.some((e) => AURA_EFFECTS.has(e.effect)) || castProvisions.has(spell.id)) continue;
      const self = auraOnCaster(spell);
      // The target of a hostile aura is a creature in S1 (cast.ts checkCast throws for a player target).
      candidates.push({ id: spell.id, passive: false, holder: self ? "caster" : "target", holderIsPlayer: self && player });
    }
    for (const c of candidates) {
      const key = `${c.passive ? "p" : "h"}:${c.holder}:${c.id}`;
      if (checked.has(key)) continue;
      let entry: ProcEntry | undefined;
      where(`aura ${named(c.id)}`, () => { entry = procOf(c.id); });
      if (!entry || !canMeet(entry, c.holder === "caster" ? onCaster : onTarget, spellInfos)) continue;
      checked.add(key);
      grew = true;
      let triggers: number[] = [];
      where(`aura ${named(c.id)}, which can proc from the kit's casts`, () => { triggers = checkProcAura(c.id, c.passive, c.holderIsPlayer); });
      // A script built for some holders only (AuraScript checkHolder) asks about the caster holding it.
      if (c.holder === "caster") for (const n of scriptNamesOf(c.id)) where(`aura ${named(c.id)}`, () => auraScripts[n]?.checkHolder?.(unit));
      // A trigger that is an S5 provision (hooks.ts provisionHooks: Renewed Hope 63944, Inspiration 15359) is never cast: defaultProc
      // writes the raid buffs' cast list instead (S7a2 Task 13), so its castability is not asked.
      for (const t of triggers) if (!provisionHooks.has(t)) add(t, true, `aura ${named(c.id)} casts ${t}`);
      addScriptCasts("aura", c.id, `aura ${named(c.id)}`);
    }
  }
  for (const { spell, triggered, by, object } of spells.values()) where(by, () => (object ? checkObjectCastable(spell) : checkCastable(spell, triggered)));
}

/**
 * A bot's cast asked from outside the decider at `at` (bots.ts's class interrupts, defensives.ts; a client's goes through
 * spellQueue.ts serverCastRequest): Spell::prepare at that ms inside
 * the loop, after the unit's own decision of the same ms (REQUEST, our own order). Refused (castable.ts), it is dropped: AzerothCore
 * answers the client with SMSG_CAST_FAILED and logs nothing. It does not move the decider's wait: an off-GCD cast leaves readyAt
 * as it was; a GCD or a cast time it starts can only push it later.
 * `first` (S6c1): before the unit's own decision of the same ms (REQUEST_FIRST), as a mod-playerbots trigger whose action priority is
 * above the rotation's defaults takes the GCD first (Divine Sacrifice at ACTION_HIGH + 5, PB TankPaladinStrategy.cpp l.155–161; the
 * defaults at ACTION_NORMAL, l.68–76). Asked at the decider's next ask (CasterState.readyAt), a GCD spell then wins that GCD.
 */
export function requestCast(unit: Unit, intent: Intent, at: number, opts: { first?: boolean } = {}): void {
  const state = casterState(unit);
  if (!state) throw new Error(`${unit.name} asks to cast spell ${intent.spell} but is not a caster (enableCaster)`);
  state.requests.push({ kind: "cast", intent, at, origin: "bot", ...(opts.first ? { first: true as const } : {}) });
}

/** AURA_INTERRUPT_FLAG_MOVE (SpellDefines.h l.54). */
const AURA_INTERRUPT_MOVE = 0x8;
/** SPELL_ATTR1_ALLOW_WHILE_STEALTHED (SharedDefines.h l.412). */
const ALLOW_WHILE_STEALTHED = { ex: 1, bit: 0x00000020 };

/**
 * The last GCD cast for the rotation's `lastCast` (state.ts CasterState.lastGcd, S6c1): it lapses one GCD length after its GCD's end, at
 * `at + 2 × gcd` ("an empty GCD", Fable's answer 1). Our own bookkeeping beside TriggerGlobalCooldown; it changes nothing the server does.
 */
function rememberGcd(state: CasterState, spell: number, at: number, gcd: number): void {
  state.lastGcd = { spell, lapses: at + 2 * gcd };
}

/** Spell::prepare's start (S l.3564–3826) of a cast castable.ts planCast allows; false when it cannot begin. */
function startCast(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  if (isNextMeleeSpell(spellInfo(intent.spell))) return queueNextMelee(world, caster, state, intent, at);
  const plan = planCast(world, caster, intent, at);
  if (typeof plan === "string") return false;
  const { spell, target, ctx, cost, time, channel, dest } = plan;
  // Spell::prepare after its checks (S l.3775–3788): a spell that breaks stealth (SpellInfo::IsBreakingStealth SI l.1316–1319: no
  // SPELL_ATTR1_ALLOW_WHILE_STEALTHED) takes the caster's auras with AURA_INTERRUPT_FLAG_CAST and _SPELL_ATTACK (Feign Death 5384, S8a2 Task 14).
  if (!hasAttr(spell, ALLOW_WHILE_STEALTHED)) removeAurasWithInterruptFlags(world, caster, AURA_INTERRUPT.CAST | AURA_INTERRUPT.SPELL_ATTACK, at);
  if (time > 0 || channel) holdMeleeTimers(caster, state, spell, at);
  if (channel) {
    // In SPELL_STATE_PREPARING until its first spell update, 1 ms on (S l.3628, l.3817; the head of the file). A destination channel keeps its
    // point in the cast's targets (m_targets; Volley, S8a2 Task 13).
    if (dest) ctx.dest = { ...dest };
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + 1, cost, ctx, channel: "preparing" };
  } else if (time > 0) {
    // A destination spell keeps the point prepare took (InitExplicitTargets S l.810–822) in its targets to the cast's end (Flamestrike 42926).
    if (dest) ctx.dest = { ...dest };
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + time, cost, ctx };
    caster.cast = { spell: spell.id, until: at + time, target: target.id, started: at };
    emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: time });
  } else if (hasAttr(spell, ATTR.AUTO_REPEAT)) {
    // An auto-repeat spell is held, not cast (Spell::prepare S l.3655–3656, Spell::update S l.4588): autoRepeat.ts shoots (S8a1 Task 5).
    // Prepare's own CheckCast failure still holds it there (S l.3655 before the result is sent); the runner starts it only when planCast
    // allows [I].
    startAutoRepeat(state, spell.id, target.id, at);
  } else launch(world, caster, state, spell, target, at, cost, ctx, dest);
  // TriggerGlobalCooldown (S l.3821, l.9264–9305).
  const gcd = gcdOf(caster, spell, ctx);
  if (gcd) { state.gcd[spell.cast.gcdCategory] = at + gcd; rememberGcd(state, spell.id, at, gcd); }
  // A cast under way asks again at its end (runner's CAST_END).
  state.readyAt = channel ? at + 1 : time > 0 ? at + time : Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}

/**
 * Spell::prepare of a next-swing spell (S l.3564–3826): its CheckCast, where out of range does not stop it (l.3668–3675);
 * it waits in CURRENT_MELEE_SPELL (S l.8298–8308) with its cost computed now (m_powerCost, l.3647) and taken when it
 * swings (Spell::_cast's TakePower), with no cast bar and no cast time; the GCD as any spell (l.3821). A second one
 * replaces it (Unit::SetCurrentCastedSpell). A next-swing spell with a cast time is not built.
 */
function queueNextMelee(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const spell = spellInfo(intent.spell);
  if (spell.cast.castTime > 0) throw new Error(`spell ${spell.id}: a next-swing spell with a cast time is not built`);
  const plan = planCast(world, caster, intent, at);
  let ctx: CastContext, cost: number;
  if (plan === "range") { ctx = { spell: spell.id, applied: [], castTime: 0 }; cost = powerCostOf(caster, spell, ctx); }
  else if (typeof plan === "string") return false;
  else ({ ctx, cost } = plan);
  state.melee.next = { spell: spell.id, target: intent.target, cost, ctx };
  const gcd = gcdOf(caster, spell, ctx);
  if (gcd) { state.gcd[spell.cast.gcdCategory] = at + gcd; rememberGcd(state, spell.id, at, gcd); }
  state.readyAt = Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}


/** RATE_POWER_MANA (worldserver.conf Rate.Mana), 1 by default. */
const MANA_RATE = 1;

/**
 * Mana regeneration at every update (Player::RegenerateAll P l.1803–1852, called each Player::Update with
 * the time since the last, PlayerUpdates.cpp l.312–316; Player::Regenerate P l.1886–2026). Not every 2 s:
 * the 2,000 ms counter (P l.1835) gates health, rage and runic power only. Mana adds
 * UNIT_FIELD_POWER_REGEN_(INTERRUPTED_)FLAT_MODIFIER (per second, StatSystem.cpp l.939–971: the sheet's
 * mp5Casting and mp5Resting over 5; a held MOD_POWER_REGEN of POWER_MANA adds to both, l.954 with l.966–969, the sheet's passive ones
 * being in its mp5 already) × the rate × 0.001 × the elapsed ms (P l.1920–1930), the casting one
 * while IsUnderLastManaUseEffect: less than 5,000 ms since the last spend (U l.13330–13333). The fraction
 * carries over; nothing at full mana, and a fill to the top drops the fraction (P l.1985–2020).
 */
function regenerate(caster: Unit, state: CasterState, now: number): void {
  const elapsed = now - state.regenAt;
  state.regenAt = now;
  // Player::RegenerateAll regenerates energy, then mana (P l.1811–1813), whatever the active power: a druid's other one is kept beside it
  // (CasterState.kept, spells/power.ts), with its own fraction (Player::Regenerate's m_powerFraction[power], P l.1985–2020).
  for (const power of [POWER.ENERGY, POWER.MANA]) {
    const kept = state.powerType === power ? undefined : keptOf(state, power);
    if (state.powerType !== power && !kept) continue;
    const max = kept ? maxPowerOf(caster, power) : caster.maxPower ?? 0, current = kept ? kept.value : caster.power ?? 0;
    if (!max || current >= max) continue;
    const add = power === POWER.ENERGY ? energyAdd(caster, elapsed) : manaAdd(caster, state, now, elapsed);
    if (!(add > 0)) continue;
    const sum = f(add + (kept ? kept.fraction : state.regenFraction));
    const whole = Math.trunc(sum);
    const [value, fraction] = current + whole >= max ? [max, 0] : [current + whole, f(sum - whole)];
    if (kept) { kept.value = value; kept.fraction = fraction; } else { caster.power = value; state.regenFraction = fraction; }
  }
}

/** The mana regeneration's gain before the fraction (above): the sheet's mp5 by the five-second rule, the held modifiers, × 0.001 × the elapsed ms. */
function manaAdd(caster: Unit, state: CasterState, now: number, elapsed: number): number {
  const sheet = caster.sheet!;
  const casting = now - state.lastSpend < 5000;
  let mp5 = casting ? sheet.mp5Casting : sheet.mp5Resting;
  // A held MOD_MANA_REGEN_INTERRUPT (Spirit Tap 15271): GetTotalAuraModifier over every aura, at most 100, of the spirit part only
  // (SS l.962–967); without one the sheet's figure exactly.
  const heldInterrupt = casting && caster.auras.length ? heldSum(caster, AURA.MOD_MANA_REGEN_INTERRUPT) : 0;
  // A held MOD_POWER_REGEN_PERCENT of POWER_MANA (Holy Concentration 63725; the Holy Priest, 17 Dec 2026): GetTotalAuraMultiplierByMiscValue
  // on the spirit part (SS l.950–952), before the interrupt's share of it (l.962–967); the sheet's spirit part holds the passive ones.
  const heldPct = caster.auras.length ? heldProductF(caster, AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === POWER.MANA) : 1;
  if (heldInterrupt || heldPct !== 1) {
    const parts = sheet.manaRegenParts;
    if (!parts) throw new Error(`${caster.name}: a held MOD_MANA_REGEN_INTERRUPT or MOD_POWER_REGEN_PERCENT without the sheet's mana regeneration parts`);
    const spirit = parts.spirit * heldPct;
    const interrupt = casting ? Math.min(100, parts.interrupt + heldInterrupt) : 100;
    mp5 = (parts.flat + (spirit * interrupt) / 100) * 5;
  }
  // The runner's MOD_POWER_REGEN entries of POWER_MANA (GetTotalAuraModifierByMiscValue, StatSystem.cpp l.954); without one the figure
  // stays the sheet's exactly (every golden run).
  const held = caster.auras.length ? heldSum(caster, AURA.MOD_POWER_REGEN, (e) => e.misc === POWER.MANA) : 0;
  const perSecond = f((held ? f(mp5 + held) : mp5) / 5);
  return f(f(f(perSecond * MANA_RATE) * f(0.001)) * elapsed);
}

/** RATE_POWER_ENERGY (worldserver.conf Rate.Energy), 1 by default. */
const ENERGY_RATE = 1;

/**
 * Energy at every update (Player::Regenerate P l.1941–1950, the same fraction carry as mana's, l.1985–2020): per second
 * UNIT_FIELD_POWER_REGEN_FLAT_MODIFIER + 10, the field Player::UpdateEnergyRegen's (StatSystem.cpp l.973–981): 10 × the
 * MOD_POWER_REGEN_PERCENT of POWER_ENERGY (Adrenaline Rush), + MOD_POWER_REGEN of POWER_ENERGY over 5000 (as AzerothCore divides it), − 10;
 * × 0.001 × the elapsed ms × the rate, in float. Every aura counts here, the sheet's passive ones too (the sheet folds no energy).
 */
function energyAdd(caster: Unit, elapsed: number): number {
  let perSecond = f(f(10) * auraProductF(caster, AURA.MOD_POWER_REGEN_PERCENT, (e) => e.misc === POWER.ENERGY));
  perSecond = f(perSecond + f(auraSum(caster, AURA.MOD_POWER_REGEN, (e) => e.misc === POWER.ENERGY) / 5000));
  const field = f(perSecond - 10);
  const add = f(f(f(field + 10) * f(0.001)) * elapsed);
  return f(add * ENERGY_RATE);
}

/**
 * Kinds of due work, in their order within one millisecond (see the head of the file); a request after the unit's decision at that
 * ms, the spell queue's front after the requests (our own order: ProcessSpellQueue runs at the start of Player::Update, PU l.75,
 * the packets in the session's update before it). A bot's request `first` (requestCast) comes before the decision (S6c1: a
 * mod-playerbots trigger above the rotation's defaults).
 */
const AREA_MAP = 0, TICK = 1, EXPIRE = 2, CAST_END = 3, MISSILE = 4, QUEUE = 5, SWING = 6, POWER_TICK = 7, REQUEST_FIRST = 8, DECISION = 9, REQUEST = 10, SPELL_QUEUE = 11;
/** The work of a due offer (spellRunner's scan), by what it runs. */
const W_TICK = 0, W_EXPIRE = 1, W_MODEL_MISSILE = 2, W_CAST_END = 3, W_MISSILE = 4, W_AREA_MAP = 5, W_AREA_TICK = 6, W_AREA_END = 7, W_AREA_AURA_MAP = 8,
  W_QUEUE = 9, W_SWING = 10, W_AUTO_SHOT = 11, W_PASSIVE_TICK = 12, W_RUNIC_POWER = 13, W_RAGE = 14, W_FOCUS = 15, W_PET_MANA = 16, W_DECISION = 17,
  W_OFF_GCD = 18, W_REQUEST = 19, W_SPELL_QUEUE = 20, W_TRAP = 21, W_POLY_REGEN = 22, W_EXTRA_ATTACKS = 23;
/**
 * The spell ids of a caster's passive timers in their key order (Object.keys), kept per timer set: passiveTimers makes the set once at
 * enableCaster and nothing adds or removes a timer later (the scripts move a timer's `next` only).
 */
const tickIds = new WeakMap<object, readonly number[]>();
function passiveTickIds(ticks: CasterState["passiveTicks"]): readonly number[] {
  let ids = tickIds.get(ticks);
  if (!ids) tickIds.set(ticks, (ids = Object.keys(ticks).map(Number)));
  return ids;
}
/** An area's place in its caster's own order, after the auras it holds (seq is the aura's index there). */
const AREA_SEQ = 10_000;
/** More decisions than this for one unit at one millisecond means a decider that never waits. */
const MAX_DECISIONS_AT_ONCE = 16;
/** The most events the runner takes in one step before it names a runaway (a 25-player step holds a few hundred). */
const MAX_EVENTS_AT_ONCE = 100000;

/**
 * The combo trainer's advice at a client cast's exact ms (T2; scenario.ts injects advice.ts clientCastAdvice, so the runner imports no
 * advisor): null when the unit has none. Asked before the cast begins; the `clientCast` event carries it once the cast began.
 */
export type Advise = (world: World, unit: Unit, intent: Intent, at: number) => { advised: AdvisedCast; fit?: boolean } | null;

/**
 * The runner as a system: everything due up to world.time, in time order, at its exact ms; then mana.
 * advise (combo trainer T2): the advice that goes with a client's cast into the stream (clientCast).
 */
export function spellRunner(decide: Decider, offGcd?: Decider, advise?: Advise): System {
  return (world) => {
    // Leaving the fight clears every rune's grace (Player::AtExitCombat PU l.1571–1578).
    const fighting = world.combatStart !== null;
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      if (!state) continue;
      if (state.inCombat && !fighting && state.runes) exitCombat(state.runes, world.time);
      state.inCombat = fighting;
      // A potion's cooldown starts when the player leaves the combat, by its end or his death (items.ts startPotionCooldown).
      if (state.lastPotion !== undefined && (!fighting || !unit.alive)) startPotionCooldown(state, world.time);
      // Unit::UpdateReactives (U l.13015–13056, from Unit::Update l.636): REACTIVE_OVERPOWER's end clears a warrior's combo points
      // (l.13038–13043; procs.ts attackerReactives), at the step as the server's at its update.
      if (state.overpowerUntil !== undefined && state.overpowerUntil <= world.time) { delete state.overpowerUntil; if (unit.cls === "warrior") clearComboPoints(world, unit, world.time); }
    }
    // Moving cancels a cast under way (cast.ts cancelCast: Spell::cancel S l.3829–3911, no cost; a cast with a cast time
    // loses its GCD, a channel keeps it). The movement is seen in this step, so it counts from the step's start: no
    // cast under way then reaches its end. Death cancels through combat.ts kill, at the death's time.
    const since = world.time - world.step;
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      // A moving runner loses its auras with AURA_INTERRUPT_FLAG_MOVE (the movement handlers' RemoveAurasWithInterruptFlags; Feign Death 5384,
      // S8a2 Task 14), from the step's start as the cast's cancel below.
      if (state && unit.alive && isMoving(unit)) removeAurasWithInterruptFlags(world, unit, AURA_INTERRUPT.MOVE, since);
      const casting = state?.casting;
      if (!state || !casting) continue;
      if (!unit.alive) throw new Error(`${unit.name} is dead with spell ${casting.spell} under way: a death must go through combat.ts kill, which cancels the cast`);
      // A channel in PREPARING: moving does not cancel it (S l.4566–4575 needs a cast timer; U l.5271 the CASTING state).
      if (casting.channel === "preparing") continue;
      if (casting.channel === "casting") {
        const spell = spellInfo(casting.spell);
        const held = world.units[casting.target]?.auras.find((a) => a.spell === casting.spell && a.source === unit.id);
        // UpdateChanneledTargetList (S l.4620–4626, l.3475–3562): a channel whose aura went (dispelled, its holder dead) with
        // more than 300 ms left finishes at the spell's next update (cast.ts finishLostChannel), the step's start here.
        if (!held && casting.ends - since > 300) { finishLostChannel(world, unit, since); continue; }
        if (!isMoving(unit) || !(spell.cast.channelInterruptFlags & AURA_INTERRUPT_MOVE)) continue;
      // Spell::update cancels a moving caster's cast only for a player (S l.4566–4573: IsPlayer; the Mirror Image's Frostbolt, 17 Dec 2026).
      } else if (!isMoving(unit) || unit.kind !== "player") continue;
      cancelCast(world, unit, since);
    }

    let decisions = 0, decided = -1, decidedAt = -1;
    // A request begins as Spell::prepare without moving the decider's wait earlier (requestCast).
    const beginOf = (unit: Unit, state: CasterState): Begin => (intent, at) => {
      const wait = state.readyAt;
      if (!startCast(world, unit, state, intent, at)) return false;
      state.readyAt = Math.max(state.readyAt, wait);
      return true;
    };
    // A client's request (direct or from the spell queue) begins as any request; with the combo trainer's advise (T2) the advice at its
    // exact ms, asked before it begins, goes into the stream with it (clientCast), only for a cast that began.
    const clientBeginOf = (unit: Unit, state: CasterState): Begin => {
      const begin = beginOf(unit, state);
      return advise ? (intent, at) => {
        const advice = advise(world, unit, intent, at);
        if (!begin(intent, at)) return false;
        if (advice) emit(world, { e: "clientCast", unit: unit.id, at, spell: intent.spell, target: intent.target >= 0 ? intent.target : null, advised: advice.advised, ...(advice.fit !== undefined ? { fit: advice.fit } : {}) });
        return true;
      } : begin;
    };
    // Each round scans every unit's due work and runs the earliest (by time, then kind, then unit id, then the unit's own order; of two
    // equal keys the first offered). The scan keeps the best so far in these locals (`what` names its work, `on`, `ref`, `p`, `num` what
    // that work reads), so that no closure is made per offer (the engine-speed criterion, 13 Dec 2026); the work runs after the scan.
    let found = false, bAt = 0, bKind = 0, bUnit = 0, bSeq = 0, what = 0, num = 0;
    let on: Unit = null!, onState: CasterState = null!, ref: unknown = null, p: unknown = null;
    // The step's time: nothing the runner does moves the world's clock (world.ts step).
    const now = world.time;
    const offer = (at: number, kind: number, unit: number, seq: number): boolean => {
      if (at > now) return false;
      if (found) {
        // Keep the earlier: by time, then kind, then unit id, then the unit's own order.
        if (bAt !== at) { if (bAt < at) return false; }
        else if (bKind !== kind) { if (bKind < kind) return false; }
        else if (bUnit !== unit) { if (bUnit < unit) return false; }
        else if (bSeq <= seq) return false;
      }
      found = true; bAt = at; bKind = kind; bUnit = unit; bSeq = seq;
      return true;
    };
    // A periodic effect of a held aura, due at its next tick while the aura lasts and below its total ticks.
    const offerTick = (unit: Unit, held: Aura, timer: Periodic, seq: number): void => {
      if (!(timer.every > 0)) throw new Error(`aura ${held.spell} on ${unit.name}: a periodic interval of ${timer.every} ms would tick without end`);
      const more = held.until === Infinity || timer.total === undefined || (timer.tick ?? 0) < timer.total;
      if (timer.next <= held.until && more && offer(timer.next, TICK, unit.id, seq)) { what = W_TICK; on = unit; ref = held; p = timer; }
    };
    let events = 0;
    dueAuras.all = true;
    dueAuras.units.clear();
    for (;;) {
      found = false;
      const everyone = dueAuras.all, touched = dueAuras.units;
      dueAuras.all = false;
      for (const id of world.present) {
        const unit = world.units[id]!;
        // Each periodic effect on its own timer (AuraEffect::Update SAE l.926–954), effect by effect; no tick past the
        // total ticks unless the aura is permanent (l.935–938: `m_tickNumber + 1 > totalTicks` stops it).
        // The runner's auras go at their exact ms, after the last tick of that ms (U l.3780–3790; expireAuras
        // takes the others at the step's end). One pass offers both: a tick and an expiry differ in kind, so their order of offering
        // decides no tie.
        // After the step's first pass only where one is due or was touched (auraDue.ts).
        if (everyone || touched.has(unit)) {
          const auras = unit.auras, alive = unit.alive;
          let due = false;
          for (let seq = 0; seq < auras.length; seq++) {
            const held = auras[seq]!, timer = held.periodic;
            if (timer) {
              if (!(timer.every > 0) || timer.next <= now) { due = true; if (alive) offerTick(unit, held, timer, seq); }
              const also = held.periodicAlso;
              if (also) for (const q of also) if (!(q.every > 0) || q.next <= now) { due = true; if (alive) offerTick(unit, held, q, seq); }
            }
            if (held.until <= now && held.since !== undefined) { due = true; if (offer(held.until, EXPIRE, unit.id, seq)) { what = W_EXPIRE; on = unit; ref = held; } }
          }
          if (due) touched.add(unit); else touched.delete(unit);
        }
        const state = casterState(unit);
        if (!state) {
          // A model unit's missiles (state.ts missilesOf: Prayer of Mending's visual from a model holder, S7a2 Task 2), landed as a runner's.
          const own = unit.ai.missiles as Missile[] | undefined;
          if (own) for (let seq = 0; seq < own.length; seq++) if (offer(own[seq]!.lands, MISSILE, unit.id, seq)) { what = W_MODEL_MISSILE; on = unit; ref = own; num = seq; }
          continue;
        }
        const casting = state.casting;
        if (casting && offer(casting.ends, CAST_END, unit.id, 0)) { what = W_CAST_END; on = unit; onState = state; ref = casting; }
        for (let seq = 0; seq < state.missiles.length; seq++) if (offer(state.missiles[seq]!.lands, MISSILE, unit.id, seq)) { what = W_MISSILE; on = unit; onState = state; num = seq; }
        // The persistent area auras (area.ts), alive caster or dead (the area outlives its caster, area.ts head): the target
        // map, the ticks while the duration lasts and below the total (SAE l.928–938), the end at the duration's end
        // (DynamicObject::Update l.142–160, after that ms's map and tick).
        for (let seq = 0; seq < state.areas.length; seq++) {
          const area = state.areas[seq]!;
          if (offer(area.mapAt, AREA_MAP, unit.id, AREA_SEQ + seq)) { what = W_AREA_MAP; on = unit; ref = area; }
          if (area.next <= area.until && area.tick < area.total && offer(area.next, TICK, unit.id, AREA_SEQ + seq)) { what = W_AREA_TICK; on = unit; ref = area; }
          if (offer(area.until, EXPIRE, unit.id, AREA_SEQ + seq)) { what = W_AREA_END; on = unit; onState = state; ref = area; }
        }
        // The unit's own area auras (areaAura.ts): each target map at its exact ms while the owner lives (the first at enableCaster's
        // `at`, ApplyForTargets; then every 500 ms, SA l.832–835), after the persistent areas' maps.
        if (unit.alive) for (let seq = 0; seq < state.areaAuras.length; seq++) {
          if (offer(state.areaAuras[seq]!.mapAt, AREA_MAP, unit.id, 3 * AREA_SEQ + seq)) { what = W_AREA_AURA_MAP; on = unit; ref = state.areaAuras[seq]; }
        }
        // The unit's trap objects (traps.ts, 17 Dec 2026): each one's GameObject::Update at its `next`, a world step apart, alive owner or dead
        // (the object outlives its owner's death), after the area auras' maps.
        const objects = unit.objects;
        if (objects) for (let seq = 0; seq < objects.length; seq++) {
          const trap = objects[seq]!.trap;
          if (trap && offer(trap.next, AREA_MAP, unit.id, 4 * AREA_SEQ + seq)) { what = W_TRAP; on = unit; ref = objects[seq]; }
        }
        // The delayed casts (Unit::m_Events): each at its exact ms, triggered; a target gone from the world casts nothing.
        // AzerothCore runs an event at the first update of its owner whose clock has reached it (EventProcessor::Update
        // EventProcessor.cpp l.46), so up to one world tick late; the runner runs it at its exact ms.
        for (let seq = 0; seq < state.queue.length; seq++) if (offer(state.queue[seq]!.at, QUEUE, unit.id, seq)) { what = W_QUEUE; on = unit; onState = state; ref = state.queue[seq]; num = seq; }
        // The owed extra attacks (extraAttacks.ts): Unit::Update's (U l.568–587), which Player::Update runs (PU l.76) before its swing
        // (PU l.158–225): the swing kind, before the hands.
        const extra = extraAttacksDue(unit);
        if (extra !== null && offer(extra, SWING, unit.id, -1)) { what = W_EXTRA_ATTACKS; on = unit; onState = state; }
        // The swing (PU l.158–225) at its exact ms; the hand as the unit's own order (main 0, off 1).
        const due = swingDue(world, unit, state);
        if (due && offer(due.at, SWING, unit.id, due.hand)) { what = W_SWING; on = unit; onState = state; num = due.hand; }
        // The ranged timer's Auto Shot (autoRepeat.ts, U l.3822–3879) as the hand after the melee ones (seq 2); a cast's end at the same ms
        // comes first (CAST_END before SWING) [Q 7].
        const shot = autoShotDue(world, unit, state);
        if (shot !== null && offer(shot, SWING, unit.id, 2)) { what = W_AUTO_SHOT; on = unit; onState = state; }
        // The sheet's passive auras' periodic effects (passiveTimers): the script's OnEffectPeriodic at its exact ms, after the
        // unit's held auras' ticks (the AREA_SEQ offset past its areas).
        if (unit.alive) for (const key of passiveTickIds(state.passiveTicks)) {
          const timer = state.passiveTicks[key]!;
          if (offer(timer.next, TICK, unit.id, 2 * AREA_SEQ + key)) { what = W_PASSIVE_TICK; on = unit; p = timer; num = key; }
        }
        // A polymorphed player's health in the 2 s block (P l.1835–1840, before the rage and runic power; spells/polymorph.ts).
        if (state.polymorphed && unit.kind === "player" && unit.alive && isPolymorphed(unit) && state.polyRegenAt !== state.powerTickAt && offer(state.powerTickAt, POWER_TICK, unit.id, 0)) { what = W_POLY_REGEN; on = unit; onState = state; }
        // Runic power's 2 s tick (P l.1835–1848) at its exact ms.
        if (state.powerType === POWER.RUNIC_POWER && unit.alive && offer(state.powerTickAt, POWER_TICK, unit.id, 1)) { what = W_RUNIC_POWER; on = unit; onState = state; }
        // Rage's 2 s tick (P l.1835–1848: Regenerate(POWER_RAGE) at every 2 000 of m_regenTimerCount), as runic power's.
        if (state.powerType === POWER.RAGE && unit.alive && offer(state.powerTickAt, POWER_TICK, unit.id, 1)) { what = W_RAGE; on = unit; onState = state; }
        // A hunter pet's focus every PET_FOCUS_REGEN_INTERVAL 4 s (Pet::Update PET l.736–743) at its exact ms (S8a2 Task 6).
        if (state.powerType === POWER.FOCUS && unit.alive && offer(state.powerTickAt, POWER_TICK, unit.id, 0)) { what = W_FOCUS; on = unit; onState = state; }
        // A demon's mana every CREATURE_REGEN_INTERVAL 2 s (Creature::Update Creature.cpp l.908–936).
        if ((state.powerType === POWER.MANA || state.powerType === POWER.ENERGY) && unit.kind === "pet" && unit.alive && offer(state.powerTickAt, POWER_TICK, unit.id, 0)) { what = W_PET_MANA; on = unit; onState = state; }
        if (!casting && unit.alive && offer(state.readyAt, DECISION, unit.id, 0)) { what = W_DECISION; on = unit; onState = state; }
        // The off-GCD ask (Decision timing, head of the file): at a step's time before the decider's next ask, never earlier
        // than the step's own time (the runner's work of this step is past). A cast it starts does not move readyAt earlier.
        const offAt = Math.max(state.offGcdAt, now);
        if (offGcd && !casting && unit.alive && offAt < state.readyAt && offer(offAt, DECISION, unit.id, 1)) { what = W_OFF_GCD; on = unit; onState = state; }
        // The requests, each at its ms, in the order they came. A bot's (requestCast) refused is dropped (a dead unit's: canCast's
        // "dead"); a client's goes through AzerothCore's handlers (spellQueue.ts).
        for (let seq = 0; seq < state.requests.length; seq++) {
          const r = state.requests[seq]!;
          if (offer(r.at, r.kind === "cast" && r.first ? REQUEST_FIRST : REQUEST, unit.id, seq)) { what = W_REQUEST; on = unit; onState = state; ref = r; num = seq; }
        }
        // The spell queue's front at the first ms it can execute (ProcessSpellQueue, spellQueue.ts); a death clears it
        // (Player.cpp l.1092–1093).
        if (!unit.alive) state.spellQueue.length = 0;
        const front = state.spellQueue[0];
        if (front && offer(executableAt(state, spellInfo(front.spell), front.at), SPELL_QUEUE, unit.id, 0)) { what = W_SPELL_QUEUE; on = unit; onState = state; }
      }
      if (!found) break;
      const unit = on, state = onState, at = bAt;
      // A handler that leaves its own event due again would run without end inside one step (22 Dec 2026: a hang in Lady Deathwhisper's
      // 10H); no step holds this many events, so the runner names it instead.
      if (++events > MAX_EVENTS_AT_ONCE) throw new Error(`the runner's event ${what} of ${unit.name} at ${at} ms comes again without end (step ${now} ms)`);
      switch (what) {
        case W_TICK: {
          const held = ref as Aura, timer = p as Periodic;
          timer.next += timer.every;
          tick(world, world.units[held.source]!, unit, held, timer);
          break;
        }
        case W_EXPIRE: { const held = ref as Aura; removeAuraEntry(world, unit, held, "expire", held.until); break; }
        case W_MODEL_MISSILE: { const own = ref as Missile[], missile = own[num]!; own.splice(num, 1); land(world, unit, undefined, missile); break; }
        case W_CAST_END: {
          const casting = ref as NonNullable<CasterState["casting"]>;
          state.casting = null;
          unit.cast = null;
          // UNIT_STATE_CASTING ends: the swing may come again from the cast's end (PU l.158).
          state.melee.resume = Math.max(state.melee.resume, casting.ends);
          // The melee timers held under the cast run on (swing.ts holdMeleeTimers), unless the channel it prepared begins now.
          if (casting.channel !== "preparing") releaseMeleeTimers(state, casting.ends);
          const spell = spellInfo(casting.spell);
          const target = world.units[casting.target];
          if (casting.channel === "preparing") {
            // The spell's first update casts it (cast(true), S l.4578–4591): no CheckCast again; launch starts the channel.
            launch(world, unit, state, spell, target!, casting.ends, casting.cost, casting.ctx, casting.ctx.dest);
            break;
          }
          if (casting.channel === "casting") {
            // The channel's timer ran out (S l.4593–4615): Spell::finish(true) takes the cast's spell mods (S l.4713–4716).
            removeSpellMods(world, unit, casting.ctx, casting.ends);
            releaseRangedTimer(state, casting.ends);
            state.readyAt = Math.max(casting.ends, state.gcd[spell.cast.gcdCategory] ?? 0);
            break;
          }
          // CheckCast at the cast's end (S l.3990–4000): the target, the range with its tolerance and the minimum range (CheckRange S l.7413–7421),
          // the power (CheckPower by type), the items (CheckItems, S l.6245: a reagent spent during the cast, e.g. a Soul Shard by an instant
          // spell, fails it with SPELL_FAILED_REAGENTS). A destination spell (no unit target, castable.ts) checks its kept point's range, not
          // strictly (CheckRange S l.7377–7379, l.7433–7435), the power and the items.
          if (casting.ctx.dest) {
            if (unit.alive && destInRange(unit, spell, casting.ctx.dest, casting.ctx, false) && !lacksPower(unit, state, spell, casting.cost, casting.ends, casting.ctx) && checkItems(unit, spell, null) === null)
              launch(world, unit, state, spell, unit, casting.ends, casting.cost, casting.ctx, casting.ctx.dest);
          } else if (target && (isResurrection(spell) ? raisable(target) : target.alive) && targetFits(world, unit, spell, target) && inRange(unit, target, spell, false, casting.ctx) && !tooClose(unit, target, spell) && !lacksPower(unit, state, spell, casting.cost, casting.ends, casting.ctx) && checkItems(unit, spell, target) === null)
            launch(world, unit, state, spell, target, casting.ends, casting.cost, casting.ctx);
          state.readyAt = Math.max(casting.ends, state.gcd[spell.cast.gcdCategory] ?? 0);
          break;
        }
        case W_MISSILE: { const missile = state.missiles[num]!; state.missiles.splice(num, 1); land(world, unit, state, missile); break; }
        case W_AREA_MAP: { const area = ref as CasterState["areas"][number]; updateTargets(world, unit, area, area.mapAt); break; }
        case W_AREA_TICK: { const area = ref as CasterState["areas"][number]; tickArea(world, unit, area, area.next); break; }
        case W_AREA_END: removeArea(world, unit, state, ref as CasterState["areas"][number]); break;
        case W_TRAP: { const object = ref as NonNullable<Unit["objects"]>[number]; runTrap(world, unit, object, object.trap!.next); break; }
        case W_AREA_AURA_MAP: { const area = ref as CasterState["areaAuras"][number]; updateAreaTargets(world, unit, area, area.mapAt); break; }
        case W_QUEUE: {
          const item = ref as CasterState["queue"][number];
          state.queue.splice(num, 1);
          const target = world.units[item.target];
          if (!target) break;
          // An event that asks for an aura on its caster when it runs (state.ts Queued.ifHolds): none, nothing cast.
          if (item.ifHolds !== undefined && !unit.auras.some((a) => a.spell === item.ifHolds)) break;
          // AuraMunchingQueue::Execute (U l.15907–15917): the triggering aura entry, if it is no longer held, is forgotten.
          // castTriggered runs Spell::prepare's CheckCast (a dead caster with a triggering aura fails, S l.5877).
          let triggeredBy = item.triggeredBy, byAura: TriggerAura | undefined;
          if (item.trigger) {
            const holder = world.units[item.trigger.holder];
            const held = holder?.auras.find((a) => auraKey(holder.id, a) === item.trigger!.key);
            if (!held) triggeredBy = undefined;
            else byAura = { holder: holder!, held, effect: item.trigger.effect };
          }
          castTriggered(world, unit, target, item.spell, item.at, { ...(item.amounts ? { amounts: item.amounts } : {}), ...(triggeredBy !== undefined ? { triggeredBy } : {}), ...(byAura ? { byAura } : {}) });
          break;
        }
        case W_SWING: runSwing(world, unit, state, num as Hand, at); break;
        case W_EXTRA_ATTACKS: runExtraAttacks(world, unit, (victim) => extraAttackerStateUpdate(world, unit, victim, at)); break;
        case W_AUTO_SHOT: runAutoShot(world, unit, state, at); break;
        case W_PASSIVE_TICK: {
          const timer = p as CasterState["passiveTicks"][number], id = num;
          const tickAt = timer.next;
          timer.next += timer.every;
          for (const name of scriptNamesOf(id)) {
            const hook = auraScripts[name]?.effectPeriodic?.[timer.effect];
            if (hook) inScript(name, () => hook({ world, caster: unit, holder: unit, held: null, spell: id, i: timer.effect, at: tickAt }));
          }
          break;
        }
        case W_RUNIC_POWER: regenRunicPower(world, unit, state, state.powerTickAt); state.powerTickAt += 2000; break;
        case W_RAGE: regenRunicPower(world, unit, state, state.powerTickAt, POWER.RAGE); state.powerTickAt += 2000; break;
        // The rage and runic power ticks move the 2 s clock on at the same ms; any other power's clock moves here.
        case W_POLY_REGEN:
          regenPolymorphed(unit);
          if (state.powerType !== POWER.RAGE && state.powerType !== POWER.RUNIC_POWER) state.powerTickAt += 2000; else state.polyRegenAt = state.powerTickAt;
          break;
        case W_FOCUS: regenFocus(world, unit); state.powerTickAt += PET_FOCUS_REGEN_INTERVAL; break;
        case W_PET_MANA:
          if (state.powerType === POWER.ENERGY) regenPetEnergy(world, unit); else regenPetMana(world, unit, state, state.powerTickAt);
          state.powerTickAt += CREATURE_REGEN_INTERVAL; break;
        case W_DECISION: {
          const at = state.readyAt;
          if (decided === unit.id && decidedAt === at) { if (++decisions > MAX_DECISIONS_AT_ONCE) throw new Error(`${unit.name}'s decider casts without end at ${at} ms`); }
          else { decided = unit.id; decidedAt = at; decisions = 1; }
          const intent = decide(world, unit, at);
          // Waiting, or a cast that cannot begin: asked again at the next step's time.
          if (!intent || !startCast(world, unit, state, intent, at)) { state.readyAt = world.time + world.step; state.offGcdAt = Infinity; }
          // A cast: while its GCD runs, the off-GCD ask comes at the next step's time.
          else state.offGcdAt = world.time + world.step;
          // A pet's AI weighs its autocasts at each update, its GCD per spell (PetAI::UpdateAI PAI l.219–373, l.257: GlobalCooldownMgr by
          // StartRecoveryCategory; the wolf's Dash, Rabid, Call of the Wild and Furious Howl have none): asked again at the next step's time,
          // one autocast per update (petAI.ts petDecider).
          if (unit.kind === "pet") { state.readyAt = world.time + world.step; state.offGcdAt = Infinity; }
          break;
        }
        case W_OFF_GCD: {
          const offAt = at;
          state.offGcdAt = world.time + world.step;
          const intent = offGcd!(world, unit, offAt);
          if (!intent) break;
          const wait = state.readyAt;
          if (!startCast(world, unit, state, intent, offAt)) throw new Error(`${unit.name}: spell ${intent.spell}, chosen during the GCD at ${offAt}, did not begin`);
          state.readyAt = Math.max(state.readyAt, wait);
          break;
        }
        case W_REQUEST: {
          const r = ref as CasterState["requests"][number];
          state.requests.splice(num, 1);
          if (r.kind === "cancel") { handleCancelCast(world, unit, state, r.spell, r.at); break; }
          if (r.kind === "cancelAura") { handleCancelAura(world, unit, state, r.spell, r.at); break; }
          if (r.kind === "attack") { handleAttack(world, unit, r.target, r.at); break; }
          if (r.kind === "stop") { handleAttackStop(unit); break; }
          if (r.origin === "client") { handleCastRequest(world, unit, state, r.intent, r.at, clientBeginOf(unit, state)); break; }
          if (canCast(world, unit, r.intent, r.at) !== null) break;
          if (!beginOf(unit, state)(r.intent, r.at)) throw new Error(`${unit.name}: spell ${r.intent.spell} passed canCast at ${r.at} but did not begin`);
          break;
        }
        case W_SPELL_QUEUE: processSpellQueue(world, unit, state, at, clientBeginOf(unit, state)); break;
        default: throw new Error(`the runner's due work ${what} is not known`);
      }
    }

    // Regeneration counts time alive only (PlayerUpdates.cpp l.312–316): a dead caster's clock follows the
    // world, so it gains nothing for the time it lay dead.
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      if (!state) continue;
      if (unit.alive) { if ((state.powerType === POWER.MANA || state.powerType === POWER.ENERGY || state.kept) && unit.kind !== "pet") regenerate(unit, state, world.time); }
      else {
        // RegenerateAll runs only while alive (PU l.312–316): the 2 s clock and the cooling runes stand still.
        state.regenAt = world.time;
        state.powerTickAt += world.step;
        for (const p of Object.values(state.passiveTicks)) p.next += world.step;
        for (const r of state.runes?.runes ?? []) if (r.readyAt > world.time - world.step) r.readyAt += world.step;
      }
    }
  };
}
