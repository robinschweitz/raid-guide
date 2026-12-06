// S7a1 Task 7: Flash Heal, Greater Heal, Binding Heal (spell_threat 0.5), Desperate Prayer, Renew (spell_pri_renew), Prayer of Healing
// (the target's party), Improved Flash Heal's cost, Grace (spell_proc −47516; single-target, SPELL_ATTR5_LIMIT_N), the T10 2P
// (PRI l.1337–1374).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellRunner } from "../src/engine/spells/runner.ts";
import { spellInfo, threatPctOf } from "../src/engine/spells/data.ts";
import { powerCostOf, threatOf } from "../src/engine/spells/damage.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, neverCrit, priestLab, priestSheet } from "./priest-helpers.ts";

const FLASH_HEAL = 48071, GREATER_HEAL = 48063, BINDING_HEAL = 48120, DESPERATE_PRAYER = 48173, RENEW = 48068, POH = 48072, GRACE_TALENT = 47517, GRACE = 47930;
const T10_2P = 70770, BLESSED_HEALING = 70772;
const f = Math.fround;

test("Flash Heal heals Valdris in under 1.5 s (her haste) and costs its base mana less Improved Flash Heal's 15 % and the glyph's 10 %", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  const mana = l.priest.power!;
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL)!;
  assert.ok(heal && heal.unit === l.tank.id);
  assert.ok(heal.t < 1500, `cast in ${heal.t} ms`);
  assert.ok(l.priest.power! < mana);
  // The cost mods: 63506 effect 1 and 55679, SPELLMOD_COST (14) ADD_PCT −15 and −10, on Flash Heal's base cost.
  const fh = spellInfo(FLASH_HEAL);
  const flat = Math.trunc((fh.cast.manaCostPct * 3863) / 100); // her base mana at 80 (priest: 3863)
  assert.ok(powerCostOf(l.priest, fh) < flat, `${powerCostOf(l.priest, fh)} < ${flat}`);
});

test("Greater Heal and Desperate Prayer heal (3 s; instant at herself)", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.priest.hp = Math.trunc(l.priest.maxHp / 2);
  l.systems[0] = spellRunner(castSequence([{ spell: DESPERATE_PRAYER, target: l.priest.id }, { spell: GREATER_HEAL, target: l.tank.id }]));
  run(l.world, 5000, l.systems);
  const heals = eventsOf(l.world.events, "heal");
  assert.ok(heals.some((e) => e.spell === DESPERATE_PRAYER && e.unit === l.priest.id && e.t < 100));
  assert.ok(heals.some((e) => e.spell === GREATER_HEAL && e.unit === l.tank.id));
});

test("Binding Heal heals the target and herself, each its own roll; the threat is the heal threat × spell_threat's 0.5", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.priest.hp = Math.trunc(l.priest.maxHp / 2);
  assert.equal(threatPctOf(BINDING_HEAL), 0.5);
  const threat = l.dummy.threat[l.priest.id] ?? 0;
  l.systems[0] = spellRunner(castSequence([{ spell: BINDING_HEAL, target: l.tank.id }]));
  run(l.world, 1600, l.systems);
  const heals = eventsOf(l.world.events, "heal").filter((e) => e.spell === BINDING_HEAL);
  assert.deepEqual(heals.map((e) => e.unit), [l.tank.id, l.priest.id], "the target (effect 0) first, then herself (effect 1)");
  // The heal on Valdris forwards to the dummy (its one creature, TM l.772–797); then the dummy threatens her, so her own heal forwards too.
  const bh = spellInfo(BINDING_HEAL);
  const expected = heals.reduce((sum, e) => f(sum + threatOf(l.priest, bh, f(e.amount * 0.5))), 0);
  assert.ok(Math.abs(((l.dummy.threat[l.priest.id] ?? 0) - threat) - expected) < 0.01, `${(l.dummy.threat[l.priest.id] ?? 0) - threat} vs ${expected}`);
  assert.ok(Math.abs(threatOf(l.priest, bh, 1000) / threatOf(l.priest, spellInfo(FLASH_HEAL), 1000) - 0.5) < 1e-6, "half a Flash Heal's");
});

test("Renew: 5 ticks over 15 s, every 3 s; Empowered Renew's branch does nothing without icon 3021", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.systems[0] = spellRunner(castSequence([{ spell: RENEW, target: l.tank.id }]));
  run(l.world, 15_200, l.systems);
  const ticks = eventsOf(l.world.events, "heal").filter((e) => e.spell === RENEW && e.unit === l.tank.id);
  assert.equal(ticks.length, 5);
  assert.deepEqual(ticks.map((e, i) => (i ? e.t - ticks[i - 1]!.t : 0)).slice(1), [3000, 3000, 3000, 3000]);
  assert.equal(eventsOf(l.world.events, "spell").filter((e) => e.spell === 63544).length, 0);
});

