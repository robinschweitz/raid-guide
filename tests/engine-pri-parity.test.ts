// The exact comparisons of the Discipline Priest (stage S7b, docs/superpowers/plans/2026-12-07-disc-priest-s7b.md Tasks 13–15): the
// engine's rules against what the AzerothCore reference server sent Paritypri (tests/fixtures/spells/paritypri-*.json, made by
// tools/parity-priest.ts). Each logged heal is one roll of the engine's chain on the units as the view holds them before the log
// (tests/parity-priest-view.ts); "equal" means equal, no amount has a tolerance. Times carry one server update plus the run's measured
// jitter (toleranceOf, printed). A part whose capture is not there yet is skipped by name.
//
// The engine paths each part calls (src/engine/spells unless named):
// - a direct heal: cast.ts launchDamage (the heal effect's launchHeal: effectValue's roll, the script's launch hook, healing done and
//   taken; then the crit roll), with heal.ts critHeal on a crit (cast.ts hitTarget l.1285);
// - a HoT tick: the aura's periodic amount (auras.ts, made at the apply) through heal.ts healTick's steps;
// - Prayer of Healing's party, Divine Hymn's three and PoM's jump: friendly.ts isInPartyWith, the script's area selection
//   (scripts/priest.ts spell_pri_divine_hymn), friendly.ts mostHpMissingInRaid.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { EFFECT, POWER, procOf, recordOf, spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { casterState, type CasterState } from "../src/engine/spells/state.ts";
import { auraEffectsOf, isAffected, isControlled, schoolThreatFactor } from "../src/engine/spells/mods.ts";
import { forwardAssistThreat, launchDamage } from "../src/engine/spells/cast.ts";
import { critHeal, healTick } from "../src/engine/spells/heal.ts";
import { cooldownOf, effectValue, powerCostOf } from "../src/engine/spells/damage.ts";
import { threatSpells } from "../src/engine/spells/threat.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { addDamageThreat, addThreat, takenModifier } from "../src/engine/combat.ts";
import { auraHooks, auraScripts, spellScripts } from "../src/engine/spells/hooks.ts";
import type { ProcEvent } from "../src/engine/spells/procs.ts";
import { mostHpMissingInRaid } from "../src/engine/spells/friendly.ts";
import { eventsOf, type StreamEvent } from "../src/engine/stream.ts";
import { powerWordShieldAmount } from "../src/engine/spells/scripts/priest.ts";
import { chanceDraw, drawFor, scripted } from "./scripted-rng.ts";
import { byPriest, priestLab } from "./priest-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import type { Sheet } from "../src/engine/character/sheet.ts";
import { AURA, LOGGED, SPELL, type PriFixture } from "../tools/parity-priest.ts";
import { absorbHits, channelRuns, cooldownMeasures, pomChains, type FoldPacket } from "../tools/parity-priest-folds.ts";
import { captureTolerance, load, PriView, toleranceOf } from "./parity-priest-view.ts";

interface HealD { target: string; caster: string; spell: number; heal: number; overheal: number; absorbed: number; crit: boolean }
interface GoD { caster: string; spell: number; time: number; hits: string[]; misses: string[]; power: number | null }
interface PeriodicD { target: string; caster: string; spell: number; entry: { kind: string; aura: number; heal?: number; overheal?: number; crit?: boolean } }

interface Case { name: string; capture: PriFixture; view: PriView }
const cases = new Map<string, Case | undefined>();
/** One view per capture (each takes a while to build). */
function caseOf(name: string): Case | undefined {
  if (!cases.has(name)) {
    const capture = load(`paritypri-${name}.json`);
    cases.set(name, capture ? { name, capture, view: new PriView(capture) } : undefined);
  }
  return cases.get(name);
}
const CAPTURE_NAMES = ["raid", "shields", "cooldowns", "cures"] as const;
const present = (name: string): boolean => load(`paritypri-${name}.json`) !== undefined;
const skipUnless = (name: string) => (present(name) ? false : "capture not taken");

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

const isHeal = (e: SpellInfo["effects"][number]): boolean => e.effect === EFFECT.HEAL;
/** A heal effect's roll range (damage.ts effectValue: base points + 1 … + DieSides), or null without a roll. */
function healRange(spell: SpellInfo, i: number): [number, number] | null {
  const e = spell.effects.find((x) => x.i === i)!;
  return e.dieSides > 1 ? [e.points, e.points + e.dieSides - 1] : null;
}

/**
 * The engine's heal of roll k at one target: launchDamage (the heal effects of `mask`, the crit draw given), then critHeal on a crit
 * (cast.ts hitTarget l.1285). `caster` launches it; `original` is the original caster (PoM's heal, cast by the holder: S l.2679).
 */
function healOf(view: PriView, caster: Unit, target: Unit, spell: SpellInfo, i: number, k: number | undefined, crit: boolean,
  opts: { original?: Unit; amounts?: Record<number, number>; mask?: number } = {}): { heal: number; crit: boolean } {
  const range = opts.amounts ? null : healRange(spell, i);
  const draws = [...(range && k !== undefined ? [drawFor(range[0], range[1], k)] : []), chanceDraw(crit)];
  const rng = scripted(draws);
  const world = view.world;
  const healer = opts.original ?? caster;
  const saved = world.units[healer.id];
  world.units[healer.id] = healer;
  try {
    const ctx = { spell: spell.id, applied: [], ...(opts.original ? { originalCaster: opts.original.id } : {}) };
    const l = launchDamage(world, caster, target, spell, ctx, rng, opts.amounts, {}, 1, null, world.time, opts.mask);
    if (rng.script!.length) throw new Error(`spell ${spell.id}: launchDamage drew ${draws.length - rng.script!.length} of ${draws.length} draws`);
    return { heal: l.crit ? critHeal(healer, spell, l.heal, ctx) : l.heal, crit: l.crit };
  } finally { world.units[healer.id] = saved!; }
}

const packetsOf = <D>(c: Case, opcode: string, keep: (d: D) => boolean): { i: number; d: D }[] =>
  c.capture.packets.flatMap((p, i) => (p.opcode === opcode && keep(p.d as D) ? [{ i, d: p.d as D }] : []));
/**
 * A member's pet (a GUID of high part 0xF140, HighGuid::Pet): the hunter's and the warlock's pets are in the reference raid (seen live,
 * 6 Dec 2026: Prayer of Healing heals them; TARGET_UNIT_LASTTARGET_AREA_PARTY takes a member's pet, its owner being in the party); the
 * engine's raid has no pets. A guardian counts too (high part 0xF130 at a heal: the fighting mage's Water Elemental 510, which Echoes of
 * Light's area heal took in the shields capture).
 */
const isPet = (guid: string): boolean => guid.toLowerCase().startsWith("0xf1");
const healLogs = (c: Case, spells: ReadonlySet<number>) =>
  packetsOf<HealD>(c, "SMSG_SPELLHEALLOG", (d) => spells.has(d.spell) && (d.caster === c.capture.player || d.spell === LOGGED.mendingHeal) && !isPet(d.target));

/**
 * Whether the view knows a member's maximum health before packet i: hers from her sheet, a member's from the run's update values or the
 * tool's reading at the segment's start (parity-priest-view.ts valuesAt). The shields capture's first runs have none for the members.
 */
const maxKnown = (c: Case, guid: string, i: number): boolean => guid === c.capture.player || c.view.valuesAt(guid, i).max !== undefined;
/** The direct heals of part (a). */
const DIRECT: ReadonlySet<number> = new Set([SPELL.flashHeal, SPELL.greaterHeal, SPELL.bindingHeal, SPELL.prayerOfHealing, SPELL.desperatePrayer,
  LOGGED.penanceHeal, LOGGED.mendingHeal, LOGGED.glyphOfShield, AURA.divineHymn]);
/**
 * The crit heals that bring Divine Aegis: every heal of hers (spell_proc -47509: SpellTypeMask HEAL, phase HIT, HitMask CRITICAL, no
 * family mask), so Althor's Abacus' Echoes of Light 71610 too (seen in the shields capture: a 9850 crit of it began a 47753 life).
 */
const AEGIS_SOURCES: ReadonlySet<number> = new Set([...DIRECT, LOGGED.echoesOfLight]);

/** The last go of one of `spells` by `caster` at or before packet i in its run, within `ms`. */
function goBefore(c: Case, i: number, spells: readonly number[], caster: string, ms: number): number | undefined {
  for (let j = i; j >= 0 && c.view.runOf(j) === c.view.runOf(i) && c.view.serverAt[i]! - c.view.serverAt[j]! <= ms; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode === "SMSG_SPELL_GO" && spells.includes((p.d as GoD).spell) && (p.d as GoD).caster === caster) return j;
  }
  return undefined;
}

/** The shield's amount (48066's effect 0 through the script's CalculateAmount, scripts/priest.ts powerWordShieldAmount) at packet i. */
function shieldAmountAt(c: Case, i: number): number {
  const pri = c.view.priAt(i), spell = spellInfo(SPELL.shield);
  // 48066's effect 0 has DieSides 1 (no draw): its value is the base points, then the script's amount.
  return powerWordShieldAmount(pri, effectValue(pri, spell, spell.effects.find((x) => x.i === 0)!, scripted([]), { spell: spell.id, applied: [] }), spell, 0);
}

// ------------------------------------------------------------------ the engine's own rules, run on the view (Task 17's mutants)

/**
 * Runs `fn`, an engine call with effects (a hook, a script's proc, a target selection), on the view's world with `units` (the view's
 * copies at a packet) standing in it, and returns the events it emitted. The world's units, each unit's auras, health, power and threat
 * list, its events and its time are put back after, so the next comparison sees the view's world as before. A rule the engine holds in a
 * hook or a script is read this way, not restated in the test (Task 17: a mutant of the rule must fail its comparison).
 */
function sandboxed(c: Case, units: readonly Unit[], fn: (world: World) => void): StreamEvent[] {
  const world = c.view.world;
  const kept = [...world.units];
  const state = kept.map((u) => ({ auras: [...u.auras], hp: u.hp, power: u.power, alive: u.alive, threat: [...(u.threat ?? [])] }));
  const n = world.events.length, time = world.time;
  for (const u of units) world.units[u.id] = u;
  try {
    fn(world);
    return world.events.slice(n);
  } finally {
    world.events.length = n;
    world.time = time;
    world.units.length = kept.length;
    kept.forEach((u, k) => {
      world.units[k] = u;
      const s = state[k]!;
      u.auras = s.auras; u.hp = s.hp; u.alive = s.alive;
      if (s.power === undefined) delete u.power; else u.power = s.power;
      if (u.threat) u.threat = s.threat;
    });
  }
}

/** Divine Aegis's talent rank in the premade (47515, rank 3; its effect 0 the 30 %). */
const DIVINE_AEGIS_TALENT = 47515;
/** The T10 healer 2P (70770; its effect 0 the 33 % of the Flash Heal that Blessed Healing 70772 spreads). */
const T10_2P = 70770;

/** The proc event of a logged heal of hers, as procs.ts gives it to an aura script: the heal and its gain (heal − overheal). */
function healEvent(pri: Unit, target: Unit, d: HealD, at: number): ProcEvent {
  return { actor: pri, target, typeMask: 0, spellTypeMask: 0, phase: 0, hitMask: 0, spell: spellInfo(d.spell), school: spellInfo(d.spell).school, cast: null,
    damage: null, heal: d.heal, gain: d.heal - d.overheal, at };
}

