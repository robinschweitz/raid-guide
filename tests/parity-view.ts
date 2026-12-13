// The engine's view of the reference capture (stage S1b2, docs/superpowers/plans/2026-11-22-spell-runner-s1b2.md Task
// 5): Paritymag's sheet (enhancements false and the buffs the capture held, as S0's parity), the dummy, and for any
// logged moment the auras up then, from the log's aura entries. Shared by tests/engine-spell-parity.test.ts and
// tests/engine-spell-parity-stats.test.ts.
//
// The log's values follow the reference client's combat log (src/world/SpellLog.ts l.7–8, l.62–92):
// - SPELL_DAMAGE and SPELL_PERIODIC_DAMAGE: spell, name, school, then amount (after the partial resist and absorbs,
//   Unit::CalcAbsorbResist), overkill (-1 for none), school, resisted, blocked, absorbed, critical, glancing, crushing;
//   an absent value is "nil", a critical "true" (SpellLog.ts: `critical || undefined`, tostring in the collector);
// - SPELL_ENERGIZE and SPELL_PERIODIC_ENERGIZE: spell, name, school, amount, power type;
// - SPELL_AURA_APPLIED_DOSE and _REMOVED_DOSE: spell, name, school, BUFF or DEBUFF, the stack count (src/world/Auras.ts
//   l.86–88, the server's own stack amount of SMSG_AURA_UPDATE). A refresh is not logged (Auras.ts l.86–88 log a new
//   aura or a stack change only), so the SPELL_CAST_SUCCESS of a triggered aura is the proc, not its SPELL_AURA_APPLIED.

import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { sheetOf, type Sheet } from "../src/engine/character/sheet.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { enableCaster } from "../src/engine/spells/runner.ts";
import { procHit, procPeriodic } from "../src/engine/spells/procs.ts";
import { kill } from "../src/engine/combat.ts";
import { procOf, spellInfo } from "../src/engine/spells/data.ts";
import type { Row } from "../tools/parity-spells-decode.ts";

export interface ExactCast { spell: number; start: number | null; go: number | null; castMs: number | null; gcdMs: number | null; clearcasting: boolean; max: number }
interface Capture { names: Record<string, string>; distance: number; buffs: number[]; buffRefreshes: { t: number; due: number[] }[]; rows: Row[] }
export type ExactFixture = Capture & { casts: ExactCast[]; evocation: { before: number; max: number; rows: Row[] } };
export type StatsFixture = Capture & { casts: number };

// Read, not imported: tsc would type the 13,721 rows of the stats capture.
const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(`./fixtures/spells/${name}`, import.meta.url), "utf8")) as T;
export const EXACT: ExactFixture = load("paritymag-exact.json");
export const STATS: StatsFixture = load("paritymag-stats.json");

/** The log's entries, in order. */
export type LogRow = Extract<Row, { kind: "log" }>;
export const logRows = (rows: Row[]): LogRow[] => rows.filter((r): r is LogRow => r.kind === "log");
export const spellOf = (r: LogRow): number => Number(r.params[0]);
export const num = (s: string | undefined): number => (s === undefined || s === "nil" ? 0 : Number(s));

/** SPELL_DAMAGE and SPELL_PERIODIC_DAMAGE: the amount dealt, resisted, absorbed, and whether it was a crit. */
export const damageOf = (r: LogRow) => ({ amount: num(r.params[3]), resisted: num(r.params[6]), absorbed: num(r.params[8]), crit: r.params[9] === "true" });
/** The damage before the partial resist and absorbs: what the crit bonus and the done and taken bonuses made. */
export const beforeResist = (r: LogRow): number => { const d = damageOf(r); return d.amount + d.resisted + d.absorbed; };

/** Paritymag's GUID: the source of its first Fireball (every capture casts one). */
export function playerOf(rows: LogRow[]): string {
  const guid = rows.find((r) => r.event === "SPELL_CAST_SUCCESS" && spellOf(r) === 42833)?.source;
  if (!guid) throw new Error("no Fireball of the player in the capture");
  return guid;
}
/** A creature's entry from its GUID (HighGuid::Unit: the entry in bits 24–47, ObjectGuid.h). */
export const entryOf = (guid: string): number => Number((BigInt(guid) >> 24n) & 0xffffffn);
/** The Heroic Training Dummy (creature 31146) of the capture; other units the explosion hits are critters. */
export const DUMMY_ENTRY = 31146;
export function dummyOf(rows: LogRow[]): string {
  const guid = rows.find((r) => r.event === "SPELL_DAMAGE" && entryOf(r.dest) === DUMMY_ENTRY)?.dest;
  if (!guid) throw new Error("no damage on the dummy in the capture");
  return guid;
}

