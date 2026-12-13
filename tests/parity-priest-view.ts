// The engine's view of the Discipline Priest's reference captures (stage S7b, docs/superpowers/plans/2026-12-07-disc-priest-s7b.md
// Task 12), after S6b's PalView (tests/parity-paladin-view.ts) and S3b's DruidView (tests/parity-druid-view.ts), with no 1 ms replay (as
// S6b): Paritypri's sheet from the buffs the log shows on her (enhancements false, as S0's parity; Inner Fire held, S7a2 Task 10), a
// unit per raid member with its group, its power type and the health, maximum and mana of the update values, the NPCs with the threat
// the server first listed, the auras of each moment (tools/parity-priest-folds.ts auraIntervals: stacks for an aura with StackAmount,
// charges for one with proc charges: the packet's one byte, SA l.211–213), and each packet's server time. The exact tests
// (tests/engine-pri-parity.test.ts) call the engine's own functions per logged event on the units as the view holds them then (S1b2's
// method: `rollsGiving` finds the rolls a logged value implies); ledgers replay what has a history (threat, mana, the absorbs held,
// Rapture's cooldown).
//
// The engine paths the tests call (Step 1, read 7 Dec 2026; src/engine/spells/ unless named):
// - heal.ts launchHeal (l.203: effectValue's roll, healingDone l.104, healingTaken l.150), critHeal (l.260), healBySpell (l.273),
//   healTick (l.296). healingTaken reads only the target's aura effects (mods.ts auraEffectsOf: MOD_HEALING_PCT 118, MOD_HOT_PCT 259,
//   MOD_HEALING_RECEIVED 283 of the caster (Grace), MOD_HEALING 115, SCHOOL_HEAL_ABSORB 301, Tenacity) and its hp and maxHp: no sheet
//   field of the target. So a member is a unit without a sheet (its talents are the bot's, not a premade's): its maximum health is
//   the log's, its auras the log's.
// - absorb.ts absorbDamage (l.90) and orderRank (l.27); scripts/priest.ts powerWordShieldAmount (l.51), the Divine Aegis script
//   (its cap, l.159), the PoM heal's launchTarget (l.226), divineHymnTargets (l.253), hymnOfHopeTargets (l.279);
// - specificMods.ts rapture (l.65: casterState(holder)?.powerType, l.89) and the glyph's 56160; procs.ts aura 225 (l.192, PoM's
//   jump through friendly.ts mostHpMissingInRaid l.72);
// - cast.ts preCastSpell (l.1324: Weakened Soul), castable.ts targetFits (l.265), damage.ts cooldownOf (l.384) and powerCostOf
//   (l.405); auras.ts the periodic timer (EXTRA_INITIAL_PERIOD l.25) and GetTotalTicks; threat.ts threatSpells (l.111) and cast.ts
//   forwardAssistThreat (l.1382); dispel.ts effectDispel (l.108); runner.ts regenerate (l.684).
//
// The draws from the priest's random stream (unitRng of the caster) per event kind, in order:
// - a direct heal (Flash Heal, Greater Heal, Binding Heal's two, Prayer of Healing's per member, Penance's 52985, Desperate Prayer, PoM's
//   33110, the glyph's 56160): the effect's roll (damage.ts effectValue l.81, for DieSides above 1), then the crit (cast.ts
//   launchDamage l.804, at chance 0 too), per target in target order;
// - PW:S: its effect's roll at the apply (effectValue) and in CheckCast's AURA_BOUNCED comparison (scripts/priest.ts l.100);
// - a HoT tick (Renew, Blessed Healing 70772, Divine Hymn's and Hymn of Hope's channel ticks): the crit (heal.ts l.302), then the procs;
// - every proc candidate that passes its checks: its chance (procs.ts l.307, the holder's stream), at 100 % too: Grace, Inspiration,
//   Divine Aegis's trigger, Borrowed Time, Renewed Hope, Focused Will, the T10 2P's 33 % Blessed Healing, Althor's Abacus' 30 % and
//   Purified Lunar Dust's 10 %;
// - Rapture: after its cooldown check, roll_chance_i of effect 1 (specificMods.ts l.88, range 0–99);
// - a dispel (Dispel Magic, Abolish Disease's 10872): the effect's value, then per removal the pick (dispel.ts l.115) and the
//   resist roll (l.119).
//
// The units (tools/parity-priest.ts setup) in the view's world with the dummy module as its boss (creatureOf reads boss modules only):
// the NPC 32854 and the Risen Reaver 28242 are the kinds S6b's view added (their combat data read in acore_world on 6 Dec 2026, there);
// the Heroic Training Dummy 31146 is the module's own unit (the view's own check uses it).

