// WMO buildings (src/world3d/Wmo.ts) against the installed client: Northshire Abbey, and the
// placement matrix checked against the bounding boxes MODF stores for every building on the tile.
import assert from "node:assert/strict";
import test from "node:test";
import { ClientArchives } from "../src/gateway/ClientArchives.ts";
import { adtPath, parseAdt, parseWdt, wdtPath } from "../src/world3d/Adt.ts";
import { transformPoint } from "../src/world3d/Matrix.ts";
import { fixVertexColors, groupPath, indoorLight, parseWmoGroup, parseWmoRoot, placementMatrix, WMO_GROUP } from "../src/world3d/Wmo.ts";
import { CLIENT_DIR, withClient } from "./support/glue.ts";

test("group file names", () => {
  assert.equal(groupPath("World/wmo/A/B.wmo", 3), "World/wmo/A/B_003.wmo");
});

test("Northshire Abbey: root, groups, and every placement's box reproduced", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const wdt = parseWdt(chain.read(wdtPath("Azeroth"))!);
  const adt = parseAdt(chain.read(adtPath("Azeroth", 32, 48))!, wdt.flags);
  const abbey = adt.wmos.find((wmo) => /nsabbey/i.test(wmo.model))!;
  const root = parseWmoRoot(chain.read(abbey.model)!);
  assert.ok(root.groupCount > 1);
  assert.ok(root.materials.length > 0 && root.materials.every((material) => material.texture === undefined || /\.blp$/i.test(material.texture)));
  const group = parseWmoGroup(chain.read(groupPath(abbey.model, 0))!);
  assert.ok(group.positions.length > 0 && group.indices.length > 0 && group.batches.length > 0);
  assert.equal(group.uvs.length / 2, group.positions.length / 3);
  assert.ok(group.batches.every((batch) => batch.start + batch.count <= group.indices.length));

  for (const placement of adt.wmos) {
    const model = parseWmoRoot(chain.read(placement.model)!);
    const matrix = placementMatrix(placement.position, placement.rotation, 1);
    const [ax, ay, az, bx, by, bz] = model.bounds;
    const corners = [[ax, ay, az], [ax, ay, bz], [ax, by, az], [ax, by, bz], [bx, ay, az], [bx, ay, bz], [bx, by, az], [bx, by, bz]].map((corner) => transformPoint(matrix, corner));
    const min = [0, 1, 2].map((axis) => Math.min(...corners.map((corner) => corner[axis]!)));
    const max = [0, 1, 2].map((axis) => Math.max(...corners.map((corner) => corner[axis]!)));
    const stored = placement.bounds!;
    const off = Math.max(...[0, 1, 2].map((axis) => Math.max(Math.abs(min[axis]! - stored[axis]!), Math.abs(max[axis]! - stored[axis + 3]!))));
    assert.ok(off < 0.5, `${placement.model}: box off by ${off.toFixed(2)} yd`);
  }
});

test("indoors a figure's directional light is the floor's colour raised to 0xa8, its ambient the colour lowered to 0x60 (Wow.exe 0x7c1ad0)", () => {
  const of = (rgb: readonly number[]) => rgb.map((v) => Math.round(v * 255));
  const dark = indoorLight([20, 40, 60]);
  assert.deepEqual([of(dark.direct), of(dark.ambient)], [[56, 112, 168], [20, 40, 60]]);
  const bright = indoorLight([255, 128, 0]);
  assert.deepEqual([of(bright.direct), of(bright.ambient)], [[255, 128, 0], [96, 48, 0]]);
  assert.deepEqual(of(indoorLight([0, 0, 0]).direct), [0, 0, 0], "a black floor stays black");
  assert.deepEqual(of(indoorLight([20, 40, 60], 0x70).direct), [37, 75, 112], "furniture");
});

test("Icecrown Citadel's middle: its ambient colour, its furniture in one set, each piece in a group", withClient, async () => {
  const chain = await ClientArchives.open(CLIENT_DIR, "deDE");
  const path = "WORLD\\WMO\\DUNGEON\\ICECROWNRAID\\ICECROWNRAID_MIDDLE_SECTION.WMO";
  const root = parseWmoRoot(chain.read(path)!);
  assert.deepEqual([root.ambient, root.flags & 0x2, root.doodads.length, root.doodadSets.length], [[0x1e, 0x24, 0x3c], 2, 422, 1]);
  const set = root.doodadSets[0]!, placed = root.doodads.slice(set.start, set.start + set.count);
  assert.ok(placed.every((doodad) => /\.(mdx|m2)$/i.test(doodad.model) && doodad.scale > 0 && Math.abs(Math.hypot(...doodad.rotation) - 1) < 0.01));
  const groups = Array.from({ length: root.groupCount }, (_, i) => parseWmoGroup(chain.read(groupPath(path, i))!));
  const standing = new Set(groups.flatMap((group) => [...group.doodads]));
  const homeless = placed.filter((_, i) => !standing.has(set.start + i)).length;
  assert.equal(homeless, 0, "every piece belongs to a group");
  assert.ok(groups.some((group) => (group.flags & (WMO_GROUP.exterior | WMO_GROUP.exteriorLit)) === 0 && fixVertexColors(group)), "rooms lit from indoors");
});
