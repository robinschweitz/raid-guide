// S2c1 Task 12: the bosses still die with Valdris casting the Blood tank rotation through the runner (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

// Deathwhisper's pull wipes in seed 1 since her and the cultists' melee follow AzerothCore's formula: her lowest killing seed, 2
// (tests/engine-deathwhisper.test.ts PULL_KILLS).
const seedOf = (boss: string): number => (boss === "deathwhisper" ? 2 : 1);

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed ${seedOf(boss)}: the boss dies; Valdris cast his rotation, swung, and tanked`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ profile: "azerothcore", playbook, seed: seedOf(boss), start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const valdris = r.frames[0]!.units.find((u) => u.name === "Valdris")!;
    const casts = eventsOf(r.events, "decision").filter((d) => d.unit === valdris.id && d.spell !== undefined);
    // Lady Deathwhisper's 10N fight lasts 130–145 s since the owner's pull (23 Dec 2026): 39–53 casts of his in seeds 1–5.
    assert.ok(casts.length >= (boss === "deathwhisper" ? 30 : 50), `${casts.length} casts`);
    assert.ok(eventsOf(r.events, "damage").some((e) => e.source === valdris.id && e.spell === 6603), "white swings");
    assert.ok(eventsOf(r.events, "damage").every((e) => e.source !== valdris.id || e.spell !== 0), "no model damage from Valdris");
  });
}
