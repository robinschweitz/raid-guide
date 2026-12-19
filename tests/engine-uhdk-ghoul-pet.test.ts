// The Unholy Death Knight's pet ghoul (17 Dec 2026): Master of Ghouls 52143 makes Raise Dead 46584 cast 52150 (spell_dk_raise_dead's
// GetGhoulSpellId, DK l.2172–2181), a SUMMON_PET of the Risen Ghoul 26125 (petSummon.ts: Spell::EffectSummonPet SE l.3371–3483, Player::
// SummonPet P l.9194–9310), a Pet with PetAI (petAI.ts), its stats spell_dk_pet_scaling's on a Pet (petSheet.ts, scripts/ghoulPet.ts).
// The lab: the Unholy premade (race 11) without the auras whose scripts are not built yet, on the Frost kit (Raise Dead and Icy Touch are
// in it; the Unholy kit's Scourge Strike and Summon Gargoyle are not built), 3 yd before the Heroic Training Dummy, in combat from 0.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Unit } from "../src/engine/types.ts";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf, totalAttackPower, type Sheet } from "../src/engine/character/sheet.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { procConditionsOf, procOf, recordOf, scriptNamesOf } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { petAction, petAI, petDecider } from "../src/engine/petAI.ts";
import { movement } from "../src/engine/movement.ts";
import { petOf } from "../src/engine/pet.ts";
import { summonsOf } from "../src/engine/summons.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { petPassives, petKindOf, scalingOf } from "../src/engine/character/petSheet.ts";
import { enableCompanion } from "../src/engine/casters.ts";
import { castSequence } from "./dk-helpers.ts";
import "../src/engine/guardians.ts";

const RAISE_DEAD = 46584, PET_GHOUL = 52150, MASTER_OF_GHOULS = 52143, ICY_TOUCH = 49909;
const CLAW = 47468, GNAW = 47481, LEAP = 47482, HUDDLE = 47484, SELF_STUN = 47466;

/** The Unholy premade's sheet: the proc and script auras out (their scripts not built) but Master of Ghouls, unless `withoutMoG`. */
function unholySheet(withoutMoG = false): Sheet {
  const sheet = sheetOf({ cls: "deathknight", role: "melee", spec: "unholy", race: 11, icc: false });
  const keep = withoutMoG ? [] : [MASTER_OF_GHOULS];
  return { ...sheet, auras: sheet.auras.filter((id) => keep.includes(id) || (id !== MASTER_OF_GHOULS && !procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0)),
    auraEffects: withoutMoG ? sheet.auraEffects.filter((e) => e.spell !== MASTER_OF_GHOULS) : sheet.auraEffects };
}

