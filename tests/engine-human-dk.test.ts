// S2c2 Task 4: the human's DK (scenario controlled "mt") casts through the runner on its presses; it is never decided for. Its
// presses, Tab and Escape go through the client's handling (clientInput.ts) as the training page's step uses them (inputs.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { clientEscape, clientPress, clientTarget } from "../src/engine/clientInput.ts";
import { addAura } from "../src/engine/combat.ts";
import { offset } from "../src/engine/geometry.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const ICY_TOUCH = 49909, HEART_STRIKE = 55262, DOMINATE_MIND = 71289;
const BAR = barOf("deathknight:tank"), ACTION_BAR = BAR.spells;

/** Marrowgar 10N with the human as "mt", run to the pull's end (its 10 s countdown), the human 4 yd in front of the boss. */
function atThePull() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  const boss = world.units.find((u) => u.kind === "boss")!;
  run(world, 10000, systems);
  me.pos = offset(boss.pos, boss.facing, 4);
  me.target = boss.id;
  return { world, systems, me, boss };
}

test("the controlled Valdris is a runner caster without a rotation; nothing casts for him", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "mt" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  assert.equal(me.name, "Valdris");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 20000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  // The healers' Prayer of Mending jumps on from whoever holds it, in his name: no cast of his.
  const mending = new Set([41637, 48111, 33110]);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id && !mending.has(e.spell)).length, 0, "no spell of his without a press");
  assert.equal(casterState(me)!.melee.target, null, "nor a swing");
});

test("a press of Icy Touch at the boss casts it (a frost rune, the GCD) and starts the swing (ATTR1_INITIATE_COMBAT, 0x80d62d)", () => {
  const { world, systems, me, boss } = atThePull();
  const at = world.time;
  assert.deepEqual(clientPress(world, me, { spell: ICY_TOUCH, target: boss.id }, at), { sent: true, attack: true });
  run(world, 50, systems);
  const state = casterState(me)!;
  assert.ok(eventsOf(world.events, "spell").some((e) => e.unit === me.id && e.spell === ICY_TOUCH && e.t >= at));
  // Icy Touch is DmgClass MAGIC: its GCD takes the sheet's spell haste (0x805e09–0x805e39, S l.9264–9305), kept within 1000–1500.
  const gcd = state.gcd[133]! - at;
  assert.ok(gcd >= 1000 && gcd < 1500, `GCD ${gcd} ms`);
  assert.equal(state.runes!.runes.filter((r) => r.readyAt > world.time).length, 1, "one rune cooling");
  assert.equal(state.melee.target, boss.id);
  run(world, 5000, systems);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.source === me.id && e.spell === 6603), "his white swings");
});

test("a press the server refuses emits castFailed with its reason: a third Heart Strike without blood runes is \"runes\"", () => {
  const { world, systems, me, boss } = atThePull();
  for (let i = 0; i < 3; i++) {
    assert.equal(clientPress(world, me, { spell: HEART_STRIKE, target: boss.id }, world.time).sent, true);
    run(world, 1500, systems);
  }
  const failed = eventsOf(world.events, "castFailed").filter((e) => e.unit === me.id);
  assert.deepEqual(failed.map((e) => [e.spell, e.reason]), [[HEART_STRIKE, "runes"]]);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id && e.spell === HEART_STRIKE).length, 2);
});

test("the page's inputs: a key press casts the bar's spell; a press in the GCD is the client's SPELL_FAILED_NOT_READY", () => {
  const { world, systems, me } = atThePull();
  const icyTouch = ACTION_BAR.indexOf(ICY_TOUCH) + 1;
  assert.deepEqual(applyInputs(world, me, BAR, [{ kind: "action", n: icyTouch }], []), []);
  run(world, 50, systems);
  assert.deepEqual(applyInputs(world, me, BAR, [{ kind: "action", n: icyTouch }], []), ["SPELL_FAILED_NOT_READY"]);
  assert.throws(() => applyInputs(world, me, BAR, [{ kind: "action", n: ACTION_BAR.length + 1 }], []), /no button/);
});

test("charmed (Dominate Mind), presses are dropped (main.ts beforeStep's rule, unchanged)", () => {
  const { world, systems, me, boss } = atThePull();
  addAura(world, me, DOMINATE_MIND, 12000, boss);
  assert.deepEqual(applyInputs(world, me, BAR, [{ kind: "action", n: ACTION_BAR.indexOf(ICY_TOUCH) + 1 }, { kind: "tab" }, { kind: "escape" }], [DOMINATE_MIND]), []);
  assert.equal(casterState(me)!.requests.length, 0, "nothing sent");
  assert.equal(me.target, boss.id, "the target kept");
  run(world, 50, systems);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id).length, 0);
});

test("a target change while attacking moves the attack to the new target (the target setter 0x524bf0 → 0x6e4950 → 0x6e2610)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  const other = secondDummy(world, { x: 0, y: 3 });
  assert.equal(clientTarget(world, dk, other.id, 0), false, "not attacking: no swing sent");
  assert.equal(dk.target, other.id);
  clientTarget(world, dk, dummy.id, 0);
  clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, dummy.id);
  assert.equal(clientTarget(world, dk, other.id, world.time), true);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, other.id);
});

test("Escape: SpellStopCasting first, else ClearTarget, which sends no CMSG_ATTACKSTOP (UIParent.lua l.2893 and l.2896, 0x525fc0)", () => {
  const { world, dk, dummy, systems } = dkLab(() => null, { enable: true });
  clientPress(world, dk, { spell: ICY_TOUCH, target: dummy.id }, 0);
  run(world, 50, systems);
  assert.equal(clientEscape(world, dk, world.time), "clear");
  assert.equal(dk.target, null);
  run(world, 50, systems);
  assert.equal(casterState(dk)!.melee.target, dummy.id, "the attack goes on");
  assert.equal(clientEscape(world, dk, world.time), null, "nothing to do");
});
