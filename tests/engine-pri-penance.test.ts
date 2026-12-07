// S7a2 Task 1: Penance (spell_pri_penance PRI l.589–656) [Fable, 6 Dec 2026, Q8]. 53007 is itself a channel of duration 0 (SPELL_ATTR1_IS_CHANNELED,
// no DurationIndex): it waits in CURRENT_CHANNELED_SPELL until its first update (S l.3810–3812, l.3627–3628), and handle_immediate starts no
// channel for it and finishes it at once (S l.4243–4307). Its DUMMY casts the rank's channel not triggered (CastSpell(…, false)), which starts at
// its own first update (S l.3767–3826); the heal channel 52988's aura on the friend (effect 0) and on the caster (effect 1, the periodic trigger);
// EXTRA_INITIAL_PERIOD (SAE l.662–685, l.7094–7108): three ticks; 52985 at the channel target 77, a missile (speed 40); the damage channel
// 53003 → 53000; the cooldown 7600 ms (Glyph of Penance, Aspiration: base × mul + flat, P l.10109–10112; the plan's 8000 took the flat
// first). Events carry their step's time (world.ts emit), so the 1 ms steps are read from the caster's state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const PENANCE = 53007, HEAL_CHANNEL = 52988, HEAL_TICK = 52985, DAMAGE_CHANNEL = 53003, DAMAGE_TICK = 53000;

type Lab = ReturnType<typeof priestLab>;
function penanceAt(target: "tank" | "model" | "dummy" | "priest", setup?: (l: Lab) => void) {
  const l = priestLab(() => null, { enable: true, runnerTank: true });
  setup?.(l);
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: PENANCE, target: l[target].id }])));
  const from = l.world.events.length;
  return { l, from };
}
const spellsOf = (l: Lab, from: number, spell: number) => eventsOf(l.world.events.slice(from), "spell").filter((e) => e.spell === spell);
/** 12000 × 0.8 (Aspiration) − 2000 (Glyph of Penance): Player::ApplySpellMod's base × totalmul + totalflat for COOLDOWN (P l.10109–10112). */
const COOLDOWN = 7600;
/** The ms 53007 was cast at, from its cooldown. */
const castMsOf = (l: Lab) => casterState(l.priest)!.cooldowns[PENANCE]! - COOLDOWN;

test("Penance at Valdris: the heal channel starts 1 ms after the cast; its DUMMY aura on him, its periodic aura on her", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 50, l.systems);
  const cast = spellsOf(l, from, PENANCE)[0]!;
  const channel = spellsOf(l, from, HEAL_CHANNEL)[0]!;
  assert.equal(channel.t, cast.t, "the same step");
  assert.equal(casterState(l.priest)!.casting!.started, castMsOf(l) + 1, "1 ms after the cast");
  assert.equal(channel.target, l.tank.id);
  const onTank = heldOf(l.tank, HEAL_CHANNEL, l.priest)!, onPriest = heldOf(l.priest, HEAL_CHANNEL, l.priest)!;
  assert.equal(onTank.effects, 0b01, "effect 0 only on the friend");
  assert.equal(onPriest.effects, 0b10, "effect 1 only on the caster");
  assert.equal(onPriest.channelTarget, l.tank.id);
  assert.equal(onTank.periodic, undefined, "the friend's aura has no periodic effect");
  assert.ok(onPriest.periodic, "her aura holds the periodic trigger");
});

test("53007 itself starts no channel: no cast bar of its own, and she is in 52988's channel afterwards", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 50, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "cast").filter((e) => e.spell === PENANCE).length, 0);
  assert.equal(casterState(l.priest)!.casting?.spell, HEAL_CHANNEL);
  assert.equal(casterState(l.priest)!.casting?.channel, "casting");
});

test("three heal ticks: at the channel's start and one amplitude apart (hasted alike); each 52985 lands after its travel", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 50, l.systems);
  const started = casterState(l.priest)!.casting!.started, periodic = heldOf(l.priest, HEAL_CHANNEL, l.priest)!.periodic!;
  assert.equal(spellsOf(l, from, HEAL_TICK).length, 1, "the first tick at the start (EXTRA_INITIAL_PERIOD)");
  assert.equal(periodic.next, started + periodic.every, "the next one amplitude later");
  const nexts = [periodic.next];
  for (let ms = 50; ms < 4000; ms += 50) {
    run(l.world, 50, l.systems);
    const p = heldOf(l.priest, HEAL_CHANNEL, l.priest)?.periodic;
    if (p && p.next !== nexts.at(-1)) nexts.push(p.next);
  }
  assert.equal(nexts[1], nexts[0]! + periodic.every, "equal spacing");
  const ticks = spellsOf(l, from, HEAL_TICK);
  assert.equal(ticks.length, 3);
  assert.equal(ticks[0]!.t, spellsOf(l, from, HEAL_CHANNEL)[0]!.t);
  for (const t of ticks) assert.equal(t.target, l.tank.id, "cast at the channel target (77)");
  const heals = eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK);
  assert.equal(heals.length, 3);
  for (const [k, h] of heals.entries()) {
    assert.equal(h.unit, l.tank.id);
    assert.equal(h.source, l.priest.id);
    assert.ok(h.t > ticks[k]!.t, "a missile: it lands after the tick");
  }
  assert.equal(heldOf(l.tank, HEAL_CHANNEL), undefined, "gone at the channel's end");
  assert.equal(heldOf(l.priest, HEAL_CHANNEL), undefined);
  assert.equal(casterState(l.priest)!.casting, null);
});

