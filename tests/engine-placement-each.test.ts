import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { simulate } from "../src/engine/recording.ts";

test("mode each: every member of a slot stands on its own spot, in member order; one past the list takes the last", () => {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  const spots: [number, number][] = [[-520, 2200], [-520, 2222]];
  book.phases.find((p) => p.id === "countdown")!.places["ranged"] = { mode: "each", spots };
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 2 });
  const frame = r.frames.find((f) => f.stage === "countdown")!;
  const ranged = frame.units.filter((u) => u.slot === "ranged").sort((a, b) => a.id - b.id);
  assert.equal(ranged.length, 3);
  const at = ranged.map((u) => [frame.orders[u.id]!.x, frame.orders[u.id]!.y]);
  assert.deepEqual(at, [spots[0], spots[1], spots[1]]);
  assert.equal(frame.orders[ranged[0]!.id]!.why.kind, "fixed");
});
