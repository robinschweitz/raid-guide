// Deathbringer Saurfang against Rising Gods' combat logs (tests/fixtures/uwu/deathbringer-saurfang, fetched by
// tools/uwu-fetch.ts from uwu-logs.xyz: kills of December 2026, players as p01…). The fixtures' facts the engine's values
// cite are checked first, then the engine under World.profile "rising-gods" and "azerothcore" [Fable, 12 Dec 2026].

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { addUnit, createWorld, run, type System } from "../src/engine/world.ts";
import { addAura, armorReduction, expireAuras, threatUpdates } from "../src/engine/combat.ts";
import { movement } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { weaponBounds } from "../src/engine/creature.ts";
import "../src/engine/spells/runner.ts"; // the melee hooks strike needs against a sheet
import { beastModifier, beastsAI, engage, EVENT_SUMMON_BLOOD_BEAST, GAINS, RISING_GODS, SAURFANG, saurfangAI, spawnSaurfang } from "../src/engine/bosses/saurfang/script.ts";
import type { World } from "../src/engine/types.ts";

type Row = [number, string, string, string, number, string];
interface Fixture { source: { mode: string }; players: { id: string; cls: string }[]; beastAuras?: Row[]; events: Row[] }
const DIR = "tests/fixtures/uwu/deathbringer-saurfang";
const fixtures: Fixture[] = readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, "utf8")) as Fixture);
const tens = fixtures.filter((f) => f.source.mode === "10N" || f.source.mode === "10H");
const raw = (fields: string): number => { const p = fields.split(","); return [1, 4, 5, 6].reduce((sum, i) => sum + (Number(p[i]) || 0), 0); };
/** The first time of each run of events no more than `gap` ms apart. */
const starts = (ts: number[], gap: number): number[] => {
  const out: number[] = [];
  let last = -Infinity;
  for (const t of [...ts].sort((a, b) => a - b)) { if (t - last > gap) out.push(t); last = t; }
  return out;
};
const gaps = (ts: number[]): number[] => ts.slice(1).map((t, i) => t - ts[i]!);
const share = (xs: number[], ok: (x: number) => boolean): number => xs.filter(ok).length / xs.length;
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

test("the fixtures: 6 kills in each of 10N, 10H, 25N and 25H, no player's name", () => {
  for (const mode of ["10N", "10H", "25N", "25H"]) assert.equal(fixtures.filter((f) => f.source.mode === mode).length, 6, mode);
  for (const f of fixtures) for (const p of f.players) assert.match(p.id, /^p\d\d$/);
});

test("Rising Gods: Boiling Blood on 1 in 10-player and on 3 in 25-player (spell_deathbringer_boiling_blood)", () => {
  for (const f of fixtures) {
    const applied = f.events.filter((e) => [72385, 72441, 72442, 72443].includes(e[4]) && e[1] === "SPELL_AURA_APPLIED").sort((a, b) => a[0] - b[0]);
    const casts: Set<string>[] = [];
    let last = -Infinity;
    for (const e of applied) { if (e[0] - last >= 1000) casts.push(new Set()); casts.at(-1)!.add(e[3]); last = e[0]; }
    const want = f.source.mode.startsWith("25") ? 3 : 1;
    assert.ok(casts.length > 3 && casts.every((c) => c.size === want), `${f.source.mode} ${casts.map((c) => c.size).join(" ")}`);
  }
});

test("Rising Gods: Boiling Blood at 15 s, then every 16 s; Rune of Blood at 20 s, then every 21 s; Blood Nova every 20 s", () => {
  const boiling: number[] = [], rune: number[] = [], nova: number[] = [];
  for (const f of fixtures) {
    const at = (spells: number[], events: string[]) =>
      starts(f.events.filter((e) => e[0] >= 0 && spells.includes(e[4]) && events.includes(e[1])).map((e) => e[0]), 1000);
    const b = at([72385, 72441, 72442, 72443], ["SPELL_AURA_APPLIED"]), r = at([72410], ["SPELL_CAST_SUCCESS"]);
    assert.ok(b[0]! >= 14600 && b[0]! <= 15100, `${f.source.mode} Boiling Blood first ${b[0]}`);
    assert.ok(r[0]! >= 19600 && r[0]! <= 20100, `${f.source.mode} Rune first ${r[0]}`);
    boiling.push(...gaps(b));
    rune.push(...gaps(r));
    nova.push(...gaps(at([72380, 72438, 72439, 72440], ["SPELL_DAMAGE", "SPELL_MISSED"])));
  }
  assert.ok(share(boiling, (g) => g >= 15800 && g <= 16300) >= 0.85, boiling.join(" "));
  assert.ok(share(rune, (g) => g >= 20800 && g <= 21300) >= 0.85, rune.join(" "));
  assert.ok(share(nova, (g) => g >= 19800 && g <= 20300) >= 0.85, nova.join(" "));
});

