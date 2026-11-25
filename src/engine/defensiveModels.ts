// The models' numbers for the tanks' defensives (S2c1 Task 10): what a unit on MODELS (no runner state) gets from its
// class defensive (defensives.ts applyDefensive, combat.ts takenModifier and healTakenModifier). A runner unit casts the
// spell itself, its cooldown and aura from the spell's data (defensives.ts useDefensive). Keyed by the class order's
// spell (defensiveTable.ts DEFENSIVES). Durations, cooldowns and effects from Spell.dbc (tools/spell-dump.ts); where a
// script casts another aura, its file and lines. Plain data with no imports, so combat.ts can read it.

export interface ModelDefensive {
  duration: number;
  cooldown: number;
  /** Damage taken, in percent (SPELL_AURA_MOD_DAMAGE_PERCENT_TAKEN: −30 is 30 % less). */
  taken?: number;
  /** Healing taken, in percent (SPELL_AURA_MOD_HEALING_PCT). */
  healing?: number;
  /** Maximum health it gives while it lasts, in percent of the maximum (SPELL_AURA_MOD_INCREASE_HEALTH). */
  health?: number;
}

export const MODEL_DEFENSIVES: Readonly<Record<number, ModelDefensive>> = {
  // Vampiric Blood 55233: 10 s, 1 min; +15 % maximum health (aura 34, spell_dk.cpp l.2350–2357:
  // CountPctFromMaxHealth), +35 % healing taken (aura 118).
  55233: { duration: 10000, cooldown: 60000, health: 15, healing: 35 },
  // Icebound Fortitude 48792: 12 s, 2 min; −30 % damage taken (aura 87).
  48792: { duration: 12000, cooldown: 120000, taken: -30 },
  // Divine Protection 498: 12 s, 3 min; −50 % damage taken (aura 87, base points −51 + 1).
  498: { duration: 12000, cooldown: 180000, taken: -50 },
  // Last Stand 12975: 3 min (category); its script casts 12976 for 20 s with 30 % of the maximum
  // health (spell_warrior.cpp l.233–251, aura 34).
  12975: { duration: 20000, cooldown: 180000, health: 30 },
  // Shield Wall 871: 12 s, 5 min; −60 % damage taken (aura 87).
  871: { duration: 12000, cooldown: 300000, taken: -60 },
  // Barkskin 22812: 12 s, 1 min; −20 % damage taken (aura 87).
  22812: { duration: 12000, cooldown: 60000, taken: -20 },
  // Survival Instincts 61336: 3 min (category); its aura casts 50322, 20 s, +30 % maximum health
  // (spell_druid.cpp l.1047–1090, aura 34).
  61336: { duration: 20000, cooldown: 180000, health: 30 },
};

/** The model's numbers of a class defensive (defensiveTable.ts); an error for one without them. */
export function modelDefensive(spell: number): ModelDefensive {
  const model = MODEL_DEFENSIVES[spell];
  if (!model) throw new Error(`defensive ${spell} has no model numbers in src/engine/defensiveModels.ts MODEL_DEFENSIVES`);
  return model;
}
