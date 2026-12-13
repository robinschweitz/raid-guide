// S7c1 Task 4: the `group` flag on membersBelow (Prayer of Healing 48072 heals the target's party: effect 0 HEAL at TARGET_UNIT_TARGET_ALLY
// with TARGET_UNIT_LASTTARGET_AREA_PARTY, radius 30) [Fable, 6 Dec 2026, Q12; answer 5]: the living players of the target's subgroup within
// SIGHT_DISTANCE of the healer, as mod-playerbots' AoeHealValue reads its members (PB Ai/Base/Value/AoeHealValues.cpp l.32–36).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupHealth, SIGHT_DISTANCE } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld } from "../src/engine/world.ts";
import { evaluate, loadRotation, RotationError, type Check } from "../src/engine/rotation.ts";
import type { CasterView } from "../src/engine/spells/view.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const POH = 48072;
const tables = { kits: { "priest:healer": [POH] }, names: { "priest:healer": { prayerOfHealing: POH } } };
const source = { site: "s", title: "t", url: "u", read: "2026-12-07" };
const withCond = (c: unknown) => ({ spec: "priest:healer", source, entries: [{ id: "a", cast: "prayerOfHealing", target: "heal", when: [c] }] });

test("loadRotation: { membersBelow, count, group: true }; group is only true and only on membersBelow", () => {
  const r = loadRotation(withCond({ membersBelow: 65, count: 3, group: true }), tables);
  assert.deepEqual(r.entries[0]!.when, [{ kind: "membersBelow", spell: 0, arg: 65, count: 3, group: true }]);
  assert.deepEqual(loadRotation(withCond({ membersBelow: 65, count: 3 }), tables).entries[0]!.when, [{ kind: "membersBelow", spell: 0, arg: 65, count: 3 }]);
  assert.throws(() => loadRotation(withCond({ membersBelow: 65, count: 3, group: false }), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "shape");
  assert.throws(() => loadRotation(withCond({ manaBelow: 65, group: true }), tables), (e: unknown) => e instanceof RotationError && e.problem.code === "shape");
});

test("evaluate: group reads view.groupHp, not poolHp; without groupHp it throws (casters.ts builds it)", () => {
  const c: Check = { kind: "membersBelow", spell: 0, arg: 65, count: 3, group: true };
  const view = (v: Partial<CasterView>) => v as CasterView;
  assert.deepEqual(evaluate(view({ poolHp: [10, 10, 10], groupHp: [60, 65, 90] }), c), { holds: false, value: 2 });
  assert.deepEqual(evaluate(view({ poolHp: [], groupHp: [60, 65, 50] }), c), { holds: true, value: 3 });
  assert.throws(() => evaluate(view({ poolHp: [10, 10, 10] }), c), /groupHp/);
  const { group: _, ...pool } = c;
  assert.deepEqual(evaluate(view({ poolHp: [10, 10, 10] }), pool), { holds: true, value: 3 });
});

function raid() {
  const book = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string): Unit => players.find((u) => u.name === name)!;
  const priest = by("Stalorent");
  for (const u of players) { u.pos = { ...priest.pos }; u.hp = u.maxHp; }
  return { world, priest, by, players };
}

test("groupHealth: the living players of the target's subgroup within 100 yd of the healer, as float percents; none without a target", () => {
  const { world, priest, by, players } = raid();
  const g2 = players.filter((u) => u.group === 2);
  assert.equal(g2.length, 5);
  const teresa = by("Teresa"), ocnan = by("Ocnan"), yegos = by("Yegos");
  teresa.hp = Math.trunc(teresa.maxHp / 2);
  ocnan.alive = false;
  yegos.pos = { x: priest.pos.x + SIGHT_DISTANCE + 10, y: priest.pos.y };
  const list = groupHealth(world, priest, teresa);
  assert.equal(list.length, 3, "five less the dead and the far");
  assert.ok(list.some((h) => h < 50.01 && h > 49.9));
  assert.deepEqual(groupHealth(world, priest, null), []);
  // Group 1 has nobody hurt.
  assert.ok(groupHealth(world, priest, by("Valdris")).every((h) => h === 100));
});

test("in a Marrowgar scenario: three group-2 members at 60 % hold the condition at a group-2 heal target, not at a group-1 one", () => {
  const { world, priest, by } = raid();
  for (const n of ["Teresa", "Stellena", "Kalexand"]) { const u = by(n); u.hp = Math.trunc(u.maxHp * 0.6); }
  const c: Check = { kind: "membersBelow", spell: 0, arg: 65, count: 3, group: true };
  const at = (target: Unit) => evaluate({ groupHp: groupHealth(world, priest, target), poolHp: [] } as unknown as CasterView, c).holds;
  assert.equal(at(by("Teresa")), true);
  assert.equal(at(by("Valdris")), false);
});
