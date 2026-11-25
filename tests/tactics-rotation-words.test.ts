// S1d Task 5: a rotation in words (tactics/rotationWords.ts), our own labels with the spells' names from game data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LABELS } from "../src/tactics/labels.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { condText, holdText, problemText, traceText, valueText } from "../src/tactics/rotationWords.ts";

const EN: Record<number, string> = { 48108: "Hot Streak", 55360: "Living Bomb", 22959: "Improved Scorch", 42873: "Fire Blast" };
const DE: Record<number, string> = { 48108: "Kampfeshitze", 55360: "Lebende Bombe", 22959: "Verbessertes Versengen", 42873: "Feuerschlag" };
const en = (id: number) => EN[id]!, de = (id: number) => DE[id]!;
const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/fire-mage.json", "utf8")));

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
