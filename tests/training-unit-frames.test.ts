// S6c2 Task 5: the unit frames' auras (src/training/unitFrames.ts): the count at an icon is the server's (StackAmount ? stacks :
// charges, AuraApplication::BuildUpdatePacket SpellAuras.cpp l.211–213), and the spec's self buffs held on the sheet are shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { auraCount, frameAuras } from "../src/training/unitFrames.ts";
import { barOf } from "../src/training/actionBar.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { casterView } from "../src/engine/spells/view.ts";
import type { Aura } from "../src/engine/types.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const HOLY_VENGEANCE = 31803, HOLY_SHIELD = 48952, REDOUBT = 20132, FORBEARANCE = 25771;
const RIGHTEOUS_FURY = 25780, SEAL_OF_VENGEANCE = 31801, SENSE_UNDEAD = 5502;
const aura = (over: Partial<Aura>): Aura => ({ spell: 0, until: 10000, source: 0, ...over });

test("auraCount: the stacks for a spell with StackAmount (Holy Vengeance), the charges for one without (Holy Shield, Redoubt), 0 for neither", () => {
  assert.equal(auraCount(aura({ spell: HOLY_VENGEANCE, stacks: 4 })), 4);
  assert.equal(auraCount(aura({ spell: HOLY_VENGEANCE })), 1, "a stacking aura without the field holds one");
  assert.equal(auraCount(aura({ spell: HOLY_SHIELD, charges: 7 })), 7);
  assert.equal(auraCount(aura({ spell: REDOUBT, charges: 5 })), 5);
  assert.equal(auraCount(aura({ spell: FORBEARANCE })), 0);
});

test("auraCount of a boss module's aura without a cast record: its stacks; stacks and charges together are an error", () => {
  assert.equal(auraCount(aura({ spell: 72410, stacks: 1 })), 1);
  assert.equal(auraCount(aura({ spell: 72410 })), 0);
  assert.throws(() => auraCount(aura({ spell: 72410, stacks: 2, charges: 3 })), /72410.*stacks and charges/);
});

function durgur() {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, controlled: "ot", controlledClass: "paladin" });
  return { world, me: inWorld(world).find((u) => u.ai.controlled)! };
}

test("the paladin's player frame shows Righteous Fury and the seal from his sheet, without time; Sense Undead is not loaded, so not shown", () => {
  const { world, me } = durgur();
  const loaded = new Set(barOf("paladin:tank").auras);
  const shown = frameAuras(me, world.time, (s) => loaded.has(s));
  assert.deepEqual(shown.filter((a) => a.spell === RIGHTEOUS_FURY || a.spell === SEAL_OF_VENGEANCE).map((a) => [a.spell, a.left, a.count]),
    [[RIGHTEOUS_FURY, null, 0], [SEAL_OF_VENGEANCE, null, 0]]);
  assert.ok(!shown.some((a) => a.spell === SENSE_UNDEAD));
});

test("a fight aura on the frame: seconds left under 60 s, the count; one shown both ways is one icon", () => {
  const { world, me } = durgur();
  me.auras.push(aura({ spell: HOLY_SHIELD, until: world.time + 9500, source: me.id, charges: 6 }));
  me.auras.push(aura({ spell: RIGHTEOUS_FURY, until: Infinity, source: me.id }));
  const shown = frameAuras(me, world.time, (s) => s === HOLY_SHIELD || s === RIGHTEOUS_FURY);
  assert.deepEqual(shown, [
    { spell: HOLY_SHIELD, left: 9500, count: 6, debuff: false },
    { spell: RIGHTEOUS_FURY, left: null, count: 0, debuff: false },
  ]);
});

test("the paladin's frame numbers: mana in the view, no runes and no runic power (Hud.ts #power)", () => {
  const { world, me } = durgur();
  const view = casterView(world, me, me.target, world.time, []);
  assert.ok(view.maxMana > 0);
  assert.equal(view.runes, null);
});
