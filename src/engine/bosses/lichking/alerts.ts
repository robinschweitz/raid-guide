// What a boss mod shows of the Lich King's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheFrozenThrone/LichKing.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { HEALERS, TANKS_AND_HEALERS, type Alerts, type AlertSet } from "../../alerts.ts";
import { LICH_KING } from "./script.ts";

const S = LICH_KING.spells;

export const alerts: AlertSet = {
  berserk: 900,
  bars: {
    change: { kind: "active", spell: S.winter, s: 62, label: { enGB: "Next phase", deDE: "Nächste Phase" } },
    spiritNext: { kind: "cd", spell: S.ragingSpirit, s: 20 },
    horrorNext: { kind: "next", spell: S.horror, s: 60, label: { enGB: "{unit:37698}", deDE: "{unit:37698}" } },
    ghoulsNext: { kind: "next", spell: S.ghouls, s: 30, label: { enGB: "{unit:37695}", deDE: "{unit:37695}" } },
    infestNext: { kind: "cd", spell: S.infest, s: 22.5, for: HEALERS },
    plagueNext: { kind: "cd", spell: S.plague, s: 30 },
    plagueCure: { kind: "target", spell: S.plague, s: 5, for: HEALERS, off: true },
    enrageNext: { kind: "cd", spell: S.enrage, s: 20, for: ["tank", "hunter"] },
    trapNext: { kind: "cd", spell: S.shadowTrap, s: 15.5 },
    valkyrNext: { kind: "cd", spell: S.valkyr, s: 45, label: { enGB: "{unit:36609} CD", deDE: "{unit:36609} CD" } },
    reaper: { kind: "target", spell: S.soulReaper, s: 5.1, for: TANKS_AND_HEALERS },
    reaperNext: { kind: "cd", spell: S.soulReaper, s: 30.5, for: TANKS_AND_HEALERS },
    defileNext: { kind: "cd", spell: S.defile, s: 32.5 },
    harvest: { kind: "target", spell: S.harvestSoul, s: 6 },
    harvestNext: { kind: "cd", spell: S.harvestSoul, s: 75 },
    vileNext: { kind: "next", spell: S.vileSpirits, s: 30.5 },
    restore: { kind: "cast", spell: S.restoreSouls, s: 40 },
  },
  calls: {
    winter: { kind: "now", spell: S.winter, color: 3 },
    quake: { kind: "now", spell: S.quake, color: 4 },
    spirit: { kind: "on", spell: S.ragingSpirit, color: 3 },
    horrorSoon: { kind: "soon", spell: S.horror, color: 2, label: { enGB: "{unit:37698} soon", deDE: "Gleich {unit:37698}" } },
    horror: { kind: "now", spell: S.horror, color: 3, label: { enGB: "{unit:37698}", deDE: "{unit:37698}" } },
    ghouls: { kind: "now", spell: S.ghouls, color: 2, label: { enGB: "{unit:37695}", deDE: "{unit:37695}" } },
    plague: { kind: "on", spell: S.plague, color: 4 },
    plagueJump: { kind: "on", spell: S.plagueJump, color: 4, label: { enGB: "{spell:70337} jumps to %s", deDE: "{spell:70337} springt auf %s" } },
    infest: { kind: "now", spell: S.infest, color: 3, for: HEALERS },
    enrage: { kind: "now", spell: S.enrage, color: 3, for: ["tank", "healer", "hunter"] },
    trap: { kind: "on", spell: S.shadowTrap, color: 3 },
    phaseTwoSoon: { kind: "soon", spell: S.quake, color: 1, label: { enGB: "Phase 2 soon", deDE: "Gleich Phase 2" } },
    phaseThreeSoon: { kind: "soon", spell: S.quake, color: 1, label: { enGB: "Phase 3 soon", deDE: "Gleich Phase 3" } },
    valkyr: { kind: "now", spell: S.valkyr, color: 3, label: { enGB: "{unit:36609}", deDE: "{unit:36609}" } },
    grabbed: { kind: "on", spell: S.valkyr, color: 4, label: { enGB: "Grabbed: %s", deDE: "Gepackt: %s" } },
    defileSoon: { kind: "soon", spell: S.defile, color: 3 },
    defile: { kind: "on", spell: S.defile, color: 4 },
    reaper: { kind: "on", spell: S.soulReaper, color: 4, for: TANKS_AND_HEALERS },
    harvest: { kind: "on", spell: S.harvestSoul, color: 4 },
    vile: { kind: "now", spell: S.vileSpirits, color: 2 },
    restore: { kind: "cast", spell: S.restoreSouls, color: 2, s: 40 },
  },
  shouts: {
    plague: { kind: "you", spell: S.plague },
    trap: { kind: "you", spell: S.shadowTrap },
    trapNear: { kind: "near", spell: S.shadowTrap },
    spirit: { kind: "you", spell: S.ragingSpirit },
    grabbed: { kind: "you", spell: S.valkyr, label: { enGB: "A Val'kyr has grabbed you!", deDE: "Eine Val'kyr hat dich gepackt!" } },
    defile: { kind: "you", spell: S.defile, flee: true },
    defileNear: { kind: "near", spell: S.defile },
    inDefile: { kind: "move", spell: S.defile },
    reaper: { kind: "you", spell: S.soulReaper },
    reaperOther: { kind: "on", spell: S.soulReaper, for: ["tank"] },
    harvest: { kind: "you", spell: S.harvestSoul },
    harvestAll: { kind: "now", spell: S.harvestSouls },
    winter: { kind: "move", spell: S.winter },
    infest: { kind: "now", spell: S.infest, off: true },
  },
  start(a) {
    a.mem.phase = 1;
    a.bar("horrorNext", 15); a.callIn(10, "horrorSoon"); a.bar("ghoulsNext", 10); a.bar("infestNext", 5); a.bar("plagueNext", 27);
    if (a.heroic) a.bar("trapNext");
  },
  hear(a, e) {
    if (e.e === "cast") {
      if (e.spell === S.winter) {
        a.call("winter"); quiet(a);
        a.bar("change"); a.bar("spiritNext", 4);
      } else if (e.spell === S.quake) { a.call("quake"); quiet(a); a.stop("spiritNext"); nextPhase(a); }
      else if (e.spell === S.horror) { a.call("horror"); a.bar("horrorNext"); a.callIn(55, "horrorSoon"); }
      else if (e.spell === S.ghouls) { a.call("ghouls"); a.bar("ghoulsNext"); }
      else if (e.spell === S.infest) { a.call("infest"); a.shout("infest"); a.bar("infestNext"); }
      else if (e.spell === S.enrage) { a.call("enrage"); a.bar("enrageNext"); }
      else if (e.spell === S.vileSpirits) { a.call("vile"); a.bar("vileNext"); }
      else if (e.spell === S.defile) {
        a.bar("defileNext"); a.callIn(27, "defileSoon");
        if (e.target === null) return;
        a.call("defile", { who: [e.target] });
        if (a.isMe(e.target)) a.shout("defile"); else if (a.near(e.target, 11.11)) a.shout("defileNear", { who: [e.target] });
      } else if (e.spell === S.restoreSouls) { a.call("restore"); a.bar("restore"); }
    } else if (e.e === "spell") {
      if (e.spell === S.plague && e.target !== null && a.kind(e.unit) === "boss") {
        a.call("plague", { who: [e.target] }); a.bar("plagueNext"); a.bar("plagueCure", undefined, e.target);
        if (a.isMe(e.target)) a.shout("plague");
      } else if (e.spell === S.plagueJump && e.target !== null) a.call("plagueJump", { who: [e.target] });
      else if (e.spell === S.shadowTrap) {
        a.bar("trapNext");
        if (e.target === null || !a.isPlayer(e.target)) return;
        a.call("trap", { who: [e.target] });
        if (a.isMe(e.target)) a.shout("trap"); else if (a.near(e.target, 11.11)) a.shout("trapNear", { who: [e.target] });
      } else if (e.spell === S.ragingSpirit && e.target !== null) {
        a.call("spirit", { who: [e.target] }); a.bar("spiritNext", a.mem.phase === 1 ? 20 : 18);
        if (a.isMe(e.target)) a.shout("spirit");
      } else if (e.spell === S.valkyr) { if (a.once("valkyr", 5)) { a.call("valkyr"); a.bar("valkyrNext"); } }
      else if (e.spell === S.soulReaper && e.target !== null) {
        a.call("reaper", { who: [e.target] }); a.bar("reaper", undefined, e.target); a.bar("reaperNext");
        if (a.isMe(e.target)) a.shout("reaper"); else a.shout("reaperOther", { who: [e.target] });
      } else if (e.spell === S.harvestSoul && e.target !== null) {
        a.call("harvest", { who: [e.target] }); a.bar("harvest", undefined, e.target); a.bar("harvestNext");
        if (a.isMe(e.target)) a.shout("harvest");
      } else if (e.spell === S.harvestSouls) { if (a.once("harvest", 5)) { a.shout("harvestAll"); a.bar("harvestNext", 107); a.stop("vileNext"); a.stop("defileNext"); a.stop("reaperNext"); a.uncall("defileSoon"); } }
    } else if (e.e === "aura" && e.on && e.spell === S.carry && a.isPlayer(e.unit)) {
      if (a.isMe(e.unit)) a.shout("grabbed");
      a.together("grabbed", e.unit, a.big ? 3 : 1, 1.5, (who) => a.call("grabbed", { who }));
    } else if (e.e === "damage" && a.isMe(e.unit)) {
      if (e.spell === S.defileHit) { if (a.once("in defile", 2)) a.shout("inDefile"); }
      else if (e.spell === S.winterHit && a.once("in winter", 2)) a.shout("winter");
    }
  },
  watch(a) {
    const hp = a.health("boss");
    if (a.mem.phase === 1 && !a.mem.two && hp <= 0.73) { a.mem.two = 1; a.call("phaseTwoSoon"); }
    else if (a.mem.phase === 2 && !a.mem.three && hp <= 0.43) { a.mem.three = 1; a.call("phaseThreeSoon"); }
  },
};

/** What the last phase had coming comes no more. */
function quiet(a: Alerts): void {
  for (const key of ["horrorNext", "ghoulsNext", "infestNext", "plagueNext", "trapNext", "enrageNext", "valkyrNext", "reaperNext", "defileNext", "change"]) a.stop(key);
  a.uncall("horrorSoon"); a.uncall("defileSoon");
}
function nextPhase(a: Alerts): void {
  a.mem.phase = (a.mem.phase ?? 1) + 1;
  a.bar("reaperNext", 40); a.bar("defileNext", 38); a.callIn(33, "defileSoon");
  if (a.mem.phase === 2) { a.bar("valkyrNext", 20); a.bar("infestNext", 14); } else { a.bar("vileNext", 20); a.bar("harvestNext", 14); }
}