import { readFileSync, existsSync } from "node:fs";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { RAID_BUFFS, specOf } from "../src/engine/character/specs.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import type { Aura, Role, Unit, World } from "../src/engine/types.ts";
import type { CreatureCombat, UnitDef } from "../src/engine/boss.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { procOf, recordOf, POWER } from "../src/engine/spells/data.ts";
import { AURA as AT } from "../src/engine/spells/mods.ts";
import { casterState, type CasterState } from "../src/engine/spells/state.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { initMelee } from "../src/engine/spells/swing.ts";
import { heldMask, refreshHeld } from "../src/engine/character/held.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { AURA, LOGGED, MAGIC_DEBUFFS, SPELL, type PriFixture, type PriMember, type PriPacket } from "../tools/parity-priest.ts";
import { auraIntervals, type AuraInterval, type FoldPacket } from "../tools/parity-priest-folds.ts";

const path = (name: string) => new URL(`./fixtures/spells/${name}`, import.meta.url);
/** A capture, or undefined before its tool wrote it. */
export const load = (name: string): PriFixture | undefined => (existsSync(path(name)) ? JSON.parse(readFileSync(path(name), "utf8")) as PriFixture : undefined);

/** Paritypri's race: Human (1), like Stalorent (src/training/Looks.ts). */
export const PRI_RACE = 1;
/**
 * One server update plus the run's measured jitter (S2b's tolerance), plus the spread of one world tick's own packets (TICK_SPREAD).
 * The tick handles the sessions first (an instant's go is sent from its cast packet's handler) and updates the map's units after
 * (their aura updates are sent then), so packets of one tick arrive apart by the tick's work: in the shields capture (6 Dec 2026)
 * PW:S's go, Borrowed Time on her 8 ms later and the shield and Weakened Soul on the target 23–25 ms later, with the run's jitter
 * measured at 21 ms. A shorter run's jitter can miss that spread; 40 ms covers it [I].
 */
export const TICK_SPREAD = 40;
export const toleranceOf = (c: PriFixture, run: number): number =>
  c.config.mapUpdateInterval + (c.clocks.find((x) => x.run === run)?.jitter ?? c.clock.jitter) + TICK_SPREAD;
/**
 * The largest run tolerance of a capture: for the parts that match packets across the whole capture (a resumed capture's later runs
 * can have more jitter: the cooldowns capture's second run 77 ms against its first's 1 ms).
 */
export const captureTolerance = (c: PriFixture): number => Math.max(...[...new Set(c.packets.map((p) => p.run))].map((run) => toleranceOf(c, run)));

/** POWER_RAGE 1, POWER_ENERGY 3 (SharedDefines.h); data.ts POWER has mana and runic power. */
/** The priest's held self buffs (Inner Fire): never a sheet buff. */
const HELD_SELF: readonly number[] = specOf("priest", "healer").held ?? [];
const POWER_OF: Readonly<Record<PriMember["power"], number>> = { mana: POWER.MANA, rage: 1, energy: 3, runic: POWER.RUNIC_POWER };

const NPC_CREATURE: CreatureCombat = { worldBoss: false, type: 7, flagsExtra: 0, armor: 10643, boundingRadius: 0.306 };
const UNDEAD_CREATURE: CreatureCombat = { worldBoss: false, type: 6, flagsExtra: 64, armor: 9729, boundingRadius: 0.403 };
const UNITS = bossOf("dummy").units as Record<string, UnitDef>;
UNITS["npc32854"] ??= { entry: 32854, attackable: true, staysDead: true, creature: NPC_CREATURE };
UNITS["undead28242"] ??= { entry: 28242, attackable: true, staysDead: true, creature: UNDEAD_CREATURE };
/** The Heroic Training Dummy (the dummy module's own unit; the view's own check). */
const DUMMY_ENTRY = 31146;

/**
 * The aura types the comparisons read, by what they change: healing done or taken (MOD_HEALING 115, MOD_HEALING_PCT 118, MOD_HEALING_DONE
 * 135, MOD_HEALING_DONE_PERCENT 136, MOD_HOT_PCT 259, MOD_HEALING_RECEIVED 283, SCHOOL_HEAL_ABSORB 301, MOD_SPELL_HEALING_OF_STAT_PERCENT
 * 175), crit (MOD_SPELL_CRIT_CHANCE 57, _SCHOOL 71, MOD_CRIT_DAMAGE_BONUS 163, MOD_CRIT_PERCENT_VERSUS 169, MOD_CRIT_PCT 290), mana
 * (OBS_MOD_POWER 21, PERIODIC_ENERGIZE 24, MOD_INCREASE_ENERGY 35, MOD_POWER_COST_SCHOOL_PCT 72, _SCHOOL 73, MOD_POWER_REGEN 85,
 * MOD_POWER_REGEN_PERCENT 110, MOD_INCREASE_ENERGY_PERCENT 132, MOD_MANA_REGEN_INTERRUPT 134, MOD_MANA_REGEN_FROM_STAT 219), the spell
 * mods (ADD_FLAT_MODIFIER 107, ADD_PCT_MODIFIER 108: costs, crit, cast times), absorbs (SCHOOL_ABSORB 69, MANA_SHIELD 97, MOD_DAMAGE_TAKEN
 * 14, MOD_DAMAGE_PERCENT_TAKEN 87) and threat (MOD_THREAT 10, MOD_TOTAL_THREAT 103: SpellAuraDefines.h l.166, not in mods.ts AURA).
 * Also the stats that make them (MOD_STAT 29, MOD_PERCENT_STAT 80, MOD_TOTAL_STAT_PERCENTAGE 137, MOD_RATING 189, HASTE_SPELLS 216).
 */
