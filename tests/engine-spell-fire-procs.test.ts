import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { procHit } from "../src/engine/spells/procs.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { critChance } from "../src/engine/spells/rolls.ts";
import { defineSpellForTest, recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casts, lab, PROC_AURAS } from "./spell-helpers.ts";

type Lab = ReturnType<typeof lab>;
const hit = (w: Lab, spell: number, r: { crit?: boolean; miss?: boolean }, at: number) =>
  procHit(w.world, w.mage, w.dummy, spellInfo(spell), { spell, applied: [] }, { damage: r.miss ? 0 : 1000, crit: !!r.crit, miss: !!r.miss }, at);
const hasHotStreak = (w: Lab) => w.mage.auras.some((a) => a.spell === 48108);

test("Hot Streak: two crits in a row of its spells; a non-crit resets; a miss does not; Pyroblast does not count (MAGE l.1272–1294)", () => {
  const a = lab(() => null);
  hit(a, 42833, { crit: true }, 0); hit(a, 42833, { crit: true }, 10);
  assert.ok(hasHotStreak(a));
  const b = lab(() => null);
  hit(b, 42833, { crit: true }, 0); hit(b, 42873, {}, 10); hit(b, 42859, { crit: true }, 20);
  assert.ok(!hasHotStreak(b), "reset by the non-crit");
  const c = lab(() => null);
  hit(c, 42833, { crit: true }, 0); hit(c, 42833, { miss: true }, 10); hit(c, 42833, { crit: true }, 20);
  assert.ok(hasHotStreak(c), "a miss is no damage event: the count goes on");
  const d = lab(() => null);
  hit(d, 42833, { crit: true }, 0); hit(d, 42891, { crit: true }, 10);
  assert.ok(!hasHotStreak(d));
  hit(d, 42833, { crit: true }, 20);
  assert.ok(hasHotStreak(d), "the Pyroblast between did not count");
});

test("Hot Streak's _critStreak belongs to the aura instance (MAGE l.1302): a removed and re-applied aura starts at 0", () => {
  // The talent comes off the sheet so that only the held aura instances count crits (the passive one would count both).
  const w = lab(() => null, { without: [PROC_AURAS.hotStreak] });
  w.mage.auras.push({ spell: PROC_AURAS.hotStreak, until: Infinity, source: w.mage.id, since: 0 });
  hit(w, 42833, { crit: true }, 0);
  w.mage.auras.splice(w.mage.auras.findIndex((a) => a.spell === PROC_AURAS.hotStreak), 1);
  w.mage.auras.push({ spell: PROC_AURAS.hotStreak, until: Infinity, source: w.mage.id, since: 10 });
  hit(w, 42833, { crit: true }, 10);
  assert.ok(!hasHotStreak(w), "one crit on the new aura");
  hit(w, 42833, { crit: true }, 20);
  assert.ok(hasHotStreak(w));
});

test("the instant Pyroblast consumes Hot Streak at its cast and gives Pushing the Limit (T10 2P, MAGE l.1158–1165)", () => {
  // Master of Elements and Burnout stay off: a crit's mana back or drain would change the cost measured below.
  const w = lab(casts(42891), { without: [PROC_AURAS.masterOfElements, PROC_AURAS.burnout] });
  castTriggered(w.world, w.mage, w.mage, 48108, 0);
  const before = w.mage.power!;
  run(w.world, 50, w.systems);
  assert.ok(!hasHotStreak(w));
  assert.ok(w.mage.auras.some((a) => a.spell === 70753));
  assert.equal(eventsOf(w.world.events, "cast").length, 0, "no cast bar: instant");
  assert.equal(casterState(w.mage)!.log.length + casterState(w.mage)!.missiles.length, 1);
  // 48108 has no COST mod (Spell.dbc 48108: effect 0 only, CASTING_TIME): the instant Pyroblast pays in full. The
  // step's regeneration follows (runner.ts regenerate): 50 ms at the casting rate, the spend being at 0 (P l.1920–1930).
  const f = Math.fround;
  const regen = Math.trunc(f(f(f(f(w.mage.sheet!.mp5Casting / 5) * f(0.001)) * 50)));
  assert.equal(w.mage.power, before - powerCostOf(w.mage, spellInfo(42891)) + regen, "it still costs mana");
});

test("a Pyroblast begun before Hot Streak came does not consume it (REQ_SPELLMOD); the next, begun with it, does at once", () => {
  const w = lab(casts(42891));
  run(w.world, 100, w.systems);
  const first = casterState(w.mage)!.casting!;
  castTriggered(w.world, w.mage, w.mage, 48108, w.world.time);
  run(w.world, first.ends - w.world.time + 50, w.systems);
  const pyros = eventsOf(w.world.events, "spell").filter((e) => e.spell === 42891);
  assert.equal(pyros.length, 2, "the first at its end, the second at once");
  const off = eventsOf(w.world.events, "aura").find((e) => e.spell === 48108 && !e.on)!;
  assert.equal(off.t, pyros[1]!.t, "consumed by the second, at its cast");
  assert.equal(eventsOf(w.world.events, "cast").filter((e) => e.spell === 42891).length, 1, "only the first had a cast bar");
});

