import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { unitRng } from "../src/engine/rng.ts";
import { defineSpellForTest, recordOf, spellInfo, type SpellRecord } from "../src/engine/spells/data.ts";
import { calcValue, powerCostOf } from "../src/engine/spells/damage.ts";
import { canCast } from "../src/engine/spells/runner.ts";
import { POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { auraScripts, spellScripts } from "../src/engine/spells/hooks.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dkLab } from "./dk-helpers.ts";

const BLOOD_STRIKE = 49930;
const variant = (t: import("node:test").TestContext, id: number, change: (r: SpellRecord) => SpellRecord, scripts?: readonly string[]): void => {
  t.after(defineSpellForTest(id, change(structuredClone(recordOf(BLOOD_STRIKE)!)), undefined, undefined, scripts));
  POSITIVITY_CHECKED.add(id);
  t.after(() => POSITIVITY_CHECKED.delete(id));
};

test("calcValue of an empty effect without a caster: its base points with the roll (SI l.409–448)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  assert.equal(calcValue(null, spellInfo(BLOOD_STRIKE), 2, unitRng(world, dk)), 25);
  // A passive talent's empty effect with the caster: Improved Death Strike 62908's 50 (DK l.1656).
  assert.equal(calcValue(dk, { ...recordOf(62908)!, id: 62908 }, 2, unitRng(world, dk)), 50);
});

test("a cost of 0 in a power the caster has not (rage, PowerType 1): 0, castable, nothing taken (SI l.2829–2915, S l.5543)", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  variant(t, 991001, (r) => { const { runeCost: _r, ...cast } = r.cast!; return { ...r, cast: { ...cast, powerType: 1, manaCost: 0 } }; });
  assert.equal(powerCostOf(dk, spellInfo(991001)), 0);
  assert.equal(canCast(world, dk, { spell: 991001, target: dummy.id }, 0), null);
  // A rage spell with a cost (built for the warriors, 11 Dec 2026): the Death Knight has no rage (GetPower(POWER_RAGE) 0), so it is refused
  // for want of it (CheckPower S l.7444–7490, castable.ts powerRefusal).
  variant(t, 991002, (r) => { const { runeCost: _r, ...cast } = r.cast!; return { ...r, cast: { ...cast, powerType: 1, manaCost: 100 } }; });
  assert.equal(powerCostOf(dk, spellInfo(991002)), 100);
  assert.equal(canCast(world, dk, { spell: 991002, target: dummy.id }, 0), "rage");
});

test("CasterAuraSpell: refused without the aura, castable with it (S l.6003–6004)", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  variant(t, 991003, (r) => ({ ...r, cast: { ...r.cast!, casterAuraSpell: 56817 } }));
  assert.equal(canCast(world, dk, { spell: 991003, target: dummy.id }, 0), "aura");
  dk.auras.push({ spell: 56817, until: 10_000, source: dk.id, since: 0 });
  assert.equal(canCast(world, dk, { spell: 991003, target: dummy.id }, 0), null);
});

test("a SpellScript's OnHit sets the hit damage before the damage path; AfterHit runs after it (S l.2820, l.3087)", (t) => {
  const seen: string[] = [];
  spellScripts["test_on_hit"] = { casts: [], onHit: (_w, _c, _t, _s, damage) => { seen.push(`hit ${damage > 0}`); return 1000; }, afterHit: () => { seen.push("after"); } };
  t.after(() => { delete spellScripts["test_on_hit"]; });
  variant(t, 991004, (r) => ({ ...r, attributesEx: r.attributesEx.map((x, i) => (i === 2 ? (x | 0x40000) >>> 0 : x)), cast: { ...r.cast!, attributesEx: r.cast!.attributesEx.map((x, i) => (i === 2 ? (x | 0x40000) >>> 0 : x)) } }), ["test_on_hit"]);
  let cast = false;
  const { world, dummy, systems } = dkLab((_w, u) => (cast ? null : ((cast = true), { spell: 991004, target: u.target! })), { enable: true });
  run(world, 100, systems);
  assert.deepEqual(seen, ["hit true", "after"]);
  // OnHit comes after the launch's done and taken (melee.ts weaponEffectDamage); the melee taken step at the hit (armour,
  // the crit's ×2, a block: meleeSpellDamageTaken) takes OnHit's 1 000.
  const hit = eventsOf(world.events, "damage").find((e) => e.spell === 991004 && e.unit === dummy.id)!;
  assert.ok(hit.amount > 0 && hit.amount < (hit.crit ? 2000 : 1000), `${hit.amount}`);
});

test("an AuraScript's DoEffectCalcAmount and AfterEffectApply (SAE l.578, AURA_EFFECT_HANDLE_REAL)", (t) => {
  const applied: number[] = [];
  auraScripts["test_calc"] = { casts: [], calcAmount: { 0: (c) => c.amount * 3 }, afterApply: { 0: (_w, holder) => { applied.push(holder.id); } } };
  t.after(() => { delete auraScripts["test_calc"]; });
  // A self aura of one MOD_DAMAGE_PERCENT_TAKEN −5 effect for 10 s (Blade Barrier's 64859 shape; Blood Strike's own duration
  // is 0, which would let the aura run out before the refresh at 10 ms).
  const base = structuredClone(recordOf(BLOOD_STRIKE)!);
  t.after(defineSpellForTest(991005, { ...base, cast: { ...base.cast!, duration: 10_000, maxDuration: 10_000 },
    effects: [{ ...base.effects[0]!, effect: 6, aura: 87, points: -5, dieSides: 1, target: 1, misc: 127 }] } as SpellRecord, undefined, undefined, ["test_calc"]));
  const { world, dk } = dkLab(() => null, { enable: true });
  const held = applyAura(world, dk, dk, spellInfo(991005), 0, unitRng(world, dk));
  assert.equal(held.amounts![0], -15);
  assert.deepEqual(applied, [dk.id]);
  // A refresh runs no REAL hook again.
  applyAura(world, dk, dk, spellInfo(991005), 10, unitRng(world, dk));
  assert.deepEqual(applied, [dk.id]);
});

test("a script's cast that is not triggered raises its CAST procs; one with a cost or GCD is an error", (t) => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  variant(t, 991006, (r) => r);
  // Blood Strike has a GCD: a non-triggered script cast of it is not built.
  assert.throws(() => castTriggered(world, dk, dummy, 991006, 0, { notTriggered: true }), /not triggered.*not built/);
  // Without its runes, GCD and cooldown it is cast at once, at its target.
  variant(t, 991007, (r) => { const { runeCost: _r, ...cast } = r.cast!; return { ...r, cast: { ...cast, gcd: 0, recovery: 0, categoryRecovery: 0 } }; });
  castTriggered(world, dk, dummy, 991007, 0, { notTriggered: true });
  assert.deepEqual(eventsOf(world.events, "spell").filter((e) => e.spell === 991007).map((e) => e.target), [dummy.id]);
});
