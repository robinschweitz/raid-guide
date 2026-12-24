// The bots that cast through the spell runner (stage S1c, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md
// "In the fight"): a player of the raid whose class and role have a kit (character/specs.ts KITS) and a rotation
// (rotations.ts) is enabled at the scenario's start: S1's Fire Mage (mage:ranged) and, since S2c1, S2's Valdris
// (deathknight:tank, server/rotations/blood-dk.json) and, since S6c1, S6's Durgur (paladin:tank, server/rotations/prot-paladin.json, the
// guide's 969); the other bots stay on MODELS. Its decider is the rotation's
// decide() over its view (spells/view.ts). Where it stands and what it attacks stay the director's and bots.ts's (the
// playbook's spots, the kill order): bots.ts writes its aim every step (setAim), the target or why it holds. The human's
// character (unit.ai.controlled) is never enabled; every other bot fights by MODELS.
// S3's Khaonan (druid:healer, server/rotations/resto-druid.json, since S3c1) and, since S7c1, S7's Stalorent (priest:healer,
// server/rotations/disc-priest.json) heal through the runner; the other healers stay on MODELS. bots.ts aims them at healing
// (`{ heal: true }`), and each entry names its own target (rotation.ts EntryTarget): the chooser's pick inside the slot's pool
// (healTarget.ts), the run's main tank, the healer itself, the member to cure (by the entry's dispel type), or the member to shield
// (healTarget.ts shieldTarget, PB PriestActions.cpp l.83–107). decideFor builds one view per target and entry kind, lazily.
//
// Not built (S2 on): bots.ts's crowd controls stay outside the runner (no GCD, no cost); they end the runner's cast under
// way, as a new cast does (Unit::SetCurrentCastedSpell U l.3911–3912). Its interrupts go through the runner for a unit whose
// kit has the class interrupt (S2a3, runner.ts requestCast); the table's stay outside for the others. Facing and line of
// sight are not checked, as in the runner.

import { applyIccBuffToPet } from "./iccBuff.ts";
import type { Unit, World } from "./types.ts";
import { emit, inWorld } from "./world.ts";
import { enableCaster, enablePet, type Decider } from "./spells/runner.ts";
import { casterView, type CasterPart, type CasterView } from "./spells/view.ts";
import { decide, evaluate, withJudgement, type Decision, type EntryTarget, type Hold, type ResolvedEntry, type ResolvedRotation, type ViewOf } from "./rotation.ts";
import { defaultJudgement, JUDGEMENT_DEBUFFS } from "./character/providers.ts";
import { ROTATIONS } from "./rotations.ts";
import { dataGeneration, spellInfo } from "./spells/data.ts";
import { casterState } from "./spells/state.ts";
import { readingAuras } from "./spells/mods.ts";
import { isAreaSpell } from "./spells/cast.ts";
import { overThreat } from "./threatHold.ts";
import { bossOf } from "./bosses/index.ts";
import { heldByRules } from "./ownRules.ts";
import { beaconedTarget, cureOrder, type CureOrder, cureTargetIn, groupHealth, healProfileOf, healTarget, poolHealth, poolOfUnit, shieldTarget } from "./healTarget.ts";
import { SPECS, specKeyOf } from "./character/specs.ts";
import { petOf, summonPet } from "./pet.ts";
import { petDecider } from "./petAI.ts";

/**
 * What a caster bot aims at this step, or why it holds (written by bots.ts). `heal`: a healer that fights; its entries name their
 * own targets (rotation.ts EntryTarget), and an entry at the aim has none.
 */
export type Aim = { target: number } | { hold: Hold } | { heal: true };
export const setAim = (unit: Unit, aim: Aim): void => { unit.ai.aim = aim; };
export const aimOf = (unit: Unit): Aim => (unit.ai.aim as Aim | undefined) ?? { hold: "fight" };

/** The judgement a paladin casts for the playbook's buffs (a healer's Light, else Wisdom by default): its rotation's playbook-judgement entry (rotation.ts PLAYBOOK_JUDGEMENT). */
export const playbookJudgement = (world: World, unit: Unit): number =>
  JUDGEMENT_DEBUFFS[world.playbook?.buffs?.judgements?.[unit.name] ?? defaultJudgement(unit.role ?? "")].judgement;

/**
 * Enables every bot whose class and role have a rotation (runner.ts enableCaster checks its kit) and gives it its own copy; a rotation's
 * playbook-judgement entry (rotation.ts PLAYBOOK_JUDGEMENT, S6c1) casts the unit's judgement from the playbook's buffs (providers.ts defaultJudgement).
 */
