// The replay of the Restoration Druid's reference captures checked against the engine's own runner (stage S3b,
// docs/superpowers/plans/2026-11-25-resto-druid-s3b.md Task 9 Step 3): the replay (tests/parity-druid-view.ts) launches the logged
// casts itself and searches each draw's decision from the logged heals, and either can drift from the runner. So the runner plays a
// round of the capture's program in a lab of the capture's shape (Paritydru, nine members in two groups, two NPCs with the tank on
// their lists, the NPCs' swings at the tank), its stream is converted into a capture of the server's packets (the converter below),
// the replay runs on that capture, and its heal log, mana values and threat values must equal the runner's own, in order. A
// difference is the replay's error, not the engine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, step } from "../src/engine/world.ts";
import { addThreat, expireAuras } from "../src/engine/combat.ts";
import { canCast, casterState, enableCaster, spellRunner, type CasterState, type Decider } from "../src/engine/spells/runner.ts";
import { procMelee } from "../src/engine/spells/procs.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";
import { GLYPHS, SPELL, TREE, type DruidFixture, type DruidPacket } from "../tools/parity-druid.ts";
import { guidText } from "../tools/parity-dk.ts";
import { DruidReplay, DruidView, MANA, RAID, SHEET_BUFFS, toleranceOf, manaToleranceOf, TREE_PASSIVE } from "./parity-druid-view.ts";
import { formAreasOf } from "./druid-helpers.ts";

/** The converted capture's server time of the lab's 0 ms (any value: the replay works on differences). */
const BASE = 40_000_000;
const PLAYER = guidText(0x6an);
/** The lab's raid in the capture's order and groups (tools/parity-druid.ts GROUPS): Paritydru, the tank, three more of group 1, five of group 2. */
const MEMBERS: { name: string; cls: string; group: 1 | 2; role: "druid" | "tank" | "other" }[] = [
  { name: "Paritydru", cls: "druid", group: 1, role: "druid" }, { name: "Zalnatol", cls: "warrior", group: 1, role: "tank" },
  { name: "Durgur", cls: "paladin", group: 1, role: "other" }, { name: "Stalorent", cls: "priest", group: 1, role: "other" },
  { name: "Almaamanar", cls: "mage", group: 1, role: "other" }, { name: "Ocnan", cls: "hunter", group: 2, role: "other" },
  { name: "Teresa", cls: "rogue", group: 2, role: "other" }, { name: "Stellena", cls: "warlock", group: 2, role: "other" },
  { name: "Kalexand", cls: "deathknight", group: 2, role: "other" }, { name: "Yegos", cls: "druid", group: 2, role: "other" },
];
const GUIDS = MEMBERS.map((_, k) => (k === 0 ? PLAYER : guidText(BigInt(0x40 + k))));
const NPCS = [guidText(0xf130008056000001n), guidText(0xf130008056000002n)];
/** The members' places (yd), Paritydru at 0: a stack within 8 yd, as the capture's. */
const PLACES = [[0, 0], [-0.3, 1.7], [0.2, 6.7], [0.4, 0.3], [0.5, -1.3], [-0.2, 3], [2.8, 1.5], [2.5, -6.3], [2.8, -1.1], [-1.3, -2.6]] as const;
/** The members' maxima and their shares of it at the start (distinct, as the hurt plan's). */
const MAX = [0, 52000, 40000, 22000, 21000, 26000, 25000, 18000, 30000, 22000];
const SHARE = [1, 0.3, 0.46, 0.54, 0.62, 0.7, 0.78, 0.86, 0.9, 1];

/** A round of the capture's program (tools/parity-druid.ts nextRound), by unit id: the tank 1, group 1's 3, group 2's 6, the lowest. */
const PROGRAM: { spell: number; target: number }[] = [
  { spell: SPELL.lifebloom, target: 1 }, { spell: SPELL.lifebloom, target: 1 }, { spell: SPELL.lifebloom, target: 1 },
  { spell: SPELL.rejuvenation, target: 3 }, { spell: SPELL.regrowth, target: 3 }, { spell: SPELL.nourish, target: 3 },
  { spell: SPELL.swiftmend, target: 3 }, { spell: SPELL.wildGrowth, target: 6 }, { spell: SPELL.healingTouch, target: 1 },
  { spell: SPELL.naturesSwiftness, target: 0 }, { spell: SPELL.healingTouch, target: 2 }, { spell: SPELL.nourish, target: 1 },
  { spell: SPELL.rejuvenation, target: 1 }, { spell: SPELL.regrowth, target: 1 }, { spell: SPELL.nourish, target: 1 },
  { spell: SPELL.barkskin, target: 0 }, { spell: SPELL.tranquility, target: 0 }, { spell: SPELL.healingTouch, target: 1 },
  { spell: SPELL.innervate, target: 0 }, { spell: SPELL.healingTouch, target: 1 }, { spell: SPELL.healingTouch, target: 5 },
];

