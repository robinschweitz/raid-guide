// SPELL_EFFECT_SUMMON_PET 56 (17 Dec 2026): Spell::EffectSummonPet (SpellEffects.cpp "SE" l.3371–3483) and Player::SummonPet's new pet
// (Player.cpp "P" l.9194–9310), built for the Unholy Death Knight's Master of Ghouls: Raise Dead 46584's script casts 52150 (SUMMON_PET of
// the Risen Ghoul 26125 at TARGET_DEST_DEST 87 / TARGET_DEST_DEST_RANDOM 86) instead of the guardian 46585 when the caster holds 52143
// (spell_dk_raise_dead's GetGhoulSpellId, DK l.2172–2181; scripts/deathknight.ts). The pet unit is pet.ts's (specs.ts PET_KINDS `ghoul`),
// its sheet character/petSheet.ts's, its AI petAI.ts's: a Pet always gets PetAI (FactorySelector::SelectAI, CreatureAISelector.cpp
// l.78–80), never its template's script (npc_pet_dk_ghoul is the guardian's, ghouls.ts).
//
// What this builds, for a player caster (m_originalCaster) without a pet:
// - SelectSpellTargets' destination draws for 87/86 (SelectImplicitDestDestTargets S l.1818–1851: CalcDirectionAngle's rand_norm() and the
//   radius × rand_norm(), drawn for a radius of 0 too; guardians.ts destDestRandom), on the caster's stream [I]; EffectSummonPet reads no
//   destination;
// - the place: owner->GetClosePoint(x, y, z, owner->GetObjectSize()) (SE l.3443–3444; Object.cpp l.2832–2836 → GetNearPoint l.2759–2761 →
//   GetNearPoint2D l.2722–2752): his combat reach + 0 + his object size (his combat reach) from him at his orientation, open room [I];
// - Player::SummonPet's new pet (no stored pet to load, P l.9200–9227 [I: a first summon]): InitStatsForLevel (pet.ts summonPet's sheet),
//   SetMinion (U l.7604–7676: POWER_ENERGY for a pet ghoul, l.7662–7664; runner.ts enablePet), AddToMap with PetAI, InitPetCreateSpells
//   (PET l.2068–2076: the family's passives, the level-up spells, CastPetAuras: enablePet), Pet::AddToWorld's ICC zone buff (iccBuff.ts);
//   EffectSummonPet's SetHealth(GetMaxHealth()) (SE l.3473–3475: the sheet's full health);
// - the Risen Ghoul's part of InitStatsForLevel that is no passive (PET l.1435–1458; the passives are petSheet.ts RISEN_GHOUL_PET_AURAS):
//   SPELL_RISEN_GHOUL_SELF_STUN 47466 (4.5 s), and its energy: SetPower(POWER_ENERGY, GetMaxPower(POWER_ENERGY)) at l.1438 runs before any
//   maximum energy is set (Pet::Create only calls InitEntry, PET l.2337–2358; the first Guardian::UpdateMaxPower is UpdateAllStats at l.1464,
//   the type SetMinion's setPowerType, which fills nothing, U l.6846–6848), so the pet ghoul starts at 0 energy and regenerates 20 every 2 s.
//
// With a Pet of that entry out (19 Dec 2026): recallPet below.
//
// Not built (errors): a caster that is no player, a Pet of another entry (SE l.3444–3445), a SUMMON_PET without
// SPELL_ATTR1_DISMISS_PET_FIRST beside a Pet (CheckCast's SPELL_FAILED_ALREADY_HAVE_SUMMON, S l.6705–6708), a stored pet to load (Pet::LoadPetFromDB), another entry than a PETS kind's.

import type { Unit, World } from "./types.ts";
import { PETS, removePet, summonPet } from "./pet.ts";
import { petAurasOf, petDataOf, recordOf, spellInfo, type EffectData, type SpellInfo } from "./spells/data.ts";
import { summonHooks } from "./spells/summonData.ts";
import { enablePet } from "./spells/runner.ts";
import { applyIccBuffToPet } from "./iccBuff.ts";
import { applyAura } from "./spells/auras.ts";
import { checkCastable, nearTeleport } from "./spells/cast.ts";
import { casterState } from "./spells/state.ts";
import { removeAuraEntry } from "./combat.ts";
import { autocastSpellsOf } from "./petAI.ts";
import { next, unitRng } from "./rng.ts";

const f = Math.fround;
/** NPC_RISEN_GHOUL (PetDefines.h l.122); SPELL_RISEN_GHOUL_SELF_STUN 47466 (Pet.cpp's enum). */
const NPC_RISEN_GHOUL = 26125, RISEN_GHOUL_SELF_STUN = 47466;
/** SPELL_ATTR1_DISMISS_PET_FIRST (SharedDefines.h), SPELL_ATTR0_PASSIVE. */
const DISMISS_PET_FIRST = 0x1, PASSIVE = 0x40;
/** TARGET_DEST_DEST 87, TARGET_DEST_DEST_RANDOM 86 (SharedDefines.h). */
const DEST_DEST = 87, DEST_DEST_RANDOM = 86;

