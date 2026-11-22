// The spell runner (stage S1, docs/superpowers/specs/2026-11-22-spell-runner-s1-design.md): a player's
// casts as AzerothCore runs them, with exact millisecond times inside the engine's 50 ms step. A unit
// casts once enableCaster has given it the state; what it casts comes from the decider (S1c: the
// rotation's decide()), asked at the exact moment the caster is free again. This models a player without
// latency. The stream's events keep the step's time stamp (emit); the times inside are exact.
//
// AzerothCore's order (S = Spells/Spell.cpp):
// - Spell::prepare (S l.3564–3826): the cost is taken now and kept (m_powerCost, S l.3659); the checks
//   (CheckCast strict: target, cooldown, GCD S l.5924, range, power); no cast time while moving
//   (S l.3688–3698); an instant casts at once (S l.3819); then the GCD (S l.3821).
// - Spell::_cast at the cast's end (S l.3931–4237): CheckCast again for a spell with a cast time (S l.3990,
//   range with its tolerance S l.7377–7379, power); the targets with the hit roll and the travel time
//   (SelectSpellTargets, AddUnitTarget S l.2460–2478); the power (TakePower S l.5504–5570); the cooldown
//   (SendSpellCooldown); the launch phase (HandleLaunchPhase S l.8617–8770: per school-damage effect its
//   value, damage done and damage taken, EffectSchoolDMG SpellEffects.cpp l.676–687; then one crit roll
//   per target).
// - Spell::DoAllEffectOnTarget at the arrival (S l.2623–2960): a target that died in flight takes nothing
//   (S l.2663); the aura effects first (DoSpellHitOnUnit S l.3091–3340), then the damage: crit bonus,
//   resist (CalculateSpellDamageTaken U l.1511–1653), dealt, threat.
// The launch, the hits, triggered casts and DoT ticks are cast.ts's, their procs procs.ts's; this file is the loop.
//
// Order within one millisecond, our own deterministic choice: DoT ticks first, then aura expiry, cast ends,
// missiles, the delayed queue, decisions; within a kind by unit id, then by the unit's own order (its auras as
// held, its missiles as launched). Ticks first, so that a reapply landing on a tick's millisecond does not
// swallow that tick; expiry after them, as Unit::_UpdateSpells removes an expired aura after its update ticked it
// (U l.3780–3790).
// AzerothCore differs within one update: Map::Update runs the players before the creatures (Map.cpp
// l.441–457) and a unit's spell events before its aura updates (U l.517), so a missile landing in the
// same update as a tick can reset the DoT's timer before the tick.
//
// A channel (Evocation; Spell.cpp, SpellEvent::Execute S l.8526–8590):
// - Spell::prepare casts an instant at once only from the generic container (S l.3817); a channel is in
//   CURRENT_CHANNELED_SPELL (GetCurrentContainer S l.8298–8308), so it is cast by its SpellEvent, added 1 ms on
//   (S l.3628): Spell::update in SPELL_STATE_PREPARING with its timer 0 calls cast(true), without a second CheckCast
//   (S l.4578–4591). The runner runs that update at its exact ms, 1 ms after the prepare (AzerothCore: the caster's
//   next update). The GCD is the prepare's (S l.3821), the cost, cooldown and launch the cast's (S l.4072–4090).
// - handle_immediate starts the channel (S l.4243–4266, cast.ts startChannel); the caster stays in it until its timer
//   runs out (Spell::update SPELL_STATE_CASTING S l.4593–4615), then Spell::finish takes the cast's spell mods
//   (S l.4713–4716) and the caster is free. The aura's own duration ends it at the same ms (S l.3307–3309).
// - Moving (Unit::UpdatePosition U l.15709 → RemoveAurasWithInterruptFlags(AURA_INTERRUPT_FLAG_MOVE) U l.5268–5280,
//   for a channel in SPELL_STATE_CASTING whose ChannelInterruptFlags hold it) interrupts it: Spell::cancel in
//   SPELL_STATE_CASTING (S l.3853–3878) removes its aura from each hit target with AURA_REMOVE_BY_CANCEL and takes the
//   spell mods; the GCD stays (CancelGlobalCooldown is the PREPARING state's, S l.3841–3842). In PREPARING, moving does
//   not cancel it (S l.4566–4575 needs a cast timer; U l.5271 the CASTING state). The other ChannelInterruptFlags (a
//   player's own cast, talking, using, attacking) are not raised in S1: the decider is not asked during a channel.
// - Death cancels it in either state (Unit::setDeathState → InterruptNonMeleeSpells U l.11200–11201, before
//   RemoveAllAurasOnDeath l.11205): combat.ts kill calls cast.ts cancelCast through spells/hooks.ts castHooks.

