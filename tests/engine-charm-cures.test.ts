// Charmed runners Task 11b [Fable, 7 Dec 2026]: every debuff the charm AI's table spells land on a raid member (found by casting each
// table spell from its charmed runner, 7 Dec 2026), its positivity and dispel type checked, so that the healers' cure pick
// (healTarget.ts cureTarget, PlayerbotAI::HasAuraToDispel PB l.4475–4516) and their cure (Dispel Magic 988, Abolish Disease 552:
// Spell::EffectDispel SE l.2720–2815, dispel.ts) remove it instead of throwing. Magic: Ignite 12654 (from Fire Blast's crit), Cone of Cold
// 42931, Living Bomb 55360, Entangling Roots 53308, Moonfire 48463, Hammer of Justice 10308, Psychic Scream 10890, Holy Fire 48135, Shadow
// Word: Pain 48125. Disease: Frost Fever 55095 (Icy Touch). Not dispellable (Dispel 0): Cyclone 33786, Flamestrike's 42926 and
// Consecration's 48819 areas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { holds, withCharms, DOMINATE_MIND } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { cureTarget } from "../src/engine/healTarget.ts";
import { dispelOf } from "../src/engine/spells/dispel.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";

const MAGIC = 1, DISEASE = 3, DISPEL_MAGIC = 988, ABOLISH_DISEASE = 552;

/** [charmed runner, table spell, the debuff it lands, its victim, the dispel type]. */
const CASES: readonly [string, number, number, string, number][] = [
  ["Valdris", 49909, 55095, "Almaamanar", DISEASE],
  ["Almaamanar", 42873, 12654, "Khaonan", MAGIC],
  ["Almaamanar", 42931, 42931, "Khaonan", MAGIC],
  ["Almaamanar", 55360, 55360, "Khaonan", MAGIC],
  ["Khaonan", 53308, 53308, "Almaamanar", MAGIC],
  ["Khaonan", 48463, 48463, "Almaamanar", MAGIC],
  ["Durgur", 10308, 10308, "Almaamanar", MAGIC],
  ["Stalorent", 10890, 10890, "Almaamanar", MAGIC],
  ["Stalorent", 48135, 48135, "Almaamanar", MAGIC],
  ["Stalorent", 48125, 48125, "Almaamanar", MAGIC],
];

for (const [who, spell, debuff, victimName, type] of CASES) {
  test(`${recordOf(debuff)!.name} ${debuff} from a charmed ${who} on ${victimName}: negative, Dispel ${type}, picked by the priest's cure and removed by it`, () => withCharms(() => {
    const c = charmedCaster(who, victimName, 3, { quiet: true });
    const victim = c.victim;
    assert.equal(recordOf(debuff)!.dispel, type);
    assert.equal(isPositiveSpell(spellInfo(debuff)), false);
    // Facing him (Cone of Cold's cone is before the caster).
    c.me.facing = Math.atan2(victim.pos.y - c.me.pos.y, victim.pos.x - c.me.pos.x);
    // Fire Blast's Ignite needs a crit: up to ten casts.
    for (let k = 0; k < 10 && !holds(victim, debuff); k++) { c.state.cooldowns = {}; c.state.gcd = {}; c.cast(spell, victim, 2600); }
    const held = victim.auras.find((a) => a.spell === debuff && a.source === c.me.id);
    assert.ok(held, `${victim.name} holds ${debuff}`);
    assert.equal(dispelOf(held), type);
    // The curer: the priest Stalorent, uncharmed; when he is the charmed one, after his charm ends.
    const priest = c.unit("Stalorent");
    if (priest === c.me) removeAuraEntry(c.world, priest, priest.auras.find((a) => a.spell === DOMINATE_MIND)!, "cancel", c.world.time);
    priest.pos = { x: victim.pos.x + 5, y: victim.pos.y };
    if (victim.z !== undefined) priest.z = victim.z;
    // The healers' cure pick finds a holder of it, him or another the area struck first in its order (Psychic Scream), with no throw at the
    // aura's positivity or dispel type.
    const picked = cureTarget(c.world, priest, type);
    assert.ok(picked?.auras.some((a) => a.spell === debuff && a.source === c.me.id), `the cure pick ${picked?.name} holds ${debuff}`);
    const state = casterState(priest)!;
    state.cooldowns = {}; state.gcd = {};
    if (state.casting) state.casting = null;
    requestCast(priest, { spell: type === DISEASE ? ABOLISH_DISEASE : DISPEL_MAGIC, target: victim.id }, c.world.time);
    c.run(type === DISEASE ? 3500 : 300);
    assert.ok(!victim.auras.some((a) => a.spell === debuff && a.source === c.me.id), `${debuff} dispelled`);
  }));
}

test("the charm AI's undispellable debuffs (Dispel 0): Cyclone 33786, Flamestrike 42926, Consecration 48819", () => {
  for (const id of [33786, 42926, 48819]) assert.equal(recordOf(id)!.dispel, 0, `${id}`);
});
