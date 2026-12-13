import { test } from "node:test";
import assert from "node:assert/strict";
import { addUnit, createWorld, run } from "../src/engine/world.ts";
import { sheetOf } from "../src/engine/character/sheet.ts";
import { casterState, enableCaster, spellRunner, type Decider } from "../src/engine/spells/runner.ts";
import { castTimeOf, gcdOf, powerCostOf } from "../src/engine/spells/damage.ts";
import { recordOf, spellInfo, type EffectData } from "../src/engine/spells/data.ts";
import { expireAuras } from "../src/engine/combat.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { mageSheet, PROC_AURAS } from "./spell-helpers.ts";
import type { World } from "../src/engine/types.ts";

function setup(decide: Decider, seed = 1, without: readonly number[] = []) {
  const world = createWorld({ profile: "azerothcore", seed, difficulty: "10n" });
  // A boss module for the dummy's unit definition (isAttackable); S1d's target dummy brings its own module.
  world.boss = "marrowgar";
  // The premade's full sheet; a test that isolates one rule leaves procs off and says why.
  const sheet = mageSheet(without);
  const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  const dummy = addUnit(world, { kind: "boss", name: "Dummy", level: 83, pos: { x: 30, y: 0 }, maxHp: 50_000_000, combatReach: 3 });
  world.combatStart = 0;
  enableCaster(mage);
  mage.target = dummy.id;
  return { world, mage, dummy, systems: [spellRunner(decide), expireAuras] };
}
const fireballs: Decider = (_w, unit) => ({ spell: 42833, target: unit.target! });
const events = (world: World, e: string) => world.events.filter((x) => x.e === e);

test("Fireballs chain without gaps: each cast starts when the last ends (cast time > GCD)", () => {
  const { world, mage, systems } = setup(fireballs);
  run(world, 30_000, systems);
  const cast = castTimeOf(mage, spellInfo(42833));
  assert.ok(cast > gcdOf(mage, spellInfo(42833)));
  // The Fireballs only: Arcane Concentration's triggered Clearcastings are spell events of the mage too.
  const launches = eventsOf(world.events, "spell").filter((x) => x.unit === mage.id && x.spell === 42833).length;
  assert.equal(launches, Math.floor(30_000 / cast));
});

test("a missile lands floor(max(distance − caster size, 5) / speed × 1000) ms after launch", () => {
  const { world, mage, dummy, systems } = setup(fireballs);
  run(world, 10_000, systems);
  const first = casterState(mage)!.log.find((x) => x.spell === 42833)!;
  const delay = Math.floor((Math.max(Math.hypot(dummy.pos.x - mage.pos.x, dummy.pos.y - mage.pos.y) - mage.combatReach, 5) / spellInfo(42833).cast.speed) * 1000);
  assert.equal(first.landed - first.launched, delay);
});

test("an instant spell's casts are a GCD apart", () => {
  const { world, mage, systems } = setup((_w, unit) => ({ spell: 42873, target: unit.target! }));
  // Fire Blast has a cooldown: the decider casts it whenever it can; between two casts lies its cooldown, at least the GCD.
  run(world, 30_000, systems);
  const times = casterState(mage)!.log.map((x) => x.launched);
  assert.ok(times.length > 1, "Fire Blast was cast more than once");
  for (let i = 1; i < times.length; i++) assert.ok(times[i]! - times[i - 1]! >= gcdOf(mage, spellInfo(42873)));
});

test("mana: each Fireball costs its power cost; the caster stops when it cannot pay", () => {
  const { world, mage, systems } = setup(fireballs);
  const cost = powerCostOf(mage, spellInfo(42833));
  run(world, 3_000_000, systems);
  assert.ok(events(world, "spell").length > 0);
  assert.ok(mage.power! < cost + 1000, "it ran down");
});

