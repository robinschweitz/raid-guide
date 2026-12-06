import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { meleeDamageDone } from "../src/engine/spells/melee.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { FROST_FEVER, diseased, frostLab, frostSheet, without } from "./frost-helpers.ts";

// S12a1 Task 3: Merciless Combat and Tundra Stalker (OVERRIDE_CLASS_SCRIPTS 7277) and Glacier Rot, on the melee and the spell paths.

const f = Math.fround;
const OBLITERATE = 51425, FROST_STRIKE = 55268, ICY_TOUCH = 49909, PLAGUE_STRIKE = 49921, BLOOD_STRIKE = 49930;
const MERCILESS = 49538, TUNDRA = 50130, GLACIER_ROT = 49791;
/** A lab whose sheet lacks the named talents (their effects), so that each case is seen alone. */
const labWithout = (...ids: number[]) => frostLab(() => null, { sheet: ids.reduce((s, id) => without(s, id), frostSheet([])) });
const melee = (lab: ReturnType<typeof frostLab>, spell: number) => meleeDamageDone(lab.world, lab.dk, lab.dummy, 100_000, 0, spellInfo(spell), spellInfo(spell).school);
/** Icy Touch's SCHOOL_DAMAGE is its effect 0 (Spell.dbc 49909: e0 effect 2, e1 effect 64). */
const magic = (lab: ReturnType<typeof frostLab>, spell: number) => damageDone(lab.world, lab.dk, lab.dummy, spellInfo(spell), 0, 100_000, "direct");
/** CountPctFromMaxHealth(35): uint32(maxHealth × 35.0f / 100.0f) (Unit.h l.1135, Util l.52–55). */
const threshold = (maxHp: number) => Math.trunc(f(f(maxHp * 35) / 100));

test("Merciless Combat, melee: + 12 % at or below 35 % health (!HealthAbovePct(35), U l.10075–10077), none one point above", () => {
  const lab = labWithout(TUNDRA, GLACIER_ROT), base = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [lab, base]) l.dummy.hp = threshold(l.dummy.maxHp);
  assert.ok(Math.abs(melee(lab, OBLITERATE) / melee(base, OBLITERATE) - 1.12) < 1e-4);
  lab.dummy.hp += 1; base.dummy.hp += 1;
  assert.equal(melee(lab, OBLITERATE), melee(base, OBLITERATE));
});

test("Merciless Combat, spell: Icy Touch and Howling Blast only (U l.8348–8352)", () => {
  const lab = labWithout(TUNDRA, GLACIER_ROT), base = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [lab, base]) l.dummy.hp = threshold(l.dummy.maxHp);
  assert.ok(Math.abs(magic(lab, ICY_TOUCH) / magic(base, ICY_TOUCH) - 1.12) < 1e-4);
});

test("Tundra Stalker: + 15 % while the victim holds Frost Fever of any caster (HasAura(55095), U l.10080–10087, l.8355–8360)", () => {
  const lab = labWithout(MERCILESS, GLACIER_ROT), base = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [lab, base]) l.dummy.auras.push({ spell: FROST_FEVER, until: 15_000, source: l.dummy.id, since: 0, amounts: { 0: 100 } } as never);
  assert.ok(Math.abs(melee(lab, OBLITERATE) / melee(base, OBLITERATE) - 1.15) < 1e-4);
  assert.ok(Math.abs(magic(lab, ICY_TOUCH) / magic(base, ICY_TOUCH) - 1.15) < 1e-4);
});

test("Glacier Rot: + 20 % on Icy Touch, Howling Blast, Frost Strike with this caster's diseases (U l.10126–10131, l.8525–8529); not Obliterate", () => {
  const lab = labWithout(MERCILESS, TUNDRA), base = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [lab, base]) diseased(l, 1);
  assert.ok(Math.abs(melee(lab, FROST_STRIKE) / melee(base, FROST_STRIKE) - 1.2) < 1e-4);
  assert.ok(Math.abs(magic(lab, ICY_TOUCH) / magic(base, ICY_TOUCH) - 1.2) < 1e-4);
  assert.equal(melee(lab, OBLITERATE), melee(base, OBLITERATE));
  // Another caster's disease does not count (GetDiseasesByCaster(owner)).
  const other = labWithout(MERCILESS, TUNDRA), otherBase = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [other, otherBase]) diseased(l, 1, l.dummy);
  assert.equal(magic(other, ICY_TOUCH), magic(otherBase, ICY_TOUCH));
});

test("the cases multiply in the server's order (AddPct on DoneTotalMod, one after another)", () => {
  const all = frostLab(), none = labWithout(MERCILESS, TUNDRA, GLACIER_ROT);
  for (const l of [all, none]) { l.dummy.hp = threshold(l.dummy.maxHp); diseased(l, 2); }
  const expected = 1.12 * 1.15 * 1.2;
  assert.ok(Math.abs(melee(all, FROST_STRIKE) / melee(none, FROST_STRIKE) - expected) < 1e-3);
});

test("Icy Touch, Plague Strike and Blood Strike through the runner", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, systems } = frostLab(castSequence([ICY_TOUCH, PLAGUE_STRIKE, BLOOD_STRIKE]), { seed, enable: true });
    run(world, 5000, systems);
    if (eventsOf(world.events, "miss").length) continue;
    for (const s of [ICY_TOUCH, PLAGUE_STRIKE, BLOOD_STRIKE]) assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === s), `${s}`);
    return;
  }
  assert.fail("40 seeds without three hits");
});
