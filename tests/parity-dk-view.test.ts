// The replay of the Blood DK's reference captures checked against the engine's own runner (stage S2b,
// docs/superpowers/plans/2026-11-24-blood-dk-s2b.md Task 10 Step 3): the replay (tests/parity-dk-view.ts) mirrors cast.ts
// launch's order, and a mirror can drift from the code. So the runner plays the dummy program's spells in a lab, its stream
// is converted into a capture of the server's packets (the converter below), the replay runs on that capture, and the
// events the replay collects must equal the runner's own, in order and at the same ms. A difference is the replay's error,
// not the engine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Unit, World } from "../src/engine/types.ts";
import { step } from "../src/engine/world.ts";
import { RAID_BUFFS } from "../src/engine/character/specs.ts";
import { selectTargets } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import type { StreamEvent } from "../src/engine/stream.ts";
import { DK_KIT, guidText, SPELL, type DkFixture, type DkPacket } from "../tools/parity-dk.ts";
import { castSequence, dkLab, dkSheet, secondDummy } from "./dk-helpers.ts";
import { COLLECTED, DkReplay, DkView, DUMMY, NPC, ofKind, toleranceOf, type GoD } from "./parity-dk-view.ts";

const PLAYER = guidText(0x68n), FIRST = guidText(0xf1300079aa000001n), SECOND = guidText(0xf1300079aa000002n);
/** The converted capture's server time of the lab's 0 ms (any value: the replay works on differences). */
const BASE = 30_000_000;
const AUTO_ATTACK = 6603;

/**
 * The dummy program's spells (tools/parity-dk.ts nextDk at the dummies), in an order that each can follow the one before: the
 * diseases, Pestilence, Death and Decay, Rune Tap, Blood Tap, the strikes, Blood Boil, Empower Rune Weapon, then strikes again.
 */
const PROGRAM = [
  SPELL.icyTouch, SPELL.plagueStrike, SPELL.pestilence, SPELL.deathAndDecay, SPELL.runeTap, SPELL.bloodTap, SPELL.deathStrike,
  SPELL.heartStrike, SPELL.bloodStrike, SPELL.bloodBoil, SPELL.empowerRuneWeapon, SPELL.heartStrike, SPELL.deathStrike, SPELL.heartStrike,
  SPELL.deathStrike, SPELL.bloodStrike, SPELL.heartStrike, SPELL.bloodBoil, SPELL.deathStrike, SPELL.icyTouch, SPELL.plagueStrike,
  SPELL.heartStrike, SPELL.deathStrike, SPELL.heartStrike,
];

/** The lab: Valdris, two dummies, the program for 60 s at 1 ms steps (exact times in the stream), white swings at the first. */
function lab(): { world: World; dk: Unit; units: Unit[] } {
  const { world, dk, dummy, systems } = dkLab(castSequence(PROGRAM), { enable: true, seed: 1 });
  const second = secondDummy(world, { x: 3, y: 2.5 });
  world.step = 1;
  // Below his maximum all along, so that each heal event carries the whole heal (heal.ts healBySpell: what it healed), as the
  // replay's do (it heals at health 1).
  dk.hp = 10_000;
  startAttack(dk, dummy.id, 0);
  while (world.time < 60_000) step(world, systems);
  return { world, dk, units: [dummy, second] };
}

/**
 * The lab's stream as the server's packets (the decoders' shapes, GUIDs as text), in the stream's order, each at its event's ms:
 * - a cast (`spell`) as SMSG_SPELL_GO: its rune list from the `runes` event before it; its hit and miss lists from the engine's
 *   own target selection (cast.ts selectTargets: the lab's layout does not move) less the units its `miss` events name;
 * - a hit (`damage`) as SMSG_SPELLNONMELEEDAMAGELOG, a tick as SMSG_PERIODICAURALOG, a white swing or its miss as
 *   SMSG_ATTACKERSTATEUPDATE, a heal as SMSG_SPELLHEALLOG, an energize as SMSG_SPELLENERGIZELOG;
 * - `powerUpdate` as SMSG_POWER_UPDATE, `runeType` as SMSG_CONVERT_RUNE, `aura` as SMSG_AURA_UPDATE with a slot per aura
 *   (the first free one of the unit; its spell 0 when it goes).
 */
