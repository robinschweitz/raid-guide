// Calibrates the bosses' melee DamageModifier on Rising Gods from the uwu-logs fixtures (tools/uwu-fetch.ts), without
// guessing a tank's armour (the owner's choice, 12 Dec 2026):
//
//   node tools/uwu-calibrate.ts
//
// Deathbringer Saurfang's Blood Nova is physical (SchoolMask 1) and armour reduces it, as everything else a tank has
// against a physical hit (stance, presence, Blessing of Sanctuary, Inspiration): a Nova on a tank, against Spell.dbc's
// 7600–8400 (25-player 9500–10500) raised by his Blood Power, is that tank's share of a physical hit. The same tank with
// the same gear kills Lord Marrowgar and Lady Deathwhisper that evening (one report, one alias per player), so each of
// its swings taken, divided by its share, is the swing before mitigation, and that over the weapon's mean at modifier 1
// (creature.ts weaponBounds) is the modifier.
//
// Blood Power is rebuilt from the log (Blood Link's gains: GAINS, Rising Gods' heroic RISING_GODS.heroicGains; Mark of
// the Fallen Champion empties it). Its damage-done bonus is the power in percent (spell_deathbringer_blood_power_aura,
// boss_deathbringer_saurfang.cpp l.1788–1803: SPELL_AURA_MOD_DAMAGE_PERCENT_DONE = his energy). A fight whose rebuilt
// power is short of 94 at a Mark misses gains (a pet a beast hit is in no player's answer): there only the hits before
// the first beasts count. Hits during a tank's cooldown (COOLDOWNS) are left out, crits too, glancing and crushing
// blows; blocked, absorbed and resisted damage is added back.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { GAINS, RISING_GODS as SAURFANG_RG } from "../src/engine/bosses/saurfang/script.ts";
import { CULTIST, DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";

export type Row = [number, string, string, string, number, string];
/** A creature tools/uwu-fetch.ts asked for by its guid: its own swings, its own buffs and the attack-power debuffs on it. */
export interface Creature { id: string; name: string; events: Row[] }
/**
 * beastAuras (Saurfang's fights): the raid's attack-power debuffs (AP_DEBUFFS) on his Blood Beasts, applied, refreshed and removed,
 * each from its applier's own answer: [t, event, the player's alias, the beast as b01, b02 … (its guid in order of first appearance
 * in the fight), spell, fields]. The beasts' swings are in `events` (the victims' answers), without the beast's guid.
 */
export interface Fixture { source: { report: string; evening: string; boss: string; mode: string }; players: { id: string; cls: string }[]; creatures?: Creature[]; beastAuras?: Row[]; events: Row[] }

/** Every fixture under the directory, calibration-only ones (deathbringer-saurfang/calibration) included. */
export function loadFixtures(dir = "tests/fixtures/uwu"): Fixture[] {
  const out: Fixture[] = [];
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...loadFixtures(path));
    else if (name.endsWith(".json")) out.push(JSON.parse(readFileSync(path, "utf8")) as Fixture);
  }
  return out;
}

const NOVA = new Set([72380, 72438, 72439, 72440]), BOILING = new Set([72385, 72441, 72442, 72443]);
const LEECH = new Set([72409, 72447, 72448, 72449]), RUNE = 72410, MARK = 72293;
/** Scent of Blood 72769: a Blood Beast's heroic cast on the raid (its slow); its 72771 on the beast, +300 % physical damage done, 10 s. */
export const SCENT_OF_BLOOD = 72769;
/** Every spell bloodPower, tankShares and beastEstimates read (tools/uwu-fetch.ts --calibration keeps these). */
export const CALIBRATION_SPELLS = new Set([...NOVA, ...BOILING, ...LEECH, RUNE, MARK, SCENT_OF_BLOOD]);
/** Spell.dbc 72380/72438 (the heroic ids, 72439/72440, have the same): base points + 1 to base points + die sides, mean. */
const NOVA_MEAN = { 10: 8000, 25: 10000 };

/**
 * The cooldowns and taken-damage buffs a tank has now and then (Spell.dbc names): Shield Wall 871, Icebound Fortitude 48792,
 * Barkskin 22812, Divine Protection 498, Pain Suppression 33206, Hand of Sacrifice 6940, Divine Sacrifice 64205, Divine
 * Guardian 70940, Unbreakable Armor 51271, Bone Shield 49222, Blood Armor 70654, Enraged Defense 70725.
 */
