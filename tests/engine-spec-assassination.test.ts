// The Assassination Rogue (rogue:melee:assassination, 17 Dec 2026): its sheet's hit and expertise, its bar and kit, its bot on the training
// dummy, and one test for each mechanic built for it: Mutilate (two daggers, its poisoned bonus, Cold Blood kept for both strikes and removed
// after the cast), Envenom (the Deadly Poison state, Master Poisoner's kept doses, its buff and Cut to the Chase), Hunger for Blood (a bleed
// needed, its buff), Overkill (Stealth's apply and removal), Focused Attacks (Fan of Knives' off hand refused) and Seal Fate.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { KITS, SPECS, HUMAN_SPECS, MELEE_SPECS } from "../src/engine/character/specs.ts";
import { addComboPoints, comboPointsOf } from "../src/engine/spells/combo.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { mutilatePoisoned } from "../src/engine/spells/melee.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { CHARM_PREMADES } from "../src/engine/charm.ts";

const KEY = "rogue:melee:assassination";
const MUTILATE = 48666, MUTILATE_MH = 48664, MUTILATE_OH = 48665, ENVENOM = 57993, COLD_BLOOD = 14177, HUNGER_FOR_BLOOD = 51662,
  HFB_BUFF = 63848, RUPTURE = 48672, DEADLY_POISON = 57970, SLICE_AND_DICE = 6774, STEALTH = 1784, OVERKILL = 58427, FAN_OF_KNIVES = 51723;

function rogue(controlled = true) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee", spec: "assassination" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook,
    ...(controlled ? { controlled: "melee" as const, controlledClass: "rogue" } : {}) });
  const me = world.units.find((u) => u.name === "Schatten")!;
  const dummy = world.units[0]!;
  if (controlled) {
    me.target = dummy.id;
    me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
    me.facing = Math.PI;
  }
  const bar = barOf(KEY);
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const refusal = (spell: number, target = dummy.id) => {
    const detail: RefusalDetail = {};
    const plan = planCast(world, me, { spell, target }, world.time, detail);
    return typeof plan === "string" ? { refusal: plan, result: detail.result } : null;
  };
  const casts = (spell: number, from: number) => world.events.slice(from).filter((e) => e.e === "spell" && e.unit === me.id && e.spell === spell).length;
  return { world, systems, me, dummy, bar, press, refusal, casts };
}

test("the spec: its key, premade, the human and melee lists, the charm table, the rotation; Deadly Poison on the main hand", () => {
  assert.equal(SPECS[KEY]!.spec, "assassination");
  assert.equal(SPECS[KEY]!.premade, 0, "PremadeSpecName.4.0 = as pve");
  assert.deepEqual(SPECS[KEY]!.imbues, { 16: 57973, 17: 57968 });
  assert.ok([...HUMAN_SPECS].includes(KEY) && [...MELEE_SPECS].includes(KEY) && [...CHARM_PREMADES].includes(KEY));
  assert.equal(ROTATIONS[KEY]!.spec, KEY);
});

test("the sheet: two daggers, melee hit over the 8 % cap, poison (spell) hit and expertise below their caps (docs/GAPS.md)", () => {
  const { me } = rogue();
  const s = me.sheet!;
  assert.equal(s.mainHand?.subclass, 15, "a dagger in the main hand");
  assert.equal(s.offHand?.subclass, 15, "a dagger in the off hand");
  assert.ok(Math.abs(s.meleeHit - 11.77) < 0.01, `melee hit ${s.meleeHit}`);
  assert.ok(Math.abs(s.spellHit - 13.46) < 0.01, `spell hit ${s.spellHit}`);
  assert.equal(s.expertise, 9);
});

test("the kit is on the bar and every spell of it is built (the scenario's enableCaster checks each)", () => {
  const { bar } = rogue();
  for (const id of KITS[KEY]!) assert.ok(bar.spells.includes(id), `${id} on the bar`);
  assert.ok(KITS[KEY]!.includes(MUTILATE) && KITS[KEY]!.includes(ENVENOM) && KITS[KEY]!.includes(HUNGER_FOR_BLOOD) && KITS[KEY]!.includes(COLD_BLOOD));
});

test("the bot on the training dummy: Mutilate's strikes, Envenom, Hunger for Blood, both poisons deal real damage", () => {
  const { world, systems, me } = rogue(false);
  run(world, 70_000, systems);
  const dmg = (spell: number) => world.events.filter((e) => e.e === "damage" && e.source === me.id && e.spell === spell).reduce((n, e) => n + ((e as { amount?: number }).amount ?? 0), 0);
  for (const spell of [MUTILATE_MH, MUTILATE_OH, ENVENOM, DEADLY_POISON, 57965]) assert.ok(dmg(spell) > 0, `damage of ${spell}`);
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === HFB_BUFF), "Hunger for Blood's buff");
  const total = world.events.filter((e) => e.e === "damage" && e.source === me.id).reduce((n, e) => n + ((e as { amount?: number }).amount ?? 0), 0);
  assert.ok(total / 60 > 5000, `dps ${total / 60}`);
});

test("Mutilate: its strikes gain 20 % on a poisoned target (SE l.3628–3651)", () => {
  const { world, me, dummy } = rogue();
  assert.equal(mutilatePoisoned(me, dummy, spellInfo(MUTILATE_MH)), false);
  castTriggered(world, me, dummy, DEADLY_POISON, world.time);
  assert.equal(mutilatePoisoned(me, dummy, spellInfo(MUTILATE_MH)), true);
});