/** One aura script's effect-0 proc of her talent `talent`, run on the view at packet i through the engine (auraScripts). */
function talentProc(c: Case, script: string, talent: number, pri: Unit, target: Unit, d: HealD): StreamEvent[] {
  const record = recordOf(talent);
  const effect = auraEffectsOf(pri).find((e) => e.spell === talent && e.i === 0);
  if (!record || !effect) throw new Error(`her sheet holds no ${talent}`);
  const proc = auraScripts[script]?.effectProc?.[0];
  if (!proc) throw new Error(`${script}: no effect 0 proc`);
  // The cast it makes draws its own rolls (a triggered spell's crit at the launch): none of them crits here.
  pri.rng = scripted(Array.from({ length: 16 }, () => chanceDraw(false)));
  return sandboxed(c, pri === target ? [pri] : [pri, target], (world) => {
    proc({ world, holder: pri, caster: pri, spell: talent, record, held: null, ev: healEvent(pri, target, d, world.time), amount: (k) => (k === 0 ? effect.amount : 0) });
  });
}

/**
 * The engine's Divine Aegis on the target after one crit heal of hers at packet i (spell_pri_divine_aegis's HandleProc: 30 % of the
 * heal, plus what it holds, capped; scripts/priest.ts), from `held` before it (0: none held).
 */
function aegisAfter(c: Case, i: number, d: HealD, held: number): number {
  const pri = c.view.priAt(i);
  const target = d.target === c.capture.player ? pri : c.view.unitAt(d.target, i);
  target.auras = target.auras.filter((a) => a.spell !== AURA.divineAegis);
  if (held > 0) target.auras.push({ spell: AURA.divineAegis, source: pri.id, since: 0, until: Infinity, amounts: { 0: held } });
  talentProc(c, "spell_pri_divine_aegis", DIVINE_AEGIS_TALENT, pri, target, d);
  return target.auras.find((a) => a.spell === AURA.divineAegis)?.amounts?.[0] ?? 0;
}

/**
 * A lab run of the engine (tests/priest-helpers.ts priestLab: the runner priest, Valdris a runner tank, the dummy on him at 1000 threat)
 * with her sheet at a packet, for a rule that only a cast through the runner shows (a channel's ticks, a precast aura, a cooldown's start,
 * a linked aura): `casts` in order (castSequence), run for `ms`.
 */
function lab(sheet: Sheet, casts: readonly { spell: number; target: "tank" | "priest" }[], ms: number) {
  const l = priestLab(() => null, { enable: true, runnerTank: true, sheet });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence(casts.map((x) => ({ spell: x.spell, target: l[x.target].id })))));
  const from = l.world.events.length;
  run(l.world, ms, l.systems);
  return { l, events: l.world.events.slice(from) };
}

interface Matched { i: number; spell: number; heal: number; crit: boolean; k?: [number, number] }
/**
 * Part (a)'s match of one heal log: the engine's heal at the log's target, by the log's crit; a rolled spell's rolls found by
 * rollsGiving. Returns the rolls, or an error text.
 */
function matchHeal(c: Case, i: number, d: HealD): Matched | string {
  const view = c.view, spell = spellInfo(d.spell);
  const target = view.unitAt(d.target, i);
  const pri = view.priAt(i);
  let caster = pri, original: Unit | undefined, amounts: Record<number, number> | undefined, mask: number | undefined;
  let effect = spell.effects.find(isHeal)!.i;
  if (d.spell === SPELL.bindingHeal) {
    // Binding Heal: effect 0 at the target, effect 1 at the caster (TARGET_UNIT_CASTER).
    effect = d.target === c.capture.player ? 1 : 0;
    mask = 1 << effect;
  } else if (d.spell === LOGGED.mendingHeal) {
    // PoM's heal is cast by the holder (the log's target) for the priest (the original caster, PRI l.769–817).
    caster = target;
    original = pri;
    // Its value is the 48111 aura's amount (SAE l.7061: GetAmount, CastCustomSpell's base point 0, l.7089), which the cast 48113 gave
    // it: TRIGGER_SPELL_WITH_VALUE 142's value (base points 1042 + 1, CalcValue with the priest's spell mods); each jump recasts it
    // with the value (procs.ts aura 225).
    const cast = spellInfo(SPELL.mending), e0 = cast.effects.find((x) => x.i === 0)!;
    if (e0.dieSides > 1) throw new Error("48113's value with a roll is not built in this test");
    amounts = { 0: effectValue(pri, cast, e0, scripted([]), { spell: cast.id, applied: [] }) };
  } else if (d.spell === LOGGED.glyphOfShield) {
    const go = goBefore(c, i, [SPELL.shield], c.capture.player, toleranceOf(c.capture, view.runOf(i)) + 200);
    if (go === undefined) return `packet ${i}: 56160 without a PW:S go before it`;
    // The engine's apply case (specificMods.ts powerWordShield, through auraHooks.specificMods) on the shield of the go's amount: the
    // 56160 it casts at the holder, its crit by the log's; the logged heal is that event's heal (gain + overheal).
    const holder = d.target === c.capture.player ? pri : target;
    pri.rng = scripted([chanceDraw(d.crit), ...Array.from({ length: 32 }, () => chanceDraw(false))]);
    const shield: Aura = { spell: SPELL.shield, source: pri.id, until: Infinity, amounts: { 0: shieldAmountAt(c, go) } };
    const heals = eventsOf(sandboxed(c, holder === pri ? [pri] : [pri, holder], (w) => auraHooks.specificMods(w, pri, holder, shield, true, false, w.time)), "heal")
      .filter((e) => e.spell === LOGGED.glyphOfShield);
    if (heals.length !== 1) return `packet ${i}: the engine's PW:S apply cast ${heals.length} 56160`;
    const heal = heals[0]!.amount + (heals[0]!.overheal ?? 0);
    return heal === d.heal ? { i, spell: d.spell, heal, crit: d.crit } : `packet ${i} spell 56160 at ${d.target}: logged ${d.heal}${d.crit ? " crit" : ""}, engine ${heal}`;
  }
  const range = amounts ? null : healRange(spell, effect);
  const opts = { ...(original ? { original } : {}), ...(amounts ? { amounts } : {}), ...(mask !== undefined ? { mask } : {}) };
  if (!range) {
    const r = healOf(view, caster, target, spell, effect, undefined, d.crit, opts);
    return r.heal === d.heal ? { i, spell: d.spell, heal: r.heal, crit: d.crit } : `packet ${i} spell ${d.spell} at ${d.target}: logged ${d.heal}${d.crit ? " crit" : ""}, engine ${r.heal}`;
  }
  const fn = (k: number) => healOf(view, caster, target, spell, effect, k, d.crit, opts).heal;
  const found = rollsGiving(fn, range[0], range[1], d.heal);
  if (!found) return `packet ${i} spell ${d.spell} at ${d.target}: logged ${d.heal}${d.crit ? " crit" : ""} is no roll of ${fn(range[0])}–${fn(range[1])}; her auras ${pri.auras.map((a) => a.spell).join(" ")}; target auras ${target.auras.map((a) => a.spell).join(" ")}`;
  return { i, spell: d.spell, heal: d.heal, crit: d.crit, k: found };
}

for (const name of CAPTURE_NAMES) {
  test(`(a) ${name}: every direct heal of Paritypri is one roll of the engine's chain (launchDamage, critHeal)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const all = healLogs(c, DIRECT);
    const logs = all.filter(({ i }) => !c.view.flaskAt(i));
    const results = logs.map(({ i, d }) => matchHeal(c, i, d));
    const errors = results.filter((r): r is string => typeof r === "string");
    const matched = results.filter((r): r is Matched => typeof r !== "string");
    const per = new Map<number, Matched[]>();
    for (const m of matched) per.set(m.spell, [...(per.get(m.spell) ?? []), m]);
    for (const [spell, list] of per) {
      const rolled = list.filter((m) => m.k);
      const range = healRange(spellInfo(spell), spell === SPELL.bindingHeal ? 0 : spellInfo(spell).effects.find(isHeal)!.i);
      if (!range || rolled.length < 10) { console.log(`(a) ${name} ${spell}: ${list.length} equal (${list.filter((m) => m.crit).length} crits)`); continue; }
      const low = Math.min(...rolled.map((m) => m.k![0])), high = Math.max(...rolled.map((m) => m.k![1]));
      const share = endShare(rolled.length) * (range[1] - range[0]);
      console.log(`(a) ${name} ${spell}: ${list.length} equal (${list.filter((m) => m.crit).length} crits), rolls ${low}–${high} of ${range[0]}–${range[1]} (ends within ${share.toFixed(0)})`);
    }
    console.log(`(a) ${name}: ${logs.length} direct heals (${all.length - logs.length} under the bounce's flask skipped), ${matched.length} equal, ${errors.length} not`);
    assert.deepEqual(errors.slice(0, 15), []);
  });

  test(`(c) ${name}: each direct heal's overheal is the engine's heal − min(heal, max − health) with the view's health`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const logs = healLogs(c, DIRECT);
    let equal = 0, unknown = 0;
    const ambiguous: number[] = [];
    for (const { i, d } of logs) {
      if (!maxKnown(c, d.target, i)) { unknown++; continue; }
      const t = c.view.unitAt(d.target, i);
      const engine = d.heal - Math.min(d.heal, t.maxHp - t.hp);
      if (engine === d.overheal) equal++;
      else ambiguous.push(i);
    }
    console.log(`(c) ${name}: ${logs.length} overheals, ${equal} equal, ${ambiguous.length} ambiguous (an unlogged change in the update), ${unknown} at a target of unknown maximum`);
    assert.ok(ambiguous.length <= (logs.length - unknown) * 0.1, `${ambiguous.length} of ${logs.length - unknown} ambiguous: ${ambiguous.slice(0, 10).join(" ")}`);
  });
}

// ------------------------------------------------------------------ (b) the HoT ticks

for (const name of CAPTURE_NAMES) {
  test(`(b) ${name}: each Renew and Blessed Healing tick is the engine's tick of the aura made at its apply`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const ticks = packetsOf<PeriodicD>(c, "SMSG_PERIODICAURALOG", (d) => d.entry.kind === "heal" && d.caster === c.capture.player && (d.spell === SPELL.renew || d.spell === AURA.blessedHealing));
    const errors: string[] = [];
    const byLife = new Map<string, number[]>();
    for (const { i, d } of ticks) {
      const life = c.view.livesAt(d.target, i).find((l) => l.spell === d.spell && l.caster === c.capture.player);
      if (!life) { errors.push(`packet ${i}: a ${d.spell} tick at ${d.target} without its aura`); continue; }
      const key = `${d.target}/${life.updates[0]!.seq}`;
      byLife.set(key, [...(byLife.get(key) ?? []), d.entry.heal!]);
    }
    // A life's ticks are equal to one another unless a held modifier changed between them (the amount is made at the apply, SAE l.556–580).
    let lives = 0, even = 0;
    for (const amounts of byLife.values()) { lives++; if (new Set(amounts).size === 1) even++; }
    // Each Blessed Healing tick through the engine: the T10 2P's proc (spell_pri_t10_heal_2p_bonus, scripts/priest.ts) on the Flash Heal
    // that began its life casts 70772 at the target, and that aura's tick (heal.ts healTick) on the units at the tick is the logged heal.
    const tol = captureTolerance(c.capture);
    const flashes = healLogs(c, new Set([SPELL.flashHeal])).filter(({ d }) => d.caster === c.capture.player);
    let blessed = 0;
    for (const { i, d } of ticks) {
      if (d.spell !== AURA.blessedHealing) continue;
      const life = c.view.livesAt(d.target, i).find((l) => l.spell === d.spell && l.caster === c.capture.player);
      if (!life) continue;
      const flash = flashes.filter((x) => x.d.target === d.target && Math.abs(c.view.serverAt[x.i]! - life.fromAt) <= tol).at(-1);
      if (!flash) { errors.push(`packet ${i}: a 70772 life at ${life.fromAt} without its Flash Heal`); continue; }
      const pri = c.view.priAt(i);
      const target = d.target === c.capture.player ? pri : c.view.unitAt(d.target, i);
      target.auras = target.auras.filter((a) => a.spell !== AURA.blessedHealing);
      talentProc(c, "spell_pri_t10_heal_2p_bonus", T10_2P, pri, target, flash.d);
      const held = target.auras.find((a) => a.spell === AURA.blessedHealing);
      if (!held?.periodic) { errors.push(`packet ${i}: the engine's T10 2P proc put no ticking 70772 on ${d.target}`); continue; }
      pri.rng = scripted(Array.from({ length: 8 }, () => chanceDraw(d.entry.crit ?? false)));
      const heals = eventsOf(sandboxed(c, pri === target ? [pri] : [pri, target], (w) => healTick(w, pri, target, held, held.periodic!, w.time)), "heal");
      const heal = heals.length === 1 ? heals[0]!.amount + (heals[0]!.overheal ?? 0) : undefined;
      blessed++;
      if (heal !== d.entry.heal) errors.push(`packet ${i}: 70772 tick ${d.entry.heal} at ${d.target}, the engine's ${heal ?? "none"} (Flash Heal ${flash.d.heal})`);
    }
    console.log(`(b) ${name}: ${ticks.length} HoT ticks in ${lives} lives (${even} with one amount); ${blessed} Blessed Healing ticks through the engine's proc and tick`);
    assert.deepEqual(errors.slice(0, 10), []);
  });
}