export const COOLDOWNS = new Set([871, 48792, 22812, 498, 33206, 6940, 64205, 70940, 51271, 49222, 70654, 70725]);

/** The damage a hit carried before blocks, absorbs and resists; null for a crit, a glancing or crushing blow, a miss. */
export function rawHit(row: Row): number | null {
  const f = row[5].split(",");
  // A whole absorb (MISSED ABSORB) logs less than the hit at times (Blood Nova: 258 and 773 where a landed one is 2100 or more): left out.
  if (/_MISSED$/.test(row[1])) return null;
  if (f[7] === "1" || f[8] === "1" || f[9] === "1") return null;
  return [1, 4, 5, 6].reduce((sum, i) => sum + (Number(f[i]) || 0), 0);
}

/** One raid's evening: the report's hash (tools/uwu-fetch.ts), as two uploads can share the report's minute. */
const stamp = (f: Fixture): string => f.source.evening;
const size = (f: Fixture): 10 | 25 => (f.source.mode.startsWith("25") ? 25 : 10);

/** The players a creature swung at 20 times or more in this fight. */
export function tanks(f: Fixture): Set<string> {
  const n = new Map<string, number>();
  for (const e of f.events) if (e[0] >= 0 && /^SWING_/.test(e[1]) && !/^p\d\d$/.test(e[2])) n.set(e[3], (n.get(e[3]) ?? 0) + 1);
  return new Set([...n].filter(([, c]) => c >= 20).map(([id]) => id));
}

/** Whether a tank has one of COOLDOWNS at time t. */
function onCooldown(f: Fixture): (id: string, t: number) => boolean {
  const spans = new Map<string, [number, number][]>();
  const open = new Map<string, number>();
  for (const e of [...f.events].sort((a, b) => a[0] - b[0])) {
    if (!COOLDOWNS.has(e[4])) continue;
    const key = `${e[3]} ${e[4]}`;
    if (e[1] === "SPELL_AURA_APPLIED") open.set(key, e[0]);
    else if (e[1] === "SPELL_AURA_REMOVED") {
      const from = open.get(key) ?? -Infinity;
      open.delete(key);
      spans.set(e[3], [...(spans.get(e[3]) ?? []), [from, e[0]]]);
    }
  }
  for (const [key, from] of open) { const id = key.split(" ")[0]!; spans.set(id, [...(spans.get(id) ?? []), [from, Infinity]]); }
  return (id, t) => (spans.get(id) ?? []).some(([a, b]) => t >= a - 100 && t <= b + 100);
}

/**
 * Saurfang's Blood Power at each event, rebuilt (see the head); and whether the rebuild is whole (every Mark at 94 or more).
 * A Nova's k-th hit of one cast sees the gains of the hits before it (Blood Link procs per target).
 */
export function bloodPower(f: Fixture): { at: Map<Row, number>; whole: boolean; marks: number[] } {
  const g = f.source.mode.endsWith("H") ? SAURFANG_RG.heroicGains : GAINS;
  const at = new Map<Row, number>(), marks: number[] = [];
  let p = 0;
  for (const e of [...f.events].sort((a, b) => a[0] - b[0])) {
    if (e[0] < 0) continue;
    at.set(e, p);
    const [, ev, src, , spell, fields] = e;
    const absorbed = /_MISSED$/.test(ev) && fields.includes("ABSORB");
    if (spell === MARK && ev === "SPELL_AURA_APPLIED") { marks.push(p); p = 0; continue; }
    if (BOILING.has(spell) && (ev === "SPELL_PERIODIC_DAMAGE" || (ev === "SPELL_PERIODIC_MISSED" && absorbed))) p += g.boilingBlood;
    else if (NOVA.has(spell) && (ev === "SPELL_DAMAGE" || (ev === "SPELL_MISSED" && absorbed))) p += g.bloodNova;
    else if (spell === RUNE && ev === "SPELL_AURA_APPLIED") p += g.runeOfBlood;
    else if (LEECH.has(spell) && ev === "SPELL_DAMAGE") p += g.runeLeech;
    else if (ev === "SWING_DAMAGE" && /Blood Beast|Blutbestie/.test(src)) p += g.beast;
    p = Math.min(p, 100);
  }
  return { at, whole: marks.every((m) => m >= 94), marks };
}

