// A fear on a pet or guardian (21 Dec 2026): a mind-controlled priest's Psychic Scream at the Army of the Dead's ghouls. Unit::SetControlled
// (U l.13984–14100) makes no difference by the unit's AI: the attack stops, MoveFleeing goes into MOTION_SLOT_CONTROLLED over the ghoul's
// chase (MOTION_SLOT_ACTIVE), its swing is lost while fleeing (U l.2776–2779), and at the fear's end the chase under it goes on
// (SetFeared(false), U l.14234–14247; movement.ts startFleeing, cast.ts fearHeld).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { castTriggered } from "../src/engine/spells/cast.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { dist } from "../src/engine/geometry.ts";
import type { Unit } from "../src/engine/types.ts";

const PSYCHIC_SCREAM = 10890;

test("a feared ghoul flees from the priest, swings nothing, and chases its target again when the fear ends", () => withCharms(() => {
  const c = charmedCaster("Khaonan", "Almaamanar", 3, { quiet: true });
  const ghoul = c.world.present.map((id) => c.world.units[id]!).find((u) => u.kind === "pet" && u.alive && u.move.kind === "chase");
  assert.ok(ghoul, "a ghoul of the Army of the Dead chasing its target");
  const chased = ghoul.move.kind === "chase" ? ghoul.move.target : -1;
  const priest = c.unit("Stalorent");
  applyDominateMind(c.world, c.boss, priest);
  priest.pos = { x: ghoul.pos.x + 2, y: ghoul.pos.y };
  if (ghoul.z !== undefined) priest.z = ghoul.z;
  // A resisted scream (the ghoul's spell miss chance) is tried again: the events show why.
  const tries: string[] = [];
  for (let i = 0; i < 10 && !ghoul.auras.some((a) => a.spell === PSYCHIC_SCREAM); i++) {
    const at = c.world.events.length;
    castTriggered(c.world, priest, priest, PSYCHIC_SCREAM, c.world.time);
    tries.push(JSON.stringify(c.world.events.slice(at).filter((e) => "unit" in e && e.unit === ghoul.id).map((e) => e.e + ("outcome" in e ? ":" + e.outcome : ""))));
  }
  const fear = ghoul.auras.find((a) => a.spell === PSYCHIC_SCREAM);
  assert.ok(fear, `the ghoul is feared: ${tries.join(" ")}`);
  assert.equal(ghoul.move.kind, "flee");
  assert.equal(ghoul.move.kind === "flee" && ghoul.move.resume?.kind, "chase", "its chase under the fear");
  const start = dist(ghoul.pos, priest.pos), from = c.world.events.length;
  c.run(fear.until - c.world.time - 100);
  assert.ok(dist(ghoul.pos, priest.pos) > start + 3, `away from the priest: ${start} → ${dist(ghoul.pos, priest.pos)}`);
  const swings = (since: number) => [...eventsOf(c.world.events.slice(since), "damage"), ...eventsOf(c.world.events.slice(since), "miss")]
    .filter((e) => e.source === ghoul.id && (e.spell === 0 || e.spell === 6603)).length;
  assert.equal(swings(from), 0, "no swing while fleeing");
  c.run(200);
  assert.ok(!ghoul.auras.some((a) => a.spell === PSYCHIC_SCREAM), "the fear ran out");
  // Read anew: the assertions above narrowed the type to the flee.
  const move = ghoul.move as Unit["move"];
  assert.equal(move.kind === "chase" && move.target, chased, "it chases the same target");
  const after = c.world.events.length;
  c.run(6000);
  assert.ok(swings(after) > 0, "it swings again");
}));
