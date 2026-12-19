// The exact comparisons of the Protection Paladin (stage S6b, docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md Tasks 11 and 12):
// the engine's rules against what the AzerothCore reference server sent Paritypal (tests/fixtures/spells/paritypal-*.json, made by
// tools/parity-paladin.ts). Each logged hit and tick is one roll of the engine's chain at the moment's auras (tests/parity-paladin-view.ts:
// the view holds the auras each packet's update showed); "equal" means equal. A part whose capture is not there yet is skipped by name.
//
// The engine paths each part calls (src/engine/spells unless named):
// - a white swing: melee.ts calculateSwing on a scripted stream (weapon roll, table roll, block crit, glancing), S2b's swingOf;
// - a direct spell hit: cast.ts launchDamage (exported for these tests: effectValue or the weapon roll, the paladin family additions
//   SE l.636–671, damage done and taken, the chain's multiplier, the crit roll), then hitTarget's taken part (melee.ts
//   meleeSpellDamageTaken for a melee or ranged class: armour, block, the crit bonus; critDamage for a magic one); the value compared is
//   the log's damage + absorbed + resisted + blocked (the resist is a step of it: rollResist's tenths);
// - a DoT tick: the amount auras.ts periodicOf makes at the (re)apply (damageDone as DOT, stack 1, × the stacks, SAE l.556–580),
//   damageTaken at the tick (cast.ts damageTick);
// - Consecration's tick: cast.ts areaDamageTick (the area's calcValue, then done as DOT and taken at the tick, SAE l.6373–6375);
// - a cost: damage.ts powerCostOf, against the start's and the go's power (S l.4950–4951, l.5052–5053).

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { EFFECT, recordOf, spellInfo, bonusOf, type SpellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { apMultiplier, attackTypeOf, calculateSwing, meleeOutcome, meleeSpellDamageTaken, playerTable, weaponOfHand } from "../src/engine/spells/melee.ts";
import { weaponDamageRange } from "../src/engine/character/sheet.ts";
import { calcValue, critDamage, damageDone, damageTaken, powerCostOf, threatOf } from "../src/engine/spells/damage.ts";
import { castTriggered, hasHealthless20State, launchDamage } from "../src/engine/spells/cast.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { procHit, procMelee, procPeriodicHeal } from "../src/engine/spells/procs.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { drawFor, scripted, chanceDraw } from "./scripted-rng.ts";
import { pctOf } from "../src/engine/spells/scripts/common.ts";
import { addUnit, run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { initialThreat, taunt, threatSpells } from "../src/engine/spells/threat.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { forwardAssistThreat } from "../src/engine/spells/cast.ts";
import { addDamageThreat, addThreat } from "../src/engine/combat.ts";
import { schoolThreatFactor } from "../src/engine/spells/mods.ts";
import { castSequence, secondDummy } from "./dk-helpers.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { palLab } from "./paladin-helpers.ts";
import { SPELL, AURA, LOGGED, type PalFixture, type PalPacket } from "../tools/parity-paladin.ts";
import { load, PalView, PAL_RACE, PRAYER_OF_MENDING_JUMP, tolOf, type DamageD, type GoD, type SwingD, type PeriodicD, type AuraD, type EnergizeD, type HealD, type ThreatD } from "./parity-paladin-view.ts";

const f = Math.fround;
const NO = 0.999999;

interface Case { name: string; capture: PalFixture; view: PalView }
const caseOf = (name: string): Case | undefined => {
  const capture = load(`paritypal-${name}.json`);
  return capture ? { name, capture, view: new PalView(capture) } : undefined;
};
const DUMMY = caseOf("dummy");
const NPC = caseOf("npc");
const UNDEAD = caseOf("undead");
const DEFENSE = caseOf("defense");
const CASES = [DUMMY, NPC, UNDEAD].filter((c): c is Case => c !== undefined);
const skip = (c: Case | undefined) => (c ? false : "capture not taken");
/**
 * Whether Paritypal's Holy Strength (67371, the libram's +200 strength, a held aura: character/held.ts) is known before packet i: a run's
 * log starts mid-fight, so before its first update in the run the aura may be up unseen and every attack power and spell power value
 * is unknown.
 */
const strengthKnown = (c: Case, i: number): boolean => c.view.knows(c.capture.player, AURA.libram, i) && c.view.buffsIntact(i);

// ------------------------------------------------------------------ the rolls (S1b2's method)

/** The rolls in [lo, hi] whose value under the monotone `fn` is exactly `value`, as [first, last], or null. */
function rollsGiving(fn: (r: number) => number, lo: number, hi: number, value: number): [number, number] | null {
  const first = (want: number): number => { let a = lo, b = hi + 1; while (a < b) { const m = (a + b) >> 1; if (fn(m) >= want) b = m; else a = m + 1; } return a; };
  const a = first(value);
  if (a > hi || fn(a) !== value) return null;
  return [a, first(value + 1) - 1];
}
/** How close to an end of n uniform rolls the nearest one may lie, as a share of the range: (1 − g)^n = 0.0005 per end. */
const endShare = (n: number): number => 1 - 0.0005 ** (1 / n);
function assertEnds(what: string, lo: number, hi: number, low: number, high: number, n: number): void {
  const share = endShare(n) * (hi - lo);
  assert.ok(low - lo <= share && hi - high <= share, `${what}: rolls ${low}–${high} of ${lo}–${hi}: the ends within ${share.toFixed(1)} at n ${n}`);
}
/** The resist is a tenth of the value before it (rolls.ts rollResist: 0–10 tenths). */
const resistStep = (value: number, resisted: number): boolean => [...Array(11).keys()].some((k) => resisted === Math.trunc((value * k) / 10));

// ------------------------------------------------------------------ white swings

function rollFor(table: ReturnType<typeof playerTable>, outcome: string): number | null {
  for (let r = 0; r <= 10000; r++) if (meleeOutcome(r, table) === outcome) return r;
  return null;
}
const GLANCING = [20, 30] as const;
function swingRange(pal: Unit): [number, number] {
  const w = weaponOfHand(pal, 0), [min, max] = weaponDamageRange(pal.sheet!, w, apMultiplier(w, false), true);
  return [Math.trunc(min), Math.trunc(max)];
}
function swingOf(world: World, pal: Unit, target: Unit, outcome: string, k: number, g: number = GLANCING[0]): number {
  const [min, max] = swingRange(pal);
  const roll = rollFor(playerTable(world, pal, target, 0), outcome);
  if (roll === null) throw new Error(`no ${outcome} in the engine's table`);
  const draws = [drawFor(min, max, k), drawFor(0, 10000, roll)];
  if (outcome === "block") draws.push(drawFor(0, 99, 99));
  if (outcome === "glancing") draws.push(drawFor(GLANCING[0], GLANCING[1], g));
  const rng = scripted(draws);
  const r = calculateSwing(world, pal, target, 0, rng);
  if (rng.script!.length) throw new Error(`calculateSwing drew ${draws.length - rng.script!.length} of ${draws.length} draws`);
  assert.equal(r.outcome, outcome);
  return r.damage + r.blocked;
}

/** The `.damage` swings the tool sent at an NPC (CM l.3266–3267: SendAttackStateUpdate HITINFO_AFFECTS_VICTIM 0x2, its amount): not white swings. */
function isDamageCommand(c: Case, i: number, d: SwingD): boolean {
  const tol = 1500;
  return c.capture.damages.some((x) => x.unit === d.target && x.amount === d.damage && x.run === c.view.runOf(i) && Math.abs(x.serverAt - c.view.serverAt[i]!) < tol);
}

for (const c of CASES) {
  test(`${c.name}: (a) each white swing of Paritypal is one roll of the engine's chain: weapon roll, table slot, block, glancing (U l.1684–2022)`, () => {
    const { capture, view } = c;
    const swings = capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === capture.player && !isDamageCommand(c, i, p.d as SwingD) ? [{ i, d: p.d as SwingD }] : []));
    const dealt = swings.filter(({ d }) => d.outcome === "normal" || d.outcome === "crit" || d.outcome === "glancing" || d.outcome === "block");
    let low = Infinity, high = -Infinity, lo = 0, hi = 0, unknown = 0;
    for (const { i, d } of dealt) {
      if (!strengthKnown(c, i)) { unknown++; continue; }
      const pal = view.palAt(i), target = view.targetAt(d.target, i);
      [lo, hi] = swingRange(pal);
      const value = d.damage + d.absorbed + d.resisted + d.blocked;
      const reductions = d.outcome === "glancing" ? Array.from({ length: GLANCING[1] - GLANCING[0] + 1 }, (_, n) => GLANCING[0] + n) : [GLANCING[0]];
      const found = reductions.flatMap((g) => rollsGiving((k) => swingOf(view.world, pal, target, d.outcome, k, g), lo, hi, value) ?? []);
      assert.ok(found.length, `packet ${i} (${d.outcome}): ${value} is no roll of ${swingOf(view.world, pal, target, d.outcome, lo)}–${swingOf(view.world, pal, target, d.outcome, hi)}; auras ${JSON.stringify(pal.auras.map((a) => a.spell))}`);
      for (let n = 0; n < found.length; n += 2) { low = Math.min(low, found[n]!); high = Math.max(high, found[n + 1]!); }
    }
    console.log(`${c.name} white swings: ${swings.length} logged, ${dealt.length - unknown} dealing damage compared (${unknown} before Holy Strength was known); weapon rolls ${low}–${high} of ${lo}–${hi}`);
    assert.ok(dealt.length - unknown >= 20, `${dealt.length - unknown} swings`);
    assertEnds(`${c.name} white swings`, lo, hi, low, high, dealt.length - unknown);
  });
}

// ------------------------------------------------------------------ direct spell hits

const WEAPON_EFFECTS: ReadonlySet<number> = new Set([17, 31, 58, 121]);
/** The one roll of a spell's launch, if any: a SCHOOL_DAMAGE die (effectValue) or the last weapon effect's weapon roll. */
function rollOf(pal: Unit, spell: SpellInfo): [number, number] | null {
  if (spell.effects.some((e) => WEAPON_EFFECTS.has(e.effect))) {
    const w = weaponOfHand(pal, attackTypeOf(spell)), normalized = spell.effects.some((e) => e.effect === EFFECT.NORMALIZED_WEAPON_DMG);
    const [min, max] = weaponDamageRange(pal.sheet!, w, apMultiplier(w, normalized), (spell.school & 1) !== 0);
    return [Math.trunc(min), Math.trunc(max)];
  }
  const e = spell.effects.find((x) => x.effect === EFFECT.SCHOOL_DAMAGE);
  if (e && e.dieSides > 1) return [e.points, e.points + e.dieSides - 1];
  return null;
}
/** The chain's multipliers (cast.ts launchTargets, S l.8629–8632) of a spell with ChainTarget above 1, else null. */
function multipliersOf(pal: Unit, spell: SpellInfo): Record<number, number> | null {
  if (!spell.effects.some((e) => (e.chain ?? 0) > 1)) return null;
  const ctx = { spell: spell.id, applied: [] };
  return Object.fromEntries(spell.effects.map((e) => [e.i, applyModF(pal, spell, OP.DAMAGE_MULTIPLIER, f(e.damageMultiplier ?? 1), ctx)]));
}
/**
 * The engine's hit for roll k (or none), the logged crit and block, at the `launched`-th target of `targets`: launchDamage on a scripted
 * stream ([the roll], the crit draw), then the taken part of hitTarget. Returns the value before the resist and the crit the launch gave.
 */
function hitOf(world: World, pal: Unit, target: Unit, spell: SpellInfo, k: number | undefined, crit: boolean, blocked: boolean, launched: number, targets: number, amounts?: Record<number, number>): { value: number; crit: boolean } {
  const range = rollOf(pal, spell);
  const draws = [...(range && k !== undefined ? [drawFor(range[0], range[1], k)] : []), chanceDraw(crit)];
  const rng = scripted(draws);
  const ctx = { spell: spell.id, applied: [] };
  const l = launchDamage(world, pal, target, spell, ctx, rng, amounts, Object.fromEntries(spell.effects.map((e) => [e.i, launched])), targets, multipliersOf(pal, spell), world.time);
  if (rng.script!.length) throw new Error(`spell ${spell.id}: launchDamage drew ${draws.length - rng.script!.length} of ${draws.length} draws`);
  let value: number;
  if (spell.cast.dmgClass === 2 || spell.cast.dmgClass === 3) {
    const r = meleeSpellDamageTaken(world, pal, target, spell, l.damage, l.crit, scripted(blocked ? [0, drawFor(0, 99, 99)] : [NO]), ctx);
    value = r.damage + r.blocked;
  } else value = l.crit ? critDamage(pal, target, spell, l.damage, ctx) : l.damage;
  return { value, crit: l.crit };
}

