// What a boss mod shows of Halion's fight (engine/alerts.ts).
// Values: DBM-ChamberOfAspects/Ruby/Halion.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS_AND_HEALERS, type Alerts, type AlertSet } from "../../alerts.ts";
import { HALION } from "./script.ts";

const S = HALION.spells;

export const alerts: AlertSet = {
  berserk: 480,
  bars: {
    breathNext: { kind: "cd", spell: S.flameBreath, s: 10, for: TANKS_AND_HEALERS },
    darkBreathNext: { kind: "cd", spell: S.darkBreath, s: 10, for: TANKS_AND_HEALERS },
    fireNext: { kind: "next", spell: S.combustion, s: 25 },
    soulNext: { kind: "next", spell: S.consumption, s: 25 },
    meteor: { kind: "cast", spell: S.meteor, s: 7 },
    meteorNext: { kind: "next", spell: S.meteor, s: 40 },
    cutterSoon: { kind: "cast", spell: S.cutter, s: 5 },
    cutter: { kind: "active", spell: S.cutter, s: 10 },
    cutterNext: { kind: "cd", spell: S.cutter, s: 15 },
  },
  calls: {
    phaseTwoSoon: { kind: "soon", spell: S.phasing, color: 2, label: { enGB: "Phase 2 soon", deDE: "Gleich Phase 2" } },
    phaseThreeSoon: { kind: "soon", spell: S.division, color: 2, label: { enGB: "Phase 3 soon", deDE: "Gleich Phase 3" } },
    phaseTwo: { kind: "phase", spell: S.phasing, color: 2, s: 2 },
    phaseThree: { kind: "phase", spell: S.division, color: 2, s: 3 },
    fire: { kind: "on", spell: S.combustion, color: 4 },
    soul: { kind: "on", spell: S.consumption, color: 4 },
    meteor: { kind: "now", spell: S.meteor, color: 3 },
    breath: { kind: "now", spell: S.flameBreath, color: 2, for: TANKS_AND_HEALERS },
    darkBreath: { kind: "now", spell: S.darkBreath, color: 2, for: TANKS_AND_HEALERS },
    cutter: { kind: "cast", spell: S.cutter, color: 4, s: 5 },
  },
  shouts: {
    soul: { kind: "run", spell: S.consumption, flee: true },
    fire: { kind: "run", spell: S.combustion, flee: true },
    fireGround: { kind: "move", spell: S.meteorFire },
    cutter: { kind: "now", spell: S.cutter },
  },
  start(a) { a.mem.phase = 1; a.bar("meteorNext", 20); a.bar("fireNext", 15); a.bar("breathNext", 10); },
  hear(a, e) {
    if (heard(e, "cast", S.flameBreath)) { a.call("breath"); a.bar("breathNext"); }
    else if (heard(e, "cast", S.darkBreath)) { a.call("darkBreath"); a.bar("darkBreathNext"); }
    else if (e.e === "spell" && e.spell === S.combustion && e.target !== null) { a.call("fire", { who: [e.target] }); a.bar("fireNext"); a.mem.fire = a.now + 25000; if (a.isMe(e.target)) a.shout("fire"); }
    else if (e.e === "spell" && e.spell === S.consumption && e.target !== null) { a.call("soul", { who: [e.target] }); a.bar("soulNext"); if (a.isMe(e.target)) a.shout("soul"); }
    else if (e.e === "damage" && a.isMe(e.unit) && (e.spell === S.meteorFire || e.spell === S.flame)) { if (a.once("fire", 2)) a.shout("fireGround"); }
    else if (e.e !== "say") return;
    else if (a.kind(e.unit) === "boss") {
      if (e.text === HALION.texts.meteor) { a.call("meteor"); a.bar("meteor"); a.bar("meteorNext"); a.mem.meteor = a.now + 40000; }
      else if (e.text === HALION.texts.phaseTwo) {
        a.mem.phase = 2; a.mem.away = a.now;
        a.call("phaseTwo"); a.stop("breathNext"); a.stop("meteorNext"); a.stop("fireNext");
        a.bar("darkBreathNext", 14); a.bar("soulNext", 23); a.bar("cutterNext", 24);
      }
    } else if (a.kind(e.unit) === "twilight") {
      if (e.text === HALION.twilightTexts.warn) {
        a.call("cutter"); a.stop("cutterNext"); a.bar("cutterSoon");
        a.later("cutter", 5, () => { a.shout("cutter"); a.bar("cutter"); });
        a.barIn(15, "cutterNext");
      } else if (e.text === HALION.twilightTexts.phaseThree) { a.mem.phase = 3; a.call("phaseThree"); back(a, "meteor"); back(a, "fire"); }
    }
  },
  watch(a) {
    if (a.mem.phase === 1 && !a.mem.two && a.health("boss") <= 0.79) { a.mem.two = 1; a.call("phaseTwoSoon"); }
    else if (a.mem.phase === 2 && !a.mem.three && a.health("twilight") <= 0.54) { a.mem.three = 1; a.call("phaseThreeSoon"); }
  },
};

/** What he had coming as he left waits for him: it comes 10 s later than it still had when he went. */
function back(a: Alerts, what: "meteor" | "fire"): void {
  const due = a.mem[what], away = a.mem.away;
  if (due !== undefined && away !== undefined) a.bar(`${what}Next`, Math.max(0, due - away) / 1000 + 10);
}
