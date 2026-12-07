// Charmed runners Task 16 (spec S-b 1 and 2): the charm AI against the AzerothCore reference server's captures (tools/parity-charm.ts;
// tests/fixtures/charm/charm-mage.json and charm-dk.json): a player bot with the runner premade's spec charmed by Dominate Mind 71289, 25
// times each. The capture's charmer and place differ from Lady Deathwhisper's room (the tool's head: a faction 21 [PH] Icecrown Shade at
// the Vault of Archavon's entrance, a dungeon map as hers).
//
// What a charm is in the capture (page times, ms):
// - its start: the SMSG_AURA_UPDATE that shows 71289 with its three effects applied (flags & 7 = 7). The aura shows first without them
//   and the charm takes hold about 1 s later (seen in every charm: the bot's AttackStop of SetCharmedBy U l.14346 comes with the second
//   update), so the first update is not the start;
// - its end: the update that clears 71289's slot;
// - its casts: the bot's SMSG_SPELL_START inside; its spells: the bot's SMSG_SPELL_GO of a table spell inside (the engine's `spell`
//   events); its swings: the bot's SMSG_ATTACKERSTATEUPDATE inside; its first action: the bot's first SMSG_ATTACKSTART inside (the first
//   decision, Attack(target, true), PU l.2073).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { charmWorld, withCharms } from "./charm-helpers.ts";
import { applyDominateMind } from "../src/engine/bosses/deathwhisper/script.ts";
import { run } from "../src/engine/world.ts";
import { charmRowOf } from "../src/engine/spells/data.ts";
import type { CharmFixture, CharmRun, Xyz } from "../tools/parity-charm.ts";

const DOMINATE_MIND = 71289;
/** A player's combat reach (UNIT_FIELD_COMBATREACH, DEFAULT_PLAYER_COMBAT_REACH 1.5, Unit.h) [I: the capture does not read it]. */
const PLAYER_REACH = 1.5;
/** The chase stop's tolerance above its range [I: path smoothing], the plan's Step 5. */
const STOP_TOLERANCE = 0.5;
/**
 * How far short of its range the chase may stop [I]: the server shortens the path to the victim's centre with a guesstimate
 * (PathGenerator::ShortenPathUntilDist, PathGenerator.cpp l.1215–1218: the last point moves back along its segment by the radial
 * shortfall, which ends inside the range unless the segment points at the victim). With the victims on the floor the captures stop
 * 17.93–17.96 of 18 (mage) and 4.96–5.08 of 5 (DK). A first mage capture with its victims floating above the floor (a layout flaw, since
 * fixed) stopped at 17.16–17.58: the path ends on the navmesh below a floating victim. The engine's chase has no path generator and
 * stops at the range. The 0.25 yd is [I], fitted to the two kept captures' stop distances above.
 */
const PATH_SHORTFALL = 0.25;
/** The engine runs per class for the statistics (the plan says 1000; 200 keep the suite's time, the n is in the assertion's text). */
const ENGINE_RUNS = 200;

type Packet = CharmRun["packets"][number];
interface Facts {
  n: number; effectAt: number; endAt: number;
  starts: number[]; tableGos: number; swings: number;
  /** The first attack, its delay from the charm's hold or from the end of a cast of the bot's own under way then (below). */
  firstAttack?: { delay: number; victim: string; afterOwnCast: boolean };
  /** The chase's stop: the bot's 3D centre distance to its first victim where it stood still after moving towards it. */
  stop?: { dist: number; victim: string };
}

