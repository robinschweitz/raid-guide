// S7c1b [Fable, 7 Dec 2026]: the condition manaAtLeast (src/engine/rotation.ts), the Discipline Priest's save-mana gate: it loads as a
// percent, holds at or above its number (mod-playerbots' `uint8 mana > 60`, ConserveManaStrategy.cpp l.94–96, is a whole percent of at least
// 61), has its words in enGB and deDE, and the editor's mana kind takes "at least" beside "below".
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, loadRotation, RotationError, type Rotation } from "../src/engine/rotation.ts";
import { LABELS } from "../src/tactics/labels.ts";
import { condText, valueText } from "../src/tactics/rotationWords.ts";
import { checkOf, condOf, FORM, formOf, specSpells, withForm } from "../src/tactics/rotationEdit.ts";
import { ROTATION_SPELLS } from "../src/engine/character/specs.ts";
import type { CasterView } from "../src/engine/spells/view.ts";

const SOURCE = { site: "Wowhead", title: "Fire Mage DPS Rotation", url: "https://example.org/guide", read: "2026-12-07" };
const withCond = (cond: unknown): Rotation => ({ spec: "mage:ranged", source: SOURCE, entries: [{ id: "x", cast: "fireball", when: [cond as never] }] });

test("manaAtLeast loads as a percent check; 0 and above 100 are refused as percent problems", () => {
  assert.deepEqual(loadRotation(withCond({ manaAtLeast: 61 })).entries[0]!.when, [{ kind: "manaAtLeast", spell: 0, arg: 61 }]);
  assert.throws(() => loadRotation(withCond({ manaAtLeast: 140 })), /"manaAtLeast" needs a percentage between 0 and 100/);
  assert.throws(() => loadRotation(withCond({ manaAtLeast: 0 })), (e: unknown) => e instanceof RotationError && e.problem.code === "percent");
  assert.throws(() => loadRotation(withCond({ manaAtLeast: 61, manaBelow: 30 })), /is not one of the conditions.*manaAtLeast/);
});

test("manaAtLeast holds at or above its percent of the caster's mana, and sees the percent", () => {
  const v = (mana: number, maxMana = 30000) => ({ mana, maxMana }) as CasterView;
  const c = { kind: "manaAtLeast" as const, spell: 0, arg: 61 };
  assert.deepEqual(evaluate(v(18300), c), { holds: true, value: 61 });
  assert.deepEqual(evaluate(v(18299), c), { holds: false, value: (18299 / 30000) * 100 });
  // 60.99 %: mod-playerbots' uint8 reads 60, not above 60: saving mana.
  assert.equal(evaluate(v(18297), c).holds, false);
  assert.deepEqual(evaluate(v(30000), c), { holds: true, value: 100 });
  // No mana pool: 0 %, it never holds.
  assert.deepEqual(evaluate(v(0, 0), c), { holds: false, value: 0 });
});

test("manaAtLeast in words, in each language, its value in percent", () => {
  const none = () => "";
  assert.equal(condText(LABELS.enGB, { kind: "manaAtLeast", spell: 0, arg: 61 }, none), "my mana is at least 61 %");
  assert.equal(condText(LABELS.deDE, { kind: "manaAtLeast", spell: 0, arg: 61 }, none), "mein Mana ist mindestens 61 %");
  assert.equal(valueText(LABELS.deDE, { kind: "manaAtLeast", spell: 0, arg: 61 }, 60.5), "60,5 %");
  assert.equal(valueText(LABELS.enGB, { kind: "manaAtLeast", spell: 0, arg: 61 }, 60.5), "60.5 %");
});

test("the editor's mana kind: below first, then at least (starting at 61 %), mapping to and from { manaAtLeast: n }", () => {
  assert.deepEqual(FORM.mana, { subject: null, compares: ["below", "atLeast"] });
  assert.deepEqual(formOf({ manaAtLeast: 61 }), { kind: "mana", subject: null, compare: "atLeast", value: 61 });
  assert.deepEqual(condOf({ kind: "mana", subject: null, compare: "atLeast", value: 70 }), { manaAtLeast: 70 });
  assert.deepEqual(condOf({ kind: "mana", subject: null, compare: "below", value: 35 }), { manaBelow: 35 });
  assert.deepEqual(checkOf({ manaAtLeast: 61 }, ROTATION_SPELLS["priest:healer"]!), { kind: "manaAtLeast", spell: 0, arg: 61 });
  const spells = specSpells("priest:healer");
  assert.deepEqual(withForm(formOf({ manaBelow: 15 }), { compare: "atLeast" }, spells), { kind: "mana", subject: null, compare: "atLeast", value: 61 });
  assert.deepEqual(withForm(formOf({ manaAtLeast: 61 }), { compare: "below" }, spells), { kind: "mana", subject: null, compare: "below", value: 35 });
  assert.deepEqual(withForm(formOf({ healthBelow: 50 }), { kind: "mana" }, spells), { kind: "mana", subject: null, compare: "below", value: 35 });
});
