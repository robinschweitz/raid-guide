// S7c1 Task 13: Stalorent on the runner through ROTATIONS (rotations.ts loads server/rotations/disc-priest.json): the three 10N fights
// still die with her healing, she casts her rotation, never a model heal, and her Power Word: Shield lands on a model member (a unit
// that casts no rotation: absorb.ts on a model).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const PWS = 48066;
/** The raid's members with no rotation in ROTATIONS (models): S7c1's raid (raid.ts) as it stands. */
const MODELS = ["Teresa", "Ocnan", "Stellena", "Kalexand", "Yegos"];

test("ROTATIONS carries the disc rotation for priest:healer", () => {
  assert.equal(ROTATIONS["priest:healer"]?.spec, "priest:healer");
});

// Deathwhisper's pull wipes in seed 1 since her and the cultists' melee follow AzerothCore's formula: her lowest killing seed, 2
// (tests/engine-deathwhisper.test.ts PULL_KILLS).
const seedOf = (boss: string): number => (boss === "deathwhisper" ? 2 : 1);

// "She cast her rotation" as a rate over the fight's own clock (summary.engaged to the stage null), not a count. The count of 50
// (S7c1, 7 Dec 2026) was met by fights of their length then; the ICC zone buff (iccBuff.ts, +30 % on azerothcore) shortened them,
// Marrowgar 10N seed 1 from 167.05 s to 123.25 s, and her decisions with a spell with it, 71 to 49, at about the same rate (25.5 and
// 23.9 a minute). No seed of 1–16 reaches 50 in the shorter fight (44–49), so no seed chosen by the rule above keeps the count. The
// floor is the strictest rate the count asked of the three fights without the buff: 50 in the shortest of them (Marrowgar 167.05 s;
// Deathwhisper 190.85 s, Saurfang 226.45 s, measured 17 Dec 2026 with world.iccBuff unset), 17.96 a minute.
const DECISIONS_PER_MINUTE = 50 / (167.05 / 60);

for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  test(`${boss} 10n, pull, seed ${seedOf(boss)}: the boss dies; Stalorent cast her rotation; no model heal from her; a PW:S on a model member`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ profile: "azerothcore", playbook, seed: seedOf(boss), start: "pull", difficulty: "10n", seconds: 600, toEnd: true, every: 1000 });
    assert.equal(r.summary.over, "boss");
    const units = r.frames[0]!.units;
    const st = units.find((u) => u.name === "Stalorent")!;
    const decisions = eventsOf(r.events, "decision").filter((d) => d.unit === st.id && d.spell !== undefined);
    const over = r.summary.stages.find((s) => s.stage === null)!.t;
    const minutes = (over - r.summary.engaged!) / 60000;
    assert.ok(decisions.length / minutes >= DECISIONS_PER_MINUTE,
      `${decisions.length} decisions with a spell in ${(minutes * 60).toFixed(1)} s: ${(decisions.length / minutes).toFixed(2)} a minute, needs ${DECISIONS_PER_MINUTE.toFixed(2)}`);
    const heals = eventsOf(r.events, "heal").filter((e) => e.source === st.id);
    assert.ok(heals.length > 0);
    assert.deepEqual(heals.filter((e) => !e.spell), [], "every heal from her names a spell");
    const models = new Set(units.filter((u) => MODELS.includes(u.name)).map((u) => u.id));
    assert.equal(models.size, MODELS.length);
    assert.ok(eventsOf(r.events, "aura").some((e) => e.on && e.spell === PWS && e.source === st.id && models.has(e.unit)), "a PW:S from her on a model member");
  });
}
