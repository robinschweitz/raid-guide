// 18 Dec 2026, the Unholy Death Knight's Shadowmourne 49623 (scripts/items.ts): its equip aura 71903 (spell_item_shadowmourne, spell_item.cpp
// "I" l.2596–2664) gathers Soul Fragments 71905 (spell_item_shadowmourne_soul_fragment, l.2666–2710); the tenth casts Chaos Bane 71904 at the
// proc target and the buff 73422 on the holder. Blood-Caked Blade's and Scourge Strike's Shadowmourne branch (spell_dk.cpp "DK" l.622–636,
// l.2283–2297) is shadowmourneSoulFragment. The Unholy premade (Draenei, deathknight:melee:unholy) wears it; the sheet keeps Shadowmourne's
// aura (and Blood-Caked Blade's where a test names it) and the passives without a proc or a script (frost-helpers.ts frostSheet's rule:
// Butchery, Unholy Blight, Wandering Plague and the other Unholy scripts are not this test's); the kit is empty.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procConditionsOf, procOf, recordOf, scriptNamesOf, spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { ppmChance, type ProcEvent } from "../src/engine/spells/procs.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { shadowmourneSoulFragment } from "../src/engine/spells/scripts/items.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { scripted } from "./frost-helpers.ts";

const SHADOWMOURNE = 71903, FRAGMENT = 71905, CHAOS_BANE = 71904, BUFF = 73422, LOW = 72521, HIGH = 72523;
const BCB = 49628, BLOOD_PLAGUE = 55078, SCOURGE_STRIKE = 55271, AUTO_ATTACK = 6603, KEY = "deathknight:melee:unholy";

/** The Unholy premade's sheet with `keep` and the passives without a proc or a script. */
function unholySheet(keep: readonly number[]): Sheet {
  const sheet = sheetOf({ cls: "deathknight", role: "melee", spec: "unholy", race: 11, icc: false, enhancements: false });
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
}

