// Several SpellScripts on one spell [Fable, 7 Dec 2026, Hand of Protection]: one lookup (scriptCalls.ts spellScriptsOf), every script's
// hooks called in turn, CheckCast's first failure kept with every check still called (CallScriptCheckCastHandlers S l.8973–8990), and the
// order-dependent pairs an error. Hand of Protection 10278 (spell_pal_hand_of_protection and spell_pal_immunities, spell_script_names -1022)
// cast by the charm AI, triggered (PU l.2097–2099), and cast normally under Forbearance.
import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };
import { charmWorld, holds, withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { planCast } from "../src/engine/spells/castable.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { spellInfo, type SpellInfo } from "../src/engine/spells/data.ts";
import { spellScripts } from "../src/engine/spells/hooks.ts";
import { eachScript, oneScript, scriptCheckCast } from "../src/engine/spells/scriptCalls.ts";
import { strike } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { next, unitRng } from "../src/engine/rng.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";

const HAND_OF_PROTECTION = 10278, FORBEARANCE = 25771, AVENGING_WRATH_MARKER = 61987, IMMUNE_SHIELD_MARKER = 61988;

test("Hand of Protection from the charm AI (CastSpell(this, id, true), PU l.2097–2099): physical immunity, pacify, Forbearance and the two markers (spell_pal_immunities' AfterHit, PAL l.2078–2087)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 3, { quiet: true });
  castTriggered(c.world, c.me, c.me, HAND_OF_PROTECTION, c.world.time);
  for (const id of [HAND_OF_PROTECTION, FORBEARANCE, AVENGING_WRATH_MARKER, IMMUNE_SHIELD_MARKER]) assert.ok(holds(c.me, id), `holds ${id}`);
  const hop = spellInfo(HAND_OF_PROTECTION);
  assert.deepEqual(hop.effects.map((e) => e.aura), [39, 25], "SCHOOL_IMMUNITY (physical) and MOD_PACIFY");
  // The boss's white swing at him: immune (IsImmunedToDamageOrSchool, the physical school).
  const from = c.world.events.length;
  assert.equal(strike(c.world, c.boss, c.me, 5000), "miss");
  assert.equal(eventsOf(c.world.events.slice(from), "miss").filter((e) => e.unit === c.me.id && e.outcome === "immune").length, 1);
}));

test("a second Hand of Protection under Forbearance, cast normally, is refused by spell_pal_immunities' CheckCast: SPELL_FAILED_TARGET_AURASTATE (PAL l.2062–2076)", () => {
  const c = charmWorld();
  const paladin = c.unit("Durgur"), priest = c.unit("Stalorent");
  castTriggered(c.world, paladin, priest, HAND_OF_PROTECTION, c.world.time);
  assert.ok(holds(priest, FORBEARANCE));
  // The record's ExcludeTargetAuraSpell (61988) would refuse first (CheckTarget SI l.1860–1861): the marker goes, Forbearance stays.
  removeAuraEntry(c.world, priest, priest.auras.find((a) => a.spell === IMMUNE_SHIELD_MARKER)!, "cancel", c.world.time);
  const other = c.unit("Khaonan");
  const detail: { result?: string } = {};
  assert.equal(planCast(c.world, other, { spell: HAND_OF_PROTECTION, target: priest.id }, c.world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_TARGET_AURASTATE");
});

/** A synthetic spell with two scripts, registered for the body's duration. */
function withPair(a: Record<string, unknown>, b: Record<string, unknown>, body: (spell: SpellInfo) => void): void {
  const id = 999_001, names = ["test_multi_a", "test_multi_b"];
  const scripts = (data as unknown as { spellScripts: Record<number, string[]> }).spellScripts;
  scripts[id] = names;
  spellScripts[names[0]!] = { casts: [], ...a };
  spellScripts[names[1]!] = { casts: [], ...b };
  try { body({ ...spellInfo(HAND_OF_PROTECTION), id }); }
  finally { delete scripts[id]; delete spellScripts[names[0]!]; delete spellScripts[names[1]!]; }
}

test("two scripts' CheckCast: the first passes, the second fails; its result is the cast's, and both were called", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 3, { quiet: true });
  const called: string[] = [];
  withPair(
    { checkCast: () => { called.push("a"); return null; } },
    { checkCast: () => { called.push("b"); return { refusal: "aura", result: "SPELL_FAILED_FLEEING" }; } },
    (spell) => {
      assert.deepEqual(scriptCheckCast(c.world, c.me, null, spell), { refusal: "aura", result: "SPELL_FAILED_FLEEING" });
      assert.deepEqual(called, ["a", "b"]);
    });
  // Both fail: the first failure is kept, the second still called (S l.8981–8983).
  called.length = 0;
  withPair(
    { checkCast: () => { called.push("a"); return "range"; } },
    { checkCast: () => { called.push("b"); return "target"; } },
    (spell) => {
      assert.deepEqual(scriptCheckCast(c.world, c.me, null, spell), { refusal: "range" });
      assert.deepEqual(called, ["a", "b"]);
    });
}));

test("the order-dependent pairs are errors [I]: two scripts drawing in one hook kind, two replacing the same value", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 3, { quiet: true });
  const draw = (): null => { next(unitRng(c.world, c.me)); return null; };
  withPair({ checkCast: draw }, { checkCast: draw }, (spell) => {
    assert.throws(() => scriptCheckCast(c.world, c.me, null, spell), /two of its scripts draw in OnCheckCast/);
  });
  // One drawing is fine.
  withPair({ checkCast: draw }, { checkCast: () => null }, (spell) => {
    assert.equal(scriptCheckCast(c.world, c.me, null, spell), null);
  });
  const onHit = (_w: unknown, _c: unknown, _t: unknown, _s: unknown, d: number): number => d;
  withPair({ onHit }, { onHit }, (spell) => {
    assert.throws(() => oneScript(spell, "OnHit", (s) => s.onHit), /two of its scripts replace the same value in OnHit/);
  });
  withPair({ onHitCrit: () => true }, { onHitCrit: () => false }, (spell) => {
    assert.throws(() => oneScript(spell, "OnHit (the crit)", (s) => s.onHitCrit), /replace the same value/);
  });
  // Hooks that replace nothing run for both scripts, in the export order.
  const order: string[] = [];
  withPair({ afterCast: () => order.push("a") }, { afterCast: () => order.push("b") }, (spell) => {
    eachScript(c.world, spell, "AfterCast", (s) => s.afterCast, (h) => h(c.world, c.me, spell, [], c.world.time));
    assert.deepEqual(order, ["a", "b"]);
  });
}));
