// What a boss mod shows of Professor Putricide's fight (engine/alerts.ts).
// Values: DBM-Icecrown/ThePlagueworks/Putricide.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS, TANKS_AND_HEALERS, type Alerts, type AlertSet } from "../../alerts.ts";
import { PUTRICIDE } from "./script.ts";

const S = PUTRICIDE.spells;

export const alerts: AlertSet = {
  berserk: 600,
  bars: {
    bloat: { kind: "target", spell: S.bloat, s: 20 },
    puddle: { kind: "cd", spell: S.slimePuddle, s: 35 },
    experiment: { kind: "next", spell: S.unstableExperiment, s: 38 },
    bomb: { kind: "next", spell: S.gasBomb, s: 35.5 },
    goo: { kind: "cd", spell: S.malleableGoo, s: 25 },
    tearGas: { kind: "active", spell: S.tearGasAura, s: 16 },
    potions: { kind: "active", spell: S.guzzlePotions, s: 10 },
    plagueNext: { kind: "cd", spell: S.mutatedPlague, s: 10 },
    unboundNext: { kind: "next", spell: S.unboundPlague, s: 90 },
    unbound: { kind: "active", spell: S.unboundPlague, s: 12 },
    slash: { kind: "target", spell: S.mutatedSlash, s: 20 },
    regurgitated: { kind: "target", spell: S.regurgitatedOoze, s: 20 },
  },
  calls: {
    puddle: { kind: "now", spell: S.slimePuddle, color: 2 },
    experimentSoon: { kind: "soon", spell: S.unstableExperiment, color: 3 },
    experiment: { kind: "now", spell: S.unstableExperiment, color: 4 },
    adhesive: { kind: "on", spell: S.adhesive, color: 3 },
    bloat: { kind: "on", spell: S.bloat, color: 3 },
    phaseTwoSoon: { kind: "soon", spell: S.tearGas, color: 2, label: { enGB: "Phase 2 soon", deDE: "Gleich Phase 2" } },
    change: { kind: "now", spell: S.tearGas, color: 2 },
    changeHeroic: { kind: "now", spell: S.createConcoction, color: 4 },
    goo: { kind: "now", spell: S.malleableGoo, color: 2 },
    bomb: { kind: "now", spell: S.gasBomb, color: 3 },
    phaseThreeSoon: { kind: "soon", spell: S.tearGas, color: 2, label: { enGB: "Phase 3 soon", deDE: "Gleich Phase 3" } },
    plague: { kind: "on", spell: S.mutatedPlague, color: 2, for: TANKS_AND_HEALERS },
    unbound: { kind: "on", spell: S.unboundPlague, color: 3 },
  },
  shouts: {
    adhesive: { kind: "you", spell: S.adhesive },
    bloat: { kind: "you", spell: S.bloat, flee: true },
    adhesiveOther: { kind: "on", spell: S.adhesive, off: true },
    bloatOther: { kind: "on", spell: S.bloat, off: true },
    goo: { kind: "you", spell: S.malleableGoo },
    gooNear: { kind: "near", spell: S.malleableGoo },
    gooCast: { kind: "now", spell: S.malleableGoo, off: true },
    bomb: { kind: "now", spell: S.gasBomb, for: TANKS },
    oozeVariable: { kind: "you", spell: S.oozeVariable },
    gasVariable: { kind: "you", spell: S.gasVariable },
    unbound: { kind: "you", spell: S.unboundPlague },
  },
  start(a) {
    a.mem.phase = 1;
    a.bar("puddle", 10); a.bar("experiment", 30); a.callIn(25, "experimentSoon");
    if (a.heroic) a.bar("unboundNext", 20);
  },
  hear(a, e) {
    if (heard(e, "cast", S.unstableExperiment)) { a.call("experiment"); a.bar("experiment"); a.callIn(33, "experimentSoon"); }
    else if (heard(e, "cast", S.tearGas) || heard(e, "spell", S.tearGas)) { if (a.once("change", 10)) { a.call("change"); pause(a); } }
    else if (e.e === "say" && a.kind(e.unit) === "boss") {
      if (e.text === PUTRICIDE.texts.heroicTransition) { a.call("changeHeroic"); pause(a); }
      // In heroic mode the potion's effect begins the next phase.
      else if (a.heroic && (e.text === PUTRICIDE.texts.transform1 || e.text === PUTRICIDE.texts.transform2)) nextPhase(a);
    } else if (heard(e, "cast", S.createConcoction, S.guzzlePotions)) a.bar("potions", e.e === "cast" ? e.ms / 1000 + 2.5 : undefined);
    else if (heard(e, "spell", S.slimePuddle)) { if (a.once("puddle", 5)) { a.call("puddle"); a.bar("puddle", a.mem.phase === 3 ? 20 : 35); } }
    else if (heard(e, "spell", S.gasBomb)) { if (a.once("bomb", 5)) { a.call("bomb"); a.shout("bomb"); a.bar("bomb"); } }
    else if (e.e === "spell" && e.spell === S.malleableGoo) {
      if (a.once("goo", 5)) { a.call("goo"); a.shout("gooCast"); a.bar("goo", a.heroic ? 20 : 25); }
      if (a.isMe(e.target)) a.shout("goo"); else if (a.near(e.target, 11.11)) a.shout("gooNear");
    } else if (heard(e, "spell", S.unboundPlague)) a.bar("unboundNext");
    else if (e.e !== "aura") return;
    else if (!e.on) {
      if (e.spell === S.bloat) a.stop("bloat", e.unit);
      else if (e.spell === S.unboundPlague) { if (a.isMe(e.unit)) a.stop("unbound"); }
      else if (e.spell === S.tearGasAura) { if (a.isPlayer(e.unit) && a.once("tear gas", 5)) nextPhase(a); }
      else if (e.spell === S.regurgitatedOoze) a.stop("regurgitated", e.unit);
      else if (e.spell === S.mutatedSlash) a.stop("slash", e.unit);
    } else if (e.spell === S.adhesive) { if (!a.isPlayer(e.unit)) return; a.call("adhesive", { who: [e.unit] }); a.shout("adhesiveOther", { who: [e.unit] }); if (a.isMe(e.unit)) a.shout("adhesive"); }
    else if (heard(e, "auraOn", S.bloat)) { a.call("bloat", { who: [e.unit] }); a.shout("bloatOther", { who: [e.unit] }); a.bar("bloat", undefined, e.unit); if (a.isMe(e.unit)) a.shout("bloat"); }
    else if (e.spell === S.tearGasAura) { if (a.once("in tear gas", 10)) a.bar("tearGas"); }
    else if (e.spell === S.mutatedPlague) { a.call("plague", { who: [e.unit], n: e.stacks ?? 1 }); a.bar("plagueNext"); }
    else if (e.spell === S.mutatedSlash) a.bar("slash", undefined, e.unit);
    else if (e.spell === S.regurgitatedOoze) a.bar("regurgitated", undefined, e.unit);
    else if (e.spell === S.oozeVariable) { if (a.isMe(e.unit)) a.shout("oozeVariable"); }
    else if (e.spell === S.gasVariable) { if (a.isMe(e.unit)) a.shout("gasVariable"); }
    else if (e.spell === S.unboundPlague) { a.call("unbound", { who: [e.unit] }); if (a.isMe(e.unit)) { a.shout("unbound"); a.bar("unbound"); } }
  },
  watch(a) {
    const hp = a.health("boss");
    if (a.mem.phase === 1 && !a.mem.two && hp <= 0.83) { a.mem.two = 1; a.call("phaseTwoSoon"); }
    else if (a.mem.phase === 2 && !a.mem.three && hp <= 0.38) { a.mem.three = 1; a.call("phaseThreeSoon"); }
  },
};

/** Between two phases nothing of the last one comes any more. */
function pause(a: Alerts): void { a.uncall("experimentSoon"); for (const key of ["experiment", "goo", "puddle", "bomb", "unboundNext"]) a.stop(key); }
function nextPhase(a: Alerts): void {
  a.mem.phase = (a.mem.phase ?? 1) + 1;
  const h = a.heroic;
  if (a.mem.phase === 2) { const s = h ? 37 : 25; a.callIn(s - 5, "experimentSoon"); a.bar("experiment", s); a.bar("puddle", h ? 23 : 14); a.bar("goo", h ? 17 : 10); a.bar("bomb", h ? 30 : 19); }
  else if (a.mem.phase === 3) { a.bar("puddle", h ? 23 : 21); a.bar("goo", 27); a.bar("bomb", 23); }
  if (h) a.bar("unboundNext", 75);
}
