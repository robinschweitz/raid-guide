// What a boss mod shows of the Icecrown Gunship Battle (engine/alerts.ts). The addon counts from Muradin's yell, 45 s before the ships meet; here from their meeting.
// Values: DBM-Icecrown/TheLowerSpire/GunshipBattle.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { GUNSHIP } from "./script.ts";

const S = GUNSHIP.spells;

export const alerts: AlertSet = {
  bars: {
    adds: { kind: "next", spell: S.teleport, s: 60, label: { enGB: "Boarders", deDE: "Enterer" } },
    freeze: { kind: "next", spell: S.belowZero, s: 35 },
    fury: { kind: "active", spell: S.fury, s: 17, for: TANKS_AND_HEALERS },
  },
  calls: {
    freeze: { kind: "now", spell: S.belowZero, color: 4 },
    experienced: { kind: "on", spell: S.experienced, color: 1, off: true },
    veteran: { kind: "on", spell: S.veteran, color: 2, off: true },
    elite: { kind: "on", spell: S.elite, color: 3, off: true },
    fury: { kind: "now", spell: S.fury, color: 2, for: TANKS, label: { enGB: "{spell:69638} (%n)", deDE: "{spell:69638} (%n)" } },
    bladestorm: { kind: "now", spell: S.bladestorm, color: 3, for: ["tank", "melee"] },
    wound: { kind: "on", spell: S.wound, color: 2 },
    addsSoon: { kind: "soon", spell: S.teleport, color: 2, label: { enGB: "Boarders soon", deDE: "Gleich Enterer" } },
  },
  shouts: {},
  start(a) { a.bar("adds", 12); a.callIn(7, "addsSoon"); a.bar("freeze", 49); },
  hear(a, e) {
    // The captain calls the boarders.
    if (e.e === "say" && a.kind(e.unit) === "captain" && e.text === GUNSHIP.texts.reavers) { a.bar("adds"); a.callIn(55, "addsSoon"); }
    else if (heard(e, "cast", S.belowZero)) { a.call("freeze"); a.stop("freeze"); }
    else if (heard(e, "auraOff", S.belowZero)) { if (a.once("thaw", 5)) a.bar("freeze"); }
    else if (heard(e, "auraOn", S.experienced)) { if (e.e === "aura") a.call("experienced", { who: [e.unit] }); }
    else if (heard(e, "auraOn", S.veteran)) { if (e.e === "aura") a.call("veteran", { who: [e.unit] }); }
    else if (heard(e, "auraOn", S.elite)) { if (e.e === "aura") a.call("elite", { who: [e.unit] }); }
    else if (heard(e, "spell", S.bladestorm)) a.call("bladestorm");
    else if (e.e === "spell" && e.spell === S.wound && e.target !== null) a.call("wound", { who: [e.target] });
    else if (e.e === "aura" && e.on && e.spell === S.fury && a.kind(e.unit) === "captain") {
      const n = e.stacks ?? 1;
      if (n > 1 && (n % 10 === 0 || (n >= 20 && n % 5 === 0))) a.call("fury", { n });
      a.bar("fury");
    }
  },
};