test("Cold Blood: both Mutilate strikes take its crit, it goes after the cast (spell_rog_mutilate, spell_rog_cold_blood), Seal Fate adds a point", () => {
  const { world, systems, me, press } = rogue();
  me.power = 100;
  press(COLD_BLOOD);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === COLD_BLOOD), "Cold Blood held");
  const from = world.events.length;
  press(MUTILATE);
  run(world, 50, systems);
  const strikes = world.events.slice(from).filter((e) => e.e === "damage" && e.source === me.id && (e.spell === MUTILATE_MH || e.spell === MUTILATE_OH));
  assert.equal(strikes.length, 2, "both strikes hit");
  assert.ok(strikes.every((e) => (e as { crit?: boolean }).crit), "both strikes crit");
  assert.ok(!me.auras.some((a) => a.spell === COLD_BLOOD), "Cold Blood removed after Mutilate");
  assert.equal(comboPointsOf(me), 3, "Mutilate's two points and Seal Fate's one (its 500 ms cooldown: one per cast)");
});

test("Envenom needs my Deadly Poison on the target (TargetAuraState 16); Master Poisoner keeps the doses; its buff lasts by the points; Cut to the Chase refreshes Slice and Dice", () => {
  const { world, systems, me, dummy, press, refusal } = rogue();
  addComboPoints(me, dummy, 1);
  assert.deepEqual(refusal(ENVENOM), { refusal: "aura", result: "SPELL_FAILED_TARGET_AURASTATE" });
  me.power = 100;
  press(SLICE_AND_DICE);
  run(world, 1100, systems);
  for (let k = 0; k < 5; k++) castTriggered(world, me, dummy, DEADLY_POISON, world.time);
  assert.equal(dummy.auras.find((a) => a.spell === DEADLY_POISON && a.source === me.id)?.stacks, 5);
  addComboPoints(me, dummy, 4);
  me.power = 100;
  const at = world.time;
  press(ENVENOM);
  run(world, 50, systems);
  const hit = world.events.some((e) => e.e === "damage" && e.source === me.id && e.spell === ENVENOM);
  assert.ok(hit, "Envenom hit");
  // Four points would take four doses (SE l.546–548); Master Poisoner's 100 % keeps them (its poisons' own procs from the hit cannot raise five).
  assert.equal(dummy.auras.find((a) => a.spell === DEADLY_POISON && a.source === me.id)?.stacks, 5, "Master Poisoner (3/3): no dose taken");
  const buff = me.auras.find((a) => a.spell === ENVENOM);
  // CalcSpellDuration (Object.cpp l.3383–3400): 1000 + (6000 − 1000) × 4 / 5.
  assert.ok(buff && buff.until - at === 5000, `Envenom's buff for four points: ${buff && buff.until - at}`);
  const snd = me.auras.find((a) => a.spell === SLICE_AND_DICE)!;
  assert.equal(snd.until - at, spellInfo(SLICE_AND_DICE).cast.maxDuration, "Slice and Dice at its maximum duration");
});

test("Hunger for Blood needs a bleed on the target (TargetAuraState 18), then casts its buff 63848 on the rogue (SE l.769–776)", () => {
  const { world, systems, me, dummy, press, refusal } = rogue();
  assert.deepEqual(refusal(HUNGER_FOR_BLOOD), { refusal: "aura", result: "SPELL_FAILED_TARGET_AURASTATE" });
  addComboPoints(me, dummy, 1);
  me.power = 100;
  press(RUPTURE);
  run(world, 1100, systems);
  assert.ok(dummy.auras.some((a) => a.spell === RUPTURE), "Rupture held");
  assert.equal(refusal(HUNGER_FOR_BLOOD), null);
  me.power = 100;
  press(HUNGER_FOR_BLOOD);
  run(world, 50, systems);
  assert.ok(me.auras.some((a) => a.spell === HFB_BUFF), "Hunger for Blood's buff");
});

test("Overkill: Stealth casts 58427; leaving it casts 58428, whose script effect gives 58427 20 s (SAU l.1948–1959, SE l.4194–4206)", () => {
  const { world, systems, me, press } = rogue();
  // Out of combat for Stealth: the dummy pull has not started for a controlled rogue that has not attacked.
  me.power = 100;
  press(STEALTH);
  run(world, 50, systems);
  const overkill = me.auras.find((a) => a.spell === OVERKILL);
  assert.ok(overkill, "Overkill while stealthed");
  assert.equal(overkill.until, Infinity, "no end while stealthed");
  const at = world.time;
  press(STEALTH);
  run(world, 50, systems);
  assert.ok(!me.auras.some((a) => a.spell === STEALTH), "stealth left");
  const after = me.auras.find((a) => a.spell === OVERKILL);
  assert.ok(after && after.until - at > 19_000 && after.until - at <= 20_000, `Overkill's 20 s: ${after && after.until - at}`);
});

test("Focused Attacks refuses Fan of Knives' off hand strike (spell_rog_focused_attacks, ROG l.1082–1104)", () => {
  const { world, me, dummy } = rogue();
  const script = auraScripts["spell_rog_focused_attacks"]!;
  const call = (spell: number, typeMask: number) => script.checkProc!({ world, holder: me, caster: me, spell: 51636, record: undefined as never, held: null,
    ev: { actor: me, target: dummy, typeMask, spellTypeMask: 1, phase: 2, hitMask: 2, spell: spellInfo(spell), school: 1, cast: null, damage: 1, at: world.time }, amount: () => 2 });
  assert.equal(call(MUTILATE_MH, 0x10 | 0x400000), true, "Mutilate's main hand strike");
  assert.ok(KITS[KEY]!.includes(FAN_OF_KNIVES));
  // 52874: Fan of Knives' off hand strike (family flags [1] 0x40000, as the cast's own).
  assert.equal(call(52874, 0x10 | 0x800000), false, "Fan of Knives' off hand strike");
  assert.equal(call(52874, 0x10 | 0x400000), true, "Fan of Knives' main hand strike");
});
