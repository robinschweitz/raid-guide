// The exact comparisons of the Restoration Druid (stage S3b, docs/superpowers/plans/2026-11-25-resto-druid-s3b.md Task 10): the engine's
// rules against what the AzerothCore reference server sent Paritydru, healing a raid of player bots (tests/fixtures/spells/paritydru-raid.json)
// and in the mana states (paritydru-mana.json). The replay (tests/parity-druid-view.ts DruidReplay) runs the engine's runner on the logged
// casts, each draw handed the logged decision; each part below compares what it collected with the log. "Equal" is equal, with no
// tolerance on any amount. Times carry one server update plus the run's measured jitter (toleranceOf, printed); mana spans that
// tolerance's regeneration (manaToleranceOf).
//
// The capture's findings (night report "Resto Druid S3b, live captures"), and where they were settled:
// 1. Costs equal in caster form and in Tree (Rejuvenation 572, Lifebloom 978, Wild Growth 804): Tree of Life's passive 5420 is not on
//    the server's Paritydru. The talent 65139 teaches it (LEARN_SPELL, Player::_addTalentAurasAndSpells P l.3126–3137; Stances 0, so
//    in every form, IsNeedCastPassiveSpellAtLearn P l.3419–3426), but `.learn 65139` is refused for its LEARN_SPELL effect (Player::_addSpell
//    P l.3327–3333): the setup learnt the form 33891 alone. The view's sheet is the premade without 5420 (parity-druid-view.ts
//    TREE_PASSIVE, sheet.ts `without`), and part (j) holds every cost to the engine's; the engine's premade keeps the −20 % (asserted
//    below). The night report's "Healing Touch 804" was Wild Growth's: Healing Touch costs 1 049, its start−go difference less the
//    regeneration over its cast.
// 2. Mana regeneration: the calm segments' 121.9/s is their mean over casting and resting. Per window between two known values every
//    gain is the engine's (part (j)): the casting rate (mp5Casting 478.7/5 plus 16/5 per stack of the Coliseum trinket's Energized 67696)
//    below 5 000 ms since the last spend (U l.13330–13333), the resting rate (838.5/5 plus the same) after it, in and out of combat
//    alike (P l.1920–1930: no combat term). Three replay rules made the windows the server's: a spend's SMSG_POWER_UPDATE comes just
//    before its go (S l.4072, l.4093) and is read after it; a cast takes the cost of its start (S l.3659: a Clearcasting that procs
//    during a cast is the next one's, mana capture packet 3 900); a logged go is cast inside its ms, before that ms's regeneration.
// 3. The blooms (Lifebloom's 33778, Living Seed's 48503) name Paritydru as their caster: the heal's caster is the cast's original caster
//    (DoAllEffectOnTarget S l.2679, HealInfo S l.2835, SendHealSpellLog), the druid (D l.679, l.755; U l.1387–1390). The engine's heal log
//    is the original caster's (cast.ts hitTarget, the aura's caster) and every bloom pairs with it ((c), (i)); tools/parity-druid.ts's
//    LOGGED comment said the holder and is corrected.
// 4. Wild Growth's targets (and the T10 Rejuvenation's and Echoes of Light's: the same HealthPctOrderPred sort, D l.1186, SI l.1897–1912):
//    the server's six are the six lowest by health percent (Unit.h l.2315–2327); among members at full health std::list::sort keeps
//    the search's order (Spell::SearchAreaTargets S l.2194–2201, Cell::VisitObjects S l.2179, each cell's players in their GridRefMgr's
//    order, GridNotifiersImpl.h l.246–254, the latest linked first, GridReference.h l.30–35), which the log does not show. The engine
//    takes the world's unit order there. (f) holds the choice to the engine's wherever the health percents decide it, and counts the
//    ties; the replay then goes on with the log's choice.
// 5. Tranquility heals group 1 only: its trigger 48445 is TARGET_UNIT_CASTER_AREA_PARTY at the channel (76/34), the party area
//    (cast.ts isPartyAreaAtChannel); (g).

import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import { effectValue, powerCostOf } from "../src/engine/spells/damage.ts";
import { scripted } from "./scripted-rng.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { LOGGED, SPELL, type DruidFixture } from "../tools/parity-druid.ts";
import {
  DruidReplay, DruidView, LATE_TICK, MANA, manaToleranceOf, RAID, SHEET_BUFFS, toleranceOf, TREE_PASSIVE,
  type AuraD, type EnergizeD, type GoD, type HealPair, type PeriodicD, type PowerD, type ValuesD,
} from "./parity-druid-view.ts";