import "./scripts/mage.ts";
import type { Unit, World } from "../types.ts";
import { emit, inWorld, type System } from "../world.ts";
import { removeAuraEntry } from "../combat.ts";
import { isAttackable, unitDef } from "../units.ts";
import { AURA_EFFECTS, EFFECT, hasAttr, procOf, recordOf, scriptNameOf, scriptNamesOf, spellInfo, type ProcEntry, type SpellInfo } from "./data.ts";
import { requireScript } from "./hooks.ts";
import { AURA, auraKey } from "./mods.ts";
import { KITS } from "../character/specs.ts";
import type { CastContext } from "./mods.ts";
import { castTimeOf, gcdOf, powerCostOf } from "./damage.ts";
import { casterState, type CasterState } from "./state.ts";
import { auraOnCaster, cancelCast, castTriggered, checkCastable, checkChannelCastTime, checkEffects, inRange, isChanneled, isMoving, land, launch, takesUnitTarget, targetKind, tick, type TriggerAura } from "./cast.ts";
import { canMeet, checkProcAura, procFlagsOf, scriptOf } from "./procs.ts";
import { removeSpellMods } from "./auras.ts";

export { casterState, type CasterState } from "./state.ts";

const f = Math.fround;

/** What the caster wants to cast next. */
export interface Intent { spell: number; target: number }
/** The caster's choice at time `at`, or null to wait (asked again next step). Pure in S1c. */
export type Decider = (world: World, unit: Unit, at: number) => Intent | null;

/**
 * Gives a player the runner's state and its mana (the sheet's), so it casts from `at` on. Its kit (KITS by
 * class and role) is checked here: a kit spell with an effect the runner does not build is an error now,
 * not at its first cast.
 */
export function enableCaster(unit: Unit, at = 0): void {
  if (!unit.sheet) throw new Error(`${unit.name} has no sheet; the runner needs one`);
  const kit = KITS[`${unit.cls}:${unit.role}`];
  if (!kit) throw new Error(`${unit.name} (${unit.cls}:${unit.role}) has no kit in src/engine/character/specs.ts KITS; the runner cannot cast for it`);
  checkKit(unit, kit);
  unit.maxPower = unit.sheet.maxMana;
  unit.power = unit.sheet.maxMana;
  const state: CasterState = { gcd: {}, cooldowns: {}, casting: null, readyAt: at, missiles: [], queue: [], eventOffset: 0, lastSpend: -1e9, regenAt: at, regenFraction: 0, log: [] };
  unit.ai.caster = state;
}

