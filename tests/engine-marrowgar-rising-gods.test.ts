// Lord Marrowgar against Rising Gods' combat logs (tests/fixtures/uwu/lord-marrowgar, fetched by tools/uwu-fetch.ts from
// uwu-logs.xyz: 12 normal kills of December 2026, players as p01…). The fixtures' facts the engine's values cite are checked
// here first, then the engine under World.profile "rising-gods" and "azerothcore" [Fable, 12 Dec 2026].

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createWorld, addUnit, run } from "../src/engine/world.ts";
import "../src/engine/bosses/index.ts";
import { spawnMarrowgar, engage, marrowgarSystems, RISING_GODS, COLDFLAME_DAMAGE, STORM_DAMAGE, MARROWGAR } from "../src/engine/bosses/marrowgar/script.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { World } from "../src/engine/types.ts";

type Row = [number, string, string, string, number, string];
interface Fixture { source: { mode: "10N" | "25N"; duration: number }; players: { id: string; cls: string }[]; events: Row[] }
const DIR = "tests/fixtures/uwu/lord-marrowgar";
const fixtures: Fixture[] = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Fixture);
const STORM = new Set([69075, 70834, 70835, 70836]), COLDFLAME = new Set([69146, 70823, 70824, 70825]);
const raw = (fields: string): number => { const p = fields.split(","); return [1, 4, 5, 6].reduce((sum, i) => sum + (Number(p[i]) || 0), 0); };
const clusters = (ts: number[], gap: number): number[][] => {
  const out: number[][] = [];
  for (const t of [...ts].sort((a, b) => a - b)) { const last = out.at(-1); if (last && t - last.at(-1)! <= gap) last.push(t); else out.push([t]); }
  return out;
};

test("the fixtures: 6 kills in each of 10N, 25N, 10H and 25H, no player's name", () => {
  for (const mode of ["10N", "25N", "10H", "25H"]) assert.equal(fixtures.filter((f) => f.source.mode === mode).length, 6, mode);
  for (const f of fixtures) for (const p of f.players) assert.match(p.id, /^p\d\d$/);
});

test("Rising Gods: the first Impaled at 18.0–18.1 s in all kills but one, all by 18.7 s (Bone Spike Graveyard at a fixed 15 s and its 3 s cast)", () => {
  const firsts = fixtures.map((f) => Math.min(...f.events.filter((e) => e[4] === 69065 && e[1] === "SPELL_AURA_APPLIED" && e[0] >= 0).map((e) => e[0])));
  assert.ok(firsts.filter((t) => t >= 17900 && t <= 18100).length >= firsts.length - 1 && firsts.every((t) => t >= 17900 && t <= 18700), firsts.join(" "));
});

test("Rising Gods: every first Bone Storm is 20 s with 11 ticks a player in 10N and 25N, 30 s with 16 in 10H and 25H", () => {
  for (const f of fixtures) {
    const ms = f.source.mode.endsWith("H") ? 30000 : 20000;
    const ticks = f.events.filter((e) => STORM.has(e[4]) && (e[1] === "SPELL_DAMAGE" || e[1] === "SPELL_MISSED") && e[0] >= 0);
    const first = clusters(ticks.map((e) => e[0]), 8000)[0]!;
    assert.ok(Math.abs(first.at(-1)! - first[0]! - ms) <= 150, `${f.source.mode} storm ${first.at(-1)! - first[0]!} ms`);
    const perPlayer = new Map<string, number>();
    for (const e of ticks) if (e[0] <= first.at(-1)!) perPlayer.set(e[3], (perPlayer.get(e[3]) ?? 0) + 1);
    assert.equal(Math.max(...perPlayer.values()), ms / 2000 + 1, f.source.mode);
  }
});

// Taken-damage modifiers on players lift a tick up to 1.1025 × base (25N's highest, 8820 = 8000 × 1.05 × 1.05).
test("Rising Gods: Coldflame ticks reach 8000-ish in 25N (70823), never above 6000 × 1.15 in 10N (69146)", () => {
  const max = (mode: string) => Math.max(...fixtures.filter((f) => f.source.mode === mode).flatMap((f) => f.events)
    .filter((e) => COLDFLAME.has(e[4]) && e[1] === "SPELL_PERIODIC_DAMAGE").map((e) => raw(e[5])));
  assert.ok(max("10N") <= COLDFLAME_DAMAGE["10n"] * 1.15 && max("10N") > COLDFLAME_DAMAGE["10n"] * 0.95, `10N ${max("10N")}`);
  assert.ok(max("25N") <= COLDFLAME_DAMAGE["25n"] * 1.15 && max("25N") > COLDFLAME_DAMAGE["10n"] * 1.15, `25N ${max("25N")}`);
  assert.ok(max("10H") <= COLDFLAME_DAMAGE["10h"] * 1.15 && max("10H") >= COLDFLAME_DAMAGE["10h"], `10H ${max("10H")}`);
});

