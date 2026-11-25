// The tanks' defensive cooldowns by class, in the order a bot uses them (shorter cooldown first): the spell ids only
// (S2c1 Task 10). A runner unit casts them through the runner, cooldown and aura from the spell's data
// (defensives.ts useDefensive); the models' numbers for the units on MODELS are defensiveModels.ts's. Plain data with no
// imports, so combat.ts can read it.

export interface Defensive {
  /** The spell cast. */
  spell: number;
  /** The aura a script casts in its place (spell_warrior.cpp l.233–251, spell_druid.cpp l.1047–1090); else the spell's own. */
  aura?: number;
  /**
   * A feral talent's (Survival Instincts 61336): a runner unit whose kit lacks it skips it (defensives.ts useDefensive), as the runner
   * uses its kit's spells only (Fable's decision 6, 25 Nov 2026: the Restoration Druid's premade has no feral talents). The models'
   * order keeps it.
   */
  feral?: true;
}

export const DEFENSIVES: Readonly<Record<string, readonly Defensive[]>> = {
  // Vampiric Blood, then Icebound Fortitude.
  deathknight: [{ spell: 55233 }, { spell: 48792 }],
  // Divine Protection.
  paladin: [{ spell: 498 }],
  // Last Stand (its script's 12976), then Shield Wall.
  warrior: [{ spell: 12975, aura: 12976 }, { spell: 871 }],
  // Barkskin, then Survival Instincts (its aura's 50322; a feral talent).
  druid: [{ spell: 22812 }, { spell: 61336, aura: 50322, feral: true }],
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