/**
 * The kit's check at enable (S1b Task 10): what a fight would find not built is an error now, naming the aura or the
 * spell, not at the first proc of a rare aura. It walks what the caster can cast:
 * - the kit's spells, cast by the decider; the spells the scripts of every spell and aura below declare they cast
 *   (hooks.ts AuraScript.casts and SpellScript.casts, scripts/casts.ts), triggered; the triggers of all of them
 *   (TRIGGER_SPELL effects, PERIODIC_TRIGGER_SPELL auras), triggered;
 * - the auras that can proc from them (procs.ts canMeet): the sheet's passive auras and the auras of those spells, with
 *   a proc entry whose flags meet the flags their events raise on that holder (procFlagsOf: done on the caster, taken on
 *   the caster for its self spells and on the target for the rest), of a school and family one of the spells has. Their
 *   default handlers' triggers join the spells cast, until nothing new comes.
 * Each spell passes cast.ts checkCastable, each such aura procs.ts checkProcAura; and every passive aura of the sheet
 * with a ScriptName has it built.
 * An aura whose flags the kit never meets stays unchecked, as it never procs: Molten Armor's damage proc (taken melee
 * and spell hits: the runner raises no taken events on players from others until S2), the T10 4P bonus 70748 (Mirror
 * Image's family mask).
 *
 * Not in S1b, with the reasons (docs/superpowers/plans/2026-11-22-spell-runner-s1b.md, Task 10):
 * - Combustion 11129: the spec leaves it out of S1; its aura appears only when cast, and no rotation casts it.
 * - Focus Magic 54646: cast on another player; its proc (spell_mage_focus_magic) needs a second caster.
 * - Torment the Weak 55340: a DUMMY read by SpellPctDamageModsDone for a snared target (U l.8424–8428); nothing in the
 *   kit or on the dummy snares.
 * - Molten Armor's damage proc 43044: taken melee and spell hits only; no taken events on players until S2.
 * - Burning Determination, Fiery Payback, Arcane Potency, Missile Barrage, Brain Freeze, Fingers of Frost: not in the
 *   premade's talents.
 * - The passive modifiers without proc flags (Pyromaniac, Critical Mass, World in Flames, Fire Power, Spell Impact,
 *   Playing with Fire, Molten Fury, Burning Soul, Improved Fireball, Flame Throwing, the glyphs): the sheet and the spell
 *   modifiers hold them; nothing to build.
 * Open points the S1b reviews found, each kept as AzerothCore's difference:
 * - combat.ts kill removes the auras at the step's time, not at the killing blow's exact ms.
 * - Aura::CalcMaxCharges' uint8 truncation (SA l.1014) is not modelled: no S1 aura reaches 256 charges.
 * - Player::m_spellModTakingSpell (P l.10102–10104) is not modelled for triggered casts: a triggered cast during an outer
 *   cast takes its spell mods in its own context (cast.ts head).
 * - procs.ts isPositiveSpell is a checked list (POSITIVITY_CHECKED), not a port of SpellInfo::_IsPositiveEffect
 *   (SI l.3057–3262); a spell not on it is an error, here at enable.
 * - A dead caster's damage (its DoTs, Living Bomb's explosion) still adds threat; AzerothCore skips the combat of an
 *   aura applied before the death unless the caster is already engaged (S l.3616–3621, U l.1011, l.1277).
 * - A channel whose aura went with more than 300 ms left would be a finish() at that update (S l.4620–4626); the runner
 *   throws instead (not built).
 * - Only the MOVE channel interrupt (AURA_INTERRUPT_FLAG_MOVE) is raised; the decider is not asked during a channel.
 * - Damage on a player target would count the taken modifiers twice (combat.ts dealDamage after damageTaken); the kit
 *   hits creatures only.
 * - Area targets are ordered by unit id, not in the grid's order (cast.ts effectTargets); the order sets the rolls.
 * - Line of sight is not built (CheckCast S l.6131–6150, CheckEffectTarget S l.8417–8429): no S1 arena has walls.
 * - The event clock's phase (CasterState.eventOffset, Ignite's 400 ms munching slot) stays 0: the phase is the player's
 *   EventProcessor clock against the world's, set by when it logged in. The S1b2 capture measured one window, for one
 *   login (Ignite's SMSG_SPELL_GO at 137–202 ms mod 400 of GameTime); another login has another. The slot rule is
 *   checked against it (tests/engine-spell-parity.test.ts), and a 0 is as right as any phase.
 * - procs.ts candidatesOf skips a held aura without an exported record, silently: a boss module's auras and other
 *   players' auras meet this in S2, where it must become an error or an export.
 * - The proc cooldown is world time; AzerothCore's is the real clock (SA l.2216–2224), one instant per server update.
 * - Aura::RefreshSpellMods (SA l.1104) is not built: a refreshed aura does not leave other casts' applied mods.
 * - combat.ts kill removes only the runner's auras; a boss module's auras on a dead unit stay (the reference runs
 *   stay identical).
 * - The delayed queue runs each cast at its exact ms; AzerothCore runs an event at its owner's first update that has
 *   reached it (EventProcessor.cpp l.46), so up to one world tick late.
 * - TRIGGERED_DONT_ENTER_COMBAT (Living Bomb's explosion, MAGE l.783–784) spares combat only (S l.2693, l.3042), which
 *   the runner does not model.
 * - The equipment check of a player's passive item aura (SA l.2349–2387) is an error (procs.ts), not built; no premade
 *   aura needs it.
 * - The scripts' own state on unit.ai.scripts (scripts/mage.ts scriptState, Hot Streak's _critStreak) is never pruned
 *   when its aura goes; a new aura entry has a new key, so it only grows.
 * - stealth (procs.ts) is checked for every proc candidate in a fight, but at enable only for the auras the kit's casts
 *   can meet; an aura they never meet gets no stealth check, as it never procs.
 */
