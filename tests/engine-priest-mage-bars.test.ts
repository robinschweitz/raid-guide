// The priests' and the Fire Mage's full bars (17 Dec 2026): every kit spell enables on the runner (checkKit), and the mechanics built for the
// new buttons: Frostfire Bolt's Permafrost (spell_mage_frostfire_bolt, MAGE l.1501–1527, with its AURA_EFFECT_HANDLE_REAL_OR_REAPPLY_MASK
// handler on a refresh), Combustion (spell_mage_combustion l.1050–1083, spell_mage_combustion_proc l.414–434), the wards' spell power
// (spell_mage_fire_frost_ward l.522–579) and their 0 % reflect, Arcane Missiles' remove hook, a fear on a
// module creature, and Flamestrike's client press (0x80c790's case 16).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { casterState, enableCaster, type Decider } from "../src/engine/spells/runner.ts";
import { KITS } from "../src/engine/character/specs.ts";
import type { Role } from "../src/engine/types.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { clientMask } from "../src/engine/clientTargets.ts";
import { clientCastTarget } from "../src/engine/clientInput.ts";
import { spellBaseDamageBonusDone } from "../src/engine/spells/damage.ts";
import { moduleDamage } from "../src/engine/spells/taken.ts";
import { heldAmount } from "../src/engine/spells/mods.ts";
import { lab } from "./spell-helpers.ts";

const FROSTFIRE_BOLT = 47610, PERMAFROST = 68391, COMBUSTION = 11129, COMBUSTION_STACK = 28682, FIREBALL = 42833, FROST_WARD = 43012,
  ARCANE_MISSILES = 42846, ARCANE_MISSILE_HIT = 42845, PSYCHIC_SCREAM = 10890, FLAMESTRIKE = 42926;

/** A decider that casts each spell of `order` once, in turn, at the target (or at the caster for `self`), then nothing. */
function inTurn(order: readonly { spell: number; self?: true }[]): Decider {
  let next = 0;
  return (_world, unit) => {
    const s = casterState(unit)!.log;
    // Move on once the last pick was cast (its launch is in the caster's log).
    if (next > 0 && !s.some((l) => l.spell === order[next - 1]!.spell)) return null;
    const pick = order[next];
    if (!pick) return null;
    next++;
    return { spell: pick.spell, target: pick.self ? unit.id : unit.target! };
  };
}

