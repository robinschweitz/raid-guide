// The human's action bar as data (stage S2c2 Tasks 4–5, docs/superpowers/plans/2026-11-24-blood-dk-s2c2.md; one bar per spec since
// S3c2 Task 4, docs/superpowers/plans/2026-11-30-resto-druid-s3c2.md): its spells in their order, the keys of its first row, a button's
// look from the caster's view (spells/view.ts casterView, the same view the bots decide over) at the target the press would take, and
// the client's error text for a refused press. Pure: the HUD (Hud.ts) draws it, the tests read it.

import { casterState } from "../engine/spells/state.ts";
import type { Unit, World } from "../engine/types.ts";
import { casterView, type CasterPart, type CasterView, type ViewRefusal } from "../engine/spells/view.ts";
import type { CastRefusal } from "../engine/spells/castable.ts";
import { clientCastTarget, clientRangeRefusal, clientToggleHeld, type ClientRefusal } from "../engine/clientInput.ts";
import { carriedItem, petDataOf, providerDebuffSpells, spellInfo, type SpellInfo } from "../engine/spells/data.ts";
import { spellScriptsOf } from "../engine/spells/scriptCalls.ts";
import { spellsNamed } from "../engine/names.ts";
import type { BossModule } from "../engine/boss.ts";
import { hintSpells } from "./adviceWords.ts";
import { KITS, RAID_CARRY, SPECS } from "../engine/character/specs.ts";
import { REINCARNATION, SELF_RES } from "../engine/spells/scripts/casts.ts";
import { castItemOf, isPotionSpell, itemCount } from "../engine/spells/items.ts";
import { FISH_FEAST, FLASK, potionsOf } from "../engine/character/consumables.ts";
import { petOf } from "../engine/pet.ts";
import { petSpellsOf } from "../engine/petAI.ts";

/**
 * An aura the raid frames show for a spec (S7c2): the human's own, or any caster's with `anyCaster` (Weakened Soul: another priest's
 * blocks her shield too, SI l.1860–1861). Without a `raid` list the frames show the human's own HoTs (S3c2, raidFrames.ts ownHots).
 */
export interface RaidAura { spell: number; anyCaster?: true }

/**
 * A human spec's bar: its spells (the first BAR_KEYS.length on the keys, the rest clicked), the auras its frames show, and (S7c2) the
 * auras its raid frames show, in their order (raidFrames.ts raidAuras).
 */
/** `pet`: the bar's spells the pet casts (the pet bar's buttons, CMSG_PET_ACTION: petAI.ts petAction), among `spells`. */
/**
 * `attack`: the bar's first button is Attack 6603 (its name and icon the locale's Spell.dbc), which starts the white swing at the selection
 * (Lua StartAttack 0x523090, clientInput.ts clientAttack) instead of a cast; lit while the player attacks. The action button's own toggle
 * (UseAction on 6603 stopping an attack) is not traced: a press while attacking does nothing (clientAttack sends nothing then).
 */
export interface ActionBar { spells: readonly number[]; auras: readonly number[]; raid?: readonly RaidAura[]; pet?: readonly number[]; attack?: true }
/** Attack (Spell.dbc 6603), the white swing's button. */
export const ATTACK_BUTTON = 6603;