/** The go of a damage log's spell before it within the tolerance (its launch), or of `goSpell` when the log's spell is a trigger. */
function launchOf(c: Case, i: number, goSpell: number | readonly number[]): number {
  const tol = tolOf(c.capture, c.view.runOf(i)) + 1000;
  const spells = typeof goSpell === "number" ? [goSpell] : goSpell;
  for (let j = i - 1; j >= 0 && c.view.serverAt[i]! - c.view.serverAt[j]! <= tol; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode === "SMSG_SPELL_GO" && spells.includes((p.d as GoD).spell) && (p.d as GoD).caster === c.capture.player) return j;
  }
  throw new Error(`packet ${i}: no go of ${goSpell} before it`);
}
const damageLogs = (c: Case, spell: number) => c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).caster === c.capture.player && (p.d as DamageD).spell === spell ? [{ i, d: p.d as DamageD }] : []));

/** The direct hits compared: name, logged spell, the go that launches it, the least count per capture. */
const JUDGEMENTS = [SPELL.judgementOfWisdom, SPELL.judgementOfLight, SPELL.judgementOfJustice] as const;
const HITS: [string, number, number | readonly number[], Record<string, number>][] = [
  ["Shield of Righteousness", SPELL.shieldOfRighteousness, SPELL.shieldOfRighteousness, { dummy: 20, npc: 10 }],
  ["Hammer of the Righteous", SPELL.hammerOfTheRighteous, SPELL.hammerOfTheRighteous, { dummy: 20, npc: 10 }],
  ["Judgement of Vengeance", LOGGED.judgementOfVengeance, JUDGEMENTS, { dummy: 10, npc: 5 }],
  ["Avenger's Shield", SPELL.avengersShield, SPELL.avengersShield, { dummy: 4 }],
  ["Exorcism", SPELL.exorcism, SPELL.exorcism, { dummy: 2, undead: 6 }],
  ["Holy Wrath", SPELL.holyWrath, SPELL.holyWrath, { undead: 3 }],
  ["Hammer of Wrath", SPELL.hammerOfWrath, SPELL.hammerOfWrath, { undead: 2 }],
  ["Hand of Reckoning's damage", LOGGED.handOfReckoningDamage, SPELL.handOfReckoning, { dummy: 4 }],
];

for (const c of CASES) {
  for (const [name, spell, goSpell, mins] of HITS) {
    const min = mins[c.name];
    if (min === undefined) continue;
    test(`${c.name}: each ${name} hit is a roll of the engine's chain at its launch, its crit and block the log's (U l.8536–8810, l.1511–1641)`, () => {
      const { capture, view } = c;
      const s = spellInfo(spell);
      const logs = damageLogs(c, spell);
      let low = Infinity, high = -Infinity, lo = 0, hi = 0, fixed = 0, unknown = 0;
      for (const { i, d } of logs) {
        const launch = launchOf(c, i, goSpell), pal = view.palAt(launch), target = view.targetAt(d.target, launch);
        const go = capture.packets[launch]!.d as GoD;
        const launched = Math.max(0, go.hits.indexOf(d.target));
        if ((go.spell !== spell && !view.knows(d.target, AURA.holyVengeance, launch)) || !strengthKnown(c, launch)) { unknown++; continue; }
        const value = d.damage + d.absorbed + d.resisted + d.blocked;
        assert.ok(resistStep(value - d.blocked, d.resisted), `${name} packet ${i}: resisted ${d.resisted} of ${value}`);
        const range = rollOf(pal, s);
        const fn = (k: number | undefined) => hitOf(view.world, pal, target, s, k, d.crit, d.blocked > 0, launched, go.hits.length).value;
        assert.equal(hitOf(view.world, pal, target, s, range?.[0], d.crit, d.blocked > 0, launched, go.hits.length).crit, d.crit, `${name} packet ${i}: the crit`);
        if (!range) { assert.equal(fn(undefined), value, `${name} packet ${i}${d.crit ? " (crit)" : ""}; Paritypal's auras ${JSON.stringify(pal.auras.map((a) => a.spell))}`); fixed++; continue; }
        [lo, hi] = range;
        const rolls = rollsGiving(fn, lo, hi, value);
        assert.ok(rolls, `${name} packet ${i}${d.crit ? " (crit)" : ""}${d.blocked ? " (blocked)" : ""}: ${value} is no roll of ${fn(lo)}–${fn(hi)}; target ${JSON.stringify(target.auras.map((a) => [a.spell, a.stacks ?? 1]))}; Paritypal's ${JSON.stringify(pal.auras.map((a) => a.spell))}`);
        low = Math.min(low, rolls[0]); high = Math.max(high, rolls[1]);
      }
      console.log(`${c.name} ${name}: ${logs.length} hits (${logs.filter((x) => x.d.crit).length} crits${unknown ? `, ${unknown} before the target's Holy Vengeance or Holy Strength was known` : ""}), ${fixed ? `${fixed} fixed values` : `rolls ${low}–${high} of ${lo}–${hi}`}`);
      assert.ok(logs.length - unknown >= min, `${logs.length - unknown} hits compared`);
      if (!fixed && logs.length - unknown >= 10) assertEnds(`${c.name} ${name}`, lo, hi, low, high, logs.length - unknown);
    });
  }
}

// ------------------------------------------------------------------ (h) the undead

/** A unit's health in the last object update before packet i, or undefined (the update packets carry no maximum: the view's unit has it). */
function unitHealthBefore(c: Case, guid: string, i: number): number | undefined {
  for (let j = i - 1; j >= 0; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode !== "SMSG_COMPRESSED_UPDATE_OBJECT" && p.opcode !== "SMSG_UPDATE_OBJECT") continue;
    const u = (p.d as { units?: { guid: string; health?: number }[] }).units?.find((x) => x.guid === guid && x.health !== undefined);
    if (u) return u.health;
  }
  return undefined;
}

test("undead: (h) every Exorcism at the undead crits, and the engine's crit chance there is 100 whatever the roll (SpellTakenCritChance U l.9079–9093)", { skip: skip(UNDEAD) }, () => {
  const c = UNDEAD!, { capture, view } = c;
  const s = spellInfo(SPELL.exorcism);
  const logs = damageLogs(c, SPELL.exorcism).filter(({ d }) => capture.units.some((u) => u.guid === d.target && u.role === "undead"));
  for (const { i, d } of logs) {
    assert.ok(d.crit, `packet ${i}: an Exorcism at the undead did not crit`);
    const launch = launchOf(c, i, SPELL.exorcism), pal = view.palAt(launch), target = view.targetAt(d.target, launch);
    const range = rollOf(pal, s);
    // The crit draw scripted as a miss: only a chance of 100 still crits.
    assert.equal(hitOf(view.world, pal, target, s, range?.[0], false, false, 0, 1).crit, true, `packet ${i}: the engine's Exorcism at the undead can miss its crit`);
  }
  console.log(`undead Exorcism: ${logs.length} hits, ${logs.filter((x) => x.d.crit).length} crits`);
  assert.ok(logs.length >= 6, `${logs.length} Exorcisms at the undead`);
});

test("undead: (h) each Hammer of Wrath went at a target the engine holds at or below 20 % (AURA_STATE_HEALTHLESS_20_PERCENT, U l.638, Unit.h l.1130)", { skip: skip(UNDEAD) }, () => {
  const c = UNDEAD!, { capture, view } = c;
  let n = 0, unknown = 0;
  for (const [i, p] of capture.packets.entries()) {
    const go = p.d as GoD;
    if (p.opcode !== "SMSG_SPELL_GO" || go.caster !== capture.player || go.spell !== SPELL.hammerOfWrath) continue;
    const target = go.hits[0] ?? go.misses[0]?.guid;
    assert.ok(target, `packet ${i}: Hammer of Wrath without a target`);
    const hp = unitHealthBefore(c, target, i);
    if (hp === undefined) { unknown++; continue; }
    const unit = { ...view.targetAt(target, i), hp };
    assert.ok(hasHealthless20State(view.palAt(i), unit, spellInfo(SPELL.hammerOfWrath)), `packet ${i}: Hammer of Wrath at ${hp} of ${unit.maxHp}`);
    n++;
  }
  console.log(`undead Hammer of Wrath: ${n} casts at a known health${unknown ? `, ${unknown} unknown` : ""}`);
  assert.ok(n >= 2, `${n} Hammers of Wrath compared`);
});

// ------------------------------------------------------------------ Vindication

test("Vindication: each Hand of Reckoning puts 26017 on its target as its precast aura, with no go of 26017 (S l.9186–9200); the engine's runner does the same", () => {
  let n = 0;
  for (const c of CASES) {
    const { capture, view } = c;
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player || (p.d as GoD).spell !== SPELL.handOfReckoning) continue;
      const target = (p.d as GoD).hits[0]!;
      const tol = tolOf(capture, view.runOf(i));
      let found = false;
      for (let j = i + 1; j < capture.packets.length && view.serverAt[j]! - view.serverAt[i]! <= tol; j++) {
        const q = capture.packets[j]!;
        assert.ok(!(q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).spell === AURA.vindication && (q.d as GoD).hits.includes(target)), `packet ${j}: a go of 26017 after Hand of Reckoning ${i}`);
        if (q.opcode === "SMSG_AURA_UPDATE" && (q.d as AuraD).unit === target && (q.d as AuraD).auras.some((a) => a.spell === AURA.vindication)) found = true;
      }
      assert.ok(found, `Hand of Reckoning ${i}: no 26017 on ${target} within ${tol} ms`);
      n++;
    }
  }
  console.log(`Hands of Reckoning with their precast 26017: ${n}`);
  assert.ok(n >= 2, `${n}`);
  // The engine: Hand of Reckoning at the dummy in the lab.
  const { world, pal, dummy, systems } = palLab(castSequence([SPELL.handOfReckoning]), { enable: true, keep: [26016] });
  while (world.time < 3000) step(world, systems);
  assert.ok(world.events.some((e) => e.e === "spell" && e.spell === SPELL.handOfReckoning), "the engine's Hand of Reckoning did not go off");
  assert.ok(world.events.some((e) => e.e === "aura" && e.on && e.spell === AURA.vindication && e.unit === dummy.id && e.source === pal.id), "the engine's Hand of Reckoning left no 26017 on the dummy");
  assert.ok(!world.events.some((e) => e.e === "spell" && e.spell === AURA.vindication), "the engine cast 26017 as a spell of its own");
});

// ------------------------------------------------------------------ the seal and Holy Vengeance

/** Holy Vengeance's stacks on the target before packet i (the view's aura of the caster). */
const vengeanceAt = (c: Case, guid: string, i: number): number => {
  const a = c.view.aurasAt(guid, i).find((x) => x.spell === AURA.holyVengeance && x.source === c.view.palAt(i).id);
  return a ? a.stacks ?? 1 : 0;
};

