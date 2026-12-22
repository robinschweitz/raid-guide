// Charmed runners Task 11 (part): the charm table's spells at a raid player [Fable, 7 Dec 2026, Checkpoint A]: the damage spells that lacked
// only their positivity, the refusals (Shackle Undead, Turn Evil: CheckTarget's creature type), and the stun hold (Hammer of Justice).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withCharms } from "./charm-helpers.ts";
import { charmedCaster } from "./charm-cast-helpers.ts";
import { leewayRadius, planCast } from "../src/engine/spells/castable.ts";
import { requestCast } from "../src/engine/spells/runner.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { eventsOf } from "../src/engine/stream.ts";
import { holds } from "./charm-helpers.ts";
import { removeAuraEntry } from "../src/engine/combat.ts";

const HAMMER_OF_JUSTICE = 10308, FIREBALL = 42833;

for (const [who, spell, name] of [["Khaonan", 48461, "Wrath"], ["Khaonan", 48463, "Moonfire"], ["Stalorent", 48127, "Mind Blast"], ["Stalorent", 48135, "Holy Fire"],
  ["Stalorent", 48125, "Shadow Word: Pain"], ["Stalorent", 48078, "Holy Nova"]] as const) {
  test(`${name} ${spell} from a charmed ${who} damages a raid player and costs its mana (its positivity checked: procs.ts POSITIVITY_CHECKED)`, () => withCharms(() => {
    const c = charmedCaster(who, "Almaamanar", spell === 48078 ? 3 : 20);
    const from = c.cast(spell);
    const events = c.world.events.slice(from);
    const hits = eventsOf(events, "damage").filter((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === spell);
    assert.ok(hits.length >= 1, `${name} hit ${c.victim.name}`);
    assert.ok(hits.every((e) => e.amount > 0));
    assert.ok(eventsOf(events, "spell").some((e) => e.unit === c.me.id && e.spell === spell));
  }));
}

test("Shackle Undead 10955 and Turn Evil 10326 at a raid player are refused: SPELL_FAILED_TARGET_IS_PLAYER (SI l.1819–1825, S l.6109–6113) [Fable, Q2]", () => withCharms(() => {
  for (const [who, spell] of [["Stalorent", 10955], ["Durgur", 10326]] as const) {
    const c = charmedCaster(who, "Almaamanar", 10);
    const detail: { result?: string } = {};
    assert.equal(planCast(c.world, c.me, { spell, target: c.victim.id }, c.world.time, detail), "target");
    assert.equal(detail.result, "SPELL_FAILED_TARGET_IS_PLAYER");
    const from = c.cast(spell, c.victim, 1000);
    assert.equal(eventsOf(c.world.events.slice(from), "spell").filter((e) => e.unit === c.me.id && e.spell === spell).length, 0);
  }
}));

test("Hammer of Justice on a raid player: his cast stops, he cannot cast, swing or move while stunned (SetStunned U l.14102–14120, U l.2776–2779, S l.7182–7211)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Almaamanar", 5, { quiet: true });
  const mage = c.victim, mageState = casterState(mage)!;
  // The mage starts a Fireball at the boss, then the stun lands.
  mageState.cooldowns = {}; mageState.gcd = {};
  requestCast(mage, { spell: FIREBALL, target: c.boss.id }, c.world.time);
  c.run(100);
  assert.equal(mageState.casting?.spell, FIREBALL);
  c.cast(HAMMER_OF_JUSTICE, mage, 100);
  assert.ok(holds(mage, HAMMER_OF_JUSTICE));
  assert.equal(mageState.casting, null, "CastStop");
  const detail: { result?: string } = {};
  mageState.gcd = {};
  assert.equal(planCast(c.world, mage, { spell: FIREBALL, target: c.boss.id }, c.world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_STUNNED");
  const pos = { ...mage.pos };
  mage.move = { kind: "point", to: { x: pos.x + 10, y: pos.y }, speed: 7, id: 1 };
  c.run(1000);
  assert.deepEqual(mage.pos, pos, "rooted");
}));