test("the cooldown: 12000 × 0.8 Aspiration − 2000 glyph = 7600 ms from the cast; no cost, no GCD for the channel", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 50, l.systems);
  const at = casterState(l.priest)!.casting!.started - 1;
  assert.equal(casterState(l.priest)!.cooldowns[PENANCE], at + COOLDOWN);
  const power = eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.priest.id && e.spell === HEAL_CHANNEL);
  assert.equal(power.length, 0, "52988 costs nothing");
});

test("Penance at herself heals her (TARGET_UNIT_TARGET_ANY; the friend branch): one aura with both effects", () => {
  const { l, from } = penanceAt("priest", (x) => { x.priest.hp = Math.trunc(x.priest.maxHp / 2); });
  run(l.world, 50, l.systems);
  assert.equal(heldOf(l.priest, HEAL_CHANNEL, l.priest)!.effects, undefined, "the whole mask: one holder");
  run(l.world, 4000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK && e.unit === l.priest.id).length, 3);
});

test("Penance at Teresa (a model): the same three heals", () => {
  const { l, from } = penanceAt("model");
  run(l.world, 4000, l.systems);
  assert.equal(eventsOf(l.world.events.slice(from), "heal").filter((e) => e.spell === HEAL_TICK && e.unit === l.model.id).length, 3);
});

test("Penance at the dummy: the damage channel 53003, three 53000 hits on it", () => {
  const { l, from } = penanceAt("dummy");
  run(l.world, 4000, l.systems);
  assert.equal(spellsOf(l, from, DAMAGE_CHANNEL).length, 1);
  assert.equal(spellsOf(l, from, HEAL_CHANNEL).length, 0);
  const hits = eventsOf(l.world.events.slice(from), "damage").filter((e) => e.spell === DAMAGE_TICK && e.unit === l.dummy.id).length
    + eventsOf(l.world.events.slice(from), "miss").filter((e) => e.spell === DAMAGE_TICK && e.unit === l.dummy.id).length;
  assert.equal(hits, 3);
});

test("Penance at the dummy behind her: SPELL_FAILED_UNIT_NOT_INFRONT (PRI l.645–649), nothing cast, no cooldown", () => {
  const { l, from } = penanceAt("dummy", (x) => { x.priest.facing = Math.PI; });
  run(l.world, 2000, l.systems);
  assert.equal(spellsOf(l, from, PENANCE).length, 0);
  assert.equal(casterState(l.priest)!.cooldowns[PENANCE], undefined);
});

test("moving cancels the heal channel (ChannelInterruptFlags 0x7c0c holds AURA_INTERRUPT_FLAG_MOVE): both holders lose 52988, no more ticks", () => {
  const { l, from } = penanceAt("tank");
  run(l.world, 1200, l.systems);
  const before = spellsOf(l, from, HEAL_TICK).length;
  assert.ok(before >= 1);
  l.priest.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(l.world, 2000, l.systems);
  assert.equal(heldOf(l.tank, HEAL_CHANNEL), undefined);
  assert.equal(heldOf(l.priest, HEAL_CHANNEL), undefined);
  assert.equal(spellsOf(l, from, HEAL_TICK).length, before);
});

// S7c1 (golden 25h spikes 42 threw here with Stalorent on the runner): UpdateChanneledTargetList (S l.3475–3562, l.4620–4626). The
// friend's application gone with more than 300 ms left: the update removes every remaining application (her periodic aura) and finishes
// the spell; no more ticks; she may decide again.
for (const how of ["dispelled", "killed"] as const) {
  test(`the friend's 52988 ${how} mid-channel: at the next step her own 52988 goes too, the channel finishes (no cancel), no more ticks`, async () => {
    const { removeAuraEntry, kill } = await import("../src/engine/combat.ts");
    const { l, from } = penanceAt("model");
    run(l.world, 1200, l.systems);
    const before = spellsOf(l, from, HEAL_TICK).length;
    assert.ok(before >= 1);
    assert.ok(casterState(l.priest)!.casting, "channelling");
    if (how === "dispelled") removeAuraEntry(l.world, l.model, heldOf(l.model, HEAL_CHANNEL)!, "enemySpell");
    else kill(l.world, l.model);
    const at = l.world.time;
    run(l.world, l.world.step, l.systems);
    assert.equal(casterState(l.priest)!.casting, null);
    assert.equal(l.priest.cast, null);
    assert.equal(heldOf(l.priest, HEAL_CHANNEL), undefined);
    // Her application went in that update (the aura event carries its step's time, world.ts emit), by the default mode (no cancel).
    const off = eventsOf(l.world.events, "aura").filter((e) => !e.on && e.unit === l.priest.id && e.spell === HEAL_CHANNEL);
    assert.equal(off.length, 1);
    assert.ok(off[0]!.t > at);
    run(l.world, 2000, l.systems);
    assert.equal(spellsOf(l, from, HEAL_TICK).length, before);
  });
}
