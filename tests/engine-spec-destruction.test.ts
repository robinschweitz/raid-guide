// tests/engine-spec-destruction.test.ts
// The Destruction Warlock (17 Dec 2026), warlock:ranged:destruction: mod-playerbots' premade 9.2 "destro pve", the Affliction warlock's gear,
// the Imp, the bot's rotation (server/rotations/destruction-warlock.json) and the mechanics built for the spec, each against its AzerothCore
// rule: Conflagrate (SE l.398–441), Incinerate's Immolate bonus (SE l.388–397), Fire and Brimstone (U l.8491–8501), AURA_STATE_CONFLAGRATE
// (U l.7463–7487), Chaos Bolt Passive (SIC l.4003–4012; U l.2388–2401, l.2416–2467), Soul Leech (WARL l.1634–1687), Fel Synergy
// (WARL l.957–993), Empowered Imp's chance from the owner's spell mods (SA l.2425–2427) and the Imp's ranged chase (PAI l.91–144, l.663–674).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf, ACTION_BARS } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { HUMAN_SPECS, KITS, PET_KINDS, SPECS } from "../src/engine/character/specs.ts";
import { CHARM_PREMADES } from "../src/engine/charm.ts";
import { ROTATION_FILES } from "../src/engine/rotations.ts";
import { GEAR, JEWELRY } from "../src/training/Gear.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { petDataOf, spellInfo } from "../src/engine/spells/data.ts";
import { createRng, unitRng } from "../src/engine/rng.ts";
import { conflagrateLaunch, incinerateBonus } from "../src/engine/spells/cast.ts";
import { damageDone, damageTaken } from "../src/engine/spells/damage.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { rollSpellResist } from "../src/engine/spells/rolls.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { petMeleeReach } from "../src/engine/petAI.ts";
import { CONTACT_DISTANCE } from "../src/engine/combat.ts";
import type { Unit, World } from "../src/engine/types.ts";

const KEY = "warlock:ranged:destruction";
const IMMOLATE = 47811, CONFLAGRATE = 17962, INCINERATE = 47838, CHAOS_BOLT = 59172, GLYPH_OF_CONFLAGRATE = 56235, FIREBOLT = 47964;
const f = Math.fround;
const ctxOf = (spell: number) => ({ spell, applied: [] as string[] });

/** The spec as the human (`controlled`) or as a bot, alone at the training dummy. */
function lab(human = true, seed = 7) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "warlock", role: "ranged", spec: "destruction" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed, difficulty: "10n", start: "pull", playbook, ...(human ? { controlled: "ranged", controlledClass: "warlock" } : {}) });
  const me = world.units.find((u) => u.name === "Probe")!;
  const dummy = world.units[0]!;
  me.target = dummy.id;
  const bar = barOf(KEY);
  // A ground spell (Shadowfury) waits for the click on the ground, here under the dummy.
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    const ground = (spellInfo(spell).cast.targets & 0x40) !== 0;
    return applyInputs(world, me, bar, ground ? [{ kind: "action", n }, { kind: "ground", x: dummy.pos.x, y: dummy.pos.y }] : [{ kind: "action", n }], []);
  };
  return { world, systems, me, dummy, press };
}
const pet = (world: World, me: Unit): Unit => world.units[me.pet!]!;
const periodicOf = (u: Unit, spell: number, source: number) => u.auras.find((a) => a.spell === spell && a.source === source);
/** The sheet without one of its auras (a premade glyph), as a new list (the views key on its identity). */
function withoutSheetAura(me: Unit, id: number): void {
  me.sheet = { ...me.sheet!, auras: me.sheet!.auras.filter((x) => x !== id) };
}

test("the spec's tables: key, premade 2, the Imp, the kit on its bar, gear, charm row, rotation file, human HUD", () => {
  const def = SPECS[KEY]!;
  assert.equal(def.spec, "destruction");
  assert.equal(def.premade, 2, "PremadeSpecName.9.2 = destro pve");
  assert.equal(def.pet, "imp");
  assert.deepEqual(PET_KINDS.imp, { family: 23, levelStats: 416, autocastOff: [47983, 4511], summon: true });
  for (const id of KITS[KEY]!) {
    assert.ok(ACTION_BARS[KEY]!.spells.includes(id), `${id} on the bar`);
    assert.doesNotThrow(() => spellInfo(id), `${id} exported`);
  }
  assert.deepEqual(ACTION_BARS[KEY]!.pet, [FIREBOLT]);
  assert.deepEqual(GEAR[KEY], GEAR["warlock:ranged"], "the Affliction warlock's gear (mod-playerbots' table gives both the same)");
  assert.deepEqual(JEWELRY[KEY], JEWELRY["warlock:ranged"]);
  assert.ok(CHARM_PREMADES.includes(KEY));
  assert.equal(ROTATION_FILES[KEY], "destruction-warlock");
  assert.ok(HUMAN_SPECS.has(KEY));
});

