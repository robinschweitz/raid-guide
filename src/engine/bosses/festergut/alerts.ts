// What a boss mod shows of Festergut's fight (engine/alerts.ts).
// Values: DBM-Icecrown/ThePlagueworks/Festergut.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { FESTERGUT } from "./script.ts";

const S = FESTERGUT.spells;

export const alerts: AlertSet = {
  berserk: 300,
  range: { yards: 8, for: ["healer", "ranged"] },
  bars: {
    spore: { kind: "active", spell: S.gasSporeAura, s: 12 },
    vileGas: { kind: "active", spell: S.vileGas, s: 6, for: ["healer", "ranged"] },
    // Every third casting is followed by a longer pause.
    sporeNext: { kind: "next", spell: S.gasSporeAura, s: 40 },
    pungentNext: { kind: "next", spell: S.pungentBlight, s: 33 },
    inhaleNext: { kind: "next", spell: S.inhaledBlight, s: 34 },
    bloat: { kind: "target", spell: S.gastricBloat, s: 100, for: TANKS_AND_HEALERS },
    bloatNext: { kind: "cd", spell: S.gastricBloat, s: 11, for: TANKS_AND_HEALERS },
    gooNext: { kind: "cd", spell: S.malleableGoo, s: 15 },
  },
  calls: {
    inhaled: { kind: "now", spell: S.inhaledBlight, color: 3, label: { enGB: "{spell:69166} (%n)", deDE: "{spell:69166} (%n)" } },
    bloat: { kind: "on", spell: S.gastricBloat, color: 2, for: TANKS_AND_HEALERS },
    spore: { kind: "on", spell: S.gasSporeAura, color: 4 },
    vileGas: { kind: "on", spell: S.vileGas, color: 3 },
    goo: { kind: "now", spell: S.malleableGoo, color: 4 },
  },
  shouts: {
    pungent: { kind: "now", spell: S.pungentBlight },
    spore: { kind: "you", spell: S.gasSporeAura },
    vileGas: { kind: "you", spell: S.vileGas },
    bloat: { kind: "stack", spell: S.gastricBloat },
    inhaled: { kind: "stack", spell: S.inhaledBlight, for: TANKS },
    goo: { kind: "now", spell: S.malleableGoo, off: true },
  },
  start(a) { a.bar("inhaleNext"); a.bar("sporeNext", 20); if (a.heroic) a.bar("gooNext"); },
  hear(a, e) {
    if (heard(e, "cast", S.pungentBlight)) { a.shout("pungent"); a.bar("inhaleNext", 38); }
    else if (heard(e, "spell", S.malleableGoo)) { if (a.once("goo", 5)) { a.call("goo"); a.shout("goo"); a.bar("gooNext"); } }
    else if (heard(e, "spell", S.gasSpore)) { a.mem.spores = (a.mem.spores ?? 0) + 1; a.bar("sporeNext", a.mem.spores % 3 ? 40 : 50); }
    else if (e.e !== "aura" || !e.on) return;
    else if (e.spell === S.gasSporeAura && a.isPlayer(e.unit)) { if (a.isMe(e.unit)) a.shout("spore"); a.together("spore", e.unit, a.big ? 3 : 2, 0.3, (who) => { a.call("spore", { who }); a.bar("spore"); }); }
    else if (e.spell === S.inhaledBlight) {
      const n = e.stacks ?? 1;
      a.call("inhaled", { n });
      if (n >= 3) { a.shout("inhaled", { n }); a.bar("pungentNext"); } else a.bar("inhaleNext");
    } else if (e.spell === S.gastricBloat) {
      const n = e.stacks ?? 1;
      a.call("bloat", { who: [e.unit], n }); a.bar("bloat", undefined, e.unit); a.bar("bloatNext");
      if (a.isMe(e.unit) && n >= 9) a.shout("bloat", { n });
    } else if (e.spell === S.vileGas && a.isPlayer(e.unit)) { if (a.isMe(e.unit)) a.shout("vileGas"); a.together("vileGas", e.unit, 99, 0.8, (who) => { a.call("vileGas", { who }); a.bar("vileGas"); }); }
  },
};
