// Player::PrepareCharmAISpells (Player.cpp l.15893–16004) as a pure function over records given by the caller, so that
// tools/character-data.ts (which has every Spell.dbc record) computes each premade's table and the engine reads the export
// (spells/data.ts charmRowOf). A leaf: no JSON import. The slots are PlayerCharmedAISpells (Player.h l.907–920).
//
// The server walks m_spells, a std::unordered_map (Player.h l.194), so its order is unspecified; ours walks the given list (the export
// gives ascending ids) and the urand ties take the coin the caller gives (the export: 0, the lowest id stays) [I] [Fable, 6 Dec 2026, Q3].
// charmAlternatives lists every spell the server could put in each slot under another order or urand outcome.
//
// Differences from the server's input, each marked where it is made (tools/character-data.ts):
// - CalculateSpellDamage's ApplyEffectModifiers (SpellInfo.cpp l.461) is not applied: the ranking is from the records alone [I]
//   [Fable, 7 Dec 2026, Q3: capture 1 decides];
// - the records are Spell.dbc's, before AzerothCore's SpellInfoCorrections and spell_dbc overrides [I].

/** A spell's fields PrepareCharmAISpells and ComputeIsStackableWithRanks read (Spell.dbc, DBCStructure.h l.1708–1769). */
export interface CharmRecord {
  id: number;
  /** SpellFamilyName (field 208). */
  family: number;
  /** Attributes (field 4) and AttributesEx1–7 (fields 5–11: index 0 is AttributesEx1). */
  attributes: number; attributesEx: readonly number[];
  /** Stances (field 12). */
  stances: number;
  /** CalcCastTime() without a caster (SpellInfo.cpp l.2778–2792): the SpellCastTimes base, + 500 for a ranged-slot spell that is not auto-repeat. */
  castTime: number;
  /** MaxLevel, BaseLevel, SpellLevel (fields 37–39); PowerType (field 41). */
  maxLevel: number; baseLevel: number; spellLevel: number; powerType: number;
  /** The three effects as Spell.dbc holds them (an empty one too): Effect (71–73), ApplyAuraName (95–97), BasePoints as stored (80–82),
   *  DieSides (74–76), RealPointsPerLevel (77–79, a float). */
  effects: readonly { i: number; effect: number; aura: number; basePoints: number; dieSides: number; perLevel: number }[];
}

/** PlayerCharmedAISpells (Player.h l.907–920), in its order. */
export interface CharmSlots { stun: number; rootOrFear: number; instant1: number; instant2: number; cast1: number; cast2: number; dot: number; charge: number; immunity: number; fastRun: number }
export type CharmSlot = keyof CharmSlots;
export const CHARM_SLOTS: readonly CharmSlot[] = ["stun", "rootOrFear", "instant1", "instant2", "cast1", "cast2", "dot", "charge", "immunity", "fastRun"];

export interface CharmLookup {
  record(id: number): CharmRecord;
  /** SpellMgr::GetNextSpellInChain: the next rank, undefined at the top or for a spell without a chain. */
  nextRank(id: number): number | undefined;
  /** SpellInfo::IsHighRankOf (SpellInfo.cpp l.3018–3027): `a` and `b` in one chain, `a` of the higher rank. */
  isHighRankOf(a: number, b: number): boolean;
}

/**
 * The premades whose charm table the export carries: every spec of SPECS, since each can be a runner and Deathwhisper's Dominate Mind takes
 * any player (17 Dec 2026: a charmed hunter and a charmed Balance Druid had none). The first five since 6 Dec 2026 [Fable].
 */
export const CHARM_PREMADES: readonly string[] = ["deathknight:tank", "mage:ranged", "druid:healer", "paladin:tank", "priest:healer",
  "hunter:hunter", "deathknight:melee", "rogue:melee", "warlock:ranged", "druid:ranged", "druid:melee", "druid:tank", "warrior:melee",
  "warrior:tank", "shaman:ranged", "shaman:healer", "shaman:melee", "paladin:melee", "paladin:healer", "priest:ranged",
  // 17 Dec 2026: the further specs (specs.ts specKey), each its premade's row.
  "mage:ranged:arcane",
  // 17 Dec 2026: the Survival Hunter.
  "hunter:hunter:survival",
  // The Arms Warrior (spec key, 17 Dec 2026).
  "warrior:melee:arms",
  "rogue:melee:assassination",
  "warrior:tank", "shaman:ranged", "shaman:healer", "shaman:melee", "paladin:melee", "paladin:healer", "priest:ranged", "warlock:ranged:destruction",
  "priest:healer:holy",

  // 17 Dec 2026, the further specs (specs.ts specKey): each long key's premade.
  "rogue:melee:subtlety",

  // 17 Dec 2026: the Beast Mastery Hunter.
  "hunter:hunter:beast-mastery",
  // 18 Dec 2026: the Unholy Death Knight.
  "deathknight:melee:unholy",
  // The Frost Mage (17 Dec 2026).
  "mage:ranged:frost",
  // 21 Dec 2026: the Demonology Warlock, in the 25-player raid (Deathwhisper 25H's Dominate Mind took him: "no charm table").
  "warlock:ranged:demonology"];

