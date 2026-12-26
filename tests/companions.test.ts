// The players' pets, guardians and totems in the recording and the views (engine/companions.ts, training/companions.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import { simulate } from "../src/engine/recording.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import { PETS } from "../src/engine/pet.ts";
import { HUNTER_WOLF } from "../src/engine/companions.ts";
import { petDataOf } from "../src/engine/spells/data.ts";
import { companionDef, TOTEMS, wearsOwner } from "../src/training/companions.ts";
import { unitsAt } from "../src/tactics/frameUnits.ts";
import { CLASS_RACES } from "../src/training/Looks.ts";

const shaman = { name: "Naraya", cls: "shaman" };
const CREATURE_TYPE_TOTEM = 11;

test("every creature a player can call has a look", () => {
  for (const def of Object.values(PETS)) assert.ok(companionDef(petDataOf(def.data).entry ?? HUNTER_WOLF, 1, shaman)?.display);
  for (const entry of Object.keys(data.summonCreatures).map(Number)) assert.ok(wearsOwner(entry) || companionDef(entry, 1, shaman)?.display, `creature ${entry}`);
});

test("a totem's model is its element's, of the shaman's race", () => {
  const totems = Object.entries(data.summonCreatures).filter(([, c]) => c.type === CREATURE_TYPE_TOTEM).map(([entry]) => Number(entry));
  assert.deepEqual(Object.keys(TOTEMS).map(Number).sort((a, b) => a - b), totems.sort((a, b) => a - b));
  assert.deepEqual(CLASS_RACES.shaman, [11]);
  // Totem of Wrath, Strength of Earth, Mana Spring, Wrath of Air: a draenei's (player_totem_model, race 11).
  assert.deepEqual([30654, 31129, 31190, 15447].map((entry) => companionDef(entry, 1, shaman)!.display), [19074, 19073, 19075, 19071]);
});

test("a recording keeps the players' creatures apart from the fight's units, and the 3D view draws them", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8")) as Playbook;
  const r = simulate({ playbook, seed: 7, start: "pull", difficulty: "10n", profile: "rising-gods", seconds: 25, consumables: true });
  const kinds = new Set<string>();
  for (const f of r.frames) {
    assert.ok(f.units.every((u) => u.kind !== "pet" && u.kind !== "totem"));
    for (const c of f.companions ?? []) {
      kinds.add(c.name);
      assert.equal(f.units.find((u) => u.id === c.owner)?.kind, "player");
      // An element's slot as its spell's SummonProperties name it.
      if (c.kind === "totem") assert.ok(TOTEMS[c.entry]! >= 1 && TOTEMS[c.entry]! <= 4);
    }
  }
  for (const name of ["Wolf", "Army of the Dead Ghoul", "Totem of Wrath IV", "Mirror Image", "Treant"]) assert.ok(kinds.has(name), name);
  const last = r.frames.find((f) => f.companions?.some((c) => c.name === "Mirror Image"))!;
  const image = unitsAt(r, last.t).find((u) => u.name === "Mirror Image")!;
  assert.deepEqual([image.wears?.cls, image.companion, image.shown], ["mage", undefined, true]);
});
