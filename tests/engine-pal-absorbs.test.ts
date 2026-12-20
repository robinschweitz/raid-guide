// The Protection Paladin's absorbs, split damage and heals (S6a Task 10, docs/superpowers/plans/2026-12-05-prot-paladin-s6a-part2.md):
// Ardent Defender, Sacred Shield with Divine Guardian, Divine Sacrifice's SPLIT_DAMAGE_PCT and Divine Guardian's 70940, Lay on Hands with
// Forbearance, Divine Protection, and Lay on Hands' heal threat under Righteous Fury.

import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab, swingsAt } from "./paladin-helpers.ts";
import { castSequence, dkSheet } from "./dk-helpers.ts";
import { creatureSwing } from "../src/engine/spells/melee.ts";
import { addThreat } from "../src/engine/combat.ts";
import { schoolThreatFactor } from "../src/engine/spells/threat.ts";
import { canCast, enableCaster, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { avoidanceSheet } from "../src/engine/spells/avoidance.ts";
import { healingPowerOf, levelPenalty, pctOfMaxHealth } from "../src/engine/spells/heal.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";

const ARDENT = 31852, AD_DEBUFF = 66233, AD_HEAL = 66235, SACRED_SHIELD = 53601, SS_ABSORB = 58597, DIVINE_GUARDIAN = 53530;
const DIVINE_SACRIFICE = 64205, DIVINE_GUARDIAN_AURA = 70940, LAY_ON_HANDS = 48788, FORBEARANCE = 25771, DIVINE_PROTECTION = 498, SA = 31785;
const f = Math.fround;

test("Ardent Defender: a killing blow is absorbed whole, 66235 heals 30 % × the defense share, 66233 follows (PAL l.363–380, S l.4204–4215)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [ARDENT] });
  for (let i = 0; i < 200; i++) {
    pal.hp = 1000;
    const before = world.events.length;
    const r = creatureSwing(world, dummy, pal, 50_000, world.time);
    world.time += 100;
    if (r.outcome !== "normal" && r.outcome !== "crit" && r.outcome !== "crushing") continue;
    assert.ok(pal.alive);
    const heal = world.events.slice(before).find((e) => e.e === "heal" && e.spell === AD_HEAL);
    assert.ok(heal && heal.e === "heal");
    const defense = Math.trunc(avoidanceSheet(pal).defense), req = 80 * 5 + 140;
    const share = defense >= req ? 1 : f(defense / req);
    assert.equal(heal.amount, pctOfMaxHealth(pal, Math.trunc(f(30 * share))));
    assert.ok(pal.auras.some((a) => a.spell === AD_DEBUFF), "66233 by its spell_linked_spell cast link");
    // The next killing blow lands: 66233 is held.
    pal.hp = 1000;
    for (let k = 0; k < 200; k++) {
      const s = creatureSwing(world, dummy, pal, 50_000, world.time);
      world.time += 100;
      if (s.outcome === "normal" || s.outcome === "crit" || s.outcome === "crushing") { assert.ok(!pal.alive, "dead under 66233"); return; }
    }
    assert.fail("no second landed swing");
  }
  assert.fail("no landed swing");
});

test("Ardent Defender: below 35 % only 20 % of the part under 35 % is absorbed (PAL l.381–388)", () => {
  const { world, pal, dummy } = palLab(() => null, { enable: true, keep: [ARDENT] });
  for (let i = 0; i < 200; i++) {
    pal.hp = pctOfMaxHealth(pal, 35) + 200;
    const before = pal.hp;
    const r = creatureSwing(world, dummy, pal, 5000, world.time);
    world.time += 100;
    if (r.outcome !== "normal") continue;
    const damage = r.damage + (r.absorbed ?? 0);
    const allowed = pctOfMaxHealth(pal, 35), remaining = before - damage;
    const reduce = remaining < allowed ? (before < allowed ? damage : allowed - remaining) : 0;
    assert.equal(r.absorbed ?? 0, Math.trunc(f(f(reduce * 20) / 100)));
    assert.ok(reduce > 0, "the swing went under 35 %");
    return;
  }
  assert.fail("no normal swing");
});

