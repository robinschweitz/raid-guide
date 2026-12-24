import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { simulate } from "../src/engine/recording.ts";
import { step, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { armorReduction, dealDamage, hasAura, takenModifier } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { SAURFANG } from "../src/engine/bosses/saurfang/script.ts";
import { ground } from "../src/engine/bosses/saurfang/ground.ts";
import { AUTO_ATTACK } from "../src/engine/spells/melee.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { recordOf } from "../src/engine/spells/data.ts";

const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8")) as Playbook;
const S = SAURFANG.spells;
const his_ = (u: { ai: unknown }) => u.ai as { timers: unknown[] };

/** Pulled; `valdris` false: Valdris on MODELS (no rotation for deathknight:tank), the Fire Mage still on the runner. */
function pulled(seed = 1, valdris = true, playbook = book) {
  const s = buildScenario({ profile: "azerothcore", playbook, seed, start: "pull", difficulty: "10n", ...(valdris ? {} : { rotations: { "mage:ranged": ROTATIONS["mage:ranged"]! } }) });
  const him = s.world.units.find((u) => u.kind === "boss")!;
  for (let i = 0; i < 400 && !him.ai.engaged; i++) step(s.world, s.systems);
  assert.ok(him.ai.engaged, "he is pulled");
  return { ...s, him };
}

test("he fights at the top of his stairs (deathbringerPos, z 541.1), not inside the doorway he spawns in; east of the door it ends", () => {
  assert.ok(Math.abs(ground(-496.3542, 2211.33, 545)! - 541.11) < 0.5);
  assert.ok(Math.abs(ground(-461.512, 2211.11, 545)! - 541.2) < 0.5, "the doorway behind him");
  assert.equal(ground(-440, 2211, 545), undefined);
  const { world } = buildScenario({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n" });
  const him = world.units.find((u) => u.kind === "boss")!;
  assert.ok(Math.hypot(him.pos.x + 496.35, him.pos.y - 2211.33) < 0.2, `he stands at ${him.pos.x}, ${him.pos.y}`);
  assert.deepEqual([him.maxHp, him.power, him.maxPower], [8785350, 0, 100]);
});

test("his timers from the pull: Boiling Blood 15.5 s, Blood Nova 17 s (a 1 s cast), Rune of Blood 20 s, the beasts 30 s", () => {
  const { world, systems } = pulled();
  const t0 = world.time;
  run(world, 32000, systems);
  const at = (spell: number) => (eventsOf(world.events, "spell").find((e) => e.spell === spell)?.t ?? Infinity) - t0;
  assert.ok(at(S.boilingBlood) >= 15500 && at(S.boilingBlood) <= 16600, `Boiling Blood at ${at(S.boilingBlood)}`);
  const nova = eventsOf(world.events, "cast").find((e) => e.spell === S.bloodNovaCast)!;
  assert.ok(nova.t - t0 >= 17000 && nova.t - t0 <= 18100 && nova.ms === 1000, `Blood Nova cast at ${nova.t - t0}`);
  assert.ok(at(S.runeOfBlood) >= 20000 && at(S.runeOfBlood) <= 21100, `Rune at ${at(S.runeOfBlood)}`);
  assert.equal(world.units.filter((u) => u.kind === "beast").length, 2, "two Blood Beasts");
});

test("Blood Power: not from his plain melee (Blood Link needs a spell, l.1710–1714); at 100 he marks a non-tank and it falls to 0", () => {
  const { world, systems, him } = pulled();
  his_(him).timers = []; // no Boiling Blood, Blood Nova, Rune or beasts: only his swings
  run(world, 8000, systems);
  assert.ok(eventsOf(world.events, "damage").some((e) => e.source === him.id && e.spell === AUTO_ATTACK), "he swings");
  assert.equal(him.power, 0, "his melee gives none");
  him.power = 100;
  run(world, 2000, systems);
  const marked = world.units.filter((u) => u.kind === "player" && hasAura(u, S.markOfTheFallenChampion));
  assert.equal(marked.length, 1);
  assert.ok(marked[0]!.id !== him.target, "not his tank");
  assert.equal(him.power, 0);
});

test("the Mark: every swing hits the marked, landed or avoided (Rising Gods #17939); 4275–4725 not through armour (SPELL_ATTR0_CU_IGNORE_ARMOR), never raised by Blood Power in normal (#17848)", () => {
  const { world, systems, him } = pulled(5);
  his_(him).timers = [];
  him.power = 100;
  run(world, 2000, systems);
  const marked = world.units.find((u) => u.kind === "player" && hasAura(u, S.markOfTheFallenChampion))!;
  him.power = 80;
  const from = world.events.length;
  // Not through armour (spell_custom_attr 72255 32768), but through the marked player's damage taken auras, read at each step's start:
  // since S7c1 Task 13 Stalorent's procs change them in the fight (Grace 47930 −3 % damage taken from her heals' target).
  const factorAt = new Map<number, number>();
  for (const end = world.time + 20000; world.time < end;) {
    const armour = takenModifier(marked, 1);
    step(world, systems);
    factorAt.set(world.time, armour);
  }
  const events = world.events.slice(from);
  const marks = eventsOf(events, "damage").filter((e) => e.spell === S.markDamage && e.unit === marked.id);
  assert.ok(marks.length > 0);
  // Before absorbs: her Power Word: Shield may take a Mark (the event's `absorbed`).
  for (const m of marks) {
    const hit = m.amount + (m.absorbed ?? 0), armour = factorAt.get(m.t)!;
    assert.ok(hit >= Math.floor(4275 * armour) - 1 && hit <= Math.ceil(4725 * armour) + 1, `${hit} (${m.absorbed ?? 0} absorbed) at armour ${armour}`);
  }
  // His swings in that time: the landed ones are damage events at his victim; the Mark comes on every swing.
  const landed = eventsOf(events, "damage").filter((e) => e.source === him.id && e.spell === AUTO_ATTACK).length;
  assert.ok(marks.length > landed, `${marks.length} Marks, ${landed} landed swings`);
});

test("his swings: AzerothCore's weapon damage, (177.074 + 805 / 14) × 50.5 to 1.5 times the base, raised by Blood Power, through the tank's armour; the attack table's share lands", () => {
  // At model tanks (combat.ts takenModifier): since S2c1 Task 12 Valdris is a runner unit, whose held auras (Blade Barrier 64859's
  // MOD_DAMAGE_PERCENT_TAKEN) the models' taken modifier does not read; his taken path is tests/engine-creature-swing.test.ts's.
  const { world, systems, him } = pulled(6, false);
  his_(him).timers = [];
  him.power = 50;
  const from = world.events.length;
  run(world, 60000, systems);
  const tank = world.units[him.target!]!;
  const sheet = tank.sheet!;
  const hits = eventsOf(world.events.slice(from), "damage").filter((e) => e.source === him.id && e.spell === AUTO_ATTACK && e.unit === tank.id);
  // Inspiration 15359 (MOD_DAMAGE_PERCENT_TAKEN physical, −10 %: a healer's crit, 15 s; in the default raid since S5b Task 32) comes and
  // goes, and the sheet read here is the last one: the range spans the factor with and without it.
  const inspiration = 1 + recordOf(15359)!.effects[0]!.points / 100;
  const held = tank.received?.some((r) => r.spell === 15359) ?? false;
  const factor = 1.5 * (1 - armorReduction(tank, him.level)) * takenModifier(tank, 1) / (held ? inspiration : 1);
  // A normal hit lies in the weapon's range; a crit doubles it; a block takes the block value off.
  for (const h of hits) assert.ok(h.amount >= Math.floor(11846 * factor * inspiration) - sheet.blockValue - 1 && h.amount <= Math.ceil(16317 * factor * 2) + 1, `${h.amount}`);
  // About 60 swings at 1 s: the share that lands is 1 − miss − dodge − parry − (level 83's 0.6 % off each avoidance).
  const avoided = (5 + sheet.missFromDefense - 0.3 + sheet.realDodge - 0.6 + sheet.realParry - 0.6) / 100;
  const expected = 60 * (1 - avoided);
  assert.ok(Math.abs(hits.length - expected) <= 12, `${hits.length} landed, about ${expected.toFixed(1)} expected`);
});

test("Rune of Blood on his tank: the other tank taunts him off at once (the playbook's rule at 1)", () => {
  const { world, systems, him } = pulled();
  const first = him.target;
  run(world, 23000, systems);
  assert.ok(him.target !== null && him.target !== first && world.units[him.target]!.role === "tank", "the other tank has him");
});

test("Blood Nova picks among the players at least 12 yd from him, or the 4 farthest when fewer stand that far (l.1805–1858)", () => {
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 2, start: "pull", difficulty: "10n", seconds: 120 });
  const frameAt = (t: number) => r.frames.reduce((best, f) => (Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best));
  const casts = eventsOf(r.events, "cast").filter((e) => e.spell === S.bloodNovaCast);
  assert.ok(casts.length >= 3);
  // The frames come every 250 ms and the players move between them (Seed 2 at 118 s: the hunter walking in for the Frost Trap is the 4th
  // farthest at the cast's ms, 0.03 yd past two others, and 5th in the frame 100 ms on): the target fits the frame before or the one after.
  const allowedIn = (f: (typeof r.frames)[number]) => {
    const him = f.units.find((u) => u.kind === "boss")!;
    const living = f.units.filter((u) => u.kind === "player" && u.alive).sort((a, b) => dist(b, him) - dist(a, him));
    const far = living.filter((u) => dist(u, him) >= 11.5).length;
    return { far, ids: new Set(living.slice(0, Math.max(far, Math.min(living.length, 4))).map((u) => u.id)) };
  };
  for (const c of casts) {
    const before = [...r.frames].reverse().find((f) => f.t <= c.t) ?? frameAt(c.t), after = r.frames.find((f) => f.t >= c.t) ?? frameAt(c.t);
    const a = allowedIn(before), b = allowedIn(after);
    assert.ok(a.ids.has(c.target!) || b.ids.has(c.target!), `Blood Nova at ${before.units.find((u) => u.id === c.target)?.name}, ${a.far} stood 12 yd away`);
  }
});

test("Frenzy once at 31 %", () => {
  const { world, him } = pulled();
  const p = world.units.find((u) => u.kind === "player")!;
  him.hp = Math.round(him.maxHp * 0.32);
  dealDamage(world, p, him, 0, him.maxHp * 0.02);
  assert.ok(hasAura(him, S.frenzy));
  assert.equal(eventsOf(world.events, "say").filter((e) => e.text === SAURFANG.texts.frenzy).length, 1);
});

test("his beasts: the hunter lays a Frost Trap at him just before they come and Disengages back; the trap slows them", () => {
  // The run counts the 10 s pull timer: 50 s are 40 s of the fight.
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 1, start: "pull", difficulty: "10n", seconds: 50 });
  const z = r.summary.engaged!;
  const trap = eventsOf(r.events, "spell").find((e) => e.spell === 13809);
  assert.ok(trap && trap.t - z >= 25000 && trap.t - z < 30000, `the trap at ${trap && trap.t - z}`);
  assert.equal(r.frames[0]!.units.find((u) => u.id === trap.unit)!.slot, "hunters");
  assert.ok(eventsOf(r.events, "spell").some((e) => e.spell === 781 && e.unit === trap.unit && e.t >= trap.t), "then Disengage");
  // Whether a beast runs through the trap within the 50 s depends on whom it chases (the 1 s victim timer, the tanks' taunts), so on every
  // change to the raid: about every second seed (29 of 1–60 on 13 Dec 2026, 13 of 1–24 on 18 Dec): one of the first eight must.
  const slowed = [1, 2, 3, 4, 5, 6, 7, 8].some((seed) => {
    const run = seed === 1 ? r : simulate({ profile: "azerothcore", playbook: book, seed, start: "pull", difficulty: "10n", seconds: 50 });
    const beasts = new Set(eventsOf(run.events, "spawn").filter((e) => e.kind === "beast").map((e) => e.unit));
    return eventsOf(run.events, "aura").some((e) => e.spell === 13810 && e.on && beasts.has(e.unit));
  });
  assert.ok(slowed, "a beast is slowed");
});