// SharedDefines.h.
const SPELL_ATTR0_USES_RANGED_SLOT = 0x2, SPELL_ATTR0_PASSIVE = 0x40;
const SPELL_ATTR1_FINISHING_MOVE_DAMAGE = 0x00100000, SPELL_ATTR1_FINISHING_MOVE_DURATION = 0x00400000;
const SPELL_ATTR2_AUTO_REPEAT = 0x20, SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED = 0x00080000;
const SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT = 0x00040000;
const SPELL_EFFECT_SCHOOL_DAMAGE = 2, SPELL_EFFECT_APPLY_AURA = 6, SPELL_EFFECT_APPLY_AREA_AURA_RAID = 65;
const AURA_PERIODIC_DAMAGE = 3, AURA_MOD_FEAR = 7, AURA_MOD_STUN = 12, AURA_MOD_ROOT = 26, AURA_MOD_INCREASE_SPEED = 31, AURA_MOD_SHAPESHIFT = 36, AURA_SCHOOL_IMMUNITY = 39;
const SPELLFAMILY_PALADIN = 10, SPELLFAMILY_DRUID = 7;
const POWER_MANA = 0, POWER_HEALTH = -2;

/** SpellInfo::CalcCastTime without a caster (SpellInfo.cpp l.2778–2792), from the SpellCastTimes base. */
export function charmCastTime(base: number, attributes: number, attributesEx2: number): number {
  const t = (attributes & SPELL_ATTR0_USES_RANGED_SLOT) && !(attributesEx2 & SPELL_ATTR2_AUTO_REPEAT) ? base + 500 : base;
  return t > 0 ? t : 0;
}

/** SpellInfo::NeedsComboPoints (SpellInfo.cpp l.1311–1314). */
const needsComboPoints = (r: CharmRecord): boolean => ((r.attributesEx[0] ?? 0) & (SPELL_ATTR1_FINISHING_MOVE_DAMAGE | SPELL_ATTR1_FINISHING_MOVE_DURATION)) !== 0;

/**
 * SpellEffectInfo::CalcValue with the charmed player as caster (WorldObject::CalculateSpellDamage O l.3378–3381 → SpellInfo.cpp
 * l.409–521): the level part (the caster's level clamped to MaxLevel / BaseLevel, minus max(BaseLevel, SpellLevel), × RealPointsPerLevel
 * as float, truncated to int32) and the die (0: none, 1: +1, else irand(1, DieSides) or irand(DieSides, 1)); no combo points; the
 * player branch's ApplyEffectModifiers left out [I] (above); a player is controlled by a player, so no creature scaling.
 */
export function charmSpellDamage(r: CharmRecord, i: number, level: number, roll: (min: number, max: number) => number): number {
  const e = r.effects.find((x) => x.i === i);
  if (!e) return 0;
  let base = e.basePoints;
  if (e.perLevel !== 0) {
    let lvl = level;
    if (lvl > r.maxLevel && r.maxLevel > 0) lvl = r.maxLevel;
    else if (lvl < r.baseLevel) lvl = r.baseLevel;
    lvl -= Math.max(r.baseLevel, r.spellLevel);
    base += Math.trunc(Math.fround(lvl * Math.fround(e.perLevel)));
  }
  if (e.dieSides === 1) base += 1;
  else if (e.dieSides !== 0) base += e.dieSides >= 1 ? roll(1, e.dieSides) : roll(e.dieSides, 1);
  return base | 0;
}

export interface CharmOptions {
  level: number;
  /** urand(0, 1) at the table's rank ties (l.15931, l.15943). */
  coin: () => 0 | 1;
  /** irand(min, max) of CalcValue's die (SpellInfo.cpp l.433–448). */
  roll: (min: number, max: number) => number;
}

