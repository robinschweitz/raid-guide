// The heroic modes' gear (training/Gear.ts GearTier "264"; the owner, 22 Dec 2026 for 25H, 24 Dec 2026 for 10H): each premade's items in their versions at item
// level 264, in those modes only, for every spec.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import data from "../src/generated/characters.json" with { type: "json" };
import levels from "../src/generated/item-levels.json" with { type: "json" };
import versions from "../src/training/gear264.json" with { type: "json" };
import { GEAR, gearTierOf, visibleGear, wornGear } from "../src/training/Gear.ts";
import { startSlot } from "../src/training/startCharacters.ts";
import { raidOf, sizedBook, withStandIn } from "../src/engine/raid.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { SPECS } from "../src/engine/character/specs.ts";
import { step } from "../src/engine/world.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Role, World } from "../src/engine/types.ts";

const ITEMS = (data as unknown as { items: Record<string, { name: string; itemset: number; inventoryType: number; cls: number; subclass: number }> }).items;
const LEVEL = levels as Record<string, { level: number }>;
const saurfang = (): Playbook => JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8"));
const build = (difficulty: World["difficulty"], playbook = saurfang(), controlled = {}) =>
  buildScenario({ profile: "rising-gods", consumables: true, seed: 1, start: "pull", difficulty, playbook, ...controlled });

test("each version is the same item: its slot, type and item set, at a higher item level up to 264", () => {
  for (const [from, to] of Object.entries(versions)) {
    const a = ITEMS[from]!, b = ITEMS[to]!, what = `${from} ${a.name} → ${to} ${b.name}`;
    assert.deepEqual([b.inventoryType, b.cls, b.subclass, b.itemset], [a.inventoryType, a.cls, a.subclass, a.itemset], what);
    assert.ok(LEVEL[to]!.level > LEVEL[from]!.level && LEVEL[to]!.level <= 264, `${what}: ${LEVEL[to]!.level}`);
  }
});

test("no spec keeps a visible 251 item; its slots stay its slots", () => {
  for (const key of Object.keys(GEAR)) {
    assert.deepEqual(Object.keys(wornGear(key, "264")), Object.keys(wornGear(key)), key);
    // Val'anyr (245, one version) is the Holy Priest's.
    for (const entry of Object.values(visibleGear(key, "264"))) assert.ok(LEVEL[entry]!.level >= 264 || entry === 46017, `${key}: ${entry} ${ITEMS[entry]!.name}`);
  }
});

test("only the heroic modes wear it", () => {
  assert.deepEqual((["10n", "10h", "25n", "25h"] as const).map(gearTierOf), [undefined, "264", undefined, "264"]);
  for (const [difficulty, tier] of [["10n", undefined], ["10h", "264"], ["25n", undefined], ["25h", "264"]] as const) {
    const players = build(difficulty).world.units.filter((u) => u.kind === "player");
    assert.equal(players.length, difficulty.startsWith("25") ? 25 : 10);
    assert.ok(players.every((p) => p.sheet!.input.gear === tier), difficulty);
  }
});

test("every spec a player can choose starts a 25-player heroic fight in it", () => {
  for (const key of Object.keys(GEAR)) {
    const [cls, role, spec] = key.split(":") as [string, Role, string | undefined];
    const name = SPECS[key]!.spec;
    const book = saurfang(), stand = startSlot(book, false, cls, role, name, 25);
    assert.ok(stand, key);
    const playbook = stand.replaced ? { ...book, raid25: [...withStandIn(raidOf(sizedBook(book, 25), { tank: true }, 25), cls, role, spec)] } : book;
    const { world, systems } = build("25h", playbook as Playbook, { controlled: stand.slot, controlledClass: cls, controlledSpec: name });
    const me = world.units.find((u) => u.ai.controlled)!;
    assert.equal(me.cls, cls);
    assert.equal(me.sheet!.input.gear, "264", key);
    for (let i = 0; i < 20; i++) step(world, systems);
  }
});
