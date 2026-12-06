// SpellInfo::LoadSpellSpecific (SI l.2080–2253) and the exclusivity tests IsAuraExclusiveBySpecificWith (SI l.1405–1445) and
// IsAuraExclusiveBySpecificPerCasterWith (SI l.1447–1466), for stage S5a1. A leaf (no JSON import): tools/character-data.ts classifies
// with it before characters.json exists.

/** SpellSpecificType (SpellInfo.h l.149–172). */
export const SPELL_SPECIFIC = {
  NORMAL: 0, SEAL: 1, AURA: 3, STING: 4, CURSE: 5, ASPECT: 6, TRACKER: 7, WARLOCK_ARMOR: 8, MAGE_ARMOR: 9, ELEMENTAL_SHIELD: 10,
  MAGE_POLYMORPH: 11, JUDGEMENT: 13, WARLOCK_CORRUPTION: 17, FOOD: 19, DRINK: 20, FOOD_AND_DRINK: 21, PRESENCE: 22, CHARM: 23, SCROLL: 24,
  MAGE_ARCANE_BRILLANCE: 25, PRIEST_DIVINE_SPIRIT: 26, HAND: 27,
} as const;

/**
 * What LoadSpellSpecific reads of a spell: its family and flags, Dispel, AuraInterruptFlags (absent: 0), AttributesEx1–7
 * (SPELL_ATTR1_NO_THREAT), its effects, and its first rank (the scrolls are named by it, SI l.2123–2133; a family-0 spell without
 * AURA_INTERRUPT_FLAG_NOT_SEATED and without it is an error).
 */
export interface SpecificInput {
  id: number; family: number; familyFlags: readonly number[]; dispel?: number; auraInterruptFlags?: number; attributesEx: readonly number[];
  effects: readonly { i: number; effect: number; aura: number }[];
  firstRank?: number;
}

const DISPEL_CURSE = 2, DISPEL_POISON = 4;                                   // SD l.1377, l.1379
const FAMILY = { GENERIC: 0, MAGE: 3, WARLOCK: 5, PRIEST: 6, HUNTER: 9, PALADIN: 10, SHAMAN: 11, DEATHKNIGHT: 15 } as const; // SD l.3784–3799
const ATTR1_NO_THREAT = 0x400;                                               // SD l.417
/** AURA_INTERRUPT_FLAG_NOT_SEATED (SpellDefines.h l.69). */
const AURA_INTERRUPT_NOT_SEATED = 0x00040000;
/** SpellEffectInfo::IsAura (SI l.363–366, l.378–407). */
const IS_AURA_EFFECT: ReadonlySet<number> = new Set([6, 27, 35, 65, 119, 128, 129, 143]);
/** SPELL_AURA_MOD_REGEN 84, OBS_MOD_HEALTH 20 (food); MOD_POWER_REGEN 85, OBS_MOD_POWER 21 (drink) (SAD). */
const FOOD_AURAS: ReadonlySet<number> = new Set([84, 20]);
const DRINK_AURAS: ReadonlySet<number> = new Set([85, 21]);
/** The scrolls' first ranks (SI l.2126–2131). */
const SCROLLS: ReadonlySet<number> = new Set([8118, 8099, 8112, 8096, 8115, 8091]);

