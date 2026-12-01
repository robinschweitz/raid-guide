// The raid frames' data (S3c2 Task 6, docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md): the human's own HoTs on each member.
// The 3.3.5a default raid frames show no HoTs; showing them is our ElvUI-like choice (decision 7: our own HUD), recorded in
// docs/BROWSER-TEXT.md. Pure: the HUD (Hud.ts) draws it.
import type { Unit } from "../engine/types.ts";
import { EFFECT, recordOf } from "../engine/spells/data.ts";

/** A HoT on a member: its spell, the ms left, its applications (1 unless it stacks: Lifebloom). */
export interface HotView { spell: number; left: number; stacks: number }

/** SPELL_AURA_PERIODIC_HEAL (SpellAuraDefines.h; auras.ts PERIODIC_HEAL). */
const PERIODIC_HEAL = 8;

/**
 * Whether the spell has an APPLY_AURA effect of PERIODIC_HEAL (an area aura, as Tree of Life's 34123, is not a HoT). Any record of
 * characters.json, not only the kit's (spellInfo); an aura of the caster's without one is an error naming it.
 */
function isHot(spell: number): boolean {
  const record = recordOf(spell);
  if (!record) throw new Error(`aura ${spell}: no spell record in characters.json; the raid frames cannot tell whether it is a HoT`);
  return record.effects.some((e) => e.effect === EFFECT.APPLY_AURA && e.aura === PERIODIC_HEAL);
}

/**
 * `caster`'s auras on `member` whose spell is a HoT, still running at `at` (until after it), in `order`'s order (the bar's); a HoT of
 * his not in `order` comes after them, by spell id.
 */
export function ownHots(member: Unit, caster: number, at: number, order: readonly number[]): HotView[] {
  const rank = (spell: number) => { const i = order.indexOf(spell); return i < 0 ? order.length : i; };
  return member.auras
    .filter((a) => a.source === caster && a.until > at && isHot(a.spell))
    .sort((a, b) => rank(a.spell) - rank(b.spell) || a.spell - b.spell)
    .map((a) => ({ spell: a.spell, left: a.until - at, stacks: a.stacks ?? 1 }));
}
