// Ebon Plague at the Unholy Death Knight's diseases and Pestilence's refresh of it (SpellAuras.cpp l.1581–1624, SpellAuraEffects.cpp
// l.5832–5860, spell_dk.cpp l.1944–1962; 20 Dec 2026). The kit parity compares the two auras with the reference server's.
import assert from "node:assert/strict";
import { test } from "node:test";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetMemo } from "../src/engine/character/sheet.ts";
import { enableCaster, requestCast, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { initRunes } from "../src/engine/spells/runes.ts";
import { expireAuras, removeAura } from "../src/engine/combat.ts";
import { dummy as dummyModule } from "../src/engine/bosses/dummy/index.ts";

const PLAGUE_STRIKE = 49921, PESTILENCE = 50842, EBON_PLAGUE = 51735, LINKED = 65142, BLOOD_PLAGUE = 55078;

test("Plague Strike's Blood Plague brings Ebon Plague and its linked 65142; with the last one's removal both go", () => {
  const sheet = sheetMemo({ cls: "deathknight", role: "melee", spec: "unholy", race: 11, icc: false, enhancements: false, buffs: [] });
  const world = createWorld({ profile: "azerothcore", seed: 3, difficulty: "10n" });
  world.boss = "dummy";
  const me = addUnit(world, { kind: "player", name: "Unholy", cls: "deathknight", role: "melee", spec: "unholy", pos: { x: -3, y: 0 }, facing: 0, maxHp: sheet.maxHealth, sheet, group: 0 });
  const dummy = dummyModule.spawn(world, { x: 0, y: 0 }, 0);
  me.target = dummy.id;
  enableCaster(me, 0, world);
  const systems = [spellRunner(() => null), expireAuras], held = (spell: number) => dummy.auras.find((a) => a.spell === spell && a.source === me.id);
  const cast = (spell: number) => {
    const state = casterState(me)!;
    state.runes = initRunes(0); state.cooldowns = {}; state.gcd = {};
    requestCast(me, { spell, target: dummy.id }, world.time);
    run(world, 200, systems);
  };
  for (let i = 0; i < 5 && !held(BLOOD_PLAGUE); i++) cast(PLAGUE_STRIKE);
  const plague = held(EBON_PLAGUE)!;
  assert.ok(plague && held(LINKED), "Ebon Plague and its linked aura");
  // Both last as the plague: 15 s and Epidemic's 6 s.
  const until = plague.until!;
  assert.ok(Math.abs(until - held(BLOOD_PLAGUE)!.until!) <= 50);
  run(world, 3000, systems);
  const before = held(EBON_PLAGUE)!.until!;
  cast(PESTILENCE);
  // Without the Glyph of Disease 63334 Pestilence refreshes nothing on its target; with it, all three.
  const glyph = me.sheet!.auras.includes(63334);
  assert.equal(held(EBON_PLAGUE)!.until! > before, glyph);
  removeAura(world, dummy, EBON_PLAGUE);
  assert.equal(held(LINKED), undefined);
});
