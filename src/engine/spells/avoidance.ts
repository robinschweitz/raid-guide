// A player's avoidance with a rating aura held in the fight (S2c1 Task 12, step 0): Precognition 71229, the Rune Strike relic
// 71228's proc (MOD_RATING +44 of CR_DODGE, 15 s), held by Valdris while the creatures swing at him.
// - HandleModRating (SAE l.4887–4900): ApplyRatingMod for each rating in the misc mask (P l.5448, m_baseRatingValue), then
//   UpdateRating (PU l.611–700): CR_DEFENSE_SKILL → UpdateDefenseBonusesMod (SS l.626–631: block, parry and dodge), CR_DODGE →
//   UpdateDodgePercentage (SS l.799–837), CR_PARRY → UpdateParryPercentage (SS l.753–797), CR_BLOCK → UpdateBlockPercentage
//   (SS l.633–656); CR_CRIT_TAKEN_MELEE is read where it is used (RollMeleeOutcomeAgainst, PU l.673: the sheet's resilience);
// - the rating's percent with its diminishing return is the sheet's own (sheet.ts, "defence, dodge, parry, block", after the
//   same StatSystem lines): the held aura is folded into the sheet as one more of its buffs, with its stacks (SAE l.580),
//   sheetOf of the sheet's own input, the way tests/engine-dk-parity-stats.test.ts folded it before. One formula, not a second.
// What the creature table and the class scripts read of a player's avoidance (realDodge, realParry, missFromDefense, block,
// defense, resilience) comes from avoidanceSheet. The held percents and stats are character/held.ts's (S6a Task 2); the other held
// auras that would change those numbers are not built: errors.

import type { Aura, Unit } from "../types.ts";
import { sheetMemo, type CharacterInput, type Sheet } from "../character/sheet.ts";
import { AURA_EFFECTS, recordOf } from "./data.ts";
import { AURA, auraEffectsOf, heldAmount } from "./mods.ts";

/** CR_DEFENSE_SKILL 1, CR_DODGE 2, CR_PARRY 3, CR_BLOCK 4, CR_CRIT_TAKEN_MELEE 14 (Unit.h l.232–245) as bits of MOD_RATING's misc mask. */
export const VICTIM_RATINGS = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 14);
/** STAT_AGILITY (SharedDefines.h): its MOD_STAT, MOD_PERCENT_STAT, MOD_TOTAL_STAT_PERCENTAGE (misc 1, or −1 for all stats) move the dodge. */
const STAT_AGILITY = 1;
/** SKILL_DEFENSE (SharedDefines.h). */
const SKILL_DEFENSE = 95;

/** A held aura's MOD_RATING effects of a rating the victim's avoidance reads. */
const ratingEffects = (aura: Aura) => (recordOf(aura.spell)?.effects ?? []).filter((e) => AURA_EFFECTS.has(e.effect) && e.aura === AURA.MOD_RATING && (e.misc & VICTIM_RATINGS) !== 0);

/** The sheet with held rating auras folded in as buffs, through the one memo by input (sheet.ts sheetMemo: sheetOf is pure). */
function sheetWith(input: CharacterInput, extra: readonly Aura[]): Sheet {
  if (!extra.length) return sheetMemo(input);
  const stacks = Object.fromEntries(extra.filter((a) => (a.stacks ?? 1) > 1).map((a) => [a.spell, a.stacks!]));
  return sheetMemo({ ...input, buffs: [...(input.buffs ?? []), ...extra.map((a) => a.spell)], stacks: { ...input.stacks, ...stacks } });
}

/** The avoidance numbers of a sheet that the folded sheet replaces. */
const AVOIDANCE = ["realDodge", "realParry", "missFromDefense", "block", "defense", "resilience", "blockValue"] as const;