const READ_TYPES: ReadonlySet<number> = new Set([
  115, 118, AT.MOD_HEALING_DONE, 136, 259, 283, 301, AT.MOD_SPELL_HEALING_OF_STAT_PERCENT,
  AT.MOD_SPELL_CRIT_CHANCE, AT.MOD_SPELL_CRIT_CHANCE_SCHOOL, AT.MOD_CRIT_DAMAGE_BONUS, AT.MOD_CRIT_PERCENT_VERSUS, AT.MOD_CRIT_PCT,
  AT.OBS_MOD_POWER, 24, AT.MOD_INCREASE_ENERGY, AT.MOD_POWER_COST_SCHOOL_PCT, AT.MOD_POWER_COST_SCHOOL, AT.MOD_POWER_REGEN,
  AT.MOD_POWER_REGEN_PERCENT, AT.MOD_INCREASE_ENERGY_PERCENT, AT.MOD_MANA_REGEN_INTERRUPT, AT.MOD_MANA_REGEN_FROM_STAT,
  AT.ADD_FLAT_MODIFIER, AT.ADD_PCT_MODIFIER, AT.SCHOOL_ABSORB, AT.MANA_SHIELD, AT.MOD_DAMAGE_TAKEN, AT.MOD_DAMAGE_PERCENT_TAKEN,
  AT.MOD_THREAT, 103, AT.MOD_STAT, AT.MOD_PERCENT_STAT, AT.MOD_TOTAL_STAT_PERCENTAGE, AT.MOD_RATING, AT.HASTE_SPELLS,
]);
export const readsCompared = (spell: number): boolean => (recordOf(spell)?.effects ?? []).some((e) => READ_TYPES.has(e.aura));

/**
 * The auras the view knows: Paritypri's own (AURA, the kit, LOGGED's), the raid buffs and the capture's buffs, and the procs of her
 * premade's gear the comparisons read (Echoes of Light's heal is LOGGED's). Any other aura on her or a member that `readsCompared` is
 * the aura check's error.
 */
/** Renewed Hope's companion: each holder casts Damage Reduction 68066 on itself (spell_gen_damage_reduction_aura GEN l.2724–2728; raidBuffs.ts). */
const DAMAGE_REDUCTION_ID = 68066;
/**
 * The bounce's spell power buff (tools/parity-priest.ts SPELL_POWER_BUFF: Flask of the Frost Wyrm 53755, +125 spell damage 13 and
 * healing 135; no record in characters.json). While she holds it her sheet is not the view's: the parts skip her casts then
 * (`flaskAt`), and (i) reads the bounced shield's strength with the +125.
 */
export const FLASK = 53755;
/**
 * The raid buffs others put on her during a fight, which her sheet takes as a buff while she holds one (sheet.ts reads their effects):
 * - the pets' (the pets are no bots and not passive: seen live, 6 Dec 2026, the warlock's felhunter's Fel Intelligence 57567 on the
 *   raid during flash50; MOD_STAT);
 * - the druid's Moonkin Aura 24907 once the cooldowns capture's `hymn` un-passives the mana users (seen live, 6 Dec 2026: on every
 *   member; MOD_SPELL_CRIT_CHANCE 57 +5 %, her heals' crit chance; its proc part never fires, received.ts neverFires).
 */
const PET_BUFFS: readonly number[] = [57567, 24907];
/**
 * The auras of the fighting units on the members, none of which any comparison reads (no record in characters.json; seen live in the
 * shields capture, 6 Dec 2026): Dazed 1604 from a Reaver's swing at a fighting bot (a movement slow), and the hunter pet's Call of the
 * Wild 53434 on the hunter (attack power); in the cooldowns capture's `hymn`, the bot priest's Fear Ward 6346 on the paladin (a fear
 * immunity, MECHANIC_IMMUNITY 77) and the hunter pet's Culling the Herd 70893 on the hunter (his damage, MOD_DAMAGE_PERCENT_DONE 79).
 */
const FIGHT_AURAS: readonly number[] = [1604, 53434, 6346, 70893];
/**
 * A dead bot's released spirit (Ghost 8326; the night elf's Wisp Spirit 20584): seen in the shields capture's window segment, where the
 * area spell's hits killed members before the tool's `.revive`. A unit holding one, or at 0 health, is dead in the view (unitAt).
 */
export const GHOSTS: readonly number[] = [8326, 20584];
/**
 * The cures capture's own debuffs (tools/parity-priest.ts MAGIC_DEBUFFS, `.aura` on a passive member, so the member is their caster):
 * what Dispel Magic removes in the (w) part; their periodic damage moves the member's health, which the view reads from the update values.
 */