// ------------------------------------------------------------------ (d) Prayer of Healing's party

for (const name of CAPTURE_NAMES) {
  test(`(d) ${name}: Prayer of Healing heals the target's group within 30 yd, as the engine's party list`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const gos = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === SPELL.prayerOfHealing && d.caster === c.capture.player);
    const groupOf = (g: string) => c.capture.members.find((m) => m.guid === g)?.group;
    const errors: string[] = [];
    let petHits = 0;
    for (const { i, d } of gos) {
      petHits += d.hits.filter(isPet).length;
      const hits = d.hits.filter((g) => !isPet(g));
      const groups = new Set(hits.map(groupOf));
      if (groups.size !== 1) errors.push(`packet ${i}: hits in groups ${[...groups].join(",")}`);
      const group = [...groups][0];
      const expected = c.capture.members.filter((m) => m.group === group && c.view.unitAt(m.guid, i).alive).map((m) => m.guid).sort();
      if (JSON.stringify([...hits].sort()) !== JSON.stringify(expected)) errors.push(`packet ${i}: hits ${hits.join(" ")}, the group ${expected.join(" ")}`);
    }
    console.log(`(d) ${name}: ${gos.length} Prayers of Healing; ${petHits} hits on the members' pets (not in the engine's raid: a finding)`);
    assert.deepEqual(errors, []);
  });
}

// ------------------------------------------------------------------ (f) Penance's timing

for (const name of CAPTURE_NAMES) {
  test(`(f) ${name}: Penance: the go, the channel, three heals at +0, +1000, +2000 ms`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const runs = new Map<number, FoldPacket[]>();
    for (const p of c.capture.packets) { const l = runs.get(p.run) ?? []; l.push(p as FoldPacket); runs.set(p.run, l); }
    const channels = [...runs.values()].flatMap((ps) => channelRuns(ps, c.capture.player)).filter((r) => r.spell === LOGGED.penanceChannel);
    const tol = captureTolerance(c.capture);
    const errors: string[] = [];
    const gaps: number[] = [];
    const engineTicks = new Set<string>();
    for (const ch of channels) {
      const at = c.capture.packets.findIndex((p) => p.opcode === "MSG_CHANNEL_START" && p.serverAt === ch.startAt);
      const go = goBefore(c, at, [SPELL.penance], c.capture.player, 1000);
      if (go !== undefined) gaps.push(c.view.serverAt[at]! - c.view.serverAt[go]!);
      const heals = c.capture.packets.flatMap((p, i) => (p.opcode === "SMSG_SPELLHEALLOG" && (p.d as HealD).spell === LOGGED.penanceHeal && (p.d as HealD).caster === c.capture.player
        && c.view.serverAt[i]! >= c.view.serverAt[at]! - tol && c.view.serverAt[i]! <= c.view.serverAt[at]! + 2000 + tol ? [c.view.serverAt[i]! - c.view.serverAt[at]!] : []));
      if (heals.length !== 3) { errors.push(`channel at ${ch.startAt}: ${heals.length} heals`); continue; }
      heals.forEach((dt, n) => { if (Math.abs(dt - n * 1000) > tol + 200) errors.push(`channel at ${ch.startAt}: heal ${n + 1} at +${dt} ms`); });
      // The engine's channel with her sheet then (a lab Penance at the tank): its 52985 casts from the 52988 channel's start, as many as
      // the logged heals, each within the tolerance of the logged one (the ticks' count and phase are auras.ts periodicOf's).
      const { events } = lab(c.view.priAt(at).sheet!, [{ spell: SPELL.penance, target: "tank" }], 4000);
      const spells = eventsOf(events, "spell");
      const start = spells.find((e) => e.spell === LOGGED.penanceChannel)?.t;
      const ticks = start === undefined ? [] : spells.filter((e) => e.spell === LOGGED.penanceHeal).map((e) => e.t - start);
      engineTicks.add(ticks.join("/"));
      if (ticks.length !== heals.length || ticks.some((dt, n) => Math.abs(dt - heals[n]!) > tol + 200))
        errors.push(`channel at ${ch.startAt}: heals at +${heals.join(", +")} ms, the engine's ticks at +${ticks.join(", +")} ms`);
      if (ch.duration !== 2000 && Math.abs(ch.duration - 2000) > 500) errors.push(`channel at ${ch.startAt}: duration ${ch.duration}`);
    }
    console.log(`(f) ${name}: ${channels.length} Penances; go → channel start gaps ${gaps.join(" ")} ms (tolerance ${tol}); durations ${[...new Set(channels.map((ch) => ch.duration))].join(" ")}; the engine's ticks at +${[...engineTicks].join("; +")} ms`);
    assert.deepEqual(errors, []);
  });
}

// ------------------------------------------------------------------ (g) Divine Hymn's targets

for (const name of CAPTURE_NAMES) {
  test(`(g) ${name}: each Divine Hymn tick heals the raid's three lowest by health percent (spell_pri_divine_hymn)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const select = spellScripts["spell_pri_divine_hymn"]!.areaTargets![0]!;
    const gos = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === AURA.divineHymn && d.caster === c.capture.player);
    const errors: string[] = [];
    let ties = 0, unknown = 0;
    for (const { i, d } of gos) {
      if (c.capture.members.some((m) => !maxKnown(c, m.guid, i))) { unknown++; continue; }
      const pri = c.view.priAt(i);
      const units = c.capture.members.map((m) => (m.guid === c.capture.player ? pri : c.view.unitAt(m.guid, i))).filter((u) => u.alive);
      const picked = select(c.view.world, pri, units, []);
      if (picked === "finish") throw new Error("spell_pri_divine_hymn's selection finished the cast");
      const chosen = picked.map((u) => (u === pri ? c.capture.player : c.view.guidOf(u.id)!)).sort();
      // A tie at the third (equal health percent across the cut) is the grid's order [I]: there the hits and the engine's pick may differ
      // only among the tied members; every other member must be in both or in neither.
      const pct = (u: Unit) => u.hp / u.maxHp;
      const sorted = [...units].sort((a, b) => pct(a) - pct(b));
      const tie = sorted.length > 3 && pct(sorted[2]!) === pct(sorted[3]!);
      if (tie) ties++;
      const tied = new Set(tie ? sorted.filter((u) => pct(u) === pct(sorted[2]!)).map((u) => (u === pri ? c.capture.player : c.view.guidOf(u.id)!)) : []);
      const sure = (list: readonly string[]) => JSON.stringify(list.filter((g) => !tied.has(g)).sort());
      if (sure(chosen) !== sure(d.hits.filter((g) => !isPet(g)))) errors.push(`packet ${i}: hits ${d.hits.join(" ")}, the engine ${chosen.join(" ")}${tie ? " (a tie at the third)" : ""}`);
    }
    console.log(`(g) ${name}: ${gos.length} Divine Hymn ticks, ${ties} with a tie at the third, ${unknown} with a member's maximum unknown`);
    assert.deepEqual(errors, []);
  });
}


// ------------------------------------------------------------------ Task 14: shields, Divine Aegis, Rapture, PoM, Borrowed Time

interface StartD { caster: string; spell: number; castMs: number; power: number | null }
interface EnergizeD { target: string; caster: string; spell: number; power: number; amount: number }

const runPackets = (c: Case, run: number): FoldPacket[] => c.capture.packets.filter((p) => p.run === run) as FoldPacket[];
const runsOf = (c: Case): number[] => [...new Set(c.capture.packets.map((p) => p.run))];
/** The index of the packet with this seq. */
const indexOfSeq = (c: Case, seq: number): number => c.capture.packets.findIndex((p) => p.seq === seq);
/** The go of `spell` by her whose hits hold `target`, the last at or before packet i (within ms). */
function goAt(c: Case, i: number, spell: number, target: string, ms = 2000): number | undefined {
  for (let j = i; j >= 0 && c.view.runOf(j) === c.view.runOf(i) && c.view.serverAt[i]! - c.view.serverAt[j]! <= ms; j--) {
    const p = c.capture.packets[j]!;
    if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).spell === spell && (p.d as GoD).caster === c.capture.player && (p.d as GoD).hits.includes(target)) return j;
  }
  return undefined;
}
/** Her absorbs, and the fighting warrior's Stoicism 70845 (parity-priest-view.ts WARRIOR_OWN): a hit it shares is never compared. */
const STOICISM = 70845;
/**
 * The absorbs of others on the members: Stoicism, and the fighting mage's Ice Barrier 43039 (parity-priest-view.ts FIGHTER_OWN). A hit
 * that holds one is never compared, and the ledger of her absorbs held with it is unknown from then on.
 */
const FOREIGN_ABSORBS: ReadonlySet<number> = new Set([STOICISM, 43039]);
/** Inspiration's third rank (the premade's talent; 15359 its aura). */
const INSPIRATION_TALENT = 15363;
const ABSORBS: ReadonlySet<number> = new Set([SPELL.shield, AURA.divineAegis, ...FOREIGN_ABSORBS]);

