// The engine's view and replay of the Blood DK's reference captures (stage S2b, docs/superpowers/plans/2026-11-24-blood-dk-s2b.md
// Task 10): Valdris's sheet with the buffs the capture held (enhancements false, as S0's parity), the targets, the auras of
// each moment from the server's SMSG_AURA_UPDATEs, and a replay that runs the engine's own rune, proc, hit, tick and absorb
// paths on the logged events in the server's order (the packets' seq: one connection), collecting the engine's events of the
// kinds the server sent (runes, runeType, powerUpdate, aura, heal, power). Checked against the engine's runner by
// tests/parity-dk-view.test.ts (Step 3).
//
// The program the captures played (tools/parity-dk.ts nextDk), a slot skipped when its spell is not in the kit or not usable:
// 1. the decay segment casts nothing;
// 2. the interrupt (Mind Freeze), Rune Strike in its window and Dark Command (the NPC segments; not in wotn);
// 3. below 50 % health in the tank and deflect segments, the heals first: Death Strike, Rune Tap;
// 4. a disease missing on the first dummy (or the NPC): Icy Touch, then Plague Strike;
// 5. Pestilence once both diseases are on the first dummy and the second has neither;
// 6. the cooldowns (not in wotn): Death and Decay every 30 s (dummy and tank), Rune Tap, Vampiric Blood and Icebound
//    Fortitude (tank only), Blood Tap, Empower Rune Weapon once no rune is ready, Horn of Winter (not in the kit);
// 7. frost and unholy payable: Death Strike (not in wotn);
// 8. blood payable: Heart Strike; every third blood spend Blood Strike, every sixth Blood Boil;
// 9. in wotn, frost: Icy Touch, unholy: Plague Strike.
//
// The engine paths the replay calls (Step 1; cast.ts unless named):
// - launch (l.597–631), a cast's order: the hit rolls with the target selection (selectTargets l.231–254, rollHit), takePower
//   (l.677–702: the runes through runes.ts takeRunePower, a runic-power cost through modifyRunicPower, a health cost), the
//   cooldown, launchTargets (l.467–506: HANDLE_LAUNCH's triggers without a unit target and EffectActivateRune
//   activateRuneEffect l.516–524; then per hit target its LAUNCH_TARGET triggers and EffectInterruptCast interruptCast
//   l.540–545, and launchDamage l.405–443), the rune list (runeList l.660–663, runes.ts emitRuneList), the `spell` event,
//   procCast (procs.ts l.461–465), then a missile (l.615–623) or landAll (l.640–651: createArea for a persistent area aura,
//   hitTarget per target, procFinish, removeSpellMods). The replay follows that order; the targets' results are the log's
//   (the go's hit and miss lists), launchDamage's damage and crit too (the damage logs): its weapon and spell rolls are
//   Task 11's direct comparisons, not the replay's;
// - hitTarget (l.755–829) with a TargetHit whose damage and crit are the log's: the aura (the diseases), each effect's
//   handler (effectHit l.878–935: an energize, a taunt, the DUMMY and SCRIPT_EFFECT hooks), the SpellScript's OnHit, then
//   the heal (critHeal, healBySpell) or the damage path (melee.ts meleeSpellDamageTaken's armour, block roll and crit bonus,
//   the resist roll, absorb.ts absorbDamage, strike), the HIT procs (procs.ts procHit l.485–505), AfterHit (Blood Boil's
//   energize, scripts/deathknight.ts l.46–55). Death Strike's heal is its DUMMY hook (deathknight.ts l.25–40, DK l.1638–1665):
//   castTriggered of 45470 not triggered, at once. The damage the replay gives hitTarget is the log's before its mitigation
//   (damage, absorbed, resisted and blocked); hitTarget takes armour off it again, so the replay's `damage` events are not
//   the server's and are not collected: no rule the comparisons read follows the amount (no proc of the kit reads it). A heal's
//   event carries what it healed (heal.ts healBySpell), and the engine's health is not the server's: the replay heals at
//   health 1, so that the event carries the whole heal, the log's `heal` (before its overheal);
// - procs.ts procMelee (l.529–536): the attacker's DONE and the victim's TAKEN procs of a white swing; for the NPC's swings at
//   Valdris his 56816 (dodge or parry, HitMask 48) and the trinket's 71576 (its proc the log's, below);
// - tick (l.959–1009, damageTick l.1035–1051): a held disease's ticks, the runner's own at their exact ms (see below);
// - absorb.ts absorbDamage (l.77–117): Will of the Necropolis (deathknight.ts l.116–135) and Spell Deflection (l.91–110).
// The draws on the DK's stream (unitRng): every proc candidate that passes its checks draws once (procs.ts procEffectMask
// l.224), at 100 % too (rolls.ts rollChance l.116 always draws); every launch of a crit-capable spell draws its crit, at chance 0
// too; a damage tick draws its crit, then (damage above 0) its resist; a direct hit of a magic school its resist; a physical
// melee spell its block (isSpellBlocked, unless the victim cannot block it from where it stands: no draw); Spell Deflection's
// roll only for SPELL_DIRECT_DAMAGE (deathknight.ts l.106); a runic-power spell's refund on a miss its irand (takePower l.695).
// effectValue draws only for DieSides above 1 or below 0, which no spell the replay casts at its hit has (Death Strike's
// heal, the diseases, Rune Tap: DieSides 1). The replay hands each call of the engine its stream (scripted, rng.ts Rng.script):
// the logged decisions it can place first, then a pad of one draw for all the rest:
// - the pad is NO (0.999999): every chance below 100 % fails, a certain proc (100 %, 56817's 101) procs, a range takes its
//   top. The kit's procs at Valdris are all certain (56816, 55226 Blade Barrier, 50034 Death Rune Mastery, 50887 Icy Talons,
//   70652, 71228); the one chance proc, the ICC 10 tank trinket 71576 (60 %, on a hit only: its hit mask 0, the taken default
//   NORMAL | CRITICAL), takes the log's: a swing at Valdris followed by his update of Invigorated 71575 at its full duration
//   draws YES for all of its procs (the others are certain), any other swing NO (DkView.trinketUpdateAfter). Its MOD_STAT stamina is
//   the engine's (stamina.ts, S2c1 Task 8);
// - a hit the log shows blocked takes YES (0) as its pad instead (its block roll yes; the rolls after it are certain procs);
// - Death Strike: the heal's crit, the first draw of its hitTarget (deathknight.ts l.37 → launchHeal's crit), from the logged
//   SMSG_SPELLHEALLOG of 45470;
// - a disease tick: none (the runner's own, with the pad: no crit, the log has no crit tick of the 1373; the resist the pad's
//   top step, so the comparisons read a tick's damage before its resist, the event's amount plus its resisted);
// - an NPC spell at Valdris: Spell Deflection's roll, YES when the logged absorb reaches Spell Deflection's share (its 45 %;
//   Will of the Necropolis's 15 % alone stays below it: Valdris fell below 35 % in the deflect segment, packets 2833 on);
// - a missed runic-power spell: the refund's irand, the value the logged SMSG_POWER_UPDATE shows.
// A call that does not reach its logged decisions is `unmatched` (the replay goes on).
//
// What the replay does not run, and why:
// - the logged ticks: the diseases tick on the runner's own timers (from their apply by hitTarget, AuraEffect::Update SAE
//   l.926–954), not at the logged SMSG_PERIODICAURALOG. The plan's Step 2 had the replay tick at the log's; but the server's
//   last tick comes at its expiry update, which the packet's time reaches only after the engine's exact-ms expiry (the aura
//   gone), and ticking at the log's times would hide a difference of the engine's tick schedule (a refresh's phase, the
//   count). The engine's ticks are collected (diseaseTicks) for Task 11 to match to the log's;
// - Death and Decay's ticks (52212) are the engine's own, from its area (area.ts, the runner), with the NO pad: no miss, no crit;
//   their damage is not compared. The area sits at the first unit (the client clicked the ground under it, tools/parity-dk.ts
//   l.28–32: within the radius of both dummies either way);
// - the NPC's spell 45648 at Valdris goes through absorbDamage only: its procs would need its positivity checked (procs.ts
//   POSITIVITY_CHECKED), and no aura of Valdris procs from a magic hit he cannot dodge or parry (56816's HitMask 48);
// - a cast's cooldown, GCD and swing reset: nothing the comparisons read follows them in the replay, which casts what the server
//   cast when it cast it; Mind Freeze's interrupt goes through creature.ts interruptCastEffect, where the engine's NPC casts
//   nothing (its 45648 is the log's);
// - the NPC 32854 (Unkillable Test Dummy 83 Warrior) is a unit of the dummy module (creatureOf reads only boss modules,
//   melee.ts l.39–43): level 83 and armour 10 643 as 32854 (classlevelstats 83/1 × ArmorModifier 1); the dummy's world-boss
//   flag gives it the level 80 + 3 = 83 it has; its type (mechanical, not 32854's humanoid) and flags_extra (NO_SKILL_GAINS
//   only) change no rule the replay runs.
// Valdris's health (the absorbs read it): known from a segment that records it (wotn, the tool's) or after a heal that
// overhealed (the maximum then), or derived for the run's start from that heal (DkReplay.healthStartOf), and tracked from the
// logged hits and heals; his maximum is DkView.maxHealthAt, from the aura updates of Invigorated and Vampiric Blood, not the
// sheet's, and the replay's Valdris has it before each packet (Death Strike's heal reads it). Each later overheal checks the
// tracking (healthChecks).
// The client's cancels (DkReplay.cancelsOf): the auras the tool's click after each buff re-apply cancelled, which no packet
// shows; the replay removes them from the engine where the log does.
// The run's start (DkReplay.startOf): the runic power and the runes' graces before the first packet, which no packet shows,
// read from the run's first SMSG_POWER_UPDATE and rune lists.
// The death-rune timer: Death Rune Mastery's 30 s timer starts at the runner's enable (the run's start, S2a2's open point: our
// phase); in AzerothCore at the aura's apply at login, and each proc resets it (DK l.2683): the reverts compare from the
// capture's first proc on, when both timers have been reset by the same event. The 2 s power tick's phase is the login's
// on the server (P l.187–188, l.1808, l.1835–1849), not state the engine has: the replay reads it from the run's first decay
// tick (ReplayStart.powerTick, Task 11).
// The fight (Task 11): at the dummies it is the server's combat with them, npc_training_dummy's 5 s timer per attacker
// (npcs_special.cpp l.310–356: DkReplay #engage, #endsUpTo; the dummy module builds it since S2c1 Task 3 for the fight's combat
// only, so the replay keeps its own per-reference model and turns the module's off on its units, worldOf), and each decay segment's
// `.combatstop` (DkReplay.combatStopOf); at the NPC, from the first attack or hit (or a fight segment's start).

