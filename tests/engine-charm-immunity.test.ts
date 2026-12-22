// Charmed runners Task 11: the school immunity primitive [Fable, 7 Dec 2026, Checkpoint A]: Ice Block 45438 with Hypothermia 41425 (Q3),
// Cyclone 33786 at a raid player; the immunity read at the hit (SpellHitResult O l.3755–3758, HasSchoolImmunityForMask U l.9666–9691), at
// the periodic tick (SAE l.6312, l.6603), at the white swing (CalculateMeleeDamage U l.1728–1747); Ice Block's purge (SAE l.4051–4065);
// the threat reference's SUPPRESSED state (ThreatReference::ShouldBeSuppressed TM l.123–134, EvaluateSuppressed l.374–390, AddThreat
// l.477–484).
import { test } from "node:test";
import assert from "node:assert/strict";
import { holds, withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { addAura, addThreat, heal, removeAuraEntry, reselectVictim, strike } from "../src/engine/combat.ts";
import type { Unit, World } from "./charm-helpers.ts";
import { isImmuneToSpell } from "../src/engine/spells/immunity.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { casterView } from "../src/engine/spells/view.ts";
import { applyAura } from "../src/engine/spells/auras.ts";
import { unitRng } from "../src/engine/rng.ts";
import { moduleDamage } from "../src/engine/spells/taken.ts";

const ICE_BLOCK = 45438, HYPOTHERMIA = 41425, CYCLONE = 33786, SHADOW_WORD_PAIN = 48125, MIND_BLAST = 48127, RENEW = 48068;
const ABOLISH_DISEASE = 552, FLASH_OF_LIGHT = 48785, MISERY = 33198, CLOAK_OF_SHADOWS = 31224;
// Lady Deathwhisper's Shadow Bolt: a direct module spell (SCHOOL_DAMAGE at TARGET_UNIT_TARGET_ENEMY). Death and Decay 71001, used here before,
// is a persistent area's periodic damage, whose ticks roll their own hit (spells/rolls.ts persistentAreaTickHit).
const SHADOW_BOLT = 71254;

const immuneMisses = (world: World, from: number, source: Unit, unit: Unit, spell: number): number =>
  eventsOf(world.events.slice(from), "miss").filter((e) => e.source === source.id && e.unit === unit.id && e.spell === spell && e.outcome === "immune").length;

/** A raid runner's cast at once, its cooldowns and GCD cleared. */
function castNow(world: World, run: (ms: number) => void, caster: Unit, spell: number, target: Unit, ms: number): number {
  const state = casterState(caster)!;
  state.cooldowns = {}; state.gcd = {};
  const from = world.events.length;
  requestCast(caster, { spell, target: target.id }, world.time);
  run(ms);
  return from;
}

test("Ice Block from a charmed mage: a Shadow Word: Pain on him purged, stunned, immune to a hostile spell and a swing; Hypothermia blocks the next (SAE l.4012–4065, MAGE l.1529–1549)", () => withCharms(() => {
  const c = charmedCaster("Almaamanar", "Stalorent", 10, { quiet: true });
  const priest = c.victim;
  castNow(c.world, c.run, priest, SHADOW_WORD_PAIN, c.me, 500);
  assert.ok(holds(c.me, SHADOW_WORD_PAIN), "the uncharmed priest's Shadow Word: Pain on the charmed mage");
  addAura(c.world, c.me, 71204, 30_000, c.boss); // Lady Deathwhisper's Touch of Insignificance (22 Dec 2026)
  c.cast(ICE_BLOCK, c.me, 200);
  assert.ok(holds(c.me, ICE_BLOCK));
  assert.ok(holds(c.me, HYPOTHERMIA), "the precast and the script's Hypothermia");
  assert.ok(!holds(c.me, SHADOW_WORD_PAIN), "a negative shadow aura purged (PURGES_EFFECT, a positive spell)");
  assert.ok(!holds(c.me, 71204), "Touch of Insignificance purged (spell_custom_attr 0x1000: negative)");
  assert.ok(holds(c.me, 71289), "Dominate Mind stays: SPELL_ATTR0_NO_IMMUNITIES (CanDispelAura SI l.1391–1392)");
  // The priest's Mind Blast: SPELL_MISS_IMMUNE before any roll.
  let from = castNow(c.world, c.run, priest, MIND_BLAST, c.me, 2500);
  assert.equal(immuneMisses(c.world, from, priest, c.me, MIND_BLAST), 1);
  assert.equal(eventsOf(c.world.events.slice(from), "damage").filter((e) => e.unit === c.me.id && e.spell === MIND_BLAST).length, 0);
  // The boss's white swing: IsImmunedToDamageOrSchool (no caster, so no friendly exception) before any draw.
  from = c.world.events.length;
  const hp = c.me.hp;
  assert.equal(strike(c.world, c.boss, c.me, 5000), "miss");
  assert.equal(immuneMisses(c.world, from, c.boss, c.me, 6603), 1);
  assert.equal(c.me.hp, hp);
  // Stunned: no cast of his own.
  const detail: { result?: string } = {};
  assert.equal(planCast(c.world, c.me, { spell: 42833, target: priest.id }, c.world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_STUNNED");
  // Ice Block ends at 10 s; Hypothermia (30 s) refuses the next one.
  c.run(10_000);
  assert.ok(!holds(c.me, ICE_BLOCK));
  assert.ok(holds(c.me, HYPOTHERMIA));
  c.state.cooldowns = {}; c.state.gcd = {};
  const again: { result?: string } = {};
  assert.equal(planCast(c.world, c.me, { spell: ICE_BLOCK, target: c.me.id }, c.world.time, again), "aura");
  assert.equal(again.result, "SPELL_FAILED_CASTER_AURASTATE");
}));

test("Cyclone at a raid player: a friend's heal and HoT tick immune (SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS), the boss's swing immune, a second Cyclone immune, his reference suppressed until he causes threat", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Stalorent", 10, { quiet: true });
  const priest = c.victim, paladin = c.unit("Durgur");
  castNow(c.world, c.run, priest, RENEW, priest, 100);
  assert.ok(holds(priest, RENEW));
  assert.ok(c.boss.threat[priest.id] !== undefined, "the healer is on the boss's list");
  c.cast(CYCLONE, priest, 1700);
  assert.ok(holds(priest, CYCLONE));
  assert.ok(c.boss.threatSuppressed?.includes(priest.id), "EvaluateSuppressed: immune to the boss's physical melee (TM l.127)");
  // Renew's ticks while cycloned: IsImmunedToAuraPeriodicTick, the friendly caster not ignored for Cyclone.
  let from = c.world.events.length;
  c.run(3000);
  assert.ok(immuneMisses(c.world, from, priest, priest, RENEW) >= 1);
  assert.equal(eventsOf(c.world.events.slice(from), "heal").filter((e) => e.unit === priest.id && e.spell === RENEW).length, 0);
  // A model's heal (combat.ts heal, spell 0) and the boss's swing.
  from = c.world.events.length;
  heal(c.world, paladin, priest, 0, 1000);
  assert.equal(immuneMisses(c.world, from, paladin, priest, 0), 1);
  assert.equal(strike(c.world, c.boss, priest, 5000), "miss");
  assert.equal(immuneMisses(c.world, from, c.boss, priest, 6603), 1);
  // A second Cyclone: the held hostile immunity counts against itself (HasSchoolImmunityForMask l.9675–9677: only a positive spell's skips).
  c.state.cooldowns = {}; c.state.gcd = {};
  from = c.cast(CYCLONE, priest, 1700);
  assert.equal(immuneMisses(c.world, from, c.me, priest, CYCLONE), 1);
  // A suppressed reference ranks below every online one.
  assert.notEqual(reselectVictim(c.world, c.boss), priest.id);
  // After the Cyclone it stays suppressed (EvaluateSuppressed never expires it here) until he causes threat (AddThreat l.477–484): his
  // Renew goes first, whose heals would forward threat.
  removeAuraEntry(c.world, priest, priest.auras.find((a) => a.spell === RENEW)!, "default", c.world.time);
  c.run(6000);
  assert.ok(!holds(priest, CYCLONE));
  assert.ok(c.boss.threatSuppressed?.includes(priest.id));
  const before = c.boss.threat[priest.id]!;
  addThreat(c.boss, priest, 10);
  assert.ok(!c.boss.threatSuppressed?.includes(priest.id));
  assert.ok(c.boss.threat[priest.id]! > before);
}));

test("a suppressed reference gains no threat while it should stay suppressed (AddThreat TM l.477–487)", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Stalorent", 10, { quiet: true });
  const priest = c.victim;
  c.cast(CYCLONE, priest, 1700);
  assert.ok(c.boss.threatSuppressed?.includes(priest.id));
  const before = c.boss.threat[priest.id]!;
  addThreat(c.boss, priest, 500);
  assert.equal(c.boss.threat[priest.id], before);
  assert.ok(c.boss.threatSuppressed?.includes(priest.id));
}));

