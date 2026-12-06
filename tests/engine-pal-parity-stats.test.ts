// The coarse statistics of the Protection Paladin (stage S6b, docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md Task 13): the rates
// of the AzerothCore reference server's rolls in the captures (tests/fixtures/spells/paritypal-*.json) against the engine's own chances,
// read through the engine's code for the state the log shows at that roll (tests/parity-paladin-view.ts).
//
// S2b's method and the owner's rule: each assertion is a binomial band, the observed count within BAND = 4.5 standard deviations of the
// sum of the engine's Bernoulli chances. Known limits: a few hundred swings per capture; a 4.5 σ band sees only gross errors (a wrong
// table, a missing block, a rate off by a factor), not a bias of a point. Exactness lives in tests/engine-pal-parity.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { creatureTable, meleeOutcome, playerTable, type MeleeOutcome, type MeleeTable } from "../src/engine/spells/melee.ts";
import { load, PalView, PRAYER_OF_MENDING_JUMP, tolOf, type GoD, type SwingD } from "./parity-paladin-view.ts";
import { rollHit } from "../src/engine/spells/cast.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import type { HitResult } from "../src/engine/spells/melee.ts";
import { isPositiveSpell, ppmChance } from "../src/engine/spells/procs.ts";
import type { Rng } from "../src/engine/rng.ts";
import { scripted } from "./scripted-rng.ts";
import type { PalFixture } from "../tools/parity-paladin.ts";
import { AURA } from "../tools/parity-paladin.ts";

const BAND = 4.5;
function assertRate(what: string, observed: number, chances: readonly number[]): string {
  const n = chances.length;
  const mean = chances.reduce((a, p) => a + p, 0), sd = Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0));
  const lo = mean - BAND * sd, hi = mean + BAND * sd;
  const line = `${what}: ${observed} of n ${n}, the engine's ${mean.toFixed(1)} (${((100 * mean) / Math.max(n, 1)).toFixed(2)} %), band ${BAND} σ: ${Math.max(0, lo).toFixed(1)}–${hi.toFixed(1)}`;
  assert.ok(n > 0, `${what}: no trials`);
  assert.ok(observed >= lo - 1e-9 && observed <= hi + 1e-9, line);
  return line;
}
function sharesOf(table: MeleeTable): Record<MeleeOutcome, number> {
  const out: Record<MeleeOutcome, number> = { miss: 0, dodge: 0, parry: 0, block: 0, glancing: 0, crushing: 0, crit: 0, normal: 0 };
  for (let r = 0; r <= 10000; r++) out[meleeOutcome(r, table)]++;
  for (const k of Object.keys(out) as MeleeOutcome[]) out[k] /= 10001;
  return out;
}

interface Case { name: string; capture: PalFixture; view: PalView }
const CASES: Case[] = ["dummy", "npc", "undead"].flatMap((name) => { const capture = load(`paritypal-${name}.json`); return capture ? [{ name, capture, view: new PalView(capture) }] : []; });

/** The `.damage` swings the tool sent (CM l.3266–3267) are not white swings. */
const isCommand = (c: Case, i: number, d: SwingD) => c.capture.damages.some((x) => x.unit === d.target && x.amount === d.damage && x.run === c.view.runOf(i) && Math.abs(x.serverAt - c.view.serverAt[i]!) < 1500);
const swingsOf = (c: Case) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === c.capture.player && !isCommand(c, i, p.d as SwingD) ? [{ i, d: p.d as SwingD }] : []));
const takenOf = (c: Case) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).target === c.capture.player ? [{ i, d: p.d as SwingD }] : []));

for (const c of CASES) {
  test(`${c.name}: Paritypal's white swings: each outcome's rate against the engine's table (U l.1684–2022)`, () => {
    const swings = swingsOf(c);
    const lines: string[] = [];
    const shares = swings.map(({ i, d }) => sharesOf(playerTable(c.view.world, c.view.palAt(i), c.view.targetAt(d.target, i), 0)));
    for (const o of ["miss", "dodge", "parry", "glancing", "crit"] as MeleeOutcome[]) {
      const observed = swings.filter(({ d }) => d.outcome === o).length;
      const chances = shares.map((s) => s[o]);
      if (chances.every((p) => p === 0) && observed === 0) continue;
      lines.push(assertRate(`${c.name} swing ${o}`, observed, chances));
    }
    console.log(lines.join("\n"));
  });
}

