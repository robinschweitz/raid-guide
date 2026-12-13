import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { addUnit, run } from "../src/engine/world.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { damageDone } from "../src/engine/spells/damage.ts";
import { canCast, casterState, enableCaster, spellRunner, type Intent } from "../src/engine/spells/runner.ts";
import { expireAuras, kill } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { ground } from "../src/engine/bosses/saurfang/ground.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { castSequence, dkLab, dkSheet, secondDummy } from "./dk-helpers.ts";

const BLOOD_BOIL = 49941, DEATH_AND_DECAY = 49938, DND_DAMAGE = 52212, BLOOD_PLAGUE = 55078;

test("Blood Boil hits every enemy within 10 yd; a diseased one takes + 95 and the AP share × 1.5835 (U l.8636–8641)", () => {
  const { world, dk, dummy } = dkLab(() => null, { enable: true });
  dummy.auras.push({ spell: BLOOD_PLAGUE, until: 15_000, source: dk.id, since: 0, amounts: { 0: 100 } });
  const clean = secondDummy(world, { x: -6, y: 0 });
  const bb = spellInfo(BLOOD_BOIL);
  const diseased = damageDone(world, dk, dummy, bb, 0, 200, "direct"), plain = damageDone(world, dk, clean, bb, 0, 200, "direct");
  assert.ok(diseased > plain + 95, `${diseased} vs ${plain}`);
});

test("Blood Boil through the runner: one blood rune, 10 runic power from 65658 once, however many targets it hits", () => {
  const { world, dk, systems } = dkLab(castSequence([BLOOD_BOIL]), { enable: true });
  const other = secondDummy(world, { x: -6, y: 0 });
  run(world, 100, systems);
  const hits = eventsOf(world.events, "damage").filter((e) => e.spell === BLOOD_BOIL);
  const units = new Set([...hits, ...eventsOf(world.events, "miss").filter((e) => e.spell === BLOOD_BOIL)].map((e) => e.unit));
  assert.ok(units.has(other.id), "the second dummy is in the area");
  if (hits.length) assert.equal(dk.power, 100);
  assert.equal(eventsOf(world.events, "power").filter((e) => e.spell === 65658).length, hits.length ? 1 : 0);
  assert.equal(casterState(dk)!.runes!.runes[0]!.readyAt, 10_000);
});

test("Death and Decay: an area at the point, a tick at once and each second for 10 s on every enemy in it, through 52212", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([{ spell: DEATH_AND_DECAY, target: 1, dest: { x: 3, y: 0 } }]), { enable: true });
  const outside = secondDummy(world, { x: 30, y: 0 });
  run(world, 11_000, systems);
  assert.deepEqual(eventsOf(world.events, "spell").filter((e) => e.spell === DEATH_AND_DECAY).map((e) => [e.target, e.at]), [[null, { x: 3, y: 0 }]]);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE);
  // SPELL_ATTR5_EXTRA_INITIAL_PERIOD (49938 Ex5 0x200): the first tick at the aura's first update, one more in GetTotalTicks
  // (SAE l.662–685, l.7094–7108): 0, 1 000 … 10 000.
  assert.equal(ticks.filter((e) => e.unit === dummy.id).length, 11);
  assert.equal(ticks.filter((e) => e.unit === outside.id).length, 0);
  // The area's aura on the dummy, on at the cast and off at its end (SMSG_AURA_UPDATE of the application).
  const auras = eventsOf(world.events, "aura").filter((e) => e.spell === DEATH_AND_DECAY && e.unit === dummy.id).map((e) => e.on);
  assert.deepEqual(auras, [true, false]);
  assert.deepEqual(casterState(dk)!.areas, []);
});

test("Death and Decay: a unit that walks in is ticked after the next target-map update (every 500 ms)", () => {
  const { world, systems } = dkLab(castSequence([{ spell: DEATH_AND_DECAY, target: 1, dest: { x: 3, y: 0 } }]), { enable: true });
  const late = secondDummy(world, { x: 30, y: 0 });
  run(world, 2_200, systems);
  late.pos = { x: 4, y: 0 };
  run(world, 11_000, systems);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE && e.unit === late.id);
  // In from the map update at 2 500 ms: the ticks at 3 000 … 10 000.
  assert.equal(ticks.length, 8);
});

