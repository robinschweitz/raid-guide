// Charmed runners Task 10: Player::UpdateCharmedAI on its 1 s timer (PU l.92–103, l.1977–2220). The unit's own stream is scripted
// (rng.ts Rng.script) where a branch is forced: urand(0, 1) at 0.1 is 0 and at 0.9 is 1; urand(0, 2) at 0.1, 0.5 and 0.9 is 0, 1 and 2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { charmStep, charmDistance, MAGES } from "../src/engine/charmAi.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAuraFrom, removeAuraEntry } from "../src/engine/combat.ts";
import { unitRng } from "../src/engine/rng.ts";
import { cancelCast } from "../src/engine/spells/cast.ts";
import { stopAttack } from "../src/engine/spells/swing.ts";
import { charmWorld, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";
import type { Unit, World } from "./charm-helpers.ts";

const steps = (world: World, ms: number): number => ms / world.step;
const tick = (world: World, unit: Unit, ms: number): void => {
  for (let i = 0; i < steps(world, ms); i++) { charmStep(world, unit); world.time += world.step; }
};
/** The charm's start as bots.ts does it each charmed step (CastStop, AttackStop: SetCharmedBy U l.14345–14346), and Dominate Mind. */
function charm(world: World, boss: Unit, me: Unit): void {
  applyDominateMind(world, boss, me);
  if (casterState(me)!.casting) cancelCast(world, me, world.time);
  stopAttack(me);
}
const decisions = (world: World, unit: Unit) => eventsOf(world.events, "charmAi").filter((e) => e.unit === unit.id);

/** A runner charmed, its first decision taken (a victim), then the victim placed `gap` yd off (GetDistance) and the next decision's stream scripted. */
function charmedWithVictim(name: string, gap: number, script: number[]) {
  const { world, unit, boss } = charmWorld();
  const me = unit(name);
  charm(world, boss, me);
  tick(world, me, 1000);
  const first = decisions(world, me);
  assert.equal(first.length, 1);
  assert.equal(first[0]!.act, "target");
  const victim = world.units[first[0]!.target!]!;
  const d = gap + me.combatReach + victim.combatReach;
  victim.pos = { x: me.pos.x + d, y: me.pos.y };
  if (me.z !== undefined) victim.z = me.z; else delete victim.z;
  assert.ok(Math.abs(charmDistance(me, victim) - gap) < 1e-6);
  const state = casterState(me)!;
  state.cooldowns = {};
  const requests = state.requests.length;
  unitRng(world, me).script = [...script];
  return { world, me, victim, state, asked: () => state.requests.slice(requests).map((r) => r.kind === "cast" ? r.intent.spell : -1) };
}

test("the first decision comes at 1000 ms, picks a target and casts nothing (PU l.2048–2073)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  charm(world, boss, mage);
  const requests = casterState(mage)!.requests.length;
  tick(world, mage, 950);
  assert.equal(decisions(world, mage).length, 0);
  charmStep(world, mage);
  const d = decisions(world, mage);
  assert.equal(d.length, 1);
  assert.equal(d[0]!.act, "target");
  assert.equal(casterState(mage)!.requests.length, requests, "no spell in the targeting decision");
  assert.equal(mage.move.kind === "chase" && mage.move.range, 15, "Mages chase to 15");
  assert.equal(casterState(mage)!.melee.target, d[0]!.target, "Attack(target, true)");
  assert.deepEqual(mage.ai.charmAi, { victim: d[0]!.target });
}));

test("the target is the nearest hostile group member, the first in raid order on a tie (PU l.2196–2220, GetDistanceOrder O l.1446–1466)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  charm(world, boss, mage);
  const others = world.present.map((id) => world.units[id]!).filter((u) => u.kind === "player" && u !== mage);
  others.forEach((u, k) => { u.pos = { x: mage.pos.x + 30 + k, y: mage.pos.y }; });
  const [a, b] = [unit("Khaonan"), unit("Durgur")].sort((x, y) => x.id - y.id);
  a!.pos = { x: mage.pos.x, y: mage.pos.y + 12 };
  b!.pos = { x: mage.pos.x - 12, y: mage.pos.y };
  tick(world, mage, 1000);
  assert.equal(decisions(world, mage)[0]!.target, a!.id);
}));

