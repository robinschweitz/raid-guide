// Every playable spec's kit against the AzerothCore reference server, one recipe for all of them (19 Dec 2026): a fresh level-80 character
// with the premade's talents, glyphs and spells, the gear without gems and enchants, the self and raid buffs; its stats; then each spell of the
// kit at a Heroic Training Dummy 31146, every cast from the same clean state (the procs of the last one taken off), so that its amounts are
// the spell's own range. Through the headless client (tools/parity-headless.ts); tests/engine-kit-parity.test.ts compares the engine.
//   node --env-file=.env tools/parity-kit.ts [key ...] [--only spell,spell]      → tests/fixtures/kits/<key>.json
// What it changes on the server: the character Paritylab on the test account (made anew for each spec and deleted at the end) and temporary
// creatures (`.npc add temp`). It takes tools/parity-lock.ts's lock.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import data from "../src/generated/characters.json" with { type: "json" };
import { CLASS_IDS, KITS, RAID_BUFFS, SPECS } from "../src/engine/character/specs.ts";
import { AMMO } from "../src/training/Gear.ts";
import { CLASS_RACES } from "../src/training/Looks.ts";
import { PacketWriter } from "../src/net/PacketWriter.ts";
import { OPCODES, SPELL_CAST_RESULTS } from "../src/generated/protocol.ts";
import { gearSlots } from "./parity-gear.ts";
import { FIELD, Headless, asFloat, sleep, type Row } from "./parity-headless.ts";
import { releaseLock, takeLock } from "./parity-lock.ts";

interface Cast { castTime: number; speed: number; duration: number; maxDuration: number; range: number; stanceMask?: number; auraStates?: number[]; targets: number; powerType: number }
interface Rec { name: string; attributes: number; attributesEx: number[]; stances: number; effects: { effect: number; aura: number; target: number; targetB: number; amplitude: number }[]; cast?: Cast }
const D = data as unknown as { items: Record<string, { cls: number; subclass: number }>; specs: Record<string, { talents: number[]; glyphs: number[]; known: number[] }>; spells: Record<string, Rec> };

export const DUMMY = 31146;
export const NAME = "Paritylab";
/**
 * The target for the spells that need one below 20 % health (TargetAuraState AURA_STATE_HEALTHLESS_20_PERCENT): Yogg-Saron (1) 33955, like the
 * dummy of level 83, warrior class and armour modifier 1, with 44 million health and without a script. It is rooted.
 */
const LOW = { entry: 33955, root: 42716, damage: 38_000_000 } as const;
const needsLow = (r: Rec): boolean => r.cast?.auraStates?.[1] === 2;
/** GM Island (`.tele GMIsland`), map 1: flat, empty ground. */
export const SPOT = { map: 1, x: 16226.2, y: 16257, z: 13.2022 } as const;
/** One logged amount of the character's own: [logged spell, amount before absorb, resist and block, crit, tick, on itself]. */
export type Amount = [spell: number, amount: number, crit: 0 | 1, tick: 0 | 1, self: 0 | 1];
export interface Sample { cp?: number; fail?: number; amounts?: Amount[]; misses?: [spell: number, reason: number][]; energize?: [spell: number, power: number, amount: number][] }
export interface SpellRun {
  name: string; distance: number; pre: number[];
  /** Cast at a creature below 20 % health (LOW) instead of the dummy, which never loses any. */
  low?: true;
  /** One cast without the cheats: its cast time (SMSG_SPELL_START) and the power before and after (SMSG_SPELL_GO). */
  plain?: { castMs: number; before: number; after: number; max: number };
  samples: Sample[];
  /** The auras the casts left: on the character and on the dummy, [spell, stacks, maximum duration]. */
  mine: [number, number, number][]; theirs: [number, number, number][];
}
export interface KitFixture { key: string; race: number; read: string; buffs: number[]; stats: Record<string, number>; spells: Record<string, SpellRun> }

