// 23 Dec 2026, the area spells in the bot rotations: the rotation language's enemiesNear (mod-playerbots' AoeTrigger, GenericTriggers.cpp
// l.194–201: at least n of the attackers within 8 yd of the current target, HasEnoughAoeTargets TargetValue.cpp l.35–59), the view's count
// (spells/view.ts), the editor's form and words, and the five ranged rotations that carry it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, loadRotation, RotationError, type Check } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { condText, valueText } from "../src/tactics/rotationWords.ts";
import { condOf, formOf } from "../src/tactics/rotationEdit.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { dummy } from "../src/engine/bosses/dummy/index.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";

const view = (v: Partial<CasterView>) => v as unknown as CasterView;
const source = { site: "s", title: "t", url: "u", read: "2026-12-23" };

test("loadRotation: enemiesNear is a whole number, 1 or more", () => {
  const tables = { kits: { "mage:ranged": [42926] }, names: { "mage:ranged": { flamestrike: 42926 } } };
  const load = (when: unknown[]) => loadRotation({ spec: "mage:ranged", source, entries: [{ id: "fs", cast: "flamestrike", when }] }, tables);
  assert.deepEqual(load([{ enemiesNear: 3 }]).entries[0]!.when, [{ kind: "enemiesNear", spell: 0, arg: 3 }]);
  for (const bad of [0, 2.5, "3"]) assert.throws(() => load([{ enemiesNear: bad }]), (e) => e instanceof RotationError && e.problem.code === "points");
});

test("evaluate enemiesNear: at least n around the target; without a target never", () => {
  const c: Check = { kind: "enemiesNear", spell: 0, arg: 3 };
  assert.deepEqual(evaluate(view({ enemiesNear: () => 3 }), c), { holds: true, value: 3 });
  assert.deepEqual(evaluate(view({ enemiesNear: () => 2 }), c), { holds: false, value: 2 });
  assert.deepEqual(evaluate(view({ enemiesNear: () => null }), c), { holds: false, value: null });
  assert.throws(() => evaluate(view({}), c), /enemiesNear/);
});

test("the view counts the live attackable creatures holding a threat list within 8 yd of the target, to their edge, the target too", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = sheetOf({ cls: "mage", role: "ranged", race: 1, icc: false, enhancements: false });
  const me = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  enableCaster(me);
  const at = (x: number) => { const u = dummy.spawn(world, { x, y: 0 }, 0); u.threat[me.id] = 1; return u; };
  const target = at(20), near = at(27), edge = at(20 + 8 + 1);
  edge.combatReach = 1.5; // 9 yd from the target's position, 7.5 to its edge
  const far = at(40);
  const calm = dummy.spawn(world, { x: 21, y: 0 }, 0); // no threat list: not an attacker
  me.target = target.id;
  assert.equal(casterView(world, me, me.target, world.time, []).enemiesNear!(), 3, "the target, the near one and the one whose edge is within 8 yd");
  near.alive = false;
  assert.equal(casterView(world, me, me.target, world.time, []).enemiesNear!(), 2, "a dead one does not count");
  void far; void calm;
  me.target = null;
  assert.equal(casterView(world, me, me.target, world.time, []).enemiesNear!(), null);
});

test("the editor's form and the words: enemiesNear round-trips, in each language", () => {
  assert.deepEqual(condOf(formOf({ enemiesNear: 3 })), { enemiesNear: 3 });
  const c: Check = { kind: "enemiesNear", spell: 0, arg: 3 };
  assert.equal(condText(LABELS.enGB, c, String), "at least 3 enemies within 8 yd of my target");
  assert.equal(condText(LABELS.deDE, c, String), "mindestens 3 Gegner im Umkreis von 8 m um mein Ziel");
  assert.equal(valueText(LABELS.enGB, c, 4), "4");
  assert.equal(valueText(LABELS.deDE, c, null), LABELS.deDE.rotation.noTarget);
});

test("the five ranged rotations carry mod-playerbots' area spells at its thresholds", () => {
  const when = (file: string, id: string) => loadRotation(JSON.parse(readFileSync(`server/rotations/${file}.json`, "utf8"))).entries.find((e) => e.id === id)?.when;
  for (const [file, id, n] of [["fire-mage", "flamestrike-aoe", 3], ["affliction-warlock", "seed-of-corruption-aoe", 3], ["demonology-warlock", "seed-of-corruption-aoe", 3],
    ["shadow-priest", "mind-sear-aoe", 3], ["marksmanship-hunter", "volley-aoe", 3], ["marksmanship-hunter", "multi-shot-aoe", 2]] as const) {
    assert.deepEqual(when(file, id)?.find((c) => c.kind === "enemiesNear"), { kind: "enemiesNear", spell: 0, arg: n }, `${file} ${id}`);
  }
});