/** Blood Power at time t: what bloodPower had before its first event after t (a creature's swing is not one of them). */
function atTime(at: Map<Row, number>): (t: number) => number {
  const points = [...at].map(([e, p]) => [e[0], p] as const).sort((a, b) => a[0] - b[0]);
  return (t) => points.find(([time]) => time > t)?.[1] ?? points.at(-1)?.[1] ?? 0;
}

/** Before the first Blood Beasts (40 s): the gains that a log can miss are all a beast's. */
const BEFORE_BEASTS = 40500;

/** Each tank's share of a physical hit, per evening: the median of its Blood Novas (count n). */
export function tankShares(fixtures: Fixture[]): Map<string, Map<string, { share: number; n: number; cls: string }>> {
  const samples = new Map<string, Map<string, { xs: number[]; cls: string }>>();
  for (const f of fixtures.filter((x) => x.source.boss === "deathbringer-saurfang")) {
    const { at, whole } = bloodPower(f), cd = onCooldown(f), tank = tanks(f);
    const cls = new Map(f.players.map((p) => [p.id, p.cls]));
    for (const e of f.events) {
      if (!NOVA.has(e[4]) || !tank.has(e[3]) || e[0] < 0 || (!whole && e[0] > BEFORE_BEASTS) || cd(e[3], e[0])) continue;
      const raw = rawHit(e);
      if (raw === null) continue;
      const night = samples.get(stamp(f)) ?? new Map();
      const s = night.get(e[3]) ?? { xs: [], cls: cls.get(e[3]) ?? "?" };
      s.xs.push(raw / (NOVA_MEAN[size(f)] * (1 + at.get(e)! / 100)));
      night.set(e[3], s);
      samples.set(stamp(f), night);
    }
  }
  const out = new Map<string, Map<string, { share: number; n: number; cls: string }>>();
  for (const [night, m] of samples) out.set(night, new Map([...m].map(([id, s]) => [id, { share: median(s.xs), n: s.xs.length, cls: s.cls }])));
  return out;
}

export const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
export const quantile = (xs: number[], q: number): number => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;

/** A weapon's mean roll at DamageModifier 1 (creature.ts weaponBounds: base to base × 1.5, plus attack power / 14). */
const unit = (base: number, attackPower: number, attackTime: number): number => (base * 1.25 + attackPower / 14) * attackTime / 1000;

/**
 * The raid's attack-power debuffs (SPELL_AURA_MOD_ATTACK_POWER 99) and what each takes off. Vindication 26017: Spell.dbc base
 * points −47 + 1 and −8.8 a level from SpellLevel 20 to MaxLevel 80 (SpellEffectInfo::CalcValue), −574 from a level-80
 * paladin, no talent changes it. Demoralizing Shout 47437, Demoralizing Roar 48560, Curse of Weakness 50511 and Demoralizing
 * Screech 55487 are raised by talents the logs do not show (null): a swing under one is left out.
 */
export const AP_DEBUFFS = new Map<number, number | null>([[26017, -574], [47437, null], [48560, null], [50511, null], [55487, null]]);
/**
 * A creature's own MOD_DAMAGE_PERCENT_DONE 79 buffs, all schools (misc 127), from Spell.dbc: Vampiric Might 70674 +25 % (base points
 * 24 + 1), Dark Transformation 70900 +100 % (99 + 1; the Deformed Fanatic keeps it, boss_lady_deathwhisper.cpp l.694–695). A swing
 * under one is divided by it, as the engine multiplies (deathwhisper/script.ts swingOf). Saurfang's Frenzy 72737 is melee haste and
 * size only (auras 138, 61): no damage.
 */
const DAMAGE_DONE = new Map([[70674, 25], [70900, 100]]);

