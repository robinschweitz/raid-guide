// The client's text escapes in the boss's emotes (markup.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { textParts } from "../src/training/markup.ts";

test("colours and textures of a server text become parts, and nothing of the escapes is left", () => {
  assert.deepEqual(textParts("|TInterface\\Icons\\inv_misc_herb_evergreenmoss.blp:16|t%s casts |cFF00FF00Malleable Goo!|r"), [
    { icon: "Interface\\Icons\\inv_misc_herb_evergreenmoss", height: 16 },
    { text: "%s casts ", color: null },
    { text: "Malleable Goo!", color: "#00FF00" },
  ]);
  assert.deepEqual(textParts("a || b"), [{ text: "a ", color: null }, { text: "|", color: null }, { text: " b", color: null }]);
  assert.deepEqual(textParts("Good news, everyone!"), [{ text: "Good news, everyone!", color: null }]);
});
