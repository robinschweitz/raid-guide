// The Blood Prince Council (24 Dec 2026): the shared life and the Blood Orb (boss_blood_prince_council.cpp; Rising Gods' logs), Dark Nuclei and
// who they follow, the Ball of Inferno Flame, the Kinetic Bombs, Shadow Prison, and how the bots play it: the tank who fetches the nuclei from
// afar (collect.ts), the runner who leads the ball past the raid (lure.ts), the melee spread for the empowered Shock Vortex.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { bossUnit, inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { CONTACT_DISTANCE, dealDamage, stacksOf } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { pace } from "../src/engine/movement.ts";
import { attackersWithin } from "../src/engine/spells/view.ts";
import { COUNCIL, harmless, RISING_GODS } from "../src/engine/bosses/council/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/council.json", "utf8")) as Playbook;
const S = COUNCIL.spells;
type Mode = "10n" | "25n" | "10h" | "25h";
function started(difficulty: Mode, seed = 3, profile: "rising-gods" | "azerothcore" = "rising-gods") {
  return buildScenario({ profile, playbook: book, seed, start: "pull", difficulty, consumables: true });
}
type Fight = ReturnType<typeof started>;
const seconds = (f: Fight) => (f.world.combatStart === null ? -1 : (f.world.time - f.world.combatStart) / 1000);
function fought(difficulty: Mode, until: number, seed = 3, profile: "rising-gods" | "azerothcore" = "rising-gods", each?: (f: Fight) => void) {
  const f = started(difficulty, seed, profile);
  while (seconds(f) < until) { run(f.world, 100, f.systems); each?.(f); }
  return f;
}
const at = (f: Fight, t: number) => (t - f.world.combatStart!) / 1000;
const kind = (f: Fight, k: string): Unit => inWorld(f.world).find((u) => u.kind === k)!;
const players = (f: Fight) => inWorld(f.world).filter((u) => u.kind === "player" && u.alive);

/** One heroic fight looked at every 100 ms: each inferno ball's stacks as it flies, and how the spread stands as the vortex goes off. */
const balls = new Map<number, { stacks: number[]; hit: number }>();
/** How many nuclei were after someone, and after the tank on Keleseth, at each look; and the most at once. */
const nuclei = { all: 0, his: 0, most: 0, stacks: 0 };
const heroic = fought("25h", 100, 3, "rising-gods", (f) => {
  const tank = f.world.units.find((u) => f.world.run!.slotOf[u.id] === "ot")!;
  const held = inWorld(f.world).filter((u) => u.kind === "darkNucleus" && u.alive && u.target !== null);
  nuclei.all += held.length;
  nuclei.his += held.filter((u) => u.target === tank.id).length;
  nuclei.most = Math.max(nuclei.most, held.length);
  nuclei.stacks = Math.max(nuclei.stacks, stacksOf(tank, S.nucleusResist));
  for (const u of inWorld(f.world)) if (u.kind === "infernoBall" && u.alive) {
    const b = balls.get(u.id) ?? { stacks: [], hit: 0 };
    b.stacks.push(stacksOf(u, S.infernoStacks));
    balls.set(u.id, b);
  }
});

test("the Blood Orb goes round: 47 s after the pull on Rising Gods, 45 s in AzerothCore, then every 46 s, and the life goes with it", () => {
  const orbs = (f: Fight) => eventsOf(f.world.events, "aura").filter((e) => [S.invocationKeleseth, S.invocationTaldaram, S.invocationValanar].includes(e.spell as never)).map((e) => at(f, e.t)).filter((t) => t > 1);
  const rg = [...new Set(orbs(heroic))];
  assert.equal(RISING_GODS.invocation, 47000);
  assert.equal(Math.round(rg[0]!), 47);
  // Every 46 s, and up to a cast later: he does not begin it during another one.
  assert.ok(rg[1]! - rg[0]! >= 46 && rg[1]! - rg[0]! < 48, `${rg[1]! - rg[0]!} s to the next`);
  assert.equal(Math.round(orbs(fought("10n", 46.5, 3, "azerothcore"))[0]!), 45);
  const focus = bossUnit(heroic.world)!;
  for (const k of ["boss", "keleseth", "taldaram"]) if (kind(heroic, k) !== focus) assert.equal(kind(heroic, k).hp, 1, `${k} without the orb`);
  assert.ok(focus.hp > 1);
});

test("a prince without the orb takes no damage, and no bot but the tank turns to him or counts him among the enemies near", () => {
  const f = fought("10n", 20), other = inWorld(f.world).find((u) => ["keleseth", "taldaram"].includes(u.kind) && u.id !== f.world.focus)!;
  const mage = players(f).find((u) => u.cls === "mage")!, tank = players(f).find((u) => u.role === "tank")!;
  const before = other.hp;
  dealDamage(f.world, mage, other, 0, 5000);
  assert.equal(other.hp, before);
  assert.equal(harmless(mage, other), true);
  assert.equal(harmless(tank, other), false);
  assert.ok(attackersWithin(f.world, other.pos, 3, mage) < attackersWithin(f.world, other.pos, 3), "not among those the mage can hurt");
});

