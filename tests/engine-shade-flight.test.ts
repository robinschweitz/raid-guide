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
  // The others of this summon are still in the air.
  assert.equal(shadesIn(world), 0);
  boss.ai["spirits"] = [];
  const timer = (boss.ai.timers as { id: number; at: number }[]).find((x) => x.id === EVENT_SUMMON_SHADE)!;
  assert.equal(shadesIn(world), timer.at - world.time, "her next summon");
  boss.ai["spirits"] = [{ at: world.time + 1000, x: 0, y: 0, z: 0 }];
  assert.equal(shadesIn(world), 0, "a spirit in the air (23 Dec 2026)");
  boss.ai["spirits"] = [];
  shade.ai["rootedUntil"] = world.time + 1600;
  assert.equal(shadesIn(world), 0, "landed 0.4 s ago: not noticed");
  shade.ai["rootedUntil"] = world.time + 1500;
  assert.ok(shadesIn(world) > 0, "after 0.5 s it is");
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

// 23 Dec 2026: Summon Spirit 71363 as Spell.dbc and AzerothCore have it (script.ts summonSpirit, summonShade).
test("a Shade lands 12 yd from the summons' target after the missile's flight, hunts the nearest player there and is gone after 7 s", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 5, difficulty: "25h", start: "phase-two", playbook });
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const cast = () => world.events.find((e) => e.e === "spell" && e.spell === DEATHWHISPER.spells.summonShade) as { t: number; target: number } | undefined;
  for (let i = 0; i < 1200 && !cast(); i++) run(world, 50, systems);
  const first = cast()!;
  const aims = (world.events as { e: string; t: number; spell?: number; target?: number }[]).filter((e) => e.e === "spell" && e.spell === DEATHWHISPER.spells.summonShade && e.t === first.t).map((e) => world.units[e.target!]!);
  const spirits = structuredClone((boss.ai as unknown as { spirits: { at: number; x: number; y: number; z: number }[] }).spirits);
  assert.equal(spirits.length, 3, "three in 25 heroic, all under way");
  assert.ok(!inWorld(world).some((u) => u.kind === "shade"), "none stands yet");
  assert.ok(spirits.every((s) => s.at - first.t >= Math.floor(5000 / 12)), "at least 5 yd at 12 yd/s");
  // 12 yd from him, or as far as the floor goes in that direction (seed 5: 8.5 and 5 yd beside the walls, and one clear).
  const away = aims.map((a, i) => dist(spirits[i]!, a.pos));
  assert.ok(away.every((d) => d < 12.5) && away.some((d) => Math.abs(d - 12) < 0.5), `12 yd from him (${away.map((d) => d.toFixed(1)).join(", ")})`);
  const seen = new Map<number, { from: number; to: number }>();
  while (world.time < first.t + 11_500) {
    run(world, 50, systems);
    for (const u of inWorld(world)) if (u.kind === "shade") {
      if (!seen.has(u.id)) {
        const hunted = world.units[u.ai["target"] as number]!;
        const nearest = Math.min(...inWorld(world).filter((p) => p.kind === "player" && p.alive && p.id !== boss.target).map((p) => dist(p.pos, u.pos)));
        assert.ok(dist(hunted.pos, u.pos) <= nearest + 1, "the nearest player");
        seen.set(u.id, { from: world.time, to: world.time });
      }
      seen.get(u.id)!.to = world.time;
    }
  }
  assert.equal(seen.size, 3);
  for (const { from, to } of seen.values()) assert.ok(to - from <= 7000, `gone after 7 s (${to - from} ms)`);
  assert.ok([...seen.values()].some(({ from, to }) => to - from >= 6800), "one lives its 7 s out");
});

test("of players at the same spot no one is hunted each time", () => {
  const hunted = new Set<number>();
  for (let seed = 1; seed <= 6; seed++) {
    const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
    const { world, systems } = buildScenario({ profile: "azerothcore", seed, difficulty: "25h", start: "phase-two", playbook });
    run(world, 200, systems);
    const boss = inWorld(world).find((u) => u.kind === "boss")!, stack = inWorld(world).filter((u) => u.kind === "player" && u.role === "melee" && u.id !== boss.target);
    for (const u of stack) u.pos = { ...stack[0]!.pos };
    (boss.ai as unknown as { spirits: unknown[] }).spirits = [{ at: world.time, x: stack[0]!.pos.x, y: stack[0]!.pos.y, z: stack[0]!.z ?? 0 }];
    run(world, world.step, systems);
    const shade = inWorld(world).find((u) => u.kind === "shade")!;
    hunted.add(shade.ai["target"] as number);
  }
  assert.ok(hunted.size >= 3, `${hunted.size} different players in six fights`);
});

test("a player hunted by two Shades from two sides keeps away from both", () => {
  const { world, systems, shade, target } = hunt((u) => u.role === "ranged" && u.cls === "mage");
  // The second one: the first's copy on his other side.
  const second = structuredClone(shade) as Unit;
  second.id = world.units.length;
  world.units.push(second);
  world.present.push(second.id);
  shade.pos = { x: target.pos.x - 7, y: target.pos.y };
  second.pos = { x: target.pos.x + 8, y: target.pos.y };
  const from = world.events.length;
  let nearest = Infinity;
  for (let t = 0; t < 7000; t += 100) {
    run(world, 100, systems);
    for (const s of [shade, second]) if (inWorld(world).includes(s)) nearest = Math.min(nearest, dist(s.pos, target.pos));
  }
  assert.ok(!world.events.slice(from).some((e) => e.e === "spell" && e.spell === DEATHWHISPER.spells.vengefulBlast), "no blast");
  assert.ok(nearest > 5, `${nearest.toFixed(1)} yd`);
});
