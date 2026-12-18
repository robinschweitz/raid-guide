// The engine's view of the Shadow Priest's reference capture (docs/superpowers/plans/2026-12-18-shadow-priest-b.md;
// tools/parity-shadow.ts): Paritysha's sheet (a Human Priest, the priest:ranged premade and gear, enhancements false, the buffs the capture
// held, as S0's parity), the frozen Unkillable Test Dummy A and the Heroic Training Dummy B where the capture put them, and for any logged
// moment the auras up then, from the log's aura entries (S1b2's View, tests/parity-view.ts, for a caster with DoTs). The player's held
// auras that move her sheet (Improved Spirit Tap's spirit, Shadowy Insight's spell power of spirit) are folded as the runner folds them
// (character/held.ts remadeSheet with heldInput), so the sheet at a moment is the runner's.
//
// The log's values follow the reference client's combat log (src/world/SpellLog.ts): SPELL_DAMAGE and SPELL_PERIODIC_DAMAGE as S1b2's
// (tests/parity-view.ts damageOf); SPELL_HEAL and SPELL_PERIODIC_HEAL: spell, name, school, heal (the whole heal, the overheal in it:
// SendHealSpellLog writes HealInfo::GetHeal, U l.6378–6395), overheal, absorbed, critical. Devouring Plague's ticks are SPELL_DAMAGE rows:
// HandlePeriodicHealthLeechAuraTick logs them with SendSpellNonMeleeDamageLog (SAE l.6532–6533), not SendPeriodicAuraLog.

import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { sheetOf, type CharacterInput, type Sheet } from "../src/engine/character/sheet.ts";
import { heldInput, remadeSheet } from "../src/engine/character/held.ts";
import { addUnit, createWorld } from "../src/engine/world.ts";
import type { Aura, Unit } from "../src/engine/types.ts";
import type { Row } from "../tools/parity-spells-decode.ts";
import { SHA, SHA_AURA, type ShaFixture } from "../tools/parity-shadow.ts";
import { damageOf, logRows, num, spellOf, type LogRow } from "./parity-view.ts";

export { damageOf, logRows, num, spellOf, type LogRow };
export const beforeResist = (r: LogRow): number => { const d = damageOf(r); return d.amount + d.resisted + d.absorbed; };
/** SPELL_HEAL / SPELL_PERIODIC_HEAL: the whole heal (with the overheal), the overheal, crit. */
export const healOf = (r: LogRow) => ({ heal: num(r.params[3]), overheal: num(r.params[4]), crit: r.params[6] === "true" });

/** Paritysha: a Human (Stalorent's race; the Shadow Priest has no named raid member). */
export const PARITYSHA_RACE = 1;
/** Both dummies are level 83 (creature_template 32854 and 31146). */
export const DUMMY_LEVEL = 83;

/**
 * The player's fight auras the rules read: the trinkets' Siphoned Power 71605 and Surging Power 71600 (stacks), Shadowy Insight 61792,
 * Improved Spirit Tap 59000, Spirit Tap 15271, Shadow Weaving 15258 (the weaving segment only), Dispersion 47585, Vampiric Embrace 15286.
 */
export const PLAYER_AURAS: readonly number[] = [71605, 71600, SHA_AURA.shadowyInsight, SHA_AURA.improvedSpiritTap, SHA_AURA.spiritTap, SHA_AURA.shadowWeaving, SHA.dispersion, SHA.vampiricEmbrace];
/** The priest's auras on the targets: her DoTs and Misery 33198. */
export const TARGET_AURAS: readonly number[] = [SHA.shadowWordPain, SHA.vampiricTouch, SHA.devouringPlague, SHA_AURA.misery];
/** Procs whose aura comes with their cast (S1b2's PROC_CASTS, tests/parity-view.ts): the cast row is the aura's start. */
const PROC_CASTS: ReadonlyMap<number, number> = new Map([[71605, 71605], [71601, 71600]]);

const spells = (data as unknown as { spells: Record<string, unknown> }).spells;
const load = (): ShaFixture => JSON.parse(readFileSync(new URL("./fixtures/spells/paritysha.json", import.meta.url), "utf8")) as ShaFixture;

export class ShaView {
  readonly capture: ShaFixture;
  readonly rows: LogRow[];
  readonly player: string;
  readonly A: string;
  readonly B: string;
  readonly input: CharacterInput;
  readonly sheet: Sheet;
  readonly #priest: Unit;
  readonly #units: Map<string, Unit>;
  /** The auras before row i, by holder GUID (one array shared while nothing changes). */
  readonly #auras = new Map<string, Aura[][]>();
  /** Each row's segment kind. */
  readonly #segmentOf: string[] = [];