/** The attackers calibrated: names as the logs and the entities page give them (enGB and deDE clients), their weapon. */
export const ATTACKERS: { boss: string; kind: string; names: string[]; base: number; attackPower: number; attackTime: number }[] = [
  // MARROWGAR's weapon (script.ts weaponRoll): damage_exp2 177.074, attack power 805, 1 s.
  { boss: "lord-marrowgar", kind: "Marrowgar", names: ["Lord Marrowgar", "Lord Mark'gar"], base: 177.074, attackPower: 805, attackTime: 1000 },
  // Saurfang's (script.ts l.335): the same class row, 1 s; his swings carry Blood Power.
  { boss: "deathbringer-saurfang", kind: "Saurfang", names: ["Deathbringer Saurfang", "Todesbringer Saurfang"], base: 177.074, attackPower: 805, attackTime: 1000 },
  // Festergut, Rotface and Putricide (his BaseAttackTime 1500; creature_classlevelstats level 83 class 1: the same damage and attack power; BaseAttackTime 0, so 2 s,
  // ObjectMgr.cpp l.1133). Festergut's swings carry Inhaled Blight (inhaledAt).
  { boss: "festergut", kind: "Festergut", names: ["Festergut", "Fauldarm"], base: 177.074, attackPower: 805, attackTime: 2000 },
  { boss: "rotface", kind: "Rotface", names: ["Rotface", "Modermiene"], base: 177.074, attackPower: 805, attackTime: 2000 },
  { boss: "professor-putricide", kind: "Putricide", names: ["Professor Putricide", "Professor Seuchenmord"], base: 177.074, attackPower: 805, attackTime: 1500 },
  // The Blood Princes: the same class row, 2 s; Keleseth casts (council/script.ts).
  { boss: "blood-prince-council", kind: "Valanar", names: ["Prince Valanar", "Prinz Valanar"], base: 177.074, attackPower: 805, attackTime: 2000 },
  { boss: "blood-prince-council", kind: "Taldaram", names: ["Prince Taldaram", "Prinz Taldaram"], base: 177.074, attackPower: 805, attackTime: 2000 },
  // Lana'thel: creature_classlevelstats level 83 class 2; BaseAttackTime 0 is 2 s.
  { boss: "blood-queen-lanathel", kind: "Lana'thel", names: ["Blood-Queen Lana'thel", "Blutkönigin Lana'thel"], base: 177.438, attackPower: 783, attackTime: 2000 },
  // Sindragosa: creature_classlevelstats level 83 class 1, BaseAttackTime 1500 (sindragosa/script.ts SINDRAGOSA).
  { boss: "sindragosa", kind: "Sindragosa", names: ["Sindragosa"], base: 177.074, attackPower: 805, attackTime: 1500 },
  { boss: "lady-deathwhisper", kind: "Deathwhisper", names: ["Lady Deathwhisper", "Lady Todeswisper"], ...DEATHWHISPER.weapon, attackTime: 2000 },
  { boss: "lady-deathwhisper", kind: "fanatic", names: ["Cult Fanatic", "Fanatischer Kultist"], ...CULTIST.fanatic!.weapon, attackTime: 2000 },
  { boss: "lady-deathwhisper", kind: "deformedFanatic", names: ["Deformed Fanatic", "Deformierter Fanatiker"], ...CULTIST.deformedFanatic!.weapon, attackTime: 2000 },
  { boss: "lady-deathwhisper", kind: "adherent", names: ["Cult Adherent", "Treuer Kultist"], ...CULTIST.adherent!.weapon, attackTime: 2000 },
];
/** The names tools/uwu-fetch.ts asks the entities page for, by boss. */
export const ATTACKER_NAMES: Record<string, string[]> = {};
for (const a of ATTACKERS) ATTACKER_NAMES[a.boss] = [...(ATTACKER_NAMES[a.boss] ?? []), ...a.names];

/**
 * A creature's state at each of its swings: the attack power its debuffs take off and the factor of its own damage buffs; null where
 * it is not known: a debuff whose amount is unknown, two at once, or an aura that comes or goes within 100 ms of the swing (the log's
 * order within a server tick is not the server's).
 */
function creatureState(c: Creature): (t: number) => { attackPowerOff: number; factor: number } | null {
  const open = new Map<string, number>(); // `${spell} ${caster}` → applied at
  const spans: { spell: number; from: number; to: number }[] = [];
  for (const e of c.events) {
    if (!/^SPELL_AURA_/.test(e[1]) || !(AP_DEBUFFS.has(e[4]) || DAMAGE_DONE.has(e[4]))) continue;
    const key = `${e[4]} ${e[2]}`;
    if (e[1] === "SPELL_AURA_REMOVED") { spans.push({ spell: e[4], from: open.get(key) ?? -Infinity, to: e[0] }); open.delete(key); }
    else if (!open.has(key)) open.set(key, e[0]);
  }
  for (const [key, from] of open) spans.push({ spell: Number(key.split(" ")[0]), from, to: Infinity });
  return (t) => {
    if (spans.some((s) => Math.abs(t - s.from) <= 100 || Math.abs(t - s.to) <= 100)) return null;
    const on = spans.filter((s) => t > s.from && t < s.to);
    const debuffs = new Set(on.filter((s) => AP_DEBUFFS.has(s.spell)).map((s) => s.spell));
    const off = debuffs.size === 0 ? 0 : debuffs.size === 1 ? AP_DEBUFFS.get([...debuffs][0]!)! : null;
    if (off === null) return null;
    const factor = [...new Set(on.map((s) => s.spell))].reduce((x, id) => x * (1 + (DAMAGE_DONE.get(id) ?? 0) / 100), 1);
    return { attackPowerOff: off, factor };
  };
}

