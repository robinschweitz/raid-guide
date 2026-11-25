// The statistical comparisons of the Blood DK (stage S2b, docs/superpowers/plans/2026-11-24-blood-dk-s2b.md Task 13): the
// rates of the AzerothCore reference server's rolls in the two captures (tests/fixtures/spells/valdris-dummy.json,
// valdris-npc.json) against the engine's own chances, each read through the engine's code for the state the log shows at that
// roll (tests/parity-dk-view.ts DkView: Valdris's sheet and his and the targets' auras of that moment).
//
// The owner's choice (23–24 Nov 2026, the fixtures' `wanted.choice`): the statistics are only a coarse check against gross
// errors (a wrong attack table, glancing missing, two rolls instead of one, a rate off by a factor), on the counts the captures
// have, with no target n. Each assertion is a wide binomial band: the observed count within BAND standard deviations of the sum
// of the engine's Bernoulli chances (4.5 σ: about 1 in 150 000 two-sided for a correct rule), its n and band in its message.
// Exactness lives in tests/engine-dk-parity.test.ts (each roll's value, the procs of 100 %: Rune Strike's window after a dodge
// or parry, Blade Barrier, Death Rune Mastery).
//
// Known limits (also for the night report): at these n the bands are wide. The dummy's white swings (n 322): its parry (about
// 9 %) has σ 1.6 points, so the band is ±7 points; its glancing (about 24 %) ±11 points. The NPC's swings at Valdris (n 321):
// dodge (about 24 %) ±11 points, parry (about 18 %) ±10 points. A wrong table (glancing, block or parry missing, a band of
// another size), a second roll for the crit, or a factor of 2 on a rate of 5 % or more shows; a bias of a point or two does not.
// Small rates (a miss of 1–2 %, the NPC's crit) only fail at a factor of several.
//
// The NPC 32854 (Unkillable Test Dummy 83 Warrior) is a dummy-module unit in the view (its head): creature data of the Heroic
// Training Dummy (world boss, mechanical). Valdris's table at the NPC reads both (dodge 5.85 for a world boss, else 5; parry
// 13.4 for a world boss, 5 for a humanoid: melee.ts dodgeOf, parryOf). So the NPC's own data are set for those calls
// (withNpcData): creature_template 32854 (.pb-build/data/sql/base/db_world/creature_template.sql l.26409): rank 0, type 7
// (humanoid), type_flags 0 (no CREATURE_TYPE_FLAG_BOSS_MOB), flags_extra 0; its level 83 is its own.
// What the comparisons show (none outside its band): the NPC's dodges of Valdris 94 against the engine's 77.4 (z 2.2) and
// Valdris's strikes parried by the dummies 12 against 22.5 (z −2.3), both to be watched in a larger capture. With the view's
// dummy data at the NPC, Valdris's white swings there fail (parry 1 of 220 against about 21): the band sees a wrong table.
// Parry haste (U l.2044–2075, melee.ts parryHaste since S2c1 Task 4) changes swing times, not the outcome rates compared here.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Unit } from "../src/engine/types.ts";
import type { CreatureCombat } from "../src/engine/boss.ts";
import { creatureTable, isSpellBlocked, meleeOutcome, meleeSpellCritChance, meleeSpellHit, playerTable, type MeleeOutcome, type MeleeTable } from "../src/engine/spells/melee.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { calcValue } from "../src/engine/spells/damage.ts";
import { pctOf } from "../src/engine/spells/scripts/common.ts";
import { creatureCombatOf, DMG_CLASS, recordOf, spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import type { CastContext } from "../src/engine/spells/mods.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { scripted } from "./scripted-rng.ts";
import type { Rng } from "../src/engine/rng.ts";
import { AURA, DK_KIT, NPC_ENTRY, type DkFixture } from "../tools/parity-dk.ts";
import { DkView, DUMMY, NPC, type DamageD, type GoD, type SwingD } from "./parity-dk-view.ts";

/** The band's width in standard deviations (the head). */
const BAND = 4.5;

/**
 * The observed count of a rate against the sum of the engine's chances: within BAND σ of their sum (σ² = Σ p(1 − p)). With
 * every chance 0 or 1 the count must be the sum exactly. The message names n, the observed and the engine's count and the band.
 */
function assertRate(what: string, observed: number, chances: readonly number[]): string {
  const n = chances.length;
  const mean = chances.reduce((a, p) => a + p, 0), sd = Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0));
  const lo = mean - BAND * sd, hi = mean + BAND * sd;
  const line = `${what}: ${observed} of n ${n}, the engine's ${mean.toFixed(1)} (${((100 * mean) / Math.max(n, 1)).toFixed(2)} %), band ${BAND} σ (σ ${sd.toFixed(2)}): ${Math.max(0, lo).toFixed(1)}–${hi.toFixed(1)}`;
  assert.ok(n > 0, `${what}: no trials`);
  assert.ok(observed >= lo - 1e-9 && observed <= hi + 1e-9, line);
  return line;
}

