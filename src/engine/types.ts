// The engine's state: plain objects and arrays only (no classes, no Map), so structuredClone is a
// snapshot and JSON is a save. Decisions iterate `world.units` in order, never object keys.

import type { Rng } from "./rng.ts";
import type { Vec } from "./geometry.ts";
import type { StreamEvent } from "./stream.ts";
import type { Timer } from "./timers.ts";
import type { Sheet } from "./character/sheet.ts";
import type { Received } from "./character/received.ts";

export type Role = "tank" | "healer" | "melee" | "ranged" | "hunter";
/** "player" and "boss" are the engine's; a boss module names its other creatures (BossModule.units). */
export type Kind = "player" | "boss" | (string & {});

export interface Aura {
  spell: number;
  until: number;
  source: number;
  /** Its applications (StackAmount), when it stacks. */
  stacks?: number;
  /** Threat the holder causes, in percent per stack (SPELL_AURA_MOD_THREAT). */
  threat?: number;
  /** Its movement speed, in percent (SPELL_AURA_MOD_DECREASE_SPEED: −50 is half). */
  speed?: number;
  /** Healing its holder takes, in percent, of a boss module's aura (SPELL_AURA_MOD_HEALING_PCT 118: −50 is half); a runner's aura has it in its record. */
  healing?: number;
  /** The maximum health it gave (SPELL_AURA_MOD_INCREASE_HEALTH), taken back when it ends. */
  health?: number;
  /** Its charges (Aura::m_procCharges, SA l.1005–1046), when it uses them; 0 is spent (it goes at its event's end). */
  charges?: number;
  /** The ms the spell runner applied it: with holder, spell and source its identity (mods.ts auraKey). */
  since?: number;
  /** A boss module's or a model's taunt (combat.ts taunt): its removal is a TauntUpdate (SAE l.3604–3615). */
  taunt?: true;
  /** Aura::m_maxDuration as applied (GetMaxDuration, with the caster's spell mods; RefreshDuration reads it). */
  max?: number;
  /** Effect amounts its cast gave (SPELLVALUE_BASE_POINT0…, Unit::CastCustomSpell), by effect index: they replace the base points. */
  base?: Record<number, number>;
  /**
   * Its effects' amounts by effect index (AuraEffect::m_amount): CalcValue with the caster's spell mods, times the
   * stacks, computed by the spell runner at apply and at every reapply (CalculateAmount SAE l.452–582, SetStackAmount
   * SA l.1070–1072). A DoT's tick amount, after the done bonuses, is `periodic.amount`.
   */
  amounts?: Record<number, number>;
  /**
   * Its AuraScripts' own members by script name (an AuraScript object lives as long as its Aura: spell_dru_wild_growth_aura's
   * _baseTick and _baseReduction, D l.2109–2110); a refresh keeps them, a new aura starts without.
   */
  scripts?: Record<string, Record<string, number>>;
  /**
   * A channel's aura: the channel spell's destination (AuraEffect::m_channelData, SAE l.402: the cast's m_targets dst, the caster's
   * position at its prepare for a self channel, InitExplicitTargets S l.810–822), which its periodic trigger casts at (SAE l.6256–6259).
   */
  channelDest?: { x: number; y: number; z?: number };
  /**
   * A channel's aura: the caster's channel object at the aura's creation (AuraEffect::m_channelData, SAE l.398–401: UNIT_FIELD_CHANNEL_OBJECT,
   * which SendChannelStart sets to the cast's unit target, S l.5383–5404), the unit TARGET_UNIT_CHANNEL_TARGET 77 gives its periodic trigger
   * (SelectImplicitChannelTargets S l.1104–1120; S7a2 Task 1, Penance's 52985 and 53000).
   */
  channelTarget?: number;
  /** Its diminishing group (UnitAura::m_AuraDRGroup, SetDiminishGroup S l.3299): its holder's DR stack counts it (spells/diminishing.ts). */
  dr?: string;
  /**
   * The effect indices this holder's aura has, as a bit mask (bit i effect i): AddUnitTarget's effect mask (S l.2395–2459) and the aura's
   * (Aura::BuildEffectMaskForOwner and TryRefreshStackOrCreate, SA l.242–282) keep only the effects aimed at this holder (S7a2 Task 1: Penance's
   * channel 52988, effect 0 on the friend, effect 1 on the caster). Absent: every aura effect of the spell.
   */
  effects?: number;
  /** When its proc cooldown ends (Aura::m_procCooldown, SA l.2216–2239), world ms. */
  procCooldown?: number;
  /**
   * A periodic effect the spell runner ticks: the amount per tick (for a DoT after the caster's done
   * bonuses, taken at apply, SAE l.1060–1080 and the tick at HandlePeriodicDamageAurasTick), the tick
   * interval, the next tick's time, its effect index and its crit chance (0 unless the caster has an
   * ABILITY_PERIODIC_CRIT aura for the spell, SAE l.1060–1075).
   * `tick`, `total`, `old`: the ticks done, the total ticks (AuraEffect::GetTotalTicks SAE l.7094–7108) and the
   * amount before the caster's bonuses times stacks (GetOldAmount, SAE l.553). `kind`: its aura type when not
   * PERIODIC_DAMAGE (OBS_MOD_HEALTH, OBS_MOD_POWER, PERIODIC_TRIGGER_SPELL).
   */
  periodic?: Periodic;
  /**
   * An area aura's application on a unit other than its owner (UnitAura::FillTargetMap SA l.2926–2985, spells/areaAura.ts): the owner's
   * unit id. The entry carries only the spell's area effects (35, 65, 119; an APPLY_AURA effect goes to the owner alone, SA l.2933–2937) with
   * the owner's amounts, and goes with the owner's target map.
   */
  area?: number;
  /**
   * A persistent area aura's application on a unit in its dynamic object's range (DynObjAura::FillTargetMap SA l.3013–3071, area.ts): the
   * entry carries the spell's PERSISTENT_AREA_AURA effects of its mask (`effects`) that the unit holds as aura effects (13810's
   * MOD_DECREASE_SPEED); the area's own periodic effect ticks from the area (area.ts tickArea). It goes with the area's target map.
   */
  dynamic?: true;
  /** Further periodic effects, each on its own timer (AuraEffect::Update SAE l.926–954). */
  periodicAlso?: Periodic[];
}

