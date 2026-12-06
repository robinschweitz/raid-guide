// S8a1 Task 13: Wild Quiver 53217 (12 % of Auto Shots → 53254, 80 % weapon damage, nature) and Improved Steady Shot 53224 (15 % of Steady
// Shots → 53220: +15 % damage, −20 % cost, one charge). spell_proc −53215 and −53221 (db_world 2026_02_18_01.sql l.521–522).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone, powerCostOf } from "../src/engine/spells/damage.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const WILD_QUIVER = 53217, WQ_SHOT = 53254, ISS = 53224, ISS_BUFF = 53220, ARCANE = 49045, STEADY = 49052, AUTO = 75;

test("Wild Quiver: about 12 % of 600 Auto Shots add a 53254 (the record's chance; the row's is 0)", () => {
  const l = hunterLab(castSequence([AUTO]), { enable: true, keep: [WILD_QUIVER], seed: 42 });
  const from = l.world.events.length;
  run(l.world, 600 * 2852, l.systems);
  const ev = eventsOf(l.world.events.slice(from), "spell").filter((e) => e.unit === l.hunter.id);
  const shots = ev.filter((e) => e.spell === AUTO).length, extra = ev.filter((e) => e.spell === WQ_SHOT).length;
  assert.ok(shots > 500, `${shots} shots`);
  assert.ok(Math.abs(extra / shots - 0.12) < 0.04, `${extra}/${shots}`);
});

test("53254 is nature: the weapon range without TOTAL_PCT (SE l.3809, l.3843), int32(k × 0.8), × 1.05 Ranged Weapon Specialization in the done step", () => {
  // CalculateDamage(RANGED_ATTACK, false, addTotalPct false): (688 + 274.5 + 1194.857) … (948 + 274.5 + 1194.857) → urand(2157, 2417);
  // × 80 % (l.3870–3886); MeleeDamageBonusDone's non-physical branch: MOD_DAMAGE_PERCENT_DONE of the school, 19509's +5 % (misc 127).
  const l = hunterLab();
  const at = (k: number) => weaponEffectDamage(l.world, l.hunter, l.dummy, spellInfo(WQ_SHOT), { spell: WQ_SHOT, applied: [] }, scripted([drawFor(2157, 2417, k)]));
  assert.equal(at(2157), Math.trunc(Math.trunc(2157 * 0.8) * 1.05));
  assert.equal(at(2417), Math.trunc(Math.trunc(2417 * 0.8) * 1.05));
});

test("Improved Steady Shot: about 15 % of Steady Shots give 53220", () => {
  const l = hunterLab(castSequence(Array(300).fill(STEADY)), { enable: true, keep: [ISS], seed: 5 });
  l.hunter.power = l.hunter.maxPower = 1e9;
  const from = l.world.events.length;
  run(l.world, 300 * 2000, l.systems);
  const casts = eventsOf(l.world.events.slice(from), "spell").filter((e) => e.unit === l.hunter.id && e.spell === STEADY).length;
  // Each proc is a cast of 53220 (a refresh of a buff still held sends no new aura event).
  const procs = eventsOf(l.world.events.slice(from), "spell").filter((e) => e.unit === l.hunter.id && e.spell === ISS_BUFF).length;
  assert.ok(casts > 250, `${casts} casts`);
  assert.ok(Math.abs(procs / casts - 0.15) < 0.05, `${procs}/${casts}`);
});

test("Improved Steady Shot's buff: Arcane int32(f(1328 × 1.05) × 1.15) = 1603, its cost × 0.8; the charge goes with the cast", () => {
  const l = hunterLab(castSequence([ARCANE]), { enable: true, keep: [ISS] });
  const cost = powerCostOf(l.hunter, spellInfo(ARCANE));
  applyAura(l.world, l.hunter, l.hunter, spellInfo(ISS_BUFF), 0, unitRng(l.world, l.hunter));
  const ctx = { spell: ARCANE, applied: [] as string[] };
  assert.equal(damageDone(l.world, l.hunter, l.dummy, spellInfo(ARCANE), 0, 492, "direct", 1, ctx), 1603);
  assert.equal(powerCostOf(l.hunter, spellInfo(ARCANE)), Math.trunc(cost * 0.8));
  // The missile lands at 587 ms: the charge goes with it (the cast's applied mods, mods.ts removeSpellMods).
  run(l.world, 1000, l.systems);
  assert.equal(heldOf(l.hunter, ISS_BUFF), undefined);
});
