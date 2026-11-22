import { test } from "node:test";
import assert from "node:assert/strict";
import { applyModF, auraKey, OP, passiveKey, type CastContext } from "../src/engine/spells/mods.ts";
import { castTimeOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { critDoneChance } from "../src/engine/spells/rolls.ts";
import { defineSpellForTest, procOf, recordOf, spellInfo, type EffectData } from "../src/engine/spells/data.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import type { Aura, Unit } from "../src/engine/types.ts";

const mage = (): Unit => ({ id: 0, kind: "player", name: "M", cls: "mage", role: "ranged", level: 80, pos: { x: 0, y: 0 }, facing: 0, combatReach: 1.5, runSpeed: 7,
  hp: 1, maxHp: 1, alive: true, target: null, move: { kind: "none" }, threat: [], auras: [], cast: null, swingAt: 0, ai: {},
  sheet: sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false }) });
const ctxOf = (spell: number): CastContext => ({ spell, applied: [] });
const hotStreak = (m: Unit, charges = 1): Aura => { const a: Aura = { spell: 48108, until: 10_000, source: m.id, since: 0, charges }; m.auras.push(a); return a; };

test("Hot Streak's buff: Pyroblast is instant, and the cast registers the aura (P l.10096–10100, l.10264–10275)", () => {
  const m = mage(), a = hotStreak(m), ctx = ctxOf(42891);
  assert.equal(castTimeOf(m, spellInfo(42891), ctx), 0);
  assert.deepEqual(ctx.applied, [auraKey(m.id, a)]);
  const fireball = ctxOf(42833);
  castTimeOf(m, spellInfo(42833), fireball);
  assert.ok(!fireball.applied.includes(auraKey(m.id, a)), "Fireball is not in the buff's class mask");
});

test("an aura out of charges affects a cast only if it already applied to it (P l.10023–10024)", () => {
  const m = mage(), a = hotStreak(m, 0);
  assert.ok(castTimeOf(m, spellInfo(42891), ctxOf(42891)) > 0);
  const ctx = ctxOf(42891);
  ctx.applied.push(auraKey(m.id, a));
  assert.equal(castTimeOf(m, spellInfo(42891), ctx), 0);
});

test("a percent CRITICAL_CHANCE mod needs its aura applied to the cast already (P l.10081–10083)", (t) => {
  const record = recordOf(48108)!;
  const mod: EffectData = { ...record.effects[0]!, i: 1, aura: 108, points: 50, misc: 7, classMask: [4194304, 0, 0] };
  t.after(defineSpellForTest(48108, { ...record, effects: [...record.effects, mod] }, procOf(48108)));
  const plain = critDoneChance(mage(), spellInfo(42891));
  const m = mage(), a = hotStreak(m);
  assert.ok(Math.abs(critDoneChance(m, spellInfo(42891), ctxOf(42891)) - plain) < 1e-4, "not yet applied: no effect");
  const ctx = ctxOf(42891);
  castTimeOf(m, spellInfo(42891), ctx);
  assert.ok(ctx.applied.includes(auraKey(m.id, a)));
  // basevalue × totalmul + totalflat (P l.10113): the percent scales the chance before the flat mods (World in
  // Flames on Pyroblast); a base of 0 gives the flat part alone (P l.10075).
  const flat = applyModF(mage(), spellInfo(42891), OP.CRITICAL_CHANCE, 0);
  assert.ok(Math.abs(critDoneChance(m, spellInfo(42891), ctx) - ((plain - flat) * 1.5 + flat)) < 1e-3, "applied by the cast time: × (1 + 50 / 100)");
});

test("the crit auras register in the cast (U l.8918–8930): Critical Mass and Pyromaniac (MOD_SPELL_CRIT_CHANCE_SCHOOL, fire)", () => {
  const ctx = ctxOf(42833);
  critDoneChance(mage(), spellInfo(42833), ctx);
  assert.ok(ctx.applied.includes(passiveKey(11368)) && ctx.applied.includes(passiveKey(34296)));
});

test("a context changes no S1a number: Fireball's cost and cast time are the same with and without it", () => {
  const m = mage();
  assert.equal(powerCostOf(m, spellInfo(42833), ctxOf(42833)), powerCostOf(m, spellInfo(42833)));
  assert.equal(castTimeOf(m, spellInfo(42833), ctxOf(42833)), castTimeOf(m, spellInfo(42833)));
});
