// Saurfang with 25 players (owner, 23 Dec 2026: every 25H loss to its cause): his Blood Beasts' first swing, the flight from them, the free
// tank's taunt kept for the Rune of Blood, spells at an aura's holders, and the fight's end with nobody left on his threat list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { fightOver, inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAura } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { castTarget, conditionHolds } from "../src/engine/ownRules.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { SAURFANG } from "../src/engine/bosses/saurfang/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const S = SAURFANG.spells;
const BEACON = 53563;
/** Fought to `seconds` after the pull. */
function fought(seconds: number, seed = 881, playbook = book) {
  const s = buildScenario({ profile: "rising-gods", playbook, seed, start: "pull", difficulty: "25h", consumables: true });
  while (s.world.combatStart === null || s.world.time - s.world.combatStart < seconds * 1000) run(s.world, 50, s.systems);
  return { ...s, him: s.world.units.find((u) => u?.kind === "boss")! };
}
const long = fought(130);

test("Rising Gods: a Blood Beast's first swing comes 2.75 s after its summon at the earliest (24 kills: none before 2.77 s)", () => {
  const born = new Map(eventsOf(long.world.events, "spawn").filter((e) => e.kind === "beast").map((e) => [e.unit, e.t]));
  assert.ok(born.size >= 10, `${born.size} beasts`);
  const waits = eventsOf(long.world.events, "damage").filter((e) => e.source !== null && born.has(e.source)).map((e) => e.t - born.get(e.source!)!);
  assert.ok(waits.length > 0 && Math.min(...waits) >= 2750, `the earliest at ${Math.min(...waits)} ms`);
});

test("a ranged player runs from the Blood Beast that is after him", () => {
  // Without the druids' Typhoon (24 Dec 2026), which keeps the beasts from coming within the 12 yd.
  const { world, systems } = fought(39.9, 881, { ...book, rules: book.rules!.filter((r) => r.id !== "typhoon") });
  let ran = 0;
  for (let i = 0; i < 200; i++) {
    run(world, 50, systems);
    for (const u of inWorld(world)) if (u.kind === "player" && u.role === "ranged" && u.move.kind === "point" && u.move.id === 3) {
      const hunter = inWorld(world).find((b) => b.kind === "beast" && b.target === u.id);
      if (hunter && dist(u.move.to, hunter.pos) > dist(u.pos, hunter.pos)) ran++;
    }
  }
  assert.ok(ran > 0, "someone hunted ran away from the beast");
});

test("the free tank keeps his taunt for the Rune of Blood: every swap comes at once", () => {
  const { world } = long;
  const runes = eventsOf(world.events, "aura").filter((e) => e.spell === S.runeOfBlood && e.on);
  assert.ok(runes.length >= 5, `${runes.length} Runes`);
  for (const rune of runes) {
    if (world.time - rune.t < 2000) continue;
    const taunt = eventsOf(world.events, "spell").find((e) => (e.spell === 56222 || e.spell === 62124) && e.target === long.him.id && e.t >= rune.t);
    assert.ok(taunt && taunt.t - rune.t <= 1500, `the Rune at ${((rune.t - world.combatStart!) / 1000).toFixed(1)} s: taunted ${taunt ? taunt.t - rune.t : "never"} ms after`);
  }
});

test("a spell at an aura's holders goes at the one with the least health, and Beacon of Light stays on its one", () => {
  const { world, him } = fought(3);
  const [a, b] = inWorld(world).filter((u) => u.kind === "player" && u.role === "ranged") as [Unit, Unit];
  const paladin = inWorld(world).find((u) => u.name === "Galdrin")!;
  const at = () => castTarget(world, "aura:markOfTheFallenChampion", paladin, him, [], BEACON);
  assert.equal(at(), undefined, "nobody is marked");
  assert.equal(conditionHolds(world, { if: "raidAura", spell: "markOfTheFallenChampion" }, paladin, him, bossOf("saurfang")), false);
  for (const u of [a, b]) addAura(world, u, S.markOfTheFallenChampion, Infinity, him);
  a.hp = a.maxHp; b.hp = Math.round(b.maxHp / 2);
  assert.equal(at(), b);
  assert.equal(conditionHolds(world, { if: "raidAura", spell: "markOfTheFallenChampion", atLeast: 2 }, paladin, him, bossOf("saurfang")), true);
  assert.equal(conditionHolds(world, { if: "raidAura", spell: "markOfTheFallenChampion", atLeast: 3 }, paladin, him, bossOf("saurfang")), false);
  b.auras.push({ ...b.auras.find((x) => x.spell === S.markOfTheFallenChampion)!, spell: BEACON, source: paladin.id });
  assert.equal(at(), undefined, "his Beacon stays where it is");
  b.auras.at(-1)!.source = him.id;
  assert.equal(at(), a, "another's Beacon there: the next marked player");
});

test("the fight is over once the only living players are on nobody's threat list (they raised themselves)", () => {
  const { world, him } = fought(3);
  assert.equal(fightOver(world), null);
  const [first, ...others] = inWorld(world).filter((u) => u.kind === "player");
  for (const u of others) u.alive = false;
  for (const u of inWorld(world)) if (u.kind !== "player" && u.kind !== "boss") u.alive = false;
  assert.equal(fightOver(world), null, "one still fights him");
  delete him.threat[first!.id];
  assert.equal(fightOver(world), "raid");
});

test("every healer behind him reaches every ranged player's and the hunter's place (the owner's tactic, 24 Dec 2026), and they stand in five pairs", () => {
  // Before it three of six healers did not reach two southern places, and the marked died there (docs/GAPS.md "Saurfang's lost fights at 25H").
  const { world } = fought(20);
  const raid = inWorld(world).filter((u) => u.kind === "player" && u.alive);
  const healers = raid.filter((u) => u.role === "healer"), far = raid.filter((u) => ["ranged", "hunters"].includes(world.run!.slotOf[u.id]!));
  assert.deepEqual([healers.length, far.length], [6, 10]);
  for (const u of far) {
    for (const h of healers) assert.ok(dist(h.pos, u.pos) <= 40 + h.combatReach + u.combatReach, `${h.name} does not reach ${u.name}`);
    assert.equal(far.filter((v) => v !== u && dist(u.pos, v.pos) < 5).length, 1, `${u.name} has one partner`);
  }
});
