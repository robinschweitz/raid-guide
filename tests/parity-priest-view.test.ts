// The priest view's own check (stage S7b, docs/superpowers/plans/2026-12-07-disc-priest-s7b.md Task 12 Step 3). The view
// (tests/parity-priest-view.ts) holds each unit's auras from the log's aura updates (slots, stacks, charges: the stack byte, SA
// l.211–213), each member's health and power from the update values, and Paritypri's sheet. A view can drift from what it reads, so the
// engine's runner plays a fixed sequence in priestLab (tests/priest-helpers.ts) and its stream is written as the server writes it:
// - a go per `spell` event, a heal log per heal (a periodic log for a tick), an energize log per power gain, an attacker state update per
//   white swing with its absorb;
// - a channel start when the priest's cast enters its channel (CASTING) and a channel update 0 when it leaves (S l.5364–5405);
// - an SMSG_AURA_UPDATE per changed slot at the end of each ms, after that ms's logs (the server sends its aura updates at the end of an
//   update);
// - the update values of every unit each 10 ms, at the end of the ms.
// At each heal the view's auras, health and power must be the lab's then, and the folds must give the engine's Prayer of Mending chain
// and channels. A difference is the view's (or the folds') error, not the engine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Aura, Unit, World } from "../src/engine/types.ts";
import { step } from "../src/engine/world.ts";
import { procOf, recordOf } from "../src/engine/spells/data.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { Decider } from "../src/engine/spells/runner.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, priestLab } from "./priest-helpers.ts";
import { AURA, SPELL, type PriFixture, type PriPacket } from "../tools/parity-priest.ts";
import { auraIntervals, channelRuns, pomChains, type FoldPacket } from "../tools/parity-priest-folds.ts";
import { PriView } from "./parity-priest-view.ts";

const PRI = "0x000000000000006c", TANK = "0x00000000000000f1", ROGUE = "0x00000000000000f2", DUMMY = "0xf1300079aa000001";
const BASE = 30_000_000;
const AUTO_ATTACK = 6603;
const END = 30_000;

type Snap = { auras: Aura[]; hp: number; maxHp: number; power: number | undefined };
/** One unit's auras as compared: spell, its caster's GUID, stacks, charges. */
type Seen = { spell: number; caster: string; stacks: number; charges: number };
const seenOf = (auras: readonly Aura[], guid: (id: number) => string, skip: (spell: number) => boolean): Seen[] =>
  auras.filter((a) => !skip(a.spell)).map((a) => ({ spell: a.spell, caster: guid(a.source), stacks: a.stacks ?? 1, charges: a.charges ?? 0 }))
    .sort((a, b) => a.spell - b.spell || a.caster.localeCompare(b.caster));

/**
 * The lab: PW:S at the tank, PoM at the tank, Penance at the rogue, Flash Heal at the rogue, a second PW:S at the rogue, Divine Hymn, at
 * 1 ms steps for 30 s; the dummy's swing at the tank every 1 500 ms (the first breaks the shield; PoM jumps on the hits) and at the
 * rogue every 1 700 ms from 4 s on. Valdris is on the runner (priestLab's `runnerTank`): a model holder raises no taken procs, so PoM
 * jumps from him and stops at the rogue, a model.
 */