/** One periodic effect of an aura (Aura.periodic). */
export interface Periodic { amount: number; every: number; next: number; effect: number; crit: number; tick?: number; total?: number; old?: number; kind?: number; baseTickAmount?: number;
  /** An effect of a non-periodic type a script's DoEffectCalcPeriodic made tick (auras.ts scriptedPeriodicOf; Savage Combat 58683). */
  scripted?: true }

export type Move =
  | { kind: "none" }
  /** `z`: the height a flier rises or sinks to (a walker's follows the floor). */
  | { kind: "point"; to: Vec; z?: number; speed: number; id: number;
    /** A player's knockback flight (Unit::JumpTo U l.15181–15201, movement.ts jumpTo) or a MoveJump (movement.ts moveJump): at its own speed, no
     * speed aura. */
    jump?: true;
    /** Over a gap in the floor (the rocket pack between the gunships): the flight does not end where the floor does. */
    over?: true;
    /** A creature's MoveJump (movement.ts moveJump): its active generator under the jump (MOTION_SLOT_ACTIVE under _CONTROLLED), which goes on
     * at the jump's end. */
    resume?: Move;
    /** A creature's knockback flight (Unit::KnockbackFrom, movement.ts knockbackFrom): it ends where the room's floor does. */
    knock?: true;
    /**
     * A charge (MoveCharge, spells/charge.ts; UNIT_STATE_CHARGING until it ends): the unit to attack on arrival, or null for none
     * (PointMovementGenerator::DoFinalize PMG l.258–271). A spline at its own speed, as a knockback's.
     */
    charge?: number | null }
  /** Chasing a unit; `moving` once it has set off (AzerothCore starts beyond melee range and stops at
   * the cut), `to` the target position its current path heads for. */
  | { kind: "chase"; target: number; moving: boolean; to?: Vec;
    /** ChaseAngle (MotionMaster.h l.123–133): the angle from the target's facing to stand at, and its tolerance (a pet's π ± π/4, PetAI::StartChase
     * PAI l.663–674); `from` the target position the angled path was made for. */
    angle?: { rel: number; tol: number }; from?: Vec;
    /** MoveChase's distance (ChaseRange(float), MotionMaster.cpp l.46; the charm AI's 15, 4 and 2, PU l.2072, l.2083, l.2155): sets off beyond
     * it + CONTACT_DISTANCE + both reaches, stops at it + both reaches (TMG l.255–256); none: the melee chase. */
    range?: number }
  /** FollowMovementGenerator (TMG l.566–750): `dist` from the target past the follower's combat reach at the target's facing + `angle`;
   * `to` the spot its current path heads for, `from` the target position it was made for. */
  | { kind: "follow"; target: number; dist: number; angle: number; to?: Vec; from?: Vec }
  /** FleeingMovementGenerator<Player> (FMG l.30–216; charmed runners Task 8): fleeing from `from` (the fear's caster); `next` the ms its timer
   * passes (a new point then, once `to` is reached), `to` the point it runs to, `invalid` _invalidPathsCount (l.143–160). */
  | { kind: "flee"; from: number; next: number; to?: Vec; invalid?: number;
    /** A pet's or guardian's active generator under the fear (MOTION_SLOT_ACTIVE under _CONTROLLED, movement.ts startFleeing), which goes on
     * at the fear's end. */
    resume?: Move }
  /** ConfusedMovementGenerator<Player> (CMG l.24–154; 17 Dec 2026, Polymorph and Blind on a charmed player): its MAX_CONF_WAYPOINTS + 1
   * waypoints (made at its first update, `points` absent before), i_nextMove, i_nextMoveTime's ms left (`wait`, passed at 0 or below), `to`
   * the waypoint it walks to (the spline not finalized). */
  | { kind: "confused"; points?: Vec[]; nextMove: number; wait: number; to?: Vec };