/** The PETS kind whose data is a SUMMON_PET of this creature entry. */
function kindOfEntry(spell: SpellInfo, entry: number): string {
  const kind = Object.keys(PETS).find((k) => { const d = petDataOf(PETS[k]!.data); return d.summon === true && d.entry === entry; });
  if (!kind) throw new Error(`spell ${spell.id}: a SUMMON_PET of creature ${entry} (no PETS kind, specs.ts PET_KINDS) is not built`);
  return kind;
}

summonHooks.checkPet = (spell: SpellInfo, e: EffectData): void => {
  if (e.target !== DEST_DEST || e.targetB !== DEST_DEST_RANDOM) throw new Error(`spell ${spell.id}: a SUMMON_PET at targets ${e.target}/${e.targetB} is not built`);
  const data = petDataOf(PETS[kindOfEntry(spell, e.misc)]!.data);
  for (const id of autocastSpellsOf(data)) {
    try { checkCastable(spellInfo(id), false); } catch (error) { throw new Error(`spell ${spell.id}: its pet ${e.misc}'s autocast ${id}: ${(error as Error).message}`); }
  }
};

/**
 * EffectSummonPet's OldSummon of the same entry, alive (SE l.3399–3441): it stands at GetClosePoint(owner, its object size) with its own
 * orientation (NearTeleportTo), at full health and power, its spell cooldowns cleared, and every aura of it goes that is neither passive nor one
 * of its owner's pet auras (Unit::IsPetAura U l.13423–13436) and that the client sees (CanBeSentToClient SA l.1210–1213: any that is not
 * passive); so the ICC zone buff, cast at its AddToWorld alone, goes too.
 */
function recallPet(world: World, owner: Unit, pet: Unit, place: { x: number; y: number }, at: number): void {
  nearTeleport(world, pet, place, owner.z, pet.facing);
  pet.hp = pet.maxHp;
  pet.power = pet.maxPower ?? 0;
  const state = casterState(pet);
  if (state) state.cooldowns = {};
  const entry = petDataOf(String(pet.ai.petKind)).entry ?? 0;
  const fromOwner = new Set((owner.sheet?.auras ?? []).flatMap((id) => petAurasOf(id).filter((r) => r.pet === entry || r.pet === 0).map((r) => r.aura)));
  for (const a of [...pet.auras]) if (pet.auras.includes(a) && !((recordOf(a.spell)?.attributes ?? 0) & PASSIVE) && !fromOwner.has(a.spell)) removeAuraEntry(world, pet, a, "default", at);
}

summonHooks.summonPet = (world: World, caster: Unit, spell: SpellInfo, e: EffectData, at: number): void => {
  if (caster.kind !== "player") throw new Error(`${caster.name}: a SUMMON_PET of a ${caster.kind} (SE l.3389–3400) is not built`);
  // SelectSpellTargets' 87/86 draws (the file's head).
  if (e.target !== DEST_DEST || e.targetB !== DEST_DEST_RANDOM || e.radius !== 0) throw new Error(`spell ${spell.id}: a SUMMON_PET at targets ${e.target}/${e.targetB} is not built`);
  const rng = unitRng(world, caster);
  next(rng); next(rng);
  // GetClosePoint(owner size): reach + size at his orientation.
  const dist = f(f(caster.combatReach) + f(caster.combatReach));
  const placeAt = (d: number) => ({ x: f(caster.pos.x + f(d * f(Math.cos(caster.facing)))), y: f(caster.pos.y + f(d * f(Math.sin(caster.facing)))) });
  const old = caster.pet === undefined ? undefined : world.units[caster.pet];
  if (old) {
    // CheckCast lets it pass: SPELL_ATTR1_DISMISS_PET_FIRST (S l.6698–6704); without it SPELL_FAILED_ALREADY_HAVE_SUMMON.
    if (!((spell.attributesEx?.[0] ?? 0) & DISMISS_PET_FIRST)) throw new Error(`spell ${spell.id}: a SUMMON_PET without SPELL_ATTR1_DISMISS_PET_FIRST beside a Pet (SPELL_FAILED_ALREADY_HAVE_SUMMON, S l.6705–6708) is not built`);
    if (petDataOf(String(old.ai.petKind)).entry !== e.misc) throw new Error(`spell ${spell.id}: a SUMMON_PET beside a Pet of another entry (RemovePet, SE l.3444–3445) is not built`);
    if (old.alive) { recallPet(world, caster, old, placeAt(f(f(caster.combatReach) + f(old.combatReach))), at); return; }
    // A dead Pet that is no hunter's is removed at its next Pet::Update (PET l.690–701), so a later cast finds none (SE l.3404–3405 in between).
    removePet(world, caster, at);
  }
  const place = placeAt(dist);
  const pet = summonPet(world, caster, kindOfEntry(spell, e.misc), at, place);
  enablePet(world, pet, at);
  // InitStatsForLevel's ghoul part (before AddToMap's Pet::AddToWorld): no energy, the self stun.
  if (e.misc === NPC_RISEN_GHOUL) {
    pet.power = 0;
    applyAura(world, pet, pet, spellInfo(RISEN_GHOUL_SELF_STUN), at, unitRng(world, pet));
  }
  applyIccBuffToPet(world, pet, at);
};
