import { test } from "node:test";
import assert from "node:assert/strict";
import { critChance, critDoneChance, missChance, resistTable } from "../src/engine/spells/rolls.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { beforeResist, damageOf, num, Replay, spellOf, STATS, View } from "./parity-view.ts";
import { casts, lab } from "./spell-helpers.ts";

// The statistical comparisons of the reference capture (stage S1b2, plan Task 7): the rates of the AzerothCore
// reference server's rolls against the engine's chances at each roll's moment, over the 1,000 casts of the capture
// (the owner, 22 Nov 2026: the n we have, with binomial intervals for it). Where a proc's chance is 100, the test is
// exact instead.
//
// Known limits of n = 1,000 (the review of S1b2): a crit chance off by 2 points cannot be told apart (that takes about
// 14,000 hits per spell at z 3.29); the creature level penalty of the crit (U l.9109–9116: −2.1 at +3 levels) rests
// on the source, not on this capture; Pyroblast's crits sit at z −2.10 (71 of the engine's 84.2), to be watched in a
// larger capture.

const view = new View(STATS);
const rows = view.rows;
/** |observed − expected| over the binomial standard deviation of a sum of Bernoulli trials with these chances. */
const z = (observed: number, chances: number[]): number => {
  const mean = chances.reduce((a, p) => a + p, 0), variance = chances.reduce((a, p) => a + p * (1 - p), 0);
  return Math.abs(observed - mean) / Math.sqrt(variance);
};
const Z = 3.29; // 99.9 %, two-sided
const sum = (xs: number[]): number => xs.reduce((a, x) => a + x, 0);

/** The direct kit spells (their SPELL_DAMAGE or SPELL_MISSED is the outcome) and Living Bomb (SPELL_AURA_APPLIED or SPELL_MISSED). */
const DIRECT = [42833, 42891, 42859, 42873, 55362] as const;
const ROLLED = [...DIRECT, 55360] as const;

/**
 * Each cast of a spell and its outcome on the dummy, in order: the player's SPELL_CAST_SUCCESS rows (any target: the
 * explosion's names a critter or none) and the outcome rows on the dummy, paired first in, first out. Each cast has one
 * outcome there; the casts left over are returned.
 */
function castsOf(spell: number): { pairs: { launch: number; outcome: number }[]; open: number[] } {
  const hit = spell === 55360 ? "SPELL_AURA_APPLIED" : "SPELL_DAMAGE";
  const open: number[] = [], pairs: { launch: number; outcome: number }[] = [];
  for (const [i, r] of rows.entries()) {
    if (r.source !== view.player || spellOf(r) !== spell) continue;
    if (r.event === "SPELL_CAST_SUCCESS") open.push(i);
    else if ((r.event === hit || r.event === "SPELL_MISSED") && r.dest === view.dummy) {
      const launch = open.shift();
      assert.ok(launch !== undefined, `row ${i}: an outcome of ${spell} without its cast`);
      pairs.push({ launch, outcome: i });
    }
  }
  return { pairs, open };
}
const CASTS = Object.fromEntries(ROLLED.map((s) => [s, castsOf(s)])) as Record<number, ReturnType<typeof castsOf>>;

test("the capture: 1,000 casts, each with its outcome on the dummy but the last, which the capture's end cut off", () => {
  assert.equal(STATS.casts, 1000);
  const kit = [42833, 42891, 42859, 42873, 55360];
  assert.equal(sum(kit.map((s) => CASTS[s]!.pairs.length + CASTS[s]!.open.length)), 1000, "the program's casts");
  // The run stopped at its checkpoint of cast 1,000 (tools/parity-spells.ts stats: the fixture is written every 50
  // casts, the 4 s wait only at the target), which drained the rows at that cast's SMSG_SPELL_GO: its Pyroblast's
  // SPELL_CAST_SUCCESS is the capture's last row, its hit never came. It is left out of the rates, and nothing else is.
  const open = ROLLED.flatMap((s) => CASTS[s]!.open.map((i) => ({ s, i })));
  assert.deepEqual(open, [{ s: 42891, i: rows.length - 1 }]);
  // The explosions: one per Living Bomb that ran out (SPELL_AURA_REMOVED on the dummy).
  const expired = rows.filter((r) => r.event === "SPELL_AURA_REMOVED" && spellOf(r) === 55360 && r.dest === view.dummy).length;
  assert.equal(CASTS[55362]!.pairs.length, expired);
});

