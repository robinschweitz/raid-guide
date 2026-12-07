// S12b's view (docs/superpowers/plans/2026-12-07-frost-dk-s12b.md Task 8): the S2b DkView with Kalexand's sheet (Draenei, the melee
// premade, the two runeforges' procs, the held fold), the units where the capture placed them, and the frost parts: the hands of the
// melee logs, `.damage`'s own logs dropped, the player's update values, the units' health, the segments, the runes.
//
// Where things are: the engine world uses the server's coordinates (yd). The units stand where `objects()` saw them (the fixture's
// positions), each facing the base facing the tool spawned it with (its spot's facing less a half turn); Kalexand stands on his
// segment's spot (tools/parity-frostdk.ts units), facing them.

import { readFileSync } from "node:fs";
import type { Aura, Unit } from "../src/engine/types.ts";
import { enchantProcsOf } from "../src/engine/character/sheet.ts";
import { procOf } from "../src/engine/spells/data.ts";
import { RuneTracker } from "../tools/parity-dk.ts";
import { FDK, FDK_OH, type FdkFixture, type FdkRole, type FdkSegment } from "../tools/parity-frostdk.ts";
import type { PlayerValues, RuneList } from "../tools/parity-spells-decode.ts";
import { DkView, type AuraD, type GoD, type SwingD } from "./parity-dk-view.ts";
import { DRAENEI } from "./frost-helpers.ts";

/** HITINFO_AFFECTS_VICTIM alone: `.damage`'s own melee log (cs_misc l.3265–3266: SendAttackStateUpdate(HITINFO_AFFECTS_VICTIM, …)). */
export const DAMAGE_COMMAND_HITINFO = 0x2;
/** The longest duration of the auras the comparisons read (Killing Machine 51124, Deathbringer's Will 71484/71491/71492, Frost Vulnerability 51714: 30 s, 20 s). */
export const WARMUP_MS = 30_000;
/** How long after its command `.damage`'s log may come (the command goes through the chat, the next world update runs it). */
export const DAMAGE_WINDOW_MS = 2000;

/** Unit::CountPctFromMaxHealth (Unit.h l.1085): uint32(float(GetMaxHealth()) × pct / 100.0f). */
export const countPctFromMaxHealth = (max: number, pct: number): number => Math.trunc(Math.fround(Math.fround(Math.fround(max) * pct) / 100));

/**
 * `.damage`'s own melee logs among the packets (Fable, 6 Dec 2026, S12b Q3: the filter has its own test): for each recorded command,
 * the first melee log of the player at its unit within DAMAGE_WINDOW_MS after it whose hit info is exactly HITINFO_AFFECTS_VICTIM and
 * whose damage is CountPctFromMaxHealth(pct) of the unit's maximum health then. A command without such a log is an error (a finding,
 * not something to work around): its damage would otherwise count as a swing.
 */
export function damageCommandLogs(
  packets: readonly { opcode: string; d: unknown }[], serverAt: readonly number[], player: string,
  damages: readonly { serverAt: number; pct: number; unit: string }[], maxHealthAt: (guid: string, i: number) => number | undefined,
): number[] {
  const out: number[] = [];
  for (const cmd of damages) {
    let found: number | undefined;
    for (let i = 0; i < packets.length && found === undefined; i++) {
      const p = packets[i]!;
      if (serverAt[i]! < cmd.serverAt - 50 || serverAt[i]! > cmd.serverAt + DAMAGE_WINDOW_MS || p.opcode !== "SMSG_ATTACKERSTATEUPDATE") continue;
      const d = p.d as SwingD;
      if (d.attacker !== player || d.target !== cmd.unit || d.hitInfo !== DAMAGE_COMMAND_HITINFO) continue;
      const max = maxHealthAt(cmd.unit, i);
      if (max !== undefined && d.damage === countPctFromMaxHealth(max, cmd.pct)) found = i;
    }
    if (found === undefined) throw new Error(`.damage ${cmd.pct} pct at ${cmd.serverAt}: no melee log of HITINFO_AFFECTS_VICTIM with CountPctFromMaxHealth(${cmd.pct}) within ${DAMAGE_WINDOW_MS} ms`);
    out.push(found);
  }
  return out;
}