function sequence(spells: readonly { spell: number; target: number }[]): Decider {
  let next = 0;
  return (w, u, at) => {
    if (next >= spells.length) return null;
    const intent = spells[next]!;
    if (canCast(w, u, intent, at) !== null) return null;
    next++;
    return intent;
  };
}

/** The capture's frame of the lab: one round segment with the form and the premade's glyphs, the lab's raid and places. */
function skeleton(packets: DruidPacket[]): DruidFixture {
  return {
    source: "the engine's runner (tests/parity-druid-view.test.ts)", taken: "", commits: { azerothcore: "", playerbots: "", training: "" },
    config: { manaRate: 1, mapUpdateInterval: 10, minWorldUpdateTime: 1 }, player: PLAYER,
    members: MEMBERS.map((m, k) => ({ guid: GUIDS[k]!, name: m.name, cls: m.cls, group: m.group, role: m.role })), npcs: [...NPCS],
    positions: [{ serverAt: BASE, pageAt: 0, run: 0, at: Object.fromEntries([...MEMBERS.map((_, k) => [GUIDS[k]!, { x: PLACES[k]![0], y: PLACES[k]![1], z: 0 }]), ...NPCS.map((n) => [n, { x: 0.5, y: 0.5, z: 0 }])]) }],
    clock: { offset: 0, jitter: 0 }, clocks: [{ run: 0, offset: 0, jitter: 0, driftPerHour: 0 }],
    segments: [{ kind: "round", round: 0, run: 0, fromAt: 0, toAt: 70_000, from: BASE, to: BASE + 70_000, buffs: [TREE.form, TREE.aura, ...SHEET_BUFFS], glyphs: [...GLYPHS] }],
    damages: [], hurtSkips: [], refusals: [], packets, rows: [],
    counts: { casts: 0, heals: 0, ticks: 0, threatUpdates: 0, updateValues: 0, seeds: 0, seedBlooms: 0 }, nourishes: [], wanted: { minutes: 1, choice: "" },
  };
}

/**
 * The lab's run as the server's packets (the decoders' shapes, GUIDs as text), in the stream's order, each at its event's ms: a
 * cast (`spell`) as SMSG_SPELL_GO with its explicit target first; the heal log (casterState.heals) as SMSG_SPELLHEALLOG and heal
 * SMSG_PERIODICAURALOG; `aura` as SMSG_AURA_UPDATE (a slot per aura); at every ms where a member's health changed an update object
 * of every member; the tank's swings as SMSG_ATTACKERSTATEUPDATE (the swing first, then its procs, as the server's DealDamage);
 * Paritydru's mana every 2 000 ms as SMSG_POWER_UPDATE; each NPC's list every 1 000 ms as SMSG_THREAT_UPDATE (uint32 of threat × 100).
 */
