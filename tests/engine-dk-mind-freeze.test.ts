import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { casterState } from "../src/engine/spells/runner.ts";
import { isSpellProhibited, prohibitSpellSchool, schoolLocked, startCast } from "../src/engine/creature.ts";
import { INTERRUPT } from "../src/engine/bots.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { powerCostOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const MIND_FREEZE = 47528, FROSTBOLT = 71420, SHADOW_BOLT = 71254, FROSTBOLT_VOLLEY = 72905;
const FROST = 16, SHADOW = 32;

/** The lab with the dummy casting `spell` from 0 for 2 s at the DK, and 300 runic power. */
function casting(spell: number, seed: number) {
  const lab = dkLab(castSequence([MIND_FREEZE]), { seed, enable: true });
  lab.dummy.cast = { spell, until: 2000, target: lab.dk.id, started: 0 };
  lab.dk.power = 300;
  return lab;
}
const missed = (world: ReturnType<typeof dkLab>["world"]): boolean => eventsOf(world.events, "miss").some((e) => e.spell === MIND_FREEZE);

test("Mind Freeze ends an interruptible module cast at its launch and locks its school for 4 s (SE l.3938–3971, CR l.2970–2993)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = casting(FROSTBOLT, seed);
    run(world, 50, systems);
    if (missed(world)) continue;
    assert.equal(dummy.cast, null);
    const cut = eventsOf(world.events, "interrupt");
    // The runner casts at 0 ms; the stream stamps the step that runs it (world.time 50).
    assert.deepEqual(cut.map((e) => [e.unit, e.by, e.spell, e.t]), [[dummy.id, dk.id, FROSTBOLT, 50]]);
    // The "interrupt" comes in the launch phase, before SMSG_SPELL_GO's "spell" (S l.4090–4093).
    const go = eventsOf(world.events, "spell").find((e) => e.spell === MIND_FREEZE)!;
    assert.ok(world.events.indexOf(cut[0]!) < world.events.indexOf(go));
    // Free: 20 runic power (PowerType 6, ManaCost 200) less the premade's Endless Winter 2/2 (49657: SPELLMOD_COST −200 on
    // family flag 0x400); its 10 s category cooldown, no GCD.
    assert.equal(dk.power, 300);
    assert.equal(casterState(dk)!.cooldowns[MIND_FREEZE], 10_000);
    assert.deepEqual(casterState(dk)!.gcd, {});
    // IsSpellProhibited: locked while m_ProhibitSchoolTime ≥ now (CR l.2981–2993): through 4 000, free at 4 001.
    assert.ok(isSpellProhibited(dummy, FROST, 4000) && !isSpellProhibited(dummy, SHADOW, 4000));
    assert.ok(!isSpellProhibited(dummy, FROST, 4001));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a locked school's module cast does not begin (the creature's CheckCast S l.5913); another school's does", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = casting(FROSTBOLT, seed);
    run(world, 50, systems);
    if (missed(world)) continue;
    assert.equal(startCast(world, dummy, FROSTBOLT, 2000, dk.id), false);
    assert.equal(dummy.cast, null);
    assert.equal(startCast(world, dummy, SHADOW_BOLT, 2000, dk.id), true);
    dummy.cast = null;
    run(world, 4000, systems);
    assert.equal(startCast(world, dummy, FROSTBOLT, 2000, dk.id), true);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a cast without SPELL_INTERRUPT_FLAG_INTERRUPT goes on (Shadow Bolt 71254: InterruptFlags 0); Mind Freeze still hits", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = casting(SHADOW_BOLT, seed);
    run(world, 50, systems);
    if (missed(world)) continue;
    assert.equal(dummy.cast?.spell, SHADOW_BOLT);
    assert.equal(eventsOf(world.events, "interrupt").length, 0);
    assert.ok(eventsOf(world.events, "spell").some((e) => e.spell === MIND_FREEZE));
    assert.ok(!isSpellProhibited(dummy, SHADOW, 50));
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("a missed Mind Freeze interrupts nothing; its cost of 0 takes nothing (TakePower S l.5543–5544)", () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { world, dummy, dk, systems } = casting(FROSTBOLT, seed);
    run(world, 50, systems);
    if (!missed(world)) continue;
    assert.equal(dummy.cast?.spell, FROSTBOLT);
    assert.ok(!isSpellProhibited(dummy, FROST, 50));
    assert.equal(dk.power, 300);
    return;
  }
  assert.fail("200 seeds without a miss");
});