for (const c of CASES.filter((x) => x.name !== "undead" || true)) {
  test(`${c.name}: (e) the seal's 42463 is ${"33"} % × the stacks before the hit / 5 of a weapon roll (HandleSeal before HandleApplyDoT, PAL l.1966–1997)`, () => {
    const { view } = c;
    const s = spellInfo(LOGGED.sealOfVengeanceHit), e0 = s.effects.find((e) => e.i === 0)!;
    const logs = damageLogs(c, LOGGED.sealOfVengeanceHit);
    const byStacks: Record<number, number> = {};
    let unknown = 0;
    for (const { i, d } of logs) {
      if (!view.knows(d.target, AURA.holyVengeance, i) || !strengthKnown(c, i)) { unknown++; continue; }
      const stacks = vengeanceAt(c, d.target, i);
      assert.ok(stacks >= 1, `packet ${i}: a seal hit without Holy Vengeance on the target`);
      byStacks[stacks] = (byStacks[stacks] ?? 0) + 1;
      const amount = Math.trunc((e0.points * stacks) / recordOf(AURA.holyVengeance)!.cast!.stackAmount);
      const pal = view.palAt(i), target = view.targetAt(d.target, i);
      const value = d.damage + d.absorbed + d.resisted + d.blocked;
      const fn = (k: number | undefined) => hitOf(view.world, pal, target, s, k, d.crit, false, 0, 1, { 0: amount }).value;
      const range = rollOf(pal, s)!;
      // The stacks before the hit; a hit whose own swing's stack is in the same update would read one fewer.
      const rolls = rollsGiving(fn, range[0], range[1], value);
      assert.ok(rolls, `packet ${i}${d.crit ? " (crit)" : ""}: ${value} at ${stacks} stacks is no roll of ${fn(range[0])}–${fn(range[1])}`);
    }
    console.log(`${c.name} seal hits: ${logs.length} (${unknown} before Holy Vengeance or Holy Strength was known), by stacks ${JSON.stringify(byStacks)}`);
    assert.ok(logs.length - unknown >= 10);
  });

  test(`${c.name}: (e) a hit that lands the first Holy Vengeance on a unit brings no 42463, as the engine's (HandleSeal before HandleApplyDoT, PAL l.1995–1997)`, () => {
    const { capture, view } = c;
    let first = 0;
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player || (p.d as GoD).spell !== AURA.holyVengeance) continue;
      for (const t of (p.d as GoD).hits) {
        if (!view.knows(t, AURA.holyVengeance, i) || vengeanceAt(c, t, i) !== 0) continue;
        // The seal's hit of the same proc comes before the 31803 go (HandleSeal first) and within the tolerance.
        const tol = tolOf(capture, p.run);
        const seal = capture.packets.some((q, k) => Math.abs(view.serverAt[k]! - view.serverAt[i]!) <= tol && q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as DamageD).caster === capture.player && (q.d as DamageD).spell === LOGGED.sealOfVengeanceHit && (q.d as DamageD).target === t);
        assert.equal(seal, false, `packet ${i}: a 42463 with the first Holy Vengeance at ${t}`);
        first++;
      }
    }
    // The engine: the lab's first Holy Vengeance on the dummy comes without a seal hit.
    const lab = palLab(() => null, { seed: 1, enable: true, keep: [SPELL.sealOfVengeance] });
    startAttack(lab.pal, lab.dummy.id, 0);
    run(lab.world, 6000, lab.systems);
    const landed = eventsOf(lab.world.events, "aura").find((e) => e.spell === AURA.holyVengeance && e.on);
    assert.ok(landed, "the engine's swings landed no Holy Vengeance");
    assert.equal(eventsOf(lab.world.events, "damage").filter((e) => e.spell === LOGGED.sealOfVengeanceHit && e.t <= landed.t).length, 0, "the engine's 42463 with the first Holy Vengeance");
    console.log(`${c.name} first Holy Vengeance on a unit: ${first}, none with a seal hit`);
    // The undead capture's Reavers come mid-run: no aura update lists them before their first 31803, so no stack count is known there.
    assert.ok(first >= 1 || c.name === "undead");
  });

  test(`${c.name}: (d) each Holy Vengeance tick is the engine's DoT tick at the stacks held (SAE l.556–580, l.6307–6457)`, () => {
    const { capture, view } = c;
    const s = spellInfo(AURA.holyVengeance);
    const ticks = capture.packets.flatMap((p, i) => (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).caster === capture.player && (p.d as PeriodicD).spell === AURA.holyVengeance ? [{ i, d: p.d as PeriodicD }] : []));
    let n = 0;
    for (const { i, d } of ticks) {
      if (d.entry.kind !== "damage" || !view.knows(d.target, AURA.holyVengeance, i)) continue;
      // The (re)apply that made the amount: the last go of 31803 at the target or update of it on the target before the tick. A go
      // whose update comes after the tick (the tick in the same update as the re-apply, the aura's update at the update's end) gave
      // the stacks of that later update.
      let applied = -1, stacks = 0;
      const isUpdate = (p: PalPacket) => p.opcode === "SMSG_AURA_UPDATE" && (p.d as AuraD).unit === d.target && (p.d as AuraD).auras.some((a) => a.spell === AURA.holyVengeance);
      for (let j = i - 1; j >= 0; j--) {
        const p = capture.packets[j]!;
        if (isUpdate(p)) { applied = j; stacks = vengeanceAt(c, d.target, i); break; }
        if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).spell === AURA.holyVengeance && (p.d as GoD).caster === capture.player && (p.d as GoD).hits.includes(d.target)) {
          applied = j;
          const next = capture.packets.findIndex((q, k) => k > i && isUpdate(q));
          stacks = next < 0 ? 0 : vengeanceAt(c, d.target, next + 1);
          break;
        }
      }
      assert.ok(applied >= 0 && stacks > 0, `tick ${i}: no apply before it`);
      if (!strengthKnown(c, applied)) continue;
      const palApply = view.palAt(applied), targetApply = view.targetAt(d.target, applied);
      const value = calcValue(palApply, s, 0, scripted([NO]));
      const amount = damageDone(view.world, palApply, targetApply, s, 0, value, "dot", 1) * stacks;
      let damage = damageTaken(view.palAt(i), view.targetAt(d.target, i), s, Math.max(0, amount), "dot");
      if (d.entry.crit) damage = critDamage(view.palAt(i), view.targetAt(d.target, i), s, damage);
      const logged = d.entry.damage + d.entry.absorbed + d.entry.resisted;
      assert.equal(logged, damage, `tick ${i} at ${stacks} stacks${d.entry.crit ? " (crit)" : ""}`);
      assert.ok(resistStep(logged, d.entry.resisted));
      n++;
    }
    console.log(`${c.name} Holy Vengeance ticks: ${n}; spell_bonus_data ${JSON.stringify(bonusOf(AURA.holyVengeance))}`);
    assert.ok(n >= 10);
  });
}

// ------------------------------------------------------------------ Consecration

for (const c of CASES) {
  test(`${c.name}: (g) each Consecration tick is the engine's area tick (SAE l.6307–6455: calcValue, done as DOT, taken, no crit)`, () => {
    const { capture, view } = c;
    const s = spellInfo(SPELL.consecration);
    const ticks = capture.packets.flatMap((p, i) => (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).caster === capture.player && (p.d as PeriodicD).spell === SPELL.consecration ? [{ i, d: p.d as PeriodicD }] : []));
    let n = 0;
    for (const { i, d } of ticks) {
      if (d.entry.kind !== "damage" || !strengthKnown(c, i)) continue;
      const pal = view.palAt(i), target = view.targetAt(d.target, i);
      const e = s.effects.find((x) => x.aura === 3 || x.effect === EFFECT.PERSISTENT_AREA_AURA)!;
      const amount = calcValue(pal, s, e.i, scripted([NO]));
      const damage = damageTaken(pal, target, s, damageDone(view.world, pal, target, s, e.i, Math.max(0, amount), "dot", 1), "dot");
      const logged = d.entry.damage + d.entry.absorbed + d.entry.resisted;
      assert.equal(logged, d.entry.crit ? critDamage(pal, target, s, damage) : damage, `tick ${i}; Paritypal's auras ${JSON.stringify(pal.auras.map((a) => a.spell))}`);
      n++;
    }
    console.log(`${c.name} Consecration ticks: ${n}`);
    if (c.name === "dummy") assert.ok(n >= 20);
  });
}

// ------------------------------------------------------------------ mana

for (const c of CASES) {
  test(`${c.name}: (i) each instant of the kit costs the engine's powerCostOf: the start's power less the go's (S l.4950–4951, l.5052–5053)`, () => {
    const { capture, view } = c;
    let n = 0;
    const off: string[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player) continue;
      const go = p.d as GoD;
      const record = recordOf(go.spell);
      if (!record || go.power === null || (record.cast?.castTime ?? 0) > 0) continue;
      // The start of this cast: the player's SMSG_SPELL_START of the spell just before (same update).
      let start = -1;
      for (let j = i - 1; j >= 0 && view.serverAt[i]! - view.serverAt[j]! <= tolOf(capture, view.runOf(i)); j--) {
        const q = capture.packets[j]!;
        if (q.opcode === "SMSG_SPELL_START" && (q.d as { caster: string; spell: number }).caster === capture.player && (q.d as { spell: number }).spell === go.spell) { start = j; break; }
      }
      if (start < 0) continue;
      const before = (capture.packets[start]!.d as { power: number | null }).power;
      if (before === null) continue;
      const cost = powerCostOf(view.palAt(i), spellInfo(go.spell));
      if (before - go.power !== cost) off.push(`packet ${i} spell ${go.spell}: server ${before - go.power}, engine ${cost}`);
      n++;
    }
    console.log(`${c.name} costs compared: ${n}`);
    assert.deepEqual(off, []);
  });
}

for (const c of CASES) {
  test(`${c.name}: (i) Judgement of Wisdom's 20268 is 2 % of his base mana (PAL l.1380–1391); Divine Plea's tick 5 % of his maximum (SAE l.6810–6842)`, () => {
    const { capture, view } = c;
    let jow = 0, plea = 0;
    const off: string[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_SPELLENERGIZELOG" && (p.d as EnergizeD).spell === LOGGED.judgementOfWisdomMana && (p.d as EnergizeD).target === capture.player) {
        const want = pctOf(view.palAt(i).sheet!.baseMana, recordOf(LOGGED.judgementOfWisdomMana)!.effects[0]!.points);
        if ((p.d as EnergizeD).amount !== want) off.push(`packet ${i} 20268: server ${(p.d as EnergizeD).amount}, engine ${want}`);
        jow++;
      }
      if (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).spell === AURA.divinePlea && (p.d as PeriodicD).target === capture.player) {
        const e = (p.d as PeriodicD).entry as { kind: string; amount: number };
        if (e.kind !== "energize") continue;
        // HandleObsModPowerAuraTick: max(amount, 0) × max power / 100 in uint32 (the amount logged, the gain aside).
        const points = recordOf(AURA.divinePlea)!.effects.find((x) => x.aura === 21)!.points;
        const want = Math.trunc((Math.max(points, 0) * view.palAt(i).sheet!.maxMana) / 100);
        if (e.amount !== want) off.push(`packet ${i} 54428: server ${e.amount}, engine ${want}`);
        plea++;
      }
    }
    console.log(`${c.name} Judgement of Wisdom energizes ${jow}, Divine Plea ticks ${plea}`);
    assert.deepEqual(off, []);
    if (c.name === "dummy") assert.ok(jow >= 5 && plea >= 20, `${jow} ${plea}`);
  });
}

// ------------------------------------------------------------------ threat

/**
 * A logged event's threat on the units that have Paritypal on their list (`listed`), by the engine's functions on the view's units:
 * - a go (threat.ts threatSpells: HandleThreatSpells' SpellLevel or spell_threat amount split over the targets, S l.5789–5845);
 * - damage (combat.ts addDamageThreat: the white swing's damage × the school factor, melee.ts; a spell's threatOf, TM l.716–768);
 * - a heal of his (half the effective heal, a paladin's halved again, with the modifiers: S l.2862–2865);
 * - an energize (ForwardThreatForAssistingMe of half the gain, ignoring the modifiers: U l.8203, SAE l.6840–6841) is returned as
 *   `free`: the gain is ModifyPower's, and his mana just before it is not in the log (regeneration moves it between power updates),
 *   so the comparison solves it as a whole number from 0 to the logged amount.
 */
/**
 * A judgement's own threat with that of the spells it triggers that the server sends no packet for (the debuff 20184–20186, Judgements
 * of the Just 68055, Heart of the Crusader 54499; spell_pal_judgement PAL l.953–1010 and their procs): the engine's runner casts the
 * judgement at the dummy in the lab, with the seal, and the dummy's threat after it less Judgement of Vengeance 31804's (logged: its
 * own threat comes with its damage log). Each of these is a SpellLevel threat (HandleThreatSpells), which no state of the fight moves.
 */
const judgementThreat = new Map<number, number>();
/**
 * The procs' auras of his that the server sends no go for (no visual) and that carry a SpellLevel: Deliverance 70760 (the T10 2-piece's
 * proc) and Sacred Shield's absorb 58597 (cast by spell_pal_sacred_shield_dummy PAL l.1866–1906). Redoubt 20132 and 66233 have level 0.
 */
const UNLOGGED_AURAS: ReadonlySet<number> = new Set([70760, 58597]);
/**
 * The heals of his the server sends no go for: Ardent Defender's 66235, which the script casts triggered (CastCustomSpell with
 * triggered true, spell_paladin.cpp l.377) and which has no visual, so IsNeedSendToClient (S l.8469–8476) is false and SendSpellGo
 * (S l.4972) returns early. Its HandleThreatSpells still runs: SpellLevel 40, positive, forwarded with modifiers (S l.5810–5811,
 * l.5830–5832), so each of its heal logs brings that threat besides the heal's own.
 */