test("Rising Gods: a 25H Coldflame tick most often 12589, 13000 × 0.97 as 25N's 7760 is 8000 × 0.97 (RISING_GODS.coldflame25h)", () => {
  const ticks = (mode: string) => fixtures.filter((f) => f.source.mode === mode).flatMap((f) => f.events)
    .filter((e) => COLDFLAME.has(e[4]) && e[1] === "SPELL_PERIODIC_DAMAGE").map((e) => raw(e[5]));
  const mostOften = (xs: number[]) => [...xs.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<number, number>())].sort((a, b) => b[1] - a[1])[0]![0];
  assert.equal(mostOften(ticks("25N")), Math.round(COLDFLAME_DAMAGE["25n"] * 0.97));
  assert.ok(Math.abs(mostOften(ticks("25H")) / 0.97 - RISING_GODS.coldflame25h) < 50, `${mostOften(ticks("25H"))}`);
});

// The engine's room: a tank in front, two players behind, no sheets (raw damage, no armour).
function room(difficulty: World["difficulty"], profile: World["profile"], seed = 1, start: "pull" | "storm" = "pull") {
  const w = createWorld({ profile, seed, difficulty });
  // His module (the registry, imported above): a Coldflame tick's hit roll reads its caster's creature data (spells/rolls.ts).
  w.boss = "marrowgar";
  const boss = spawnMarrowgar(w, { x: -410.8, y: 2211.3 });
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: -424.4, y: 2211.3 }, maxHp: 1e12 });
  addUnit(w, { kind: "player", name: "Far", role: "ranged", pos: { x: -390, y: 2179.3 }, maxHp: 1e12 });
  addUnit(w, { kind: "player", name: "Near", role: "melee", pos: { x: -406.2, y: 2211.3 }, maxHp: 1e12 });
  engage(w, boss, tank, start);
  return { w, boss, tank };
}

test("the engine, rising-gods: the first spikes 18 s after the pull; azerothcore: 13–18 s", () => {
  const impaledAt = (profile: World["profile"], seed: number) => {
    const { w } = room("10n", profile, seed);
    run(w, 25000, marrowgarSystems);
    return eventsOf(w.events, "aura").find((e) => e.spell === 69065 && e.on)!.t - w.combatStart!;
  };
  for (const seed of [1, 2, 3, 4]) assert.equal(impaledAt("rising-gods", seed), RISING_GODS.firstSpikes + 3000);
  const ac = [1, 2, 3, 4, 5, 6].map((seed) => impaledAt("azerothcore", seed));
  assert.ok(ac.every((t) => t >= 13000 && t <= 18050) && new Set(ac).size > 1, ac.join(" "));
});

test("the engine: Bone Storm's first tick at the aura's apply, 11 ticks in 20 s (69076 SPELL_ATTR5_EXTRA_INITIAL_PERIOD)", () => {
  const { w, tank } = room("10n", "rising-gods", 1, "storm");
  run(w, 40000, marrowgarSystems);
  const applied = eventsOf(w.events, "aura").find((e) => e.spell === 69076 && e.on)!.t;
  const ticks = eventsOf(w.events, "damage").filter((e) => e.spell === 69075 && e.unit === tank.id).map((e) => e.t);
  assert.equal(ticks[0], applied);
  assert.equal(ticks.length, 11);
  assert.equal(ticks.at(-1)! - ticks[0]!, 20000);
});

test("the engine: 25N's storm is 20 s on rising-gods, 30 s on azerothcore, 10H's 30 s on rising-gods; 10H's ticks 12000 at 10 yd", () => {
  const span = (difficulty: World["difficulty"], profile: World["profile"]) => {
    const { w, tank } = room(difficulty, profile, 1, "storm");
    run(w, 50000, marrowgarSystems);
    const ticks = eventsOf(w.events, "damage").filter((e) => e.spell === 69075 && e.unit === tank.id);
    return { ms: ticks.at(-1)!.t - ticks[0]!.t, max: Math.max(...ticks.map((e) => e.amount)) };
  };
  assert.equal(span("25n", "rising-gods").ms, 20000);
  assert.equal(span("25n", "azerothcore").ms, 30000);
  assert.equal(span("10h", "rising-gods").ms, 30000);
  assert.equal(span("10h", "azerothcore").ms, 20000);
  assert.equal(span("10h", "azerothcore").max, STORM_DAMAGE["10h"]);
});

