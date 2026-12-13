// Lady Deathwhisper against Rising Gods' combat logs (tests/fixtures/uwu/lady-deathwhisper, fetched by tools/uwu-fetch.ts
// from uwu-logs.xyz: kills of December 2026, players as p01…). The fixtures' facts the engine's values cite are checked
// first, then the engine under World.profile "rising-gods" and "azerothcore" [Fable, 12 Dec 2026].

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { addUnit, createWorld, run, type System } from "../src/engine/world.ts";
import { expireAuras, threatUpdates } from "../src/engine/combat.ts";
import { movement } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { weaponBounds } from "../src/engine/creature.ts";
import "../src/engine/spells/runner.ts"; // the melee hooks strike needs
import {
  cultistsAI, damageTaken, DEATHWHISPER, deathwhisperAI, deathwhisperGround, engage, RISING_GODS, shadesAI, spawnDeathwhisper,
} from "../src/engine/bosses/deathwhisper/script.ts";
import type { World } from "../src/engine/types.ts";

type Row = [number, string, string, string, number, string];
interface Fixture { source: { mode: string }; players: { id: string; cls: string }[]; events: Row[] }
const DIR = "tests/fixtures/uwu/lady-deathwhisper";
const fixtures: Fixture[] = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Fixture);
const tens = fixtures.filter((f) => f.source.mode === "10N" || f.source.mode === "10H");
const LADY = new Set(["Lady Deathwhisper", "Lady Todeswisper"]);
const raw = (fields: string): number => { const p = fields.split(","); return [1, 4, 5, 6].reduce((sum, i) => sum + (Number(p[i]) || 0), 0); };
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;
const starts = (ts: number[], gap: number): number[] => {
  const out: number[] = [];
  let last = -Infinity;
  for (const t of [...ts].sort((a, b) => a - b)) { if (t - last > gap) out.push(t); last = t; }
  return out;
};
const gaps = (ts: number[]): number[] => ts.slice(1).map((t, i) => t - ts[i]!);

test("the fixtures: 6 kills in each of 10N, 10H, 25N and 25H, no player's name", () => {
  for (const mode of ["10N", "10H", "25N", "25H"]) assert.equal(fixtures.filter((f) => f.source.mode === mode).length, 6, mode);
  for (const f of fixtures) for (const p of f.players) assert.match(p.id, /^p\d\d$/);
});

test("Rising Gods: the first Death and Decay cast at 13–19 s, Frostbolt Volley every 20 s, Touch of Insignificance every 9–13.5 s", () => {
  const firsts: number[] = [], volley: number[] = [], touch: number[] = [];
  for (const f of fixtures) {
    const at = (spells: number[], events: string[]) =>
      starts(f.events.filter((e) => e[0] >= 0 && spells.includes(e[4]) && events.includes(e[1])).map((e) => e[0]), 1500);
    firsts.push(at([71001, 72108, 72109, 72110], ["SPELL_CAST_SUCCESS"])[0]!);
    volley.push(...gaps(at([72905, 72906, 72907, 72908], ["SPELL_DAMAGE", "SPELL_MISSED"])));
    touch.push(...gaps(at([71204], ["SPELL_CAST_SUCCESS"])));
  }
  // All 24 kills; the 25-player ones' first casts at 14.9–20.3 s (her Shadow Bolts hold a due cast up to 2.1 s).
  assert.ok(firsts.filter((t) => t >= 13000 && t <= 21100).length >= 22, firsts.join(" "));
  assert.ok(volley.filter((g) => g >= 19900 && g <= 20800).length / volley.length >= 0.9, volley.join(" "));
  // One 25H gap of 23.9 s: a cast skipped.
  assert.ok(touch.filter((g) => g >= 8900 && g <= 13500).length / touch.length >= 0.97, touch.join(" "));
});

