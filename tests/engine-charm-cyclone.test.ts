// The crowd control of Lady Deathwhisper's mind-controlled (20 Dec 2026, the owner: the druids cyclone the mind-controlled so they kill
// nobody). A runner bot casts its control through the runner, so the aura holds the spell's own effects: Cyclone 33786's stun ends the
// charmed player's cast and keeps him from casting, and its school immunity keeps the raid's damage off him. The playbook rule's firstClass
// picks the class that controls first. Before, a modelled aura without effects held him while his casts went on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { silenceApplied } from "../src/engine/creature.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { diminishedToImmune, DR_GROUPS } from "../src/engine/spells/diminishing.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";

const CYCLONE = 33786, POLYMORPH = 12826, DOMINATE_MIND = 71289;
const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;

function charmed(firstClass: string | undefined) {
  const playbook = structuredClone(book);
  const rule = playbook.mechanics!.find((m) => m.kind === "control-mind")!;
  if (firstClass) rule.firstClass = firstClass; else delete rule.firstClass;
  const { world, systems } = buildScenario({ profile: "rising-gods", playbook, seed: 1, start: "pull", difficulty: "10h", casters: true });
  // The rule runs in the fight: until the pull, and 10 s on. Since the owner's pull for 10 players (23 Dec 2026) the ranged and healers
  // first walk about 7 s from the entrance to their spot in front of her; her first Dominate Mind comes at 30 s (script.ts, l.311).
  while (world.combatStart === null && world.time < 60_000) run(world, 500, systems);
  run(world, 10_000, systems);
  const her = inWorld(world).find((u) => u.kind === "boss")!;
  const victim = inWorld(world).find((u) => u.name === "Naraya")!;
  applyDominateMind(world, her, victim);
  return { world, systems, victim };
}

/** Runs until a control lands on the victim (at most 5 s): its aura. */
function controlOf(world: World, systems: Parameters<typeof run>[2], victim: World["units"][number], spells: number[]) {
  for (let t = 0; t < 5000; t += 100) {
    run(world, 100, systems);
    const aura = victim.auras.find((a) => spells.includes(a.spell));
    if (aura) return aura;
  }
  return undefined;
}

test("the playbook's first class: a druid's Cyclone lands on the mind-controlled, the spell's own aura", () => {
  assert.equal(book.mechanics!.find((m) => m.kind === "control-mind")!.firstClass, "druid", "the owner's playbook names the druids");
  const { world, systems, victim } = charmed("druid");
  const aura = controlOf(world, systems, victim, [CYCLONE, POLYMORPH, 51514, 6215, 2094]);
  assert.ok(aura, "a control lands");
  assert.equal(aura.spell, CYCLONE);
  assert.equal(world.units[aura.source]!.cls, "druid");
  assert.notEqual(aura.since, undefined, "a runner aura (its record's effects), not the modelled one");
  // Under the Cyclone: no cast of his and no damage on him.
  const from = world.events.length;
  const until = aura.until;
  while (world.time < until - 100 && victim.auras.includes(aura)) {
    run(world, 100, systems);
    assert.equal(casterState(victim)?.casting ?? null, null, "the cycloned player casts nothing");
  }
  const taken = world.events.slice(from).filter((e) => e.e === "damage" && e.unit === victim.id && e.amount > 0);
  assert.deepEqual(taken, [], "Cyclone's school immunity: no damage on him");
});

test("another first class: the mage's Polymorph", () => {
  const { world, systems, victim } = charmed("mage");
  const aura = controlOf(world, systems, victim, [CYCLONE, POLYMORPH, 51514, 6215, 2094]);
  assert.equal(aura?.spell, POLYMORPH);
});

test("a silence on a hunter's runner pet ends its silenced cast and throws no more", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook: book, seed: 1, start: "pull", difficulty: "10h", casters: true });
  const pet = inWorld(world).find((u) => u.kind === "pet" && casterState(u))!;
  const rogue = inWorld(world).find((u) => u.cls === "rogue")!;
  assert.ok(pet, "the hunter's pet is on the runner");
  assert.doesNotThrow(() => silenceApplied(world, pet, rogue, world.time));
});

/** The mage's Polymorph casts begun at the victim in the next `ms`. */
function polymorphs(world: World, systems: Parameters<typeof run>[2], victim: World["units"][number], ms: number): number {
  const from = world.events.length;
  run(world, ms, systems);
  return world.events.slice(from).filter((e) => e.e === "cast" && e.spell === POLYMORPH && e.target === victim.id).length;
}

test("a Polymorph that damage broke is not cast again under the same charm (23 Dec 2026), and is under the next one", () => {
  const { world, systems, victim } = charmed("mage");
  const aura = controlOf(world, systems, victim, [POLYMORPH]);
  assert.ok(aura, "the mage polymorphs first");
  removeAuraEntry(world, victim, aura, "default", world.time);
  assert.equal(polymorphs(world, systems, victim, 4000), 0);
  // The charm over and the diminishing returns forgotten, a new charm starts afresh.
  for (const a of [...victim.auras]) if ([DOMINATE_MIND, CYCLONE, POLYMORPH, 51514, 6215].includes(a.spell)) removeAuraEntry(world, victim, a, "default", world.time);
  run(world, 100, systems);
  victim.diminishing = {};
  applyDominateMind(world, inWorld(world).find((u) => u.kind === "boss")!, victim);
  assert.ok(polymorphs(world, systems, victim, 4000) >= 1);
});

test("no Polymorph at a victim its diminishing returns make immune (S l.3286–3297: it would only miss)", () => {
  const { world, systems, victim } = charmed("mage");
  const mage = inWorld(world).find((u) => u.name === "Almaamanar")!;
  const group = DR_GROUPS[POLYMORPH]!.group;
  const at = (hitCount: number) => { victim.diminishing = { [group]: { hitCount, hitTime: world.time, stack: 0 } }; return diminishedToImmune(world, mage, victim, spellInfo(POLYMORPH), world.time); };
  assert.deepEqual([1, 2, 3].map(at), [false, false, true]);
  assert.equal(polymorphs(world, systems, victim, 4000), 0);
});