/**
 * Paritymag's race: a Gnome (7), as tests/engine-sheet-parity.test.ts REFERENCE has it (the S0 sheet fixture does not
 * carry the race).
 */
export const PARITYMAG_RACE = 7;
/** The dummy's level (creature_template 31146: level 83, a Heroic Training Dummy). */
export const DUMMY_LEVEL = 83;

/** The auras held in the fight that the rules read, by holder: the trinkets', Pushing the Limit, the procs; Improved Scorch. */
export const PLAYER_AURAS = [71605, 71600, 70753, 12536, 48108] as const;
export const DUMMY_AURAS = [22959] as const;

/**
 * The procs whose aura comes with their cast, by the spell cast and the aura it puts on the player. The server sends a
 * new or changed aura (SMSG_AURA_UPDATE) at the end of the unit's update (Unit::_UpdateSpells, U l.3796–3798:
 * ClientUpdate of each aura that needs it), but the cast's SMSG_SPELL_GO at once (Spell::_cast): a hit later in the
 * same update is logged before the SPELL_AURA_APPLIED, though it had the aura (seen: Siphoned Power 71605 and the
 * Living Bomb explosion it went off with, at one server ms). So the aura is held from its proc's SPELL_CAST_SUCCESS.
 * Surge of Power 71601 puts Surging Power 71600 on by its TRIGGER_SPELL effect 1 at once (its first stack). A removal
 * is sent at once (AuraApplication::_Remove, SpellAuras.cpp l.117–121), so SPELL_AURA_REMOVED is in place.
 */
const PROC_CASTS: ReadonlyMap<number, number> = new Map([[71605, 71605], [71601, 71600], [12536, 12536], [48108, 48108]]);

const spells = (data as unknown as { spells: Record<string, unknown> }).spells;

/**
 * The engine's view of one capture: the sheet of the buffs the capture held (each fixture records them; the setup's
 * Greater Blessings replace each other, so only Wisdom 48938 stays, tools/parity-spells.ts Buffs), and for each row the
 * auras up just before it, from the log's aura entries.
 */
export class View {
  readonly rows: LogRow[];
  readonly player: string;
  readonly dummy: string;
  readonly sheet: Sheet;
  readonly #mage: Unit;
  readonly #dummy: Unit;
  /** The auras before row i, by holder (one array shared while nothing changes). */
  readonly #mageAuras: Aura[][] = [];
  readonly #dummyAuras: Aura[][] = [];