test("the timer's threshold is 1000 ms: at 999 nothing, at 1049 the decision, and the timer back at 0 (PU l.94–98)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  charm(world, boss, mage);
  mage.ai.charmTimer = 949;
  charmStep(world, mage);
  assert.equal(mage.ai.charmTimer, 999);
  assert.equal(decisions(world, mage).length, 0, "999 < 1000: no decision");
  charmStep(world, mage);
  assert.equal(decisions(world, mage).length, 1);
  assert.equal(mage.ai.charmTimer, 0, "m_charmUpdateTimer = 0, not the remainder");
}));

test("the timer's remainder carries into the next charm (m_charmUpdateTimer is never cleared, P l.410, PU l.94–98)", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  charm(world, boss, mage);
  tick(world, mage, 1600);
  assert.equal(mage.ai.charmTimer, 600);
  const aura = mage.auras.find((a) => a.spell === DOMINATE_MIND)!;
  removeAuraEntry(world, mage, aura, "expire");
  assert.equal(mage.ai.charmTimer, 600, "kept at the end");
  assert.equal(mage.ai.charmAi, undefined, "the per-charm state cleared");
  tick(world, mage, 1000);
  assert.equal(mage.ai.charmTimer, 600, "not charmed: the timer waits");
  charm(world, boss, mage);
  tick(world, mage, 400);
  assert.equal(decisions(world, mage).length, 2, "the second charm's first decision after 400 ms");
}));

test("a melee class beyond 10 yd chases to 2; no charge or fast run in a paladin's table; then urand(0, 2) picks (PU l.2155–2191)", () => withCharms(() => {
  const { world, me, asked } = charmedWithVictim("Durgur", 20, [0.1, 0.1]);
  tick(world, me, 1000);
  assert.equal(me.move.kind === "chase" && me.move.range, 2);
  assert.deepEqual(decisions(world, me).slice(1).map((e) => e.act), ["chase", "cast"]);
  assert.deepEqual(asked(), [48806], "rnd 0, case 0: instant 1 (Hammer of Wrath)");
}));

test("a melee class within 10 yd: rnd then urand(0, 2) — 1 is the high-damage slot, 2 the DoT (PU l.2170–2190)", () => withCharms(() => {
  const high = charmedWithVictim("Durgur", 5, [0.1, 0.5]);
  tick(high.world, high.me, 1000);
  assert.deepEqual(high.asked(), [48801], "cast 1 (Exorcism)");
  assert.equal(high.me.move.kind === "chase" && high.me.move.range, 4, "the targeting decision's chase stays");
  const dot = charmedWithVictim("Durgur", 5, [0.9, 0.9]);
  tick(dot.world, dot.me, 1000);
  assert.deepEqual(dot.asked(), [48819], "the DoT slot (Consecration)");
  const empty = charmedWithVictim("Durgur", 5, [0.9, 0.5]);
  tick(empty.world, empty.me, 1000);
  assert.deepEqual(empty.asked(), [], "cast 2 is empty");
  assert.equal(decisions(empty.world, empty.me).at(-1)!.act, "none");
}));

test("a caster below 10 % mana chases to 4 and casts nothing (PU l.2080–2084)", () => withCharms(() => {
  const { world, me, asked } = charmedWithVictim("Almaamanar", 20, [0.1]);
  me.power = Math.floor(me.maxPower! * 0.099);
  tick(world, me, 1000);
  assert.deepEqual(unitRng(world, me).script, [], "the coin (urand(0, 1), PU l.2076) is drawn before the mana check");
  assert.equal(me.move.kind === "chase" && me.move.range, 4);
  assert.equal(decisions(world, me).at(-1)!.act, "chase");
  assert.deepEqual(asked(), []);
}));