function lab(): { world: World; priest: Unit; tank: Unit; model: Unit; snapshots: Map<number, Map<string, Snap>>; fixture: PriFixture; jumps: { from: string; to: string; t: number }[]; firstPom: string | undefined; channels: { spell: number; start: number; end: number | null }[] } {
  let decide: Decider = () => null;
  const lab = priestLab((w, u, at) => decide(w, u, at), { enable: true, full: true, seed: 5, runnerTank: true });
  const { world, priest, tank, model, dummy, systems } = lab;
  decide = byPriest(priest, castSequence([
    { spell: SPELL.shield, target: tank.id }, { spell: SPELL.mending, target: tank.id }, { spell: SPELL.penance, target: model.id },
    { spell: SPELL.flashHeal, target: model.id }, { spell: SPELL.shield, target: model.id }, { spell: SPELL.divineHymn, target: priest.id },
  ]));
  world.step = 1;
  const g = (id: number): string => (id === priest.id ? PRI : id === tank.id ? TANK : id === model.id ? ROGUE : id === dummy.id ? DUMMY : `0x${(0xf130000000000000n + BigInt(id)).toString(16)}`);
  const packets: PriPacket[] = [];
  const push = (t: number, opcode: string, d: unknown) => packets.push({ seq: packets.length + 1, at: BASE + t, serverAt: BASE + t, opcode, d, run: 0 });
  const people = [priest, tank, model];
  const slots = new Map<number, Map<string, number>>(), shown = new Map<number, Map<string, string>>();
  const snapshots = new Map<number, Map<string, Snap>>();
  const jumps: { from: string; to: string; t: number }[] = [];
  let firstPom: string | undefined;
  const channels: { spell: number; start: number; end: number | null }[] = [];
  let channel: { spell: number; start: number; end: number | null } | null = null;
  let read = 0;
  while (world.time < END) {
    step(world, systems);
    const t = world.time;
    if (t % 1500 === 0 && tank.alive) creatureSwing(world, dummy, tank, 9000, t);
    if (t >= 4000 && t % 1700 === 0 && model.alive) creatureSwing(world, dummy, model, 2500, t);
    for (; read < world.events.length; read++) {
      const ev = world.events[read]!;
      if (ev.e === "spell") {
        push(ev.t, "SMSG_SPELL_GO", { caster: g(ev.unit), spell: ev.spell, time: BASE + ev.t, hits: ev.target === null ? [] : [g(ev.target)], misses: [], power: null });
        if (ev.unit === priest.id && ev.spell === SPELL.mending && ev.target !== null) firstPom ??= g(ev.target);
        // A jump's visual is the holder's (SAE l.7083); the cast's own 41637 from the priest is not a jump.
        if (ev.spell === 41637 && ev.target !== null && ev.unit !== priest.id) jumps.push({ from: g(ev.unit), to: g(ev.target), t: ev.t });
      } else if (ev.e === "heal") {
        const heal = ev.amount + (ev.overheal ?? 0);
        if (ev.tick) push(ev.t, "SMSG_PERIODICAURALOG", { target: g(ev.unit), caster: g(ev.source), spell: ev.spell, entry: { kind: "heal", aura: 8, heal, overheal: ev.overheal ?? 0, absorbed: 0, crit: !!ev.crit } });
        else push(ev.t, "SMSG_SPELLHEALLOG", { target: g(ev.unit), caster: g(ev.source), spell: ev.spell, heal, overheal: ev.overheal ?? 0, absorbed: 0, crit: !!ev.crit });
      } else if (ev.e === "power" && ev.amount > 0) {
        push(ev.t, "SMSG_SPELLENERGIZELOG", { target: g(ev.unit), caster: g(ev.source), spell: ev.spell, power: 0, amount: ev.amount });
      } else if (ev.e === "damage" && ev.spell === AUTO_ATTACK) {
        const absorbed = ev.absorbed ?? 0;
        push(ev.t, "SMSG_ATTACKERSTATEUPDATE", { hitInfo: absorbed ? (ev.amount === 0 ? 0x20 : 0x40) : 0, attacker: g(ev.source), target: g(ev.unit), damage: ev.amount, overkill: 0,
          parts: [], state: 1, blocked: ev.blocked ?? 0, outcome: ev.crit ? "crit" : "normal", absorbed, resisted: 0 });
      }
    }
    // The channel: its start when the cast enters CASTING, its end (update 0) when it leaves (S l.5364–5405).
    const casting = casterState(priest)!.casting;
    const now = casting?.channel === "casting" ? casting.spell : null;
    if (channel && (now === null || now !== channel.spell)) { push(t, "MSG_CHANNEL_UPDATE", { caster: PRI, left: 0 }); channel.end = BASE + t; channel = null; }
    if (now !== null && !channel) {
      channel = { spell: now, start: BASE + t, end: null };
      channels.push(channel);
      push(t, "MSG_CHANNEL_START", { caster: PRI, spell: now, duration: casting!.ends - t });
    }
    // The aura updates at the end of the ms: each changed (spell, caster) of each unit in its own slot, its stack byte the stacks of a
    // StackAmount aura or the charges of one without (SA l.211–213).
    for (const unit of people) {
      const map = slots.get(unit.id) ?? new Map<string, number>(), was = shown.get(unit.id) ?? new Map<string, string>();
      slots.set(unit.id, map); shown.set(unit.id, was);
      const live = new Map<string, Aura>();
      for (const a of unit.auras) live.set(`${a.spell}/${a.source}`, a);
      for (const [key, slot] of [...map]) if (!live.has(key)) { push(t, "SMSG_AURA_UPDATE", { unit: g(unit.id), auras: [{ slot, spell: 0 }] }); map.delete(key); was.delete(key); }
      for (const [key, a] of live) {
        const stackAmount = recordOf(a.spell)?.cast?.stackAmount ?? 0;
        const byte = stackAmount > 1 ? a.stacks ?? 1 : procOf(a.spell)?.charges ? a.charges ?? 0 : 0;
        const text = `${byte} ${a.since} ${a.until}`;
        if (was.get(key) === text) continue;
        let slot = map.get(key);
        if (slot === undefined) { const used = new Set(map.values()); slot = 0; while (used.has(slot)) slot++; map.set(key, slot); }
        was.set(key, text);
        const duration = a.until === Infinity ? 0 : a.until - t;
        push(t, "SMSG_AURA_UPDATE", { unit: g(unit.id), auras: [{ slot, spell: a.spell, flags: 0x01 | 0x20, level: 80, stacks: byte, caster: g(a.source), maxDuration: a.max ?? duration, duration }] });
      }
    }
    // The update values each 10 ms (Map::SendObjectUpdates at the update's end, Map.cpp l.1730).
    if (t % 10 === 0) {
      push(t, "SMSG_UPDATE_OBJECT", { units: people.map((u) => ({ guid: g(u.id), health: u.hp, maxHealth: u.maxHp,
        ...(u.power !== undefined && casterState(u)?.powerType === 0 ? { mana: u.power, maxMana: u.maxPower } : {}) })) });
    }
    snapshots.set(t, new Map(people.map((u) => [g(u.id), { auras: u.auras.map((a) => ({ ...a })), hp: u.hp, maxHp: u.maxHp, power: u.power }])));
  }
  if (channel) channel.end = null;
  const member = (u: Unit, guid: string, power: "mana" | "runic" | "energy", role: "priest" | "tank" | "other") =>
    ({ name: u.name, guid, cls: u.cls!, group: 1 as const, role, power, pos: { x: u.pos.x, y: u.pos.y, z: 0 } });
  const fixture: PriFixture = {
    source: "the engine's runner (tests/parity-priest-view.test.ts)", taken: "", capture: "raid", commits: { azerothcore: "", playerbots: "" },
    config: { mapUpdateInterval: 10, minWorldUpdateTime: 1, manaRate: 1, spellQueue: true, spellQueueWindow: 400 }, player: PRI,
    members: [member(priest, PRI, "mana", "priest"), member(tank, TANK, "runic", "tank"), member(model, ROGUE, "energy", "other")],
    units: [{ entry: 31146, guid: DUMMY, role: "npc" }], buffs: [], gear: {},
    clock: { offset: 0, jitter: 0 }, clocks: [{ run: 0, offset: 0, jitter: 0, driftPerHour: 0 }],
    segments: [{ kind: "round", run: 0, fromAt: BASE, toAt: BASE + END, from: BASE, to: BASE + END }],
    refusals: [], commands: [], probes: [], positions: [], packets, counts: {}, wanted: { choice: "lab" },
  };
  return { world, priest, tank, model, snapshots, fixture, jumps, firstPom, channels };
}

