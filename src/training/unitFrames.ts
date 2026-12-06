// The unit frames' auras as data (S6c2 Task 5, docs/superpowers/plans/2026-12-06-prot-paladin-s6c2.md): which auras a frame shows,
// the seconds left and the count at each icon. Pure: the HUD (Hud.ts #auras) draws it, the tests read it.

import type { Aura, Unit } from "../engine/types.ts";
import { recordOf } from "../engine/spells/data.ts";
import { SPECS } from "../engine/character/specs.ts";

/**
 * The count at an aura's icon: what the server sends in SMSG_AURA_UPDATE, `StackAmount ? GetStackAmount() : GetCharges()`
 * (AuraApplication::BuildUpdatePacket, SpellAuras.cpp l.211–213), so Holy Vengeance 31803 shows its stacks, Holy Shield 48952 and
 * Redoubt 20132 their charges. FrameXML shows it only above 1 (BuffFrame.lua l.208–209; TargetFrame.lua l.372–373 and l.433–434, the
 * same in enGB and deDE, read 6 Dec 2026): the caller draws it above 1 only.
 * A boss module's aura on a spell without the runner's cast record (combat.ts addAura) holds `stacks` only when it stacks and keeps no
 * charges: its count is its stacks. One holding both cannot be read without the record: an error naming it.
 */
export function auraCount(aura: Aura): number {
  const cast = recordOf(aura.spell)?.cast;
  if (cast) return cast.stackAmount ? aura.stacks ?? 1 : aura.charges ?? 0;
  if (aura.stacks !== undefined && aura.charges !== undefined) {
    throw new Error(`aura ${aura.spell}: stacks and charges without a cast record (StackAmount): the frame cannot tell which the server sends`);
  }
  return aura.stacks ?? aura.charges ?? 0;
}

/** An aura as a frame shows it: its spell, the ms left (null: no time shown) and its count (auraCount). */
export interface FrameAura { spell: number; left: number | null; count: number; debuff: boolean }

/**
 * A frame's auras: the unit's own whose spell `shown` holds (Hud.ts: the spells it loaded, names and icons), in their order, then its
 * spec's self buffs (specs.ts SPECS.self: Righteous Fury and Seal of Vengeance, Frost Presence, Tree of Life) that its sheet holds and
 * `shown` holds. Those are held on the sheet (sheet.auras: the character's permanent state, scenario.ts), not as fight auras, so the
 * frame adds them, without time and without a count. A spell shown both ways is one icon. The time left is shown under 60 s (S3c2).
 */
export function frameAuras(unit: Unit, at: number, shown: (spell: number) => boolean): FrameAura[] {
  const debuff = unit.kind !== "player";
  const out: FrameAura[] = unit.auras.filter((a) => shown(a.spell)).map((a) => {
    const left = a.until - at;
    return { spell: a.spell, left: Number.isFinite(left) && left < 60000 ? left : null, count: auraCount(a), debuff };
  });
  const self = unit.cls && unit.role ? SPECS[`${unit.cls}:${unit.role}`]?.self ?? [] : [];
  for (const spell of self) {
    if (!shown(spell) || !(unit.sheet?.auras ?? []).includes(spell) || out.some((a) => a.spell === spell)) continue;
    out.push({ spell, left: null, count: 0, debuff });
  }
  return out;
}
