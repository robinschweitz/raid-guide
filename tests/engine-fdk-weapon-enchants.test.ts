// S12a2 Task 5: Player::CastItemCombatSpell (P l.7430–7604), general for the weapons' type-1 enchants [Fable, 6 Dec 2026, S12 Q3], and the
// Rune of Razorice 3370 on Kalexand's main hand (Razor Frost 50401, Frost Vulnerability 51714).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { swing, weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castItemCombatSpell, enchantProcApplies, HIT, PROC } from "../src/engine/spells/procs.ts";
import { enableCaster, type Decider } from "../src/engine/spells/runner.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, frostSheet, scripted } from "./frost-helpers.ts";

const RAZOR_FROST = 50401, FROST_VULNERABILITY = 51714, UNHOLY_STRENGTH = 53365, OBLITERATE = 51425, ICY_TOUCH = 49909, FROST_STRIKE = 55268;
const ENCHANT_SPELLS = [RAZOR_FROST, FROST_VULNERABILITY, UNHOLY_STRENGTH];
const enchanted = (seed = 1, decide: Decider = () => null) => frostLab(decide, { seed, enable: true, sheet: frostSheet([], { enhancements: true }) });
/** The enchant spells' events in order: Razor Frost's damage or miss, Frost Vulnerability's aura or miss, Unholy Strength's aura. */
const enchantEvents = (lab: ReturnType<typeof frostLab>) =>
  lab.world.events.filter((e) => (e.e === "damage" || e.e === "miss" || (e.e === "aura" && e.on)) && ENCHANT_SPELLS.includes(e.spell)).map((e) => (e as { spell: number }).spell);

test("enchantProcApplies (P l.7535–7550): procEx against the hit mask, else TAKEN_DAMAGE; WHITE_HIT not from a spell's procVictim", () => {
  const row = (procEx: number, attributes: number) => ({ customChance: 0, ppm: 0, procEx, attributes });
  assert.equal(enchantProcApplies(undefined, PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL), true);
  assert.equal(enchantProcApplies(undefined, PROC.TAKEN_MELEE_AUTO_ATTACK, HIT.MISS), false, "no TAKEN_DAMAGE");
  assert.equal(enchantProcApplies(row(HIT.CRITICAL, 0), PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL), false, "procEx wants a crit");
  assert.equal(enchantProcApplies(row(HIT.CRITICAL, 0), PROC.TAKEN_MELEE_AUTO_ATTACK, HIT.CRITICAL), true, "procEx replaces the TAKEN_DAMAGE test");
  assert.equal(enchantProcApplies(row(0, 0x2), PROC.TAKEN_SPELL_MELEE_DMG_CLASS | PROC.TAKEN_DAMAGE, HIT.NORMAL), false, "ENCHANT_PROC_ATTR_WHITE_HIT");
  assert.equal(enchantProcApplies(row(0, 0x2), PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL), true);
});

test("a main-hand swing that deals damage casts Razor Frost, then Frost Vulnerability, at the target (amount 100, P l.7570)", () => {
  let checked = 0;
  for (let seed = 1; seed <= 40 && checked < 5; seed++) {
    const lab = enchanted(seed);
    const r = swing(lab.world, lab.dk, lab.dummy, 0, 0);
    const seen = enchantEvents(lab).filter((s) => s !== UNHOLY_STRENGTH);
    if (r.damage + (r.absorbed ?? 0) === 0) { assert.deepEqual(seen, [], "no TAKEN_DAMAGE, no enchant (P l.7541–7547)"); continue; }
    assert.deepEqual(seen, [RAZOR_FROST, FROST_VULNERABILITY]);
    checked++;
  }
  assert.equal(checked, 5);
});

test("an off-hand swing casts neither (the off hand's item is Fallen Crusader's: the slot check, P l.7448–7468)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = enchanted(seed);
    swing(lab.world, lab.dk, lab.dummy, 1, 0);
    assert.deepEqual(enchantEvents(lab).filter((s) => s !== UNHOLY_STRENGTH), []);
  }
});