/** The lab: the DK 3 yd before the dummy, in combat, with an empty kit; `extra` more dummies at their places. */
function lab(opts: { seed?: number; keep?: readonly number[]; extra?: { x: number; y: number }[] } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = unholySheet(opts.keep ?? [SHADOWMOURNE]);
  const dk = addUnit(world, { kind: "player", name: "Unholy", cls: "deathknight", role: "melee", spec: "unholy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const dummy = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
  const others = (opts.extra ?? []).map((at) => dummyModule.spawn(world, at, Math.PI));
  world.combatStart = 0;
  for (const d of [dummy, ...others]) { d.ai["engaged"] = true; d.ai["combatTimers"] = { [dk.id]: 5000 }; }
  const kits = KITS as Record<string, readonly number[]>;
  const kit = kits[KEY]!;
  kits[KEY] = [];
  try { enableCaster(dk); } finally { kits[KEY] = kit; }
  dk.target = dummy.id;
  return { world, dk, dummy, others, systems: [spellRunner(() => null), expireAuras] };
}

const stacksOf = (u: Unit): number => u.auras.find((a) => a.spell === FRAGMENT)?.stacks ?? (u.auras.some((a) => a.spell === FRAGMENT) ? 1 : 0);
const holdsAura = (u: Unit, spell: number): boolean => u.auras.some((a) => a.spell === spell);
const chaosBaneHits = (world: World, unit: Unit) => eventsOf(world.events, "damage").filter((e) => e.spell === CHAOS_BANE && e.unit === unit.id);

/** The hook's ProcCall for an event of `spell` (null: a white swing) with `damage` at the dummy. */
function callOf(l: ReturnType<typeof lab>, spell: SpellInfo | null, damage: number | null = 1000) {
  const ev: ProcEvent = { actor: l.dk, target: l.dummy, typeMask: 0x4, spellTypeMask: 1, phase: 2, hitMask: 1, spell, school: 1, cast: null, damage, at: l.world.time };
  return { world: l.world, holder: l.dk, caster: l.dk, spell: SHADOWMOURNE, record: recordOf(SHADOWMOURNE)!, held: null, amount: () => 0, ev };
}
const script = () => auraScripts["spell_item_shadowmourne"]!;

test("CheckProc (I l.2610–2635): a white swing and Blood Plague proc; another Death Knight spell does not; none under the buff", () => {
  const l = lab();
  assert.equal(script().checkProc!(callOf(l, null)), true, "a white swing");
  assert.equal(script().checkProc!(callOf(l, spellInfo(BLOOD_PLAGUE))), true, "Blood Plague 55078's tick");
  assert.equal(script().checkProc!(callOf(l, spellInfo(SCOURGE_STRIKE))), false, "Scourge Strike: SPELLFAMILY_DEATHKNIGHT");
  assert.equal(script().checkProc!(callOf(l, spellInfo(CHAOS_BANE))), true, "a generic spell with damage");
  // A damage info with 0 damage: only a spell with 0x2 | 0x20 | 0x4000 in the first family word (flag96::HasFlag), whatever its family.
  const flagged = { ...spellInfo(SCOURGE_STRIKE), familyFlags: [0x20, 0, 0] as [number, number, number] };
  assert.equal(script().checkProc!(callOf(l, flagged, 0)), true, "0 damage, flag 0x20");
  assert.equal(script().checkProc!(callOf(l, spellInfo(CHAOS_BANE), 0)), false, "0 damage, no flag");
  l.dk.auras.push({ spell: BUFF, until: 10_000, source: l.dk.id } as Aura);
  assert.equal(script().checkProc!(callOf(l, null)), false, "Chaos Bane's buff on the holder");
});

test("the stack changes (I l.2676–2695): Visual Low at 1, Visual High at 6, the buff at 10; the tenth casts Chaos Bane at the proc target", () => {
  const l = lab();
  const hook = script().effectProc![0]!;
  const strength = () => l.dk.sheet!.stats[0]!;
  const bare = strength();
  hook(callOf(l, null));
  // +30 strength a fragment (MOD_STAT misc 0, held: character/held.ts), with the sheet's strength percents.
  assert.ok(strength() >= bare + 30, `${bare} → ${strength()}`);
  for (let n = 2; n <= 9; n++) {
    assert.equal(hook(callOf(l, null)), "prevent");
    assert.equal(stacksOf(l.dk), n);
    assert.equal(holdsAura(l.dk, LOW), n < 6, `Visual Low at ${n}`);
    assert.equal(holdsAura(l.dk, HIGH), n >= 6, `Visual High at ${n}`);
  }
  hook(callOf(l, null));
  // The tenth: the buff 73422 (+270 MOD_STAT, 10 s), the fragments and both visuals gone (l.2651–2652, l.2697–2702).
  assert.equal(stacksOf(l.dk), 0, "the fragments are removed");
  assert.ok(holdsAura(l.dk, BUFF), "Chaos Bane's buff on the DK");
  assert.ok(!holdsAura(l.dk, LOW) && !holdsAura(l.dk, HIGH), "no visual left");
  assert.ok(strength() >= bare + 270, `the buff's +270: ${bare} → ${strength()}`);
  const buff = l.dk.auras.find((a) => a.spell === BUFF)!;
  assert.equal(buff.until - l.world.time, 10_000);
  run(l.world, 2000, l.systems);
  // 71904: 1900–2100 shadow (bp 1899, 201 sides) at the enemies within 15 yd of the target (TARGET_UNIT_DEST_AREA_ENEMY 16).
  const hits = chaosBaneHits(l.world, l.dummy);
  assert.equal(hits.length, 1, JSON.stringify(eventsOf(l.world.events, "damage").filter((e) => e.spell === CHAOS_BANE)));
  assert.ok(hits[0]!.amount > 0);
});

test("Chaos Bane hits the enemies within 15 yd of the proc target and shares its damage among them (SPELL_ATTR0_CU_SHARE_DAMAGE, SE l.341–353)", () => {
  const tenth = (extra: { x: number; y: number }[]) => {
    const l = lab({ extra });
    l.dk.rng = scripted(0.5, 512);
    for (let n = 1; n <= 10; n++) script().effectProc![0]!(callOf(l, null));
    run(l.world, 2000, l.systems);
    return { l, at: (u: Unit) => chaosBaneHits(l.world, u).map((e) => e.amount) };
  };
  const one = tenth([]);
  const [alone] = one.at(one.l.dummy);
  // The area takes a unit within the radius + its combat reach (IsWithinDist3d, O l.1359–1362: 15 + the dummy's 2.5): a second dummy 14 yd
  // from the target (17 yd from the DK) is hit; a third 18 yd from it is not.
  const two = tenth([{ x: 17, y: 0 }, { x: 3, y: 18 }]);
  const [first] = two.at(two.l.dummy), [second] = two.at(two.l.others[0]!);
  assert.deepEqual(two.at(two.l.others[1]!), [], "18 yd from the target: outside 17.5");
  assert.ok(first !== undefined && second !== undefined, "both within 15 yd are hit");
  // damage /= count before the done and taken bonuses: each takes half (± the truncations).
  assert.ok(Math.abs(first! - alone! / 2) <= 2 && Math.abs(second! - alone! / 2) <= 2, `${alone} alone, ${first} and ${second} shared`);
});

// n: 10 seeds × 120 s of main-hand swings (about 300 damaging swings outside the buff). A 4.5 sigma binomial band: a coarse check (owner, 23 Nov).
test("white swings gather fragments at 12 procs per minute on the 3.7 s weapon (spell_proc 71903); none while the buff is up", () => {
  let procs = 0, swings = 0, p = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const l = lab({ seed });
    p = ppmChance(l.dk, SHADOWMOURNE, null, 0);
    startAttack(l.dk, l.dummy.id, 0);
    run(l.world, 120_000, l.systems);
    // The buff's windows from its aura events, by their place in the stream (the tenth fragment comes just before the buff, at its time).
    const events = l.world.events, windows: [number, number][] = [];
    events.forEach((e, k) => {
      if (e.e !== "aura" || e.spell !== BUFF || e.unit !== l.dk.id) return;
      if (e.on) windows.push([k, Infinity]); else windows[windows.length - 1]![1] = k;
    });
    const buffed = (k: number) => windows.some(([a, b]) => k > a && k < b);
    const fragments = events.flatMap((e, k) => (e.e === "spell" && e.spell === FRAGMENT && e.unit === l.dk.id ? [k] : []));
    assert.deepEqual(fragments.filter(buffed).map((k) => events[k]!.t), [], "no fragment while Chaos Bane's buff is up");
    assert.ok(windows.length >= 1, `seed ${seed}: a Chaos Bane in 120 s`);
    procs += fragments.length;
    swings += events.filter((e, k) => e.e === "damage" && e.spell === AUTO_ATTACK && e.source === l.dk.id && e.amount > 0 && !buffed(k)).length;
  }
  // 3700 × 12 / 600 = 74 % (U l.10288–10300).
  assert.ok(Math.abs(p - 74) < 1e-4, `${p}`);
  p /= 100;
  const sd = Math.sqrt(swings * p * (1 - p));
  assert.ok(Math.abs(procs - swings * p) < 4.5 * sd, `procs ${procs} of ${swings} swings`);
});

test("the Death Knight branch (DK l.622–636): 75 %, with Shadowmourne and without the buff, a fragment; the tenth Chaos Bane at the actor", () => {
  const branch = (draw: number, setup: (l: ReturnType<typeof lab>) => void = () => {}, keep: readonly number[] = [SHADOWMOURNE]) => {
    const l = lab({ keep });
    setup(l);
    l.dk.rng = scripted(draw, 64);
    shadowmourneSoulFragment(l.world, l.dk, 0);
    return { l, drawn: 64 - l.dk.rng.script!.length };
  };
  const hit = branch(0.74);
  assert.equal(stacksOf(hit.l.dk), 1, "roll_chance_i(75) passes below 0.75");
  assert.equal(stacksOf(branch(0.75).l.dk), 0, "and fails at 0.75");
  assert.equal(branch(0.9, () => {}, []).drawn, 1, "the roll is drawn without Shadowmourne too");
  assert.equal(stacksOf(branch(0.5, () => {}, []).l.dk), 0, "no fragment without 71903");
  assert.equal(stacksOf(branch(0.5, (l) => l.dk.auras.push({ spell: BUFF, until: 10_000, source: l.dk.id } as Aura)).l.dk), 0, "none under the buff");
  // The tenth: Chaos Bane at the actor itself (CastSpell(GetActor(), …), l.632): the dummy 3 yd away is within its 15 yd.
  const l = lab();
  l.dk.rng = scripted(0.5, 512);
  for (let n = 1; n <= 10; n++) shadowmourneSoulFragment(l.world, l.dk, 0);
  assert.equal(stacksOf(l.dk), 0);
  assert.ok(holdsAura(l.dk, BUFF));
  run(l.world, 2000, l.systems);
  assert.equal(chaosBaneHits(l.world, l.dummy).length, 1);
  assert.equal(chaosBaneHits(l.world, l.dk).length, 0, "the actor is no enemy of its own area");
});

test("Blood-Caked Blade's proc runs the branch after its strike (DK l.619–636)", () => {
  const l = lab({ keep: [SHADOWMOURNE, BCB] });
  l.dk.rng = scripted(0.5, 64);
  const call = { ...callOf(l, null), spell: BCB, record: recordOf(BCB)! };
  auraScripts["spell_dk_blood_caked_blade"]!.effectProc![0]!(call);
  assert.equal(stacksOf(l.dk), 1);
});

test("Chaos Bane with nobody in its area (its target dead at the tenth fragment): the cast ends without a missile and without a hit (Spell::handle_delayed S l.4310–4385)", () => {
  const l = lab();
  const hook = script().effectProc![0]!;
  for (let n = 1; n <= 9; n++) hook(callOf(l, null));
  l.dummy.alive = false; l.dummy.hp = 0;
  assert.doesNotThrow(() => hook(callOf(l, null)));
  assert.ok(holdsAura(l.dk, BUFF), "the buff still comes");
  run(l.world, 2000, l.systems);
  assert.equal(chaosBaneHits(l.world, l.dummy).length, 0);
  assert.ok(eventsOf(l.world.events, "spell").some((e) => e.spell === CHAOS_BANE), "Chaos Bane is cast");
});