test("Rising Gods: her swings land every 2.4 s (2 s, slowed) for about 10–12k after armour: AzerothCore's formula, not base × modifier", () => {
  for (const mode of ["10N", "10H"]) {
    const swings = tens.filter((f) => f.source.mode === mode).flatMap((f) => f.events).filter((e) => LADY.has(e[2]) && e[1] === "SWING_DAMAGE").map((e) => raw(e[5]));
    // base × DamageModifier (165.503 × 69.3 = 11469) through a tank's armour would land near 4k.
    assert.ok(swings.length > 50 && median(swings) > 9000, `${mode} ${median(swings)}`);
  }
});

const systems: readonly System[] = [threatUpdates, deathwhisperAI, cultistsAI, shadesAI, deathwhisperGround, expireAuras, movement];

/** Her room: a bare tank before her, two bare players behind. */
function room(difficulty: World["difficulty"], profile: World["profile"], seed = 1) {
  const w = createWorld({ profile, seed, difficulty });
  w.boss = "deathwhisper";
  const boss = spawnDeathwhisper(w);
  const tank = addUnit(w, { kind: "player", name: "Tank", role: "tank", pos: { x: boss.pos.x - 3, y: boss.pos.y }, maxHp: 1e12, group: 0 });
  addUnit(w, { kind: "player", name: "Far", role: "ranged", pos: { x: boss.pos.x - 25, y: boss.pos.y + 5 }, maxHp: 1e12, group: 0 });
  addUnit(w, { kind: "player", name: "Near", role: "melee", pos: { x: boss.pos.x - 4, y: boss.pos.y + 2 }, maxHp: 1e12, group: 0 });
  engage(w, boss, tank);
  return { w, boss, tank };
}

test("the engine: her first Death and Decay at 13–19 s on rising-gods (her casts may hold it), at 10 s on azerothcore", () => {
  const first = (profile: World["profile"], seed: number) => {
    const { w, boss } = room("10n", profile, seed);
    run(w, 22000, systems);
    return eventsOf(w.events, "spell").find((e) => e.unit === boss.id && e.spell === DEATHWHISPER.spells.deathAndDecay)!.t - w.combatStart!;
  };
  // Her Shadow Bolts (2 s casts every 2.1 s) leave 0.1 s between them: a due event waits for the next gap, so the casts
  // fall on few times (Rising Gods' first casts too: 13.2 twice, 17.0 three times, 19.1 twice).
  const rg = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => first("rising-gods", seed));
  assert.ok(rg.every((t) => t >= RISING_GODS.firstDeathAndDecay[0] && t <= RISING_GODS.firstDeathAndDecay[1] + 2100) && new Set(rg).size > 1, rg.join(" "));
  for (const seed of [1, 2]) { const t = first("azerothcore", seed); assert.ok(t >= 10000 && t <= 12100, `${t}`); }
});

test("the engine: in phase 2 she swings (165.503 … 248.25 + 386/14) × DamageModifier × 2 s, and volleys every 20 s on rising-gods", () => {
  for (const [difficulty, profile, mod] of [
    ["10n", "azerothcore", 69.3], ["10n", "rising-gods", 106.2], ["10h", "rising-gods", 102.9], ["25n", "rising-gods", 144.4], ["25h", "rising-gods", 181.1], ["25h", "azerothcore", 170],
  ] as const) {
    const { w, boss, tank } = room(difficulty, profile, 2);
    run(w, 1000, systems);
    boss.power = 0;
    damageTaken(w, tank, boss, 1); // the barrier breaks: phase 2
    run(w, 60000, systems);
    const [low, high] = weaponBounds({ base: 165.503, attackPower: 386, damageModifier: mod, attackTime: 2000 });
    const hits = eventsOf(w.events, "damage").filter((e) => e.source === boss.id && e.unit === tank.id && (e.spell === 0 || e.spell === 6603)).map((e) => e.amount);
    assert.ok(hits.length >= 5 && new Set(hits).size > 1, `${difficulty}: ${hits.length} swings`);
    assert.ok(hits.every((h) => h >= low && h <= high), `${difficulty}: ${hits.join(" ")} outside ${low}–${high}`);
    if (profile === "rising-gods") {
      const volleys = starts(eventsOf(w.events, "spell").filter((e) => e.unit === boss.id && e.spell === DEATHWHISPER.spells.frostboltVolley).map((e) => e.t), 1000);
      assert.ok(volleys.length >= 2 && gaps(volleys).every((g) => g >= 20000 && g <= 22100), volleys.join(" "));
    }
  }
});