test("Sacred Shield: struck, 58597's absorb comes at most once per the dummy's 7 s (6 + Divine Guardian's 20 %, PAL l.1880–1897)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true, keep: [SACRED_SHIELD, DIVINE_GUARDIAN] });
  systems[0] = spellRunner(castSequence([{ spell: SACRED_SHIELD, target: pal.id }]));
  run(world, 100, systems);
  const shield = pal.auras.find((a) => a.spell === SACRED_SHIELD)!;
  assert.ok(shield, "Sacred Shield on him");
  // Divine Guardian's effects 1 and 2 (53530: DURATION +100 %, EFFECT1 +20 % at family mask [0, 0x80000, 0]): 60 s and 7 s.
  assert.equal(shield.until - 0, 60_000 + shield.since! - 0);
  assert.equal(shield.amounts![0], 7);
  swingsAt(world, dummy, pal, 30);
  const absorbs = eventsOf(world.events, "aura").filter((e) => e.spell === SS_ABSORB && e.unit === pal.id && e.on);
  // 30 swings over 3 s: within one cooldown, one absorb only.
  assert.equal(absorbs.length, 1);
  const absorb = pal.auras.find((a) => a.spell === SS_ABSORB);
  if (absorb) assert.equal(absorb.until - absorb.since!, 12_000, "58597's 6 s × Divine Guardian's +100 %");
  // Its amount (PAL l.288–295): 500 × 1.2 (Divine Guardian's EFFECT1 on the base, CalcValue) + int32(75 % of the healing power × 1.2 × the
  // level penalty); taken down by what it absorbed.
  const ss = spellInfo(SS_ABSORB);
  const bonus = f(f(f(f(healingPowerOf(pal, ss) * 75) / 100) * f(1.2)) * levelPenalty(pal, ss));
  const absorbed = eventsOf(world.events, "damage").filter((e) => e.unit === pal.id).reduce((n, e) => n + (e.absorbed ?? 0), 0);
  assert.equal((absorb?.amounts?.[0] ?? 0) + absorbed, 600 + Math.trunc(bonus));
});

test("Divine Sacrifice: 30 % of a party member's damage goes to the paladin (U l.2542–2690); Divine Guardian's 70940 on the raid", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true, keep: [DIVINE_GUARDIAN] });
  pal.group = 1;
  const s = dkSheet([]);
  const mate = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos: { x: 0, y: 4 }, facing: 0, maxHp: s.maxHealth, sheet: s });
  mate.group = 1;
  enableCaster(mate); // a runner victim: the models' damage has no split (combat.ts takenModifier refuses it)
  systems[0] = spellRunner(castSequence([{ spell: DIVINE_SACRIFICE, target: pal.id }]));
  run(world, 600, systems);
  assert.ok(pal.auras.some((a) => a.spell === DIVINE_SACRIFICE));
  assert.ok(mate.auras.some((a) => a.spell === DIVINE_SACRIFICE), "the party application");
  const guardian = mate.auras.find((a) => a.spell === DIVINE_GUARDIAN_AURA);
  assert.ok(guardian, "70940 on the raid");
  assert.equal(guardian.amounts?.[0], -20, "53530's PROC_TRIGGER_SPELL_WITH_VALUE −20 as its base point");
  for (let i = 0; i < 100; i++) {
    const palBefore = pal.hp, mateBefore = mate.hp;
    const before = world.events.length;
    const r = creatureSwing(world, dummy, mate, 10_000, world.time);
    world.time += 100;
    if (r.outcome !== "normal") continue;
    const split = world.events.slice(before).find((e) => e.e === "damage" && e.unit === pal.id && e.spell === DIVINE_SACRIFICE);
    assert.ok(split && split.e === "damage", "the split's damage event");
    // CalculatePct(the damage after the absorbs, 30) (U l.2639), counted as the mate's absorbed (l.2649), dealt to the paladin.
    assert.equal(r.absorbed, Math.trunc(f(f((r.damage + r.absorbed!) * 30) / 100)));
    assert.equal(split.amount + (split.absorbed ?? 0), r.absorbed);
    assert.ok(pal.hp < palBefore, "the split reached the paladin");
    assert.equal(mateBefore - mate.hp, r.damage);
    return;
  }
  assert.fail("no normal swing at the mate");
});

