// tests/engine-demo-felguard.test.ts
// The Demonology warlock's Felguard and the pet side of his talents (17 Dec 2026), each against its AzerothCore rule: the Guardian
// multiplicators (StatSystem.cpp l.1266–1268, l.1299–1304), the Glyph of Felguard (spell_warl_generic_scaling WARL l.350–357), the autocasts
// (mod-playerbots PlayerbotFactory::InitPet l.1613–1627), Demonic Frenzy (32850 → 32851), Master Demonologist (spell_pet_auras 23825 → 35706
// for entry 17252, APPLY_AREA_AURA_PET), Demonic Knowledge (35696, APPLY_AREA_AURA_OWNER, spell_warl_demonic_knowledge WARL l.273–305),
// Demonic Empowerment (spell_warl_demonic_empowerment WARL l.544–599, 54508), Demonic Pact (spell_warl_demonic_pact WARL l.1431–1464) and
// Fel Synergy (spell_warl_fel_synergy WARL l.956–993).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, enablePet, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { summonPet } from "../src/engine/pet.ts";
import { autocastSpells, petAI, petAttackStart, petDecider } from "../src/engine/petAI.ts";
import { movement } from "../src/engine/movement.ts";
import { petDataOf, procConditionsOf, procOf, recordOf, scriptNamesOf, spellInfo } from "../src/engine/spells/data.ts";
import { auraEffectsOf } from "../src/engine/spells/mods.ts";
import { spellBaseDamageBonusDone } from "../src/engine/spells/damage.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { swingTime } from "../src/engine/spells/swing.ts";
import { castSequence } from "./dk-helpers.ts";
import { canCast } from "../src/engine/spells/castable.ts";

const f = Math.fround;
const CLEAVE = 47994, INTERCEPT = 47996, ANGUISH = 47993, DEMONIC_FRENZY_BUFF = 32851, MASTER_DEMONOLOGIST = 35706, DEMONIC_KNOWLEDGE = 35696;
const DEMONIC_EMPOWERMENT = 47193, EMPOWERMENT_FELGUARD = 54508, DEMONIC_PACT = 48090, FEL_SYNERGY_HEAL = 54181, GLYPH_OF_FELGUARD = 56246;
const SHADOW_BOLT = 47809;
let empowered = false;
/** Demonic Empowerment once, at the pet. */
const castSequenceOnce: (w: Parameters<Decider>[0], u: Parameters<Decider>[1], at: number, pet: number) => ReturnType<Decider> = (w, u, at, pet) => {
  if (empowered) return null;
  const intent = { spell: DEMONIC_EMPOWERMENT, target: pet };
  if (canCast(w, u, intent, at) !== null) return null;
  empowered = true;
  return intent;
};

/** The Demonology premade (a Human, training/Looks.ts warlock races 1 and 7), without the ICC buff. */
const demoSheet = (): Sheet => {
  const sheet = sheetOf({ cls: "warlock", role: "ranged", spec: "demonology", race: 1, icc: false, enhancements: false });
  // As hunter-helpers' hunterSheet: proc and script auras leave the candidates unless named here (Fel Synergy 47231, Improved Demonic Tactics
  // 54348), so that these tests read the Felguard and the pet talents alone (the warlock's own procs: tests/engine-spec-demonology.test.ts).
  const keep = [47231, 54348];
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (!procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)) };
};