test("Death and Decay outlives its caster (setDeathState removes no dynamic object); a dying target leaves it at once", () => {
  const { world, dk, dummy, systems } = dkLab(castSequence([{ spell: DEATH_AND_DECAY, target: 1, dest: { x: 3, y: 0 } }]), { enable: true });
  const doomed = secondDummy(world, { x: 4, y: 0 });
  run(world, 1_500, systems);
  kill(world, doomed);
  kill(world, dk);
  run(world, 11_000, systems);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE);
  // 52212 has SPELL_ATTR0_ALLOW_CAST_WHILE_DEAD: the dead caster's area still ticks.
  assert.equal(ticks.filter((e) => e.unit === dummy.id).length, 11);
  assert.equal(ticks.filter((e) => e.unit === doomed.id).length, 2);
  assert.deepEqual(eventsOf(world.events, "aura").filter((e) => e.spell === DEATH_AND_DECAY && e.unit === doomed.id).map((e) => e.on), [true, false]);
});

test("Death and Decay's destination range: 30 yd + the leeway radius 2.66 + the caster's combat reach (S l.7433–7439)", () => {
  const { world, dk } = dkLab(() => null, { enable: true });
  const edge = 30 + 2.66 + dk.combatReach;
  assert.equal(canCast(world, dk, { spell: DEATH_AND_DECAY, target: 1, dest: { x: edge - 0.01, y: 0 } }, 0), null);
  assert.equal(canCast(world, dk, { spell: DEATH_AND_DECAY, target: 1, dest: { x: edge + 0.01, y: 0 } }, 0), "range");
});

/**
 * Deathbringer's Rise (a room with a floor: every unit has a height, scenario.ts): Saurfang where the scenario puts him, a DK
 * on the floor 5 yd west of him, casting the given intent through the runner (no boss AI, no bots).
 */
function saurfangRoom(intent: (him: Unit) => Intent) {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", casters: false });
  const him = world.units.find((u) => u.kind === "boss")!;
  const sheet = dkSheet();
  const pos = { x: him.pos.x - 5, y: him.pos.y };
  const dk = addUnit(world, { kind: "player", name: "Valdris", cls: "deathknight", role: "tank", pos, facing: 0, maxHp: sheet.maxHealth, sheet });
  dk.z = ground(pos.x, pos.y, 545)!;
  enableCaster(dk, world.time);
  world.combatStart = world.time;
  dk.target = him.id;
  return { world, him, dk, systems: [spellRunner(castSequence([intent(him)])), expireAuras] };
}

test("Death and Decay in a room with a floor: at a unit, the point takes its height (SetDst(*target), S l.810–822); 3D distance", () => {
  const { world, him, dk, systems } = saurfangRoom((h) => ({ spell: DEATH_AND_DECAY, target: h.id }));
  assert.ok(him.z !== undefined && dk.z !== undefined);
  run(world, world.time + 1_200, systems);
  const cast = eventsOf(world.events, "spell").find((e) => e.spell === DEATH_AND_DECAY)!;
  assert.deepEqual([cast.at, cast.z], [{ x: him.pos.x, y: him.pos.y }, him.z]);
  assert.equal(casterState(dk)!.areas[0]!.pos.z, him.z);
  const ticks = [...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE && e.unit === him.id);
  assert.equal(ticks.length, 2);
});

test("Death and Decay at a ground point: its height is the room's floor there; a unit high above the point is outside (GN l.1131)", () => {
  const { world, him, dk, systems } = saurfangRoom((h) => ({ spell: DEATH_AND_DECAY, target: h.id, dest: { x: h.pos.x, y: h.pos.y } }));
  const floor = ground(him.pos.x, him.pos.y, bossOf("saurfang").room.probe)!;
  // In the plane he stands on the point; 30 yd up he is beyond the radius 10 + his combat reach.
  him.z = floor + 30;
  run(world, world.time + 1_200, systems);
  assert.equal(eventsOf(world.events, "spell").find((e) => e.spell === DEATH_AND_DECAY)!.z, floor);
  assert.equal(casterState(dk)!.areas[0]!.pos.z, floor);
  assert.equal([...eventsOf(world.events, "damage"), ...eventsOf(world.events, "miss")].filter((e) => e.spell === DND_DAMAGE).length, 0);
});