/** The engine's share of each outcome of a one-roll table: urand(0, 10000) (U l.3031) through meleeOutcome, each roll once. */
function sharesOf(table: MeleeTable): Record<MeleeOutcome, number> {
  const out: Record<MeleeOutcome, number> = { miss: 0, dodge: 0, parry: 0, block: 0, glancing: 0, crushing: 0, crit: 0, normal: 0 };
  for (let r = 0; r <= 10000; r++) out[meleeOutcome(r, table)]++;
  for (const k of Object.keys(out) as MeleeOutcome[]) out[k] /= 10001;
  return out;
}

/**
 * The engine's share of each result of a call that draws one roll (urand(0, 10000) or a roll_chance) and no other, with the
 * draw scanned at `steps` points (tests/scripted-rng.ts shareOf; a second draw spends the script: an error). Each of these
 * calls compares its one roll with a running sum of chances (meleeSpellHit's miss, dodge, parry; rollChance), so its result's
 * place in `order` never falls as the draw rises: each band's end is found by bisection, not by calling it at every point.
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
    if (lo > prev && rank(prev) !== j) throw new Error(`the results do not follow ${order.join(", ")} as the draw rises`);
    out.set(order[j]!, (lo - prev) / steps);
    prev = lo;
  }
  return out;
}

const OUTCOMES: readonly MeleeOutcome[] = ["miss", "dodge", "parry", "block", "glancing", "crushing", "crit", "normal"];

/** The NPC 32854's creature data (the head): creature_template.sql l.26409. Its armour and radius stay the view's (not read by a chance). */
const NPC_DATA = (base: CreatureCombat): CreatureCombat => ({ ...base, worldBoss: false, type: 7, flagsExtra: 0 });

/**
 * `fn` with the view's NPC unit given 32854's creature data (the head): the dummy module's unit kind carries it for the call,
 * restored after. Only in the NPC capture, whose one unit is 32854.
 */
function withNpcData<T>(capture: DkFixture, fn: () => T): T {
  if (capture.units.some((u) => u.entry !== NPC_ENTRY)) return fn();
  const def = dummyModule.units["boss"]! as { creature?: CreatureCombat };
  // The dummy's own data is its entry's export (S2c1 Task 1): the override is set for the call and removed after.
  const keep = def.creature;
  def.creature = NPC_DATA(keep ?? creatureCombatOf(dummyModule.units["boss"]!.entry, 0));
  try { return fn(); } finally { if (keep) def.creature = keep; else delete def.creature; }
}

/**
 * Precognition 71229 (the relic 71228's proc: MOD_RATING +44 of CR_DODGE, 15 s), which Valdris holds at some NPC swings: the
 * engine's creature table folds it into his sheet (spells/avoidance.ts avoidanceSheet: the rating with its diminishing return,
 * as the Player's UpdateDodgePercentage, SS l.799–837). The test passes the view's Valdris as he is and counts those swings.
 */
const PRECOGNITION = 71229;
function victimAt(view: DkView, i: number): Unit {
  const dk = view.dkAt(i);
  if (dk.auras.some((a) => a.spell === PRECOGNITION)) folded++;
  return dk;
}
let folded = 0;

interface Case { name: string; capture: DkFixture; view: DkView }
const CASES: Case[] = [{ name: "dummy", capture: DUMMY, view: new DkView(DUMMY) }, { name: "npc", capture: NPC, view: new DkView(NPC) }];

/** Valdris's white swings at the capture's units (SMSG_ATTACKERSTATEUPDATE, U l.6700–6785). */
const swingsOf = (c: Case) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === c.capture.player ? [{ i, d: p.d as SwingD }] : []));
/** The NPC's white swings at Valdris. */
const takenOf = (c: Case) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).target === c.capture.player ? [{ i, d: p.d as SwingD }] : []));

