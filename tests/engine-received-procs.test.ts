// S5b Task 25: a received buff's proc candidate has its provider as caster (Aura::GetCaster); the holder's own passives keep the holder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { candidatesOf } from "../src/engine/spells/procs.ts";
import type { Playbook } from "../src/engine/playbook.ts";

test("Moonkin Aura 24907 on Khaonan: its candidate's caster is Yegos; Khaonan's own talents keep him", () => {
  const book = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, start: "pull", difficulty: "10n", seed: 1 });
  const khaonan = world.units.find((u) => u.name === "Khaonan")!, yegos = world.units.find((u) => u.name === "Yegos")!;
  const cands = candidatesOf(world, khaonan);
  assert.equal(cands.find((c) => c.spell === 24907)!.caster, yegos);
  for (const c of cands.filter((x) => !khaonan.received!.some((r) => r.spell === x.spell))) assert.equal(c.caster, c.held ? world.units[c.held.source] : khaonan);
});
