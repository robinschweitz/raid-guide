// 17 Dec 2026, the Affliction Warlock's Life Tap: the condition healthAtLeast (src/engine/rotation.ts). mod-playerbots taps only while
// `uint8 health > Playerbots.LowHealth` (45; CastLifeTapAction::isUseful WarlockActions.cpp l.28, LifeTapTrigger::IsActive
// WarlockTriggers.cpp l.94–105), a whole percent of at least 46; its low-priority Life Tap also wants mana below 85 %. Without the two
// the bot tapped at full mana while out of reach at the pull (tools/uwu-dps.ts: 4.0 Life Taps a minute on Saurfang 10N, 2.4 after).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluate, loadRotation, RotationError, type Rotation } from "../src/engine/rotation.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { condText, valueText } from "../src/tactics/rotationWords.ts";
import { checkOf, condOf, FORM, formOf, specSpells, withForm } from "../src/tactics/rotationEdit.ts";
import { ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const SOURCE = { site: "Wowhead", title: "Affliction Warlock DPS Rotation", url: "https://example.org/guide", read: "2026-12-17" };
const withCond = (cond: unknown): Rotation => ({ spec: "warlock:ranged", source: SOURCE, entries: [{ id: "x", cast: "lifeTap", when: [cond as never] }] });

test("healthAtLeast loads as a percent check; 0 and above 100 are refused as percent problems", () => {
  assert.deepEqual(loadRotation(withCond({ healthAtLeast: 46 })).entries[0]!.when, [{ kind: "healthAtLeast", spell: 0, arg: 46 }]);
  assert.throws(() => loadRotation(withCond({ healthAtLeast: 140 })), /"healthAtLeast" needs a percentage between 0 and 100/);
  assert.throws(() => loadRotation(withCond({ healthAtLeast: 0 })), (e: unknown) => e instanceof RotationError && e.problem.code === "percent");
});

test("healthAtLeast holds at or above its percent of the caster's health, and sees the percent", () => {
  const v = (hp: number) => ({ hp }) as CasterView;
  const c = { kind: "healthAtLeast" as const, spell: 0, arg: 46 };
  assert.deepEqual(evaluate(v(46), c), { holds: true, value: 46 });
  // 45.9 %: mod-playerbots' uint8 reads 45, not above 45: no tap.
  assert.deepEqual(evaluate(v(45.9), c), { holds: false, value: 45.9 });
  assert.deepEqual(evaluate(v(100), c), { holds: true, value: 100 });
});

test("healthAtLeast in words, in each language, its value in percent", () => {
  const none = () => "";
  assert.equal(condText(LABELS.enGB, { kind: "healthAtLeast", spell: 0, arg: 46 }, none), "my health is at least 46 %");
  assert.equal(condText(LABELS.deDE, { kind: "healthAtLeast", spell: 0, arg: 46 }, none), "mein Leben ist mindestens 46 %");
  assert.equal(valueText(LABELS.deDE, { kind: "healthAtLeast", spell: 0, arg: 46 }, 45.5), "45,5 %");
});

test("the editor's health kind: below first, then at least (starting at 46 %), mapping to and from { healthAtLeast: n }", () => {
  assert.deepEqual(FORM.health, { subject: null, compares: ["below", "atLeast"] });
  assert.deepEqual(formOf({ healthAtLeast: 46 }), { kind: "health", subject: null, compare: "atLeast", value: 46 });
  assert.deepEqual(condOf({ kind: "health", subject: null, compare: "atLeast", value: 60 }), { healthAtLeast: 60 });
  assert.deepEqual(condOf({ kind: "health", subject: null, compare: "below", value: 40 }), { healthBelow: 40 });
  assert.deepEqual(checkOf({ healthAtLeast: 46 }, ROTATION_SPELLS["warlock:ranged"]!), { kind: "healthAtLeast", spell: 0, arg: 46 });
  const spells = specSpells("warlock:ranged");
  assert.deepEqual(withForm(formOf({ healthBelow: 50 }), { compare: "atLeast" }, spells), { kind: "health", subject: null, compare: "atLeast", value: 46 });
});

test("the Affliction Warlock's Life Taps: the glyph's above 45 % health, the mana one below 85 % mana and above 45 % health", () => {
  const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/affliction-warlock.json", "utf8")) as Rotation);
  const glyph = rotation.entries.find((e) => e.id === "life-tap-glyph")!, mana = rotation.entries.find((e) => e.id === "life-tap-mana")!;
  assert.ok(glyph.when.some((c) => c.kind === "healthAtLeast" && c.arg === 46));
  assert.deepEqual(mana.when.map((c) => [c.kind, c.arg]), [["manaBelow", 85], ["healthAtLeast", 46]]);
});
