// S1d Task 5: a rotation in words (tactics/rotationWords.ts), our own labels with the spells' names from game data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LABELS } from "../src/tactics/labels.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { condText, holdText, problemText, targetText, traceText, valueText } from "../src/tactics/rotationWords.ts";
import { ENTRY_TARGETS } from "../src/engine/rotation.ts";

const EN: Record<number, string> = { 48108: "Hot Streak", 55360: "Living Bomb", 22959: "Improved Scorch", 42873: "Fire Blast" };
const DE: Record<number, string> = { 48108: "Kampfeshitze", 55360: "Lebende Bombe", 22959: "Verbessertes Versengen", 42873: "Feuerschlag" };
const en = (id: number) => EN[id]!, de = (id: number) => DE[id]!;
const rotation = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/fire-mage.json", "utf8")));

test("conditions in words, in each language", () => {
  assert.equal(condText(LABELS.enGB, { kind: "buffUp", spell: 48108, arg: true }, en), "Hot Streak is on me");
  assert.equal(condText(LABELS.deDE, { kind: "buffUp", spell: 48108, arg: false }, de), "Kampfeshitze ist nicht auf mir");
  assert.equal(condText(LABELS.deDE, { kind: "debuffRemainsBelow", spell: 22959, arg: 2.5 }, de), "Verbessertes Versengen von mir auf dem Ziel fehlt oder endet in unter 2,5 s");
  assert.equal(condText(LABELS.enGB, { kind: "debuffUp", spell: 55360, arg: false }, en), "my Living Bomb is not on the target (and none on its way)");
  assert.equal(condText(LABELS.enGB, { kind: "cooldownReady", spell: 42873, arg: true }, en), "Fire Blast is off cooldown");
  assert.equal(condText(LABELS.enGB, { kind: "manaBelow", spell: 0, arg: Number.NaN }, en), "my mana is below ? %");
  assert.equal(condText(LABELS.deDE, { kind: "moving", spell: 0, arg: true }, de), "ich bewege mich");
  assert.equal(condText(LABELS.enGB, { kind: "healthBelow", spell: 0, arg: 50 }, en), "my health is below 50 %");
  assert.equal(condText(LABELS.deDE, { kind: "healthBelow", spell: 0, arg: 50 }, de), "mein Leben ist unter 50 %");
  assert.equal(valueText(LABELS.deDE, { kind: "healthBelow", spell: 0, arg: 50 }, 62.5), "62,5 %");
});

test("the seen value in the reader's way", () => {
  assert.equal(valueText(LABELS.deDE, { kind: "manaBelow", spell: 0, arg: 35 }, 41.27), "41,3 %");
  assert.equal(valueText(LABELS.enGB, { kind: "debuffRemainsBelow", spell: 22959, arg: 5 }, null), "no end");
  assert.equal(valueText(LABELS.enGB, { kind: "targetHpBelow", spell: 0, arg: 20 }, null), "no target");
  assert.equal(valueText(LABELS.deDE, { kind: "buffUp", spell: 48108, arg: true }, false), "nein");
  assert.equal(valueText(LABELS.enGB, { kind: "buffStacksAtLeast", spell: 48108, arg: 2 }, 1), "1");
});

