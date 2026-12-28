// What a boss mod shows of Lady Deathwhisper's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheLowerSpire/Deathwhisper.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { DEATHWHISPER } from "./script.ts";

const S = DEATHWHISPER.spells;

export const alerts: AlertSet = {
  berserk: 600,
  bars: {
    adds: { kind: "next", spell: S.teleportVisual, s: 60, label: { enGB: "New adds", deDE: "Neue Adds" } },
    dominate: { kind: "active", spell: S.dominateMind, s: 12 },
    dominateNext: { kind: "cd", spell: S.dominateMind, s: 40 },
    shadeNext: { kind: "cd", spell: S.summonShade, s: 10, off: true, label: { enGB: "{unit:38222} CD", deDE: "{unit:38222} CD" } },
    frostbolt: { kind: "cast", spell: S.frostbolt, s: 4 },
    touch: { kind: "target", spell: S.touchOfInsignificance, s: 30, for: TANKS_AND_HEALERS },
  },
  calls: {
    addsSoon: { kind: "soon", spell: S.teleportVisual, color: 2, label: { enGB: "New adds soon", deDE: "Gleich neue Adds" } },
    dominated: { kind: "on", spell: S.dominateMind, color: 3 },
    decay: { kind: "now", spell: S.deathAndDecay, color: 2 },
    shades: { kind: "now", spell: S.summonShade, color: 2, label: { enGB: "{unit:38222}", deDE: "{unit:38222}" } },
    risen: { kind: "now", spell: S.darkEmpowerment, color: 3, label: { enGB: "An add rises again", deDE: "Ein Add steht wieder auf" } },
    transformed: { kind: "now", spell: S.darkTransformation, color: 4 },
    empowered: { kind: "now", spell: S.darkEmpowerment, color: 4 },
    phaseTwo: { kind: "phase", spell: S.manaBarrier, color: 1, s: 2 },
    frostbolt: { kind: "cast", spell: S.frostbolt, color: 2, s: 2 },
    touch: { kind: "on", spell: S.touchOfInsignificance, color: 2, for: TANKS_AND_HEALERS },
    martyrdom: { kind: "now", spell: S.darkMartyrdomAdherent, color: 4 },
  },
  shouts: {
    torpor: { kind: "you", spell: S.curseOfTorpor },
    decay: { kind: "move", spell: S.deathAndDecay },
    touch: { kind: "stack", spell: S.touchOfInsignificance },
    might: { kind: "dispel", spell: S.vampiricMight },
    martyrdom: { kind: "move", spell: S.darkMartyrdomAdherent, for: ["tank", "melee"] },
    frostbolt: { kind: "interrupt", spell: S.frostbolt, off: true },
    shade: { kind: "run", spell: S.summonShade, for: ["healer", "melee", "ranged"], label: { enGB: "{unit:38222} – run away!", deDE: "{unit:38222} – lauf weg!" } },
  },
  start(a) {
    const wave = (): void => {
      const s = a.heroic ? 45 : 60;
      a.bar("adds", s); a.callIn(s - 5, "addsSoon"); a.later("wave", s, wave);
    };
    a.bar("adds", 7); a.callIn(4, "addsSoon"); a.later("wave", 7, wave);
    if (a.world.difficulty !== "10n") a.bar("dominateNext", 30);
  },
  hear(a, e) {
    if (e.e === "aura" && e.on && e.spell === S.dominateMind) a.together("dominated", e.unit, a.world.difficulty === "25h" ? 3 : 1, 0.9, (who) => { a.call("dominated", { who }); a.bar("dominate"); a.bar("dominateNext"); });
    else if (heard(e, "spell", S.deathAndDecay)) { if (a.once("decay", 5)) a.call("decay"); }
    else if (e.e === "damage" && e.spell === S.deathAndDecay && a.isMe(e.unit)) { if (a.once("in decay", 2)) a.shout("decay"); }
    else if (heard(e, "auraOn", S.curseOfTorpor)) { if (e.e === "aura" && a.isMe(e.unit)) a.shout("torpor"); }
    // For who can take it off, and has that one as his target.
    else if (heard(e, "auraOn", S.vampiricMight)) { if (e.e === "aura" && !a.isPlayer(e.unit) && a.me?.target === e.unit && ["mage", "shaman", "priest"].includes(a.me.cls ?? "")) a.shout("might", { who: [e.unit] }); }
    else if (e.e === "aura" && e.on && e.spell === S.touchOfInsignificance) {
      const n = e.stacks ?? 1;
      a.call("touch", { who: [e.unit], n }); a.bar("touch", undefined, e.unit);
      if (a.isMe(e.unit) && n >= (a.heroic ? 5 : 3)) a.shout("touch", { n });
    } else if (heard(e, "auraOff", S.manaBarrier)) {
      a.call("phaseTwo");
      if (!a.heroic) { a.stop("adds"); a.uncall("addsSoon"); a.drop("wave"); }
    } else if (heard(e, "cast", S.frostbolt)) { a.call("frostbolt"); a.bar("frostbolt", 2); if (a.me?.target === (e.e === "cast" ? e.unit : -1)) a.shout("frostbolt"); }
    else if (e.e === "interrupt" && e.spell === S.frostbolt) a.stop("frostbolt");
    else if (heard(e, "cast", S.darkTransformation)) a.call("transformed");
    else if (heard(e, "cast", S.darkEmpowerment)) a.call("empowered");
    else if (heard(e, "cast", S.darkMartyrdomAdherent, S.darkMartyrdomFanatic)) { a.call("martyrdom"); a.shout("martyrdom"); }
    else if (heard(e, "spell", S.summonShade)) { if (a.once("shades", 5)) { a.call("shades"); a.bar("shadeNext"); } }
    else if (e.e === "damage" && a.isMe(e.unit) && a.kind(e.source) === "shade") { if (a.once("shade", 3)) a.shout("shade"); }
    // "Arise, and exult in your pure form!"
    else if (e.e === "say" && a.kind(e.unit) === "boss" && e.text === DEATHWHISPER.texts.animateDead) a.call("risen");
  },
};
