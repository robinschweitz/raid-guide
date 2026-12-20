// The engine's side of tools/parity-kit.ts: the same character (sheet without gems and enchants, the buffs the reference character held) casts
// the same spell from the same clean state at the Heroic Training Dummy, once per seed, and the amounts are gathered as the fixture keeps
// them. tests/engine-kit-parity.test.ts compares the two.

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import "../src/engine/scenario.ts"; // every rule module the fights load
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetMemo, type Sheet } from "../src/engine/character/sheet.ts";
import { SPECS } from "../src/engine/character/specs.ts";
import { enableCaster, requestCast, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { auraLinksOf, spellInfo } from "../src/engine/spells/data.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { unitRng } from "../src/engine/rng.ts";
import { initRunes } from "../src/engine/spells/runes.ts";
import { clientAttack, clientStopAttack } from "../src/engine/clientInput.ts";
import { expireAuras, removeAura } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import type { Role, Unit, World } from "../src/engine/types.ts";
import { FRONT, GIVEN, atEnemy, hasRecord, isGround, keeps, onNextSwing, periodic, recordOf, type Amount, type KitFixture, type Sample, type SpellRun } from "../tools/parity-kit.ts";

const spells = (data as unknown as { spells: Record<string, unknown> }).spells;
const DIR = new URL("./fixtures/kits/", import.meta.url);
export const fixtures = (): KitFixture[] => readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(readFileSync(new URL(f, DIR), "utf8")) as KitFixture);

export function kitSheet(f: KitFixture): Sheet {
  const [cls, role, spec] = f.key.split(":") as [string, Role, string | undefined];
  const own = SPECS[f.key]!.self.flatMap((id) => [id, ...auraLinksOf(id)]); // the Aspect of the Dragonhawk brings 61848
  return sheetMemo({ cls, role, ...(spec ? { spec } : {}), race: f.race, icc: false, enhancements: false, buffs: f.buffs.filter((id) => spells[id] && !own.includes(id)) }); // the sheet adds its own self buffs: a stance among them goes with a stance change
}