test("hit: the misses of every rolled cast against the engine's miss chance at its launch (O l.3564–3635)", () => {
  const outcomes = ROLLED.flatMap((s) => CASTS[s]!.pairs.map((p) => ({ ...p, spell: s })));
  const misses = outcomes.filter((o) => rows[o.outcome]!.event === "SPELL_MISSED");
  // Every miss is SPELL_MISS_MISS: the dummy neither resists whole spells nor dodges them.
  assert.deepEqual([...new Set(misses.map((o) => rows[o.outcome]!.params[3]))], ["MISS"]);
  const chances = outcomes.map((o) => missChance(view.mageAt(o.launch), view.dummyAt(o.launch), spellInfo(o.spell)) / 10000);
  assert.ok(z(misses.length, chances) < Z, `${misses.length} misses of ${outcomes.length}, the engine's ${sum(chances).toFixed(1)}`);
});

for (const spell of DIRECT) {
  test(`crit of ${spell} against the engine's chance at its launch, with Improved Scorch when it was up (U l.8892–9198)`, () => {
    const hits = CASTS[spell]!.pairs.filter((p) => rows[p.outcome]!.event === "SPELL_DAMAGE");
    const crits = hits.filter((p) => damageOf(rows[p.outcome]!).crit).length;
    const chances = hits.map((p) => critChance(view.mageAt(p.launch), view.dummyAt(p.launch), spellInfo(spell)) / 100);
    assert.ok(z(crits, chances) < Z, `${crits} crits of ${hits.length}, the engine's ${sum(chances).toFixed(1)}`);
  });
}

test("crit of Living Bomb's ticks against the done chance kept at its apply (Glyph of Living Bomb, SAE l.1060–1075)", () => {
  // auras.ts periodicOf: the done part only (CalcPeriodicCritChance passes no victim), taken at the apply, for a DoT
  // that an ABILITY_PERIODIC_CRIT aura affects (Glyph of Living Bomb 63091, a sheet aura).
  assert.ok(view.sheet.auras.includes(63091), "Glyph of Living Bomb");
  const ticks = rows.map((r, i) => ({ r, i })).filter(({ r }) => r.event === "SPELL_PERIODIC_DAMAGE" && spellOf(r) === 55360 && r.source === view.player && r.dest === view.dummy);
  const crits = ticks.filter(({ r }) => damageOf(r).crit).length;
  const chances = ticks.map(({ i }) => critDoneChance(view.mageAt(view.appliedOf(i, 12.5)), spellInfo(55360)) / 100);
  assert.ok(z(crits, chances) < Z, `${crits} crits of ${ticks.length}, the engine's ${sum(chances).toFixed(1)}`);
});

test("partial resists: only the 0, 10 and 20 % steps, at the engine's weights for 80 against 83 (U l.2306–2385)", () => {
  const steps = [0, 0, 0];
  for (const r of rows) {
    if ((r.event !== "SPELL_DAMAGE" && r.event !== "SPELL_PERIODIC_DAMAGE") || r.source !== view.player || r.dest !== view.dummy) continue;
    const before = beforeResist(r), resisted = damageOf(r).resisted;
    // Below 100 points two steps can round to one value; the step would be a guess.
    if (before < 100) continue;
    const step = [0, 1, 2].find((k) => resisted === Math.trunc((before * k) / 10));
    assert.ok(step !== undefined, `resisted ${resisted} of ${before} is no step`);
    steps[step]!++;
  }
  // The dummy has no resistance (creature_template_resistance has no row for 31146).
  const table = resistTable(80, 83, 0), n = sum(steps);
  assert.ok(n > 3000);
  for (const k of [0, 1, 2]) assert.ok(z(steps[k]!, Array(n).fill(table[k]!)) < Z, `step ${k}: ${steps[k]} of ${n}, the engine's ${(table[k]! * n).toFixed(1)}`);
});

