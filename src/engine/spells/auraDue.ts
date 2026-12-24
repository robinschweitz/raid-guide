// Which units' auras the spell runner looks at again within a step (runner.ts): its first pass of a step looks at every aura in the world;
// after that only at the units with one due by the step's time, and at those whose auras were touched since: an aura put on, or an end
// moved earlier. An end or tick moved later needs no touch. A place that brings an aura's end or tick forward without a touch would have it
// run one step late (the engine's speed, 24 Dec 2026).

import type { Unit } from "../types.ts";

export const dueAuras = { units: new Set<Unit>(), all: true };
export const touchAuras = (unit: Unit): void => { dueAuras.units.add(unit); };
/** Where the holder is not at hand. */
export const touchAllAuras = (): void => { dueAuras.all = true; };
