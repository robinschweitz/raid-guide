// A training run: the raid, the boss on the owner's spot, a start point, the countdown and the pull.
// It mirrors the module's StartCountdown / PlaceForStart / BeginWhenReady / BeginRun.

import { addUnit, createWorld, emit, inWorld, type System } from "./world.ts";
import type { Unit, World } from "./types.ts";
import { entranceOf, type Playbook } from "./playbook.ts";
import { angleTo, dist, offset, type Vec } from "./geometry.ts";
import { addThreat, aggroRange, ENGAGE, expireAuras, isUnattackable, threatUpdates } from "./combat.ts";
import { movementWith } from "./movement.ts";
import { bossOf } from "./bosses/index.ts";
import { isLord, startOf, type BossModule } from "./boss.ts";
import { beginScene, resting, sceneOf, sceneSystem } from "./scene.ts";
import { assign, boss, director, newRunState, planFor } from "./director.ts";
import { bots, TAUNT } from "./bots.ts";
import { enableCaster, spellRunner } from "./spells/runner.ts";
// After the runner (areaAura.ts's kill hook first): the raid buff system wraps it (raidBuffs.ts unitDied).
import { initRaidBuffs, raidBuffs } from "./raidBuffs.ts";
import { HUMAN_SPECS, KITS, SPECS, specKeyOf } from "./character/specs.ts";
import { casterDecider, casterOffGcdDecider, enableCasters, enableCompanion } from "./casters.ts";
import { clientCastAdvice, enableAdvisor } from "./advice.ts";
import { coach } from "./coach.ts";
import type { ResolvedRotation } from "./rotation.ts";
import { raidOf, sizedBook, sizeOf } from "./raid.ts";
import { checkBuiltins } from "./builtin.ts";
import { checkHealPools } from "./healTarget.ts";
import { checkRaidBuffs } from "./raidChoices.ts";
import { checkHeroismRules } from "./heroism.ts";
import { checkDivineSacrificeRules } from "./divineSacrifice.ts";
import { checkPriestRules } from "./priestRules.ts";
import { checkOwnRules } from "./ownRules.ts";
import { moduleDamageSchools } from "./combat.ts";
import { sheetMemo } from "./character/sheet.ts";
import { receivedInput } from "./character/received.ts";
import { lookFor } from "../training/Looks.ts";
import { petAI } from "./petAI.ts";
import { gearTierOf } from "../training/Gear.ts";
import { applyIccBuffToPlayers, iccBuffOf } from "./iccBuff.ts";
import { applyConsumables, drinkPotions } from "./consumables.ts";
// The temporary summons (summons.ts) and their totem layer (totems.ts registers it at import), 17 Dec 2026.
import { summons } from "./summons.ts";
import "./totems.ts";
// The guardians' layer (guardians.ts registers it at import), 17 Dec 2026.
import "./guardians.ts";

/** A run's start: "pull" (the engine's) or one of the boss module's starts. */
export type Start = string;

export interface ScenarioOptions {
  seed: number;
  start: Start;
  difficulty: World["difficulty"];
  /** The server the run follows (World.profile). */
  profile: World["profile"];
  playbook: Playbook;
  /** The slot a human plays (e.g. "mt"); its unit is moved and fought by input, not by the bots. */
  controlled?: string;
  /**
   * The human's class within the slot (a slot shared by classes: healers holds Stalorent the priest and Khaonan the druid), S3c2
   * [Fable, 30 Nov 2026, decision 2]: the slot's first member of that class. Absent: the slot's first member (S2c2). A class the slot
   * does not hold is an error naming slot and class.
   */
  controlledClass?: string;
  /**
   * The human's spec within the slot and class (the start page's spec choice, its `spec=`): the slot's first member of controlledClass whose
   * spec (specs.ts SpecDef.spec, the member's or its pair's default) has this name. Needs controlledClass; absent: any spec of the class. A
   * spec the slot's members of the class do not have is an error naming slot, class and spec.
   */
  controlledSpec?: string;
  /**
   * The bots that cast through the spell runner (casters.ts; S1: the Fire Mage). On unless false (S1c's declared change,
   * docs/superpowers/plans/2026-11-23-spell-runner-s1c.md Task 8); false keeps every bot on its model, as before S1c
   * (the reference runs' check, tools/golden.ts --no-casters).
   */
  casters?: boolean;
  /** The raid's flasks, food and potions (consumables.ts, 20 Dec 2026): the product's runs have them; absent: none, as the reference and golden runs. */
  consumables?: boolean;
  /** The talk before the fight and the ending after it (scene.ts), for a run from the pull; absent: the fight alone. */
  scenes?: boolean;
  /** The rotations by KITS key (S1d's editor passes the one being edited); absent: rotations.ts ROTATIONS. */
  rotations?: Readonly<Record<string, ResolvedRotation>>;
  /** Called with the run's own playbook once it is checked, before anything of the run reads it (liveRun.ts). */
  onBook?: (book: Playbook, world: World) => void;
}