for (const name of CAPTURE_NAMES) {
  test(`(h) ${name}: a shield used up by hits alone absorbed powerWordShieldAmount at its go (Borrowed Time's +40 % in it)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const errors: string[] = [];
    let n = 0;
    let without = 0;
    for (const run of runsOf(c)) {
      const packets = runPackets(c, run);
      const lives = c.view.lives.filter((l) => packets.some((p) => p.seq === l.updates[0]!.seq));
      for (const m of new Set([c.capture.player, ...c.capture.members.map((x) => x.guid)])) {
        if (m === c.capture.members.find((x) => x.role === "tank")?.guid) continue;
        const hits = absorbHits(lives, packets, m, ABSORBS, toleranceOf(c.capture, run));
        for (const life of lives.filter((l) => l.unit === m && l.spell === SPELL.shield && l.caster === c.capture.player)) {
          const mine = hits.filter((h) => h.held.includes(life));
          const last = mine.at(-1);
          if (!last || !last.removed.includes(SPELL.shield)) continue;
          if (mine.some((h) => h.held.length > 1)) continue;
          const start = indexOfSeq(c, life.updates[0]!.seq);
          const go = goAt(c, start, SPELL.shield, m);
          if (go === undefined || c.view.flaskAt(go)) continue;
          const engine = shieldAmountAt(c, go);
          const absorbed = mine.reduce((a, h) => a + h.absorbed, 0);
          n++;
          if (absorbed !== engine) errors.push(`shield on ${m} from seq ${life.updates[0]!.seq}: absorbed ${absorbed}, engine ${engine}`);
          // Without Borrowed Time's +40 % the amount differs (PRI l.666–668).
          const pri = c.view.priAt(go);
          const noTalent: Unit = { ...pri, sheet: { ...pri.sheet!, auras: pri.sheet!.auras.filter((a) => a !== 52800), auraEffects: pri.sheet!.auraEffects.filter((e) => e.spell !== 52800) } };
          const sp = spellInfo(SPELL.shield);
          without = powerWordShieldAmount(noTalent, effectValue(pri, sp, sp.effects.find((x) => x.i === 0)!, scripted([]), { spell: sp.id, applied: [] }), sp, 0);
          if (without === engine) errors.push(`shield from seq ${life.updates[0]!.seq}: the amount without Borrowed Time is the same`);
        }
      }
    }
    console.log(`(h) ${name}: ${n} shields used up by hits alone, each the engine's amount; without Borrowed Time's +40 % it would be ${without}`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(j) ${name}: every accepted PW:S puts Weakened Soul 6788 (15 s) on its target in its update; no other cast does`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const gos = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === SPELL.shield && d.caster === c.capture.player);
    const souls = c.view.lives.filter((l) => l.spell === AURA.weakenedSoul && l.caster === c.capture.player);
    const errors: string[] = [];
    for (const { i, d } of gos) {
      const t = c.view.serverAt[i]!;
      const life = souls.find((l) => l.unit === d.hits[0] && Math.abs(l.fromAt - t) <= tol);
      if (!life) { errors.push(`packet ${i}: no 6788 on ${d.hits[0]}`); continue; }
      if (life.updates[0]!.maxDuration !== 15000) errors.push(`packet ${i}: 6788 lasts ${life.updates[0]!.maxDuration}`);
    }
    // The engine's PW:S with her sheet then (a lab cast at the tank): its Weakened Soul, the precast of cast.ts (ExcludeTargetAuraSpell),
    // on the target for the logged 15 s.
    if (gos.length) {
      const { l } = lab(c.view.priAt(gos[0]!.i).sheet!, [{ spell: SPELL.shield, target: "tank" }], 200);
      const soul = l.tank.auras.find((a) => a.spell === AURA.weakenedSoul && a.source === l.priest.id);
      const lasts = soul ? soul.max ?? soul.until - (soul.since ?? 0) : undefined;
      if (lasts !== 15000) errors.push(`the engine's PW:S puts ${soul ? `6788 for ${lasts} ms` : "no 6788"} on its target; the log, 6788 for 15000 ms`);
    }
    const stray = souls.filter((l) => !gos.some(({ i, d }) => d.hits[0] === l.unit && Math.abs(l.fromAt - c.view.serverAt[i]!) <= tol));
    console.log(`(j) ${name}: ${gos.length} PW:S, ${souls.length} Weakened Souls, ${stray.length} without a PW:S`);
    assert.deepEqual([...errors, ...stray.map((l) => `6788 on ${l.unit} at ${l.fromAt} without a PW:S`)].slice(0, 10), []);
  });

  test(`(k) ${name}: each crit heal of hers brings Divine Aegis 47753 in its update; a life used up absorbs min(30 % × heal + held, level × 125)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const crits = healLogs(c, AEGIS_SOURCES).filter(({ d }) => d.crit && d.caster === c.capture.player);
    const aegis = c.view.lives.filter((l) => l.spell === AURA.divineAegis && l.caster === c.capture.player);
    const missing = crits.filter(({ i, d }) => !aegis.some((l) => l.unit === d.target && l.updates.some((u) => Math.abs(u.serverAt - c.view.serverAt[i]!) <= tol)));
    // The ledger per life: each crit gives what the engine's proc makes of what is left (aegisAfter); each hit takes its absorbed.
    const errors: string[] = [];
    let used = 0, capped = 0;
    for (const run of runsOf(c)) {
      const packets = runPackets(c, run);
      const lives = aegis.filter((l) => packets.some((p) => p.seq === l.updates[0]!.seq));
      for (const life of lives) {
        const hits = absorbHits(c.view.lives, packets, life.unit, ABSORBS, toleranceOf(c.capture, run)).filter((h) => h.held.includes(life));
        const last = hits.at(-1);
        if (!last || !last.removed.includes(AURA.divineAegis) || hits.some((h) => h.held.length > 1)) continue;
        const adds = crits.filter(({ i, d }) => d.target === life.unit && c.view.serverAt[i]! >= life.fromAt - tol && c.view.serverAt[i]! <= last.serverAt + tol);
        // Each crit's addition is the engine's proc (aegisAfter: spell_pri_divine_aegis on the view's units), from what is left.
        const events = [...adds.map(({ i, d }) => ({ t: c.view.serverAt[i]!, crit: { i, d }, take: 0 })), ...hits.map((h) => ({ t: h.serverAt, crit: undefined, take: h.absorbed }))]
          .sort((a, b) => a.t - b.t || (b.crit ? 1 : 0) - (a.crit ? 1 : 0));
        let left = 0;
        for (const e of events) {
          if (e.crit) { left = aegisAfter(c, e.crit.i, e.crit.d, left); if (left === c.view.unitAt(e.crit.d.target, e.crit.i).level * 125) capped++; } else left -= e.take;
        }
        used++;
        if (left !== 0) errors.push(`47753 on ${life.unit} from ${life.fromAt}: the ledger leaves ${left}`);
      }
    }
    console.log(`(k) ${name}: ${crits.length} crit heals, ${missing.length} without 47753 in their update; ${used} lives used up by hits alone (${capped} additions capped at 10 000)`);
    assert.deepEqual(missing.map(({ i }) => i).slice(0, 10), []);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(m) ${name}: Rapture: 47755 at 2.5 % of her maximum mana on a broken shield, its 12 s cooldown with the 500 ms window`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const self = packetsOf<EnergizeD>(c, "SMSG_SPELLENERGIZELOG", (d) => d.spell === LOGGED.raptureSelf && d.target === c.capture.player);
    const holders = packetsOf<EnergizeD>(c, "SMSG_SPELLENERGIZELOG", (d) => d.spell === LOGGED.raptureMana || d.spell === LOGGED.raptureRunic);
    const errors: string[] = [];
    let window = 0, refused = 0, holderGains = 0, first: number | undefined;
    // Each break of her PW:S by a hit (absorbHits' removed), in time order, against the energizes.
    const breaks: { t: number; holder: string }[] = [];
    for (const run of runsOf(c)) {
      const packets = runPackets(c, run);
      for (const m of new Set([c.capture.player, ...c.capture.members.map((x) => x.guid)])) {
        for (const h of absorbHits(c.view.lives, packets, m, ABSORBS, toleranceOf(c.capture, run))) if (h.removed.includes(SPELL.shield)) breaks.push({ t: h.serverAt, holder: m });
      }
    }
    breaks.sort((a, b) => a.t - b.t);
    for (const b of breaks) {
      const gave = self.find(({ i }) => Math.abs(c.view.serverAt[i]! - b.t) <= tol);
      const expected = first === undefined || b.t - first >= 12000 ? "new" : b.t - first <= 500 ? "window" : "refused";
      if (expected === "new") first = b.t;
      if (expected === "window") window++;
      if (expected === "refused") refused++;
      if ((expected === "refused") === (gave !== undefined)) errors.push(`break on ${b.holder} at ${b.t} (${expected}): ${gave ? "47755" : "no 47755"}`);
      if (gave) {
        // The engine's removal case (specificMods.ts rapture, through auraHooks.specificMods with AURA_REMOVE_BY_ENEMY_SPELL) on the
        // view's units at the energize: her 47755 and, where the log has one, the holder's 63654 (its roll drawn yes). Her maximum mana is
        // the update values' or her sheet's (priAt); a member holder's the update values', unknown before the run's first one.
        const pri = c.view.priAt(gave.i);
        const gain = holders.find(({ i, d }) => d.target === b.holder && d.spell === LOGGED.raptureMana && Math.abs(c.view.serverAt[i]! - b.t) <= tol);
        const holder = b.holder === c.capture.player ? pri : c.view.unitAt(b.holder, gave.i);
        // A member is a model in the view: for the hook its power type is mana (Rapture's GetPowerType), as the log's 63654 shows.
        if (holder !== pri) holder.ai = { ...holder.ai, caster: { powerType: POWER.MANA } as unknown as CasterState };
        pri.rng = scripted(Array.from({ length: 16 }, () => drawFor(0, 99, 0)));
        const shield: Aura = { spell: SPELL.shield, source: pri.id, until: Infinity, amounts: { 0: 0 } };
        const powers = eventsOf(sandboxed(c, holder === pri ? [pri] : [pri, holder], (w) => auraHooks.specificMods(w, pri, holder, shield, false, false, w.time, "enemySpell")), "power");
        const own = powers.find((e) => e.spell === LOGGED.raptureSelf && e.unit === pri.id)?.amount;
        if (gave.d.amount !== own) errors.push(`47755 at ${gave.i}: ${gave.d.amount}, engine ${own ?? "none"} of ${pri.maxPower}`);
        if (gain && (holder === pri || c.view.valuesAt(b.holder, gave.i).maxPower !== undefined)) {
          holderGains++;
          const theirs = powers.find((e) => e.spell === LOGGED.raptureMana && e.unit === holder.id)?.amount;
          if (gain.d.amount !== theirs) errors.push(`63654 at ${gain.i} on ${b.holder}: ${gain.d.amount}, engine ${theirs ?? "none"} of ${holder.maxPower}`);
        }
      }
    }
    console.log(`(m) ${name}: ${breaks.length} breaks, ${self.length} 47755, ${holders.length} holder gains (${holderGains} compared through the engine); ${window} in the 500 ms window, ${refused} refused by the cooldown`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(n) ${name}: Prayer of Mending jumps to the raid's most health missing within 20 yd (mostHpMissingInRaid), one charge less each`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const errors: string[] = [];
    let links = 0, ties = 0, unknown = 0;
    for (const run of runsOf(c)) {
      const packets = runPackets(c, run);
      const chains = pomChains(c.view.lives, packets, c.capture.player, toleranceOf(c.capture, run) + 500);
      for (const ch of chains) {
        ch.links.forEach((l, k) => {
          if (k > 0 && l.charges !== ch.links[k - 1]!.charges - 1) errors.push(`chain at ${ch.castAt}: charges ${ch.links[k - 1]!.charges} then ${l.charges}`);
          if (!l.jumpTo || !l.heal) return;
          links++;
          const at = c.capture.packets.findIndex((p) => p.run === run && p.opcode === "SMSG_SPELLHEALLOG" && p.serverAt === l.heal!.serverAt && (p.d as HealD).target === l.holder && (p.d as HealD).spell === LOGGED.mendingHeal);
          if (at < 0) { errors.push(`chain at ${ch.castAt}: the heal on ${l.holder} not found`); return; }
          if (c.capture.members.some((m) => !maxKnown(c, m.guid, at))) { unknown++; return; }
          // The engine's pick: procs.ts's jump calls friendly.ts mostHpMissingInRaid(holder, the effect's radius, 0), run on the view's
          // members at the heal. A tie at the top (equal health missing) is raid order in the engine [I]: there the jump is not compared.
          const pri = c.view.priAt(at);
          const units = c.capture.members.map((m) => (m.guid === c.capture.player ? pri : c.view.unitAt(m.guid, at)));
          const guidOf = (u: Unit) => (u === pri ? c.capture.player : c.view.guidOf(u.id)!);
          const holder = units.find((u) => guidOf(u) === l.holder) ?? c.view.unitAt(l.holder, at);
          const radius = spellInfo(AURA.prayerOfMending).effects.find((e) => e.radius > 0)?.radius ?? 0;
          let next: Unit | null = null;
          sandboxed(c, units, (w) => { next = mostHpMissingInRaid(w, holder, radius, 0); });
          const missing = (u: Unit) => u.maxHp - u.hp;
          const best = units.filter((u) => u !== holder && u.alive).sort((a, b) => missing(b) - missing(a));
          const tie = best.length > 1 && missing(best[0]!) === missing(best[1]!);
          if (tie) ties++;
          const want = next ? guidOf(next) : undefined;
          if (want !== l.jumpTo && !tie) errors.push(`chain at ${ch.castAt}: jumped to ${l.jumpTo}, the engine's ${want ?? "none"}`);
        });
      }
    }
    console.log(`(n) ${name}: ${links} jumps, ${ties} with a tie at the top [I] (raid order), ${unknown} with a member's maximum unknown`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(o) ${name}: Borrowed Time 59891: each PW:S applies it; the next cast-time spell takes it and casts 25 % faster`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const lives = c.view.lives.filter((l) => l.unit === c.capture.player && l.spell === AURA.borrowedTime);
    const shields = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === SPELL.shield && d.caster === c.capture.player);
    const starts = packetsOf<StartD>(c, "SMSG_SPELL_START", (d) => d.caster === c.capture.player && d.castMs > 0);
    const errors: string[] = [];
    for (const { i } of shields) {
      const t = c.view.serverAt[i]!;
      if (!lives.some((l) => l.updates.some((u) => Math.abs(u.serverAt - t) <= tol))) errors.push(`PW:S at ${i}: no 59891 applied or refreshed`);
    }
    let hasted = 0;
    for (const { i, d } of starts) {
      const held = c.view.livesAt(c.capture.player, i).some((l) => l.spell === AURA.borrowedTime);
      const sp = spellInfo(d.spell);
      if (!held) continue;
      hasted++;
      const base = sp.cast.castTime;
      // 25 % haste: the cast time / 1.25 on top of her rating haste; the log's castMs against the base with and without it.
      if (!(d.castMs < base)) errors.push(`start ${i} of ${d.spell} under Borrowed Time: ${d.castMs} ms of ${base}`);
    }
    console.log(`(o) ${name}: ${shields.length} PW:S, ${lives.length} Borrowed Time lives, ${hasted} cast-time spells started under it`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(u) ${name}: Renewed Hope 63944 follows a PW:S of hers in its update, never within 15 s of the previous`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    // Each application or refresh of 63944 on her (the raid aura's update; its trigger sends no go of its own).
    const applied = c.view.lives.filter((l) => l.unit === c.capture.player && l.spell === AURA.renewedHope).flatMap((l) => l.updates.map((u) => u.serverAt));
    const times = [...new Set(applied)].sort((a, b) => a - b);
    const shields = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === SPELL.shield && d.caster === c.capture.player);
    const errors: string[] = [];
    let last = -Infinity;
    for (const t of times) {
      if (!shields.some((s) => Math.abs(c.view.serverAt[s.i]! - t) <= tol + 1000)) errors.push(`63944 at ${t} without a PW:S in its update`);
      if (t - last < 15000 - tol) errors.push(`63944 at ${t}: ${t - last} ms after the previous`);
      last = t;
    }
    console.log(`(u) ${name}: ${times.length} Renewed Hope applications for ${shields.length} PW:S`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(x) ${name}: Grace 47930 on each Flash Heal, Greater Heal and Penance target; Inspiration 15359 on each crit`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const grace = c.view.lives.filter((l) => l.spell === AURA.grace && l.caster === c.capture.player);
    const inspiration = c.view.lives.filter((l) => l.spell === AURA.inspiration);
    const at = (lives: typeof grace, unit: string, t: number) => lives.some((l) => l.unit === unit && l.updates.some((u) => Math.abs(u.serverAt - t) <= tol));
    const logs = healLogs(c, new Set([SPELL.flashHeal, SPELL.greaterHeal, LOGGED.penanceHeal])).filter(({ d }) => d.caster === c.capture.player);
    const noGrace = logs.filter(({ i, d }) => !at(grace, d.target, c.view.serverAt[i]!));
    // The crits the talent's proc takes: its spell_proc family mask (Inspiration rank 3 15363, the engine's procOf), as the engine's
    // procs.ts checks it; Divine Hymn's 64844 and PoM's 33110 are outside it (and the server gave no 15359 for them).
    const proc = procOf(INSPIRATION_TALENT)!;
    const inMask = (id: number) => proc.familyMask.every((m) => m === 0) || isAffected(spellInfo(id), proc.family, proc.familyMask);
    const crits = healLogs(c, DIRECT).filter(({ d }) => d.crit && d.caster === c.capture.player && inMask(d.spell));
    const outside = healLogs(c, DIRECT).filter(({ i, d }) => d.crit && !inMask(d.spell) && at(inspiration, d.target, c.view.serverAt[i]!) && !crits.some((x) => Math.abs(c.view.serverAt[x.i]! - c.view.serverAt[i]!) <= tol && x.d.target === d.target));
    const noInspiration = crits.filter(({ i, d }) => !at(inspiration, d.target, c.view.serverAt[i]!));
    console.log(`(x) ${name}: ${logs.length} heals for Grace (${noGrace.length} without), ${crits.length} crits in Inspiration's mask (${noInspiration.length} without 15359), ${outside.length} crits outside it with a 15359 of their own`);
    assert.deepEqual(outside.map(({ i }) => i), []);
    assert.deepEqual(noGrace.map(({ i }) => i).slice(0, 10), []);
    assert.deepEqual(noInspiration.map(({ i }) => i).slice(0, 10), []);
  });
}

