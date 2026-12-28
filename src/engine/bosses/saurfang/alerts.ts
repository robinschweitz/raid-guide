// What a boss mod shows of Deathbringer Saurfang's fight (engine/alerts.ts).
// Values: DBM-Icecrown/TheLowerSpire/Deathbringer.lua in the owner's client; its times where they fit the fight, else the fight's own (script.ts: Rising Gods' logs, AzerothCore).
import { heard, HEALERS, TANKS, TANKS_AND_HEALERS, type AlertSet } from "../../alerts.ts";
import { SAURFANG } from "./script.ts";

const S = SAURFANG.spells;

export const alerts: AlertSet = {
  berserk: { normal: 480, heroic: 360 },
  range: { yards: 12, for: ["healer", "ranged"] },
  bars: {
    rune: { kind: "next", spell: S.runeOfBlood, s: 21, for: TANKS_AND_HEALERS },
    boiling: { kind: "next", spell: S.boilingBlood, s: 16 },
    nova: { kind: "next", spell: S.bloodNovaCast, s: 20 },
    beasts: { kind: "next", spell: S.summonBloodBeast, s: 40, label: { enGB: "{unit:38508}", deDE: "{unit:38508}" } },
  },
  calls: {
    frenzySoon: { kind: "soon", spell: S.frenzy, color: 2, for: TANKS_AND_HEALERS },
    beastsSoon: { kind: "before", spell: S.summonBloodBeast, color: 3, s: 10, label: { enGB: "{unit:38508} in %n s", deDE: "{unit:38508} in %n s" } },
    beasts: { kind: "now", spell: S.summonBloodBeast, color: 4, label: { enGB: "{unit:38508}", deDE: "{unit:38508}" } },
    frenzy: { kind: "now", spell: S.frenzy, color: 2, for: TANKS_AND_HEALERS },
    nova: { kind: "now", spell: S.bloodNovaCast, color: 2 },
    mark: { kind: "on", spell: S.markOfTheFallenChampion, color: 4 },
    boiling: { kind: "on", spell: S.boilingBlood, color: 2, for: HEALERS },
    rune: { kind: "on", spell: S.runeOfBlood, color: 3, for: TANKS_AND_HEALERS },
  },
  shouts: {
    mark: { kind: "on", spell: S.markOfTheFallenChampion, off: true },
    rune: { kind: "on", spell: S.runeOfBlood, for: TANKS },
  },
  start(a) { a.bar("beasts"); a.callIn(30, "beastsSoon"); a.bar("nova", 17); a.bar("rune", 20); a.bar("boiling", 15); },
  hear(a, e) {
    if (heard(e, "cast", S.bloodNovaCast)) { a.call("nova"); a.bar("nova"); }
    else if (e.e === "spell" && e.spell === S.runeOfBlood && e.target !== null) { a.call("rune", { who: [e.target] }); a.shout("rune", { who: [e.target] }); a.bar("rune"); }
    else if (heard(e, "spell", S.summonBloodBeast)) { if (a.once("beasts", 5)) { a.call("beasts"); a.callIn(30, "beastsSoon"); a.bar("beasts"); } }
    else if (e.e === "aura" && e.on && e.spell === S.markOfTheFallenChampion) { a.call("mark", { who: [e.unit] }); a.shout("mark", { who: [e.unit] }); }
    else if (e.e === "aura" && e.on && e.spell === S.boilingBlood) { a.bar("boiling"); if (a.isPlayer(e.unit)) a.together("boiling", e.unit, a.big ? 3 : 1, 0.3, (who) => a.call("boiling", { who })); }
    else if (heard(e, "auraOn", S.frenzy)) a.call("frenzy");
  },
  watch(a) { if (!a.mem.frenzy && a.health("boss") <= 0.33) { a.mem.frenzy = 1; a.call("frenzySoon"); } },
};
