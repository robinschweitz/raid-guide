// The paladin's AzerothCore scripts the raid's model paladins reach (stage S3c1: Khaonan's heals through the runner reach Durgur's
// passive Spiritual Attunement), from .pb-build/src/server/scripts/Spells/spell_paladin.cpp (PAL),
// registered by their spell_script_names names into hooks.ts. No paladin casts through the runner (character/specs.ts KITS).

import { auraScripts } from "../hooks.ts";
import { isPositiveSpell } from "../procs.ts";
import { casterState } from "../state.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { pctOf } from "./common.ts";
import { POWER } from "../data.ts";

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

// 20911 Blessing of Sanctuary, 25899 Greater Blessing of Sanctuary (spell_pal_blessing_of_sanctuary, PAL l.562–602; S5a3):
// - AfterEffectApply / AfterEffectRemove (l.573–578, l.580–584): the caster casts 67480 (strength and stamina +10 %) on the target, removed with it:
//   raidBuffs.ts gives it with the blessing as a received buff from the same provider (a sheet input, no aura hooks run on it);
// - CheckProc (l.586–589): the target's active power type is mana (Unit::HasActivePowerType). A Death Knight's is runic power: it never
//   fires for Valdris. A model unit's: its class's (no mana for a Death Knight, a rogue or a warrior);
// - HandleProc (l.591–595): PreventDefaultAction; the target casts the energize 57319 at itself. A model unit keeps no power (Fable's
//   decision 5, 25 Nov 2026): nothing. A mana runner is refused at its receipt (character/received.ts): the energize is not built.
const NO_MANA: ReadonlySet<string> = new Set(["deathknight", "rogue", "warrior"]);
auraScripts["spell_pal_blessing_of_sanctuary"] = {
  checkProc: (c) => {
    const state = casterState(c.holder);
    return state ? state.powerType === POWER.MANA : !NO_MANA.has(c.holder.cls ?? "");
  },
  effectProc: {
    0: (c) => {
      if (casterState(c.holder) === undefined) return "prevent";
      throw new Error(`${c.holder.name}: Blessing of Sanctuary's energize 57319 on a mana runner is not built (PAL l.591–595)`);
    },
  },
  casts: SCRIPT_CASTS.spell_pal_blessing_of_sanctuary,
};

// 63514 Improved Devotion Aura's healing aura (spell_pal_improved_aura_effect as spell_pal_improved_devotion_aura_effect, PAL l.2144–2170,
// l.2335): its only hook, CheckAreaTarget (l.2158–2161), is the provision's `requires` (raidBuffs.ts resolveReceived, S5a3): registered
// without hooks so that a runner holding it as a received buff passes the kit check.
auraScripts["spell_pal_improved_devotion_aura_effect"] = { casts: SCRIPT_CASTS.spell_pal_improved_devotion_aura_effect };