const KNOWN_BASE: readonly number[] = [...Object.values(AURA), ...Object.values(SPELL), ...Object.values(LOGGED), ...RAID_BUFFS, DAMAGE_REDUCTION_ID, FLASK, ...PET_BUFFS, ...FIGHT_AURAS, ...GHOSTS, ...MAGIC_DEBUFFS];
/**
 * The fighting warrior's own auras in the raid and cooldowns captures (the bot's play: seen live, 6 Dec 2026), each on him (Commanding
 * Shout on the raid), by what it changes: none changes a heal's taken part (heal.ts healingTaken reads MOD_HEALING_PCT 118, MOD_HOT_PCT
 * 259, MOD_HEALING_RECEIVED 283, MOD_HEALING 115, SCHOOL_HEAL_ABSORB 301 only), and the view takes every maximum health from the update
 * values:
 * - 2565 Shield Block, 58374 Glyph of Blocking: his block; 5302 Defensive State: Revenge's aura state; 29131 Bloodrage, 57516 Enrage,
 *   64568 Blood Reserve, 71575 Invigorated: his rage, damage, strength; 50227 Sword and Board: a Shield Slam spell mod of his;
 * - 47440 Commanding Shout: maximum health (MOD_INCREASE_HEALTH_2 230) on every member;
 * - 70845 Stoicism (his T10 4P absorb): an absorb on him, so the absorb parts never compare a hit on him (SHIELD_HOLDERS has no warrior);
 * - 28880 Gift of the Naaru (his Draenei racial, seen in the raid capture's flash50, 6 Dec 2026): a heal over time of his on himself
 *   (PERIODIC_HEAL 8), no heal-taken modifier; its ticks change his health, which the view reads from the update values.
 */
export const WARRIOR_OWN: ReadonlySet<number> = new Set([2565, 5302, 28880, 29131, 47440, 50227, 57516, 58374, 64568, 70845, 71575]);
/**
 * The own auras of the members the shields capture's window segment un-passives to fight (the plan's Task 9 server state: the mage and
 * the death knight; seen live, 6 Dec 2026), each cast by that member, by what it changes (Spell.dbc by tools/spell-dump.ts). None changes
 * a heal's taken part (heal.ts healingTaken's auras above), and the view takes every maximum health from the update values:
 * - the mage's: 66 Invisibility (MOD_TOTAL_THREAT 23 on him) and 32612 Invisibility (his stealth); 54646 Focus Magic on the warlock
 *   (MOD_SPELL_CRIT_CHANCE_SCHOOL 57 of its holder: the warlock's crits, which nothing compares); 43039 Ice Barrier (SCHOOL_ABSORB 69:
 *   an absorb on him, so the absorb parts never compare a hit it shares; tests/engine-pri-parity.test.ts FOREIGN_ABSORBS);
 * - the death knight's: 48266 Blood Presence (MOD_DAMAGE_PERCENT_DONE 79, MOD_HEALING_PCT 118 at 0 — spell_dk_presence DK l.1971–2030
 *   adds nothing to it in Blood Presence — and MOD_THREAT 10); 48792 Icebound Fortitude (MOD_DAMAGE_PERCENT_TAKEN 87, a stun immunity);
 *   51271 Unbreakable Armor (MOD_RESISTANCE_PCT 101, MOD_TOTAL_STAT_PERCENTAGE 137); 53365 Unholy Strength (MOD_TOTAL_STAT_PERCENTAGE 137).
 *   The damage taken parts read the hits' logged damage, never a modelled swing on him.
 * The cooldowns capture's `hymn` un-passives the mana users to spend their mana (seen live, 6 Dec 2026), adding:
 * - the paladin's: 48952 Holy Shield (MOD_BLOCK_PERCENT 51, DAMAGE_SHIELD 43, a block's mod), 25780 Righteous Fury and 57340 Tank Class
 *   Passive Threat (MOD_THREAT 10), 54428 Divine Plea (his mana, PERIODIC_ENERGIZE 21; his own healing −50 %, ADD_PCT_MODIFIER 108),
 *   20166 Seal of Wisdom (his swings' mana);
 * - the hunter's: 61848 Aspect of the Dragonhawk (MOD_DODGE_PERCENT 49, his attack power), 34026 and 34027 Kill Command (his pet's
 *   damage, spell mods 108);
 * - the mage's further: 1953 Blink (mechanic immunities 77), 43024 Mage Armor (MOD_RESISTANCE 22, his mana regeneration 134), 12051
 *   Evocation (his mana); the hunter's 34477 and 35079 Misdirection (his own threat sent to another, never hers);
 * - the druid's trinket procs: 71643 Surging Power and 71644 Surge of Power (his spell damage 13), 71177 Vicious (his crit rating 189).
 */
