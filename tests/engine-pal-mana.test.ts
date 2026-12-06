// The Protection Paladin's mana (S6a Task 9, docs/superpowers/plans/2026-12-05-prot-paladin-s6a-part2.md): Divine Plea's OBS_MOD_POWER
// ticks, Spiritual Attunement's 31786 from others' heals, Guarded by the Light's refresh of Divine Plea, Glyph of the Wise on the
// judgements' cost.

import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { palLab } from "./paladin-helpers.ts";
import { castSequence } from "./dk-helpers.ts";
import { druidSheet } from "./druid-helpers.ts";
import { enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, OP } from "../src/engine/spells/mods.ts";

const DIVINE_PLEA = 54428, SA_MANA = 31786, SA = 31785, GBTL = 53585, SHIELD_OF_RIGHTEOUSNESS = 61411, JUDGEMENT_OF_WISDOM = 53408;
const f = Math.fround;

test("Divine Plea: 5 ticks of 5 % of his maximum mana (OBS_MOD_POWER every 3 s for 15 s, SAE l.6810–6842)", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, keep: [] });
  const decide = castSequence([{ spell: DIVINE_PLEA, target: pal.id }]);
  systems[0] = spellRunner(decide);
  pal.power = 0;
  run(world, 15_500, systems);
  const gains = eventsOf(world.events, "power").filter((e) => e.spell === DIVINE_PLEA && e.unit === pal.id);
  assert.equal(gains.length, 5);
  for (const g of gains) assert.equal(g.amount, Math.trunc((5 * pal.maxPower!) / 100));
  // His mp5 (gear and the raid's Blessing of Wisdom) comes on top: no spirit regeneration in combat, but MOD_POWER_REGEN runs.
  assert.ok(pal.power! >= 5 * Math.trunc((5 * pal.maxPower!) / 100));
});

test("Divine Plea's −50 % healing (its effect 1, ADD_PCT_MODIFIER) is a spell mod while it runs", () => {
  const { world, pal, systems } = palLab(() => null, { enable: true, keep: [] });
  systems[0] = spellRunner(castSequence([{ spell: DIVINE_PLEA, target: pal.id }]));
  run(world, 100, systems);
  assert.ok(pal.auras.some((a) => a.spell === DIVINE_PLEA));
  const e1 = spellInfo(DIVINE_PLEA).effects.find((e) => e.i === 1)!;
  assert.deepEqual([e1.aura, e1.points], [108, -50]);
});

test("Spiritual Attunement: a druid's heal on the paladin gives him 5 % of the effective heal as 31786 (PAL l.1428–1442)", () => {
  const lab = palLab(() => null, { enable: true, keep: [SA] });
  const ds = druidSheet([]);
  const druid = addUnit(lab.world, { kind: "player", name: "Khaonan", cls: "druid", role: "healer", pos: { x: 0, y: 5 }, facing: 0, maxHp: ds.maxHealth, sheet: ds });
  enableCaster(druid);
  lab.pal.hp = Math.trunc(lab.pal.maxHp / 2);
  lab.pal.power = 0;
  let done = false;
  const decide: Decider = (_w, u) => (u === druid && !done ? (done = true, { spell: 48378, target: lab.pal.id }) : null);
  run(lab.world, 4000, [spellRunner(decide), expireAuras]);
  const heal = eventsOf(lab.world.events, "heal").find((e) => e.spell === 48378 && e.unit === lab.pal.id)!;
  assert.ok(heal, "Healing Touch landed");
  const effective = heal.amount; // the heal event's amount is the gain (heal.ts healBySpell)
  const mana = eventsOf(lab.world.events, "power").find((e) => e.spell === SA_MANA)!;
  assert.ok(mana, "31786 cast");
  assert.equal(mana.unit, lab.pal.id);
  assert.equal(mana.amount, Math.trunc(f(f(effective * 5) / 100)));
});

test("Guarded by the Light: a strike's 63521 refreshes Divine Plea (PAL l.793–815)", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const lab = palLab(() => null, { seed, enable: true, keep: [GBTL] });
    const { world, pal } = lab;
    lab.systems[0] = spellRunner(castSequence([{ spell: DIVINE_PLEA, target: pal.id }]));
    run(world, 2000, lab.systems);
    const plea = pal.auras.find((a) => a.spell === DIVINE_PLEA);
    assert.ok(plea, "Divine Plea held");
    const until = plea.until;
    lab.systems[0] = spellRunner(castSequence([SHIELD_OF_RIGHTEOUSNESS]));
    run(world, 2000, lab.systems);
    if (!eventsOf(world.events, "damage").some((e) => e.spell === SHIELD_OF_RIGHTEOUSNESS)) continue;
    const at = eventsOf(world.events, "damage").find((e) => e.spell === SHIELD_OF_RIGHTEOUSNESS)!.t;
    assert.equal(pal.auras.find((a) => a.spell === DIVINE_PLEA)!.until, at + plea.max!);
    assert.ok(plea.until > until);
    return;
  }
  assert.fail("no Shield of Righteousness hit after Divine Plea in 40 seeds");
});

test("Glyph of the Wise 57954: its SPELLMOD_COST −50 % names Seal of Wisdom only (class mask word 1 0x4000000), not the judgements", () => {
  // Spell.dbc (read 6 Dec 2026): the glyph's one effect is ADD_PCT_MODIFIER op 14 −50 at family 10 mask [0, 0x4000000, 0]; the only
  // paladin spell with that flag is Seal of Wisdom 20166, which Durgur does not use [Fable, 5 Dec 2026, answer 8]. The plan's "judgement
  // cost" was a guess; the data wins.
  const { pal } = palLab(() => null, { enable: true, keep: [] });
  const glyph = pal.sheet!.auraEffects.find((e) => e.spell === 57954)!;
  assert.deepEqual([glyph.aura, glyph.misc, glyph.amount], [108, OP.COST, -50]);
  assert.equal(applyModF(pal, spellInfo(JUDGEMENT_OF_WISDOM), OP.COST, 1000), f(1000));
});