export interface Unit {
  /** Its index in world.units; also the stream's unit id. */
  id: number;
  kind: Kind;
  name: string;
  role?: Role;
  /** The class for the bots' models and the taunt ("deathknight", "paladin", "mage", …). */
  cls?: string;
  /** A player's spec name (raid.ts RaidMember.spec, character/specs.ts specKeyOf); absent: its class and role's default spec. */
  spec?: string;
  level: number;
  pos: Vec;
  /** Its height (feet of the map), when the room has a floor or it flies; absent in a flat room. */
  z?: number;
  /** It flies: a point move takes it straight to the point's height. */
  fly?: boolean;
  /** Its phase mask (Unit::m_phaseMask, phase.ts); absent: 1, the world's own. */
  phase?: number;
  /** A creature with CREATURE_TYPE_FLAG_TREAT_AS_RAID_UNIT 0x04000000: the raid's helpful spells reach it (Valithria; spells/friendly.ts). */
  raidUnit?: true;
  /** Its raid subgroup (Group::SubGroup), 1–8; absent outside a raid (scenario.ts sets it, five per group in the raid's order). */
  group?: number;
  /** Immune to taunts (IMMUNITY_STATE SPELL_AURA_MOD_TAUNT and the attack-me effect). */
  tauntImmune?: boolean;
  /**
   * Its health never moves: npc_training_dummy's DamageTaken sets each hit's damage to 0 (npcs_special.cpp l.319–321)
   * after the combat log has it (Spell.cpp l.2949 sends the log before DealSpellDamage l.2956; SpellAuraEffects.cpp
   * l.6452 the periodic log before DealDamage l.6454; Unit::DealDamage l.990 hands DamageTaken its own copy, l.1002).
   * Its hits are logged in full.
   */
  keepsHealth?: true;
  facing: number;
  /** AzerothCore's UNIT_FIELD_COMBATREACH; a creature's object size is the same value. */
  combatReach: number;
  /** Yards per second. */
  runSpeed: number;
  hp: number;
  maxHp: number;
  /** Its mana (Unit::GetPower(POWER_MANA)), for a creature whose fight reads it; absent otherwise. */
  power?: number;
  maxPower?: number;
  alive: boolean;
  /** The items a player carries, count by item_template entry (spells/items.ts); absent: none. */
  items?: Record<number, number>;
  /**
   * The spell charges left on a carried item whose template has more than one (Item::GetSpellCharges, kept per item only for an item of
   * stack size 1, Spell::TakeCastItem S l.5479–5480; the Mana Sapphire's three, 17 Dec 2026), by item_template entry; absent: the template's.
   */
  itemCharges?: Record<number, number>;
  /**
   * The game objects the unit owns (Unit::m_gameObj with m_ObjectSlot; spells/cast.ts summonObject): each one's gameobject entry, the
   * spell that made it, its slot, place and orientation; a trap's update state (spells/traps.ts TrapState). Absent: none.
   */
  objects?: { entry: number; spell: number; slot: number; pos: Vec; z?: number; facing: number; trap?: { next: number; armedAt: number | null; until: number; target: number | null } }[];
  /** A dead player's PLAYER_SELF_RES_SPELL (spells/selfRes.ts: the Soulstone's 47882); absent: none. */
  selfRes?: number;
  /** A dead player's resurrection offered by another (spells/resurrect.ts: Player::setResurrectRequestData); absent: none. */
  resRequest?: { by: number; spell: number; pos: Vec; z?: number; health: number; mana: number };
  target: number | null;
  move: Move;
  /** A creature's threat by unit id (index = id); empty for players. */
  threat: number[];
  /**
   * ThreatManager::_currentVictimRef (TM l.630): the unit its threat list last selected (combat.ts victim), which the next
   * selection keeps unless another passes 110 % or 130 % of its threat; absent before the first. Not its attack target
   * (`target`), which a passive creature clears while this one still follows the list.
   */
  threatVictim?: number;
  /** ThreatManager::_updateTimer (TM l.216, l.239–245): the ms to its next reselection by the 1 s timer; absent is its first 1000. */
  threatTimer?: number;
  /**
   * ThreatReference::_tempModifier by unit id (ThreatManager.h l.315): the unit's MOD_TOTAL_THREAT sum when its references were last updated
   * (combat.ts updateMyTempModifiers; Fade 586, the Shadow Priest, 11 Dec 2026). Absent: 0 for every reference.
   */
  threatTemp?: number[];
  /**
   * The units on this creature's threat list whose reference is ONLINE_STATE_SUPPRESSED (ThreatReference::_online, TM.h l.270–279; combat.ts
   * evaluateSuppressed): absent or without an id, ONLINE. Charmed runners Task 11.
   */
  threatSuppressed?: number[];
  /**
   * The creature whose SummonList holds it (TempSummon::InitSummon calls the summoner's JustSummoned, TemporarySummon.cpp
   * l.257–266; BossAI::JustSummoned adds it, ScriptedCreature.cpp l.729–733): its summoner's death despawns it
   * (world.ts despawnSummons); absent for a unit no creature summoned or whose summoner keeps no list.
   */
  summoner?: number;
  auras: Aura[];
  /**
   * Its diminishing returns (Unit::m_Diminishing, DiminishingReturn: Unit.h), by group: the level reached (hitCount), when the group's last
   * aura went or its entry was made (hitTime, ms), and how many of its auras it holds (stack). spells/diminishing.ts; charmed runners Task 11.
   */
  diminishing?: Record<string, { hitCount: number; hitTime: number; stack: number }>;
  /**
   * How a scene has it look now, for the views alone (scene.ts): the item in its main hand (0: none), its emote state (Emotes.dbc,
   * UNIT_NPC_EMOTESTATE), its stand state (UNIT_FIELD_BYTES_1 byte 0), whether it lies as dead (false: a dead one looks alive), and whether it
   * is not to be seen any more.
   */
  shows?: { holds?: number; emote?: number; stand?: number; lies?: boolean; gone?: boolean };
  /** Its cast: the spell, when it goes off, at whom, and when it began. */
  cast: { spell: number; until: number; target: number | null; started?: number; at?: { x: number; y: number; z?: number } } | null;
  /** Creature::m_ProhibitSchoolTime by school index (0 physical … 6 arcane): the ms until which a school is locked (CR l.2970–2979); absent: none. */
  prohibited?: number[];
  /**
   * The mechanics a boss script made it immune to, bit i mechanic i: Unit::ApplySpellImmune(0, IMMUNITY_MECHANIC, mechanic, true) (U l.10246–
   * 10275), read with the template's m_spellImmune entries (spells/immunity.ts); absent: none. Deathwhisper's cultists while they cast Dark
   * Martyrdom (ApplyMechanicImmune, boss_lady_deathwhisper.cpp l.226–239).
   */
  scriptMechanicImmune?: number;
  /** The world time of its next melee swing. */
  swingAt: number;
  /**
   * A creature's attack time, ms (Unit::GetAttackTime of BASE_ATTACK: the field over m_modAttackSpeedPct, the time without its haste
   * and slow auras): from the interval of its module's last melee call (creature.ts melee, creatureAttackTime), which parry haste reads
   * (spells/melee.ts parryHaste); absent before its first.
   */
  attackTime?: number;
  /** A creature's base attack time, ms (its template's BaseAttackTime): the interval of its module's last melee call (creature.ts melee). */
  attackBase?: number;
  /** A player's character sheet (character/sheet.ts): its stats, armour and avoidance. */
  sheet?: Sheet;
  /**
   * The buffs it receives from others (stage S5): spell, provider (a unit id; null for the old fixed set), the caster's amounts, the area
   * effects in range. Its sheet is made from them (character/received.ts setReceived); recording.ts does not write it.
   */
  received?: Received[];
  /** Its own random stream for its own rolls (rng.ts unitRng), made on first use. */
  rng?: Rng;
  /**
   * A pet's owner (Unit::GetOwnerGUID, S8a2 pet.ts): the player whose Guardian it is (kind "pet"); its spell mods are the owner's
   * (Unit::GetSpellModOwner U l.12636–12650), its party the owner's. Absent for every other unit.
   */
  owner?: number;
  /** A player's pet (Player::GetPet; pet.ts summonPet): its unit id, while it is out; absent without one. */
  pet?: number;
  /**
   * ThreatManager::_redirectRegistry of the unit (TM l.843–870; S8a2 Task 11: Misdirection's EffectRedirectThreat SE l.6232–6243): by spell,
   * the unit whose threat row takes `pct` % of the threat this unit causes (combat.ts addThreat). Absent without one.
   */
  redirects?: { spell: number; target: number; pct: number }[];
  /** Its AI's own state (timers, flags, the director's order), plain data. */
  ai: { timers?: Timer[]; [key: string]: unknown };
}