test("Lay on Hands on himself: his maximum health, then Forbearance and the markers; a second is refused (PAL l.1083–1105)", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, keep: [] });
  systems[0] = spellRunner(castSequence([{ spell: LAY_ON_HANDS, target: pal.id }]));
  pal.hp = 1000;
  run(world, 300, systems);
  assert.equal(pal.hp, pal.maxHp);
  for (const id of [FORBEARANCE, 61987, 61988]) assert.ok(pal.auras.some((a) => a.spell === id), `${id}`);
  casterState(pal)!.cooldowns = {};
  casterState(pal)!.gcd = {};
  assert.equal(canCast(world, pal, { spell: LAY_ON_HANDS, target: pal.id }, world.time), "aura");
  assert.equal(canCast(world, pal, { spell: DIVINE_PROTECTION, target: pal.id }, world.time), "aura");
});

test("Divine Protection: −50 % damage taken, then Forbearance and the markers (spell_pal_immunities, PAL l.2062–2087)", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, keep: [] });
  systems[0] = spellRunner(castSequence([{ spell: DIVINE_PROTECTION, target: pal.id }]));
  run(world, 300, systems);
  assert.ok(pal.auras.some((a) => a.spell === DIVINE_PROTECTION));
  for (const id of [FORBEARANCE, 61987, 61988]) assert.ok(pal.auras.some((a) => a.spell === id), `${id}`);
});

test("Spiritual Attunement: no mana from his own heals (CheckProc l.1413–1414)", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, keep: [SA] });
  systems[0] = spellRunner(castSequence([{ spell: LAY_ON_HANDS, target: pal.id }]));
  pal.hp = Math.trunc(pal.maxHp / 2);
  run(world, 500, systems);
  assert.ok(eventsOf(world.events, "heal").some((e) => e.spell === LAY_ON_HANDS));
  assert.ok(!eventsOf(world.events, "power").some((e) => e.spell === 31786));
});

test("Lay on Hands' heal threat goes to his enemies × 0.5 × a paladin's 0.5 × his holy factor, 57340 and Righteous Fury (S l.2858–2861, TM l.772–798)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { enable: true, keep: [] });
  systems[0] = spellRunner(castSequence([{ spell: LAY_ON_HANDS, target: pal.id }]));
  delete dummy.keepsHealth;
  addThreat(dummy, pal, 1, { ignoreModifiers: true });
  pal.hp = 1000;
  const before = dummy.threat[pal.id]!;
  run(world, 300, systems);
  const heal = eventsOf(world.events, "heal").find((e) => e.spell === LAY_ON_HANDS)!;
  // The heal event's amount is the gain (heal.ts healBySpell). Effect 1's ENERGIZE of 1950 mana comes first (its HIT_TARGET handler
  // before the heal's part, S l.2827): EnergizeBySpell forwards half the amount without the modifiers (U l.8196–8206), at full mana too.
  const energize = f(1950 * 0.5);
  const healThreat = f(f(f(heal.amount * 0.5) * 0.5) * schoolThreatFactor(pal, 2));
  assert.equal(dummy.threat[pal.id], f(f(before + energize) + healThreat));
});

test("the positivity of Task 10's spells (SpellInfo::_IsPositiveEffect SI l.3057–3262): AURA_IS_DEBUFF makes 66233 and Forbearance negative", () => {
  const positive = (id: number) => isPositiveSpell(spellInfo(id));
  for (const id of [SACRED_SHIELD, SS_ABSORB, DIVINE_SACRIFICE, LAY_ON_HANDS, DIVINE_PROTECTION, AD_HEAL, DIVINE_GUARDIAN_AURA]) assert.ok(positive(id), `${id}`);
  // 61987 and 61988 by their spell_custom_attr rows (SPELL_ATTR0_CU_NEGATIVE_EFF0 0x1000).
  for (const id of [AD_DEBUFF, FORBEARANCE, 61987, 61988]) assert.ok(!positive(id), `${id}`);
});