test("mana regenerates every step at the rate of the five-second rule (Player::Regenerate)", () => {
  // One Fireball, then nothing: within 5 s of its spend the casting rate, after that the resting rate.
  let cast = false;
  // A crit's Master of Elements and Burnout and Ignite's ticks (Empowered Fire) change the mana: they stay off here.
  const { world, mage, systems } = setup((_w, unit) => (cast ? null : ((cast = true), { spell: 42833, target: unit.target! })), 1,
    [PROC_AURAS.ignite, PROC_AURAS.empoweredFire, PROC_AURAS.masterOfElements, PROC_AURAS.burnout]);
  const sheet = mage.sheet!;
  const launch = castTimeOf(mage, spellInfo(42833));
  // Far from full, so that it does not fill up; measure the casting rate for 4 s after the launch and the
  // resting rate from 6 s after it.
  mage.power = 5000;
  run(world, Math.ceil(launch / 50) * 50 + 50, systems);
  const a = mage.power!, ta = world.time;
  run(world, 4000, systems);
  const b = mage.power!, tb = world.time;
  assert.ok(tb - launch < 5000);
  assert.ok(Math.abs(b - a - (sheet.mp5Casting / 5) * ((tb - ta) / 1000)) <= 1, `casting rate: ${b - a}`);
  run(world, 2000, systems);
  const c = mage.power!, tc = world.time;
  run(world, 4000, systems);
  const d = mage.power!, td = world.time;
  assert.ok(tc - launch >= 5000);
  assert.ok(Math.abs(d - c - (sheet.mp5Resting / 5) * ((td - tc) / 1000)) <= 1, `resting rate: ${d - c}`);
});

// Pyroblast, not Fireball: the Fire Mage wears the Glyph of Fireball, which takes Fireball's DoT away.
test("Pyroblast's DoT ticks on the target and its ticks are marked", () => {
  const { world, dummy, systems } = setup((_w, unit) => ({ spell: 42891, target: unit.target! }));
  run(world, 20_000, systems);
  const ticks = eventsOf(world.events, "damage").filter((x) => x.tick && x.spell === 42891);
  assert.ok(ticks.length > 0);
  assert.ok(dummy.threat[0]! > 0, "the mage has threat on the dummy");
});

test("a DoT ticks every amplitude after its apply; a reapply starts the timer again (S l.3251, SAE l.659–664)", () => {
  // One Pyroblast: its DoT ticks 4 times, 3 s apart, the first 3 s after it lands.
  let casts = 0;
  const { world, mage, systems } = setup((_w, unit) => (casts++ < 1 ? { spell: 42891, target: unit.target! } : null));
  run(world, 30_000, systems);
  const landed = casterState(mage)!.log[0]!.landed;
  const dot = spellInfo(42891).effects.find((e) => e.aura === 3)!;
  // Pyroblast's own ticks (a crit also brings Ignite's).
  const ticks = eventsOf(world.events, "damage").filter((x) => x.tick && x.spell === 42891);
  assert.equal(ticks.length, spellInfo(42891).cast.duration / dot.amplitude);
  // Events carry the step's time: the tick at landed + k × 3000 is stamped with the step that holds it.
  ticks.forEach((t, k) => assert.equal(t.t, Math.ceil((landed + (k + 1) * dot.amplitude) / 50) * 50));
  // Chained Pyroblasts: each landing restarts the timer, so every tick is a whole number of amplitudes
  // after the latest landing before it (a kept timer would follow the first landing instead).
  const chain = setup((_w, unit) => ({ spell: 42891, target: unit.target! }));
  run(chain.world, 30_000, chain.systems);
  // A miss applies nothing.
  const lands = casterState(chain.mage)!.log.filter((x) => !x.miss).map((x) => x.landed);
  const chained = eventsOf(chain.world.events, "damage").filter((x) => x.tick && x.spell === 42891);
  assert.ok(chained.length > 0 && lands.length > 2);
  for (const t of chained) {
    const last = Math.max(...lands.filter((l) => l < t.t));
    const due = last + Math.floor((t.t - last) / dot.amplitude) * dot.amplitude;
    assert.ok(due <= t.t && due > t.t - 50, `tick at ${t.t} follows the landing at ${last}`);
  }
});

test("the Glyph of Fireball: Fireball's aura is put on with no duration and never ticks (SA l.1446–1451)", () => {
  const { world, dummy, systems } = setup(fireballs);
  run(world, 20_000, systems);
  assert.equal(eventsOf(world.events, "damage").filter((x) => x.tick && x.spell === 42833).length, 0);
  assert.ok(eventsOf(world.events, "aura").some((x) => x.spell === 42833 && x.on));
  assert.ok(!dummy.auras.some((a) => a.spell === 42833 && a.until > world.time));
  assert.ok(eventsOf(world.events, "damage").every((x) => x.amount > 0), "no event of 0 damage");
});

test("same seed, same run; another seed, other rolls", () => {
  const a = setup(fireballs, 5), b = setup(fireballs, 5), c = setup(fireballs, 6);
  for (const s of [a, b, c]) run(s.world, 60_000, s.systems);
  assert.deepEqual(a.world.events, b.world.events);
  assert.notDeepEqual(a.world.events, c.world.events);
});

