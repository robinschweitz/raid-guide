import { test } from "node:test";
import { addPct } from "../src/engine/spells/mods.ts";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, swingsAt } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import type { Decider } from "../src/engine/spells/runner.ts";

const HOLY_SHIELD = 48952, REDOUBT = 20135, REDOUBT_BUFF = 20132;

/** Durgur casts Holy Shield on himself first (the lab's 100 ms), then stands. */
function shielded(seed: number, keep: readonly number[] = []) {
  let decide: Decider = () => null;
  const lab = palLab((w, u, at) => decide(w, u, at), { seed, enable: true, keep });
  decide = castSequence([{ spell: HOLY_SHIELD, target: lab.pal.id }]);
  run(lab.world, 100, lab.systems);
  return lab;
}

test("Holy Shield: +30 % block while held (Task 2's fold), with its DBC charges (8)", () => {
  const { pal } = shielded(1);
  const aura = pal.auras.find((a) => a.spell === HOLY_SHIELD)!;
  assert.equal(aura.charges, recordOf(HOLY_SHIELD)!.procCharges);
  assert.equal(aura.charges, 8);
  assert.equal(pal.sheet!.block, palLab().pal.sheet!.block + 30);
});

test("a block: Holy Shield's PROC_TRIGGER_DAMAGE at the attacker, one charge gone (SAE l.6973–6994, SA l.2248)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy } = shielded(seed);
    delete dummy.keepsHealth; // a creature that takes damage, so DealDamage adds the threat (U l.1277–1280)
    const aura = pal.auras.find((a) => a.spell === HOLY_SHIELD)!;
    const charges = aura.charges!;
    const rs = swingsAt(world, dummy, pal, 1);
    if (!rs[0]!.blocked) continue;
    assert.equal(aura.charges, charges - 1);
    const hit = eventsOf(world.events, "damage").find((e) => e.spell === HOLY_SHIELD && e.unit === dummy.id);
    assert.ok(hit, "Holy Shield's damage at the attacker");
    // Its threat on the attacker is the damage × 57340's 1.43, then Righteous Fury's 1.8 (holy; TM l.716–770; 57340 is Righteous
    // Fury's spell_linked_spell aura link, applied first: U l.4602).
    assert.equal(dummy.threat[pal.id], Math.fround(Math.fround(hit.amount) * addPct(addPct(1, 43), 80)));
    return;
  }
  assert.fail("no block in 40 seeds");
});

test("the last charge removes Holy Shield (ConsumeProcCharges, SA l.2460–2470)", () => {
  const { world, pal, dummy } = shielded(2);
  const n = pal.auras.find((a) => a.spell === HOLY_SHIELD)!.charges!;
  let blocks = 0;
  for (let i = 0; i < 400 && blocks < n; i++) if (swingsAt(world, dummy, pal, 1)[0]!.blocked) blocks++;
  assert.equal(blocks, n);
  assert.ok(!pal.auras.some((a) => a.spell === HOLY_SHIELD));
});

test("one block takes a charge of Holy Shield and of Redoubt's 20132 alike (one per aura, SA l.2248)", () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { world, pal, dummy } = shielded(seed, [REDOUBT]);
    // Struck until Redoubt's 10 % brings 20132, then one block.
    for (let i = 0; i < 200 && !pal.auras.some((a) => a.spell === REDOUBT_BUFF); i++) swingsAt(world, dummy, pal, 1);
    const hs = pal.auras.find((a) => a.spell === HOLY_SHIELD), rd = pal.auras.find((a) => a.spell === REDOUBT_BUFF);
    if (!hs || !rd) continue;
    const before = [hs.charges!, rd.charges!];
    const r = swingsAt(world, dummy, pal, 1)[0]!;
    if (!r.blocked) continue;
    assert.deepEqual([hs.charges, rd.charges], [before[0]! - 1, before[1]! - 1]);
    return;
  }
  assert.fail("no shared block in 60 seeds");
});

test("Redoubt's talent: MOD_SHIELD_BLOCKVALUE_PCT +30 on the sheet, its proc 20132 (+30 % block, 5 charges)", () => {
  assert.equal(recordOf(REDOUBT_BUFF)!.effects[0]!.aura, 51);
  assert.equal(recordOf(REDOUBT_BUFF)!.procCharges, 5);
  assert.equal(recordOf(REDOUBT)!.effects.find((e) => e.i === 1)!.aura, 150);
});

test("a full block raises BLOCK (U l.137–148): Holy Shield procs on it", () => {
  // A swing of 500 (after armour well below the block value): any block takes it all.
  for (let seed = 1; seed <= 40; seed++) {
    const { world, pal, dummy } = shielded(seed);
    assert.ok(pal.sheet!.blockValue > 500);
    const r = creatureSwing(world, dummy, pal, 500, world.time);
    if (!r.fullBlock) continue;
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === HOLY_SHIELD));
    return;
  }
  assert.fail("no full block in 40 seeds");
});
