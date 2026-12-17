// The Marksmanship Hunter's full bar (17 Dec 2026): the traps (spells/traps.ts, GameObject::Update's trap GO l.556–1000), Mend Pet's check
// (spell_hun_check_pet_los) and the Glyph of Mend Pet's happiness (cast.ts energizeHappinessPct).
import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "../src/engine/world.ts";
import { hunterLab } from "./hunter-helpers.ts";
import { planCast, type RefusalDetail } from "../src/engine/spells/castable.ts";
import type { Decider } from "../src/engine/spells/runner.ts";

const FREEZING_TRAP = 14311, FREEZING_TRAP_EFFECT = 14309, IMMOLATION_TRAP = 49056, IMMOLATION_TRAP_EFFECT = 49054, MEND_PET = 48990;

/** A decider that asks for each cast once, in order, at the first ask at or after its time. */
function once(casts: { at: number; spell: number; target: () => number }[]): Decider {
  let next = 0;
  return (_w, u, at) => {
    const c = casts[next];
    if (!c || u.kind !== "player" || at < c.at) return null;
    next++;
    return { spell: c.spell, target: c.target() };
  };
}

test("Freezing Trap: the object 2 yd before the hunter, armed 1 s on in combat (startDelay), then its spell at the unit within reach, and gone (trap type 1)", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: FREEZING_TRAP, target: () => hunterId }]), { enable: true, distance: 3 });
  hunterId = lab.hunter.id;
  const { world, hunter, dummy, systems } = lab;
  hunter.power = hunter.maxPower!;
  run(world, 3000, systems);
  const on = world.events.find(e => e.e === "object" && e.on && e.spell === FREEZING_TRAP);
  assert.ok(on && on.e === "object", "the trap object");
  assert.ok(Math.abs(on.pos.x - 2) < 1e-4 && Math.abs(on.pos.y) < 1e-4, `placed 2 yd before him (TARGET_DEST_CASTER_FRONT): ${JSON.stringify(on.pos)}`);
  const cast = world.events.find(e => e.e === "spell" && e.spell === FREEZING_TRAP_EFFECT);
  assert.ok(cast && cast.e === "spell" && cast.target === dummy.id && cast.unit === hunter.id, "Freezing Trap Effect at the dummy, the hunter's");
  assert.ok(cast.t - on.t >= 1000, `armed a second after (${cast.t - on.t} ms)`);
  assert.ok(world.events.some(e => e.e === "object" && !e.on && e.spell === FREEZING_TRAP), "the object gone");
  assert.ok(dummy.auras.some(a => a.spell === FREEZING_TRAP_EFFECT), "the dummy frozen");
  assert.equal(hunter.objects?.length ?? 0, 0);
});

test("Immolation Trap's damage over time from the hunter; a trap nobody steps on goes at its 30 s (the summoning spell's duration)", () => {
  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: IMMOLATION_TRAP, target: () => hunterId }]), { enable: true, distance: 3 });
  hunterId = lab.hunter.id;
  lab.hunter.power = lab.hunter.maxPower!;
  run(lab.world, 8000, lab.systems);
  assert.ok(lab.world.events.some(e => e.e === "damage" && e.spell === IMMOLATION_TRAP_EFFECT && e.source === lab.hunter.id && e.tick), "its ticks");

  let farId = 0;
  const far = hunterLab(once([{ at: 0, spell: IMMOLATION_TRAP, target: () => farId }]), { enable: true, distance: 25 });
  farId = far.hunter.id;
  far.hunter.power = far.hunter.maxPower!;
  run(far.world, 29000, far.systems);
  assert.equal(far.hunter.objects?.length, 1, "still there at 29 s");
  run(far.world, 2000, far.systems);
  assert.equal(far.hunter.objects?.length ?? 0, 0, "gone after 30 s");
  assert.ok(!far.world.events.some(e => e.e === "spell" && e.spell === IMMOLATION_TRAP_EFFECT), "never sprung");
});

test("Mend Pet needs a pet (SPELL_FAILED_NO_PET), heals the wolf, and the Glyph of Mend Pet's happiness energizes it", () => {
  const alone = hunterLab(() => null, { enable: true });
  const detail: RefusalDetail = {};
  assert.equal(planCast(alone.world, alone.hunter, { spell: MEND_PET, target: alone.hunter.id }, 0, detail), "target");
  assert.equal(detail.result, "SPELL_FAILED_NO_PET");

  let hunterId = 0;
  const lab = hunterLab(once([{ at: 0, spell: MEND_PET, target: () => hunterId }]), { enable: true, pet: true, autocast: false, keep: [57870] });
  hunterId = lab.hunter.id;
  const { world, hunter, pet, systems } = lab;
  assert.ok(hunter.sheet!.auras.includes(57870), "the premade's Glyph of Mend Pet");
  pet!.hp = Math.floor(pet!.maxHp / 2);
  hunter.power = hunter.maxPower!;
  run(world, 4000, systems);
  assert.ok(pet!.auras.some(a => a.spell === MEND_PET), "Mend Pet on the wolf");
  assert.ok(world.events.some(e => e.e === "heal" && e.unit === pet!.id && e.spell === MEND_PET), "a heal tick");
  const happiness = world.events.find(e => e.e === "power" && e.spell === 57894);
  assert.ok(happiness && happiness.e === "power" && happiness.unit === pet!.id && happiness.amount === 21000, "2 % of 1 050 000 happiness");
});
