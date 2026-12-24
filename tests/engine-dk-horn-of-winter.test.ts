// tests/engine-dk-horn-of-winter.test.ts
// Horn of Winter 57623 on the Frost DK's runner (17 Dec 2026) by the provision route (Fable's decision on S12a1 Task 10, 6 Dec 2026, route
// (B); spec S12 Q5): Kalexand's cast is the runner's (its GCD, category 1253's 20 s, +10 runic power from RuneCost's power gain) and its buff
// is the raid's cast lists (raidBuffs.ts castProvisionFrom: the raid within 30 yd + combat reach, 2 min or 3 min with the glyph from his
// cast). Valdris's fixed share yields to it, so the default raid has one 57623 source; a raid without a Frost DK keeps Valdris's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { kill } from "../src/engine/combat.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { auraDurations } from "../src/engine/spells/auras.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit, World } from "../src/engine/types.ts";

const HORN = 57623;

/** The default raid at Saurfang 10N with the bots' rotations (Kalexand's frost-dk.json among them). */
function raid(opts: { raid?: Playbook["raid"] } = {}) {
  const playbook = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  if (opts.raid) playbook.raid = opts.raid;
  // Without Rebirth (the playbook's since 24 Dec 2026): a raised Kalexand would cast it anew.
  playbook.rules = (playbook.rules ?? []).filter((r) => r.id !== "rebirth");
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook });
  return { world, systems, unit: (name: string) => inWorld(world).find((u) => u.name === name) };
}

const hornsOf = (world: World, u: Unit) => (world.run!.buffs!.cast[u.id] ?? []).filter((r) => r.spell === HORN);
const players = (world: World) => inWorld(world).filter((u) => u.kind === "player");

test("the default raid has exactly one 57623 source: Kalexand's provision cast, not fixed; Valdris's fixed share yields", () => {
  const { world, unit } = raid();
  const kal = unit("Kalexand")!, valdris = unit("Valdris")!;
  assert.ok(casterState(kal), "Kalexand is a runner");
  const horns = world.run!.buffs!.provisions.filter((p) => p.spell === HORN);
  assert.equal(horns.length, 1, `57623 provisions: ${horns.map((p) => p.owner).join(", ")}`);
  assert.equal(horns[0]!.owner, kal.id);
  assert.equal(horns[0]!.fixed, false);
  assert.equal(horns[0]!.byCast, true);
  assert.ok(valdris, "Valdris in the raid");
  // Up at the pull from Kalexand's cast before it, for its duration from the build; every member holds it from him alone.
  const until = world.time + auraDurations(kal, spellInfo(HORN)).max;
  for (const u of players(world)) {
    const mine = hornsOf(world, u);
    assert.equal(mine.length, 1, `${u.name}: ${mine.length}`);
    assert.equal(mine[0]!.from, kal.id);
    assert.equal(mine[0]!.until, until);
    const received = (u.received ?? []).filter((r) => r.spell === HORN);
    assert.equal(received.length, 1, `${u.name} receives one 57623`);
    assert.ok(u.sheet!.auras.includes(HORN));
  }
});

test("his cast: GCD, 20 s cooldown, +10 runic power; the raid within 30 yd renewed from the cast, a member beyond keeps the older one", () => {
  const { world, systems, unit } = raid();
  const kal = unit("Kalexand")!;
  const far = players(world).find((u) => u !== kal && u.name !== "Valdris")!;
  const before = hornsOf(world, far)[0]!.until;
  const from = world.events.length;
  // His first cast (the rotation's filler or ours), with the member moved beyond 30 yd just before each step.
  requestCast(kal, { spell: HORN, target: kal.id }, world.time + 10, { first: true });
  let cast: (typeof world.events)[number] | undefined, power = 0;
  for (let t = 0; t < 60000 && !cast; t += world.step) {
    far.pos = { x: kal.pos.x + 60, y: kal.pos.y };
    power = kal.power ?? 0;
    run(world, world.step, systems);
    cast = world.events.slice(from).find((e) => e.e === "spell" && e.unit === kal.id && e.spell === HORN);
  }
  assert.ok(cast && cast.e === "spell", "the cast");
  const state = casterState(kal)!;
  assert.equal(kal.power, Math.min(power + 100, kal.maxPower!), `runic power ${power} → ${kal.power}: +10 (100 in tenths)`);
  assert.ok(world.events.slice(from).some((e) => e.e === "powerUpdate" && e.unit === kal.id && e.t === cast!.t), "the runic power gain at the cast");
  // The cast's own time (inside the step whose end stamps its event): category 1253's 20 s from it.
  const at = state.cooldowns[HORN]! - 20000;
  assert.ok(at > cast.t - world.step && at <= cast.t, `category 1253's 20 s from the cast (${at}, event ${cast.t})`);
  assert.ok((state.gcd[133] ?? 0) > at, "the GCD");
  const until = at + auraDurations(kal, spellInfo(HORN)).max;
  assert.equal(hornsOf(world, kal)[0]!.until, until, "his own renewed");
  assert.equal(hornsOf(world, far)[0]!.until, before, "beyond 30 yd: the older one");
  assert.equal(kal.auras.find((a) => a.spell === HORN), undefined, "no held aura beside the received buff");
});

test("his death: the buffs run out at their own time, nothing renews them", () => {
  const { world, systems, unit } = raid();
  const kal = unit("Kalexand")!, valdris = unit("Valdris")!;
  const until = hornsOf(world, valdris)[0]!.until!;
  kill(world, kal);
  run(world, 1000, systems);
  assert.equal(hornsOf(world, valdris)[0]!.until, until);
  run(world, until - world.time + 600, systems);
  assert.equal(hornsOf(world, valdris).length, 0, "run out");
  assert.ok(!(valdris.received ?? []).some((r) => r.spell === HORN));
});

test("a raid without a Frost DK keeps Valdris's fixed share, the one source", () => {
  const { world, unit } = raid({ raid: [{ name: "Valdris", cls: "deathknight", role: "tank" }, { name: "Almaamanar", cls: "mage", role: "ranged" }] });
  const valdris = unit("Valdris")!;
  const horns = world.run!.buffs!.provisions.filter((p) => p.spell === HORN);
  assert.equal(horns.length, 1);
  assert.equal(horns[0]!.owner, valdris.id);
  assert.equal(horns[0]!.fixed, true);
  for (const u of players(world)) assert.equal(hornsOf(world, u)[0]?.until, undefined, `${u.name}: up while he lives`);
});