function checkKit(unit: Unit, kit: readonly number[]): void {
  const where = (what: string, run: () => void): void => {
    try { run(); } catch (error) { throw new Error(`${unit.name} (${unit.cls}:${unit.role}): ${what}: ${(error as Error).message}`); }
  };
  const player = unit.kind === "player";
  const named = (id: number): string => `${id} (${recordOf(id)?.name ?? "not exported"})`;
  // Every spell the caster can cast: whether it is cast triggered, and who casts it (for the error).
  const spells = new Map<number, { spell: SpellInfo; triggered: boolean; by: string }>();
  const add = (id: number, triggered: boolean, by: string): void => {
    const known = spells.get(id);
    if (known) { known.triggered ||= triggered; return; }
    let spell!: SpellInfo;
    where(by, () => { spell = spellInfo(id); });
    spells.set(id, { spell, triggered, by });
    addScriptCasts("spell", id, `spell ${named(id)}`);
    for (const e of spell.effects) {
      if (!e.trigger) continue;
      if (e.effect === EFFECT.TRIGGER_SPELL || (AURA_EFFECTS.has(e.effect) && e.aura === AURA.PERIODIC_TRIGGER_SPELL)) add(e.trigger, true, `spell ${named(id)} effect ${e.i} casts ${e.trigger}`);
    }
  };
  // The spells a spell's or an aura's scripts declare they cast (a hook that casts another is an error at that cast).
  const addScriptCasts = (kind: "aura" | "spell", id: number, what: string): void => {
    for (const name of scriptNamesOf(id)) {
      let casts: readonly number[] = [];
      where(what, () => { casts = requireScript(kind, id, name).casts; });
      for (const cast of casts) add(cast, true, `${what}'s script ${name} casts ${cast}`);
    }
  };
  for (const id of kit) add(id, false, `kit spell ${id}`);
  for (const id of unit.sheet!.auras) where(`aura ${named(id)}`, () => { if (scriptNameOf(id) !== undefined) scriptOf(id); });

  const checked = new Set<string>();
  for (let grew = true; grew;) {
    grew = false;
    const all = [...spells.values()];
    let onCaster = 0, onTarget = 0;
    for (const { spell, by } of all) where(by, () => {
      const flags = procFlagsOf(spell);
      onCaster |= flags.done;
      if (targetKind(spell) === "caster") onCaster |= flags.taken; else onTarget |= flags.taken;
    });
    const spellInfos = all.map((x) => x.spell);
    // The candidates: the sheet's passive auras on the caster, and each cast spell's aura on its holder.
    const candidates: { id: number; passive: boolean; holder: "caster" | "target"; holderIsPlayer: boolean }[] = unit.sheet!.auras.map((id) => ({ id, passive: true, holder: "caster", holderIsPlayer: player }));
    for (const { spell } of all) {
      if (!spell.effects.some((e) => AURA_EFFECTS.has(e.effect))) continue;
      const self = auraOnCaster(spell);
      // The target of a hostile aura is a creature in S1 (cast.ts checkCast throws for a player target).
      candidates.push({ id: spell.id, passive: false, holder: self ? "caster" : "target", holderIsPlayer: self && player });
    }
    for (const c of candidates) {
      const key = `${c.passive ? "p" : "h"}:${c.holder}:${c.id}`;
      if (checked.has(key)) continue;
      let entry: ProcEntry | undefined;
      where(`aura ${named(c.id)}`, () => { entry = procOf(c.id); });
      if (!entry || !canMeet(entry, c.holder === "caster" ? onCaster : onTarget, spellInfos)) continue;
      checked.add(key);
      grew = true;
      let triggers: number[] = [];
      where(`aura ${named(c.id)}, which can proc from the kit's casts`, () => { triggers = checkProcAura(c.id, c.passive, c.holderIsPlayer); });
      for (const t of triggers) add(t, true, `aura ${named(c.id)} casts ${t}`);
      addScriptCasts("aura", c.id, `aura ${named(c.id)}`);
    }
  }
  for (const { spell, triggered, by } of spells.values()) where(by, () => checkCastable(spell, triggered));
}

/** SPELL_INTERRUPT_FLAG_MOVEMENT (SpellDefines.h l.34), AURA_INTERRUPT_FLAG_MOVE (l.54), SPELL_ATTR5_ALLOW_ACTION_DURING_CHANNEL (SD l.555). */
const INTERRUPT_MOVEMENT = 0x1, AURA_INTERRUPT_MOVE = 0x8, ALLOW_ACTION_DURING_CHANNEL = { ex: 5, bit: 0x00000001 };

