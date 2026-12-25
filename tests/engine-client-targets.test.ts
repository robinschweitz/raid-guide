// S3c2 Task 2: the adapter from the engine's units and records to the client's target and range tests (src/engine/spellRange.ts:
// Wow.exe 0x809610, 0x7ff480, 0x803850), and the press's own mask (0x80c790) and target test (0x80bc80), read in S3c2 Task 1
// (src/engine/clientInput.ts, its head's table).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { clientMask, impliedTarget, pressTargetFits, rangeSpellOf, rangeTargetOf } from "../src/engine/clientTargets.ts";
import { clientCastTarget } from "../src/engine/clientInput.ts";
import { targetMask } from "../src/engine/spellRange.ts";
import { takesUnitTarget } from "../src/engine/spells/cast.ts";
import { KITS, STANCE_SPELLS } from "../src/engine/character/specs.ts";
import { ACTION_BARS } from "../src/training/actionBar.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { Dbc } from "../src/data/Dbc.ts";
import { druidLab } from "./druid-helpers.ts";
import { palLab } from "./paladin-helpers.ts";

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

/** Sent without a unit (EffectImplicitTargetA[0] 44) while effect 1 takes one (6): the server's InitExplicitTargets picks the selection (S l.785–806). */
const SERVER_PICKS: ReadonlySet<number> = new Set([49206]); // Summon Gargoyle (the Unholy Death Knight)

test("a press sends no unit exactly when the runner drops the unit: clientMask 0 ⟺ !takesUnitTarget, for every bar spell", () => {
  // `{ send: null }` becomes the intent's -1, which planCast reads as the caster only for a spell without a unit (castable.ts
  // l.151–152, InitExplicitTargets S l.773–783). The ground spells disagree, asserted as they are, so that a change shows here:
  // - Targets 0x40 (TARGET_FLAG_DEST_LOCATION): Death and Decay, Volley, Flamestrike, Rain of Fire; their press waits
  //   for a point on the ground (clientInput.ts clientTargetGround; the next test).
  // Wild Growth agrees since the fix after S3c2 Task 2: its press sends a unit (A[0] 63 TARGET_DEST_TARGET_ANY: mask 2, 0x80c790), and
  // the runner keeps it (63 is reference TARGET, check DEFAULT: TARGET_FLAG_UNIT, SpellImplicitTargetInfo::GetExplicitTargetMask
  // SI l.127–185, the table l.276; cast.ts TARGET_REFERENCE_FLAGS). Before it the runner centred Wild Growth on the caster.
  assert.ok(takesUnitTarget(spellInfo(WILD_GROWTH)), "Wild Growth keeps its unit target");
  const ground = new Set<number>();
  for (const spec of BAR_SPECS) for (const id of KITS[spec]!) {
    const same = (clientMask(spellInfo(id)) === 0) === !takesUnitTarget(spellInfo(id));
    if (SERVER_PICKS.has(id)) { assert.equal(same, false, `${spec} ${id}`); continue; }
    // Typhoon (24 Dec 2026): Targets 0x40, which its SpellMissile row takes off (0x80c83c): sent at once, no point.
    if (id === 61384) { assert.equal(clientMask(spellInfo(id)), 0); assert.equal(same, true); continue; }
    if ((spellInfo(id).cast.targets & 0x40) !== 0) ground.add(id);
    assert.equal(same, (spellInfo(id).cast.targets & 0x40) === 0, `${spec} ${id}`);
  }
  assert.deepEqual([...ground].sort((a, b) => a - b), [33831, 42926, 42940, 47820, 47847, 48467, DEATH_AND_DECAY, 58434].sort((a, b) => a - b),
    "Force of Nature (the guardians, 17 Dec 2026), Flamestrike, Blizzard (the Frost and Fire Mage), Hurricane (the Balance Druid, 22 Dec 2026), Rain of Fire, Shadowfury (the Destruction Warlock, 17 Dec 2026), Death and Decay, Volley");
});

test("every ground spell's press waits for its point alike, whatever the named unit or the selection (0x80d7ad → 0x80d7f1; ground targeting, 18 Dec 2026)", () => {
  // Rain of Fire 47820 is a channel at a destination as Volley 58434 (effect 0 PERSISTENT_AREA_AURA at TARGET_DEST_DYNOBJ_ENEMY 28, effect 1
  // PERIODIC_TRIGGER_SPELL at the caster, its tick at TARGET_DEST_CHANNEL_TARGET 76): the same record shape, the same press.
  const { world, druid, tank, dummy } = druidLab();
  for (const id of [DEATH_AND_DECAY, 58434, 42926, 47820]) {
    const spell = spellInfo(id);
    druid.target = dummy.id;
    assert.deepEqual(clientCastTarget(world, druid, spell, undefined), { targeting: true }, `${id} with a selection`);
    assert.deepEqual(clientCastTarget(world, druid, spell, tank.id), { targeting: true }, `${id} with a named unit`);
    druid.target = null;
    assert.deepEqual(clientCastTarget(world, druid, spell, undefined), { targeting: true }, `${id} without one`);
  }
  const rain = spellInfo(47820), volley = spellInfo(58434);
  assert.deepEqual([rain.cast.targets, rain.cast.implicitTargetsA, rain.effects.map((e) => [e.effect, e.aura, e.target])],
    [volley.cast.targets, [28, 1, 0], volley.effects.map((e) => [e.effect, e.aura, e.target])]);
});

