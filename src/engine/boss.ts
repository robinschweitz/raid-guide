// What a boss gives the training engine (docs/superpowers/specs/2026-11-21-boss-module-design.md §3):
// one module per boss under src/engine/bosses/<id>/, found by the playbook's `boss` id (World.boss),
// so the world stays plain data. It holds what the scenario and the director need; the reflexes,
// units, room and texts follow in plans B and C.

import type { AlertSet } from "./alerts.ts";
import type { SceneDef, SceneStart } from "./scene.ts";
import type { RoomObject } from "./roomObjects.ts";
import type { Cover, Shelter } from "./shelter.ts";
import type { System } from "./world.ts";
import type { Aura, Role, Unit, World } from "./types.ts";
import type { Vec } from "./geometry.ts";
import type { Condition } from "./conditions.ts";
import type { Words } from "./playbook.ts";
import type { AttackHook, DamageHook, DeathHook, DoneHook } from "./hooks.ts";

/** A phase trigger of this boss: a playbook phase whose `when` is `id` holds while `when` does. */
export interface TriggerDef {
  id: string;
  when: Condition;
  /** Switches at once (a cast, an aura), not after the director's latch of two ticks. */
  edge?: true;
  /** The phase's `lead` (s) when it names none, for conditions with `within: "lead"`. */
  lead?: number;
  /** Our words for the editor, with {spell:…} and {unit:…} for game names. */
  label: Words;
}

/** The area in front of a unit that a cone ability of its hits (a Cult Fanatic's Shadow Cleave), as it faces its victim now. */
export interface Front {
  /** The unit, and the player it faces: that one takes the hit wherever it stands. */
  id: number;
  victim: number;
  pos: Vec;
  facing: number;
  /** Half the cone's angle, in radians. */
  half: number;
  /** Its reach from the unit's middle to an average player's (yd). */
  range: number;
  /** Everyone keeps out of it, wherever his place is (Rotface's Slime Spray), not the melee damage dealers alone. */
  everyone?: true;
}

/** Burning ground now: a circle a bot steps out of ("avoid aoe") and walks around. */
export type { Wheel } from "./wheel.ts";
import type { Wheel } from "./wheel.ts";

export interface Zone {
  /** The unit (or object) that burns, for a stable identity. */
  id: number;
  pos: Vec;
  /** Its facing: the side a bot steps to when it stands exactly in the middle. */
  facing: number;
  /** Where it hurts (yd from the middle). */
  radius: number;
  /** The spell that hurts there (the views draw its area kit). */
  spell: number;
  /** The phases it burns in (Unit.phase), where the room has several (Halion's Twilight Realm); absent: in every one. */
  phase?: number;
  /** Set for a single hit still to come (a missile on its way): bots leave it by the shortest way and do not walk through it. */
  lands?: true;
  /**
   * Set for one that grows with everyone it hits (the Lich King's Defile): the module's `elsewhere` names the way out, which is taken as it
   * is, not a point round the zone on the way to the bot's place; whoever passes keeps GROWS yards more from it.
   */
  grows?: true;
}

/** A unit running at another (a charge, a hunting add); `key` changes with each new pursuit. */
export interface Pursuit {
  key: number;
  source: number;
  target: number;
}

/** The bodies' default kill order before the boss: the nearest living unit of this kind in reach, for these roles. */
export interface TargetRule {
  unit: string;
  roles: readonly Role[];
  /** No tank spends his taunt on it: a bigger one needs it, and it dies to the area damage. */
  untaunted?: true;
  /** It hits too hard for anybody else: a damage dealer's hit under way counts too, so that it does not take the unit from its tank (threatHold.ts). */
  tanksOnly?: true;
  /** The other tanks take it off the main tank while he has the boss as well (a cast rule at `loose:`). */
  offMain?: true;
  /** Each has to die in time: the damage dealers of a role share them out (sharing.ts). */
  shared?: true;
  /** They come one after the other and each strikes when its time is up: teams of this many of a role kill them in the order they came (sharing.ts). */
  inTurn?: number;
}