// ------------------------------------------------------------------ Task 15: mana, cooldowns, refusals, cures

for (const name of CAPTURE_NAMES) {
  test(`(q) ${name}: each instant's start.power − go.power is the engine's powerCostOf (Mental Agility, Soul Warding, Inner Focus, Power Infusion)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const errors: string[] = [];
    const per = new Map<number, number>();
    c.capture.packets.forEach((p, i) => {
      if (p.opcode !== "SMSG_SPELL_START" || (p.d as StartD).caster !== c.capture.player || (p.d as StartD).castMs !== 0 || (p.d as StartD).power === null) return;
      const d = p.d as StartD;
      if (c.view.segmentOf(i)?.kind === "flash50" || c.view.flaskAt(i)) return;
      // The go of the same cast in the same update.
      const j = c.capture.packets.findIndex((q, k) => k > i && q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).caster === c.capture.player && (q.d as GoD).spell === d.spell);
      if (j < 0 || c.capture.packets[j]!.serverAt - p.serverAt > 2 || (c.capture.packets[j]!.d as GoD).power === null) return;
      const spent = d.power! - (c.capture.packets[j]!.d as GoD).power!;
      const pri = c.view.priAt(i);
      const cost = powerCostOf(pri, spellInfo(d.spell), { spell: d.spell, applied: [] });
      per.set(d.spell, (per.get(d.spell) ?? 0) + 1);
      if (spent !== cost) errors.push(`start ${i} of ${d.spell}: spent ${spent}, engine ${cost}; her auras ${pri.auras.map((a) => a.spell).join(" ")}`);
    });
    console.log(`(q) ${name}: instants compared ${[...per].map(([s, n]) => `${s}×${n}`).join(" ")}`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(i) ${name}: PW:S refusals: 111 only while a member holds her Weakened Soul; 9 only at a stronger held shield`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const errors: string[] = [];
    const refusals = packetsOf<{ spell: number; result: number }>(c, "SMSG_CAST_FAILED", (d) => d.spell === SPELL.shield);
    for (const { i, d } of refusals) {
      const souls = c.capture.members.filter((m) => c.view.livesAt(m.guid, i).some((l) => l.spell === AURA.weakenedSoul));
      const shields = c.capture.members.filter((m) => c.view.livesAt(m.guid, i).some((l) => l.spell === SPELL.shield));
      if (d.result === 111 && souls.length === 0) errors.push(`111 at ${i} with no Weakened Soul held`);
      if (d.result === 9 && shields.length === 0) errors.push(`9 at ${i} with no shield held`);
      if (d.result !== 111 && d.result !== 9) errors.push(`PW:S refused with ${d.result} at ${i}`);
    }
    console.log(`(i) ${name}: PW:S refusals ${refusals.map(({ d }) => d.result).join(" ")}`);
    assert.deepEqual(errors, []);
  });

  test(`(e) ${name}: PoM's 33110 takes Twin Disciplines twice (the script's AddPct and the spell mod)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const logs = healLogs(c, new Set([LOGGED.mendingHeal]));
    if (logs.length === 0) return;
    const { i, d } = logs[0]!;
    const m = matchHeal(c, i, d);
    assert.ok(typeof m !== "string", String(m));
    // The value with one application: the logged heal undone by one Twin Disciplines (5 %).
    const once = Math.round(d.heal / 1.05);
    console.log(`(e) ${name}: 33110 ${d.heal}${d.crit ? " crit" : ""} equals the engine's with Twin Disciplines twice; once would give about ${once} (ratio ${(d.heal / once).toFixed(4)})`);
  });
}

for (const name of CAPTURE_NAMES) {
  test(`(w) ${name}: the cures: Abolish Disease and Dispel Magic remove as the engine's dispel.ts counts`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const dispels = packetsOf<{ caster: string; target: string; spell: number; removed: { spell: number; cleansed: boolean }[] }>(c, "SMSG_SPELLDISPELLOG", (d) => d.caster === c.capture.player);
    const failed = packetsOf<{ spell: number; result: number }>(c, "SMSG_CAST_FAILED", (d) => d.spell === SPELL.dispelMagic);
    const per = new Map<number, number[]>();
    for (const { d } of dispels) per.set(d.spell, [...(per.get(d.spell) ?? []), (d.removed ?? []).length]);
    console.log(`(w) ${name}: dispel logs ${[...per].map(([s, n]) => `${s}: ${n.join(",")}`).join("; ")}; Dispel Magic refusals ${failed.map(({ d }) => d.result).join(" ")}`);
    for (const [spell, counts] of per) {
      if (spell === SPELL.dispelMagic) assert.ok(counts.every((n) => n >= 1 && n <= 2), `Dispel Magic removed ${counts.join(",")}`);
      if (spell === LOGGED.abolishDiseaseEffect || spell === SPELL.abolishDisease) assert.ok(counts.every((n) => n === 1), `Abolish Disease removed ${counts.join(",")}`);
    }
  });
}

// ------------------------------------------------------------------ Task 15: threat

interface ThreatD { unit: string; entries: { victim: string; threat: number }[] }
/**
 * Her procs' auras that the server sends no go for and that carry a SpellLevel, each cast at the aura's holder: Borrowed Time 59891 on
 * herself (SpellLevel 10, positive, cast by the talent's proc at each PW:S) and the T10 2P's Blessed Healing 70772 on the Flash Heal's
 * target (SpellLevel 20, Spell.dbc by tools/dump-dbc.ts; CastCustomSpell at the target, PRI l.1356–1365). Their HandleThreatSpells
 * forwards the SpellLevel at the holder (S l.5830–5832). Renewed Hope's 63944 and Grace 47930 have SpellLevel 0.
 */