export function enableCasters(world: World, rotations: Readonly<Record<string, ResolvedRotation>> = ROTATIONS): void {
  for (const unit of inWorld(world)) {
    if (unit.kind !== "player" || unit.ai.controlled || !unit.cls || !unit.role) continue;
    const rotation = rotations[specKeyOf(unit)];
    if (!rotation) continue;
    enableCaster(unit, world.time, world);
    // A hunter's pet is out at the pull (mod-playerbots' InitPet summons it, PB PlayerbotFactory.cpp l.1496–1627) and on the runner (S8a2
    // Task 7): its AI is petAI.ts's, its decider petDecider (casterDecider below).
    enableCompanion(world, unit);
    const judgement = playbookJudgement(world, unit);
    unit.ai.rotation = structuredClone(withJudgement(rotation, judgement));
    setAim(unit, { hold: "fight" });
  }
}

export function enableCompanion(world: World, unit: Unit): void {
  const kind = SPECS[specKeyOf(unit)]?.pet;
  if (!kind || petOf(world, unit)) return;
  const pet = summonPet(world, unit, kind, world.time);
  enablePet(world, pet, world.time);
  // Pet::AddToWorld's ICC zone buff (Pet.cpp l.84–95; iccBuff.ts), on the pet with its runner state.
  applyIccBuffToPet(world, pet, world.time);
}

/**
 * The runner's decider for an enabled bot: its hold, else its rotation's decision over its view; each noted in the stream. A pet's is its
 * AI's autocast (petAI.ts petDecider, S8a2 Task 7).
 */
export const casterDecider: Decider = (world, unit, at) => (unit.kind === "pet" ? petDecider(world, unit, at) : decideFor(world, unit, at, false));

/**
 * The runner's ask during the GCD (runner.ts spellRunner's offGcd): the same decision over the same view, in which the GCD's
 * spells are refused ("gcd") and a spell off the GCD may be chosen. mod-playerbots runs its engine at each AI update, not at the
 * GCD's end (PlayerbotAI::UpdateAI PB Bot/PlayerbotAI.cpp l.253–447, its next update after YieldThread's react delay, l.446): an
 * action is possible when CastSpellAction's CanCastSpell passes Spell::CheckCast(true) (PB Bot/PlayerbotAI.cpp l.3534), whose GCD
 * test reads the spell's StartRecoveryCategory (S l.5924, GlobalCooldownMgr::HasGlobalCooldown CharmInfo.cpp l.397–401), so Rune
 * Strike, Blood Tap and Empower Rune Weapon (category 0) pass during the GCD. Only a cast is noted: an ask that chooses nothing
 * writes no decision event (the waiting trace stays the GCD's end's).
 */
export const casterOffGcdDecider: Decider = (world, unit, at) => (unit.kind === "pet" ? null : decideFor(world, unit, at, true));

/**
 * How a rotation decision asks (combo trainer T1): `duringGcd`, the runner's off-GCD ask (casterOffGcdDecider); `askAt` and
 * `ignoreOwnCast`, the advisor's look ahead (advice.ts `next`: the castability when the caster is free, view.ts casterView).
 */
export interface DecisionMode { duringGcd: boolean; askAt?: number; ignoreOwnCast?: true;
  /**
   * The runner's off-GCD ask (decideFor), which keeps only a decision with an intent: during the GCD only an entry whose spell the GCD does
   * not hold can be chosen (a held one is refused "gcd" or "cooldown"), so those entries are asked first, and the whole rotation, with its
   * trace, only when one of them is chosen; its decision is then the same entry (the engine-speed criterion, 13 Dec 2026). Without a choice
   * the decision's trace is the probe's, which the runner does not read.
   */
  intentOnly?: true }
/** A rotation decision: why it holds, or the decision (null: during the GCD every entry's spell is held by it). */
export type DecisionResult = { hold: Hold } | { decision: Decision | null };

/**
 * The rotation's decision for `unit` at `at` with `aim` (combo trainer T1: the bots' and the advisor's one core). Pure: it builds the
 * views (which change nothing, view.ts) and asks rotation.ts decide; it writes nothing, emits nothing, draws no random number.
 */