test("a caster beyond 3 yd: urand(0, 2) — high damage[rnd], instant[rnd], DoT (PU l.2125–2152)", () => withCharms(() => {
  for (const [script, spell] of [[[0.9, 0.1], 42926], [[0.1, 0.5], 42873], [[0.1, 0.9], 55360]] as const) {
    const { world, me, asked } = charmedWithVictim("Almaamanar", 20, [...script]);
    tick(world, me, 1000);
    assert.deepEqual(asked(), [spell], `script ${script}`);
  }
}));

test("within 3 yd the control branch: the stun, then the root or fear, each when off cooldown (PU l.2086–2100)", () => withCharms(() => {
  const stun = charmedWithVictim("Stalorent", 2, [0.1, 0.9]);
  tick(stun.world, stun.me, 1000);
  assert.deepEqual(stun.asked(), [10955]);
  const fear = charmedWithVictim("Stalorent", 2, [0.1, 0.9]);
  fear.state.cooldowns[10955] = fear.world.time + 60_000;
  tick(fear.world, fear.me, 1000);
  assert.deepEqual(fear.asked(), [10890], "Psychic Scream");
  const none = charmedWithVictim("Stalorent", 2, [0.1, 0.9]);
  none.state.cooldowns[10955] = none.state.cooldowns[10890] = none.world.time + 60_000;
  tick(none.world, none.me, 1000);
  assert.deepEqual(none.asked(), [], "no immunity in a priest's table");
  assert.equal(decisions(none.world, none.me).at(-1)!.act, "none");
}));

test("within 3 yd the damage branch: urand(0, 1) — instant[rnd] or the DoT (PU l.2102–2122)", () => withCharms(() => {
  const instant = charmedWithVictim("Stalorent", 2, [0.9, 0.1, 0.1]);
  tick(instant.world, instant.me, 1000);
  assert.deepEqual(instant.asked(), [48078], "instant 2 (Holy Nova)");
  const dot = charmedWithVictim("Stalorent", 2, [0.1, 0.1, 0.9]);
  tick(dot.world, dot.me, 1000);
  assert.deepEqual(dot.asked(), [48125], "the DoT (Shadow Word: Pain)");
}));

test("casting: nothing (PU l.2009–2010); a crowd control: nothing [I]", () => withCharms(() => {
  const casting = charmedWithVictim("Almaamanar", 20, []);
  casting.state.casting = { spell: 42897 } as never;
  tick(casting.world, casting.me, 1000);
  assert.equal(decisions(casting.world, casting.me).at(-1)!.act, "none");
  casting.state.casting = null;
  const held = charmedWithVictim("Almaamanar", 20, []);
  addAuraFrom(held.world, held.me, 12826, 10_000, held.victim); // Polymorph, a modelled control (mods.ts MODELLED_CONTROL)
  tick(held.world, held.me, 1000);
  assert.deepEqual(decisions(held.world, held.me).at(-1), { t: held.world.time - held.world.step, e: "charmAi", unit: held.me.id, act: "none", target: null });
  assert.deepEqual(held.asked(), []);
}));

test("the Mages mask: mage, warlock, druid, hunter, priest (PU l.2013–2016)", () => {
  assert.deepEqual([...MAGES].sort(), ["druid", "hunter", "mage", "priest", "warlock"]);
});

test("GetDistance: centre distance minus both sizes, at least 0 (O l.1304–1308)", () => {
  const a = { pos: { x: 0, y: 0 }, combatReach: 1.5 } as never, b = { pos: { x: 6, y: 0 }, combatReach: 1.5 } as never;
  assert.equal(charmDistance(a, b), 3);
  const c = { pos: { x: 2, y: 0 }, combatReach: 1.5 } as never;
  assert.equal(charmDistance(a, c), 0);
});