test("Rising Gods: the Mark's damage is not through armour (10N never above 4725), nor the Rune's leech (median above 5100)", () => {
  const amounts = (spell: number) => tens.flatMap((f) => f.events).filter((e) => e[4] === spell && e[1] === "SPELL_DAMAGE").map((e) => raw(e[5]));
  const marks = amounts(72255), leech = [...amounts(72409), ...amounts(72448)];
  assert.ok(marks.length > 50 && Math.max(...marks) <= 4725 && median(marks) > 4000, `${median(marks)} ${Math.max(...marks)}`);
  assert.ok(leech.length > 50 && median(leech) > 5100, `${median(leech)}`);
  // 25N: 72444 at 6175–6825 (taken modifiers up to 1.05), the leech 72447 at 5950–8050 and above.
  const marks25 = fixtures.filter((f) => f.source.mode === "25N").flatMap((f) => f.events).filter((e) => e[4] === 72444 && e[1] === "SPELL_DAMAGE").map((e) => raw(e[5]));
  assert.ok(marks25.length > 100 && Math.max(...marks25) <= 6825 * 1.06 && Math.max(...marks25) > 4725 * 1.1, `${Math.max(...marks25)}`);
});

const systems: readonly System[] = [threatUpdates, saurfangAI, beastsAI, expireAuras, movement];

/** His room: a tank before him (a sheet: armour), two bare players behind. */
function room(difficulty: World["difficulty"], profile: World["profile"], seed = 1) {
  const w = createWorld({ profile, seed, difficulty });
  w.boss = "saurfang";
  const boss = spawnSaurfang(w);
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false, enhancements: false });
  const tank = addUnit(w, { kind: "player", name: "Tank", cls: "paladin", role: "tank", pos: { x: boss.pos.x - 1, y: boss.pos.y }, facing: 0, maxHp: 1e12, sheet, group: 0 });
  addUnit(w, { kind: "player", name: "Far", role: "ranged", pos: { x: boss.pos.x - 25, y: boss.pos.y + 5 }, maxHp: 1e12, group: 0 });
  addUnit(w, { kind: "player", name: "Near", role: "melee", pos: { x: boss.pos.x - 2, y: boss.pos.y + 1 }, maxHp: 1e12, group: 0 });
  engage(w, boss, tank);
  return { w, boss, tank };
}

test("the engine, rising-gods: Boiling Blood 15, 31, 47, 63 s; the Rune 20, 41, 62 s; Nova's hits 18, 38, 58 s; the beasts at 40 s", () => {
  const { w, boss } = room("10n", "rising-gods");
  run(w, 64000, systems);
  const t0 = w.combatStart!;
  const auraOn = (spell: number) => eventsOf(w.events, "aura").filter((e) => e.spell === spell && e.on && e.unit !== boss.id).map((e) => e.t - t0);
  assert.deepEqual(starts(auraOn(SAURFANG.spells.boilingBlood), 1000), [15000, 31000, 47000, 63000]);
  assert.deepEqual(starts(auraOn(SAURFANG.spells.runeOfBlood), 1000), [20000, 41000, 62000]);
  assert.deepEqual(starts(eventsOf(w.events, "damage").filter((e) => e.spell === SAURFANG.spells.bloodNova).map((e) => e.t - t0), 1000), [18000, 38000, 58000]);
  assert.deepEqual(eventsOf(w.events, "spell").filter((e) => e.spell === SAURFANG.spells.summonBloodBeast).map((e) => e.t - t0), [RISING_GODS.firstBeasts]);
});

test("the engine, azerothcore: Boiling Blood first at 15.5 s, the beasts at 30 s", () => {
  const { w, boss } = room("10n", "azerothcore");
  run(w, 31000, systems);
  const t0 = w.combatStart!;
  assert.equal(eventsOf(w.events, "aura").find((e) => e.spell === SAURFANG.spells.boilingBlood && e.on && e.unit !== boss.id)!.t - t0, 15500);
  assert.equal(eventsOf(w.events, "spell").find((e) => e.spell === SAURFANG.spells.summonBloodBeast)!.t - t0, 30000);
});