test("Mind Freeze's 20 runic power are 0 with Endless Winter 2/2, so it goes at none; at a unit not casting it does nothing more", () => {
  const poor = dkLab(castSequence([MIND_FREEZE]), { enable: true });
  assert.equal(spellInfo(MIND_FREEZE).cast.manaCost, 200);
  assert.equal(powerCostOf(poor.dk, spellInfo(MIND_FREEZE)), 0);
  poor.dk.power = 0;
  run(poor.world, 50, poor.systems);
  assert.equal(eventsOf(poor.world.events, "spell").filter((e) => e.spell === MIND_FREEZE).length, 1);
  const idle = dkLab(castSequence([MIND_FREEZE]), { enable: true });
  idle.dk.power = 300;
  run(idle.world, 50, idle.systems);
  assert.equal(eventsOf(idle.world.events, "interrupt").length, 0);
});

test("schoolLocked: a unit never interrupted holds no lock and looks nothing up (a bot's own cast)", () => {
  const { world, dk } = dkLab();
  // 12826 Polymorph is no module cast: a lookup would throw.
  assert.equal(schoolLocked(world, dk, 12826), false);
});

const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;

test("the bots' table interrupt locks her school for its spell's duration (EffectInterruptCast SE l.3961–3964)", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const her = world.units.find((u) => u.kind === "boss")!;
  // A hunter's Feign Death ends a Shadow Bolt at him too, which locks nothing.
  const cutBolt = () => eventsOf(world.events, "interrupt").find((e) => e.spell === FROSTBOLT);
  while (world.time < 600_000 && !cutBolt()) step(world, systems);
  const cut = cutBolt()!;
  const lock = INTERRUPT[world.units[cut.by]!.cls!]!.lock;
  assert.ok(lock !== null && lock > 0);
  assert.ok(isSpellProhibited(her, FROST, cut.t + lock!) && !isSpellProhibited(her, FROST, cut.t + lock! + 1));
  assert.ok(!isSpellProhibited(her, SHADOW, cut.t));
});

test("a locked frost school: her Frostbolt does not begin, her Frostbolt Volley is skipped (CheckCast S l.5913); she still dies", () => {
  const counts = (locked: boolean) => {
    // Seed 2: her lowest seed whose pull kills since the creatures' melee follows AzerothCore's formula (seed 1 wipes at the
    // third wave; tests/engine-deathwhisper.test.ts PULL_KILLS).
    const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed: 2, start: "pull", difficulty: "10n" });
    const her = world.units.find((u) => u.kind === "boss")!;
    if (locked) prohibitSpellSchool(her, FROST, world.time, 600_000);
    while (world.time < 600_000 && her.alive) step(world, systems);
    return {
      alive: her.alive,
      volleys: eventsOf(world.events, "spell").filter((e) => e.unit === her.id && e.spell === FROSTBOLT_VOLLEY).length,
      frostbolts: eventsOf(world.events, "cast").filter((e) => e.unit === her.id && e.spell === FROSTBOLT).length,
      shadowBolts: eventsOf(world.events, "cast").filter((e) => e.unit === her.id && e.spell === SHADOW_BOLT).length,
    };
  };
  const free = counts(false), locked = counts(true);
  assert.ok(free.volleys > 0 && free.frostbolts > 0);
  assert.equal(locked.volleys, 0);
  assert.equal(locked.frostbolts, 0);
  assert.ok(locked.shadowBolts > 0);
  assert.equal(locked.alive, false);
});
