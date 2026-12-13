// The engine's view and replay of the Restoration Druid's reference captures (stage S3b, docs/superpowers/plans/2026-11-25-resto-druid-s3b.md
// Task 9): Paritydru's sheet as the server held it (enhancements false, as S0's parity; without Tree of Life's passive 5420, which the
// server character lacks, below; without the form in the caster segment; without the Glyph of Swiftmend in the noglyph segment), a unit
// per raid member with the health and maximum health of every server update (SMSG_(COMPRESSED_)UPDATE_OBJECT's values) and the auras of
// the log (SMSG_AURA_UPDATE), the two NPCs with the threat the server listed; and a replay that runs the engine's runner in 1 ms steps
// with the druid's logged casts launched at their go's server time (SMSG_SPELL_GO's GameTime, S l.5046), each draw handed its logged
// decision. Checked against the engine's own runner by tests/parity-druid-view.test.ts (Step 3).
//
// The engine paths the replay runs (Step 1; cast.ts unless named):
// - launch (l.781–823): selectTargets (Wild Growth's script, druid.ts l.129–143; Tranquility's party area at the channel, l.245),
//   the hit rolls, takePower (l.868–902: the mana and the five-second rule's lastSpend), the cooldown, launchTargets with
//   launchDamage (l.585–628: heal.ts launchHeal, the effect's roll `effectValue` damage.ts l.75, Swiftmend's case heal.ts l.214, then
//   one crit roll per target l.625), the `spell` event, procCast, then the channel (startChannel l.760) and landAll (l.836–850):
//   threat.ts threatSpells (the SpellLevel part), hitTarget per target (l.955–1036: the aura, Nourish's healHitTarget hook druid.ts
//   l.107–118, critHeal, healBySpell (the heal log casterState(druid).heals), the heal's threat forwardAssistThreat l.1023, procHit),
//   procFinish;
// - the HoTs: applyAura at the hit (amounts at apply, the done bonus without MOD_HEALING_DONE_PERCENT, heal.ts l.94), their ticks by
//   the runner (tick l.1191, healTick heal.ts l.293: the done percent and the taken bonus at the tick), Wild Growth's decay
//   (druid.ts l.162–184), Lifebloom's bloom at its expiry (druid.ts l.66–83), Tranquility's periodic trigger (l.1268–1282);
// - Living Seed (druid.ts l.236–259): the seed on a crit, its bloom when the NPC's swing hits the holder (procs.ts procMelee l.723);
// - the runner's mana regeneration (runner.ts l.516–533: the casting rate below 5 000 ms since the last spend, U l.13330–13333, the
//   resting rate after it, plus a held MOD_POWER_REGEN, the Coliseum trinket's Energized 67696).
//
// Every draw from a stream, in order, per event kind (the oracle below classifies each by its call site):
// - a direct heal at launch: its effect's roll (effectValue, for DieSides above 1: Healing Touch, Regrowth's heal, Nourish), then its
//   crit (launchDamage's rollChance, at chance 0 too); per target, in the target order;
// - a triggered heal (Tranquility's 48445 per party member, Lifebloom's bloom 33778, Living Seed's bloom 48503): its crit (DieSides 1: no roll);
// - a HoT tick: its crit (healTick, heal.ts l.299: chance 0, the HoTs cannot crit), then the PERIODIC_HEAL procs;
// - every proc candidate that passes its checks: its chance (procs.ts l.275), at 100 % too (Living Seed 48496 on a crit: certain);
//   Revitalize's own roll after its proc (druid.ts l.273, Fable's decision 5, S3a), Echoes of Light's target, the T10 4P.
// The decisions: a roll the value the log's heal implies (searched), a crit the log's flag; every other draw NO (0.999999): every chance
// below 100 % fails and a certain proc procs (Living Seed, Nature's Grace 16886, the relic's Soothing 71184, the Coliseum trinket's
// Energized 67696: the engine's own). The one chance proc that changes the druid's numbers, Omen of Clarity's Clearcasting 16870, is
// taken from the log: its aura on Paritydru as the log shows it (MIRRORED). Revitalize (its energizes), Echoes of Light 71610 and the T10 4P's procs are not the engine's here: Task 11 counts their
// rates. Echoes of Light and the T10 4P's Rejuvenation 70691 are cast by the engine at their logged go from the logged heal that
// triggered them (#chanceProc), so that their heals, ticks, threat and procs are the engine's; Revitalize's energizes give their threat
// through the engine's rule (#loggedThreat).
//
// Searching the decisions: the engine's world is plain data (structuredClone), so each moment that may draw (a launch, a step with due
// work of the druid's auras, a swing at the tank) runs on a copy first with every draw NO; a crit the log has and the copy has not
// flips the crit draws one by one, and a roll is searched by bisection on its draw (the heal grows with it), until the copy's heals
// are the log's; the copy then becomes the world. What no decision reaches is `unmatched`.
//
// Tree of Life's passive 5420 (finding 1 of the capture, night report "Resto Druid S3b, live captures"): the talent 65139 teaches the
// form 33891 and the passive 5420 (LEARN_SPELL effects 0 and 1; Player::_addTalentAurasAndSpells P l.3126–3137 learns both, and 5420,
// with Stances 0, is cast at once and in every form: IsNeedCastPassiveSpellAtLearn P l.3419–3426). The engine's premade holds it
// (sheet.ts l.320–322): −20 % cost of Rejuvenation, Regrowth, Lifebloom and Wild Growth (SPELLMOD_COST, class mask [0x50, 0x4000010]).
// Paritydru on the server lacks it: `.learn 65139` is refused because the talent has a LEARN_SPELL effect (Player::_addSpell P
// l.3327–3333), and the setup learnt 33891 alone. So the view's sheet is the premade without 5420 (TREE_PASSIVE), and its costs are the
// server's (Rejuvenation 572, Lifebloom 978, Wild Growth 804, in both forms).

import { readFileSync } from "node:fs";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { addUnit, createWorld, inWorld, step } from "../src/engine/world.ts";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { expireAuras, removeAuraEntry } from "../src/engine/combat.ts";
import { casterState, enableCaster, planCast, spellRunner } from "../src/engine/spells/runner.ts";
import { castTriggered, forwardAssistThreat, launch, selectTargets, tick } from "../src/engine/spells/cast.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { formAreasOf } from "./druid-helpers.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { DRUID_KIT, GLYPH_OF_SWIFTMEND, LOGGED, TREE, VIGILANCE, type DruidFixture, type DruidPacket, type DruidSegment } from "../tools/parity-druid.ts";
import type { AuraSlot, PeriodicEntry, SpellGo } from "../tools/parity-spells-decode.ts";

const load = (name: string): DruidFixture => JSON.parse(readFileSync(new URL(`./fixtures/spells/${name}`, import.meta.url), "utf8")) as DruidFixture;
let raid: DruidFixture | undefined, mana: DruidFixture | undefined;
/** The captures, read at their first use (9 MB and 4 MB). */
export const RAID = (): DruidFixture => (raid ??= load("paritydru-raid.json"));
export const MANA = (): DruidFixture => (mana ??= load("paritydru-mana.json"));
/** Paritydru's race: Night Elf (4), as tests/druid-helpers.ts druidSheet and the S0 fixture. */
export const PARITYDRU_RACE = 4;
/** A time the server reaches only at its next update: one map update plus the run's jitter (S2b's toleranceOf). */
export const toleranceOf = (c: DruidFixture): number => c.config.mapUpdateInterval + c.clock.jitter;
/** The mana tolerance for a span the server's update cuts: the regeneration over one tolerance, rounded up, plus 1 for the fraction. */
export const manaToleranceOf = (c: DruidFixture, perSecond: number): number => Math.ceil(perSecond * toleranceOf(c) / 1000) + 1;

