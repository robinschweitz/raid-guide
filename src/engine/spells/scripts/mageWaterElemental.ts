// The Frost Mage's Water Elemental (17 Dec 2026): Summon Water Elemental's script and the periodic recalculation of the mage pet scaling,
// from .pb-build/src/server/scripts/Spells/spell_mage.cpp (MAG), registered by their spell_script_names names into hooks.ts.
//
// With the Glyph of Eternal Water the elemental is a Pet: 31687's script casts 70908, whose SUMMON effect AzerothCore loads as
// SPELL_EFFECT_SUMMON_PET 56 ("treat it as pet", SpellInfoCorrections.cpp "SIC" l.1104–1109), so Spell::EffectSummonPet (SpellEffects.cpp
// "SE" l.3371–3470) makes it through Player::SummonPet (Player.cpp "P" l.9194–9310): creature 37994, a SUMMON_PET for a mage owner (Pet.cpp
// "PET" l.1093–1098), its stats and InitStatsForLevel auras specs.ts PET_KINDS waterElemental's, its unit pet.ts summonPet's. A training
// run starts with it out beside a Frost Mage runner (casters.ts enableCompanion; specs.ts SPECS "mage:ranged:frost").

import type { Unit, World } from "../../types.ts";
import { auraScripts, spellScripts, type PeriodicCall } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { holds } from "./common.ts";
import { MIRROR_IMAGE_SCALING, petKindOf, recalculateScaling } from "../../character/petSheet.ts";
import { PET_KINDS } from "../../character/specs.ts";
import { petOf, removePet, summonPet } from "../../pet.ts";
import { enablePet } from "../runner.ts";
import { applyIccBuffToPet } from "../../iccBuff.ts";
import { petAurasOf, recordOf, spellInfo } from "../data.ts";
import { casterState } from "../state.ts";
import { removeAuraEntry } from "../../combat.ts";
import { nearTeleport } from "../cast.ts";
import { emit } from "../../world.ts";

/** SPELL_MAGE_GLYPH_OF_ETERNAL_WATER 70937, SPELL_MAGE_SUMMON_WATER_ELEMENTAL_PERMANENT 70908, _TEMPORARY 70907 (MAG enum l.55–57). */
const GLYPH_OF_ETERNAL_WATER = 70937, SUMMON_PERMANENT = 70908, SUMMON_TEMPORARY = 70907;
/** SPELL_EFFECT_SUMMON_PET (SharedDefines.h), 70908's effect 0 after SIC l.1104–1109. */
const EFFECT_SUMMON_PET = 56;
/** SPELL_ATTR0_PASSIVE (SharedDefines.h l.376). */
const PASSIVE = 0x40;

/**
 * spell_mage_pet_scaling (MAG l.260–370; 35657–35660) beyond its amounts (character/petSheet.ts mirrorImageScaling, registered in
 * scripts/mage.ts): DoEffectCalcPeriodic of every effect (l.316–323, registered for EFFECT_ALL and SPELL_AURA_ANY, l.367) makes it tick every
 * 2 s on a Pet (IsPet: the glyphed Water Elemental) and nothing on a guardian (the Mirror Images: null, no timer); OnEffectPeriodic
 * (l.325–349, l.368) prevents the default and recalculates the amount from the owner: a changed stamina or intellect by ChangeAmount, the
 * health or mana kept and capped at the new maximum (refreshPetSheet), every other effect by RecalculateAmount. The effects share the
 * amplitude and the apply, so the runner's one timer per aura (runner.ts passiveTimers) recalculates them together, as hunterPet.ts's
 * scaling does. The registration is extended here, not replaced: mage.ts keeps its own.
 */
{
  const scaling = auraScripts["spell_mage_pet_scaling"];
  if (!scaling) throw new Error("spell_mage_pet_scaling: scripts/mage.ts registers it before scripts/mageWaterElemental.ts (scripts/index.ts order)");
  if (scaling.calcPeriodic || scaling.effectPeriodic) throw new Error("spell_mage_pet_scaling: its periodic hooks are registered twice");
  scaling.calcPeriodic = Object.fromEntries([0, 1, 2].map((i) => [i, (holder: Unit) => {
    if (holder.kind !== "pet") throw new Error(`${holder.name}: spell_mage_pet_scaling on a ${holder.kind} is not built`);
    return holder.ai.guardian !== undefined ? null : 2000;
  }]));
  scaling.effectPeriodic = Object.fromEntries([0, 1, 2].map((i) => [i, (c: PeriodicCall) => {
    if (!MIRROR_IMAGE_SCALING.has(c.spell)) throw new Error(`spell_mage_pet_scaling on spell ${c.spell}: not a mage pet scaling aura`);
    recalculateScaling(c.world, c.holder, c.spell);
    return "prevent" as const;
  }]));
}

