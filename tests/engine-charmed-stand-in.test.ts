// S6c1 [Fable, 6 Dec 2026, Q3 answer B]: a charmed runner's hit is the stand-in of bots.ts (MODELS[role].dps × 3 s), not his own
// swing, so it raises none of his attacker procs (a paladin's 26016, 31801, 53585, 64571): a recorded deviation. AzerothCore's charmed
// player runs SimpleCharmedAI (UnitAI.cpp l.471–493: AttackStart only), so his damage is his own white swing with its procs; that is
// the later stage "charmed runners". The exemption is the stand-in's call site only (combat.ts strike's `charmedStandIn`): every other
// model melee hit by a holder of such a proc aura still throws (procs.ts procModelMelee).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { addAura, strike } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const DOMINATE_MIND = 71289;

function marrowgar() {
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", playbook });
  const unit = (name: string) => inWorld(world).find((u) => u.name === name)!;
  run(world, 20_000, systems);
  return { world, systems, durgur: unit("Durgur"), valdris: unit("Valdris"), boss: inWorld(world).find((u) => u.kind === "boss")! };
}

test("the bound: his model melee hit without the stand-in mark still throws (he holds 26016, 31801, 53585, 64571: sheet passives and his seal)", () => {
  const { world, durgur, valdris } = marrowgar();
  let threw: unknown = null;
  for (let i = 0; i < 40 && !threw; i++) { try { strike(world, durgur, valdris, 2000); } catch (e) { threw = e; } valdris.hp = valdris.maxHp; }
  assert.match(String(threw), /holds the proc aura .*not built/);
});

test("the charmed stand-in: Durgur's hits on a runner land, and none of his procs fires", () => {
  const { world, durgur, valdris } = marrowgar();
  const from = world.events.length;
  for (let i = 0; i < 40; i++) { strike(world, durgur, valdris, 2000, 0, { charmedStandIn: true }); valdris.hp = valdris.maxHp; }
  const events = world.events.slice(from);
  assert.ok(eventsOf(events, "damage").some((e) => e.source === durgur.id && e.unit === valdris.id && e.spell === 0 && e.amount > 0), "a landed hit");
  assert.deepEqual(eventsOf(events, "damage").filter((e) => e.source === durgur.id && e.spell !== 0).map((e) => e.spell), [], "no proc damage (42463, 31803…)");
  assert.deepEqual(eventsOf(events, "aura").filter((e) => e.source === durgur.id && e.unit === valdris.id).map((e) => e.spell), [], "no proc aura on the victim");
});

test("bots.ts: a charmed Durgur strikes a raid member through the stand-in, with no throw and no proc", () => {
  const { world, systems, durgur, valdris, boss } = marrowgar();
  const module = bossOf("marrowgar") as { charms: readonly number[] };
  const charms = module.charms;
  module.charms = [DOMINATE_MIND];
  // Next to Valdris, nearer to him than to anyone else, so the stand-in's victim is a runner unit (taken.ts moduleDamage → procModelMelee).
  durgur.pos = { ...valdris.pos, x: valdris.pos.x + 0.5 };
  const from = world.events.length;
  try {
    addAura(world, durgur, DOMINATE_MIND, 6000, boss);
    run(world, 6000, systems);
  } finally { module.charms = charms; }
  const events = world.events.slice(from);
  const hits = eventsOf(events, "damage").filter((e) => e.source === durgur.id && world.units[e.unit]?.kind === "player");
  assert.ok(hits.some((e) => e.spell === 0 && casterState(world.units[e.unit]!) !== undefined && e.amount > 0), "a stand-in hit on a runner unit");
  assert.deepEqual(hits.filter((e) => e.spell !== 0).map((e) => e.spell), [], "no proc damage on the raid");
});
