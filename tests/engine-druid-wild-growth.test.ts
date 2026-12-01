import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { addPct, auraProductF } from "../src/engine/spells/mods.ts";
import { healingTaken } from "../src/engine/spells/heal.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { wildGrowthState } from "../src/engine/spells/scripts/druid.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";

const f = Math.fround;
const WILD_GROWTH = 53251;

function raidOf(lab: ReturnType<typeof druidLab>, n: number) {
  // n more raid members around Valdris (within 15 yd), at 85 %, 75 %, … by id (no tie with the lab's 50 %).
  const out = [];
  for (let i = 0; i < n; i++) {
    const sheet = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, enhancements: false });
    const u = addUnit(lab.world, { kind: "player", name: `R${i}`, cls: "rogue", role: "melee", pos: { x: 10 + (i % 3), y: 1 + i }, facing: 0, maxHp: sheet.maxHealth, sheet });
    u.hp = Math.trunc(u.maxHp * (0.85 - i * 0.1));
    out.push(u);
  }
  return out;
}

test("the premade holds the Glyph of Wild Growth 62970 and the T10 2P bonus 70658", () => {
  const { druid } = druidLab();
  assert.ok(druid.sheet!.auras.includes(62970));
  assert.ok(druid.sheet!.auras.includes(70658));
});

test("Wild Growth takes the 6 lowest health percent of the raid within 15 yd of its target with the glyph (D l.1205–1220)", () => {
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true });
  const extra = raidOf(lab, 7);
  run(lab.world, 200, lab.systems);
  const holders = lab.world.units.filter((u) => u.auras.some((a) => a.spell === WILD_GROWTH)).map((u) => u.id);
  // The druid (100 %) is 10 yd from Valdris, the mage 12.8 yd (both in); the 6 lowest: the rogues at 25–55 %, Valdris and the mage.
  const ranked = [lab.druid, lab.tank, lab.mage, ...extra].filter((u) => Math.hypot(u.pos.x - lab.tank.pos.x, u.pos.y - lab.tank.pos.y) <= 15)
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 6).map((u) => u.id).sort((a, b) => a - b);
  assert.deepEqual(holders.sort((a, b) => a - b), ranked);
  // Effect 1 (the DUMMY at TARGET_DEST_DEST 87) takes effect 0's list (SetTargets, D l.1222–1225): one aura with both effects each.
  for (const id of holders) assert.equal(lab.world.units[id]!.auras.filter((a) => a.spell === WILD_GROWTH).length, 1);
});

test("Wild Growth at a member 35 yd away takes those within 15 yd of that member, not of the caster (63 TARGET_DEST_TARGET_ANY: TARGET_FLAG_UNIT, SI l.127–185, l.276)", () => {
  // InitExplicitTargets (S l.773–783) keeps the unit target only when the explicit target mask has a unit flag; 63 is reference TARGET,
  // check DEFAULT, so it gives TARGET_FLAG_UNIT, and the destination is the target's position (S l.1781–1789). The S3c2 finding: without
  // it the runner took the caster as the target, and the heal went to Khaonan and the mage.
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true, tankAt: 35 });
  const near = [0, 1].map((i) => {
    const sheet = sheetOf({ cls: "rogue", role: "melee", race: 1, icc: false, enhancements: false });
    const u = addUnit(lab.world, { kind: "player", name: `R${i}`, cls: "rogue", role: "melee", pos: { x: 35 - 4 * i, y: 5 + 3 * i }, facing: 0, maxHp: sheet.maxHealth, sheet });
    u.hp = Math.trunc(u.maxHp * 0.6);
    return u;
  });
  run(lab.world, 200, lab.systems);
  const holders = lab.world.units.filter((u) => u.auras.some((a) => a.spell === WILD_GROWTH)).map((u) => u.name).sort();
  assert.deepEqual(holders, [lab.tank, ...near].map((u) => u.name).sort());
  for (const u of lab.world.units.filter((x) => x.auras.some((a) => a.spell === WILD_GROWTH)))
    assert.ok(Math.hypot(u.pos.x - lab.tank.pos.x, u.pos.y - lab.tank.pos.y) <= 15, `${u.name} within 15 yd of Valdris`);
  // Khaonan and the mage stand 35 yd from Valdris: neither is healed.
  assert.ok(!lab.druid.auras.some((a) => a.spell === WILD_GROWTH) && !lab.mage.auras.some((a) => a.spell === WILD_GROWTH));
});

