// The coarse statistics of the Discipline Priest (stage S7b, docs/superpowers/plans/2026-12-07-disc-priest-s7b.md Task 16): the rates of
// the AzerothCore reference server's rolls in the captures (tests/fixtures/spells/paritypri-*.json) against the engine's own chances, read
// through the engine's code for the state the log shows at that roll (tests/parity-priest-view.ts).
//
// S2b's method and the owner's rule: each assertion is a binomial band, the observed count within BAND = 4.5 standard deviations of the
// sum of the engine's Bernoulli chances. Known limits (each test prints its n):
// - heal crits: about 500 heals; the band sees about ±3 points of crit chance;
// - Renewed Hope's +4 % on Greater Heal and Penance at Weakened Soul holders: a few dozen heals; this band cannot see 4 points at this n
//   [Fable, 6 Dec 2026, S7b Q5] (Flash Heal's exclusion is the class mask's, tests/engine-pri-heals.test.ts);
// - Improved Flash Heal's crit part, inert in AzerothCore as written (U l.9037–9041) [Fable, 6 Dec 2026, Q9]: flash50's Flash Heals at
//   targets at or below 50 %, without Weakened Soul 6788 and without Inner Focus 14751: about 4.5 σ for 10 points at n ≈ 400 (coarse);
// - the T10 2P's 33 % (Blessed Healing 70772 per Flash Heal), Althor's Abacus' 30 % (Echoes of Light 71610) and Purified Lunar Dust's 10 %
//   (Revitalized 71584), each with its proc cooldown: a few hundred trials, a band of several points.
// Exactness lives in tests/engine-pri-parity.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { procOf, spellInfo } from "../src/engine/spells/data.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { AURA, LOGGED, SPELL, type PriFixture } from "../tools/parity-priest.ts";
import { captureTolerance, load, PriView } from "./parity-priest-view.ts";

const BAND = 4.5;
function assertRate(what: string, observed: number, chances: readonly number[]): string {
  const n = chances.length;
  const mean = chances.reduce((a, p) => a + p, 0), sd = Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0));
  const lo = mean - BAND * sd, hi = mean + BAND * sd;
  const z = sd > 0 ? (observed - mean) / sd : 0;
  const line = `${what}: ${observed} of n ${n}, the engine's ${mean.toFixed(1)} (${((100 * mean) / Math.max(n, 1)).toFixed(2)} %), z ${z.toFixed(2)}, band ${BAND} σ: ${Math.max(0, lo).toFixed(1)}–${hi.toFixed(1)}`;
  if (n === 0) return `${what}: no trials in this capture`;
  assert.ok(observed >= lo - 1e-9 && observed <= hi + 1e-9, line);
  return line;
}

interface HealD { target: string; caster: string; spell: number; heal: number; overheal: number; crit: boolean }
interface Case { name: string; capture: PriFixture; view: PriView }
const cases = new Map<string, Case | undefined>();
function caseOf(name: string): Case | undefined {
  if (!cases.has(name)) { const capture = load(`paritypri-${name}.json`); cases.set(name, capture ? { name, capture, view: new PriView(capture) } : undefined); }
  return cases.get(name);
}
const NAMES = ["raid", "shields", "cooldowns", "cures"] as const;
const skipUnless = (name: string) => (load(`paritypri-${name}.json`) ? false : "capture not taken");
// A pet (0xF140…) or a guardian (0xF130…: the fighting mage's Water Elemental 510, which Echoes of Light's area heal took in the shields
// capture): a heal target that is no player.
const isPet = (guid: string): boolean => guid.toLowerCase().startsWith("0xf1");
/** The direct heals of the exact part (a) that roll a crit by her chance. */
const DIRECT: ReadonlySet<number> = new Set([SPELL.flashHeal, SPELL.greaterHeal, SPELL.bindingHeal, SPELL.prayerOfHealing, SPELL.desperatePrayer,
  LOGGED.penanceHeal, LOGGED.mendingHeal, LOGGED.glyphOfShield, AURA.divineHymn]);
const heals = (c: Case, spells: ReadonlySet<number>) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLHEALLOG" && spells.has((p.d as HealD).spell)
  && ((p.d as HealD).caster === c.capture.player || (p.d as HealD).spell === LOGGED.mendingHeal) && !isPet((p.d as HealD).target) && !c.view.flaskAt(i) ? [{ i, d: p.d as HealD }] : []));
/** The engine's crit chance of her heal at the target before packet i (rolls.ts critChance, positive), as a share. */
const chanceAt = (c: Case, i: number, d: HealD): number =>
  Math.min(1, Math.max(0, critChance(c.view.priAt(i), c.view.unitAt(d.target, i), spellInfo(d.spell), { spell: d.spell, applied: [] }, true) / 100));