export function rotationDecision(world: World, unit: Unit, rotation: ResolvedRotation, aim: Aim, at: number, mode: DecisionMode): DecisionResult {
  const aimed = "target" in aim ? world.units[aim.target] : undefined;
  // The playbook's threat hold (threatHold.ts) reads the aim's target only, an enemy: it holds every spell at it; its area share
  // the rotation's area spells (cast.ts isAreaSpell), which decide() passes over as mod-playerbots' ThreatMultiplier weighs an AoE
  // action 0 (PB Ai/Base/Strategy/ThreatStrategy.cpp l.25–30) and its engine takes the next action. A heal at a friend is never
  // held (S3c1): ThreatMultiplier weighs the bot's threat on its current target, an enemy (l.12–37), and a healer's aim names none.
  const hold: Hold | undefined = "hold" in aim ? aim.hold : aimed && overThreat(world, unit, aimed, false) ? "threat" : undefined;
  // Before the pull a bot that waits for the fight asks its entries before the pull (rotation.ts Entry.prePull) whose time has come; without
  // a cast among them it waits as before (the same hold, so a rotation without such entries decides exactly as it did).
  const prePullLeft = hold === "fight" && rotation.prePull ? prePullLeftOf(world, at) : undefined;
  if (hold && prePullLeft === undefined) return { hold };
  const result = decisionOf(world, unit, withoutHeld(world, unit, rotation), aimed, at, mode, prePullLeft);
  return prePullLeft !== undefined && !("decision" in result && result.decision?.intent) ? { hold: "fight" } : result;
}

/**
 * The ms left before the pull (17 Dec 2026): the run's countdown of a pull start (scenario.ts starter: the boss engaged at its end, or up to 3 s
 * later while the puller reaches his spot: 0 then) before the fight; undefined at any other time. A later start (a boss module's: storm,
 * spikes) has no time before the pull: its fight is already under way in the owner's chosen moment.
 */
export function prePullLeftOf(world: World, at: number): number | undefined {
  const run = world.run;
  if (!run || !run.counting || run.start !== "pull" || world.combatStart !== null) return undefined;
  return Math.max(0, run.countdownEnd - at);
}

/** Killing Spree 51690 and its 2 s, with the reaction time after it [I: 0.5 s]. */
const KILLING_SPREE = 51690, SPREE_TIME = 2500;
const huntersIn = (world: World): number => (world.boss ? bossOf(world.boss).huntersIn?.(world) ?? Infinity : Infinity);

/** The rotation without the spells the playbook's hold rules keep from this bot now (ownRules.ts heldByRules): their entries count as switched off. */
function withoutHeld(world: World, unit: Unit, rotation: ResolvedRotation): ResolvedRotation {
  const held = heldByRules(world, unit);
  if (!held.length || !rotation.entries.some((e) => held.includes(e.spell))) return rotation;
  return { ...rotation, entries: rotation.entries.map((e) => (held.includes(e.spell) ? { ...e, off: true } : e)) };
}