import { readFileSync } from "node:fs";
import { sheetOf, type CharacterInput, type Sheet, type WeaponEnchantProc } from "../src/engine/character/sheet.ts";
import { heldInput, remadeSheet } from "../src/engine/character/held.ts";
import { addUnit, createWorld, emit, step } from "../src/engine/world.ts";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { expireAuras, removeAuraEntry } from "../src/engine/combat.ts";
import { enableCaster, casterState, spellRunner } from "../src/engine/spells/runner.ts";
import type { CasterState } from "../src/engine/spells/state.ts";
import { castTriggered, hitTarget, inRange, launchTriggerNeedsTarget, selectTargets, takesUnitTarget, travelTime, type TargetHit } from "../src/engine/spells/cast.ts";
import type { HitResult } from "../src/engine/spells/melee.ts";
import { procCast, procFinish, procMelee } from "../src/engine/spells/procs.ts";
import { activateRunes, emitRuneList, modifyRunicPower, RUNE_GRACE_PERIOD, runesState, sendsRuneList, takeRunePower } from "../src/engine/spells/runes.ts";
import { calcValue, castTimeOf, effectValue, powerCostOf } from "../src/engine/spells/damage.ts";
import { launchHeal, pctOfMaxHealth } from "../src/engine/spells/heal.ts";
import { removeSpellMods } from "../src/engine/spells/auras.ts";
import { createArea } from "../src/engine/spells/area.ts";
import { absorbDamage } from "../src/engine/spells/absorb.ts";
import { interruptCastEffect } from "../src/engine/creature.ts";
import { EFFECT_CASTS } from "../src/engine/spells/scripts/casts.ts";
import { pctOf } from "../src/engine/spells/scripts/common.ts";
import { applyModF, AURA, OP, type CastContext } from "../src/engine/spells/mods.ts";
import { range } from "../src/engine/rng.ts";
import { drawFor } from "./scripted-rng.ts";
import { maxHealthWith } from "../src/engine/spells/stamina.ts";
import { EFFECT, isAbsentSpell, POWER, procOf, recordOf, spellInfo, type EffectData, type SpellInfo } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { DISTANCE, DK_KIT, DUMMY_ENTRY, SIDE, type DkFixture, type DkPacket, type DkSegment } from "../tools/parity-dk.ts";
import type {
  AuraSlot, MeleeLog, PeriodicEntry, RuneList, SpellDamageLog, SpellGo,
} from "../tools/parity-spells-decode.ts";

const load = (name: string): DkFixture => JSON.parse(readFileSync(new URL(`./fixtures/spells/${name}`, import.meta.url), "utf8")) as DkFixture;
export const DUMMY: DkFixture = load("valdris-dummy.json");
export const NPC: DkFixture = load("valdris-npc.json");

/** Valdris's race: Human (1), as tests/dk-helpers.ts dkSheet and the S0 fixture. */
export const VALDRIS_RACE = 1;

