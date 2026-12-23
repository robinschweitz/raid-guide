// S7c1 Task 1: a rotation with cure entries of two dispel types (the priest's Dispel Magic 988, SPELL_EFFECT_DISPEL misc 1 DISPEL_MAGIC,
// and Abolish Disease 552, SPELL_EFFECT_DISPEL misc 3 DISPEL_DISEASE; characters.json read 7 Dec 2026).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, loadRotation, RotationError, type ResolvedEntry, type EntryTarget } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const tables = { kits: { "priest:healer": [988, 552, 48071] }, names: { "priest:healer": { dispelMagic: 988, abolishDisease: 552, flashHeal: 48071 } } };
const source = { site: "test", title: "t", url: "u", read: "2026-12-07" };
const raw = { spec: "priest:healer", source, entries: [
  { id: "dispel-magic", cast: "dispelMagic", target: "cure" },
  { id: "abolish-disease", cast: "abolishDisease", target: "cure" },
  { id: "flash-heal", cast: "flashHeal", target: "heal" },
] };

test("each cure entry carries its own dispel type; the rotation lists both", () => {
  const r = loadRotation(raw, tables);
  assert.deepEqual(r.entries.map((e) => e.cures), [[1], [3], undefined]);
  assert.deepEqual(r.cureTypes, [1, 3]);
  assert.deepEqual(r.spellsByTarget.cure, [988, 552]);
});

test("a paladin's Cleanse 4987 cures its three types: poison, disease and magic", () => {
  const r = loadRotation({ spec: "paladin:healer", source, entries: [{ id: "cleanse", cast: "cleanse", target: "cure" }] },
    { kits: { "paladin:healer": [4987] }, names: { "paladin:healer": { cleanse: 4987 } } });
  assert.deepEqual(r.entries[0]!.cures, [4, 3, 1]);
  assert.deepEqual(r.cureTypes, [4, 3, 1]);
});

test("a cure entry whose spell has no dispel effect stays a target problem", () => {
  const bad = { ...raw, entries: [{ id: "flash", cast: "flashHeal", target: "cure" }] };
  assert.throws(() => loadRotation(bad, tables), (e: unknown) => e instanceof RotationError && e.problem.code === "target" && e.problem.entry === 0);
});

test("decide asks one view per cure type: nobody to dispel magic, a diseased member → abolish-disease at that member", () => {
  const r = loadRotation(raw, tables);
  const asked: string[] = [];
  // A minimal view: the fields decide() reads (target, castable, the conditions' none). No magic target: its castability says "target".
  const view = (target: number | null): CasterView => ({
    target, unit: 1, nextMelee: null, attacking: null,
    castable: target === null ? { 988: "target", 552: "target", 48071: "target" } : { 988: null, 552: null, 48071: null },
  }) as unknown as CasterView;
  const d = decide((kind: EntryTarget, entry?: ResolvedEntry) => {
    asked.push(`${kind}:${entry?.cures ?? ""}`);
    return view(kind === "cure" && entry?.cures?.[0] === 3 ? 7 : null);
  }, r);
  assert.equal(d.entry, "abolish-disease");
  assert.deepEqual(d.intent, { spell: 552, target: 7 });
  assert.deepEqual(asked, ["cure:1", "cure:3"]);
  assert.deepEqual(d.above, [{ entry: "dispel-magic", refused: "target" }]);
});
