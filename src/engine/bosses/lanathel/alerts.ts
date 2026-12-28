// What a boss mod shows of Blood-Queen Lana'thel's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheCrimsonHall/Lanathel.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { LANATHEL } from "./script.ts";

const S = LANATHEL.spells;

export const alerts: AlertSet = {
  berserk: 320,
  range: { yards: 8, for: ["healer", "ranged"] },
  bars: {
    firstBite: { kind: "cast", spell: S.bite, s: 15 },
    terrorNext: { kind: "next", spell: S.inciteTerror, s: 100 },
    terror: { kind: "active", spell: S.inciteTerror, s: 4 },
    whirl: { kind: "active", spell: S.bloodboltWhirl, s: 6 },
    pactNext: { kind: "next", spell: S.pact, s: 30 },
    shadowsNext: { kind: "next", spell: S.swarmingShadows, s: 30.5 },
    thirst: { kind: "cast", spell: S.bloodthirst, s: 15 },
    essence: { kind: "active", spell: S.essence, s: 75 },
  },
  calls: {
    terror: { kind: "now", spell: S.inciteTerror, color: 3 },
    thirstSoon: { kind: "soon", spell: S.bloodthirst, color: 3 },
    mirror: { kind: "on", spell: S.mirrorVisual, color: 3, for: TANKS_AND_HEALERS },
    shadows: { kind: "on", spell: S.swarmingShadows, color: 4 },
    bite: { kind: "on", spell: S.bite, color: 2 },
    frenzy: { kind: "on", spell: S.frenzy, color: 4 },
    pact: { kind: "on", spell: S.pact, color: 4 },
  },
  shouts: {
    whirl: { kind: "now", spell: S.bloodboltWhirl },
    pact: { kind: "you", spell: S.pact },
    essence: { kind: "you", spell: S.essence },
    thirst: { kind: "you", spell: S.bloodthirst },
    shadows: { kind: "you", spell: S.swarmingShadows },
    patch: { kind: "move", spell: S.swarmingPatch },
    frenzy: { kind: "on", spell: S.frenzy, for: TANKS },
  },
  start(a) { a.bar("firstBite"); a.bar("pactNext", 16); a.bar("shadowsNext"); a.bar("terrorNext", a.big ? 127 : 124); },
  hear(a, e) {
    if (e.e === "aura" && e.on && e.spell === S.pact) {
      if (a.isMe(e.unit)) a.shout("pact");
      if (a.once("pact bar", 5)) a.bar("pactNext");
      a.together("pact", e.unit, a.big ? 3 : 2, 0.3, (who) => a.call("pact", { who }));
    } else if (heard(e, "auraOn", S.mirrorVisual)) { if (e.e === "aura") a.call("mirror", { who: [e.unit] }); }
    else if (heard(e, "auraOn", S.bloodthirst)) { if (e.e === "aura" && a.isMe(e.unit)) { a.shout("thirst"); a.bar("thirst", a.big ? 10 : 15); } }
    else if (heard(e, "auraOff", S.bloodthirst)) { if (e.e === "aura" && a.isMe(e.unit)) a.stop("thirst"); }
    else if (heard(e, "auraOn", S.essence, S.essenceBiter)) {
      if (e.e !== "aura" || !a.isMe(e.unit) || !a.once("essence", 2)) return;
      const s = a.big ? 60 : 75;
      a.shout("essence"); a.bar("essence", s); a.callIn(s - 5, "thirstSoon");
    } else if (heard(e, "auraOn", S.frenzy)) { if (e.e === "aura") { a.call("frenzy", { who: [e.unit] }); a.shout("frenzy", { who: [e.unit] }); } }
    else if (e.e === "spell" && e.spell === S.bite && e.target !== null) a.call("bite", { who: [e.target] });
    else if (heard(e, "auraOn", S.swarmingShadows)) { if (e.e === "aura") { a.call("shadows", { who: [e.unit] }); a.bar("shadowsNext"); if (a.isMe(e.unit)) a.shout("shadows"); } }
    else if (e.e === "damage" && e.spell === S.swarmingPatch && a.isMe(e.unit)) { if (a.once("patch", 2)) a.shout("patch"); }
    else if (heard(e, "spell", S.inciteTerror)) { a.call("terror"); a.bar("terror"); a.bar("terrorNext", a.big ? 100 : 120); a.bar("shadowsNext", 42); a.bar("pactNext", 40); }
    else if (heard(e, "spell", S.bloodboltWhirl)) { a.shout("whirl"); a.bar("whirl"); }
  },
};