for (const c of CASES.filter((x) => x.name === "npc" || x.name === "undead")) {
  test(`${c.name}: the NPC's swings at Paritypal: block with and without Holy Shield, dodge, parry (the creature table, U l.1684–2022)`, () => {
    const swings = takenOf(c);
    const lines: string[] = [];
    const rows = swings.map(({ i, d }) => ({ d, s: sharesOf(creatureTable(c.view.world, c.view.targetAt(d.attacker, i), c.view.palAt(i), 0)), shield: c.view.palAt(i).auras.some((a) => a.spell === AURA.holyShield) }));
    for (const o of ["dodge", "parry", "miss", "crit", "crushing"] as MeleeOutcome[]) {
      const observed = rows.filter((r) => r.d.outcome === o).length;
      const chances = rows.map((r) => r.s[o]);
      if (chances.every((p) => p === 0) && observed === 0) continue;
      lines.push(assertRate(`${c.name} NPC ${o}`, observed, chances));
    }
    for (const shield of [true, false]) {
      const part = rows.filter((r) => r.shield === shield);
      if (part.length === 0) continue;
      lines.push(assertRate(`${c.name} NPC block ${shield ? "with" : "without"} Holy Shield`, part.filter((r) => r.d.outcome === "block" || r.d.blocked > 0).length, part.map((r) => r.s.block)));
    }
    console.log(lines.join("\n"));
  });
}

/**
 * The engine's share of each result of a call that draws one roll (urand(0, 10000) or a roll_chance) and no other, the draw scanned
 * by bisection over `steps` points: each result's band in `order` never falls as the draw rises (S2b's bandShares, the DK stats test).
 */
function bandShares<T>(fn: (rng: Rng) => T, order: readonly T[], steps = 10001): Map<T, number> {
  const rank = (k: number): number => {
    const r = fn(scripted([(k + 0.5) / steps]));
    const x = order.indexOf(r);
    if (x < 0) throw new Error(`a result ${String(r)} outside ${order.join(", ")}`);
    return x;
  };
  const out = new Map<T, number>();
  let prev = 0;
  for (let j = 0; j < order.length; j++) {
    let lo = prev, hi = steps;
    while (lo < hi) { const m = (lo + hi) >> 1; if (rank(m) > j) hi = m; else lo = m + 1; }
    out.set(order[j]!, (lo - prev) / steps);
    prev = lo;
  }
  return out;
}
/** rollHit's results in the order of its running sum (O l.3750–3835, U l.3382–3445). A call that draws nothing gives one result. */
const HIT_ORDER: readonly HitResult[] = ["immune", "miss", "dodge", "parry", "hit"];
/** SpellMissInfo (SharedDefines.h): MISS 1, DODGE 3, PARRY 4, IMMUNE 7 (the go's miss list, S l.5224–5236). */
const MISS_INFO: Record<number, HitResult> = { 1: "miss", 3: "dodge", 4: "parry", 7: "immune" };
/** SPELL_MISS_EVADE (SharedDefines.h). */
const MISS_EVADE = 6;

for (const c of CASES) {
  test(`${c.name}: each target roll of Paritypal's spells at the capture's units, triggered ones too (Holy Vengeance 31803, Vindication 26017), against the engine's rollHit (O l.3750–3835)`, () => {
    const { capture, view } = c;
    const units = new Set(capture.units.filter((u) => u.role !== "friend").map((u) => u.guid));
    const rolls: { spell: number; result: HitResult; shares: Map<HitResult, number> }[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player || PRAYER_OF_MENDING_JUMP.has((p.d as GoD).spell)) continue;
      const go = p.d as GoD, spell = spellInfo(go.spell);
      if (isPositiveSpell(spell)) continue;
      const results = [...go.hits.filter((g) => units.has(g)).map((g) => [g, "hit"] as const),
        // SPELL_MISS_EVADE 6 (a Reaver walking home in the undead capture) is no roll: SpellHitResult returns it before any roll
        // (Object.cpp l.3784–3789).
        ...go.misses.filter((m) => units.has(m.guid) && m.reason !== MISS_EVADE).map((m) => {
          const r = MISS_INFO[m.reason];
          if (!r) throw new Error(`packet ${i}: spell ${go.spell}'s miss reason ${m.reason} is not built`);
          return [m.guid, r] as const;
        })];
      const pal = view.palAt(i);
      for (const [guid, result] of results) {
        const target = view.targetAt(guid, i);
        const shares = bandShares((rng) => rollHit(view.world, rng, pal, target, spell, { spell: spell.id, applied: [] }), HIT_ORDER);
        rolls.push({ spell: go.spell, result, shares });
      }
    }
    const bySpell = [...new Set(rolls.map((r) => r.spell))].map((id) => {
      const of = rolls.filter((r) => r.spell === id);
      return `${id} ×${of.length} (${of.filter((r) => r.result !== "hit").length} not hit)`;
    }).join(", ");
    console.log(`${c.name} target rolls: ${rolls.length}: ${bySpell}`);
    const lines: string[] = [];
    for (const o of ["miss", "dodge", "parry", "immune"] as HitResult[]) {
      const observed = rolls.filter((r) => r.result === o).length, chances = rolls.map((r) => r.shares.get(o) ?? 0);
      if (observed === 0 && chances.every((x) => x === 0)) continue;
      lines.push(assertRate(`${c.name} spells ${o}`, observed, chances));
    }
    // Holy Vengeance 31803 alone: its parries and misses are its own rolls (a triggered melee-class aura, HandleApplyDoT PAL l.1946–1960).
    const hv = rolls.filter((r) => r.spell === AURA.holyVengeance);
    for (const o of ["miss", "parry"] as HitResult[]) lines.push(assertRate(`${c.name} Holy Vengeance ${o}`, hv.filter((r) => r.result === o).length, hv.map((r) => r.shares.get(o) ?? 0)));
    console.log(lines.join("\n"));
  });
}

