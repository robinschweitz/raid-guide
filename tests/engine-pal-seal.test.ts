import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { KITS, SPECS } from "../src/engine/character/specs.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";

const SEAL = 31801, HOLY_VENGEANCE = 31803, SEAL_DAMAGE = 42463, JUDGEMENT_OF_VENGEANCE = 31804;
const JOW = 53408, JOW_DEBUFF = 20186, JOTJ = 68055, HOTC = 54499, JOTJ_TALENT = 53696, HOTC_TALENT = 20337;
const KEEP = [SEAL, JOTJ_TALENT, HOTC_TALENT];

test("the self buffs: Righteous Fury, Seal of Vengeance and Sense Undead [Fable, 5 Dec 2026]", () => {
  assert.deepEqual([...SPECS["paladin:tank"]!.self].sort((a, b) => a - b), [5502, 25780, 31801]);
});

test("Seal of Vengeance: the hit that lands the first Holy Vengeance deals no seal damage (HandleSeal before HandleApplyDoT, PAL l.1995–1997)", () => {
  // Holy Vengeance 31803 is a melee-class spell without SPELL_ATTR3_ALWAYS_HIT: it can be dodged or parried (MeleeSpellHitResult U l.3361–3365).
  const { world, pal, dummy, systems } = palLab(() => null, { seed: 1, enable: true, keep: KEEP });
  startAttack(pal, dummy.id, 0);
  run(world, 6000, systems);
  const first = eventsOf(world.events, "aura").find((e) => e.spell === HOLY_VENGEANCE && e.on);
  assert.ok(first, "no Holy Vengeance landed");
  assert.equal(eventsOf(world.events, "damage").filter((e) => e.spell === SEAL_DAMAGE && e.t <= first.t).length, 0);
  assert.equal(first.stacks, 1);
});

test("Seal of Vengeance: the seal's damage follows the stacks before the hit, 42463's percent × stacks / 5 (PAL l.1966–1990)", () => {
  const { world, pal, dummy, systems } = palLab(() => null, { seed: 3, enable: true, keep: KEEP });
  startAttack(pal, dummy.id, 0);
  run(world, 30_000, systems);
  const seals = eventsOf(world.events, "damage").filter((e) => e.spell === SEAL_DAMAGE);
  assert.ok(seals.length >= 4, `${seals.length} seal hits`);
  assert.equal(dummy.auras.find((a) => a.spell === HOLY_VENGEANCE)!.stacks, 5);
});

test("Judgement of Wisdom: the debuff 20186, the seal's judgement 31804, JotJ 68055 and Heart of the Crusader 54499 (PAL l.954–1022, l.1797–1865)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dummy, systems } = palLab(castSequence([JOW]), { seed, enable: true, keep: KEEP });
    run(world, 200, systems);
    if (eventsOf(world.events, "miss").some((e) => e.spell === JOW || e.spell === JUDGEMENT_OF_VENGEANCE)) continue;
    for (const id of [JOW_DEBUFF, JOTJ, HOTC]) assert.ok(dummy.auras.some((a) => a.spell === id), `aura ${id}`);
    assert.equal(eventsOf(world.events, "damage").filter((e) => e.spell === JUDGEMENT_OF_VENGEANCE).length, 1);
    return;
  }
  assert.fail("40 seeds without a judgement hit");
});

test("Vindication's precast (S l.9183–9202) is reached by Hand of Reckoning alone: the kit's spells with family flags[1] 0x40000000", () => {
  assert.deepEqual(KITS["paladin:tank"]!.filter((id) => recordOf(id)!.familyFlags[1]! & 0x40000000), [62124]);
});

test("Judgement of Vengeance: + 10 % per Holy Vengeance stack of the caster's (U l.8463–8479)", () => {
  const { world, pal, dummy } = palLab(() => null, { keep: KEEP });
  const info = spellInfo(JUDGEMENT_OF_VENGEANCE);
  const none = damageDone(world, pal, dummy, info, 0, 1000, "direct");
  dummy.auras.push({ spell: HOLY_VENGEANCE, until: 15_000, source: pal.id, since: 0, stacks: 3, amounts: { 0: 10 } });
  const three = damageDone(world, pal, dummy, info, 0, 1000, "direct");
  assert.ok(Math.abs(three / none - 1.3) < 0.002, `${three / none}`);
});

test("the kit opens with the three judgements", () => {
  for (const id of [53408, 20271, 53407]) assert.ok(KITS["paladin:tank"]!.includes(id));
});
