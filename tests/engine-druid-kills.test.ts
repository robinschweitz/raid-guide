// S3c1 Task 11: the bosses still die with Khaonan healing through the runner (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1: the boss dies; Khaonan healed through his rotation, never the model`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
    assert.ok(eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined).length >= 50);
    assert.ok(eventsOf(r.events, "heal").every((e) => e.source !== khaonan.id || e.spell !== 0), "no model heal from Khaonan");
  });
}
