// S6c1 Task 6: Divine Sacrifice as a playbook rule shaped like Heroism's (divineSacrifice.ts) [Fable, 5 Dec 2026, answer 5]: without the
// rule no bot casts it; with it, Durgur (a runner paladin of its slots) casts 64205 once per attempt through the runner, at the pull or at
// the rule's boss health, and Divine Guardian's 70940 reaches the raid (spell_pal_divine_sacrifice PAL l.604–647, S6a Task 10). The
// models' side (Task 9b, tests/engine-divine-sacrifice-models.test.ts) lets the rule run with model members in a fight of physical damage
// (Saurfang); a fight with a magic school refuses it at the build.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Mechanic, Playbook } from "../src/engine/playbook.ts";

const PROT = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")));
const DIVINE_SACRIFICE = 64205, DIVINE_GUARDIAN = 70940;

function saurfang(rule?: Partial<Mechanic>, ms = 30_000) {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  if (rule) playbook.mechanics = [...(playbook.mechanics ?? []), { id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id), ...rule }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: { ...ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  run(world, ms, systems);
  return { world, durgur, casts: casterState(durgur)!.log.filter((l) => l.spell === DIVINE_SACRIFICE) };
}

test("every module carries the kind, with its icon", () => {
  const m = bossOf("saurfang");
  assert.equal(m.mechanics["divine-sacrifice"]?.rule, "divine-sacrifice");
  assert.equal(m.show.icons["divineSacrifice"], DIVINE_SACRIFICE);
});

test("no rule: Durgur never casts Divine Sacrifice", () => {
  assert.equal(saurfang(undefined).casts.length, 0);
});

// The lab (the dummy; Almaamanar, Valdris and Durgur, all runners: server/playbooks/dummy.json since S6c1 Task 10).
function lab(rule?: Partial<Mechanic>, ms = 30_000) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8")) as Playbook;
  if (rule) playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id), ...rule }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: { ...ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  run(world, ms, systems);
  return { world, durgur, casts: casterState(durgur)!.log.filter((l) => l.spell === DIVINE_SACRIFICE) };
}

test("a rule at the pull (the lab): one Divine Sacrifice from Durgur through the runner, once, at the pull; 70940 reaches the raid", () => {
  const { world, casts } = lab({}, 30_000);
  assert.equal(casts.length, 1);
  assert.equal(world.run!.divineSacrifice!["ds"], casts[0]!.launched);
  // Before his own decision of that ms (requestCast `first`: mod-playerbots' trigger at ACTION_HIGH + 5, above the rotation): at the pull.
  assert.equal(casts[0]!.launched, world.combatStart!);
  const valdris = inWorld(world).find((u) => u.name === "Valdris")!;
  assert.ok(world.events.some((e) => e.e === "aura" && (e as { spell?: number; unit?: number }).spell === DIVINE_GUARDIAN && (e as { unit?: number }).unit === valdris.id)
    || valdris.auras.some((a) => a.spell === DIVINE_GUARDIAN), "Divine Guardian's 70940 on Valdris");
});

test("a rule with model members in the raid (Saurfang, physical damage): it fires at the pull; in Marrowgar's fight (Coldflame, fire) it is refused at the build", () => {
  const { world, casts } = saurfang({}, 30_000);
  assert.equal(casts.length, 1);
  assert.equal(casts[0]!.launched, world.combatStart!);
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  playbook.mechanics = [...(playbook.mechanics ?? []), { id: "ds", kind: "divine-sacrifice", slots: playbook.slots.map((s) => s.id) }];
  assert.throws(() => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook }), /spell 69146 of school 16.*partial resist/);
});

test("a rule at a boss health: not before the boss is at or below it", () => {
  assert.equal(saurfang({ health: 10 }, 30_000).casts.length, 0);
});

test("a stage the playbook lacks, or a health outside 1–99, is the playbook's error at the build", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: ["mt"], stage: "nope" }];
  assert.throws(() => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook }), /no stage "nope"/);
  playbook.mechanics = [{ id: "ds", kind: "divine-sacrifice", slots: ["mt"], health: 100 }];
  assert.throws(() => buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook }), /health must be 1–99/);
});
