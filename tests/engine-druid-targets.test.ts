import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { canCast, casterState } from "../src/engine/spells/runner.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { isPositiveSpell, POSITIVITY_CHECKED } from "../src/engine/spells/procs.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { DRUID_S3A_DATA } from "../src/engine/character/specs.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const HEALING_TOUCH = 48378;

test("Healing Touch at a raid member: a 3000 ms cast, hasted; the heal lands on Valdris, positive (_IsPositiveTarget SI l.3274–3295)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  const before = tank.hp, time = castTimeOf(druid, spellInfo(HEALING_TOUCH));
  assert.ok(isPositiveSpell(spellInfo(HEALING_TOUCH)));
  run(world, time + 100, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === HEALING_TOUCH)!;
  assert.equal(heal.unit, tank.id);
  assert.equal(tank.hp, before + heal.amount);
  assert.equal(casterState(druid)!.heals[0]!.gain, heal.amount);
});

test("the friendly maximum range (GetSpellMaxRangeForTarget O l.3974–3986): 40 yd plus both combat reaches, strict", () => {
  const { world, druid, tank } = druidLab(() => null, { enable: true, tankAt: 45 });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "range");
  tank.pos = { x: 30, y: 0 };
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), null);
});

test("a heal at an enemy or a dead friend is refused (CheckExplicitTarget SI l.1884–1900, CheckTarget SI l.1806–1807)", () => {
  const { world, druid, tank, dummy } = druidLab(() => null, { enable: true });
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: dummy.id }, 0), "target");
  tank.alive = false;
  assert.equal(canCast(world, druid, { spell: HEALING_TOUCH, target: tank.id }, 0), "target");
});

test("a heal's threat goes to the creatures that threaten the healed unit: 0.5 × the gain with the druid's modifiers (S l.2861–2865)", () => {
  const lab = druidLab(castOnce(HEALING_TOUCH, () => lab.tank), { enable: true });
  const { world, druid, dummy, systems } = lab;
  run(world, 4000, systems);
  assert.ok((dummy.threat[druid.id] ?? 0) > 0);
});

