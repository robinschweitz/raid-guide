import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { simulate } from "../src/engine/recording.ts";

const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;

test("a bot standing still faces what it attacks (mod-playerbots AttackAction.cpp l.193–194: SetFacingTo the target)", () => {
  // The owner (22 Nov 2026): the off tank stood with his back to Saurfang. Bots kept the way they last
  // walked. At 60 s of seed 7 no beast lives: everyone who fights hits him.
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 7, start: "pull", difficulty: "10n", seconds: 80, every: 250 });
  const frame = r.frames.find((f) => f.t >= r.summary.engaged! + 60000)!;
  assert.ok(!frame.units.some((u) => u.kind === "beast" && u.alive), "no beast alive then");
  const boss = frame.units.find((u) => u.kind === "boss")!;
  for (const u of frame.units) {
    if (u.kind !== "player" || !u.alive || u.slot === "healers") continue;
    const order = frame.orders[u.id];
    if (order && Math.hypot(order.x - u.x, order.y - u.y) > 0.5) continue; // still walking to its spot
    const toBoss = Math.atan2(boss.y - u.y, boss.x - u.x);
    const off = Math.abs(((u.facing - toBoss) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
    assert.ok(off < (10 * Math.PI) / 180, `${u.name} (${u.slot}) faces ${Math.round((off * 180) / Math.PI)}° away from him`);
  }
});