function lab(decide: Decider, withoutMoG = false) {
  const world = createWorld({ profile: "azerothcore", seed: 3, difficulty: "10n" });
  world.boss = "dummy";
  const sheet = unholySheet(withoutMoG);
  const dk = addUnit(world, { kind: "player", name: "Unholy", cls: "deathknight", role: "melee", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
  world.combatStart = 0;
  dummy.ai["engaged"] = true;
  dummy.ai["combatTimers"] = { [dk.id]: 5000 };
  enableCaster(dk, 0, world);
  dk.target = dummy.id;
  const both: Decider = (w, u, at) => (u.kind === "pet" ? petDecider(w, u, at) : decide(w, u, at));
  return { world, dk, dummy, systems: [spellRunner(both), petAI, expireAuras, movement] };
}

/** Runs until the Death Knight has cast `spell` (at most 3 s). */
function until(l: ReturnType<typeof lab>, spell: number): void {
  for (let i = 0; i < 30 && !l.world.events.some((e) => e.e === "spell" && e.unit === l.dk.id && e.spell === spell); i++) run(l.world, 100, l.systems);
  assert.ok(l.world.events.some((e) => e.e === "spell" && e.unit === l.dk.id && e.spell === spell), `${spell} was cast`);
}

test("Raise Dead with Master of Ghouls: 52150 makes the Risen Ghoul his Pet, before him, no energy, stunned 4.5 s, no guardian, no cooldown left", () => {
  const l = lab(castSequence([RAISE_DEAD]));
  const before = { ...l.dk.pos }, facing = l.dk.facing;
  until(l, RAISE_DEAD);
  assert.ok(l.world.events.some((e) => e.e === "spell" && e.unit === l.dk.id && e.spell === PET_GHOUL), "52150 cast by the Death Knight (HandleRaiseDead, DK l.2183–2193)");
  const pet = petOf(l.world, l.dk)!;
  assert.ok(pet, "Player::GetPet");
  assert.equal(pet.kind, "pet");
  assert.equal(pet.ai.guardian, undefined, "a Pet, no guardian");
  assert.equal(petKindOf(pet).entry, 26125);
  assert.equal(summonsOf(l.world, l.dk).length, 0, "no guardian ghoul (46585 not cast)");
  assert.ok(!l.world.events.some((e) => e.e === "spell" && e.spell === 46585));
  // GetClosePoint(owner size): his combat reach twice, at his orientation (SE l.3443–3444).
  const d = 2 * l.dk.combatReach;
  const spawn = l.world.events.find((e) => e.e === "spawn" && e.unit === pet.id) as { pos?: { x: number; y: number } } | undefined;
  assert.ok(spawn?.pos, "its spawn");
  assert.ok(Math.hypot(spawn.pos.x - (before.x + d * Math.cos(facing)), spawn.pos.y - (before.y + d * Math.sin(facing))) < 1e-3);
  assert.equal(casterState(pet)!.powerType, 3, "POWER_ENERGY (Unit::SetMinion U l.7662–7664)");
  assert.equal(pet.maxPower, 100);
  assert.ok((pet.power ?? 0) <= 20, `no energy at the summon (PET l.1438 before any maximum), ${pet.power}`);
  assert.ok(pet.auras.some((a) => a.spell === SELF_STUN), "Risen Ghoul Self Stun (PET l.1441)");
  assert.equal(casterState(l.dk)!.cooldowns[RAISE_DEAD] ?? 0, 0, "RemoveSpellCooldown(46584) (DK l.2182)");
  // Its passives: the family's 54566 and 51996, InitStatsForLevel's 65221, 62137, 67557, 67561; no 61697 (a guardian's only, PET l.1450–1455).
  const passives = petPassives(petKindOf(pet));
  for (const id of [54566, 51996, 65221, 62137, 67557, 67561]) assert.ok(passives.includes(id), `passive ${id}`);
  assert.ok(!passives.includes(61697));
  assert.ok(!passives.includes(SELF_STUN));
});

test("the pet ghoul's stats: spell_dk_pet_scaling with Ravenous Dead and the Glyph of the Ghoul, 589 + strength + agility attack power, recalculated every 2 s", () => {
  const l = lab(castSequence([RAISE_DEAD]));
  until(l, RAISE_DEAD);
  const pet = petOf(l.world, l.dk)!;
  // CalculateStatAmount (DK l.792–823): strength 70 AddPct Ravenous Dead's effect 1 (60) = 112, + the glyph's 40 = 152 %; stamina 30 → 48 + 40.
  const ravenous = recordOf(49572)!.effects.find((e) => e.i === 1)!.points, glyph = recordOf(58686)!.effects.find((e) => e.i === 0)!.points;
  const strPct = 70 + Math.trunc((70 * ravenous) / 100) + glyph;
  const scaling = scalingOf(pet)[54566]!;
  const effects = recordOf(54566)!.effects;
  const strengthIndex = effects.find((e) => e.aura === 29 && e.misc === 0)!.i;
  assert.equal(scaling[strengthIndex], Math.trunc((l.dk.sheet!.stats[0]! * strPct) / 100));
  const s = pet.sheet!;
  assert.ok(s.stats[0]! >= 331 + scaling[strengthIndex]!, `strength ${s.stats[0]}`);
  assert.ok(totalAttackPower(s) >= 589 + s.stats[0]! + s.stats[1]! - 1, `attack power ${totalAttackPower(s)}`);
  assert.equal(pet.maxHp, s.maxHealth);
  assert.ok(s.maxHealth > 4665, "pet_levelstats' 4665 health and the stamina share");
  // CalcPeriodic (DK l.880–887): IsPet, every 2 s; HandlePeriodic recalculates from the owner now.
  const was = scaling[strengthIndex]!;
  l.dk.sheet = { ...l.dk.sheet!, stats: l.dk.sheet!.stats.map((v, i) => (i === 0 ? v + 100 : v)) };
  run(l.world, 2100, l.systems);
  assert.equal(scalingOf(pet)[54566]![strengthIndex], Math.trunc(((l.dk.sheet!.stats[0]!) * strPct) / 100));
  assert.ok(scalingOf(pet)[54566]![strengthIndex]! > was);
});

test("the pet ghoul joins its owner's attack after its stun, swings and autocasts Claw and Gnaw with real damage, never Leap (PB's disabledPetSpells) or Huddle (NO_AUTOCAST_AI)", () => {
  const l = lab(castSequence([RAISE_DEAD, ICY_TOUCH, ICY_TOUCH, ICY_TOUCH]));
  until(l, RAISE_DEAD);
  const pet = petOf(l.world, l.dk)!;
  run(l.world, 30_000, l.systems);
  const stunEnd = l.world.events.find((e) => e.e === "aura" && e.unit === pet.id && e.spell === SELF_STUN && !e.on);
  assert.ok(stunEnd, "the stun ends");
  const swings = l.world.events.filter((e) => e.e === "damage" && e.source === pet.id && e.unit === l.dummy.id && e.spell === 6603);
  assert.ok(swings.length > 5, `white swings ${swings.length}`);
  assert.ok(swings.every((e) => e.t >= stunEnd!.t), "not while stunned");
  assert.ok(swings.some((e) => e.e === "damage" && e.amount > 0));
  const casts = l.world.events.filter((e) => e.e === "spell" && e.unit === pet.id);
  const claws = l.world.events.filter((e) => e.e === "damage" && e.source === pet.id && e.spell === CLAW);
  assert.ok(claws.length >= 3, `Claws ${claws.length}`);
  assert.ok(claws.some((e) => e.e === "damage" && e.amount > 0), "Claw's damage");
  assert.ok(casts.some((e) => e.e === "spell" && e.spell === GNAW), "Gnaw autocast");
  assert.ok(!casts.some((e) => e.e === "spell" && (e.spell === LEAP || e.spell === HUDDLE)), "no Leap, no Huddle");
  assert.ok(l.world.events.some((e) => e.e === "powerUpdate" && e.unit === pet.id && e.power === 3), "its energy moves");
});

test("without Master of Ghouls Raise Dead stays the guardian 46585 (the Frost and Blood path)", () => {
  const l = lab(castSequence([RAISE_DEAD]), true);
  until(l, RAISE_DEAD);
  assert.equal(petOf(l.world, l.dk), null);
  const ghouls = summonsOf(l.world, l.dk);
  assert.equal(ghouls.length, 1);
  assert.equal((ghouls[0]!.ai.guardian as { entry: number }).entry, 26125);
  assert.ok(!l.world.events.some((e) => e.e === "spell" && e.spell === PET_GHOUL));
});

test("Raise Dead with the ghoul out calls the same one back (SE l.3404–3430; its health and cooldowns: tests/engine-press-rules.test.ts)", () => {
  const l = lab(castSequence([RAISE_DEAD, RAISE_DEAD]));
  until(l, RAISE_DEAD);
  const ghoul = petOf(l.world, l.dk)!, units = l.world.units.length;
  run(l.world, 3000, l.systems);
  assert.equal(petOf(l.world, l.dk), ghoul);
  assert.equal(l.world.units.length, units);
  assert.ok(l.world.events.some((e) => e.e === "teleport" && e.unit === ghoul.id));
});

test("the Unholy spec's ghoul is out at the pull (SpecDef pet): a Pet at enable, full energy, its stun long over", () => {
  const l = lab(() => null);
  (l.dk as Unit & { spec?: string }).spec = "unholy";
  enableCompanion(l.world, l.dk);
  const pet = petOf(l.world, l.dk)!;
  assert.ok(pet);
  assert.equal(pet.ai.guardian, undefined);
  assert.equal(pet.power, 100);
  assert.equal(casterState(pet)!.powerType, 3);
  assert.ok(!pet.auras.some((a) => a.spell === SELF_STUN));
});

test("the pet buttons: the owner's Leap (from 5 yd and beyond) and Huddle are the ghoul's casts (CMSG_PET_ACTION, petAI.ts petAction)", () => {
  const l = lab(castSequence([RAISE_DEAD]));
  l.dk.pos = { x: -12, y: 0 };
  until(l, RAISE_DEAD);
  const pet = petOf(l.world, l.dk)!;
  run(l.world, 8000, l.systems);
  assert.ok(Math.hypot(pet.pos.x - l.dummy.pos.x, pet.pos.y - l.dummy.pos.y) > 10, "beside its owner, away from the dummy");
  for (const spell of [LEAP, HUDDLE]) {
    petAction(l.world, l.dk, spell, l.world.time);
    run(l.world, 1500, l.systems);
    assert.ok(l.world.events.some((e) => e.e === "spell" && e.unit === pet.id && e.spell === spell), `${spell} cast by the ghoul`);
  }
});
