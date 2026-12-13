// The coarse statistics of the Restoration Druid (stage S3b, docs/superpowers/plans/2026-11-25-resto-druid-s3b.md Task 11): the rates
// of the AzerothCore reference server's rolls in the two captures (tests/fixtures/spells/paritydru-raid.json, paritydru-mana.json)
// against the engine's own chances, each read through the engine's code for Paritydru as the view holds him at that event
// (tests/parity-druid-view.ts DruidView.sheetAt: the form and the glyphs of that moment).
//
// As the Blood DK's (tests/engine-dk-parity-stats.test.ts; the owner's choice, 23 Nov 2026): a coarse check against gross errors only
// (a wrong rate, a missing talent, a proc on the wrong events, a factor), on the counts the captures have. Each assertion is a wide
// binomial band: the observed count within BAND standard deviations of the sum of the engine's Bernoulli chances, its n and band in
// its message. Exactness lives in tests/engine-druid-parity.test.ts (each heal's amount and crit flag, the 100 % procs: Living Seed,
// Soothing, Energized, Nature's Grace).
//
// The chances:
// - Heal crits: each logged direct heal of part (a) (Healing Touch, Regrowth's heal, Nourish, Swiftmend, Tranquility's 48445) and
//   the triggered heals (Lifebloom's bloom 33778, Living Seed's bloom 48503, Echoes of Light 71610) against rolls.ts critChance for
//   it (the roll launchDamage draws, cast.ts l.620–625: the original caster's chance, so the druid's for the blooms).
// - Omen of Clarity 16864 (spell_proc l.283: phase HIT, 3.5 a minute; DBC ProcFlags 0x14004): each hit the druid is the actor of
//   (every heal log of his, the blooms' too, as the heal's caster is the original one, S l.2679; and every hit of his gos of spells
//   without a heal effect), its chance found by running the engine's procHit for that event on a druid holding Omen alone and
//   bisecting its one draw (procs.ts procEffectMask: the triggered check l.2277–2287 with Omen's SPELL_ATTR3_CAN_PROC_FROM_PROCS, the
//   script's CheckProc D l.243–275, SUPPRESS_CASTER_PROCS on the bloom 33778; then ppmChance l.221–241, the base cast time at least
//   1 500 ms), cross-checked against ppmChance on the whole sheet. Observed: the druid's gos of Clearcasting 16870 (one per proc, a
//   refresh too; the aura updates merge two procs of one map update).
// - Revitalize 48545 (spell_proc l.120: Rejuvenation and Wild Growth, DONE_PERIODIC, HEAL; D l.1578–1603: roll_chance_i(15) in the
//   script): each logged HoT tick of the druid's, through procPeriodicHeal on a druid holding Revitalize alone, the script's draw
//   bisected. Observed: the druid's energizes 48540–48543 (by the healed member's power type, D l.1583–1604).
// - Counted, not tested (their amounts are exact in Task 10, their n small): the T10 4P's procs (70691's gos) and Echoes of Light's
//   (71610's gos).
//
// Known limits (also for the night report): the direct heals are 626 (raid 465, mana 161), 286 of them able to crit (Tranquility's
// 340 cannot, as on the server: 0 logged crits), so the pooled band is ±33 crits around the engine's 78 (about ±5 points of the rate);
// per spell (n 23–193) it is ±14 to ±37 points. Omen of Clarity has 986 and 243 chances (about 68 and 32 procs expected, the band ±35
// and ±23), Revitalize 1 177 and 54 ticks of 15 % (176.5 and 8.1, the band ±55 and ±12). A missing crit talent (Nature's Bounty's
// +20 % on Regrowth and Nourish), a proc on the wrong events or at twice its rate shows; a bias of a few points does not.
//
// What the comparisons show (none outside its band; printed):
// - Omen of Clarity procs on Tranquility's ticks and on the triggered heals (Echoes of Light, Living Seed's bloom), as the engine has
//   it: Omen holds SPELL_ATTR3_CAN_PROC_FROM_PROCS and 48445 SPELL_ATTR3_NOT_A_PROC (SA l.2277–2287); 32 of the raid's 67
//   Clearcasting gos follow a 48445 heal log.
// - To watch in a larger capture: the bloom 33778's crits, 8 of 17 against the engine's 3.3 (z 2.9), and Regrowth's, 21 of 35 against
//   13.7 (z 2.5; the premade's Nature's Bounty 17077 is rank 4, +20 %, and the server character has the same talents).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Unit, World } from "../src/engine/types.ts";
import type { Sheet } from "../src/engine/character/sheet.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { isPositiveSpell, ppmChance, procHit, procPeriodicHeal } from "../src/engine/spells/procs.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { EFFECT, spellInfo } from "../src/engine/spells/data.ts";
import { DRUID_KIT, LOGGED, SPELL, type DruidFixture } from "../tools/parity-druid.ts";
import { DruidView, MANA, RAID, type EnergizeD, type GoD, type HealD, type PeriodicD } from "./parity-druid-view.ts";

