// Blood-Queen Lana'thel (24 Dec 2026): her bite and the vampires it makes (boss_blood_queen_lana_thel.cpp; Rising Gods' logs), the Blood Mirror,
// the Pact, the Swarming Shadows, her flight, and how the bots play it (blood.ts): the bites in the owner's order, the bound ones together, the
// shadows along the wall; and the human's bite on the first button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { Playbook } from "../src/engine/playbook.ts";
import type { Unit } from "../src/engine/types.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { inWorld, run } from "../src/engine/world.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { dealDamage, hasAura } from "../src/engine/combat.ts";
import { dist } from "../src/engine/geometry.ts";
import { LANATHEL, patches } from "../src/engine/bosses/lanathel/script.ts";
import { biteSpot } from "../src/engine/blood.ts";
import { applyInputs, biting } from "../src/training/inputs.ts";

const book = JSON.parse(readFileSync("server/playbooks/lanathel.json", "utf8")) as Playbook;
const S = LANATHEL.spells;
/** A creature's white swing at a runner player in the stream (spells/melee.ts). */
const SWING = 6603;
type Mode = "10n" | "25n" | "10h" | "25h";
function started(difficulty: Mode, seed = 1, profile: "rising-gods" | "azerothcore" = "rising-gods", plan: Playbook = book) {
  return buildScenario({ profile, playbook: plan, seed, start: "pull", difficulty, consumables: true });
}
type Fight = ReturnType<typeof started>;
const seconds = (f: Fight) => (f.world.combatStart === null ? -1 : (f.world.time - f.world.combatStart) / 1000);
function until(f: Fight, t: number, each?: (f: Fight) => void): Fight {
  while (seconds(f) < t) { run(f.world, 100, f.systems); each?.(f); }
  return f;
}
const at = (f: Fight, t: number) => (t - f.world.combatStart!) / 1000;
const queen = (f: Fight): Unit => inWorld(f.world).find((u) => u.kind === "boss")!;
const players = (f: Fight) => inWorld(f.world).filter((u) => u.kind === "player" && u.alive);
const cast = (f: Fight, spell: number) => eventsOf(f.world.events, "spell").filter((e) => e.spell === spell);
const damage = (f: Fight, spell: number) => eventsOf(f.world.events, "damage").filter((e) => e.spell === spell);
const between = (v: number, low: number, high: number, what: string) => assert.ok(v >= low && v <= high, `${what}: ${v}, not ${low}–${high}`);

/** One heroic fight over her first flight, with what the players do on the way. */
let farthestTogether = Infinity;
const laid = new Map<number, { x: number; y: number; at: number }>();
const mirrored = new Set<string>();
const heroic = until(started("10h"), 150, (f) => {
  const bound = players(f).filter((u) => hasAura(u, S.pact));
  if (bound.length === 2) farthestTogether = Math.min(farthestTogether, dist(bound[0]!.pos, bound[1]!.pos));
  for (const p of patches(f.world)) if (!laid.has(p.id)) laid.set(p.id, { x: p.x, y: p.y, at: at(f, p.from) });
  if (seconds(f) > 5 && seconds(f) < 118) for (const u of players(f)) if (hasAura(u, S.bloodMirror)) mirrored.add(u.role!);
});

test("her bite after 15 s makes the first vampire: twice the damage, a tenth of it as healing, no threat", () => {
  const bites = cast(heroic, S.bite);
  assert.equal(bites.length, 1);
  between(at(heroic, bites[0]!.t), 14.9, 15.1, "her bite");
  const f = until(started("10n"), 16), first = players(f).find((u) => hasAura(u, S.essence))!, other = players(f).find((u) => u.role === "melee" && u !== first)!;
  assert.ok(first && other);
  const b = queen(f), threat = b.threat[first.id] ?? 0;
  first.hp = 1000;
  const hp = b.hp;
  dealDamage(f.world, first, b, 0, 10000);
  assert.ok(hp - b.hp > 0);
  assert.equal(b.threat[first.id] ?? 0, threat, "a vampire makes no threat");
  const heals = eventsOf(f.world.events, "heal").filter((e) => e.spell === S.essenceHeal && e.unit === first.id);
  between(heals.at(-1)!.amount / (hp - b.hp), 0.099, 0.12, "the heal's share");
});

