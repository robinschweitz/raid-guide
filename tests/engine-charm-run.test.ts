// Charmed runners Task 12: a charmed runner in a run plays Player::UpdateCharmedAI (charmAi.ts, PU l.92–103, l.1977–2194) through bots.ts:
// a decision each second, its table's spells through the runner (no rotation cast, no stand-in hit), the start's and the end's CastStop and
// AttackStop once (U l.14345–14346, l.14532–14533), and the plan and rotation back after the charm.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { charmRowOf, spellInfo } from "../src/engine/spells/data.ts";
import { KITS } from "../src/engine/character/specs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { setAim } from "../src/engine/casters.ts";
import { bots } from "../src/engine/bots.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";

for (const name of ["Khaonan", "Durgur", "Almaamanar", "Valdris", "Stalorent"]) {
  test(`${name} charmed for 12 s: a decision each second, only his table's spells of his kit, no rotation, no stand-in hit, the plan after`, () => withCharms(() => {
    const { world, systems, unit, boss } = charmWorld();
    const u = unit(name);
    applyDominateMind(world, boss, u);
    const from = world.events.length;
    run(world, 12_000, systems);
    const ev = world.events.slice(from);
    const decisions = eventsOf(ev, "charmAi").filter((e) => e.unit === u.id);
    assert.ok(decisions.length >= 11 && decisions.length <= 12, `${decisions.length} decisions`);
    assert.equal(decisions[0]!.act, "target", "the first decision picks a victim (PU l.2042–2073)");
    const table = new Set(Object.values(charmRowOf(`${u.cls}:${u.role}`).slots).filter(Boolean));
    for (const d of decisions) if (d.spell !== undefined) assert.ok(table.has(d.spell), `${name} asked ${d.spell}`);
    // No rotation decision while charmed: the decider is held ("charmed").
    assert.deepEqual(eventsOf(ev, "decision").filter((e) => e.unit === u.id && e.spell !== undefined).map((e) => e.spell), [], "no rotation cast");
    // A spell of his own kit that is not in his table would be the rotation's (or a plan's): none. The rest are triggered (procs, effects).
    const kit = new Set(KITS[`${u.cls}:${u.role}`]!);
    const cast = eventsOf(ev, "spell").filter((e) => e.unit === u.id).map((e) => e.spell);
    for (const s of cast) assert.ok(table.has(s) || !kit.has(s), `${name} cast kit spell ${s} (${spellInfo(s).name}) outside his table`);
    for (const c of eventsOf(ev, "cast").filter((e) => e.unit === u.id)) assert.ok(table.has(c.spell), `${name} began ${c.spell} outside his table`);
    // His own swing (6603) or spells, never the stand-in's spell-0 hit.
    assert.deepEqual(eventsOf(ev, "damage").filter((e) => e.source === u.id && e.spell === 0), [], "no stand-in hit");
    run(world, 4000, systems);
    assert.ok(!u.auras.some((a) => a.spell === DOMINATE_MIND), "the charm is over");
    assert.equal(u.ai.charmAi, undefined);
  }));
}

test("the charm's start stops the cast under way and the swing once (U l.14345–14346); a cast begun under the charm runs to its end", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const mage = unit("Almaamanar");
  const state = casterState(mage)!;
  const casting = () => casterState(mage)!.casting;
  // A Fireball at the boss, 1 s in.
  state.cooldowns = {}; state.gcd = {}; state.casting = null;
  setAim(mage, { hold: "busy" });
  requestCast(mage, { spell: 42833, target: boss.id }, world.time);
  run(world, 1000, systems.filter((s) => s !== bots));
  assert.equal(casting()?.spell, 42833, "Fireball under way");
  const from = world.events.length;
  applyDominateMind(world, boss, mage);
  assert.equal(casting(), null, "CastStop at the charm");
  assert.equal(state.melee.target, null, "AttackStop at the charm");
  // Arcane Blast 42897 (his table's cast slot, 2.5 s less haste) asked at his victim 2 s into the charm, with the bots' system running: the
  // per-step stop is gone, so it goes off.
  run(world, 2000, systems);
  const victim = world.units[state.melee.target ?? -1];
  assert.ok(victim, "the charm AI chose a victim");
  const under = casting();
  if (under) run(world, under.ends - world.time + world.step, systems);
  state.cooldowns = {}; state.gcd = {};
  const asked = world.events.length;
  requestCast(mage, { spell: 42897, target: victim!.id }, world.time);
  run(world, 3000, systems);
  const ev = world.events.slice(from);
  assert.ok(!eventsOf(ev, "spell").some((e) => e.unit === mage.id && e.spell === 42833), "the Fireball never went off");
  assert.ok(eventsOf(world.events.slice(asked), "spell").some((e) => e.unit === mage.id && e.spell === 42897), "Arcane Blast went off under the charm");
}));

test("Auto Shot stops at the charm (CastStop's auto-repeat slot, U l.1371–1376) — only if a runner hunter exists", { skip: "Ocnan is a model until S8c1" }, () => {});