function demoLab(decide: Decider = () => null, opts: { sheet?: Sheet; distance?: number; autocast?: boolean; attack?: boolean } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = opts.sheet ?? demoSheet();
  const warlock = addUnit(world, { kind: "player", name: "Demo", cls: "warlock", role: "ranged", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: opts.distance ?? 4, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  enableCaster(warlock, 0, world);
  warlock.target = dummy.id;
  const pet = summonPet(world, warlock, "felguard", 0);
  enablePet(world, pet, 0);
  // The owner's attack sends the pet (PetAI::OwnerAttacked PAI l.472–489 → AttackStart l.438–449).
  if (opts.attack) petAttackStart(world, pet, dummy, 0);
  const both: Decider = (w, u, at) => (u.kind === "pet" ? (opts.autocast === false ? null : petDecider(w, u, at)) : decide(w, u, at));
  return { world, warlock, dummy, pet, systems: [spellRunner(both), petAI, expireAuras, movement] };
}

test("the Felguard's Guardian multiplicators: health 11 a stamina point, mana 11.5 an intellect point above its creation (SS l.1266–1268, l.1299–1304)", () => {
  const { pet } = demoLab();
  const data = petDataOf("felguard");
  const s = pet.sheet!;
  assert.equal(data.entry, 17252);
  assert.equal(s.maxHealth, Math.trunc(f(f(data.levelStats.health) + f(f(s.stats[2]! - data.levelStats.stats[2]!) * 11))));
  assert.equal(s.maxMana, Math.trunc(f(f(data.levelStats.mana!) + f(f(s.stats[3]! - data.levelStats.stats[3]!) * f(11.5)))));
});

test("the Glyph of Felguard adds 20 % of the pet's attack power to 34947's (WARL l.350–357): about 1.2 times the attack power without it", () => {
  const sheet = demoSheet();
  assert.ok(sheet.auras.includes(GLYPH_OF_FELGUARD), "the premade's glyph");
  const without: Sheet = { ...sheet, auras: sheet.auras.filter((id) => id !== GLYPH_OF_FELGUARD), auraEffects: sheet.auraEffects.filter((e) => e.spell !== GLYPH_OF_FELGUARD) };
  const a = demoLab(() => null, { sheet }).pet.sheet!.attackPower, b = demoLab(() => null, { sheet: without }).pet.sheet!.attackPower;
  assert.ok(Math.abs(a - b * 1.2) <= 2, `${a} against ${b} × 1.2`);
});

test("the Felguard autocasts Cleave, Intercept and Anguish (PB InitPet switches every non-passive spell on), and cleaves the dummy", () => {
  const l = demoLab(() => null, { attack: true });
  for (const id of [CLEAVE, INTERCEPT, ANGUISH]) assert.ok(autocastSpells(l.pet).includes(id), `${id} autocast`);
  run(l.world, 20000, l.systems);
  assert.ok(l.world.events.some((e) => e.e === "damage" && e.source === l.pet.id && e.spell === CLEAVE), "a Cleave hit");
});

test("Intercept 47996: from 20 yd the Felguard charges (MoveCharge at SPEED_CHARGE 42, SE l.5188) to its target's reach, its chase goes on under it (MotionMaster.cpp l.825–843), and 47995 hits", () => {
  const l = demoLab(() => null, { attack: true, distance: 22 });
  let charged: { speed: number; resume: string | undefined } | undefined;
  for (let i = 0; i < 60 && !charged; i++) {
    run(l.world, 50, l.systems);
    if (l.pet.move.kind === "point" && l.pet.move.charge !== undefined) charged = { speed: l.pet.move.speed, resume: l.pet.move.resume?.kind };
  }
  assert.deepEqual(charged, { speed: 42, resume: "chase" });
  run(l.world, 1500, l.systems);
  const d = Math.hypot(l.pet.pos.x - l.dummy.pos.x, l.pet.pos.y - l.dummy.pos.y);
  assert.ok(d <= l.dummy.combatReach + 0.01, `at its reach: ${d}`);
  assert.equal(l.pet.move.kind, "chase", "the chase goes on at the charge's end");
  assert.ok(l.world.events.some((e) => e.e === "damage" && e.source === l.pet.id && e.spell === 47995), "47995's damage");
});

test("Demonic Frenzy: the Felguard's hits stack 32851, +5 % attack power each (MOD_ATTACK_POWER_PCT), up to 10", () => {
  const l = demoLab(() => null, { attack: true });
  const before = l.pet.sheet!.attackPower;
  run(l.world, 30000, l.systems);
  const frenzy = l.pet.auras.find((a) => a.spell === DEMONIC_FRENZY_BUFF);
  assert.ok(frenzy, "32851 held");
  assert.ok((frenzy!.stacks ?? 1) >= 2 && (frenzy!.stacks ?? 1) <= 10);
  assert.ok(l.pet.sheet!.attackPower > before, "the sheet folds it");
});

test("Master Demonologist: the Felguard's own 35706 (its entry's spell_pet_auras row), the warlock its application (+5 % done, −5 % taken)", () => {
  const l = demoLab();
  run(l.world, 1000, l.systems);
  const own = l.pet.auras.find((a) => a.spell === MASTER_DEMONOLOGIST && a.area === undefined);
  assert.ok(own, "the pet's own aura");
  const app = l.warlock.auras.find((a) => a.spell === MASTER_DEMONOLOGIST && a.area === l.pet.id);
  assert.ok(app, "the warlock's application");
  assert.deepEqual(app!.amounts, { 0: 5, 1: -5 });
  assert.ok(auraEffectsOf(l.pet).some((e) => e.spell === MASTER_DEMONOLOGIST && e.aura === 79 && e.amount === 5));
});

test("Demonic Knowledge: 13 % (the custom 12 + DieSides 1, WARL l.280–284) of the Felguard's stamina + intellect as the warlock's spell power; the pet holds none", () => {
  const l = demoLab();
  run(l.world, 1000, l.systems);
  const s = l.pet.sheet!;
  const amount = Math.trunc(f(f(f(s.stats[2]! + s.stats[3]!) * 13) / 100));
  const app = l.warlock.auras.find((a) => a.spell === DEMONIC_KNOWLEDGE && a.area === l.pet.id);
  assert.ok(app, "the warlock's application");
  assert.equal(app!.amounts?.[0], amount);
  assert.ok(l.pet.auras.some((a) => a.spell === DEMONIC_KNOWLEDGE), "the pet owns the aura");
  assert.ok(!auraEffectsOf(l.pet).some((e) => e.spell === DEMONIC_KNOWLEDGE), "APPLY_AREA_AURA_OWNER: no effect on its own holder");
  assert.ok(auraEffectsOf(l.warlock).some((e) => e.spell === DEMONIC_KNOWLEDGE && e.aura === 13 && e.amount === amount));
});

test("Demonic Empowerment: the warlock's cast makes the Felguard cast 54508 at itself: +20 % attack speed for 15 s (WARL l.581–583)", () => {
  // Its target is TARGET_UNIT_PET: the intent's target is the pet (the lab's pet is the world's third unit, after the warlock and the dummy).
  let petId = -1;
  const lab = demoLab((w, u, at) => castSequenceOnce(w, u, at, petId), { autocast: false });
  petId = lab.pet.id;
  const before = swingTime(lab.pet, 0);
  run(lab.world, 2000, lab.systems);
  const held = lab.pet.auras.find((a) => a.spell === EMPOWERMENT_FELGUARD);
  assert.ok(held, "54508 on the Felguard");
  assert.equal(held!.source, lab.pet.id, "cast by the Felguard");
  assert.equal(swingTime(lab.pet, 0), Math.trunc(f(f(before * f(100 / 120)))) , "the swing 100/120");
  assert.ok(isPositiveSpell(spellInfo(EMPOWERMENT_FELGUARD)) && isPositiveSpell(spellInfo(DEMONIC_EMPOWERMENT)));
});

test("Demonic Pact: a Felguard crit gives the warlock 48090 of int32((10 × spell power + 100) / 100) (+1 of DieSides 1) to effects 0 and 1", () => {
  const l = demoLab(() => null, { attack: true });
  let found = false;
  for (let t = 0; t < 120 && !found; t++) {
    run(l.world, 1000, l.systems);
    found = l.warlock.auras.some((a) => a.spell === DEMONIC_PACT);
  }
  assert.ok(found, "48090 within two minutes");
  const pact = l.warlock.auras.find((a) => a.spell === DEMONIC_PACT)!;
  assert.equal(pact.source, l.warlock.id);
  // The spell power at the proc did not hold the pact itself (a refresh at its 20 s cooldown would); the first one holds none.
  const sp = spellBaseDamageBonusDone(l.warlock, 126) - pact.amounts![0]!;
  assert.equal(pact.amounts![0], Math.trunc(f(f(10 * sp + 100) / 100)) + 1);
  assert.equal(pact.amounts![1], pact.amounts![0]);
});

test("Fel Synergy: the warlock's damage heals his Felguard by 15 % (rank 2) of it, +1 of 54181's DieSides 1 (WARL l.979–986)", () => {
  const l = demoLab(castSequence([SHADOW_BOLT]), { distance: 20, autocast: false });
  l.pet.hp = Math.trunc(l.pet.maxHp / 2);
  run(l.world, 6000, l.systems);
  const hit = l.world.events.find((e) => e.e === "damage" && e.source === l.warlock.id && e.spell === SHADOW_BOLT);
  assert.ok(hit && hit.e === "damage");
  const heal = l.world.events.find((e) => e.e === "heal" && e.unit === l.pet.id && e.spell === FEL_SYNERGY_HEAL);
  assert.ok(heal && heal.e === "heal", "54181 on the pet");
  assert.equal(heal.amount + (heal.overheal ?? 0), Math.trunc((hit.amount * 15) / 100) + 1);
});

test("the new spells' positivity (SpellInfo::_IsPositiveEffect): the Felguard's attacks negative, the buffs positive", () => {
  for (const id of [CLEAVE, INTERCEPT, 47995, ANGUISH]) assert.equal(isPositiveSpell(spellInfo(id)), false, `${id}`);
  for (const id of [DEMONIC_FRENZY_BUFF, MASTER_DEMONOLOGIST, DEMONIC_KNOWLEDGE, DEMONIC_PACT, FEL_SYNERGY_HEAL]) assert.equal(isPositiveSpell(spellInfo(id)), true, `${id}`);
  assert.ok(recordOf(DEMONIC_KNOWLEDGE)!.effects.some((e) => e.effect === 143));
});

test("Improved Demonic Tactics (rank 2, 20 %): the Felguard's 35695 takes int32(int32(the owner's frost spell crit) × 20 / 100) and the same of his melee crit (WARL l.202–222)", () => {
  // Beside Demonic Tactics' own flat mods on 35695 (30248, +10 at rank 5): the sheet without the talent is the base.
  const sheet = demoSheet();
  const l = demoLab(() => null, { sheet }), base = demoLab(() => null, { sheet: { ...sheet, auras: sheet.auras.filter((id) => id !== 54348) } });
  const o = l.warlock.sheet!;
  const pct = (crit: number) => Math.trunc(f(f(Math.trunc(crit) * 20) / 100));
  const e = (lab: typeof l, i: number) => lab.pet.sheet!.auraEffects.find((x) => x.spell === 35695 && x.i === i)!.amount;
  assert.equal(e(l, 0), e(base, 0) + pct(o.spellCritBySchool[4]!));
  assert.equal(e(l, 1), e(base, 1) + pct(o.meleeCrit));
  assert.ok(pct(o.spellCritBySchool[4]!) > 0 && pct(o.meleeCrit) > 0);
});

test("Demonic Knowledge recalculates every 5 s (DoEffectCalcPeriodic, WARL l.287–297): its scripted timer on the Felguard's own aura", () => {
  const l = demoLab();
  run(l.world, 100, l.systems);
  const own = l.pet.auras.find((a) => a.spell === DEMONIC_KNOWLEDGE && a.area === undefined)!;
  const p = [own.periodic, ...(own.periodicAlso ?? [])].find((x) => x?.effect === 0);
  assert.equal(p?.every, 5000);
});
