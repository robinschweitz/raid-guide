// A creature that comes rises or fades in, one that goes fades out (world3d/appearing.ts), in the editor (tactics/comings.ts) and on the
// training page (training/Adapter.ts). And every cast a boss's script starts has its exported fields (engine/bosses/casts.ts).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fadeIn, fadeOut } from "../src/world3d/appearing.ts";
import { drawnAt } from "../src/tactics/comings.ts";
import { Adapter, guidOf } from "../src/training/Adapter.ts";
import { addUnit, despawn } from "../src/engine/world.ts";
import { isModuleCast } from "../src/engine/spells/data.ts";
import { BOSSES } from "../src/engine/bosses/index.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import type { Recording } from "../src/engine/recording.ts";

test("in evenly over a second, out over two along (3 - 2f) f^2", () => {
  assert.deepEqual([0, 250, 1000, 5000].map(fadeIn), [0, 0.25, 1, 1]);
  assert.deepEqual([0, 1000, 2000].map((ms) => fadeOut(ms)), [1, 0.5, 0]);
  assert.equal(fadeOut(500), (3 - 1.5) * 0.5625);
  assert.equal(fadeOut(0, 0.5), 0.5);
});

const unit = (id: number, kind: string, alive = true) => ({ id, kind, name: kind, slot: null, x: id, y: 0, facing: 0, hp: alive ? 1 : 0, maxHp: 1, alive, auras: [], auraEnds: [] });
const frame = (t: number, ...units: unknown[]) => ({ t, units, marks: [], orders: {}, stage: null, bossFrame: 0, focus: 1 });

test("the editor: a spike comes, dies and is gone at once, fading; a dead cultist lies until the engine removes him", () => {
  const r = {
    boss: "marrowgar", frames: [
      frame(0, unit(1, "boss")), frame(250, unit(1, "boss")), frame(500, unit(1, "boss"), unit(2, "spike")),
      ...[750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3250].map((t) => frame(t, unit(1, "boss"), unit(2, "spike", t < 1000))),
    ],
    events: [{ t: 0, e: "spawn", unit: 1, kind: "boss" }, { t: 300, e: "spawn", unit: 2, kind: "spike" }, { t: 900, e: "death", unit: 2 }],
  } as unknown as Recording;
  const spike = (t: number) => drawnAt(r, t).find((u) => u.id === 2);
  assert.equal(drawnAt(r, 600).find((u) => u.id === 1)!.age, undefined, "there from the start");
  assert.equal(spike(499), undefined);
  assert.equal(spike(700)!.age, 200);
  assert.equal(spike(700)!.goneFor, undefined);
  assert.equal(spike(1500)!.goneFor, 500);
  assert.equal(spike(3000), undefined, "two seconds later nothing is left");
  const cultist = { ...r, boss: "deathwhisper", events: r.events.map((e) => (e.e === "spawn" && e.unit === 2 ? { ...e, kind: "fanatic" } : e)) } as unknown as Recording;
  const dead = drawnAt(cultist, 3000).find((u) => u.id === 2)!;
  assert.deepEqual([dead.shown, dead.alive, dead.goneFor, dead.deadFor], [true, false, undefined, 2100]);
  assert.equal(drawnAt(cultist, 800).find((u) => u.id === 2)!.deadFor, undefined);
});

test("a cultist who becomes another creature (UpdateEntry) does not come anew", () => {
  const r = {
    boss: "deathwhisper", frames: Array.from({ length: 9 }, (_, i) => frame(i * 250, unit(1, "boss"), ...(i > 0 ? [unit(2, i < 6 ? "fanatic" : "reanimatedFanatic")] : []))),
    events: [{ t: 0, e: "spawn", unit: 1, kind: "boss" }, { t: 250, e: "spawn", unit: 2, kind: "fanatic" }, { t: 1500, e: "spawn", unit: 2, kind: "reanimatedFanatic" }],
  } as unknown as Recording;
  assert.deepEqual([1000, 1400, 1750].map((t) => drawnAt(r, t).find((u) => u.id === 2)!.age), [750, 1150, 1500]);
});

test("the training page: one that comes in the fight is new, one that leaves stays two seconds, fading", () => {
  const playbook = JSON.parse(readFileSync("server/playbooks/marrowgar.json", "utf8"));
  const { world } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", profile: "rising-gods", playbook } as never), adapter = new Adapter();
  adapter.sync(world, 1000);
  assert.ok([...adapter.objects()].every((o) => o.bornAt === undefined), "there from the start");
  world.time += 1000;
  const add = addUnit(world, { name: "Bone Spike", kind: "spike", pos: { x: -390, y: 2215 } });
  adapter.sync(world, 2000);
  const object = [...adapter.objects()].find((o) => o.guid === guidOf(add))!;
  assert.equal(object.bornAt, 2000);
  despawn(world, add);
  adapter.sync(world, 3000);
  assert.equal(object.leftAt, 3000);
  assert.equal(adapter.object(add.id), undefined);
  assert.ok([...adapter.objects()].includes(object));
  adapter.sync(world, 5000);
  assert.ok(![...adapter.objects()].includes(object));
});

test("every spell a boss's script starts to cast is exported (Dreamwalker's Rage 71189 was not: a won fight broke off)", () => {
  const missing: string[] = [];
  for (const boss of readdirSync("src/engine/bosses", { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
    const spells = BOSSES[boss]!.spells as Record<string, unknown>;
    for (const file of readdirSync(`src/engine/bosses/${boss}`).filter((f) => f.endsWith(".ts")))
      for (const [, name] of readFileSync(`src/engine/bosses/${boss}/${file}`, "utf8").matchAll(/startCast\(\s*world,\s*[^,]+,\s*S\.(\w+)/g)) {
        const at = spells[name!], ids = typeof at === "number" ? [at] : Object.values(at as Record<string, number>).filter((v) => typeof v === "number");
        for (const id of ids) if (!isModuleCast(id)) missing.push(`${boss} ${name} ${id}`);
      }
  }
  assert.deepEqual(missing, []);
});