/**
 * The bars by KITS key (specs.ts).
 *
 * The Blood Death Knight's (S2c2; the kit, KITS["deathknight:tank"], and the presences): the first row on keys, the second clicked.
 * - The first row (ACTIONBUTTON1–12) holds the guide's spells (server/rotations/blood-dk.json, S2c1 Task 9) and, in Empower
 *   Rune Weapon's place, Dark Command (Fable, 24 Nov 2026): Rune Strike, Icy Touch, Plague Strike, Pestilence, Death Strike,
 *   Heart Strike, Rune Tap, Blood Boil, Death and Decay, Blood Tap, Dark Command, Mind Freeze.
 * - The second row, clicks only until the owner binds them: Empower Rune Weapon, Vampiric Blood, Icebound Fortitude, Blood Strike
 *   (an `off` entry of the rotation: the guides' blood-rune spender, which the owner may switch to) and Death Coil.
 * - After them (17 Dec 2026, the full bar): Strangulate, Lichborne and the three presences (stance.ts setStance; the held one lit).
 * Frost Presence 48263 is the sheet's self buff, not a kit spell (runner.ts "Not in S2"); its button swaps back to it. Its auras: the diseases Blood Plague 55078
 * and Frost Fever 55095, Blade Barrier 64859. Rune Strike's window 56817 is not one: the client's Spell.dbc has no row for it (a
 * server-only spell, data.ts isServerOnlySpell), so the client never shows it as an aura; it shows only as Rune Strike's button
 * becoming usable (buttonState).
 *
 * The Restoration Druid's (S3c2; our layout after the rotation's priority [Owner]): the kit's twelve spells in the order of their
 * first entry in server/rotations/resto-druid.json (read 30 Nov 2026), all on the keyed row. Fixed data: a later change of the
 * rotation does not move the keys. The full bar's spells (17 Dec 2026) are clicked on the second row, Tree of Life first (its press
 * takes her to caster form, a second press back into the tree).
 *
 * | Key | Spell | First entry |
 * | --- | --- | --- |
 * | 1 | Healing Touch 48378 | healing-touch-swiftness |
 * | 2 | Remove Curse 2782 | remove-curse |
 * | 3 | Swiftmend 18562 | swiftmend |
 * | 4 | Nature's Swiftness 17116 | natures-swiftness |
 * | 5 | Innervate 29166 | innervate |
 * | 6 | Barkskin 22812 | barkskin |
 * | 7 | Rejuvenation 48441 | rejuvenation-main-tank |
 * | 8 | Wild Growth 53251 | wild-growth-raid |
 * | 9 | Regrowth 48443 | regrowth-raid |
 * | 0 | Lifebloom 48451 | lifebloom-clearcasting |
 * | - | Nourish 50464 | nourish-raid |
 * | = | Tranquility 48447 | tranquility (an `off` entry) |
 *
 * Its auras, each the buff the client shows and a row of the client's Spell.dbc (checked 1 Dec 2026: characters.json, not
 * serverOnlySpells): Tree of Life 33891 (the sheet's self buff, specs.ts SPECS), Clearcasting 16870 (Omen of Clarity's proc,
 * scripts/druid.ts), Living Seed 48504 (the seed on the healed member, scripts/druid.ts), Nature's Grace 16886 (the haste buff,
 * MOD_CASTING_SPEED_NOT_STACK; procs.ts).
 *
 * The Protection Paladin's (S6c2; our layout after the rotation's priority, as the druid's): the keyed row holds the entries of
 * server/rotations/prot-paladin.json in their order (read 6 Dec 2026), the judgement as Judgement of Wisdom (the playbook's default
 * choice; the key does not follow a playbook's other choice), without Lay on Hands, an emergency with an 11 min cooldown that leaves
 * the keyed row as Empower Rune Weapon left the DK's, and with Hand of Reckoning on `=`, as Fable put the DK's taunt on the keyed row
 * (24 Nov 2026; taken by analogy, ours). The second row is clicked. Fixed data, as the druid's.
 *
 * | Key | Spell | Entry |
 * | --- | --- | --- |
 * | 1 | Shield of Righteousness 61411 | shield-of-righteousness (a 6) |
 * | 2 | Hammer of the Righteous 53595 | hammer-of-the-righteous (a 6) |
 * | 3 | Holy Shield 48952 | holy-shield (a 9) |
 * | 4 | Sacred Shield 53601 | sacred-shield |
 * | 5 | Divine Plea 54428 | divine-plea |
 * | 6 | Consecration 48819 | consecration (a 9) |
 * | 7 | Hammer of Wrath 48806 | hammer-of-wrath |
 * | 8 | Judgement of Wisdom 53408 | judgement (a 9) |
 * | 9 | Avenger's Shield 48827 | avengers-shield (off) |
 * | 0 | Holy Wrath 48817 | holy-wrath (off) |
 * | - | Exorcism 48801 | exorcism (off) |
 * | = | Hand of Reckoning 62124 | the taunt (the tactics') |
 * | clicked | Lay on Hands 48788, Righteous Defense 31789, Divine Protection 498, Divine Sacrifice 64205, Judgement of Light 20271, Judgement of Justice 53407 | |
 * | clicked (the full kit, 17 Dec 2026) | Divine Shield 642, Hammer of Justice 10308, Avenging Wrath 31884, Hand of Protection 10278, Hand of Freedom 1044, Hand of Sacrifice 6940, Hand of Salvation 1038, Cleanse 4987, the seals of Righteousness 21084, Justice 20164, Light 20165 and Wisdom 20166, Turn Evil 10326 | |
 *
 * Its auras, each a row of the client's Spell.dbc (not serverOnlySpells): the player frame's Redoubt 20132, Sacred Shield's absorb
 * 58597, Seal of Vengeance 31801, Righteous Fury 25780 (both held on the sheet, specs.ts SPECS.self: unitFrames.ts shows them), and
 * Forbearance 25771; the target frame's Holy Vengeance 31803 and the judgements of Wisdom 20186, Light 20185 and Justice 20184. Holy
 * Shield 48952 and Divine Plea 54428 are bar spells, loaded anyway.
 *
 * The Discipline Priest's (S7c2; the S7 design's list, l.589–591, with Fable's change [Fable, 6 Dec 2026, Q2]: the rotation's two cures,
 * high-priority entries of server/rotations/disc-priest.json, go on keys 7 and 8, and Renew and Greater Heal, both `off` there, are
 * clicked; the other keys stay in the spec's order). Fixed data, as the druid's and the paladin's.
 *
 * | Key | Spell |
 * | --- | --- |
 * | 1 | Power Word: Shield 48066 |
 * | 2 | Penance 53007 |
 * | 3 | Prayer of Mending 48113 |
 * | 4 | Flash Heal 48071 |
 * | 5 | Binding Heal 48120 (no self-cast: EXCLUDE_CASTER, clientInput.ts S7c2 Task 1, Wow.exe 0x80bda9–0x80bdc8) |
 * | 6 | Prayer of Healing 48072 |
 * | 7 | Dispel Magic 988 |
 * | 8 | Abolish Disease 552 |
 * | 9 | Divine Hymn 64843 |
 * | 0 | Pain Suppression 33206 |
 * | - | Power Infusion 10060 |
 * | = | Inner Focus 14751 |
 * | clicked | Renew 48068, Greater Heal 48063, Hymn of Hope 64901, Desperate Prayer 48173, Inner Fire 48168; then her full bar's (17 Dec 2026, specs.ts KITS): Fear Ward 6346, Psychic Scream 10890, Fade 586, Holy Nova 48078, Smite 48123, Holy Fire 48135, Mind Blast 48127, Shadow Word: Pain 48125, Shadow Word: Death 48158, Devouring Plague 48300, Mind Sear 53023; Shadowfiend 34433 (17 Dec 2026, the guardians) |
 *
 * Its auras, each a row of the client's Spell.dbc (read 7 Dec 2026; not serverOnlySpells): Borrowed Time 59891 (the player frame), Weakened
 * Soul 6788, Prayer of Mending's aura 48111 (the bar's 48113 casts it), Grace 47930 and Divine Aegis 47753 (the raid frames). Power Word:
 * Shield, Renew, Pain Suppression, Power Infusion, Inner Focus and Inner Fire are bar spells, loaded anyway. Its raid list (raidFrames.ts
 * raidAuras): Power Word: Shield, Weakened Soul from any caster, Prayer of Mending, Renew, Grace, Divine Aegis, and her Pain Suppression
 * and Power Infusion [Fable, 6 Dec 2026, Q4].
 */