test("the engine: the cultists swing AzerothCore's formula × 2 s by difficulty; on rising-gods RISING_GODS.melee (tools/uwu-calibrate.ts)", () => {
  const kinds = {
    fanatic: { base: 173.024, attackPower: 782, ac: { "10n": 25.4, "25n": 56.3, "10h": 53.8, "25h": 80.5 }, rg: { "10n": 41.5, "25n": 56.3, "10h": 46.5, "25h": 64.0 } },
    adherent: { base: 161.187, attackPower: 350, ac: { "10n": 10.1, "25n": 18.4, "10h": 24.8, "25h": 36.7 }, rg: { "10n": 10.1, "25n": 54.4, "10h": 24.8, "25h": 62.4 } },
  } as const;
  for (const [difficulty, profile] of [["10n", "azerothcore"], ["10h", "azerothcore"], ["25n", "azerothcore"], ["10h", "rising-gods"], ["25n", "rising-gods"], ["25h", "rising-gods"]] as const) {
    const { w } = room(difficulty, profile, 1);
    run(w, 19500, systems); // before Vampiric Might (20–27 s) and her first Empower Cultist (20–30 s)
    let seen = 0;
    for (const [kind, k] of Object.entries(kinds)) {
      const ids = new Set(w.units.filter((u) => u.kind === kind).map((u) => u.id));
      const hits = eventsOf(w.events, "damage").filter((e) => ids.has(e.source) && (e.spell === 0 || e.spell === 6603)).map((e) => e.amount);
      const [low, high] = weaponBounds({ base: k.base, attackPower: k.attackPower, damageModifier: k[profile === "azerothcore" ? "ac" : "rg"][difficulty], attackTime: 2000 });
      assert.ok(hits.every((h) => h >= low && h <= high), `${difficulty} ${profile} ${kind}: ${hits.join(" ")} outside ${low}–${high}`);
      seen += hits.length;
    }
    assert.ok(seen >= 4, `${difficulty} ${profile}: ${seen} cultist swings`);
  }
});

test("the engine in 25-player: a wave of seven (three at each side's doors, one at the landing), two Shades in 25N and three in 25H", () => {
  for (const difficulty of ["25n", "25h"] as const) {
    const { w, boss } = room(difficulty, "rising-gods", 1);
    run(w, 12000, systems); // the first wave (engage), before her first Empower Cultist at 20–30 s
    assert.equal(w.units.filter((u) => u.kind === "fanatic" || u.kind === "adherent").length, 7, difficulty);
    assert.equal(boss.maxHp, 11156 * (difficulty === "25n" ? 1200 : 2400));
    boss.power = 0;
    damageTaken(w, w.units.find((u) => u.name === "Tank")!, boss, 1);
    for (let i = 0; i < 6; i++) addUnit(w, { kind: "player", name: `P${i}`, role: "ranged", pos: { x: boss.pos.x - 20, y: boss.pos.y - 10 + 4 * i }, maxHp: 1e12, group: 0 });
    run(w, 16000, systems); // the first Summon Spirit at 12–15 s (l.323)
    const firstShades = eventsOf(w.events, "spell").filter((e) => e.unit === boss.id && e.spell === DEATHWHISPER.spells.summonShade);
    const at = firstShades[0]!.t;
    assert.equal(firstShades.filter((e) => e.t === at).length, difficulty === "25n" ? 2 : 3, difficulty);
  }
});
