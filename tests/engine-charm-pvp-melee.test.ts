// Charmed runners Task 6: a player's white swing at a player (RollMeleeOutcomeAgainst U l.2990–3189): no glancing, no crushing, dodge only
// from the front half, the victim's own chances from his sheet; the melee spells' roll at a player (MeleeSpellHitResult U l.3359–3528); a
// charmed caster swings (Unit::Attack U l.7109–7262; PU l.2072); a charmed player's scale aura doubles his reach (Player::SetObjectScale).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { pvpTable, swing } from "../src/engine/spells/melee.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { startAttack, stopAttack } from "../src/engine/spells/swing.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { run } from "../src/engine/world.ts";
import { charmWorld, withCharms, SCALE_AURA, holds } from "./charm-helpers.ts";

const f = Math.fround;

test("Durgur at Valdris, face to face: the table from both sheets", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  durgur.pos = { x: valdris.pos.x + 3, y: valdris.pos.y };
  valdris.facing = Math.atan2(durgur.pos.y - valdris.pos.y, durgur.pos.x - valdris.pos.x);
  const t = pvpTable(world, durgur, valdris, 0);
  const vs = avoidanceSheet(valdris), as = durgur.sheet!;
  const expertise = Math.trunc(f(f(as.meleeExpertise[0] / 4) * 100));
  assert.equal(t.glancing, null);
  assert.equal(t.crushing, null);
  assert.equal(t.dodge, Math.trunc(f(f(vs.realDodge) * 100)) - expertise);
  assert.equal(t.parry, Math.trunc(f(f(vs.realParry) * 100)) - expertise);
  assert.equal(t.block, 0, "Valdris carries no shield");
  // Miss: 5 + Valdris's missFromDefense, the skill difference (Durgur's 400 at Valdris's maximum 400: 0), − Durgur's melee hit; 0 … 60.
  const miss = Math.min(60, Math.max(0, f(f(f(5 + f(vs.missFromDefense)) + 0) - f(as.meleeHit))));
  assert.equal(as.weaponSkill[0], 400);
  assert.equal(t.miss, Math.trunc(f(miss * 100)));
  // Crit: Durgur's melee crit, − Valdris's resilience (ApplyResilience U l.3676–3679), − 0.04 × (Valdris's defence − 400)
  // (GetCritChanceFromSkillDiff's player rule).
  const crit = f(f(f(as.meleeCrit) - f(vs.resilience)) + f(-(vs.defense - 400) * f(0.04)));
  assert.equal(t.crit, Math.trunc(f(Math.max(0, crit) * 100)));
  assert.equal(t.skillBonus, 0);
});

test("from behind: no dodge, parry or block for a player victim (l.3047–3049, l.3081–3084)", () => {
  const { world, unit } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  durgur.pos = { x: valdris.pos.x + 3, y: valdris.pos.y };
  valdris.facing = Math.atan2(valdris.pos.y - durgur.pos.y, valdris.pos.x - durgur.pos.x);
  const t = pvpTable(world, durgur, valdris, 0);
  assert.deepEqual([t.dodge, t.parry, t.block], [0, 0, 0]);
});

test("a caster's swing starts with the charm option, and is refused without it (swing.ts startAttack)", () => {
  const { world, unit } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  assert.throws(() => startAttack(mage, valdris.id, world.time), /not a melee spec/);
  startAttack(mage, valdris.id, world.time, { charm: true });
  assert.equal(casterState(mage)!.melee.target, valdris.id);
  stopAttack(mage);
  assert.equal(casterState(mage)!.melee.charmed, undefined);
});

test("a charmed mage's white swings land on Valdris through the PvP table: no glancing, the charm's +200 % in the weapon", () => withCharms(() => {
  const { world, unit, boss } = charmWorld();
  const [mage, valdris] = [unit("Almaamanar"), unit("Valdris")];
  applyDominateMind(world, boss, mage);
  mage.pos = { x: valdris.pos.x + 1, y: valdris.pos.y };
  mage.facing = Math.atan2(valdris.pos.y - mage.pos.y, valdris.pos.x - mage.pos.x);
  const from = world.events.length;
  const outcomes = new Set<string>();
  // AttackerStateUpdate's white swing (melee.ts swing) 200 times at one ms: the PvP table's outcomes, never glancing or crushing.
  for (let n = 0; n < 200; n++) outcomes.add(swing(world, mage, valdris, 0, world.time).outcome);
  assert.ok(!outcomes.has("glancing") && !outcomes.has("crushing"), [...outcomes].join(", "));
  assert.ok(outcomes.has("normal"));
  const hits = eventsOf(world.events.slice(from), "damage").filter((e) => e.source === mage.id && e.spell === 6603);
  assert.ok(hits.length > 0 && hits.every((e) => e.unit === valdris.id));
}));

test("the scale aura doubles a charmed player's combat reach and takes it back with the charm (Player::SetObjectScale)", () => withCharms(() => {
  const { world, systems, unit, boss } = charmWorld();
  const valdris = unit("Valdris");
  assert.equal(valdris.combatReach, 1.5);
  applyDominateMind(world, boss, valdris);
  assert.ok(holds(valdris, SCALE_AURA));
  assert.equal(valdris.combatReach, 3);
  run(world, 13_000, systems);
  assert.ok(!holds(valdris, SCALE_AURA));
  assert.equal(valdris.combatReach, 1.5);
}));