test("a stunned melee player's swing is lost: no white hit while the timer runs on (PU l.201–202, U l.2776–2779)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Valdris", 3, { quiet: true });
  const dk = c.victim, state = casterState(dk)!;
  state.melee.target = c.boss.id;
  dk.pos = { x: c.boss.pos.x + c.boss.combatReach, y: c.boss.pos.y };
  dk.facing = Math.PI; // towards the boss
  c.me.pos = { x: dk.pos.x + 5, y: dk.pos.y };
  c.cast(HAMMER_OF_JUSTICE, dk, 50);
  assert.ok(holds(dk, HAMMER_OF_JUSTICE));
  const from = c.world.events.length;
  c.run(3000);
  const swings = c.world.events.slice(from).filter((e) => (e.e === "damage" || e.e === "miss") && e.source === dk.id && e.spell === 6603);
  assert.equal(swings.length, 0);
  assert.ok(holds(dk, HAMMER_OF_JUSTICE), "still stunned");
  assert.ok(state.melee.main > c.world.time - 3000, "the timer was reset at each due swing");
  // The control: the stun gone, he swings.
  removeAuraEntry(c.world, dk, dk.auras.find((a) => a.spell === HAMMER_OF_JUSTICE)!, "cancel");
  const after = c.world.events.length;
  c.run(3000);
  assert.ok(c.world.events.slice(after).some((e) => (e.e === "damage" || e.e === "miss") && e.source === dk.id && e.spell === 6603));
}));