export const ACTION_BARS: Readonly<Record<string, ActionBar>> = {
  // + Demonic Circle: Summon (the circle's time). The Felhunter's Spell Lock 19647 is a clicked pet button [Fable, 10 Dec 2026], and so is
  // its Devour Magic 48011 (17 Dec 2026, the full kit: at the selection, friend or enemy, as the pet's own cast, petAI.ts petAction).
  // The full kits (17 Dec 2026, specs.ts KITS): the new spells come after each kit's starter, so the keyed row (the first 12) is unchanged
  // and the new ones are clicked; the shamans' frames show Heroism 32182 and Exhaustion 57723 too.
  "warlock:ranged": { spells: [...KITS["warlock:ranged"]!, 19647, 48011], auras: [17941, 63321, 64371, 48018], pet: [19647, 48011] },
  // The Destruction Warlock (17 Dec 2026): its kit, the rotation's spells on the keys (specs.ts KITS: the first 12), and the Imp's Firebolt 47964
  // as a clicked pet button, as the Felhunter's Spell Lock (it also autocasts, specs.ts PET_KINDS imp). Its auras: Backdraft 54277, Backlash 34936, Pyroclasm 63244, Empowered Imp 47283, the Glyph of Life Tap's 63321
  // and Demonic Circle: Summon 48018.
  // The Demonology Warlock (18 Dec 2026): the kit in its order (the guide's twelve on the keys); its frames show Molten Core 71165, Decimation
  // 63167, the Glyph of Life Tap's 63321, Demonic Pact 48090 and Demonic Circle: Summon 48018. No pet button: the Felguard's Cleave, Intercept and
  // Anguish autocast (specs.ts PET_KINDS felguard).
  "warlock:ranged:demonology": { spells: KITS["warlock:ranged:demonology"]!, auras: [71165, 63167, 63321, 48090, 48018] },
  "warlock:ranged:destruction": { spells: [...KITS["warlock:ranged:destruction"]!, 47964], auras: [54277, 34936, 63244, 47283, 63321, 48018], pet: [47964] },
  // The warriors' bars are Attack and the kit in its order (17 Dec 2026: the full kits; the rotation's spells on the keys, the rest clicked in
  // rows of twelve, Hud.ts). Their auras add Retaliation 20230, Enraged Regeneration 55694 and Berserker Rage 18499 (the tank's), Vigilance
  // 50720 on its holder is a raid frame's.
  "warrior:tank": { spells: [ATTACK_BUTTON, ...KITS["warrior:tank"]!], auras: [2565, 871, 12975, 47436, 47440, 2687, 23920, 50227, 20230, 55694, 18499], attack: true },
  // A warrior starts at 0 rage: his first swing comes from the Attack button (ActionBar.attack).
  "warrior:melee": { spells: [ATTACK_BUTTON, ...KITS["warrior:melee"]!], auras: [18499, 1719, 12292, 47436, 47440, 2687, 46916, 20230, 55694], attack: true },
  // The Arms Warrior (17 Dec 2026): Attack and the kit in its order (the rotation on the keys). Its frames: Taste for Blood 60503 and Sudden
  // Death 52437 (the procs the guide spends), Rend 47465 and Mortal Strike 47486 on the target, Sweeping Strikes 12328, Bladestorm 46924,
  // Recklessness 1719, Battle Shout 47436, Bloodrage 2687, Berserker Rage 18499, Retaliation 20230, Enraged Regeneration 55694, Trauma 46857 and
  // Blood Frenzy 30070 on the target.
  "warrior:melee:arms": { spells: [ATTACK_BUTTON, ...KITS["warrior:melee:arms"]!], auras: [60503, 52437, 47465, 47486, 12328, 46924, 1719, 47436, 47440, 2687, 18499, 20230, 55694, 46857, 30070], attack: true },
  // Beacon of Light, Sacred Shield, Seal of Wisdom, Divine Favor, Divine Illumination, Infusion of Light, Light's Grace, Divine Plea, Forbearance.
  // Shadowform, Vampiric Embrace, Dispersion, Fade, Power Word: Shield, Weakened Soul, Shadow Weaving, Mind Melt, Improved Spirit Tap, Inner Fire.
  // Its bar is the kit's order (17 Dec 2026): the twelve damage spells and defensives up to Psychic Scream on keys, then Fear Ward, Dispel
  // Magic, Abolish Disease and Inner Fire clicked.
  // Maelstrom Weapon, Stormstrike's debuff, Flurry, Shamanistic Rage, Lightning Shield, Flame Shock.
  "shaman:melee": { spells: [ATTACK_BUTTON, ...KITS["shaman:melee"]!], auras: [53817, 17364, 16280, 30823, 49281, 49233, 32182, 57723], attack: true },
  // Moonkin Form, Eclipse (Solar, Lunar), Nature's Grace, Owlkin Frenzy, Barkskin, Innervate.
  "druid:ranged": { spells: [...KITS["druid:ranged"]!, 24858], auras: [24858, 48517, 48518, 16886, 48391, 22812, 29166, 9634] },
  "druid:tank": { spells: [ATTACK_BUTTON, ...KITS["druid:tank"]!, 9634], auras: [768, 9634, 48564, 48568, 48560, 16857, 5229, 22842, 61336, 22812, 50334], attack: true },
  "druid:melee": { spells: [ATTACK_BUTTON, ...KITS["druid:melee"]!, 768], auras: [9634, 768, 52610, 50213, 50334, 16870, 48566, 48574, 49800], attack: true },
  "priest:ranged": { spells: KITS["priest:ranged"]!, auras: [15473, 15286, 47585, 586, 48066, 6788, 15258, 33405, 59000, 48168] },
  // + Seal of Light 20165, Avenging Wrath 31884, Divine Protection 498 (the full kit, 17 Dec 2026).
  // Its raid rows (18 Dec 2026, the HUD's auras): Beacon of Light, Sacred Shield and the absorb it holds (58597), and any caster's Forbearance
  // (Divine Shield, Hand of Protection and Lay on Hands are refused under it).
  "paladin:healer": { spells: KITS["paladin:healer"]!, auras: [53563, 53601, 20166, 20216, 31842, 54149, 31834, 54428, 25771, 20165, 31884, 498],
    raid: [{ spell: 53563 }, { spell: 53601 }, { spell: 58597 }, { spell: 25771, anyCaster: true }] },
  // Seal of Vengeance and its stacks, The Art of War, Avenging Wrath, Divine Plea, Forbearance, Sacred Shield, Righteous Vengeance; the other
  // seals (Righteousness 21084, Justice 20164, Light 20165, Wisdom 20166) and Divine Protection 498 (the full kit, 17 Dec 2026).
  "paladin:melee": { spells: [ATTACK_BUTTON, ...KITS["paladin:melee"]!], auras: [31801, 20375, 31803, 59578, 31884, 54428, 25771, 53601, 61840, 21084, 20164, 20165, 20166, 498], attack: true },
  // + Killing Spree 51690 and its 61851, Tricks of the Trade 57934 and its 59628 (17 Dec 2026).
  "rogue:melee": { spells: [ATTACK_BUTTON, ...KITS["rogue:melee"]!], auras: [6774, 13750, 13877, 26669, 31224, 11305, 48659, 51690, 61851, 57934, 59628, 1784, 26888], attack: true },
  // The Subtlety Rogue (17 Dec 2026): Attack and the kit; its auras: Slice and Dice, Shadow Dance 51713, Shadowstep's 36563, Master of
  // Subtlety's 31665, Premeditation 14183, Hemorrhage's debuff 48660, Evasion, Cloak of Shadows, Sprint, Feint, Tricks of the Trade and its
  // 59628, Stealth and Vanish's 26888, Cheating Death 45182.
  "rogue:melee:subtlety": { spells: [ATTACK_BUTTON, ...KITS["rogue:melee:subtlety"]!], auras: [6774, 51713, 36563, 31665, 14183, 48660, 26669, 31224, 11305, 48659, 57934, 59628, 1784, 26888, 45182], attack: true },
  // The Assassination Rogue (17 Dec 2026): Attack and the kit in its order (the guide's rotation and cooldowns on the keys). Her frames show
  // Slice and Dice, Envenom's buff 57993, Hunger for Blood's 63848, Cold Blood 14177, Overkill 58427, the defensives, Tricks of the Trade and
  // its 59628, Stealth and Vanish's 26888.
  "rogue:melee:assassination": { spells: [ATTACK_BUTTON, ...KITS["rogue:melee:assassination"]!], auras: [6774, 57993, 63848, 14177, 58427, 26669, 31224, 11305, 48659, 57934, 59628, 1784, 26888], attack: true },
  // Its raid rows (18 Dec 2026): Riptide and Earth Shield with its charges; her other HoTs (Earthliving) after them (raidFrames.ts raidAuras).
  "shaman:healer": { spells: KITS["shaman:healer"]!, auras: [61301, 49284, 55198, 16188, 57960, 32182, 57723], raid: [{ spell: 61301 }, { spell: 49284 }] },
  "shaman:ranged": { spells: KITS["shaman:ranged"]!, auras: [49233, 16246, 16166, 57960, 49281, 32182, 57723] }, // Flame Shock, Clearcasting, Elemental Mastery, the shields.
  "deathknight:melee": {
    // Horn of Winter 57623 (17 Dec 2026) the thirteenth button, clicked: its buff reaches the raid through the cast lists (raidBuffs.ts).
    // The full bar's spells (17 Dec 2026, specs.ts KITS) clicked on the second row: Death Strike, Death Coil, Blood Boil, Dark Command,
    // Icebound Fortitude, Strangulate, and the presences Frost and Unholy (stance.ts; Blood is the sheet's own, lit while held).
    // The ghouls (17 Dec 2026, specs.ts KITS): Army of the Dead 42650 and Raise Dead 46584 clicked last (wowtbc.gg's Frost guide: Army before
    // the pull, Raise Dead among the cooldowns; Wowhead's pages could not be read).
    spells: [49909, 49921, 51425, 49930, 55268, 51411, 50842, 49938, 51271, 45529, 47568, 47528, 57623, 49924, 49895, 49941, 56222, 48792, 47476, 48266, 48263, 48265, 42650, 46584, 48707, 45524],
    auras: [55095, 55078, 51124, 59052, 48266, 48263, 48265],
  },
  // The Unholy Death Knight (18 Dec 2026): the kit in its order (specs.ts KITS: diseases, Scourge Strike, Blood Strike, Death Coil, Death and
  // Decay, the cooldowns, then the clicked rest), Blood Presence, and the pet ghoul's Gnaw, Leap and Huddle (Master of Ghouls; petAI.ts, Claw
  // its autocast). The frames show the diseases, Desolation 66803, Bone Shield 49222 and the presences.
  "deathknight:melee:unholy": {
    spells: [...KITS["deathknight:melee:unholy"]!, 48266, 47481, 47482, 47484],
    auras: [55095, 55078, 66803, 49222, 48266, 48263, 48265],
    pet: [47481, 47482, 47484],
  },
  "hunter:hunter": {
    // 17 Dec 2026, the full bar (specs.ts KITS): + Wing Clip, Concussive Shot, Distracting Shot, Tranquilizing Shot, Mend Pet, Aspect of the
    // Cheetah, Freezing Trap, Immolation Trap, clicked after the keys. The frames show the aspects and Rapid Fire. + Explosive Trap and Frost
    // Trap beside the other traps (17 Dec 2026; Wowhead's Marksmanship guide, specs.ts KITS: Explosive Trap in its "Marksmanship DPS AOE
    // Rotation", Frost Trap among its crowd control); cast at the hunter's feet like Freezing Trap (TARGET_DEST_CASTER_FRONT 47, no cursor).
    spells: [75, 49001, 53209, 49050, 49052, 49045, 49048, 61006, 53338, 34490, 3045, 34026, 23989, 34477, 58434, 781, 5384, 19263, 3034, 3043, 61847, 34074, 19884,
      2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809],
    auras: [61847, 34074, 5118, 3045],
  },
  "hunter:hunter:survival": {
    // The Survival Hunter (17 Dec 2026, specs.ts KITS): the guide's priority on the keys (Explosive Shot, Black Arrow, Serpent Sting, Aimed
    // Shot, Steady Shot, Kill Shot), then Hunter's Mark, Kill Command, Rapid Fire, Misdirection, Multi-Shot and Volley; the rest clicked, as
    // the Marksmanship bar. The frames show the aspects, Rapid Fire, Lock and Load 56453 and Sniper Training's buff 64420.
    spells: [75, 60053, 63672, 49001, 49050, 49052, 61006, 53338, 34026, 3045, 34477, 49048, 58434, 781, 5384, 19263, 3034, 3043, 61847, 34074,
      19884, 2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809, 49012],
    auras: [61847, 34074, 5118, 3045, 56453, 64420],
  },
  "hunter:hunter:beast-mastery": {
    // The Beast Mastery Hunter (17 Dec 2026, specs.ts KITS): the rotation's order on the keys (server/rotations/beast-mastery-hunter.json):
    // Auto Shot, Steady Shot, Arcane Shot, Kill Command, Serpent Sting, Kill Shot, Bestial Wrath, Rapid Fire, Hunter's Mark, Misdirection,
    // Multi-Shot, Volley; the rest clicked as the Marksmanship bar's (the aspects, Track Undead, Intimidation, the defensives, the stings, the
    // utility shots, Mend Pet, the traps). The frames show the aspects, Rapid Fire and The Beast Within 34471.
    spells: [75, 49052, 49045, 34026, 49001, 61006, 19574, 3045, 53338, 34477, 49048, 58434, 61847, 34074, 19884, 19577, 781, 5384, 19263, 3034, 3043,
      2974, 5116, 20736, 19801, 48990, 5118, 14311, 49056, 49067, 13809],
    auras: [61847, 34074, 5118, 3045, 34471],
  },
  "mage:ranged": {
    // Living Bomb's explosion (55362) is triggered, not a button. The full bar (17 Dec 2026, specs.ts KITS): the first six as before, then
    // the cooldowns and interrupts on keys (Combustion, Frostfire Bolt, Flamestrike, Counterspell, Ice Block, Remove Curse); the situational
    // rest clicked (Frost Nova, Cone of Cold, Arcane Explosion, Fire Ward, Frost Ward, Ice Lance, Frostbolt, Arcane Missiles,
    // Arcane Blast; 17 Dec 2026, the crowd control stage: Polymorph 12826; the guardians: Mirror Image 55342, then Blizzard 42940, clicked last). Its new auras, client spells (not serverOnlySpells): Combustion's stacks 28682, Frostfire Bolt's Permafrost 68391.
    spells: [42833, 55360, 42891, 42859, 42873, 12051, 11129, 47610, 42926, 2139, 45438, 475,
      42917, 42931, 42921, 43010, 43012, 42914, 42842, 42846, 42897, 12826, 55342, 42940, 42987],
    auras: [48108, 22959, 12654, 12536, 70753, 43046, 28682, 68391],
  },
  // The Frost Mage (17 Dec 2026): the kit's order (specs.ts KITS: the guides' twelve on the keys, the rest clicked). Its auras: Fingers of
  // Frost's charges 74396, Brain Freeze's Fireball! 57761, Icy Veins 12472, Winter's Chill 12579 on the target, Ice Barrier 43039, Molten
  // Armor 43046, the T10 2P's Pushing the Limit 70753.
  "mage:ranged:frost": { spells: [...KITS["mage:ranged:frost"]!], auras: [74396, 57761, 12472, 12579, 43039, 43046, 70753] },
  "mage:ranged:arcane": {
    // The Arcane Mage (17 Dec 2026, specs.ts KITS): the guide's spells and cooldowns on the keys (Arcane Blast, Arcane Missiles, Arcane
    // Barrage, Arcane Power, Presence of Mind, Icy Veins, Evocation, the Mana Sapphire, Mirror Image, Counterspell, Ice Block, Remove Curse),
    // the Fire Mage's situational rest clicked (not Frostbolt and Cone of Cold: specs.ts KITS). Its frames show Arcane Blast's stacks 36032, Missile Barrage 44401, Clearcasting 12536, Arcane
    // Power, Presence of Mind, Icy Veins and Molten Armor.
    spells: [42897, 42846, 44781, 12042, 12043, 12472, 12051, 42987, 55342, 2139, 45438, 475,
      42921, 42873, 42926, 42917, 43010, 43012, 42914, 42833, 42859, 12826],
    auras: [36032, 44401, 12536, 12042, 12043, 12472, 43046],
  },
  "deathknight:tank": {
    // The full bar's spells (17 Dec 2026, specs.ts KITS) clicked after the S2c2 ones: Strangulate, Lichborne, and the presences (Frost is the
    // sheet's own, lit while held; stance.ts).
    // The ghouls (17 Dec 2026, specs.ts KITS): Army of the Dead 42650 and Raise Dead 46584 clicked last (wowtbc.gg's Blood tank guide).
    spells: [56815, 49909, 49921, 50842, 49924, 55262, 48982, 49941, 49938, 45529, 56222, 47528, 47568, 55233, 48792, 49930, 49895, 47476, 49039, 48263, 48266, 48265, 42650, 46584, 48707, 45524],
    auras: [55078, 55095, 64859, 49039, 48263, 48266, 48265],
  },
  "druid:healer": {
    // The full bar's spells (17 Dec 2026, specs.ts KITS) clicked on the second row: Tree of Life (lit while held; its press takes her to her
    // caster form, clientInput.ts), Dire Bear Form, Abolish Poison, Cyclone, Entangling Roots, Faerie Fire, Moonfire and Wrath; Hibernate
    // 18658 (the crowd control stage, 17 Dec 2026).
    spells: [48378, 2782, 18562, 17116, 29166, 22812, 48441, 53251, 48443, 48451, 50464, 48447, 33891, 9634, 2893, 33786, 53308, 770, 48463, 48461, 18658, 48477],
    auras: [33891, 16870, 48504, 16886, 9634, 2893],
  },
  "paladin:tank": {
    spells: [61411, 53595, 48952, 53601, 54428, 48819, 48806, 53408, 48827, 48817, 48801, 62124, 48788, 31789, 498, 64205, 20271, 53407,
      642, 10308, 31884, 10278, 1044, 6940, 1038, 4987, 21084, 20164, 20165, 20166, 10326],
    auras: [20132, 58597, 31801, 25780, 25771, 31803, 20186, 20185, 20184, 21084, 20164, 20165, 20166, 642, 31884, 498],
  },
  "priest:healer": {
    spells: [48066, 53007, 48113, 48071, 48120, 48072, 988, 552, 64843, 33206, 10060, 14751, 48068, 48063, 64901, 48173, 48168,
      6346, 10890, 586, 48078, 48123, 48135, 48127, 48125, 48158, 48300, 53023, 10955, 34433],
    auras: [59891, 6788, 48111, 47930, 47753],
    raid: [{ spell: 48066 }, { spell: 6788, anyCaster: true }, { spell: 48111 }, { spell: 48068 }, { spell: 47930 }, { spell: 47753 },
      { spell: 33206 }, { spell: 10060 }],
  },
  // The Holy Priest's (17 Dec 2026, KITS["priest:healer:holy"]): the keyed row in the order of the spells' first entry in
  // server/rotations/holy-priest.json (Guardian Spirit, Dispel Magic, Inner Focus, Divine Hymn, Power Word: Shield, Prayer of Mending, Circle
  // of Healing, Binding Heal, Flash Heal, Shadowfiend, Abolish Disease, Prayer of Healing), the rest clicked: Greater Heal, Renew, Hymn of
  // Hope, Inner Fire, then the class's utility and damage spells as on the Discipline Priest's bar. Its auras: Serendipity 63734, Surge of
  // Light 33151, Holy Concentration 63725, Weakened Soul 6788, Prayer of Mending's 48111, Guardian Spirit 47788, Inspiration 15359. Its raid
  // frames: its Renew, Prayer of Mending and Guardian Spirit, any priest's Weakened Soul, its shield, Inspiration.
  "priest:healer:holy": {
    spells: [47788, 988, 14751, 64843, 48066, 48113, 48089, 48120, 48071, 34433, 552, 48072, 48063, 48068, 64901, 48168,
      6346, 10890, 586, 48078, 48123, 48135, 48127, 48125, 48158, 48300, 53023, 10955],
    auras: [63734, 33151, 63725, 6788, 48111, 47788, 15359],
    raid: [{ spell: 48068 }, { spell: 48111 }, { spell: 47788 }, { spell: 6788, anyCaster: true }, { spell: 48066 }, { spell: 15359 }],
  },
};