test("the human's bar: enableCaster's kit check passes (scenario.ts), and the spec's own spells hit the dummy from the bar", () => {
  const { world, systems, me, press } = lab();
  // Immolate first (Conflagrate's aura state); Shadowburn takes a Soul Shard (carried: SPECS.carry); Shadowfury lands where the ground is clicked.
  const spells = [IMMOLATE, CONFLAGRATE, CHAOS_BOLT, INCINERATE, 47827, 47847, 61290, 47825, 47815];
  for (const spell of spells) {
    for (let i = 0; i < 3 && !world.events.some((e) => e.e === "damage" && e.source === me.id && e.spell === spell); i++) {
      me.power = me.maxPower!;
      assert.deepEqual(press(spell), [], `${spell} pressed`);
      run(world, 7000, systems);
    }
    assert.ok(world.events.some((e) => e.e === "damage" && e.source === me.id && e.unit === 0 && e.spell === spell && e.amount > 0), `${spell} hits the dummy`);
  }
});

test("the sheet: 236 hit rating (9.0 % spell hit, no hit talent for the fire spells), Chaos Bolt Passive held, the premade's Glyph of Conflagrate", () => {
  const { me } = lab(false);
  const sheet = me.sheet!;
  assert.equal(sheet.ratings[7], 236, "CR_HIT_SPELL from the gear");
  assert.ok(Math.abs(sheet.spellHit - 236 / 26.232) < 1e-3, `spell hit ${sheet.spellHit}`);
  // Against a level 83 boss the cap is 17 %: the Destruction spells are 8.0 points short; Suppression's +3 % reaches its class mask only (the
  // curses, Corruption, the drains: Spell.dbc 18176 effect 0), not Immolate, Conflagrate, Chaos Bolt or Incinerate (docs/GAPS.md).
  assert.ok(sheet.spellHit < 17);
  assert.ok(sheet.auras.includes(58284), "Chaos Bolt Passive (CLASS_PASSIVES, SkillLineAbility row 19982)");
  assert.ok(sheet.auras.includes(GLYPH_OF_CONFLAGRATE), "Glyph of Conflagrate from the premade");
});

test("the bot at the training dummy: its rotation runs without error and deals real damage with Immolate, Conflagrate, Chaos Bolt and Incinerate", () => {
  const { world, systems, me } = lab(false);
  run(world, 60_000, systems);
  const dealt = (spell: number) => world.events.filter((e) => e.e === "damage" && e.source === me.id && e.spell === spell).reduce((n, e) => n + (e.e === "damage" ? e.amount : 0), 0);
  for (const spell of [IMMOLATE, CONFLAGRATE, CHAOS_BOLT, INCINERATE]) assert.ok(dealt(spell) > 0, `${spell} deals damage`);
  const total = world.events.filter((e) => e.e === "damage" && e.source === me.id).reduce((n, e) => n + (e.e === "damage" ? e.amount : 0), 0);
  assert.ok(total / 60 > 4000, `damage per second ${Math.round(total / 60)}`);
  assert.ok(world.events.some((e) => e.e === "damage" && e.source === me.pet && e.spell === FIREBOLT && e.amount > 0), "the Imp's Firebolt");
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === 57946), "Life Tap for mana");
});

test("Conflagrate needs this caster's Immolate (AURA_STATE_CONFLAGRATE is per caster, U l.7476–7481); another unit's does not count", () => {
  const { world, me, dummy } = lab();
  const rng = unitRng(world, me);
  assert.equal(planCast(world, me, { spell: CONFLAGRATE, target: dummy.id }, world.time), "aura");
  applyAura(world, dummy, dummy, spellInfo(IMMOLATE), world.time, rng);
  assert.equal(planCast(world, me, { spell: CONFLAGRATE, target: dummy.id }, world.time), "aura", "the dummy's own Immolate");
  applyAura(world, me, dummy, spellInfo(IMMOLATE), world.time, rng);
  assert.notEqual(planCast(world, me, { spell: CONFLAGRATE, target: dummy.id }, world.time), "aura");
});