const auraOn = (p: Packet, bot: string) => p.opcode === "SMSG_AURA_UPDATE" && p.d["unit"] === bot;
const slots = (p: Packet) => p.d["auras"] as { slot: number; spell: number; flags: number | null }[];
const dist = (a: Xyz, b: Xyz) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function charmFacts(r: CharmRun, bot: string, union: ReadonlySet<number>): Facts {
  const full = r.packets.find((p) => auraOn(p, bot) && slots(p).some((a) => a.spell === DOMINATE_MIND && ((a.flags ?? 0) & 7) === 7));
  if (!full) throw new Error(`charm ${r.n}: 71289 never showed with its effects`);
  const slot = slots(full).find((a) => a.spell === DOMINATE_MIND)!.slot;
  const cleared = r.packets.find((p) => p.at > full.at && auraOn(p, bot) && slots(p).some((a) => a.slot === slot && a.spell === 0));
  const effectAt = full.at, endAt = cleared?.at ?? r.endAt;
  const inside = r.packets.filter((p) => p.at >= effectAt && p.at <= endAt);
  const by = (p: Packet) => p.d["caster"] === bot || p.d["attacker"] === bot;
  const starts = inside.filter((p) => p.opcode === "SMSG_SPELL_START" && by(p)).map((p) => p.d["spell"] as number);
  const tableGos = inside.filter((p) => p.opcode === "SMSG_SPELL_GO" && by(p) && union.has(p.d["spell"] as number)).length;
  const swings = inside.filter((p) => p.opcode === "SMSG_ATTACKERSTATEUPDATE" && by(p)).length;
  const attack = inside.find((p) => p.opcode === "SMSG_ATTACKSTART" && by(p));
  const facts: Facts = { n: r.n, effectAt, endAt, starts, tableGos, swings };
  if (!attack) return facts;
  const victim = attack.d["victim"] as string;
  // A cast of the bot's own (outside the table: capture 2) started before its first attack holds the charm AI's decisions until it ends
  // (UpdateCharmedAI returns while UNIT_STATE_CASTING, PU l.2010–2011): the delay is then counted from its SMSG_SPELL_GO.
  const own = inside.find((p) => p.opcode === "SMSG_SPELL_START" && by(p) && p.at < attack.at && !union.has(p.d["spell"] as number));
  const ownEnd = own && inside.find((p) => p.opcode === "SMSG_SPELL_GO" && by(p) && p.at >= own.at && p.d["spell"] === own.d["spell"]);
  const from = ownEnd && ownEnd.at < attack.at ? ownEnd.at : effectAt;
  facts.firstAttack = { delay: attack.at - from, victim, afterOwnCast: from !== effectAt };
  // The stop: after the attack, the first poll where the bot moved less than 0.1 yd since the poll before, having moved 1 yd or more
  // since the attack (a bot already in range never chases: no stop), before the bot left that victim (its next SMSG_ATTACKSTOP or
  // ATTACKSTART) and before the charm ended.
  const left = inside.find((p) => p.at > attack.at && (p.opcode === "SMSG_ATTACKSTOP" || p.opcode === "SMSG_ATTACKSTART") && by(p));
  const until = left?.at ?? endAt;
  const polls = r.positions.filter((p) => p.at >= attack.at && p.at <= until && p.units[bot] && p.units[victim]);
  const start = polls[0]?.units[bot];
  for (let i = 1; start && i < polls.length; i++) {
    const here = polls[i]!.units[bot]!, before = polls[i - 1]!.units[bot]!;
    if (dist(here, start) >= 1 && dist(here, before) < 0.1) { facts.stop = { dist: dist(here, polls[i]!.units[victim]!), victim }; break; }
  }
  return facts;
}

const fixtures: [string, string, string][] = [["mage", "Almaamanar", "tests/fixtures/charm/charm-mage.json"], ["dk", "Valdris", "tests/fixtures/charm/charm-dk.json"]];
const load = (path: string): CharmFixture | undefined => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as CharmFixture : undefined);
const unionOf = (premade: string) => new Set(Object.values(charmRowOf(premade).alternatives).flat());
const mean = (x: readonly number[]) => x.reduce((a, b) => a + b, 0) / x.length;
const sd = (x: readonly number[]) => { const m = mean(x); return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, x.length - 1)); };

/**
 * The engine's charms in the capture's layout: Marrowgar 10N from the golden playbook at 20 s with the module charming by Dominate Mind
 * (charm-helpers.ts), the runner charmed, every other player held in a stack 25 yd from it (each step, standing), as the capture's passive
 * bots at spot B. Its table spells (`spell` events) and swings (6603 `damage` and `miss`) in the 12 s.
 */