test("Wild Growth at five raid members or fewer takes them all, the dummy never (RaidCheck, D l.1210)", () => {
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true });
  run(lab.world, 200, lab.systems);
  const holders = lab.world.units.filter((u) => u.auras.some((a) => a.spell === WILD_GROWTH)).map((u) => u.name).sort();
  assert.deepEqual(holders, ["Almaamanar", "Khaonan", "Valdris"]);
});

test("Wild Growth's ticks: +6 % at the first, then −1.4 % a tick with the T10 2P (D l.2084–2098): int32(base + CalculatePct(base, bonus))", () => {
  const lab = druidLab(castOnce(WILD_GROWTH, () => lab.tank), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 50, systems);
  const held = tank.auras.find((a) => a.spell === WILD_GROWTH && a.source === druid.id)!;
  const state = wildGrowthState(held);
  assert.equal(state.reduction, addPct(f(2), -30));
  run(world, 8000, systems);
  const ticks = casterState(druid)!.heals.filter((h) => h.spell === WILD_GROWTH && h.target === tank.id);
  assert.equal(ticks.length, 7);
  ticks.forEach((h, n) => {
    const amount = Math.trunc(f(state.base + f(f(state.base * f(6 - f(state.reduction * n))) / 100)));
    const done = Math.trunc(f(f(amount) * auraProductF(druid, 136)));
    const heal = healingTaken(druid, tank, spellInfo(WILD_GROWTH), done, { kind: "dot" });
    assert.equal(h.heal, h.crit ? heal + Math.trunc(heal / 2) : heal, `tick ${n + 1}`);
  });
  assert.ok(ticks[0]!.heal > ticks[6]!.heal, "it falls");
});

test("a recast on a running Wild Growth recalculates: SetTickHeal's AddPct(−30) again, 2 → 1.4 → 0.98, and the ticks count from 1 (SA l.1072–1074, SAE l.578)", () => {
  // Wild Growth lasts 7 s and its category cooldown is 6 s: a recast at 6 s finds the first still on Valdris.
  let n = 0;
  const lab = druidLab((_w, _u, at) => (n < 2 && at >= n * 6000 ? (n++, { spell: WILD_GROWTH, target: lab.tank.id }) : null), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 6100, systems);
  const held = tank.auras.find((a) => a.spell === WILD_GROWTH && a.source === druid.id)!;
  assert.equal(n, 2, "recast at 6 s");
  assert.equal(held.since, 0, "the same aura, refreshed");
  assert.equal(wildGrowthState(held).reduction, addPct(addPct(f(2), -30), -30));
  // The reapply's periodicReset (S l.3251: RefreshTimers → CalculatePeriodic with create, SAE l.659–664): the first tick after the recast
  // is tick 1 again, +6 %, one second on.
  run(world, 1000, systems);
  const after = casterState(druid)!.heals.filter((h) => h.spell === WILD_GROWTH && h.target === tank.id && h.at > 6000);
  assert.equal(after[0]!.at, 7000);
  const s = wildGrowthState(held);
  const first = Math.trunc(f(s.base + f(f(s.base * 6) / 100)));
  const heal = healingTaken(druid, tank, spellInfo(WILD_GROWTH), Math.trunc(f(f(first) * auraProductF(druid, 136))), { kind: "dot" });
  assert.equal(after[0]!.heal, after[0]!.crit ? heal + Math.trunc(heal / 2) : heal);
});

test("a new Wild Growth after the old one ran out has a new script object: its reduction starts from 2 again (one AddPct: 1.4)", () => {
  let n = 0;
  const lab = druidLab((_w, _u, at) => (n < 2 && at >= n * 8000 ? (n++, { spell: WILD_GROWTH, target: lab.tank.id }) : null), { enable: true });
  const { world, druid, tank, systems } = lab;
  run(world, 8100, systems);
  assert.equal(n, 2);
  const held = tank.auras.find((a) => a.spell === WILD_GROWTH && a.source === druid.id)!;
  assert.equal(held.since, 8000);
  assert.equal(wildGrowthState(held).reduction, addPct(f(2), -30));
});
