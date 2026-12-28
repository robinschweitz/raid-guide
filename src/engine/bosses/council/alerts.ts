// What a boss mod shows of the Blood Prince Council's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheCrimsonHall/BPCouncil.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, type Alerts, type AlertSet } from "../../alerts.ts";
import { COUNCIL } from "./script.ts";

const S = COUNCIL.spells;

export const alerts: AlertSet = {
  berserk: 600,
  range: { yards: 12, for: ["healer", "ranged"] },
  bars: {
    switch: { kind: "next", spell: S.invocationValanar, s: 47, label: { enGB: "Another prince", deDE: "Anderer Prinz" } },
    vortexNext: { kind: "cd", spell: S.shockVortex, s: 16.5 },
    bombNext: { kind: "cd", spell: S.kineticBombTarget, s: 18, for: ["healer", "ranged"] },
    flameNext: { kind: "cd", spell: S.conjureFlame, s: 20 },
    nucleusNext: { kind: "cd", spell: S.shadowResonance, s: 10, off: true },
    sparksNext: { kind: "cd", spell: S.glitteringSparks, s: 20 },
    prison: { kind: "active", spell: S.shadowPrison, s: 10 },
  },
  calls: {
    switchSoon: { kind: "soon", spell: S.invocationValanar, color: 2, label: { enGB: "Another prince soon", deDE: "Gleich ein anderer Prinz" } },
    valanar: { kind: "now", spell: S.invocationValanar, color: 3, label: { enGB: "Now {unit:37970}", deDE: "Jetzt {unit:37970}" } },
    keleseth: { kind: "now", spell: S.invocationKeleseth, color: 3, label: { enGB: "Now {unit:37972}", deDE: "Jetzt {unit:37972}" } },
    taldaram: { kind: "now", spell: S.invocationTaldaram, color: 3, label: { enGB: "Now {unit:37973}", deDE: "Jetzt {unit:37973}" } },
    vortex: { kind: "on", spell: S.shockVortex, color: 3 },
    vortexStrong: { kind: "now", spell: S.empoweredShockVortex, color: 4 },
    bomb: { kind: "now", spell: S.kineticBombTarget, color: 3, for: ["healer", "ranged"] },
    nucleus: { kind: "now", spell: S.shadowResonance, color: 2, off: true },
    flame: { kind: "now", spell: S.conjureFlame, color: 2 },
    flameStrong: { kind: "on", spell: S.conjureEmpoweredFlame, color: 4 },
    sparks: { kind: "on", spell: S.glitteringSparks, color: 2 },
  },
  shouts: {
    vortex: { kind: "you", spell: S.shockVortex },
    vortexNear: { kind: "near", spell: S.shockVortex },
    vortexStrong: { kind: "run", spell: S.empoweredShockVortex },
    flameStrong: { kind: "run", spell: S.conjureEmpoweredFlame, flee: true },
    prison: { kind: "stack", spell: S.shadowPrison },
  },
  start(a) { a.bar("switch"); a.callIn(42, "switchSoon"); },
  hear(a, e) {
    if (heard(e, "auraOn", S.invocationValanar)) turn(a, "valanar");
    else if (heard(e, "auraOn", S.invocationKeleseth)) turn(a, "keleseth");
    else if (heard(e, "auraOn", S.invocationTaldaram)) turn(a, "taldaram");
    else if (e.e === "cast" && e.spell === S.shockVortex) {
      a.bar("vortexNext");
      if (e.target === null || !a.isPlayer(e.target)) return;
      a.call("vortex", { who: [e.target] });
      if (a.isMe(e.target)) a.shout("vortex"); else if (a.near(e.target, 11.11)) a.shout("vortexNear", { who: [e.target] });
    } else if (heard(e, "cast", S.empoweredShockVortex)) { a.call("vortexStrong"); a.shout("vortexStrong"); a.bar("vortexNext"); }
    else if (heard(e, "cast", S.kineticBombTarget)) { a.call("bomb"); a.bar("bombNext", a.big ? 18 : 27); }
    else if (heard(e, "cast", S.conjureFlame)) { a.call("flame"); a.bar("flameNext"); }
    else if (e.e === "cast" && e.spell === S.conjureEmpoweredFlame) a.bar("flameNext");
    else if (e.e === "spell" && e.spell === S.conjureEmpoweredFlame && e.target !== null) { a.call("flameStrong", { who: [e.target] }); if (a.isMe(e.target)) a.shout("flameStrong"); }
    else if (heard(e, "spell", S.shadowResonance)) { a.call("nucleus"); a.bar("nucleusNext"); }
    else if (heard(e, "spell", S.glitteringSparks)) a.bar("sparksNext");
    else if (e.e === "aura" && e.on && e.spell === S.glitteringSparksHit && a.isPlayer(e.unit)) a.together("sparks", e.unit, 99, 1, (who) => a.call("sparks", { who }));
    else if (e.e === "aura" && e.on && e.spell === S.shadowPrisonDamage && a.isMe(e.unit)) {
      a.bar("prison");
      if ((e.stacks ?? 1) >= 6 && a.once("prison", 2)) a.shout("prison", { n: e.stacks ?? 1 });
    }
  },
};

/** The orb passes to another prince. */
function turn(a: Alerts, to: string): void { if (a.once("turn", 5)) { a.call(to); a.bar("switch"); a.callIn(42, "switchSoon"); } }
