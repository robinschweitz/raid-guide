// S3c2 Task 2: the adapter from the engine's units and records to the client's target and range tests (src/engine/spellRange.ts:
// Wow.exe 0x809610, 0x7ff480, 0x803850), and the press's own mask (0x80c790) and target test (0x80bc80), read in S3c2 Task 1
// (src/engine/clientInput.ts, its head's table).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { clientMask, pressTargetFits, rangeSpellOf, rangeTargetOf } from "../src/engine/clientTargets.ts";
import { targetMask } from "../src/engine/spellRange.ts";
import { takesUnitTarget } from "../src/engine/spells/cast.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { ACTION_BARS } from "../src/training/actionBar.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { Dbc } from "../src/data/Dbc.ts";
import { druidLab } from "./druid-helpers.ts";

const REJUVENATION = 48441, BARKSKIN = 22812, INNERVATE = 29166, TRANQUILITY = 48447, WILD_GROWTH = 53251, DEATH_AND_DECAY = 49938;
const NATURES_REACH = 16820;
const CLIENT_DIR = process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second";
const withClient = { skip: existsSync(`${CLIENT_DIR}/Data`) ? false : `no client at ${CLIENT_DIR}` };
/** The human specs with a bar (src/training/actionBar.ts ACTION_BARS). */
const BAR_SPECS = Object.keys(ACTION_BARS);

test("the mask of 0x80c790: Rejuvenation and Innervate need an ally (0x100); Barkskin and Tranquility none", () => {
  assert.equal(clientMask(spellInfo(REJUVENATION)) & 0x100, 0x100);
  assert.equal(clientMask(spellInfo(INNERVATE)) & 0x100, 0x100);
  assert.equal(clientMask(spellInfo(BARKSKIN)), 0);
  assert.equal(clientMask(spellInfo(TRANQUILITY)), 0);
});

test("0x80c790 reads EffectImplicitTargetA[0] only (+0x158, one switch); 0x809610 loops over all three", () => {
  // A made-up record: effect 0 at the caster (1), effect 1 at an ally (21). The press needs no unit; the range test's mask has 0x100.
  const base = spellInfo(REJUVENATION);
  const made: SpellInfo = { ...base, cast: { ...base.cast, implicitTargetsA: [1, 21, 0] } };
  assert.equal(clientMask(made), 0);
  assert.equal(targetMask(rangeSpellOf(made, druidLab().druid)).mask & 0x100, 0x100);
  // Heart Strike's DBC row: 6, 6 and 25 on its third effect, which has no Effect (the export's effects drop it): 0x809610 takes any
  // unit (2) beside an enemy; the press's mask is A[0]'s, 0x80.
  const heartStrike = spellInfo(55262);
  assert.deepEqual(heartStrike.cast.implicitTargetsA, [6, 6, 25]);
  assert.equal(targetMask(rangeSpellOf(heartStrike, druidLab().druid)).mask, 0x82);
  assert.equal(clientMask(heartStrike), 0x80);
});

test("a raid player is friendly and in raid; the dummy is attackable and not friendly; a dead member's health is 0", () => {
  const { world, druid, tank, dummy } = druidLab();
  const t = rangeTargetOf(world, druid, tank);
  assert.equal(t.friendly && t.inRaid && t.isPlayer && !t.attackable, true);
  const d = rangeTargetOf(world, druid, dummy);
  assert.equal(d.attackable && !d.friendly && !d.isPlayer, true);
  tank.alive = false; tank.hp = 0;
  const dead = rangeTargetOf(world, druid, tank);
  assert.equal(dead.health, 0);
  // AzerothCore sets UNIT_DYNFLAG_DEAD 0x20 only for Feign Death (SpellAuraEffects.cpp l.3053, removed l.3070): a dead player has none.
  assert.equal(dead.dynamicFlags, 0);
});

test("a press sends no unit exactly when the runner drops the unit: clientMask 0 ⟺ !takesUnitTarget, for every bar spell", () => {
  // `{ send: null }` becomes the intent's -1, which planCast reads as the caster only for a spell without a unit (castable.ts
  // l.151–152, InitExplicitTargets S l.773–783). One bar spell disagrees, asserted as it is, so that a change shows here:
  // - Death and Decay: Targets 0x40 (TARGET_FLAG_DEST_LOCATION) is a ground spell, whose targeting mode is not built: S2c2's rule, the
  //   target's feet (clientInput.ts clientCastTarget).
  // Wild Growth agrees since the fix after S3c2 Task 2: its press sends a unit (A[0] 63 TARGET_DEST_TARGET_ANY: mask 2, 0x80c790), and
  // the runner keeps it (63 is reference TARGET, check DEFAULT: TARGET_FLAG_UNIT, SpellImplicitTargetInfo::GetExplicitTargetMask
  // SI l.127–185, the table l.276; cast.ts TARGET_REFERENCE_FLAGS). Before it the runner centred Wild Growth on the caster.
  assert.ok(takesUnitTarget(spellInfo(WILD_GROWTH)), "Wild Growth keeps its unit target");
  const disagree = new Set([DEATH_AND_DECAY]);
  for (const spec of BAR_SPECS) for (const id of KITS[spec]!) {
    const same = (clientMask(spellInfo(id)) === 0) === !takesUnitTarget(spellInfo(id));
    assert.equal(same, !disagree.has(id), `${spec} ${id}`);
  }
});