/**
 * A spec's bar. A spec without one is an error naming it.
 */
export function barOf(spec: string): ActionBar {
  const bar = ACTION_BARS[spec];
  if (!bar) throw new Error(`the spec ${spec} has no action bar (actionBar.ts ACTION_BARS): its human HUD is not built`);
  const items = raidItemSpells(spec).filter((id) => !bar.spells.includes(id));
  return items.length ? { ...bar, spells: [...bar.spells, ...items] } : bar;
}

/**
 * The use spells of the items every player carries (specs.ts RAID_CARRY) and of its spec's potions (character/consumables.ts potionsOf, 20 Dec
 * 2026): after a spec's own spells on its bar (clicked).
 */
export const raidItemSpells = (spec: string): number[] => [...Object.keys(RAID_CARRY), ...Object.keys(potionsOf(spec))].flatMap((entry) => { const use = carriedItem(Number(entry)).use?.spell; return use === undefined ? [] : [use]; });

/**
 * The spells whose names and icons the training page loads from the locale's Spell.dbc (game text from game data, decision 9): the
 * human's bar's spells and the auras its frames show (none for a watcher, `spec` null), the boss's spells (names.ts spellsNamed,
 * which holds the start page's spells), and the raid's boss debuffs (S5a4: the provider table's, data.ts providerDebuffSpells), which
 * the boss and target frames show (Hud.ts shows an aura whose spell is loaded), and (combo trainer T1) the spells the hint line names
 * (adviceWords.ts hintSpells), what he can drive and click off in the fight (BossModule.drive, clickedOff), and (18 Dec 2026) the pet bar's spells of the spec's pet (petHudSpells).
 */