/** A playbook rule kind as an engine rule. */
export type MechanicDef =
  /** Into reach of the nearest unit of these kinds out of reach from the stage spot. */
  /** `inOrder`: the kinds one after the other as listed, not the nearest first. `loose`: only those that attack no tank. */
  | { rule: "reach"; units: readonly string[]; inOrder?: true; loose?: true; label: Words }
  /** Its slots interrupt these casts of the boss (the module's spell names) with their class interrupt. */
  | { rule: "interrupt"; spells: readonly string[]; icon: string; label: Words }
  /**
   * A tank of its slots taunts the boss off the other tank once that one holds the playbook's `stacks` of this aura. `timer`: the boss's
   * timer that puts the aura on the holder; the tank who will have to taunt then keeps his taunt for it (bots.ts keepsTaunt).
   */
  | { rule: "taunt-at-stacks"; aura: string; timer?: string; icon: string; label: Words }
  /** Its slots crowd-control a player under one of these charm auras (the module's spell names) with their class crowd control. */
  | { rule: "crowd-control"; auras: readonly string[]; icon: string; label: Words }
  /**
   * Its slots' hunters lay a Frost Trap at the boss the playbook's `lead` seconds before this timer of
   * the boss fires, then Disengage back to their spot.
   */
  | { rule: "trap"; timer: string; icon: string; label: Words }
  /**
   * While a player holds this aura, the rule's groups (Mechanic.groups) gather, each at its place, so that every group has a holder:
   * Festergut's Gas Spore, whose burst everyone within 8 yd needs (gather.ts).
   */
  | { rule: "gather"; aura: string; icon: string; label: Words }
  /**
   * A tank of its slots draws the nearest of these creatures round the outside of the room, out of its reach and clear of burning ground
   * (kite.ts): Rotface's Big Ooze. `ending`: a cast of it (the module's spell name) after which nobody draws it any more.
   */
  | { rule: "kite"; units: readonly string[]; ending?: string; icon: string; label: Words }
  /**
   * Who holds this aura, or has one of these hunters after him, brings it to the nearest creature of `to` (the first kind that is there),
   * else to a clear place at the outside (kite.ts): Rotface's Mutated Infection and its Little Ooze. `near`: how near he comes to it (yd).
   */
  | { rule: "lead"; aura: string; hunters: readonly string[]; to: readonly string[]; ending?: string; near?: number; icon: string; label: Words }
  /** While a player holds this aura, its slots run to him and share what comes down on him (oozes.ts): Putricide's Volatile Ooze. */
  | { rule: "share"; aura: string; hunters: readonly string[]; icon: string; label: Words }
  /** Whom one of these creatures follows runs from it, over open floor (oozes.ts): Putricide's Gas Cloud. */
  | { rule: "outrun"; hunters: readonly string[]; icon: string; label: Words }
  /**
   * Whom one of these creatures follows leads it past the raid and away from the others: it loses a stack of `stacks` with everyone it burns
   * within `burns` yd and bursts on all within `bursts` (lure.ts): the Blood Prince Council's Ball of Inferno Flame.
   */
  | { rule: "lure"; hunters: readonly string[]; stacks: string; burns: number; bursts: number; icon: string; label: Words }
  /**
   * Who bears this aura hands it on after the playbook's `lead` seconds (the counter `age` counts them) to the nearest player who does not
   * hold `had`, nor one of the auras `busy`; the two run to each other (oozes.ts): Putricide's Unbound Plague.
   */
  | { rule: "pass"; aura: string; age: string; had: string; busy: readonly string[]; icon: string; label: Words }
  /**
   * The tank of its slots draws every one of these creatures onto himself, at most the playbook's `stacks`, and otherwise stands beside the
   * unit of kind `of` (collect.ts): the Blood Prince Council's Dark Nuclei for the tank on Prince Keleseth.
   */
  | { rule: "collect"; unit: string; of: string; burden?: string; icon: string; label: Words }
  /**
   * Who has to bite somebody (BossModule.bites) goes to the next player in the order of the rule's slots, nobody twice, first those without the
   * auras `busy` (blood.ts): the vampires of Blood-Queen Lana'thel.
   */
  | { rule: "bite"; busy: readonly string[]; icon: string; label: Words }
  /** Who holds this aura runs to the others who hold it (blood.ts): her Pact of the Darkfallen. */
  | { rule: "meet"; aura: string; icon: string; label: Words }
  /** Each player of the slots takes a portal of his own (BossModule.portals), and on the other side the nearest goal, one after the other (portals.ts). */
  | { rule: "portal"; icon: string; label: Words }
  /**
   * The slots go through the nearest portal that leads this way (PortalDef.leads; portals.ts crossOrder): "in" first the slots' tank, then the
   * others, once none of `after` lives on this side; whoever also has an "out" rule does not go in again while portals lead out.
   */
  | { rule: "cross"; way: "in" | "out"; after?: readonly string[]; icon: string; label: Words }
  /** The first living players of its slots take the seats there are now (PortalDef.seats), one each (portals.ts manOrder): the gunship's cannons. */
  | { rule: "man"; icon: string; label: Words }
  /**
   * What turns (BossModule.wheel) passes nobody: each takes the nearest bearing no arm sweeps while they hurt (wheel.ts wheelSpot), from `lead` s before; the
   * one who holds the boss stands at `distance` from the middle on his own bearing, the group
   * `flank` yards out a quarter turn on: Halion's Twilight Cutters.
   */
  | { rule: "wheel"; distance: number; lead: number; flank: number; icon: string; label: Words }
  /** Who has one of these auras runs out from the raid's middle on his own side, this far, `aside` degrees off the group (wheel.ts outwardSpot): Halion's Fiery Combustion and Soul Consumption. */
  | { rule: "outward"; auras: readonly string[]; distance: number; aside?: number; icon: string; label: Words }
  /**
   * Who holds this aura goes to a place of the rule's (Mechanic.groups), each holder to his own, with `nearest` to the one nearest to him (shelter.ts standPlace): Sindragosa's Frost
   * Beacon and, in heroic, her Unchained Magic.
   */
  | { rule: "stand"; aura: string; nearest?: true; icon: string; label: Words }
  /**
   * Its slots hide behind what blocks the sight (BossModule.shelter; shelter.ts): from Sindragosa's Frost Bombs, and in her last phase from
   * her, from the rule's `stacks` of `aura` on until it has run out.
   */
  | { rule: "shelter"; aura: string; icon: string; label: Words }
  /** Who holds this aura runs along the ring of `radius` yd round the room's middle, past what burns there (blood.ts): her Swarming Shadows. */
  | { rule: "trail"; aura: string; radius: number; icon: string; label: Words }
  /** A tank of its slots taunts a unit of these kinds once it is within the playbook's `distance` of a player it runs at who is not a tank. */
  | { rule: "taunt-near"; units: readonly string[]; icon: string; label: Words }
  /**
   * A tank of its slots who holds the boss uses his next ready defensive cooldown (defensives.ts) once
   * the boss's power reaches the playbook's `power`, never while one of his own still runs.
   */
  | { rule: "defensive-at-power"; icon: string; label: Words }
  /**
   * Heroism (heroism.ts, S5b): engine-wide, merged into every module (bosses/index.ts); a living shaman of its slots casts it once per
   * attempt at the pull, or at the playbook's `stage` or the boss's `health`.
   */
  | { rule: "heroism"; icon: string; label: Words }
  /**
   * Divine Sacrifice (divineSacrifice.ts, S6c1 [Fable, 5 Dec 2026, answer 5]): engine-wide as Heroism's; a living runner paladin of its
   * slots whose kit holds it casts it once per attempt, at the pull or at its stage or boss health. Without the rule, no bot casts it.
   */
  | { rule: "divine-sacrifice"; icon: string; label: Words }
  /**
   * Power Infusion and Pain Suppression (priestRules.ts, S7c1 [Fable, 6 Dec 2026, Q3; correction 7]): engine-wide as Heroism's; a living
   * runner priest of its slots whose kit holds the spell casts it once per attempt at the rule's `target` (a slot's first living member or
   * the main tank), at the pull or at its stage or boss health. Without a rule, no bot casts Power Infusion.
   */
  | { rule: "power-infusion" | "pain-suppression"; icon: string; label: Words };