/** The band's width in standard deviations (S2b's, the owner's coarse check). */
const BAND = 4.5;

/**
 * The observed count of a rate against the sum of the engine's chances: within BAND σ of their sum (σ² = Σ p(1 − p)). The message
 * names n, the observed and the engine's count and the band (S2b's assertRate).
 */
function assertRate(what: string, observed: number, chances: readonly number[]): string {
  const n = chances.length;
  const mean = chances.reduce((a, p) => a + p, 0), sd = Math.sqrt(chances.reduce((a, p) => a + p * (1 - p), 0));
  const lo = mean - BAND * sd, hi = mean + BAND * sd;
  const z = sd > 0 ? (observed - mean) / sd : 0;
  const line = `${what}: ${observed} of n ${n}, the engine's ${mean.toFixed(1)} (${((100 * mean) / Math.max(n, 1)).toFixed(2)} %), z ${z.toFixed(2)}, band ${BAND} σ (σ ${sd.toFixed(2)}): ${Math.max(0, lo).toFixed(1)}–${hi.toFixed(1)}`;
  assert.ok(n > 0, `${what}: no trials`);
  assert.ok(observed >= lo - 1e-9 && observed <= hi + 1e-9, line);
  return line;
}

const CAPTURES: [string, () => DruidFixture][] = [["raid", RAID], ["mana", MANA]];
const views = new Map<DruidFixture, DruidView>();
const viewOf = (c: DruidFixture): DruidView => { let v = views.get(c); if (!v) { v = new DruidView(c); views.set(c, v); } return v; };

/** NO for any chance below 100 % (rolls.ts rollChance: next × 100 < chance), as the replay's. */
const NO = 0.999999;
const OMEN = 16864, REVITALIZE = 48545;

/**
 * A fresh world with Paritydru (the sheet, its passive auras replaced by `auras`, runner-enabled) and a member to heal. Only the
 * listed auras are proc candidates, so the event's one draw is theirs.
 */
function probeWorld(sheet: Sheet, auras: number[]): { w: World; d: Unit; t: Unit } {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const s = { ...sheet, auras };
  const d = addUnit(w, { kind: "player", name: "D", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, maxHp: s.maxHealth, sheet: s });
  enableCaster(d, 0);
  const t = addUnit(w, { kind: "player", name: "T", cls: "mage", role: "ranged", pos: { x: 1, y: 0 }, maxHp: 10000, hp: 5000 });
  return { w, d, t };
}

/**
 * The share of [0, 1) of the draw at `at` (the others NO) for which `yes` holds: the engine's chance of a call whose outcome falls as
 * its draw rises (rollChance, `chance > irand`), found by bisection.
 */