/**
 * The player's sheet for its avoidance now: its own, or with its held rating auras (MOD_RATING of defence, dodge, parry, block
 * or melee crit taken) folded in as buffs of the same sheetOf. Errors:
 * - a unit without a sheet;
 * - a held aura the sheet already holds as a passive (it would count twice);
 * - a held amount other than the sheet's for that effect times its stacks (a caster's spell mods: not built);
 * - a sheet that is not its input's on these numbers (a test's or a view's changed sheet would be lost);
 * - the other held auras that would change them and that character/held.ts has not folded into the sheet's input (S6a Task 2:
 *   MOD_PARRY_PERCENT, MOD_DODGE_PERCENT, MOD_BLOCK_PERCENT and a MOD_STAT of agility are folded there): MOD_SKILL and
 *   MOD_SKILL_TALENT of Defense, MOD_PERCENT_STAT and MOD_TOTAL_STAT_PERCENTAGE of agility (dodge from agility,
 *   Player::GetDodgeFromAgility P l.5301), MOD_STAT of all stats, and MOD_RATING_FROM_STAT.
 */
export function avoidanceSheet(unit: Unit): Sheet {
  const sheet = unit.sheet;
  if (!sheet) throw new Error(`${unit.name}: a player's avoidance without a sheet is not built`);
  const { sheet: _sheet, ...held } = unit;
  // What character/held.ts folded is in the sheet's input already (S6a Task 2): the held block, dodge and parry percents, and a held
  // MOD_STAT of one stat (agility's dodge through the same sheet).
  const heldFolded = new Set((sheet.input.held ?? []).map((h) => h.spell));
  const hit = auraEffectsOf(held).find((e) => !heldFolded.has(e.spell) && (
    e.aura === AURA.MOD_PARRY_PERCENT || e.aura === AURA.MOD_DODGE_PERCENT || e.aura === AURA.MOD_BLOCK_PERCENT
    || ((e.aura === AURA.MOD_SKILL || e.aura === AURA.MOD_SKILL_TALENT) && e.misc === SKILL_DEFENSE)
    || ((e.aura === AURA.MOD_STAT || e.aura === AURA.MOD_PERCENT_STAT || e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE) && (e.misc === STAT_AGILITY || e.misc === -1))
    || e.aura === AURA.MOD_RATING_FROM_STAT));
  if (hit) throw new Error(`${unit.name} holds aura ${hit.spell} (aura type ${hit.aura}), which changes its avoidance in the fight: not built (spells/avoidance.ts folds held ratings only)`);
  const fold = unit.auras.filter((a) => ratingEffects(a).length > 0);
  if (!fold.length) return sheet;
  for (const a of fold) if (sheet.auras.includes(a.spell)) throw new Error(`${unit.name}: aura ${a.spell} is a sheet passive and a fight aura at once: its rating would count twice`);
  const base = sheetWith(sheet.input, []);
  for (const k of AVOIDANCE) if (base[k] !== sheet[k]) throw new Error(`${unit.name}: its sheet's ${k} is not its input's (${sheet[k]} against ${base[k]}): a held rating cannot be folded into it`);
  if (new Set(fold.map((a) => a.spell)).size !== fold.length) throw new Error(`${unit.name}: one rating aura held from two casters (${fold.map((a) => a.spell).join(", ")}) is not built`);
  for (const a of fold) if (sheet.input.stacks?.[a.spell] !== undefined) throw new Error(`${unit.name}: aura ${a.spell} has stacks in the sheet's input and is held in the fight`);
  const folded = sheetWith(sheet.input, [...fold].sort((x, y) => x.spell - y.spell));
  for (const a of fold) for (const e of ratingEffects(a)) {
    const own = folded.auraEffects.find((x) => x.spell === a.spell && x.i === e.i)?.amount;
    const amount = heldAmount(a, e);
    if (own !== amount) throw new Error(`${unit.name}: aura ${a.spell} effect ${e.i} holds ${amount}, the sheet's buff ${own}: another amount (a caster's mods) is not built`);
  }
  return folded;
}