test("the adapter applies the range talent and feeds the creature type and the minimum ranges (17 Dec 2026)", () => {
  const { druid } = druidLab();
  const rejuvenation = spellInfo(REJUVENATION);
  assert.equal(rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, targetCreatureType: 1 } }, druid).targetCreatureType, 1);
  assert.equal(rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, minRange: 5 } }, druid).range!.minHostile, 5);
  assert.equal(rangeSpellOf({ ...rejuvenation, cast: { ...rejuvenation.cast, minRangeFriendly: 5 } }, druid).range!.minFriendly, 5);
  const before = rangeSpellOf(spellInfo(INNERVATE), druid).range!.maxFriendly;
  const unaffected = rangeSpellOf(rejuvenation, druid);
  druid.auras.push({ spell: NATURES_REACH, source: druid.id, since: 0, until: Infinity });
  assert.equal(rangeSpellOf(spellInfo(INNERVATE), druid).range!.maxFriendly, Math.fround(before * 1.2));
  assert.deepEqual(rangeSpellOf(rejuvenation, druid), unaffected, "Rejuvenation's flags are not in the mod's mask");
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

// Holy Wrath 48817 has TargetCreatureType 36 (demons and undead), but its targets are the caster's area (mask 0): 0x809610 never measures
// a unit for it, whatever the type (clientTargets.ts rangeSpellOf, S6c2 Task 4).
// Mend Pet 48990 (the hunter's full bar, 17 Dec 2026): TargetCreatureType 1 (beast) at TARGET_UNIT_PET 5, whose mask takes no unit either;
// Bestial Wrath 19574 and Intimidation 19577 (the Beast Mastery Hunter, 17 Dec 2026, both at 5) the same.
const TYPED_WITHOUT_UNIT: ReadonlyMap<number, number> = new Map([[48817, 36], [48990, 1], [19574, 1], [19577, 1], [47193, 4]]); // 47193: Demonic Empowerment (the Demonology Warlock), elementals at the pet 5
// The full warrior and paladin kits (17 Dec 2026): Repentance 20066 (118) and Turn Evil 10326 (36) are measured by the unit's type
// (clientTargets.ts clientCreatureType); Charge 11578 and Intercept 20252 have SpellRange 8–8 yd minimums (spellRange.ts).
// The crowd control stage (17 Dec 2026): Sap 51724 (71), Hex 51514 (65), Polymorph 12826 (193), Shackle Undead 10955 (32), Hibernate 18658 (3).
const TYPED: ReadonlyMap<number, number> = new Map([...TYPED_WITHOUT_UNIT, [20066, 118], [10326, 36], [51724, 71], [51514, 65], [12826, 193], [10955, 32], [18658, 3], [45524, 1023]]); // 45524: Chains of Ice (25 Dec 2026)
const MIN_RANGE: ReadonlyMap<number, number> = new Map([[11578, 8], [20252, 8]]);

test("the cast records carry TargetCreatureType and the minimum ranges (characters.json): the human kits' are TYPED's and MIN_RANGE's", () => {
  for (const spec of BAR_SPECS) for (const id of KITS[spec]!) {
    const c = spellInfo(id).cast, min = MIN_RANGE.get(id) ?? 0;
    assert.deepEqual([c.targetCreatureType ?? 0, c.minRange ?? 0, c.minRangeFriendly ?? 0], [TYPED.get(id) ?? 0, min, min], `${spec} ${id}`);
  }
  const holyWrath = spellInfo(48817);
  assert.equal(clientMask(holyWrath), 0);
  assert.doesNotThrow(() => rangeSpellOf(holyWrath, druidLab().druid), "no mask bit takes a unit: the type is never read");
  assert.equal(rangeSpellOf({ ...holyWrath, cast: { ...holyWrath.cast, implicitTargetsA: [6, 0, 0] } }, druidLab().druid).targetCreatureType, 36);
  // Exported where Spell.dbc has them: Lifebloom's bloom 33778 (TargetCreatureType 767), Feral Charge's effect 19675 (8–8 yd).
  assert.equal(spellInfo(33778).cast.targetCreatureType, 767);
  assert.deepEqual([spellInfo(19675).cast.minRange, spellInfo(19675).cast.minRangeFriendly], [8, 8]);
});