export const FIGHTER_OWN: Readonly<Record<string, ReadonlySet<number>>> = {
  mage: new Set([66, 32612, 43039, 54646, 1953, 43024, 12051]),
  deathknight: new Set([48266, 48792, 51271, 53365]),
  paladin: new Set([48952, 25780, 57340, 54428, 20166]),
  hunter: new Set([61848, 34026, 34027, 34477, 35079]),
  druid: new Set([71643, 71644, 71177]),
};
/**
 * The bot priest's auras that would mean its passive strategy failed (the plan's "The raid"): any absorb, Weakened Soul, Prayer of
 * Mending, Renew, Grace or Inspiration of its casting on a member is the view's error.
 */
const BOT_PRIEST_FORBIDDEN = (spell: number): boolean => {
  const r = recordOf(spell);
  if ([AURA.weakenedSoul, AURA.grace, AURA.inspiration].includes(spell as never)) return true;
  if (r?.effects.some((e) => e.aura === AT.SCHOOL_ABSORB)) return true;
  const name = r?.name ?? "";
  return name === "Prayer of Mending" || name === "Renew" || name === "Inspiration" || name === "Grace" || name === "Weakened Soul";
};

/** Each packet's time on the server's clock (ms): a go's own (SMSG_SPELL_GO's GameTime, S l.5046); any other packet's receive time
 *  on that clock, kept between the gos before and after it and never before the packet before it, per run (S2b's serverTimes). */
export function serverTimes(capture: PriFixture): number[] {
  const goTime = (p: PriPacket): number | undefined => (p.opcode === "SMSG_SPELL_GO" ? (p.d as { time: number }).time : undefined);
  const next: (number | undefined)[] = new Array(capture.packets.length);
  let ahead: number | undefined;
  for (let i = capture.packets.length - 1; i >= 0; i--) {
    if (i < capture.packets.length - 1 && capture.packets[i]!.run !== capture.packets[i + 1]!.run) ahead = undefined;
    ahead = goTime(capture.packets[i]!) ?? ahead;
    next[i] = ahead;
  }
  const out: number[] = [];
  let last = -Infinity;
  for (const [i, p] of capture.packets.entries()) {
    if (i > 0 && p.run !== capture.packets[i - 1]!.run) last = -Infinity;
    let t = goTime(p) ?? Math.round(p.serverAt);
    if (next[i] !== undefined) t = Math.min(t, next[i]!);
    t = Math.max(t, last);
    out.push(t);
    last = t;
  }
  return out;
}

/** The bots' roles by class (MGT Composition l.594–611, `heal`: the holy priest, the balance druid, the frost death knight); a tank by its member role. */
const ROLE_OF: Readonly<Record<string, Role>> = { warrior: "tank", paladin: "tank", priest: "healer", mage: "ranged", hunter: "hunter", rogue: "melee", warlock: "ranged", deathknight: "melee", druid: "ranged" };

type Values = { i: number; health?: number; max?: number; power?: number; maxPower?: number };

/** A member's runner state with its power type alone: a view unit plays nothing; Rapture's holder part reads `powerType` (specificMods.ts l.89). */
function memberState(unit: Unit, powerType: number): CasterState {
  return { gcd: {}, cooldowns: {}, casting: null, lastGcd: null, readyAt: 0, offGcdAt: Infinity, missiles: [], queue: [], eventOffset: 0, lastSpend: -1e9,
    regenAt: 0, regenFraction: 0, log: [], heals: [], powerType, runes: null, powerTickAt: 2000, powerFraction: 0, inCombat: false,
    melee: initMelee(unit, 0), areas: [], areaAuras: [], passiveTicks: {}, requests: [], spellQueue: [], client: { targeting: null }, autoRepeat: null };
}

export class PriView {
  readonly capture: PriFixture;
  readonly player: string;
  readonly world: World;
  readonly serverAt: number[];
  /** Every aura life of the capture, per run (auraIntervals of each run's packets). */
  readonly lives: AuraInterval[];
  readonly #pri: Unit;
  readonly #units = new Map<string, Unit>();
  readonly #guids = new Map<number, string>();
  readonly #lives = new Map<string, AuraInterval[]>();
  readonly #values = new Map<string, Values[]>();
  readonly #sheets = new Map<string, Sheet>();
  readonly #known: ReadonlySet<number>;
  /** Each packet's run by its seq. */
  readonly #runOfSeq = new Map<number, number>();
  /** The bot priest's GUID (the member of class priest that is not Paritypri), if any. */
  readonly botPriest: string | undefined;
  readonly #tank: string | undefined;
  readonly #heldAmounts = new Map<number, Record<number, number>>();

