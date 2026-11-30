// The paladin's AzerothCore scripts the raid's model paladins reach (stage S3c1: Khaonan's heals through the runner reach Durgur's
// passive Spiritual Attunement), from .pb-build/src/server/scripts/Spells/spell_paladin.cpp (PAL),
// registered by their spell_script_names names into hooks.ts. No paladin casts through the runner (character/specs.ts KITS).

import { auraScripts } from "../hooks.ts";
import { isPositiveSpell } from "../procs.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";

/** SPELL_PALADIN_SPIRITUAL_ATTUNEMENT_MANA (PAL l.136). */
const SPIRITUAL_ATTUNEMENT_MANA = 31786;

// 31785 / 33776 Spiritual Attunement (PAL l.1401–1449):
// - CheckProc (l.1410–1426): healed by another unit (the actor not the holder), by a positive spell (SpellInfo::IsPositive), with an
//   effective heal (HealInfo::GetEffectiveHeal, the gain: procs.ts ProcEvent.gain) above 0.
// - HandleProc of effect 0 (l.1428–1442): PreventDefaultAction; the holder casts 31786 at itself with BASE_POINT0 = CalculatePct(the
//   effective heal, the effect's amount), triggered, with the aura effect, when that is not 0.
// - A model unit keeps no power (Fable's decision 5, 25 Nov 2026, as Revitalize's): nothing is given. A runner paladin's mana is not
//   built (no paladin kit): an error.
auraScripts["spell_pal_spiritual_attunement"] = {
  checkProc: (c) => {
    if (c.ev.actor === c.holder) return false;
    if (!c.ev.spell || !isPositiveSpell(c.ev.spell)) return false;
    if (c.ev.heal === undefined) return false;
    if (c.ev.gain === undefined) throw new Error(`aura ${c.spell}: Spiritual Attunement's proc without the effective heal (procs.ts ProcEvent.gain)`);
    return c.ev.gain > 0;
  },
  effectProc: {
    0: (c) => {
      const bp = pctOf(c.ev.gain!, c.amount(0));
      if (!bp || casterState(c.holder) === undefined) return "prevent";
      throw new Error(`${c.holder.name}: Spiritual Attunement's mana ${SPIRITUAL_ATTUNEMENT_MANA} on a runner paladin is not built (PAL l.1441)`);
    },
  },
  casts: SCRIPT_CASTS.spell_pal_spiritual_attunement,
};
