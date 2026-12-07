// tests/engine-hun-throat-focused.test.ts
// S8a2 Task 10: Go for the Throat 34950 (spell_proc −34950: SpellTypeMask DAMAGE, phase HIT, HitMask CRITICAL; DBC ProcFlags 0x40140: ranged
// auto attack, ranged spell, periodic) → 34952 (ENERGIZE focus 25 at TARGET_UNIT_PET); Focused Fire 35030 → 35061 (spell_pet_auras; the
// pet casts it at itself, Unit::CastPetAura U l.13408–13420; APPLY_AREA_AURA_PET 119 reaches its owner, SA l.2967–2975).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { procHit } from "../src/engine/spells/procs.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const THROAT = 34950, THROAT_FOCUS = 34952, FOCUSED_FIRE = 35061, ARCANE = 49045, AUTO_SHOT = 75, BITE = 52474;
type Lab = ReturnType<typeof hunterLab>;
const hit = (l: Lab, spell: number, crit: boolean) =>
  procHit(l.world, l.hunter, l.dummy, spellInfo(spell), { spell, applied: [] }, { damage: 1000, crit, miss: false }, l.world.time);

test("a ranged crit of Ocnan's (a shot or Auto Shot) gives the wolf 25 focus; a plain hit nothing", () => {
  const l = hunterLab(() => null, { pet: true, enable: true, autocast: false, keep: [THROAT] });
  l.pet!.power = 50;
  hit(l, ARCANE, false);
  assert.equal(l.pet!.power, 50);
  hit(l, ARCANE, true);
  assert.equal(l.pet!.power, 75);
  assert.ok(l.world.events.some((e) => e.e === "power" && e.unit === l.pet!.id && e.spell === THROAT_FOCUS && e.amount === 25));
  hit(l, AUTO_SHOT, true);
  assert.equal(l.pet!.power, 100);
  // At its maximum the gain is lost; the energize log still names 25 (EnergizeBySpell U l.8196–8206).
  hit(l, AUTO_SHOT, true);
  assert.equal(l.pet!.power, 100);
});

test("Focused Fire: the wolf casts 35061 at itself at its summon; Ocnan holds its area effect (+2 %, all schools) while the wolf lives", () => {
  const l = hunterLab(() => null, { pet: true, enable: true, autocast: false });
  const own = heldOf(l.pet!, FOCUSED_FIRE, l.pet!);
  assert.ok(own && own.area === undefined && own.amounts?.[0] === 2 && own.amounts?.[1] === 0, JSON.stringify(own));
  const arcane = () => damageDone(l.world, l.hunter, l.dummy, spellInfo(ARCANE), 0, 0, "direct");
  const bite = () => damageDone(l.world, l.pet!, l.dummy, spellInfo(BITE), 0, 118, "direct");
  const without = arcane();
  run(l.world, 50, l.systems);
  const app = l.hunter.auras.find((a) => a.spell === FOCUSED_FIRE);
  assert.ok(app && app.area === l.pet!.id && app.amounts?.[0] === 2 && app.amounts?.[1] === undefined, JSON.stringify(app));
  const withIt = arcane();
  assert.ok(withIt > without, `${without} → ${withIt}`);
  // The wolf holds both effects (the PET case falls through: the owner of the aura is in its own target list, SA l.2969): its Bite too.
  assert.equal(bite(), 281);
  kill(l.world, l.pet!);
  run(l.world, 50, l.systems);
  assert.equal(l.hunter.auras.some((a) => a.spell === FOCUSED_FIRE), false);
  assert.equal(arcane(), without);
});

test("Focused Fire's area reaches Ocnan within 100 yd only (IsWithinDistInMap with both combat reaches; the map every 500 ms)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true, autocast: false });
  run(l.world, 50, l.systems);
  assert.ok(l.hunter.auras.some((a) => a.spell === FOCUSED_FIRE));
  // Ocnan steps 200 yd off; the wolf follows at its run speed, 4.4 yd in 550 ms: still beyond the radius at the next map.
  l.hunter.pos = { x: -200, y: 0 };
  run(l.world, 550, l.systems);
  assert.equal(l.hunter.auras.some((a) => a.spell === FOCUSED_FIRE), false);
});