export function hudSpells(module: BossModule, spec: string | null): number[] {
  const bar = spec === null ? null : barOf(spec);
  // The review can name triggered kit spells that have no button (Living Bomb's explosion).
  // The self-resurrection spells, whose names the death dialog's button shows (Hud.ts: HasSoulstone 0x51acd0).
  return [...new Set([...(bar?.spells ?? []), ...(bar?.auras ?? []), ...(spec === null ? [] : [...KITS[spec]!, ...hintSpells(spec), ...petHudSpells(spec), ...(module.drive?.spells ?? []), ...(module.clickedOff ?? [])]), ...spellsNamed(module),
    ...providerDebuffSpells(), ...Object.values(FLASK), FISH_FEAST, ...Object.values(SELF_RES), REINCARNATION.spell])];
}

/**
 * The pet bar's spells of a spec's pet (specs.ts SPECS `pet`; training/petBar.ts petButtonsOf): its kind's spells that are not passive
 * (petAI.ts petSpellsOf). None for a spec without a pet.
 */
export function petHudSpells(spec: string): number[] {
  const kind = SPECS[spec]?.pet;
  return kind === undefined ? [] : petSpellsOf(petDataOf(kind));
}

/**
 * The first row's keys: the client's default bindings, `bind 1 ACTIONBUTTON1` … `bind 0 ACTIONBUTTON10`, `bind - ACTIONBUTTON11`,
 * `bind = ACTIONBUTTON12` (WTF\defaultbindings.wtf l.39–50 in the client's archives, the same in enGB and deDE; the binding names
 * are Interface\FrameXML\Bindings.xml l.132–215). As KeyboardEvent codes, and as the button shows them.
 */