/**
 * Why an order puts a bot where it does, as data: the pages say it in the reader's language
 * (the tactics editor's labels). `zone`: burning ground by the spot (its spell), so the leash is wider.
 */
export type Why = (
  | { kind: "hold"; off: number }
  | { kind: "fixed"; x: number; y: number }
  | { kind: "boss"; distance: number; angle: number }
  | { kind: "spread"; radius: number; place: number; of: number }
  /** By the boss's aggro range before the pull; `runs`: on the way into it. */
  | { kind: "pull"; runs?: true }
  | { kind: "stay" }
  /** A mechanic rule moved it: into reach of a unit of this kind it cannot hit from its stage spot. */
  | { kind: "rule"; rule: string; unit: string }
) & { zone?: number };

/** A bot's order from the director: where to stand, how far off is fine, and why. */
export interface Order {
  slot: string;
  stage: string;
  mode: string;
  spot: Vec;
  leash: number;
  react?: string;
  reactDistance?: number;
  /** The mechanic rule that overrides the stage's order, if one does. */
  rule?: string;
  /** A trap rule's cycle: the boss timer's due time it lays its trap for. */
  cycle?: number;
  /**
   * A reach rule's unit (director.ts mechanics): the bot walks to the spot only while it cannot hit this unit from where it stands, not
   * while it is off the spot by more than the leash. The rule asks for range, not for the point: 13 Dec 2026, a rule spot in Coldflame made
   * the bot step out (avoid aoe) and walk back in every 100 ms, still in range, and its casts never finished.
   */
  reach?: number;
  /**
   * A kite rule's walk (kite.ts): its place and way weigh the burning ground themselves, so the bot goes there and does not step out of it on
   * its own (24 Dec 2026: Rotface 25H, seeds 122 and 194: the reflex took the kiter straight out of the flood into the corner, 60 yd from
   * the healers, and he stood there for his next place burned; the Big Ooze killed him in 15 s).
   */
  kites?: true;
  /** Its walk does not wait for the bot's own channel (channelGuard.ts "flee"): something hunts it, or it has to hand a debuff on. */
  urgent?: true;
  /** Whom it goes to bite (blood.ts, rule "bite"). */
  bite?: number;
  /** The portal it goes to and steps through once it is open (rule "portal"). */
  portal?: number;
  /** The part of the room its place lies on, while it goes to the portal between the two (PortalDef.side). */
  across?: string;
  /** In the dream: the height of `spot`, to which it flies. */
  z?: number;
  /** Its place was moved to clear ground in range (withinRange.ts). */
  inRange?: true;
  why: Why;
}

