// S5a1 Task 3: the class spells a premade knows (PB PlayerbotFactory::InitAvailableSpells l.3549–3597; Trainer.cpp TR l.140–221).
import { test } from "node:test";
import assert from "node:assert/strict";
import data from "../src/generated/characters.json" with { type: "json" };

const specs = (data as unknown as { specs: Record<string, { known: number[] }> }).specs;

test("each spec knows its class trainers' spells at level 80, highest rank of each chain", () => {
  assert.ok(specs["priest:healer"]!.known.includes(48162), "Prayer of Fortitude rank 4");
  assert.ok(!specs["priest:healer"]!.known.includes(25392), "not its lower rank");
  assert.ok(specs["mage:ranged"]!.known.includes(43002), "Arcane Brilliance");
  assert.ok(specs["druid:healer"]!.known.includes(48470), "Gift of the Wild");
  assert.ok(specs["deathknight:tank"]!.known.includes(57623), "Horn of Winter rank 2");
  assert.ok(specs["paladin:tank"]!.known.includes(48942), "Devotion Aura rank 10");
});

test("a trainer spell that needs a talent (ReqAbility) is known only with it: Greater Blessing of Sanctuary needs Blessing of Sanctuary 20911", () => {
  assert.ok(specs["paladin:tank"]!.known.includes(25899));
  assert.ok(!specs["paladin:healer"]!.known.includes(25899), "the holy premade has no 20911");
});

test("IsSpellFitByClassAndRace (Player.cpp l.12660–12687): an Alliance shaman knows Heroism, never Bloodlust; a mage no Horde portal", () => {
  for (const key of ["shaman:healer", "shaman:melee", "shaman:ranged"]) {
    assert.ok(specs[key]!.known.includes(32182), `${key} Heroism`);
    assert.ok(!specs[key]!.known.includes(2825), `${key} no Bloodlust`);
  }
  assert.ok(!specs["mage:ranged"]!.known.includes(11417), "Portal: Orgrimmar");
});
