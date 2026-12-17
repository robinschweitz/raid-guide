// The human's pet in the HUD (18 Dec 2026): the pet bar's buttons and looks (training/petBar.ts) and its presses through the input path
// (training/inputs.ts) into the engine's pet commands (petAI.ts petCommand, petSetReact, petToggleAutocast: PetHandler.cpp
// HandlePetActionHelper ACT_COMMAND / ACT_REACTION, HandlePetSetAction).
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { dist } from "../src/engine/geometry.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { petDataOf, POWER } from "../src/engine/spells/data.ts";
import { autocastSpells, ownerAttacked, petCommandOf, petReactOf } from "../src/engine/petAI.ts";
import { petBarOf, petButtonStates, petButtonsOf, petFrameOf } from "../src/training/petBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import { hunterLab } from "./hunter-helpers.ts";

const BAR = barOf("hunter:hunter");
const press = (l: ReturnType<typeof hunterLab>, ...inputs: Parameters<typeof applyInputs>[3]) => applyInputs(l.world, l.hunter, BAR, inputs, []);

test("the pet bar: Attack, Follow, Stay, the pet's spells that are not passive, Aggressive, Defensive, Passive (CharmInfo::InitPetActionBar)", () => {
  for (const kind of ["wolf", "felhunter"]) {
    const buttons = petButtonsOf(petDataOf(kind));
    assert.deepEqual(buttons.slice(0, 3), [{ kind: "command", command: "attack" }, { kind: "command", command: "follow" }, { kind: "command", command: "stay" }]);
    assert.deepEqual(buttons.slice(-3), [{ kind: "react", react: "aggressive" }, { kind: "react", react: "defensive" }, { kind: "react", react: "passive" }]);
    assert.ok(buttons.slice(3, -3).every((b) => b.kind === "spell"), kind);
  }
});

test("the frame and the bar's looks: focus for the wolf, follow and defensive checked, PET_KINDS' autocasts lit; no pet, no frame", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  const frame = petFrameOf(l.world, l.hunter)!;
  assert.deepEqual([frame.unit, frame.family, frame.powerType, frame.maxPower], [l.pet!.id, 1, POWER.FOCUS, 100]);
  const buttons = petBarOf(l.world, l.hunter)!;
  const states = petButtonStates(l.world, l.hunter, buttons, l.world.time);
  const at = (pred: (b: (typeof buttons)[number]) => boolean) => states[buttons.findIndex(pred)]!;
  assert.equal(at((b) => b.kind === "command" && b.command === "follow").checked, true);
  assert.equal(at((b) => b.kind === "react" && b.react === "defensive").checked, true);
  assert.equal(at((b) => b.kind === "react" && b.react === "aggressive").unusable, true, "the tamed wolf has no detection range");
  for (const id of autocastSpells(l.pet!)) assert.equal(at((b) => b.kind === "spell" && b.spell === id).autocast, true);
  assert.ok(!buttons.some((b) => b.kind === "spell" && (b.spell === 1742 || b.spell === 61676)), "Cower and Growl: their casts are not built");
  l.pet!.hp = 0; l.pet!.alive = false;
  assert.equal(petFrameOf(l.world, l.hunter), null);
  assert.equal(petBarOf(l.world, l.hunter), null);
});

test("Stay holds the wolf where it stands while the hunter walks; Follow brings it back; Attack sends it at his selection", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  run(l.world, 2000, l.systems);
  press(l, { kind: "pet", button: { kind: "command", command: "stay" } });
  const spot = { ...l.pet!.pos };
  l.hunter.pos = { x: -15, y: 0 };
  run(l.world, 3000, l.systems);
  assert.equal(petCommandOf(l.pet!), "stay");
  assert.ok(dist(l.pet!.pos, spot) < 1e-6, "it stays");
  press(l, { kind: "pet", button: { kind: "command", command: "follow" } });
  run(l.world, 4000, l.systems);
  assert.ok(dist(l.pet!.pos, l.hunter.pos) < 5, "it follows");
  press(l, { kind: "pet", button: { kind: "command", command: "attack" } });
  run(l.world, 6000, l.systems);
  assert.equal(casterState(l.pet!)!.melee.target, l.dummy.id);
  assert.ok(l.world.events.some((e) => e.e === "damage" && e.source === l.pet!.id), "it bites");
});

test("a passive wolf ignores its owner's attack (PetAI::OwnerAttacked); the right click toggles an autocast (Pet::ToggleAutocast)", () => {
  const l = hunterLab(() => null, { pet: true, enable: true });
  press(l, { kind: "pet", button: { kind: "react", react: "passive" } });
  assert.equal(petReactOf(l.pet!), "passive");
  ownerAttacked(l.world, l.hunter, l.dummy, l.world.time);
  assert.equal(casterState(l.pet!)!.melee.target, null);
  const howl = 64495;
  assert.ok(autocastSpells(l.pet!).includes(howl));
  press(l, { kind: "petAutocast", spell: howl });
  assert.ok(!autocastSpells(l.pet!).includes(howl));
  press(l, { kind: "petAutocast", spell: howl });
  assert.equal(autocastSpells(l.pet!).at(-1), howl, "appended to m_autospells");
});