test("moving cancels a cast without cost, and the cancel takes back the GCD (Spell::cancel, S l.3841)", () => {
  const { world, mage, systems } = setup(fireballs);
  run(world, 1_000, systems);
  const before = mage.power!;
  mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(world, 100, systems);
  assert.equal(mage.cast, null);
  assert.equal(mage.power, before);
  assert.equal(events(world, "spell").length, 0);
  const state = casterState(mage)!;
  assert.ok(Object.values(state.gcd).every((until) => until <= world.time), "no GCD left");
});

test("a cancelled cast does not hold back the caster's own DoT ticks in that step", () => {
  const { world, mage, dummy, systems } = setup(fireballs);
  // A DoT on the mage (any source): it ticks every step.
  mage.auras.push({ spell: 42891, until: 1e9, source: dummy.id, periodic: { amount: 100, every: 50, next: 1050, effect: 1, crit: 0 } });
  run(world, 1_000, systems);
  mage.move = { kind: "point", to: { x: 5, y: 0 }, speed: 7, id: 1 };
  run(world, 50, systems);
  assert.equal(mage.cast, null);
  assert.ok(eventsOf(world.events, "damage").some((x) => x.tick && x.unit === mage.id && x.t === world.time));
});

test("a decider that waits is asked again next step, not again in the same step", () => {
  const asked: number[] = [];
  const { world, systems } = setup((w, _unit, at) => { asked.push(w.time, at); return null; });
  run(world, 1_000, systems);
  // 20 steps, one question in each: at 0 (its readyAt) in the first, then at each step's time.
  assert.equal(asked.length / 2, 20);
  assert.deepEqual(asked.slice(0, 4), [50, 0, 100, 100]);
});

test("a target without a unit definition is an error, not a cast retried for ever", () => {
  const { world, systems } = setup(fireballs);
  delete world.boss;
  assert.throws(() => run(world, 100, systems), /no unit definition/);
});

test("a periodic interval of 0 is an error, not a tick loop", () => {
  const { world, mage, dummy, systems } = setup(() => null);
  dummy.auras.push({ spell: 42891, until: 1e9, source: mage.id, periodic: { amount: 100, every: 0, next: 50, effect: 1, crit: 0 } });
  assert.throws(() => run(world, 100, systems), /periodic interval/);
});

test("a dead caster regenerates nothing for the time it lay dead", () => {
  const { world, mage, systems } = setup(() => null);
  mage.power = 1000;
  mage.alive = false;
  run(world, 10_000, systems);
  assert.equal(mage.power, 1000);
  mage.alive = true;
  run(world, 50, systems);
  assert.ok(mage.power! - 1000 <= Math.ceil((mage.sheet!.mp5Resting / 5) * 0.05), "one step's worth");
});

test("enableCaster checks the whole kit: an effect the runner does not build is an error at enable, not at the first cast", () => {
  // Living Bomb's explosion (a kit spell no decider has cast yet) with an effect the runner does not build: SCRIPT_EFFECT 77.
  const record = recordOf(55362)!;
  const unbuilt: EffectData = { ...record.effects[0]!, i: record.effects.length, effect: 77, aura: 0 };
  record.effects.push(unbuilt);
  try {
    const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
    const sheet = sheetOf({ cls: "mage", role: "ranged", race: 7, icc: false, enhancements: false });
    const mage = addUnit(world, { kind: "player", name: "Mage", cls: "mage", role: "ranged", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
    assert.throws(() => enableCaster(mage), /spell 55362 effect \d+: effect 77 aura 0 is not built in the runner/);
    assert.equal(casterState(mage), undefined);
  } finally {
    record.effects.pop();
  }
});

test("enableCaster refuses a unit whose class and role have no kit", () => {
  const world = createWorld({ profile: "azerothcore", seed: 1, difficulty: "10n" });
  // Every spec of SPECS has one since the bear (11 Dec 2026): a class in a role it cannot play, a warrior healer, has none.
  const sheet = sheetOf({ cls: "warrior", role: "tank", race: 1, icc: false, enhancements: false });
  const warrior = addUnit(world, { kind: "player", name: "Warrior", cls: "warrior", role: "healer", pos: { x: 0, y: 0 }, maxHp: sheet.maxHealth, sheet });
  assert.throws(() => enableCaster(warrior), /no kit/);
});