/** A line of what is built in; `in`: the chapters it belongs to (absent: the whole fight). */
export interface FixedDef extends Words { in?: readonly string[] }

/** A part of the fight ("Phase 2"): the triggers of the stages in it and what is seen in it, by the module's names of spells, units, timers and counters. */
export interface ChapterDef { id: string; label: Words; stages: readonly string[]; signs: readonly string[]; counts?: Readonly<Record<string, number>> }

/** A bite some players have to give others (rule "bite"; the HUD's button for the human): who has to, whom he may bite, from how near, the bite. */
export interface BiteDef {
  spell: number;
  thirsts(unit: Unit): boolean;
  may(world: World, biter: Unit, target: Unit): boolean;
  inRange(biter: Unit, target: Unit): boolean;
  /** False when it could not be done. */
  bite(world: World, biter: Unit, target: Unit): boolean;
}

/**
 * Portals into another phase (rule "portal"; the HUD's button for the human): those there now with the moment they open and close, the step through
 * (false when it cannot be done now), and the places a traveller flies to on the other side.
 */
export interface PortalDef {
  spell: number;
  now(world: World): readonly { unit: Unit; opens: number; until: number }[];
  enter(world: World, who: Unit, portal: Unit): boolean;
  travels(unit: Unit): boolean;
  goals(world: World): readonly { id: number; pos: Vec; z: number }[];
  /** Where portals stand or will stand: nobody carries burning ground there (rule "outward"). */
  places?: readonly Vec[];
  /** Whether it can be reached unhurt now by one this many ms away (rule "cross"); absent: always. */
  safe?(world: World, portal: Unit, ms: number): boolean;
  /** Which way this portal leads, for the rule "cross". */
  leads?(portal: Unit): "in" | "out";
  /**
   * Which of the room's parts a place belongs to, where no floor joins them (the two gunships): a bot whose place lies on another part goes to
   * the nearest portal of his own and through it (portals.ts acrossOrder).
   */
  side?(at: Vec): string;
  /** The seats players take now (rule "man"), each with who sits in it; `enter` puts a player into one within reach. */
  seats?(world: World): readonly { unit: Unit; driver: number | null }[];
}

/**
 * A creature of the fight a player drives by the client's vehicle bar (VehicleMenuBar.lua: up to VEHICLE_MAX_ACTIONBUTTONS 6 spells in place of
 * his own bar), for the human's character; a bot's driving is the module's own.
 */