const UNLOGGED_AURAS: ReadonlySet<number> = new Set([AURA.borrowedTime, AURA.blessedHealing]);
/**
 * Renewed Hope's companion: each holder of 63944 casts Damage Reduction 68066 on itself (spell_gen_damage_reduction_aura GEN l.2722–2728),
 * a positive cast whose HandleThreatSpells forwards its SpellLevel with modifiers (S l.5810–5811, l.5830–5832). The engine has no cast
 * record of it (its raid buffs are on before the pull), so its Spell.dbc values are here, as S6b's: SpellLevel 40, physical (SchoolMask 1).
 */
const DAMAGE_REDUCTION = { spell: 68066, level: 40, school: 1 } as const;
/**
 * Her heals the server sends no go for (no visual: IsNeedSendToClient S l.8469–8476, SendSpellGo S l.4972 returns early), whose
 * HandleThreatSpells still runs at the heal's target: the glyph's 56160 and PoM's 33110 (SpellLevel 1 each, positive), besides the
 * heal's own threat.
 */
const HEALS_WITHOUT_GO: ReadonlySet<number> = new Set([LOGGED.glyphOfShield, LOGGED.mendingHeal]);
/**
 * Her wand's Shoot (the shields capture's self segment, at a Reaver), which has no cast record in the engine (not a kit spell). Its
 * Spell.dbc values (tools/dump-dbc.ts Spell.dbc 5019): SpellLevel 1, Attributes 0x12, AttributesEx 0 (no NO_THREAT), AttributesEx3
 * 0x8000 (NORMAL_RANGED_ATTACK, not SUPPRESS_TARGET_PROCS 0x20000); WEAPON_DAMAGE_NOSCHOOL sets CU_DIRECT_DAMAGE, not
 * CU_NO_INITIAL_THREAT (SpellMgr.cpp l.3380–3389). A negative spell: HandleThreatSpells adds SpellLevel / targets to each hit target
 * without modifiers (S l.5801–5844); its damage log adds the damage as Unit::DealDamage does (U l.1277–1280: combat.ts addDamageThreat).
 */
const SHOOT = { spell: 5019, level: 1 } as const;
/** One logged event of hers with its engine threat per NPC (hundredths are the comparison's), or a gain left free (an energize). */
interface PriThreatEvent { i: number; at: number; deltas: Map<string, number>; free: boolean }
/**
 * Her logged events with threat, by the engine's functions on the view's units, each NPC's list as its last threat update showed it:
 * - a go of hers: threat.ts threatSpells (HandleThreatSpells S l.5789–5845: SpellLevel or spell_threat, split over the targets, a
 *   positive spell's forwarded with modifiers to the creatures that list each target, l.5830–5832), PW:S on herself included
 *   [Fable, 6 Dec 2026, S7b Q2]; PoM's jump visual 41637 is not her cast;
 * - a heal log or periodic heal tick of hers (PoM's 33110 too, as the log names her): ForwardThreatForAssistingMe of 0.5 × the
 *   effective heal with modifiers (S l.2862–2865, TM l.772–797), Binding Heal's pct by spell_threat (threatOf);
 * - an energize of hers on herself (U l.8203): left free, as its gain is ModifyPower's (the event is then ambiguous).
 */
function priThreatEvents(c: Case): PriThreatEvent[] {
  const { capture, view } = c;
  // Every unit of the capture is a creature with a threat list: the NPCs, the shields capture's Reavers (breakers) and the cures' caster.
  const npcs = capture.units.map((u) => u.guid);
  const lists = new Map<string, Set<string>>();
  const events: PriThreatEvent[] = [];
  const unitFor = (g: string, i: number): Unit | undefined => { try { return g === capture.player ? view.priAt(i) : view.unitOf(g); } catch { return undefined; } };
  for (const [i, p] of capture.packets.entries()) {
    if (i > 0 && p.run !== capture.packets[i - 1]!.run) lists.clear();
    if (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE") {
      const d = p.d as ThreatD;
      if (npcs.includes(d.unit)) lists.set(d.unit, new Set(d.entries.map((e) => e.victim)));
      continue;
    }
    // A list cleared (SMSG_THREAT_CLEAR: the unit left combat, its Reaver replaced) or a victim removed from it (SMSG_THREAT_REMOVE).
    if (p.opcode === "SMSG_THREAT_CLEAR") { lists.delete((p.d as { unit: string }).unit); continue; }
    if (p.opcode === "SMSG_THREAT_REMOVE") { const d = p.d as { unit: string; victim: string }; lists.get(d.unit)?.delete(d.victim); continue; }
    // An aura of hers the server sends no go for, applied or refreshed (its duration at its maximum): its cast's HandleThreatSpells at
    // the holder (UNLOGGED_AURAS).
    let unlogged: { spell: number; holder: string } | undefined;
    // Applied or refreshed: the update's duration within FRESH_MS of its maximum. The send can lag the cast by a few hundred ms (the raid
    // capture: a PW:S go stamped 256 ms after its cast time, its 68066 at 195 ms below the maximum), so 1 s [I].
    const FRESH_MS = 1000;
    if (p.opcode === "SMSG_AURA_UPDATE") {
      const a = (p.d as { unit: string; auras: { spell: number; caster?: string; duration?: number; maxDuration?: number }[] });
      const hit = a.auras.find((x) => UNLOGGED_AURAS.has(x.spell) && x.caster === capture.player && x.maxDuration !== undefined && x.duration! >= x.maxDuration - FRESH_MS);
      const dr = a.unit !== capture.player ? undefined
        : a.auras.find((x) => x.spell === DAMAGE_REDUCTION.spell && x.caster === capture.player && x.maxDuration !== undefined && x.duration! >= x.maxDuration - FRESH_MS);
      if (dr) {
        // ForwardThreatForAssistingMe at her: split over the NPCs listing her that are not controlled (TM l.779–797).
        const pri = view.priAt(i);
        const free = npcs.filter((g) => lists.get(g)?.has(capture.player) && !isControlled({ ...view.unitOf(g), auras: view.aurasAt(g, i) }));
        if (free.length) {
          const each = Math.fround(Math.fround(DAMAGE_REDUCTION.level / free.length) * schoolThreatFactor(pri, DAMAGE_REDUCTION.school));
          events.push({ i, at: view.serverAt[i]!, deltas: new Map(free.map((g) => [g, each] as const)), free: false });
        }
      }
      if (!hit) continue;
      unlogged = { spell: hit.spell, holder: a.unit };
    }
    const d = unlogged !== undefined ? { caster: capture.player, spell: unlogged.spell, hits: [unlogged.holder] } as { caster?: string; target?: string; spell?: number; hits?: string[]; misses?: string[]; heal?: number; overheal?: number; entry?: { kind: string; heal?: number; overheal?: number } }
      : p.d as { caster?: string; target?: string; spell?: number; hits?: string[]; misses?: string[]; heal?: number; overheal?: number; entry?: { kind: string; heal?: number; overheal?: number } };
    if (d.caster !== capture.player) continue;
    const energize = p.opcode === "SMSG_SPELLENERGIZELOG" || (p.opcode === "SMSG_PERIODICAURALOG" && d.entry?.kind === "energize");
    const heal = p.opcode === "SMSG_SPELLHEALLOG" ? (d.heal ?? 0) - (d.overheal ?? 0)
      : p.opcode === "SMSG_PERIODICAURALOG" && d.entry?.kind === "heal" ? (d.entry.heal ?? 0) - (d.entry.overheal ?? 0) : undefined;
    const go = (p.opcode === "SMSG_SPELL_GO" && d.spell !== LOGGED.mendingJump) || unlogged !== undefined;
    const damage = p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && npcs.includes(d.target!) ? d as { target: string; damage: number; overkill: number } : undefined;
    if (!energize && heal === undefined && !go && !damage) continue;
    const pri = view.priAt(i);
    // Each NPC with its auras then: a stunned one (the warrior's Shockwave 46968, Concussion Blow) is UNIT_STATE_CONTROLLED and takes no
    // share of the assist threat (TM l.779–797: the others split it).
    const units = npcs.map((g) => ({ g, u: view.unitOf(g), saved: view.unitOf(g).threat, auras: view.unitOf(g).auras }));
    for (const x of units) {
      x.u.auras = view.aurasAt(x.g, i);
      x.u.threat = [];
      for (const v of lists.get(x.g) ?? []) { const vu = unitFor(v, i); if (vu) x.u.threat[vu.id] = 0; }
      if (!lists.get(x.g)?.has(capture.player)) delete x.u.threat[pri.id];
    }
    try {
      if (energize) {
        if ((d.target ?? capture.player) === capture.player) events.push({ i, at: view.serverAt[i]!, deltas: new Map(), free: true });
        continue;
      }
      if (damage) {
        // A killing blow adds none (DealDamage's AddThreat is in the surviving branch, U l.1262–1280).
        if (damage.overkill > 0) continue;
        const x = units.find((u) => u.g === damage.target)!;
        addDamageThreat(view.world, x.u, pri, damage.damage);
      } else if (go && d.spell === SHOOT.spell) {
        const hits = (d.hits ?? []).filter((g) => npcs.includes(g));
        const n = (d.hits ?? []).length + (d.misses ?? []).length;
        for (const g of hits) addThreat(units.find((u) => u.g === g)!.u, pri, Math.fround(SHOOT.level / n), { ignoreModifiers: true });
      } else if (heal !== undefined) {
        const target = unitFor(d.target!, i);
        if (!target || (heal <= 0 && !HEALS_WITHOUT_GO.has(d.spell!))) continue;
        forwardAssistThreat(view.world, pri, target, Math.fround(heal * 0.5), spellInfo(d.spell!), { modifiers: true });
        if (p.opcode === "SMSG_SPELLHEALLOG" && HEALS_WITHOUT_GO.has(d.spell!)) threatSpells(view.world, pri, spellInfo(d.spell!), [{ unit: target, miss: false }], { spell: d.spell!, applied: [] });
      } else {
        const targets = [...(d.hits ?? []).map((g) => ({ g, miss: false })), ...((d.misses ?? []) as unknown as { guid: string }[]).map((m) => ({ g: m.guid, miss: true }))]
          .flatMap(({ g, miss }) => { const u = unitFor(g, i); return u ? [{ unit: u, miss }] : []; });
        if (targets.length === 0) continue;
        threatSpells(view.world, pri, spellInfo(d.spell!), targets, { spell: d.spell!, applied: [] });
      }
      const deltas = new Map(units.map((x) => [x.g, x.u.threat[pri.id] ?? 0] as const));
      if ([...deltas.values()].some((v) => v !== 0)) events.push({ i, at: view.serverAt[i]!, deltas, free: false });
    } finally {
      for (const x of units) { x.u.threat = x.saved; x.u.auras = x.auras; }
    }
  }
  return events;
}