const vec = (pair: [number, number]): Vec => ({ x: pair[0], y: pair[1] });

/**
 * Whether the human has pulled before the timer is up: he struck one of the bosses or walked into his aggro range (Creature::GetAggroRange).
 * Not while he is still on his way in, cannot be touched (SceneDef.untouchable) or is one who attacks of himself (SceneDef.attacks). [I] Nor by standing where the playbook has him
 * wait (the owner's places for Lord Marrowgar's tanks are within his range). The bots keep to their places.
 */
function pulledEarly(world: World, run: NonNullable<World["run"]>): boolean {
  const module = bossOf(world.boss!);
  if (run.start !== "pull" || module.arrival || typeof module.intro === "object" && module.intro.attacks || run.scene && !run.scene.over && sceneOf(world, module, run.scene).untouchable) return false;
  const human = inWorld(world).find((u) => u.kind === "player" && u.ai.controlled === true);
  if (!human?.alive || isUnattackable(human)) return false;
  // On the way in (placeSpot, "pull") his spot is where he pulls, not where he waits.
  const order = run.orders[human.id], spot = order?.why.kind === "pull" && order.why.runs ? undefined : order?.spot;
  return inWorld(world).some((u) => isLord(module, u.kind) && u.alive && !u.raidUnit
    && (u.threat[human.id] !== undefined || dist(human.pos, u.pos) <= aggroRange(u, human) && !(spot && dist(spot, u.pos) <= aggroRange(u, human))));
}

/** The countdown, the wait for the puller, and the pull at 0. */
const starter: System = (world) => {
  const run = world.run, b = boss(world);
  if (!run || !b || !run.counting) return;
  const left = Math.ceil((run.countdownEnd - world.time) / 1000);
  // A talk before the fight goes on through the countdown; only its last seconds are counted.
  if (left > 0 && left !== run.announced && left * 1000 <= startOf(bossOf(world.boss!), run.start).countdown) { run.announced = left; emit(world, { e: "countdown", left }); }
  if (world.time < run.countdownEnd && !pulledEarly(world, run)) return;
  const puller = run.puller === null ? null : world.units[run.puller]!;
  // The taunt waits for a puller still a step short of its spot, for up to 3 s (BeginWhenReady).
  const order = puller ? run.orders[puller.id] : null;
  // One who runs in pulls as he comes into the aggro range of one of the bosses (Creature::GetAggroRange).
  const runsIn = order?.why.kind === "pull" && order.why.runs === true;
  const there = !puller || !order || (runsIn ? inWorld(world).some((u) => isLord(bossOf(world.boss!), u.kind) && u.alive && !u.raidUnit && dist(puller.pos, u.pos) <= aggroRange(u, puller)) : dist(puller.pos, order.spot) <= 2);
  if (run.start === "pull" && puller && !puller.ai.controlled && !there && run.waited < 3000) { run.waited += world.step; return; }
  run.counting = false;
  if (world.time < run.countdownEnd) return; // the bosses' own checks find who it was
  // A human puller pulls himself: he attacks, taunts, or walks into the aggro range (marrowgarAI).
  if (!puller || puller.ai.controlled) return;
  // The tank's taunt at the pull; a player without one (a mage pulling the lab's dummy) simply attacks.
  const taunt = TAUNT[puller.cls ?? ""];
  if (run.start === "pull" && taunt !== undefined && !b.raidUnit) emit(world, { e: "spell", unit: puller.id, spell: taunt, target: b.id });
  bossOf(world.boss!).engage(world, b, puller);
  // The pull's taunt ignores redirects (MatchUnitThreatToHighestThreat TM l.531).
  if (!b.raidUnit) addThreat(b, puller, 1000, ENGAGE);
};