test("the essence turns to thirst after 75 s, and the vampire bites a ranged damage dealer first; both are vampires then", () => {
  const thirst = eventsOf(heroic.world.events, "aura").find((e) => e.spell === S.bloodthirst)!;
  between(at(heroic, thirst.t), 89.9, 90.2, "the first thirst");
  const bite = cast(heroic, S.vampiricBite)[0]!, biter = heroic.world.units[bite.unit]!, bitten = heroic.world.units[bite.target!]!;
  between((bite.t - thirst.t) / 1000, 0.8, 8, "the time to the bite");
  assert.equal(bitten.role, "ranged");
  assert.equal(hasAura(biter, S.bloodthirst), false);
  assert.ok(hasAura(biter, S.essenceBiter));
  assert.equal(cast(heroic, S.frenzy).length, 0);
});

test("a vampire who bites nobody is hers: four times the health with 10 players, and against the raid", () => {
  const f = until(started("10n", 1, "rising-gods", { ...book, mechanics: (book.mechanics ?? []).filter((m) => m.kind !== "bite") }), 104);
  const thirsty = players(f).find((u) => hasAura(u, S.bloodthirst))!, max = thirsty.maxHp;
  until(f, 106);
  assert.ok(hasAura(thirsty, S.frenzy));
  between(thirsty.maxHp / max, 3.9, 4.1, "his health");
});

test("the Blood Mirror takes who stands nearest to her victim, the off tank, and gives him what the victim takes", () => {
  assert.deepEqual([...mirrored], ["tank"]);
  const swings = damage(heroic, SWING).filter((e) => e.source === queen(heroic).id), shared = damage(heroic, S.bloodMirrorDamage);
  assert.ok(swings.length > 20);
  for (const s of swings.filter((e) => e.amount > 0 && at(heroic, e.t) > 5).slice(0, 10))
    assert.ok(shared.some((e) => e.t === s.t && e.unit !== s.unit && Math.abs(e.amount + (e.absorbed ?? 0) - s.amount) <= 1), `the swing at ${at(heroic, s.t)} s`);
});

test("whom the Pact binds run together, and it ends within 5 yd", () => {
  assert.ok(cast(heroic, S.pact).length >= 3);
  assert.ok(farthestTogether <= 6, `${farthestTogether} yd at the nearest`);
  for (const p of cast(heroic, S.pact)) {
    const ticks = damage(heroic, S.pactDamage).filter((e) => e.t > p.t && e.t < p.t + 28000);
    if (ticks.length) assert.ok(ticks.at(-1)!.t - p.t < 9000, `the Pact at ${at(heroic, p.t)} s hurts for ${ticks.at(-1)!.t - p.t} ms`);
  }
});

test("Swarming Shadows lay twelve patches, most of them along the wall", () => {
  const first = [...laid.values()].filter((p) => p.at < 45);
  assert.equal(first.length, 12);
  const middle = { x: book.middle[0], y: book.middle[1] };
  assert.ok(first.filter((p) => dist(p, middle) > 28).length >= 9, first.map((p) => dist(p, middle).toFixed(0)).join(" "));
  between(first.at(-1)!.at - first[0]!.at, 5.4, 5.6, "from the first to the last");
});

test("her flight on Rising Gods: the fear at 126 s, the whirl hits everybody once, and her timers wait for the landing", () => {
  const fear = cast(heroic, S.inciteTerror)[0]!, whirl = cast(heroic, S.bloodboltWhirl)[0]!;
  // She walks to the hall's middle from 124 s on, so the fear comes later the farther from it her tank holds her (a yard or two since she
  // starts at her own spawn point, 26 Dec 2026).
  between(at(heroic, fear.t), 124, 127, "the fear");
  const bolts = cast(heroic, S.whirlBolt);
  between((damage(heroic, S.whirlBolt)[0]!.t - fear.t) / 1000, 10, 11.6, "the first whirl bolt lands");
  assert.equal(new Set(bolts.map((e) => e.target)).size, bolts.length, "nobody twice");
  assert.ok(bolts.length >= 8);
  // A swing of hers, hit or miss: her tanks avoid half of them.
  const again = eventsOf(heroic.world.events, "damage").filter((e) => e.spell === SWING).concat(eventsOf(heroic.world.events, "miss").filter((e) => e.spell === SWING) as never[]).sort((a, b) => a.t - b.t).find((e) => e.source === queen(heroic).id && e.t > whirl.t);
  assert.ok(again && (again.t - fear.t) / 1000 > 19, "her next swing");
  for (const spell of [S.pact, S.swarmingShadows, S.twilightBolt]) assert.equal(cast(heroic, spell).filter((e) => e.t > fear.t && e.t < whirl.t + 9000).length, 0);
});