export const recordOf = (id: number): Rec => { const r = D.spells[id]; if (!r) throw new Error(`no record of ${id}`); return r; };
export const hasRecord = (id: number): boolean => Object.hasOwn(D.spells, id);
const ENEMY = new Set([6, 15, 16, 22, 24, 25, 28, 53, 54, 104]);
export const isGround = (r: Rec): boolean => ((r.cast?.targets ?? 0) & 0x40) !== 0;
export const atEnemy = (r: Rec): boolean => r.effects.some((e) => ENEMY.has(e.target) || ENEMY.has(e.targetB));
export const onNextSwing = (r: Rec): boolean => (r.attributes & 0x404) !== 0;
/** A totem, guardian, pet or object (SPELL_EFFECT_SUMMON 28, SUMMON_PET 56, TRANS_DOOR 50, SUMMON_OBJECT_*): measured last, it stays about. */
const summons = (r: Rec): boolean => r.effects.some((e) => [28, 50, 56, 104, 105, 106, 107].includes(e.effect));
/** Periodic effects of the spell itself (a channel or an over-time aura). */
export const periodic = (r: Rec): boolean => r.effects.some((e) => e.amplitude > 0) || ((r.attributesEx[0] ?? 0) & 0x44) !== 0;
/** What has to be there before a cast counts: the aura it uses up or the points it spends. */
export const PRE: Readonly<Record<number, readonly number[]>> = {
  17962: [47811], // Conflagrate: Immolate
  51690: [48638], 8647: [48638], 48668: [48638], 48672: [48638], 6774: [48638], 8643: [48638], 57993: [48666], // the finishers: a point
  51662: [48666, 48672], // Hunger For Blood: a bleed (Rupture)
  50589: [47241], // Immolation Aura: Metamorphosis
  48020: [48018], // Demonic Circle: Teleport: the circle
  44572: [42917], // Deep Freeze: a frozen target (Frost Nova)
  48577: [48566], 49800: [48566], 52610: [48566], 62078: [], 22570: [48566], 49802: [48566],
  18562: [48441], // Swiftmend: Rejuvenation
  55694: [2687], // Enraged Regeneration: an enrage (Bloodrage)
  // With the debuff their class scripts ask for, as in a fight (U l.8305–8330, l.8371–8377, l.8429–8442; 20 Dec 2026).
  48156: [48125], 48127: [48125], // Mind Flay, Mind Blast: Shadow Word: Pain (Twisted Faith, the Glyph of Mind Flay)
  47855: [47813, 47864], 47857: [47813, 47864], // Drain Soul, Drain Life: Corruption, Curse of Agony (Soul Siphon)
};
/**
 * Auras of no button the dummy bears before the cast, one stack each: Envenom's Deadly Poison IX. A poison on the weapons puts it there, as in play:
 * `.cast 57970 triggered` leaves an aura without its effects (`.list auras`: effmask 0; 20 Dec 2026), and Envenom then finds no dose.
 */
export const GIVEN: Readonly<Record<number, readonly number[]>> = { 57993: [57970] };
/** The item that gives it and the item's spell (item_template 43233 Deadly Poison IX: its use 57973). */
const POISON = { item: 43233, use: 57973 } as const;
/** Execute takes the rage that is left into its damage (spell_warr_execute): the bar is full each time. */
const EXECUTE = 47471;
/** Ferocious Bite, which turns up to 30 energy left over into damage (SpellEffects.cpp l.491). */
const FEROCIOUS_BITE = 48577;
/** The warlock's spells with a Soul Shard 6265 as reagent: Soul Fire, Shadowburn, Soulshatter, the two stones. */
const SHARD_SPELLS: ReadonlySet<number> = new Set([47825, 47827, 29858, 47878, 47884]);
/** Auto Shot goes on by itself: stopped after each cast, or it falls into the next spells. */
const AUTO_SHOT = 75;
/** Whether what the casts before `id` set off stays: Enraged Regeneration needs it, and an opener's Stealth falls with Overkill or Master of Subtlety,
 * Metamorphosis has its passives. */
export const keeps = (id: number, pre: readonly number[]): boolean => id === 55694 || pre.includes(1784) || pre.includes(5215) || pre.includes(47241);
/** The warrior's stances by SpellInfo::Stances' bit (form 17, 18, 19). */
const STANCES: readonly (readonly [bit: number, spell: number])[] = [[0x10000, 2457], [0x20000, 71], [0x40000, 2458]];
const isSeal = (id: number): boolean => /^Seal of /.test(D.spells[id]?.name ?? "");
/** Gouge needs the target's face (S l.6121–6123): cast from the dummy's front; everything else from behind it, where it neither parries nor blocks. */
export const FRONT: ReadonlySet<number> = new Set([1776]);
/** The casts before `id`: PRE's, and the stance it needs when the spec's own is another. */
const before = (key: string, id: number): number[] => {
  const r = recordOf(id), own = STANCES.find(([, spell]) => SPECS[key]!.self.includes(spell));
  const stance = own && (r.stances & 0x70000) !== 0 && (r.stances & own[0]) === 0 ? STANCES.find(([bit]) => (r.stances & bit) !== 0) : undefined;
  // An opener needs Stealth (SPELL_ATTR0_ONLY_STEALTHED, or Premeditation's form 30) or Prowl, a judgement a seal (CasterAuraState AURA_STATE_JUDGEMENT).
  const hidden = (r.attributes & 0x20000) !== 0 || (r.stances & 0x20000000) !== 0 ? [key.startsWith("rogue") ? 1784 : 5215] : [];
  const seal = r.cast?.auraStates?.[0] === 5 && !SPECS[key]!.self.some(isSeal) ? (KITS[key] ?? []).filter(isSeal).slice(0, 1) : [];
  return [...(stance ? [stance[1]] : []), ...hidden, ...seal, ...(PRE[id] ?? [])];
};
/** A full bar by command for the powers that start empty (`.modify` sets the maximum too: rage's 100 is the player's own). */
const FILL: Readonly<Record<number, string>> = { 1: ".modify rage 100", 3: ".modify energy 100", 6: ".modify runicpower 100" };