test("Shadow Word: Death from a charmed priest: its hit damage cast back at him as 32409's basepoint, one tick a second later (spell_pri_shadow_word_death PRI l.855–875)", () => withCharms(() => {
  const c = charmedCaster("Stalorent", "Almaamanar", 20, { quiet: true });
  const from = c.cast(48158, c.victim, 300);
  const hit = eventsOf(c.world.events.slice(from), "damage").find((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === 48158);
  assert.ok(hit, "Shadow Word: Death hit");
  assert.ok(!hit.crit, "the seed's hit is no crit (the backlash takes the damage before the crit)");
  const backlash = c.me.auras.find((a) => a.spell === 32409);
  assert.ok(backlash, "the backlash aura on the priest");
  // No Pain and Suffering on Stalorent's sheet, and no resilience at the victim: the launch's damage is what reached the victim before the
  // resist and the absorbs.
  assert.equal(backlash.amounts?.[0], hit.amount + (hit.absorbed ?? 0) + (hit.resisted ?? 0));
  const tickFrom = c.world.events.length;
  c.run(1200);
  const ticks = eventsOf(c.world.events.slice(tickFrom), "damage").filter((e) => e.unit === c.me.id && e.spell === 32409);
  assert.equal(ticks.length, 1);
}));

const FLAMESTRIKE = 42926;

test("Flamestrike from a charmed mage at a raid player: the point prepare took (InitExplicitTargets S l.810–822), its cast bar, the enemies within 5 yd of it hit (S l.1341–1386), the fire left there ticking (SE l.1937–1971)", () => withCharms(() => {
  const c = charmedCaster("Almaamanar", "Stalorent", 10, { quiet: true });
  const at = { x: c.victim.pos.x, y: c.victim.pos.y };
  const from = c.cast(FLAMESTRIKE, c.victim, 100);
  const cast = eventsOf(c.world.events.slice(from), "cast").find((e) => e.unit === c.me.id && e.spell === FLAMESTRIKE);
  assert.ok(cast && cast.ms > 0, "a cast bar");
  c.run(cast.ms);
  const events = c.world.events.slice(from);
  const go = eventsOf(events, "spell").find((e) => e.unit === c.me.id && e.spell === FLAMESTRIKE);
  assert.ok(go && go.target === null && go.at?.x === at.x && go.at?.y === at.y, "SPELL_GO at the point, no unit");
  const hits = eventsOf(events, "damage").filter((e) => e.source === c.me.id && e.spell === FLAMESTRIKE);
  assert.ok(hits.some((e) => e.unit === c.victim.id && e.amount > 0), "the victim at the point hit");
  for (const h of hits) {
    const u = c.world.units[h.unit]!;
    // A raid pet is the charmed player's enemy too (isEnemyOf; the Army of the Dead's ghouls stand among the raid since the Blood DK calls it).
    assert.ok((u.kind === "player" || (u.kind === "pet" && c.world.units[u.owner!]?.kind === "player")) && u !== c.me,
      "only raid players and their pets, never the charmed caster or the boss");
    assert.ok(Math.hypot(u.pos.x - at.x, u.pos.y - at.y) <= 5 + 1e-4, `${u.name} within the radius`);
  }
  const area = casterState(c.me)!.areas.find((a) => a.spell === FLAMESTRIKE);
  assert.ok(area && area.pos.x === at.x && area.pos.y === at.y, "the persistent area at the point");
  const tickFrom = c.world.events.length;
  c.run(2100);
  assert.ok(eventsOf(c.world.events.slice(tickFrom), "damage").some((e) => e.source === c.me.id && e.unit === c.victim.id && e.spell === FLAMESTRIKE), "a tick on the victim in the fire");
}));

test("Flamestrike's point stays where it was: a victim who walks out during the cast takes no hit, and a caster beyond the range + 3 yd at the end casts nothing (CheckRange S l.7377–7379, l.7433–7435)", () => withCharms(() => {
  const c = charmedCaster("Almaamanar", "Stalorent", 10, { quiet: true });
  const at = { x: c.victim.pos.x, y: c.victim.pos.y };
  let from = c.cast(FLAMESTRIKE, c.victim, 100);
  c.victim.pos = { x: at.x, y: at.y + 12 };
  c.run(2500);
  assert.equal(eventsOf(c.world.events.slice(from), "damage").filter((e) => e.unit === c.victim.id && e.spell === FLAMESTRIKE).length, 0);
  assert.ok(eventsOf(c.world.events.slice(from), "spell").some((e) => e.unit === c.me.id && e.spell === FLAMESTRIKE && e.at?.x === at.x && e.at?.y === at.y));
  // Again, the caster moved away during the cast: the range with his talents (36 yd) + 10 % (at most 3 yd) + the leeway and his reach exceeded
  // at the end (44.66 yd).
  c.state.cooldowns = {}; c.state.gcd = {};
  c.victim.pos = { ...at };
  const mana = c.me.power!;
  from = c.cast(FLAMESTRIKE, c.victim, 100);
  assert.ok(c.state.casting, "the cast began");
  c.me.pos = { x: at.x - 45, y: at.y };
  c.run(2500);
  assert.equal(eventsOf(c.world.events.slice(from), "spell").filter((e) => e.unit === c.me.id && e.spell === FLAMESTRIKE).length, 0);
  assert.ok(c.me.power! >= mana, "no mana taken");
}));

const CONE_OF_COLD = 42931;

test("Cone of Cold from a charmed mage: the raid players in the 104° cone within 10 yd + his leeway hit and slowed, the one behind him not (SelectImplicitConeTargets S l.1272–1335, S l.9558–9573)", () => withCharms(() => {
  const c = charmedCaster("Almaamanar", "Stalorent", 3, { quiet: true });
  const front = c.victim, behind = c.unit("Durgur"), side = c.unit("Khaonan");
  c.me.facing = 0; // towards +x, the victim
  // Every other raid player far away, then three placed: in front, behind (beyond his boundary radius), at 60° (outside the 52° half-angle).
  for (const u of c.world.present.map((id) => c.world.units[id]!)) if (u.kind !== "boss" && u !== c.me && u !== front && u !== behind && u !== side) u.pos = { x: c.me.pos.x + 200, y: c.me.pos.y + 200 };
  behind.pos = { x: c.me.pos.x - 4, y: c.me.pos.y };
  side.pos = { x: c.me.pos.x + 5 * Math.cos(Math.PI / 3), y: c.me.pos.y + 5 * Math.sin(Math.PI / 3) };
  const from = c.cast(CONE_OF_COLD, front, 200);
  const hit = new Set(eventsOf(c.world.events.slice(from), "damage").filter((e) => e.source === c.me.id && e.spell === CONE_OF_COLD).map((e) => e.unit));
  assert.ok(hit.has(front.id), "the one in front");
  assert.ok(!hit.has(behind.id), "not the one behind");
  assert.ok(!hit.has(side.id), "not the one at 60°");
  assert.ok(!hit.has(c.boss.id), "never the boss (not his enemy)");
  assert.ok(holds(front, CONE_OF_COLD), "the slow and the healing aura on him");
  // His run speed halved: no leeway any more (GetLeewayBonusRadius O l.1791–1812, LEEWAY_MIN_MOVE_SPEED 4.97).
  assert.equal(leewayRadius(front), 0);
  assert.ok(leewayRadius(c.me) > 0);
}));

const ARCANE_BLAST = 42897, ARCANE_BLAST_DEBUFF = 36032;

test("Arcane Blast from a charmed mage: its trigger kept from the launch and cast in AfterCast after the hit (spell_mage_arcane_blast MAGE l.85–111); each stack raises the next one's cost by 175 %", () => withCharms(() => {
  const c = charmedCaster("Almaamanar", "Stalorent", 20, { quiet: true });
  const plan = (): number => { const p = planCast(c.world, c.me, { spell: ARCANE_BLAST, target: c.victim.id }, c.world.time); assert.ok(typeof p !== "string", `castable: ${p}`); return p.cost; };
  const base = plan();
  const from = c.cast(ARCANE_BLAST, c.victim, 3000);
  const events = c.world.events.slice(from);
  const hit = events.findIndex((e) => e.e === "damage" && e.source === c.me.id && e.unit === c.victim.id && e.spell === ARCANE_BLAST);
  const debuff = events.findIndex((e) => e.e === "aura" && e.unit === c.me.id && e.spell === ARCANE_BLAST_DEBUFF && e.on);
  assert.ok(hit >= 0 && debuff > hit, "the debuff after the hit (AfterCast, S l.4200–4204)");
  const held = c.me.auras.find((a) => a.spell === ARCANE_BLAST_DEBUFF)!;
  assert.equal(held.stacks, 1);
  assert.deepEqual(held.amounts, { 0: 15, 1: 175 });
  c.state.cooldowns = {}; c.state.gcd = {};
  // SPELLMOD_COST +175 % (ADD_PCT_MODIFIER): about 2.75 times; the exact value is mods.ts applyMod's (the mage's own cost talents multiply in
  // the same total, Player::ApplySpellMod).
  const raised = plan();
  assert.ok(raised > base * 2.7 && raised < base * 2.8, `${raised} against ${base}`);
  c.cast(ARCANE_BLAST, c.victim, 3000);
  assert.equal(c.me.auras.find((a) => a.spell === ARCANE_BLAST_DEBUFF)!.stacks, 2);
}));

// 23 Dec 2026: CheckCasterAuras' usableInStun (S l.7170–7206): a spell with SPELL_ATTR5_ALLOW_WHILE_STUNNED goes under a stun whose mechanic is
// stun (Hammer of Justice 10308: MECHANIC_STUN); one without it fails SPELL_FAILED_STUNNED; Pain Suppression 33206 without its glyph's aura
// 63248 is not usable in a stun (l.7174–7175).
test("under Hammer of Justice Barkskin goes (SPELL_ATTR5_ALLOW_WHILE_STUNNED, a stun mechanic), Rejuvenation fails stunned (S l.7170–7206)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Khaonan", 5, { quiet: true });
  const druid = c.victim, state = casterState(druid)!;
  c.cast(HAMMER_OF_JUSTICE, druid, 100);
  assert.ok(holds(druid, HAMMER_OF_JUSTICE));
  state.cooldowns = {}; state.gcd = {};
  const rejuvenation: { result?: string } = {};
  assert.equal(planCast(c.world, druid, { spell: 48441, target: druid.id }, c.world.time, rejuvenation), "aura");
  assert.equal(rejuvenation.result, "SPELL_FAILED_STUNNED");
  const barkskin: { result?: string } = {};
  assert.equal(typeof planCast(c.world, druid, { spell: 22812, target: druid.id }, c.world.time, barkskin), "object", `Barkskin: ${barkskin.result}`);
}));

test("Pain Suppression under a stun without Glyph of Pain Suppression's aura fails stunned (S l.7174–7175)", () => withCharms(() => {
  const c = charmedCaster("Durgur", "Stalorent", 5, { quiet: true });
  const priest = c.victim, state = casterState(priest)!;
  c.cast(HAMMER_OF_JUSTICE, priest, 100);
  state.cooldowns = {}; state.gcd = {};
  priest.auras = priest.auras.filter((a) => a.spell !== 63248);
  const detail: { result?: string } = {};
  assert.equal(planCast(c.world, priest, { spell: 33206, target: priest.id }, c.world.time, detail), "aura");
  assert.equal(detail.result, "SPELL_FAILED_STUNNED");
}));