export interface DriveDef {
  /** The unit this player drives now; null: none. */
  driven(world: World, unit: Unit): Unit | null;
  /** Whether it stands still whatever its driver does (a stun). */
  held(world: World, vehicle: Unit): boolean;
  /** Its spells in the bar's order (creature_template_spell). */
  spells: readonly number[];
  /** A button: its cooldown, and the GlobalStrings key a press would be refused with now (null: none). */
  button(world: World, vehicle: Unit, spell: number): { left: number; total: number; refused: string | null };
  /** The press; the GlobalStrings key of its refusal, or null once it is done. */
  press(world: World, vehicle: Unit, spell: number): string | null;
  /** What the module's own driver would do now: the spell, at whom, and where it has to stand for it. */
  advice(world: World, vehicle: Unit): { spell: number; target: number | null; at: Vec | null } | null;
}

/** A thing in the room the human clicks (a gameobject), by F or its button. */
export interface UseDef {
  /** gameobject_template.name and its locale row. */
  name: Words;
  /** Whether this player can click it now from where he stands. */
  near(world: World, unit: Unit): boolean;
  /** Whether the plan has him click it. */
  wanted(world: World, unit: Unit): boolean;
  use(world: World, unit: Unit): void;
}

/** A reaction a placement can name: the capability the engine runs when a pursuit aims at the bot. */
export interface ReactionDef {
  capability: "disengage" | "flee";
  on: "pursuit";
  /** Our words for the editor, with {spell:…} and {unit:…} for game names. */
  label: Words;
}

/** A creature's combat data from acore_world, for the melee code (spells/melee.ts). */
export interface CreatureCombat {
  /** creature_template.type_flags & CREATURE_TYPE_FLAG_BOSS_MOB 4 (Creature::isWorldBoss, Creature.h l.122–128). */
  worldBoss: boolean;
  /** creature_template.type (CREATURE_TYPE_*: 7 humanoid, 9 mechanical; GetCreatureTypeMask Unit.h l.834–838). */
  type: number;
  /** creature_template.flags_extra (CREATURE_FLAG_EXTRA_*, CreatureData.h l.46–77). */
  flagsExtra: number;
  /** ceil(creature_classlevelstats.BaseArmor × ArmorModifier) (CreatureBaseStats::GenerateArmor, CreatureData.h l.327–330; Creature.cpp l.646–648). */
  armor: number;
  /**
   * UNIT_FIELD_BOUNDINGRADIUS: creature_model_info.BoundingRadius × the scale (Creature.cpp l.3599). Within
   * max(it, MIN_MELEE_REACH) yd a player swings at it facing any way (IsWithinBoundaryRadius U l.828–836, PU l.187).
   */
  boundingRadius: number;
  /**
   * Its maximum mana: ceil(creature_classlevelstats.basemana × ManaModifier) (GenerateMana CreatureData.h l.318–325; CR l.1540–1545), the
   * export's. Absent in a record made in code (a pet's, melee.ts; the parity views').
   */
  mana?: number;
}

/** A creature kind of the fight (the key is Unit.kind). */
export interface UnitDef {
  /** creature_template entry. */
  entry: number;
  /** creature_template_model's display; none for an invisible trigger (nothing is drawn). */
  display?: number;
  /** Its further looks (creature_template_model's other rows): each creature has one of them all, as likely as another (ObjectMgr::ChooseDisplayId). */
  looks?: readonly number[];
  /** A creature the raid fights: it keeps a threat list and takes the spell runner's and bots' hits. */
  attackable: boolean;
  /** A game object in the game (Halion's portals): its GameObjectDisplayInfo.dbc id and size, drawn instead of `display`. */
  object?: { display: number };
  /** Its own size where that is not 1 (gameobject_template.size). */
  size?: (unit: Unit) => number;
  /** Auras it always has that only show (creature_template_addon: the Ice Sphere's glow); the views add them to its own. */
  auras?: readonly number[];
  /** It flies at any height, for the views (creature_template_addon bytes1 byte 3 = 3, creature_template_movement Flight 1: the Val'kyr). */
  flies?: true;
  /** What it is ridden as (creature_template VehicleId, a row of the client's Vehicle.dbc), for the views: who rides it hangs on its seat. */
  vehicle?: number;
  /** On the raid's side: a cast rule may heal it (Terenas in Frostmourne). */
  helped?: true;
  /** Still drawn once dead (a boss lies dead; a spike is gone). */
  staysDead: boolean;
  /** How long (ms) it lies dead before the server removes it, for the views, where the engine keeps it longer (absent: until it leaves the world). */
  corpse?: number;
  /** It wears a player's look (a clone aura, SPELL_AURA_CLONE_CASTER): that player's id. */
  wears?: (unit: Unit) => number | undefined;
  /** Units of this kind that come in waves at fixed places: each place's words, in the order of their numbers (Unit.ai.place, from 1). */
  places?: readonly Words[];
  /**
   * It never acts: no movement, swing or cast of its own (the training dummy, npc_training_dummy: rooted, ATTACK_STOP). A stun or root on
   * it changes only what its control state changes in others' rolls (no dodge, parry or block, U l.3489–3521; auras.ts applyAura).
   */
  inert?: true;
  /**
   * Its AI asks its control state, so a stun, root, fear, confuse or pacify-silence may land on it (spells/auras.ts applyAura): its casts go
   * through CheckCast's caster auras (creature.ts moduleCastRefusal), its swings stop while it is pacified or under UNIT_STATE_LOST_CONTROL
   * (creature.ts melee), and SetControlled moves it (spells/creatureControl.ts: rooted, fleeing, confused). Deathwhisper's cultists (the
   * crowd control on the cultists, 17 Dec 2026).
   */
  controlled?: true;
  /** Its power's kind (AzerothCore POWER_MANA, POWER_ENERGY) for its bar's colour; mana when absent. */
  power?: "mana" | "energy";
  /**
   * creature_template faction (its FactionTemplate.dbc id), declared where a reaction to a charmed player is asked: a module with
   * charms gives every creature its faction, since a player under the charm has the charmer's (SetCharmedBy U l.14377–14378) and
   * a creature's threat reference to him goes offline when the two are friends (combat.ts threatRefs, ShouldBeOffline).
   */
  faction?: number;
  /**
   * A test's own creature: combat data that overrides the entry's export (spells/data.ts creatureCombatOf, which every
   * module creature has since S2c1); the modules leave it out.
   */
  creature?: CreatureCombat;
}

