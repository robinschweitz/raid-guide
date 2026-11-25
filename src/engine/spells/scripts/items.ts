// The item scripts the premades' trinkets use (stage S3a2), from .pb-build/src/server/scripts/Spells/spell_item.cpp (I), registered by
// their spell_script_names names into hooks.ts.

import { spellScripts } from "../hooks.ts";
import { SCRIPT_CASTS } from "./casts.ts";
import { byHealthPct } from "./common.ts";

// 71610, 71641 Echoes of Light (Althor's Abacus, I l.1897–1918): OnObjectAreaTargetSelect of effect 0 (TARGET_UNIT_DEST_AREA_ALLY):
// with two targets or more, the first by HealthPctOrderPred (ascending) alone.
spellScripts["spell_item_echoes_of_light"] = {
  areaTargets: { 0: (_world, _caster, targets) => (targets.length < 2 ? targets : [[...targets].sort(byHealthPct)[0]!]) },
  casts: SCRIPT_CASTS.spell_item_echoes_of_light,
};