function labCapture(): { fixture: DruidFixture; heals: CasterState["heals"]; mana: { t: number; value: number }[]; threat: { t: number; npc: string; value: number }[] } {
  const world = createWorld({ profile: "azerothcore", seed: 7, difficulty: "10n" });
  world.boss = "dummy";
  world.step = 1;
  const sheet = new DruidView(skeleton([{ seq: 0, at: BASE, serverAt: BASE, opcode: "SMSG_POWER_UPDATE", d: { unit: PLAYER, power: 0, value: 0 }, run: 0 }])).sheetAt(0);
  const units = MEMBERS.map((m, k) => addUnit(world, {
    kind: "player", name: m.name, cls: m.cls, role: k === 0 ? "healer" : m.role === "tank" ? "tank" : "ranged", pos: { x: PLACES[k]![0], y: PLACES[k]![1] }, facing: 0, group: m.group,
    ...(k === 0 ? { sheet, maxHp: sheet.maxHealth } : { maxHp: MAX[k]!, hp: Math.trunc(MAX[k]! * SHARE[k]!) }),
  }));
  const npcs = NPCS.map(() => { const n = dummyModule.spawn(world, { x: 0.5, y: 0.5 }, 0); n.ai["script"] = "replay"; return n; });
  const druid = units[0]!;
  enableCaster(druid, 0);
  casterState(druid)!.areaAuras = formAreasOf(druid, 0);
  world.combatStart = 0;
  for (const n of npcs) addThreat(n, units[1]!, 5000, { ignoreModifiers: true });
  const systems = [spellRunner(sequence(PROGRAM)), expireAuras];
  const g = (id: number): string => (id < GUIDS.length ? GUIDS[id]! : NPCS[id - GUIDS.length]!);
  const packets: DruidPacket[] = [];
  const push = (t: number, opcode: string, d: unknown) => packets.push({ seq: packets.length + 1, at: BASE + t, serverAt: BASE + t, opcode, d, run: 0 });
  const slots = new Map<number, ({ spell: number; source: number } | null)[]>();
  const state = casterState(druid)!;
  const values = () => units.slice(1).map((u, k) => ({ guid: GUIDS[k + 1]!, health: u.hp, maxHealth: u.maxHp }));
  const mana: { t: number; value: number }[] = [], threat: { t: number; npc: string; value: number }[] = [];
  push(0, "SMSG_POWER_UPDATE", { unit: PLAYER, power: 0, value: druid.power });
  push(0, "SMSG_UPDATE_OBJECT", { units: values() });
  let heals = 0;
  let health = units.map((u) => u.hp);
  while (world.time < 70_000) {
    step(world, systems);
    const t = world.time;
    if (t % 1500 === 0) {
      const npc = npcs[(t / 1500) % 2]!, tank = units[1]!;
      const damage = 2500;
      push(t, "SMSG_ATTACKERSTATEUPDATE", { hitInfo: 2, attacker: g(npc.id), target: GUIDS[1], damage, overkill: 0, parts: [], state: 1, blocked: 0, outcome: "normal", absorbed: 0, resisted: 0 });
      tank.hp = Math.max(1, tank.hp - damage);
      procMelee(world, npc, tank, 0, { outcome: "normal", damage, blocked: 0 }, 1, t);
    }
    // The events of this ms, in their order; the heal log beside them (a heal's event and its log entry come together).
    let launches = 0;
    for (const ev of world.events) {
      // A go at its exact ms: the launch log's entry of the cast (cast.ts landAll), not the step's stamp.
      if (ev.e === "spell" && ev.unit === druid.id) {
        const launched = state.log.slice(launches).find((x) => x.spell === ev.spell)?.launched ?? t;
        launches = state.log.length;
        push(launched, "SMSG_SPELL_GO", { caster: PLAYER, spell: ev.spell, time: BASE + launched, hits: [g(ev.target ?? druid.id)], misses: [], power: null });
      }
      if (ev.e === "heal" && heals < state.heals.length) {
        const h = state.heals[heals++]!;
        if (h.tick) push(h.at, "SMSG_PERIODICAURALOG", { target: g(h.target), caster: PLAYER, spell: h.spell, entry: { kind: "heal", aura: 8, heal: h.heal, overheal: h.overheal, absorbed: 0, crit: h.crit } });
        else push(h.at, "SMSG_SPELLHEALLOG", { target: g(h.target), caster: PLAYER, spell: h.spell, heal: h.heal, overheal: h.overheal, absorbed: 0, crit: h.crit });
      }
      if (ev.e === "aura") {
        const list = slots.get(ev.unit) ?? [];
        slots.set(ev.unit, list);
        let slot = list.findIndex((s) => s?.spell === ev.spell && s.source === ev.source);
        if (ev.on) {
          if (slot < 0) { slot = list.indexOf(null); if (slot < 0) slot = list.length; }
          list[slot] = { spell: ev.spell, source: ev.source };
          const held = world.units[ev.unit]!.auras.find((a) => a.spell === ev.spell && a.source === ev.source);
          const duration = held && held.until !== Infinity ? held.until - t : 0;
          push(t, "SMSG_AURA_UPDATE", { unit: g(ev.unit), auras: [{ slot, spell: ev.spell, flags: 0, level: 80, stacks: ev.stacks ?? held?.stacks ?? 0, caster: g(ev.source), maxDuration: duration, duration }] });
        } else if (slot >= 0) {
          list[slot] = null;
          push(t, "SMSG_AURA_UPDATE", { unit: g(ev.unit), auras: [{ slot, spell: 0 }] });
        }
      }
    }
    // Heals that wrote no heal event (a gain of 0 at full health).
    while (heals < state.heals.length) {
      const h = state.heals[heals++]!;
      if (h.tick) push(h.at, "SMSG_PERIODICAURALOG", { target: g(h.target), caster: PLAYER, spell: h.spell, entry: { kind: "heal", aura: 8, heal: h.heal, overheal: h.overheal, absorbed: 0, crit: h.crit } });
      else push(h.at, "SMSG_SPELLHEALLOG", { target: g(h.target), caster: PLAYER, spell: h.spell, heal: h.heal, overheal: h.overheal, absorbed: 0, crit: h.crit });
    }
    world.events.length = 0;
    state.log.length = 0;
    const now = units.map((u) => u.hp);
    if (now.some((hp, k) => hp !== health[k])) push(t, "SMSG_UPDATE_OBJECT", { units: values() });
    health = now;
    if (t % 2000 === 0) { push(t, "SMSG_POWER_UPDATE", { unit: PLAYER, power: 0, value: druid.power }); mana.push({ t, value: druid.power! }); }
    if (t % 1000 === 0) for (const n of npcs) {
      const entries = [druid, units[1]!].filter((u) => n.threat[u.id] !== undefined).map((u) => ({ victim: g(u.id), threat: Math.trunc(n.threat[u.id]! * 100) }));
      push(t, "SMSG_THREAT_UPDATE", { unit: g(n.id), highest: null, entries });
      if (n.threat[druid.id] !== undefined) threat.push({ t, npc: g(n.id), value: n.threat[druid.id]! });
    }
  }
  const fixture = skeleton(packets);
  return { fixture, heals: [...state.heals], mana, threat };
}