/** A yell or emote (AzerothCore's creature_text with broadcast_text in both locales; tools/boss-texts.ts). */
export interface BossText { creature: number; group: number; id: number; type: number; sound: number; enGB: string; deDE: string;
  /** Who speaks it, where it is not the unit that emits it (the Lich King's voice at Valithria). */
  speaker?: Words }

/** His texts: creature names by entry (creature_template_locale) and yells. */
export interface BossTexts {
  names: Readonly<Record<string, Words>>;
  /** The encounter's own name where it is not its focus unit's: DungeonEncounter.dbc, field 5 on (enGB and deDE client). */
  encounter?: Words;
  yells: readonly BossText[];
}

/** What the pages show of his spells. */
export interface ShowDef {
  /** Spells an enemy's cast bar shows (its name and icon are loaded). */
  casts: readonly number[];
  /** His swings that are spells, never shown as casts (Marrowgar's Bone Slice). */
  swings: readonly number[];
  /** Spells the training HUD names (his casts, the auras it shows). */
  hud: readonly number[];
  /** The timeline's marks for his casts: a coloured bar over the cast time, or an icon. */
  timeline: readonly ({ spell: number; mark: "bar"; color: string } | { spell: number; mark: "icon"; icon: string })[];
  /** Icons by unit kind (the editor draws that creature with it) or by a timeline mark's key, and the spell whose icon they are. */
  icons: Readonly<Record<string, number>>;
  /** The spells of his burning ground (the bots' reasons name them; the views draw their areas). */
  zones: readonly number[];
}

/** A mark of the moment the views draw: burning ground, or a line (a charge to its target). */
export type Mark =
  | {
    kind: "zone"; id: number; x: number; y: number; radius: number; spell: number;
    /** Its height, where it is not on the floor (a dream cloud). */
    z?: number;
    /** The phases it is seen in (Unit.phase), where the room has several; absent: every one. */
    phase?: number;
    /** Something that stands there and hurts nobody now (Halion's orbs between two cutters): no ring round it. */
    bare?: true;
  }
  | { kind: "line"; from: Vec; to: Vec; target: number | null; phase?: number };

/**
 * A channel or a beam that holds at a moment, for the views (engine/links.ts): its caster, whom it reaches (nobody: only the caster's own
 * effect shows), and which of its spell's kits draws it. `zones`: the ends are what stands at zone marks (StandDef), by the marks' ids.
 */
export interface Link { from: number; to: readonly number[]; spell: number; kit: "channel" | "state"; zones?: true }

/** A check's value: a number, none, or a chain of units in order (name and slot). */
export type CheckValue = number | null | readonly { unit: number; name: string; slot: string | null }[];

/**
 * What the native client shows where a spell burns: a helper creature AzerothCore puts there, itself mostly invisible, whose auras draw the
 * effect (their visuals' state kits). A zone whose spell has none shows its spell's own ground effect, if it has one (Coldflame).
 */
export interface StandDef {
  /** creature_template entry. */
  entry: number;
  /** creature_template_model's display. */
  display: number;
  /** Its auras (creature_template_addon, or cast on itself). */
  auras: readonly number[];
  /** Its object scale by the mark's radius (SetObjectScale); absent: 1. */
  size?: (radius: number) => number;
  /** It hangs in the air (a hovering creature): drawn at the mark's height, not set on the floor. */
  aloft?: true;
}