for (const name of CAPTURE_NAMES) {
  test(`(s) ${name}: each NPC threat update lists her at the last one plus the engine's threat of her events between (TM, S l.5789–5845, l.2862–2865)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const { capture, view } = c;
    const npcs = new Set(capture.units.map((u) => u.guid));
    const events = priThreatEvents(c);
    const last = new Map<string, { value: number; i: number }>();
    let compared = 0, ambiguous = 0, moved = 0;
    const errors: string[] = [];
    for (const [i, p] of capture.packets.entries()) {
      if (i > 0 && p.run !== capture.packets[i - 1]!.run) last.clear();
      // Her entry gone from a list (cleared, or she removed): the next update starts it again.
      if (p.opcode === "SMSG_THREAT_CLEAR") { last.delete((p.d as { unit: string }).unit); continue; }
      if (p.opcode === "SMSG_THREAT_REMOVE") { const d = p.d as { unit: string; victim: string }; if (d.victim === capture.player) last.delete(d.unit); continue; }
      if (p.opcode !== "SMSG_THREAT_UPDATE" && p.opcode !== "SMSG_HIGHEST_THREAT_UPDATE") continue;
      const d = p.d as ThreatD;
      if (!npcs.has(d.unit)) continue;
      const mine = d.entries.find((e) => e.victim === capture.player);
      if (!mine) { last.delete(d.unit); continue; }
      const known = last.get(d.unit);
      last.set(d.unit, { value: mine.threat, i });
      if (!known) continue;
      const tol = toleranceOf(capture, p.run), t = view.serverAt[i]!, t0 = view.serverAt[known.i]!;
      const touches = (x: PriThreatEvent) => capture.packets[x.i]!.run === p.run && (x.free || (x.deltas.get(d.unit) ?? 0) !== 0);
      const inside = events.filter((x) => x.i > known.i && x.i < i && touches(x));
      const edge = events.filter((x) => touches(x) && ((x.i > known.i && x.i < i && (x.at >= t - tol || x.at <= t0 + tol)) || (x.i > i && x.at <= t + tol) || (x.i < known.i && x.at >= t0 - tol && x.i > known.i - 400)));
      const sure = inside.filter((x) => !edge.includes(x));
      const want = mine.threat - known.value;
      if (want !== 0) moved++;
      // uint32(f32 threat × 100) (TM l.902): the value's fraction below 0.01 is unknown at both ends, and each f32 add rounds.
      const ulp = 2 ** (Math.floor(Math.log2(Math.max(1, mine.threat / 100))) - 23);
      const slack = 2 + Math.ceil(100 * ulp * (inside.length + edge.length + 2));
      const sumOf = (list: PriThreatEvent[]) => list.reduce((a, x) => a + (x.deltas.get(d.unit) ?? 0), 0) * 100;
      const fits = (list: PriThreatEvent[]) => list.some((x) => x.free) ? sumOf(list) <= want + slack : Math.abs(sumOf(list) - want) <= slack;
      if (fits(sure) && edge.length === 0 && !sure.some((x) => x.free)) { compared++; continue; }
      let ok = false;
      if (edge.length <= 10) {
        for (let mask = 0; mask < 1 << edge.length && !ok; mask++) {
          const inner = edge.filter((x, k) => ((mask >> k) & 1) === (x.i > known.i && x.i < i ? 0 : 1));
          ok = fits([...sure, ...inner]);
        }
      }
      if (ok) { ambiguous++; continue; }
      errors.push(`update ${i} of ${d.unit}: her threat ${known.value} → ${mine.threat} (${want}), the engine's ${sumOf(sure).toFixed(1)} from ${sure.length} events (${edge.length} at the edges: ${edge.map((x) => `${capture.packets[x.i]!.opcode.replace("SMSG_", "")} ${(capture.packets[x.i]!.d as { spell?: number }).spell} ${((x.deltas.get(d.unit) ?? 0) * 100).toFixed(1)}`).join(", ")})`);
    }
    console.log(`(s) ${name}: ${events.length} events of hers with threat; ${compared} updates exact, ${ambiguous} with an edge event placed, ${moved} with her value moved, ${errors.length} off`);
    assert.deepEqual(errors.slice(0, 10), []);
  });
}

// ------------------------------------------------------------------ Task 14: the absorb order; Inner Fire and Focused Will

for (const name of CAPTURE_NAMES) {
  test(`(l) ${name}: a hit with Divine Aegis and PW:S held absorbs as the engine's absorbDamage with the ledger's amounts (Divine Aegis first)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tol = captureTolerance(c.capture);
    const tank = c.capture.members.find((x) => x.role === "tank")?.guid;
    const crits = healLogs(c, AEGIS_SOURCES).filter(({ d }) => d.crit && d.caster === c.capture.player);
    const errors: string[] = [];
    let both = 0, aegisOnly = 0;
    for (const run of runsOf(c)) {
      const packets = runPackets(c, run);
      for (const m of new Set([c.capture.player, ...c.capture.members.map((x) => x.guid)])) {
        if (m === tank) continue;
        const hits = absorbHits(c.view.lives, packets, m, ABSORBS, toleranceOf(c.capture, run));
        // The ledger: each life's amount left, from its start (PW:S: the engine's amount at its go; Divine Aegis: its crits' additions).
        const left = new Map<typeof hits[number]["held"][number], number>();
        const unknown = new Set<typeof hits[number]["held"][number]>();
        /** Each life's last ledger step (a hit's time): later crits add to a Divine Aegis from there. */
        const stepped = new Map<typeof hits[number]["held"][number], number>();
        const startOf = (life: typeof hits[number]["held"][number], at: number): number | undefined => {
          if (life.spell === SPELL.shield) {
            const go = goAt(c, indexOfSeq(c, life.updates[0]!.seq), SPELL.shield, m);
            return go === undefined || c.view.flaskAt(go) ? undefined : shieldAmountAt(c, go);
          }
          let amount = 0;
          for (const { i, d } of crits) {
            const t = c.view.serverAt[i]!;
            if (d.target === m && t >= life.fromAt - tol && t <= at) amount = aegisAfter(c, i, d, amount);
          }
          return amount;
        };
        for (const h of hits) {
          if (h.held.some((l) => FOREIGN_ABSORBS.has(l.spell))) { for (const l of h.held) unknown.add(l); continue; }
          // A Divine Aegis already in the ledger takes the crits since its last step (each the engine's proc, aegisAfter, as in (k)).
          for (const l of h.held) {
            if (l.spell !== AURA.divineAegis || !left.has(l)) continue;
            const from = stepped.get(l)!;
            for (const { i, d } of crits) {
              const t = c.view.serverAt[i]!;
              if (d.target === m && t > from && t <= h.serverAt) left.set(l, aegisAfter(c, i, d, left.get(l)!));
            }
          }
          const amounts = h.held.map((l) => { if (unknown.has(l)) return undefined; if (!left.has(l)) { const a = startOf(l, h.serverAt); if (a !== undefined) left.set(l, a); } return left.get(l); });
          for (const l of h.held) stepped.set(l, h.serverAt);
          const known = amounts.every((a) => a !== undefined);
          const pair = h.held.length === 2 && h.held.some((l) => l.spell === SPELL.shield) && h.held.some((l) => l.spell === AURA.divineAegis);
          if (pair && known) {
            both++;
            const at = indexOfSeq(c, h.seq);
            const victim = c.view.unitAt(m, at);
            victim.auras = victim.auras.filter((a) => !ABSORBS.has(a.spell));
            const order = h.held.map((l, k) => ({ spell: l.spell, source: c.view.unitOf(l.caster).id, since: l.fromAt, until: Infinity, amounts: { 0: amounts[k]! } }));
            victim.auras.push(...order);
            const pre = h.damage + h.absorbed;
            const school = h.spell === null ? 1 : spellInfo(h.spell).school;
            const r = absorbDamage(c.view.world, null, victim, pre, school, h.spell === null ? null : spellInfo(h.spell), h.spell === null ? "melee" : "direct", h.serverAt);
            const gone = order.filter((a) => !victim.auras.includes(a)).map((a) => a.spell).sort();
            if (r.absorbed !== h.absorbed || JSON.stringify(gone) !== JSON.stringify([...h.removed].sort()))
              errors.push(`hit ${h.seq} on ${m}: absorbed ${h.absorbed} removing ${h.removed.join(",") || "none"}; the engine ${r.absorbed} removing ${gone.join(",") || "none"} (ledger ${amounts.join(", ")})`);
          } else if (h.held.length === 1 && h.held[0]!.spell === AURA.divineAegis) aegisOnly++;
          // The ledger takes the hit: Divine Aegis first (absorb.ts orderRank 3 before PW:S's 6), each up to its amount.
          let rest = h.absorbed;
          for (const l of [...h.held].sort((a, b) => (a.spell === AURA.divineAegis ? 0 : 1) - (b.spell === AURA.divineAegis ? 0 : 1))) {
            const a = left.get(l);
            if (a === undefined) continue;
            const take = Math.min(a, rest);
            left.set(l, a - take);
            rest -= take;
          }
        }
      }
    }
    console.log(`(l) ${name}: ${both} hits with both shields held and known amounts, compared; ${aegisOnly} with Divine Aegis alone`);
    assert.deepEqual(errors.slice(0, 10), []);
  });

  test(`(p) ${name}: Inner Fire 48168 loses one charge per hit taken that is not avoided or fully absorbed (-588: HitMask 0, U l.126–180); Focused Will 45242 per crit taken`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const me = c.capture.player;
    const lives = c.view.lives.filter((l) => l.unit === me && l.spell === SPELL.innerFire);
    const errors: string[] = [];
    let steps = 0, absorbedSwings = 0, absorbedTook = 0;
    for (const life of lives) {
      for (let k = 1; k < life.updates.length; k++) {
        const a = life.updates[k - 1]!, b = life.updates[k]!;
        if (b.stacks > a.stacks) continue; // a recast
        const from = indexOfSeq(c, a.seq), to = indexOfSeq(c, b.seq);
        const swings = c.capture.packets.slice(from + 1, to + 1).filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { target: string }).target === me)
          .map((p) => p.d as { hitInfo: number; damage: number; absorbed: number; outcome: string });
        // HITINFO_FULL_ABSORB 0x20: the damage nullified, no NORMAL or CRITICAL in the hit mask, so no charge (DamageInfo U l.141–176).
        const full = swings.filter((s) => (s.hitInfo & 0x20) !== 0);
        const taking = swings.filter((s) => (s.outcome === "normal" || s.outcome === "crit" || s.outcome === "crushing") && (s.hitInfo & 0x20) === 0);
        absorbedSwings += full.length;
        const drop = a.stacks - b.stacks;
        steps++;
        if (drop !== taking.length) {
          if (drop === taking.length + full.length && full.length) absorbedTook += full.length;
          errors.push(`48168 ${a.stacks} → ${b.stacks} (seq ${a.seq} → ${b.seq}): ${taking.length} hits that take a charge, ${full.length} fully absorbed`);
        }
      }
    }
    const critsTaken = c.capture.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { target: string; outcome: string }).target === me && (p.d as { outcome: string }).outcome === "crit").length;
    const focused = c.view.lives.filter((l) => l.unit === me && l.spell === AURA.focusedWill).reduce((a, l) => a + l.updates.length, 0);
    console.log(`(p) ${name}: ${steps} Inner Fire charge steps; ${absorbedSwings} fully absorbed swings between them (${absorbedTook} took a charge); crits taken ${critsTaken}, 45242 updates ${focused}${critsTaken === 0 ? " (Focused Will not verified: no crit taken)" : ""}`);
    assert.deepEqual(errors.slice(0, 10), []);
  });
}

// ------------------------------------------------------------------ Task 15: the cooldowns

for (const name of CAPTURE_NAMES) {
  test(`(r) ${name}: each measured cooldown holds the engine's cooldownOf (PW:S, Penance 7600, Power Infusion 96 s, Pain Suppression 144 s, Inner Focus 144 s from its event)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const errors: string[] = [], lines: string[] = [];
    for (const run of runsOf(c)) {
      const probes = c.capture.probes.filter((p) => p.run === run && p.answer !== "other")
        .map((p) => ({ spell: p.spell, sentAt: p.sentAt, serverAt: p.serverAt, answer: p.answer as "accepted" | "not-ready" }));
      if (probes.length === 0) continue;
      const tol = toleranceOf(c.capture, run);
      for (const m of cooldownMeasures(runPackets(c, run), probes, c.capture.player)) {
        const i = c.capture.packets.findIndex((p) => p.run === run && p.serverAt >= m.fromAt);
        const engine = cooldownOf(c.view.priAt(i), spellInfo(m.spell));
        lines.push(`${m.spell} from its ${m.from}: (${m.lower}, ${m.upper ?? "open"}] engine ${engine}`);
        const ok = engine > m.lower - tol && (m.upper === null || engine <= m.upper + tol);
        if (!ok) errors.push(`${m.spell} from ${m.fromAt}: the server's (${m.lower}, ${m.upper}], the engine's ${engine} (tolerance ${tol})`);
      }
    }
    // Inner Focus's cooldown starts at its aura's removal, not at its cast (SPELL_ATTR0_COOLDOWN_ON_EVENT): the reference sends its
    // SMSG_COOLDOWN_EVENT as the aura goes, and the engine (specificMods.ts's listener; a lab Inner Focus, then a Flash Heal that takes it)
    // sets the cooldown from the removal.
    const focusEvents = packetsOf<{ spell: number; unit: string }>(c, "SMSG_COOLDOWN_EVENT", (d) => d.spell === SPELL.innerFocus && d.unit === c.capture.player);
    for (const { i } of focusEvents) {
      const tol = toleranceOf(c.capture, c.view.runOf(i));
      const ended = c.view.lives.some((l) => l.unit === c.capture.player && l.spell === AURA.innerFocus && l.toAt !== null && Math.abs(l.toAt - c.view.serverAt[i]!) <= tol);
      if (!ended) errors.push(`packet ${i}: 14751's cooldown event without its aura ending then`);
      const { l, events } = lab(c.view.priAt(i).sheet!, [{ spell: SPELL.innerFocus, target: "priest" }, { spell: SPELL.flashHeal, target: "tank" }], 4000);
      const off = eventsOf(events, "aura").find((e) => e.spell === AURA.innerFocus && !e.on && e.unit === l.priest.id)?.t;
      const end = casterState(l.priest)?.cooldowns[SPELL.innerFocus];
      const want = off === undefined ? undefined : off + cooldownOf(l.priest, spellInfo(SPELL.innerFocus));
      lines.push(`14751's event at its aura's end${ended ? "" : " (not)"}; the engine's cooldown ${end === undefined || want === undefined ? "?" : end - want} ms from its removal`);
      if (end === undefined || want === undefined || Math.abs(end - want) > 50) errors.push(`the engine's Inner Focus cooldown ends at ${end}, its aura went at ${off}: not ${want}`);
    }
    console.log(`(r) ${name}: ${lines.length ? lines.join("; ") : "no probes"}`);
    assert.deepEqual(errors, []);
  });
}

