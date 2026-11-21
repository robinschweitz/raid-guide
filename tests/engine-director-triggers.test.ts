import { test } from "node:test";
import assert from "node:assert/strict";
import { simulate } from "../src/engine/recording.ts";
import { goldenPlaybook } from "../tools/golden.ts";
import type { Playbook } from "../src/engine/playbook.ts";

// Today's behaviour, measured on 21 Nov 2026 before the triggers became data (plan A, Task 2). A phase
// that is not set off by a cast or an aura switches after two director ticks (200 ms each).

/** The frozen plan with one phase added in front of `before` (or first), copying Normal's spots. */
function withPhase(id: string, when: string, before: string | null): Playbook {
  const book = goldenPlaybook();
  const normal = book.phases.find((p) => p.id === "normal")!;
  const phase = { id, when, places: structuredClone(normal.places) };
  const at = before === null ? 0 : book.phases.findIndex((p) => p.id === before);
  book.phases.splice(at, 0, phase);
  return book;
}

test("after-storm holds for 10 s once Bone Storm leaves him (10N storm start, seed 7)", () => {
  const r = simulate({ playbook: withPhase("after", "after-storm", "normal"), start: "storm", difficulty: "10n", seed: 7, seconds: 60 });
  const off = r.events.find((e) => e.e === "aura" && e.unit === 0 && e.spell === 69076 && !e.on);
  assert.equal(off?.t, 31100);
  assert.deepEqual(r.summary.stages.slice(-2), [{ stage: "after", t: 31450 }, { stage: "normal", t: 41450 }]);
});

test("spikes holds while a Bone Spike stands (10N spikes start, seed 7)", () => {
  const r = simulate({ playbook: withPhase("spike-up", "spikes", null), start: "spikes", difficulty: "10n", seed: 7, seconds: 40 });
  assert.deepEqual(r.summary.stages.filter((s) => s.t >= 11000), [
    { stage: "spike-up", t: 11250 }, { stage: "normal", t: 12850 }, { stage: "spike-up", t: 26650 }, { stage: "normal", t: 31250 },
  ]);
});