/** A place of the fight of its own, which the editor's map can show: a phase, or somewhere else on the map. */
export interface RealmDef {
  id: string;
  label: Words;
  /** Who and what is seen there (Unit.phase); absent: the ordinary phase. */
  phase?: number;
  /** Where the views look, when it is not the room; with its floor's height. */
  at?: { x: number; y: number; z: number };
  /** How high over the floor the 3D view looks (yd), where the fight is in the air; absent: at the floor. */
  up?: number;
  /**
   * The screen effect of its aura (SCREEN_EFFECT 260, ScreenEffect.dbc with type 3): the LightParams slot whose light, fog and
   * sky hold there (field 7), and the fog at the edges of the picture (fields 3 to 5, src/world3d/ScreenFog.ts).
   */
  screen?: { light: number; color: number; fade: number; grey: number };
  /** How far round `at` the place reaches (yd): what stands beyond it is not of it. */
  reach?: number;
}

/** One of the boss's checks of a run (the editor's results, the ten-seed line, tools/sim.ts). */
export interface CheckDef {
  id: string;
  /** Our words, with {spell:…} and {unit:…} for game names. */
  label: Words;
  measure(world: World): CheckValue;
  /** How the value reads: ms after the pull as seconds, a count, or a chain (its first four). */
  show: "seconds" | "count" | "chain";
  /** Shown only at this start, or only in heroic (or only in normal). */
  only?: { start?: string; heroic?: boolean };
  /** A count above this is drawn as a problem. */
  bad?: number;
  /** In the ten-seed line: the sum, or the first link's slot tallied. */
  batch?: "sum" | "first-slot";
}

/** A run's start: the engine's "pull" or one of the boss's (Marrowgar: "storm", "spikes"). */
export interface StartDef {
  id: string;
  /** Its name: a spell's from Spell.dbc, or our own words; none for the engine's pull (the pages' own label). */
  label?: { spell: number } | { words: Words };
  /** The countdown before the fight (ms). */
  countdown: number;
  /** A trigger that holds through this start's countdown: the raid stands as that moment has it. */
  holds?: string;
}

/** The engine's own start: the raid at the entrance, a 10 s pull timer, the tank pulls at 0. */
export const PULL_START: StartDef = { id: "pull", countdown: 10000 };

/** A start by id: the engine's pull or the boss's own; an unknown one is an error. */
export function startOf(module: BossModule, id: string): StartDef {
  if (id === PULL_START.id) return PULL_START;
  const start = module.starts.find((s) => s.id === id);
  if (!start) throw new Error(`boss module "${module.id}" has no start "${id}"`);
  return start;
}

/** Whether a unit of this kind is shown as the boss. */
export const isLord = (module: BossModule, kind: string): boolean => kind === "boss" || !!module.lords?.includes(kind);

/** A line on the room's floor the editor draws (a gate, a boundary), with what it means. */
export interface RoomLine {
  from: Vec;
  to: Vec;
  label: Words;
}

/** The boss's room. */
export interface RoomDef {
  /** Map.dbc id. */
  map: number;
  /** His spawn's facing. */
  facing: number;
  /** Where the raid waits before the pull when the playbook names no entrance (the room's main door). */
  entrance: Vec;
  /** The floor's height under his spot (feet), until the map's own floor is loaded. */
  floor: number;
  /** A height above every floor of the room that the floor is searched down from (feet). */
  probe: number;
  /** How far above the floor the views cut the room open (yd): the top view, and the 3D view. */
  cut: { top: number; view: number };
  /** Lines the editor's map draws. */
  lines: readonly RoomLine[];
  /** How high over the floor an enemy's cast bar hangs in 3D (yd). */
  castBarHeight: number;
  /** What one hears here (SoundAmbience.dbc, ZoneMusic.dbc ids; 0 none), and in its other places by their realm; absent: nothing. */
  sounds?: { ambience: number; music: number; realms?: Readonly<Record<string, { ambience: number; music: number }>> };
  /** The training's loading screen (an Interface path without ".blp"). */
  loadingScreen: string;
  /**
   * The floor's height at a point, the highest at most a step above `nearZ`; undefined off the floor.
   * Absent for a flat room: its units carry no height (decided 21 Nov 2026: a baked height field per room).
   */
  ground?: (x: number, y: number, nearZ: number) => number | undefined;
  /** Buildings that stand here in this fight but not in the map's own files (the two gunships, transports): the model, its place and heading. */
  buildings?: readonly { model: string; pos: readonly [number, number, number]; facing: number }[];
  /** What else stands here and may change with the fight (roomObjects.ts). */
  objects?: readonly RoomObject[];
}

/** A Light.dbc row in the place of the map's own (0: the map's own again), and from when and how long (ms of the world) it fades in. */
export interface SkyLight { light: number; from: number; fade: number }