// 17 Dec 2026, the throw sweep at Deathwhisper: CanPierceImmuneAura (SI l.1375–1382, CanSpellProvideImmunityAgainstAura l.2605–2685).
test("a cycloned player: Abolish Disease (IMMUNITY_PURGES_EFFECT, no immunity effect) pierces nothing and is immune; Ice Block's school immunity pierces Cyclone's", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Stalorent", 10, { quiet: true });
  const priest = c.victim, tank = c.unit("Durgur");
  c.cast(CYCLONE, priest, 1700);
  assert.ok(holds(priest, CYCLONE));
  // 552 has SPELL_ATTR1_IMMUNITY_PURGES_EFFECT but its effects (PERIODIC_TRIGGER_SPELL, DISPEL) give no immunity info: Cyclone's school
  // immunity (127, SPELL_ATTR1_IMMUNITY_TO_HOSTILE_AND_FRIENDLY_EFFECTS) counts for a friend's cast too.
  assert.equal(isImmuneToSpell(c.world, priest, spellInfo(ABOLISH_DISEASE), tank), true);
  // Ice Block's SCHOOL_IMMUNITY 126 covers Cyclone's nature school (SI l.2619–2623): it would pierce (the spell is not immune).
  assert.equal(isImmuneToSpell(c.world, priest, spellInfo(ICE_BLOCK), priest), false);
  // mod-playerbots' CanCastSpell refuses the immune target (PB PlayerbotAI.cpp l.3495–3509, IsImmunedToSpell without a caster): a bot's
  // view says "immune" where CheckCast allows the cast; the HUD's view (no botImmunity) does not.
  const at = c.world.time;
  assert.equal(casterView(c.world, tank, priest.id, at, [FLASH_OF_LIGHT]).castable[FLASH_OF_LIGHT], null);
  assert.equal(casterView(c.world, tank, priest.id, at, [FLASH_OF_LIGHT], { botImmunity: true }).castable[FLASH_OF_LIGHT], "immune");
  assert.equal(casterView(c.world, tank, tank.id, at, [FLASH_OF_LIGHT], { botImmunity: true }).castable[FLASH_OF_LIGHT], null, "an uncycloned target");
}));