/** The sheet's numbers that differ from the server's: [name, ours, the server's]. */
export function sheetDiffs(f: KitFixture, s = kitSheet(f)): [string, number, number][] {
  const ap = (x: { base: number; mods: number; multiplier: number }) => Math.max(0, Math.trunc((x.base + x.mods) * (1 + x.multiplier))); // as tools/parity-kit.ts statsOf
  // Weapon damage within one millisecond of the weapon's speed: GetAttackTime cuts BASEATTACKTIME / m_modAttackSpeedPct to whole ms, and the
  // server's floats carry the rounding of every item's haste taken off and put on again (P l.5448–5475, U l.13134–13151): the Enhancement
  // Shaman's 2600 against 2599 here (20 Dec 2026).
  const millisecond = (w: { totalPct: number }): number => 0.02 + ap(s.attackPowerFields) / 14 * 0.001 * w.totalPct;
  const t = f.stats, rows: [string, number, number, number][] = [
    ["health", s.maxHealth, t["health"]!, 0], ["mana", s.maxMana, s.maxMana > 0 ? t["mana"]! : 0, 0], ["armor", s.armor, t["armor"]!, 0],
    ...s.stats.map((v, i): [string, number, number, number] => [`stat${i + 1}`, v, t[`stat${i + 1}`]!, 0]),
    ["attack power", ap(s.attackPowerFields), t["ap"]!, 0], ["ranged attack power", ap(s.rangedAttackPowerFields), t["rap"]!, 0],
    ["spell power", s.spellPower, t["sp2"]!, 0], ["healing", s.healingPower, t["heal"]!, 0],
    ["expertise", s.expertise, t["expertise"]!, 0], ["block value", s.blockValue, t["blockValue"]!, 0],
    ["melee crit", s.meleeCrit, t["meleeCrit"]!, 0.015], ["ranged crit", s.rangedCrit, t["rangedCrit"]!, 0.015],
    ...[1, 2, 3, 4, 5, 6].map((i): [string, number, number, number] => [`spell crit ${i}`, s.spellCritBySchool[i]!, t[`spellCrit${i}`]!, 0.015]),
    ...Array.from({ length: 25 }, (_, i): [string, number, number, number] => [`rating ${i}`, s.ratings[i] ?? 0, t[`rating${i}`]!, 0]),
    ["cast speed", 1 / (1 + s.spellHaste / 100), t["castSpeed"]!, 0.0005],
    ...(s.mainHand ? [["attack time", s.mainHand.swing, t["attackTime"]!, 1]] as [string, number, number, number][] : []),
    ...(s.offHand ? [["off attack time", s.offHand.swing, t["offAttackTime"]!, 1]] as [string, number, number, number][] : []),
    ...(s.ranged ? [["ranged attack time", s.ranged.swing, t["rangedAttackTime"]!, 1]] as [string, number, number, number][] : []),
    ["dodge", s.dodge, t["dodge"]!, 0.015], ["parry", s.parry, t["parry"]!, 0.015], // Without a shield the server shows 5 % all the same and never blocks (Player::UpdateBlockPercentage SS l.633–656, GetUnitBlockChance U l.3609–3621).
    ...(t["block"]! > 5 ? [["block", s.block, t["block"]!, 0.015]] as [string, number, number, number][] : []),
    ...(s.maxMana > 0 ? [["mp5 casting", s.mp5Casting, t["regenInterrupted"]! * 5, 0.05], ["mp5 resting", s.mp5Resting, t["regen"]! * 5, 0.05]] as [string, number, number, number][] : []),
    ...(s.mainHand ? [["min damage", s.mainHand.minDamage, t["minDamage"]!, millisecond(s.mainHand)], ["max damage", s.mainHand.maxDamage, t["maxDamage"]!, millisecond(s.mainHand)]] as [string, number, number, number][] : []),
    ...(s.offHand ? [["off min damage", s.offHand.minDamage, t["minOffDamage"]!, millisecond(s.offHand)], ["off max damage", s.offHand.maxDamage, t["maxOffDamage"]!, millisecond(s.offHand)]] as [string, number, number, number][] : []),
    ...(s.ranged ? [["ranged min damage", s.ranged.minDamage, t["minRanged"]!, 0.02], ["ranged max damage", s.ranged.maxDamage, t["maxRanged"]!, 0.02]] as [string, number, number, number][] : []),
  ];
  return rows.filter(([, ours, theirs, tolerance]) => !(Math.abs(ours - theirs) <= tolerance)).map(([name, ours, theirs]) => [name, ours, theirs]);
}

export interface EngineRun { samples: Sample[]; mine: Map<number, [number, number]>; theirs: Map<number, [number, number]>; refused?: string; plain?: { castMs: number; cost: number } }

