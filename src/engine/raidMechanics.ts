// The engine-wide mechanic kinds every boss module carries (stage S5b): Heroism's rule (its firing is heroism.ts heroismRules). A data
// module with no runtime imports: the boss registry (bosses/index.ts) reads it while it loads, and heroism.ts's own imports (the spell
// system: spells/auras.ts → heal.ts → cast.ts → units.ts) load that registry, so the table cannot live beside the firing.

import type { MechanicDef } from "./boss.ts";

/** The engine-wide mechanic kinds every boss module carries (bosses/index.ts): Heroism. A module's own kind of the same id wins. */
export const RAID_MECHANICS: Readonly<Record<string, MechanicDef>> = {
  heroism: {
    rule: "heroism", icon: "heroism",
    label: {
      enGB: "{spell:32182}: a living shaman of these slots casts it once per attempt, at the pull or at the rule's stage or boss health, on every raid member within 100 yd without {spell:57723}.",
      deDE: "{spell:32182}: Ein lebender Schamane dieser Gruppen wirkt ihn einmal pro Versuch, beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, auf jedes Schlachtzugsmitglied in 100 m ohne {spell:57723}.",
    },
  },
};