/**
 * Player::PrepareCharmAISpells (P l.15893–16004) over `spells` in the given order (each one Active and in the active spec: the caller's
 * activeRanks), line by line:
 * - skip: no spell family, passive, combo points, a stance requirement without SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED (l.15909–15910);
 *   a cast time over 3 s (l.15912–15914);
 * - per effect, the first that matches (l.15916–15983): SCHOOL_DAMAGE → the instant pair (cast 0) or the high-damage pair (damage per
 *   second of cast), the better moving the old to slot 2 (l.15918–15948); SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT → charge; MOD_INCREASE_SPEED →
 *   fast run; SCHOOL_IMMUNITY → immunity; PERIODIC_DAMAGE with damage above periodic_damage (never raised: 0) → DoT; MOD_STUN → stun;
 *   MOD_ROOT or MOD_FEAR → root or fear;
 * - then each slot climbs its chain while the next rank is Active (l.15986–16003: HasActiveSpell, here "in `spells`").
 */
export function prepareCharmAISpells(spells: readonly number[], look: CharmLookup, opts: CharmOptions): CharmSlots {
  const slot = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  // uint32 damage_type[4]; the comparisons cast to int32 where the server does (l.15929, l.15941).
  const damage = [0, 0, 0, 0];
  const periodic = 0;
  const INSTANT = 2, INSTANT2 = 3, DOT = 6, CHARGE = 7, IMMUNITY = 8, FAST_RUN = 9, STUN = 0, ROOT_OR_FEAR = 1;
  for (const id of spells) {
    const r = look.record(id);
    if (!r.family || (r.attributes & SPELL_ATTR0_PASSIVE) || needsComboPoints(r) || (r.stances && !((r.attributesEx[1] ?? 0) & SPELL_ATTR2_ALLOW_WHILE_NOT_SHAPESHIFTED))) continue;
    // float cast = CalcCastTime() / 1000.0f (l.15912).
    const cast = Math.fround(r.castTime / 1000);
    if (cast > 3) continue;
    for (let i = 0; i < 3; i++) {
      const e = r.effects.find((x) => x.i === i) ?? { i, effect: 0, aura: 0, basePoints: 0, dieSides: 0, perLevel: 0 };
      if (e.effect === SPELL_EFFECT_SCHOOL_DAMAGE) {
        let dmg = charmSpellDamage(r, i, opts.level, opts.roll);
        let offset = 0;
        if (cast) { dmg = Math.trunc(Math.fround(Math.fround(dmg) / cast)) | 0; offset = 2; }
        if ((damage[offset]! | 0) < dmg) {
          const held = slot[INSTANT + offset]!;
          if (!held || !look.isHighRankOf(id, held) || opts.coin())
            if (damage[1 + offset]! >>> 0 < damage[offset]! >>> 0) { slot[INSTANT2 + offset] = held; damage[1 + offset] = damage[offset]!; }
          slot[INSTANT + offset] = id;
          damage[offset] = dmg >>> 0;
        } else if ((damage[1 + offset]! | 0) < dmg) {
          const held = slot[INSTANT + offset]!;
          // `continue` goes on with the next effect (l.15943–15944), not the next spell.
          if (held && look.isHighRankOf(held, id) && opts.coin()) continue;
          slot[INSTANT2 + offset] = id;
          damage[1 + offset] = dmg >>> 0;
        }
        break;
      } else if ((r.attributesEx[6] ?? 0) & SPELL_ATTR7_ATTACK_ON_CHARGE_TO_UNIT) { slot[CHARGE] = id; break; }
      else if (e.aura === AURA_MOD_INCREASE_SPEED) { slot[FAST_RUN] = id; break; }
      else if (e.aura === AURA_SCHOOL_IMMUNITY) { slot[IMMUNITY] = id; break; }
      else if (e.aura === AURA_PERIODIC_DAMAGE) { if (periodic < charmSpellDamage(r, i, opts.level, opts.roll)) { slot[DOT] = id; break; } }
      else if (e.aura === AURA_MOD_STUN) { slot[STUN] = id; break; }
      else if (e.aura === AURA_MOD_ROOT || e.aura === AURA_MOD_FEAR) { slot[ROOT_OR_FEAR] = id; break; }
    }
  }
  const active = new Set(spells);
  for (let s = 0; s < slot.length; s++) {
    if (!slot[s]) continue;
    for (let next = look.nextRank(slot[s]!); next !== undefined && active.has(next); next = look.nextRank(slot[s]!)) slot[s] = next;
  }
  return Object.fromEntries(CHARM_SLOTS.map((name, s) => [name, slot[s]!])) as unknown as CharmSlots;
}