for (const key of ["priest:healer", "priest:ranged", "mage:ranged"]) {
  test(`${key}: the full kit enables on the runner (checkKit: effects, scripts, positivity, castability)`, () => {
    const [cls, role] = key.split(":") as [string, Role];
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    const sheet = sheetOf({ cls, role, race: cls === "priest" ? 1 : 7, icc: false, enhancements: false });
    const unit = addUnit(world, { kind: "player", name: "P", cls, role, pos: { x: 0, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
    enableCaster(unit, 0, world);
    assert.ok(KITS[key]!.length >= 16, `${KITS[key]!.length} spells`);
  });
}

test("Frostfire Bolt: Permafrost 68391 from the mage with the slow (l.1511–1515), again on a refresh (REAL_OR_REAPPLY), gone with the slow (l.1517–1520)", () => {
  const { world, mage, dummy, systems } = lab(() => null, { distance: 20 });
  const from = world.events.length;
  const ffb = spellInfo(FROSTFIRE_BOLT);
  applyAura(world, mage, dummy, ffb, world.time, unitRng(world, mage));
  const permafrost = () => dummy.auras.find((a) => a.spell === PERMAFROST && a.source === mage.id);
  assert.ok(permafrost(), "Permafrost with the first apply");
  run(world, 1000, systems);
  applyAura(world, mage, dummy, ffb, world.time, unitRng(world, mage));
  assert.equal(eventsOf(world.events.slice(from), "aura").filter((e) => e.spell === PERMAFROST && e.on).length >= 1, true);
  assert.equal(permafrost()!.until, dummy.auras.find((a) => a.spell === FROSTFIRE_BOLT)!.until, "the refresh recast Permafrost with the bolt's refresh");
  removeAuraEntry(world, dummy, dummy.auras.find((a) => a.spell === FROSTFIRE_BOLT)!, "default", world.time);
  assert.equal(permafrost(), undefined, "RemoveAurasDueToSpell(68391) with the slow");
});

test("Combustion: every masked fire hit adds a 28682 stack 1 ms on (l.1064–1072); crits take its 3 charges; at the last both go (link and l.414–434)", () => {
  let cast = false;
  const decide: Decider = (_w, unit) => {
    if (!cast) { cast = true; return { spell: COMBUSTION, target: unit.id }; }
    return { spell: FIREBALL, target: unit.target! };
  };
  const { world, mage, dummy, systems } = lab(decide, { distance: 20 });
  let crits = 0, hits = 0, maxStacks = 0;
  for (let t = 0; t < 120_000; t += world.step) {
    const from = world.events.length;
    run(world, world.step, systems);
    for (const e of eventsOf(world.events.slice(from), "damage")) if (e.source === mage.id && e.unit === dummy.id && e.spell === FIREBALL && !e.tick) {
      hits++;
      if (e.crit) crits++;
    }
    maxStacks = Math.max(maxStacks, mage.auras.find((a) => a.spell === COMBUSTION_STACK)?.stacks ?? 0);
    if (cast && !mage.auras.some((a) => a.spell === COMBUSTION) && hits > 0) break;
  }
  assert.ok(!mage.auras.some((a) => a.spell === COMBUSTION), "Combustion ended");
  assert.equal(crits, 3, "its three charges, one per critical Fireball");
  assert.ok(maxStacks >= Math.min(hits - 1, 10) && maxStacks >= 1, `${maxStacks} stacks after ${hits} Fireballs`);
  assert.ok(!mage.auras.some((a) => a.spell === COMBUSTION_STACK), "the stacks go with it");
});

test("Frost Ward: 1950 + int32(0.8068 × frost spell power) absorbed (l.530–543); its 0 % reflect rolls nothing at a module's frost spell", () => {
  const { world, mage, dummy, systems } = lab(inTurn([{ spell: FROST_WARD, self: true }]), { distance: 20 });
  run(world, 2000, systems);
  const ward = () => mage.auras.find((a) => a.spell === FROST_WARD);
  assert.ok(ward(), "the ward is held");
  const e0 = spellInfo(FROST_WARD).effects.find((e) => e.i === 0)!;
  const bonus = Math.trunc(Math.fround(Math.fround(0.8068) * Math.fround(spellBaseDamageBonusDone(mage, 16))));
  assert.ok(bonus > 0);
  assert.equal(heldAmount(ward()!, e0), 1950 + bonus);
  // Deathwhisper's adherents' Frostbolt 71420 (a module spell, school 16): no reflect error (taken.ts reflectChance 0), the ward absorbs.
  const hp = mage.hp, from = world.events.length;
  moduleDamage(world, dummy, mage, 71420, 1000, {});
  const hit = eventsOf(world.events.slice(from), "damage").find((e) => e.unit === mage.id && e.spell === 71420)!;
  assert.equal(mage.hp, hp, "all of it absorbed");
  assert.ok(hit.absorbed! > 0);
  assert.equal(heldAmount(ward()!, e0), 1950 + bonus - hit.absorbed!);
});

test("Arcane Missiles channels its five missiles; its remove hook (T10 2P, l.1451–1478) casts nothing without Missile Barrage", () => {
  const { world, mage, dummy, systems } = lab(inTurn([{ spell: ARCANE_MISSILES }]), { distance: 20 });
  const from = world.events.length;
  run(world, 8000, systems);
  const missiles = eventsOf(world.events.slice(from), "damage").filter((e) => e.source === mage.id && e.unit === dummy.id && e.spell === ARCANE_MISSILE_HIT);
  assert.equal(missiles.length, 5);
  assert.equal(eventsOf(world.events.slice(from), "spell").filter((e) => e.unit === mage.id && e.spell === 70753).length, 0);
});

test("a fear landing on a module creature is an error naming it (SetControlled FLEEING is not built for one)", () => {
  const { world, mage, dummy } = lab(() => null, { distance: 5 });
  assert.throws(() => applyAura(world, mage, dummy, spellInfo(PSYCHIC_SCREAM), world.time, unitRng(world, mage)), /a fear on Dummy/);
});

test("Flamestrike's press: EffectImplicitTargetA[0] 16 keeps Targets 0x40 (0x80c80b), a ground spell that waits for its point", () => {
  const { mage, dummy, world } = lab(() => null, { distance: 20 });
  assert.equal(clientMask(spellInfo(FLAMESTRIKE)), 0x40);
  assert.deepEqual(clientCastTarget(world, mage, spellInfo(FLAMESTRIKE), undefined), { targeting: true });
  assert.equal(mage.target, dummy.id, "with the dummy selected");
});