/** Spell::prepare's checks and start (S l.3564–3826); false when the cast cannot begin. */
function startCast(world: World, caster: Unit, state: CasterState, intent: Intent, at: number): boolean {
  const spell = spellInfo(intent.spell);
  checkEffects(spell);
  // InitExplicitTargets (S l.773–783): a spell without a unit in its explicit target mask (a self channel) drops the
  // unit target; its effects take the caster, and the target checks below do not run.
  const unitTarget = takesUnitTarget(spell);
  const target = unitTarget ? world.units[intent.target] : caster;
  if (!caster.alive || !target?.alive) return false;
  if (unitTarget) {
    // Without a unit definition isAttackable cannot answer, and the caster would retry for ever.
    if (!unitDef(world, target)) throw new Error(`${caster.name} casts ${spell.id} at ${target.name} (kind "${target.kind}"), which has no unit definition: the world has no boss module (world.boss ${world.boss ?? "unset"}) or the target is a player`);
    if (!isAttackable(world, target)) return false;
  }
  if ((state.cooldowns[spell.id] ?? 0) > at || (state.gcd[spell.cast.gcdCategory] ?? 0) > at) return false;
  // Spell::prepare (S l.3564–3826): the cast's context; its cost (S l.3650), range, cast time (S l.3684) and GCD
  // (S l.3821) take the spell modifiers with it.
  const ctx: CastContext = { spell: spell.id, applied: [] };
  if (unitTarget && !inRange(caster, target, spell, true, ctx)) return false;
  const cost = powerCostOf(caster, spell, ctx);
  if ((caster.power ?? 0) < cost) return false;
  const time = castTimeOf(caster, spell, ctx);
  ctx.castTime = time;
  const channel = isChanneled(spell);
  checkChannelCastTime(spell, time);
  // Every kit spell with a cast time has SPELL_INTERRUPT_FLAG_MOVEMENT (S l.3688–3698). A channel with it does not
  // begin while moving either, unless it allows actions during the channel (S l.3688–3698).
  if (time > 0 && isMoving(caster)) return false;
  if (channel && isMoving(caster) && spell.cast.interruptFlags & INTERRUPT_MOVEMENT && !hasAttr(spell, ALLOW_ACTION_DURING_CHANNEL)) return false;
  if (channel) {
    // In SPELL_STATE_PREPARING until its first spell update, 1 ms on (S l.3628, l.3817; the head of the file).
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + 1, cost, ctx, channel: "preparing" };
  } else if (time > 0) {
    state.casting = { spell: spell.id, target: target.id, started: at, ends: at + time, cost, ctx };
    caster.cast = { spell: spell.id, until: at + time, target: target.id, started: at };
    emit(world, { e: "cast", unit: caster.id, spell: spell.id, target: target.id, ms: time });
  } else launch(world, caster, state, spell, target, at, cost, ctx);
  // TriggerGlobalCooldown (S l.3821, l.9264–9305).
  const gcd = gcdOf(caster, spell, ctx);
  if (gcd) state.gcd[spell.cast.gcdCategory] = at + gcd;
  // A cast under way asks again at its end (runner's CAST_END).
  state.readyAt = channel ? at + 1 : time > 0 ? at + time : Math.max(state.gcd[spell.cast.gcdCategory] ?? 0, at);
  return true;
}


/** RATE_POWER_MANA (worldserver.conf Rate.Mana), 1 by default. */
const MANA_RATE = 1;

/**
 * Mana regeneration at every update (Player::RegenerateAll P l.1803–1852, called each Player::Update with
 * the time since the last, PlayerUpdates.cpp l.312–316; Player::Regenerate P l.1886–2026). Not every 2 s:
 * the 2,000 ms counter (P l.1835) gates health, rage and runic power only. Mana adds
 * UNIT_FIELD_POWER_REGEN_(INTERRUPTED_)FLAT_MODIFIER (per second, StatSystem.cpp l.939–971: the sheet's
 * mp5Casting and mp5Resting over 5) × the rate × 0.001 × the elapsed ms (P l.1920–1930), the casting one
 * while IsUnderLastManaUseEffect: less than 5,000 ms since the last spend (U l.13330–13333). The fraction
 * carries over; nothing at full mana, and a fill to the top drops the fraction (P l.1985–2020).
 */