  constructor(capture: PriFixture) {
    this.capture = capture;
    this.player = capture.player;
    this.serverAt = serverTimes(capture);
    for (const p of capture.packets) this.#runOfSeq.set(p.seq, p.run);
    this.world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    this.world.boss = "dummy";
    const sheet = this.#sheetFor(capture.buffs);
    const me = capture.members.find((m) => m.guid === capture.player);
    this.#pri = addUnit(this.world, { kind: "player", name: "Paritypri", cls: "priest", role: "healer", pos: me ? { x: me.pos.x, y: me.pos.y } : { x: 0, y: 0 },
      facing: 0, maxHp: sheet.maxHealth, sheet, group: (me?.group ?? 1) - 1 });
    // The runner's state: her mana, Rapture's cooldown, and Inner Fire held (enableCaster applies the spec's held self buffs, S7a2 Task 10).
    enableCaster(this.#pri, 0, this.world);
    // The held self buffs' amounts as the runner's applyAura made them (CalcValue with her spell mods: Improved Inner Fire's +45 %,
    // auras.ts calculateAmounts); the log's lives carry no amounts.
    for (const a of this.#pri.auras) if (HELD_SELF.includes(a.spell) && a.amounts) this.#heldAmounts.set(a.spell, a.amounts);
    this.#set(capture.player, this.#pri);
    for (const m of capture.members) {
      if (m.guid === capture.player) continue;
      const unit = addUnit(this.world, { kind: "player", name: m.name, cls: m.cls, role: m.role === "tank" ? "tank" : ROLE_OF[m.cls] ?? "ranged", pos: { x: m.pos.x, y: m.pos.y },
        facing: 0, maxHp: 1, group: m.group - 1 });
      unit.ai.caster = memberState(unit, POWER_OF[m.power]);
      this.#set(m.guid, unit);
    }
    for (const u of capture.units) {
      let unit: Unit;
      if (u.entry === DUMMY_ENTRY) { unit = dummyModule.spawn(this.world, { x: 3, y: 0 }, Math.PI); unit.ai["script"] = "view"; }
      else if (u.entry === 32854 || u.entry === 28242) {
        const npc = u.entry === 32854;
        unit = addUnit(this.world, { kind: npc ? "npc32854" : "undead28242", name: npc ? "Unkillable Test Dummy" : "Risen Reaver", level: npc ? 83 : 80,
          pos: { x: 3, y: 0 }, facing: Math.PI, combatReach: npc ? 1.5 : 1.3, runSpeed: 7, maxHp: 1e9, ai: { script: "view" } });
      } else throw new Error(`unit entry ${u.entry} (${u.role}) of the capture: the view knows no creature kind for it (tests/parity-priest-view.ts)`);
      this.#set(u.guid, unit);
    }
    this.botPriest = capture.members.find((m) => m.cls === "priest" && m.guid !== capture.player)?.guid;
    this.#tank = capture.members.find((m) => m.role === "tank")?.guid;
    this.#known = new Set([...KNOWN_BASE, ...capture.buffs, ...sheet.auras]);
    // The lives per run, so that a run's log never continues the last one's.
    const runs = new Map<number, FoldPacket[]>();
    for (const p of capture.packets) { const list = runs.get(p.run) ?? []; list.push(p as FoldPacket); runs.set(p.run, list); }
    this.lives = [...runs.values()].flatMap((packets) => auraIntervals(packets));
    for (const l of this.lives) { const list = this.#lives.get(l.unit) ?? []; list.push(l); this.#lives.set(l.unit, list); }
    // The members' maximum health the tool read at each segment's start (positions' max: the server sends a maximum only when it
    // changes), at the run's first packet from that time on.
    const maxima = new Map<number, Record<string, number>[]>();
    for (const r of capture.positions) {
      if (!r.max) continue;
      const k = capture.packets.findIndex((p, i) => p.run === r.run && this.serverAt[i]! >= r.serverAt);
      if (k >= 0) maxima.set(k, [...(maxima.get(k) ?? []), r.max]);
    }
    // The update values (health, maximum, mana) and the other powers' SMSG_POWER_UPDATE, with their packet.
    for (const [i, p] of capture.packets.entries()) {
      for (const m of maxima.get(i) ?? []) for (const [g, max] of Object.entries(m)) if (this.#units.has(g)) this.#pushValues(g, { i, max });
      if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
        for (const u of (p.d as { units: { guid: string; health?: number; maxHealth?: number; mana?: number; maxMana?: number }[] }).units) {
          if (!this.#units.has(u.guid)) continue;
          this.#pushValues(u.guid, { i, ...(u.health !== undefined ? { health: u.health } : {}), ...(u.maxHealth !== undefined ? { max: u.maxHealth } : {}),
            ...(u.mana !== undefined ? { power: u.mana } : {}), ...(u.maxMana !== undefined ? { maxPower: u.maxMana } : {}) });
        }
      } else if (p.opcode === "SMSG_POWER_UPDATE") {
        const d = p.d as { unit: string; power: number; value: number };
        const unit = this.#units.get(d.unit);
        if (unit && d.power !== POWER.MANA && casterState(unit)?.powerType === d.power) this.#pushValues(d.unit, { i, power: d.value });
      } else if ((p.opcode === "SMSG_THREAT_UPDATE" || p.opcode === "SMSG_HIGHEST_THREAT_UPDATE")) {
        // The NPCs' threat maps from their first threat update (each entry's threat × 100 as the server sends it, TM l.888–906).
        const d = p.d as { unit: string; entries: { victim: string; threat: number }[] };
        const npc = this.#units.get(d.unit);
        if (!npc || npc.kind === "player" || npc.threat.length > 0) continue;
        for (const e of d.entries) { const v = this.#units.get(e.victim); if (v) npc.threat[v.id] = e.threat / 100; }
      }
    }
    this.#checkAuras();
  }

  #set(guid: string, unit: Unit): void { this.#units.set(guid, unit); this.#guids.set(unit.id, guid); }
  #pushValues(guid: string, v: Values): void { const list = this.#values.get(guid) ?? []; list.push(v); this.#values.set(guid, list); }
  #sheetFor(all: readonly number[]): Sheet {
    // Inner Fire 48168 is a held aura on a runner (specOf held, S7a2 Task 10: enableCaster applies it, character/held.ts folds it): the
    // tool's `.aura` list holds it, but the sheet must not, or refreshHeld counts it twice. Its life comes from the log (priAt).
    const buffs = all.filter((id) => !HELD_SELF.includes(id));
    const key = [...buffs].sort((a, b) => a - b).join(",");
    let sheet = this.#sheets.get(key);
    if (!sheet) {
      sheet = sheetOf({ cls: "priest", role: "healer", race: PRI_RACE, icc: false, enhancements: false, buffs, runner: true });
      this.#sheets.set(key, sheet);
    }
    return sheet;
  }

  /**
   * The aura check: an aura on Paritypri or a member that changes what the comparisons read (readsCompared) and that the view does not
   * know is an error naming it and its first packet; so is an aura without a record, and any absorb, Weakened Soul, PoM, Renew, Grace or
   * Inspiration whose caster is the bot priest.
   */
  #checkAuras(): void {
    const errors: string[] = [];
    const people = new Set([this.player, ...this.capture.members.map((m) => m.guid)]);
    for (const l of this.lives) {
      if (!people.has(l.unit)) continue;
      const where = `aura ${l.spell} on ${l.unit} (caster ${l.caster}) from packet seq ${l.updates[0]!.seq}`;
      if (this.botPriest !== undefined && l.caster === this.botPriest && BOT_PRIEST_FORBIDDEN(l.spell)) { errors.push(`${where}: the bot priest's`); continue; }
      if (this.#known.has(l.spell)) continue;
      if (WARRIOR_OWN.has(l.spell) && l.caster === this.#tank) continue;
      if (FIGHTER_OWN[this.capture.members.find((m) => m.guid === l.caster)?.cls ?? ""]?.has(l.spell)) continue;
      if (!recordOf(l.spell)) { errors.push(`${where}: no record in characters.json`); continue; }
      if (readsCompared(l.spell)) errors.push(`${where}: it changes what the comparisons read and the view does not know it`);
    }
    if (errors.length) throw new Error(`the priest view's aura check (${errors.length}):\n${errors.slice(0, 20).join("\n")}`);
  }

  unitOf(guid: string): Unit {
    const unit = this.#units.get(guid);
    if (!unit) throw new Error(`${guid} is not a unit of the capture`);
    return unit;
  }
  guidOf(id: number): string | undefined { return this.#guids.get(id); }
  runOf(i: number): number { return this.capture.packets[i]!.run; }

  /** The aura lives of a unit open just before packet i (begun by an earlier packet, not closed by one before it). */
  livesAt(guid: string, i: number): AuraInterval[] {
    const seq = this.capture.packets[i]!.seq, run = this.runOf(i);
    return (this.#lives.get(guid) ?? []).filter((l) => l.updates[0]!.seq < seq && (l.toSeq === null || l.toSeq >= seq)
      && this.#runOfSeq.get(l.updates[0]!.seq) === run);
  }
  /** The engine's auras of a unit just before packet i, from the log's lives: stacks for a StackAmount aura, charges for one with proc charges. */
  aurasAt(guid: string, i: number): Aura[] {
    const seq = this.capture.packets[i]!.seq;
    return this.livesAt(guid, i).map((l) => {
      const u = [...l.updates].reverse().find((x) => x.seq < seq)!;
      const stackAmount = recordOf(l.spell)?.cast?.stackAmount ?? 0;
      const charges = procOf(l.spell)?.charges ? { charges: u.stacks } : {};
      return {
        spell: l.spell, source: this.#units.get(l.caster)?.id ?? -1, since: l.fromAt,
        until: u.duration > 0 ? u.serverAt + u.duration : Infinity, ...(u.maxDuration > 0 ? { max: u.maxDuration } : {}),
        ...(stackAmount > 1 && u.stacks > 1 ? { stacks: u.stacks } : {}), ...charges,
      } satisfies Aura;
    });
  }
  /** The last update values of a unit before packet i (health, maximum, power, maximum power); a field absent before its first, the maximum only from the run of i. */
  valuesAt(guid: string, i: number): { health?: number; max?: number; power?: number; maxPower?: number } {
    const list = this.#values.get(guid) ?? [];
    const out: { health?: number; max?: number; power?: number; maxPower?: number } = {};
    // A maximum only from the same run: a death between runs (the shields capture's window) can change it unseen.
    const run = this.runOf(Math.min(i, this.capture.packets.length - 1));
    for (let k = list.length - 1; k >= 0; k--) {
      const v = list[k]!;
      if (v.i >= i) continue;
      if (out.health === undefined && v.health !== undefined) out.health = v.health;
      if (out.max === undefined && v.max !== undefined && this.runOf(v.i) === run) out.max = v.max;
      if (out.power === undefined && v.power !== undefined) out.power = v.power;
      if (out.maxPower === undefined && v.maxPower !== undefined) out.maxPower = v.maxPower;
      if (out.health !== undefined && out.max !== undefined && out.power !== undefined && out.maxPower !== undefined) break;
    }
    return out;
  }
  /**
   * The sheet's buffs before packet i: the capture's buffs (the tool's `.aura` list, specOf self and RAID_BUFFS) less each one whose
   * life on her the log shows ended before i and not begun again. A buff whose slot was cleared before the run showed it is not
   * seen here (its spell is not in the clear, SA l.191–195) [I]: the tool applies the buffs inside the logged run (Task 6).
   */
  buffsAt(i: number): number[] {
    const open = new Set(this.livesAt(this.player, i).map((l) => l.spell));
    const seq = this.capture.packets[i]!.seq, run = this.runOf(i);
    const ended = new Set((this.#lives.get(this.player) ?? []).filter((l) => l.toSeq !== null && l.toSeq < seq
      && this.#runOfSeq.get(l.toSeq) === run).map((l) => l.spell));
    return [...this.capture.buffs.filter((id) => open.has(id) || !ended.has(id)), ...PET_BUFFS.filter((id) => open.has(id))];
  }
  /**
   * Paritypri before packet i: the sheet of the buffs then, her fight auras of the log (Inner Fire held: its charges from the stack byte;
   * a held aura makes the sheet again, character/held.ts refreshHeld), her health, maximum and mana from the update values.
   */
  priAt(i: number): Unit {
    const sheet = this.#sheetFor(this.buffsAt(i));
    // The flask has no record: dropped here (the parts skip her casts while she holds it, flaskAt).
    const auras = this.aurasAt(this.player, i).filter((a) => !sheet.auras.includes(a.spell) && a.spell !== FLASK);
    // A held self buff (Inner Fire) applied before the run's log began has no life yet: it is held while buffsAt keeps it (not seen
    // ended), with its charges unknown until its first update.
    for (const id of HELD_SELF) {
      if (!auras.some((a) => a.spell === id) && this.buffsAt(i).includes(id)) auras.push({ spell: id, source: this.#pri.id, since: 0, until: Infinity });
    }
    for (const a of auras) { const amounts = this.#heldAmounts.get(a.spell); if (amounts && a.source === this.#pri.id) a.amounts = { ...amounts }; }
    const caster = casterState(this.#pri)!;
    const unit: Unit = { ...this.#pri, sheet, maxHp: sheet.maxHealth, maxPower: sheet.maxMana, auras,
      ai: { ...this.#pri.ai, caster: { ...caster, melee: { ...caster.melee }, cooldowns: { ...caster.cooldowns } } } };
    if (auras.some((a) => heldMask(a) !== 0)) refreshHeld(this.world, unit, this.world.time);
    const v = this.valuesAt(this.player, i);
    if (v.max !== undefined) unit.maxHp = v.max;
    if (v.health !== undefined) unit.hp = v.health;
    if (v.maxPower !== undefined) unit.maxPower = v.maxPower;
    if (v.power !== undefined) unit.power = v.power;
    return unit;
  }
  /** A unit of the capture before packet i: its auras, and for a member its health, maximum and power from the update values. */
  unitAt(guid: string, i: number): Unit {
    if (guid === this.player) return this.priAt(i);
    const base = this.unitOf(guid);
    const unit: Unit = { ...base, auras: this.aurasAt(guid, i) };
    if (base.kind !== "player") return unit;
    const v = this.valuesAt(guid, i);
    if (v.max !== undefined) unit.maxHp = v.max;
    if (v.health !== undefined) unit.hp = v.health;
    if (v.maxPower !== undefined) unit.maxPower = v.maxPower;
    if (v.power !== undefined) unit.power = v.power;
    if (unit.hp <= 0 || unit.auras.some((a) => GHOSTS.includes(a.spell))) unit.alive = false;
    return unit;
  }
  /** Whether she holds the bounce's flask just before packet i. */
  flaskAt(i: number): boolean { return this.livesAt(this.player, i).some((l) => l.spell === FLASK); }
  /** The segment holding packet i, if any. */
  segmentOf(i: number): PriFixture["segments"][number] | undefined {
    const t = this.serverAt[i]!, run = this.runOf(i);
    return this.capture.segments.find((s) => s.run === run && s.from <= t && t <= s.to);
  }
}