/**
 * modifier: the median of the tanks' own medians (a tank's share is the calibration's error, the weapon's roll only the swings'
 * spread); low and high: the lowest and highest of them, with 6 tanks or more the one farthest from the modifier left out
 * [Fable, 13 Dec 2026, second rule].
 */
export interface Estimate {
  boss: string; kind: string; mode: string; modifier: number; low: number; high: number; swings: number; tanks: number;
  /** Each tank's: the evening and alias, class, Blood Nova share and its hits, its swings' median and count. */
  perTank: { who: string; cls: string; share: number; novas: number; modifier: number; swings: number }[];
}

/**
 * Each attacker's modifier by mode: per swing on a calibrated tank (outside its cooldowns), the swing before mitigation over
 * the weapon's mean at the attack power its debuffs leave; the median, and the tanks' medians' range. Saurfang's swings are
 * divided by his Blood Power. Only the creatures' own answers count (Fixture.creatures): a swing under Vampiric Might, or under
 * a debuff whose amount is unknown, is left out.
 */
export function calibrate(fixtures: Fixture[]): Estimate[] {
  const shares = tankShares(fixtures);
  const xs: Samples = new Map();
  for (const f of fixtures) {
    const night = shares.get(stamp(f));
    if (!night) continue;
    const cd = onCooldown(f);
    const power = f.source.boss === "deathbringer-saurfang" ? bloodPower(f) : null;
    const powerAt = power ? atTime(power.at) : null;
    const inhaled = f.source.boss === "festergut" ? inhaledAt(f) : null;
    // Putricide's third phase: Mutated Strength (71603, +50 %) comes with the first Mutated Plague (72451, 72463, 72671, 72672) and is not in the rows.
    const strong = f.source.boss === "professor-putricide" ? Math.min(...f.events.filter((e) => e[0] > 0 && MUTATED_PLAGUE.has(e[4])).map((e) => e[0]), Infinity) : Infinity;
    const states = new Map((f.creatures ?? []).map((c) => [c, creatureState(c)] as const));
    for (const c of f.creatures ?? []) for (const e of c.events) {
      if (e[0] < 0 || e[0] >= strong || e[4] !== 1 || !/^SWING_/.test(e[1])) continue;
      const a = ATTACKERS.find((x) => x.boss === f.source.boss && x.names.includes(e[2]));
      const tank = night.get(e[3]);
      if (!a || !tank || cd(e[3], e[0])) continue;
      if (power && !power.whole && e[0] > BEFORE_BEASTS) continue;
      const state = states.get(c)!(e[0]);
      if (!state) continue;
      const raw = rawHit(e);
      if (raw === null) continue;
      const bonus = powerAt ? 1 + powerAt(e[0]) / 100 : inhaled ? inhaled(e[0]) : 1;
      if (bonus === null) continue;
      const key = `${a.boss}|${a.kind}|${f.source.mode}`;
      const s = xs.get(key) ?? { values: [] as number[], tanks: new Map<string, number[]>(), info: new Map<string, { share: number; n: number; cls: string }>() };
      const v = raw / tank.share / bonus / state.factor / unit(a.base, a.attackPower + state.attackPowerOff, a.attackTime), who = `${stamp(f)} ${e[3]}`;
      s.values.push(v);
      s.tanks.set(who, [...(s.tanks.get(who) ?? []), v]);
      s.info.set(who, tank);
      xs.set(key, s);
    }
  }
  return estimates(xs);
}

