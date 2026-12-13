// A boss's summons despawn at his death: BossAI::_JustDied calls SummonList::DespawnAll (ScriptedCreature.cpp l.668–679),
// and JustSummoned put them on the list (Deathwhisper l.465–470, Saurfang l.461, BossAI::JustSummoned l.729–733 for
// Marrowgar's Coldflames). Marrowgar's Bone Spikes are their victims' summons: they let go once his encounter is DONE
// (npc_bone_spike UpdateAI l.452).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { hasAura, kill } from "../src/engine/combat.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { SAURFANG } from "../src/engine/bosses/saurfang/script.ts";
import { MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";

const book = (name: string): Playbook => JSON.parse(readFileSync(`server/playbooks/${name}.json`, "utf8")) as Playbook;
const bossOf = (world: World): Unit => world.units.find((u) => u.kind === "boss")!;

function until(world: World, systems: Parameters<typeof step>[1], done: () => boolean, ms: number): void {
  for (let t = 0; t < ms && !done(); t += world.step) step(world, systems);
  assert.ok(done(), "the state was reached");
}

test("Deathwhisper's death (10H, a phase-two wave) despawns her cultists (alive, fallen or corpses) and her Vengeful Shades at once, after her yell", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("deathwhisper"), seed: 1, start: "phase-two", difficulty: "10h" });
  const her = bossOf(world);
  const summoned = (): Unit[] => inWorld(world).filter((u) => u.summoner === her.id);
  until(world, systems, () => summoned().some((u) => u.kind === "shade") && summoned().some((u) => u.kind !== "shade"), 120000);
  const ids = summoned().map((u) => u.id);
  kill(world, her);
  assert.deepEqual(summoned(), []);
  const at = world.events.filter((e) => e.t === world.time);
  const death = at.findIndex((e) => e.e === "death" && e.unit === her.id);
  const say = at.findIndex((e) => e.e === "say" && e.unit === her.id && e.text === DEATHWHISPER.texts.death);
  assert.ok(death >= 0 && say > death, "the yell follows the death (JustDied l.502)");
  assert.deepEqual(at.filter((e) => e.e === "despawn").map((e) => e.unit), ids);
  assert.ok(at.findIndex((e) => e.e === "despawn") > say, "then _JustDied (l.542)");
  for (let i = 0; i < 40; i++) step(world, systems);
  assert.ok(!eventsOf(world.events, "damage").some((e) => e.t > at[0]!.t && ids.includes(e.source)), "no summon acts after her death");
});

test("Saurfang's death despawns his Blood Beasts before his yell (JustDied l.404, l.407)", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("saurfang"), seed: 1, start: "pull", difficulty: "10n" });
  const him = bossOf(world);
  until(world, systems, () => inWorld(world).some((u) => u.kind === "beast"), 120000);
  const beasts = inWorld(world).filter((u) => u.kind === "beast");
  assert.ok(beasts.every((u) => u.summoner === him.id));
  kill(world, him);
  assert.ok(!inWorld(world).some((u) => u.kind === "beast"));
  const at = world.events.filter((e) => e.t === world.time);
  const lastDespawn = at.map((e) => e.e).lastIndexOf("despawn");
  assert.ok(lastDespawn >= 0 && at.findIndex((e) => e.e === "say" && e.text === SAURFANG.texts.death) > lastDespawn);
});

test("Marrowgar's death despawns his Coldflame heads; the Bone Spikes let their victims go at their next update", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book("marrowgar"), seed: 1, start: "spikes", difficulty: "10n" });
  const him = bossOf(world);
  const heads = (): Unit[] => inWorld(world).filter((u) => u.kind === "coldflame" && u.ai.head === true);
  until(world, systems, () => inWorld(world).some((u) => u.kind === "spike") && heads().length > 0, 60000);
  assert.ok(heads().every((u) => u.summoner === him.id));
  const spikes = inWorld(world).filter((u) => u.kind === "spike");
  const victims = spikes.map((s) => world.units[s.ai.impaled as number]!);
  assert.ok(victims.every((v) => hasAura(v, MARROWGAR.spells.impaled)));
  kill(world, him);
  assert.deepEqual(heads(), []);
  step(world, systems);
  assert.ok(!inWorld(world).some((u) => u.kind === "spike"), "the spikes are gone");
  for (const v of victims) assert.ok(!hasAura(v, MARROWGAR.spells.impaled), `${v.name} is free`);
  assert.ok(spikes.every((s) => eventsOf(world.events, "despawn").some((e) => e.unit === s.id)), "despawned, not killed");
});