test("Razor Frost: a frost hit, never a crit; Frost Vulnerability stacks to 5 on the dummy from Kalexand", () => {
  const lab = enchanted(2);
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 60_000, lab.systems);
  const frost = eventsOf(lab.world.events, "damage").filter((e) => e.spell === RAZOR_FROST);
  assert.ok(frost.length >= 5);
  assert.ok(frost.every((e) => e.crit === undefined), "SPELL_ATTR2_CANT_CRIT");
  const fv = lab.dummy.auras.find((a) => a.spell === FROST_VULNERABILITY && a.source === lab.dk.id);
  assert.equal(fv?.stacks, 5);
});

test("Obliterate's hit casts both (S l.2969–2971, BASE_ATTACK); Icy Touch (magic class) casts neither", () => {
  let hit = false;
  for (let seed = 1; seed <= 40 && !hit; seed++) {
    const lab = enchanted(seed, castSequence([OBLITERATE]));
    run(lab.world, 100, lab.systems);
    if (eventsOf(lab.world.events, "miss").some((e) => e.spell === OBLITERATE)) continue;
    assert.deepEqual(enchantEvents(lab).filter((s) => s !== UNHOLY_STRENGTH), [RAZOR_FROST, FROST_VULNERABILITY]);
    hit = true;
  }
  assert.ok(hit, "an Obliterate that hit");
  for (let seed = 1; seed <= 10; seed++) {
    const lab = enchanted(seed, castSequence([ICY_TOUCH]));
    run(lab.world, 100, lab.systems);
    assert.deepEqual(enchantEvents(lab), []);
  }
});

test("nothing for a dead target or in Ghost Wolf, and no draw (P l.7432–7438)", () => {
  const lab = enchanted();
  lab.dk.rng = scripted(0.5, 8);
  lab.dummy.alive = false;
  castItemCombatSpell(lab.world, lab.dk, lab.dummy, 0, PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL, 0);
  lab.dummy.alive = true;
  lab.dk.sheet = { ...lab.dk.sheet!, form: 16 };
  castItemCombatSpell(lab.world, lab.dk, lab.dummy, 0, PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL, 0);
  assert.equal(lab.dk.rng!.script!.length, 8);
  assert.deepEqual(enchantEvents(lab), []);
});

test("an enchant without amount and without a PPM or custom row is an error (GetWeaponProcChance U l.10277–10286 not built)", () => {
  const lab = enchanted();
  lab.dk.sheet = { ...lab.dk.sheet!, weaponEnchantProcs: [{ hand: 0, enchant: 3370, spell: RAZOR_FROST, amount: 0 }] };
  assert.throws(() => castItemCombatSpell(lab.world, lab.dk, lab.dummy, 0, PROC.TAKEN_MELEE_AUTO_ATTACK | PROC.TAKEN_DAMAGE, HIT.NORMAL, 0), /GetWeaponProcChance/);
});

test("the runner enables Kalexand with his weapon enchants (the S12a1 refusal is gone)", () => {
  assert.doesNotThrow(() => frostLab(() => null, { sheet: frostSheet([], { enhancements: true }), enable: true }));
});

test("a runner wearing an item with a chance-on-hit spell is refused (P l.7476–7519 not built) [Q3]", () => {
  const sheet = { ...frostSheet([], { enhancements: true }), itemOnHitSpells: [{ slot: 16, spell: 12345 }] };
  const lab = frostLab(() => null, { sheet });
  assert.throws(() => enableCaster(lab.dk), /ITEM_SPELLTRIGGER_CHANCE_ON_HIT/);
});

test("Frost Vulnerability ×5 raises Kalexand's Frost Strike by 10 % (MOD_DAMAGE_FROM_CASTER on its class mask, U l.10176–10181)", () => {
  const strike = (stacks: number) => {
    const lab = frostLab();
    for (let k = 0; k < stacks; k++) castTriggered(lab.world, lab.dk, lab.dummy, FROST_VULNERABILITY, 0);
    if (stacks) assert.equal(lab.dummy.auras.find((a) => a.spell === FROST_VULNERABILITY)?.stacks, stacks);
    return weaponEffectDamage(lab.world, lab.dk, lab.dummy, spellInfo(FROST_STRIKE), { spell: FROST_STRIKE, applied: [] }, scripted(0.5));
  };
  const [plain, five] = [strike(0), strike(5)];
  assert.ok(Math.abs(five - plain * 1.1) <= 1, `${plain} → ${five}`);
});