/** The proficiencies a trainer or weapon master teaches (ItemSubClass → spell): weapons of class 2, armour of class 4. */
const WEAPON_SKILL: Readonly<Record<number, number>> = { 0: 196, 1: 197, 2: 264, 3: 266, 4: 198, 5: 199, 6: 200, 7: 201, 8: 202, 10: 227, 13: 15590, 15: 1180, 16: 2567, 18: 5011, 19: 5009 };
const ARMOUR_SKILL: Readonly<Record<number, number>> = { 3: 8737, 4: 750, 6: 9116 };
const DUAL_WIELD = 674;
function proficiencies(key: string): number[] {
  const worn = gearSlots(key).map((g) => ({ slot: g.slot, item: D.items[g.item]! }));
  const skills = worn.map(({ item }) => (item.cls === 2 ? WEAPON_SKILL[item.subclass] : item.cls === 4 ? ARMOUR_SKILL[item.subclass] : undefined));
  return [...skills, worn.some((w) => w.slot === 17 && w.item.cls === 2) ? DUAL_WIELD : undefined].filter((s): s is number => s !== undefined);
}

function statsOf(h: Headless): Record<string, number> {
  const ap = (f: number, m: number, x: number) => Math.max(0, Math.trunc((h.i(f) + ((h.me(m) << 16) >> 16) + (h.me(m) >> 16)) * (1 + h.f(x))));
  return {
    health: h.i(FIELD.maxHealth), mana: h.i(FIELD.maxPower1), armor: h.i(FIELD.resistances), ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`stat${i + 1}`, h.i(FIELD.stat0 + i)])),
    ap: ap(FIELD.ap, FIELD.apMods, FIELD.apMult), rap: ap(FIELD.rap, FIELD.rapMods, FIELD.rapMult),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((s) => [`sp${s}`, h.i(FIELD.damagePos + s)])), heal: h.i(FIELD.healingPos),
    meleeCrit: h.f(FIELD.crit), offCrit: h.f(FIELD.offCrit), rangedCrit: h.f(FIELD.rangedCrit), ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((s) => [`spellCrit${s}`, h.f(FIELD.spellCrit1 + s)])),
    dodge: h.f(FIELD.dodge), parry: h.f(FIELD.parry), block: h.f(FIELD.block), blockValue: h.i(FIELD.shieldBlock), expertise: h.i(FIELD.expertise), offExpertise: h.i(FIELD.offExpertise),
    ...Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`rating${i}`, h.i(FIELD.ratings + i)])),
    minDamage: h.f(FIELD.minDamage), maxDamage: h.f(FIELD.minDamage + 1), minOffDamage: h.f(FIELD.minDamage + 2), maxOffDamage: h.f(FIELD.minDamage + 3),
    minRanged: h.f(FIELD.minRanged), maxRanged: h.f(FIELD.minRanged + 1), attackTime: h.i(FIELD.baseAttackTime), offAttackTime: h.i(FIELD.baseAttackTime + 1), rangedAttackTime: h.i(FIELD.rangedAttackTime),
    castSpeed: h.f(FIELD.castSpeed), regen: asFloat(h.me(FIELD.regen)), regenInterrupted: asFloat(h.me(FIELD.regenInterrupted)),
  };
}

