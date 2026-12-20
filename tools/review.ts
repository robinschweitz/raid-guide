// The combo trainer's review headless (stage T2, docs/superpowers/specs/2026-12-07-combo-trainer-design.md "The review"): a human's
// attempt, its review and the bot baseline on the same seed, printed; with --follow the check that agreement is near 100 % and the output
// near the bot's [I: at least 95 %, within 10 %; the scripted human presses at step times, the bot decides at exact ms]. The thresholds
// are a check of this tool, not a grade of the human [Fable, 7 Dec 2026, T2 plan Q7]: a miss is reported as a finding, never tuned away.
//   node tools/review.ts --playbook server/playbooks/dummy.json --slot mt [--cls deathknight] --seed 7 --seconds 120 --follow
//   [--start pull] [--difficulty 10n]
// --follow (T2 plan Q7, [Fable, 7 Dec 2026]): each step after the countdown he presses the advised `now` spell through the client's path (inputs.ts
// applyInputs), first selecting a friendly target by a raid frame's click when it is not his selection (a self entry needs none); he walks
// to his plan's spot (movement.ts movePoint at his run speed) when outside its leash and not casting, and presses nothing while a walk
// runs. The attempt ends at --seconds, the fight's end or his death. Without --follow he stands and presses nothing. Exits 1 when --follow
// misses a threshold: report it, never tune it.

import { readFileSync } from "node:fs";
import { buildScenario, type Start } from "../src/engine/scenario.ts";
import { fightOver, inWorld, step } from "../src/engine/world.ts";
import { dist } from "../src/engine/geometry.ts";
import { movePoint } from "../src/engine/movement.ts";
import { casterState } from "../src/engine/spells/state.ts";
import { spellInfo } from "../src/engine/spells/data.ts";
import { advisorOf, type Advice } from "../src/engine/advice.ts";
import { attemptSpan, reviewOf, type Output } from "../src/engine/review.ts";
import { botBaseline } from "../src/engine/baseline.ts";
import { bossOf } from "../src/engine/bosses/index.ts";
import { applyInputs, type Input } from "../src/training/inputs.ts";
import { barOf } from "../src/training/actionBar.ts";
import type { Playbook } from "../src/engine/playbook.ts";
import type { World } from "../src/engine/types.ts";
import { specKeyOf } from "../src/engine/character/specs.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) {
  const key = process.argv[i]!.replace(/^--/, "");
  const value = process.argv[i + 1] && !process.argv[i + 1]!.startsWith("--") ? process.argv[++i]! : "1";
  args.set(key, value);
}
const playbook = JSON.parse(readFileSync(args.get("playbook") ?? "server/playbooks/dummy.json", "utf8")) as Playbook;
const slot = args.get("slot") ?? "mt", cls = args.get("cls");
const seed = Number(args.get("seed") ?? 7), seconds = Number(args.get("seconds") ?? 120);
const start = (args.get("start") ?? "pull") as Start, difficulty = (args.get("difficulty") ?? "10n") as World["difficulty"];
const follow = args.has("follow");

const { world, systems } = buildScenario({ profile: "rising-gods", consumables: true, seed, start, difficulty, playbook, controlled: slot, ...(cls ? { controlledClass: cls } : {}) });
const me = inWorld(world).find((u) => u.ai.controlled);
if (!me) throw new Error(`the slot ${slot} holds no human`);
const advisor = advisorOf(me);
if (!advisor) throw new Error(`${me.name} has no advisor (advice.ts enableAdvisor)`);
const spec = specKeyOf(me);
const bar = barOf(spec);
const charms = bossOf(playbook.boss).charms;
// The training page selects the boss at the start (main.ts `me.target = 0`).
me.target = world.units.find((u) => u.kind === "boss")!.id;
const clientRefusals = new Map<string, number>();

while (world.time < seconds * 1000) {
  const run = world.run!;
  if (!run.counting && (!me.alive || fightOver(world) !== null)) break;
  if (follow && me.alive && !run.counting) {
    const order = run.orders[me.id];
    const walking = me.move.kind === "point";
    const away = order !== null && order !== undefined && dist(me.pos, order.spot) > order.leash;
    if (away && !walking && casterState(me)!.casting === null) movePoint(world, me, order!.spot, me.runSpeed);
    if (!away && !walking) {
      const now = (me.ai.advice as Advice | null | undefined)?.now;
      const inputs: Input[] = [];
      if (now?.entry && now.intent) {
        const entry = advisor.rotation.entries.find((e) => e.id === now.entry)!;
        const n = bar.spells.indexOf(now.intent.spell) + 1;
        if (n === 0) throw new Error(`the advised spell ${now.intent.spell} is not on the ${spec} bar`);
        if (entry.target !== "self" && entry.target !== "aim" && me.target !== now.intent.target) inputs.push({ kind: "target", unit: now.intent.target });
        inputs.push({ kind: "action", n });
        // A ground spell waits for its point (targeting mode, clientInput.ts): he clicks where the advice aims it, its point or its unit's
        // feet (castable.ts Intent.dest, the bots' placement).
        if (spellInfo(now.intent.spell).cast.targets & 0x40) {
          const at = now.intent.dest ?? world.units[now.intent.target]?.pos;
          if (!at) throw new Error(`the advised ground spell ${now.intent.spell} has no point and no unit`);
          inputs.push({ kind: "ground", x: at.x, y: at.y });
        }
      }
      for (const key of applyInputs(world, me, bar, inputs, charms)) clientRefusals.set(key, (clientRefusals.get(key) ?? 0) + 1);
    }
  }
  step(world, systems);
}