const theLab = lab();

test("the view of the runner's own stream: at each heal the target's auras (caster, stacks, charges), health and Paritypri's mana are the lab's (Step 3)", () => {
  const { priest, tank, model, snapshots, fixture } = theLab;
  const view = new PriView(fixture);
  const labGuid = (id: number) => (id === priest.id ? PRI : id === tank.id ? TANK : id === model.id ? ROGUE : DUMMY);
  const viewGuid = (id: number) => view.guidOf(id) ?? "?";
  let n = 0;
  const spells = new Set<number>();
  for (const [i, p] of fixture.packets.entries()) {
    const heal = p.opcode === "SMSG_SPELLHEALLOG" || (p.opcode === "SMSG_PERIODICAURALOG" && (p.d as { entry: { kind: string } }).entry.kind === "heal");
    if (!heal) continue;
    const t = p.serverAt - BASE, target = (p.d as { target: string }).target;
    const before = snapshots.get(t - 1)?.get(target);
    // The last update values before the packet: the ms before's when t is a multiple of 10 (its own come after its logs).
    const u = t % 10 === 0 ? t - 10 : t - (t % 10);
    const values = snapshots.get(u);
    if (!before || !values) continue;
    const unit = view.unitAt(target, i);
    const sheetAura = (spell: number) => target === PRI && (view.priAt(i).sheet?.auras.includes(spell) ?? false);
    assert.deepEqual(seenOf(unit.auras, viewGuid, sheetAura), seenOf(before.auras, labGuid, sheetAura), `packet ${i} at ${t} ms: the auras of ${target}`);
    assert.deepEqual([unit.hp, unit.maxHp], [values.get(target)!.hp, values.get(target)!.maxHp], `packet ${i} at ${t} ms: the health of ${target}`);
    assert.equal(view.priAt(i).power, values.get(PRI)!.power, `packet ${i} at ${t} ms: Paritypri's mana`);
    for (const a of before.auras) spells.add(a.spell);
    n++;
  }
  console.log(`heals compared: ${n}; auras seen on the healed: ${[...spells].sort((a, b) => a - b).join(" ")}`);
  assert.ok(n >= 10, `${n}`);
  // The sequence must reach what the view reads: Weakened Soul, PoM's charges, Inner Fire's charges on her (when she is healed).
  for (const id of [AURA.weakenedSoul, AURA.prayerOfMending]) assert.ok(spells.has(id), `aura ${id} never held by a healed unit`);
});