function regenerate(caster: Unit, state: CasterState, now: number): void {
  const elapsed = now - state.regenAt;
  state.regenAt = now;
  const max = caster.maxPower ?? 0, current = caster.power ?? 0;
  if (!max || current >= max) return;
  const sheet = caster.sheet!;
  const perSecond = f((now - state.lastSpend < 5000 ? sheet.mp5Casting : sheet.mp5Resting) / 5);
  let add = f(f(f(perSecond * MANA_RATE) * f(0.001)) * elapsed);
  if (!(add > 0)) return;
  add = f(add + state.regenFraction);
  const whole = Math.trunc(add);
  if (current + whole >= max) { caster.power = max; state.regenFraction = 0; }
  else { caster.power = current + whole; state.regenFraction = f(add - whole); }
}

/** Kinds of due work, in their order within one millisecond (see the head of the file). */
const TICK = 0, EXPIRE = 1, CAST_END = 2, MISSILE = 3, QUEUE = 4, DECISION = 5;
/** More decisions than this for one unit at one millisecond means a decider that never waits. */
const MAX_DECISIONS_AT_ONCE = 16;

/** The runner as a system: everything due up to world.time, in time order, at its exact ms; then mana. */
export function spellRunner(decide: Decider): System {
  return (world) => {
    // Moving cancels a cast under way (cast.ts cancelCast: Spell::cancel S l.3829–3911, no cost; a cast with a cast time
    // loses its GCD, a channel keeps it). The movement is seen in this step, so it counts from the step's start: no
    // cast under way then reaches its end. Death cancels through combat.ts kill, at the death's time.
    const since = world.time - world.step;
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      const casting = state?.casting;
      if (!state || !casting) continue;
      if (!unit.alive) throw new Error(`${unit.name} is dead with spell ${casting.spell} under way: a death must go through combat.ts kill, which cancels the cast`);
      // A channel in PREPARING: moving does not cancel it (S l.4566–4575 needs a cast timer; U l.5271 the CASTING state).
      if (casting.channel === "preparing") continue;
      if (casting.channel === "casting") {
        const spell = spellInfo(casting.spell);
        const held = world.units[casting.target]?.auras.find((a) => a.spell === casting.spell && a.source === unit.id);
        // UpdateChanneledTargetList (S l.4620–4626, l.3475–3562): a channel whose aura went (dispelled, cancelled) with
        // more than 300 ms left ends. When built, that is a finish() (S l.4620–4626) at that update, not a cancel.
        if (!held && casting.ends - since > 300) throw new Error(`${unit.name}'s channel ${casting.spell} lost its aura: UpdateChanneledTargetList's end (S l.4620–4626) is not built in the runner`);
        if (!isMoving(unit) || !(spell.cast.channelInterruptFlags & AURA_INTERRUPT_MOVE)) continue;
      } else if (!isMoving(unit)) continue;
      cancelCast(world, unit, since);
    }

    let decisions = 0, decided = -1, decidedAt = -1;
    for (;;) {
      let best: { at: number; kind: number; unit: number; seq: number; run: () => void } | null = null;
      const offer = (at: number, kind: number, unit: number, seq: number, run: () => void): void => {
        if (at > world.time) return;
        if (best) {
          // Keep the earlier: by time, then kind, then unit id, then the unit's own order.
          if (best.at !== at) { if (best.at < at) return; }
          else if (best.kind !== kind) { if (best.kind < kind) return; }
          else if (best.unit !== unit) { if (best.unit < unit) return; }
          else if (best.seq <= seq) return;
        }
        best = { at, kind, unit, seq, run };
      };
      for (const unit of inWorld(world)) {
        // Each periodic effect on its own timer (AuraEffect::Update SAE l.926–954), effect by effect; no tick past the
        // total ticks unless the aura is permanent (l.935–938: `m_tickNumber + 1 > totalTicks` stops it).
        if (unit.alive) unit.auras.forEach((held, seq) => {
          for (const p of held.periodic ? [held.periodic, ...(held.periodicAlso ?? [])] : held.periodicAlso ?? []) {
            if (!(p.every > 0)) throw new Error(`aura ${held.spell} on ${unit.name}: a periodic interval of ${p.every} ms would tick without end`);
            const more = held.until === Infinity || p.total === undefined || (p.tick ?? 0) < p.total;
            if (p.next <= held.until && more) offer(p.next, TICK, unit.id, seq, () => { p.next += p.every; tick(world, world.units[held.source]!, unit, held, p); });
          }
        });
        // The runner's auras go at their exact ms, after the last tick of that ms (U l.3780–3790; expireAuras
        // takes the others at the step's end).
        unit.auras.forEach((held, seq) => {
          if (held.since !== undefined && held.until <= world.time) offer(held.until, EXPIRE, unit.id, seq, () => removeAuraEntry(world, unit, held, "expire", held.until));
        });
        const state = casterState(unit);
        if (!state) continue;
        const casting = state.casting;
        if (casting) offer(casting.ends, CAST_END, unit.id, 0, () => {
          state.casting = null;
          unit.cast = null;
          const spell = spellInfo(casting.spell);
          const target = world.units[casting.target];
          if (casting.channel === "preparing") {
            // The spell's first update casts it (cast(true), S l.4578–4591): no CheckCast again; launch starts the channel.
            launch(world, unit, state, spell, target!, casting.ends, casting.cost, casting.ctx);
            return;
          }
          if (casting.channel === "casting") {
            // The channel's timer ran out (S l.4593–4615): Spell::finish(true) takes the cast's spell mods (S l.4713–4716).
            removeSpellMods(world, unit, casting.ctx, casting.ends);
            state.readyAt = Math.max(casting.ends, state.gcd[spell.cast.gcdCategory] ?? 0);
            return;
          }
          // CheckCast at the cast's end (S l.3990–4000): the target, the range with its tolerance, the power.
          if (target?.alive && isAttackable(world, target) && inRange(unit, target, spell, false, casting.ctx) && (unit.power ?? 0) >= casting.cost)
            launch(world, unit, state, spell, target, casting.ends, casting.cost, casting.ctx);
          state.readyAt = Math.max(casting.ends, state.gcd[spell.cast.gcdCategory] ?? 0);
        });
        state.missiles.forEach((missile, seq) => offer(missile.lands, MISSILE, unit.id, seq, () => { state.missiles.splice(seq, 1); land(world, unit, state, missile); }));
        // The delayed casts (Unit::m_Events): each at its exact ms, triggered; a target gone from the world casts nothing.
        // AzerothCore runs an event at the first update of its owner whose clock has reached it (EventProcessor::Update
        // EventProcessor.cpp l.46), so up to one world tick late; the runner runs it at its exact ms.
        state.queue.forEach((item, seq) => offer(item.at, QUEUE, unit.id, seq, () => {
          state.queue.splice(seq, 1);
          const target = world.units[item.target];
          if (!target) return;
          // AuraMunchingQueue::Execute (U l.15907–15917): the triggering aura entry, if it is no longer held, is forgotten.
          // castTriggered runs Spell::prepare's CheckCast (a dead caster with a triggering aura fails, S l.5877).
          let triggeredBy = item.triggeredBy, byAura: TriggerAura | undefined;
          if (item.trigger) {
            const holder = world.units[item.trigger.holder];
            const held = holder?.auras.find((a) => auraKey(holder.id, a) === item.trigger!.key);
            if (!held) triggeredBy = undefined;
            else byAura = { holder: holder!, held, effect: item.trigger.effect };
          }
          castTriggered(world, unit, target, item.spell, item.at, { ...(item.amounts ? { amounts: item.amounts } : {}), ...(triggeredBy !== undefined ? { triggeredBy } : {}), ...(byAura ? { byAura } : {}) });
        }));
        if (!casting && unit.alive) offer(state.readyAt, DECISION, unit.id, 0, () => {
          const at = state.readyAt;
          if (decided === unit.id && decidedAt === at) { if (++decisions > MAX_DECISIONS_AT_ONCE) throw new Error(`${unit.name}'s decider casts without end at ${at} ms`); }
          else { decided = unit.id; decidedAt = at; decisions = 1; }
          const intent = decide(world, unit, at);
          // Waiting, or a cast that cannot begin: asked again at the next step's time.
          if (!intent || !startCast(world, unit, state, intent, at)) state.readyAt = world.time + world.step;
        });
      }
      if (!best) break;
      (best as { run: () => void }).run();
    }

    // Regeneration counts time alive only (PlayerUpdates.cpp l.312–316): a dead caster's clock follows the
    // world, so it gains nothing for the time it lay dead.
    for (const unit of inWorld(world)) {
      const state = casterState(unit);
      if (!state) continue;
      if (unit.alive) regenerate(unit, state, world.time);
      else state.regenAt = world.time;
    }
  };
}
