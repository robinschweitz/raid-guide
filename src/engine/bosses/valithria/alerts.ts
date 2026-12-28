// What a boss mod shows of Valithria Dreamwalker's fight (engine/alerts.ts).
// Values: DBM-Icecrown/FrostwingHalls/Valithria.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS_AND_HEALERS, type Alerts, type AlertSet } from "../../alerts.ts";
import { VALITHRIA } from "./script.ts";

const S = VALITHRIA.spells;

export const alerts: AlertSet = {
  berserk: { heroic: 420 },
  bars: {
    layWaste: { kind: "active", spell: S.layWaste, s: 12 },
    portals: { kind: "cd", spell: S.dreamPortal, s: 46.5 },
    portalsOpen: { kind: "active", spell: S.dreamPortal, s: 10, label: { enGB: "Portals open", deDE: "Portale offen" } },
    vigor: { kind: "active", spell: S.emeraldVigor, s: 40, for: ["healer"] },
    gutSpray: { kind: "target", spell: S.gutSpray, s: 12, for: TANKS_AND_HEALERS },
    corrosion: { kind: "target", spell: S.corrosion, s: 6, off: true },
    skeletonNext: { kind: "next", spell: S.layWaste, s: 60, label: { enGB: "{unit:36791}", deDE: "{unit:36791}" } },
    abominationNext: { kind: "next", spell: S.gutSpray, s: 60, label: { enGB: "{unit:37886}", deDE: "{unit:37886}" } },
  },
  calls: {
    corrosion: { kind: "on", spell: S.corrosion, color: 2, off: true },
    gutSpray: { kind: "on", spell: S.gutSpray, color: 3, for: TANKS_AND_HEALERS },
    manaVoid: { kind: "now", spell: S.manaVoid, color: 2, for: ["healer", "ranged"] },
    suppression: { kind: "now", spell: S.suppression, color: 3 },
    portalsSoon: { kind: "soon", spell: S.dreamPortal, color: 2 },
    portals: { kind: "now", spell: S.dreamPortal, color: 3 },
    portalsOpen: { kind: "now", spell: S.dreamPortal, color: 4, label: { enGB: "Portals open", deDE: "Portale offen" } },
  },
  shouts: {
    layWaste: { kind: "now", spell: S.layWaste },
    manaVoid: { kind: "move", spell: S.manaVoid },
  },
  start(a) { a.bar("portals"); a.callIn(41, "portalsSoon"); a.bar("skeletonNext", 30); a.bar("abominationNext", 5); },
  hear(a, e) {
    // Each comes sooner than the one before it.
    if (e.e === "spawn" && e.kind === "skeleton") sooner(a, "skeleton");
    else if (e.e === "spawn" && e.kind === "abomination") sooner(a, "abomination");
    else if (heard(e, "spell", S.dreamPortal)) {
      if (!a.once("portals", 10)) return;
      a.call("portals"); a.bar("portals"); a.callIn(41, "portalsSoon");
      a.later("open", 15, () => { a.call("portalsOpen"); a.bar("portalsOpen"); });
    } else if (heard(e, "spell", S.manaVoid)) a.call("manaVoid");
    else if (e.e === "damage" && e.spell === S.manaBurn && a.isMe(e.unit)) { if (a.once("void", 2)) a.shout("manaVoid"); }
    else if (heard(e, "cast", S.suppression)) { if (a.once("suppression", 5)) a.call("suppression"); }
    else if (heard(e, "auraOn", S.layWaste)) { a.shout("layWaste"); a.bar("layWaste"); }
    else if (heard(e, "auraOff", S.layWaste)) a.stop("layWaste");
    else if (e.e !== "aura" || !a.isPlayer(e.unit)) return;
    else if (e.spell === S.gutSpray) { if (!e.on) a.stop("gutSpray", e.unit); else { a.bar("gutSpray", undefined, e.unit); a.together("gutSpray", e.unit, 99, 0.3, (who) => a.call("gutSpray", { who })); } }
    else if (e.spell === S.corrosion) { if (!e.on) a.stop("corrosion", e.unit); else { a.call("corrosion", { who: [e.unit], n: e.stacks ?? 1 }); a.bar("corrosion", undefined, e.unit); } }
    else if (e.spell === S.emeraldVigor && a.isMe(e.unit) && e.on) a.bar("vigor");
  },
};

function sooner(a: Alerts, kind: "skeleton" | "abomination"): void {
  const nth = (a.mem[kind] = (a.mem[kind] ?? 0) + 1);
  a.bar(`${kind}Next`, Math.max(5, 60 - Math.max(0, nth - 2) * (kind === "skeleton" ? 5 : 3)));
}
