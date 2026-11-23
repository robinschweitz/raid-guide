// S1c Task 8: the bosses still die with the Fire Mage casting its rotation (the declared change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed 1: the boss dies and the Fire Mage cast its rotation`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ playbook, seed: 1, start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss", `${boss} alive at ${r.summary.bossHp.toFixed(0)} %`);
    const mage = r.frames[0]!.units.find((u) => u.cls === "mage")!;
    const cast = eventsOf(r.events, "decision").filter((d) => d.unit === mage.id && d.spell !== undefined);
    assert.ok(cast.length >= 50, `${cast.length} casts`);
    assert.ok(eventsOf(r.events, "damage").every((e) => e.source !== mage.id || e.spell !== 0), "the mage's damage is its spells'");
  });
}
