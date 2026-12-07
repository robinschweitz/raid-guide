// Charmed runners Task 11: diminishing returns of a player's control on a player [Fable, 7 Dec 2026]: the 10 s cap, the levels (1, ½, ¼,
// immune), the 15 s reset, separate groups (spells/diminishing.ts; SpellMgr.cpp l.107–401, Unit.cpp l.11418–11556, Spell.cpp l.3200–3324).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withCharms, holds } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { DR_GROUPS } from "../src/engine/spells/diminishing.ts";
import { recordOf, spellInfo } from "../src/engine/spells/data.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import type { Unit, World } from "./charm-helpers.ts";

const ROOTS = 53308, PSYCHIC_SCREAM = 10890, HAMMER_OF_JUSTICE = 10308;
const auraOf = (u: Unit, spell: number) => u.auras.find((a) => a.spell === spell);
/** One triggered hit (the hit's diminishing is the same for a cast; triggered keeps the test free of cast times and GCDs). */
function hit(world: World, me: Unit, victim: Unit, spell: number) {
  const from = world.events.length;
  castTriggered(world, me, victim, spell, world.time);
  return world.events.slice(from);
}

test("each exported group matches its record as GetDiminishingReturnsGroupForSpell reads it (SpellMgr.cpp l.107–292)", () => {
  const r = (id: number) => ({ ...recordOf(id)!, family: spellInfo(id).family, flags: spellInfo(id).familyFlags });
  assert.equal(r(HAMMER_OF_JUSTICE).family, 10); assert.equal(recordOf(HAMMER_OF_JUSTICE)!.mechanic, 12);
  assert.equal(DR_GROUPS[HAMMER_OF_JUSTICE]!.group, "controlledStun");
  assert.equal(r(PSYCHIC_SCREAM).family, 6); assert.equal(recordOf(PSYCHIC_SCREAM)!.mechanic, 5);
  assert.equal(DR_GROUPS[PSYCHIC_SCREAM]!.group, "fear");
  assert.equal(r(ROOTS).family, 7); assert.ok((r(ROOTS).flags[0]! & 0x200) !== 0);
  assert.equal(DR_GROUPS[ROOTS]!.group, "controlledRoot");
  assert.equal(r(33786).family, 7); assert.ok((r(33786).flags[1]! & 0x20) !== 0);
  assert.equal(DR_GROUPS[33786]!.group, "cyclone");
});

test("Entangling Roots' 27 s are capped at 10 s on a player, through a real cast (U l.11469–11478)", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Almaamanar", 20, { quiet: true });
  assert.equal(spellInfo(ROOTS).cast.duration, 27_000);
  c.cast(ROOTS, c.victim, 2000);
  const a = auraOf(c.victim, ROOTS)!;
  assert.ok(a, "rooted");
  assert.equal(a.max, 10_000);
  assert.equal(a.until - a.since!, 10_000);
  assert.deepEqual(c.victim.diminishing, { controlledRoot: { hitCount: 1, hitTime: a.since, stack: 1 } });
}));

test("three roots in a row last 10, 5 and 2.5 s; the fourth is immune (levels 1, 2, 3, immune: U l.11516–11530, S l.3286–3297)", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Almaamanar", 20, { quiet: true });
  for (const want of [10_000, 5_000, 2_500]) {
    hit(c.world, c.me, c.victim, ROOTS);
    assert.equal(auraOf(c.victim, ROOTS)!.max, want);
    c.run(100);
  }
  const fourth = hit(c.world, c.me, c.victim, ROOTS);
  assert.ok(eventsOf(fourth, "miss").some((e) => e.unit === c.victim.id && e.spell === ROOTS && e.outcome === "immune"));
  assert.ok(!holds(c.victim, ROOTS), "the refreshed aura is removed too (m_spellAura->Remove())");
  assert.equal(c.victim.diminishing!.controlledRoot!.stack, 0);
}));

test("the level starts again more than 15 s after the group's last aura went, not before (GetDiminishing U l.11430–11435)", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Almaamanar", 20, { quiet: true });
  hit(c.world, c.me, c.victim, ROOTS);
  removeAuraEntry(c.world, c.victim, auraOf(c.victim, ROOTS)!, "cancel");
  const gone = c.world.time;
  c.world.time = gone + 15_000;
  hit(c.world, c.me, c.victim, ROOTS);
  assert.equal(auraOf(c.victim, ROOTS)!.max, 5_000, "15 s exactly: level 2");
  removeAuraEntry(c.world, c.victim, auraOf(c.victim, ROOTS)!, "cancel");
  c.world.time += 15_001;
  hit(c.world, c.me, c.victim, ROOTS);
  assert.equal(auraOf(c.victim, ROOTS)!.max, 10_000, "past 15 s: level 1 again");
}));

test("a root and then a fear on one player: two groups, each at its first level", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Almaamanar", 3, { quiet: true });
  const priest = c.unit("Stalorent");
  applyDominateMind(c.world, c.boss, priest);
  priest.pos = { x: c.victim.pos.x + 2, y: c.victim.pos.y };
  hit(c.world, c.me, c.victim, ROOTS);
  hit(c.world, c.me, c.victim, ROOTS);
  assert.equal(auraOf(c.victim, ROOTS)!.max, 5_000);
  hit(c.world, priest, priest, PSYCHIC_SCREAM);
  assert.equal(auraOf(c.victim, PSYCHIC_SCREAM)!.max, 8_000, "the fear's own first level (8 s, under the cap)");
  assert.equal(c.victim.diminishing!.fear!.hitCount, 1);
  assert.equal(c.victim.diminishing!.controlledRoot!.hitCount, 2);
}));

test("Hammer of Justice: a second stun within the window lasts half (CONTROLLED_STUN, type ALL)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Almaamanar", 5, { quiet: true });
  hit(c.world, c.me, c.victim, HAMMER_OF_JUSTICE);
  const first = auraOf(c.victim, HAMMER_OF_JUSTICE)!.max!;
  hit(c.world, c.me, c.victim, HAMMER_OF_JUSTICE);
  assert.equal(auraOf(c.victim, HAMMER_OF_JUSTICE)!.max, Math.trunc(first * 0.5));
}));