/**
 * Vindication 26016's proc (spell_proc: PPM 3, DONE melee and ranged auto attacks and spells of the melee, ranged, NONE-negative and
 * magic-negative classes, type DAMAGE, phase HIT): 26017 at the target. The candidates counted are his landed white swings and the
 * hits of his own (not triggered) damage spells at the capture's units; the chance the engine's ppmChance (U l.10279–10300). A
 * triggered hit (the seal's 42463, Judgement of Vengeance 31804, 67485) is not a candidate (no PROC_ATTR_TRIGGERED_CAN_PROC), and
 * Hand of Reckoning's 26017 is its precast aura (S l.9186–9200), with no go of its own.
 */
for (const c of CASES) {
  test(`${c.name}: Vindication's 26017 gos against the engine's PPM 3 chance on each candidate hit (U l.10279–10300)`, () => {
    const { capture, view } = c;
    const units = new Set(capture.units.filter((u) => u.role !== "friend").map((u) => u.guid));
    const chances: number[] = [];
    const OWN_DAMAGE = new Set([61411, 53595, 48827, 48801, 48817, 48806]);
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_ATTACKERSTATEUPDATE") {
        const d = p.d as SwingD;
        if (d.attacker !== capture.player || !units.has(d.target) || !["normal", "crit", "glancing", "block"].includes(d.outcome)) continue;
        chances.push(Math.min(100, ppmChance(view.palAt(i), 26016, null)) / 100);
      }
      if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && OWN_DAMAGE.has((p.d as GoD).spell)) {
        const go = p.d as GoD, spell = spellInfo(go.spell);
        for (const g of go.hits) if (units.has(g)) chances.push(Math.min(100, ppmChance(view.palAt(i), 26016, spell)) / 100);
      }
    }
    const observed = capture.packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && (p.d as GoD).spell === 26017)
      .reduce((n, p) => n + (p.d as GoD).hits.filter((g) => units.has(g)).length + (p.d as GoD).misses.filter((m) => units.has(m.guid)).length, 0);
    console.log(assertRate(`${c.name} Vindication`, observed, chances));
  });
}

/**
 * Task 13's proc rates. Judgement of Wisdom's 20186 on a unit (spell_proc 20186: PPM 15, SpellTypeMask DAMAGE; the DBC's procFlags: taken
 * melee, ranged and negative magic hits): each of his landed white swings and his own damage spells' hits at a unit holding his 20186,
 * at the engine's ppmChance from his weapon (U l.10279–10300); observed, the 20268 energizes on him. The Libram's 67365 (spell_proc:
 * Holy Vengeance's family mask, phase HIT, cooldown 8 s; the DBC's 70 %): each Holy Vengeance tick of his while no 67371 went in the 8 s
 * before; observed, the 67371 gos. Redoubt's 20135 (no spell_proc row: the DBC's 10 % on taken melee and ranged hits, the default hit
 * mask NORMAL and CRITICAL, so not a full block, a miss, dodge or parry): each such NPC swing at him; observed, the 20132 applications
 * (five charges, the full duration).
 */