/**
 * A run's systems in their order: every creature's ThreatManager::Update (combat.ts threatUpdates) before the creatures' AI,
 * as Creature::Update has it (Creature.cpp l.793, l.899); the boss's AI before the bots, his effects after the spell runner. The
 * spell runner (S1, src/engine/spells/runner.ts) comes before expireAuras, so a DoT's last tick lands
 * before its aura ends; its decider is casters.ts casterDecider, for the bots buildScenario enables. The raid's buffs (raidBuffs.ts,
 * S5a3) map after the runner, as an aura's UpdateTargetMap runs in its owner's update. The pets' AI (petAI.ts, S8a2 Task 6) after the
 * runner: an owner's cast sends his pet at once (OwnerAttacked); without pets it does nothing. The summons' timers and the totems' updates
 * (summons.ts, 17 Dec 2026) after the pets and before the raid's buffs, so that a totem gone this step leaves the next map. The combo trainer's coach (coach.ts, T1)
 * last: it reads the world as the step leaves it, the world the HUD draws.
 * The runner's advise (advice.ts clientCastAdvice, T2) puts the combo trainer's advice into the stream with each client cast.
 * `scenes`: the run plays the talk and the ending (ScenarioOptions.scenes).
 * `coach: false` (tests only) leaves out the coach and the advise: the run is the same (purity).
 */
export const systemsFor = (module: BossModule, opts: { coach?: boolean; scenes?: boolean } = {}): readonly System[] => {
  const coached = opts.coach !== false;
  const systems = [starter, director, threatUpdates, ...module.systems.ai, bots, drinkPotions, spellRunner(casterDecider, casterOffGcdDecider, coached ? clientCastAdvice : undefined), petAI, summons, raidBuffs, ...module.systems.effects, expireAuras, movementWith(module.room.ground), ...(coached ? [coach] : [])];
  if (!opts.scenes || !module.intro && !module.outro) return systems;
  // The scenes before and after the fight (scene.ts): while an ending rests, nothing else runs.
  return [sceneSystem(module), ...systems.map((system): System => (world) => { if (world.run?.scene === undefined || !resting(world, module)) system(world); })];
};

const ruleIsOf = (r: { difficulty?: "normal" | "heroic"; size?: 10 | 25 }, difficulty: World["difficulty"]): boolean =>
  (r.difficulty === undefined || (r.difficulty === "heroic") === difficulty.endsWith("h")) && (r.size === undefined || r.size === sizeOf(difficulty));

/**
 * The playbook as a run of this mode reads it: its own copy, checked. The run's options are checked by buildScenario; liveRun.ts takes a changed
 * playbook into a run under way with it.
 */
export function runBook(playbook: Playbook, difficulty: World["difficulty"]): Playbook {
  // The playbook as a run of this size reads it (raid.ts sizedBook: the 25-player modes take raid25 and buffs25).
  const book = structuredClone(sizedBook(playbook, sizeOf(difficulty)));
  // A mechanic rule for the other raid size is not of this run (Mechanic.size); every rule's reader sees only what holds.
  if (book.mechanics) book.mechanics = book.mechanics.filter((m) => {
    if (m.size !== undefined && m.size !== 10 && m.size !== 25) throw new Error(`playbook "${book.boss}": mechanic "${m.id}": size ${JSON.stringify(m.size)} is not 10 or 25`);
    return m.size === undefined || m.size === sizeOf(difficulty);
  });
  // What is switched off, or is for the other mode, is in no run. A Heroism rule switched off means none: not the raid's own instead of it.
  if (book.mechanics?.some((m) => m.kind === "heroism" && m.off) && !book.mechanics.some((m) => m.kind === "heroism" && !m.off)) book.without = [...(book.without ?? []), "raid-heroism"];
  if (book.mechanics) book.mechanics = book.mechanics.filter((m) => !m.off);
  if (book.rules) book.rules = book.rules.filter((r) => !r.off);
  if (book.targets) book.targets = book.targets.filter((t) => !t.off && ruleIsOf(t, difficulty));
  checkBuiltins(book);
  // The healer slots' pools (healTarget.ts): a malformed one is the playbook's error before any bot reads it.
  checkHealPools(book);
  // The playbook's raid buff choices (raidChoices.ts, S5b): a name or choice this raid cannot make is the playbook's error.
  checkRaidBuffs(book, sizeOf(difficulty));
  // The playbook's heroism rules (heroism.ts, S5b): an unknown stage or a health outside 1–99 is the playbook's error.
  checkHeroismRules(book);
  // The playbook's Power Infusion and Pain Suppression rules (priestRules.ts, S7c1): the same checks, and a target that is a slot or mainTank.
  checkPriestRules(book);
  // The owner's own rules (ownRules.ts): a name the boss module or the playbook lacks is the playbook's error.
  checkOwnRules(book);
  // The playbook's Divine Sacrifice rules (divineSacrifice.ts, S6c1): the same checks.
  checkDivineSacrificeRules(book);
  return book;
}

