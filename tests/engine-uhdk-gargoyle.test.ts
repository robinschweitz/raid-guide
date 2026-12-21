// 17 Dec 2026, the Unholy Death Knight's Summon Gargoyle 49206 (src/engine/gargoyle.ts, spells/scripts/gargoyle.ts): an Unholy premade
// (Draenei, deathknight:melee:unholy) 3 yd before the Heroic Training Dummy casts it; the Ebon Gargoyle 27829 appears at his front left,
// takes the target's aura from him, casts Gargoyle Strike 51963 at the dummy after its descent and flies away and despawns as
// npc_pet_dk_ebon_gargoyle (pet_dk.cpp l.54–262) times it. The sheet keeps the passives without a proc or a script (the other Unholy talents'
// scripts are not this test's); the kit is Summon Gargoyle alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import "../src/engine/guardians.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf, totalAttackPower, type Sheet } from "../src/engine/character/sheet.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { scalingOf } from "../src/engine/character/petSheet.ts";
import { enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { petAI, petDecider } from "../src/engine/petAI.ts";
import { summons } from "../src/engine/summons.ts";
import { movementWith } from "../src/engine/movement.ts";
import { procConditionsOf, procOf, recordOf, scriptNamesOf, spellInfo } from "../src/engine/spells/data.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { targetKind } from "../src/engine/spells/cast.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

const SUMMON_GARGOYLE = 49206, GARGOYLE_STRIKE = 51963, SANCTUARY = 54661, KEY = "deathknight:melee:unholy";

/** The Unholy premade's sheet without the proc and script auras (frost-helpers.ts frostSheet's rule). */
function unholySheet(): Sheet {
  const sheet = sheetOf({ cls: "deathknight", role: "melee", spec: "unholy", race: 11, icc: false, enhancements: false });
  return { ...sheet, auras: sheet.auras.filter((id) => !procOf(id) && scriptNamesOf(id).length === 0 && procConditionsOf(id).length === 0) };
}

/** The lab: the DK casts Summon Gargoyle as soon as he can, then nothing; `ms` of the fight. */
function lab(ms: number): { world: World; dk: Unit; dummy: Unit; gargoyle: Unit; summonedAt: number; systems: Parameters<typeof run>[2] } {
  const kits = KITS as Record<string, readonly number[]>;
  const kit = kits[KEY]!;
  kits[KEY] = [SUMMON_GARGOYLE];
  try {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = unholySheet();
    const dk = addUnit(world, { kind: "player", name: "Unholy", cls: "deathknight", role: "melee", spec: "unholy", pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
    const dummy = dummyModule.spawn(world, { x: 3, y: 0 }, Math.PI);
    world.combatStart = 0;
    dummy.ai["engaged"] = true;
    dummy.ai["combatTimers"] = { [dk.id]: 5000 };
    enableCaster(dk);
    dk.target = dummy.id;
    dk.power = dk.maxPower!;
    const cast = () => world.events.some((e) => e.e === "spell" && e.unit === dk.id && e.spell === SUMMON_GARGOYLE);
    const systems = [spellRunner((w, u, at) => (u.kind === "pet" ? petDecider(w, u, at) : u === dk && !cast() ? { spell: SUMMON_GARGOYLE, target: dummy.id } : null)), petAI, summons, expireAuras, movementWith(undefined)];
    run(world, ms, systems);
    const gargoyle = world.units.find((u) => u.name === "Ebon Gargoyle" && u.owner === dk.id);
    assert.ok(gargoyle, "an Ebon Gargoyle of the DK");
    const summonedAt = world.events.find((e) => e.e === "spawn" && e.unit === gargoyle.id)!.t;
    return { world, dk, dummy, gargoyle, summonedAt, systems };
  } finally {
    kits[KEY] = kit;
  }
}

test("Summon Gargoyle's targets: the summon at the caster's front left, the aura at the enemy, the trigger at the caster", () => {
  assert.equal(targetKind(spellInfo(SUMMON_GARGOYLE)), "split");
});

test("the gargoyle appears 3 yd at the DK's front left, its stats from the owner (spell_dk_pet_scaling)", () => {
  const { world, dk, gargoyle } = lab(1000);
  // TARGET_DEST_CASTER_FRONT_LEFT 44: π/4 from his facing 0, the effect's radius 3 (summons.ts placeAtCaster).
  assert.ok(Math.abs(gargoyle.pos.x - 3 * Math.cos(Math.PI / 4)) < 1e-9 && Math.abs(gargoyle.pos.y - 3 * Math.sin(Math.PI / 4)) < 1e-9, JSON.stringify(gargoyle.pos));
  assert.equal(gargoyle.kind, "pet");
  assert.equal(world.units[dk.id]!.pet, undefined, "a guardian, not his Pet");
  // CalculateSPAmount (DK l.825–845): 75 % of his attack power, raised by Impurity's 20 % (his premade has it at 5/5; l.836–837) to 90 %; stamina 30 %.
  const scaling = scalingOf(gargoyle)[54566]!;
  const damageDone = recordOf(54566)!.effects.find((e) => e.aura === 13)!;
  const stamina = recordOf(54566)!.effects.find((e) => e.aura === 29 && e.misc === 2)!;
  assert.ok(scaling[stamina.i]! > 0, "30 % of his stamina");
  assert.equal(scaling[damageDone.i], Math.trunc(Math.fround(Math.fround(Math.trunc(totalAttackPower(dk.sheet!)) * 90) / 100)));
});

test("the gargoyle takes the owner's aura on the dummy and casts Gargoyle Strike at it after its descent", () => {
  const { world, dk, dummy, gargoyle, summonedAt } = lab(12_000);
  // The first update removes the owner's Summon Gargoyle aura and gazes on its holder (PD l.186–201); its own aura stays there.
  assert.ok(!dummy.auras.some((a) => a.spell === SUMMON_GARGOYLE && a.source === dk.id), "the owner's aura is gone");
  assert.ok(dummy.auras.some((a) => a.spell === SUMMON_GARGOYLE && a.source === gargoyle.id), "the gargoyle's aura is on the dummy");
  const casts = world.events.filter((e) => e.e === "cast" && e.unit === gargoyle.id && e.spell === GARGOYLE_STRIKE);
  assert.ok(casts.length >= 3, `Gargoyle Strike casts: ${casts.length}`);
  // The descent: 15 yd at speed 7 (PD l.104–107), and _initialCastTimer's 2000 ms (PD l.248).
  assert.ok(casts[0]!.t >= summonedAt + 2142, `first cast at ${casts[0]!.t}, summoned at ${summonedAt}`);
  const hits = world.events.filter((e) => e.e === "damage" && e.source === gargoyle.id && e.unit === dummy.id && e.spell === GARGOYLE_STRIKE);
  assert.ok(hits.length >= 2 && hits.every((e) => e.e === "damage" && e.amount > 0), "Gargoyle Strike hurts the dummy");
  // No melee: the script never swings (no DoMeleeAttackIfReady).
  assert.ok(!world.events.some((e) => e.e === "damage" && e.source === gargoyle.id && e.spell === undefined), "no melee swing");
});

test("spell_pet_dk_gargoyle_strike adds (level − 60) × 3 to the effect's value (pet_dk.cpp l.404–422)", () => {
  const hook = spellScripts["spell_pet_dk_gargoyle_strike"]!.launchTarget![0]!;
  const at = (level: number) => hook(null as never, { level } as Unit, null, null as never, spellInfo(GARGOYLE_STRIKE), 60);
  assert.equal(at(80), 120);
  assert.equal(at(59), 60);
});

test("the gargoyle flies away 32 s after its summon (Sanctuary, its aura removed) and despawns at 36 s (PD l.58, l.157–181, l.253–259)", () => {
  const { world, dummy, gargoyle, summonedAt } = lab(40_000);
  const sanctuary = world.events.find((e) => e.e === "spell" && e.unit === gargoyle.id && e.spell === SANCTUARY);
  assert.ok(sanctuary, "Sanctuary cast");
  assert.equal(sanctuary.t - summonedAt, 32_000);
  assert.ok(!dummy.auras.some((a) => a.spell === SUMMON_GARGOYLE), "no Summon Gargoyle aura left on the dummy");
  assert.ok(!world.events.some((e) => e.e === "cast" && e.unit === gargoyle.id && e.t >= sanctuary.t), "no cast after it");
  const gone = world.events.find((e) => e.e === "despawn" && e.unit === gargoyle.id);
  assert.ok(gone, "despawned");
  // _despawnTimer 36000 counted down by the updates after the summon's: gone when it is at or below one step's diff.
  assert.equal(gone.t - summonedAt, 36_000 - world.step);
  assert.ok(!world.present.includes(gargoyle.id));
});

// 23 Dec 2026: UpdateVictimWithGaze's REACT_AGGRESSIVE branch (CRA l.332–348), Creature::SelectVictim without a threat list (U l.11313–11392):
// in combat without a victim the gargoyle takes its own attacker (getAttackerForHelper), else its owner's, and attacks it (AttackStart: its
// aura there); with none and no threat list holding it, EnterEvadeMode (PD l.78–90) sends it back to follow the owner.
test("without a victim in combat the gargoyle takes its own attacker, else its owner's (Creature::SelectVictim)", () => {
  for (const whose of ["own", "owner's"] as const) {
    const { world, dk, dummy, gargoyle, systems } = lab(6_000);
    const other = dummyModule.spawn(world, { x: 3, y: 4 }, Math.PI);
    other.ai["engaged"] = true;
    other.threat[gargoyle.id] = 1;
    other.target = whose === "own" ? gargoyle.id : dk.id;
    world.present = world.present.filter((id) => id !== dummy.id);
    run(world, 1_500, systems);
    assert.equal(gargoyle.target, other.id, `the gargoyle's victim (the ${whose} attacker)`);
    assert.ok(other.auras.some((a) => a.spell === SUMMON_GARGOYLE && a.source === gargoyle.id), "its aura on its new victim");
  }
});

test("with no attacker anywhere and no threat list holding it, the gargoyle evades to follow its owner (EnterEvadeMode, PD l.78–90)", () => {
  const { world, dk, dummy, gargoyle, systems } = lab(6_000);
  const other = dummyModule.spawn(world, { x: 3, y: 4 }, Math.PI);
  other.ai["engaged"] = true;
  other.threat[gargoyle.id] = 1;
  world.present = world.present.filter((id) => id !== dummy.id);
  run(world, 1_000, systems);
  // The creature's threat list keeps it in combat without an evade (U l.11353–11354): no victim yet.
  assert.equal(gargoyle.target, null, "no victim while a threat list holds it");
  delete other.threat[gargoyle.id];
  other.target = null;
  run(world, 1_500, systems);
  assert.equal(gargoyle.target, null, "still no victim");
  assert.equal(gargoyle.move?.kind, "follow", `its movement: ${JSON.stringify(gargoyle.move)}`);
  assert.equal((gargoyle.move as { target?: number } | undefined)?.target, dk.id, "it follows its owner");
});
