// Combo trainer T1 Task 7: the hint line (adviceWords.ts) in both locales; the spells it names are loaded (hudSpells).
import { test } from "node:test";
import assert from "node:assert/strict";
import { LABELS } from "../src/tactics/labels.ts";
import { hintLine, HINT_WORDS, hintSpells, rotationNotes } from "../src/training/adviceWords.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { ACTION_BARS, hudSpells } from "../src/training/actionBar.ts";
import { JUDGEMENT_DEBUFFS } from "../src/engine/character/providers.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Advice } from "../src/engine/advice.ts";

const DK = ROTATIONS["deathknight:tank"]!;
const names = (spells: Record<number, string>) => ({
  spell: (id: number) => { const n = spells[id]; if (!n) throw new Error(`no name ${id}`); return n; },
  unit: (id: number) => (id === 1 ? "Heroic Training Dummy" : `unit ${id}`),
});
const icyTouch: Advice = { at: 0, locked: false, now: { entry: "icy-touch", intent: { spell: 49909, target: 1 }, above: [] }, next: null };

test("the line: spell, target and the entry's conditions in the tactics editor's words, enGB and deDE", () => {
  const en = hintLine(LABELS.enGB, HINT_WORDS.enGB, icyTouch, DK, names({ 49909: "Icy Touch", 55095: "Frost Fever" }));
  assert.equal(en.spell, 49909);
  assert.equal(en.target, 1);
  assert.equal(en.text, "Icy Touch → Heroic Training Dummy: my Frost Fever is not on the target (and none on its way)");
  const de = hintLine(LABELS.deDE, HINT_WORDS.deDE, icyTouch, DK, names({ 49909: "Eisige Berührung", 55095: "Frostfieber" }));
  assert.equal(de.text, "Eisige Berührung → Heroic Training Dummy: Frostfieber von mir ist nicht auf dem Ziel (und keiner unterwegs)");
});

test("the line: an entry without conditions, a hold, nothing castable", () => {
  const ds: Advice = { at: 0, locked: false, now: { entry: "death-strike", intent: { spell: 49924, target: 1 }, above: [] }, next: null };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, ds, DK, names({ 49924: "Death Strike" })).text, `Death Strike → Heroic Training Dummy: ${HINT_WORDS.enGB.firstReady}`);
  const pull: Advice = { at: 0, locked: false, hold: "pull", now: null, next: null };
  assert.equal(hintLine(LABELS.deDE, HINT_WORDS.deDE, pull, DK, names({})).text, "wartet auf den Pull");
  const wait: Advice = { at: 0, locked: false, now: { entry: null, intent: null, above: [{ entry: "icy-touch", refused: "runes" }] }, next: null };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, wait, DK, names({})).text, HINT_WORDS.enGB.wait.replace("{reason}", LABELS.enGB.rotation.refusals.runes));
});

test("locked: the line is next's", () => {
  const locked: Advice = { at: 0, locked: true, now: null, next: { entry: "plague-strike", intent: { spell: 49921, target: 1 }, above: [] } };
  assert.equal(hintLine(LABELS.enGB, HINT_WORDS.enGB, locked, DK, names({ 49921: "Plague Strike", 55078: "Blood Plague" })).spell, 49921);
});

test("every rotation spell (the judgement choices too) is on its spec's bar; the hint's spells are loaded", () => {
  for (const [spec, bar] of Object.entries(ACTION_BARS)) {
    const rotation = ROTATIONS[spec];
    if (!rotation) continue;
    const judgements = spec === "paladin:tank" ? Object.values(JUDGEMENT_DEBUFFS).map((j) => j.judgement) : [];
    for (const spell of [...rotation.spells, ...judgements]) assert.ok(bar.spells.includes(spell), `${spec}: ${spell} is not on the bar`);
    const loaded = new Set(hudSpells(bossOf("dummy"), spec));
    for (const spell of hintSpells(spec)) assert.ok(loaded.has(spell), `${spec}: hint spell ${spell} is not loaded`);
    assert.ok(rotationNotes(spec).size > 0, `${spec}: its entries' notes`);
  }
});