test("the adapter throws on what the client's tests do not build: a range mod, a creature type, a minimum range", () => {
  const { druid } = druidLab();
  const rejuvenation = spellInfo(REJUVENATION);
  assert.throws(() => rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, targetCreatureType: 1 } }, druid), /48441.*TargetCreatureType/);
  assert.throws(() => rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, minRange: 5 } }, druid), /48441.*minimum range/);
  assert.throws(() => rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, minRangeFriendly: 5 } }, druid), /48441.*minimum range/);
  // Nature's Reach 16820 (SPELLMOD_RANGE 5, +20 %, family 7 with Innervate's 0x1000 in word 1): the client's 0x7fd970(record, 5) is
  // not built in spellRange.ts; the server's is (cast.ts inRange).
  assert.doesNotThrow(() => rangeSpellOf(spellInfo(INNERVATE), druid));
  druid.auras.push({ spell: NATURES_REACH, source: druid.id, since: 0, until: Infinity });
  assert.throws(() => rangeSpellOf(spellInfo(INNERVATE), druid), /29166.*SPELLMOD_RANGE/);
  assert.doesNotThrow(() => rangeSpellOf(rejuvenation, druid), "Rejuvenation's flags are not in the mod's mask");
});

test("0x80bc80, the press's try: SPELL_ATTR1_EXCLUDE_CASTER refuses the caster; 0x809610's test has no such rule", () => {
  const { world, druid } = druidLab();
  const rejuvenation = spellInfo(REJUVENATION);
  assert.equal(pressTargetFits(world, druid, rejuvenation, clientMask(rejuvenation), druid), "fits");
  const excluded: SpellInfo = { ...rejuvenation, attributesEx: [0x80000, ...rejuvenation.attributesEx.slice(1)] };
  assert.equal(pressTargetFits(world, druid, excluded, clientMask(excluded), druid), "no");
});

test("0x80bc80's measure is 0x803850's, inclusive at the maximum: 40 yd + both combat reaches fits, a little more is far", () => {
  const { world, druid, tank } = druidLab();
  const rejuvenation = spellInfo(REJUVENATION);
  const edge = 40 + druid.combatReach + tank.combatReach;
  tank.pos = { x: edge, y: 0 };
  assert.equal(pressTargetFits(world, druid, rejuvenation, clientMask(rejuvenation), tank), "fits");
  tank.pos = { x: edge + 0.01, y: 0 };
  assert.equal(pressTargetFits(world, druid, rejuvenation, clientMask(rejuvenation), tank), "far");
});

test("the cast records carry TargetCreatureType and the minimum ranges (characters.json), 0 for the human kits", () => {
  for (const spec of BAR_SPECS) for (const id of KITS[spec]!) {
    const c = spellInfo(id).cast;
    assert.deepEqual([c.targetCreatureType ?? 0, c.minRange ?? 0, c.minRangeFriendly ?? 0], [0, 0, 0], `${spec} ${id}`);
  }
  // Exported where Spell.dbc has them: Lifebloom's bloom 33778 (TargetCreatureType 767), Feral Charge's effect 19675 (8–8 yd).
  assert.equal(spellInfo(33778).cast.targetCreatureType, 767);
  assert.deepEqual([spellInfo(19675).cast.minRange, spellInfo(19675).cast.minRangeFriendly], [8, 8]);
});

test("the client's DBCs agree: the kits' Targets and implicit targets are the DBC's; no creature type, minimum range, ActiveIconID or MOUNTED aura", withClient, async () => {
  // The client reads Spell.dbc as it is; the export (characters.json) holds AzerothCore's corrected records and drops the effects
  // without an Effect. ActiveIconID (field 134) or a MOUNTED aura (78) makes UseAction's 0x80da80 cancel the spell's own aura instead
  // (0x802cb0 at 0x80dae0, 0x8009b0, 0x802f80): not built, so no bar spell may have one.
  const chain = await ClientArchives.open(CLIENT_DIR, "enGB");
  const sep = String.fromCharCode(92);
  const spells = new Dbc(chain.read(`DBFilesClient${sep}Spell.dbc`)!, "Spell.dbc");
  const ranges = new Dbc(chain.read(`DBFilesClient${sep}SpellRange.dbc`)!, "SpellRange.dbc");
  for (const spec of BAR_SPECS) for (const id of KITS[spec]!) {
    const row = spells.row(id)!;
    const u = (f: number) => spells.u32(row, f);
    const info = spellInfo(id);
    assert.equal(info.cast.targets, u(16), `${spec} ${id}: Targets`);
    assert.deepEqual(info.cast.implicitTargetsA, [u(86), u(87), u(88)], `${spec} ${id}: EffectImplicitTargetA`);
    assert.equal(u(17), 0, `${spec} ${id}: TargetCreatureType`);
    const r = ranges.row(u(46))!;
    assert.deepEqual([ranges.f32(r, 1), ranges.f32(r, 2)], [0, 0], `${spec} ${id}: minimum range`);
    assert.equal(u(134), 0, `${spec} ${id}: ActiveIconID`);
    assert.ok(![95, 96, 97].some((f) => u(f) === 78), `${spec} ${id}: a MOUNTED aura`);
  }
});