/** The premade's talents as Talent.dbc rows: [talent, rank], the trees' upper rows first (LearnTalent P l.14340–14450 asks 5 points a row). */
async function talentsOf(key: string): Promise<[id: number, rank: number][]> {
  // Here only: the comparison imports this file, and the archives' library is none of its business.
  const [{ ClientArchives }, { Dbc }, { requireClientLocale }] = await Promise.all([import("../src/gateway/ClientArchives.ts"), import("../src/data/Dbc.ts"), import("../src/locale/ClientLocale.ts")]);
  const chain = await ClientArchives.open(process.env["CLIENT_DIR"] ?? "F:/Wow/wow_second", requireClientLocale("enGB", "--locale"));
  const dbc = new Dbc(chain.read("DBFilesClient\\Talent.dbc")!, "Talent.dbc"), want = new Set(D.specs[key]!.talents), out: { id: number; rank: number; row: number }[] = [];
  for (let r = 0; r < dbc.recordCount; r++) for (let rank = 0; rank < 5; rank++) if (want.delete(dbc.u32(r, 4 + rank))) out.push({ id: dbc.u32(r, 0), rank, row: dbc.u32(r, 2) });
  return out.sort((a, b) => a.row - b.row).map(({ id, rank }) => [id, rank]);
}

/** The session in use, so that a failed capture can log it out. */
let open: Headless | undefined;
/** The character of `key` from nothing: level, spells, talents, glyphs, gear; then a relog, so the server applies the gear in slot order. */
async function prepare(key: string, race: number): Promise<{ h: Headless; buffs: number[] }> {
  const cls = key.split(":")[0]!, def = SPECS[key]!, spec = D.specs[key]!, t0 = performance.now();
  const step = (what: string): void => { if (process.env["PARITY_STEPS"]) console.log(`  ${((performance.now() - t0) / 1000).toFixed(1)} s ${what}`); };
  let h = open = await Headless.login();
  const old = (await h.session.characters()).find((c) => c.name === NAME);
  if (old) await h.session.deleteCharacter(old.guid);
  const make = { race, classId: CLASS_IDS[cls]! };
  await h.enter(NAME, make);
  h.select(h.guid);
  // A Death Knight has his talent points outside the Scarlet Enclave only (P l.13997), which only a game master leaves at once (TeleportTo).
  h.say(".gm on");
  await h.go(SPOT.x, SPOT.y, SPOT.z, SPOT.map, 0);
  h.select(h.guid);
  h.say(".gm off", `.levelup ${80 - h.i(FIELD.level)}`);
  await h.until(() => h.i(FIELD.level) === 80 && h.i(FIELD.talentPoints) > 0, 10_000, "level 80 and its talent points");
  // The talents by the client's own packet: `.learn` puts a talent among the spells, where HasTalent (Leader of the Pack) does not find it.
  const talents = await talentsOf(key), points = talents.reduce((a, [, rank]) => a + rank + 1, 0), before = h.i(FIELD.talentPoints);
  // Twice: one that depends on another of its row is refused before it.
  for (let pass = 0; pass < 2; pass++) { for (const [id, rank] of talents) h.session.send(OPCODES.CMSG_LEARN_TALENT, new PacketWriter().u32(id).u32(rank).toUint8Array()); await h.settle(); }
  await h.until(() => before - h.i(FIELD.talentPoints) === points, 5000, "the talents").catch(() => undefined);
  if (before - h.i(FIELD.talentPoints) !== points) throw new Error(`${key}: ${before} talent points, ${h.i(FIELD.talentPoints)} left after talents of ${points}`);
  const learn = [...new Set([...proficiencies(key), ...spec.known, ...spec.glyphs, ...(KITS[key] ?? [])])].filter((id) => !h.known.has(id));
  for (let i = 0; i < learn.length; i += 20) { h.say(...learn.slice(i, i + 20).map((id) => `.learn ${id}`)); await h.settle(); }
  h.say(".maxskill", ".modify reputation 1156 42999");
  await h.settle();
  step("spells");
  for (const { slot, item } of gearSlots(key)) {
    const had = new Set(h.ofEntry(item));
    h.say(`.additem ${item}`);
    await h.until(() => h.ofEntry(item).some((g) => !had.has(g)), 5000, `item ${item} in the bags`).catch((e: unknown) => { throw new Error(`${String(e)}; ${h.chat.slice(-3).join(" | ")}`); });
    const guid = h.ofEntry(item).find((g) => !had.has(g))!;
    h.equip(guid, slot - 1);
    await h.until(() => h.guidAt(h.guid, FIELD.inventory + 2 * (slot - 1)) === guid, 3000, `item ${item} worn in slot ${slot}`).catch((e: unknown) => { throw new Error(`${String(e)}; inventory error ${h.inventoryError}`); });
  }
  const ammo = AMMO[key];
  if (ammo) { h.say(`.additem ${ammo} 1000`); await h.settle(); h.session.send(OPCODES.CMSG_SET_AMMO, new PacketWriter().u32(ammo).toUint8Array()); }
  // Soul Shards 6265, the reagent of Soul Fire, Soulshatter, the stones and the summons; a full backpack refuses the stones.
  if (cls === "warlock") { h.say(".additem 6265 3"); await h.settle(); }
  step("gear");
  await h.go(SPOT.x, SPOT.y, SPOT.z, SPOT.map, 0);
  h.say(".save");
  await h.settle();
  await h.logout();
  h.close();
  step("logged out");
  h = open = await Headless.login();
  await h.enter(NAME, make);
  step("back");
  h.select(h.guid);
  h.say(".gm off", ...[...def.self, ...RAID_BUFFS].map((id) => `.aura ${id}`));
  await h.settle();
  await sleep(1500);
  return { h, buffs: h.aurasOf(h.guid).map((a) => a.spell) };
}