const MUTATED_PLAGUE = new Set([72451, 72463, 72671, 72672]);
/** Pungent Blight's hit (69195, 71219, 73031, 73032); Inhaled Blight +25 % a stack, with 25 players +30 % (69166, 71912). */
const PUNGENT = new Set([69195, 71219, 73031, 73032]);
/**
 * Festergut's own damage bonus at a time of the fight: an Inhaled Blight stack at 33.5, 67.5 and 101.5 s of each cycle (Inhale Blight at 30 s
 * and every 34 s, 3.5 s cast: festergut/script.ts RISING_GODS), none again once Pungent Blight lands (from the log); null within 1 s of a change.
 */
function inhaledAt(f: Fixture): (t: number) => number | null {
  const step = size(f) === 25 ? 0.3 : 0.25;
  const ends = [...new Set(f.events.filter((e) => PUNGENT.has(e[4]) && e[0] >= 0).map((e) => e[0]))].filter((t, i, all) => i === 0 || t - all[i - 1]! > 5000);
  return (t) => {
    const last = ends.filter((x) => x <= t).at(-1), from = last === undefined ? 0 : last + 1000; // the next inhale 31 s after it lands: 30 + 1
    const stacks = [33500, 67500, 101500];
    if ([...stacks.map((x) => from + x), ...ends].some((x) => Math.abs(t - x) < 1000)) return null;
    return 1 + step * stacks.filter((x) => t > from + x).length;
  };
}

type Samples = Map<string, { values: number[]; tanks: Map<string, number[]>; info: Map<string, { share: number; n: number; cls: string }> }>;

/** Each `boss|kind|mode` cell's Estimate from its per-swing values by tank (the rule of Estimate). */
function estimates(xs: Samples): Estimate[] {
  return [...xs].map(([key, s]) => {
    const [boss, kind, mode] = key.split("|") as [string, string, string];
    const perTank = [...s.tanks].map(([who, v]) => { const i = s.info.get(who)!; return { who, cls: i.cls, share: i.share, novas: i.n, modifier: median(v), swings: v.length }; });
    const medians = perTank.map((t) => t.modifier), modifier = median(medians);
    const kept = medians.length >= 6 ? medians.filter((_, i, all) => i !== all.reduce((far, m, j) => (Math.abs(m - modifier) > Math.abs(all[far]! - modifier) ? j : far), 0)) : medians;
    return { boss, kind, mode, modifier, low: Math.min(...kept), high: Math.max(...kept), swings: s.values.length, tanks: s.tanks.size, perTank };
  }).sort((a, b) => `${a.boss}${a.kind}${a.mode}`.localeCompare(`${b.boss}${b.kind}${b.mode}`));
}

/** Saurfang's Blood Beasts (npc 38508; the names as the enGB and deDE clients log them) and their weapon (script.ts SAURFANG.beast). */
export const BLOOD_BEAST = { names: ["Blood Beast", "Blutbestie"], base: 173.024, attackPower: 782, attackTime: 1000 } as const;
const isBeast = (name: string): boolean => (BLOOD_BEAST.names as readonly string[]).includes(name);

/**
 * When a swing of some Blood Beast is known to be free of the raid's attack-power debuffs: no beast holds one (beastAuras) and none
 * comes or goes within 100 ms. A swing in the log does not name its beast (the victim's answer carries the victim's guid), so a debuff
 * on any beast leaves the swing out.
 */
function beastsUndebuffed(f: Fixture): (t: number) => boolean {
  const open = new Map<string, number>(), spans: [number, number][] = [], edges: number[] = [];
  for (const e of [...(f.beastAuras ?? [])].sort((a, b) => a[0] - b[0])) {
    const key = `${e[3]} ${e[4]} ${e[2]}`;
    edges.push(e[0]);
    if (e[1] === "SPELL_AURA_REMOVED") { spans.push([open.get(key) ?? -Infinity, e[0]]); open.delete(key); }
    else if (!open.has(key)) open.set(key, e[0]);
  }
  for (const [, from] of open) spans.push([from, Infinity]);
  return (t) => !edges.some((x) => Math.abs(t - x) <= 100) && !spans.some(([a, b]) => t > a && t < b);
}

/**
 * Heroic Scent of Blood's windows: from each cast (its 72769 landing on the raid, applications within 1 s one cast) to 10 s later,
 * the 72771 on every beast (AzerothCore l.525–530 and l.1926–1927: summons.DoAction, each beast casts on itself; Spell.dbc 72771
 * duration 10000); true while one is open or within 100 ms of its edges.
 */