  constructor(capture: ShaFixture = load()) {
    this.capture = capture;
    this.rows = logRows(capture.rows);
    this.player = capture.player;
    this.A = capture.units.A;
    this.B = capture.units.B;
    const missing = capture.buffs.filter((id) => !spells[id]);
    if (missing.length) throw new Error(`buffs ${missing.join(" ")} are not in characters.json`);
    this.input = { cls: "priest", role: "ranged", race: PARITYSHA_RACE, icc: false, enhancements: false, buffs: capture.buffs };
    this.sheet = sheetOf(this.input);
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    const [sx, sy, , so] = capture.spot;
    this.#priest = addUnit(world, { kind: "player", name: "Paritysha", cls: "priest", role: "ranged", pos: { x: sx, y: sy }, facing: so, maxHp: this.sheet.maxHealth, sheet: this.sheet });
    this.#units = new Map([[this.player, this.#priest]]);
    for (const [guid, entry] of [[this.A, 32854], [this.B, 31146]] as const) {
      const p = capture.positions[guid];
      if (!p) throw new Error(`no position for ${guid}`);
      this.#units.set(guid, addUnit(world, { kind: "boss", name: `creature ${entry}`, level: DUMMY_LEVEL, pos: { x: p[0], y: p[1] }, maxHp: 50_000_000, combatReach: entry === 32854 ? 1.5 : 2.5 }));
    }
    this.#priest.target = this.#units.get(this.A)!.id;
    const held = new Map<string, Map<number, number>>([[this.player, new Map()], [this.A, new Map()], [this.B, new Map()]]);
    const lists = new Map<string, Aura[]>([[this.player, []], [this.A, []], [this.B, []]]);
    for (const g of lists.keys()) this.#auras.set(g, []);
    // The segments by time: the costs, rotation and weaving rows.
    const segs = capture.segments;
    for (const r of this.rows) {
      for (const [g, list] of lists) this.#auras.get(g)!.push(list);
      this.#segmentOf.push(segs.find((s) => r.t >= s.fromT - 1 && r.t <= s.toT + 6)?.kind ?? "?");
      const map = held.get(r.dest);
      if (!map || r.source !== this.player) continue;
      const spell = spellOf(r);
      const watched = r.dest === this.player ? PLAYER_AURAS.includes(spell) || PROC_CASTS.has(spell) : TARGET_AURAS.includes(spell);
      if (!watched) continue;
      if (r.event === "SPELL_CAST_SUCCESS" && r.dest === this.player && PROC_CASTS.has(spell)) {
        const aura = PROC_CASTS.get(spell)!;
        if (map.has(aura)) continue;
        map.set(aura, 1);
      } else if (r.event === "SPELL_AURA_APPLIED") map.set(spell, 1);
      else if (r.event === "SPELL_AURA_APPLIED_DOSE" || r.event === "SPELL_AURA_REMOVED_DOSE") map.set(spell, num(r.params[4]));
      else if (r.event === "SPELL_AURA_REMOVED") map.delete(spell);
      else continue;
      // An aura without a record (15258 until SPELL_AURA_ADD_TARGET_TRIGGER 109 is built) is not given to the engine.
      lists.set(r.dest, [...map].filter(([id]) => spells[id]).map(([id, stacks]): Aura => ({ spell: id, until: Infinity, source: this.#priest.id, since: 0, ...(stacks > 1 ? { stacks } : {}) })));
    }
  }

  /** The segment of row i. */
  segmentOf(i: number): string { return this.#segmentOf[i]!; }
  /** A unit of the capture as the engine sees it just before row i; the priest with her held auras folded into her sheet. */
  unitAt(guid: string, i: number): Unit {
    const base = this.#units.get(guid);
    if (!base) throw new Error(`no unit ${guid}`);
    const auras = this.#auras.get(guid)![i]!;
    if (guid !== this.player) return { ...base, auras };
    const unit = { ...base, auras };
    const held = heldInput(unit);
    return held.length ? { ...unit, sheet: remadeSheet(unit.name, this.sheet, { ...this.input, held }) } : unit;
  }
  priestAt(i: number): Unit { return this.unitAt(this.player, i); }
  /** The player's last SPELL_CAST_SUCCESS of `spell` before row i (within maxS seconds), or undefined. */
  lastCast(i: number, spell: number, maxS: number, dest?: string): number | undefined {
    const t = this.rows[i]!.t;
    for (let k = i; k >= 0; k--) {
      const c = this.rows[k]!;
      if (t - c.t > maxS) return undefined;
      if (c.event === "SPELL_CAST_SUCCESS" && c.source === this.player && spellOf(c) === spell && (dest === undefined || c.dest === dest || c.dest === "0x0000000000000000")) return k;
    }
    return undefined;
  }
}

/** The capture's rows as Row (for the costs' and the rows' own tests). */
export type { Row };
