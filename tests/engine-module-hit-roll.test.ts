// The hit roll of a boss module's direct spell at a holder of an aura that turns on it (spells/taken.ts holderHitRoll and reflected, 19 Dec
// 2026): WorldObject::SpellHitResult (O l.3689–3748), MagicSpellHitResult (O l.3541–3678) and MeleeSpellHitResult (U l.3359–3528).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { castSequence } from "./dk-helpers.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";
import type { Unit, World } from "../src/engine/types.ts";

const DETERRENCE = 19263, BONE_STORM = 69075, SHADOW_BOLT = 71254, BLOOD_NOVA = 72380, DEATHCHILL_BLAST = 70906, FROSTBOLT = 71420;
/** `n` hits of a module's spell for 100 each at the unit, healed between: the outcomes by name. */
function outcomes(world: World, source: Unit, victim: Unit, spell: number, n: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const from = world.events.length;
    victim.hp = victim.maxHp;
    dealDamage(world, source, victim, spell, 100);
    const e = world.events.slice(from).find((x) => (x.e === "miss" || x.e === "damage") && x.unit === victim.id);
    const name = e?.e === "miss" ? e.outcome ?? "miss" : "hit";
    out[name] = (out[name] ?? 0) + 1;
  }
  return out;
}
function deterred() {
  const l = hunterLab(castSequence([DETERRENCE]), { enable: true });
  run(l.world, 100, l.systems);
  assert.ok(heldOf(l.hunter, DETERRENCE, l.hunter));
  return l;
}

test("without such an aura the module's figure lands every hit [I]", () => {
  const l = hunterLab(() => null, { enable: true });
  for (const spell of [BONE_STORM, SHADOW_BOLT, BLOOD_NOVA]) assert.deepEqual(outcomes(l.world, l.dummy, l.hunter, spell, 50), { hit: 50 }, `${spell}`);
});

test("Deterrence from the front: magic and ranged spells deflected but for the base miss, the melee class parried or avoided before it", () => {
  const l = deterred();
  for (const spell of [SHADOW_BOLT, BLOOD_NOVA]) {
    const o = outcomes(l.world, l.dummy, l.hunter, spell, 200);
    assert.equal(o["hit"] ?? 0, 0, `${spell}: ${JSON.stringify(o)}`);
    // A ranged spell misses at the cap of 60 % first: 67801's MOD_ATTACKER_RANGED_HIT_CHANCE −100 (U l.14991–14995).
    assert.ok(spell === BLOOD_NOVA ? o["miss"]! > 90 && o["deflect"]! > 50 : o["deflect"]! > 170, `${spell}: ${JSON.stringify(o)}`);
  }
  const o = outcomes(l.world, l.dummy, l.hunter, BONE_STORM, 200);
  assert.equal(o["deflect"], undefined, "the melee class reads no DEFLECT_SPELLS");
  assert.equal(o["hit"] ?? 0, 0, JSON.stringify(o));
  assert.ok(o["parry"]! > 0);
});

test("Deterrence from behind: the same while its 67801 ignores the hit direction, nothing without it (HasIgnoreHitDirectionAura, O l.3669, U l.3409, l.3425)", () => {
  const l = deterred();
  l.hunter.facing = Math.PI;
  for (const spell of [SHADOW_BOLT, BLOOD_NOVA, BONE_STORM]) assert.equal(outcomes(l.world, l.dummy, l.hunter, spell, 200)["hit"] ?? 0, 0, `${spell}`);
  l.hunter.auras = l.hunter.auras.filter((a) => a.spell !== 67801);
  for (const spell of [SHADOW_BOLT, BLOOD_NOVA, BONE_STORM]) {
    const o = outcomes(l.world, l.dummy, l.hunter, spell, 200);
    assert.ok(o["hit"]! > 170, `${spell}: ${JSON.stringify(o)}`);
    assert.equal((o["deflect"] ?? 0) + (o["parry"] ?? 0), 0);
  }
});

/** An aura of one effect on the unit, as the runner holds it. */
const CLOAK = 31224, SPELL_REFLECTION = 23920;
const hold = (world: World, unit: Unit, spell: number, charges?: number) =>
  unit.auras.push({ spell, source: unit.id, until: world.time + 60000, since: world.time, ...(charges !== undefined ? { charges } : {}) } as Unit["auras"][number]);

test("Cloak of Shadows (MOD_ATTACKER_SPELL_HIT_CHANCE −90 %, O l.3600–3601): about one magic spell in ten lands, the ranged and melee classes all", () => {
  const l = hunterLab(() => null, { enable: true });
  hold(l.world, l.hunter, CLOAK);
  const o = outcomes(l.world, l.dummy, l.hunter, SHADOW_BOLT, 600);
  assert.ok(o["hit"]! > 30 && o["hit"]! < 90, JSON.stringify(o));
  // Frostbolt is binary (its slow): the one roll adds the effective resist chance, 54 / (54 + 506.5) = 9.6 % at level 83, to the 91 % miss
  // (O l.3661–3667): nothing lands.
  const frost = outcomes(l.world, l.dummy, l.hunter, FROSTBOLT, 600);
  assert.equal(frost["hit"], undefined, JSON.stringify(frost));
  assert.ok(frost["resist"]! > 30 && frost["resist"]! < 90, JSON.stringify(frost));
  for (const spell of [BLOOD_NOVA, BONE_STORM]) assert.deepEqual(outcomes(l.world, l.dummy, l.hunter, spell, 50), { hit: 50 });
});

test("Spell Reflection: a reflectable module spell goes back to its caster and takes the charge; a NO_REFLECTION one lands", () => {
  const l = hunterLab(() => null, { enable: true });
  hold(l.world, l.hunter, SPELL_REFLECTION, 1);
  assert.deepEqual(outcomes(l.world, l.dummy, l.hunter, SHADOW_BOLT, 5), { hit: 5 }, "71254 has SPELL_ATTR1_NO_REFLECTION");
  const from = l.world.events.length;
  assert.deepEqual(outcomes(l.world, l.dummy, l.hunter, DEATHCHILL_BLAST, 1), { reflect: 1 });
  assert.ok(l.world.events.slice(from).some((e) => e.e === "damage" && e.unit === l.dummy.id && e.spell === DEATHCHILL_BLAST), "its caster takes it");
  assert.equal(l.hunter.auras.some((a) => a.spell === SPELL_REFLECTION), false, "the charge is gone");
  assert.deepEqual(outcomes(l.world, l.dummy, l.hunter, DEATHCHILL_BLAST, 1), { hit: 1 });
});