/** A decoder's result as the fixture stores it: GUIDs as 0x… text. */
export type Json<T> = T extends bigint ? string : T extends readonly (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
export type GoD = Json<SpellGo>;
export type HealD = { target: string; caster: string; spell: number; heal: number; overheal: number; absorbed: number; crit: boolean };
export type PeriodicD = { target: string; caster: string; spell: number; entry: PeriodicEntry };
export type PowerD = { unit: string; power: number; value: number };
export type EnergizeD = { target: string; caster: string; spell: number; power: number; amount: number };
export type AuraD = { unit: string; auras: Json<AuraSlot>[] };
export type ValuesD = { units: { guid: string; health?: number; maxHealth?: number; mana?: number; maxMana?: number }[] };
export type ThreatD = { unit: string; highest: string | null; entries: { victim: string; threat: number }[] };
export type StartD = { caster: string; spell: number; castMs: number; power: number | null };
export type SwingD = { attacker: string; target: string; damage: number; outcome: string; blocked: number; absorbed: number; state: number; hitInfo: number };

/** The packets of one opcode, typed. */
export const ofKind = <T>(capture: DruidFixture, opcode: string): (DruidPacket & { d: T; i: number })[] =>
  capture.packets.flatMap((p, i) => (p.opcode === opcode ? [{ ...p, i } as DruidPacket & { d: T; i: number }] : []));

/** Tree of Life's passive (the head): the server character lacks it. */
export const TREE_PASSIVE = 5420;
/** Master Shapeshifter's Tree boost (specs.ts MASTER_SHAPESHIFTER), which the form brings. */
export const TREE_BOOST = 48422;
/**
 * Paritydru's raid buffs as the server held them (every segment's record, and no aura update removes one): the S0 parity's RAID_BUFFS
 * less Blessing of Kings 25898 and Blessing of Might 48934, which the setup did not apply.
 */
export const SHEET_BUFFS: readonly number[] = [43002, 48074, 48162, 48470, 48942, 48938, 57623];
/**
 * The chance procs on Paritydru the replay takes from the log (the head): Omen of Clarity's Clearcasting (3.5 procs a minute, its
 * draw NO). His certain procs are the engine's own and compared with the log: Soothing 71184 (the relic 71178, 100 % on a Rejuvenation
 * tick), Energized 67696 (the Coliseum trinket 67698, 100 % on a cast), Nature's Grace 16886 (61346, 100 % on a crit).
 */
export const MIRRORED: ReadonlySet<number> = new Set([LOGGED.clearcasting]);
/** The certain procs on Paritydru (MIRRORED's head): the engine's own. */
export const PROCS: ReadonlySet<number> = new Set([LOGGED.relicBuff, LOGGED.trinketBuff, 16886]);
/**
 * Auras of the log without a record in characters.json, each inert for every comparison (Spell.dbc, read with tools/spell-dump.ts on
 * 26 Nov 2026), with the reason. The view throws on any other aura without a record.
 */
export const INERT: Readonly<Record<number, string>> = {
  6562: "Heroic Presence: +1 % hit (aura 55), no heal, cost or mana",
  47440: "Commanding Shout: maximum health (aura 230); the members' maxima come from the update values",
  57567: "Fel Intelligence (an imp's area intellect and spirit): suppressed by Arcane Brilliance 43002 and Prayer of Spirit 48074 (the higher of one spell group); the maximum mana stays 22 461 and the resting rate 838/5 with and without it",
  2565: "Shield Block (the tank's block chance and value)", 871: "Shield Wall (the tank's damage taken)", 5302: "Defensive State (the tank's Revenge)",
  58374: "Glyph of Blocking (the tank's block value)", 71577: "Invigorated (the tank's trinket: stamina, maximum health from the update values)",
  28880: "Gift of the Naaru (the tank's own HoT: his health from the update values)", 29131: "Bloodrage (the tank's rage)",
  25990: "Graccu's Mince Meat Fruitcake (the tank's food: health from the update values)",
};
/**
 * The aura types the heal path reads on a healed unit (heal.ts healingTaken, healBySpell): MOD_HEALING 115, MOD_HEALING_PCT 118, MOD_HOT_PCT
 * 259, MOD_HEALING_RECEIVED 283, SCHOOL_HEAL_ABSORB 301. A member's aura of another caster is mirrored only with one of them; the others
 * (Devotion Aura's armour, the tank's Enrage, Blood Reserve's proc, his stance auras) change no heal and are left out, so that their
 * scripts and procs, which belong to the bots' play, do not run in the replay.
 */
const HEAL_READ: ReadonlySet<number> = new Set([115, 118, 259, 283, 301]);
export const readsHeal = (spell: number): boolean => (recordOf(spell)?.effects ?? []).some((e) => HEAL_READ.has(e.aura));
/** An aura that controls its holder (UNIT_STATE_CONTROLLED: MOD_CONFUSE 5, MOD_FEAR 7, MOD_STUN 12; mods.ts isControlled): the NPCs' are mirrored. */
const controls = (spell: number): boolean => (recordOf(spell)?.effects ?? []).some((e) => e.aura === 5 || e.aura === 7 || e.aura === 12);
/** The druid's own auras on the members, made by the engine's casts (not mirrored): the kit's auras, Living Seed, the Tree aura, the T10 Rejuvenation. */
const DRUID_MADE: ReadonlySet<number> = new Set([...DRUID_KIT, LOGGED.livingSeed, TREE.aura, LOGGED.t10Rejuvenation, VIGILANCE]);

/** A logged aura in a slot (SMSG_AURA_UPDATE, SA l.189–221): its caster, stacks, durations, the packet that applied it and its server time. */
export interface LogAura { slot: number; spell: number; caster: string; stacks: number; duration: number; maxDuration: number; applied: number; at: number }

/**
 * Each packet's time on the server's clock (ms): a go's own (SMSG_SPELL_GO's GameTime, S l.5046); any other packet's receive time
 * on that clock, kept between the gos before and after it and never before the packet before it (S2b's serverTimes).
 */
export function serverTimes(capture: DruidFixture): number[] {
  const goTime = (p: DruidPacket): number | undefined => (p.opcode === "SMSG_SPELL_GO" ? (p.d as GoD).time : undefined);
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

/** Binary search: the last entry of `list` (sorted by `i`) whose index is below `i`. */
function before<T extends { i: number }>(list: readonly T[] | undefined, i: number): T | undefined {
  if (!list) return undefined;
  let lo = 0, hi = list.length - 1, found: T | undefined;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid]!.i < i) { found = list[mid]; lo = mid + 1; } else hi = mid - 1; }
  return found;
}

export class DruidView {
  readonly capture: DruidFixture;
  readonly player: string;
  readonly serverAt: number[];
  readonly members: DruidFixture["members"];
  /** Per GUID, the auras from packet i on (the slot map after packet i − 1). */
  readonly #timeline = new Map<string, { i: number; auras: LogAura[] }[]>();
  /** Per GUID, the update values (health, maximum, mana) with their packet. */
  readonly #values = new Map<string, { i: number; health?: number; max?: number; mana?: number }[]>();
  /** Whether Paritydru holds the form, per packet of a form change (33891's updates); before the first, the first segment's record. */
  readonly #form: { i: number; held: boolean }[] = [];
  readonly #formAtStart: boolean;
  readonly #sheets = new Map<string, Sheet>();

