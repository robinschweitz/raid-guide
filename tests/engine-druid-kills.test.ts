// S3c1 Task 11: the bosses still die with Khaonan healing through the runner (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

// Deathwhisper's pull wipes in seed 1 since her and the cultists' melee follow AzerothCore's formula: her lowest killing seed, 2
// (tests/engine-deathwhisper.test.ts PULL_KILLS).
const seedOf = (boss: string): number => (boss === "deathwhisper" ? 2 : 1);

// "Khaonan healed through his rotation" as a rate over the fight's own clock (summary.engaged to the stage null), not a count, as in
// tests/engine-pri-kills.test.ts: the count of 50 was met by fights of their length then; the ICC zone buff (iccBuff.ts, +30 % on
// azerothcore) shortened them (Marrowgar 10N seed 1 167.05 s → 123.25 s). The floor of each fight is the rate the count asked of it
// without the buff: 50 over its own length then (Marrowgar 167.05 s, Deathwhisper 190.85 s, Saurfang 226.45 s, measured 17 Dec 2026
// with world.iccBuff unset): 17.96, 15.72 and 13.25 a minute. A healer's casts follow the raid's damage, which differs by boss, so one
// floor for all three would ask more of him at Saurfang than the count did.
const FIGHT_WITHOUT_BUFF: Record<string, number> = { marrowgar: 167.05, deathwhisper: 190.85, saurfang: 226.45 };

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed ${seedOf(boss)}: the boss dies; Khaonan healed through his rotation, never the model`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ profile: "azerothcore", playbook, seed: seedOf(boss), start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
    const decisions = eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined);
    const over = r.summary.stages.find((s) => s.stage === null)!.t;
    const minutes = (over - r.summary.engaged!) / 60000;
    const floor = 50 / (FIGHT_WITHOUT_BUFF[boss]! / 60);
    assert.ok(decisions.length / minutes >= floor,
      `${decisions.length} decisions with a spell in ${(minutes * 60).toFixed(1)} s: ${(decisions.length / minutes).toFixed(2)} a minute, needs ${floor.toFixed(2)}`);
    assert.ok(eventsOf(r.events, "heal").every((e) => e.source !== khaonan.id || e.spell !== 0), "no model heal from Khaonan");
  });
}