const HEALS_WITHOUT_GO: ReadonlySet<number> = new Set([LOGGED.ardentDefenderHeal]);
/** His taunts' gos: Hand of Reckoning 62124 and Righteous Defense's 31790 (cast by 31980's script at up to three attackers). */
const TAUNT_GOS: ReadonlySet<number> = new Set([SPELL.handOfReckoning, 31790]);
/**
 * The spells the scripts of the tool's `.aura` buffs cast at him (no go): Greater Blessing of Sanctuary's AuraScripts cast Damage
 * Reduction 68066 (spell_generic.cpp l.2722–2726) and the Blessing of Sanctuary buff 67480 (spell_paladin.cpp l.575). Each is a
 * positive cast whose HandleThreatSpells forwards its SpellLevel with modifiers (S l.5810–5811, l.5827–5828; TM l.772–798). The
 * engine has no cast record of either (its raid buffs are on before the pull), so their Spell.dbc values are here: 67480 SpellLevel
 * 30, holy (SchoolMask 2); 68066 SpellLevel 40, physical (1); neither has SPELL_ATTR1_NO_THREAT nor a spell_threat row.
 */
const SCRIPT_CAST_AURAS: ReadonlyMap<number, { level: number; school: number }> = new Map([[67480, { level: 30, school: 2 }], [68066, { level: 40, school: 1 }]]);
function judgementThreatOf(spell: number): number {
  const known = judgementThreat.get(spell);
  if (known !== undefined) return known;
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: PAL_RACE, icc: false, enhancements: false, buffs: [25780, 31801] });
  const lab = palLab(castSequence([spell]), { enable: true, sheet });
  lab.dummy.threat[lab.pal.id] = 0;
  lab.world.step = 1;
  while (lab.world.time < 500) step(lab.world, lab.systems);
  const casts = lab.world.events.filter((e) => e.e === "spell" && e.unit === lab.pal.id && e.spell === LOGGED.judgementOfVengeance).length;
  const value = f(lab.dummy.threat[lab.pal.id]! - casts * initialThreat(lab.pal, spellInfo(LOGGED.judgementOfVengeance)));
  judgementThreat.set(spell, value);
  return value;
}

type ThreatEvent = { i: number; at: number; deltas: Map<string, number>; free?: { amount: number; units: string[] } };
/**
 * The engine's threat of packet i's event, the units holding their auras then: a stunned unit takes no assist threat (UNIT_STATE_CONTROLLED,
 * ForwardThreatForAssistingMe TM l.772–798; Holy Wrath's stun at the undead Reaver while Holy Strength's 67371 went).
 */
function threatOfEvent(c: Case, i: number, listed: ReadonlySet<string>, unloggedGo?: { spell: number; target: string }): ThreatEvent | undefined {
  const units = c.capture.units.filter((u) => u.role !== "friend").map((u) => c.view.unitOf(u.guid));
  const before = units.map((u) => u.auras);
  for (const [k, u] of units.entries()) u.auras = c.view.aurasAt(c.capture.units.filter((x) => x.role !== "friend")[k]!.guid, i);
  try { return threatOfEventWith(c, i, listed, unloggedGo); } finally { for (const [k, u] of units.entries()) u.auras = before[k]!; }
}
function threatOfEventWith(c: Case, i: number, listed: ReadonlySet<string>, unloggedGo?: { spell: number; target: string }): ThreatEvent | undefined {
  const { capture, view } = c;
  const p = capture.packets[i]!;
  const pal = view.palAt(i);
  const units = capture.units.filter((u) => u.role !== "friend").map((u) => ({ guid: u.guid, unit: view.unitOf(u.guid) }));
  for (const u of units) { u.unit.threat = []; if (listed.has(u.guid)) u.unit.threat[pal.id] = 0; }
  const done = (): ThreatEvent => ({ i, at: view.serverAt[i]!, deltas: new Map(units.map((u) => [u.guid, u.unit.threat[pal.id] ?? 0] as const)) });
  const world = view.world;
  const at = (g: string) => (g === capture.player ? pal : units.find((u) => u.guid === g)?.unit);
  if (unloggedGo) {
    const target = at(unloggedGo.target);
    if (!target) return undefined;
    threatSpells(world, pal, spellInfo(unloggedGo.spell), [{ unit: target, miss: false }], { spell: unloggedGo.spell, applied: [] });
    return done();
  }
  if (p.opcode === "SMSG_SPELL_GO") {
    const go = p.d as GoD;
    if (go.caster !== capture.player || PRAYER_OF_MENDING_JUMP.has(go.spell)) return undefined;
    const spell = spellInfo(go.spell);
    // A target outside the capture's units (a critter Hammer of the Righteous also hit) still counts in the split: HandleThreatSpells
    // divides by m_UniqueTargetInfo.size() (S l.5817). It stands in as an alive creature no one lists, so it takes nothing itself.
    const outside = (): Unit => ({ ...units[0]!.unit, id: -1, threat: [], auras: [] });
    const targets = [...go.hits.map((g) => ({ unit: at(g) ?? outside(), miss: false })), ...go.misses.map((m) => ({ unit: at(m.guid) ?? outside(), miss: true }))];
    if ((JUDGEMENTS as readonly number[]).includes(go.spell) && targets.length === 1 && !targets[0]!.miss && targets[0]!.unit !== pal) {
      targets[0]!.unit.threat[pal.id] = f((targets[0]!.unit.threat[pal.id] ?? 0) + judgementThreatOf(go.spell));
      return done();
    }
    threatSpells(world, pal, spell, targets, { spell: spell.id, applied: [] });
    return done();
  }
  if (p.opcode === "SMSG_ATTACKERSTATEUPDATE" || p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" || (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).entry.kind === "damage")) {
    const d = p.d as { attacker?: string; caster?: string; target: string; spell?: number; damage?: number; entry?: { damage: number } };
    if ((d.attacker ?? d.caster) !== capture.player) return undefined;
    const target = units.find((u) => u.guid === d.target)?.unit;
    if (!target) return undefined;
    target.threat[pal.id] ??= 0;
    if (p.opcode === "SMSG_ATTACKERSTATEUPDATE") addDamageThreat(world, target, pal, f(f((p.d as SwingD).damage) * schoolThreatFactor(pal, 1)));
    else addDamageThreat(world, target, pal, threatOf(pal, spellInfo(d.spell!), d.entry ? d.entry.damage : d.damage!));
    return done();
  }
  const energize = p.opcode === "SMSG_SPELLENERGIZELOG" ? (p.d as EnergizeD) : p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).entry.kind === "energize" ? { ...(p.d as PeriodicD), amount: ((p.d as PeriodicD).entry as { amount: number }).amount } : undefined;
  if (energize) {
    if (energize.caster !== capture.player || energize.target !== capture.player) return undefined;
    // The engine's split for a unit gain: forwardAssistThreat of 1 shows which units share it (the gain itself is solved).
    forwardAssistThreat(world, pal, pal, 1, spellInfo(energize.spell));
    const shared = units.filter((u) => (u.unit.threat[pal.id] ?? 0) !== 0).map((u) => u.guid);
    return { i, at: view.serverAt[i]!, deltas: new Map(), free: { amount: energize.amount, units: shared } };
  }
  if (p.opcode === "SMSG_SPELLHEALLOG") {
    const d = p.d as HealD;
    if (d.caster !== capture.player || d.target !== capture.player) return undefined;
    forwardAssistThreat(world, pal, pal, f(f((d.heal - d.overheal) * 0.5) * 0.5), spellInfo(d.spell), { modifiers: true });
    // A heal cast that sends no go has its HandleThreatSpells here (Ardent Defender's 66235: SpellLevel 40, forwarded with modifiers).
    if (HEALS_WITHOUT_GO.has(d.spell)) threatSpells(world, pal, spellInfo(d.spell), [{ unit: pal, miss: false }], { spell: d.spell, applied: [] });
    return done();
  }
  return undefined;
}

