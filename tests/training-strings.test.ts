import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGlobalStrings } from "../src/training/GlobalStrings.ts";

test("GlobalStrings.lua's assignments, with Lua's escapes", () => {
  const strings = parseGlobalStrings('RAID_DIFFICULTY3 = "10 Spieler (Heroisch)";\nABANDON = "Abandon \\"%s\\"?";\nTWO = "a\\nb";\nYELL = "%s schreit:\\32";\n-- comment\nlocal x = 1\n');
  assert.equal(strings.get("RAID_DIFFICULTY3"), "10 Spieler (Heroisch)");
  assert.equal(strings.get("ABANDON"), 'Abandon "%s"?');
  assert.equal(strings.get("TWO"), "a\nb");
  assert.equal(strings.get("YELL"), "%s schreit: ");
  assert.equal(strings.size, 4);
});