/** The run's director state (docs/TRAINING-DESIGN.md §2.2), plain data, indexed by unit id. */
export interface RunState {
  /** The run plays the talk before the fight and the ending after it (scene.ts); absent: the fight alone. */
  scenes?: true;
  scene?: import("./scene.ts").SceneState;
  /** When the fight was won, once an ending goes on after it: the run's checks count up to here. */
  wonAt?: number;
  /** The run's start ("pull" or one of the boss's). */
  start: string;
  counting: boolean;
  countdownEnd: number;
  /** The last countdown number announced. */
  announced: number;
  stage: string | null;
  stageSince: number;
  candidate: string | null;
  candidateTicks: number;
  nextTick: number;
  /** For the boss's auras that `ended` conditions name: whether he had it last step, and when it left him. */
  auraOn: Record<string, boolean>;
  auraEnded: Record<string, number>;
  slotOf: (string | null)[];
  members: Record<string, number[]>;
  orders: (Order | null)[];
  stayAt: ({ stage: string; pos: Vec } | null)[];
  holdAt: (Vec | null)[];
  holdBegan: (number | null)[];
  holdEnded: (number | null)[];
  /** The storm charge count at which a unit last reacted (one Disengage per charge). */
  reacted: (number | null)[];
  /** The bot walking to the pull spot and taunting at 0. */
  puller: number | null;
  /** The tank who plays for threat on the boss: the puller, then whoever swapped onto him (taunt-at-stacks). */
  mainTank: number | null;
  /** Where a share rule's players gather before the hunter's first choice (oozes.ts), and how long that place holds. */
  gather?: { spot: Vec; until: number };
  /** The own cast rules' asks (ownRules.ts): "<rule>:<unit id>" → the first ask's ms this activation, -1 once its cast launched. */
  ownRules?: Record<string, number>;
  /**
   * An own cast rule at a unit of a kind (`unit:`, `loose:`), by rule and caster, while it holds: the units its casts went at, and the one
   * asked for now (ownRules.ts).
   */
  ownRuleTargets?: Record<string, { done: number[]; pending?: number; from?: number }>;
  /** When a rule's area cast (one without a unit target) last went off, by rule id (ownRules.ts AREA_TURN). */
  ownRuleAreas?: Record<string, number>;
  /** The control a rule's cast is on its way with (ownRules.ts): by caster, the unit, the aura type (stun, slow, taunt) and until when it counts. */
  ownRuleAims?: Record<number, { at: number; aura: number; until: number }>;
  /**
   * The hunters' traps (a trap rule): where, by whom, armed until; once an enemy comes within its
   * trigger it becomes an area (`until`) that slows the enemies in it.
   */
  traps: { by: number; spell: number; area: number; x: number; y: number; armedUntil: number; until?: number }[];
  /** The trap rule's cycle a unit last laid its trap for. */
  trapped: (number | null)[];
  /** Extra waiting at 0 for the puller to reach its spot (ms; at most 3 s). */
  waited: number;
  /**
   * The raid's buffs from its composition (raidBuffs.ts, S5a3): the provisions; each unit's cast buffs, each with the world ms it runs out
   * at (set at its provider's death for a finite one); the next map.
   */
  /** The heroism rules fired (rule id → ms) and each shaman's next ready Heroism (heroism.ts, S5b). */
  heroism?: Record<string, number>;
  heroismReady?: Record<number, number>;
  /** The raid's own Heroism without a playbook rule (raidHeroism.ts, 20 Dec 2026): its cast's ms and its first request. */
  raidHeroism?: Record<string, number>;
  raidHeroismAsked?: Record<string, number>;
  /** The divine-sacrifice rules spent this attempt (divineSacrifice.ts, S6c1): the ms its cast launched, by rule id. */
  divineSacrifice?: Record<string, number>;
  /** Each divine-sacrifice rule's first request (ms), while its cast has not launched (divineSacrifice.ts). */
  divineSacrificeAsked?: Record<string, number>;
  /** The priest rules spent this attempt (priestRules.ts, S7c1): the ms its cast launched, by rule id. */
  priestRules?: Record<string, number>;
  /** Each priest rule's first request (ms), while its cast has not launched (priestRules.ts, through ruleCast.ts). */
  priestRulesAsked?: Record<string, number>;
  /** Each model priest's next Renewed Hope renewal (modelProcs.ts priestRates, S5b). */
  renewedHopeReady?: Record<number, number>;
  buffs?: {
    provisions: import("./raidBuffs.ts").RaidProvision[]; cast: Record<number, CastHeld[]>; mapAt: number;
    /** A cast list changed outside the system's own loop (modelProcs.ts's rates, S5b): the next step remaps. */
    dirty?: boolean;
  };
}