for (const c of CASES) {
  test(`${c.name}: (n) each threat update of a unit listing Paritypal is the engine's threat of his logged events since the update before (TM, S l.5789–5845, U l.1277–1280, l.8203)`, () => {
    const { capture, view } = c;
    const units = new Set(capture.units.filter((u) => u.role !== "friend").map((u) => u.guid));
    const last = new Map<string, { value: number; i: number; run: number }>();
    const listed = new Set<string>();
    const events: ThreatEvent[] = [];
    const deferred: { at: number; guid: string; delta: number }[] = [];
    const checks: { i: number; unit: string; threat: number; highest: number; known: { value: number; i: number; run: number } }[] = [];
    /** An event with threat on a unit puts the unit on the list (an energize's split only reaches the listed ones). */
    const push = (e: ThreatEvent) => { events.push(e); for (const [g, v] of e.deltas) if (v !== 0) listed.add(g); };
    /** The spells of his whose casts the server sends a go for. */
    const withGo = new Set(capture.packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player).map((p) => (p.d as GoD).spell));
    let compared = 0, ambiguous = 0, solved = 0, unlogged = 0, copies = 0;
    const off: string[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (i > 0 && p.run !== capture.packets[i - 1]!.run) { listed.clear(); last.clear(); }
      if (p.opcode === "SMSG_THREAT_REMOVE") {
        // Off the list: a later entry starts again from 0 (ThreatManager's new reference).
        const d = p.d as { unit: string; victim: string };
        if (d.victim === capture.player && units.has(d.unit)) { listed.delete(d.unit); last.set(d.unit, { value: 0, i, run: p.run }); }
        continue;
      }
      if (p.opcode === "SMSG_THREAT_CLEAR") {
        // The whole list gone (ClearAllThreat, ThreatManager.cpp l.592–601, sent by l.873–878; at the unit's death, CombatManager.cpp
        // l.348): the unit no longer shares his assist threat (the undead capture's dead Reavers).
        const d = p.d as { unit: string };
        if (units.has(d.unit)) { listed.delete(d.unit); last.set(d.unit, { value: 0, i, run: p.run }); }
        continue;
      }
      if (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE") {
        const d = p.d as ThreatD;
        if (!units.has(d.unit)) continue;
        const mine = d.entries.find((e) => e.victim === capture.player);
        if (!mine) { listed.delete(d.unit); last.delete(d.unit); continue; }
        listed.add(d.unit);
        const known = last.get(d.unit);
        last.set(d.unit, { value: mine.threat / 100, i, run: p.run });
        if (known) checks.push({ i, unit: d.unit, threat: mine.threat, highest: Math.max(0, ...d.entries.filter((e) => e.victim !== capture.player).map((e) => e.threat)), known });
        continue;
      }
      // A go's threat at a target lands with its hit (HandleThreatSpells after the targets' hits): a delayed hit (Hammer of the Righteous'
      // second target, about 150 ms later) adds it at its damage log, and only then is the target on the list (AddThreat, TM l.465–467).
      for (const x of deferred.filter((y) => y.at === i)) push({ i, at: view.serverAt[i]!, deltas: new Map([[x.guid, x.delta]]) });
      // A triggered damage spell the server sends no go for (no visual: the seal's 42463, S l.3858–3866) still runs HandleThreatSpells
      // at its target: its go is the damage log's.
      if (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).caster === capture.player && units.has((p.d as DamageD).target)) {
        const d = p.d as DamageD;
        if (!withGo.has(d.spell)) {
          const g = threatOfEvent(c, i, listed, { spell: d.spell, target: d.target });
          if (g) { push(g); unlogged++; }
        }
      }
      // An aura of his the server sends no go for (UNLOGGED_AURAS), applied or reapplied (its duration back at its maximum): its cast's
      // HandleThreatSpells at the aura's holder. The judgements' triggered auras are judgementThreatOf's; the tool's `.aura` buffs run no
      // spell (cs_misc AddAura) and are not among these.
      if (p.opcode === "SMSG_AURA_UPDATE") {
        const d = p.d as AuraD;
        for (const a of d.auras) {
          const full = a as { spell: number; flags?: number; caster?: string; duration?: number; maxDuration?: number };
          if (!UNLOGGED_AURAS.has(full.spell) || withGo.has(full.spell) || full.maxDuration === undefined) continue;
          const caster = full.caster ?? d.unit;
          if (caster !== capture.player || (full.maxDuration > 0 && full.duration! < full.maxDuration - tolOf(capture, p.run))) continue;
          if (full.maxDuration === 0) continue;
          const g = threatOfEvent(c, i, listed, { spell: full.spell, target: d.unit });
          if (g && [...g.deltas.values()].some((x) => x !== 0)) { push(g); unlogged++; }
        }
      }
      if (p.opcode === "SMSG_AURA_UPDATE") {
        const d = p.d as AuraD;
        for (const a of d.auras) {
          const full = a as { spell: number; caster?: string; duration?: number; maxDuration?: number };
          const cast = SCRIPT_CAST_AURAS.get(full.spell);
          if (!cast || d.unit !== capture.player || (full.caster ?? d.unit) !== capture.player || full.duration !== full.maxDuration) continue;
          const pal = view.palAt(i), shared = [...listed].filter((g) => g !== capture.player);
          if (!shared.length) continue;
          const each = f(f(cast.level / shared.length) * schoolThreatFactor(pal, cast.school));
          push({ i, at: view.serverAt[i]!, deltas: new Map(shared.map((g) => [g, each] as const)) });
          unlogged++;
        }
      }
      const e = threatOfEvent(c, i, listed);
      if (e && p.opcode === "SMSG_SPELL_GO") {
        const go = p.d as GoD;
        for (const g of go.hits) {
          const delta = e.deltas.get(g) ?? 0;
          if (!delta) continue;
          const j = capture.packets.findIndex((q, k) => k > i && view.serverAt[k]! - view.serverAt[i]! <= 1000 && q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as DamageD).spell === go.spell && (q.d as DamageD).target === g);
          if (j > i && view.serverAt[j]! - view.serverAt[i]! > tolOf(capture, p.run)) { deferred.push({ at: j, guid: g, delta }); e.deltas.set(g, 0); }
        }
      }
      if (e && ([...e.deltas.values()].some((x) => x !== 0) || e.free?.units.length)) push(e);
    }
    // The comparisons run after every event is known: an event a little after an update (within the tolerance) may belong before it.
    for (const { i, unit, threat, highest, known } of checks) {
      const d = { unit }, mine = { threat }, p = { run: capture.packets[i]!.run };
      // The events since the update before; those within the tolerance of either update may fall on its other side.
      const tol = tolOf(capture, p.run), t = view.serverAt[i]!, t0 = view.serverAt[known.i]!;
      const touches = (x: ThreatEvent) => capture.packets[x.i]!.run === p.run && ((x.deltas.get(d.unit) ?? 0) !== 0 || (x.free?.units.includes(d.unit) ?? false));
      const inside = events.filter((x) => x.i > known.i && x.i < i && touches(x));
      const edge = events.filter((x) => touches(x) && ((x.i > known.i && x.i < i && (x.at >= t - tol || x.at <= t0 + tol)) || (x.i > i && x.at <= t + tol) || (x.i < known.i && x.at >= t0 - tol)));
      const sure = inside.filter((x) => !edge.includes(x));
      const want = Math.round((mine.threat / 100 - known.value) * 100);
      // The comparison's slack in hundredths: the logged value is uint32(f32 threat × 100) (TM l.902, ThreatManager.h l.274), its
      // fraction below 0.01 unknown at the window's start (2), and each f32 add at the reference's size rounds by up to half an ulp.
      const ulp = known.value > 0 ? 2 ** (Math.floor(Math.log2(Math.max(known.value, mine.threat / 100))) - 23) : 0;
      const slack = 2 + Math.ceil(100 * ulp * (inside.length + edge.length + 2));
      let hit = false;
      const tryWith = (list: ThreatEvent[]): boolean => {
        const fixed = list.filter((x) => !x.free), frees = list.filter((x) => x.free);
        let v = 0;
        for (const x of fixed) v = f(v + x.deltas.get(d.unit)!);
        const share = (x: ThreatEvent, gain: number) => f(f(gain * 0.5) / x.free!.units.length);
        if (frees.length > 2) {
          // More gains than two (Divine Plea's ticks in one window): shared by one unit each, half of each gain is exact in an f32, so
          // their sum is half of one whole-number total up to the logged amounts together.
          if (frees.some((x) => x.free!.units.length !== 1)) return false;
          const most = frees.reduce((a, x) => a + x.free!.amount, 0);
          for (let g = 0; g <= most; g++) if (Math.abs(Math.round(f(v + f(g * 0.5)) * 100) - want) <= slack) return true;
          return false;
        }
        if (frees.length === 0) return Math.abs(Math.round(v * 100) - want) <= slack;
        if (frees.length === 1) { for (let g = 0; g <= frees[0]!.free!.amount; g++) if (Math.abs(Math.round(f(v + share(frees[0]!, g)) * 100) - want) <= slack) return true; return false; }
        for (let g = 0; g <= frees[0]!.free!.amount; g++) for (let h = 0; h <= frees[1]!.free!.amount; h++) if (Math.abs(Math.round(f(f(v + share(frees[0]!, g)) + share(frees[1]!, h)) * 100) - want) <= slack) return true;
        return false;
      };
      const flip = edge.slice(0, 6);
      for (let mask = 0; mask < 1 << flip.length && !hit; mask++) {
        // An edge event inside the window is dropped when its bit is set; one outside is added.
        const list = [...sure, ...inside.filter((x) => edge.includes(x) && !(mask & (1 << flip.indexOf(x)))), ...flip.filter((x, k) => !inside.includes(x) && mask & (1 << k))];
        hit = tryWith(list);
      }
      if (!hit) {
        // A taunt at the unit in the window (EffectTaunt, SE l.3512–3543): MatchUnitThreatToHighestThreat (TM l.514–532) raises his
        // threat to the highest other reference's, after his events before it (HandleThreatSpells and the pre-cast spells go first,
        // Hand of Reckoning's 67485 is cast first by EffectTaunt l.3524–3526). The engine's taunt (threat.ts) at his threat then (the update
        // before and his events up to the taunt's) and the highest other entry must give the update just after it, with no event of his on
        // the unit since the go.
        const go = capture.packets.findIndex((q, k) => k > known.i && k < i && q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).caster === capture.player && TAUNT_GOS.has((q.d as GoD).spell) && (q.d as GoD).hits.includes(d.unit));
        const before = (x: ThreatEvent) => x.i <= go || (capture.packets[x.i]!.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (capture.packets[x.i]!.d as DamageD).spell === LOGGED.handOfReckoningDamage && view.serverAt[x.i]! - view.serverAt[go]! <= tol);
        if (go >= 0 && !inside.some((x) => x.free) && !events.some((x) => x.i > known.i && x.i < i && touches(x) && !before(x))) {
          const creature = view.unitOf(d.unit), pal = view.palAt(go), other = view.unitOf(capture.units.find((u) => u.role === "friend")!.guid);
          const saved = { threat: creature.threat, victim: creature.threatVictim };
          try {
            let own = known.value;
            for (const x of inside) own = f(own + x.deltas.get(d.unit)!);
            creature.threat = [];
            creature.threat[pal.id] = own;
            creature.threat[other.id] = highest / 100;
            creature.threatVictim = other.id;
            taunt(view.world, pal, creature, LOGGED.righteousDefenseTaunt);
            if (Math.abs(Math.round(creature.threat[pal.id]! * 100) - mine.threat) <= slack) { hit = true; copies++; }
          } finally { creature.threat = saved.threat; if (saved.victim === undefined) delete creature.threatVictim; else creature.threatVictim = saved.victim; }
        }
      }
      if (edge.length) ambiguous++;
      if (inside.some((x) => x.free)) solved++;
      if (!hit) off.push(`packet ${i} ${d.unit}: server +${want / 100}, events ${inside.map((x) => `${x.i}:${x.free ? `energize≤${x.free.amount}/${x.free.units.length}` : x.deltas.get(d.unit)}`).join(" ")}${edge.length ? ` (edge ${edge.map((x) => x.i).join(" ")})` : ""}`);
      compared++;
    }
    console.log(`${c.name} threat updates compared: ${compared} (${ambiguous} with events at an edge, ${solved} with an energize's gain solved; ${unlogged} gos without a packet; ${copies} taunt copies); off ${off.length}: ${off.slice(0, 6).join("; ")}`);
    assert.deepEqual(off, []);
  });
}

// ------------------------------------------------------------------ (o) The taunts: Righteous Defense and Hand of Reckoning

type AttackStartD = { attacker: string; victim: string };
/** Each NPC's victim just before packet i: the last SMSG_ATTACKSTART it sent in the run (Unit::Attack, SMSG_ATTACKSTART at each new victim). */
function victimBefore(c: Case, unit: string, i: number): string | undefined {
  for (let j = i - 1; j >= 0 && c.capture.packets[j]!.run === c.capture.packets[i]!.run; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode === "SMSG_ATTACKSTART" && (p.d as AttackStartD).attacker === unit) return (p.d as AttackStartD).victim;
  }
  return undefined;
}
/** His casts of `spell` (their gos) after packet i within the tolerance, up to the next cast of `until`. */
function gosAfter(c: Case, i: number, spell: number, until: number): { i: number; go: GoD }[] {
  const { capture, view } = c, tol = tolOf(capture, capture.packets[i]!.run), out: { i: number; go: GoD }[] = [];
  for (let j = i + 1; j < capture.packets.length && view.serverAt[j]! - view.serverAt[i]! <= tol; j++) {
    const p = capture.packets[j]!;
    if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player) continue;
    if ((p.d as GoD).spell === until) break;
    if ((p.d as GoD).spell === spell) out.push({ i: j, go: p.d as GoD });
  }
  return out;
}
/**
 * The engine's Righteous Defense at a friend `n` creatures attack (the lab: each creature's threat on the friend, so its victim is the
 * friend): the units its 31790 goes at, and whether the paladin holds a 31790 or was its target. Memoised by n.
 */