function drawShare(yes: (script: number[]) => boolean, at = 0): number {
  const script = (x: number) => [...new Array(at).fill(NO), x, NO, NO, NO, NO];
  if (!yes(script(0))) return 0;
  let lo = 0, hi = 1;
  for (let n = 0; n < 40; n++) { const m = (lo + hi) / 2; if (yes(script(m))) lo = m; else hi = m; }
  return lo;
}

const install = (w: World, script: number[]): void => { for (const u of w.units) u.rng = { s: 0, script }; w.rng.script = script; };

const omenCache = new Map<string, number>();
/**
 * Omen of Clarity's chance at a hit of `spell` the druid is the actor of (the head): procHit on the probe world (with a heal of 1 000
 * when the event carries one), Clearcasting on the druid after it. A spell outside the kit is a triggered cast (its triggering aura
 * matters only as Omen's own, SA l.2274–2275: Clearcasting's).
 */
function omenChance(sheet: Sheet, sheetKey: string, spell: number, heal: boolean): number {
  const key = `${sheetKey}/${spell}/${heal}`;
  const known = omenCache.get(key);
  if (known !== undefined) return known;
  const info = spellInfo(spell), triggered = !DRUID_KIT.has(spell);
  const self = info.effects.every((e) => e.target === 1);
  const share = drawShare((script) => {
    const { w, d, t } = probeWorld(sheet, [OMEN]);
    install(w, script);
    const ctx = { spell, applied: [], ...(triggered ? { triggered: true as const, ...(spell === LOGGED.clearcasting ? { triggeredBy: OMEN } : {}) } : {}) };
    procHit(w, d, self ? d : t, info, ctx, heal ? { damage: 0, heal: 1000, gain: 1000, crit: false, miss: false, result: "hit" } : { damage: 0, crit: false, miss: false, result: "hit" }, 10);
    return d.auras.some((a) => a.spell === LOGGED.clearcasting);
  });
  // The chance it rolls is ppmChance's on the whole sheet (its PROC_PER_MINUTE spell mods), U l.10288–10300.
  if (share > 0) {
    const { d } = probeWorld(sheet, [...sheet.auras]);
    const ppm = ppmChance(d, OMEN, info) / 100;
    assert.ok(Math.abs(share - ppm) < 1e-6, `spell ${spell}: Omen's chance ${share} is ppmChance's ${ppm}`);
  }
  omenCache.set(key, share);
  return share;
}

const revitalizeCache = new Map<string, number>();
/** Revitalize's chance at a HoT tick of `spell` (the head): procPeriodicHeal on the probe world, its second draw (the script's) bisected. */
function revitalizeChance(sheet: Sheet, sheetKey: string, spell: number): number {
  const key = `${sheetKey}/${spell}`;
  const known = revitalizeCache.get(key);
  if (known !== undefined) return known;
  const info = spellInfo(spell);
  const yes = (script: number[]) => {
    const { w, d } = probeWorld(sheet, [REVITALIZE]);
    install(w, script);
    d.power = 0;
    procPeriodicHeal(w, d, d, info, { heal: 1000, crit: false }, 10);
    return (d.power ?? 0) > 0;
  };
  // The proc's own roll first (its chance 101: certain, Aura::CalcProcChance), then the script's roll_chance_i.
  const share = yes([NO, 0, NO, NO, NO]) ? drawShare(yes, 1) : 0;
  revitalizeCache.set(key, share);
  return share;
}

const critCache = new Map<string, number>();
/** The engine's crit chance of a heal of `spell` by the druid (rolls.ts critChance, as launchDamage draws it), as a share. */
function critOf(sheet: Sheet, sheetKey: string, spell: number): number {
  const key = `${sheetKey}/${spell}`;
  const known = critCache.get(key);
  if (known !== undefined) return known;
  const { d, t } = probeWorld(sheet, [...sheet.auras]);
  const info = spellInfo(spell);
  const isHeal = info.effects.some((e) => e.effect === EFFECT.HEAL);
  const chance = isHeal ? Math.min(100, Math.max(0, critChance(d, t, info, { spell, applied: [] }, isPositiveSpell(info)))) / 100 : 0;
  critCache.set(key, chance);
  return chance;
}

