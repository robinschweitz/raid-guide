// S12b (docs/superpowers/plans/2026-12-07-frost-dk-s12b.md Task 10): the coarse statistics of the Frost Death Knight's capture
// (tests/fixtures/spells/parityfdk.json) against the engine's own chances at the view's state (tests/parity-fdk-view.ts). The owner's
// choice (the fixture's `wanted.choice`): statistics are a coarse check only. Each band is the observed count within 4.5 σ of the sum of
// the engine's Bernoulli chances (σ² = Σ p(1 − p)), as tests/engine-dk-parity-stats.test.ts. Exactness lives in engine-fdk-parity.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enchantProcOf, procOf, recordOf } from "../src/engine/spells/data.ts";
import { playerTable } from "../src/engine/spells/melee.ts";
import { ppmChance, ppmOfSpeed } from "../src/engine/spells/procs.ts";
import { getAttackTime } from "../src/engine/spells/swing.ts";
import { FDK, FDK_AURA, FDK_OH, FDK_PROC } from "../tools/parity-frostdk.ts";
import type { DamageD, GoD, SwingD } from "./parity-dk-view.ts";
import { FDK_VIEW as v } from "./parity-fdk-view.ts";

const BAND = 4.5;
const P = v.capture.packets, ME = v.player, UPDATE = v.capture.config.mapUpdateInterval;
const HITS = new Set(["normal", "crit", "glancing", "block"]);

function assertRate(what: string, observed: number, chances: readonly number[]): void {
  const n = chances.length;
  const mean = chances.reduce((a, p) => a + p, 0), sd = Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0));
  const lo = mean - BAND * sd, hi = mean + BAND * sd;
  const line = `${what}: ${observed} of n ${n}, the engine's ${mean.toFixed(1)} (${((100 * mean) / Math.max(n, 1)).toFixed(2)} %), band ${BAND} σ (σ ${sd.toFixed(2)}): ${Math.max(0, lo).toFixed(1)}–${hi.toFixed(1)}`;
  console.log(line);
  assert.ok(n > 0, `${what}: no trials`);
  assert.ok(observed >= lo - 1e-9 && observed <= hi + 1e-9, line);
}

const gos = P.flatMap((p, i) => (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === ME ? [{ i, d: p.d as GoD }] : []));
/** Whether a go of `spell` by the player follows packet i before the next melee log or strike log of his (its proc). */
function procAfter(i: number, spell: number): boolean {
  for (let j = i + 1; j < P.length && v.serverAt[j]! - v.serverAt[i]! <= UPDATE; j++) {
    const p = P[j]!;
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === ME) return false;
    if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === ME && (p.d as GoD).spell === spell) return true;
  }
  return false;
}
const swingHits = (hand: 0 | 1) => v.swings(hand).filter(({ d }) => HITS.has(d.outcome));

test("Killing Machine: PPM 5 per main-hand swing hit at the hasted main-hand speed (ppmChance of 51130)", () => {
  const km = v.dkAt(0).sheet!.auras.find((id) => procOf(id) && recordOf(id)?.name === "Killing Machine")!;
  const hits = swingHits(0);
  assertRate("Killing Machine per main-hand hit", hits.filter(({ i }) => procAfter(i, FDK_AURA.killingMachine)).length, hits.map(({ i }) => ppmChance(v.dkAt(i), km, null, 0) / 100));
});

test("Rime: 15 % per main-hand Obliterate hit (59057's chance)", () => {
  const obl = P.flatMap((p, i) => (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).caster === ME && (p.d as DamageD).spell === FDK.obliterate ? [i] : []));
  const fogs = gos.filter((g) => g.d.spell === FDK_AURA.freezingFog).length;
  assertRate("Rime per main-hand Obliterate hit", fogs, obl.map(() => procOf(59057)!.chance / 100));
});

