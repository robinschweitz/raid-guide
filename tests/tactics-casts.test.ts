import { test } from "node:test";
import assert from "node:assert/strict";
import { castsAt, INSTANT_SHOWN } from "../src/tactics/casts.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { simulate } from "../src/engine/recording.ts";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";

const S = MARROWGAR.spells;
const boss = (unit: number) => unit === 0;

test("a cast with a cast time shows from its start until it goes off, with its progress", () => {
  const events: StreamEvent[] = [
    { t: 1000, e: "cast", unit: 0, spell: S.boneStorm, target: null, ms: 3000 },
    { t: 4000, e: "spell", unit: 0, spell: S.boneStorm, target: null },
  ];
  assert.deepEqual(castsAt(events, 999, boss, [69055]), []);
  assert.deepEqual(castsAt(events, 2500, boss, [69055]), [{ unit: 0, spell: S.boneStorm, from: 1000, ms: 3000, progress: 0.5 }]);
  // Its go is not an instant: nothing once it went off.
  assert.deepEqual(castsAt(events, 4200, boss, [69055]), []);
});

test("an instant shows a short while after its go; his melee swing (Bone Slice) and players' spells never", () => {
  const events: StreamEvent[] = [
    { t: 1000, e: "spell", unit: 0, spell: S.coldflame, target: 3 },
    { t: 1100, e: "spell", unit: 0, spell: S.boneSlice, target: 2 },
    { t: 1200, e: "spell", unit: 4, spell: 355, target: 0 },
  ];
  assert.deepEqual(castsAt(events, 1000 + INSTANT_SHOWN / 2, boss, [69055]), [{ unit: 0, spell: S.coldflame, from: 1000, ms: 0, progress: 0.5 }]);
  assert.deepEqual(castsAt(events, 1000 + INSTANT_SHOWN, boss, [69055]), []);
});

test("with the module's casts given, an instant the boss casts for another's aura (Haunt's heal 48210) is not shown", () => {
  const events: StreamEvent[] = [{ t: 1000, e: "spell", unit: 0, spell: 48210, target: 3 }, { t: 1000, e: "spell", unit: 0, spell: S.coldflame, target: 3 }];
  assert.deepEqual(castsAt(events, 1200, boss, [69055], [S.coldflame]).map((c) => c.spell), [S.coldflame]);
});

test("a recorded run shows his Bone Storm cast before the storm", () => {
  const r = simulate({ profile: "azerothcore", playbook: JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook, start: "storm", difficulty: "10n", seed: 7, seconds: 20 });
  const cast = r.events.find((e) => e.e === "cast" && e.spell === S.boneStorm)!;
  const shown = castsAt(r.events, cast.t + 1500, (u) => u === r.frames[0]!.units[0]!.id, bossOf("marrowgar").show.swings);
  assert.equal(shown.length, 1);
  assert.equal(shown[0]!.spell, S.boneStorm);
});

test("every spell a cast bar shows in a run is one of his module's casts (its name and icon are loaded)", async () => {
  const CAST_SPELLS = bossOf("marrowgar").show.casts;
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  for (const difficulty of ["10n", "10h", "25h"] as const) {
    for (const start of ["pull", "storm"] as const) {
      const r = simulate({ profile: "azerothcore", playbook, start, difficulty, seed: 3, seconds: 90 });
      const bossId = r.frames[0]!.units.find((u) => u.kind === "boss")!.id;
      for (const ev of r.events) {
        if (ev.e !== "cast" && ev.e !== "spell") continue;
        for (const cast of castsAt(r.events, ev.t + 1, (u) => u === bossId, bossOf("marrowgar").show.swings, CAST_SPELLS)) assert.ok(CAST_SPELLS.includes(cast.spell), `${difficulty} ${start}: spell ${cast.spell}`);
      }
    }
  }
});
