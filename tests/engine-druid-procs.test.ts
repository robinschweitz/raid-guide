// S3a2 Task 16: procs per minute, Omen of Clarity and Clearcasting, Nature's Grace.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { ppmChance } from "../src/engine/spells/procs.ts";
import { auraScripts } from "../src/engine/spells/hooks.ts";
import { recordOf } from "../src/engine/spells/data.ts";
import { castSpeedOf, castTimeOf } from "../src/engine/spells/damage.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { alwaysCrit, castOnce, druidLab, druidSheet } from "./druid-helpers.ts";

const f = Math.fround;
const OMEN = 16864, CLEARCASTING = 16870, NATURES_GRACE = 61346, NATURES_GRACE_BUFF = 16886;
const HEALING_TOUCH = 48378, REJUVENATION = 48441;

test("Omen of Clarity: 3.5 per minute at the spell's base cast time, at least 1.5 s (SA l.2405–2421, U l.10288–10300)", () => {
  const { druid } = druidLab(() => null, { enable: true, keep: [OMEN] });
  assert.equal(ppmChance(druid, OMEN, spellInfo(HEALING_TOUCH)), f(3000 * 3.5 / 600));
  assert.equal(ppmChance(druid, OMEN, spellInfo(REJUVENATION)), f(1500 * 3.5 / 600));
});

test("Omen of Clarity over about 400 Rejuvenations: the Clearcasting rate within 4 σ of 8.75 %", () => {
  let procs = 0, casts = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const lab = druidLab((_w, _u) => ({ spell: REJUVENATION, target: lab.tank.id }), { enable: true, seed, keep: [OMEN] });
    lab.druid.power = lab.druid.maxPower!;
    run(lab.world, 15_000, lab.systems);
    casts += eventsOf(lab.world.events, "spell").filter((e) => e.spell === REJUVENATION && e.unit === lab.druid.id).length;
    procs += eventsOf(lab.world.events, "aura").filter((e) => e.spell === CLEARCASTING && e.on).length;
  }
  // n ≈ 400 casts (40 seeds × 15 s at the GCD).
  assert.ok(casts >= 350, `${casts} casts`);
  const p = 1500 * 3.5 / 600 / 100, sd = Math.sqrt(casts * p * (1 - p));
  assert.ok(Math.abs(procs - casts * p) < 4 * sd, `${procs} of ${casts}`);
});

test("Omen of Clarity's CheckProc (D l.240–275): energize spells, shapeshifts and Revitalize's icon do not proc it", () => {
  const { world, druid } = druidLab(() => null, { enable: true, keep: [OMEN] });
  const check = auraScripts["spell_dru_omen_of_clarity"]!.checkProc!;
  const call = (spell: ReturnType<typeof spellInfo> | null) => check({ world, holder: druid, caster: druid, spell: OMEN, record: recordOf(OMEN)!, held: null, amount: () => 0,
    ev: { actor: druid, target: druid, typeMask: 0x4000, spellTypeMask: 2, phase: 2, hitMask: 1, spell, school: spell?.school ?? 1, cast: null, damage: 0, at: 0 } });
  assert.equal(call(null), true, "no spell");
  assert.equal(call(spellInfo(HEALING_TOUCH)), true, "a heal: SPELL_ATTR0_CU_DIRECT_DAMAGE");
  assert.equal(call(spellInfo(REJUVENATION)), true, "a druid spell without the custom attributes");
  assert.equal(call({ ...spellInfo(HEALING_TOUCH), icon: 2862 }), false, "Revitalize's icon");
  assert.equal(call(spellInfo(29166)), true, "Innervate: PERIODIC_ENERGIZE is no ENERGIZE effect");
  assert.equal(call(spellInfo(64372)), false, "Lifebloom's mana: an ENERGIZE");
});

test("Nature's Grace: a heal crit gives 16886, +20 % casting speed for 3 s (castSpeedOf reads the held MOD_CASTING_SPEED_NOT_STACK)", () => {
  const sheet = alwaysCrit(druidSheet([NATURES_GRACE]));
  const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }, { spell: HEALING_TOUCH, target: 1 }]), { enable: true, sheet });
  const { world, druid, systems } = lab;
  const plain = castTimeOf(druid, spellInfo(HEALING_TOUCH));
  run(world, plain + 50, systems);
  const buff = druid.auras.find((a) => a.spell === NATURES_GRACE_BUFF);
  assert.ok(buff);
  assert.equal(buff.until - buff.since!, 3000);
  const hasted = castTimeOf(druid, spellInfo(HEALING_TOUCH));
  assert.equal(hasted, Math.trunc(f(3000 * castSpeedOf(druid))));
  assert.ok(hasted < plain);
});

test("Nature's Grace: no crit, no 16886", () => {
  const sheet = druidSheet([NATURES_GRACE]);
  const noCrit = { ...sheet, spellCritBySchool: sheet.spellCritBySchool.map(() => 0) };
  const lab = druidLab(castSequence([{ spell: HEALING_TOUCH, target: 1 }]), { enable: true, sheet: noCrit });
  run(lab.world, castTimeOf(lab.druid, spellInfo(HEALING_TOUCH)) + 50, lab.systems);
  assert.ok(!lab.druid.auras.some((a) => a.spell === NATURES_GRACE_BUFF));
});

test("Clearcasting 16870: the next Rejuvenation costs no mana and takes the charge at its CAST (spell_proc REQ_MANA_COST | REQ_SPELLMOD)", () => {
  for (const clear of [false, true]) {
    const lab = druidLab(castOnce(REJUVENATION, () => lab.tank), { enable: true });
    lab.druid.power = Math.trunc(lab.druid.maxPower! / 2);
    if (clear) castTriggered(lab.world, lab.druid, lab.druid, CLEARCASTING, 0);
    assert.equal(lab.druid.auras.some((a) => a.spell === CLEARCASTING), clear);
    const before = lab.druid.power!;
    run(lab.world, 100, lab.systems);
    assert.ok(lab.tank.auras.some((a) => a.spell === REJUVENATION));
    assert.ok(!lab.druid.auras.some((a) => a.spell === CLEARCASTING));
    if (clear) assert.ok(lab.druid.power! >= before, `${lab.druid.power} from ${before}`);
    else assert.ok(lab.druid.power! < before);
  }
});