/** rotationDecision past its holds: the decision over the views; `prePullLeft` asks the entries before the pull (rotation.ts decide). */
function decisionOf(world: World, unit: Unit, rotation: ResolvedRotation, aimed: Unit | undefined, at: number, mode: DecisionMode, prePullLeft: number | undefined): DecisionResult {
  const duringGcd = mode.duringGcd;
  // During the GCD a spell the GCD holds is refused without its full check: planCast's order up to the GCD (S l.5901, l.5924)
  // is its cooldown, then the GCD (not casting and alive: the runner asks only then). The same answers, at a fraction of the cost.
  const held = duringGcd ? gcdHeld(unit, rotation.spells, at) : null;
  if (held && !rotation.entries.some((e) => !e.off && !held.has(e.spell))) return { decision: null };
  // During the GCD the off-GCD probe (decideFor: `intentOnly`) asks only the entries that may give an intent: not off, not held by the GCD, and
  // not on their cooldown (planCast refuses a spell whose cooldown runs at the ask's time, after only the checks that throw for a spell or target
  // the runner does not build). With none it has no intent: the decision of no entry, without a view.
  const probe = held && mode.intentOnly ? probeEntries(unit, rotation, held, mode.askAt ?? at) : null;
  if (probe?.length === 0) return { decision: { entry: null, intent: null, above: [] } };
  // One view per entry target, and per cure type and shield option (S7c1): `cure:<dispel types>`, `shield:<all|noTanks>`.
  const keyOf = (kind: EntryTarget, entry?: ResolvedEntry): string =>
    kind === "cure" ? `cure:${entry!.cures!.join("+")}` : kind === "shield" ? `shield:${entry?.noTanks ? "noTanks" : "all"}` : kind;
  // The members to cure in their order, read once for every cure type of the decision (the world does not change while it decides).
  let cures: CureOrder | undefined;
  const targetOf = (kind: EntryTarget, entry?: ResolvedEntry): number | null =>
    kind === "aim" ? aimed?.id ?? null
      : kind === "self" ? unit.id
        : kind === "mainTank" ? world.run?.mainTank ?? null
          : kind === "cure" ? cureTargetIn(world, unit, cures ??= cureOrder(world, unit), entry!.cures!)?.id ?? null
            : kind === "beaconed" ? beaconedTarget(world, unit)?.id ?? null
            : kind === "shield" ? shieldTarget(world, unit, { noTanks: entry?.noTanks === true })?.id ?? null
              // 17 Dec 2026: the fight's boss, alive (a healer's Shadowfiend; rotation.ts EntryTarget).
              : kind === "boss" ? inWorld(world).find((u) => u.kind === "boss" && u.alive)?.id ?? null
                : healTarget(world, unit)?.id ?? null;
  const areas = areaSpells(rotation.spells);
  // The pool's health for the count condition, once per decision and only for a rotation that reads it.
  const poolHp = readsPool(rotation.entries) ? poolHealth(world, unit) : undefined;
  // One view per entry target, built when an entry first reads it (a view changes nothing in the world, view.ts), with the
  // castability of that target's own spells. A rotation without targets reads one view, the aim's, as before S3c1.
  const views = new Map<string, CasterView>();
  const shared: { part?: CasterPart } = {};
  const ahead = { ...(mode.askAt !== undefined ? { askAt: mode.askAt } : {}), ...(mode.ignoreOwnCast ? { ignoreOwnCast: true as const } : {}) };
  const viewOf: ViewOf = (kind, entry) => {
    const key = keyOf(kind, entry);
    let view = views.get(key);
    // S7c1: the target's subgroup for a group count (Prayer of Healing), added to the view of a target that such an entry reads, once.
    const withGroup = (v: CasterView): CasterView => {
      if (v.groupHp === undefined && entry?.when.some((c) => c.kind === "membersBelow" && c.group)) v.groupHp = groupHealth(world, unit, v.target === null ? null : world.units[v.target] ?? null);
      return v;
    };
    if (view) return withGroup(view);
    const spells = rotation.spellsByTarget[kind];
    const target = targetOf(kind, entry);
    view = casterView(world, unit, target, at, held ? spells.filter((s) => !held.has(s)) : spells, { lazy: true, shared, botImmunity: true, ...ahead });
    if (held) for (const spell of spells) if (held.has(spell)) view.castable[spell] = (casterState(unit)!.cooldowns[spell] ?? 0) > at ? "cooldown" : "gcd";
    if (kind === "aim" && aimed && areas.length && overThreat(world, unit, aimed, true)) view.threatHeld = areas;
    // Killing Spree too while hunters come within it (22 Dec 2026): each of its teleports took the rogue back beside the Vengeful Shade it ran
    // from, whose blast then hit the whole raid; no player can cancel it (a negative spell: HandleCancelAuraOpcode, SpellHandler.cpp l.603).
    if (rotation.spells.includes(KILLING_SPREE) && huntersIn(world) < SPREE_TIME) view.threatHeld = [...(view.threatHeld ?? []), KILLING_SPREE];
    if (poolHp) view.poolHp = poolHp;
    views.set(key, view);
    return withGroup(view);
  };
  // One read of his aura effects for every view and condition (mods.ts readingAuras: nothing here changes the world; S3c1, the 30 s
  // criterion with Khaonan's views).
  return { decision: readingAuras(unit, () => {
    const profile = rotation.profiled ? healProfileOf(poolOfUnit(world, unit)) : undefined;
    if (probe) {
      const decision = decide(viewOf, { ...rotation, entries: probe }, profile, prePullLeft);
      if (!decision.intent) return decision;
    }
    return decide(viewOf, rotation, profile, prePullLeft);
  }) };
}

/**
 * Whether the entry's conditions hold over the view of `target` at `at` (combo trainer T2, the review's `fit` for a healer [ours; Fable,
 * 7 Dec 2026, Q3]): the view rotationDecision builds for an entry (the pool's health for a pool count, the target's subgroup for a group
 * count), at another target; a self entry reads the caster. Pure, as rotationDecision.
 */
