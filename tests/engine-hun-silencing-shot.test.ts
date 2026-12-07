// S8a2 Task 12: Silencing Shot 34490 on the runner: its weapon part (WEAPON_PERCENT_DAMAGE 50, Spell::EffectWeaponDmg) and its silence
// (MOD_SILENCE 27 for 3 s: HandleAuraModSilence SAE l.3167–3194 interrupts a cast of PreventionType SILENCE; Spell::CheckCasterAuras
// S l.7222–7223 refuses the next while held); off the GCD, 20 s recovery. At Deathwhisper the silence is immune (creature_immunities −286).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { run, step } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { weaponEffectDamage } from "../src/engine/spells/melee.ts";
import { casterState, enableCaster, requestCast } from "../src/engine/spells/runner.ts";
import { isSilenced, isSpellProhibited, startCast } from "../src/engine/creature.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { castSequence } from "./dk-helpers.ts";
import { drawFor, scripted } from "./scripted-rng.ts";
import { hunterLab, LATER } from "./hunter-helpers.ts";
import { heldOf } from "./priest-helpers.ts";

const SILENCING_SHOT = 34490, FROSTBOLT = 71420, FROST = 16;

/** The lab with the dummy casting `spell` from 0 for 2 s at Ocnan, who shoots Silencing Shot. */
function casting(spell: number, seed: number) {
  const l = hunterLab(castSequence([SILENCING_SHOT]), { seed, enable: true });
  l.dummy.cast = { spell, until: 2000, target: l.hunter.id, started: 0 };
  return l;
}
const missed = (l: ReturnType<typeof hunterLab>): boolean => eventsOf(l.world.events, "miss").some((e) => e.spell === SILENCING_SHOT);

test("its weapon part is 50 % of the ranged roll (WEAPON_PERCENT_DAMAGE 50): k 2265 → 1132, 2538 → 1269", () => {
  const l = hunterLab();
  const at = (k: number) => weaponEffectDamage(l.world, l.hunter, l.dummy, spellInfo(SILENCING_SHOT), { spell: SILENCING_SHOT, applied: [] }, scripted([drawFor(2265, 2538, k)]));
  assert.equal(at(2265), Math.trunc(2265 * 0.5));
  assert.equal(at(2538), Math.trunc(2538 * 0.5));
});

test("the silence cuts the dummy's Frostbolt (PreventionType SILENCE), locks no school, holds 3 s and refuses a new cast meanwhile", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const l = casting(FROSTBOLT, seed);
    run(l.world, 50, l.systems);
    if (missed(l)) continue;
    assert.equal(l.dummy.cast, null);
    assert.deepEqual(eventsOf(l.world.events, "interrupt").map((e) => [e.unit, e.by, e.spell]), [[l.dummy.id, l.hunter.id, FROSTBOLT]]);
    const held = heldOf(l.dummy, SILENCING_SHOT, l.hunter)!;
    assert.ok(held, "the dummy holds the silence");
    assert.equal(held.until - held.since!, 3000);
    assert.ok(isSilenced(l.dummy));
    // No school lock (no INTERRUPT_CAST); the 20 s recovery, no GCD.
    assert.ok(!isSpellProhibited(l.dummy, FROST, 100));
    assert.equal(casterState(l.hunter)!.cooldowns[SILENCING_SHOT], 20_000);
    assert.deepEqual(casterState(l.hunter)!.gcd, {});
    // The damage of its weapon part landed.
    assert.ok(eventsOf(l.world.events, "damage").some((e) => e.spell === SILENCING_SHOT && e.unit === l.dummy.id));
    // CheckCasterAuras: no Frostbolt while silenced; free again after the 3 s.
    assert.equal(startCast(l.world, l.dummy, FROSTBOLT, 2000, l.hunter.id), false);
    run(l.world, held.until - l.world.time, l.systems);
    assert.ok(!isSilenced(l.dummy));
    assert.equal(startCast(l.world, l.dummy, FROSTBOLT, 2000, l.hunter.id), true);
    return;
  }
  assert.fail("40 seeds without a hit");
});

test("at Deathwhisper the silence is immune (creature_immunities −286), the weapon part lands, her Frostbolt goes on", () => {
  // Shot through the runner right after the pull: a runner hunter beside the runner paladin cannot meet her Judgement of Wisdom 20186 yet
  // (its procs per minute read the paladin's ranged attack time, which is not built: Gaps).
  const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
  for (let seed = 1; seed <= 20; seed++) {
    const { world, systems } = buildScenario({ playbook: book, seed, start: "phase-two", difficulty: "10n" });
    const her = world.units.find((u) => u.kind === "boss")!;
    for (let i = 0; i < 200 && !her.ai.engaged; i++) step(world, systems);
    const hunter = world.units.find((u) => u.cls === "hunter")!;
    // The runner's hunter: his kit's role, his sheet without the auras S8a2 has not built yet (LATER; emptied by Task 16).
    hunter.role = "hunter";
    hunter.sheet = { ...hunter.sheet!, auras: hunter.sheet!.auras.filter((id) => !LATER.includes(id)) };
    enableCaster(hunter, world.time, world);
    her.cast = { spell: FROSTBOLT, until: world.time + 2000, target: hunter.id, started: world.time };
    requestCast(hunter, { spell: SILENCING_SHOT, target: her.id }, world.time);
    for (let i = 0; i < 20 && !eventsOf(world.events, "spell").some((e) => e.spell === SILENCING_SHOT && e.unit === hunter.id); i++) step(world, systems);
    assert.ok(eventsOf(world.events, "spell").some((e) => e.spell === SILENCING_SHOT && e.unit === hunter.id), "the hunter shoots through the runner");
    if (eventsOf(world.events, "miss").some((e) => e.spell === SILENCING_SHOT)) continue;
    assert.equal(heldOf(her, SILENCING_SHOT, hunter), undefined);
    assert.ok(!isSilenced(her));
    assert.ok(eventsOf(world.events, "damage").some((e) => e.spell === SILENCING_SHOT && e.unit === her.id));
    assert.equal(her.cast?.spell, FROSTBOLT);
    assert.equal(eventsOf(world.events, "interrupt").filter((e) => e.by === hunter.id).length, 0);
    return;
  }
  assert.fail("20 seeds without a hit");
});

test("the silence reads PreventionType only: Shadow Bolt 71254 (SILENCE, InterruptFlags 0) is cut, Blood Nova 72378 (none) goes on and may begin", () => {
  for (const [spell, cut] of [[71254, true], [72378, false]] as const) {
    let done = false;
    for (let seed = 1; seed <= 40 && !done; seed++) {
      const l = casting(spell, seed);
      run(l.world, 50, l.systems);
      if (missed(l)) continue;
      assert.ok(isSilenced(l.dummy));
      assert.equal(l.dummy.cast === null, cut, `spell ${spell}`);
      if (!cut) { l.dummy.cast = null; assert.equal(startCast(l.world, l.dummy, spell, 2000, l.hunter.id), true); }
      done = true;
    }
    assert.ok(done, "40 seeds without a hit");
  }
});