/** A fresh world with the character `distance` yd before the dummy; its buffs on the sheet, full power. */
function lab(f: KitFixture, sheet: Sheet, distance: number, seed: number, id: number, low = false): { world: World; me: Unit; dummy: Unit } {
  const world = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
  world.boss = "dummy";
  const [cls, role, spec] = f.key.split(":") as [string, Role, string | undefined];
  const me = addUnit(world, { kind: "player", name: "Paritylab", cls, role, ...(spec ? { spec } : {}), pos: { x: -distance, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const held = SPECS[f.key]?.held ?? [];
  if (held.length) me.sheet = sheetMemo({ ...sheet.input, runner: true, buffs: (sheet.input.buffs ?? []).filter((id) => !held.includes(id)) });
  const dummy = dummyModule.spawn(world, { x: 0, y: 0 }, FRONT.has(id) ? Math.PI : 0); // the capture stands behind the dummy
  if (low) dummy.hp = Math.floor(dummy.maxHp * 0.1);
  me.target = dummy.id;
  enableCaster(me, 0, world);
  return { world, me, dummy };
}
function fill(me: Unit): void {
  const state = casterState(me)!;
  if (me.maxPower !== undefined) me.power = me.maxPower;
  if (state.runes) state.runes = initRunes(0);
  state.cooldowns = {}; state.gcd = {};
}

/** The spell cast `n` times, each in a fresh world, after the fixture's `pre` casts; `ticks`: waited for as the capture's long samples. */
export function engineRun(f: KitFixture, sheet: Sheet, id: number, of: SpellRun, n: number, ticks: boolean, extra = 60): EngineRun {
  const r = recordOf(id), out: EngineRun = { samples: [], mine: new Map(), theirs: new Map() };
  const systems = [spellRunner(() => null), expireAuras];
  let no = "";
  for (let seed = 1; seed <= n; seed++) {
    const { world, me, dummy } = lab(f, sheet, of.distance, seed * 7919 + id, id, of.low);
    const at = (spell: number) => (atEnemy(recordOf(spell)) || isGround(recordOf(spell)) ? dummy.id : me.id);
    const intent = (spell: number) => ({ spell, target: at(spell), ...(isGround(recordOf(spell)) ? { dest: { ...dummy.pos } } : {}) });
    const own = new Set(me.auras.map((a) => a.spell)), sheetOwn = new Set(me.sheet!.auras);
    for (const p of of.pre) { fill(me); requestCast(me, intent(p), world.time); run(world, 400 + castTimeOf(me, spellInfo(p)), systems); }
    // What the casts before it set off is taken off, as the capture does.
    for (const g of GIVEN[id] ?? []) applyAura(world, me, dummy, spellInfo(g), 0, unitRng(world, me));
    if (of.pre.length && !keeps(id, of.pre)) for (const a of [...me.auras]) if (!own.has(a.spell) && !of.pre.includes(a.spell)) removeAura(world, me, a.spell);
    // A finisher spends the points the server's cast had (Ruthlessness leaves some over).
    const state = casterState(me)!, cps = of.samples.flatMap((s) => s.cp ?? []), cp = finisher(id) && state.combo ? cps[(seed - 1) % Math.max(1, cps.length)] ?? state.combo.points : 0;
    if (cp) state.combo!.points = cp;
    fill(me);
    const plan = planCast(world, me, intent(id), world.time);
    // The cast before it missed: no point to spend, no Immolate; refused only if it is each time.
    if (typeof plan === "string") { if (of.pre.length > 0 && seed < n) { no = plan; continue; } if (out.samples.length === 0) out.refused = no || plan; return out; }
    out.plain ??= { castMs: plan.time, cost: plan.cost };
    const from = world.events.length, start = world.time;
    if (onNextSwing(r)) clientAttack(world, me, dummy.id, world.time);
    requestCast(me, intent(id), world.time);
    const launched = () => world.events.slice(from).some((e) => (e.e === "spell" && e.unit === me.id && e.spell === id) || (e.e === "damage" && e.source === me.id && e.spell === id));
    while (!launched() && world.time < start + plan.time + (onNextSwing(r) ? 5000 : 200)) run(world, 50, systems);
    if (onNextSwing(r)) clientStopAttack(world, me, world.time);
    const length = Math.max(r.cast?.duration ?? 0, 0), speed = r.cast?.speed ?? 0;
    run(world, Math.max(ticks && periodic(r) ? Math.min(length > 0 ? length + 300 : 3500, 9500) : extra, speed > 0 ? of.distance / speed * 1000 + 120 : 0), systems);
    const amounts: Amount[] = [], misses: [number, number][] = [];
    for (const e of world.events.slice(from)) {
      // A leech's tick (Drain Life, Devouring Plague) is logged by the server as a direct hit (SAE l.6532–6533).
      const leech = "spell" in e && typeof e.spell === "number" && isLeech(e.spell);
      if (e.e === "damage" && e.source === me.id && e.spell !== 6603) amounts.push([e.spell, e.amount + (e.absorbed ?? 0) + (e.resisted ?? 0) + (e.blocked ?? 0), e.crit ? 1 : 0, e.tick && !leech ? 1 : 0, e.unit === me.id ? 1 : 0]);
      else if (leech && e.e === "heal") continue;
      else if (e.e === "heal" && e.source === me.id) amounts.push([e.spell, e.amount + (e.overheal ?? 0), e.crit ? 1 : 0, e.tick ? 1 : 0, e.unit === me.id ? 1 : 0]);
      else if (e.e === "miss" && e.source === me.id && e.spell !== 6603) misses.push([e.spell, 1]);
    }
    for (const [unit, into] of [[me, out.mine], [dummy, out.theirs]] as const) for (const a of unit.auras) {
      if (a.source !== me.id || (unit === me && own.has(a.spell))) continue;
      const had = into.get(a.spell), max = a.max ?? (a.until === undefined ? Infinity : a.until - (a.since ?? 0));
      into.set(a.spell, [Math.max(a.stacks ?? 1, had?.[0] ?? 0), Math.max(Number.isFinite(max) ? max : 0, had?.[1] ?? 0)]);
    }
    // A held form's passives are its sheet's (Metamorphosis' 54817 and 54879).
    for (const a of me.sheet!.auras) if (!sheetOwn.has(a) && !out.mine.has(a)) out.mine.set(a, [0, 0]);
    out.samples.push({ ...(cp ? { cp } : {}), amounts, misses });
  }
  return out;
}

export interface Finding { spell: number; name: string; what: string }
/** SPELL_ATTR1_FINISHING_MOVE_DAMAGE | _DURATION (SharedDefines.h). */
const finisher = (id: number): boolean => ((recordOf(id).attributesEx[0] ?? 0) & 0x500000) !== 0;
const group = (samples: readonly Sample[], points: boolean): Map<string, number[]> => {
  const out = new Map<string, number[]>();
  for (const s of samples) for (const [spell, amount, crit, tick, self] of s.amounts ?? []) {
    if (self && isLeech(spell)) continue;
    const k = `${spell}${tick ? " tick" : ""}${crit ? " crit" : ""}${s.cp && points ? ` ${s.cp} cp` : ""}`;
    (out.get(k) ?? out.set(k, []).get(k)!).push(amount);
  }
  return out;
};
const mean = (v: readonly number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/**
 * Auras of the server the engine keeps otherwise: the Defensive State (DND) 5302 is a time (cast.ts hasDefenseState), a warrior's stance and a
 * druid's form the sheet's `form` (stance.ts). 24948 is the mark of the hunter's other defence state 24949, which changes nothing (specs.ts
 * CLASS_PASSIVES). The Glyph of Blurred Speed's water walking 61922 (SA l.1566) has no water to walk on.
 * A persistent area aura (Consecration, Flamestrike) is the caster's `areaAuras` (area.ts), not an aura on each enemy (`isArea`).
 */
const NOT_KEPT: ReadonlySet<number> = new Set([5302, 24948, 2457, 71, 2458, 61922]);
/** SPELL_EFFECT_PERSISTENT_AREA_AURA 27. */
/** SPELL_AURA_PERIODIC_LEECH 53. Its heal at the dummy is 0: it takes no damage (npc_training_dummy's DamageTaken), and DealDamage's return is the heal's base (SAE l.6545–6548). */
const isLeech = (id: number): boolean => hasRecord(id) && recordOf(id).effects.some((e) => e.aura === 53);
const isArea = (id: number): boolean => hasRecord(id) && recordOf(id).effects.some((e) => e.effect === 27);
/** Slam! and Sudden Death last longer by the T10 set's 20 % (70847): the capture's few casts see either. */
const BY_CHANCE: ReadonlySet<number> = new Set([46916, 52437]);
/**
 * What comes with a later cast, and the lab casts each in a fresh world: Hot Streak 48108 (two crits; compared in
 * tests/engine-spell-parity-stats.test.ts, S1b2) and Haunt's heal 48210 (as the aura ends: the capture takes it off before the next cast);
 * Death and Decay's ticks 52212 at the spells after it (its own are compared); Blade Barrier 64859, which the runes spent by the casts
 * before bring; the buffs of the totems that stand from the casts before (2895, 57663, 58655, 58754, 58777).
 */
const ACROSS_CASTS: ReadonlySet<number> = new Set([48108, 48210, 52212, 64859, 2895, 57663, 58655, 58754, 58777]);
/** The spell whose own cast brings what ACROSS_CASTS leaves out elsewhere. */
const OWN_CAST: Readonly<Record<number, number>> = { 49938: 52212 };
const acrossCasts = (spell: number, cast: number): boolean => ACROSS_CASTS.has(spell) && OWN_CAST[cast] !== spell;
/** What the engine does otherwise than the server over the kit. */
export function compareKit(f: KitFixture, sheet = kitSheet(f), n = 150): Finding[] {
  const seen = new Set<number>(), found = Object.keys(f.spells).map(Number).flatMap((spell) => {
    let what = compareSpell(f, sheet, spell, n, seen);
    // An amount outside the range of a few rolls is no finding yet: six times the casts show the range, and a deviation of the engine stays.
    if (what.some((x) => x.includes(": the server's "))) what = compareSpell(f, sheet, spell, n * 6, seen);
    return what.map((x) => ({ spell, name: f.spells[spell]!.name, what: x }));
  });
  // A late proc of one spell (Trauma, Blood Frenzy) is still there at the next one's on the server: an aura some spell of the kit leaves here is known.
  return found.filter(({ what }) => { const a = /^aura (\d+) .* only on the server$/.exec(what); return !a || !seen.has(Number(a[1])); });
}
/** What the engine does otherwise than the server for one spell. */
function compareSpell(f: KitFixture, sheet: Sheet, id: number, n: number, seen: Set<number>): string[] {
  const of = f.spells[id]!, r = recordOf(id), found: string[] = [];
  const refused = of.samples[0]?.fail;
  let ours: EngineRun;
  try { ours = engineRun(f, sheet, id, of, n, false); } catch (e) { return [`the engine throws: ${(e as Error).message}`]; }
  if (refused !== undefined || ours.refused) return (refused !== undefined) === (ours.refused !== undefined) ? [] : [refused !== undefined ? `the server refuses (${refused}), the engine casts` : `the engine refuses (${ours.refused}), the server casts`];
  // A proc with a delay (Deep Wounds' 400 ms, CastDelayedSpellWithPeriodicAmount) shows on the server through the next cast.
  const later = [engineRun(f, sheet, id, of, 80, false, 700), ...(periodic(r) ? [engineRun(f, sheet, id, of, 20, true)] : [])];
  for (const run of later) for (const side of ["mine", "theirs"] as const) for (const [a, b] of run[side]) {
    const had = ours[side].get(a);
    ours[side].set(a, [Math.max(b[0], had?.[0] ?? 0), Math.max(b[1], had?.[1] ?? 0)]);
  }
  if (later[1]) ours.samples.push(...later[1].samples);
  for (const side of ["mine", "theirs"] as const) for (const a of ours[side].keys()) seen.add(a);
  const a = group(ours.samples, finisher(id)), b = group(of.samples, finisher(id)), casts = of.samples.length;
  for (const [k, theirs] of b) {
    // A tick of another spell (Deep Wounds) rolls on from cast to cast on the server.
    if (/ tick/.test(k) && !k.startsWith(`${id} `)) continue;
    // A tick that gives nothing (Evocation at full mana) is no event of the engine's.
    if (theirs.every((x) => x === 0) || acrossCasts(Number(k.split(" ")[0]), id)) continue;
    const mine = a.get(k);
    if (!mine) { if (theirs.length >= 4 && !/cp/.test(k)) found.push(`${k}: ${theirs.length} on the server (mean ${mean(theirs).toFixed(0)}), none here`); continue; }
    // A handful of ours of another spell (a trinket's rare proc) gives no range to compare with.
    if (mine.length < 20 && Number(k.split(" ")[0]) !== id) continue;
    const lo = Math.min(...mine), hi = Math.max(...mine), slack = 1.5 + (hi - lo) * 5 / (mine.length + 1) + (hi - lo === 0 ? 0 : hi * 0.001);
    const out = theirs.filter((v) => v < lo - slack || v > hi + slack);
    const spread = (v: readonly number[]) => v.reduce((t, x) => t + (x - mean(v)) ** 2, 0) / Math.max(1, v.length - 1) / v.length;
    // The wider variance of the two for both: a few rolls close together are no narrower distribution.
    const each = Math.max(spread(theirs) * theirs.length, spread(mine) * mine.length);
    const apart = Math.abs(mean(theirs) - mean(mine)) / Math.sqrt(each / theirs.length + each / mine.length || 1);
    // One in ten may lie outside, or one of four and more: a late proc of the cast before (Blood Frenzy's 4 %).
    if (out.length > Math.max(theirs.length / 10, theirs.length >= 4 ? 1 : 0) || (theirs.length >= 10 && mine.length >= 10 && apart > 4 && Math.abs(mean(theirs) / mean(mine) - 1) > 0.004)) found.push(`${k}: the server's ${Math.min(...theirs)}–${Math.max(...theirs)} (${theirs.length}, mean ${mean(theirs).toFixed(1)}), ours ${lo}–${hi} (${mine.length}, mean ${mean(mine).toFixed(1)}), ratio ${(mean(theirs) / mean(mine)).toFixed(3)}`);
  }
  for (const [k, mine] of a) if (!b.has(k) && !/crit|cp/.test(k) && mine.length >= n * 0.6 && casts > 4) found.push(`${k}: ${mine.length} here in ${ours.samples.length} casts, none on the server`);
  // Crits and misses as shares of the spell's own direct hits, |z| above 4.5 (some 2000 such shares are compared).
  const share = (samples: readonly Sample[], pick: (s: Sample) => [number, number]) => samples.reduce<[number, number]>((t, s) => { const [x, m] = pick(s); return [t[0] + x, t[1] + m]; }, [0, 0]);
  const rate = (what: string, pick: (s: Sample) => [number, number]): void => {
    const [x1, n1] = share(of.samples, pick), [x2, n2] = share(ours.samples, pick);
    if (n1 < 10 || n2 < 10) return;
    const p = (x1 + x2) / (n1 + n2), z = (x1 / n1 - x2 / n2) / Math.sqrt(p * (1 - p) * (1 / n1 + 1 / n2) || 1);
    if (Math.abs(z) > 4.5) found.push(`${what}: ${x1} of ${n1} on the server, ${x2} of ${n2} here (z ${z.toFixed(1)})`);
  };
  rate("crits", (s) => { const own = (s.amounts ?? []).filter((x) => x[0] === id && !x[3]); return [own.filter((x) => x[2]).length, own.length]; });
  // Crits that cannot happen on one side: the server's own ticks are few (6 or so a spell), so shares alone would hide it (20 Dec 2026:
  // Rupture, Rip, Rake and Lacerate never crit here).
  for (const [what, tick] of [["crits", false], ["tick crits", true]] as const) {
    const own = (samples: readonly Sample[]): [number, number] => share(samples, (s) => { const x = (s.amounts ?? []).filter((y) => y[0] === id && Boolean(y[3]) === tick); return [x.filter((y) => y[2]).length, x.length]; });
    const [x1, n1] = own(of.samples), [x2, n2] = own(ours.samples);
    if (x1 > 0 && x2 === 0 && n2 >= 20) found.push(`${what}: ${x1} of ${n1} on the server, none of ${n2} here`);
    else if (x1 === 0 && x2 > 0 && (1 - x2 / n2) ** n1 < 1e-4) found.push(`${what}: none of ${n1} on the server, ${x2} of ${n2} here`);
  }
  rate("misses", (s) => { const m = (s.misses ?? []).filter((x) => x[0] === id).length, h = (s.amounts ?? []).filter((x) => x[0] === id && !x[3]).length; return [m > 0 ? 1 : 0, m || h ? 1 : 0]; });
  if (of.plain && ours.plain) {
    if (Math.abs(of.plain.castMs - ours.plain.castMs) > 1 && !onNextSwing(r)) found.push(`cast time ${of.plain.castMs} ms on the server, ${ours.plain.castMs} here`);
    const spent = of.plain.before - of.plain.after;
    // Her mana may come back a little between the two readings.
    if (r.cast!.powerType === 0 && of.plain.after < of.plain.max && spent > 0 && (spent > ours.plain.cost || spent < ours.plain.cost - 40 - f.stats["regen"]! * (1 + of.plain.castMs / 1000))) found.push(`mana cost ${spent} on the server, ${ours.plain.cost} here`);
  }
  for (const [where, theirs, mine] of [["on itself", of.mine, ours.mine], ["on the dummy", of.theirs, ours.theirs]] as const) {
    for (const [spell, stacks, duration] of theirs) {
      // Gone before the look at it (Heroic Fury's 100 ms).
      if (NOT_KEPT.has(spell) || acrossCasts(spell, id) || isArea(spell) || (duration > 0 && duration <= 100)) continue;
      const m = mine.get(spell);
      if (!m) found.push(`aura ${spell} ${where} (${stacks}×, ${duration} ms) only on the server`);
      else if (!BY_CHANCE.has(spell) && duration > 0 && m[1] > 0 && Math.abs(m[1] - duration) > 1) found.push(`aura ${spell} ${where}: ${duration} ms on the server, ${m[1]} here`);
    }
  }
  return found;
}

/**
 * What differs and why it stays: by spec and spell (`*`: every spec), the start of the finding. Each entry is a limit of the capture or a gap of
 * docs/GAPS.md; a deviation of the engine is fixed, not listed.
 */
const KNOWN: Readonly<Record<string, Readonly<Record<number, readonly (readonly [finding: string, why: string])[]>>>> = {
  "*": {
    47883: [["the engine refuses (items)", "cast by the Soulstone in the bags; a character who learned the spell needs none"]],
    47878: [["the engine refuses (items)", "the trainer's warlock starts with the stone in the bags (one of it at most)"]],
    // Their buffs belong to the raid's buff system (raidBuffs.ts), which a world without a run has not; tests/engine-shaman-totems.test.ts.
    // Strength of Earth's is also the buff the server still shows after the casts that follow.
    ...Object.fromEntries([51533, 58757].map((spell) => [spell, [["aura 58646 on itself", "the Strength of Earth Totem's, of a cast before"]] as const])),
    ...Object.fromEntries([3738, 8512, 57722, 58643, 58656, 58753, 58774].map((totem) => [totem, [["the engine throws: ", "the totem's area buff needs a raid"]] as const])),
  },
  "rogue:melee": {
    // Prey on the Weak 58670 wants a selected unit of less health (ROG l.526–543). The capture's client had itself selected; at full health the
    // dummy's 24,009,944 is 99.99999 % in the server's float32 (Unit.h l.1124), so the lab's Rogue has it. Sizes: the other two rogues.
    48672: [["48672 tick crit", "the capture's client had itself selected: no Prey on the Weak"]],
  },
  ...Object.fromEntries(["priest:healer", "priest:healer:holy"].map((key) => [key, {
    // Of the raid's provisions (raidBuffs.ts), which a world without a run has not; tests/engine-pri-provisions*.test.ts.
    ...Object.fromEntries([48063, 48071, 48072, 48089].map((heal) => [heal, [["aura 15359 on itself", "Inspiration is the raid's"]] as const])),
    48066: [["aura 63944 on itself", "Renewed Hope is the raid's"], ["aura 68066 on itself", "its Damage Reduction too"]] as const,
  }])),
  "hunter:hunter:beast-mastery": {
    58434: [["58433 crit: ", "the six ticks of one channel under one trinket's attack power: no seven rolls"]],
  },
  "rogue:melee:assassination": {
    57993: [["aura 45176 on the dummy", "Master Poisoner's, from the poison's cast: the lab gives Deadly Poison as an aura (GIVEN)"]],
  },
  "warrior:melee:arms": {
    47471: [["20647: ", "Blood Frenzy's 4 % from a cast before it, at two of fourteen"]],
  },
  "deathknight:melee:unholy": {
    49938: [["50475: ", "Blood Presence's 4 % of the Unholy Blight (50536) that a Death Coil before it left on the creature"]],
  },
  "paladin:tank": {
    // The creature for the execute spells hits back: Ardent Defender saved him once (its heal 66235 is in that sample).
    48806: [["aura 66233 on itself", "a hit of the creature in the capture, not the spell's"]],
  },
};

/** The tests of every `of`-th fixture from `part`: the sheet's numbers are the server's, and each spell does what it did there. */
export function kitParity(part: number, of: number): void {
  fixtures().forEach((f, i) => {
    if (i % of !== part) return;
    test(`${f.key}: the sheet and ${Object.keys(f.spells).length} spells as on the reference server (tests/fixtures/kits)`, () => {
      const sheet = kitSheet(f);
      assert.deepEqual(sheetDiffs(f, sheet), [], "the sheet: [name, ours, the server's]");
      const known = (spell: number) => [...(KNOWN[f.key]?.[spell] ?? []), ...(KNOWN["*"]?.[spell] ?? [])];
      const found = compareKit(f, sheet, 60).filter((x) => !known(x.spell).some(([start]) => x.what.startsWith(start))).map((x) => `${x.spell} ${x.name}: ${x.what}`);
      assert.deepEqual(found, []);
    });
  });
}
