import { test } from "node:test";
import assert from "node:assert/strict";
import { castSpeedOf, castTimeOf, critDamage, damageDone, damageTaken, effectValue, gcdOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { EFFECT, spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { AURA } from "../src/engine/spells/mods.ts";
import { createRng } from "../src/engine/rng.ts";
import { createWorld } from "../src/engine/world.ts";
import { castTriggered, queueTime, tick } from "../src/engine/spells/cast.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import type { Unit } from "../src/engine/types.ts";
import { beforeResist, damageOf, EXACT, logRows, num, Replay, spellOf, STATS, View, type LogRow } from "./parity-view.ts";

// The exact comparisons of the reference capture (stage S1b2, plan Task 6): the engine's rules against what the
// AzerothCore reference server reported for Paritymag at a Heroic Training Dummy (tests/fixtures/spells). Every value
// check is exact; the one statistical part is whether the rolls reached the ends of a range.

const stats = new View(STATS);
/** The damage done reads a world only for the victim's creature type (MOD_DAMAGE_DONE_VERSUS), which no aura of the mage has. */
const WORLD = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
const exact = new View(EXACT);
const f = Math.fround;
const KIT_DIRECT = [42833, 42891, 42859, 42873, 55362] as const;

/** The one SCHOOL_DAMAGE effect of a direct kit spell (launchDamage sums them; each of these has one). */
function schoolDamage(spell: SpellInfo) {
  const effects = spell.effects.filter((e) => e.effect === EFFECT.SCHOOL_DAMAGE);
  assert.equal(effects.length, 1, `spell ${spell.id}: one school damage effect`);
  return effects[0]!;
}

/**
 * The engine's hit before the crit bonus and the resist for a roll `points` (base points + the die, before the
 * effect's level and spell mods): effectValue (with the die taken out, its roll being `points`), damage done and
 * taken, as cast.ts launchDamage does.
 */
function hitOf(mage: Unit, dummy: Unit, spell: SpellInfo, points: number): number {
  const e = schoolDamage(spell);
  const value = effectValue(mage, spell, { ...e, dieSides: 0 }, createRng(1), undefined, points);
  return damageTaken(mage, dummy, spell, damageDone(WORLD, mage, dummy, spell, e.i, Math.max(0, value), "direct"), "direct");
}
/** The rolls of a spell: base points … base points + DieSides − 1 (characters.json's points hold the +1, SI l.433–448). */
function rollsOf(spell: SpellInfo): [number, number] {
  const e = schoolDamage(spell);
  return [e.points, e.points + Math.max(e.dieSides, 1) - 1];
}
/** The rolls in [lo, hi] whose value under the monotone `fn` is exactly `value`, as [first, last], or null. */
function rollsGiving(fn: (r: number) => number, lo: number, hi: number, value: number): [number, number] | null {
  const first = (want: number): number => { let a = lo, b = hi + 1; while (a < b) { const m = (a + b) >> 1; if (fn(m) >= want) b = m; else a = m + 1; } return a; };
  const a = first(value);
  if (a > hi || fn(a) !== value) return null;
  return [a, first(value + 1) - 1];
}

/** Each of the player's damage and miss rows of a spell on the dummy, with the row of its launch. */
const outcomes = (view: View, spell: number) => view.rows.map((r, i) => ({ r, i }))
  .filter(({ r }) => (r.event === "SPELL_DAMAGE" || r.event === "SPELL_MISSED") && r.source === view.player && r.dest === view.dummy && spellOf(r) === spell)
  .map(({ r, i }) => ({ r, i, launch: view.launchOf(i) }));

/**
 * How close to an end of n uniform rolls the nearest one may lie, as a share of the range: P(all n rolls further) =
 * (1 − g)^n = 0.0005 per end (0.001 for both). The capture's n per spell (owner, 22 Nov 2026: the n we have).
 */
const endShare = (n: number): number => 1 - 0.0005 ** (1 / n);

for (const spell of KIT_DIRECT) {
  test(`${spell}: every hit is a roll of the engine's range at its launch, a crit its crit bonus (U l.8536–8810, l.9200–9235)`, () => {
    const s = spellInfo(spell), [lo, hi] = rollsOf(s);
    const hits = outcomes(stats, spell).filter(({ r }) => r.event === "SPELL_DAMAGE");
    assert.ok(hits.length >= 50, `${hits.length} hits`);
    let low = Infinity, high = -Infinity;
    for (const { r, i, launch } of hits) {
      const mage = stats.mageAt(launch), dummy = stats.dummyAt(launch), value = beforeResist(r);
      const fn = damageOf(r).crit ? (p: number) => critDamage(mage, dummy, s, hitOf(mage, dummy, s, p)) : (p: number) => hitOf(mage, dummy, s, p);
      const rolls = rollsGiving(fn, lo, hi, value);
      assert.ok(rolls, `${spell} row ${i}${damageOf(r).crit ? " (crit)" : ""}: ${value} is no roll of ${fn(lo)}–${fn(hi)}; auras ${JSON.stringify(mage.auras)}`);
      // The resist: a step of that full damage, the engine's chain's (rollResist, U l.2378–2385).
      const resisted = damageOf(r).resisted;
      assert.ok([...Array(11).keys()].some((k) => resisted === Math.trunc((value * k) / 10)), `${spell} row ${i}: resisted ${resisted} of ${value}`);
      low = Math.min(low, rolls[0]);
      high = Math.max(high, rolls[1]);
    }
    const share = endShare(hits.length) * (hi - lo);
    assert.ok(low - lo <= share && hi - high <= share, `rolls ${low}–${high} of ${lo}–${hi}: the ends within ${share.toFixed(1)} at n ${hits.length}`);
  });
}

/** A DoT's tick at the engine's amount: done at the aura's apply, taken and crit at the tick (cast.ts damageTick). */
function tickOf(mage: Unit, dummy: Unit, spell: SpellInfo, crit: boolean): number {
  const e = spell.effects.find((x) => x.aura === AURA.PERIODIC_DAMAGE)!;
  const value = effectValue(mage, spell, { ...e, dieSides: 0 }, createRng(1), undefined, e.points);
  const tick = damageTaken(mage, dummy, spell, damageDone(WORLD, mage, dummy, spell, e.i, value, "dot"), "dot");
  return crit ? critDamage(mage, dummy, spell, tick) : tick;
}

for (const [spell, min] of [[55360, 500], [42891, 300]] as const) {
  test(`${spell}: every DoT tick is exact at its apply (no die), a crit tick its crit bonus (Glyph of Living Bomb)`, () => {
    const s = spellInfo(spell);
    let n = 0;
    for (const [i, r] of stats.rows.entries()) {
      if (r.event !== "SPELL_PERIODIC_DAMAGE" || spellOf(r) !== spell || r.source !== stats.player || r.dest !== stats.dummy) continue;
      // The tick's amount is made at the apply (View.appliedOf); Living Bomb lasts 12 s, Pyroblast's DoT 12 s.
      const at = stats.appliedOf(i, 12.5);
      assert.equal(beforeResist(r), tickOf(stats.mageAt(at), stats.dummyAt(at), s, damageOf(r).crit), `row ${i}`);
      n++;
    }
    assert.ok(n >= min, `${n} ticks`);
  });
}

/**
 * Ignite through the engine's own code (scripts/mage.ts spell_mage_ignite, from MAGE l.743–756 and U l.15935–15960): the
 * replay (parity-view.ts Replay) raises the engine's HIT procs for every logged hit and tick with its logged damage and
 * crit, on a Paritymag whose only proc aura is Ignite; the script queues its casts on the player's event queue. Each
 * logged SPELL_CAST_SUCCESS of Ignite is the queued cast going off: the engine's first one due must be for that unit,
 * and is cast (castTriggered, as runner.ts runs the queue). Each logged tick (before resist) must be the engine's tick of
 * the Ignite it then holds (cast.ts tick). The log's order is the server's (one connection), so the crits of one 400 ms
 * slot all take the rest of the same old Ignite, as MunchingBlizzlike makes them, in both.
 */
function igniteReplay() {
  const replay = new Replay(stats, [12848]);
  const { world, mage } = replay, state = casterState(mage)!, dummy = replay.unitOf(stats.dummy);
  const critOf = new Map<object, number>();
  const pairs: { crit: number; ignite: number }[] = [];
  let compared = 0, munched = 0, seen = 0, previous = -1;
  replay.replay((r, i, at) => {
    // The casts the previous row's procs queued: that row's crit made them.
    for (const item of state.queue) if (!critOf.has(item)) { critOf.set(item, previous); seen++; if (state.queue.length > 1) munched++; }
    previous = i;
    if (r.source !== stats.player) return;
    const spell = spellOf(r);
    if (r.event === "SPELL_CAST_SUCCESS" && spell === 12654) {
      const next = () => state.queue.splice(state.queue.reduce((k, item, j) => (item.at < state.queue[k]!.at ? j : k), 0), 1)[0];
      let item = next();
      // The engine's queued casts on a critter the hit killed go off first and cast nothing (CheckCast of a dead target),
      // as the server's (no SMSG_SPELL_GO).
      while (item && !world.units[item.target]!.alive) {
        const before = world.events.length;
        castTriggered(world, mage, world.units[item.target]!, 12654, at, item.amounts ? { amounts: item.amounts } : {});
        assert.ok(!world.events.slice(before).some((e) => e.e === "spell"), "an Ignite on a dead critter");
        item = next();
      }
      assert.ok(item, `row ${i}: an Ignite the engine did not queue`);
      const target = replay.unitOf(r.dest);
      assert.equal(item!.target, target.id, `row ${i}: the engine's next Ignite is for another unit`);
      pairs.push({ crit: critOf.get(item!)!, ignite: i });
      castTriggered(world, mage, target, 12654, at, item!.amounts ? { amounts: item!.amounts } : {});
    } else if (r.event === "SPELL_PERIODIC_DAMAGE" && spell === 12654 && r.dest === stats.dummy) {
      const held = dummy.auras.find((a) => a.spell === 12654 && a.source === mage.id);
      assert.ok(held?.periodic, `row ${i}: a logged Ignite tick, but the engine's dummy holds no Ignite`);
      held.periodic.next = at + held.periodic.every;
      const before = world.events.length;
      tick(world, mage, dummy, held, held.periodic);
      const dealt = world.events.slice(before).find((e) => e.e === "damage" && e.spell === 12654);
      assert.ok(dealt?.e === "damage", `row ${i}: the engine's tick dealt nothing`);
      assert.equal(beforeResist(r), dealt.amount + (dealt.resisted ?? 0), `Ignite tick at row ${i} (${r.t})`);
      compared++;
    }
  });
  return { compared, munched, seen, left: state.queue.length, pairs };
}
let igniteRun: ReturnType<typeof igniteReplay> | undefined;
/** The replay, once, inside the first test that needs it (a failure fails that test). */
const ignite = () => (igniteRun ??= igniteReplay());

test("each Ignite application and tick as the engine's Ignite script makes them from the logged crits", () => {
  const IGNITE = ignite();
  assert.ok(IGNITE.compared > 500, `${IGNITE.compared} ticks compared`);
  // Crits queued behind another, so taking the rest of the same old Ignite: the munching is in the comparison.
  assert.ok(IGNITE.munched >= 50, `${IGNITE.munched} munched crits`);
  assert.equal(IGNITE.left, 0, `the engine queued Ignites the server did not cast (of ${IGNITE.seen})`);
});

test("Ignite's queued casts go off at the engine's next 400 ms slot of the event clock (EventProcessor.cpp l.164–167)", () => {
  // CalculateQueueTime(400) (EventProcessor.cpp l.164–167, U l.15957–15959): the next multiple of 400 of the player's
  // event clock, run at the first update that reaches it (EventProcessor.cpp l.46). The server's clock of each Ignite's
  // SMSG_SPELL_GO (serverMs, GameTime::GetGameTimeMS, Spell.cpp l.5046) sits in one narrow window of the 400 ms grid,
  // its width the update's lateness; without the slots the phases would spread over all 400 ms.
  const phases = stats.rows.filter((r) => r.event === "SPELL_CAST_SUCCESS" && spellOf(r) === 12654 && r.source === stats.player).map((r) => r.serverMs! % 400);
  assert.ok(phases.length > 500);
  const lo = Math.min(...phases), hi = Math.max(...phases);
  assert.ok(hi - lo < 100, `Ignite's slot phases ${lo}–${hi} ms mod 400`);
  // The engine's queueTime with the event clock at the measured phase (slots at serverMs ≡ lo): each Ignite of a crit of an
  // instant (Scorch, Fire Blast: the hit at their SMSG_SPELL_GO, serverMs of their SPELL_CAST_SUCCESS) goes off within the
  // update lateness after the engine's slot, never a slot early or late.
  const state = { ...casterState(new Replay(stats, []).mage)!, eventOffset: (400 - lo) % 400 };
  let n = 0;
  for (const { crit, ignite: applied } of ignite().pairs) {
    const r = stats.rows[crit]!;
    if (r.event !== "SPELL_DAMAGE" || (spellOf(r) !== 42859 && spellOf(r) !== 42873)) continue;
    const hit = stats.rows[stats.launchOf(crit)]!.serverMs!, went = stats.rows[applied]!.serverMs!;
    const late = went - queueTime(state, 400, hit);
    assert.ok(late >= 0 && late <= hi - lo, `the Ignite of row ${crit} went ${late} ms after the engine's slot`);
    n++;
  }
  assert.ok(n >= 40, `${n} Ignites of instants`);
});

/** The k-th of the player's casts of a spell in a capture: its SPELL_CAST_START row (the cast's prepare). */
function castStart(view: View, spell: number, k = 0): number {
  const starts = view.rows.map((r, i) => ({ r, i })).filter(({ r }) => r.event === "SPELL_CAST_START" && r.source === view.player && spellOf(r) === spell);
  assert.ok(starts[k], `no cast start ${k} of ${spell}`);
  return starts[k]!.i;
}

/**
 * The statistical run's cast bars: the collector's C rows hold UnitCastingInfo's end − start, which the reference client
 * takes from SMSG_SPELL_START's cast time (src/world/Casting.ts l.102–119), the server's Spell::m_timer (Spell.cpp
 * l.4946). Each follows its SPELL_CAST_START row; the cast time is made at the prepare (Spell::prepare, CalcCastTime).
 */
test("every cast time of the statistical run, with Pushing the Limit when it was up (O l.3502–3538)", () => {
  const ids: Record<string, number> = Object.fromEntries(Object.entries(STATS.names).map(([id, name]) => [name, Number(id)]));
  let logIndex = -1, n = 0, pushed = 0;
  for (const row of STATS.rows) {
    if (row.kind === "log") { logIndex++; continue; }
    if (row.kind !== "start") continue;
    const prev = stats.rows[logIndex]!, spell = ids[row.name]!;
    assert.ok(prev.event === "SPELL_CAST_START" && spellOf(prev) === spell, `cast bar of ${row.name} at ${row.t} after its SPELL_CAST_START`);
    const mage = stats.mageAt(logIndex);
    assert.equal(castTimeOf(mage, spellInfo(spell)), row.castMs, `cast time of ${spell} at log row ${logIndex}`);
    if (mage.auras.some((a) => a.spell === 70753)) pushed++;
    n++;
  }
  assert.ok(n >= 500 && pushed >= 50, `${n} cast bars, ${pushed} with Pushing the Limit`);
});

test("cast times as the server sent them (SMSG_SPELL_START's cast time, Spell.cpp l.4946)", () => {
  let n = 0;
  for (const c of EXACT.casts) {
    if (c.castMs === null) continue;
    const at = castStart(exact, c.spell);
    assert.equal(castTimeOf(exact.mageAt(at), spellInfo(c.spell)), c.castMs, `cast time of ${c.spell}`);
    n++;
  }
  assert.equal(n, 3, "Fireball, Pyroblast and Scorch");
});

/**
 * The GCD against Spell::TriggerGlobalCooldown (Spell.cpp l.9264–9303), not against the capture: the fixture's gcdMs is
 * the FrameXML reference client's own unhasted 1500 ms gate (src/world/Casting.ts `sent`), and the server's GCD is not
 * sent. StartRecoveryTime 1500 of category 133, a magic spell: int32(float(1500) × UNIT_MOD_CAST_SPEED) in 1000–1500;
 * the speed is the float product of 100 / (100 + haste) per source (ApplyPercentModFloatVar, U l.13129–13163).
 */
test("the GCD of each kit spell is Spell::TriggerGlobalCooldown's (Spell.cpp l.9264–9303)", () => {
  for (const c of EXACT.casts) {
    const mage = exact.mageAt(castStart(exact, c.spell)), s = spellInfo(c.spell);
    assert.equal([s.cast.gcd, s.cast.gcdCategory, s.cast.dmgClass].join(" "), "1500 133 1", `spell ${c.spell}: StartRecoveryTime, category, magic`);
    const speed = f(100 / f(100 + f(mage.sheet!.spellHaste)));
    assert.equal(castSpeedOf(mage), speed, "no haste aura held at the sample casts");
    assert.equal(gcdOf(mage, s), Math.min(1500, Math.max(1000, Math.trunc(f(1500 * speed)))), `GCD of ${c.spell}`);
    // With Pushing the Limit (70753, +12 % cast speed, MOD_CASTING_SPEED_NOT_STACK) the floor of 1000 ms.
    const pushed = { ...mage, auras: [...mage.auras, { spell: 70753, until: Infinity, source: mage.id, since: 0 }] };
    assert.equal(gcdOf(pushed, s), Math.min(1500, Math.max(1000, Math.trunc(f(1500 * f(speed * f(100 / 112)))))), `GCD of ${c.spell} with Pushing the Limit`);
  }
});

test("mana per cast at full mana: max − the power left in SMSG_SPELL_GO (no regeneration while full)", () => {
  const costs = EXACT.casts.filter((x) => !x.clearcasting && x.go !== null);
  assert.equal(costs.length, 5);
  for (const c of costs) assert.equal(c.max - c.go!, powerCostOf(exact.mageAt(castStart(exact, c.spell)), spellInfo(c.spell)), `cost of ${c.spell}`);
});

test("Evocation: each tick 15 % of max mana (HandleObsModPowerAuraTick SAE l.6810–6842), the max mana the sheet's", () => {
  const ticks = logRows(EXACT.evocation.rows).filter((r: LogRow) => r.event === "SPELL_PERIODIC_ENERGIZE" && spellOf(r) === 12051);
  assert.equal(EXACT.evocation.max, exact.sheet.maxMana);
  const e = spellInfo(12051).effects.find((x) => x.aura === AURA.OBS_MOD_POWER)!;
  const amount = effectValue(exact.mageAt(0), spellInfo(12051), e, createRng(1));
  // The logged amount is the tick's own (SendPeriodicAuraLog before ModifyPower), so the last one too.
  assert.ok(ticks.length >= 3);
  for (const r of ticks) assert.equal(num(r.params[3]), Math.trunc((Math.max(amount, 0) * exact.sheet.maxMana) / 100));
});
