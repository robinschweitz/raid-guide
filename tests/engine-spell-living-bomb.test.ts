import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, run } from "../src/engine/world.ts";
import { removeAuraEntry, kill } from "../src/engine/combat.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { lab } from "./spell-helpers.ts";

const once = (spell: number, times = 1): Decider => { let n = 0; return (_w, unit) => (n++ < times ? { spell, target: unit.target! } : null); };
const explosions = (w: ReturnType<typeof lab>) => eventsOf(w.world.events, "spell").filter((e) => e.spell === 55362);
const bomb = (w: ReturnType<typeof lab>) => w.dummy.auras.find((a) => a.spell === 55360 && a.source === w.mage.id)!;

test("Living Bomb explodes when it runs out, at that ms, after its last tick and its removal (MAGE l.776–786)", () => {
  const w = lab(once(55360));
  run(w.world, 20_000, w.systems);
  const landed = casterState(w.mage)!.log[0]!;
  assert.ok(!landed.miss, "seed 1 hits");
  assert.equal(explosions(w).length, 1);
  const off = w.world.events.findIndex((e) => e.e === "aura" && !e.on && e.spell === 55360);
  const boom = w.world.events.indexOf(explosions(w)[0]!);
  const lastTick = w.world.events.findLastIndex((e) => e.e === "damage" && e.tick === true && e.spell === 55360);
  assert.ok(lastTick < off && off < boom, "the last tick, then the removal, then the explosion");
  assert.equal(w.world.events[boom]!.t, Math.ceil((landed.landed + 12_000) / 50) * 50);
  assert.equal(explosions(w)[0]!.target, w.dummy.id, "cast at the holder");
});

test("on dispel it explodes; on death, and on a refresh, it does not", () => {
  const a = lab(once(55360));
  run(a.world, 3_000, a.systems);
  removeAuraEntry(a.world, a.dummy, bomb(a), "enemySpell");
  assert.equal(explosions(a).length, 1);
  const b = lab(once(55360));
  run(b.world, 3_000, b.systems);
  kill(b.world, b.dummy);
  assert.equal(explosions(b).length, 0);
  // A scripted removal (AURA_REMOVE_BY_DEFAULT) and a cancel do not explode either (MAGE l.779–780).
  for (const mode of ["default", "cancel"] as const) {
    const d = lab(once(55360));
    run(d.world, 3_000, d.systems);
    removeAuraEntry(d.world, d.dummy, bomb(d), mode);
    assert.equal(explosions(d).length, 0, mode);
  }
  // Two casts a GCD apart: the first's expiry (about 12 s) passes without an explosion, the second's brings one.
  const c = lab(once(55360, 2));
  run(c.world, 3_000, c.systems);
  const hits = casterState(c.mage)!.log.filter((x) => !x.miss);
  assert.equal(hits.length, 2, "both casts hit (pick a seed that does)");
  run(c.world, hits[0]!.landed + 12_500 - c.world.time, c.systems);
  assert.equal(explosions(c).length, 0, "the second cast refreshed the first");
  run(c.world, hits[1]!.landed + 12_500 - c.world.time, c.systems);
  assert.equal(explosions(c).length, 1);
});

test("the explosion hits every enemy within 10 yd + its combat reach of the target, each with its own hit roll (S l.9502–9519)", () => {
  const w = lab(once(55360));
  // 10 + 2.5 yd: 12.5 yd from the dummy is in, 12.6 yd out.
  const near = addUnit(w.world, { kind: "boss", name: "Near", level: 83, pos: { x: 30, y: 12.5 }, maxHp: 50_000_000, combatReach: 2.5 });
  const far = addUnit(w.world, { kind: "boss", name: "Far", level: 83, pos: { x: 30, y: 12.6 }, maxHp: 50_000_000, combatReach: 2.5 });
  run(w.world, 20_000, w.systems);
  const touched = (unit: number) => w.world.events.some((e) => (e.e === "damage" || e.e === "miss") && e.spell === 55362 && e.unit === unit);
  assert.ok(touched(w.dummy.id) && touched(near.id));
  assert.ok(!touched(far.id));
  assert.ok(!w.world.events.some((e) => (e.e === "damage" || e.e === "miss") && e.spell === 55362 && e.unit === w.mage.id), "not the caster");
});

