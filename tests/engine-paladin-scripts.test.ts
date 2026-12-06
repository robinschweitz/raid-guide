// S3c1 (the Task 1–4 review's follow-up): Spiritual Attunement 31785's AuraScript (scripts/paladin.ts; spell_paladin.cpp
// spell_pal_spiritual_attunement, PAL l.1401–1449), by direct calls and through a runner druid's heal on a model paladin.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run, addUnit } from "../src/engine/world.ts";
import { auraScripts, type ProcCall } from "../src/engine/spells/hooks.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import type { ProcEvent } from "../src/engine/spells/procs.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { castTimeOf } from "../src/engine/spells/damage.ts";
import { castOnce, druidLab } from "./druid-helpers.ts";
import type { Unit } from "../src/engine/types.ts";
import "../src/engine/spells/scripts/index.ts";

const ATTUNEMENT = 31785, HEALING_TOUCH = 48378, ICY_TOUCH = 49909;
const script = auraScripts["spell_pal_spiritual_attunement"]!;

/** A paladin tank's premade sheet: it holds 31785 with effect 0's amount 5 (the record's points 5, DieSides 1). */
function paladin(world: ReturnType<typeof druidLab>["world"]): Unit {
  const sheet = sheetOf({ cls: "paladin", role: "tank", race: 1, icc: false, enhancements: false });
  const u = addUnit(world, { kind: "player", name: "Durgur", cls: "paladin", role: "tank", pos: { x: 5, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet });
  u.hp = Math.trunc(u.maxHp / 2);
  return u;
}

function call(holder: Unit, world: ProcCall["world"], ev: Partial<ProcEvent>, amount = 5): ProcCall {
  const base: ProcEvent = { actor: holder, target: holder, typeMask: 0, spellTypeMask: 1, phase: 2, hitMask: 1, spell: spellInfo(HEALING_TOUCH), school: 8, cast: null, damage: null, at: 0 };
  return { world, holder, caster: holder, spell: ATTUNEMENT, record: recordOf(ATTUNEMENT)!, held: null, ev: { ...base, ...ev }, amount: () => amount };
}

test("Spiritual Attunement's CheckProc (PAL l.1410–1426): another's positive heal with an effective heal above 0", () => {
  const { world, druid } = druidLab(() => null, { enable: true });
  const pal = paladin(world);
  const check = script.checkProc!;
  assert.equal(check(call(pal, world, { actor: druid, heal: 1000, gain: 800 })), true, "healed by another, gaining 800");
  assert.equal(check(call(pal, world, { actor: pal, heal: 1000, gain: 800 })), false, "healed by himself (l.1413)");
  assert.equal(check(call(pal, world, { actor: druid, spell: spellInfo(ICY_TOUCH), heal: 1000, gain: 800 })), false, "a negative spell (l.1417–1419)");
  assert.equal(check(call(pal, world, { actor: druid, spell: null, heal: 1000, gain: 800 })), false, "no spell (l.1418)");
  assert.equal(check(call(pal, world, { actor: druid, damage: 500 })), false, "no heal info (l.1422)");
  assert.equal(check(call(pal, world, { actor: druid, heal: 1000, gain: 0 })), false, "all overheal: no effective heal (l.1422)");
  assert.throws(() => check(call(pal, world, { actor: druid, heal: 1000 })), /without the effective heal/, "a heal event without the gain is a gap");
});

test("Spiritual Attunement's HandleProc (PAL l.1428–1442): PreventDefaultAction; a model unit gains nothing; a runner holder casts 31786 (S6a Task 9)", () => {
  const { world, druid } = druidLab(() => null, { enable: true });
  const pal = paladin(world);
  const proc = script.effectProc![0]!;
  assert.equal(proc(call(pal, world, { actor: druid, heal: 1000, gain: 800 })), "prevent", "a model unit keeps no power (Fable's decision 5)");
  // CalculatePct(5, 5) = 0.25, int32 0: no cast (l.1440), even on a runner holder.
  assert.equal(proc(call(druid, world, { actor: pal, heal: 10, gain: 5 })), "prevent", "bp 0: nothing cast");
  // A runner holder: CalculatePct(800, 5) = 40 as 31786's BASE_POINT0, cast at itself (l.1438–1440).
  druid.power = 0;
  assert.equal(proc(call(druid, world, { actor: pal, heal: 1000, gain: 800 })), "prevent");
  const mana = world.events.find((e) => e.e === "power" && e.spell === 31786);
  assert.ok(mana && mana.e === "power" && mana.unit === druid.id && mana.amount === 40, JSON.stringify(mana));
});

test("a runner druid's Healing Touch on a model paladin procs Spiritual Attunement once, with the effective heal, and gives nothing", () => {
  let pal: Unit | null = null;
  const lab = druidLab(castOnce(HEALING_TOUCH, () => pal!), { enable: true });
  pal = paladin(lab.world);
  const seen: ProcEvent[] = [];
  const original = script.effectProc![0]!;
  script.effectProc![0] = (c) => { seen.push(c.ev); return original(c); };
  try {
    const mana = lab.druid.power;
    run(lab.world, castTimeOf(lab.druid, spellInfo(HEALING_TOUCH)) + 500, lab.systems);
    assert.ok(lab.druid.power! < mana!, "the druid cast");
  } finally { script.effectProc![0] = original; }
  assert.equal(seen.length, 1);
  assert.equal(seen[0]!.actor, lab.druid);
  assert.ok(seen[0]!.gain! > 0 && seen[0]!.gain! <= seen[0]!.heal!);
  assert.equal(pal.power, undefined, "a model paladin keeps no mana");
});