/** A swing outcome of the decoder as the table's (the decoder's names are MeleeHitOutcome's, Unit.h; Task 4). */
function outcomeOf(d: SwingD, i: number): MeleeOutcome {
  if ((OUTCOMES as readonly string[]).includes(d.outcome)) return d.outcome as MeleeOutcome;
  throw new Error(`packet ${i}: a swing's ${d.outcome} is no outcome of the one-roll table`);
}

/** Each outcome's observed count against the summed shares of the tables, one assertion per outcome. */
function assertTable(what: string, observed: MeleeOutcome[], shares: Record<MeleeOutcome, number>[]): void {
  const lines = OUTCOMES.map((o) => assertRate(`${what} ${o}`, observed.filter((x) => x === o).length, shares.map((s) => s[o])));
  console.log(lines.join("\n"));
}

for (const c of CASES) {
  test(`${c.name}: Valdris's white swings, each outcome against the engine's one-roll table at that swing (playerTable, U l.2990–3189)`, () => {
    const { view } = c;
    const swings = swingsOf(c);
    const observed = swings.map(({ i, d }) => outcomeOf(d, i));
    const shares = swings.map(({ i, d }) => withNpcData(c.capture, () => sharesOf(playerTable(view.world, view.dkAt(i), view.targetAt(d.target, i), 0))));
    assert.ok(swings.length >= 200, `${swings.length} swings`);
    assertTable(`${c.name} white swings`, observed, shares);
  });
}

/** meleeSpellHit's results in the order of its running sum (U l.3382–3445). */
const HIT_ORDER = ["miss", "dodge", "parry", "hit"] as const;

/** SpellMissInfo (SharedDefines.h): MISS 1, DODGE 3, PARRY 4 (the go's miss list, S l.5224–5236). */
const MISS_INFO: Record<number, "miss" | "dodge" | "parry"> = { 1: "miss", 3: "dodge", 4: "parry" };

/** The player's melee strikes at the capture's units: each target of each go (its own roll, S l.2591 on), at the go's state. */
function strikesOf(c: Case): { i: number; spell: SpellInfo; target: string; result: "hit" | "miss" | "dodge" | "parry" }[] {
  const units = new Set(c.capture.units.map((u) => u.guid));
  return c.capture.packets.flatMap((p, i) => {
    if (p.opcode !== "SMSG_SPELL_GO") return [];
    const go = p.d as GoD;
    if (go.caster !== c.capture.player || !DK_KIT.has(go.spell)) return [];
    const spell = spellInfo(go.spell);
    if (spell.cast.dmgClass !== DMG_CLASS.MELEE || isPositiveSpell(spell)) return [];
    const hits = go.hits.filter((g) => units.has(g)).map((target) => ({ i, spell, target, result: "hit" as const }));
    const misses = go.misses.filter((m) => units.has(m.guid)).map((m) => {
      const result = MISS_INFO[m.reason];
      if (!result) throw new Error(`packet ${i}: spell ${go.spell}'s miss reason ${m.reason} is not a melee spell's miss, dodge or parry`);
      return { i, spell, target: m.guid, result };
    });
    return [...hits, ...misses];
  });
}

/** The damage log of a strike's hit on `target` after its go at packet i, up to the next go of the spell. */
function damageAfter(c: Case, i: number, spell: number, target: string): DamageD | undefined {
  const packets = c.capture.packets;
  for (let j = i + 1; j < packets.length; j++) {
    const q = packets[j]!;
    if (q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).spell === spell && (q.d as GoD).caster === c.capture.player) return undefined;
    if (q.opcode !== "SMSG_SPELLNONMELEEDAMAGELOG") continue;
    const d = q.d as DamageD;
    if (d.spell === spell && d.caster === c.capture.player && d.target === target) return d;
  }
  return undefined;
}

const ctxOf = (spell: SpellInfo): CastContext => ({ spell: spell.id, applied: [] });