const mineOf = (rows: readonly Row[], me: bigint): Pick<Sample, "amounts" | "misses" | "energize"> => {
  const amounts: Amount[] = [], misses: [number, number][] = [], energize: [number, number, number][] = [];
  for (const r of rows) {
    if (r.kind === "SMSG_SPELLNONMELEEDAMAGELOG" && r.d.caster === me) amounts.push([r.d.spell, r.d.damage + r.d.absorbed + r.d.resisted + r.d.blocked, r.d.crit ? 1 : 0, 0, r.d.target === me ? 1 : 0]);
    else if (r.kind === "SMSG_SPELLHEALLOG" && r.d.caster === me) amounts.push([r.d.spell, r.d.heal, r.d.crit ? 1 : 0, 0, r.d.target === me ? 1 : 0]);
    else if (r.kind === "SMSG_PERIODICAURALOG" && r.d.caster === me) {
      const e = r.d.entry;
      if (e.kind === "damage") amounts.push([r.d.spell, e.damage + e.absorbed + e.resisted, e.crit ? 1 : 0, 1, r.d.target === me ? 1 : 0]);
      else if (e.kind === "heal") amounts.push([r.d.spell, e.heal, e.crit ? 1 : 0, 1, r.d.target === me ? 1 : 0]);
      else energize.push([r.d.spell, e.power, e.amount]);
    } else if (r.kind === "SMSG_SPELLENERGIZELOG" && r.d.caster === me) energize.push([r.d.spell, r.d.power, r.d.amount]);
    else if (r.kind === "SMSG_SPELLLOGMISS" && r.d.caster === me) for (const m of r.d.misses) misses.push([r.d.spell, m.reason]);
    else if (r.kind === "SMSG_SPELL_GO" && r.d.caster === me) for (const m of r.d.misses) misses.push([r.d.spell, m.reason]);
  }
  return { ...(amounts.length ? { amounts } : {}), ...(misses.length ? { misses } : {}), ...(energize.length ? { energize } : {}) };
};