/** The pet kind (specs.ts PET_KINDS) a SUMMON_PET spell makes: the one whose `summonSpell` it is and whose entry its effect names. */
function kindOfSummon(spell: number, entry: number): string {
  const kind = Object.entries(PET_KINDS).find(([, k]) => k.summonSpell === spell && k.levelStats === entry)?.[0];
  if (!kind) throw new Error(`spell ${spell}: its Pet ${entry} is no pet kind (specs.ts PET_KINDS summonSpell)`);
  return kind;
}

/**
 * Spell::EffectSummonPet (SE l.3371–3470) of a player's triggered summon spell (70908), its one effect, at its caster:
 * - an alive Pet of the same entry (OldSummon, l.3404–3437): NearTeleportTo the owner's GetClosePoint with the pet's object size (Object.cpp
 *   l.2832–2835, l.2759–2761, l.2722–2751: before the owner at his combat reach plus the pet's; its movement keeps on), full health and
 *   power, its spell cooldowns cleared, and every non-passive aura that is no pet aura (IsPetAura: the owner's spell_pet_auras, runner.ts
 *   castPetAuras) removed (CanBeSentToClient holds for every non-passive aura); nothing else;
 * - a Pet of another kind: RemovePet (l.3439–3442), then the new one;
 * - Player::SummonPet (P l.9194–9310): pet.ts summonPet (Pet::Create, InitStatsForLevel, full health and mana), the runner's pet state
 *   (enablePet: its mana and autocasts; Pet::CastPetAuras), Pet::AddToWorld's ICC zone buff (iccBuff.ts) — casters.ts enableCompanion's steps.
 *   [I] Its place is summonPet's (Pet::LoadPetFromDB PET l.279, a saved pet's: the glyphed elemental is saved PET_SAVE_AS_CURRENT at its first
 *   summon, P l.9292, and loaded so after), not EffectSummonPet's GetClosePoint(owner size) of a pet never saved.
 * The duration −1 (Spell.dbc) is a permanent Pet: no timer. The triggered cast itself is not a runner cast (no cast event, no procs: an
 * instant triggered spell without a target, its only effect this summon).
 */
function effectSummonPet(world: World, owner: Unit, spellId: number, at: number): Unit {
  const record = recordOf(spellId);
  const e = record?.effects.find((x) => x.i === 0);
  if (!record || !e || e.effect !== EFFECT_SUMMON_PET || record.effects.length !== 1) throw new Error(`spell ${spellId}: not a lone SUMMON_PET effect (SIC l.1104–1109; run node tools/character-data.ts)`);
  if (spellInfo(spellId).cast.duration !== -1) throw new Error(`spell ${spellId}: a Pet of a limited duration (Pet::SetDuration, P l.9301–9302) is not built`);
  const kind = kindOfSummon(spellId, e.misc);
  const old = petOf(world, owner);
  if (old && old.ai.petKind === kind) {
    const move = old.move;
    const reach = owner.combatReach + old.combatReach;
    nearTeleport(world, old, { x: owner.pos.x + Math.cos(owner.facing) * reach, y: owner.pos.y + Math.sin(owner.facing) * reach }, owner.z, old.facing);
    old.move = move;
    old.hp = old.maxHp;
    if (old.maxPower !== undefined && old.power !== old.maxPower) {
      old.power = old.maxPower;
      emit(world, { e: "powerUpdate", unit: old.id, power: casterState(old)!.powerType!, value: old.power });
    }
    casterState(old)!.cooldowns = {};
    const petAuras = new Set((owner.sheet?.auras ?? []).flatMap((id) => petAurasOf(id).map((r) => r.aura)));
    for (const aura of [...old.auras]) {
      if (((recordOf(aura.spell)?.attributes ?? 0) & PASSIVE) !== 0 || petAuras.has(aura.spell)) continue;
      removeAuraEntry(world, old, aura, "default", at);
    }
    return old;
  }
  if (old) removePet(world, owner, at);
  const pet = summonPet(world, owner, kind, at);
  enablePet(world, pet, at);
  applyIccBuffToPet(world, pet, at);
  return pet;
}