test("the folds of the runner's own stream give the engine's Prayer of Mending chain and its channels (Step 3)", () => {
  const { fixture, jumps, firstPom, channels, snapshots } = theLab;
  const packets = fixture.packets as FoldPacket[];
  const lives = auraIntervals(packets);
  const [chain] = pomChains(lives, packets, PRI, 20);
  assert.ok(chain && firstPom, "a Prayer of Mending chain");
  const holders = [firstPom!, ...jumps.map((j) => j.to)];
  assert.deepEqual(chain!.links.map((l) => l.holder), holders.slice(0, chain!.links.length), "the holders");
  assert.ok(chain!.links.length >= 2, `${chain!.links.length} links: no jump`);
  for (const l of chain!.links) {
    const held = snapshots.get(l.appliedAt - BASE)?.get(l.holder)?.auras.find((a) => a.spell === AURA.prayerOfMending);
    assert.equal(l.charges, held?.charges, `the charges on ${l.holder} at ${l.appliedAt - BASE} ms`);
  }
  assert.deepEqual(channelRuns(packets, PRI).map((r) => [r.spell, r.startAt, r.endAt]), channels.map((c) => [c.spell, c.start, c.end]));
  assert.ok(channels.length >= 2, `channels: ${JSON.stringify(channels)}`);
  console.log(`PoM holders: ${chain!.links.map((l) => `${l.holder.slice(-2)}×${l.charges}`).join(" → ")}; channels: ${channels.map((c) => `${c.spell} ${c.start - BASE}–${c.end === null ? "open" : c.end - BASE}`).join(", ")}`);
});