export interface BossModule {
  /** The registry id: the playbook's `boss` and its file name (server/playbooks/<id>.json). */
  id: string;
  room: RoomDef;
  /** How long a preview of his fight runs at most (s of the run): past his Berserk, the pull countdown included. */
  cap: number;
  /**
   * A lab target (the training dummy, S1d), not a fight: the raid need not hold a tank, its first player pulls when no
   * tank does, and the training page does not offer it.
   */
  lab?: true;
  show: ShowDef;
  texts: BossTexts;
  /** The script's spell vocabulary, by name. */
  spells: Readonly<Record<string, number>>;
  /** His creatures by Unit.kind ("player" is the engine's own). */
  units: Readonly<Record<string, UnitDef>>;
  /** The AI's timer ids by name (boss.ai.timers), for `timer` conditions. */
  timers: Readonly<Record<string, number>>;
  /** The bars and warnings a boss mod shows of his fight (alerts.ts); absent for a lab target. */
  alerts?: AlertSet;
  /** Counts his script keeps, by name, for `counter` conditions. */
  counters: Readonly<Record<string, (world: World, boss: Unit) => number>>;
  /** The editor's words for each timer and counter, by name ("{spell:N}" takes the game's name). */
  conditionLabels: { timers: Readonly<Record<string, Words>>; counters: Readonly<Record<string, Words>> };
  /** His phase triggers; the engine's own are normal, countdown and pull. */
  triggers: readonly TriggerDef[];
  /** Burning ground now. */
  zones(world: World): Zone[];
  /** His and his creatures' channels and beams now, for the views (the players' own come by themselves). */
  links?(world: World): Link[];
  /** Who rides whom now, for the views: the rider's id to that of the unit (UnitDef.vehicle) in whose first seat he is. */
  rides?(world: World): Readonly<Record<number, number>>;
  /** The lights his script lays over the map's own (Map::SetZoneOverrideLight), in the order they came. */
  skies?(world: World): readonly SkyLight[];
  /** What stands where a zone burns, by the zone's spell (Mark.spell). */
  stands?: Readonly<Record<number, StandDef>>;
  /** Where he is shown this long (ms) before the pull: his way in, for the views alone (null: where he stands). */
  arrival?: (left: number) => { pos: Vec; z: number; facing: number } | null;
  /** The talk before the fight, up to the pull, and the ending after it is won (scene.ts), for the runs that play them. */
  intro?: SceneDef | ((world: World, start: SceneStart) => SceneDef);
  outro?: SceneDef | ((world: World, start: SceneStart) => SceneDef);
  /** The places of the fight, the room itself first; absent: only the room. */
  realms?: readonly RealmDef[];
  /**
   * Whether the bots' healers leave this aura of a player on for now, one they could cure: Rotface's Mutated Infection, whose end calls an
   * ooze where its bearer stands (healTarget.ts hasAuraToDispel). The human cures whom they like.
   */
  cureWaits?: (world: World, unit: Unit, aura: Aura) => boolean;
  /**
   * By how many percent of his health the bots' healers count a player lower than he is, for the damage he is sure to take (Professor
   * Putricide's Gaseous Bloat); healTarget.ts. Absent: nobody.
   */
  healFirst?: (world: World, unit: Unit) => number;
  /**
   * How far (yd) one player's debuff reaches his neighbours (Rotface's Vile Gas): bots whose place burns step to clear ground that keeps
   * this distance from every place given one by one (apart.ts).
   */
  apart?: number;
  /** Healers and ranged whose place burns, or lies out of range of the tank or the boss, take a clear one in range (withinRange.ts). */
  staysInRange?: true;
  /** Ground that burns next, which the moving rules keep clear of where they can (kite.ts). */
  burnsNext?: (world: World) => Zone[];
  /** The fronts the melee damage dealers keep out of with the playbook's "set behind" (fronts.ts frontPoint); absent: none. */
  fronts?(world: World): Front[];
  /**
   * The ms until the next hunters come that players run from (0 while new ones are not yet noticed), as players know from their timer; absent:
   * none come. Until then no spell begins that takes its caster among the enemies for longer (casters.ts: Killing Spree).
   */
  huntersIn?(world: World): number;
  /** Who is being run at now. */
  pursuits(world: World): Pursuit[];
  /** The moment's marks for the views (zones, lines). */
  marks(world: World): Mark[];
  /** His checks of a run, in the order the editor lists them. */
  checks: readonly CheckDef[];
  /** The unit kinds that are bosses beside him, shown as he is (the Blood Princes); whom the raid fights now is World.focus. */
  lords?: readonly string[];
  /** Whether this player cannot hurt this creature now, so that his bot leaves it alone (Putricide's Ooze and Gas Variable); absent: he always can. */
  harmless?(unit: Unit, target: Unit, world: World): boolean;
  /** Units about to appear, with their place, as the raid knows from the room (Putricide's Volatile Ooze): a reach rule sends its slots there already. */
  arriving?(world: World): { kind: string; pos: Vec; combatReach: number; shun?: true }[];
  /** A bite players have to give each other (rule "bite"). */
  bites?: BiteDef;
  /** What blocks the sight now (Sindragosa's Ice Tombs); absent: nothing in the room does. */
  covers?(world: World): readonly Cover[];
  /** Whether a spell of the one reaches the other past what blocks the sight (Spell::CheckCast's IsWithinLOSInMap, SPELL_FAILED_LINE_OF_SIGHT). */
  inSight?(world: World, a: Unit, b: Unit): boolean;
  /** What this player hides from now, and behind what (rule "shelter", with the rule's stacks); null: from nothing. */
  shelter?(world: World, unit: Unit, stacks: number): Shelter | null;
  /**
   * The boss this player fights, where there is one on each side (Halion in the physical realm and in the Twilight Realm); absent: the same
   * for everybody (world.ts bossUnit).
   */
  bossFor?(world: World, unit: Unit): Unit | undefined;
  /** What turns round a middle (rule "wheel") on this player's side; null: nothing does there. */
  wheel?(world: World, unit: Unit): Wheel | null;
  /**
   * Ground that does not burn but that this player neither walks through nor picks as a clear place while he leaves burning ground: before a
   * boss that cleaves and breathes, behind one that lashes his tail (Halion).
   */
  keepOff?(world: World, unit: Unit): Zone[];
  /** The one who holds the boss leaves burning ground on the line from the boss through his place, so that the boss does not turn (Halion's breath). */
  tankSlides?: true;
  /** Portals players step through (rules "portal" and "cross"). */
  portals?: PortalDef;
  /** What a human at the controls of one of the fight's creatures has on his bar. */
  drive?: DriveDef;
  /** What a human can click in the room. */
  use?: UseDef;
  /** The fight's own buffs a player can click off (BuffButton_OnClick), beside those of the players' spells. */
  clickedOff?: readonly number[];
  /** How the fight ended where it is not the boss's death (Valithria, healed to full); absent: world.ts fightOver's own answer. */
  over?(world: World): "boss" | "raid" | null;
  /**
   * Whether there is a floor to stand on at this place now, where that changes during the fight (the Frozen Throne's outer ring falls); absent:
   * room.ground alone says so. No bot walks or flees to a place without one.
   */
  footing?(world: World, at: Vec): boolean;
  /**
   * Where a player goes in place of his stage's order: who is out of the raid's room for now (inside Frostmourne) or has to leave where he
   * stands at once (`urgent`: the ring that is about to fall; he breaks off a channel for it); null: neither.
   */
  elsewhere?(world: World, unit: Unit): { spot: Vec; leash: number; urgent?: true } | null;
  /** Where a stage's place in the room lies now, if the fight moves the raid's formation (the Lich King's Defile). */
  placed?(world: World, at: Vec): Vec;
  /** The next point on a unit's way to a place it cannot walk straight to (round the Lich King's winter); null: straight there. */
  route?(world: World, unit: Unit, to: Vec): Vec | null;
  /** Auras whose holder cannot act (its bot does nothing). */
  incapacitating: readonly number[];
  /** Auras that turn a player against the raid for their time (a charm: Dominate Mind). */
  charms: readonly number[];
  /** The bodies' default kill order before the boss. */
  targets: readonly TargetRule[];
  /** The playbook's rule kinds this boss offers, by name. */
  mechanics: Readonly<Record<string, MechanicDef>>;
  /** The reactions a placement may name, by name. */
  reactions: Readonly<Record<string, ReactionDef>>;
  /** The tank who holds him (a placement's holdBoss) leads him off burning ground, so that the melee can stand about him (leadClear.ts). */
  leadsClear?: true;
  /** Some of his `fronts` hit everyone in them (Front.everyone), so that the raid leaves them (the habit "out-of-fronts", builtin.ts). */
  frontsHitAll?: true;
  /** What the bots do in his fight by the module's own code, in our words, for the editor's "built in" entry (src/tactics/builtins.ts). */
  fixed?: readonly FixedDef[];
  /** The parts of the fight as its players name them, in their order, for the editor's list (src/tactics/chapters.ts); absent: it has no such parts. */
  chapters?: readonly ChapterDef[];
  /** While this holds, a tank does not walk him back to his spot (a placement's holdBoss). */
  holdBlocked?: Condition;
  /** `at` undefined: at his own spawn point. */
  spawn: (world: World, at: Vec | undefined, facing: number) => Unit;
  /** The pull: he enters combat with `by`; the run's start (world.run.start) picks the start recipe. */
  engage(world: World, boss: Unit, by: Unit): void;
  /** His systems: `ai` runs before the bots, `effects` after the spell runner (scenario.ts systemsFor). */
  systems: { ai: readonly System[]; effects: readonly System[] };
  /** His hooks into the engine's rules (the registry puts them in hooks.ts's tables). */
  hooks?: { damage?: DamageHook; attacked?: AttackHook; died?: DeathHook; done?: DoneHook };
  starts: readonly StartDef[];
}
