// S2c1 Task 5: Spell::HandleThreatSpells (S l.5790–5845) in the cast path: _handle_immediate_phase (S l.4387–4395), after the
// launch phase and the SPELL_GO, before the first HIT effect; for a missile at its first handle_delayed, its arrival
// (SpellEvent::Execute S l.8547–8573 replans to the delay moment, then handle_delayed S l.4327–4330).
import { test } from "node:test";
import { addPct } from "../src/engine/spells/mods.ts";
import assert from "node:assert/strict";
import { run, step } from "../src/engine/world.ts";
import { casterState, type Decider } from "../src/engine/spells/runner.ts";
import { initialThreat } from "../src/engine/spells/threat.ts";
import { threatOf } from "../src/engine/spells/damage.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { scripted } from "./scripted-rng.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";
import { lab, PROC_AURAS } from "./spell-helpers.ts";

const f = Math.fround;
const ICY_TOUCH = 49909, ICEBOUND = 48792;
const once = (spell: number): Decider => { let n = 0; return (_w, unit) => (n++ === 0 ? { spell, target: unit.target! } : null); };

test("Icy Touch on the dummy adds its spell threat (the dummy's damage adds none: npcs_special.cpp l.319–321)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICY_TOUCH]), { enable: true });
  run(world, 100, systems);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === ICY_TOUCH && e.unit === dummy.id), "Icy Touch hit");
  // AddThreat(ignoreModifiers) of initialThreat on a negative spell's target; the damage's threat is 0 here, and Frost Fever's
  // triggered 55095 has none (NO_INITIAL_THREAT is not its case: SpellLevel 0).
  assert.equal(dummy.threat[dk.id], f(initialThreat(dk, spellInfo(ICY_TOUCH))));
  assert.equal(dummy.threat[dk.id], 78);
});

test("a missed target gets 0 (l.5821–5823), and AddThreat(0) still puts the caster on its list (TM l.465–470)", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICY_TOUCH]), { enable: true });
  // The first draw is Icy Touch's magic hit roll (cast.ts rollHit): 0 is below any miss chance above 1 in 10 000 (rolls.ts rollMiss).
  dk.rng = scripted([0, ...Array<number>(40).fill(0.5)]);
  run(world, 100, systems);
  assert.ok(eventsOf(world.events, "miss").some((e) => e.spell === ICY_TOUCH), "Icy Touch missed");
  assert.equal(dummy.threat[dk.id], 0);
});

test("a positive spell forwards the threat with the modifiers (l.5830–5832): Icebound Fortitude on a DK the dummy threatens", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICEBOUND]), { enable: true });
  dk.power = 1000;
  dummy.threat[dk.id] = 0;
  run(world, 100, systems);
  assert.ok(dk.auras.some((a) => a.spell === ICEBOUND));
  // 62 (its SpellLevel) through ForwardThreatForAssistingMe with the modifiers: × 57340's MOD_THREAT +43 % (Frost Presence's aura link,
  // applied first: U l.4602), then Frost Presence's +45 %.
  assert.equal(dummy.threat[dk.id], threatOf(dk, spellInfo(ICEBOUND), 62));
  assert.equal(dummy.threat[dk.id], f(62 * addPct(addPct(1, 43), 45)));
});

test("a positive spell with no creature threatening the caster adds nothing", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([ICEBOUND]), { enable: true });
  dk.power = 1000;
  run(world, 100, systems);
  assert.equal(dummy.threat[dk.id], undefined);
});

test("a missile's threat lands at its arrival, before its damage, not at its launch (handle_delayed S l.4327–4330)", () => {
  // Without Master of Elements and Burnout: their energize's threat (EnergizeBySpell U l.8203) would land at the same moment.
  const { world, mage, dummy, systems } = lab(once(42833), { without: [PROC_AURAS.masterOfElements, PROC_AURAS.burnout] });
  // The training dummy's rule (npcs_special.cpp l.319–321, combat.ts addDamageThreat): no damage threat, so only the spell's.
  dummy.keepsHealth = true;
  const state = casterState(mage)!;
  for (let i = 0; i < 400 && state.missiles.length === 0; i++) step(world, systems);
  assert.equal(state.missiles.length, 1, "Fireball in flight");
  assert.equal(dummy.threat[mage.id] ?? 0, 0, "no spell threat at the launch");
  for (let i = 0; i < 400 && state.missiles.length > 0; i++) step(world, systems);
  // Fireball 42833's SpellLevel 78 (no spell_threat row), unmodified; the dummy's damage adds none.
  assert.equal(dummy.threat[mage.id], state.log.at(-1)!.miss ? 0 : 78);
});
