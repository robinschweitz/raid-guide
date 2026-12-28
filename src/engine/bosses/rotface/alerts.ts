// What a boss mod shows of Rotface's fight (engine/alerts.ts).
// Values: DBM-Icecrown/ThePlagueworks/Rotface.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS, type AlertSet } from "../../alerts.ts";
import { ROTFACE } from "./script.ts";

const S = ROTFACE.spells;

export const alerts: AlertSet = {
  range: { yards: { heroic: 8 }, for: ["healer", "ranged"] },
  bars: {
    sticky: { kind: "next", spell: S.stickyOoze, s: 16, for: TANKS },
    flood: { kind: "next", spell: S.oozeFlood, s: 20 },
    spray: { kind: "next", spell: S.slimeSpray, s: 21 },
    infection: { kind: "target", spell: S.mutatedInfection, s: 12 },
    explosion: { kind: "cast", spell: S.unstableExplosion, s: 4 },
    vileGas: { kind: "next", spell: S.vileGas, s: 30 },
  },
  calls: {
    spray: { kind: "now", spell: S.slimeSpray, color: 2 },
    infection: { kind: "on", spell: S.mutatedInfection, color: 4 },
    radiating: { kind: "now", spell: S.radiatingOoze, color: 3 },
    little: { kind: "now", spell: S.weakRadiatingOoze, color: 1, label: { enGB: "New: {unit:36897}", deDE: "Neu: {unit:36897}" } },
    sticky: { kind: "now", spell: S.stickyOoze, color: 1 },
    unstable: { kind: "now", spell: S.unstableOoze, color: 2, label: { enGB: "{spell:69558} (%n)", deDE: "{spell:69558} (%n)" } },
    vileGas: { kind: "on", spell: S.vileGas, color: 3 },
  },
  shouts: {
    infection: { kind: "you", spell: S.mutatedInfection, flee: true },
    sticky: { kind: "move", spell: S.stickyOoze },
    explosion: { kind: "run", spell: S.unstableExplosion },
    spray: { kind: "now", spell: S.slimeSpray, off: true },
    radiating: { kind: "now", spell: S.radiatingOoze, for: ["healer", "melee", "ranged"] },
    little: { kind: "run", spell: S.weakRadiatingOoze, label: { enGB: "{unit:36897} is hitting you!", deDE: "{unit:36897} schlägt dich!" } },
    vileGas: { kind: "you", spell: S.vileGas },
  },
  start(a) { a.bar("flood", 8); if (a.heroic) { a.bar("vileGas", 32); } },
  hear(a, e) {
    // "Good news, everyone! I've fixed the poison slime pipes!"
    if (heard(e, "spell", S.oozeFlood)) a.bar("flood");
    else if (heard(e, "cast", S.slimeSpray)) { a.bar("spray"); a.call("spray"); a.shout("spray"); }
    else if (heard(e, "cast", S.stickyOoze)) { a.bar("sticky"); a.call("sticky"); }
    else if (heard(e, "cast", S.unstableExplosion)) { a.bar("explosion"); a.later("explosion", 4, () => a.shout("explosion")); }
    else if (e.e === "damage" && a.isMe(e.unit)) {
      if (e.spell === S.radiatingHit) { if (a.once("radiating", 2)) a.shout("radiating"); }
      else if (e.spell === 6603 && a.kind(e.source) === "littleOoze" && a.once("little", 4)) a.shout("little");
    } else if (e.e !== "aura") return;
    else if (e.spell === S.mutatedInfection) {
      if (!e.on) { a.stop("infection", e.unit); a.call("little"); return; }
      a.call("infection", { who: [e.unit] }); a.bar("infection", undefined, e.unit);
      if (a.isMe(e.unit)) a.shout("infection");
    } else if (!e.on) return;
    else if (e.spell === S.stickyOozeHit) { if (a.isMe(e.unit)) a.shout("sticky"); }
    else if (e.spell === S.radiatingOoze) a.call("radiating");
    else if (e.spell === S.unstableOoze) a.call("unstable", { n: e.stacks ?? 1 });
    else if (e.spell === S.vileGas && a.isPlayer(e.unit)) { if (a.isMe(e.unit)) a.shout("vileGas"); if (a.once("vileGas", 5)) a.bar("vileGas"); a.together("vileGas", e.unit, 99, 2.5, (who) => a.call("vileGas", { who })); }
  },
};
