// tests/engine-rog-tricks.test.ts
// Tricks of the Trade 57934 on the Combat Rogue's runner (17 Dec 2026): EffectRedirectThreat (SE l.6232–6243) registers the rogue's redirect to
// the raid member; spell_rog_tricks_of_the_trade (ROG l.661–682) keeps the explicit target; spell_rog_tricks_of_the_trade_aura (ROG l.620–659)
// spends the aura at the rogue's next damaging hit: 57933 (+15 % damage, 6 s) at the target and 59628 (6 s) at the rogue, whose end
// (spell_rog_tricks_of_the_trade_proc, ROG l.684–698) unregisters the redirect. Without a hit the aura's expiry at 30 s unregisters it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { addThreat } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import type { Unit } from "../src/engine/types.ts";

const TRICKS = 57934, DMG_BOOST = 57933, PROC = 59628, SINISTER_STRIKE = 48638, T10_2P = 70805;

function lab() {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee" }, { name: "Valdris", cls: "deathknight", role: "tank" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "rogue" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const tank = world.units.find((u) => u.name === "Valdris")!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf("rogue:melee");
  const press = (spell: number, target: number) => {
    me.target = target;
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  return { world, systems, me, tank, dummy, press };
}

const held = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell);

test("Tricks of the Trade at the tank: the redirect and the rogue's 30 s aura; T10 2P makes it free and gives 15 energy", () => {
  const { world, systems, me, tank, press } = lab();
  me.power = 50;
  press(TRICKS, tank.id);
  run(world, 50, systems);
  assert.deepEqual(me.redirects, [{ spell: TRICKS, target: tank.id, pct: 100 }]);
  const aura = held(me, TRICKS);
  assert.ok(aura, "the DUMMY aura on the rogue");
  assert.equal(aura!.scripts?.["spell_rog_tricks_of_the_trade"]?.["target"], tank.id, "the explicit target kept (ROG l.666–676)");
  assert.equal(held(tank, TRICKS), undefined, "no aura on the tank: its mask holds no aura effect");
  assert.equal((casterState(me)!.cooldowns[TRICKS] ?? 0) > world.time, true, "30 s cooldown");
  // The premade's T10 2P (70805): ADD_PCT_MODIFIER −100 % of its cost, and 70804's 15 energy from the cast (spell_gen_proc_on_self). Energy
  // regenerates meanwhile, so the gain is a lower bound and nothing is taken.
  if (me.sheet!.auras.includes(T10_2P)) assert.ok(me.power >= 65, `energy ${me.power}`);
  else assert.ok(me.power >= 35 && me.power < 50, `15 energy taken: ${me.power}`);
});

test("the rogue's next damaging hit spends it: 57933 on the tank, 59628 on the rogue, the hit's threat to the tank; 59628's end unregisters", () => {
  const { world, systems, me, tank, dummy, press } = lab();
  press(TRICKS, tank.id);
  run(world, 1100, systems);
  me.power = 100;
  let procAt: number | undefined;
  for (let t = 0; t < 6000 && procAt === undefined; t += 50) {
    if (t % 1100 === 0) press(SINISTER_STRIKE, dummy.id);
    run(world, 50, systems);
    const p = held(me, PROC);
    if (p) procAt = (p as { since?: number }).since;
  }
  assert.ok(procAt !== undefined, "59628 started");
  assert.equal(held(me, TRICKS), undefined, "the aura went with the proc (and 59628's cast link, −57934)");
  const boost = held(tank, DMG_BOOST);
  assert.ok(boost && boost.source === me.id, "57933 on the tank, from the rogue");
  assert.equal(me.redirects?.length, 1, "the redirect stays while 59628 holds");
  const before = dummy.threat[me.id] ?? 0, tankBefore = dummy.threat[tank.id] ?? 0;
  addThreat(dummy, me, 1000, { world });
  assert.equal(dummy.threat[me.id] ?? 0, before);
  assert.ok((dummy.threat[tank.id] ?? 0) > tankBefore, "the threat went to the tank's row");
  run(world, procAt! + 6000 - world.time + 50, systems);
  assert.equal(held(me, PROC), undefined);
  assert.equal(me.redirects, undefined, "59628's end unregisters (ROG l.689–692)");
  assert.equal(held(tank, DMG_BOOST), undefined, "57933 lasts 6 s");
});

test("without a hit the aura's expiry at 30 s unregisters at once (ROG l.630–634)", () => {
  const { world, systems, me, tank, press } = lab();
  me.pos = { x: me.pos.x + 15, y: me.pos.y };
  me.target = null as unknown as number;
  press(TRICKS, tank.id);
  me.target = null as unknown as number;
  run(world, 50, systems);
  assert.equal(me.redirects?.length, 1);
  run(world, 30000, systems);
  assert.equal(held(me, TRICKS), undefined);
  assert.equal(held(me, PROC), undefined, "no proc without a hit");
  assert.equal(me.redirects, undefined);
});
