// 17 Dec 2026, the guardians in the bot rotations: the live server/rotations files of the Enhancement Shaman (Feral Spirit 51533), the
// Fire Mage (Mirror Image 55342), the Shadow Priest (Shadowfiend 34433) and the Balance Druid (Force of Nature 33831), each with its
// sources in the file. The tests run with the frozen golden rotations (--conditions=reference-rotations), so each fight here passes the
// live file of its spec. A bot at Saurfang 10N casts the guardian spell and the guardians hurt the boss.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadRotation, type ResolvedRotation } from "../src/engine/rotation.ts";
import { ROTATIONS } from "../src/engine/rotations.ts";
import { ROTATION_SPELLS, specKeyOf } from "../src/engine/character/specs.ts";
import { buildScenario } from "../src/engine/scenario.ts";
import { run } from "../src/engine/world.ts";
import { raidOf, withStandIn } from "../src/engine/raid.ts";
import type { Unit, World } from "../src/engine/types.ts";
import { holds, withCharms } from "./charm-helpers.ts";
import { REFERENCE_ROTATIONS } from "./reference-rotations.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { setAim } from "../src/engine/casters.ts";
import { stopAttack } from "../src/engine/spells/swing.ts";
import { isImmuneToSpell } from "../src/engine/spells/immunity.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { bots } from "../src/engine/bots.ts";
import { marrowgarHazards } from "../src/engine/bosses/marrowgar/script.ts";

const live = (file: string): ResolvedRotation => loadRotation(JSON.parse(readFileSync(`server/rotations/${file}.json`, "utf8")));
const ids = (r: ResolvedRotation): string[] => r.entries.map((e) => e.id);

test("the guardian entries stand where their guides put them, with their names in the spec's spell table", () => {
  assert.equal(ROTATION_SPELLS["shaman:melee"]!.feralSpirit, 51533);
  assert.equal(ROTATION_SPELLS["mage:ranged"]!.mirrorImage, 55342);
  assert.equal(ROTATION_SPELLS["priest:ranged"]!.shadowfiend, 34433);
  assert.equal(ROTATION_SPELLS["druid:ranged"]!.forceOfNature, 33831);
  // Warcraft Tavern's Enhancement opener: Flame Shock, the totems, Feral Spirit, then Stormstrike; on cooldown after.
  const enh = ids(live("enhancement-shaman"));
  assert.equal(enh.indexOf("feral-spirit"), enh.indexOf("lightning-shield") + 1);
  // wowtbc.gg's Fire opener casts Mirror Image first.
  const fire = ids(live("fire-mage"));
  assert.ok(fire.indexOf("mirror-image") < fire.indexOf("fireball"));
  // The guide's author on Warcraft Tavern: Shadowfiend at the start of the fight, after the DoTs of the opener.
  const shadow = ids(live("shadow-priest"));
  assert.equal(shadow.indexOf("shadowfiend"), shadow.indexOf("devouring-plague") + 1);
  // wowtbc.gg's Balance opener: Faerie Fire, then Force of Nature.
  assert.deepEqual(ids(live("balance-druid")).slice(0, 2), ["faerie-fire", "force-of-nature"]);
});

/** Saurfang 10N on Rising Gods' profile with the live rotation of `file`, `ms` from the start (the pull comes 10 s in); a stand-in of `spec` when the default raid holds none. */
function fight(spec: string, file: string, ms: number): { world: World; bot: Unit; boss: Unit } {
  const book = JSON.parse(readFileSync("server/playbooks/saurfang.json", "utf8"));
  const [cls, role] = spec.split(":") as [string, string];
  const raid = withStandIn(raidOf(book, { tank: true }), cls, role as never);
  const name = raid.find((m) => specKeyOf(m) === spec)!.name;
  const { world, systems } = buildScenario({ seed: 1, start: "pull", difficulty: "10n", profile: "rising-gods", playbook: { ...book, raid: [...raid] }, rotations: { ...ROTATIONS, [spec]: live(file) } });
  run(world, ms, systems);
  return { world, bot: world.units.find((u) => u.name === name)!, boss: world.units.find((u) => u.kind === "boss")! };
}

/** Each guardian of `owner` named `name` and its damage at `boss` (melee and spells). */
function guardianDamage(world: World, owner: Unit, name: string, boss: Unit): { count: number; damage: number } {
  const mine = new Set(world.units.filter((u) => u.owner === owner.id && u.name === name).map((u) => u.id));
  let damage = 0;
  for (const e of world.events) if (e.e === "damage" && e.unit === boss.id && mine.has(e.source)) damage += e.amount;
  return { count: mine.size, damage };
}
const cast = (world: World, bot: Unit, spell: number) => world.events.find((e) => e.e === "spell" && e.unit === bot.id && e.spell === spell);

