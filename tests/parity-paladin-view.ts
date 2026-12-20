// The engine's view of the Protection Paladin's reference captures (stage S6b, docs/superpowers/plans/2026-12-06-prot-paladin-s6b.md
// Task 10): Paritypal's sheet with the buffs the capture held (enhancements false, as S0's parity; the capture's own sheet read is checked
// against it), the units, the auras of each moment from the server's SMSG_AURA_UPDATEs (stacks for an aura with StackAmount, charges for
// one with proc charges: the packet's one byte, SA l.211–213), and each packet's server time. The exact tests
// (tests/engine-pal-parity.test.ts) call the engine's own functions per logged event on the units as the view holds them at that
// moment (S1b2's method: the rolls a logged value implies). No full replay (S2b's DkReplay): every amount the comparisons read is a
// function of the moment's auras and the sheet.
//
// The units (tools/parity-paladin.ts setup), in the view's world with the dummy module as its boss (creatureOf reads boss modules only,
// melee.ts creatureOf): the Heroic Training Dummy 31146 is the module's own unit; the NPC 32854 and the undead 28242 are kinds this file
// adds to the module's units with their own combat data (UnitDef.creature, read in acore_world on 6 Dec 2026):
// - 32854 Unkillable Test Dummy 83 Warrior (Bonus Armor): level 83, type 7 humanoid, type_flags 0 (no world boss), flags_extra 0,
//   armour 10 643 (creature_classlevelstats 83/1 × ArmorModifier 1), creature_model_info 2467 BoundingRadius 0.306, CombatReach 1.5;
// - 28242 Risen Reaver: level 80, type 6 undead, type_flags 0, flags_extra 64 (CREATURE_FLAG_EXTRA_NO_XP: nothing the combat reads),
//   armour 9 729 (80/1 × ArmorModifier 1), creature_model_info 25940 BoundingRadius 0.403, CombatReach 1.3.
// Only the view's world knows these kinds (one test process each: node --test runs every file in its own).

import { readFileSync, existsSync } from "node:fs";
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import type { CreatureCombat, UnitDef } from "../src/engine/boss.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { procOf, recordOf } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { heldMask, refreshHeld } from "../src/engine/character/held.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { DISTANCE, SIDE } from "../tools/parity-dk.ts";
import { NPC_DISTANCE, UNDEAD_ENTRY, type PalFixture, type PalPacket, type PalSegment } from "../tools/parity-paladin.ts";
import type { AuraSlot, MeleeLog, PeriodicEntry, SpellDamageLog, SpellGo } from "../tools/parity-spells-decode.ts";

