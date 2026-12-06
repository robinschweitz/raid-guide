// spell_linked_spell's aura links (type 2, SPELL_LINK_AURA; SpellMgr::LoadSpellLinked SM l.2625–2665): an aura that links another
// adds it when applied and takes it with it when removed (Aura::HandleAuraSpecificMods SA l.1364–1402). The tank presences' "Tank Class
// Passive Threat" 57340: Righteous Fury 25780 and Frost Presence 48263 each link it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { auraLinksOf, spellInfo } from "../src/engine/spells/data.ts";
import { addPct } from "../src/engine/spells/mods.ts";
import { schoolThreatFactor } from "../src/engine/spells/threat.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { unitRng } from "../src/engine/rng.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { dkLab } from "./dk-helpers.ts";
import { palLab, DWARF } from "./paladin-helpers.ts";

const TANK_THREAT = 57340, RIGHTEOUS_FURY = 25780, FROST_PRESENCE = 48263, HOLY = 2, NORMAL = 1;

test("the export carries spell_linked_spell's type-2 rows: Righteous Fury and Frost Presence link 57340", () => {
  assert.deepEqual(auraLinksOf(RIGHTEOUS_FURY), [TANK_THREAT]);
  assert.deepEqual(auraLinksOf(FROST_PRESENCE), [TANK_THREAT]);
  assert.deepEqual(auraLinksOf(TANK_THREAT), []);
});

test("Frost Presence on the sheet brings 57340 just before it (U l.4602: the links before the aura's own effects); without the presence none", () => {
  const with_ = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false });
  const at = with_.auras.indexOf(FROST_PRESENCE);
  assert.equal(with_.auras[at - 1], TANK_THREAT);
  const effects = with_.auraEffects.map((x) => x.spell);
  assert.ok(effects.indexOf(TANK_THREAT) < effects.indexOf(FROST_PRESENCE), "57340's effects first");
  const e = with_.auraEffects.find((x) => x.spell === TANK_THREAT)!;
  assert.deepEqual([e.aura, e.misc, e.amount], [10, 127, 43]);
  const without = sheetOf({ cls: "deathknight", role: "tank", race: 1, icc: false, enhancements: false, without: [FROST_PRESENCE] });
  assert.ok(!without.auras.includes(TANK_THREAT));
});

test("Valdris's threat factor: 57340's +43 % then Frost Presence's +45 %, every school (TM l.729–766; 2.0735)", () => {
  const { dk } = dkLab();
  const expected = addPct(addPct(1, 43), 45);
  assert.equal(schoolThreatFactor(dk, NORMAL), expected);
  assert.equal(schoolThreatFactor(dk, 16), expected);
  assert.ok(Math.abs(expected - 2.0735) < 1e-6);
});

test("Durgur's threat factor: holy × 1.8 × 1.43, physical × 1.43 (Righteous Fury and 57340)", () => {
  const { pal } = palLab();
  assert.equal(schoolThreatFactor(pal, HOLY), addPct(addPct(1, 43), 80));
  assert.equal(schoolThreatFactor(pal, NORMAL), addPct(1, 43));
});

test("Righteous Fury applied in the fight adds 57340 by its caster; its removal takes 57340 with it (SA l.1364–1402)", () => {
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: DWARF, icc: false, enhancements: false, without: [RIGHTEOUS_FURY] });
  assert.ok(!sheet.auras.includes(TANK_THREAT));
  const { world, pal } = palLab(() => null, { sheet });
  const fury = applyAura(world, pal, pal, spellInfo(RIGHTEOUS_FURY), 0, unitRng(world, pal));
  const linked = pal.auras.find((a) => a.spell === TANK_THREAT);
  assert.ok(linked, "57340 added");
  assert.equal(linked.source, pal.id);
  assert.equal(schoolThreatFactor(pal, NORMAL), addPct(1, 43));
  removeAuraEntry(world, pal, fury, "cancel", 1000);
  assert.ok(!pal.auras.some((a) => a.spell === TANK_THREAT), "57340 removed with Righteous Fury");
  assert.equal(schoolThreatFactor(pal, NORMAL), 1);
});
