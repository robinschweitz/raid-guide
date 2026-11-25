// The Blood Death Knight's check against the AzerothCore reference server (stage S2b,
// docs/superpowers/specs/2026-11-23-blood-dk-s2-design.md "Checking it"): Valdris plays a fixed program of the kit through
// the reference client's real paths (StartAttack, CastSpellByID) at two Heroic Training Dummies, then against an attacking
// level 83 NPC, and the tool stores the server's packets, decoded (tools/parity-spells-decode.ts), each with its time on the
// server's clock.
//   bash tools/parity-login.sh Valdris                Valdris's gear and talents as S0 and S2a1 left them
//   node tools/parity-dk.ts setup dummy|npc           clear target, .cheat god off, .learn the kit, the buffs, the units placed
//   node tools/parity-dk.ts probe                     three swings and a Blood Strike: do the packets decode, does the clock hold?
//   node tools/parity-dk.ts config                    the server's rates and update interval, by key
//   node tools/parity-dk.ts dummy [--specials n] [--swings n]                 the dummy capture (resumable) → valdris-dummy.json
//   node tools/parity-dk.ts npc --segment tank|wotn|deflect [--n n]           the NPC capture (resumable) → valdris-npc.json
//   node tools/parity-dk.ts done                      the spawned units go, StopAttack, .cheat god off
// One browser tab, in the world as Valdris (GM level 3), with the preview servers gateway (--test-login --agent) and web.
// Everything goes through `node tools/agent.ts` (tools/parity-drive.ts); this tool reads no configuration or credentials
// (`config` greps single keys of the worldserver's config, never the file).
//
// The capture's primary record is the server's packets (the page's packet log), not the combat log: SMSG_ATTACKERSTATEUPDATE,
// SPELL_GO's rune list, SMSG_CONVERT_RUNE and SMSG_POWER_UPDATE have no combat log row that carries their fields. The S1b2
// Lua collector stays for the UI errors and as a cross-check (every SWING_* row has its SMSG_ATTACKERSTATEUPDATE).
//
// How the reference client takes the DK's actions (read in its code; the Lua checks run with Valdris in Task 7):
// - the auto attack: StartAttack("target") (src/world/WorldApi.ts l.1607, Melee.attack: CMSG_ATTACKSWING with the target's
//   GUID); not AttackTarget(), which toggles (Melee.toggle). The server answers SMSG_ATTACKSTART;
// - casts: CastSpellByID(id) as S1b2. The client does not check runes (GetRuneCooldown is a stub, WorldApi.ts l.1312): a
//   cast without its runes reaches the server and comes back as SMSG_CAST_FAILED. RuneTracker keeps that rare; each refusal
//   is stored;
// - Rune Strike is a next-melee spell: its SMSG_SPELL_GO comes at the next main-hand swing;
// - Death and Decay (Targets 0x40, TARGET_FLAG_DEST_LOCATION): CastSpellByID enters the targeting mode (src/world/Spells.ts
//   l.317–320, startTargeting), and a left click on the world gives it the ground point under the pointer (src/browser/main.ts
//   l.805–813, Spells.castAt l.352–359: TARGET_FLAG_DEST_LOCATION, x y z). `agent.ts click-unit <dummy>` is that click
//   through the real input path, aimed at the dummy's middle: the ground point is where the pointer's ray meets the ground,
//   at or just behind the dummy, inside the spell's 10 yd radius. So the program casts it.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { KITS, RAID_BUFFS, REFERENCE_SPELLS, specOf } from "../src/engine/character/specs.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { RUNE, RUNE_BASE_COOLDOWN } from "../src/engine/spells/runes.ts";
import {
  agent, Buffs, freeCode, guidOf, lua, markPackets, playerGuid, say, sleep, timedPacketsOf, waitFor, type TimedPacket,
} from "./parity-drive.ts";
import {
  decodeAddRunePower, decodeAttackerStateUpdate, decodeAttackStart, decodeAttackStop, decodeAuraUpdate, decodeCastFailed,
  decodeConvertRune, decodePeriodicAuraLog, decodePowerUpdate, decodeResyncRunes, decodeSpellEnergizeLog, decodeSpellGo,
  decodeSpellHealLog, decodeSpellLogMiss, decodeSpellNonMeleeDamageLog, decodeSpellStart, parseRows, type RuneList, type Row,
} from "./parity-spells-decode.ts";
import { behind, collectorFor, DRAIN, DRAIN_ERRORS, kitCheckFor, kitGaps } from "./parity-spells.ts";

export const SPELL = {
  bloodStrike: 49930, runeTap: 48982, plagueStrike: 49921, icyTouch: 49909, heartStrike: 55262, deathStrike: 49924,
  bloodBoil: 49941, deathAndDecay: 49938, runeStrike: 56815, darkCommand: 56222, vampiricBlood: 55233, iceboundFortitude: 48792,
  // S2a3 [Fable, 24 Nov 2026]: Mind Freeze, Pestilence, Blood Tap, Empower Rune Weapon are in KITS["deathknight:tank"];
  // Horn of Winter is not, so its slot is skipped (a slot whose spell is not in the kit always is).
  mindFreeze: 47528, pestilence: 50842, bloodTap: 45529, empowerRuneWeapon: 47568, hornOfWinter: 57623,
} as const;
/** The auras the program and the replay read (src/generated/characters.json, the S2a2 export; spell_dk.cpp = DK). */
export const AURA = {
  frostFever: 55095, bloodPlague: 55078,
  /** Rune Strike's window (56815's CasterAuraSpell, S l.6003–6004), cast on a dodge or parry of the DK. */
  runeStrikeWindow: 56817,
  /** Blade Barrier's buff: the talent 55226 (rank 5 of 49182's chain) triggers 64859 (its effect 0, PROC_TRIGGER_SPELL), DK l.2631. */
  bladeBarrier: 64859,
  /** Death Rune Mastery 50034 (rank 3 of 49467's chain): its own PERIODIC_DUMMY aura converts the runes, DK l.2652–2723. */
  deathRuneMastery: 50034,
  /** Will of the Necropolis's absorb 52286 (rank 3 of 52284's chain, learned by 50150's effect 1), DK l.2361–2416. */
  willOfTheNecropolis: 52286,
  /** Spell Deflection 49497 (rank 3 of 49145's chain): SCHOOL_ABSORB misc 126, DK l.2308–2344. */
  spellDeflection: 49497,
  /** Icy Talons's haste buff: the talent 50887 (rank 5 of 50880's chain) triggers 58578 (its effect 0), DK l.1954. */
  icyTalons: 58578,
} as const;
/** The spells the logs name that are not cast by the program: Death Strike's heal (DK l.52), Blood Boil's energize (DK l.45). */
export const LOGGED = { deathStrikeHeal: 45470, bloodBoilEnergize: 65658 } as const;
export const DUMMY_ENTRY = 31146;
/** Task 9 confirms it: Unkillable Test Dummy 83 Warrior (acore_world.creature_template 32854). */
export const NPC_ENTRY = 32854;
/** Melee distance (yd), well inside both reaches + 4/3 (U l.807–811), also for the reference client's own range check. */
export const DISTANCE = 3;
/** The second dummy's offset to the right of the first (yd), so that Valdris stands in front of both. */
export const SIDE = 2.5;
/** How far the NPC is placed from Valdris (yd): it walks to him once he attacks. */
export const NPC_DISTANCE = 8;
/** The delays after a tracked rune is ready before the program spends it: none, inside the free 250 ms, the middle, past the 2 500 ms cap. */
export const GRACE_DELAYS = [0, 150, 400, 900, 1600, 2400, 3200] as const;
/** The margin (ms) the grace plan adds to a ready time, for the server's update step and the clock's jitter. */
export const MARGIN = 60;
/** The Death Knight's kit (specs.ts KITS); the program skips any slot whose spell is not in it. */
export const DK_KIT: ReadonlySet<number> = new Set(KITS["deathknight:tank"] ?? []);
/** The spell whose cooldown shows the client's GCD (any rune strike with StartRecoveryTime 1500). */
const GCD_SPELL = SPELL.bloodStrike;
const OUT = "tests/fixtures/spells";