test("the engine: a plain swing rolls (177.074 … 265.611 + 805/14) × DamageModifier; Rising Gods' 10N 127.2 and 25N 203.6 (tools/uwu-calibrate.ts)", () => {
  const swings = (difficulty: World["difficulty"], profile: World["profile"]) => {
    const { w, boss, tank } = room(difficulty, profile, 3);
    run(w, 9500, marrowgarSystems); // Bone Slice starts at 10 s
    return eventsOf(w.events, "damage").filter((e) => e.source === boss.id && e.unit === tank.id && e.spell === 0).map((e) => e.amount);
  };
  const bounds = (mod: number) => [Math.trunc(Math.fround((177.074 + 805 / 14) * mod)), Math.trunc(Math.fround((177.074 * 1.5 + 805 / 14) * mod))] as const;
  for (const [difficulty, profile, mod] of [["10n", "azerothcore", MARROWGAR.damageModifier["10n"]], ["25n", "azerothcore", 234], ["25n", "rising-gods", RISING_GODS.damageModifier["25n"]!], ["10n", "rising-gods", RISING_GODS.damageModifier["10n"]!], ["25h", "rising-gods", 352], ["10h", "rising-gods", 177.82]] as const) {
    const hits = swings(difficulty, profile), [lo, hi] = bounds(mod);
    assert.ok(hits.length >= 5, `${difficulty} ${profile}: ${hits.length} swings`);
    assert.ok(hits.every((h) => h >= lo && h <= hi), `${difficulty} ${profile}: ${hits.join(" ")} outside ${lo}–${hi}`);
    assert.ok(new Set(hits).size > 1);
  }
});

/** Each storm of a fixture as its ticks: how much the raid's middle player takes, over what he takes in most of the storm (near him it is more). */
function stackAt(events: readonly Row[]): number[][] {
  const taken = (e: Row): number | null => {
    const v = e[5].split(",");
    if (e[1] === "SPELL_MISSED") return v[1] === "ABSORB" ? Number(v[2]) : null;
    return Number(v[1]) + Number(v[4]) + Number(v[5]) + Number(v[6]);
  };
  const storms: Row[][] = [];
  let last = -Infinity;
  for (const e of events.filter((x) => [69075, 70834, 70835, 70836].includes(x[4]))) { if (e[0] - last > 12000) storms.push([]); storms.at(-1)!.push(e); last = e[0]; }
  const middle = (xs: number[]) => xs.sort((a, b) => a - b)[xs.length >> 1] ?? 0;
  return storms.map((storm) => {
    const ticks: Map<string, number>[] = [], own = new Map<string, number[]>();
    for (const e of storm) {
      const amount = taken(e), i = Math.round((e[0] - storm[0]![0]) / 2000);
      if (!amount) continue;
      (ticks[i] ??= new Map()).set(e[3], amount);
      own.set(e[3], [...(own.get(e[3]) ?? []), amount]);
    }
    const usual = new Map([...own].filter(([, xs]) => xs.length > 3).map(([p, xs]) => [p, middle([...xs])]));
    return Array.from(ticks, (tick) => middle([...(tick ?? [])].filter(([p]) => usual.has(p)).map(([p, a]) => a / usual.get(p)!)));
  }).filter((ticks) => ticks.length > 5 && ticks[0]! > 0);
}

test("the logs: 2 s into a storm with 25 players he is away from the stack, and he does not stay in it later", () => {
  const storms = readdirSync(DIR).filter((f) => /^25[NH].*json$/.test(f)).flatMap((f) => stackAt((JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Fixture).events));
  assert.ok(storms.length >= 20, `${storms.length} storms`);
  const into = storms.filter((t) => t[1]! >= 1.4).length, stays = storms.filter((t) => t.some((x, i) => i > 0 && x >= 1.35 && (t[i + 1] ?? 0) >= 1.35)).length;
  assert.ok(into <= 1 && stays <= 1, `${into} first charges into the stack, ${stays} storms with a stay in it, of ${storms.length}`);
});

test("the engine: with 25 players the storm's first charge goes to the farthest one on rising-gods, on azerothcore to one of the two farthest", () => {
  const first = (profile: World["profile"], seed: number) => {
    const { w } = room("25n", profile, seed, "storm");
    run(w, 12000, marrowgarSystems);
    const charge = eventsOf(w.events, "move").find((e) => e.speed === 25)!;
    return w.units[charge.target!]!.name;
  };
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.deepEqual([...new Set(seeds.map((s) => first("rising-gods", s)))], ["Far"]);
  assert.deepEqual([...new Set(seeds.map((s) => first("azerothcore", s)))].sort(), ["Far", "Tank"]);
});