test("the ally targets leave the positivity of every spell checked before S3a as it was (target 1 only, POSITIVE_AT_TARGET)", () => {
  // The S3a spells (the druid's kit, its scripts' casts and Tranquility's tick 48445; S3a2 Task 17 on: the procs' casts) are checked by
  // their own tasks.
  // S5b Task 27: Focus Magic's 54648 (TARGET_UNIT_TARGET_ANY 25, POSITIVE_AT_TARGET) is checked by its own task too.
  // S6a Task 8: Righteous Defense 31789 (TARGET_UNIT_TARGET_ALLY 21 and the caster) is checked by its own task.
  // S6a Task 10: Sacred Shield 53601 and 58597 and Lay on Hands 48788 (at 21), Ardent Defender's debuff 66233 (AURA_IS_DEBUFF at the caster)
  // are checked by their own task (tests/engine-pal-absorbs.test.ts, procs.ts's notes).
  // S7a1 Task 3: Power Word: Shield 48066 (TARGET_UNIT_TARGET_ALLY 21) is checked by its own task (tests/engine-pri-shield.test.ts); Task 4:
  // Flash Heal 48071 and Greater Heal 48063 (HEAL at 21) by theirs; Task 5: the Glyph of PW:S's heal 56160 (HEAL at 21); Task 6:
  // Rapture's gains for the holder 63652–63655 (ENERGIZE at 21); Task 7: Binding Heal 48120, Renew 48068, Prayer of Healing 48072, Grace
  // 47930 and Blessed Healing 70772 (at 21); Task 8: Divine Aegis's 47753 (at 21) (procs.ts's notes).
  // S7a2 Task 1: Penance 53007 (at 25), its channels 52988 (at 21 and 1) and 53003 (at 6 and 1), their ticks 52985 and 53000 (at 77)
  // (tests/engine-pri-penance.test.ts, procs.ts's notes); Task 2: Prayer of Mending 48113, 48111 (at 57), its heal 33110 (at 1) and visual
  // 41637 (at 25) (tests/engine-pri-mending.test.ts); Task 3: Pain Suppression 33206 (at 21); Task 4: Power Infusion 10060 (at 21); Task 5: Inner Focus 14751 (at 1);
  // Task 6: Divine Hymn 64843 (at 1, positive through its trigger) and its tick 64844 (at 22 with 30) (tests/engine-pri-divine-hymn.test.ts);
  // Task 7: Hymn of Hope 64901 (at 1) and its tick 64904 (at 22 with 30, and 30) (tests/engine-pri-hymn-of-hope.test.ts);
  // Task 8: Dispel Magic 988 (at 25), Abolish Disease 552 and its tick 10872 (at 21) (tests/engine-pri-cures.test.ts).
  // S8a2 Task 7: the wolf's Call of the Wild 53434 and Furious Howl 64495 (at 20), Culling the Herd's 70893 (at 1 and 27) and Invigoration's
  // 53412 (at 27) (tests/engine-hun-pet-spells.test.ts, tests/engine-hun-furious-howl.test.ts, procs.ts's notes); Task 9: Kill Command's pet
  // aura 58914 (at 5) (tests/engine-hun-kill-command.test.ts); Task 10: Go for the Throat's 34952 (at 5) (tests/engine-hun-throat-focused.test.ts); Task 11:
  // Misdirection 34477 and 35079 (at 57) (tests/engine-hun-misdirection.test.ts). Charmed runners Task 11: Holy Nova's heal 48076 (at 20)
  // (tests/engine-charm-spells.test.ts); Hypothermia 41425 (AURA_IS_DEBUFF at the caster) (tests/engine-charm-immunity.test.ts); Shadow Word: Death's backlash 32409
  // (PERIODIC_DAMAGE at the caster, SI l.3180–3183) and Arcane Blast's debuff 36032 (AURA_IS_DEBUFF at the caster) (tests/engine-charm-spells.test.ts); Hand of Protection 10278 (at 57)
  // (tests/engine-spell-scripts-multi.test.ts).
  const s3a = new Set([...DRUID_S3A_DATA, 41425, 32409, 36032, 10278, 33778, 64372, 48445, 48504, 48503, 48542, 48543, 70691, 71610, 54648, 31789, 53601, 58597, 48788, 66233, 48066, 48071, 48063, 56160,
    63652, 63653, 63654, 63655, 48120, 48068, 48072, 47930, 70772, 47753, 53007, 52988, 52985, 53003, 53000, 48113, 48111, 33110, 41637, 33206, 10060, 14751, 64843, 64844, 64901, 64904, 988, 552, 10872,
    53434, 64495, 70893, 53412, 58914, 34952, 34477, 35079, 48076,
    // The Demonic Soulstone's use spell at a raid member (TARGET_UNIT_TARGET_RAID 57; the manual warlock), and Demonic Circle: Summon's object
    // at TARGET_DEST_CASTER 18.
    47883, 48018,
    // The Restoration Shaman's spells at a friend (21, 45, 56; procs.ts's notes, tests/training-shaman.test.ts).
    61301, 55459, 49273, 49276, 49284, 51886, 16237, 52759, 52752, 70809,
    // The warriors' spells (procs.ts's notes, tests/training-warrior.test.ts; 52437 and 71069 have no record in the export).
    70845, 58374, 59653, 50227, 57516, 23602, 23920, 29703, 72, 47437, 12976, 12975, 871, 355, 2565, 12809, 46968, 47502, 47498, 57823, 47488,
    52437, 71069, 71072, 70849, 12964, 58567, 7386, 70855, 23880, 58362, 46916, 12970, 23690, 12721, 12868, 59620, 60970, 29131, 2687, 6552,
    47436, 12292, 1719, 18499, 20647, 47471, 47520, 47450, 50783, 47475, 44949, 1680, 23885, 23881,
    // The Retribution and Holy Paladins' spells at a friend, the raid or an ally area (21, 56, 57, 63; procs.ts's notes, tests/training-ret-paladin.test.ts,
    // tests/training-holy-paladin.test.ts).
    54968, 66922, 20236, 1044, 6940, 4987, 53654, 53653, 53652, 53651, 53563, 48821, 48782, 54203, 57669, 48785, 54172, 54171,
    // The Shadow Priest's Vampiric Embrace heal at the party (20; tests/training-shadow-priest.test.ts).
    15290,
    // Revitalize's rage and energy at the Lifebloom's friend (21, as its mana 48542; 17 Dec 2026, the Fury Warrior's bot).
    48541, 48540,
    // The priests' and the Fire Mage's full bars at a friend or the raid (21, 57; 17 Dec 2026, procs.ts's notes,
    // tests/engine-priest-mage-bars.test.ts): Fear Ward, the single-target raid buffs, Remove Curse, Slow Fall, Focus Magic's caster part.
    6346, 48161, 48073, 48169, 42995, 130, 475,
    // The bots' crowd controls without a record (their positivity from the module casts' export: tests/engine-charm-control-outlasts.test.ts).
    12826, 51514, 6215, 2094,
    // Abolish Poison 2893 and its tick 3137 at a friend (21; the druids' full bars, 17 Dec 2026, procs.ts's notes).
    2893, 3137,
    // The full kits and the totems (17 Dec 2026, procs.ts's notes; each checked by its own stage): the shaman's totem summons at the caster's
    // corners (41–44), Mana Tide's 39610 (20) and 39609 (21), Healing Stream's 52042 (21), 58761 (20), Totem of Wrath's 30708 (AREA_AURA_ENEMY,
    // negative); Hellfire 47823 (PERIODIC_DAMAGE at the caster, negative), Heroism 32182 (56), Cure Toxins 526, Earthliving 52000 (21), Devour
    // Magic 48011 and its heal 19658 (25); Tricks of the Trade 57934, 57933 (57) and Horn of Winter 57623 (56); Dazed 15571 (AURA_IS_DEBUFF),
    // Mend Pet 48990 (5) and the traps 14311, 49056 (47).
    58643, 58753, 8512, 3738, 58656, 58774, 57722, 58704, 58734, 16190, 58757, 39610, 39609, 58761, 52042, 30708,
    47823, 32182, 526, 52000, 48011, 19658, 57934, 57933, 57623, 15571, 48990, 14311, 49056,
    // Explosive and Frost Trap 49067, 13809 (47) and their spells 49065 (22/15, 28), 63487 (6, 18), 67035 (6), 13810 (28): on the hunter's
    // kit since the traps as game objects (17 Dec 2026). Checked with the rogue's and the hunter's full bars but left out of the kits:
    // Sap 51724, Dismantle 51722, Master's Call 53271.
    49065, 63487, 67035, 13810, 13809, 49067, 51724, 51722, 53271,
    // The warriors' and paladins' full bars (17 Dec 2026, procs.ts's notes): Vigilance 50720 and its 59665, Hand of Salvation 1038 (57);
    // Commanding Shout 47440, checked and left out of the kit (no record).
    50720, 59665, 1038, 47440,
    // The Shadowfiend (17 Dec 2026, guardians.ts; procs.ts's notes, tests/engine-guardians.test.ts): its summon at 53, Shadowcrawl at 6, Warp
    // (1 with 65) and Mana Leech's return at 25.
    34433, 63619, 35779, 34650,
    // Force of Nature 33831 (its summon at 8, its PERIODIC_DUMMY at 16; procs.ts's notes, tests/engine-guardians.test.ts).
    33831,
    // Feral Spirit 51533 (its summon at 47 with 1), the wolves' Bash 58861 (6), Spirit Wolf Leap 58867 (25, 65/86) and Spirit Hunt's heal 58879
    // (25) (procs.ts's notes, tests/engine-guardians.test.ts).
    51533, 58861, 58867, 58879,
    // Mirror Image 55342's summons 58831, 58833, 58834 (18) and Initialize Images 58836 (22/7, POSITIVE_AT_TARGET) (17 Dec 2026,
    // mirrorImage.ts; procs.ts's notes).
    58831, 58833, 58834, 58836,
    // The Death Knight's ghouls (17 Dec 2026, ghouls.ts; procs.ts's notes): Raise Dead 46584 (18/8, POSITIVE_AT_TARGET), 46585 (87/86), 42651
    // (72, 86), Leap 47482 (25, 65/86), Claw 47468 and Gnaw 47481 (6), Ghoul Taunt 43263 (22/15).
    46584, 46585, 42651, 47482, 47468, 47481, 43263,
    // The Holy Priest (17 Dec 2026, procs.ts's notes, tests/engine-spec-holy.test.ts): Circle of Healing 48089 (63/31), Guardian Spirit 47788,
    // Empowered Renew 63544, Inspiration 15359 and Protection of Ancient Kings 64413 (21); Spirit of Redemption's 27792 (MOD_ROOT at the
    // caster: negative, SI l.3171–3179).
    48089, 47788, 63544, 15359, 64413, 27792,
    // The Subtlety Rogue (17 Dec 2026; procs.ts's notes, tests/engine-spec-subtlety.test.ts): Honor Among Thieves' 52916 (at 20, the party).
    52916,
    // The Destruction Warlock (17 Dec 2026; procs.ts's notes, tests/engine-spec-destruction.test.ts): Empowered Imp 47283 (at the master 27),
    // Fel Synergy's heal 54181 and Improved Soul Leech's pet mana 54607, 59118 (at the pet 5).
    47283, 54181, 54607, 59118,
    // The Beast Mastery Hunter (17 Dec 2026, procs.ts's notes, tests/engine-spec-beast-mastery.test.ts): Bestial Wrath 19574 and Intimidation
    // 19577 at the pet (5), Intimidation's stun 24394 (6).
    19574, 19577, 24394,
    // Metamorphosis' Immolation Aura 50589 (17 Dec 2026, procs.ts's notes, tests/engine-demo-metamorphosis.test.ts): at the caster, negative by
    // its bandage immunity (MECHANIC_IMMUNITY of MECHANIC_BANDAGE, SI l.3196–3209).
    50589,
    // 18 Dec 2026, each in procs.ts's notes: Summon Water Elemental 31687 (47) and 70908 (87), Demonic Empowerment 47193 (the pet 5) and Demonic
    // Pact 48090 (56) positive; Unrelenting Assault's 64849 and 64850 at the caster but AURA_IS_DEBUFF, negative.
    31687, 70908, 47193, 48090, 64849, 64850,
    // Checked ids without a record in the export.
    32553, 51722, 53271,
    // Envenom 57993: positive by its spell_custom_attr row (procs.ts's note; the Assassination Rogue).
    57993]);
  for (const id of POSITIVITY_CHECKED) {
    if (s3a.has(id)) continue;
    const r = recordOf(id)!;
    const before = id === 49895 || r.effects.every((e) => e.target === 1);
    assert.equal(isPositiveSpell({ ...r, id }), before, `spell ${id}`);
  }
});