test("resilience at a player victim of a player (ApplyResilience U l.14888–14941): the crit's 2.2 × rating, then 2 × rating, in float", async () => {
  const { resilienceReduced } = await import("../src/engine/spells/melee.ts");
  const { world, unit, boss } = charmWorld();
  const [durgur, valdris] = [unit("Durgur"), unit("Valdris")];
  const rating = f(avoidanceSheet(valdris).resilience);
  assert.ok(rating > 0, "Valdris's gear carries resilience");
  const pct = (d: number, rate: number) => Math.trunc(f(f(d * f(Math.min(f(rating * f(rate)), rate === 2 ? 100 : 33))) / 100));
  assert.equal(resilienceReduced(world, durgur, valdris, 10_000, false), 10_000 - pct(10_000, 2));
  const afterCrit = 20_000 - pct(20_000, 2.2);
  assert.equal(resilienceReduced(world, durgur, valdris, 20_000, true), afterCrit - pct(afterCrit, 2));
  assert.equal(resilienceReduced(world, boss, valdris, 10_000, false), 10_000, "a creature's hit: CanApplyResilience is false");
});

test("Frost Fever on a charmed player: its slow counts once however many DKs hold it on him (HandleModMeleeSpeedPct SAE l.4840–4857, group 1059)", async () => {
  const { attackSpeedOf } = await import("../src/engine/spells/swing.ts");
  const { addAuraFrom } = await import("../src/engine/combat.ts");
  const { hasteFactor } = await import("../src/engine/spells/mods.ts");
  const FROST_FEVER = 55095;
  const { world, unit, boss } = charmWorld();
  const [valdris, durgur] = [unit("Valdris"), unit("Durgur")];
  const before = attackSpeedOf(valdris, 0);
  addAuraFrom(world, valdris, FROST_FEVER, 15_000, durgur);
  const one = attackSpeedOf(valdris, 0);
  const by = hasteFactor(-14);
  assert.deepEqual(one, { field: f(before.field * by), pct: f(before.pct * by) });
  // A second holder's Frost Fever: the group value (−14) is at least its amount, so it adds nothing (SAE l.4849–4851).
  addAuraFrom(world, valdris, FROST_FEVER, 15_000, boss);
  assert.equal(valdris.auras.filter((a) => a.spell === FROST_FEVER).length, 2);
  assert.deepEqual(attackSpeedOf(valdris, 0), one);
});

test("two DKs' Frost Fevers of different strength on a charmed player: only the stronger slows, and when it ends the weaker takes over (SAE l.4840–4857) [Fable, 7 Dec 2026, Q3]", async () => {
  const { attackSpeedOf } = await import("../src/engine/spells/swing.ts");
  const { addAuraFrom, removeAuraEntry } = await import("../src/engine/combat.ts");
  const { hasteFactor } = await import("../src/engine/spells/mods.ts");
  const FROST_FEVER = 55095;
  const { world, unit, boss } = charmWorld();
  const [valdris, durgur] = [unit("Valdris"), unit("Durgur")];
  const before = attackSpeedOf(valdris, 0);
  addAuraFrom(world, valdris, FROST_FEVER, 15_000, durgur);
  addAuraFrom(world, valdris, FROST_FEVER, 15_000, boss);
  const [weak, strong] = valdris.auras.filter((a) => a.spell === FROST_FEVER);
  // The second one stronger: effect 1 (MOD_MELEE_HASTE 138) at −20 against the first's −14.
  assert.ok(weak && strong && weak.amounts === undefined, "both at their base points (−14)");
  strong.amounts = { 1: -20 };
  const byStrong = hasteFactor(-20), byWeak = hasteFactor(-14);
  assert.deepEqual(attackSpeedOf(valdris, 0), { field: f(before.field * byStrong), pct: f(before.pct * byStrong) });
  removeAuraEntry(world, valdris, strong, "expire");
  assert.deepEqual(attackSpeedOf(valdris, 0), { field: f(before.field * byWeak), pct: f(before.pct * byWeak) });
});

test("two DKs' Frost Fever on a creature count once too (creature.ts creatureAttackTime, the same group value)", async () => {
  const { creatureAttackTime } = await import("../src/engine/creature.ts");
  const { addAuraFrom } = await import("../src/engine/combat.ts");
  const { world, unit, boss } = charmWorld();
  for (const a of boss.auras.filter((x) => x.spell === 55095)) boss.auras.splice(boss.auras.indexOf(a), 1);
  addAuraFrom(world, boss, 55095, 15_000, unit("Durgur"));
  const one = creatureAttackTime(boss, 2000);
  addAuraFrom(world, boss, 55095, 15_000, unit("Valdris"));
  assert.equal(boss.auras.filter((a) => a.spell === 55095).length, 2);
  assert.deepEqual(creatureAttackTime(boss, 2000), one);
});
