// S7a1 Task 8: Divine Aegis (spell_pri_divine_aegis PRI l.202–237; spell_proc −47509 final: base l.128, 2026_02_18_01 l.545 and l.1407):
// 30 % of the full heal (overheal included) on a crit, added to the target's 47753, capped at level × 125; 47753 before PW:S.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dealDamage } from "../src/engine/combat.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { alwaysCrit, byPriest, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const DIVINE_AEGIS_TALENT = 47515, DIVINE_AEGIS = 47753, FLASH_HEAL = 48071, PWS = 48066, GLYPH = 55672, GLYPH_HEAL = 56160;
const pct = (v: number, p: number) => Math.trunc(Math.fround(Math.fround(v * p) / 100));

for (const who of ["tank", "model"] as const) {
  test(`a Flash Heal crit on the ${who}: 47753 with 30 % of the full heal, overheal included, 12 s`, () => {
    const l = priestLab(() => null, { enable: true, runnerTank: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
    const target = l[who];
    target.hp = target.maxHp - 100; // most of the heal is overheal
    l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: FLASH_HEAL, target: target.id }])));
    run(l.world, 1600, l.systems);
    const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL && e.unit === target.id)!;
    assert.ok(heal.crit && (heal.overheal ?? 0) > 0);
    const da = heldOf(target, DIVINE_AEGIS, l.priest)!;
    assert.equal(da.amounts![0], pct(heal.amount + heal.overheal!, 30));
    assert.equal(da.until - da.since!, 12_000);
  });
}

test("no crit, no Divine Aegis", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: neverCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  assert.equal(heldOf(l.tank, DIVINE_AEGIS), undefined);
});

test("it stacks onto the held amount and caps at level × 125 = 10 000", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  const seq = Array.from({ length: 8 }, () => ({ spell: FLASH_HEAL, target: l.tank.id }));
  l.systems[0] = spellRunner(castSequence(seq));
  let last = 0;
  for (let i = 0; i < 8; i++) {
    run(l.world, 1500, l.systems);
    const da = heldOf(l.tank, DIVINE_AEGIS);
    if (!da) continue;
    assert.ok(da.amounts![0]! >= last || da.amounts![0] === 10_000);
    last = da.amounts![0]!;
  }
  assert.equal(last, 10_000);
});

test("Divine Aegis absorbs before PW:S (AbsorbAuraOrderPred: rank 3 before 6), on the model too", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.model.id }, { spell: FLASH_HEAL, target: l.model.id }]));
  run(l.world, 3200, l.systems);
  const da = heldOf(l.model, DIVINE_AEGIS)!, shield = heldOf(l.model, PWS)!;
  const daAmount = da.amounts![0]!, shieldAmount = shield.amounts![0]!;
  dealDamage(l.world, l.dummy, l.model, 0, 1000); // comes off Divine Aegis first
  assert.equal(shield.amounts![0], shieldAmount);
  assert.ok(da.amounts![0]! < daAmount || !l.model.auras.includes(da));
});

test("the glyph's heal 56160 crits and procs Divine Aegis too (a magic heal: DONE_SPELL_MAGIC_DMG_CLASS_POS of 47515's ProcFlags 0x4400)", () => {
  const l = priestLab(() => null, { enable: true, keep: [DIVINE_AEGIS_TALENT, GLYPH], sheet: alwaysCrit(priestSheet([DIVINE_AEGIS_TALENT, GLYPH])) });
  l.systems[0] = spellRunner(castSequence([{ spell: PWS, target: l.tank.id }]));
  run(l.world, 100, l.systems);
  const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === GLYPH_HEAL)!;
  assert.ok(heal.crit);
  assert.equal(heldOf(l.tank, DIVINE_AEGIS, l.priest)!.amounts![0], pct(heal.amount + (heal.overheal ?? 0), 30));
});