/**
 * Hot Streak through the engine's own code (scripts/mage.ts spell_mage_hot_streak, MAGE l.1263–1303, with its spell_proc
 * row -44445 through procs.ts): the replay (parity-view.ts Replay) feeds the engine's HIT procs every logged hit, miss and
 * tick of the player, its damage and crit, on a Paritymag whose only proc aura is Hot Streak. The engine's 48108 casts
 * must come exactly after the hits where the server's did: the server logs the proc's SPELL_CAST_SUCCESS for every
 * proc (a refresh of a 48108 still up too; its SPELL_AURA_APPLIED is not), right after the hit that made it.
 */
test("Hot Streak: the engine's script procs on exactly the logged hits where the server's did", () => {
  const replay = new Replay(view, [44448]);
  const casts = () => replay.world.events.filter((e) => e.e === "spell" && e.unit === replay.mage.id && e.spell === 48108).length;
  const engine: number[] = [];
  let seen = 0, previous = -1;
  replay.replay((_r, i) => {
    const now = casts();
    if (now > seen) { engine.push(...Array(now - seen).fill(previous)); seen = now; }
    previous = i;
  });
  // The server's: the last hit of the player before each proc.
  const server = rows.flatMap((r, i) => {
    if (r.event !== "SPELL_CAST_SUCCESS" || r.source !== view.player || spellOf(r) !== 48108) return [];
    let k = i;
    while (k >= 0 && !(rows[k]!.event === "SPELL_DAMAGE" && rows[k]!.source === view.player)) k--;
    return [k];
  });
  assert.ok(server.length >= 100, `${server.length} Hot Streaks`);
  assert.deepEqual(engine, server);
});

/**
 * Clearcasting through the engine's proc path (procs.ts: spell_proc -11213's filter, Aura::CalcProcChance with
 * SPELLMOD_CHANCE_OF_SUCCESS, the roll, Arcane Concentration's script): the replay feeds the engine the logged events
 * on a Paritymag whose only proc aura is Arcane Concentration, over 20 seeds. The server's procs (12536's
 * SPELL_CAST_SUCCESS, a refresh too) against the engine's mean, with the spread of the engine's own counts.
 */
test("Clearcasting: the server's procs against the engine's proc path over the same events", () => {
  const counts = Array.from({ length: 20 }, (_, k) => {
    const replay = new Replay(view, [12577], k + 1);
    replay.replay();
    return replay.world.events.filter((e) => e.e === "spell" && e.unit === replay.mage.id && e.spell === 12536).length;
  });
  const mean = sum(counts) / counts.length, variance = sum(counts.map((c) => (c - mean) ** 2)) / (counts.length - 1);
  const server = rows.filter((r) => r.event === "SPELL_CAST_SUCCESS" && r.source === view.player && spellOf(r) === 12536).length;
  assert.ok(mean > 50, `the engine's ${mean} procs`);
  // The difference of one server count and the engine's mean of 20: its variance is the count's times (1 + 1/20).
  assert.ok(Math.abs(server - mean) / Math.sqrt(variance * (1 + 1 / counts.length)) < Z, `${server} procs, the engine's ${mean.toFixed(1)} ± ${Math.sqrt(variance).toFixed(1)}`);
});

/**
 * The runner applies the partial resist (cast.ts hitTarget and damageTick: rollResist, then strike deals the rest):
 * a run of the engine's Fire Mage at the dummy, its damage events against the same steps and weights.
 */