export const BAR_KEYS: readonly { code: string; label: string }[] = [
  ...["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"].map((d) => ({ code: `Digit${d}`, label: d })),
  { code: "Minus", label: "-" }, { code: "Equal", label: "=" },
];

/** The button for a key code (1-based), or undefined. */
export const buttonOfKey = (code: string): number | undefined => {
  const i = BAR_KEYS.findIndex((k) => k.code === code);
  return i < 0 ? undefined : i + 1;
};

/** A button's look: its sweep (ms left of the running cooldown or GCD, and the sweep's whole), unusable, out of range, lit. */
/**
 * `count`: the number the button shows bottom right (FrameXML ActionButton.lua ActionButton_UpdateCount: a consumable action's
 * GetActionCount): its item's for an item's spell, its first reagent's for a spell with reagents (spells/items.ts); absent for neither.
 */
export interface ButtonState { left: number; total: number; unusable: boolean; far: boolean; lit: boolean; count?: number }

/** The refusals that dim a button: its cost not met (runes, runic power, mana, health), Rune Strike's window not open, or its item or reagent missing. */
const DIMS: ReadonlySet<ViewRefusal> = new Set(["runes", "runicPower", "rage", "energy", "combo", "power", "health", "aura", "items"]);

/**
 * A button's look from the view (pure). The sweep is the spell's own cooldown when one runs that ends after the GCD, else the
 * GCD of its StartRecoveryCategory; its whole is the spell's recovery (or the GCD's length), at least the ms left. `castable`
 * maps: runes, runicPower, power, health and aura dim it (aura: Rune Strike without 56817, so it brightens after a dodge or
 * parry); range marks it far. Lit is IsCurrentSpell (0x541500 → 0x806030, clientInput.ts): the spell waiting for the next swing.
 */