const rdEngine = new Map<number, { tried: number; atSelf: boolean; heldBySelf: boolean }>();
function engineRighteousDefense(n: number): { tried: number; atSelf: boolean; heldBySelf: boolean } {
  const known = rdEngine.get(n);
  if (known) return known;
  let decide: Decider = () => null;
  const lab = palLab((w, u, at) => decide(w, u, at), { seed: 1, enable: true });
  const s = sheetOf({ cls: "priest", role: "healer", race: 1, icc: false, enhancements: false, buffs: [] });
  const friend = addUnit(lab.world, { kind: "player", name: "the bot", cls: "priest", role: "healer", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
  decide = castSequence([{ spell: SPELL.righteousDefense, target: friend.id }]);
  const creatures = [lab.dummy, ...Array.from({ length: n - 1 }, (_, k) => secondDummy(lab.world, { x: 3, y: 4 + 2 * k }))];
  for (const cr of creatures) addThreat(cr, friend, 1000, { ignoreModifiers: true });
  run(lab.world, 300, lab.systems);
  if (!eventsOf(lab.world.events, "spell").some((e) => e.spell === SPELL.righteousDefense)) throw new Error("the engine's Righteous Defense did not go off");
  const ids = new Set(creatures.map((cr) => cr.id));
  const taunts = eventsOf(lab.world.events, "spell").filter((e) => e.spell === LOGGED.righteousDefenseTaunt);
  const value = { tried: new Set(taunts.filter((e) => ids.has(e.target!)).map((e) => e.target)).size, atSelf: taunts.some((e) => e.target === lab.pal.id), heldBySelf: lab.pal.auras.some((a) => a.spell === LOGGED.righteousDefenseTaunt) };
  rdEngine.set(n, value);
  return value;
}

/** The engine's Hand of Reckoning at a creature whose victim is the paladin or another: whether 67485 deals its damage (threat.ts taunt). */
const horEngine = new Map<boolean, boolean>();
function engineHandOfReckoningDamage(onHim: boolean): boolean {
  const known = horEngine.get(onHim);
  if (known !== undefined) return known;
  for (let seed = 1; seed <= 40; seed++) {
    let decide: Decider = () => null;
    const lab = palLab((w, u, at) => decide(w, u, at), { seed, enable: true });
    const s = sheetOf({ cls: "priest", role: "healer", race: 1, icc: false, enhancements: false, buffs: [] });
    const friend = addUnit(lab.world, { kind: "player", name: "the bot", cls: "priest", role: "healer", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
    decide = castSequence([SPELL.handOfReckoning]);
    addThreat(lab.dummy, onHim ? lab.pal : friend, 5000, { ignoreModifiers: true });
    run(lab.world, 200, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === SPELL.handOfReckoning)) continue;
    if (!eventsOf(lab.world.events, "spell").some((e) => e.spell === SPELL.handOfReckoning)) throw new Error("the engine's Hand of Reckoning did not go off");
    const value = eventsOf(lab.world.events, "damage").some((e) => e.spell === LOGGED.handOfReckoningDamage && e.unit === lab.dummy.id);
    horEngine.set(onHim, value);
    return value;
  }
  throw new Error("40 seeds without a Hand of Reckoning that landed");
}

test("defense: (o) each Righteous Defense hits the friend and himself (its effects' targets), sends 31790 at each of the friend's attackers once, the engine's count (SE l.738–766), and the script's 31790 at himself fails (PAL l.1158–1163, S l.6097–6106)", { skip: skip(DEFENSE) }, () => {
  const c = DEFENSE!, { capture } = c;
  const friend = capture.units.find((u) => u.role === "friend")!.guid;
  const npcs = capture.units.filter((u) => u.role === "npc").map((u) => u.guid);
  const rd = spellInfo(SPELL.righteousDefense);
  // TARGET_UNIT_TARGET_ALLY 21 (the friend) and TARGET_UNIT_CASTER 1 (himself): the go's two hits.
  assert.deepEqual(rd.effects.map((e) => e.target), [21, 1]);
  let casts = 0, taunts = 0, missed = 0;
  for (const [i, p] of capture.packets.entries()) {
    if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player || (p.d as GoD).spell !== SPELL.righteousDefense) continue;
    const go = p.d as GoD;
    assert.deepEqual([...go.hits].sort(), [friend, capture.player].sort(), `packet ${i}: Righteous Defense's hits`);
    const attackers = npcs.filter((u) => victimBefore(c, u, i) === friend);
    const sent = gosAfter(c, i, LOGGED.righteousDefenseTaunt, SPELL.righteousDefense);
    const at = sent.flatMap((s) => [...s.go.hits, ...s.go.misses.map((m) => m.guid)]);
    assert.deepEqual([...at].sort(), [...attackers].sort(), `packet ${i}: 31790 at each attacker once`);
    const engine = engineRighteousDefense(attackers.length);
    assert.equal(engine.tried, Math.min(3, attackers.length), `packet ${i}: the engine's count`);
    assert.equal(at.length, engine.tried, `packet ${i}: the server's count against the engine's`);
    // The script's CastSpell at himself: its explicit target check fails (an enemy spell at a friend), SMSG_CAST_FAILED with
    // SPELL_FAILED_DONT_REPORT 27 under TRIGGERED_DONT_REPORT_CAST_ERROR (S l.4857–4858), and no aura on him; the engine casts nothing.
    const tol = tolOf(capture, p.run);
    const failed = capture.packets.some((q, k) => k > i && c.view.serverAt[k]! - c.view.serverAt[i]! <= tol && q.opcode === "SMSG_CAST_FAILED" && (q.d as { spell: number; result: number }).spell === LOGGED.righteousDefenseTaunt && (q.d as { result: number }).result === 27);
    assert.ok(failed, `packet ${i}: the script's 31790 at himself did not fail`);
    assert.equal(engine.atSelf || engine.heldBySelf, false, "the engine's 31790 at himself");
    casts++; taunts += at.length; missed += sent.reduce((a, s) => a + s.go.misses.length, 0);
  }
  const onSelf = capture.packets.filter((p) => p.opcode === "SMSG_AURA_UPDATE" && (p.d as AuraD).unit === capture.player && (p.d as AuraD).auras.some((a) => a.spell === LOGGED.righteousDefenseTaunt)).length;
  assert.equal(onSelf, 0, "a 31790 on himself");
  console.log(`defense Righteous Defense: ${casts} casts, ${taunts} 31790 (${missed} missed), none at himself`);
  assert.ok(casts >= 8);
});

test("defense: (o) each taunt that lands raises his threat to the highest other's (EffectTaunt SE l.3512–3543, MatchUnitThreatToHighestThreat TM l.514–532, threat.ts taunt); Hand of Reckoning's 67485 comes exactly at an NPC whose victim was not him (SE l.3524–3526)", { skip: skip(DEFENSE) }, () => {
  const c = DEFENSE!, { capture, view } = c;
  const npcs = new Set(capture.units.filter((u) => u.role === "npc").map((u) => u.guid));
  const friend = capture.units.find((u) => u.role === "friend")!.guid;
  let copies = 0, unchanged = 0, damage = 0, none = 0;
  for (const [i, p] of capture.packets.entries()) {
    if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== capture.player) continue;
    const go = p.d as GoD;
    if (go.spell !== LOGGED.righteousDefenseTaunt && go.spell !== SPELL.handOfReckoning) continue;
    const tol = tolOf(capture, p.run);
    for (const u of go.hits.filter((g) => npcs.has(g))) {
      const before = victimBefore(c, u, i);
      // The threat update the taunt sends (its victim changes: SMSG_HIGHEST_THREAT_UPDATE) after the go, within the tolerance.
      const k = capture.packets.findIndex((q, j) => j > i && view.serverAt[j]! - view.serverAt[i]! <= tol && (q.opcode === "SMSG_HIGHEST_THREAT_UPDATE" || q.opcode === "SMSG_THREAT_UPDATE") && (q.d as ThreatD).unit === u);
      if (go.spell === SPELL.handOfReckoning) {
        const hit = capture.packets.some((q, j) => j > i && view.serverAt[j]! - view.serverAt[i]! <= tol && q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as DamageD).spell === LOGGED.handOfReckoningDamage && (q.d as DamageD).target === u);
        assert.equal(hit, before !== capture.player, `packet ${i}: 67485 at 0x${u} whose victim was ${before}`);
        assert.equal(hit, engineHandOfReckoningDamage(before === capture.player), `packet ${i}: 67485 at 0x${u} against the engine's`);
        // At his own victim EffectTaunt stops with SendCastResult(SPELL_FAILED_DONT_REPORT) (SE l.3535–3539): SMSG_CAST_FAILED 62124, 27.
        const refused = capture.packets.some((q, j) => j > i && view.serverAt[j]! - view.serverAt[i]! <= tol && q.opcode === "SMSG_CAST_FAILED" && (q.d as { spell: number }).spell === SPELL.handOfReckoning && (q.d as { result: number }).result === 27);
        assert.equal(refused, before === capture.player, `packet ${i}: EffectTaunt's DONT_REPORT at 0x${u} whose victim was ${before}`);
        if (hit) damage++; else none++;
      }
      if (before === capture.player) { unchanged++; continue; }
      assert.ok(k > 0, `packet ${i}: no threat update of 0x${u} after the taunt`);
      const d = capture.packets[k]!.d as ThreatD;
      const mine = d.entries.find((e) => e.victim === capture.player)!, others = d.entries.filter((e) => e.victim !== capture.player);
      // The engine's taunt on the list as it was: his own entry before (the update before the go) and the others' (the friend's, in
      // the update itself: nothing else of theirs lands within the millisecond).
      const prior = (() => {
        for (let j = i - 1; j >= 0 && capture.packets[j]!.run === p.run; j--) {
          const q = capture.packets[j]!;
          if ((q.opcode === "SMSG_THREAT_UPDATE" || q.opcode === "SMSG_HIGHEST_THREAT_UPDATE") && (q.d as ThreatD).unit === u) return (q.d as ThreatD).entries.find((e) => e.victim === capture.player)?.threat;
        }
        return undefined;
      })();
      const creature = view.unitOf(u), pal = view.palAt(i), bot = view.unitOf(friend);
      const saved = { threat: creature.threat, victim: creature.threatVictim };
      try {
        creature.threat = [];
        for (const e of others) creature.threat[view.unitOf(e.victim).id] = e.threat / 100;
        if (prior !== undefined) creature.threat[pal.id] = prior / 100;
        creature.threatVictim = view.unitOf(before ?? friend).id;
        taunt(view.world, pal, creature, LOGGED.righteousDefenseTaunt);
        // The logged values are uint32(f32 threat × 100) (TM l.902): the server's copy is the friend's float itself, so his entry equals the
        // highest other's; the engine's copy of the logged value (an f32 again, AddThreat's sum) is within that f32's ulp of it.
        assert.equal(mine.threat, Math.max(...others.map((e) => e.threat)), `packet ${i}: his entry on 0x${u} against the highest other's`);
        const v = creature.threat[pal.id]!, ulp = 2 ** (Math.floor(Math.log2(v)) - 23);
        assert.ok(Math.abs(v * 100 - mine.threat) <= Math.ceil(100 * ulp) + 1, `packet ${i}: his threat on 0x${u} after the engine's taunt: ${v} against ${mine.threat / 100}`);
      } finally { creature.threat = saved.threat; if (saved.victim === undefined) delete creature.threatVictim; else creature.threatVictim = saved.victim; }
      void bot;
      copies++;
    }
  }
  console.log(`defense taunts: ${copies} copies equal to the engine's, ${unchanged} at an NPC already on him; Hand of Reckoning's 67485: ${damage} at an NPC on another, none at ${none} on him`);
  assert.ok(copies >= 16 && damage >= 8 && none >= 8);
});

// ------------------------------------------------------------------ (j) Holy Shield's and Redoubt's charges, Holy Shield's damage

/** The aura updates of his auras after packet i within `ms`: the first that lists the slot. */
function nextSlotUpdate(c: Case, i: number, slot: number, ms: number): { i: number; spell: number; stacks: number } | undefined {
  const { capture, view } = c;
  for (let j = i + 1; j < capture.packets.length && view.serverAt[j]! - view.serverAt[i]! <= ms; j++) {
    const p = capture.packets[j]!;
    if (p.opcode !== "SMSG_AURA_UPDATE" || (p.d as AuraD).unit !== capture.player) continue;
    const a = (p.d as AuraD).auras.find((x) => x.slot === slot) as { spell: number; stacks?: number } | undefined;
    if (a) return { i: j, spell: a.spell, stacks: a.stacks ?? 0 };
  }
  return undefined;
}
/** The slot of his aura of `spell` held before packet i (the last update that listed it). */
function slotOf(c: Case, i: number, spell: number): number | undefined {
  for (let j = i - 1; j >= 0; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode !== "SMSG_AURA_UPDATE" || (p.d as AuraD).unit !== c.capture.player) continue;
    const a = (p.d as AuraD).auras.find((x) => x.spell === spell);
    if (a) return a.slot;
  }
  return undefined;
}
/** Holy Shield's held amounts as the engine's apply makes them (auras.ts calculateAmounts: the die, the talents' spell mods), from a lab cast. */
const holyShieldAmounts = new Map<Case, Record<number, number>>();
function holyShieldAmountsOf(c: Case): Record<number, number> {
  const known = holyShieldAmounts.get(c);
  if (known) return known;
  let decide = castSequence([]);
  const lab = palLab((w, u, at) => decide(w, u, at), { enable: true, sheet: c.view.sheet });
  decide = castSequence([{ spell: AURA.holyShield, target: lab.pal.id }]);
  while (lab.world.time < 2000 && !lab.pal.auras.some((a) => a.spell === AURA.holyShield)) step(lab.world, lab.systems);
  const held = lab.pal.auras.find((a) => a.spell === AURA.holyShield);
  assert.ok(held?.amounts, "the lab's Holy Shield has its amounts");
  holyShieldAmounts.set(c, { ...held.amounts });
  return holyShieldAmounts.get(c)!;
}

/**
 * The engine's victim side of an NPC swing at him (melee.ts's creature swing → procs.ts procMelee: the hit mask of the log's outcome and
 * block) on copies of him (his auras, proc cooldowns and caster state; Holy Shield with the engine's amounts) and of the NPC (no threat),
 * swapped into the view's world for the call. Returns his copy after it and the events it emitted.
 */
function victimSide(c: Case, i: number, d: SwingD, patch: (a: Aura) => Aura = (a) => a): { pal: Unit; events: StreamEvent[] } {
  const { view } = c;
  const base = view.palAt(i), caster = base.ai["caster"] as Record<string, unknown> | undefined;
  const pal: Unit = { ...base, auras: base.auras.map((a) => patch({ ...a, ...(a.spell === AURA.holyShield ? { amounts: holyShieldAmountsOf(c) } : {}) })),
    ai: { ...base.ai, procCooldown: { ...(base.ai["procCooldown"] as object | undefined) }, ...(caster ? { caster: { ...caster, melee: { ...(caster["melee"] as object) } } } : {}) } };
  const npc: Unit = { ...view.targetAt(d.attacker, i), threat: [] };
  const mark = view.world.events.length;
  const saved = [view.world.units[pal.id], view.world.units[npc.id]];
  view.world.units[pal.id] = pal; view.world.units[npc.id] = npc;
  try {
    procMelee(view.world, npc, pal, 0, { outcome: d.outcome, damage: d.damage, blocked: d.blocked, fullBlock: d.blocked > 0 && d.damage === 0, ...(d.absorbed ? { absorbed: d.absorbed } : {}) }, 1, view.serverAt[i]!);
  } finally { view.world.units[pal.id] = saved[0]!; view.world.units[npc.id] = saved[1]!; }
  return { pal, events: view.world.events.splice(mark) };
}

