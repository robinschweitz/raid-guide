// What a boss mod shows of Sindragosa's fight (engine/alerts.ts).
// Values: DBM-Icecrown/FrostwingHalls/Sindragosa.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { SINDRAGOSA } from "./script.ts";

const S = SINDRAGOSA.spells;

export const alerts: AlertSet = {
  berserk: 600,
  range: { yards: { normal: 10, heroic: 20 }, for: ["healer", "ranged"] },
  bars: {
    air: { kind: "next", spell: S.iceTomb, s: 110, label: { enGB: "Air phase", deDE: "Luftphase" } },
    ground: { kind: "next", spell: S.iceTomb, s: 41, label: { enGB: "She lands", deDE: "Sie landet" } },
    breathNext: { kind: "next", spell: S.frostBreath, s: 22, for: TANKS_AND_HEALERS },
    cold: { kind: "cast", spell: S.blisteringCold, s: 6 },
    coldNext: { kind: "cd", spell: S.blisteringCold, s: 83 },
    beaconNext: { kind: "next", spell: S.frostBeacon, s: 16 },
    chilled: { kind: "active", spell: S.chilled, s: 8, for: ["tank", "melee"] },
    unchained: { kind: "active", spell: S.unchainedMagic, s: 30 },
    unchainedNext: { kind: "cd", spell: S.unchainedMagic, s: 55 },
    instability: { kind: "active", spell: S.instability, s: 5 },
    buffet: { kind: "active", spell: S.buffetStack, s: 8 },
    buffetNext: { kind: "next", spell: S.buffetStack, s: 6 },
  },
  calls: {
    air: { kind: "phase", spell: S.iceTomb, color: 2, label: { enGB: "Air phase", deDE: "Luftphase" } },
    groundSoon: { kind: "soon", spell: S.iceTomb, color: 2, label: { enGB: "She lands soon", deDE: "Sie landet gleich" } },
    phaseTwoSoon: { kind: "soon", spell: S.mysticBuffet, color: 2, label: { enGB: "Phase 2 soon", deDE: "Gleich Phase 2" } },
    phaseTwo: { kind: "phase", spell: S.mysticBuffet, color: 2, s: 2 },
    unchained: { kind: "on", spell: S.unchainedMagic, color: 2, for: ["healer", "ranged"] },
    beacon: { kind: "on", spell: S.frostBeacon, color: 4 },
    breath: { kind: "now", spell: S.frostBreath, color: 2, for: TANKS_AND_HEALERS },
    grip: { kind: "now", spell: S.icyGrip, color: 3 },
  },
  shouts: {
    unchained: { kind: "you", spell: S.unchainedMagic },
    beacon: { kind: "you", spell: S.frostBeacon },
    instability: { kind: "stack", spell: S.instability },
    chilled: { kind: "stack", spell: S.chilled },
    buffet: { kind: "stack", spell: S.buffetStack, off: true },
    cold: { kind: "run", spell: S.blisteringCold, flee: true },
  },
  start(a) { a.mem.phase = 1; a.bar("air", 50); a.bar("coldNext", 24); },
  hear(a, e) {
    if (e.e === "say" && a.kind(e.unit) === "boss") {
      if (e.text === SINDRAGOSA.texts.air) {
        a.call("air"); a.stop("breathNext");
        a.bar("unchainedNext"); a.bar("coldNext", 101); a.bar("air"); a.bar("ground"); a.callIn(36, "groundSoon");
      } else if (e.text === SINDRAGOSA.texts.phaseTwo) {
        a.mem.phase = 2;
        a.call("phaseTwo"); a.stop("air"); a.stop("ground"); a.uncall("groundSoon"); a.bar("beaconNext", 7); a.bar("coldNext", 54);
      }
    } else if (heard(e, "cast", S.frostBreath, S.frostBreath2)) { a.call("breath"); a.bar("breathNext"); }
    else if (heard(e, "spell", S.icyGrip)) { if (a.once("grip", 5)) { a.call("grip"); a.shout("cold"); a.bar("cold"); if (a.mem.phase === 2) a.bar("coldNext"); else a.stop("coldNext"); } }
    else if (e.e !== "aura" || !e.on || !a.isPlayer(e.unit)) return;
    else if (e.spell === S.frostBeacon) {
      if (a.isMe(e.unit)) a.shout("beacon");
      if (a.mem.phase === 2) a.bar("beaconNext");
      a.together("beacon", e.unit, a.mem.phase === 2 ? 1 : a.big ? (a.heroic ? 6 : 5) : 2, 0.3, (who) => a.call("beacon", { who }));
    } else if (e.spell === S.unchainedMagic) {
      if (a.isMe(e.unit)) { a.shout("unchained"); a.bar("unchained"); }
      a.together("unchained", e.unit, a.big ? 6 : 2, 0.3, (who) => a.call("unchained", { who }));
    } else if (!a.isMe(e.unit)) return;
    else if (e.spell === S.instability) { a.bar("instability"); if ((e.stacks ?? 1) >= 4) a.shout("instability", { n: e.stacks ?? 1 }); }
    else if (e.spell === S.chilled) { a.bar("chilled"); if ((e.stacks ?? 1) >= 4) a.shout("chilled", { n: e.stacks ?? 1 }); }
    else if (e.spell === S.buffetStack) { a.bar("buffet"); a.bar("buffetNext"); if ((e.stacks ?? 1) >= 5) a.shout("buffet", { n: e.stacks ?? 1 }); }
  },
  watch(a) { if (a.mem.phase === 1 && !a.mem.two && a.health("boss") <= 0.38) { a.mem.two = 1; a.call("phaseTwoSoon"); } },
};
