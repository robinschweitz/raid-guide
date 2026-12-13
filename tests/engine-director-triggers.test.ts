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
  const r = simulate({ profile: "azerothcore", playbook: withPhase("after", "after-storm", "normal"), start: "storm", difficulty: "10n", seed: 7, seconds: 60 });
  const off = r.events.find((e) => e.e === "aura" && e.unit === 0 && e.spell === 69076 && !e.on);
  assert.equal(off?.t, 31100);
  assert.deepEqual(r.summary.stages.slice(-2), [{ stage: "after", t: 31450 }, { stage: "normal", t: 41450 }]);
});

test("spikes holds while a Bone Spike stands (10N spikes start, seed 7)", () => {
  const r = simulate({ profile: "azerothcore", playbook: withPhase("spike-up", "spikes", null), start: "spikes", difficulty: "10n", seed: 7, seconds: 40 });
  // Each Bone Spike's life (its spawn to its death) is a spike-up stage, entered and left within the
  // director's half-second (its 250 ms tick and the two ticks a new stage needs).
  const kinds = new Map<number, string>();
  for (const e of r.events) if (e.e === "spawn") kinds.set(e.unit, e.kind);
  const spikes = r.events.filter((e) => (e.e === "spawn" || e.e === "death") && kinds.get(e.unit) === "spike").map((e) => ({ e: e.e, t: e.t }));
  const stages = r.summary.stages.filter((s) => s.t >= 11000);
  assert.ok(spikes.length >= 4, JSON.stringify(spikes));
  for (let i = 0; i + 1 < spikes.length; i += 2) {
    const up = stages.find((s) => s.stage === "spike-up" && s.t >= spikes[i]!.t);
    const down = stages.find((s) => s.stage === "normal" && s.t >= spikes[i + 1]!.t);
    assert.ok(up && up.t - spikes[i]!.t <= 500, `spike-up after the spawn at ${spikes[i]!.t}: ${JSON.stringify(stages)}`);
    assert.ok(down && down.t - spikes[i + 1]!.t <= 500, `normal after the death at ${spikes[i + 1]!.t}: ${JSON.stringify(stages)}`);
    assert.ok(!stages.some((s) => s.stage === "normal" && s.t > up!.t && s.t < spikes[i + 1]!.t), "it holds while the spike stands");
  }
});