/**
 * spell_mage_summon_water_elemental (MAG l.920–965; Summon Water Elemental 31687): OnEffectHit of effect 0 (DUMMY, l.962):
 * - a dead pet of the caster unsummons (l.938–941: GetPetGUID's creature, not alive → UnSummon; pet.ts removePet);
 * - with the Glyph of Eternal Water (HasAura 70937) the caster casts 70908 at himself, triggered (l.944–945: effectSummonPet above); without
 *   it 70907, the 45 s guardian 510 (l.946–947): not built (an error; the frost premade holds the glyph);
 * - its pet (GetPetGUID, l.949–958), with a charm info and a player caster: m_CreatureSpellCooldowns cleared; ToggleCreatureAutocast and
 *   SetSpellAutocast of Waterbolt 31707 change nothing for the glyphed elemental, which knows 72898 (creature_template_spell; CharmInfo.cpp
 *   l.230–238 matches by id); CharmSpellInitialize is the client's pet bar.
 */
spellScripts["spell_mage_summon_water_elemental"] = {
  casts: SCRIPT_CASTS.spell_mage_summon_water_elemental,
  effectHit: {
    0: (world, caster, _spell, _value, at) => {
      if (caster.kind !== "player") throw new Error(`${caster.name}: Summon Water Elemental from a ${caster.kind} (Player::SummonPet) is not built`);
      const old = caster.pet === undefined ? undefined : world.units[caster.pet];
      if (old && !old.alive) removePet(world, caster, at);
      if (!holds(caster, GLYPH_OF_ETERNAL_WATER)) throw new Error(`${caster.name}: Summon Water Elemental without the Glyph of Eternal Water (${SUMMON_TEMPORARY}, the 45 s guardian 510, MAG l.946–947) is not built`);
      const pet = effectSummonPet(world, caster, SUMMON_PERMANENT, at);
      casterState(pet)!.cooldowns = {};
    },
  },
};

/**
 * spell_mage_glyph_of_eternal_water (MAG l.395–415; the glyph 70937): OnEffectRemove of effect 0 (DUMMY, AURA_EFFECT_HANDLE_REAL, l.411):
 * a player holder's Pet of entry NPC_WATER_ELEMENTAL_PERM 37994 is removed (Pet::Remove(PET_SAVE_NOT_IN_SLOT): pet.ts removePet). The engine's
 * remove hook is AfterEffectRemove (afterRemove): nothing runs between the two for a DUMMY aura. A glyph is a sheet aura, which no run
 * removes; the hook is there for the aura's check (runner.ts checkKit) and its rule. Registered here unless scripts/mage.ts has it already.
 */
const NPC_WATER_ELEMENTAL_PERM = 37994;
auraScripts["spell_mage_glyph_of_eternal_water"] ??= {
  casts: SCRIPT_CASTS.spell_mage_glyph_of_eternal_water,
  afterRemove: {
    0: (world, holder, _aura, _mode, at) => {
      if (holder.kind !== "player") return;
      const pet = petOf(world, holder);
      if (pet && petKindOf(pet).entry === NPC_WATER_ELEMENTAL_PERM) removePet(world, holder, at);
    },
  },
};