test("the engine: health and DamageModifier by difficulty (AzerothCore's rows), Rising Gods' 150.5, 223.5, 212.7, 320.9 (tools/uwu-calibrate.ts)", () => {
  for (const [difficulty, profile, mod] of [
    ["10n", "rising-gods", 150.5], ["10h", "rising-gods", 223.5], ["25n", "rising-gods", 212.7], ["25h", "rising-gods", 320.9], ["10h", "azerothcore", 84.1], ["25n", "azerothcore", 120.8],
  ] as const) {
    const { w, boss, tank } = room(difficulty, profile, 2);
    assert.equal(boss.maxHp, SAURFANG.health[difficulty]);
    delete tank.sheet; // bare: the swing's amount before armour
    run(w, 9000, systems); // no Blood Power before Boiling Blood
    const [low, high] = weaponBounds({ base: 177.074, attackPower: 805, damageModifier: mod, attackTime: 1000 });
    const hits = eventsOf(w.events, "damage").filter((e) => e.source === boss.id && e.unit === tank.id && (e.spell === 0 || e.spell === 6603)).map((e) => e.amount);
    assert.ok(hits.length >= 5 && new Set(hits).size > 1, `${difficulty} ${profile}: ${hits.length} swings`);
    assert.ok(hits.every((h) => h >= low && h <= high), `${difficulty} ${profile}: ${hits.join(" ")} outside ${low}–${high}`);
  }
});

test("the engine: the Mark's damage and the Rune's leech ignore armour (SPELL_ATTR0_CU_IGNORE_ARMOR)", () => {
  const { w, boss, tank } = room("10n", "azerothcore", 3);
  addAura(w, tank, SAURFANG.spells.markOfTheFallenChampion, Infinity, boss);
  addAura(w, tank, SAURFANG.spells.runeOfBlood, 20000, boss);
  run(w, 9000, systems);
  const of = (spell: number) => eventsOf(w.events, "damage").filter((e) => e.spell === spell && e.unit === tank.id).map((e) => e.amount + (e.absorbed ?? 0));
  const marks = of(SAURFANG.spells.markDamage), leech = of(SAURFANG.spells.runeLeech);
  // The tank's own damage-taken modifiers (its sheet) take up to a tenth; its armour would take more than half.
  const kept = 1 - armorReduction(tank, SAURFANG.level);
  assert.ok(kept < 0.5, `armour keeps ${kept}`);
  assert.ok(marks.length >= 5 && marks.every((a) => a >= 4275 * 0.9 && a <= 4725), marks.join(" "));
  assert.ok(leech.length >= 2 && leech.every((a) => a >= 5100 * 0.9 && a <= 6900 * 1.1), leech.join(" "));
});

test("the engine in 25-player: Boiling Blood on 3, five Blood Beasts, the Mark 6175–6825 and Blood Nova 9500–10500", () => {
  const { w, boss, tank } = room("25n", "rising-gods", 4);
  for (let i = 0; i < 12; i++) addUnit(w, { kind: "player", name: `P${i}`, role: "ranged", pos: { x: boss.pos.x - 20, y: boss.pos.y - 12 + 2 * i }, maxHp: 1e12, group: 0 });
  for (const p of w.units) if (p.kind === "player") boss.threat[p.id] ??= 0;
  const marked = w.units.find((u) => u.name === "Far")!;
  addAura(w, marked, SAURFANG.spells.markOfTheFallenChampion, Infinity, boss);
  run(w, 41000, systems);
  const t0 = w.combatStart!;
  const boiled = eventsOf(w.events, "aura").filter((e) => e.spell === SAURFANG.spells.boilingBlood && e.on && e.t - t0 === 15000);
  assert.equal(new Set(boiled.map((e) => e.unit)).size, 3);
  assert.ok(boiled.every((e) => e.unit !== tank.id), "not his victim");
  assert.equal(w.units.filter((u) => u.kind === "beast").length, 5);
  const marks = eventsOf(w.events, "damage").filter((e) => e.spell === SAURFANG.spells.markDamage && e.unit === marked.id).map((e) => e.amount);
  assert.ok(marks.length >= 5 && marks.every((a) => a >= 6175 && a <= 6825), marks.join(" "));
  // Blood Power raises Nova (his_): the first hits at 18 s, before much of it, lie at or above the 25-player roll's floor.
  const nova = eventsOf(w.events, "damage").filter((e) => e.spell === SAURFANG.spells.bloodNova && e.t - t0 < 19000).map((e) => e.amount + (e.absorbed ?? 0));
  assert.ok(nova.length >= 1 && nova.every((a) => a >= 9500 && a <= 10500 * 1.2), nova.join(" "));
});