test("Improved Scorch: Scorch puts 22959 on the target (+5 % spell crit taken); 22959 never misses (DAMAGE_CLASS_NONE of a class family, O l.3812–3815)", () => {
  const w = lab(casts(42859), { seed: 4 });
  const before = critChance(w.mage, w.dummy, spellInfo(42833));
  run(w.world, 60_000, w.systems);
  assert.ok(w.dummy.auras.some((a) => a.spell === 22959));
  assert.ok(Math.abs(critChance(w.mage, w.dummy, spellInfo(42833)) - before - 5) < 1e-4);
  const landed = eventsOf(w.world.events, "damage").filter((e) => e.spell === 42859).length;
  assert.equal(eventsOf(w.world.events, "spell").filter((e) => e.spell === 22959).length, landed, "one 22959 for each Scorch that hit");
  assert.equal(eventsOf(w.world.events, "miss").filter((e) => e.spell === 22959).length, 0);
});

test("Master of Elements: a fire crit gives back 30 % of the spell's base cost (MAGE l.841–867)", () => {
  const w = lab(() => null);
  w.mage.power = 1_000;
  hit(w, 42833, { crit: true }, 0);
  const s = spellInfo(42833);
  const base = s.cast.manaCost + Math.trunc(Math.fround(Math.fround(w.mage.sheet!.baseMana * s.cast.manaCostPct) / 100));
  const back = eventsOf(w.world.events, "power").find((e) => e.spell === 29077)!;
  assert.equal(back.amount, Math.trunc(Math.fround(Math.fround(base * 30) / 100)));
  // A non-crit gives nothing (spell_proc HitMask PROC_HIT_CRITICAL).
  const n = lab(() => null);
  n.mage.power = 1_000;
  hit(n, 42833, {}, 0);
  assert.equal(eventsOf(n.world.events, "power").filter((e) => e.spell === 29077).length, 0);
});

test("Burnout: a crit drains 5 % of the spell's cost (MAGE l.222–231, l.244–252); its cooldown stops a second within 8 ms", () => {
  const w = lab(() => null);
  w.mage.power = 10_000;
  // The cost at the first crit: the second brings Arcane Concentration's Clearcasting (seed 1), which makes it 0 after.
  const cost = powerCostOf(w.mage, spellInfo(42833));
  hit(w, 42833, { crit: true }, 0);
  hit(w, 42833, { crit: true }, 5);
  const drains = eventsOf(w.world.events, "power").filter((e) => e.spell === 44450);
  assert.deepEqual(drains.map((e) => e.amount), [-Math.trunc(Math.fround(Math.fround(cost * 5) / 100))]);
  hit(w, 42833, { crit: true }, 8);
  // The drain's cast, not its mana: under that Clearcasting the cost, and so the drain, is 0 (no power event).
  assert.equal(eventsOf(w.world.events, "spell").filter((e) => e.spell === 44450).length, 2, "8 ms on, the cooldown is over");
});

/** Records each result of Molten Armor's CheckProc and answers false, so that its trigger 43044 (not exported) is never cast. */
function spyMoltenArmor(t: TestContext): boolean[] {
  const script = auraScripts["spell_mage_molten_armor"]!, check = script.checkProc!, seen: boolean[] = [];
  script.checkProc = (c) => { seen.push(check(c)); return false; };
  t.after(() => { script.checkProc = check; });
  return seen;
}
const spellHitOnMage = (w: Lab, at: number) =>
  procHit(w.world, w.dummy, w.mage, spellInfo(42833), { spell: 42833, applied: [] }, { damage: 1000, crit: false, miss: false }, at);

test("Molten Armor's check (MAGE l.164–180) is reached by a spell hit on the mage; without Molten Shields it says no", (t) => {
  const w = lab(() => null);
  const seen = spyMoltenArmor(t);
  spellHitOnMage(w, 0);
  assert.deepEqual(seen, [false], "TAKEN_SPELL_MAGIC_DMG_CLASS_NEG passes its spell_proc row; the script declines");
  // Unspied: no proc, no 43044.
  const u = lab(() => null);
  spellHitOnMage(u, 0);
  assert.equal(eventsOf(u.world.events, "spell").length, 0);
});

test("Molten Armor with Molten Shields (MAGE l.175–177): a spell hit procs at its rank × 50 % (GetRank 1 outside a chain)", (t) => {
  // A made-up Molten Shields: the mage family's ADD_FLAT_MODIFIER effect 0 with SpellIconID 16, outside a rank chain, no
  // proc of its own. The rule is AzerothCore's; only the input is made up.
  const { talentRank: _rank, ...base } = recordOf(12873)!;
  t.after(defineSpellForTest(990016, { ...base, name: "Molten Shields (test)", icon: 16, procFlags: 0, procChance: 0, procCharges: 0,
    effects: [{ ...base.effects[1]!, i: 0 }] }));
  const w = lab(() => null);
  w.mage.auras.push({ spell: 990016, until: Infinity, source: w.mage.id, since: 0 });
  const seen = spyMoltenArmor(t);
  for (let i = 0; i < 400; i++) spellHitOnMage(w, i);
  const yes = seen.filter(Boolean).length, sd = Math.sqrt(400 * 0.5 * 0.5);
  assert.equal(seen.length, 400);
  assert.ok(Math.abs(yes - 200) < 4 * sd, `${yes} of 400`);
});