/**
 * The Active spells of a player who knows `known` (every rank it learned): Player::_addSpell's Active rule (P l.3170–3205) keeps only the
 * highest known rank Active of a ranked spell that is not "stackable with ranks"; a stackable one keeps every rank Active.
 * SpellInfo::ComputeIsStackableWithRanks (SpellInfo.cpp l.1157–1188): not passive; PowerType mana or health; not a paladin
 * APPLY_AREA_AURA_RAID; not a druid APPLY_AURA MOD_SHAPESHIFT. (Its profession and riding tests concern spells of no class family, which
 * the table skips.) So a mana user's every learned rank is walked, a Death Knight's (runic power, runes) top rank only. Ascending ids.
 */
export function activeRanks(known: readonly number[], look: { chainOf(id: number): readonly number[] | undefined; record(id: number): CharmRecord }): number[] {
  const knownSet = new Set(known);
  const out = known.filter((id) => {
    const chain = look.chainOf(id);
    if (!chain || chain.length < 2 || stackableWithRanks(look.record(id))) return true;
    return !chain.slice(chain.indexOf(id) + 1).some((higher) => knownSet.has(higher));
  });
  return [...new Set(out)].sort((a, b) => a - b);
}

function stackableWithRanks(r: CharmRecord): boolean {
  if (r.attributes & SPELL_ATTR0_PASSIVE) return false;
  if (r.powerType !== POWER_MANA && r.powerType !== POWER_HEALTH) return false;
  for (const e of r.effects) {
    if (r.family === SPELLFAMILY_PALADIN && e.effect === SPELL_EFFECT_APPLY_AREA_AURA_RAID) return false;
    if (r.family === SPELLFAMILY_DRUID && e.effect === SPELL_EFFECT_APPLY_AURA && e.aura === AURA_MOD_SHAPESHIFT) return false;
  }
  return true;
}

/** mulberry32: the alternatives' seeded orders and coins (ours; any stream would do). */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Every spell the server could put in each slot under another order of m_spells or another urand outcome [I] [Fable, 6 Dec 2026, Q3]:
 * the union of the slots over the ascending order, the descending order and 4096 seeded Fisher–Yates orders (seed 1), each with coins
 * from the same stream and the die at its low end, its high end or a uniform roll in turn. A single-assignment slot keeps the last
 * matching spell in map order, so every spell that reaches its branch is an alternative; the shuffles reach each. Ascending ids.
 */
export function charmAlternatives(spells: readonly number[], look: CharmLookup, level: number, orders = 4096): Record<CharmSlot, number[]> {
  const sets = Object.fromEntries(CHARM_SLOTS.map((s) => [s, new Set<number>()])) as Record<CharmSlot, Set<number>>;
  const rnd = stream(1);
  const rolls: ((min: number, max: number) => number)[] = [(min) => min, (_min, max) => max, (min, max) => min + Math.floor(rnd() * (max - min + 1))];
  const add = (slots: CharmSlots) => { for (const s of CHARM_SLOTS) if (slots[s]) sets[s].add(slots[s]); };
  const ascending = [...spells].sort((a, b) => a - b);
  for (const order of [ascending, [...ascending].reverse()])
    for (const roll of rolls) for (const c of [0, 1] as const) add(prepareCharmAISpells(order, look, { level, coin: () => c, roll }));
  // Each spell last in the walk: a single-assignment slot it reaches is its own then.
  for (const id of ascending) {
    const order = [...ascending.filter((x) => x !== id), id];
    for (const roll of rolls.slice(0, 2)) for (const c of [0, 1] as const) add(prepareCharmAISpells(order, look, { level, coin: () => c, roll }));
  }
  for (let n = 0; n < orders; n++) {
    const order = [...ascending];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; }
    add(prepareCharmAISpells(order, look, { level, coin: () => (rnd() < 0.5 ? 0 : 1), roll: rolls[n % 3]! }));
  }
  return Object.fromEntries(CHARM_SLOTS.map((s) => [s, [...sets[s]].sort((a, b) => a - b)])) as Record<CharmSlot, number[]>;
}