const healsOf = (c: DruidFixture) => c.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLHEALLOG" && (p.d as HealD).caster === c.player ? [{ i, d: p.d as HealD }] : []));
const gosOf = (c: DruidFixture) => c.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === c.player ? [{ i, d: p.d as GoD }] : []));
/** The druid's HoT ticks (SMSG_PERIODICAURALOG's heal entries, aura type 8 PERIODIC_HEAL). */
const ticksOf = (c: DruidFixture) => c.packets.flatMap((p, i) => (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).caster === c.player && (p.d as PeriodicD).entry.kind === "heal" ? [{ i, d: p.d as PeriodicD }] : []));

/** Part (a)'s direct heals, and the triggered heals. */
const DIRECT: readonly number[] = [SPELL.healingTouch, SPELL.regrowth, SPELL.nourish, SPELL.swiftmend, 48445];
const TRIGGERED: readonly number[] = [LOGGED.lifebloomBloom, LOGGED.livingSeedBloom, LOGGED.echoesOfLight];
const REVITALIZE_ENERGIZES = new Set<number>([LOGGED.revitalizeMana, LOGGED.revitalizeRage, LOGGED.revitalizeEnergy, LOGGED.revitalizeRunic]);

test("heal crits: each logged heal against the engine's crit chance for it, per spell and pooled over both captures", () => {
  const lines: string[] = [];
  const pooled = { direct: { observed: 0, chances: [] as number[] }, triggered: { observed: 0, chances: [] as number[] } };
  const bySpell = new Map<number, { observed: number; chances: number[] }>();
  for (const [, load] of CAPTURES) {
    const c = load(), view = viewOf(c);
    for (const { i, d } of healsOf(c)) {
      const group = DIRECT.includes(d.spell) ? pooled.direct : TRIGGERED.includes(d.spell) ? pooled.triggered : undefined;
      if (!group) continue;
      const p = critOf(view.sheetAt(i), view.sheetKeyAt(i), d.spell);
      group.chances.push(p);
      if (d.crit) group.observed++;
      const s = bySpell.get(d.spell) ?? { observed: 0, chances: [] };
      s.chances.push(p);
      if (d.crit) s.observed++;
      bySpell.set(d.spell, s);
    }
  }
  assert.ok(pooled.direct.chances.length >= 500, `${pooled.direct.chances.length} direct heals`);
  // A spell the engine cannot crit (Tranquility's 48445, Living Seed's bloom): never a logged crit either.
  for (const [spell, s] of bySpell) if (s.chances.every((p) => p === 0)) assert.equal(s.observed, 0, `spell ${spell}: ${s.observed} crits where the engine has none`);
  for (const [spell, s] of [...bySpell].sort((a, b) => a[0] - b[0])) if (s.chances.length >= 15 && s.chances.some((p) => p > 0)) lines.push(assertRate(`crit ${spell}`, s.observed, s.chances));
  lines.push(assertRate("crit, the direct heals", pooled.direct.observed, pooled.direct.chances));
  lines.push(assertRate("crit, the triggered heals", pooled.triggered.observed, pooled.triggered.chances));
  console.log(lines.join("\n"));
});