test("trace items, holds and problems in words", () => {
  assert.equal(traceText(LABELS.enGB, { entry: "improved-scorch", off: true }, rotation, en), "switched off");
  assert.equal(traceText(LABELS.enGB, { entry: "evocation", cond: 0, value: 80 }, rotation, en), "my mana is below 35 %: no (seen: 80.0 %)");
  assert.equal(traceText(LABELS.deDE, { entry: "hot-streak", cond: 0, value: false }, rotation, de), "Kampfeshitze ist auf mir: nein (gesehen: nein)");
  assert.equal(traceText(LABELS.deDE, { entry: "fireball", refused: "gcd" }, rotation, de), "jetzt nicht wirkbar: globale Abklingzeit");
  assert.throws(() => traceText(LABELS.enGB, { entry: "fireball", cond: 3, value: 1 }, rotation, en), /condition 3 of entry "fireball"/);
  assert.equal(holdText(LABELS.deDE, "fight"), "wartet auf den Kampf");
  // A next-swing spell already queued (S2c1 Task 9).
  assert.equal(traceText(LABELS.enGB, { entry: "rune-strike", queued: true }, undefined, en), "already waiting for the next swing");
  assert.equal(traceText(LABELS.deDE, { entry: "rune-strike", queued: true }, undefined, de), "wartet schon auf den nächsten Schlag");
  assert.equal(problemText(LABELS.enGB, { code: "percent", entry: 2, cond: 0 }), "Entry 3, condition 1: a percentage above 0, at most 100");
  assert.equal(problemText(LABELS.deDE, { code: "entries" }), "mindestens ein Eintrag");
});

test("runicPowerAtLeast (S2c1 Task 12) in both locales, its value in percent", () => {
  assert.equal(condText(LABELS.enGB, { kind: "runicPowerAtLeast", spell: 0, arg: 100 }, en), "my runic power is at least 100 %");
  assert.equal(condText(LABELS.deDE, { kind: "runicPowerAtLeast", spell: 0, arg: 100 }, de), "meine Runenmacht ist mindestens 100 %");
  assert.equal(valueText(LABELS.deDE, { kind: "runicPowerAtLeast", spell: 0, arg: 100 }, 64), "64,0 %");
});

// S3c1 Task 6: the HoT and members conditions, the entry's target, the target, profile and count problems.
const DRUID_EN: Record<number, string> = { 48451: "Lifebloom", 48441: "Rejuvenation", 48443: "Regrowth" };
const DRUID_DE: Record<number, string> = { 48451: "Blühendes Leben", 48441: "Verjüngung", 48443: "Nachwachsen" };
const den = (id: number) => DRUID_EN[id]!, dde = (id: number) => DRUID_DE[id]!;

test("the HoT and members conditions in both languages; stacks and members as whole numbers", () => {
  assert.equal(condText(LABELS.enGB, { kind: "hotUp", spell: 48441, arg: true }, den), "my Rejuvenation is on the target (or on its way)");
  assert.equal(condText(LABELS.deDE, { kind: "hotUp", spell: 48441, arg: false }, dde), "Verjüngung von mir ist nicht auf dem Ziel (und keiner unterwegs)");
  assert.equal(condText(LABELS.enGB, { kind: "hotRemainsBelow", spell: 48451, arg: 2 }, den), "my Lifebloom on the target is missing or ends within 2 s");
  assert.equal(condText(LABELS.deDE, { kind: "hotRemainsBelow", spell: 48451, arg: 2 }, dde), "Blühendes Leben von mir auf dem Ziel fehlt oder endet in unter 2 s");
  assert.equal(condText(LABELS.enGB, { kind: "hotStacksBelow", spell: 48451, arg: 3 }, den), "my Lifebloom on the target has fewer than 3 stacks");
  assert.equal(condText(LABELS.deDE, { kind: "hotStacksBelow", spell: 48451, arg: 3 }, dde), "Blühendes Leben von mir auf dem Ziel hat weniger als 3 Stapel");
  assert.equal(condText(LABELS.enGB, { kind: "membersBelow", spell: 0, arg: 85, count: 3 }, den), "at least 3 members of my pool are at or below 85 %");
  assert.equal(condText(LABELS.deDE, { kind: "membersBelow", spell: 0, arg: 85, count: 3 }, dde), "mindestens 3 Mitglieder meines Pools sind bei höchstens 85 %");
  assert.equal(valueText(LABELS.enGB, { kind: "hotStacksBelow", spell: 48451, arg: 3 }, 2), "2");
  assert.equal(valueText(LABELS.deDE, { kind: "membersBelow", spell: 0, arg: 85, count: 3 }, 1), "1");
});

