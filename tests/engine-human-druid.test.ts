// S3c2 Task 3: the human's Restoration Druid (scenario controlled "healers", class druid) casts through the runner on its presses; he is
// never decided for. His presses go through the client's target choice (clientInput.ts, S3c2 Task 2). Task 5: the page's inputs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { clientPress, clientTargetUnit } from "../src/engine/clientInput.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const marrowgar = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
const REJUVENATION = 48441, NOURISH = 50464;
/** The CMSG_CAST_SPELL intents a caster has sent and the runner has not yet taken. */
const castsOf = (unit: Unit) => casterState(unit)!.requests.flatMap((r) => (r.kind === "cast" ? [r.intent] : []));

function asHealer() {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "druid" });
  const me = inWorld(world).find((u) => u.ai.controlled)!;
  return { world, systems, me };
}

test("controlled healers + druid is Khaonan: a runner caster without a rotation; nothing casts for him; Stalorent the bot casts her rotation (S7c1)", () => {
  const { world, systems, me } = asHealer();
  assert.equal(me.name, "Khaonan");
  assert.ok(casterState(me));
  assert.equal(me.ai.rotation, undefined);
  run(world, 20000, systems);
  assert.equal(eventsOf(world.events, "decision").filter((d) => d.unit === me.id).length, 0);
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.unit === me.id).length, 0, "no spell of his without a press");
  const stalorent = inWorld(world).find((u) => u.name === "Stalorent")!;
  assert.ok(casterState(stalorent) && stalorent.ai.rotation, "Stalorent is a runner bot with her rotation");
});

test("a raid frame's target and a press: Rejuvenation lands on Valdris, his HoT ticks from Khaonan", () => {
  const { world, systems, me } = asHealer();
  run(world, 10000, systems);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  clientTargetUnit(world, me, valdris.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  assert.equal(castsOf(me)[0]!.target, valdris.id);
  run(world, 3100, systems);
  assert.ok(valdris.auras.some((a) => a.spell === REJUVENATION && a.source === me.id));
  assert.ok(eventsOf(world.events, "heal").some((e) => e.source === me.id && e.unit === valdris.id && e.spell === REJUVENATION));
});

test("with the boss targeted the heal goes to himself (autoSelfCast, 0x80cbd1)", () => {
  const { world, systems, me } = asHealer();
  run(world, 10000, systems);
  const boss = world.units.find((u) => u.kind === "boss")!;
  clientTargetUnit(world, me, boss.id, world.time);
  assert.equal(clientPress(world, me, { spell: REJUVENATION }, world.time).sent, true);
  assert.equal(castsOf(me)[0]!.target, me.id);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === REJUVENATION && a.source === me.id));
  assert.equal(me.target, boss.id, "the selection stays the boss");
});

test("controlled healers without a class still takes the slot's first member (S2c2's rule); a class the slot lacks is an error", () => {
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers" });
  const first = inWorld(world).find((u) => u.ai.controlled)!;
  assert.equal(first.name, "Stalorent");
  assert.ok(casterState(first), "the priest plays through the runner since S7c2 (HUMAN_SPECS priest:healer)");
  assert.throws(
    () => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: marrowgar, controlled: "healers", controlledClass: "mage" }),
    /healers.*mage/,
  );
});

// S3c2 Task 5: the page's inputs (src/training/inputs.ts) with the druid's bar: a raid frame's click (SecureTemplates.lua
// SECURE_ACTIONS.target, l.402–415), the bar's keys (UseAction without a unit), Escape (ToggleGameMenu, UIParent.lua l.2893–2896).

test("the page's inputs: a frame click targets the member; the bar's key casts at him; Nourish in the GCD is NOT_READY", () => {
  const { world, systems, me } = asHealer();
  run(world, 10000, systems);
  const bar = barOf("druid:healer");
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "target", unit: valdris.id }, { kind: "action", n: bar.spells.indexOf(REJUVENATION) + 1 }], []), []);
  assert.equal(me.target, valdris.id);
  assert.equal(castsOf(me)[0]!.target, valdris.id);
  run(world, 50, systems);
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(NOURISH) + 1 }], []), ["SPELL_FAILED_NOT_READY"]);
  assert.throws(() => applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.length + 1 }], []), /no button/);
});

/** A living member other than Khaonan and Valdris, and a dead one, the dead one targeted: a heal's press enters targeting mode (0x80d7f1). */
function inTargetingMode() {
  const h = asHealer();
  run(h.world, 10000, h.systems);
  const others = inWorld(h.world).filter((u) => u.kind === "player" && u !== h.me && u.name !== "Valdris");
  const dead = others[0]!, living = others[1]!;
  dead.alive = false; dead.hp = 0;
  const bar = barOf("druid:healer");
  assert.deepEqual(applyInputs(h.world, h.me, bar, [{ kind: "target", unit: dead.id }, { kind: "action", n: bar.spells.indexOf(REJUVENATION) + 1 }], []), [], "targeting mode shows no error");
  assert.equal(casterState(h.me)!.client.targeting, REJUVENATION);
  assert.equal(castsOf(h.me).length, 0, "nothing sent");
  return { ...h, bar, dead, living };
}

test("in targeting mode a frame click casts at the member instead of targeting him (SecureTemplates.lua l.407–408: SpellTargetUnit)", () => {
  const { world, systems, me, bar, dead, living } = inTargetingMode();
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "target", unit: living.id }], []), []);
  assert.equal(me.target, dead.id, "the selection stays");
  assert.equal(casterState(me)!.client.targeting, null, "the mode ends at the send (0x80b4f6)");
  assert.equal(castsOf(me)[0]!.target, living.id);
  run(world, 50, systems);
  assert.ok(living.auras.some((a) => a.spell === REJUVENATION && a.source === me.id));
});

test("in targeting mode a click on a member the spell cannot take keeps the mode (0x80dbd0 → 0x80bc80 fails: nothing)", () => {
  const { world, me, bar, dead } = inTargetingMode();
  assert.deepEqual(applyInputs(world, me, bar, [{ kind: "target", unit: dead.id }], []), []);
  assert.equal(casterState(me)!.client.targeting, REJUVENATION);
  assert.equal(castsOf(me).length, 0);
});

test("Escape in targeting mode stops targeting first (UIParent.lua ToggleGameMenu l.2894), then clears the target (l.2896)", () => {
  const { world, me, bar, dead } = inTargetingMode();
  applyInputs(world, me, bar, [{ kind: "escape" }], []);
  assert.equal(casterState(me)!.client.targeting, null);
  assert.equal(me.target, dead.id, "the target kept");
  applyInputs(world, me, bar, [{ kind: "escape" }], []);
  assert.equal(me.target, null);
  assert.equal(castsOf(me).length, 0, "nothing sent");
});