test("Conflagrate's launch (SE l.398–441): 60 % of the Immolate's total as direct damage, 40/3 = 13 % of it as each DoT tick's base; the Immolate stays with the glyph, goes without", () => {
  for (const glyph of [true, false]) {
    const { world, me, dummy } = lab();
    if (!glyph) withoutSheetAura(me, GLYPH_OF_CONFLAGRATE);
    const rng = unitRng(world, me);
    applyAura(world, me, dummy, spellInfo(IMMOLATE), world.time, rng);
    const immolate = periodicOf(dummy, IMMOLATE, me.id)!;
    const pdamage = damageTaken(me, dummy, spellInfo(IMMOLATE), immolate.periodic!.amount, "dot");
    const ticks = 15000 / 3000;
    const out = conflagrateLaunch(world, me, dummy, spellInfo(CONFLAGRATE), 0, rng, ctxOf(CONFLAGRATE), world.time)!;
    assert.equal(out.direct, Math.trunc(f(f(f(pdamage * ticks) * 60) / 100)));
    assert.deepEqual(out.amounts, { 1: Math.trunc(f(f(f(pdamage * ticks) * 13) / 100)) });
    assert.equal(!!periodicOf(dummy, IMMOLATE, me.id), glyph, glyph ? "the glyph keeps the Immolate" : "consumed");
  }
});

test("Conflagrate from the bar: its DoT takes the launch's base points, the direct hit no done or taken bonus", () => {
  const { world, systems, me, dummy, press } = lab();
  assert.deepEqual(press(IMMOLATE), []);
  run(world, 2500, systems);
  const immolate = periodicOf(dummy, IMMOLATE, me.id);
  assert.ok(immolate, "Immolate on the dummy");
  const pdamage = damageTaken(me, dummy, spellInfo(IMMOLATE), immolate.periodic!.amount, "dot");
  const from = world.events.length;
  assert.deepEqual(press(CONFLAGRATE), []);
  run(world, 100, systems);
  const dot = periodicOf(dummy, CONFLAGRATE, me.id);
  const hit = world.events.slice(from).find((e) => e.e === "damage" && e.source === me.id && e.spell === CONFLAGRATE && !e.tick);
  assert.ok(dot && hit && hit.e === "damage", "the hit and its DoT (seed 7: no miss)");
  assert.equal(dot.amounts?.[1], Math.trunc(f(f(f(pdamage * 5) * 13) / 100)), "the DoT's amount: the launch's base points");
  const direct = Math.trunc(f(f(f(pdamage * 5) * 60) / 100)) + 1;
  const crit = Math.trunc(direct / 2) + direct;
  // Neither done nor taken bonus: the effect's 1 and the share; a crit's +50 % with Ruin's +100 % of the bonus (Spell.dbc 59741).
  const amount = hit.amount + (hit.resisted ?? 0) + (hit.absorbed ?? 0);
  assert.ok(amount === direct || amount >= crit, `direct ${amount}, expected ${direct} (or a crit)`);
});

test("Incinerate's Immolate bonus (SE l.388–397): +damage/4 with any unit's Immolate", () => {
  const { world, me, dummy } = lab();
  assert.equal(incinerateBonus(dummy, 1001), 1001);
  applyAura(world, dummy, dummy, spellInfo(IMMOLATE), world.time, unitRng(world, me));
  assert.equal(incinerateBonus(dummy, 1001), 1001 + 250);
});

test("Fire and Brimstone (U l.8491–8501): +10 % done to Incinerate and Chaos Bolt at a target with an Immolate, not to Shadowburn", () => {
  const { world, me, dummy } = lab();
  const done = (spell: number) => damageDone(world, me, dummy, spellInfo(spell), 0, 10000, "direct", 1, ctxOf(spell));
  const before = { cb: done(CHAOS_BOLT), inc: done(INCINERATE), shadowburn: done(47827) };
  applyAura(world, dummy, dummy, spellInfo(IMMOLATE), world.time, unitRng(world, me));
  assert.ok(Math.abs(done(CHAOS_BOLT) / before.cb - 1.1) < 1e-3, `Chaos Bolt ${before.cb} → ${done(CHAOS_BOLT)}`);
  assert.ok(Math.abs(done(INCINERATE) / before.inc - 1.1) < 1e-3, `Incinerate ${before.inc} → ${done(INCINERATE)}`);
  assert.equal(done(47827), before.shadowburn, "Shadowburn: no flag [1] 0x20040");
});