for (const c of CASES) {
  const units = new Set(c.capture.units.filter((u) => u.role !== "friend").map((u) => u.guid));
  const OWN_DAMAGE = new Set([61411, 53595, 48827, 48801, 48817, 48806]);
  // The undead capture judges nothing (its plan is Exorcism, Hammer of Wrath and Holy Wrath at the Reavers): no unit holds his 20186.
  if (c.name !== "undead") test(`${c.name}: Judgement of Wisdom's 20268 against the engine's PPM 15 on each of his hits at a unit holding his 20186`, () => {
    const { capture, view } = c;
    const chances: number[] = [];
    const holds = (g: string, i: number) => view.knows(g, AURA.judgementOfWisdom, i) && view.aurasAt(g, i).some((a) => a.spell === AURA.judgementOfWisdom);
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_ATTACKERSTATEUPDATE") {
        const d = p.d as SwingD;
        if (d.attacker !== capture.player || !units.has(d.target) || !["normal", "crit", "glancing", "block"].includes(d.outcome) || isCommand(c, i, d) || !holds(d.target, i)) continue;
        chances.push(Math.min(100, ppmChance(view.palAt(i), AURA.judgementOfWisdom, null)) / 100);
      }
      if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && OWN_DAMAGE.has((p.d as GoD).spell)) {
        const go = p.d as GoD, spell = spellInfo(go.spell);
        for (const g of go.hits) if (units.has(g) && holds(g, i)) chances.push(Math.min(100, ppmChance(view.palAt(i), AURA.judgementOfWisdom, spell)) / 100);
      }
    }
    const observed = capture.packets.filter((p) => p.opcode === "SMSG_SPELLENERGIZELOG" && (p.d as { spell: number }).spell === 20268 && (p.d as { target: string }).target === capture.player).length;
    console.log(assertRate(`${c.name} Judgement of Wisdom`, observed, chances));
  });
  test(`${c.name}: the Libram's 67371 against 70 % on each Holy Vengeance tick of his off its 8 s cooldown`, () => {
    const { capture, view } = c;
    const gos = capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && (p.d as GoD).spell === AURA.libram ? [i] : []));
    const chances: number[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_PERIODICAURALOG") continue;
      const d = p.d as { caster: string; spell: number; target: string; entry: { kind: string } };
      if (d.caster !== capture.player || d.spell !== AURA.holyVengeance || d.entry.kind !== "damage") continue;
      const tol = tolOf(capture, p.run);
      const last = gos.filter((j) => j < i && view.runOf(j) === view.runOf(i)).at(-1);
      // A tick within the tolerance of the cooldown's end may fall on either side; the first ticks of a run do not know the last proc.
      if (last !== undefined && view.serverAt[i]! - view.serverAt[last]! < 8000 + tol) continue;
      if (last === undefined && view.serverAt[i]! - view.serverAt[capture.packets.findIndex((q) => q.run === p.run)]! < 8000) continue;
      chances.push(0.7);
    }
    const counted = new Set<number>();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_PERIODICAURALOG") continue;
      const d = p.d as { caster: string; spell: number; entry: { kind: string } };
      if (d.caster !== capture.player || d.spell !== AURA.holyVengeance || d.entry.kind !== "damage") continue;
      const g = gos.find((j) => j > i && view.serverAt[j]! - view.serverAt[i]! <= tolOf(capture, p.run) && !counted.has(j));
      if (g !== undefined) counted.add(g);
    }
    console.log(assertRate(`${c.name} Libram`, counted.size, chances));
  });
  if (c.name !== "npc") continue;
  test(`${c.name}: Redoubt's 20132 against 10 % on each NPC hit at him (not a full block, a miss, dodge or parry)`, () => {
    const { capture } = c;
    const chances: number[] = [];
    const chance = recordOf(20135)!.procChance / 100;
    for (const { i, d } of takenOf(c)) {
      if (!units.has(d.attacker) || isCommand(c, i, d) || ["miss", "dodge", "parry"].includes(d.outcome) || d.damage + d.absorbed <= 0) continue;
      chances.push(chance);
    }
    const observed = capture.packets.filter((p) => p.opcode === "SMSG_AURA_UPDATE" && (p.d as { unit: string }).unit === capture.player
      && (p.d as { auras: { spell: number; stacks?: number; duration?: number; maxDuration?: number }[] }).auras.some((a) => a.spell === AURA.redoubt && a.stacks === 5 && (a.maxDuration ?? 0) - (a.duration ?? 0) <= 100)).length;
    console.log(assertRate(`${c.name} Redoubt`, observed, chances));
  });
}
