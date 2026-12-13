// The five reference rotations (tools/golden.ts's frozen set: Blood DK, Disc Priest, Fire Mage, Prot Paladin, Resto Druid), by KITS key.
// A test whose subject is not the bots (a charm, a raid buff, a provision) passes them to buildScenario or simulate, so the world it reads
// stays the one it was written for when a new spec's rotation is registered (13 Dec 2026: nine bot rotations; each has its own tests).
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { ResolvedRotation } from "../src/engine/rotation.ts";

export const REFERENCE_ROTATIONS: Readonly<Record<string, ResolvedRotation>> = Object.freeze(Object.fromEntries(
  ["deathknight:tank", "priest:healer", "mage:ranged", "paladin:tank", "druid:healer"].map((spec) => {
    const r = ROTATIONS[spec];
    if (!r) throw new Error(`reference rotation ${spec} is not registered`);
    return [spec, r];
  })));
