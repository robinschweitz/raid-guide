// S6c1 Task 7b: targetInMeleeRange, mod-playerbots' melee gate as a rotation condition [Fable, 6 Dec 2026, Q1 answer A]. A MELEE_ACTION
// (PB Ai/Base/AiObject.h l.252–257) is a CastMeleeSpellAction, whose isUseful needs bot->IsWithinMeleeRange(target) (PB
// Ai/Base/Actions/GenericSpellActions.cpp l.251–258); Consecration (PB Ai/Class/Paladin/Actions/PaladinActions.h l.42) and Holy Wrath
// (l.145–148) are such actions. The view reads reach.ts withinMeleeRange, the test auto attack uses (swing.ts), not a new distance.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { palLab } from "./paladin-helpers.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { withinMeleeRange } from "../src/engine/spells/reach.ts";
import { evaluate, loadRotation, type Check } from "../src/engine/rotation.ts";

const inMelee: Check = { kind: "targetInMeleeRange", spell: 0, arg: true };
const outOfMelee: Check = { kind: "targetInMeleeRange", spell: 0, arg: false };

test("the view: whether the target is within melee range, by reach.ts withinMeleeRange; null without a target", () => {
  const near = palLab(() => null, { enable: true, distance: 3 });
  const v = casterView(near.world, near.pal, near.dummy.id, 0, []);
  assert.equal(v.targetInMelee, true);
  assert.equal(v.targetInMelee, withinMeleeRange(near.pal, near.dummy));
  assert.deepEqual(evaluate(v, inMelee), { holds: true, value: true });
  assert.deepEqual(evaluate(v, outOfMelee), { holds: false, value: true });

  const far = palLab(() => null, { enable: true, distance: 20 });
  const w = casterView(far.world, far.pal, far.dummy.id, 0, []);
  assert.equal(w.targetInMelee, false);
  assert.deepEqual(evaluate(w, inMelee), { holds: false, value: false });
  assert.deepEqual(evaluate(w, outOfMelee), { holds: true, value: false });

  const none = casterView(far.world, far.pal, null, 0, []);
  assert.equal(none.targetInMelee, null);
  assert.deepEqual(evaluate(none, inMelee), { holds: false, value: null });
  assert.deepEqual(evaluate(none, outOfMelee), { holds: false, value: null });
});

test("the edge: the same answer as the auto attack's test, just inside and just outside the reach", () => {
  for (const d of [5, 5.5, 6, 6.5, 7, 8]) {
    const lab = palLab(() => null, { enable: true, distance: d });
    assert.equal(casterView(lab.world, lab.pal, lab.dummy.id, 0, []).targetInMelee, withinMeleeRange(lab.pal, lab.dummy), `${d} yd`);
  }
});

test("the file shape { targetInMeleeRange: boolean }; anything else is refused", () => {
  const base = { spec: "paladin:tank", source: { site: "s", title: "t", url: "u", read: "r" } };
  const r = loadRotation({ ...base, entries: [{ id: "c", cast: "consecration", when: [{ targetInMeleeRange: true }] }] });
  assert.deepEqual(r.entries[0]!.when, [{ kind: "targetInMeleeRange", spell: 0, arg: true }]);
  assert.throws(() => loadRotation({ ...base, entries: [{ id: "c", cast: "consecration", when: [{ targetInMeleeRange: 1 }] }] }), /needs a boolean/);
});

test("the paladin's file: Consecration and Holy Wrath carry the gate, with a note naming mod-playerbots'; no other entry does", () => {
  const raw = JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")) as { entries: { id: string; when?: object[]; notes: Record<string, string> }[] };
  const gated = raw.entries.filter((e) => (e.when ?? []).some((c) => "targetInMeleeRange" in c)).map((e) => e.id);
  assert.deepEqual(gated, ["consecration", "holy-wrath"]);
  for (const id of gated) {
    const e = raw.entries.find((x) => x.id === id)!;
    assert.deepEqual(e.when!.find((c) => "targetInMeleeRange" in c), { targetInMeleeRange: true });
    assert.match(e.notes["enGB"]!, /mod-playerbots/);
    assert.match(e.notes["deDE"]!, /mod-playerbots/);
  }
});
