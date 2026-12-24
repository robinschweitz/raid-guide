// Festergut (24 Dec 2026): his timers in both profiles (boss_festergut.cpp; Rising Gods' logs), the raid's three Inoculated before every
// Pungent Blight through the gather rule, the tank swap at nine Gastric Bloats, and the two auras of his that change a player's own numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAura, stacksOf } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { doneHooks } from "../src/engine/hooks.ts";
import { attackSpeedOf } from "../src/engine/spells/swing.ts";
import { gatherHolders, gatherHomes, gatherSpot, GATHER_LEASH } from "../src/engine/gather.ts";
import { FESTERGUT, RISING_GODS } from "../src/engine/bosses/festergut/script.ts";

const book = JSON.parse(readFileSync("server/playbooks/festergut.json", "utf8")) as Playbook;
const S = FESTERGUT.spells;
function fought(difficulty: "10n" | "25n" | "10h" | "25h", profile: "rising-gods" | "azerothcore", seconds: number, seed = 7, playbook = book) {
  const s = buildScenario({ profile, playbook, seed, start: "pull", difficulty, consumables: true });
  while (s.world.combatStart === null || s.world.time - s.world.combatStart < seconds * 1000) run(s.world, 50, s.systems);
  return { ...s, him: s.world.units.find((u) => u?.kind === "boss")! };
}
type Fight = ReturnType<typeof fought>;
/** Seconds after the pull at which he casts (or starts) this spell. */
const times = (f: Fight, spell: number, e: "spell" | "cast" = "spell") =>
  eventsOf(f.world.events, e).filter((x) => x.unit === f.him.id && x.spell === spell).map((x) => (x.t - f.world.combatStart!) / 1000);
const near = (got: number[], want: number[]) => { assert.equal(got.length, want.length, `${got}`); got.forEach((t, i) => assert.ok(Math.abs(t - want[i]!) <= 0.3, `${got} for ${want}`)); };

const heroic = fought("25h", "rising-gods", 140), normal = fought("10n", "rising-gods", 105);

test("Rising Gods: Gas Spores at 20, 61 and 102 s, Inhale Blight at 30, 64 and 98 s, Pungent Blight at 132 s", () => {
  near(times(heroic, S.gasSpore), [20, 61, 102]);
  near(times(heroic, S.inhaleBlight, "cast"), [30, 64, 98]);
  near(times(heroic, S.pungentBlight, "cast"), [132]);
});

test("AzerothCore's own timers: the first Inhale after 25–30 s, then every 34 s, the first Gas Spore after 20–25 s", () => {
  const f = fought("10n", "azerothcore", 66);
  const inhales = times(f, S.inhaleBlight, "cast"), spores = times(f, S.gasSpore);
  assert.ok(inhales[0]! >= 25 && inhales[0]! <= 30.2, `${inhales}`);
  assert.ok(Math.abs(inhales[1]! - inhales[0]! - 34) <= 0.3, `${inhales}`);
  assert.ok(spores[0]! >= 20 && spores[0]! <= 25.2, `${spores}`);
});

test("Vile Gas: three players with 25, never within 20.5 s after Gas Spores", () => {
  const casts = times(heroic, S.vileGas), waves = [...new Set(casts)];
  assert.ok(waves.length >= 3, `${waves}`);
  for (const t of waves) assert.equal(casts.filter((c) => c === t).length, 3, `at ${t}`);
  for (const t of waves) for (const spore of times(heroic, S.gasSpore)) assert.ok(t < spore || t - spore >= RISING_GODS.vileGasAfterSpore / 1000 - 0.1, `gas at ${t}, spores at ${spore}`);
});

test("the gather rule: every living player has three Inoculated when Pungent Blight lands", () => {
  const { world } = heroic;
  const lands = eventsOf(world.events, "damage").filter((e) => e.spell === S.pungentBlight);
  assert.ok(lands.length >= 20, `${lands.length} hit`);
  for (const p of inWorld(world).filter((u) => u.kind === "player")) {
    const got = eventsOf(world.events, "aura").filter((e) => e.unit === p.id && e.spell === S.inoculated && e.on && e.t < lands[0]!.t).length;
    if (lands.some((e) => e.unit === p.id)) assert.equal(got, 3, p.name);
  }
});