test("an entry's target in words, all eight (S7c1: the member to shield; 17 Dec 2026: the boss), in both languages", () => {
  const targets = ["aim", ...ENTRY_TARGETS] as const;
  assert.deepEqual(targets.map((t) => targetText(LABELS.enGB, t)), ["my target", "the member to heal", "the most hurt without my beacon", "the main tank", "myself", "a member to cure", "the member to shield", "the boss"]);
  assert.deepEqual(targets.map((t) => targetText(LABELS.deDE, t)), ["mein Ziel", "das zu heilende Mitglied", "wer ohne meine Flamme am schwersten verletzt ist", "der Haupttank", "ich selbst", "ein zu reinigendes Mitglied", "das abzuschirmende Mitglied", "der Boss"]);
});

test("the target, profile and count problems in words", () => {
  assert.equal(problemText(LABELS.enGB, { code: "profile", entry: 0 }), "Entry 1: not a healing profile (raid or tank)");
  assert.equal(problemText(LABELS.deDE, { code: "target", entry: 1 }), "Eintrag 2: keines der Ziele (das zu heilende Mitglied, der Haupttank, ich selbst, ein zu reinigendes Mitglied, das abzuschirmende Mitglied); Tanks auslassen nur beim abzuschirmenden Mitglied");
  assert.equal(problemText(LABELS.enGB, { code: "count", entry: 0, cond: 0 }), "Entry 1, condition 1: a whole number of members, 1 or more");
  assert.equal(problemText(LABELS.deDE, { code: "count", entry: 0, cond: 0 }), "Eintrag 1, Bedingung 1: eine ganze Zahl Mitglieder, 1 oder mehr");
});

// S6c1 Task 2: the lastCast condition (the 969's) in both languages.
test("the lastCast condition in both languages", () => {
  const pen = (id: number) => ({ 61411: "Shield of Righteousness" } as Record<number, string>)[id]!;
  const pde = (id: number) => ({ 61411: "Schild der Rechtschaffenheit" } as Record<number, string>)[id]!;
  assert.equal(condText(LABELS.enGB, { kind: "lastCast", spell: 61411, arg: true }, pen), "my last spell on the global cooldown was Shield of Righteousness");
  assert.equal(condText(LABELS.enGB, { kind: "lastCast", spell: 61411, arg: false }, pen),
    "my last spell on the global cooldown was not Shield of Righteousness (or an empty global cooldown followed it)");
  assert.equal(condText(LABELS.deDE, { kind: "lastCast", spell: 61411, arg: false }, pde),
    "mein letzter Zauber mit globaler Abklingzeit war nicht Schild der Rechtschaffenheit (oder eine leere globale Abklingzeit folgte ihm)");
  assert.equal(valueText(LABELS.deDE, { kind: "lastCast", spell: 61411, arg: false }, true), "ja");
  assert.equal(LABELS.enGB.rotation.kinds.lastCast, "My last spell on the global cooldown");
  assert.equal(LABELS.deDE.rotation.kinds.lastCast, "Mein letzter Zauber mit globaler Abklingzeit");
});

// S6c1 Task 7b: the targetInMeleeRange condition in both languages.
test("the targetInMeleeRange condition in both languages", () => {
  const none = (id: number) => String(id);
  assert.equal(condText(LABELS.enGB, { kind: "targetInMeleeRange", spell: 0, arg: true }, none), "my target is within melee range");
  assert.equal(condText(LABELS.enGB, { kind: "targetInMeleeRange", spell: 0, arg: false }, none), "my target is out of melee range");
  assert.equal(condText(LABELS.deDE, { kind: "targetInMeleeRange", spell: 0, arg: true }, none), "mein Ziel ist in Nahkampfreichweite");
  assert.equal(condText(LABELS.deDE, { kind: "targetInMeleeRange", spell: 0, arg: false }, none), "mein Ziel ist außerhalb der Nahkampfreichweite");
  assert.equal(valueText(LABELS.enGB, { kind: "targetInMeleeRange", spell: 0, arg: true }, null), "no target");
  assert.equal(valueText(LABELS.deDE, { kind: "targetInMeleeRange", spell: 0, arg: true }, false), "nein");
  assert.equal(LABELS.enGB.rotation.kinds.targetInMelee, "My target in melee range");
  assert.equal(LABELS.deDE.rotation.kinds.targetInMelee, "Mein Ziel in Nahkampfreichweite");
});