test("Enhancement: Feral Spirit early in the fight; the two wolves leap to Saurfang and hurt him", () => {
  const { world, bot, boss } = fight("shaman:melee", "enhancement-shaman", 25_000);
  assert.ok(cast(world, bot, 51533), "Feral Spirit cast");
  const wolves = guardianDamage(world, bot, "Spirit Wolf", boss);
  assert.equal(wolves.count, 2);
  assert.ok(wolves.damage > 0, "the wolves hit Saurfang");
});

test("Fire: Mirror Image at the pull; the images' Frostbolts hit Saurfang without their snare (he is immune to it)", () => {
  const { world, bot, boss } = fight("mage:ranged", "fire-mage", 30_000);
  assert.ok(cast(world, bot, 55342), "Mirror Image cast");
  const images = guardianDamage(world, bot, "Mirror Image", boss);
  assert.equal(images.count, 3);
  assert.ok(images.damage > 0, "the images hit Saurfang");
  assert.ok(world.events.some((e) => e.e === "damage" && e.unit === boss.id && e.spell === 59638), "a Frostbolt 59638 landed");
  assert.ok(!boss.auras.some((a) => a.spell === 59638), "no Frostbolt snare on the boss");
});

test("Shadow: Shadowfiend at the start of the fight; it attacks Saurfang with its owner", () => {
  const { world, bot, boss } = fight("priest:ranged", "shadow-priest", 20_000);
  assert.ok(cast(world, bot, 34433), "Shadowfiend cast");
  const fiend = guardianDamage(world, bot, "Shadowfiend", boss);
  assert.equal(fiend.count, 1);
  assert.ok(fiend.damage > 0, "the Shadowfiend hits Saurfang");
});

test("Balance: Force of Nature at Saurfang's position (the target's place for a ground spell); the treants hurt him", () => {
  const { world, bot, boss } = fight("druid:ranged", "balance-druid", 20_000);
  const e = cast(world, bot, 33831) as { at?: { x: number; y: number } } | undefined;
  assert.ok(e, "Force of Nature cast");
  assert.ok(e!.at, "a ground point");
  const treants = guardianDamage(world, bot, "Treant", boss);
  assert.equal(treants.count, 3);
  assert.ok(treants.damage > 0, "the treants hit Saurfang");
});

// Deathwhisper 25N, seed 1 (the sweep of 17 Dec 2026): Yegos, dominated, cyclones his own treant. Under the charm his faction is the
// charmer's (SetCharmedBy U l.14377–14378) and the treant keeps his old one (TempSummon::InitStats), so it is an enemy to him
// (GetReactionTo U l.6894–6960). Cyclone's stun and school immunity on a pet or guardian: auras.ts applyAura, immunity.ts auraImmune.
test("a charmed Balance Druid's Cyclone at his own treant: the treant is stunned, immune to every school, and swings nothing", () => withCharms(() => {
  // charm-helpers.ts charmWorld's raid with Yegos on the runner (his live rotation casts Force of Nature at the pull).
  const playbook = JSON.parse(readFileSync("tests/golden/marrowgar.playbook.json", "utf8"));
  const { world, systems } = buildScenario({ profile: "azerothcore", seed: 1, start: "pull", difficulty: "10n", playbook, rotations: { ...REFERENCE_ROTATIONS, "druid:ranged": live("balance-druid") } });
  run(world, 20_000, systems);
  const quiet = systems.filter((s) => s !== bots && s !== marrowgarHazards);
  const boss = world.units.find((u) => u.kind === "boss")!;
  const yegos = world.units.find((u) => u.name === "Yegos")!;
  const state = casterState(yegos)!;
  const treant = world.units.find((u) => u.alive && u.owner === yegos.id && u.name === "Treant")!;
  assert.ok(treant, "a treant of his");
  applyDominateMind(world, boss, yegos);
  stopAttack(yegos);
  setAim(yegos, { hold: "charmed" });
  state.cooldowns = {}; state.gcd = {};
  treant.pos = { x: yegos.pos.x + 8, y: yegos.pos.y };
  if (yegos.z !== undefined) treant.z = yegos.z;
  requestCast(yegos, { spell: 33786, target: treant.id }, world.time);
  run(world, 1700, quiet);
  assert.ok(holds(treant, 33786), "Cyclone on the treant");
  assert.ok(isImmuneToSpell(world, treant, spellInfo(48461), boss), "immune to Wrath (nature) from the boss");
  const from = world.events.length;
  run(world, 3000, quiet);
  assert.equal(world.events.slice(from).filter((e) => e.e === "damage" && e.source === treant.id).length, 0, "no swing while cycloned");
}));