async function capture(key: string, only: readonly number[] | undefined): Promise<void> {
  const cls = key.split(":")[0]!, race = CLASS_RACES[cls]![0]!, t0 = performance.now();
  const { h, buffs } = await prepare(key, race);
  const path = `tests/fixtures/kits/${key.replaceAll(":", "-")}.json`;
  const stats = statsOf(h);
  const out: KitFixture = only && existsSync(path) ? { ...JSON.parse(readFileSync(path, "utf8")) as KitFixture, buffs, stats } : { key, race, read: new Date().toISOString().slice(0, 10), buffs, stats, spells: {} };
  const role = key.split(":")[1]!, near = role === "tank" || role === "melee";
  // The dummy is put where the character stands; the character then steps back from it.
  const x = SPOT.x;
  // A run that was cut off leaves its dummy there; an area spell would hit it too.
  for (const old of h.ofEntry(DUMMY)) { h.select(old); h.say(".npc delete"); await h.settle(); }
  await h.until(() => h.ofEntry(DUMMY).length === 0, 5000, "the old dummies gone");
  h.say(`.npc add temp ${DUMMY}`);
  await h.until(() => h.ofEntry(DUMMY).length > 0, 5000, "the dummy");
  let dummy = h.ofEntry(DUMMY).at(-1)!, low = false;
  let distance = -1, front = false;
  const stand = async (d: number): Promise<void> => { if (distance !== d || front) { await h.go(front ? x + d : x - d, SPOT.y, SPOT.z + 0.3, SPOT.map, front ? Math.PI : 0); distance = front ? -1 : d; } };
  const held = new Set(buffs), cheats = { casttime: false, cooldown: false, power: false };
  const cheat = (want: Partial<typeof cheats>): void => { for (const [k, v] of Object.entries(want) as [keyof typeof cheats, boolean][]) if (cheats[k] !== v) { h.say(`.cheat ${k} ${v ? "on" : "off"}`); cheats[k] = v; } };
  /** Both back to the start: the character's other auras off and its own on again, the dummy's all off, full health and power. */
  const clean = async (): Promise<void> => {
    for (let round = 0; round < 3; round++) {
      h.select(h.guid);
      // The cooldown cheat leaves a category's cooldown (Recklessness after Shield Wall, a stance after a stance).
      if (round === 0) h.say(".cooldown");
      const now = h.aurasOf(h.guid).map((a) => a.spell);
      for (const id of now) if (!held.has(id)) h.say(`.unaura ${id}`);
      for (const id of buffs) if (!now.includes(id)) h.say(`.aura ${id}`);
      h.select(dummy);
      if (low) for (const a of h.aurasOf(dummy)) { if (a.spell !== LOW.root) h.say(`.unaura ${a.spell}`); }
      else if (h.aurasOf(dummy).length > 0) h.say(".unaura all");
      await h.settle();
      const left = h.aurasOf(h.guid).filter((a) => !held.has(a.spell));
      if (left.length === 0 && h.aurasOf(dummy).length <= (low ? 1 : 0)) return;
    }
  };
  const failed = (spell: number, from: number) => h.rows.slice(from).find((r) => r.kind === "SMSG_CAST_FAILED" && r.d.spell === spell);
  const gone = (spell: number, from: number) => h.rows.slice(from).find((r) => r.kind === "SMSG_SPELL_GO" && r.d.caster === h.guid && r.d.spell === spell);
  const order = [...(KITS[key] ?? [])].filter((id) => !only || only.includes(id)).sort((a, b) => Number(summons(recordOf(a))) - Number(summons(recordOf(b))));
  order.sort((a, b) => Number(needsLow(recordOf(a))) - Number(needsLow(recordOf(b))));
  // The poisoned weapons last: no other spell's capture has them.
  order.sort((a, b) => Number(!!GIVEN[a]) - Number(!!GIVEN[b]));
  const spawnLow = async (): Promise<void> => {
    h.select(dummy); h.say(".npc delete"); await h.settle();
    h.select(h.guid); h.say(".cheat god on");
    await h.go(x, SPOT.y, SPOT.z + 0.3, SPOT.map, 0); distance = -1;
    h.say(`.npc add temp ${LOW.entry}`);
    await h.until(() => h.ofEntry(LOW.entry).length > 0, 5000, "the creature for the execute spells");
    dummy = h.ofEntry(LOW.entry).at(-1)!; low = true;
    h.select(dummy); h.say(`.aura ${LOW.root}`, `.damage ${LOW.damage}`);
    await h.settle(); await sleep(600);
  };
  const send = (id: number): void => {
    const r = recordOf(id);
    if (isGround(r)) h.cast(id, undefined, { x, y: SPOT.y, z: SPOT.z });
    else h.cast(id, atEnemy(r) ? dummy : h.guid);
  };
  for (const id of order) {
    const r = recordOf(id), pre = before(key, id);
    if (GIVEN[id]) for (const hand of [15, 16]) {
      const had = new Set(h.ofEntry(POISON.item));
      cheat({ casttime: true, cooldown: true });
      h.select(h.guid); h.say(`.additem ${POISON.item}`);
      await h.until(() => h.ofEntry(POISON.item).some((g) => !had.has(g) && h.packSlot(g) >= 0), 5000, "the poison");
      const from = h.rows.length;
      h.useOnItem(h.ofEntry(POISON.item).find((g) => !had.has(g))!, POISON.use, h.guidAt(h.guid, FIELD.inventory + 2 * hand));
      await h.until(() => !!gone(POISON.use, from) || !!failed(POISON.use, from), 5000, "the poison on the weapon");
      const no = failed(POISON.use, from); if (no && no.kind === "SMSG_CAST_FAILED") throw new Error(`the poison is refused (${no.d.result})`);
      await h.settle();
    }
    const run: SpellRun = { name: r.name, distance: 0, pre: [...pre], samples: [], mine: [], theirs: [] };
    front = FRONT.has(id);
    if (needsLow(r)) { if (!low) await spawnLow(); run.low = true; }
    const mine = new Map<number, [number, number, number]>(), theirs = new Map<number, [number, number, number]>();
    // The longest duration seen: diminishing returns shorten a repeated stun or root.
    const note = (): void => {
      for (const a of h.aurasOf(h.guid)) if (!held.has(a.spell)) mine.set(a.spell, [a.spell, Math.max(a.stacks, mine.get(a.spell)?.[1] ?? 0), Math.max(a.maxDuration, mine.get(a.spell)?.[2] ?? 0)]);
      for (const a of h.aurasOf(dummy)) if (a.caster === h.guid) theirs.set(a.spell, [a.spell, Math.max(a.stacks, theirs.get(a.spell)?.[1] ?? 0), Math.max(a.maxDuration, theirs.get(a.spell)?.[2] ?? 0)]);
    };
    const one = async (wait: number, plain = false): Promise<Sample> => {
      cheat({ power: true, cooldown: true, casttime: true });
      await clean();
      // Stealth, Charge and Sap need the fight over (S l.6008–6009).
      if (pre.some((p) => p === 1784 || p === 5215) || (r.attributes & 0x10000000) !== 0) { h.select(h.guid); h.say(".combatstop"); h.select(dummy); await h.settle(); }
      for (const p of pre) { const from = h.rows.length; send(p); await h.until(() => !!gone(p, from) || !!failed(p, from), 3000, `${p} before ${id}`); await sleep(60); }
      for (const g of GIVEN[id] ?? []) {
        // The poison rolls its proc: the builder again until one stack is there (two from one Mutilate: off and again).
        const stacks = () => h.aurasOf(dummy).find((a) => a.spell === g && a.caster === h.guid)?.stacks ?? 0;
        for (let i = 0; i < 25 && stacks() !== 1; i++) {
          if (stacks() > 1) { h.select(dummy); h.say(`.unaura ${g}`); await h.settle(); }
          const from = h.rows.length;
          for (const p of pre) { send(p); await h.until(() => !!gone(p, from) || !!failed(p, from), 3000, `${p} for ${g}`); }
          await sleep(60); await h.settle();
        }
        if (stacks() !== 1) throw new Error(`not one stack of ${g} at the dummy`);
      }
      // What those casts set off (a trinket's attack power) is not the spell's.
      const procs = pre.length && !keeps(id, pre) ? h.aurasOf(h.guid).filter((a) => !held.has(a.spell) && !pre.includes(a.spell)) : [];
      if (procs.length) { h.select(h.guid); h.say(...procs.map((a) => `.unaura ${a.spell}`)); h.select(dummy); await h.settle(); }
      // A shard for each cast that takes one: the bags do not hold enough for a spell's 25.
      if (SHARD_SPELLS.has(id)) { h.select(h.guid); h.say(".additem 6265 1"); h.select(dummy); await h.settle(); }
      const fill = FILL[r.cast?.powerType ?? 0];
      if (plain || id === EXECUTE || id === FEROCIOUS_BITE) {
        if (fill) { h.select(h.guid); h.say(fill); h.select(dummy); }
        if (plain) cheat({ power: false, casttime: false });
        await h.settle();
      }
      const from = h.rows.length, cp = h.comboPoints, power = FIELD.power1 + (r.cast?.powerType ?? 0), had = h.me(power);
      if (onNextSwing(r)) h.attack(dummy);
      send(id);
      let answered = true;
      await h.until(() => !!gone(id, from) || !!failed(id, from), plain || onNextSwing(r) ? 11_000 : 2500, "the cast").catch(() => { answered = false; });
      if (onNextSwing(r)) h.stopAttack();
      const no = failed(id, from);
      if (!answered || (no && no.kind === "SMSG_CAST_FAILED" && !gone(id, from))) return { fail: no && no.kind === "SMSG_CAST_FAILED" ? no.d.result : -1 };
      const go = gone(id, from)!;
      if (plain && go.kind === "SMSG_SPELL_GO") {
        const start = h.rows.slice(from).find((x) => x.kind === "SMSG_SPELL_START" && x.d.caster === h.guid && x.d.spell === id);
        run.plain = { castMs: start?.kind === "SMSG_SPELL_START" ? start.d.castMs : 0, before: had, after: go.d.power ?? h.me(power), max: h.me(power + 8) };
      }
      const fly = (r.cast?.speed ?? 0) > 0 ? distance / r.cast!.speed * 1000 + 120 : 0;
      await sleep(Math.max(wait, fly + 60));
      await h.settle();
      note();
      const rows = h.rows.slice(from);
      h.cancelChannel();
      if (process.env["PARITY_ROWS"]) for (const r of rows) console.log(`    ${JSON.stringify(r, (_, v: unknown) => (typeof v === "bigint" ? String(v) : v))}`);
      if (id === AUTO_SHOT) h.session.send(OPCODES.CMSG_CANCEL_AUTO_REPEAT_SPELL);
      return { ...(cp && (cls === "rogue" || cls === "druid") ? { cp } : {}), ...mineOf(rows, h.guid) };
    };
    // The distance: at the dummy for the close ones, 12 yd for the rest; the other one when the server refuses the first.
    // LOW's creature reaches 20 yd (creature_model_info 28817), and a shot's minimum range begins after it (Kill Shot: TOO_CLOSE).
    await stand(near || (r.cast?.range ?? 0) <= 5 && atEnemy(r) ? 3 : low && (r.cast?.range ?? 0) > 35 ? 35 : 12);
    let first = await one(120, true);
    if (first.fail === SPELL_CAST_RESULTS.SPELL_FAILED_NO_POWER) first = await one(120);
    // A finisher whose builder missed (Envenom after Mutilate).
    for (let i = 0; i < 4 && first.fail === SPELL_CAST_RESULTS.SPELL_FAILED_NO_COMBO_POINTS; i++) first = await one(120, true);
    if (first.fail !== undefined) { await stand(distance === 3 ? 12 : 3); const again = await one(120, true); if (again.fail === undefined) first = again; else await stand(near ? 3 : 12); }
    run.distance = front ? 3 : distance;
    run.samples.push(first);
    if (first.fail === undefined) {
      const length = Math.max(r.cast?.duration ?? 0, 0), ticks = periodic(r);
      if (ticks) for (let i = 0; i < 2; i++) run.samples.push(await one(Math.min(length > 0 ? length + 300 : 3500, 9500)));
      const direct = run.samples.some((s) => s.amounts?.some((a) => a[3] === 0) || s.misses);
      for (let i = 0; i < (direct ? onNextSwing(r) ? 9 : 24 : 2); i++) {
        let next = await one(60);
        // LOW's creature has walked up to the hunter.
        if (low && next.fail === SPELL_CAST_RESULTS.SPELL_FAILED_TOO_CLOSE) { await stand(35); next = await one(60); }
        run.samples.push(next);
      }
    }
    run.mine = [...mine.values()].sort((a, b) => a[0] - b[0]); run.theirs = [...theirs.values()].sort((a, b) => a[0] - b[0]);
    out.spells[id] = run;
    h.rows.length = 0;
    if (process.env["PARITY_STEPS"]) console.log(`  ${((performance.now() - t0) / 1000).toFixed(1)} s ${id} ${r.name}: ${run.samples.length} casts, ${JSON.stringify(run.samples.at(-1))}`);
  }
  mkdirSync("tests/fixtures/kits", { recursive: true });
  writeFileSync(path, `${JSON.stringify(out, (_, v: unknown) => (typeof v === "number" ? Number(v.toPrecision(9)) : v)).replaceAll(/("\d+":\{"name")/g, "\n$1")}\n`);
  const runs = Object.values(out.spells), bad = Object.entries(out.spells).filter(([, s]) => s.samples[0]?.fail !== undefined);
  console.log(`${key}: ${runs.length} spells, ${runs.reduce((a, s) => a + s.samples.length, 0)} casts in ${((performance.now() - t0) / 1000).toFixed(0)} s; refused: ${bad.map(([id, s]) => `${id} ${s.name} (${s.samples[0]!.fail})`).join(", ") || "none"}`);
  h.select(dummy);
  h.say(".npc delete");
  await h.settle();
  await h.logout();
  h.close();
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) {
  const args = process.argv.slice(2), at = args.indexOf("--only"), only = at >= 0 ? args.splice(at, 2)[1]!.split(",").map(Number) : undefined;
  const keys = args.length ? args : Object.keys(SPECS);
  takeLock("parity-kit");
  try {
    // A killed run keeps the account busy for a minute or two: a file `wotlk-parity.stop` in the OS temp folder ends it after the spec at hand.
    const stop = join(tmpdir(), "wotlk-parity.stop");
    for (const key of keys) if (!existsSync(stop)) await capture(key, only).catch(async (e: unknown) => { console.log(`${key}: FAILED ${e instanceof Error ? e.message : String(e)}`); await open?.logout().catch(() => undefined); open?.close(); });
    const h = await Headless.login(), lab = (await h.session.characters()).find((c) => c.name === NAME);
    if (lab) await h.session.deleteCharacter(lab.guid);
    h.close();
  } finally { releaseLock(); }
  process.exit(0);
}