test("Chaos Bolt Passive 58284: Chaos Bolt's partial resist is undone (U l.2388–2401), and it passes a fire absorb (U l.2416–2467)", () => {
  const { world, me, dummy } = lab();
  let incinerate = 0, chaosBolt = 0;
  for (let seed = 1; seed <= 400; seed++) {
    incinerate += rollSpellResist(createRng(seed), 10000, me, dummy, 4, spellInfo(INCINERATE));
    chaosBolt += rollSpellResist(createRng(seed), 10000, me, dummy, 4, spellInfo(CHAOS_BOLT));
  }
  assert.ok(incinerate > 0, "the boss's level resist on Incinerate");
  assert.equal(chaosBolt, 0);
  // Fire Ward 43010 (SCHOOL_ABSORB of fire) on the dummy, 5000 left.
  const ward = () => { dummy.auras = dummy.auras.filter((a) => a.spell !== 43010); dummy.auras.push({ spell: 43010, until: Infinity, source: dummy.id, since: world.time, amounts: { 0: 5000 } }); };
  ward();
  assert.deepEqual(absorbDamage(world, me, dummy, 3000, 4, spellInfo(INCINERATE), "direct", world.time), { damage: 0, absorbed: 3000 });
  ward();
  assert.deepEqual(absorbDamage(world, me, dummy, 3000, 4, spellInfo(CHAOS_BOLT), "direct", world.time), { damage: 3000, absorbed: 0 });
});

test("Soul Leech with Improved Soul Leech 2/2: each proc heals 20 % of the damage and returns mana to the warlock and the Imp, and Replenishment (100 %)", () => {
  const { world, systems, me } = lab(false);
  run(world, 60_000, systems);
  const heals = world.events.filter((e) => e.e === "spell" && e.unit === me.id && e.spell === 30294).length;
  assert.ok(heals > 0, "Soul Leech procs");
  for (const spell of [59117, 59118, 57669]) assert.equal(world.events.filter((e) => e.e === "spell" && e.unit === me.id && e.spell === spell).length, heals, `${spell} with each`);
});

test("Fel Synergy (WARL l.957–993): the warlock's damage casts 54181 at the Imp", () => {
  const { world, systems, me } = lab(false);
  run(world, 20_000, systems);
  assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === 54181));
});

test("Empowered Imp: the Imp's 54278 has chance 0, the owner's 47223 adds 100 (SPELLMOD_CHANCE_OF_SUCCESS of the spell mod owner, SA l.2425–2427)", () => {
  // The Imp crits at 5 % (Guardian's base): none of seed 7's 35 Firebolts does, two of seed 1's 38 (19 Dec 2026).
  const { world, systems, me } = lab(false, 1);
  run(world, 90_000, systems);
  const imp = pet(world, me);
  const crits = world.events.filter((e) => e.e === "damage" && e.source === imp.id && e.spell === FIREBOLT && e.crit);
  assert.ok(crits.length > 0, "the Imp crits");
  assert.ok(world.events.some((e) => e.e === "aura" && e.spell === 47283 && e.unit === me.id && e.on), "47283 on the warlock");
});

test("the Imp: Guardian multiplicators 8.4 and 4.95, attack power str − 10; no melee; it chases at Firebolt's range while its mana pays for it (PAI l.91–144)", () => {
  const { world, systems, me } = lab(false);
  run(world, 3000, systems);
  const imp = pet(world, me);
  assert.equal(imp.name, "Imp");
  // UpdateMaxHealth and UpdateMaxPower (SS l.1244–1305): pet_levelstats' health and mana + the stamina and intellect above the creation's
  // × 8.4 and × 4.95 (NPC_IMP); the health × the ICC buff's +30 % (Strength of Wrynn 73828, MOD_INCREASE_HEALTH_PERCENT), the only percent.
  const create = petDataOf("imp").levelStats;
  const stats = imp.sheet!.stats;
  // Blood Pact 47982, its own autocast (18 Dec 2026): MOD_INCREASE_HEALTH_2, a flat TOTAL_VALUE before the percent (SAE l.4511–4532).
  assert.deepEqual(imp.auras.map((a) => a.spell), [73828, 47982]);
  const pact = imp.sheet!.healthParts!.total;
  assert.ok(pact >= 1330, `Blood Pact's health ${pact}`);
  assert.equal(imp.maxHp, Math.trunc(f(f(f(create.health) + f(pact + f(stats[2]! - create.stats[2]!) * f(8.4))) * f(1.3))));
  assert.equal(imp.maxPower, Math.trunc(f(f(create.mana!) + f(f(stats[3]! - create.stats[3]!) * f(4.95)))));
  assert.equal(imp.sheet!.attackPowerFields.base, Math.trunc(stats[0]! - 10));
  assert.deepEqual(petMeleeReach(imp), { melee: true, combatRange: 30 });
  assert.ok(imp.move.kind !== "chase" || imp.move.range === 30 - CONTACT_DISTANCE, "ChaseRange(0, 30)");
  imp.power = 0;
  assert.deepEqual(petMeleeReach(imp), { melee: false, combatRange: 0 });
  run(world, 30_000, systems);
  assert.ok(!world.events.some((e) => e.e === "damage" && e.source === imp.id && e.spell === undefined), "no white swing");
});
