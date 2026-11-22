// The tanks' defensive cooldowns as data, by class, in the order a bot uses them (shorter cooldown
// first). Durations, cooldowns and effects from Spell.dbc (tools/spell-dump.ts); where a script casts
// another aura, its file and lines. Plain data with no imports, so combat.ts can read the effects.

export interface Defensive {
  /** The spell cast. */
  spell: number;
  /** The aura it leaves when that is another spell (a script's triggered spell); else the spell's own. */
  aura?: number;
  duration: number;
  cooldown: number;
  /** Damage taken, in percent (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN: −30 is 30 % less). */
  taken?: number;
  /** Healing taken, in percent (SPELL_AURA_MOD_HEALING_PCT). */
  healing?: number;
  /** Maximum health it gives while it lasts, in percent of the maximum (SPELL_AURA_MOD_INCREASE_HEALTH). */
  health?: number;
}

export const DEFENSIVES: Readonly<Record<string, readonly Defensive[]>> = {
  deathknight: [
    // Vampiric Blood 55233: 10 s, 1 min; +15 % maximum health (aura 34, spell_dk.cpp l.2350–2357:
    // CountPctFromMaxHealth), +35 % healing taken (aura 118).
    { spell: 55233, duration: 10000, cooldown: 60000, health: 15, healing: 35 },
    // Icebound Fortitude 48792: 12 s, 2 min; −30 % damage taken (aura 87).
    { spell: 48792, duration: 12000, cooldown: 120000, taken: -30 },
  ],
  // Divine Protection 498: 12 s, 3 min; −50 % damage taken (aura 87, base points −51 + 1).
  paladin: [{ spell: 498, duration: 12000, cooldown: 180000, taken: -50 }],
  warrior: [
    // Last Stand 12975: 3 min (category); its script casts 12976 for 20 s with 30 % of the maximum
    // health (spell_warrior.cpp l.233–251, aura 34).
    { spell: 12975, aura: 12976, duration: 20000, cooldown: 180000, health: 30 },
    // Shield Wall 871: 12 s, 5 min; −60 % damage taken (aura 87).
    { spell: 871, duration: 12000, cooldown: 300000, taken: -60 },
  ],
  druid: [
    // Barkskin 22812: 12 s, 1 min; −20 % damage taken (aura 87).
    { spell: 22812, duration: 12000, cooldown: 60000, taken: -20 },
    // Survival Instincts 61336: 3 min (category); its aura casts 50322, 20 s, +30 % maximum health
    // (spell_druid.cpp l.1047–1090, aura 34).
    { spell: 61336, aura: 50322, duration: 20000, cooldown: 180000, health: 30 },
  ],
};

/** The aura a defensive leaves. */
export const auraOf = (d: Defensive): number => d.aura ?? d.spell;

/** Every defensive's spell and aura (the pages' icons and names). */
export const DEFENSIVE_SPELLS: readonly number[] = [...new Set(Object.values(DEFENSIVES).flatMap((list) => list.flatMap((d) => [d.spell, auraOf(d)])))];

/** The defensive whose aura this is, if any. */
export function defensiveOfAura(spell: number): Defensive | undefined {
  for (const list of Object.values(DEFENSIVES)) for (const d of list) if (auraOf(d) === spell) return d;
  return undefined;
}
