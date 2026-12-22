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
import { bossOf } from "../src/engine/bosses/index.ts";
import { withinMeleeRange } from "../src/engine/spells/reach.ts";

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

test("a hunted player with a wall at its back stays in the room, and one in the open runs in a circle, not out of the fight", () => {
  const room = bossOf("deathwhisper").room;
  for (const at of [{ x: -662, y: 2211 }, { x: -612, y: 2211 }]) {
    const { world, systems, shade, target } = hunt((u) => u.role === "melee" && u.cls === "warrior");
    target.pos = { ...at };
    shade.pos = { x: at.x + 8, y: at.y };
    const from = world.events.length;
    // The Shade lives 30 s; new ones come every 12 s, so its own blast alone counts.
    for (let t = 0; t < 25000 && target.alive; t += 100) {
      run(world, 100, systems);
      assert.notEqual(room.ground!(target.pos.x, target.pos.y, room.probe), undefined, `off the floor at ${target.pos.x.toFixed(0)}, ${target.pos.y.toFixed(0)}`);
      assert.ok(dist(target.pos, at) < 60, `${dist(target.pos, at).toFixed(0)} yd from where the hunt began`);
    }
    assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.unit === shade.id && e.spell === DEATHWHISPER.spells.vengefulBlast), "never caught");
  }
});

test("a melee bot out of her reach beside a Death and Decay takes a clear place round her", () => {
  const { world, systems, shade, target } = hunt((u) => u.role === "melee" && u.cls === "warrior");
  world.present = world.present.filter((id) => id !== shade.id);
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  run(world, 200, systems);
  const spot = world.run!.orders[target.id]!.spot;
  // Its middle beyond the spot, so that the spot burns and the ground beside her does not.
  const out = Math.atan2(spot.y - boss.pos.y, spot.x - boss.pos.x);
  const zone = { id: 900, x: spot.x + 9 * Math.cos(out), y: spot.y + 9 * Math.sin(out), until: world.time + 20000, next: world.time + 30000 };
  (boss.ai.dnd as unknown[]).push(zone);
  // Beside the zone, 11 yd from her: within the wide leash, out of reach.
  const side = out + Math.PI / 2;
  target.pos = { x: boss.pos.x + 11 * Math.cos(side), y: boss.pos.y + 11 * Math.sin(side) };
  target.target = boss.id;
  assert.ok(!withinMeleeRange(target, boss));
  run(world, 2500, systems);
  assert.equal(world.run!.orders[target.id]!.why.zone, DEATHWHISPER.spells.deathAndDecay, "its place burns");
  assert.ok(withinMeleeRange(target, boss), `${dist(target.pos, boss.pos).toFixed(1)} yd from her`);
  assert.ok(!bossOf("deathwhisper").zones(world).some((z) => dist(z.pos, target.pos) <= z.radius), "on clear ground");
});