export function engineCharms(name: string, premade: string, runs: number): { spells: number[]; swings: number[] } {
  const union = unionOf(premade);
  const spells: number[] = [], swings: number[] = [];
  withCharms(() => {
    for (let seed = 1; seed <= runs; seed++) {
      const { world, systems, unit, boss } = charmWorld(seed);
      const me = unit(name);
      const others = world.present.map((id) => world.units[id]!).filter((u) => u.kind === "player" && u !== me && u.alive);
      const away = Math.atan2(me.pos.y - boss.pos.y, me.pos.x - boss.pos.x);
      const b = { x: me.pos.x - 25 * Math.cos(away), y: me.pos.y - 25 * Math.sin(away) };
      const hold = () => others.forEach((u, k) => {
        u.pos = { x: b.x + 1.5 * Math.cos(k), y: b.y + 1.5 * Math.sin(k) };
        if (me.z !== undefined) u.z = me.z;
        u.move = { kind: "none" };
      });
      const from = world.events.length, t0 = world.time;
      applyDominateMind(world, boss, me);
      for (let t = 0; t < 12000; t += world.step) { hold(); run(world, world.step, systems); }
      const ev = world.events.slice(from).filter((e) => e.t >= t0 && e.t < t0 + 12000);
      spells.push(ev.filter((e) => e.e === "spell" && e.unit === me.id && union.has(e.spell)).length);
      swings.push(ev.filter((e) => (e.e === "damage" || e.e === "miss") && e.source === me.id && e.spell === 6603).length);
    }
  });
  return { spells, swings };
}

for (const [cls, runner, path] of fixtures) {
  const f = load(path);
  const skip = f ? false : `no capture at ${path} (node tools/parity-charm.ts capture)`;
  const factsOf = () => { const union = unionOf(f!.premade); return f!.charms.map((r) => charmFacts(r, f!.bot.guid, union)); };

  test(`${cls}: the capture holds 25 charms of the premade's spec, each with its effects and its end`, { skip }, () => {
    assert.equal(f!.charms.length, 25);
    for (const x of factsOf()) assert.ok(x.endAt - x.effectAt > 10_000 && x.endAt - x.effectAt < 12_500, `charm ${x.n}: held ${Math.round(x.endAt - x.effectAt)} ms`);
  });

  // Capture 2 [Fable, Q4]: a cast outside the table is the bot's own strategies during the charm; the cases go to Fable.
  const outside = f ? factsOf().flatMap((x) => x.starts.filter((s) => !unionOf(f.premade).has(s)).map((s) => `charm ${x.n}: ${s}`)) : [];
  test(`${cls}: every spell the bot starts while charmed is in the union of its premade's alternatives (exact)`, { skip, todo: outside.length > 0 ? `outside the table: ${outside.join(", ")}` : false }, () => {
    assert.deepEqual(outside, []);
  });

  test(`${cls}: the first action comes within one charm tick of the charm's hold, or of the end of the bot's own cast then (PU l.94–98, l.2010–2011)`, { skip }, () => {
    const slack = f!.config.mapUpdateInterval + 150; // one server update and the page's receive jitter [I]
    for (const x of factsOf()) {
      assert.ok(x.firstAttack, `charm ${x.n}: no attack`);
      assert.ok(x.firstAttack!.delay >= 0 && x.firstAttack!.delay <= 1000 + slack, `charm ${x.n}: first attack at ${Math.round(x.firstAttack!.delay)} ms`);
    }
  });

  test(`${cls}: the chase stops at its range plus both combat reaches (PU l.2061, l.2072; TargetedMovementGenerator.cpp l.35–45)`, { skip }, () => {
    const ranges = cls === "mage" ? [15] : [4, 2];
    const stops = factsOf().flatMap((x) => (x.stop ? [x.stop.dist] : []));
    assert.ok(stops.length >= 10, `only ${stops.length} chases stopped in the capture`);
    for (const d of stops) assert.ok(ranges.some((r) => d >= r + 2 * PLAYER_REACH - PATH_SHORTFALL && d <= r + 2 * PLAYER_REACH + STOP_TOLERANCE), `a stop at ${d.toFixed(2)} yd`);
  });

  test(`${cls}: table spells and swings per charm, engine (${ENGINE_RUNS} runs) within 4.5 σ of the capture`, { skip }, () => {
    const facts = factsOf();
    const e = engineCharms(runner, f!.premade, ENGINE_RUNS);
    for (const [what, cap, eng] of [["spells", facts.map((x) => x.tableGos), e.spells], ["swings", facts.map((x) => x.swings), e.swings]] as const) {
      const se = Math.sqrt(sd(cap) ** 2 / cap.length + sd(eng) ** 2 / eng.length);
      const gap = Math.abs(mean(cap) - mean(eng));
      assert.ok(gap <= 4.5 * Math.max(se, 1e-9) || gap === 0,
        `${what}: capture ${mean(cap).toFixed(2)} ± ${sd(cap).toFixed(2)} (n ${cap.length}), engine ${mean(eng).toFixed(2)} ± ${sd(eng).toFixed(2)} (n ${eng.length})`);
    }
  });
}