test("Prayer of Healing heals the target's party only: Valdris and herself in group 0; Teresa in group 1 is not healed", () => {
  const l = priestLab(() => null, { enable: true, sheet: neverCrit(priestSheet([])) });
  l.priest.hp = l.priest.maxHp - 1000;
  l.model.group = 1;
  l.systems[0] = spellRunner(castSequence([{ spell: POH, target: l.tank.id }]));
  run(l.world, 3200, l.systems);
  const heals = eventsOf(l.world.events, "heal").filter((e) => e.spell === POH);
  assert.deepEqual(heals.map((e) => e.unit), [l.tank.id, l.priest.id], "the target first, then its party by id");
});

test("Grace: Flash Heal puts 47930 on the target (15 s, stacking to 3)", () => {
  const l = priestLab(() => null, { enable: true, keep: [GRACE_TALENT], sheet: neverCrit(priestSheet([GRACE_TALENT])) });
  l.systems[0] = spellRunner(castSequence([FLASH_HEAL, FLASH_HEAL, FLASH_HEAL, FLASH_HEAL].map((spell) => ({ spell, target: l.tank.id }))));
  run(l.world, 7000, l.systems);
  const grace = heldOf(l.tank, GRACE, l.priest)!;
  assert.ok(grace, "47930 held");
  assert.equal(grace.stacks, 3);
  assert.equal(grace.max, 15_000);
});

test("Grace is single-target (SPELL_ATTR5_LIMIT_N, U l.4488–4510): a Flash Heal at Teresa takes it off Valdris", () => {
  const l = priestLab(() => null, { enable: true, keep: [GRACE_TALENT], sheet: neverCrit(priestSheet([GRACE_TALENT])) });
  l.systems[0] = spellRunner(castSequence([{ spell: FLASH_HEAL, target: l.tank.id }, { spell: FLASH_HEAL, target: l.model.id }]));
  run(l.world, 1600, l.systems);
  assert.ok(heldOf(l.tank, GRACE, l.priest), "on Valdris after the first");
  run(l.world, 1600, l.systems);
  assert.ok(heldOf(l.model, GRACE, l.priest), "on Teresa after the second");
  assert.equal(heldOf(l.tank, GRACE, l.priest), undefined, "gone from Valdris");
});

test("Grace's +3 % a stack is the caster's own (U l.9578–9584: MOD_HEALING_RECEIVED of this caster): a second priest's Flash Heal gets none of it", () => {
  const l = priestLab(() => null, { enable: true, keep: [GRACE_TALENT], sheet: neverCrit(priestSheet([GRACE_TALENT])) });
  const sheet = neverCrit(priestSheet([GRACE_TALENT]));
  const other = addUnit(l.world, { kind: "player", name: "Paritypri", cls: "priest", role: "healer", pos: { x: 0, y: 4 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const fh = spellInfo(FLASH_HEAL);
  const before = healingTaken(other, l.tank, fh, 10_000);
  l.systems[0] = spellRunner(castSequence([FLASH_HEAL, FLASH_HEAL, FLASH_HEAL].map((spell) => ({ spell, target: l.tank.id }))));
  run(l.world, 5000, l.systems);
  assert.equal(heldOf(l.tank, GRACE, l.priest)?.stacks, 3);
  assert.ok(healingTaken(l.priest, l.tank, fh, 10_000) > before, "her own heals take her Grace");
  assert.equal(healingTaken(other, l.tank, fh, 10_000), before, "another priest's heal takes none of it");
});

test("the T10 2P: a Flash Heal's 33 % proc casts 70772 at the target: CalculatePct(heal, 33) / 3 a tick, 9 s", () => {
  for (let seed = 1; seed < 200; seed++) {
    const l = priestLab(() => null, { seed, enable: true, keep: [T10_2P], sheet: neverCrit(priestSheet([T10_2P])) });
    l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: FLASH_HEAL, target: l.tank.id }])));
    run(l.world, 1600, l.systems);
    const blessed = heldOf(l.tank, BLESSED_HEALING, l.priest);
    if (!blessed) continue;
    const heal = eventsOf(l.world.events, "heal").find((e) => e.spell === FLASH_HEAL)!;
    const full = heal.amount + (heal.overheal ?? 0);
    assert.equal(blessed.max, 9000);
    assert.equal(blessed.base?.[0], Math.trunc(Math.trunc(f(f(full * 33) / 100)) / 3));
    return;
  }
  assert.fail("no proc in 200 seeds");
});

test("Prayer of Healing 48072 is positive: TARGET_UNIT_LASTTARGET_AREA_PARTY 37 is no enemy target (SI l.3274–3295; the raid capture's PoH threat)", () => {
  assert.equal(isPositiveSpell(spellInfo(48072)), true);
});