for (const c of CASES) {
  test(`${c.name}: Valdris's strikes, the miss, dodge and parry of each target against the engine's one roll (meleeSpellHit, U l.3359–3528)`, () => {
    const { view } = c;
    const strikes = strikesOf(c);
    const chances = { miss: [] as number[], dodge: [] as number[], parry: [] as number[] };
    for (const s of strikes) {
      const dk = view.dkAt(s.i), target = view.targetAt(s.target, s.i);
      const shares = withNpcData(c.capture, () => bandShares((rng) => meleeSpellHit(view.world, rng, dk, target, s.spell, ctxOf(s.spell)), HIT_ORDER));
      for (const o of ["miss", "dodge", "parry"] as const) chances[o].push(shares.get(o) ?? 0);
    }
    const bySpell = [...new Set(strikes.map((s) => s.spell.id))].map((id) => `${id} ×${strikes.filter((s) => s.spell.id === id).length}`).join(", ");
    console.log(`${c.name} strikes: ${strikes.length} target rolls (${bySpell})`);
    assert.ok(strikes.length >= 150, `${strikes.length} strike rolls`);
    for (const o of ["miss", "dodge", "parry"] as const) console.log(assertRate(`${c.name} strikes ${o}`, strikes.filter((s) => s.result === o).length, chances[o]));
  });

  test(`${c.name}: Valdris's strikes that hit, their crit (its own roll, S l.8758–8760) and their block (isSpellBlocked, U l.3305–3329) against the engine's chances`, () => {
    const { view } = c;
    const hits = strikesOf(c).filter((s) => s.result === "hit");
    const crit: number[] = [], block: number[] = [];
    let crits = 0, blocks = 0;
    for (const s of hits) {
      const d = damageAfter(c, s.i, s.spell.id, s.target);
      assert.ok(d, `packet ${s.i}: spell ${s.spell.id}'s hit on ${s.target} has no damage log`);
      const dk = view.dkAt(s.i), target = view.targetAt(s.target, s.i);
      crit.push(withNpcData(c.capture, () => Math.min(100, Math.max(0, meleeSpellCritChance(view.world, dk, target, s.spell, ctxOf(s.spell)))) / 100));
      block.push(withNpcData(c.capture, () => bandShares((rng) => isSpellBlocked(view.world, rng, dk, target, s.spell), [true, false]).get(true)!));
      if (d.crit) crits++;
      if (d.blocked > 0) blocks++;
    }
    console.log(assertRate(`${c.name} strikes crit`, crits, crit));
    console.log(assertRate(`${c.name} strikes block`, blocks, block));
  });
}

test("npc: the NPC's white swings at Valdris, each outcome against the engine's creature table at that swing (creatureTable, U l.2990–3189)", () => {
  const c = CASES[1]!, { view } = c;
  const swings = takenOf(c);
  const observed = swings.map(({ i, d }) => outcomeOf(d, i));
  const shares = swings.map(({ i, d }) => withNpcData(c.capture, () => sharesOf(creatureTable(view.world, view.targetAt(d.attacker, i), victimAt(view, i), 0))));
  const bySegment = [...new Set(swings.map(({ i }) => view.segmentOf(i)?.kind ?? "none"))].map((k) => `${k} ×${swings.filter(({ i }) => (view.segmentOf(i)?.kind ?? "none") === k).length}`).join(", ");
  console.log(`npc swings at Valdris: ${swings.length} (${bySegment}); ${folded} with Precognition 71229 folded into the sheet`);
  assert.equal(swings.length, c.capture.counts.npcSwings);
  assertTable("npc swings at Valdris", observed, shares);
});

test("npc: Spell Deflection's rate: each NPC spell hit at Valdris in the deflect segment against the engine's chance through absorbDamage (DK l.2308–2344)", () => {
  const c = CASES[1]!, { view } = c;
  const pct = calcValue(view.dkAt(0), { ...recordOf(AURA.spellDeflection)!, id: AURA.spellDeflection }, 0, { s: 1 });
  const hits = c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).target === c.capture.player && view.segmentOf(i)?.kind === "deflect" ? [{ i, d: p.d as DamageD }] : []));
  const chances: number[] = [];
  let deflected = 0;
  for (const { i, d } of hits) {
    const damage = d.damage + d.absorbed;
    // Deflected: the logged absorb holds Spell Deflection's share (Will of the Necropolis's 15 % alone stays below it; tests/parity-dk-view.ts #spellTaken).
    if (d.absorbed >= pctOf(damage, pct)) deflected++;
    // The engine's chance: absorbDamage at full health (no Will of the Necropolis), Spell Deflection's roll scanned.
    const npc = view.targetAt(d.caster, i);
    chances.push(bandShares((rng) => {
      const dk: Unit = { ...view.dkAt(i), rng };
      dk.hp = dk.maxHp;
      return absorbDamage(view.world, npc, dk, damage, d.school, spellInfo(d.spell), "direct", view.serverAt[i]!).absorbed > 0;
    }, [true, false]).get(true)!);
  }
  console.log(assertRate(`Spell Deflection (${pct} %)`, deflected, chances));
});