/** The runeforges' procs as the sheet builds them with enhancements (sheet.ts enchantProcsOf): Razorice in the main hand, Fallen Crusader in the off hand. */
export const runeforgeProcs = (e: { mainHand: number; offHand: number }) => enchantProcsOf([{ hand: 0, enchant: e.mainHand }, { hand: 1, enchant: e.offHand }]);

/** The player's own kit spells: a go of one starts a cause (with the melee logs). */
const KIT: ReadonlySet<number> = new Set(Object.values(FDK));
const OFF_HAND: ReadonlySet<number> = new Set(Object.values(FDK_OH));
/**
 * The player's auras that come without a go, by their proc aura: Indomitable 71227 (the Sigil of the Hanged Man's 71226, on Obliterate)
 * and Advantage 70657 (T10 4P 70656, spell_dk_advantage_t10_4p, DK l.1010–1041).
 */
const NO_GO: ReadonlyMap<number, number> = new Map([[71227, 71226], [70657, 70656]]);
const THREAT_OF_THASSARIAN = 66192;
/** Auras without a go that no comparison reads: Rune Strike's enabler 56817 (after a dodge or parry). */
const UNREAD: ReadonlySet<number> = new Set([56817]);

export class FdkView extends DkView {
  declare readonly capture: FdkFixture;
  /** Indices of `.damage`'s melee logs (damageCommandLogs). */
  readonly dropped: number[];
  /** The player's values after each update object that sets some, merged onto the ones before. */
  readonly #values: { i: number; v: PlayerValues }[] = [];
  /** Each unit's health and maximum after each update object that sets one. */
  readonly #health = new Map<string, { i: number; health: number | undefined; max: number | undefined }[]>();
  readonly #runes: { i: number; types: number[]; readyAt: number[] }[] = [];
  readonly #roleOf = new Map<FdkRole, string>();
  /** Applications known from their go before their SMSG_AURA_UPDATE: [from, to) packet ranges per unit (see aurasAt). */
  private early: Map<string, { from: number; to: number; aura: Aura }[]> | undefined;