test("the groups: a slot at several places is shared out, and a place without a spore gets a holder who is no tank", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook: book, seed: 1, start: "pull", difficulty: "25n" });
  const run25 = world.run!, rule = book.mechanics!.find((m) => m.id === "spores-25")!;
  const homes = gatherHomes(run25, rule);
  const count = [0, 1, 2].map((g) => [...homes.values()].filter((h) => h === g).length);
  assert.deepEqual(count, [9, 8, 8], "tanks and melee under him, eight at each ranged place");
  const unit = (name: string): Unit => inWorld(world).find((u) => u.name === name)!;
  for (const name of ["Valdris", "Durgur", "Teresa"]) addAura(world, unit(name), S.gasSporeAura, 12000, unit(name));
  const at = gatherHolders(world, run25, rule, S.gasSporeAura);
  assert.equal(at.get(unit("Teresa").id), 1, "the rogue goes to the first ranged place");
  assert.deepEqual([at.get(unit("Valdris").id), at.get(unit("Durgur").id)], [0, 0], "the tanks stay under him");
});

test("Malleable Goo on a gathering place: the whole group steps to the same clear place beside it", () => {
  const at = { x: 0, y: 17 }, middle = { x: 0, y: 0 }, goo = { pos: { x: 1, y: 16 }, radius: 5 };
  assert.deepEqual(gatherSpot(at, [], middle), at);
  const spot = gatherSpot(at, [goo], middle);
  assert.ok(dist(spot, goo.pos) >= goo.radius + GATHER_LEASH, "clear of it");
  assert.ok(dist(spot, at) < 9, "close by");
  assert.ok(dist(spot, middle) > dist(at, middle), "away from him");
});

test("the places: ranged and healers stand more than 8 yd from each other, and each group gathers within 8 yd", () => {
  assert.ok(2 * GATHER_LEASH < FESTERGUT.sporeRadius);
  const far = (points: readonly (readonly number[])[]) => { for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) assert.ok(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) > FESTERGUT.vileGasRadius + 1, `${a} ${b}`); };
  const normalPhase = book.phases.find((p) => p.id === "normal")!;
  far(["ranged", "healers", "hunters"].flatMap((s) => (normalPhase.places[s] as { spots: number[][] }).spots));
  far(book.rules!.filter((r) => r.id.startsWith("spread-")).flatMap((r) => (r.do as { move: { spots: number[][] } }).move.spots));
});

test("the tanks swap at nine Gastric Bloats: no tank explodes", () => {
  const { world } = normal;
  assert.equal(eventsOf(world.events, "spell").filter((e) => e.spell === S.gastricExplosion).length, 0);
  const holders = new Set(eventsOf(world.events, "damage").filter((e) => e.spell === S.gastricBloat).map((e) => e.unit));
  assert.equal(holders.size, 2, "both tanks held him");
});

test("without a swap the tenth Gastric Bloat kills the tank", () => {
  const f = fought("10n", "rising-gods", 105, 7, { ...book, mechanics: book.mechanics!.filter((m) => m.id !== "swap") });
  const boom = eventsOf(f.world.events, "spell").find((e) => e.spell === S.gastricExplosion);
  assert.ok(boom, "Gastric Explosion");
  assert.ok(eventsOf(f.world.events, "death").some((e) => e.unit === boom.unit && e.t === boom.t), "its holder dies");
});

test("Gastric Bloat raises its holder's damage by 10 % a stack", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const tank = inWorld(world).find((u) => u.name === "Valdris")!, done = doneHooks["festergut"]!;
  assert.equal(done(tank), 1);
  addAura(world, tank, S.gastricBloat, 100000, tank);
  tank.auras.find((a) => a.spell === S.gastricBloat)!.stacks = 4;
  assert.equal(stacksOf(tank, S.gastricBloat), 4);
  assert.ok(Math.abs(done(tank) - 1.4) < 1e-9);
});

test("Malleable Goo's −250 % combat speed: a swing takes 3.5 times as long (HandleModCombatSpeedPct SAE l.4806–4828)", () => {
  const { world } = buildScenario({ profile: "rising-gods", playbook: book, seed: 1, start: "pull", difficulty: "10h" });
  const rogue = inWorld(world).find((u) => u.name === "Teresa")!;
  const before = attackSpeedOf(rogue, 0);
  addAura(world, rogue, S.malleableGooHit, 20000, rogue);
  const now = attackSpeedOf(rogue, 0);
  assert.ok(Math.abs(now.pct / before.pct - 3.5) < 1e-3, `${now.pct / before.pct}`);
});

test("the ranged keep their places while no spore is out", () => {
  const { world } = fought("25n", "rising-gods", 17);
  const spread = inWorld(world).filter((u) => u.kind === "player" && (u.role === "ranged" || u.role === "healer") && u.move.kind === "none");
  assert.ok(spread.length >= 10, `${spread.length} stand`);
  for (const [i, a] of spread.entries()) for (const b of spread.slice(i + 1)) assert.ok(dist(a.pos, b.pos) > FESTERGUT.vileGasRadius, `${a.name} and ${b.name}: ${dist(a.pos, b.pos).toFixed(1)} yd`);
});
