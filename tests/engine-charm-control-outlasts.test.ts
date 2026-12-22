// Charmed runners (Fable, 7 Dec 2026, Q3c): a bot's crowd control on a charmed player does not end because the charm ends. It runs out its
// own time and stays curable: a healer's HasAuraToDispel (PlayerbotAI.cpp l.4506) asks its positivity, read from Spell.dbc's fields
// (healTarget.ts positiveOn, the module casts' export). Before, Deathwhisper 10H seed 7 threw "Khaonan's module aura 12826 from a friend:
// its positivity is not built" in that ask.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { run, inWorld } from "../src/engine/world.ts";
import { addAura, removeAura } from "../src/engine/combat.ts";
import { applyDominateMind, DEATHWHISPER } from "../src/engine/bosses/deathwhisper/script.ts";
import { cureTarget } from "../src/engine/healTarget.ts";
import { dispellableList, dispelMaskOf } from "../src/engine/spells/dispel.ts";
import { isPositiveSpell } from "../src/engine/spells/procs.ts";
import { moduleCastOf, spellInfo, recordOf } from "../src/engine/spells/data.ts";
import { CROWD_CONTROL_CASTS } from "../src/engine/bosses/casts.ts";
import type { Playbook } from "../src/engine/playbook.ts";

const book = JSON.parse(readFileSync("server/playbooks/deathwhisper.json", "utf8")) as Playbook;
const POLYMORPH = 12826, DISPEL_MAGIC = 1, DISPEL_MAGIC_SPELL = 988;

test("every bot crowd control is negative by its Spell.dbc fields (all at TARGET_UNIT_TARGET_ENEMY)", () => {
  for (const id of CROWD_CONTROL_CASTS) assert.equal(isPositiveSpell({ id, ...moduleCastOf(id) }), false, String(id));
});

test("Glyph of Totem of Wrath 63280 is positive: read as a silenced shaman's glyph casts 63283 (22 Dec 2026, an error before)", () => {
  assert.equal(isPositiveSpell({ id: 63280, ...recordOf(63280)! }), true);
});

test("a Polymorph on a charmed player outlasts the charm, and the priest's cure pick holds it after", () => {
  const { world, systems } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10h", casters: true });
  run(world, 5000, systems);
  const her = inWorld(world).find((u) => u.kind === "boss")!;
  const unit = (name: string) => inWorld(world).find((u) => u.name === name)!;
  const victim = unit("Khaonan"), mage = unit("Almaamanar"), priest = unit("Stalorent");
  applyDominateMind(world, her, victim);
  addAura(world, victim, POLYMORPH, 10_000, mage);
  const until = victim.auras.find((a) => a.spell === POLYMORPH)!.until;
  removeAura(world, victim, DEATHWHISPER.spells.dominateMind);
  assert.ok(victim.auras.some((a) => a.spell === POLYMORPH && a.until === until), "the control keeps its own time");
  assert.equal(cureTarget(world, priest, DISPEL_MAGIC)?.name, "Khaonan", "a negative magic aura on a friend: the cure pick");
  // GetDispellableAuraList (U l.5682–5742): a friend's Dispel Magic takes negative magic, so the Polymorph is on the list.
  const list = dispellableList(priest, victim, dispelMaskOf(DISPEL_MAGIC), spellInfo(DISPEL_MAGIC_SPELL)).map((e) => e.aura.spell);
  assert.ok(list.includes(POLYMORPH), `dispellable: ${list.join(", ")}`);
});
