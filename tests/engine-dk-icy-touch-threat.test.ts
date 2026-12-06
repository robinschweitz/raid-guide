// S2c1 Task 12 [Fable, 24 Nov 2026]: Icy Touch's threat is its damage × 7 × Frost Presence's threat modifier, as the engine
// computes it (threatOf, TM l.716–768): 61261's ADD_PCT_MODIFIER of SPELLMOD_THREAT +600 on Icy Touch (ApplySpellMod P l.10088–10093:
// 1 + 600 / 100), then Frost Presence 48263's MOD_THREAT +45 for every school (its effect 1, misc 127). Beside it, the cast's own
// threat (HandleThreatSpells S l.5801–5842, spells/threat.ts): Icy Touch's SpellLevel 78, unmodified; Frost Fever 55095 (level 0)
// adds none.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { applyModF, auraProductF, AURA, OP, addPct } from "../src/engine/spells/mods.ts";
import { initialThreat } from "../src/engine/spells/threat.ts";
import { castSequence, dkLab } from "./dk-helpers.ts";

const f = Math.fround;
const ICY_TOUCH = 49909;

test("Icy Touch's threat: damage × 7 × 57340's 1.43 and Frost Presence's 1.45 (61261 SPELLMOD_THREAT +600 %, 57340 +43 %, 48263 MOD_THREAT +45 %)", () => {
  const it = spellInfo(ICY_TOUCH);
  for (let seed = 1; seed <= 40; seed++) {
    const { world, dk, dummy, systems } = dkLab(castSequence([ICY_TOUCH]), { seed, enable: true });
    // The training dummy keeps its health and so takes no damage threat (npcs_special.cpp l.319–321): here it is a creature that does.
    delete dummy.keepsHealth;
    const before = dummy.threat[dk.id] ?? 0;
    run(world, 600, systems);
    const hit = eventsOf(world.events, "damage").find((e) => e.spell === ICY_TOUCH);
    if (!hit) continue;
    // No Frost Fever tick yet (its first comes 3 s on) and no swing (the lab does not attack): the threat is Icy Touch's alone.
    assert.equal(eventsOf(world.events, "damage").filter((e) => e.source === dk.id).length, 1);
    assert.equal(applyModF(dk, it, OP.THREAT, 1), 7, "61261's +600 % on Icy Touch");
    const presence = auraProductF(dk, AURA.MOD_THREAT, (e) => (e.misc & it.school) !== 0);
    // 57340 "Tank Class Passive Threat", Frost Presence's spell_linked_spell aura link, comes first (U l.4602; tests/engine-linked-auras).
    assert.equal(presence, addPct(addPct(1, 43), 45), "57340's +43 % then Frost Presence's +45 %, the only ones on the sheet");
    assert.deepEqual([initialThreat(dk, it), initialThreat(dk, spellInfo(55095))], [78, 0]);
    assert.equal((dummy.threat[dk.id] ?? 0) - before, 78 + f(f(f(hit.amount) * 7) * presence));
    return;
  }
  assert.fail("40 seeds without an Icy Touch hit");
});