test("MOD_ATTACKER_SPELL_HIT_CHANCE at a module spell: a sum above 0 (Misery) lands as the module's figure; below 0 (Cloak of Shadows) is the server's own roll, 9 % to hit (O l.3600–3635)", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Stalorent", 10, { quiet: true });
  const priest = c.victim;
  applyAura(c.world, c.me, priest, spellInfo(MISERY), c.world.time, unitRng(c.world, c.me));
  assert.ok(holds(priest, MISERY));
  const hp = priest.hp, from = c.world.events.length;
  moduleDamage(c.world, c.boss, priest, SHADOW_BOLT, 1000, {});
  assert.ok(eventsOf(c.world.events.slice(from), "damage").some((e) => e.unit === priest.id && e.spell === SHADOW_BOLT));
  assert.ok(priest.hp < hp);
  applyAura(c.world, priest, priest, spellInfo(CLOAK_OF_SHADOWS), c.world.time, unitRng(c.world, priest));
  const start = c.world.events.length;
  for (let i = 0; i < 200; i++) { priest.hp = priest.maxHp; moduleDamage(c.world, c.boss, priest, SHADOW_BOLT, 1000, {}); }
  const misses = eventsOf(c.world.events.slice(start), "miss").filter((e) => e.unit === priest.id && e.spell === SHADOW_BOLT).length;
  assert.ok(misses > 160 && misses < 195, `${misses} of 200 miss`);
}));
