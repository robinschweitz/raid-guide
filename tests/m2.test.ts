// M2 models (src/world3d/M2.ts), static, against the installed client: Northshire's doodads.
import assert from "node:assert/strict";
import test from "node:test";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { adtPath, parseAdt, parseWdt, wdtPath } from "../src/world3d/Adt.ts";
import { combinerOf, m2Path, parseM2, skinPath } from "../src/world3d/M2.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

test("skin and model paths", () => {
  assert.equal(skinPath("a/Tree.m2"), "a/Tree00.skin");
  assert.equal(m2Path("a/Tree.MDX"), "a/Tree.m2");
});

test("Northshire's doodads parse: vertices, triangles in range, file textures", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const wdt = parseWdt(chain.read(wdtPath("Azeroth"))!);
  const adt = parseAdt(chain.read(adtPath("Azeroth", 32, 48))!, wdt.flags);
  const models = [...new Set(adt.doodads.map((doodad) => m2Path(doodad.model)))];
  let parsed = 0;
  for (const path of models) {
    const bytes = chain.read(path);
    const skin = chain.read(skinPath(path));
    assert.ok(bytes && skin, `${path} and its skin are in the client`);
    const model = parseM2(bytes, skin);
    const vertices = model.positions.length / 3;
    assert.ok(model.indices.every((index) => index < vertices), path);
    assert.ok(model.batches.every((batch) => batch.start + batch.count <= model.indices.length), path);
    assert.ok(model.batches.some((batch) => batch.texture === undefined || chain.read(batch.texture) !== undefined), path);
    parsed++;
  }
  assert.ok(parsed > 10, `${parsed} models`);
});

test("A batch's combiner as the client makes it (Wow.exe 0x836980, 0x836600)", () => {
  // Without combiner combos: an opaque batch Opaque, any other Mod; a second texture Opaque.
  assert.equal(combinerOf(0, [], 1), 0x00);
  assert.equal(combinerOf(4, [], 1), 0x10);
  assert.equal(combinerOf(2, [], 2), 0x110);
  // With them: the operations as they stand, an opaque batch's first always Opaque.
  assert.equal(combinerOf(4, [1, 4], 2), 0x114, "Mod_Mod2x");
  assert.equal(combinerOf(0, [1, 6], 2), 0x106, "Opaque_Mod2xNA");
  assert.equal(combinerOf(2, [3, 1], 2), 0x131, "Add_Mod");
  assert.equal(combinerOf(2, [5, 5], 1), 0x50, "Fade");
  // A pair without a shader of its own is Mod_Mod (0x836c90).
  assert.equal(combinerOf(2, [3, 4], 2), 0x111);
});

test("The lab lamp's dusty light is cut by its mask, a still second texture at the second coordinates", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const path = "WORLD\\EXPANSION02\\DOODADS\\ICECROWN\\LIGHTS\\ICECROWN_LABLAMP.m2";
  const model = parseM2(chain.read(path)!, chain.read(skinPath(path))!);
  const beam = model.batches.find((batch) => batch.second)!;
  assert.match(beam.texture!, /LIGHTRAY_DUSTY_02\.BLP$/i);
  assert.match(beam.second!.texture!, /LIGHTRAY_DUSTY_02_MASK\.BLP$/i);
  assert.deepEqual([beam.combiner, beam.coord, beam.wrap, beam.second!.coord, beam.second!.wrap], [0x114, 0, 3, 1, 0]);
  assert.ok(beam.uvTransform >= 0 && beam.second!.uvTransform === -1, "the dust moves, the mask stands");
  assert.ok(model.uvs2.some((v) => v !== 0));
});

test("A still light shaft keeps the opacity its batch is stored with", withClient, async () => {
  const { parseSkeleton } = await import("../src/world3d/M2Animation.ts");
  const { batchTint, parseM2Effects } = await import("../src/world3d/M2Effects.ts");
  const { parseWmoRoot } = await import("../src/world3d/Wmo.ts");
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const shaft = parseWmoRoot(chain.read("WORLD\\WMO\\DUNGEON\\ICECROWNRAID\\ICECROWNRAID.WMO")!).doodads.map((doodad) => m2Path(doodad.model)).find((model) => /LD_LIGHTSHAFT02/i.test(model))!;
  const bytes = chain.read(shaft)!, model = parseM2(bytes, chain.read(skinPath(shaft))!);
  const skeleton = parseSkeleton(bytes), effects = parseM2Effects(bytes, skeleton.sequences);
  const alphas = model.batches.map((batch) => batchTint(effects, batch.color, batch.transparency, 0, 0, skeleton.globalSequences)[3]!);
  assert.ok(alphas.length > 0 && alphas.every((alpha) => alpha > 0 && alpha < 0.2), String(alphas));
});
