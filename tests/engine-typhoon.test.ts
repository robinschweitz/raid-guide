// 24 Dec 2026: Typhoon 61384 (Spell.dbc: instant, 20 s; its TRIGGER_SPELL launches 53227 at the druid: TARGET_UNIT_CONE_ENEMY_104, 30 yd, 1190
// Nature damage, KNOCK_BACK 150 / 70, −50 % speed for 6 s), Spell::EffectKnockBack (SE l.5237 on) and MotionMaster::MoveKnockbackFrom (MM l.620–660).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { chase, movement, pace } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";

const TYPHOON = 61384, CONE = 53227;

function lab() {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "25h" });
  world.boss = "saurfang";
  const sheet = sheetOf({ cls: "druid", role: "ranged", race: 4, icc: false, enhancements: false });
  const druid = addUnit(world, { kind: "player", name: "Druid", cls: "druid", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const beast = (name: string, x: number, y: number) => {
    const u = addUnit(world, { kind: "beast", name, level: 82, pos: { x, y }, maxHp: 5_000_000, combatReach: 3, runSpeed: 8 });
    chase(u, druid);
    return u;
  };
  const boss = addUnit(world, { kind: "boss", name: "Boss", level: 83, pos: { x: 20, y: 0 }, maxHp: 50_000_000, combatReach: 5 });
  const front = beast("Front", 15, 0), side = beast("Side", 12, 8), behind = beast("Behind", -15, 0), far = beast("Far", 45, 0);
  world.combatStart = 0;
  enableCaster(druid);
  druid.target = boss.id;
  return { world, druid, boss, front, side, behind, far, systems: [spellRunner(castSequence([TYPHOON])), movement, expireAuras] };
}

test("Typhoon hits, dazes and throws back the enemies in the cone before the druid, none behind him or beyond 30 yd", () => {
  const { world, boss, front, side, behind, far, systems } = lab();
  run(world, 1500, systems);
  const hit = new Set(eventsOf(world.events, "damage").filter((e) => e.spell === CONE).map((e) => e.unit));
  assert.deepEqual([boss, front, side, behind, far].map((u) => hit.has(u.id)), [true, true, true, false, false]);
  const thrown = eventsOf(world.events, "move").filter((e) => e.speed === 15);
  assert.deepEqual(new Set(thrown.map((e) => e.unit)), new Set([front.id, side.id]), "the boss is not thrown");
  for (const u of [front, side]) assert.equal(u.auras.filter((a) => a.spell === CONE).length, 1);
  assert.ok(Math.abs(pace(front) - 0.5) < 0.01, `pace ${pace(front)}`);
});

test("a thrown beast lands 10.9 yd farther out and goes on after its target; the daze ends after 6 s", () => {
  const { world, druid, front, systems } = lab();
  for (let i = 0; i < 60 && front.move.kind !== "point"; i++) run(world, 50, systems);
  assert.equal(front.move.kind, "point", "thrown within 3 s");
  const from = { ...front.pos }, to = { ...(front.move as { to: { x: number; y: number } }).to };
  // 2 × 7.0 / 19.2911 × 15 = 10.9 yd (11.0 for a value of 71), less the first step of 0.75 yd flown in the tick that landed it.
  const left = Math.hypot(to.x - from.x, to.y - from.y);
  assert.ok(left > 10.1 && left < 11.1, `${left}`);
  assert.ok(Math.hypot(to.x, to.y) > Math.hypot(from.x, from.y));
  run(world, 1000, systems);
  const after = front.move as { kind: string; target?: number };
  assert.deepEqual([after.kind, after.target], ["chase", druid.id]);
  run(world, 7000, systems);
  assert.ok(!front.auras.some((a) => a.spell === CONE));
});
