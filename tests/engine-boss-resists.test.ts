// The partial resist of a boss module's spells (24 Dec 2026: taken.ts moduleDamage, rolls.ts rollSpellResist) and what the healers took over
// from Rising Gods' kills the same day: Holy Light on whoever passes it to the beacon's holder, and the healer paladin's Judgement of Light.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dealDamage, addAura } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { inWorld } from "../src/engine/world.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { beaconedTarget } from "../src/engine/healTarget.ts";
import { defaultJudgement } from "../src/engine/character/providers.ts";
import { playbookJudgement } from "../src/engine/casters.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { ServerProfile as Profile } from "../src/engine/types.ts";

const book = JSON.parse(readFileSync("server/playbooks/putricide.json", "utf8")) as Playbook;
const raid = (profile: Profile) => {
  const { world } = buildScenario({ profile, playbook: book, seed: 7, start: "pull", difficulty: "25h", consumables: true });
  return { world, boss: inWorld(world).find((u) => u.kind === "boss")!, of: (name: string) => inWorld(world).find((u) => u.name === name)! };
};
/** The share of `n` hits' damage that the victim resisted. */
function share(profile: Profile, spell: number, shadow: number, n = 3000): number {
  const { world, boss, of } = raid(profile);
  const mage = of("Almaamanar");
  mage.sheet = { ...mage.sheet!, resistances: mage.sheet!.resistances.map((r, i) => (i >= 2 ? shadow : r)) as never };
  mage.auras = [];
  const from = world.events.length;
  for (let i = 0; i < n; i++) { mage.hp = mage.maxHp; dealDamage(world, boss, mage, spell, 1000); }
  const hits = eventsOf(world.events.slice(from), "damage").filter((e) => e.unit === mage.id && e.spell === spell);
  assert.equal(hits.length, n);
  const resisted = hits.reduce((s, e) => s + (e.resisted ?? 0), 0), all = hits.reduce((s, e) => s + e.amount + (e.resisted ?? 0) + (e.absorbed ?? 0), 0);
  return resisted / all;
}
const SHADOW_BOLT = 71254, FROSTBOLT_VOLLEY = 72905, MUTATED_PLAGUE = 72454, UNBOUND_PLAGUE = 70911;

test("a boss's shadow spell at 130 resistance: 24.5 % resisted on Rising Gods (as from level 80), 20.4 % in AzerothCore (level 83)", () => {
  assert.ok(Math.abs(share("rising-gods", SHADOW_BOLT, 130) - 130 / 530) < 0.012);
  assert.ok(Math.abs(share("azerothcore", SHADOW_BOLT, 130) - 130 / (130 + 506.5)) < 0.012);
});

test("without resistance nothing is resisted beyond the level's part, and Mutated Plague never is", () => {
  assert.equal(share("rising-gods", SHADOW_BOLT, 0, 300), 0);
  for (const profile of ["rising-gods", "azerothcore"] as const) assert.equal(share(profile, MUTATED_PLAGUE, 130, 300), 0, profile);
});

test("a binary spell (it slows, too) and Unbound Plague: resisted in part on one server, not on the other", () => {
  assert.ok(share("rising-gods", FROSTBOLT_VOLLEY, 75, 600) > 0.1);
  assert.equal(share("azerothcore", FROSTBOLT_VOLLEY, 75, 300), 0);
  assert.equal(share("rising-gods", UNBOUND_PLAGUE, 130, 300), 0);
});

test("Holy Light goes to the most hurt player who does not bear the paladin's own beacon; with nobody hurt to another tank", () => {
  const { world, of } = raid("rising-gods");
  const paladin = of("Brisella"), tank = of("Valdris"), other = of("Durgur"), mage = of("Almaamanar");
  for (const u of inWorld(world)) if (u.kind === "player") { u.pos = { ...paladin.pos }; u.hp = u.maxHp; u.auras = u.auras.filter((a) => a.spell !== 53563); }
  addAura(world, tank, 53563, Infinity, paladin);
  assert.equal(beaconedTarget(world, paladin)!.role, "tank");
  assert.notEqual(beaconedTarget(world, paladin)!.id, tank.id);
  tank.hp = tank.maxHp * 0.2;
  assert.notEqual(beaconedTarget(world, paladin)!.id, tank.id, "the holder gets it from the beacon");
  mage.hp = mage.maxHp * 0.5;
  assert.equal(beaconedTarget(world, paladin)!.id, mage.id);
  mage.pos = { x: paladin.pos.x + 60, y: paladin.pos.y };
  assert.notEqual(beaconedTarget(world, paladin)!.id, mage.id, "out of reach");
  assert.ok(other.alive);
});

test("the healer paladin judges Light by default, the others Wisdom, and the playbook's choice wins", () => {
  assert.equal(defaultJudgement("healer"), "light");
  for (const role of ["tank", "melee"]) assert.equal(defaultJudgement(role), "wisdom");
  const { world, of } = raid("rising-gods");
  assert.equal(playbookJudgement(world, of("Brisella")), 20271);
  assert.equal(playbookJudgement(world, of("Durgur")), 53408);
  world.playbook = { ...world.playbook!, buffs: { ...world.playbook!.buffs, judgements: { Brisella: "wisdom" } } } as never;
  assert.equal(playbookJudgement(world, of("Brisella")), 53408);
});
