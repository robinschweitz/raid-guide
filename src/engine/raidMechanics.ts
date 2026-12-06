// The engine-wide mechanic kinds every boss module carries (stage S5b): Heroism's rule (its firing is heroism.ts heroismRules); since S6c1
// Divine Sacrifice's (divineSacrifice.ts divineSacrificeRules); since S7c1 Power Infusion's and Pain Suppression's (priestRules.ts). A data
// module with no runtime imports: the boss registry (bosses/index.ts) reads it while it loads, and heroism.ts's own imports (the spell
// system: spells/auras.ts → heal.ts → cast.ts → units.ts) load that registry, so the table cannot live beside the firing.

import type { MechanicDef } from "./boss.ts";

/** The engine-wide mechanic kinds every boss module carries (bosses/index.ts): Heroism, Divine Sacrifice, Power Infusion, Pain Suppression. A module's own kind of the same id wins. */
export const RAID_MECHANICS: Readonly<Record<string, MechanicDef>> = {
  heroism: {
    rule: "heroism", icon: "heroism",
    label: {
      enGB: "{spell:32182}: a living shaman of these slots casts it once per attempt, at the pull or at the rule's stage or boss health, on every raid member within 100 yd without {spell:57723}.",
      deDE: "{spell:32182}: Ein lebender Schamane dieser Gruppen wirkt ihn einmal pro Versuch, beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, auf jedes Schlachtzugsmitglied in 100 m ohne {spell:57723}.",
    },
  },
  "divine-sacrifice": {
    rule: "divine-sacrifice", icon: "divineSacrifice",
    label: {
      enGB: "{spell:64205}: a living paladin bot of these slots casts it once per attempt, at the pull or at the rule's stage or boss health; it takes 30 % of his group's damage, and Divine Guardian gives the raid {spell:70940}. Without this rule no bot casts it.",
      deDE: "{spell:64205}: Ein lebender Paladin-Bot dieser Gruppen wirkt es einmal pro Versuch, beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel; es nimmt 30 % des Schadens seiner Gruppe auf, und Göttlicher Wächter gibt dem Schlachtzug {spell:70940}. Ohne diese Regel wirkt es kein Bot.",
    },
  },
  "power-infusion": {
    rule: "power-infusion", icon: "powerInfusion",
    label: {
      enGB: "{spell:10060}: a living priest bot of these slots casts it once per attempt at the rule's target (the first living member of a slot, or the main tank), at the pull or at the rule's stage or boss health. A model member's output ignores haste. Without this rule no bot casts it.",
      deDE: "{spell:10060}: Ein lebender Priester-Bot dieser Gruppen wirkt den Zauber einmal pro Versuch auf das Ziel der Regel (das erste lebende Mitglied einer Gruppe oder den Haupttank), beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel. Die Leistung eines nachgebildeten Mitglieds liest kein Tempo. Ohne diese Regel wirkt ihn kein Bot.",
    },
  },
  "pain-suppression": {
    rule: "pain-suppression", icon: "painSuppression",
    label: {
      enGB: "{spell:33206}: a living priest bot of these slots casts it once per attempt at the rule's target (the first living member of a slot, or the main tank), at the pull or at the rule's stage or boss health, for a planned burst. The rotation's emergency entry (below 25 %) spends the same cooldown.",
      deDE: "{spell:33206}: Ein lebender Priester-Bot dieser Gruppen wirkt den Zauber einmal pro Versuch auf das Ziel der Regel (das erste lebende Mitglied einer Gruppe oder den Haupttank), beim Pull oder in der Phase oder ab den Lebenspunkten des Bosses der Regel, für einen geplanten Schadensstoß. Der Notfalleintrag der Rotation (unter 25 %) verbraucht dieselbe Abklingzeit.",
    },
  },
};