export function buttonState(view: CasterView, spell: number): ButtonState {
  const info = spellInfo(spell).cast;
  const cd = view.cooldowns[spell] ?? 0;
  const gcd = info.gcdCategory !== 0 ? view.gcd[info.gcdCategory] ?? 0 : 0;
  const own = cd > 0 && cd >= gcd;
  const left = own ? cd : gcd;
  const total = left <= 0 ? 0 : own ? Math.max(cd, info.recovery, info.categoryRecovery) : Math.max(gcd, info.gcd);
  const refusal = view.castable[spell];
  if (refusal === undefined) throw new Error(`spell ${spell}: the view was built without it; buttonState needs its castability`);
  // "cooldown" without one running: a potion drunk in this fight, usable again after it (items.ts potionHeld).
  return { left, total, unusable: refusal !== null && (DIMS.has(refusal) || (refusal === "cooldown" && cd <= 0 && isPotionSpell(spell))), far: refusal === "range", lit: view.nextMelee?.spell === spell };
}

/**
 * The GlobalStrings key the client shows (UI_ERROR_MESSAGE) for a server's refusal (SMSG_CAST_FAILED, the stream's castFailed),
 * by its SpellCastResult. S = Spells/Spell.cpp, SI = Spells/SpellInfo.cpp under .pb-build/src/server/game/.
 * - runes, runicPower, power: SPELL_FAILED_NO_POWER (CheckRuneCost S l.5658–5659, CheckPower S l.7486–7488), which the client
 *   words by the power type through its game message table (0xac8af0 rows 314–315, src/generated/game-messages.ts):
 *   ERR_OUT_OF_RUNES, ERR_OUT_OF_RUNIC_POWER, ERR_OUT_OF_RAGE, ERR_OUT_OF_ENERGY, ERR_OUT_OF_MANA.
 * - combo: SPELL_FAILED_NO_COMBO_POINTS (S l.7073–7090; the rogues, 11 Dec 2026).
 * - casting: SPELL_FAILED_SPELL_IN_PROGRESS (S l.3638–3642); dead: SPELL_FAILED_CASTER_DEAD (S l.5877–5878); cooldown and gcd:
 *   SPELL_FAILED_NOT_READY (S l.5901–5925); aura: SPELL_FAILED_CASTER_AURASTATE (S l.6003–6006); health: the same (CheckPower
 *   S l.7463–7468); range: SPELL_FAILED_OUT_OF_RANGE (S l.7401); tooClose: SPELL_FAILED_TOO_CLOSE (S l.7413–7421; S8a1 Task 5); moving:
 *   SPELL_FAILED_MOVING (S l.3695).
 * - shapeshift: SPELL_FAILED_NOT_SHAPESHIFT and SPELL_FAILED_ONLY_SHAPESHIFT (SI l.1477–1518), one refusal of ours; the line shows
 *   NOT_SHAPESHIFT (ONLY_SHAPESHIFT's text takes the form's name, `Must be in %s`: an open point while no kit spell is refused in a form).
 * - dispel: SPELL_FAILED_NOTHING_TO_DISPEL (S l.6326–6327).
 * - items: SPELL_FAILED_REAGENTS (S l.7643); its other results (ITEM_NOT_READY, TOO_MANY_OF_ITEM, ERR_ITEM_MAX_COUNT) come named
 *   (castable.ts RefusalDetail, spells/items.ts checkItems).
 * - target: SPELL_FAILED_BAD_TARGETS (SI l.1780–1811). Our "target" also holds a dead target, which the server words
 *   SPELL_FAILED_TARGETS_DEAD (SI l.1807): not told apart here (an open point).
 */
export const SERVER_ERROR: Readonly<Record<CastRefusal, string>> = {
  casting: "SPELL_FAILED_SPELL_IN_PROGRESS", dead: "SPELL_FAILED_CASTER_DEAD", cooldown: "SPELL_FAILED_NOT_READY", gcd: "SPELL_FAILED_NOT_READY",
  aura: "SPELL_FAILED_CASTER_AURASTATE", target: "SPELL_FAILED_BAD_TARGETS", items: "SPELL_FAILED_REAGENTS", range: "SPELL_FAILED_OUT_OF_RANGE", tooClose: "SPELL_FAILED_TOO_CLOSE",
  runes: "ERR_OUT_OF_RUNES", runicPower: "ERR_OUT_OF_RUNIC_POWER", rage: "ERR_OUT_OF_RAGE", energy: "ERR_OUT_OF_ENERGY", power: "ERR_OUT_OF_MANA", facing: "SPELL_FAILED_UNIT_NOT_INFRONT",
  combo: "SPELL_FAILED_NO_COMBO_POINTS",
  health: "SPELL_FAILED_CASTER_AURASTATE", moving: "SPELL_FAILED_MOVING", shapeshift: "SPELL_FAILED_NOT_SHAPESHIFT",
  dispel: "SPELL_FAILED_NOTHING_TO_DISPEL", behind: "SPELL_FAILED_NOT_BEHIND", sight: "SPELL_FAILED_LINE_OF_SIGHT",
};

/**
 * The GlobalStrings key for the server's refusal `reason` of `spell`. Since S7c2 the castFailed event's `result` comes first: the check
 * that refused names it where our word stands for several (castable.ts RefusalDetail: the exclude aura spells, a script's named or declared
 * result). Without one (S3c2 Task 4): SERVER_ERROR's, except "aura", which is CheckCast's
 * caster aura spell (S l.6003–6006: SPELL_FAILED_CASTER_AURASTATE) or CheckTarget's TargetAuraState (SI l.1850–1851:
 * SPELL_FAILED_TARGET_AURASTATE; castable.ts returns "aura" at the target test only for a spell with a TargetAuraState, auraStates[1],
 * Swiftmend's). The record says which; a spell with both CasterAuraSpell and a TargetAuraState throws, as the two cannot be told apart
 * [Fable, 30 Nov 2026, decision 3]. Mapped here, not split in castable.ts, because golden hashes the decision events with their reasons.
 * A script's CheckCast refusal says its own result where the script declares one (hooks.ts SpellScript.checkCastResults, S6c2 Task 4:
 * Lay on Hands' and Divine Protection's TARGET_AURASTATE); one whose record can refuse "aura" by itself too (a CasterAuraSpell or an
 * aura state, and since S7c2 an ExcludeCasterAuraSpell or an ExcludeTargetAuraSpell) throws, by the same rule. A spell whose record can
 * refuse "aura" at both the caster and the target throws as before.
 */
