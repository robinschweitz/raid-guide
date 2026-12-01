// The pages ask the gateway for spells' names and icons only where the client has them (the tactics page's boot error
// "no spell record 56817", 25 Nov 2026). A server-only spell (characters.json serverOnlySpells: no row in the client's Spell.dbc
// in enGB or deDE, its record from AzerothCore's spell_dbc) has no record there (src/gateway/SpellRecords.ts records skips it),
// so no page may request one. A rotation's condition on such an aura is worded by the client spell it belongs to.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { isServerOnlySpell } from "../src/engine/spells/data.ts";
import { pageSpells, rotationSpells, usableSpellOf } from "../src/tactics/pageSpells.ts";
import { ACTION_BARS, hudSpells } from "../src/training/actionBar.ts";
import { condText, subjectText } from "../src/tactics/rotationWords.ts";
import { LABELS } from "../src/tactics/labels.ts";

test("the export lists Rune Strike's window 56817 as server-only, Rune Strike 56815 not", () => {
  assert.ok(isServerOnlySpell(56817));
  assert.ok(!isServerOnlySpell(56815));
});

test("no page requests a server-only spell: the tactics page and the lab (pageSpells), the training HUD and its start page (hudSpells)", () => {
  for (const module of Object.values(BOSSES)) {
    // The training start page asks for its starts' spells, which spellsNamed holds (names.ts), so hudSpells covers them.
    const pages: [string, number[]][] = [["tactics", pageSpells(module)], ["training as a watcher", hudSpells(module, null)]];
    for (const spec of Object.keys(ACTION_BARS)) pages.push([`training as ${spec}`, hudSpells(module, spec)]);
    for (const [page, ids] of pages) assert.deepEqual(ids.filter(isServerOnlySpell), [], `${page} page, ${module.id}`);
  }
});

test("Rune Strike's window is named by Rune Strike, the spell whose CasterAuraSpell it is", () => {
  assert.equal(usableSpellOf(56817), 56815);
  assert.equal(usableSpellOf(56815), undefined);
  assert.equal(usableSpellOf(55078), undefined);
  assert.ok(rotationSpells().includes(56815));
});

test("a condition on Rune Strike's window reads as Rune Strike usable, in both locales", () => {
  const en = (id: number) => ({ 56815: "Rune Strike" })[id] ?? `?${id}`, de = (id: number) => ({ 56815: "Runenstoß" })[id] ?? `?${id}`;
  assert.equal(condText(LABELS.enGB, { kind: "buffUp", spell: 56817, arg: false }, en), "Rune Strike is not usable");
  assert.equal(condText(LABELS.enGB, { kind: "buffUp", spell: 56817, arg: true }, en), "Rune Strike is usable");
  assert.equal(condText(LABELS.deDE, { kind: "buffUp", spell: 56817, arg: false }, de), "Runenstoß ist nicht einsetzbar");
  assert.equal(condText(LABELS.deDE, { kind: "buffUp", spell: 56817, arg: true }, de), "Runenstoß ist einsetzbar");
  assert.equal(condText(LABELS.enGB, { kind: "buffRemainsBelow", spell: 56817, arg: 2 }, en), "Rune Strike is not usable or stops being usable within 2 s");
  assert.equal(condText(LABELS.deDE, { kind: "buffStacksAtLeast", spell: 56817, arg: 1 }, de), "Runenstoß ist einsetzbar, mit mindestens 1 Stapeln");
  assert.equal(subjectText(LABELS.enGB, 56817, en), "Rune Strike usable");
  assert.equal(subjectText(LABELS.deDE, 56817, de), "Runenstoß einsetzbar");
  assert.equal(subjectText(LABELS.enGB, 56815, en), "Rune Strike");
});
