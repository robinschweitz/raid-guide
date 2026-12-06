// S12a2 Task 11: the full premade (every proc, his gems and enchants) on the runner against the dummy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { startAttack } from "../src/engine/spells/swing.ts";
import { castSequence } from "./dk-helpers.ts";
import { frostLab, frostSheet } from "./frost-helpers.ts";

const SEEN = { necrosis: 51460, bloodCaked: 50463, razorFrost: 50401, frostVulnerability: 51714, unholyStrength: 53365, bloodPresenceHeal: 50475 };

test("the full premade swings and strikes the dummy for 300 s: every S12a2 proc shows, nothing throws", () => {
  const lab = frostLab(castSequence([51271, 49909, 49921, 51425, 55268, 51425, 55268]), { seed: 7, enable: true, sheet: frostSheet(undefined, { enhancements: true }) });
  lab.dk.hp = Math.trunc(lab.dk.maxHp / 2);
  startAttack(lab.dk, lab.dummy.id, 0);
  run(lab.world, 300_000, lab.systems);
  const spells = new Set([...eventsOf(lab.world.events, "damage"), ...eventsOf(lab.world.events, "heal"), ...eventsOf(lab.world.events, "aura").filter((e) => e.on)].map((e) => e.spell));
  for (const [name, id] of Object.entries(SEEN)) assert.ok(spells.has(id), `${name} ${id}`);
});