const replays = new Map<DruidFixture, DruidReplay>();
/** One replay per capture (each takes 10–20 s). */
function replayOf(capture: DruidFixture): DruidReplay {
  let r = replays.get(capture);
  if (!r) { r = new DruidReplay(new DruidView(capture)).run(); replays.set(capture, r); }
  return r;
}
const CAPTURES: [string, () => DruidFixture][] = [["raid", RAID], ["mana", MANA]];
const groupOf = (c: DruidFixture, guid: string) => c.members.find((m) => m.guid === guid)?.group;
const roleOf = (c: DruidFixture, guid: string) => c.members.find((m) => m.guid === guid)?.role;
/** The S1b2 bound: the rolls found reach each end of the range within this share of it, at n rolls (a 0.05 % chance to miss an end). */
const endShare = (n: number): number => 1 - 0.0005 ** (1 / n);
/** The direct heals of part (a): Healing Touch, Regrowth's direct part, Nourish, Swiftmend, Tranquility's ticks. */
const DIRECT = new Set<number>([SPELL.healingTouch, SPELL.regrowth, SPELL.nourish, SPELL.swiftmend, 48445]);
/** The HoTs of part (b): Rejuvenation, Regrowth, Lifebloom, Wild Growth, the T10 4P's Rejuvenation (Tranquility's HoT is a direct heal's trigger). */
const HOTS = new Set<number>([SPELL.rejuvenation, SPELL.regrowth, SPELL.lifebloom, SPELL.wildGrowth, LOGGED.t10Rejuvenation]);
/** The rolls' ranges: the engine's effect value (damage.ts effectValue: base points + 1 … + DieSides, with the spell mods) at its lowest and highest draw. */
function rangeOf(sheet: ReturnType<DruidView["sheetAt"]>, id: number): [number, number] {
  const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const d = addUnit(w, { kind: "player", name: "D", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const spell = spellInfo(id), e = spell.effects.find((x) => x.effect === 10)!;
  return [effectValue(d, spell, e, scripted([0]), { spell: id, applied: [] }), effectValue(d, spell, e, scripted([0.999999]), { spell: id, applied: [] })];
}
const ROLLED = [SPELL.healingTouch, SPELL.regrowth, SPELL.nourish];

for (const [name, load] of CAPTURES) {
  test(`(a) ${name}: every direct heal is one roll of the engine's chain, its crit the log's, its overheal the server's health's`, () => {
    const c = load(), r = replayOf(c);
    const direct = r.pairs.filter((p) => !p.logged.tick && DIRECT.has(p.logged.spell));
    assert.ok(direct.length > (name === "raid" ? 150 : 100), `${direct.length} direct heals`);
    assert.deepEqual(direct.filter((p) => !p.engine).map((p) => p.logged.i), [], "a logged direct heal the engine did not give");
    assert.deepEqual(direct.filter((p) => p.engine!.heal !== p.logged.heal || p.engine!.crit !== p.logged.crit).map((p) => [p.logged.i, p.logged.heal, p.engine!.heal]), []);
    // The draws: every roll found (no "no roll gives" in the replay), and the rolls reach both ends of each range.
    assert.deepEqual(r.unmatched.filter((u) => u.what.includes("no roll")), []);
    for (const id of ROLLED) {
      const [lo, hi] = rangeOf(r.view.sheetAt(0), id);
      const rolled = direct.filter((p) => p.logged.spell === id && p.engine!.rolled !== undefined).map((p) => p.engine!.rolled!);
      if (rolled.length < 10) continue;
      const share = endShare(rolled.length) * (hi - lo);
      assert.ok(Math.min(...rolled) >= lo && Math.max(...rolled) <= hi, `spell ${id}: rolls outside ${lo}–${hi}`);
      assert.ok(Math.min(...rolled) - lo <= share && hi - Math.max(...rolled) <= share, `spell ${id}: ${rolled.length} rolls ${Math.min(...rolled)}–${Math.max(...rolled)} reach the ends of ${lo}–${hi} within ${share.toFixed(0)}`);
    }
    const ambiguous = overhealMisses(c, r, direct);
    assert.ok(ambiguous.length <= direct.length * 0.1, `${ambiguous.length} ambiguous overheals`);
    console.log(`(a) ${name}: ${direct.length} direct heals equal (${direct.filter((p) => p.logged.crit).length} crits); overheal: ${direct.length - ambiguous.length} the server's, ${ambiguous.length} ambiguous (an unlogged change in the update)`);
  });

  test(`(b) ${name}: every HoT tick is the engine's tick of its aura, in count and amount, at its time`, () => {
    const c = load(), r = replayOf(c), tol = toleranceOf(c);
    const ticks = r.pairs.filter((p) => p.logged.tick && HOTS.has(p.logged.spell));
    assert.ok(ticks.length >= (name === "raid" ? 600 : 50), `${ticks.length} ticks`);
    assert.deepEqual(ticks.filter((p) => !p.engine).map((p) => [p.logged.i, p.logged.spell]), [], "a logged tick the engine did not tick");
    assert.deepEqual(r.extra.filter((e) => e.tick).map((e) => [e.t, e.spell]), [], "an engine tick the log does not have");
    assert.deepEqual(ticks.filter((p) => p.engine!.heal !== p.logged.heal).map((p) => [p.logged.i, p.logged.heal, p.engine!.heal]), []);
    assert.ok(!ticks.some((p) => p.logged.crit || p.engine!.crit), "no HoT tick crits (heal.ts healTick: chance 0)");
    // The time: within the tolerance, or delivered late (a stall: its receive time after it, the next tick back on its phase).
    const late = ticks.filter((p) => p.logged.at - (p.engine!.t + r.t0) > tol);
    const early = ticks.filter((p) => (p.engine!.t + r.t0) - p.logged.at > tol);
    assert.deepEqual(early.map((p) => p.logged.i), []);
    assert.ok(late.every((p) => p.logged.at - (p.engine!.t + r.t0) <= LATE_TICK) && late.length <= ticks.length * 0.01, `${late.length} late`);
    const ambiguous = overhealMisses(c, r, ticks);
    assert.ok(ambiguous.length <= ticks.length * 0.1);
    console.log(`(b) ${name}: ${ticks.length} ticks equal within ${tol} ms (${late.length} delivered late, ${r.earlyTicks.length} run before a recast in its update); overheal ${ambiguous.length} ambiguous`);
  });
}

/**
 * The pairs whose engine overheal is not the log's. Each must be ambiguous: an unlogged change of the member's health in that update
 * (a bot's own heal or regeneration, the tank's Bloodrage, a hit: P l.2028–2075, the bots' play), seen as the member's next update value
 * other than the replay's health before the heal plus the logged gain. A miss without such a change is an error. Returns the misses.
 */
function overhealMisses(c: DruidFixture, r: DruidReplay, pairs: readonly HealPair[]): HealPair[] {
  const misses = pairs.filter((p) => p.engine!.overheal !== p.logged.overheal);
  const plain = misses.filter((p) => {
    const next = r.view.nextHealth(p.logged.target, p.logged.i);
    return next !== undefined && p.health !== undefined && next.health === Math.min(p.health + p.logged.heal - p.logged.overheal, p.max ?? Infinity);
  });
  assert.deepEqual(plain.map((p) => [p.logged.i, p.logged.spell, p.logged.overheal, p.engine!.overheal]), [], `${c.source}: an overheal not the engine's without another change`);
  return misses;
}

test("(c) Lifebloom's bloom: the engine's at 1, 2 and 3 stacks, its mana back, no bloom from a recast at 3 stacks", () => {
  const c = RAID(), r = replayOf(c), view = r.view;
  const blooms = r.pairs.filter((p) => p.logged.spell === LOGGED.lifebloomBloom);
  assert.deepEqual(blooms.filter((p) => !p.engine || p.engine.heal !== p.logged.heal || p.engine.crit !== p.logged.crit).map((p) => p.logged.i), []);
  // The stacks the last aura update of the Lifebloom showed before its bloom (its removal comes in the bloom's update).
  const stacksBefore = (target: string, i: number): number => {
    for (let j = i; j > 0; j--) {
      const held = view.aurasAt(target, j).find((a) => a.spell === SPELL.lifebloom && a.caster === c.player);
      if (held) return held.stacks || 1;
    }
    return 0;
  };
  const byStacks = [1, 2, 3].map((n) => blooms.filter((p) => stacksBefore(p.logged.target, p.logged.i) === n).length);
  for (const n of byStacks) assert.ok(n >= 5, `blooms by stacks ${byStacks.join("/")}`);
  // The mana back (64372, D l.669): the engine's energizes, in order, equal the log's.
  const logged = c.packets.filter((p) => p.opcode === "SMSG_SPELLENERGIZELOG" && (p.d as EnergizeD).spell === LOGGED.lifebloomMana && (p.d as EnergizeD).caster === c.player).map((p) => (p.d as EnergizeD).amount);
  const engine = r.events.filter((x) => x.ev.e === "power" && x.ev.spell === LOGGED.lifebloomMana).map((x) => (x.ev as { amount: number }).amount);
  assert.deepEqual(engine, logged);
  // A recast at 3 stacks refreshes (SA l.1088–1109: the cap kept, the timers refreshed) and blooms nothing.
  const tol = toleranceOf(c);
  const recasts = r.casts.filter((x) => x.spell === SPELL.lifebloom && (view.aurasAt(x.logged[0]!, x.i).find((a) => a.spell === SPELL.lifebloom && a.caster === c.player)?.stacks ?? 0) === 3);
  for (const x of recasts) assert.ok(!blooms.some((p) => p.logged.target === x.logged[0] && Math.abs(p.logged.at - (x.at + r.t0)) <= tol), `a bloom at the recast of packet ${x.i}`);
  console.log(`(c) ${blooms.length} blooms equal, by stacks 1/2/3: ${byStacks.join("/")}; ${logged.length} mana backs equal (${[...new Set(logged)].join(", ")}); ${recasts.length} recasts at 3 stacks without a bloom`);
});

test("(d) Swiftmend: with the glyph the engine's heal and the HoT stays; without it the shorter of Rejuvenation and Regrowth goes", () => {
  const c = RAID(), r = replayOf(c), view = r.view;
  const casts = r.casts.filter((x) => x.spell === SPELL.swiftmend);
  const heals = r.pairs.filter((p) => p.logged.spell === SPELL.swiftmend);
  assert.equal(heals.length, casts.length);
  assert.deepEqual(heals.filter((p) => !p.engine || p.engine.heal !== p.logged.heal).map((p) => p.logged.i), []);
  const noglyph = c.segments.find((s) => s.kind === "noglyph")!;
  const consumed: Record<number, number> = { [SPELL.rejuvenation]: 0, [SPELL.regrowth]: 0 };
  for (const x of casts) {
    const target = x.logged[0]!;
    // The engine's removals at the cast's ms (an event's stamp is its step's: the launch runs in the step to its ms).
    const off = r.events.filter((e) => e.ev.e === "aura" && !e.ev.on && Math.abs(e.ev.t - x.at) <= 1 && r.guidOf(e.ev.unit) === target && (e.ev.spell === SPELL.rejuvenation || e.ev.spell === SPELL.regrowth));
    const inNoglyph = x.at + r.t0 >= noglyph.from && x.at + r.t0 <= noglyph.to;
    if (!inNoglyph) { assert.deepEqual(off, [], `packet ${x.i}: with the glyph nothing is consumed (SE l.1633–1635)`); continue; }
    assert.equal(off.length, 1, `packet ${x.i}: one HoT consumed`);
    const spell = (off[0]!.ev as { spell: number }).spell;
    consumed[spell]!++;
    // The log removes that HoT of the druid's in the same server update (its packet before or after the go's: one burst).
    const gone = c.packets.findIndex((p, j) => Math.abs(p.at - c.packets[x.i]!.at) <= 3 && p.opcode === "SMSG_AURA_UPDATE" && (p.d as AuraD).unit === target
      && (p.d as AuraD).auras.some((a) => a.spell === 0 && view.aurasAt(target, j).some((h) => h.slot === a.slot && h.spell === spell && h.caster === c.player)));
    assert.ok(gone > 0, `packet ${x.i}: the log removes the consumed ${spell}`);
  }
  assert.ok(consumed[SPELL.rejuvenation]! >= 3 && consumed[SPELL.regrowth]! >= 3, JSON.stringify(consumed));
  console.log(`(d) ${casts.length} Swiftmends equal; without the glyph Rejuvenation ${consumed[SPELL.rejuvenation]}, Regrowth ${consumed[SPELL.regrowth]} consumed, each the engine's and the log's`);
});

test("(e) Nourish with 0–4 of the druid's HoTs: the engine counts the log's, and (a) holds at each count", () => {
  const c = RAID(), r = replayOf(c), view = r.view;
  const hotsOf = (target: string, i: number) => view.aurasAt(target, i).filter((a) => a.caster === c.player && HOTS.has(a.spell)).length;
  const casts = r.casts.filter((x) => x.spell === SPELL.nourish);
  const counts = [0, 0, 0, 0, 0];
  for (const x of casts) {
    const logged = hotsOf(x.logged[0]!, x.i);
    assert.equal(x.hots, logged, `packet ${x.i}: the engine's HoTs on the target`);
    counts[logged]!++;
  }
  for (const n of counts) assert.ok(n >= 3, `Nourish by HoTs ${counts.join("/")}`);
  console.log(`(e) Nourish by HoTs 0–4: ${counts.join("/")} (the page's count: ${[0, 1, 2, 3, 4].map((n) => c.nourishes.filter((x) => x.seen === n).length).join("/")})`);
});

test("(f) Wild Growth: the six lowest by health percent, ties at full health counted; its decay of 1.4 a tick with the T10 2P", () => {
  const c = RAID(), r = replayOf(c), view = r.view;
  const casts = r.casts.filter((x) => x.spell === SPELL.wildGrowth);
  const same = casts.filter((x) => x.engine.length === x.logged.length && x.engine.every((g) => x.logged.includes(g)));
  const ties = casts.filter((x) => x.tie);
  assert.equal(same.length + ties.length, casts.length, "every choice the engine's, or a tie at full health");
  assert.ok(casts.every((x) => x.logged.length === 6), "six with the Glyph of Wild Growth (D l.1212)");
  assert.ok(casts.some((x) => x.logged.some((g) => groupOf(c, g) === 1) && x.logged.some((g) => groupOf(c, g) === 2)), "across the raid's groups");
  // The decay: _baseReduction 2 with the T10 2P's AddPct −30 (D l.2082–2086): 1.4, so each tick base × (1 + (6 − 1.4 (n − 1)) / 100).
  // Paritydru wears the 2P: 70658 is in his sheet (without it the reduction would be 2, the spec's "2 % a tick").
  assert.ok(view.sheetAt(0).auras.includes(70658));
  let series = 0;
  for (const x of casts) for (const g of x.logged) {
    const ticks = r.pairs.filter((p) => p.logged.tick && p.logged.spell === SPELL.wildGrowth && p.logged.target === g && p.logged.at >= x.at + r.t0 && p.logged.at <= x.at + r.t0 + 7500).map((p) => p.logged.heal);
    if (ticks.length !== 7) continue;
    series++;
    for (let k = 1; k < 7; k++) assert.ok(ticks[k]! < ticks[k - 1]!, `packet ${x.i}: falling ticks ${ticks.join(" ")}`);
    const ratio = ticks[6]! / ticks[0]!, want = (1 + (6 - 1.4 * 6) / 100) / 1.06;
    assert.ok(Math.abs(ratio - want) < 0.003, `packet ${x.i}: last/first ${ratio.toFixed(4)} for ${want.toFixed(4)} (r = 1.4)`);
  }
  assert.ok(series >= 50);
  console.log(`(f) ${casts.length} Wild Growths: ${same.length} the engine's six, ${ties.length} ties at full health (the server's search order); ${series} seven-tick series decaying at 1.4`);
});

test("(g) Tranquility heals the druid's group only: every logged tick on group 1, hurt group-2 members get none", () => {
  const c = RAID(), r = replayOf(c), view = r.view;
  const heals = r.pairs.filter((p) => p.logged.spell === 48445);
  assert.ok(heals.length > 100);
  assert.deepEqual(heals.filter((p) => groupOf(c, p.logged.target) !== 1).map((p) => p.logged.i), []);
  assert.deepEqual(heals.filter((p) => !p.engine).map((p) => p.logged.i), [], "each tick's set of members the engine's party area (cast.ts l.245)");
  assert.deepEqual(r.extra.filter((e) => e.spell === 48445), []);
  const channels = r.casts.filter((x) => x.spell === SPELL.tranquility);
  const hurt = new Set<string>();
  for (const x of channels) for (const m of c.members.filter((m) => m.group === 2)) {
    const h = view.healthAt(m.guid, x.i);
    if (h.health !== undefined && h.max !== undefined && h.health < h.max) hurt.add(m.guid);
  }
  assert.equal(hurt.size, 5, "each group-2 member was hurt in some channel");
  console.log(`(g) ${channels.length} channels, ${heals.length} ticks, all on group 1; group-2 members hurt during them: ${hurt.size}`);
});

test("(h) the Tree aura: the rounds' healed members hold 34123, the caster segment's none, and (a) and (b) hold with and without it", () => {
  const raid = replayOf(RAID()), mana = replayOf(MANA());
  const rounds = raid.pairs.filter((p) => p.engine && raid.view.segmentOf(p.logged.i)?.kind === "round");
  assert.ok(rounds.length > 1000 && rounds.every((p) => p.tree));
  const caster = mana.pairs.filter((p) => p.engine && mana.view.segmentOf(p.logged.i)?.kind === "caster" && !mana.view.formAt(p.logged.i));
  assert.ok(caster.length >= 4 && caster.every((p) => !p.tree && p.engine!.heal === p.logged.heal));
  console.log(`(h) ${rounds.length} heals in the rounds with 34123, ${caster.length} in the caster segment without it, all equal`);
});

test("(i) Living Seed: every crit of Healing Touch, Regrowth, Nourish and Swiftmend seeds its target, no other heal does; every bloom the engine's", () => {
  let seeds = 0, blooms = 0;
  for (const [, load] of CAPTURES) {
    const c = load(), r = replayOf(c);
    const crits = r.pairs.filter((p) => p.engine && !p.logged.tick && p.logged.crit && [SPELL.healingTouch, SPELL.regrowth, SPELL.nourish, SPELL.swiftmend].includes(p.logged.spell as 48378));
    type AuraEv = Extract<StreamEvent, { e: "aura" }>;
    const applies = r.events.flatMap((x) => (x.ev.e === "aura" && x.ev.on && x.ev.spell === LOGGED.livingSeed ? [{ ev: x.ev as AuraEv }] : []));
    // One seed per crit, at its ms and target (an event's stamp is its step's, within 1 ms of the heal's exact ms).
    // A crit at a member holding a seed refreshes it (no aura event); its amount is the bloom's, compared below.
    const held = (p: HealPair) => r.view.aurasAt(p.logged.target, p.logged.i).some((a) => a.spell === LOGGED.livingSeed && a.caster === c.player);
    for (const p of crits) assert.ok(held(p) || applies.some((x) => Math.abs(x.ev.t - p.engine!.t) <= 1 && r.guidOf(x.ev.unit) === p.logged.target), `packet ${p.logged.i}: the crit's seed`);
    for (const x of applies) assert.ok(crits.some((p) => Math.abs(p.engine!.t - x.ev.t) <= 1 && p.logged.target === r.guidOf(x.ev.unit)), `a seed at ${x.ev.t} without a crit`);
    // The log: each crit's seed update on its target in its burst.
    for (const p of crits) assert.ok(c.packets.some((q, j) => j > p.logged.i && q.at - c.packets[p.logged.i]!.at <= toleranceOf(c) && q.opcode === "SMSG_AURA_UPDATE" && (q.d as AuraD).unit === p.logged.target && (q.d as AuraD).auras.some((a) => a.spell === LOGGED.livingSeed)), `packet ${p.logged.i}: the log's seed`);
    seeds += new Set(applies.map((x) => `${x.ev.t}/${x.ev.unit}`)).size;
    const bloomPairs = r.pairs.filter((p) => p.logged.spell === LOGGED.livingSeedBloom);
    assert.deepEqual(bloomPairs.filter((p) => !p.engine || p.engine.heal !== p.logged.heal).map((p) => p.logged.i), []);
    assert.ok(bloomPairs.every((p) => roleOf(c, p.logged.target) === "tank"), "only the NPCs' swings at the tank bloom them (`.damage` procs nothing, CM l.3264)");
    blooms += bloomPairs.length;
  }
  assert.ok(blooms >= 5 && seeds >= 15, `${seeds} seeds, ${blooms} blooms`);
  console.log(`(i) ${seeds} seeds on crits, ${blooms} blooms equal`);
});

for (const [name, load] of CAPTURES) {
  test(`(j) ${name}: mana: each cost, the refunds, Innervate, and every regeneration window the engine's`, () => {
    const c = load(), r = replayOf(c), tol = toleranceOf(c);
    // The costs: an instant's start − go of one update the engine's cost (0 under Clearcasting); a cast's go power the engine's mana
    // after its launch (the cost and the regeneration over the cast) within one tolerance's regeneration.
    const resting = (838.4862 + 16 * 8) / 5;
    const instants = r.casts.filter((x) => x.castMs === 0 && x.start !== null && x.go !== null);
    assert.deepEqual(instants.filter((x) => x.start! - x.go! !== x.cost).map((x) => [x.i, x.spell, x.start! - x.go!, x.cost]), []);
    const timed = r.casts.filter((x) => x.castMs > 0 && x.go !== null);
    assert.deepEqual(timed.filter((x) => Math.abs(x.go! - x.after) > manaToleranceOf(c, resting)).map((x) => [x.i, x.spell, x.go, x.after]), []);
    const free = instants.filter((x) => x.clearcasting && x.cost === 0).length;
    // The refunds and energizes on Paritydru: Innervate's ten ticks (D l.618–633) the engine's.
    const innervate = c.packets.filter((p) => p.opcode === "SMSG_PERIODICAURALOG" && (p.d as PeriodicD).spell === SPELL.innervate && (p.d as PeriodicD).target === c.player).map((p) => ((p.d as PeriodicD).entry as { amount: number }).amount);
    const engineInnervate = r.events.filter((x) => x.ev.e === "power" && x.ev.spell === SPELL.innervate).map((x) => (x.ev as { amount: number }).amount);
    assert.deepEqual(engineInnervate, innervate);
    if (name === "mana") assert.deepEqual(innervate, new Array(10).fill(786));
    // Every window between two known values: the engine's gain the log's within one tolerance's regeneration.
    const windows = r.mana.slice(1).map((b, k) => ({ a: r.mana[k]!, b, logged: b.logged - r.mana[k]!.logged, engine: b.engine - r.mana[k]!.logged }));
    const off = windows.filter((w) => Math.abs(w.logged - w.engine) > manaToleranceOf(c, resting));
    assert.deepEqual(off.map((w) => [w.a.i, w.b.i, w.logged, w.engine]), []);
    const exact = windows.filter((w) => w.logged === w.engine).length;
    // The five-second switch moved by 500 ms moves (mp5Resting − mp5Casting) / 5 × 0.5 mana in a window that holds it.
    const margin = ((838.4862 - 478.7431) / 5) * 0.5;
    // The 2 s tick's SMSG_POWER_UPDATE and the update value after it in its burst are equal, or the next update's (its regeneration
    // of one update, at most 2 mana: the burst's receive times cannot tell the two updates apart).
    let same = 0, next = 0;
    for (const [i, p] of c.packets.entries()) {
      if (p.opcode !== "SMSG_POWER_UPDATE" || (p.d as PowerD).unit !== c.player || (p.d as PowerD).power !== 0) continue;
      const q = c.packets.slice(i + 1, i + 6).find((x) => (x.opcode === "SMSG_UPDATE_OBJECT" || x.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") && x.at - p.at <= 2 && (x.d as ValuesD).units.some((u) => u.guid === c.player && u.mana !== undefined));
      if (!q) continue;
      const d = (q.d as ValuesD).units.find((u) => u.guid === c.player)!.mana! - (p.d as PowerD).value;
      assert.ok(d >= 0 && d <= 2, `packet ${i}: ${d}`);
      if (d === 0) same++; else next++;
    }
    console.log(`(j) ${name}: ${instants.length} instant costs equal (${free} free under Clearcasting), ${timed.length} casts' go mana within ${manaToleranceOf(c, resting)}; Innervate ${engineInnervate.length} ticks; ${windows.length} windows within ${manaToleranceOf(c, resting)} (${exact} exact; tolerance ${tol} ms; the 4 500 ms mutant's ${margin.toFixed(0)}); ${same} 2 s ticks equal their update value (${next} the next update's)`);
  });
}

test("(j) the engine's premade holds Tree of Life's passive 5420: −20 % on the HoTs (the server character lacks it, finding 1)", () => {
  const costs = (without: number[]) => {
    const sheet = sheetOf({ cls: "druid", role: "healer", race: 4, icc: false, enhancements: false, buffs: SHEET_BUFFS, without });
    const w = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    const d = addUnit(w, { kind: "player", name: "D", cls: "druid", role: "healer", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    enableCaster(d);
    return [SPELL.rejuvenation, SPELL.regrowth, SPELL.lifebloom, SPELL.wildGrowth, SPELL.healingTouch].map((id) => powerCostOf(d, spellInfo(id), { spell: id, applied: [] }));
  };
  // 18, 29, 28, 23, 33 % of 3 496 with Moonglow's −9 %; with 5420 the HoTs' −20 % more (the percents add, P l.10035–10115).
  assert.deepEqual(costs([TREE_PASSIVE]), [572, 921, 978, 804, 1049]);
  assert.deepEqual(costs([]), [446, 719, 782, 643, 1049]);
});

for (const [name, load] of CAPTURES) {
  test(`(k) ${name}: healing threat: each NPC's druid threat at each of its updates the engine's (uint32 of × 100), and what each update adds`, () => {
    const c = load(), r = replayOf(c), tol = toleranceOf(c);
    const u = (x: number) => Math.trunc(Math.fround(Math.fround(x) * 100));
    /** The engine's values a druid event within the tolerance of the update may give (it falls on either side of it). */
    const sides = (npc: string, at: number, engine: number): number[] => {
      const h = r.threatHistory.get(npc)!;
      const near = h.filter((y) => Math.abs(y.t - at) <= tol).map((y) => u(y.value));
      const k = h.findLastIndex((y) => y.t <= at - tol);
      return [u(engine), ...near, ...(k >= 0 ? [u(h[k]!.value)] : [])];
    };
    let exact = 0, edge = 0;
    for (const x of r.threat) {
      if (x.logged === u(x.engine)) exact++;
      else if (sides(x.npc, x.at, x.engine).includes(x.logged)) edge++;
    }
    // What each update adds to the one before of the same NPC: a difference of the engine's equals it, ±2 for the two truncations of
    // × 100 (the start's float is somewhere in its first hundredth: the capture began in the fight), on either side of each update.
    const windows: { npc: string; i: number; logged: number; engine: number[] }[] = [];
    for (const npc of c.npcs) {
      const list = r.threat.filter((x) => x.npc === npc);
      for (let k = 1; k < list.length; k++) {
        const a = list[k - 1]!, b = list[k]!;
        const ea = sides(npc, a.at, a.engine), eb = sides(npc, b.at, b.engine);
        windows.push({ npc, i: b.i, logged: b.logged - a.logged, engine: eb.flatMap((y) => ea.map((x) => y - x)) });
      }
    }
    const off = windows.filter((w) => !w.engine.some((d) => Math.abs(d - w.logged) <= 2));
    console.log(`(k) ${name}: ${r.threat.length} threat values: ${exact} exact, ${edge} at an update's edge; ${windows.length} updates' additions: ${windows.length - off.length} the engine's, ${off.length} not (${off.slice(0, 8).map((w) => `${w.i} ${w.npc.slice(-2)} ${w.logged}`).join(", ")})`);
    assert.ok(edge <= r.threat.length * 0.1);
    assert.ok(off.length <= windows.length * 0.01, `${off.length} additions off`);
    // A heal of a passive member (on no NPC's list) changes no NPC's druid threat: the updates around only such heals add nothing.
    let passive = 0;
    for (const npc of c.npcs) {
      const list = r.threat.filter((x) => x.npc === npc);
      for (let k = 1; k < list.length; k++) {
        const a = list[k - 1]!, b = list[k]!;
        const between = c.packets.slice(a.i + 1, b.i);
        // (Any go of the druid's, a proc's on himself too, has its own threat: HandleThreatSpells, threat.ts threatSpells.)
        if (between.some((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === c.player)) continue;
        const events = between.filter((p) => (p.d as { caster?: string }).caster === c.player && ["SMSG_SPELLHEALLOG", "SMSG_PERIODICAURALOG", "SMSG_SPELLENERGIZELOG"].includes(p.opcode));
        // (A Rejuvenation tick, the T10's too, procs the relic's Soothing 71184 on the druid, whose cast's threat lands: not only passive.)
        if (!events.length || events.some((p) => { const d = p.d as { target: string; spell: number }; return roleOf(c, d.target) !== "other" || d.spell === SPELL.rejuvenation || d.spell === LOGGED.t10Rejuvenation; })) continue;
        if (b.at - a.at < 3 * tol) continue;
        assert.equal(b.logged, a.logged, `packets ${a.i}–${b.i}: only passive members healed`);
        passive++;
      }
    }
    console.log(`(k) ${name}: ${passive} updates after heals of passive members only, each adding nothing`);
  });
}
