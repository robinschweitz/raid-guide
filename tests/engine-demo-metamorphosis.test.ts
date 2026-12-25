// The Demonology Warlock's Metamorphosis 47241 (17 Dec 2026): a held form in the fight (character/held.ts, FORM_METAMORPHOSIS 22, cast.ts
// checkEffects), its boosts 54817 and 54879 as the form's passives (specs.ts FORM_PASSIVES[22]; SAE l.1421–1424, l.1450–1462, l.1615–1654), its
// +600 % armour (MOD_BASE_RESISTANCE_PCT, SAE l.4145–4164) and +20 % damage (MOD_DAMAGE_PERCENT_DONE), MOD_IGNORE_SHAPESHIFT 275 of 54879
// (castable.ts), and Immolation Aura 50589 (Stances 0x200000; PERIODIC_TRIGGER_SPELL → 50590, 8 yd around the caster), which goes with the
// form by spell_linked_spell (−47241, −50589; spell_linked_spell.sql l.113). The premade's sheet (Human), the Heroic Training Dummy 3 yd in
// front, a second one 6 yd away (inside Immolation Aura's 8 yd) and a third 14 yd away (outside), in combat from 0.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld, restore, run, snapshot } from "../src/engine/world.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { canCast, enableCaster, spellRunner, type Intent } from "../src/engine/spells/runner.ts";
import { checkShapeshift } from "../src/engine/spells/castable.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { castSequence } from "./dk-helpers.ts";

const METAMORPHOSIS = 47241, IMMOLATION_AURA = 50589, IMMOLATION_TICK = 50590, SHADOW_BOLT = 47809;
const DEMON_CHARGE = 54785, SHADOW_CLEAVE = 50581;
const KEY = "warlock:ranged:demonology";