test("AzerothCore's own times without the Rising Gods profile", () => {
  const f = until(started("10n", 2, "azerothcore"), 32);
  between(at(f, cast(f, S.deliriousSlash)[0]!.t), 10, 12.2, "Delirious Slash");
  between(at(f, cast(f, S.pact)[0]!.t), 19.9, 20.2, "the Pact");
  between(at(f, cast(f, S.swarmingShadows)[0]!.t), 29.9, 30.3, "Swarming Shadows");
});

test("the human's first button bites the selected player while the thirst lasts, and says why it does not", () => {
  const f = until(started("10n"), 20), me = players(f).find((u) => u.cls === "mage")!, near = players(f).find((u) => u !== me && u.role !== "tank" && !hasAura(u, S.essence))!, bar = { spells: [133] } as never;
  assert.equal(biting(f.world, me), false);
  me.auras.push({ spell: S.bloodthirst, source: queen(f).id, stacks: 1, until: f.world.time + 15000 } as Unit["auras"][number]);
  assert.equal(biting(f.world, me), true);
  me.target = queen(f).id;
  assert.deepEqual(applyInputs(f.world, me, bar, [{ kind: "action", n: 1 }], []), ["SPELL_FAILED_BAD_TARGETS"]);
  me.target = near.id;
  near.pos = { x: me.pos.x + 20, y: me.pos.y };
  assert.deepEqual(applyInputs(f.world, me, bar, [{ kind: "action", n: 1 }], []), ["SPELL_FAILED_OUT_OF_RANGE"]);
  near.pos = { x: me.pos.x + 4, y: me.pos.y };
  assert.deepEqual(applyInputs(f.world, me, bar, [{ kind: "action", n: 1 }], []), []);
  assert.ok(hasAura(near, S.essence) && hasAura(me, S.essenceBiter) && !biting(f.world, me));
});

test("a shaman's Tremor Totem stands once before the fear, and its pulse takes the fear off his party", () => {
  const f = started("25h", 6), healers = ["Nimrael", "Hesparo", "Naraya"];
  const fear = 73070, lasted = new Map<string, number>(), since = new Map<number, number>();
  until(f, 134, () => {
    for (const u of players(f)) {
      const held = hasAura(u, fear);
      if (held && !since.has(u.id)) since.set(u.id, f.world.time);
      if (!held && since.has(u.id) && !lasted.has(u.name)) lasted.set(u.name, f.world.time - since.get(u.id)!);
    }
  });
  const frightened = cast(f, fear)[0]!.t;
  const totems = cast(f, 8143).filter((e) => e.t < frightened);
  assert.ok(totems.length >= 2, "at least two of the three shamans were in time");
  assert.equal(new Set(totems.map((e) => e.unit)).size, totems.length, "one totem each, not one a second");
  assert.ok(totems.every((e) => healers.includes(f.world.units[e.unit]!.name)));
  const broken = eventsOf(f.world.events, "dispel").filter((e) => e.spell === 8146);
  assert.ok(broken.length > 0);
  for (const e of broken) {
    const freed = f.world.units[e.unit]!;
    assert.equal(e.aura, fear);
    assert.ok(totems.some((x) => f.world.units[x.unit]!.group === freed.group), `${freed.name} is in a shaman's party`);
    assert.ok(lasted.get(freed.name)! < 3500, `${freed.name}'s fear lasted ${lasted.get(freed.name)} ms of 4000`);
  }
});

test("a vampire goes round the burning shadows to the one he bites, and through them only at the last", () => {
  const f = until(started("10h"), 20), [a, b] = players(f).filter((u) => u.role === "ranged") as [Unit, Unit];
  const floor = queen(f).z!;
  b.pos = { x: 4595, y: 2769 }; a.pos = { x: 4580, y: 2769 };
  // Fire on the near side of the one he bites.
  const zone = { id: 1, pos: { x: 4590, y: 2769 }, facing: 0, radius: 4, spell: S.swarmingPatch };
  a.ai.thirstSince = f.world.time;
  const round = biteSpot(f.world, a, b, false, [zone], () => floor, floor);
  assert.equal(round.hurry, false);
  assert.ok(dist(round.spot, zone.pos) > zone.radius, "clear of the fire");
  assert.ok(dist(round.spot, b.pos) <= 5.01, "within her reach");
  const free = biteSpot(f.world, a, b, false, [], () => floor, floor);
  assert.ok(dist(free.spot, a.pos) < dist(round.spot, a.pos), "without fire the near side");
  a.ai.thirstSince = f.world.time - 6000;
  const late = biteSpot(f.world, a, b, false, [zone], () => floor, floor);
  assert.deepEqual([late.hurry, late.spot], [true, free.spot], "in the last 5 s straight there");
});
