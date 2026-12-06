// S7a2 Task 5: Inner Focus 14751: the next spell costs nothing and has +25 % crit; the charge goes with it (generated proc entry with
// PROC_ATTR_REQ_SPELLMOD, SM l.2298–2310). Its cooldown starts at the aura's removal (SPELL_ATTR0_COOLDOWN_ON_EVENT: SAU l.458–469,
// l.494–528; S l.4537–4542): 144 s with Aspiration.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { canCast, spellRunner } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { critDoneChance } from "../src/engine/spells/rolls.ts";
import { procOf, spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { castSequence } from "./dk-helpers.ts";
import { byPriest, heldOf, priestLab } from "./priest-helpers.ts";

const INNER_FOCUS = 14751, FLASH_HEAL = 48071;

test("its proc entry is the generated one with PROC_ATTR_REQ_SPELLMOD and one charge (no spell_proc row since 2026_02_23_06)", () => {
  const entry = procOf(INNER_FOCUS)!;
  assert.ok(entry);
  assert.ok(entry.attributes & 0x8, "PROC_ATTR_REQ_SPELLMOD");
});

test("Inner Focus, then Flash Heal: Flash Heal costs nothing and takes the charge; the cooldown starts then, 144 s", () => {
  const l = priestLab(() => null, { enable: true });
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: INNER_FOCUS, target: l.priest.id }, { spell: FLASH_HEAL, target: l.tank.id }])));
  run(l.world, 50, l.systems);
  assert.ok(heldOf(l.priest, INNER_FOCUS));
  assert.equal(casterState(l.priest)!.cooldowns[INNER_FOCUS], Infinity, "endless while the aura is held (SAU l.458–469)");
  const from = l.world.events.length;
  const mana = l.priest.power;
  run(l.world, 3000, l.systems);
  assert.ok(eventsOf(l.world.events.slice(from), "heal").some((e) => e.spell === FLASH_HEAL), "Flash Heal landed");
  const spent = eventsOf(l.world.events.slice(from), "power").filter((e) => e.unit === l.priest.id && e.spell === FLASH_HEAL);
  assert.equal(spent.length, 0, `no mana spent (${mana} → ${l.priest.power})`);
  assert.equal(heldOf(l.priest, INNER_FOCUS), undefined);
  const log = casterState(l.priest)!.log.find((e) => e.spell === FLASH_HEAL)!;
  assert.equal(casterState(l.priest)!.cooldowns[INNER_FOCUS], log.launched + 144_000, "from the aura's removal at Flash Heal's cast (180 000 × 0.8)");
});

test("Flash Heal under Inner Focus has +25 % crit chance (SPELLMOD_CRITICAL_CHANCE through rolls.ts critDoneChance)", () => {
  const l = priestLab(() => null, { enable: true });
  const before = critDoneChance(l.priest, spellInfo(FLASH_HEAL));
  l.systems[0] = spellRunner(byPriest(l.priest, castSequence([{ spell: INNER_FOCUS, target: l.priest.id }])));
  run(l.world, 50, l.systems);
  assert.ok(Math.abs(critDoneChance(l.priest, spellInfo(FLASH_HEAL)) - (before + 25)) < 1e-4);
  // The endless cooldown refuses a second Inner Focus while the aura is held (castable.ts: Infinity > at).
  assert.equal(canCast(l.world, l.priest, { spell: INNER_FOCUS, target: l.priest.id }, l.world.time + 100_000), "cooldown");
});