export type Json<T> = T extends bigint ? string : T extends readonly (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T;
export type GoD = Json<SpellGo>;
export type SwingD = Json<MeleeLog>;
export type DamageD = Json<SpellDamageLog>;
export type PeriodicD = { target: string; caster: string; spell: number; entry: PeriodicEntry };
export type HealD = { target: string; caster: string; spell: number; heal: number; overheal: number; absorbed: number; crit: boolean };
export type EnergizeD = { target: string; caster: string; spell: number; power: number; amount: number };
export type AuraD = { unit: string; auras: Json<AuraSlot>[] };
/** SMSG_THREAT_UPDATE and SMSG_HIGHEST_THREAT_UPDATE (the decoder's shape): each entry's threat × 100 as the server sends it. */
export type ThreatD = { unit: string; highest: string | null; entries: { victim: string; threat: number }[] };

const path = (name: string) => new URL(`./fixtures/spells/${name}`, import.meta.url);
/** A capture, or undefined before its tool wrote it. */
export const load = (name: string): PalFixture | undefined => (existsSync(path(name)) ? JSON.parse(readFileSync(path(name), "utf8")) as PalFixture : undefined);

/** Paritypal's race: Dwarf (3), like Durgur (src/training/Looks.ts). */
export const PAL_RACE = 3;
/**
 * The auras of the program and its procs that a sheet read may catch (tools/parity-paladin.ts readSheetStats at the capture's start): fight
 * auras of the timeline, never the sheet's. Holy Strength 67371 (the libram's proc, MOD_STAT strength +200), Divine Plea, Sacred Shield
 * and its absorb, Holy Shield, Redoubt's 20132, Ardent Defender's 66233, Forbearance.
 */
export const TRANSIENT: ReadonlySet<number> = new Set([67371, 54428, 53601, 58597, 48952, 20132, 66233, 25771, 70760]);
/**
 * The sheet's buffs: what the server showed at the capture's start (PalFixture.sheet.buffs) less the transient auras. Not the Keeper's
 * held list (PalFixture.buffs): that holds only the ids it applied, not the auras they bring (Greater Blessing of Sanctuary's 67480, +10 %
 * strength and stamina, and 68066; Devotion Aura's talent aura 63514; the tank passive 57340), which the first exact test showed (all
 * damage about 14 % low).
 */
export const sheetBuffsOf = (capture: PalFixture): number[] =>
  [...new Set((capture.sheet?.buffs ?? capture.buffs).map((id) => BOT_BUFFS.get(id) ?? id))].filter((id) => !TRANSIENT.has(id) && recordOf(id));
/**
 * The bot priest's own buffs a sheet read caught (the NPC capture's, 6 Dec 2026: the bot had buffed him before the Keeper's first
 * check): its Power Word: Fortitude 48161 is the sheet's as the Keeper's Prayer of Fortitude 48162, the same MOD_STAT stamina 165
 * (Spell.dbc effect 0, base points 164 + 1 each; tools/spell-dump.ts). The bot's Improved Power Word: Fortitude made it 30 % more there,
 * which no export carries: run 0 (tank) topped at 38 964 health, runs 1 on (after the Keeper's 48162 replaced it) at 38 374, the
 * view's maximum (each `.modify hp` of the tool names it; parity-paladin-view.test.ts). Stamina moves nothing but health, which only
 * the ardent run's comparisons read. Its Shadow Protection 48169 is not exported and acts on nothing compared (no shadow damage).
 */
const BOT_BUFFS: ReadonlyMap<number, number> = new Map([[48161, 48162]]);
/**
 * The bot priest's Prayer of Mending jumps in its holder's name: AuraEffect::HandleRaidProcFromChargeWithValueAuraProc
 * (SAE l.7044–7090) has the holder cast the visual 41637 and the aura (48111) at the next target and the heal 33110 at itself, each with
 * the priest as the original caster (the heal and its threat are the priest's, Spell::DoAllEffectOnTarget's m_originalCaster). Gos
 * in his name that are not his spells; the attune segment's priest heals him.
 */
export const PRAYER_OF_MENDING_JUMP: ReadonlySet<number> = new Set([41637, 48111, 33110]);
export const NPC_ENTRY = 32854;

const NPC_CREATURE: CreatureCombat = { worldBoss: false, type: 7, flagsExtra: 0, armor: 10643, boundingRadius: 0.306 };
const UNDEAD_CREATURE: CreatureCombat = { worldBoss: false, type: 6, flagsExtra: 64, armor: 9729, boundingRadius: 0.403 };
const UNITS = bossOf("dummy").units as Record<string, UnitDef>;
UNITS["npc32854"] ??= { entry: NPC_ENTRY, attackable: true, staysDead: true, creature: NPC_CREATURE };
UNITS["undead28242"] ??= { entry: UNDEAD_ENTRY, attackable: true, staysDead: true, creature: UNDEAD_CREATURE };

export const ofKind = <T>(capture: PalFixture, opcode: string): (PalPacket & { d: T })[] => capture.packets.filter((p) => p.opcode === opcode) as (PalPacket & { d: T })[];
/** One server update plus the run's measured jitter (S2b's tolerance). */
export const tolOf = (capture: PalFixture, run: number): number =>
  capture.config.mapUpdateInterval + (capture.clocks.find((c) => c.run === run)?.jitter ?? capture.clock.jitter);

/**
 * Each packet's time on the server's clock (ms): a go's own (SMSG_SPELL_GO's GameTime, S l.5046); any other packet's receive time on
 * that clock (serverAt), kept between the gos before and after it, never before the packet before it (S2b's serverTimes).
 */
export function serverTimes(capture: PalFixture): number[] {
  const goTime = (p: PalPacket): number | undefined => (p.opcode === "SMSG_SPELL_GO" ? (p.d as GoD).time : undefined);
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

export class PalView {
  readonly capture: PalFixture;
  readonly sheet: Sheet;
  readonly player: string;
  readonly world: World;
  readonly serverAt: number[];
  readonly #pal: Unit;
  readonly #units = new Map<string, Unit>();
  readonly #timeline = new Map<string, { i: number; auras: Aura[] }[]>();
  /** Auras the log showed on Paritypal that the view does not know as a fight aura or a sheet aura (the aura check). */
  readonly unknownOnPal = new Map<number, number>();
  /** Per run, GUID and spell, the first packet whose aura update listed the spell on the unit: before it, the unit's aura of that spell is unknown (the run's log starts mid-fight). */
  readonly #firstSeen = new Map<string, number>();
  /**
   * The packet spans [from, to) in which one of the sheet's buffs was off Paritypal: the tool's Keeper re-applied its whole list, and the
   * blessings of one caster replace each other (25898, 48934, 48938, then 25899 again), so Sanctuary and its 67480 and 68066 were off for
   * a few seconds. In such a span the sheet is not the server's.
   */
  readonly #buffGaps: [number, number][] = [];

  /**
   * `opts`: the premade's role and the race (the Retribution Paladin's parity, tests/parity-ret-view.ts: "melee", Parityret a Dwarf too);
   * the defaults are S6b's Paritypal.
   */
  constructor(capture: PalFixture, opts: { role?: "tank" | "melee"; race?: number; name?: string } = {}) {
    this.capture = capture;
    this.player = capture.player;
    const role = opts.role ?? "tank";
    this.sheet = sheetOf({ cls: "paladin", role, race: opts.race ?? PAL_RACE, icc: false, enhancements: false, buffs: sheetBuffsOf(capture) });
    this.world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    this.world.boss = "dummy";
    this.#pal = addUnit(this.world, { kind: "player", name: opts.name ?? "Paritypal", cls: "paladin", role, pos: { x: 0, y: 0 }, facing: 0, maxHp: this.sheet.maxHealth, sheet: this.sheet });
    // The runner's state, so a held fight aura makes the sheet again (palAt, character/held.ts refreshHeld needs a caster).
    enableCaster(this.#pal, 0);
    this.#units.set(capture.player, this.#pal);
    const dummies = capture.units.filter((u) => u.role === "dummy");
    dummies.forEach((u, k) => {
      const y = dummies.length === 1 ? 0 : k === 0 ? SIDE / 2 : -SIDE / 2;
      const unit = dummyModule.spawn(this.world, { x: DISTANCE, y }, Math.PI);
      unit.ai["attacksNobody"] = false; // the captured NPC 32854 fights
      unit.ai["script"] = "view";
      this.#units.set(u.guid, unit);
    });
    for (const u of capture.units.filter((x) => x.role === "npc" || x.role === "undead")) {
      const npc = u.role === "npc";
      this.#units.set(u.guid, addUnit(this.world, {
        kind: npc ? "npc32854" : "undead28242", name: npc ? "Unkillable Test Dummy" : "Risen Reaver", level: npc ? 83 : 80,
        pos: { x: 3, y: 0 }, facing: Math.PI, combatReach: npc ? 1.5 : 1.3, runSpeed: 7, maxHp: 1e9, ai: { script: "view" },
      }));
    }
    for (const u of capture.units.filter((x) => x.role === "friend")) {
      this.#units.set(u.guid, addUnit(this.world, { kind: "player", name: "the bot", cls: "priest", role: "healer", pos: { x: -6, y: 0 }, facing: 0, maxHp: 20000 }));
    }
    void NPC_DISTANCE;
    this.serverAt = serverTimes(capture);
    // The aura timeline: each SMSG_AURA_UPDATE slot sets or clears (spell 0) an aura by slot; SMSG_AURA_UPDATE_ALL lists all of a unit's.
    // The sheet's auras (its buffs, talents) are the sheet's, not fight auras. At a run's first packet every aura is unknown until listed.
    const slots = new Map<string, Map<number, Aura>>();
    // The gaps (#buffGaps): a known sheet aura's slot cleared or taken, or a raid buff that is not the sheet's (a replaced blessing) on
    // Paritypal, opens one (from 100 ms before: the slot's clear of a sheet aura not yet seen in the run comes in the same update); it
    // closes 100 ms after the last such change once no foreign buff is up and every cleared sheet aura is back.
    const sheetSlots = new Map<number, number>(), sheetOff = new Set<number>(), foreignSlots = new Set<number>();
    const foreign = new Set([...RAID_BUFFS, ...capture.buffs].filter((id) => !this.sheet.auras.includes(id)));
    let gapFrom = -1, lastChange = -Infinity;
    const open = (i: number) => {
      if (gapFrom >= 0) return;
      gapFrom = i;
      while (gapFrom > 0 && this.serverAt[gapFrom - 1]! >= this.serverAt[i]! - 100 && capture.packets[gapFrom - 1]!.run === capture.packets[i]!.run) gapFrom--;
    };
    for (const [i, p] of capture.packets.entries()) {
      if (gapFrom >= 0 && !foreignSlots.size && !sheetOff.size && (this.serverAt[i]! > lastChange + 100 || p.run !== capture.packets[gapFrom]!.run)) { this.#buffGaps.push([gapFrom, i]); gapFrom = -1; }
      if (i > 0 && p.run !== capture.packets[i - 1]!.run) {
        sheetSlots.clear(); sheetOff.clear(); foreignSlots.clear();
        const t = this.serverAt[i]!;
        for (const [guid, map] of slots) {
          for (const [slot, a] of [...map]) if (a.until <= t) map.delete(slot);
          this.#push(guid, i, map);
        }
      }
      if (p.opcode !== "SMSG_AURA_UPDATE" && p.opcode !== "SMSG_AURA_UPDATE_ALL") continue;
      const d = p.d as AuraD;
      const holder = this.#units.get(d.unit);
      if (!holder) continue;
      const map = slots.get(d.unit) ?? new Map<number, Aura>();
      slots.set(d.unit, map);
      if (p.opcode === "SMSG_AURA_UPDATE_ALL") map.clear();
      const at = this.serverAt[i]!;
      if (holder === this.#pal) {
        for (const a of d.auras) {
          const was = sheetSlots.get(a.slot);
          if (was !== undefined && was !== a.spell) { sheetOff.add(was); sheetSlots.delete(a.slot); open(i); lastChange = at; }
          if (foreignSlots.has(a.slot) && !foreign.has(a.spell)) { foreignSlots.delete(a.slot); lastChange = at; }
          if (foreign.has(a.spell)) { foreignSlots.add(a.slot); open(i); lastChange = at; }
          if (a.spell !== 0 && this.sheet.auras.includes(a.spell)) {
            sheetSlots.set(a.slot, a.spell); sheetOff.delete(a.spell);
            if (gapFrom >= 0) lastChange = at;
          }
        }
      }
      for (const a of d.auras) {
        const seenKey = `${p.run} ${d.unit} ${a.spell === 0 ? map.get(a.slot)?.spell : a.spell}`;
        if (!this.#firstSeen.has(seenKey)) this.#firstSeen.set(seenKey, i);
        if (a.spell === 0) { map.delete(a.slot); continue; }
        if (holder === this.#pal && this.sheet.auras.includes(a.spell)) continue;
        const full = a as Json<Extract<AuraSlot, { flags: number }>>;
        // AFLAG_CASTER (0x08) unset: the packet names the caster; set: the holder is the caster (SA l.214–215).
        const casterGuid = full.caster ?? d.unit;
        const source = this.#units.get(casterGuid);
        const known = map.get(a.slot);
        const refresh = known?.spell === a.spell;
        const stackAmount = recordOf(a.spell)?.cast?.stackAmount ?? 0;
        const charges = procOf(a.spell)?.charges ? { charges: full.stacks } : {};
        const aura: Aura = {
          spell: a.spell, source: source?.id ?? -1, since: refresh ? known.since! : at,
          until: full.duration > 0 ? at + full.duration : Infinity, ...(full.maxDuration > 0 ? { max: full.maxDuration } : {}),
          ...(stackAmount > 1 && full.stacks > 1 ? { stacks: full.stacks } : {}), ...charges,
        };
        map.set(a.slot, aura);
      }
      this.#push(d.unit, i + 1, map);
    }
    if (gapFrom >= 0) this.#buffGaps.push([gapFrom, capture.packets.length]);
    this.buffGaps = this.#buffGaps;
  }
  /** Whether all of the sheet's buffs were on Paritypal before packet i (#buffGaps). */
  buffsIntact(i: number): boolean { return !this.#buffGaps.some(([from, to]) => from <= i && i < to); }
  /** The gaps, for the view's own check. */
  buffGaps: readonly (readonly [number, number])[] = [];
  #push(guid: string, i: number, map: Map<number, Aura>): void {
    const list = this.#timeline.get(guid) ?? [];
    list.push({ i, auras: [...map.values()] });
    this.#timeline.set(guid, list);
  }

  unitOf(guid: string): Unit {
    const unit = this.#units.get(guid);
    if (!unit) throw new Error(`${guid} is not a unit of the capture`);
    return unit;
  }
  /** The fight auras on a unit just before packet i. */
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
  /** Paritypal before packet i: the sheet and the fight auras of the log then. */
  palAt(i: number): Unit { return this.palWith(this.aurasAt(this.player, i)); }
  /** Paritypal with these fight auras, his sheet made again with the held ones among them (memoised by the list). */
  palWith(auras: Aura[]): Unit {
    const known = this.#held.get(auras);
    if (known) return known;
    // A held fight aura (Holy Strength 67371's MOD_STAT strength) makes the sheet again, as the engine's own path does
    // (character/held.ts refreshHeld: HandleAuraModStat SAE l.4225–4255 → UpdateStats SS l.97–119). The copy gets its own caster
    // state, so the swing timers refreshHeld rescales are not the view's.
    const caster = casterState(this.#pal);
    const unit: Unit = { ...this.#pal, auras, ai: { ...this.#pal.ai, ...(caster ? { caster: { ...caster, melee: { ...caster.melee } } } : {}) } };
    if (auras.some((a) => heldMask(a) !== 0)) refreshHeld(this.world, unit, this.world.time);
    this.#held.set(auras, unit);
    return unit;
  }
  readonly #held = new WeakMap<Aura[], Unit>();
  /** A unit of the capture before packet i, with its auras then. */
  targetAt(guid: string, i: number): Unit {
    if (guid === this.player) return this.palAt(i);
    return { ...this.unitOf(guid), auras: this.aurasAt(guid, i) };
  }
  runOf(i: number): number { return this.capture.packets[i]!.run; }
  /** Whether an aura update of `spell` on the unit came before packet i in its run (else the aura's state at i is unknown). */
  knows(guid: string, spell: number, i: number): boolean {
    const at = this.#firstSeen.get(`${this.runOf(i)} ${guid} ${spell}`);
    return at !== undefined && at < i;
  }
  segmentOf(i: number): PalSegment | undefined {
    const t = this.serverAt[i]!, run = this.runOf(i);
    return this.capture.segments.find((s) => s.run === run && s.from <= t && t <= s.to);
  }
}