  constructor(capture: Capture) {
    this.rows = logRows(capture.rows);
    this.player = playerOf(this.rows);
    this.dummy = dummyOf(this.rows);
    const missing = capture.buffs.filter((id) => !spells[id]);
    if (missing.length) throw new Error(`buffs ${missing.join(" ")} are not in characters.json`);
    this.sheet = sheetOf({ cls: "mage", role: "ranged", race: PARITYMAG_RACE, icc: false, enhancements: false, buffs: capture.buffs });
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    this.#mage = addUnit(world, { kind: "player", name: "Paritymag", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: this.sheet.maxHealth, sheet: this.sheet });
    this.#dummy = addUnit(world, { kind: "boss", name: "Heroic Training Dummy", level: DUMMY_LEVEL, pos: { x: capture.distance, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 });
    this.#mage.target = this.#dummy.id;
    const held = { [this.player]: new Map<number, number>(), [this.dummy]: new Map<number, number>() };
    const watch: Record<string, readonly number[]> = { [this.player]: PLAYER_AURAS, [this.dummy]: DUMMY_AURAS };
    let mage: Aura[] = [], dummy: Aura[] = [];
    for (const r of this.rows) {
      this.#mageAuras.push(mage);
      this.#dummyAuras.push(dummy);
      const map = held[r.dest];
      // Only the player's own auras (the dummy's Improved Scorch is the player's; the player's buffs are its own).
      if (!map || r.source !== this.player || !(watch[r.dest]!.includes(spellOf(r)) || (r.dest === this.player && PROC_CASTS.has(spellOf(r))))) continue;
      const spell = spellOf(r);
      if (r.event === "SPELL_CAST_SUCCESS" && r.dest === this.player && PROC_CASTS.has(spell)) {
        // The proc's own SMSG_SPELL_GO: its aura is on from here (see PROC_CASTS).
        const aura = PROC_CASTS.get(spell)!;
        if (map.has(aura) && aura === 71600) throw new Error(`row ${this.rows.indexOf(r)}: Surge of Power while Surging Power is up`);
        if (map.has(aura)) continue; // a refresh: no change the rules read
        map.set(aura, 1);
      } else if (r.event === "SPELL_AURA_APPLIED") map.set(spell, 1);
      else if (r.event === "SPELL_AURA_APPLIED_DOSE" || r.event === "SPELL_AURA_REMOVED_DOSE") map.set(spell, num(r.params[4]));
      else if (r.event === "SPELL_AURA_REMOVED") map.delete(spell);
      else continue;
      const list = [...map].map(([id, stacks]): Aura => ({ spell: id, until: Infinity, source: this.#mage.id, since: 0, ...(stacks > 1 ? { stacks } : {}) }));
      if (r.dest === this.player) mage = list; else dummy = list;
    }
  }

  /** Paritymag as the engine sees it just before row i: the sheet and the auras then. */
  mageAt(i: number): Unit { return { ...this.#mage, auras: this.#mageAuras[i]! }; }
  /** The dummy just before row i: its debuffs of the player then. */
  dummyAt(i: number): Unit { return { ...this.#dummy, auras: this.#dummyAuras[i]! }; }

  /**
   * The row where the cast of a damage or miss row at i went off: the player's last SPELL_CAST_SUCCESS of that spell
   * before it. A direct spell's damage and crit are made at the launch (Spell::DoAllEffectOnLaunchTarget, Spell.cpp
   * l.8696–8770), a missile's before it lands, so the launch is the moment to view. No kit spell is cast again
   * before its own missile lands (each GCD is longer than a flight of 20 yd); a launch more than `maxS` before is an
   * error.
   */
  launchOf(i: number, maxS = 3): number {
    const r = this.rows[i]!, spell = spellOf(r);
    for (let k = i; k >= 0; k--) {
      const c = this.rows[k]!;
      if (c.event === "SPELL_CAST_SUCCESS" && c.source === this.player && spellOf(c) === spell) {
        if (r.t - c.t > maxS) throw new Error(`row ${i} (${r.event} ${spell}): its cast ${k} is ${(r.t - c.t).toFixed(3)} s before`);
        return k;
      }
    }
    throw new Error(`row ${i} (${r.event} ${spell}) has no cast of the player before it`);
  }

  /**
   * The row where the DoT whose tick is row i got its amount: the player's last SPELL_AURA_APPLIED of that spell on the
   * same unit before it, or its last hit there when that is later (a hit refreshes the DoT, which the log does not
   * show, src/world/Auras.ts l.86–88). A DoT's tick amount is made when its aura is applied or refreshed
   * (AuraEffect::CalculateAmount, SAE l.452–582; Aura::ModStackAmount's RecalculateAmount) at the hit
   * (Spell::handle_immediate, or the missile's landing), after the cast's CAST-phase procs (Spell::_cast, Spell.cpp
   * l.4090–4145: launch, SMSG_SPELL_GO, the CAST procs, then the hits): Living Bomb's ticks have the Surging Power that
   * its own cast made Dislodged Foreign Object proc, which the cast's SPELL_CAST_SUCCESS row has not; the aura row and
   * the hit come after them.
   */
  appliedOf(i: number, maxS: number): number {
    const r = this.rows[i]!, spell = spellOf(r);
    for (let k = i; k >= 0; k--) {
      const a = this.rows[k]!;
      if ((a.event === "SPELL_AURA_APPLIED" || a.event === "SPELL_DAMAGE") && a.source === this.player && a.dest === r.dest && spellOf(a) === spell) {
        if (r.t - a.t > maxS) throw new Error(`row ${i} (${r.event} ${spell}): its apply ${k} is ${(r.t - a.t).toFixed(3)} s before`);
        return k;
      }
    }
    throw new Error(`row ${i} (${r.event} ${spell}) has no apply of the player before it`);
  }
}

/**
 * The engine's proc path replayed on the capture's own events (the review of S1b2: a rule is checked through the
 * engine's code, not the test's own formula). A world with Paritymag (the view's sheet; of the auras with a
 * proc entry only `procAuras`, so that the others' random procs do not run) at the dummy 20 yd away, a unit for each other creature
 * the log names (the critters Living Bomb's explosion hits), as a caster (runner.ts enableCaster). `replay` raises, for
 * each of the player's logged hits, misses and ticks in the log's order, the engine's HIT procs (procs.ts procHit,
 * procPeriodic) with the logged damage and crit; a critter whose overkill is logged dies after it. `onRow` runs before
 * each row.
 */
export class Replay {
  readonly world: World;
  readonly mage: Unit;
  readonly #units = new Map<string, Unit>();
  readonly #view: View;
  readonly #t0: number;

  constructor(view: View, procAuras: readonly number[], seed = 1) {
    this.#view = view;
    this.world = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
    // isAttackable needs a boss module (tests/spell-helpers.ts lab).
    this.world.boss = "marrowgar";
    const sheet = { ...view.sheet, auras: view.sheet.auras.filter((id) => !procOf(id) || procAuras.includes(id)) };
    this.mage = addUnit(this.world, { kind: "player", name: "Paritymag", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    this.#units.set(view.player, this.mage);
    this.#units.set(view.dummy, addUnit(this.world, { kind: "boss", name: "Heroic Training Dummy", level: DUMMY_LEVEL, pos: { x: 20, y: 0 }, maxHp: 50_000_000, combatReach: 2.5 }));
    this.world.combatStart = 0;
    enableCaster(this.mage);
    this.mage.target = this.#units.get(view.dummy)!.id;
    this.#t0 = view.rows[0]!.t;
  }

  /** The engine's unit of a logged GUID (a critter gets one at the dummy's spot the first time). */
  unitOf(guid: string): Unit {
    let unit = this.#units.get(guid);
    if (!unit) {
      unit = addUnit(this.world, { kind: "boss", name: `creature ${entryOf(guid)}`, level: 1, pos: { x: 20, y: 1 }, maxHp: 1_000_000 });
      this.#units.set(guid, unit);
    }
    return unit;
  }
  /** A logged time as the world's ms. */
  at(r: LogRow): number { return Math.round((r.t - this.#t0) * 1000); }

  replay(onRow: (r: LogRow, i: number, at: number) => void = () => {}): void {
    const view = this.#view;
    for (const [i, r] of view.rows.entries()) {
      const at = this.at(r);
      this.world.time = Math.max(this.world.time, at);
      onRow(r, i, at);
      if (r.source !== view.player || r.dest === view.player) continue;
      const spell = spellOf(r);
      if (r.event === "SPELL_DAMAGE" || r.event === "SPELL_MISSED") {
        // The cast as the engine's would be: Living Bomb's explosion is triggered by its aura (MAGE l.783–784).
        const ctx = spell === 55362 ? { spell, applied: [], triggered: true as const, triggeredBy: 55360 } : { spell, applied: [] };
        const miss = r.event === "SPELL_MISSED";
        const target = this.unitOf(r.dest);
        procHit(this.world, this.mage, target, spellInfo(spell), ctx, { damage: miss ? 0 : damageOf(r).amount, crit: !miss && damageOf(r).crit, miss, launched: miss ? 0 : beforeResist(r) }, at);
        // A critter the hit killed (its overkill logged, src/world/SpellLog.ts: -1 for none) dies after the hit's procs.
        if (!miss && r.dest !== view.dummy && num(r.params[4]) >= 0) kill(this.world, target);
      } else if (r.event === "SPELL_PERIODIC_DAMAGE") {
        procPeriodic(this.world, this.mage, this.unitOf(r.dest), spellInfo(spell), { damage: damageOf(r).amount, crit: damageOf(r).crit }, at);
      }
    }
  }
}

