// The rogue's AzerothCore scripts the raid's model rogues reach (stage S5a4: the boss debuffs from the composition, raidBuffs.ts), from
// .pb-build/src/server/scripts/Spells/spell_rogue.cpp (ROG), registered by their spell_script_names names into hooks.ts. No rogue casts
// through the runner (character/specs.ts KITS).

import { auraScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";

// 58683 / 58684 Savage Combat (spell_rog_savage_combat, ROG l.69–93): CalcPeriodic makes effect 0 (MOD_DAMAGE_PERCENT_TAKEN) periodic at
// 1 s; each update ends the aura (SetDuration(0)) when its caster has no poison (Dispel DISPEL_POISON) on the holder. The rogue's poisons
// are not modelled: while she lives the debuff is kept up (raidBuffs.ts keepDebuff), and at her death it lasts her last poison's 12 s
// (raidBuffs.ts KEPT_BY_PROVIDER) [I]. No hook here: the check has nothing to read.
auraScripts["spell_rog_savage_combat"] = { casts: SCRIPT_CASTS.spell_rog_savage_combat };
