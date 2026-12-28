// What a boss mod shows of Lord Marrowgar's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheLowerSpire/LordMarrowgar.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, type AlertSet } from "../../alerts.ts";
import { MARROWGAR } from "./script.ts";

const S = MARROWGAR.spells;

export const alerts: AlertSet = {
  berserk: 600,
  bars: {
    spike: { kind: "cd", spell: S.boneSpikeGraveyard, s: 15 },
    stormNext: { kind: "cd", spell: S.boneStorm, s: 90 },
    storm: { kind: "active", spell: S.boneStorm, s: 20 },
  },
  calls: {
    stormSoon: { kind: "soon", spell: S.boneStorm, color: 3 },
    spike: { kind: "cast", spell: S.boneSpikeGraveyard, color: 2, s: 3 },
    impaled: { kind: "on", spell: S.impaled, color: 4 },
  },
  shouts: {
    coldflame: { kind: "move", spell: S.coldflame },
    storm: { kind: "run", spell: S.boneStorm, flee: true },
  },
  start(a) { a.callIn(40, "stormSoon"); a.bar("stormNext", 45); a.bar("spike", 15); },
  hear(a, e) {
    if (heard(e, "auraOn", S.boneStorm)) {
      a.shout("storm"); a.bar("stormNext"); a.callIn(85, "stormSoon"); a.bar("storm", a.heroic ? 30 : 20);
      // No Bone Spike Graveyard during the storm in normal mode.
      if (!a.heroic) a.stop("spike");
    } else if (heard(e, "auraOff", S.boneStorm)) { if (!a.heroic) a.bar("spike", 15); }
    else if (heard(e, "cast", S.boneSpikeGraveyard)) { a.call("spike"); a.bar("spike"); }
    else if (e.e === "aura" && e.on && e.spell === S.impaled && a.isPlayer(e.unit)) a.together("impaled", e.unit, a.big ? 3 : 1, 0.3, (who) => a.call("impaled", { who }));
    else if (e.e === "damage" && e.spell === S.coldflameDamage && a.isMe(e.unit) && a.once("coldflame", 2)) a.shout("coldflame");
  },
};
