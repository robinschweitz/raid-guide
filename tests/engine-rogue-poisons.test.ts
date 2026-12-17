// The Combat Rogue's poisons and her axes (17 Dec 2026): Instant Poison IX on the main hand and Deadly Poison IX on the off hand as
// temporary enchants (specs.ts SPECS imbues; Player::CastItemCombatSpell P l.7430–7604, procs.ts castItemCombatSpell), Improved Poisons'
// chance and procs per minute, spell_rog_deadly_poison (ROG l.217–304), Savage Combat's periodic check (spell_rog_savage_combat ROG l.69–93),
// Shiv's 100 % (P l.7584–7586) and Hack and Slash's extra attack (extraAttacks.ts).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { startAttack, getAttackTime } from "../src/engine/spells/swing.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { damageDone, damageTaken } from "../src/engine/spells/damage.ts";
import { ppmOfSpeed } from "../src/engine/spells/procs.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { totalAttackPower } from "../src/engine/character/sheet.ts";

const INSTANT = 57965, DEADLY = 57970, SAVAGE_COMBAT = 58683, HACK_AND_SLASH = 66923, SHIV = 5938, SHIV_HIT = 5940;
const f = Math.fround;

function rogue(seed = 7) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Schatten", cls: "rogue", role: "melee" }];
  const { world, systems } = buildScenario({ profile: "azerothcore", seed, difficulty: "10n", start: "pull", playbook, controlled: "melee", controlledClass: "rogue" });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.target = dummy.id;
  me.pos = { x: dummy.pos.x + 2, y: dummy.pos.y };
  me.facing = Math.PI;
  return { world, systems, me, dummy };
}

const deadlyStacks = (dummy: { auras: { spell: number; stacks?: number }[] }): number => dummy.auras.find((a) => a.spell === DEADLY)?.stacks ?? 0;

test("the premade wields the BiS table's axes; Instant Poison IX on the main hand, Deadly Poison IX on the off hand, temporary, after the permanent enchant", () => {
  const { me } = rogue();
  assert.equal(me.sheet!.mainHand?.entry, 50012, "Havoc's Call's lowest version (mod-playerbots BiS table l.2774)");
  assert.equal(me.sheet!.offHand?.entry, 50411, "Scourgeborne Waraxe's lowest version (l.2775)");
  assert.equal(getAttackTime(me, 0) >= 2000, true, "a slow main hand");
  const temp = me.sheet!.weaponEnchantProcs.filter((p) => p.temporary);
  assert.deepEqual(temp.map((p) => [p.hand, p.enchant, p.spell, p.amount]), [[0, 3769, INSTANT, 100], [1, 3771, DEADLY, 30]]);
  // Each hand's permanent enchant first (P l.7522: PERM_ENCHANTMENT_SLOT 0 before TEMP_ENCHANTMENT_SLOT 1).
  for (const hand of [0, 1] as const) {
    const own = me.sheet!.weaponEnchantProcs.filter((p) => p.hand === hand);
    assert.equal(own.at(-1)!.temporary, true);
  }
});

test("Improved Poisons 3/3: Instant Poison's 8.53 procs per minute +30 % (SPELLMOD_PROC_PER_MINUTE), Deadly Poison's 30 % +12 (SPELLMOD_CHANCE_OF_SUCCESS)", () => {
  const { me } = rogue();
  const speed = getAttackTime(me, 0);
  assert.equal(ppmOfSpeed(me, recordOf(INSTANT)!, speed, 8.53), f(f(speed * f(f(8.53) * f(1.3))) / 600));
  assert.equal(applyModF(me, spellInfo(DEADLY), OP.CHANCE_OF_SUCCESS, 30), 42);
  // A run: both poisons land at about their rates (a seeded fight of 10 minutes).
  const { world, systems, me: r, dummy } = rogue(11);
  startAttack(r, dummy.id, world.time);
  run(world, 600_000, systems);
  const deadly = eventsOf(world.events, "spell").filter((e) => e.unit === r.id && e.spell === DEADLY).length;
  const instant = eventsOf(world.events, "spell").filter((e) => e.unit === r.id && e.spell === INSTANT).length;
  assert.ok(deadly > 100 && instant > 100, `${deadly} Deadly, ${instant} Instant`);
});