for (const c of [NPC].filter((x): x is Case => x !== undefined)) {
  test(`${c.name}: (j) each NPC swing at him with Holy Shield or Redoubt held takes a charge of each exactly when blocked, and Holy Shield's 48952 after a block is the engine's PROC_TRIGGER_DAMAGE (SA l.2248, SAE l.6973–6994)`, () => {
    const { capture, view } = c;
    const hs = spellInfo(48952);
    let blocks = 0, unblocked = 0, redoubt = 0, damages = 0, unknown = 0;
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE") continue;
      const d = p.d as SwingD;
      if (d.target !== capture.player || d.attacker === capture.player || !capture.units.some((u) => u.guid === d.attacker && u.role !== "friend")) continue;
      const tol = tolOf(capture, p.run);
      const held = view.aurasAt(capture.player, i).filter((a) => (a.spell === AURA.holyShield || a.spell === AURA.redoubt) && view.knows(capture.player, a.spell, i));
      if (!held.length) continue;
      // An aura running out about the swing: its clear may come in the swing's update.
      if (held.some((a) => a.until - view.serverAt[i]! <= tol)) { unknown++; continue; }
      // A Holy Shield cast close to the swing may land on either side of it.
      if (capture.packets.some((q, k) => q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).caster === capture.player && (q.d as GoD).spell === AURA.holyShield && Math.abs(view.serverAt[k]! - view.serverAt[i]!) <= tol)) { unknown++; continue; }
      const { pal, events } = victimSide(c, i, d);
      const blocked = d.blocked > 0;
      for (const a of held) {
        const slot = slotOf(c, i, a.spell);
        const next = slot === undefined ? undefined : nextSlotUpdate(c, i, slot, tol + 50);
        const engine = pal.auras.find((x) => x.spell === a.spell);
        const server = next === undefined ? a.charges : next.spell === a.spell ? next.stacks : 0;
        assert.equal(engine?.charges ?? 0, server, `packet ${i} (${d.outcome}): ${a.spell}'s charges ${a.charges} → server ${server}, engine ${engine?.charges ?? 0}`);
        if (a.spell === AURA.redoubt) redoubt++;
      }
      if (blocked) blocks++; else unblocked++;
      // Holy Shield's damage at the NPC after the block, in the same update.
      if (!blocked || !held.some((a) => a.spell === AURA.holyShield) || !strengthKnown(c, i)) continue;
      const logged = capture.packets.slice(i + 1).find((q, k) => view.serverAt[i + 1 + k]! - view.serverAt[i]! <= tol && q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as DamageD).spell === 48952 && (q.d as DamageD).caster === capture.player);
      assert.ok(logged, `packet ${i}: a block with Holy Shield held and no 48952 after it`);
      const ld = logged.d as DamageD;
      const ev = events.find((e) => e.e === "damage" && e.spell === 48952) as { amount: number; resisted?: number; absorbed?: number } | undefined;
      assert.ok(ev, `packet ${i}: the engine's block gave no 48952`);
      const value = ld.damage + ld.absorbed + ld.resisted;
      assert.ok(resistStep(value, ld.resisted), `packet ${i}: 48952 resisted ${ld.resisted} of ${value}`);
      assert.equal(ev.amount + (ev.resisted ?? 0) + (ev.absorbed ?? 0), value, `packet ${i}: Holy Shield's damage (${hs.id})`);
      assert.equal(ld.crit, false);
      damages++;
    }
    console.log(`${c.name} swings at him with a charge aura held: ${blocks} blocked, ${unblocked} not (${redoubt} with Redoubt), ${damages} Holy Shield damages compared, ${unknown} beside a Holy Shield cast`);
    assert.ok(blocks >= 10 && damages >= 10 && unblocked >= 10, `${blocks} blocks, ${damages} damages, ${unblocked} other swings`);
  });
}

// ------------------------------------------------------------------ (p) the mana of Sanctuary and Spiritual Attunement

/**
 * The engine's side of a heal of the bot's on him (procs.ts procHit with the heal, or procPeriodicHeal for a tick) on a copy of him:
 * the events it emitted. The bot's priest spells are not in the engine's data, so a druid spell of the same kind stands in (Nourish 50464
 * for a direct heal, Rejuvenation 48441 for a tick): Spiritual Attunement's CheckProc reads only that the spell is positive and the
 * effective heal (PAL l.1410–1426), and both are magic heals as the priest's are.
 */
function healSide(c: Case, i: number, heal: number, gain: number, periodic: boolean, crit: boolean): StreamEvent[] {
  const { view } = c;
  const base = view.palAt(i), caster = base.ai["caster"] as Record<string, unknown> | undefined;
  const pal: Unit = { ...base, auras: base.auras.map((a) => ({ ...a })), ai: { ...base.ai, procCooldown: { ...(base.ai["procCooldown"] as object | undefined) }, ...(caster ? { caster: { ...caster, melee: { ...(caster["melee"] as object) } } } : {}) } };
  const bot = view.unitOf(c.capture.units.find((u) => u.role === "friend")!.guid);
  const mark = view.world.events.length;
  const saved = view.world.units[pal.id];
  view.world.units[pal.id] = pal;
  try {
    if (periodic) procPeriodicHeal(view.world, bot, pal, spellInfo(48441), { heal, crit, gain }, view.world.time);
    else procHit(view.world, bot, pal, spellInfo(50464), { spell: 50464, applied: [] }, { damage: 0, crit, miss: false, heal, gain }, view.world.time);
  } finally { view.world.units[pal.id] = saved!; }
  return view.world.events.splice(mark);
}

for (const c of [NPC].filter((x): x is Case => x !== undefined)) {
  test(`${c.name}: (p) Sanctuary's 57319 on each dodge, parry and block of an NPC swing at him (PAL l.586–595); Spiritual Attunement's 31786 on each effective heal of the bot's (PAL l.1410–1449): the engine's amounts`, () => {
    const { capture, view } = c;
    const energizes = (spell: number) => capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLENERGIZELOG" && (p.d as EnergizeD).spell === spell && (p.d as EnergizeD).target === capture.player ? [{ i, d: p.d as EnergizeD }] : []));
    const powerOf = (events: StreamEvent[], spell: number) => events.filter((e) => e.e === "power" && e.spell === spell).map((e) => (e as { amount: number }).amount);
    // Sanctuary: one 57319 per avoided or blocked swing, within the swing's update.
    const sanctuary = energizes(57319);
    let avoided = 0;
    const used = new Set<number>();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE") continue;
      const d = p.d as SwingD;
      if (d.target !== capture.player || !capture.units.some((u) => u.guid === d.attacker && u.role !== "friend") || isDamageCommand(c, i, d)) continue;
      const tol = tolOf(capture, p.run);
      const want = d.outcome === "dodge" || d.outcome === "parry" || d.blocked > 0;
      const near = sanctuary.filter((x) => x.i > i && !used.has(x.i) && view.serverAt[x.i]! - view.serverAt[i]! <= tol);
      const engine = powerOf(victimSide(c, i, d).events, 57319);
      if (!want) { assert.deepEqual(engine, [], `packet ${i} (${d.outcome}): the engine energized`); continue; }
      assert.ok(near.length, `packet ${i} (${d.outcome}): no 57319 after it`);
      used.add(near[0]!.i);
      assert.deepEqual(engine, [near[0]!.d.amount], `packet ${i} (${d.outcome}): 57319`);
      avoided++;
    }
    assert.equal(used.size, sanctuary.length, `every 57319 follows an avoided or blocked swing (${used.size} of ${sanctuary.length})`);
    // Spiritual Attunement: 31786 for each heal of the bot's with an effective part (heal − overheal), 5 % of it.
    const attunement = energizes(31786);
    const usedA = new Set<number>();
    let heals = 0;
    for (const [i, p] of capture.packets.entries()) {
      const direct = p.opcode === "SMSG_SPELLHEALLOG", tick = p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).entry.kind === "heal";
      if (!direct && !tick) continue;
      const d = direct ? (p.d as HealD) : { ...(p.d as PeriodicD), ...((p.d as PeriodicD).entry as { heal: number; overheal: number; crit: boolean }) };
      if (d.target !== capture.player || d.caster === capture.player) continue;
      const { heal, overheal, crit } = d;
      const gain = heal - overheal;
      const engine = powerOf(healSide(c, i, heal, gain, tick, crit), 31786);
      const tol = tolOf(capture, p.run);
      const near = attunement.filter((x) => Math.abs(view.serverAt[x.i]! - view.serverAt[i]!) <= tol && !usedA.has(x.i) && x.d.amount === engine[0]);
      if (gain <= 0 || engine.length === 0 || engine[0] === 0) { assert.deepEqual(engine.filter((x) => x > 0), [], `packet ${i}: no effective heal, the engine energized`); continue; }
      assert.ok(near.length, `packet ${i}: heal ${heal} (overheal ${overheal}): no 31786 of the engine's ${engine[0]} beside it`);
      usedA.add(near[0]!.i);
      heals++;
    }
    assert.equal(usedA.size, attunement.length, `every 31786 is one of the bot's heals (${usedA.size} of ${attunement.length})`);
    console.log(`${c.name} 57319: ${avoided} avoided or blocked swings, ${sanctuary.length} energizes; 31786: ${heals} effective heals, ${attunement.length} energizes`);
    assert.ok(avoided >= 20 && heals >= 10, `${avoided} avoided swings, ${heals} heals`);
  });
}

// ------------------------------------------------------------------ (m) Sacred Shield

for (const c of [NPC].filter((x): x is Case => x !== undefined)) {
  test(`${c.name}: (m) Sacred Shield: the engine procs 58597 at exactly the NPC swings the server did (spell_proc TAKEN_DAMAGE, the cooldown of PAL l.1866–1906), and each shield absorbs at most the engine's amount (PAL l.281–318), all of it when it went early`, () => {
    const { capture, view } = c;
    const fresh = (i: number): boolean => {
      const p = capture.packets[i]!;
      return p.opcode === "SMSG_AURA_UPDATE" && (p.d as AuraD).unit === capture.player
        && (p.d as AuraD).auras.some((a) => a.spell === AURA.sacredShieldAbsorb && (a as { duration: number; maxDuration: number }).maxDuration - (a as { duration: number }).duration <= tolOf(capture, p.run));
    };
    let lastProc = -Infinity, procs = 0, quiet = 0, consumed = 0, bounded = 0, unknown = 0;
    let shield: { amount: number; absorbed: number; from: number } | undefined;
    const close = (i: number, early: boolean) => {
      if (!shield) return;
      assert.ok(shield.absorbed <= shield.amount, `packet ${i}: the shield from ${shield.from} absorbed ${shield.absorbed} > the engine's ${shield.amount}`);
      if (early && shield.absorbed > 0) { assert.equal(shield.absorbed, shield.amount, `packet ${i}: the shield from ${shield.from} went early`); consumed++; } else bounded++;
      shield = undefined;
    };
    for (const [i, p] of capture.packets.entries()) {
      if (i > 0 && p.run !== capture.packets[i - 1]!.run) { lastProc = -Infinity; shield = undefined; }
      if (p.opcode === "SMSG_AURA_UPDATE" && (p.d as AuraD).unit === capture.player && shield) {
        const gone = (p.d as AuraD).auras.some((a) => a.spell === 0 && view.aurasAt(capture.player, i).some((x) => x.spell === AURA.sacredShieldAbsorb) && !view.aurasAt(capture.player, i + 1).some((x) => x.spell === AURA.sacredShieldAbsorb));
        if (gone) { const held = view.aurasAt(capture.player, i).find((x) => x.spell === AURA.sacredShieldAbsorb)!; close(i, held.until - view.serverAt[i]! > tolOf(capture, p.run)); }
      }
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE") continue;
      const d = p.d as SwingD;
      if (d.target !== capture.player || !capture.units.some((u) => u.guid === d.attacker && u.role !== "friend") || isDamageCommand(c, i, d)) continue;
      if (shield) shield.absorbed += d.absorbed;
      const auras = view.aurasAt(capture.player, i);
      if (!auras.some((a) => a.spell === AURA.sacredShield) || !view.knows(capture.player, AURA.sacredShield, i) || !strengthKnown(c, i)) { unknown++; continue; }
      const tol = tolOf(capture, p.run);
      let j = i + 1;
      while (j < capture.packets.length && view.serverAt[j]! - view.serverAt[i]! <= tol && !fresh(j)) j++;
      const server = j < capture.packets.length && fresh(j) && view.serverAt[j]! - view.serverAt[i]! <= tol;
      // The engine's 53601 with the cooldown of the server's last proc (the aura's own member: Aura.scripts).
      const { pal } = victimSide(c, i, d, (a) => (a.spell === AURA.sacredShield && lastProc > -Infinity ? { ...a, scripts: { spell_pal_sacred_shield_dummy: { cooldownEnd: lastProc } } } : a));
      const engineShield = pal.auras.find((a) => a.spell === AURA.sacredShieldAbsorb && !auras.includes(a) && !auras.some((x) => x.spell === AURA.sacredShieldAbsorb && x.since === a.since));
      // The engine procced when the swing set a new cooldown end on its 53601.
      const endOf = (a: Aura | undefined) => (a?.scripts?.["spell_pal_sacred_shield_dummy"] as { cooldownEnd?: number } | undefined)?.cooldownEnd ?? -Infinity;
      const engineProc = endOf(pal.auras.find((a) => a.spell === AURA.sacredShield)) > Math.max(lastProc, view.serverAt[i]!);
      // A swing within the tolerance of the cooldown's end may fall on either side.
      if (Math.abs(lastProc - view.serverAt[i]!) <= tol) { unknown++; continue; }
      assert.equal(engineProc, server, `packet ${i} (${d.outcome}, ${d.damage} damage): the server ${server ? "procced" : "did not"}`);
      if (server) {
        close(i, false);
        const cooldown = pal.auras.find((a) => a.spell === AURA.sacredShield)!.scripts!["spell_pal_sacred_shield_dummy"] as { cooldownEnd: number };
        lastProc = cooldown.cooldownEnd;
        assert.ok(engineShield?.amounts?.[0], `packet ${i}: the engine's 58597 has no amount`);
        shield = { amount: engineShield.amounts[0]!, absorbed: 0, from: j };
        procs++;
      } else quiet++;
    }
    console.log(`${c.name} Sacred Shield: ${procs} procs and ${quiet} swings without one compared, ${unknown} unknown; shields ${consumed} used up (equal), ${bounded} not (at most)`);
    assert.ok(procs >= 5 && quiet >= 20, `${procs} procs, ${quiet} quiet swings`);
  });
}

