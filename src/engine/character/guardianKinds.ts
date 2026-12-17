// The guardians the kits summon (17 Dec 2026), by creature entry: the parts of Guardian::InitStatsForLevel (Pet.cpp "PET" below,
// l.1069–1470) that depend on the entry, as data both tools/character-data.ts (which exports the auras' records) and src/engine/guardians.ts
// (which builds the unit) read. No engine import: the tool reads this before characters.json exists.
//
// For every guardian of a player (not IsPet, not a hunter's): SetMeleeDamageSchool(dmgschool) (PET l.1124–1127), armour level × 50 as
// UNIT_MOD_ARMOR's BASE_VALUE (l.1129), its template's BaseAttackTime when ≥ 1000 ms, else 2000 (l.1131–1137), health, mana, armour and
// the create stats from pet_levelstats of its own entry (l.1146–1177; `creature_ID` is the entry, l.1117), else from its class's
// creature_classlevelstats (l.1178–1197). Then the default branch of `switch (petType)` (l.1222–1428: a guardian's petType stays
// MAX_PET_TYPE, l.1086–1110) by entry: the weapon damage and the auras it adds (AddAura on itself).

/** The guardian entries (PetDefines.h l.104–123). */
export const NPC_SHADOWFIEND = 19668, NPC_TREANT = 1964, NPC_FERAL_SPIRIT = 29264, NPC_MIRROR_IMAGE = 31216, NPC_ARMY_OF_THE_DEAD = 24207,
  NPC_RISEN_GHOUL = 26125, NPC_EBON_GARGOYLE = 27829;

/**
 * A guardian entry's own part of InitStatsForLevel:
 * - `damage`: SetBaseWeaponDamage's minimum and maximum: `level × mul ∓ level` (the Treant, the Shadowfiend: l.1312–1313, l.1328–1329;
 *   the Feral Spirit ×4: l.1341–1342), `level ∓ level / 4` (`quarter`: the Army of the Dead's ghoul, l.1409–1410), `selectLevel` (the entry
 *   sets none, and the creature's own damage from Creature::SelectLevel stays: Creature.cpp l.1511–1566, at its template's level, BaseDamage
 *   [exp] and × 1.5, CreatureData.h l.332–335; the Risen Ghoul 26125), or none (not built: a melee swing of such a guardian is an error);
 * - `auras`: the AddAura list in its order (PetDefines.h l.135–203 names them);
 * - `orcCast`: a spell the guardian casts at itself, triggered, when its owner is an orc (the Feral Spirit's SPELL_ORC_RACIAL_COMMAND_SHAMAN
 *   65223, l.1352–1355);
 * - `key`: our name for it.
 * The !pInfo SetCreateHealth / SetCreateMana of the Treant (l.1310–1311) and the Mirror Image (l.1361–1365) change only the create values,
 * which Guardian::UpdateMaxHealth and UpdateMaxPower(POWER_MANA) do not read ("Do NOT add base health TWICE", SS l.1275–1276, l.1307–1308):
 * their BASE_VALUE was set from the class stats before (l.1188–1191), so they are left out.
 */
export interface GuardianKind {
  key: string; damage: { mul: number } | "quarter" | "selectLevel" | null; auras: readonly number[]; orcCast?: number;
  /**
   * Unit::SetMinion's power type (U l.7663–7665: POWER_ENERGY for IsPetGhoul, 26125 and 30230, and for 24207; TemporarySummon.h l.95), set
   * in Minion::InitStats before InitStatsForLevel (TS l.364–375, l.433–441): its maximum GetCreatePowers(POWER_ENERGY) 100 (U l.12198) ×
   * ModMana (setPowerType U l.6828–6848; Guardian::UpdateMaxPower SS l.1285–1317 adds nothing to it); `full`: InitStatsForLevel's
   * SetPower(POWER_ENERGY, max) (the Risen Ghoul's "100% energy after summon", PET l.1437–1438), else none (0: SetMaxPower fills nothing).
   */
  energy?: { full: boolean };
}