export function entryFits(world: World, unit: Unit, rotation: ResolvedRotation, entryId: string, target: number, at: number): boolean {
  const entry = rotation.entries.find((e) => e.id === entryId);
  if (!entry) throw new Error(`entryFits: the rotation "${rotation.spec}" has no entry "${entryId}"`);
  const of = entry.target === "self" ? unit.id : target;
  const view = casterView(world, unit, of, at, [], { lazy: true });
  if (entry.when.some((c) => c.kind === "membersBelow" && !c.group)) view.poolHp = poolHealth(world, unit);
  if (entry.when.some((c) => c.kind === "membersBelow" && c.group)) view.groupHp = groupHealth(world, unit, world.units[of] ?? null);
  return readingAuras(unit, () => entry.when.every((c) => evaluate(view, c).holds));
}

function decideFor(world: World, unit: Unit, at: number, duringGcd: boolean): ReturnType<Decider> {
  const rotation = unit.ai.rotation as ResolvedRotation | undefined;
  if (!rotation) return null;
  // The human's character casts by his presses only (scenario.ts); his rotation is the advisor's (advice.ts, unit.ai.advisor).
  if (unit.ai.controlled) throw new Error(`${unit.name} is the human's character and holds ai.rotation: the runner would cast it for him (his rotation belongs in ai.advisor, advice.ts)`);
  const result = rotationDecision(world, unit, rotation, aimOf(unit), at, duringGcd ? { duringGcd, intentOnly: true } : { duringGcd });
  if ("hold" in result) { if (!duringGcd) note(world, unit, at, { entry: null, intent: null, above: [] }, result.hold); return null; }
  const decision = result.decision;
  if (!decision) return null;
  if (!duringGcd || decision.intent) note(world, unit, at, decision);
  return decision.intent;
}

function probeEntries(unit: Unit, rotation: ResolvedRotation, held: ReadonlySet<number>, at: number): ResolvedEntry[] {
  const cooldowns = casterState(unit)!.cooldowns;
  return rotation.entries.filter((e) => !e.off && !held.has(e.spell) && !((cooldowns[e.spell] ?? 0) > at));
}

/** Whether a rotation's entries read the pool's health (a membersBelow without `group`), kept per entry list. */
const READS_POOL = new WeakMap<readonly ResolvedEntry[], boolean>();
function readsPool(entries: readonly ResolvedEntry[]): boolean {
  let reads = READS_POOL.get(entries);
  if (reads === undefined) READS_POOL.set(entries, (reads = entries.some((e) => e.when.some((c) => c.kind === "membersBelow" && !c.group))));
  return reads;
}

/** A rotation's area spells (cast.ts isAreaSpell), kept per spell list. */
const AREAS = new WeakMap<readonly number[], number[]>();
function areaSpells(spells: readonly number[]): number[] {
  let areas = AREAS.get(spells);
  if (!areas) AREAS.set(spells, (areas = spells.filter((s) => isAreaSpell(spellInfo(s)))));
  return areas;
}

/** The spells whose StartRecoveryCategory's GCD runs at `at` (castable.ts planCast's "gcd" test). */
function gcdHeld(unit: Unit, spells: readonly number[], at: number): Set<number> {
  const gcd = casterState(unit)!.gcd, categories = gcdCategories(spells), held = new Set<number>();
  for (let k = 0; k < spells.length; k++) if ((gcd[categories[k]!] ?? 0) > at) held.add(spells[k]!);
  return held;
}
/** Each spell's StartRecoveryCategory, kept per spell list while the data stays (data.ts dataGeneration). */
const GCD_CATEGORIES = new WeakMap<readonly number[], { generation: number; categories: readonly number[] }>();
function gcdCategories(spells: readonly number[]): readonly number[] {
  const generation = dataGeneration();
  let kept = GCD_CATEGORIES.get(spells);
  if (!kept || kept.generation !== generation) GCD_CATEGORIES.set(spells, (kept = { generation, categories: spells.map((s) => spellInfo(s).cast.gcdCategory) }));
  return kept.categories;
}

/** One decision event per cast; while it waits, one when the entries' reasons (not their values) change. */
function note(world: World, unit: Unit, at: number, d: Decision, hold?: Hold): void {
  const key = JSON.stringify([d.entry, hold ?? null, d.above.map((a) => [a.entry, "off" in a ? "off" : "refused" in a ? a.refused : "queued" in a ? "queued" : "held" in a ? "held" : a.cond])]);
  if (!d.intent && unit.ai.lastDecision === key) return;
  unit.ai.lastDecision = d.intent ? null : key;
  emit(world, { e: "decision", unit: unit.id, at, entry: d.entry, ...(d.intent ? { spell: d.intent.spell, target: d.intent.target } : {}), ...(hold ? { hold } : {}), above: d.above });
}