export function serverError(reason: CastRefusal, spell: number | SpellInfo, result?: string): string {
  if (result !== undefined) return result;
  const info = typeof spell === "number" ? spellInfo(spell) : spell;
  const casterAura = (info.cast.casterAuraSpell ?? 0) !== 0 || (info.cast.excludeCasterAuraSpell ?? 0) !== 0;
  const targetAura = (info.cast.auraStates?.[1] ?? 0) !== 0 || (info.cast.excludeTargetAuraSpell ?? 0) !== 0;
  // Every script of the spell (scriptCalls.ts spellScriptsOf): two that declare a result for one refusal word cannot be told apart.
  const declaring = spellScriptsOf(info).filter((s) => s.script.checkCastResults?.[reason] !== undefined);
  if (declaring.length > 1) throw new Error(`spell ${info.id}: "${reason}" declared by its scripts ${declaring.map((s) => s.name).join(", ")} cannot be told apart (serverError)`);
  const script = declaring[0]?.name;
  const declared = declaring[0]?.script.checkCastResults?.[reason];
  if (declared !== undefined) {
    if (reason === "aura" && (casterAura || targetAura || (info.cast.auraStates?.[0] ?? 0) !== 0)) {
      throw new Error(`spell ${info.id}: "aura" from its script ${script} and from its record cannot be told apart (serverError)`);
    }
    return declared;
  }
  if (reason !== "aura") return SERVER_ERROR[reason];
  if (casterAura && targetAura) throw new Error(`spell ${info.id}: "aura" from both a caster-side (CasterAuraSpell, ExcludeCasterAuraSpell) and a target-side (TargetAuraState, ExcludeTargetAuraSpell) record check cannot be told apart (serverError)`);
  return targetAura ? "SPELL_FAILED_TARGET_AURASTATE" : SERVER_ERROR.aura;
}

/**
 * The buttons' looks (buttonState), each spell read at the target its press would take (S3c2 Task 1 Step 5, clientInput.ts's head):
 * - far is IsActionInRange's (0x5a9d50 → 0x5a94c0 → 0x809610 without errors): the selection only, measured when 0x809610 can take
 *   it (clientRangeRefusal), never the self-cast unit; an ally spell with an enemy selected is not far;
 * - the rest is IsUsableAction's cache (0x5a9e20 → 0x80b5d0 at 0x5aa1f7, unit 0), whose target aura tests read the player under
 *   autoSelfCast (0x80b9d0–0x80ba1c): the view of the spell's press target (clientCastTarget, 0x80c790): the chosen unit, the player
 *   for a spell without a unit, and the selection for a press refused locally (its range included) or entering targeting mode, whose
 *   buttons the client draws usable and, unless the selection is out of range, not far.
 * One casterView per target; the views share the caster's part.
 */
export function buttonStates(world: World, me: Unit, bar: ActionBar, at: number): ButtonState[] {
  const shared: { part?: CasterPart } = {};
  const isAttack = (id: number) => bar.attack === true && id === ATTACK_BUTTON;
  const own = bar.spells.filter((id) => !bar.pet?.includes(id) && !isAttack(id));
  const ownStates = ownButtonStates(world, me, { ...bar, spells: own }, at, shared);
  // A pet button: the pet's own view at the owner's target (its cooldown, mana and range); without a living pet, unusable.
  const pet = petOf(world, me);
  return bar.spells.map((id) => {
    // Attack: lit while the player swings (IsCurrentAction of the auto attack), never dimmed.
    if (isAttack(id)) return { left: 0, total: 0, unusable: false, far: false, lit: casterState(me)?.melee.target != null };
    // A toggle whose aura the player holds is lit (clientInput.ts clientToggleHeld, 0x802cb0): a stance, Stealth, Ghost Wolf, Shadowform,
    // an aspect, Ice Block. GetActionTexture shows the spell's ActiveIconID then (0x5a97f0 at 0x5a995f); "lit" is our HUD's sign of it, and
    // its press cancels the aura (UseAction 0x80da80 → 0x802f80). The default UI's checked state (IsCurrentAction 0x5aad40 → 0x5aa240) is not
    // traced.
    if (!bar.pet?.includes(id)) { const state = ownStates[own.indexOf(id)]!; return clientToggleHeld(me, spellInfo(id)) ? { ...state, lit: true } : state; }
    if (!pet || !pet.alive || !pet.ai.caster) return { left: 0, total: 0, unusable: true, far: false, lit: false };
    const target = me.target ?? null;
    const state = buttonState(casterView(world, pet, target, at, [id]), id);
    const far = target !== null && clientRangeRefusal(world, pet, spellInfo(id), target) !== null;
    return { ...state, far };
  });
}

function ownButtonStates(world: World, me: Unit, bar: ActionBar, at: number, shared: { part?: CasterPart }): ButtonState[] {
  const targets = bar.spells.map((id) => {
    const spell = spellInfo(id);
    const far = clientRangeRefusal(world, me, spell, undefined) !== null;
    if (far) return { far, target: me.target };
    const choice = clientCastTarget(world, me, spell, undefined);
    const target = "send" in choice ? (choice.send === null ? me.id : choice.send < 0 ? null : choice.send) : me.target;
    return { far, target };
  });
  const views = new Map<number | null, CasterView>();
  for (const t of new Set(targets.map((t) => t.target))) {
    views.set(t, casterView(world, me, t, at, bar.spells.filter((_, i) => targets[i]!.target === t), { shared }));
  }
  return bar.spells.map((id, i) => {
    const counted = countedItem(id);
    return { ...buttonState(views.get(targets[i]!.target)!, id), far: targets[i]!.far, ...(counted !== null ? { count: itemCount(me, counted) } : {}) };
  });
}

/** The item a button counts (ButtonState.count): the spell's cast item, else its first reagent; null for neither. */
function countedItem(spell: number): number | null {
  return castItemOf(spell) ?? spellInfo(spell).cast.reagents?.[0]?.[0] ?? null;
}

/** The client's own refusals (clientInput.ts clientPress, through 0x808200) are shown by their SpellCastResult's GlobalStrings key. */
export const clientError = (refusal: ClientRefusal): string => refusal;

/** A GlobalStrings text by its key; a key the locale's GlobalStrings lacks is an error, never another language's text. */
export function errorText(strings: ReadonlyMap<string, string>, key: string): string {
  const text = strings.get(key);
  if (text === undefined) throw new Error(`GlobalStrings.lua has no ${key}`);
  return text;
}
