// SPELL_AURA_ADD_TARGET_TRIGGER 109 (18 Dec 2026; cast.ts prepareHitTriggers and doTriggersOnSpellHit): Spell::PrepareTriggersExecutedOnHit
// (S l.9214–9238) saves the caster's 109 effects that affect the cast (IsAffectedOnSpell SAE l.1093–1103) with their chance (CalcValue × the
// stacks); DoTriggersOnSpellHit (S l.3378–3407) casts each at every hit unit when roll_chance_i(chance), a trigger of duration −1 taking the
// cast spell's own aura's duration. Shadow Weaving 15332 (Shadow Priest), Blood Frenzy 29859 (Arms), Frostbite 12496 (Arcane Mage).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildScenario } from "../src/engine/scenario.ts";
import { assignedSlots } from "../src/engine/director.ts";
import { run } from "../src/engine/world.ts";
import { barOf } from "../src/training/actionBar.ts";
import { applyInputs } from "../src/training/inputs.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { isAffected } from "../src/engine/spells/mods.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { specKey } from "../src/engine/character/specs.ts";

const SHADOW_WEAVING = 15258, MIND_BLAST = 48127, MIND_FLAY = 48156, MIND_FLAY_TICK = 58381, POWER_WORD_SHIELD = 48066;
const BLOOD_FRENZY = 30070, REND = 47465, MORTAL_STRIKE = 47486, FROSTBITE = 12494, FROSTBOLT = 42842;

function lab(cls: string, role: string, spec?: string) {
  const playbook = JSON.parse(readFileSync("server/playbooks/dummy.json", "utf8"));
  playbook.raid = [{ name: "Probe", cls, role, ...(spec ? { spec } : {}) }];
  const slot = assignedSlots(playbook.raid, playbook).get(playbook.raid[0])!;
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 7, difficulty: "10n", start: "pull", playbook, controlled: slot, controlledClass: cls });
  const me = world.units.find((u) => u.ai.controlled)!;
  const dummy = world.units[0]!;
  me.pos = { x: dummy.pos.x + (role === "melee" ? 2 : 20), y: dummy.pos.y };
  me.facing = Math.PI;
  const bar = barOf(specKey(cls, role as never, spec));
  const press = (spell: number) => {
    const n = bar.spells.indexOf(spell) + 1;
    assert.ok(n > 0, `${spell} on the bar`);
    me.target = dummy.id;
    return applyInputs(world, me, bar, [{ kind: "action", n }], []);
  };
  const fresh = () => { me.power = me.maxPower!; const s = casterState(me)!; s.cooldowns = {}; s.gcd = {}; };
  return { world, systems, me, dummy, press, fresh };
}

test("the class masks: Shadow Weaving takes Mind Blast and Mind Flay's tick, not the channel or a shield; Blood Frenzy takes Rend, not Mortal Strike", () => {
  const affects = (talent: number, spell: number) => {
    const r = recordOf(talent)!;
    const e = r.effects.find((x) => x.aura === 109)!;
    return isAffected(spellInfo(spell), r.family, e.classMask);
  };
  assert.ok(affects(15332, MIND_BLAST) && affects(15332, MIND_FLAY_TICK));
  assert.ok(!affects(15332, MIND_FLAY) && !affects(15332, POWER_WORD_SHIELD));
  assert.ok(affects(29859, REND) && affects(29859, 12721), "Rend and Deep Wounds' 12721");
  assert.ok(!affects(29859, MORTAL_STRIKE));
});

test("Shadow Weaving: Mind Blast gives the priest one stack (100 %), each Mind Flay tick one more, up to five", () => {
  const { world, systems, me, press, fresh } = lab("priest", "ranged");
  const stacks = () => me.auras.find((a) => a.spell === SHADOW_WEAVING && a.source === me.id)?.stacks ?? 0;
  fresh();
  press(MIND_BLAST);
  run(world, 2500, systems);
  assert.equal(stacks(), 1, "one stack from Mind Blast's hit");
  fresh();
  press(MIND_FLAY);
  run(world, 3500, systems);
  assert.equal(stacks(), 4, "three Mind Flay ticks (58381) add one each; the channel's own hit (48156) is outside the mask");
  fresh();
  press(MIND_FLAY);
  run(world, 3500, systems);
  assert.equal(stacks(), 5, "at most StackAmount 5");
});

test("Blood Frenzy: Rend puts 30070 on the target, its endless duration set to Rend's (S l.3392–3405); Mortal Strike puts none", () => {
  const { world, systems, me, dummy, press, fresh } = lab("warrior", "melee", "arms");
  assert.equal(spellInfo(BLOOD_FRENZY).cast.duration, -1);
  fresh();
  press(MORTAL_STRIKE);
  run(world, 1600, systems);
  assert.ok(!dummy.auras.some((a) => a.spell === BLOOD_FRENZY), "Mortal Strike is outside the mask");
  fresh();
  press(REND);
  run(world, 100, systems);
  const rend = dummy.auras.find((a) => a.spell === REND && a.source === me.id);
  const frenzy = dummy.auras.find((a) => a.spell === BLOOD_FRENZY && a.source === me.id);
  assert.ok(rend && frenzy, "Rend and Blood Frenzy on the dummy");
  assert.equal(frenzy!.until, rend!.until, "Blood Frenzy ends with Rend");
  run(world, rend!.until - world.time + 100, systems);
  assert.ok(!dummy.auras.some((a) => a.spell === BLOOD_FRENZY), "gone with Rend");
});

test("the chance is roll_chance_i (chance > irand(0, 99), the caster's stream): Frostbite's 10 % fires at a draw of 0.0999 and not at 0.1", () => {
  for (const [draw, fires] of [[0.0999, true], [0.1, false]] as const) {
    const { world, systems, me, dummy } = lab("mage", "ranged", "arcane");
    // Every draw of the triggered Frostbolt's cast and hit the same value: the hit roll and the others pass, the 109 roll decides.
    me.rng = { s: 1, script: Array(200).fill(draw) };
    castTriggered(world, me, dummy, FROSTBOLT, world.time);
    run(world, 2000, systems);
    delete me.rng!.script;
    assert.ok(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === FROSTBOLT));
    assert.equal(world.events.some((e) => e.e === "spell" && e.unit === me.id && e.spell === FROSTBITE), fires, `draw ${draw}`);
  }
});
