// The Beast Mastery Hunter (17 Dec 2026, specs.ts SPECS "hunter:hunter:beast-mastery", mod-playerbots' premade "bm pve"): its sheet and hit,
// its 20-point wolf, its kit on the bar, its bot on the training dummy, and the mechanics built for it, each against AzerothCore's rule:
// Bestial Wrath (spell_hun_bestial_wrath) with The Beast Within (SpellAuras.cpp l.1963–1978), Cobra Strikes (spell_hun_cobra_strikes and
// _triggered, with the spell-mod owner's procs of Unit::TriggerAurasProcOnEvent U l.12581–12595), Invigoration's talent branch
// (spell_hun_invigoration), Animal Handler (spell_hun_animal_handler) and Intimidation (spell_hun_intimidation).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, enablePet, requestCast, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { summonPet } from "../src/engine/pet.ts";
import { petAI, petDecider } from "../src/engine/petAI.ts";
import { movement } from "../src/engine/movement.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { HUMAN_SPECS, KITS, PET_KINDS, ROTATION_SPELLS, SPECS, specKey, specsOf } from "../src/engine/character/specs.ts";
import { charmRowOf, specTalentsOf, spellInfo } from "../src/engine/spells/data.ts";
import { barOf, serverError } from "../src/training/actionBar.ts";
import { gearFor } from "../src/training/Gear.ts";
import { loadRotation } from "../src/engine/rotation.ts";
import { ROTATIONS, ROTATION_FILES } from "../src/engine/rotations.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { canCast } from "../src/engine/spells/castable.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { auraSum } from "../src/engine/spells/mods.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import characters from "../src/generated/characters.json" with { type: "json" };
import { NIGHT_ELF } from "./hunter-helpers.ts";

const KEY = "hunter:hunter:beast-mastery";
const BESTIAL_WRATH = 19574, BEAST_WITHIN = 34471, KILL_COMMAND = 34026, ARCANE = 49045, STEADY = 49052, SERPENT = 49001;
const COBRA = 53257, BITE = 52474, INVIGORATION_MANA = 53398, INTIMIDATION = 19577, INTIMIDATION_STUN = 24394, ANIMAL_HANDLER = 68361;
/** SPELL_AURA_MOD_POWER_COST_SCHOOL_PCT 72, SPELL_AURA_MOD_ATTACK_POWER_PCT 166 (SpellAuraDefines.h). */
const MOD_POWER_COST_SCHOOL_PCT = 72, MOD_ATTACK_POWER_PCT = 166;
const D = characters as unknown as { specs: Record<string, { name: string; talents: number[] }>; pets: Record<string, { talents: number[]; autocastOff: number[] }> };

const bmSheet = (opts: { icc?: boolean } = {}): Sheet => sheetOf({ cls: "hunter", role: "hunter", spec: "beast-mastery", race: NIGHT_ELF, icc: opts.icc ?? false });