test("SUPPRESS_TARGET_PROCS: no threat on a creature not engaged (ThreatManager::AddThreat TM l.399–400)", () => {
  const w = lab(once(55360));
  const near = addUnit(w.world, { kind: "boss", name: "Near", level: 83, pos: { x: 30, y: 5 }, maxHp: 50_000_000, combatReach: 2.5 });
  run(w.world, 20_000, w.systems);
  const damage = eventsOf(w.world.events, "damage").filter((e) => e.spell === 55362);
  assert.ok(damage.some((e) => e.unit === near.id), "the explosion hit Near (pick a seed that does)");
  assert.equal(near.threat[w.mage.id], undefined);
  // The dummy has the mage on its list since Living Bomb's ticks: the explosion adds its damage.
  const ticks = eventsOf(w.world.events, "damage").filter((e) => e.spell === 55360 && e.unit === w.dummy.id).reduce((s, e) => s + e.amount, 0);
  assert.ok(w.dummy.threat[w.mage.id]! > ticks);
});

test("a dead caster's bomb still explodes: 55362 has SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD (Spell::CheckCast S l.5877)", () => {
  assert.equal(spellInfo(55362).attributes & 0x00800000, 0x00800000);
  const w = lab(once(55360));
  run(w.world, 3_000, w.systems);
  kill(w.world, w.mage);
  run(w.world, 15_000, w.systems);
  assert.equal(explosions(w).length, 1);
});

test("Master of Elements on an explosion crit gives back 30 % of Living Bomb's cost (MAGE l.846–866)", () => {
  // Living Bomb whenever the dummy has none of the mage's: only the explosions can crit for Master of Elements
  // (its flags are DONE_SPELL_MAGIC_DMG_CLASS_NEG; the ticks are periodic, the application deals nothing).
  const bombs: Decider = (world, unit) => (world.units[unit.target!]!.auras.some((a) => a.spell === 55360 && a.source === unit.id) ? null : { spell: 55360, target: unit.target! });
  const w = lab(bombs, { seed: 2 });
  run(w.world, 600_000, w.systems);
  const crits = eventsOf(w.world.events, "damage").filter((e) => e.spell === 55362 && e.crit);
  const backs = eventsOf(w.world.events, "power").filter((e) => e.spell === 29077);
  assert.ok(crits.length > 0, "an explosion crit in 600 s");
  const s = spellInfo(55360), pct = (b: number, p: number) => Math.trunc(Math.fround(Math.fround(b * p) / 100));
  const base = s.cast.manaCost + pct(w.mage.sheet!.baseMana, s.cast.manaCostPct);
  assert.ok(backs.length > 0 && backs.every((e) => e.amount <= pct(base, 30)), "30 % of 22 % of base mana (less only at the mana cap)");
  assert.ok(backs.some((e) => e.amount === pct(base, 30)));
  // The energize is cast on every crit; at full mana it gives nothing and sends no power event.
  const energizes = eventsOf(w.world.events, "spell").filter((e) => e.spell === 29077);
  assert.equal(energizes.length, crits.length);
  assert.ok(crits.every((c) => energizes.some((b) => b.t === c.t)), "one per explosion crit, in its step");
});

test("the explosion procs Hot Streak's crit count and Ignite (both CAN_PROC_FROM_PROCS)", () => {
  const bombs: Decider = (world, unit) => (world.units[unit.target!]!.auras.some((a) => a.spell === 55360 && a.source === unit.id) ? null : { spell: 55360, target: unit.target! });
  const w = lab(bombs, { seed: 2 });
  run(w.world, 600_000, w.systems);
  const crits = eventsOf(w.world.events, "damage").filter((e) => e.spell === 55362 && e.crit);
  assert.ok(crits.length > 0);
  // Ignite is cast after each explosion crit, in its next 400 ms slot (which may end in the crit's step: the crit comes at
  // the bomb's exact expiry ms, the step's events carry the step's end); a refresh sends no aura event.
  for (const c of crits) assert.ok(eventsOf(w.world.events, "spell").some((e) => e.spell === 12654 && e.t >= c.t && e.t <= c.t + 400), `Ignite after the crit at ${c.t}`);
  // Hot Streak counts the explosions' crits: two in a row (with no other crit between) can bring 48108.
  const streak = eventsOf(w.world.events, "spell").filter((e) => e.spell === 48108);
  assert.ok(streak.some((s) => crits.some((c) => c.t === s.t)), "a Hot Streak in an explosion crit's step");
});

test("out of the explosion's range at the expiry, no explosion (Spell::CheckRange S l.7347–7404, strict for a triggered cast)", () => {
  // 100 yd + the reaches (1.5 + 2.5): 103.9 yd from the dummy is in, 104 yd out.
  for (const [x, booms] of [[30 - 103.9, 1], [30 - 104, 0]] as const) {
    const w = lab(once(55360));
    run(w.world, 3_000, w.systems);
    w.mage.pos = { x, y: 0 };
    run(w.world, 15_000, w.systems);
    assert.equal(explosions(w).length, booms, `at ${30 - x} yd`);
  }
});
