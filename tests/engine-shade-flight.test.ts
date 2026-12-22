// 22 Dec 2026: Lady Deathwhisper's Vengeful Shades in 25 heroic, whose blast hits everyone within 20 yd (72012). A player hunted by one runs also from
// a place an own rule gave it (director.ts mechanics), begins no crowd control the Shade would reach it in (bots.ts hunted), and as a melee
// bot no spell that takes it back among the enemies (Killing Spree 51690).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { dist } from "../src/engine/geometry.ts";
import { DEATHWHISPER, EVENT_SUMMON_SHADE, applyDominateMind, shadesIn } from "../src/engine/bosses/deathwhisper/script.ts";
import { rotationDecision } from "../src/engine/casters.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const CONTROLS = new Set([33786, 12826, 51514, 10890, 6215]);

/** Phase 2 in 25 heroic, stopped 50 ms into the first Shade's life, whose target is set to the player asked. */
function hunt(of: (u: Unit) => boolean, change: (book: Playbook) => void = () => undefined) {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  change(playbook);
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 2, difficulty: "25h", start: "phase-two", playbook });
  const shades = () => inWorld(world).filter((u) => u.kind === "shade");
  for (let i = 0; i < 1200 && !shades().length; i++) run(world, 50, systems);
  const [shade, ...rest] = shades();
  assert.ok(shade, "a Shade comes");
  const target = inWorld(world).find((u) => u.kind === "player" && u.alive && of(u))!;
  // The others of the summon leave: only this Shade hunts.
  world.present = world.present.filter((id) => !rest.some((r) => r.id === id));
  shade.ai["target"] = target.id;
  shade.pos = { ...target.pos };
  return { world, systems, shade, target };
}

test("a player whose place an own rule names still runs from the Shade that hunts it", () => {
  const { world, systems, shade, target } = hunt((u) => u.role === "tank" && u.cls === "paladin", (book) => {
    const slot = book.slots.find((s) => s.id === "ot")!.id;
    book.rules!.unshift({ id: "there", label: { enGB: "There", deDE: "Dort" }, when: [], slots: [slot], do: { move: { mode: "stay" } } } as never);
  });
  const from = world.events.length;
  run(world, 4000, systems);
  assert.equal(world.run!.orders[target.id]?.rule, "there", "the rule places him");
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.spell === DEATHWHISPER.spells.vengefulBlast), "no blast");
  assert.ok(dist(shade.pos, target.pos) > 5, `he keeps away (${dist(shade.pos, target.pos).toFixed(1)} yd)`);
});

test("a helper with a Shade beside it leaves the mind-controlled player to another", () => {
  const { world, systems, target } = hunt((u) => u.role === "ranged" && u.cls === "druid");
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const taken = inWorld(world).find((u) => u.kind === "player" && u.alive && u.role === "healer" && !u.auras.some((a) => a.spell === DEATHWHISPER.spells.dominateMind))!;
  applyDominateMind(world, boss, taken);
  const from = world.events.length;
  let by: number | undefined;
  for (let t = 0; t < 5000 && by === undefined; t += 50) { run(world, 50, systems); by = taken.auras.find((a) => CONTROLS.has(a.spell))?.source; }
  assert.notEqual(by, undefined, "he is held");
  assert.notEqual(by, target.id, "not by the hunted druid");
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.spell === DEATHWHISPER.spells.vengefulBlast), "no blast");
});

test("a rogue begins no Killing Spree while Shades are due within it, or came unseen a moment ago", () => {
  const { world, shade } = hunt((u) => u.cls === "rogue");
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  assert.equal(shadesIn(world), 0, "the new Shade is not noticed yet");
  shade.ai["rootedUntil"] = world.time;
  const timer = (boss.ai.timers as { id: number; at: number }[]).find((x) => x.id === EVENT_SUMMON_SHADE)!;
  assert.equal(shadesIn(world), timer.at - world.time, "her next summon");
  const rogue = inWorld(world).find((u) => u.cls === "rogue")!;
  const rotation = ROTATIONS["rogue:melee"]!;
  const held = () => {
    const result = rotationDecision(world, rogue, rotation, { target: boss.id }, world.time, {} as never);
    assert.ok("decision" in result && result.decision, JSON.stringify(result));
    return result.decision!.above.some((a) => "held" in a && a.held === "threat" && rotation.entries.find((e) => e.id === a.entry)?.spell === 51690);
  };
  boss.threat[rogue.id] = 0;
  timer.at = world.time + 2000;
  assert.equal(held(), true, "2 s before the summon");
  timer.at = world.time + 9000;
  assert.equal(held(), false, "9 s before it");
});

test("a hunted rogue begins no Killing Spree", () => {
  const { world, systems, target } = hunt((u) => u.cls === "rogue");
  const from = world.events.length;
  run(world, 8000, systems);
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.unit === target.id && e.spell === 51690));
});