  constructor(capture: FdkFixture) {
    const baseFacing = (capture.spots["rotation"]![3] - Math.PI + 2 * Math.PI) % (2 * Math.PI);
    super(capture, {
      role: "melee", race: DRAENEI, name: "Kalexand", enchantProcs: runeforgeProcs(capture.enchants), held: true, aliases: { 6562: 28878 },
      place: (c) => {
        const f = c as FdkFixture, spot = f.spots["rotation"]!;
        return {
          player: { x: spot[0], y: spot[1], facing: spot[3] },
          units: f.units.map((u) => { const p = f.positions[u.guid]; if (!p) throw new Error(`no position for ${u.guid}`); return { x: p[0], y: p[1], facing: baseFacing }; }),
        };
      },
    });
    for (const [guid, role] of Object.entries(capture.roles)) this.#roleOf.set(role, guid);
    // The update objects: the player's values merged (each values block holds the fields changed since the last, Object.cpp l.510),
    // the units' health and maximum.
    let merged: PlayerValues = {};
    const tracker = new RuneTracker();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode === "SMSG_UPDATE_OBJECT" || p.opcode === "SMSG_COMPRESSED_UPDATE_OBJECT") {
        const d = p.d as { player: PlayerValues | null; units: { guid: string; health?: number; maxHealth?: number }[] };
        if (d.player) {
          type Pair = [number | undefined, number | undefined];
          const pairs = (a: Pair | undefined, b: Pair): Pair => [b[0] ?? a?.[0], b[1] ?? a?.[1]];
          merged = {
            ...merged, ...d.player,
            ...(d.player.attackTime ? { attackTime: pairs(merged.attackTime, d.player.attackTime) } : {}),
            ...(d.player.damage ? { damage: pairs(merged.damage, d.player.damage) } : {}),
            ...(d.player.offhandDamage ? { offhandDamage: pairs(merged.offhandDamage, d.player.offhandDamage) } : {}),
            ...(d.player.enchants ? { enchants: pairs(merged.enchants, d.player.enchants) } : {}),
          };
          this.#values.push({ i, v: merged });
        }
        for (const u of d.units) {
          const list = this.#health.get(u.guid) ?? [];
          const last = list.at(-1);
          list.push({ i, health: u.health ?? last?.health, max: u.maxHealth ?? last?.max ?? capture.maxHealth?.[u.guid] });
          this.#health.set(u.guid, list);
        }
      }
      if (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && (p.d as GoD).runes) {
        tracker.go(this.serverAt[i]!, (p.d as GoD).runes as RuneList);
        this.#runes.push({ i, types: [0, 1, 2, 3, 4, 5].map((k) => tracker.type(k)), readyAt: [0, 1, 2, 3, 4, 5].map((k) => tracker.readyAt(k)) });
      }
      if (p.opcode === "SMSG_CONVERT_RUNE") {
        const d = p.d as { index: number; type: number };
        tracker.convert(d.index, d.type);
        this.#runes.push({ i, types: [0, 1, 2, 3, 4, 5].map((k) => tracker.type(k)), readyAt: [0, 1, 2, 3, 4, 5].map((k) => tracker.readyAt(k)) });
      }
    }
    this.dropped = damageCommandLogs(capture.packets, this.serverAt, capture.player, capture.damages, (g, i) => this.healthAt(g, i)?.max ?? capture.maxHealth?.[g]);
    // A new aura's effects apply at its go (Spell::_handle_immediate_phase → Unit::_ApplyAura), its SMSG_AURA_UPDATE goes out at the
    // holder's next Unit::_UpdateSpells (AuraApplication::SetNeedClientUpdate, visible auras sent there), after the update's values
    // block (packet 3071 Unholy Strength's go, 3076 the strength with it, 3077 its aura update). So an aura new at an update (its spell
    // not held before) holds from the go of its spell that hit the holder before it (in its run, after the unit last held it: Icy Touch
    // 2459 to its aura updates 2464 is 1.1 s, a missile). The kit's auras that come without a go (NO_GO: Indomitable 71227, a stack more or new, the Sigil's
    // proc 71226 on Obliterate; Advantage 70657, 70656's at the cast phase, from the cause's go on) come from proc auras; the hit phase's
    // procs run in aura id
    // order (GetProcAurasTriggeredOnEvent U l.12531–12566 over the flat_multimap by id, Unit.h l.679; procs.ts the same), Threat of
    // Thassarian 66192 before 70656 and 71226, so the stack comes after the cause's off-hand strike (packet 5352's Obliterate, 5357 its off-hand
    // strike without the new stack, 5360 the stack's update; 5503/5504 its Razorice, an item proc after the auras', with it). It holds
    // from after the off-hand strike's log of the player's last cause before the update (a melee log or a go of a kit spell), else after
    // the cause's first damage log.
    const dropped = new Set(this.dropped);
    const roots = new Set<number>(capture.packets.flatMap((p, i) => (p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as SwingD).attacker === capture.player && !dropped.has(i))
      || (p.opcode === "SMSG_SPELL_GO" && (p.d as GoD).caster === capture.player && KIT.has((p.d as GoD).spell)) ? [i] : []));
    const early = new Map<string, { from: number; to: number; aura: Aura }[]>();
    for (const [i, p] of capture.packets.entries()) {
      if (p.opcode !== "SMSG_AURA_UPDATE") continue;
      const d = p.d as AuraD;
      const before = super.aurasAt(d.unit, i);
      for (const a of super.aurasAt(d.unit, i + 1)) {
        if (!d.auras.some((x) => x.spell === a.spell)) continue;
        const held = before.find((b) => b.spell === a.spell);
        if (held && (a.stacks ?? 1) <= (held.stacks ?? 1)) continue;
        // Back to where the unit last held it (no time bound: run 1's receive times stall, its go 14328 and update 14329 4.9 s apart).
        const inReach = (j: number) => j >= 0 && (capture.packets[j]!.run ?? 0) === (p.run ?? 0) && !super.aurasAt(d.unit, j + 1).some((x) => x.spell === a.spell && x !== held);
        let from: number | undefined;
        if (!held) for (let j = i - 1; inReach(j); j--) {
          const q = capture.packets[j]!;
          if (q.opcode === "SMSG_SPELL_GO" && (q.d as GoD).spell === a.spell && (q.d as GoD).hits.includes(d.unit)) { from = j + 1; break; }
        }
        if (from === undefined && d.unit === capture.player) {
          if (UNREAD.has(a.spell)) continue;
          if (!NO_GO.has(a.spell)) throw new Error(`packet ${i}: aura ${a.spell} new or stacked on the player without a go: its cause is not built`);
          const phase = procOf(NO_GO.get(a.spell)!)!.spellPhaseMask;
          for (let j = i - 1; inReach(j); j--) {
            if (!roots.has(j)) continue;
            // PROC_SPELL_PHASE_CAST (1): at Spell::cast, after the go and before the hits (Advantage's 70656: its rune check reads the
            // runes the go spent); PROC_SPELL_PHASE_HIT (2): after the hit, below.
            if (phase === 1) { from = j + 1; break; }
            if (phase !== 2) throw new Error(`proc aura ${NO_GO.get(a.spell)}: phase ${phase} is not built`);
            const isLog = (k: number) => { const q = capture.packets[k]!; return q.opcode === "SMSG_ATTACKERSTATEUPDATE" || (q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as { caster: string }).caster === capture.player); };
            let k = j;
            while (k < i && !isLog(k)) k++;
            if (NO_GO.get(a.spell)! > THREAT_OF_THASSARIAN) for (let m = k + 1; m < i; m++) {
              const q = capture.packets[m]!;
              if (q.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (q.d as { caster: string }).caster === capture.player && OFF_HAND.has((q.d as { spell: number }).spell)) k = m;
            }
            from = k + 1;
            break;
          }
        }
        if (from !== undefined && from <= i) early.set(d.unit, [...(early.get(d.unit) ?? []), { from, to: i + 1, aura: a }]);
      }
    }
    this.early = early;
  }

  /**
   * Whether the view knows every aura at packet i: the capture holds no SMSG_AURA_UPDATE_ALL (no login in it), so an aura held when a run
   * started shows only at its next refresh or removal. After WARMUP_MS (the longest duration of the auras the comparisons read: Killing
   * Machine, Deathbringer's Will's buffs and Frost Vulnerability, 30 s) every one held at the start has been refreshed or has ended.
   */
  knownAt(i: number): boolean {
    const run = this.capture.packets[i]!.run ?? 0;
    const first = this.capture.packets.findIndex((p) => (p.run ?? 0) === run);
    return this.serverAt[i]! - this.serverAt[first]! >= WARMUP_MS;
  }
  /** The player's melee logs of a hand (HITINFO_OFFHAND, Unit.h l.102), `.damage`'s own dropped. */
  swings(hand: 0 | 1): { i: number; d: SwingD }[] {
    const dropped = new Set(this.dropped);
    return this.capture.packets.flatMap((p, i) => {
      if (p.opcode !== "SMSG_ATTACKERSTATEUPDATE" || dropped.has(i)) return [];
      const d = p.d as SwingD;
      return d.attacker === this.player && ((d.hitInfo & 0x4) !== 0 ? 1 : 0) === hand ? [{ i, d }] : [];
    });
  }
  /** The merged player values at or before packet i. */
  valuesAt(i: number): PlayerValues {
    let found: PlayerValues = {};
    for (const x of this.#values) { if (x.i > i) break; found = x.v; }
    return found;
  }
  /** The update packets that set the player's values, with the values they set (their own fields only). */
  valueUpdates(): { i: number; own: PlayerValues; merged: PlayerValues }[] {
    return this.#values.map((x) => ({ i: x.i, own: (this.capture.packets[x.i]!.d as { player: PlayerValues }).player, merged: x.v }));
  }
  /** A unit's last logged health and maximum at or before packet i (the maximum the live reading when no update carried it, FdkFixture.maxHealth). */
  healthAt(guid: string, i: number): { health: number; max: number } | undefined {
    let found: { health: number | undefined; max: number | undefined } | undefined;
    for (const x of this.#health.get(guid) ?? []) { if (x.i > i) break; found = x; }
    return found?.health !== undefined && found.max !== undefined ? { health: found.health, max: found.max } : undefined;
  }
  /** The frost segment holding packet i (its run and server time). */
  segmentAt(i: number): FdkSegment | undefined {
    const run = this.capture.packets[i]!.run ?? 0, t = this.serverAt[i]!;
    return this.capture.fdkSegments.find((s) => s.run === run && s.from <= t && t <= s.to);
  }
  positionOf(role: FdkRole): [number, number, number] {
    const p = this.capture.positions[this.guidOfRole(role)];
    if (!p) throw new Error(`no position for ${role}`);
    return p;
  }
  guidOfRole(role: FdkRole): string {
    const g = this.#roleOf.get(role);
    if (!g) throw new Error(`no unit ${role} in the capture`);
    return g;
  }
  /** The fight auras on a unit just before packet i: the logged ones (DkView) not yet ended, and a new one or a stack more from its cause
   *  on (the constructor's `early`). */
  override aurasAt(guid: string, i: number): Aura[] {
    // An aura past its end is gone even when its slot's next update is a new application (packet 5360: Indomitable's three stacks ended
    // and its proc applied one in the same update, one slot update for both).
    const now = this.serverAt[Math.min(i, this.serverAt.length - 1)]! - this.serverAt[0]!;
    const base = super.aurasAt(guid, i).filter((a) => a.until > now);
    const extra = (this.early?.get(guid) ?? []).filter((e) => e.from <= i && i < e.to);
    return extra.length ? [...base.filter((b) => !extra.some((e) => e.aura.spell === b.spell)), ...extra.map((e) => e.aura)] : base;
  }
  /** Kalexand before packet i, standing on the spot of the segment then (the rotation's outside any segment). */
  override dkAt(i: number): Unit {
    const u = super.dkAt(i);
    const spot = this.capture.spots[this.segmentAt(i)?.kind ?? "rotation"]!;
    return { ...u, pos: { x: spot[0], y: spot[1] }, facing: spot[3] };
  }
  /** A unit before packet i with its logged health (the execute NPC's Merciless Combat reads it). */
  override targetAt(guid: string, i: number): Unit {
    const u = super.targetAt(guid, i);
    const h = this.healthAt(guid, i);
    return h ? { ...u, hp: h.health, maxHp: h.max } : u;
  }
  /** The tracker's runes before packet i (the last rune list or conversion before it): each slot's type and whether it is ready then. */
  runesAt(i: number): { type: number; ready: boolean }[] | undefined {
    let found: { types: number[]; readyAt: number[] } | undefined;
    for (const x of this.#runes) { if (x.i >= i) break; found = x; }
    return found?.types.map((type, k) => ({ type, ready: found!.readyAt[k]! <= this.serverAt[i]! }));
  }
}

const FIXTURE = new URL("./fixtures/spells/parityfdk.json", import.meta.url);
export const FDK_VIEW = new FdkView(JSON.parse(readFileSync(FIXTURE, "utf8")) as FdkFixture);