// ---- The Blood Beasts (17 Dec 2026): their modifier, heroic Scent of Blood, and the procs a wholly blocked swing does not raise ----

/** His room with only the beasts' summon due now (no Boiling Blood, Nova or Rune): Blood Power comes from the beasts alone. */
function beastRoom(difficulty: World["difficulty"], profile: World["profile"], seed = 1) {
  const r = room(difficulty, profile, seed);
  const ai = r.boss.ai as unknown as { timers: { id: number; at: number }[] };
  ai.timers = [{ id: EVENT_SUMMON_BLOOD_BEAST, at: r.w.time }];
  return r;
}
const beastIds = (w: World): Set<number> => new Set(w.units.filter((u) => u.kind === "beast").map((u) => u.id));
/** The beasts' swings at the two bare players (no sheet: no armour, rollMelee's [I] table), with their times from the summon. */
function bareSwings(w: World, from: number): { t: number; amount: number }[] {
  const beasts = beastIds(w), bare = new Set(w.units.filter((u) => u.kind === "player" && !u.sheet).map((u) => u.id));
  return eventsOf(w.events, "damage").filter((e) => beasts.has(e.source) && bare.has(e.unit)).map((e) => ({ t: e.t - from, amount: e.amount + (e.absorbed ?? 0) }));
}
/** Most swings within the weapon's bounds (a bare victim's crit or crushing blow carries no flag): at least 80 %, none below. */
function inBounds(amounts: number[], [low, high]: [number, number], label: string): void {
  assert.ok(amounts.length >= 5, `${label}: ${amounts.length} swings`);
  assert.ok(amounts.every((a) => a >= low), `${label}: ${amounts.join(" ")} below ${low}`);
  assert.ok(amounts.filter((a) => a <= high).length / amounts.length >= 0.8, `${label}: ${amounts.join(" ")} above ${high}`);
}

test("the fixtures: the raid's attack-power debuffs on the beasts (beastAuras, tools/uwu-fetch.ts beast-auras) in most Saurfang fights", () => {
  const all = [...fixtures, ...readdirSync(`${DIR}/calibration`).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(`${DIR}/calibration/${f}`, "utf8")) as Fixture)];
  const withAuras = all.filter((f) => (f.beastAuras ?? []).length > 0);
  assert.ok(withAuras.length >= 40, `${withAuras.length} of ${all.length}`);
  for (const f of withAuras) for (const e of f.beastAuras!) {
    assert.match(e[2], /^p\d\d$/);
    assert.match(e[3], /^b\d\d$/);
    assert.ok([26017, 47437, 48560, 50511, 55487].includes(e[4]), `spell ${e[4]}`);
  }
});

test("the engine: a Blood Beast swings AzerothCore's weapon × its modifier: Rising Gods' 40.7, 47.7, 102.5 (10N, 25N, 25H), else 18.4", () => {
  for (const [difficulty, profile, mod] of [
    ["10n", "rising-gods", 40.7], ["25n", "rising-gods", 47.7], ["25h", "rising-gods", 102.5], ["10h", "rising-gods", 18.4], ["10n", "azerothcore", 18.4], ["25h", "azerothcore", 18.4],
  ] as const) {
    const { w } = beastRoom(difficulty, profile, 5);
    const t0 = w.time;
    run(w, 9500, systems); // heroic Scent of Blood comes at 10 s
    assert.equal(beastModifier(w), mod);
    inBounds(bareSwings(w, t0).map((s) => s.amount), weaponBounds({ ...SAURFANG.beast.weapon, damageModifier: mod }), `${difficulty} ${profile}`);
  }
});