/** A heal log entry without its time (the replay's world ms equal the lab's: t0 is the lab's 0). */
const strip = (h: { spell: number; target: number; at: number; heal: number; gain: number; overheal: number; crit: boolean; tick: boolean }) =>
  ({ spell: h.spell, target: h.target, at: h.at, heal: h.heal, gain: h.gain, overheal: h.overheal, crit: h.crit, tick: h.tick });

test("the replay of the runner's own round gives the runner's heal log, mana values and threat values, in order (Step 3)", () => {
  const first = labCapture();
  const view = new DruidView(first.fixture);
  const replay = new DruidReplay(view, { t0: BASE }).run();
  // The round reaches every kind the comparisons read: direct heals with crits, ticks, the blooms, Tranquility, Living Seed.
  const spells = new Set(first.heals.map((h) => h.spell));
  for (const id of [SPELL.healingTouch, SPELL.regrowth, SPELL.nourish, SPELL.swiftmend, SPELL.rejuvenation, SPELL.lifebloom, SPELL.wildGrowth, 33778, 48445])
    assert.ok(spells.has(id), `the lab healed with no ${id}`);
  assert.ok(first.heals.some((h) => h.crit && !h.tick), "a crit");
  assert.deepEqual(replay.unmatched, []);
  assert.deepEqual(replay.extra, []);
  // Echoes of Light 71610 is a chance proc (30 %), not the replay's (its head): its logged heal is the log's.
  const ours = (_h: { spell: number }) => true;
  assert.deepEqual(replay.heals.map(strip), first.heals.filter(ours).map(strip));
  // Paritydru's mana at each 2 s packet: the engine's then, before the replay set it.
  const known = replay.mana.slice(1).map((m) => ({ t: m.at, value: m.engine }));
  assert.deepEqual(known, first.mana);
  // The threat: the replay's first value of each NPC is the log's (uint32 of × 100: below 0.01 off the runner's); then each value the
  // runner's within that first truncation.
  assert.equal(replay.threat.length + NPCS.length, first.threat.length);
  for (const x of replay.threat) {
    const want = first.threat.find((y) => y.t === x.at && y.npc === x.npc)!;
    assert.ok(Math.abs(x.engine - want.value) < 0.01, `threat at ${x.at} on ${x.npc}: ${x.engine} for ${want.value}`);
  }
  console.log(`lab: ${first.heals.length} heals (${first.heals.filter((h) => h.crit).length} crits), ${replay.mana.length} mana values, ${replay.threat.length} threat values replayed`);
});

test("the replay's tolerances: one update and the run's jitter; the mana's over that span", () => {
  assert.equal(toleranceOf(RAID()), 10 + 117);
  assert.equal(toleranceOf(MANA()), 10 + 46);
  assert.equal(manaToleranceOf(RAID(), 167.7), Math.ceil(167.7 * 0.127) + 1);
});

test("the view's sheet is the server character's: no Tree of Life passive 5420, the form in the rounds, none in the caster segment", () => {
  const view = new DruidView(MANA());
  const caster = view.capture.segments.find((s) => s.kind === "caster")!;
  const inCaster = view.serverAt.findIndex((t, i) => t > caster.from + 5000 && view.capture.packets[i]!.opcode === "SMSG_SPELL_GO");
  assert.ok(!view.sheetAt(0).auras.includes(TREE_PASSIVE));
  assert.ok(view.sheetAt(0).auras.includes(TREE.form) && view.sheetAt(0).auras.includes(TREE.aura));
  assert.ok(!view.sheetAt(inCaster).auras.includes(TREE.form) && !view.sheetAt(inCaster).auras.includes(TREE.aura) && !view.sheetAt(inCaster).auras.includes(48422));
});