// ------------------------------------------------------------------ the server clock

/**
 * The server's clock from the page's: each of the player's SMSG_SPELL_GOs carries the server's time (GameTime::GetGameTimeMS,
 * S l.5046) and has its receive time on the page (the packet log's `t`). `receivedAt − serverTime` is the delivery delay
 * plus a constant; the smallest one (the fastest delivery) is the offset, the spread the jitter. Both clocks run in real ms.
 */
export class ServerClock {
  #min = Infinity;
  #max = -Infinity;
  #samples: { receivedAt: number; delta: number }[] = [];
  go(receivedAt: number, serverTime: number): void {
    const delta = receivedAt - serverTime;
    this.#min = Math.min(this.#min, delta);
    this.#max = Math.max(this.#max, delta);
    this.#samples.push({ receivedAt, delta });
  }
  get known(): boolean { return this.#samples.length > 0; }
  get offset(): number {
    if (!this.known) throw new Error("the server clock has no SMSG_SPELL_GO yet");
    return this.#min;
  }
  get jitter(): number { return this.known ? this.#max - this.#min : 0; }
  serverAt(receivedAt: number): number { return receivedAt - this.offset; }
  /**
   * The drift (ms per hour): the smallest delta of the last tenth of the samples less the first tenth's, over the time
   * between them. Near 0 when the clocks run alike; a drift that grows the jitter over a capture means a line is needed.
   */
  get driftPerHour(): number {
    const n = this.#samples.length;
    if (n < 20) return 0;
    const tenth = Math.floor(n / 10);
    const fastest = (part: { receivedAt: number; delta: number }[]) => part.reduce((a, b) => (b.delta < a.delta ? b : a));
    const head = fastest(this.#samples.slice(0, tenth)), tail = fastest(this.#samples.slice(n - tenth));
    const span = tail.receivedAt - head.receivedAt;
    return span > 0 ? (tail.delta - head.delta) / span * 3_600_000 : 0;
  }
}

// ------------------------------------------------------------------ the rune tracker

/** The rune cost of a spell that pays runes (PowerType POWER_RUNE 5, S l.5612): blood, unholy, frost (RuneType order); else undefined. */
export function runeCostOf(spell: number): [number, number, number] | undefined {
  const cast = recordOf(spell)?.cast;
  if (!cast?.runeCost || cast.powerType !== 5) return undefined;
  const [blood, unholy, frost] = cast.runeCost;
  return blood || unholy || frost ? [blood, unholy, frost] : undefined;
}
/** The runic power (×10) a spell costs (PowerType POWER_RUNIC_POWER 6), else 0. */
export function runicCostOf(spell: number): number {
  const cast = recordOf(spell)?.cast;
  return cast?.powerType === 6 ? cast.manaCost : 0;
}

/**
 * The tool's own estimate of the six rune slots (no rune cooldown is ever sent, P l.1815): from each of the player's rune
 * lists (S l.5055–5076) and SMSG_CONVERT_RUNE (P l.13790–13798). It schedules the program only; no test compares with it.
 * Times are on the server's clock. A slot passed with `value` of 255 went on a cooldown of
 * `10 000 × (1 − value / 255)` ms (no MOD_POWER_REGEN_PERCENT of runes on Valdris: Task 7 checks the regen fields).
 */
export class RuneTracker {
  readonly #readyAt = [0, 0, 0, 0, 0, 0];
  /** runeSlotTypes (P l.13819–13827). */
  readonly #type: number[] = [RUNE.BLOOD, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST];
  go(serverAt: number, runes: RuneList): void {
    for (let i = 0; i < 6; i++) if (runes.after & (1 << i)) this.#readyAt[i] = Math.min(this.#readyAt[i]!, serverAt); // ready after the cast (ACTIVATE_RUNE too)
    for (const { rune, value } of runes.passed) this.#readyAt[rune] = serverAt + RUNE_BASE_COOLDOWN * (1 - value / 255);
  }
  convert(index: number, type: number): void { this.#type[index] = type; }
  readyAt(index: number): number { return this.#readyAt[index]!; }
  ready(index: number, at: number): boolean { return this.#readyAt[index]! <= at; }
  type(index: number): number { return this.#type[index]!; }
  /** Spell::CheckRuneCost (S l.5636–5658): each type's own ready runes first, the rest from ready death runes. */
  payable(spell: number, at: number): boolean {
    const cost = runeCostOf(spell);
    if (!cost) return true;
    const need = [...cost];
    let death = 0;
    for (let i = 0; i < 6; i++) {
      if (!this.ready(i, at)) continue;
      const t = this.#type[i]!;
      if (t === RUNE.DEATH) death++;
      else if (need[t]! > 0) need[t]!--;
    }
    return need[0]! + need[1]! + need[2]! <= death;
  }
  /** The first time at or after `at` the spell is payable by this estimate (the slots' ready times are the only steps). */
  payableAt(spell: number, at: number): number {
    for (const t of [at, ...this.#readyAt.filter((r) => r > at).sort((a, b) => a - b)]) if (this.payable(spell, t)) return t;
    throw new Error(`spell ${spell} is never payable by the tracked rune types ${this.#type.join(" ")}`);
  }
  /** The newest ready time among the runes that would pay the spell at `at` (when its runes came off cooldown); `at` when it pays none. */
  paidReadyAt(spell: number, at: number): number {
    const cost = runeCostOf(spell);
    if (!cost) return at;
    const need = [...cost];
    let newest = -Infinity;
    const take = (i: number) => { newest = Math.max(newest, this.#readyAt[i]!); };
    // S l.5690–5700, then the death runes, of the base type first (l.5704–5730).
    for (let i = 0; i < 6; i++) if (this.ready(i, at) && this.#type[i] !== RUNE.DEATH && need[this.#type[i]!]! > 0) { need[this.#type[i]!]!--; take(i); }
    for (let i = 0; i < 6 && need[0]! + need[1]! + need[2]! > 0; i++) {
      if (!this.ready(i, at) || this.#type[i] !== RUNE.DEATH) continue;
      const base = [RUNE.BLOOD, RUNE.BLOOD, RUNE.UNHOLY, RUNE.UNHOLY, RUNE.FROST, RUNE.FROST][i]!;
      const t = need[base]! > 0 ? base : need.findIndex((n) => n > 0);
      need[t]!--; take(i);
    }
    return Number.isFinite(newest) ? newest : at;
  }
}

// ------------------------------------------------------------------ the program

export type SegmentKind = "dummy" | "decay" | "tank" | "wotn" | "deflect";
export interface Diseases { frostFever: boolean; bloodPlague: boolean }
export interface DkState {
  /** The server's time now (ms). */
  at: number;
  /** Valdris's diseases on the first dummy or the NPC. */
  diseases: Diseases;
  /** Runes (the tracker, at `at`) and runic power. */
  payable: (spell: number) => boolean;
  /** The spell's own cooldown is over (GetSpellCooldown, the GCD left aside). */
  cooldownReady: (spell: number) => boolean;
  kit: ReadonlySet<number>;
  /** Rune Strike's window 56817 is up on Valdris. */
  runeStrikeWindow: boolean;
  segment: SegmentKind;
  /** The blood-rune spends so far (Heart Strike, Blood Strike, Blood Boil): every third is a Blood Strike, every sixth a Blood Boil. */
  bloodSpends: number;
  /** Valdris's health in % (the NPC segments). */
  healthPct?: number;
  /** Valdris's diseases on the second dummy (the dummy segment; Pestilence). */
  secondDiseases?: Diseases;
  /** The NPC casts the spell the program is to interrupt (the deflect segment's every fifth). */
  interrupt?: boolean;
  /** The server time of the last Death and Decay. */
  lastDecay?: number;
}

/** Each disease missing → Icy Touch for Frost Fever, then Plague Strike for Blood Plague. */
function diseaseSpell(s: DkState, d: Diseases): number | undefined {
  const can = (id: number) => s.kit.has(id) && s.payable(id);
  if (!d.frostFever && can(SPELL.icyTouch)) return SPELL.icyTouch;
  if (!d.bloodPlague && can(SPELL.plagueStrike)) return SPELL.plagueStrike;
  return undefined;
}

/**
 * The fixed program (Task 10 repeats it). A slot whose spell is not in `kit` is skipped; a spell is taken only when its own
 * cooldown is over and it is payable. In order:
 * 1. the decay segment casts nothing;
 * 2. the interrupt (Mind Freeze), Rune Strike in its window and Dark Command (the NPC segments; on the dummy a taunt has
 *    no threat list to act on);
 * 3. below 50 % health in the tank and deflect segments, the heals first: Death Strike, Rune Tap;
 * 4. a disease missing on the first dummy (or the NPC) → Icy Touch, then Plague Strike;
 * 5. Pestilence once both diseases are on the first dummy and the second has neither;
 * 6. the cooldowns (not in wotn, which keeps the health and the maximum as the damage left them): Death and Decay every 30 s
 *    (dummy and tank), Rune Tap, Vampiric Blood and Icebound Fortitude (tank only), Blood Tap, Empower Rune Weapon once no
 *    rune is ready, Horn of Winter;
 * 7. frost and unholy payable → Death Strike (not in wotn: it heals);
 * 8. blood payable → Heart Strike; every third blood spend Blood Strike, every sixth Blood Boil (both dummies in its radius);
 * 9. in wotn, frost → Icy Touch, unholy → Plague Strike (the rune spells that do not heal).
 */
export function nextDk(s: DkState): number | undefined {
  const usable = (id: number) => s.kit.has(id) && s.cooldownReady(id) && s.payable(id);
  const npc = s.segment === "tank" || s.segment === "deflect" || s.segment === "wotn";
  if (s.segment === "decay") return undefined;
  if (s.interrupt && usable(SPELL.mindFreeze)) return SPELL.mindFreeze;
  if (npc && s.segment !== "wotn" && s.runeStrikeWindow && usable(SPELL.runeStrike)) return SPELL.runeStrike;
  if (npc && s.segment !== "wotn" && usable(SPELL.darkCommand)) return SPELL.darkCommand;
  if ((s.segment === "tank" || s.segment === "deflect") && s.healthPct !== undefined && s.healthPct < 50) {
    if (usable(SPELL.deathStrike)) return SPELL.deathStrike;
    if (usable(SPELL.runeTap)) return SPELL.runeTap;
  }
  const disease = diseaseSpell(s, s.diseases);
  if (disease !== undefined) return disease;
  if (s.secondDiseases && s.diseases.frostFever && s.diseases.bloodPlague && !s.secondDiseases.frostFever && !s.secondDiseases.bloodPlague
    && usable(SPELL.pestilence)) return SPELL.pestilence;
  if (s.segment !== "wotn") {
    if ((s.segment === "dummy" || s.segment === "tank") && s.at - (s.lastDecay ?? -Infinity) >= 30_000 && usable(SPELL.deathAndDecay)) return SPELL.deathAndDecay;
    if (usable(SPELL.runeTap)) return SPELL.runeTap;
    if (s.segment === "tank" && usable(SPELL.vampiricBlood)) return SPELL.vampiricBlood;
    if (s.segment === "tank" && usable(SPELL.iceboundFortitude)) return SPELL.iceboundFortitude;
    if (usable(SPELL.bloodTap)) return SPELL.bloodTap;
    const noRune = !s.payable(SPELL.icyTouch) && !s.payable(SPELL.plagueStrike) && !s.payable(SPELL.heartStrike);
    if (noRune && usable(SPELL.empowerRuneWeapon)) return SPELL.empowerRuneWeapon;
    if (usable(SPELL.hornOfWinter)) return SPELL.hornOfWinter;
    if (usable(SPELL.deathStrike)) return SPELL.deathStrike;
  }
  const blood = s.bloodSpends % 6 === 5 && usable(SPELL.bloodBoil) ? SPELL.bloodBoil
    : s.bloodSpends % 3 === 2 && usable(SPELL.bloodStrike) ? SPELL.bloodStrike
    : usable(SPELL.heartStrike) ? SPELL.heartStrike : undefined;
  if (blood !== undefined) return blood;
  if (s.segment === "wotn") {
    if (usable(SPELL.icyTouch)) return SPELL.icyTouch;
    if (usable(SPELL.plagueStrike)) return SPELL.plagueStrike;
  }
  return undefined;
}

/** Whether a spell spends a blood rune by its cost (the program's count for Blood Strike and Blood Boil). */
export const spendsBlood = (spell: number): boolean => spell === SPELL.heartStrike || spell === SPELL.bloodStrike || spell === SPELL.bloodBoil;

// ------------------------------------------------------------------ the fixture

export interface DkPacket { seq: number; at: number; serverAt: number; opcode: string; d: unknown; run?: number }
/** A segment of the capture: from/to on the server's clock (stampClocks, from the page times fromAt/toAt of its run). */
export interface DkSegment {
  kind: SegmentKind; from: number; to: number; health?: { start: number; end: number; max: number };
  run: number; fromAt: number; toAt: number;
}
export interface DkFixture {
  source: string; taken: string; commits: { azerothcore: string; playerbots: string };
  config: { runicIncome: number; runicLoss: number; mapUpdateInterval: number; minWorldUpdateTime: number };
  player: string; units: { entry: number; guid: string }[]; distance: number; buffs: number[]; names: Record<number, string>;
  clock: { offset: number; jitter: number };
  /**
   * One clock per page session (`run`): the page's performance.now() starts again at a reload, so a capture resumed after
   * one has another offset. `clock` is the first run's offset and the largest jitter.
   */
  clocks: { run: number; offset: number; jitter: number; driftPerHour: number }[];
  segments: DkSegment[]; refusals: { serverAt: number; spell: number; error: string }[];
  /** The server's packets the replay reads, decoded, GUIDs as 0x… strings, in the server's order (seq: one connection). */
  packets: DkPacket[];
  /** The collector's rows: the cross-check (every SWING_* row has its SMSG_ATTACKERSTATEUPDATE) and the UI's view. */
  rows: unknown[];
  counts: { swings: number; specials: number; npcSwings: number; npcSpells: number };
  /**
   * The sizes the capture was run for (`--specials`/`--swings`, or `--n` per NPC segment), what it holds (`n`) and why:
   * the owner's choice of 24 Nov 2026, statistics as a coarse check only (a wrong table, glancing missing, a rate off by a
   * factor); a capture stops once its exact parts are covered and keeps the n it has.
   */
  wanted?: { specials?: number; swings?: number; segments?: Partial<Record<SegmentKind, number>>; n?: Record<string, number>; choice: string; stopped?: string };
}
/** The owner's choice the fixtures record (DkFixture.wanted). */
export const SIZE_CHOICE = "owner: statistics as a coarse check only";

/** The packets the capture keeps. SMSG_RESYNC_RUNES and SMSG_ADD_RUNE_POWER have no caller in AzerothCore: one arriving is a finding. */
export const KEPT = [
  "SMSG_SPELL_START", "SMSG_SPELL_GO", "SMSG_SPELLNONMELEEDAMAGELOG", "SMSG_PERIODICAURALOG", "SMSG_SPELLLOGMISS", "SMSG_SPELLENERGIZELOG",
  "SMSG_SPELLHEALLOG", "SMSG_ATTACKERSTATEUPDATE", "SMSG_ATTACKSTART", "SMSG_ATTACKSTOP", "SMSG_AURA_UPDATE", "SMSG_AURA_UPDATE_ALL",
  "SMSG_POWER_UPDATE", "SMSG_CONVERT_RUNE", "SMSG_RESYNC_RUNES", "SMSG_ADD_RUNE_POWER", "SMSG_CAST_FAILED",
] as const;
const DECODERS: Record<(typeof KEPT)[number], (hex: string) => unknown> = {
  SMSG_SPELL_START: decodeSpellStart, SMSG_SPELL_GO: decodeSpellGo, SMSG_SPELLNONMELEEDAMAGELOG: decodeSpellNonMeleeDamageLog,
  SMSG_PERIODICAURALOG: decodePeriodicAuraLog, SMSG_SPELLLOGMISS: decodeSpellLogMiss, SMSG_SPELLENERGIZELOG: decodeSpellEnergizeLog,
  SMSG_SPELLHEALLOG: decodeSpellHealLog, SMSG_ATTACKERSTATEUPDATE: decodeAttackerStateUpdate, SMSG_ATTACKSTART: decodeAttackStart,
  SMSG_ATTACKSTOP: decodeAttackStop, SMSG_AURA_UPDATE: decodeAuraUpdate, SMSG_AURA_UPDATE_ALL: decodeAuraUpdate,
  SMSG_POWER_UPDATE: decodePowerUpdate, SMSG_CONVERT_RUNE: decodeConvertRune, SMSG_RESYNC_RUNES: decodeResyncRunes,
  SMSG_ADD_RUNE_POWER: decodeAddRunePower, SMSG_CAST_FAILED: decodeCastFailed,
};
/** A GUID as the fixture stores it: 0x and 16 hex digits. */
export const guidText = (guid: bigint): string => `0x${guid.toString(16).padStart(16, "0")}`;
/** A decoded packet with its GUIDs as text (JSON has no bigint). */
export function jsonable(value: unknown): unknown {
  if (typeof value === "bigint") return guidText(value);
  if (Array.isArray(value)) return value.map(jsonable);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, jsonable(v)]));
  return value;
}
/** The GUIDs a decoded packet names (its unit, caster, target, attacker, victim), to keep only the player's and the units'. */
function guidsOf(d: unknown): bigint[] {
  if (!d || typeof d !== "object") return [];
  return ["unit", "caster", "target", "attacker", "victim"].map((k) => (d as Record<string, unknown>)[k]).filter((v): v is bigint => typeof v === "bigint");
}
/**
 * One logged packet decoded, or undefined when it names neither the player nor a unit of the capture. The rune packets and
 * SMSG_CAST_FAILED name nobody: they go only to the player (SendDirectMessage, P l.13797, S l.4839), so they are kept.
 */
export function decodeKept(p: TimedPacket, mine: ReadonlySet<bigint>): { seq: number; at: number; opcode: string; d: unknown } | undefined {
  const decode = DECODERS[p.opcode as (typeof KEPT)[number]];
  if (!decode) return undefined;
  const d = decode(p.hex);
  const guids = guidsOf(d);
  if (guids.length > 0 && !guids.some((g) => mine.has(g))) return undefined;
  return { seq: p.seq, at: p.at, opcode: p.opcode, d };
}

/** The fixture's clocks from its packets (the player's goes), one per run, and every packet's serverAt from its run's. */
export function stampClocks(fixture: DkFixture): void {
  const clocks = new Map<number, ServerClock>();
  for (const p of fixture.packets) {
    const d = p.d as { caster?: string; time?: number };
    if (p.opcode !== "SMSG_SPELL_GO" || d.caster !== fixture.player || typeof d.time !== "number") continue;
    const run = p.run ?? 0;
    if (!clocks.has(run)) clocks.set(run, new ServerClock());
    clocks.get(run)!.go(p.at, d.time);
  }
  fixture.clocks = [...clocks].sort(([a], [b]) => a - b).map(([run, c]) => ({ run, offset: c.offset, jitter: c.jitter, driftPerHour: Math.round(c.driftPerHour) }));
  for (const p of fixture.packets) {
    const c = clocks.get(p.run ?? 0);
    if (!c) throw new Error(`run ${p.run ?? 0} has no SMSG_SPELL_GO of the player: no clock for its packets`);
    p.serverAt = c.serverAt(p.at);
  }
  for (const s of fixture.segments) {
    const c = clocks.get(s.run);
    if (!c) throw new Error(`segment ${s.kind} of run ${s.run} has no clock`);
    s.from = c.serverAt(s.fromAt);
    s.to = c.serverAt(s.toAt);
  }
  fixture.clock = { offset: fixture.clocks[0]?.offset ?? 0, jitter: Math.max(0, ...fixture.clocks.map((c) => c.jitter)) };
}

// ------------------------------------------------------------------ the live parts

/** Lua: the units of this setup (`ParityDk.units`, GUIDs as hex without 0x, as agent.ts names them). */
const UNITS = "return ParityDk and ParityDk.units and table.concat(ParityDk.units, ' ')";
function setupUnits(): string[] {
  const units = String(lua(UNITS)[0] ?? "").split(" ").filter(Boolean);
  if (units.length === 0) throw new Error("no unit of this setup is known (was the page reloaded?): run setup again");
  return units;
}
const drain = (): Row[] => parseRows(String(lua(DRAIN)[0] ?? ""));
const names = (): Record<number, string> => {
  const ids = [...DK_KIT];
  const values = lua(`return ${ids.map((id) => `(GetSpellInfo(${id}))`).join(", ")}`);
  return Object.fromEntries(ids.map((id, i) => [id, String(values[i])]));
};
/** The buffs the setup applies, in its order: the spec's self buff (Frost Presence) and the raid buffs (Horn of Winter out if Valdris casts it). */
const BUFFS = [...specOf("deathknight", "tank").self, ...RAID_BUFFS].filter((id) => !(DK_KIT.has(SPELL.hornOfWinter) && id === SPELL.hornOfWinter));
const objects = () => (agent(["objects", "--limit", "500"]) as { objects: { guid: string; entry?: number; distance?: number }[] }).objects;
const position = () => {
  const p = (agent(["state"]) as { player?: { position?: { map: number; x: number; y: number; z: number; facing: number } } }).player?.position;
  if (!p) throw new Error("no player position in agent state");
  return p;
};
/**
 * `.go xyz x y z [map o]` (cs_go.cpp l.432–491): with three values it keeps the orientation (l.483); with the map and an
 * orientation the server turns the player itself. That is how Valdris faces the dummies: `camera --face` (a right-button
 * press, src/browser/main.ts l.799) did not turn him in Task 7's probe, and the server refused the swings (SMSG_ATTACKSWING_BADFACING)
 * and Blood Strike (SPELL_FAILED_UNIT_NOT_INFRONT).
 */
const goXyz = (p: { x: number; y: number; z: number }, facing?: { map: number; o: number }) =>
  say([`.go xyz ${p.x.toFixed(3)} ${p.y.toFixed(3)} ${p.z.toFixed(3)}${facing ? ` ${facing.map} ${facing.o.toFixed(4)}` : ""}`]);
async function target(guid: string): Promise<void> {
  // Up to five clicks: the NPC moves while it fights, and a click can miss it (Task 9's tank and wotn runs stopped so).
  for (let i = 0; i < 5; i++) {
    agent(["camera", "--at", guid, "--face"]);
    await sleep(300);
    agent(["click-unit", guid]);
    await sleep(300);
    if (guidOf("target") === BigInt(`0x${guid}`)) return;
    await sleep(500);
  }
  throw new Error(`the unit 0x${guid} is not targeted`);
}
/** `.npc add temp` (cs_npc.cpp l.1309–1318): a TempSummon at the player's spot and facing, never saved. Its GUID (hex). */
async function spawn(entry: number): Promise<string> {
  const before = new Set(objects().filter((o) => o.entry === entry).map((o) => o.guid));
  say([`.npc add temp ${entry}`]);
  await sleep(2000);
  const fresh = objects().filter((o) => o.entry === entry && !before.has(o.guid));
  if (fresh.length !== 1) throw new Error(`expected one new ${entry} after .npc add temp, saw ${fresh.length}`);
  return fresh[0]!.guid;
}

async function setup(kind: string | undefined): Promise<void> {
  if (kind !== "dummy" && kind !== "npc") throw new Error("usage: node tools/parity-dk.ts setup dummy|npc");
  lua(collectorFor(GCD_SPELL));
  lua("ClearTarget()");
  await sleep(500);
  const player = playerGuid();
  const selected = guidOf("target");
  if (selected !== undefined && selected !== player) throw new Error(`a unit 0x${selected.toString(16)} is still selected: .aura and .learn would act on it`);
  // God mode rewrites every damage log on the player and stops Will of the Necropolis (the plan's header): never on.
  say([".cheat god off"]);
  // `.learn` (PlayerCommand.cpp l.24–46) on the selection, here the player: each kit spell Valdris does not know.
  const unknown = [...DK_KIT].filter((id) => lua(`return IsSpellKnown(${id})`)[0] !== 1);
  if (unknown.length > 0) { say(unknown.map((id) => `.learn ${id}`)); await sleep(2000); }
  const gaps = kitGaps(String(lua(kitCheckFor([...DK_KIT]))[0] ?? ""));
  if (gaps.length > 0) throw new Error(`the kit cannot be cast:\n${gaps.join("\n")}`);
  say(BUFFS.map((id) => `.aura ${id}`));
  await sleep(1500);
  const p = position();
  const units: string[] = [];
  if (kind === "dummy") {
    // Both dummies face Valdris's facing; he then stands DISTANCE yd ahead of their midpoint, in front of both (a creature
    // parries and blocks only from the front, melee.ts hasInArc).
    const right = { x: Math.sin(p.facing), y: -Math.cos(p.facing) };
    units.push(await spawn(DUMMY_ENTRY));
    goXyz({ x: p.x + SIDE * right.x, y: p.y + SIDE * right.y, z: p.z });
    await sleep(2500);
    units.push(await spawn(DUMMY_ENTRY));
    const mid = { x: p.x + SIDE / 2 * right.x, y: p.y + SIDE / 2 * right.y };
    // Valdris turns to face them: their facing plus a half turn.
    goXyz({ x: mid.x + DISTANCE * Math.cos(p.facing), y: mid.y + DISTANCE * Math.sin(p.facing), z: p.z }, { map: p.map, o: (p.facing + Math.PI) % (2 * Math.PI) });
    await sleep(2500);
    // The second dummy as the focus (its diseases for Pestilence), the first as the target.
    await target(units[1]!);
    lua("FocusUnit('target')");
    await sleep(300);
    if (guidOf("focus") !== BigInt(`0x${units[1]}`)) throw new Error("the second dummy did not become the focus");
  } else {
    units.push(await spawn(NPC_ENTRY));
    goXyz(behind(p, NPC_DISTANCE));
    await sleep(2500);
  }
  await target(units[0]!);
  lua(`ParityDk = ParityDk or {} ParityDk.units = { ${units.map((u) => `"${u}"`).join(", ")} } ParityDk.kind = "${kind}"`);
  const seen = objects().filter((o) => units.includes(o.guid)).map((o) => ({ guid: o.guid, distance: o.distance }));
  console.log(JSON.stringify({ kind, target: lua("return UnitName('target'), UnitLevel('target')"), units: seen, names: names() }));
}

/** Reads the packet log since the last read: decoded (kept ones), with the receive time. */
class Capture {
  readonly player: bigint;
  readonly mine: Set<bigint>;
  readonly clock = new ServerClock();
  readonly runes = new RuneTracker();
  readonly packets: DkPacket[] = [];
  readonly refusals: { at: number; spell: number; error: string }[] = [];
  lastSeq = 0;
  run: number;
  constructor(player: bigint, units: string[], run: number) {
    this.player = player;
    this.mine = new Set([player, ...units.map((u) => BigInt(`0x${u}`))]);
    this.run = run;
  }
  read(): DkPacket[] {
    const fresh: DkPacket[] = [];
    for (const p of timedPacketsOf(KEPT)) {
      if (p.seq <= this.lastSeq) throw new Error(`packet #${p.seq} after #${this.lastSeq}: the page's log restarted (a reload) during the capture`);
      this.lastSeq = p.seq;
      const kept = decodeKept(p, this.mine);
      if (!kept) continue;
      const d = kept.d as Record<string, unknown>;
      if (p.opcode === "SMSG_SPELL_GO" && d["caster"] === this.player) {
        this.clock.go(p.at, d["time"] as number);
        if (d["runes"]) this.runes.go(this.clock.serverAt(p.at), d["runes"] as RuneList);
      }
      if (p.opcode === "SMSG_CONVERT_RUNE") this.runes.convert(d["index"] as number, d["type"] as number);
      if (p.opcode === "SMSG_CAST_FAILED") this.refusals.push({ at: p.at, spell: d["spell"] as number, error: `SpellCastResult ${d["result"] as number}` });
      fresh.push({ ...kept, d: jsonable(kept.d), serverAt: 0, run: this.run });
    }
    this.packets.push(...fresh);
    return fresh;
  }
  /** The server's time now by the running clock (the page's GetTime), or undefined before the first go. */
  serverNow(pageNowMs: number): number | undefined { return this.clock.known ? this.clock.serverAt(pageNowMs) : undefined; }
}

/** What the program reads from the page in one call. */
const STATE_CODE = (units: string[]) => `local P = ParitySpells
  local function cd(id) local s, d = GetSpellCooldown(id) return (not d) or d == 0 or d <= 1.5 or s + d <= GetTime() end
  return GetTime(), P.has('target', ${AURA.frostFever}, true), P.has('target', ${AURA.bloodPlague}, true),
    ${units.length > 1 ? `P.has('focus', ${AURA.frostFever}, true), P.has('focus', ${AURA.bloodPlague}, true)` : "false, false"},
    P.has('player', ${AURA.runeStrikeWindow}), UnitHealth('player'), UnitHealthMax('player'), UnitPower('player', 6),
    ${[...DK_KIT].map((id) => `cd(${id})`).join(", ")}`;

interface Run { capture: Capture; units: string[]; segment: SegmentKind; bloodSpends: number; lastDecay?: number; graceStep: number; interrupt?: boolean }

/** One decision of the program, its waits and its cast. Returns the spell that went off, undefined when none did. */
async function stepProgram(r: Run): Promise<number | undefined> {
  const c = r.capture;
  c.read();
  const values = lua(STATE_CODE(r.units));
  const [now, ff, bp, ff2, bp2, window, health, healthMax, power] = values as [number, boolean, boolean, boolean, boolean, boolean, number, number, number];
  const ready = new Map([...DK_KIT].map((id, i) => [id, values[9 + i] === true]));
  const pageNow = now * 1000;
  const at = c.serverNow(pageNow) ?? 0;
  const payable = (id: number) => (c.clock.known ? c.runes.payable(id, at) : true) && power * 10 >= runicCostOf(id);
  const state: DkState = {
    at, diseases: { frostFever: ff, bloodPlague: bp }, payable, cooldownReady: (id) => ready.get(id) ?? false, kit: DK_KIT,
    runeStrikeWindow: window, segment: r.segment, bloodSpends: r.bloodSpends, healthPct: health / healthMax * 100,
    ...(r.units.length > 1 ? { secondDiseases: { frostFever: ff2, bloodPlague: bp2 } } : {}),
    ...(r.interrupt ? { interrupt: true } : {}), ...(r.lastDecay !== undefined ? { lastDecay: r.lastDecay } : {}),
  };
  const spell = nextDk(state);
  if (spell === undefined) {
    // Nothing to do: wait for the next rune plus the grace plan's next delay (or a little).
    const next = c.clock.known ? Math.min(...[0, 1, 2, 3, 4, 5].map((i) => c.runes.readyAt(i)).filter((t) => t > at)) : Infinity;
    const wait = Number.isFinite(next) ? next - at + GRACE_DELAYS[r.graceStep % GRACE_DELAYS.length]! + MARGIN : 100;
    await sleep(Math.min(Math.max(wait, 50), 3000));
    return undefined;
  }
  if (runeCostOf(spell) && c.clock.known) {
    // The grace plan: spend a rune that came off its cooldown GRACE_DELAYS[k] (+ MARGIN) after it did.
    const due = c.runes.paidReadyAt(spell, at) + GRACE_DELAYS[r.graceStep % GRACE_DELAYS.length]! + MARGIN;
    if (due > at) await sleep(due - at);
    r.graceStep++;
  }
  if (spell === SPELL.deathAndDecay) {
    // A steeper camera first: at the default pitch (0.3) the ray through the dummy's middle met the floor about 35 yd
    // behind it, out of the spell's 30 yd range (SPELL_FAILED_OUT_OF_RANGE, Task 8's first run); at 0.9 and 10 yd it
    // meets it about 4.6 yd behind the first dummy, both dummies inside the 10 yd radius.
    agent(["camera", "--pitch", "0.9", "--distance", "10", "--at", r.units[0]!]);
    await sleep(200);
    // Each attempt counts as the last one: a refused Death and Decay would otherwise be tried again at once, ahead of
    // every lower slot of the program, and stall it (Task 8's first run: 73 refusals in a row).
    r.lastDecay = at;
  }
  lua(`ParitySpells.errors = {} CastSpellByID(${spell})`);
  if (spell === SPELL.deathAndDecay) {
    await sleep(200);
    agent(["click-unit", r.units[0]!]); // the ground point under the first unit (the header)
  }
  const gcd = (recordOf(spell)?.cast?.gcd ?? 0) > 0;
  if (gcd) waitFor(freeCode(GCD_SPELL), 15_000);
  // Rune Strike goes off at the next main-hand swing: wait for its go up to a swing's time.
  const deadline = Date.now() + (spell === SPELL.runeStrike ? 4000 : 600);
  let went = false;
  while (!went && Date.now() < deadline) {
    went = c.read().some((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string; spell: number }).caster === guidText(c.player) && (p.d as { spell: number }).spell === spell);
    if (!went) await sleep(100);
  }
  if (!went) {
    // A refusal: SMSG_CAST_FAILED (Capture.read stores it), or neither a go nor a refusal (stored here with the UI's errors).
    const errors = String(lua(DRAIN_ERRORS)[0] ?? "").split("\n").filter(Boolean);
    if (!c.refusals.some((x) => x.spell === spell && x.at >= pageNow)) c.refusals.push({ at: pageNow, spell, error: `no SMSG_SPELL_GO and no SMSG_CAST_FAILED; UI errors: ${errors.join("; ") || "none"}` });
    await sleep(100);
    return undefined;
  }
  if (spendsBlood(spell)) r.bloodSpends++;
  return spell;
}

/** The counts the fixture keeps, from its packets. */
function countOf(f: DkFixture, npcGuids: string[]): DkFixture["counts"] {
  const swings = (attacker: string, victim?: string) => f.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE"
    && (p.d as { attacker: string }).attacker === attacker && (!victim || (p.d as { target: string }).target === victim)).length;
  return {
    swings: swings(f.player),
    specials: f.packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { caster: string }).caster === f.player && DK_KIT.has((p.d as { spell: number }).spell)).length,
    npcSwings: npcGuids.reduce((n, g) => n + swings(g, f.player), 0),
    npcSpells: f.packets.filter((p) => p.opcode === "SMSG_SPELL_GO" && npcGuids.includes((p.d as { caster: string }).caster) && REFERENCE_SPELLS.includes((p.d as { spell: number }).spell)).length,
  };
}

function commits(): DkFixture["commits"] {
  const head = (dir: string) => execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  return { azerothcore: head(".pb-build"), playerbots: head(".pb-build/modules/mod-playerbots") };
}

/** The worldserver's values the engine assumes, each read by its key only (never the file). */
const CONFIG_KEYS = { runicIncome: "Rate.RunicPower.Income", runicLoss: "Rate.RunicPower.Loss", mapUpdateInterval: "MapUpdateInterval", minWorldUpdateTime: "MinWorldUpdateTime", spellQueue: "SpellQueue.Enabled", spellQueueWindow: "SpellQueue.Window" } as const;
const CONTAINER = "wotlk-browser-ac-worldserver";
const DIST = ".pb-build/src/server/apps/worldserver/worldserver.conf.dist";
function readConfig(): Record<keyof typeof CONFIG_KEYS, { value: number; from: string }> {
  const sh = (cmd: string) => { try { return execFileSync("docker", ["exec", CONTAINER, "sh", "-c", cmd], { encoding: "utf8" }); } catch { return ""; } };
  const dir = ["/azerothcore/env/dist/etc", "/azerothcore/etc"].find((d) => sh(`test -f ${d}/worldserver.conf && echo yes`).trim() === "yes");
  if (!dir) throw new Error(`no worldserver.conf in ${CONTAINER} under /azerothcore/env/dist/etc or /azerothcore/etc: find the mount with docker inspect`);
  const value = (line: string) => Number(line.split("=")[1]!.trim().replace(/^"|"$/g, ""));
  const out = {} as Record<keyof typeof CONFIG_KEYS, { value: number; from: string }>;
  for (const [name, key] of Object.entries(CONFIG_KEYS) as [keyof typeof CONFIG_KEYS, string][]) {
    const pattern = `^${key.replace(/\./g, "\\.")} *=`;
    // AzerothCore's environment override (AC_ + the key in capitals, dots as underscores) wins over the file.
    const env = `AC_${key.replace(/\./g, "_").toUpperCase()}`;
    const fromEnv = sh(`printenv ${env}`).trim();
    if (fromEnv) { out[name] = { value: Number(fromEnv), from: env }; continue; }
    const line = sh(`grep -E '${pattern}' ${dir}/worldserver.conf`).trim().split("\n")[0] ?? "";
    if (line) { out[name] = { value: value(line), from: `${dir}/worldserver.conf` }; continue; }
    const dist = readFileSync(DIST, "utf8").split("\n").find((l) => new RegExp(pattern).test(l));
    if (!dist) throw new Error(`${key} is neither in the worldserver's config nor in ${DIST}`);
    out[name] = { value: value(dist), from: `${DIST} (default)` };
  }
  return out;
}

async function probe(): Promise<void> {
  lua(collectorFor(GCD_SPELL));
  const player = playerGuid();
  const units = setupUnits();
  markPackets();
  drain();
  const c = new Capture(player, units, 0);
  lua("StartAttack('target')");
  try {
    const swings = () => c.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === guidText(player));
    const until = Date.now() + 20_000;
    while (swings().length < 3 && Date.now() < until) { await sleep(1000); c.read(); }
    waitFor(freeCode(GCD_SPELL), 15_000);
    lua(`ParitySpells.errors = {} CastSpellByID(${SPELL.bloodStrike})`);
    await sleep(2000);
    c.read();
    const rows = drain().filter((row) => row.kind === "log" && row.event.startsWith("SWING_") && row.source.toLowerCase() === guidText(player));
    const go = c.packets.find((p) => p.opcode === "SMSG_SPELL_GO" && (p.d as { spell: number }).spell === SPELL.bloodStrike);
    console.log(JSON.stringify({
      swings: swings().map((p) => p.d), go: go?.d, runicPower: c.packets.filter((p) => p.opcode === "SMSG_POWER_UPDATE" && (p.d as { power: number }).power === 6).map((p) => p.d),
      clock: c.clock.known ? { offset: c.clock.offset, jitter: c.clock.jitter } : null, swingRows: rows.length, swingsDecoded: swings().length,
      errors: String(lua(DRAIN_ERRORS)[0] ?? ""),
    }, null, 1));
  } finally {
    lua("StopAttack()");
  }
}

function loadFixture(file: string, kind: "dummy" | "npc", player: bigint, units: string[]): DkFixture {
  if (existsSync(file)) {
    const f = JSON.parse(readFileSync(file, "utf8")) as DkFixture;
    if (f.player !== guidText(player)) throw new Error(`${file} is ${f.player}'s capture, not ${guidText(player)}'s`);
    return f;
  }
  const config = readConfig();
  return {
    source: `AzerothCore reference server via the reference client (tools/parity-dk.ts ${kind})`, taken: new Date().toISOString(), commits: commits(),
    config: { runicIncome: config.runicIncome.value, runicLoss: config.runicLoss.value, mapUpdateInterval: config.mapUpdateInterval.value, minWorldUpdateTime: config.minWorldUpdateTime.value },
    player: guidText(player), units: units.map((u) => ({ entry: kind === "dummy" ? DUMMY_ENTRY : NPC_ENTRY, guid: guidText(BigInt(`0x${u}`)) })),
    distance: DISTANCE, buffs: [], names: names(), clock: { offset: 0, jitter: 0 }, clocks: [], segments: [], refusals: [], packets: [], rows: [],
    counts: { swings: 0, specials: 0, npcSwings: 0, npcSpells: 0 },
  };
}

/** The fixture written with what the capture holds so far (resumable: a rerun appends a new run). */
function save(file: string, f: DkFixture, c: Capture, npcGuids: string[]): void {
  f.packets.push(...c.packets.splice(0));
  for (const x of c.refusals.splice(0)) f.refusals.push({ serverAt: c.clock.known ? c.clock.serverAt(x.at) : NaN, spell: x.spell, error: x.error });
  f.rows.push(...drain());
  stampClocks(f);
  f.counts = countOf(f, npcGuids);
  writeFileSync(file, `${JSON.stringify(f)}\n`);
}

/** The page's clock now (ms, GetTime is performance.now() / 1000, src/ui/LuaEnvironment.ts l.141–149). */
const pageNow = (): number => Number(lua("return GetTime()")[0]) * 1000;
/** A segment between two page times; stampClocks puts it on the server's clock. */
const segmentOf = (kind: SegmentKind, run: number, fromAt: number, toAt: number): DkSegment => ({ kind, from: 0, to: 0, run, fromAt, toAt });

/** The run's start: a page session not seen in the fixture gets a new run number (its own clock). */
const nextRun = (f: DkFixture) => Math.max(-1, ...f.packets.map((p) => p.run ?? 0)) + 1;

async function dummy(): Promise<void> {
  const file = `${OUT}/valdris-dummy.json`;
  const specials = positive("specials", 1000), swingsWanted = positive("swings", 1000);
  lua(collectorFor(GCD_SPELL));
  const player = playerGuid();
  const units = setupUnits();
  const f = loadFixture(file, "dummy", player, units);
  f.wanted = { specials, swings: swingsWanted, choice: SIZE_CHOICE };
  const buffs = new Buffs(BUFFS, GCD_SPELL, units[0]!);
  try {
    await buffs.keep();
    f.buffs = buffs.held!;
    markPackets();
    drain();
    const c = new Capture(player, units, nextRun(f));
    const r: Run = { capture: c, units, segment: "dummy", bloodSpends: 0, graceStep: 0 };
    let casts = 0;
    while (f.counts.specials < specials || f.counts.swings < swingsWanted) {
      // combat: about 8 minutes of the program.
      lua("StartAttack('target')");
      const from = pageNow();
      const end = Date.now() + 8 * 60_000;
      r.segment = "dummy";
      while (Date.now() < end) {
        const before = buffs.refreshes.length;
        await buffs.keep();
        if (buffs.refreshes.length !== before) lua("StartAttack('target')"); // keep() clears and resets the target
        if (await stepProgram(r) !== undefined && ++casts % 50 === 0) {
          save(file, f, c, []);
          console.log(f.counts);
          if (f.counts.specials >= specials && f.counts.swings >= swingsWanted) break;
        }
      }
      const mid = pageNow();
      f.segments.push(segmentOf("dummy", c.run, from, mid));
      // decay: out of combat until the runic power is 0 (2 s ticks of 30 out of combat, P l.1951–1957).
      lua("StopAttack()");
      say([".combatstop"]);
      waitFor("UnitPower('player', 6) == 0", 180_000);
      await sleep(2500);
      c.read();
      f.segments.push(segmentOf("decay", c.run, mid, pageNow()));
      save(file, f, c, []);
      console.log(f.counts);
    }
  } finally {
    lua("StopAttack()");
    say([".cheat god off"]);
  }
}

async function npc(): Promise<void> {
  const file = `${OUT}/valdris-npc.json`;
  const segment = flag("segment");
  if (segment !== "tank" && segment !== "wotn" && segment !== "deflect") throw new Error("usage: node tools/parity-dk.ts npc --segment tank|wotn|deflect [--n n]");
  const n = positive("n", segment === "tank" ? 1000 : segment === "wotn" ? 80 : 300);
  lua(collectorFor(GCD_SPELL));
  const player = playerGuid();
  const units = setupUnits();
  const npcGuid = guidText(BigInt(`0x${units[0]}`));
  const f = loadFixture(file, "npc", player, units);
  f.wanted = { ...f.wanted, segments: { ...f.wanted?.segments, [segment]: n }, choice: SIZE_CHOICE };
  const buffs = new Buffs(BUFFS, GCD_SPELL, units[0]!);
  const health = () => lua("return UnitHealth('player'), UnitHealthMax('player')") as [number, number];
  try {
    await buffs.keep();
    f.buffs = buffs.held!;
    markPackets();
    drain();
    const c = new Capture(player, units, nextRun(f));
    const r: Run = { capture: c, units, segment, bloodSpends: 0, graceStep: 0 };
    const npcHits = () => c.packets.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && (p.d as { attacker: string }).attacker === npcGuid).length;
    let done = 0, casts = 0;
    const keep = async () => {
      const before = buffs.refreshes.length;
      try {
        await buffs.keep();
      } catch (error) {
        // The NPC moves while it fights (it turns and steps to its victim), and the click after the buffs can miss it
        // (Task 9's first tank run stopped so); click it again a few times before giving up.
        if (!String(error).includes("is not targeted again")) throw error;
        for (let i = 0; ; i++) {
          try { await target(units[0]!); break; } catch (again) { if (i >= 4) throw again; await sleep(500); }
        }
      }
      if (buffs.refreshes.length !== before) lua("StartAttack('target')");
    };
    const check = () => {
      const [h] = health();
      if (h <= 0) throw new Error("Valdris died: the NPC's damage is above what the kit heals (Task 9 Step 6)");
    };
    if (segment === "tank") {
      lua("StartAttack('target')");
      const from = pageNow();
      while (done < n) {
        await keep();
        const hits = npcHits();
        if (await stepProgram(r) !== undefined && ++casts % 50 === 0) { save(file, f, c, [npcGuid]); console.log(f.counts); }
        done += npcHits() - hits;
        check();
      }
      f.segments.push(segmentOf("tank", c.run, from, pageNow()));
    } else if (segment === "wotn") {
      while (done < n) {
        // 1. heal to full with the kit (the tank program below 50 % puts the heals first).
        r.segment = "tank";
        lua("StartAttack('target')");
        for (let [h, max] = health(); h < max * 0.95; [h, max] = health()) { await keep(); await stepProgram(r); check(); }
        // 2. down to 40 % with .damage on himself (cs_misc.cpp l.3240–3270), then the NPC again.
        const [h, max] = health();
        lua("StopAttack() TargetUnit('player')");
        await sleep(300);
        say([`.damage ${Math.max(1, Math.round(h - max * 0.4))}`]);
        await sleep(1000);
        await target(units[0]!);
        lua("StartAttack('target')");
        const start = health()[0];
        const from = pageNow();
        r.segment = "wotn";
        // 3. no heals until 20 %: count the NPC's hits that leave him below 35 %.
        for (let [now] = health(); now > max * 0.2; [now] = health()) {
          const hits = npcHits();
          await stepProgram(r);
          const [after] = health();
          if (after < max * 0.35) done += npcHits() - hits;
          check();
        }
        f.segments.push({ ...segmentOf("wotn", c.run, from, pageNow()), health: { start, end: health()[0], max } });
        save(file, f, c, [npcGuid]);
        console.log(done, "of", n, "hits below 35 %");
      }
    } else {
      // deflect: `.cast target <spell>` every 4 s (cs_cast.cpp l.187–216, the selected NPC casts at its victim); every fifth
      // cast is interrupted with Mind Freeze when the kit has it, and does not count.
      const spell = REFERENCE_SPELLS[0]!;
      lua("StartAttack('target')");
      const from = pageNow();
      let cast = 0;
      while (done < n) {
        await keep();
        const interrupt = DK_KIT.has(SPELL.mindFreeze) && ++cast % 5 === 0;
        say([`.cast target ${spell}`]);
        const until = Date.now() + 4000;
        r.interrupt = interrupt;
        while (Date.now() < until) {
          if (await stepProgram(r) === SPELL.mindFreeze) r.interrupt = false;
          check();
        }
        r.interrupt = false;
        const hit = (p: DkPacket) => p.opcode === "SMSG_SPELLNONMELEEDAMAGELOG" && (p.d as { caster: string; spell: number }).caster === npcGuid && (p.d as { spell: number }).spell === spell;
        done = f.packets.filter(hit).length + c.packets.filter(hit).length;
        if (++casts % 12 === 0) { save(file, f, c, [npcGuid]); console.log(done, "of", n, "spells"); }
      }
      f.segments.push(segmentOf("deflect", c.run, from, pageNow()));
    }
    save(file, f, c, [npcGuid]);
    console.log(f.counts);
  } finally {
    lua("StopAttack()");
    say([".cheat god off"]);
  }
}

async function done(): Promise<void> {
  // .npc delete on each unit of this setup (a temp summon: DeleteFromDB returns at once, Creature.cpp l.1853–1857, and the
  // unit leaves the world), as S1b2's done.
  const units = setupUnits();
  lua("StopAttack()");
  for (const u of units) {
    await target(u);
    say([".npc delete"]);
    await sleep(500);
  }
  say([".cheat god off"]);
  lua("ParityDk.units = nil ClearFocus()");
}

async function config(): Promise<void> {
  console.log(JSON.stringify(readConfig(), null, 1));
}

const flag = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? undefined : process.argv[i + 1]; };
function positive(name: string, fallback: number): number {
  const value = Number(flag(name) ?? fallback);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`--${name} ${flag(name)} is not a positive whole number`);
  return value;
}

if (import.meta.main) {
  const [command, arg] = process.argv.slice(2);
  const commands: Record<string, () => Promise<void>> = { setup: () => setup(arg), probe, config, dummy, npc, done };
  const run = command ? commands[command] : undefined;
  if (!run) throw new Error("usage: node tools/parity-dk.ts setup|probe|config|dummy|npc|done");
  mkdirSync(OUT, { recursive: true });
  await run();
}