/**
 * SPELL_PET_AVOIDANCE 32233, SPELL_HUNTER_PET_SCALING_04 61017, the scaling auras of each (PetDefines.h l.135–203).
 */
export const GUARDIAN_KINDS: Readonly<Record<number, GuardianKind>> = {
  // case NPC_SHADOWFIEND (PET l.1325–1337).
  [NPC_SHADOWFIEND]: { key: "shadowfiend", damage: { mul: 2.5 }, auras: [32233, 61017, 35661, 35662, 35663, 35664] },
  // case NPC_TREANT (PET l.1307–1324).
  [NPC_TREANT]: { key: "treant", damage: { mul: 2.5 }, auras: [32233, 61017, 35669, 35670, 35671, 35672] },
  // case NPC_FERAL_SPIRIT (PET l.1338–1356).
  [NPC_FERAL_SPIRIT]: { key: "feral-spirit", damage: { mul: 4 }, auras: [32233, 58877, 61017, 35674, 35675, 35676], orcCast: 65223 },
  // case NPC_MIRROR_IMAGE (PET l.1357–1373).
  [NPC_MIRROR_IMAGE]: { key: "mirror-image", damage: null, auras: [32233, 61017, 35657, 35658, 35659, 35660] },
  // case NPC_ARMY_OF_THE_DEAD (PET l.1402–1412).
  [NPC_ARMY_OF_THE_DEAD]: { key: "army-ghoul", damage: "quarter", auras: [49040, 51996, 61697, 65220, 67561], energy: { full: false } },
  // NPC_RISEN_GHOUL as a guardian (Raise Dead 46585 without Master of Ghouls): no case of the default branch sets its weapon (SelectLevel's
  // stays); after the switch (PET l.1435–1458): SPELL_ORC_RACIAL_COMMAND_DK 65221, SPELL_RISEN_GHOUL_SELF_STUN 47466, SPELL_NIGHT_OF_THE_DEAD_
  // AVOIDANCE 62137 (its amount from the owner's Night of the Dead: guardians.ts), for a non-Pet SPELL_DK_PET_SCALING_01–03 54566, 51996,
  // 61697, then SPELL_PET_SCALING_MASTER_03 67557 and _06 67561; 100 % energy (l.1437–1438).
  [NPC_RISEN_GHOUL]: { key: "risen-ghoul", damage: "selectLevel", auras: [65221, 47466, 62137, 54566, 51996, 61697, 67557, 67561], energy: { full: true } },
  // case NPC_EBON_GARGOYLE (PET l.1374–1389): no weapon (its script never swings: gargoyle.ts, npc_pet_dk_ebon_gargoyle has no
  // DoMeleeAttackIfReady and attacks with AttackStartCaster, pet_dk.cpp l.135–141); SPELL_SUMMON_HEAL 36492 (serverside, PetDefines.h l.202),
  // SPELL_DK_PET_SCALING_01–03 54566, 51996, 61697, SPELL_NIGHT_OF_THE_DEAD_AVOIDANCE 62137 (its amount: gargoyle.ts), SPELL_ORC_RACIAL_COMMAND_DK
  // 65221, SPELL_PET_SCALING_MASTER_03 67557 and _06 67561. Its !pInfo SetCreateMana / SetCreateHealth (l.1376–1380) are create values only.
  [NPC_EBON_GARGOYLE]: { key: "ebon-gargoyle", damage: null, auras: [36492, 54566, 51996, 61697, 62137, 65221, 67557, 67561] },
};

/** The guardian kind of an entry; another entry is not built (an error naming it). */
export function guardianKindOf(entry: number): GuardianKind {
  const kind = GUARDIAN_KINDS[entry];
  if (!kind) throw new Error(`guardian ${entry}: its part of Guardian::InitStatsForLevel (Pet.cpp l.1222–1428) is not built (character/guardianKinds.ts)`);
  return kind;
}
