// S7a2 Task 9: Frost Fever 67767 as the server holds it (SA l.2061–2155): one aura per cultist on a target, refreshed by its own caster;
// a tick needs that cultist's aura, so a cure ends its ticks [Fable, 6 Dec 2026, Q11; correction 11].
import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { addAura, addAuraFrom, addThreat, expireAuras, removeAuraEntry } from "../src/engine/combat.ts";
import { cultistsAI, DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { eventsOf } from "../src/engine/stream.ts";
import type { Unit, World } from "../src/engine/types.ts";

const FROST_FEVER = DEATHWHISPER.spells.frostFever;
/** EVENT_FROST_FEVER 23 (the module's events in AzerothCore's numbering, EventTypes l.118–160; not exported by the module). */
const EVENT_FROST_FEVER = 23;

/**
 * One player and two Cult Adherents beside him, each with only Frost Fever's timer, due now (the cultist's state as summon's, l.608–616);
 * the systems as scenario.ts runs them: the module's AI before expireAuras.
 */
function lab(): { world: World; p: Unit; a: Unit; b: Unit; systems: ((w: World) => void)[] } {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  const p = addUnit(world, { kind: "player", name: "Teresa", cls: "rogue", role: "melee", pos: { x: 0, y: 0 }, facing: 0, maxHp: 1_000_000 });
  const adherent = (name: string, x: number): Unit => {
    const u = addUnit(world, { kind: "adherent", name, level: 82, pos: { x, y: 1 }, facing: 0, combatReach: 1.5, maxHp: 1_000_000,
      ai: { script: "cultist", timers: [{ id: EVENT_FROST_FEVER, at: 0 }], passive: false, shroud: 0, dots: [] } });
    addThreat(u, p, 1);
    return u;
  };
  return { world, p, a: adherent("A", 1), b: adherent("B", -1), systems: [cultistsAI, expireAuras] };
}

/** Runs until both have cast Frost Fever once, then clears their timers (no recast, no other spell): the cast times by source. */
function bothCast(l: ReturnType<typeof lab>): Map<number, number> {
  const at = new Map<number, number>();
  for (let i = 0; i < 100 && at.size < 2; i++) {
    run(l.world, 50, l.systems);
    for (const e of eventsOf(l.world.events, "spell")) if (e.spell === FROST_FEVER && !at.has(e.unit)) at.set(e.unit, e.t);
  }
  assert.equal(at.size, 2, "both cast Frost Fever");
  for (const u of [l.a, l.b]) (u.ai as { timers: unknown[] }).timers = [];
  return at;
}

const ticks = (world: World, from: number, source?: Unit) => eventsOf(world.events.slice(from), "damage")
  .filter((e) => e.spell === FROST_FEVER && (source === undefined || e.source === source.id));

test("addAuraFrom: a second source adds a second aura; the same source refreshes its own", () => {
  const l = lab();
  addAuraFrom(l.world, l.p, FROST_FEVER, 15000, l.a);
  l.world.time += 1000;
  addAuraFrom(l.world, l.p, FROST_FEVER, 15000, l.b);
  l.world.time += 1000;
  addAuraFrom(l.world, l.p, FROST_FEVER, 15000, l.a);
  const held = l.p.auras.filter((x) => x.spell === FROST_FEVER);
  assert.equal(held.length, 2);
  assert.equal(held.find((x) => x.source === l.a.id)!.until, 17000);
  assert.equal(held.find((x) => x.source === l.b.id)!.until, 16000);
});

test("addAura (unchanged): still merges by spell, for Marrowgar and the other callers", () => {
  const l = lab();
  addAura(l.world, l.p, FROST_FEVER, 15000, l.a);
  l.world.time += 1000;
  addAura(l.world, l.p, FROST_FEVER, 15000, l.b);
  const held = l.p.auras.filter((x) => x.spell === FROST_FEVER);
  assert.equal(held.length, 1);
  assert.equal(held[0]!.source, l.a.id);
  assert.equal(held[0]!.until, 16000);
});

test("a cured Frost Fever stops ticking: removing A's aura ends A's ticks; B's keep theirs", () => {
  const l = lab();
  const cast = bothCast(l);
  assert.equal(l.p.auras.filter((x) => x.spell === FROST_FEVER).length, 2, "one aura per cultist");
  const from = l.world.events.length;
  run(l.world, Math.max(...cast.values()) + 3100 - l.world.time, l.systems);
  assert.equal(ticks(l.world, from, l.a).length, 1);
  assert.equal(ticks(l.world, from, l.b).length, 1);
  // A cure as dispel.ts removes a module aura: whole, AURA_REMOVE_BY_ENEMY_SPELL.
  removeAuraEntry(l.world, l.p, l.p.auras.find((x) => x.spell === FROST_FEVER && x.source === l.a.id)!, "enemySpell");
  const after = l.world.events.length;
  run(l.world, 3000, l.systems);
  assert.equal(ticks(l.world, after, l.a).length, 0, "A's ticks end with its aura");
  assert.equal(ticks(l.world, after, l.b).length, 1, "B's go on");
});

test("five ticks over 15 s, the last at the aura's end, as before the fix", () => {
  const l = lab();
  const cast = bothCast(l);
  run(l.world, 20000, l.systems);
  for (const u of [l.a, l.b]) {
    const t0 = cast.get(u.id)!;
    assert.deepEqual(ticks(l.world, 0, u).map((e) => e.t - t0), [3000, 6000, 9000, 12000, 15000], u.name);
  }
});
