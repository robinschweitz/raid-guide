// Rules the specs' first played runs asked for (19 Dec 2026, tests/every-button.ts found each as a "not built" error), each against its
// AzerothCore or client source.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { jumpTo, movementWith } from "../src/engine/movement.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";
import { clientCreatureType, pressTargetFits } from "../src/engine/clientTargets.ts";
import { leewayRadius } from "../src/engine/spells/castable.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { petDataOf, spellInfo } from "../src/engine/spells/data.ts";
import { summonStateOf } from "../src/engine/spells/summonData.ts";
import { labChoices, standInChoice, startSlot, startSpecs } from "../src/training/startCharacters.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { hunterLab } from "./hunter-helpers.ts";

const BOOK = JSON.parse(readFileSync(new URL("../server/playbooks/dummy.json", import.meta.url), "utf8"));
/** The human's spec alone at the training dummy; `press` a button of its bar at a unit, then 1.6 s. */
function lab(key: string) {
  const s = startSpecs().find((x) => x.key === key)!;
  const place = startSlot(BOOK, true, s.cls, s.role, s.spec)!;
  const solo = (place.replaced ? standInChoice(BOOK, true, s.cls, s.role, s.spec) : undefined) ?? labChoices(BOOK).find((c) => c.member.cls === s.cls && specKeyOf(c.member) === s.key)!;
  const { world, systems } = buildScenario({ profile: "rising-gods", seed: 7, start: "pull", difficulty: "10n", playbook: structuredClone({ ...BOOK, raid: [solo.member] }), controlled: place.slot, controlledClass: s.cls, controlledSpec: s.spec });
  const me = world.units.find((u) => u.ai["controlled"])!, bar = barOf(specKeyOf(me)), dummy = world.units[0]!;
  const press = (spell: number, target: number, ms = 1600) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = target;
    applyInputs(world, me, bar, [{ kind: "action", n }], []);
    run(world, ms, systems);
  };
  return { world, systems, me, dummy, bar, press };
}

test("a SUMMON_PET's combat reach is 1.5 × its model's DisplayScale (Creature.cpp l.3602–3605), not the model's own", () => {
  for (const kind of ["felhunter", "ghoul", "waterElemental", "felguard", "imp"]) assert.equal(petDataOf(kind).combatReach, 1.5 * petDataOf(kind).scale!, kind);
});

test("Raise Dead with the ghoul out calls it back: beside its master, at full health and energy, its cooldowns gone (SE l.3404–3430)", () => {
  const l = lab("deathknight:melee:unholy"), RAISE_DEAD = l.bar.spells.find((x) => x !== 6603 && spellInfo(x).name === "Raise Dead")!;
  const ghoul = l.world.units[l.me.pet!]!;
  run(l.world, 3000, l.systems);
  ghoul.hp = 100;
  casterState(ghoul)!.cooldowns = { 47468: l.world.time + 60000 };
  const before = l.world.units.length;
  l.press(RAISE_DEAD, l.dummy.id, 100);
  assert.equal(l.me.pet, ghoul.id, "the same ghoul");
  assert.equal(l.world.units.length, before);
  assert.equal(ghoul.hp, ghoul.maxHp);
  assert.ok(l.world.events.some((e) => e.e === "teleport" && e.unit === ghoul.id));
  assert.ok((casterState(ghoul)!.cooldowns[47468] ?? 0) < l.world.time + 50000);
});

test("a rogue holds Stealth and Shadow Dance together; the last applied is the form (SAE l.2098–2101, l.2155)", () => {
  const l = lab("rogue:melee:subtlety");
  const dance = l.bar.spells.find((x) => x !== 6603 && spellInfo(x).name === "Shadow Dance")!;
  l.press(dance, l.dummy.id);
  assert.ok(l.me.auras.some((a) => a.spell === dance));
  assert.equal(l.me.sheet!.form, 13);
});

test("a fear lands on the dummy and moves nothing (Rooted in creature_template_movement; MECHANIC_GRIP is its only immunity)", () => {
  const l = lab("priest:ranged") , scream = l.bar.spells.find((x) => x !== 6603 && spellInfo(x).name === "Psychic Scream");
  assert.ok(scream, "Psychic Scream on the bar");
  const at = { ...l.dummy.pos };
  l.me.pos = { x: at.x - 4, y: at.y };
  l.press(scream, l.dummy.id);
  assert.ok(l.dummy.auras.some((a) => a.spell === scream), "held");
  assert.deepEqual(l.dummy.pos, at);
  assert.equal(l.dummy.move.kind, "none");
});

test("Hex (beasts and humanoids) does not fit the mechanical dummy nor a totem (0x71f300: creature_template.type 11)", () => {
  const key = startSpecs().find((s) => s.cls === "shaman")!.key, l = lab(key);
  const hex = spellInfo(51514), totemSpell = l.bar.spells.find((x) => x !== 6603 && /Totem/.test(spellInfo(x).name) && spellInfo(x).effects.some((e) => e.effect === 28))!;
  assert.equal(pressTargetFits(l.world, l.me, hex, 0x80, l.dummy), "no");
  l.press(totemSpell, l.dummy.id);
  const totem = l.world.units.find((u) => u.kind === "totem" && summonStateOf(u))!;
  assert.equal(clientCreatureType(l.world, totem), 11);
  assert.equal(pressTargetFits(l.world, l.me, hex, 0x80, totem), "no");
});

test("a knockback on a room's floor keeps to it and ends at its edge; in flight the player has the leeway (O l.1797–1798)", () => {
  const l = hunterLab(() => null, { enable: true });
  // A floor that rises 0.1 a yard toward −x and ends at x = −9.
  const ground = (x: number, _y: number, near: number): number | undefined => (x < -9 ? undefined : -0.1 * x <= near + 2 ? -0.1 * x : undefined);
  l.hunter.z = 0; l.dummy.z = -2.5;
  l.hunter.pos = { x: 5, y: 0 }; l.hunter.z = -0.5;
  jumpTo(l.world, l.hunter, 20, 7.5, false);
  run(l.world, 200, [...l.systems, movementWith(ground)]);
  assert.equal(leewayRadius(l.hunter), Math.fround(2.66));
  run(l.world, 1800, [...l.systems, movementWith(ground)]);
  assert.equal(l.hunter.move.kind, "none");
  assert.ok(l.hunter.pos.x >= -9 && l.hunter.pos.x < -5, `x ${l.hunter.pos.x}`); // 15.55 yd from 5 would be −10.55
  assert.ok(Math.abs(l.hunter.z! - -0.1 * l.hunter.pos.x) < 1e-9);
});