  constructor(capture: DruidFixture) {
    this.capture = capture;
    this.player = capture.player;
    this.members = capture.members;
    this.serverAt = serverTimes(capture);
    const known = new Set([...capture.members.map((m) => m.guid), ...capture.npcs]);
    for (const s of capture.segments) {
      const left = s.buffs.filter((id) => !SHEET_BUFFS.includes(id) && !MIRRORED.has(id) && !PROCS.has(id) && !DRUID_KIT.has(id) && !INERT[id] && id !== TREE.form && id !== TREE.aura && id !== TREE_BOOST);
      const missing = SHEET_BUFFS.filter((id) => !s.buffs.includes(id));
      if (left.length || missing.length) throw new Error(`segment ${s.kind} at ${s.from}: buffs ${left.join(" ")} not sorted, ${missing.join(" ")} missing`);
    }
    this.#formAtStart = capture.segments[0]?.buffs.includes(TREE.form) ?? true;
    const slots = new Map<string, Map<number, LogAura>>();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
        for (const u of (p.d as ValuesD).units) {
          if (!known.has(u.guid)) continue;
          const list = this.#values.get(u.guid) ?? [];
          list.push({ i, ...(u.health !== undefined ? { health: u.health } : {}), ...(u.maxHealth !== undefined ? { max: u.maxHealth } : {}), ...(u.mana !== undefined ? { mana: u.mana } : {}) });
          this.#values.set(u.guid, list);
        }
        continue;
      }
      if (p.opcode !== "SMSG_AURA_UPDATE" && p.opcode !== "SMSG_AURA_UPDATE_ALL") continue;
      const d = p.d as AuraD;
      // The NPCs' auras: only those that control them are read (the tank's Shockwave 46968 stun: a controlled creature takes no
      // share of an assist's threat, TM l.783–797); the others (Sunder Armor, Thunder Clap, Rend, …) are kept unchecked.
      const npc = capture.npcs.includes(d.unit);
      const map = slots.get(d.unit) ?? new Map<number, LogAura>();
      slots.set(d.unit, map);
      if (p.opcode === "SMSG_AURA_UPDATE_ALL") map.clear();
      for (const a of d.auras) {
        const held = map.get(a.slot);
        if (a.spell === 0) {
          if (held?.spell === TREE.form && d.unit === this.player) this.#form.push({ i: i + 1, held: false });
          map.delete(a.slot);
          continue;
        }
        const full = a as Json<Extract<AuraSlot, { flags: number }>>;
        if (!npc && !recordOf(a.spell) && !INERT[a.spell]) throw new Error(`packet ${i}: aura ${a.spell} on ${d.unit} has no record and is not listed inert (INERT)`);
        if (a.spell === VIGILANCE && d.unit === this.player) throw new Error(`packet ${i}: Vigilance 50720 on Paritydru`);
        if (a.spell === TREE.form && d.unit === this.player) this.#form.push({ i: i + 1, held: true });
        const refresh = held?.spell === a.spell;
        map.set(a.slot, {
          slot: a.slot, spell: a.spell, caster: full.caster ?? d.unit, stacks: full.stacks ?? 0, duration: full.duration ?? -1, maxDuration: full.maxDuration ?? -1,
          applied: refresh ? held.applied : i, at: this.serverAt[i]!,
        });
      }
      const list = this.#timeline.get(d.unit) ?? [];
      list.push({ i: i + 1, auras: [...map.values()] });
      this.#timeline.set(d.unit, list);
    }
  }

  /** The logged auras on a unit just before packet i. */
  aurasAt(guid: string, i: number): LogAura[] {
    const list = this.#timeline.get(guid);
    if (!list) return [];
    let lo = 0, hi = list.length - 1, found: LogAura[] = [];
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid]!.i <= i) { found = list[mid]!.auras; lo = mid + 1; } else hi = mid - 1; }
    return found;
  }
  /** A member's health and maximum before packet i: the last update values before it (undefined before the first). */
  healthAt(guid: string, i: number): { health?: number; max?: number } {
    const list = this.#values.get(guid) ?? [];
    let health: number | undefined, max: number | undefined;
    for (let k = list.length - 1; k >= 0 && (health === undefined || max === undefined); k--) {
      const v = list[k]!;
      if (v.i >= i) continue;
      health ??= v.health;
      max ??= v.max;
    }
    return { ...(health !== undefined ? { health } : {}), ...(max !== undefined ? { max } : {}) };
  }
  /**
   * The first update values of a unit in the capture (its start): the first health, and its maximum before the first update that
   * sets one (an update object carries a field only when it changed): from the first druid heal before that update that overhealed
   * (the health after it is the maximum: the health before plus the gain), else no lower than any health before it, else the first
   * maximum. A member's maximum changes with the warrior's Commanding Shout 47440 (+2 255), which comes and goes in the captures.
   */
  firstValues(guid: string): { health?: number; max?: number } {
    const list = this.#values.get(guid) ?? [];
    const health = list.find((v) => v.health !== undefined)?.health;
    const firstMax = list.find((v) => v.max !== undefined);
    let max = firstMax?.max;
    const until = firstMax?.i ?? this.capture.packets.length;
    for (let i = 0; i < until; i++) {
      const h = loggedHealOf(this.capture.packets[i]!, i, 0, this.player);
      if (!h || h.target !== guid || h.overheal <= 0) continue;
      const before = this.healthAt(guid, i).health;
      if (before !== undefined) { max = before + h.heal - h.overheal; break; }
    }
    const seen = list.filter((v) => v.i < until && v.health !== undefined).reduce((m, v) => Math.max(m, v.health!), 0);
    if (max !== undefined && seen > max) max = seen;
    return { ...(health !== undefined ? { health } : {}), ...(max !== undefined ? { max } : {}) };
  }
  /** The next update value of a unit's health at or after packet i (the server's health after that update), with its packet. */
  nextHealth(guid: string, i: number): { i: number; health: number } | undefined {
    const v = (this.#values.get(guid) ?? []).find((x) => x.i >= i && x.health !== undefined);
    return v ? { i: v.i, health: v.health! } : undefined;
  }
  /**
   * Whether Paritydru holds Tree of Life before packet i. In the caster segment not (its record: the form is off for the whole segment;
   * its removal is in no packet of the mana capture, whose log shows only the form's return at 12 558, its slot 0, 34123's slot 2 and
   * 48422's slot 11 freed without an update: Soothing takes slot 11 at 12 331); elsewhere the form's aura updates, and before the first
   * the first segment's record (the raid capture holds it throughout: no update of 33891 in it).
   */
  formAt(i: number): boolean {
    const caster = this.segmentOf(i);
    if (caster?.kind === "caster" && i >= this.#casterFrom(caster)) return false;
    return before(this.#form, i + 1)?.held ?? this.#formAtStart;
  }
  /**
   * The caster segment's form change: the tool's `.unaura 33891` after the segment's start, once every HoT of Paritydru's had expired
   * (tools/parity-druid.ts mana, `caster`), and before its first cast. Nothing the form changes is read in that gap (no HoT, no heal),
   * so the view takes the form off at the segment's first go of a kit spell.
   */
  #casterFrom(s: DruidSegment): number {
    return this.capture.packets.findIndex((p, i) => p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === this.player && DRUID_KIT.has((p.d as GoD).spell)
      && this.serverAt[i]! >= s.from && this.serverAt[i]! <= s.to);
  }
  /** The segment holding packet i, if any. */
  segmentOf(i: number): DruidSegment | undefined { const t = this.serverAt[i]!; return this.capture.segments.find((s) => s.from <= t && t <= s.to); }
  /**
   * The glyphs before packet i: the tool's record of the segment (the glyphs are passive auras, never sent: Aura::CanBeSentToClient SA
   * l.1210–1213), and outside a segment the noglyph segment's while after its start, else the premade's.
   */
  glyphsAt(i: number): readonly number[] {
    const segment = this.segmentOf(i);
    if (segment) return segment.glyphs;
    const t = this.serverAt[i]!;
    const noglyph = this.capture.segments.find((s) => s.kind === "noglyph" && s.from <= t);
    return noglyph ? noglyph.glyphs : (this.capture.segments[0]?.glyphs ?? []);
  }
  /** Paritydru's sheet before packet i (the head): the server character's, with the form and the glyphs then. */
  /** The sheet's identity before packet i: the form and the glyphs (sheetAt's key). */
  sheetKeyAt(i: number): string { return `${this.formAt(i)}/${this.glyphsAt(i).join(",")}`; }
  sheetAt(i: number): Sheet {
    const form = this.formAt(i);
    const glyphs = this.glyphsAt(i);
    const key = this.sheetKeyAt(i);
    const known = this.#sheets.get(key);
    if (known) return known;
    const premade = sheetOf({ cls: "druid", role: "healer", race: PARITYDRU_RACE, icc: false, enhancements: false, buffs: SHEET_BUFFS });
    const offGlyphs = premade.auras.filter((id) => (recordOf(id)?.name ?? "").startsWith("Glyph of") && !glyphs.includes(id) && [GLYPH_OF_SWIFTMEND, 57857, 62970, 57855, 59219, 62971].includes(id));
    const sheet = sheetOf({ cls: "druid", role: "healer", race: PARITYDRU_RACE, icc: false, enhancements: false, buffs: SHEET_BUFFS,
      without: [TREE_PASSIVE, ...offGlyphs, ...(form ? [] : [TREE.form])] });
    this.#sheets.set(key, sheet);
    return sheet;
  }
  /** The member record of a GUID. */
  memberOf(guid: string): DruidFixture["members"][number] | undefined { return this.members.find((m) => m.guid === guid); }
}

/** The packets of one server update arrive together: within this many ms of receive time (the captures' bursts: 0–4 ms). */
const BURST_MS = 5;
/** Tranquility 48447, whose channel aura on the druid triggers 48445 at the party every 2 s. */
const SPELL_TRANQUILITY = 48447;
/** How late a logged tick may come and still stand for the engine's (#match): below the shortest amplitude of the druid's HoTs (1 000 ms). */
export const LATE_TICK = 800;
/** A draw that says yes to any chance above 0, and one that says no to any below 100 % (rolls.ts rollChance: next × 100 < chance). */
const YES = 0, NO = 0.999999;
type Site = "roll" | "crit" | "tickCrit" | "other";

/** The draw's call site, from the stack (the head's list): the function that called the roll helper. */
function siteOf(stack: string): Site {
  const frames = stack.split("\n").map((l) => l.trim());
  const k = frames.findIndex((l) => /^at next \(/.test(l));
  const c1 = frames[k + 1] ?? "", c2 = frames[k + 2] ?? "";
  if (/^at range /.test(c1) && /(effectValue|calcValue)/.test(c2)) return "roll";
  if (/^at rollChance /.test(c1) && /^at launchDamage /.test(c2)) return "crit";
  if (/^at rollChance /.test(c1) && /^at healTick /.test(c2)) return "tickCrit";
  return "other";
}

/** The scripted stream of every unit: each draw its decision (by its index), NO by default; the draws' sites recorded. */
class Oracle {
  readonly draws: Site[] = [];
  readonly decisions: ReadonlyMap<number, number>;
  constructor(decisions: ReadonlyMap<number, number> = new Map()) { this.decisions = decisions; }
  shift(): number {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 12;
    const stack = new Error().stack ?? "";
    Error.stackTraceLimit = limit;
    const k = this.draws.length;
    this.draws.push(siteOf(stack));
    return this.decisions.get(k) ?? NO;
  }
}

/** The engine's heal log entry (CasterState.heals) with the world ms it came at. */
export type EngineHeal = CasterStateHeal;
type CasterStateHeal = NonNullable<ReturnType<typeof casterState>>["heals"][number];

/** A logged heal of the druid's: a SMSG_SPELLHEALLOG or a heal SMSG_PERIODICAURALOG, with its packet and server time. */
export interface LoggedHeal { i: number; at: number; spell: number; target: string; heal: number; overheal: number; crit: boolean; tick: boolean }

/** The replay's pairing of a logged heal with the engine's (null: none), with the health the replay held before the heal. */
export interface HealPair { logged: LoggedHeal; engine: (EngineHeal & { t: number }) | null; health?: number; max?: number; tree?: boolean }

export interface ReplayOptions {
  /** Stop after packet `until` (a probe). */
  until?: number;
  /** The server time of the world's ms 0 (default: 1 ms before the first packet). */
  t0?: number;
}

/**
 * The replay (the head): a world with Paritydru (the view's sheet, runner-enabled, his mana the log's first), a player unit per
 * member with its raid subgroup and position, the NPCs as creatures (the dummy module's, as S2b: its AI off) with the threat the
 * server listed for the tank and the druid at their first threat update; then, packet by packet at its server time:
 * - the runner and expireAuras in 1 ms steps up to it (each step with due work of the druid's auras searched, the head);
 * - Paritydru's SMSG_SPELL_GO of a kit spell: launch with planCast's plan at that ms (its cost, cast time and spell mods), the GCD,
 *   cooldown and cast under way cleared first: the replay casts what the server cast when it cast it (S2b's rule);
 * - an update value of a member: its health and maximum set to the server's (the heals of that update came before it,
 *   Map::SendObjectUpdates at the update's end, Map.cpp l.1730);
 * - `.damage` and the NPCs' swings at a member: its health less the logged damage (the next update value sets it); a swing that hit
 *   raises the holder's taken procs (procMelee: Living Seed's bloom);
 * - an aura update: the mirrored procs on Paritydru set as the log has them, the members' auras of others mirrored, a sheet change
 *   (the form, a glyph) applied (the form's area aura 34123 owned anew);
 * - Paritydru's SMSG_POWER_UPDATE of mana: the engine's mana before it recorded, then set to the server's;
 * - a threat update: the engine's threat of the druid on that NPC recorded.
 * Where the server's update granularity orders things the engine's exact ms would not, the log's order decides (each rule at its
 * method, with the packets that showed it): a spend's power update is read after its go (#deferred); a cast with a cast time takes
 * the plan of its logged start (#cast); a logged go is cast inside its ms (run); a tick due within one update after a recast that the
 * log shows before it runs first (#earlyTick); a heal of the due work reads the update values and NPC stuns the log has before it
 * (#healthBeforeTicks), and an update value after a heal the engine has not given yet waits for it (#pendingHeal); a tie of a health
 * percent sort falls as the log's (#tie, #ordered); a mirrored aura ends at its logged removal.
 */
export class DruidReplay {
  readonly view: DruidView;
  world: World;
  readonly t0: number;
  readonly druidId: number;
  readonly #ids = new Map<string, number>();
  readonly #guids = new Map<number, string>();
  readonly #systems = [spellRunner(() => null), expireAuras];
  readonly #first: number;
  readonly #until: number;
  /** The logged druid heals, by spell and target, in order; each paired once. */
  readonly #logged = new Map<string, LoggedHeal[]>();
  readonly #used = new Set<number>();
  readonly pairs: HealPair[] = [];
  /** The engine's heals no logged heal matched. */
  readonly extra: (EngineHeal & { t: number; what: string })[] = [];
  readonly unmatched: { i: number; what: string }[] = [];
  /** Per druid go: the spell, the engine's targets and the log's hits, the engine's cost, the logged start and go power. */
  /**
   * Per druid go: the spell, the engine's targets (its own choice) and the log's hits, whether they differ only by a tie (#tie: the
   * replay then went on with the log's), Paritydru's HoT effects on the target, the engine's cost, the logged start and go power,
   * the engine's mana right after the launch (its cost taken, before the replay sets the next logged value).
   */
  readonly casts: { i: number; spell: number; at: number; engine: string[]; logged: string[]; tie: boolean; hots: number; cost: number; start: number | null; go: number | null; castMs: number; clearcasting: boolean; after: number }[] = [];
  /** Each logged mana value of Paritydru (SMSG_POWER_UPDATE): the engine's then, before the replay set it. */
  readonly mana: { i: number; at: number; logged: number; engine: number; lastSpend: number; energized: number }[] = [];
  /** Each logged threat update of an NPC listing Paritydru: the engine's threat of the druid on it then. */
  readonly threat: { i: number; at: number; npc: string; logged: number; engine: number; tank: boolean }[] = [];
  /** The ticks the replay ran before a recast at its go (#earlyTick): the go, the spell, the holder, the engine's due ms. */
  readonly earlyTicks: { i: number; spell: number; target: string; due: number }[] = [];
  /** The engine's threat of the druid on each NPC at each change (world ms, sampled per packet). */
  readonly threatHistory = new Map<string, { t: number; value: number }[]>();
  /** The engine's events of the druid's spells and auras (aura, power), with the world ms and the packet before or at which they came. */
  readonly events: { i: number; ev: StreamEvent }[] = [];
  /** The druid's heal log as the runner wrote it, in order (the self-check reads it). */
  readonly heals: (EngineHeal & { t: number })[] = [];
  /** The druid's threat contributions of logged events the engine does not run (Revitalize's energizes, Echoes of Light), with their packet. */
  readonly loggedThreat: { i: number; spell: number; amount: number }[] = [];
  /** The chance procs cast from the log (#chanceProc): the spell, the engine's holders (the T10 Rejuvenation's) and the go's hits. */
  readonly procs: { i: number; spell: number; engine: string[]; logged: string[]; tie: boolean }[] = [];
  #sheetKey: string;
  /** The update value held back per unit until the engine's heal it follows (#pendingHeal). */
  readonly #afterHeal = new Map<string, { i: number; health: number | undefined; max: number | undefined; heal: number }>();
  /** The update values taken before a tick (#healthBeforeTicks), by packet and GUID. */
  readonly #early = new Set<string>();
  /** The logged druid heals by server time, and the first one not before the current step's tolerance (#healthBeforeTicks). */
  #byTime: LoggedHeal[] = [];
  #cursor = 0;
  /** The plans of the casts under way by spell (made at their logged start, #cast). */
  readonly #plans = new Map<number, { plan: Exclude<ReturnType<typeof planCast>, string>; clearcasting: boolean }>();
  #position = 0;
  #i = 0;

  constructor(view: DruidView, opts: ReplayOptions = {}) {
    this.view = view;
    const capture = view.capture;
    this.#first = 0;
    this.#until = opts.until ?? capture.packets.length - 1;
    this.t0 = opts.t0 ?? view.serverAt[0]! - 1;
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    world.boss = "dummy";
    world.step = 1;
    this.world = world;
    const sheet = view.sheetAt(0);
    this.#sheetKey = view.sheetKeyAt(0);
    const at = this.#positionsAt(0);
    for (const m of capture.members) {
      const first = view.firstValues(m.guid);
      const druid = m.guid === capture.player;
      const unit = addUnit(world, {
        kind: "player", name: m.name, cls: m.cls, role: druid ? "healer" : m.role === "tank" ? "tank" : "ranged", pos: at.get(m.guid) ?? { x: 0, y: 0 }, facing: 0,
        group: m.group, ...(druid ? { sheet, maxHp: sheet.maxHealth } : { maxHp: first.max ?? 1, hp: first.health ?? first.max ?? 1 }),
      });
      this.#ids.set(m.guid, unit.id);
      this.#guids.set(unit.id, m.guid);
    }
    for (const g of capture.npcs) {
      const npc = dummyModule.spawn(world, at.get(g) ?? { x: 0, y: 0 }, 0);
      npc.ai["script"] = "replay";
      this.#ids.set(g, npc.id);
      this.#guids.set(npc.id, g);
    }
    this.druidId = this.#ids.get(capture.player)!;
    const druid = this.druid;
    enableCaster(druid, 0);
    casterState(druid)!.areaAuras = formAreasOf(druid, 0);
    world.combatStart = 0;
    const firstMana = capture.packets.find((p) => p.opcode === "SMSG_POWER_UPDATE" && (p.d as PowerD).unit === capture.player && (p.d as PowerD).power === 0);
    druid.power = firstMana ? (firstMana.d as PowerD).value : druid.maxPower!;
    // A heal's time: its go's GameTime when a go of its spell came in the same packet burst (a triggered bloom: the holder's 48503 or
    // 33778 go, then the heal), else its server time (serverTimes).
    const goes = new Map<number, { at: number; time: number }>();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_SPELL_GO") goes.set((p.d as GoD).spell, { at: p.at, time: (p.d as GoD).time });
      const go = p.opcode === "SMSG_SPELLHEALLOG" ? goes.get((p.d as HealD).spell) : undefined;
      const heal = loggedHealOf(p, i, go && p.at - go.at <= 2 ? Math.min(view.serverAt[i]!, go.time) : view.serverAt[i]!, capture.player);
      if (!heal) continue;
      const key = `${heal.spell}/${heal.target}`;
      const list = this.#logged.get(key) ?? [];
      list.push(heal);
      this.#logged.set(key, list);
      this.#byTime.push(heal);
    }
    this.#byTime.sort((a, b) => a.at - b.at || a.i - b.i);
  }

  get druid(): Unit { return this.world.units[this.druidId]!; }
  unitOf(guid: string): Unit | undefined { const id = this.#ids.get(guid); return id === undefined ? undefined : this.world.units[id]; }
  guidOf(id: number): string | undefined { return this.#guids.get(id); }
  /** The world ms of packet i. */
  atOf(i: number): number { return this.view.serverAt[i]! - this.t0; }

  /** The positions at packet i: the last round start's (the members stand stacked; none recorded: all at one point), relative to the first. */
  #positionsAt(i: number): Map<string, { x: number; y: number }> {
    const list = this.view.capture.positions;
    const out = new Map<string, { x: number; y: number }>();
    if (!list.length) return out;
    const t = this.view.serverAt[i]!;
    let rec = list[0]!;
    for (const r of list) if (r.serverAt <= t) rec = r;
    const origin = list[0]!.at[this.view.player] ?? { x: 0, y: 0 };
    for (const [g, p] of Object.entries(rec.at)) out.set(g, { x: p.x - origin.x, y: p.y - origin.y });
    return out;
  }

  /** Runs the replay. */
  run(): this {
    const packets = this.view.capture.packets;
    // Paritydru's SMSG_POWER_UPDATE of a spend comes just before its go, in the same server update (Spell::_cast: TakePower at
    // S l.4072, SendSpellGo at l.4093; the go's power field l.5052–5053): it is read after the go (#deferred).
    const deferred = this.#deferred();
    for (let i = this.#first; i <= this.#until; i++) {
      if (deferred.skipped.has(i)) continue;
      this.#i = i;
      // A logged go of the druid's is cast inside its ms: before that ms's regeneration, as the runner's cast at its decision or
      // its cast's end (runner.ts: the due work, then regenerate), so that the five-second rule's last spend and a proc's
      // MOD_POWER_REGEN count from that ms (#stepped); the rest is advanced to the packet.
      this.#advance(this.#castsIn(packets[i]!) ? this.atOf(i) - 1 : this.atOf(i));
      this.#handle(packets[i]!, i);
      this.#collect(i);
      // A value held back for a heal the engine has not given within the tolerance (#pendingHeal): it stands now.
      for (const [guid, held] of this.#afterHeal) {
        if (this.view.serverAt[i]! - this.view.serverAt[held.i]! <= toleranceOf(this.view.capture)) continue;
        this.#afterHeal.delete(guid);
        const u = this.unitOf(guid);
        if (u) this.#setHealth(u, held.health, held.max);
      }
      const after = deferred.byGo.get(i);
      if (after !== undefined && after <= this.#until) { this.#i = after; this.#handle(packets[after]!, after); this.#collect(after); }
    }
    // The logged heals no engine heal took.
    for (const list of this.#logged.values()) for (const h of list) if (!this.#used.has(h.i) && h.i <= this.#until) this.pairs.push({ logged: h, engine: null });
    this.pairs.sort((a, b) => a.logged.i - b.logged.i);
    return this;
  }

  /** The power updates read after their go (run's head): by the go's packet, the power update's. */
  #deferred(): { byGo: Map<number, number>; skipped: Set<number> } {
    const packets = this.view.capture.packets, player = this.view.player;
    const byGo = new Map<number, number>(), skipped = new Set<number>();
    for (const [i, p] of packets.entries()) {
      if (p.opcode !== "SMSG_SPELL_GO" || (p.d as GoD).caster !== player || !DRUID_KIT.has((p.d as GoD).spell)) continue;
      // The go's power field is the mana after the cost (CAST_FLAG_POWER_LEFT_SELF): the power update of that value just before it.
      const left = (p.d as GoD).power;
      for (let j = i - 1; j >= 0 && p.at - packets[j]!.at <= 50; j--) {
        const q = packets[j]!;
        if (q.opcode === "SMSG_POWER_UPDATE" && (q.d as PowerD).unit === player && (q.d as PowerD).power === 0) { if ((q.d as PowerD).value === left) { byGo.set(i, j); skipped.add(j); } break; }
      }
    }
    return { byGo, skipped };
  }
  /** Whether the packet is a go the replay casts (#cast, #chanceProc). */
  #castsIn(p: DruidPacket): boolean {
    if (p.opcode !== "SMSG_SPELL_GO") return false;
    const d = p.d as GoD;
    return d.caster === this.view.player && (DRUID_KIT.has(d.spell) || d.spell === LOGGED.echoesOfLight || d.spell === LOGGED.t10Rejuvenation);
  }
  /** `cast` at ms `at`, then the rest of that ms's step when the world stands before it (run's head). */
  #stepped(w: World, at: number, cast: () => void): void {
    cast();
    if (w.time < at) step(w, this.#systems);
  }

  // ---------------------------------------------------------------- the decisions

  /** The world without its oracles (structuredClone cannot copy them), copied. */
  #clone(world: World): World {
    const keep = world.units.map((u) => u.rng?.script);
    const keepWorld = world.rng.script;
    for (const u of world.units) if (u.rng) delete u.rng.script;
    delete world.rng.script;
    const copy = structuredClone(world);
    world.units.forEach((u, k) => { if (u.rng && keep[k]) u.rng.script = keep[k]; });
    if (keepWorld) world.rng.script = keepWorld;
    return copy;
  }
  #install(world: World, oracle: Oracle): void {
    const script = oracle as unknown as number[];
    for (const u of world.units) { u.rng ??= { s: 0 }; u.rng.script = script; }
    world.rng.script = script;
  }

  /** The heal log of the druid on `world` from `mark` on. */
  #healsOf(world: World, mark: number): EngineHeal[] { return casterState(world.units[this.druidId]!)!.heals.slice(mark); }

  /** The logged heal an engine heal stands for: the same spell and target, not yet taken, its server time within the tolerance of the engine's; at a go, the go's own. */
  #match(e: EngineHeal, t: number, go?: number): LoggedHeal | undefined {
    const guid = this.#guids.get(e.target);
    const list = guid ? this.#logged.get(`${e.spell}/${guid}`) : undefined;
    if (!list) return undefined;
    const tol = toleranceOf(this.view.capture);
    const at = t + this.t0;
    // A tick may come late by a delivery stall (its receive time is all the log has: two Lifebloom ticks of the raid capture came
    // 662 and 421 ms late, the next one on its 1 s phase again): the earliest one not taken from the tolerance before the engine's to
    // LATE_TICK after it; the tests hold each pair's time to the tolerance and list the late ones.
    for (const h of list) {
      if (this.#used.has(h.i) || h.tick !== e.tick) continue;
      const d = h.at - at;
      if (go !== undefined && !e.tick ? h.i >= go && d <= tol : d >= -tol && d <= (e.tick ? LATE_TICK : tol)) return h;
    }
    return undefined;
  }

  /**
   * Runs `action` on a copy of the world with every draw NO, then searches the crit and roll decisions until the copy's heals are
   * the log's (the head); the copy becomes the world. `go`: the packet of a go whose heals these are.
   */
  #decided(action: (world: World) => void, what: string, go?: number): void {
    const mark = casterState(this.druid)!.heals.length;
    const trial = (decisions: Map<number, number>) => {
      const w = this.#clone(this.world);
      const oracle = new Oracle(decisions);
      this.#install(w, oracle);
      action(w);
      const heals = this.#healsOf(w, mark);
      const wanted = heals.map((e) => this.#match(e, e.at, go));
      return { w, oracle, heals, wanted };
    };
    const wrong = (r: ReturnType<typeof trial>, k: number) => { const h = r.wanted[k]; return !h || h.crit !== r.heals[k]!.crit || h.heal !== r.heals[k]!.heal; };
    const decisions = new Map<number, number>();
    let r = trial(decisions);
    const misses = (x: ReturnType<typeof trial>) => x.heals.filter((_, k) => wrong(x, k)).length;
    // The crits: flip the crit draws one by one, keeping a flip that makes fewer heals wrong.
    if (r.heals.some((e, k) => r.wanted[k] && r.wanted[k]!.crit !== e.crit)) {
      for (let d = 0; d < r.oracle.draws.length; d++) {
        if (r.oracle.draws[d] !== "crit" || decisions.has(d)) continue;
        const next = new Map(decisions).set(d, YES);
        const x = trial(next);
        const before = r.heals.filter((e, k) => r.wanted[k] && r.wanted[k]!.crit !== e.crit).length;
        const after = x.heals.filter((e, k) => x.wanted[k] && x.wanted[k]!.crit !== e.crit).length;
        if (after < before) { decisions.set(d, YES); r = x; }
        if (!after) break;
      }
    }
    // The rolls: each roll draw that moves a wrong heal, searched by bisection (the heal grows with the draw).
    for (let d = 0; d < r.oracle.draws.length && misses(r) > 0; d++) {
      if (r.oracle.draws[d] !== "roll") continue;
      const low = trial(new Map(decisions).set(d, 0));
      const k = r.heals.findIndex((_, j) => wrong(r, j) && r.wanted[j] && low.heals[j] && low.heals[j]!.heal !== r.heals[j]!.heal);
      if (k < 0) continue;
      const want = r.wanted[k]!.heal;
      let lo = 0, hi = NO;
      let found: ReturnType<typeof trial> | undefined;
      for (let n = 0; n < 24; n++) {
        const mid = (lo + hi) / 2;
        const x = trial(new Map(decisions).set(d, mid));
        const got = x.heals[k]?.heal ?? -1;
        if (got === want) { found = x; decisions.set(d, mid); break; }
        if (got < want) lo = mid; else hi = mid;
      }
      if (found) r = found;
      else this.unmatched.push({ i: this.#i, what: `${what}: no roll gives the logged heal ${want} of spell ${r.heals[k]!.spell} (the engine's range ${low.heals[k]!.heal}–${trial(new Map(decisions).set(d, NO)).heals[k]!.heal})` });
    }
    this.world = r.w;
    this.#install(this.world, new Oracle());
    r.heals.forEach((e, k) => this.#pair(e, r.wanted[k]));
  }

  /**
   * A logged druid heal at the unit in the same server update as packet i and before it (its burst: received within BURST_MS before
   * it), that no engine heal took yet: its packet.
   */
  #pendingHeal(guid: string, i: number): number | undefined {
    const packets = this.view.capture.packets;
    for (let j = i - 1; j >= 0 && packets[i]!.at - packets[j]!.at <= BURST_MS; j--) {
      const h = loggedHealOf(packets[j]!, j, 0, this.view.player);
      if (h && h.target === guid && !this.#used.has(j)) return j;
    }
    return undefined;
  }
  #setHealth(u: Unit, health: number | undefined, max: number | undefined): void {
    if (max !== undefined) u.maxHp = max;
    if (health !== undefined) u.hp = health;
    u.hp = Math.min(u.hp, u.maxHp);
  }

  /** Records an engine heal with its logged heal (or as extra). */
  #pair(e: EngineHeal, logged: LoggedHeal | undefined): void {
    const t = e.at;
    this.heals.push({ ...e, t });
    if (!logged) { this.extra.push({ ...e, t, what: `the engine's heal of spell ${e.spell} at ${this.#guids.get(e.target)} has no logged heal` }); return; }
    this.#used.add(logged.i);
    // An update value held back for this heal (#handle): the health after it, now.
    const held = this.#afterHeal.get(logged.target);
    if (held && held.heal === logged.i) { this.#afterHeal.delete(logged.target); const u = this.unitOf(logged.target); if (u) this.#setHealth(u, held.health, held.max); }
    const { health, max } = this.view.healthAt(logged.target, logged.i);
    // Whether the healed unit held the Tree aura 34123 in the engine (the form's raid aura, areaAura.ts).
    const healed = this.world.units[e.target];
    const tree = !!healed && (healed.auras.some((a) => a.spell === TREE.aura) || !!healed.sheet?.auras.includes(TREE.aura));
    this.pairs.push({ logged, engine: { ...e, t }, tree, ...(health !== undefined ? { health } : {}), ...(max !== undefined ? { max } : {}) });
  }

  /** Whether the coming step has due work of the druid's (a tick, an aura's end, the cast's end, a delayed cast): searched then. */
  #due(t: number): boolean {
    const state = casterState(this.druid)!;
    if ((state.casting && state.casting.ends <= t) || state.queue.length || state.missiles.length) return true;
    for (const u of this.world.units) for (const a of u.auras) {
      if (a.source !== this.druidId && u.id !== this.druidId) continue;
      if (a.until <= t || (a.periodic && a.periodic.next <= t) || a.periodicAlso?.some((p) => p.next <= t)) return true;
    }
    return false;
  }

  /** The runner and expireAuras in 1 ms steps up to `to`; a step with due work searched (#decided). */
  #advance(to: number): void {
    while (this.world.time < to) {
      const t = this.world.time + this.world.step;
      if (this.#due(t)) { this.#healthBeforeTicks(t); this.#decided((w) => step(w, this.#systems), `the step at ${t}`); }
      else step(this.world, this.#systems);
      if (this.world.events.length > 2000) this.#collect(this.#i);
    }
  }

  /**
   * The health a tick or a triggered heal of ms `t` reads (the due work of a step), from the log's order: the server ran the heal
   * after every packet before its log entry,
   * whose receive times may lie after the engine's exact ms (an update's packets arrive late by the delivery's jitter: raid capture
   * packets 16 552–16 558, the tank's Bloodrage cost his health before Lifebloom's tick, whose packets came 57 ms and 67 ms after the
   * engine's tick ms; Tranquility's heal at packet 21 888 after the tank's new maximum). So the target of each logged druid heal not
   * yet taken within the tolerance of `t` takes the update values of the log before that heal's entry now (those packets then set
   * nothing more for it, #early).
   */
  #healthBeforeTicks(t: number): void {
    const packets = this.view.capture.packets;
    const tol = toleranceOf(this.view.capture), at = t + this.t0;
    // The heals the due work gives: a HoT's tick (its spell at its holder), Tranquility's 48445 at its party (the channel's trigger),
    // Lifebloom's bloom 33778 at its holder (its end).
    const wanted: { spell: number; target?: string }[] = [];
    for (const u of this.world.units) for (const a of u.auras) {
      if (a.source !== this.druidId) continue;
      const guid = this.#guids.get(u.id)!;
      if (a.periodic && a.periodic.next <= t && a.periodic.kind === 8) wanted.push({ spell: a.spell, target: guid });
      if (a.spell === SPELL_TRANQUILITY && u.id === this.druidId && [a.periodic, ...(a.periodicAlso ?? [])].some((p) => p && p.next <= t)) wanted.push({ spell: 48445 });
      if (a.until <= t && a.spell === 48451) wanted.push({ spell: LOGGED.lifebloomBloom, target: guid });
    }
    if (!wanted.length) return;
    while (this.#cursor < this.#byTime.length && this.#byTime[this.#cursor]!.at < at - tol) this.#cursor++;
    const seen = new Set<string>();
    for (let k = this.#cursor; k < this.#byTime.length && this.#byTime[k]!.at <= at + tol; k++) {
      const h = this.#byTime[k]!;
      const key = `${h.spell}/${h.target}`;
      if (this.#used.has(h.i) || h.i < this.#i || seen.has(key) || !wanted.some((w) => w.spell === h.spell && (w.target === undefined || w.target === h.target))) continue;
      seen.add(key);
      const u = this.unitOf(h.target);
      if (!u || u.kind !== "player") continue;
      // From the packet the replay advances to (not handled yet: #advance runs before it) to the heal's.
      for (let j = this.#i; j < h.i; j++) {
        const q = packets[j]!;
        // An NPC's stun or its end before the heal in the log: the heal's threat split reads it (TM l.783–797).
        if ((q.opcode === "SMSG_AURA_UPDATE" || q.opcode === "SMSG_AURA_UPDATE_ALL") && this.view.capture.npcs.includes((q.d as AuraD).unit) && !this.#early.has(`${j}/aura`)) {
          this.#auras(q.d as AuraD, j, this.atOf(j));
          this.#early.add(`${j}/aura`);
          continue;
        }
        if (q.opcode !== "SMSG_UPDATE_OBJECT" && q.opcode !== "SMSG_COMPRESSED_UPDATE_OBJECT") continue;
        const v = (q.d as ValuesD).units.find((x) => x.guid === h.target);
        if (!v || (v.health === undefined && v.maxHealth === undefined) || this.#early.has(`${j}/${h.target}`)) continue;
        if (v.maxHealth !== undefined) u.maxHp = v.maxHealth;
        if (v.health !== undefined) u.hp = Math.min(v.health, u.maxHp);
        this.#early.add(`${j}/${h.target}`);
      }
    }
  }

  /** The engine's events since the last collection, kept when they are the druid's aura or power events; the world's list emptied. */
  #collect(i: number): void {
    // The druid's threat on each NPC, at each change (sampled per packet: the engine's value from this world ms on).
    for (const g of this.view.capture.npcs) {
      const npc = this.unitOf(g)!, value = npc.threat[this.druidId];
      if (value === undefined) continue;
      const list = this.threatHistory.get(g) ?? [];
      if (list.at(-1)?.value !== value) list.push({ t: this.world.time, value });
      this.threatHistory.set(g, list);
    }
    const events = this.world.events;
    for (const ev of events) {
      if (ev.e === "aura" && (ev.source === this.druidId || ev.unit === this.druidId)) this.events.push({ i, ev });
      else if (ev.e === "power" && (ev.source === this.druidId || ev.unit === this.druidId)) this.events.push({ i, ev });
    }
    events.length = 0;
    const state = casterState(this.druid)!;
    // The heal log stays (#decided reads it by its length); the runner's launch log is not read.
    state.log.length = 0;
  }

  // ---------------------------------------------------------------- the packets

  #handle(p: DruidPacket, i: number): void {
    const player = this.view.player;
    const at = this.atOf(i);
    // The positions of the round's start.
    const positions = this.view.capture.positions;
    while (this.#position < positions.length && positions[this.#position]!.serverAt <= this.view.serverAt[i]!) {
      for (const [g, pos] of this.#positionsAt(i)) { const u = this.unitOf(g); if (u) u.pos = { ...pos }; }
      this.#position++;
    }
    // A change of Paritydru's sheet (the form, a glyph) from this packet on.
    // (By its key: the world's copies (#decided) hold copies of the sheet.)
    const key = this.view.sheetKeyAt(i);
    if (key !== this.#sheetKey) { this.#sheetKey = key; this.#sheet(this.view.sheetAt(i), at); }
    switch (p.opcode) {
      case "SMSG_SPELL_GO": {
        const d = p.d as GoD;
        if (d.caster === player && DRUID_KIT.has(d.spell)) this.#cast(i, d, at);
        else if (d.caster === player && (d.spell === LOGGED.echoesOfLight || d.spell === LOGGED.t10Rejuvenation)) this.#chanceProc(i, d, at);
        return;
      }
      case "SMSG_SPELL_START": {
        // A cast with a cast time: its plan at its start (#cast), the target the go's (the start names none: the cast's own).
        const d = p.d as StartD;
        if (d.caster !== player || !DRUID_KIT.has(d.spell) || !(d.castMs > 0)) return;
        const go = this.#goOf(i, d.spell);
        const target = go ? this.unitOf(go.hits[0] ?? player) : undefined;
        if (!target) return;
        const druid = this.druid, state = casterState(druid)!;
        delete state.cooldowns[d.spell];
        state.gcd = {};
        const casting = state.casting;
        state.casting = null;
        const plan = planCast(this.world, druid, { spell: d.spell, target: target.id }, at);
        state.casting = casting;
        if (typeof plan !== "string") this.#plans.set(d.spell, { plan: { ...plan, ctx: structuredClone(plan.ctx) }, clearcasting: druid.auras.some((a) => a.spell === LOGGED.clearcasting) });
        return;
      }
      case "SMSG_UPDATE_OBJECT": case "SMSG_COMPRESSED_UPDATE_OBJECT": {
        for (const v of (p.d as ValuesD).units) {
          const u = this.unitOf(v.guid);
          if (!u || u.kind !== "player" || this.#early.has(`${i}/${v.guid}`)) continue;
          // A heal of the druid's logged before this value and not yet the engine's (its tick a few ms after the server's): the value is
          // the health after it, set once the engine's heal came (#pair).
          // A value held back before is older: it stands until this one.
          const older = this.#afterHeal.get(v.guid);
          if (older) { this.#afterHeal.delete(v.guid); this.#setHealth(u, older.health, older.max); }
          const pending = this.#pendingHeal(v.guid, i);
          if (pending) { this.#afterHeal.set(v.guid, { i, health: v.health, max: v.maxHealth, heal: pending }); continue; }
          this.#setHealth(u, v.health, v.maxHealth);
        }
        return;
      }
      case "SMSG_ATTACKERSTATEUPDATE": {
        const d = p.d as SwingD;
        const victim = this.unitOf(d.target);
        if (!victim || victim.kind !== "player") return;
        if (d.damage > 0) victim.hp = Math.max(1, victim.hp - d.damage);
        // The NPC's swing at the tank raises his taken procs (Living Seed's bloom); `.damage` raises none (CM l.3264: skipCombat).
        const npc = this.view.capture.npcs.includes(d.attacker) ? this.unitOf(d.attacker) : undefined;
        if (!npc || d.outcome === "evade" || d.outcome === "immune") return;
        const outcome = d.outcome === "block" ? "normal" : d.outcome;
        this.#decided((w) => procMelee(w, w.units[npc.id]!, w.units[victim.id]!, 0, { outcome, damage: d.damage, blocked: d.blocked, fullBlock: d.state === 5, absorbed: d.absorbed }, 1, at), `the swing at packet ${i}`);
        return;
      }
      case "SMSG_AURA_UPDATE": case "SMSG_AURA_UPDATE_ALL": if (!this.#early.has(`${i}/aura`)) this.#auras(p.d as AuraD, i, at); return;
      case "SMSG_POWER_UPDATE": {
        const d = p.d as PowerD;
        if (d.unit !== player || d.power !== 0) return;
        const druid = this.druid, state = casterState(druid)!;
        const energized = druid.auras.find((a) => a.spell === LOGGED.trinketBuff)?.stacks ?? (druid.auras.some((a) => a.spell === LOGGED.trinketBuff) ? 1 : 0);
        this.mana.push({ i, at, logged: d.value, engine: druid.power ?? 0, lastSpend: state.lastSpend, energized });
        druid.power = d.value;
        return;
      }
      case "SMSG_THREAT_UPDATE": case "SMSG_HIGHEST_THREAT_UPDATE": {
        const d = p.d as ThreatD;
        const npc = this.unitOf(d.unit);
        if (!npc || npc.kind === "player") return;
        const tank = this.view.members.find((m) => m.role === "tank")!;
        const tankEntry = d.entries.find((e) => e.victim === tank.guid);
        const mine = d.entries.find((e) => e.victim === player);
        // The first update of an NPC: the threat it lists (the capture starts in the fight), the druid's too: the float whose
        // uint32(× 100) is the listed value (TM l.895–904), the middle of its hundredth (the server's float is somewhere in it).
        const start = (v: number) => Math.fround((v + 0.5) / 100);
        if (npc.threat[this.#ids.get(tank.guid)!] === undefined && tankEntry) npc.threat[this.#ids.get(tank.guid)!] = start(tankEntry.threat);
        if (mine) {
          if (npc.threat[this.druidId] === undefined) npc.threat[this.druidId] = start(mine.threat);
          else this.threat.push({ i, at, npc: d.unit, logged: mine.threat, engine: npc.threat[this.druidId]!, tank: !!tankEntry });
        }
        return;
      }
      case "SMSG_THREAT_CLEAR": {
        const npc = this.unitOf((p.d as { unit: string }).unit);
        if (npc) npc.threat = [];
        return;
      }
      case "SMSG_SPELLENERGIZELOG": {
        // Revitalize's energizes (chance procs, not the engine's here): their threat through the engine's rule, EnergizeBySpell's
        // ForwardThreatForAssistingMe of half the amount without modifiers (U l.8203).
        const d = p.d as EnergizeD;
        if (d.caster !== player || d.target === player || ![LOGGED.revitalizeMana, LOGGED.revitalizeRage, LOGGED.revitalizeEnergy, LOGGED.revitalizeRunic].includes(d.spell as 48542)) return;
        const target = this.unitOf(d.target);
        if (!target) return;
        // The amount in the power's own units (rage and runic power ×10), as EnergizeBySpell takes it. 48541 and 48540 have no
        // record (tools/parity-druid.ts LOGGED): their threat goes through 48542's SpellInfo, whose only part read here is
        // SPELL_ATTR1_NO_THREAT (TM l.774), which none of the four has (Spell.dbc).
        this.loggedThreat.push({ i, spell: d.spell, amount: d.amount });
        forwardAssistThreat(this.world, this.druid, target, Math.fround(d.amount / 2), spellInfo(recordOf(d.spell) ? d.spell : LOGGED.revitalizeMana));
        return;
      }
      default: return;
    }
  }

  /** The aura updates: the mirrored procs on Paritydru, the members' auras of others, the sheet's changes, the T10 Rejuvenation. */
  #auras(d: AuraD, i: number, at: number): void {
    const unit = this.unitOf(d.unit);
    if (!unit) return;
    const player = this.view.player;
    const after = this.view.aurasAt(d.unit, i + 1), beforeList = this.view.aurasAt(d.unit, i);
    for (const a of d.auras) {
      const was = beforeList.find((x) => x.slot === a.slot);
      const now = after.find((x) => x.slot === a.slot);
      const spell = now?.spell ?? was?.spell;
      if (spell === undefined) continue;
      const byDruid = now?.caster === player || was?.caster === player;
      const mirrored = unit.kind !== "player" ? controls(spell) : d.unit === player ? MIRRORED.has(spell) : !(byDruid && DRUID_MADE.has(spell)) && readsHeal(spell);
      if (!mirrored) continue;
      const source = this.unitOf(now?.caster ?? was?.caster ?? d.unit) ?? unit;
      // The engine's entry of that spell and source: set as the log has it.
      if (was && (!now || now.spell !== was.spell)) {
        const held = unit.auras.find((x) => x.spell === was.spell && x.source === (this.unitOf(was.caster)?.id ?? unit.id));
        if (held) removeAuraEntry(this.world, unit, held, "default", at);
      }
      if (now) {
        const held = unit.auras.find((x) => x.spell === now.spell && x.source === source.id);
        const stackAmount = recordOf(now.spell)?.cast?.stackAmount ?? 0;
        // Its end the log's removal, in the packets' order (the server's), not the duration from a receive time: Shockwave's stun
        // on an NPC ends between the packets that show it (raid capture, packets 15 238–15 239: Revitalize's energize still split
        // to the other NPC alone).
        const fields = { until: Infinity, ...(now.maxDuration > 0 ? { max: now.maxDuration } : {}), ...(stackAmount > 1 ? { stacks: Math.max(1, now.stacks) } : {}) };
        if (held) Object.assign(held, fields);
        else unit.auras.push({ spell: now.spell, source: source.id, since: at, ...fields, ...(now.spell === LOGGED.clearcasting ? { charges: 1 } : {}) } as Aura);
      }
    }
  }

  /** A sheet change of Paritydru's (the form, a glyph): the new sheet, his form's area aura owned anew (HandleShapeshiftBoosts SAE l.1380–1381, l.1613–1618). */
  #sheet(sheet: Sheet, at: number): void {
    const druid = this.druid;
    druid.sheet = sheet;
    const state = casterState(druid)!;
    for (const u of inWorld(this.world)) for (const a of [...u.auras]) if (a.spell === TREE.aura && a.source === druid.id && u.id !== druid.id) removeAuraEntry(this.world, u, a, "default", at);
    state.areaAuras = formAreasOf(druid, at);
  }

  /**
   * A chance proc's logged go (the head): Echoes of Light 71610 (Althor's Abacus 71611, SI l.1897; PROC_TRIGGER_SPELL at the healed
   * unit, procs.ts l.315) and the T10 4P's Rejuvenation 70691 (D l.1859–1891: BASE_POINT0 = GetHeal, cast at no target, the script
   * picking the target, D l.1162–1188), cast by the engine at the go's time from the druid's heal that triggered it (the logged heal
   * just before the go: its target, its heal before the overheal). Echoes' roll is searched from its logged heal; the T10
   * Rejuvenation's holder is compared with the go's.
   */
  #chanceProc(i: number, go: GoD, at: number): void {
    const packets = this.view.capture.packets;
    let trigger: LoggedHeal | undefined;
    for (let j = i - 1; j >= 0 && this.view.serverAt[i]! - this.view.serverAt[j]! <= toleranceOf(this.view.capture); j--) {
      const h = loggedHealOf(packets[j]!, j, this.view.serverAt[j]!, this.view.player);
      if (h && h.spell !== LOGGED.t10Rejuvenation && h.spell !== LOGGED.echoesOfLight) { trigger = h; break; }
    }
    if (!trigger) { this.unmatched.push({ i, what: `spell ${go.spell}: no druid heal triggered it` }); return; }
    const t10 = go.spell === LOGGED.t10Rejuvenation;
    const explicit = this.unitOf(trigger.target)!;
    const cast = (w: World) => {
      const d = w.units[this.druidId]!;
      if (t10) castTriggered(w, d, null, go.spell, at, { amounts: { 0: trigger.heal }, triggeredBy: 70664 });
      else castTriggered(w, d, w.units[explicit.id]!, go.spell, at, { triggeredBy: 71611, originalCaster: d.id });
    };
    // The engine's own choice, on a copy with every draw NO: the T10 Rejuvenation's holder, Echoes of Light's healed unit.
    const probe = this.#clone(this.world);
    this.#install(probe, new Oracle());
    const mark = casterState(probe.units[this.druidId]!)!.heals.length;
    cast(probe);
    const chosen = t10
      ? probe.units.filter((u) => u.auras.some((a) => a.spell === go.spell && a.source === this.druidId && a.since === at)).map((u) => this.#guids.get(u.id)!)
      : casterState(probe.units[this.druidId]!)!.heals.slice(mark).filter((h) => h.spell === go.spell).map((h) => this.#guids.get(h.target)!);
    const tie = this.#tie(chosen, go.hits);
    this.#decided((w) => this.#stepped(w, at, () => this.#ordered(w, tie ? go.hits : [], () => cast(w))), `spell ${go.spell} at packet ${i}`, i);
    if (!tie && (chosen.length !== go.hits.length || chosen.some((g) => !go.hits.includes(g)))) this.unmatched.push({ i, what: `spell ${go.spell}: the engine's target ${chosen.join(" ") || "none"}, the log's ${go.hits.join(" ")}` });
    this.procs.push({ i, spell: go.spell, engine: chosen, logged: [...go.hits], tie });
  }

  /** A logged go of a kit spell: launch with planCast's plan (the class head). */
  #cast(i: number, go: GoD, at: number): void {
    const druid = this.druid, state = casterState(druid)!;
    const spell = spellInfo(go.spell);
    // The explicit target: the go's first hit for a unit spell (the members are all hit when aimed at), the druid for a self spell.
    const target = this.unitOf(go.hits[0] ?? this.view.player) ?? druid;
    if (state.casting) {
      this.unmatched.push({ i, what: `spell ${go.spell}: the engine still casts ${state.casting.spell} at the go` });
      state.casting = null;
      druid.cast = null;
    }
    delete state.cooldowns[spell.id];
    state.gcd = {};
    const start = this.#startOf(i, go.spell);
    // A cast with a cast time keeps the plan of its start (Spell::prepare: the cost m_powerCost S l.3659 and the spell mods it
    // applies, as the runner's cast does): a Clearcasting that procs during the cast is not this cast's (the mana capture's
    // Healing Touch at packet 3900 paid in full, the next one went free).
    const started = this.#plans.get(spell.id);
    this.#plans.delete(spell.id);
    const plan = started && start && start.castMs > 0 ? started.plan : planCast(this.world, druid, { spell: spell.id, target: target.id }, at);
    const clearcasting = started && start && start.castMs > 0 ? started.clearcasting : druid.auras.some((a) => a.spell === LOGGED.clearcasting);
    if (typeof plan === "string") { this.unmatched.push({ i, what: `spell ${go.spell} at ${go.hits[0]}: planCast refuses (${plan})` }); return; }
    // The engine's hit list: its own target selection at the launch (launch's first step, S l.2460–2478), on a copy.
    const probe = this.#clone(this.world);
    const engine = selectTargets(probe, probe.units[this.druidId]!, probe.units[target.id]!, spell, structuredClone(plan.ctx)).units.map((u) => this.#guids.get(u.id)!);
    // Paritydru's HoT effects on the target at the go (Nourish's glyph counts them, D l.2048–2060).
    const hots = target.auras.filter((a) => a.source === this.druidId).flatMap((a) => [a.periodic, ...(a.periodicAlso ?? [])]).filter((p) => p?.kind === 8).length;
    const tie = this.#tie(engine, go.hits);
    const early = this.#earlyTick(i, at, spell.id, target);
    if (early) this.earlyTicks.push({ i, spell: spell.id, target: this.#guids.get(target.id)!, due: early });
    this.#decided((w) => this.#stepped(w, at, () => this.#ordered(w, tie ? go.hits : [], () => {
      const d = w.units[this.druidId]!;
      if (early) {
        const held = w.units[target.id]!.auras.find((a) => a.spell === spell.id && a.source === this.druidId)!;
        const p = held.periodic!;
        p.next = at + p.every;
        tick(w, d, w.units[target.id]!, held, p);
      }
      launch(w, d, casterState(d)!, spell, w.units[target.id]!, at, plan.cost, structuredClone(plan.ctx), plan.dest);
    })), `spell ${go.spell} at packet ${i}`, i);
    this.casts.push({ i, spell: go.spell, at, engine, logged: [...go.hits], tie, hots, cost: plan.cost, start: start?.power ?? null, go: go.power, castMs: start?.castMs ?? 0, clearcasting, after: this.druid.power ?? 0 });
  }

  /**
   * A tick of the aura this cast refreshes that the server ran before the cast, in the update before it: the engine's next tick due
   * within one map update after the go (the refresh resets the timer, CalculatePeriodic SAE l.662–673, so the engine's never comes),
   * and the log's tick of it before the go and not taken. The server's aura timers run by update diffs (Unit::_UpdateSpells, each
   * aura's update with the update's time), so a tick due a few ms after the cast's update start falls in the update before it
   * (raid capture packets 16 412–16 415: Lifebloom's third tick, then the recast 24 ms … 7 ms before its due time). The replay runs
   * that tick at the go's ms, before the launch. Its due ms, or undefined.
   */
  #earlyTick(i: number, at: number, spell: number, target: Unit): number | undefined {
    const held = target.auras.find((a) => a.spell === spell && a.source === this.druidId);
    const p = held?.periodic;
    if (!p || p.kind !== 8 || p.next <= at || p.next > at + this.view.capture.config.mapUpdateInterval) return undefined;
    const guid = this.#guids.get(target.id)!;
    const tol = toleranceOf(this.view.capture);
    const logged = (this.#logged.get(`${spell}/${guid}`) ?? []).find((h) => h.tick && !this.#used.has(h.i) && h.i < i && h.at >= at + this.t0 - tol);
    return logged ? p.next : undefined;
  }

  /**
   * Whether the engine's choice of targets differs from the log's only among units the choice cannot tell apart: every unit in one
   * list and not the other at its full health in the replay (HealthPctOrderPred's 1.0, Unit.h l.2315–2327). Among equal health
   * percents std::list::sort keeps the search's order (Spell::SearchAreaTargets S l.2194–2201: Cell::VisitObjects S l.2179, each
   * cell's players in its GridRefMgr's order, GridNotifiersImpl.h l.246–254, the latest linked first: GridReference.h l.30–35), which
   * the log does not show; the engine's is the world's unit order (finding 4 of the capture).
   */
  #tie(engine: readonly string[], logged: readonly string[]): boolean {
    const a = new Set(engine), b = new Set(logged);
    const differ = [...engine.filter((g) => !b.has(g)), ...logged.filter((g) => !a.has(g))];
    return differ.length > 0 && a.size === b.size && differ.every((g) => { const u = this.unitOf(g); return !!u && u.hp >= u.maxHp; });
  }
  /**
   * `fn` with the world's unit order beginning with `first` (the log's targets): a tie of the choice (#tie) then falls as the server's
   * search order made it; the order restored after.
   */
  #ordered(w: World, first: readonly string[], fn: () => void): void {
    if (!first.length) { fn(); return; }
    const keep = [...w.present];
    const ids = first.map((g) => this.#ids.get(g)!).filter((id) => keep.includes(id));
    w.present = [...ids, ...keep.filter((id) => !ids.includes(id))];
    try { fn(); } finally { w.present = keep; }
  }

  /** The druid's SMSG_SPELL_GO of the start at packet i (the next go of the druid's, of the same spell). */
  #goOf(i: number, spell: number): GoD | undefined {
    const packets = this.view.capture.packets;
    for (let j = i + 1; j < packets.length && j < i + 800; j++) {
      const q = packets[j]!;
      // A proc's go between (Clearcasting 16870, Echoes of Light) is not the cast's.
      if (q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).caster === this.view.player && DRUID_KIT.has((q.d as GoD).spell)) return (q.d as GoD).spell === spell ? q.d as GoD : undefined;
    }
    return undefined;
  }
  /** The druid's SMSG_SPELL_START of this go (the one before it of the same spell, with no go of the druid's between). */
  #startOf(i: number, spell: number): StartD | undefined {
    const packets = this.view.capture.packets;
    for (let j = i - 1; j >= 0 && j > i - 400; j--) {
      const q = packets[j]!;
      if (q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).caster === this.view.player && DRUID_KIT.has((q.d as GoD).spell)) return undefined;
      if (q.opcode === "SMSG_SPELL_START" && (q.d as StartD).caster === this.view.player) return (q.d as StartD).spell === spell ? q.d as StartD : undefined;
    }
    return undefined;
  }
}

/** A packet's logged druid heal (a SMSG_SPELLHEALLOG or a heal SMSG_PERIODICAURALOG by the druid, the original caster), if it is one. */
export function loggedHealOf(p: DruidPacket, i: number, at: number, player: string): LoggedHeal | undefined {
  if (p.opcode === "SMSG_SPELLHEALLOG") {
    const d = p.d as HealD;
    return d.caster === player ? { i, at, spell: d.spell, target: d.target, heal: d.heal, overheal: d.overheal, crit: d.crit, tick: false } : undefined;
  }
  if (p.opcode === "SMSG_PERIODICAURALOG") {
    const d = p.d as PeriodicD;
    return d.caster === player && d.entry.kind === "heal" ? { i, at, spell: d.spell, target: d.target, heal: d.entry.heal, overheal: d.entry.overheal, crit: d.entry.crit, tick: true } : undefined;
  }
  return undefined;
}