test("the runner's damage: each resist a step of the full damage, at the engine's weights (U l.2378–2385)", () => {
  const { world, mage, dummy, systems } = lab(casts(42833), { seed: 3 });
  run(world, 1_800_000, systems);
  const steps = Array(11).fill(0) as number[];
  for (const e of eventsOf(world.events, "damage")) {
    if (e.source !== mage.id || e.unit !== dummy.id) continue;
    const full = e.amount + (e.resisted ?? 0);
    if (full < 100) continue;
    const step = [...steps.keys()].find((k) => (e.resisted ?? 0) === Math.trunc((full * k) / 10));
    assert.ok(step !== undefined, `resisted ${e.resisted} of ${full} is no step`);
    steps[step]!++;
  }
  const table = resistTable(80, 83, 0), n = sum(steps);
  assert.ok(n > 500, `${n} hits and ticks`);
  for (const k of steps.keys()) assert.ok(table[k] === 0 ? steps[k] === 0 : z(steps[k]!, Array(n).fill(table[k]!)) < Z, `step ${k}: ${steps[k]} of ${n}, the table's ${(table[k]! * n).toFixed(1)}`);
});

/**
 * Dislodged Foreign Object: Surging Power 71600 goes with Surge of Power 71601 (AuraEffect::CleanupTriggeredSpells,
 * SAE l.1346–1366, combat.ts removeAuraEntry), at 10 stacks after 20 s. The capture's removals against the engine's
 * replay of one proc. One removal of the capture came 0.67 s before its Surge ended, 2 s after the tool re-applied the
 * buffs with .aura (cs_misc.cpp l.651–675: Aura::TryRefreshStackOrCreate of the buff list only, which neither touches
 * 71601 nor unapplies an effect, so no CleanupTriggeredSpells): unexplained, and named here rather than passed over.
 */
test("Surging Power ends with Surge of Power, as the engine's replay (SAE l.1346–1366)", () => {
  const { world, mage, systems } = lab(() => null);
  castTriggered(world, mage, mage, 71601, 0);
  run(world, 21_000, systems);
  const engineOff = (spell: number) => eventsOf(world.events, "aura").find((e) => e.spell === spell && !e.on)!.t;
  const engine = { surge: engineOff(71601), gap: engineOff(71600) - engineOff(71601), stacks: Math.max(...eventsOf(world.events, "aura").filter((e) => e.spell === 71600).map((e) => e.stacks ?? 1)) };
  assert.deepEqual(engine, { surge: 20_000, gap: 0, stacks: 10 });
  const procs: { on: number; off?: number; spOff?: number; stacks: number }[] = [];
  for (const r of rows) {
    if (r.source !== view.player || r.dest !== view.player) continue;
    const spell = spellOf(r), last = procs[procs.length - 1];
    if (r.event === "SPELL_CAST_SUCCESS" && spell === 71601) procs.push({ on: r.t, stacks: 1 });
    else if (r.event === "SPELL_AURA_REMOVED" && spell === 71601) last!.off = r.t;
    else if (r.event === "SPELL_AURA_REMOVED" && spell === 71600) last!.spOff = r.t;
    else if (r.event === "SPELL_AURA_APPLIED_DOSE" && spell === 71600) last!.stacks = num(r.params[4]);
  }
  const ended = procs.filter((p) => p.off !== undefined && p.spOff !== undefined);
  assert.ok(ended.length >= 40, `${ended.length} Surges`);
  const early = ended.filter((p) => p.spOff! < p.off! - 0.005);
  assert.equal(early.length, 1, "the one early removal");
  assert.ok(Math.abs(early[0]!.off! - early[0]!.spOff! - 0.666) < 0.01);
  for (const p of ended.filter((x) => x !== early[0])) {
    // The client's clock: the two removals of one server update come within a few ms (packet order), the Surge lasts
    // the engine's 20 s give or take the server's update and the client's receipt.
    const gap = p.spOff! - p.off!;
    assert.ok(gap >= 0 && gap <= 0.005, `Surge at ${p.on}: Surging Power went ${(gap * 1000).toFixed(0)} ms after it`);
    assert.ok(Math.abs((p.off! - p.on) * 1000 - engine.surge) <= 50, `Surge at ${p.on} lasted ${((p.off! - p.on) * 1000).toFixed(0)} ms`);
    assert.equal(p.stacks, engine.stacks);
  }
});