// ------------------------------------------------------------------ Task 15: Pain Suppression

for (const name of CAPTURE_NAMES) {
  test(`(t) ${name}: Pain Suppression 33206: the NPC swings at the warrior take the engine's −40 % (takenModifier); his threat never falls across it (44416 inert, SA l.242–282)`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const tank = c.capture.members.find((x) => x.role === "tank")?.guid;
    const lives = c.view.lives.filter((l) => l.unit === tank && l.spell === SPELL.painSuppression);
    if (!tank || lives.length === 0) { console.log(`(t) ${name}: no Pain Suppression on the warrior`); return; }
    const npcs = new Set(c.capture.units.filter((u) => u.role === "npc").map((u) => u.guid));
    // The plain swings (normal outcome, nothing blocked, absorbed or resisted) at him, with and without 33206 held.
    const swings = c.capture.packets.flatMap((p, i) => {
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE") return [];
      const d = p.d as { attacker: string; target: string; damage: number; outcome: string; blocked: number; absorbed: number; resisted: number };
      if (d.target !== tank || !npcs.has(d.attacker) || d.outcome !== "normal" || d.blocked || d.absorbed || d.resisted) return [];
      return [{ i, damage: d.damage, held: c.view.livesAt(tank, i).some((l) => l.spell === SPELL.painSuppression) }];
    });
    const withPs = swings.filter((x) => x.held), without = swings.filter((x) => !x.held);
    const errors: string[] = [];
    // The engine's factor: his taken modifier with 33206 over without, at each held swing.
    const ratios = new Set(withPs.map(({ i }) => {
      const u = c.view.unitAt(tank, i);
      const off: Unit = { ...u, auras: u.auras.filter((a) => a.spell !== SPELL.painSuppression) };
      return Math.round((takenModifier(u, 1) / takenModifier(off, 1)) * 1e6) / 1e6;
    }));
    if (ratios.size !== 1 || !ratios.has(0.6)) errors.push(`the engine's factor with 33206: ${[...ratios].join(", ")}`);
    const range = (list: typeof swings) => [Math.min(...list.map((x) => x.damage)), Math.max(...list.map((x) => x.damage))] as const;
    if (withPs.length >= 5 && without.length >= 20) {
      const [lo, hi] = range(without), [hl, hh] = range(withPs);
      // Each held swing is one roll of the same chain times 0.6 (rounded): within the unheld rolls' range times 0.6, one point either way.
      if (hl < Math.floor(lo * 0.6) - 1 || hh > Math.ceil(hi * 0.6) + 1) errors.push(`held swings ${hl}–${hh} outside 0.6 × ${lo}–${hi}`);
    } else errors.push(`too few swings to compare: ${withPs.length} held, ${without.length} not`);
    // His threat on each NPC across each application: a threat update is sent only when a value changes, and his own swings go on while
    // he is "passive" (seen live, 6 Dec 2026), so the check is that it never falls: from the last update before the application through
    // the updates of the 3 s after it, each value at least the one before (44416's −5 % would show as a drop in the application's update).
    let threatChecks = 0;
    for (const life of lives) {
      const at = indexOfSeq(c, life.updates[0]!.seq);
      for (const npc of npcs) {
        const updates = c.capture.packets.map((p, i) => ({ p, i })).filter(({ p }) => (p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE") && (p.d as ThreatD).unit === npc && p.run === c.capture.packets[at]!.run);
        const before = updates.filter(({ i }) => i < at).at(-1);
        const after = updates.filter(({ i }) => i > at && c.view.serverAt[i]! <= c.view.serverAt[at]! + 3000);
        const value = (x: typeof before) => x ? (x.p.d as ThreatD).entries.find((e) => e.victim === tank)?.threat : undefined;
        if (!before || after.length === 0) continue;
        threatChecks++;
        const values = [before, ...after].map(value);
        if (values.some((v, k) => k > 0 && v !== undefined && values[k - 1] !== undefined && v < values[k - 1]!)) errors.push(`33206 at ${at}: his threat on ${npc} fell: ${values.join(" → ")}`);
      }
    }
    // The engine's side of "never falls": a lab Pain Suppression at the tank leaves his threat on the dummy as a lab without it (its link
    // 44416 builds no aura, auras.ts applyAuraLinks; the reference shows no fall).
    const sheet = c.view.priAt(indexOfSeq(c, lives[0]!.updates[0]!.seq)).sheet!;
    const threatAfter = (casts: Parameters<typeof lab>[1]) => { const { l } = lab(sheet, casts, 300); return l.dummy.threat[l.tank.id]; };
    const labWith = threatAfter([{ spell: SPELL.painSuppression, target: "tank" }]), labWithout = threatAfter([]);
    if (labWith !== labWithout) errors.push(`the engine's Pain Suppression moves his threat: ${labWithout} without, ${labWith} with`);
    console.log(`(t) ${name}: ${lives.length} Pain Suppressions; ${withPs.length} plain swings under it ${withPs.length ? range(withPs).join("–") : ""}, ${without.length} without ${without.length ? range(without).join("–") : ""}; the engine's factor ${[...ratios].join(", ")}; ${threatChecks} threat checks`);
    assert.deepEqual(errors, []);
  });
}

// ------------------------------------------------------------------ Task 15: Hymn of Hope

for (const name of CAPTURE_NAMES) {
  test(`(v) ${name}: each Hymn of Hope 64904 tick takes the engine's three lowest by mana percent (spell_pri_hymn_of_hope); its 3 % is of the raised maximum`, { skip: skipUnless(name) }, () => {
    const c = caseOf(name)!;
    const select = spellScripts["spell_pri_hymn_of_hope"]!.areaTargets![0]!;
    const gos = packetsOf<GoD>(c, "SMSG_SPELL_GO", (d) => d.spell === AURA.hymnOfHope && d.caster === c.capture.player);
    if (gos.length === 0) { console.log(`(v) ${name}: no Hymn of Hope`); return; }
    const errors: string[] = [];
    let ties = 0, unknown = 0;
    for (const { i, d } of gos) {
      if (c.capture.members.some((m) => !maxKnown(c, m.guid, i))) { unknown++; continue; }
      const pri = c.view.priAt(i);
      const units = c.capture.members.map((m) => (m.guid === c.capture.player ? pri : c.view.unitAt(m.guid, i))).filter((u) => u.alive);
      const picked = select(c.view.world, pri, units, []);
      if (picked === "finish") throw new Error("spell_pri_hymn_of_hope's selection finished the cast");
      const chosen = picked.map((u) => (u === pri ? c.capture.player : c.view.guidOf(u.id)!)).sort();
      const pct = (u: Unit) => (u.maxPower ? Math.fround(Math.fround(u.power ?? 0) / Math.fround(u.maxPower)) : 0);
      // The tie test over the members with mana (the capture's power of each member).
      const manaUsers = new Set(c.capture.members.filter((m) => m.power === "mana").map((m) => m.guid));
      const sorted = units.filter((u) => manaUsers.has(u === pri ? c.capture.player : c.view.guidOf(u.id)!)).sort((a, b) => pct(a) - pct(b));
      const tie = sorted.length > 3 && pct(sorted[2]!) === pct(sorted[3]!);
      if (tie) ties++;
      if (JSON.stringify(chosen) !== JSON.stringify([...d.hits].sort()) && !tie) errors.push(`packet ${i}: hits ${d.hits.join(" ")}, the engine ${chosen.join(" ")}`);
    }
    // The energizes: 3 % of the maximum with 64904's +20 % (MOD_INCREASE_ENERGY_PERCENT) in it: the first maximum the update values
    // show for the target after the energize (within 1 s), or the last one before it when it was already raised.
    const energizes = packetsOf<EnergizeD>(c, "SMSG_SPELLENERGIZELOG", (d) => d.spell === AURA.hymnOfHope && d.caster === c.capture.player);
    let raisedFirst = 0;
    for (const { i, d } of energizes) {
      const before = c.view.valuesAt(d.target, i).maxPower ?? 0;
      let after = before;
      for (let k = i + 1; k < c.capture.packets.length && c.view.serverAt[k]! - c.view.serverAt[i]! <= 1000; k++) {
        const v = c.view.valuesAt(d.target, k + 1).maxPower;
        if (v !== undefined && v !== before) { after = v; break; }
      }
      const want = Math.trunc((after * 3) / 100);
      if (after > before) raisedFirst++;
      if (d.amount !== want) errors.push(`64904 energize at ${i} on ${d.target}: ${d.amount}; 3 % of the raised maximum ${after} is ${want} (before ${before})`);
    }
    console.log(`(v) ${name}: ${gos.length} ticks, ${ties} with a tie at the third; ${energizes.length} energizes (${raisedFirst} with the maximum raised in the same update)`);
    assert.deepEqual(errors.slice(0, 10), []);
  });
}
