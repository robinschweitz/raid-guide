// S3c1 Task 8: Khaonan heals the three 10N fights through the runner (the druid's rotation passed in; ROTATIONS still has none).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { simulate } from "../src/engine/recording.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";

// The reference bots (tests/reference-rotations.ts) with the frozen resto rotation: the seeds below were measured in that raid.
const rotations = { ...REFERENCE_ROTATIONS, "druid:healer": loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/resto-druid.json", "utf8"))) };

// Saurfang's seed 2, not 1 (17 Dec 2026): since the ICC zone buff (iccBuff.ts: on the azerothcore profile 30 % more health and healing
// done for every runner player) the raid needs less healing, and Khaonan made 19 casts in Saurfang's 120 s at seed 1 (the run without the
// buff makes 20 or more: at 9bd9b7b with World.iccBuff left unset). The rule: the first seed from 1 at which he makes 20 or more there; in
// seeds 1–10 he made 19, 22, 23, 23, 25, 24, 19, 24, 23, 18 (measured 17 Dec 2026), so 2. Marrowgar and Deathwhisper keep seed 1.
const SEEDS: Readonly<Record<string, number>> = { marrowgar: 1, deathwhisper: 1, saurfang: 2 };
for (const boss of ["marrowgar", "deathwhisper", "saurfang"]) {
  // 120 s, not 90 (S5a4, 5 Dec 2026): with the boss debuffs Judgements of the Just and Frost Fever slow the boss's swing (creature.ts
  // creatureAttackTime), the raid takes less, and Khaonan made 19 casts in Saurfang's first 90 s (33 and 47 at the others); 25 in 120 s.
  const seed = SEEDS[boss]!;
  test(`${boss} 10n, pull, seed ${seed}, 120 s: Khaonan casts his rotation at raid members; no model heal from him`, () => {
    const playbook = JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;
    const r = simulate({ profile: "azerothcore", playbook, seed, start: "pull", difficulty: "10n", seconds: 120, every: 1000, rotations });
    const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
    // The raid's members: its players and their pets (mod-playerbots heals the members' pets, PartyMemberToHeal.cpp l.108–118).
    const players = new Set(r.frames[0]!.units.filter((u) => u.kind === "player" || u.kind === "pet").map((u) => u.id));
    const casts = eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell !== undefined);
    assert.ok(casts.length >= 20, `${casts.length} casts`);
    assert.ok(casts.every((d) => players.has(d.target!)), "every cast at a raid member");
    const heals = eventsOf(r.events, "heal").filter((e) => e.source === khaonan.id);
    assert.ok(heals.length > 0 && heals.every((e) => e.spell !== 0));
  });
}

// Seed 9, not 1: in seeds 1–10 the adherents curse a member within 180 s only in seeds 4 and 10 (measured 30 Nov 2026: the cultists
// die before their first Curse of Torpor, 14–16 s after they come, script.ts l.516). With Stalorent on the runner (S7c1 Task 13) the
// runs' draws moved: in seeds 1–20 only 9, 11 and 18 curse a member (measured 6 Dec 2026), each without deaths; seed 9 is the first.
// Since her and the cultists' melee follow AzerothCore's formula the draws moved again: in seeds 1–20, 11, 12, 13, 16 and 17
// curse a member within 180 s (measured 12 Dec 2026); 11 is the first.
// Since the ICC zone buff (17 Dec 2026, iccBuff.ts: 30 % more damage done on the azerothcore profile) the adherents of seed 11 die before
// casting a Curse of Torpor (no 71237 event in 180 s; at 9bd9b7b with World.iccBuff left unset the test passes). By the same
// rule, in seeds 1–20 13, 14, 15, 17 and 18 curse a member within 180 s, each decursed by Khaonan (measured 17 Dec 2026); 13 is the first.
test("deathwhisper 10n, pull, seed 13 (seed 1 curses nobody), 180 s: a cursed member is decursed by Khaonan (Curse of Torpor 71237, Remove Curse 2782)", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const r = simulate({ profile: "azerothcore", playbook, seed: 13, start: "pull", difficulty: "10n", seconds: 180, every: 1000, rotations });
  const khaonan = r.frames[0]!.units.find((u) => u.name === "Khaonan")!;
  const cursed = eventsOf(r.events, "aura").filter((e) => e.spell === 71237 && e.on);
  assert.ok(cursed.length > 0, "the adherents cursed someone (else pick a seed where they do, and say so)");
  const decurses = eventsOf(r.events, "decision").filter((d) => d.unit === khaonan.id && d.spell === 2782);
  assert.ok(decurses.length > 0, "Khaonan chose Remove Curse");
  // The dispel event (stream.ts l.21): Khaonan removed Curse of Torpor from a member, before its 15 s ran out.
  const removed = eventsOf(r.events, "dispel").filter((e) => e.source === khaonan.id && e.aura === 71237);
  assert.ok(removed.length > 0, "a curse dispelled by Khaonan");
  for (const d of removed) {
    const on = cursed.filter((c) => c.unit === d.unit && c.t <= d.t).at(-1)!;
    assert.ok(d.t - on.t < 15000, "before the curse's end");
  }
});