test("Fallen Crusader: PPM 2 per off-hand hit (swings and off-hand strikes) at the off-hand speed (spell_enchant_proc_data 3368)", () => {
  const ppm = enchantProcOf(3368)!.ppm;
  const offStrikes = P.flatMap((p, i) => (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).caster === ME && Object.values(FDK_OH).includes((p.d as DamageD).spell as never) ? [i] : []));
  const trials = [...swingHits(1).map((s) => s.i), ...offStrikes];
  assertRate("Unholy Strength per off-hand hit", gos.filter((g) => g.d.spell === FDK_AURA.unholyStrength).length,
    trials.map((i) => { const dk = v.dkAt(i); return ppmOfSpeed(dk, recordOf(FDK_AURA.unholyStrength)!, getAttackTime(dk, 1), ppm) / 100; }));
});

test("Blood-Caked Blade: 30 % per swing hit of either hand", () => {
  const hits = [...swingHits(0), ...swingHits(1)];
  const chance = procOf(v.dkAt(0).sheet!.auras.find((id) => recordOf(id)?.name === "Blood-Caked Blade")!)!.chance;
  assertRate("Blood-Caked Blade per swing hit", gos.filter((g) => g.d.spell === FDK_PROC.bloodCaked).length, hits.map(() => chance / 100));
});

test("Deathbringer's Will: its chance per eligible hit outside the cooldown; the three buffs about a third each", () => {
  const cd = procOf(71519)!.cooldown, chance = procOf(71519)!.chance / 100;
  const buffs = gos.filter((g) => [FDK_AURA.dbwStrength, FDK_AURA.dbwCrit, FDK_AURA.dbwHaste].includes(g.d.spell as never));
  // Eligible (spell_proc 71519: procFlags 0x154, the melee swings and melee-class spells, spellTypeMask DAMAGE, hitMask 0: a hit or
  // crit): the swing hits and the strike logs of either hand and Blood-Caked Strike, at least the cooldown after the last proc. Before
  // a run's first proc the cooldown left from before the run is unknown: those hits are no trials.
  const STRIKE_LOGS: ReadonlySet<number> = new Set([...Object.values(FDK).filter((x) => x !== FDK.icyTouch && x !== FDK.howlingBlast && x !== FDK.pestilence && x !== FDK.unbreakableArmor), ...Object.values(FDK_OH), FDK_PROC.bloodCaked]);
  const hits = P.flatMap((p, i) => ((p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === ME && !v.dropped.includes(i) && HITS.has((p.d as SwingD).outcome))
    || (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).caster === ME && STRIKE_LOGS.has((p.d as DamageD).spell)) ? [i] : []));
  let last: number | undefined;
  let lastRun = -1;
  const trials: number[] = [];
  let k = 0;
  for (const i of hits) {
    const run = P[i]!.run ?? 0;
    if (run !== lastRun) { last = undefined; lastRun = run; }
    while (k < buffs.length && buffs[k]!.i < i) { if ((P[buffs[k]!.i]!.run ?? 0) === run) last = buffs[k]!.d.time; k++; }
    if (last !== undefined && v.serverAt[i]! - last >= cd) trials.push(chance);
  }
  console.log(`DBW: ${buffs.length} procs; by buff ${JSON.stringify([71484, 71491, 71492].map((s) => buffs.filter((g) => g.d.spell === s).length))} (a third each: no band at n ${buffs.length})`);
  // The procs counted: those after a run's first (each run's first starts its count).
  const runs = new Set(buffs.map((g) => P[g.i]!.run ?? 0)).size;
  assertRate("Deathbringer's Will per eligible hit after the cooldown (coarse: receive times around the gos)", buffs.length - runs, trials);
});

for (const hand of [0, 1] as const) {
  test(`dual-wield miss of the ${hand ? "off" : "main"} hand against playerTable's miss (+19, U l.14960–14963)`, () => {
    const swings = v.swings(hand);
    assertRate(`hand ${hand} misses`, swings.filter(({ d }) => d.outcome === "miss").length, swings.map(({ i, d }) => playerTable(v.world, v.dkAt(i), v.targetAt(d.target, i), hand).miss / 10000));
    assert.ok(swings.length >= 400, `${swings.length}`);
  });
}
