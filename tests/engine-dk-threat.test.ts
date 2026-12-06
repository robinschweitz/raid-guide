import { test } from "node:test";
import assert from "node:assert/strict";
import { spellInfo } from "../src/engine/spells/data.ts";
import { threatSpells, initialThreat } from "../src/engine/spells/threat.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { applyModF, isControlled, MODELLED_CONTROL, OP, addPct } from "../src/engine/spells/mods.ts";
import { CROWD_CONTROL } from "../src/engine/bots.ts";
import { dkLab, secondDummy } from "./dk-helpers.ts";

const f = Math.fround;
/** The DK's MOD_THREAT product: 57340's +43 % (Frost Presence's spell_linked_spell aura link, applied first: U l.4602), then Frost Presence's +45 %. */
const PRESENCE = addPct(addPct(1, 43), 45);

test("HandleThreatSpells' amounts for the kit: SpellLevel, spell_threat's flat and AP share, or nothing (S l.5800–5811)", () => {
  const { dk } = dkLab(() => null, { enable: true });
  const expected: Record<number, number> = { 49930: 80, 55262: 80, 49924: 80, 49921: 80, 49909: 78, 49941: 78, 56222: 65, 56815: 0, 52212: 0, 48982: 0, 65658: 0, 55095: 0, 55078: 0, 48263: 57, 48792: 62, 55233: 0, 45470: 1, 49938: 80 };
  for (const [id, threat] of Object.entries(expected)) assert.equal(initialThreat(dk, spellInfo(Number(id))), threat, `spell ${id}`);
});

test("a negative spell's threat lands on its target unmodified, even the dummy; a missed target gets none", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  threatSpells(world, dk, spellInfo(49930), [{ unit: dummy, miss: false }]);
  assert.equal(dummy.threat[dk.id], 80);
  threatSpells(world, dk, spellInfo(49930), [{ unit: dummy, miss: true }]);
  assert.equal(dummy.threat[dk.id], 80);
});

test("the threat is split evenly over the unique targets, and nothing for a spell with none (S l.5791–5792, l.5816)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  threatSpells(world, dk, spellInfo(49930), [{ unit: dummy, miss: false }, { unit: dk, miss: false }]);
  // 80 / 2 on the dummy; the DK itself is a player without a threat list (CanHaveThreatList).
  assert.equal(dummy.threat[dk.id], 40);
  threatSpells(world, dk, spellInfo(49930), []);
  assert.equal(dummy.threat[dk.id], 40);
});

test("Dark Command's SpellLevel lands unmodified on its target (a taunt's threat before its EffectTaunt)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  threatSpells(world, dk, spellInfo(56222), [{ unit: dummy, miss: false }]);
  assert.equal(dummy.threat[dk.id], 65);
});

test("a positive spell's threat is forwarded with the modifiers to the creatures threatening the caster (TM l.772–798)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.threat[dk.id] = 0;
  threatSpells(world, dk, spellInfo(48792), [{ unit: dk, miss: false }]);
  // 62 × the THREAT spell mods (none on 48792) × MOD_THREAT for its school (57340's +43 % and Frost Presence's +45 %).
  assert.equal(dummy.threat[dk.id], threatOf(dk, spellInfo(48792), 62));
  assert.equal(dummy.threat[dk.id], f(62 * PRESENCE));
});

test("Frost Presence's threat on damage: Icy Touch × 7 (61261's SPELLMOD_THREAT +600) × 2.0735 (MOD_THREAT: 57340 and the presence); Rune Strike × 1.75 first", () => {
  const { dk } = dkLab(() => null, { enable: true });
  const it = spellInfo(49909);
  assert.equal(applyModF(dk, it, OP.THREAT, 1000), f(7000));
  assert.equal(threatOf(dk, it, 1000), f(f(7000) * PRESENCE));
  assert.equal(threatOf(dk, spellInfo(56815), 1000), f(f(f(1000) * f(1.75)) * PRESENCE));
});

test("a crowd-controlled creature takes no assist threat: the others split it, it gets 0 (TM l.779–797; mods.ts isControlled)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  const sheep = secondDummy(world, { x: -3, y: 0 }), other = secondDummy(world, { x: 0, y: 3 });
  for (const u of [dummy, sheep, other]) u.threat[dk.id] = 0;
  // The modelled Polymorph (bots.ts CROWD_CONTROL: an aura without a record, MOD_CONFUSE in Spell.dbc).
  sheep.auras.push({ spell: 12826, until: 60_000, source: dk.id });
  threatSpells(world, dk, spellInfo(48792), [{ unit: dk, miss: false }]);
  const share = threatOf(dk, spellInfo(48792), f(62 / 2));
  assert.equal(dummy.threat[dk.id], share);
  assert.equal(other.threat[dk.id], share);
  assert.equal(sheep.threat[dk.id], 0);
});

test("isControlled sees the runner's and the modelled crowd controls: Polymorph, Cyclone, Fear, Blind; Hex does not control", () => {
  const { dk, dummy } = dkLab(() => null, { enable: true });
  assert.equal(isControlled(dummy), false);
  for (const [spell, controls] of [[12826, true], [33786, true], [6215, true], [2094, true], [51514, false]] as const) {
    dummy.auras = [{ spell, until: 60_000, source: dk.id }];
    assert.equal(isControlled(dummy), controls, `spell ${spell}`);
  }
  for (const spell of Object.values(CROWD_CONTROL).map((c) => c.spell)) assert.notEqual(MODELLED_CONTROL[spell], undefined, `crowd control ${spell}`);
});