test("the client's DBCs agree: the kits' Targets and implicit targets are the DBC's; creature types, minimum ranges and ActiveIconID as exported; no MOUNTED aura", withClient, async () => {
  // The client reads Spell.dbc as it is; the export (characters.json) holds AzerothCore's corrected records and drops the effects
  // without an Effect. ActiveIconID (field 134) or a MOUNTED aura (78) makes UseAction's 0x80da80 cancel the spell's own aura instead
  // (0x802cb0 at 0x80dae0, 0x8009b0, 0x802f80; clientInput.ts clientToggleHeld and clientCancelAura, 17 Dec 2026); its MOUNTED case is not
  // built, so no bar spell may have that aura.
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
    assert.equal(u(17), TYPED.get(id) ?? 0, `${spec} ${id}: TargetCreatureType`);
    const r = ranges.row(u(46))!, min = MIN_RANGE.get(id) ?? 0;
    assert.deepEqual([ranges.f32(r, 1), ranges.f32(r, 2)], [min, min], `${spec} ${id}: minimum range`);
    // The export carries ActiveIconID (characters.json cast.activeIcon), which the press reads (clientInput.ts clientToggleHeld).
    assert.equal(info.cast.activeIcon ?? 0, u(134), `${spec} ${id}: the exported ActiveIconID`);
    // A spell with one is cancelled by its press while its aura is held (0x80da80 → 0x802cb0 → 0x802f80; clientInput.ts clientToggleHeld,
    // clientCancelAura; the toggles, 17 Dec 2026, tests/engine-toggles.test.ts): the stances, Ice Block 45438, the aspects 61847, 34074 and
    // 5118, Ghost Wolf 2645, Stealth 1784 (ActiveIconID 30); Vanish 26889 (30 as well) applies no aura of its own id, so its press always
    // casts. Auto Shot 75 (122) is the auto-repeat spell, whose press toggles another way (0x80da80's 0xd397d0 branch, not built). Only
    // these known ones: a new one is checked against 0x802cb0's cases before it joins.
    if (!STANCE_SPELLS.has(id)) assert.equal(info.cast.activeIcon ?? 0, id === 26889 || id === 1784 ? 30 : [75, 61847, 34074, 5118, 45438, 2645].includes(id) ? 122 : 0, `${spec} ${id}: ActiveIconID`);
    assert.ok(![95, 96, 97].some((f) => u(f) === 78), `${spec} ${id}: a MOUNTED aura`);
  }
});

// S6c2 Task 2: SPELL_ATTR5_IMPLIED_TARGETING (AttributesEx5 0x800), Wow.exe 0x7ffc40 (S6c2 Task 1, clientInput.ts's head). Righteous
// Defense 31789 carries it; the paladin's lab with Valdris at (8, 4) and the dummy attacking him.
const RIGHTEOUS_DEFENSE = 31789, SACRED_SHIELD = 53601, HAND_OF_RECKONING = 62124;

test("Righteous Defense's mask is 0x100 (A[0] 21), and clientMask takes its IMPLIED_TARGETING (Ex5 0x800) without throwing", () => {
  const rd = spellInfo(RIGHTEOUS_DEFENSE);
  assert.equal(rd.attributesEx[4]! & 0x800, 0x800);
  assert.equal(clientMask(rd), 0x100);
});

test("impliedTarget, 0x7ffc40 with an ally mask: an enemy gives way to its target if assisted (0x7ffc5a, 0x7ffcae); a friend stays; an enemy without a target is null", () => {
  const { world, pal, dummy, friend } = palLab(() => null, { friendAt: 8 });
  const rd = spellInfo(RIGHTEOUS_DEFENSE);
  assert.equal(impliedTarget(world, pal, rd, 0x100, dummy), friend);
  assert.equal(impliedTarget(world, pal, rd, 0x100, friend!), friend, "a unit the caster cannot attack stays (0x7ffd56)");
  assert.equal(impliedTarget(world, pal, rd, 0x100, pal), pal);
  dummy.target = pal.id;
  assert.equal(impliedTarget(world, pal, rd, 0x100, dummy), pal, "the boss's target himself: he assists himself");
  dummy.target = null;
  assert.equal(impliedTarget(world, pal, rd, 0x100, dummy), null, "no target (0x4d4db0 → 0, 0x7ffce5)");
});

test("impliedTarget with an enemy mask (0x80, none of 0x10c): a friend gives way to its target if attackable; an enemy stays (0x7ffced–0x7ffd56)", () => {
  const { world, pal, dummy, friend } = palLab(() => null, { friendAt: 8 });
  const hor = spellInfo(HAND_OF_RECKONING);
  friend!.target = dummy.id;
  assert.equal(impliedTarget(world, pal, hor, 0x80, friend!), dummy);
  friend!.target = pal.id;
  assert.equal(impliedTarget(world, pal, hor, 0x80, friend!), null, "a friend's friendly target: 0");
  assert.equal(impliedTarget(world, pal, hor, 0x80, dummy), dummy);
  assert.equal(impliedTarget(world, pal, spellInfo(SACRED_SHIELD), 0x200, dummy), dummy, "another mask: the unit");
});

test("the paladin's kit has no other flag the client's press refuses: clientMask over every kit spell does not throw", () => {
  for (const id of KITS["paladin:tank"]!) assert.doesNotThrow(() => clientMask(spellInfo(id)), String(id));
  const implied = KITS["paladin:tank"]!.filter((id) => (spellInfo(id).attributesEx[4]! & 0x800) !== 0);
  assert.deepEqual(implied, [RIGHTEOUS_DEFENSE]);
});
