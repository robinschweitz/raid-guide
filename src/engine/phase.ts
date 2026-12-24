// Unit::IsInPhase (Object.cpp WorldObject::InSamePhase): two units meet only when their phase masks share a bit. A unit without one (Unit.phase
// absent) is in phase 1, the world's own. Valithria's Emerald Dream (16) uses it; the masks are the auras' (SPELL_AURA_PHASE 261).

import type { Unit } from "./types.ts";

export const samePhase = (a: Unit, b: Unit): boolean => ((a.phase ?? 1) & (b.phase ?? 1)) !== 0;