test("the ranged take the farthest beast (crossed); a tank taunts a beast about to reach a ranged", () => {
  const r = simulate({ profile: "azerothcore", playbook: book, seed: 2, start: "pull", difficulty: "10n", seconds: 200 });
  const frame = r.frames.find((f) => f.units.filter((u) => u.kind === "beast" && u.alive).length === 2 && f.t >= (r.summary.engaged ?? 0) + 32000)!;
  const beasts = frame.units.filter((u) => u.kind === "beast" && u.alive);
  const hits = eventsOf(r.events, "damage").filter((e) => e.t > frame.t && e.t <= frame.t + 250 && beasts.some((b) => b.id === e.unit));
  for (const h of hits) {
    const p = frame.units.find((u) => u.id === h.source)!;
    if (p.slot !== "ranged") continue;
    const far = beasts.reduce((a, b) => (Math.hypot(b.x - p.x, b.y - p.y) > Math.hypot(a.x - p.x, a.y - p.y) ? b : a));
    assert.equal(h.unit, far.id, `${p.name} hits the farther beast`);
  }
  // The raid kills most beasts on their way: a seed where one gets near a ranged (19 Dec 2026).
  const taunted = [2, 1, 3, 4, 5, 6, 7, 8].some((seed) => {
    const run = seed === 2 ? r : simulate({ profile: "azerothcore", playbook: book, seed, start: "pull", difficulty: "10n", seconds: 200 });
    const beastIds = new Set(eventsOf(run.events, "spawn").filter((e) => e.kind === "beast").map((e) => e.unit));
    return eventsOf(run.events, "spell").some((e) => (e.spell === 56222 || e.spell === 62124) && e.target !== null && beastIds.has(e.target));
  });
  assert.ok(taunted, "a tank taunts a beast");
});