// S7c1 Task 5: the new target, option, condition and flag in both locales.
test("S7c1: the member to shield, the tanks left out, the cooldown running and the target's group in both locales", async () => {
  const { entryTargetText } = await import("../src/tactics/rotationWords.ts");
  const RAPTURE = { en: (id: number) => (id === 47537 ? "Rapture" : "?"), de: (id: number) => (id === 47537 ? "Euphorie" : "?") };
  assert.equal(targetText(LABELS.enGB, "shield"), "the member to shield");
  assert.equal(targetText(LABELS.deDE, "shield"), "das abzuschirmende Mitglied");
  assert.equal(entryTargetText(LABELS.enGB, { target: "shield", noTanks: true }), "at the member to shield (tanks left out)");
  assert.equal(entryTargetText(LABELS.deDE, { target: "shield", noTanks: true }), "auf das abzuschirmende Mitglied (ohne Tanks)");
  assert.equal(entryTargetText(LABELS.enGB, { target: "shield" }), "at the member to shield");
  // 17 Dec 2026: an entry before the pull (rotation.ts Entry.prePull, its seconds as written).
  assert.equal(entryTargetText(LABELS.enGB, { target: "self", prePull: 10 }), "at myself (before the pull, from 10 s before it)");
  assert.equal(entryTargetText(LABELS.deDE, { target: "self", prePull: 10 }), "auf ich selbst (vor dem Pull, ab 10 s davor)");
  assert.equal(entryTargetText(LABELS.enGB, {}), "at my target");
  assert.equal(LABELS.enGB.rotation.noTanks, "leave the tanks out");
  assert.equal(LABELS.deDE.rotation.noTanks, "Tanks auslassen");
  const on = { kind: "cooldownRunning" as const, spell: 47537, arg: true }, off = { ...on, arg: false };
  assert.equal(condText(LABELS.enGB, on, RAPTURE.en), "Rapture is on its cooldown");
  assert.equal(condText(LABELS.enGB, off, RAPTURE.en), "Rapture is not on its cooldown");
  assert.equal(condText(LABELS.deDE, on, RAPTURE.de), "Euphorie hat Abklingzeit");
  assert.equal(condText(LABELS.deDE, off, RAPTURE.de), "Euphorie hat keine Abklingzeit");
  assert.equal(valueText(LABELS.enGB, on, true), "yes");
  assert.deepEqual([LABELS.enGB.rotation.kinds.cooldownRunning, LABELS.deDE.rotation.kinds.cooldownRunning], ["Cooldown running", "Laufende Abklingzeit"]);
  const group = { kind: "membersBelow" as const, spell: 0, arg: 65, count: 3, group: true as const };
  assert.equal(condText(LABELS.enGB, group, en), "at least 3 members of the target's group are at or below 65 %");
  assert.equal(condText(LABELS.deDE, group, de), "mindestens 3 Mitglieder der Gruppe des Ziels sind bei höchstens 65 %");
  assert.deepEqual([LABELS.enGB.rotation.groupField, LABELS.deDE.rotation.groupField], ["of the target's group", "der Gruppe des Ziels"]);
  assert.equal(problemText(LABELS.enGB, { code: "target", entry: 0 }), "Entry 1: not one of the targets (the member to heal, the main tank, myself, a member to cure, the member to shield); leaving the tanks out only for the member to shield");
});