for (const name of NAMES) {
  test(`${name}: heal crits against the engine's chance (Holy Specialization, Focused Will, Inner Focus, Renewed Hope included)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const list = heals(c, DIRECT).filter(({ d }) => d.spell !== LOGGED.glyphOfShield);
    console.log(assertRate(`${name} heal crits`, list.filter(({ d }) => d.crit).length, list.map(({ i, d }) => chanceAt(c, i, d))));
  });

  test(`${name}: Renewed Hope's +4 % on Greater Heal and Penance at Weakened Soul holders (coarse)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const list = heals(c, new Set([SPELL.greaterHeal, LOGGED.penanceHeal])).filter(({ i, d }) => c.view.livesAt(d.target, i).some((l) => l.spell === AURA.weakenedSoul));
    if (list.length === 0) { console.log(`${name}: no Greater Heal or Penance at a Weakened Soul holder`); return; }
    console.log(assertRate(`${name} crits at Weakened Soul holders`, list.filter(({ d }) => d.crit).length, list.map(({ i, d }) => chanceAt(c, i, d))));
  });

  test(`${name}: the T10 2P's 33 %: Blessed Healing 70772 per Flash Heal`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const flash = heals(c, new Set([SPELL.flashHeal])).filter(({ d }) => d.caster === c.capture.player);
    const blessed = c.view.lives.filter((l) => l.spell === AURA.blessedHealing && l.caster === c.capture.player);
    const procced = flash.filter(({ i, d }) => blessed.some((l) => l.unit === d.target && l.updates.some((u) => Math.abs(u.serverAt - c.view.serverAt[i]!) <= tol)));
    const chance = (procOf(70770)?.chance ?? 0) / 100;
    console.log(assertRate(`${name} T10 2P`, procced.length, flash.map(() => chance)));
  });

  // The trinkets' trials, as AzerothCore fires them:
  // - Althor's Abacus 71611 (spell_proc l.905: DONE_SPELL_MAGIC_DMG_CLASS_POS 0x4000 | DONE_PERIODIC 0x40000, type HEAL, phase HIT, 30 %,
  //   45 s): one trial per heal of hers on a target (Spell.cpp DoAllEffectOnTarget, triggered heals included: PROC_EX_INTERNAL_TRIGGERED,
  //   Spell.cpp l.2379, is set and never read) and one per periodic heal tick of hers (SMSG_PERIODICAURALOG);
  // - Purified Lunar Dust 71585 (spell_proc l.901: the four DONE_SPELL_{MAGIC,NONE}_DMG_CLASS_{POS,NEG} flags, phase CAST, 10 %, 50 s):
  //   one trial per cast of hers that is not triggered (Spell.cpp l.4111–4144, once per cast): her SPELL_GOs of the program's own
  //   casts (SPELL).
  // A trial counts when its time is at least the proc cooldown after the last proc (each proc's go starts it); trials before a proc at
  // the same moment come first.
  for (const [what, trigger, aura] of [
    ["Althor's Abacus' 30 % (Echoes of Light 71610)", 71611, LOGGED.echoesOfLight],
    ["Purified Lunar Dust's 10 % (Revitalized 71584)", 71585, AURA.revitalized],
  ] as const) {
    test(`${name}: ${what}, with its proc cooldown`, { skip: skipUnless(name) }, () => {
      const c = caseOf(name)!;
      const proc = procOf(trigger)!;
      const me = c.capture.player;
      const at = (i: number) => c.view.serverAt[i]!;
      const own: ReadonlySet<number> = new Set(Object.values(SPELL));
      const trials: number[] = [], procs: number[] = [];
      c.capture.packets.forEach((p, i) => {
        const d = p.d as { caster?: string; spell?: number; entry?: { kind?: string } };
        if (d.caster !== me) return;
        if (p.opcode === "SMSG_SPELL_GO" && d.spell === aura) procs.push(at(i));
        else if (trigger === 71611 && p.opcode === "SMSG_SPELLHEALLOG") trials.push(at(i));
        else if (trigger === 71611 && p.opcode === "SMSG_PERIODICAURALOG" && d.entry?.kind === "heal") trials.push(at(i));
        else if (trigger === 71585 && p.opcode === "SMSG_SPELL_GO" && own.has(d.spell!)) trials.push(at(i));
      });
      const events = [...trials.map((t) => ({ t, proc: false })), ...procs.map((t) => ({ t, proc: true }))]
        .sort((a, b) => a.t - b.t || Number(a.proc) - Number(b.proc));
      let last = -Infinity;
      const chances: number[] = [];
      for (const e of events) {
        if (e.proc) { last = e.t; continue; }
        if (e.t - last >= proc.cooldown) chances.push(proc.chance / 100);
      }
      console.log(assertRate(`${name} ${what} (cooldown ${proc.cooldown} ms, ${trials.length} events)`, procs.length, chances));
    });
  }
}

test("flash50: Improved Flash Heal's crit part against the engine's chance without the +10 % (inert in AzerothCore as written) (coarse)", { skip: skipUnless("raid") }, () => {
  const c = caseOf("raid")!;
  const list = heals(c, new Set([SPELL.flashHeal])).filter(({ i, d }) => {
    if (c.view.segmentOf(i)?.kind !== "flash50") return false;
    const t = c.view.unitAt(d.target, i);
    if (t.hp > t.maxHp * 0.5) return false;
    if (c.view.livesAt(d.target, i).some((l) => l.spell === AURA.weakenedSoul)) return false;
    return !c.view.livesAt(c.capture.player, i).some((l) => l.spell === AURA.innerFocus);
  });
  const all = heals(c, new Set([SPELL.flashHeal])).filter(({ i }) => c.view.segmentOf(i)?.kind === "flash50").length;
  console.log(`flash50: ${all} Flash Heals, ${all - list.length} dropped (target above 50 %, Weakened Soul or Inner Focus)`);
  console.log(assertRate("flash50 Flash Heal crits", list.filter(({ d }) => d.crit).length, list.map(({ i, d }) => chanceAt(c, i, d))));
});
