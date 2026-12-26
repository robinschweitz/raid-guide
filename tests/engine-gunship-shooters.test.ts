// The gunship battle: the raid's ranged kill the enemy's axethrowers at their rail (server/playbooks/gunship.json, targets).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { ground, shipAt } from "../src/engine/bosses/gunship/ground.ts";

test("the ranged shoot the axethrowers from the rail and kill them", () => {
  const playbook = JSON.parse(readFileSync(new URL("../server/playbooks/gunship.json", import.meta.url), "utf8"));
  const run = simulate({ profile: "rising-gods", consumables: true, playbook, seed: 501, start: "pull", difficulty: "25n", seconds: 90 });
  const kinds = new Map<number, string>();
  for (const f of run.frames) for (const u of f.units) kinds.set(u.id, u.kind);
  const hurt = new Map<string, number>();
  for (const e of run.events) if (e.e === "damage" && kinds.get(e.unit) === "axe") hurt.set(String(e.source), (hurt.get(String(e.source)) ?? 0) + e.amount);
  assert.ok(hurt.size >= 4, `${hurt.size} raiders hit axethrowers`);
  const dead = run.events.filter((e) => e.e === "death" && kinds.get(e.unit) === "axe").length;
  assert.ok(dead >= 3, `${dead} axethrowers dead`);
});

test("the boarding party lands on the other deck, all of the melee strike the mage, and nobody walks over the gap", () => {
  const playbook = JSON.parse(readFileSync(new URL("../server/playbooks/gunship.json", import.meta.url), "utf8"));
  const run = simulate({ profile: "rising-gods", consumables: true, playbook, seed: 501, start: "pull", difficulty: "25n", seconds: 100 });
  let below = 0, over = 0, last = new Map<number, string>();
  const flew = new Set<number>(), walked: string[] = [];
  for (const f of run.frames) for (const u of f.units) {
    if (u.kind !== "player" || !u.alive) continue;
    const floor = ground(u.x, u.y, 477), side = shipAt(u), was = last.get(u.id);
    if (side === "hammer") over++;
    if (side === "hammer" && floor !== undefined && u.z !== undefined && u.z < floor - 1.5) below++;
    if (was !== undefined && was !== side) flew.add(u.id);
    last.set(u.id, side);
  }
  // Who changed ships used a rocket pack each way (68645).
  const packs = new Map<number, number>();
  for (const e of run.events) if (e.e === "spell" && e.spell === 68645) packs.set(e.unit, (packs.get(e.unit) ?? 0) + 1);
  for (const id of flew) if (!((packs.get(id) ?? 0) >= 2)) walked.push(String(id));
  assert.ok(over > 0 && flew.size >= 6, `${flew.size} boarded`);
  assert.deepEqual(walked, []);
  assert.ok(below / over < 0.1, `${below} of ${over} moments below the deck`);
  const mage = new Set<number>(), hitters = new Set<number>();
  for (const f of run.frames) for (const u of f.units) if (u.kind === "mage") mage.add(u.id);
  for (const e of run.events) if (e.e === "damage" && mage.has(e.unit)) hitters.add(e.source);
  assert.ok([...flew].filter((id) => hitters.has(id)).length >= 5);
});