const span = attemptSpan(world.events, world.run!.countdownEnd, world.time);
const review = reviewOf(world.events, { unit: me.id, spec, rotation: advisor.rotation, span, mainTank: world.run!.mainTank });
const t0 = performance.now();
// The tool prints in English (its spell names are the engine's, from characters.json): the request's locale is enGB, never unset.
const bot = botBaseline({ locale: "enGB", playbook, seed, start, difficulty, profile: world.profile, unit: me.id, name: me.name, span });
const botMs = performance.now() - t0;

const name = (id: number) => `${spellInfo(id).name} (${id})`;
// His death shortens uptime, output and idle time: said beside each [Fable, 7 Dec 2026, Q3 (a)].
const died = review.died === null ? "" : ` (you died at ${((review.died - span.from) / 1000).toFixed(1)} s into the attempt)`;
const pct = (n: number, of: number) => (of > 0 ? `${((100 * n) / of).toFixed(1)} %` : "–");
const perSecond = (o: Output, v: number) => (o.combatMs > 0 ? v / (o.combatMs / 1000) : 0);
const perMinute = (o: Output, spell: number) => (o.combatMs > 0 ? ((o.casts.find((c) => c.spell === spell)?.count ?? 0) / (o.combatMs / 60000)) : 0);
const a = review.agreement;
console.log(`${review.name} (${spec}), seed ${seed}: attempt ${(span.from / 1000).toFixed(1)}–${(span.to / 1000).toFixed(1)} s, combat ${(review.output.combatMs / 1000).toFixed(1)} s`);
console.log(`agreement ${pct(a.agreed, a.casts)} (${a.agreed} of ${a.casts}), exact ${pct(a.exact, a.casts)}${a.fit !== null ? `, fit ${pct(a.fit, a.casts)}` : ""}`);
for (const c of a.confusion.slice(0, 5)) console.log(`  ${c.advised ?? `(${c.hold ?? "none"})`} → ${name(c.spell)}${c.off ? " (off)" : ""}: ${c.count}×`);
if (a.others.length) console.log(`others: ${a.others.map((o) => `${name(o.spell)} ${o.count}×`).join(", ")}`);
console.log(`refused: server ${review.refusals.reduce((s, r) => s + r.count, 0)} (${review.refusals.map((r) => `${r.reason} ${r.count}`).join(", ")}), client ${[...clientRefusals].map(([k, n]) => `${k} ${n}`).join(", ") || "0"}`);
console.log(`idle ${(review.idle.ms / 1000).toFixed(1)} s (${pct(review.idle.ms, review.idle.combatMs)} of combat alive)${died}`);
for (const p of review.procs) console.log(`proc ${name(p.aura)} → ${name(p.spell)}: ${p.used} of ${p.windows}`);
for (const k of review.keptUp) console.log(`kept up ${name(k.aura)} on ${k.holder}: you ${pct(k.uptime, 1)} (${k.lapses} lapses), bot ${pct(bot.keptUp.find((b) => b.aura === k.aura && b.holder === k.holder)?.uptime ?? 0, 1)}${died}`);
const o = review.output, b = bot.output;
console.log(`per second: damage you ${perSecond(o, o.damage).toFixed(0)} bot ${perSecond(b, b.damage).toFixed(0)}; healing you ${perSecond(o, o.healing).toFixed(0)} bot ${perSecond(b, b.healing).toFixed(0)}; taken you ${perSecond(o, o.taken).toFixed(0)} bot ${perSecond(b, b.taken).toFixed(0)}${died}`);
console.log(`deaths you ${o.deaths} bot ${b.deaths}; result you ${o.result ?? "–"} bot ${b.result ?? "–"}; bot run ${botMs.toFixed(0)} ms`);
for (const spell of [...new Set([...o.casts.map((c) => c.spell), ...b.casts.map((c) => c.spell)])]) console.log(`  ${name(spell)}: you ${perMinute(o, spell).toFixed(1)}/min, bot ${perMinute(b, spell).toFixed(1)}/min`);
if (follow) {
  const healer = me.role === "healer";
  const mine = perSecond(o, healer ? o.healing : o.damage), theirs = perSecond(b, healer ? b.healing : b.damage);
  const agreementOk = a.casts > 0 && (healer ? a.fit ?? 0 : a.agreed) / a.casts >= 0.95;
  const outputOk = theirs > 0 && Math.abs(mine - theirs) / theirs <= 0.1;
  console.log(`check [I]: agreement ≥ 95 %: ${agreementOk ? "yes" : "NO"}; ${healer ? "effective healing" : "damage"} within 10 % of the bot's: ${outputOk ? "yes" : "NO"} (${pct(mine - theirs, theirs)})`);
  if (!agreementOk || !outputOk) process.exitCode = 1;
}
