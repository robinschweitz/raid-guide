// The screen effect of Halion's Twilight Realm against the installed client's ScreenEffect.dbc and the spell's aura.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bossOf } from "../src/engine/bosses/index.ts";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { Dbc } from "../src/data/Dbc.ts";
import { fogNoise } from "../src/world3d/ScreenFog.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

test("the Twilight Realm's screen effect is ScreenEffect.dbc's 747", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const table = new Dbc((await chain.read("DBFilesClient\\ScreenEffect.dbc"))!, "ScreenEffect.dbc");
  const row = table.row(747)!;
  assert.equal(table.u32(row, 2), 3, "the type with the fog (Wow.exe 0x4f7020)");
  const screen = bossOf("halion").realms!.find((r) => r.id === "twilight")!.screen!;
  assert.deepEqual([screen.color, screen.fade, screen.grey, screen.light], [3, 4, 5, 7].map((field) => table.u32(row, field)));
});

test("the fog's noise lies round three quarters, as (n + 3) / 4 does", () => {
  const noise = fogNoise();
  const mean = noise.reduce((sum, each) => sum + each, 0) / noise.length;
  assert.ok(Math.abs(mean - 191) < 8, String(mean));
  assert.ok(new Set(noise).size > 40, "it varies");
});
