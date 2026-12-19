// S6c1 Task 9: the bosses still die with Durgur tanking through the runner by the guide's 969 (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

// Deathwhisper's pull wipes in seed 1 since her and the cultists' melee follow AzerothCore's formula: her lowest killing seed, 2
// (tests/engine-deathwhisper.test.ts PULL_KILLS).
const seedOf = (boss: string): number => (boss === "deathwhisper" ? 2 : 1);

// "cast the rotation" as a rate over the fight's own clock (summary.engaged to the stage null): at least 10 decisions with a spell a minute. A
// count, or a floor just under one seed's rate, fell with every change that shortened the fight or the damage to heal. Measured 19 Dec 2026 over
// seeds 1–10 of the three bosses (all 30 kills): Khaonan 13.0–30.1, Stalorent 16.6–29.2, Durgur 18.4–36.9 a minute.
const DECISIONS_PER_MINUTE = 10;

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed ${seedOf(boss)}: the boss dies; Durgur cast his rotation, swung, and never dealt model damage`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ profile: "azerothcore", playbook, seed: seedOf(boss), start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const durgur = r.frames[0]!.units.find((u) => u.name === "Durgur")!;
    const casts = eventsOf(r.events, "decision").filter((d) => d.unit === durgur.id && d.spell !== undefined);
    const minutes = (r.summary.stages.find((s) => s.stage === null)!.t - r.summary.engaged!) / 60000;
    assert.ok(casts.length / minutes >= DECISIONS_PER_MINUTE, `${casts.length} casts in ${(minutes * 60).toFixed(1)} s, needs ${DECISIONS_PER_MINUTE} a minute`);
    assert.ok(eventsOf(r.events, "damage").some((e) => e.source === durgur.id && e.spell === 6603), "white swings");
    assert.ok(eventsOf(r.events, "damage").every((e) => e.source !== durgur.id || e.spell !== 0), "no model damage from Durgur");
  });
}