test("Deadly Poison at 5 stacks applies the main hand's Instant Poison (spell_rog_deadly_poison ROG l.252–295); below 5 it does not", () => {
  const { world, me, dummy } = rogue();
  const instants = () => eventsOf(world.events, "spell").filter((e) => e.unit === me.id && e.spell === INSTANT).length;
  let guard = 0;
  while (deadlyStacks(dummy) < 5) {
    const stacks = deadlyStacks(dummy), before = instants();
    castTriggered(world, me, dummy, DEADLY, world.time, { castItem: 17 });
    // Below 5 stacks before the hit: no Instant Poison.
    if (stacks < 5) assert.equal(instants(), before, `no Instant Poison at ${stacks} stacks`);
    assert.ok(++guard < 50);
  }
  for (let n = 0; n < 20; n++) {
    const before = instants(), misses = eventsOf(world.events, "miss").length;
    castTriggered(world, me, dummy, DEADLY, world.time, { castItem: 17 });
    // A Deadly Poison that missed has no AfterHit cast (BeforeHit's stack count only on a hit, ROG l.231–233).
    if (eventsOf(world.events, "miss").length > misses) continue;
    assert.equal(instants(), before + 1, "the other weapon's Instant Poison");
  }
  // From the main hand (castItem 16) the other weapon is the off hand: its poison is Deadly Poison itself, skipped (IsEqual, l.284).
  const before = instants();
  castTriggered(world, me, dummy, DEADLY, world.time, { castItem: 16 });
  assert.equal(instants(), before);
});

test("Instant Poison IX: 300–400 + 0.1 × AP (spell_bonus_data), done and taken as direct damage", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, me, dummy } = rogue(seed);
    castTriggered(world, me, dummy, INSTANT, world.time, { castItem: 16 });
    const hit = eventsOf(world.events, "damage").find((e) => e.spell === INSTANT);
    if (!hit || hit.crit || hit.resisted) continue;
    const spell = spellInfo(INSTANT);
    const [min, max] = [300, 400].map((v) => damageTaken(me, dummy, spell, damageDone(world, me, dummy, spell, 0, v, "direct"), "direct"));
    assert.ok(hit.amount >= min! && hit.amount <= max!, `${hit.amount} not in ${min}–${max}`);
    // The AP part: 0.1 × the attack power before the done percentages (the slope over the base value).
    const zero = damageDone(world, me, dummy, spell, 0, 0, "direct");
    const slope = (damageDone(world, me, dummy, spell, 0, 100_000, "direct") - zero) / 100_000;
    const ap = totalAttackPower(me.sheet!);
    assert.ok(Math.abs(zero / slope - 0.1 * ap) < 2, `${zero / slope} against 0.1 × ${ap}`);
    return;
  }
  assert.fail("40 seeds without a plain Instant Poison hit");
});

test("Savage Combat 58683 comes from Deadly Poison's hit and goes within 1 s of the rogue's last poison (spell_rog_savage_combat)", () => {
  const { world, systems, me, dummy } = rogue();
  let guard = 0;
  while (!dummy.auras.some((a) => a.spell === SAVAGE_COMBAT)) {
    castTriggered(world, me, dummy, DEADLY, world.time, { castItem: 17 });
    assert.ok(++guard < 20);
  }
  const savage = dummy.auras.find((a) => a.spell === SAVAGE_COMBAT)!;
  assert.equal(savage.source, me.id);
  assert.equal(savage.periodic?.every, 1000, "CalcPeriodic's 1 s");
  run(world, 2000, systems);
  assert.ok(dummy.auras.some((a) => a.spell === SAVAGE_COMBAT), "kept while Deadly Poison is on");
  const at = world.time;
  removeAuraEntry(world, dummy, dummy.auras.find((a) => a.spell === DEADLY)!, "default", at);
  run(world, 1100, systems);
  assert.ok(!dummy.auras.some((a) => a.spell === SAVAGE_COMBAT), "gone at its next update");
});

test("Shiv applies the off hand's Deadly Poison always (Player::CastItemCombatSpell P l.7584–7586)", () => {
  let checked = 0;
  for (let seed = 1; seed <= 30 && checked < 5; seed++) {
    const { world, systems, me } = rogue(seed);
    me.power = 100;
    const bar = barOf("rogue:melee");
    applyInputs(world, me, bar, [{ kind: "action", n: bar.spells.indexOf(SHIV) + 1 }], []);
    run(world, 50, systems);
    const hit = eventsOf(world.events, "damage").some((e) => e.spell === SHIV_HIT);
    if (!hit) continue;
    assert.ok(eventsOf(world.events, "spell").some((e) => e.unit === me.id && e.spell === DEADLY), `seed ${seed}: Deadly Poison with Shiv's hit`);
    checked++;
  }
  assert.equal(checked, 5);
});

test("Hack and Slash 66923 (axes): one extra main-hand swing at the next update, which itself procs no extra attack (SAE l.1278–1299)", () => {
  const { world, systems, me, dummy } = rogue();
  startAttack(me, dummy.id, world.time);
  run(world, 300_000, systems);
  const procs = eventsOf(world.events, "spell").filter((e) => e.unit === me.id && e.spell === HACK_AND_SLASH);
  assert.ok(procs.length > 5, `${procs.length} procs`);
  const swings = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.source === me.id && e.spell === 6603);
  for (const p of procs) {
    // The extra swing one world step on (the next Unit::Update, extraAttacks.ts [I]).
    assert.ok(swings.some((s) => s.t === p.t + world.step), `an extra swing after the proc at ${p.t}`);
    // No Hack and Slash from that extra swing.
    assert.ok(!procs.some((q) => q.t === p.t + world.step), `no chained proc at ${p.t + world.step}`);
  }
});
