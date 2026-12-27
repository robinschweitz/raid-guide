// Unit::IsInPhase (Object.cpp WorldObject::InSamePhase): two units meet only when their phase masks share a bit. A unit without one (Unit.phase
// absent) is in phase 1, the world's own. Valithria's Emerald Dream (16) uses it; the masks are the auras' (SPELL_AURA_PHASE 261).

import type { BossModule, Zone } from "./boss.ts";
import type { Unit, World } from "./types.ts";

export const samePhase = (a: Unit, b: Unit): boolean => ((a.phase ?? 1) & (b.phase ?? 1)) !== 0;

/** The burning ground of this unit's phase (Zone.phase). */
export const inPhaseOf = (zones: Zone[], unit: Unit): Zone[] => (zones.some((z) => z.phase !== undefined) ? zones.filter((z) => z.phase === undefined || (z.phase & (unit.phase ?? 1)) !== 0) : zones);
export const zonesFor = (world: World, module: BossModule, unit: Unit): Zone[] => inPhaseOf(module.zones(world), unit);
/** Those and the ground he keeps off on his ways (BossModule.keepOff). */
export const offLimits = (world: World, module: BossModule, unit: Unit): Zone[] => (module.keepOff && !world.playbook?.without?.includes("keep-off") ? [...zonesFor(world, module, unit), ...module.keepOff(world, unit)] : zonesFor(world, module, unit));