test("heroic Scent of Blood: 10 s after a summon each living beast gains 72771 for 10 s and swings four times as hard (l.525–531); not in normal", () => {
  const { w, boss } = beastRoom("10h", "azerothcore", 6);
  const t0 = w.time;
  run(w, 24000, systems);
  const beasts = beastIds(w), summoned = eventsOf(w.events, "spell").find((e) => e.spell === SAURFANG.spells.summonBloodBeast)!.t;
  const scent = eventsOf(w.events, "aura").filter((e) => e.spell === SAURFANG.spells.scentOfBloodBuff && beasts.has(e.unit));
  assert.ok(summoned - t0 <= 100, "the summon at once");
  assert.deepEqual(scent.filter((e) => e.on).map((e) => e.t - summoned), [10000, 10000]);
  assert.deepEqual(scent.filter((e) => !e.on).map((e) => e.t - summoned), [20000, 20000]);
  assert.ok(eventsOf(w.events, "say").some((e) => e.unit === boss.id && e.text === SAURFANG.texts.scentOfBlood && e.t - summoned === 10000));
  const [low, high] = weaponBounds({ ...SAURFANG.beast.weapon, damageModifier: 18.4 });
  const swings = bareSwings(w, summoned);
  inBounds(swings.filter((s) => s.t > 10050 && s.t < 19950).map((s) => s.amount), [4 * low, 4 * high], "under Scent of Blood");
  inBounds(swings.filter((s) => s.t < 9950 || s.t > 20050).map((s) => s.amount), [low, high], "without");
  const normal = beastRoom("10n", "azerothcore", 6);
  run(normal.w, 24000, systems);
  assert.ok(!eventsOf(normal.w.events, "aura").some((e) => e.spell === SAURFANG.spells.scentOfBloodBuff), "no Scent of Blood in normal");
});

/** The tank as the beasts' and his victim, with a block value no swing gets past (so every block is a full one). */
function blockingTank(difficulty: World["difficulty"], seed: number) {
  const r = beastRoom(difficulty, "azerothcore", seed);
  r.tank.sheet = { ...r.tank.sheet!, blockValue: 1e7 };
  return r;
}

test("Blood Power: a beast's wholly blocked swing gives none (72176's default hit mask, SpellMgr.cpp l.941–950); every other hit 3", () => {
  const { w, boss, tank } = blockingTank("10n", 7);
  run(w, 100, systems);
  for (const b of w.units.filter((u) => u.kind === "beast")) { const threat: number[] = []; threat[tank.id] = 1e9; b.threat = threat; }
  const t0 = w.time;
  run(w, 20000, systems);
  const beasts = beastIds(w);
  const hits = eventsOf(w.events, "damage").filter((e) => beasts.has(e.source) && e.unit === tank.id && e.t >= t0);
  const full = hits.filter((e) => e.amount === 0 && (e.blocked ?? 0) > 0 && !e.absorbed);
  assert.ok(full.length >= 2 && hits.length - full.length >= 2, `${full.length} full blocks of ${hits.length} hits`);
  // Before t0 the beasts were rooted (1.5 s): no swing.
  assert.equal(boss.power, GAINS.beast * (hits.length - full.length));
});

test("Rune of Blood's leech: one per swing of his on the runed tank, none on a wholly blocked one; it heals him 10 times in normal, 20 in heroic", () => {
  for (const [difficulty, times] of [["10n", 10], ["10h", 20]] as const) {
    const { w, boss, tank } = blockingTank(difficulty, 8);
    (boss.ai as unknown as { timers: unknown[] }).timers = [];
    boss.hp = boss.maxHp / 2;
    addAura(w, tank, SAURFANG.spells.runeOfBlood, 20000, boss);
    const t0 = w.time;
    run(w, 15000, systems);
    const swings = eventsOf(w.events, "damage").filter((e) => e.source === boss.id && e.unit === tank.id && e.spell === 6603 && e.t >= t0);
    const landed = swings.filter((e) => !(e.amount === 0 && (e.blocked ?? 0) > 0 && !e.absorbed));
    const leech = eventsOf(w.events, "damage").filter((e) => e.spell === SAURFANG.spells.runeLeech && e.t >= t0);
    assert.ok(swings.length - landed.length >= 1, `${difficulty}: a full block among ${swings.length}`);
    assert.equal(leech.length, landed.length, `${difficulty}: leeches`);
    const heals = eventsOf(w.events, "heal").filter((e) => e.spell === SAURFANG.spells.runeLeech && e.unit === boss.id);
    assert.equal(heals.length, leech.length);
    // What the tank lost (the damage event's amount: after its taken modifiers and absorbs) times the multiplier, truncated.
    for (const [i, h] of heals.entries()) assert.equal(h.amount + (h.overheal ?? 0), Math.trunc(leech[i]!.amount * times), `${difficulty}: heal for ${leech[i]!.amount}`);
  }
});