test("a beast a tank taunted stays his until it dies: he hits it once it reaches him, so the raid's threat cap does not freeze it", () => {
  // The owner (22 Nov 2026): one beast always stayed alive. The main tank taunted it off a ranged, let
  // go of it the next step while it was still running to him (out of his reach), went back to the boss,
  // and no one could hit it any more: everyone stood at the 90 % threat cap under his taunted threat.
  for (const seed of [2, 7]) {
    const r = simulate({ profile: "azerothcore", playbook: book, seed, start: "pull", difficulty: "10n", seconds: 110 });
    const engaged = r.summary.engaged ?? 0;
    const wave = eventsOf(r.events, "spawn").filter((e) => e.kind === "beast" && e.t < engaged + 40000);
    assert.equal(wave.length, 2, `seed ${seed}: two beasts in the first wave`);
    for (const beast of wave) {
      const death = eventsOf(r.events, "death").find((e) => e.unit === beast.unit);
      assert.ok(death && death.t - beast.t < 30000, `seed ${seed}: beast ${beast.unit} dies within 30 s (${death ? (death.t - beast.t) / 1000 : "never"})`);
    }
  }
});

test("his tanks' cooldowns: the tank who holds him uses his next defensive once his Blood Power reaches the rule's 70, never two at once", async () => {
  const { DEFENSIVE_SPELLS } = await import("../src/engine/defensives.ts");
  // He dies in about 150 s now (seeds 1–24, 19 Dec 2026), before his Blood Power reaches 70 under the Death Knight: the test gives him the
  // power once each tank has held him for 5 s, so the rule is what it checks, not the raid's speed.
  // The rule of 25 players (power 70, no health limit), here for 10: theirs waits for 33 % of his health (engine-saurfang-tactic.test.ts).
  const mechanics = book.mechanics!.filter((m) => m.id !== "defensives-10").map((m) => { const { size: _, ...any } = m; return m.id === "defensives" ? any : m; });
  const { world, systems, him } = pulled(2, true, { ...book, mechanics });
  const used: { spell: number; tank: string; power: number }[] = [];
  let seen = world.events.length, since = world.time, last = him.target;
  const raised = new Set<number>();
  while (world.time < 240000 && him.alive) {
    if (him.target !== last) { last = him.target; since = world.time; }
    if (last !== null && world.units[last]!.role === "tank" && !raised.has(last) && world.time - since >= 5000) { raised.add(last); him.power = Math.max(him.power ?? 0, 70); }
    // Who held him as the step began: the other tank may taunt him later in the same step (Rune of Blood). A runner tank's Dark
    // Command (S2c1 Task 12, Valdris on) lands at the runner, after the bots, and he turns at the next step's victim update, before
    // the bots: that step's target event names the holder when the bots use a defensive.
    let holder = him.target;
    step(world, systems);
    for (const ev of world.events.slice(seen)) {
      if (ev.e === "target" && ev.unit === him.id) { holder = ev.target; continue; }
      if (ev.e !== "spell" || !DEFENSIVE_SPELLS.includes(ev.spell)) continue;
      const tank = world.units[ev.unit]!;
      // A healer's own Barkskin (Khaonan's rotation below 85 % of his health, server/rotations/resto-druid.json) is not the tanks' rule:
      // since S5a3's raid buffs (no Kings' stamina on him) it comes in this run.
      if (tank.role !== "tank") continue;
      assert.equal(holder, tank.id, `${tank.name} holds him when he uses ${ev.spell}`);
      assert.ok((him.power ?? 0) >= 70, `${tank.name} uses ${ev.spell} at ${him.power} Blood Power`);
      assert.equal(tank.auras.filter((a) => DEFENSIVE_SPELLS.includes(a.spell)).length, 1, "one of his own at a time");
      used.push({ spell: ev.spell, tank: tank.cls ?? "", power: him.power ?? 0 });
    }
    seen = world.events.length;
  }
  assert.ok(used.some((u) => u.spell === 55233 && u.tank === "deathknight"), `the Death Knight uses Vampiric Blood: ${JSON.stringify(used)}`);
  assert.ok(used.some((u) => u.spell === 498 && u.tank === "paladin"), `the Paladin uses Divine Protection: ${JSON.stringify(used)}`);
});

test("the Mark never goes to a tank, the one he hits nor the other (Rising Gods #16112, live 5 Nov 2015), nor to one marked already", () => {
  const { world, systems, him } = pulled(4);
  for (let i = 0; i < 10; i++) { him.power = 100; run(world, 2000, systems); }
  const marked = world.units.filter((u) => u.kind === "player" && hasAura(u, S.markOfTheFallenChampion));
  assert.deepEqual(marked.filter((u) => u.role === "tank").map((u) => u.name), [], "no tank marked");
  const others = world.units.filter((u) => u.kind === "player" && u.role !== "tank");
  assert.equal(marked.length, others.length, "every other player marked once");
});
