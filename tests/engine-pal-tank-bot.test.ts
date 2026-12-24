// S6c1 Task 5: the off tank's behaviour through the existing playbook rules, with no new bot code but the taunt-back's alternative:
// - tauntBack: Hand of Reckoning through the runner; when it cannot be cast, Righteous Defense at the target's victim (TankPaladinStrategy
//   l.52–60, l.115–122; CastRighteousDefenseAction::GetTarget PaladinActions.cpp l.65–72) [Fable, 5 Dec 2026, answer 6];
// - Saurfang's rune swap (taunt-at-stacks) through runnerTaunts: Hand of Reckoning 62124 cast by the runner;
// - Saurfang's defensive-blood-power: Divine Protection 498 through defensiveTable.ts, cast by the runner (as S2c1 did for Valdris);
// - Deathwhisper's adds picked up with his taunt (the kill order's loose unit).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { palLab } from "./paladin-helpers.ts";
import { addUnit, inWorld, run } from "../src/engine/world.ts";
import { tauntBack } from "../src/engine/bots.ts";
import { addThreat } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { canCast } from "../src/engine/spells/runner.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";

const PROT = loadRotation(JSON.parse(readFileSync("tests/golden/server/rotations/prot-paladin.json", "utf8")));
const HAND_OF_RECKONING = 62124, RIGHTEOUS_DEFENSE = 31789, DIVINE_PROTECTION = 498;

function friendUnderAttack() {
  const lab = palLab(() => null, { enable: true });
  const sheet = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false });
  const friend = addUnit(lab.world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 2, y: 2 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  // The friend is the creature's victim: its target and its threat list's top (combat.ts victim; the script's getAttackers).
  lab.dummy.target = friend.id;
  lab.dummy.threat[friend.id] = 1000;
  lab.dummy.threatVictim = friend.id;
  return { ...lab, friend };
}

test("tauntBack: Hand of Reckoning at the target through the runner while it can be cast", () => {
  const { world, pal, dummy } = friendUnderAttack();
  tauntBack(world, pal, dummy);
  assert.deepEqual(casterState(pal)!.requests.map((r) => r.kind === "cast" ? [r.intent.spell, r.intent.target] : r.kind), [[HAND_OF_RECKONING, dummy.id]]);
});

test("tauntBack: Hand of Reckoning on cooldown → Righteous Defense at the target's victim, a friend (the node's alternative)", () => {
  const { world, pal, dummy, friend } = friendUnderAttack();
  casterState(pal)!.cooldowns[HAND_OF_RECKONING] = 1e9;
  tauntBack(world, pal, dummy);
  assert.deepEqual(casterState(pal)!.requests.map((r) => r.kind === "cast" ? [r.intent.spell, r.intent.target] : r.kind), [[RIGHTEOUS_DEFENSE, friend.id]]);
});

test("tauntBack: both on cooldown → nothing", () => {
  const { world, pal, dummy } = friendUnderAttack();
  casterState(pal)!.cooldowns[HAND_OF_RECKONING] = 1e9;
  casterState(pal)!.cooldowns[RIGHTEOUS_DEFENSE] = 1e9;
  tauntBack(world, pal, dummy);
  assert.equal(casterState(pal)!.requests.length, 0);
});

const book = (boss: string) => JSON.parse(readFileSync(`server/playbooks/${boss}.json`, "utf8")) as Playbook;

test("Saurfang 10N: the rune swap's taunts are Hand of Reckoning through the runner, and Divine Protection is a real cast", () => {
  // The raid kills him in about 130 s, before his own Blood Power reaches the rule's 70 in 15 of seeds 1–16 (20 Dec 2026), so the test
  // gives him 70 as soon as Durgur holds him after a swap: what is checked is the rule's answer, not the raid's damage. And 32 % of his
  // health: with 10 players the tanks keep their cooldowns until he is below 33 % (defensives-10, 24 Dec 2026).
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book("saurfang"), rotations: { ...ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  while (world.time < 120_000 && !(boss.target === durgur.id && casterState(durgur)!.log.some((l) => l.spell === HAND_OF_RECKONING))) run(world, 100, systems);
  assert.equal(boss.target, durgur.id, "Durgur has taken him over");
  boss.power = 70;
  boss.hp = Math.min(boss.hp, Math.floor(boss.maxHp * 0.32));
  run(world, 15_000, systems);
  const spells = eventsOf(world.events, "spell").filter((e) => e.unit === durgur.id);
  assert.ok(spells.some((e) => e.spell === HAND_OF_RECKONING && e.target === boss.id), "a Hand of Reckoning at Saurfang");
  assert.ok(spells.some((e) => e.spell === DIVINE_PROTECTION), "Divine Protection cast");
  assert.ok(casterState(durgur)!.log.some((l) => l.spell === HAND_OF_RECKONING), "through the runner");
  // No model taunt: the model's taunt keeps tauntReady; a runner's cooldown is the spell's.
  assert.equal(durgur.ai.tauntReady, undefined);
});

test("Deathwhisper 10N: Durgur taunts an add of the kill order off a non-tank (Hand of Reckoning at an add)", () => {
  // The tanks hold the waves since tankTarget (22 Dec 2026), and hardly a seed leaves him a loose add in reach: the test makes one, an add
  // whose threat all goes to a mage, with him beside it (he waits at the other doors) and Valdris's Dark Command 56222 on cooldown.
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook: book("deathwhisper"), rotations: { ...ROTATIONS, "paladin:tank": PROT } });
  const durgur = inWorld(world).find((u) => u.name === "Durgur")!;
  let left = 0, made: Unit | undefined;
  for (let t = 0; t < 120_000; t += 250) {
    made ??= inWorld(world).find((u) => {
      if ((u.kind !== "fanatic" && u.kind !== "adherent") || !u.alive || u.target === null || world.units[u.target]?.role !== "tank") return false;
      durgur.pos = { x: u.pos.x + 8, y: u.pos.y };
      durgur.z = u.z!;
      casterState(inWorld(world).find((p) => p.name === "Valdris")!)!.cooldowns[56222] = world.time + 8000;
      const mage = inWorld(world).find((p) => p.cls === "mage" && p.alive)!;
      for (const id of Object.keys(u.threat)) u.threat[+id] = 0;
      addThreat(u, mage, 5000, { ignoreModifiers: true, ignoreRedirects: true });
      return true;
    });
    run(world, 250, systems);
    for (const u of inWorld(world)) {
      if ((u.kind !== "fanatic" && u.kind !== "adherent") || !u.alive || u.target === null || world.units[u.target]?.role === "tank") continue;
      if (canCast(world, durgur, { spell: HAND_OF_RECKONING, target: u.id }, world.time) === null) left += 250;
    }
  }
  assert.ok(left <= 1000, `a loose add stood in his taunt's reach for ${left} ms while it was ready`);
  assert.ok(made, "an add held by a tank in his reach");
  const boss = inWorld(world).find((u) => u.kind === "boss")!;
  const atAdds = eventsOf(world.events, "spell").filter((e) => e.unit === durgur.id && e.spell === HAND_OF_RECKONING && e.target !== boss.id);
  assert.ok(atAdds.length >= 1, `${atAdds.length} taunts at adds`);
});