function lab(spells: readonly (number | Intent)[]) {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  // The memo's sheet of its own full input (the raid buffs sheetOf adds): a sheet that is not its input's memo is a changed one, whose
  // remade sheet keeps the old candidate filter (held.ts remadeSheet) and so would lose the form's passives.
  const sheet = sheetMemo(sheetMemo({ cls: "warlock", role: "ranged", spec: "demonology", race: 1, icc: false, enhancements: false }).input);
  const me = addUnit(world, { kind: "player", name: "Lock", cls: "warlock", role: "ranged", spec: "demonology", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  const near = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
  const inside = dummyModule.spawn(world, { x: 0, y: 6 }, -Math.PI / 2);
  const outside = dummyModule.spawn(world, { x: 0, y: -14 }, Math.PI / 2);
  world.combatStart = 0;
  for (const d of [near, inside, outside]) { d.ai["engaged"] = true; d.ai["combatTimers"] = { [me.id]: 5000 }; }
  enableCaster(me, 0, world);
  me.target = near.id;
  return { world, me, near, inside, outside, systems: [spellRunner(castSequence(spells)), expireAuras] };
}

const holds = (u: Unit, spell: number) => u.auras.some((a) => a.spell === spell);
const auraEvents = (world: ReturnType<typeof lab>["world"], spell: number) =>
  world.events.filter((e) => e.e === "aura" && e.spell === spell) as { t: number; on: boolean }[];

test("Metamorphosis: the held form 22, its boosts as the form's passives, +600 % armour and +20 % damage done, for 30 s", () => {
  const { world, me, near, systems } = lab([METAMORPHOSIS]);
  const before = me.sheet!;
  const bolt = spellInfo(SHADOW_BOLT);
  const doneBefore = damageDone(world, me, near, bolt, 0, 10000, "direct");
  assert.equal(before.form, 0);
  assert.ok(!before.auras.includes(54817) && !before.auras.includes(54879));
  run(world, 100, systems);
  const held = me.auras.find((a) => a.spell === METAMORPHOSIS)!;
  assert.equal(held.until - held.since!, 30000);
  const form = me.sheet!;
  assert.equal(form.form, 22);
  // HandleShapeshiftBoosts' 54817 and 54879 (SAE l.1421–1424, l.1450–1462).
  assert.ok(form.auras.includes(54817) && form.auras.includes(54879));
  // UpdateArmor (SS l.269–295): the items' base armour × BASE_PCT (+600 %: ×7), the rest unchanged; so the difference is 6 × the items' base.
  const added = form.armor - before.armor;
  assert.ok(added > 0 && added % 6 === 0, `armour ${before.armor} → ${form.armor}`);
  // MOD_DAMAGE_PERCENT_DONE 20 of every school (misc 127): the done mods × 1.2 (U l.8216–8224).
  const doneForm = damageDone(world, me, near, bolt, 0, 10000, "direct");
  assert.ok(Math.abs(doneForm - doneBefore * 1.2) <= 1, `${doneBefore} → ${doneForm}`);
  // Mana stays the power type (HandleAuraModShapeshift SAE l.2052: FORM_METAMORPHOSIS keeps POWER_MANA).
  assert.equal(me.maxPower, form.maxMana);
  run(world, 31000, systems);
  const meta = auraEvents(world, METAMORPHOSIS);
  assert.deepEqual(meta.map((e) => e.on), [true, false]);
  assert.equal(meta[1]!.t, held.until);
  assert.equal(me.sheet!.form, 0);
  assert.equal(me.sheet!.armor, before.armor);
  assert.ok(!me.sheet!.auras.includes(54817) && !me.sheet!.auras.includes(54879));
});

test("Metamorphosis: 54879's MOD_IGNORE_SHAPESHIFT lets every kit spell be cast in the form", () => {
  const { world, me, near, systems } = lab([METAMORPHOSIS]);
  // Outside the form, Immolation Aura needs it (Stances 0x200000: SPELL_FAILED_ONLY_SHAPESHIFT).
  assert.equal(canCast(world, me, { spell: IMMOLATION_AURA, target: me.id }, world.time), "shapeshift");
  run(world, 1600, systems);
  assert.equal(me.sheet!.form, 22);
  const refusedRaw = KITS[KEY]!.filter((id) => checkShapeshift(spellInfo(id), 22) !== null);
  assert.ok(refusedRaw.includes(SHADOW_BOLT), "CheckShapeshift alone refuses the caster spells in form 22");
  for (const id of KITS[KEY]!) {
    const self = spellInfo(id).effects.every((e) => e.target === 1 || e.target === 0 || e.target === 18 || e.target === 22);
    const result = canCast(world, me, { spell: id, target: self ? me.id : near.id }, world.time);
    assert.notEqual(result, "shapeshift", `spell ${id}`);
  }
});

test("Immolation Aura: its ticks hit the enemies within 8 yd, not beyond; it ends with Metamorphosis", () => {
  // Shadow Bolts first, so Immolation Aura (15 s, hasted) is still up when Metamorphosis ends at 30 s.
  const { world, me, near, inside, outside, systems } = lab([METAMORPHOSIS, ...Array<number>(12).fill(SHADOW_BOLT), IMMOLATION_AURA]);
  run(world, 32000, systems);
  const ticks = world.events.filter((e) => e.e === "damage" && e.source === me.id && e.spell === IMMOLATION_TICK) as { unit: number; amount: number }[];
  const on = (u: Unit) => ticks.filter((t) => t.unit === u.id);
  assert.ok(on(near).length > 0 && on(inside).length === on(near).length, `${on(near).length} / ${on(inside).length}`);
  assert.equal(on(outside).length, 0);
  // 251 + 11.5 per level above 60 (SpellEffectInfo::CalcValue SI l.418–427), with the 0.143 spell power share (spell_bonus_data l.1078).
  assert.ok(on(near).every((t) => t.amount > 251 + 11.5 * 20), JSON.stringify(on(near).map((t) => t.amount)));
  const meta = auraEvents(world, METAMORPHOSIS), aura = auraEvents(world, IMMOLATION_AURA);
  assert.deepEqual(aura.map((e) => e.on), [true, false]);
  assert.ok(aura[1]!.t - aura[0]!.t < 15000, "Metamorphosis' end took it before its own");
  assert.equal(aura[1]!.t, meta[1]!.t);
  assert.ok(!holds(me, IMMOLATION_AURA));
});

test("Demon Charge and Shadow Cleave are not in the kit (their melee is not built for the warlock)", () => {
  assert.ok(KITS[KEY]!.includes(METAMORPHOSIS) && KITS[KEY]!.includes(IMMOLATION_AURA));
  assert.ok(!KITS[KEY]!.includes(DEMON_CHARGE) && !KITS[KEY]!.includes(SHADOW_CLEAVE));
});

test("Metamorphosis in a rewound fight: a restored world's sheet is an equal copy, and the form keeps its passives", () => {
  const { world, me, systems } = lab([METAMORPHOSIS]);
  const back = restore(snapshot(world)), again = back.units[me.id]!;
  run(back, 100, systems);
  assert.ok(again.sheet!.form === 22 && again.sheet!.auras.includes(54817) && again.sheet!.auras.includes(54879));
});
