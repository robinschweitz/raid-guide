// Charmed runners, the threat fix (Fable, 7 Dec 2026): a creature does not keep attacking a player its charmer dominates. SetCharmedBy gives
// him the charmer's faction (U l.14377–14378); a creature's reference to a friend goes offline (ThreatReference::ShouldBeOffline, TM
// l.112–121; Creature::_IsTargetAcceptable, Creature.cpp l.2624–2630), the creature takes its next victim (GetCurrentVictim l.250–251,
// ReselectVictim l.645–646) and the reference is online again, with its threat, when the charm ends (combat.ts offline).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { step, inWorld } from "../src/engine/world.ts";
import { addThreat, removeAura, reselectVictim, victim } from "../src/engine/combat.ts";
import { applyDominateMind, DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { charmTables } from "../src/engine/hooks.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
const DOMINATE_MIND = DEATHWHISPER.spells.dominateMind;

/** A 10H Deathwhisper pull with casters, run until a cultist's victim is a player. */
function cultistOnPlayer(): { world: World; systems: Parameters<typeof step>[1]; her: Unit; cultist: Unit; tank: Unit } {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10h", casters: true });
  const her = inWorld(world).find((u) => u.kind === "boss")!;
  for (let i = 0; i < 1200; i++) {
    step(world, systems);
    const cultist = inWorld(world).find((u) => u.alive && (u.kind === "fanatic" || u.kind === "adherent") && victim(world, u) !== null && world.units[victim(world, u)!]!.kind === "player");
    if (cultist) return { world, systems, her, cultist, tank: world.units[victim(world, cultist)!]! };
  }
  throw new Error("no cultist on a player in 60 s");
}

test("every Deathwhisper unit declares its faction (UnitDef.faction): 21, the Shade 974", () => {
  const units = charmTables["deathwhisper"]!.units;
  for (const [kind, def] of Object.entries(units)) assert.equal(def.faction, kind === "shade" ? 974 : 21, kind);
});

test("a cultist drops the player she charms at its next ask, keeps his threat, and holds him again after the charm", () => {
  const { world, her, cultist, tank } = cultistOnPlayer();
  const threat = cultist.threat[tank.id]!;
  applyDominateMind(world, her, tank);
  const next = victim(world, cultist);
  assert.notEqual(next, tank.id, "the cultist's victim is not the charmed player (GetCurrentVictim → ShouldBeOffline)");
  assert.ok(next === null || world.units[next]!.alive);
  assert.notEqual(victim(world, her), tank.id, "nor hers (GetCharmerOrOwnerOrSelf, U l.6901)");
  assert.equal(cultist.threat[tank.id], threat, "the reference keeps its threat");
  // Threat added while offline stays on the reference (AddThreat l.496: the amount, then UpdateOffline).
  addThreat(cultist, tank, 1e6, { ignoreModifiers: true });
  assert.notEqual(reselectVictim(world, cultist), tank.id, "offline: not chosen whatever its threat");
  removeAura(world, tank, DOMINATE_MIND);
  assert.equal(reselectVictim(world, cultist), tank.id, "online again after the charm, his threat the highest");
});

test("a 10H run with charms: no Deathwhisper creature targets or hits a player who was under Dominate Mind before the step", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed: 7, start: "pull", difficulty: "10h", casters: true });
  const charmed = (u: Unit | undefined): boolean => !!u && u.kind === "player" && u.auras.some((a) => a.spell === DOMINATE_MIND);
  let seen = 0;
  for (let i = 0; i < 2400; i++) {
    const before = new Set(inWorld(world).filter(charmed).map((u) => u.id));
    const from = world.events.length;
    step(world, systems);
    const still = (id: number | null | undefined): boolean => id !== null && id !== undefined && before.has(id) && charmed(world.units[id]);
    for (const u of inWorld(world)) {
      if (u.kind === "player" || u.kind === "pet" || !u.alive) continue;
      assert.ok(!still(u.target), `${u.name} targets ${world.units[u.target!]?.name} at ${world.time}`);
    }
    for (const e of world.events.slice(from)) {
      if (e.e !== "damage" || !still(e.unit)) continue;
      const source = world.units[e.source]!;
      assert.ok(source.kind === "player" || source.kind === "pet", `${source.name} hit ${world.units[e.unit]!.name} (${e.spell}) at ${world.time}`);
    }
    seen += before.size;
  }
  assert.ok(seen > 0, "a charm happened in the 120 s");
});