function convert(world: World, dk: Unit, units: Unit[]): DkFixture {
  const guidOf = new Map<number, string>([[dk.id, PLAYER], [units[0]!.id, FIRST], [units[1]!.id, SECOND]]);
  const g = (id: number): string => { const x = guidOf.get(id); if (!x) throw new Error(`unit ${id} has no GUID in the converted capture`); return x; };
  const packets: DkPacket[] = [];
  const push = (t: number, opcode: string, d: unknown) => packets.push({ seq: packets.length + 1, at: BASE + t, serverAt: BASE + t, opcode, d, run: 0 });
  const slots = new Map<number, ({ spell: number; source: number } | null)[]>();
  const events = world.events;
  for (const [k, ev] of events.entries()) {
    switch (ev.e) {
      case "spell": {
        if (ev.unit !== dk.id) break;
        const before = events[k - 1];
        const runes = before?.e === "runes" && before.spell === ev.spell && before.t === ev.t ? { before: before.before, after: before.after, passed: before.passed } : undefined;
        const spell = spellInfo(ev.spell);
        const targets = selectTargets(world, dk, ev.target === null ? units[0]! : world.units[ev.target]!, spell, { spell: spell.id, applied: [] }).units;
        // The misses of this cast: its spell's miss events at this ms, up to its next cast.
        const misses: { guid: string; reason: number }[] = [];
        for (let j = k + 1; j < events.length; j++) {
          const m = events[j]!;
          if (m.t !== ev.t || (m.e === "spell" && m.spell === ev.spell)) break;
          if (m.e === "miss" && m.source === dk.id && m.spell === ev.spell) misses.push({ guid: g(m.unit), reason: m.outcome === "dodge" ? 3 : m.outcome === "parry" ? 4 : m.outcome === "immune" ? 7 : 1 });
        }
        const hits = targets.map((u) => g(u.id)).filter((x) => !misses.some((m) => m.guid === x));
        const go: GoD = { caster: PLAYER, spell: ev.spell, time: BASE + ev.t, hits, misses, power: null, ...(runes ? { runes } : {}) };
        push(ev.t, "SMSG_SPELL_GO", go);
        break;
      }
      case "damage": {
        if (ev.source !== dk.id) break;
        if (ev.spell === AUTO_ATTACK) {
          const outcome = ev.crit ? "crit" : ev.glancing ? "glancing" : ev.blocked ? "block" : "normal";
          push(ev.t, "SMSG_ATTACKERSTATEUPDATE", { hitInfo: 0, attacker: PLAYER, target: g(ev.unit), damage: ev.amount, overkill: 0, parts: [], state: 1, blocked: ev.blocked ?? 0, outcome, absorbed: ev.absorbed ?? 0, resisted: 0 });
        } else if (ev.tick) {
          push(ev.t, "SMSG_PERIODICAURALOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, entry: { kind: "damage", aura: 3, damage: ev.amount, overkill: 0, school: spellInfo(ev.spell).school, absorbed: ev.absorbed ?? 0, resisted: ev.resisted ?? 0, crit: !!ev.crit } });
        } else {
          push(ev.t, "SMSG_SPELLNONMELEEDAMAGELOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, damage: ev.amount, overkill: 0, school: spellInfo(ev.spell).school, absorbed: ev.absorbed ?? 0, resisted: ev.resisted ?? 0, physical: 0, blocked: ev.blocked ?? 0, hitInfo: 0, crit: !!ev.crit });
        }
        break;
      }
      case "miss":
        if (ev.source === dk.id && ev.spell === AUTO_ATTACK)
          push(ev.t, "SMSG_ATTACKERSTATEUPDATE", { hitInfo: 0, attacker: PLAYER, target: g(ev.unit), damage: 0, overkill: 0, parts: [], state: 0, blocked: 0, outcome: ev.outcome ?? "miss", absorbed: 0, resisted: 0 });
        break;
      case "heal":
        if (ev.source === dk.id) push(ev.t, "SMSG_SPELLHEALLOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, heal: ev.amount, overheal: 0, absorbed: 0, crit: !!ev.crit });
        break;
      case "power":
        if (ev.source === dk.id) push(ev.t, "SMSG_SPELLENERGIZELOG", { target: g(ev.unit), caster: PLAYER, spell: ev.spell, power: 6, amount: ev.amount });
        break;
      case "powerUpdate": push(ev.t, "SMSG_POWER_UPDATE", { unit: g(ev.unit), power: ev.power, value: ev.value }); break;
      case "runeType": push(ev.t, "SMSG_CONVERT_RUNE", { index: ev.index, type: ev.type }); break;
      case "aura": {
        const list = slots.get(ev.unit) ?? [];
        slots.set(ev.unit, list);
        let slot = list.findIndex((s) => s?.spell === ev.spell && s.source === ev.source);
        if (ev.on) {
          if (slot < 0) { slot = list.indexOf(null); if (slot < 0) slot = list.length; }
          list[slot] = { spell: ev.spell, source: ev.source };
          const duration = spellInfo(ev.spell).cast.duration;
          push(ev.t, "SMSG_AURA_UPDATE", { unit: g(ev.unit), auras: [{ slot, spell: ev.spell, flags: 0, level: 80, stacks: ev.stacks ?? 0, caster: g(ev.source), maxDuration: duration, duration }] });
        } else if (slot >= 0) {
          list[slot] = null;
          push(ev.t, "SMSG_AURA_UPDATE", { unit: g(ev.unit), auras: [{ slot, spell: 0 }] });
        }
        break;
      }
      default: break;
    }
  }
  return {
    source: "the engine's runner (tests/parity-dk-view.test.ts)", taken: "", commits: { azerothcore: "", playerbots: "" },
    config: { runicIncome: 1, runicLoss: 1, mapUpdateInterval: 10, minWorldUpdateTime: 1 },
    player: PLAYER, units: [{ entry: 31146, guid: FIRST }, { entry: 31146, guid: SECOND }], distance: 3, buffs: [...RAID_BUFFS], names: {},
    clock: { offset: 0, jitter: 0 }, clocks: [{ run: 0, offset: 0, jitter: 0, driftPerHour: 0 }],
    segments: [{ kind: "dummy", from: BASE, to: BASE + 60_000, run: 0, fromAt: BASE, toAt: BASE + 60_000 }],
    refusals: [], packets, rows: [], counts: { swings: 0, specials: 0, npcSwings: 0, npcSpells: 0 },
  };
}

const collected = (events: readonly StreamEvent[]): StreamEvent[] => events.filter((e) => COLLECTED.has(e.e));

test("the replay of the runner's own stream gives the runner's runes, rune types, power updates, auras, heals and energizes, in order (Step 3)", () => {
  const { world, dk, units } = lab();
  const fixture = convert(world, dk, units);
  const view = new DkView(fixture);
  // The view's sheet is the lab's (the same buffs).
  assert.deepEqual(view.sheet, dkSheet());
  const replay = new DkReplay(view).run();
  const kinds = new Set(collected(world.events).map((e) => e.e));
  // The program reaches every kind the comparison reads (a lab that casts too little would compare nothing).
  for (const kind of COLLECTED) assert.ok(kinds.has(kind), `the lab emitted no ${kind} event`);
  const gos = ofKind<GoD>(fixture, "SMSG_SPELL_GO").filter((p) => DK_KIT.has(p.d.spell));
  assert.ok(new Set(gos.map((p) => p.d.spell)).size >= 10, "the lab cast the dummy program's spells");
  assert.deepEqual(replay.unmatched, []);
  assert.deepEqual(replay.events.map((x) => x.ev), collected(world.events));
});

test("the replay's start: no runic power and fresh runes for the lab; the tolerance is one update and the jitter", () => {
  const { world, dk, units } = lab();
  const view = new DkView(convert(world, dk, units));
  assert.deepEqual(DkReplay.startOf(view, 0), { power: 0, graced: [] });
  assert.equal(toleranceOf(view.capture), 10);
});

test("the view of the dummy capture: the sheet of its buffs, Frost Fever on the first dummy from its aura update, the player's procs", () => {
  const view = new DkView(DUMMY);
  const first = DUMMY.units[0]!.guid;
  // Icy Touch's go (packet 15), its Frost Fever's SMSG_AURA_UPDATE on the first dummy at packet 18.
  const go = DUMMY.packets[15]! as DkPacket & { d: GoD };
  assert.equal(go.d.spell, SPELL.icyTouch);
  assert.ok(!view.targetAt(first, 18).auras.some((a) => a.spell === 55095));
  assert.ok(view.targetAt(first, 19).auras.some((a) => a.spell === 55095 && a.source === view.dkAt(19).id));
  // Icy Talons' haste 58578 from its update at packet 17; the buffs are the sheet's, not fight auras.
  assert.ok(view.dkAt(18).auras.some((a) => a.spell === 58578));
  assert.ok(!view.dkAt(18).auras.some((a) => DUMMY.buffs.includes(a.spell)));
  assert.equal(view.dkAt(18).maxHp, view.sheet.maxHealth);
});

test("the replay runs the dummy capture through the engine's paths: every kit cast, tick and swing replayed", () => {
  const view = new DkView(DUMMY);
  const replay = new DkReplay(view).run();
  // The capture's start (Task 8: the first Icy Touch at 430 runic power, no grace yet).
  assert.deepEqual(replay.start, { power: 430, graced: [], powerTick: 298 });
  const kinds = new Set(replay.events.map((x) => x.ev.e));
  for (const kind of ["runes", "runeType", "powerUpdate", "aura", "heal", "power"]) assert.ok(kinds.has(kind as StreamEvent["e"]), kind);
  assert.equal(replay.casts, DUMMY.counts.specials);
  assert.deepEqual(replay.unmatched, []);
  // The tracked health: after each heal that overhealed, the maximum (known after the first).
  assert.ok(replay.healthChecks.length > 50);
  assert.deepEqual(replay.healthChecks.filter((c) => c.tracked !== c.logged), []);
  console.log(`dummy capture: ${replay.casts} casts, ${replay.ticks} ticks, ${replay.swings} swings replayed, ${replay.healthChecks.length} health checks`);
});

test("the replay runs each run of the NPC capture from its own start", () => {
  const view = new DkView(NPC);
  const starts = [0, 1, 2].map((run) => new DkReplay(view, { run }).run());
  // Runs 0 and 2 began in the fight, some runes' grace at its cap (their first rune lists' 57), run 1 without any (0).
  assert.deepEqual(starts.map((r) => r.start.graced.length > 0), [true, false, true]);
  for (const r of starts) assert.deepEqual(r.unmatched, [], `run ${r.runNumber}`);
  // The tracked health (from Invigorated's and Vampiric Blood's aura updates, the logged hits and heals): the maximum after each
  // heal that overhealed, in every run.
  assert.ok(starts.reduce((n, r) => n + r.healthChecks.length, 0) > 40);
  for (const r of starts) assert.deepEqual(r.healthChecks.filter((c) => c.tracked !== c.logged), [], `run ${r.runNumber}`);
  // The wotn round's health, tracked from its start through the logged hits, heals and Vampiric Blood's end, is the tool's at its
  // end; its maximum from the aura updates (Invigorated's three stacks and Vampiric Blood at the start) is the tool's at its start.
  const wotn = NPC.segments.find((s) => s.kind === "wotn")!;
  assert.deepEqual(starts.flatMap((r) => r.tracked), [{ kind: "wotn", from: wotn.from, end: wotn.health!.end, logged: wotn.health!.end }]);
  const first = view.serverAt.findIndex((t) => t >= wotn.from);
  assert.equal(view.maxHealthAt(first), wotn.health!.max);
  // Each run's start health, derived from its first heal that overhealed (DkReplay.healthStartOf): every hit on Valdris is then
  // at a known health; run 2 began near run 1's end (the wotn round left him at 7 888; the NPC's hits in the reload's gap are in
  // no log).
  assert.deepEqual(starts.map((r) => r.start.health), [32462, 25228, 7459]);
  for (const r of starts) assert.deepEqual(r.absorbs.filter((a) => !a.known), [], `run ${r.runNumber}`);
  // The client's cancels (DkReplay.cancelsOf): one after each of the tool's 7 buff re-applies, each clearing slot 5.
  const cancels = [...DkReplay.cancelsOf(view)];
  assert.equal(cancels.length, 7);
  for (const i of cancels) assert.deepEqual((NPC.packets[i]!.d as { auras: { slot: number; spell: number }[] }).auras.map((a) => [a.slot, a.spell]), [[5, 0]], `packet ${i}`);
  for (const r of starts) console.log(`npc run ${r.runNumber}: start ${JSON.stringify(r.start)}, ${r.casts} casts, ${r.ticks} ticks, ${r.swings} swings, ${r.absorbs.length} absorbs (${r.absorbs.filter((a) => a.known).length} at a known health), ${r.healthChecks.length} health checks`);
});