/** LoadSpellSpecific (SI l.2080–2253). */
export function spellSpecificOf(s: SpecificInput): number {
  const [f0 = 0, f1 = 0, f2 = 0] = s.familyFlags;
  switch (s.family) {
    case FAMILY.GENERIC: {
      // SI l.2084–2117: with AURA_INTERRUPT_FLAG_NOT_SEATED the regen auras make food, drink or both (else nothing, NORMAL below).
      if (((s.auraInterruptFlags ?? 0) & AURA_INTERRUPT_NOT_SEATED) !== 0) {
        const auras = s.effects.filter((e) => IS_AURA_EFFECT.has(e.effect)).map((e) => e.aura);
        const food = auras.some((a) => FOOD_AURAS.has(a)), drink = auras.some((a) => DRINK_AURAS.has(a));
        if (food && drink) return SPELL_SPECIFIC.FOOD_AND_DRINK;
        if (food) return SPELL_SPECIFIC.FOOD;
        if (drink) return SPELL_SPECIFIC.DRINK;
        break;
      }
      // SI l.2119–2133: without it, the scrolls by first rank.
      if (s.firstRank === undefined) throw new Error(`spell ${s.id}: SpellSpecific of a family-0 spell needs its first rank (the scrolls, SI l.2123–2133)`);
      if (SCROLLS.has(s.firstRank)) return SPELL_SPECIFIC.SCROLL;
      break;
    }
    case FAMILY.MAGE:
      if (f0 & 0x12040000) return SPELL_SPECIFIC.MAGE_ARMOR;                                     // SI l.2140–2141
      if (f0 & 0x400) return SPELL_SPECIFIC.MAGE_ARCANE_BRILLANCE;                               // l.2144–2145
      if ((f0 & 0x1000000) && s.effects.find((e) => e.i === 0)?.aura === 5) return SPELL_SPECIFIC.MAGE_POLYMORPH; // l.2147–2148: MOD_CONFUSE
      break;
    case FAMILY.WARLOCK:
      if ((s.dispel ?? 0) === DISPEL_CURSE) return SPELL_SPECIFIC.CURSE;                         // l.2155–2156
      if ((f1 & 0x20000020) || (f2 & 0x10)) return SPELL_SPECIFIC.WARLOCK_ARMOR;                 // l.2159–2160
      if ((f1 & 0x10) || (f0 & 0x2)) return SPELL_SPECIFIC.WARLOCK_CORRUPTION;                   // l.2163–2164
      break;
    case FAMILY.PRIEST:
      if (f0 & 0x20) return SPELL_SPECIFIC.PRIEST_DIVINE_SPIRIT;                                 // l.2170–2171
      break;
    case FAMILY.HUNTER:
      if ((s.dispel ?? 0) === DISPEL_POISON) return SPELL_SPECIFIC.STING;                        // l.2178–2179
      // l.2182–2183: SpellFamilyFlags.HasFlag(0x00380000, 0x00440000, 0x00001010), any bit of the three words (Util.h l.459–462).
      if ((f0 & 0x00380000) || (f1 & 0x00440000) || (f2 & 0x00001010)) return SPELL_SPECIFIC.ASPECT;
      break;
    case FAMILY.PALADIN:
      if ((f1 & 0x26000C00) || (f0 & 0x0A000000)) return SPELL_SPECIFIC.SEAL;                    // l.2190–2192
      if (f0 & 0x00002190) return SPELL_SPECIFIC.HAND;                                           // l.2194–2195
      if (s.id === 20184 || s.id === 20185 || s.id === 20186) return SPELL_SPECIFIC.JUDGEMENT;   // l.2198–2199
      if (f2 & 0x20) return SPELL_SPECIFIC.AURA;                                                 // l.2202–2203
      if (s.id === 41459 || s.id === 41469) return SPELL_SPECIFIC.SEAL;                          // l.2206–2207
      break;
    case FAMILY.SHAMAN:
      // l.2213–2217: Lightning, Earth and Water Shield, and the T2 8-piece proc shield.
      if ((f1 & 0x420) || ((f0 & 0x400) && ((s.attributesEx[0] ?? 0) & ATTR1_NO_THREAT)) || s.id === 23552) return SPELL_SPECIFIC.ELEMENTAL_SHIELD;
      break;
    case FAMILY.DEATHKNIGHT:
      if (s.id === 48266 || s.id === 48263 || s.id === 48265) return SPELL_SPECIFIC.PRESENCE;     // l.2222–2223
      break;
  }
  // SI l.2226–2250: an APPLY_AURA of a charm or tracking aura.
  for (const e of s.effects) {
    if (e.effect !== 6) continue;
    if ([6, 128, 2, 177].includes(e.aura)) return SPELL_SPECIFIC.CHARM;  // MOD_CHARM, MOD_POSSESS_PET, MOD_POSSESS, AOE_CHARM
    if (e.aura === 44 && s.id === 30645) return SPELL_SPECIFIC.NORMAL;   // TRACK_CREATURES: Gas Cloud Tracking's workaround (l.2239–2241)
    if ([44, 45, 151].includes(e.aura)) return SPELL_SPECIFIC.TRACKER;  // TRACK_CREATURES, TRACK_RESOURCES, TRACK_STEALTHED
  }
  return SPELL_SPECIFIC.NORMAL;
}

/** IsAuraExclusiveBySpecificWith (SI l.1405–1445); its script hook (l.1444) has no handler in AzerothCore or mod-playerbots. */
export function exclusiveBySpecific(a: number, b: number): boolean {
  const S = SPELL_SPECIFIC;
  switch (a) {
    case S.TRACKER: case S.WARLOCK_ARMOR: case S.MAGE_ARMOR: case S.ELEMENTAL_SHIELD: case S.MAGE_POLYMORPH: case S.PRESENCE:
    case S.CHARM: case S.SCROLL: case S.MAGE_ARCANE_BRILLANCE: case S.PRIEST_DIVINE_SPIRIT:
      return a === b;
    case S.FOOD: return b === S.FOOD || b === S.FOOD_AND_DRINK;
    case S.DRINK: return b === S.DRINK || b === S.FOOD_AND_DRINK;
    case S.FOOD_AND_DRINK: return b === S.FOOD || b === S.DRINK || b === S.FOOD_AND_DRINK;
    default: return false;
  }
}

/** IsAuraExclusiveBySpecificPerCasterWith (SI l.1447–1466). */
export function exclusiveBySpecificPerCaster(a: number, b: number): boolean {
  const S = SPELL_SPECIFIC;
  return ([S.SEAL, S.HAND, S.AURA, S.STING, S.CURSE, S.ASPECT, S.JUDGEMENT, S.WARLOCK_CORRUPTION] as number[]).includes(a) && a === b;
}