for (const [name, load] of CAPTURES) {
  test(`${name}: Omen of Clarity: each hit the druid is the actor of against the engine's chance at it (procHit, ppmChance)`, () => {
    const c = load(), view = viewOf(c);
    const chances: number[] = [];
    const bySpell = new Map<number, { n: number; mean: number }>();
    const add = (i: number, spell: number, heal: boolean) => {
      const p = omenChance(view.sheetAt(i), view.sheetKeyAt(i), spell, heal);
      chances.push(p);
      const s = bySpell.get(spell) ?? { n: 0, mean: 0 };
      s.n++; s.mean += p;
      bySpell.set(spell, s);
    };
    for (const { i, d } of healsOf(c)) add(i, d.spell, true);
    for (const { i, d } of gosOf(c)) {
      // Revitalize's rage and energy energizes 48541 and 48540 have no record (tools/parity-druid.ts LOGGED): energizes, which
      // Omen's CheckProc refuses (D l.256–257), as the engine does for 48542 (asserted below).
      if (d.spell === LOGGED.revitalizeRage || d.spell === LOGGED.revitalizeEnergy) continue;
      if (spellInfo(d.spell).effects.some((e) => e.effect === EFFECT.HEAL)) continue;
      for (const _ of d.hits) add(i, d.spell, false);
    }
    const observed = gosOf(c).filter((g) => g.d.spell === LOGGED.clearcasting).length;
    // The engine's chance is 0 where the server's cannot proc either: its own trigger, the energizes (CheckProc), the bloom 33778
    // (SPELL_ATTR3_SUPPRESS_CASTER_PROCS).
    for (const spell of [LOGGED.clearcasting, LOGGED.lifebloomBloom, LOGGED.lifebloomMana, LOGGED.revitalizeMana]) if (bySpell.has(spell)) assert.equal(bySpell.get(spell)!.mean, 0, `spell ${spell}`);
    console.log(`${name} Omen chances by spell: ${[...bySpell].map(([s, v]) => `${s} ×${v.n} (${((100 * v.mean) / v.n).toFixed(2)} %)`).join(", ")}`);
    console.log(assertRate(`${name} Omen of Clarity`, observed, chances));
  });

  test(`${name}: Revitalize: each HoT tick of the druid's against the engine's chance at it (procPeriodicHeal, D l.1578–1603)`, () => {
    const c = load(), view = viewOf(c);
    const chances: number[] = [];
    const bySpell = new Map<number, { n: number; p: number }>();
    for (const { i, d } of ticksOf(c)) {
      const p = revitalizeChance(view.sheetAt(i), view.sheetKeyAt(i), d.spell);
      chances.push(p);
      const s = bySpell.get(d.spell) ?? { n: 0, p };
      s.n++;
      bySpell.set(d.spell, s);
    }
    // Rejuvenation, Wild Growth and the T10 4P's Rejuvenation (its family flag 0x10 is Rejuvenation's) at 15 %, the other HoTs never.
    for (const [spell, s] of bySpell) assert.ok([SPELL.rejuvenation, SPELL.wildGrowth, LOGGED.t10Rejuvenation].includes(spell as 48441) ? Math.abs(s.p - 0.15) < 1e-6 : s.p === 0, `spell ${spell}: ${s.p}`);
    const observed = c.packets.filter((p) => p.opcode === "SMSG_SPELLENERGIZELOG" && (p.d as EnergizeD).caster === c.player && REVITALIZE_ENERGIZES.has((p.d as EnergizeD).spell)).length;
    console.log(`${name} Revitalize chances by spell: ${[...bySpell].map(([s, v]) => `${s} ×${v.n} (${(100 * v.p).toFixed(1)} %)`).join(", ")}`);
    console.log(assertRate(`${name} Revitalize`, observed, chances));
  });
}

test("counted, not tested: the T10 4P's Rejuvenation and Echoes of Light procs (n small; their amounts exact in Task 10)", () => {
  for (const [name, load] of CAPTURES) {
    const c = load();
    const heals = healsOf(c).filter((h) => h.d.spell !== LOGGED.t10Rejuvenation && h.d.spell !== LOGGED.echoesOfLight).length;
    const t10 = gosOf(c).filter((g) => g.d.spell === LOGGED.t10Rejuvenation).length, echoes = gosOf(c).filter((g) => g.d.spell === LOGGED.echoesOfLight).length;
    console.log(`${name}: ${heals} heal logs of the druid's; T10 4P Rejuvenations ${t10}, Echoes of Light ${echoes}`);
  }
});