// ------------------------------------------------------------------ (k) Ardent Defender, (l) Lay on Hands

/**
 * His health before packet i: the last object update's, when nothing changed it since (no damage or heal log at him, no GM command
 * between that update and i); else undefined (the update comes at the end of the server's update, after the logs it sums).
 */
function healthBefore(c: Case, i: number): number | undefined {
  const { capture, view } = c;
  for (let j = i - 1; j >= 0; j--) {
    const p = capture.packets[j]!;
    if (p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT" || p.opcode === "SMSG_UPDATE_OBJECT") {
      const u = (p.d as { units?: { guid: string; health?: number }[] }).units?.find((x) => x.guid === capture.player && x.health !== undefined);
      if (u) {
        const t0 = view.serverAt[j]!, t1 = view.serverAt[i]!;
        if ([...capture.commands, ...capture.damages].some((x) => x.run === p.run && x.serverAt >= t0 - 50 && x.serverAt <= t1 + 50)) return undefined;
        return u.health;
      }
      continue;
    }
    // An event that changed his health after the update: unknown. One that left it (a miss, a full block or absorb, an overheal) does not count.
    const d = p.d as { target?: string; damage?: number; heal?: number; overheal?: number; entry?: { kind: string; damage?: number; heal?: number; overheal?: number } };
    if (d.target !== capture.player) continue;
    if ((p.opcode === "SMSG_ATTACKERSTATEUPDATE" || p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG") && (d.damage ?? 0) > 0) return undefined;
    if (p.opcode === "SMSG_SPELLHEALLOG" && (d.heal ?? 0) - (d.overheal ?? 0) > 0) return undefined;
    if (p.opcode === "SMSG_PERIODICAURALOG" && ((d.entry?.damage ?? 0) > 0 || (d.entry?.heal ?? 0) - (d.entry?.overheal ?? 0) > 0)) return undefined;
  }
  return undefined;
}
/**
 * His health before the swing at packet i read from after it: the update that follows the swing within the tolerance (the server sends
 * the swing's log at once and the health with the tick's object update) plus the swing's damage, less the effective heals at him
 * logged from `start` (a cheat death's 66235, before the swing in the same ms). Undefined when no update follows or another change
 * of his health, or a GM command, comes between.
 */
function healthAfter(c: Case, start: number, i: number, d: SwingD): number | undefined {
  const { capture, view } = c;
  const tol = tolOf(capture, view.runOf(i));
  let healed = 0;
  for (let k = start; k < i; k++) {
    const q = capture.packets[k]!;
    if (q.opcode === "SMSG_SPELLHEALLOG" && (q.d as HealD).target === capture.player) healed += (q.d as HealD).heal - (q.d as HealD).overheal;
  }
  for (let k = i + 1; k < capture.packets.length && view.serverAt[k]! - view.serverAt[i]! <= tol; k++) {
    const q = capture.packets[k]!;
    if (q.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT" || q.opcode === "SMSG_UPDATE_OBJECT") {
      const u = (q.d as { units?: { guid: string; health?: number }[] }).units?.find((x) => x.guid === capture.player && x.health !== undefined);
      if (!u) continue;
      if ([...capture.commands, ...capture.damages].some((x) => x.run === q.run && x.serverAt >= view.serverAt[start]! - tol && x.serverAt <= view.serverAt[k]! + 50)) return undefined;
      return u.health! + d.damage - healed;
    }
    const e = q.d as { target?: string; damage?: number; heal?: number; overheal?: number; entry?: { damage?: number; heal?: number; overheal?: number } };
    if (e.target !== capture.player) continue;
    if ((e.damage ?? 0) > 0 || (e.heal ?? 0) - (e.overheal ?? 0) > 0 || (e.entry?.damage ?? 0) > 0 || (e.entry?.heal ?? 0) - (e.entry?.overheal ?? 0) > 0) return undefined;
  }
  return undefined;
}
/** A copy of him before packet i at `hp`, swapped into the view's world while `fn` runs; the events it emitted. */
/** Ardent Defender's cheat death in the log: its 66235 heal or its 66233's go at him. */
function cheatDeathPacket(c: Case, j: number): boolean {
  const p = c.capture.packets[j]!, d = p.d as { spell?: number; target?: string; caster?: string };
  return (p.opcode === "SMSG_SPELLHEALLOG" && d.spell === LOGGED.ardentDefenderHeal && d.target === c.capture.player) ||
    (p.opcode === "SMSG_SPELL_GO" && d.spell === AURA.ardentDefender && d.caster === c.capture.player);
}
function withPal(c: Case, i: number, hp: number, fn: (pal: Unit) => void): { pal: Unit; events: StreamEvent[] } {
  const { view } = c;
  const base = view.palAt(i), caster = base.ai["caster"] as Record<string, unknown> | undefined;
  const pal: Unit = { ...base, hp, alive: true, auras: base.auras.map((a) => ({ ...a })),
    ai: { ...base.ai, procCooldown: { ...(base.ai["procCooldown"] as object | undefined) }, ...(caster ? { caster: { ...caster, melee: { ...(caster["melee"] as object) } } } : {}) } };
  const mark = view.world.events.length, saved = view.world.units[pal.id];
  view.world.units[pal.id] = pal;
  try { fn(pal); } finally { view.world.units[pal.id] = saved!; }
  return { pal, events: view.world.events.splice(mark) };
}

for (const c of [NPC].filter((x): x is Case => x !== undefined)) {
  test(`${c.name}: (k) Ardent Defender: each NPC hit at him landing below 35 % absorbs the engine's 20 % of the part below (PAL l.382–388); each cheat death absorbs the hit and 66235 heals the engine's amount, with Divine Plea held and without (PAL l.365–380)`, () => {
    const { capture, view } = c;
    let below = 0, above = 0, deaths = 0, plea = 0, unknown = 0;
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE") continue;
      const d = p.d as SwingD;
      if (d.target !== capture.player || !capture.units.some((u) => u.guid === d.attacker && u.role !== "friend") || isDamageCommand(c, i, d)) continue;
      const pre = d.damage + d.absorbed;
      if (pre <= 0) continue;
      // A cheat death's 66235 heal and 66233 come before the swing's log in the same ms (the absorb runs first, PAL l.365–380): his
      // health before is the one before them.
      let start = i;
      const tol = tolOf(capture, view.runOf(i));
      while (start > 0 && view.serverAt[i]! - view.serverAt[start - 1]! <= tol && cheatDeathPacket(c, start - 1)) start--;
      const hp = healthAfter(c, start, i, d) ?? healthBefore(c, start);
      const auras = view.aurasAt(capture.player, start);
      if (hp === undefined || auras.some((a) => a.spell === AURA.sacredShieldAbsorb)) { unknown++; continue; }
      const npc = view.targetAt(d.attacker, i);
      let engine = { damage: pre, absorbed: 0 };
      const { events } = withPal(c, i, hp, (pal) => { engine = absorbDamage(view.world, npc, pal, pre, 1, null, "direct", view.serverAt[i]!); });
      const max = view.palAt(i).maxHp;
      const death = hp - pre <= 0;
      if (!death && hp - pre >= Math.trunc(max * 35 / 100) + 1 && d.absorbed === 0) { above++; assert.equal(engine.absorbed, 0, `packet ${i}: above 35 %`); continue; }
      assert.equal(engine.absorbed, d.absorbed, `packet ${i}: health ${hp} of ${max}, hit ${pre}: absorbed`);
      if (death) {
        const heal = capture.packets.slice(start, i).find((q) => q.opcode === "SMSG_SPELLHEALLOG" && (q.d as HealD).spell === LOGGED.ardentDefenderHeal) as (PalPacket & { d: HealD }) | undefined;
        assert.ok(heal, `packet ${i}: a cheat death without 66235`);
        const ev = events.find((e) => e.e === "heal" && e.spell === LOGGED.ardentDefenderHeal) as { amount: number; overheal?: number } | undefined;
        assert.ok(ev, `packet ${i}: the engine gave no 66235`);
        const held = auras.some((a) => a.spell === AURA.divinePlea);
        assert.equal(ev.amount + (ev.overheal ?? 0), heal.d.heal, `packet ${i}: 66235 ${held ? "under Divine Plea" : "without Divine Plea"}`);
        deaths++; if (held) plea++;
      } else below++;
    }
    console.log(`${c.name} Ardent Defender: ${below} hits below 35 %, ${above} above, ${deaths} cheat deaths (${plea} under Divine Plea), ${unknown} with his health or a shield unknown`);
    assert.ok(below >= 5 && deaths >= 2 && plea >= 1 && deaths - plea >= 1, `${below} below, ${deaths} deaths, ${plea} under Divine Plea`);
  });

  test(`${c.name}: (l) Lay on Hands heals the engine's amount (HEAL_MAX_HEALTH, SE l.3909–3936, with the script's difference PAL l.1069–1078), with Divine Plea held and without`, () => {
    const { capture, view } = c;
    let n = 0, plea = 0;
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).spell !== SPELL.layOnHands || (p.d as GoD).caster !== capture.player) continue;
      const heal = capture.packets.slice(i + 1, i + 20).find((q) => q.opcode === "SMSG_SPELLHEALLOG" && (q.d as HealD).spell === SPELL.layOnHands) as (PalPacket & { d: HealD }) | undefined;
      assert.ok(heal, `packet ${i}: Lay on Hands without its heal`);
      // His health before: the maximum less the effective heal (a heal of his maximum or more always fills him).
      const max = view.palAt(i).maxHp, hp = max - (heal.d.heal - heal.d.overheal);
      assert.ok(heal.d.overheal > 0, `packet ${i}: Lay on Hands did not fill him`);
      const { events } = withPal(c, i, hp, (pal) => { castTriggered(view.world, pal, pal, SPELL.layOnHands, view.serverAt[i]!, {}); });
      const ev = events.find((e) => e.e === "heal" && e.spell === SPELL.layOnHands) as { amount: number; overheal?: number } | undefined;
      assert.ok(ev, `packet ${i}: the engine's Lay on Hands healed nothing`);
      const held = view.aurasAt(capture.player, i).some((a) => a.spell === AURA.divinePlea);
      assert.equal(ev.amount + (ev.overheal ?? 0), heal.d.heal, `packet ${i}: Lay on Hands ${held ? "under Divine Plea" : "without"} (health ${hp})`);
      n++; if (held) plea++;
    }
    console.log(`${c.name} Lay on Hands: ${n} heals (${plea} under Divine Plea)`);
    assert.ok(n >= 2 && plea >= 1 && n - plea >= 1, `${n} heals, ${plea} under Divine Plea`);
  });
}
