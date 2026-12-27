// The raid frames' data (S3c2 Task 6, docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md): the human's own HoTs on each member.
// The 3.3.5a default raid frames show no HoTs; showing them is our ElvUI-like choice (decision 7: our own HUD), recorded in
// docs/BROWSER-TEXT.md. Pure: the HUD (Hud.ts) draws it. S7c2 (docs/superpowers/plans/2026-12-07-disc-priest-s7c2.md Task 5): a spec's
// raid list, ActionBar.raid (the Discipline Priest's shields with the absorb they hold now, Weakened Soul, Prayer of Mending's charges).
import type { Aura, Unit } from "../engine/types.ts";
import { EFFECT, recordOf } from "../engine/spells/data.ts";
import { heldAmount } from "../engine/spells/mods.ts";
import { auraCount } from "./unitFrames.ts";
import type { ActionBar } from "./actionBar.ts";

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

const NONE: ReadonlySet<number> = new Set();
/**
 * `caster`'s auras on `member` whose spell is a HoT, still running at `at` (until after it), in `order`'s order (the bar's); a HoT of
 * his not in `order` comes after them, by spell id. `fight`: the boss module's own spells, which no record tells of and no HoT is among (a
 * potion he drank himself).
 */
export function ownHots(member: Unit, caster: number, at: number, order: readonly number[], fight: ReadonlySet<number> = NONE): HotView[] {
  const rank = (spell: number) => { const i = order.indexOf(spell); return i < 0 ? order.length : i; };
  return member.auras
    .filter((a) => a.source === caster && a.until > at && !fight.has(a.spell) && isHot(a.spell))
    .sort((a, b) => rank(a.spell) - rank(b.spell) || a.spell - b.spell)
    .map((a) => ({ spell: a.spell, left: a.until - at, stacks: a.stacks ?? 1 }));
}

/** SPELL_AURA_SCHOOL_ABSORB (SpellAuraDefines.h): Power Word: Shield's and Divine Aegis' effect 0. */
const SCHOOL_ABSORB = 69;

/** An aura on a raid frame: its spell, the ms left, and the text at its icon's top left ("" for none). */
export interface RaidAuraView { spell: number; left: number; text: string }

/**
 * The absorb an aura holds now: the sum of its SCHOOL_ABSORB effects' amounts as absorb.ts counts them down (mods.ts heldAmount); null for
 * an aura without one. An aura without a record is an error naming it.
 */
export function absorbLeft(aura: Aura): number | null {
  const record = recordOf(aura.spell);
  if (!record) throw new Error(`aura ${aura.spell}: no spell record in characters.json; the raid frame cannot tell whether it absorbs`);
  const effects = record.effects.filter((e) => e.effect === EFFECT.APPLY_AURA && e.aura === SCHOOL_ABSORB);
  return effects.length ? effects.reduce((sum, e) => sum + heldAmount(aura, e), 0) : null;
}

/**
 * A member's auras as the human's raid frame shows them (S7c2): with `bar.raid`, its listed auras in its order, the human's own unless the
 * entry says `anyCaster`, still running at `at`; the text is the whole absorb left for an absorb, while above 0 [Fable, 6 Dec 2026, Q3:
 * ours, the 3.3.5a SMSG_AURA_UPDATE carries no absorb], else the count (unitFrames.ts auraCount: stacks or charges) above 1, as FrameXML
 * shows a count. Without `bar.raid`, his own HoTs (ownHots, S3c2), their stacks above 1. With it, his own HoTs the list does not name come
 * after its entries (18 Dec 2026: a Restoration Shaman's Earthliving beside the listed Riptide and Earth Shield).
 */
export function raidAuras(member: Unit, me: number, at: number, bar: ActionBar, fight: ReadonlySet<number> = NONE): RaidAuraView[] {
  if (!bar.raid) return ownHots(member, me, at, bar.spells, fight).map((h) => ({ spell: h.spell, left: h.left, text: h.stacks > 1 ? String(h.stacks) : "" }));
  const out: RaidAuraView[] = [];
  for (const entry of bar.raid) {
    const aura = member.auras.find((a) => a.spell === entry.spell && a.until > at && (entry.anyCaster === true || a.source === me));
    if (!aura) continue;
    const absorb = absorbLeft(aura);
    const count = auraCount(aura);
    const text = absorb !== null ? (absorb > 0 ? String(Math.trunc(absorb)) : "") : count > 1 ? String(count) : "";
    out.push({ spell: aura.spell, left: aura.until - at, text });
  }
  for (const h of ownHots(member, me, at, bar.spells, fight)) {
    if (bar.raid.some((e) => e.spell === h.spell)) continue;
    out.push({ spell: h.spell, left: h.left, text: h.stacks > 1 ? String(h.stacks) : "" });
  }
  return out;
}
