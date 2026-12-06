// S8a1 Task 1: Auto Shot's record as SpellInfoCorrections leaves it (SIC l.4873–4877), AUTO_REPEAT
// (SharedDefines.h l.449), the arrow [Q 4] (PB InitAmmo PlayerbotFactory.cpp l.4008–4062; RandomItemMgr::GetAmmo l.958–987).
import { test } from "node:test";
import assert from "node:assert/strict";
import { ATTR, hasAttr, spellInfo } from "../src/engine/spells/data.ts";
import { AMMO } from "../src/training/Gear.ts";
import data from "../src/generated/characters.json" with { type: "json" };

test("Auto Shot 75: cast time entry 1 (0 ms), auto-repeat, not 0x20000, no SPELL_INTERRUPT_UNK", () => {
  const s = spellInfo(75);
  assert.equal(s.cast.castTime, 0);
  assert.ok(hasAttr(s, ATTR.AUTO_REPEAT));
  assert.ok(!hasAttr(s, ATTR.DO_NOT_RESET_COMBAT_TIMERS));
  assert.equal(s.cast.dmgClass, 3);
  assert.equal(s.cast.interruptFlags & 0x20, 0);
});

// Hunter's Mark's and Aspect of the Viper's corrections are tested where they join the kit (Tasks 9 and 10): spellInfo reads cast
// fields, which only kit and script spells carry.

test("the arrow: Iceblade Arrow 52021, 91–92, ammunition (class 6)", () => {
  assert.equal(AMMO["hunter:hunter"], 52021);
  const item = (data.items as unknown as Record<string, { damage: [number, number]; cls: number }>)["52021"]!;
  assert.deepEqual(item.damage, [91, 92]);
  assert.equal(item.cls, 6);
});