/** A Beast Mastery Hunter at the origin, a Heroic Training Dummy 25 yd away, his wolf beside him (the Survival test's lab, with his spec). */
function lab(decide: Decider = () => null, opts: { seed?: number; pet?: boolean; autocast?: boolean } = {}) {
  const world = createWorld({ profile: "azerothcore", seed: opts.seed ?? 1, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = bmSheet();
  const hunter = addUnit(world, { kind: "player", name: "Probe", cls: "hunter", role: "hunter", spec: "beast-mastery", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 25, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  enableCaster(hunter, 0, world);
  hunter.target = dummy.id;
  const pet = opts.pet ? summonPet(world, hunter, SPECS[KEY]!.pet!, 0) : null;
  if (pet) enablePet(world, pet, 0);
  const both: Decider = (w, u, at) => (u.kind === "pet" ? (opts.autocast === false ? null : petDecider(w, u, at)) : decide(w, u, at));
  return { world, hunter, dummy, pet, systems: pet ? [spellRunner(both), petAI, expireAuras, movement] : [spellRunner(decide), expireAuras] };
}
/** Casts `spell` at the dummy whenever the runner would take it. */
const whenReady = (spell: number): Decider => (w, u, at) => (canCast(w, u, { spell, target: u.target! }, at) === null ? { spell, target: u.target! } : null);
/** The wolf beside the dummy, facing it, so that its Bite reaches (tests/engine-hun-kill-command.test.ts). */
function besideDummy(l: ReturnType<typeof lab>): void {
  l.pet!.pos = { x: l.dummy.pos.x - (l.dummy.combatReach + 0.5), y: l.dummy.pos.y };
  l.pet!.facing = 0;
}
const holds = (unit: { auras: readonly { spell: number }[] }, spell: number) => unit.auras.some((a) => a.spell === spell);

test("the spec: key hunter:hunter:beast-mastery, mod-playerbots' bm pve premade with the Beast Mastery talents, the 20-point wolf, its rotation", () => {
  assert.equal(specKey("hunter", "hunter", "beast-mastery"), KEY);
  assert.ok(specsOf("hunter", "hunter").includes("beast-mastery"));
  assert.equal(SPECS[KEY]!.premade, 0);
  assert.equal(D.specs[KEY]!.name, "bm pve");
  // Bestial Wrath, The Beast Within, Beast Mastery, Cobra Strikes, Invigoration, Ferocious Inspiration, Kindred Spirits, Serpent's
  // Swiftness, Longevity, Animal Handler, Intimidation.
  for (const t of [19574, 34692, 53270, 53260, 53252, 34460, 56318, 34470, 53264, 34454, 19577]) assert.ok(specTalentsOf(KEY).includes(t), `talent ${t}`);
  for (const t of [34490, 23989, 53209, 49050]) assert.ok(!specTalentsOf(KEY).includes(t), `not the talent ${t}`);
  assert.ok(HUMAN_SPECS.has(KEY));
  assert.equal(ROTATION_FILES[KEY], "beast-mastery-hunter");
  assert.equal(ROTATIONS[KEY]!.spec, KEY);
});

test("the wolf: PremadeHunterPetLink.0.20 for the Beast Mastery talent's 20 points (Wild Hunt rank 2, Shark Attack 2, Charge); Charge's autocast off", () => {
  assert.equal(SPECS[KEY]!.pet, "wolf-beast-mastery");
  assert.equal(PET_KINDS["wolf-beast-mastery"]!.talentLink, "PremadeHunterPetLink.0.20");
  const bm = D.pets["wolf-beast-mastery"]!, mm = D.pets["wolf"]!;
  for (const t of [62762, 62760, 61685, 53434, 53401]) assert.ok(bm.talents.includes(t), `the 20-point wolf's ${t}`);
  assert.ok(!mm.talents.includes(62762) && mm.talents.includes(62758), "the Marksmanship wolf's Wild Hunt rank 1");
  assert.ok(bm.autocastOff.includes(61685));
});

test("the sheet: the Marksmanship premade's gear; melee and ranged hit above the 8 % cap against a level-83 boss", () => {
  const gear = gearFor("hunter", "hunter", "beast-mastery"), mm = gearFor("hunter", "hunter");
  assert.deepEqual(gear, mm);
  const sheet = bmSheet();
  assert.equal(sheet.rangedHit, sheet.meleeHit);
  assert.ok(sheet.rangedHit >= 8 && sheet.rangedHit < 10, `ranged hit ${sheet.rangedHit}`);
});

test("the kit is the bar, the rotation's spells on its keys; every spell loads; its charm row", () => {
  const bar = barOf(KEY);
  const kit = KITS[KEY]!;
  assert.deepEqual([...bar.spells.slice(0, kit.length)].sort(), [...kit].sort());
  assert.deepEqual(bar.spells.slice(0, 7), [75, STEADY, ARCANE, KILL_COMMAND, SERPENT, 61006, BESTIAL_WRATH]);
  assert.ok(bar.auras.includes(BEAST_WITHIN));
  const rotation = loadRotation(JSON.parse(readFileSync("server/rotations/beast-mastery-hunter.json", "utf8")));
  assert.deepEqual(rotation, ROTATIONS[KEY]);
  for (const id of rotation.spells) assert.ok(kit.includes(id), `${id} in the kit`);
  assert.equal(ROTATION_SPELLS[KEY]!.bestialWrath, BESTIAL_WRATH);
  assert.doesNotThrow(() => lab(() => null, { pet: true }));
  const row = charmRowOf(KEY);
  assert.equal(row.slots.instant1, ARCANE);
  assert.equal(row.slots.dot, SERPENT);
});

test("Bestial Wrath without a pet: SPELL_FAILED_NO_PET (spell_hun_bestial_wrath HUN l.1318–1322); with the wolf: 19574 on it, The Beast Within 34471 on him, both gone together", () => {
  const alone = lab();
  assert.equal(canCast(alone.world, alone.hunter, { spell: BESTIAL_WRATH, target: alone.hunter.id }, 0), "target");
  assert.equal(serverError("target", BESTIAL_WRATH, "SPELL_FAILED_NO_PET"), "SPELL_FAILED_NO_PET");
  const l = lab(() => null, { pet: true, autocast: false });
  requestCast(l.hunter, { spell: BESTIAL_WRATH, target: l.pet!.id }, 0);
  run(l.world, 100, l.systems);
  assert.ok(holds(l.pet!, BESTIAL_WRATH), "Bestial Wrath on the wolf");
  assert.ok(holds(l.hunter, BEAST_WITHIN), "The Beast Within on the hunter (SpellAuras.cpp l.1963–1972)");
  assert.ok(!holds(l.hunter, BESTIAL_WRATH));
  // MOD_SCALE +50 on the wolf: its native scale 1 (Pet::GetNativeObjectScale, a wolf at 80) + 0.5, its reach 1.5 times it (CR l.3591–3606).
  assert.equal(l.pet!.combatReach, 2.25);
  // The Beast Within: −50 % of every school's mana cost (MOD_POWER_COST_SCHOOL_PCT 72), +10 % damage (79).
  assert.equal(auraSum(l.hunter, MOD_POWER_COST_SCHOOL_PCT), -50);
  // Its removal with Bestial Wrath's (l.1973–1978), 10 s.
  run(l.world, 10_000, l.systems);
  assert.ok(!holds(l.pet!, BESTIAL_WRATH));
  assert.ok(!holds(l.hunter, BEAST_WITHIN));
  assert.equal(l.pet!.combatReach, 1.5);
  const on = l.world.events.filter((e) => e.e === "aura" && !e.on && (e.spell === BESTIAL_WRATH || e.spell === BEAST_WITHIN)).map((e) => e.t);
  assert.equal(on.length, 2);
  assert.equal(on[0], on[1], "removed at the same moment");
});

test("Cobra Strikes: a crit of Arcane Shot gives 53257 at two stacks; each of the wolf's Bites crits under it and takes a stack (the owner's aura procs on the pet's event)", () => {
  let found: ReturnType<typeof lab> | undefined;
  for (let seed = 1; seed <= 10 && !found; seed++) {
    const l = lab(whenReady(ARCANE), { seed, pet: true, autocast: false });
    for (let i = 0; i < 20 && !holds(l.hunter, COBRA); i++) {
      l.hunter.power = l.hunter.maxPower!;
      run(l.world, 200, l.systems);
    }
    if (holds(l.hunter, COBRA)) found = l;
  }
  assert.ok(found, "Arcane Shot's crit procced Cobra Strikes");
  const l = found!;
  const cobra = l.hunter.auras.find((a) => a.spell === COBRA)!;
  assert.equal(cobra.stacks, 2, "set to its StackAmount (HUN l.955–957)");
  // The hunter stops shooting (Arcane Shot's crits would refresh it).
  l.hunter.power = 0;
  for (let k = 0; k < 2; k++) {
    besideDummy(l);
    l.pet!.power = l.pet!.maxPower!;
    requestCast(l.pet!, { spell: BITE, target: l.dummy.id }, l.world.time);
    run(l.world, 100, l.systems);
    const bites = eventsOf(l.world.events, "damage").filter((e) => e.spell === BITE && e.source === l.pet!.id);
    assert.equal(bites.length, k + 1, `Bite ${k + 1}`);
    assert.ok(bites[k]!.crit, `Bite ${k + 1} crits (+100 % crit chance)`);
    const left = l.hunter.auras.find((a) => a.spell === COBRA);
    assert.equal(left?.stacks, k === 0 ? 1 : undefined, `53257 after Bite ${k + 1}`);
    run(l.world, 1500, l.systems);
  }
});

test("Invigoration (spell_hun_invigoration HUN l.560–582): the wolf's critical specials give the hunter 1 % of his mana at the talent's 50 %", () => {
  const l = lab(() => null, { pet: true, autocast: false });
  let crits = 0;
  for (let k = 0; k < 40; k++) {
    besideDummy(l);
    l.pet!.power = l.pet!.maxPower!;
    l.hunter.power = Math.trunc(l.hunter.maxPower! / 2);
    // Cobra Strikes held for the test: every Bite crits.
    if (!holds(l.hunter, COBRA)) applyAura(l.world, l.hunter, l.hunter, spellInfo(COBRA), l.world.time, unitRng(l.world, l.hunter));
    requestCast(l.pet!, { spell: BITE, target: l.dummy.id }, l.world.time);
    run(l.world, 1600, l.systems);
  }
  crits = eventsOf(l.world.events, "damage").filter((e) => e.spell === BITE && e.source === l.pet!.id && e.crit).length;
  const mana = eventsOf(l.world.events, "power").filter((e) => e.spell === INVIGORATION_MANA && e.unit === l.hunter.id);
  assert.ok(crits >= 30, `${crits} critical Bites`);
  assert.ok(mana.length > crits * 0.25 && mana.length < crits * 0.75, `${mana.length} of ${crits} (50 %)`);
  // ENERGIZE_PCT 1: 1 % of his maximum mana.
  for (const e of mana) assert.equal(e.amount, Math.trunc(l.hunter.maxPower! / 100));
});

test("Animal Handler (spell_hun_animal_handler HUN l.155–171): the wolf's 68361 takes the owner's talent's effect 1, +10 % attack power", () => {
  const l = lab(() => null, { pet: true, autocast: false });
  assert.ok(holds(l.pet!, ANIMAL_HANDLER) || (l.pet!.sheet?.auras ?? []).includes(ANIMAL_HANDLER), "the pet aura");
  assert.equal(auraSum(l.pet!, MOD_ATTACK_POWER_PCT, (e) => e.spell === ANIMAL_HANDLER), 10);
});

test("Intimidation (spell_hun_intimidation HUN l.1284–1303): the wolf's next melee hit (a Bite, not a positive spell) casts its stun 24394 at the target; one charge", () => {
  const l = lab(() => null, { pet: true, autocast: false });
  requestCast(l.hunter, { spell: INTIMIDATION, target: l.pet!.id }, 0);
  run(l.world, 100, l.systems);
  assert.ok(holds(l.pet!, INTIMIDATION));
  besideDummy(l);
  requestCast(l.pet!, { spell: BITE, target: l.dummy.id }, l.world.time);
  run(l.world, 100, l.systems);
  const bite = l.world.events.find((e) => e.e === "spell" && e.spell === BITE && e.unit === l.pet!.id)!;
  const stun = l.world.events.find((e) => e.e === "spell" && e.spell === INTIMIDATION_STUN);
  assert.ok(stun && stun.e === "spell" && stun.unit === l.pet!.id && stun.t === bite.t, "the stun cast by the wolf with its Bite");
  assert.ok(holds(l.dummy, INTIMIDATION_STUN), "the dummy (no stun immunity) is stunned");
  assert.ok(!holds(l.pet!, INTIMIDATION), "its one charge spent (ProcCharges 1)");
  run(l.world, 3000, l.systems);
  assert.ok(!holds(l.dummy, INTIMIDATION_STUN), "3 s");
});

test("the bot's rotation on the dummy: Kill Command, Bestial Wrath, the shots and the wolf's damage, no error", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls: "hunter", role: "hunter", spec: "beast-mastery" }, { name: "Valdris", cls: "deathknight", role: "tank" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook });
  run(world, 60_000, systems);
  const me = world.units.find((u) => u.name === "Probe")!;
  assert.equal(me.spec, "beast-mastery");
  const pet = world.units.find((u) => u.kind === "pet" && u.owner === me.id)!;
  const by = new Map<number, number>();
  let petDamage = 0;
  for (const e of eventsOf(world.events, "damage")) {
    if (e.source === me.id) by.set(e.spell, (by.get(e.spell) ?? 0) + e.amount);
    if (e.source === pet.id) petDamage += e.amount;
  }
  for (const s of [75, STEADY, ARCANE, SERPENT]) assert.ok((by.get(s) ?? 0) > 0, `damage of ${s}`);
  assert.ok(petDamage > 0, "the wolf's damage");
  const log = casterState(me)!.log.map((c) => c.spell);
  for (const s of [KILL_COMMAND, BESTIAL_WRATH, 3045]) assert.ok(log.includes(s), `cast ${s}`);
  const dps = [...by.values()].reduce((a, b) => a + b, 0) / 60;
  assert.ok(dps > 2000, `his damage per second ${Math.round(dps)}`);
});