export function buildScenario(options: ScenarioOptions): { world: World; systems: readonly System[] } {
  const world = createWorld({ seed: options.seed, difficulty: options.difficulty, profile: options.profile });
  const book = runBook(options.playbook, options.difficulty);
  options.onBook?.(book, world);
  world.playbook = book;
  world.boss = book.boss;
  const module = bossOf(book.boss);
  // The ICC zone buff's ranks (iccBuff.ts): before any pet is summoned (Pet::AddToWorld adds it, casters.ts enableCompanion).
  if (module.room.map === 631) world.iccBuff = iccBuffOf(options.profile, options.difficulty);
  // The school of every damage spell of the fight's module, a model hit's data (combat.ts moduleDamageSchools, S6c1 Task 9b): a missing
  // one is an error here, never at the hit.
  moduleDamageSchools(module);
  const startDef = startOf(module, options.start);
  const spot = vec(book.middle), gate = entranceOf(book, module.room);
  // He faces his spawn's way, whatever entrance the playbook names: the entrance only says where the
  // raid waits and the puller comes from.
  // At the pull he stands where the game has him; a later start has him at the playbook's middle, where the raid fights him.
  const b = module.spawn(world, options.start === "pull" ? undefined : spot, module.room.facing);
  // The playbook's raid (raid.ts), or the ten of before; each with its character sheet (character/sheet.ts:
  // its race from its look, its gear and talents by class and role; in ICC, map 631, Chill of the Throne).
  // Each player's raid subgroup (Group::SubGroup): five per group in the raid's order [Fable, 25 Nov 2026, decision 2]. recording.ts
  // frameOf does not write it, so the frames stay as they were.
  // The received buffs are an input of the sheet (character/received.ts, S5a2): every player starts from its own sheet; the raid's
  // composition gives the received sets once everyone stands where the start has them (raidBuffs.ts initRaidBuffs, S5a3).
  const gear = gearTierOf(options.difficulty);
  const players: Unit[] = raidOf(book, { tank: module.lab !== true }, sizeOf(options.difficulty)).map((r, index) => {
    // The member's spec (raid.ts RaidMember.spec) goes to the unit and its sheet only when given: absent, the pair's default.
    const spec = r.spec !== undefined ? { spec: r.spec } : {};
    // The mode's gear (training/Gear.ts gearTierOf: item level 264 in the heroic modes; absent, the premade's own).
    const sheet = sheetMemo(receivedInput({ cls: r.cls, role: r.role, ...spec, race: lookFor(r.name, r.cls).race, icc: module.room.map === 631, ...(gear ? { gear } : {}) }, []));
    const unit = addUnit(world, { kind: "player", name: r.name, role: r.role, cls: r.cls, ...spec, level: sheet.level, pos: gate, maxHp: sheet.maxHealth, sheet });
    unit.group = Math.floor(index / 5) + 1;
    unit.received = [];
    return unit;
  });
  const run = newRunState(world, options.start);
  world.run = run;
  if (options.consumables) world.consumables = true;
  if (options.scenes && options.start === "pull") run.scenes = true;
  assign(world, book, run);
  // The puller: the first member of the first tank slot (PullTank).
  const tankSlot = book.slots.find((s) => s.who.role === "tank");
  const tank = tankSlot ? run.members[tankSlot.id]?.[0] ?? null : null;
  // A lab target (BossModule.lab) is pulled by the raid's first player when no tank is there to.
  run.puller = tank ?? (module.lab ? players[0]?.id ?? null : null);
  run.mainTank = tank;
  if (options.controlled) {
    const members = run.members[options.controlled] ?? [];
    const cls = options.controlledClass;
    const spec = options.controlledSpec;
    if (spec !== undefined && cls === undefined) throw new Error(`the human's spec ${spec} needs his class (controlledSpec without controlledClass)`);
    const human = cls === undefined ? members[0] : members.find((id) => world.units[id]!.cls === cls && (spec === undefined || SPECS[specKeyOf(world.units[id]!)]!.spec === spec));
    if (cls !== undefined && human === undefined) throw new Error(`the slot ${options.controlled} holds no ${spec === undefined ? "" : `${spec} `}${cls} for the human (controlledClass${spec === undefined ? "" : ", controlledSpec"})`);
    if (human !== undefined) {
      const unit = world.units[human]!;
      unit.ai.controlled = true;
      // The human's character casts through the spell runner with its kit and no rotation (casters.ts casterDecider decides
      // nothing without one): its presses come through clientInput.ts (S2c2 Task 4). A class and role without a kit (specs.ts
      // KITS: S2 builds the Blood Death Knight, S1 the Fire Mage, S3 the Restoration Druid), or whose human HUD is not built (specs.ts
      // HUMAN_SPECS), plays without spells: it moves, and nothing else.
      // His rotation goes to the combo trainer's advisor (advice.ts), never to ai.rotation (the runner would cast it).
      if (KITS[specKeyOf(unit)] && HUMAN_SPECS.has(specKeyOf(unit))) {
        enableCaster(unit, world.time, world);
        enableCompanion(world, unit);
        enableAdvisor(world, unit, options.rotations);
      }
    }
  }
  // The spell runner's bots (casters.ts): after the human's slot is known, which enableCasters skips.
  if (options.casters !== false) enableCasters(world, options.rotations);
  // The ICC zone buff on every runner player (OnPlayerEnter, iccBuff.ts), its maximum health folded before initRaidBuffs fills the health.
  applyIccBuffToPlayers(world, world.time);
  applyConsumables(world, world.time);

  if (options.start === "pull") {
    // The raid waits at the entrance in rows of five facing him (PlaceForStart).
    const toBoss = angleTo(gate, spot);
    players.forEach((p, i) => {
      // Two yards apart across the way in: the doorway is narrow.
      p.pos = offset(offset(gate, toBoss + Math.PI, Math.floor(i / 5) * 2.5), toBoss + Math.PI / 2, ((i % 5) - 2) * 2);
      p.facing = toBoss;
    });
    // Then everyone stands where the pull timer's stage has them (the owner's chosen start, decided
    // before the timer: decided 22 Nov 2026); a slot with no spot of its own there ("stay", none)
    // keeps its place in the rows.
    run.stage = null;
    // The timer first: where the tanks who run in wait hangs on how long it still runs (director.ts placeSpot, "pull").
    run.countdownEnd = world.time + startDef.countdown;
    directorOnce(world);
    for (const p of players) {
      const order = run.orders[p.id];
      if (!order) continue;
      p.pos = { ...order.spot };
      p.facing = angleTo(p.pos, b.pos);
    }
  } else {
    // A later start: he faces his tanks' spot, everyone stands where that moment has them.
    const tankPlace = book.phases.find((p) => p.when === "normal")?.places[tankSlot?.id ?? ""];
    if (tankPlace?.at) b.facing = angleTo(spot, vec(tankPlace.at));
    run.stage = null;
    directorOnce(world);
    for (const p of players) {
      const order = run.orders[p.id];
      if (order) { p.pos = { ...order.spot }; p.facing = angleTo(p.pos, b.pos); }
    }
    run.countdownEnd = world.time + startDef.countdown;
  }
  // A room with a floor (RoomDef.ground): everyone stands on it from the start, searched from above.
  const ground = module.room.ground;
  if (ground) for (const unit of inWorld(world)) unit.z = ground(unit.pos.x, unit.pos.y, module.room.probe) ?? module.room.floor;
  // The raid's buffs and their area auras, and the boss debuffs, from its composition (raidBuffs.ts, S5a3–S5a4): health and mana full
  // after them.
  initRaidBuffs(world);
  run.nextTick = 0;
  if (run.scenes && module.intro) {
    beginScene(world, module, "intro", b);
    const scene = sceneOf(world, module, run.scene!);
    run.countdownEnd = world.time + (scene.attacks ? Math.max(startDef.countdown, scene.length) : scene.length + startDef.countdown);
  }
  return { world, systems: systemsFor(module, { scenes: run.scenes === true }) };
}

/** One director pass with the stage chosen at once (a start places everyone before time runs). */
function directorOnce(world: World): void {
  const run = world.run!, b = boss(world)!, book = world.playbook!;
  run.nextTick = 0;
  director(world);
  for (const unit of inWorld(world)) if (unit.kind === "player") run.orders[unit.id] = planFor(world, run, book, b, unit);
}