/** A cast buff a unit holds (raidBuffs.ts): its spell, its provider, the ms it was cast (rule 1's arrival), the ms it runs out (finite, after its provider's death). */
export interface CastHeld { spell: number; from: number; at: number; until?: number }

export interface World {
  /** Milliseconds since the world was created. */
  time: number;
  /** Milliseconds per step. */
  step: number;
  rng: Rng;
  /** The run's seed: the players' own random streams start from it (rng.ts unitRng). */
  seed: number;
  /** Every unit ever spawned, by id (`units[id]`); a despawned one stays, so ids keep pointing at it. */
  units: Unit[];
  /**
   * The ids of the units still in the world, in id order: every unit but despawned ones (Coldflame's
   * burnt-out heads and patches; a dead player, boss or spike stays). The systems loop over these
   * (inWorld), so a long fight's spent fire does not slow every step.
   */
  present: number[];
  events: StreamEvent[];
  difficulty: "10n" | "10h" | "25n" | "25h";
  /**
   * Whose server the run plays (docs/TRAINING-DESIGN.md §8 decision 10): "azerothcore" follows AzerothCore's source alone (the
   * parity runs against its reference server); "rising-gods" takes what Rising Gods' combat logs show where it differs (timers and
   * damage; a boss module's own table, each value citing its fixture). Always given, never a fallback [Fable, 12 Dec 2026].
   */
  profile: ServerProfile;
  /**
   * The ICC zone buff's ranks of this run (iccBuff.ts: Strength of Wrynn for the Alliance's races, Hellscream's Warsong for the Horde's),
   * from its profile and mode; absent outside Icecrown Citadel (map 631) and outside a training run.
   */
  iccBuff?: { alliance: number; horde: number };
  /** The raid came with flasks, food and potions (consumables.ts; ScenarioOptions.consumables); absent: without. */
  consumables?: true;
  /** When the boss was engaged, or null before. */
  combatStart: number | null;
  /** The boss module's id (the playbook's `boss`), set by buildScenario for a training run. */
  boss?: string;
  /**
   * The unit that is "the boss" now where several fight as one (the Blood Prince Council: the prince the Blood Orb empowers), set by the
   * module; absent: the unit of kind "boss" (world.ts bossUnit).
   */
  focus?: number;
  /** The owner's playbook this run follows, and the director's state; absent outside a training run. */
  playbook?: import("./playbook.ts").Playbook;
  run?: RunState;
}

/** The server a run follows (World.profile). */
export type ServerProfile = "azerothcore" | "rising-gods";

export const isHeroic = (world: World): boolean => world.difficulty.endsWith("h");
export const is25 = (world: World): boolean => world.difficulty.startsWith("25");