test("a Dark Nucleus goes for nobody by itself, turns to whoever hits it, and takes 35 % off his shadow damage", () => {
  const f = fought("10n", 14), n = () => inWorld(f.world).filter((u) => u.kind === "darkNucleus" && u.alive);
  while (!n().some((u) => u.target === null)) run(f.world, 100, f.systems);
  const free = n().find((u) => u.target === null)!, near = players(f).find((u) => u.role === "healer")!;
  near.pos = { x: free.pos.x + 3, y: free.pos.y };
  run(f.world, 100, f.systems);
  assert.equal(free.target, null, "a player beside it");
  dealDamage(f.world, near, free, 0, 100);
  assert.equal(free.target, near.id);
});

test("the tank on Keleseth draws the nuclei from afar and keeps them: most are his, and most of his fight he stands", () => {
  assert.ok(nuclei.most >= 3, `at most ${nuclei.most} nuclei`);
  assert.ok(nuclei.his / nuclei.all > 0.7, `${nuclei.his} of ${nuclei.all} looks`);
  assert.ok(nuclei.stacks >= 3, `at most ${nuclei.stacks} on him`);
});

test("the Ball of Inferno Flame burns one player at a time on Rising Gods, everyone near in AzerothCore, and comes in nearly spent", () => {
  const flares = eventsOf(heroic.world.events, "damage").filter((e) => e.spell === S.empoweredFlare);
  assert.ok(flares.length > 10);
  const same = new Map<string, number>();
  for (const e of flares) { const k = `${e.source}:${e.t}`; same.set(k, (same.get(k) ?? 0) + 1); }
  assert.equal(Math.max(...same.values()), 1);
  const flown = [...balls.values()].filter((b) => b.stacks.length > 10);
  assert.ok(flown.length >= 1);
  for (const b of flown) assert.ok(b.stacks.at(-1)! <= 6, `it bursts with ${b.stacks.at(-1)} of 20 stacks`);
});

test("a ball that has reached whom it follows bursts, also beside one who moves on a little: none hovers next to him", () => {
  const beside = new Map<number, number>();
  let longest = 0;
  const f = fought("10h", 85, 20, "rising-gods", (g) => {
    for (const u of inWorld(g.world)) {
      if (!["infernoBall", "flameBall"].includes(u.kind) || !u.alive) continue;
      const prey = u.target === null ? undefined : g.world.units[u.target];
      const near = prey?.alive && dist(u.pos, prey.pos) <= u.combatReach + prey.combatReach + CONTACT_DISTANCE + 0.7;
      beside.set(u.id, near ? (beside.get(u.id) ?? 0) + 100 : 0);
      longest = Math.max(longest, beside.get(u.id)!);
    }
  });
  assert.ok(beside.size > 0 && seconds(f) >= 85);
  assert.ok(longest <= 500, `${longest} ms beside him`);
});

test("no Kinetic Bomb reaches the floor, and nobody stands within 12 yd of another player as the empowered Shock Vortex goes off", () => {
  assert.equal(eventsOf(heroic.world.events, "spell").filter((e) => e.spell === S.kineticBomb).length, 0);
  for (const seed of [1, 2]) {
    let f!: Fight;
    const g = started("25h", seed);
    f = g;
    while (seconds(f) < 30 && !eventsOf(f.world.events, "damage").some((e) => e.spell === S.empoweredShockVortex)) run(f.world, 100, f.systems);
    const neighbours = eventsOf(f.world.events, "damage").filter((e) => e.spell === S.empoweredShockVortexHit).length;
    assert.ok(neighbours <= 4, `seed ${seed}: ${neighbours} hits from a neighbour`);
  }
});

test("Shadow Prison: who moves in heroic mode hurts himself by 850 at first; in normal mode nobody does", () => {
  const first = eventsOf(heroic.world.events, "damage").find((e) => e.spell === S.shadowPrisonDamage)!;
  assert.ok(first.amount + (first.absorbed ?? 0) + (first.resisted ?? 0) <= 850);
  assert.equal(eventsOf(fought("10n", 20).world.events, "damage").filter((e) => e.spell === S.shadowPrisonDamage).length, 0);
});

test("Glittering Sparks slow by 20 %, in heroic mode by 40 %", () => {
  for (const [mode, slow] of [["10n", 0.8], ["10h", 0.6]] as const) {
    const f = started(mode);
    let hit: Unit | undefined;
    // The healers dispel it at once where they can (magic; 25 Dec 2026): here they have no mana for it.
    while (seconds(f) < 40 && !hit) { for (const u of players(f)) if (u.role === "healer") u.power = 0; run(f.world, 50, f.systems); hit = players(f).find((u) => stacksOf(u, S.glitteringSparksHit) > 0); }
    assert.ok(hit, mode);
    assert.ok(Math.abs(pace(hit!) - slow) < 0.02, `${mode}: ${pace(hit!)}`);
  }
});

test("the bots win in normal mode with nobody lost for long", () => {
  const f = started("10n", 5);
  while (seconds(f) < 400 && bossUnit(f.world)?.alive && players(f).length) run(f.world, 100, f.systems);
  assert.equal(["boss", "keleseth", "taldaram"].every((k) => !f.world.units.find((u) => u?.kind === k)!.alive), true, "all three fall together");
  assert.ok(players(f).length >= 8);
});
