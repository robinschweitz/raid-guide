// 22 Dec 2026: Lady Deathwhisper takes three players at once in 25 heroic (DATA_DOMINATE_MIND's targets). A bot's crowd control holds one of them:
// Cyclone, Polymorph and Hex carry SPELL_ATTR5_LIMIT_N (a new target loses the old one's), so each helper takes one (bots.ts controlsAnother).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";

const CONTROLS = new Set([33786, 12826, 51514, 10890, 6215]);

test("three mind-controlled players are held at once, each by a helper of its own", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8"));
  // Seed 2: with the 264 gear (22 Dec 2026) one of the three is dead before the 25 s are over on seed 1.
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 2, difficulty: "25h", start: "pull", playbook });
  while (world.combatStart === null) run(world, 50, systems);
  // The raid stands at its places (at the pull it still runs in, and a walk ends a control's cast); her own Dominate Mind comes later.
  run(world, 25_000, systems);
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  // The living ones: who is dead by now differs with the playbook (23 Dec 2026).
  const taken = inWorld(world).filter((u) => u.kind === "player" && u.role === "melee" && u.alive).slice(0, 3);
  for (const u of taken) applyDominateMind(world, boss, u);
  // The half second of INTERRUPT_DELAY, a global cooldown and a 1.5 s cast.
  const helpers = new Map<number, number>();
  let most = 0;
  for (let t = 0; t < 5000; t += 50) {
    run(world, 50, systems);
    const held = taken.filter((u) => u.auras.some((a) => CONTROLS.has(a.spell)));
    if (held.length > most) { most = held.length; helpers.clear(); for (const u of held) helpers.set(u.id, u.auras.find((a) => CONTROLS.has(a.spell))!.source!); }
  }
  assert.equal(most, 3, "all three under a control at one moment");
  assert.equal(new Set(helpers.values()).size, 3, "three helpers");
});
