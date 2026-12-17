// The rogue's own threat reduction: Rogue Passive (DND) 21184, SPELL_AURA_MOD_THREAT -29 % for every school (Spell.dbc), learnt with the
// skill line Combat 38 that every rogue has (SkillLineAbility.dbc row 12039, AcquireMethod 2; Player::learnSkillRewardedSpells
// Player.cpp l.12281–12326; specs.ts CLASS_PASSIVES). ThreatManager::CalculateModifiedThreat multiplies a hit's threat by it (TM l.733–753).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { schoolThreatFactor } from "../src/engine/spells/mods.ts";

const ROGUE_PASSIVE = 21184;
const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));

test("the Combat Rogue's sheet holds Rogue Passive 21184: her threat is 0.71 of every school's", () => {
  const { world } = buildScenario({ profile: "azerothcore", seed: 7, start: "storm", difficulty: "10n", playbook });
  const rogue = world.units.find((u) => u.cls === "rogue")!;
  assert.ok(rogue.sheet!.auras.includes(ROGUE_PASSIVE));
  for (const school of [1, 2, 4, 8, 16, 32, 64]) assert.ok(Math.abs(schoolThreatFactor(rogue, school) - 0.71) < 1e-6, `school ${school}`);
  const other = world.units.find((u) => u.kind === "player" && u.cls !== "rogue")!;
  assert.ok(!other.sheet!.auras.includes(ROGUE_PASSIVE));
});

test("her first white hit on Marrowgar puts 0.71 of its damage on his list", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, start: "storm", difficulty: "10n", playbook });
  const rogue = world.units.find((u) => u.cls === "rogue")!;
  const boss = world.units[0]!;
  let hit: { t: number; amount: number } | undefined;
  for (let i = 0; i < 200 && !hit; i++) {
    const before = boss.threat[rogue.id] ?? 0, n = world.events.length;
    run(world, 50, systems);
    const mine = world.events.slice(n).filter((e) => (e as { source?: number }).source === rogue.id || (e as { unit?: number }).unit === rogue.id);
    const swings = eventsOf(mine, "damage").filter((e) => e.unit === boss.id && e.spell === 6603);
    // A step with her white hit alone (no poison, no spell launch that adds Spell::HandleThreatSpells' flat amount).
    if (swings.length === 1 && eventsOf(mine, "spell").length === 0 && eventsOf(mine, "damage").length === 1) {
      assert.ok(Math.abs((boss.threat[rogue.id] ?? 0) - before - swings[0]!.amount * 0.71) < 1, `${(boss.threat[rogue.id] ?? 0) - before} for ${swings[0]!.amount}`);
      hit = swings[0]!;
    }
  }
  assert.ok(hit, "a white hit alone within 10 s");
});