/** A decoder's result as the fixture stores it: GUIDs as 0x… text (tools/parity-dk.ts jsonable). */
export type Json<T> = T extends bigint ? string : T extends readonly (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
export type GoD = Json<SpellGo>;
export type SwingD = Json<MeleeLog>;
export type DamageD = Json<SpellDamageLog>;
export type PeriodicD = { target: string; caster: string; spell: number; entry: PeriodicEntry };
export type HealD = { target: string; caster: string; spell: number; heal: number; overheal: number; absorbed: number; crit: boolean };
export type PowerD = { unit: string; power: number; value: number };
export type AuraD = { unit: string; auras: Json<AuraSlot>[] };
export type { RuneList };

/** A decoded packet of one opcode, typed (the decoders' return types, GUIDs as strings in the fixture). */
export const ofKind = <T>(capture: DkFixture, opcode: string): (DkPacket & { d: T })[] => capture.packets.filter((p) => p.opcode === opcode) as (DkPacket & { d: T })[];

/**
 * The tolerance for a time the server reaches only at its next update (the runes count down per player update, PU l.312–316,
 * P l.1815–1833; Fable: per server update): the map update interval the capture's server ran with (its config, at least
 * MapUpdateInterval) plus the clock's jitter (tools/parity-dk.ts ServerClock). Stated per capture, printed by the tests.
 */
export const toleranceOf = (capture: DkFixture): number => capture.config.mapUpdateInterval + capture.clock.jitter;

/** The DK's diseases, whose ticks the log shows (SMSG_PERIODICAURALOG). */
export const DISEASES: ReadonlySet<number> = new Set([55095, 55078]);
/** Invigorated (the ICC 10 tank trinket's buff, MOD_STAT +stamina, stacking) and Vampiric Blood: the auras that change Valdris's maximum health in the captures. */
export const INVIGORATED = 71575, VAMPIRIC_BLOOD = 55233;
/** The ICC 10 tank trinket 71576 (its buff Invigorated 71575, stamina.ts since S2c1 Task 8): its proc placed from the log (DkView.trinketUpdateAfter). */
export const TRINKET = 71576;
/** The kinds of the engine's events the replay collects: those the server sends a packet of. */
export const COLLECTED: ReadonlySet<StreamEvent["e"]> = new Set(["runes", "runeType", "powerUpdate", "aura", "heal", "power"]);

/** Whether a spell's aura changes the maximum health: MOD_STAT, MOD_PERCENT_STAT or MOD_TOTAL_STAT_PERCENTAGE of stamina (misc 2, or −1 for all), MOD_INCREASE_HEALTH, MOD_INCREASE_HEALTH_PERCENT. */
function changesMaxHealth(spell: number): boolean {
  return (recordOf(spell)?.effects ?? []).some((e) => e.aura === AURA.MOD_INCREASE_HEALTH || e.aura === AURA.MOD_INCREASE_HEALTH_PERCENT
    || ((e.aura === AURA.MOD_STAT || e.aura === AURA.MOD_PERCENT_STAT || e.aura === AURA.MOD_TOTAL_STAT_PERCENTAGE) && (e.misc === 2 || e.misc === -1)));
}

/** SpellMissInfo (SharedDefines.h): MISS 1, RESIST 2 (MagicSpellHitResult's miss), DODGE 3, PARRY 4, IMMUNE 7, IMMUNE2 8. */
function resultOfReason(reason: number): HitResult {
  switch (reason) {
    case 1: case 2: return "miss";
    case 3: return "dodge";
    case 4: return "parry";
    case 7: case 8: return "immune";
    default: throw new Error(`SpellMissInfo ${reason} is not built in the replay (only miss, resist, dodge, parry, immune)`);
  }
}

/** Where the replay and the view put the units (tools/parity-dk.ts setup): Valdris at 0 facing +x; the dummies DISTANCE yd ahead, SIDE yd apart, facing him. */
function layout(capture: DkFixture): { x: number; y: number }[] {
  if (capture.units.length === 1) return [{ x: DISTANCE, y: 0 }];
  if (capture.units.length === 2) return [{ x: DISTANCE, y: SIDE / 2 }, { x: DISTANCE, y: -SIDE / 2 }];
  throw new Error(`a capture with ${capture.units.length} units is not built in the view`);
}

/** Where a view puts its player and the capture's units: S2b's layout by default; S12b's from the logged positions. */
export interface Placement { player: { x: number; y: number; facing: number }; units: { x: number; y: number; facing: number }[] }

/** A world with Valdris and the capture's units (dummy-module units, see the head), in the capture's order. */
function worldOf(capture: DkFixture, sheet: Sheet, opts: DkViewOptions = {}): { world: World; dk: Unit; units: Map<string, Unit> } {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  world.boss = "dummy";
  const place = opts.place?.(capture);
  const dk = addUnit(world, { kind: "player", name: opts.name ?? "Valdris", cls: "deathknight", role: opts.role ?? "tank", pos: { x: place?.player.x ?? 0, y: place?.player.y ?? 0 },
    facing: place?.player.facing ?? 0, maxHp: sheet.maxHealth, sheet });
  const units = new Map<string, Unit>([[capture.player, dk]]);
  const at = place ? place.units : layout(capture).map((p) => ({ ...p, facing: Math.PI }));
  capture.units.forEach((u, k) => units.set(u.guid, dummyModule.spawn(world, { x: at[k]!.x, y: at[k]!.y }, at[k]!.facing)));
  // The replay's own combat model (the head): the dummy module's DamageTaken and UpdateAI (bosses/dummy, keyed by the unit's
  // ai.script) act on none of its units. The NPC 32854 has no npc_training_dummy at all.
  for (const unit of units.values()) if (unit !== dk) unit.ai["script"] = "replay";
  return { world, dk, units };
}

/**
 * Each packet's time on the server's clock (ms): a go's own (SMSG_SPELL_GO's GameTime, S l.5046); any other packet's
 * receive time on that clock (serverAt), kept between the gos before and after it (the server sent it in that order, and
 * serverAt is late by the delivery's jitter), and never before the packet before it.
 */
export function serverTimes(capture: DkFixture): number[] {
  const goTime = (p: DkPacket): number | undefined => (p.opcode === "SMSG_SPELL_GO" ? (p.d as GoD).time : undefined);
  const next: (number | undefined)[] = new Array(capture.packets.length);
  let ahead: number | undefined;
  for (let i = capture.packets.length - 1; i >= 0; i--) { ahead = goTime(capture.packets[i]!) ?? ahead; next[i] = ahead; }
  const out: number[] = [];
  let last = -Infinity;
  for (const [i, p] of capture.packets.entries()) {
    let t = goTime(p) ?? Math.round(p.serverAt);
    if (next[i] !== undefined) t = Math.min(t, next[i]!);
    t = Math.max(t, last);
    out.push(t);
    last = t;
  }
  return out;
}

/** The capture's segment holding server time `t` of run `run`, if any. */
export const segmentAt = (capture: DkFixture, run: number, t: number): DkSegment | undefined =>
  capture.segments.find((s) => s.run === run && s.from <= t && t <= s.to);

/** DkView's options (S12b): defaults leave S2b's view unchanged. */
export interface DkViewOptions {
  /** The premade's role: "tank" (Valdris, S2b, the default) or "melee" (Kalexand, S12b). */
  role?: "tank" | "melee";
  race?: number;
  name?: string;
  /** Weapon enchant procs to add to the sheet (`enhancements: false` leaves them empty, sheet.ts weaponEnchantProcs): S12b's runeforges. */
  enchantProcs?: readonly WeaponEnchantProc[];
  /** Fold the held auras into the sheet in dkAt (held.ts remadeSheet with heldInput), as the runner does for a runner unit. */
  held?: boolean;
  /** Server aura ids the sheet holds under another id (Heroic Presence 6562 as the premade's 28878). */
  aliases?: Readonly<Record<number, number>>;
  /** The units' and the player's places (S12b: the logged positions); S2b's layout by default. */
  place?: (capture: DkFixture) => Placement;
}

export class DkView {
  readonly capture: DkFixture;
  readonly sheet: Sheet;
  readonly player: string;
  /** A world with the dummy module as its boss (creatureOf reads the targets' combat data from it), for the exact tests' calls. */
  readonly world: World;
  /** Each packet's server time (serverTimes). */
  readonly serverAt: number[];
  readonly #dk: Unit;
  readonly #units: Map<string, Unit>;
  /** Per GUID, the auras from packet i on (sorted by i), as engine Auras; one array shared while nothing changes. */
  readonly #timeline = new Map<string, { i: number; auras: Aura[] }[]>();
  /** The packet whose update applied each aura (a refresh keeps its first). */
  readonly #applied = new WeakMap<Aura, number>();
  /** maxHealthOf by Invigorated's stacks. */
  readonly #maxByStacks = new Map<number, number>();

  readonly #opts: DkViewOptions;
  /** The input the sheet was made from (dkAt's held fold makes it again with the held auras). */
  readonly #input: CharacterInput;

  constructor(capture: DkFixture, opts: DkViewOptions = {}) {
    this.capture = capture;
    this.player = capture.player;
    this.#opts = opts;
    const buffs = capture.buffs.map((id) => opts.aliases?.[id] ?? id);
    const missing = buffs.filter((id) => !recordOf(id));
    if (missing.length) throw new Error(`buffs ${missing.join(" ")} are not in characters.json`);
    this.#input = { cls: "deathknight", role: opts.role ?? "tank", race: opts.race ?? VALDRIS_RACE, icc: false, enhancements: false, buffs };
    const sheet = sheetOf(this.#input);
    this.sheet = opts.enchantProcs ? { ...sheet, weaponEnchantProcs: opts.enchantProcs } : sheet;
    const { world, dk, units } = worldOf(capture, this.sheet, opts);
    this.world = world;
    this.#dk = dk;
    this.#units = units;
    this.serverAt = serverTimes(capture);
    const t0 = this.serverAt[0] ?? 0;
    // Walk the packets once: each SMSG_AURA_UPDATE slot sets or clears (spell 0, SpellAuras.cpp l.191–195) an aura by slot;
    // an aura's slot is its identity, a refresh changes its duration only; SMSG_AURA_UPDATE_ALL lists all of a unit's
    // (Player.cpp l.12365–12371). The sheet's passive auras (its buffs, talents, presence) are the sheet's, not fight auras.
    // Between two runs (page sessions) the log has a gap: an aura that ended in it sent its removal then, so at a run's first
    // packet the auras whose end has passed are gone.
    const slots = new Map<string, Map<number, Aura>>();
    for (const [i, p] of capture.packets.entries()) {
      if (i > 0 && (p.run ?? 0) !== (capture.packets[i - 1]!.run ?? 0)) {
        const at = this.serverAt[i]! - t0;
        for (const [guid, map] of slots) {
          const ended = [...map].filter(([, a]) => a.until <= at);
          if (!ended.length) continue;
          for (const [slot] of ended) map.delete(slot);
          const list = this.#timeline.get(guid) ?? [];
          list.push({ i, auras: [...map.values()] });
          this.#timeline.set(guid, list);
        }
      }
      if (p.opcode !== "SMSG_AURA_UPDATE" && p.opcode !== "SMSG_AURA_UPDATE_ALL") continue;
      const d = p.d as AuraD;
      const holder = units.get(d.unit);
      if (!holder) continue;
      const map = slots.get(d.unit) ?? new Map<number, Aura>();
      slots.set(d.unit, map);
      if (p.opcode === "SMSG_AURA_UPDATE_ALL") map.clear();
      const at = this.serverAt[i]! - t0;
      for (const a of d.auras) {
        if (a.spell === 0) { map.delete(a.slot); continue; }
        if (this.sheet.auras.includes(opts.aliases?.[a.spell] ?? a.spell) && holder === dk) continue;
        const full = a as Json<Extract<AuraSlot, { flags: number }>>;
        const source = units.get(full.caster);
        if (!source) throw new Error(`packet ${i}: aura ${a.spell} on ${d.unit} by ${full.caster}, a unit the capture does not know`);
        const known = map.get(a.slot);
        const refresh = known?.spell === a.spell;
        const stackAmount = recordOf(a.spell)?.cast?.stackAmount ?? 0;
        const charges = procOf(a.spell)?.charges ? { charges: full.stacks } : {};
        const aura: Aura = {
          spell: a.spell, source: source.id, since: refresh ? known.since! : at,
          until: full.duration > 0 ? at + full.duration : Infinity, ...(full.maxDuration > 0 ? { max: full.maxDuration } : {}),
          ...(stackAmount > 1 && full.stacks > 1 ? { stacks: full.stacks } : {}), ...charges,
        };
        this.#applied.set(aura, refresh ? this.#applied.get(known)! : i);
        map.set(a.slot, aura);
      }
      const list = this.#timeline.get(d.unit) ?? [];
      list.push({ i: i + 1, auras: [...map.values()] });
      this.#timeline.set(d.unit, list);
    }
  }

  /** The engine unit of a logged GUID (Valdris or a unit of the capture); an error for any other. */
  unitOf(guid: string): Unit {
    const unit = this.#units.get(guid);
    if (!unit) throw new Error(`${guid} is not a unit of the capture`);
    return unit;
  }
  /** The GUID of an engine unit of the view's world. */
  guidOf(unit: Unit): string {
    for (const [guid, u] of this.#units) if (u.id === unit.id) return guid;
    throw new Error(`${unit.name} (${unit.id}) is not a unit of the capture`);
  }
  /** The fight auras on a unit just before packet i (from its last SMSG_AURA_UPDATE before i). */
  aurasAt(guid: string, i: number): Aura[] {
    const list = this.#timeline.get(guid);
    if (!list) return [];
    let lo = 0, hi = list.length - 1, found: Aura[] = [];
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid]!.i <= i) { found = list[mid]!.auras; lo = mid + 1; } else hi = mid - 1;
    }
    return found;
  }
  /** Valdris before packet i: the sheet, and the fight auras of the log then (the diseases are the targets'). */
  dkAt(i: number): Unit {
    const unit = { ...this.#dk, auras: this.aurasAt(this.player, i) };
    if (!this.#opts.held) return unit;
    return { ...unit, sheet: remadeSheet(unit.name, this.sheet, { ...this.#input, held: heldInput(unit) }) };
  }
  /** A target (a dummy or the NPC) before packet i: level 83, the dummy module's combat data (the head), its auras at i. */
  targetAt(guid: string, i: number): Unit {
    if (guid === this.player) throw new Error("targetAt is for the capture's units; Valdris is dkAt");
    return { ...this.unitOf(guid), auras: this.aurasAt(guid, i) };
  }
  /**
   * Valdris's maximum health before packet i, the server's (Player::UpdateMaxHealth, StatSystem.cpp): the sheet's with the
   * stacks of Invigorated 71575 the log shows (its MOD_STAT stamina, TOTAL_VALUE, times its stacks: the sheet with 71575 as a
   * buff of that amount), plus Vampiric Blood's MOD_INCREASE_HEALTH while held (its amount CountPctFromMaxHealth of the
   * maximum at its apply, spell_dk_vampiric_blood DK l.2345–2359; HandleAuraModIncreaseHealth SAE l.4484–4509). Another fight
   * aura that changes the maximum health is an error.
   */
  maxHealthAt(i: number): number { return this.maxHealthWithout(i); }
  /** maxHealthAt, without one of its auras (Invigorated or Vampiric Blood). */
  maxHealthWithout(i: number, without?: number): number {
    const auras = this.aurasAt(this.player, i).filter((a) => a.spell !== without);
    for (const a of auras) if (a.spell !== INVIGORATED && a.spell !== VAMPIRIC_BLOOD && changesMaxHealth(a.spell))
      throw new Error(`packet ${i}: Valdris holds aura ${a.spell}, which changes his maximum health: not built in the view`);
    const stacksOf = (list: readonly Aura[]): number => { const inv = list.find((a) => a.spell === INVIGORATED); return inv ? inv.stacks ?? 1 : 0; };
    let max = this.#maxOf(stacksOf(auras));
    const vb = auras.find((a) => a.spell === VAMPIRIC_BLOOD);
    if (vb) max += this.vampiricBloodOf(vb);
    return max;
  }
  /** Vampiric Blood's MOD_INCREASE_HEALTH amount, made at its apply from the maximum then (effect 1's amount, DK l.2345–2359). */
  vampiricBloodOf(vb: Aura): number {
    const at = this.#applied.get(vb);
    if (at === undefined) throw new Error("an aura the view did not make");
    const inv = this.aurasAt(this.player, at).find((a) => a.spell === INVIGORATED);
    const pct = calcValue(this.#dk, { ...recordOf(VAMPIRIC_BLOOD)!, id: VAMPIRIC_BLOOD }, 1, { s: 1 });
    return pctOfMaxHealth({ maxHp: this.#maxOf(inv ? inv.stacks ?? 1 : 0) } as Unit, pct);
  }
  /**
   * The sheet's maximum health with Invigorated's stamina times `stacks`: the engine's stamina.ts maxHealthWith (S2c1 Task 8), its
   * amount per stack the effect's value (calcValue). The healthChecks hold it against the server's maxima.
   */
  #maxOf(stacks: number): number {
    const known = this.#maxByStacks.get(stacks);
    if (known !== undefined) return known;
    const perStack = calcValue(this.#dk, { ...recordOf(INVIGORATED)!, id: INVIGORATED }, 0, { s: 1 });
    const max = maxHealthWith(this.sheet, perStack * stacks);
    this.#maxByStacks.set(stacks, max);
    return max;
  }
  /**
   * The server's proc of the trinket 71576 from the swing of packet i at Valdris: the packet of his aura update of Invigorated
   * 71575 at its full duration (an apply, a stack or a refresh) before the next swing and within 100 ms, else null. In the NPC
   * capture each comes right after its hit (the next packet, within 20 ms).
   */
  trinketUpdateAfter(i: number): number | null {
    const packets = this.capture.packets;
    for (let j = i + 1; j < packets.length; j++) {
      const q = packets[j]!;
      if (q.opcode === "SMSG_ATTACKERSTATEUPDATE" || this.serverAt[j]! - this.serverAt[i]! > 100) return null;
      if ((q.opcode !== "SMSG_AURA_UPDATE" && q.opcode !== "SMSG_AURA_UPDATE_ALL") || (q.d as AuraD).unit !== this.player) continue;
      if ((q.d as AuraD).auras.some((a) => a.spell === INVIGORATED && "duration" in a && a.maxDuration - a.duration < 100)) return j;
    }
    return null;
  }
  /** The run of packet i. */
  runOf(i: number): number { return this.capture.packets[i]!.run ?? 0; }
  /** The segment holding packet i, if any. */
  segmentOf(i: number): DkSegment | undefined { return segmentAt(this.capture, this.runOf(i), this.serverAt[i]!); }
}

/** Death Strike and its heal (DK l.52); Spell Deflection 49497 (rank 3, DK l.2308–2344). */
const DEATH_STRIKE = 49924, DEATH_STRIKE_HEAL = 45470, SPELL_DEFLECTION = 49497;
/** A draw that says yes to any chance above 0, and one that says no to any below 100 % (rolls.ts rollChance: next × 100 < chance). */
const YES = 0, NO = 0.999999;
/** The pad of one draw after a call's logged decisions (the head). */
const PAD = 1024;

/** npc_training_dummy's combat timer per attacker (npcs_special.cpp l.314–317, l.323–332): 5 s. */
export const DUMMY_COMBAT_MS = 5000;
/** The 2 s regeneration tick (Player::RegenerateAll P l.1835–1849). */
const POWER_TICK_MS = 2000;

/** The run's state before its first packet, which no packet shows: Valdris's runic power, and which runes came off their cooldowns in a fight. */
export interface ReplayStart {
  /** Runic power (×10). */
  power: number;
  /**
   * The world ms of the run's first 2 s regeneration tick (in (0, 2000]), when the run shows one: its phase. On the server it
   * is the login's: m_regenTimerCount starts at 0 with the Player (P l.187–188), adds each update's time and loses 2 000 at each
   * tick (P l.1808, l.1835–1849; only a player's polymorph sets it, SAE l.2888), so the phase stays the login's for the whole
   * session (a run). The engine has no login: its phase is the runner's enable (runner.ts). The replay reads the server's from
   * the run's first decay tick (DkReplay.powerTickOf) and sets the engine's 2 s clock to it (CasterState.powerTickAt). Absent:
   * the enable's phase.
   */
  powerTick?: number;
  /**
   * The slots that came off a cooldown in the fight at least the grace's cap before the run: their grace is at its cap at their
   * first use (Player::RegenerateAll P l.1815–1833). Valdris is then in the fight from that time; the other slots are ready
   * without a grace.
   */
  graced: number[];
  /**
   * Valdris's health at the run's start, when a hit on him comes before the log shows it (DkReplay.healthStartOf): the absorbs
   * read it (Will of the Necropolis, DK l.2401–2402). Absent: his health is known from a recorded segment or the first heal that
   * overhealed on (the class head).
   */
  health?: number;
}
export interface ReplayOptions {
  /** The run (a page session of the capture); the capture's first by default. */
  run?: number;
  /** The start; DkReplay.startOf by default. */
  start?: ReplayStart;
  /** Stop after packet `until` (the probe of startOf). */
  until?: number;
}

/** startOf's results per view and run (each takes probe replays). */
const STARTS = new WeakMap<DkView, Map<number, ReplayStart>>();

/** Thrown by a probe replay at its end. */
class ProbeDone extends Error {}

/**
 * The engine's own paths on a capture's events (the review of S1b2: a rule is checked through the engine's code, not the
 * test's formula). A world with Valdris (the view's sheet, the runner enabled: runes, runic power, the
 * passive timers) and a unit per logged target; then, in the packets' order, at each packet's server time (serverTimes; the
 * world's ms 0 the run's start), the runner and expireAuras run in 1 ms steps up to the packet (its passive work at its exact
 * ms: the runes' cooldowns, the 2 s power tick, Death Rune Mastery's timer, the auras' ends, the areas), then:
 * - the player's SMSG_SPELL_GO of a kit spell: the cast as launch() does it (the head);
 * - SMSG_ATTACKERSTATEUPDATE: procMelee with the logged outcome, damage, blocked and absorbed (the player's swing at a target,
 *   or the NPC's at the player);
 * - SMSG_PERIODICAURALOG of a disease: counted; the engine's ticks are the runner's (the head), collected in diseaseTicks;
 * - SMSG_SPELLNONMELEEDAMAGELOG or SMSG_ATTACKERSTATEUPDATE at the player: absorbDamage with the damage before the absorb, in a
 *   his health and maximum set to the server's first, once his health is known: from a segment that records it (wotn) or a
 *   heal that overhealed (the health then the maximum), less each logged damage and Blood Tap's cost (logged nowhere), plus
 *   each logged heal's effective part, with Vampiric Blood's coming and going (its aura updates), cut to the maximum; the
 *   maximum DkView.maxHealthAt (Invigorated's stacks and Vampiric Blood from the aura updates, not the sheet's). Each later
 *   overheal checks the tracking (`healthChecks`), a recorded segment's end too (`tracked`). Before it is known, at his
 *   engine health and maximum;
 * - the fight: at the dummies their combat timers and the decay segments' `.combatstop` (the head); elsewhere from the first
 *   packet of an attack or a hit (or a fight segment's start).
 * The engine's events of the kinds the server sends (COLLECTED) are collected with the index of the packet before or at which
 * they came; their `t` is their exact ms (1 ms steps).
 */
export class DkReplay {
  readonly view: DkView;
  readonly world: World;
  readonly dk: Unit;
  /** The run (a page session of the capture) it replays. */
  readonly runNumber: number;
  readonly start: ReplayStart;
  /** The server time of the world's ms 0. */
  readonly t0: number;
  readonly events: { i: number; ev: StreamEvent }[] = [];
  /** The engine's ticks of Valdris's diseases (the runner's), with the index of the packet before or at which they came. */
  readonly diseaseTicks: { i: number; ev: Extract<StreamEvent, { e: "damage" }> }[] = [];
  /**
   * absorbDamage at Valdris for each hit of the NPC on him: the engine's absorb and the log's, the damage before it, his health
   * and maximum then; `known`: his health was the server's (tracked), else the engine's (Will of the Necropolis cannot be
   * compared there).
   */
  readonly absorbs: { i: number; engine: number; logged: number; damage: number; health: number; max: number; known: boolean }[] = [];
  /** What the replay could not match to the engine's state (a disease tick without the aura, a target the engine does not select, …). */
  readonly unmatched: { i: number; what: string }[] = [];
  /**
   * The trinket 71576 at each swing at Valdris the server or the engine procced it on: the swing's packet, the server's update
   * (DkView.trinketUpdateAfter), whether the engine procced, the engine's Invigorated stacks and maximum health after it, the
   * server's after its update.
   */
  readonly trinket: { i: number; update: number | null; procced: boolean; stacks: number; logged: number; max: number; loggedMax: number }[] = [];
  casts = 0;
  ticks = 0;
  swings = 0;
  readonly #units: Map<string, Unit>;
  readonly #state: CasterState;
  readonly #systems;
  readonly #first: number;
  readonly #last: number;
  readonly #until: number;
  /** Valdris's health on the server, once known (#trackHealth); the segment that recorded it, if any. */
  #health: { value: number; segment?: DkSegment } | null = null;
  /** Each recorded segment's health at its end, the replay's and the tool's (UnitHealth): equal when the tracking holds. */
  readonly tracked: { kind: string; from: number; end: number; logged: number }[] = [];
  /** The tracked health checked at each heal that overhealed (the health after it is the maximum): the tracked and the log's. */
  readonly healthChecks: { i: number; tracked: number; logged: number }[] = [];
  /**
   * Whether the capture's units are all Heroic Training Dummies (npc_training_dummy): then the fight is the server's combat with
   * them (#refs), not the first attack's until a decay segment.
   */
  readonly #dummies: boolean;
  /** Per dummy GUID Valdris is in combat with, the world ms its 5 s timer runs out (npc_training_dummy's _combatTimer). */
  readonly #refs = new Map<string, number>();
  /** The world ms of each decay segment's `.combatstop` (DkReplay.combatStopOf), in order. */
  readonly #stops: number[] = [];
  /** The world ms at which the replay left the fight, and why (a dummy's timer or a decay segment's `.combatstop`). */
  readonly fightEnds: { at: number; by: "dummy" | "combatstop" }[] = [];
  /** The client's cancels the replay followed (DkReplay.cancelsOf): the packet, the spell, whether the engine held it as a fight aura. */
  readonly cancels: { i: number; spell: number; engine: boolean }[] = [];
  readonly #cancels: ReadonlySet<number>;

  constructor(view: DkView, opts: ReplayOptions = {}) {
    this.view = view;
    const capture = view.capture;
    this.runNumber = opts.run ?? capture.packets[0]?.run ?? 0;
    const indices = capture.packets.flatMap((p, i) => ((p.run ?? 0) === this.runNumber ? [i] : []));
    if (!indices.length) throw new Error(`run ${this.runNumber} has no packets`);
    this.#first = indices[0]!;
    this.#last = indices.at(-1)!;
    this.#until = opts.until ?? this.#last;
    this.start = opts.start ?? DkReplay.startOf(view, this.runNumber);
    const { world, dk, units } = worldOf(capture, view.sheet);
    world.step = 1;
    this.world = world;
    this.dk = dk;
    this.#units = units;
    this.t0 = DkReplay.t0Of(view, this.runNumber);
    this.#dummies = capture.units.every((u) => u.entry === DUMMY_ENTRY);
    this.#cancels = DkReplay.cancelsOf(view);
    for (const s of capture.segments) if (s.run === this.runNumber && s.kind === "decay") this.#stops.push(DkReplay.combatStopOf(view, s) - this.t0);
    this.#stops.sort((a, b) => a - b);
    enableCaster(dk, 0);
    this.#state = casterState(dk)!;
    if (this.start.powerTick !== undefined) this.#state.powerTickAt = this.start.powerTick;
    dk.target = units.get(capture.units[0]!.guid)!.id;
    dk.power = this.start.power;
    if (this.start.graced.length) {
      // The fight since the grace's cap before the run, each graced slot off its cooldown then: its grace at the cap at its first use.
      world.combatStart = -RUNE_GRACE_PERIOD;
      for (const k of this.start.graced) { const r = this.#state.runes!.runes[k]!; r.readyAt = -RUNE_GRACE_PERIOD; r.cycled = true; }
    } else world.combatStart = null;
    if (this.start.health !== undefined) this.#health = { value: this.start.health };
    this.#systems = [spellRunner(() => null), expireAuras];
    this.#pad();
  }

  /**
   * The run's start (ReplayStart), from its first packets:
   * - `graced`: each slot whose first use in the run, in a cast that hit (its explicit target, or Valdris for a self spell),
   *   shows a grace (a passed share above 0); a first use that missed shows the miss's 1 500 ms, whatever the grace, and the
   *   grace it keeps is not read again (the next cycle starts its own, runes.ts graceOf): not graced;
   * - `power`: the value for which the engine's first SMSG_POWER_UPDATE of the run is the log's first, at the same packets (a
   *   probe replay up to the end of that server update; tried at 500 first, the change it shows then taken back, else every
   *   value in tens);
   * - `health`: healthStartOf, when a hit on Valdris comes before his health is known.
   */
  static startOf(view: DkView, run: number): ReplayStart {
    const cached = STARTS.get(view)?.get(run);
    if (cached) return structuredClone(cached);
    const start = DkReplay.#startOf(view, run);
    const runs = STARTS.get(view) ?? new Map<number, ReplayStart>();
    runs.set(run, start);
    STARTS.set(view, runs);
    return structuredClone(start);
  }

  static #startOf(view: DkView, run: number): ReplayStart {
    const capture = view.capture;
    const inRun = (i: number) => (capture.packets[i]!.run ?? 0) === run;
    const graced: number[] = [], seenSlots = new Set<number>();
    for (const [i, p] of capture.packets.entries()) {
      if (!inRun(i) || p.opcode !== "SMSG_SPELL_GO") continue;
      const go = p.d as GoD;
      if (go.caster !== capture.player || !go.runes || !DK_KIT.has(go.spell)) continue;
      const hit = go.hits.includes(capture.player) || go.hits.includes(capture.units[0]!.guid) || (!go.hits.length && !go.misses.length);
      for (const { rune, value } of go.runes.passed) {
        if (seenSlots.has(rune)) continue;
        seenSlots.add(rune);
        if (hit && value > 0) graced.push(rune);
      }
      if (seenSlots.size === 6) break;
    }
    graced.sort((a, b) => a - b);
    const powerTick = DkReplay.powerTickOf(view, run);
    const tick = powerTick !== undefined ? { powerTick } : {};
    const power = DkReplay.#powerStartOf(view, run, graced, tick);
    const start: ReplayStart = { power, graced, ...tick };
    const health = DkReplay.healthStartOf(view, run, start);
    return health !== undefined ? { ...start, health } : start;
  }

  /** startOf's runic power (its head). */
  static #powerStartOf(view: DkView, run: number, graced: number[], tick: { powerTick?: number }): number {
    const capture = view.capture;
    const inRun = (i: number) => (capture.packets[i]!.run ?? 0) === run;
    const first = capture.packets.findIndex((p, i) => inRun(i) && p.opcode === "SMSG_POWER_UPDATE" && (p.d as PowerD).unit === capture.player && (p.d as PowerD).power === POWER.RUNIC_POWER);
    if (first < 0) return 0;
    const logged = (capture.packets[first]!.d as PowerD).value;
    // The end of that server update: every packet at the same server time.
    let until = first;
    while (until + 1 < capture.packets.length && inRun(until + 1) && view.serverAt[until + 1] === view.serverAt[first]) until++;
    const probe = (power: number): number[] => {
      const r = new DkReplay(view, { run, start: { power, graced, ...tick }, until });
      try { r.run(); } catch (error) { if (!(error instanceof ProbeDone)) throw error; }
      return r.events.flatMap((x) => (x.ev.e === "powerUpdate" ? [x.ev.value] : []));
    };
    const fits = (power: number): boolean => { const seen = probe(power); return seen.length === 1 && seen[0] === logged; };
    const seen = probe(500);
    const guess = seen.length === 1 ? logged - (seen[0]! - 500) : undefined;
    // The guess, then the ends (a full bar clamps every gain before the first update), then every value in tens.
    const tried = new Set<number>();
    for (const power of [...(guess !== undefined && guess >= 0 && guess <= 1000 ? [guess] : []), 1000, 0, ...Array.from({ length: 101 }, (_, k) => k * 10)]) {
      if (tried.has(power)) continue;
      tried.add(power);
      if (fits(power)) return power;
    }
    throw new Error(`run ${run}: no runic power at the start gives the log's first SMSG_POWER_UPDATE (${logged}, packet ${first})`);
  }

  /**
   * Valdris's health at a run's start (ReplayStart.health), when a hit on him comes before his health is first known: derived
   * from that first known point, the run's first heal that overhealed (the health after it is the maximum), and the logged
   * events between, which the replay's tracking reads (the hits, the heals, Blood Tap's cost, Vampiric Blood's and
   * Invigorated's changes, the class head). The tracking adds the start to their sum wherever no cut acts (a heal to the
   * maximum, a hit to 0, a maximum that falls below the health): a probe replay up to that heal gives its tracked health for
   * one start, the difference to the maximum corrects it, and the starts one above and one below must move the check by one
   * each (no cut acted: the start is the only one the log allows). Undefined when no hit comes first, when a recorded segment
   * starts before that heal (the tool's `.damage` at its start is in no log, tools/parity-dk.ts wotn), or when the run has no
   * such heal: those hits stay at an unknown health (DkReplay.absorbs `known`).
   */
  static healthStartOf(view: DkView, run: number, start: ReplayStart): number | undefined {
    const capture = view.capture, player = capture.player;
    const inRun = (i: number) => (capture.packets[i]!.run ?? 0) === run;
    const known = capture.packets.findIndex((p, i) => inRun(i) && p.opcode === "SMSG_SPELLHEALLOG" && (p.d as HealD).target === player && (p.d as HealD).overheal > 0);
    if (known < 0) return undefined;
    const hit = capture.packets.findIndex((p, i) => inRun(i) && ((p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).target === player && (p.d as SwingD).damage + (p.d as SwingD).absorbed > 0)
      || (p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as DamageD).target === player && (p.d as DamageD).caster !== player)));
    if (hit < 0 || hit > known) return undefined;
    if (capture.segments.some((s) => s.run === run && s.health && s.from <= view.serverAt[known]!)) return undefined;
    const check = (health: number): { tracked: number; logged: number } => {
      const r = new DkReplay(view, { run, start: { ...start, health }, until: known });
      try { r.run(); } catch (error) { if (!(error instanceof ProbeDone)) throw error; }
      const c = r.healthChecks.find((x) => x.i === known);
      if (!c) throw new Error(`run ${run}: the probe's tracking did not reach the heal at packet ${known}`);
      return c;
    };
    const first = capture.packets.findIndex((_, i) => inRun(i));
    const max = view.maxHealthAt(first);
    // Where no cut acts the tracking is the start plus a constant: from the maximum, the difference corrects the start (twice:
    // a cut at the maximum). Else, as the tracking never falls when the start rises, the lowest start that reaches the logged
    // maximum, by bisection.
    let health = max;
    for (let k = 0; k < 2; k++) { const c = check(health); if (c.tracked === c.logged) break; health = Math.min(max, Math.max(1, health + c.logged - c.tracked)); }
    const logged = check(health).logged;
    if (check(health).tracked !== logged) {
      let lo = 1, hi = max;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (check(mid).tracked >= logged) hi = mid; else lo = mid + 1; }
      health = lo;
    }
    const at = check(health), up = check(health + 1), down = check(health - 1);
    if (at.tracked !== at.logged || up.tracked !== at.tracked + 1 || down.tracked !== at.tracked - 1 || health < 1 || health > max)
      throw new Error(`run ${run}: no single start health (${health}) meets the heal at packet ${known} (${at.tracked}, ${up.tracked}, ${down.tracked} for ${at.logged})`);
    return health;
  }

  /**
   * The removals of an aura on Valdris that the client asked for (CMSG_CANCEL_AURA, WorldSession::HandleCancelAuraOpcode
   * SpellHandler.cpp l.576–608), which no packet of the log shows: the packets that clear a slot of his 1 800–2 300 ms after the
   * start of one of the tool's buff re-applies (its `.aura` wave, the first SMSG_AURA_UPDATE of a capture buff on him after 5 s
   * without one), the moment of the tool's `camera --face` and `click-unit` after it (tools/parity-drive.ts Buffs.keep: the
   * wave, 1 500 ms, a Lua call). Each of the NPC capture's 7 re-applies is followed so, each time in slot 5, whatever it held
   * (Wisdom 48938, Rune Strike's window 56817, …): no rule of the server removes an aura by its slot. The replay removes the
   * engine's aura of that spell there, as it takes the fight's ends from the log.
   */
  static cancelsOf(view: DkView): Set<number> {
    const capture = view.capture, player = capture.player, buffs = new Set(capture.buffs);
    const isBuffUpdate = (i: number) => capture.packets[i]!.opcode === "SMSG_AURA_UPDATE" && (capture.packets[i]!.d as AuraD).unit === player && (capture.packets[i]!.d as AuraD).auras.some((a) => buffs.has(a.spell));
    const out = new Set<number>();
    let last = -Infinity;
    for (const [i, p] of capture.packets.entries()) {
      if (!isBuffUpdate(i)) continue;
      const t = view.serverAt[i]!, wave = t - last > 5000;
      last = t;
      if (!wave) continue;
      for (let j = i + 1; j < capture.packets.length && view.serverAt[j]! <= t + 2300 && (capture.packets[j]!.run ?? 0) === (p.run ?? 0); j++) {
        const q = capture.packets[j]!;
        if (view.serverAt[j]! < t + 1800 || q.opcode !== "SMSG_AURA_UPDATE" || (q.d as AuraD).unit !== player) continue;
        if ((q.d as AuraD).auras.some((a) => a.spell === 0)) out.add(j);
      }
    }
    return out;
  }

  /** The server time of a run's world ms 0: its first packet's, or its first segment's start if earlier. */
  static t0Of(view: DkView, run: number): number {
    const capture = view.capture;
    const first = capture.packets.findIndex((p) => (p.run ?? 0) === run);
    const firstSegment = capture.segments.filter((s) => s.run === run).reduce((m, s) => Math.min(m, s.from), Infinity);
    return Math.min(view.serverAt[first]!, Math.round(firstSegment));
  }

  /** The player's SMSG_POWER_UPDATEs of runic power in a run's decay segments, as packet indices (decay ticks: nothing else sends one there). */
  static decayTicksOf(view: DkView, run: number): number[] {
    const capture = view.capture;
    return capture.packets.flatMap((p, i) => {
      if ((p.run ?? 0) !== run || p.opcode !== "SMSG_POWER_UPDATE") return [];
      const d = p.d as PowerD;
      return d.unit === capture.player && d.power === POWER.RUNIC_POWER && segmentAt(capture, run, view.serverAt[i]!)?.kind === "decay" ? [i] : [];
    });
  }

  /**
   * The run's 2 s tick phase (ReplayStart.powerTick): the world ms of the first tick, from the run's first decay tick (its
   * server time, the receive time on the server's clock: late by the update and the delivery, within the tolerance). Undefined
   * when the run shows none.
   */
  static powerTickOf(view: DkView, run: number): number | undefined {
    const first = DkReplay.decayTicksOf(view, run)[0];
    if (first === undefined) return undefined;
    const phase = (((view.serverAt[first]! - DkReplay.t0Of(view, run)) % POWER_TICK_MS) + POWER_TICK_MS) % POWER_TICK_MS;
    return phase || POWER_TICK_MS;
  }

  /**
   * The server time of a decay segment's `.combatstop` (the tool sends StopAttack, then `.combatstop`, tools/parity-dk.ts
   * l.749–750; HandleCombatStopCommand cs_misc.cpp l.3272 on): no packet carries it, the log brackets it. It comes after the
   * segment's SMSG_ATTACKSTOP (the server handles the session's packets in order) and after the last 2 s tick before the
   * segment's first decay tick, which did not decay (Player::Regenerate decays only out of combat, P l.1951–1957), so after
   * that first decay tick − 2 000 (+ the tolerance: that tick's own time is late by up to it); and before the first decay tick.
   * The replay takes the earliest time the log allows; the first decay tick's time is then the bracket's (its value is compared).
   */
  static combatStopOf(view: DkView, s: DkSegment): number {
    const capture = view.capture;
    let stop = s.from;
    const inSegment = (i: number) => (capture.packets[i]!.run ?? 0) === s.run && view.serverAt[i]! >= s.from && view.serverAt[i]! <= s.to;
    const attackStop = capture.packets.findIndex((p, i) => p.opcode === "SMSG_ATTACKSTOP" && (p.d as { attacker: string }).attacker === capture.player && inSegment(i));
    if (attackStop >= 0) stop = Math.max(stop, view.serverAt[attackStop]!);
    const decay = DkReplay.decayTicksOf(view, s.run).find(inSegment);
    if (decay !== undefined) stop = Math.max(stop, view.serverAt[decay]! - POWER_TICK_MS + toleranceOf(capture));
    return stop;
  }

  /** The world's ms of packet i. */
  atOf(i: number): number { return this.view.serverAt[i]! - this.t0; }

  /** The DK's stream: the logged decisions, then the pad (the head). */
  #stream(decisions: number[], pad = NO): void { this.dk.rng = { s: 0, script: [...decisions, ...new Array<number>(PAD).fill(pad)] }; }
  /** The runner's stream between packets: the NO pad, refilled. */
  #pad(): void {
    const script = this.dk.rng?.script;
    if (!script || script.length < PAD / 2 || script.some((x) => x !== NO)) this.#stream([]);
  }
  /** After a call: its logged decisions were drawn (else `unmatched`). */
  #drew(i: number, decisions: number, what: string): void {
    const left = this.dk.rng!.script!.length;
    if (left > PAD) this.unmatched.push({ i, what: `${what}: the engine drew ${decisions - (left - PAD)} of its ${decisions} logged decisions` });
  }

  /** The runner and expireAuras in 1 ms steps up to `to`. */
  #advance(to: number): void {
    while (this.world.time < to) { this.#pad(); step(this.world, this.#systems); }
  }

  /** Runs the replay; `onPacket` before each packet's handling (the engine at its ms), `afterPacket` after it. */
  run(onPacket: (p: DkPacket, i: number, at: number) => void = () => {}, afterPacket: (p: DkPacket, i: number, at: number) => void = () => {}): this {
    const capture = this.view.capture;
    const segments = capture.segments.filter((s) => s.run === this.runNumber).sort((a, b) => a.from - b.from);
    this.#runPackets(onPacket, afterPacket, segments);
    this.#endHealth();
    // The server's update that sent the last packet comes up to the tolerance after the engine's exact ms (a 2 s tick, a rune):
    // what the engine has due within it is the last packet's.
    const mark = this.world.events.length;
    this.#endsUpTo(this.atOf(this.#last) + toleranceOf(capture));
    this.#advance(this.atOf(this.#last) + toleranceOf(capture));
    this.#collect(this.#last, mark);
    return this;
  }

  /** The engine's events since `mark`, of the kinds the server sends (and the disease ticks), as packet i's. */
  #collect(i: number, mark: number): void {
    for (const ev of this.world.events.slice(mark)) {
      if (COLLECTED.has(ev.e)) this.events.push({ i, ev });
      else if (ev.e === "damage" && ev.tick && ev.source === this.dk.id && DISEASES.has(ev.spell)) this.diseaseTicks.push({ i, ev });
    }
  }

  /** A recorded segment's end: its tracked health against the tool's; the tracking goes on. */
  #endHealth(): void {
    const h = this.#health;
    if (!h?.segment) return;
    this.tracked.push({ kind: h.segment.kind, from: h.segment.from, end: h.value, logged: h.segment.health!.end });
    delete h.segment;
  }

  #runPackets(onPacket: (p: DkPacket, i: number, at: number) => void, afterPacket: (p: DkPacket, i: number, at: number) => void, segments: DkSegment[]): void {
    const capture = this.view.capture;
    let segment = 0;
    for (let i = this.#first; i <= this.#until; i++) {
      const p = capture.packets[i]!;
      if ((p.run ?? 0) !== this.runNumber) continue;
      const at = this.atOf(i);
      const mark = this.world.events.length;
      // The segments that start by this packet: a decay leaves the fight, a fight segment enters it; a recorded health starts
      // the tracking.
      while (segment < segments.length && segments[segment]!.from - this.t0 <= at) {
        const s = segments[segment++]!;
        const from = Math.max(Math.round(s.from - this.t0), this.world.time);
        this.#endsUpTo(from);
        this.#advance(from);
        // A decay segment leaves the fight at its `.combatstop` (#stops); a fight segment enters it at its start, except at the
        // dummies, whose combat is the server's (#refs).
        if (s.kind !== "decay" && !this.#dummies) this.world.combatStart ??= from;
        this.#endHealth();
        // A recorded health starts the tracking anew (the tool's `.damage` before it is in no log).
        if (s.health) this.#health = { value: s.health.start, segment: s };
      }
      const recorded = this.#health?.segment;
      if (recorded && at > recorded.to - this.t0) this.#endHealth();
      this.#endsUpTo(at);
      this.#advance(at);
      // His maximum the server's (DkView.maxHealthAt: Invigorated and Vampiric Blood from the aura updates): the rules that read
      // it (Death Strike's heal, DK l.1654; Rune Tap's; Vampiric Blood's amount) read the server's. The engine's own Invigorated
      // (the trinket's proc placed from the log) moves it by its stamina from there (stamina.ts), compared at each proc (trinket).
      this.dk.maxHp = this.view.maxHealthAt(i);
      this.dk.hp = Math.min(this.dk.hp, this.dk.maxHp);
      onPacket(p, i, at);
      this.#handle(p, i, at);
      // What the packet's handling made due at its own ms (a missile landing at once, an aura of 0 ms) runs at that ms, as in
      // the runner's loop.
      this.#pad();
      for (const s of this.#systems) s(this.world);
      this.#collect(i, mark);
      afterPacket(p, i, at);
      if (i === this.#until && this.#until !== this.#last) throw new ProbeDone();
    }
  }

  #unit(guid: string): Unit | undefined { return this.#units.get(guid); }
  /** Valdris enters the fight (away from the dummies: at the first attack or hit, the head). */
  #inFight(at: number): void { if (!this.#dummies) this.world.combatStart ??= at; }

  /**
   * Valdris engages a dummy (CombatManager::SetInCombatWith → npc_training_dummy::JustEnteredCombat, npcs_special.cpp
   * l.314–317: its timer 5 s if the two were not in combat), or `hit`: it takes direct damage from him (DamageTaken l.319–332:
   * not for DOT, l.323–324; the timer 5 s again). A swing engages at any outcome (AtTargetAttacked U l.2789), a spell at its
   * hit or miss; a white swing deals damage when a part has damage, absorb or resist (U l.2080–2088), a spell's hit always
   * (DealSpellDamage after its log, S l.2949–2956, U l.1680, l.1002); a periodic tick is DOT (SAE l.6454) and engages nothing
   * (U l.1015).
   */
  #engage(guid: string, at: number, hit: boolean): void {
    if (!this.#dummies || !this.#units.has(guid) || guid === this.view.player) return;
    if (hit || !this.#refs.has(guid)) this.#refs.set(guid, at + DUMMY_COMBAT_MS);
    this.world.combatStart ??= at;
  }

  /**
   * The fight's ends up to `at`, in time order: a decay segment's `.combatstop`, and at the dummies each timer that runs out
   * (npc_training_dummy::UpdateAI l.335–352 ends that combat reference: a later swing, even a parried one, engages it anew
   * with a new 5 s; with no reference left Valdris leaves combat, Player::AtExitCombat PU l.1571–1578 clearing the graces:
   * runner.ts exitCombat). The creature's update that sees the timer at 0 comes within one server update (the tolerance).
   */
  #endsUpTo(at: number): void {
    for (;;) {
      const stop = this.#stops[0] ?? Infinity;
      // The dummy whose timer runs out first: its reference ends (a later swing or hit engages it anew, with a new timer).
      let ref: string | undefined, refEnd = Infinity;
      for (const [guid, end] of this.#refs) if (end < refEnd) { ref = guid; refEnd = end; }
      const next = Math.min(stop, refEnd);
      if (next > at) return;
      this.#advance(next);
      if (next === stop) {
        this.#stops.shift();
        if (this.world.combatStart !== null) this.fightEnds.push({ at: next, by: "combatstop" });
        this.#refs.clear();
        this.world.combatStart = null;
        continue;
      }
      this.#refs.delete(ref!);
      if (!this.#refs.size) { this.fightEnds.push({ at: next, by: "dummy" }); this.world.combatStart = null; }
    }
  }

  #handle(p: DkPacket, i: number, at: number): void {
    const player = this.view.player;
    switch (p.opcode) {
      case "SMSG_ATTACKSTART": {
        // Unit::Attack engages no combat at the dummies: the first swing does (#engage).
        const d = p.d as { attacker: string; victim: string };
        if (d.attacker === player || d.victim === player) this.#inFight(at);
        return;
      }
      case "SMSG_SPELL_GO": {
        const d = p.d as GoD;
        if (d.caster === player && DK_KIT.has(d.spell)) { this.#inFight(at); this.#cast(i, d, at); }
        if (d.caster === player) for (const g of [...d.hits, ...d.misses.map((m) => m.guid)]) this.#engage(g, at, false);
        return;
      }
      case "SMSG_ATTACKERSTATEUPDATE": {
        const d = p.d as SwingD;
        if (d.attacker === player) {
          this.#inFight(at);
          this.#swing(d, this.dk, this.#unit(d.target), i, at);
          this.#engage(d.target, at, d.damage + d.absorbed + d.resisted > 0);
        } else if (d.target === player) { this.#inFight(at); this.#taken(i, d, at); }
        return;
      }
      case "SMSG_PERIODICAURALOG": {
        const d = p.d as PeriodicD;
        if (d.caster === player && DISEASES.has(d.spell)) this.ticks++;
        return;
      }
      case "SMSG_SPELLNONMELEEDAMAGELOG": {
        const d = p.d as DamageD;
        if (d.target === player && d.caster !== player) this.#spellTaken(i, d, at);
        if (d.caster === player) this.#engage(d.target, at, true);
        return;
      }
      case "SMSG_SPELLHEALLOG": {
        const d = p.d as HealD;
        if (d.target !== player) return;
        const max = this.view.maxHealthAt(i + 1);
        if (d.overheal > 0) {
          // The health after a heal that overhealed is the maximum: a check of the tracking, else its start.
          if (this.#health) this.healthChecks.push({ i, tracked: this.#health.value + d.heal - d.overheal, logged: max });
          this.#health = { ...this.#health, value: max };
        } else if (this.#health) this.#health.value = Math.min(max, this.#health.value + d.heal);
        return;
      }
      case "SMSG_AURA_UPDATE": case "SMSG_AURA_UPDATE_ALL": {
        const d = p.d as AuraD;
        if (d.unit === player && this.#cancels.has(i)) {
          // The client's cancel (cancelsOf): the auras the update clears, the engine's too where it holds them as fight auras.
          const after = new Set(this.view.aurasAt(player, i + 1));
          for (const a of this.view.aurasAt(player, i)) {
            if (after.has(a)) continue;
            const mine = this.dk.auras.find((x) => x.spell === a.spell && !this.view.sheet.auras.includes(x.spell));
            if (mine) removeAuraEntry(this.world, this.dk, mine, "cancel", at);
            this.cancels.push({ i, spell: a.spell, engine: !!mine });
          }
        }
        const h = this.#health;
        if (d.unit !== player || !h) return;
        // Vampiric Blood's health comes and goes with it (HandleAuraModIncreaseHealth SAE l.4491–4506: +amount at its apply; at
        // its end −amount, or 1 when the health is not above it); a lower maximum cuts the health (Unit::SetMaxHealth U l.12069 on).
        const vb = (k: number) => this.view.aurasAt(player, k).find((a) => a.spell === VAMPIRIC_BLOOD);
        const before = vb(i), after = vb(i + 1);
        if (before && !after) { const amount = this.view.vampiricBloodOf(before); h.value = h.value > amount ? h.value - amount : 1; }
        if (!before && after) h.value += this.view.vampiricBloodOf(after);
        // Invigorated stacked once more while held: Aura::SetStackAmount (SA l.1048–1076) changes its amount through
        // AuraEffect::ChangeAmount (SAE l.713–745), which removes the effect and applies it again (HandleEffect false, then
        // true, with AURA_EFFECT_HANDLE_CHANGE_AMOUNT); HandleAuraModStat (SAE l.4225–4255) runs for that mask
        // (AURA_EFFECT_HANDLE_CHANGE_AMOUNT_MASK, SpellAuraDefines.h l.49), so for that moment the maximum is the one without
        // it (Player::UpdateMaxHealth StatSystem.cpp l.313–324), and Unit::SetMaxHealth cuts the health to it (U l.12103–12104).
        // A refresh at its cap changes no amount (the REAPPLY mask only, l.45): nothing.
        const stacks = (k: number) => { const a = this.view.aurasAt(player, k).find((x) => x.spell === INVIGORATED); return a ? a.stacks ?? 1 : 0; };
        if (stacks(i) > 0 && stacks(i + 1) > 0 && stacks(i) !== stacks(i + 1))
          h.value = Math.min(h.value, this.view.maxHealthWithout(i, INVIGORATED));
        h.value = Math.min(h.value, this.view.maxHealthAt(i + 1));
        return;
      }
      default: return;
    }
  }

  /** A white swing's procs (procs.ts procMelee), the log's outcome; an outcome procMelee does not tell (evade, immune, deflect) is not built. */
  #swing(d: SwingD, attacker: Unit, victim: Unit | undefined, i: number, at: number): void {
    if (!victim) { this.unmatched.push({ i, what: `a swing at ${d.target}, not a unit of the capture` }); return; }
    if (d.outcome === "evade" || d.outcome === "immune" || d.outcome === "deflect") throw new Error(`packet ${i}: a swing's ${d.outcome} is not built in the replay`);
    // The trinket's proc at Valdris the log's (DkView.trinketUpdateAfter): YES for every proc of the swing (the others are certain).
    const update = victim === this.dk ? this.view.trinketUpdateAfter(i) : null;
    this.#stream([], update !== null ? YES : NO);
    const held = () => this.dk.auras.find((a) => a.spell === INVIGORATED);
    const before = held()?.until;
    procMelee(this.world, attacker, victim, 0, { outcome: d.outcome, damage: d.damage, blocked: d.blocked, fullBlock: d.state === 5, absorbed: d.absorbed }, 1, at);
    if (victim === this.dk && (update !== null || held()?.until !== before)) {
      const logged = update === null ? undefined : this.view.aurasAt(this.view.player, update + 1).find((a) => a.spell === INVIGORATED);
      this.trinket.push({ i, update, procced: held()?.until !== before, stacks: held()?.stacks ?? 0, logged: logged ? logged.stacks ?? 1 : 0,
        max: this.dk.maxHp, loggedMax: update === null ? 0 : this.view.maxHealthAt(update + 1) });
    }
    this.swings++;
  }

  /** absorbDamage at Valdris with his tracked health (the class head), then the health less the logged damage. */
  #absorb(i: number, attacker: Unit, damage: number, logged: number, school: number, spell: SpellInfo | null, kind: "melee" | "direct", decisions: number[], dealt: number, at: number): void {
    const dk = this.dk;
    const tracked = this.#health;
    const keep = { hp: dk.hp, maxHp: dk.maxHp };
    if (tracked) { dk.hp = tracked.value; dk.maxHp = this.view.maxHealthAt(i); }
    this.#stream(decisions);
    const r = absorbDamage(this.world, attacker, dk, damage, school, spell, kind, at);
    this.#drew(i, decisions.length, "the absorb");
    this.absorbs.push({ i, engine: r.absorbed, logged, damage, health: dk.hp, max: dk.maxHp, known: !!tracked });
    if (tracked) { dk.hp = keep.hp; dk.maxHp = keep.maxHp; tracked.value = Math.max(0, tracked.value - dealt); }
  }

  /** The NPC's swing at Valdris: the absorbs of a hit, then its procs. */
  #taken(i: number, d: SwingD, at: number): void {
    const npc = this.#unit(d.attacker);
    if (!npc) { this.unmatched.push({ i, what: `a swing by ${d.attacker}, not a unit of the capture` }); return; }
    if (d.damage + d.absorbed > 0) this.#absorb(i, npc, d.damage + d.absorbed, d.absorbed, 1, null, "melee", [], d.damage, at);
    this.#swing(d, npc, this.dk, i, at);
  }

  /**
   * The NPC's spell at Valdris: Spell Deflection's roll the log's: deflected when the logged absorb is at least Spell
   * Deflection's share of the hit (its effect 0's percent, DK l.2314–2318, l.2332–2333); Will of the Necropolis's alone (its
   * 15 % below 35 % health) stays below it.
   */
  #spellTaken(i: number, d: DamageD, at: number): void {
    const npc = this.#unit(d.caster);
    if (!npc) { this.unmatched.push({ i, what: `spell ${d.spell} by ${d.caster}, not a unit of the capture` }); return; }
    const damage = d.damage + d.absorbed;
    const share = pctOf(damage, calcValue(this.dk, { ...recordOf(SPELL_DEFLECTION)!, id: SPELL_DEFLECTION }, 0, { s: 1 }));
    this.#absorb(i, npc, damage, d.absorbed, d.school, spellInfo(d.spell), "direct", [d.absorbed >= share ? YES : NO], d.damage, at);
  }

  /** The logged packet of `opcode` for this cast after packet i (the same spell, caster and target), up to the next go of the spell. */
  #after<T extends { spell: number; caster: string; target: string }>(i: number, opcode: string, spell: number, target: string): T | undefined {
    const packets = this.view.capture.packets;
    for (let j = i + 1; j < packets.length && j <= i + 60; j++) {
      const q = packets[j]!;
      if (q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).spell === spell && (q.d as GoD).caster === this.view.player) return undefined;
      if (q.opcode !== opcode) continue;
      const d = q.d as T;
      if (d.spell === spell && d.caster === this.view.player && d.target === target) return d;
    }
    return undefined;
  }

  /** The logged runic power after the go's TakePower: the SMSG_POWER_UPDATE just before it at its server time, if any. */
  #loggedPower(i: number): number | undefined {
    const packets = this.view.capture.packets;
    for (let j = i - 1; j >= 0 && this.view.serverAt[j] === this.view.serverAt[i]; j--) {
      const q = packets[j]!;
      if (q.opcode === "SMSG_POWER_UPDATE" && (q.d as PowerD).unit === this.view.player && (q.d as PowerD).power === POWER.RUNIC_POWER) return (q.d as PowerD).value;
    }
    return undefined;
  }

  /** The cast as cast.ts launch does it (the head), with the log's results, damage and crits. */
  #cast(i: number, go: GoD, at: number): void {
    const world = this.world, dk = this.dk, state = this.#state;
    const spell = spellInfo(go.spell);
    const explicit = this.#unit(this.view.capture.units[0]!.guid)!;
    // Spell::prepare's context as castable.ts planCast makes it: the range's and the cost's spell mods, the cast time (0).
    const ctx: CastContext = { spell: spell.id, applied: [] };
    if (takesUnitTarget(spell)) inRange(dk, explicit, spell, true, ctx);
    const cost = powerCostOf(dk, spell, ctx);
    ctx.castTime = castTimeOf(dk, spell, ctx);
    if (ctx.castTime) throw new Error(`spell ${spell.id}: a cast with a cast time is not built in the replay`);
    // The targets (selectTargets) with the log's results; a unit the engine selects and the log does not name, or the reverse,
    // is unmatched and left out.
    const selected = selectTargets(world, dk, explicit, spell, ctx);
    const logged = new Map<string, HitResult>([...go.hits.map((g) => [g, "hit"] as const), ...go.misses.map((m) => [m.guid, resultOfReason(m.reason)] as const)]);
    const units: Unit[] = [], masks: (number | undefined)[] = [], results: HitResult[] = [];
    selected.units.forEach((u, k) => {
      const result = logged.get(this.view.guidOf(u));
      if (result === undefined) { this.unmatched.push({ i, what: `spell ${spell.id}: the engine selects ${u.name}, the log does not name it` }); return; }
      logged.delete(this.view.guidOf(u));
      units.push(u); masks.push(selected.masks?.[k]); results.push(result);
    });
    for (const g of logged.keys()) this.unmatched.push({ i, what: `spell ${spell.id}: the log names ${g}, the engine does not select it` });
    // TakePower (cast.ts takePower l.677–702).
    this.#takePower(i, spell, explicit, units, results, cost, at, ctx);
    // launchTargets (l.467–506): HANDLE_LAUNCH, effect by effect.
    this.#stream([]);
    const triggers = (e: EffectData): boolean => e.effect === EFFECT.TRIGGER_SPELL && !isAbsentSpell(e.trigger);
    for (const e of spell.effects) {
      if (triggers(e) && !launchTriggerNeedsTarget(spell, e)) castTriggered(world, dk, explicit, e.trigger, at);
      else if (e.effect === EFFECT.ACTIVATE_RUNE) this.#activateRunes(spell, e, ctx, at);
    }
    // Per target: its LAUNCH_TARGET handlers, then its hit as the log has it.
    const hits: TargetHit[] = units.map((unit, k) => {
      const mask = masks[k];
      const masked = mask !== undefined ? { mask } : {};
      if (results[k] !== "hit") return { unit, miss: true, result: results[k]!, damage: 0, heal: 0, crit: false, ...masked };
      for (const e of spell.effects) {
        if (mask !== undefined && !((mask >> e.i) & 1)) continue;
        if (triggers(e) && launchTriggerNeedsTarget(spell, e) && unit === (e.target === 1 ? dk : explicit)) castTriggered(world, dk, unit, e.trigger, at);
        else if (e.effect === EFFECT.INTERRUPT_CAST) interruptCastEffect(world, unit, dk, spell.cast.duration, at);
      }
      const guid = this.view.guidOf(unit);
      const dmg = this.#after<DamageD>(i, "SMSG_SPELLNONMELEEDAMAGELOG", spell.id, guid);
      const healLog = this.#after<HealD>(i, "SMSG_SPELLHEALLOG", spell.id, guid);
      let heal = 0;
      for (const e of spell.effects) if ((e.effect === EFFECT.HEAL || e.effect === EFFECT.HEAL_PCT) && (mask === undefined || (mask >> e.i) & 1)) heal += launchHeal(world, dk, unit, spell, e, dk.rng!, ctx, at);
      return {
        unit, miss: false, result: "hit" as const, damage: dmg ? dmg.damage + dmg.absorbed + dmg.resisted + dmg.blocked : 0, heal,
        crit: dmg ? dmg.crit : healLog ? healLog.crit : false, ...masked,
      };
    });
    // SMSG_SPELL_GO after the launch phase, its rune list first (runeList l.660–663).
    const runes = state.runes;
    if (sendsRuneList(dk, spell, runes)) emitRuneList(world, dk, runes!, spell, ctx.runesState ?? 0, at);
    emit(world, { e: "spell", unit: dk.id, spell: spell.id, target: units.includes(explicit) || !units.length ? explicit.id : units[0]!.id });
    this.#stream([]);
    procCast(world, dk, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
    this.casts++;
    if (spell.cast.speed > 0) {
      // A missile (l.615–623), landed by the runner at its ms.
      if (hits.length !== 1 || hits[0]!.heal > 0 || hits[0]!.mask !== undefined) throw new Error(`spell ${spell.id}: a missile with ${hits.length} targets, a heal or an effect mask is not built in the replay`);
      const hit = hits[0]!;
      removeSpellMods(world, dk, ctx, at);
      state.missiles.push({ spell: spell.id, target: hit.unit.id, launched: at, lands: at + travelTime(dk, hit.unit, spell), miss: hit.miss, result: hit.result, damage: hit.damage, heal: 0, crit: hit.crit, ctx });
      return;
    }
    // landAll (l.640–651): the persistent area at its destination (the first unit's place, the head), each target, the FINISH procs.
    for (const e of spell.effects) if (e.effect === EFFECT.PERSISTENT_AREA_AURA) {
      this.#stream([]);
      createArea(world, dk, state, spell, e, { x: explicit.pos.x, y: explicit.pos.y }, at, ctx);
    }
    for (const hit of hits) {
      const guid = this.view.guidOf(hit.unit);
      const decisions: number[] = [];
      // Death Strike's heal: its crit, the first draw of the hit (the head). No heal logged is a heal of 0 (no disease on the
      // target: DK l.1652–1653; DoAllEffectOnTarget logs a heal above 0 only, S l.2827), whose crit changes nothing.
      const heals = !hit.miss && (hit.heal > 0 || spell.id === DEATH_STRIKE);
      if (!hit.miss && spell.id === DEATH_STRIKE) decisions.push(this.#after<HealD>(i, "SMSG_SPELLHEALLOG", DEATH_STRIKE_HEAL, this.view.player)?.crit ? YES : NO);
      const dmg = hit.miss ? undefined : this.#after<DamageD>(i, "SMSG_SPELLNONMELEEDAMAGELOG", spell.id, guid);
      this.#stream(decisions, dmg && dmg.blocked > 0 ? YES : NO);
      // A heal's event carries what it healed (heal.ts healBySpell), and the engine's health is not the server's outside a
      // tracked segment: at health 1 the event carries the whole heal, the log's `heal` (before its overheal).
      const keep = dk.hp;
      if (heals) dk.hp = 1;
      hitTarget(world, dk, spell, ctx, hit, at, takesUnitTarget(spell) ? explicit : null);
      if (heals) dk.hp = keep;
      this.#drew(i, decisions.length, `spell ${spell.id} at ${hit.unit.name}`);
    }
    this.#stream([]);
    procFinish(world, dk, spell, ctx, hits.some((h) => !h.miss && h.crit), at);
    removeSpellMods(world, dk, ctx, at);
  }

  /** Spell::TakePower (cast.ts takePower l.677–702) with the explicit target's logged result; a refund's irand the log's. */
  #takePower(i: number, spell: SpellInfo, explicit: Unit, units: Unit[], results: HitResult[], cost: number, at: number, ctx: CastContext): void {
    const world = this.world, dk = this.dk;
    if (spell.cast.powerType !== POWER.RUNE && !cost) return;
    const k = units.indexOf(explicit);
    const hit = k < 0 || results[k] === "hit";
    switch (spell.cast.powerType) {
      case POWER.RUNE: this.#stream([]); takeRunePower(world, dk, this.#state, spell, hit, at, ctx); return;
      // ModifyHealth(−cost) (l.5547–5552), logged nowhere: the tracked health too.
      case POWER.HEALTH: dk.hp -= cost; if (this.#health) this.#health.value -= cost; return;
      case POWER.RUNIC_POWER: {
        const left = hit ? cost : Math.trunc(applyModF(dk, spell, OP.SPELL_COST_REFUND_ON_FAIL, cost, ctx));
        if (!left) return;
        if (hit) { modifyRunicPower(world, dk, -left); return; }
        const after = this.#loggedPower(i);
        const taken = after === undefined ? 0 : (dk.power ?? 0) - after;
        const max = Math.trunc(left / 4);
        if (!(taken >= 0 && taken <= max)) { this.unmatched.push({ i, what: `spell ${spell.id}: a refund of ${taken} outside 0–${max}` }); return; }
        // ModifyPower(−irand(0, cost / 4)) (l.5560–5563), its draw the logged value's.
        this.#stream([drawFor(0, max, taken)]);
        modifyRunicPower(world, dk, -range(dk.rng!, 0, max));
        this.#drew(i, 1, `spell ${spell.id}'s refund`);
        return;
      }
      default: throw new Error(`spell ${spell.id}: power type ${spell.cast.powerType} is not built in the replay`);
    }
  }

  /** Spell::EffectActivateRune at LAUNCH (cast.ts activateRuneEffect l.516–524). */
  #activateRunes(spell: SpellInfo, e: EffectData, ctx: CastContext, at: number): void {
    const runes = this.#state.runes;
    const dk = this.dk;
    if (dk.kind !== "player" || dk.cls !== "deathknight" || !runes) return;
    ctx.runesState = runesState(runes, at);
    const count = effectValue(dk, spell, e, dk.rng!, ctx);
    if (activateRunes(this.world, runes, spell.id, e, count, at)) castTriggered(this.world, dk, dk, EFFECT_CASTS[EFFECT.ACTIVATE_RUNE]![0]!, at);
  }
}
