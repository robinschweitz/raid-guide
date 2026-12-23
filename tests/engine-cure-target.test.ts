// S3c1 Task 2b: cureTarget (PB PartyMemberToDispel over FindPartyMember) and poolHealth (PB AoeHealValue), inside the pool.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cureTarget, poolHealth, SIGHT_DISTANCE } from "../src/engine/healTarget.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { addUnit, inWorld } from "../src/engine/world.ts";
import { addAura } from "../src/engine/combat.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { boss } from "../src/engine/director.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const TORPOR = 71237, DISPEL_CURSE = 2;
function raid() {
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book, casters: false });
  const players = inWorld(world).filter((u) => u.kind === "player");
  const by = (name: string) => players.find((u) => u.name === name)!;
  const khaonan = by("Khaonan");
  for (const u of players) { u.pos = { ...khaonan.pos }; u.hp = u.maxHp; }
  const curse = (name: string, ms = 15000) => { addAura(world, by(name), TORPOR, ms, boss(world)!); return by(name); };
  return { world, khaonan, by, curse };
}

test("nobody cursed: no member to cure", () => {
  const { world, khaonan } = raid();
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), null);
});

test("healers first, then tanks, then the others (PartyMemberValue.cpp l.67–101)", () => {
  const { world, khaonan, curse } = raid();
  curse("Naraya");
  const valdris = curse("Valdris");
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), valdris);
  const stalorent = curse("Stalorent");
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), stalorent);
});

test("the own subgroup first, in reverse order (push_front, l.42–49)", () => {
  const { world, khaonan, curse } = raid();
  curse("Teresa");        // group 2, others
  curse("Almaamanar");    // group 1, others
  const kalexand = curse("Kalexand"); // group 2
  assert.notEqual(cureTarget(world, khaonan, DISPEL_CURSE), kalexand);
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE)!.name, "Almaamanar");
  curse("Durgur"); curse("Valdris"); // tanks of group 1: the later one first
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE)!.name, "Durgur");
});

test("an aura ending within 700 ms, a charmed or dead member, or one 57 yd or farther, is not chosen", () => {
  const { world, khaonan, curse } = raid();
  curse("Naraya", 500);
  const yegos = curse("Yegos");
  yegos.pos = { x: khaonan.pos.x + 60 + yegos.combatReach + khaonan.combatReach, y: khaonan.pos.y };
  curse("Ocnan").alive = false;
  addAura(world, curse("Teresa"), bossOf("deathwhisper").charms[0]!, 10000, boss(world)!);
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE), null);
  curse("Naraya", 700);
  assert.equal(cureTarget(world, khaonan, DISPEL_CURSE)!.name, "Naraya");
});

// Ours (23 Dec 2026): the Volley's slow 72905 is cured on a hunted player only, and he comes before everyone.
test("a slow alone is cured on whom a Vengeful Shade hunts only, the one whose Shade is nearest first", () => {
  const { world, khaonan, by } = raid();
  const MAGIC = 1, VOLLEY = 72905, her = boss(world)!;
  const slow = (name: string) => { addAura(world, by(name), VOLLEY, 4000, her); return by(name); };
  slow("Stalorent"); slow("Valdris");
  assert.equal(cureTarget(world, khaonan, MAGIC), null, "nobody is hunted");
  const hunt = (name: string, away: number) => {
    const target = slow(name);
    addUnit(world, { kind: "shade", name: "Vengeful Shade", pos: { x: target.pos.x + away, y: target.pos.y }, ai: { target: target.id, blasted: null, rootedUntil: 0 } });
    return target;
  };
  const far = hunt("Naraya", 20);
  assert.equal(cureTarget(world, khaonan, MAGIC), far);
  const near = hunt("Yegos", 10);
  assert.equal(cureTarget(world, khaonan, MAGIC), near);
});

test("poolHealth: the pool's living members within 100 yd, in percent", () => {
  const { world, khaonan, by } = raid();
  by("Naraya").hp = Math.round(by("Naraya").maxHp * 0.5);
  by("Yegos").pos = { x: khaonan.pos.x + SIGHT_DISTANCE + 10, y: khaonan.pos.y };
  by("Ocnan").alive = false;
  const hp = poolHealth(world, khaonan);
  assert.equal(hp.length, 8);
  assert.equal(hp.filter((h) => h <= 85).length, 1);
});