function scented(f: Fixture): (t: number) => boolean {
  const starts: number[] = [];
  for (const e of f.events.filter((x) => x[4] === SCENT_OF_BLOOD && x[1] === "SPELL_AURA_APPLIED").sort((a, b) => a[0] - b[0])) if (!starts.length || e[0] - starts.at(-1)! > 1000) starts.push(e[0]);
  return (t) => starts.some((s) => t >= s - 100 && t <= s + 10100);
}

/**
 * The Blood Beasts' modifier by mode, as calibrate's (Estimate's rule): each beast swing (in `events`, the victims' answers) on a
 * calibrated tank outside its cooldowns, before mitigation (rawHit: no crit, no whole absorb), over the tank's Blood Nova share that
 * evening and the weapon's mean at modifier 1 (BLOOD_BEAST). Left out besides calibrate's: a swing while any beast holds an
 * attack-power debuff (beastsUndebuffed: the beast is not known), and a heroic swing in a Scent of Blood window (scented: whether the
 * swinging beast holds 72771 is not known either). The beasts have no Blood Power nor buffs of their own besides Scent of Blood.
 */
export function beastEstimates(fixtures: Fixture[]): Estimate[] {
  const shares = tankShares(fixtures);
  const xs: Samples = new Map();
  for (const f of fixtures.filter((x) => x.source.boss === "deathbringer-saurfang")) {
    const night = shares.get(stamp(f));
    if (!night) continue;
    const cd = onCooldown(f), free = beastsUndebuffed(f), scent = scented(f);
    for (const e of f.events) {
      if (e[0] < 0 || e[4] !== 1 || !/^SWING_/.test(e[1]) || !isBeast(e[2])) continue;
      const tank = night.get(e[3]);
      if (!tank || cd(e[3], e[0]) || !free(e[0]) || scent(e[0])) continue;
      const raw = rawHit(e);
      if (raw === null) continue;
      const key = `deathbringer-saurfang|bloodBeast|${f.source.mode}`, who = `${stamp(f)} ${e[3]}`;
      const s = xs.get(key) ?? { values: [] as number[], tanks: new Map<string, number[]>(), info: new Map<string, { share: number; n: number; cls: string }>() };
      const v = raw / tank.share / unit(BLOOD_BEAST.base, BLOOD_BEAST.attackPower, BLOOD_BEAST.attackTime);
      s.values.push(v);
      s.tanks.set(who, [...(s.tanks.get(who) ?? []), v]);
      s.info.set(who, tank);
      xs.set(key, s);
    }
  }
  return estimates(xs);
}

/**
 * Whether a calibration replaces AzerothCore's value: 3 tanks or more, 10 swings or more, and AzerothCore's outside the tanks'
 * medians (low to high) [Fable, 13 Dec 2026]. Otherwise AzerothCore's stays (docs/GAPS.md lists the cell).
 */
export const replaces = (e: Estimate, azerothCore: number): boolean => e.tanks >= 3 && e.swings >= 10 && (azerothCore < e.low || azerothCore > e.high);

if (process.argv[1]?.endsWith("uwu-calibrate.ts")) {
  const fixtures = loadFixtures();
  const shares = tankShares(fixtures);
  console.log("tanks' share of a physical hit (Blood Nova), per evening:");
  for (const [night, m] of [...shares].sort()) console.log(`  ${night}  ${[...m].map(([id, s]) => `${id} ${s.cls} ${s.share.toFixed(3)} (${s.n})`).join(", ")}`);
  for (const f of fixtures.filter((x) => x.source.boss === "deathbringer-saurfang")) {
    const { whole, marks } = bloodPower(f);
    if (!whole) console.log(`  rebuild short: ${f.source.mode} ${stamp(f)} marks at ${marks.join(" ")}`);
  }
  console.log("modifier (median; the tanks' medians from–to; swings, tanks):");
  for (const e of [...calibrate(fixtures), ...beastEstimates(fixtures)]) {
    console.log(`  ${e.boss.padEnd(22)} ${e.kind.padEnd(16)} ${e.mode}  ${e.modifier.toFixed(1).padStart(6)}  ${e.low.toFixed(1)}–${e.high.toFixed(1)}  (${e.swings}, ${e.tanks})`);
    if (process.argv.includes("--tanks")) for (const t of e.perTank) console.log(`      ${t.who.padEnd(24)} ${t.cls.padEnd(12)} share ${t.share.toFixed(3)} (${t.novas})  ${t.modifier.toFixed(1)} (${t.swings})`);
  }
}
